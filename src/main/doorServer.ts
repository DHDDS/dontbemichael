/**
 * The office's end of the connection (docs/designs/office-for-several-people.md,
 * step 8). It listens on the office's own network while someone has joined or
 * is invited, and passes each request to main/doorDesk.ts with the key of the
 * computer that sent it. It decides nothing itself.
 */
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { createSocket, type Socket } from 'node:dgram';
import { constants, type Http2SecureServer } from 'node:http2';
import type { Socket as NetSocket } from 'node:net';
import type { Duplex } from 'node:stream';
import { DOOR_VERSION, type OfficePart, type OfficeView } from '../shared/officeDoor';
import type { DoorDesk } from './doorDesk';
import { ASK_MAX, answers, doorServer, identity, isLocal, localNets, peerOf, readHead, sleep, within, writeBytes, writeHead, type Conn } from './doorWire';

/** Where an employee's app asks "is my office here?" when its address changed. */
export const FIND_PORT = 47815;
/** A computer nobody knows is hung up on after this long. */
const STRANGER_MS = 8000;
const STRANGERS_MAX = 12;
const STREAMS_MAX = 12;
const LOOK_MS = 1500;
/** A quiet line still says something this often, so both ends notice a break. */
const BEAT_MS = 10_000;

export const findHash = (office: string, nonce: string, way: 'ask' | 'here'): string => createHash('sha256').update(`door-find\n${way}\n${office}\n${nonce}`).digest('hex');
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export interface DoorServerDeps {
  desk: DoorDesk;
  /** The office's own key, kept locked to this computer. Null when it can't be read now. */
  secret: () => Promise<Buffer | null>;
  port: () => number | undefined;
  keepPort: (port: number) => void;
  log: (e: Record<string, unknown>) => void;
}
interface Line {
  conn: Conn; key: string; personId: string | null; wake: () => void;
  /** The stream it hears changes on, once it watches. */
  watching?: Duplex;
}

export class DoorServer {
  private server: Http2SecureServer | null = null;
  private finder: Socket | null = null;
  private id = '';
  private port = 0;
  private lines = new Set<Line>();
  /** Computers that have not shown a known key yet. */
  private strangers = new Set<NetSocket>();
  private sockets = new Set<NetSocket>();
  private starting: Promise<boolean> | null = null;
  private stopped = false;
  private closing: Promise<void> | null = null;
  constructor(private readonly deps: DoorServerDeps) {}

  /** The office's id: what a computer checks it is talking to. */
  officeId(): string { return this.id; }
  addresses(): string[] { return localNets().map((n) => `${n.address}:${this.port}`); }
  isOpen(): boolean { return !!this.server; }

  /** Listen, unless it already does. */
  open(): Promise<boolean> {
    if (this.server) return Promise.resolve(true);
    this.stopped = false;
    return (this.starting ??= this.start().catch((e) => { console.error('[door] open', e); return false; }).finally(() => { this.starting = null; }));
  }
  private async start(): Promise<boolean> {
    // The last one still has its port.
    if (this.closing) await this.closing;
    const key = await this.deps.secret();
    if (!key) return false;
    const me = identity(key);
    let port = this.deps.port() ?? randomInt(49152, 65000);
    let server: Http2SecureServer | null = null;
    for (let i = 0; !server; i++) {
      const s = doorServer(me, STREAMS_MAX, STRANGER_MS);
      this.greet(s);
      try { await new Promise<void>((ok, no) => { s.once('error', no); s.listen(port, '0.0.0.0', () => { s.off('error', no); ok(); }); }); server = s; } catch (e) { if (i >= 5) throw e; port = randomInt(49152, 65000); }
    }
    server.on('error', (e) => console.error('[door] server', e));
    if (this.stopped) { server.close(); return false; }
    this.server = server;
    this.port = port;
    this.id = me.id;
    if (port !== this.deps.port()) this.deps.keepPort(port);
    this.find();
    this.deps.log({ kind: 'door-open' });
    return true;
  }
  close(): Promise<void> {
    this.stopped = true;
    const server = this.server;
    if (!server) return this.closing ?? Promise.resolve();
    this.server = null;
    this.finder?.close();
    this.finder = null;
    return (this.closing = (async () => {
      const done = new Promise<void>((r) => server.close(() => r()));
      // Often it closes because the last person was signed out: they hear it.
      await Promise.all([...this.lines].map((l) => this.endLine(l)));
      for (const c of this.sockets) c.destroy();
      await done;
      this.deps.log({ kind: 'door-closed' });
    })().finally(() => { this.closing = null; }));
  }
  private hangUp(l: Line): void { this.lines.delete(l); l.conn.destroy(); l.wake(); }
  /** Hangs up, and first says so to someone who may not be here any more:
   *  their app then clears its screen instead of waiting for the office. */
  private async endLine(l: Line): Promise<void> {
    let out = false;
    try { out = !!l.personId && this.deps.desk.personOf(l.key)?.id !== l.personId; } catch { /* can't be read now: only closed */ }
    // Nothing more is taken from it from here on.
    this.lines.delete(l);
    if (out && l.watching) {
      const st = l.watching;
      await within((async () => { await writeHead(st, { ok: false, why: 'unknown' }); st.end(); await new Promise<void>((r) => { l.conn.once('close', () => r()); }); })(), 1000).catch(() => undefined);
    }
    this.hangUp(l);
  }

  /** Who may be here changed: whoever may not is cut off now. */
  recheck(): void {
    for (const l of [...this.lines]) {
      if (!l.personId) continue;
      let now: string | null = null;
      try { now = this.deps.desk.personOf(l.key)?.id ?? null; } catch { /* can't be read now: closed */ }
      if (now !== l.personId) void this.endLine(l); else l.wake();
    }
  }
  /** Something they see may have changed. */
  wake(): void { for (const l of this.lines) l.wake(); }

  private greet(server: Http2SecureServer): void {
    server.prependListener('connection', (c: NetSocket) => {
      c.on('error', () => undefined);
      // The office's own network, or this computer, and a few at a time.
      if (!isLocal(c.remoteAddress ?? '') || this.strangers.size >= STRANGERS_MAX) { c.destroy(); return; }
      this.sockets.add(c);
      this.strangers.add(c);
      // Whoever says nothing, or never finishes saying hello, is let go.
      const t = setTimeout(() => { if (this.strangers.has(c)) c.destroy(); }, STRANGER_MS);
      c.once('close', () => { clearTimeout(t); this.sockets.delete(c); this.strangers.delete(c); });
    });
    server.on('tlsClientError', () => undefined);
    server.on('sessionError', () => undefined);
    server.on('session', (conn) => {
      conn.on('error', () => undefined);
      const key = peerOf(conn);
      if (!key) { conn.destroy(); return; }
      this.serve(conn, key);
    });
  }

  private serve(conn: Conn, key: string): void {
    const person = this.deps.desk.personOf(key);
    let wake: () => void = () => undefined;
    const line: Line = { conn, key, personId: person?.id ?? null, wake: () => wake() };
    if (person) {
      // Known: it no longer counts against the few unknown ones.
      const port = conn.socket.remotePort, at = conn.socket.remoteAddress;
      for (const c of this.strangers) if (c.remotePort === port && c.remoteAddress === at) this.strangers.delete(c);
      this.deps.desk.seen(person.id, true);
    }
    this.lines.add(line);
    let open = 0;
    conn.on('stream', (st) => {
      st.on('error', () => undefined);
      if (!this.lines.has(line) || open >= (line.personId ? STREAMS_MAX : 1)) { st.close(constants.NGHTTP2_REFUSED_STREAM); return; }
      open++;
      void (async () => {
        try {
          st.respond({ ':status': 200 });
          const m = await within(readHead(st, ASK_MAX), STRANGER_MS);
          if (m.do === 'watch' && m.v === DOOR_VERSION) { await this.watch(line, st, (w) => { wake = w; }); return; }
          const r = await this.deps.desk.handle(key, m);
          await writeHead(st, r.head);
          if (r.bytes) await writeBytes(st, r.bytes);
          st.end();
          if (m.do === 'leave') { await sleep(300); this.recheck(); }
        } catch (e) {
          if (!st.destroyed) { console.error('[door] request', (e as Error)?.message ?? e); st.close(constants.NGHTTP2_INTERNAL_ERROR); }
        } finally { open--; }
      })();
    });
    conn.once('close', () => {
      this.lines.delete(line);
      wake();
      if (line.personId && ![...this.lines].some((l) => l.personId === line.personId)) this.deps.desk.seen(line.personId, false);
    });
  }

  /** Sends each part of what they see when it changed, for as long as they are here. */
  private async watch(line: Line, send: Duplex, onWake: (w: () => void) => void): Promise<void> {
    if (!line.personId) { await writeHead(send, { ok: false, why: 'unknown' }); send.end(); return; }
    // Their app came back: the line it had is gone. Not before it asks, so a
    // connection it gave up on never ends the one it uses.
    for (const l of [...this.lines]) if (l !== line && l.personId === line.personId) this.hangUp(l);
    line.watching = send;
    const sent = new Map<OfficePart, string>();
    let last = 0;
    while (this.lines.has(line)) {
      const woken = new Promise<void>((r) => onWake(r));
      const me = this.deps.desk.personOf(line.key);
      if (me?.id !== line.personId) { void this.endLine(line); return; }
      const view: OfficeView | null = this.deps.desk.view(me.id);
      if (!view) break;
      const parts: Partial<OfficeView> = {};
      for (const k of Object.keys(view) as OfficePart[]) {
        const s = JSON.stringify(view[k]);
        if (sent.get(k) === s) continue;
        sent.set(k, s);
        (parts as Record<string, unknown>)[k] = view[k];
      }
      if (Object.keys(parts).length || Date.now() - last > BEAT_MS) {
        last = Date.now();
        await writeHead(send, { ok: true, parts });
        // A laptop that was closed or left the network says nothing: they are away.
        if (!Object.keys(parts).length && !(await answers(line.conn, BEAT_MS))) break;
      }
      await Promise.race([woken, sleep(LOOK_MS)]);
    }
    // Being told goodbye: endLine hangs up.
    if (this.lines.has(line)) this.hangUp(line);
  }

  /** Answers "is my office here?" from an app that knows the office's id, and
   *  nobody else. The answer is only an address: the connection proves who it is. */
  private find(): void {
    const s = createSocket({ type: 'udp4', reuseAddr: true });
    s.on('error', () => { try { s.close(); } catch { /* closed */ } if (this.finder === s) this.finder = null; });
    s.on('message', (raw, from) => {
      const m = /^DBM\? ([0-9a-f]{32}) ([0-9a-f]{64})$/.exec(raw.toString('latin1'));
      if (!m || !isLocal(from.address) || !same(m[2], findHash(this.id, m[1], 'ask'))) return;
      s.send(`DBM! ${findHash(this.id, m[1], 'here')} ${this.port}`, from.port, from.address, () => undefined);
    });
    s.bind(FIND_PORT);
    this.finder = s;
  }
}
