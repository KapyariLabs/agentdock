// AgentDock extras: file browser, preview server, live terminal, scripts and schedules, GitHub,
// second opinion, branch / retry / edit, logs and update check. Wired into server.mjs by installFeatures().
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pdf': 'application/pdf',
  '.wasm': 'application/wasm', '.xml': 'application/xml', '.csv': 'text/plain; charset=utf-8',
};
const SCRIPT_EXT = /\.(ps1|bat|cmd|js|mjs|cjs|py|sh)$/i;
const now = () => new Date().toISOString();
const killTree = (p) => { if (!p?.pid) return; try { execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {}); } catch { try { p.kill(); } catch {} } };
// The hub may have started before GitHub CLI was installed, so its PATH can be stale: look in the usual places too.
function ghExe() {
  const spots = [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'GitHub CLI', 'gh.exe')];
  for (const f of spots) { try { if (f && fs.existsSync(f)) return f; } catch {} }
  return 'gh';
}
const run = (exe0, args, opts = {}) => new Promise((resolve) => {
  const exe = exe0 === 'gh' ? ghExe() : exe0;
  execFile(exe, args, { windowsHide: true, timeout: opts.timeout || 60_000, maxBuffer: 20_000_000, cwd: opts.cwd, env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' } }, (err, out, errOut) => {
    resolve({ ok: !err, code: err ? err.code ?? 1 : 0, out: String(out || ''), err: String(errOut || err?.message || '') });
  });
});

export function installFeatures(ctx) {
  const { state, saveState, sendJson, listProfiles, runAgentChat, canChat, mediaFor, findSession, sessionView, sendInSession, projFolders, root, who } = ctx;
  if (!Array.isArray(state.schedules)) state.schedules = [];
  if (!Array.isArray(state.schedRuns)) state.schedRuns = [];
  const scriptHome = path.join(root, 'scripts');
  try { fs.mkdirSync(scriptHome, { recursive: true }); } catch {}

  // ---------- logs: everything the hub prints, plus page errors ----------
  const logs = [];
  const addLog = (level, src, text) => { logs.push({ time: now(), level, src, text: String(text).slice(0, 4000) }); if (logs.length > 600) logs.splice(0, logs.length - 600); };
  for (const lvl of ['log', 'warn', 'error']) {
    const orig = console[lvl].bind(console);
    console[lvl] = (...a) => { addLog(lvl === 'log' ? 'info' : lvl, 'hub', a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); orig(...a); };
  }
  process.on('uncaughtException', (e) => addLog('error', 'hub', 'Crash caught: ' + (e?.stack || e)));
  process.on('unhandledRejection', (e) => addLog('error', 'hub', 'Unhandled: ' + (e?.stack || e)));

  // ---------- folders agents and the user may browse ----------
  function roots() {
    const list = [];
    const add = (p, label, kind) => { if (p && fs.existsSync(p) && !list.some((r) => r.path.toLowerCase() === p.toLowerCase())) list.push({ path: p, label, kind }); };
    for (const pj of state.projects) for (const f of projFolders(pj)) add(f, pj.name, 'project');
    for (const f of state.settings.folders || []) add(f.path, path.basename(f.path) || f.path, 'folder');
    add(scriptHome, 'AgentDock scripts', 'scripts');
    for (const d of state.settings.scriptDirs || []) add(d, path.basename(d), 'scripts');
    return list;
  }
  const allowed = (p) => {
    const full = path.resolve(String(p || ''));
    return roots().some((r) => { const base = path.resolve(r.path); return full.toLowerCase() === base.toLowerCase() || full.toLowerCase().startsWith(base.toLowerCase() + path.sep); });
  };
  const mustAllow = (p) => { if (!allowed(p)) throw new Error('That folder is not in a project or your allowed folders.'); return path.resolve(String(p)); };

  // ---------- preview server: /pv/<key>/<file> serves a folder (no token, the key is the secret) ----------
  const previews = new Map(); // key -> folder
  function previewKey(folder) {
    for (const [k, f] of previews) if (f.toLowerCase() === folder.toLowerCase()) return k;
    const k = crypto.randomBytes(12).toString('hex');
    previews.set(k, folder);
    return k;
  }

  // ---------- terminals ----------
  const terms = new Map(); // id -> { proc, out: [{seq, text, kind}], seq, cwd, alive }
  const MARK = '\u0001AD_PROMPT\u0001';
  function startTerm(cwd, id = crypto.randomBytes(5).toString('hex')) {
    const dir = cwd && fs.existsSync(cwd) ? cwd : process.cwd();
    const t = terms.get(id) || { out: [], seq: 0 };
    Object.assign(t, { cwd: dir, alive: true });
    const push = (text, kind = 'out') => {
      const parts = String(text).split(MARK);
      parts.forEach((p, i) => {
        if (i > 0) { const m = p.match(/^([^\r\n]*)\r?\n?/); if (m && /^([A-Za-z]:|\\\\)/.test(m[1])) { t.cwd = m[1] || t.cwd; t.out.push({ seq: ++t.seq, text: '', kind: 'prompt', cwd: t.cwd }); p = p.slice(m[0].length); } }
        if (p) t.out.push({ seq: ++t.seq, text: p, kind });
      });
      if (t.out.length > 3000) t.out.splice(0, t.out.length - 3000);
    };
    const proc = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { cwd: dir, windowsHide: true, env: { ...process.env, TERM: 'dumb' } });
    proc.stdout.on('data', (d) => push(d.toString('utf8')));
    proc.stderr.on('data', (d) => push(d.toString('utf8'), 'err'));
    proc.on('exit', () => { t.alive = false; push('\n[Terminal closed]\n', 'sys'); });
    proc.stdin.write(`[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'; function prompt {''}; Write-Host "${MARK}$((Get-Location).Path)"\n`);
    t.proc = proc;
    terms.set(id, t);
    return id;
  }
  function termWrite(id, text) {
    const t = terms.get(id);
    if (!t || !t.alive) throw new Error('Terminal closed. Open a new one.');
    const cmd = String(text).replace(/\r/g, '');
    t.out.push({ seq: ++t.seq, text: cmd, kind: 'cmd' });
    // The prompt marker goes on its own line, so an error in the command never quotes it back.
    t.proc.stdin.write(`${cmd.split('\n').join('; ')}\nWrite-Host "${MARK}$((Get-Location).Path)"\n`);
  }

  // ---------- scripts and schedules ----------
  function scriptDirs() { return [scriptHome, ...(state.settings.scriptDirs || []).filter((d) => fs.existsSync(d))]; }
  function listScripts() {
    const out = [];
    for (const dir of scriptDirs()) {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const n of names) {
        const f = path.join(dir, n);
        let st; try { st = fs.statSync(f); } catch { continue; }
        if (!st.isFile() || !SCRIPT_EXT.test(n)) continue;
        let about = '', notes = [];
        try {
          // The comment lines at the top describe the script: first = summary, the rest = notes.
          const lines = fs.readFileSync(f, 'utf8').slice(0, 3000).split(/\r?\n/).map((l) => l.trim());
          for (const l of lines) { if (/^#!/.test(l) || (!l && !notes.length)) continue; if (!/^(#|\/\/|::|rem\s|REM\s)/.test(l)) break; notes.push(l.replace(/^(#+|\/\/+|::|rem\s+|REM\s+)\s*/, '').slice(0, 200)); if (notes.length >= 6) break; }
          about = (notes.shift() || '').slice(0, 160);
        } catch {}
        out.push({ path: f, name: n, dir, size: st.size, modified: st.mtime.toISOString(), about, notes, kind: path.extname(n).slice(1).toLowerCase(), schedules: state.schedules.filter((s) => s.kind === 'script' && s.target?.path === f).length });
      }
    }
    return out.sort((a, b) => b.modified.localeCompare(a.modified));
  }
  function scriptCommand(file) {
    const ext = path.extname(file).toLowerCase();
    if (ext === '.ps1') return ['powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file]];
    if (ext === '.bat' || ext === '.cmd') return ['cmd.exe', ['/d', '/c', file]];
    if (ext === '.py') return ['python', [file]];
    // Git Bash, not WSL's bash (which can't see Windows paths the same way).
    if (ext === '.sh') { const gb = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'].find((f) => fs.existsSync(f)); return [gb || 'bash', [file]]; }
    return [process.execPath, [file]];
  }
  const running = new Map(); // run id -> proc
  function logRun(r) { state.schedRuns.unshift(r); state.schedRuns = state.schedRuns.slice(0, 120); }
  function runScript(file, schedId = '') {
    if (!fs.existsSync(file)) throw new Error('Script not found: ' + file);
    const [exe, args] = scriptCommand(file);
    const r = { id: crypto.randomBytes(5).toString('hex'), schedule: schedId, kind: 'script', name: path.basename(file), started: now(), ended: null, ok: null, out: '' };
    logRun(r);
    const proc = spawn(exe, args, { cwd: path.dirname(file), windowsHide: true });
    running.set(r.id, proc);
    const add = (d) => { r.out = (r.out + d.toString('utf8')).slice(-20000); };
    proc.stdout.on('data', add); proc.stderr.on('data', add);
    const timer = setTimeout(() => { add('\n[Stopped after 60 minutes]'); killTree(proc); }, 60 * 60_000);
    proc.on('error', (e) => { add('\n' + e.message); });
    proc.on('exit', (code) => { clearTimeout(timer); running.delete(r.id); r.ended = now(); r.ok = code === 0; r.code = code; saveState(); });
    saveState();
    return r;
  }
  function runAgentSchedule(s) {
    const t = s.target || {};
    const p = listProfiles().find((y) => y.id === t.agent);
    if (!p || !canChat(p)) throw new Error(`${t.agent || 'The agent'} is not ready.`);
    let x = state.sessions.find((y) => y.id === s.sessionId);
    if (!x) {
      x = { id: crypto.randomBytes(6).toString('hex'), account: t.agent, title: 'Scheduled: ' + s.name, model: t.model || '', effort: t.effort || '', work: Boolean(t.work), cwd: '', cli: null, messages: [], busy: false, project: t.project || '', mode: 'code', created: now(), updated: now() };
      state.sessions.push(x);
      s.sessionId = x.id;
    }
    const r = { id: crypto.randomBytes(5).toString('hex'), schedule: s.id, kind: 'agent', name: s.name, started: now(), ended: null, ok: null, out: '', session: x.id };
    logRun(r);
    if (x.busy) { r.ended = now(); r.ok = false; r.out = 'Skipped: the last run was still going.'; return r; }
    sendInSession(x, String(t.prompt || '').trim() || 'Run the scheduled task.');
    const wait = setInterval(() => {
      if (x.busy) return;
      clearInterval(wait);
      const last = x.messages.at(-1);
      r.ended = now(); r.ok = last?.role === 'assistant'; r.out = String(last?.text || '').slice(0, 4000);
      saveState();
    }, 2000);
    return r;
  }
  function nextRun(s, from = Date.now()) {
    const e = s.every || {};
    if (e.type === 'interval') return from + Math.max(5, Number(e.minutes) || 60) * 60_000;
    const [hh, mm] = String(e.time || '09:00').split(':').map(Number);
    const days = Array.isArray(e.days) && e.days.length ? e.days : [0, 1, 2, 3, 4, 5, 6];
    const d = new Date(from);
    for (let i = 0; i < 8; i++) {
      const c = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, hh || 0, mm || 0, 0);
      if (c.getTime() > from && days.includes(c.getDay())) return c.getTime();
    }
    return from + 86400_000;
  }
  function fireSchedule(s) {
    s.lastRun = now();
    s.next = new Date(nextRun(s)).toISOString();
    try { return s.kind === 'agent' ? runAgentSchedule(s) : runScript(s.target?.path, s.id); }
    catch (e) { const r = { id: crypto.randomBytes(5).toString('hex'), schedule: s.id, kind: s.kind, name: s.name, started: now(), ended: now(), ok: false, out: e.message }; logRun(r); return r; }
    finally { saveState(); }
  }
  for (const s of state.schedules) if (!s.next || Date.parse(s.next) < Date.now() - 86400_000) s.next = new Date(nextRun(s)).toISOString();
  setInterval(() => {
    for (const s of state.schedules) if (s.on !== false && s.next && Date.parse(s.next) <= Date.now()) fireSchedule(s);
  }, 20_000);
  const schedView = () => ({ schedules: state.schedules, runs: state.schedRuns.slice(0, 60), scripts: listScripts(), dirs: scriptDirs(), home: scriptHome });

  // ---------- GitHub (through the gh command line tool) ----------
  let ghLogin = null, ghGitSet = false, ghInstall = null;
  async function ghStatus() {
    const v = await run('gh', ['--version'], { timeout: 8000 });
    if (!v.ok) return { installed: false, installing: Boolean(ghInstall && !ghInstall.done), installError: ghInstall?.error || '' };
    const u = await run('gh', ['api', 'user', '--jq', '.login + "|" + (.name // "") + "|" + .avatar_url'], { timeout: 15000 });
    const [login, name, avatar] = u.ok ? u.out.trim().split('|') : [];
    if (login && !ghGitSet) { ghGitSet = true; run('gh', ['auth', 'setup-git'], { timeout: 20000 }); }
    return { installed: true, version: v.out.split('\n')[0], signedIn: Boolean(login), login: login || '', name: name || '', avatar: avatar || '', pending: ghLogin && !ghLogin.done && ghLogin.code ? { code: ghLogin.code, url: 'https://github.com/login/device' } : null };
  }
  async function gitStatus(folder) {
    const s = await run('git', ['status', '--porcelain=v1', '-b'], { cwd: folder, timeout: 20000 });
    if (!s.ok) return { repo: false };
    const lines = s.out.split(/\r?\n/).filter(Boolean);
    const head = lines.shift() || '';
    const m = head.match(/^## ([^.\s]+)(?:\.\.\.(\S+))?(?: \[(?:ahead (\d+))?(?:, )?(?:behind (\d+))?\])?/);
    const remote = await run('git', ['remote', 'get-url', 'origin'], { cwd: folder, timeout: 8000 });
    return {
      repo: true, branch: m?.[1] || '', upstream: m?.[2] || '', ahead: Number(m?.[3] || 0), behind: Number(m?.[4] || 0),
      changes: lines.slice(0, 300).map((l) => ({ code: l.slice(0, 2).trim(), file: l.slice(3) })), remote: remote.ok ? remote.out.trim().replace(/\.git$/, '').replace(/^git@github\.com:/, 'https://github.com/') : '',
    };
  }

  // ---------- second opinion ----------
  async function secondOpinion(x, agent, model, effort) {
    const p = listProfiles().find((y) => y.id === agent);
    if (!p || !canChat(p)) throw new Error('That agent is not ready.');
    if (x.busy) throw new Error('Wait for the reply to finish first.');
    const msgs = x.messages;
    const lastA = [...msgs].reverse().find((m) => m.role === 'assistant');
    if (!lastA) throw new Error('There is no work to check yet.');
    const idx = msgs.lastIndexOf(lastA);
    const lastU = [...msgs.slice(0, idx)].reverse().find((m) => m.role === 'user');
    const files = [...new Set((lastA.steps || []).filter((s) => s && s.file).map((s) => s.file))];
    const folder = projFolders(state.projects.find((q) => q.id === x.project))[0] || x.cwd || '';
    let diff = '';
    if (folder && fs.existsSync(folder)) { const d = await run('git', ['diff', '--stat', '-p', '--no-color'], { cwd: folder, timeout: 20000 }); if (d.ok) diff = d.out.slice(0, 30000); }
    const prompt = `You are giving a second opinion in AgentDock. Another agent (${who(lastA.account || x.account)}) just did some work for the user. Check it carefully: is it correct, complete and safe? Point out real problems first, most serious first, with file names. Say clearly if it looks good. Plain English, short. Do not change any files.\n\nThe user asked:\n${lastU?.text || '(no text)'}\n\nThe agent replied:\n${String(lastA.text).slice(0, 12000)}\n` +
      (files.length ? `\nFiles it changed:\n${files.join('\n')}\n` : '') + (diff ? `\nCurrent uncommitted changes (git diff):\n${diff}\n` : '');
    x.busy = true; x.busySince = Date.now(); x.steps = [{ text: `${who(agent)} is checking the work`, time: now() }]; saveState();
    try {
      const out = await runAgentChat(agent, prompt, { sessionId: null, model, effort, work: false, cwd: folder, dirs: folder ? [folder] : [], onStep: (t) => { x.steps.push({ ...(typeof t === 'object' ? t : { text: t }), time: now() }); } });
      x.messages.push({ role: 'assistant', text: String(out.reply || '').trim(), account: agent, model, review: true, time: now() });
    } catch (e) {
      x.messages.push({ role: 'error', text: 'Second opinion failed: ' + (e.message || e), account: agent, time: now() });
    } finally {
      x.busy = false; x.busySince = null; x.steps = []; x.updated = now(); saveState();
    }
  }

  function cloneSession(x, upto, title) {
    const y = {
      ...JSON.parse(JSON.stringify({ ...x, messages: x.messages.slice(0, upto) })),
      id: crypto.randomBytes(6).toString('hex'), title: title || (x.title + ' (branch)').slice(0, 60), cli: null, clis: {}, seen: {}, busy: false, steps: [], context: null,
      branchOf: x.id, archived: false, created: now(), updated: now(),
    };
    delete y.webTab;
    state.sessions.push(y);
    return y;
  }

  // ---------- update check: the page reloads itself when its files change ----------
  const uiVersion = () => {
    let v = 0;
    for (const f of ['index.html', 'app.js', 'app.css']) { try { v = Math.max(v, fs.statSync(path.join(root, 'desktop', f)).mtimeMs); } catch {} }
    return String(Math.round(v));
  };

  const getHandlers = {
    '/api/fs/roots': () => ({ roots: roots() }),
    '/api/fs/list': (q) => {
      const dir = mustAllow(q.get('path'));
      const all = q.get('all') === '1';
      const items = fs.readdirSync(dir, { withFileTypes: true })
        .filter((d) => all || !(d.name.startsWith('.') || d.name === 'node_modules' || d.name === '__pycache__'))
        .slice(0, 800)
        .map((d) => { let size = 0, modified = ''; try { const st = fs.statSync(path.join(dir, d.name)); size = st.size; modified = st.mtime.toISOString(); } catch {} return { name: d.name, dir: d.isDirectory(), size, modified }; })
        .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      return { path: dir, parent: allowed(path.dirname(dir)) && path.dirname(dir) !== dir ? path.dirname(dir) : '', items };
    },
    '/api/fs/read': (q) => {
      const file = mustAllow(q.get('path'));
      const st = fs.statSync(file);
      const ext = path.extname(file).toLowerCase();
      const key = previewKey(path.dirname(file));
      const raw = `/pv/${key}/${encodeURIComponent(path.basename(file))}`;
      if (/^\.(png|jpe?g|gif|webp|svg|ico)$/.test(ext)) return { path: file, size: st.size, kind: 'image', raw };
      if (/^\.(mp4|webm|mp3|wav|pdf)$/.test(ext)) return { path: file, size: st.size, kind: 'media', raw };
      const buf = fs.readFileSync(file, { encoding: null }).subarray(0, 600_000);
      if (buf.includes(0)) return { path: file, size: st.size, kind: 'binary' };
      return { path: file, size: st.size, kind: 'text', text: buf.toString('utf8'), cut: st.size > 600_000, raw, html: /^\.html?$/.test(ext) };
    },
    '/api/term/read': (q) => {
      const t = terms.get(q.get('id'));
      if (!t) return { gone: true };
      const since = Number(q.get('since') || 0);
      return { out: t.out.filter((o) => o.seq > since), cwd: t.cwd, alive: t.alive, seq: t.seq };
    },
    '/api/schedules': () => schedView(),
    // One script's text, for editing on the phone. Only scripts in the script folders.
    '/api/scripts/read': (q) => { const s = listScripts().find((y) => y.path === q.get('path')); if (!s) throw new Error('Script not found.'); return { path: s.path, name: s.name, text: fs.readFileSync(s.path, 'utf8').slice(0, 200_000) }; },
    '/api/github/status': async () => ({ github: await ghStatus() }),
    '/api/github/repos': async () => {
      const r = await run('gh', ['repo', 'list', '--limit', '100', '--json', 'name,nameWithOwner,description,updatedAt,isPrivate,url,primaryLanguage'], { timeout: 30000 });
      if (!r.ok) throw new Error(r.err.trim().split('\n')[0] || 'Could not list repos.');
      return { repos: JSON.parse(r.out || '[]') };
    },
    '/api/git/status': async (q) => ({ git: await gitStatus(mustAllow(q.get('folder'))) }),
    '/api/logs': () => ({ logs: logs.slice(-400).reverse() }),
    '/api/version': () => { let version = ''; try { version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || ''; } catch {} return { ui: uiVersion(), version }; },
    // Ctrl+K: words inside chats and group chats
    '/api/search': (q) => {
      const term = String(q.get('q') || '').trim().toLowerCase();
      if (term.length < 2) return { hits: [] };
      const hits = [];
      const snip = (text) => {
        const t = String(text || '').replace(/\s+/g, ' ');
        const i = t.toLowerCase().indexOf(term);
        if (i < 0) return null;
        const a = Math.max(0, i - 50);
        return (a ? '…' : '') + t.slice(a, i + term.length + 70) + (i + term.length + 70 < t.length ? '…' : '');
      };
      const scan = (list, group) => {
        for (const c of [...list].sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')))) {
          if (hits.length >= 40) return;
          const t = snip(c.title);
          let found = t ? { snippet: c.title } : null;
          if (!found) for (const m of [...(c.messages || [])].reverse()) { const s = snip(m.text); if (s) { found = { snippet: s }; break; } }
          if (found) hits.push({ id: c.id, group, title: c.title || (group ? 'Group chat' : 'Chat'), snippet: found.snippet });
        }
      };
      scan(state.sessions.filter((s) => !s.deleted), false);
      scan(state.groups || [], true);
      return { hits };
    },
    // Preview: local web servers that are running right now (dev servers agents start)
    '/api/preview/ports': async () => {
      const r = await run('netstat', ['-ano', '-p', 'tcp'], { timeout: 8000 });
      const ports = new Set();
      for (const line of r.out.split(/\r?\n/)) {
        const m = line.match(/^\s*TCP\s+(127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)\s+\S+\s+LISTENING/i);
        if (!m) continue;
        const port = Number(m[2]);
        if (port < 1024 || port >= 49152 || [17440, 17441, 17450, 5040, 5357, 7680, 9222].includes(port)) continue;
        ports.add(port);
      }
      const checks = await Promise.all([...ports].slice(0, 40).map(async (port) => {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(700), redirect: 'manual' });
          const type = res.headers.get('content-type') || '';
          if (res.status >= 400 || !/html/i.test(type)) return null;
          const body = (await res.text()).slice(0, 4000);
          const title = (body.replace(/<!--[\s\S]*?-->/g, '').match(/<title[^>]*>([^<]{1,80})/i) || [])[1] || '';
          return { port, title: title.trim() };
        } catch { return null; }
      }));
      return { ports: checks.filter(Boolean).sort((a, b) => a.port - b.port).slice(0, 12) };
    },
    // Address bar suggestions from the history copied out of Chrome
    '/api/browser/history': (q) => {
      const term = String(q.get('q') || '').trim().toLowerCase();
      const list = browserHistory();
      if (!term) return { items: list.slice(0, 8) };
      return { items: list.filter((h) => h.url.toLowerCase().includes(term) || h.title.toLowerCase().includes(term)).sort((a, b) => b.visits - a.visits).slice(0, 8) };
    },
  };

  // ---------- built-in browser: copy sign-ins and history out of Chrome ----------
  // Cookies go straight from Chrome to the built-in browser over the local debugging link. Nothing is logged or sent anywhere.
  // Passwords can't be copied: Chrome locks them to Chrome, and AgentDock never handles them.
  const BUILTIN_PORT = 17450;
  const browserDir = path.resolve(root, '..', 'Caches', 'agentdock-browser');
  const histFile = path.join(browserDir, 'imported-history.json');
  let histCache = null;
  function browserHistory() {
    if (histCache) return histCache;
    try { histCache = JSON.parse(fs.readFileSync(histFile, 'utf8')); } catch { histCache = []; }
    return histCache;
  }
  function cdpOnce(wsUrl, calls, timeoutMs = 60_000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const out = [];
      let n = 0;
      const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('Timed out. If Chrome shows "Allow remote debugging?", click Allow and try again.')); }, timeoutMs);
      const next = () => {
        if (n >= calls.length) { clearTimeout(timer); try { ws.close(); } catch {} resolve(out); return; }
        ws.send(JSON.stringify({ id: n + 1, method: calls[n][0], params: calls[n][1] || {} }));
      };
      ws.addEventListener('open', next);
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Could not connect.')); });
      ws.addEventListener('message', (ev) => {
        let m; try { m = JSON.parse(String(ev.data)); } catch { return; }
        if (m.id !== n + 1) return;
        if (m.error) { clearTimeout(timer); try { ws.close(); } catch {} reject(new Error(m.error.message || 'Browser said no.')); return; }
        out.push(m.result || {}); n++; next();
      });
    });
  }
  async function chromeCookies() {
    const { cdp } = ctx;
    // Reuse the open link to Chrome when there is one, so Chrome doesn't ask to Allow again.
    if (cdp?.isConnected() && !String(cdp.wsUrl || '').includes(':' + BUILTIN_PORT + '/')) return (await cdp.send('Storage.getCookies', {}, undefined, 60_000)).cookies || [];
    const portFile = path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'User Data', 'DevToolsActivePort');
    let lines = [];
    try { lines = fs.readFileSync(portFile, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean); } catch {}
    if (lines.length < 2) throw new Error('Open Chrome first, and turn on remote debugging at chrome://inspect/#remote-debugging (one time).');
    const [res] = await cdpOnce(`ws://127.0.0.1:${lines[0]}${lines[1]}`, [['Storage.getCookies']]);
    return res.cookies || [];
  }
  async function importChromeHistory() {
    const src = path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'User Data', 'Default', 'History');
    if (!fs.existsSync(src)) return 0;
    fs.mkdirSync(browserDir, { recursive: true });
    const tmp = path.join(browserDir, 'History.copy');
    try {
      fs.copyFileSync(src, tmp);
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(tmp, { readOnly: true });
      const rows = db.prepare("SELECT url, title, visit_count AS visits FROM urls WHERE hidden = 0 AND url LIKE 'http%' ORDER BY last_visit_time DESC LIMIT 5000").all();
      db.close();
      histCache = rows.map((r) => ({ url: String(r.url).slice(0, 600), title: String(r.title || '').slice(0, 160), visits: Number(r.visits) || 0 }));
      fs.writeFileSync(histFile, JSON.stringify(histCache));
      return histCache.length;
    } catch (e) { addLog('warn', 'browser', 'History copy failed: ' + e.message); return 0; } finally { try { fs.unlinkSync(tmp); } catch {} }
  }
  async function importFromChrome() {
    let ws;
    try { ws = (await (await fetch(`http://127.0.0.1:${BUILTIN_PORT}/json/version`, { signal: AbortSignal.timeout(2000) })).json()).webSocketDebuggerUrl; } catch {}
    if (!ws) throw new Error('Open the Browser tab in AgentDock first, then try again.');
    const raw = await chromeCookies();
    const cookies = raw.map((c) => {
      const o = { name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly };
      if (c.sameSite) o.sameSite = c.sameSite;
      if (!c.session && c.expires > 0) o.expires = c.expires;
      if (c.priority) o.priority = c.priority;
      if (c.sourceScheme) o.sourceScheme = c.sourceScheme;
      if (c.partitionKey && typeof c.partitionKey === 'object') o.partitionKey = c.partitionKey;
      return o;
    });
    const calls = [];
    for (let i = 0; i < cookies.length; i += 400) calls.push(['Storage.setCookies', { cookies: cookies.slice(i, i + 400) }]);
    if (calls.length) await cdpOnce(ws, calls, 30_000);
    const history = await importChromeHistory();
    addLog('info', 'browser', `Copied ${cookies.length} cookies and ${history} history items from Chrome.`);
    return { cookies: cookies.length, history };
  }

  const postHandlers = {
    '/api/preview/open': (d) => {
      const target = mustAllow(d.path);
      const isDir = fs.statSync(target).isDirectory();
      const folder = isDir ? target : path.dirname(target);
      const file = isDir ? (fs.existsSync(path.join(folder, 'index.html')) ? 'index.html' : '') : path.basename(target);
      return { url: `/pv/${previewKey(folder)}/${file.split(/[\\/]/).map(encodeURIComponent).join('/')}` };
    },
    '/api/fs/write': (d) => {
      const file = mustAllow(d.path);
      if (typeof d.text !== 'string') throw new Error('Nothing to save.');
      fs.writeFileSync(file, d.text, 'utf8');
      return { saved: true };
    },
    '/api/term/start': (d) => ({ id: startTerm(String(d.cwd || '')) }),
    '/api/term/write': (d) => { termWrite(String(d.id || ''), String(d.text || '')); return {}; },
    '/api/term/stop': (d) => {
      const t = terms.get(String(d.id || ''));
      if (t) { killTree(t.proc); if (d.restart) { t.out.push({ seq: ++t.seq, text: '\n[Stopped]\n', kind: 'sys' }); startTerm(t.cwd, String(d.id)); } else terms.delete(String(d.id)); }
      return {};
    },
    '/api/scripts/dirs': (d) => {
      const dirs = (Array.isArray(d.dirs) ? d.dirs : []).map((x) => String(x).trim()).filter((x) => x && fs.existsSync(x) && path.resolve(x) !== scriptHome).slice(0, 20);
      state.settings.scriptDirs = [...new Set(dirs)];
      saveState();
      return schedView();
    },
    '/api/scripts/save': (d) => {
      const name = String(d.name || '').trim().replace(/[^\w .-]+/g, '_');
      if (!SCRIPT_EXT.test(name)) throw new Error('Name it with .ps1, .bat, .cmd, .js, .py or .sh at the end.');
      const dir = d.dir && scriptDirs().includes(d.dir) ? d.dir : scriptHome;
      fs.writeFileSync(path.join(dir, name), String(d.text || ''), 'utf8');
      return schedView();
    },
    '/api/scripts/run': (d) => { const file = String(d.path || ''); if (!listScripts().some((s) => s.path === file)) throw new Error('Script not found.'); return { run: runScript(file), ...schedView() }; },
    '/api/runs/stop': (d) => { const p = running.get(String(d.id || '')); if (p) killTree(p); return schedView(); },
    '/api/schedules/save': (d) => {
      const q = d.schedule || {};
      const kind = q.kind === 'agent' ? 'agent' : 'script';
      const every = q.every?.type === 'interval' ? { type: 'interval', minutes: Math.max(5, Math.min(10080, Number(q.every.minutes) || 60)) } : { type: 'daily', time: /^\d{1,2}:\d{2}$/.test(q.every?.time || '') ? q.every.time : '09:00', days: (Array.isArray(q.every?.days) ? q.every.days : [0, 1, 2, 3, 4, 5, 6]).map(Number).filter((n) => n >= 0 && n <= 6) };
      const target = kind === 'script' ? { path: String(q.target?.path || '') } : { agent: String(q.target?.agent || ''), model: String(q.target?.model || ''), effort: String(q.target?.effort || ''), prompt: String(q.target?.prompt || '').slice(0, 8000), project: String(q.target?.project || ''), work: q.target?.work === true };
      if (kind === 'script' && !fs.existsSync(target.path)) throw new Error('Pick a script.');
      if (kind === 'agent' && (!target.agent || !target.prompt)) throw new Error('Pick an agent and say what it should do.');
      const name = String(q.name || '').trim().slice(0, 60) || (kind === 'script' ? path.basename(target.path) : 'Agent task');
      let s = state.schedules.find((y) => y.id === q.id);
      if (!s) { s = { id: crypto.randomBytes(5).toString('hex'), created: now(), on: true }; state.schedules.push(s); }
      Object.assign(s, { name, kind, target, every, on: q.on !== false });
      s.next = new Date(nextRun(s)).toISOString();
      saveState();
      return schedView();
    },
    '/api/schedules/delete': (d) => { state.schedules = state.schedules.filter((s) => s.id !== d.id); saveState(); return schedView(); },
    '/api/schedules/toggle': (d) => { const s = state.schedules.find((y) => y.id === d.id); if (s) { s.on = !s.on; s.next = new Date(nextRun(s)).toISOString(); saveState(); } return schedView(); },
    '/api/schedules/run': (d) => { const s = state.schedules.find((y) => y.id === d.id); if (!s) throw new Error('Schedule not found.'); return { run: fireSchedule(s), ...schedView() }; },
    // Install GitHub CLI quietly in the background (Windows may ask once to allow it).
    '/api/github/install': async () => {
      if (ghInstall && !ghInstall.done) return { installing: true };
      ghInstall = { done: false, error: '' };
      const me = ghInstall;
      run('winget', ['install', '--id', 'GitHub.cli', '-e', '--silent', '--accept-source-agreements', '--accept-package-agreements'], { timeout: 10 * 60_000 })
        .then(async (r) => { me.done = true; if (!(await run('gh', ['--version'], { timeout: 8000 })).ok) me.error = (r.out + r.err).trim().split('\n').pop() || 'Install did not finish.'; });
      return { installing: true };
    },
    '/api/github/login': async () => {
      if (ghLogin && !ghLogin.done && ghLogin.code) return { code: ghLogin.code, url: 'https://github.com/login/device' };
      if (ghLogin && !ghLogin.done) { try { killTree(ghLogin.proc); } catch {} ghLogin = null; }
      const proc = spawn(ghExe(), ['auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key'], { windowsHide: true, env: { ...process.env, GH_BROWSER: 'none', BROWSER: 'none' } });
      ghLogin = { proc, code: '', done: false, out: '' };
      const me = ghLogin;
      const onData = (b) => { me.out += b.toString(); const m = me.out.match(/one-time code[^A-Z0-9]{0,6}([A-Z0-9]{4}-[A-Z0-9]{4})/i); if (m) me.code = m[1]; if (/Press Enter/i.test(me.out)) { try { proc.stdin.write('\n'); } catch {} } };
      proc.stdout.on('data', onData); proc.stderr.on('data', onData);
      // When sign-in finishes, let git use it too, so pushes never pop up a separate GitHub window.
      proc.on('exit', (code) => { me.done = true; if (code === 0) run('gh', ['auth', 'setup-git'], { timeout: 20000 }); });
      setTimeout(() => { if (!me.done) killTree(proc); }, 15 * 60_000);
      for (let i = 0; i < 40 && !me.code && !me.done; i++) await new Promise((r) => setTimeout(r, 250));
      if (!me.code) throw new Error(me.out.trim().split('\n').pop() || 'GitHub sign-in did not start.');
      return { code: me.code, url: 'https://github.com/login/device' };
    },
    '/api/github/logout': async () => { await run('gh', ['auth', 'logout', '--hostname', 'github.com'], { timeout: 15000 }); return { github: await ghStatus() }; },
    '/api/github/clone': async (d) => {
      const repo = String(d.repo || '').trim();
      const parent = mustAllow(d.into);
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Pick a repo.');
      const dest = path.join(parent, repo.split('/')[1]);
      if (fs.existsSync(dest)) throw new Error('That folder already exists: ' + dest);
      const r = await run('gh', ['repo', 'clone', repo, dest], { timeout: 10 * 60_000 });
      if (!r.ok) throw new Error(r.err.trim().split('\n').pop() || 'Clone failed.');
      const proj = { id: crypto.randomBytes(5).toString('hex'), name: repo.split('/')[1], folders: [dest], folder: dest, notes: `GitHub: https://github.com/${repo}`, color: 'blue', created: now(), updated: now() };
      state.projects.push(proj); saveState();
      return { folder: dest, project: proj, projects: state.projects };
    },
    '/api/git/commit': async (d) => {
      const folder = mustAllow(d.folder);
      const msg = String(d.message || '').trim();
      if (!msg) throw new Error('Write a short note about the change.');
      let r = await run('git', ['add', '-A'], { cwd: folder });
      if (!r.ok) throw new Error(r.err.trim() || 'git add failed');
      r = await run('git', ['commit', '-m', msg], { cwd: folder });
      if (!r.ok && !/nothing to commit/i.test(r.out + r.err)) throw new Error((r.err || r.out).trim().split('\n').pop());
      if (d.push) { r = await run('git', ['push'], { cwd: folder, timeout: 5 * 60_000 }); if (!r.ok) throw new Error(r.err.trim().split('\n').pop() || 'Push failed'); }
      return { git: await gitStatus(folder) };
    },
    '/api/git/pull': async (d) => { const folder = mustAllow(d.folder); const r = await run('git', ['pull', '--ff-only'], { cwd: folder, timeout: 5 * 60_000 }); if (!r.ok) throw new Error(r.err.trim().split('\n').pop() || 'Pull failed'); return { git: await gitStatus(folder) }; },
    '/api/session/review': (d) => {
      const x = findSession(String(d.id || ''));
      secondOpinion(x, String(d.agent || ''), String(d.model || ''), String(d.effort || '')).catch(() => {});
      return { session: sessionView(x, true) };
    },
    '/api/session/branch': (d) => {
      const x = findSession(String(d.id || ''));
      const upto = Math.max(0, Math.min(x.messages.length, Number(d.upto ?? x.messages.length)));
      return { session: sessionView(cloneSession(x, upto), true) };
    },
    '/api/session/edit': (d) => {
      const x = findSession(String(d.id || ''));
      const i = Number(d.index);
      if (!(x.messages[i]?.role === 'user')) throw new Error('Only your own messages can be edited.');
      const text = String(d.text || '').trim();
      if (!text) throw new Error('Type a message');
      const y = cloneSession(x, i, x.title);
      sendInSession(y, text, '', x.messages[i].images || []);
      return { session: sessionView(y, true) };
    },
    '/api/session/retry': (d) => {
      const x = findSession(String(d.id || ''));
      if (x.busy) throw new Error('Still working.');
      let i = x.messages.length - 1;
      while (i >= 0 && x.messages[i].role !== 'user') i--;
      if (i < 0) throw new Error('Nothing to retry.');
      const u = x.messages[i];
      x.messages = x.messages.slice(0, i);
      sendInSession(x, u.text, 'The user asked you to try that last message again. Give a fresh, better answer.', u.images || [], { files: u.files || [] });
      return { session: sessionView(x, true) };
    },
    '/api/logs/client': (d) => { addLog('error', 'page', String(d.text || '').slice(0, 4000)); return {}; },
    '/api/logs/clear': () => { logs.length = 0; return {}; },
    '/api/browser/import': () => importFromChrome(),
  };

  return {
    // Routes that need no token (the long random key in the address is the secret).
    open(req, res, url) {
      if (req.method !== 'GET' || !url.pathname.startsWith('/pv/')) return false;
      const [, , key, ...rest] = url.pathname.split('/');
      const folder = previews.get(key);
      if (!folder) { sendJson(req, res, 404, { error: 'Preview ended. Open it again.' }); return true; }
      let rel = decodeURIComponent(rest.join('/')) || 'index.html';
      let file = path.resolve(folder, rel);
      if (!file.toLowerCase().startsWith(path.resolve(folder).toLowerCase())) { sendJson(req, res, 400, { error: 'Bad path' }); return true; }
      try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch {}
      if (!fs.existsSync(file)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found: ' + rel); return true; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
      return true;
    },
    async get(req, res, url) {
      const h = getHandlers[url.pathname];
      if (!h) return false;
      sendJson(req, res, 200, { ok: true, ...(await h(url.searchParams)) });
      return true;
    },
    async post(req, res, url, data) {
      const h = postHandlers[url.pathname];
      if (!h) return false;
      sendJson(req, res, 200, { ok: true, ...(await h(data || {})) });
      return true;
    },
    addLog,
  };
}
