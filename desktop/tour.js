/* First-run tour: speech bubbles that point at the main parts of AgentDock, one at a time.
   Shows once on first open; "Show the tour" in the account menu plays it again. */
(function () {
  const STEPS = [
    { sel: '#new-chat, [data-new-chat]', title: 'Start a chat', text: 'Ask any of your agents for help here. Ctrl N works too.' },
    { sel: '[data-menu="model"]', title: 'Pick who answers', text: 'Choose the agent, its model and how hard it thinks.' },
    { sel: '[data-menu="perm"]', title: 'Permissions', text: 'Ask first: the agent checks with you before changing files. Bypass: it just does it, so only use it when you trust the job.' },
    { prep: 'menu', sel: '#open-agents', title: 'Your agents', text: 'Sign in to Claude, ChatGPT, Grok and more. See what each has left this week.' },
    { prep: 'menu', sel: '#open-plugins', title: 'Plugins', text: 'Give agents new tools, like reading your files or using GitHub.' },
    { sel: '#brs', title: 'Browsers', text: 'Click Chrome to connect it. Agents can then open pages, click and read sites for you. When one is using it, a pill shows here with a View button.' },
    { sel: '#toggle-panel', title: 'Side panel', text: 'Live details for the chat: what the agent is doing, files it changed, and a terminal.' },
    { sel: '#open-search', title: 'Search everything', text: 'Find any chat or message. Ctrl K.' },
  ];
  let i = 0, box = null, ring = null;
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight; };
  const find = (sel) => [...document.querySelectorAll(sel)].find(vis);
  function end(done) {
    if (done) try { localStorage.setItem('kh.tourDone', '1'); } catch {}
    for (const el of [box, ring]) if (el) { el.classList.add('out'); setTimeout(() => el.remove(), 220); }
    box = ring = null;
    removeEventListener('resize', place); removeEventListener('keydown', key, true);
  }
  function key(e) { if (e.key === 'Escape') { e.preventDefault(); end(true); } else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); go(i + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); } }
  function place() {
    const st = STEPS[i], el = find(st.sel);
    if (!el || !box) return;
    const r = el.getBoundingClientRect(), pad = 6;
    Object.assign(ring.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    const bw = box.offsetWidth, bh = box.offsetHeight, gap = 14;
    // Prefer below, then above, then to the side, whichever fits.
    let side = 'below', x = r.left + r.width / 2 - bw / 2, y = r.bottom + gap;
    if (y + bh > innerHeight - 10) { side = 'above'; y = r.top - gap - bh; }
    if (y < 10) { side = r.left > innerWidth / 2 ? 'left' : 'right'; y = r.top + r.height / 2 - bh / 2; x = side === 'right' ? r.right + gap : r.left - gap - bw; }
    x = Math.max(10, Math.min(innerWidth - bw - 10, x)); y = Math.max(10, Math.min(innerHeight - bh - 10, y));
    box.dataset.side = side;
    box.style.left = x + 'px'; box.style.top = y + 'px';
    const ax = side === 'below' || side === 'above' ? Math.max(16, Math.min(bw - 16, r.left + r.width / 2 - x)) : null;
    const ay = side === 'left' || side === 'right' ? Math.max(16, Math.min(bh - 16, r.top + r.height / 2 - y)) : null;
    box.style.setProperty('--ax', ax == null ? '' : ax + 'px'); box.style.setProperty('--ay', ay == null ? '' : ay + 'px');
  }
  // Some buttons live on the sidebar's Menu tab: switch to it first.
  const prep = (st) => { if (st && st.prep === 'menu') { const b = document.querySelector('[data-stab="menu"]'); if (b && document.getElementById('side')?.dataset.tab !== 'menu') b.click(); } };
  function go(n) {
    prep(STEPS[n]);
    // Skip steps whose button isn't on screen right now.
    while (n < STEPS.length && n >= 0 && !find(STEPS[n].sel)) { n += n >= i ? 1 : -1; prep(STEPS[n]); }
    if (n >= STEPS.length) return end(true);
    if (n < 0) n = 0;
    i = n;
    const st = STEPS[i], left = STEPS.slice(i + 1).filter((s) => find(s.sel)).length;
    box.classList.remove('in'); void box.offsetWidth;
    box.innerHTML = `<b class="tb-t">${st.title}</b><p class="tb-p">${st.text}</p>
      <div class="tb-f"><span class="tb-n">${i + 1} of ${STEPS.length}</span><button class="tb-skip" type="button">Skip</button><button class="tb-next" type="button">${left ? 'Next' : 'Done'}</button></div><i class="tb-arrow"></i>`;
    box.querySelector('.tb-skip').onclick = () => end(true);
    box.querySelector('.tb-next').onclick = () => go(i + 1);
    place(); setTimeout(place, 260);
    box.classList.add('in');
  }
  window.adTour = function () {
    if (box) end(false);
    ring = document.createElement('div'); ring.className = 'tour-ring';
    box = document.createElement('div'); box.className = 'tour-box'; box.setAttribute('role', 'dialog');
    document.body.append(ring, box);
    addEventListener('resize', place); addEventListener('keydown', key, true);
    i = 0; go(0);
  };
  window.adTourMaybe = function () { try { if (!localStorage.getItem('kh.tourDone')) setTimeout(window.adTour, 900); } catch {} };
})();
