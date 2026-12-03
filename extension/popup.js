// Kapyari Agent Hub side panel 1.6 (messenger layout)
const viewEl = document.getElementById('view');
const topEl = document.getElementById('top');
const topRow = document.getElementById('top-row');
const noticeEl = document.getElementById('notice');
const tabCountEl = document.getElementById('tab-count');
const chatBusyEl = document.getElementById('chat-busy');

const PROVIDERS = [
  { id: 'claude', name: 'Claude', maker: 'Anthropic', multi: true },
  { id: 'codex', name: 'ChatGPT', short: 'GPT', maker: 'OpenAI · Codex', multi: true },
  { id: 'grok', name: 'Grok', maker: 'xAI', multi: false },
  { id: 'gemini', name: 'Gemini', maker: 'Google · needs the Antigravity app open', multi: false },
];
const COLORS = {
  orange: '#F97316', red: '#EF4444', pink: '#EC4899', purple: '#A855F7', blue: '#3B82F6',
  cyan: '#06B6D4', green: '#22C55E', yellow: '#EAB308', grey: '#A1A1AA',
};

const svg = (inner, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24">${inner}</svg>`;
const ICON = {
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  send: svg('<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>'),
  trash: svg('<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 13h9.2l.9-13"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  chev: svg('<path d="M9 5l7 7-7 7"/>'),
  compose: svg('<path d="M12 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V12"/><path d="M17.6 3.6a2 2 0 0 1 2.8 2.8L12 14.8 8.5 15.5l.7-3.5z"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  link: svg('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  unlock: svg('<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2"/>'),
  chat: svg('<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4A8 8 0 1 1 20 12z"/>'),
  frame: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M7 8.5h5"/>'),
  archive: svg('<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.2"/><path d="M5.5 9v9a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4"/>'),
  unarchive: svg('<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.2"/><path d="M5.5 9v9a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9M12 17v-5M9.8 14l2.2-2.2 2.2 2.2"/>'),
  stop: svg('<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>'),
  tool: svg('<path d="M14.5 6.5a4 4 0 0 0 5 5L13 18a2.1 2.1 0 0 1-3-3l6.5-6.5a4 4 0 0 0-2-2z"/><path d="M4 20l5-5"/>'),
};

const LOGO = window.KAPYARI_LOGOS || {};
// A working agent gets a spinning ring in its colour instead of a status dot.
const av = (provider, size = '', dot = '', color = '') =>
  `<span class="av ${size} ${color ? 'tint' : ''} ${dot === 'busy' ? 'spin' : ''}" ${color ? `style="--c:${esc(color)}"` : ''}>${LOGO[provider] || ''}${dot && dot !== 'busy' ? `<i class="dot ${dot}"></i>` : ''}</span>`;
const avOf = (p, size = '', dot = '') => av(p?.provider, size, dot, p?.color || '');

const S = {
  online: false,
  dash: null,
  view: 'agents',
  agentId: null,
  busy: null,
  models: null,
  sessions: [],
  changes: [],
  showArchived: false,
  search: '',
  chat: { mode: 'list', id: null, session: null, account: null, model: '', effort: '', work: false },
  conf: { messages: [], lastId: 0, typing: [], run: null, picked: null, rounds: 1, work: false, sending: false },
};

/* ---------- helpers ---------- */
const send = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: 'No reply' })));
const HUB = 'http://127.0.0.1:17440';
let hubToken = null;
async function hub(path, body) {
  try {
    if (!hubToken) {
      const b = await fetch(`${HUB}/api/ext-bootstrap`, { method: 'POST', headers: { 'X-Kapyari-Ext': '1' }, cache: 'no-store' });
      hubToken = (await b.json()).token;
    }
    const res = await fetch(HUB + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${hubToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (res.status === 401) hubToken = null;
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, ...data } : { ok: false, error: data.error || `Error ${res.status}` };
  } catch {
    return { ok: false, error: 'The hub is not running' };
  }
}

// Only touch the page when the markup really changed (stops the flicker).
function put(el, html) {
  if (!el) return false;
  if (el.__html === html) return false;
  el.__html = html;
  el.innerHTML = html;
  return true;
}
function page(name, cls = 'view') {
  if (viewEl.dataset.page === name && viewEl.className === cls) return false;
  viewEl.dataset.page = name;
  viewEl.className = cls;
  viewEl.__html = null;
  viewEl.innerHTML = '';
  viewEl.scrollTop = 0;
  return true;
}

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || ''; } };

function ago(iso) {
  const d = new Date(iso);
  const ms = Date.now() - d.getTime();
  if (!Number.isFinite(ms)) return '';
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function stampText(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return `Today ${time}`;
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
}
function untilText(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const mins = Math.round((d - Date.now()) / 60000);
  if (mins <= 0) return 'resets now';
  if (mins < 60) return `resets in ${mins}m`;
  if (mins < 24 * 60) return `resets in ${Math.floor(mins / 60)}h ${mins % 60}m`;
  return `resets ${d.toLocaleDateString(undefined, { weekday: 'short' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

function md(text) {
  return String(text ?? '').trim().split(/```/).map((p, i) => {
    if (i % 2) return `<pre><code>${esc(p.replace(/^[a-z0-9+-]*\n/i, ''))}</code></pre>`;
    return esc(p).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  }).join('');
}

const profiles = () => S.dash?.profiles || [];
const profile = (id) => profiles().find((p) => p.id === id);
const chatable = () => profiles().filter((p) => p.can_chat);
const provOf = (p) => PROVIDERS.find((x) => x.id === p?.provider);
const order = (list) => list.slice().sort((a, b) => PROVIDERS.findIndex((x) => x.id === a.provider) - PROVIDERS.findIndex((x) => x.id === b.provider));
const isConnected = (p) => p.auth_flow?.status === 'waiting' || p.signedIn;

function niceName(p) {
  if (!p) return '';
  if (p.nickname) return p.nickname;
  const prov = provOf(p);
  const base = prov?.short || prov?.name || p.label;
  const many = profiles().filter((x) => x.provider === p.provider).length > 1;
  const num = (p.id.match(/-(\d+)$/) || [])[1];
  return many && num ? `${base} ${num}` : base;
}
const nameFor = (id) => (id === 'me' ? 'You' : profile(id) ? niceName(profile(id)) : id);

function notice(text, kind = 'info') {
  if (!text) { noticeEl.className = 'notice hidden'; noticeEl.innerHTML = ''; return; }
  noticeEl.className = `notice ${kind}`;
  noticeEl.innerHTML = `<span>${esc(text)}</span><button type="button" aria-label="Dismiss">${ICON.x}</button>`;
  noticeEl.querySelector('button').onclick = () => { send({ type: 'CLEAR_NOTICE' }); notice(''); };
}

function autosize(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(150, ta.scrollHeight) + 'px';
}

// The CLIs only tell us about a limit when a message bounces, so read it from the latest chat.
const LIMIT_RE = /usage limit|rate limit|hit your limit|limit reached|quota/i;
function resetTime(text) {
  const m = String(text || '').match(/(?:try again|resets?)\s+(?:at|in)\s+([^.,)]+)/i);
  return m ? m[1].trim() : '';
}
function limitFromChats(id) {
  const x = S.sessions.find((s) => s.account === id);
  if (!x || x.busy || !LIMIT_RE.test(x.last || '')) return '';
  if (Date.now() - new Date(x.updated).getTime() > 6 * 3600 * 1000) return '';
  const at = resetTime(x.last);
  return at ? `Limit till ${at}` : 'Usage limit';
}

function stateOf(p) {
  if (p.auth_flow?.status === 'waiting') return { cls: 'warn', text: 'Signing in' };
  if (p.provider === 'gemini') {
    if (!p.app_open) return { cls: 'warn', text: 'App closed' };
  } else if (!p.signedIn) {
    return { cls: 'off', text: 'Not signed in' };
  } else if (p.tokenExpired) {
    return { cls: 'err', text: 'Signed out' };
  }
  if (S.sessions.some((x) => x.account === p.id && x.busy) || S.conf.typing.includes(p.id)) return { cls: 'busy', text: 'Working…' };
  const lim = limitFromChats(p.id);
  if (lim) return { cls: 'warn', text: lim };
  const u = p.usage;
  if (u?.weekly?.percent >= 100) return { cls: 'warn', text: 'Weekly limit' };
  if (u?.five_hour?.percent >= 100) return { cls: 'warn', text: '5-hour limit' };
  return { cls: 'ok', text: 'Ready' };
}

function blockedReason(p) {
  if (!p) return 'This account was removed.';
  if (p.provider === 'gemini' && !p.app_open) return 'Open the Antigravity app to chat with Gemini.';
  if (p.tokenExpired) return `${niceName(p)} is signed out.`;
  if (!p.signedIn) return `${niceName(p)} isn't signed in yet.`;
  return '';
}

function friendlyError(text) {
  const t = String(text || '');
  if (/authenticat|time limit|sign in again|log ?in/i.test(t)) return { text: 'This account is signed out. Sign in again, then resend.', signin: true };
  if (/Antigravity/i.test(t)) return { text: 'Antigravity is closed. Open it, then resend.' };
  if (LIMIT_RE.test(t)) { const at = resetTime(t); return { text: `This account hit its usage limit${at ? ` until ${at}` : ''}. Use another account or wait.` }; }
  return { text: t.length > 260 ? t.slice(0, 260) + '…' : t };
}
function previewText(last) {
  const t = String(last || '');
  if (!t) return 'No messages yet';
  if (/^(Failed to authenticate|Not logged in|Invalid API key)/i.test(t)) return 'Signed out. Sign in again to carry on.';
  if (/Antigravity is not running/i.test(t)) return 'Antigravity was closed.';
  if (LIMIT_RE.test(t)) { const at = resetTime(t); return `Usage limit${at ? ` until ${at}` : ''}.`; }
  if (/^(Error|stderr|Command failed)/i.test(t)) return 'Something went wrong. Open to see.';
  return t;
}

/* ---------- models ---------- */
// No "Default" choices: the user picks the model and reasoning level.
function modelsFor(provider) {
  const info = S.models?.[provider];
  return (info?.models || []).filter((m) => m.id);
}
function effortsFor(provider, modelId) {
  const info = S.models?.[provider];
  const all = (info?.efforts || []).filter((e) => e.id);
  const m = (info?.models || []).find((x) => x.id === modelId);
  return m?.efforts?.length ? all.filter((e) => m.efforts.includes(e.id)) : all;
}
const modelLabel = (provider, id) => modelsFor(provider).find((m) => m.id === id)?.label || '';
const effortLabel = (provider, id) => (S.models?.[provider]?.efforts || []).find((e) => e.id === id)?.label || '';
const selectHtml = (id, list, current, placeholder) =>
  `<select id="${id}">${current ? '' : `<option value="" selected disabled>${esc(placeholder)}</option>`}${list.map((m) => `<option value="${esc(m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select>`;

/* ---------- top bar + tab bar ---------- */
function linkButton() {
  const on = S.online && S.dash?.chrome?.connected;
  const cls = !S.online ? 'off' : on ? 'on' : '';
  const title = !S.online ? 'Hub offline. Press to retry.' : on ? `Chrome linked · ${(S.dash.tabs || []).length} tabs` : 'Link Chrome so agents can see your tabs';
  return `<button class="ib link ${cls}" data-link type="button" title="${esc(title)}">${ICON.link}</button>`;
}
function setTop(title, actions = '') {
  topEl.classList.remove('thread');
  put(topRow, `<h1>${esc(title)}</h1>${linkButton()}${actions}`);
}
function setTopBack(inner, actions = '', back = 'list') {
  topEl.classList.add('thread');
  put(topRow, `<button class="ib" data-back="${back}" type="button" title="Back">${ICON.back}</button>${inner}${actions}`);
}

function renderTabbar() {
  const claimed = (S.dash?.tabs || []).filter((t) => t.mode && t.mode !== 'free').length;
  tabCountEl.textContent = claimed;
  tabCountEl.classList.toggle('hidden', !claimed);
  const working = S.sessions.filter((x) => x.busy).length;
  chatBusyEl.textContent = working;
  chatBusyEl.classList.toggle('hidden', !working);
  const active = S.view === 'connect' || S.view === 'agent' ? 'agents' : S.view;
  tabCountEl.title = claimed ? `${claimed} tab${claimed > 1 ? 's' : ''} in use by agents` : '';
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === active));
}

/* ---------- agents ---------- */
const RING_C = 2 * Math.PI * 30;
const usageOf = (p) => {
  const u = p.usage;
  const use = !p.tokenExpired && u ? (u.weekly?.percent >= 100 ? u.weekly : u.five_hour || u.weekly) : null;
  return use ? Math.max(0, Math.min(100, Math.round(use.percent))) : null;
};
function agentCell(p) {
  const st = stateOf(p);
  const pct = usageOf(p);
  let text = st.text;
  if (st.cls === 'ok' && pct != null) text = `${pct}% used`;
  const off = pct == null ? 0 : RING_C * (1 - pct / 100);
  return `<div class="agent ${st.cls === 'busy' ? 'busy' : ''}" data-agent="${esc(p.id)}" role="button" tabindex="0" title="${esc(niceName(p))}" style="--c:${esc(p.color || '#fff')}">
    <div class="ring-wrap">
      <svg class="ring" viewBox="0 0 66 66"><circle class="track" cx="33" cy="33" r="30"/><circle class="fill ${pct == null ? 'idle' : ''}" cx="33" cy="33" r="30" stroke-dasharray="${RING_C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>
      ${av(p.provider, '', st.cls === 'busy' ? '' : st.cls)}
    </div>
    <div class="agent-name">${esc(niceName(p))}</div>
    <div class="agent-state ${st.cls === 'warn' || st.cls === 'err' ? st.cls : ''}">${esc(text)}</div>
  </div>`;
}

function chatItem(x) {
  const p = profile(x.account);
  const who = p ? niceName(p) : x.account;
  const line = x.busy ? `${x.work ? 'Working' : 'Thinking'} on: ${x.title}` : x.title || previewText(x.last);
  return `<div class="item click chat-row" data-open="${esc(x.id)}" role="button" tabindex="0">${avOf(p, '', x.busy ? 'busy' : '')}
    <div class="item-main"><div class="item-top"><b style="color:${esc(p?.color || '#fff')}">${esc(who)}</b>${x.work ? `<span class="tagw" title="Can edit files and run commands">${ICON.tool}</span>` : ''}<time>${esc(ago(x.updated))}</time></div>
      <div class="item-sub ${x.busy ? 'live' : ''}">${esc(line)}</div></div>
    <div class="row-acts">
      <button class="ib" data-archive="${esc(x.id)}" data-to="${x.archived ? '0' : '1'}" type="button" title="${x.archived ? 'Move back to chats' : 'Archive'}">${x.archived ? ICON.unarchive : ICON.archive}</button>
      <button class="ib" data-del-chat="${esc(x.id)}" type="button" title="Delete">${ICON.trash}</button>
    </div>
  </div>`;
}

function renderAgents() {
  page('agents');
  setTop('Agents', `<button class="ib solid" data-connect type="button" title="Connect an agent">${ICON.plus}</button>`);
  if (!S.online) {
    put(viewEl, `<div class="empty"><b>The hub isn't running</b>Run start-hub in Tools\\Chrome Hub, then press the link button at the top.</div>`);
    return;
  }
  const all = order(profiles());
  const connected = all.filter(isConnected);
  const waiting = connected.filter((p) => p.auth_flow?.status === 'waiting');
  const recent = S.sessions.filter((x) => !x.archived).slice(0, 4);
  put(viewEl, `
    ${waiting.length ? `<div class="label">Finish signing in</div><div class="list">${waiting.map((p) => `
      <div class="item">${avOf(p, '', 'warn')}
        <div class="item-main"><div class="item-top"><b>${esc(niceName(p))}</b></div><div class="item-sub">Finish in the sign-in tab that opened.</div></div>
        ${p.auth_flow?.url ? `<button class="btn quiet" data-open-url="${esc(p.auth_flow.url)}" type="button">Open</button>` : ''}
      </div>
      ${p.auth_flow?.needsCode ? `<div class="code-row"><input data-code="${esc(p.id)}" placeholder="Paste the code from the sign-in page" /><button class="btn" data-submit-code="${esc(p.id)}" type="button">Send</button></div>` : ''}`).join('')}</div>` : ''}
    <div class="ring-grid">
      ${connected.map(agentCell).join('')}
      <div class="agent add" data-connect role="button" tabindex="0" title="Connect an agent">
        <div class="ring-wrap">${ICON.plus}</div><div class="agent-name">Connect</div><div class="agent-state">Add account</div>
      </div>
    </div>
    <div class="label">Recent chats ${S.sessions.some((x) => !x.archived) ? `<button data-goto="chat" type="button">See all</button>` : ''}</div>
    ${recent.length ? `<div class="list">${recent.map(chatItem).join('')}</div>`
      : `<div class="empty" style="padding:22px 30px">Tap an agent above to start a chat.</div>`}`);
}

/* ---------- one agent's page ---------- */
function usageRow(label, u) {
  if (!u) return '';
  const pct = Math.max(0, Math.min(100, Math.round(u.percent)));
  return `<div class="meter"><div class="meter-top"><span>${esc(label)}</span><b>${pct}%</b></div>
    <div class="bar"><i class="${pct >= 100 ? 'full' : pct >= 75 ? 'hot' : ''}" style="width:${pct}%"></i></div>
    ${u.resets_at ? `<small>${esc(untilText(u.resets_at))}</small>` : ''}</div>`;
}

function renderAgent() {
  const p = profile(S.agentId);
  if (!p) { S.view = 'agents'; renderAgents(); return; }
  const fresh = page(`agent:${p.id}`);
  const st = stateOf(p);
  const chats = S.sessions.filter((x) => x.account === p.id);
  setTopBack(`<div class="who"><b>${esc(niceName(p))}</b><span>${esc(provOf(p)?.name || '')}${p.email ? ' · ' + esc(p.email) : ''}</span></div>`, '', 'agents');
  const signinBtn = p.provider !== 'gemini' ? `<button class="btn quiet" data-signin="${esc(p.id)}" type="button">${p.tokenExpired || !p.signedIn ? 'Sign in' : 'Sign in again'}</button>` : '';
  const html = `
    <div class="hero" style="--c:${esc(p.color || '#fff')}">
      <div class="hero-av ${st.cls === 'busy' ? 'busy' : ''}">${av(p.provider, 'xl', st.cls)}</div>
      <b>${esc(niceName(p))}</b>
      <span class="hero-state ${st.cls}">${esc(st.text)}</span>
      <div class="hero-actions">
        <button class="btn" data-draft="${esc(p.id)}" ${p.can_chat ? '' : 'disabled'} type="button">${ICON.chat}New chat</button>
        <button class="btn quiet" data-goto-chats="${esc(p.id)}" ${chats.length ? '' : 'disabled'} type="button">Chats · ${chats.length}</button>
      </div>
    </div>

    <div class="label">Name</div>
    <div class="field-row"><input id="a-name" maxlength="24" placeholder="${esc(niceName({ ...p, nickname: '' }))}" value="${esc(p.nickname || '')}" /><button class="btn quiet" id="a-save" type="button">Save</button></div>

    <div class="label">Colour</div>
    <div class="swatches">${Object.entries(COLORS).map(([k, hex]) => `<button class="sw ${p.chrome_color === k ? 'on' : ''}" data-color="${k}" style="--c:${hex}" title="${k}" type="button"></button>`).join('')}</div>
    <div class="hint">Used for this agent's ring here, its tab group, and the outline on any tab it's using.</div>

    <div class="label">Tab outline</div>
    <div class="field-row"><span class="hint" style="margin:0;flex:1">See what it looks like when ${esc(niceName(p))} takes over a tab.</span><button class="btn quiet" data-outline="${esc(p.id)}" type="button">${ICON.frame}Show me</button></div>

    ${p.usage?.five_hour || p.usage?.weekly ? `<div class="label">Usage</div><div class="meters">${usageRow('5-hour', p.usage.five_hour)}${usageRow('Weekly', p.usage.weekly)}</div>` : ''}

    <div class="label">Account</div>
    <div class="field-row">${signinBtn}${p.is_default ? '' : `<button class="btn danger" data-remove="${esc(p.id)}" type="button">${ICON.trash}Remove</button>`}</div>`;
  const typing = document.activeElement?.id === 'a-name';
  if (!typing) put(viewEl, html);
  if (fresh || !typing) {
    const inp = document.getElementById('a-name');
    const save = async () => {
      const r = await hub('/api/profile/update', { id: p.id, name: inp.value });
      if (!r.ok) { notice(r.error, 'err'); return; }
      notice('Saved.', 'ok');
      inp.blur();
      await refresh();
    };
    document.getElementById('a-save').onclick = save;
    inp.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  }
}

async function showOutline(id) {
  if (!S.dash?.chrome?.connected) { notice('Link Chrome first (the link button at the top).', 'err'); return; }
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const t = (S.dash.tabs || []).find((x) => x.url === active?.url) || (S.dash.tabs || []).find((x) => /^https?:/.test(x.url || ''));
  if (!t) { notice('Open a normal web page first, then press Show me.', 'err'); return; }
  const r = await hub('/api/call', { who: id, name: 'tab_claim', args: { tab_id: t.tab_id, mode: 'exclusive', force: true, note: 'Outline preview' } });
  if (!r.ok) { notice(r.error, 'err'); return; }
  notice(`${nameFor(id)} has "${t.title || host(t.url)}" for 10 seconds. Look at that tab.`, 'ok');
  await refresh();
  setTimeout(async () => { await hub('/api/call', { who: id, name: 'tab_release', args: { tab_id: t.tab_id } }); refresh(); }, 10000);
}

/* ---------- connect ---------- */
function renderConnect() {
  page('connect');
  setTopBack(`<div class="who"><b>Connect an agent</b><span>Sign in with your own accounts</span></div>`, '', 'agents');
  put(viewEl, `<div class="list" style="padding-top:8px">${PROVIDERS.map((prov) => {
    const list = profiles().filter((p) => p.provider === prov.id);
    const on = list.filter((p) => p.signedIn && !p.tokenExpired && p.provider !== 'gemini');
    const models = modelsFor(prov.id).slice(0, 4).map((m) => m.label).join(' · ');
    let side;
    if (prov.id === 'gemini') {
      side = list[0]?.app_open ? `<span class="done">${ICON.check}Ready</span>` : `<span class="item-sub" style="margin:0">Open the app</span>`;
    } else if (!prov.multi && on.length) {
      side = `<span class="done">${ICON.check}Connected</span>`;
    } else {
      side = `<button class="btn ${on.length ? 'quiet' : ''}" data-connect-provider="${prov.id}" ${S.busy === prov.id ? 'disabled' : ''} type="button">${S.busy === prov.id ? 'Opening…' : on.length ? `${ICON.plus}Add` : 'Connect'}</button>`;
    }
    return `<div class="item">${av(prov.id)}
      <div class="item-main"><div class="item-top"><b>${esc(prov.name)}</b></div>
        <div class="item-sub">${esc(prov.maker)}${on.length ? ` · ${on.length} connected` : ''}</div>
        ${models ? `<div class="models">${esc(models)}</div>` : ''}</div>
      <div class="item-side">${side}</div>
    </div>`;
  }).join('')}</div>`);
}

async function connectProvider(provId) {
  const spare = profiles().filter((p) => p.provider === provId).find((p) => !p.signedIn || p.tokenExpired);
  S.busy = provId;
  renderConnect();
  const r = spare ? await send({ type: 'SIGN_IN_PROFILE', id: spare.id }) : await send({ type: 'ADD_AND_SIGN_IN', provider: provId });
  S.busy = null;
  if (!r.ok) { notice(r.error || 'Could not start sign-in.', 'err'); renderConnect(); return; }
  notice('A sign-in tab opened. Finish there and the agent shows up here by itself.');
  S.view = 'agents';
  await refresh();
  render();
}

/* ---------- chats ---------- */
async function loadSessions() {
  const r = await hub('/api/sessions');
  if (r.ok) S.sessions = r.sessions || [];
}

function renderChatList() {
  if (page('chats')) {
    viewEl.innerHTML = `<label class="search">${ICON.search}<input id="q" placeholder="Search chats" value="${esc(S.search)}" /></label><div class="list" id="chat-list"></div>`;
    const q = document.getElementById('q');
    q.oninput = () => { S.search = q.value; paintChatList(); };
  }
  setTop('Chats', `<button class="ib solid" data-new-chat type="button" title="New chat">${ICON.compose}</button>`);
  paintChatList();
}
function paintChatList() {
  const q = S.search.trim().toLowerCase();
  const match = (x) => !q || `${x.title} ${x.last} ${nameFor(x.account)}`.toLowerCase().includes(q);
  const live = S.sessions.filter((x) => !x.archived && match(x));
  const arch = S.sessions.filter((x) => x.archived && match(x));
  put(document.getElementById('chat-list'), (live.length
    ? live.map(chatItem).join('')
    : q ? `<div class="empty">No chats match.</div>`
      : `<div class="empty"><b>No chats yet</b>Start one with any agent. Several can run at once.<br><button class="btn" data-new-chat type="button">${ICON.compose}New chat</button></div>`)
    + (arch.length ? `<button class="more arch-toggle" data-show-archived type="button">${ICON.archive}${S.showArchived ? 'Hide' : 'Show'} archived (${arch.length})</button>${S.showArchived ? arch.map(chatItem).join('') : ''}` : ''));
}

function renderPicker() {
  page('picker');
  setTopBack(`<div class="who"><b>New chat</b><span>Pick who to talk to</span></div>`);
  const list = order(profiles().filter(isConnected));
  put(viewEl, list.length
    ? `<div class="list" style="padding-top:8px">${list.map((p) => {
        const st = stateOf(p);
        return `<button class="item" data-draft="${esc(p.id)}" ${p.can_chat ? '' : 'disabled'} type="button">${avOf(p, '', st.cls)}
          <div class="item-main"><div class="item-top"><b>${esc(niceName(p))}</b></div><div class="item-sub">${esc(p.can_chat ? (p.email || provOf(p)?.maker || '') : st.text)}</div></div>
          <span class="item-side" style="color:var(--dim)">${ICON.chev}</span>
        </button>`;
      }).join('')}</div>`
    : `<div class="empty"><b>No agents connected</b><button class="btn" data-connect type="button">${ICON.plus}Connect an agent</button></div>`);
}

// Step 1 of a new chat: The user picks the model, reasoning level and whether it may make changes.
function openDraft(account) {
  S.view = 'chat';
  S.chat = { ...S.chat, mode: 'setup', id: null, session: null, account, model: '', effort: '', work: false, allModels: false };
  renderTabbar();
  renderSetup();
}

function renderSetup() {
  const p = profile(S.chat.account);
  page(`setup:${S.chat.account}`);
  setTopBack(`${avOf(p, 's32')}<div class="who"><b>New chat</b><span>with ${esc(niceName(p))}</span></div>`);
  const models = modelsFor(p?.provider);
  const efforts = effortsFor(p?.provider, S.chat.model);
  if (S.chat.effort && !efforts.some((e) => e.id === S.chat.effort)) S.chat.effort = '';
  const needEffort = efforts.length > 0;
  const ready = S.chat.model && (!needEffort || S.chat.effort);
  put(viewEl, `
    <div class="label">Model</div>
    <div class="choices">${(S.chat.allModels ? models : models.filter((m, i) => i < 4 || m.id === S.chat.model)).map((m) => `<button class="choice ${S.chat.model === m.id ? 'on' : ''}" data-pick-model="${esc(m.id)}" type="button"><b>${esc(m.label)}</b>${m.note ? `<span>${esc(m.note)}</span>` : ''}</button>`).join('') || '<div class="hint">No models found for this agent.</div>'}
      ${!S.chat.allModels && models.length > 4 ? `<button class="more" data-all-models type="button">Show older models (${models.length - 4})</button>` : ''}</div>
    ${needEffort ? `<div class="label">Reasoning</div>
    <div class="chips">${efforts.map((e) => `<button class="chip ${S.chat.effort === e.id ? 'on' : ''}" data-pick-effort="${esc(e.id)}" ${S.chat.model ? '' : 'disabled'} type="button">${esc(e.label)}</button>`).join('')}</div>
    ${S.chat.model ? '' : '<div class="hint">Pick a model first.</div>'}` : ''}
    ${p?.provider !== 'gemini' ? `<div class="label">What it can do</div>
    <button class="toggle ${S.chat.work ? 'on' : ''}" data-toggle-work type="button">
      <span class="toggle-text"><b>${S.chat.work ? 'Can make changes' : 'Chat only'}</b><span>${S.chat.work ? 'Can edit files, run commands and use your linked Chrome tabs. Its own safety check still blocks risky steps.' : 'Answers questions. Turn on to let it edit files and run commands.'}</span></span>
      <span class="switch"><i></i></span>
    </button>` : ''}
    <div class="start-row"><button class="btn big" data-start-chat ${ready ? '' : 'disabled'} type="button">Start chat</button></div>`);
}

async function openSession(id) {
  const known = S.sessions.find((x) => x.id === id);
  S.view = 'chat';
  if (known) {
    S.chat = { ...S.chat, mode: 'thread', id, session: { ...known, messages: null }, account: known.account, model: known.model || '', effort: known.effort || '', work: Boolean(known.work) };
    renderTabbar();
    renderThreadShell();
  }
  const r = await hub(`/api/session?id=${encodeURIComponent(id)}`);
  if (!r.ok) { notice(r.error, 'err'); return; }
  if (S.chat.id !== id) return;
  S.chat = { ...S.chat, mode: 'thread', id, session: r.session, account: r.session.account, model: r.session.model || '', effort: r.session.effort || '', work: Boolean(r.session.work) };
  if (!known) renderThreadShell(); else { threadTop(); paintThread(true); }
}

function pickersHtml(p) {
  const efforts = effortsFor(p?.provider, S.chat.model);
  if (S.chat.effort && !efforts.some((e) => e.id === S.chat.effort)) S.chat.effort = '';
  return `<label class="pill-select" title="Model">${selectHtml('t-model', modelsFor(p?.provider), S.chat.model, 'Pick model')}</label>
    ${efforts.length ? `<label class="pill-select" title="Reasoning level">${selectHtml('t-effort', efforts.map((e) => ({ ...e, label: `${e.label} reasoning` })), S.chat.effort, 'Pick reasoning')}</label>` : ''}
    ${p?.provider !== 'gemini' ? `<button class="pill ${S.chat.work ? 'on' : ''}" id="t-work" type="button" title="${S.chat.work ? 'Can edit files and run commands. Press for chat only.' : 'Chat only. Press to let it make changes.'}">${ICON.tool}${S.chat.work ? 'Can work' : 'Chat only'}</button>` : ''}`;
}

function bindPickers() {
  const p = profile(S.chat.account);
  const save = () => { if (S.chat.id) hub('/api/session/model', { id: S.chat.id, model: S.chat.model, effort: S.chat.effort, work: S.chat.work }); threadTop(); };
  const redo = () => { document.getElementById('pickers').innerHTML = pickersHtml(p); bindPickers(); save(); };
  const m = document.getElementById('t-model');
  if (m) m.onchange = () => { S.chat.model = m.value; redo(); };
  const e = document.getElementById('t-effort');
  if (e) e.onchange = () => { S.chat.effort = e.value; save(); };
  const w = document.getElementById('t-work');
  if (w) w.onclick = () => { S.chat.work = !S.chat.work; redo(); };
}

function threadTop() {
  const p = profile(S.chat.account);
  const name = p ? niceName(p) : S.chat.account;
  const st = p ? stateOf(p) : { cls: 'off', text: '' };
  const bits = [name, modelLabel(p?.provider, S.chat.model), effortLabel(p?.provider, S.chat.effort)].filter(Boolean).join(' · ');
  setTopBack(`${avOf(p, 's32', st.cls)}<div class="who"><b>${esc(S.chat.session?.title || name)}</b><span>${esc(S.chat.session?.busy ? `${name} is ${S.chat.work ? 'working' : 'typing'}…` : bits)}</span></div>`,
    S.chat.id ? `<button class="ib" data-delete type="button" title="Delete chat">${ICON.trash}</button>` : '');
}

function renderThreadShell() {
  const p = profile(S.chat.account);
  const name = p ? niceName(p) : S.chat.account;
  page(`thread:${S.chat.id || 'new'}`, 'view fill');
  threadTop();
  const blocked = p?.can_chat ? '' : blockedReason(p);
  const canSignIn = p && p.provider !== 'gemini' && (p.tokenExpired || !p.signedIn);
  viewEl.innerHTML = `
    <div class="thread-bar" id="pickers">${pickersHtml(p)}</div>
    <div class="scroll" id="t-scroll"></div>
    ${blocked
      ? `<div class="blocked"><span>${esc(blocked)}</span>${canSignIn ? `<button class="btn" data-signin="${esc(p.id)}" type="button">Sign in</button>` : ''}</div>`
      : `<div class="composer"><div class="box"><textarea id="t-input" rows="1" placeholder="Message ${esc(name)}"></textarea>
          <button class="send" id="t-send" type="button" title="Send">${ICON.send}</button></div></div>`}`;
  bindPickers();
  const ta = document.getElementById('t-input');
  if (ta) {
    const btn = document.getElementById('t-send');
    const sync = () => { btn.disabled = !ta.value.trim() || Boolean(S.chat.session?.busy); };
    ta.oninput = () => { autosize(ta); sync(); };
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendThread(); } };
    btn.onclick = sendThread;
    sync();
  }
  paintThread(true);
  ta?.focus();
}

// Messenger-style bubbles: consecutive messages from one sender share a group.
function bubblesHtml(msgs, { me, avatarFor, nameOf, colorOf = () => '', showNames, typing }) {
  let out = '';
  let lastTime = 0;
  let i = 0;
  while (i < msgs.length) {
    const m = msgs[i];
    const t = new Date(m.time).getTime();
    if (Number.isFinite(t) && t - lastTime > 15 * 60 * 1000) out += `<div class="stamp">${esc(stampText(m.time))}</div>`;
    if (Number.isFinite(t)) lastTime = t;
    if (m.role === 'note') {
      out += `<div class="stamp">${esc(m.text)}</div>`;
      i++;
      continue;
    }
    if (m.role === 'error') {
      const f = friendlyError(m.text);
      out += `<div class="sys err"><span>${esc(f.text)}</span>${f.signin && S.chat.account && i === msgs.length - 1 ? `<button class="btn quiet" data-signin="${esc(S.chat.account)}" type="button">Sign in</button>` : ''}</div>`;
      i++;
      continue;
    }
    const key = me(m) ? 'me' : m.from || 'agent';
    const group = [];
    while (i < msgs.length && msgs[i].role !== 'error' && msgs[i].role !== 'note' && (me(msgs[i]) ? 'me' : msgs[i].from || 'agent') === key) group.push(msgs[i++]);
    if (key === 'me') {
      out += `<div class="grp me"><div class="bubbles">${group.map((g) => `<div class="bubble">${esc(g.text ?? g.message)}</div>`).join('')}</div></div>`;
    } else {
      const done = (g) => /^DONE\b/i.test(String(g.text ?? g.message));
      out += `<div class="grp">${avatarFor(group[0])}<div class="bubbles">${showNames ? `<div class="grp-name" style="color:${esc(colorOf(group[0]) || 'var(--muted)')}">${esc(nameOf(group[0]))}</div>` : ''}${group.map((g) => `<div class="bubble ${done(g) ? 'done-b' : ''}">${md(g.text ?? g.message)}</div>`).join('')}</div></div>`;
    }
  }
  for (const who of typing) out += `<div class="grp">${who.avatar}<div class="bubbles">${showNames ? `<div class="grp-name" style="color:${esc(who.color || 'var(--muted)')}">${esc(who.name)}</div>` : ''}<div class="bubble typing"><span class="spinner"></span>Working…</div></div></div>`;
  return out;
}

function paintThread(forceBottom = false) {
  const box = document.getElementById('t-scroll');
  if (!box) return;
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const x = S.chat.session;
  const p = profile(S.chat.account);
  const name = p ? niceName(p) : S.chat.account;
  const msgs = x?.messages || [];
  const html = msgs.length || x?.busy
    ? bubblesHtml(msgs, {
        me: (m) => m.role === 'user',
        avatarFor: () => avOf(p, 's26'),
        nameOf: () => name,
        showNames: false,
        typing: x?.busy ? [{ avatar: avOf(p, 's26'), name }] : [],
      })
    : x?.messages === null ? '' : `<div class="hello">${avOf(p, 'xl')}<b>${esc(name)}</b>${esc([modelLabel(p?.provider, S.chat.model), effortLabel(p?.provider, S.chat.effort) && `${effortLabel(p?.provider, S.chat.effort)} reasoning`].filter(Boolean).join(' · '))}<br>${S.chat.work ? 'It can edit files and run commands.' : 'Chat only.'} Say what you need.</div>`;
  put(box, html);
  const btn = document.getElementById('t-send');
  const ta = document.getElementById('t-input');
  if (btn) btn.disabled = !ta?.value.trim() || Boolean(x?.busy);
  if (forceBottom || near) box.scrollTop = box.scrollHeight;
}

async function sendThread() {
  const ta = document.getElementById('t-input');
  if (!ta) return;
  const text = ta.value.trim();
  if (!text || S.chat.session?.busy) return;
  const p = profile(S.chat.account);
  if (!S.chat.model || (effortsFor(p?.provider, S.chat.model).length && !S.chat.effort)) { notice('Pick a model and reasoning level at the top first.', 'err'); return; }
  ta.value = '';
  autosize(ta);
  let r;
  const opts = { model: S.chat.model, effort: S.chat.effort, work: S.chat.work };
  if (!S.chat.id) {
    r = await hub('/api/session/new', { account: S.chat.account, ...opts, text });
    if (r.ok) { S.chat.id = r.session.id; S.chat.session = r.session; renderThreadShell(); }
  } else {
    r = await hub('/api/session/send', { id: S.chat.id, text, ...opts });
    if (r.ok) { S.chat.session = r.session; threadTop(); paintThread(true); }
  }
  if (!r.ok) { notice(r.error, 'err'); const t2 = document.getElementById('t-input'); if (t2) t2.value = text; }
  loadSessions().then(renderTabbar);
}

async function pollThread() {
  if (S.view !== 'chat' || S.chat.mode !== 'thread' || !S.chat.id) return;
  const r = await hub(`/api/session?id=${encodeURIComponent(S.chat.id)}`);
  if (!r.ok || S.chat.mode !== 'thread' || S.chat.id !== r.session.id) return;
  const wasBusy = S.chat.session?.busy;
  S.chat.session = r.session;
  threadTop();
  paintThread();
  if (wasBusy && !r.session.busy) loadSessions().then(renderTabbar);
}

function renderChat() {
  if (S.chat.mode === 'thread') renderThreadShell();
  else if (S.chat.mode === 'setup') renderSetup();
  else if (S.chat.mode === 'pick') renderPicker();
  else renderChatList();
}

/* ---------- group ---------- */
function confPicked() {
  const ids = chatable().map((p) => p.id);
  return S.conf.picked ? S.conf.picked.filter((id) => ids.includes(id)) : ids;
}
const saveConf = () => chrome.storage.local.set({ confPicked: S.conf.picked, confRounds: S.conf.rounds, confWork: S.conf.work });

function renderConference() {
  const fresh = page('group', 'view fill');
  const picked = confPicked();
  setTop('Group', `<button class="ib" data-conf-clear type="button" title="Clear the group chat">${ICON.trash}</button>`);
  if (fresh) {
    viewEl.innerHTML = `
      <div class="group-head"><div class="people" id="c-people"></div><div class="group-opts" id="c-opts"></div></div>
      <div class="run-bar hidden" id="c-run"></div>
      <div class="scroll" id="c-scroll"></div>
      <div class="composer"><div class="box"><textarea id="c-input" rows="1" placeholder="Message the group"></textarea>
        <button class="send" id="c-send" type="button" title="Send">${ICON.send}</button></div></div>`;
    const ta = document.getElementById('c-input');
    const btn = document.getElementById('c-send');
    ta.oninput = () => { autosize(ta); btn.disabled = !ta.value.trim(); };
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendConf(); } };
    btn.onclick = sendConf;
    btn.disabled = true;
  }
  const people = order(chatable());
  put(document.getElementById('c-people'), people.length
    ? people.map((p) => `<button class="person ${picked.includes(p.id) ? 'in' : ''} ${S.conf.typing.includes(p.id) ? 'talking' : ''}" data-who="${esc(p.id)}" type="button" style="--c:${esc(p.color || '#fff')}" title="${picked.includes(p.id) ? 'In the group. Press to leave out.' : 'Left out. Press to add.'}">${av(p.provider)}<span>${esc(niceName(p))}</span></button>`).join('')
    : `<div class="item-sub" style="padding:8px 6px">Connect an agent first.</div>`);
  put(document.getElementById('c-opts'), `
    <div class="seg-mini">${[1, 2, 3].map((n) => `<button class="${S.conf.rounds === n ? 'on' : ''}" data-rounds="${n}" type="button" title="Each agent replies ${n} time${n > 1 ? 's' : ''}">${n}×</button>`).join('')}<button class="${S.conf.rounds === 'auto' ? 'on' : ''}" data-rounds="auto" type="button" title="They keep talking and working until it's fixed or you press Stop">Until done</button></div>
    <button class="pill ${S.conf.work ? 'on' : ''}" data-conf-work type="button" title="${S.conf.work ? 'They can edit files and run commands' : 'Talk only'}">${ICON.tool}${S.conf.work ? 'Can work' : 'Talk only'}</button>`);
  paintRun();
  paintConf(fresh);
}

function paintRun() {
  const el = document.getElementById('c-run');
  if (!el) return;
  const run = S.conf.run;
  const on = run?.running;
  el.classList.toggle('hidden', !on);
  put(el, on ? `<span class="typing-dots"><i></i><i></i><i></i></span><span class="grow">${run.auto ? `Working together · round ${run.round}` : `Round ${run.round}`}${run.work ? ' · can make changes' : ''}${run.stop ? ' · stopping after these replies' : ''}</span>
    ${run.stop ? '' : `<button class="btn quiet" data-conf-stop type="button">${ICON.stop}Stop</button>`}` : '');
}

function paintConf(forceBottom = false) {
  const box = document.getElementById('c-scroll');
  if (!box) return;
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const msgs = S.conf.messages.map((m) => ({ ...m, text: m.message }));
  const typing = S.conf.typing.map((id) => ({ avatar: avOf(profile(id), 's26'), name: nameFor(id), color: profile(id)?.color }));
  put(box, msgs.length || typing.length
    ? bubblesHtml(msgs, {
        me: (m) => m.from === 'me',
        avatarFor: (m) => avOf(profile(m.from), 's26'),
        nameOf: (m) => nameFor(m.from),
        colorOf: (m) => profile(m.from)?.color,
        showNames: true,
        typing,
      })
    : `<div class="hello"><b>Group chat</b>Everyone ringed above reads this and answers each other.<br>Pick <b style="display:inline;font-size:inherit">Until done</b> and <b style="display:inline;font-size:inherit">Can work</b> to let them fix a bug together.</div>`);
  if (forceBottom || near) box.scrollTop = box.scrollHeight;
}

async function pollConf(force = false) {
  if (S.view !== 'conference' && !force) return;
  const r = await hub(`/api/conference?after=${S.conf.lastId}`);
  if (!r.ok) return;
  S.conf.typing = r.typing || [];
  S.conf.run = r.run || null;
  if (r.messages?.length) {
    S.conf.messages = S.conf.messages.concat(r.messages).slice(-300);
    S.conf.lastId = r.messages.at(-1).id;
  }
  if (S.view === 'conference') { renderConference(); }
}

async function sendConf() {
  const ta = document.getElementById('c-input');
  const text = ta.value.trim();
  if (!text || S.conf.sending) return;
  if (!confPicked().length) { notice('Tap at least one agent at the top to add them.', 'err'); return; }
  S.conf.sending = true;
  ta.value = '';
  autosize(ta);
  document.getElementById('c-send').disabled = true;
  const r = await hub('/api/conference/send', { text, agents: confPicked(), rounds: S.conf.rounds, work: S.conf.work });
  S.conf.sending = false;
  if (!r.ok) { notice(r.error, 'err'); ta.value = text; return; }
  await pollConf(true);
  paintConf(true);
}

/* ---------- changes ---------- */
async function loadChanges() {
  const r = await hub('/api/changes');
  if (r.ok) S.changes = r.changes || [];
}

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
}

function renderChanges() {
  page('changes');
  setTop('Changes', S.changes.length ? `<button class="ib" data-changes-clear type="button" title="Clear the list">${ICON.trash}</button>` : '');
  const tabs = S.dash?.tabs || [];
  const using = tabs.filter((t) => t.mode && t.mode !== 'free');
  const now = using.length ? `<div class="label">Using tabs now</div><div class="list">${using.map((t) => {
    const owner = profile(t.owner);
    return `<div class="item click claimed" data-focus="${esc(t.tab_id)}" role="button" tabindex="0" title="Show this tab" style="--c:${esc(t.color || owner?.color || '#fff')}">
      ${avOf(owner, 's32', 'busy')}
      <div class="item-main"><div class="item-top"><b style="color:${esc(t.color || owner?.color || '#fff')}">${esc(nameFor(t.owner))}${t.mode === 'shared' ? ' + others' : ''}</b></div>
        <div class="item-sub">${esc(t.title || host(t.url))}</div></div>
      <button class="ib" data-release="${esc(t.tab_id)}" type="button" title="Take this tab back">${ICON.unlock}</button>
    </div>`;
  }).join('')}</div>` : '';
  if (!S.changes.length) {
    put(viewEl, now + `<div class="empty"><b>No changes yet</b>When an agent opens, clicks or types on one of your tabs, it shows here in plain words.${S.dash?.chrome?.connected ? '' : `<br><button class="btn" data-link type="button">${ICON.link}Link Chrome</button>`}</div>`);
    return;
  }
  let html = now;
  let day = '';
  let i = 0;
  const list = S.changes;
  while (i < list.length) {
    const c = list[i];
    const d = dayLabel(c.time);
    if (d !== day) { if (day) html += '</div>'; html += `<div class="label">${esc(d)}</div><div class="list">`; day = d; }
    // Group a run of steps by the same agent on the same page into one row.
    const steps = [c];
    while (i + 1 < list.length && list[i + 1].who === c.who && host(list[i + 1].url) === host(c.url) && dayLabel(list[i + 1].time) === d && steps.length < 6) steps.push(list[++i]);
    i++;
    const p = profile(c.who);
    const open = tabs.find((t) => t.url === c.url);
    html += `<div class="item change ${open ? 'click' : ''}" ${open ? `data-focus="${esc(open.tab_id)}" role="button" tabindex="0" title="Show this tab"` : ''}>
      ${avOf(p, 's32')}
      <div class="item-main"><div class="item-top"><b style="color:${esc(p?.color || '#fff')}">${esc(nameFor(c.who))}</b><time>${esc(new Date(c.time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }))}</time></div>
        <ul class="steps">${steps.slice().reverse().map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul>
        <div class="item-sub">${esc(c.title || host(c.url) || 'A tab')}${c.title && host(c.url) ? ' · ' + esc(host(c.url)) : ''}</div></div>
    </div>`;
  }
  put(viewEl, html + '</div>');
}

/* ---------- main ---------- */
function render() {
  renderTabbar();
  if (S.view === 'agents') renderAgents();
  else if (S.view === 'agent') renderAgent();
  else if (S.view === 'connect') renderConnect();
  else if (S.view === 'chat') renderChat();
  else if (S.view === 'conference') renderConference();
  else renderChanges();
}

function switchView(v) {
  if (v === 'chat') S.chat.mode = 'list';
  S.view = v;
  chrome.storage.local.set({ lastView: ['connect', 'agent'].includes(v) ? 'agents' : v });
  if (v === 'chat') loadSessions().then(render);
  else if (v === 'changes') loadChanges().then(render);
  else if (v === 'conference') pollConf(true).then(render);
  else render();
}

async function refresh() {
  const r = await send({ type: 'GET_STATE' });
  S.online = Boolean(r?.online);
  S.dash = r?.data || null;
  if (S.online && !S.models) {
    const m = await hub('/api/models');
    if (m.ok) S.models = m.models;
  }
  if (S.online) await loadSessions();
  if (S.online && S.view === 'changes') await loadChanges();
  const lc = r?.lastConnected;
  if (lc && Date.now() - lc.at < 5 * 60 * 1000) notice(`${lc.email || lc.label} is signed in.`, 'ok');
  renderTabbar();
  if (S.view === 'chat' && (S.chat.mode === 'thread' || S.chat.mode === 'setup')) return;
  if (S.view === 'conference') return;
  if (S.view === 'chat' && S.chat.mode === 'list') { renderChatList(); return; }
  const typingInView = document.activeElement && viewEl.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (!typingInView || S.view === 'agent') render();
}

async function linkChrome() {
  if (!S.online) { await refresh(); return; }
  notice('Linking Chrome… if Chrome asks, press Allow.');
  const r = await send({ type: 'CONNECT_CHROME', force: true });
  if (!r.ok) notice(r.error || 'Could not link Chrome.', 'err');
  else notice('');
  await refresh();
}
document.querySelectorAll('#tabbar button').forEach((b) => (b.onclick = () => switchView(b.dataset.view)));

document.body.addEventListener('click', async (e) => {
  const t = (sel) => e.target.closest(sel);
  let el;
  if ((el = t('[data-remove]'))) {
    e.stopPropagation();
    if (!confirm(`Remove ${nameFor(el.dataset.remove)} from the hub?`)) return;
    const r = await send({ type: 'REMOVE_PROFILE', id: el.dataset.remove });
    if (!r.ok) notice(r.error || 'Could not remove it.', 'err');
    if (S.view === 'agent') S.view = 'agents';
    await refresh();
    render();
  } else if ((el = t('[data-release]'))) {
    e.stopPropagation();
    await send({ type: 'RELEASE_TAB', tabId: el.dataset.release });
    await refresh();
  } else if (t('[data-link]')) {
    linkChrome();
  } else if (t('[data-connect]')) {
    switchView('connect');
  } else if ((el = t('[data-agent]'))) {
    S.agentId = el.dataset.agent;
    S.view = 'agent';
    render();
  } else if ((el = t('[data-color]'))) {
    const r = await hub('/api/profile/update', { id: S.agentId, color: el.dataset.color });
    if (!r.ok) notice(r.error, 'err');
    await refresh();
  } else if ((el = t('[data-outline]'))) {
    showOutline(el.dataset.outline);
  } else if ((el = t('[data-goto-chats]'))) {
    S.search = nameFor(el.dataset.gotoChats);
    S.view = 'chat';
    S.chat.mode = 'list';
    render();
  } else if ((el = t('[data-goto]'))) {
    switchView(el.dataset.goto);
  } else if ((el = t('[data-back]'))) {
    const to = el.dataset.back;
    if (to === 'agents') { switchView('agents'); return; }
    S.chat.mode = 'list';
    S.chat.id = null;
    await loadSessions();
    render();
  } else if ((el = t('[data-connect-provider]'))) {
    await connectProvider(el.dataset.connectProvider);
  } else if (t('[data-new-chat]')) {
    S.view = 'chat';
    S.chat.mode = 'pick';
    render();
  } else if ((el = t('[data-draft]'))) {
    openDraft(el.dataset.draft);
  } else if ((el = t('[data-pick-model]'))) {
    S.chat.model = el.dataset.pickModel;
    renderSetup();
  } else if (t('[data-all-models]')) {
    S.chat.allModels = true;
    renderSetup();
  } else if ((el = t('[data-pick-effort]'))) {
    S.chat.effort = el.dataset.pickEffort;
    renderSetup();
  } else if (t('[data-toggle-work]')) {
    S.chat.work = !S.chat.work;
    renderSetup();
  } else if (t('[data-start-chat]')) {
    S.chat.mode = 'thread';
    renderThreadShell();
  } else if ((el = t('[data-archive]'))) {
    e.stopPropagation();
    const r = await hub('/api/session/archive', { id: el.dataset.archive, archived: el.dataset.to === '1' });
    if (!r.ok) notice(r.error, 'err');
    else notice(el.dataset.to === '1' ? 'Chat archived. Find it under Show archived in Chats.' : 'Chat moved back.', 'ok');
    await loadSessions();
    render();
  } else if ((el = t('[data-del-chat]'))) {
    e.stopPropagation();
    const x = S.sessions.find((y) => y.id === el.dataset.delChat);
    if (!confirm(`Delete "${x?.title || 'this chat'}"? This can't be undone.`)) return;
    await hub('/api/session/delete', { id: el.dataset.delChat });
    await loadSessions();
    render();
  } else if (t('[data-show-archived]')) {
    S.showArchived = !S.showArchived;
    paintChatList();
  } else if (t('[data-changes-clear]')) {
    if (!confirm('Clear the changes list?')) return;
    await hub('/api/changes/clear', {});
    S.changes = [];
    render();
  } else if ((el = t('[data-open]'))) {
    openSession(el.dataset.open);
  } else if (t('[data-delete]')) {
    if (!confirm('Delete this chat?')) return;
    await hub('/api/session/delete', { id: S.chat.id });
    S.chat.mode = 'list';
    S.chat.id = null;
    await loadSessions();
    render();
  } else if ((el = t('[data-who]'))) {
    const set = new Set(confPicked());
    set.has(el.dataset.who) ? set.delete(el.dataset.who) : set.add(el.dataset.who);
    S.conf.picked = [...set];
    saveConf();
    renderConference();
  } else if ((el = t('[data-rounds]'))) {
    S.conf.rounds = el.dataset.rounds === 'auto' ? 'auto' : Number(el.dataset.rounds);
    saveConf();
    renderConference();
  } else if (t('[data-conf-work]')) {
    S.conf.work = !S.conf.work;
    saveConf();
    renderConference();
  } else if (t('[data-conf-stop]')) {
    await hub('/api/conference/stop', {});
    pollConf(true);
  } else if (t('[data-conf-clear]')) {
    if (!confirm('Clear the whole group chat?')) return;
    await hub('/api/conference/clear', {});
    S.conf.messages = []; S.conf.lastId = 0; paintConf(true);
  } else if ((el = t('[data-open-url]'))) {
    chrome.tabs.create({ url: el.dataset.openUrl, active: true });
  } else if ((el = t('[data-signin]'))) {
    S.busy = el.dataset.signin;
    const r = await send({ type: 'SIGN_IN_PROFILE', id: S.busy });
    S.busy = null;
    if (!r.ok) notice(r.error || 'Could not start sign-in.', 'err');
    else notice('A sign-in tab opened. Finish there and this updates by itself.');
    await refresh();
  } else if ((el = t('[data-submit-code]'))) {
    const id = el.dataset.submitCode;
    const code = document.querySelector(`[data-code="${CSS.escape(id)}"]`)?.value?.trim();
    if (!code) return;
    const r = await send({ type: 'SUBMIT_CODE', id, code });
    if (!r.ok) notice(r.error || 'That code did not work.', 'err');
    await refresh();
  } else if ((el = t('[data-focus]'))) {
    await send({ type: 'FOCUS_TAB', tabId: el.dataset.focus });
  }
});
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img?.dataset?.letter != null) img.replaceWith(document.createTextNode(img.dataset.letter));
}, true);
document.body.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); }
});

(async () => {
  if (window.KapyariWave) window.KapyariWave(document.getElementById('wave'));
  const saved = await chrome.storage.local.get(['lastView', 'confPicked', 'confRounds', 'confWork']);
  if (saved.lastView && !['connect', 'agent'].includes(saved.lastView)) S.view = saved.lastView === 'tabs' ? 'changes' : saved.lastView;
  if (Array.isArray(saved.confPicked)) S.conf.picked = saved.confPicked;
  if (saved.confRounds) S.conf.rounds = saved.confRounds;
  if (typeof saved.confWork === 'boolean') S.conf.work = saved.confWork;
  await refresh();
  if (S.view === 'conference') await pollConf(true);
  render();
  setInterval(refresh, 3000);
  setInterval(pollThread, 1500);
  setInterval(() => pollConf(), 2000);
})();
