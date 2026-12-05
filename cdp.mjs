import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const HUB_DIR = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_PORT_FILE = path.join(
  process.env.LOCALAPPDATA || '',
  'Google',
  'Chrome',
  'User Data',
  'DevToolsActivePort'
);

const KEY_CODES = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  Delete: { key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  Home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 },
  End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
};

// Every link to the user's own browser is noted here, with who asked, so repeated Allow prompts can be traced.
const LINK_LOG = path.join(path.dirname(fileURLToPath(import.meta.url)), 'chrome-link.log');
function noteLink(what, why = '') {
  try {
    const who = (new Error().stack || '').split('\n').slice(3, 7).map((l) => l.trim().replace(/^at /, '').replace(/\(file:.*\/(\w+\.mjs):(\d+):\d+\)/, '$1:$2')).join(' < ');
    const line = new Date().toISOString() + ' ' + '[hub ' + process.pid + '] ' + what + (why ? ' (' + why + ')' : '') + ' | ' + who + '\n';
    try { if (fs.statSync(LINK_LOG).size > 200_000) fs.writeFileSync(LINK_LOG, ''); } catch {}
    fs.appendFileSync(LINK_LOG, line);
  } catch {}
}

// Browsers agents can use, in the user's order (Settings > Browsers). Each one writes DevToolsActivePort
// into its profile folder once remote debugging is on.
const LAD = process.env.LOCALAPPDATA || '';
export const BROWSER_DIRS = {
  chrome: path.join(LAD, 'Google', 'Chrome', 'User Data'),
  edge: path.join(LAD, 'Microsoft', 'Edge', 'User Data'),
  brave: path.join(LAD, 'BraveSoftware', 'Brave-Browser', 'User Data'),
};
let browserOrder = ['chrome', 'edge', 'brave'];
export function setBrowserOrder(list) {
  const l = (Array.isArray(list) ? list : []).filter((k) => BROWSER_DIRS[k]);
  browserOrder = [...l, ...Object.keys(BROWSER_DIRS).filter((k) => !l.includes(k))];
}
export function activePortFile() {
  for (const k of browserOrder) {
    const f = path.join(BROWSER_DIRS[k], 'DevToolsActivePort');
    if (fs.existsSync(f)) return { k, f };
  }
  return null;
}

// When set, agents drive AgentDock's own built-in browser (its debugging port) instead of Chrome.
// ---- Link keeper (chrome-link.mjs) ----
const KEEPER_PORT = 17447;
async function keeperAlive() { try { return (await fetch('http://127.0.0.1:' + KEEPER_PORT + '/health', { signal: AbortSignal.timeout(800) })).ok; } catch { return false; } }
async function viaKeeper(realUrl) {
  try {
    if (!(await keeperAlive())) {
      const child = spawn(process.execPath, [path.join(HUB_DIR, 'chrome-link.mjs')], { cwd: HUB_DIR, detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
      for (let i = 0; i < 20 && !(await keeperAlive()); i++) await new Promise((r) => setTimeout(r, 150));
    }
    const key = fs.readFileSync(path.join(HUB_DIR, '.link-key'), 'utf8').trim();
    if (!key) return realUrl;
    return 'ws://127.0.0.1:' + KEEPER_PORT + '/link?key=' + key + '&to=' + encodeURIComponent(realUrl);
  } catch { return realUrl; }
}
export async function unlinkKeeper() {
  try { const key = fs.readFileSync(path.join(HUB_DIR, '.link-key'), 'utf8').trim(); await fetch('http://127.0.0.1:' + KEEPER_PORT + '/unlink?key=' + key, { method: 'POST', signal: AbortSignal.timeout(1500) }); } catch {}
}

let builtinPort = null;
export function useBuiltinBrowser(port) { builtinPort = port || null; }
export function builtinBrowserPort() { return builtinPort; }

async function wsFromPort(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
    const data = await res.json();
    if (data.webSocketDebuggerUrl) return data.webSocketDebuggerUrl;
  } catch {}
  throw new Error('AgentDock is not open.');
}

export async function discoverChromeWsUrl() {
  if (builtinPort) {
    try {
      const res = await fetch(`http://127.0.0.1:${builtinPort}/json/version`, { signal: AbortSignal.timeout(2000) });
      const data = await res.json();
      if (data.webSocketDebuggerUrl) return data.webSocketDebuggerUrl;
    } catch {}
    throw new Error('The built-in browser is not open. Open AgentDock (it starts the browser), or switch agents back to Chrome in Settings.');
  }
  if (process.env.CHROME_WS_URL) return process.env.CHROME_WS_URL;

  const portFile = process.env.CHROME_DEVTOOLS_PORT_FILE || activePortFile()?.f || DEFAULT_PORT_FILE;
  if (portFile && fs.existsSync(portFile)) {
    const lines = fs
      .readFileSync(portFile, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length >= 2 && /^\d+$/.test(lines[0]) && lines[1].startsWith('/')) {
      return `ws://127.0.0.1:${lines[0]}${lines[1]}`;
    }
  }

  const debugPort = process.env.CHROME_DEBUG_PORT || '9222';
  try {
    const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`, {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.webSocketDebuggerUrl) return data.webSocketDebuggerUrl;
    }
  } catch {
    // Fallback unavailable
  }

  throw new Error(
    'No browser linked. In Chrome open chrome://inspect/#remote-debugging (in Edge: edge://inspect/#remote-debugging) and turn on remote debugging.'
  );
}

export class ChromeCDP {
  constructor(opts = {}) {
    this.fixedPort = opts.port || null;
    this.ws = null;
    this.wsUrl = null;
    this.connecting = null;
    this.nextId = 1;
    this.pending = new Map(); // id -> { resolve, reject, timer }
    this.sessions = new Map(); // targetId -> sessionId
    this.sessionToTarget = new Map(); // sessionId -> targetId
    this.targetToShort = new Map(); // targetId -> "t1"
    this.shortToTarget = new Map(); // "t1" -> targetId
    this.nextTabNum = 1;
    this.consoleLogs = new Map(); // targetId -> []
    this.networkLogs = new Map(); // targetId -> []
    this.lastError = null;
    this.connectedAt = null;
  }

  isConnected() {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  info() {
    return {
      connected: this.isConnected(),
      ws_url: this.wsUrl ? this.wsUrl.replace(/\/devtools\/browser\/.*/, '/devtools/browser/...') : null,
      connected_at: this.connectedAt,
      attached_tabs: this.sessions.size,
      last_error: this.lastError,
    };
  }

  shortIdFor(targetId) {
    let shortId = this.targetToShort.get(targetId);
    if (!shortId) {
      shortId = `t${this.nextTabNum++}`;
      this.targetToShort.set(targetId, shortId);
      this.shortToTarget.set(shortId, targetId);
    }
    return shortId;
  }

  resolveTargetId(tabId) {
    if (this.shortToTarget.has(tabId)) return this.shortToTarget.get(tabId);
    if (this.targetToShort.has(tabId)) return tabId;
    return tabId;
  }

  // auto = a background call (tab list, screenshot, agent tool). Each new connection makes Chrome
  // show "Allow remote debugging?", so after one failed try we wait for the user to press Link.
  async connect(forceReconnect = false, auto = false) {
    if (this.isConnected()) return;
    if (auto && this.autoBlocked) throw new Error("Chrome isn't connected. Press Connect Chrome at the top of AgentDock.");
    if (forceReconnect) this.disconnect();
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      try {
        const realUrl = this.fixedPort ? await wsFromPort(this.fixedPort) : await discoverChromeWsUrl();
        this.wsUrl = realUrl;
        const mine = !this.fixedPort && !builtinPort;
        // The user's own Chrome goes through the link keeper (chrome-link.mjs), so a hub restart doesn't make Chrome ask Allow again.
        const wsUrl = mine ? await viaKeeper(realUrl) : realUrl;
        if (mine) noteLink('link asked', (auto ? 'background' : forceReconnect ? 'forced' : 'button or Chrome start') + (wsUrl !== realUrl ? ', via keeper' : ', direct'));
        await new Promise((resolve, reject) => {
          const ws = new WebSocket(wsUrl);
          const timer = setTimeout(() => {
            try { ws.close(); } catch {}
            reject(
              new Error(
                'Timed out connecting to Chrome. Check Chrome for the "Allow remote debugging?" prompt and click Allow.'
              )
            );
          }, 5 * 60_000);

          ws.addEventListener('open', () => {
            clearTimeout(timer);
            this.ws = ws;
            this.connectedAt = new Date().toISOString();
            this.lastError = null;
            this.autoBlocked = false;
            if (mine) noteLink('linked');
            resolve();
          });

          ws.addEventListener('error', () => {
            clearTimeout(timer);
            const err = new Error(
              'Failed to connect to Chrome DevTools WebSocket. Make sure Chrome is open and remote debugging is enabled at chrome://inspect/#remote-debugging.'
            );
            this.lastError = err.message;
            reject(err);
          });

          ws.addEventListener('close', () => {
            if (this.ws === ws) {
              this._resetConnection('Chrome DevTools connection closed');
              if (mine) { noteLink('link dropped'); this.autoBlocked = true; }
            }
          });

          ws.addEventListener('message', (ev) => {
            this._onMessage(String(ev.data));
          });
        });
      } catch (err) {
        this.lastError = err.message;
        this.autoBlocked = !builtinPort && !this.fixedPort;
        throw err;
      } finally {
        this.connecting = null;
      }
    })();

    return this.connecting;
  }

  disconnect() {
    if (this.ws && !this.fixedPort && !builtinPort) noteLink('unlinked by hub');
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try { ws.close(); } catch {}
    }
    this._resetConnection('Disconnected');
  }

  _resetConnection(reason) {
    this.ws = null;
    this.connectedAt = null;
    this.sessions.clear();
    this.sessionToTarget.clear();
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  _onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) {
        const text = msg.error.message || JSON.stringify(msg.error);
        // The tab closed under us: forget its old link so the next call attaches fresh.
        if (p.sessionId && /No (target|session) with given id/i.test(text)) {
          const tid = this.sessionToTarget.get(p.sessionId);
          this.sessionToTarget.delete(p.sessionId);
          if (tid && this.sessions.get(tid) === p.sessionId) this.sessions.delete(tid);
        }
        p.reject(new Error(text));
      } else {
        p.resolve(msg.result || {});
      }
      return;
    }

    // CDP Event
    const { method, params, sessionId } = msg;
    if (!method) return;

    if (method === 'Target.detachedFromTarget' && params?.sessionId) {
      const targetId = this.sessionToTarget.get(params.sessionId);
      if (targetId) {
        this.sessions.delete(targetId);
        this.sessionToTarget.delete(params.sessionId);
      }
      return;
    }

    if (!sessionId) return;
    const targetId = this.sessionToTarget.get(sessionId);
    if (!targetId) return;

    if (method === 'Runtime.consoleAPICalled') {
      const list = this.consoleLogs.get(targetId) || [];
      const text = (params.args || [])
        .map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type))
        .join(' ');
      list.push({
        time: new Date().toISOString(),
        type: params.type || 'log',
        text: text.slice(0, 2000),
      });
      if (list.length > 200) list.splice(0, list.length - 200);
      this.consoleLogs.set(targetId, list);
    } else if (method === 'Runtime.exceptionThrown') {
      const list = this.consoleLogs.get(targetId) || [];
      const ex = params.exceptionDetails || {};
      list.push({
        time: new Date().toISOString(),
        type: 'exception',
        text: String(ex.exception?.description || ex.text || 'Uncaught exception').slice(0, 2000),
      });
      if (list.length > 200) list.splice(0, list.length - 200);
      this.consoleLogs.set(targetId, list);
    } else if (method === 'Network.requestWillBeSent') {
      const list = this.networkLogs.get(targetId) || [];
      list.push({
        requestId: params.requestId,
        time: new Date().toISOString(),
        method: params.request?.method,
        url: String(params.request?.url || '').slice(0, 1000),
        type: params.type || '',
        status: null,
        error: null,
      });
      if (list.length > 200) list.splice(0, list.length - 200);
      this.networkLogs.set(targetId, list);
    } else if (method === 'Network.responseReceived') {
      const list = this.networkLogs.get(targetId) || [];
      const entry = [...list].reverse().find((r) => r.requestId === params.requestId);
      if (entry) {
        entry.status = params.response?.status;
        entry.mimeType = params.response?.mimeType;
      }
    } else if (method === 'Network.loadingFailed') {
      const list = this.networkLogs.get(targetId) || [];
      const entry = [...list].reverse().find((r) => r.requestId === params.requestId);
      if (entry) {
        entry.error = params.errorText || 'Failed';
      }
    }
  }

  async send(method, params = {}, sessionId = undefined, timeoutMs = 25_000) {
    await this.connect(false, true);
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, sessionId });
      try {
        this.ws.send(JSON.stringify(payload));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async listTabs(filter = '') {
    const { targetInfos } = await this.send('Target.getTargets');
    const pages = (targetInfos || []).filter((t) => t.type === 'page');
    const liveTargets = new Set(pages.map((p) => p.targetId));

    // Prune closed targets from caches
    for (const [tid, sid] of this.sessions.entries()) {
      if (!liveTargets.has(tid)) {
        this.sessions.delete(tid);
        this.sessionToTarget.delete(sid);
        this.consoleLogs.delete(tid);
        this.networkLogs.delete(tid);
      }
    }

    const q = filter ? filter.toLowerCase() : '';
    return pages
      .map((p) => ({
        tab_id: this.shortIdFor(p.targetId),
        target_id: p.targetId,
        title: p.title || '(untitled)',
        url: p.url || '',
        attached: this.sessions.has(p.targetId),
      }))
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q));
  }

  async attach(tabId) {
    const targetId = this.resolveTargetId(tabId);
    let sessionId = this.sessions.get(targetId);
    if (sessionId) return { targetId, sessionId };

    const res = await this.send('Target.attachToTarget', { targetId, flatten: true });
    sessionId = res.sessionId;
    this.sessions.set(targetId, sessionId);
    this.sessionToTarget.set(sessionId, targetId);

    // Enable core domains quietly so console, network, and page work right away
    await Promise.allSettled([
      this.send('Page.enable', {}, sessionId),
      this.send('Runtime.enable', {}, sessionId),
      this.send('Network.enable', {}, sessionId),
    ]);
    return { targetId, sessionId };
  }

  async newTab(url = 'about:blank') {
    const res = await this.send('Target.createTarget', { url: url || 'about:blank' });
    const tabId = this.shortIdFor(res.targetId);
    return { tab_id: tabId, target_id: res.targetId, url: url || 'about:blank' };
  }

  async focusTab(tabId) {
    const targetId = this.resolveTargetId(tabId);
    await this.send('Target.activateTarget', { targetId });
    return { ok: true, tab_id: this.shortIdFor(targetId) };
  }

  async closeTab(tabId) {
    const targetId = this.resolveTargetId(tabId);
    await this.send('Target.closeTarget', { targetId });
    const sid = this.sessions.get(targetId);
    if (sid) {
      this.sessions.delete(targetId);
      this.sessionToTarget.delete(sid);
    }
    this.consoleLogs.delete(targetId);
    this.networkLogs.delete(targetId);
    return { ok: true, closed: tabId };
  }

  async navigate(tabId, { url, action = 'url' }) {
    const { sessionId } = await this.attach(tabId);
    if (action === 'reload') {
      await this.send('Page.reload', {}, sessionId);
      return { ok: true, action: 'reload' };
    }
    if (action === 'back' || action === 'forward') {
      const hist = await this.send('Page.getNavigationHistory', {}, sessionId);
      const nextIdx = hist.currentIndex + (action === 'back' ? -1 : 1);
      const entry = hist.entries?.[nextIdx];
      if (!entry) throw new Error(`No ${action} history entry`);
      await this.send('Page.navigateToHistoryEntry', { entryId: entry.id }, sessionId);
      return { ok: true, action, url: entry.url };
    }
    if (!url) throw new Error('url is required when action is "url"');
    const nav = await this.send('Page.navigate', { url }, sessionId);
    if (nav.errorText) throw new Error(`Navigation failed: ${nav.errorText}`);
    return { ok: true, url, frameId: nav.frameId };
  }

  async evalInTab(tabId, expression) {
    const { sessionId } = await this.attach(tabId);
    const res = await this.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true, userGesture: true },
      sessionId
    );
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation error');
    }
    return res.result?.value;
  }

  async snapshot(tabId, maxText = 8000) {
    const expr = `(() => {
      const MAX_TEXT = ${Math.min(Math.max(Number(maxText) || 8000, 200), 30000)};
      const isVisible = (el) => {
        if (!el || el.nodeType !== 1) return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      // Clear old refs
      const clearRefs = (root) => {
        root.querySelectorAll('[data-kch-ref]').forEach((n) => n.removeAttribute('data-kch-ref'));
        root.querySelectorAll('*').forEach((n) => { if (n.shadowRoot) clearRefs(n.shadowRoot); });
      };
      clearRefs(document);

      const interactive = [];
      let idx = 1;
      const selector = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="switch"],[contenteditable="true"],summary';
      const collect = (root) => {
        for (const el of root.querySelectorAll(selector)) {
          if (interactive.length >= 200) return;
          if (!isVisible(el)) continue;
          const ref = 'e' + (idx++);
          el.setAttribute('data-kch-ref', ref);
          const tag = el.tagName.toLowerCase();
          const type = tag === 'input' ? (el.type || 'text').toLowerCase() : undefined;
          const r = el.getBoundingClientRect();
          const label = (
            el.getAttribute('aria-label') ||
            el.getAttribute('placeholder') ||
            el.getAttribute('title') ||
            (el.labels && el.labels[0] ? el.labels[0].innerText : '') ||
            el.innerText ||
            el.value ||
            ''
          ).replace(/\\s+/g, ' ').trim().slice(0, 120);
          const item = {
            ref,
            tag,
            ...(type ? { type } : {}),
            ...(el.getAttribute('role') ? { role: el.getAttribute('role') } : {}),
            label,
            ...(tag === 'a' && el.href ? { href: el.href.slice(0, 200) } : {}),
            ...(tag === 'input' && type !== 'password' && el.value ? { value: String(el.value).slice(0, 100) } : {}),
            ...(tag === 'input' && type === 'password' ? { value: el.value ? '[redacted]' : '' } : {}),
            ...(tag === 'textarea' && el.value ? { value: String(el.value).slice(0, 100) } : {}),
            rect: { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) },
          };
          interactive.push(item);
        }
        for (const el of root.querySelectorAll('*')) {
          if (el.shadowRoot) collect(el.shadowRoot);
        }
      };
      collect(document);

      const text = (document.body?.innerText || '').replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, MAX_TEXT);
      return {
        title: document.title,
        url: location.href,
        scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY), maxY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight) },
        elements: interactive,
        text,
      };
    })()`;
    return this.evalInTab(tabId, expr);
  }

  async _locateElement(tabId, { ref, selector }) {
    const expr = `(() => {
      const findIn = (root, sel) => {
        const hit = root.querySelector(sel);
        if (hit) return hit;
        for (const n of root.querySelectorAll('*')) {
          if (n.shadowRoot) {
            const sub = findIn(n.shadowRoot, sel);
            if (sub) return sub;
          }
        }
        return null;
      };
      const sel = ${JSON.stringify(ref ? `[data-kch-ref="${ref}"]` : selector)};
      const el = findIn(document, sel);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      return {
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        tag: el.tagName.toLowerCase(),
        type: el.type || '',
      };
    })()`;
    return this.evalInTab(tabId, expr);
  }

  async uploadFile(tabId, { ref, selector, paths }) {
    const { sessionId } = await this.attach(tabId);
    const sel = ref ? `[data-kch-ref="${ref}"]` : selector || 'input[type=file]';
    const found = await this.send('Runtime.evaluate', {
      expression: `(() => { const findIn = (root) => { const hit = root.querySelector(${JSON.stringify(sel)}); if (hit) return hit; for (const n of root.querySelectorAll('*')) { if (n.shadowRoot) { const s = findIn(n.shadowRoot); if (s) return s; } } return null; }; return findIn(document); })()`,
      returnByValue: false,
    }, sessionId);
    const objectId = found?.result?.objectId;
    if (!objectId) throw new Error(`No file input found for ${ref || selector || 'input[type=file]'}`);
    await this.send('DOM.setFileInputFiles', { files: paths, objectId }, sessionId, 60_000);
    return { ok: true, files: paths.length };
  }

  async click(tabId, { ref, selector, x, y, double_click = false }) {
    const { sessionId } = await this.attach(tabId);
    let cx = x;
    let cy = y;
    if (ref || selector) {
      const loc = await this._locateElement(tabId, { ref, selector });
      if (!loc) throw new Error(`Element not found (${ref || selector}). Take a fresh browser_snapshot first.`);
      cx = loc.x;
      cy = loc.y;
    }
    if (typeof cx !== 'number' || typeof cy !== 'number') {
      throw new Error('Provide ref, selector, or x and y coordinates');
    }

    const clickCount = double_click ? 2 : 1;
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy }, sessionId);
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount }, sessionId);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount }, sessionId);
    return { ok: true, x: Math.round(cx), y: Math.round(cy), double_click };
  }

  async type(tabId, { text, ref, selector, clear = true, press_enter = false }) {
    const { sessionId } = await this.attach(tabId);
    if (ref || selector) {
      const expr = `(() => {
        const findIn = (root, sel) => {
          const hit = root.querySelector(sel);
          if (hit) return hit;
          for (const n of root.querySelectorAll('*')) {
            if (n.shadowRoot) { const sub = findIn(n.shadowRoot, sel); if (sub) return sub; }
          }
          return null;
        };
        const el = findIn(document, ${JSON.stringify(ref ? `[data-kch-ref="${ref}"]` : selector)});
        if (!el) return { found: false };
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        el.focus();
        if (${Boolean(clear)}) {
          if ('value' in el) {
            const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(el, '');
            else el.value = '';
            el.dispatchEvent(new Event('input', { bubbles: true }));
          } else if (el.isContentEditable) {
            el.textContent = '';
          }
        }
        return { found: true };
      })()`;
      const res = await this.evalInTab(tabId, expr);
      if (!res?.found) throw new Error(`Element not found (${ref || selector}). Take a fresh browser_snapshot first.`);
    }

    if (text.length > 0) {
      await this.send('Input.insertText', { text }, sessionId);
    }
    if (press_enter) {
      await this.pressKey(tabId, 'Enter');
    }
    return { ok: true, typed: text.length, press_enter };
  }

  async pressKey(tabId, key) {
    const { sessionId } = await this.attach(tabId);
    const spec = KEY_CODES[key] || { key, text: key.length === 1 ? key : undefined };
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', ...spec }, sessionId);
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...spec }, sessionId);
    return { ok: true, key };
  }

  async scroll(tabId, { delta_x = 0, delta_y = 600 }) {
    await this.evalInTab(tabId, `window.scrollBy(${Number(delta_x) || 0}, ${Number(delta_y) || 600}); ({ x: Math.round(window.scrollX), y: Math.round(window.scrollY) })`);
    return { ok: true, delta_x, delta_y };
  }

  // Let an agent see a page as a phone, tablet or bigger screen. Lasts while the hub stays linked to the tab.
  async viewport(tabId, { device = 'desktop', width, height } = {}) {
    const { sessionId } = await this.attach(tabId);
    const SIZES = { phone: [390, 844, 3, true], tablet: [820, 1180, 2, true], laptop: [1280, 800, 1, false], desktop: [1920, 1080, 1, false], widescreen: [2560, 1080, 1, false] };
    if (device === 'reset' || device === 'fit') {
      await Promise.allSettled([
        this.send('Emulation.clearDeviceMetricsOverride', {}, sessionId),
        this.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId),
        this.send('Emulation.setUserAgentOverride', { userAgent: '' }, sessionId),
      ]);
      return { ok: true, device: 'reset' };
    }
    const s = SIZES[device] || [Number(width) || 1280, Number(height) || 800, 1, false];
    const w = Math.max(200, Math.min(3840, Number(width) || s[0]));
    const h = Math.max(200, Math.min(2400, Number(height) || s[1]));
    const mobile = s[3];
    await this.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s[2], mobile }, sessionId);
    await Promise.allSettled([
      this.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 0 }, sessionId),
      this.send('Emulation.setUserAgentOverride', { userAgent: mobile ? (device === 'tablet'
        ? 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
        : 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36') : '' }, sessionId),
    ]);
    return { ok: true, device, width: w, height: h, mobile, note: 'Reload the page if it only checks the screen size when it loads.' };
  }

  async screenshot(tabId, { full_page = false } = {}) {
    const { sessionId } = await this.attach(tabId);
    const params = { format: 'png' };
    if (full_page) params.captureBeyondViewport = true;
    const res = await this.send('Page.captureScreenshot', params, sessionId, 30_000);
    return { image_base64: res.data, mime_type: 'image/png' };
  }

  async getConsole(tabId, limit = 50) {
    const { targetId } = await this.attach(tabId);
    const list = this.consoleLogs.get(targetId) || [];
    return list.slice(-Math.min(limit, 200));
  }

  async getNetwork(tabId, limit = 50, filter = '') {
    const { targetId } = await this.attach(tabId);
    let list = this.networkLogs.get(targetId) || [];
    if (filter) {
      const q = filter.toLowerCase();
      list = list.filter((r) => (r.url || '').toLowerCase().includes(q));
    }
    return list.slice(-Math.min(limit, 200));
  }

  async waitFor(tabId, { text, selector, timeout_ms = 10_000 }) {
    const maxMs = Math.min(Math.max(Number(timeout_ms) || 10_000, 200), 30_000);
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      const matched = await this.evalInTab(
        tabId,
        `(() => {
          const wantText = ${JSON.stringify(text || '')};
          const wantSel = ${JSON.stringify(selector || '')};
          if (wantSel && document.querySelector(wantSel)) return true;
          if (wantText && (document.body?.innerText || '').includes(wantText)) return true;
          return false;
        })()`
      );
      if (matched) return { ok: true, elapsed_ms: Date.now() - start };
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(`Timed out after ${maxMs}ms waiting for ${text || selector || 'condition'}`);
  }
}
