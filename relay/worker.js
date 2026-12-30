/**
 * The relay for people who work from outside the office (docs/designs/
 * office-for-several-people.md, step 9). It runs on Cloudflare, one for every
 * office, and passes sealed bytes between two copies of the app. It can't read
 * them, keeps nothing and knows no names: only which meeting place, and which
 * internet addresses, are connected and when.
 *
 *   /v1/<room>/office       the office waits here (with its secret)
 *   /v1/<room>/app          an employee's app calls
 *   /v1/<room>/line/<id>    the office takes that call (with its secret)
 *
 * A room is a hash of the office's secret for one person, so only that office
 * can wait in it. An app that calls where nobody waits is told so and hung up
 * on. The app's side of this is src/main/relayWire.ts.
 */
import { DurableObject } from 'cloudflare:workers';

const MESSAGE_MAX = 256 * 1024;
/** Calls at one meeting place whose caller the office doesn't know yet. */
const CALLS_MAX = 3;
/** The office has to take a call within this. */
const TAKE_MS = 10_000;

const no = (status, words) => new Response(words, { status });
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export default {
  async fetch(req, env) {
    const m = /^\/v1\/([0-9a-f]{32})\/(office|app|line)(?:\/([0-9a-f]{32}))?$/.exec(new URL(req.url).pathname);
    if (!m || (m[2] === 'line') !== !!m[3]) return no(404, 'not found');
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return no(426, 'websocket only');
    // No page in a browser has any business here.
    if (req.headers.get('Origin')) return no(403, 'no');
    // The first four parts of a v6 address are one home or office.
    const ip = req.headers.get('CF-Connecting-IP') ?? '';
    if (env.LIMIT && !(await env.LIMIT.limit({ key: ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip })).success) return no(429, 'too many');
    if (m[2] !== 'app') {
      const secret = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') ?? '')?.[1];
      if (!secret) return no(401, 'no');
      const room = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`door-room\n${secret}`))).slice(0, 32);
      if (room !== m[1]) return no(401, 'no');
    }
    // The secret goes no further than this.
    return env.ROOM.get(env.ROOM.idFromName(m[1])).fetch(new Request(`https://room/${m[2]}/${m[3] ?? ''}`, { headers: { Upgrade: 'websocket' } }));
  }
};

/** One meeting place. It sleeps while nothing is said, with its lines open;
 *  what it has to know after that is on the lines themselves, as tags. */
export class Room extends DurableObject {
  async fetch(req) {
    const [, part, id] = new URL(req.url).pathname.split('/');
    const office = this.open('office').at(-1);
    if (part === 'app' && !office) return no(404, 'nobody here');
    if (part === 'line' && (!this.app(id) || this.open(`line ${id}`).length)) return no(404, 'gone');
    const [theirs, ours] = Object.values(new WebSocketPair());
    if (part === 'office') {
      // The newest one counts: the last may be a line that died unnoticed.
      for (const old of this.ctx.getWebSockets('office')) this.end(old);
      this.accept(ours, ['office']);
    } else if (part === 'line') {
      this.accept(ours, [`line ${id}`]);
      this.send(this.app(id), 'go');
    } else {
      // Only those the office doesn't know: nobody who learned of this place
      // can end the line of the person it belongs to.
      const calls = this.open('app').filter((w) => !this.about(w).kept);
      for (const old of calls.slice(0, Math.max(0, calls.length - CALLS_MAX + 1))) this.over(old);
      const call = hex(crypto.getRandomValues(new Uint8Array(16)));
      this.accept(ours, ['app', `app ${call}`]);
      this.send(office, `call ${call}`);
      setTimeout(() => { if (!this.open(`line ${call}`).length) this.over(ours); }, TAKE_MS);
    }
    return new Response(null, { status: 101, webSocket: theirs });
  }
  accept(ws, tags) { this.ctx.acceptWebSocket(ws, tags); ws.serializeAttachment({ at: Date.now() }); }
  about(ws) { return ws.deserializeAttachment() ?? { at: 0 }; }
  /** The lines still open, the oldest first. One whose other end vanished can
   *  stay listed as closing for a long time. */
  open(tag) { return this.ctx.getWebSockets(tag).filter((w) => w.readyState === 1).sort((a, b) => this.about(a).at - this.about(b).at); }
  app(id) { return this.open(`app ${id}`)[0]; }
  /** The other end of a line. */
  peer(ws) {
    for (const tag of this.ctx.getTags(ws)) {
      if (tag.startsWith('app ')) return this.open(`line ${tag.slice(4)}`)[0];
      if (tag.startsWith('line ')) return this.app(tag.slice(5));
    }
    return undefined;
  }
  send(ws, m) { try { ws?.send(m); } catch { this.end(ws); } }
  end(ws) { try { ws?.close(1000); } catch { /* closed */ } }
  /** Ends a line and what it was joined to. */
  over(ws) { this.end(this.peer(ws)); this.end(ws); }

  webSocketMessage(ws, m) {
    const to = this.peer(ws);
    // The office knows who this is.
    if (m === 'kept' && to && this.ctx.getTags(ws)[0].startsWith('line ')) { to.serializeAttachment({ ...this.about(to), kept: true }); return; }
    // Bytes only, and only once both ends are there.
    if (!to || typeof m === 'string' || m.byteLength > MESSAGE_MAX) { this.over(ws); return; }
    this.send(to, m);
  }
  webSocketClose(ws) { this.over(ws); }
  webSocketError(ws) { this.over(ws); }
}
