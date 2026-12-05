import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tools, validate } from './tools.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const who = (process.argv[2] || process.env.KAPYARI_AGENT_ID || 'agent').trim();
if (!/^[a-zA-Z0-9._-]{1,64}$/.test(who)) {
  console.error('Usage: node mcp.mjs <agent-id>  (e.g. claude-1, claude-2, codex-1, antigravity)');
  process.exit(1);
}

// One tag per running session, so two sessions on the same agent get their own Chrome tab group.
const INST = `${process.pid.toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const port = Number(process.env.HUB_PORT || 17440);
const endpoint = `http://127.0.0.1:${port}`;
const statePath = process.env.HUB_STATE || path.join(root, '.hub-state.json');

function readToken() {
  if (process.env.HUB_TOKEN) return process.env.HUB_TOKEN;
  return JSON.parse(fs.readFileSync(statePath, 'utf8')).token;
}

async function isHubAlive() {
  try {
    const r = await fetch(`${endpoint}/api/health`, { signal: AbortSignal.timeout(1000) });
    return r.ok;
  } catch {
    return false;
  }
}

async function ensureHubRunning() {
  if (await isHubAlive()) return;
  const child = spawn(process.execPath, [path.join(root, 'server.mjs')], {
    cwd: root,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, HUB_PORT: String(port), HUB_STATE: statePath },
  });
  child.unref();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (await isHubAlive()) return;
  }
  throw new Error('Could not start Kapyari Chrome Hub daemon on ' + endpoint);
}

const CARD_TOOLS = new Set(['ask_user', 'request_access', 'approval_prompt']);
async function callHub(name, args) {
  await ensureHubRunning();
  const r = await fetch(`${endpoint}/api/call`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + readToken(),
    },
    body: JSON.stringify({ who, name, args, session: process.env.AGENTDOCK_SESSION || '', inst: INST }),
    // Cards wait for the user's click, so give them up to an hour.
    signal: AbortSignal.timeout(CARD_TOOLS.has(name) ? 3_700_000 : 45_000),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Hub request failed');
  return data.result;
}

const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
const error = (id, code, message) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return error(null, -32700, 'Parse error');
  }
  const { id, method, params } = msg;
  if (id === undefined) return;

  try {
    switch (method) {
      case 'initialize': {
        const supported = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
        const protocolVersion = supported.includes(params?.protocolVersion)
          ? params.protocolVersion
          : '2025-11-25';
        reply(id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'kapyari-chrome-hub', version: '1.0.0' },
          instructions:
            `You are connected to Kapyari Chrome Hub as "${who}". ` +
            'Call browser_tabs to see ALL open tabs in the user\'s Chrome and which agents have claimed or shared them. ' +
            'Use tab_claim (mode: "exclusive" or "shared") before editing a tab so multiple agents do not collide. ' +
            'Use team_post / team_inbox / team_task_create to coordinate or hand off tabs between agents (claude-1..5, codex-1..2, antigravity). ' +
            'In AgentDock: keep a live checklist with set_checklist for multi-step work, and when you need a decision from the user or access you do not have, call ask_user or request_access (they get a card with buttons) instead of stopping.',
        });
        void callHub('hub_status', {}).catch(() => {});
        break;
      }
      case 'ping':
        reply(id, {});
        break;
      case 'tools/list':
        reply(id, { tools });
        break;
      case 'tools/call': {
        try {
          const args = validate(params.name, params.arguments || {});
          const result = await callHub(params.name, args);
          if (params.name === 'approval_prompt') {
            // Claude Code reads this exact JSON to allow or deny the tool.
            reply(id, { content: [{ type: 'text', text: JSON.stringify(result) }] });
          } else if (result?.image_base64 && result?.mime_type) {
            reply(id, {
              content: [{ type: 'image', data: result.image_base64, mimeType: result.mime_type }],
            });
          } else {
            reply(id, {
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            });
          }
        } catch (e) {
          reply(id, {
            isError: true,
            content: [{ type: 'text', text: e.message || String(e) }],
          });
        }
        break;
      }
      default:
        error(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    error(id, -32603, e.message || String(e));
  }
});
