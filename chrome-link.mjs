// Chrome link keeper. Holds the one link to the user's own Chrome so Chrome's "Allow remote debugging?"
// shows once per Chrome start, not once per hub restart. The hub talks to Chrome through here.
//
// - Runs on its own (started by cdp.mjs when needed), 127.0.0.1:17447, guarded by a key in .link-key.
// - The hub connects to ws://127.0.0.1:17447/link?key=..&to=<Chrome's browser ws url>.
// - Only ONE attempt to reach Chrome at a time. While Chrome's Allow is waiting, new hub connects wait
//   on that same attempt instead of opening a second popup.
// - When the hub goes away (restart), Chrome stays linked; sessions the old hub attached are detached.
// - GET /health, POST /unlink?key=.. (Disconnect in AgentDock really unlinks).
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.LINK_PORT || 17447);
const KEY_FILE = path.join(root, '.link-key');
const LOG = path.join(root, 'chrome-link.log');
let KEY;
try { KEY = fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch {}
if (!KEY) { KEY = crypto.randomBytes(24).toString('hex'); fs.writeFileSync(KEY_FILE, KEY); }
const log = (m) => { try { fs.appendFileSync(LOG, new Date().toISOString() + ' [keeper ' + process.pid + '] ' + m + String.fromCharCode(10)); } catch {} };

let up = null;        // { url, ws, open, waiting: Promise }
let client = null;    // { sock, sessions: Set }

function upstream(url) {
  if (up && up.url === url && (up.open || up.waiting)) return up.waiting || Promise.resolve();
  if (up) { try { up.ws.close(); } catch {} up = null; }
  const u = { url, ws: new WebSocket(url), open: false, waiting: null };
  up = u;
  log('link asked (Chrome shows Allow once)');
  u.waiting = new Promise((resolve, reject) => {
    u.ws.addEventListener('open', () => { u.open = true; u.waiting = null; log('linked'); resolve(); });
    u.ws.addEventListener('error', () => { if (!u.open) { u.waiting = null; if (up === u) up = null; reject(new Error('Chrome refused the link')); } });
  });
  u.ws.addEventListener('close', () => {
    if (up === u) up = null;
    if (u.open) log('link dropped (Chrome closed or Allow taken back)');
    if (client) { closeSock(client.sock); client = null; }
  });
  u.ws.addEventListener('message', (ev) => {
    const text = String(ev.data);
    if (text.includes('"Target.attachedToTarget"')) { try { const m = JSON.parse(text); if (m.params?.sessionId) client?.sessions.add(m.params.sessionId); } catch {} }
    if (text.startsWith('{"id":9000') ) return; // our own detach replies
    if (client) sendText(client.sock, text);
  });
  return u.waiting;
}

// ---- minimal WebSocket server side (RFC 6455): text frames, ping/pong, close ----
function frame(op, payload) {
  const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
  else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  head[0] = 0x80 | op;
  return Buffer.concat([head, payload]);
}
function sendText(sock, text) { if (!sock.destroyed) sock.write(frame(1, Buffer.from(text, 'utf8'))); }
function closeSock(sock) { try { sock.end(frame(8, Buffer.alloc(0))); } catch {} }

function readFrames(sock, onText, onClose) {
  let buf = Buffer.alloc(0), parts = [];
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const mOff = off; if (masked) off += 4;
      if (buf.length < off + len) return;
      let data = buf.subarray(off, off + len);
      if (masked) { const mask = buf.subarray(mOff, mOff + 4); data = Buffer.from(data); for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3]; }
      buf = buf.subarray(off + len);
      if (op === 8) { closeSock(sock); onClose(); return; }
      if (op === 9) { sock.write(frame(10, data)); continue; }
      if (op === 10) continue;
      parts.push(data);
      if (fin) { const all = Buffer.concat(parts); parts = []; onText(all.toString('utf8')); }
    }
  });
  sock.on('close', onClose);
  sock.on('error', () => {});
}

const okUrl = (u) => /^ws:\/\/(127\.0\.0\.1|localhost):\d+\/devtools\/browser\/[\w-]+$/.test(u);
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, linked: !!up?.open, waiting: !!up?.waiting })); }
  if (req.method === 'POST' && url.pathname === '/unlink' && safeEq(url.searchParams.get('key'), KEY)) {
    if (up) { log('unlinked (Disconnect pressed)'); try { up.ws.close(); } catch {} up = null; }
    res.writeHead(200); return res.end('{"ok":true}');
  }
  res.writeHead(404); res.end();
});

server.on('upgrade', async (req, sock) => {
  const url = new URL(req.url, 'http://x');
  const to = url.searchParams.get('to') || '';
  if (url.pathname !== '/link' || !safeEq(url.searchParams.get('key'), KEY) || !okUrl(to) || !req.headers['sec-websocket-key']) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  try { await upstream(to); } catch (e) { sock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); return; }
  if (sock.destroyed) return;
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  sock.setNoDelay(true);
  if (client) { dropClient(client); closeSock(client.sock); }
  const me = { sock, sessions: new Set() };
  client = me;
  readFrames(sock, (text) => { if (up?.open) up.ws.send(text); }, () => { if (client === me) { client = null; dropClient(me); } });
});

// The old hub's tab sessions are no use to the next one: let them go so Chrome doesn't keep them attached.
function dropClient(c) {
  if (!up?.open) return;
  let n = 900000000;
  for (const id of c.sessions) { try { up.ws.send(JSON.stringify({ id: n++, method: 'Target.detachFromTarget', params: { sessionId: id } })); } catch {} }
  c.sessions.clear();
}

server.on('error', (e) => { if (e.code === 'EADDRINUSE') process.exit(0); log('error ' + e.message); });
server.listen(PORT, '127.0.0.1', () => log('keeper started'));
process.on('uncaughtException', (e) => log('uncaught ' + (e?.stack || e)));
