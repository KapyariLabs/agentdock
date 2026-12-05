// "Chat" mode: talk to ChatGPT (and website agents) through their own websites: in AgentDock's hidden chat pages
// when the app is open (no Chrome needed), else in a background tab of the user's Chrome.
// Useful when the coding app's allowance is used up (ChatGPT's website can still make pictures).
// Each AgentDock chat keeps its own tab and conversation link, so follow-ups land in the same web chat.

export const SITES = {
  codex: {
    name: 'ChatGPT',
    home: 'https://chatgpt.com/',
    composer: '#prompt-textarea, div[contenteditable="true"]',
    // ChatGPT's late-2026 layout marks turns with data-conversation-role; older one with data-message-author-role.
    reply: '[data-conversation-role="assistant"], [data-message-author-role="assistant"]',
    turn: 'article, [data-testid^="conversation-turn"], [data-conversation-role="assistant"]',
    gallery: '[data-testid="generated-image-gallery"]',
    // Dec 2026 layout: each [data-turn-key] holds your message and the answer; the answer is the block after yours.
    turns: '[data-turn-key]', turnState: '[data-talvt-turn-state]',
    busy: '[data-testid="stop-button"], button[aria-label*="Stop"]',
    send: '[data-testid="send-button"], button[aria-label*="Send"]',
  },
  claude: {
    name: 'Claude',
    home: 'https://claude.ai/new',
    composer: 'div[contenteditable="true"].ProseMirror, div[contenteditable="true"]',
    reply: '.font-claude-response, .font-claude-message, [data-testid="assistant-message"]',
    turn: '[data-test-render-count], div',
    busy: '[data-is-streaming="true"], button[aria-label*="Stop"]',
    send: 'button[aria-label*="Send"]',
  },
  // Free websites added from "Add an agent". Best-effort page reading; they change their pages often.
  'web-gemini': { name: 'Gemini', home: 'https://gemini.google.com/app', composer: 'rich-textarea .ql-editor, div[contenteditable="true"]', reply: 'message-content, .model-response-text', turn: 'model-response, .conversation-container', busy: 'button[aria-label*="Stop"]', send: 'button[aria-label*="Send"]' },
  'web-deepseek': { name: 'DeepSeek', home: 'https://chat.deepseek.com/', composer: 'textarea', reply: '.ds-markdown', turn: 'div', busy: '[class*="stop"], div[role="button"][aria-label*="Stop"]', send: null },
  'web-grok': { name: 'Grok', home: 'https://grok.com/', composer: 'textarea, div[contenteditable="true"]', reply: '.response-content-markdown', turn: '[id^="response-"], .message-bubble', busy: 'button[aria-label*="Stop"]', send: 'button[type="submit"], button[aria-label*="Submit"]' },
  'web-perplexity': { name: 'Perplexity', home: 'https://www.perplexity.ai/', composer: '#ask-input, textarea, div[contenteditable="true"]', reply: '.prose', turn: 'div', busy: 'button[aria-label*="Stop"]', send: 'button[aria-label*="Submit"], button[data-testid="submit-button"]' },
  'web-mistral': { name: 'Le Chat', home: 'https://chat.mistral.ai/chat', composer: 'textarea, div[contenteditable="true"]', reply: '[data-message-author-role="assistant"] .prose, [data-message-author-role="assistant"]', turn: '[data-message-author-role="assistant"]', busy: 'button[aria-label*="Stop"]', send: 'button[type="submit"], button[aria-label*="Send"]' },
  'web-copilot': { name: 'Copilot', home: 'https://copilot.microsoft.com/', composer: 'textarea#userInput, textarea', reply: '[data-content="ai-message"]', turn: '[data-content="ai-message"]', busy: 'button[aria-label*="Stop"], button[data-testid="stop-button"]', send: 'button[aria-label*="Submit"], button[data-testid="submit-button"]' },
  'web-qwen': { name: 'Qwen', home: 'https://chat.qwen.ai/', composer: 'textarea#chat-input, textarea', reply: '.response-message-content, .markdown-content-container', turn: '.chat-response-message, div', busy: '.stop-button, button[aria-label*="Stop"]', send: '#send-message-button, button[aria-label*="Send"]' },
  'web-kimi': { name: 'Kimi', home: 'https://www.kimi.com/', composer: 'div[contenteditable="true"], textarea', reply: '.segment-assistant .markdown, .markdown-container', turn: '.segment-assistant, div', busy: '.send-button-container.stop, button[aria-label*="Stop"]', send: '.send-button-container, button[aria-label*="Send"]' },
  'web-huggingchat': { name: 'HuggingChat', home: 'https://huggingface.co/chat/', composer: 'textarea', reply: '[data-message-role="assistant"] .prose, .prose', turn: '[data-message-role="assistant"], div', busy: 'button[aria-label*="Stop"], button[name="stop"]', send: 'button[aria-label*="Send"], button[name="submit"]' },
};

export const webChatSites = Object.keys(SITES);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;

// Reads the page: how many replies, whether it's still writing, the last reply's text and pictures.
export const readExpr = (s) => `(() => {
  // Dec 2026 ChatGPT: the role marker is a hidden "ChatGPT said:" heading; the answer is the block after it.
  let replies = [...document.querySelectorAll(${J(s.reply)})].map((r) => (/^H[1-6]$/.test(r.tagName) || r.classList.contains('sr-only')) ? (r.nextElementSibling || r.parentElement) : r).filter(Boolean);
  let last = replies.at(-1);
  let turn = last ? (last.closest(${J(s.turn)}) || last.parentElement) : null;
  let turnBusy = false;
  ${s.turns ? `const ts = [...document.querySelectorAll(${J(s.turns)})];
  if (ts.length && !replies.length) {
    const ans = ts.map((t) => { const u = t.querySelector('[data-conversation-role="user"]'); return u?.parentElement?.nextElementSibling || null; });
    replies = ans.filter((a) => a && (a.innerText.trim() || a.querySelector('img')));
    last = replies.at(-1) || null; turn = last;
    const st = ts.at(-1).querySelector(${J(s.turnState || '[x-none]')});
    turnBusy = Boolean(st && st.getAttribute('data-talvt-turn-state') !== 'complete');
  }` : ''}
  const big = (i) => (i.naturalWidth || i.width) >= 200;
  let imgs = turn ? [...turn.querySelectorAll('img')].filter(big).map((i) => i.currentSrc || i.src) : [];
  ${s.gallery ? `if (!imgs.length) { const g = [...document.querySelectorAll(${J(s.gallery)})].at(-1); if (g) imgs = [...g.querySelectorAll('img')].filter(big).map((i) => i.currentSrc || i.src); }` : ''}
  const busy = turnBusy || Boolean(document.querySelector(${J(s.busy)}));
  const text = last ? last.innerText.split(String.fromCharCode(10)).filter((l) => !/^(worked|thought) for /i.test(l.trim()) && !/^(edit|copy|share)$/i.test(l.trim()) && !/^(chatgpt|you) said:?$/i.test(l.trim())).join(String.fromCharCode(10)).trim() : '';
  const login = /\\/(auth|login)/.test(location.pathname) || Boolean(document.querySelector('a[href*="login"], button[data-testid="login-button"]')) && !document.querySelector(${J(s.composer)});
  return { count: replies.length, busy, text, imgs: [...new Set(imgs)], url: location.href, login, ready: Boolean(document.querySelector(${J(s.composer)})) };
})()`;

// AgentDock's shell keeps hidden pages marked window.__adChat; each runs one chat at a time.
const busySlots = new Set();
async function chatSlots(cdp) {
  const { targetInfos = [] } = await cdp.send('Target.getTargets');
  const out = [];
  for (const t of targetInfos.filter((x) => x.type === 'page')) {
    try { if (await cdp.evalInTab(t.targetId, 'window.__adChat || 0')) out.push(t.targetId); } catch {}
  }
  return out;
}
// Target ids of AgentDock's hidden chat pages, so agents don't see or use them as normal tabs.
export async function chatPageIds(cdp) {
  try { await cdp.connect(false, true); return await chatSlots(cdp); } catch { return []; }
}
export async function builtinChatReady(cdp) {
  try { await cdp.connect(false, true); return (await chatSlots(cdp)).length > 0; } catch { return false; }
}

export async function runWebChat(cdp, { provider, tab = null, url = '', prompt, images = [], onStep = () => {}, onTab = () => {}, isStopped = () => false, builtin = false }) {
  const s = SITES[provider];
  if (!s) throw new Error('This agent can\'t chat through a website.');
  if (builtin) return runInSlot(cdp, s, { tab, url, prompt, images, onStep, onTab, isStopped });
  if (!cdp.isConnected()) {
    try { await cdp.connect(false, true); } catch {}
    if (!cdp.isConnected()) throw new Error('Chat mode uses your Chrome, and Chrome isn\'t linked. Open Chrome, then press Link Chrome in AgentDock.');
  }

  // Reuse this chat's tab if it's still open, else open the saved conversation (or a new one) in the background.
  let tabId = tab;
  try { if (tabId) await cdp.evalInTab(tabId, '1'); } catch { tabId = null; }
  if (!tabId) {
    const res = await cdp.send('Target.createTarget', { url: url || s.home, background: true });
    tabId = cdp.shortIdFor(res.targetId);
    onTab(tabId, res.targetId);
  }
  onStep(`Opening ${s.name} in Chrome`);
  return talk(cdp, s, tabId, { prompt, images, onStep, isStopped, where: 'Chrome' });
}

async function runInSlot(cdp, s, { tab, url, prompt, images, onStep, onTab, isStopped }) {
  let slot = null;
  for (let i = 0; !slot; i++) {
    const all = await chatSlots(cdp);
    if (!all.length) throw new Error('AgentDock\'s chat pages are not ready. Reopen AgentDock, then send again.');
    slot = tab && all.includes(tab) && !busySlots.has(tab) ? tab : all.find((x) => !busySlots.has(x)) || null;
    if (!slot) {
      if (isStopped()) throw new Error('Stopped.');
      if (i === 0) onStep('Waiting for a free chat page');
      if (i > 600) throw new Error('Every chat page stayed busy. Send again in a moment.');
      await sleep(1000);
    }
  }
  busySlots.add(slot);
  try {
    onTab(slot, slot);
    onStep(`Opening ${s.name}`);
    const want = url || s.home;
    const here = await cdp.evalInTab(slot, 'location.href').catch(() => '');
    if (!url || here !== url) {
      await cdp.evalInTab(slot, `location.href = ${J(want)}; 1`).catch(() => {});
      await sleep(1200);
    }
    return await talk(cdp, s, slot, { prompt, images, onStep, isStopped, where: 'AgentDock' });
  } finally {
    busySlots.delete(slot);
  }
}

async function talk(cdp, s, tabId, { prompt, images, onStep, isStopped, where }) {
  const inChrome = where === 'Chrome';
  let page = null;
  for (let i = 0; i < 40; i++) {
    if (isStopped()) throw new Error('Stopped.');
    await sleep(750);
    try { page = await cdp.evalInTab(tabId, readExpr(s)); } catch { page = null; }
    if (page?.ready) break;
    if (page?.login && i > 6) throw new Error(inChrome ? `${s.name} isn't signed in in Chrome. Sign in at ${s.home} in Chrome, then send again.` : `${s.name} isn't signed in inside AgentDock. Open the Browser panel, sign in at ${s.home} (or import from Chrome), then send again.`);
  }
  if (!page?.ready) throw new Error(`${s.name} didn't load in ${where}. Send again in a moment.`);
  // An old conversation draws its messages after the box appears: wait until the count settles,
  // or an old answer looks like a new one.
  for (let i = 0, same = 0, n = page.count; i < 16 && same < 3; i++) {
    if (isStopped()) throw new Error('Stopped.');
    await sleep(600);
    try { page = await cdp.evalInTab(tabId, readExpr(s)); } catch { continue; }
    if (page.count === n) same++; else { same = 0; n = page.count; }
  }
  const before = page.count;
  const beforeText = page.text;

  if (images.length) {
    onStep(`Attaching ${images.length === 1 ? 'a picture' : images.length + ' pictures'}`);
    await cdp.uploadFile(tabId, { selector: 'input[type="file"]', paths: images });
    await sleep(2500);
  }

  onStep(`Sending to ${s.name}`);
  await cdp.evalInTab(tabId, `(() => { const el = document.querySelector(${J(s.composer)}); el.focus(); return true; })()`);
  const { sessionId } = await cdp.attach(tabId);
  await cdp.send('Input.insertText', { text: String(prompt) }, sessionId);
  await sleep(400);
  // Wait for the send button to be ready (pictures still uploading keep it greyed out).
  const tries = s.send ? 30 : 0;
  for (let i = 0; i <= tries; i++) {
    const ok = s.send && await cdp.evalInTab(tabId, `(() => { const b = document.querySelector(${J(s.send)}); if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') { b.click(); return true; } return false; })()`).catch(() => false);
    if (ok) break;
    if (i === tries) { await cdp.pressKey(tabId, 'Enter'); break; }
    await sleep(500);
  }
  onStep(`${s.name} is writing`);

  // Wait until a new reply appears and stops changing.
  let lastText = '', still = 0, idleSince = Date.now(), saidPic = false;
  const started = Date.now();
  while (true) {
    if (isStopped()) {
      await cdp.evalInTab(tabId, `document.querySelector(${J(s.busy)})?.click()`).catch(() => {});
      throw new Error('Stopped.');
    }
    await sleep(1500);
    try { page = await cdp.evalInTab(tabId, readExpr(s)); } catch { continue; }
    // Some sites style your own message the same way; never take our own words back as the reply.
    const fresh = page.count > before && page.text.trim() !== String(prompt).trim() && !(page.count === before + 1 && before > 0 && page.text === beforeText && page.busy);
    if (page.text !== lastText) { lastText = page.text; still = 0; idleSince = Date.now(); } else still++;
    if (fresh && !saidPic && /creating image|generating image|making (your|an) image/i.test(page.text)) { onStep('Making the picture'); saidPic = true; }
    const making = (/creating image|generating image/i.test(page.text) || /^(thinking|thought for[^\n]*)$/i.test(page.text)) && !page.imgs.length;
    if (fresh && !page.busy && !making && page.text && still >= 2) break;
    if (fresh && !page.busy && page.imgs.length && still >= 2) break;
    if (Date.now() - idleSince > 10 * 60_000) throw new Error(`${s.name} stopped answering. Send again to retry.`);
    if (Date.now() - started > 60 * 60_000) throw new Error(`${s.name} took over an hour. Send again to retry.`);
  }

  // Pull any pictures out of the page so they show in AgentDock.
  const pics = [];
  for (const src of page.imgs.slice(0, 6)) {
    const data = await cdp.evalInTab(tabId, `fetch(${J(src)}, { credentials: 'include' }).then((r) => r.blob()).then((b) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); })).catch(() => '')`).catch(() => '');
    if (/^data:image\//.test(data || '')) pics.push(data);
  }
  return { reply: page.text || (pics.length ? '' : '(No text reply)'), url: page.url, tab: tabId, pictures: pics };
}
