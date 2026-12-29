/**
 * What both ends of the office's door share (shared/officeDoor.ts): the
 * connection, one request per stream, and the invite code.
 *
 * It is TLS 1.3 from the app's own runtime, with HTTP/2 for the streams. Each
 * computer has one key, made here, and is known by that key alone: no name, no
 * certificate company. It runs on the office's own network, or through the
 * relay for people outside (main/relayWire.ts), and asks nothing of a router. The iroh library was tried first and dropped: it opened
 * a port on the router by itself, with no way to turn that off
 * (docs/designs/office-for-several-people.md, "The connection").
 */
import { createECDH, createHash, createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { connect as http2Connect, constants, createSecureServer, type Http2Session, type ServerHttp2Session } from 'node:http2';
import { networkInterfaces } from 'node:os';
import type { Duplex } from 'node:stream';
import { connect as tlsConnect, type TLSSocket } from 'node:tls';

/** From an employee's app, words and a header only. */
export const ASK_MAX = 128 * 1024;
/** From the office: a full board fits many times over. */
export const TELL_MAX = 8 * 1024 * 1024;
export const FILE_MAX = 50 * 1024 * 1024;
const CHUNK = 64 * 1024;
/** A piece nobody takes for this long: they are gone, or only hold on to it. */
const TAKE_MS = 30_000;
/** On its way at once: enough for a line around the world, and it bounds what
 *  the relay has to hold. */
const WINDOW = 1024 * 1024;
/** Through the relay less, so a slow line still answers in between. */
const FAR_WINDOW = 256 * 1024;

// — who each computer is —

export interface Identity { id: string; key: string; cert: string }
const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const n = body.length;
  return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), body]);
};
const idOf = (spki: Buffer): string => createHash('sha256').update(spki).digest('hex');
/** A computer's key and the certificate TLS wants around it, from its saved
 *  secret. The certificate says nothing: the other side looks at the key only. */
export function identity(secret: Buffer): Identity {
  const ec = createECDH('prime256v1');
  let d = Buffer.alloc(0);
  for (let i = 0; !d.length; i++) {
    const guess = createHash('sha256').update(`door-key ${i}\n`).update(secret).digest();
    // Almost every value is a key; the few that are not are passed over.
    try { ec.setPrivateKey(guess); d = guess; } catch { if (i > 8) throw new Error('no key'); }
  }
  const at = ec.getPublicKey();
  const b64 = (b: Buffer): string => b.toString('base64url');
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b64(d), x: b64(at.subarray(1, 33)), y: b64(at.subarray(33)) } });
  const spki = createPublicKey(key).export({ type: 'spki', format: 'der' });
  const how = der(0x30, Buffer.from('06082a8648ce3d040302', 'hex'));
  const name = der(0x30, der(0x31, der(0x30, Buffer.from('0603550403', 'hex'), der(0x0c, Buffer.from('door')))));
  const tbs = der(0x30, der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.from([1])), how, name,
    der(0x30, der(0x17, Buffer.from('200101000000Z')), der(0x17, Buffer.from('491231235959Z'))), name, spki);
  const whole = der(0x30, tbs, how, der(0x03, Buffer.from([0]), sign('sha256', tbs, key)));
  const pem = `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').replace(/(.{64})/g, '$1\n').trim()}\n-----END CERTIFICATE-----\n`;
  return { id: idOf(spki), key: key.export({ type: 'pkcs8', format: 'pem' }) as string, cert: pem };
}
/** The key the other side proved it holds. */
export function peerOf(session: Http2Session): string | null {
  try { const c = (session.socket as TLSSocket).getPeerX509Certificate(); return c ? idOf(c.publicKey.export({ type: 'spki', format: 'der' })) : null; } catch { return null; }
}

// — the connection —

export type Conn = Http2Session;
const TLS = { minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', rejectUnauthorized: false } as const;

/** The office's side of one caller, over whatever line it came in on. Every
 *  caller is asked for its key; who it is, is for `on.caller` to look up. The
 *  line belongs to this caller alone, so nothing has to be matched up by
 *  address, and it is closed whichever way this ends. */
export function greetCaller(me: Identity, raw: Duplex, streams: number, patience: number, caller: (conn: ServerHttp2Session, key: string) => void): void {
  const s = createSecureServer({ ...TLS, key: me.key, cert: me.cert, requestCert: true, allowHTTP1: false, handshakeTimeout: patience, settings: { enablePush: false, maxConcurrentStreams: streams, maxHeaderListSize: 4096 } });
  const end = (): void => { raw.destroy(); };
  const t = setTimeout(end, patience);
  raw.on('error', end);
  raw.once('close', () => clearTimeout(t));
  s.on('error', end);
  s.on('tlsClientError', end);
  s.on('sessionError', end);
  s.on('unknownProtocol', end);
  s.on('session', (conn) => {
    clearTimeout(t);
    conn.on('error', end);
    conn.once('close', end);
    const key = peerOf(conn);
    if (key) caller(conn, key); else end();
  });
  s.emit('connection', raw);
}
/** To the office at `at`, an address or a line through the relay, or null:
 *  nothing there, too slow, or another computer. */
export function reachOffice(me: Identity, office: string, at: string | Duplex, ms: number): Promise<Conn | null> {
  return new Promise((done) => {
    const window = typeof at === 'string' ? WINDOW : FAR_WINDOW;
    const s = http2Connect(`https://${typeof at === 'string' ? at : 'office'}`, {
      ...TLS, servername: '', key: me.key, cert: me.cert, settings: { enablePush: false, initialWindowSize: window },
      ...(typeof at === 'string' ? {} : { createConnection: () => tlsConnect({ ...TLS, servername: '', key: me.key, cert: me.cert, socket: at, ALPNProtocols: ['h2'] }) })
    });
    const no = (): void => { clearTimeout(t); s.destroy(); if (typeof at !== 'string') at.destroy(); done(null); };
    const t = setTimeout(no, ms);
    s.on('error', no);
    s.once('close', no);
    // Nothing is said to it before its key is the one in the invite.
    s.once('connect', () => { if (peerOf(s) !== office) return no(); clearTimeout(t); s.off('close', no); s.setLocalWindowSize(window); if (typeof at !== 'string') s.once('close', () => at.destroy()); done(s); });
  });
}
export function openStream(conn: Conn): Duplex {
  if (!('request' in conn) || conn.closed || conn.destroyed) throw new Error('not connected');
  const st = (conn as ReturnType<typeof http2Connect>).request({ [constants.HTTP2_HEADER_METHOD]: 'POST', [constants.HTTP2_HEADER_PATH]: '/' });
  st.on('error', () => undefined);
  return st;
}
/** True when the other side still answers. */
export const answers = (conn: Conn, ms: number): Promise<boolean> => new Promise((done) => {
  const t = setTimeout(() => done(false), ms);
  try { if (!conn.ping((e) => { clearTimeout(t); done(!e); })) { clearTimeout(t); done(false); } } catch { clearTimeout(t); done(false); }
});

async function exactly(s: Duplex, n: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  for (let left = n; left > 0;) {
    // All that is here, and what belongs to the next read goes back: asking for
    // a set size would find the same half of it over and over.
    const b = s.read() as Buffer | null;
    if (b) {
      parts.push(b.subarray(0, left));
      if (b.length > left) s.unshift(b.subarray(left));
      left -= Math.min(left, b.length);
      continue;
    }
    if (s.destroyed || s.readableEnded) throw new Error('cut short');
    await new Promise<void>((go) => {
      const on = (): void => { for (const e of ['readable', 'end', 'close', 'error']) s.off(e, on); go(); };
      for (const e of ['readable', 'end', 'close', 'error']) s.on(e, on);
    });
  }
  return Buffer.concat(parts);
}
export async function readHead(s: Duplex, max: number): Promise<Record<string, unknown>> {
  const n = (await exactly(s, 4)).readUInt32BE();
  if (n > max) throw new Error('too long');
  const v = JSON.parse((await exactly(s, n)).toString('utf8')) as unknown;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not understood');
  return v as Record<string, unknown>;
}
const put = (s: Duplex, b: Buffer): Promise<void> => new Promise((ok, no) => {
  const gone = (): void => { clearTimeout(t); no(new Error('cut short')); };
  const t = setTimeout(() => { s.off('close', gone); s.destroy(); no(new Error('not taken')); }, TAKE_MS);
  if (s.destroyed) return gone();
  s.once('close', gone);
  s.write(b, (e) => { clearTimeout(t); s.off('close', gone); if (e) no(e); else ok(); });
});
export async function writeHead(s: Duplex, v: object): Promise<void> {
  const body = Buffer.from(JSON.stringify(v), 'utf8');
  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  await put(s, Buffer.concat([size, body]));
}
export async function writeBytes(s: Duplex, bytes: Buffer): Promise<void> {
  for (let i = 0; i < bytes.length; i += CHUNK) await put(s, bytes.subarray(i, i + CHUNK));
}
export async function readBytes(s: Duplex, size: number): Promise<Buffer> {
  if (!Number.isInteger(size) || size < 0 || size > FILE_MAX) throw new Error('too long');
  return exactly(s, size);
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export async function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('no answer')), ms); })]); } finally { clearTimeout(t); }
}

// — the number both screens show —
//
// The employee's app first sends a hash of a number it picked (its promise),
// then the office sends one of its own, and only then does the app show the
// first. The six digits come from both and from both keys. Someone in between,
// who swapped the invite, has to fix their part before they learn the other,
// so they get one guess in a million, and each guess uses up an invite. Made
// from the keys alone, a match took a second to find (security review,
// 2026-12-28).
export const newSalt = (random: (n: number) => Buffer = randomBytes): string => random(32).toString('hex');
export const promiseOf = (salt: string): string => createHash('sha256').update(`door-promise\n${salt}`).digest('hex');
export const isSalt = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
export function checkNumber(office: string, computer: string, theirs: string, ours: string): string {
  const n = createHash('sha256').update(`door-check\n${office}\n${computer}\n${theirs}\n${ours}`).digest().readUIntBE(0, 6) % 1_000_000;
  const s = String(n).padStart(6, '0');
  return `${s.slice(0, 3)} ${s.slice(3)}`;
}

// — addresses —

const octets = (ip: string): number[] | null => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.replace(/^::ffff:/i, '')); const o = m?.slice(1).map(Number); return o?.every((n) => n < 256) ? o : null; };
/** An address on a private network or this computer. */
export function isLocal(ip: string): boolean {
  const o = octets(ip);
  return !!o && (o[0] === 10 || o[0] === 127 || (o[0] === 172 && o[1] >= 16 && o[1] < 32) || (o[0] === 192 && o[1] === 168) || (o[0] === 169 && o[1] === 254));
}
export const hostOf = (addr: string): string => addr.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');

export interface Net { address: string; broadcast: string }
export function localNets(): Net[] {
  return Object.values(networkInterfaces()).flat().filter((i): i is NonNullable<typeof i> => !!i && i.family === 'IPv4' && !i.internal && isLocal(i.address)).map((i) => {
    const a = octets(i.address)!, m = octets(i.netmask) ?? [255, 255, 255, 0];
    return { address: i.address, broadcast: a.map((n, k) => (n & m[k]) | (~m[k] & 255)).join('.') };
  });
}

// — the invite code —

const TAG = 'DBM';
/** `room`: where the relay brings them together, for someone who may come from
 *  outside. The relay's own address is in the app, never in a code: a changed
 *  code can't send anyone's app elsewhere. */
export interface Invite { office: string; code: string; addrs: string[]; room?: string }
export const newCode = (random: (n: number) => Buffer): string => random(16).toString('hex');
/** Everything the employee's app needs to find the office and know it is the
 *  right one. The last bytes catch a code that was not copied whole. */
export function writeInvite(i: Invite): string {
  const addrs = i.addrs.slice(0, 6).flatMap((a) => { const o = octets(hostOf(a)); const port = Number(/:(\d+)$/.exec(a)?.[1]); return o && port ? [Buffer.from([...o, port >> 8, port & 255])] : []; });
  const body = Buffer.concat([Buffer.from([i.room ? 3 : 2]), Buffer.from(i.office, 'hex'), Buffer.from(i.code, 'hex'), Buffer.from(i.room ?? '', 'hex'), ...addrs]);
  return `${TAG}-${Buffer.concat([body, createHash('sha256').update(body).digest().subarray(0, 4)]).toString('base64url')}`;
}
export function readInvite(text: string): Invite | null {
  const m = new RegExp(`${TAG}-([A-Za-z0-9_-]+)`).exec(text.replace(/\s+/g, ''));
  if (!m) return null;
  const all = Buffer.from(m[1], 'base64url');
  const body = all.subarray(0, -4);
  const start = body[0] === 3 ? 65 : 49;
  if (body.length < start || (body[0] !== 2 && body[0] !== 3) || (body.length - start) % 6 || !createHash('sha256').update(body).digest().subarray(0, 4).equals(all.subarray(-4))) return null;
  const addrs: string[] = [];
  for (let at = start; at < body.length; at += 6) addrs.push(`${[...body.subarray(at, at + 4)].join('.')}:${body.readUInt16BE(at + 4)}`);
  return { office: body.subarray(1, 33).toString('hex'), code: body.subarray(33, 49).toString('hex'), addrs: addrs.filter((a) => isLocal(hostOf(a))), ...(start === 65 ? { room: body.subarray(49, 65).toString('hex') } : {}) };
}
