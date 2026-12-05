import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec, execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { listExtras, removeExtra, extraModels, runExtra, setReuseFinders } from './extra-agents.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const profilesRoot = path.join(root, 'profiles');
const mcpPath = path.join(root, 'mcp.mjs');
const nodeExe = process.execPath;
const home = os.homedir();

export const AGENT_COLORS = {
  'claude-1': { hex: '#EA580C', chrome: 'orange', short: 'Claude 1' },
  'claude-2': { hex: '#DB2777', chrome: 'pink', short: 'Claude 2' },
  'claude-3': { hex: '#DC2626', chrome: 'red', short: 'Claude 3' },
  'claude-4': { hex: '#CA8A04', chrome: 'yellow', short: 'Claude 4' },
  'claude-5': { hex: '#9333EA', chrome: 'purple', short: 'Claude 5' },
  'claude-desktop': { hex: '#EA580C', chrome: 'orange', short: 'Claude' },
  'codex-1': { hex: '#059669', chrome: 'green', short: 'Codex 1' },
  'codex-2': { hex: '#0891B2', chrome: 'cyan', short: 'Codex 2' },
  'grok-1': { hex: '#a1a1aa', chrome: 'grey', short: 'Grok' },
  antigravity: { hex: '#2563EB', chrome: 'blue', short: 'Antigravity' },
};

const FALLBACK_COLORS = [
  { hex: '#EA580C', chrome: 'orange' },
  { hex: '#2563EB', chrome: 'blue' },
  { hex: '#059669', chrome: 'green' },
  { hex: '#9333EA', chrome: 'purple' },
  { hex: '#DB2777', chrome: 'pink' },
  { hex: '#0891B2', chrome: 'cyan' },
  { hex: '#DC2626', chrome: 'red' },
  { hex: '#CA8A04', chrome: 'yellow' },
];

// Chrome tab-group colours, so a picked colour matches the tab group and the page outline.
export const CHROME_COLORS = {
  orange: '#F97316', red: '#EF4444', pink: '#EC4899', purple: '#A855F7', blue: '#3B82F6',
  cyan: '#06B6D4', green: '#22C55E', yellow: '#EAB308', grey: '#A1A1AA',
};
// The user's nicknames and colours per agent: { id: { name, color } }. Set by the hub from its state.
const PREFS = {};
export function setAgentPrefs(prefs) {
  for (const k of Object.keys(PREFS)) delete PREFS[k];
  Object.assign(PREFS, prefs || {});
}

export function getAgentColor(id) {
  const pref = PREFS[id];
  if (pref?.color && CHROME_COLORS[pref.color]) {
    return { hex: CHROME_COLORS[pref.color], chrome: pref.color, short: pref.name || AGENT_COLORS[id]?.short || String(id) };
  }
  if (AGENT_COLORS[id]) return pref?.name ? { ...AGENT_COLORS[id], short: pref.name } : AGENT_COLORS[id];
  let hash = 0;
  for (let i = 0; i < String(id).length; i++) {
    hash = (hash * 31 + String(id).charCodeAt(i)) >>> 0;
  }
  const pick = FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
  return { ...pick, short: pref?.name || String(id).replace(/-/g, ' ') };
}

setTimeout(() => setReuseFinders({ claude: () => findClaudeExe(), codex: () => findCodexExe() }), 0);
// Found once and kept: these lookups walk folders or start PowerShell, which froze the hub (and the app) for a second or two.
let claudeExeCache = null;
function findClaudeExe() {
  if (claudeExeCache && (claudeExeCache.exe === 'claude' ? Date.now() - claudeExeCache.at < 60_000 : fs.existsSync(claudeExeCache.exe))) return claudeExeCache.exe;
  claudeExeCache = { exe: findClaudeExeSlow(), at: Date.now() };
  return claudeExeCache.exe;
}
function findClaudeExeSlow() {
  const base = path.join(
    process.env.LOCALAPPDATA || '',
    'Claude-Data',
    'claude_pzs8sxrjxfjjc',
    'claude-code'
  );
  if (fs.existsSync(base)) {
    const found = [];
    const walk = (dir, depth = 0) => {
      if (depth > 3) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, depth + 1);
        else if (entry.name.toLowerCase() === 'claude.exe') {
          found.push({ full, mtime: fs.statSync(full).mtimeMs });
        }
      }
    };
    walk(base);
    if (found.length) {
      found.sort((a, b) => b.mtime - a.mtime);
      return found[0].full;
    }
  }
  return 'claude';
}

let codexExeCache = null, codexExeAt = 0;
function findCodexExe() {
  if (codexExeCache && (codexExeCache === 'codex' ? Date.now() - codexExeAt < 20_000 : fs.existsSync(codexExeCache))) return codexExeCache;
  codexExeCache = findCodexExeSlow(); codexExeAt = Date.now();
  return codexExeCache;
}

function findCodexExeSlow() {
  try {
    const loc = execSync(
      'powershell -NoProfile -Command "(Get-AppxPackage OpenAI.Codex | Select-Object -First 1).InstallLocation"',
      { encoding: 'utf8', timeout: 15000, windowsHide: true }
    ).trim();
    if (loc) {
      const exe = path.join(loc, 'app', 'resources', 'codex.exe');
      if (fs.existsSync(exe)) return exe;
    }
  } catch {}
  return 'codex';
}

// Grok keeps the models its server offers this account in ~/.grok/models_cache.json; read it so new ones show up by themselves.
function grokModels() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, '.grok', 'models_cache.json'), 'utf8'));
    const list = Object.values(j.models || {}).map((m) => m.info || m).filter((m) => m && m.id && !m.hidden).map((m) => ({ id: m.id, label: m.name || m.id }));
    if (list.length) return list;
  } catch {}
  return [{ id: 'grok-4.7', label: 'Grok 4.7' }];
}

function findGrokExe() {
  const local = path.join(home, '.grok', 'bin', 'grok.exe');
  if (fs.existsSync(local)) return local;
  return 'grok';
}

function wireClaudeMcp(jsonPath, agentId) {
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  let data = {};
  if (fs.existsSync(jsonPath)) {
    try { data = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch {}
  }
  if (!data.mcpServers || typeof data.mcpServers !== 'object') data.mcpServers = {};
  data.mcpServers['kapyari-chrome-hub'] = { command: nodeExe, args: [mcpPath, agentId] };
  fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function wireCodexMcp(tomlPath, agentId) {
  fs.mkdirSync(path.dirname(tomlPath), { recursive: true });
  let content = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, 'utf8') : '';
  const block = [
    '[mcp_servers.kapyari_chrome_hub]',
    `command = '${nodeExe}'`,
    `args = ['${mcpPath}', '${agentId}']`,
    'startup_timeout_sec = 30',
  ].join('\n');
  const sectionRe = /\[mcp_servers\.kapyari_chrome_hub\][\s\S]*?(?=\n\[|$)/;
  if (sectionRe.test(content)) content = content.replace(sectionRe, block);
  else content = content.replace(/\s*$/, '') + (content.trim() ? '\n\n' : '') + block + '\n';
  fs.writeFileSync(tomlPath, content, 'utf8');
}

function decodeJwtEmail(jwt) {
  if (!jwt || typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload.email || payload.preferred_username || payload.name || null;
  } catch {
    return null;
  }
}

function inspectClaudeAuth(configDir, isDefault) {
  const jsonFile = isDefault ? path.join(home, '.claude.json') : path.join(configDir, '.claude.json');
  const credFile = path.join(configDir, '.credentials.json');
  let email = null;
  let displayName = null;
  let plan = null;
  let signedIn = false;
  let usage = null;

  if (fs.existsSync(jsonFile)) {
    try {
      const j = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
      if (j.oauthAccount?.emailAddress) {
        email = j.oauthAccount.emailAddress;
        displayName = j.oauthAccount.displayName || j.oauthAccount.fullName || null;
        plan = j.oauthAccount.billingType || j.oauthAccount.organizationRateLimitTier || null;
        signedIn = true;
      }
      const cu = j.cachedUsageUtilization;
      if (cu?.utilization) {
        const fh = cu.utilization.five_hour;
        const sd = cu.utilization.seven_day;
        usage = {
          fetched_at: cu.fetchedAtMs || null,
          five_hour: fh ? { percent: Number(fh.utilization ?? 0), resets_at: fh.resets_at || null } : null,
          weekly: sd ? { percent: Number(sd.utilization ?? 0), resets_at: sd.resets_at || null } : null,
        };
      }
    } catch {}
  }
  if (!signedIn && fs.existsSync(credFile)) {
    try {
      const stat = fs.statSync(credFile);
      if (stat.size > 10) signedIn = true;
    } catch {}
  }
  // A login that has ended (no token, or Claude marked it ended) can't chat until signed in again.
  let tokenExpired = false;
  if (signedIn) {
    try {
      const o = JSON.parse(fs.readFileSync(credFile, 'utf8')).claudeAiOauth || {};
      if (o.loginEnded || !o.accessToken) tokenExpired = true;
      else if (o.expiresAt && o.expiresAt < Date.now() && !o.refreshToken) tokenExpired = true;
    } catch {
      tokenExpired = true;
    }
  }
  return { signedIn, email, displayName, plan, usage: tokenExpired ? null : usage, tokenExpired };
}

function inspectCodexAuth(codexHome) {
  const authFile = path.join(codexHome, 'auth.json');
  if (!fs.existsSync(authFile)) return { signedIn: false, email: null };
  try {
    const raw = fs.readFileSync(authFile, 'utf8');
    if (raw.trim().length < 10) return { signedIn: false, email: null };
    const j = JSON.parse(raw);
    const idToken = j.tokens?.id_token || j.id_token || null;
    const email = decodeJwtEmail(idToken);
    const signedIn = Boolean(idToken || j.tokens?.access_token || j.OPENAI_API_KEY);
    let plan = null;
    try { plan = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'))['https://api.openai.com/auth']?.chatgpt_plan_type || null; } catch {}
    // A ChatGPT sign-in with no refresh token left can't renew itself.
    const tokenExpired = Boolean(j.tokens && !j.tokens.refresh_token && !j.tokens.access_token && !j.OPENAI_API_KEY);
    return { signedIn, email, plan, tokenExpired, usage: codexLogUsage(codexHome) };
  } catch {
    return { signedIn: false, email: null };
  }
}

// Codex writes its 5-hour and weekly use into every session log (token_count -> rate_limits).
// Read the newest log's last numbers; cached by file time so this stays cheap.
const codexLogCache = new Map(); // home -> { file, mtime, usage }
function codexWindows(primary, secondary, at) {
  const w = (x) => (x && x.used_percent != null ? { percent: Math.round(Number(x.used_percent)), resets_at: x.resets_at || x.reset_at ? new Date(Number(x.resets_at || x.reset_at) * 1000).toISOString() : null } : null);
  const all = [primary, secondary].filter(Boolean);
  const mins = (x) => Number(x.window_minutes || (x.limit_window_seconds ? x.limit_window_seconds / 60 : 0));
  const five = all.find((x) => mins(x) > 0 && mins(x) <= 600) || primary;
  const week = all.find((x) => mins(x) > 600) || (secondary !== five ? secondary : null);
  return { fetched_at: at, five_hour: w(five), weekly: w(week) };
}
function codexLogUsage(home) {
  try {
    const root = path.join(home, 'sessions');
    if (!fs.existsSync(root)) return null;
    let newest = null;
    const years = fs.readdirSync(root).filter((n) => /^\d{4}$/.test(n)).sort().slice(-2).reverse();
    outer: for (const y of years) {
      for (const m of fs.readdirSync(path.join(root, y)).sort().reverse()) {
        for (const d of fs.readdirSync(path.join(root, y, m)).sort().reverse()) {
          const dir = path.join(root, y, m, d);
          for (const n of fs.readdirSync(dir)) {
            if (!n.endsWith('.jsonl')) continue;
            const st = fs.statSync(path.join(dir, n));
            if (!newest || st.mtimeMs > newest.mtime) newest = { file: path.join(dir, n), mtime: st.mtimeMs };
          }
          if (newest) break outer;
        }
      }
    }
    if (!newest) return null;
    const c = codexLogCache.get(home);
    if (c && c.file === newest.file && c.mtime === newest.mtime) return c.usage;
    // Only the end of the file is needed.
    const fd = fs.openSync(newest.file, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 400_000);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n').reverse();
    let usage = null;
    for (const line of lines) {
      if (!line.includes('"rate_limits"')) continue;
      try {
        const rl = JSON.parse(line).payload?.rate_limits;
        if (rl && (rl.primary || rl.secondary)) { usage = codexWindows(rl.primary, rl.secondary, Math.round(newest.mtime)); break; }
      } catch {}
    }
    codexLogCache.set(home, { ...newest, usage });
    return usage;
  } catch { return null; }
}
// Live numbers, the same request the Codex app makes for its own status page.
async function fetchLiveCodexUsage(id, home) {
  const cached = liveUsageCache.get(id);
  if (cached && (Date.now() - cached.fetchedAt < USAGE_TTL_MS || (cached.retryAt && Date.now() < cached.retryAt))) return cached;
  let t = null;
  try { t = JSON.parse(fs.readFileSync(path.join(home, 'auth.json'), 'utf8')).tokens || null; } catch { return null; }
  if (!t?.access_token) return null;
  let acct = t.account_id;
  if (!acct) { try { acct = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString('utf8'))['https://api.openai.com/auth']?.chatgpt_account_id; } catch {} }
  try {
    const headers = { Authorization: `Bearer ${t.access_token}`, 'User-Agent': 'codex_cli_rs', originator: 'codex_cli_rs', Accept: 'application/json' };
    if (acct) headers['ChatGPT-Account-Id'] = acct;
    const res = await fetch('https://chatgpt.com/backend-api/wham/usage', { headers, signal: AbortSignal.timeout(6000) });
    if (res.status === 401 || res.status === 403) {
      // An old short token: Codex renews it on its next run. Not a sign-out while a refresh token exists.
      const entry = { fetchedAt: Date.now(), usage: cached?.usage || null, expired: !t.refresh_token, retryAt: Date.now() + 10 * 60_000 };
      liveUsageCache.set(id, entry);
      return entry;
    }
    if (res.status === 429) { const entry = { ...(cached || { usage: null, expired: false }), fetchedAt: Date.now(), retryAt: Date.now() + 15 * 60_000 }; liveUsageCache.set(id, entry); return entry; }
    if (!res.ok) return cached || null;
    const j = await res.json();
    const rl = j.rate_limit || {};
    const usage = { ...codexWindows(rl.primary_window, rl.secondary_window, Date.now()), live: true };
    const entry = { fetchedAt: Date.now(), usage: newer(usage, cached?.usage), expired: false, plan: j.plan_type || null };
    liveUsageCache.set(id, entry);
    return entry;
  } catch { return cached || null; }
}

function inspectGrokAuth(grokDir) {
  const authFile = path.join(grokDir, 'auth.json');
  if (!fs.existsSync(authFile)) return { signedIn: false, email: null };
  try {
    const raw = fs.readFileSync(authFile, 'utf8');
    if (raw.trim().length < 10) return { signedIn: false, email: null };
    const j = JSON.parse(raw);
    const email = j.email || j.user?.email || decodeJwtEmail(j.id_token) || null;
    return { signedIn: true, email };
  } catch {
    return { signedIn: false, email: null };
  }
}

const liveUsageCache = new Map(); // profileId -> { fetchedAt, usage, expired }
const USAGE_TTL_MS = 60_000;

async function fetchLiveClaudeUsage(id, configDir) {
  const cached = liveUsageCache.get(id);
  if (cached && (Date.now() - cached.fetchedAt < USAGE_TTL_MS || (cached.retryAt && Date.now() < cached.retryAt))) {
    return cached;
  }

  const credFile = path.join(configDir, '.credentials.json');
  if (!fs.existsSync(credFile)) return null;

  let token = null;
  let canRefresh = false;
  try {
    const j = JSON.parse(fs.readFileSync(credFile, 'utf8'));
    token = j.claudeAiOauth?.accessToken || null;
    canRefresh = Boolean(j.claudeAiOauth?.refreshToken) && !j.claudeAiOauth?.loginEnded;
  } catch {
    return null;
  }
  if (!token) return null;

  try {
    const res = await fetch('https://api.anthropic.com/api/oauth/usage', {
      headers: {
        Authorization: `Bearer ${token}`,
        'anthropic-beta': 'oauth-2025-04-20',
        'User-Agent': 'claude-code/2.1.334',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 401 || res.status === 403) {
      // The short access token runs out every few hours when an account sits unused. Claude refreshes it by itself on
      // the next chat, so that is NOT a sign-out. Only call it ended when there is no refresh token left.
      const entry = { fetchedAt: Date.now(), usage: null, expired: !canRefresh, stale: canRefresh };
      liveUsageCache.set(id, entry);
      return entry;
    }
    if (res.status === 429) {
      // Asked too often (Anthropic says when to come back, often 30-60 min). Wait that long instead of asking every
      // minute, which only keeps the block going. Replies from the agent keep the numbers fresh meanwhile.
      const wait = Math.min(60 * 60_000, Math.max(5 * 60_000, (Number(res.headers.get('retry-after')) || 600) * 1000));
      const entry = { ...(cached || { usage: null, expired: false }), fetchedAt: Date.now(), retryAt: Date.now() + wait };
      liveUsageCache.set(id, entry);
      return entry;
    }
    if (!res.ok) return cached || null;
    const data = await res.json();
    const fh = data.five_hour;
    const sd = data.seven_day;
    const usage = {
      fetched_at: Date.now(),
      live: true,
      five_hour: fh ? { percent: Number(fh.utilization ?? 0), resets_at: fh.resets_at || null } : null,
      weekly: sd ? { percent: Number(sd.utilization ?? 0), resets_at: sd.resets_at || null } : null,
    };
    const entry = { fetchedAt: Date.now(), usage: newer(usage, cached?.usage), expired: false };
    liveUsageCache.set(id, entry);
    return entry;
  } catch {
    return cached || null;
  }
}

const newer = (a, b) => (!b || (a && (a.fetched_at || 0) >= (b.fetched_at || 0)) ? a : b);
const pct = (x) => Math.round(Number(x || 0) * 1000) / 10;
// Claude Code reports exact 5-hour and weekly use with every reply (rate_limit_event). Use it straight away.
function noteRunUsage(id, info) {
  const w = info?.unifiedWindows;
  if (!id || !w) return;
  const at = (t) => (t ? new Date(Number(t) * 1000).toISOString() : null);
  const usage = {
    fetched_at: Date.now(),
    live: true,
    five_hour: w.five_hour ? { percent: pct(w.five_hour.utilization), resets_at: at(w.five_hour.resetsAt) } : null,
    weekly: w.seven_day ? { percent: pct(w.seven_day.utilization), resets_at: at(w.seven_day.resetsAt) } : null,
  };
  const cached = liveUsageCache.get(id);
  liveUsageCache.set(id, { ...(cached || {}), fetchedAt: cached?.fetchedAt || 0, usage, expired: false, stale: false });
}

export async function refreshLiveUsage(profiles) {
  const liveProfiles = profiles.filter((p) => (p.provider === 'claude' || p.provider === 'codex') && p.signedIn);
  await Promise.all(
    liveProfiles.map(async (p) => {
      if (p.provider === 'codex') {
        const live = await fetchLiveCodexUsage(p.id, p.config_dir);
        if (live?.usage) p.usage = newer(live.usage, p.usage);
        if (live?.plan && !p.plan) p.plan = live.plan;
        if (live?.expired) p.tokenExpired = true;
        return;
      }
      const live = await fetchLiveClaudeUsage(p.id, p.config_dir);
      if (!live) return;
      if (live.expired) {
        p.tokenExpired = true;
        p.usage = null; // Never show stale cached percentages when token is expired
      } else if (live.usage && !p.tokenExpired) {
        p.usage = newer(live.usage, p.usage);
      }
    })
  );
  return profiles;
}

export function clearUsageCache(id) {
  if (id) liveUsageCache.delete(id);
  else liveUsageCache.clear();
}

export function listProfiles() {
  fs.mkdirSync(profilesRoot, { recursive: true });
  const result = [];

  // Default Claude #1
  const c1Dir = path.join(home, '.claude');
  result.push({
    id: 'claude-1',
    provider: 'claude',
    label: 'Claude #1',
    is_default: true,
    config_dir: c1Dir,
    ...inspectClaudeAuth(c1Dir, true),
  });

  // Extra Claude profiles
  const entries = fs.readdirSync(profilesRoot, { withFileTypes: true }).filter((d) => d.isDirectory());
  const claudeExtras = entries
    .map((d) => d.name)
    .filter((n) => /^claude-\d+$/.test(n) && n !== 'claude-1')
    .sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]));

  for (const id of claudeExtras) {
    const dir = path.join(profilesRoot, id);
    const num = id.split('-')[1];
    result.push({
      id,
      provider: 'claude',
      label: `Claude #${num}`,
      is_default: false,
      config_dir: dir,
      ...inspectClaudeAuth(dir, false),
    });
  }

  // Default Codex #1
  const x1Dir = path.join(home, '.codex');
  result.push({
    id: 'codex-1',
    provider: 'codex',
    label: 'ChatGPT #1',
    is_default: true,
    config_dir: x1Dir,
    ...inspectCodexAuth(x1Dir),
  });

  // Extra Codex profiles
  const codexExtras = entries
    .map((d) => d.name)
    .filter((n) => /^codex-\d+$/.test(n) && n !== 'codex-1')
    .sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]));

  for (const id of codexExtras) {
    const dir = path.join(profilesRoot, id);
    const num = id.split('-')[1];
    result.push({
      id,
      provider: 'codex',
      label: `ChatGPT #${num}`,
      is_default: false,
      config_dir: dir,
      ...inspectCodexAuth(dir),
    });
  }

  // Grok Build
  const grokDir = path.join(home, '.grok');
  if (fs.existsSync(grokDir)) {
    result.push({
      id: 'grok-1',
      provider: 'grok',
      label: 'Grok',
      is_default: true,
      config_dir: grokDir,
      ...inspectGrokAuth(grokDir),
    });
  }

  // Antigravity (Gemini)
  const agMcp = path.join(home, '.gemini', 'config', 'mcp_config.json');
  let agWired = false;
  if (fs.existsSync(agMcp)) {
    try {
      const j = JSON.parse(fs.readFileSync(agMcp, 'utf8'));
      agWired = Boolean(j.mcpServers?.['kapyari-chrome-hub']);
    } catch {}
  }
  const agOpen = antigravityRunning();
  result.push({
    id: 'antigravity',
    provider: 'gemini',
    label: 'Antigravity',
    is_default: true,
    signedIn: agWired || agOpen,
    app_open: agOpen,
    email: null,
  });

  result.push(...listExtras());

  return result.map((p) => {
    const color = getAgentColor(p.id);
    return {
      ...p,
      color: color.hex,
      chrome_color: color.chrome,
      nickname: PREFS[p.id]?.name || '',
      auth_flow: getAuthState(p.id),
    };
  });
}

export function addProfile(provider) {
  if (!['claude', 'codex'].includes(provider)) {
    throw new Error('Provider must be "claude" or "codex"');
  }
  fs.mkdirSync(profilesRoot, { recursive: true });
  const existing = listProfiles()
    .filter((p) => p.provider === provider)
    .map((p) => Number(p.id.split('-')[1]) || 1);
  let nextNum = 2;
  while (existing.includes(nextNum)) nextNum++;
  const id = `${provider}-${nextNum}`;
  const dir = path.join(profilesRoot, id);
  fs.mkdirSync(dir, { recursive: true });

  if (provider === 'claude') {
    wireClaudeMcp(path.join(dir, '.claude.json'), id);
  } else {
    wireCodexMcp(path.join(dir, 'config.toml'), id);
  }
  return listProfiles().find((p) => p.id === id);
}

export function removeProfile(id) {
  if (listExtras().some((x) => x.id === id)) { removeExtra(id); return { ok: true, removed: id }; }
  const p = listProfiles().find((x) => x.id === id);
  if (!p) throw new Error(`Profile ${id} not found`);
  if (p.is_default) throw new Error('Cannot remove default profile');
  const prev = activeLogins.get(id);
  if (prev?.proc) {
    try { prev.proc.kill(); } catch {}
    activeLogins.delete(id);
  }
  fs.rmSync(p.config_dir, { recursive: true, force: true });
  return { ok: true, removed: id };
}

const activeLogins = new Map(); // profileId -> { status, url, startedAt, error, proc, needsCode }

export function getAuthState(id) {
  const a = activeLogins.get(id);
  if (!a) return null;
  return {
    status: a.status,
    url: a.url,
    error: a.error,
    startedAt: a.startedAt,
    needsCode: Boolean(a.needsCode),
  };
}

function extractOAuthUrl(text) {
  const matches = text.match(/https:\/\/[^\s"'<>]+/g);
  if (!matches) return null;
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;)]+$/, '');
    if (/^https:\/\/(localhost|127\.0\.0\.1)/i.test(cleaned)) continue;
    return cleaned;
  }
  return null;
}

export function startSilentLogin(id) {
  const p = listProfiles().find((x) => x.id === id);
  if (!p) throw new Error(`Profile ${id} not found`);
  if (p.provider === 'gemini') {
    throw new Error('Antigravity is already connected.');
  }

  const prev = activeLogins.get(id);
  if (prev?.proc) {
    try { prev.proc.kill(); } catch {}
  }

  let exe;
  let args;
  if (p.provider === 'claude') {
    exe = findClaudeExe();
    args = ['auth', 'login', '--claudeai'];
    // Clear expired credentials so claude.exe writes a fresh OAuth token
    if (liveUsageCache.get(id)?.expired || p.tokenExpired) {
      try { fs.rmSync(path.join(p.config_dir, '.credentials.json'), { force: true }); } catch {}
      clearUsageCache(id);
    }
  } else if (p.provider === 'codex') {
    exe = findCodexExe();
    args = ['login'];
  } else if (p.provider === 'grok') {
    exe = findGrokExe();
    args = ['login', '--oauth'];
  } else {
    throw new Error(`Unsupported provider: ${p.provider}`);
  }

  const env = { ...process.env, BROWSER: 'none' };
  if (!p.is_default) {
    if (p.provider === 'claude') env.CLAUDE_CONFIG_DIR = p.config_dir;
    else if (p.provider === 'codex') env.CODEX_HOME = p.config_dir;
  }

  const state = {
    status: 'waiting',
    url: null,
    error: null,
    startedAt: Date.now(),
    proc: null,
    needsCode: false,
  };
  activeLogins.set(id, state);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };

    const proc = spawn(exe, args, {
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    state.proc = proc;

    const onChunk = (chunk) => {
      const txt = chunk.toString('utf8');
      const found = extractOAuthUrl(txt);
      if (found && !state.url) {
        state.url = found;
        finish({
          ok: true,
          id,
          status: 'waiting',
          url: found,
          message: `Open sign-in page for ${p.label}`,
        });
      }
      if (/paste code/i.test(txt)) {
        state.needsCode = true;
      }
    };

    proc.stdout?.on('data', onChunk);
    proc.stderr?.on('data', onChunk);

    proc.on('error', (err) => {
      state.status = 'error';
      state.error = err.message;
      state.proc = null;
      finish({ ok: false, id, status: 'error', error: err.message });
    });

    proc.on('exit', (code) => {
      state.proc = null;
      if (code === 0) {
        state.status = 'done';
        clearUsageCache(id);
        finish({ ok: true, id, status: 'done', url: state.url });
        setTimeout(() => {
          if (activeLogins.get(id) === state) activeLogins.delete(id);
        }, 12000);
      } else {
        state.status = 'error';
        state.error = `Sign-in exited (code ${code})`;
        finish({ ok: false, id, status: 'error', error: state.error, url: state.url });
      }
    });

    const timer = setTimeout(() => {
      finish({
        ok: true,
        id,
        status: state.status,
        url: state.url,
        message: state.url ? `Open sign-in page for ${p.label}` : `Waiting for ${p.label} sign-in URL…`,
      });
    }, 6500);
  });
}

export function submitLoginCode(id, code) {
  const state = activeLogins.get(id);
  if (!state?.proc?.stdin) {
    throw new Error('No active sign-in session for this account.');
  }
  state.proc.stdin.write(String(code).trim() + '\n');
  return { ok: true, id };
}

// Models and reasoning levels each provider's CLI accepts. "" = the account's own default.
const EFFORT_NAMES = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' };
const effortList = (ids) => [{ id: '', label: 'Default' }, ...ids.map((id) => ({ id, label: EFFORT_NAMES[id] || id }))];

function codexModels() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, '.codex', 'models_cache.json'), 'utf8'));
    const list = (j.models || j.data || j).filter((m) => m.visibility === 'list');
    if (list.length) {
      return list.map((m) => ({
        id: m.slug,
        label: String(m.display_name || m.slug).replace(/^GPT-/, 'GPT ').replace(/-/g, ' '),
        note: m.description || '',
        efforts: (m.supported_reasoning_levels || []).map((x) => x.effort),
        effort: m.default_reasoning_level || '',
      }));
    }
  } catch {}
  return [{ id: 'gpt-6.2-sol', label: 'GPT 6.2 Sol', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] }];
}

export function getModels() {
  const codex = codexModels();
  return {
    claude: {
      models: [
        { id: '', label: 'Default' },
        { id: 'claude-opus-5-5', label: 'Opus 5.5', note: 'Most capable' },
        { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', note: 'Fast and strong' },
        { id: 'claude-haiku-5-5', label: 'Haiku 5.5', note: 'Fastest' },
        { id: 'claude-fable-5-2', label: 'Fable 5.2' },
      ],
      efforts: effortList(['low', 'medium', 'high', 'xhigh', 'max']),
    },
    codex: {
      models: [{ id: '', label: 'Default' }, ...codex],
      efforts: effortList(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']),
    },
    grok: {
      models: [{ id: '', label: 'Default' }, ...grokModels()],
      efforts: effortList(['low', 'medium', 'high']),
    },
    ...extraModels(),
    gemini: {
      models: [
        { id: 'pro', label: 'Gemini Pro', note: 'Best answers' },
        { id: 'flash', label: 'Gemini Flash', note: 'Faster' },
        { id: 'flash_lite', label: 'Gemini Flash Lite', note: 'Fastest' },
      ],
      efforts: [],
    },
  };
}
export const MODELS = getModels();

const askGeminiPath = path.join(root, '..', 'Gemini', 'ask-gemini.js');

// Antigravity's background service (language_server*.exe) writes ~/.gemini/antigravity/daemon/hub_<port>.json.
// Old files stay behind and their process numbers get reused, so match the number to a real language_server process.
// Checked in the background (tasklist takes about a second), so the hub never stalls waiting for it.
let agCache = { at: 0, val: false, running: false };
function refreshAntigravity() {
  if (agCache.running) return;
  agCache.running = true;
  exec('tasklist /FO CSV /NH', { encoding: 'utf8', timeout: 8000, windowsHide: true }, (err, out) => {
    let val = false;
    try {
      const pids = new Set();
      for (const line of String(out || '').split(/\r?\n/)) {
        const m = line.match(/^"([^"]+)","(\d+)"/);
        if (m && /language_server/i.test(m[1])) pids.add(Number(m[2]));
      }
      if (pids.size) {
        const dir = path.join(home, '.gemini', 'antigravity', 'daemon');
        val = fs.readdirSync(dir).filter((f) => /^hub_\d+\.json$/.test(f)).some((f) => {
          try { return pids.has(Number(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).pid)); } catch { return false; }
        });
      }
    } catch {}
    agCache = { at: Date.now(), val, running: false };
  });
}
refreshAntigravity();
export function antigravityRunning() {
  if (Date.now() - agCache.at > 8000) refreshAntigravity();
  return agCache.val;
}

export function canChat(p) {
  if (p?.extra) return p.kind === 'web' || Boolean(p.signedIn);
  if (!p) return false;
  if (p.provider === 'gemini') return fs.existsSync(askGeminiPath) && Boolean(p.app_open);
  return Boolean(p.signedIn && !p.tokenExpired);
}

// timeoutMs is an IDLE limit: the run is only stopped when it has printed nothing for that long.
// Long jobs that keep working (steps, tool calls) never get cut off. hardMs is a far-off safety cap.
function runProc(exe, args, { cwd, env, stdin = null, timeoutMs = 300_000, hardMs = 6 * 3600_000, onLine = null, onProc = null }) {
  return new Promise((resolve, reject) => {
    const proc = spawn(exe, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    if (onProc) onProc(proc);
    let out = '';
    let err = '';
    let buf = '';
    proc.stdout.on('data', (d) => {
      const chunk = d.toString('utf8');
      out += chunk;
      if (!onLine) return;
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) { try { onLine(line); } catch {} }
      }
    });
    proc.stderr.on('data', (d) => { err += d.toString('utf8'); poke(); });
    proc.stdout.on('data', () => poke());
    proc.on('error', reject);
    let timer = null;
    const stopFor = (why) => { try { proc.kill(); } catch {} reject(new Error(why)); };
    proc.__poke = () => poke();
    function poke() {
      clearTimeout(timer);
      timer = setTimeout(() => stopFor(`Stopped: nothing happened for ${Math.round(timeoutMs / 60000)} minutes.`), timeoutMs);
    }
    poke();
    const hard = setTimeout(() => stopFor(`Stopped after ${Math.round(hardMs / 3600_000)} hours.`), hardMs);
    proc.on('exit', (code) => {
      clearTimeout(timer); clearTimeout(hard);
      resolve({ code, out, err });
    });
    if (stdin != null) proc.stdin.end(stdin);
    else proc.stdin.end();
  });
}

// Run an agent's own command-line tool (e.g. "mcp add") with that account's settings folder.
export async function runAgentCli(id, args, timeoutMs = 60_000) {
  const p = listProfiles().find((x) => x.id === id);
  if (!p) throw new Error('Unknown agent');
  const env = { ...process.env, BROWSER: 'none' };
  if (!p.is_default) {
    if (p.provider === 'claude') env.CLAUDE_CONFIG_DIR = p.config_dir;
    else if (p.provider === 'codex') env.CODEX_HOME = p.config_dir;
  }
  const exe = p.provider === 'claude' ? findClaudeExe() : p.provider === 'codex' ? findCodexExe() : p.provider === 'grok' ? findGrokExe() : null;
  if (!exe) throw new Error('This agent can\'t use plugins.');
  return runProc(exe, args, { cwd: os.homedir(), env, timeoutMs });
}

// Turn a tool call into a short plain-English step for the live "working" view.
const baseName = (f) => String(f || '').split(/[\\/]/).filter(Boolean).pop() || '';
function stepFromTool(name, input = {}) {
  const n = String(name || '');
  const file = baseName(input.file_path || input.path || input.notebook_path);
  if (/^(Read|NotebookRead)$/.test(n)) return file ? `Reading ${file}` : 'Reading a file';
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(n)) {
    const lines = (s) => (s ? String(s).split('\n').length : 0);
    let add = 0, del = 0;
    if (n === 'Write') add = lines(input.content);
    else if (n === 'MultiEdit') for (const e of input.edits || []) { add += lines(e.new_string); del += lines(e.old_string); }
    else { add = lines(input.new_string || input.new_source); del = lines(input.old_string); }
    return { text: file ? `${n === 'Write' ? 'Writing' : 'Editing'} ${file}` : 'Editing a file', file: input.file_path || input.path || input.notebook_path || '', add, del };
  }
  if (/^(Bash|PowerShell)$/.test(n)) return `Running ${String(input.description || input.command || 'a command').replace(/\s+/g, ' ').slice(0, 70)}`;
  if (/^(Grep|Glob)$/.test(n)) return `Searching for ${String(input.pattern || '').slice(0, 50)}`;
  if (/^Web(Fetch|Search)$/.test(n)) return `Looking up ${String(input.query || input.url || '').slice(0, 60)}`;
  if (/^(Task|Agent)$/.test(n)) return 'Starting a helper';
  if (/^TodoWrite$/.test(n)) return 'Planning the steps';
  if (/__(set_checklist|approval_prompt)$/.test(n)) return '';
  if (/__ask_user$/.test(n)) return 'Asking you a question';
  if (/__request_access$/.test(n)) return 'Asking you for access';
  if (/__show_user_page$/.test(n)) return 'Showing you a page';
  const m = n.match(/^mcp__kapyari-chrome-hub__(\w+)/);
  if (m) return `Chrome: ${m[1].replace(/^browser_|^tab_|^team_/, '').replace(/_/g, ' ')}`;
  if (n.startsWith('mcp__')) return `Using ${n.split('__').slice(1).join(' ').replace(/_/g, ' ')}`;
  return `Using ${n}`;
}

const firstLine = (s) => String(s || '').trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' ').slice(0, 400);

// Send one message to an account's CLI. Returns { reply, sessionId }.
function codexContext(home, thread) {
  if (!thread) return null;
  try {
    const root = path.join(home, 'sessions');
    const days = [];
    for (const y of fs.readdirSync(root).sort().slice(-2)) for (const m of fs.readdirSync(path.join(root, y)).sort().slice(-2)) for (const d of fs.readdirSync(path.join(root, y, m)).sort().slice(-4)) days.push(path.join(root, y, m, d));
    for (const dir of days.reverse()) {
      const file = fs.readdirSync(dir).find((n) => n.endsWith(thread + '.jsonl'));
      if (!file) continue;
      const lines = fs.readFileSync(path.join(dir, file), 'utf8').split(String.fromCharCode(10)).reverse();
      for (const line of lines) {
        if (!line.includes('"token_count"')) continue;
        const info = JSON.parse(line).payload?.info;
        const lt = info?.last_token_usage;
        if (lt) return { used: (lt.input_tokens || 0) + (lt.output_tokens || 0), max: info.model_context_window || 0, parts: { cached: lt.cached_input_tokens || 0, fresh: Math.max(0, (lt.input_tokens || 0) - (lt.cached_input_tokens || 0)), output: lt.output_tokens || 0 } };
      }
      return null;
    }
  } catch {}
  return null;
}

function codexImages(home, thread, since) {
  if (!thread) return [];
  try {
    const dir = path.join(home, 'generated_images', String(thread));
    return fs.readdirSync(dir).map((n) => path.join(dir, n))
      .filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f) && fs.statSync(f).mtimeMs >= since - 2000);
  } catch { return []; }
}

export async function runAgentChat(id, prompt, opts = {}) {
  if (typeof opts === 'string' || opts === null) opts = { sessionId: opts };
  const { sessionId = null, model = '', effort = '', work = false, cwd: reqCwd = '', onStep = null, onProc = null, onSession = null, onText = null, onThought = null, onPlan = null, hubSession = '', talkOnly = false, dirs = null, images: attach = [] } = opts;
  const plan = (items) => { if (onPlan && Array.isArray(items)) { try { onPlan(items.slice(0, 40).map((t) => ({ text: String(t.text || '').slice(0, 200), status: t.status === 'completed' || t.status === 'done' ? 'done' : t.status === 'in_progress' ? 'doing' : 'todo' })).filter((t) => t.text)); } catch {} } };
  // Tell the caller the CLI session id as soon as it's known, so a stopped or crashed run can still be resumed.
  let toldSid = sessionId;
  const tellSid = (s) => { if (s && s !== toldSid && onSession) { toldSid = s; try { onSession(String(s)); } catch {} } };
  const step = (t) => { if (onStep && t) { try { onStep(typeof t === 'object' ? { ...t, text: String(t.text).slice(0, 120) } : String(t).slice(0, 120)); } catch {} } };
  // Work mode: the agent may edit files and run commands, with each CLI's own automatic safety review
  // (Claude/Grok "auto" permission mode, Codex --approve-for-me sandbox). Off = chat only.
  const timeoutMs = work ? 30 * 60_000 : 15 * 60_000;
  const extraDirs = (Array.isArray(dirs) ? dirs : []).filter((d) => d && fs.existsSync(d));
  const p = listProfiles().find((x) => x.id === id);
  if (!p) throw new Error(`Account ${id} not found`);
  if (p.extra) {
    if (p.kind === 'web') throw new Error('Website agents run through Chrome.');
    const ex = await runExtra(p, String(prompt), { model, work, dirs, onStep: step, onProc, timeoutMs: work ? 30 * 60_000 : 15 * 60_000, cwd: reqCwd && fs.existsSync(String(reqCwd)) ? String(reqCwd) : home }, runProc);
    return ex;
  }
  if (p.provider !== 'gemini' && !p.signedIn) throw new Error(`${p.label} is not signed in. Sign in first.`);
  if (p.provider === 'claude' && p.tokenExpired) throw new Error(`${p.label}'s login has ended. Press Sign in on the Agents page.`);
  if (p.provider === 'gemini' && !p.app_open) throw new Error('Antigravity is closed. Open the Antigravity app, then send again.');
  const okEffort = /^(low|medium|high|xhigh|max|ultra)$/.test(String(effort)) ? String(effort) : '';

  const customCwd = reqCwd && fs.existsSync(String(reqCwd)) ? String(reqCwd) : '';
  const cwd = customCwd || home;
  if (customCwd && !extraDirs.includes(customCwd)) extraDirs.push(customCwd);
  const env = { ...process.env, BROWSER: 'none', AGENTDOCK_SESSION: String(hubSession || '') };
  if (!p.is_default) {
    if (p.provider === 'claude') env.CLAUDE_CONFIG_DIR = p.config_dir;
    else if (p.provider === 'codex') env.CODEX_HOME = p.config_dir;
  }
  const pics = (attach || []).filter((f) => f && fs.existsSync(f));
  const picNote = pics.length ? '\n\n[The user attached ' + (pics.length === 1 ? 'a picture' : pics.length + ' pictures') + '. Look at ' + (pics.length === 1 ? 'it' : 'them') + ': ' + pics.join(' ; ') + ']' : '';
  const text = String(prompt) + (p.provider === 'codex' ? '' : picNote);

  if (p.provider === 'claude') {
    const args = ['-p', '--output-format', 'stream-json', '--verbose'];
    if (onText) args.push('--include-partial-messages');
    let live = '', thought = '';
    const think = (t) => { if (!onThought || !t) return; thought = (thought + t).slice(-1500); try { onThought(thought); } catch {} };
    if (model) args.push('--model', model);
    if (okEffort && okEffort !== 'ultra') args.push('--effort', okEffort);
    if (sessionId) args.push('--resume', String(sessionId));
    if (work) { args.push('--permission-mode', 'auto'); for (const d of extraDirs) args.push('--add-dir', d); }
    // Restricted / Claude Chat: no file changes, but it can still read, search the web and use the browser.
    // Without this, a headless run has nobody to approve tools and every browser call is refused.
    else { args.push('--allowedTools', 'Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite', 'mcp__kapyari-chrome-hub'); if (!talkOnly) for (const d of extraDirs) args.push('--add-dir', d); }
    // Anything not allowed above shows the user an Allow / Deny card in the chat instead of failing quietly.
    if (!talkOnly) args.push('--permission-prompt-tool', 'mcp__kapyari-chrome-hub__approval_prompt');
    // Never a separate automated Chrome: browser work goes through the hub (real Chrome via the extension, or AgentDock's own browser).
    args.push('--disallowedTools', 'mcp__chrome-devtools', 'mcp__chrome_devtools', 'mcp__playwright', 'mcp__puppeteer', 'mcp__browsermcp');
    for (const d of new Set(pics.map((f) => path.dirname(f)))) args.push('--add-dir', d);
    let j = null;
    let sid = sessionId;
    let ctxUsed = 0, ctxParts = null;
    const onLine = (line) => {
      if (line[0] !== '{') return;
      const ev = JSON.parse(line);
      if (ev.session_id) { sid = ev.session_id; tellSid(sid); }
      const u = ev.type === 'assistant' && ev.message?.usage;
      if (u) {
        ctxUsed = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0);
        ctxParts = { cached: u.cache_read_input_tokens || 0, fresh: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: u.output_tokens || 0 };
      }
      if (ev.type === 'result') j = ev;
      if (ev.type === 'rate_limit_event') noteRunUsage(p.id, ev.rate_limit_info);
      if (ev.type === 'stream_event' && onText) {
        const se = ev.event || {};
        if (se.type === 'message_start') { live = ''; thought = ''; }
        if (se.type === 'content_block_delta' && se.delta?.type === 'thinking_delta') think(se.delta.thinking || '');
        if (se.type === 'content_block_delta' && se.delta?.type === 'text_delta') { live += se.delta.text || ''; try { onText(live); } catch {} }
      }
      if (ev.type === 'assistant') for (const c of ev.message?.content || []) if (c.type === 'thinking' && c.thinking && !thought) think(c.thinking); else if (c.type === 'tool_use') { if (c.name === 'TodoWrite') plan((c.input?.todos || []).map((t) => ({ text: t.status === 'in_progress' ? t.activeForm || t.content : t.content, status: t.status }))); else step(stepFromTool(c.name, c.input)); }
    };
    const r = await runProc(findClaudeExe(), args, { cwd, env, stdin: text, timeoutMs, onLine, onProc });
    clearUsageCache(id);
    if (!j) {
      // Older CLI or a crash: fall back to the last JSON line.
      for (const line of r.out.trim().split(/\r?\n/).reverse()) { try { const ev = JSON.parse(line); if (ev.type === 'result' || ev.result != null) { j = ev; break; } } catch {} }
    }
    if (!j) throw new Error(firstLine(r.err || r.out) || `Claude stopped (${r.code})`);
    if (j.is_error) throw new Error(String(j.result || 'Claude returned an error').slice(0, 400));
    const ctxMax = Object.values(j.modelUsage || {}).map((m) => m.contextWindow || 0).sort((a, b) => b - a)[0] || 200000;
    return { reply: String(j.result || '').trim() || '(No text reply)', sessionId: j.session_id || sid, context: ctxUsed ? { used: ctxUsed, max: ctxMax, parts: ctxParts } : null };
  }

  if (p.provider === 'codex') {
    const lastFile = path.join(os.tmpdir(), `kch-codex-${process.pid}-${Date.now()}.txt`);
    const common = ['--skip-git-repo-check', '--json', '-o', lastFile];
    if (model) common.push('-m', model);
    if (okEffort) common.push('-c', `model_reasoning_effort="${okEffort}"`);
    // Cards (ask_user / request_access) wait for the user, so the hub tools may take a while.
    try {
      const cfgHome = env.CODEX_HOME || p.config_dir || path.join(os.homedir(), '.codex');
      const toml = fs.readFileSync(path.join(cfgHome, 'config.toml'), 'utf8');
      if (toml.includes('[mcp_servers.kapyari_chrome_hub]')) common.push('-c', 'mcp_servers.kapyari_chrome_hub.tool_timeout_sec=3600', '-c', 'mcp_servers.kapyari_chrome_hub.env_vars=["AGENTDOCK_SESSION"]');
      // Browser add-ons that open their own test Chrome window: off inside AgentDock (the hub drives the real Chrome or the built-in browser).
      for (const m of toml.matchAll(/^\[mcp_servers\.([\w-]*(?:chrome[_-]?devtools|playwright|puppeteer|browser[_-]?use|browsermcp|node_repl)[\w-]*)\]/gim)) common.push('-c', `mcp_servers.${m[1]}.enabled=false`);
      // Codex app browser plugins (they open a separate automated Chrome): off here too.
      for (const pl of ['browser@openai-bundled', 'unified-computer-use@openai-bundled']) if (toml.includes(`[plugins."${pl}"]`)) common.push('-c', `plugins."${pl}".enabled=false`);
    } catch {}
    // "exec resume" doesn't take --approve-for-me / --add-dir itself, so they go on "exec" before it.
    const workFlags = [];
    if (work) { workFlags.push('--approve-for-me'); for (const d of extraDirs) workFlags.push('--add-dir', d); }
    for (const f of pics) common.push(`--image=${f}`);
    const args = sessionId ? ['exec', ...workFlags, 'resume', ...common, String(sessionId), '-'] : ['exec', ...workFlags, ...common, '-'];
    const onLine = (line) => {
      if (line[0] !== '{') return;
      const ev = JSON.parse(line);
      if (ev.thread_id) tellSid(ev.thread_id);
      const it = ev.item || {};
      if (ev.type === 'item.started' && it.type === 'command_execution') step(`Running ${String(it.command || '').replace(/^.*?-Command\s+/i, '').replace(/\s+/g, ' ').slice(0, 70)}`);
      if (ev.type === 'item.completed' && it.type === 'file_change') {
        for (const ch of it.changes || []) {
          const d = String(ch.unified_diff || ch.diff || ch.patch || '').split('\n');
          const add = d.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
          const del = d.filter((l) => l.startsWith('-') && !l.startsWith('---')).length;
          step({ text: `${ch.kind === 'add' ? 'Writing' : ch.kind === 'delete' ? 'Deleting' : 'Editing'} ${baseName(ch.path)}`, file: ch.path, add, del });
        }
      }
      if (ev.type === 'item.started' && it.type === 'mcp_tool_call') step(stepFromTool(`mcp__${it.server}__${it.tool}`));
      if (it.type === 'todo_list' && Array.isArray(it.items)) { const firstOpen = it.items.findIndex((t) => !t.completed); plan(it.items.map((t, i) => ({ text: t.text, status: t.completed ? 'done' : i === firstOpen ? 'in_progress' : 'todo' }))); }
      if (it.type === 'reasoning' && (it.text || it.summary) && onThought) { try { onThought(String(it.text || (Array.isArray(it.summary) ? it.summary.map((s) => s.text || s).join(' ') : it.summary)).slice(-1500)); } catch {} }
      if (ev.type === 'item.started' && it.type === 'web_search') step(`Looking up ${String(it.query || '').slice(0, 60)}`);
    };
    const started = Date.now();
    const r = await runProc(findCodexExe(), args, { cwd, env, stdin: text, timeoutMs, onLine, onProc });
    let thread = sessionId;
    let reply = '';
    for (const line of r.out.split(/\r?\n/)) {
      try {
        const ev = JSON.parse(line);
        if (ev.thread_id) thread = ev.thread_id;
        if (ev.type === 'item.completed' && ev.item?.type === 'agent_message') reply = ev.item.text || reply;
        if (ev.type === 'error' || ev.type === 'turn.failed') throw new Error(ev.message || ev.error?.message || 'Codex error');
      } catch (e) {
        if (e.message && !(e instanceof SyntaxError)) throw e;
      }
    }
    try { reply = fs.readFileSync(lastFile, 'utf8').trim() || reply; fs.rmSync(lastFile, { force: true }); } catch {}
    if (!reply && r.code !== 0) throw new Error(firstLine(r.err) || `Codex stopped (${r.code})`);
    const home = env.CODEX_HOME || p.config_dir || path.join(os.homedir(), '.codex');
    return { reply: reply || '(No text reply)', sessionId: thread, context: codexContext(home, thread), images: codexImages(home, thread, started) };
  }

  if (p.provider === 'grok') {
    const args = ['-p', text.slice(0, 24000), '--output-format', 'json'];
    if (model) args.push('-m', model);
    if (okEffort && /^(low|medium|high)$/.test(okEffort)) args.push('--reasoning-effort', okEffort);
    if (sessionId) args.push('-r', String(sessionId));
    if (work) args.push('--permission-mode', 'auto');
    const r = await runProc(findGrokExe(), args, { cwd, env, timeoutMs, onProc });
    let j;
    const lines = r.out.trim().split(String.fromCharCode(10)).map((l) => l.trim()).reverse();
    for (const line of [r.out.trim(), ...lines]) {
      if (!line.trim().startsWith('{')) continue;
      try { j = JSON.parse(line); break; } catch {}
    }
    if (!j) throw new Error(firstLine(r.err || r.out) || `Grok stopped (${r.code})`);
    if (j.is_error || j.type === 'error') throw new Error(String(j.result || j.message || 'Grok error').slice(0, 400));
    const gu = j.usage || {};
    const gUsed = (gu.input_tokens || gu.prompt_tokens || 0) + (gu.cache_read_input_tokens || 0) + (gu.output_tokens || gu.completion_tokens || 0);
    return { reply: String(j.result || j.text || '').trim() || '(No text reply)', sessionId: j.session_id || j.sessionId || sessionId, context: gUsed ? { used: gUsed, max: j.context_window || 256000 } : null };
  }

  if (p.provider === 'gemini') {
    // Antigravity has no resumable sessions from the command line, so the caller sends the history.
    const args = [askGeminiPath, `--model=${model || 'pro'}`, text.slice(0, 24000)];
    const r = await runProc(nodeExe, args, { cwd, env, onProc });
    const reply = r.out.trim();
    if (!reply) throw new Error(firstLine(r.err) || 'Antigravity gave no reply. Is the Antigravity app open?');
    return { reply, sessionId: null };
  }

  throw new Error(`Chat is not supported for ${p.label}`);
}

export async function launchProfile(id, mode = 'launch') {
  if (mode === 'login') return await startSilentLogin(id);
  const p = listProfiles().find((x) => x.id === id);
  if (!p) throw new Error(`Profile ${id} not found`);
  if (p.provider === 'gemini') {
    throw new Error('Antigravity is already connected.');
  }

  const workDir = home;
  const exe =
    p.provider === 'claude' ? findClaudeExe() : p.provider === 'codex' ? findCodexExe() : findGrokExe();
  const envSet = p.is_default
    ? ''
    : p.provider === 'claude'
    ? `set "CLAUDE_CONFIG_DIR=${p.config_dir}" && `
    : `set "CODEX_HOME=${p.config_dir}" && `;
  const title = `${p.label}`;
  const child = spawn(
    'cmd.exe',
    ['/c', 'start', title, 'cmd.exe', '/k', `${envSet}cd /d "${workDir}" && "${exe}"`],
    { detached: true, stdio: 'ignore' }
  );
  child.unref();
  return { ok: true, id, mode, message: `Opened ${p.label}.` };
}
