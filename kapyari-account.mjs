// Kapyari account for AgentDock: sign in once (Google, Apple, Discord, Steam, X or email) and Pro + settings
// follow you to every PC and the phone app.
//
// How it works (no passwords or provider keys ever pass through AgentDock):
//  1. AgentDock makes a random secret (verifier) and opens kapyarilabs.com/api/app-auth/start.php in your
//     normal browser with only its SHA-256 (challenge). The website runs its own social sign-in there.
//  2. AgentDock asks the website every few seconds "is the sign-in for my secret done?" (app-auth-claim).
//     Only the holder of the secret can claim it, and the claim works once.
//  3. The website answers with a session for AgentDock. It is saved on this PC only, in
//     %LOCALAPPDATA%\AgentDock\kapyari-account.json (readable by your Windows user only), never in the app folder.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const BASE = process.env.AGENTDOCK_ACCOUNT_SITE || 'https://kapyarilabs.com';
const APP = 'agentdock';
const PROVIDERS = ['google', 'apple', 'discord', 'steam', 'x', 'email'];
const dir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.config'), 'AgentDock');
const file = path.join(dir, 'kapyari-account.json');
const UA = 'AgentDock/1.3 (Windows)';

let acct = load();
let pending = null; // { verifier, provider, until, timer }
let lastErr = '';
let live = { list: ['google', 'steam', 'x'], at: 0 }; // social options switched on at the website (email always works)
async function liveProviders() {
  if (Date.now() - live.at < 3600_000) return;
  live.at = Date.now();
  try { const r = await fetch(`${BASE}/api/nexus-lab/social.php?action=providers`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }); const j = await r.json(); if (Array.isArray(j.providers)) live.list = j.providers; } catch {}
}
liveProviders();

function load() { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function save() {
  try {
    if (!acct) { fs.rmSync(file, { force: true }); return; }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(acct, null, 2), { mode: 0o600 });
  } catch {}
}

async function call(action, { method = 'GET', body = null, query = '' } = {}) {
  const headers = { 'X-Requested-With': 'NexusHub', 'User-Agent': UA, Accept: 'application/json' };
  if (acct?.cookie) headers.Cookie = acct.cookie;
  if (method === 'POST') { headers['Content-Type'] = 'application/json'; if (acct?.csrf) headers['X-CSRF-Token'] = acct.csrf; }
  const r = await fetch(`${BASE}/api/mb/?action=${action}${query}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  // Keep any fresh session cookie the website hands back.
  const set = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
  if (set.length) {
    const jar = new Map((acct?.cookie || '').split(/;\s*/).filter(Boolean).map((c) => [c.split('=')[0], c]));
    for (const c of set) { const kv = c.split(';')[0]; const [k, v] = [kv.split('=')[0], kv.slice(kv.indexOf('=') + 1)]; if (!v || /deleted|^""$/.test(v)) jar.delete(k); else jar.set(k, kv); }
    if (acct) acct.cookie = [...jar.values()].join('; ');
    else acct = { cookie: [...jar.values()].join('; ') };
  }
  let j = {};
  try { j = await r.json(); } catch {}
  return { status: r.status, ...j };
}

// The signed-in Kapyari user's id, or null when signed out (AgentDock is locked then).
export const accountUserId = () => (acct?.user?.id != null ? String(acct.user.id) : null);

export function accountView() {
  liveProviders();
  return {
    signedIn: Boolean(acct?.user),
    user: acct?.user ? { name: acct.user.name, avatar: acct.user.avatar ? (/^https?:/i.test(acct.user.avatar) ? acct.user.avatar : BASE + (acct.user.avatar.startsWith('/') ? '' : '/') + acct.user.avatar) : '' } : null,
    pro: Boolean(acct?.pro),
    tier: acct?.tier || '',
    synced: acct?.synced || null,
    pending: pending ? { provider: pending.provider } : null,
    error: lastErr,
    providers: PROVIDERS.map((id) => ({ id, on: id === 'email' || live.list.includes(id) })),
    manage: `${BASE}/account/`,
    getPro: `${BASE}/apps/agentdock/`,
  };
}

export async function startSignIn(provider) {
  if (!PROVIDERS.includes(provider)) throw new Error('Unknown sign-in option.');
  cancelSignIn();
  lastErr = '';
  const verifier = crypto.randomBytes(48).toString('hex');
  const challenge = crypto.createHash('sha256').update(verifier).digest('hex');
  pending = { verifier, provider, until: Date.now() + 10 * 60_000, timer: null };
  const poll = async () => {
    const p = pending;
    if (!p || p.verifier !== verifier) return;
    if (Date.now() > p.until) { pending = null; lastErr = 'Sign-in took too long. Try again.'; return; }
    try {
      const prev = acct;
      acct = null; // the claim answer sets a brand-new session cookie
      const r = await call('app-auth-claim', { method: 'POST', body: { verifier } });
      if (r.ok && r.user) {
        acct = { ...(acct || {}), csrf: r.csrf || '', user: { id: r.user.id, name: r.user.name || r.user.username || 'Kapyari user', avatar: r.user.avatar_url || r.user.avatar || '' } };
        pending = null; save(); await refresh(); return;
      }
      acct = prev;
      if (r.status !== 404) { lastErr = r.error || r.message || ''; }
    } catch { /* offline for a moment: keep trying */ }
    if (pending && pending.verifier === verifier) pending.timer = setTimeout(poll, 2500);
  };
  pending.timer = setTimeout(poll, 3000);
  const q = new URLSearchParams({ provider, app: APP, challenge, agree: '1' });
  return { url: `${BASE}/api/app-auth/start.php?${q}` };
}

export function cancelSignIn() { if (pending?.timer) clearTimeout(pending.timer); pending = null; }

// Name, Pro (AgentDock Pro, or a Plus/VIP membership) and the CSRF token, fresh from the website.
export async function refresh() {
  if (!acct?.cookie) return accountView();
  try {
    const me = await call('me');
    // Only a clear "not signed in" from the website signs you out here; an error page or outage keeps you in.
    if (!me.user) { if (me.status === 401 || me.status === 403 || (me.status === 200 && me.ok === false)) { acct = null; save(); lastErr = 'Signed out on the website. Sign in again.'; } return accountView(); }
    acct.csrf = me.csrf || acct.csrf;
    acct.user = { id: me.user.id, name: me.user.name || me.user.username || acct.user?.name, avatar: me.user.avatar_url || me.user.avatar || acct.user?.avatar || '' };
    const ent = await call('app-entitlements', { query: '&app=' + APP }).catch(() => ({}));
    const mem = await call('membership-status').catch(() => ({}));
    acct.tier = mem.tier || '';
    acct.pro = (ent.entitlements || []).includes('premium') || ['plus', 'vip'].includes(acct.tier);
    acct.checked = new Date().toISOString();
    save();
  } catch {}
  return accountView();
}

export async function signOut() {
  cancelSignIn();
  if (acct?.cookie) { try { await call('logout', { method: 'POST', body: {} }); } catch {} }
  acct = null; lastErr = ''; save();
  return accountView();
}

// Settings sync (Pro): one small JSON blob per account, kept by the website for AgentDock.
export async function pullSettings() {
  if (!acct?.pro) return null;
  const r = await call('app-data', { query: `&app=${APP}&key=settings` });
  return r.ok && r.data ? { data: r.data, updated: r.updated_at } : null;
}
export async function pushSettings(data) {
  if (!acct?.pro) throw new Error('Settings sync is part of AgentDock Pro.');
  const r = await call('app-data', { method: 'POST', body: { app: APP, key: 'settings', data } });
  if (!r.ok) throw new Error(r.error || 'Could not sync right now.');
  acct.synced = new Date().toISOString(); save();
  return accountView();
}

// Check Pro again now and then while signed in.
setInterval(() => { if (acct?.cookie) refresh(); }, 30 * 60_000).unref?.();
if (acct?.cookie) setTimeout(refresh, 4000).unref?.();
