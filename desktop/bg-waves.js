/* Background: long bendy dotted waves along the bottom (same style as kapyarilabs.com/apps/#godipedia).
   Draws into .bgfield canvas, sized to the main area, ~30 fps, pauses when the window is hidden. */
(function () {
  'use strict';
  var c = document.querySelector('[data-hero-field] canvas');
  if (!c || !c.getContext) return;
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var x = c.getContext('2d'), w = 0, h = 0, t = 0, last = 0, gap = 10;
  var dark = [[0.60, '212,166,74', 1], [0.73, '185,188,198', -1], [0.85, '255,255,255', 1]];
  var light = [[0.60, '176,124,30', 1], [0.73, '120,122,136', -1], [0.85, '36,36,44', 1]];
  var rows = dark;
  function size() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = c.clientWidth; h = c.clientHeight;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  function draw() {
    x.clearRect(0, 0, w, h);
    rows = document.documentElement.dataset.theme === 'light' ? light : dark;
    for (var r = 0; r < rows.length; r++) {
      var base = h * rows[r][0], col = rows[r][1], dir = rows[r][2];
      for (var band = 0; band < 7; band++) {
        for (var px = 0; px < w + gap; px += gap) {
          var y = base + band * 14 + Math.sin(px * 0.005 + t * dir + band * 0.5) * 38 + Math.sin(px * 0.012 - t * 0.7) * 10;
          var a = (0.5 - band * 0.06) * (0.55 + 0.45 * Math.sin(px * 0.01 + t + band));
          if (a <= 0.02) continue;
          x.fillStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')';
          x.fillRect(px, y, 1.8, 1.8);
        }
      }
    }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || now - last < 33) return;
    last = now; t += 0.012;
    draw();
  }
  if (window.ResizeObserver) new ResizeObserver(size).observe(c); else addEventListener('resize', size);
  size();
  if (!still) requestAnimationFrame(frame);
})();
