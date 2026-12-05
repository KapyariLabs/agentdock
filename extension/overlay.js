(() => {
  // While an agent uses a page: neon "snakes" race round the edge in the agent's colour, a glow pulses in
  // from the edges, and a label at the bottom shows who is in control. Nothing here catches clicks.
  const HOST_ID = '__kapyari_agent_overlay__';
  let lastKey = '';

  const okColor = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const guessProvider = (id) => (/claude/i.test(id) ? 'claude' : /codex|chatgpt|gpt/i.test(id) ? 'codex' : /grok/i.test(id) ? 'grok' : /gemini|antigravity/i.test(id) ? 'gemini' : '');

  function crewOf(info) {
    const list = Array.isArray(info.crew) && info.crew.length ? info.crew : [{ id: info.owner, short: info.label || info.owner, color: info.color }];
    return list.slice(0, 6).map((c) => ({ name: String(c.short || c.id || 'Agent'), color: okColor(c.color, '#3B82F6'), provider: c.provider || guessProvider(c.id || '') }));
  }

  // Keep the edge rectangles the size of the window.
  function fit(root) {
    const w = Math.max(10, innerWidth - 4), h = Math.max(10, innerHeight - 4);
    root.querySelectorAll('rect').forEach((r) => { r.setAttribute('width', w); r.setAttribute('height', h); });
  }
  addEventListener('resize', () => { const h = document.getElementById(HOST_ID); if (h?.shadowRoot) fit(h.shadowRoot); });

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
    const key = JSON.stringify(crew);
    if (host && key === lastKey) return;
    lastKey = key;

    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;margin:0;padding:0;border:0;';
      document.documentElement.appendChild(host);
      host.attachShadow({ mode: 'open' });
    }

    // Five snakes per lap. With several agents, each gets its own colour and they take turns round the edge.
    const SNAKES = 5, PERIOD = 1000 / SNAKES;
    const len = Math.max(20, (PERIOD * 0.45) / crew.length);
    const rings = crew.map((c, i) => {
      const off = (-i * PERIOD) / crew.length;
      return `<rect class="snake" pathLength="1000" x="2" y="2" rx="12" style="stroke:${c.color};stroke-dasharray:${len} ${PERIOD - len};--o:${off}px;--e:${off - 1000}px;filter:drop-shadow(0 0 5px ${c.color}) drop-shadow(0 0 14px ${c.color})"/>`
        + `<rect class="spark" pathLength="1000" x="2" y="2" rx="12" style="stroke-dasharray:${len * 0.3} ${PERIOD - len * 0.3};--o:${off - len * 0.7}px;--e:${off - len * 0.7 - 1000}px"/>`;
    }).join('');

    const logos = window.KAPYARI_LOGOS || {};
    const badges = crew.slice(0, 3).map((c) => `<span class="badge" style="background:${c.color}">${logos[c.provider] || `<b>${esc(c.name[0] || '?')}</b>`}</span>`).join('')
      + (crew.length > 3 ? `<span class="badge more">+${crew.length - 3}</span>` : '');
    const names = crew.length === 1 ? `<b>${esc(crew[0].name)}</b> is controlling this tab`
      : crew.length === 2 ? `<b>${esc(crew[0].name)}</b> and <b>${esc(crew[1].name)}</b> are controlling this tab`
        : `<b>${esc(crew[0].name)}</b> and ${crew.length - 1} other agents are controlling this tab`;
    const wave = (c) => `inset 0 0 26px 6px ${c}, inset 0 0 80px 26px ${c}aa, inset 0 0 200px 50px ${c}40`;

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
        @keyframes wave { 0% { opacity: 0; } 16% { opacity: .9; } 100% { opacity: 0; } }

        /* Neon snakes chasing round the edge. */
        svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
        .snake, .spark { fill: none; stroke-linecap: round; stroke-dashoffset: var(--o); animation: run 6s linear infinite; }
        .snake { stroke-width: 4; }
        .spark { stroke: #fff; stroke-width: 2; opacity: .95; }
        @keyframes run { from { stroke-dashoffset: var(--o); } to { stroke-dashoffset: var(--e); } }

        /* Who is in control. */
        .pill { position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 12px;
          padding: 7px 20px 7px 7px; border-radius: 999px; background: rgba(10,10,13,.88); backdrop-filter: blur(16px) saturate(150%); -webkit-backdrop-filter: blur(16px) saturate(150%);
          color: #d4d4da; box-shadow: 0 14px 40px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.09), 0 0 30px ${main}55;
          font: 400 15px/1.2 "Segoe UI Variable Text", "Segoe UI", -apple-system, system-ui, sans-serif; letter-spacing: -.005em; white-space: nowrap;
          animation: pill .7s cubic-bezier(.2,.8,.2,1) .15s both; }
        .pill b { color: #fff; font-weight: 650; }
        @keyframes pill { from { opacity: 0; transform: translate(-50%, 14px) scale(.96); } to { opacity: 1; transform: translateX(-50%); } }
        .badges { display: flex; align-items: center; }
        .badge { position: relative; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; color: #fff; box-shadow: 0 0 0 2.5px rgb(10,10,13); flex: none; }
        .badge + .badge { margin-left: -10px; }
        .badge svg { width: 21px; height: 21px; }
        .badge svg, .badge svg * { fill: #fff !important; }
        .badge b { font: 700 15px/1 system-ui, sans-serif; }
        .badge.more { background: #3a3a42; font: 650 12.5px/1 system-ui, sans-serif; }
        .badge:first-child::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; border: 2px solid ${main}; opacity: 0; animation: ring 1.8s ease-out infinite; }
        @keyframes ring { 0% { opacity: .9; transform: scale(.88); } 100% { opacity: 0; transform: scale(1.35); } }
        @media (prefers-reduced-motion: reduce) { .wave, .snake, .spark, .badge::after { animation: none; } .w1 { opacity: .6; } }
      </style>
      <div class="wrap">
        <div class="base"></div><div class="wave w1"></div><div class="wave w2"></div>
        <svg aria-hidden="true">${rings}</svg>
        <div class="pill"><span class="badges">${badges}</span><span>${names}</span></div>
      </div>
    `;
    fit(host.shadowRoot);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'KAPYARI_OVERLAY') renderOverlay(msg.info || null);
  });
})();
