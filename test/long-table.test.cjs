/**
 * A log is one long Markdown table, and it must open fast in a file tab
 * (docs/designs/long-files-open-fast.md). The table reader once searched every
 * change it had recorded for each cell, so 600 KB took 11 seconds and froze the
 * window. The limit sits far above today's half second and well below that.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const HEAD = '| Logged | Vendor | Amount (USD) | Paid from | Category | Source |\n|---|---|---:|---|---|---|\n';
const row = (i) => `| ${(i % 28) + 1} Oct | Flower Wholesale | ${i}.00 | Wise | Software: the **Office** suite, monthly (owner, ${(i % 28) + 1} Oct) | Receipt ${i} in the main mailbox |\n`;
const ROWS = 4400;

async function reader() {
  const { unified } = await import('unified');
  const parse = (await import('remark-parse')).default;
  const gfm = (await import('remark-gfm')).default;
  return (text) => unified().use(parse).use(gfm).parse(text);
}

/** The table without where each part sits in the file. */
const bare = (n) => {
  const { position: _position, children, ...rest } = n;
  return children ? { ...rest, children: children.map(bare) } : rest;
};

test('a 600 KB table is read in seconds, with every row as a small table reads it', async () => {
  const read = await reader();
  read(HEAD + row(0));
  const text = HEAD + Array.from({ length: ROWS }, (_, i) => row(i)).join('');
  assert.ok(text.length > 550_000, `the log is long enough (${text.length})`);
  const started = performance.now();
  const table = read(text).children[0];
  const ms = performance.now() - started;
  assert.equal(table.type, 'table');
  assert.equal(table.children.length, ROWS + 1);
  for (const i of [0, 1, 2199, ROWS - 1]) {
    assert.deepEqual(bare(table.children[i + 1]), bare(read(HEAD + row(i)).children[0].children[1]), `row ${i}`);
  }
  assert.ok(ms < 5000, `read in ${Math.round(ms)} ms`);
});
