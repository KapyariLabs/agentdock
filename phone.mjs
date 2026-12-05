// AgentDock on your phone: the phone app talks to this PC over your home Wi-Fi.
//
// - Off until you switch it on in Settings > Phone.
// - The phone finds the PC with a small broadcast on the local network (UDP 17442), then pairs with a
//   6-digit code shown in AgentDock (valid 5 minutes, 5 tries). Pairing gives the phone its own long random key;
//   only a hash of it is kept here. Remove a phone in Settings to cut it off.
// - The phone can only reach a short list of chat and agent routes (no files, terminal, scripts or settings).
//   Everything still needs the PC to be signed in to a Kapyari account.
// - Away from home: the phone and this PC swap sealed parcels through kapyarilabs.com/api/agentdock/relay.php.
//   Each parcel is locked with AES-256-GCM using a key made from the phone's pairing key (the website never has it),
//   so the relay only sees scrambled bytes. Old or repeated parcels are thrown away.
import http from 'node:http';
import dgram from 'node:dgram';
import os from 'node:os';
import crypto from 'node:crypto';

const LAN_PORT = Number(process.env.AGENTDOCK_PHONE_PORT || 17441);
const DISCOVERY_PORT = 17442;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const RELAY = process.env.AGENTDOCK_RELAY || 'https://kapyarilabs.com/api/agentdock/relay.php';
const PART = 600000;
// Names and key for one phone's relay boxes. hash = sha256 of the phone's key, which is all this PC keeps.
const relayFor = (hash) => ({ req: sha('agentdock-relay-req:' + hash), res: sha('agentdock-relay-res:' + hash), key: crypto.createHash('sha256').update('agentdock-relay-key:' + hash).digest() });
function seal(key, aad, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(aad));
  const out = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj))), c.final()]);
  return Buffer.concat([iv, out, c.getAuthTag()]).toString('base64');
}
function unseal(key, aad, b64) {
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 29) throw new Error('short');
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12)); d.setAAD(Buffer.from(aad)); d.setAuthTag(buf.subarray(buf.length - 16));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]).toString('utf8'));
}

// What a paired phone may call (method + path). Everything else is refused.
const ALLOW = [
  ['GET', '/api/dashboard'], ['GET', '/api/sessions'], ['GET', '/api/session'], ['GET', '/api/models'], ['GET', '/api/account'],
  ['GET', '/api/groups'], ['GET', '/api/group'], ['GET', '/api/commands'], ['GET', '/api/cards'], ['GET', '/api/extras'],
  ['POST', '/api/session/new'], ['POST', '/api/session/send'], ['POST', '/api/session/stop'], ['POST', '/api/session/model'],
  ['POST', '/api/session/rename'], ['POST', '/api/session/archive'], ['POST', '/api/session/delete'], ['POST', '/api/session/queue'],
  ['POST', '/api/session/compact'], ['POST', '/api/groups/new'], ['POST', '/api/groups/send'], ['POST', '/api/groups/stop'], ['POST', '/api/groups/archive'], ['POST', '/api/groups/delete'],
  ['POST', '/api/profiles/add'], ['POST', '/api/profiles/launch'], ['POST', '/api/profiles/submit-code'], ['POST', '/api/profile/update'],
  ['POST', '/api/card/answer'], ['POST', '/api/upload'], ['POST', '/api/profiles/remove'], ['POST', '/api/projects'],
  // Scripts and schedules (they run on the PC).
  ['GET', '/api/schedules'], ['GET', '/api/coordinator'], ['POST', '/api/coordinator/settings'], ['POST', '/api/coordinator/open'], ['GET', '/api/scripts/read'], ['POST', '/api/scripts/run'], ['POST', '/api/scripts/save'], ['POST', '/api/runs/stop'],
  ['POST', '/api/schedules/save'], ['POST', '/api/schedules/delete'], ['POST', '/api/schedules/toggle'], ['POST', '/api/schedules/run'],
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

  // The same, but collect the answer so it can be sealed and sent back through the relay.
  const failBody = Buffer.from(JSON.stringify({ error: 'AgentDock on the PC is not answering.' })).toString('base64');
  function forwardBuf(method, pathq, buf) {
    return new Promise((resolve) => {
      const p = http.request({ host: '127.0.0.1', port: hubPort, method, path: pathq, headers: { Host: `127.0.0.1:${hubPort}`, Authorization: 'Bearer ' + hubToken, 'Content-Type': 'application/json', 'X-AgentDock-Phone': '1', ...(buf ? { 'Content-Length': buf.length } : {}) } }, (r) => {
        const chunks = []; r.on('data', (c) => chunks.push(c));
        r.on('end', () => resolve({ s: r.statusCode || 502, ty: r.headers['content-type'] || '', b64: Buffer.concat(chunks).toString('base64') }));
        r.on('error', () => resolve({ s: 502, ty: 'application/json', b64: failBody }));
      });
      p.on('error', () => resolve({ s: 502, ty: 'application/json', b64: failBody }));
      p.setTimeout(60_000, () => p.destroy());
      if (buf) p.end(buf); else p.end();
    });
  }

  // ---------- Relay (phone away from home) ----------
  const relay = { running: false, ok: false, err: '', seen: new Map() };
  const relayOn = () => Boolean(state.phone.on && state.phone.away !== false && state.phone.devices.length);
  async function relayPut(box, mid, data) {
    const of = Math.max(1, Math.ceil(data.length / PART));
    for (let n = 0; n < of; n++) {
      const r = await fetch(`${RELAY}?a=put&box=${box}&mid=${mid}&n=${n}&of=${of}`, { method: 'POST', headers: { 'Content-Type': 'text/plain', 'User-Agent': 'AgentDock' }, body: data.slice(n * PART, (n + 1) * PART), signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error('Relay said ' + r.status);
    }
  }
  async function relayAnswer(dev, mid, data) {
    const k = relayFor(dev.hash);
    let reply;
    try {
      const q = unseal(k.key, 'req:' + mid, data);
      if (Math.abs(Date.now() - Number(q.t || 0)) > 5 * 60_000 || relay.seen.has(mid)) return; // old or repeated
      relay.seen.set(mid, Date.now());
      const method = q.m === 'POST' ? 'POST' : 'GET';
      const u = new URL(String(q.p || '/'), 'http://phone');
      const allowed = (method === 'GET' && u.pathname.startsWith('/media/')) || ALLOW.some(([m, p]) => m === method && p === u.pathname);
      if (!allowed) reply = { s: 404, ty: 'application/json', b64: Buffer.from(JSON.stringify({ error: 'Not available on the phone.' })).toString('base64') };
      else reply = await forwardBuf(method, u.pathname + u.search, method === 'POST' ? Buffer.from(String(q.b || ''), 'utf8') : null);
      if (Date.now() - new Date(dev.last).getTime() > 60_000) { dev.last = new Date().toISOString(); saveState(); }
    } catch { return; } // not sealed with this phone's key: ignore it
    try { await relayPut(k.res, mid, seal(k.key, 'res:' + mid, reply)); } catch {}
  }
  async function relayLoop() {
    if (relay.running) return;
    relay.running = true;
    let backoff = 2000;
    while (relayOn()) {
      const boxes = new Map(state.phone.devices.map((d) => [relayFor(d.hash).req, d]));
      try {
        relay.ctl = new AbortController();
        const r = await fetch(`${RELAY}?a=take&wait=20&box=${[...boxes.keys()].join(',')}`, { headers: { 'User-Agent': 'AgentDock' }, signal: AbortSignal.any([relay.ctl.signal, AbortSignal.timeout(45_000)]) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || 'The relay answered ' + r.status);
        relay.ok = true; relay.err = ''; backoff = 2000;
        for (const p of j.parcels || []) { const d = boxes.get(p.box); if (d) relayAnswer(d, String(p.mid), String(p.data)); }
        for (const [m, t] of relay.seen) if (Date.now() - t > 10 * 60_000) relay.seen.delete(m);
      } catch (e) {
        if (relay.ctl?.signal.aborted) continue; // new phone list: ask again straight away
        relay.ok = false; relay.err = /fetch failed|timeout|abort/i.test(e.message || '') ? 'Can\'t reach kapyarilabs.com' : (e.message || 'Can\'t reach kapyarilabs.com');
        await new Promise((r) => setTimeout(r, backoff)); backoff = Math.min(60_000, backoff * 2);
      }
    }
    relay.running = false; relay.ok = false;
  }
  const kick = () => { if (!relayOn()) return; if (relay.running) relay.ctl?.abort(); else relayLoop(); };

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
        setTimeout(kick, 500);
        return send(res, 200, { ok: true, key, device: dev.id, pc: os.hostname(), relay: state.phone.away !== false });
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
  kick();

  return {
    view() {
      return { on: Boolean(state.phone.on), running: Boolean(lan), error: lanErr, port: LAN_PORT, ips: lanIps(), pc: os.hostname(),
        away: state.phone.away !== false, relay: { on: relayOn(), ok: relay.ok, error: relay.ok ? '' : relay.err },
        code: code && code.until > Date.now() ? { value: code.value, until: new Date(code.until).toISOString() } : null,
        devices: state.phone.devices.map((d) => ({ id: d.id, name: d.name, added: d.added, last: d.last })) };
    },
    setOn(on) { state.phone.on = Boolean(on); saveState(); if (on) start(); else stop(); kick(); return this.view(); },
    setAway(on) { state.phone.away = Boolean(on); saveState(); kick(); return this.view(); },
    newCode() { if (!state.phone.on) this.setOn(true); code = { value: String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'), until: Date.now() + 5 * 60_000, tries: 0 }; return this.view(); },
    unpair(id) { state.phone.devices = state.phone.devices.filter((d) => d.id !== id); saveState(); kick(); return this.view(); },
  };
}
