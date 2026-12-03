import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHub } from '../server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

class MockCDP {
  constructor() {
    this.connected = true;
    this.tabs = [
      { tab_id: 't1', target_id: 'T-1', title: 'Google Play Console', url: 'https://play.google.com/console', attached: false },
      { tab_id: 't2', target_id: 'T-2', title: 'GitHub', url: 'https://github.com/kapyari', attached: false },
    ];
    this.clicks = [];
  }
  isConnected() { return this.connected; }
  info() { return { connected: this.connected, attached_tabs: 0, last_error: null }; }
  disconnect() { this.connected = false; }
  async connect() { this.connected = true; }
  resolveTargetId(id) {
    const found = this.tabs.find((t) => t.tab_id === id || t.target_id === id);
    return found ? found.target_id : id;
  }
  async listTabs(filter = '') {
    const q = filter.toLowerCase();
    return this.tabs.filter((t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q));
  }
  async newTab(url) {
    const n = this.tabs.length + 1;
    const t = { tab_id: `t${n}`, target_id: `T-${n}`, title: url, url, attached: false };
    this.tabs.push(t);
    return { tab_id: t.tab_id, target_id: t.target_id, url };
  }
  async snapshot(tabId) {
    return { title: 'Mock Page', url: 'https://example.com', elements: [{ ref: 'e1', tag: 'button', label: 'Save' }], text: 'Hello from ' + tabId };
  }
  async click(tabId, args) {
    this.clicks.push({ tabId, args });
    return { ok: true, x: 10, y: 20 };
  }
  async screenshot() {
    return { image_base64: 'iVBORw0KGgo=', mime_type: 'image/png' };
  }
}

test('multi-agent tab visibility, exclusive claim, shared tab, and handoff', async () => {
  const tmpState = path.join(os.tmpdir(), `kch-test-${Date.now()}.json`);
  const mockCdp = new MockCDP();
  const hub = createHub({ port: 17449, statePath: tmpState, cdp: mockCdp });
  const { port, token } = await hub.start();

  const call = async (who, name, args = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ who, name, args }),
    });
    const j = await r.json();
    return { ok: r.ok, status: r.status, ...j };
  };

  try {
    // 1. Multiple accounts (claude-1, claude-2, codex-1, antigravity) all see ALL tabs
    const tabs1 = await call('claude-1', 'browser_tabs');
    assert.equal(tabs1.ok, true);
    assert.equal(tabs1.result.length, 2);

    const tabs2 = await call('claude-5', 'browser_tabs');
    assert.equal(tabs2.ok, true);
    assert.equal(tabs2.result.length, 2);

    // 2. claude-1 claims t1 exclusively -> codex-1 cannot click t1, but CAN snapshot t1
    const claim = await call('claude-1', 'tab_claim', { tab_id: 't1', mode: 'exclusive', note: 'Uploading APK' });
    assert.equal(claim.ok, true);
    assert.equal(claim.result.owner, 'claude-1');

    const blockedClick = await call('codex-1', 'browser_click', { tab_id: 't1', ref: 'e1' });
    assert.equal(blockedClick.ok, false);
    assert.match(blockedClick.error, /claimed exclusively by "claude-1"/);

    const allowedSnap = await call('codex-1', 'browser_snapshot', { tab_id: 't1' });
    assert.equal(allowedSnap.ok, true);

    // 3. Switch t1 to shared -> both claude-1 and codex-1 can click it
    const shared = await call('claude-1', 'tab_claim', { tab_id: 't1', mode: 'shared', note: 'Pair debugging' });
    assert.equal(shared.ok, true);
    const join = await call('codex-1', 'tab_claim', { tab_id: 't1', mode: 'shared' });
    assert.equal(join.ok, true);
    assert.deepEqual(join.result.collaborators.sort(), ['claude-1', 'codex-1']);

    const sharedClick = await call('codex-1', 'browser_click', { tab_id: 't1', ref: 'e1' });
    assert.equal(sharedClick.ok, true);

    // 4. Team handoff message + task
    const post = await call('claude-1', 'team_post', { to: 'claude-2', message: 'Hit rate limit, take over Play Console', tab_id: 't1' });
    assert.equal(post.ok, true);
    const inbox = await call('claude-2', 'team_inbox');
    assert.equal(inbox.result.messages.length, 1);
    assert.equal(inbox.result.messages[0].tab_id, 't1');

    // 5. MCP stdio handshake works with any agent profile name (e.g. claude-4)
    const mcpOut = await new Promise((resolve, reject) => {
      const proc = spawn(process.execPath, [path.join(root, 'mcp.mjs'), 'claude-4'], {
        env: { ...process.env, HUB_PORT: String(port), HUB_STATE: tmpState },
      });
      let buf = '';
      const replies = [];
      proc.stdout.on('data', (chunk) => {
        buf += chunk.toString();
        for (const line of buf.split('\n')) {
          if (!line.trim()) continue;
          try { replies.push(JSON.parse(line)); } catch {}
        }
        buf = '';
        if (replies.length >= 2) {
          proc.kill();
          resolve(replies);
        }
      });
      proc.on('error', reject);
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } }) + '\n');
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'browser_screenshot', arguments: { tab_id: 't1' } } }) + '\n');
    });
    assert.equal(mcpOut[0].result.serverInfo.name, 'kapyari-chrome-hub');
    assert.equal(mcpOut[1].result.content[0].type, 'image');
  } finally {
    await hub.stop();
    try { fs.unlinkSync(tmpState); } catch {}
  }
});
