// AgentDock on your phone: the phone app talks to this PC over your home Wi-Fi.
//
// - Off until you switch it on in Settings > Phone.
// - The phone finds the PC with a small broadcast on the local network (UDP 17442), then pairs with a
//   6-digit code shown in AgentDock (valid 5 minutes, 5 tries). Pairing gives the phone its own long random key;
//   only a hash of it is kept here. Remove a phone in Settings to cut it off.
// - The phone can only reach a short list of chat and agent routes (no files, terminal, scripts or settings).
//   Everything still needs the PC to be signed in to a Kapyari account.
import http from 'node:http';
import dgram from 'node:dgram';
import os from 'node:os';
import crypto from 'node:crypto';

const LAN_PORT = Number(process.env.AGENTDOCK_PHONE_PORT || 17441);
const DISCOVERY_PORT = 17442;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// What a paired phone may call (method + path). Everything else is refused.
const ALLOW = [
  ['GET', '/api/dashboard'], ['GET', '/api/sessions'], ['GET', '/api/session'], ['GET', '/api/models'], ['GET', '/api/account'],
  ['GET', '/api/groups'], ['GET', '/api/group'], ['GET', '/api/commands'], ['GET', '/api/cards'], ['GET', '/api/extras'],
  ['POST', '/api/session/new'], ['POST', '/api/session/send'], ['POST', '/api/session/stop'], ['POST', '/api/session/model'],
  ['POST', '/api/session/rename'], ['POST', '/api/session/archive'], ['POST', '/api/session/delete'], ['POST', '/api/session/queue'],
  ['POST', '/api/session/compact'], ['POST', '/api/groups/new'], ['POST', '/api/groups/send'], ['POST', '/api/groups/stop'],
  ['POST', '/api/profiles/add'], ['POST', '/api/profiles/launch'], ['POST', '/api/profiles/submit-code'], ['POST', '/api/profile/update'],
  ['POST', '/api/card/answer'], ['POST', '/api/upload'],
];

export function installPhone({ state, saveState, hubPort, hubToken }) {
  if (!state.phone || typeof state.phone !== 'object') state.phone = { on: false, devices: [] };
  if (!Array.isArray(state.phone.devices)) state.phone.devices = [];
  let code = null; // { value, until, tries }
  let lan = null, udp = null, lanErr = '';

  const lanIps = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  const deviceFor = (req) => {
    const m = /^Bearer\s+(\S{20,})$/.exec(String(req.headers.authorization || ''));
    if (!m) return null;
    const h = sha(m[1]);
    return state.phone.devices.find((d) => d.hash.length === h.length && crypto.timingSafeEqual(Buffer.from(d.hash), Buffer.from(h))) || null;
  };
  const send = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(obj)); };
  async function body(req, max = 16_000_000) { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Error('Too large'); chunks.push(c); } return Buffer.concat(chunks); }

  // Pass an allowed request on to the hub itself, with the hub's own key (which never leaves this PC).
  function forward(req, res, url, buf) {
    const p = http.request({ host: '127.0.0.1', port: hubPort, method: req.method, path: url.pathname + url.search, headers: { Host: `127.0.0.1:${hubPort}`, Authorization: 'Bearer ' + hubToken, 'Content-Type': req.headers['content-type'] || 'application/json', 'X-AgentDock-Phone': '1', ...(buf ? { 'Content-Length': buf.length } : {}) } }, (r) => {
      const h = { 'Content-Type': r.headers['content-type'] || 'application/octet-stream', 'Cache-Control': r.headers['cache-control'] || 'no-store', 'X-Content-Type-Options': 'nosniff' };
      res.writeHead(r.statusCode || 502, h);
      r.pipe(res);
    });
    p.on('error', () => send(res, 502, { error: 'AgentDock on the PC is not answering.' }));
    p.setTimeout(60_000, () => p.destroy());
    if (buf) p.end(buf); else p.end();
  }

  async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://phone');
      if (req.method === 'GET' && url.pathname === '/hello') return send(res, 200, { app: 'agentdock', name: os.hostname(), pairing: Boolean(code && code.until > Date.now()) });
      if (req.method === 'POST' && url.pathname === '/pair') {
        const data = JSON.parse((await body(req, 4096)).toString('utf8') || '{}');
        if (!code || code.until < Date.now()) return send(res, 403, { error: 'Open AgentDock on your PC, go to Settings > Phone and press Pair a phone.' });
        if (String(data.code || '').replace(/\D/g, '') !== code.value) {
          code.tries += 1;
          if (code.tries >= 5) code = null;
          return send(res, 403, { error: code ? 'That code is not right. Check it on the PC.' : 'Too many tries. Make a new code on the PC.' });
        }
        code = null;
        const key = crypto.randomBytes(32).toString('base64url');
        const dev = { id: crypto.randomBytes(6).toString('hex'), name: String(data.name || 'Phone').slice(0, 40), hash: sha(key), added: new Date().toISOString(), last: new Date().toISOString() };
        state.phone.devices.push(dev);
        saveState();
        return send(res, 200, { ok: true, key, device: dev.id, pc: os.hostname() });
      }
      const dev = deviceFor(req);
      if (!dev) return send(res, 401, { error: 'This phone is not paired any more. Pair it again.', unpaired: true });
      if (Date.now() - new Date(dev.last).getTime() > 60_000) { dev.last = new Date().toISOString(); saveState(); }
      if (req.method === 'GET' && url.pathname.startsWith('/media/')) return forward(req, res, url, null);
      if (!ALLOW.some(([m, p]) => m === req.method && p === url.pathname)) return send(res, 404, { error: 'Not available on the phone.' });
      const buf = req.method === 'POST' ? await body(req) : null;
      return forward(req, res, url, buf);
    } catch (e) { return send(res, 400, { error: e.message || 'Bad request' }); }
  }

  function start() {
    if (lan) return;
    lanErr = '';
    lan = http.createServer(handle);
    lan.on('error', (e) => { lanErr = e.code === 'EADDRINUSE' ? `Port ${LAN_PORT} is busy.` : e.message; try { lan.close(); } catch {} lan = null; });
    lan.listen(LAN_PORT, '0.0.0.0');
    udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    udp.on('message', (msg, rinfo) => {
      if (String(msg).trim() !== 'AGENTDOCK_DISCOVER') return;
      const reply = Buffer.from(JSON.stringify({ app: 'agentdock', name: os.hostname(), port: LAN_PORT, pairing: Boolean(code && code.until > Date.now()) }));
      udp.send(reply, rinfo.port, rinfo.address);
    });
    udp.on('error', () => { try { udp.close(); } catch {} udp = null; });
    udp.bind(DISCOVERY_PORT);
  }
  function stop() { try { lan?.close(); } catch {} try { udp?.close(); } catch {} lan = null; udp = null; code = null; }
  if (state.phone.on) start();

  return {
    view() {
      return { on: Boolean(state.phone.on), running: Boolean(lan), error: lanErr, port: LAN_PORT, ips: lanIps(), pc: os.hostname(),
        code: code && code.until > Date.now() ? { value: code.value, until: new Date(code.until).toISOString() } : null,
        devices: state.phone.devices.map((d) => ({ id: d.id, name: d.name, added: d.added, last: d.last })) };
    },
    setOn(on) { state.phone.on = Boolean(on); saveState(); if (on) start(); else stop(); return this.view(); },
    newCode() { if (!state.phone.on) this.setOn(true); code = { value: String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'), until: Date.now() + 5 * 60_000, tries: 0 }; return this.view(); },
    unpair(id) { state.phone.devices = state.phone.devices.filter((d) => d.id !== id); saveState(); return this.view(); },
  };
}
