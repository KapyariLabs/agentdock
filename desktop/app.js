/* Kapyari Hub desktop: chats with every connected agent, switch agent or model mid-chat. */
(() => {
  const TOKEN = window.__HUB_TOKEN__ || '';
  setTimeout(() => document.body.classList.add('ready'), 4000);
  const NATIVE = Boolean(window.chrome && window.chrome.webview);
  if (NATIVE) requestAnimationFrame(() => requestAnimationFrame(() => { try { window.chrome.webview.postMessage({ type: 'splashUp' }); } catch {} }));
  // Each logo copy gets its own gradient id: a shared id breaks when the first copy is hidden (Gemini showed blank).
  let logoN = 0;
  const LOGOS = new Proxy(window.KAPYARI_LOGOS || {}, { get: (o, k) => { const v = o[k]; if (typeof v !== 'string' || !v.includes('id="')) return v; const n = ++logoN; return v.replace(/id="(\w+)"/g, `id="$1_${n}"`).replace(/url\(#(\w+)\)/g, `url(#$1_${n})`); } });
  const COLORS = { grey: '#A1A1AA', blue: '#3B82F6', red: '#EF4444', yellow: '#EAB308', green: '#22C55E', pink: '#EC4899', purple: '#A855F7', cyan: '#06B6D4', orange: '#F97316' };
  const PROV = { claude: 'Claude', codex: 'ChatGPT', grok: 'Grok', gemini: 'Gemini' };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem('kh.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => localStorage.setItem('kh.' + k, JSON.stringify(v)),
  };

  /* ---------- window bridge (WebView2 shell) ---------- */
  const pending = new Map();
  let reqN = 0;
  if (NATIVE) {
    window.chrome.webview.addEventListener('message', (ev) => {
      const m = ev.data || {};
      if (m.reqId && pending.has(m.reqId)) { pending.get(m.reqId)(m); pending.delete(m.reqId); }
      if (m.type === 'windowState') $('win-max').title = m.maximized ? 'Restore' : 'Maximise';
      if (m.type === 'browserState') browserMsg(m);
    });
  }
  function native(type, payload = {}) {
    if (!NATIVE) return Promise.resolve(null);
    const reqId = ++reqN;
    return new Promise((res) => {
      pending.set(reqId, res);
      window.chrome.webview.postMessage({ type, reqId, ...payload });
      setTimeout(() => { if (pending.has(reqId)) { pending.delete(reqId); res(null); } }, 60000);
    });
  }
  const nativeSend = (type, payload = {}) => { if (NATIVE) try { window.chrome.webview.postMessage({ type, ...payload }); } catch {} };
  const openUrl = (url) => (NATIVE ? native('openExternal', { url }) : window.open(url, '_blank', 'noopener'));
  async function pickFolder(initial) {
    if (NATIVE) return (await native('pickFolder', { initial: initial || '' }))?.path || null;
    const v = window.prompt('Folder for this chat', initial || '');
    return v ? v.trim() : null;
  }

  /* ---------- hub ---------- */
  async function api(path, body) {
    const opts = { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: 'Bearer ' + TOKEN } };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const r = await fetch(path, opts);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || `Hub error ${r.status}`);
    return j;
  }

  /* ---------- state ---------- */
  const S = {
    profiles: [], models: {}, sessions: [], chrome: {}, changes: [],
    conf: { messages: [], typing: [], run: {} },
    view: store.get('view', 'chat'), curId: store.get('cur', null), cur: null, agentId: null,
    draft: { work: false, cwd: '', ...store.get('pick', {}) },
    prefs: { panelOnStart: true, bg: 'full', textSize: 'normal', sound: true, enterSends: true, busyMode: 'now', stepsOpen: false, newWork: false, newCwd: '', theme: 'dark', lessMotion: false, ...store.get('prefs', {}) },
    hubSettings: { autoCompact: 0 },
    plugins: null, plugAgents: [], plugCat: 'All', plugQ: '', plugOpen: null, plugBusy: '',
    q: '', showArchived: false, hubDown: false,
    menuAgent: null, chromeUsers: [], tabs: [], ptab: store.get('ptab', 'context'), shotTab: null,
    projects: [], attach: [], sideLimit: 40, setTab: 'general', openSteps: new Set(), projEdit: null,
    groups: [], groupId: store.get('groupId', null), group: null, gSetup: null, gEdit: null, mediaPage: 0,
    plugBusySet: new Set(), plugQueue: [],
    sideTab: store.get('sideTab', 'chats'), ptool: /^(preview|browser)$/.test(store.get('ptool', 'details')) ? 'details' : store.get('ptool', 'details'),
    showAll: new Set(), editing: null, review: null, sched: null, gh: null, ghRepos: null, git: null, logs: null, logLevel: 'all', projTab: 'setup', schEdit: null, runOpen: null,
  };
  const projectById = (id) => S.projects.find((p) => p.id === id);
  const WEB_OK = (prov) => prov === 'claude' || prov === 'codex';
  const profile = (id) => S.profiles.find((p) => p.id === id);
  function orderedProfiles() { const o = (S.hubSettings.ui || {}).agentOrder || []; const at = (id) => { const i = o.indexOf(id); return i < 0 ? 999 : i; }; return [...S.profiles].sort((a, b) => at(a.id) - at(b.id)); }
  const colorOf = (p) => (p ? COLORS[p.chrome_color] || p.color || '#888' : '#888');
  function nameOf(p) {
    if (!p) return '';
    if (p.nickname) return p.nickname;
    const base = PROV[p.provider] || p.label;
    const many = S.profiles.filter((x) => x.provider === p.provider).length > 1;
    const n = (p.id.match(/-(\d+)$/) || [])[1];
    return many && n ? `${base} ${n}` : base;
  }
  // Agents outside AgentDock (the Claude desktop app, Codex in a terminal...) show a readable name, not their id.
  const outsideName = (id) => { const m = String(id || '').match(/^(claude|codex|antigravity|gemini|grok)(?:-(desktop|d+))?$/i); if (!m) return id; const n = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', gemini: 'Gemini', grok: 'Grok' }[m[1].toLowerCase()]; return m[2] === 'desktop' ? n + ' (desktop app)' : m[2] ? n + ' ' + m[2] : n; };
  const nameFor = (id) => (id === 'me' ? 'You' : profile(id) ? nameOf(profile(id)) : outsideName(id));
  const ready = (p) => p && p.can_chat && !p.tokenExpired;
  const modelsFor = (prov) => (S.models[prov]?.models || []).filter((m) => m.id);
  function effortsFor(prov, model) {
    const all = (S.models[prov]?.efforts || []).filter((e) => e.id);
    const m = (S.models[prov]?.models || []).find((x) => x.id === model);
    return m?.efforts?.length ? all.filter((e) => m.efforts.includes(e.id)) : all;
  }
  const modelLabel = (prov, id) => modelsFor(prov).find((m) => m.id === id)?.label || '';
  const effortLabel = (prov, id) => (S.models[prov]?.efforts || []).find((e) => e.id === id)?.label || '';
  function fitEffort(prov, model, want) {
    const list = effortsFor(prov, model);
    if (!list.length) return '';
    if (list.some((e) => e.id === want)) return want;
    const m = (S.models[prov]?.models || []).find((x) => x.id === model);
    if (m?.effort && list.some((e) => e.id === m.effort)) return m.effort;
    return list.find((e) => e.id === 'medium')?.id || list[0].id;
  }

  const LIMIT_RE = /usage limit|rate limit|hit your limit|limit reached|quota/i;
  const resetAt = (t) => (String(t || '').match(/(?:try again|resets?)\s+(?:at|in)\s+([^.,)]+)/i) || [])[1]?.trim() || '';
  function stateOf(p) {
    if (p.auth_flow?.status === 'waiting') return { cls: 'warn', text: 'Signing in' };
    if (p.provider === 'gemini') { if (!p.app_open) return { cls: 'warn', text: 'App closed' }; }
    else if (p.extra && !p.signedIn) return { cls: 'off', text: p.extra_note || 'Set up' };
    else if (!p.signedIn) return { cls: 'off', text: 'Not signed in' };
    else if (p.tokenExpired) return { cls: 'err', text: 'Signed out' };
    if (S.chromeUsers.includes(p.id)) return { cls: 'chrome', text: 'Using Chrome' };
    const run = S.sessions.find((x) => x.account === p.id && x.busy);
    if (run) return { cls: 'busy', text: run.steps?.length ? 'Working' : 'Thinking' };
    const gs = groupState(p.id);
    if (gs) return { cls: 'busy', text: gs.state === 'working' ? 'Working' : 'Thinking' };
    const u = p.usage;
    if (u?.weekly?.percent >= 100) return { cls: 'warn', text: 'Weekly limit' };
    if (u?.five_hour?.percent >= 100) return { cls: 'warn', text: '5-hour limit' };
    const last = S.sessions.find((x) => x.account === p.id);
    if (last && !last.busy && LIMIT_RE.test(last.last || '') && Date.now() - new Date(last.updated) < 6 * 3600e3) return { cls: 'warn', text: 'At limit' };
    if (u?.five_hour?.percent != null) return { cls: '', text: `${u.five_hour.percent}% used` };
    return { cls: '', text: 'Ready' };
  }
  function friendlyError(t) {
    t = String(t || '');
    if (/authenticat|sign in again|not logged in|log ?in/i.test(t)) return { text: 'This agent is signed out. Sign in again, then resend.', signin: true };
    if (/Antigravity/i.test(t)) return { text: 'Antigravity is closed. Open it, then resend.' };
    if (/ENOENT/.test(t)) return { text: 'This agent’s app is not installed on this PC.' };
    if (LIMIT_RE.test(t)) { const at = resetAt(t); return { text: `This agent hit its usage limit${at ? ` until ${at}` : ''}. Switch to another agent below and carry on.` }; }
    return { text: t.length > 300 ? t.slice(0, 300) + '…' : t };
  }

  /* ---------- languages: swaps the app's own words, never chat text ---------- */
  S.lang = store.get('lang', 'en');
  const SKIP_TR = '.msg, .thread, textarea, input, pre, code, .term, #pt-terminal, .rl, .agr-n, .ag-t, .tx-path, .ai, .ub, [data-notr]';
  function trNode(n, dict) {
    if (n.nodeType === 3) {
      const raw = n.nodeValue; const k = raw.trim();
      if (!k || k.length > 90) return;
      if (n.__en == null || (n.__tr !== raw)) n.__en = raw;
      const en = n.__en.trim();
      const out = dict && dict[en];
      const want = out ? n.__en.replace(en, out) : n.__en;
      if (raw !== want) { n.nodeValue = want; }
      n.__tr = want;
      return;
    }
    if (n.nodeType !== 1) return;
    const field = n.tagName === 'INPUT' || n.tagName === 'TEXTAREA';
    if (!field && n.closest?.(SKIP_TR)) return;
    if (field && n.closest?.('.msg, .thread, #pt-terminal, [data-notr]')) return;
    for (const a of ['placeholder', 'title', 'aria-label']) {
      const v = n.getAttribute?.(a); if (!v) continue;
      const key = '__en_' + a;
      if (n[key] == null || n['__tr_' + a] !== v) n[key] = v;
      const want = (dict && dict[n[key]]) || n[key];
      if (v !== want) n.setAttribute(a, want);
      n['__tr_' + a] = want;
    }
    if (!field) for (const c of n.childNodes) trNode(c, dict);
  }
  const trDict = () => (S.lang && S.lang !== 'en' ? window.AD_I18N?.dict?.[S.lang] || null : null);
  function trAll(root = document.body) { const d = trDict(); if (!d && !trAll.__was) return; trAll.__was = Boolean(d); trNode(root, d); }
  function setLang(k) { S.lang = k; store.set('lang', k); document.documentElement.lang = k; trAll.__was = true; trAll(); }
  new MutationObserver((list) => {
    const d = trDict(); if (!d) return;
    for (const m of list) {
      if (m.type === 'characterData') { const p = m.target.parentElement; if (p && !p.closest(SKIP_TR)) trNode(m.target, d); continue; }
      for (const n of m.addedNodes) { const p = n.nodeType === 3 ? n.parentElement : n; if (p && (n.nodeType === 1 || !p.closest?.(SKIP_TR))) trNode(n, d); }
      if (m.type === 'attributes') trNode(m.target, d);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label'] });

  /* ---------- small builders ---------- */
  const I = {
    send: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></svg>',
    right: '<svg viewBox="0 0 24 24"><path d="m10 7 5 5-5 5"/></svg>',
    tick: '<svg class="tick" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    gauge: '<svg viewBox="0 0 24 24"><path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="m12 13 3.5-4"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
    lang: '<svg viewBox="0 0 24 24"><path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/></svg>',
    user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/></svg>',
    plug: '<svg viewBox="0 0 24 24"><path d="M9 3.5v4M15 3.5v4"/><path d="M6.5 7.5h11v4a5.5 5.5 0 0 1-11 0z"/><path d="M12 17v3.5"/></svg>',
    archive: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-10M10 12.5h4"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/></svg>',
    folder: '<svg viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>',
    hammer: '<svg viewBox="0 0 24 24"><path d="M14.5 6.5 18 10l-8.5 8.5a2.5 2.5 0 0 1-3.5-3.5z"/><path d="m13 5 3-1.5 4.5 4.5L19 11"/></svg>',
    archive: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9M10 12.5h4"/></svg>',
    unarchive: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9M12 17v-5M9.5 14.5 12 12l2.5 2.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/></svg>',
    file: '<svg viewBox="0 0 24 24"><path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/></svg>',
    globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z"/></svg>',
    clip: '<svg viewBox="0 0 24 24"><path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/></svg>',
    box: '<svg viewBox="0 0 24 24"><path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    expand: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5"/></svg>',
    ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
    bolt: '<svg viewBox="0 0 24 24"><path d="M13 3.5 5.5 13.5H12l-1 7 7.5-10H12z"/></svg>',
    left: '<svg viewBox="0 0 24 24"><path d="m14 7-5 5 5 5"/></svg>',
    users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M15.5 5.2a3.2 3.2 0 0 1 0 5.6M18 14.4c1.6.7 2.7 2.2 3 4.6"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
    vmore: '<svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="18" r="1.3"/></svg>',
    more: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M9.5 3.5h5l-.8 5.2 3.3 3.3v1.5H7v-1.5l3.3-3.3z"/><path d="M12 13.5v7"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.1"/></svg>',
    term: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4"/></svg>',
    code: '<svg viewBox="0 0 24 24"><path d="m8 8-4 4 4 4M16 8l4 4-4 4"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-3a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/></svg>',
    retry: '<svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/></svg>',
    branch: '<svg viewBox="0 0 24 24"><circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="8.5" r="2"/><path d="M6.5 7.5v9M17.5 10.5c0 4-5 3-9.5 6.5"/></svg>',
    check2: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.3 2.4 2.4 4.8-5"/></svg>',
    brain: '<svg viewBox="0 0 24 24"><path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.3A3 3 0 0 0 7 17.5a2.5 2.5 0 0 0 5 .5V6.5a2 2 0 0 0-3-2z"/><path d="M15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.3 3 3 0 0 1-2.5 4.7 2.5 2.5 0 0 1-5 .5"/></svg>',
    flag: '<svg viewBox="0 0 24 24"><path d="M5.5 20.5v-16M5.5 4.5h11l-2 4 2 4h-11"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10-6.5z"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><rect x="7" y="3.5" width="10" height="17" rx="2.2"/><path d="M11 17.5h2"/></svg>',
    tablet: '<svg viewBox="0 0 24 24"><rect x="5" y="3.5" width="14" height="17" rx="2.2"/><path d="M11 17.5h2"/></svg>',
    laptop: '<svg viewBox="0 0 24 24"><rect x="4.5" y="5.5" width="15" height="10" rx="1.5"/><path d="M2.5 18.5h19"/></svg>',
    fill: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    reload: '<svg viewBox="0 0 24 24"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9"/><path d="M19.5 4.5V9H15"/></svg>',
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/></svg>',
    grip: '<svg viewBox="0 0 24 24"><circle cx="9" cy="6.5" r="1.1"/><circle cx="15" cy="6.5" r="1.1"/><circle cx="9" cy="12" r="1.1"/><circle cx="15" cy="12" r="1.1"/><circle cx="9" cy="17.5" r="1.1"/><circle cx="15" cy="17.5" r="1.1"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="m7 14 5-5 5 5"/></svg>',
    download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 13v5.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V13"/></svg>',
  };
  function av(p, cls = '', busy = false) {
    if (!p) return `<span class="av ${cls}"><span class="letter">?</span></span>`;
    const pic = p.site ? `<img src="${esc(p.icon ? `https://cdn.simpleicons.org/${encodeURIComponent(p.icon)}/white` : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(p.site)}&sz=64`)}" alt="" onerror="this.onerror=null;this.src='https://www.google.com/s2/favicons?domain=${esc(p.site)}&sz=64'" />` : '';
    // Crop the padding out of the maker logos so they fill the circle (they looked tiny).
    const crop = (svg) => String(svg || '').replace('viewBox="-11.5 -11.5 123 123"', 'viewBox="-4 -4 108 108"').replace('viewBox="0 0 40 40"', 'viewBox="5 5 30 30"');
    const logo = (LOGOS[p.provider] ? crop(LOGOS[p.provider]) : '') || pic || `<span class="letter">${esc(nameOf(p)[0] || '?')}</span>`;
    const off = !ready(p) && !busy ? ' off' : '';
    return `<span class="av ${cls}${busy ? ' spin' : ''}${off}" style="--c:${colorOf(p)}">${logo}</span>`;
  }
  // Picture for any agent id, including ones running outside AgentDock (shows their maker's logo, not a ?).
  function avId(id, cls = '') {
    const p = profile(id);
    if (p) return av(p, cls);
    const prov = (String(id || '').match(/^(claude|codex|grok|gemini|antigravity)/i) || [])[1]?.toLowerCase();
    const key = prov === 'antigravity' ? 'gemini' : prov;
    return key && LOGOS[key] ? `<span class="av ${cls}">${String(LOGOS[key]).replace('viewBox="-11.5 -11.5 123 123"', 'viewBox="-4 -4 108 108"').replace('viewBox="0 0 40 40"', 'viewBox="5 5 30 30"')}</span>` : av(null, cls);
  }
  const groupState = (id) => { for (const g of S.groups) { const st = g.run?.running && g.run.status?.[id]; if (st && (st.state === 'thinking' || st.state === 'working')) return st; } return null; };
  const busyOf = (id) => S.sessions.some((x) => x.account === id && x.busy) || Boolean(groupState(id)) || S.chromeUsers.includes(id);
  // Update a part of the page in place: keep the nodes that did not change, so nothing flickers,
  // pictures do not reload and animations do not replay. A fresh page (no __h yet) is drawn whole.
  const KEY_ATTRS = ['id', 'data-key', 'data-open', 'data-tile', 'data-plug', 'data-open-group', 'data-pj-edit', 'data-agent', 'data-sess'];
  function keyOf(n) {
    if (n.nodeType !== 1) return '';
    for (const k of KEY_ATTRS) { const v = n.getAttribute(k); if (v) return k + '=' + v; }
    return '';
  }
  function sameNode(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
    if (a.nodeType !== 1) return true;
    const ka = keyOf(a), kb = keyOf(b);
    return !ka || !kb || ka === kb;
  }
  function morphNode(a, b) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of b.attributes) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    const tag = a.nodeName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (document.activeElement !== a && a.value !== b.value) a.value = b.value;
      if (a.checked !== b.checked) a.checked = b.checked;
      if (tag !== 'SELECT') return;
    }
    // A node filled by its own put() call (or marked data-keep) keeps its children.
    if (a.__h != null || a.hasAttribute('data-keep')) return;
    morphKids(a, b);
  }
  function morphKids(a, b) {
    let ai = a.firstChild, bi = b.firstChild;
    while (bi) {
      const next = bi.nextSibling;
      if (ai && sameNode(ai, bi)) { morphNode(ai, bi); ai = ai.nextSibling; }
      else {
        const k = keyOf(bi);
        let m = null;
        if (k) for (let x = ai; x; x = x.nextSibling) if (keyOf(x) === k) { m = x; break; }
        if (m) { a.insertBefore(m, ai); morphNode(m, bi); }
        else a.insertBefore(bi, ai);
      }
      bi = next;
    }
    while (ai) { const n = ai.nextSibling; a.removeChild(ai); ai = n; }
  }
  function put(el, html) {
    if (!el || el.__h === html) return false;
    if (el.__h == null || !el.firstChild) el.innerHTML = html;
    else { const tmp = document.createElement(el.nodeName === 'svg' ? 'div' : el.nodeName); tmp.innerHTML = html; morphKids(el, tmp); }
    el.__h = html;
    for (const b of el.querySelectorAll('button[title]:not([aria-label])')) b.setAttribute('aria-label', b.title);
    return true;
  }
  function ago(iso) {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }
  function dur(ms) {
    const s = Math.max(1, Math.round(ms / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
  }
  // Markdown is drawn again on every refresh; keep the last few hundred results so long chats don't stutter.
  const mdCache = new Map();
  function md(raw) {
    const k = String(raw ?? '');
    const hit = mdCache.get(k);
    if (hit !== undefined) return hit;
    const out = mdRaw(k);
    if (mdCache.size > 400) mdCache.delete(mdCache.keys().next().value);
    mdCache.set(k, out);
    return out;
  }
  function mdRaw(raw) {
    const blocks = [];
    const text = String(raw || '').replace(/```([\w+-]*)\r?\n([\s\S]*?)```/g, (_, lang, code) => { blocks.push({ lang: lang || 'code', code: code.replace(/\n$/, '') }); return `\u0000${blocks.length - 1}\u0000`; });
    const inline = (s) => esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="#" data-url="$2">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="#" data-url="$2">$2</a>');
    let html = '', list = '';
    const close = () => { if (list) { html += `</${list}>`; list = ''; } };
    for (const line of text.split(/\r?\n/)) {
      const b = line.match(/^\u0000(\d+)\u0000$/);
      if (b) { close(); const c = blocks[+b[1]]; html += `<div class="code-block"><div class="code-head"><span>${esc(c.lang)}</span><button data-copy="${esc(c.code)}" type="button">Copy</button></div><pre><code>${esc(c.code)}</code></pre></div>`; continue; }
      let m;
      if ((m = line.match(/^(#{1,3})\s+(.*)/))) { close(); html += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; continue; }
      if ((m = line.match(/^>\s?(.*)/))) { close(); html += `<blockquote>${inline(m[1])}</blockquote>`; continue; }
      if ((m = line.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { close(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; continue; }
      if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; continue; }
      close();
      if (line.trim()) html += `<p>${inline(line)}</p>`;
    }
    close();
    return html;
  }
  function ask(title, text, okLabel = 'Delete') {
    return new Promise((done) => {
      const m = $('modal');
      m.innerHTML = `<div class="dialog"><h3>${esc(title)}</h3><p>${esc(text)}</p><div class="btns"><button class="btn ghost" data-ask="no" type="button">Cancel</button><button class="btn red" data-ask="yes" type="button">${esc(okLabel)}</button></div></div>`;
      openModal();
      m.onclick = (e) => {
        const b = e.target.closest('[data-ask]');
        if (!b && e.target !== m) return;
        closeModal();
        done(b?.dataset.ask === 'yes');
      };
    });
  }
  function zoom(src) {
    const m = $('modal');
    m.innerHTML = `<img class="zoomed" src="${esc(src)}" alt="" />`; m.__h = null;
    openModal();
    m.onclick = () => closeModal();
  }
  // Dialogs fade and lift in, and fade out before they're removed.
  let modalTimer = 0;
  function openModal() {
    const m = $('modal');
    clearTimeout(modalTimer);
    m.classList.remove('hidden', 'closing');
  }
  function closeModal() {
    const m = $('modal');
    if (m.classList.contains('hidden')) return;
    m.classList.add('closing');
    clearTimeout(modalTimer);
    modalTimer = setTimeout(() => { m.classList.add('hidden'); m.classList.remove('closing'); m.innerHTML = ''; m.__h = null; m.onclick = null; }, 170);
  }
  // Skeleton placeholders while a page loads.
  const skelHead = () => `<div class="sk-head"><span class="sk sk-t"></span><span class="sk sk-s"></span></div>`;
  const skelRows = (n) => `<div class="sk-list">${Array.from({ length: n }, (_, i) => `<div class="sk-row" style="--d:${i * 60}ms"><span class="sk sk-av"></span><span class="sk-lines"><span class="sk" style="width:${30 + ((i * 37) % 30)}%"></span><span class="sk" style="width:${50 + ((i * 53) % 35)}%"></span></span><span class="sk sk-btn"></span></div>`).join('')}</div>`;
  const skelThread = () => `<div class="sk-thread">${[62, 0, 80, 46, 0, 70].map((w, i) => w ? `<div class="sk-msg" style="--d:${i * 70}ms"><span class="sk sk-av sm"></span><span class="sk-lines"><span class="sk" style="width:${w}%"></span><span class="sk" style="width:${w - 18}%"></span><span class="sk" style="width:${w - 30}%"></span></span></div>` : `<div class="sk-umsg" style="--d:${i * 70}ms"><span class="sk"></span></div>`).join('')}</div>`;
  function toast(text, bad = false) {
    const el = document.createElement('div');
    el.className = 'toast' + (bad ? ' bad' : '');
    el.textContent = text;
    $('toasts').appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, 3800);
  }

  /* ---------- sidebar ---------- */
  // Synced look-and-feel settings (pins, folders, agent order, theme) live in the hub so every PC sees them.
  const UI = () => (S.hubSettings.ui ||= {});
  async function saveUi(patch) {
    Object.assign(UI(), patch);
    try { const r = await api('/api/settings', { ui: UI() }); S.hubSettings = r.settings || S.hubSettings; } catch (er) { toast(er.message, true); }
  }
  const isPinned = (id) => (UI().pins || []).includes(id);
  const folderOf = (id) => (UI().inFolder || {})[id] || '';
  // Gmail-style picking: click a chat's picture to tick it; bulk Archive / Delete appear at the top.
  if (!S.sel) S.sel = new Set();
  const selPic = (id, pic) => `<span class="selbox${S.sel.has(id) ? ' on' : ''}" data-sel="${esc(id)}" title="Select">${S.sel.has(id) ? `<span class="selck">${I.tick}</span>` : pic}</span>`;
  function chatRow(x) {
    const p = profile(x.account);
    const pj = projectById(x.project);
    const sub = x.busy ? `<span class="rb">${x.steps?.length ? 'Working' : 'Thinking'}…</span>` : `<span class="rd">${esc(ago(x.updated))}</span>`;
    const depth = kidDepth(x);
    return `<div class="row${depth ? ` kid d${Math.min(depth, 2)}` : ''}${S.view === 'chat' && S.curId === x.id ? ' on' : ''}${S.sel.has(x.id) ? ' picked' : ''}" data-open="${esc(x.id)}" draggable="true">${depth ? '<i class="kid-line" aria-hidden="true"></i>' : ''}
      ${selPic(x.id, av(p, 'sm', x.busy))}
      <span class="rt" title="${esc(nameFor(x.account) + (pj ? ' · ' + pj.name : '') + ' · ' + (x.busy ? 'working now' : ago(x.updated)))}"><span class="rl">${esc(x.title || 'New chat')}</span></span>${x.busy ? '<span class="r-busy"></span>' : ''}
      <span class="acts"><button data-rm="arch|${esc(x.id)}" title="${x.archived ? 'Move back from archive' : 'Archive'}" type="button">${x.archived ? I.unarchive : I.archive}</button><button data-rowmenu="c|${esc(x.id)}" title="More" type="button">${I.vmore}</button></span>
    </div>`;
  }
  // Archive or bring back a chat or group. Archiving the one that's open closes it (back to a new chat).
  async function archiveItem(kind, id, on) {
    if (!kind) return;
    try { await api(kind === 'c' ? '/api/session/archive' : '/api/groups/archive', { id, archived: on }); } catch (er) { return toast(er.message, true); }
    toast(on ? 'Archived.' : 'Moved back from archive.');
    await loadSessions(); await loadGroups();
    if (on && kind === 'c' && S.curId === id) { store.set('cur', null); if (S.view === 'chat') return go('chat', { curId: null }); S.curId = null; S.cur = null; }
    if (on && kind === 'g' && S.groupId === id) { store.set('groupId', null); if (S.view === 'group') return go('chat', { curId: null }); S.groupId = null; S.group = null; }
  }
  // Overlapping faces, one per agent, each stepping a little to the right (Teams-style).
  function facePile(ids, max = 4, cls = 'xs') {
    const shown = ids.slice(0, max);
    return `<span class="fpile">${shown.map((id) => av(profile(id), cls)).join('')}${ids.length > max ? `<span class="fp-more">+${ids.length - max}</span>` : ''}</span>`;
  }
  function groupRow(g) {
    const faces = facePile(g.agents.map((a) => a.id), 4);
    const live = g.run?.running && g.run.speaking;
    const sub = live ? `<span class="rb">${esc(nameFor(g.run.speaking))} is ${g.run.status?.[g.run.speaking]?.state === 'working' ? 'working' : 'thinking'}…</span>` : `<span class="rd">${esc(ago(g.updated))}</span>`;
    return `<div class="row grp${S.view === 'group' && S.groupId === g.id ? ' on' : ''}${S.sel.has(g.id) ? ' picked' : ''}" data-open-group="${esc(g.id)}" draggable="true">
      ${selPic(g.id, faces)}
      <span class="rt" title="Group · ${esc(live ? nameFor(g.run.speaking) + ' is talking' : ago(g.updated))}"><span class="rl">${esc(g.title || 'Group chat')}</span></span>${live ? '<span class="r-busy"></span>' : ''}
      <span class="acts"><button data-rm="arch|${esc(g.id)}" title="${g.archived ? 'Move back from archive' : 'Archive'}" type="button">${g.archived ? I.unarchive : I.archive}</button><button data-rowmenu="g|${esc(g.id)}" title="More" type="button">${I.vmore}</button></span>
    </div>`;
  }
  const itemRow = (it) => (it.g ? groupRow(it.g) : chatRow(it.x));
  // Sub-sessions sit right under the chat that started them, joined by a bendy line.
  function kidDepth(x) { let d = 0, y = x; while (y?.parent && d < 3) { y = S.sessions.find((z) => z.id === y.parent); if (!y) break; d++; } return d; }
  function nestKids(list) {
    const byId = new Map(list.map((it) => [it.id, it]));
    const out = [], seen = new Set();
    const add = (it) => { if (seen.has(it.id)) return; seen.add(it.id); out.push(it); for (const k of list) if (k.x?.parent === it.id) add(k); };
    for (const it of list) if (!it.x?.parent || !byId.has(it.x.parent)) add(it);
    for (const it of list) add(it);
    return out;
  }
  function sideItems() {
    const q = S.q.toLowerCase();
    const list = S.sessions.filter((x) => !x.coord && !x.pm && Boolean(x.archived) === S.showArchived && (!q || (x.title + ' ' + x.last + ' ' + nameFor(x.account) + ' ' + (projectById(x.project)?.name || '')).toLowerCase().includes(q)));
    const groups = S.groups.filter((g) => Boolean(g.archived) === S.showArchived).filter((g) => !q || (g.title + ' ' + g.last + ' ' + g.agents.map((a) => nameFor(a.id)).join(' ')).toLowerCase().includes(q));
    return nestKids([...list.map((x) => ({ x, id: x.id, busy: x.busy, when: x.updated })), ...groups.map((g) => ({ g, id: g.id, busy: g.run?.running, when: g.updated }))]
      .sort((a, b) => (b.busy ? 1 : 0) - (a.busy ? 1 : 0) || String(b.when).localeCompare(String(a.when))));
  }
  function renderSide() {
    const inMore = ['scripts', 'schedules', 'github', 'plugins'];
    const moreOpen = store.get('moreOpen', false) || inMore.includes(S.view);
    $('side-more').classList.toggle('open', moreOpen);
    $('side-more-btn').setAttribute('aria-expanded', moreOpen);
    $('side-more-btn').classList.toggle('has-on', inMore.includes(S.view));
    const tab = S.sideTab;
    $('side').dataset.tab = tab;
    document.querySelectorAll('[data-stab]').forEach((b) => { b.classList.toggle('on', b.dataset.stab === tab); b.setAttribute('aria-selected', b.dataset.stab === tab); });
    const items = sideItems();
    const anyBusy = S.sessions.some((x) => x.busy) || S.groups.some((g) => g.run?.running);
    $('chats-busy').classList.toggle('hidden', !anyBusy || tab === 'chats');

    // Chats tab: pinned, then folders, then everything else by date.
    let html = '';
    const q = S.q;
    const folders = UI().folders || [];
    const pinned = q || S.showArchived ? [] : items.filter((it) => isPinned(it.id));
    const inF = (it) => !q && !S.showArchived && folders.some((f) => f.id === folderOf(it.id));
    const rest = items.filter((it) => !pinned.includes(it) && !inF(it));
    if (pinned.length) html += `<div class="sec-h">Pinned</div>${pinned.map(itemRow).join('')}`;
    if (!q && !S.showArchived) for (const f of folders) {
      const inside = items.filter((it) => folderOf(it.id) === f.id && !pinned.includes(it));
      html += `<div class="fold-h${f.open === false ? ' shut' : ''}" data-fold-open="${esc(f.id)}" data-drop-folder="${esc(f.id)}">${I.down}<span class="grow">${esc(f.name)}</span><small>${inside.length || ''}</small><button data-rowmenu="f|${esc(f.id)}" title="Folder options" type="button">${I.more}</button></div>`;
      if (f.open !== false) html += `<div class="fold-b">${inside.map(itemRow).join('') || '<div class="fold-empty">Drag chats here</div>'}</div>`;
    }
    if ((pinned.length || folders.length) && rest.length) html += `<div class="sec-h" data-drop-folder="">Recent</div>`;
    html += rest.slice(0, S.sideLimit).map(itemRow).join('');
    if (rest.length > S.sideLimit) html += `<button class="more-line" data-more type="button">Show more (${rest.length - S.sideLimit})</button>`;
    if (!items.length) html = `<div class="list-empty">${q ? 'No chats match.' : S.showArchived ? 'Nothing archived.' : 'No chats yet. Start one with New chat.'}</div>`;
    const archCount = S.sessions.filter((x) => x.archived).length + S.groups.filter((g) => g.archived).length;
    html += `<div class="list-foot">${!S.showArchived ? `<button class="arch-line" data-new-folder type="button">${I.plus}New folder</button>` : ''}${archCount || S.showArchived ? `<button class="arch-line" data-toggle-arch type="button">${S.showArchived ? '← Back to chats' : `Archived (${archCount})`}</button>` : ''}</div>`;
    put($('chat-list'), html);
    for (const id of [...S.sel]) if (!S.sessions.some((x) => x.id === id) && !S.groups.some((g) => g.id === id)) S.sel.delete(id);
    const nSel = S.sel.size;
    $('bulk').classList.toggle('hidden', !nSel);
    $('chats-head').classList.toggle('hidden', Boolean(nSel));
    const bulkHtml = `<button class="bk-x" data-sel-clear type="button" title="Clear selection">${I.x}</button><b>${nSel} selected</b><span class="grow"></span><button class="bk-b" data-sel-all type="button" title="Select all shown">All</button><button class="bk-i" data-bulk="arch" type="button" title="${S.showArchived ? 'Move back from archive' : 'Archive'}">${I.archive}</button><button class="bk-i danger" data-bulk="del" type="button" title="Delete">${I.trash}</button>`;
    if (nSel) put($('bulk'), bulkHtml);

    // Menu tab: what is running right now, and the last few chats.
    const live = items.filter((it) => it.busy && !it.x?.archived);
    const recent = items.filter((it) => !it.busy && !it.x?.archived).slice(0, 5);
    const coX = S.sessions.find((y) => y.coord);
    $('coord-live')?.classList.toggle('hidden', !coX?.busy);
    $('open-coord')?.classList.toggle('on', S.view === 'chat' && Boolean(coX) && S.curId === coX.id);
    put($('side-live'), `${nSel ? `<div class="bulk in-menu">${bulkHtml}</div>` : ''}${live.length ? `<div class="sec-h">Working now</div>${live.map(itemRow).join('')}` : ''}${recent.length ? `<div class="sec-h">Recent<button class="link-btn" data-stab="chats" type="button">All chats</button></div>${recent.map(itemRow).join('')}` : ''}`);

    // One slim row per agent: face, name, a status dot and a word. Folds away.
    const ordered = orderedProfiles().filter((p) => ready(p) || busyOf(p.id));
    const agOpen = store.get('agOpen', true);
    const word = (st) => (/% used$/.test(st.text) ? st.text.replace(' used', '') : st.text);
    put($('rings'), ordered.length ? `<div class="agl${agOpen ? '' : ' shut'}"><button class="agl-h" data-ag-fold type="button"><span>Agents</span><em>${ordered.length}</em>${I.down}</button>
      ${agOpen ? `<div class="agl-b">${ordered.map((p) => {
        const st = stateOf(p);
        // How many chats this agent is busy in right now (single chats + group chats).
        const nRun = S.sessions.filter((x) => x.account === p.id && x.busy).length + (groupState(p.id) ? 1 : 0);
        const tone = st.cls === 'busy' || st.cls === 'chrome' ? 'run' : st.cls === 'warn' ? 'amber' : st.cls === 'err' || st.cls === 'off' ? 'red' : 'green';
        const label = tone === 'run' ? 'Working' : word(st);
        const more = tone === 'run' && nRun > 1 ? `<span class="agr-k">${nRun} chats</span>` : '';
        return `<button class="agr${S.view === 'agent' && S.agentId === p.id ? ' on' : ''}" data-agent="${esc(p.id)}" type="button" title="${esc(nameOf(p) + ' · ' + st.text + (nRun > 1 ? ` in ${nRun} chats` : ''))}" style="--c:${colorOf(p)}">${av(p, 'xs')}<span class="agr-n">${esc(nameOf(p))}</span>${more}<span class="ags ${tone}">${esc(label)}</span></button>`;
      }).join('')}</div>` : ''}</div>` : '');

    const nReady = S.profiles.filter((p) => ready(p)).length;
    const ka = S.account;
    const kaPic = ka?.signedIn && ka.user?.avatar ? `<img src="${esc(ka.user.avatar)}" alt="" referrerpolicy="no-referrer" />` : '<img src="/desktop/kapyari-mark.png?v=10" alt="" />';
    put($('acct'), `<button class="acct-main" id="acct-open" type="button"><span class="acct-pic">${kaPic}</span><span class="acct-txt"><b>${esc(ka?.signedIn ? ka.user?.name || 'Kapyari account' : 'Kapyari Labs')}${ka?.signedIn ? `<em class="ka-tier${ka.pro ? ' pro' : ''}">${ka.pro ? 'Pro' : 'Free'}</em>` : ''}</b><small>${S.hubDown ? 'Hub is not running' : ka && !ka.signedIn ? 'Sign in to sync' : `${nReady} agent${nReady === 1 ? '' : 's'} ready`}</small></span></button><button class="icon-btn" id="acct-settings" type="button" title="Settings">${I.gear}</button>`);
    const cOn = Boolean(S.chrome?.connected);
    $('chrome-btn').classList.toggle('on', cOn);
    $('chrome-btn').classList.toggle('busy', Boolean(S.chromeLinking));
    $('chrome-btn').title = S.chromeLinking ? 'Chrome: press Allow in Chrome' : cOn ? 'Chrome: connected (click for options)' : 'Chrome: click to connect';
    // Which agent is driving which browser right now, each with a View button for the live picture.
    put($('busing'), (S.chromeUsers || []).slice(0, 3).map((id) => `<span class="bu-pill" data-key="bu-${esc(id)}"><span class="bu-dot"></span><span class="bu-t"><b>${esc(nameFor(id))}</b> is using Chrome</span><button class="bu-v" data-bu-view="${esc(id)}" type="button">View</button></span>`).join(''));
    $('new-chat').classList.toggle('on', S.view === 'chat' && !S.curId);
    $('open-group').classList.toggle('on', S.view === 'groupNew' && !S.gEdit);
    $('open-projects').classList.toggle('on', S.view === 'projects');
    $('open-plugins').classList.toggle('on', S.view === 'plugins');
    $('open-agents').classList.toggle('on', S.view === 'agents' || S.view === 'agent' || S.view === 'add');
    $('open-scripts').classList.toggle('on', S.view === 'scripts');
    $('open-schedules').classList.toggle('on', S.view === 'schedules');
    $('open-github').classList.toggle('on', S.view === 'github');
    document.querySelector('[data-new-chat]')?.classList.toggle('on', S.view === 'chat' && !S.curId);
  }

  /* ---------- composer + model menu ---------- */
  function pick() {
    if (S.view === 'chat' && S.cur) return { account: S.cur.account, model: S.cur.model, effort: S.cur.effort, work: S.cur.work, cwd: S.cur.cwd, project: S.cur.project || '', mode: S.cur.mode || 'code' };
    return { mode: 'code', project: '', ...S.draft };
  }
  function pickChip() {
    const k = pick();
    const p = profile(k.account);
    if (!p) return `<button class="ctl-btn warn" data-menu="model" type="button"><span class="lbl">Pick an agent</span>${I.down}</button>`;
    const web = k.mode === 'chat' && p.provider === 'codex';
    const ml = web ? 'ChatGPT' : (k.mode === 'chat' && p.provider === 'claude' ? 'Chat · ' : '') + (modelLabel(p.provider, k.model) || (p.provider === 'gemini' ? '' : 'Pick a model'));
    const el = web ? '' : effortLabel(p.provider, k.effort);
    return `<button class="ctl-btn pickc" data-menu="model" type="button">${av(p, 'xs')}<span class="lbl"><b>${esc(nameOf(p))}</b>${ml ? `<i>${esc(ml)}</i>` : ''}${el ? `<i>${esc(el)}</i>` : ''}</span>${I.down}</button>`;
  }
  // Messages typed while the agent is still working wait here until the reply is done.
  function queueHtml(q) {
    return `<div class="qlist"><div class="qhead">${q.length} queued · sends when this reply is done</div>${q.map((m) => `<div class="qrow" data-key="q-${esc(m.id)}"><span class="qic"><svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></span><span class="qt">${esc(m.text || (m.pics ? 'Picture' : m.files ? 'Files' : ''))}</span><span class="qacts"><button data-q-edit="${esc(m.id)}" type="button" title="Edit">${I.edit}</button><button data-q-now="${esc(m.id)}" type="button" title="Send now (stops the current reply)">${I.send}</button><button data-q-del="${esc(m.id)}" type="button" title="Remove">${I.x}</button></span></div>`).join('')}</div>`;
  }
  function composer(opts = {}) {
    const k = pick();
    const busy = opts.busy;
    const work = k.work;
    const pj = projectById(k.project);
    return `<div class="composer-wrap">${opts.queue?.length ? queueHtml(opts.queue) : ''}<div class="composer" id="drop">
      ${attachStrip()}
      <textarea id="input" rows="1" placeholder="${esc(opts.placeholder || 'Message')}">${esc(S.typed[opts.key] || '')}</textarea>
      <div class="ctl">
        <button class="ctl-btn icon" data-attach type="button" title="Attach files, pictures or a folder">${I.plus}</button>
        <span class="grow"></span>
        ${busy ? `<button class="send stop" data-stop type="button" title="Stop">${I.stop}</button><button class="send" data-send type="button" title="${S.prefs.busyMode === 'now' ? 'Steer (stops this reply, agent carries on with your message)' : 'Queue (sends when this reply is done)'}">${I.send}</button>` : `<button class="send" data-send type="button" title="Send (Enter)">${I.send}</button>`}
      </div>
      <div class="drop-hint">Drop files to attach</div></div>
      ${opts.group ? '' : `<div class="under">
        ${pickChip()}
        <span class="grow"></span>
        <button class="ctl-btn${pj ? ' on' : ''}" data-menu="project" type="button" title="Project">${I.box}<span class="lbl">${esc(pj ? pj.name : 'No project')}</span>${I.down}</button>
        ${permChip(work)}
      </div>`}
      ${opts.fine ? `<div class="fine">${opts.fine}</div>` : ''}</div>`;
  }
  const permChip = (work, attr = 'data-menu="perm"') => `<button class="ctl-btn perm${work ? ' bypass' : ''}" ${attr} type="button" title="Permissions">${work ? I.bolt : I.lock}<span class="lbl">${work ? 'Bypass permissions' : 'Ask first'}</span>${I.down}</button>`;
  function permMenuHtml(work, attr = 'data-m-perm') {
    return `<div class="sm-h">Permissions</div>
      <button class="sm-o${!work ? ' on' : ''}" ${attr}="0" type="button"><span class="sm-t"><b>Ask first</b><small>Reads and browses on its own. Asks you before it changes files or runs commands.</small></span>${I.tick}</button>
      <button class="sm-o danger${work ? ' on' : ''}" ${attr}="1" type="button"><span class="sm-t"><b>Bypass permissions</b><small>Changes files, runs commands and uses Chrome without asking. Only use it in chats you trust.</small></span>${I.tick}</button>`;
  }
  function projectMenuHtml() {
    const k = pick();
    const sub = (p) => { const n = projFolders(p).length; return n ? n + ' folder' + (n > 1 ? 's' : '') : 'No folders yet'; };
    return `<div class="sm-h">Project</div>
      <button class="sm-o${!k.project ? ' on' : ''}" data-m-project="" type="button"><span class="sm-dot none"></span><span class="sm-t"><b>No project</b><small>Uses your folder access list</small></span>${I.tick}</button>
      ${S.projects.map((p) => `<button class="sm-o${k.project === p.id ? ' on' : ''}" data-m-project="${esc(p.id)}" type="button" title="${esc(projFolders(p).join(', '))}"><span class="sm-dot" style="--c:${projColor(p)}"></span><span class="sm-t"><b>${esc(p.name)}</b><small>${esc(sub(p))}</small></span>${I.tick}</button>`).join('')}
      <button class="sm-new" data-m-project="__new" type="button">${I.plus}<span>New project</span></button>`;
  }
  // Ideas under a new chat: from this person's own projects first, then plain ones that suit anyone.
  function suggestions() {
    const mine = [...S.projects].sort((x, y) => String(y.updated || '').localeCompare(String(x.updated || ''))).slice(0, 2).map((p) => `What's next in ${p.name}?`);
    return [...mine, 'Find and fix a bug in my code', 'Explain how this folder works', 'Plan my next update'].slice(0, 3);
  }
  const addPictures = (files) => addFiles(files);
  S.typed = {};

  function openMenu(anchor, html, wide = false, extra = '') {
    const m = $('menu');
    clearTimeout(menuT);
    m.className = 'menu' + (wide ? ' wide' : '') + (extra ? ' ' + extra : '');
    m.innerHTML = html;
    const r = anchor.getBoundingClientRect();
    m.style.left = '0px'; m.style.top = '0px';
    const w = m.offsetWidth, h = m.offsetHeight;
    let left = Math.min(r.left, window.innerWidth - w - 10);
    let top = anchor.below ? r.bottom : r.top - h - 8;
    if (anchor.below && top + h > window.innerHeight - 10) top = r.top - h - 8;
    if (top < 10) top = Math.min(r.bottom + 8, window.innerHeight - h - 10);
    m.style.left = Math.max(10, left) + 'px';
    m.style.top = Math.max(10, top) + 'px';
    m.__anchor = anchor;
    m.classList.remove('pop'); void m.offsetWidth; m.classList.add('pop');
    syncBrowser();
  }
  // Account menu: sits right above the account button, the same width as the sidebar.
  // Kapyari account: one sign-in (Google, Apple, Discord, Steam, X or email) so Pro and settings follow you to every PC and the phone app.
  function acctBlock() {
    const ka = S.account;
    if (!ka?.signedIn) return '';
    return `<div class="sep"></div><button class="am-i" data-url="${esc(ka.manage)}" type="button">${I.ext}<span>Manage account</span></button>
      <button class="am-i am-out" data-ka-out type="button">${I.x}<span>Sign out</span></button>`;
  }
  const KA_NAMES = { google: 'Google', apple: 'Apple', discord: 'Discord', steam: 'Steam', x: 'X', email: 'Email' };
  const KA_LOGO = { google: 'https://cdn.simpleicons.org/google/ffffff', apple: 'https://cdn.simpleicons.org/apple/ffffff', discord: 'https://cdn.simpleicons.org/discord/ffffff', steam: 'https://cdn.simpleicons.org/steam/ffffff', x: '/desktop/brand/x.svg' };
  function kaModal() {
    const ka = S.account || {};
    const m = $('modal');
    const btn = (p) => `<button class="ka-b${p.on ? '' : ' soon'}" ${p.on ? `data-ka-go="${p.id}"` : 'disabled'} type="button">${p.id === 'email' ? I.user : `<img src="${KA_LOGO[p.id]}" alt="" />`}<span>${p.id === 'email' ? 'Email and password' : 'Continue with ' + KA_NAMES[p.id]}</span>${p.on ? '' : '<em>Soon</em>'}</button>`;
    m.innerHTML = `<div class="ka-card" role="dialog" aria-label="Sign in to Kapyari">
      <button class="ka-x" data-ka-close type="button" title="Close">${I.x}</button>
      <img class="ka-logo" src="/desktop/kapyari-mark.png?v=10" alt="" />
      <h2>Sign in to Kapyari</h2>
      <p>Use one account on your PC and phone. Pro and your settings come with you.</p>
      ${ka.pending ? `<div class="ka-wait"><span class="ad-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span>Finish signing in with ${esc(KA_NAMES[ka.pending.provider] || '')} in your browser. This updates by itself.</span><button class="btn sm ghost" data-ka-cancel type="button">Cancel</button></div>`
        : `<div class="ka-list">${(ka.providers || []).map(btn).join('')}</div>${ka.error ? `<p class="ka-err">${esc(ka.error)}</p>` : ''}<p class="ka-fine">Sign-in opens in your browser. AgentDock never sees your password.</p>`}
    </div>`;
    m.__h = null;
    openModal();
    m.onclick = (e) => { if (e.target === m) closeModal(); };
  }
  // Signed out: the whole app is covered by the sign-in screen. Agents and chats belong to your account.
  function renderLock() {
    const ka = S.account;
    const on = Boolean(ka && !ka.signedIn);
    document.body.classList.toggle('locked', on);
    let el = $('lock');
    if (!on) { el?.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'lock'; el.className = 'lock'; document.body.appendChild(el); }
    const btn = (p) => `<button class="ka-b${p.on ? '' : ' soon'}" ${p.on ? `data-ka-go="${p.id}"` : 'disabled'} type="button">${p.id === 'email' ? I.user : `<img src="${KA_LOGO[p.id]}" alt="" />`}<span>${p.id === 'email' ? 'Email and password' : 'Continue with ' + KA_NAMES[p.id]}</span>${p.on ? '' : '<em>Soon</em>'}</button>`;
    put(el, `<div class="lock-in">
      <img class="lock-logo" src="/desktop/icon.png?v=35" alt="" />
      <h1>Sign in to AgentDock</h1>
      <p>Your agents and chats belong to your Kapyari account. Sign in to use them.</p>
      ${ka.pending ? `<div class="ka-wait"><span class="ad-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span>Finish signing in with ${esc(KA_NAMES[ka.pending.provider] || '')} in your browser. This updates by itself.</span><button class="btn sm ghost" data-ka-cancel type="button">Cancel</button></div>`
        : `<div class="ka-list">${(ka.providers || []).map(btn).join('')}</div>${ka.error ? `<p class="ka-err">${esc(ka.error)}</p>` : ''}`}
      <p class="lock-fine">Sign-in opens in your browser. AgentDock never sees your password.</p>
    </div>`);
  }
  let syncSig = '';
  setInterval(() => { if (!S.account?.pro) return; const ui = UI(); const sig = JSON.stringify([S.prefs, ui.pins, ui.folders, ui.inFolder]); if (syncSig && sig !== syncSig) pushSettings(true); syncSig = sig; }, 5 * 60_000);
  async function loadAccount(fresh) {
    try { const r = await api('/api/account' + (fresh ? '?fresh=1' : '')); const was = S.account; S.account = r.account; if (was && Boolean(was.signedIn) !== Boolean(r.account.signedIn)) { location.reload(); return; } if (!r.account.signedIn) renderLock(); if (was?.pending && r.account.signedIn) { closeModal(); toast('Signed in as ' + (r.account.user?.name || 'your Kapyari account') + '.'); if (r.account.pro) pullSettings(); } else if (was?.pending && !r.account.pending && $('modal').querySelector('.ka-card')) kaModal(); } catch {}
  }
  // Settings sync (Pro): your preferences, pins and folders. Chats stay on each PC.
  async function pullSettings() {
    try { const r = await api('/api/account/pull', {}); const d = r.settings?.data; if (d && typeof d === 'object') { if (d.prefs) { S.prefs = { ...S.prefs, ...d.prefs }; store.set('prefs', S.prefs); applyPrefs(); } if (d.ui) { await api('/api/settings', { ui: { ...UI(), ...d.ui } }).then((x) => { S.hubSettings = x.settings || S.hubSettings; }).catch(() => {}); } render(); } } catch {}
  }
  async function pushSettings(quiet) {
    try { const ui = UI(); const r = await api('/api/account/push', { settings: { prefs: S.prefs, ui: { pins: ui.pins || [], folders: ui.folders || [], inFolder: ui.inFolder || {} }, from: 'AgentDock ' + APP_VERSION } }); S.account = r.account; if (!quiet) toast('Settings synced.'); }
    catch (e) { if (!quiet) toast(e.message, true); }
  }
  async function saveCoord(part) {
    try { const r = await api('/api/settings', { coordinator: part }); S.hubSettings = r.settings || S.hubSettings; render(); } catch (e) { toast(e.message, true); }
  }
  document.addEventListener('change', (e) => { const el = e.target.closest?.('[data-coord-set]'); if (!el) return; const k = el.dataset.coordSet; const part = { [k]: el.value }; if (k === 'account') part.model = ''; if (k === 'memAccount') part.memModel = ''; saveCoord(part); });
  function openAcctMenu(langs = false) {
    const box = $('acct');
    const L = (window.AD_I18N?.langs || [['en', 'English']]);
    const curName = (L.find((l) => l[0] === S.lang) || L[0])[1];
    const html = langs
      ? `<button class="am-i am-back" data-acct-back type="button">${I.left}<span>Language</span></button><div class="sep"></div><div class="am-langs">${L.map(([k, n]) => `<button class="am-i${k === S.lang ? ' on' : ''}" data-lang="${k}" type="button"><img class="am-flag" src="https://flagcdn.com/w40/${({ en: 'gb', ja: 'jp', ko: 'kr', zh: 'cn', hi: 'in', uk: 'ua', cs: 'cz', sv: 'se', da: 'dk', el: 'gr', vi: 'vn', he: 'il', ar: 'sa', ms: 'my', fa: 'ir', bn: 'bd', ur: 'pk', sw: 'ke', fil: 'ph', 'pt-BR': 'br' })[k] || k}.png" alt="" loading="lazy" /><span>${esc(n)}</span>${k === S.lang ? I.tick : ''}</button>`).join('')}</div>`
      : `<button class="am-i" data-acct="usage" type="button">${I.gauge}<span>Allowances</span></button>
        <button class="am-i" data-acct="settings" type="button">${I.gear}<span>Settings</span><kbd>Ctrl ,</kbd></button>
        <button class="am-i" data-acct-langs type="button">${I.lang}<span>Language</span><em class="am-val">${esc(curName)}</em>${I.right}</button>
        <div class="sep"></div>
        <button class="am-i" data-acct="agents" type="button">${I.user}<span>Agents</span></button>
        <button class="am-i" data-acct="plugins" type="button">${I.plug}<span>Plugins</span></button>
        <button class="am-i" data-acct="tour" type="button">${I.info}<span>Show the tour</span></button>
        ${acctBlock()}`;
    const m = $('menu');
    m.classList.remove('hidden');
    openMenu(box, html, false, 'acct-menu');
    const r = box.getBoundingClientRect();
    m.style.width = r.width + 'px';
    m.style.left = r.left + 'px';
    m.style.top = Math.max(10, r.top - m.offsetHeight - 6) + 'px';
  }
  let menuT = 0;
  const closeMenu = () => {
    const m = $('menu');
    clearTimeout(menuT);
    if (m.classList.contains('hidden')) return;
    $('brs')?.setAttribute('aria-expanded', 'false');
    const end = () => { m.classList.add('hidden'); m.classList.remove('acct-menu', 'closing'); m.innerHTML = ''; syncBrowser(); };
    if (document.documentElement.classList.contains('less-motion')) return end();
    m.classList.remove('pop'); m.classList.add('closing');
    menuT = setTimeout(end, 120);
  };
  // Folds open and shut by sliding, not jumping. shut(): slide the body away, then redraw. open(): redraw, then slide the new body in.
  const quiet = () => document.documentElement.classList.contains('less-motion');
  function slideShut(body, then) {
    if (!body || quiet()) return then();
    const h = body.offsetHeight;
    const a = body.animate([{ height: h + 'px', opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 170, easing: 'cubic-bezier(.2,.8,.2,1)' });
    body.style.overflow = 'hidden';
    a.onfinish = () => { body.style.overflow = ''; then(); };
  }
  function slideOpen(body) {
    if (!body || quiet()) return;
    const h = body.offsetHeight;
    body.style.overflow = 'hidden';
    const a = body.animate([{ height: '0px', opacity: 0 }, { height: h + 'px', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    a.onfinish = () => { body.style.overflow = ''; };
  }
  // Toggle a fold kept in localStorage: body = the part that hides; draw = redraw; find = finds the new body after redraw.
  function foldToggle(key, def, body, draw, find) {
    const open = store.get(key, def);
    if (open) slideShut(body, () => { store.set(key, false); draw(); });
    else { store.set(key, true); draw(); slideOpen(find()); }
  }
  function modelMenuHtml() {
    const k = pick();
    const sel = S.menuAgent || k.account || S.profiles.find(ready)?.id;
    S.menuAgent = sel;
    const p = profile(sel);
    // Only agents that can answer right now; the rest live on the Agents page.
    const agentsHtml = `<div class="mh">Agent</div>` + orderedProfiles().filter((x) => ready(x) || x.id === sel).map((x) => {
      const st = stateOf(x);
      const bad = !ready(x);
      return `<button class="ma${x.id === sel ? ' on' : ''}${bad ? ' dis' : ''}" data-m-agent="${esc(x.id)}" type="button">${av(x, 'xs', st.cls === 'busy')}<span class="ma-n">${esc(nameOf(x))}</span>${bad ? `<span class="ma-s">${esc(st.text)}</span>` : st.cls === 'busy' ? '<span class="ma-s live">Busy</span>' : ''}</button>`;
    }).join('') + `<button class="ma ma-add" data-go-add type="button"><span class="ma-plus">${I.plus}</span><span class="ma-n">Add agent</span></button>`;
    let right = '';
    const chatMode = p && WEB_OK(p.provider) && p.id === k.account && k.mode === 'chat';
    const webMode = chatMode && p.provider === 'codex';
    if (p && WEB_OK(p.provider) && ready(p)) {
      const gpt = p.provider === 'codex';
      const names = gpt ? ['Codex', 'ChatGPT'] : ['Claude Code', 'Claude Chat'];
      const note = !chatMode
        ? 'Runs on this PC. Can edit files and run commands.'
        : gpt
          ? 'Runs chatgpt.com inside AgentDock, no Chrome needed. Uses your ChatGPT chat allowance, not Codex’s. Can make pictures.'
          : 'Runs on this PC, no browser. Just talks and won’t change files. Same allowance as Claude Code.';
      right += `<div class="mh">Mode</div><div class="mseg"><button class="${chatMode ? '' : 'on'}" data-m-mode="code" type="button">${names[0]}</button><button class="${chatMode ? 'on' : ''}" data-m-mode="chat" type="button">${names[1]}</button></div>
        <p class="mnote">${note}</p>`;
    }
    if (p && !webMode) {
      const cur = p.id === k.account ? k.model : '';
      right += `<div class="mh">Model</div>` + modelsFor(p.provider).map((m) =>
        `<button class="mm${m.id === cur ? ' on' : ''}" data-m-model="${esc(m.id)}" type="button"><span class="ml"><b>${esc(m.label)}</b>${m.note ? `<small>${esc(m.note)}</small>` : ''}</span>${I.tick}</button>`).join('');
      const effs = effortsFor(p.provider, p.id === k.account ? k.model : modelsFor(p.provider)[0]?.id);
      if (effs.length && p.id === k.account && k.model) right += `<div class="mh">Reasoning</div>${effortTrack(effs, k.effort, 'data-m-effort')}`;
      if (S.view === 'chat' && S.cur && p.id !== S.cur.account) right += `<p class="mnote">Picking a model hands this chat to ${esc(nameOf(p))}. It gets the conversation so far.</p>`;
      if (!ready(p)) right = `<div class="mh">${esc(nameOf(p))}</div><p class="mnote">${esc(stateOf(p).text)}. Open the agent to sign in.</p>`;
    }
    return `<div class="mcol ml-col">${agentsHtml}</div><div class="mcol">${right}</div>`;
  }
  // Reasoning as one level track: low on the left, highest on the right.
  function effortTrack(effs, cur, attr) {
    const i = Math.max(0, effs.findIndex((e) => e.id === cur));
    return `<div class="etrack" style="--n:${effs.length};--i:${i}"><span class="et-fill"></span>${effs.map((e, j) => `<button class="${e.id === cur ? 'on' : ''}${j <= i ? ' lit' : ''}" ${attr}="${esc(e.id)}" type="button"><i></i><span>${esc(e.label)}</span></button>`).join('')}</div>`;
  }
  async function applyPick(change) {
    const k = { ...pick(), ...change };
    const p = profile(k.account);
    if (p) {
      if (!modelsFor(p.provider).some((m) => m.id === k.model)) k.model = change.model || '';
      k.effort = fitEffort(p.provider, k.model, k.effort);
    }
    if (!p || !WEB_OK(p.provider)) k.mode = 'code';
    store.set('pick', { account: k.account, model: k.model, effort: k.effort, mode: k.mode });
    if (S.view === 'chat' && S.cur) {
      try {
        const out = await api('/api/session/model', { id: S.cur.id, account: k.account, model: k.model, effort: k.effort, mode: k.mode, project: k.project || '' });
        Object.assign(S.cur, out.session);
        await loadCur();
      } catch (e) { toast(e.message, true); }
    } else {
      S.draft = { ...S.draft, account: k.account, model: k.model, effort: k.effort, mode: k.mode, project: k.project || '' };
    }
    render();
  }

  /* ---------- chat view ---------- */
  const stepText = (s) => (typeof s === 'string' ? s : s?.text || '');
  function filesFrom(steps, into) {
    for (const s of steps || []) {
      const t = stepText(s);
      const m = t.match(/^(Editing|Writing|Creating|Deleting)\s+(.+)$/);
      if (!m) continue;
      const key = (typeof s === 'object' && s.file) || m[2];
      const cur = into.get(key) || { verb: m[1], name: m[2], add: 0, del: 0 };
      if (typeof s === 'object') { cur.add += s.add || 0; cur.del += s.del || 0; }
      if (m[1] === 'Writing' && cur.verb !== 'Editing') cur.verb = 'Writing';
      into.set(key, cur);
    }
  }
  const diffTag = (a, d) => `${a ? `<span class="plus">+${a}</span>` : ''}${d ? `<span class="minus">−${d}</span>` : ''}`;
  function stepLi(s, last = false) {
    const t = stepText(s);
    const stats = typeof s === 'object' ? diffTag(s.add, s.del) : '';
    return `<li${last ? ' class="now"' : ''}><span class="st">${esc(t)}</span>${stats}</li>`;
  }
  // Steps folded into a dropdown, like other agent apps. Open state survives redraws.
  function stepsBlock(key, steps, label, live = false) {
    if (!steps?.length) return '';
    const open = S.openSteps.has(key) || (!live && S.prefs.stepsOpen && !S.openSteps.has('!' + key));
    const map = new Map(); filesFrom(steps, map);
    let add = 0, del = 0; for (const f of map.values()) { add += f.add; del += f.del; }
    return `<details class="steps${live ? ' live-steps' : ''}" data-steps="${esc(key)}"${open ? ' open' : ''}><summary>${live ? '<span class="ad-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' : I.right}<span>${label}</span>${diffTag(add, del)}</summary><ol>${steps.map((s, i) => stepLi(s, live && i === steps.length - 1)).join('')}</ol></details>`;
  }
  function filesCard(steps) {
    const map = new Map(); filesFrom(steps, map);
    if (!map.size) return '';
    let add = 0, del = 0; for (const f of map.values()) { add += f.add; del += f.del; }
    return `<div class="fcard"><div class="fc-head"><span>${map.size} file${map.size > 1 ? 's' : ''} changed</span>${diffTag(add, del)}</div>${[...map].map(([path, f]) => `<div class="fc-row" title="${esc(path)}">${I.file}<span class="grow">${esc(f.name)}</span>${f.verb === 'Deleting' ? '<span class="minus">deleted</span>' : f.verb === 'Writing' && !f.del ? `<span class="newf">new</span>${diffTag(f.add, 0)}` : diffTag(f.add, f.del)}</div>`).join('')}</div>`;
  }
  // Long chats only draw the latest messages until you ask for more, so scrolling stays smooth.
  const WINDOW = 60;
  const fileChip = (f) => `<span class="fchip" title="${esc(f.path)}">${f.dir ? I.folder : I.file}<span>${esc(f.name)}</span></span>`;
  function msgActs(x, m, isLastA) {
    const b = (attr, icon, label) => `<button ${attr} type="button" title="${label}" aria-label="${label}">${icon}</button>`;
    if (m.role === 'user') return `<div class="macts">${b(`data-copy-msg="${m.__i}"`, I.copy, 'Copy')}${x.busy ? '' : b(`data-edit-msg="${m.__i}"`, I.edit, 'Edit and send again')}${b(`data-branch="${m.__i}"`, I.branch, 'New chat from here')}</div>`;
    return `<div class="macts">${b(`data-copy-msg="${m.__i}"`, I.copy, 'Copy')}${isLastA && !x.busy ? b('data-retry', I.retry, 'Try again') : ''}${b(`data-branch="${m.__i + 1}"`, I.branch, 'New chat from here')}${isLastA && !x.busy ? `<button class="mact-txt" data-review type="button">${I.check2}<span>Second opinion</span></button>` : ''}</div>`;
  }
  // Live checklist an agent keeps while it works (TodoWrite, Codex plan, or set_checklist).
  function planHtml(plan, live) {
    if (!plan?.length) return '';
    const done = plan.filter((t) => t.status === 'done').length;
    const mark = (t) => (t.status === 'done' ? `<span class="ck done">${I.tick}</span>` : t.status === 'doing' && live ? '<span class="ck doing"><i></i></span>' : '<span class="ck"></span>');
    const body = `<ol class="plan-l">${plan.map((t) => `<li class="${t.status}">${mark(t)}<span>${esc(t.text)}</span></li>`).join('')}</ol>`;
    if (live) return `<div class="plan live"><div class="plan-h"><b>Plan</b><span>${done} of ${plan.length} done</span></div>${body}</div>`;
    return `<details class="plan"><summary><span class="ck done">${I.tick}</span><b>Plan</b><span>${done} of ${plan.length} done</span>${I.down}</summary>${body}</details>`;
  }
  // Cards: an agent is waiting for the user's click (allow a tool, answer a question, give access).
  function cardHtml(c, away = false) {
    const p = profile(c.agent);
    const head = c.kind === 'approve' ? 'wants to' : c.kind === 'access' ? 'needs access' : 'asks';
    const title = c.kind === 'approve' ? c.title : c.question;
    return `<div class="acard-ask ${esc(c.kind)}" data-key="card${esc(c.id)}">
      <div class="aa-h">${av(p, 'xs')}<span><b>${esc(nameFor(c.agent))}</b> ${head}</span>${away && c.sid ? `<button class="aa-go" data-card-open="${esc(c.sid)}" type="button">${esc(c.chat || 'Open chat')} ›</button>` : ''}</div>
      <div class="aa-t">${esc(title)}</div>
      ${c.detail ? `<div class="aa-d">${c.kind === 'approve' ? `<code>${esc(c.detail)}</code>` : esc(c.detail)}</div>` : ''}${c.sub ? `<div class="aa-s">${esc(c.sub)}</div>` : ''}
      <div class="aa-b">${c.options.map((o, i) => `<button class="btn sm${i === 0 ? '' : ' ghost'}${/^(deny|no)$/i.test(o) ? ' quiet' : ''}" data-card="${esc(c.id)}" data-answer="${esc(o)}" type="button">${esc(o)}</button>`).join('')}</div>
    </div>`;
  }
  // What the agent is up to, in words: its latest thought heading, or the step it is on.
  S.liveMeta = S.liveMeta || {};
  function thoughtTitle(t) {
    t = String(t || '').trim();
    if (!t) return '';
    const heads = [...t.matchAll(/\*\*([^*\n]{3,90})\*\*/g)];
    if (heads.length) return heads.at(-1)[1].trim();
    const line = t.split(/\n+/).map((l) => l.trim()).filter(Boolean).at(-1) || '';
    const sent = (line.match(/[^.!?]+[.!?]?\s*$/) || [line])[0].trim();
    return sent.length > 110 ? sent.slice(0, 108) + '…' : sent;
  }
  function liveLine(x, steps, lastT) {
    const m = S.liveMeta[x.id] || (S.liveMeta[x.id] = { th: '', tAt: 0, n: 0, sAt: 0 });
    const th = thoughtTitle(x.thought);
    if (th && th !== m.th) { m.th = th; m.tAt = Date.now(); }
    if (steps.length !== m.n) { m.n = steps.length; m.sAt = Date.now(); }
    if (x.compacting) return { title: 'Compacting the chat', sub: '' };
    if (x.partial) return { title: 'Writing the reply', sub: '' };
    const thinkingNow = m.th && m.tAt >= m.sAt;
    if (thinkingNow) return { title: m.th, sub: lastT ? 'Last: ' + lastT : '' };
    if (lastT) return { title: lastT, sub: m.th ? m.th : '' };
    return { title: 'Thinking', sub: '' };
  }
  // Replies type themselves out (fast) instead of appearing all at once. Only replies that arrive while you watch.
  if (!S.typer) S.typer = { seen: new Map(), born: new Map(), start: Date.now() };
  function typeIn(html, key, skipWords = 0) {
    if (document.documentElement.classList.contains('less-motion')) return html;
    const born = S.typer.born.get(key);
    if (!born || Date.now() - born > 9000) return html;
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    const walk = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
    const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
    const total = nodes.reduce((n, t) => n + (t.nodeValue.match(/\S+/g) || []).length, 0);
    const step = Math.max(4, Math.min(22, 2600 / Math.max(1, total - skipWords)));
    let i = 0;
    for (const t of nodes) {
      if (!t.nodeValue.trim()) continue;
      const frag = document.createDocumentFragment();
      for (const part of t.nodeValue.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); continue; }
        const sp = document.createElement('span'); sp.className = 'tw'; sp.textContent = part;
        if (i >= skipWords) sp.style.animationDelay = Math.round((i - skipWords) * step) + 'ms'; else sp.className = 'tw done';
        frag.appendChild(sp); i++;
      }
      t.parentNode.replaceChild(frag, t);
    }
    return tpl.innerHTML;
  }
  function threadHtml(x) {
    let html = '', prevUser = null;
    const all = x.messages || [];
    all.forEach((m, idx) => { m.__i = idx; });
    const lastA = [...all].reverse().find((m) => m.role === 'assistant');
    // Mark replies that are new since this chat was first drawn, so they type in.
    const seenN = S.typer.seen.get(x.id);
    if (seenN == null) S.typer.seen.set(x.id, all.length);
    else if (all.length > seenN) { for (let k = seenN; k < all.length; k++) if (all[k].role === 'assistant') S.typer.born.set(x.id + ':' + k, Date.now()); S.typer.seen.set(x.id, all.length); }
    // After a compact, the old messages fold away (the summary carries on), like Claude Code does.
    let lastCompact = -1;
    for (let k = all.length - 1; k >= 0; k--) if (all[k].role === 'note' && (all[k].compact || /^Chat compacted/.test(all[k].text || ''))) { lastCompact = k; break; }
    const cut = S.showAll.has(x.id) ? 0 : Math.max(0, all.length - WINDOW, lastCompact > 0 ? lastCompact : 0);
    const from = cut;
    if (from > 0) html += `<button class="earlier" data-earlier type="button">${lastCompact > 0 && from === lastCompact ? `${from} message${from > 1 ? 's' : ''} from before the compact · Show` : `Show ${from} earlier message${from > 1 ? 's' : ''}`}</button>`;
    for (const m of all.slice(from)) {
      if (m.role === 'user') {
        prevUser = m;
        const upics = m.images?.length ? `<div class="pics upics">${m.images.map((i) => `<img src="/media/${esc(i.id)}" alt="" data-zoom="/media/${esc(i.id)}" loading="lazy" />`).join('')}</div>` : '';
        const ufiles = m.files?.length ? `<div class="ufiles">${m.files.map(fileChip).join('')}</div>` : '';
        if (S.editing?.chat === x.id && S.editing.index === m.__i) {
          html += `<div class="msg user editing" data-key="m${m.__i}"><div class="ub-edit"><textarea id="edit-box" rows="3">${esc(S.editing.text)}</textarea><div class="ue-acts"><span class="muted">Sends as a new chat from this point. The original stays.</span><button class="btn sm ghost" data-edit-cancel type="button">Cancel</button><button class="btn sm" data-edit-send type="button">Send</button></div></div></div>`;
          continue;
        }
        html += `<div class="msg user" data-key="m${m.__i}">${upics}${ufiles}${m.text ? `<div class="ub">${esc(m.text)}</div>` : ''}${msgActs(x, m)}</div>`;
        continue;
      }
      if (m.role === 'note') {
        const st = m.steps?.length ? stepsBlock(x.id + ':' + m.__i, m.steps, `${m.steps.length} step${m.steps.length > 1 ? 's' : ''} before it stopped`) : '';
        if (m.conductor) {
          const c = m.conductor;
          html += `<details class="cond${c.ok ? '' : ' changes'}" data-key="m${m.__i}"><summary>${I.flag}<span>${esc(m.text)}</span>${I.down}</summary><div class="cond-b"><h6>Plan</h6><div class="ai">${md(c.plan)}</div><h6>${esc(nameFor(c.agent))}</h6><div class="ai">${md(c.verdict)}</div></div></details>`;
          continue;
        }
        html += (m.summary ? `<details class="note-sum" data-key="m${m.__i}"><summary class="note">${esc(m.text)} · see summary</summary><div class="ai sumbox">${md(m.summary)}</div></details>` : `<div class="note${m.card ? ' card-note' : ''}" data-key="m${m.__i}">${esc(m.text)}</div>`) + (st ? `<div class="msg">${st}</div>` : '');
        continue;
      }
      const p = profile(m.account || x.account);
      const meta = [modelLabel(p?.provider, m.model), m.efficient ? 'Efficiency mode' : ''].filter(Boolean).join(' · ');
      // One-agent chat: no name/icon above replies; only show it when another agent answered (e.g. a second opinion).
      const who = !(m.review || (m.account && m.account !== x.account)) ? '' : `<div class="who">${av(p, 'sm')}<span class="wn" style="color:${colorOf(p)}">${esc(nameFor(m.account || x.account))}</span>${m.review ? '<span class="wtag rev">Second opinion</span>' : ''}${meta ? `<span class="wm">${esc(meta)}</span>` : ''}</div>`;
      if (m.role === 'error') {
        const f = friendlyError(m.text);
        const st = m.steps?.length ? stepsBlock(x.id + ':' + m.__i, m.steps, `${m.steps.length} step${m.steps.length > 1 ? 's' : ''} before it stopped`) : '';
        html += `<div class="msg" data-key="m${m.__i}">${who}${st}<div class="err-box">${esc(f.text)}${f.signin ? `<br><button class="btn sm ghost" data-agent="${esc(m.account || x.account)}" type="button">Open ${esc(nameFor(m.account || x.account))}</button>` : ''}</div>${!x.busy && m === all.at(-1) ? `<div class="macts">${`<button class="mact-txt" data-retry type="button">${I.retry}<span>Try again</span></button>`}</div>` : ''}</div>`;
        continue;
      }
      let steps = '';
      if (m.steps?.length) {
        const took = prevUser ? dur(new Date(m.time) - new Date(prevUser.time)) : '';
        steps = stepsBlock(x.id + ':' + m.__i, m.steps, `Worked${took ? ` for ${took}` : ''} · ${m.steps.length} step${m.steps.length > 1 ? 's' : ''}`);
      }
      const pics = m.images?.length ? `<div class="pics">${m.images.map((i) => `<img src="/media/${esc(i.id)}" alt="${esc(i.name)}" data-zoom="/media/${esc(i.id)}" loading="lazy" />`).join('')}</div>` : '';
      const mem = m.remembered?.length ? `<div class="memo">${I.brain}<span>Saved to team memory: ${m.remembered.map(esc).join(' · ')}</span></div>` : '';
      const tkey = x.id + ':' + m.__i;
      const body = S.typer.born.has(tkey) ? typeIn(md(m.text), tkey, S.typer.partialWords?.[x.id] || 0) : md(m.text);
      html += `<div class="msg" data-key="m${m.__i}">${who}${m.plan ? planHtml(m.plan, false) : ''}${steps}<div class="ai">${body}</div>${pics}${m.steps?.length ? filesCard(m.steps) : ''}${mem}${msgActs(x, m, m === lastA)}</div>`;
    }
    if (x.busy) {
      const p = profile(x.account);
      const steps = x.steps || [];
      const lastT = steps.length ? stepText(steps.at(-1)) : '';
      const now = liveLine(x, steps, lastT);
      const head = `<b class="shim">${esc(now.title)}</b><span class="t">${x.busySince ? dur(Date.now() - x.busySince) : ''}</span>${now.sub ? `<span class="cur">${esc(now.sub)}</span>` : ''}`;
      html += `<div class="msg live-msg" data-key="live">
        ${planHtml(x.plan, true)}
        ${steps.length ? stepsBlock('live:' + x.id, steps, head, true) : `<div class="live"><div class="now"><span class="ad-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${head}</div></div>`}
        ${(x.asks || []).map(cardHtml).join('')}
        ${x.partial ? `<div class="ai streaming">${md(x.partial)}<span class="caret"></span></div>` : ''}</div>`;
    }
    // Words already shown while streaming don't type in again.
    (S.typer.partialWords ||= {})[x.id] = x.busy && x.partial ? (String(x.partial).match(/\S+/g) || []).length : (x.busy ? 0 : S.typer.partialWords[x.id] || 0);
    return html;
  }

  /* ---------- attachments: pictures, any file, folders ---------- */
  function attachStrip() {
    if (!S.attach.length) return '';
    return `<div class="att">${S.attach.map((a, i) => {
      if (a.busy) return `<span class="att-i"><span class="spinner"></span><button data-unattach="${i}" type="button" title="Remove">${I.x}</button></span>`;
      if (a.id) return `<span class="att-i"><img src="/media/${esc(a.id)}" alt="" /><button data-unattach="${i}" type="button" title="Remove">${I.x}</button></span>`;
      return `<span class="att-f" title="${esc(a.path)}">${a.dir ? I.folder : I.file}<span class="af-n">${esc(a.name)}</span>${a.size ? `<small>${esc(fmtSize(a.size))}</small>` : ''}<button data-unattach="${i}" type="button" title="Remove">${I.x}</button></span>`;
    }).join('')}</div>`;
  }
  const fmtSize = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
  async function addFiles(files) {
    for (const f of [...files].slice(0, 12)) {
      if (f.size > 15e6) { toast(`${f.name || 'That file'} is over 15 MB.`, true); continue; }
      const slot = { busy: true };
      S.attach.push(slot); render();
      try {
        const data = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(f); });
        const out = await api('/api/upload', { data, name: f.name || 'screenshot.png' });
        if (out.image) Object.assign(slot, out.image, { busy: false });
        else Object.assign(slot, { path: out.file.path, name: out.file.name, size: out.file.size, busy: false });
      } catch (e) { S.attach = S.attach.filter((a) => a !== slot); toast(e.message, true); }
      render();
    }
  }
  async function attachFolder() {
    const f = await pickFolder(projFolders(projectById(pick().project))[0] || '');
    if (!f) return;
    S.attach.push({ path: f, name: f.split(/[\\/]/).filter(Boolean).pop() || f, dir: true });
    render();
  }

  /* ---------- message actions ---------- */
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); toast('Copied.'); }
    catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); toast('Copied.'); }
  }
  function reviewSheet() {
    const m = $('modal');
    const cur = S.cur?.account;
    const ready2 = orderedProfiles().filter((p) => ready(p) && p.provider !== 'gemini');
    if (!S.review) { const first = ready2.find((p) => p.id !== cur) || ready2[0]; S.review = { agent: first?.id || '', model: '', effort: '' }; }
    const r = S.review;
    const p = profile(r.agent);
    const models = p ? modelsFor(p.provider) : [];
    if (p && !models.some((x) => x.id === r.model)) r.model = models.find((x) => /opus|max|pro|5\.5|4\.7/i.test(x.id))?.id || models[1]?.id || models[0]?.id || '';
    const effs = p ? effortsFor(p.provider, r.model) : [];
    if (effs.length && !effs.some((e) => e.id === r.effort)) r.effort = effs.find((e) => e.id === 'high')?.id || effs.at(-1).id;
    put(m, `<div class="dialog rsheet" role="dialog" aria-label="Second opinion"><h3>Second opinion</h3><p class="muted">Another agent checks the work that was just done and points out problems. It doesn't change anything.</p>
      <div class="rs-agents">${ready2.map((q) => `<button class="rs-a${q.id === r.agent ? ' on' : ''}" data-rv-agent="${esc(q.id)}" type="button">${av(q, 'sm')}<span>${esc(nameOf(q))}</span>${q.id === cur ? '<small>this chat</small>' : ''}</button>`).join('')}</div>
      ${models.length ? `<div class="rs-h">Model</div><div class="mseg wrap">${models.filter((x) => x.id).map((x) => `<button class="${x.id === r.model ? 'on' : ''}" data-rv-model="${esc(x.id)}" type="button">${esc(x.label)}</button>`).join('')}</div>` : ''}
      ${effs.length ? `<div class="rs-h">Reasoning</div>${effortTrack(effs, r.effort, 'data-rv-effort')}` : ''}
      <div class="btns"><button class="btn ghost" data-rv-cancel type="button">Cancel</button><button class="btn" data-rv-go type="button"${r.agent ? '' : ' disabled'}>Check the work</button></div></div>`);
    openModal();
  }
  async function reviewClick(t) {
    let el;
    if (t('[data-review]')) { S.review = null; reviewSheet(); return true; }
    if ((el = t('[data-rv-agent]'))) { S.review.agent = el.dataset.rvAgent; S.review.model = ''; reviewSheet(); return true; }
    if ((el = t('[data-rv-model]'))) { S.review.model = el.dataset.rvModel; reviewSheet(); return true; }
    if ((el = t('[data-rv-effort]'))) { S.review.effort = el.dataset.rvEffort; reviewSheet(); return true; }
    if (t('[data-rv-cancel]')) { closeModal(); return true; }
    if (t('[data-rv-go]')) {
      const r = S.review; closeModal();
      try { const out = await api('/api/session/review', { id: S.cur.id, agent: r.agent, model: r.model, effort: r.effort }); S.cur = { ...S.cur, ...out.session }; render(); fast(); } catch (e) { toast(e.message, true); }
      return true;
    }
    if ((el = t('[data-copy-msg]'))) { const m = S.cur?.messages?.[Number(el.dataset.copyMsg)]; if (m) copyText(m.text || ''); return true; }
    if ((el = t('[data-card-open]'))) { go('chat', { curId: el.dataset.cardOpen }); return true; }
    if ((el = t('[data-card]'))) {
      const btns = el.closest('.acard-ask')?.querySelectorAll('button') || [];
      btns.forEach((b) => { b.disabled = true; });
      try { await api('/api/card/answer', { id: el.dataset.card, answer: el.dataset.answer }); toast(el.dataset.answer + '.'); } catch (e) { toast(e.message, true); }
      fast(); return true;
    }
    if (t('[data-retry]')) { try { const out = await api('/api/session/retry', { id: S.cur.id }); S.cur = { ...S.cur, ...out.session }; $('scroll') && ($('scroll').__stick = true); render(); fast(); } catch (e) { toast(e.message, true); } return true; }
    if ((el = t('[data-branch]'))) {
      try { const out = await api('/api/session/branch', { id: S.cur.id, upto: Number(el.dataset.branch) }); await loadSessions(); toast('New chat made from that point.'); go('chat', { curId: out.session.id }); } catch (e) { toast(e.message, true); }
      return true;
    }
    if ((el = t('[data-edit-msg]'))) { const i = Number(el.dataset.editMsg); S.editing = { chat: S.cur.id, index: i, text: S.cur.messages[i]?.text || '' }; $('thread').__h = null; render(); setTimeout(() => { const b = $('edit-box'); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 20); return true; }
    if (t('[data-edit-cancel]')) { S.editing = null; render(); return true; }
    if (t('[data-edit-send]')) {
      const text = $('edit-box')?.value.trim();
      if (!text) return true;
      try { const out = await api('/api/session/edit', { id: S.cur.id, index: S.editing.index, text }); S.editing = null; await loadSessions(); go('chat', { curId: out.session.id }); fast(); } catch (e) { toast(e.message, true); }
      return true;
    }
    if (t('[data-earlier]')) { S.showAll.add(S.cur?.id); const sc = $('scroll'); const h = sc?.scrollHeight || 0; render(); if (sc) sc.scrollTop += sc.scrollHeight - h; return true; }
    return false;
  }

  /* ---------- export a chat ---------- */
  function chatMarkdown(x) {
    const lines = [`# ${x.title || 'Chat'}`, '', `Exported from AgentDock, ${new Date().toLocaleString()}`, ''];
    for (const m of x.messages || []) {
      if (m.role === 'user') lines.push(`**You:**`, '', m.text || '', '');
      else if (m.role === 'assistant') lines.push(`**${nameFor(m.account || x.account)}:**`, '', m.text || '', '');
      else if (m.role === 'note') lines.push(`_${m.text}_`, '');
    }
    return lines.join('\n');
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function exportChat(kind) {
    const x = S.cur;
    if (!x) return;
    const safe = (x.title || 'chat').replace(/[^\w -]+/g, '').trim().slice(0, 50) || 'chat';
    if (kind === 'md') return download(safe + '.md', chatMarkdown(x), 'text/markdown');
    if (kind === 'pdf') { document.body.classList.add('printing'); setTimeout(() => { window.print(); document.body.classList.remove('printing'); }, 60); return; }
    const body = (x.messages || []).filter((m) => m.role === 'user' || m.role === 'assistant').map((m) => `<div class="m ${m.role}"><b>${esc(m.role === 'user' ? 'You' : nameFor(m.account || x.account))}</b><div>${m.role === 'user' ? esc(m.text) : md(m.text)}</div></div>`).join('');
    download(safe + '.html', `<!doctype html><meta charset="utf-8"><title>${esc(x.title)}</title><style>body{font:15px/1.6 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#18181b}h1{font-size:22px}.m{margin:22px 0}.m b{display:block;font-size:13px;color:#71717a;margin-bottom:4px}.user div{background:#f4f4f5;border-radius:14px;padding:10px 14px;white-space:pre-wrap}pre{background:#f4f4f5;padding:12px;border-radius:10px;overflow:auto}code{font-family:ui-monospace,Consolas,monospace;font-size:13px}</style><h1>${esc(x.title)}</h1>${body}`, 'text/html');
  }
  function renderChat() {
    const stage = $('stage');
    const x = S.cur;
    if (!S.curId) {
      if (stage.__mode !== 'hello') {
        stage.__mode = 'hello';
        stage.__h = null;
        const names = S.profiles.filter(ready).slice(0, 3).map(nameOf);
        stage.innerHTML = `<div class="hello bare"><h1>What are we working on?</h1><div id="comp"></div>
          <div class="suggest">${suggestions().map((s) => `<button data-suggest="${esc(s)}" type="button">${esc(s)}</button>`).join('')}</div></div>`;
        stage.__names = names;
      }
      put($('comp'), composer({ key: 'new', placeholder: 'Ask anything' }));
      fitInput();
      return;
    }
    if (S.curId && !x) { if (stage.__mode !== 'tload') { stage.__mode = 'tload'; stage.innerHTML = `<div class="scroll"><div class="col">${skelThread()}</div></div>`; } return; }
    if (stage.__mode !== 'thread:' + x.id) {
      stage.__mode = 'thread:' + x.id;
      stage.__h = null;
      stage.innerHTML = x.coord
        ? `<div class="coordp"><section class="co-tree" id="co-tree"></section><section class="co-chat"><div class="co-chat-h"><b>Coordinator</b><span class="grow"></span><button class="co-hb" data-co-clear type="button" title="Clear the messages on screen. The Coordinator keeps what it knows.">Clear</button><button class="co-hb" data-co-new type="button" title="Start a fresh Coordinator session">${I.plus}New session</button></div><div class="scroll" id="scroll"><div class="col" id="thread"></div></div><div id="comp"></div></section></div>`
        : `<div class="scroll" id="scroll"><div class="col" id="thread"></div></div><div id="comp"></div>`;
      $('scroll').__stick = true;
      if (x.coord) { S.coTree = S.coTree || { nodes: [], flows: [], seenFlows: new Set() }; loadCoordTree(); }
    }
    if (x.coord) renderCoordTree();
    const sc = $('scroll');
    const near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120;
    if (put($('thread'), threadHtml(x)) && (near || sc.__stick)) { sc.scrollTop = sc.scrollHeight; sc.__stick = false; }
    put($('comp'), composer({ key: x.id, busy: x.busy, queue: x.queue, placeholder: x.busy ? (S.prefs.busyMode === 'now' ? `${nameFor(x.account)} is working… type to steer it` : `${nameFor(x.account)} is working… type to queue the next message`) : 'Message', fine: x.coord ? `Coordinator: ${esc(nameFor(x.account))} can see, message, stop and start your other chats.` : x.mode === 'chat' && profile(x.account)?.provider === 'codex' ? `ChatGPT mode: ${esc(nameFor(x.account))} answers on chatgpt.com inside AgentDock.` : x.mode === 'chat' && profile(x.account)?.provider === 'claude' ? `Claude Chat: ${esc(nameFor(x.account))} just talks and won’t change files.` : x.work ? `${esc(nameFor(x.account))} can edit files, run commands and use Chrome${projFolders(projectById(x.project)).length ? ` in ${esc(projectById(x.project).name)}’s folders` : ' in your allowed folders'}.` : '' }));
    fitInput();
  }

  /* ---------- group chats ---------- */
  async function loadGroups() { try { S.groups = (await api('/api/groups')).groups || []; } catch {} }
  async function loadGroup() {
    if (!S.groupId) { S.group = null; return; }
    try { S.group = (await api('/api/group?id=' + encodeURIComponent(S.groupId))).group; }
    catch (e) { if (/not found/i.test(e.message)) { S.group = null; S.groupId = null; store.set('groupId', null); } }
  }
  const groupPeople = () => S.profiles.filter((p) => ready(p) && p.provider !== 'gemini' || (p.provider === 'gemini' && ready(p)));
  function agentDefaults(id, keep = {}) {
    const p = profile(id);
    const model = keep.model && modelsFor(p?.provider).some((m) => m.id === keep.model) ? keep.model : modelsFor(p?.provider)[0]?.id || '';
    return { id, model, effort: fitEffort(p?.provider, model, keep.effort || 'medium') };
  }
  function newSetup() {
    const last = store.get('gsetup', null);
    const ids = (last?.agents || []).map((a) => a.id).filter((id) => ready(profile(id)));
    const agents = (ids.length ? ids : groupPeople().slice(0, 2).map((p) => p.id)).map((id) => agentDefaults(id, (last?.agents || []).find((a) => a.id === id) || {}));
    return { agents, mode: last?.mode || 'turns', replies: last?.replies || 1, lead: agents.some((a) => a.id === last?.lead) ? last.lead : agents[0]?.id || '', work: Boolean(last?.work), project: '' };
  }
  const modeText = (g) => (g.mode === 'free' ? 'Free flow' : `Taking turns · ${g.replies} ${g.replies === 1 ? 'reply' : 'replies'} each`);
  const agentLine = (a) => { const p = profile(a.id); return [modelLabel(p?.provider, a.model), effortLabel(p?.provider, a.effort)].filter(Boolean).join(' · ') || 'Default model'; };

  // Browser-like tabs: one per open group chat, kept on every PC.
  function gtabIds(active) {
    let ids = (UI().gtabs || []).filter((id) => S.groups.some((g) => g.id === id));
    if (active && !ids.includes(active)) ids = [...ids, active];
    return ids;
  }
  function gtabsHtml(active) {
    const ids = gtabIds(active);
    if (active && JSON.stringify(ids) !== JSON.stringify(UI().gtabs || [])) setTimeout(() => saveUi({ gtabs: ids }), 0);
    const tab = (g) => {
      const live = g.run?.running || g.busy;
      return `<div class="gtab${g.id === active ? ' on' : ''}" data-open-group="${esc(g.id)}" role="tab" aria-selected="${g.id === active}" title="${esc(g.title || 'Group chat')}">${facePile(g.agents.map((a) => a.id), 4)}<span class="gt-t">${esc(g.title || 'Group chat')}</span>${live ? '<span class="tspin"></span>' : ''}<button class="gt-x" data-gtab-close="${esc(g.id)}" type="button" title="Close tab" aria-label="Close tab">${I.x}</button></div>`;
    };
    return `<div class="gtabs" role="tablist">${ids.map((id) => S.groups.find((g) => g.id === id)).filter(Boolean).map(tab).join('')}${active ? '' : '<div class="gtab on new"><span class="gt-t">New group chat</span></div>'}<button class="gtab-add" id="open-group-tab" type="button" title="New group chat (Ctrl G)" aria-label="New group chat">${I.plus}</button></div>`;
  }
  function renderGroupSetup() {
    const stage = $('stage');
    stage.__mode = 'groupNew';
    const g = S.gSetup || (S.gSetup = newSetup());
    const editing = Boolean(S.gEdit);
    const people = S.profiles.filter((p) => p.signedIn || p.extra || p.provider === 'gemini');
    const on = people.filter((p) => ready(p)), off = people.filter((p) => !ready(p));
    const full = g.agents.length >= 8;
    const row = (p) => {
      const a = g.agents.find((x) => x.id === p.id);
      const ok = ready(p);
      const d = a || agentDefaults(p.id, g.mem?.[p.id] || {});
      const models = modelsFor(p.provider), effs = effortsFor(p.provider, d.model);
      const mLabel = modelLabel(p.provider, d.model) || (models.length ? 'Model' : 'One model');
      const eLabel = effortLabel(p.provider, d.effort) || 'Default';
      const lead = g.work && a && g.lead === p.id;
      return `<div class="gn-row${a ? ' on' : ''}${ok ? '' : ' dis'}" style="--c:${colorOf(p)}">
        <button class="gn-who" data-gs-toggle="${esc(p.id)}" type="button" ${ok && (a || !full) ? '' : 'disabled'} aria-pressed="${a ? 'true' : 'false'}">${av(p, 'sm')}<span class="gn-n"><b>${esc(nameOf(p))}${lead ? '<em class="gn-lead">Lead</em>' : ''}</b><small>${ok ? esc([PROV[p.provider] || kindOf(p), p.email].filter(Boolean).join(' · ')) : esc(stateOf(p).text)}</small></span></button>
        ${ok ? `<button class="gn-dd" data-gmenu="setupm|${esc(p.id)}" type="button" ${models.length ? '' : 'disabled'} title="Model"><span>${esc(mLabel)}</span>${models.length ? I.down : ''}</button>
        <button class="gn-dd" data-gmenu="setupe|${esc(p.id)}" type="button" ${effs.length ? '' : 'disabled'} title="Reasoning"><span>${esc(effs.length ? eLabel : 'No reasoning')}</span>${effs.length ? I.down : ''}</button>
        <button class="gn-tg${a ? ' on' : ''}" data-gs-toggle="${esc(p.id)}" type="button" role="switch" aria-checked="${a ? 'true' : 'false'}" aria-label="${a ? 'Remove' : 'Add'} ${esc(nameOf(p))}" ${a || !full ? '' : 'disabled'}><i></i></button>` : `<button class="link-btn" data-agent="${esc(p.id)}" type="button">Fix</button>`}
      </div>`;
    };
    const seg = (attr, cur, opts) => `<div class="gn-seg" role="radiogroup" style="--n:${opts.length};--i:${Math.max(0, opts.findIndex((o) => o[0] === cur))}"><span class="gn-seg-ind" aria-hidden="true"></span>${opts.map(([v, label]) => `<button class="${v === cur ? 'on' : ''}" ${attr}="${v}" type="button" role="radio" aria-checked="${v === cur}">${label}</button>`).join('')}</div>`;
    const pj = projectById(g.project);
    const leadP = profile(g.lead);
    const n = g.agents.length;
    const howTxt = g.mode === 'free'
      ? 'Everyone thinks at the same time. Whoever has something useful speaks first, the others read it and rethink. Ends when nobody has more to add.'
      : `They answer one after another, in the order above${g.replies > 1 ? `, ${g.replies} rounds` : ''}. Simple and easy to follow.`;
    const workTxt = g.work
      ? `${leadP && g.agents.some((a) => a.id === g.lead) ? esc(nameOf(leadP)) : 'The lead'} can edit files, run commands and use Chrome. Everyone else gives advice only.`
      : 'Nobody edits files, runs commands or uses Chrome. They only talk it through.';
    put(stage, `${gtabsHtml(null)}<div class="page has-gtabs gn-page"><div class="gn">
      <header class="gn-head"><h1>${editing ? 'Group settings' : 'New group chat'}</h1><p>Pick the agents, set each one's model, then choose how they work together.</p></header>
      <div class="gn-grid">
        <section class="gn-agents">
          <div class="gn-sh"><h2>Who's in the group</h2><span>${n ? `${n} of up to 8` : 'Switch some on'}</span></div>
          <div class="gn-list">${on.map(row).join('') || '<p class="gn-empty">No agents are ready. Add or sign in to one on the Agents page.</p>'}</div>
          ${off.length ? `<details class="gn-off"><summary>${off.length} not ready</summary><div class="gn-list">${off.map(row).join('')}</div></details>` : ''}
        </section>
        <aside class="gn-side">
          <div class="gn-q"><h3>How should they talk?</h3>
            ${seg('data-gs-mode', g.mode, [['turns', 'Take turns'], ['free', 'Free flow']])}
            <p>${howTxt}</p>
            ${g.mode === 'turns' ? `<div class="gn-inline"><span>Rounds</span><span class="gs-rep">${[1, 2, 3, 5].map((k) => `<button class="${g.replies === k ? 'on' : ''}" data-gs-rep="${k}" type="button">${k}</button>`).join('')}</span></div>` : ''}
          </div>
          <div class="gn-q"><h3>Can they change things?</h3>
            ${seg('data-gs-work', g.work ? '1' : '0', [['0', 'Just talk'], ['1', 'One agent can']])}
            <p>${workTxt}</p>
            ${g.work ? `<div class="gn-inline"><span>Who</span><button class="gn-dd wide" data-gmenu="lead|" type="button" ${n ? '' : 'disabled'}>${leadP && n ? av(leadP, 'xs') : ''}<span>${n ? esc(nameOf(leadP) || 'Pick an agent') : 'Switch an agent on first'}</span>${I.down}</button></div>` : ''}
          </div>
          <div class="gn-q"><h3>Which project?</h3>
            <button class="gn-dd wide" data-gmenu="proj|" type="button">${pj ? `<span class="sm-dot" style="--c:${projColor(pj)}"></span>` : I.box}<span>${esc(pj ? pj.name : 'No project')}</span>${I.down}</button>
            <p>${pj ? 'They work in its folders and share its team memory.' : 'Optional. A project gives them its folders and team memory.'}</p>
          </div>
          <div class="gn-go">
            <div class="gn-sum">${n ? facePile(g.agents.map((a) => a.id), 6) : ''}<span>${n ? `${n} agent${n === 1 ? '' : 's'} · ${g.mode === 'free' ? 'free flow' : g.replies === 1 ? 'one round' : g.replies + ' rounds'} · ${g.work ? 'one can make changes' : 'just talk'}` : 'No agents picked yet'}</span></div>
            <button class="btn gn-start" data-gs-start type="button" ${n ? '' : 'disabled'}>${editing ? 'Save changes' : 'Start group chat'}</button>
            <button class="link-btn gn-cancel" data-gs-cancel type="button">Cancel</button>
          </div>
        </aside>
      </div>
    </div></div>`);
  }

  const TILE_ST = { waiting: 'Waiting', thinking: 'Thinking', working: 'Working', rethinking: 'Rethinking', spoke: 'Spoke', passed: 'Nothing to add', done: 'Done', error: "Couldn't reply" };
  function tileStatus(g, a) {
    const st = g.run?.status?.[a.id];
    if (!g.run?.running && (!st || st.state === 'waiting')) return { cls: 'idle', text: 'Ready', live: false };
    const live = st && (st.state === 'thinking' || st.state === 'working' || st.state === 'rethinking');
    const text = st?.state === 'working' && st.step ? st.step : TILE_ST[st?.state] || 'Waiting';
    return { cls: st?.state || 'waiting', text, live };
  }
  function renderGroup() {
    const stage = $('stage');
    const g = S.group;
    if (!g) {
      if (stage.__mode !== 'gload') { stage.__mode = 'gload'; stage.innerHTML = `<div class="page"><div class="col">${skelThread()}</div></div>`; }
      return;
    }
    if (stage.__mode !== 'group:' + g.id) {
      stage.__mode = 'group:' + g.id;
      stage.__h = null;
      stage.innerHTML = `<div class="call"><div class="gtabs-host" id="g-tabs"></div><div class="call-top strip"><div class="mtiles" id="g-tiles"></div><div class="call-bar" id="g-bar"></div></div><div class="scroll" id="scroll"><div class="col" id="thread"></div></div><div id="comp"></div></div>`;
      $('scroll').__stick = true;
    }
    put($('g-tabs'), gtabsHtml(g.id));
    // Chips: rebuilt (with their entrance) only when the line-up changes; otherwise updated in place.
    const box = $('g-tiles');
    const sig = g.agents.map((a) => a.id).join(',');
    if (box.__sig !== sig) {
      box.__sig = sig;
      box.style.setProperty('--n', g.agents.length);
      box.innerHTML = g.agents.map((a, i) => { const p = profile(a.id); return `<button class="mtile2" data-tile="${esc(a.id)}" style="--c:${colorOf(p)};--i:${i}" data-gmenu="call|${esc(a.id)}" type="button">
        <span class="mt-av">${av(p, 'sm')}<i class="mt-dot"></i></span><span class="mt-txt"><span class="mt-name"><b>${esc(nameOf(p) || a.id)}</b><span class="tile-tag"></span></span><span class="tile-st"></span><span class="tile-model"></span></span></button>`; }).join('');
    }
    for (const a of g.agents) {
      const el = box.querySelector(`[data-tile="${CSS.escape(a.id)}"]`);
      if (!el) continue;
      const st = tileStatus(g, a);
      const speaking = g.run?.running && (g.mode === 'free' ? ['thinking', 'working'].includes(g.run.status?.[a.id]?.state) && g.run.status[a.id].state === 'working' : g.run.speaking === a.id);
      el.className = `mtile2 ${st.cls}${speaking ? ' speaking' : ''}`;
      el.title = `${nameOf(profile(a.id)) || a.id} · ${agentLine(a)}`;
      put(el.querySelector('.tile-tag'), g.work && g.lead === a.id ? 'Lead' : '');
      put(el.querySelector('.tile-model'), esc(agentLine(a)));
      put(el.querySelector('.tile-st'), esc(st.text));
    }
    const running = Boolean(g.run?.running);
    put($('g-bar'), `<span class="cb-mode">${esc(modeText(g))}${g.work ? ` · <b class="amber">${esc(nameFor(g.lead))} can make changes</b>` : ''}</span>
      ${running ? `<span class="cb-turn"><span class="cb-prog"><i style="width:${Math.round((g.run.turn / Math.max(1, g.run.maxTurns)) * 100)}%"></i></span>Turn ${g.run.turn}${g.mode === 'free' ? '' : ` of ${g.run.maxTurns}`}</span>` : ''}
      <span class="grow"></span>
      ${running ? `<button class="cb-btn stop" data-stop type="button">${I.stop}Stop</button>` : ''}
      <button class="cb-btn ic" data-gs-edit type="button" title="Group settings">${I.gear}</button>`);
    let html = '';
    const gAll = g.messages || [];
    const gFrom = S.showAll.has(g.id) ? 0 : Math.max(0, gAll.length - 80);
    if (gFrom) html += `<button class="earlier" data-g-earlier type="button">Show ${gFrom} earlier messages</button>`;
    for (const m of gAll.slice(gFrom)) {
      const pics = m.images?.length ? `<div class="pics${m.from === 'me' ? ' upics' : ''}">${m.images.map((i) => `<img src="/media/${esc(i.id)}" alt="" data-zoom="/media/${esc(i.id)}" loading="lazy" />`).join('')}</div>` : '';
      if (m.from === 'me') { html += `<div class="msg user">${pics}${m.text ? `<div class="ub">${esc(m.text)}</div>` : ''}</div>`; continue; }
      const p = profile(m.from);
      const meta = [modelLabel(p?.provider, m.model), ago(m.time)].filter(Boolean).join(' · ');
      html += `<div class="msg"><div class="who">${av(p, 'sm')}<span class="wn" style="color:${colorOf(p)}">${esc(nameFor(m.from))}</span>${g.work && g.lead === m.from ? '<span class="wtag">Lead</span>' : ''}<span class="wm">${esc(meta)}</span></div>${m.error ? `<div class="err-box">${esc(m.text)}</div>` : `<div class="ai">${md(m.text)}</div>`}${pics}${m.remembered?.length ? `<div class="memo">${I.brain}<span>Saved to team memory: ${m.remembered.map(esc).join(' · ')}</span></div>` : ''}</div>`;
    }
    const busyNow = running ? g.agents.filter((a) => ['thinking', 'working', 'rethinking'].includes(g.run.status?.[a.id]?.state)) : [];
    if (running && g.mode === 'free' && busyNow.length) {
      html += `<div class="msg"><div class="live flow"><div class="now">${facePile(busyNow.map((a) => a.id), 4)}<b>${esc(busyNow.map((a) => nameFor(a.id)).join(', '))}</b><span class="cur">${busyNow.length > 1 ? 'are' : 'is'} ${busyNow.some((a) => g.run.status[a.id].state === 'working') ? 'working' : 'thinking'}…</span></div></div></div>`;
    } else if (running && g.run.speaking) {
      const p = profile(g.run.speaking);
      const st = g.run.status?.[g.run.speaking];
      html += `<div class="msg"><div class="who">${av(p, 'sm', true)}<span class="wn" style="color:${colorOf(p)}">${esc(nameFor(g.run.speaking))}</span></div><div class="live"><div class="now"><span class="ad-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span><b>${st?.state === 'working' ? 'Working' : 'Thinking'}</b>${st?.step ? `<span class="cur">${esc(st.step)}</span>` : ''}</div></div></div>`;
    }
    if (!g.messages?.length && !running) html = `<div class="g-empty"><b>Everyone's here.</b><p>Say what you need. ${g.mode === 'free' ? 'They all think at once; whoever has something speaks, and the rest rethink.' : `Each agent answers ${g.replies === 1 ? 'once' : g.replies + ' times'}, in turn.`}${g.work ? ` ${esc(nameFor(g.lead))} does any hands-on work.` : ''}</p></div>`;
    const sc = $('scroll');
    const near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120;
    if (put($('thread'), html) && (near || sc.__stick)) { sc.scrollTop = sc.scrollHeight; sc.__stick = false; }
    put($('comp'), composer({ key: 'group:' + g.id, group: true, busy: running, placeholder: running ? 'Type and press Enter to jump in…' : 'Message the group' }));
    fitInput();
  }
  function groupPanel(g) {
    return `<div class="psec"><h5>In this chat<span class="h5n">${g.agents.length}</span></h5>
      ${g.agents.map((a) => { const p = profile(a.id); const st = tileStatus(g, a); return `<div class="erow click" data-gmenu="call|${esc(a.id)}">${av(p, 'sm', st.live)}<span class="grow">${esc(nameOf(p) || a.id)}${g.work && g.lead === a.id ? ' <em class="wtag">Lead</em>' : ''}</span><span class="val">${esc(agentLine(a))}</span></div>`; }).join('')}
      <div class="erow click" data-gs-edit>${I.gear}<span class="grow">How they talk</span><span class="val">${esc(g.mode === 'free' ? 'Free flow' : `Turns · ${g.replies}×`)}</span></div>
      <div class="erow click" data-gs-edit>${g.work ? I.bolt : I.lock}<span class="grow">Permissions</span><span class="val${g.work ? ' amber' : ''}">${g.work ? 'Lead can change' : 'Restricted'}</span></div>
    </div>`;
  }
  function groupMenuHtml(key) {
    const [ctx, id] = key.split('|');
    if (ctx === 'proj') {
      const cur = S.gSetup?.project || '';
      return `<div class="mh">Project</div><button class="mi${!cur ? ' on' : ''}" data-gm="proj" data-ctx="setup" data-v="" type="button"><span class="ml"><b>No project</b></span>${I.tick}</button>` +
        S.projects.map((p) => `<button class="mi${cur === p.id ? ' on' : ''}" data-gm="proj" data-ctx="setup" data-v="${esc(p.id)}" type="button"><span class="ml"><b>${esc(p.name)}</b></span>${I.tick}</button>`).join('');
    }
    if (ctx === 'lead') {
      const picked = S.gSetup?.agents || [];
      return '<div class="mh">Who can make changes</div>' + (picked.map((a) => { const p = profile(a.id); return `<button class="mi${S.gSetup.lead === a.id ? ' on' : ''}" data-gm="lead" data-ctx="setup" data-id="${esc(a.id)}" data-v="1" type="button">${av(p, 'xs')}<span class="ml"><b>${esc(nameOf(p))}</b></span>${I.tick}</button>`; }).join('') || '<p class="mnote">Switch an agent on first.</p>');
    }
    if (ctx === 'setupm' || ctx === 'setupe') {
      const p = profile(id);
      if (!p) return '<p class="mnote">This agent left.</p>';
      const a = S.gSetup.agents.find((x) => x.id === id) || agentDefaults(id, S.gSetup.mem?.[id] || {});
      const attr = (kind) => `data-gm="${kind}" data-ctx="setup" data-id="${esc(id)}" data-v`;
      if (ctx === 'setupm') return `<div class="mh">${esc(nameOf(p))} model</div>` + modelsFor(p.provider).map((m) => `<button class="mm${m.id === a.model ? ' on' : ''}" ${attr('model')}="${esc(m.id)}" type="button"><span class="ml"><b>${esc(m.label)}</b>${m.note ? `<small>${esc(m.note)}</small>` : ''}</span>${I.tick}</button>`).join('');
      return '<div class="mh">Reasoning</div>' + effortsFor(p.provider, a.model).map((e) => `<button class="mi${e.id === a.effort ? ' on' : ''}" ${attr('effort')}="${esc(e.id)}" type="button"><span class="ml"><b>${esc(e.label)}</b></span>${I.tick}</button>`).join('');
    }
    const list = ctx === 'setup' ? S.gSetup.agents : S.group?.agents || [];
    const a = list.find((x) => x.id === id);
    const p = profile(id);
    if (!a || !p) return '<p class="mnote">This agent left.</p>';
    const attr = (kind) => `data-gm="${kind}" data-ctx="${ctx}" data-id="${esc(id)}" data-v`;
    const effs = effortsFor(p.provider, a.model);
    let html = `<div class="mh">${esc(nameOf(p))}</div>` + (modelsFor(p.provider).length ? modelsFor(p.provider).map((m) => `<button class="mm${m.id === a.model ? ' on' : ''}" ${attr('model')}="${esc(m.id)}" type="button"><span class="ml"><b>${esc(m.label)}</b>${m.note ? `<small>${esc(m.note)}</small>` : ''}</span>${I.tick}</button>`).join('') : '<p class="mnote">This agent has one model.</p>');
    if (effs.length) html += `<div class="mh">Reasoning</div>${effortTrack(effs, a.effort, attr('effort'))}`;
    if (ctx === 'call') {
      html += `<div class="sep"></div>`;
      if (S.group.work && S.group.lead !== id) html += `<button class="mi" ${attr('lead')}="1" type="button"><span class="ml"><b>Make lead</b><small>Lets ${esc(nameOf(p))} make the changes</small></span></button>`;
      html += `<button class="mi" ${attr('open')}="1" type="button"><span class="ml"><b>Open ${esc(nameOf(p))}</b></span></button>`;
      if (list.length > 1) html += `<button class="mi red" ${attr('remove')}="1" type="button"><span class="ml"><b>Remove from this chat</b></span></button>`;
    }
    return html;
  }
  async function groupMenuAction(el) {
    const { gm, ctx, id, v } = el.dataset;
    if (gm === 'proj') { S.gSetup.project = v; closeMenu(); return render(); }
    if (gm === 'open') { closeMenu(); return go('agent', { agentId: id }); }
    const target = ctx === 'setup' ? S.gSetup : S.group;
    if (!target) return;
    let agents = target.agents.map((a) => ({ ...a }));
    let lead = target.lead;
    let a = agents.find((x) => x.id === id);
    if (!a && ctx === 'setup' && (gm === 'model' || gm === 'effort') && agents.length < 8) { a = agentDefaults(id, target.mem?.[id] || {}); agents.push(a); if (!lead) lead = id; }
    const p = profile(id);
    if (gm === 'model' && a) { a.model = v; a.effort = fitEffort(p?.provider, v, a.effort); }
    if (gm === 'effort' && a) a.effort = v;
    if (gm === 'lead') lead = id;
    if (gm === 'remove') agents = agents.filter((x) => x.id !== id);
    const keepOpen = ctx !== 'setup' && (gm === 'effort' || gm === 'model');
    if (ctx === 'setup') { S.gSetup.agents = agents; S.gSetup.lead = lead; render(); }
    else {
      try { S.group = (await api('/api/groups/update', { id: S.group.id, agents, lead })).group; } catch (e) { toast(e.message, true); }
      await loadGroups(); render();
    }
    if (keepOpen && el.isConnected !== undefined) {
      const anchor = $('menu').__anchor;
      if (anchor && document.body.contains(anchor)) { openMenu(anchor, groupMenuHtml(`${ctx}|${id}`), false, 'g-menu'); $('menu').classList.remove('hidden'); }
      else closeMenu();
    } else closeMenu();
  }
  async function startGroup() {
    const g = S.gSetup;
    if (!g?.agents.length) return toast('Pick at least one agent.', true);
    store.set('gsetup', { agents: g.agents, mode: g.mode, replies: g.replies, lead: g.lead, work: g.work });
    try {
      if (S.gEdit) {
        const out = await api('/api/groups/update', { id: S.gEdit, agents: g.agents, mode: g.mode, replies: g.replies, lead: g.lead, work: g.work, project: g.project });
        S.group = out.group; const id = S.gEdit; S.gEdit = null; S.gSetup = null;
        await loadGroups(); return go('group', { groupId: id });
      }
      const out = await api('/api/groups/new', { agents: g.agents, mode: g.mode, replies: g.replies, lead: g.lead, work: g.work, project: g.project });
      S.gSetup = null;
      await loadGroups();
      if (S.prefs.panelOnStart) store.set('panel', true);
      go('group', { groupId: out.group.id });
    } catch (e) { toast(e.message, true); }
  }
  async function groupClick(t) {
    let el;
    if (t('#open-group')) { S.gEdit = null; S.gSetup = newSetup(); go('groupNew'); return true; }
    if ((el = t('[data-open-group]')) && !t('[data-gdel]')) { go('group', { groupId: el.dataset.openGroup }); return true; }
    if ((el = t('[data-gs-toggle]'))) {
      const id = el.dataset.gsToggle; const g = S.gSetup;
      g.mem = g.mem || {};
      const had = g.agents.find((a) => a.id === id);
      if (had) { g.mem[id] = had; g.agents = g.agents.filter((a) => a.id !== id); }
      else if (g.agents.length < 8) g.agents.push(agentDefaults(id, g.mem[id] || {}));
      if (!g.agents.some((a) => a.id === g.lead)) g.lead = g.agents[0]?.id || '';
      render(); return true;
    }
    if ((el = t('[data-gs-lead]'))) { S.gSetup.lead = el.dataset.gsLead; render(); return true; }
    if ((el = t('[data-gs-rep]'))) { S.gSetup.replies = Number(el.dataset.gsRep); S.gSetup.mode = 'turns'; render(); return true; }
    if ((el = t('[data-gs-mode]'))) { S.gSetup.mode = el.dataset.gsMode; render(); return true; }
    if ((el = t('[data-gs-work]'))) { S.gSetup.work = el.dataset.gsWork === '1'; render(); return true; }
    if (t('[data-gs-cancel]')) { const back = S.gEdit; S.gEdit = null; S.gSetup = null; back ? go('group', { groupId: back }) : go('chat', { curId: null }); return true; }
    if (t('[data-gs-start]')) { await startGroup(); return true; }
    if (t('[data-gs-edit]') && S.group) {
      const g = S.group;
      S.gEdit = g.id;
      S.gSetup = { agents: g.agents.map((a) => ({ ...a })), mode: g.mode, replies: g.replies, lead: g.lead, work: g.work, project: g.project || '' };
      go('groupNew'); return true;
    }
    if ((el = t('[data-gdel]'))) {
      const g = S.groups.find((y) => y.id === el.dataset.gdel);
      if (!(await ask('Delete group chat?', `“${g?.title || 'This group chat'}” will be gone for good.`))) return true;
      await api('/api/groups/delete', { id: el.dataset.gdel }).catch((er) => toast(er.message, true));
      if (S.groupId === el.dataset.gdel) { S.groupId = null; S.group = null; store.set('groupId', null); if (S.view === 'group') go('chat', { curId: null }); }
      await loadGroups(); render(); return true;
    }
    return false;
  }

  /* ---------- agent page ---------- */
  function meter(label, u, c) {
    if (!u) return '';
    const pc = Math.min(100, Math.max(0, u.percent || 0));
    const at = u.resets_at ? new Date(u.resets_at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    return `<div class="meter"><div class="mt"><span>${label}</span><span>${pc}% used${at ? ` · resets ${esc(at)}` : ''}</span></div><div class="track"><i style="width:${pc}%;--c:${c}"></i></div></div>`;
  }
  // Usage: how much of each connected plan is left, on one page.
  function usageBar(u) {
    if (!u || u.percent == null) return '<span class="u-na">Not reported</span>';
    const pc = Math.min(100, Math.max(0, u.percent || 0));
    const at = u.resets_at ? new Date(u.resets_at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    return `<div class="u-bar${pc >= 90 ? ' hot' : pc >= 70 ? ' warm' : ''}"><div class="u-track"><i style="width:${pc}%"></i></div><div class="u-num"><b>${pc}%</b>${at ? `<span>resets ${esc(at)}</span>` : ''}</div></div>`;
  }
  function renderUsage() {
    $('stage').__mode = 'usage';
    const list = orderedProfiles().filter((p) => p.signedIn || p.extra || p.provider === 'gemini');
    const plans = list.filter((p) => !p.extra);
    const keys = list.filter((p) => p.extra);
    const kindOf = (p) => (p.extra ? (p.kind === 'web' ? 'Website' : p.kind === 'local' ? 'On this PC' : p.kind === 'api' || /(API key)/.test(p.label || '') ? 'API key' : 'Coding app') : p.provider === 'gemini' ? 'Google AI Pro' : 'Subscription');
    const row = (p) => { const st = stateOf(p); return `<tr data-agent="${esc(p.id)}" class="click"><td><span class="u-who">${av(p, 'sm')}<span><b>${esc(nameOf(p))}</b><small>${esc(kindOf(p))}</small></span></span></td>
      <td>${p.extra ? `<span class="u-na">${kindOf(p) === 'API key' ? 'Paid per use' : 'Not reported'}</span>` : usageBar(p.usage?.five_hour)}</td><td>${p.extra ? '<span class="u-na">—</span>' : usageBar(p.usage?.weekly)}</td><td class="u-st ${esc(st.cls)}">${esc(st.text)}</td></tr>`; };
    put($('stage'), `<div class="page solid"><div class="col wide pg">
      <header class="pg-top"><h1>Allowances</h1><p>What each connected agent has left. Plans refill on their own; API keys are billed by the provider.</p></header>
      ${plans.length ? `<table class="u-table"><thead><tr><th>Agent</th><th>5-hour limit</th><th>Weekly limit</th><th>Status</th></tr></thead><tbody>${plans.map(row).join('')}</tbody></table>` : '<p class="pg-empty">No agents signed in yet.</p>'}
      ${keys.length ? `<h2 class="pg-h2">API keys and other agents</h2><table class="u-table"><thead><tr><th>Agent</th><th>5-hour limit</th><th>Weekly limit</th><th>Status</th></tr></thead><tbody>${keys.map(row).join('')}</tbody></table>` : ''}
      <p class="pg-note">Claude and ChatGPT only report limits for some plans. Pictures made through ChatGPT use the ChatGPT allowance, not Codex.</p>
    </div></div>`);
  }
  // One status for every agent, used by the Agents table, the agent page and the summary bar.
  function agentStatus(p) {
    const st = stateOf(p);
    if (st.cls === 'busy') return { key: 'working', text: st.text, live: true };
    if (st.cls === 'chrome') return { key: 'working', text: 'Using Chrome', live: true };
    if (ready(p) && st.cls === 'warn') return { key: 'attention', text: st.text };
    if (ready(p)) return { key: 'connected', text: 'Connected' };
    if (st.cls === 'err') return { key: 'attention', text: st.text };
    if (st.cls === 'warn') return { key: 'attention', text: st.text };
    return { key: 'off', text: p.extra ? (p.kind === 'cli' && !p.installed ? 'Installing' : 'Not set up') : 'Not available' };
  }
  const statusBadge = (s) => `<span class="stb ${s.key}">${s.live ? '<span class="tspin"></span>' : ''}${esc(s.text)}</span>`;
  const kindOf = (p) => p.extra ? ({ cli: 'Coding app', web: 'Website', local: 'On this PC', api: 'API key' })[p.kind] || 'Agent' : p.provider === 'gemini' ? 'Desktop app' : 'Subscription';
  const fmtWhen = (iso) => {
    const d = new Date(iso), now = new Date();
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return `Today, ${time}`;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `Yesterday, ${time}`;
    return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`;
  };
  function renderAgents() {
    $('stage').__mode = 'agents';
    const list = orderedProfiles().filter((p) => p.signedIn || p.extra || p.provider === 'gemini' || p.auth_flow);
    const rows = list.map((p) => ({ p, s: agentStatus(p) }));
    const n = (k) => rows.filter((r) => r.s.key === k).length;
    const facts = [[n('connected'), 'connected'], [n('working'), 'working'], [n('attention'), 'need attention'], [n('off'), 'not available']].filter((f) => f[0]);
    const rowOf = ({ p, s }) => {
      const useCell = (w) => {
        const v = w?.percent;
        if (v == null) return '<span class="agx-use"><em class="na">—</em></span>';
        const r = w.resets_at ? new Date(w.resets_at) : null;
        const when = r && r > Date.now() ? (r.toDateString() === new Date().toDateString() ? r.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : r.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })) : '';
        return `<span class="agx-use"><span class="agx-u1"><span class="ag-bar"><i style="width:${Math.min(100, Math.round(v))}%;background:${v >= 100 ? 'var(--amber)' : colorOf(p)}"></i></span><em>${Math.round(v)}%</em></span>${when ? `<small>Resets ${esc(when)}</small>` : ''}</span>`;
      };
      const acct = p.email || (p.extra ? p.site : PROV[p.provider] || '');
      return `<button class="agx-row" data-agent="${esc(p.id)}" data-drag-agent="${esc(p.id)}" draggable="true" type="button">
        <span class="agx-grip" title="Drag to reorder">${I.grip}</span>${av(p, '')}
        <span class="agx-t"><b>${esc(nameOf(p))}</b><small>${esc(acct)}</small></span>
        <span class="agx-kind">${esc(kindOf(p))}</span>
        ${useCell(p.usage?.five_hour)}${useCell(p.usage?.weekly)}
        <span class="agx-st">${statusBadge(s)}</span>${I.right}</button>`;
    };
    put($('stage'), `<div class="page solid"><div class="agx">
      <header class="agx-head"><div><h1>Agents</h1><p>${facts.map(([v, l]) => `<span>${v} ${l}</span>`).join('') || 'No agents yet'}</p></div>
        <button class="btn" data-go-add type="button">${I.plus}Add agent</button></header>
      <div class="agx-cols"><span></span><span>Agent</span><span>Type</span><span>5-hour</span><span>Weekly</span><span>Status</span><span></span></div>
      <div class="agx-list">${rows.map(rowOf).join('') || '<p class="muted" style="padding:20px 0">No agents yet. Press Add agent.</p>'}</div>
      <p class="agx-fine">Drag a row to change the order agents are picked in.</p>
    </div></div>`);
  }
  // When a limit or allowance comes back, in plain words ("21:59", "Fri 21:59").
  const backAt = (iso) => {
    const r = iso ? new Date(iso) : null;
    if (!r || isNaN(r) || r < Date.now()) return '';
    const t = r.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return r.toDateString() === new Date().toDateString() ? t : r.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + t;
  };
  // Why an agent shows no allowance.
  function noUsageText(p) {
    if (p.extra) return p.kind === 'api' ? 'Paid per use with your key, so there is no allowance to show.' : p.kind === 'local' ? 'Runs on this PC, so there is no allowance.' : 'This agent does not share its allowance.';
    if (p.provider === 'grok') return 'Grok does not share its allowance with other apps.';
    if (p.provider === 'gemini') return 'Antigravity does not share its allowance with other apps.';
    if (!ready(p)) return 'Sign in to see what is left.';
    return 'Shows after its next reply.';
  }
  // Plain-text status for the agent page: what is going on and what to do.
  function agentLineState(p) {
    const s = agentStatus(p);
    const u = p.usage || {};
    if (s.key === 'working') return { tone: 'run', text: s.text };
    if (u.weekly?.percent >= 100) return { tone: 'amber', text: `Weekly limit reached${backAt(u.weekly.resets_at) ? ' · back ' + backAt(u.weekly.resets_at) : ''}` };
    if (u.five_hour?.percent >= 100) return { tone: 'amber', text: `5-hour limit reached${backAt(u.five_hour.resets_at) ? ' · back ' + backAt(u.five_hour.resets_at) : ''}` };
    if (s.key === 'connected') return { tone: 'green', text: 'Connected' };
    if (p.auth_flow?.status === 'waiting') return { tone: 'amber', text: 'Signing in' };
    if (p.tokenExpired) return { tone: 'red', text: 'Signed out · sign in to use it again' };
    return { tone: s.key === 'attention' ? 'amber' : 'dim', text: s.text };
  }
  S.code = { id: null, phase: '', err: '', val: '' };
  function codeBlock(p, af) {
    const c = S.code.id === p.id ? S.code : { phase: '', err: '', val: '' };
    const label = c.phase === 'sending' ? '<span class="cb-spin" aria-hidden="true"></span><span>Connecting</span>' : c.phase === 'done' ? `${I.tick}<span>Connected</span>` : c.phase === 'error' ? '<span>Try again</span>' : '<span>Connect</span>';
    const waiting = !af?.needsCode && c.phase !== 'done' && c.phase !== 'sending';
    return `<div class="agd-sign">
      <div class="agd-sign-t"><b>${waiting ? 'Finish signing in on the page that opened' : 'Paste the code from the sign-in page'}</b><small>${waiting ? 'This updates by itself when you are done.' : 'Copy the code shown after you sign in, then press Connect.'}</small></div>
      ${waiting ? (af?.url ? `<button class="btn ghost sm" data-url="${esc(af.url)}" type="button">Open the page again</button>` : '') : `<div class="agd-code${c.phase ? ' ' + c.phase : ''}">
        <input id="a-code" value="${esc(c.val)}" placeholder="Paste code" autocomplete="off" spellcheck="false" ${c.phase === 'sending' || c.phase === 'done' ? 'disabled' : ''} />
        <button class="cbtn ${c.phase || 'idle'}" data-code="${esc(p.id)}" type="button" ${c.phase === 'sending' || c.phase === 'done' ? 'disabled' : ''}>${label}</button>
      </div>${c.err ? `<p class="agd-err">${esc(c.err)}</p>` : ''}${af?.url && c.phase !== 'done' ? `<button class="link-btn agd-reopen" data-url="${esc(af.url)}" type="button">Open the sign-in page again</button>` : ''}`}
    </div>`;
  }
  function renderAgent() {
    const p = profile(S.agentId);
    const stage = $('stage');
    stage.__mode = 'agent';
    if (!p) { put(stage, `<div class="page solid"><div class="agd"><button class="agd-back" data-back="agents" type="button">${I.left}Agents</button><p class="muted">This agent was removed.</p></div></div>`); return; }
    const af = p.auth_flow?.status === 'waiting' ? p.auth_flow : null;
    const showSign = af || (S.code.id === p.id && S.code.phase);
    const st = agentLineState(p);
    const chats = S.sessions.filter((x) => x.account === p.id);
    const groups = S.groups.filter((g) => g.agents.some((a) => a.id === p.id));
    const items = [
      ...chats.map((x) => ({ kind: 'chat', id: x.id, title: x.title || 'New chat', when: x.updated, busy: x.busy, label: x.busy ? (x.steps?.length ? 'Working' : 'Thinking') : '', sub: [projectById(x.project)?.name, `${x.count || 0} messages`, x.archived ? 'Archived' : ''].filter(Boolean).join(' · ') })),
      ...groups.map((g) => { const gs = g.run?.running ? g.run.status?.[p.id] : null; const live = gs && (gs.state === 'thinking' || gs.state === 'working'); return { kind: 'group', id: g.id, title: g.title || 'Group chat', when: g.updated, busy: live, label: live ? (gs.state === 'working' ? 'Working' : 'Thinking') : '', sub: `Group chat · ${g.agents.length} agents` }; }),
    ].sort((a, b) => (b.busy - a.busy) || String(b.when).localeCompare(String(a.when)));
    const shown = items.slice(0, S.agentChatsLimit || 8);
    const chatRow = (it) => `<button class="agd-chat" ${it.kind === 'group' ? `data-open-group="${esc(it.id)}"` : `data-open="${esc(it.id)}"`} type="button">
        <span class="agd-chat-ic">${it.kind === 'group' ? I.users : I.file}</span>
        <span class="agd-chat-t"><b>${esc(it.title)}</b><small>${esc(it.sub)}</small></span>
        ${it.busy ? `<span class="ags run">${esc(it.label)}</span>` : `<span class="agd-when">${esc(fmtWhen(it.when))}</span>`}
      </button>`;
    // One clear main action: chat when connected, otherwise whatever gets it connected.
    const setupBtn = p.extra ? `<button class="btn" ${p.needs_key ? `data-url="${esc(p.key_url)}"` : `data-xsetup="${esc(p.id)}"`} type="button">${p.needs_key ? 'Get a key' : p.kind === 'cli' ? (p.installed ? 'Set up' : 'Install') : p.kind === 'web' ? `Open ${esc(p.site)}` : p.kind === 'local' ? 'Get the app' : 'Get a key'}</button>` : '';
    const main = ready(p) ? `<button class="btn" data-chat-with="${esc(p.id)}" type="button">${I.plus}New chat</button>`
      : af ? '' : p.extra ? setupBtn : p.provider === 'gemini' ? '' : `<button class="btn" data-signin="${esc(p.id)}" type="button">Sign in</button>`;
    const useRow = (label, w) => {
      const v = w?.percent;
      if (v == null) return '';
      const back = backAt(w.resets_at);
      const full = v >= 100;
      return `<div class="agd-use"><span class="agd-use-l">${label}</span><span class="agd-bar"><i style="width:${Math.min(100, Math.max(0, Math.round(v)))}%;background:${full ? 'var(--amber)' : colorOf(p)}"></i></span><span class="agd-use-v${full ? ' amber' : ''}">${Math.round(v)}% used${back ? ` · resets ${esc(back)}` : ''}</span></div>`;
    };
    const uses = useRow('5-hour', p.usage?.five_hour) + useRow('Weekly', p.usage?.weekly);
    const extraNote = p.extra ? (p.kind === 'web' ? `Talks to ${p.site} in your Chrome. Be signed in there.` : p.kind === 'local' ? (p.signedIn ? 'Running on this PC.' : 'Start the app on this PC and load a model. AgentDock finds it by itself.') : p.kind === 'cli' ? (!p.installed ? 'Installing…' : p.needs_key ? (p.has_key ? 'Your key is saved on this PC.' : 'Paste a key below to start.') : '') : '') : '';
    const planName = p.plan && !/_/.test(p.plan) ? p.plan[0].toUpperCase() + p.plan.slice(1) : '';
    const sub = [PROV[p.provider] || p.label || p.provider, p.email, planName].filter(Boolean);
    const details = [['Type', kindOf(p)], ['Account', p.id], p.email ? ['Email', p.email] : null, planName ? ['Plan', planName] : null, p.price ? ['Price', p.price] : null].filter(Boolean);
    put(stage, `<div class="page"><div class="agd two"><div class="agd-main">
      <button class="agd-back" data-back="agents" type="button">${I.left}Agents</button>
      <header class="agd-head">
        ${av(p, 'lg')}
        <div class="agd-id"><h1>${esc(nameOf(p))}</h1><p class="agd-sub">${sub.map((x) => `<span>${esc(x)}</span>`).join('')}</p></div>
        <div class="agd-act">${main}</div>
      </header>
      <p class="agd-state"><span class="ags ${st.tone}">${esc(st.text)}</span></p>
      ${showSign ? codeBlock(p, af) : ''}
      <section class="agd-sec"><h2>Allowance</h2>${uses || `<p class="agd-none">${esc(noUsageText(p))}</p>`}</section>
      <section class="agd-sec"><h2>Settings</h2>
        <div class="agd-row"><label class="agd-l" for="a-name">Name</label><div class="agd-field"><input id="a-name" value="${esc(p.nickname || '')}" placeholder="${esc(nameOf(p))}" maxlength="24" /><button class="btn ghost sm" data-save-name="${esc(p.id)}" type="button">Save</button></div></div>
        <div class="agd-row"><span class="agd-l">Colour</span><div><div class="swatches">${Object.entries(COLORS).map(([k, c]) => `<button class="sw${p.chrome_color === k ? ' on' : ''}" style="--c:${c}" data-color="${k}" data-for="${esc(p.id)}" title="${k[0].toUpperCase() + k.slice(1)}" type="button"></button>`).join('')}</div><p class="agd-fine">Its Chrome tabs are marked in this colour.</p></div></div>
        ${p.extra && (p.kind === 'api' || p.needs_key) ? `<div class="agd-row"><label class="agd-l" for="xa-model">Model</label><div class="agd-field"><input id="xa-model" value="${esc(p.model_default || '')}" /></div></div>
        <div class="agd-row"><label class="agd-l" for="xa-key">${p.kind === 'api' ? 'API key' : 'Key'}</label><div class="agd-field"><input id="xa-key" type="password" autocomplete="off" placeholder="Leave empty to keep the saved one" /><button class="btn ghost sm" data-xupdate="${esc(p.id)}" type="button">Save</button></div></div>` : ''}
      </section>
      <section class="agd-sec"><h2>Details</h2><dl class="agd-kv">${details.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${extraNote ? `<p class="agd-fine">${esc(extraNote)}</p>` : ''}</section>
      <footer class="agd-foot">
        ${!p.extra && p.provider !== 'gemini' && ready(p) && !af ? `<button class="link-btn" data-signin="${esc(p.id)}" type="button">Sign in with a different account</button>` : '<span></span>'}
        ${p.is_default || p.provider === 'gemini' ? '' : `<button class="agd-remove" data-remove="${esc(p.id)}" type="button">Remove ${esc(nameOf(p))}</button>`}
      </footer>
      </div>
      <aside class="agd-side"><h2>Chats<span>${items.length}</span></h2>
        ${shown.length ? `<div class="agd-chats">${shown.map(chatRow).join('')}</div>` : `<p class="agd-none">No chats with ${esc(nameOf(p))} yet.</p>`}
        ${items.length > shown.length ? `<button class="link-btn agd-more" data-agent-more type="button">Show ${Math.min(20, items.length - shown.length)} more</button>` : ''}
      </aside>
    </div></div>`);
  }
  const KIND = { cli: ['Coding apps', 'Installed for you. Paste a free key and it is ready.'], web: ['Websites', 'Nothing to install. Just be signed in to the site in Chrome.'], local: ['On this PC', 'Free and private. Runs on your own computer.'], api: ['With an API key', 'Paste a key from the service. Many have free tiers.'] };
  // Logos are stored with the app (desktop/brand), so they show at once and never sit on a white square.
  const BRAND = { claude: 'claude', codex: 'openai', 'gemini-cli': 'googlegemini', 'qwen-code': 'qwen', opencode: 'opencode', copilot: 'githubcopilot', amp: 'sourcegraph', kimi: 'kimi', 'claude-api': 'claude', 'codex-api': 'openai', ollama: 'ollama', lmstudio: 'lmstudio', openrouter: 'openrouter', 'google-ai': 'googlegemini', mistral: 'mistralai', 'github-models': 'github', deepseek: 'deepseek', openai: 'openai', anthropic: 'anthropic', xai: 'x', 'web-gemini': 'googlegemini', 'web-deepseek': 'deepseek', 'web-grok': 'x', 'web-perplexity': 'perplexity', 'web-mistral': 'mistralai', 'web-qwen': 'qwen', 'web-kimi': 'kimi', 'web-huggingchat': 'huggingface' };
  const TINT = { claude: '#d97757', anthropic: '#d97757', openai: '#10a37f', googlegemini: '#4f8cff', qwen: '#7c6cf2', opencode: '#e4e4e7', githubcopilot: '#8957e5', sourcegraph: '#ff5543', kimi: '#e4e4e7', ollama: '#e4e4e7', lmstudio: '#6d6af5', openrouter: '#94a3b8', mistralai: '#ff7000', github: '#9ca3af', deepseek: '#4d6bfe', x: '#e4e4e7', perplexity: '#20b8cd', huggingface: '#ffcc33', grok: '#e4e4e7' };
  const brandOf = (c) => (c.key === 'grok' ? 'grok' : BRAND[c.key] || '');
  function brandMark(c, cls = 'bn-mark') {
    const b = brandOf(c);
    if (b === 'grok' && LOGOS.grok) return `<span class="${cls} svg">${LOGOS.grok}</span>`;
    if (b) return `<img class="${cls}" src="/desktop/brand/${b}.svg" alt="" />`;
    if (c.site) return `<img class="${cls} fav" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(c.site)}&sz=64" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${cls} mono',textContent:'${esc((c.name || '?')[0]).replace(/'/g, '')}'}))" />`;
    return `<span class="${cls} mono">${esc((c.name || '?')[0])}</span>`;
  }
  function extraLogo(c, big = false) {
    return `<span class="plogo dark${big ? ' big' : ''}">${brandMark(c, 'pl-mark')}</span>`;
  }
  async function loadExtras() { try { S.extras = (await api('/api/extras')).catalog; } catch (e) { toast(e.message, true); S.extras = []; } }
  // A banner: black, the maker's mark large and tilted on the right, the name in plain text.
  function banner(c, big = false) {
    const added = S.profiles.filter((p) => p.provider === c.key).length;
    const attr = `data-${c.builtin ? 'add' : 'xadd'}="${esc(c.key)}"`;
    const cta = added && c.builtin ? 'Add another' : added ? 'Added' : /free/i.test(c.price) ? 'Add · Free' : 'Add';
    return `<button class="bn${big ? ' big' : ''}${added && !c.builtin ? ' is-on' : ''}" style="--t:${TINT[brandOf(c)] || '#a1a1aa'}" ${added && !c.builtin ? 'disabled' : attr} type="button">
      <span class="bn-art" aria-hidden="true">${brandMark(c)}</span>
      <span class="bn-txt"><b>${esc(c.name)}</b>${big ? `<p>${esc(c.desc)}</p>` : ''}</span>
      <span class="bn-foot"><span class="bn-price">${esc(c.by)} · ${esc(c.price)}</span><span class="bn-cta">${added && !c.builtin ? I.tick : ''}${cta}</span></span>
    </button>`;
  }
  function renderAdd() {
    $('stage').__mode = 'add';
    if (!S.extras) { put($('stage'), `<div class="page solid"><div class="addp"><div class="bn-feat">${'<div class="bn big sk-bn"></div>'.repeat(3)}</div></div></div>`); loadExtras().then(render); return; }
    const waiting = S.profiles.filter((p) => p.auth_flow?.status === 'waiting');
    const q = (S.addQ || '').toLowerCase();
    const match = (c) => !q || (c.name + ' ' + c.by + ' ' + c.desc + ' ' + c.price).toLowerCase().includes(q);
    const main = [
      { key: 'claude', name: 'Claude', by: 'Anthropic', site: 'claude.ai', price: 'Pro / Max plan', desc: 'Claude Code and Claude Chat on your Claude plan.', builtin: true, kind: 'sub' },
      { key: 'codex', name: 'ChatGPT', by: 'OpenAI', site: 'chatgpt.com', price: 'Plus / Pro plan', desc: 'Codex and ChatGPT on your ChatGPT plan.', builtin: true, kind: 'sub' },
      { key: 'grok', name: 'Grok', by: 'xAI', site: 'grok.com', price: 'SuperGrok plan', desc: 'Grok Build on your SuperGrok plan.', builtin: true, kind: 'sub' },
    ];
    const all = [...main, ...(S.extras || [])];
    // Filters along the top: what kind of sign-in each agent needs.
    const F = [['all', 'All'], ['sub', 'Subscriptions'], ['api', 'API keys'], ['cli', 'Coding apps'], ['local', 'On this PC'], ['web', 'Websites'], ['free', 'Free']];
    const fk = S.addF || 'all';
    const inF = (c) => fk === 'all' || (fk === 'free' ? /free/i.test(c.price) : fk === 'sub' ? c.kind === 'sub' : c.kind === fk);
    const found = all.filter((c) => match(c) && inF(c));
    const featured = !q && (fk === 'all' || fk === 'sub') ? main : [];
    const rest = found.filter((c) => !featured.includes(c));
    const lim = S.addLimit || 80;
    const typeName = { sub: 'Subscription', api: 'API key', cli: 'Coding app', local: 'On this PC', web: 'Website' };
    const act = (c) => { const added = S.profiles.filter((p) => p.provider === c.key).length; return added && !c.builtin ? `<span class="adt-on">${I.tick}Added</span>` : `<button class="adt-btn" data-${c.builtin ? 'add' : 'xadd'}="${esc(c.key)}" type="button">${added ? 'Add another' : 'Connect'}</button>`; };
    const trow = (c) => `<div class="adt-row" data-key="ad-${esc(c.key)}"><span class="adt-name"><span class="adt-logo">${brandMark(c, 'adt-mark')}</span><span class="adt-nt"><b>${esc(c.name)}</b><small>${esc(c.desc || '')}</small></span></span><span class="adt-type">${esc(typeName[c.kind] || '')}</span><span class="adt-price${/free/i.test(c.price) ? ' free' : ''}">${esc(c.price || '')}</span><span class="adt-act">${act(c)}</span></div>`;
    const body = `${featured.length ? `<div class="bn-feat even">${featured.map((c) => banner(c)).join('')}</div>` : ''}
      <div class="adt"><div class="adt-row head"><span class="adt-name">Agent</span><span class="adt-type">Type</span><span class="adt-price">Price</span><span class="adt-act"></span></div>
      ${rest.slice(0, lim).map(trow).join('') || '<p class="pg-empty">No agents match.</p>'}</div>
      ${rest.length > lim ? `<button class="more-line adt-more" data-add-more type="button">Show ${Math.min(120, rest.length - lim)} more of ${rest.length - lim}</button>` : ''}`;
    put($('stage'), `<div class="page"><div class="addp">
      <button class="pg-back" data-back="agents" type="button">${I.left}Agents</button>
      <header class="add-hero"><div><h1>Add an agent</h1><p>${all.length} agents. Most connect in two clicks, and plenty are free.</p></div>
        <label class="psearch"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg><input id="add-q" placeholder="Search ${all.length} agents" value="${esc(S.addQ || '')}" autocomplete="off" /></label></header>
      <div class="ftabs add-f">${F.map(([k, l]) => `<button class="${fk === k ? 'on' : ''}" data-add-f="${k}" type="button">${l}<em>${all.filter((c) => k === 'all' || (k === 'free' ? /free/i.test(c.price) : k === 'sub' ? c.kind === 'sub' : c.kind === k)).length}</em></button>`).join('')}</div>
      ${waiting.length ? `<div class="al-wait">${waiting.map((p) => `<div class="wait-row">${av(p, 'sm')}<span class="grow">${esc(nameOf(p))} is waiting for you to finish signing in.</span><button class="btn sm ghost" data-agent="${esc(p.id)}" type="button">Open</button></div>`).join('')}</div>` : ''}
      ${body}
    </div></div>`);
    renderXSheet();
  }
  // Small sheet for agents that need a key or model before they're added.
  // Connecting an agent: live steps with spinners and real checks, then a clear result (no instant toast).
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function connectFlow(key, body) {
    const c = S.extras?.find((x) => x.key === key);
    if (!c) return;
    const steps = c.kind === 'api' ? ['Checking your key', `Talking to ${c.name}`, 'Saving it on this PC', 'Ready to chat']
      : c.kind === 'cli' ? ['Getting things ready', `Installing ${c.name}`, 'Setting it up', 'Ready to chat']
      : c.kind === 'local' ? [`Looking for ${c.name} on this PC`, 'Reading its models', 'Ready to chat']
      : [`Opening ${c.site} in your Chrome`, 'Linking the chat', 'Ready to chat'];
    S.conn = { key, steps, i: 0, ok: null, msg: '', started: true }; S.xOpen = key; renderXSheet();
    const adv = async (ms = 380) => { await sleep(ms); if (S.conn?.key !== key) throw new Error('closed'); S.conn.i++; renderXSheet(); };
    try {
      if (c.kind === 'api') {
        const t = await api('/api/extras/test', { key, apiKey: body.apiKey, url: body.url }).catch((er) => ({ ok: false, error: er.message }));
        if (!t.ok) throw new Error(t.error || 'That key didn\'t work.');
        if (t.models?.length && !body.model) body.model = t.pick || undefined;
        await adv(250);
      } else await adv(450);
      const out = await api('/api/extras/add', { key, ...body });
      S.profiles = out.profiles || S.profiles;
      const st = out.setup || {};
      if (st.error) throw new Error(st.error);
      if (st.open) openUrl(st.open);
      await adv(420);
      await loadDash();
      while (S.conn.i < steps.length - 1) await adv(320);
      S.conn.ok = true; S.conn.msg = st.message || ''; renderXSheet();
      await sleep(900);
      if (S.conn?.key !== key) return;
      S.conn = null; S.xOpen = null; renderXSheet();
      go('agent', { agentId: out.id });
    } catch (er) {
      if (er.message === 'closed') return;
      S.conn.ok = false; S.conn.msg = er.message; renderXSheet();
    }
  }
  function connSteps() {
    const k = S.conn;
    return `<ol class="cx-steps">${k.steps.map((s, i) => {
      const st = k.ok === false && i === k.i ? 'bad' : i < k.i || k.ok ? 'done' : i === k.i ? 'now' : 'todo';
      return `<li class="cx-${st}" data-key="cx${i}"><span class="cx-ic">${st === 'done' ? I.tick : st === 'bad' ? I.x : st === 'now' ? '<span class="cx-spin"></span>' : ''}</span><span class="cx-t">${esc(s)}${st === 'now' ? '<span class="cx-dots"><i></i><i></i><i></i></span>' : ''}</span></li>`;
    }).join('')}</ol>${k.ok === false ? `<p class="cx-err">${esc(k.msg)}</p>` : k.ok ? `<p class="cx-ok">${I.tick}Connected${k.msg ? ' · ' + esc(k.msg) : ''}</p>` : ''}`;
  }
  function renderXSheet() {
    const m = $('modal');
    const c = S.extras?.find((x) => x.key === S.xOpen);
    if (!c) { if (m.__x) { closeModal(); m.__x = false; } return; }
    m.__x = true; openModal();
    const isApi = c.kind === 'api';
    if (S.conn?.key === c.key && (!c.needsKey || S.conn.i > 0 || S.conn.ok != null || S.conn.started)) {
      put(m, `<div class="dialog ksheet cx">
        <div class="ks-top">${extraLogo(c, true)}<div class="ks-name"><b>${esc(c.name)}</b><small>${esc(c.by)} · ${esc(c.price)}</small></div><button class="icon-btn sm" data-xclose type="button" title="Close">${I.x}</button></div>
        ${connSteps()}
        <div class="ks-foot">${S.conn.ok === false ? `<button class="btn ghost" data-xclose type="button">Close</button><button class="btn" data-xretry type="button">Try again</button>` : ''}</div>
      </div>`);
      m.onclick = (e) => { if (e.target === m && S.conn?.ok !== null) { S.conn = null; S.xOpen = null; renderXSheet(); } };
      return;
    }
    put(m, `<div class="dialog ksheet">
      <div class="ks-top">${extraLogo(c, true)}<div class="ks-name"><b>${esc(c.name)}</b><small>${esc(c.by)} · ${esc(c.price)}</small></div><button class="icon-btn sm" data-xclose type="button" title="Close">${I.x}</button></div>
      <p class="ks-desc">${esc(c.desc)}</p>
      <ol class="ks-steps">
        ${c.keyUrl ? `<li><span>Make a key</span><button class="btn sm ghost" data-url="${esc(c.keyUrl)}" type="button">Open ${esc(c.keyUrl.replace(/^https:\/\//, '').split('/')[0])} ${I.ext}</button></li>` : ''}
        <li><span>Paste it here</span><input id="x-key" type="password" placeholder="Key" autocomplete="off" /></li>
        ${c.key === 'custom' ? '<li><span>API address</span><input id="x-url" placeholder="https://…/v1" /></li>' : ''}
        ${isApi ? `<li><span>Model</span><input id="x-model" value="${esc(c.model)}" placeholder="model name" /></li>` : ''}
      </ol>
      <p class="ks-fine">Your key stays on this PC.</p>
      <div class="ks-foot"><button class="btn ghost" data-xclose type="button">Cancel</button><button class="btn" data-xsave="${esc(c.key)}" type="button">Add ${esc(c.name)}</button></div>
    </div>`);
    m.onclick = (e) => { if (e.target === m) { S.xOpen = null; renderXSheet(); } };
  }
  async function addExtraAgent(key, body = {}) {
    try {
      const out = await api('/api/extras/add', { key, ...body });
      S.profiles = out.profiles || S.profiles;
      const st = out.setup || {};
      if (st.open) openUrl(st.open);
      toast(st.error || st.message || 'Added.', Boolean(st.error));
      S.xOpen = null; renderXSheet();
      await loadDash();
      go('agent', { agentId: out.id });
    } catch (e) { toast(e.message, true); }
  }

  /* ---------- right panel: sections like Claude's ---------- */
  const kTok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(n >= 1e5 ? 0 : 1) + 'K' : String(n));
  const P = {
    bot: '<svg viewBox="0 0 24 24"><rect x="4.5" y="7.5" width="15" height="11" rx="3"/><path d="M12 4v3.5M9.5 12.5h.01M14.5 12.5h.01"/></svg>',
    chip: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/></svg>',
    brain: '<svg viewBox="0 0 24 24"><path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.3A3 3 0 0 0 9 18.5V4.5zM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.3 3 3 0 0 1-4.5 5.7V4.5z"/></svg>',
    pic: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m20.5 16-5-5-8.5 8.5"/></svg>',
  };
  function envSection(x, p) {
    const k = x || pick();
    const pp = profile(k.account);
    return `<div class="psec"><h5>Environment</h5>
      <div class="erow${pp ? ' click' : ''}" ${pp ? `data-agent="${esc(pp.id)}"` : ''}>${pp ? av(pp, 'sm') : P.bot}<span class="grow">${esc(pp ? nameOf(pp) : 'No agent picked')}</span><span class="val">${esc(pp ? stateOf(pp).text : '')}</span></div>
      <div class="erow click" data-menu="model">${P.chip}<span class="grow">Model</span><span class="val">${esc(modelLabel(pp?.provider, k.model) || 'Pick')}</span></div>
      <div class="erow">${P.brain}<span class="grow">Reasoning</span><span class="val">${esc(effortLabel(pp?.provider, k.effort) || '—')}</span></div>
      <div class="erow click" data-menu="project">${I.box}<span class="grow">Project</span><span class="val">${esc(projectById(k.project)?.name || 'None')}</span></div>
      ${WEB_OK(pp?.provider) ? `<div class="erow click" data-menu="model">${I.globe}<span class="grow">Mode</span><span class="val">${pp?.provider === 'codex' ? (k.mode === 'chat' ? 'ChatGPT' : 'Codex') : (k.mode === 'chat' ? 'Claude Chat' : 'Claude Code')}</span></div>` : ''}
      <div class="erow click" data-menu="perm">${k.work ? I.bolt : I.lock}<span class="grow">Permissions</span><span class="val${k.work ? ' danger' : ''}">${k.work ? 'Bypass' : 'Ask first'}</span></div>
    </div>`;
  }
  function ctxSection(x) {
    if (!x) return '';
    const p = profile(x.account);
    const c = x.context;
    if (!c || !c.used) return `<div class="psec"><h5>Context</h5><p class="muted">${p?.provider === 'gemini' ? 'Gemini doesn\'t report this.' : 'Shows after the next reply.'}</p></div>`;
    const max = c.max || 200000;
    const pc = Math.min(100, (c.used / max) * 100);
    const parts = c.parts && (c.parts.cached + c.parts.fresh + c.parts.output) ? [
      ['Remembered chat', c.parts.cached, '#3b82f6'],
      ['New this turn', c.parts.fresh, '#f97316'],
      ['Reply', c.parts.output, '#10b981'],
    ] : [['Chat so far', c.used, '#3b82f6']];
    const free = Math.max(0, max - c.used);
    const rows = [...parts, ['Free space', free, '#2a2a30']];
    const other = c.account && c.account !== x.account;
    return `<div class="psec"><h5>Context<span class="cmp"><button class="cmp-b" data-compact type="button"${x.busy ? ' disabled' : ''} title="Sum up the chat so far so it stays fast">${x.compacting ? 'Compacting…' : 'Compact'}${x.compactAt === 'reply' ? '<em>Auto</em>' : x.compactAt && x.compactAt !== 'off' ? `<em>${Math.round(x.compactAt / 1000) >= 1000 ? '1M' : Math.round(x.compactAt / 1000) + 'K'}</em>` : ''}</button><button class="cmp-a" data-compact-menu type="button" title="Compact options">${I.down}</button></span></h5>
      ${S.hubSettings.autoCompact ? `<p class="muted" style="margin:-4px 0 8px">Auto-compacts at ${kTok(S.hubSettings.autoCompact)}</p>` : ''}
      <div class="ctx-head"><span>${c.estimated ? 'About ' : ''}${pc.toFixed(0)}% used</span><span>${c.estimated ? '~' : ''}${kTok(c.used)} / ${kTok(max)}</span></div>
      ${c.estimated ? '<p class="muted" style="margin:-2px 0 8px">After the compact: the summary plus the agent\'s own setup. Exact after the next reply.</p>' : ''}
      <div class="segbar">${parts.filter((r) => r[1] > 0).map((r) => `<i style="width:${Math.max(0.6, (r[1] / max) * 100)}%;background:${r[2]}"></i>`).join('')}</div>
      ${rows.map((r) => `<div class="crow"><span class="sq" style="background:${r[2]}"></span><span class="grow">${r[0]}</span><span class="n">${kTok(r[1])}</span><span class="p">${((r[1] / max) * 100).toFixed(1)}%</span></div>`).join('')}
      ${other ? `<p class="muted" style="margin:10px 0 0">From ${esc(nameFor(c.account))}. ${esc(nameOf(p))} hasn't replied yet.</p>` : ''}
      ${pc >= 80 ? '<p class="muted" style="margin:10px 0 0">Nearly full. Start a new chat soon, or the oldest parts get forgotten.</p>' : ''}
    </div>`;
  }
  function outputsSection(x) {
    if (!x) return '';
    const map = new Map();
    for (const m of x.messages || []) filesFrom(m.steps, map);
    filesFrom(x.steps, map);
    const pics = (x.messages || []).flatMap((m) => m.images || []);
    if (!map.size) return '';
    return `<div class="psec"><h5>Files changed<span class="h5n">${map.size}</span></h5>
      ${[...map].map(([f, v]) => `<div class="orow">${I.file}<span class="grow" title="${esc(f)}">${esc(v.name || f)}</span>${diffTag(v.add, v.del) || `<small>${v.verb === 'Deleting' ? 'deleted' : v.verb === 'Writing' ? 'new' : 'edited'}</small>`}</div>`).join('')}
    </div>`;
  }
  // Tabs the agent in this chat is working on right now (claimed by it, or its Chat-mode tab).
  function workingTabs(x) {
    if (!S.chrome?.connected) return [];
    const who = x ? x.account : null;
    return S.tabs.filter((t) => (who ? t.owner === who || (t.collaborators || []).includes(who) : t.owner));
  }
  function chromeSection(x) {
    const list = workingTabs(x);
    if (!list.length) { S.shotTab = null; return ''; }
    if (!S.shotTab || !list.some((t) => t.tab_id === S.shotTab)) S.shotTab = list[0].tab_id;
    const row = (t) => {
      let host = ''; try { host = new URL(t.url).hostname.replace(/^www\./, ''); } catch {}
      const op = profile(t.owner);
      return `<div class="tabrow${t.tab_id === S.shotTab ? ' on' : ''}" data-shot="${esc(t.tab_id)}"><img class="fav" src="https://www.google.com/s2/favicons?domain=${esc(host)}&sz=32" alt="" /><span class="tt"><b>${esc(t.title)}</b><small>${t.owner ? `<span style="color:${colorOf(op)}">${esc(nameFor(t.owner))}</span> · ` : ''}${esc(host)}</small></span></div>`;
    };
    const cur = list.find((t) => t.tab_id === S.shotTab);
    return `<div class="psec live-sec"><div class="live-h"><span class="live-dot"></span>Live in Chrome<span class="live-t">${esc(cur?.title || '')}</span></div>
      ${cur?.owner ? `<div class="live-who">${avId(cur.owner, 'xs')}<span><b style="color:${colorOf(profile(cur.owner))}">${esc(nameFor(cur.owner))}</b> is using this tab${(cur.collaborators || []).filter((c) => c !== cur.owner).length ? ` with ${(cur.collaborators || []).filter((c) => c !== cur.owner).map((c) => esc(nameFor(c))).join(', ')}` : ''}</span></div>` : ''}
      <div class="shot" id="shot"><img id="shot-img" alt="" />
        <span class="shot-acts"><button data-shot-big type="button" title="Make bigger">${I.expand}</button><button data-focus-tab="${esc(S.shotTab)}" type="button" title="Go to this tab in Chrome">${I.ext}</button></span></div>
      ${list.length > 1 ? `<div class="tablist">${list.map(row).join('')}</div>` : ''}
    </div>`;
  }
  // Tab activity: one block per agent per page, newest first, repeated actions folded into one line.
  function activitySection(x) {
    if (!S.chrome?.connected) return '';
    const mine = S.changes.filter((c) => !x || c.who === x.account).slice(0, 60);
    if (!mine.length) return '';
    const shut = !store.get('actOpen', false);
    const head = `<h5><button class="conn-fold" data-act-fold type="button" aria-expanded="${!shut}">Tab activity<span class="h5n">${mine.length}</span>${I.down}</button>${shut ? '' : '<button class="link-btn" data-clear-changes type="button">Clear</button>'}</h5>`;
    if (shut) return `<div class="psec conn-sec act-sec shut">${head}</div>`;
    const hostOf = (u) => { try { const h = new URL(u).hostname.replace(/^www./, ''); return h || u; } catch { return u || ''; } };
    const groups = [];
    for (const c of mine) {
      const key = c.who + '|' + hostOf(c.url);
      let g = groups.find((y) => y.key === key);
      if (!g) { if (groups.length >= 4) break; g = { key, who: c.who, url: c.url, title: c.title, time: c.time, acts: [] }; groups.push(g); }
      if (!g.title && c.title) g.title = c.title;
      const last = g.acts.at(-1);
      if (last && last.text === c.text) last.n++; else if (g.acts.length < 3) g.acts.push({ text: c.text, n: 1 }); else g.more = (g.more || 0) + 1;
    }
    const html = groups.map((g) => {
      const p = profile(g.who);
      const site = hostOf(g.url);
      return `<div class="ta-g"><div class="ta-h">${avId(g.who, 'xs')}<span class="ta-who" style="color:${colorOf(p)}">${esc(nameFor(g.who))}</span><span class="ta-w">${esc(ago(g.time))}</span></div>
        ${site ? `<div class="ta-site" title="${esc(g.url)}"><b>${esc(g.title || site)}</b>${g.title ? `<small>${esc(site)}</small>` : ''}</div>` : ''}
        <ol class="ta-l">${g.acts.map((a) => `<li>${esc(a.text)}${a.n > 1 ? `<em>×${a.n}</em>` : ''}</li>`).join('')}${g.more ? `<li class="ta-more">+${g.more} more</li>` : ''}</ol></div>`;
    }).join('');
    return `<div class="psec conn-sec act-sec">${head}<div class="ta">${html}</div></div>`;
  }

  // Every picture in this chat (yours and the agents'), newest first, 9 to a page.
  function mediaSection(msgs) {
    const pics = (msgs || []).flatMap((m) => (m.images || []).map((i) => ({ ...i, from: m.from || m.account || (m.role === 'user' ? 'me' : '') }))).reverse();
    if (!pics.length) return '';
    const per = 9, pages = Math.ceil(pics.length / per);
    const pg = Math.min(S.mediaPage, pages - 1);
    const show = pics.slice(pg * per, pg * per + per);
    return `<div class="psec"><h5>Media<span class="h5n">${pics.length}</span>${pages > 1 ? `<span class="pager"><button data-mpage="-1" type="button" ${pg ? '' : 'disabled'}>${I.left}</button><span>${pg + 1} / ${pages}</span><button data-mpage="1" type="button" ${pg < pages - 1 ? '' : 'disabled'}>${I.right}</button></span>` : ''}</h5>
      <div class="mgrid">${show.map((i) => `<button class="mtile" data-zoom="/media/${esc(i.id)}" type="button" title="${esc(i.name || '')}"><img src="/media/${esc(i.id)}" alt="" loading="lazy" /></button>`).join('')}</div></div>`;
  }
  const panelSkel = () => `<div class="psk">${[0, 1, 2].map((i) => `<div class="psk-sec" style="--d:${i * 80}ms"><span class="sk" style="width:38%;height:10px"></span><span class="sk" style="width:92%"></span><span class="sk" style="width:76%"></span><span class="sk" style="width:84%"></span></div>`).join('')}</div>`;
  // Connectors: the plugins (MCP servers) this chat's agent can use, like Claude and Codex show.
  function connSection(x) {
    const id = x?.account || pick().account;
    const p = profile(id);
    if (!p) return '';
    const shut = !store.get('connOpen', false);
    if (!S.plugins && !shut) { if (!S.plugLoading && Date.now() - (S.plugFailAt || 0) > 20000) { S.plugLoading = true; loadPlugins(true).finally(() => { S.plugLoading = false; if (S.plugins) renderPanel(); }); } return `<div class="psec conn-sec"><h5><button class="conn-fold" data-conn-fold type="button">Connectors${I.down}</button></h5><div class="psk-sec"><span class="sk" style="width:70%"></span><span class="sk" style="width:55%"></span></div></div>`; }
    const on = (S.plugins || []).filter((c) => (c.installedOn || []).includes(id));
    return `<div class="psec conn-sec${shut ? ' shut' : ''}"><h5><button class="conn-fold" data-conn-fold type="button" aria-expanded="${!shut}">Connectors${S.plugins ? `<span class="h5n">${on.length}</span>` : ''}${I.down}</button><button class="link-btn" data-acct="plugins" type="button">Manage</button></h5>
      ${shut ? '' : on.length ? `<div class="conn">${on.slice(0, 12).map((c) => `<div class="conn-r">${plugLogo(c)}<span class="conn-n">${esc(c.name)}</span><span class="conn-on">On</span></div>`).join('')}</div>`
        : `<p class="conn-none">${esc(nameOf(p))} has no connectors yet. <button class="link" data-acct="plugins" type="button">Add one</button></p>`}</div>`;
  }
  /* ---------- right panel: one window, tools along the top ---------- */
  const PTOOLS = [['details', 'Details', I.info], ['browser', 'Browser', I.globe], ['terminal', 'Terminal', I.term], ['files', 'Files', I.folder]];
  // The Browser (and code preview) only shows when an agent opens a page for you; leave it and it hides again.
  const visTools = () => PTOOLS.filter((t) => t[0] !== 'browser' || S.ptool === 'browser');
  const DEVICES = [['fill', 'Fit panel', I.fill, 0, 0], ['laptop', 'Laptop 1280', I.laptop, 1280, 800], ['tablet', 'Tablet 820', I.tablet, 820, 1180], ['phone', 'Phone 390', I.phone, 390, 844]];
  // The Browser tab keeps its own, wider size (agents can set it); the other tabs share the normal size.
  const pwKey = () => (S.ptool === 'browser' ? 'pwB' : 'pw');
  function panelWidth() { const def = S.ptool === 'browser' ? Math.round(window.innerWidth * 0.5) : 360; return Math.max(300, Math.min(window.innerWidth - 420, Number(store.get(pwKey(), def)) || def)); }
  // The side panel belongs to a chat: with no chat open it stays away, so the page is cleaner.
  const inChat = () => (S.view === 'chat' && Boolean(S.curId)) || (S.view === 'group' && Boolean(S.groupId));
  const panelShown = () => store.get('panel', false) && inChat() && !S.panelHold;
  function renderPanel() {
    const open = panelShown();
    const panel = $('panel');
    panel.classList.toggle('closed', !open);
    $('toggle-panel').classList.toggle('on', open);
    $('toggle-panel').classList.toggle('hidden', !inChat());
    panel.style.setProperty('--pw', panelWidth() + 'px');
    if (!open) { syncBrowser(); return; }
    if (panel.__mode !== 'p3') {
      panel.__mode = 'p3';
      panel.innerHTML = `<div class="pgrab" id="pgrab" title="Drag to resize"></div><div class="ptools" id="ptools" role="tablist"></div>
        <div class="pt" id="pt-details"><div class="pbody" id="pbody"></div></div>
        <div class="pt" id="pt-browser"></div><div class="pt" id="pt-preview"></div><div class="pt" id="pt-terminal"></div><div class="pt" id="pt-files"></div>`;
    }
    const tool = S.ptool;
    panel.dataset.tool = tool;
    panel.style.setProperty('--pw', panelWidth() + 'px');
    put($('ptools'), visTools().map(([k, label, ic], i) => `<button class="ptool${k === tool ? ' on' : ''}" data-ptool="${k}" type="button" role="tab" aria-selected="${k === tool}" aria-label="${label}" title="${label} (Ctrl ${i + 1})">${ic}</button>`).join(''));
    for (const [k] of PTOOLS) $('pt-' + k).classList.toggle('on', k === tool);
    if (tool === 'details') {
      const pkey = S.view + ':' + (S.view === 'group' ? S.groupId : S.curId || '');
      const ready_ = S.view === 'group' ? S.group : S.view !== 'chat' || !S.curId || S.cur;
      if (!ready_) { panel.__for = null; put($('pbody'), panelSkel()); syncBrowser(); return; }
      if (panel.__for !== pkey) {
        panel.__for = pkey; put($('pbody'), panelSkel()); clearTimeout(panel.__t);
        panel.__t = setTimeout(() => { if (panel.__for === pkey) renderPanel(); }, 120);
        syncBrowser(); return;
      }
      const x = S.view === 'chat' ? S.cur : null;
      const g = S.view === 'group' ? S.group : null;
      const html = g ? groupPanel(g) + mediaSection(g.messages) + chromeSection(null) + activitySection(null)
        : (S.view === 'chat' ? envSection(x) : '') + connSection(x) + ctxSection(x) + mediaSection(x?.messages) + outputsSection(x) + chromeSection(x) + activitySection(x);
      put($('pbody'), html);
    } else if (tool === 'browser') renderBrowserTool();
    else if (tool === 'terminal') renderTermTool();
    else if (tool === 'files') renderFilesTool();
    syncBrowser();
  }
  function setTool(k) {
    if (!PTOOLS.some((t) => t[0] === k)) return;
    S.ptool = k; store.set('ptool', k);
    if (!store.get('panel', false)) store.set('panel', true);
    renderPanel();
  }
  // Drag the left edge of the panel to make it wider or narrower.
  document.addEventListener('pointerdown', (e) => {
    if (e.target.id !== 'pgrab') return;
    e.preventDefault();
    const panel = $('panel');
    panel.classList.add('sizing'); document.body.classList.add('col-resize');
    const move = (ev) => { const w = Math.max(300, Math.min(window.innerWidth - 420, window.innerWidth - ev.clientX)); panel.style.setProperty('--pw', w + 'px'); store.set(pwKey(), w); syncBrowser(); };
    const up = () => { panel.classList.remove('sizing'); document.body.classList.remove('col-resize'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); renderPanel(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });

  /* ---------- Browser tool: a real browser inside the app (a second WebView2 the app window lays over this box) ---------- */
  S.br = { url: store.get('brUrl', 'https://www.google.com'), title: '', loading: false, canBack: false, canFwd: false, device: 'fill' };
  function renderBrowserTool() {
    const b = S.br;
    const host = $('pt-browser');
    if (!NATIVE) { renderPreviewTool(); return; }
    if (!S.pv.scanned) { S.pv.scanned = true; loadPorts().then(() => S.ptool === 'browser' && renderBrowserTool()); }
    put(host, `<div class="addr">
        <button class="ab" data-br="back" type="button" title="Back"${b.canBack ? '' : ' disabled'}>${I.left}</button>
        <button class="ab" data-br="forward" type="button" title="Forward"${b.canFwd ? '' : ' disabled'}>${I.right}</button>
        <button class="ab" data-br="reload" type="button" title="Reload">${b.loading ? I.x : I.reload}</button>
        <label class="url">${b.loading ? '<span class="tspin"></span>' : I.globe}<input id="br-url" value="${esc(b.url)}" spellcheck="false" autocomplete="off" aria-label="Address" /></label>
        <button class="ab" data-br-ext type="button" title="Open in Chrome">${I.ext}</button>
        <button class="ab" data-br-menu type="button" title="Browser options">${I.more}</button>
        <button class="ab" data-ptool="details" type="button" title="Close the browser">${I.x}</button>
      </div>
      ${S.br.agent ? `<div class="br-agent">${av(profile(S.br.agent), 'xs')}<span>${esc(nameFor(S.br.agent))} is showing you this page</span></div>` : ''}<div class="brview" id="brview"><div class="br-hint">${b.loading ? 'Loading…' : ''}</div></div>`);
    const u = $('br-url'); if (u && document.activeElement !== u) u.value = b.url;
  }
  let brShown = '';
  function syncBrowser() {
    if (!NATIVE) return;
    const view = $('brview');
    const menuOpen = !$('menu').classList.contains('hidden');
    const modalOpen = !$('modal').classList.contains('hidden');
    let show = panelShown() && S.ptool === 'browser' && view && !modalOpen && !document.hidden && !$('cmdk')?.classList.contains('on');
    let r = show ? view.getBoundingClientRect() : null;
    if (show && menuOpen) { const m = $('menu').getBoundingClientRect(); if (m.right > r.left && m.left < r.right && m.bottom > r.top && m.top < r.bottom) show = false; }
    if (show && (r.width < 40 || r.height < 40)) show = false;
    const dev = DEVICES.find((d) => d[0] === S.br.device) || DEVICES[0];
    const msg = show ? { op: 'show', x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), deviceW: dev[3], deviceH: dev[4], mobile: dev[0] === 'phone' || dev[0] === 'tablet', url: S.br.url } : { op: 'hide' };
    const key = JSON.stringify({ ...msg, url: '' });
    if (key === brShown) return;
    brShown = key;
    nativeSend('browser', msg);
  }
  window.addEventListener('resize', () => requestAnimationFrame(syncBrowser));
  document.addEventListener('visibilitychange', syncBrowser);
  // The panel and sidebar slide; keep the browser glued to its box while they move.
  let glueUntil = 0;
  function glue(ms = 420) { const start = !glueUntil || glueUntil < Date.now(); glueUntil = Date.now() + ms; if (start) { const f = () => { syncBrowser(); if (Date.now() < glueUntil) requestAnimationFrame(f); else glueUntil = 0; }; requestAnimationFrame(f); } }
  function browserMsg(m) {
    Object.assign(S.br, { url: m.url ?? S.br.url, title: m.title ?? S.br.title, loading: Boolean(m.loading), canBack: Boolean(m.canBack), canFwd: Boolean(m.canFwd) });
    store.set('brUrl', S.br.url);
    if (S.ptool === 'browser') renderBrowserTool();
  }
  function goUrl(raw) {
    let u = String(raw || '').trim();
    if (!u) return;
    if (/^localhost(:\d+)?/i.test(u) || /^127\.0\.0\.1/.test(u)) u = 'http://' + u;
    else if (!/^[a-z]+:\/\//i.test(u)) u = /\s/.test(u) || !/\.[a-z]{2,}/i.test(u) ? 'https://www.google.com/search?q=' + encodeURIComponent(u) : 'https://' + u;
    S.br.url = u; store.set('brUrl', u);
    nativeSend('browser', { op: 'navigate', url: u });
    renderBrowserTool();
  }
  async function importFromChrome() {
    try {
      toast('Copying sign-ins and history from Chrome…');
      const r = await api('/api/browser/import', {});
      toast(`Done. ${r.cookies} sign-in cookies${r.history ? ` and ${r.history} history items` : ''} copied. Passwords stay in Chrome.`);
      nativeSend('browser', { op: 'reload' });
    } catch (e) { toast(e.message, true); }
  }

  /* ---------- Preview tool: see what agents build, at any screen size ---------- */
  S.pv = { url: store.get('pvUrl', ''), device: 'fill', ports: [], n: 0 };
  async function loadPorts() { try { S.pv.ports = (await api('/api/preview/ports')).ports || []; } catch { S.pv.ports = []; } }
  function renderPreviewTool() {
    const v = S.pv;
    const host = $('pt-browser');
    const dev = DEVICES.find((d) => d[0] === v.device) || DEVICES[0];
    const picks = [...v.ports.map((p) => ({ label: 'localhost:' + p.port, url: 'http://localhost:' + p.port + '/' })), ...S.projects.filter((p) => projFolders(p).length).slice(0, 6).map((p) => ({ label: p.name, proj: p.id }))];
    if (!host.__built) {
      host.__built = true;
      host.innerHTML = `<div class="addr"><button class="ab" data-pv-reload type="button" title="Reload">${I.reload}</button><label class="url">${I.eye}<input id="pv-url" spellcheck="false" autocomplete="off" placeholder="localhost:5173 or a file from Files" aria-label="Preview address" /></label><button class="ab" data-pv-ext type="button" title="Open in a new window">${I.ext}</button></div>
        <div class="pv-picks" id="pv-picks"></div><div class="pvstage" id="pvstage"><iframe id="pv-frame" title="Preview" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"></iframe><div class="tool-empty" id="pv-empty">${I.eye}<b>Nothing to preview yet</b><p>Pick a running site above, or open an HTML file from Files.</p></div></div>`;
      loadPorts().then(renderPreviewTool);
    }
    put($('pv-picks'), pvPicks());
    const u = $('pv-url'); if (u && document.activeElement !== u) u.value = v.url;
    const f = $('pv-frame');
    $('pv-empty').classList.toggle('hidden', Boolean(v.url));
    f.classList.toggle('hidden', !v.url);
    if (v.url && f.dataset.src !== v.url + '#' + v.n) { f.dataset.src = v.url + '#' + v.n; f.src = v.url; }
    fitPreview();
  }
  // Quick links shared by the browser: sites running on this PC (what agents build) and project folders.
  function pvPicks() {
    const picks = [...S.pv.ports.map((p) => ({ label: p.title ? p.title.slice(0, 28) : 'localhost:' + p.port, title: 'localhost:' + p.port, url: 'http://localhost:' + p.port + '/' })), ...S.projects.filter((p) => projFolders(p).length).slice(0, 6).map((p) => ({ label: p.name, title: projFolders(p)[0], proj: p.id }))];
    return picks.map((p) => `<button class="chip" ${p.url ? `data-pv-go="${esc(p.url)}"` : `data-pv-proj="${esc(p.proj)}"`} type="button" title="${esc(p.title)}">${p.url ? '<span class="dot-live"></span>' : I.box}${esc(p.label)}</button>`).join('') + `<button class="chip ghost" data-pv-scan type="button" title="Look for sites running on this PC">${I.reload}${picks.length ? '' : 'Find running sites'}</button>`;
  }
  function fitPreview() {
    const st = $('pvstage'), f = $('pv-frame');
    if (!st || !f) return;
    const dev = DEVICES.find((d) => d[0] === S.pv.device) || DEVICES[0];
    if (!dev[3]) { f.style.cssText = 'width:100%;height:100%;transform:none'; return; }
    const W = st.clientWidth - 24, H = st.clientHeight - 24;
    const sc = Math.min(1, W / dev[3], H / dev[4]);
    f.style.cssText = `width:${dev[3]}px;height:${dev[4]}px;transform:scale(${sc});transform-origin:top center;margin:12px auto 0;`;
  }
  new ResizeObserver(() => { fitPreview(); syncBrowser(); }).observe(document.body);
  function previewGo(u) {
    u = String(u || '').trim();
    if (!u) return;
    if (/^localhost|^127\./i.test(u)) u = 'http://' + u;
    S.pv.url = u; S.pv.n++; store.set('pvUrl', u);
    if (NATIVE) { S.br.url = u.startsWith('/') ? location.origin + u : u; store.set('brUrl', S.br.url); nativeSend('browser', { op: 'navigate', url: S.br.url }); }
    setTool('browser');
  }
  async function previewPath(p) {
    try { const r = await api('/api/preview/open', { path: p }); previewGo(r.url); } catch (e) { toast(e.message, true); }
  }

  /* ---------- Terminal tool: a real PowerShell, plus what the agent is running ---------- */
  // Terminal: several PowerShell tabs plus a read-only feed of the commands agents run. S.term is the tab in front.
  const newTermTab = (n) => ({ id: null, seq: 0, lines: [], cwd: '', alive: false, hist: store.get('termHist', []), hi: -1, view: 'shell', n });
  S.termTabs = [newTermTab(1)];
  S.term = S.termTabs[0];
  S.termFont = store.get('termFont', 13);
  async function termEnsure() {
    if (S.term.id && S.term.alive) return;
    const cwd = projFolders(projectById(pick().project))[0] || S.cur?.cwd || '';
    // One start at a time per tab, so opening the tab and typing fast never makes two shells.
    const tb = S.term;
    if (tb.starting) return tb.starting;
    tb.starting = api('/api/term/start', { cwd }).then((r) => { Object.assign(tb, { id: r.id, seq: 0, lines: [], alive: true }); termPoll(); }).catch((e) => toast(e.message, true)).finally(() => { tb.starting = null; });
    return tb.starting;
  }
  let termTimer = null;
  async function termPoll() {
    clearTimeout(termTimer);
    if (!S.term.id) return;
    try {
      const r = await api(`/api/term/read?id=${S.term.id}&since=${S.term.seq}`);
      if (r.gone) { S.term.alive = false; S.term.id = null; }
      else {
        if (r.out.length) { S.term.lines.push(...r.out); S.term.seq = r.seq; if (S.term.lines.length > 2500) S.term.lines.splice(0, S.term.lines.length - 2500); }
        S.term.cwd = r.cwd; S.term.alive = r.alive;
        if (r.out.length && S.ptool === 'terminal') drawTerm();
      }
    } catch {}
    termTimer = setTimeout(termPoll, S.ptool === 'terminal' && store.get('panel', false) ? 350 : 2000);
  }
  function termHtml() {
    // A command right after a prompt sits on the prompt line, like a real terminal.
    const L = S.term.lines;
    return L.map((l, i) => {
      if (l.kind === 'prompt' && L[i + 1]?.kind === 'cmd') return `<div class="tx-pr"><span class="tx-ps">PS</span><span class="tp">${esc(l.cwd || '')}</span><span class="tx-car">❯</span><span class="tc">${esc(L[i + 1].text)}</span></div>`;
      if (l.kind === 'cmd' && L[i - 1]?.kind === 'prompt') return '';
      if (l.kind === 'prompt') return `<div class="tx-pr"><span class="tx-ps">PS</span><span class="tp">${esc(l.cwd || '')}</span><span class="tx-car">❯</span></div>`;
      if (l.kind === 'cmd') return `<div class="tc">${esc(l.text)}</div>`;
      const t = l.text.replace(/^\n/, '');
      return t ? `<span class="t-${l.kind}">${esc(t)}</span>` : '';
    }).join('');
  }
  function agentFeed() {
    const x = S.view === 'chat' ? S.cur : null;
    const rows = [];
    for (const m of x?.messages || []) for (const s of m.steps || []) { const t = stepText(s); if (/^Running /.test(t)) rows.push({ t: t.slice(8), who: m.account }); }
    for (const s of x?.steps || []) { const t = stepText(s); if (/^Running /.test(t)) rows.push({ t: t.slice(8), who: x.account, live: true }); }
    if (!rows.length) return `<div class="tool-empty sm">${I.term}<b>No commands yet</b><p>When the agent in this chat runs a command, it shows here as it happens.</p></div>`;
    return rows.slice(-200).map((r, i, a) => `<div class="af${r.live && i === a.length - 1 ? ' now' : ''}"><span class="af-who" style="color:${colorOf(profile(r.who))}">${esc(nameFor(r.who))}</span><code>${esc(r.t)}</code></div>`).join('');
  }
  function renderTermTool() {
    const host = $('pt-terminal');
    if (!host.__built) {
      host.__built = true;
      host.innerHTML = `<div class="tx-tabs" id="term-bar"></div><div class="tx-tools" id="term-tools"></div><div class="term" id="term-out" tabindex="0"></div><div class="term-in" id="term-in-row"><span class="tx-ps">PS</span><span class="tp" id="term-cwd"></span><span class="tx-car">❯</span><input id="term-in" spellcheck="false" autocomplete="off" aria-label="Command" placeholder="Type a command, Enter to run · ↑ ↓ history · Ctrl L clear" /></div>`;
    }
    host.style.setProperty('--tf', S.termFont + 'px');
    const agentOn = S.termAgent;
    put($('term-bar'), S.termTabs.map((tb, i) => `<button class="tx-tab${!agentOn && tb === S.term ? ' on' : ''}" data-term-tab="${i}" type="button"><span class="tx-dot${tb.alive ? ' live' : ''}"></span>PowerShell${S.termTabs.length > 1 ? ' ' + tb.n : ''}${S.termTabs.length > 1 ? `<i data-term-close="${i}" title="Close">${I.x}</i>` : ''}</button>`).join('')
      + `<button class="tx-add" data-term-new type="button" title="New terminal">${I.plus}</button><span class="grow"></span><button class="tx-tab agent${agentOn ? ' on' : ''}" data-term-agent type="button">Agent commands</button>`);
    put($('term-tools'), agentOn ? `<span class="tx-path">Commands the agent in this chat runs, as they happen</span>`
      : `<span class="tx-path" title="${esc(S.term.cwd || '')}">${I.folder}${esc(S.term.cwd || 'Starting…')}</span><span class="grow"></span>
        <button class="ab" data-term-cd type="button" title="Go to the chat's project folder">${I.box}</button>
        <button class="ab" data-term-font="-1" type="button" title="Smaller text">A−</button><button class="ab" data-term-font="1" type="button" title="Bigger text">A+</button>
        <button class="ab" data-term-copy type="button" title="Copy everything">${I.copy}</button><button class="ab" data-term-clear type="button" title="Clear (Ctrl L)">${I.trash}</button><button class="ab" data-term-stop type="button" title="Stop what's running (Ctrl C)">${I.stop}</button>`);
    $('term-in-row').classList.toggle('hidden', Boolean(agentOn));
    if (!agentOn) { termEnsure(); drawTerm(); } else put($('term-out'), agentFeed());
  }
  function drawTerm() {
    const o = $('term-out');
    if (!o || S.termAgent) return;
    const near = o.scrollHeight - o.scrollTop - o.clientHeight < 60;
    o.innerHTML = termHtml(); o.__h = null;
    if (near) o.scrollTop = o.scrollHeight;
    const c = $('term-cwd'); if (c) c.textContent = S.term.cwd || '';
  }
  async function termSend(text) {
    await termEnsure();
    if (text.trim()) { S.term.hist = [...S.term.hist.filter((h) => h !== text), text].slice(-60); store.set('termHist', S.term.hist); }
    S.term.hi = -1;
    if (text.trim() === 'cls' || text.trim() === 'clear') { S.term.lines = []; drawTerm(); }
    try { await api('/api/term/write', { id: S.term.id, text }); } catch (e) { toast(e.message, true); S.term.alive = false; }
    termPoll();
  }

  /* ---------- Files tool: browse project folders, read code, preview pages ---------- */
  S.fs = { roots: [], path: store.get('fsPath', ''), list: null, file: null, hidden: false };
  async function fsLoad(p) {
    try {
      if (!S.fs.roots.length) S.fs.roots = (await api('/api/fs/roots')).roots || [];
      const target = p || S.fs.path || S.fs.roots.find((r) => r.kind === 'project')?.path || S.fs.roots[0]?.path;
      if (!target) { S.fs.list = { items: [] }; return; }
      S.fs.list = await api('/api/fs/list?path=' + encodeURIComponent(target) + (S.fs.hidden ? '&all=1' : ''));
      S.fs.path = S.fs.list.path; store.set('fsPath', S.fs.path);
    } catch (e) { S.fs.list = { error: e.message, items: [] }; if (p !== '') { S.fs.path = ''; } }
  }
  const extOf = (n) => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  function fileIcon(it) { return it.dir ? I.folder : /^(png|jpe?g|gif|webp|svg|ico)$/.test(extOf(it.name)) ? I.eye : /^(js|mjs|cjs|ts|tsx|jsx|css|html?|json|py|ps1|cs|xaml|kt|java|php|sh|bat|cmd|md|yml|yaml|toml|xml)$/.test(extOf(it.name)) ? I.code : I.file; }
  function crumbs(p) {
    const root = S.fs.roots.find((r) => p.toLowerCase().startsWith(r.path.toLowerCase())) || { path: p, label: p };
    const rest = p.slice(root.path.length).split(/[\\/]/).filter(Boolean);
    let acc = root.path;
    const out = [`<button data-fs-go="${esc(root.path)}" type="button">${esc(root.label)}</button>`];
    for (const part of rest) { acc = acc.replace(/[\\/]+$/, '') + '\\' + part; out.push(`<span>/</span><button data-fs-go="${esc(acc)}" type="button">${esc(part)}</button>`); }
    return out.join('');
  }
  function codeView(f) {
    if (f.kind === 'image') return `<div class="fv-img"><img src="${esc(f.raw)}" alt="" /></div>`;
    if (f.kind === 'media') return `<div class="tool-empty sm">${I.file}<b>${esc(f.path.split('\\').pop())}</b><p><a href="#" data-url="${esc(location.origin + f.raw)}">Open it</a></p></div>`;
    if (f.kind === 'binary') return `<div class="tool-empty sm">${I.file}<b>Can't show this file</b><p>It isn't text or a picture.</p></div>`;
    const lines = f.text.split(/\r?\n/);
    const shown = lines.slice(0, 4000);
    return `<pre class="code"><code>${shown.map((l, i) => `<span class="ln">${i + 1}</span>${esc(l) || ' '}`).join('\n')}</code></pre>${lines.length > 4000 || f.cut ? '<p class="muted sm" style="padding:8px 12px">Only the start of this file is shown.</p>' : ''}`;
  }
  function renderFilesTool() {
    const host = $('pt-files');
    if (!S.fs.list) { put(host, `<div class="fs-skel">${skelRows(7)}</div>`); fsLoad().then(() => S.ptool === 'files' && renderFilesTool()); return; }
    const L = S.fs.list;
    const f = S.fs.file;
    if (f) {
      const name = f.path.split('\\').pop();
      put(host, `<div class="fv-head"><button class="ab" data-fs-back type="button" title="Back to the folder">${I.left}</button><span class="fv-name" title="${esc(f.path)}">${fileIcon({ name })}<b>${esc(name)}</b><small>${esc(fmtSize(f.size))}</small></span><span class="grow"></span>
        ${f.html || f.kind === 'image' ? `<button class="ab" data-fs-preview type="button" title="Preview">${I.eye}</button>` : ''}
        <button class="ab" data-fs-attach="${esc(f.path)}" type="button" title="Attach to the chat">${I.clip}</button><button class="ab" data-fs-copy type="button" title="Copy path">${I.copy}</button></div><div class="fv-body">${codeView(f)}</div>`);
      return;
    }
    const rootOpts = S.fs.roots.map((r) => `<button class="mi${L.path && L.path.toLowerCase().startsWith(r.path.toLowerCase()) ? ' on' : ''}" data-fs-root="${esc(r.path)}" type="button"><span class="ml"><b>${esc(r.label)}</b><small>${esc(r.path)}</small></span>${I.tick}</button>`).join('');
    S.fs.rootMenu = rootOpts;
    put(host, `<div class="fs-head"><button class="ctl-btn" data-fs-roots type="button">${I.box}<span class="lbl">${esc((S.fs.roots.find((r) => L.path?.toLowerCase().startsWith(r.path.toLowerCase())) || {}).label || 'Pick a folder')}</span>${I.down}</button><span class="grow"></span>
        <button class="ab${S.fs.hidden ? ' on' : ''}" data-fs-hidden type="button" title="${S.fs.hidden ? 'Hide' : 'Show'} hidden files">${I.eye}</button><button class="ab" data-fs-refresh type="button" title="Refresh">${I.reload}</button></div>
      ${L.path ? `<div class="crumbs">${crumbs(L.path)}</div>` : ''}
      <div class="fs-list">${L.error ? `<p class="muted" style="padding:12px">${esc(L.error)}</p>` : ''}${L.parent ? `<button class="fs-row up" data-fs-go="${esc(L.parent)}" type="button">${I.up}<span>Up a folder</span></button>` : ''}
      ${L.items.map((it) => `<button class="fs-row" ${it.dir ? `data-fs-go="${esc(L.path.replace(/[\\/]+$/, '') + '\\' + it.name)}"` : `data-fs-open="${esc(L.path.replace(/[\\/]+$/, '') + '\\' + it.name)}"`} type="button">${fileIcon(it)}<span class="fs-n">${esc(it.name)}</span>${it.dir ? '' : `<small>${esc(fmtSize(it.size))}</small>`}</button>`).join('') || (L.error ? '' : '<p class="muted" style="padding:12px">This folder is empty.</p>')}</div>`);
  }
  async function filesClick(t, e) {
    let el;
    if ((el = t('[data-fs-go]'))) { S.fs.file = null; await fsLoad(el.dataset.fsGo); renderFilesTool(); return true; }
    if ((el = t('[data-fs-open]'))) { try { S.fs.file = await api('/api/fs/read?path=' + encodeURIComponent(el.dataset.fsOpen)); } catch (er) { toast(er.message, true); } renderFilesTool(); return true; }
    if (t('[data-fs-back]')) { S.fs.file = null; renderFilesTool(); return true; }
    if (t('[data-fs-refresh]')) { S.fs.roots = []; await fsLoad(S.fs.path); renderFilesTool(); return true; }
    if (t('[data-fs-hidden]')) { S.fs.hidden = !S.fs.hidden; await fsLoad(S.fs.path); renderFilesTool(); return true; }
    if ((el = t('[data-fs-roots]'))) { $('menu').classList.remove('hidden'); openMenu(el, `<div class="mh">Folders</div>${S.fs.rootMenu || ''}`); return true; }
    if ((el = t('[data-fs-root]'))) { closeMenu(); S.fs.file = null; await fsLoad(el.dataset.fsRoot); renderFilesTool(); return true; }
    if (t('[data-fs-preview]')) { const f = S.fs.file; if (f?.html) previewPath(f.path); else if (f?.raw) previewGo(f.raw); return true; }
    if (t('[data-fs-copy]')) { copyText(S.fs.file?.path || ''); return true; }
    if ((el = t('[data-fs-attach]'))) { const p = el.dataset.fsAttach; S.attach.push({ path: p, name: p.split('\\').pop() }); toast('Attached to your next message.'); render(); return true; }
    return false;
  }
  function panelClick(t) {
    let el;
    if ((el = t('[data-ptool]'))) { setTool(el.dataset.ptool); return true; }
    if (t('[data-panel-close]')) { store.set('panel', false); renderPanel(); glue(); return true; }
    if ((el = t('[data-br]'))) { nativeSend('browser', { op: el.dataset.br === 'reload' && S.br.loading ? 'stop' : el.dataset.br }); return true; }
    if ((el = t('[data-br-menu]'))) {
      $('menu').classList.remove('hidden');
      openMenu(el, `<div class="mh">Browser</div>
        <button class="mi" data-br-import type="button"><span class="ml"><b>Import from Chrome</b><small>Copies your sign-ins (cookies) and history, so sites know you. Passwords stay in Chrome.</small></span></button>
        <button class="mi" data-br-agents type="button"><span class="ml"><b>${S.hubSettings.agentBrowser === 'builtin' ? 'Agents use this browser' : 'Let agents use this browser'}</b><small>${S.hubSettings.agentBrowser === 'builtin' ? 'Switch back to your Chrome' : 'Faster than your Chrome, and they can test phone and tablet sizes'}</small></span></button>
        ${S.pv.ports.length ? `<div class="sep"></div><div class="mh">Running on this PC</div>${S.pv.ports.map((p) => `<button class="mi" data-pv-go="http://localhost:${p.port}/" type="button"><span class="ml"><b>${esc(p.title ? p.title.slice(0, 40) : 'localhost:' + p.port)}</b><small>localhost:${p.port}</small></span></button>`).join('')}` : ''}
        <button class="mi" data-pv-scan type="button"><span class="ml"><b>Find sites running on this PC</b></span></button>`);
      syncBrowser();
      return true;
    }
    if (t('[data-br-import]')) { closeMenu(); importFromChrome(); return true; }
    if (t('[data-br-ext]')) { closeMenu(); openUrl(S.br.url); return true; }
    if (t('[data-pv-reload]')) { S.pv.n++; renderPreviewTool(); return true; }
    if ((el = t('[data-pv-go]'))) { closeMenu(); if (NATIVE) goUrl(el.dataset.pvGo); else previewGo(el.dataset.pvGo); return true; }
    if ((el = t('[data-pv-proj]'))) { const p = projectById(el.dataset.pvProj); if (p) previewPath(projFolders(p)[0]); return true; }
    if (t('[data-pv-scan]')) { closeMenu(); loadPorts().then(() => { renderBrowserTool(); toast(S.pv.ports.length ? `Found ${S.pv.ports.length} site${S.pv.ports.length > 1 ? 's' : ''}. They're in the ⋯ menu.` : 'No sites running on this PC.'); }); return true; }
    if (t('[data-pv-ext]')) { const u = S.pv.url; if (u) window.open(u.startsWith('/') ? location.origin + u : u, '_blank', 'noopener'); return true; }
    if ((el = t('[data-term-view]'))) { S.termAgent = el.dataset.termView === 'agent'; renderTermTool(); return true; }
    if ((el = t('[data-term-close]'))) { const i = Number(el.dataset.termClose); const tb = S.termTabs[i]; if (tb?.id) api('/api/term/stop', { id: tb.id }).catch(() => {}); S.termTabs.splice(i, 1); if (!S.termTabs.includes(S.term)) S.term = S.termTabs[Math.max(0, i - 1)]; renderTermTool(); termPoll(); return true; }
    if ((el = t('[data-term-tab]'))) { S.termAgent = false; S.term = S.termTabs[Number(el.dataset.termTab)] || S.term; S.term.seq = S.term.seq || 0; renderTermTool(); termPoll(); setTimeout(() => $('term-in')?.focus(), 20); return true; }
    if (t('[data-term-new]')) { const tb = newTermTab(Math.max(...S.termTabs.map((x) => x.n)) + 1); S.termTabs.push(tb); S.term = tb; S.termAgent = false; renderTermTool(); setTimeout(() => $('term-in')?.focus(), 20); return true; }
    if (t('[data-term-agent]')) { S.termAgent = true; renderTermTool(); return true; }
    if ((el = t('[data-term-font]'))) { S.termFont = Math.max(10, Math.min(20, S.termFont + Number(el.dataset.termFont))); store.set('termFont', S.termFont); renderTermTool(); return true; }
    if (t('[data-term-copy]')) { copyText(S.term.lines.map((l) => (l.kind === 'prompt' ? 'PS ' + (l.cwd || '') + '> ' : l.text)).join('')); return true; }
    if (t('[data-term-cd]')) { const f = projFolders(projectById(pick().project))[0] || S.cur?.cwd || ''; if (!f) { toast('This chat has no project folder.'); return true; } termSend(`Set-Location -LiteralPath '${f.replace(/'/g, "''")}'`); return true; }
    if (t('[data-term-stop]')) { if (S.term.id) api('/api/term/stop', { id: S.term.id, restart: true }).then(termPoll).catch(() => {}); return true; }
    if (t('[data-term-clear]')) { S.term.lines = []; drawTerm(); return true; }
    if (t('#term-out')) { if (!getSelection().toString()) $('term-in')?.focus(); return false; }
    return false;
  }
  document.addEventListener('keydown', (e) => {
    if (e.target.id === 'term-in') {
      if (e.key === 'Enter') { e.preventDefault(); const v = e.target.value; e.target.value = ''; termSend(v); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const h = S.term.hist; if (!h.length) return;
        S.term.hi = e.key === 'ArrowUp' ? (S.term.hi < 0 ? h.length - 1 : Math.max(0, S.term.hi - 1)) : (S.term.hi < 0 ? -1 : S.term.hi + 1);
        if (S.term.hi >= h.length) S.term.hi = -1;
        e.target.value = S.term.hi < 0 ? '' : h[S.term.hi];
      } else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); S.term.lines = []; drawTerm();
      } else if (e.key === 'c' && e.ctrlKey && !e.target.selectionEnd) { e.preventDefault(); api('/api/term/stop', { id: S.term.id, restart: true }).then(termPoll).catch(() => {}); }
    }
    if (e.target.id === 'br-url' && e.key === 'Enter') { e.preventDefault(); S.br.agent = ''; goUrl(e.target.value); e.target.blur(); }
    if (e.target.id === 'pv-url' && e.key === 'Enter') { e.preventDefault(); previewGo(e.target.value); }
  });
  // Live picture of the picked tab while the Browser tab is showing.
  async function shotLoop() {
    try {
      if (S.shotTab && !document.hidden && ((store.get('panel', false) && $('shot-img')) || $('pop-img'))) {
        const r = await api('/api/tab/shot', { tab_id: S.shotTab });
        if ($('shot-img')) $('shot-img').src = r.image;
        if ($('pop-img')) $('pop-img').src = r.image;
      }
    } catch {}
    setTimeout(shotLoop, $('shot-img') || $('pop-img') ? 700 : 1500);
  }

  // Header "Browsers" dropdown: each browser, and where it's connected (which agents use it right now).
  const BR_LOGO = { chrome: 'googlechrome', edge: 'microsoftedge', brave: 'brave', firefox: 'firefox', opera: 'opera', builtin: '' };
  function browsersHtml(list) {
    const users = (S.chromeUsers || []).map(nameFor);
    const agentsUse = S.hubSettings.agentBrowser === 'builtin' ? 'builtin' : 'chrome';
    const all = list || [{ id: 'chrome', name: 'Google Chrome', installed: true }, { id: 'builtin', name: 'AgentDock browser', installed: true }];
    if (!all.some((b) => b.id === 'opera')) all.push({ id: 'opera', name: 'Opera', soon: true });
    const row = (b) => {
      const logo = b.id === 'builtin' ? '<img src="/desktop/icon.png?v=35" alt="" class="brm-own" />' : `<img src="/desktop/brand/${BR_LOGO[b.id] || 'googlechrome'}.svg" alt="" />`;
      let st = '', tone = 'dim', act = '';
      if (b.id === 'chrome') {
        if (S.chromeLinking) { st = 'Press Allow in Chrome'; tone = 'amber'; }
        else if (S.chrome?.connected) { st = `Connected · ${S.tabs.length} tab${S.tabs.length === 1 ? '' : 's'}${users.length ? ' · ' + users.slice(0, 2).join(', ') + (users.length > 2 ? ` +${users.length - 2}` : '') + ' using it' : ''}`; tone = 'green'; act = '<button class="brm-act" data-chrome-off type="button">Disconnect</button>'; }
        else { st = 'Not connected'; act = '<button class="brm-act on" data-br-link type="button">Connect</button>'; }
      } else if (b.id === 'builtin') { st = b.linked ? 'Ready · inside AgentDock' : 'Opens when an agent needs it'; tone = b.linked ? 'green' : 'dim'; }
      else if (b.soon || !b.installed) { st = b.soon ? 'Coming soon' : 'Not installed'; }
      else { st = 'Coming soon'; }
      const isAg = b.id === agentsUse;
      return `<div class="brm-row${b.soon || (b.id !== 'chrome' && b.id !== 'builtin') ? ' off' : ''}"><span class="brm-logo">${logo}</span><span class="brm-t"><b>${esc(String(b.name).replace(/^(Google|Microsoft) /, ''))}${isAg ? '<em>Agents use this</em>' : ''}</b><small class="ags ${tone}">${esc(st)}</small></span>${act}</div>`;
    };
    const order = ['chrome', 'builtin', 'edge', 'brave', 'firefox', 'opera'];
    return `<div class="brm-h">Browsers</div>${all.filter((b) => b.installed || b.soon || b.id === 'builtin').sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map(row).join('')}<div class="brm-foot"><button class="link-btn" data-br-settings type="button">Browser settings</button></div>`;
  }
  async function openBrowsers(el) {
    el.below = true;
    $('menu').classList.remove('hidden');
    openMenu(el, browsersHtml(S.browsersList), false, 'brm');
    $('brs').setAttribute('aria-expanded', 'true');
    try { S.browsersList = (await api('/api/browsers')).browsers; } catch {}
    if ($('menu').__anchor === el && !$('menu').classList.contains('hidden')) { $('menu').innerHTML = browsersHtml(S.browsersList); }
  }
  async function loadPhone() { try { const was = JSON.stringify(S.phone); S.phone = (await api('/api/phone')).phone; if (JSON.stringify(S.phone) !== was && S.view === 'settings') render(); } catch {} }
  document.addEventListener('click', async (e) => {
    const t = (q) => e.target.closest?.(q);
    let el;
    if (t('[data-phone-on]')) { e.preventDefault(); e.stopPropagation(); try { S.phone = (await api('/api/phone/on', { on: !S.phone?.on })).phone; } catch (er) { toast(er.message, true); } return render(); }
    if (t('[data-phone-away]')) { e.preventDefault(); e.stopPropagation(); try { S.phone = (await api('/api/phone/away', { on: !S.phone?.away })).phone; } catch (er) { toast(er.message, true); } return render(); }
    if (t('[data-phone-code]')) { e.preventDefault(); e.stopPropagation(); try { S.phone = (await api('/api/phone/code', {})).phone; } catch (er) { toast(er.message, true); } return render(); }
    if ((el = t('[data-phone-unpair]'))) { e.preventDefault(); e.stopPropagation(); if (!(await ask('Remove this phone?', 'It stops working with this PC until you pair it again.', 'Remove'))) return; try { S.phone = (await api('/api/phone/unpair', { id: el.dataset.phoneUnpair })).phone; } catch (er) { toast(er.message, true); } return render(); }
  }, true);
  async function linkChrome() {
    if (S.chromeLinking) return;
    S.chromeLinking = true; renderSide();
    try { await api('/api/chrome/connect', {}); toast('Chrome connected.'); }
    catch { toast("Chrome didn't connect. Open Chrome, turn on chrome://inspect/#remote-debugging once, then press Connect Chrome and Allow.", true); }
    S.chromeLinking = false;
    await loadDash(); renderSide(); renderPanel();
  }
  function openShot() {
    const cur = S.tabs.find((t) => t.tab_id === S.shotTab);
    let el = $('shot-pop');
    if (!el) { el = document.createElement('div'); el.id = 'shot-pop'; el.className = 'shot-pop'; document.body.appendChild(el); }
    el.innerHTML = `<div class="pop-card"><div class="pop-h"><span class="live-dot"></span><span class="pop-t">${esc(cur?.title || 'Chrome tab')}</span>
      <button data-focus-tab="${esc(S.shotTab)}" type="button" title="Go to this tab in Chrome">${I.ext}</button><button data-pop-close type="button" title="Close (Esc)">${I.x}</button></div>
      <img id="pop-img" src="${esc($('shot-img')?.src || '')}" alt="" /></div>`;
    requestAnimationFrame(() => el.classList.add('on'));
  }
  function closeShot() {
    const el = $('shot-pop');
    if (!el) return;
    el.classList.remove('on');
    setTimeout(() => el.remove(), 220);
  }

  /* ---------- plugins ---------- */
  async function loadPlugins(quiet) {
    try { const r = await api('/api/plugins'); S.plugins = r.items || []; S.plugAgents = r.agents || []; S.plugFailAt = 0; } catch (e) { S.plugFailAt = Date.now(); if (!quiet) toast(e.message, true); }
  }
  const fav = (site) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(site || 'example.com')}&sz=128`;
  function plugLogo(c, big = false) {
    const src = c.own ? '/desktop/icon.png?v=12' : c.icon ? `https://cdn.simpleicons.org/${encodeURIComponent(c.icon)}` : fav(c.site);
    const back = fav(c.site);
    return `<span class="plogo${big ? ' big' : ''}${c.own ? ' own' : ''}"><img src="${esc(src)}" alt="" loading="lazy"${c.icon && !c.own ? ' crossorigin="anonymous" onload="window.__lightIfDark&&__lightIfDark(this)"' : ''} onerror="this.onerror=null;this.removeAttribute('crossorigin');this.src='${esc(back)}'" /></span>`;
  }
  // Logos sit straight on the dark page (no white tiles), so a black logo (GitHub, Notion...) is turned light.
  window.__lightIfDark = (img) => {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 24;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, 24, 24);
      const d = g.getImageData(0, 0, 24, 24).data; let sum = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 80) { sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
      if (n && sum / n < 70) img.classList.add('lighten');
    } catch {}
  };
  // Plugin changes queue up one at a time, and each one shows its own state until it's done,
  // so starting a second never resets the first.
  const plugBusy = (id) => S.plugBusySet.has(id);
  function plugAction(c) {
    if (c.kind === 'builtin') return '<span class="pstat on">Always on</span>';
    if (c.kind === 'soon') return '<span class="pstat soon">Coming soon</span>';
    if (plugBusy(c.id)) {
      const queued = S.plugQueue.some((j) => j.id === c.id) && S.plugRunning !== c.id;
      return `<span class="pstat busy"><span class="tspin"></span>${queued ? 'Queued' : S.plugRunningOn ? 'Adding' : 'Removing'}</span>`;
    }
    const n = c.installedOn.length;
    if (n) return `<span class="pstat on">${I.tick}${n === S.plugAgents.length ? 'All agents' : n + ' agent' + (n > 1 ? 's' : '')}</span>${c.kind === 'custom' ? '' : `<button class="btn sm ghost pl-rm" data-plug-rm="${esc(c.id)}" type="button">Remove</button>`}`;
    return c.kind === 'custom' ? '' : `<button class="btn sm ghost" data-plug-add="${esc(c.id)}" type="button">Add</button>`;
  }
  function renderPlugins() {
    $('stage').__mode = 'plugins';
    if (!S.plugins) { put($('stage'), `<div class="page solid"><div class="col wide">${skelHead()}${skelRows(9)}</div></div>`); loadPlugins().then(render); return; }
    const cats = ['All', 'Added', ...new Set(S.plugins.map((c) => c.cat).filter((c) => c !== 'Built in' && c !== 'Your PC'))];
    if (!cats.includes(S.plugCat)) S.plugCat = 'All';
    const q = S.plugQ.toLowerCase();
    const list = S.plugins.filter((c) => (S.plugCat === 'All' || (S.plugCat === 'Added' ? c.installedOn?.length : c.cat === S.plugCat)) && (!q || (c.name + ' ' + c.by + ' ' + c.desc).toLowerCase().includes(q)));
    const nAdded = S.plugins.filter((x) => x.installedOn?.length).length;
    const row = (c) => `<div class="plrow" data-plug="${esc(c.id)}">${plugLogo(c)}<div class="plt"><b>${esc(c.name)}<em>${esc(c.by)}</em></b><span>${esc(c.desc)}</span></div><span class="pla">${plugAction(c)}</span></div>`;
    put($('stage'), `<div class="page solid"><div class="col wide">
      <div class="pg-head"><div><h2>Plugins</h2><p class="muted">Give your agents new tools. ${nAdded} added.</p></div></div>
      <div class="pl-bar">
        <div class="ftabs">${cats.map((c) => `<button class="${c === S.plugCat ? 'on' : ''}" data-plug-cat="${esc(c)}" type="button">${esc(c)}${c === 'Added' && nAdded ? `<em>${nAdded}</em>` : ''}</button>`).join('')}</div>
        <label class="psearch sm"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg><input id="plug-q" placeholder="Search plugins" value="${esc(S.plugQ)}" autocomplete="off" /></label>
      </div>
      <div class="plist2">${list.map(row).join('') || '<div class="agc-empty">No plugins match.</div>'}</div>
    </div></div>`);
    renderPlugSheet();
  }
  function renderPlugSheet() {
    const c = S.plugins?.find((x) => x.id === S.plugOpen);
    const m = $('modal');
    if (!c) { if (m.__plug) { closeModal(); m.__plug = false; } return; }
    m.__plug = true;
    openModal();
    const agents = S.plugAgents.map(profile).filter(Boolean);
    const can = c.kind === 'stdio' || c.kind === 'http' || c.kind === 'custom';
    const busy = plugBusy(c.id);
    const toggles = agents.map((p) => {
      const has = c.installedOn.includes(p.id);
      return `<div class="erow">${av(p, 'sm')}<span class="grow">${esc(nameOf(p))}</span>${c.kind === 'builtin' ? '<span class="val">On</span>' : can ? `<button class="sw-toggle${has ? ' on' : ''}" data-plug-one="${esc(p.id)}" type="button" ${busy ? 'disabled' : ''}></button>` : ''}</div>`;
    }).join('');
    const all = c.installedOn.length === agents.length;
    put(m, `<div class="dialog psheet">
      <div class="pc-top">${plugLogo(c, true)}<div class="pc-name"><b>${esc(c.name)}</b><small>${esc(c.by)}${c.kind === 'http' ? ' · Online' : c.kind === 'stdio' ? ' · Runs on this PC' : ''}</small></div><button class="icon-btn" data-plug-close type="button" title="Close">${I.x}</button></div>
      <p>${esc(c.desc)}</p>
      ${c.auth === 'signin' && can ? '<p class="muted">The first time an agent uses this, the service asks you to sign in.</p>' : ''}
      ${c.kind === 'soon' ? '<p class="muted">Being built into AgentDock. Not ready yet.</p>' : ''}
      ${c.kind === 'custom' ? '<p class="muted">You added this in an agent\'s own app. You can switch it off here.</p>' : ''}
      ${c.kind === 'soon' ? '' : `<h5 class="ps-h">Agents<span>Gemini can't use plugins</span></h5>${toggles}`}
      ${can && c.kind !== 'custom' ? `<div class="btns" style="margin-top:16px">${busy ? `<span class="pstat busy"><span class="tspin"></span>Working on it…</span>` : `${all ? '' : `<button class="btn" data-plug-all="on" type="button">${c.installedOn.length ? 'Add to the rest' : 'Add to all agents'}</button>`}${c.installedOn.length ? `<button class="btn danger" data-plug-all="off" type="button">Remove from all</button>` : ''}`}</div>` : ''}
    </div>`);
  }
  function setPlug(id, agents, on) {
    if (plugBusy(id)) return;
    S.plugBusySet.add(id);
    S.plugQueue.push({ id, agents, on });
    render();
    runPlugQueue();
  }
  async function runPlugQueue() {
    if (S.plugRunning) return;
    while (S.plugQueue.length) {
      const job = S.plugQueue[0];
      S.plugRunning = job.id; S.plugRunningOn = job.on; render();
      try {
        const r = await api('/api/plugins/set', job);
        S.plugins = r.items; S.plugAgents = r.agents;
        const bad = r.results.filter((x) => !x.ok);
        const name = S.plugins.find((x) => x.id === job.id)?.name || 'Plugin';
        if (bad.length) toast(`${name}: couldn't change ${bad.map((x) => nameFor(x.id)).join(', ')}. ${bad[0].error || ''}`, true);
        else toast(job.on ? `${name} added. Agents get it from their next message.` : `${name} removed.`);
      } catch (e) { toast(e.message, true); }
      S.plugQueue.shift();
      S.plugBusySet.delete(job.id);
      S.plugRunning = null;
      render();
    }
  }

  /* ---------- settings ---------- */
  /* ---------- settings ---------- */
  function seg(key, opts, hub = false) {
    const cur = hub ? S.hubSettings[key] : S.prefs[key];
    return `<div class="seg-row">${opts.map(([v, l]) => `<button class="${String(cur) === String(v) ? 'on' : ''}" ${hub ? 'data-hubset' : 'data-pref'}="${key}" data-val="${v}" type="button">${l}</button>`).join('')}</div>`;
  }
  const sw = (key) => `<button class="sw-toggle${S.prefs[key] ? ' on' : ''}" data-pref="${key}" data-val="toggle" type="button" role="switch" aria-checked="${Boolean(S.prefs[key])}" aria-label="${key}"></button>`;
  const swHub = (on, attr) => `<button class="sw-toggle${on ? ' on' : ''}" ${attr} type="button" role="switch" aria-checked="${Boolean(on)}"></button>`;
  const setRow = (title, help, control) => `<div class="set-row"><div class="set-t"><b>${title}</b>${help ? `<small>${help}</small>` : ''}</div><div class="set-c">${control}</div></div>`;
  const KEYS = [['Ctrl K', 'Search everything'], ['Ctrl N', 'New chat'], ['Ctrl G', 'New group chat'], ['Ctrl F', 'Find in this chat'], ['Ctrl B', 'Show or hide the sidebar'], ['Ctrl J', 'Show or hide the right panel'], ['Ctrl 1 to 4', 'Details, Browser, Terminal, Files'], ['Alt ↑ / Alt ↓', 'Previous or next chat'], ['Ctrl ,', 'Settings'], ['Ctrl /', 'This list'], ['Enter', 'Send'], ['Shift Enter', 'New line'], ['Ctrl V', 'Paste a screenshot'], ['Esc', 'Close a menu or box']];
  function renderSettings() {
    $('stage').__mode = 'settings';
    const tabs = [['general', 'General'], ['coord', 'Coordinator'], ['agents', 'Limits and costs'], ['folders', 'Folder access'], ['look', 'Appearance'], ['chrome', 'Browsers'], ['data', 'Data'], ['phone', 'Phone'], ['logs', 'Logs'], ['keys', 'Shortcuts'], ['about', 'About']];
    const pp = profile(store.get('pick', {}).account);
    const arch = S.sessions.filter((y) => y.archived).length;
    let body = '';
    if (S.setTab === 'general') body = `
      <div class="sgroup"><h4>Chats</h4>
        ${(S.hubSettings && (S.hubSettings.quickStart ??= 1), '')}${setRow('Quick start', 'Agents get straight to the job instead of reading rule files, memory and handovers first. Turn off if you want every chat to go through your workspace routine.', seg('quickStart', [[1, 'On'], [0, 'Off']], true))}
        ${setRow('Auto-compact', 'When a chat gets this long (or 85% of the model\'s space, whichever comes first), the agent writes a summary and carries on from it.', seg('autoCompact', [[250000, '250K'], [500000, '500K'], [1000000, '1M']], true))}
        ${setRow('Enter sends', 'Off: Ctrl+Enter sends, Enter adds a new line.', sw('enterSends'))}
        ${setRow('Messages while an agent is working', 'Steer: a new message stops the current reply and the agent carries on with it in mind. Queue: messages wait and go one after another.', seg('busyMode', [['now', 'Steer'], ['queue', 'Queue']]))}
        ${setRow('Open work steps', 'Show every step a reply took, not folded up.', sw('stepsOpen'))}
        ${setRow('Open the side panel when a chat starts', '', sw('panelOnStart'))}
        ${setRow('Chime when a reply is ready', '', sw('sound'))}
      </div>
      <div class="sgroup"><h4>New chats</h4>
        ${setRow('Start with', pp ? `${esc(nameOf(pp))} · ${esc(modelLabel(pp.provider, store.get('pick', {}).model) || 'no model')}` : 'Nothing picked yet', '<button class="btn sm ghost" data-save-pick type="button">Use current pick</button>')}
        ${setRow('Start with Bypass permissions', 'New chats can edit files, run commands and use the browser straight away.', sw('newWork'))}
      </div>`;
    if (S.setTab === 'agents') {
      const eff = S.hubSettings.efficiency || {};
      const as = S.hubSettings.autoSwitch || { mode: 'off', order: [] };
      const ready2 = orderedProfiles().filter((p) => p.signedIn || p.extra || p.provider === 'gemini');
      const order = [...(as.order || []).filter((id) => ready2.some((p) => p.id === id)), ...ready2.map((p) => p.id).filter((id) => !(as.order || []).includes(id))];
      const provs = [...new Set(ready2.map((p) => p.provider))].filter((pr) => modelsFor(pr).length > 1);
      body = `<div class="sgroup"><h4>Efficiency mode</h4>
        ${setRow('Send simple messages to a cheaper model', 'Short everyday questions go to a fast, cheap model of the same agent. Anything about code, files, money, logins or private details always stays on the model you picked. Never used when the agent can make changes.', swHub(eff.on, 'data-eff-on'))}
        ${eff.on ? provs.map((pr) => setRow(`Cheap model for ${esc(PROV[pr] || pr)}`, '', `<div class="seg-row">${modelsFor(pr).filter((m) => m.id).map((m) => `<button class="${(eff.models?.[pr] || cheapGuess(pr)) === m.id ? 'on' : ''}" data-eff-model="${esc(pr)}" data-val="${esc(m.id)}" type="button">${esc(m.label)}</button>`).join('')}</div>`)).join('') : ''}
      </div>
      <div class="sgroup"><h4>When an agent hits its limit</h4>
        ${setRow('Switch automatically', 'The chat carries on with another agent, which is given the conversation so far.', `<div class="seg-row">${[['off', 'Off'], ['closest', 'Most left'], ['order', 'My order']].map(([v, l]) => `<button class="${as.mode === v ? 'on' : ''}" data-as-mode="${v}" type="button">${l}</button>`).join('')}</div>`)}
        ${as.mode === 'closest' ? '<p class="shelp">Picks the same kind of agent with the most allowance left, then any other.</p>' : ''}
        ${as.mode === 'order' ? `<p class="shelp">Drag to set the order. When one runs out, the next one down takes over.</p><div class="as-order" id="as-order">${order.map((id, i) => { const p = profile(id); return `<div class="as-row" draggable="true" data-as-id="${esc(id)}">${I.grip}<span class="as-n">${i + 1}</span>${av(p, 'xs')}<span class="grow">${esc(nameOf(p))}</span><small>${esc(stateOf(p).text)}</small></div>`; }).join('')}</div>` : ''}
      </div>`;
    }
    if (S.setTab === 'folders') {
      const agents = S.profiles.filter((p) => p.provider !== 'gemini' && (p.signedIn || p.auth_flow));
      const folders = S.hubSettings.folders || [];
      const has = (f, id) => f.agents === 'all' || (Array.isArray(f.agents) && f.agents.includes(id));
      body = `<div class="sgroup"><h4>Folders agents can open</h4>
        <p class="shelp">Tick which agents can open each folder when they have Bypass permissions. A chat's project folders are always allowed too.</p>
        <div class="ftable-wrap"><table class="ftable"><thead><tr><th>Folder</th>${agents.map((p) => `<th title="${esc(nameOf(p))}">${av(p, 'xs')}<span>${esc(nameOf(p))}</span></th>`).join('')}<th></th></tr></thead><tbody>
        ${folders.map((f, i) => `<tr><td class="fpath" title="${esc(f.path)}">${I.folder}<span>${esc(f.path)}</span></td>${agents.map((p) => `<td><button class="cbx${has(f, p.id) ? ' on' : ''}" data-fold="${i}" data-fold-agent="${esc(p.id)}" type="button" aria-label="${esc(nameOf(p))}"></button></td>`).join('')}<td><button class="icon-btn sm" data-fold-del="${i}" type="button" title="Remove">${I.trash}</button></td></tr>`).join('') || `<tr><td colspan="${agents.length + 2}" class="muted" style="padding:16px">No folders yet. Agents can only use their own working folder.</td></tr>`}
        </tbody></table></div>
        <div class="btns" style="margin-top:12px"><button class="btn sm" data-fold-add type="button">${I.plus} Add folder</button>${folders.length ? `<button class="btn sm ghost" data-fold-all="on" type="button">Allow all agents everywhere</button>` : ''}</div>
      </div>`;
    }
    if (S.setTab === 'look') body = `<div class="sgroup"><h4>Appearance</h4>
        ${setRow('Theme', '', seg('theme', [['dark', 'Dark'], ['light', 'Light'], ['system', 'Match Windows']]))}
        ${setRow('Background wave', '', seg('bg', [['full', 'Full'], ['dim', 'Dim'], ['off', 'Off']]))}
        ${setRow('Text size', '', seg('textSize', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]))}
        ${setRow('Less motion', 'Turns off sliding and fading.', sw('lessMotion'))}
      </div>`;
    if (S.setTab === 'chrome') body = `<div class="sgroup"><h4>Browsers</h4>
        <p class="shelp">Agents use the first browser on this list that is open and linked. If it isn't, they move to the next one.</p>
        ${browserList()}
      </div><div class="sgroup"><h4>Your browser</h4>
        ${'' && setRow('Agents browse with', 'The built-in browser is faster and lets agents test phone and tablet sizes. Your Chrome has your passwords and extensions.', `<div class="seg-row"><button class="${S.hubSettings.agentBrowser === 'builtin' ? '' : 'on'}" data-agent-browser="chrome" type="button">Your Chrome</button><button class="${S.hubSettings.agentBrowser === 'builtin' ? 'on' : ''}" data-agent-browser="builtin" type="button">Built-in browser</button></div>`)}
        ${setRow('Import from Chrome', 'Copies your sign-ins (cookies) and history into the built-in browser. Chrome keeps your passwords locked to itself, so they can\'t be copied; sign in once and the built-in browser remembers.', `<button class="btn sm ghost" data-br-import type="button"${S.chrome?.connected ? '' : ' disabled title="Connect Chrome first"'}>Import</button>`)}
        ${setRow(S.chrome?.connected ? 'Chrome connected' : 'Chrome not connected', S.chrome?.connected ? `${S.tabs.length} tabs open. ${S.chromeUsers.length} agent${S.chromeUsers.length === 1 ? '' : 's'} using it now.` : 'Chat mode and agents using Chrome need this.', S.chrome?.connected ? '<span class="pill ok">Connected</span>' : '<button class="btn sm" id="chrome-line2" type="button">Connect Chrome</button>')}
        ${setRow('Tab activity', `${S.changes.length} things logged.`, S.changes.length ? '<button class="btn sm ghost" data-clear-changes type="button">Clear</button>' : '')}
      </div>`;
    if (S.setTab === 'data') body = `<div class="sgroup"><h4>Your chats</h4>
        ${setRow('Save all chats', `${S.sessions.length} chats as one Markdown file in Downloads.`, '<button class="btn sm ghost" data-export type="button">Save</button>')}
        ${setRow('Archived chats', `${arch} archived.`, arch ? '<button class="btn sm danger" data-clear-archived type="button">Delete all</button>' : '')}
      </div>`;
    if (S.setTab === 'phone') {
      const ph = S.phone;
      if (!ph) loadPhone();
      const left = ph?.code ? Math.max(0, Math.round((new Date(ph.code.until) - Date.now()) / 1000)) : 0;
      body = `<div class="sgroup"><h4>AgentDock on your phone</h4>
        <p class="co-intro">Chat with your agents from your phone while this PC is on. At home the phone talks to this PC over Wi-Fi. Away from home it goes through kapyarilabs.com, locked so only your phone and this PC can read it.</p>
        ${setRow('Let my phone connect', ph?.error ? esc(ph.error) : ph?.on ? (ph.running ? 'On. Phones on the same Wi-Fi can find this PC.' : 'Starting…') : 'Off. Phones can\'t reach this PC.', swHub(ph?.on, 'data-phone-on'))}
        ${ph?.on ? setRow('Use it away from home', !ph.away ? 'Off. The phone only works on the same Wi-Fi as this PC.' : !ph.devices?.length ? 'On once a phone is paired.' : ph.relay?.ok ? 'On. Your phone can reach this PC from anywhere.' : ph.relay?.error ? 'Can\'t reach kapyarilabs.com right now. Wi-Fi still works.' : 'Connecting…', swHub(ph.away, 'data-phone-away')) : ''}
        ${ph?.on ? setRow('Pair a phone', ph.code ? `Type this code in the AgentDock app. It works for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}.` : 'Open the AgentDock app on your phone, pick this PC, then type the code shown here.', ph.code ? `<span class="ph-code">${esc(ph.code.value.slice(0, 3))} ${esc(ph.code.value.slice(3))}</span>` : '<button class="btn sm" data-phone-code type="button">Show a code</button>') : ''}
      </div>
      ${ph?.devices?.length ? `<div class="sgroup"><h4>Paired phones</h4>${ph.devices.map((d) => setRow(esc(d.name), 'Last used ' + esc(ago(d.last)), `<button class="btn sm danger" data-phone-unpair="${esc(d.id)}" type="button">Remove</button>`)).join('')}</div>` : ''}`;
      if (ph?.code && !S.phoneTick) S.phoneTick = setInterval(() => { if (S.view !== 'settings' || S.setTab !== 'phone' || !S.phone?.code) { clearInterval(S.phoneTick); S.phoneTick = 0; return; } if (new Date(S.phone.code.until) < Date.now()) { S.phone.code = null; loadPhone(); } render(); }, 1000);
      if (ph && !S.phonePoll) S.phonePoll = setInterval(() => { if (S.view !== 'settings' || S.setTab !== 'phone') { clearInterval(S.phonePoll); S.phonePoll = 0; return; } loadPhone(); }, 4000);
    }
    if (S.setTab === 'logs') {
      const list = (S.logs || []).filter((l) => S.logLevel !== 'error' || l.level === 'error');
      body = `<div class="sgroup"><h4>Logs<span class="grow"></span></h4>
        <div class="log-bar"><div class="seg-row"><button class="${S.logLevel !== 'error' ? 'on' : ''}" data-log-level="all" type="button">Everything</button><button class="${S.logLevel === 'error' ? 'on' : ''}" data-log-level="error" type="button">Problems only</button></div><span class="grow"></span><button class="btn sm ghost" data-log-refresh type="button">${I.reload}Refresh</button><button class="btn sm ghost" data-log-copy type="button">${I.copy}Copy</button><button class="btn sm ghost" data-log-clear type="button">Clear</button></div>
        <div class="logs">${S.logs ? list.map((l) => `<div class="lg ${l.level}"><span class="lg-t">${esc(new Date(l.time).toLocaleTimeString())}</span><span class="lg-s">${esc(l.src)}</span><span class="lg-m">${esc(l.text)}</span></div>`).join('') || '<p class="muted" style="padding:14px">Nothing logged.</p>' : skelRows(6)}</div></div>`;
      if (!S.logs) loadLogs();
    }
    if (S.setTab === 'keys') body = `<div class="sgroup"><h4>Shortcuts</h4>${KEYS.map(([k, v]) => setRow(v, '', `<kbd class="key">${k}</kbd>`)).join('')}</div>`;
    if (S.setTab === 'coord') {
      const c = S.hubSettings.coordinator || {};
      const agents = orderedProfiles().filter(ready);
      const agentSel = (key, none) => `<select class="co-sel" data-coord-set="${key}">${none ? `<option value="">${none}</option>` : ''}${agents.map((p) => `<option value="${esc(p.id)}"${c[key] === p.id ? ' selected' : ''}>${esc(nameOf(p))}</option>`).join('')}</select>`;
      const modelSel = (key, acctKey) => { const p = profile(c[acctKey]); const ms = p ? modelsFor(p.provider) : []; return `<select class="co-sel" data-coord-set="${key}"${ms.length ? '' : ' disabled'}><option value="">Agent's default</option>${ms.map((m) => `<option value="${esc(m.id)}"${c[key] === m.id ? ' selected' : ''}>${esc(m.label || m.id)}</option>`).join('')}</select>`; };
      body = `<div class="sgroup"><h4>Coordinator</h4>
        <p class="co-intro">One agent keeps all your other chats in check: it sees every chat, nudges agents that are stuck, stops runaway runs, starts new chats and tells you where things stand. A smart model works best here.</p>
        ${setRow('Turn on the Coordinator', 'Adds a Coordinator chat at the top of the menu.', swHub(c.on, 'data-coord-toggle="on"'))}
        ${setRow('Coordinator agent', 'The agent that manages the others.', agentSel('account', 'Pick an agent'))}
        ${setRow('Coordinator model', '', modelSel('model', 'account'))}
        ${setRow('Watch my chats', 'When chats finish or fail, the Coordinator gets a short check-in (at most every 3 minutes). Uses its allowance.', swHub(c.watch, 'data-coord-toggle="watch"'))}
      </div>
      <div class="sgroup"><h4>Memory keeper</h4>
        <p class="co-intro">A cheap, fast model writes a one-line summary of each chat after it replies, so the Coordinator reads summaries instead of whole chats. Saves its allowance.</p>
        ${setRow('Memory keeper agent', 'Off = the Coordinator reads the last message instead.', agentSel('memAccount', 'Off'))}
        ${setRow('Memory keeper model', 'Pick the smallest model, e.g. Haiku or a mini model.', modelSel('memModel', 'memAccount'))}
      </div>
      ${c.on && c.account ? '<div class="btns"><button class="btn" data-coord-open type="button">Open the Coordinator</button></div>' : ''}`;
    }
    if (S.setTab === 'about') body = `<div class="sgroup"><h4>AgentDock</h4>
        ${setRow('Version', 'Updates install themselves: when AgentDock\'s files change, a bar offers a one-click restart.', `<span class="pill">${esc(APP_VERSION)}</span>`)}
        ${setRow('Signed app', 'The app isn\'t signed yet, so Windows may show "Unknown publisher" the first time. Signing needs a code-signing certificate, which is a paid yearly service (Microsoft Trusted Signing is the cheapest at about $10 a month).', '<span class="pill">Not signed</span>')}
      </div>`;
    put($('stage'), `<div class="page"><div class="settings">
      <nav class="snav" aria-label="Settings sections"><h2>Settings</h2>${tabs.map(([k, l]) => `<button class="${S.setTab === k ? 'on' : ''}" data-settab="${k}" type="button">${l}</button>`).join('')}
        <a class="mob-card" data-settab="phone" href="#"><span class="mob-phone" aria-hidden="true"><i></i><i></i><i></i></span><b>AgentDock on your phone</b><small>Check on your agents, answer their cards and start chats from anywhere.</small><span class="mob-cta">Set it up ${I.right}</span></a></nav>
      <div class="sbody">${body}</div>
    </div></div>`);
  }
  // Browser order: first choice, second choice… Chromium browsers link the same way; Firefox needs its own driver.
  const BR_INFO = { chrome: ['googlechrome', 'Your passwords, sign-ins and extensions.'], edge: ['microsoftedge', 'Works just like Chrome. Turn on remote debugging at edge://inspect.'], brave: ['brave', 'Works just like Chrome. Turn on remote debugging at brave://inspect.'], builtin: ['', 'Built into AgentDock. Fast, and can test phone and tablet sizes.'], firefox: ['firefox', 'Firefox uses a different remote-control system. Support is being built.'] };
  function browserOrder() {
    const def = S.hubSettings.agentBrowser === 'builtin' ? ['builtin', 'chrome', 'edge', 'brave'] : ['chrome', 'edge', 'brave', 'builtin'];
    const o = (S.hubSettings.browserOrder || def).filter((k) => k !== 'firefox');
    return [...o, ...def.filter((k) => !o.includes(k))];
  }
  function browserList() {
    if (!S.browsers) { if (!S.brLoading) { S.brLoading = true; api('/api/browsers').then((r) => { S.browsers = r.browsers; }).catch(() => { S.browsers = []; }).finally(() => { S.brLoading = false; if (S.view === 'settings') render(); }); } return skelRows(4); }
    const info = Object.fromEntries(S.browsers.map((b) => [b.id, b]));
    const order = browserOrder().filter((k) => info[k]?.installed);
    const words = ['First choice', 'Second choice', 'Third choice', 'Fourth choice'];
    const logo = (k) => (BR_INFO[k][0] ? `<img src="/desktop/brand/${BR_INFO[k][0]}.svg" alt="" />` : `<img class="own" src="/desktop/icon.png?v=12" alt="" />`);
    const row = (k, i) => { const b = info[k]; return `<div class="br-row">
        <span class="br-num">${i + 1}</span><span class="br-logo">${logo(k)}</span>
        <span class="br-t"><b>${esc(b.name)}</b><small>${esc(BR_INFO[k][1])}</small></span>
        <span class="br-st">${b.linked ? '<span class="pill ok">In use</span>' : k !== 'builtin' && !b.debug ? '<span class="pill">Not linked</span>' : ''}<em>${words[i] || ''}</em></span>
        <span class="br-mv"><button class="ab" data-br-move="${k}" data-dir="-1" type="button" title="Move up" ${i ? '' : 'disabled'}>${I.up || '↑'}</button><button class="ab" data-br-move="${k}" data-dir="1" type="button" title="Move down" ${i < order.length - 1 ? '' : 'disabled'}>${I.down}</button></span>
      </div>`; };
    const ff = info.firefox;
    return `<div class="br-list">${order.map(row).join('')}
      <div class="br-row soon"><span class="br-num"></span><span class="br-logo">${logo('firefox')}</span><span class="br-t"><b>Firefox</b><small>${esc(BR_INFO.firefox[1])}${ff?.installed ? ' Firefox is installed on this PC.' : ''}</small></span><span class="br-st"><span class="pill">Coming soon</span></span><span class="br-mv"></span></div></div>`;
  }
  async function moveBrowser(k, dir) {
    const o = browserOrder();
    const i = o.indexOf(k), j = i + dir;
    if (i < 0 || j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    await hubSet({ browserOrder: o });
    S.browsers = null;
    toast(`${(S.browsers || []).find?.((b) => b.id === o[0])?.name || ({ chrome: 'Chrome', edge: 'Edge', brave: 'Brave', builtin: 'The AgentDock browser' })[o[0]]} is now first choice.`);
  }
  function cheapGuess(pr) { return (modelsFor(pr).find((m) => /haiku|mini|flash_lite|lite|fast/i.test(m.id + ' ' + m.label)) || {}).id || ''; }
  async function loadLogs() { try { S.logs = (await api('/api/logs')).logs || []; } catch { S.logs = []; } if (S.view === 'settings' && S.setTab === 'logs') render(); }
  async function hubSet(patch) { try { S.hubSettings = (await api('/api/settings', patch)).settings; } catch (er) { toast(er.message, true); } render(); }

  /* ---------- projects: folders, notes, team memory, conductor ---------- */
  const projFolders = (p) => (p ? (p.folders?.length ? p.folders : p.folder ? [p.folder] : []) : []);
  const projColor = (p) => COLORS[p?.color] || '#71717a';
  const shortPath = (f) => { const parts = String(f).split(/[\\/]/).filter(Boolean); return parts.length > 2 ? `${parts[0]}\\…\\${parts.at(-1)}` : f; };
  function renderProjects() {
    $('stage').__mode = 'projects';
    const stats = (p) => {
      const list = S.sessions.filter((x) => x.project === p.id);
      const gl = S.groups.filter((g) => g.project === p.id);
      const last = [...list.map((x) => x.updated), ...gl.map((g) => g.updated)].sort().at(-1);
      return { n: list.length + gl.length, last, busy: list.some((x) => x.busy) || gl.some((g) => g.busy) };
    };
    // One clean row per project: name and notes on the left, the facts in columns, actions on the right.
    const row = (p) => {
      const st = stats(p);
      const fs_ = projFolders(p);
      const cond = p.conductorOn && profile(p.conductor);
      return `<div class="pjr" data-key="pj${esc(p.id)}" data-pj-edit="${esc(p.id)}">
        <span class="pjr-dot" style="--c:${projColor(p)}"></span>
        <span class="pjr-main"><b>${esc(p.name)}</b><span>${esc(p.notes ? p.notes.split('\n')[0] : 'No notes yet')}</span></span>
        <span class="pjr-col" title="${esc(fs_.join('\n'))}">${fs_.length ? esc(shortPath(fs_[0])) + (fs_.length > 1 ? ` +${fs_.length - 1}` : '') : '—'}</span>
        <span class="pjr-col num">${st.n || '—'}</span>
        <span class="pjr-col">${st.busy ? '<span class="pjr-live">Working</span>' : st.last ? esc(ago(st.last)) : '—'}</span>
        <span class="pjr-col">${(p.memory || []).length ? `${(p.memory || []).length} notes` : '—'}${p.pm?.on ? ' · Managed' : ''}</span>
        <span class="pjr-acts"><button class="btn sm ghost" data-pj-files="${esc(p.id)}" type="button">Files</button><button class="btn sm" data-pj-chat="${esc(p.id)}" type="button">New chat</button></span>
      </div>`;
    };
    put($('stage'), `<div class="page"><div class="col wide pg">
      <header class="pg-top row-top"><div><h1>Projects</h1><p>Each project gives agents its folders, your notes and a shared memory, so nobody has to be told twice.</p></div>
        <button class="btn" data-pj-new type="button">${I.plus}New project</button></header>
      ${S.projects.length ? `<div class="pjt"><div class="pjr head"><span class="pjr-dot" style="visibility:hidden"></span><span class="pjr-main">Project</span><span class="pjr-col">Folder</span><span class="pjr-col num">Chats</span><span class="pjr-col">Last active</span><span class="pjr-col">Memory</span><span class="pjr-acts"></span></div>${S.projects.map(row).join('')}</div>`
        : `<div class="pg-blank"><h3>No projects yet</h3><p>Make one for each app or job. Give it its folders and a few notes, then start chats inside it.</p><button class="btn" data-pj-new type="button">${I.plus}New project</button></div>`}
    </div></div>`);
    renderProjSheet();
  }
  /* ---------- Coordinator page: a live family tree of chats, projects and sub-sessions ---------- */
  async function loadCoordTree(quiet) {
    if (S.coTreeBusy) return;
    S.coTreeBusy = true;
    try {
      const r = await api('/api/coordinator/tree', { hours: S.coAge || store.get('coAge', 72) });
      S.coTree = { ...(S.coTree || {}), nodes: r.nodes || [], flows: r.flows || [], co: r.coordinator, at: Date.now() };
      if (!S.coTree.seenFlows) S.coTree.seenFlows = new Set();
    } catch (er) { if (!quiet) toast(er.message, true); }
    S.coTreeBusy = false;
  }
  const CO = { W: 196, H: 64, GAP: 18, LH: 124 };
  function coElbow(px, py, cx, cy) {
    const mid = Math.round((py + cy) / 2);
    if (Math.abs(cx - px) < 1) return `M${px} ${py}V${cy}`;
    const d = cx > px ? 1 : -1, r = Math.min(12, Math.abs(cx - px) / 2, (cy - py) / 4);
    return `M${px} ${py}V${mid - r}Q${px} ${mid} ${px + d * r} ${mid}H${cx - d * r}Q${cx} ${mid} ${cx} ${mid + r}V${cy}`;
  }
  function coLayout(nodes) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const items = new Map([['root', { id: 'root', kind: 'root' }]]);
    const kids = new Map();
    const add = (p, c) => { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(c); };
    for (const n of nodes) items.set(n.id, { ...n, kind: 'chat' });
    const projs = new Map();
    for (const n of nodes) {
      if (n.parent && byId.has(n.parent)) add(n.parent, n.id);
      else if (n.project) {
        const pid = 'p:' + n.project;
        if (!projs.has(pid)) { const pj = projectById(n.project); projs.set(pid, { id: pid, kind: 'project', pid: n.project, title: n.projectName || pj?.name || 'Project', color: projColor(pj), members: [] }); }
        projs.get(pid).members.push(n); add(pid, n.id);
      } else add('root', n.id);
    }
    for (const p of projs.values()) { items.set(p.id, p); add('root', p.id); }
    const wid = new Map();
    const width = (id) => { if (wid.has(id)) return wid.get(id); const ks = kids.get(id) || []; const w = Math.max(CO.W, ks.reduce((s, k) => s + width(k), 0) + CO.GAP * Math.max(0, ks.length - 1)); wid.set(id, w); return w; };
    const pos = new Map(); let maxD = 0;
    const place = (id, x0, depth) => {
      const w = width(id); pos.set(id, { x: Math.round(x0 + w / 2), y: depth * CO.LH }); maxD = Math.max(maxD, depth);
      let cx = x0; for (const k of kids.get(id) || []) { place(k, cx, depth + 1); cx += width(k) + CO.GAP; }
    };
    place('root', 0, 0);
    const parentOf = new Map(); for (const [p, ks] of kids) for (const k of ks) parentOf.set(k, p);
    return { items, kids, pos, parentOf, w: width('root'), h: maxD * CO.LH + CO.H };
  }
  function coCard(it) {
    if (it.kind === 'root') {
      const cs = S.cur; const c = S.hubSettings.coordinator || {};
      return `${av(profile(cs?.account || c.account), 'sm', cs?.busy)}<span class="cn-t"><b>Coordinator</b><small>${cs?.busy ? 'Working' : c.watch ? 'Watching your chats' : 'Ready'}</small></span>`;
    }
    if (it.kind === 'project') {
      const ids = [...new Set(it.members.map((m) => m.account))];
      return `<i class="cn-bar" style="background:${it.color}"></i><span class="cn-t"><b>${esc(it.title)}</b><small>${it.members.length} chat${it.members.length > 1 ? 's' : ''}${it.members.some((m) => m.busy) ? ' · working' : ''}</small></span>${facePile(ids, 3)}`;
    }
    const st = { working: 'Working', error: 'Error', waiting: 'Needs you', idle: ago(it.updated) }[it.state] || '';
    return `${av(profile(it.account), 'sm', it.busy)}<span class="cn-t"><b>${esc(it.title || 'New chat')}</b><small><i class="cn-dot ${esc(it.state)}"></i>${esc(st)}${it.parent ? ' · sub-session' : ''}</small></span>`;
  }
  function renderCoordTree() {
    const host = $('co-tree');
    if (!host || !S.coTree) return;
    if (!$('co-inner')) host.innerHTML = `<div class="co-bar" id="co-bar"></div><div class="co-canvas" id="co-canvas"><div class="co-scale" id="co-scale"><div class="co-inner" id="co-inner"></div><svg class="co-fx" id="co-fx"></svg></div></div>`;
    const age = S.coAge || store.get('coAge', 72);
    const nodes = S.coTree.nodes || [];
    put($('co-bar'), `<div class="co-ages">${[[24, '24 hours'], [72, '3 days'], [168, '7 days'], [720, '30 days'], [8760, 'All']].map(([h, l]) => `<button class="${age === h ? 'on' : ''}" data-co-age="${h}" type="button">${l}</button>`).join('')}</div><span class="co-count">${nodes.length ? `${nodes.length} chat${nodes.length > 1 ? 's' : ''}${nodes.length >= 40 ? ' (newest 40)' : ''}` : ''}</span>`);
    const L = coLayout(nodes);
    const off = (id) => { const p = L.pos.get(id); return { x: p.x, y: p.y }; };
    let lines = '';
    for (const [k, p] of L.parentOf) { const a = off(p), b = off(k); lines += `<path data-key="l${esc(k)}" class="co-ln" pathLength="1" style="d:path('${coElbow(a.x, a.y + CO.H, b.x, b.y)}')"/>`; }
    const cards = [...L.items.values()].map((it) => { const p = off(it.id); return `<button class="cnode ${it.kind}${it.busy || (it.kind === 'root' && S.cur?.busy) ? ' busy' : ''}" data-key="n${esc(it.id)}" ${it.kind === 'root' ? '' : `data-co-node="${esc(it.kind === 'project' ? it.pid : it.id)}" data-kind="${it.kind}"`} type="button" style="left:${p.x - CO.W / 2}px;top:${p.y}px">${coCard(it)}</button>`; }).join('');
    const empty = nodes.length ? '' : `<div class="co-empty" style="top:${CO.H + 40}px">No chats in this time. New chats branch off here as they start.</div>`;
    put($('co-inner'), `<svg class="co-lines" width="${L.w}" height="${L.h}">${lines}</svg>${cards}${empty}`);
    // Fit: shrink a little to fit the space (never below 60%), centre it, scroll for the rest.
    const cv = $('co-canvas'), sc = $('co-scale'), inner = $('co-inner'), fx = $('co-fx');
    const avail = Math.max(320, cv.clientWidth - 48);
    const k = Math.max(0.6, Math.min(1, avail / L.w));
    inner.style.width = L.w + 'px'; inner.style.height = (L.h + 60) + 'px';
    fx.setAttribute('width', L.w); fx.setAttribute('height', L.h + 60);
    sc.style.width = Math.round(L.w * k) + 'px'; sc.style.height = Math.round((L.h + 60) * k) + 'px';
    sc.style.setProperty('--k', k);
    // Messages moving between the Coordinator and a chat: a pulse runs along the brackets (down = to the chat, up = to the Coordinator).
    for (const f of S.coTree.flows || []) {
      const fk = f.chat + ':' + f.at + ':' + f.dir;
      if (S.coTree.seenFlows.has(fk)) continue;
      S.coTree.seenFlows.add(fk);
      if (Date.now() - f.at > 15000 || !L.pos.has(f.chat)) continue;
      const chain = []; let id = f.chat; while (id && id !== 'root') { chain.unshift(id); id = L.parentOf.get(id); }
      let d = '', prev = 'root';
      for (const c of chain) { const a = off(prev), b = off(c); d += coElbow(a.x, a.y + CO.H, b.x, b.y); prev = c; }
      if (!d || document.documentElement.classList.contains('less-motion')) continue;
      for (const lag of [0, 140, 280]) {
        const pth = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        pth.setAttribute('d', d); pth.setAttribute('pathLength', '1'); pth.setAttribute('class', 'co-pulse' + (f.dir === 'up' ? ' up' : ''));
        fx.appendChild(pth);
        const from = f.dir === 'up' ? -1 : 0.08, to = f.dir === 'up' ? 0.08 : -1;
        const an = pth.animate([{ strokeDashoffset: from, opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.85 }, { strokeDashoffset: to, opacity: 0 }], { duration: 1300, delay: lag, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'both' });
        an.onfinish = () => pth.remove();
      }
      const target = $('co-inner').querySelector(`[data-key="n${CSS.escape(f.dir === 'up' ? 'root' : f.chat)}"]`);
      if (target) { target.classList.remove('ping'); void target.offsetWidth; setTimeout(() => target.classList.add('ping'), 1100); }
    }
  }

  /* ---------- one project: its own page ---------- */
  async function loadProjDoc() {
    try { S.projDoc = await api('/api/projects', { op: 'doc', id: S.projId }); } catch (er) { toast(er.message, true); S.projDoc = { text: '', file: '' }; }
    render();
  }
  function renderProject() {
    $('stage').__mode = 'project';
    const p = projectById(S.projId);
    if (!p) { put($('stage'), `<div class="page"><div class="pp"><button class="pg-back" data-back="projects" type="button">${I.left}Projects</button><p class="muted">This project was deleted.</p></div></div>`); return; }
    const tab = S.projTabP || 'overview';
    const chats = S.sessions.filter((x) => x.project === p.id && !x.pm);
    const groups = S.groups.filter((g) => g.project === p.id);
    const items = [...chats.map((x) => ({ kind: 'c', id: x.id, title: x.title, when: x.updated, busy: x.busy, faces: [x.account], sub: x.parent ? 'Sub-session' : x.byCoord ? 'Started by the Coordinator' : '' })), ...groups.map((g) => ({ kind: 'g', id: g.id, title: g.title || 'Group chat', when: g.updated, busy: g.run?.running, faces: g.agents.map((a) => a.id), sub: 'Group chat' }))]
      .sort((a, b) => (b.busy - a.busy) || String(b.when).localeCompare(String(a.when)));
    const mem = p.memory || [];
    const pm = p.pm || {};
    const pmS = pm.sessionId ? S.sessions.find((x) => x.id === pm.sessionId) : null;
    const last = items[0]?.when;
    const row = (it) => `<button class="pp-chat" ${it.kind === 'g' ? `data-open-group="${esc(it.id)}"` : `data-open="${esc(it.id)}"`} type="button">${facePile(it.faces, 3, 'sm')}<span class="pp-ct"><b>${esc(it.title || 'New chat')}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span>${it.busy ? '<span class="ags run">Working</span>' : `<span class="pp-when">${esc(ago(it.when))}</span>`}</button>`;
    const tabs = [['overview', 'Overview'], ['doc', 'Project.md'], ['memory', `Memory${mem.length ? ` · ${mem.length}` : ''}`], ['chats', `Chats${items.length ? ` · ${items.length}` : ''}`], ['manager', 'Manager']];
    let body = '';
    if (tab === 'overview') {
      body = `<div class="pp-facts"><div><span>Chats</span><b>${items.length}</b></div><div><span>Working now</span><b>${items.filter((i) => i.busy).length}</b></div><div><span>Memory notes</span><b>${mem.length}</b></div><div><span>Last active</span><b>${last ? esc(ago(last)) : '—'}</b></div></div>
        <div class="pp-cols">
          <section class="pp-sec"><h3>Latest chats<button class="link-btn" data-pp-tab="chats" type="button">All</button></h3>${items.slice(0, 6).map(row).join('') || '<p class="pp-none">No chats yet. Start one and it gets this project\'s folders, notes and memory.</p>'}</section>
          <section class="pp-sec"><h3>About</h3><p class="pp-notes">${esc(p.notes || 'No notes yet. Add some in Edit setup.')}</p>
            <h3>Folders</h3>${projFolders(p).map((f, i) => `<div class="pp-f">${I.folder}<span title="${esc(f)}">${esc(f)}</span>${i === 0 ? '<em>Start here</em>' : ''}</div>`).join('') || '<p class="pp-none">No folders.</p>'}
            <h3>Project manager</h3><p class="pp-notes">${pm.on && pmS ? `${esc(nameFor(pm.account))} looks after this project and reports to the Coordinator.` : 'Off. Turn it on in the Manager tab.'}</p></section>
        </div>`;
    } else if (tab === 'doc') {
      const d = S.projDoc;
      body = !d ? `<div class="pp-sec">${skelRows(5)}</div>` : S.projDocEdit
        ? `<section class="pp-sec"><textarea id="pp-doc" class="pp-doc-ed" spellcheck="false">${esc(d.text)}</textarea><div class="pp-doc-acts"><span class="muted grow">Every agent on this project reads this file.</span><button class="btn ghost" data-pp-doccancel type="button">Cancel</button><button class="btn" data-pp-docsave type="button">Save</button></div></section>`
        : `<section class="pp-sec"><div class="pp-doc-h"><span class="muted grow" title="${esc(d.file)}">${esc(shortPath(d.file))}</span><button class="btn sm ghost" data-pp-docedit type="button">Edit</button></div><div class="ai pp-doc">${md(d.text)}</div></section>`;
    } else if (tab === 'memory') {
      body = `<section class="pp-sec"><p class="muted">Short facts every agent on this project knows. Agents add to it themselves with REMEMBER: lines.</p><div class="mem-add"><input id="pp-mem" placeholder="Add something every agent should know" maxlength="400" /><button class="btn sm" data-pp-memadd type="button">Add</button></div>
        <div class="mem-list">${mem.slice().reverse().map((x) => `<div class="mem-row"><span class="mem-t">${esc(x.text)}</span><small>${esc(x.by === 'me' ? 'You' : nameFor(x.by))} · ${esc(ago(x.time))}</small><button class="icon-btn sm" data-pp-memdel="${esc(x.id)}" type="button" title="Forget this">${I.x}</button></div>`).join('') || '<p class="pp-none">Nothing yet.</p>'}</div></section>`;
    } else if (tab === 'chats') {
      body = `<section class="pp-sec">${items.map(row).join('') || '<p class="pp-none">No chats yet.</p>'}</section>`;
    } else {
      const agents = orderedProfiles().filter((q) => ready(q) && !q.extra);
      body = `<section class="pp-sec pp-pm"><h3>Project manager</h3><p class="muted">A copy of the Coordinator that only looks after this project: it keeps the chats on track and Project.md up to date, and reports to your main Coordinator. Talk to it here, or manage everything through the main Coordinator.</p>
        <div class="set-row"><div class="set-t"><b>Turn on the project manager</b><small>Uses its agent's allowance only when it's asked something.</small></div><div class="set-c">${swHub(pm.on, 'data-pp-pm="toggle"')}</div></div>
        <div class="set-row"><div class="set-t"><b>Agent</b></div><div class="set-c"><select id="pp-pm-agent" class="co-sel">${agents.map((q) => `<option value="${esc(q.id)}"${(pm.account || S.hubSettings.coordinator?.account) === q.id ? ' selected' : ''}>${esc(nameOf(q))}</option>`).join('')}</select>${pm.on ? '<button class="btn sm ghost" data-pp-pm="save" type="button">Save</button>' : ''}</div></div>
        ${pm.on && pmS ? `<div class="btns"><button class="btn" data-pp-pmopen type="button">Open the manager chat</button></div>` : ''}</section>`;
    }
    put($('stage'), `<div class="page"><div class="pp">
      <button class="pg-back" data-back="projects" type="button">${I.left}Projects</button>
      <header class="pp-head"><i class="pp-dot" style="--c:${projColor(p)}"></i><div class="pp-id"><h1>${esc(p.name)}</h1><p>${projFolders(p).length ? esc(shortPath(projFolders(p)[0])) : 'No folder'}${pm.on ? ' · Managed' : ''}</p></div>
        <div class="pp-acts"><button class="btn ghost" data-pp-setup type="button">Edit setup</button>${projFolders(p).length ? `<button class="btn ghost" data-pj-files="${esc(p.id)}" type="button">Files</button>` : ''}<button class="btn" data-pj-chat="${esc(p.id)}" type="button">${I.plus}New chat</button></div></header>
      <nav class="pp-tabs">${tabs.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-pp-tab="${k}" type="button">${l}</button>`).join('')}</nav>
      <div class="pp-body">${body}</div>
    </div></div>`);
    if (tab === 'doc' && !S.projDoc) loadProjDoc();
    renderProjSheet();
  }
  function renderProjSheet() {
    const m = $('modal');
    const e = S.projEdit;
    if (!e) { if (m.__pj) { closeModal(); m.__pj = false; } return; }
    m.__pj = true; openModal();
    const tab = S.projTab || 'setup';
    const live = e.id ? projectById(e.id) : null;
    const mem = live?.memory || [];
    const conds = orderedProfiles().filter((p) => ready(p) && p.provider !== 'gemini');
    const setup = `
      <label class="fl">Name<input id="pj-name" value="${esc(e.name)}" placeholder="e.g. OreRadar app" maxlength="60" /></label>
      <div class="fl">Colour<div class="swatches sm">${Object.entries(COLORS).map(([k, c]) => `<button class="sw${(e.color || 'grey') === k ? ' on' : ''}" style="--c:${c}" data-pj-color="${k}" type="button" title="${k}"></button>`).join('')}</div></div>
      <div class="fl">Folders<span class="fl-h">Agents can open all of these. The first is where they start.</span>
        <div class="pjs-folders">${e.folders.map((f, i) => `<div class="pjs-f">${I.folder}<span title="${esc(f)}">${esc(f)}</span>${i === 0 ? '<em>Start here</em>' : `<button class="link-btn" data-pj-first="${i}" type="button">Start here</button>`}<button class="icon-btn sm" data-pj-rmf="${i}" type="button" title="Remove">${I.x}</button></div>`).join('') || '<div class="pjs-none">No folders yet.</div>'}</div>
        <button class="btn sm ghost" data-pj-addf type="button">${I.plus}Add folder</button></div>
      <label class="fl">Notes for the agents<textarea id="pj-notes" rows="4" placeholder="What this project is, rules, where things live.">${esc(e.notes)}</textarea></label>`;
    const team = `<div style="display:none">
      <div class="fl">Conductor<span class="fl-h">One agent who keeps the project on track. Any other agent with Bypass permissions writes a plan first, and the Conductor approves it or asks for changes before anything is changed.</span>
        <div class="cond-pick">${[`<button class="cp${!e.conductor ? ' on' : ''}" data-pj-cond="" type="button"><span class="cp-none">${I.x}</span><span>Nobody</span></button>`, ...conds.map((p) => `<button class="cp${e.conductor === p.id ? ' on' : ''}" data-pj-cond="${esc(p.id)}" type="button">${av(p, 'xs')}<span>${esc(nameOf(p))}</span></button>`)].join('')}</div>
        </div></div>
      <div class="fl">Team memory<span class="fl-h">Shared by every agent on this project. Agents add to it themselves when they learn something worth keeping.</span>
        ${e.id ? `<div class="mem-add"><input id="mem-new" placeholder="Add something every agent should know" maxlength="400" /><button class="btn sm" data-mem-add type="button">Add</button></div>
        <div class="mem-list">${mem.slice().reverse().map((x) => `<div class="mem-row"><span class="mem-t">${esc(x.text)}</span><small>${esc(x.by === 'me' ? 'You' : nameFor(x.by))} · ${esc(ago(x.time))}</small><button class="icon-btn sm" data-mem-del="${esc(x.id)}" type="button" title="Forget this">${I.x}</button></div>`).join('') || '<div class="pjs-none">Nothing yet.</div>'}</div>` : '<div class="pjs-none">Create the project first.</div>'}</div>`;
    put(m, `<div class="dialog pjsheet" role="dialog" aria-label="${e.id ? 'Edit project' : 'New project'}">
      <div class="pjs-h"><h3>${e.id ? esc(e.name || 'Edit project') : 'New project'}</h3><button class="icon-btn sm" data-pj-cancel type="button" title="Close">${I.x}</button></div>
      <div class="pjs-body">${setup}</div>
      <div class="pjs-foot">${e.id ? `<button class="btn ghost danger" data-pj-del="${esc(e.id)}" type="button">Delete</button>` : ''}<span class="grow"></span><button class="btn ghost" data-pj-cancel type="button">Cancel</button><button class="btn" data-pj-save type="button">${e.id ? 'Save' : 'Create project'}</button></div>
    </div>`);
    m.onclick = (ev) => { if (ev.target === m) { S.projEdit = null; renderProjSheet(); } };
  }
  const keepProjFields = () => { if (!S.projEdit) return; if ($('pj-name')) S.projEdit.name = $('pj-name').value; if ($('pj-notes')) S.projEdit.notes = $('pj-notes').value; };
  async function memoryOp(body) {
    try { S.projects = (await api('/api/projects', { op: 'memory', id: S.projEdit.id, ...body })).projects; } catch (er) { toast(er.message, true); }
    renderProjSheet();
  }

  /* ---------- scripts + schedules ---------- */
  async function loadSched() { try { S.sched = await api('/api/schedules'); } catch (e) { toast(e.message, true); S.sched = { schedules: [], runs: [], scripts: [], dirs: [] }; } }
  const everyText = (e) => (e?.type === 'interval' ? (e.minutes % 1440 === 0 ? `Every ${e.minutes / 1440 === 1 ? 'day' : e.minutes / 1440 + ' days'}` : e.minutes % 60 === 0 ? `Every ${e.minutes / 60 === 1 ? 'hour' : e.minutes / 60 + ' hours'}` : `Every ${e.minutes} minutes`) : `${(e?.days?.length || 7) === 7 ? 'Every day' : (e.days || []).map((d) => 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')[d]).join(', ')} at ${e?.time || '09:00'}`);
  const kindTag = (k) => `<span class="ktag">${esc(k.toUpperCase())}</span>`;
  function runRow(r) {
    return `<div class="run${r.ok === false ? ' bad' : ''}" data-key="r${esc(r.id)}"><span class="run-st">${r.ended ? (r.ok ? I.tick : I.x) : '<span class="tspin"></span>'}</span><span class="grow"><b>${esc(r.name)}</b><small>${esc(fmtWhen(r.started))}${r.ended ? ` · took ${esc(dur(new Date(r.ended) - new Date(r.started)))}` : ' · running'}</small></span>${r.session ? `<button class="btn sm ghost" data-open="${esc(r.session)}" type="button">Open chat</button>` : ''}${!r.ended && r.kind === 'script' ? `<button class="btn sm ghost" data-run-stop="${esc(r.id)}" type="button">Stop</button>` : ''}<button class="icon-btn sm" data-run-out="${esc(r.id)}" type="button" title="Show output">${I.down}</button></div>${S.runOpen === r.id ? `<pre class="run-out">${esc(r.out || '(no output)')}</pre>` : ''}`;
  }
  function renderScripts() {
    $('stage').__mode = 'scripts';
    if (!S.sched) { put($('stage'), `<div class="page solid"><div class="col wide">${skelHead()}${skelRows(6)}</div></div>`); loadSched().then(render); return; }
    const sc = S.sched.scripts;
    if (!sc.some((x) => x.path === S.scSel)) S.scSel = sc[0]?.path || '';
    const cur = sc.find((x) => x.path === S.scSel);
    const runs = cur ? S.sched.runs.filter((r) => r.kind === 'script' && r.name === cur.name).slice(0, 8) : [];
    const live = runs.find((r) => !r.ended);
    const kindName = { ps1: 'PowerShell', bat: 'Batch', cmd: 'Batch', js: 'Node.js', mjs: 'Node.js', cjs: 'Node.js', py: 'Python', sh: 'Bash' };
    const list = sc.map((x) => `<button class="sc-item${x.path === S.scSel ? ' on' : ''}" data-sc-pick="${esc(x.path)}" data-key="s${esc(x.path)}" type="button">
        <span class="sc-ext">${esc(x.kind)}</span><span class="sc-it"><b>${esc(x.name.replace(/\.[^.]+$/, ''))}</b><small>${esc(x.about || 'No description')}</small></span>${x.schedules ? `<span class="sc-sch" title="Scheduled">${I.clock}</span>` : ''}</button>`).join('');
    const detail = !cur ? `<div class="sc-none"><h3>No scripts yet</h3><p>Put .ps1, .bat, .js, .py or .sh files in ${esc(shortPath(S.sched.home))}, add a folder you already use, or ask an agent to save one here.</p></div>` : `
      <div class="sc-d-head"><div><h2>${esc(cur.name)}</h2><p>${esc(cur.about || 'No description. Add a comment on the first line to describe it.')}</p></div>
        <div class="sc-d-acts"><button class="btn ghost" data-sc-view="${esc(cur.path)}" type="button">${I.code}Open</button><button class="btn ghost" data-sc-sched="${esc(cur.path)}" type="button">${I.clock}Schedule</button>${live ? `<button class="btn ghost" data-run-stop="${esc(live.id)}" type="button">Stop</button>` : `<button class="btn" data-sc-run="${esc(cur.path)}" type="button">${I.play}Run now</button>`}</div></div>
      ${cur.notes?.length ? `<ul class="sc-notes">${cur.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <dl class="sc-facts"><div><dt>Type</dt><dd>${esc(kindName[cur.kind] || cur.kind.toUpperCase())}</dd></div><div><dt>Changed</dt><dd>${esc(ago(cur.modified))}</dd></div><div><dt>Schedules</dt><dd>${cur.schedules || 'None'}</dd></div><div class="wide"><dt>File</dt><dd title="${esc(cur.path)}">${esc(shortPath(cur.path))}</dd></div></dl>
      <h3 class="sc-h3">Runs</h3>
      ${runs.length ? `<div class="sc-runs">${runs.map(runRow).join('')}</div>` : '<p class="sc-empty">Not run yet.</p>'}`;
    put($('stage'), `<div class="page solid"><div class="col wide pg">
      <header class="pg-top row-top"><div><h1>Scripts <span class="beta">Beta</span></h1><p>Small programs that do a job on this PC. Run one now, put it on a schedule, or let an agent save new ones here.</p></div>
        <div class="btns"><button class="btn ghost" data-sc-dir type="button">${I.folder}Add a folder</button><button class="btn" data-sc-new type="button">${I.plus}New script</button></div></header>
      <div class="beta-line">Scripts is in beta. Agents can save their scripts in ${esc(shortPath(S.sched.home))} so you can run or schedule them here.</div>
      <div class="sc-split"><nav class="sc-list">${list || '<p class="sc-empty">Nothing here yet.</p>'}
        <div class="sc-dirs">${S.sched.dirs.map((d) => `<span title="${esc(d)}">${I.folder}${esc(shortPath(d))}${d !== S.sched.home ? `<button data-sc-undir="${esc(d)}" type="button" title="Stop looking here">${I.x}</button>` : ''}</span>`).join('')}</div></nav>
        <section class="sc-detail">${detail}</section></div>
    </div></div>`);
    renderSchedSheet();
  }
  function renderSchedules() {
    $('stage').__mode = 'schedules';
    if (!S.sched) { put($('stage'), `<div class="page solid"><div class="col wide">${skelHead()}${skelRows(6)}</div></div>`); loadSched().then(render); return; }
    const list = S.sched.schedules;
    put($('stage'), `<div class="page solid"><div class="col wide">
      <div class="pg-head"><div><h2>Schedules</h2><p class="muted">Jobs that run by themselves: a script, or a message to an agent. AgentDock needs to be running for them to happen.</p></div>
        <button class="btn" data-sch-new type="button">${I.plus}New schedule</button></div>
      ${list.length ? `<div class="list-card">${list.map((s) => { const p = s.kind === 'agent' ? profile(s.target?.agent) : null; return `<div class="sch-row${s.on === false ? ' off' : ''}" data-key="sch${esc(s.id)}">
          <span class="sch-ic">${s.kind === 'agent' ? av(p, 'sm') : kindTag((s.target?.path || '').split('.').pop() || 'script')}</span>
          <span class="grow"><b>${esc(s.name)}</b><small>${esc(everyText(s.every))}${s.on !== false && s.next ? ` · next ${esc(fmtWhen(s.next))}` : s.on === false ? ' · paused' : ''}${s.lastRun ? ` · last ${esc(ago(s.lastRun))}` : ''}</small></span>
          <button class="btn sm ghost" data-sch-run="${esc(s.id)}" type="button">${I.play}Run now</button><button class="btn sm ghost" data-sch-edit="${esc(s.id)}" type="button">Edit</button>${swHub(s.on !== false, `data-sch-toggle="${esc(s.id)}" title="${s.on === false ? 'Resume' : 'Pause'}"`)}</div>`; }).join('')}</div>`
        : `<div class="pj-empty"><span class="pj-mark big" style="--c:#71717a">${I.clock}</span><b>Nothing scheduled</b><p>Ask an agent to check something every morning, or run a script every hour.</p><button class="btn" data-sch-new type="button">${I.plus}New schedule</button></div>`}
      ${S.sched.runs.length ? `<h3 class="sub-h">Recent runs</h3><div class="list-card">${S.sched.runs.slice(0, 20).map(runRow).join('')}</div>` : ''}
    </div></div>`);
    renderSchedSheet();
  }
  function renderSchedSheet() {
    const m = $('modal');
    const e = S.schEdit;
    if (!e) { if (m.__sch) { closeModal(); m.__sch = false; } return; }
    m.__sch = true; openModal();
    const days = e.every.days || [0, 1, 2, 3, 4, 5, 6];
    const agents = orderedProfiles().filter((p) => ready(p) && p.provider !== 'gemini');
    const p = profile(e.target.agent);
    put(m, `<div class="dialog schsheet" role="dialog" aria-label="Schedule">
      <div class="pjs-h"><h3>${e.id ? 'Edit schedule' : 'New schedule'}</h3><button class="icon-btn sm" data-sch-cancel type="button" title="Close">${I.x}</button></div>
      <div class="mseg"><button class="${e.kind === 'agent' ? 'on' : ''}" data-sch-kind="agent" type="button">Ask an agent</button><button class="${e.kind === 'script' ? 'on' : ''}" data-sch-kind="script" type="button">Run a script</button></div>
      <label class="fl">Name<input id="sch-name" value="${esc(e.name)}" placeholder="${e.kind === 'agent' ? 'e.g. Morning check' : 'e.g. Nightly backup'}" maxlength="60" /></label>
      ${e.kind === 'agent' ? `<div class="fl">Agent<div class="cond-pick">${agents.map((q) => `<button class="cp${e.target.agent === q.id ? ' on' : ''}" data-sch-agent="${esc(q.id)}" type="button">${av(q, 'xs')}<span>${esc(nameOf(q))}</span></button>`).join('')}</div></div>
        ${p && modelsFor(p.provider).length ? `<div class="fl">Model<div class="mseg wrap">${modelsFor(p.provider).map((x) => `<button class="${(e.target.model || '') === x.id ? 'on' : ''}" data-sch-model="${esc(x.id)}" type="button">${esc(x.label)}</button>`).join('')}</div></div>` : ''}
        <label class="fl">What should it do?<textarea id="sch-prompt" rows="4" placeholder="e.g. Check the Play Console for new reviews and summarise them.">${esc(e.target.prompt || '')}</textarea></label>
        <div class="set-row tight"><div class="set-t"><b>Bypass permissions</b><small>Let it edit files, run commands and use the browser.</small></div><div class="set-c">${swHub(e.target.work, 'data-sch-work')}</div></div>`
      : `<div class="fl">Script<div class="sch-scripts">${S.sched.scripts.map((s) => `<button class="${e.target.path === s.path ? 'on' : ''}" data-sch-script="${esc(s.path)}" type="button">${kindTag(s.kind)}<span>${esc(s.name)}</span></button>`).join('') || '<div class="pjs-none">No scripts yet. Add some on the Scripts page.</div>'}</div></div>`}
      <div class="fl">When<div class="mseg"><button class="${e.every.type !== 'interval' ? 'on' : ''}" data-sch-every="daily" type="button">At a time</button><button class="${e.every.type === 'interval' ? 'on' : ''}" data-sch-every="interval" type="button">Every…</button></div>
        ${e.every.type === 'interval' ? `<div class="mseg wrap" style="margin-top:8px">${[[15, '15 min'], [30, '30 min'], [60, 'Hour'], [180, '3 hours'], [360, '6 hours'], [720, '12 hours'], [1440, 'Day']].map(([v, l]) => `<button class="${Number(e.every.minutes) === v ? 'on' : ''}" data-sch-min="${v}" type="button">${l}</button>`).join('')}</div>`
        : `<div class="sch-when"><input id="sch-time" type="time" value="${esc(e.every.time || '09:00')}" /><div class="days">${'SMTWTFS'.split('').map((d, i) => `<button class="${days.includes(i) ? 'on' : ''}" data-sch-day="${i}" type="button" title="${'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')[i]}">${d}</button>`).join('')}</div></div>`}</div>
      <div class="pjs-foot">${e.id ? `<button class="btn ghost danger" data-sch-del="${esc(e.id)}" type="button">Delete</button>` : ''}<span class="grow"></span><button class="btn ghost" data-sch-cancel type="button">Cancel</button><button class="btn" data-sch-save type="button">${e.id ? 'Save' : 'Create'}</button></div>
    </div>`);
    m.onclick = (ev) => { if (ev.target === m) { S.schEdit = null; renderSchedSheet(); } };
  }
  const keepSchFields = () => { const e = S.schEdit; if (!e) return; if ($('sch-name')) e.name = $('sch-name').value; if ($('sch-prompt')) e.target.prompt = $('sch-prompt').value; if ($('sch-time')) e.every.time = $('sch-time').value; };
  function newSchedule(kind = 'agent', extra = {}) {
    const first = orderedProfiles().find((p) => ready(p) && p.provider !== 'gemini');
    return { kind, name: '', every: { type: 'daily', time: '09:00', days: [1, 2, 3, 4, 5] }, target: kind === 'agent' ? { agent: first?.id || '', model: '', prompt: '', work: false } : { path: '' }, ...extra };
  }
  async function viewScript(path) {
    try { const f = await api('/api/fs/read?path=' + encodeURIComponent(path)); S.fs.file = f; setTool('files'); renderFilesTool(); } catch (e) { toast(e.message, true); }
  }
  async function schedClick(t) {
    let el;
    const after = (r) => { S.sched = { ...S.sched, ...r }; render(); };
    if (t('[data-sc-new]')) {
      const name = await askText('New script', 'Name it, ending in .ps1, .bat, .js or .py', 'my-script.ps1');
      if (!name) return true;
      try { after(await api('/api/scripts/save', { name, text: name.endsWith('.ps1') ? '# What this script does\n' : name.endsWith('.py') ? '# What this script does\n' : '// What this script does\n' })); toast('Made. Open it with View, or ask an agent to fill it in.'); } catch (e) { toast(e.message, true); }
      return true;
    }
    if (t('[data-sc-dir]')) { const f = await pickFolder(''); if (f) { try { after(await api('/api/scripts/dirs', { dirs: [...S.sched.dirs.filter((d) => d !== S.sched.home), f] })); } catch (e) { toast(e.message, true); } } return true; }
    if ((el = t('[data-sc-undir]'))) { try { after(await api('/api/scripts/dirs', { dirs: S.sched.dirs.filter((d) => d !== S.sched.home && d !== el.dataset.scUndir) })); } catch (e) { toast(e.message, true); } return true; }
    if ((el = t('[data-sc-pick]'))) { S.scSel = el.dataset.scPick; render(); return true; }
    if ((el = t('[data-sc-run]'))) { try { after(await api('/api/scripts/run', { path: el.dataset.scRun })); toast('Running.'); pollRuns(); } catch (e) { toast(e.message, true); } return true; }
    if ((el = t('[data-sc-view]'))) { viewScript(el.dataset.scView); return true; }
    if ((el = t('[data-sc-sched]'))) { S.schEdit = newSchedule('script', { name: el.dataset.scSched.split('\\').pop() }); S.schEdit.target.path = el.dataset.scSched; renderSchedSheet(); return true; }
    if ((el = t('[data-run-out]'))) { S.runOpen = S.runOpen === el.dataset.runOut ? null : el.dataset.runOut; render(); return true; }
    if ((el = t('[data-run-stop]'))) { try { after(await api('/api/runs/stop', { id: el.dataset.runStop })); } catch (e) { toast(e.message, true); } return true; }
    if (t('[data-sch-new]')) { S.schEdit = newSchedule(); renderSchedSheet(); return true; }
    if ((el = t('[data-sch-edit]'))) { const s = S.sched.schedules.find((y) => y.id === el.dataset.schEdit); S.schEdit = JSON.parse(JSON.stringify(s)); renderSchedSheet(); return true; }
    if ((el = t('[data-sch-run]'))) { try { after(await api('/api/schedules/run', { id: el.dataset.schRun })); toast('Started.'); pollRuns(); } catch (e) { toast(e.message, true); } return true; }
    if ((el = t('[data-sch-toggle]'))) { try { after(await api('/api/schedules/toggle', { id: el.dataset.schToggle })); } catch (e) { toast(e.message, true); } return true; }
    if (t('[data-sch-cancel]')) { S.schEdit = null; renderSchedSheet(); return true; }
    const e = S.schEdit;
    if (!e) return false;
    if ((el = t('[data-sch-kind]'))) { keepSchFields(); S.schEdit = { ...newSchedule(el.dataset.schKind), id: e.id, name: e.name, every: e.every }; renderSchedSheet(); return true; }
    if ((el = t('[data-sch-agent]'))) { keepSchFields(); e.target.agent = el.dataset.schAgent; e.target.model = ''; renderSchedSheet(); return true; }
    if ((el = t('[data-sch-model]'))) { keepSchFields(); e.target.model = el.dataset.schModel; renderSchedSheet(); return true; }
    if (t('[data-sch-work]')) { keepSchFields(); e.target.work = !e.target.work; renderSchedSheet(); return true; }
    if ((el = t('[data-sch-script]'))) { keepSchFields(); e.target.path = el.dataset.schScript; if (!e.name) e.name = el.dataset.schScript.split('\\').pop(); renderSchedSheet(); return true; }
    if ((el = t('[data-sch-every]'))) { keepSchFields(); e.every = el.dataset.schEvery === 'interval' ? { type: 'interval', minutes: 60 } : { type: 'daily', time: '09:00', days: [1, 2, 3, 4, 5] }; renderSchedSheet(); return true; }
    if ((el = t('[data-sch-min]'))) { keepSchFields(); e.every.minutes = Number(el.dataset.schMin); renderSchedSheet(); return true; }
    if ((el = t('[data-sch-day]'))) { keepSchFields(); const d = Number(el.dataset.schDay); const days = e.every.days || [0, 1, 2, 3, 4, 5, 6]; e.every.days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort(); renderSchedSheet(); return true; }
    if (t('[data-sch-save]')) { keepSchFields(); try { after(await api('/api/schedules/save', { schedule: e })); S.schEdit = null; renderSchedSheet(); toast('Schedule saved.'); } catch (er) { toast(er.message, true); } return true; }
    if ((el = t('[data-sch-del]'))) {
      const id = el.dataset.schDel; S.schEdit = null; renderSchedSheet();
      await new Promise((r) => setTimeout(r, 180));
      if (!(await ask('Delete this schedule?', 'It stops running. Past runs stay in the list.'))) return true;
      try { after(await api('/api/schedules/delete', { id })); } catch (er) { toast(er.message, true); }
      return true;
    }
    return false;
  }
  let runPoll = null;
  function pollRuns() {
    clearTimeout(runPoll);
    runPoll = setTimeout(async () => {
      if (S.view !== 'scripts' && S.view !== 'schedules') return;
      await loadSched(); render();
      if (S.sched.runs.some((r) => !r.ended)) pollRuns();
    }, 1500);
  }

  /* ---------- GitHub ---------- */
  async function loadGh() {
    try { S.gh = (await api('/api/github/status')).github; } catch (e) { S.gh = { error: e.message }; }
    if (S.gh?.signedIn && !S.ghRepos) { try { S.ghRepos = (await api('/api/github/repos')).repos; } catch (e) { S.ghRepos = []; toast(e.message, true); } }
    if (S.view === 'github') render();
  }
  async function loadGit() {
    const out = {};
    await Promise.all(S.projects.map(async (p) => { const f = projFolders(p)[0]; if (!f) return; try { out[p.id] = (await api('/api/git/status?folder=' + encodeURIComponent(f))).git; } catch {} }));
    S.git = out;
    if (S.view === 'github') render();
  }
  function renderGithub() {
    $('stage').__mode = 'github';
    if (!S.gh) { put($('stage'), `<div class="page solid"><div class="col wide">${skelHead()}${skelRows(5)}</div></div>`); loadGh(); loadGit(); return; }
    const g = S.gh;
    // Three steps, one at a time: get the GitHub tool, sign in, then pick repos.
    const step = !g.installed ? 1 : !g.signedIn ? 2 : 3;
    const steps = ['Get GitHub tool', 'Sign in', 'Pick repos'].map((l, i) => `<li class="${i + 1 < step ? 'done' : i + 1 === step ? 'now' : ''}"><span>${i + 1 < step ? I.tick : i + 1}</span>${l}</li>`).join('');
    let connect = '';
    if (step === 1) connect = `<div class="gh-step"><h3>Connect GitHub</h3><p>AgentDock signs in with GitHub's own free tool, so your password never touches the app. It isn't on this PC yet.</p>
      ${g.installing ? '<div class="gh-wait"><span class="spinner"></span>Installing… Windows may ask you to allow it.</div>' : `<button class="btn" data-gh-install type="button">Install and connect</button>${g.installError ? `<p class="gh-err">${esc(g.installError)}</p>` : ''}`}</div>`;
    else if (step === 2) connect = `<div class="gh-step"><h3>Sign in to GitHub</h3>${g.pending ? `<p>GitHub is open in your browser. Type this code there, then press Authorize:</p><div class="gh-code-row"><span class="gh-code">${esc(g.pending.code)}</span><button class="btn ghost" data-gh-copy="${esc(g.pending.code)}" type="button">${I.copy}Copy</button><button class="btn ghost" data-url="${esc(g.pending.url)}" type="button">${I.ext}Open GitHub</button></div><div class="gh-wait"><span class="spinner"></span>Waiting for GitHub…</div>`
      : `<p>Opens GitHub in your browser with a one-time code. After that, agents can clone, commit and push your repos.</p><button class="btn" data-gh-login type="button">Sign in with GitHub</button>`}</div>`;
    const projRows = S.projects.filter((p) => projFolders(p).length).map((p) => {
      const st = S.git?.[p.id];
      const state = !st ? 'Checking…' : !st.repo ? 'Not a Git folder' : `${esc(st.branch)}${st.ahead ? ` · ${st.ahead} to push` : ''}${st.behind ? ` · ${st.behind} to pull` : ''}${st.changes.length ? ` · ${st.changes.length} changed` : ' · up to date'}`;
      const n = st?.changes?.length || 0;
      return `<div class="gr${st && !st.repo ? ' dim' : ''}" data-key="g${esc(p.id)}"><span class="pjr-dot" style="--c:${projColor(p)}"></span><span class="gr-main"><b>${esc(p.name)}</b><span>${state}</span></span>
        <span class="gr-acts">${st?.remote ? `<button class="btn sm ghost" data-url="${esc(st.remote)}" type="button">View</button>` : ''}${st?.behind ? `<button class="btn sm ghost" data-git-pull="${esc(p.id)}" type="button">Pull</button>` : ''}${st?.repo && (n || st.ahead) ? `<button class="btn sm" data-git-commit="${esc(p.id)}" type="button">${n ? 'Commit and push' : 'Push'}</button>` : ''}</span></div>`;
    }).join('');
    const q = (S.ghQ || '').toLowerCase();
    const repos = (S.ghRepos || []).filter((r) => !q || (r.nameWithOwner + ' ' + (r.description || '')).toLowerCase().includes(q));
    const repoRow = (r) => { const has = S.projects.some((p) => (p.notes || '').includes('github.com/' + r.nameWithOwner));
      return `<div class="gr" data-key="r${esc(r.nameWithOwner)}"><span class="gr-main"><b>${esc(r.nameWithOwner)}${r.isPrivate ? '<em class="gr-priv">Private</em>' : ''}</b><span>${esc(r.description || r.primaryLanguage?.name || 'No description')} · updated ${esc(ago(r.updatedAt))}</span></span>
        <span class="gr-acts">${has ? '<span class="gr-ok">In AgentDock</span>' : `<button class="btn sm ghost" data-gh-clone="${esc(r.nameWithOwner)}" type="button">Add to AgentDock</button>`}</span></div>`; };
    put($('stage'), `<div class="page solid"><div class="col wide pg">
      <header class="pg-top row-top"><div><h1>GitHub</h1><p>Connect once, then add your repos as projects so agents can work in them and push their changes.</p></div>
        ${g.signedIn ? `<div class="gh-me">${g.avatar ? `<img src="${esc(g.avatar)}" alt="" />` : ''}<span><b>${esc(g.login)}</b><button class="link" data-gh-logout type="button">Sign out</button></span></div>` : ''}</header>
      ${step < 3 ? `<ol class="gh-steps">${steps}</ol>${connect}` : ''}
      ${projRows ? `<h2 class="pg-h2">Your projects</h2><div class="gt">${projRows}</div>` : ''}
      ${g.signedIn ? `<div class="pg-h2 with-tools"><h2>Your repos</h2><label class="psearch sm">${I.search}<input id="gh-q" value="${esc(S.ghQ || '')}" placeholder="Search repos" autocomplete="off" /></label></div>
        <p class="pg-sub">Add to AgentDock copies the repo to a folder you pick and makes it a project.</p>
        <div class="gt">${S.ghRepos ? repos.slice(0, 80).map(repoRow).join('') || '<p class="pg-empty">No repos match.</p>' : skelRows(4)}</div>` : ''}
    </div></div>`);
    // While signing in or installing, check every few seconds so the page moves on by itself.
    clearTimeout(S.ghPoll);
    if (S.view === 'github' && (g.pending || g.installing)) S.ghPoll = setTimeout(async () => { const before = S.gh; try { S.gh = (await api('/api/github/status')).github; } catch {} if (S.gh?.signedIn && !before?.signedIn) { S.ghRepos = null; toast('GitHub connected.'); loadGh(); } if (S.gh?.installed && !before?.installed) toast('Installed. Now sign in.'); if (S.view === 'github') render(); }, 3000);
  }
  async function githubClick(t) {
    let el;
    if (t('[data-gh-install]')) {
      try { await api('/api/github/install', {}); S.gh = { installed: false, installing: true }; render(); } catch (e) { toast(e.message, true); }
      return true;
    }
    if (t('[data-gh-login]')) { try { const r = await api('/api/github/login', {}); copyText(r.code); openUrl(r.url); S.gh = { ...S.gh, pending: r }; toast('Code copied. Paste it on the GitHub page.'); render(); } catch (e) { toast(e.message, true); } return true; }
    if ((el = t('[data-gh-copy]'))) { copyText(el.dataset.ghCopy); return true; }
    if (t('[data-gh-refresh]')) { S.gh = null; S.ghRepos = null; render(); return true; }
    if (t('[data-gh-logout]')) { if (!(await ask('Sign out of GitHub?', 'Agents won\'t be able to push until you sign in again.', 'Sign out'))) return true; try { S.gh = (await api('/api/github/logout', {})).github; S.ghRepos = null; } catch (e) { toast(e.message, true); } render(); return true; }
    if ((el = t('[data-gh-clone]'))) {
      const into = await pickFolder('');
      if (!into) return true;
      toast('Cloning…');
      try { const r = await api('/api/github/clone', { repo: el.dataset.ghClone, into }); S.projects = r.projects; toast(`Cloned to ${r.folder} and made a project.`); } catch (e) { toast(e.message, true); }
      render(); return true;
    }
    if ((el = t('[data-git-pull]'))) { const p = projectById(el.dataset.gitPull); try { S.git[p.id] = (await api('/api/git/pull', { folder: projFolders(p)[0] })).git; toast('Up to date.'); } catch (e) { toast(e.message, true); } render(); return true; }
    if ((el = t('[data-git-commit]'))) {
      const p = projectById(el.dataset.gitCommit);
      const st = S.git[p.id];
      const msg = st.changes.length ? await askText('Commit and push', `${st.changes.length} changed file${st.changes.length > 1 ? 's' : ''} in ${p.name}. Say what changed:`, '') : 'Push';
      if (!msg) return true;
      try { S.git[p.id] = (await api('/api/git/commit', { folder: projFolders(p)[0], message: msg, push: true })).git; toast('Pushed to GitHub.'); } catch (e) { toast(e.message, true); }
      render(); return true;
    }
    return false;
  }

  /* ---------- a small text box sheet ---------- */
  function askText(title, help, value = '') {
    return new Promise((resolve) => {
      const m = $('modal');
      m.innerHTML = `<div class="dialog" role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3><p>${esc(help)}</p><input id="ask-in" class="ask-in" value="${esc(value)}" /><div class="btns"><button class="btn ghost" data-ask="no" type="button">Cancel</button><button class="btn" data-ask="yes" type="button">OK</button></div></div>`;
      m.__h = null; openModal();
      const i = $('ask-in'); setTimeout(() => { i.focus(); i.select(); }, 30);
      const done = (v) => { closeModal(); resolve(v); };
      m.onclick = (e) => { const b = e.target.closest('[data-ask]'); if (b) done(b.dataset.ask === 'yes' ? i.value.trim() : null); else if (e.target === m) done(null); };
      i.onkeydown = (e) => { if (e.key === 'Enter') done(i.value.trim()); if (e.key === 'Escape') done(null); };
    });
  }
  /* ---------- Ctrl K: search everything ---------- */
  const APP_VERSION = '1.9.1';
  S.cmd = { q: '', i: 0, hits: [], msgHits: [], timer: null };
  function cmdActions() {
    return [
      ['New chat', 'Ctrl N', () => go('chat', { curId: null })],
      ['New group chat', 'Ctrl G', () => { S.gEdit = null; S.gSetup = newSetup(); go('groupNew'); }],
      ['Projects', '', () => { S.projEdit = null; go('projects'); }],
      ['Agents', '', () => go('agents')],
      ['Add an agent', '', () => go('add')],
      ['Scripts', '', () => { S.sched = null; go('scripts'); }],
      ['Schedules', '', () => { S.sched = null; go('schedules'); }],
      ['Plugins', '', () => { S.plugins = null; go('plugins'); }],
      ['GitHub', '', () => { S.gh = null; go('github'); }],
      ['Settings', 'Ctrl ,', () => go('settings')],
      ['Shortcuts', 'Ctrl /', () => { S.setTab = 'keys'; go('settings'); }],
      ['Logs', '', () => { S.setTab = 'logs'; S.logs = null; go('settings'); }],
      [S.prefs.theme === 'light' ? 'Dark theme' : 'Light theme', '', () => { S.prefs.theme = S.prefs.theme === 'light' ? 'dark' : 'light'; savePrefs(); applyPrefs(); render(); }],
      ['Show or hide the right panel', 'Ctrl J', () => { store.set('panel', !store.get('panel', false)); renderPanel(); glue(); }],
      ...visTools().map(([k, label], i) => [`Open ${label}`, `Ctrl ${i + 1}`, () => setTool(k)]),
      ...(S.cur ? [['Save this chat as PDF', '', () => exportChat('pdf')], ['Save this chat as a web page', '', () => exportChat('html')], ['Save this chat as Markdown', '', () => exportChat('md')]] : []),
    ];
  }
  function openCmd() {
    let el = $('cmdk');
    if (!el) { el = document.createElement('div'); el.id = 'cmdk'; el.className = 'cmdk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Search'); document.body.appendChild(el); el.innerHTML = `<div class="ck-card"><label class="ck-in">${I.search}<input id="ck-q" placeholder="Search chats, messages and actions" autocomplete="off" spellcheck="false" /><kbd>Esc</kbd></label><div class="ck-list" id="ck-list" role="listbox"></div></div>`; el.addEventListener('mousedown', (e) => { if (e.target === el) closeCmd(); }); }
    S.cmd.q = ''; S.cmd.i = 0; S.cmd.msgHits = [];
    $('ck-q').value = '';
    drawCmd();
    el.classList.add('on');
    $('ck-q').focus();
    syncBrowser();
  }
  function closeCmd() { const el = $('cmdk'); if (!el) return; el.classList.remove('on'); setTimeout(syncBrowser, 10); }
  function drawCmd() {
    const q = S.cmd.q.trim().toLowerCase();
    const acts = cmdActions().filter(([l]) => !q || l.toLowerCase().includes(q)).slice(0, q ? 6 : 8).map(([l, k, fn]) => ({ kind: 'act', label: l, key: k, fn }));
    const chats = sideItems().filter((it) => !q || ((it.x?.title || it.g?.title || '') + ' ' + (it.x ? nameFor(it.x.account) : '')).toLowerCase().includes(q)).slice(0, q ? 8 : 5)
      .map((it) => ({ kind: 'chat', label: it.x?.title || it.g?.title || 'Chat', sub: it.x ? nameFor(it.x.account) : 'Group', it }));
    const shown = new Set(chats.map((c) => c.it.id));
    const msgs = S.cmd.msgHits.filter((h) => !shown.has(h.id) && h.snippet !== h.title).map((h) => ({ kind: 'msg', label: h.title, sub: h.snippet, h }));
    S.cmd.hits = [...(q ? [] : []), ...chats, ...msgs, ...acts];
    if (q) S.cmd.hits = [...chats, ...msgs, ...acts];
    else S.cmd.hits = [...acts.slice(0, 4), ...chats, ...acts.slice(4)];
    S.cmd.i = Math.min(S.cmd.i, Math.max(0, S.cmd.hits.length - 1));
    let lastKind = '';
    const head = { act: 'Actions', chat: 'Chats', msg: 'In messages' };
    $('ck-list').innerHTML = S.cmd.hits.map((h, i) => {
      const sec = h.kind !== lastKind ? `<div class="ck-sec">${head[h.kind]}</div>` : '';
      lastKind = h.kind;
      const ic = h.kind === 'act' ? I.right : h.kind === 'chat' ? (h.it.g ? I.users : av(profile(h.it.x.account), 'xs')) : I.search;
      return `${sec}<button class="ck-row${i === S.cmd.i ? ' on' : ''}" data-ck="${i}" type="button" role="option" aria-selected="${i === S.cmd.i}">${ic}<span class="ck-l"><b>${esc(h.label)}</b>${h.sub ? `<small>${h.kind === 'msg' ? hiSnip(h.sub, q) : esc(h.sub)}</small>` : ''}</span>${h.key ? `<kbd>${esc(h.key)}</kbd>` : ''}</button>`;
    }).join('') || `<div class="ck-none">Nothing found for “${esc(S.cmd.q)}”.</div>`;
    $('ck-list').querySelector('.ck-row.on')?.scrollIntoView({ block: 'nearest' });
  }
  const hiSnip = (s, q) => { const e = esc(s); if (!q) return e; const i = e.toLowerCase().indexOf(esc(q).toLowerCase()); return i < 0 ? e : e.slice(0, i) + '<mark>' + e.slice(i, i + esc(q).length) + '</mark>' + e.slice(i + esc(q).length); };
  function runCmd(i) {
    const h = S.cmd.hits[i];
    if (!h) return;
    closeCmd();
    if (h.kind === 'act') h.fn();
    else if (h.kind === 'chat') h.it.g ? go('group', { groupId: h.it.g.id }) : go('chat', { curId: h.it.x.id });
    else { S.find = { q: S.cmd.q.trim(), i: 0, open: true }; h.h.group ? go('group', { groupId: h.h.id }) : go('chat', { curId: h.h.id }); setTimeout(() => { openFind(S.find.q); }, 400); }
  }
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'ck-q') return;
    S.cmd.q = e.target.value; S.cmd.i = 0; drawCmd();
    clearTimeout(S.cmd.timer);
    const q = S.cmd.q.trim();
    if (q.length < 2) { S.cmd.msgHits = []; return; }
    S.cmd.timer = setTimeout(async () => { try { S.cmd.msgHits = (await api('/api/search?q=' + encodeURIComponent(q))).hits || []; if (S.cmd.q.trim() === q) drawCmd(); } catch {} }, 160);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.id !== 'ck-q') return;
    if (e.key === 'ArrowDown') { e.preventDefault(); S.cmd.i = Math.min(S.cmd.hits.length - 1, S.cmd.i + 1); drawCmd(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); S.cmd.i = Math.max(0, S.cmd.i - 1); drawCmd(); }
    if (e.key === 'Enter') { e.preventDefault(); runCmd(S.cmd.i); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCmd(); }
  }, true);
  document.addEventListener('click', (e) => { const r = e.target.closest('[data-ck]'); if (r) runCmd(Number(r.dataset.ck)); });

  /* ---------- Ctrl F: find in this chat (highlights without touching the page) ---------- */
  S.find = { q: '', i: 0, open: false, n: 0 };
  function openFind(q = '') {
    let bar = $('findbar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'findbar'; bar.className = 'findbar'; bar.innerHTML = `${I.search}<input id="find-q" placeholder="Find in this chat" autocomplete="off" spellcheck="false" aria-label="Find in this chat" /><span class="find-n" id="find-n"></span><button data-find="-1" type="button" title="Previous (Shift Enter)">${I.up}</button><button data-find="1" type="button" title="Next (Enter)">${I.down}</button><button data-find-close type="button" title="Close (Esc)">${I.x}</button>`; document.querySelector('.main').appendChild(bar); }
    S.find.open = true; bar.classList.add('on');
    const i = $('find-q'); if (q) i.value = q; S.find.q = i.value;
    setTimeout(() => { i.focus(); i.select(); }, 10);
    S.showAll.add(S.cur?.id || S.group?.id);
    render(); doFind(true);
  }
  function closeFind() { S.find.open = false; $('findbar')?.classList.remove('on'); if (window.CSS?.highlights) { CSS.highlights.delete('find'); CSS.highlights.delete('find-on'); } }
  function doFind(jump = false) {
    if (!window.CSS?.highlights) return;
    CSS.highlights.delete('find'); CSS.highlights.delete('find-on');
    const q = S.find.q.trim().toLowerCase();
    const root = $('thread');
    if (!q || !root) { $('find-n') && ($('find-n').textContent = ''); return; }
    const ranges = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.macts, .who, summary') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = n.nodeValue.toLowerCase();
      for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length); ranges.push(r); }
    }
    S.find.n = ranges.length;
    if (S.find.i >= ranges.length) S.find.i = 0;
    $('find-n').textContent = ranges.length ? `${S.find.i + 1} of ${ranges.length}` : 'No matches';
    if (!ranges.length) return;
    CSS.highlights.set('find', new Highlight(...ranges));
    CSS.highlights.set('find-on', new Highlight(ranges[S.find.i]));
    if (jump) { const r = ranges[S.find.i].getBoundingClientRect(); const sc = $('scroll'); if (sc) sc.scrollTop += r.top - sc.getBoundingClientRect().top - sc.clientHeight / 3; }
  }
  document.addEventListener('input', (e) => { if (e.target.id === 'a-code') { S.code.val = e.target.value; if (S.code.phase === 'error') { S.code.phase = ''; S.code.err = ''; } if (!S.code.id) S.code.id = S.agentId; } });
  document.addEventListener('keydown', (e) => { if (e.target.id === 'a-code' && e.key === 'Enter') { e.preventDefault(); document.querySelector('[data-code]')?.click(); } });
  document.addEventListener('input', (e) => { if (e.target.id === 'find-q') { S.find.q = e.target.value; S.find.i = 0; doFind(true); } });
  document.addEventListener('keydown', (e) => {
    if (e.target.id !== 'find-q') return;
    if (e.key === 'Enter') { e.preventDefault(); S.find.i = (S.find.i + (e.shiftKey ? -1 : 1) + S.find.n) % Math.max(1, S.find.n); doFind(true); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
  }, true);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-find]'); if (b) { S.find.i = (S.find.i + Number(b.dataset.find) + S.find.n) % Math.max(1, S.find.n); doFind(true); }
    if (e.target.closest('[data-find-close]')) closeFind();
  });

  /* ---------- keyboard: everything reachable without a mouse ---------- */
  function moveChat(dir) {
    const items = sideItems();
    const curId = S.view === 'group' ? S.groupId : S.curId;
    const i = items.findIndex((it) => it.id === curId);
    const n = items[Math.max(0, Math.min(items.length - 1, (i < 0 ? -1 : i) + dir))];
    if (n) n.g ? go('group', { groupId: n.id }) : go('chat', { curId: n.id });
  }
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    const typing = /^(input|textarea)$/i.test(e.target.tagName) && e.target.id !== 'input';
    if (e.ctrlKey && !e.shiftKey && k === 'k') { e.preventDefault(); $('cmdk')?.classList.contains('on') ? closeCmd() : openCmd(); return; }
    if (e.ctrlKey && k === 'f' && (S.view === 'chat' && S.cur || S.view === 'group')) { e.preventDefault(); openFind(getSelection().toString().slice(0, 60)); return; }
    if (e.ctrlKey && k === 'g') { e.preventDefault(); S.gEdit = null; S.gSetup = newSetup(); go('groupNew'); return; }
    if (e.ctrlKey && k === 'b') { e.preventDefault(); const hide = !$('app').classList.contains('side-hidden'); $('app').classList.toggle('side-hidden', hide); store.set('side', !hide); glue(); return; }
    if (e.ctrlKey && k === 'j') { e.preventDefault(); store.set('panel', !store.get('panel', false)); renderPanel(); glue(); return; }
    if (e.ctrlKey && k === '/') { e.preventDefault(); S.setTab = 'keys'; go('settings'); return; }
    if (e.ctrlKey && /^[1-4]$/.test(e.key) && !typing) { const tl = visTools()[Number(e.key) - 1]; if (tl) { e.preventDefault(); setTool(tl[0]); } return; }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveChat(e.key === 'ArrowUp' ? -1 : 1); return; }
    if (e.key === 'Escape' && S.find.open && !typing) closeFind();
  });

  /* ---------- updates, crash reports ---------- */
  let uiVer = null;
  async function checkUpdate() {
    try {
      const r = await api('/api/version'); const v = r.ui;
      if (uiVer && v !== uiVer && !$('up-pill')) {
        const b = document.createElement('button'); b.id = 'up-pill'; b.className = 'up-pill'; b.type = 'button'; b.dataset.reload = '1';
        b.title = 'Click to restart AgentDock with the update';
        b.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 19.5h14"/></svg><span>Update ${esc(r.version || '')} is available</span>`;
        $('brs').after(b);
      }
      uiVer = uiVer || v;
    } catch {}
    setTimeout(checkUpdate, 30000);
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-reload]')) location.reload();
    if (e.target.closest('[data-upbar-x]')) $('upbar')?.remove();
  });
  const report = (t) => { try { api('/api/logs/client', { text: String(t).slice(0, 3000) }).catch(() => {}); } catch {} };
  window.addEventListener('error', (e) => report(`${e.message} at ${(e.filename || '').split('/').pop()}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => report('Unhandled: ' + (e.reason?.stack || e.reason)));

  /* ---------- chat rows: pin, folders, more menu, drag into folders ---------- */
  async function rowClick(t, e) {
    let el;
    if ((el = t('[data-sel]'))) { e.stopPropagation(); e.preventDefault?.(); const id = el.dataset.sel; if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); renderSide(); return true; }
    if (t('[data-sel-clear]')) { S.sel.clear(); renderSide(); return true; }
    if ((el = t('[data-ag-fold]'))) { foldToggle('agOpen', true, el.closest('.agl')?.querySelector('.agl-b'), renderSide, () => document.querySelector('.agl .agl-b')); return true; }
    if (t('[data-sel-all]')) { for (const it of sideItems()) S.sel.add(it.id); renderSide(); return true; }
    if ((el = t('[data-bulk]'))) {
      const ids = [...S.sel];
      const chats = ids.filter((id) => S.sessions.some((x) => x.id === id));
      const groups = ids.filter((id) => S.groups.some((g) => g.id === id));
      if (el.dataset.bulk === 'del') {
        if (!(await ask(`Delete ${ids.length} chat${ids.length > 1 ? 's' : ''}?`, 'They will be gone for good.', 'Delete'))) return true;
        for (const id of chats) await api('/api/session/delete', { id }).catch(() => {});
        for (const id of groups) await api('/api/groups/delete', { id }).catch(() => {});
        if (ids.includes(S.curId)) { S.curId = null; S.cur = null; store.set('cur', null); }
        toast(`Deleted ${ids.length}.`);
      } else {
        for (const id of chats) await api('/api/session/archive', { id, archived: !S.showArchived }).catch(() => {});
        for (const id of groups) await api('/api/groups/archive', { id, archived: !S.showArchived }).catch(() => {});
        if (!S.showArchived && chats.includes(S.curId)) { S.curId = null; S.cur = null; store.set('cur', null); }
        if (!S.showArchived && groups.includes(S.groupId)) { S.groupId = null; S.group = null; store.set('groupId', null); if (S.view === 'group') S.view = 'chat'; }
        toast(`${S.showArchived ? 'Moved back' : 'Archived'} ${chats.length + groups.length}.`);
      }
      S.sel.clear(); await loadSessions(); await loadGroups(); render(); return true;
    }
    if ((el = t('[data-stab]'))) { S.sideTab = el.dataset.stab; store.set('sideTab', S.sideTab); renderSide(); if (S.sideTab === 'chats') setTimeout(() => $('search')?.focus(), 30); return true; }
    if (t('[data-new-chat]')) { go('chat', { curId: null }); return true; }
    if ((el = t('[data-pin]'))) { e.stopPropagation(); const id = el.dataset.pin; const pins = UI().pins || []; await saveUi({ pins: pins.includes(id) ? pins.filter((x) => x !== id) : [id, ...pins] }); renderSide(); return true; }
    if ((el = t('[data-fold-open]')) && !t('[data-rowmenu]')) { const f = (UI().folders || []).find((y) => y.id === el.dataset.foldOpen); if (f) { const id = f.id; const flip = () => { f.open = f.open === false; renderSide(); saveUi({ folders: UI().folders }); }; const body = el.nextElementSibling?.classList.contains('fold-b') ? el.nextElementSibling : null; if (f.open !== false) slideShut(body, flip); else { flip(); slideOpen(document.querySelector(`[data-fold-open="${CSS.escape(id)}"]`)?.nextElementSibling); } } return true; }
    if (t('[data-new-folder]')) { const name = await askText('New folder', 'Name the folder', ''); if (name) { await saveUi({ folders: [...(UI().folders || []), { id: Math.random().toString(36).slice(2, 9), name: name.slice(0, 40), open: true }] }); renderSide(); } return true; }
    if ((el = t('[data-rowmenu]'))) {
      e.stopPropagation();
      const [kind, id] = el.dataset.rowmenu.split('|');
      if (!$('menu').classList.contains('hidden') && $('menu').__anchor === el) { closeMenu(); return true; }
      $('menu').classList.remove('hidden');
      if (kind === 'f') { openMenu(el, `<button class="mi" data-rm="frename|${esc(id)}" type="button"><span class="ml"><b>Rename folder</b></span></button><button class="mi danger" data-rm="fdel|${esc(id)}" type="button"><span class="ml"><b>Delete folder</b><small>The chats in it stay.</small></span></button>`); return true; }
      const pinned = isPinned(id);
      const folders = UI().folders || [];
      const x = kind === 'c' ? S.sessions.find((y) => y.id === id) : S.groups.find((y) => y.id === id) || null;
      openMenu(el, `<button class="mi" data-rm="pin|${kind}|${esc(id)}" type="button"><span class="ml"><b>${pinned ? 'Unpin' : 'Pin to the top'}</b></span></button>
        ${folders.length ? `<div class="mh">Move to folder</div>${folders.map((f) => `<button class="mi${folderOf(id) === f.id ? ' on' : ''}" data-rm="move|${esc(id)}|${esc(f.id)}" type="button"><span class="ml"><b>${esc(f.name)}</b></span>${I.tick}</button>`).join('')}${folderOf(id) ? `<button class="mi" data-rm="move|${esc(id)}|" type="button"><span class="ml"><b>Take out of folder</b></span></button>` : ''}` : ''}
        <button class="mi" data-rm="newfolder|${esc(id)}" type="button"><span class="ml"><b>New folder with this chat</b></span></button>
        <div class="sep"></div><button class="mi" data-rm="rename|${kind}|${esc(id)}" type="button"><span class="ml"><b>Rename</b></span></button>
        ${x ? `<button class="mi" data-rm="arch|${esc(id)}" type="button"><span class="ml"><b>${x.archived ? 'Move back from archive' : 'Archive'}</b></span></button>` : ''}
        <button class="mi danger" data-rm="del|${kind}|${esc(id)}" type="button"><span class="ml"><b>Delete</b></span></button>`);
      return true;
    }
    if ((el = t('[data-rm]'))) {
      e.stopPropagation?.();
      const [op, a, b] = el.dataset.rm.split('|');
      closeMenu();
      if (op === 'pin') { const pins = UI().pins || []; await saveUi({ pins: pins.includes(b) ? pins.filter((x) => x !== b) : [b, ...pins] }); }
      if (op === 'move') { await saveUi({ inFolder: { ...(UI().inFolder || {}), [a]: b || undefined } }); }
      if (op === 'newfolder') { const name = await askText('New folder', 'Name the folder', ''); if (name) { const f = { id: Math.random().toString(36).slice(2, 9), name: name.slice(0, 40), open: true }; await saveUi({ folders: [...(UI().folders || []), f], inFolder: { ...(UI().inFolder || {}), [a]: f.id } }); } }
      if (op === 'frename') { const f = (UI().folders || []).find((y) => y.id === a); const name = f && await askText('Rename folder', 'New name', f.name); if (name) { f.name = name.slice(0, 40); await saveUi({ folders: UI().folders }); } }
      if (op === 'fdel') { const inF = { ...(UI().inFolder || {}) }; for (const k of Object.keys(inF)) if (inF[k] === a) delete inF[k]; await saveUi({ folders: (UI().folders || []).filter((y) => y.id !== a), inFolder: inF }); }
      if (op === 'rename') {
        const cur = a === 'c' ? S.sessions.find((y) => y.id === b)?.title : S.groups.find((y) => y.id === b)?.title;
        const name = await askText('Rename', 'New name', cur || '');
        if (name) { try { if (a === 'c') await api('/api/session/rename', { id: b, title: name }); else await api('/api/groups/update', { id: b, title: name }); } catch (er) { toast(er.message, true); } await loadSessions(); await loadGroups(); }
      }
      if (op === 'arch') { const x = S.sessions.find((y) => y.id === a); const g = !x && S.groups.find((y) => y.id === a); await archiveItem(x ? 'c' : g ? 'g' : '', a, !(x || g)?.archived); }
      if (op === 'del') {
        if (a === 'c') { const x = S.sessions.find((y) => y.id === b); if (await ask('Delete chat?', `“${x?.title || 'This chat'}” will be gone for good.`)) { await api('/api/session/delete', { id: b }).catch((er) => toast(er.message, true)); if (S.curId === b) { S.curId = null; S.cur = null; store.set('cur', null); } await loadSessions(); } }
        else { const g = S.groups.find((y) => y.id === b); if (await ask('Delete group chat?', `“${g?.title || 'This group'}” will be gone for good.`)) { await api('/api/groups/delete', { id: b }).catch((er) => toast(er.message, true)); if (S.groupId === b) { S.groupId = null; S.group = null; } await loadGroups(); } }
      }
      render(); return true;
    }
    return false;
  }
  // Drag a chat onto a folder (or onto Recent to take it out). Drag agents to reorder them.
  let dragId = null, dragAgent = null, dragAs = null;
  document.addEventListener('dragstart', (e) => {
    const row = e.target.closest?.('[data-open], [data-open-group]');
    if (row && row.closest('#chat-list')) { dragId = row.dataset.open || row.dataset.openGroup; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); row.classList.add('dragging'); return; }
    const ag = e.target.closest?.('[data-drag-agent]');
    if (ag) { dragAgent = ag.dataset.dragAgent; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragAgent); ag.classList.add('dragging'); return; }
    const as = e.target.closest?.('[data-as-id]');
    if (as) { dragAs = as.dataset.asId; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragAs); as.classList.add('dragging'); }
  });
  document.addEventListener('dragend', () => { dragId = dragAgent = dragAs = null; document.querySelectorAll('.dragging, .drop-on').forEach((n) => n.classList.remove('dragging', 'drop-on')); });
  document.addEventListener('dragover', (e) => {
    if (dragId) { const f = e.target.closest?.('[data-drop-folder]'); document.querySelectorAll('.drop-on').forEach((n) => n !== f && n.classList.remove('drop-on')); if (f) { e.preventDefault(); f.classList.add('drop-on'); } return; }
    const sel = dragAgent ? '[data-drag-agent]' : dragAs ? '[data-as-id]' : null;
    if (!sel) return;
    const over = e.target.closest?.(sel);
    if (!over) return;
    e.preventDefault();
    const dragging = document.querySelector(sel.replace(']', `="${dragAgent || dragAs}"]`));
    if (!dragging || over === dragging) return;
    const r = over.getBoundingClientRect();
    over.parentNode.insertBefore(dragging, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
  });
  document.addEventListener('drop', async (e) => {
    if (dragId) { const f = e.target.closest?.('[data-drop-folder]'); if (f) { e.preventDefault(); e.stopPropagation(); await saveUi({ inFolder: { ...(UI().inFolder || {}), [dragId]: f.dataset.dropFolder || undefined } }); renderSide(); } dragId = null; return; }
    if (dragAgent) { e.preventDefault(); const order = [...document.querySelectorAll('[data-drag-agent]')].map((n) => n.dataset.dragAgent); dragAgent = null; await saveUi({ agentOrder: order }); render(); return; }
    if (dragAs) { e.preventDefault(); const order = [...document.querySelectorAll('[data-as-id]')].map((n) => n.dataset.asId); dragAs = null; hubSet({ autoSwitch: { ...(S.hubSettings.autoSwitch || {}), mode: 'order', order } }); }
  }, true);

  /* ---------- theme, motion and settings that follow you between PCs ---------- */
  function applyPrefs() {
    const m = document.querySelector('.main');
    m.classList.toggle('bg-dim', S.prefs.bg === 'dim');
    m.classList.toggle('bg-off', S.prefs.bg === 'off');
    document.body.classList.toggle('ts-small', S.prefs.textSize === 'small');
    document.body.classList.toggle('ts-large', S.prefs.textSize === 'large');
    const light = S.prefs.theme === 'light' || (S.prefs.theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.documentElement.classList.toggle('less-motion', Boolean(S.prefs.lessMotion));
    if (NATIVE) nativeSend('theme', { light });
  }
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => S.prefs.theme === 'system' && applyPrefs());
  function savePrefs() { store.set('prefs', S.prefs); saveUi({ prefs: S.prefs }); }
  /* ---------- clicks for the newer pages and settings ---------- */
  async function extraClick(t, e) {
    let el;
    if (t('#side-more-btn')) { store.set('moreOpen', !$('side-more').classList.contains('open')); renderSide(); return true; }
    if (t('#open-search')) { openCmd(); return true; }
    if (t('#open-scripts')) { S.sched = null; go('scripts'); return true; }
    if (t('#open-schedules')) { S.sched = null; go('schedules'); return true; }
    if (t('#open-github')) { S.gh = null; S.git = null; go('github'); return true; }
    if (t('#open-group-tab')) { S.gEdit = null; S.gSetup = newSetup(); go('groupNew'); return true; }
    if ((el = t('[data-gtab-close]'))) {
      e.stopPropagation();
      const id = el.dataset.gtabClose;
      const ids = gtabIds(S.groupId).filter((x) => x !== id);
      await saveUi({ gtabs: ids });
      if (S.view === 'group' && S.groupId === id) { if (ids.length) go('group', { groupId: ids.at(-1) }); else { S.gEdit = null; S.gSetup = newSetup(); go('groupNew'); } }
      else render();
      return true;
    }
    if (t('[data-g-earlier]')) { S.showAll.add(S.group?.id); render(); return true; }
    if ((el = t('[data-chat-menu]'))) {
      if (!$('menu').classList.contains('hidden') && $('menu').__anchor === el) { closeMenu(); return true; }
      $('menu').classList.remove('hidden');
      openMenu(el, `<div class="mh">This chat</div>
        <button class="mi" data-cm="find" type="button">${I.search}<span class="ml"><b>Find in chat</b></span><kbd>Ctrl F</kbd></button>
        <button class="mi" data-cm="branch" type="button">${I.branch}<span class="ml"><b>Copy to a new chat</b></span></button>
        <div class="sep"></div>
        <button class="mi" data-cm="pdf" type="button">${I.download}<span class="ml"><b>Save as PDF</b></span></button>
        <button class="mi" data-cm="html" type="button">${I.share}<span class="ml"><b>Save as a web page</b><small>One file you can send to anyone</small></span></button>
        <button class="mi" data-cm="md" type="button">${I.file}<span class="ml"><b>Save as Markdown</b></span></button>`);
      return true;
    }
    if ((el = t('[data-cm]'))) {
      const k = el.dataset.cm; closeMenu();
      if (k === 'find') openFind();
      else if (k === 'branch') { try { const out = await api('/api/session/branch', { id: S.cur.id }); await loadSessions(); go('chat', { curId: out.session.id }); } catch (er) { toast(er.message, true); } }
      else exportChat(k);
      return true;
    }
    if (t('[data-eff-on]')) { const eff = S.hubSettings.efficiency || {}; await hubSet({ efficiency: { ...eff, on: !eff.on, models: eff.models || {} } }); return true; }
    if ((el = t('[data-eff-model]'))) { const eff = S.hubSettings.efficiency || {}; await hubSet({ efficiency: { ...eff, on: true, models: { ...(eff.models || {}), [el.dataset.effModel]: el.dataset.val } } }); return true; }
    if ((el = t('[data-as-mode]'))) { const as = S.hubSettings.autoSwitch || {}; await hubSet({ autoSwitch: { ...as, mode: el.dataset.asMode, order: as.order || [] } }); return true; }
    if ((el = t('[data-br-move]'))) { await moveBrowser(el.dataset.brMove, Number(el.dataset.dir)); return true; }
    if ((el = t('[data-agent-browser]'))) { await hubSet({ agentBrowser: el.dataset.agentBrowser }); toast(el.dataset.agentBrowser === 'builtin' ? 'Agents now use the built-in browser. Keep AgentDock open while they work.' : 'Agents now use your Chrome.'); return true; }
    if (t('[data-br-agents]')) { closeMenu(); const v = S.hubSettings.agentBrowser === 'builtin' ? 'chrome' : 'builtin'; await hubSet({ agentBrowser: v }); toast(v === 'builtin' ? 'Agents now use this browser.' : 'Agents now use your Chrome.'); return true; }
    if ((el = t('[data-log-level]'))) { S.logLevel = el.dataset.logLevel; render(); return true; }
    if (t('[data-log-refresh]')) { S.logs = null; render(); return true; }
    if (t('[data-log-copy]')) { copyText((S.logs || []).map((l) => `${l.time} ${l.level} ${l.src}: ${l.text}`).join('\n')); return true; }
    if (t('[data-log-clear]')) { await api('/api/logs/clear', {}).catch(() => {}); S.logs = []; render(); return true; }
    if ((el = t('[data-pj-tab]'))) { keepProjFields(); S.projTab = el.dataset.pjTab; renderProjSheet(); return true; }
    if ((el = t('[data-pj-cond]'))) { keepProjFields(); S.projEdit.conductor = el.dataset.pjCond; S.projEdit.conductorOn = Boolean(el.dataset.pjCond); renderProjSheet(); return true; }
    if (t('[data-pj-condon]')) { keepProjFields(); S.projEdit.conductorOn = !S.projEdit.conductorOn; renderProjSheet(); return true; }
    if (t('[data-mem-add]')) { const v = $('mem-new')?.value.trim(); if (v) await memoryOp({ add: v }); return true; }
    if ((el = t('[data-mem-del]'))) { await memoryOp({ remove: el.dataset.memDel }); return true; }
    if ((el = t('[data-pj-files]'))) { const p = projectById(el.dataset.pjFiles); S.fs.file = null; await fsLoad(projFolders(p)[0]); setTool('files'); return true; }
    return false;
  }
  document.addEventListener('keydown', (e) => { if (e.target.id === 'mem-new' && e.key === 'Enter') { e.preventDefault(); document.querySelector('[data-mem-add]')?.click(); } });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'gh-q') { S.ghQ = e.target.value; const pos = e.target.selectionStart; render(); const i = $('gh-q'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }
  });
  let audio = null;
  function chime() {
    try {
      audio = audio || new AudioContext();
      const t0 = audio.currentTime;
      [[660, 0], [880, 0.12]].forEach(([fq, d]) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sine'; o.frequency.value = fq;
        g.gain.setValueAtTime(0, t0 + d); g.gain.linearRampToValueAtTime(0.06, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.5);
        o.connect(g).connect(audio.destination); o.start(t0 + d); o.stop(t0 + d + 0.55);
      });
    } catch {}
  }
  const baseTitle = document.title;
  window.addEventListener('focus', () => (document.title = baseTitle));
  let wasBusy = new Set();
  function noticeReplies() {
    const now = new Set(S.sessions.filter((x) => x.busy).map((x) => x.id));
    for (const id of wasBusy) {
      if (now.has(id)) continue;
      const x = S.sessions.find((y) => y.id === id);
      if (!x) continue;
      if (S.prefs.sound) chime();
      if (!document.hasFocus()) document.title = '● ' + nameFor(x.account) + ' replied';
    }
    wasBusy = now;
  }
  async function saveFolders(folders) {
    try { S.hubSettings = (await api('/api/settings', { folders })).settings; } catch (e) { toast(e.message, true); }
    render();
  }
  async function exportChats() {
    try {
      const out = [];
      for (const x of S.sessions) {
        const full = (await api('/api/session?id=' + encodeURIComponent(x.id))).session;
        out.push('# ' + (full.title || 'Chat') + '\n\n_' + nameFor(full.account) + ' · ' + new Date(full.updated).toLocaleString() + '_\n');
        for (const m of full.messages || []) {
          if (m.role === 'user') out.push('**You:** ' + m.text + '\n');
          else if (m.role === 'assistant') out.push('**' + nameFor(m.account || full.account) + ':** ' + m.text + '\n');
          else if (m.role === 'note') out.push('_' + m.text + '_\n');
        }
        out.push('\n---\n');
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/markdown' }));
      a.download = 'AgentDock chats ' + new Date().toISOString().slice(0, 10) + '.md';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('Saved to Downloads.');
    } catch (e) { toast(e.message, true); }
  }

  /* ---------- top bar ---------- */
  // Click the chat name in the top bar to rename it; Enter or clicking away saves, Esc cancels.
  document.addEventListener('keydown', (e) => {
    if (e.target.id !== 'bar-name') return;
    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.target.value = e.target.dataset.was; e.target.blur(); }
  }, true);
  document.addEventListener('focusout', async (e) => {
    const el = e.target;
    if (el.id !== 'bar-name') return;
    const name = el.value.trim().slice(0, 80), was = el.dataset.was;
    if (!name) { el.value = was; return; }
    if (name === was) return;
    el.dataset.was = name;
    try {
      if (el.dataset.kind === 'c') { await api('/api/session/rename', { id: el.dataset.id, title: name }); if (S.cur?.id === el.dataset.id) S.cur.title = name; const x = S.sessions.find((y) => y.id === el.dataset.id); if (x) x.title = name; }
      else { const r = await api('/api/groups/update', { id: el.dataset.id, title: name }); if (r.group && S.group?.id === el.dataset.id) S.group = r.group; const g = S.groups.find((y) => y.id === el.dataset.id); if (g) g.title = name; }
      $('bar-title').__h = null; renderBar(); renderSide();
    } catch (er) { el.value = was; el.dataset.was = was; toast(er.message, true); }
  });
  function renderBar() {
    if (document.activeElement?.id === 'bar-name') return; // don't redraw under someone typing a new name
    let html = '';
    const nameBox = (v, kind, id) => `<input class="bt bt-edit" id="bar-name" data-kind="${kind}" data-id="${esc(id)}" value="${esc(v)}" data-was="${esc(v)}" spellcheck="false" autocomplete="off" maxlength="80" title="Click to rename" aria-label="Chat name" />`;
    if (S.view === 'chat' && S.cur?.coord) html = `<span class="bt">Coordinator</span>`;
    else if (S.view === 'chat' && S.cur) html = nameBox(S.cur.title || 'New chat', 'c', S.cur.id);
    else if (S.view === 'project') html = `<span class="bt">${esc(projectById(S.projId)?.name || 'Project')}</span>`;
    else if (S.view === 'group') html = `${S.group ? nameBox(S.group.title || 'Group chat', 'g', S.group.id) : '<span class="bt">Group chat</span>'}${S.group ? `<span class="bs">${S.group.agents.length} agents</span>` : ''}`;
    else if (S.view === 'groupNew') html = `<span class="bt">${S.gEdit ? 'Group settings' : 'New group chat'}</span>`;
    else if (S.view === 'agent') html = `<span class="bt">${esc(nameFor(S.agentId))}</span>`;
    else if (S.view === 'agents') html = `<span class="bt">Agents</span>`;
    else if (S.view === 'add') html = `<span class="bt">Add an agent</span>`;
    else if (S.view === 'settings') html = `<span class="bt">Settings</span>`;
    else if (S.view === 'plugins') html = `<span class="bt">Plugins</span>`;
    else if (S.view === 'projects') html = `<span class="bt">Projects</span>`;
    else if (S.view === 'scripts') html = `<span class="bt">Scripts</span>`;
    else if (S.view === 'schedules') html = `<span class="bt">Schedules</span>`;
    else if (S.view === 'github') html = `<span class="bt">GitHub</span>`;
    else if (S.view === 'usage') html = `<span class="bt">Allowances</span>`;
    if (S.view === 'chat' && S.cur && !S.cur.coord) html += `<button class="link-btn bar-more" data-chat-menu type="button" title="Chat options">${I.more}</button>`;
    put($('bar-title'), html);
  }

  function render() {
    document.querySelector('.main').classList.toggle('reading', !(S.view === 'chat' && !S.curId));
    renderSide();
    renderBar();
    if (S.view === 'group') renderGroup();
    else if (S.view === 'groupNew') renderGroupSetup();
    else if (S.view === 'agent') renderAgent();
    else if (S.view === 'agents') renderAgents();
    else if (S.view === 'add') renderAdd();
    else if (S.view === 'settings') renderSettings();
    else if (S.view === 'plugins') renderPlugins();
    else if (S.view === 'projects') renderProjects();
    else if (S.view === 'project') renderProject();
    else if (S.view === 'scripts') renderScripts();
    else if (S.view === 'schedules') renderSchedules();
    else if (S.view === 'github') renderGithub();
    else if (S.view === 'usage') renderUsage();
    else renderChat();
    renderPanel();
    // Cards from agents that aren't in an open chat (group chats, schedules) float bottom right.
    const dock = $('card-dock');
    if (dock) put(dock, (S.globalCards || []).filter((c) => !(S.view === 'chat' && S.cur && c.sid === S.cur.id)).slice(0, 4).map((c) => cardHtml(c, true)).join(''));
  }

  function fitInput() {
    const t = $('input');
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = Math.min(260, t.scrollHeight) + 'px';
  }

  /* ---------- data ---------- */
  async function loadDash() {
    try {
      const d = await api('/api/dashboard');
      S.profiles = d.profiles || [];
      S.chrome = d.chrome || {};
      S.chromeUsers = d.chrome_users || [];
      S.tabs = d.tabs || [];
      S.globalCards = d.cards || [];
      // An agent asked to show the user a page: open the Browser tab at the width it picked.
      const ur = d.ui_req;
      if (ur && ur.op === 'browser' && ur.seq !== store.get('uiSeq', 0)) {
        store.set('uiSeq', ur.seq);
        if (Date.now() - ur.time < 120000) {
          if (ur.width) store.set('pwB', Math.round(window.innerWidth * ur.width / 100));
          S.br.agent = ur.agent || '';
          setTool('browser');
          if (NATIVE) goUrl(ur.url); else previewGo(ur.url);
        }
      }
      S.hubDown = false;
    } catch { S.hubDown = true; }
  }
  async function loadSessions() {
    try { S.sessions = (await api('/api/sessions')).sessions || []; } catch {}
  }
  // Recently opened chats stay in memory, so going back to one is instant; the fresh copy follows.
  S.cache = new Map();
  const remember = (x) => { if (!x) return; S.cache.delete(x.id); S.cache.set(x.id, x); if (S.cache.size > 24) S.cache.delete(S.cache.keys().next().value); };
  async function prefetch(id) { if (!id || S.cache.has(id)) return; try { remember((await api('/api/session?id=' + encodeURIComponent(id))).session); } catch {} }
  async function loadCur() {
    if (!S.curId) { S.cur = null; return; }
    const want = S.curId;
    try { const x = (await api('/api/session?id=' + encodeURIComponent(want))).session; remember(x); if (S.curId !== want) return; S.cur = x; }
    catch (e) { if (/not found|no such|unknown/i.test(e.message)) { S.cur = null; S.curId = null; store.set('cur', null); } }
  }
  async function loadChanges() {
    try { S.changes = (await api('/api/changes')).changes || []; } catch {}
  }

  function chatLoader(on) {
    const main = document.querySelector('.main');
    let el = $('chat-load');
    if (on) {
      if (document.documentElement.classList.contains('less-motion')) return;
      if (!el) { el = document.createElement('div'); el.id = 'chat-load'; el.className = 'chat-load'; el.innerHTML = '<span class="cl-logo"><img src="/desktop/icon.png?v=32" alt="" /></span><span class="cl-shadow"></span>'; main.appendChild(el); }
      el.classList.remove('out');
    } else if (el) { el.classList.add('out'); setTimeout(() => el.classList.contains('out') && el.remove(), 260); }
  }
  function go(view, extra = {}) {
    closeMenu();
    const prevView = S.view, prevCur = S.curId, prevGroup = S.groupId;
    if (S.panelHold) { S.panelHold = false; chatLoader(false); }
    S.view = view;
    if ('curId' in extra) { S.curId = extra.curId; S.cur = (extra.curId && S.cache.get(extra.curId)) || null; store.set('cur', S.curId); }
    if ('agentId' in extra) S.agentId = extra.agentId;
    if ('projId' in extra) { if (extra.projId !== S.projId) { S.projDoc = null; S.projTabP = 'overview'; } S.projId = extra.projId; }
    if ('groupId' in extra) { if (extra.groupId !== S.groupId) S.group = null; S.groupId = extra.groupId; store.set('groupId', S.groupId); S.mediaPage = 0; }
    if ('curId' in extra) S.mediaPage = 0;
    store.set('view', view === 'chat' || (view === 'group' && S.groupId) ? view : 'chat');
    const st = $('stage');
    const swap = () => { st.__mode = null; st.__h = null; render(); };
    // Cross-fade the old page into the new one, so there's never a blank frame between them.
    const chatToChat = prevView === 'chat' && view === 'chat';
    if (!chatToChat && document.startViewTransition && !document.documentElement.classList.contains('less-motion') && !document.hidden) document.startViewTransition(swap);
    else swap();
    const wasChat = (prevView === 'chat' && prevCur) || (prevView === 'group' && prevGroup);
    const opening = (view === 'chat' && S.curId) || (view === 'group' && S.groupId);
    if (opening && (!wasChat || (view === 'chat' && !S.cur))) {
      // Opening a chat: a short logo bounce while it loads, then the side panel slides in.
      const myOpen = (S.openSeq = (S.openSeq || 0) + 1);
      const quick = view === 'chat' ? Boolean(S.cur) : Boolean(S.group);
      S.panelHold = store.get('panel', false);
      chatLoader(true);
      const load = view === 'chat' ? loadCur() : loadGroup();
      Promise.all([load, new Promise((r) => setTimeout(r, quick ? 380 : 650))]).then(() => {
        if (S.openSeq !== myOpen) return;
        chatLoader(false); render();
        setTimeout(() => { if (S.openSeq !== myOpen) return; S.panelHold = false; renderPanel(); glue(); }, 140);
      });
    } else {
      if (view === 'chat' && S.curId) loadCur().then(render);
      if (view === 'group') loadGroup().then(render);
    }
    setTimeout(() => $('input')?.focus(), 30);
  }

  /* ---------- actions ---------- */
  async function send() {
    const t = $('input');
    const text = (t?.value || '').trim();
    if (S.attach.some((a) => a.busy)) return toast('Wait for the attachments to finish loading.');
    const images = S.attach.filter((a) => a.id).map((a) => ({ id: a.id, name: a.name }));
    const files = S.attach.filter((a) => a.path).map((a) => a.path);
    if (!text && !images.length && !files.length) return;
    if (text.startsWith('/') && !images.length && !files.length && slashRun(text)) return;
    if (S.view === 'group') {
      if (!S.group) return;
      try {
        await api('/api/groups/send', { id: S.group.id, text: files.length ? (text + '\n\n[The user attached: ' + files.join(' ; ') + ']').trim() : text, images });
        S.typed['group:' + S.group.id] = ''; t.value = ''; S.attach = [];
        $('scroll') && ($('scroll').__stick = true);
        await loadGroup(); await loadGroups(); render(); fast();
      } catch (e) { toast(e.message, true); }
      return;
    }
    const k = pick();
    const p = profile(k.account);
    if (!p || (!k.model && modelsFor(p.provider).length)) {
      const chip = document.querySelector('[data-menu="model"]');
      if (chip) { S.menuAgent = k.account || null; openMenu(chip, modelMenuHtml(), true); }
      return toast('Pick an agent and model first.');
    }
    if (!ready(p)) return toast(`${nameOf(p)} is not ready. ${stateOf(p).text}.`, true);
    try {
      if (S.cur) {
        const out = await api('/api/session/send', { id: S.cur.id, text, images, files, now: S.cur.busy && S.prefs.busyMode === 'now' });
        if (out.queued) toast(S.prefs.busyMode === 'now' ? 'Steering: the agent picks this up now.' : 'Queued. It goes when this reply is done.');
        S.cur = { ...S.cur, ...out.session };
        S.typed[S.cur.id] = '';
      } else {
        const out = await api('/api/session/new', { account: k.account, model: k.model, effort: k.effort, work: k.work, project: k.project || '', mode: k.mode || 'code', text, images, files });
        S.typed.new = '';
        S.curId = out.session.id; S.cur = out.session; store.set('cur', S.curId);
        S.draft = { ...S.draft, work: S.prefs.newWork, project: '' };
        if (S.prefs.panelOnStart) store.set('panel', true);
      }
      S.attach = [];
      t.value = '';
      await loadSessions(); render();
      $('scroll') && ($('scroll').__stick = true);
      fast();
    } catch (e) { toast(e.message, true); }
  }
  async function stop() {
    try {
      if (S.view === 'group' && S.group) { await api('/api/groups/stop', { id: S.group.id }); await loadGroup(); render(); }
      else if (S.cur) await api('/api/session/stop', { id: S.cur.id });
    } catch (e) { toast(e.message, true); }
  }

  let hoverT = 0;
  document.addEventListener('pointerover', (e) => {
    const row = e.target.closest?.('.side [data-open]');
    clearTimeout(hoverT);
    if (row) hoverT = setTimeout(() => prefetch(row.dataset.open), 90);
  });
  // Right-click a chat: same menu as its ⋯ button, opened where the mouse is.
  document.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('#chat-list .row, #side-live .row, #chat-list .fold-h');
    if (!row) return;
    const btn = row.querySelector('[data-rowmenu]');
    if (!btn) return;
    e.preventDefault();
    closeMenu();
    const fake = { below: true, dataset: btn.dataset, getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY + 4, bottom: e.clientY + 4, width: 0, height: 0 }) };
    rowClick((sel) => (sel === '[data-rowmenu]' ? fake : null), { stopPropagation() {} });
  });
  document.addEventListener('click', async (e) => {
    const t = (sel) => e.target.closest(sel);
    let el;
    if ((el = t('[data-copy]'))) { navigator.clipboard.writeText(el.dataset.copy); el.textContent = 'Copied'; setTimeout(() => (el.textContent = 'Copy'), 1200); return; }
    if ((el = t('[data-url]'))) { e.preventDefault(); openUrl(el.dataset.url); return; }
    if ((el = t('[data-coord-toggle]'))) { const k = el.dataset.coordToggle; const c = S.hubSettings.coordinator || {}; await saveCoord({ [k]: !c[k] }); return; }
    if (t('[data-coord-open]')) {
      try { const r = await api('/api/coordinator/open', {}); remember(r.session); await loadSessions(); go('chat', { curId: r.session.id }); }
      catch (e) { toast(e.message, true); S.setTab = 'coord'; go('settings'); }
      return;
    }
    if (t('[data-ka-open]')) { closeMenu(); return kaModal(); }
    if (t('[data-ka-close]')) return closeModal();
    if ((el = t('[data-ka-go]'))) { try { const r = await api('/api/account/signin', { provider: el.dataset.kaGo }); S.account = r.account; openUrl(r.url); S.account.signedIn ? kaModal() : renderLock(); } catch (e) { toast(e.message, true); } return; }
    if (t('[data-ka-cancel]')) { try { S.account = (await api('/api/account/cancel', {})).account; } catch {} S.account?.signedIn ? kaModal() : renderLock(); return; }
    if (t('[data-ka-out]')) { closeMenu(); if (!(await ask('Sign out?', 'Your agents and chats are hidden until you sign in again. Nothing is deleted.', 'Sign out'))) return; try { await api('/api/account/signout', {}); } catch (e) { return toast(e.message, true); } location.reload(); return; }
    if (t('[data-ka-sync]')) { closeMenu(); await pushSettings(false); return; }
    if (await rowClick(t, e)) return;
    if (await reviewClick(t)) return;
    if (await filesClick(t, e)) return;
    if (panelClick(t)) return;
    if (await schedClick(t)) return;
    if (await githubClick(t)) return;
    if (await extraClick(t, e)) return;
    // menu
    if ((el = t('#menu [data-att]'))) {
      closeMenu();
      if (el.dataset.att === 'folder') return attachFolder();
      const f = document.createElement('input');
      f.type = 'file'; f.multiple = true;
      f.onchange = () => addFiles(f.files);
      f.click(); return;
    }
    if ((el = t('#menu [data-m-agent]'))) {
      S.menuAgent = el.dataset.mAgent;
      $('menu').innerHTML = modelMenuHtml();
      return;
    }
    if ((el = t('#menu [data-m-model]'))) {
      const acct = S.menuAgent || pick().account;
      closeMenu();
      await applyPick({ account: acct, model: el.dataset.mModel });
      return;
    }
    if ((el = t('#menu [data-m-mode]'))) {
      const acct = S.menuAgent || pick().account;
      const mode = el.dataset.mMode;
      if (mode === 'chat' && !S.chrome?.connected) toast('Chat mode uses your Chrome. Press Connect Chrome at the top first.', true);
      await applyPick(acct === pick().account ? { mode } : { account: acct, mode, model: modelsFor(profile(acct)?.provider)[0]?.id || '' });
      $('menu').classList.remove('hidden');
      $('menu').innerHTML = modelMenuHtml();
      return;
    }
    if ((el = t('#menu [data-m-project]'))) {
      closeMenu();
      const id = el.dataset.mProject;
      if (id === '__new') { S.projEdit = { name: '', folders: [], notes: '', color: 'blue' }; return go('projects'); }
      if (S.view === 'chat' && S.cur) { await api('/api/session/model', { id: S.cur.id, project: id }).catch((er) => toast(er.message, true)); await loadCur(); }
      else S.draft.project = id;
      return render();
    }
    if ((el = t('#menu [data-m-effort]'))) {
      await applyPick({ effort: el.dataset.mEffort });
      $('menu').classList.remove('hidden');
      $('menu').innerHTML = modelMenuHtml();
      return;
    }
    if ((el = t('#menu [data-m-perm]'))) {
      closeMenu();
      const on = el.dataset.mPerm === '1';
      if (S.cur && S.view === 'chat') { await api('/api/session/model', { id: S.cur.id, work: on }).catch((er) => toast(er.message, true)); await loadCur(); }
      else S.draft.work = on;
      return render();
    }
    if ((el = t('#menu [data-gm]'))) { await groupMenuAction(el); return; }
    if (t('#menu') && !t('[data-acct], [data-acct-langs], [data-acct-back], [data-lang], [data-cmp-auto], [data-cmp-now], [data-chrome-off], [data-br-link], [data-br-settings], [data-url], [data-ka-out]')) return;
    if ((el = t('[data-menu="perm"]'))) {
      if (!$('menu').classList.contains('hidden') && $('menu').__anchor === el) return closeMenu();
      $('menu').classList.remove('hidden');
      openMenu(el, permMenuHtml(pick().work), false, 'perm-menu');
      return;
    }
    if ((el = t('[data-gmenu]'))) {
      if (!$('menu').classList.contains('hidden') && $('menu').__anchor === el) return closeMenu();
      $('menu').classList.remove('hidden');
      openMenu(el, groupMenuHtml(el.dataset.gmenu), false, 'g-menu');
      return;
    }
    if ((el = t('[data-menu="project"]'))) {
      if (!$('menu').classList.contains('hidden') && $('menu').__anchor === el) return closeMenu();
      $('menu').classList.remove('hidden');
      openMenu(el, projectMenuHtml(), false, 'perm-menu');
      return;
    }
    if ((el = t('[data-menu="model"]'))) {
      if (!$('menu').classList.contains('hidden') && $('menu').__anchor === el) return closeMenu();
      S.menuAgent = pick().account || null;
      $('menu').classList.remove('hidden');
      openMenu(el, modelMenuHtml(), true);
      return;
    }
    if (t('#acct-open') && !$('menu').classList.contains('hidden') && $('menu').classList.contains('acct-menu')) return closeMenu();
    closeMenu();

    if (t('#new-chat')) return go('chat', { curId: null });
    if (await groupClick(t)) return;
    if ((el = t('[data-back]'))) return go(el.dataset.back);
    if (t('#add-agent') || t('[data-go-add]')) return go('add');
    if (t('#open-coord')) {
      const c = S.hubSettings.coordinator || {};
      if (!c.on || !c.account) { toast('Pick an agent for the Coordinator first.'); S.setTab = 'coord'; return go('settings'); }
      try { const r = await api('/api/coordinator/open', {}); remember(r.session); await loadSessions(); return go('chat', { curId: r.session.id }); }
      catch (er) { toast(er.message, true); S.setTab = 'coord'; return go('settings'); }
    }
    if ((el = t('[data-co-age]'))) { S.coAge = Number(el.dataset.coAge); store.set('coAge', S.coAge); S.coTree.nodes = []; await loadCoordTree(); return renderCoordTree(); }
    if (t('[data-co-clear]')) {
      if (!(await ask('Clear the Coordinator\'s messages?', 'The messages on screen go. The Coordinator keeps what it already knows.', 'Clear'))) return;
      try { const r = await api('/api/coordinator/clear', {}); S.cur = r.session; remember(r.session); S.typer.seen.set(r.session.id, 0); } catch (er) { toast(er.message, true); }
      return render();
    }
    if (t('[data-co-new]')) {
      if (!(await ask('Start a fresh Coordinator session?', 'The old session is kept in your archived chats. The new one starts with an empty memory.', 'Start fresh'))) return;
      try { const r = await api('/api/coordinator/new', {}); remember(r.session); await loadSessions(); toast('Fresh Coordinator session started.'); return go('chat', { curId: r.session.id }); } catch (er) { toast(er.message, true); }
      return;
    }
    if ((el = t('[data-co-node]'))) { const id = el.dataset.coNode; if (el.dataset.kind === 'project') return go('project', { projId: id }); return go('chat', { curId: id }); }
    if (t('#open-agents')) return go('agents');
    if (t('#open-settings')) return go(S.view === 'settings' ? 'chat' : 'settings');
    if (t('#open-plugins')) { S.plugins = null; return go('plugins'); }
    if ((el = t('[data-plug-cat]'))) { S.plugCat = el.dataset.plugCat; return render(); }
    if (t('[data-plug-close]')) { S.plugOpen = null; return renderPlugSheet(); }
    if (t('[data-agent-more]')) { S.agentChatsLimit = (S.agentChatsLimit || 12) + 20; return render(); }
    if ((el = t('[data-plug-rm]'))) { e.stopPropagation(); const c = S.plugins.find((x) => x.id === el.dataset.plugRm); return setPlug(el.dataset.plugRm, c?.installedOn || S.plugAgents, false); }
    if ((el = t('[data-plug-add]'))) { e.stopPropagation(); return setPlug(el.dataset.plugAdd, S.plugAgents, true); }
    if ((el = t('[data-plug-all]'))) { return setPlug(S.plugOpen, S.plugAgents, el.dataset.plugAll === 'on'); }
    if ((el = t('[data-plug-one]'))) { const c = S.plugins.find((x) => x.id === S.plugOpen); return setPlug(S.plugOpen, [el.dataset.plugOne], !c.installedOn.includes(el.dataset.plugOne)); }
    if ((el = t('[data-plug]'))) { S.plugOpen = el.dataset.plug; return renderPlugSheet(); }
    if (t('#open-projects')) { S.projEdit = null; return go('projects'); }
    if ((el = t('[data-settab]'))) { S.setTab = el.dataset.settab; return render(); }
    if (t('[data-fold-add]')) {
      const f = await pickFolder('');
      if (!f) return;
      const folders = [...(S.hubSettings.folders || []), { path: f, agents: 'all' }];
      return saveFolders(folders);
    }
    if ((el = t('[data-fold-del]'))) { const folders = [...S.hubSettings.folders]; folders.splice(Number(el.dataset.foldDel), 1); return saveFolders(folders); }
    if (t('[data-fold-all]')) return saveFolders(S.hubSettings.folders.map((f) => ({ ...f, agents: 'all' })));
    if ((el = t('[data-fold]'))) {
      const ids = S.profiles.filter((p) => p.provider !== 'gemini' && (p.signedIn || p.auth_flow)).map((p) => p.id);
      const folders = S.hubSettings.folders.map((f, i) => {
        if (i !== Number(el.dataset.fold)) return f;
        let list = f.agents === 'all' ? [...ids] : [...(f.agents || [])];
        const a = el.dataset.foldAgent;
        list = list.includes(a) ? list.filter((x) => x !== a) : [...list, a];
        return { ...f, agents: ids.every((x) => list.includes(x)) ? 'all' : list };
      });
      return saveFolders(folders);
    }
    if (t('[data-pj-new]')) { S.projTab = 'setup'; S.projEdit = { name: '', folders: [], notes: '', color: 'blue' }; return render(); }
    if (t('[data-pj-cancel]')) { S.projEdit = null; return render(); }
    if ((el = t('[data-pj-edit]')) && !t('[data-pj-chat], [data-pj-files]')) { if (S.view === 'projects') return go('project', { projId: el.dataset.pjEdit }); const p = projectById(el.dataset.pjEdit); S.projTab = 'setup'; S.projEdit = { ...p, folders: [...projFolders(p)] }; return render(); }
    if ((el = t('[data-pp-tab]'))) { S.projTabP = el.dataset.ppTab; if (S.projTabP === 'doc' && !S.projDoc) loadProjDoc(); return render(); }
    if (t('[data-pp-docedit]')) { S.projDocEdit = true; return render(); }
    if (t('[data-pp-doccancel]')) { S.projDocEdit = false; return render(); }
    if (t('[data-pp-docsave]')) {
      try { const r = await api('/api/projects', { op: 'docSave', id: S.projId, text: $('pp-doc')?.value || '' }); S.projDoc = r; S.projDocEdit = false; toast('Saved. Every agent on this project sees it.'); } catch (er) { toast(er.message, true); }
      return render();
    }
    if ((el = t('[data-pp-pm]'))) {
      const p = projectById(S.projId); const pm = p?.pm || {};
      const on = el.dataset.ppPm === 'toggle' ? !pm.on : pm.on;
      const account = $('pp-pm-agent')?.value || pm.account || S.hubSettings.coordinator?.account || orderedProfiles().find(ready)?.id || '';
      try { const r = await api('/api/projects', { op: 'pm', id: S.projId, on, account }); S.projects = r.projects; await loadSessions(); toast(on ? 'Project manager is on.' : 'Project manager is off.'); } catch (er) { toast(er.message, true); }
      return render();
    }
    if (t('[data-pp-pmopen]')) { const pm = projectById(S.projId)?.pm; if (pm?.sessionId) return go('chat', { curId: pm.sessionId }); return; }
    if (t('[data-pp-memadd]')) { const v = $('pp-mem')?.value?.trim(); if (!v) return; try { S.projects = (await api('/api/projects', { op: 'memory', id: S.projId, add: v })).projects; } catch (er) { toast(er.message, true); } return render(); }
    if ((el = t('[data-pp-memdel]'))) { try { S.projects = (await api('/api/projects', { op: 'memory', id: S.projId, remove: el.dataset.ppMemdel })).projects; } catch (er) { toast(er.message, true); } return render(); }
    if (t('[data-pp-setup]')) { const p = projectById(S.projId); S.projTab = 'setup'; S.projEdit = { ...p, folders: [...projFolders(p)] }; return renderProjSheet(); }
    if ((el = t('[data-add-f]'))) { S.addF = el.dataset.addF; S.addLimit = 80; return render(); }
    if (t('[data-add-more]')) { S.addLimit = (S.addLimit || 80) + 120; return render(); }
    if ((el = t('[data-pj-color]'))) { keepProjFields(); S.projEdit.color = el.dataset.pjColor; return renderProjSheet(); }
    if (t('[data-pj-addf]')) { keepProjFields(); const f = await pickFolder(S.projEdit.folders.at(-1) || ''); if (f && !S.projEdit.folders.includes(f)) S.projEdit.folders.push(f); return renderProjSheet(); }
    if ((el = t('[data-pj-rmf]'))) { keepProjFields(); S.projEdit.folders.splice(Number(el.dataset.pjRmf), 1); return renderProjSheet(); }
    if ((el = t('[data-pj-first]'))) { keepProjFields(); const [f] = S.projEdit.folders.splice(Number(el.dataset.pjFirst), 1); S.projEdit.folders.unshift(f); return renderProjSheet(); }
    if (t('[data-pj-save]')) {
      keepProjFields();
      const e = S.projEdit;
      try { S.projects = (await api('/api/projects', { op: 'save', project: { id: e.id, name: e.name, folders: e.folders, notes: e.notes, color: e.color, conductor: e.conductor || '', conductorOn: Boolean(e.conductorOn) } })).projects; S.projEdit = null; toast('Project saved.'); } catch (er) { toast(er.message, true); }
      return render();
    }
    if ((el = t('[data-pj-del]'))) {
      const id = el.dataset.pjDel; S.projEdit = null; renderProjSheet();
      await new Promise((r) => setTimeout(r, 180));
      if (!(await ask('Delete project?', 'Its chats stay, they just won’t be in a project.'))) return;
      S.projects = (await api('/api/projects', { op: 'delete', id })).projects; return render();
    }
    if ((el = t('[data-pj-chat]'))) { S.draft = { ...S.draft, project: el.dataset.pjChat }; return go('chat', { curId: null }); }
    if ((el = t('[data-pref]'))) {
      const k = el.dataset.pref;
      let v = el.dataset.val;
      if (v === 'toggle') v = !S.prefs[k];
      S.prefs[k] = v;
      savePrefs();
      applyPrefs();
      if (k === 'sound' && v) chime();
      return render();
    }
    if ((el = t('[data-hubset]'))) {
      try { S.hubSettings = (await api('/api/settings', { [el.dataset.hubset]: Number(el.dataset.val) })).settings; } catch (er) { toast(er.message, true); }
      return render();
    }
    if (t('[data-pref-folder]')) { const f = await pickFolder(S.prefs.newCwd); if (f) { S.prefs.newCwd = f; store.set('prefs', S.prefs); } return render(); }
    if (t('[data-pref-folder-clear]')) { S.prefs.newCwd = ''; store.set('prefs', S.prefs); return render(); }
    if (t('[data-save-pick]')) { const k = pick(); store.set('pick', { account: k.account, model: k.model, effort: k.effort }); toast('New chats will start with ' + nameFor(k.account) + '.'); return render(); }
    if (t('[data-clear-archived]')) {
      const n = S.sessions.filter((y) => y.archived).length;
      if (!n || !(await ask('Delete archived chats?', `${n} archived chat${n > 1 ? 's' : ''} will be gone for good.`))) return;
      await api('/api/sessions/clear-archived', {}).catch((er) => toast(er.message, true));
      await loadSessions(); return render();
    }
    if (t('[data-export]')) return exportChats();
    if ((el = t('[data-compact-menu]'))) {
      if (!S.cur) return;
      const cur = String(S.cur.compactAt || '');
      const def = Number(S.hubSettings.autoCompact) || 0;
      const opt = (v, l) => `<button class="cm-r${cur === String(v) ? ' on' : ''}" data-cmp-auto="${v}" type="button"><span>${l}</span>${I.tick}</button>`;
      openMenu(el, `<div class="cm"><button class="cm-r" data-cmp-now type="button"${S.cur.busy ? ' disabled' : ''}><span>Compact now</span></button><div class="cm-h">Auto-compact</div>${opt('', `Default (${Math.round((def || 250000) / 1000)}K)`)}${opt('reply', 'After every reply')}${opt(250000, 'At 250K')}${opt(500000, 'At 500K')}${opt(1000000, 'At 1M')}</div>`);
      return;
    }
    if ((el = t('[data-cmp-auto]'))) { closeMenu(); const v = el.dataset.cmpAuto; try { const r = await api('/api/session/autocompact', { id: S.cur.id, mode: /^\d+$/.test(v) ? Number(v) : v }); S.cur = { ...S.cur, ...r.session }; } catch (er) { toast(er.message, true); } return render(); }
    if (t('[data-cmp-now]')) { closeMenu(); if (!S.cur || S.cur.busy) return; try { await api('/api/session/compact', { id: S.cur.id }); await loadCur(); fast(); } catch (er) { toast(er.message, true); } return render(); }
    if (t('[data-compact]')) {
      if (!S.cur || S.cur.busy) return;
      try { await api('/api/session/compact', { id: S.cur.id }); await loadCur(); fast(); } catch (er) { toast(er.message, true); }
      return render();
    }
    if (t('#side-toggle')) { const hide = !$('app').classList.contains('side-hidden'); $('app').classList.toggle('side-hidden', hide); store.set('side', !hide); glue(); return; }
    if (t('#toggle-panel')) { store.set('panel', !store.get('panel', false)); await loadChanges(); renderPanel(); return; }
    if (t('[data-chrome-open]')) { store.set('chromeOpen', !store.get('chromeOpen', false)); renderPanel(); return; }
    if ((el = t('[data-shot]'))) { S.shotTab = el.dataset.shot; renderPanel(); return; }
    if (t('[data-shot-big]') || (t('#shot-img') && !t('.shot-acts'))) { openShot(); return; }
    if (t('[data-pop-close]') || e.target.id === 'shot-pop') { closeShot(); return; }
    if ((el = t('[data-focus-tab]'))) { await api('/api/tab/focus', { tab_id: el.dataset.focusTab }).catch((er) => toast(er.message, true)); return; }
    if ((el = t('[data-zoom]'))) { zoom(el.dataset.zoom); return; }
    if ((el = t('[data-conn-fold]'))) { const sec = el.closest('.psec'); foldToggle('connOpen', false, sec?.querySelector('.conn, .conn-none'), renderPanel, () => document.querySelector('.conn-sec:not(.act-sec) .conn, .conn-sec:not(.act-sec) .conn-none')); return; }
    if ((el = t('[data-act-fold]'))) { const sec = el.closest('.psec'); foldToggle('actOpen', false, sec?.querySelector('.ta'), renderPanel, () => document.querySelector('.act-sec .ta')); return; }
    if ((el = t('[data-mpage]'))) { S.mediaPage = Math.max(0, S.mediaPage + Number(el.dataset.mpage)); renderPanel(); return; }
    if ((el = t('[data-bu-view]'))) {
      const id = el.dataset.buView;
      const tab = S.tabs.find((x) => x.owner === id || (x.collaborators || []).includes(id)) || S.tabs.find((x) => x.active) || S.tabs[0];
      if (!tab) return toast('No Chrome tab to show yet.');
      S.shotTab = tab.tab_id; openShot();
      try { const r = await api('/api/tab/shot', { tab_id: tab.tab_id }); if ($('pop-img')) $('pop-img').src = r.image; } catch {}
      return;
    }
    if ((el = t('#brs'))) {
      if (!$('menu').classList.contains('hidden') && $('menu').__anchor === el) return closeMenu();
      return openBrowsers(el);
    }
    if (t('[data-br-link]')) { closeMenu(); await linkChrome(); return; }
    if (t('[data-br-settings]')) { closeMenu(); S.setTab = 'chrome'; return go('settings'); }
    if (t('[data-chrome-off]')) { closeMenu(); await api('/api/chrome/disconnect', {}).catch(() => {}); await loadDash(); renderSide(); renderPanel(); return; }
    if (t('#acct-settings')) { closeMenu(); return go('settings'); }
    if ((el = t('#acct-open'))) {
      if (!$('menu').classList.contains('hidden') && $('menu').classList.contains('acct-menu')) return closeMenu();
      openAcctMenu();
      return;
    }
    if ((el = t('[data-lang]'))) { setLang(el.dataset.lang); closeMenu(); render(); return; }
    if (t('[data-acct-langs]')) { openAcctMenu(true); return; }
    if (t('[data-acct-back]')) { openAcctMenu(false); return; }
    if ((el = t('[data-acct]'))) {
      const k = el.dataset.acct; closeMenu();
      if (k === 'settings') return go('settings');
      if (k === 'usage') return go('usage');
      if (k === 'tour') { if (S.view !== 'chat' || S.curId) go('chat', { curId: null }); return setTimeout(() => window.adTour?.(), 400); }
      if (k === 'agents') return go('agents');
      if (k === 'plugins') { S.plugins = null; return go('plugins'); }
      if (k === 'add') return go('add');
      if (k === 'export') return exportChats();
      if (k === 'chrome' && !S.chrome?.connected) {
        await linkChrome();
        await loadDash(); renderSide();
      }
      return;
    }
    if (t('#chrome-line2')) {
      if (S.chrome?.connected) return;
      await linkChrome();
      await loadDash(); renderSide(); return;
    }
    if ((el = t('[data-arch]'))) {
      e.stopPropagation();
      const x = S.sessions.find((y) => y.id === el.dataset.arch);
      await archiveItem('c', el.dataset.arch, !x?.archived); render(); return;
    }
    if ((el = t('[data-del]'))) {
      e.stopPropagation();
      const x = S.sessions.find((y) => y.id === el.dataset.del);
      if (!(await ask('Delete chat?', `“${x?.title || 'This chat'}” will be gone for good.`))) return;
      await api('/api/session/delete', { id: el.dataset.del }).catch((er) => toast(er.message, true));
      if (S.curId === el.dataset.del) { S.curId = null; S.cur = null; store.set('cur', null); }
      await loadSessions(); render(); return;
    }
    if (t('[data-toggle-arch]')) { S.showArchived = !S.showArchived; S.sideLimit = 40; renderSide(); return; }
    if (t('[data-more]')) { S.sideLimit += 40; renderSide(); return; }
    if ((el = t('[data-attach]'))) {
      if (!$('menu').classList.contains('hidden') && $('menu').__anchor === el) return closeMenu();
      $('menu').classList.remove('hidden');
      openMenu(el, `<button class="mi" data-att="files" type="button">${I.file}<span class="ml"><b>Files or pictures</b><small>Any type, up to 15 MB each</small></span></button><button class="mi" data-att="folder" type="button">${I.folder}<span class="ml"><b>A folder</b><small>The agent can open everything in it</small></span></button>`);
      return;
    }
    if ((el = t('[data-unattach]'))) { S.attach.splice(Number(el.dataset.unattach), 1); return render(); }
    if ((el = t('[data-open]'))) return go('chat', { curId: el.dataset.open });
    if ((el = t('[data-agent]'))) return go('agent', { agentId: el.dataset.agent });
    if ((el = t('[data-suggest]'))) { const i = $('input'); i.value = el.dataset.suggest; S.typed.new = i.value; fitInput(); i.focus(); return; }
    if (t('[data-send]')) return send();
    if ((el = t('[data-q-edit]'))) {
      if (!S.cur) return;
      const q = (S.cur.queue || []).find((m) => m.id === el.dataset.qEdit);
      try { const out = await api('/api/session/queue', { id: S.cur.id, qid: el.dataset.qEdit, op: 'remove' }); S.cur = { ...S.cur, ...out.session }; } catch (e) { return toast(e.message, true); }
      render();
      const inp = $('input'); if (inp && q) { inp.value = q.text || ''; S.typed[S.cur.id] = inp.value; fitInput(); inp.focus(); }
      return;
    }
    if ((el = t('[data-q-now]')) || (el = t('[data-q-del]'))) { if (!S.cur) return; try { const out = await api('/api/session/queue', { id: S.cur.id, qid: el.dataset.qNow || el.dataset.qDel, op: el.dataset.qNow ? 'now' : 'remove' }); S.cur = { ...S.cur, ...out.session }; render(); fast(); } catch (e) { toast(e.message, true); } return; }
    if (t('[data-stop]')) return stop();
    if (t('[data-work]')) {
      const k = pick();
      if (S.cur) { await api('/api/session/model', { id: S.cur.id, work: !k.work }).catch((er) => toast(er.message, true)); await loadCur(); }
      else S.draft.work = !S.draft.work;
      if (!k.work) toast('It can now edit files, run commands and use Chrome, in the folders you allowed in Settings.');
      return render();
    }
    if (t('[data-folder]')) {
      const k = pick();
      const f = await pickFolder(k.cwd);
      if (!f) return;
      if (S.cur) { await api('/api/session/model', { id: S.cur.id, cwd: f }).catch((er) => toast(er.message, true)); await loadCur(); }
      else S.draft.cwd = f;
      return render();
    }
    if (t('[data-clear-changes]')) { await api('/api/changes/clear', {}); await loadChanges(); return renderPanel(); }
    if ((el = t('[data-chat-with]'))) {
      const p = profile(el.dataset.chatWith);
      const model = modelsFor(p.provider)[0]?.id || '';
      S.draft = { ...S.draft, account: p.id, model, effort: fitEffort(p.provider, model, S.draft.effort) };
      return go('chat', { curId: null });
    }
    if ((el = t('[data-signin]'))) {
      S.code = { id: null, phase: '', err: '', val: '' };
      try { const out = await api('/api/profiles/launch', { id: el.dataset.signin, mode: 'login' }); if (out.url) openUrl(out.url); }
      catch (er) { toast(er.message, true); }
      await loadDash();
      if (S.view !== 'agent' || S.agentId !== el.dataset.signin) return go('agent', { agentId: el.dataset.signin });
      return render();
    }
    if ((el = t('[data-code]'))) {
      const id = el.dataset.code;
      const code = $('a-code')?.value.trim();
      if (!code) { $('a-code')?.focus(); return; }
      if (S.code.id === id && (S.code.phase === 'sending' || S.code.phase === 'done')) return;
      // The button itself shows what is happening: Connecting, then Connected. No toast.
      S.code = { id, phase: 'sending', err: '', val: code };
      render();
      const t0 = Date.now();
      try {
        await api('/api/profiles/submit-code', { id, code });
        // Wait for the agent's own sign-in to finish (up to 25 s).
        let ok = false;
        while (Date.now() - t0 < 25000) {
          await new Promise((r) => setTimeout(r, 900));
          await loadDash().catch(() => {});
          const p = profile(id);
          if (p?.auth_flow?.status === 'error') throw new Error('That code did not work. Copy it again and retry.');
          if (p && p.signedIn && !p.tokenExpired && p.auth_flow?.status !== 'waiting') { ok = true; break; }
        }
        if (!ok) throw new Error('No answer yet. Check the code and try again.');
        await new Promise((r) => setTimeout(r, Math.max(0, 700 - (Date.now() - t0))));
        S.code = { id, phase: 'done', err: '', val: code };
        render();
        setTimeout(() => { if (S.code.id === id && S.code.phase === 'done') { S.code = { id: null, phase: '', err: '', val: '' }; render(); } }, 1600);
      } catch (er) {
        S.code = { id, phase: 'error', err: er.message || 'That code did not work.', val: code };
        render();
      }
      return;
    }
    if ((el = t('[data-save-name]'))) {
      try { await api('/api/profile/update', { id: el.dataset.saveName, name: $('a-name').value }); toast('Saved.'); } catch (er) { toast(er.message, true); }
      await loadDash(); return render();
    }
    if ((el = t('[data-color]'))) {
      try { await api('/api/profile/update', { id: el.dataset.for, color: el.dataset.color }); } catch (er) { toast(er.message, true); }
      await loadDash(); return render();
    }
    if ((el = t('[data-remove]'))) {
      const p = profile(el.dataset.remove);
      if (!(await ask(`Remove ${nameOf(p)}?`, 'It leaves the hub. Its chats stay.', 'Remove'))) return;
      try { await api('/api/profiles/remove', { id: p.id }); } catch (er) { return toast(er.message, true); }
      await loadDash(); return go('agents');
    }
    if ((el = t('[data-xadd]'))) {
      const c = S.extras.find((x) => x.key === el.dataset.xadd);
      if (c?.needsKey) { S.xOpen = c.key; S.conn = null; return renderXSheet(); }
      S.xOpen = c?.key; return connectFlow(el.dataset.xadd, {});
    }
    if (t('[data-xclose]')) { S.xOpen = null; S.conn = null; return renderXSheet(); }
    if (t('[data-xretry]')) { const k = S.conn?.key; S.conn = null; const c = S.extras?.find((x) => x.key === k); if (c?.needsKey) return renderXSheet(); return connectFlow(k, {}); }
    if ((el = t('[data-xsave]'))) return connectFlow(el.dataset.xsave, { apiKey: $('x-key').value, model: $('x-model')?.value || undefined, url: $('x-url')?.value || undefined });
    if ((el = t('[data-xsetup]'))) {
      try { const r = await api('/api/extras/setup', { id: el.dataset.xsetup }); if (r.setup?.open) openUrl(r.setup.open); toast(r.setup?.message || 'Done.'); } catch (er) { toast(er.message, true); }
      await loadDash(); return render();
    }
    if ((el = t('[data-xupdate]'))) {
      try { const r = await api('/api/extras/update', { id: el.dataset.xupdate, apiKey: $('xa-key')?.value || '', model: $('xa-model')?.value }); S.profiles = r.profiles; toast('Saved.'); } catch (er) { toast(er.message, true); }
      S.models = (await api('/api/models')).models || S.models;
      return render();
    }
    if ((el = t('[data-add="grok"]'))) {
      if (profile('grok-1')) return go('agent', { agentId: 'grok-1' });
      openUrl('https://x.ai/cli'); return toast('Install Grok Build from x.ai, then it shows up here.');
    }
    if ((el = t('[data-add]'))) {
      try {
        const out = await api('/api/profiles/add', { provider: el.dataset.add });
        const r = await api('/api/profiles/launch', { id: out.profile.id, mode: 'login' });
        if (r.url) openUrl(r.url);
        await loadDash();
        return go('agent', { agentId: out.profile.id });
      } catch (er) { toast(er.message, true); }
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'input') {
      const key = S.view === 'group' && S.group ? 'group:' + S.group.id : S.cur ? S.cur.id : 'new';
      S.typed[key] = e.target.value;
      $('comp').__h = null; // composer html no longer matches what's typed; rebuild keeps value from S.typed
      fitInput();
    }
    if (e.target.id === 'search') { S.q = e.target.value; S.sideLimit = 40; renderSide(); }
    if (e.target.id === 'add-q') {
      S.addQ = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const i = $('add-q'); if (i) { i.focus(); i.setSelectionRange(pos, pos); }
    }
    if (e.target.id === 'plug-q') {
      S.plugQ = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const i = $('plug-q'); if (i) { i.focus(); i.setSelectionRange(pos, pos); }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.id === 'input' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && (S.prefs.enterSends || e.ctrlKey)) { e.preventDefault(); send(); }
    if (e.ctrlKey && e.key === ',') { e.preventDefault(); go('settings'); }
    if (e.key === 'Escape') { closeShot(); closeMenu(); if (S.plugOpen) { S.plugOpen = null; renderPlugSheet(); } if (S.editing) { S.editing = null; render(); } if (S.schEdit) { S.schEdit = null; renderSchedSheet(); } if (S.projEdit) { S.projEdit = null; renderProjSheet(); } }
    if (e.ctrlKey && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); go('chat', { curId: null }); }
  });
  window.addEventListener('resize', closeMenu);

  // Pictures: drag onto the chat page, or paste a screenshot (Ctrl V).
  const chatView = () => S.view === 'chat' || S.view === 'group';
  let dragN = 0;
  document.addEventListener('dragenter', (e) => { if (!chatView() || !e.dataTransfer?.types?.includes('Files')) return; dragN++; document.body.classList.add('dragging'); });
  document.addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; document.body.classList.remove('dragging'); } });
  document.addEventListener('dragover', (e) => { if (chatView() && e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    dragN = 0; document.body.classList.remove('dragging');
    if (!chatView() || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });
  document.addEventListener('paste', (e) => {
    if (!chatView()) return;
    const files = [...(e.clipboardData?.items || [])].filter((i) => i.kind === 'file' && /^image\//.test(i.type)).map((i) => i.getAsFile()).filter(Boolean);
    if (!files.length) return;
    e.preventDefault();
    addPictures(files);
  });
  // Every dropdown made with <details> (steps, plan, notes) slides open and shut instead of jumping.
  document.addEventListener('click', (e) => {
    const sum = e.target.closest?.('details > summary');
    if (!sum || quiet() || e.target.closest('summary button, summary a')) return;
    const d = sum.parentElement;
    if (d.__anim) { e.preventDefault(); return; }
    e.preventDefault();
    const from = d.offsetHeight;
    const opening = !d.open;
    if (opening) d.open = true;
    const to = opening ? d.scrollHeight : sum.offsetHeight + (parseFloat(getComputedStyle(d).paddingTop) || 0) + (parseFloat(getComputedStyle(d).paddingBottom) || 0) + (parseFloat(getComputedStyle(d).borderTopWidth) || 0) * 2;
    d.style.overflow = 'hidden';
    d.__anim = d.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: opening ? 220 : 170, easing: 'cubic-bezier(.2,.8,.2,1)' });
    d.__anim.onfinish = () => { d.__anim = null; d.style.overflow = ''; if (!opening) d.open = false; };
  }, true);
  // Remember which step lists are open so redraws don't snap them shut.
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d.matches?.('details[data-steps]')) return;
    const k = d.dataset.steps;
    if (d.open === S.openSteps.has(k)) return;
    if (d.open) { S.openSteps.add(k); S.openSteps.delete('!' + k); } else { S.openSteps.delete(k); S.openSteps.add('!' + k); }
    const th = $('thread'); if (th) th.__h = null;
  }, true);

  // Rebuilding the composer while typing would lose the cursor, so keep focus state.
  const _put = put;
  put = function (el, html) {
    if (el && el.id === 'comp' && document.activeElement?.id === 'input' && el.contains(document.activeElement)) {
      // Only swap the controls row; leave the text box alone.
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      const newCtl = tmp.querySelector('.ctl'), oldCtl = el.querySelector('.ctl');
      if (newCtl && oldCtl && oldCtl.innerHTML !== newCtl.innerHTML) oldCtl.innerHTML = newCtl.innerHTML;
      const na = tmp.querySelector('.att'), oa = el.querySelector('.att');
      if (oa && !na) oa.remove();
      else if (na && !oa) el.querySelector('.composer').prepend(na);
      else if (na && oa && na.innerHTML !== oa.innerHTML) oa.innerHTML = na.innerHTML;
      const nf = tmp.querySelector('.fine'), of = el.querySelector('.fine');
      if (nf && of) of.innerHTML = nf.innerHTML;
      const ph = tmp.querySelector('textarea')?.placeholder, ta = el.querySelector('textarea');
      if (ta && ph != null) ta.placeholder = ph;
      const nq = tmp.querySelector('.qlist'), oq = el.querySelector('.qlist');
      if (oq && !nq) oq.remove();
      else if (nq && !oq) el.querySelector('.composer-wrap').prepend(nq);
      else if (nq && oq && nq.innerHTML !== oq.innerHTML) oq.innerHTML = nq.innerHTML;
      return false;
    }
    return _put(el, html);
  };

  /* ---------- window chrome ---------- */
  if (NATIVE) {
    $('win').classList.remove('hidden');
    $('win-min').onclick = () => native('minimize');
    $('win-max').onclick = () => native('maximize');
    $('win-close').onclick = () => native('close');
    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !e.target.closest('.drag') || e.target.closest('button, input, a, .bar-title .link-btn')) return;
      e.preventDefault();
      // Windows takes over the drag, so the page never sees the second click: count it here.
      if (e.detail >= 2) return native('maximize');
      native('drag', { fx: e.clientX / Math.max(1, innerWidth) });
    });
  }
  if (store.get('side', true) === false) $('app').classList.add('side-hidden');
  // Clicking empty space on the collapsed icon rail opens the sidebar again.
  $('side').addEventListener('click', (e) => {
    if (!$('app').classList.contains('side-hidden') || e.target.closest('button, a, input, [data-open], [data-open-group]')) return;
    $('app').classList.remove('side-hidden'); store.set('side', true); glue();
  });
  // Collapsed sidebar shows icons only, so every button names itself on hover.
  document.querySelectorAll('.side-btn').forEach((b) => { const n = b.querySelector('span')?.textContent; if (n && !b.title) b.title = n + (b.querySelector('kbd') ? ' (' + b.querySelector('kbd').textContent + ')' : ''); });

  /* ---------- quick tooltips: show in a quarter second, instead of the slow browser box ---------- */
  {
    let tip = null, timer = 0, owner = null;
    const hide = () => { clearTimeout(timer); owner = null; if (tip) tip.classList.remove('on'); };
    const show = (el) => {
      if (!document.body.contains(el)) return;
      if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
      tip.textContent = el.dataset.tip;
      const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      let top = r.top - h - 8; if (top < 4) top = r.bottom + 8;
      const left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2));
      tip.style.left = left + 'px'; tip.style.top = top + 'px';
      requestAnimationFrame(() => tip.classList.add('on'));
    };
    document.addEventListener('mouseover', (e) => {
      const el = e.target.closest?.('[title], [data-tip]');
      if (el === owner) return;
      hide();
      if (!el || el.closest('.splash') || el.tagName === 'IFRAME') return;
      if (el.hasAttribute('title')) { if (el.title) el.dataset.tip = el.title; el.removeAttribute('title'); }
      if (!el.dataset.tip) return;
      owner = el;
      timer = setTimeout(() => owner === el && show(el), 250);
    });
    document.addEventListener('mouseout', (e) => { if (owner && !owner.contains(e.relatedTarget)) hide(); });
    document.addEventListener('mousedown', hide, true);
    document.addEventListener('wheel', hide, { passive: true, capture: true });
    document.addEventListener('keydown', hide, true);
  }


  /* ---------- "/" commands in the message box: a list that filters as you type, like Claude Code ---------- */
  // AgentDock's own commands run here; anything else starting with / goes to the agent's own app (its skills and commands).
  const SLASH = [
    { n: 'new', d: 'Start a new chat', run: () => go('chat', { curId: null }) },
    { n: 'clear', d: 'New chat with the same agent and model', run: () => { const k = pick(); S.draft = { ...S.draft, account: k.account, model: k.model, effort: k.effort }; go('chat', { curId: null }); } },
    { n: 'model', d: 'Change the agent, model or reasoning', run: () => { const chip = document.querySelector('[data-menu="model"]'); if (chip) chip.click(); } },
    { n: 'compact', d: 'Shrink this chat so the agent remembers more', chat: true, run: async () => { if (S.cur.busy) return toast('Wait for the reply to finish.'); try { await api('/api/session/compact', { id: S.cur.id }); await loadCur(); fast(); render(); } catch (e) { toast(e.message, true); } } },
    { n: 'stop', d: 'Stop the reply', chat: true, run: () => stop() },
    { n: 'rename', d: 'Rename this chat', arg: 'new name', chat: true, run: async (a) => { if (!a) return toast('Type a name after /rename.'); try { await api('/api/session/rename', { id: S.cur.id, title: a }); S.cur.title = a; await loadSessions(); render(); } catch (e) { toast(e.message, true); } } },
    { n: 'project', d: 'Pick a project for this chat', run: () => document.querySelector('[data-menu="project"]')?.click() },
    { n: 'permissions', d: 'Ask first or bypass permissions', run: () => document.querySelector('[data-menu="perm"]')?.click() },
    { n: 'export', d: 'Save this chat as a Markdown file', chat: true, run: () => exportChat('md') },
    { n: 'agent', d: "Open this agent's page", run: () => { const k = pick(); if (k.account) go('agent', { agentId: k.account }); } },
    { n: 'group', d: 'Start a group chat', run: () => { S.gEdit = null; S.gSetup = newSetup(); go('groupNew'); } },
    { n: 'usage', d: 'See every agent’s allowance', run: () => go('usage') },
    { n: 'settings', d: 'Open settings', run: () => go('settings') },
  ];
  S.slash = { open: false, i: 0, list: [], agentCmds: {}, loading: {} };
  async function agentCmds(acct) {
    if (!acct) return [];
    const c = S.slash.agentCmds[acct];
    if (c && Date.now() - c.at < 60_000) return c.list;
    if (S.slash.loading[acct]) return c?.list || [];
    S.slash.loading[acct] = true;
    try { const r = await api('/api/commands?account=' + encodeURIComponent(acct)); S.slash.agentCmds[acct] = { at: Date.now(), list: r.commands || [] }; } catch { S.slash.agentCmds[acct] = { at: Date.now(), list: [] }; }
    S.slash.loading[acct] = false;
    return S.slash.agentCmds[acct].list;
  }
  function slashItems(q) {
    const inChat = S.view === 'chat' && S.cur;
    const k = pick();
    const own = SLASH.filter((c) => (!c.chat || inChat) && S.view !== 'group').map((c) => ({ ...c, kind: 'app' }));
    const theirs = (S.slash.agentCmds[k.account]?.list || []).map((c) => ({ n: c.name, d: c.desc || '', kind: 'agent', arg: c.arg || '' }));
    const all = [...own, ...theirs];
    q = q.toLowerCase();
    const starts = all.filter((c) => c.n.toLowerCase().startsWith(q));
    const has = all.filter((c) => !starts.includes(c) && (c.n.toLowerCase().includes(q) || (q.length > 2 && c.d.toLowerCase().includes(q))));
    return [...starts, ...has].slice(0, 40);
  }
  function slashBox() {
    let el = $('slash');
    if (!el) { el = document.createElement('div'); el.id = 'slash'; el.className = 'slash hidden'; el.setAttribute('role', 'listbox'); document.body.appendChild(el); }
    return el;
  }
  function slashClose() { S.slash.open = false; const el = $('slash'); if (el) { el.classList.add('hidden'); el.innerHTML = ''; } }
  function slashUpdate() {
    const t = $('input');
    if (!t || document.activeElement !== t) return slashClose();
    const v = t.value;
    const m = /^\/([\w:.-]*)$/.exec(v.slice(0, t.selectionStart));
    if (!m) return slashClose();
    const k = pick();
    if (k.account && !S.slash.agentCmds[k.account]) agentCmds(k.account).then(() => { if (S.slash.open) slashUpdate(); });
    const list = slashItems(m[1]);
    S.slash.list = list;
    if (!list.length) return slashClose();
    if (!S.slash.open) S.slash.i = 0;
    S.slash.open = true;
    S.slash.i = Math.min(S.slash.i, list.length - 1);
    const el = slashBox();
    const who = profile(k.account);
    let lastKind = '';
    el.innerHTML = list.map((c, i) => {
      const head = c.kind !== lastKind ? `<div class="sl-h">${c.kind === 'app' ? 'AgentDock' : esc(who ? nameOf(who) : 'Agent')}</div>` : '';
      lastKind = c.kind;
      return `${head}<button class="sl-i${i === S.slash.i ? ' on' : ''}" data-sl="${i}" type="button" role="option" aria-selected="${i === S.slash.i}"><span class="sl-n">/${esc(c.n)}${c.arg ? ` <i>${esc(c.arg)}</i>` : ''}</span><span class="sl-d">${esc(c.d)}</span></button>`;
    }).join('');
    const comp = t.closest('.composer') || t;
    const r = comp.getBoundingClientRect();
    el.classList.remove('hidden');
    el.style.left = r.left + 'px';
    el.style.width = r.width + 'px';
    el.style.bottom = (window.innerHeight - r.top + 8) + 'px';
    el.querySelector('.sl-i.on')?.scrollIntoView({ block: 'nearest' });
  }
  function slashPick(i, fromTab) {
    const c = S.slash.list[i];
    const t = $('input');
    if (!c || !t) return;
    const takesArg = c.arg || c.kind === 'agent';
    if (takesArg || fromTab) {
      t.value = '/' + c.n + ' ';
      t.setSelectionRange(t.value.length, t.value.length);
      t.dispatchEvent(new Event('input', { bubbles: true }));
      slashClose();
      return;
    }
    slashClose();
    t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true }));
    c.run?.();
  }
  // Runs an AgentDock command typed in full (e.g. "/rename Plans"). Returns true when it was one.
  function slashRun(text) {
    const m = /^\/([\w:.-]+)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) return false;
    const c = SLASH.find((x) => x.n === m[1].toLowerCase());
    if (!c) return false;
    if (c.chat && !(S.view === 'chat' && S.cur)) { toast(`/${c.n} works inside a chat.`); return true; }
    const t = $('input'); if (t) { t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); }
    c.run((m[2] || '').trim());
    return true;
  }
  document.addEventListener('input', (e) => { if (e.target.id === 'input') slashUpdate(); });
  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-sl]'); if (b) { e.preventDefault(); slashPick(Number(b.dataset.sl)); $('input')?.focus(); return; } if (S.slash.open && !e.target.closest?.('#slash') && e.target.id !== 'input') slashClose(); }, true);
  document.addEventListener('focusout', (e) => { if (e.target.id === 'input') setTimeout(() => { if (document.activeElement?.id !== 'input' && !document.activeElement?.closest?.('#slash')) slashClose(); }, 120); });
  document.addEventListener('keydown', (e) => {
    if (e.target.id !== 'input' || !S.slash.open) return;
    const n = S.slash.list.length;
    if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); S.slash.i = (S.slash.i + 1) % n; slashUpdate(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); S.slash.i = (S.slash.i - 1 + n) % n; slashUpdate(); }
    else if (e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); slashPick(S.slash.i, true); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); slashPick(S.slash.i); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); slashClose(); }
  }, true);

  /* ---------- polling ---------- */
  let fastUntil = 0;
  const fast = () => (fastUntil = Date.now() + 8000);
  async function tick() {
    noticeReplies();
    const busy = S.sessions.some((x) => x.busy) || S.groups.some((x) => x.busy);
    await loadSessions();
    if (S.view === 'chat' && S.curId) await loadCur();
    if (S.view === 'chat' && S.cur?.coord) await loadCoordTree(true);
    await loadGroups();
    if (S.view === 'group' && S.groupId) await loadGroup();
    if (store.get('panel', false)) await loadChanges();
    noticeReplies();
    render();
    const quick = busy || Date.now() < fastUntil || S.cur?.busy;
    setTimeout(tick, quick ? 1200 : 3500);
  }
  async function slowTick() {
    await loadDash();
    await loadAccount();
    await loadChanges();
    renderSide(); renderPanel();
    setTimeout(slowTick, 6000);
  }
  setInterval(() => { if (S.account?.pending) loadAccount().then(renderSide); }, 2500);

  (async () => {
    try { S.models = (await api('/api/models')).models || {}; } catch {}
    try { const r = await api('/api/settings'); S.hubSettings = r.settings || S.hubSettings; S.projects = r.projects || []; } catch {}
    if (S.hubSettings.ui?.prefs) { S.prefs = { ...S.prefs, ...S.hubSettings.ui.prefs }; store.set('prefs', S.prefs); }
    applyPrefs();
    if (S.lang !== 'en') setLang(S.lang);
    await Promise.all([loadDash(), loadSessions(), loadGroups(), loadChanges(), loadAccount()]);
    setTimeout(() => { if (!S.extras) loadExtras(); }, 800);
    if (S.view === 'group' && S.groupId) await loadGroup();
    // A saved pick for an agent that's gone or not ready shouldn't stick.
    if (S.draft.account && !ready(profile(S.draft.account))) S.draft = { work: false, cwd: '' };
    if (S.view === 'chat' && S.curId) await loadCur();
    render();
    setTimeout(tick, 1200);
    setTimeout(slowTick, 6000);
    shotLoop();
    checkUpdate();
    $('input')?.focus();
    // Let the splash play for at least a moment, then fade it away.
    const sp = $('splash');
    if (sp) setTimeout(() => { sp.classList.add('done'); setTimeout(() => { sp.classList.add('out'); document.body.classList.add('ready'); window.adTourMaybe?.(); }, 260); setTimeout(() => sp.remove(), 1100); }, Math.max(0, (document.documentElement.classList.contains('less-motion') ? 400 : 1950) - performance.now()));
  })();
})();
