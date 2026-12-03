import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const mcpPath = path.join(root, 'mcp.mjs');
const nodeExe = process.execPath;
const home = os.homedir();

function upsertJsonMcp(filePath, agentId, serverName = 'kapyari-chrome-hub') {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let data = {};
  if (fs.existsSync(filePath)) {
    data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }
  if (!data.mcpServers || typeof data.mcpServers !== 'object') {
    data.mcpServers = {};
  }
  data.mcpServers[serverName] = {
    command: nodeExe,
    args: [mcpPath, agentId],
  };
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`Wired ${agentId} -> ${filePath}`);
}

function upsertCodexToml(filePath, agentId) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let content = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  const block = [
    '[mcp_servers.kapyari_chrome_hub]',
    `command = '${nodeExe}'`,
    `args = ['${mcpPath}', '${agentId}']`,
    'startup_timeout_sec = 30',
  ].join('\n');

  const sectionRe = /\[mcp_servers\.kapyari_chrome_hub\][\s\S]*?(?=\n\[|$)/;
  if (sectionRe.test(content)) {
    content = content.replace(sectionRe, block);
  } else {
    content = content.replace(/\s*$/, '') + (content.trim() ? '\n\n' : '') + block + '\n';
  }
  fs.writeFileSync(filePath, content, 'utf8');
  console.log(`Wired ${agentId} -> ${filePath}`);
}

// 1. Default Claude Code profile (claude-1)
upsertJsonMcp(path.join(home, '.claude.json'), 'claude-1');

// 2. Claude Code profiles 2..5 (isolated CLAUDE_CONFIG_DIR on E:)
for (const n of [2, 3, 4, 5]) {
  const profileDir = path.join(root, 'profiles', `claude-${n}`);
  fs.mkdirSync(profileDir, { recursive: true });
  upsertJsonMcp(path.join(profileDir, '.claude.json'), `claude-${n}`);
}

// 3. Claude Desktop (if installed)
const claudeDesktopCfg = path.join(
  process.env.LOCALAPPDATA || '',
  'Claude-Data',
  'claude_pzs8sxrjxfjjc',
  'claude_desktop_config.json'
);
if (fs.existsSync(claudeDesktopCfg)) {
  upsertJsonMcp(claudeDesktopCfg, 'claude-desktop');
}

// 4. Default Codex profile (codex-1)
const codex1Toml = path.join(home, '.codex', 'config.toml');
if (fs.existsSync(codex1Toml)) {
  upsertCodexToml(codex1Toml, 'codex-1');
}

// 5. Codex profile 2 (isolated CODEX_HOME on E:)
const codex2Toml = path.join(root, 'profiles', 'codex-2', 'config.toml');
upsertCodexToml(codex2Toml, 'codex-2');

// 6. Antigravity
const antigravityMcp = path.join(home, '.gemini', 'config', 'mcp_config.json');
if (fs.existsSync(path.dirname(antigravityMcp))) {
  upsertJsonMcp(antigravityMcp, 'antigravity');
}

console.log('\nAll agent profiles wired to Kapyari Chrome Hub!');
