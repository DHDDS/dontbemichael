'use strict';

/**
 * The search in an open file and an email, in a real window
 * (docs/designs/find-in-file.md): the marks, the keys and the browser's own
 * reading of an email exist nowhere else.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const esbuild = require('esbuild');

/** The app's own bridge, answering nothing, and holding on to what main would call. */
const CTH = `window.cth = new Proxy({ platform: 'darwin', onFindCommand: (cb) => { window.onFind = cb; return () => {}; }, hiveTasks: () => Promise.resolve({ tasks: [] }), mailOriginalCancel: () => Promise.resolve() }, {
  get: (o, k) => o[k] ?? (/^on[A-Z]/.test(String(k)) ? () => () => {} : String(k).endsWith('Sync') ? () => null : () => Promise.reject(new Error('not in this test')))
});`;

let ran;
/** One window for every test here. */
function results() {
  ran ??= (async () => {
    const root = path.resolve(__dirname, '..');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'find-box-'));
    try {
      const built = await esbuild.build({
        entryPoints: [path.join(__dirname, 'fixtures', 'find-page.tsx')], bundle: true, write: false, outdir: dir, jsx: 'automatic', format: 'iife', logLevel: 'error',
        alias: { '@': path.join(root, 'src/renderer/src'), '@shared': path.join(root, 'src/shared') },
        loader: { '.woff2': 'dataurl', '.png': 'dataurl', '.svg': 'dataurl' }, define: { 'process.env.NODE_ENV': '"development"', __APP_VERSION__: '"0.0.0"' }
      });
      const js = built.outputFiles.find((f) => f.path.endsWith('.js')).text;
      const css = built.outputFiles.find((f) => f.path.endsWith('.css')).text;
      fs.writeFileSync(path.join(dir, 'page.html'), `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="root"></div><script>${CTH}</script><script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`);
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawn(require('electron'), [path.join(__dirname, 'fixtures', 'find-page-main.cjs'), dir], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      child.stdout.on('data', (s) => { output += s; });
      child.stderr.on('data', (s) => { output += s; });
      const code = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { child.kill(); reject(new Error(`find box fixture timed out:\n${output}`)); }, 45000);
        child.on('error', (e) => { clearTimeout(timer); reject(e); });
        child.on('exit', (c) => { clearTimeout(timer); resolve(c); });
      });
      assert.equal(code, 0, output);
      const line = output.split('\n').find((l) => l.startsWith('RESULT '));
      assert.ok(line, output);
      return JSON.parse(line.slice(7));
    } finally {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp folder */ }
    }
  })();
  return ran;
}

test('Cmd+F reaches the box, and the search starts where the owner is reading', { timeout: 60000 }, async () => {
  const r = await results();
  assert.equal(r.opened.focus, 'steps');
  assert.equal(r.typed.marked, 120, 'split by bold, and the app\'s own line under the table is not searched');
  assert.equal(r.typed.now, 'the Office suite');
  assert.ok(Number(r.typed.row.slice(4)) > 10, `from the row being read, not the first: ${r.typed.row}`);
  assert.ok(r.typed.inView);
  assert.equal(r.typed.html, false, 'nothing is added to the page');
});

test('Enter and Cmd+G step through the matches, from the box or anywhere else', { timeout: 60000 }, async () => {
  const r = await results();
  const row = (s) => Number(s.row.slice(4));
  assert.equal(row(r.next), row(r.typed) + 1);
  assert.equal(r.next.says, `${row(r.next) + 1} of 120`);
  assert.equal(row(r.back), row(r.typed) - 1);
  assert.equal(r.outside.focus, 'other', 'the cursor stays where it was');
  assert.equal(row(r.outside), row(r.back) + 1);
  assert.equal(row(r.outsideBack), row(r.back));
  assert.ok(r.back.inView && r.outside.inView);
});

test('a file that changes is searched again without moving the page', { timeout: 60000 }, async () => {
  const r = await results();
  assert.equal(r.grew.marked, 140);
  assert.equal(r.grew.row, r.outsideBack.row);
  assert.equal(r.grew.scroll, r.outsideBack.scroll);
});

test('no match says so, a thousands comma never matters, and Esc clears in place', { timeout: 60000 }, async () => {
  const r = await results();
  assert.deepEqual([r.none.says, r.none.marked, r.none.now], ['No matches', 0, null]);
  assert.deepEqual([r.number.says, r.number.now, r.number.inView], ['1 of 1', '119,500', true]);
  assert.deepEqual([r.cleared.typed, r.cleared.says, r.cleared.marked, r.cleared.scroll], ['', '', 0, r.number.scroll]);
});

test('a dialog keeps Cmd+F away from the page behind it, and closing the file takes its marks', { timeout: 60000 }, async () => {
  const r = await results();
  assert.equal(r.dialog.focus, 'other');
  assert.deepEqual(r.closed, { all: false, now: false });
});

const FIRST = /^(?:<!DOCTYPE html>)?<html[^>]*><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">/;

test('an email is marked where its words show, and its lock comes first as before', { timeout: 60000 }, async () => {
  const { mail, locked, plain, nothing } = await results();
  assert.equal(mail.count, 2, 'not the title, the style or the hidden preview line');
  assert.match(mail.doc, /<b><mark dbm-find="0" id="dbm-find-0">Off<\/mark><\/b><mark dbm-find="0">ice<\/mark>/, 'one match, two marks, one address');
  assert.match(mail.doc, /html:has\(#dbm-find-0:target\) mark\[dbm-find="0"\]/);
  assert.match(mail.doc, /&lt;b&gt; &amp; more/, 'text stays text');
  assert.match(mail.doc, /<html lang="de">/);
  assert.match(mail.doc, /<div style="display:none">office preview<\/div>/);
  assert.equal(mail.first, 'about:srcdoc#dbm-find-0');
  for (const m of [mail, locked, plain, nothing]) assert.match(m.doc, FIRST);
  assert.ok(!mail.doc.startsWith('<!DOCTYPE'), 'the email keeps its own way of being drawn');
  assert.ok(plain.doc.startsWith('<!DOCTYPE html>'));
  assert.equal(plain.count, 2);
  assert.match(plain.doc, /&lt;due&gt;/);
  assert.equal(nothing.count, 0);
  assert.match(locked.doc, /a\[href\]:not\(#_\)::after/);
  assert.ok(!/<base/.test(locked.doc));
});

test('typed words and the email itself can not become more than marked text', { timeout: 60000 }, async () => {
  const { markup, clash, moves } = await results();
  assert.equal(markup.count, 1);
  assert.match(markup.doc, />&lt;img src=x&gt;<\/mark>/);
  assert.equal(clash.first, 'about:srcdoc#dbm-find-x-0', 'its own id is left alone');
  assert.equal((moves.doc.match(/http-equiv/g) ?? []).length, 1);
  assert.ok(!/<base[^>]*href/.test(moves.doc));
});

test('an email that hides a great many matches is marked up to a limit, and says there are more', { timeout: 60000 }, async () => {
  // Value: protects=a sender can't freeze the app of an owner who searches their email; fails_when=every match gets its own mark however many there are, or the count hides that some are left out; why_new=0.7.5 ship review; seam=real window, 60,000 hidden words; no_claim=how long a huge email takes to open
  const { flood, many, mail } = await results();
  assert.deepEqual([flood.count, flood.more], [5000, true]);
  assert.ok(flood.grew < 1_000_000, `the page grew by ${flood.grew}`);
  assert.equal(mail.more, false);
  assert.equal(many.says, '1 of 5,000+');
});

test('each step moves the open email to that match, Esc takes the marks off, and the frame stays shut', { timeout: 60000 }, async () => {
  const { tab } = await results();
  const id = (n) => `about:srcdoc#dbm-find-${n}`;
  assert.deepEqual(tab.map((s) => [s.says, s.frame]), [
    ['1 of 3', id(0)], ['2 of 3', id(1)], ['3 of 3', id(2)],
    ['2 of 3', id(1)], // Shift Cmd+G with the cursor inside the email, passed on by main
    ['2 of 3', id(1)], // the same press with the cursor in the page: the page reads that itself
    ['', id('off')], ['1 of 3', id(0)]
  ]);
  assert.ok(tab.every((s) => s.closed));
});

test('a Find key the menu also hears is done once, and two presses in a row are two', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main/index.ts'), 'utf8');
  assert.match(main, /if \(findKey\?\.command === command && Date\.now\(\) - findKey\.at < 100\) return;/);
  assert.match(main, /before-input-event[\s\S]{0,300}findKey = \{ command, at: Date\.now\(\) \};\s*win\.webContents\.send\('find:command', command, true\)/);
});
