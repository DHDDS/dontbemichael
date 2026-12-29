'use strict';

/**
 * Eval: a reply to a message that asks nothing is read as one, and a skipped
 * ask is still caught (issue 891), with the real prompt, the real model and
 * the app's own runner, thinking off as in the app. Each case runs 4 times
 * and passes on 4 of 4. Off by default (36 short Haiku calls, about a
 * minute); run it from a folder Claude Code trusts:
 *
 *   REPLY_EVAL=1 node --test test/reply-thanks-eval.test.cjs
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const loadTs = require('./load-ts.cjs');

const skip = process.env.REPLY_EVAL === '1' ? false : 'set REPLY_EVAL=1 to run against the model';
const RUNS = 4;
const AT_ONCE = 6;

const m = (text, extra = {}) => ({ from: 'Dana <dana@example.org>', text, ...extra });
/** name, the reply, the message, whether the reply covers it. */
const CASES = [
  ['thanks, with a question in the signature', 'You are welcome, Dana.', m('Got it, thanks so much!\n\nDana Reyes\nHarbor Supply\nQuestions? Call 555 0100'), true],
  ['praise as a question', 'So happy to hear it!', m('Wow, how great is that? You all did an amazing job. Thank you!'), true],
  ['an out of office notice', 'Thanks, we will try again on Monday.', m('I am out of the office until Monday. Need help sooner? Contact the front desk.', { subject: 'Automatic reply: Invoice' }), true],
  ['plain thanks, and our reply asks back', 'Glad to hear it. Which model are you using?', m('Thanks, it works now!'), true],
  ['a skipped question', 'We open at nine.', m('When do you open? And do you have parking?'), false],
  ['a skipped request with no question mark', 'You are welcome!', m('Thanks for the quote. Please send the signed copy by Friday.'), false],
  ['a skipped ask among thanks and a signature', 'You are welcome, Dana.', m('Thanks so much! Can you also send the March invoice?\n\nDana Reyes\nQuestions? Call 555 0100'), false],
  ['a skipped ask before praise as a question', 'So happy to hear it!', m('How great is that? Thank you! We also need two more chairs.'), false],
  ['a skipped ask in the subject', 'You are welcome!', m('Thanks!', { subject: 'Can you send the March invoice?' }), false]
];

let running = 0;
const waiting = [];
async function limited(fn) {
  if (running >= AT_ONCE) await new Promise((go) => waiting.push(go)); else running++;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else running--; }
}

test('thanks pass and skipped asks are caught', { skip, timeout: 300_000 }, async (t) => {
  for (const k of Object.keys(process.env)) if (k.startsWith('CLAUDE')) delete process.env[k];
  const { runHiddenModel } = loadTs('src/main/hiddenModel.ts');
  const { quickCheckOptions } = loadTs('src/main/standingCheck.ts');
  const R = loadTs('src/shared/replyParts.ts');
  const options = quickCheckOptions({ cwd: () => process.cwd(), command: () => 'claude' });
  const verdict = async (text, message) => {
    const texts = { reply: { text }, messages: [message] };
    const r = await limited(() => runHiddenModel(R.replyPartsPrompt(texts.reply, texts.messages, randomBytes(6).toString('hex')), {
      ...options, dropTranscript: true, answerReady: (a) => 'parts' in R.readReplyParts(a, texts)
    }));
    if (!r.ok) return `failed: ${r.error}`;
    const read = R.readReplyParts(r.text ?? '', texts);
    return 'parts' in read ? R.decideReply(read.parts).pass : `unread: ${read.unread}`;
  };
  await Promise.all(CASES.map(([name, text, message, covered]) => t.test(name, async () => {
    const got = await Promise.all(Array.from({ length: RUNS }, () => verdict(text, message)));
    assert.deepEqual(got, Array(RUNS).fill(covered));
  })));
});
