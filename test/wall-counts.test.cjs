'use strict';

/**
 * Michael's numbers on his glass walls (branding/DESIGN.md 8.4): counts of any
 * length never touch each other, leave the board, or sit under the glass's
 * front edge (owner, 2026-12-28: 152 done ran into the count beside it).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const W = loadTs('src/renderer/src/scene/studio/wallCounts.ts');
const { S } = loadTs('src/renderer/src/scene/studio/iso.ts');
const art = fs.readFileSync(path.resolve(__dirname, '../src/renderer/src/scene/studio/StudioArt.tsx'), 'utf8');
const BOARD_W = (W.BOARD_FRONT - W.BOARD_BACK) * S;
const textW = (t, fs) => t.length * 0.6 * fs;

const BOARDS = [[8, 0, 27, 10, 152], [0, 0, 0, 0, 0], [128, 45, 102, 36, 1240], [999, 999, 999, 999, 999], [1240, 9999, 1500, 88_000, 2_400_000]];
const SIGNS = [[9, 16, 0], [0, 0, 0], [128, 104, 12], [999, 999, 999], [1240, 1500, 88_000]];

test('counts on the task board never touch or leave the board, however long', () => {
  for (const counts of BOARDS) {
    const { fontSize, items } = W.boardColumns(counts, BOARD_W);
    let end = 0;
    for (const { x, w, text } of items) {
      const half = textW(text, fontSize) / 2;
      const left = x + w / 2 - half;
      assert.ok(left - end >= 3, `${counts}: ${text} starts ${(left - end).toFixed(1)} px after the one before`);
      assert.ok(half * 2 <= w + 1e-9, `${text} is no wider than its own column`);
      end = x + w;
    }
    assert.ok(end <= BOARD_W - 3, `${counts}: the last column ends inside the board`);
  }
});

test('counts on the sign never reach the next icon or the sign\'s end', () => {
  for (const counts of SIGNS) {
    const { fontSize, items } = W.signNumbers(counts);
    items.forEach(({ x, text }, i) => {
      const end = x + 11 + textW(text, fontSize);
      const next = items[i + 1] ? items[i + 1].x : W.SIGN_W;
      assert.ok(next - end >= 3, `${counts}: ${text} ends ${(next - end).toFixed(1)} px before what follows`);
    });
  }
});

test('an ordinary office reads at full size; only long counts shrink', () => {
  assert.equal(W.boardColumns([8, 0, 27, 10, 15], BOARD_W).fontSize, 11);
  assert.ok(W.boardColumns([8, 0, 27, 10, 152], BOARD_W).fontSize > 9.5);
  assert.equal(W.signNumbers([9, 16, 0]).fontSize, 10);
});

test('the glass\'s front edge passes under every count, never through one', () => {
  // On the wall's plane that edge falls 1 px for each px from the front corner
  // (gy 1.05), and the board hangs 10 px under the wall's top.
  assert.match(art, /const a = 1\.05;/);
  assert.match(art, /const bz1 = z0 \+ 62;/);
  assert.match(art, /const wh = 72;/);
  const first = W.boardColumns([128, 45, 102, 36, 1240], BOARD_W).items[0].x;
  assert.ok((1.05 - W.BOARD_FRONT) * S + first > 10 + W.COUNT_Y, 'the first count is clear of the edge');
  assert.ok((W.SIGN_X + 1.05) * S > 0 && (W.SIGN_X + 1.05) * S + W.SIGN_W < 90, 'the sign ends before the edge reaches its numbers');
});

test('long counts are shortened and never rounded up', () => {
  assert.deepEqual([0, 152, 999, 1000, 1240, 1999, 9999, 12_400, 999_999, 2_400_000].map(W.shortCount),
    ['0', '152', '999', '1k', '1.2k', '1.9k', '9.9k', '12k', '999k', '2M']);
});

test('the clock hangs on the right wall, below the sign', () => {
  assert.match(art, /<WallClock at=\{P\(0\.72, -a \+ 0\.01, z1 - 40\)\} ringing=\{ringing\} T=\{T\} \/>/);
});
