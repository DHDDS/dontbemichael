'use strict';
/**
 * Runs the real relay program (relay/worker.js) on this computer, with a small
 * stand in for the parts of Cloudflare it uses: Durable Objects with sleeping
 * WebSockets. It shows that the program is right, not that Cloudflare is.
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createHash, webcrypto } = require('node:crypto');

class FakeResponse { constructor(body, o = {}) { this.body = body; this.status = o.status ?? 200; this.webSocket = o.webSocket; } }
class FakeRequest { constructor(url, o = {}) { this.url = url; this.headers = new Headers(o.headers ?? {}); } }
/** One end inside the relay; the other is a real socket to an app. */
class End {
  constructor() { this.open = true; this.wait = []; this.kept = null; }
  get readyState() { return this.open ? 1 : this.gone ? 3 : 2; }
  serializeAttachment(v) { this.kept = JSON.stringify(v); }
  deserializeAttachment() { return this.kept && JSON.parse(this.kept); }
  send(m) { if (!this.open) throw new Error('closed'); if (this.out) this.out(m); else this.wait.push(m); }
  close() { if (!this.open) return; this.open = false; if (this.hang) this.hang(); }
}
class Pair { constructor() { const e = new End(); this[0] = e; this[1] = e; } }

function load() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'relay', 'worker.js'), 'utf8')
    .replace(/^import .*$/m, '').replace('export default', 'const worker =').replace('export class Room', 'class Room');
  class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
  return new Function('DurableObject', 'WebSocketPair', 'Response', 'Request', 'crypto', `${src}\nreturn { worker, Room };`)(DurableObject, Pair, FakeResponse, FakeRequest, webcrypto);
}

/** `see` hears every byte that passes; `bend` may change it. */
async function startRelay({ limit = Infinity, see = () => undefined, bend = (b) => b } = {}) {
  const { worker, Room } = load();
  const rooms = new Map();
  const count = new Map();
  const raws = new Set();
  const env = {
    LIMIT: { limit: async ({ key }) => { count.set(key, (count.get(key) ?? 0) + 1); return { success: count.get(key) <= limit }; } },
    ROOM: {
      idFromName: (n) => n,
      get: (n) => {
        if (!rooms.has(n)) {
          const socks = [];
          const ctx = {
            socks, acceptWebSocket: (ws, tags) => { ws.tags = tags; socks.push(ws); }, getTags: (ws) => ws.tags,
            // As Cloudflare does: one that is closing stays listed until its other end answers.
            getWebSockets: (tag) => socks.filter((s) => !s.gone && (!tag || s.tags.includes(tag)))
          };
          rooms.set(n, { room: new Room(ctx, env), ctx });
        }
        return { fetch: (r) => rooms.get(n).room.fetch(r) };
      }
    }
  };
  const server = http.createServer((_q, r) => { r.writeHead(426); r.end(); });
  server.on('upgrade', async (q, raw, first) => {
    raws.add(raw);
    raw.on('error', () => undefined);
    raw.on('close', () => raws.delete(raw));
    // Node leaves these half open; a caller that hangs up is gone.
    raw.on('end', () => raw.end());
    const res = await worker.fetch(new FakeRequest(`http://relay${q.url}`, { headers: { ...q.headers, 'CF-Connecting-IP': q.socket.remoteAddress } }), env);
    if (res.status !== 101) { raw.end(`HTTP/1.1 ${res.status} No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`); return; }
    raw.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`);
    const ws = res.webSocket;
    const room = rooms.get(q.url.split('/')[2]).room;
    const frame = (op, b) => { const n = b.length; return Buffer.concat([n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.from([0x80 | op, 127, 0, 0, 0, 0, n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]), b]); };
    ws.out = (m) => raw.write(typeof m === 'string' ? frame(1, Buffer.from(m)) : frame(2, Buffer.from(m)));
    for (const m of ws.wait.splice(0)) ws.out(m);
    ws.hang = () => { if (!raw.stuck) raw.end(frame(8, Buffer.alloc(0))); };
    if (!ws.open) ws.hang();
    let held = first;
    const gone = () => { if (ws.gone) return; ws.gone = true; ws.open = false; room.webSocketClose(ws); };
    raw.on('close', gone);
    const take = (b) => {
      held = Buffer.concat([held, b]);
      for (;;) {
        if (held.length < 6) return;
        let n = held[1] & 127, at = 2;
        if (n === 126) { n = held.readUInt16BE(2); at = 4; } else if (n === 127) { if (held.length < 14) return; n = held.readUInt32BE(6); at = 10; }
        if (!(held[1] & 128)) { raw.destroy(); return; }
        if (held.length < at + 4 + n) return;
        const mask = held.subarray(at, at + 4);
        const body = Buffer.from(held.subarray(at + 4, at + 4 + n)).map((x, i) => x ^ mask[i & 3]);
        const op = held[0] & 15;
        held = held.subarray(at + 4 + n);
        if (op === 8) { raw.end(); gone(); return; }
        if (op === 9) { raw.write(frame(10, body)); continue; }
        if (op === 10) continue;
        if (op === 1) { room.webSocketMessage(ws, body.toString()); continue; }
        see(body, ws.tags);
        const out = bend(Buffer.from(body), ws.tags);
        room.webSocketMessage(ws, out.buffer.slice(out.byteOffset, out.byteOffset + out.length));
      }
    };
    raw.on('data', take);
    if (first.length) take(Buffer.alloc(0));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`, rooms,
    socks: (room) => (rooms.get(room)?.ctx.socks ?? []).filter((s) => s.open).map((s) => s.tags[0]),
    /** The other end of these lines vanished: nothing it does arrives, and nothing tells the relay. */
    freeze: () => { for (const r of raws) { r.stuck = true; r.removeAllListeners('data'); r.removeAllListeners('end'); r.removeAllListeners('close'); r.pause(); } },
    drop: () => { for (const r of raws) r.destroy(); },
    close: () => { for (const r of raws) r.destroy(); return new Promise((r) => server.close(r)); }
  };
}
module.exports = { startRelay };
