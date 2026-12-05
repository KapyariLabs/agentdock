// More agents for AgentDock, beyond the built-in Claude / ChatGPT (Codex) / Grok / Antigravity.
// Four kinds, all easy to connect:
//   cli   - another company's coding app, installed for you (to D:, never C:), then you sign in once
//   local - AI running on this PC (Ollama, LM Studio), free and private
//   api   - a free or cheap API key you paste in (OpenRouter, Groq, Google AI Studio...)
//   web   - the website in your Chrome, nothing to install (Gemini, DeepSeek, Perplexity...)
// These agents don't keep their own chat memory between runs, so AgentDock sends the recent chat each time
// (web ones keep their conversation in the site's own chat instead).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Where AgentDock keeps the coding CLIs it installs. Override with AGENTDOCK_DATA.
const AD_DATA = process.env.AGENTDOCK_DATA || path.join(os.homedir(), '.agentdock');

const root = path.dirname(fileURLToPath(import.meta.url));
const storePath = path.join(root, 'agents-extra.json'); // local only; holds API keys the user typed in
const CLI_DIR = process.env.AGENTDOCK_CLI_DIR || path.join(AD_DATA, 'cli');
const UV_DIR = process.env.AGENTDOCK_UV_DIR || path.join(AD_DATA, 'uv');
const home = os.homedir();
const has = (p) => { try { return fs.existsSync(p); } catch { return false; } };

export const EXTRA = {
  // ---------- coding apps ----------
  'gemini-cli': { kind: 'cli', name: 'Gemini CLI', by: 'Google', site: 'gemini.google.com', icon: 'googlegemini', price: 'Free', npm: '@google/gemini-cli', exe: 'gemini',
    desc: 'Google\'s coding agent. Uses a free Google AI Studio key (lots of free messages a day).', login: [],
    keyUrl: 'https://aistudio.google.com/apikey', keyEnv: (k) => ({ GEMINI_API_KEY: k }), signedIn: () => has(path.join(home, '.gemini', 'oauth_creds.json')) || has(path.join(home, '.gemini', 'google_accounts.json')),
    models: [['', 'Default'], ['gemini-2.5-pro', 'Gemini 2.5 Pro'], ['gemini-2.5-flash', 'Gemini 2.5 Flash']],
    args: (q, o) => ['-p', q, '--output-format', 'json', ...(o.model ? ['-m', o.model] : []), ...(o.work ? ['--yolo'] : []), ...(o.dirs || []).flatMap((d) => ['--include-directories', d])], json: (j) => j.response },
  'qwen-code': { kind: 'cli', name: 'Qwen Code', by: 'Alibaba', site: 'qwen.ai', price: 'Free', npm: '@qwen-code/qwen-code', exe: 'qwen',
    desc: 'Alibaba\'s coding agent, running the free Qwen3 Coder model through a free OpenRouter key.', login: [], signedIn: () => false,
    keyUrl: 'https://openrouter.ai/keys', keyEnv: (k) => ({ OPENAI_API_KEY: k }), model: 'qwen/qwen3-coder:free',
    models: [['qwen/qwen3-coder:free', 'Qwen3 Coder (free)']],
    args: (q, o) => ['--auth-type', 'openai', '--openai-base-url', 'https://openrouter.ai/api/v1', '-p', q, '--output-format', 'json', '-m', o.model || 'qwen/qwen3-coder:free', ...(o.work ? ['--approval-mode', 'auto'] : []), ...(o.dirs || []).flatMap((d) => ['--include-directories', d])], json: (j) => j.response || j.result },
  opencode: { kind: 'cli', name: 'OpenCode', by: 'SST', site: 'opencode.ai', price: 'Free models', npm: 'opencode-ai', exe: 'opencode',
    desc: 'Open-source coding agent with free built-in models. Can also use 75+ other providers.', login: ['auth', 'login'], signedIn: () => true,
    // Own data folder, so it never clashes with another OpenCode set up on this PC.
    env: { XDG_DATA_HOME: path.join(AD_DATA, 'opencode', 'data'), XDG_STATE_HOME: path.join(AD_DATA, 'opencode', 'state'), XDG_CACHE_HOME: path.join(AD_DATA, 'opencode', 'cache') },
    clean: (o) => o.replace(/^\s*>[^\n]*\n/, ''),
    models: [['', 'Default (free)']],
    args: (q, o) => ['run', ...(o.model ? ['-m', o.model] : []), ...(o.work ? ['--auto'] : []), '--', q] },
  copilot: { kind: 'cli', name: 'GitHub Copilot CLI', by: 'GitHub', site: 'github.com', icon: 'githubcopilot', price: 'Free tier', npm: '@github/copilot', exe: 'copilot',
    desc: 'GitHub\'s coding agent. Works with Copilot Free. Make a GitHub token with the Copilot Requests permission.', login: [],
    keyUrl: 'https://github.com/settings/personal-access-tokens/new', keyEnv: (k) => ({ COPILOT_GITHUB_TOKEN: k }), signedIn: () => has(path.join(home, '.copilot')),
    models: [['', 'Default'], ['gpt-5', 'GPT-5'], ['claude-sonnet-4.5', 'Claude Sonnet 4.5']],
    args: (q, o) => ['-p', q, '-s', ...(o.model ? ['--model', o.model] : []), ...(o.work ? ['--allow-all-tools', ...(o.dirs || []).flatMap((d) => ['--add-dir', d])] : [])] },
  amp: { kind: 'cli', name: 'Amp', by: 'Sourcegraph', site: 'ampcode.com', price: 'Free tier', npm: '@sourcegraph/amp', exe: 'amp',
    desc: 'Sourcegraph\'s coding agent. Has a free ad-supported mode. Copy your access token from Amp settings.', login: ['login'],
    keyUrl: 'https://ampcode.com/settings', keyEnv: (k) => ({ AMP_API_KEY: k }), signedIn: () => has(path.join(home, '.config', 'amp')) || has(path.join(home, '.local', 'share', 'amp')),
    models: [['', 'Default']],
    args: (q) => ['-x', q] },
  kimi: { kind: 'cli', name: 'Kimi CLI', by: 'Moonshot AI', site: 'kimi.com', price: 'Free tier', uv: 'kimi-cli', exe: 'kimi',
    desc: 'Moonshot\'s Kimi coding agent. Uses a Moonshot API key (new accounts get free credit).', login: [],
    keyUrl: 'https://platform.moonshot.ai/console/api-keys', keyEnv: (k) => ({ KIMI_API_KEY: k, KIMI_BASE_URL: 'https://api.moonshot.ai/v1' }), signedIn: () => has(path.join(home, '.kimi')),
    models: [['', 'Default']],
    args: (q, o) => ['--print', '-c', q, ...(o.work ? ['--yolo'] : [])] },

  // ---------- your own API key, paid per use (for coders on credits) ----------
  'claude-api': { kind: 'cli', reuse: 'claude', name: 'Claude Code (API key)', by: 'Anthropic', site: 'anthropic.com', icon: 'anthropic', price: 'Pay per use', exe: 'claude',
    desc: 'The full Claude Code agent, billed to your Anthropic Console credits instead of a Claude plan.', login: [], signedIn: () => false,
    keyUrl: 'https://console.anthropic.com/settings/keys', keyEnv: (k) => ({ ANTHROPIC_API_KEY: k, CLAUDE_CONFIG_DIR: path.join(path.dirname(CLI_DIR), 'claude-api') }),
    models: [['', 'Default'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']],
    args: (q, o) => ['-p', q, '--output-format', 'json', ...(o.model ? ['--model', o.model] : []), ...(o.work ? ['--permission-mode', 'auto'] : ['--allowedTools', 'Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch']), ...(o.dirs || []).flatMap((d) => ['--add-dir', d])], json: (j) => j.result },
  'codex-api': { kind: 'cli', reuse: 'codex', name: 'Codex (API key)', by: 'OpenAI', site: 'openai.com', icon: 'openai', price: 'Pay per use', exe: 'codex',
    desc: 'The full Codex agent, billed to your OpenAI Platform credits instead of a ChatGPT plan.', login: [], signedIn: () => false,
    keyUrl: 'https://platform.openai.com/api-keys', keyEnv: (k) => ({ OPENAI_API_KEY: k, CODEX_API_KEY: k, CODEX_HOME: path.join(path.dirname(CLI_DIR), 'codex-api') }),
    models: [['', 'Default']],
    args: (q, o) => ['exec', '--skip-git-repo-check', ...(o.model ? ['-m', o.model] : []), ...(o.work ? ['--full-auto', ...(o.dirs || []).flatMap((d) => ['--add-dir', d])] : []), q] },

  // ---------- on this PC ----------
  ollama: { kind: 'local', name: 'Ollama', by: 'Ollama', site: 'ollama.com', icon: 'ollama', price: 'Free, offline', url: 'http://127.0.0.1:11434', get: 'https://ollama.com/download/windows',
    desc: 'Run open models (Llama, Qwen, Gemma, DeepSeek) on this PC. Private and free.' },
  lmstudio: { kind: 'local', name: 'LM Studio', by: 'LM Studio', site: 'lmstudio.ai', price: 'Free, offline', url: 'http://127.0.0.1:1234/v1', openai: true, get: 'https://lmstudio.ai/download',
    desc: 'Download and run open models with a friendly app. Turn on its local server.' },

  // ---------- API keys ----------
  openrouter: { kind: 'api', name: 'OpenRouter', by: 'OpenRouter', site: 'openrouter.ai', price: 'Free models', url: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', model: 'deepseek/deepseek-chat-v3-0324:free',
    desc: 'One key for 300+ models, including many free ones (ending in :free).' },
  groq: { kind: 'api', name: 'Groq', by: 'Groq', site: 'groq.com', price: 'Free tier', url: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', model: 'llama-3.3-70b-versatile',
    desc: 'Very fast Llama, Qwen and Kimi models. Generous free tier.' },
  'google-ai': { kind: 'api', name: 'Google AI Studio', by: 'Google', site: 'aistudio.google.com', icon: 'googlegemini', price: 'Free tier', url: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey', model: 'gemini-2.5-flash',
    desc: 'Gemini through a free API key.' },
  mistral: { kind: 'api', name: 'Mistral', by: 'Mistral AI', site: 'mistral.ai', icon: 'mistralai', price: 'Free tier', url: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', model: 'mistral-large-latest',
    desc: 'Mistral and Codestral models. Free "Experiment" plan.' },
  cerebras: { kind: 'api', name: 'Cerebras', by: 'Cerebras', site: 'cerebras.ai', price: 'Free tier', url: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai', model: 'llama-3.3-70b',
    desc: 'The fastest open models. Free daily allowance.' },
  'github-models': { kind: 'api', name: 'GitHub Models', by: 'GitHub', site: 'github.com', icon: 'github', price: 'Free', url: 'https://models.github.ai/inference', keyUrl: 'https://github.com/settings/tokens', model: 'openai/gpt-4.1',
    desc: 'GPT, Llama, DeepSeek and more with a GitHub token. Free with limits.' },
  deepseek: { kind: 'api', name: 'DeepSeek API', by: 'DeepSeek', site: 'deepseek.com', price: 'Very cheap', url: 'https://api.deepseek.com/v1', keyUrl: 'https://platform.deepseek.com/api_keys', model: 'deepseek-chat',
    desc: 'DeepSeek V3 and R1. Costs pennies.' },
  openai: { kind: 'api', name: 'OpenAI API', by: 'OpenAI', site: 'openai.com', icon: 'openai', price: 'Pay per use', url: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', model: 'gpt-5',
    desc: 'GPT models with an OpenAI Platform key. Chat only; for coding add Codex (API key).' },
  anthropic: { kind: 'api', name: 'Anthropic API', by: 'Anthropic', site: 'anthropic.com', icon: 'anthropic', price: 'Pay per use', url: 'https://api.anthropic.com/v1', keyUrl: 'https://console.anthropic.com/settings/keys', model: 'claude-sonnet-4-5',
    desc: 'Claude models with an Anthropic Console key. Chat only; for coding add Claude Code (API key).' },
  xai: { kind: 'api', name: 'xAI API', by: 'xAI', site: 'x.ai', price: 'Pay per use', url: 'https://api.x.ai/v1', keyUrl: 'https://console.x.ai', model: 'grok-4',
    desc: 'Grok models with an xAI key.' },
  custom: { kind: 'api', name: 'Any OpenAI-style API', by: 'Custom', site: 'openai.com', price: 'Your choice', url: '', keyUrl: '', model: '',
    desc: 'Any service with an OpenAI-compatible address: vLLM, Together, Fireworks, your own server.' },

  // ---------- websites in your Chrome ----------
  'web-gemini': { kind: 'web', name: 'Gemini', by: 'Google', site: 'gemini.google.com', icon: 'googlegemini', price: 'Free', desc: 'gemini.google.com in your Chrome. Can make pictures.' },
  'web-deepseek': { kind: 'web', name: 'DeepSeek', by: 'DeepSeek', site: 'chat.deepseek.com', price: 'Free', desc: 'chat.deepseek.com in your Chrome.' },
  'web-grok': { kind: 'web', name: 'Grok (web)', by: 'xAI', site: 'grok.com', price: 'Free tier', desc: 'grok.com in your Chrome. Can make pictures.' },
  'web-perplexity': { kind: 'web', name: 'Perplexity', by: 'Perplexity', site: 'perplexity.ai', icon: 'perplexity', price: 'Free', desc: 'Answers with sources, in your Chrome.' },
  'web-mistral': { kind: 'web', name: 'Le Chat', by: 'Mistral AI', site: 'chat.mistral.ai', icon: 'mistralai', price: 'Free', desc: 'chat.mistral.ai in your Chrome.' },
  'web-copilot': { kind: 'web', name: 'Microsoft Copilot', by: 'Microsoft', site: 'copilot.microsoft.com', price: 'Free', desc: 'copilot.microsoft.com in your Chrome. Can make pictures.' },
  'web-qwen': { kind: 'web', name: 'Qwen Chat', by: 'Alibaba', site: 'chat.qwen.ai', price: 'Free', desc: 'chat.qwen.ai in your Chrome. Can make pictures.' },
  'web-kimi': { kind: 'web', name: 'Kimi', by: 'Moonshot AI', site: 'kimi.com', price: 'Free', desc: 'kimi.com in your Chrome.' },
  'web-huggingchat': { kind: 'web', name: 'HuggingChat', by: 'Hugging Face', site: 'huggingface.co', icon: 'huggingface', price: 'Free', desc: 'Open models on huggingface.co/chat, in your Chrome.' },
};

// Hundreds more API providers (the same public list OpenCode uses, models.dev), as "api" agents with an OpenAI-style address.
(function addCatalog() {
  try {
    const cat = JSON.parse(fs.readFileSync(path.join(root, 'api-catalog.json'), 'utf8')).providers || [];
    const have = new Set(Object.values(EXTRA).filter((d) => d.kind === 'api').map((d) => String(d.url || '').replace(/\/+$/, '').toLowerCase()));
    const names = new Set(Object.values(EXTRA).map((d) => d.name.toLowerCase().replace(/ api$/, '')));
    for (const p of cat) {
      if (EXTRA[p.key] || EXTRA[p.id] || have.has(p.url.toLowerCase()) || names.has(p.name.toLowerCase())) continue;
      EXTRA[p.key] = { kind: 'api', name: p.name, by: p.name, site: p.site, price: p.price, url: p.url, keyUrl: p.doc, model: p.model, models: p.models, desc: p.desc, count: p.count, more: true };
    }
  } catch {}
})();

function load() { try { return JSON.parse(fs.readFileSync(storePath, 'utf8')); } catch { return { agents: [] }; } }
function save(s) { fs.writeFileSync(storePath, JSON.stringify(s, null, 2), { mode: 0o600 }); }

// Where an installed command-line app lives. npm makes .cmd shims; run the real file directly so prompts
// never pass through cmd.exe's quoting.
// Claude Code and Codex are already on this PC: the API-key versions reuse them (set from profiles.mjs).
let reuseFinders = {};
export function setReuseFinders(f) { reuseFinders = f || {}; }
const cliCache = new Map(); // def.exe -> { r, at }: where.exe is slow and blocks, so remember the answer for a minute
function resolveCli(def) {
  const key = def.reuse || def.exe;
  const hit = cliCache.get(key);
  if (hit && Date.now() - hit.at < (hit.r ? 300_000 : 60_000)) return hit.r;
  const r = resolveCliSlow(def);
  cliCache.set(key, { r, at: Date.now() });
  return r;
}
export function forgetCli() { cliCache.clear(); }
function resolveCliSlow(def) {
  if (def.reuse) { const exe = reuseFinders[def.reuse]?.(); return exe ? { exe, pre: [] } : null; }
  const tryShim = (shim) => {
    if (!has(shim)) return null;
    const txt = fs.readFileSync(shim, 'utf8');
    const m = txt.match(/"%~?dp0%?\\([^"]+)"\s+%\*/) || txt.match(/"%dp0%\\([^"]+)"/);
    if (!m) return null;
    const target = path.join(path.dirname(shim), m[1]);
    if (!has(target)) return null;
    return /\.exe$/i.test(target) ? { exe: target, pre: [] } : { exe: process.execPath, pre: [target] };
  };
  if (def.uv) {
    const exe = path.join(UV_DIR, 'bin', def.exe + '.exe');
    if (has(exe)) return { exe, pre: [] };
  }
  for (const dir of [CLI_DIR, path.join(process.env.APPDATA || '', 'npm')]) {
    const r = tryShim(path.join(dir, def.exe + '.cmd'));
    if (r) return r;
    if (has(path.join(dir, def.exe + '.exe'))) return { exe: path.join(dir, def.exe + '.exe'), pre: [] };
  }
  try {
    const found = execFileSync('where.exe', [def.exe], { encoding: 'utf8', windowsHide: true, timeout: 3000 }).split(/\r?\n/).filter(Boolean);
    const exe = found.find((f) => /\.exe$/i.test(f));
    if (exe) return { exe, pre: [] };
    const cmd = found.find((f) => /\.cmd$/i.test(f));
    if (cmd) return tryShim(cmd);
  } catch {}
  return null;
}

// Local servers: checked in the background so listing agents never waits.
const localState = new Map(); // key -> { up, models: [] }
async function pollLocal() {
  for (const [key, d] of Object.entries(EXTRA)) {
    if (d.kind !== 'local') continue;
    if (!load().agents.some((a) => a.key === key)) continue;
    try {
      const r = await fetch(d.openai ? d.url + '/models' : d.url + '/api/tags', { signal: AbortSignal.timeout(1500) });
      const j = await r.json();
      const models = d.openai ? (j.data || []).map((m) => m.id) : (j.models || []).map((m) => m.name);
      localState.set(key, { up: true, models });
    } catch { localState.set(key, { up: false, models: [] }); }
  }
}
setInterval(pollLocal, 15000).unref();
pollLocal();

export function listExtras() {
  return load().agents.filter((a) => EXTRA[a.key]).map((a) => {
    const d = EXTRA[a.key];
    let signedIn = true, installed = true, note = '';
    if (d.kind === 'cli') { installed = Boolean(resolveCli(d)); signedIn = installed && (Boolean(a.key_value) || d.signedIn()); note = !installed ? (installing.has(a.id) ? 'Installing…' : 'Not installed') : !signedIn ? (d.keyEnv ? 'Needs a key' : 'Sign in') : ''; }
    if (d.kind === 'local') { const st = localState.get(a.key); signedIn = Boolean(st?.up); note = signedIn ? '' : `${d.name} isn't running`; }
    if (d.kind === 'api') { signedIn = Boolean(a.key_value && (a.url || d.url)); note = signedIn ? '' : 'Needs a key'; }
    return {
      id: a.id, provider: a.key, extra: true, kind: d.kind, label: a.name || d.name, site: d.site, icon: d.icon || '', price: d.price,
      is_default: false, signedIn, installed, extra_note: note, app_open: true, email: null, needs_key: Boolean(d.keyEnv), key_url: d.keyUrl || '', has_key: Boolean(a.key_value),
      model_default: a.model || d.model || '', api_url: d.kind === 'api' ? (a.url || d.url) : undefined,
    };
  });
}

export function extraCatalog() {
  return Object.entries(EXTRA).map(([key, d]) => ({ key, kind: d.kind, name: d.name, by: d.by, site: d.site, icon: d.icon || '', price: d.price, desc: d.desc, keyUrl: d.keyUrl || '', needsKey: d.kind === 'api' || Boolean(d.keyEnv), get: d.get || '', more: Boolean(d.more), count: d.count || 0, model: d.model || '', url: d.kind === 'api' ? d.url : '' }));
}

export function extraModels() {
  const out = {};
  for (const [key, d] of Object.entries(EXTRA)) {
    let models = [];
    if (d.models) models = d.models.map(([id, label]) => ({ id, label }));
    else if (d.kind === 'local') models = (localState.get(key)?.models || []).map((m) => ({ id: m, label: m }));
    else if (d.kind === 'api') {
      const mine = load().agents.filter((a) => a.key === key).map((a) => a.model || d.model).filter(Boolean);
      models = [...new Set([d.model, ...mine].filter(Boolean))].map((m) => ({ id: m, label: m.split('/').pop() }));
    } else models = [{ id: '', label: 'Website default' }];
    if (!models.length) models = [{ id: '', label: 'Default' }];
    out[key] = { models, efforts: [] };
  }
  return out;
}

export function addExtra(key, opts = {}) {
  const d = EXTRA[key];
  if (!d) throw new Error('Unknown agent type.');
  const s = load();
  let n = 1;
  while (s.agents.some((a) => a.id === `${key}-${n}`)) n++;
  const a = { id: `${key}-${n}`, key, name: '', created: new Date().toISOString() };
  if (d.kind === 'api') {
    a.key_value = String(opts.apiKey || '').trim();
    a.url = String(opts.url || d.url || '').trim().replace(/\/+$/, '');
    a.model = String(opts.model || d.model || '').trim();
    if (!a.key_value && key !== 'custom') throw new Error('Paste your API key.');
    if (!a.url) throw new Error('Add the API address.');
    if (!a.model) throw new Error('Pick a model name.');
  }
  if (d.kind === 'cli' && d.keyEnv) {
    a.key_value = String(opts.apiKey || '').trim();
    if (!a.key_value) throw new Error('Paste your key.');
    if (opts.model) a.model = String(opts.model).trim();
  }
  s.agents.push(a);
  save(s);
  if (d.kind === 'local') pollLocal();
  return a.id;
}

export function updateExtra(id, opts = {}) {
  const s = load();
  const a = s.agents.find((x) => x.id === id);
  if (!a) throw new Error('Agent not found');
  if (typeof opts.apiKey === 'string' && opts.apiKey.trim()) a.key_value = opts.apiKey.trim();
  if (typeof opts.model === 'string') a.model = opts.model.trim();
  if (typeof opts.url === 'string' && opts.url.trim()) a.url = opts.url.trim().replace(/\/+$/, '');
  save(s);
}

export function removeExtra(id) {
  const s = load();
  s.agents = s.agents.filter((a) => a.id !== id);
  save(s);
}

// Install (if needed) and open the app's own sign-in in a terminal window.
const installing = new Map();
export async function setupExtra(id, force = false) {
  const a = load().agents.find((x) => x.id === id);
  if (!a) throw new Error('Agent not found');
  const d = EXTRA[a.key];
  if (d.kind === 'local') return { open: d.get, message: `Install ${d.name}, start it, then download a model. AgentDock finds it by itself.` };
  if (d.kind === 'web') return { open: 'https://' + d.site, message: `Sign in to ${d.site} in Chrome. That's it.` };
  if (d.kind === 'api') return { open: d.keyUrl, message: 'Make a key on that page, then paste it here.' };
  let cli = resolveCli(d);
  if (!cli) {
    if (installing.has(id)) return { message: 'Still installing…' };
    installing.set(id, true);
    try { await install(d); } finally { installing.delete(id); }
    cliCache.clear(); cli = resolveCli(d);
    if (!cli) throw new Error(`Couldn't install ${d.name}.`);
  }
  // No terminal windows, ever: coding apps sign in with a key typed into AgentDock.
  if (d.keyEnv) return a.key_value ? { message: `${d.name} is ready.` } : { open: d.keyUrl, message: 'Make a key on that page, then paste it in AgentDock.' };
  return { message: `${d.name} is ready.` };
}

function install(d) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(CLI_DIR, { recursive: true });
    const env = { ...process.env, npm_config_cache: path.join(AD_DATA, 'npm'), UV_TOOL_DIR: path.join(UV_DIR, 'tools'), UV_TOOL_BIN_DIR: path.join(UV_DIR, 'bin'), UV_CACHE_DIR: path.join(UV_DIR, 'cache') };
    const [exe, args] = d.npm
      ? ['cmd.exe', ['/c', 'npm', 'install', '-g', '--prefix', CLI_DIR, d.npm]]
      : ['uv', ['tool', 'install', '--force', d.uv]];
    const p = spawn(exe, args, { env, windowsHide: true });
    let err = '';
    p.stderr.on('data', (x) => (err += x));
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop() || `Install failed (${code})`))));
  });
}

const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');

// Run one message. runProc comes from profiles.mjs so timeouts and Stop work the same as other agents.
export async function runExtra(p, prompt, opts, runProc) {
  const a = load().agents.find((x) => x.id === p.id);
  const d = EXTRA[p.provider];
  if (!a || !d) throw new Error('This agent was removed.');
  const model = opts.model || a.model || d.model || '';

  if (d.kind === 'cli') {
    const cli = resolveCli(d);
    if (!cli) throw new Error(`${d.name} is still installing. Try again in a minute.`);
    if (d.keyEnv && !a.key_value && !d.signedIn()) throw new Error(`${d.name} needs its key. Open it on the Agents page and paste one.`);
    const env = { ...process.env, PATH: CLI_DIR + ';' + path.join(UV_DIR, 'bin') + ';' + process.env.PATH, NO_COLOR: '1', FORCE_COLOR: '0', BROWSER: 'none', ...(d.env || {}), ...(d.keyEnv && a.key_value ? d.keyEnv(a.key_value) : {}) };
    const args = [...cli.pre, ...d.args(prompt, { ...opts, model })];
    opts.onStep?.(`Asking ${d.name}`);
    const r = await runProc(cli.exe, args, { cwd: opts.cwd, env, timeoutMs: opts.timeoutMs, onProc: opts.onProc });
    let out = stripAnsi(r.out).trim();
    if (d.clean) out = d.clean(out).trim();
    if (d.json) {
      const start = out.indexOf('{');
      try { const j = JSON.parse(out.slice(start)); out = String(d.json(j) || '').trim() || out; } catch {}
    }
    if (!out) throw new Error(stripAnsi(r.err).trim().split('\n').slice(-3).join(' ') || `${d.name} stopped (${r.code})`);
    if (r.code !== 0 && /auth|log ?in|sign ?in|credential/i.test(r.err + out)) throw new Error(`${d.name} needs you to sign in. Open the agent and press Set up.`);
    return { reply: out, sessionId: null };
  }

  const msgs = [{ role: 'user', content: String(prompt) }];
  if (d.kind === 'local' && !d.openai) {
    opts.onStep?.(`Asking ${model || 'Ollama'}`);
    if (!model) throw new Error('Pick a model. Download one in Ollama first (for example: ollama pull llama3.2).');
    const r = await fetch(d.url + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages: msgs, stream: false }), signal: AbortSignal.timeout(30 * 60_000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Ollama error ${r.status}`);
    return { reply: String(j.message?.content || '').trim() || '(No text reply)', sessionId: null, context: j.prompt_eval_count ? { used: (j.prompt_eval_count || 0) + (j.eval_count || 0), max: 0 } : null };
  }
  // OpenAI-style chat (LM Studio, API keys)
  const base = d.kind === 'local' ? d.url : (a.url || d.url);
  opts.onStep?.(`Asking ${model || d.name}`);
  const headers = { 'Content-Type': 'application/json' };
  if (p.provider === 'anthropic') {
    const ra = await fetch(base + '/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': a.key_value || '', 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model, max_tokens: 8000, messages: msgs }), signal: AbortSignal.timeout(20 * 60_000) });
    const ja = await ra.json().catch(() => ({}));
    if (!ra.ok) throw new Error(ja.error?.message || `Anthropic error ${ra.status}`);
    const ua = ja.usage || {};
    return { reply: (ja.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim() || '(No text reply)', sessionId: null, context: ua.input_tokens ? { used: (ua.input_tokens || 0) + (ua.output_tokens || 0), max: 0 } : null };
  }
  if (a.key_value) headers.Authorization = 'Bearer ' + a.key_value;
  if (p.provider === 'openrouter') { headers['HTTP-Referer'] = 'https://kapyarilabs.com'; headers['X-Title'] = 'AgentDock'; }
  const r = await fetch(base + '/chat/completions', { method: 'POST', headers, body: JSON.stringify({ model, messages: msgs }), signal: AbortSignal.timeout(20 * 60_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || j.message || `${d.name} error ${r.status}`);
  const u = j.usage || {};
  return { reply: String(j.choices?.[0]?.message?.content || '').trim() || '(No text reply)', sessionId: null, context: u.total_tokens ? { used: u.total_tokens, max: 0 } : null };
}
