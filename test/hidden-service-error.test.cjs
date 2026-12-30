/**
 * Claude Code writes a service error where the answer goes, and every
 * background check read it as an answer (issue 892): a card lost its plain
 * line and filed a false report, and "API Error: 529 Overloaded" was saved as a
 * member's job description. Also Claude's version read from Node's (22.22.0).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const F = loadTs('src/shared/failureReport.ts');
const { lastAnsweredBy } = loadTs('src/main/transcriptText.ts');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const SAID = {
  busy: 'API Error: 529 Overloaded. This is a server-side issue, usually temporary',
  model: "There's an issue with the selected model (claude-haiku-4-5). It may not exist or you may not have access to it.",
  credit: 'Credit balance is too low',
  login: 'Not logged in · Please run /login'
};

// Value: protects=each service error gets its own word, and only the app's own faults are reported; fails_when=a limit, credit or sign in files a report, or a retired model or a bad request does not; why_new=issue 892; seam=none; no_claim=words Claude Code has not written yet
test('a service error is named by what went wrong, and only the app\'s own faults are reported', () => {
  const cls = (apiError, status, said = '') => {
    const cause = F.serviceCause({ apiError, status, said });
    return [cause, F.hiddenErrorClass(F.hiddenFailReason({ ok: false, error: F.SERVICE_ERROR, exitCause: cause }))];
  };
  assert.deepEqual(cls('server_error', 529, SAID.busy), ['busy', null]);
  assert.deepEqual(cls('overloaded'), ['busy', null]);
  assert.deepEqual(cls('rate_limit', 429), ['limit', null]);
  assert.deepEqual(cls('billing_error', 400, SAID.credit), ['credit', null]);
  assert.deepEqual(cls('authentication_failed', 401, SAID.login), ['signed-out', null]);
  assert.deepEqual(cls('unknown', undefined, 'API Error: Unable to connect to API (ECONNREFUSED)'), ['offline', null]);
  assert.deepEqual(cls('model_not_found', 404, SAID.model), ['model', 'service-no-model']);
  assert.deepEqual(cls('unknown', 400, "'x' is not available. Your organization restricts model selection."), ['model', 'service-no-model']);
  assert.deepEqual(cls('invalid_request', 413, 'Request too large (max 32MB).'), ['too-long', 'service-too-long']);
  assert.deepEqual(cls('invalid_request', 400, 'Prompt is too long'), ['too-long', 'service-too-long']);
  assert.deepEqual(cls('unknown', 400, 'API Error: 400 max_tokens: too large'), ['request', 'service-bad-request']);
  assert.deepEqual(cls('max_output_tokens'), ['cut-off', 'service-cut-off']);
  assert.deepEqual(cls('something_new'), ['unknown', 'service-unknown']);
  assert.equal(F.hiddenErrorClass(`${F.SERVICE_ERROR}: busy`, 'win32'), null);
});

test('a report says which service error it was, in fixed words, and how an unreadable answer was laid out', () => {
  // Value: protects=the next report names its cause; fails_when=the words are dropped, or text gets in; why_new=issue 892 could not be told apart from a bad answer; seam=none; no_claim=none beyond protects
  const failed = { ok: false, error: F.SERVICE_ERROR, exitCause: 'model', answeredBy: { apiError: 'model_not_found', status: 404, said: SAID.model } };
  assert.deepEqual(F.hiddenFailLog(failed), { context: { service: 'model_not_found', status: '404' } });
  assert.deepEqual(F.hiddenFailContext({ ok: false, answeredBy: { apiError: '/Users/x' } }), { service: 'other' });
  assert.deepEqual(F.cleanContext('hidden-call-failed', { service: 'model_not_found', status: '404', answer: 'one-line', ask: 'empty' }), { answer: 'one-line', ask: 'empty', service: 'model_not_found', status: '404' });
  assert.deepEqual(F.cleanContext('trust-check-failed', { service: 'rate_limit', status: '429' }), { service: 'rate_limit', status: '429' });
  assert.deepEqual(F.cleanContext('hidden-call-failed', { service: SAID.model, status: '99999', answer: 'Send it to Sam', ask: 'rm -rf' }), {});
  const layout = (text) => F.hiddenFailLog({ ok: true, text }).context;
  assert.deepEqual(layout(''), { answer: 'empty' });
  assert.deepEqual(layout('It lists files.'), { answer: 'one-line' });
  assert.deepEqual(layout("I can't help with that."), { answer: 'declined' });
  assert.deepEqual(layout('```\nDOES: x\n```'), { answer: 'code-block' });
  assert.deepEqual(layout('Here it is.\n\nIt lists files.'), { answer: 'few-lines' });
  assert.deepEqual(layout('a\nb\nc\nd\ne\nf\ng'), { answer: 'many-lines' });
});

test('the transcript gives the error\'s status and words', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'service-error-')), 's.jsonl');
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', isApiErrorMessage: true, error: 'server_error', apiErrorStatus: 529, message: { model: '<synthetic>', content: [{ type: 'text', text: SAID.busy }] } })}\n`);
  assert.deepEqual(lastAnsweredBy(file), { apiError: 'server_error', status: 529, said: SAID.busy });
});

// Value: protects=no check ever takes an error as its answer; fails_when=the shared runner says ok for one again; why_new=issue 892; seam=none (serviceFailed is what the runner's finish calls); no_claim=a real Claude session (checked by hand against a failing local service)
test('the shared runner turns an error in the answer\'s place into a failed call', () => {
  const by = { apiError: 'server_error', status: 529, said: SAID.busy };
  assert.deepEqual(F.serviceFailed({ ok: true, text: SAID.busy }, by), { ok: false, text: '', error: F.SERVICE_ERROR, exitCause: 'busy', answeredBy: by });
  const good = { ok: true, text: 'DOES: Lists files.' };
  assert.deepEqual(F.serviceFailed(good, { model: 'claude-haiku-4-5' }), { ...good, answeredBy: { model: 'claude-haiku-4-5' } });
  assert.deepEqual(F.serviceFailed(good, null), good);
  assert.match(read('src/main/hiddenClaude.ts'), /if \(r\.ok\) r = serviceFailed\(r, lastAnsweredBy\(transcriptFile\(sessionDir\(\), sessionId\)\)\);/);
});

test('an error already saved as a job description is not shown, so it is written again', () => {
  // Value: protects=an owner hit by it before gets a real description back; fails_when=the saved error still counts as the plain words, or a real job is dropped; why_new=issue 892; seam=none; no_claim=none beyond protects
  const J = loadTs('src/shared/jobChange.ts');
  const goal = 'You answer customer email.';
  const plain = (text) => J.plainFor({ goalPlain: { text, of: J.jobFingerprint(goal) } }, goal);
  for (const t of [...Object.values(SAID), 'API Error: Request rejected (429) · x', "You've hit your limit · resets 3am", 'Claude AI usage limit reached|1766', 'Prompt is too long', 'Request too large (max 32MB).', 'Please run /login · API Error: 401 invalid bearer token']) assert.equal(plain(t), null, t);
  for (const t of ['The job: Answers customers.', 'Checks API errors each morning and tells IT.', 'The job: Watches the credit balance.']) assert.equal(plain(t), t);
});

test('a job change says when Claude is busy or out of use, not that its answer was unreadable', () => {
  const { reviseFailure } = loadTs('src/main/workStyleConvert.ts');
  const why = (exitCause) => reviseFailure({ ok: false, error: F.SERVICE_ERROR, exitCause });
  assert.deepEqual(['busy', 'offline', 'limit', 'credit', 'signed-out', 'request', 'model'].map(why), ['busy', 'busy', 'limit', 'limit', 'not-started', 'failed', 'failed']);
  const en = JSON.parse(read('src/renderer/src/i18n/locales/en.json')).jobChange;
  for (const k of ['errorBusy', 'errorLimit']) { assert.ok(en[k], k); assert.doesNotMatch(en[k], /[–—]| - /); }
});

test('a card does not use up a try for its plain line when only the service was in the way', async () => {
  // Value: protects=the line comes once the service is back, however long it was out; fails_when=a busy service counts as a try, or a refused request never does; why_new=issue 892: three tries in 30 minutes, then none; seam=runHiddenModel stub; no_claim=the timer
  const ptyPath = require.resolve('node-pty');
  require.cache[ptyPath] ??= { id: ptyPath, filename: ptyPath, loaded: true, exports: { spawn() { throw new Error('no real pty in tests'); } } };
  const HM = loadTs('src/main/hiddenModel.ts');
  const { plainWordsCheck } = loadTs('src/main/memberAskWords.ts');
  const run = HM.runHiddenModel;
  const logs = [];
  const ask = async (exitCause, command = 'git reset --hard abc') => {
    HM.runHiddenModel = async () => ({ ok: false, text: '', error: F.SERVICE_ERROR, exitCause, answeredBy: { apiError: 'server_error', status: 529, said: SAID.busy } });
    return plainWordsCheck({ cwd: () => os.tmpdir(), command: () => 'claude', log: (e) => logs.push(e) })({ key: exitCause, tool: 'Bash', command, says: '', name: 'Nick' });
  };
  try {
    assert.deepEqual(await ask('busy'), { later: true });
    assert.deepEqual(await ask('limit'), { later: true });
    assert.equal(await ask('request', ''), null);
  } finally { HM.runHiddenModel = run; }
  assert.deepEqual(logs[0], { kind: 'member-ask-words-unread', reason: `${F.SERVICE_ERROR}: busy`, context: { service: 'server_error', status: '529', ask: 'under-2k' } });
  assert.equal(logs[2].context.ask, 'empty');
  assert.doesNotMatch(JSON.stringify(logs), /Overloaded/, 'never the words');

  const { MemberAskStore } = loadTs('src/main/memberAsks.ts');
  let filed = 0;
  const s = new MemberAskStore({ path: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'asks-')), 'a.json'), tell: () => {}, changed: () => {}, now: () => 1, filed: (a) => { filed++; if (filed <= 5) later.push(a.id); } });
  const later = [];
  s.answer({ agentId: 'nick', tool: 'Bash', input: { command: 'git reset --hard abc', description: 'x' }, cwd: '/IT', losses: [{ kind: 'unsaved' }] });
  for (let i = 0; i < 12; i++) { while (later.length) s.wordsLater(later.pop()); s.retryWords(); }
  assert.equal(filed, 8, 'five while the service was out, then its three tries');
});

// Value: protects=models and hook keys are picked for the Claude Code really installed; fails_when=a start script's Node version is read as Claude's; why_new=issue 892 reported 22.22.0; seam=none; no_claim=which start script that Mac has
test('Claude Code\'s own version is read, not Node\'s printed before it', () => {
  const { parseCliVersion } = loadTs('src/shared/modelCliFloor.ts');
  assert.equal(parseCliVersion('Now using node v22.22.0 (npm v10.9.4)\n2.1.358 (Claude Code)\n'), '2.1.358');
  assert.equal(parseCliVersion('v22.22.0\n2.1.358 (Claude Code)'), '2.1.358');
  assert.equal(parseCliVersion('Now using node v22.22.0 (npm v10.9.4)\n'), null, 'Node alone is not an answer');
  assert.equal(parseCliVersion('codex-cli 0.98.0'), '0.98.0');
  assert.equal(parseCliVersion('2.1.400'), '2.1.400');
});

test('only Claude Code\'s version goes in a report as Claude\'s', { skip: process.platform === 'win32' }, async () => {
  const V = loadTs('src/main/claudeCliVersion.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-version-'));
  const bin = (name, out) => { const p = path.join(dir, name); fs.writeFileSync(p, `#!/bin/sh\necho '${out}'\n`, { mode: 0o755 }); return p; };
  assert.equal(await V.claudeCliVersion(bin('claude', '2.1.358 (Claude Code)')), '2.1.358');
  assert.equal(await V.claudeCliVersion(bin('codex', 'codex-cli 0.98.0')), '0.98.0');
  assert.equal(V.lastClaudeCliVersion(), '2.1.358');
});
