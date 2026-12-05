(() => {
  // While an agent uses a page: a soft glow round the edge in the agent's colour that pulses in from the edges, and a label at the
  // bottom shows who is in control. Nothing here catches clicks.
  const HOST_ID = '__kapyari_agent_overlay__';
  let lastKey = '';

  const okColor = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const guessProvider = (id) => (/claude/i.test(id) ? 'claude' : /codex|chatgpt|gpt/i.test(id) ? 'codex' : /grok/i.test(id) ? 'grok' : /gemini|antigravity/i.test(id) ? 'gemini' : '');

  function crewOf(info) {
    const list = Array.isArray(info.crew) && info.crew.length ? info.crew : [{ id: info.owner, short: info.label || info.owner, color: info.color }];
    return list.slice(0, 6).map((c) => ({ name: String(c.short || c.id || 'Agent'), color: okColor(c.color, '#3B82F6'), provider: c.provider || guessProvider(c.id || '') }));
  }

  function renderOverlay(info) {
    let host = document.getElementById(HOST_ID);
    if (!info || !info.owner) {
      lastKey = '';
      if (host) {
        host.shadowRoot?.querySelector('.wrap')?.classList.add('out');
        setTimeout(() => { if (!lastKey) document.getElementById(HOST_ID)?.remove(); }, 500);
      }
      return;
    }

    const crew = crewOf(info);
    const main = crew[0].color, second = (crew[1] || crew[0]).color;
    const wave = (c) => `inset 0 0 18px 3px ${c}aa, inset 0 0 60px 16px ${c}66, inset 0 0 150px 32px ${c}26`;
    // Undo the page's zoom (browser zoom and any CSS zoom the site sets) so the label is always readable.
    const cssZoom = (parseFloat(getComputedStyle(document.documentElement).zoom) || 1);
    const fix = 1 / Math.max(0.25, (Number(info.zoom) || 1) * cssZoom);
    const key = JSON.stringify(crew) + fix.toFixed(3);
    if (host && key === lastKey) return;
    lastKey = key;

    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;margin:0;padding:0;border:0;';
      document.documentElement.appendChild(host);
      host.attachShadow({ mode: 'open' });
    }

    const logos = window.KAPYARI_LOGOS || {};
    // Own gradient ids per copy, or a second Gemini logo draws blank.
    let n = 0;
    const mark = (p) => { const v = logos[p] || ''; n++; return v.replace(/id="(w+)"/g, `id="$1_ov${n}"`).replace(/url(#(w+))/g, `url(#$1_ov${n})`); };
    const badges = crew.slice(0, 3).map((c) => `<span class="badge" style="--c:${c.color}">${mark(c.provider) || `<b>${esc(c.name[0] || '?')}</b>`}</span>`).join('')
      + (crew.length > 3 ? `<span class="badge more">+${crew.length - 3}</span>` : '');
    const names = crew.length === 1 ? `<b>${esc(crew[0].name)}</b> is controlling this tab`
      : crew.length === 2 ? `<b>${esc(crew[0].name)}</b> and <b>${esc(crew[1].name)}</b> are controlling this tab`
        : `<b>${esc(crew[0].name)}</b> and ${crew.length - 1} other agents are controlling this tab`;

    host.shadowRoot.innerHTML = `
      <style>
        :host { all: initial; }
        .wrap { position: fixed; inset: 0; pointer-events: none; animation: in .6s cubic-bezier(.2,.8,.2,1) both; }
        .wrap.out { animation: out .45s ease both; }
        @keyframes in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes out { to { opacity: 0; } }

        /* A steady soft edge, so it's always clear the page is taken. */
        .base { position: absolute; inset: 0; box-shadow: inset 0 0 0 1px ${main}50, inset 0 0 36px 4px ${main}3a, inset 0 0 110px 8px ${main}1c; }
        /* Pulses: waves of light that roll in from every edge, one after the other. */
        .wave { position: absolute; inset: 0; opacity: 0; animation: wave 3.2s cubic-bezier(.3,.1,.3,1) infinite; }
        .w1 { box-shadow: ${wave(main)}; }
        .w2 { box-shadow: ${wave(second)}; animation-delay: 1.6s; }
        @keyframes wave { 0% { opacity: 0; } 16% { opacity: .55; } 100% { opacity: 0; } }

        /* Who is in control. */
        .pill { position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 12px;
          padding: 7px 20px 7px 7px; border-radius: 999px; overflow: hidden; isolation: isolate; background: transparent; backdrop-filter: blur(16px) saturate(150%); -webkit-backdrop-filter: blur(16px) saturate(150%);
          color: #d4d4da; box-shadow: 0 14px 40px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.09), 0 0 30px ${main}55;
          font: 400 15px/1.2 "Segoe UI Variable Text", "Segoe UI", -apple-system, system-ui, sans-serif; letter-spacing: -.005em; white-space: nowrap;
          animation: pill .7s cubic-bezier(.2,.8,.2,1) .15s both; zoom: ${fix.toFixed(3)}; }
        /* A light that runs round the edge of the label. */
        .pill::before { content: ''; position: absolute; left: 50%; top: 50%; width: 140%; aspect-ratio: 1; z-index: -2;
          background: conic-gradient(from 0deg, transparent 0 58%, ${second}00 60%, ${second} 76%, ${main} 88%, #fff 93%, transparent 95%);
          transform: translate(-50%, -50%); animation: spin 3s linear infinite; }
        .pill::after { content: ''; position: absolute; inset: 2px; border-radius: 999px; z-index: -1; background: rgba(10,10,13,.93); }
        @keyframes spin { to { transform: translate(-50%, -50%) rotate(360deg); } }
        .pill b { color: #fff; font-weight: 650; }
        @keyframes pill { from { opacity: 0; transform: translate(-50%, 14px) scale(.96); } to { opacity: 1; transform: translateX(-50%); } }
        .badges { display: flex; align-items: center; }
        .badge { position: relative; box-sizing: border-box; width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; overflow: hidden; color: #fff; background: #1f1f23; box-shadow: 0 0 0 2px rgb(10,10,13), 0 0 0 3.5px var(--c); flex: none; }
        .badge + .badge { margin-left: -8px; }
        .badge svg { display: block; width: 20px; height: 20px; max-width: 20px; max-height: 20px; margin: 0; flex: none; }
        .badge b { font: 700 15px/1 system-ui, sans-serif; }
        .badge.more { background: #3a3a42; font: 650 12.5px/1 system-ui, sans-serif; }
        @media (prefers-reduced-motion: reduce) { .wrap, .pill, .pill::before, .wave { animation: none; } .w1 { opacity: .4; } }
      </style>
      <div class="wrap">
        <div class="base"></div><div class="wave w1"></div><div class="wave w2"></div>
        <div class="pill"><span class="badges">${badges}</span><span>${names}</span></div>
      </div>
    `;
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'KAPYARI_OVERLAY') renderOverlay(msg.info || null);
  });
})();
