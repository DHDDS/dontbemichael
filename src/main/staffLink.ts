/**
 * An employee's end of the connection (docs/designs/office-for-several-people.md,
 * step 8): one app, one office. It keeps this computer's key and where the
 * office was last found, comes back by itself after a break, and holds only
 * what the office last sent. It keeps nothing of the office's on disk.
 */
import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { DOOR_VERSION, type JoinProblem, type OfficePart, type OfficeView, type StaffState } from '../shared/officeDoor';
import { FIND_PORT, findHash } from './doorServer';
import { TELL_MAX, checkNumber, identity, isLocal, localNets, openStream, reachOffice, readBytes, readHead, readInvite, sleep, within, writeHead, type Conn, type Identity } from './doorWire';

export interface StaffOffice { office: string; addrs: string[]; joined: boolean; code?: string; business?: string; person?: string }
export interface StaffLinkDeps {
  load: () => StaffOffice | null;
  /** False when it could not be kept. */
  save: (o: StaffOffice | null) => boolean;
  /** This computer's key for the office; made once for each office. */
  key: (fresh: boolean) => Buffer | null;
  computer: string;
  state: (s: StaffState) => void;
  parts: (p: Partial<OfficeView>) => void;
  /** Milliseconds to wait before trying again; the tests make it short. */
  waits?: number[];
}
const WAITS = [500, 1000, 2000, 4000];
const CONNECT_MS = 3000;
const ASK_MS = 45_000;
/** Longer than the office's own beat. */
const QUIET_MS = 25_000;

export class StaffLink {
  private conn: Conn | null = null;
  private state: StaffState = { status: 'none' };
  private view: Partial<OfficeView> = {};
  private round = 0;
  private nudge: () => void = () => undefined;
  constructor(private readonly deps: StaffLinkDeps) {}

  now(): { state: StaffState; view: Partial<OfficeView> } { return { state: this.state, view: this.view }; }
  private say(s: StaffState): void {
    if (JSON.stringify(s) === JSON.stringify(this.state)) return;
    this.state = s;
    this.deps.state(s);
  }
  private named(o: StaffOffice): Pick<StaffState, 'business' | 'person' | 'seen'> { return { ...(o.business ? { business: o.business } : {}), ...(o.person ? { person: o.person } : {}), ...(this.view.me ? { seen: true } : {}) }; }

  /** With an office saved, go to it. */
  start(): void {
    const o = this.deps.load();
    if (o) void this.run(o);
  }
  /** Use an invite: true when it is one, and the way there has begun. */
  join(text: string): JoinProblem | null {
    const i = readInvite(text);
    if (!i) return 'code';
    if (!this.deps.key(true)) return 'notSaved';
    const o: StaffOffice = { office: i.office, addrs: i.addrs, joined: false, code: i.code };
    if (!this.deps.save(o)) return 'notSaved';
    this.view = {};
    this.stop();
    void this.run(o);
    return null;
  }
  /** Try now instead of after the wait: the computer woke, or the person asked. */
  again(): void { this.nudge(); }
  stop(): void {
    this.round++;
    this.nudge();
    this.hangUp();
  }
  /** The person leaves the office: told when it can be, forgotten either way. */
  async leave(): Promise<void> {
    try { await within(this.ask('leave', {}), 3000); } catch { /* the owner can sign this computer out too */ }
    this.stop();
    this.view = {};
    this.deps.save(null);
    this.say({ status: 'none' });
  }

  private async run(first: StaffOffice): Promise<void> {
    const round = ++this.round;
    const live = (): boolean => round === this.round;
    let o = first;
    const keep = (patch: Partial<StaffOffice>): void => { o = { ...o, ...patch }; this.deps.save(o); };
    const secret = this.deps.key(false);
    if (!secret) { this.say({ status: 'ended', problem: 'notSaved', ...this.named(o) }); return; }
    const me = identity(secret);
    const check = checkNumber(o.office, me.id);
    const waits = this.deps.waits ?? WAITS;
    let tries = 0;
    while (live()) {
      this.say(o.joined ? { status: this.view.me ? 'away' : 'connecting', ...this.named(o) } : this.state.status === 'waiting' ? this.state : { status: 'joining', ...this.named(o) });
      const conn = await this.reach(me, o);
      if (!live()) { conn?.conn.destroy(); return; }
      if (!conn) {
        tries++;
        if (!o.joined && this.state.status !== 'waiting' && tries >= 3) { this.say({ status: 'none', problem: 'notFound' }); this.deps.save(null); return; }
        if (o.joined) this.say({ status: 'away', ...this.named(o) });
        await this.pause(waits[Math.min(tries, waits.length) - 1]);
        continue;
      }
      tries = 0;
      if (conn.at !== o.addrs[0]) keep({ addrs: [conn.at, ...o.addrs.filter((a) => a !== conn.at)].slice(0, 8) });
      this.conn = conn.conn;
      try {
        if (!o.joined) {
          const r = await this.ask('join', { code: o.code ?? '', computer: this.deps.computer, again: this.state.status === 'waiting' });
          if (r.head.why === 'version') { this.say({ status: 'none', problem: 'version' }); this.deps.save(null); return; }
          if (r.head.ok !== true) { this.say({ status: 'none', problem: r.head.why === 'refused' ? 'refused' : 'used' }); this.deps.save(null); return; }
          keep({ business: typeof r.head.business === 'string' ? r.head.business : undefined });
          if (r.head.state !== 'in') {
            this.say({ status: 'waiting', check, ...this.named(o) });
            this.hangUp();
            await this.pause(this.deps.waits ? 60 : 2500);
            continue;
          }
          keep({ joined: true, code: undefined });
          this.hangUp();
          continue;
        }
        const end = await this.watch(conn.conn, o, keep, live);
        if (!live()) return;
        if (end) { this.say({ status: end, ...this.named(o) }); if (end === 'ended') this.view = {}; return; }
      } catch (e) { if (live()) console.error('[staff] line', (e as Error)?.message ?? e); }
      this.hangUp();
      if (live()) await this.pause(waits[0]);
    }
  }
  private hangUp(): void { this.conn?.destroy(); this.conn = null; }
  private async pause(ms: number): Promise<void> { await Promise.race([sleep(ms), new Promise<void>((r) => { this.nudge = r; })]); }

  /** The office where it last was, or wherever on this network it answers. All
   *  at once, since an address it left answers nothing; the first wins. */
  private reach(me: Identity, o: StaffOffice): Promise<{ conn: Conn; at: string } | null> {
    return new Promise((done) => {
      let got = false;
      const go = async (at: string): Promise<void> => {
        const conn = await reachOffice(me, o.office, at, CONNECT_MS);
        if (conn && got) conn.destroy(); else if (conn) { got = true; done({ conn, at }); }
      };
      void Promise.all([...o.addrs.map(go), findOffice(o.office).then((found) => Promise.all(got ? [] : found.filter((a) => !o.addrs.includes(a)).map(go)))]).then(() => done(null));
    });
  }

  private async watch(conn: Conn, o: StaffOffice, keep: (p: Partial<StaffOffice>) => void, live: () => boolean): Promise<'ended' | 'version' | null> {
    const st = openStream(conn);
    await writeHead(st, { v: DOOR_VERSION, do: 'watch' });
    st.end();
    while (live()) {
      const m = await within(readHead(st, TELL_MAX), QUIET_MS);
      if (m.ok !== true) return m.why === 'version' ? 'version' : m.why === 'unknown' ? 'ended' : null;
      const parts = (m.parts ?? {}) as Partial<OfficeView>;
      for (const k of Object.keys(parts) as OfficePart[]) (this.view as Record<string, unknown>)[k] = parts[k];
      if (parts.me && (parts.me.name !== o.person || parts.me.business !== o.business)) keep({ person: parts.me.name, business: parts.me.business });
      if (Object.keys(parts).length) this.deps.parts(parts);
      this.say({ status: 'in', business: this.view.me?.business, person: this.view.me?.name, seen: true });
    }
    return null;
  }

  /** One request. Throws when the office can't be reached. */
  async ask(act: string, args: Record<string, unknown>): Promise<{ head: Record<string, unknown>; bytes?: Buffer }> {
    const conn = this.conn;
    if (!conn) throw new Error('not connected');
    return within((async () => {
      const st = openStream(conn);
      await writeHead(st, { ...args, v: DOOR_VERSION, do: act });
      st.end();
      const head = await readHead(st, TELL_MAX);
      return typeof head.size === 'number' ? { head, bytes: await readBytes(st, head.size) } : { head };
    })(), act === 'download' || act === 'attachment' ? 5 * 60_000 : ASK_MS);
  }
}

/** Asks this network where the office is now. Only that office can answer. */
export function findOffice(office: string, ms = 1500): Promise<string[]> {
  return new Promise((done) => {
    const nonce = randomBytes(16).toString('hex');
    const want = `DBM! ${findHash(office, nonce, 'here')} `;
    const out = new Set<string>();
    const s = createSocket('udp4');
    const end = (): void => { try { s.close(); } catch { /* closed */ } done([...out]); };
    const t = setTimeout(end, ms);
    s.on('error', () => { clearTimeout(t); end(); });
    s.on('message', (raw, from) => { const m = raw.toString('latin1'); const port = Number(m.slice(want.length)); if (m.startsWith(want) && port > 0 && port < 65536 && isLocal(from.address)) out.add(`${from.address}:${port}`); });
    s.bind(0, () => {
      s.setBroadcast(true);
      for (const to of new Set([...localNets().map((n) => n.broadcast), '127.0.0.1'])) s.send(`DBM? ${nonce} ${findHash(office, nonce, 'ask')}`, FIND_PORT, to, () => undefined);
    });
  });
}
