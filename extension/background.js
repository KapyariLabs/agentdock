const HUB_BASE = 'http://127.0.0.1:17440';
let hubToken = null;
let lastDashboard = null;
let hubOnline = false;

// Open persistent Side Panel when clicking the extension icon
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

// Track which Chrome tabs we grouped so we only ever ungroup tabs we managed
const managedTabGroups = new Map(); // chromeTabId -> { owner, groupId }
// Track OAuth tabs opened by us: profileId -> { tabId, startedAt }
const pendingAuthTabs = new Map();

async function ensureToken() {
  if (hubToken) return hubToken;
  const res = await fetch(`${HUB_BASE}/api/ext-bootstrap`, {
    method: 'POST',
    headers: { 'X-Kapyari-Ext': '1' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Hub offline (${res.status})`);
  const data = await res.json();
  hubToken = data.token;
  return hubToken;
}

async function hubFetch(path, options = {}) {
  const token = await ensureToken();
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  let res = await fetch(`${HUB_BASE}${path}`, { ...options, headers, cache: 'no-store' });
  if (res.status === 401) {
    hubToken = null;
    const fresh = await ensureToken();
    headers.Authorization = `Bearer ${fresh}`;
    res = await fetch(`${HUB_BASE}${path}`, { ...options, headers, cache: 'no-store' });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function normalizeUrl(u) {
  return String(u || '').replace(/#.*$/, '');
}

async function syncTabVisuals(hubTabs) {
  let chromeTabs = [];
  try {
    chromeTabs = await chrome.tabs.query({});
  } catch {
    return;
  }

  // Build lookup from claimed hub tabs
  const claimed = (hubTabs || []).filter((t) => t.mode && t.mode !== 'free' && t.owner);
  const usedChromeIds = new Set();
  const desiredByChromeId = new Map();

  for (const ht of claimed) {
    const hUrl = normalizeUrl(ht.url);
    let match = chromeTabs.find(
      (ct) => !usedChromeIds.has(ct.id) && normalizeUrl(ct.url) === hUrl && ct.title === ht.title
    );
    if (!match) {
      match = chromeTabs.find((ct) => !usedChromeIds.has(ct.id) && normalizeUrl(ct.url) === hUrl);
    }
    if (match && match.id != null) {
      usedChromeIds.add(match.id);
      desiredByChromeId.set(match.id, {
        owner: ht.owner,
        label: ht.owner_short || ht.owner,
        color: ht.color || '#2563EB',
        chromeColor: ht.chrome_color || 'blue',
        mode: ht.mode,
        collaborators: ht.collaborators || [],
        crew: ht.crew || [],
        windowId: match.windowId,
      });
    }
  }

  // Update toolbar badge
  try {
    const count = desiredByChromeId.size;
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
    if (count > 0) {
      await chrome.action.setBadgeBackgroundColor({ color: '#0A0A0B' });
    }
  } catch {}

  // Group claimed tabs by (windowId + owner) for native Chrome Tab Groups
  const existingGroups = await chrome.tabGroups.query({}).catch(() => []);

  for (const [chromeTabId, info] of desiredByChromeId.entries()) {
    // Send page border overlay (with the tab's zoom, so the label stays the same size on zoomed-out pages)
    const zoom = await chrome.tabs.getZoom(chromeTabId).catch(() => 1);
    chrome.tabs
      .sendMessage(chromeTabId, {
        type: 'KAPYARI_OVERLAY',
        info: {
          zoom,
          owner: info.owner,
          label: info.label,
          color: info.color,
          mode: info.mode,
          collaborators: info.collaborators,
          crew: info.crew,
        },
      })
      .catch(() => {});

    // Apply native Chrome Tab Group color around the tab
    try {
      const prev = managedTabGroups.get(chromeTabId);
      if (prev && prev.owner === info.owner && prev.color === info.chromeColor && prev.label === info.label) continue;

      const matchingGroup = existingGroups.find(
        (g) => g.windowId === info.windowId && g.title === info.label
      );
      let groupId;
      if (matchingGroup) {
        groupId = await chrome.tabs.group({ tabIds: [chromeTabId], groupId: matchingGroup.id });
        // Keep the group in the agent’s current colour (it may have been changed in AgentDock).
        if (matchingGroup.color !== info.chromeColor) { await chrome.tabGroups.update(groupId, { color: info.chromeColor }); matchingGroup.color = info.chromeColor; }
      } else {
        groupId = await chrome.tabs.group({ tabIds: [chromeTabId] });
        await chrome.tabGroups.update(groupId, {
          title: info.label,
          color: info.chromeColor,
          collapsed: false,
        });
        existingGroups.push({ id: groupId, windowId: info.windowId, title: info.label, color: info.chromeColor });
      }
      managedTabGroups.set(chromeTabId, { owner: info.owner, groupId, color: info.chromeColor, label: info.label });
    } catch {}
  }

  // Clean up tabs that are no longer claimed
  for (const [chromeTabId] of [...managedTabGroups.entries()]) {
    if (!desiredByChromeId.has(chromeTabId)) {
      managedTabGroups.delete(chromeTabId);
      chrome.tabs.sendMessage(chromeTabId, { type: 'KAPYARI_OVERLAY', info: null }).catch(() => {});
      try {
        await chrome.tabs.ungroup([chromeTabId]);
      } catch {}
    }
  }
}

async function checkPendingAuthCompletions(profiles) {
  if (!pendingAuthTabs.size || !Array.isArray(profiles)) return;
  for (const [profileId, entry] of [...pendingAuthTabs.entries()]) {
    const p = profiles.find((x) => x.id === profileId);
    if (!p) {
      pendingAuthTabs.delete(profileId);
      continue;
    }
    const done = p.signedIn || p.auth_flow?.status === 'done';
    if (done) {
      pendingAuthTabs.delete(profileId);
      // Save recent success notice so popup shows "Connected!"
      await chrome.storage.local.set({
        lastConnected: {
          id: p.id,
          label: p.label,
          email: p.email || null,
          at: Date.now(),
        },
      });
      // If the OAuth tab landed on a local callback page, close it cleanly
      if (entry.tabId != null) {
        try {
          const tab = await chrome.tabs.get(entry.tabId);
          if (tab?.url && /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(tab.url)) {
            await chrome.tabs.remove(entry.tabId);
          }
        } catch {}
      }
    } else if (Date.now() - entry.startedAt > 10 * 60 * 1000) {
      pendingAuthTabs.delete(profileId);
    }
  }
}

async function pollHub() {
  try {
    const data = await hubFetch('/api/dashboard');
    hubOnline = true;
    lastDashboard = data;
    // A newer copy of this extension is on disk: reload once to pick it up.
    if (data.ext_version && data.ext_version !== chrome.runtime.getManifest().version) {
      const k = 'reloadedFor'; const got = await chrome.storage.local.get(k);
      if (got[k] !== data.ext_version) { await chrome.storage.local.set({ [k]: data.ext_version }); chrome.runtime.reload(); return; }
    }
    await syncTabVisuals(data.tabs || []);
    await checkPendingAuthCompletions(data.profiles || []);
    return { ok: true, online: true, data };
  } catch (e) {
    hubOnline = false;
    return { ok: false, online: false, error: e.message };
  }
}

// Re-apply overlay when a claimed tab finishes reloading
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete' && lastDashboard?.tabs) {
    syncTabVisuals(lastDashboard.tabs);
  }
});

// Keep syncing while Chrome is open
chrome.alarms.create('kapyari-poll', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'kapyari-poll') pollHub();
});
setInterval(() => {
  pollHub();
}, 2500);
pollHub();

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      // The side panel asks for the last poll's result: instant, no wait on the hub.
      if (msg.type === 'GET_CACHED') {
        const stored = await chrome.storage.local.get('lastConnected');
        if (!lastDashboard) { const res = await pollHub(); sendResponse({ ...res, lastConnected: stored.lastConnected || null }); return; }
        sendResponse({ ok: true, online: hubOnline, data: lastDashboard, lastConnected: stored.lastConnected || null });
        return;
      }

      if (msg.type === 'GET_STATE') {
        const res = await pollHub();
        const stored = await chrome.storage.local.get('lastConnected');
        sendResponse({ ...res, lastConnected: stored.lastConnected || null });
        return;
      }

      if (msg.type === 'CLEAR_NOTICE') {
        await chrome.storage.local.remove('lastConnected');
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === 'CONNECT_CHROME') {
        const out = await hubFetch('/api/chrome/connect', {
          method: 'POST',
          body: JSON.stringify({ force: Boolean(msg.force) }),
        });
        await pollHub();
        sendResponse({ ok: true, out });
        return;
      }

      if (msg.type === 'SIGN_IN_PROFILE') {
        const out = await hubFetch('/api/profiles/launch', {
          method: 'POST',
          body: JSON.stringify({ id: msg.id, mode: 'login' }),
        });
        if (out.url) {
          const tab = await chrome.tabs.create({ url: out.url, active: true });
          pendingAuthTabs.set(msg.id, { tabId: tab.id, startedAt: Date.now() });
        }
        await pollHub();
        sendResponse({ ok: true, ...out });
        return;
      }

      if (msg.type === 'ADD_AND_SIGN_IN') {
        let targetId = msg.id;
        if (!targetId) {
          const added = await hubFetch('/api/profiles/add', {
            method: 'POST',
            body: JSON.stringify({ provider: msg.provider }),
          });
          targetId = added.profile.id;
        }
        const out = await hubFetch('/api/profiles/launch', {
          method: 'POST',
          body: JSON.stringify({ id: targetId, mode: 'login' }),
        });
        if (out.url) {
          const tab = await chrome.tabs.create({ url: out.url, active: true });
          pendingAuthTabs.set(targetId, { tabId: tab.id, startedAt: Date.now() });
        }
        await pollHub();
        sendResponse({ ok: true, id: targetId, ...out });
        return;
      }

      if (msg.type === 'SUBMIT_CODE') {
        const out = await hubFetch('/api/profiles/submit-code', {
          method: 'POST',
          body: JSON.stringify({ id: msg.id, code: msg.code }),
        });
        await pollHub();
        sendResponse({ ok: true, ...out });
        return;
      }

      if (msg.type === 'REMOVE_PROFILE') {
        const out = await hubFetch('/api/profiles/remove', {
          method: 'POST',
          body: JSON.stringify({ id: msg.id }),
        });
        await pollHub();
        sendResponse({ ok: true, ...out });
        return;
      }

      if (msg.type === 'FOCUS_TAB') {
        await hubFetch('/api/call', {
          method: 'POST',
          body: JSON.stringify({ who: 'dashboard', name: 'browser_focus_tab', args: { tab_id: msg.tabId } }),
        });
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === 'RELEASE_TAB') {
        await hubFetch('/api/call', {
          method: 'POST',
          body: JSON.stringify({ who: 'dashboard', name: 'tab_release', args: { tab_id: msg.tabId } }),
        });
        await pollHub();
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === 'HUB') {
        const out = await hubFetch(msg.path, msg.body ? { method: 'POST', body: JSON.stringify(msg.body) } : {});
        sendResponse({ ok: true, ...out });
        return;
      }

      if (msg.type === 'CHAT_GET') {
        const out = await hubFetch(`/api/chat?id=${encodeURIComponent(msg.id)}`);
        sendResponse({ ok: true, ...out });
        return;
      }

      if (msg.type === 'CHAT_SEND') {
        const out = await hubFetch('/api/chat/send', {
          method: 'POST',
          body: JSON.stringify({ id: msg.id, text: msg.text }),
        });
        await pollHub();
        sendResponse(out);
        return;
      }

      if (msg.type === 'CHAT_CLEAR') {
        const out = await hubFetch('/api/chat/clear', {
          method: 'POST',
          body: JSON.stringify({ id: msg.id }),
        });
        sendResponse({ ok: true, ...out });
        return;
      }

      sendResponse({ ok: false, error: 'Unknown message' });
    } catch (e) {
      sendResponse({ ok: false, error: e.message || String(e) });
    }
  })();
  return true;
});
