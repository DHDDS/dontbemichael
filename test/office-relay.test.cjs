'use strict';
/**
 * Working from outside the office (owner, 2026-12-28, docs/designs/
 * office-for-several-people.md step 9): the real relay program, the office and
 * an employee's app together on this computer, and what a relay that lies, a
 * stranger and someone no longer allowed can do.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { Duplex } = require('node:stream');
const loadTs = require('./load-ts.cjs');
const D = loadTs('src/shared/officeDoor.ts');
const W = loadTs('src/main/doorWire.ts');
const R = loadTs('src/main/relayWire.ts');
const { startRelay } = require('./relay-stand-in.cjs');
const { mail, line, status } = require('./office-door-kit.cjs');

/** The office with the relay, wired as the app does it. Codes hold no local
 *  address, so whoever gets in came through the relay. */
async function far(t, opts) {
  const relay = await startRelay(opts);
  const k = await line(t, relay.url);
  k.relay = relay;
  k.wait = new R.RelayWait({ relay: () => relay.url, took: (l, id) => k.server.outside(l, id), waits: [30, 60, 100] });
  k.o.changed = () => { k.server.recheck(); k.wait.sync(k.server.isOpen() ? k.o.desk.meetings() : []); };
  t.after(async () => { k.wait.close(); await relay.close(); });
  // No answer to "is my office here?": this computer is far away.
  k.server.find = () => undefined;
  await k.server.open();
  k.invite = (id) => k.o.desk.invite(id, k.server.officeId(), []);
  k.join = async (id) => {
    const p = k.person();
    p.link.join(k.invite(id));
    await k.until(`${id} waits`, () => status(p) === 'waiting');
    const w = k.o.desk.joining().find((x) => x.personId === id);
    assert.equal(p.link.now().state.check, w.check);
    k.o.desk.letIn(w.id, true);
    await k.until(`${id} is in`, () => status(p) === 'in');
    return p;
  };
  return k;
}
const roomFor = (k, id) => k.o.desk.room(id);

test('someone allowed from outside joins, works and is signed out through the relay, which reads nothing', { timeout: 90_000 }, async (t) => {
  const passed = [];
  const k = await far(t, { see: (b) => passed.push(Buffer.from(b)) });
  k.o.desk.setOutside('p-dana', true);
  const dana = await k.join('p-dana');
  k.o.mail = [mail('m1', 'mia', { subject: 'Plainly readable subject' })];
  await k.until('the card', () => dana.link.now().view.needs?.length === 1, 8000);
  const big = randomBytes(6_000_000);
  fs.writeFileSync(path.join(k.o.folder('mia'), 'big.pdf'), big);
  const got = await dana.link.ask('download', { agent: 'mia', path: 'big.pdf' });
  assert.ok(got.bytes.equals(big), 'a large file comes whole');
  const all = Buffer.concat(passed).toString('latin1');
  assert.ok(all.length > big.length);
  for (const word of ['Plainly readable', 'Dana', 'Garden', 'Marketing']) assert.ok(!all.includes(word), word);
  // The relay went away for a moment: back by itself, no code needed.
  k.relay.drop();
  await k.until('away', () => status(dana) !== 'in', 5000);
  await k.until('back', () => status(dana) === 'in', 20_000);
  k.o.desk.signOut('p-dana');
  await k.until('ended', () => status(dana) === 'ended', 10_000);
});

test('the choice is the owner\'s: off means no place to meet, on again brings them back, signed out makes a new one', { timeout: 60_000 }, async (t) => {
  const k = await far(t);
  const code = W.readInvite(k.invite('p-dana'));
  assert.equal(code.room, undefined, 'no way in from outside unless allowed');
  assert.deepEqual([k.o.desk.meetings(), k.relay.rooms.size], [[], 0], 'the office contacts no relay for nobody');
  const lost = k.person();
  lost.link.join(k.invite('p-dana'));
  await k.until('not found', () => lost.link.now().state.problem === 'notFound', 20_000);
  k.o.desk.setOutside('p-dana', true);
  const dana = await k.join('p-dana');
  const was = roomFor(k, 'p-dana');
  assert.equal(dana.saved().room, was);
  k.o.desk.setOutside('p-dana', false);
  await k.until('cut off', () => status(dana) === 'away', 5000);
  await W.sleep(600);
  assert.equal(status(dana), 'away');
  assert.deepEqual(k.relay.socks(was), [], 'nobody waits there any more');
  assert.equal(k.o.desk.hasJoined('p-dana'), true, 'still welcome in the office');
  k.o.desk.setOutside('p-dana', true);
  await k.until('back from home, with no new code', () => status(dana) === 'in', 10_000);
  k.o.desk.signOut('p-dana');
  await k.until('ended', () => status(dana) === 'ended', 10_000);
  assert.notEqual(roomFor(k, 'p-dana'), was, 'the computer that left knows only the old place');
  await k.until('nobody left there', () => k.relay.socks(was).length === 0, 5000);
});

test('allowed later, someone who joined in the office learns where to call', { timeout: 60_000 }, async (t) => {
  const k = await far(t);
  const dana = k.person();
  dana.link.join(k.o.desk.invite('p-dana', k.server.officeId(), [`127.0.0.1:${k.o.port()}`]));
  await k.until('waiting', () => status(dana) === 'waiting');
  k.o.desk.letIn(k.o.desk.joining()[0].id, true);
  await k.until('in', () => status(dana) === 'in');
  assert.equal(dana.saved().room, undefined);
  k.o.desk.setOutside('p-dana', true);
  await k.until('told', () => dana.saved().room === roomFor(k, 'p-dana'), 8000);
});

test('one person\'s place is no use to another, and nobody can pose as the office there', { timeout: 60_000 }, async (t) => {
  const k = await far(t);
  k.o.desk.setOutside('p-dana', true);
  k.o.desk.setOutside('p-lee', true);
  await k.join('p-dana');
  const lee = await k.join('p-lee');
  // Lee's computer, with Lee's own key, at Dana's place.
  let theirs = lee.saved();
  const secret = randomBytes(32);
  k.o.desk.save({ joined: k.o.desk.read().joined.map((j) => (j.personId === 'p-lee' ? { ...j, key: W.identity(secret).id } : j)) });
  const at = await R.callOffice(k.relay.url, roomFor(k, 'p-dana'), 3000);
  const conn = await W.reachOffice(W.identity(secret), k.server.officeId(), at, 3000);
  if (conn) await new Promise((r) => { conn.once('close', r); if (conn.closed) r(); });
  assert.equal(at.destroyed, true, 'hung up on');
  // Knowing the place is not enough to wait there.
  const room = theirs.room;
  for (const s of [undefined, room.repeat(2), R.newRoomSecret()]) assert.equal(await R.dialRelay(k.relay.url, room, 'office', { secret: s, ms: 2000 }), null);
  assert.equal(await R.dialRelay(k.relay.url, room, 'line', { secret: R.newRoomSecret(), line: 'a'.repeat(32), ms: 2000 }), null);
  assert.equal(await R.dialRelay(k.relay.url, 'e'.repeat(32), 'app', { ms: 2000 }), null, 'nobody waits at a guessed place');
});

test('a relay that changes bytes, or sits in between with its own office, gets nothing', { timeout: 60_000 }, async (t) => {
  let bad = false;
  const k = await far(t, { bend: (b) => { if (bad && b.length > 40) b[30] ^= 1; return b; } });
  k.o.desk.setOutside('p-dana', true);
  const dana = await k.join('p-dana');
  bad = true;
  k.o.mail = [mail('m1', 'mia')];
  await k.until('the line ends', () => status(dana) !== 'in', 15_000);
  assert.equal(dana.link.now().view.needs.length, 0, 'nothing changed gets through');
  bad = false;
  await k.until('back', () => status(dana) === 'in', 20_000);
  // Another office answers where Dana's app calls: it is not the one it knows.
  const a = net.createServer(); await new Promise((r) => a.listen(0, '127.0.0.1', r));
  const heard = [];
  a.on('connection', (c) => W.greetCaller(W.identity(randomBytes(32)), c, 4, 2000, (s) => s.on('stream', (st) => heard.push(st))));
  const raw = net.connect(a.address().port, '127.0.0.1');
  assert.equal(await W.reachOffice(W.identity(randomBytes(32)), k.server.officeId(), raw, 3000), null);
  assert.equal(heard.length, 0);
  a.close();
});

test('strangers can\'t crowd anyone out, near or far', { timeout: 60_000 }, async (t) => {
  const k = await far(t);
  k.o.desk.setOutside('p-dana', true);
  k.o.desk.setOutside('p-lee', true);
  await k.join('p-dana');
  const room = roomFor(k, 'p-dana');
  // At Dana's place, silent callers over and over; Lee has a place of their own.
  let on = true;
  const crowd = (async () => { while (on) { await R.callOffice(k.relay.url, room, 500); await W.sleep(10); } })();
  const from = Date.now();
  await k.join('p-lee');
  assert.ok(Date.now() - from < 10_000);
  on = false;
  await crowd;
  // On the network: many silent callers from one address hold four places at most.
  const quiet = Array.from({ length: 25 }, () => { const s = net.connect(k.o.port(), '127.0.0.1'); s.on('error', () => undefined); return s; });
  await k.until('the oldest ones are let go', () => quiet.filter((s) => !s.closed).length <= 4, 3000);
  quiet.forEach((s) => s.destroy());
});

// Value: the limit counted callers already hung up on, so a burst kept every place.
test('callers from one place who come at the same moment still hold four places at most', async (t) => {
  const k = await far(t);
  k.o.desk.setOutside('p-dana', true);
  const burst = Array.from({ length: 12 }, () => new Duplex({ read() {}, write(_b, _e, done) { done(); } }));
  for (const c of burst) k.server.outside(c, 'p-dana');
  assert.deepEqual(burst.map((c) => c.destroyed), burst.map((_, i) => i < 8), 'the newest four stay');
  burst.forEach((c) => c.destroy());
});

test('someone known can\'t hold the office up', { timeout: 60_000 }, async (t) => {
  const k = await far(t);
  const secret = randomBytes(32), me = W.identity(secret);
  k.o.desk.save({ joined: [{ personId: 'p-dana', key: me.id, computer: 'Laptop', since: 1 }] });
  fs.writeFileSync(path.join(k.o.folder('mia'), 'big.pdf'), Buffer.alloc(8_000_000));
  const lines = [];
  for (let i = 0; i < 6; i++) lines.push(await W.reachOffice(me, k.server.officeId(), `127.0.0.1:${k.o.port()}`, 3000));
  await W.sleep(100);
  assert.equal(lines.filter((c) => c && !c.closed).length, 4, 'four lines at most, the newest');
  const c = lines.at(-1);
  // A copy they never take, then a second one.
  const slow = W.openStream(c); slow.pause();
  await W.writeHead(slow, { v: D.DOOR_VERSION, do: 'download', agent: 'mia', path: 'big.pdf' });
  await W.sleep(200);
  const more = W.openStream(c);
  await W.writeHead(more, { v: D.DOOR_VERSION, do: 'download', agent: 'mia', path: 'big.pdf' });
  assert.equal((await W.readHead(more, 1000)).why, 'busy');
  // And a line that never asks what is going on ends by itself.
  await new Promise((r) => { if (c.closed) r(); else c.once('close', r); });
});

test('an office whose line died unnoticed is found again', { timeout: 60_000 }, async (t) => {
  const k = await far(t);
  k.o.desk.setOutside('p-dana', true);
  k.invite('p-dana');
  k.o.changed();
  const place = k.o.desk.meetings()[0];
  await k.until('it waits', () => k.relay.socks(R.roomOf(place.secret)).includes('office'));
  // The network went and the relay never heard: the old line stays listed.
  k.relay.freeze();
  k.wait.again();
  await W.sleep(300);
  const line = await R.callOffice(k.relay.url, R.roomOf(place.secret), 3000);
  assert.ok(line, 'the call reaches the new line, not the dead one');
  line.destroy();
});

test('whoever learned of a place can\'t end the line of the person it belongs to', { timeout: 60_000 }, async (t) => {
  const k = await far(t);
  k.o.desk.setOutside('p-dana', true);
  const dana = await k.join('p-dana');
  const room = roomFor(k, 'p-dana');
  let away = 0;
  const end = Date.now() + 5000;
  while (Date.now() < end) { const l = await R.dialRelay(k.relay.url, room, 'app', { ms: 1000 }); setTimeout(() => l?.destroy(), 2000); if (status(dana) !== 'in') away++; await W.sleep(150); }
  assert.equal(away, 0);
});

test('waiting for the owner survives closing the app while the office is off', { timeout: 60_000 }, async (t) => {
  const k = await far(t);
  k.o.desk.setOutside('p-dana', true);
  const dana = k.person();
  dana.link.join(k.invite('p-dana'));
  await k.until('waiting', () => status(dana) === 'waiting');
  const { check } = dana.link.now().state;
  k.wait.close();
  await k.server.close();
  dana.link.stop();
  dana.link.start();
  await W.sleep(3000);
  assert.deepEqual([status(dana), dana.link.now().state.check], ['waiting', check]);
  await k.server.open();
  k.o.changed();
  k.o.desk.letIn(k.o.desk.joining()[0].id, true);
  await k.until('in', () => status(dana) === 'in');
});

test('an office that skips the number gets nobody', { timeout: 30_000 }, async (t) => {
  const { person, until } = await line(t);
  const id = W.identity(randomBytes(32)), heard = [];
  const fake = net.createServer((c) => W.greetCaller(id, c, 4, 2000, (conn) => conn.on('stream', async (st) => {
    st.respond({ ':status': 200 });
    const m = await W.readHead(st, 1e6).catch(() => ({})); heard.push(m.do);
    await W.writeHead(st, { ok: true, state: 'in', business: 'Garden' }); st.end();
  })));
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  t.after(() => fake.close());
  const dana = person();
  dana.link.join(W.writeInvite({ office: id.id, code: 'ab'.repeat(16), addrs: [`127.0.0.1:${fake.address().port}`] }));
  await until('refused', () => dana.link.now().state.problem === 'refused');
  assert.deepEqual([heard, dana.saved()], [['join'], null]);
});

test('a relay that floods a line with nothing is hung up on', { timeout: 30_000 }, async (t) => {
  const crypto = require('node:crypto');
  let gone = 0;
  const server = require('node:http').createServer();
  server.on('upgrade', (q, raw) => {
    raw.on('error', () => undefined); raw.on('close', () => { gone++; });
    raw.write(`HTTP/1.1 101 x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`);
    raw.write(Buffer.alloc(2_000_000, Buffer.from([0x89, 0])));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const l = await R.dialRelay(`http://127.0.0.1:${server.address().port}`, 'a'.repeat(32), 'office', { secret: 'b'.repeat(64), ms: 2000 });
  l.on('error', () => undefined);
  const from = Date.now();
  await new Promise((r) => { l.once('close', r); if (l.destroyed) r(); });
  assert.ok(Date.now() - from < 1000);
});
