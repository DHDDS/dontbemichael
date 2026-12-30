const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const { DecisionBook, DECISION_CHANNELS } = loadTs('src/main/decisions.ts');
const { describeDecisions } = loadTs('src/main/decisionCards.ts');
const { peopleChanges } = loadTs('src/shared/decisions.ts');

const index = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'index.ts'), 'utf8');

function office(t, over = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'decisions-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const state = { org: { areas: [{ id: 'm', name: 'Marketing', members: ['mia'] }], people: [], mine: [] }, caps: {}, mail: { id: 'e1', agentId: 'mia', to: 'sam@example.com', subject: 'Quote', body: 'It is $240.', state: 'waiting' }, cards: [{ id: 'c1', title: 'Newsletter', status: 'doing', askedBy: 'Dana' }] };
  const none = () => [];
  const handlers = new Map();
  const ipc = { handle: (c, f) => handlers.set(c, f) };
  const book = new DecisionBook({ home: () => home, on: () => over.on ?? true });
  book.watch(ipc, describeDecisions({
    agentName: (id) => ({ mia: 'Mia', ty: 'Ty' })[id] ?? id, mail: (id) => (state.mail?.id === id ? state.mail : undefined), github: none, calendar: none, asks: none, research: none, areas: none, words: () => state.words ?? [], rules: () => state.rules ?? [], missions: none, allowed: none,
    people: () => [{ id: 'pa-1', at: 0, person: 'Dana', question: 'What do we charge?', because: 'hidden', advice: 'Fine for ads', answer: 'It is $240.', agent: null, from: [{ name: 'prices.md', area: 'Finance' }] }],
    cards: () => state.cards, org: () => state.org, capabilities: () => state.caps, connectorsOn: () => ({})
  }), () => ({ by: 'owner', name: '' }));
  const call = (c, ...args) => handlers.get(c)({}, ...args);
  return { home, state, ipc, book, call, dir: path.join(home, 'private', 'decisions') };
}

// Value: a decision made on a new screen can't go unrecorded.
test('every request from the window that decides something is written down', () => {
  const channels = [...index.matchAll(/(?:ipcMain\.handle|peopleCall)\('([^']+)'/g)].map((m) => m[1]);
  const decides = channels.filter((c) => /decide$|:answer$|disallow$|revoke$|set(Access|Capabilit|Grant|SendOnly|Repos|On$)|(close|move|patch)Task$|closedByOwner$|agent:deleted$|^missions:(upsert|delete|setEnabled)$|^people:(?!open)/i.test(c));
  // Company facts keep who said them in their own record (foundations.json).
  // Schedule requests are written where Michael's and the owner's meet.
  const own = ['foundations:answer', 'scheduleRequests:decide'];
  assert.match(index, /decided: \(by, d\) => \{ if \(by === 'michael'\) michaelsDecision\(d\);/);
  assert.ok(decides.length > 25, decides.join());
  assert.deepEqual(decides.filter((c) => !DECISION_CHANNELS.includes(c) && !own.includes(c)), []);
  assert.deepEqual(DECISION_CHANNELS.filter((c) => !channels.includes(c)), [], 'and none is watched under a name that is gone');
  assert.ok(index.indexOf('decisionBook.watch(ipcMain') < index.indexOf('ipcMain.handle('), 'watched before the first handler');
});

// Value: the record holds what was on the card, not what is left after it.
test('it keeps who, what they saw and what they changed, read before the card is gone', async (t) => {
  const o = office(t);
  o.ipc.handle('mailProposals:decide', () => { o.state.mail = null; return { ok: true }; });
  await o.call('mailProposals:decide', 'e1', 'approve', { subject: 'Quote', body: 'It is $250.' }, 'Raised it');
  const [d] = o.book.recent();
  assert.equal(d.by, 'owner'); assert.equal(d.did, 'approved'); assert.equal(d.about, 'Quote');
  assert.match(d.saw, /From Mia to sam@example\.com[\s\S]*It is \$240\./);
  assert.equal(d.wrote, 'It is $250.\nRaised it');
});

// Value: a refused or failed request is not a decision, and an error in the record never stops one.
test('a decision that did not hold is not written, and a broken record stops nothing', async (t) => {
  const o = office(t);
  o.ipc.handle('mailProposals:decide', () => ({ ok: false }));
  await o.call('mailProposals:decide', 'e1', 'approve', {});
  o.ipc.handle('hive:patchTask', () => ({ ok: true, landed: false }));
  await o.call('hive:patchTask', 'c1', { humanQA: [{ q: 'When?', a: 'Monday' }] }, 0);
  assert.deepEqual(o.book.recent(), []);
  fs.mkdirSync(path.join(o.home, 'private'), { recursive: true });
  fs.writeFileSync(o.dir, 'a file where the folder goes');
  o.ipc.handle('areas:decide', () => ({ ok: true }));
  o.ipc.handle('hive:closeTask', () => ({ ok: true }));
  assert.deepEqual(await o.call('hive:closeTask', 'c1', 'not needed'), { ok: true });
});

// Value: an employee's name stays on what they asked for.
test('what an employee asked carries their name, with the advice beside the owner\'s answer', async (t) => {
  const o = office(t);
  o.ipc.handle('personAsks:answer', () => ({ ok: true }));
  o.ipc.handle('hive:closeTask', () => ({ ok: true }));
  await o.call('personAsks:answer', 'pa-1', 'always');
  await o.call('hive:closeTask', 'c1', 'not needed');
  const [card, ask] = o.book.recent();
  assert.equal(ask.asked, 'Dana'); assert.equal(ask.did, 'always');
  assert.match(ask.saw, /Michael: Fine for ads\nReply: It is \$240\.\nUses: prices\.md in Finance/);
  assert.equal(card.asked, 'Dana'); assert.equal(card.wrote, 'not needed');
});

// Value: who gave whom access can be looked up later.
test('access and areas are written in plain words, and nothing when nothing changed', async (t) => {
  const o = office(t);
  o.ipc.handle('people:moveArea', () => { o.state.org = { ...o.state.org, people: [{ id: 'd', name: 'Dana', canView: [] }], areas: [{ ...o.state.org.areas[0], personId: 'd' }] }; return { ok: true }; });
  await o.call('people:moveArea', {});
  assert.equal(o.book.recent()[0].wrote, 'Dana was added\nMarketing went from the owner to Dana');
  await o.call('people:moveArea', {});
  assert.equal(o.book.recent().length, 1, 'nothing changed the second time');
  o.ipc.handle('connectors:setGrant', () => { o.state.caps = { mia: { connectors: ['notion'] } }; return { ok: true }; });
  await o.call('connectors:setGrant', 'mia', 'notion', true);
  assert.equal(o.book.recent()[0].wrote, 'connectors: none, now ["notion"]');
  const n = o.book.recent().length;
  await o.call('connectors:setGrant', 'mia', 'notion', true);
  assert.equal(o.book.recent().length, n);
  const a = { areas: [{ id: 'm', name: 'Marketing', members: ['mia'] }], people: [{ id: 'd', name: 'Dana', canView: ['m'] }], mine: [] };
  assert.deepEqual(peopleChanges(a, { ...a, people: [{ id: 'd', name: 'Dana', canView: [] }] }, String), ['Dana can no longer view Marketing']);
});

// Value: old decisions stay readable, and none are kept where People is hidden.
test('a full file is put aside and still read; off writes nothing', async (t) => {
  const o = office(t);
  o.book.record({ by: 'michael', name: 'Michael' }, { kind: 'ask', did: 'declined', about: 'first', saw: 'x'.repeat(30000) });
  fs.appendFileSync(path.join(o.dir, 'current.jsonl'), `${' '.repeat(5_000_001)}\n`);
  o.book.record({ by: 'owner', name: '' }, { kind: 'ask', did: 'approved', about: 'second' });
  assert.deepEqual(o.book.recent().map((d) => d.about), ['second', 'first']);
  assert.match(o.book.recent()[1].saw, /\[cut here\]$/);
  assert.equal(fs.readdirSync(o.dir).length, 2);
  const off = office(t, { on: false });
  off.book.record({ by: 'owner', name: '' }, { kind: 'ask', did: 'approved', about: 'no' });
  assert.equal(fs.existsSync(off.dir), false);
});

// Value: opening the office is not hiring everyone in it again.
test('a hire is someone the office has never had, not a floor filling up', () => {
  assert.ok(!DECISION_CHANNELS.includes('roster:write'));
  assert.match(index, /const hired = !opts\.hive\.isGod && !isResearch && !hive\.registry\(\)\.agents\[opts\.hive\.id\];\s*const inj = await hive\.ensureAgent\(/);
  assert.match(index, /if \(hired\) decisionBook\.record\(/);
});

// Value: the record names each old rule the owner retired or kept, and the newer one it gave way to.
test('retiring old dictionary rules is written down with their words', async (t) => {
  const o = office(t);
  o.state.rules = [{ id: 'a1', text: 'Quotes stay open thirty days' }, { id: 'a2', text: 'Quotes stay open two weeks' }];
  o.state.words = [{ id: 'd1', op: 'retire', text: 'Quotes stay open thirty days', newer: 'a2' }, { id: 'd2', op: 'add', name: 'Quotes name a day', replaces: ['a1'] }];
  o.ipc.handle('ontology:cleanup', () => ({ ok: true }));
  o.ipc.handle('ontology:decide', () => ({ ok: true }));
  await o.call('ontology:cleanup', [{ id: 'd1', version: 1 }], []);
  await o.call('ontology:decide', 'd2', 'approve', undefined, undefined, [{ id: 'a1', version: 1 }]);
  const [approved, cleaned] = o.book.recent();
  assert.equal(cleaned.saw, 'Retired: Quotes stay open thirty days\nNewer: Quotes stay open two weeks');
  assert.equal(approved.wrote, 'Retired: Quotes stay open thirty days');
});
