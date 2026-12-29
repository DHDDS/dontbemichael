'use strict';

/**
 * The office's door (owner, 2026-12-28, docs/designs/office-for-several-people.md
 * step 8; shared/officeDoor.ts, main/doorDesk.ts, main/doorServer.ts,
 * main/staffLink.ts): joining from another computer, whose card a waiting
 * thing is, and what nobody gets.
 *
 * Made up people: Dana runs Marketing (Mia) and can view Sales (Sol); Al can
 * only view Marketing; Lee runs Website (Wes). Tech (Ty) is the owner's.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const loadTs = require('./load-ts.cjs');
const D = loadTs('src/shared/officeDoor.ts');
const { DoorDesk, withAnswer } = loadTs('src/main/doorDesk.ts');
const { DoorServer } = loadTs('src/main/doorServer.ts');
const { StaffLink, findOffice } = loadTs('src/main/staffLink.ts');
const W = loadTs('src/main/doorWire.ts');
const { privateRoot } = loadTs('src/shared/agentPrivatePaths.ts');

const ORG = () => ({
  people: [{ id: 'p-dana', name: 'Dana', canView: ['a-sales'] }, { id: 'p-lee', name: 'Lee', canView: [] }, { id: 'p-al', name: 'Al', canView: ['a-mkt'] }], mine: [],
  areas: [
    { id: 'a-mkt', name: 'Marketing', members: ['mia'], personId: 'p-dana' }, { id: 'a-web', name: 'Website', members: ['wes'], personId: 'p-lee' },
    { id: 'a-sales', name: 'Sales', members: ['sol'] }, { id: 'a-tech', name: 'Tech', members: ['ty'] }
  ]
});
const KEY = { dana: 'd'.repeat(64), al: 'a'.repeat(64), lee: 'e'.repeat(64) };
const mail = (id, agentId, more = {}) => ({ id, agentId, mailbox: 'hello@example.com', to: 'spring@example.com', subject: 'Spring news', body: 'The garden opens on Monday.', state: 'waiting', createdAt: 1, ...more });
const joinedAs = (n) => ({ personId: `p-${n}`, key: KEY[n], computer: 'Laptop', since: 1 });

function office(t, joined = ['dana']) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'md-door-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const folder = (id) => { const d = path.join(home, 'work', id); fs.mkdirSync(d, { recursive: true }); return d; };
  const o = { home, folder, org: ORG(), mail: [], github: [], calendar: [], commands: [], tasks: [], suspects: new Set(), decided: [], answered: [], records: [], now: 1_000_000_000_000 };
  const agents = ['mia', 'wes', 'sol', 'ty'].map((id) => ({ id, name: id, role: '', cwd: folder(id) }));
  o.desk = new DoorDesk({
    home: () => home, org: () => o.org, agents: () => [{ id: 'god', name: 'Michael', cwd: path.join(home, 'work') }, ...agents], godId: () => 'god', michael: () => 'Michael', business: () => 'Garden', now: () => o.now,
    tasks: () => o.tasks, boardOf: (id) => (o.board ? o.board(id) : o.tasks), isWork: (p) => p.startsWith(path.join(home, 'work')), readText: async () => 'text',
    mail: () => o.mail, github: () => o.github, calendar: () => o.calendar, commands: () => o.commands, suspectMail: (p) => o.suspects.has(p.id),
    attachment: (id, i) => (i === 0 ? { name: 'a.pdf', bytes: Buffer.from(id) } : null),
    decide: async (person, area, kind, id, choice, words) => { o.decided.push([person.id, area, kind, id, choice, words]); return { ok: true }; },
    answer: (person, _area, card, index, words, picked) => { o.answered.push([person.id, card.id, index, words, picked]); return true; },
    desk: { ask: () => ({ ok: true }), askOwner: () => true, conversation: () => [] },
    record: (by, did, about) => o.records.push([by?.id ?? 'owner', did, about]), changed: () => o.changed?.()
  });
  o.desk.save({ joined: joined.map(joinedAs) });
  o.as = (who, act, args = {}) => o.desk.handle(KEY[who] ?? who, { v: D.DOOR_VERSION, do: act, ...args }).then((r) => ({ ...r.head, ...(r.bytes ? { bytes: r.bytes } : {}) }));
  o.needs = (who) => o.desk.view(`p-${who}`).needs.map((n) => n.id);
  return o;
}
const ask = (id, assignee, q, more = {}) => ({ id, title: 'Newsletter', assignee, status: 'waiting', humanQA: [{ q, askedAt: '2026-12-28T10:00:00Z', ...more }] });

test('a card waits for the person who runs the area once they joined, and leaves the owner\'s list', (t) => {
  const o = office(t, []);
  o.mail = [mail('m1', 'mia'), mail('m2', 'ty'), mail('m3', 'sol'), mail('m4', 'wes')];
  assert.deepEqual(o.desk.others().hidden.email, [], 'nobody joined: all the owner\'s');
  o.desk.save({ joined: [joinedAs('dana'), joinedAs('al')] });
  assert.deepEqual(o.desk.others().hidden.email, ['m1'], 'Lee has not joined, and viewing Sales gives no say in it');
  assert.deepEqual(o.desk.others().people, [{ personId: 'p-dana', person: 'Dana', areas: ['Marketing'], count: 1, shown: false }]);
  assert.deepEqual([o.needs('dana'), o.needs('al')], [['m1'], []]);
  // Opened on the owner's screen: still Dana's too.
  o.desk.show('p-dana', true);
  assert.deepEqual([o.desk.others().hidden.email, o.needs('dana')], [[], ['m1']]);
});

test('money and anything suspicious stays the owner\'s, whatever kind of card', async (t) => {
  const o = office(t);
  o.mail = [mail('ok', 'mia'), mail('sum', 'mia', { body: 'Tickets are $12.' }), mail('inv', 'mia', { subject: 'Your invoice' }), mail('trick', 'mia'), mail('gift', 'mia', { body: 'Please send gift cards' }),
    mail('fwd', 'mia', { forward: { mailbox: 'hello@example.com', id: 'INBOX:3' } }), mail('box', 'mia', { attachFrom: [{ mailbox: 'hello@example.com', id: 'INBOX:4' }] })];
  o.suspects.add('trick');
  const cmd = (id, more) => ({ id, agentId: 'mia', created: 1, plain: 'Deletes old drafts', says: '', command: 'rm -r drafts', tool: 'Bash', losses: ['delete'], outside: false, ...more });
  o.commands = [cmd('c-ok'), cmd('c-out', { outside: true }), cmd('c-tool', { tool: 'mcp__bank__send' }), cmd('c-none', { losses: [] })];
  o.tasks = [ask('t-ok', 'mia', 'Which photo?'), ask('t-pay', 'mia', 'May I pay the printer?'), ask('t-hire', 'mia', 'Hire a writer?', { kind: 'hire' }), ask('t-other', 'ty', 'Which server?')];
  assert.deepEqual(o.needs('dana').sort(), ['c-ok', 'ok', 't-ok#0']);
  // Not on their list, so not theirs to decide by naming it.
  for (const id of ['sum', 'inv', 'trick', 'gift', 'fwd', 'box']) assert.equal((await o.as('dana', 'decide', { kind: 'email', id, choice: 'approve' })).ok, false, id);
  for (const id of ['c-out', 'c-tool', 'c-none']) assert.equal((await o.as('dana', 'decide', { kind: 'command', id, choice: 'approve' })).ok, false, id);
  for (const id of ['t-pay#0', 't-hire#0', 't-other#0', 't-ok#1']) assert.equal((await o.as('dana', 'answer', { id, text: 'yes' })).ok, false, id);
  // Their own words can't turn an ordinary email into one about money.
  assert.deepEqual(await o.as('dana', 'decide', { kind: 'email', id: 'ok', choice: 'approve', body: 'Send 400 dollars today' }), { ok: false, why: 'money' });
  assert.deepEqual([o.decided, o.answered], [[], []]);
  assert.equal(D.aboutMoney('Kelly is in charge of the photos'), false);
});

test('a question is theirs only when its words were checked for them', (t) => {
  const o = office(t);
  o.tasks = [ask('t1', 'mia', 'Which photo?')];
  o.board = () => [{ ...o.tasks[0], humanQA: undefined }];
  assert.deepEqual(o.needs('dana'), []);
  o.board = () => o.tasks;
  assert.deepEqual(o.needs('dana'), ['t1#0']);
  const [e] = withAnswer(o.tasks[0].humanQA, 0, 'The red one', 'Dana', '2026-12-28T11:00:00Z');
  assert.deepEqual([e.a, e.answeredBy], ['The red one', 'Dana']);
});

test('someone who can only view decides nothing and gets no copy of a file', async (t) => {
  const o = office(t, ['dana', 'al']);
  fs.writeFileSync(path.join(o.folder('mia'), 'post.md'), 'Spring');
  o.mail = [mail('m1', 'mia', { files: { items: [{ name: 'a.pdf' }] } })];
  o.tasks = [ask('t1', 'mia', 'Which photo?')];
  assert.equal((await o.as('al', 'decide', { kind: 'email', id: 'm1', choice: 'approve' })).ok, false);
  assert.equal((await o.as('al', 'answer', { id: 't1#0', text: 'red' })).ok, false);
  assert.equal((await o.as('al', 'attachment', { id: 'm1', index: 0 })).ok, false);
  assert.equal((await o.as('al', 'file', { agent: 'mia', path: 'post.md' })).file.text, 'Spring', 'reading is what they were given');
  assert.equal((await o.as('al', 'download', { agent: 'mia', path: 'post.md' })).ok, false);
  assert.equal((await o.as('dana', 'download', { agent: 'mia', path: 'post.md' })).bytes.toString(), 'Spring');
  assert.equal((await o.as('dana', 'attachment', { id: 'm1', index: 0 })).ok, true);
  assert.deepEqual(o.decided, []);
});

test('files: no other area, no way out by .., a full path or a hidden name', async (t) => {
  const o = office(t);
  fs.writeFileSync(path.join(o.folder('ty'), 'servers.md'), 'secret');
  fs.writeFileSync(path.join(o.folder('mia'), 'post.md'), 'Spring');
  fs.writeFileSync(path.join(o.folder('mia'), '.env'), 'secret');
  assert.deepEqual((await o.as('dana', 'files', { agent: 'mia' })).files.map((f) => f.path), ['post.md']);
  assert.deepEqual((await o.as('dana', 'files', { agent: 'ty' })).files, []);
  for (const [agent, p] of [['ty', 'servers.md'], ['mia', '../ty/servers.md'], ['mia', path.join(o.folder('ty'), 'servers.md')], ['mia', '.env'], ['god', 'ty/servers.md'], ['mia', 'post.md\0']]) {
    assert.deepEqual((await o.as('dana', 'file', { agent, path: p })).file, { ok: false, why: 'gone' }, p);
    assert.equal((await o.as('dana', 'download', { agent, path: p })).ok, false, p);
  }
});

// Making a link needs special rights on Windows.
test('files: a link inside the folder leads nowhere', { skip: process.platform === 'win32' }, async (t) => {
  const o = office(t);
  fs.writeFileSync(path.join(o.folder('ty'), 'servers.md'), 'secret');
  fs.symlinkSync(path.join(o.folder('ty'), 'servers.md'), path.join(o.folder('mia'), 'link.md'));
  fs.symlinkSync(o.folder('ty'), path.join(o.folder('mia'), 'dir'));
  assert.deepEqual((await o.as('dana', 'files', { agent: 'mia' })).files, []);
  for (const p of ['link.md', 'dir/servers.md']) {
    assert.deepEqual((await o.as('dana', 'file', { agent: 'mia', path: p })).file, { ok: false, why: 'gone' }, p);
    assert.equal((await o.as('dana', 'download', { agent: 'mia', path: p })).ok, false, p);
  }
});

test('a computer nobody knows can hand in an invite and nothing else; a code works once, for a day', async (t) => {
  const o = office(t, []);
  const stranger = 'f'.repeat(64), id = 'ab'.repeat(32);
  for (const act of D.DOOR_ACTIONS.filter((a) => a !== 'join')) assert.deepEqual(await o.as(stranger, act, { agent: 'mia', path: 'post.md', id: 'm1' }), { ok: false, why: 'unknown' }, act);
  for (const act of ['constructor', '__proto__', 'letIn', '', null, 7]) assert.equal((await o.as(stranger, act)).ok, false);
  const { code } = W.readInvite(o.desk.invite('p-dana', id, ['192.168.1.5:50000']));
  assert.ok(!fs.readFileSync(path.join(privateRoot(o.home), 'door.json'), 'utf8').includes(code), 'only its fingerprint is kept');
  assert.deepEqual(await o.as(stranger, 'join', { code: '0'.repeat(32) }), { ok: false, why: 'used' });
  assert.equal((await o.as(stranger, 'join', { code, computer: 'Dana\nLaptop' })).state, 'waiting');
  assert.deepEqual(await o.as('b'.repeat(64), 'join', { code }), { ok: false, why: 'used' }, 'used once');
  assert.equal((await o.as(stranger, 'files', { agent: 'mia' })).ok, false, 'waiting is not in');
  const [w] = o.desk.joining(id);
  assert.deepEqual([w.person, w.computer, w.check], ['Dana', 'Dana Laptop', W.checkNumber(id, stranger)]);
  assert.equal(o.desk.letIn(w.id, true), true);
  assert.equal((await o.as(stranger, 'join')).state, 'in');
  // Signed out: nothing more, from the next request.
  o.desk.signOut('p-dana');
  assert.deepEqual(await o.as(stranger, 'files', { agent: 'mia' }), { ok: false, why: 'unknown' });
  const late = W.readInvite(o.desk.invite('p-dana', id, [])).code;
  o.now += 25 * 3600_000;
  assert.deepEqual(await o.as(stranger, 'join', { code: late }), { ok: false, why: 'used' });
  assert.deepEqual(o.records.map((r) => r.slice(0, 2)), [['owner', 'approved'], ['owner', 'stopped']]);
});

test('someone taken off the People list is out from the next request', async (t) => {
  const o = office(t);
  assert.equal((await o.as('dana', 'ping')).ok, true);
  o.org.people = o.org.people.filter((p) => p.id !== 'p-dana');
  assert.deepEqual(await o.as('dana', 'files', { agent: 'mia' }), { ok: false, why: 'unknown' });
  assert.equal(o.desk.inUse(), false, 'and with nobody left the office listens to nothing');
});

test('an invite code survives a line break and catches a missing letter; only local addresses are kept', () => {
  const text = W.writeInvite({ office: 'ab'.repeat(32), code: 'cd'.repeat(16), addrs: ['192.168.1.5:50000', '10.0.0.9:50000', '8.8.8.8:50000'] });
  assert.deepEqual(W.readInvite(` ${text.slice(0, 40)}\n${text.slice(40)} `).addrs, ['192.168.1.5:50000', '10.0.0.9:50000']);
  assert.equal(W.readInvite(text.slice(0, -1)), null);
  for (const [ip, local] of [['10.1.2.3', true], ['172.16.0.1', true], ['172.32.0.1', false], ['192.168.0.1', true], ['::ffff:192.168.0.1', true], ['8.8.8.8', false], ['fe80::1', false], ['2001:db8::1', false]]) assert.equal(W.isLocal(ip), local, ip);
});

test('what an agent is told names who decided, and leaves their own words alone', () => {
  assert.equal(D.namedFor('The owner approved it. Tell the owner\'s client. "ask the owner"', 'Dana', 'ask the owner'), 'Dana approved it. Tell Dana\'s client. "ask the owner"');
  assert.match(D.personAnswered({ person: 'Dana', area: 'Marketing', card: 't1', title: 'Newsletter', raiser: 'Mia', q: 'Which photo?', a: 'The red one', nonce: 'n1' }).body, /is not the owner/);
});

// — the real connection, both ends on this computer —

async function line(t) {
  const o = office(t, []);
  const secret = randomBytes(32);
  let port;
  const server = new DoorServer({ desk: o.desk, secret: async () => secret, port: () => port, keepPort: (p) => { port = p; }, log: () => undefined });
  o.changed = () => server.recheck();
  o.port = () => port;
  t.after(() => server.close());
  const person = () => {
    let saved = null, key = null;
    const p = { parts: [] };
    p.link = new StaffLink({ load: () => saved, save: (s) => { saved = s; return true; }, key: (fresh) => (fresh || !key ? (key = randomBytes(32)) : key), computer: 'Laptop', state: () => undefined, parts: (x) => p.parts.push(x), waits: [50, 100, 200] });
    p.saved = () => saved;
    t.after(() => p.link.stop());
    return p;
  };
  const until = async (what, f, ms = 20_000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) assert.fail(`never: ${what}`); await W.sleep(25); } };
  const invite = (id) => o.desk.invite(id, server.officeId(), [`127.0.0.1:${port}`]);
  return { o, server, person, until, invite };
}
const status = (p) => p.link.now().state.status;

test('joining over the real connection: code, number, let in, live changes, signed out', { timeout: 90_000 }, async (t) => {
  const { o, server, person, until, invite } = await line(t);
  assert.equal(await server.open(), true);
  const dana = person();
  assert.equal(dana.link.join('hello'), 'code');
  assert.equal(dana.link.join(invite('p-dana')), null);
  await until('waiting', () => status(dana) === 'waiting');
  const [w] = o.desk.joining(server.officeId());
  assert.equal(dana.link.now().state.check, w.check, 'the same number on both screens');
  assert.equal(dana.link.now().view.me, undefined, 'nothing of the office before the yes');
  o.desk.letIn(w.id, true);
  await until('in', () => status(dana) === 'in');
  assert.equal(dana.link.now().view.me.name, 'Dana');
  o.mail = [mail('m1', 'mia')];
  await until('the new card', () => dana.link.now().view.needs?.length === 1, 8000);
  assert.deepEqual(Object.keys(dana.parts.at(-1)), ['needs'], 'only what changed is sent');
  assert.equal((await dana.link.ask('decide', { kind: 'email', id: 'm1', choice: 'approve' })).head.ok, true);
  assert.equal(o.decided[0][0], 'p-dana');
  fs.writeFileSync(path.join(o.folder('mia'), 'big.pdf'), Buffer.alloc(3_000_000, 7));
  assert.equal((await dana.link.ask('download', { agent: 'mia', path: 'big.pdf' })).bytes.length, 3_000_000);
  // As the app does it: with nobody left the office stops listening at once,
  // and they still hear why.
  o.changed = () => { if (o.desk.inUse()) server.recheck(); else void server.close(); };
  o.desk.signOut('p-dana');
  await until('ended', () => status(dana) === 'ended', 10_000);
  await until('closed', () => !server.isOpen());
  const at = o.port();
  assert.equal(await server.open(), true);
  assert.equal(o.port(), at, 'opened again on its own port');
  assert.deepEqual(dana.link.now().view, {}, 'nothing stays on screen');
});

test('the office closes and comes back, and a used code brings nobody in', { timeout: 120_000 }, async (t) => {
  const { o, server, person, until, invite } = await line(t);
  await server.open();
  const dana = person(), other = person();
  const code = invite('p-dana');
  dana.link.join(code);
  await until('waiting', () => status(dana) === 'waiting');
  other.link.join(code);
  await until('refused', () => other.link.now().state.problem === 'used');
  assert.equal(other.saved(), null);
  o.desk.letIn(o.desk.joining(server.officeId())[0].id, true);
  await until('in', () => status(dana) === 'in');
  await server.close();
  await until('away', () => status(dana) === 'away', 40_000);
  assert.equal(dana.link.now().view.me.name, 'Dana', 'the last view stays');
  await assert.rejects(() => dana.link.ask('ask', { text: 'hi' }), 'nothing is sent while away');
  await server.open();
  await until('back', () => status(dana) === 'in', 40_000);
  await dana.link.leave();
  assert.deepEqual([status(dana), dana.saved(), o.desk.hasJoined('p-dana')], ['none', null, false]);
});

test('only the office itself is spoken to, and callers with nothing to show are let go', { timeout: 40_000 }, async (t) => {
  const { o, server, person, until, invite } = await line(t);
  await server.open();
  const at = server.addresses()[0] ?? '127.0.0.1:1', port = Number(at.split(':')[1]);
  const me = W.identity(randomBytes(32));
  assert.equal(await W.reachOffice(me, 'ab'.repeat(32), `127.0.0.1:${port}`, 3000), null, 'another key answers: nothing is said to it');
  // A pretend office where the invite points gets no code from the app.
  const heard = [];
  const fake = W.doorServer(W.identity(randomBytes(32)), 4, 2000);
  fake.on('stream', (st) => heard.push(st));
  fake.on('sessionError', () => undefined);
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const dana = person();
  dana.link.join(o.desk.invite('p-dana', server.officeId(), [`127.0.0.1:${fake.address().port}`]));
  await until('found the real one by itself', () => status(dana) === 'waiting', 15_000);
  assert.equal(heard.length, 0);
  fake.close();
  // No key, junk, and a caller who says nothing.
  const tls = require('node:tls'), net = require('node:net');
  const over = (s) => new Promise((r) => { s.on('error', () => undefined); s.on('data', () => undefined); s.once('close', r); });
  await over(tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false, ALPNProtocols: ['h2'] }));
  const junk = net.connect(port, '127.0.0.1', () => junk.write('GET / HTTP/1.1\r\n\r\n'));
  await over(junk);
  const quiet = Array.from({ length: 20 }, () => over(net.connect(port, '127.0.0.1')));
  await Promise.all(quiet);
  const again = person();
  again.link.join(invite('p-lee'));
  await until('still open to the next', () => status(again) === 'waiting', 10_000);
});

test('a computer asks for one thing at a time until it is known, and only so much', { timeout: 30_000 }, async (t) => {
  const { server } = await line(t);
  await server.open();
  const port = Number((server.addresses()[0] ?? ':1').split(':')[1]);
  const c = await W.reachOffice(W.identity(randomBytes(32)), server.officeId(), `127.0.0.1:${port}`, 3000);
  const slow = W.openStream(c);
  await W.writeHead(slow, { v: D.DOOR_VERSION, do: 'files', agent: 'mia' });
  assert.deepEqual([(await W.readHead(slow, 1000)).why], ['unknown']);
  const big = W.openStream(c);
  const size = Buffer.alloc(4); size.writeUInt32BE(W.ASK_MAX + 1); big.write(size);
  await assert.rejects(() => W.readHead(big, 1000));
  await new Promise((r) => c.once('close', r));
});

test('only an app that knows the office finds it on the network', { timeout: 30_000 }, async (t) => {
  const { server } = await line(t);
  await server.open();
  assert.ok((await findOffice(server.officeId())).length > 0);
  assert.deepEqual(await findOffice('ab'.repeat(32), 600), []);
});
