(() => {
  // Soft animated glow around the edge of a page an agent is using, in the agent's colour,
  // plus a small label at the bottom. Nothing here catches clicks.
  const HOST_ID = '__kapyari_agent_overlay__';
  let lastKey = '';

  function renderOverlay(info) {
    let host = document.getElementById(HOST_ID);
    if (!info || !info.owner) {
      lastKey = '';
      if (host) {
        host.shadowRoot?.querySelector('.wrap')?.classList.add('out');
        setTimeout(() => { if (!lastKey) document.getElementById(HOST_ID)?.remove(); }, 450);
      }
      return;
    }

    const color = /^#[0-9a-f]{6}$/i.test(info.color || '') ? info.color : '#3B82F6';
    const label = String(info.label || info.owner);
    const shared = info.mode === 'shared' && info.collaborators && info.collaborators.length > 1;
    const text = shared ? `${label} + ${info.collaborators.length - 1} more are working in this tab` : `${label} is working in this tab`;
    const key = color + '|' + text;
    if (host && key === lastKey) return;
    lastKey = key;

    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;margin:0;padding:0;border:0;';
      document.documentElement.appendChild(host);
      host.attachShadow({ mode: 'open' });
    }

    host.shadowRoot.innerHTML = `
      <style>
        :host { all: initial; }
        .wrap { position: fixed; inset: 0; pointer-events: none; animation: in .5s cubic-bezier(.2,.8,.2,1) both; }
        .wrap.out { animation: out .4s ease both; }
        @keyframes in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes out { to { opacity: 0; } }
        /* Inner edge glow: wide and soft, breathing slowly. */
        .glow { position: absolute; inset: 0; box-shadow: inset 0 0 0 2px ${color}, inset 0 0 22px 4px ${color}cc, inset 0 0 70px 12px ${color}66, inset 0 0 160px 20px ${color}26; animation: breathe 2.4s ease-in-out infinite; }
        @keyframes breathe { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
        /* A thin bright line that runs round the edge. */
        .edge { position: absolute; inset: 0; padding: 1.5px; border-radius: 0;
          padding: 3px; background: conic-gradient(from var(--a, 0deg), transparent 0deg, #fff 30deg, ${color} 60deg, transparent 120deg, transparent 180deg, #ffffffcc 210deg, ${color} 240deg, transparent 300deg); filter: drop-shadow(0 0 6px ${color});
          -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
          animation: spin 3.5s linear infinite; opacity: 1; }
        @property --a { syntax: '<angle>'; inherits: false; initial-value: 0deg; }
        @keyframes spin { to { --a: 360deg; } }
        .pill { position: fixed; left: 50%; bottom: 20px; border: 1px solid ${color}88; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 9px;
          padding: 8px 14px 8px 11px; border-radius: 999px; background: rgba(12,12,15,.82); backdrop-filter: blur(14px) saturate(140%); -webkit-backdrop-filter: blur(14px) saturate(140%);
          color: #f4f4f5; box-shadow: 0 10px 30px rgba(0,0,0,.35), inset 0 0 0 1px rgba(255,255,255,.08);
          font: 500 12.5px/1 "Segoe UI Variable Text", "Segoe UI", -apple-system, system-ui, sans-serif; letter-spacing: -.005em; white-space: nowrap;
          animation: pill .6s cubic-bezier(.2,.8,.2,1) .1s both; }
        @keyframes pill { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translateX(-50%); } }
        .spin { width: 11px; height: 11px; border-radius: 50%; border: 1.25px solid ${color}40; border-top-color: ${color}; animation: rot .8s linear infinite; }
        @keyframes rot { to { transform: rotate(360deg); } }
        .brand { font-weight: 700; color: #fff; }
        .sep { width: 1px; height: 12px; background: rgba(255,255,255,.25); }
        @media (prefers-reduced-motion: reduce) { .glow, .edge, .spin { animation: none; } }
      </style>
      <div class="wrap"><div class="glow"></div><div class="edge"></div><div class="pill"><span class="spin"></span><b class="brand">AgentDock</b><span class="sep"></span><span class="t"></span></div></div>
    `;
    host.shadowRoot.querySelector('.t').textContent = text;
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'KAPYARI_OVERLAY') renderOverlay(msg.info || null);
  });
})();
