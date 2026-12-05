// AgentDock side panel 2.0. Same chats and group chats as the desktop app and the phone app
// (they all read the one AgentDock hub on this PC), so everything stays in step by itself.
const $ = (id) => document.getElementById(id);
const viewEl = $('view');
const topEl = $('top');
const noticeEl = $('notice');

const PROVIDERS = [
  { id: 'claude', name: 'Claude', maker: 'Anthropic', multi: true },
  { id: 'codex', name: 'ChatGPT', maker: 'OpenAI · Codex', multi: true },
  { id: 'grok', name: 'Grok', maker: 'xAI', multi: false },
  { id: 'gemini', name: 'Gemini', maker: 'Google · needs the Antigravity app open', multi: false },
];
const COLORS = { orange: '#F97316', red: '#EF4444', pink: '#EC4899', purple: '#A855F7', blue: '#3B82F6', cyan: '#06B6D4', green: '#22C55E', yellow: '#EAB308', grey: '#A1A1AA' };

const svg = (inner) => `<svg viewBox="0 0 24 24">${inner}</svg>`;
const I = {
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  send: svg('<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>'),
  stop: svg('<rect x="7" y="7" width="10" height="10" rx="2"/>'),
  trash: svg('<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 13h9.2l.9-13"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  chev: svg('<path d="M9 5l7 7-7 7"/>'),
  compose: svg('<path d="M12 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V12"/><path d="M17.6 3.6a2 2 0 0 1 2.8 2.8L12 14.8 8.5 15.5l.7-3.5z"/>'),
  group: svg('<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.7-3.2 2.9-5 5.5-5s4.8 1.8 5.5 5"/><circle cx="16.5" cy="8" r="2.6"/><path d="M16 13.2c2.4 0 4 1.5 4.6 4.3"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  link: svg('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  unlock: svg('<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2"/>'),
  chat: svg('<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4A8 8 0 1 1 20 12z"/>'),
  frame: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M7 8.5h5"/>'),
  archive: svg('<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.2"/><path d="M5.5 9v9a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4"/>'),
  unarchive: svg('<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.2"/><path d="M5.5 9v9a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9M12 17v-5M9.8 14l2.2-2.2 2.2 2.2"/>'),
  tool: svg('<path d="M14.5 6.5a4 4 0 0 0 5 5L13 18a2.1 2.1 0 0 1-3-3l6.5-6.5a4 4 0 0 0-2-2z"/><path d="M4 20l5-5"/>'),
  open: svg('<path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>'),
  steps: svg('<path d="M5 7h14M5 12h10M5 17h6"/>'),
};
const DOTS = '<span class="ad-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';

// Each logo copy gets its own gradient id, or a hidden first copy blanks the rest (Gemini).
let logoN = 0;
const logo = (prov) => { const v = (window.KAPYARI_LOGOS || {})[prov] || ''; if (!v.includes('id="')) return v; const n = ++logoN; return v.replace(/id="(\w+)"/g, `id="$1_${n}"`).replace(/url\(#(\w+)\)/g, `url(#$1_${n})`); };
const av = (p, size = '', dot = '') => `<span class="av ${size}" style="--c:${esc(p?.color || '#888')}">${logo(p?.provider)}${dot ? `<i class="dot ${dot}"></i>` : ''}</span>`;

const S = {
  online: false, dash: null, models: null, sessions: [], groups: [], changes: [],
  view: 'chats', search: '', showArchived: false, agentId: null, busy: null,
  // the open thread: kind 'chat' | 'group'; mode list | pick | setup | gpick | thread
  t: { mode: 'list', kind: 'chat', id: null, data: null, account: null, model: '', effort: '', work: false, picked: [], gwork: false, allModels: false },
};

/* ---------- hub ---------- */
const send = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: 'No reply' })));
const HUB = 'http://127.0.0.1:17440';
let token = null;
async function hub(path, body) {
  try {
    if (!token) {
      const b = await fetch(`${HUB}/api/ext-bootstrap`, { method: 'POST', headers: { 'X-Kapyari-Ext': '1' }, cache: 'no-store' });
      token = (await b.json()).token;
    }
    const res = await fetch(HUB + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
    });
    if (res.status === 401) token = null;
    const data = await res.json().catch(() => ({}));
    return res.ok && !data.error ? { ok: true, ...data } : { ok: false, error: data.error || `Error ${res.status}` };
  } catch { return { ok: false, error: 'AgentDock is not running on this PC' }; }
}

/* ---------- helpers ---------- */
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || ''; } };
function put(el, html) { if (!el || el.__html === html) return false; el.__html = html; el.innerHTML = html; return true; }
function page(name, cls = 'view') {
  if (viewEl.dataset.page === name && viewEl.className === cls) return false;
  viewEl.dataset.page = name; viewEl.className = cls; viewEl.__html = null; viewEl.innerHTML = ''; viewEl.scrollTop = 0;
  return true;
}
function ago(iso) {
  const d = new Date(iso); const ms = Date.now() - d.getTime();
  if (!Number.isFinite(ms)) return '';
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'now'; if (m < 60) return `${m}m`; if (m < 1440) return `${Math.floor(m / 60)}h`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function untilText(iso) {
  const d = new Date(iso); if (!Number.isFinite(d.getTime())) return '';
  const mins = Math.round((d - Date.now()) / 60000);
  if (mins <= 0) return 'resets now'; if (mins < 60) return `resets in ${mins}m`;
  if (mins < 1440) return `resets in ${Math.floor(mins / 60)}h ${mins % 60}m`;
  return `resets ${d.toLocaleDateString(undefined, { weekday: 'short' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}
function inline(s) {
  return esc(s).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function md(text) {
  return String(text ?? '').trim().split(/```/).map((part, i) => {
    if (i % 2) return `<pre><code>${esc(part.replace(/^[a-z0-9+-]*\n/i, ''))}</code></pre>`;
    let out = '', list = null;
    const close = () => { if (list) { out += `</${list}>`; list = null; } };
    for (const block of part.split(/\n{2,}/)) {
      for (const line of block.split('\n')) {
        const ul = line.match(/^\s*[-*•]\s+(.*)/), ol = line.match(/^\s*\d+[.)]\s+(.*)/), h = line.match(/^#{1,4}\s+(.*)/);
        if (ul || ol) { const k = ul ? 'ul' : 'ol'; if (list !== k) { close(); out += `<${k}>`; list = k; } out += `<li>${inline((ul || ol)[1])}</li>`; }
        else if (h) { close(); out += `<h4>${inline(h[1])}</h4>`; }
        else if (line.trim()) { close(); out += `<p>${inline(line)}</p>`; }
      }
      close();
    }
    return out;
  }).join('');
}
function notice(text, kind = 'info') {
  clearTimeout(notice.t);
  if (!text) { noticeEl.className = 'notice hidden'; return; }
  noticeEl.className = `notice ${kind}`;
  noticeEl.innerHTML = `<span>${esc(text)}</span><button type="button" aria-label="Close">${I.x}</button>`;
  noticeEl.querySelector('button').onclick = () => { send({ type: 'CLEAR_NOTICE' }); notice(''); };
  if (kind !== 'err') notice.t = setTimeout(() => notice(''), 4500);
}
const autosize = (ta) => { ta.style.height = 'auto'; ta.style.height = Math.min(150, ta.scrollHeight) + 'px'; };

const profiles = () => S.dash?.profiles || [];
const profile = (id) => profiles().find((p) => p.id === id) || guessProfile(id);
function guessProfile(id) { const m = String(id || '').toLowerCase().match(/^(claude|codex|chatgpt|grok|gemini|antigravity)/); if (!m) return undefined; const prov = m[1] === 'chatgpt' ? 'codex' : m[1] === 'antigravity' ? 'gemini' : m[1]; return { id, provider: prov, color: { claude: '#d97757', codex: '#10a37f', grok: '#e4e4e7', gemini: '#4f8cff' }[prov], guessed: true }; }
const provOf = (p) => PROVIDERS.find((x) => x.id === p?.provider);
const order = (list) => list.slice().sort((a, b) => PROVIDERS.findIndex((x) => x.id === a.provider) - PROVIDERS.findIndex((x) => x.id === b.provider));
const isConnected = (p) => p.auth_flow?.status === 'waiting' || p.signedIn;
const chatable = () => order(profiles().filter((p) => p.can_chat && !p.tokenExpired));
function niceName(p) {
  if (!p) return '';
  if (p.nickname) return p.nickname;
  const base = provOf(p)?.name || p.label;
  const many = profiles().filter((x) => x.provider === p.provider).length > 1;
  const num = (p.id.match(/-(\d+)$/) || [])[1];
  return many && num ? `${base} ${num}` : base;
}
const prettyId = (id) => String(id || '').split(/[-_]/).map((w) => (w === 'codex' ? 'ChatGPT' : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
const nameFor = (id) => (id === 'me' ? 'You' : profile(id) ? niceName(profile(id)) : prettyId(id));

const LIMIT_RE = /usage limit|rate limit|hit your limit|limit reached|quota/i;
function stateOf(p) {
  if (p.auth_flow?.status === 'waiting') return { cls: 'warn', text: 'Signing in' };
  if (p.provider === 'gemini') { if (!p.app_open && !p.can_chat) return { cls: 'warn', text: 'App closed' }; }
  else if (!p.signedIn) return { cls: 'off', text: 'Not signed in' };
  else if (p.tokenExpired) return { cls: 'err', text: 'Signed out' };
  if (S.sessions.some((x) => x.account === p.id && x.busy)) return { cls: 'busy', text: 'Working' };
  const u = p.usage;
  if (u?.weekly?.percent >= 100) return { cls: 'warn', text: 'Weekly limit' };
  if (u?.five_hour?.percent >= 100) return { cls: 'warn', text: '5-hour limit' };
  return { cls: 'ok', text: 'Ready' };
}
function blockedReason(p) {
  if (!p) return 'This agent was removed.';
  if (p.provider === 'gemini' && !p.can_chat) return 'Open the Antigravity app to chat with Gemini.';
  if (p.tokenExpired) return `${niceName(p)} is signed out.`;
  if (!p.signedIn) return `${niceName(p)} isn't signed in yet.`;
  return '';
}
function preview(t) {
  t = String(t || '');
  if (!t) return 'No messages yet';
  if (/^(Failed to authenticate|Not logged in|Invalid API key)/i.test(t)) return 'Signed out. Sign in again to carry on.';
  if (LIMIT_RE.test(t)) return 'Hit its usage limit.';
  return t.replace(/[*`#]/g, '');
}

/* ---------- models ---------- */
const modelsFor = (prov) => (S.models?.[prov]?.models || []).filter((m) => m.id);
function effortsFor(prov, modelId) {
  const info = S.models?.[prov]; const all = (info?.efforts || []).filter((e) => e.id);
  const m = (info?.models || []).find((x) => x.id === modelId);
  return m?.efforts?.length ? all.filter((e) => m.efforts.includes(e.id)) : all;
}
const modelLabel = (prov, id) => modelsFor(prov).find((m) => m.id === id)?.label || '';
const effortLabel = (prov, id) => (S.models?.[prov]?.efforts || []).find((e) => e.id === id)?.label || '';
const selectHtml = (id, list, cur, ph) => `<select id="${id}">${cur ? '' : `<option value="" selected disabled>${esc(ph)}</option>`}${list.map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select>`;

/* ---------- cache: the panel paints at once from the last state, then catches up ---------- */
let saveT = 0;
function saveCache() {
  clearTimeout(saveT);
  saveT = setTimeout(() => chrome.storage.local.set({ cache2: { dash: S.dash, models: S.models, sessions: S.sessions.slice(0, 60), groups: S.groups.slice(0, 30), at: Date.now() } }), 400);
}

/* ---------- top bar + tabs ---------- */
function linkBtn() {
  const on = S.online && S.dash?.chrome?.connected;
  const cls = !S.online ? 'off' : on ? 'on' : '';
  const title = !S.online ? 'AgentDock is not running. Press to retry.' : on ? `Chrome linked · ${(S.dash.tabs || []).length} tabs` : 'Link Chrome so agents can use your tabs';
  const word = !S.online ? 'Retry' : S.linking ? 'Connecting' : on ? 'Connected' : 'Connect';
  return `<button class="cbtn ${cls}${S.linking ? ' busy' : ''}" data-link type="button" title="${esc(title)}">${S.linking ? '<i class="cb-spin"></i>' : on ? '<i class="cb-dot"></i>' : I.link}<span>${word}</span></button>`;
}
function topMain(title, actions = '') {
  put(topEl, `<div class="brand grow"><img src="icons/icon48.png" alt="" />${esc(title)}</div>${linkBtn()}${actions}`);
}
function topBack(inner, actions = '', back = 'list') {
  put(topEl, `<button class="ib" data-back="${back}" type="button" title="Back">${I.back}</button>${inner}${actions}`);
}
function renderTabbar() {
  const claimed = (S.dash?.tabs || []).filter((t) => t.mode && t.mode !== 'free').length;
  const tc = $('tab-count'); tc.textContent = claimed; tc.classList.toggle('hidden', !claimed);
  const working = S.sessions.filter((x) => x.busy).length + S.groups.filter((g) => g.busy).length;
  const cb = $('chat-busy'); cb.textContent = working; cb.classList.toggle('hidden', !working);
  const active = ['connect', 'agent'].includes(S.view) ? 'agents' : S.view;
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === active));
}
function offline() {
  return `<div class="empty"><b>AgentDock isn't running</b>Open AgentDock on this PC, then press the link button at the top.</div>`;
}

/* ---------- chats list (chats and group chats, like the app's sidebar) ---------- */
function stackOf(g) {
  const ps = (g.agents || []).map((a) => profile(a.id)).filter(Boolean).slice(0, 3);
  return `<span class="stack">${ps.map((p) => av(p)).join('')}</span>`;
}
function chatRow(x) {
  const p = profile(x.account);
  const live = x.busy;
  return `<div class="row" data-open="${esc(x.id)}" role="button" tabindex="0">${av(p)}
    <div class="row-main"><div class="row-top"><b>${esc(x.title || 'New chat')}</b><time>${esc(ago(x.updated))}</time>
      <span class="acts"><button class="ib" data-archive="${esc(x.id)}" data-to="${x.archived ? 0 : 1}" type="button" title="${x.archived ? 'Move back' : 'Archive'}">${x.archived ? I.unarchive : I.archive}</button><button class="ib" data-del="${esc(x.id)}" type="button" title="Delete">${I.trash}</button></span></div>
      <div class="row-sub ${live ? 'live' : ''}">${live ? `${DOTS}<span>${esc(niceName(p))} is ${x.work ? 'working' : 'thinking'}</span>` : `<span class="who-c" style="color:${esc(p?.color || 'var(--dim)')}">${esc(niceName(p) || x.account)}</span><span>· ${esc(preview(x.last))}</span>`}</div></div>
  </div>`;
}
function groupRow(g) {
  return `<div class="row" data-gopen="${esc(g.id)}" role="button" tabindex="0">${stackOf(g)}
    <div class="row-main"><div class="row-top"><b>${esc(g.title || 'Group chat')}</b><time>${esc(ago(g.updated))}</time>
      <span class="acts"><button class="ib" data-garchive="${esc(g.id)}" data-to="${g.archived ? 0 : 1}" type="button" title="${g.archived ? 'Move back' : 'Archive'}">${g.archived ? I.unarchive : I.archive}</button><button class="ib" data-gdel="${esc(g.id)}" type="button" title="Delete">${I.trash}</button></span></div>
      <div class="row-sub ${g.busy ? 'live' : ''}">${g.busy ? `${DOTS}<span>Working together</span>` : `<span class="who-c">Group · ${(g.agents || []).length} agents</span><span>· ${esc(preview(g.last))}</span>`}</div></div>
  </div>`;
}
function renderList() {
  if (page('chats')) {
    viewEl.innerHTML = `<label class="search">${I.search}<input id="q" placeholder="Search chats" value="${esc(S.search)}" /></label><div id="list"></div>`;
    $('q').oninput = (e) => { S.search = e.target.value; paintList(); };
  }
  topMain('AgentDock', `<button class="ib" data-new-group type="button" title="New group chat">${I.group}</button><button class="ib solid" data-new-chat type="button" title="New chat">${I.compose}</button>`);
  paintList();
}
function paintList() {
  const el = $('list'); if (!el) return;
  if (!S.online && !S.sessions.length) { put(el, offline()); return; }
  const q = S.search.trim().toLowerCase();
  const all = [
    ...S.sessions.map((x) => ({ k: 'c', x, at: x.updated, arch: x.archived, text: `${x.title} ${x.last} ${nameFor(x.account)}` })),
    ...S.groups.map((g) => ({ k: 'g', x: g, at: g.updated, arch: g.archived, text: `${g.title} ${g.last} group` })),
  ].filter((r) => !q || r.text.toLowerCase().includes(q)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const live = all.filter((r) => !r.arch), arch = all.filter((r) => r.arch);
  const row = (r) => (r.k === 'c' ? chatRow(r.x) : groupRow(r.x));
  put(el, (live.length ? live.map(row).join('')
    : q ? `<div class="empty">No chats match.</div>`
      : `<div class="empty"><b>No chats yet</b>Chats you start here, in the AgentDock app or on your phone all show up in this list.<br><button class="btn" data-new-chat type="button">${I.compose}New chat</button></div>`)
    + (arch.length ? `<button class="more" data-show-archived type="button">${I.archive}${S.showArchived ? 'Hide' : 'Show'} archived (${arch.length})</button>${S.showArchived ? arch.map(row).join('') : ''}` : ''));
}

/* ---------- new chat ---------- */
function renderPick() {
  page('pick');
  topBack(`<div class="who"><b>New chat</b><span>Pick who to talk to</span></div>`);
  const list = order(profiles().filter(isConnected));
  put(viewEl, list.length ? `<div class="pad">${list.map((p) => {
    const st = stateOf(p);
    return `<button class="pick" data-draft="${esc(p.id)}" ${p.can_chat ? '' : 'disabled'} type="button">${av(p, '', st.cls === 'busy' ? '' : st.cls)}
      <div class="row-main"><div class="row-top"><b>${esc(niceName(p))}</b></div><div class="row-sub">${esc(p.can_chat ? (p.email || provOf(p)?.maker || '') : st.text)}</div></div>${I.chev}</button>`;
  }).join('')}</div>` : `<div class="empty"><b>No agents connected</b><button class="btn" data-connect type="button">${I.plus}Connect an agent</button></div>`);
}
function openDraft(account) {
  const p = profile(account);
  // Start from what this agent used last time, so most chats are one tap.
  const last = S.sessions.find((x) => x.account === account && x.model);
  const model = last?.model && modelsFor(p?.provider).some((m) => m.id === last.model) ? last.model : '';
  S.t = { ...S.t, mode: 'setup', kind: 'chat', id: null, data: null, account, model, effort: model ? last.effort || '' : '', work: Boolean(last?.work), allModels: false };
  renderSetup();
}
function renderSetup() {
  const p = profile(S.t.account);
  page(`setup:${S.t.account}`);
  topBack(`${av(p, 's24')}<div class="who"><b>New chat</b><span>with ${esc(niceName(p))}</span></div>`, '', 'pick');
  const models = modelsFor(p?.provider);
  const efforts = effortsFor(p?.provider, S.t.model);
  if (S.t.effort && !efforts.some((e) => e.id === S.t.effort)) S.t.effort = '';
  const ready = S.t.model && (!efforts.length || S.t.effort);
  const shown = S.t.allModels ? models : models.filter((m, i) => i < 4 || m.id === S.t.model);
  put(viewEl, `<div class="pad">
    <div class="label">Model</div>
    <div class="choices">${shown.map((m) => `<button class="choice ${S.t.model === m.id ? 'on' : ''}" data-model="${esc(m.id)}" type="button"><b>${esc(m.label)}</b>${m.note ? `<span>${esc(m.note)}</span>` : ''}</button>`).join('') || '<div class="hint">No models found for this agent.</div>'}
      ${!S.t.allModels && models.length > 4 ? `<button class="more" data-all-models type="button">Show more models (${models.length - 4})</button>` : ''}</div>
    ${efforts.length ? `<div class="label">Reasoning</div><div class="chips">${efforts.map((e) => `<button class="chip ${S.t.effort === e.id ? 'on' : ''}" data-effort="${esc(e.id)}" ${S.t.model ? '' : 'disabled'} type="button">${esc(e.label)}</button>`).join('')}</div>` : ''}
    ${p?.provider !== 'gemini' ? `<div class="label">What it can do</div>
    <button class="toggle ${S.t.work ? 'on' : ''}" data-work type="button"><span class="toggle-text"><b>${S.t.work ? 'Can make changes' : 'Chat only'}</b><span>${S.t.work ? 'Can edit files, run commands and use your linked Chrome tabs.' : 'Answers questions. Turn on to let it edit files and run commands.'}</span></span><span class="switch"><i></i></span></button>` : ''}
    <div class="start"><button class="btn big" data-start ${ready ? '' : 'disabled'} type="button">Start chat</button></div></div>`);
}

/* ---------- new group chat ---------- */
function openGroupPick() {
  // Start from the agents in the last group chat (like the app), else one of each kind.
  const ok = chatable().map((p) => p.id);
  const lastG = S.groups.find((g) => (g.agents || []).some((a) => ok.includes(a.id)));
  const seen = new Set();
  const picked = lastG ? lastG.agents.map((a) => a.id).filter((id) => ok.includes(id))
    : chatable().filter((p) => !seen.has(p.provider) && seen.add(p.provider)).map((p) => p.id);
  S.t = { ...S.t, mode: 'gpick', kind: 'group', id: null, data: null, picked, gwork: Boolean(lastG?.work) };
  renderGroupPick();
}
function renderGroupPick() {
  page('gpick');
  topBack(`<div class="who"><b>New group chat</b><span>Pick who joins</span></div>`);
  const list = chatable();
  put(viewEl, list.length ? `<div class="pad">${list.map((p) => `<button class="pick ${S.t.picked.includes(p.id) ? 'on' : ''}" data-gwho="${esc(p.id)}" type="button">${av(p)}
      <div class="row-main"><div class="row-top"><b>${esc(niceName(p))}</b></div><div class="row-sub">${esc(provOf(p)?.maker || '')}</div></div><span class="tick">${I.check}</span></button>`).join('')}
    <div class="label">What they can do</div>
    <button class="toggle ${S.t.gwork ? 'on' : ''}" data-gwork type="button"><span class="toggle-text"><b>${S.t.gwork ? 'Can make changes' : 'Talk only'}</b><span>${S.t.gwork ? 'The lead agent can edit files and run commands.' : 'They talk it through. Turn on to let them do the work.'}</span></span><span class="switch"><i></i></span></button>
    <div class="start"><button class="btn big" data-gstart ${S.t.picked.length ? '' : 'disabled'} type="button">Start group chat</button></div></div>`
    : `<div class="empty"><b>No agents ready</b><button class="btn" data-connect type="button">${I.plus}Connect an agent</button></div>`);
}

/* ---------- thread (one chat or a group) ---------- */
async function openChat(id) {
  const known = S.sessions.find((x) => x.id === id);
  S.view = 'chats';
  S.t = { ...S.t, mode: 'thread', kind: 'chat', id, data: known ? { ...known, messages: null } : null, account: known?.account, model: known?.model || '', effort: known?.effort || '', work: Boolean(known?.work) };
  renderThread(true);
  const r = await hub(`/api/session?id=${encodeURIComponent(id)}`);
  if (!r.ok) { notice(r.error, 'err'); return; }
  if (S.t.id !== id) return;
  Object.assign(S.t, { data: r.session, account: r.session.account, model: r.session.model || '', effort: r.session.effort || '', work: Boolean(r.session.work) });
  renderThread(!known);
  paintThread(true);
}
async function openGroup(id) {
  const known = S.groups.find((g) => g.id === id);
  S.view = 'chats';
  S.t = { ...S.t, mode: 'thread', kind: 'group', id, data: known ? { ...known, messages: null } : null };
  renderThread(true);
  const r = await hub(`/api/group?id=${encodeURIComponent(id)}`);
  if (!r.ok) { notice(r.error, 'err'); return; }
  if (S.t.id !== id) return;
  S.t.data = r.group;
  threadTop(); paintThread(true);
}
function pickersHtml(p) {
  const efforts = effortsFor(p?.provider, S.t.model);
  return `<label class="pill" title="Model">${selectHtml('t-model', modelsFor(p?.provider), S.t.model, 'Pick model')}</label>
    ${efforts.length ? `<label class="pill" title="Reasoning">${selectHtml('t-effort', efforts.map((e) => ({ ...e, label: `${e.label} reasoning` })), S.t.effort, 'Pick reasoning')}</label>` : ''}
    ${p?.provider !== 'gemini' ? `<button class="pill ${S.t.work ? 'on' : ''}" id="t-work" type="button" title="${S.t.work ? 'Can edit files and run commands' : 'Chat only'}">${I.tool}${S.t.work ? 'Can make changes' : 'Chat only'}</button>` : ''}`;
}
function bindPickers() {
  const p = profile(S.t.account);
  const save = () => { if (S.t.id) hub('/api/session/model', { id: S.t.id, model: S.t.model, effort: S.t.effort, work: S.t.work }); threadTop(); };
  const redo = () => { $('pickers').innerHTML = pickersHtml(p); bindPickers(); save(); };
  const m = $('t-model'); if (m) m.onchange = () => { S.t.model = m.value; const ef = effortsFor(p?.provider, S.t.model); if (!ef.some((e) => e.id === S.t.effort)) S.t.effort = ef[Math.min(2, ef.length - 1)]?.id || ''; redo(); };
  const e = $('t-effort'); if (e) e.onchange = () => { S.t.effort = e.value; save(); };
  const w = $('t-work'); if (w) w.onclick = () => { S.t.work = !S.t.work; redo(); };
}
function threadTop() {
  const x = S.t.data;
  if (S.t.kind === 'group') {
    const g = x || {};
    topBack(`${stackOf(g)}<div class="who"><b>${esc(g.title || 'Group chat')}</b><span>${g.busy ? 'Working together…' : `${(g.agents || []).map((a) => nameFor(a.id)).join(', ')}`}</span></div>`,
      `<button class="ib" data-open-app type="button" title="Open in the AgentDock app">${I.open}</button>`);
    return;
  }
  const p = profile(S.t.account); const name = p ? niceName(p) : S.t.account || '';
  const bits = [modelLabel(p?.provider, S.t.model), effortLabel(p?.provider, S.t.effort)].filter(Boolean).join(' · ');
  topBack(`${av(p, 's24')}<div class="who"><b>${esc(x?.title || (S.t.id ? name : 'New chat'))}</b><span>${esc(x?.busy ? `${name} is ${S.t.work ? 'working' : 'thinking'}…` : [name, bits].filter(Boolean).join(' · '))}</span></div>`,
    S.t.id ? `<button class="ib" data-open-app type="button" title="Open in the AgentDock app">${I.open}</button>` : '');
}
function renderThread(fresh) {
  const group = S.t.kind === 'group';
  const p = group ? null : profile(S.t.account);
  if (!page(`thread:${S.t.kind}:${S.t.id || 'new'}`, 'view fill') && !fresh) { threadTop(); paintThread(); return; }
  threadTop();
  const blocked = group || !p ? '' : (p.can_chat ? '' : blockedReason(p));
  const canSignIn = p && p.provider !== 'gemini' && (p.tokenExpired || !p.signedIn);
  viewEl.innerHTML = `${group ? '' : `<div class="bar" id="pickers">${pickersHtml(p)}</div>`}
    <div class="scroll" id="t-scroll"></div>
    ${blocked ? `<div class="blocked"><span>${esc(blocked)}</span>${canSignIn ? `<button class="btn" data-signin="${esc(p.id)}" type="button">Sign in</button>` : ''}</div>`
      : `<div class="composer"><div class="box"><textarea id="t-input" rows="1" placeholder="${group ? 'Message the group' : `Message ${esc(p ? niceName(p) : '')}`}"></textarea><button class="send" id="t-send" type="button" title="Send">${I.send}</button></div></div>`}`;
  if (!group) bindPickers();
  const ta = $('t-input');
  if (ta) {
    const draftKey = `draft:${S.t.kind}:${S.t.id || S.t.account}`;
    ta.value = sessionStorage.getItem(draftKey) || '';
    autosize(ta);
    ta.oninput = () => { autosize(ta); sessionStorage.setItem(draftKey, ta.value); syncSend(); };
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendThread(); } };
    $('t-send').onclick = () => (sendBtnStops() ? stopThread() : sendThread());
    setTimeout(() => ta.focus(), 0);
  }
  paintThread(true);
}
const sendBtnStops = () => Boolean(S.t.data?.busy) && !$('t-input')?.value.trim();
function syncSend() {
  const btn = $('t-send'); if (!btn) return;
  const stop = sendBtnStops();
  btn.classList.toggle('stop', stop);
  btn.innerHTML = stop ? I.stop : I.send;
  btn.title = stop ? 'Stop' : S.t.data?.busy ? 'Send now (it reads this next)' : 'Send';
  btn.disabled = !stop && !$('t-input')?.value.trim();
}
const stepName = (s) => {
  const n = String(s?.name || s?.tool || '');
  const inp = s?.input || {};
  const f = inp.file_path || inp.path || inp.url || inp.command || inp.pattern || '';
  return n ? `${n}${f ? ' · ' + String(f).split(/[\\/]/).pop().slice(0, 60) : ''}` : '';
};
function msgHtml(m, opts) {
  const user = opts.group ? m.from === 'me' : m.role === 'user';
  const pics = (m.images || []).length ? `<div class="pics">${m.images.map((i) => `<img src="${HUB}/media/${encodeURIComponent(i.id)}" alt="" loading="lazy" />`).join('')}</div>` : '';
  if (user) return `<div class="msg user">${pics}${m.text ? `<div class="ub">${esc(m.text)}</div>` : ''}</div>`;
  if (m.role === 'note') return `<div class="stamp">${esc(m.text)}</div>`;
  const who = opts.group ? profile(m.from) : profile(m.account || S.t.account);
  const head = opts.group || opts.multi ? `<div class="ahead">${av(who, 's24')}<b style="color:${esc(who?.color || 'var(--soft)')}">${esc(nameFor(opts.group ? m.from : m.account))}</b><time>${esc(ago(m.time))}</time></div>` : '';
  const steps = (m.steps || []).length ? `<div class="steps-line">${I.steps}Worked · ${m.steps.length} step${m.steps.length > 1 ? 's' : ''}</div>` : '';
  const err = m.role === 'error' || /^\(could not reply/i.test(m.text || '');
  return `<div class="msg">${head}${steps}<div class="ai ${err ? 'err' : ''}">${md(m.text)}</div>${pics}</div>`;
}
function workingHtml() {
  const x = S.t.data; if (!x?.busy) return '';
  if (S.t.kind === 'group') {
    const st = x.run?.status || {};
    const on = Object.entries(st).filter(([, v]) => v && /think|work|typing|run/i.test(v.state || '')).map(([id, v]) => ({ id, step: v.step, working: v.state === 'working' }));
    const list = on.length ? on : (x.run?.speaking ? [{ id: x.run.speaking }] : []);
    return (list.length ? list : [{ id: '' }]).map((w) => `<div class="working">${DOTS}<span>${esc(w.id ? `${nameFor(w.id)} is ${w.working ? 'working' : 'thinking'}` : 'Working together')}</span>${w.step ? `<span class="step">· ${esc(w.step)}</span>` : ''}</div>`).join('');
  }
  const p = profile(S.t.account);
  const live = (x.steps || []).at(-1);
  const partial = x.partial ? `<div class="msg"><div class="ai">${md(x.partial)}</div></div>` : '';
  return `${partial}<div class="working">${DOTS}<span>${esc(p ? niceName(p) : 'Agent')} is ${S.t.work ? 'working' : 'thinking'}</span>${live ? `<span class="step">· ${esc(stepName(live))}</span>` : ''}</div>`;
}
function paintThread(force = false) {
  const box = $('t-scroll'); if (!box) return;
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  const x = S.t.data; const msgs = x?.messages;
  const group = S.t.kind === 'group';
  let html;
  if (msgs === null || (!x && S.t.id)) html = '<div class="skel"></div><div class="skel"></div>';
  else if (!msgs?.length && !x?.busy) {
    const p = profile(S.t.account);
    html = group ? `<div class="hello">${stackOf(x || {})}<b>Group chat</b>Say what you need. They take turns and build on each other.</div>`
      : `<div class="hello">${av(p, 'xl')}<b>${esc(niceName(p))}</b>${esc([modelLabel(p?.provider, S.t.model), effortLabel(p?.provider, S.t.effort) && `${effortLabel(p?.provider, S.t.effort)} reasoning`].filter(Boolean).join(' · '))}<br>${S.t.work ? 'It can edit files and run commands.' : 'Chat only.'} Say what you need.</div>`;
  } else {
    const multi = !group && new Set((msgs || []).filter((m) => m.role === 'assistant').map((m) => m.account)).size > 1;
    html = (msgs || []).map((m) => msgHtml(m, { group, multi })).join('') + workingHtml();
  }
  put(box, html);
  syncSend();
  if (force || near) box.scrollTop = box.scrollHeight;
  if (!box.__ro) {
    box.__stick = true;
    box.addEventListener('scroll', () => { box.__stick = box.scrollHeight - box.scrollTop - box.clientHeight < 90; }, { passive: true });
    box.__ro = new ResizeObserver(() => { if (box.__stick) box.scrollTop = box.scrollHeight; });
    box.__ro.observe(box);
    box.addEventListener('load', () => { if (box.__stick) box.scrollTop = box.scrollHeight; }, true);
  }
}
async function sendThread() {
  const ta = $('t-input'); if (!ta) return;
  const text = ta.value.trim(); if (!text) return;
  const draftKey = `draft:${S.t.kind}:${S.t.id || S.t.account}`;
  ta.value = ''; autosize(ta); sessionStorage.removeItem(draftKey);
  let r;
  if (S.t.kind === 'group') {
    if (S.t.data) { S.t.data.messages = [...(S.t.data.messages || []), { from: 'me', text, time: new Date().toISOString() }]; S.t.data.busy = true; paintThread(true); }
    r = await hub('/api/groups/send', { id: S.t.id, text });
    if (r.ok) { await pollThread(); loadLists(); }
  } else {
    const p = profile(S.t.account);
    if (!S.t.model || (effortsFor(p?.provider, S.t.model).length && !S.t.effort)) { notice('Pick a model and reasoning level at the top first.', 'err'); ta.value = text; return; }
    const opts = { model: S.t.model, effort: S.t.effort, work: S.t.work };
    // Show it straight away; the hub's copy replaces it a moment later.
    if (S.t.data) { S.t.data.messages = [...(S.t.data.messages || []), { role: 'user', text, time: new Date().toISOString() }]; S.t.data.busy = true; paintThread(true); }
    if (!S.t.id) {
      r = await hub('/api/session/new', { account: S.t.account, ...opts, text });
      if (r.ok) { S.t.id = r.session.id; S.t.data = r.session; renderThread(true); }
    } else {
      r = await hub('/api/session/send', { id: S.t.id, text, ...opts });
      if (r.ok) { S.t.data = r.session; threadTop(); paintThread(true); }
    }
    loadLists();
  }
  if (!r.ok) { notice(r.error, 'err'); const t2 = $('t-input'); if (t2) { t2.value = text; autosize(t2); syncSend(); } }
}
async function stopThread() {
  if (S.t.kind === 'group') await hub('/api/groups/stop', { id: S.t.id });
  else await hub('/api/session/stop', { id: S.t.id });
  pollThread();
}
let polling = false;
async function pollThread() {
  if (polling || S.view !== 'chats' || S.t.mode !== 'thread' || !S.t.id) return;
  polling = true;
  try {
    const id = S.t.id, kind = S.t.kind;
    const r = kind === 'group' ? await hub(`/api/group?id=${encodeURIComponent(id)}`) : await hub(`/api/session?id=${encodeURIComponent(id)}`);
    if (!r.ok || S.t.id !== id || S.t.mode !== 'thread') return;
    const was = S.t.data?.busy;
    S.t.data = kind === 'group' ? r.group : r.session;
    threadTop(); paintThread();
    if (was && !S.t.data.busy) loadLists();
  } finally { polling = false; }
}

/* ---------- agents ---------- */
const RING_C = 2 * Math.PI * 28;
const usagePct = (p) => { const u = p.usage; const use = !p.tokenExpired && u ? (u.weekly?.percent >= 100 ? u.weekly : u.five_hour || u.weekly) : null; return use ? Math.max(0, Math.min(100, Math.round(use.percent))) : null; };
function agentCell(p) {
  const st = stateOf(p); const pct = usagePct(p);
  const text = st.cls === 'ok' && pct != null ? `${pct}% used` : st.text;
  const off = pct == null ? 0 : RING_C * (1 - pct / 100);
  return `<div class="agent ${st.cls === 'busy' ? 'busy' : ''}" data-agent="${esc(p.id)}" role="button" tabindex="0" style="--c:${esc(p.color || '#fff')}">
    <div class="ring-wrap"><svg class="ring" viewBox="0 0 62 62"><circle class="track" cx="31" cy="31" r="28"/><circle class="fill ${pct == null ? 'idle' : ''}" cx="31" cy="31" r="28" stroke-dasharray="${RING_C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>${av(p, '', st.cls === 'busy' ? '' : st.cls)}</div>
    <div class="agent-name">${esc(niceName(p))}</div><div class="agent-state ${['warn', 'err'].includes(st.cls) ? st.cls : ''}">${esc(text)}</div></div>`;
}
function renderAgents() {
  page('agents');
  topMain('Agents', `<button class="ib solid" data-connect type="button" title="Connect an agent">${I.plus}</button>`);
  if (!S.online && !profiles().length) { put(viewEl, offline()); return; }
  const connected = order(profiles().filter(isConnected));
  const waiting = connected.filter((p) => p.auth_flow?.status === 'waiting');
  put(viewEl, `${waiting.length ? `<div class="label">Finish signing in</div>${waiting.map((p) => `
      <div class="row">${av(p, '', 'warn')}<div class="row-main"><div class="row-top"><b>${esc(niceName(p))}</b></div><div class="row-sub">Finish in the sign-in tab that opened.</div></div>${p.auth_flow?.url ? `<button class="btn quiet" data-open-url="${esc(p.auth_flow.url)}" type="button">Open</button>` : ''}</div>
      ${p.auth_flow?.needsCode ? `<div class="code-row"><input data-code="${esc(p.id)}" placeholder="Paste the code from the sign-in page" /><button class="btn" data-submit-code="${esc(p.id)}" type="button">Send</button></div>` : ''}`).join('')}` : ''}
    <div class="grid">${connected.map(agentCell).join('')}
      <div class="agent add" data-connect role="button" tabindex="0"><div class="ring-wrap">${I.plus}</div><div class="agent-name">Connect</div><div class="agent-state">Add an account</div></div></div>
    <div class="hint" style="padding:14px 10px">Add as many accounts of the same agent as you like. Each stays signed in, so you never have to sign out and back in.</div>`);
}
function meter(label, u) {
  if (!u) return '';
  const pct = Math.max(0, Math.min(100, Math.round(u.percent)));
  return `<div class="meter"><div class="meter-top"><span>${esc(label)}</span><b>${pct}%</b></div><div class="track-bar"><i class="${pct >= 100 ? 'full' : pct >= 75 ? 'hot' : ''}" style="width:${pct}%"></i></div>${u.resets_at ? `<small>${esc(untilText(u.resets_at))}</small>` : ''}</div>`;
}
function renderAgent() {
  const p = profile(S.agentId);
  if (!p) { S.view = 'agents'; renderAgents(); return; }
  const fresh = page(`agent:${p.id}`);
  const st = stateOf(p);
  const chats = S.sessions.filter((x) => x.account === p.id).length;
  topBack(`<div class="who"><b>${esc(niceName(p))}</b><span>${esc(provOf(p)?.name || '')}${p.email ? ' · ' + esc(p.email) : ''}</span></div>`, '', 'agents');
  const html = `<div class="hero">${av(p, 'xl', st.cls === 'busy' ? '' : st.cls)}<b>${esc(niceName(p))}</b><span class="state ${st.cls}">${esc(st.text)}</span>
      <div class="hero-acts"><button class="btn" data-draft="${esc(p.id)}" ${p.can_chat ? '' : 'disabled'} type="button">${I.chat}New chat</button>
      <button class="btn quiet" data-agent-chats="${esc(p.id)}" ${chats ? '' : 'disabled'} type="button">Chats · ${chats}</button></div></div>
    ${p.usage?.five_hour || p.usage?.weekly ? `<div class="label">Allowance</div><div class="meters">${meter('5-hour', p.usage.five_hour)}${meter('Weekly', p.usage.weekly)}</div>` : ''}
    <div class="label">Name</div><div class="field"><input id="a-name" maxlength="24" placeholder="${esc(niceName({ ...p, nickname: '' }))}" value="${esc(p.nickname || '')}" /><button class="btn quiet" id="a-save" type="button">Save</button></div>
    <div class="label">Colour</div><div class="swatches">${Object.entries(COLORS).map(([k, hex]) => `<button class="sw ${p.chrome_color === k ? 'on' : ''}" data-color="${k}" style="--c:${hex}" title="${k}" type="button"></button>`).join('')}</div>
    <div class="hint">Used for its ring, its tab group, and the outline on any tab it's using.</div>
    <div class="label">Tab outline</div><div class="field"><span class="hint" style="flex:1;padding:0">See it take over a tab for 10 seconds.</span><button class="btn quiet" data-outline="${esc(p.id)}" type="button">${I.frame}Show me</button></div>
    <div class="label">Account</div><div class="field">${p.provider !== 'gemini' ? `<button class="btn quiet" data-signin="${esc(p.id)}" type="button">${p.tokenExpired || !p.signedIn ? 'Sign in' : 'Sign in again'}</button>` : ''}${p.is_default ? '' : `<button class="btn danger" data-remove="${esc(p.id)}" type="button">${I.trash}Remove</button>`}</div>`;
  const typing = document.activeElement?.id === 'a-name';
  if (!typing) put(viewEl, html);
  if (fresh || !typing) {
    const inp = $('a-name');
    const save = async () => { const r = await hub('/api/profile/update', { id: p.id, name: inp.value }); if (!r.ok) return notice(r.error, 'err'); notice('Saved.', 'ok'); inp.blur(); refreshDash(); };
    $('a-save').onclick = save;
    inp.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  }
}
async function showOutline(id) {
  if (!S.dash?.chrome?.connected) return notice('Link Chrome first (the link button at the top).', 'err');
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const t = (S.dash.tabs || []).find((x) => x.url === active?.url) || (S.dash.tabs || []).find((x) => /^https?:/.test(x.url || ''));
  if (!t) return notice('Open a normal web page first, then press Show me.', 'err');
  const r = await hub('/api/call', { who: id, name: 'tab_claim', args: { tab_id: t.tab_id, mode: 'exclusive', force: true, note: 'Outline preview' } });
  if (!r.ok) return notice(r.error, 'err');
  notice(`${nameFor(id)} has "${t.title || host(t.url)}" for 10 seconds.`, 'ok');
  setTimeout(() => hub('/api/call', { who: id, name: 'tab_release', args: { tab_id: t.tab_id } }), 10000);
}
function renderConnect() {
  page('connect');
  topBack(`<div class="who"><b>Connect an agent</b><span>Sign in with your own accounts</span></div>`, '', 'agents');
  put(viewEl, `<div class="pad">${PROVIDERS.map((prov) => {
    const list = profiles().filter((p) => p.provider === prov.id);
    const on = list.filter((p) => p.signedIn && !p.tokenExpired && p.provider !== 'gemini');
    let side;
    if (prov.id === 'gemini') side = list[0]?.can_chat ? `<span class="done">${I.check}Ready</span>` : `<span class="row-sub">Open the app</span>`;
    else if (!prov.multi && on.length) side = `<span class="done">${I.check}Connected</span>`;
    else side = `<button class="btn ${on.length ? 'quiet' : ''}" data-connect-provider="${prov.id}" ${S.busy === prov.id ? 'disabled' : ''} type="button">${S.busy === prov.id ? 'Opening…' : on.length ? `${I.plus}Add another` : 'Connect'}</button>`;
    return `<div class="row">${av({ provider: prov.id, color: '#3a3a40' })}<div class="row-main"><div class="row-top"><b>${esc(prov.name)}</b></div><div class="row-sub">${esc(prov.maker)}${on.length ? ` · ${on.length} connected` : ''}</div></div>${side}</div>`;
  }).join('')}</div>`);
}
async function connectProvider(provId) {
  const spare = profiles().filter((p) => p.provider === provId).find((p) => !p.signedIn || p.tokenExpired);
  S.busy = provId; renderConnect();
  const r = spare ? await send({ type: 'SIGN_IN_PROFILE', id: spare.id }) : await send({ type: 'ADD_AND_SIGN_IN', provider: provId });
  S.busy = null;
  if (!r.ok) { notice(r.error || 'Could not start sign-in.', 'err'); renderConnect(); return; }
  notice('A sign-in tab opened. Finish there and the agent shows up here by itself.');
  S.view = 'agents'; await refreshDash(); render();
}

/* ---------- tabs agents are using + what they did ---------- */
function dayLabel(iso) {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return 'Today';
  if (d.toDateString() === new Date(Date.now() - 864e5).toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
}
function renderTabs() {
  page('tabs');
  topMain('Tabs', S.changes.length ? `<button class="ib" data-changes-clear type="button" title="Clear the list">${I.trash}</button>` : '');
  const tabs = S.dash?.tabs || [];
  const using = tabs.filter((t) => t.mode && t.mode !== 'free');
  let html = using.length ? `<div class="label">Agents using tabs now</div>${using.map((t) => {
    const owner = profile(t.owner); const c = t.color || owner?.color || '#fff';
    return `<div class="row claimed" data-focus="${esc(t.tab_id)}" role="button" tabindex="0" title="Show this tab" style="--c:${esc(c)}">${av(owner, 's24')}
      <div class="row-main"><div class="row-top"><b style="color:${esc(c)}">${esc(nameFor(t.owner))}${t.mode === 'shared' ? ' + others' : ''}</b></div><div class="row-sub">${esc(t.title || host(t.url))}</div></div>
      <button class="ib" data-release="${esc(t.tab_id)}" type="button" title="Take this tab back">${I.unlock}</button></div>`;
  }).join('')}` : '';
  if (!S.changes.length) {
    put(viewEl, html + `<div class="empty"><b>Nothing yet</b>When an agent opens, clicks or types on one of your tabs, it shows here in plain words.${S.dash?.chrome?.connected ? '' : `<br><button class="btn" data-link type="button">${I.link}Link Chrome</button>`}</div>`);
    return;
  }
  let day = ''; let i = 0; const list = S.changes;
  while (i < list.length) {
    const c = list[i]; const d = dayLabel(c.time);
    if (d !== day) { html += `<div class="label">${esc(d)}</div>`; day = d; }
    const steps = [c];
    while (i + 1 < list.length && list[i + 1].who === c.who && host(list[i + 1].url) === host(c.url) && dayLabel(list[i + 1].time) === d && steps.length < 6) steps.push(list[++i]);
    i++;
    const p = profile(c.who); const open = tabs.find((t) => t.url === c.url);
    html += `<div class="row" ${open ? `data-focus="${esc(open.tab_id)}" role="button" tabindex="0" title="Show this tab"` : ''} style="align-items:flex-start">${av(p, 's24')}
      <div class="row-main"><div class="row-top"><b style="color:${esc(p?.color || '#fff')}">${esc(nameFor(c.who))}</b><time>${esc(new Date(c.time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }))}</time></div>
        <ul class="steps">${steps.slice().reverse().map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul>
        <div class="row-sub">${esc(c.title || host(c.url) || 'A tab')}</div></div></div>`;
  }
  put(viewEl, html);
}

/* ---------- main ---------- */
function render() {
  renderTabbar();
  if (S.view === 'agents') renderAgents();
  else if (S.view === 'agent') renderAgent();
  else if (S.view === 'connect') renderConnect();
  else if (S.view === 'tabs') renderTabs();
  else if (S.t.mode === 'thread') renderThread(false);
  else if (S.t.mode === 'setup') renderSetup();
  else if (S.t.mode === 'pick') renderPick();
  else if (S.t.mode === 'gpick') renderGroupPick();
  else renderList();
}
function switchView(v) {
  if (v === 'chats' && S.view === 'chats') { S.t.mode = 'list'; S.t.id = null; }
  S.view = v;
  chrome.storage.local.set({ lastView: ['connect', 'agent'].includes(v) ? 'agents' : v });
  render();
  if (v === 'tabs') loadChanges().then(() => S.view === 'tabs' && render());
}
async function loadLists() {
  const [a, b] = await Promise.all([hub('/api/sessions'), hub('/api/groups')]);
  if (a.ok) S.sessions = a.sessions || [];
  if (b.ok) S.groups = b.groups || [];
  S.online = a.ok || S.online;
  saveCache(); renderTabbar();
  if (S.view === 'chats' && S.t.mode === 'list') paintList();
}
async function loadChanges() { const r = await hub('/api/changes'); if (r.ok) S.changes = r.changes || []; }
async function refreshDash() {
  const r = await send({ type: 'GET_CACHED' });
  S.online = Boolean(r?.online);
  if (r?.data) S.dash = r.data;
  if (S.online && !S.models) { const m = await hub('/api/models'); if (m.ok) S.models = m.models; }
  const lc = r?.lastConnected;
  if (lc && Date.now() - lc.at < 5 * 60 * 1000) notice(`${lc.email || lc.label} is signed in.`, 'ok');
  saveCache();
  const typing = document.activeElement && viewEl.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (S.view === 'chats' && S.t.mode !== 'list') { threadTopSafe(); renderTabbar(); return; }
  if (!typing) render(); else renderTabbar();
}
const threadTopSafe = () => { if (S.t.mode === 'thread') threadTop(); };

async function linkChrome() {
  if (!S.online) { await refreshDash(); await loadLists(); return; }
  if (S.linking) return;
  S.linking = true; render();
  notice('Connecting… if Chrome asks, press Allow.');
  const r = await send({ type: 'CONNECT_CHROME', force: true });
  S.linking = false;
  if (!r.ok) notice(r.error || 'Could not link Chrome.', 'err'); else notice('Connected.', 'ok');
  refreshDash();
}
document.querySelectorAll('#tabbar button').forEach((b) => (b.onclick = () => switchView(b.dataset.view)));

document.body.addEventListener('click', async (e) => {
  const t = (sel) => e.target.closest(sel);
  let el;
  if ((el = t('[data-archive]'))) {
    e.stopPropagation();
    const r = await hub('/api/session/archive', { id: el.dataset.archive, archived: el.dataset.to === '1' });
    if (!r.ok) notice(r.error, 'err'); else notice(el.dataset.to === '1' ? 'Chat archived.' : 'Chat moved back.', 'ok');
    loadLists();
  } else if ((el = t('[data-garchive]'))) {
    e.stopPropagation();
    const r = await hub('/api/groups/archive', { id: el.dataset.garchive, archived: el.dataset.to === '1' });
    if (!r.ok) notice(r.error, 'err'); else notice(el.dataset.to === '1' ? 'Group chat archived.' : 'Group chat moved back.', 'ok');
    loadLists();
  } else if ((el = t('[data-del]'))) {
    e.stopPropagation();
    const x = S.sessions.find((y) => y.id === el.dataset.del);
    if (!confirm(`Delete "${x?.title || 'this chat'}"? It goes from the app and your phone too.`)) return;
    await hub('/api/session/delete', { id: el.dataset.del });
    loadLists();
  } else if ((el = t('[data-gdel]'))) {
    e.stopPropagation();
    const g = S.groups.find((y) => y.id === el.dataset.gdel);
    if (!confirm(`Delete "${g?.title || 'this group chat'}"? It goes from the app and your phone too.`)) return;
    await hub('/api/groups/delete', { id: el.dataset.gdel });
    loadLists();
  } else if ((el = t('[data-open]'))) openChat(el.dataset.open);
  else if ((el = t('[data-gopen]'))) openGroup(el.dataset.gopen);
  else if (t('[data-new-chat]')) { S.view = 'chats'; S.t.mode = 'pick'; render(); }
  else if (t('[data-new-group]')) { S.view = 'chats'; openGroupPick(); }
  else if ((el = t('[data-draft]'))) { S.view = 'chats'; openDraft(el.dataset.draft); renderTabbar(); }
  else if ((el = t('[data-model]'))) { S.t.model = el.dataset.model; const ef = effortsFor(profile(S.t.account)?.provider, S.t.model); if (!ef.some((x) => x.id === S.t.effort)) S.t.effort = ''; renderSetup(); }
  else if (t('[data-all-models]')) { S.t.allModels = true; renderSetup(); }
  else if ((el = t('[data-effort]'))) { S.t.effort = el.dataset.effort; renderSetup(); }
  else if (t('[data-work]')) { S.t.work = !S.t.work; renderSetup(); }
  else if (t('[data-start]')) { S.t.mode = 'thread'; S.t.data = { messages: [], busy: false }; renderThread(true); }
  else if ((el = t('[data-gwho]'))) { const id = el.dataset.gwho; S.t.picked = S.t.picked.includes(id) ? S.t.picked.filter((x) => x !== id) : [...S.t.picked, id]; renderGroupPick(); }
  else if (t('[data-gwork]')) { S.t.gwork = !S.t.gwork; renderGroupPick(); }
  else if (t('[data-gstart]')) {
    const r = await hub('/api/groups/new', { agents: S.t.picked.map((id) => ({ id })), mode: 'turns', replies: 1, lead: S.t.picked[0], work: S.t.gwork });
    if (!r.ok) return notice(r.error, 'err');
    S.groups = [r.group, ...S.groups];
    S.t = { ...S.t, mode: 'thread', kind: 'group', id: r.group.id, data: r.group };
    renderThread(true);
  } else if (t('[data-show-archived]')) { S.showArchived = !S.showArchived; paintList(); }
  else if ((el = t('[data-back]'))) {
    const to = el.dataset.back;
    if (to === 'agents') return switchView('agents');
    if (to === 'pick') { S.t.mode = 'pick'; return render(); }
    S.t.mode = 'list'; S.t.id = null; S.t.data = null; render(); loadLists();
  } else if (t('[data-open-app]')) {
    chrome.tabs.create({ url: `${HUB}/desktop/`, active: true });
  } else if ((el = t('[data-remove]'))) {
    if (!confirm(`Remove ${nameFor(el.dataset.remove)} from AgentDock?`)) return;
    const r = await send({ type: 'REMOVE_PROFILE', id: el.dataset.remove });
    if (!r.ok) notice(r.error || 'Could not remove it.', 'err');
    S.view = 'agents'; await refreshDash(); render();
  } else if ((el = t('[data-release]'))) { e.stopPropagation(); await send({ type: 'RELEASE_TAB', tabId: el.dataset.release }); refreshDash(); }
  else if (t('[data-link]')) linkChrome();
  else if (t('[data-connect]')) switchView('connect');
  else if ((el = t('[data-agent]'))) { S.agentId = el.dataset.agent; S.view = 'agent'; render(); }
  else if ((el = t('[data-agent-chats]'))) { S.search = nameFor(el.dataset.agentChats); S.view = 'chats'; S.t.mode = 'list'; render(); }
  else if ((el = t('[data-color]'))) { const r = await hub('/api/profile/update', { id: S.agentId, color: el.dataset.color }); if (!r.ok) notice(r.error, 'err'); refreshDash(); }
  else if ((el = t('[data-outline]'))) showOutline(el.dataset.outline);
  else if ((el = t('[data-connect-provider]'))) connectProvider(el.dataset.connectProvider);
  else if (t('[data-changes-clear]')) { if (!confirm('Clear the list?')) return; await hub('/api/changes/clear', {}); S.changes = []; render(); }
  else if ((el = t('[data-open-url]'))) chrome.tabs.create({ url: el.dataset.openUrl, active: true });
  else if ((el = t('[data-signin]'))) {
    const r = await send({ type: 'SIGN_IN_PROFILE', id: el.dataset.signin });
    if (!r.ok) notice(r.error || 'Could not start sign-in.', 'err'); else notice('A sign-in tab opened. Finish there and this updates by itself.');
    refreshDash();
  } else if ((el = t('[data-submit-code]'))) {
    const id = el.dataset.submitCode;
    const code = document.querySelector(`[data-code="${CSS.escape(id)}"]`)?.value?.trim();
    if (!code) return;
    const r = await send({ type: 'SUBMIT_CODE', id, code });
    if (!r.ok) notice(r.error || 'That code did not work.', 'err');
    refreshDash();
  } else if ((el = t('[data-focus]'))) send({ type: 'FOCUS_TAB', tabId: el.dataset.focus });
});
document.body.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); }
});

/* ---------- background waves (same dotted waves as the app and the site) ---------- */
function waves() {
  const c = $('waves'); const x = c.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, h = 0, t = 0, last = 0;
  const rows = [[0.30, '212,166,74', 1], [0.52, '185,188,198', -1], [0.74, '255,255,255', 1]];
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 2); w = c.clientWidth; h = c.clientHeight; c.width = w * dpr; c.height = h * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0); draw(); };
  function draw() {
    x.clearRect(0, 0, w, h);
    for (const [pos, col, dir] of rows) for (let band = 0; band < 5; band++) for (let px = 0; px < w + 10; px += 10) {
      const y = h * pos + band * 11 + Math.sin(px * 0.009 + t * dir + band * 0.5) * 22 + Math.sin(px * 0.02 - t * 0.7) * 6;
      const a = (0.42 - band * 0.07) * (0.55 + 0.45 * Math.sin(px * 0.016 + t + band));
      if (a > 0.02) { x.fillStyle = `rgba(${col},${a.toFixed(3)})`; x.fillRect(px, y, 1.6, 1.6); }
    }
  }
  function frame(now) { requestAnimationFrame(frame); if (document.hidden || now - last < 40) return; last = now; t += 0.012; draw(); }
  new ResizeObserver(size).observe(c); size();
  if (!still) requestAnimationFrame(frame);
}

(async () => {
  // 1. Paint straight away from the last saved state.
  const saved = await chrome.storage.local.get(['lastView', 'cache2']);
  if (saved.lastView && ['chats', 'agents', 'tabs'].includes(saved.lastView)) S.view = saved.lastView;
  const c = saved.cache2;
  if (c) { S.dash = c.dash; S.models = c.models; S.sessions = c.sessions || []; S.groups = c.groups || []; S.online = true; }
  if (c) render(); else put(viewEl, '<div class="skel"></div><div class="skel"></div><div class="skel"></div>');
  waves();
  // 2. Catch up with the hub (the dashboard comes from the background worker's last poll, so it's instant).
  await Promise.all([refreshDash(), loadLists()]);
  render();
  // 3. Keep in step with the app and the phone.
  setInterval(refreshDash, 3000);
  setInterval(loadLists, 2500);
  setInterval(pollThread, 1200);
})();
