/**
 * The way through the relay (relay/worker.js; docs/designs/
 * office-for-several-people.md, step 9; owner, 2026-12-28), for people outside
 * the office. The relay only passes bytes between two computers. What goes
 * through is the same sealed connection as on the office's own network
 * (main/doorWire.ts), so it can't read or change it, and it is trusted with
 * nothing: a relay that lies can only keep people out.
 *
 *  - Each person allowed from outside has a meeting place of their own. Its
 *    address is a hash of a secret only the office has, so the person can find
 *    the office there but not pose as it, and nobody else knows the address.
 *  - Both computers call out to the relay. No router is asked for anything.
 *  - The office waits there only while that person may come from outside.
 *
 * The relay speaks WebSocket, and the runtime inside the app has no client for
 * it, so the few lines of it that are needed are here.
 */
import { createHash, randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Duplex } from 'node:stream';
import { sleep } from './doorWire';

/** Bytes in one message, and the most taken from the relay in one. */
const PIECE = 64 * 1024;
const MESSAGE_MAX = 1024 * 1024;
const TEXT_MAX = 4096;
/** Often enough that a home router keeps the line open. */
const PING_MS = 25_000;
const QUIET_MS = 60_000;

export const newRoomSecret = (): string => randomBytes(32).toString('hex');
/** Where the two meet. The relay works out the same (relay/worker.js). */
export const roomOf = (secret: string): string => createHash('sha256').update(`door-room\n${secret}`).digest('hex').slice(0, 32);

const frame = (op: number, body: Buffer): Buffer => {
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x80 | op, 0x80 | n]) : n < 65536 ? Buffer.from([0x80 | op, 0xfe, n >> 8, n & 255]) : Buffer.from([0x80 | op, 0xff, 0, 0, 0, 0, n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  const mask = randomBytes(4);
  const out = Buffer.allocUnsafe(n);
  for (let i = 0; i < n; i++) out[i] = body[i] ^ mask[i & 3];
  return Buffer.concat([head, mask, out]);
};

const SMALL_A_SECOND = 60;

/** One line to the relay, as a stream of bytes. Short words from the relay
 *  itself come as 'words' and never mix with the bytes. */
export class RelayLine extends Duplex {
  private held: Buffer = Buffer.alloc(0);
  private words = '';
  private kind = 2;
  private heard = Date.now();
  private readonly beat: NodeJS.Timeout;
  constructor(private readonly raw: Duplex, first: Buffer) {
    super({ allowHalfOpen: false });
    raw.on('error', () => this.destroy());
    raw.on('close', () => this.destroy());
    raw.on('end', () => this.destroy());
    this.beat = setInterval(() => { if (Date.now() - this.heard > QUIET_MS) this.destroy(); else if (raw.writable) raw.write(frame(9, Buffer.alloc(0))); }, PING_MS);
    this.beat.unref?.();
    // What came with the greeting goes first, and whoever dialed is listening by then.
    setImmediate(() => { if (first.length) this.took(first); raw.on('data', (b: Buffer) => this.took(b)); });
  }
  /** To the relay: the office knows this caller, so later ones can't push it out. */
  kept(): void { if (this.raw.writable) this.raw.write(frame(1, Buffer.from('kept'))); }
  private second = 0;
  private small = 0;
  /** Frames that carry nothing for us: a few are normal, a stream of them only
   *  keeps this computer busy. */
  private tooMany(): boolean {
    const now = Math.floor(Date.now() / 1000);
    if (now !== this.second) { this.second = now; this.small = 0; }
    return ++this.small > SMALL_A_SECOND;
  }
  private took(b: Buffer): void {
    if (this.destroyed) return;
    this.heard = Date.now();
    this.held = this.held.length ? Buffer.concat([this.held, b]) : b;
    for (;;) {
      const h = this.held;
      if (h.length < 2) return;
      const op = h[0] & 15, fin = !!(h[0] & 0x80);
      let n = h[1] & 127, at = 2;
      if (n === 126) { if (h.length < 4) return; n = h.readUInt16BE(2); at = 4; } else if (n === 127) { if (h.length < 10) return; n = h.readUInt32BE(2) ? Infinity : h.readUInt32BE(6); at = 10; }
      // A server never masks, and nothing here is ever this long.
      if ((h[1] & 0x80) || (h[0] & 0x70) || n > MESSAGE_MAX) { this.destroy(); return; }
      if (h.length < at + n) return;
      const body = h.subarray(at, at + n);
      this.held = h.subarray(at + n);
      if (op === 8 || ((op > 2 || op === 1 || !n) && this.tooMany())) { this.destroy(); return; }
      if (op === 9) { if (this.raw.writable) this.raw.write(frame(10, body.subarray(0, 125))); continue; }
      if (op === 10) continue;
      if (op === 1 || op === 2) this.kind = op;
      if (this.kind === 2) { if (n && !this.push(Buffer.from(body))) this.raw.pause(); continue; }
      this.words += body.toString('utf8');
      if (this.words.length > TEXT_MAX) { this.destroy(); return; }
      if (fin) { const w = this.words; this.words = ''; this.emit('words', w); }
      if (this.destroyed) return;
    }
  }
  override _read(): void { this.raw.resume(); }
  override _write(b: Buffer, _enc: BufferEncoding, done: (e?: Error | null) => void): void {
    if (!this.raw.writable) { done(new Error('closed')); return; }
    const all: Buffer[] = [];
    for (let i = 0; i < b.length; i += PIECE) all.push(frame(2, b.subarray(i, i + PIECE)));
    this.raw.write(Buffer.concat(all), (e) => done(e));
  }
  override _final(done: () => void): void { if (this.raw.writable) this.raw.end(frame(8, Buffer.alloc(0))); done(); }
  override _destroy(e: Error | null, done: (e: Error | null) => void): void { clearInterval(this.beat); this.raw.destroy(); done(e); }
}

export type RelayPart = 'office' | 'line' | 'app';
/** A line to the relay for one part, or null when it can't be had now. */
export function dialRelay(relay: string, room: string, part: RelayPart, o: { secret?: string; line?: string; ms: number }): Promise<RelayLine | null> {
  return new Promise((done) => {
    const url = new URL(`/v1/${room}/${part}${o.line ? `/${o.line}` : ''}`, relay);
    const nonce = randomBytes(16).toString('base64');
    const want = createHash('sha1').update(`${nonce}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    // The secret goes in a header, which is not in anybody's list of addresses.
    const req = (url.protocol === 'http:' ? httpRequest : httpsRequest)(url, {
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': nonce, ...(o.secret ? { Authorization: `Bearer ${o.secret}` } : {}) }, agent: false
    });
    const no = (): void => { clearTimeout(t); req.destroy(); done(null); };
    const t = setTimeout(no, o.ms);
    req.on('error', no);
    req.on('response', (r) => { r.resume(); no(); });
    req.on('upgrade', (r, raw, first) => {
      clearTimeout(t);
      if (r.headers['sec-websocket-accept'] !== want) { raw.destroy(); done(null); return; }
      raw.setNoDelay?.(true);
      done(new RelayLine(raw, first));
    });
    req.end();
  });
}

/** An employee's way in: a line once the office is on the other end of it. */
export async function callOffice(relay: string, room: string, ms: number): Promise<RelayLine | null> {
  const until = Date.now() + ms;
  const line = await dialRelay(relay, room, 'app', { ms });
  if (!line) return null;
  line.on('error', () => undefined);
  const ok = await new Promise<boolean>((done) => {
    const t = setTimeout(() => done(false), Math.max(0, until - Date.now()));
    line.once('words', (w: string) => { clearTimeout(t); done(w === 'go'); });
    line.once('close', () => { clearTimeout(t); done(false); });
  });
  if (!ok) { line.destroy(); return null; }
  return line;
}

export interface Meeting { personId: string; secret: string }
const AGAIN_MS = [1000, 2000, 5000, 15_000, 30_000, 60_000];
/** Callers taken up at one meeting place in a minute. */
const CALLS_A_MINUTE = 240;

/** The office's side: waits at each person's meeting place and hands every
 *  caller there to `took`, with whose place it was. */
export class RelayWait {
  private readonly at = new Map<string, { personId: string; stop: () => void }>();
  constructor(private readonly deps: { relay: () => string | null; took: (line: RelayLine, personId: string) => void; log?: (e: Record<string, unknown>) => void; waits?: number[] }) {}

  /** Wait at exactly these places from now on. */
  sync(all: Meeting[]): void {
    const want = new Map(this.deps.relay() ? all.map((m) => [m.secret, m]) : []);
    for (const [secret, w] of this.at) if (!want.has(secret)) { this.at.delete(secret); w.stop(); }
    for (const m of want.values()) if (!this.at.has(m.secret)) this.at.set(m.secret, { personId: m.personId, stop: this.wait(m) });
  }
  close(): void { this.sync([]); }
  /** Try again now: the computer woke or found a network. */
  again(): void { const all = [...this.at].map(([secret, w]) => ({ secret, personId: w.personId })); this.close(); this.sync(all); }

  private wait(m: Meeting): () => void {
    let live = true;
    let now: RelayLine | null = null;
    let nudge: () => void = () => undefined;
    const room = roomOf(m.secret);
    const waits = this.deps.waits ?? AGAIN_MS;
    void (async () => {
      let tries = 0;
      const calls: number[] = [];
      while (live) {
        const relay = this.deps.relay();
        const line = relay ? await dialRelay(relay, room, 'office', { secret: m.secret, ms: 10_000 }) : null;
        if (!live) { line?.destroy(); return; }
        if (line) {
          const since = Date.now();
          now = line;
          line.on('error', () => undefined);
          // Bytes have no business here.
          line.on('data', () => line.destroy());
          line.on('words', (w: string) => {
            const id = /^call ([0-9a-f]{32})$/.exec(w)?.[1];
            while (calls.length && calls[0] < Date.now() - 60_000) calls.shift();
            if (!id || !live || calls.length >= CALLS_A_MINUTE) return;
            calls.push(Date.now());
            void dialRelay(relay!, room, 'line', { secret: m.secret, line: id, ms: 10_000 }).then((l) => { if (!l) return; l.on('error', () => undefined); if (live) this.deps.took(l, m.personId); else l.destroy(); });
          });
          await new Promise<void>((r) => line.once('close', () => r()));
          now = null;
          if (Date.now() - since > 60_000) tries = 0;
        }
        if (!live) return;
        const ms = waits[Math.min(tries++, waits.length - 1)];
        // Not all at the same moment after the relay was away.
        await Promise.race([sleep(ms * (0.75 + Math.random() / 2)), new Promise<void>((r) => { nudge = r; })]);
      }
    })().catch((e) => { console.error('[door] relay', e); });
    return () => { live = false; now?.destroy(); nudge(); };
  }
}
