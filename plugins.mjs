// AgentDock plugins: MCP servers added to every agent's own app (Claude, Codex, Grok) in one click.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listProfiles, runAgentCli } from './profiles.mjs';

// Agents start these themselves; on Windows npx must go through cmd.
const NPX_ = process.platform === 'win32' ? ['cmd', '/c', 'npx'] : ['npx'];

// kind: builtin (always on), stdio (runs on this PC), http (online service), soon (not ready yet)
// auth: none | signin (the service asks you to sign in the first time an agent uses it)
// site: used for the real logo (favicon); icon: Simple Icons name when it has a better one.
const UVX_ = ['uvx'];
const NODE_ = [process.execPath];
const STORES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kapyari-stores.mjs');
export const CATALOG = [
  { id: 'kapyari-chrome-hub', name: 'AgentDock Chrome', by: 'Kapyari Labs', cat: 'Built in', kind: 'builtin', site: 'kapyarilabs.com', own: true,
    desc: 'Agents use your real Chrome: open tabs, click, type, read pages and take screenshots, with coloured tab outlines.' },

  // Your PC
  { id: 'desktop-commander', name: 'Desktop Commander', by: 'Desktop Commander', cat: 'Your PC', kind: 'stdio', cmd: [...NPX_, '-y', '@wonderwhy-er/desktop-commander@latest'], site: 'desktopcommander.app', pick: true,
    desc: 'Run terminal commands, start and stop programs, search and edit files anywhere on this PC. Works in chat-only mode too.' },
  { id: 'windows-control', name: 'Windows control', by: 'CursorTouch', cat: 'Your PC', kind: 'stdio', cmd: [...UVX_, 'windows-mcp'], site: 'microsoft.com', pick: true,
    desc: 'Lets agents use Windows apps like a person: open apps, click, type, scroll, read what\'s on screen and use the clipboard.' },
  { id: 'filesystem', name: 'Files', by: 'Model Context Protocol', cat: 'Your PC', kind: 'stdio', cmd: [...NPX_, '-y', '@modelcontextprotocol/server-filesystem', os.homedir()], site: 'modelcontextprotocol.io',
    desc: 'Read, search and edit files in your home folder.' },
  { id: 'excel', name: 'Excel files', by: 'negokaz', cat: 'Your PC', kind: 'stdio', cmd: [...NPX_, '-y', '@negokaz/excel-mcp-server'], site: 'microsoft.com', icon: '',
    desc: 'Read and write .xlsx spreadsheets: sheets, cells, formulas and formatting.' },
  { id: 'git', name: 'Git', by: 'Model Context Protocol', cat: 'Your PC', kind: 'stdio', cmd: [...UVX_, 'mcp-server-git'], site: 'git-scm.com', icon: 'git',
    desc: 'See changes, history and branches in your local repos, and make commits.' },
  { id: 'time', name: 'Time and time zones', by: 'Model Context Protocol', cat: 'Your PC', kind: 'stdio', cmd: [...UVX_, 'mcp-server-time'], site: 'modelcontextprotocol.io',
    desc: 'The real date and time anywhere, and time-zone maths.' },
  { id: 'memory', name: 'Shared memory', by: 'Model Context Protocol', cat: 'Your PC', kind: 'stdio', cmd: [...NPX_, '-y', '@modelcontextprotocol/server-memory'], site: 'modelcontextprotocol.io',
    desc: 'A notebook of facts every agent can read and add to.' },
  { id: 'sequential-thinking', name: 'Step-by-step thinking', by: 'Model Context Protocol', cat: 'Your PC', kind: 'stdio', cmd: [...NPX_, '-y', '@modelcontextprotocol/server-sequential-thinking'], site: 'modelcontextprotocol.io',
    desc: 'Helps agents break big problems into steps and check their plan.' },

  // Web
  { id: 'playwright', name: 'Playwright', by: 'Microsoft', cat: 'Web', kind: 'stdio', cmd: [...NPX_, '-y', '@playwright/mcp@latest'], site: 'playwright.dev', pick: true,
    desc: 'A separate test browser agents can drive. Good for testing your websites.' },
  { id: 'chrome-devtools', name: 'Chrome DevTools', by: 'Google', cat: 'Web', kind: 'stdio', cmd: [...NPX_, '-y', 'chrome-devtools-mcp@latest'], site: 'developer.chrome.com', icon: 'googlechrome',
    desc: 'Speed checks, network and console logs and performance traces.' },
  { id: 'fetch', name: 'Fetch web pages', by: 'Model Context Protocol', cat: 'Web', kind: 'stdio', cmd: [...UVX_, 'mcp-server-fetch'], site: 'modelcontextprotocol.io',
    desc: 'Read any web page as clean text, without opening a browser.' },
  { id: 'duckduckgo', name: 'DuckDuckGo search', by: 'DuckDuckGo', cat: 'Web', kind: 'stdio', cmd: [...UVX_, 'duckduckgo-mcp-server'], site: 'duckduckgo.com', icon: 'duckduckgo', pick: true,
    desc: 'Free web search for every agent. No account or key needed.' },

  // Code
  { id: 'github', name: 'GitHub', by: 'GitHub', cat: 'Code', kind: 'http', url: 'https://api.githubcopilot.com/mcp/', auth: 'signin', site: 'github.com', icon: 'github', pick: true,
    desc: 'Repos, issues and pull requests on GitHub.' },
  { id: 'context7', name: 'Context7', by: 'Upstash', cat: 'Code', kind: 'stdio', cmd: [...NPX_, '-y', '@upstash/context7-mcp'], site: 'context7.com', pick: true,
    desc: 'Up-to-date docs and examples for thousands of libraries.' },
  { id: 'sentry', name: 'Sentry', by: 'Sentry', cat: 'Code', kind: 'http', url: 'https://mcp.sentry.dev/mcp', auth: 'signin', site: 'sentry.io', icon: 'sentry',
    desc: 'App crashes and errors with their stack traces.' },
  { id: 'vercel', name: 'Vercel', by: 'Vercel', cat: 'Code', kind: 'http', url: 'https://mcp.vercel.com', auth: 'signin', site: 'vercel.com', icon: 'vercel',
    desc: 'Deployments, build logs and projects on Vercel.' },
  { id: 'netlify', name: 'Netlify', by: 'Netlify', cat: 'Code', kind: 'stdio', cmd: [...NPX_, '-y', '@netlify/mcp'], site: 'netlify.com', icon: 'netlify',
    desc: 'Create, deploy and manage Netlify sites.' },
  { id: 'firebase', name: 'Firebase', by: 'Google', cat: 'Code', kind: 'stdio', cmd: [...NPX_, '-y', 'firebase-tools@latest', 'mcp'], site: 'firebase.google.com', icon: 'firebase',
    desc: 'Firestore, auth users, hosting and Crashlytics in your Firebase projects.' },
  { id: 'cloudflare-bindings', name: 'Cloudflare', by: 'Cloudflare', cat: 'Code', kind: 'http', url: 'https://bindings.mcp.cloudflare.com/mcp', auth: 'signin', site: 'cloudflare.com', icon: 'cloudflare',
    desc: 'Workers, KV, R2 and D1 in your Cloudflare account.' },
  { id: 'supabase', name: 'Supabase', by: 'Supabase', cat: 'Code', kind: 'http', url: 'https://mcp.supabase.com/mcp', auth: 'signin', site: 'supabase.com', icon: 'supabase',
    desc: 'Tables, queries and Supabase projects.' },

  // Work
  { id: 'notion', name: 'Notion', by: 'Notion', cat: 'Work', kind: 'http', url: 'https://mcp.notion.com/mcp', auth: 'signin', site: 'notion.so', icon: 'notion',
    desc: 'Search, read and write Notion pages and databases.' },
  { id: 'linear', name: 'Linear', by: 'Linear', cat: 'Work', kind: 'http', url: 'https://mcp.linear.app/mcp', auth: 'signin', site: 'linear.app', icon: 'linear',
    desc: 'Linear issues and projects.' },
  { id: 'atlassian', name: 'Jira and Confluence', by: 'Atlassian', cat: 'Work', kind: 'http', url: 'https://mcp.atlassian.com/v1/mcp', auth: 'signin', site: 'atlassian.com', icon: 'atlassian',
    desc: 'Jira tickets and Confluence pages.' },
  { id: 'stripe', name: 'Stripe', by: 'Stripe', cat: 'Work', kind: 'http', url: 'https://mcp.stripe.com', auth: 'signin', site: 'stripe.com', icon: 'stripe',
    desc: 'Customers, payments and products in Stripe.' },
  { id: 'paypal', name: 'PayPal', by: 'PayPal', cat: 'Work', kind: 'http', url: 'https://mcp.paypal.com/mcp', auth: 'signin', site: 'paypal.com', icon: 'paypal',
    desc: 'Invoices, orders and transactions in PayPal.' },

  // Design
  { id: 'figma', name: 'Figma', by: 'Figma', cat: 'Design', kind: 'http', url: 'http://127.0.0.1:3845/mcp', site: 'figma.com', icon: 'figma',
    desc: 'Read your selected Figma frames and turn them into code. Needs the Figma app with Dev Mode server on.' },
  { id: 'canva', name: 'Canva', by: 'Canva', cat: 'Design', kind: 'http', url: 'https://mcp.canva.com/mcp', auth: 'signin', site: 'canva.com',
    desc: 'Find, make and export Canva designs.' },
  { id: 'huggingface', name: 'Hugging Face', by: 'Hugging Face', cat: 'Design', kind: 'http', url: 'https://huggingface.co/mcp', site: 'huggingface.co', icon: 'huggingface',
    desc: 'AI models, datasets and Spaces, including free image tools.' },

  // Docs
  { id: 'cloudflare-docs', name: 'Cloudflare docs', by: 'Cloudflare', cat: 'Docs', kind: 'http', url: 'https://docs.mcp.cloudflare.com/mcp', site: 'cloudflare.com', icon: 'cloudflare',
    desc: 'Answers from Cloudflare\'s own docs.' },
  { id: 'microsoft-learn', name: 'Microsoft Learn', by: 'Microsoft', cat: 'Docs', kind: 'http', url: 'https://learn.microsoft.com/api/mcp', site: 'learn.microsoft.com',
    desc: 'Official Microsoft docs: Windows, .NET, Xbox, Azure and the Store.' },

  // Kapyari Labs stores and Google
  { id: 'play-console', name: 'Google Play', by: 'Kapyari Labs', cat: 'Stores', kind: 'stdio', cmd: [...NODE_, STORES, '--only=play-console'], site: 'play.google.com', icon: 'googleplay',
    desc: 'Check apps, upload builds to a track, promote releases and change release notes. Uploads only when you ask.' },
  { id: 'amazon-appstore', name: 'Amazon Appstore', by: 'Kapyari Labs', cat: 'Stores', kind: 'stdio', cmd: [...NODE_, STORES, '--only=amazon-appstore'], site: 'developer.amazon.com', icon: 'amazon',
    desc: 'Check apps and upload a new APK with release notes. Uploads only when you ask.' },
  { id: 'ms-store', name: 'Microsoft Store', by: 'Kapyari Labs', cat: 'Stores', kind: 'stdio', cmd: [...NODE_, STORES, '--only=ms-store'], site: 'partner.microsoft.com',
    desc: 'List apps, check submissions and publish Windows and Xbox updates.' },
  { id: 'gmail', name: 'Gmail', by: 'Kapyari Labs', cat: 'Google', kind: 'stdio', cmd: [...NODE_, STORES, '--only=gmail'], site: 'mail.google.com', icon: 'gmail',
    desc: 'Search and read emails, and write drafts in your Chrome. You always press Send yourself.' },
  { id: 'google-drive', name: 'Google Drive', by: 'Kapyari Labs', cat: 'Google', kind: 'stdio', cmd: [...NODE_, STORES, '--only=google-drive'], site: 'drive.google.com', icon: 'googledrive',
    desc: 'Find and read files in the Kapyari Labs Drive folder (read only). Needs Google Drive for desktop.' },
  { id: 'google-calendar', name: 'Google Calendar', by: 'Kapyari Labs', cat: 'Google', kind: 'stdio', cmd: [...NODE_, STORES, '--only=google-calendar'], site: 'calendar.google.com', icon: 'googlecalendar',
    desc: 'Read your agenda and fill in new events in your Chrome. You always press Save yourself.' },
];

const codexName = (id) => id.replace(/-/g, '_');

// What each agent already has, read straight from its own settings (names only).
function installedFor(p) {
  const out = new Set();
  try {
    if (p.provider === 'claude') {
      const file = p.is_default ? path.join(os.homedir(), '.claude.json') : path.join(p.config_dir, '.claude.json');
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const k of Object.keys(j.mcpServers || {})) out.add(k);
    } else if (p.provider === 'codex') {
      const file = path.join(p.is_default ? path.join(os.homedir(), '.codex') : p.config_dir, 'config.toml');
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/^\[mcp_servers\.([^\].]+)\]/gm)) out.add(m[1].replace(/_/g, '-'));
    } else if (p.provider === 'grok') {
      const file = path.join(os.homedir(), '.grok', 'config.toml');
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/^\[mcp_servers\.["']?([^\]"'.]+)["']?\]/gm)) out.add(m[1].replace(/_/g, '-'));
    }
  } catch {}
  return out;
}

const canUsePlugins = (p) => ['claude', 'codex', 'grok'].includes(p.provider) && (p.signedIn || p.is_default);

export function pluginList() {
  const agents = listProfiles().filter(canUsePlugins);
  const have = new Map(agents.map((p) => [p.id, installedFor(p)]));
  const known = new Set(CATALOG.map((c) => c.id));
  const extra = new Map();
  for (const [aid, set] of have) for (const name of set) {
    const key = name.replace(/_/g, '-');
    if (!known.has(key)) { if (!extra.has(key)) extra.set(key, []); extra.get(key).push(aid); }
  }
  // Kapyari-only plugins (kapyari-tools, store plugins) are left out where their file isn't shipped.
  const items = CATALOG.filter((c) => !(c.cmd && /.mjs$/.test(c.cmd[1] || '') && !fs.existsSync(c.cmd[1]))).map((c) => ({
    ...c, cmd: undefined,
    installedOn: c.kind === 'builtin' ? agents.map((p) => p.id) : agents.filter((p) => have.get(p.id).has(c.id)).map((p) => p.id),
  }));
  for (const [id, on] of extra) items.push({ id, name: id, by: 'Added by you', cat: 'Found in your agents', kind: 'custom', color: '#a1a1aa', desc: 'Already set up in some of your agents\' own apps.', installedOn: on });
  return { items, agents: agents.map((p) => p.id) };
}

function addArgs(p, c) {
  const n = p.provider === 'codex' ? codexName(c.id) : c.id;
  if (p.provider === 'claude') return c.kind === 'http' ? ['mcp', 'add', '-s', 'user', '-t', 'http', n, c.url] : ['mcp', 'add', '-s', 'user', n, '--', ...c.cmd];
  if (p.provider === 'codex') return c.kind === 'http' ? ['mcp', 'add', n, '--url', c.url] : ['mcp', 'add', n, '--', ...c.cmd];
  if (p.provider === 'grok') return c.kind === 'http' ? ['mcp', 'add', '-s', 'user', '-t', 'http', n, c.url] : ['mcp', 'add', '-s', 'user', n, '--', ...c.cmd];
  return null;
}
function removeArgs(p, id) {
  if (p.provider === 'claude') return ['mcp', 'remove', '-s', 'user', id];
  if (p.provider === 'codex') return ['mcp', 'remove', codexName(id)];
  if (p.provider === 'grok') return ['mcp', 'remove', '-s', 'user', id];
  return null;
}

export async function setPlugin(id, agentIds, on) {
  const c = CATALOG.find((x) => x.id === id);
  if (on && (!c || !['stdio', 'http'].includes(c.kind))) throw new Error('This plugin can\'t be added yet.');
  if (!on && c?.kind === 'builtin') throw new Error('AgentDock Chrome is built in.');
  const agents = listProfiles().filter(canUsePlugins).filter((p) => agentIds.includes(p.id));
  const results = [];
  for (const p of agents) {
    const has = installedFor(p).has(id);
    if (on === has) { results.push({ id: p.id, ok: true }); continue; }
    try {
      const r = await runAgentCli(p.id, on ? addArgs(p, c) : removeArgs(p, id));
      const ok = r.code === 0 || installedFor(p).has(id) === on;
      results.push({ id: p.id, ok, error: ok ? '' : String(r.err || r.out).trim().split('\n')[0].slice(0, 200) });
    } catch (e) { results.push({ id: p.id, ok: false, error: e.message }); }
  }
  return results;
}
