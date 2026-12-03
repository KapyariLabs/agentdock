// Kapyari Labs 3D dot-wave field
(function () {
  function initWave(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = Math.min(2, window.devicePixelRatio || 1);
    const step = 0.135;
    const gx = [], gz = [];
    let row = 0;
    for (let z = 0.65; z < 7.8; z += step * 0.87, row++) {
      const half = 1.05 * z + 0.55;
      for (let x = -half + (row % 2 ? step / 2 : 0); x <= half; x += step) {
        gx.push(x); gz.push(z);
      }
    }

    function resize() {
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);

    let t = 7, last = performance.now();
    function waves(px, pz) {
      const qx = px + 0.34 * Math.sin(pz * 0.85 + t * 0.16);
      const qz = pz + 0.34 * Math.cos(px * 0.7 - t * 0.13);
      let y = 0.085 * Math.sin(qx * 1.25 + t * 0.38 + Math.sin(qz * 0.6 + t * 0.21) * 1.3);
      y += 0.065 * Math.sin(qz * 1.6 - t * 0.45 + qx * 0.35);
      y += 0.02 * Math.sin((qx * 0.8 + qz) * 2.4 + t * 0.6);
      return y;
    }
    function smooth(a, b, x) {
      const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return k * k * (3 - 2 * k);
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now; t += dt;
      ctx.clearRect(0, 0, w, h);
      const f = w * 0.62;
      const camH = 0.92;
      const horizon = h * 0.05;
      const drift = t * 0.06;
      const dotBase = Math.max(1.2, w / 520);

      for (let i = 0; i < gx.length; i++) {
        const z = gz[i] - (drift % (step * 0.87 * 2));
        if (z < 0.62) continue;
        const x = gx[i];
        const y = waves(x, z + drift) * 1.85;
        const sx = w / 2 + (f * x) / z;
        if (sx < -8 || sx > w + 8) continue;
        const sy = horizon + (f * (camH - y)) / z * 0.48;
        if (sy < -8 || sy > h + 8) continue;

        const slope = waves(x + 0.03, z + drift) * 1.85 - y;
        const lit = Math.max(0.25, Math.min(1.4, 0.62 + slope * 18 + y * 3));
        const depthFade = (1 - smooth(5.4, 7.8, z)) * smooth(0.62, 1.05, z);
        const edge = 1 - smooth(w * 0.42, w * 0.56, Math.abs(sx - w / 2));
        const a = Math.max(0, Math.min(1, lit * depthFade * edge * 0.56));
        if (a < 0.02) continue;

        const crest = smooth(0.07, 0.25, y) * 0.88;
        const band = 0.5 + 0.5 * Math.sin(x * 0.55 - (z + drift) * 0.35 + t * 0.22);
        const hr = 0.13 + (0.66 - 0.13) * band;
        const hg = 0.83 + (0.33 - 0.83) * band;
        const hb = 0.93 + (0.97 - 0.93) * band;
        const r = Math.min(255, Math.round((0.80 + (hr - 0.80) * crest) * (1 + crest * 0.38) * 255));
        const g = Math.min(255, Math.round((0.81 + (hg - 0.81) * crest) * (1 + crest * 0.38) * 255));
        const b = Math.min(255, Math.round((0.86 + (hb - 0.86) * crest) * (1 + crest * 0.38) * 255));

        ctx.fillStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`;
        const rad = Math.max(1.1, Math.min(dotBase * 2.2, (dotBase * 1.55) / z * (0.8 + 0.35 * lit)));
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  window.KapyariWave = initWave;
})();
