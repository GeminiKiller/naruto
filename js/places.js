/*
 * places.js: the places you can teleport to.
 *
 * Every place is drawn by code. Each one has layers that slide at different
 * speeds as you move, live weather, a foreground that passes in front of you,
 * and a "look" that relights your body to match (see cutout.js).
 */
(function (root) {
  'use strict';
  const NJ = (root.NJ = root.NJ || {});
  const { makeCanvas } = NJ.cutout;
  const TAU = Math.PI * 2;

  // The same place looks the same every time you visit.
  function seeded(a) {
    const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    next.in = (lo, hi) => lo + next() * (hi - lo);
    next.pick = list => list[Math.floor(next() * list.length)];
    return next;
  }
  const wrap = v => v - Math.floor(v);

  // The same colour with no opacity. Fading to plain "transparent" passes
  // through black and leaves grey fringes.
  function clear(color) {
    if (color[0] === '#') return `rgba(${[1, 3, 5].map(i => parseInt(color.substr(i, 2), 16)).join(',')},0)`;
    return color.replace(/[\d.]+\)$/, '0)');
  }

  /* ------------------------------------------------------------------ *
   *  Brushes. `s` is the size of the scene: { W, H, u, o } where u is the
   *  drawing unit and o is how far layers extend past each side.
   * ------------------------------------------------------------------ */
  function wash(x, s, stops, y0 = 0, y1 = s.H) {
    const g = x.createLinearGradient(0, y0, 0, y1);
    stops.forEach(([at, c]) => g.addColorStop(at, c));
    x.fillStyle = g; x.fillRect(-s.o, y0, s.W + 2 * s.o, y1 - y0);
  }
  function glow(x, cx, cy, r, color, alpha = 1) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, color); g.addColorStop(1, clear(color));
    x.save(); x.globalAlpha *= alpha; x.globalCompositeOperation = 'screen'; x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); x.restore();
  }
  function disc(x, cx, cy, r, color) { x.fillStyle = color; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill(); }

  function ridge(x, s, R, y, amp, color, step = 0.09) {
    x.beginPath(); x.moveTo(-s.o, s.H);
    let up = R() > 0.5;
    for (let px = -s.o; px <= s.W + s.o + step * s.u; px += step * s.u * R.in(0.6, 1.5)) {
      x.lineTo(px, y - (up ? R.in(0.45, 1) : R.in(0, 0.4)) * amp); up = !up;
    }
    x.lineTo(s.W + s.o, s.H); x.closePath(); x.fillStyle = color; x.fill();
  }

  // Flat-bottomed cloud in two tones, lit from (lx, ly).
  function cloud(x, R, cx, y, w, h, dark, light, lx = -0.3, ly = -0.5) {
    // Enough puffs that neighbours always overlap, shrinking to a thin tail at each end.
    const n = Math.max(7, Math.ceil(w / (h * 0.42)));
    const blobs = Array.from({ length: n + 1 }, (_, i) => {
      const k = i / n * 2 - 1;
      return [cx + k * w / 2, y - h * 0.05, h * (0.24 + 0.72 * Math.pow(1 - k * k, 0.8) * R.in(0.62, 1.1))];
    });
    const all = (dx, dy, k) => { x.beginPath(); x.rect(cx - w / 2 + dx, y - h * 0.16 + dy, w, h * 0.2); blobs.forEach(([a, b, r]) => { x.moveTo(a + dx + r * k, b + dy); x.arc(a + dx, b + dy, r * k, 0, TAU); }); };
    x.save(); x.beginPath(); x.rect(cx - w, y - h * 3, w * 2, h * 3); x.clip();
    all(0, 0, 1); x.fillStyle = dark; x.fill(); x.clip();
    all(lx * h * 0.3, ly * h * 0.3, 0.94); x.fillStyle = light; x.fill();
    x.restore();
  }
  function mist(x, s, y, h, color, alpha) {
    const g = x.createLinearGradient(0, y - h, 0, y + h);
    g.addColorStop(0, clear(color)); g.addColorStop(0.5, color); g.addColorStop(1, clear(color));
    x.save(); x.globalAlpha = alpha; x.fillStyle = g; x.fillRect(-s.o, y - h, s.W + 2 * s.o, 2 * h); x.restore();
  }
  // A clump of leaves: dark mass, lit tufts.
  function bush(x, R, cx, cy, r, dark, mid, light) {
    for (const [c, k, n, dx, dy] of [[dark, 1, 13, 0, 0], [mid, 0.72, 11, -0.12, -0.18], [light, 0.36, 9, -0.26, -0.34]]) {
      x.fillStyle = c;
      for (let i = 0; i < n; i++) {
        const a = R() * TAU, d = Math.sqrt(R()) * r * k;
        disc(x, cx + dx * r + Math.cos(a) * d, cy + dy * r + Math.sin(a) * d * 0.62, r * k * R.in(0.24, 0.46), c);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  1. Village rooftops at dusk
   * ------------------------------------------------------------------ */
  function tiledRoof(x, cx, y, w, h, c, u) {
    const side = (k, t) => { // edge of the roof at height t (0 eave, 1 ridge) for column k (-1..1)
      const half = w * (0.54 - 0.3 * Math.pow(t, 0.62)); return cx + k * half;
    };
    x.beginPath(); x.moveTo(side(-1, 0), y);
    for (let t = 0; t <= 1.001; t += 0.1) x.lineTo(side(-1, t), y - h * t);
    for (let t = 1; t >= -0.001; t -= 0.1) x.lineTo(side(1, t), y - h * t);
    x.closePath(); x.fillStyle = c.roof; x.fill();
    x.save(); x.clip();
    const n = Math.max(6, Math.round(w / (0.024 * u)));
    x.lineWidth = Math.max(1, w / n * 0.34);
    for (let i = 0; i <= n; i++) {
      const k = i / n * 2 - 1;
      x.strokeStyle = k < -0.05 ? c.lit : c.tile; x.globalAlpha = k < -0.05 ? 0.75 - 0.5 * (k + 1) : 0.8;
      x.beginPath(); for (let t = 0; t <= 1.001; t += 0.125) x.lineTo(side(k, t), y - h * t); x.stroke();
    }
    x.globalAlpha = 0.35; x.strokeStyle = c.line; x.lineWidth = Math.max(1, 0.002 * u);
    for (let t = 0.1; t < 1; t += 0.13) { x.beginPath(); x.moveTo(side(-1, t), y - h * t); x.lineTo(side(1, t), y - h * t); x.stroke(); }
    x.restore();
    // ridge cap, eave tiles, ink line
    const b = Math.max(2, h * 0.11);
    x.fillStyle = c.line; x.fillRect(side(-1, 1) - b, y - h - b, side(1, 1) - side(-1, 1) + 2 * b, b * 1.3);
    x.fillStyle = c.lit; x.fillRect(side(-1, 1) - b, y - h - b, (side(1, 1) - side(-1, 1)) * 0.6, b * 0.35);
    for (let i = 0; i <= n; i++) disc(x, side(i / n * 2 - 1, 0), y, w / n * 0.3, i < n / 2 ? c.lit : c.tile);
  }
  function house(x, R, cx, y, w, h, c, u, floor) {
    const wall = w * 0.8;
    x.fillStyle = c.wall; x.fillRect(cx - wall / 2, y - 2, wall, floor - y);
    x.fillStyle = c.shade; x.fillRect(cx + wall * 0.08, y - 2, wall * 0.42, floor - y); x.fillRect(cx - wall / 2, y - 2, wall, h * 0.16);
    const ww = wall * 0.17, wh = h * 0.42;
    for (let r = 0; r < Math.ceil((floor - y) / (wh * 1.9)) && r < 4; r++) for (let i = 0; i < 4; i++) {
      const wx = cx - wall / 2 + wall * (0.09 + i * 0.23), wy = y + h * 0.34 + r * wh * 1.9, on = R() < 0.62;
      x.fillStyle = c.line; x.fillRect(wx - 0.003 * u, wy - 0.003 * u, ww + 0.006 * u, wh + 0.006 * u);
      x.fillStyle = on ? R.pick(['#ffd98a', '#ffc25e', '#ffe9b0']) : c.shade; x.fillRect(wx, wy, ww, wh);
      x.fillStyle = c.line; x.fillRect(wx + ww / 2 - 0.0015 * u, wy, 0.003 * u, wh); x.fillRect(wx, wy + wh * 0.45, ww, 0.003 * u);
    }
    tiledRoof(x, cx, y, w, h, c, u);
  }

  const dusk = {
    id: 'dusk', name: 'Village rooftops', kanji: '夕の里',
    look: { tint: [1.04, 0.83, 0.76], lift: [0.05, 0.012, 0.045], rim: [1.0, 0.56, 0.24], sun: [-0.86, -0.42], rimSize: 0.012, paint: 1, sat: 1.12 },
    layers: [
      { depth: 0.1, paint(x, s, R) {
        const { W, H, u } = s;
        wash(x, s, [[0, '#2a1a52'], [0.26, '#6b2a6c'], [0.47, '#cf4a68'], [0.62, '#ff8a55'], [0.74, '#ffd07a'], [1, '#ffe7b0']]);
        const sx = W * 0.2, sy = H * 0.47;
        glow(x, sx, sy, 0.75 * u, 'rgba(255,190,110,.95)'); glow(x, sx, sy, 0.32 * u, 'rgba(255,240,190,.9)');
        disc(x, sx, sy, 0.125 * u, '#fff3cf');
        for (let i = 0; i < 9; i++) {
          const y = H * R.in(0.08, 0.5), k = y / H;
          cloud(x, R, R.in(-0.1, 1.1) * W, y, u * R.in(0.3, 0.85), u * R.in(0.03, 0.062), k < 0.25 ? '#5b2a70' : '#b3456f', k < 0.25 ? '#a44a80' : '#ff9d72', -0.4, 0.5);
        }
      } },
      { depth: 0.28, paint(x, s, R) {
        const { W, H, u } = s;
        ridge(x, s, R, H * 0.63, 0.13 * u, '#a3496f', 0.13); mist(x, s, H * 0.6, 0.09 * u, '#ffb27a', 0.55);
        ridge(x, s, R, H * 0.67, 0.08 * u, '#7b3866', 0.1); mist(x, s, H * 0.67, 0.07 * u, '#ff9a68', 0.5);
        const c = { roof: '#6d3264', lit: '#e47a68', tile: '#59285a', line: '#4a2150', wall: '#a34f6c', shade: '#7f3c63' };
        for (let px = -s.o; px < W + s.o; px += u * R.in(0.07, 0.13)) house(x, R, px, H * R.in(0.63, 0.71), u * R.in(0.11, 0.18), u * R.in(0.03, 0.048), c, u, H);
      } },
      { depth: 0.55, paint(x, s, R) {
        const { W, H, u } = s;
        mist(x, s, H * 0.76, 0.12 * u, '#ff9f70', 0.5);
        const c = { roof: '#45224f', lit: '#ff9466', tile: '#331940', line: '#25112f', wall: '#8c3f5e', shade: '#5f2b50' };
        for (let px = -s.o; px < W + s.o; px += u * R.in(0.24, 0.34)) house(x, R, px, H * R.in(0.77, 0.86), u * R.in(0.3, 0.4), u * R.in(0.075, 0.11), c, u, H);
        // power lines
        x.strokeStyle = '#2a1435'; x.lineCap = 'round';
        const poles = [-0.06, 0.3, 0.74, 1.09].map(k => [k * W, H * R.in(0.4, 0.5)]);
        poles.forEach(([px, py]) => {
          x.lineWidth = 0.011 * u; x.beginPath(); x.moveTo(px, py); x.lineTo(px, H); x.stroke();
          x.lineWidth = 0.007 * u; for (const d of [0.03, 0.065]) { x.beginPath(); x.moveTo(px - 0.055 * u, py + d * u); x.lineTo(px + 0.055 * u, py + d * u); x.stroke(); }
        });
        x.lineWidth = 0.0028 * u;
        for (let i = 1; i < poles.length; i++) for (const [d, e] of [[-0.05, 0.03], [0.05, 0.03], [-0.05, 0.065], [0.05, 0.065]]) {
          const [ax, ay] = poles[i - 1], [bx, by] = poles[i];
          x.beginPath(); x.moveTo(ax + d * u, ay + e * u); x.quadraticCurveTo((ax + bx) / 2 + d * u, Math.max(ay, by) + (0.1 + e) * u, bx + d * u, by + e * u); x.stroke();
        }
      } },
      { depth: 0.85, paint(x, s, R) {
        const { W, H, u } = s;
        const c = { roof: '#2b1538', lit: '#ff8552', tile: '#1f0e2a', line: '#150820', wall: '#5e2a48', shade: '#3b1a38' };
        house(x, R, W * 0.03, H * 0.86, 0.72 * u, 0.2 * u, c, u, H); house(x, R, W * 0.99, H * 0.8, 0.78 * u, 0.22 * u, c, u, H);
      } }
    ],
    front(x, s) { // the ridge you are standing behind
      const { W, H, u, o } = s;
      x.save(); x.translate(W / 2, H * 0.925); x.rotate(-0.022);
      const L = W / 2 + o + 40, y0 = -0.028 * u;
      const g = x.createLinearGradient(0, y0, 0, 0.12 * u); g.addColorStop(0, '#4a2347'); g.addColorStop(0.35, '#2a1232'); g.addColorStop(1, '#160820');
      x.fillStyle = g; x.fillRect(-L, y0, 2 * L, 0.3 * u);
      x.fillStyle = '#ff9a62'; x.fillRect(-L, y0, 2 * L, 0.006 * u);
      x.strokeStyle = 'rgba(12,4,18,.8)'; x.lineWidth = 0.004 * u;
      for (const y of [0.012, 0.034]) { x.beginPath(); x.moveTo(-L, y * u); x.lineTo(L, y * u); x.stroke(); }
      for (let px = -L; px < L; px += 0.078 * u) {
        disc(x, px, 0.075 * u, 0.034 * u, '#1b0b25'); disc(x, px - 0.002 * u, 0.073 * u, 0.028 * u, '#3a1c3d');
        x.strokeStyle = '#ff9a62'; x.lineWidth = 0.004 * u; x.beginPath(); x.arc(px, 0.075 * u, 0.031 * u, Math.PI * 1.05, Math.PI * 1.62); x.stroke();
        disc(x, px, 0.075 * u, 0.011 * u, '#1b0b25');
      }
      x.restore();
    },
    live(x, s, t) { // a string of lanterns and far-off birds
      const { W, H, u } = s, n = Math.max(5, Math.round(W / (0.2 * u)));
      const at = k => [W * (-0.05 + 1.1 * k), H * 0.045 + 0.075 * u * Math.sin(Math.PI * wrap(k * 2 - 1e-6)) + 0.004 * u * Math.sin(t * 1.3 + k * 9)];
      x.strokeStyle = '#1f0e2a'; x.lineWidth = 0.004 * u; x.beginPath(); for (let k = 0; k <= 1.001; k += 0.02) x.lineTo(...at(k)); x.stroke();
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n, [px, py] = at(k), r = 0.026 * u;
        x.save(); x.translate(px, py); x.rotate(0.1 * Math.sin(t * 1.6 + i * 1.7));
        glow(x, 0, 0.05 * u, 0.12 * u, 'rgba(255,150,60,.9)', 0.65 + 0.12 * Math.sin(t * 7 + i * 4));
        const g = x.createLinearGradient(-r, 0, r, 0); g.addColorStop(0, '#d8402f'); g.addColorStop(0.45, '#ffb35c'); g.addColorStop(1, '#b52c2b');
        x.fillStyle = g; x.beginPath(); x.ellipse(0, 0.05 * u, r, r * 1.25, 0, 0, TAU); x.fill();
        x.strokeStyle = 'rgba(80,12,20,.45)'; x.lineWidth = 0.002 * u; for (const d of [-0.5, 0, 0.5]) { x.beginPath(); x.ellipse(0, 0.05 * u + d * r, r * Math.sqrt(1 - d * d * 0.6), r * 0.16, 0, 0, Math.PI); x.stroke(); }
        x.fillStyle = '#1f0e2a'; x.fillRect(-r * 0.45, 0.05 * u - r * 1.4, r * 0.9, r * 0.28); x.fillRect(-r * 0.45, 0.05 * u + r * 1.12, r * 0.9, r * 0.28); x.fillRect(-0.001 * u, 0, 0.002 * u, 0.016 * u);
        x.restore();
      }
      x.strokeStyle = '#3a1a45'; x.lineWidth = 0.0035 * u; x.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const px = wrap(t * 0.018 + i * 0.027 + (i % 2) * 0.012) * (W + 2 * s.o) - s.o, py = H * (0.26 + 0.016 * i * (i % 2 ? 1 : -1)) + 0.01 * u * Math.sin(t + i), f = Math.sin(t * 6 + i * 1.3) * 0.009 * u, w = 0.013 * u;
        x.beginPath(); x.moveTo(px - w, py - f); x.quadraticCurveTo(px - w * 0.3, py - f * 0.4 - 0.004 * u, px, py); x.quadraticCurveTo(px + w * 0.3, py - f * 0.4 - 0.004 * u, px + w, py - f); x.stroke();
      }
    },
    air(x, s, t) { leaves(x, s, t, 12, ['#ff9b55', '#d64a4a', '#ffcf6b'], 0.05, 0.16); }
  };

  /* ------------------------------------------------------------------ *
   *  2. Bamboo grove by moonlight
   * ------------------------------------------------------------------ */
  function bamboo(x, R, px, w, H, c, lean, u) {
    const top = px + lean * H;
    const g = x.createLinearGradient(px - w / 2, 0, px + w / 2, 0);
    g.addColorStop(0, c[0]); g.addColorStop(0.62, c[1]); g.addColorStop(0.86, c[2]); g.addColorStop(1, c[0]);
    x.fillStyle = g; x.beginPath(); x.moveTo(px - w / 2, H); x.lineTo(top - w * 0.42, 0); x.lineTo(top + w * 0.42, 0); x.lineTo(px + w / 2, H); x.closePath(); x.fill();
    for (let y = H * R.in(0, 0.12); y < H; y += u * R.in(0.13, 0.2) * Math.max(0.55, w / (0.05 * u))) {
      const nx = px + lean * (H - y);
      x.fillStyle = c[0]; x.beginPath(); x.ellipse(nx, y, w * 0.55, Math.max(1.2, w * 0.1), 0, 0, TAU); x.fill();
      x.fillStyle = c[2]; x.fillRect(nx + w * 0.02, y - w * 0.13, w * 0.42, Math.max(1, w * 0.06));
    }
  }
  function spray(x, R, cx, cy, len, n, color, down = 1) { // lance-shaped leaves
    x.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (0.5 + R.in(-0.42, 0.42)) * down, l = len * R.in(0.6, 1.15), w = l * 0.09, ox = cx + R.in(-0.35, 0.35) * len, oy = cy + R.in(-0.3, 0.3) * len;
      x.save(); x.translate(ox, oy); x.rotate(a); x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l * 0.4, -w, l, 0); x.quadraticCurveTo(l * 0.4, w, 0, 0); x.fill(); x.restore();
    }
  }
  const grove = {
    id: 'grove', name: 'Bamboo grove', kanji: '竹の森',
    look: { tint: [0.5, 0.73, 0.79], lift: [0.0, 0.03, 0.045], rim: [0.62, 0.95, 0.9], sun: [0.66, -0.75], rimSize: 0.011, paint: 1, sat: 0.92 },
    layers: [
      { depth: 0.1, paint(x, s, R) {
        const { W, H, u } = s, mx = W * 0.76, my = H * 0.25;
        wash(x, s, [[0, '#04141f'], [0.45, '#0b3a44'], [0.8, '#1d6660'], [1, '#2d8371']]);
        glow(x, mx, my, 0.8 * u, 'rgba(120,220,200,.65)'); glow(x, mx, my, 0.3 * u, 'rgba(235,255,235,.7)');
        disc(x, mx, my, 0.12 * u, '#f3ffe9');
        for (const [a, b, r] of [[-0.03, -0.02, 0.026], [0.045, 0.03, 0.017], [-0.01, 0.055, 0.02], [0.035, -0.05, 0.012]]) disc(x, mx + a * u, my + b * u, r * u, 'rgba(160,205,180,.42)');
        for (let i = 0; i < 70; i++) { const w = u * R.in(0.005, 0.013); x.globalAlpha = R.in(0.2, 0.5); bamboo(x, R, R.in(-0.1, 1.1) * W, w, H, ['#0d3b42', '#155054', '#2f7d72'], R.in(-0.03, 0.03), u); }
        x.globalAlpha = 1; mist(x, s, H * 0.72, 0.26 * u, '#6fc7ae', 0.5);
      } },
      { depth: 0.35, paint(x, s, R) {
        const { W, H, u } = s;
        for (let i = 0; i < 26; i++) bamboo(x, R, (i + R.in(0.1, 0.9)) / 26 * (W + 2 * s.o) - s.o, u * R.in(0.016, 0.027), H, ['#08262d', '#14504c', '#4b9c7c'], R.in(-0.045, 0.045), u);
        for (let i = 0; i < 44; i++) spray(x, R, R.in(-0.08, 1.08) * W, H * R.in(-0.03, 0.3), u * R.in(0.05, 0.09), 7, R.pick(['#0c343a', '#13504d', '#1b665a']));
        mist(x, s, H * 0.86, 0.2 * u, '#58b39b', 0.45);
      } },
      { depth: 0.7, paint(x, s, R) {
        const { W, H, u } = s, spots = [-0.05, 0.03, 0.115, 0.2, 0.31, 0.7, 0.81, 0.885, 0.975, 1.06];
        spots.forEach(k => bamboo(x, R, (k + R.in(-0.015, 0.015)) * W, u * R.in(0.038, 0.06), H, ['#041318', '#0f3f38', '#6fbf8e'], R.in(-0.05, 0.05), u));
        spots.forEach(k => { for (let i = 0; i < 3; i++) spray(x, R, k * W + R.in(-0.05, 0.05) * u, H * R.in(-0.04, 0.2), u * R.in(0.09, 0.15), 9, R.pick(['#06232a', '#0b3a37', '#16594a'])); });
        // shafts of moonlight
        x.save(); x.globalCompositeOperation = 'screen';
        for (let i = 0; i < 6; i++) { const a = W * (0.32 + i * 0.085), w = u * R.in(0.03, 0.09); const g = x.createLinearGradient(a, 0, a - 0.35 * u, H); g.addColorStop(0, 'rgba(170,240,210,.17)'); g.addColorStop(1, 'rgba(170,240,210,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(a, 0); x.lineTo(a + w, 0); x.lineTo(a - 0.5 * u + w * 1.6, H); x.lineTo(a - 0.5 * u, H); x.fill(); }
        x.restore();
      } }
    ],
    front(x, s, R) { // ferns at your waist, leaves overhead
      const { W, H, u, o } = s;
      const g = x.createLinearGradient(0, H * 0.88, 0, H); g.addColorStop(0, 'rgba(2,14,18,0)'); g.addColorStop(1, 'rgba(2,14,18,.92)'); x.fillStyle = g; x.fillRect(-o, H * 0.86, W + 2 * o, H * 0.14);
      for (let i = 0; i < 34; i++) {
        const px = R.in(-0.08, 1.08) * W, away = Math.abs(px / W - 0.5) * 2, len = u * R.in(0.1, 0.17) * (0.55 + 0.85 * away), a = -Math.PI / 2 + R.in(-0.9, 0.9);
        x.save(); x.translate(px, H + 0.01 * u); x.rotate(a); x.strokeStyle = x.fillStyle = R.pick(['#03171c', '#062a2b', '#0d413a']); x.lineWidth = 0.003 * u;
        x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(len * 0.6, -0.02 * u, len, 0.02 * u); x.stroke();
        for (let k = 0.12; k < 1; k += 0.075) for (const d of [-1, 1]) { const l = len * 0.3 * (1 - k * 0.8); x.beginPath(); x.ellipse(len * k + l * 0.3, d * l * 0.45 - 0.02 * u * k * (1 - k) * 2, l * 0.55, l * 0.11, d * 0.9, 0, TAU); x.fill(); }
        x.restore();
      }
      for (const [cx, n] of [[0.02, 5], [0.98, 5]]) for (let i = 0; i < n; i++) spray(x, R, W * cx + R.in(-0.1, 0.1) * u, R.in(-0.03, 0.05) * u, u * R.in(0.16, 0.24), 8, '#021015');
    },
    live(x, s, t) { flies(x, s, t, 16, 0.35, 0.9, 0.6); },
    air(x, s, t) { flies(x, s, t + 40, 9, 0.5, 0.95, 1.25); leaves(x, s, t, 7, ['#4f9a72', '#8cc48a', '#2c6e58'], 0.022, 0.1); }
  };
  function flies(x, s, t, n, y0, y1, k) {
    x.save(); x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const px = s.W * wrap(0.137 * i + 0.012 * t * (i % 2 ? 1 : -1) + 0.03 * Math.sin(t * 0.5 + i)), py = s.H * (y0 + (y1 - y0) * wrap(0.618 * i)) + 0.05 * s.u * Math.sin(t * 0.7 + i * 2.1);
      const on = Math.max(0, Math.sin(t * 1.4 + i * 2.7)); if (!on) continue;
      glow(x, px, py, 0.034 * k * s.u, 'rgba(205,255,120,.9)', on); disc(x, px, py, 0.0035 * k * s.u, `rgba(250,255,210,${on})`);
    }
    x.restore();
  }

  /* ------------------------------------------------------------------ *
   *  3. Valley of falls
   * ------------------------------------------------------------------ */
  function cliff(x, s, R, x0, x1, top, bottom, c, lean = 0) { // columns of split rock
    const { u } = s; let px = x0;
    while (px < x1) {
      const w = u * R.in(0.035, 0.09), y = top(px) + R.in(-0.02, 0.03) * u, e = Math.min(x1, px + w);
      x.fillStyle = c.face; x.beginPath(); x.moveTo(px, y + 0.01 * u); x.lineTo((px + e) / 2, y - 0.008 * u); x.lineTo(e, y + 0.014 * u); x.lineTo(e + lean * u, bottom); x.lineTo(px + lean * u, bottom); x.fill();
      x.fillStyle = c.dark; x.beginPath(); x.moveTo(px + w * 0.6, y); x.lineTo(e, y + 0.014 * u); x.lineTo(e + lean * u, bottom); x.lineTo(px + w * R.in(0.45, 0.7) + lean * u, bottom); x.fill();
      x.fillStyle = c.light; x.beginPath(); x.moveTo(px, y + 0.01 * u); x.lineTo(px + w * 0.22, y); x.lineTo(px + w * R.in(0.08, 0.3), y + (bottom - y) * R.in(0.3, 0.85)); x.fill();
      x.strokeStyle = c.line; x.lineWidth = 0.0026 * u; x.globalAlpha = 0.55;
      for (let k = 0; k < 4; k++) { const yy = y + (bottom - y) * R(); x.beginPath(); x.moveTo(px + w * R.in(0, 0.3), yy); x.lineTo(px + w * R.in(0.5, 1), yy + R.in(-0.012, 0.012) * u); x.stroke(); }
      x.beginPath(); x.moveTo(px, y + 0.01 * u); x.lineTo(px + lean * u, bottom); x.stroke(); x.globalAlpha = 1; px = e;
    }
  }
  const FALL = { l: 0.6, r: 0.86, top: 0.13, foot: 0.78 }; // the big waterfall, as fractions of the picture
  const falls = {
    id: 'falls', name: 'Valley of falls', kanji: '滝の谷',
    look: { tint: [0.95, 1.02, 1.05], lift: [0.012, 0.025, 0.04], rim: [0.95, 1.0, 0.9], sun: [-0.45, -0.89], rimSize: 0.01, paint: 1, sat: 1.1 },
    layers: [
      { depth: 0.1, paint(x, s, R) {
        const { W, H, u } = s;
        wash(x, s, [[0, '#3f9fdd'], [0.4, '#93d7ee'], [0.75, '#e4f8f1'], [1, '#f6fff2']]);
        glow(x, W * 0.22, -0.02 * H, 0.7 * u, 'rgba(255,255,225,.95)');
        for (let i = 0; i < 6; i++) cloud(x, R, R.in(0, 1) * W, H * R.in(0.13, 0.4), u * R.in(0.3, 0.62), u * R.in(0.05, 0.1), '#b8e2ef', '#ffffff', -0.4, -0.7);
        ridge(x, s, R, H * 0.55, 0.2 * u, '#9cc9d6', 0.16); ridge(x, s, R, H * 0.62, 0.15 * u, '#7db4bf', 0.12); mist(x, s, H * 0.64, 0.12 * u, '#ffffff', 0.7);
      } },
      { depth: 0.38, paint(x, s, R) {
        const { W, H, u, o } = s, c = { face: '#6f97a0', dark: '#4f7683', light: '#a8c9c8', line: '#355662' };
        cliff(x, s, R, -o, W * 0.34, px => H * (0.3 + 0.32 * Math.max(0, px / W)), H * 0.86, c);
        for (let i = 0; i < 12; i++) { const px = R.in(-0.05, 0.33); bush(x, R, px * W, H * (0.3 + 0.32 * Math.max(0, px)), u * R.in(0.04, 0.075), '#2f6a4c', '#4f9558', '#93c76a'); }
        // a far, thin fall
        const g = x.createLinearGradient(0, H * 0.36, 0, H * 0.8); g.addColorStop(0, '#ffffff'); g.addColorStop(1, 'rgba(235,250,255,.75)'); x.fillStyle = g; x.beginPath(); x.moveTo(W * 0.135, H * 0.36); x.lineTo(W * 0.158, H * 0.365); x.lineTo(W * 0.172, H * 0.8); x.lineTo(W * 0.125, H * 0.8); x.fill();
        mist(x, s, H * 0.79, 0.1 * u, '#ffffff', 0.85);
      } },
      { depth: 0.6, paint(x, s, R) {
        const { W, H, u, o } = s, c = { face: '#587480', dark: '#38515e', light: '#8fb0b0', line: '#22363f' };
        const rim = k => (k > FALL.l - 0.03 && k < FALL.r + 0.01 ? FALL.top + 0.012 : 0.36 - 0.3 * Math.min(1, Math.max(0, (k - 0.44) / 0.15))); // the water has cut a notch
        cliff(x, s, R, W * 0.44, W + o + 0.1 * u, px => H * rim(px / W), H * 0.84, c);
        const g = x.createLinearGradient(W * FALL.l, 0, W * FALL.r, 0); g.addColorStop(0, '#8fd3ea'); g.addColorStop(0.3, '#e9fbff'); g.addColorStop(0.62, '#b4e4f3'); g.addColorStop(0.85, '#f4feff'); g.addColorStop(1, '#7fc4de');
        x.fillStyle = g; x.beginPath(); x.moveTo(W * FALL.l, H * FALL.top); x.quadraticCurveTo(W * (FALL.l + FALL.r) / 2, H * (FALL.top - 0.025), W * FALL.r, H * FALL.top); x.lineTo(W * (FALL.r + 0.02), H * FALL.foot); x.lineTo(W * (FALL.l - 0.02), H * FALL.foot); x.fill();
        for (let i = 0; i < 20; i++) { const k = R.pick([R.in(0.45, FALL.l - 0.02), R.in(FALL.r + 0.03, 1.08)]); bush(x, R, k * W, H * rim(k) - 0.005 * u, u * R.in(0.045, 0.09), '#1f5540', '#3b8450', '#86bf5c'); }
      } },
      { depth: 0.8, paint(x, s, R) { // pool
        const { W, H, u, o } = s, y = H * 0.77;
        const g = x.createLinearGradient(0, y, 0, H); g.addColorStop(0, '#c9eef2'); g.addColorStop(0.3, '#6fc0cf'); g.addColorStop(1, '#2b7f98'); x.fillStyle = g; x.fillRect(-o, y, W + 2 * o, H - y);
        for (let i = 0; i < 60; i++) { const k = R(); x.fillStyle = R() < 0.6 ? 'rgba(255,255,255,.5)' : 'rgba(30,100,125,.35)'; x.beginPath(); x.ellipse(R.in(-0.1, 1.1) * W, y + (H - y) * (0.1 + 0.9 * k), u * (0.02 + 0.07 * k), u * (0.0012 + 0.0032 * k), 0, 0, TAU); x.fill(); }
      } }
    ],
    front(x, s, R) { // wet rocks
      const { W, H, u, o } = s;
      const rock = (cx, w, h) => {
        const n = 9, pts = Array.from({ length: n }, (_, i) => { const k = i / (n - 1) * 2 - 1; return [cx + k * w, H + 0.02 * u - h * Math.pow(1 - k * k, 0.55) * R.in(0.8, 1.05)]; });
        x.beginPath(); x.moveTo(cx - w, H + 0.03 * u); pts.forEach(p => x.lineTo(...p)); x.lineTo(cx + w, H + 0.03 * u); x.closePath();
        const g = x.createLinearGradient(0, H - h, 0, H); g.addColorStop(0, '#5d7f88'); g.addColorStop(1, '#1d333d'); x.fillStyle = g; x.fill();
        x.save(); x.clip(); x.fillStyle = 'rgba(208,236,232,.75)'; x.beginPath(); pts.slice(1, 6).forEach(p => x.lineTo(...p)); x.lineTo(pts[4][0], pts[4][1] + h * 0.16); x.lineTo(pts[2][0], pts[2][1] + h * 0.2); x.fill(); x.fillStyle = 'rgba(12,30,40,.42)'; x.beginPath(); x.moveTo(cx + w * 0.15, H - h * 1.1); x.lineTo(cx + w, H - h); x.lineTo(cx + w, H + 1); x.lineTo(cx + w * 0.4, H + 1); x.fill(); x.restore();
        x.strokeStyle = '#13242c'; x.lineWidth = 0.004 * u; x.beginPath(); pts.forEach(p => x.lineTo(...p)); x.stroke();
      };
      rock(W * 0.5, 0.33 * u, 0.055 * u); rock(W * 0.2, 0.26 * u, 0.1 * u); rock(W * 0.83, 0.28 * u, 0.09 * u); rock(-o * 0.3, 0.3 * u, 0.19 * u); rock(W + o * 0.3, 0.3 * u, 0.17 * u);
      for (const k of [0.02, 0.09, 0.93, 0.99]) for (let i = 0; i < 16; i++) { const px = k * W + R.in(-0.05, 0.05) * u, l = R.in(0.05, 0.13) * u; x.strokeStyle = R.pick(['#1f5540', '#3b8450', '#7db956']); x.lineWidth = 0.004 * u; x.beginPath(); x.moveTo(px, H - 0.07 * u); x.quadraticCurveTo(px, H - 0.07 * u - l * 0.7, px + R.in(-0.05, 0.05) * u, H - 0.07 * u - l); x.stroke(); }
    },
    live(x, s, t, off) { // falling water, drawn where its layer is
      const { W, H, u } = s, dx = off(0.6), h = H * (FALL.foot - FALL.top);
      x.save(); x.translate(dx, 0); x.beginPath(); x.moveTo(W * FALL.l, H * FALL.top); x.lineTo(W * FALL.r, H * FALL.top); x.lineTo(W * (FALL.r + 0.02), H * FALL.foot); x.lineTo(W * (FALL.l - 0.02), H * FALL.foot); x.clip();
      x.lineCap = 'round';
      for (let i = 0; i < 90; i++) {
        const k = wrap(i * 0.7549), v = wrap(i * 0.5698 + t * (0.75 + 0.5 * wrap(i * 0.77))), y = H * FALL.top + h * (v * 1.25 - 0.15), l = u * (0.05 + 0.1 * v);
        x.strokeStyle = i % 3 ? 'rgba(255,255,255,.75)' : 'rgba(70,160,195,.45)'; x.lineWidth = u * (0.0025 + 0.004 * wrap(i * 0.29));
        const px = W * (FALL.l + (FALL.r - FALL.l) * k) + (k - 0.5) * W * 0.04 * v; x.beginPath(); x.moveTo(px, y); x.lineTo(px + (k - 0.5) * 0.012 * u, y + l); x.stroke();
      }
      x.restore();
      x.save(); x.translate(dx, 0); x.lineWidth = 0.011 * u;
      ['255,90,90', '255,180,70', '250,240,110', '110,220,130', '90,170,255', '160,120,255'].forEach((c, i) => { x.strokeStyle = `rgba(${c},.2)`; x.beginPath(); x.arc(W * 0.46, H * 0.84, (0.44 - i * 0.011) * u, Math.PI * 1.04, Math.PI * 1.9); x.stroke(); });
      for (let i = 0; i < 16; i++) { const k = wrap(i * 0.618 + t * 0.05), a = wrap(i * 0.41 + t * 0.32); glow(x, W * (FALL.l - 0.05 + (FALL.r - FALL.l + 0.1) * k), H * (FALL.foot + 0.02) - a * 0.13 * u, u * (0.08 + 0.09 * a), 'rgba(255,255,255,.95)', 0.6 * (1 - a)); }
      x.restore();
    },
    air(x, s, t) { // spray
      const { W, H, u } = s;
      for (let i = 0; i < 26; i++) { const v = wrap(i * 0.5698 + t * 0.35), px = W * wrap(i * 0.7549 - t * 0.03), py = H * (0.7 + 0.35 * v) - 0.16 * u * Math.sin(Math.PI * v); disc(x, px, py, u * (0.0015 + 0.0025 * wrap(i * 0.27)), `rgba(255,255,255,${0.75 * Math.sin(Math.PI * v)})`); }
    }
  };

  /* ------------------------------------------------------------------ *
   *  4. Snow shrine
   * ------------------------------------------------------------------ */
  function pine(x, R, px, y, h, c) {
    x.fillStyle = c.trunk; x.fillRect(px - h * 0.022, y - h * 0.12, h * 0.044, h * 0.14);
    for (let i = 0; i < 5; i++) {
      const b = y - h * (0.08 + i * 0.17), w = h * (0.25 - i * 0.041), t = b - h * 0.29;
      x.fillStyle = c.tree; x.beginPath(); x.moveTo(px, t); x.lineTo(px + w, b); x.quadraticCurveTo(px, b - h * 0.035, px - w, b); x.fill();
      x.fillStyle = c.snow; x.beginPath(); x.moveTo(px, t); x.lineTo(px + w * 0.72, b - h * 0.075); x.lineTo(px + w * 0.34, b - h * 0.11); x.lineTo(px + w * 0.05, b - h * 0.06); x.lineTo(px - w * 0.36, b - h * 0.105); x.lineTo(px - w * 0.8, b - h * 0.055); x.fill();
    }
  }
  const snow = {
    id: 'snow', name: 'Snow shrine', kanji: '雪の社',
    look: { tint: [0.92, 0.97, 1.08], lift: [0.03, 0.035, 0.06], rim: [0.9, 0.95, 1.0], sun: [0.35, -0.94], rimSize: 0.01, paint: 1, sat: 0.95 },
    layers: [
      { depth: 0.1, paint(x, s, R) {
        const { W, H, u } = s;
        wash(x, s, [[0, '#6d7fb8'], [0.4, '#a9b7dd'], [0.7, '#e3dfee'], [1, '#fbf1ee']]);
        glow(x, W * 0.66, H * 0.2, 0.6 * u, 'rgba(255,240,225,.95)'); disc(x, W * 0.66, H * 0.2, 0.055 * u, '#fffaf0');
        for (let i = 0; i < 7; i++) cloud(x, R, R.in(-0.05, 1.05) * W, H * R.in(0.08, 0.42), u * R.in(0.35, 0.8), u * R.in(0.035, 0.07), '#97a5d0', '#d9ddf0', 0.4, -0.5);
        ridge(x, s, R, H * 0.6, 0.24 * u, '#b9c3e2', 0.17); ridge(x, s, R, H * 0.66, 0.16 * u, '#cfd6ec', 0.12); mist(x, s, H * 0.66, 0.12 * u, '#ffffff', 0.7);
      } },
      { depth: 0.35, paint(x, s, R) {
        const { W, H, u, o } = s;
        for (const [y, h, n, c] of [[0.72, 0.3, 26, { trunk: '#6e7aa3', tree: '#7f8fb8', snow: '#e8ecf8' }], [0.78, 0.4, 17, { trunk: '#4c587f', tree: '#566a93', snow: '#f4f6fd' }]]) {
          for (let i = 0; i < n; i++) { const px = (i + R.in(0.1, 0.9)) / n * (W + 2 * o) - o; if (Math.abs(px / W - 0.5) > (y > 0.75 ? 0.2 : 0)) pine(x, R, px, H * y, u * h * R.in(0.7, 1.15), c); }
          mist(x, s, H * y, 0.06 * u, '#ffffff', 0.8);
        }
        x.fillStyle = '#eef1fb'; x.fillRect(-o, H * 0.77, W + 2 * o, H);
        for (let i = 0; i < 9; i++) { const k = i / 9, y = H * (0.79 + 0.21 * k), w = u * (0.16 + 0.3 * k); x.fillStyle = '#c4cde6'; x.fillRect(W / 2 - w, y, 2 * w, 0.007 * u * (1 + k)); x.fillStyle = '#ffffff'; x.fillRect(W / 2 - w, y - 0.009 * u * (1 + k), 2 * w, 0.009 * u * (1 + k)); }
      } },
      { depth: 0.62, paint(x, s, R) { // the gate frames whoever arrives
        const { W, H, u } = s, cx = W / 2, half = Math.min(0.5 * u, W * 0.36), red = '#d63a2e', dark = '#95211f', lit = '#f26a4c', ink = '#3d1218', top = H * 0.11;
        const beam = (y, w, h, curve) => { // curved upward at the ends
          const p = (a, b) => { x.beginPath(); x.moveTo(cx - w, a - curve); x.quadraticCurveTo(cx, a + curve * 0.6, cx + w, a - curve); x.lineTo(cx + w * 0.985, b - curve); x.quadraticCurveTo(cx, b + curve * 0.6, cx - w * 0.985, b - curve); x.closePath(); };
          p(y, y + h); x.fillStyle = red; x.fill(); x.strokeStyle = ink; x.lineWidth = 0.004 * u; x.stroke(); p(y + h * 0.62, y + h); x.fillStyle = dark; x.fill();
        };
        for (const d of [-1, 1]) {
          const px = cx + d * half, g = x.createLinearGradient(px - 0.045 * u, 0, px + 0.045 * u, 0); g.addColorStop(0, dark); g.addColorStop(0.45, red); g.addColorStop(0.75, lit); g.addColorStop(1, dark);
          x.fillStyle = g; x.beginPath(); x.moveTo(px - 0.036 * u - d * 0.012 * u, top + 0.05 * u); x.lineTo(px + 0.036 * u - d * 0.012 * u, top + 0.05 * u); x.lineTo(px + 0.046 * u + d * 0.012 * u, H); x.lineTo(px - 0.046 * u + d * 0.012 * u, H); x.closePath(); x.fill(); x.strokeStyle = ink; x.lineWidth = 0.004 * u; x.stroke();
          x.fillStyle = '#2a2230'; x.fillRect(px - 0.052 * u + d * 0.012 * u, H * 0.9, 0.104 * u, H * 0.1);
        }
        beam(top + 0.15 * u, half + 0.1 * u, 0.045 * u, 0); beam(top, half + 0.24 * u, 0.062 * u, 0.028 * u);
        x.fillStyle = '#26202c'; x.beginPath(); x.moveTo(cx - half - 0.28 * u, top - 0.052 * u); x.quadraticCurveTo(cx, top + 0.018 * u, cx + half + 0.28 * u, top - 0.052 * u); x.lineTo(cx + half + 0.25 * u, top - 0.018 * u); x.quadraticCurveTo(cx, top + 0.034 * u, cx - half - 0.25 * u, top - 0.018 * u); x.fill();
        x.fillStyle = '#ffffff'; x.beginPath(); x.moveTo(cx - half - 0.28 * u, top - 0.052 * u); for (let i = 0; i <= 24; i++) { const k = i / 24 * 2 - 1; x.lineTo(cx + k * (half + 0.28 * u), top - 0.018 * u - 0.034 * u * k * k - u * (0.02 + 0.014 * wrap(i * 0.618))); } x.lineTo(cx + half + 0.28 * u, top - 0.046 * u); x.quadraticCurveTo(cx, top + 0.022 * u, cx - half - 0.28 * u, top - 0.046 * u); x.fill();
        // tablet, rope and paper streamers
        x.fillStyle = ink; x.fillRect(cx - 0.042 * u, top + 0.055 * u, 0.084 * u, 0.1 * u); x.fillStyle = '#f7d36a'; x.fillRect(cx - 0.034 * u, top + 0.063 * u, 0.068 * u, 0.084 * u);
        x.fillStyle = ink; x.font = `900 ${0.052 * u}px "Dela Gothic One", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('雪', cx, top + 0.107 * u);
        x.strokeStyle = '#d9b778'; x.lineWidth = 0.015 * u; x.beginPath(); x.moveTo(cx - half, top + 0.215 * u); x.quadraticCurveTo(cx, top + 0.285 * u, cx + half, top + 0.215 * u); x.stroke();
        x.strokeStyle = 'rgba(110,75,30,.6)'; x.lineWidth = 0.003 * u; for (let k = 0.02; k < 1; k += 0.022) { const a = cx - half + 2 * half * k, b = top + 0.215 * u + 0.07 * u * 2 * k * (1 - k); x.beginPath(); x.moveTo(a - 0.005 * u, b - 0.007 * u); x.lineTo(a + 0.005 * u, b + 0.007 * u); x.stroke(); }
        for (const k of [0.14, 0.32, 0.68, 0.86]) { const a = cx - half + 2 * half * k, b = top + 0.22 * u + 0.07 * u * 2 * k * (1 - k), w = 0.024 * u; x.fillStyle = '#ffffff'; x.strokeStyle = '#8d95b5'; x.lineWidth = 0.0022 * u; for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(a + (i % 2 ? 0 : -w * 0.6), b + i * w); x.lineTo(a + (i % 2 ? w * 0.6 : 0), b + i * w); x.lineTo(a + (i % 2 ? 0 : w * 0.6), b + (i + 1.25) * w); x.lineTo(a + (i % 2 ? -w * 0.6 : 0), b + (i + 1.25) * w); x.closePath(); x.fill(); x.stroke(); } }
        // stone lanterns
        for (const d of [-1, 1]) {
          const px = cx + d * (half + 0.24 * u), y = H * 0.93, c = '#7c84a3', k = '#4a5070';
          x.fillStyle = k; x.fillRect(px - 0.028 * u, y - 0.2 * u, 0.056 * u, 0.24 * u); x.fillStyle = c; x.fillRect(px - 0.028 * u, y - 0.2 * u, 0.034 * u, 0.24 * u);
          x.fillStyle = c; x.fillRect(px - 0.055 * u, y - 0.225 * u, 0.11 * u, 0.028 * u); x.fillStyle = k; x.fillRect(px - 0.043 * u, y - 0.305 * u, 0.086 * u, 0.082 * u); x.fillStyle = '#ffd27a'; x.fillRect(px - 0.026 * u, y - 0.292 * u, 0.052 * u, 0.056 * u);
          x.fillStyle = k; x.beginPath(); x.moveTo(px - 0.085 * u, y - 0.3 * u); x.quadraticCurveTo(px - 0.03 * u, y - 0.33 * u, px, y - 0.385 * u); x.quadraticCurveTo(px + 0.03 * u, y - 0.33 * u, px + 0.085 * u, y - 0.3 * u); x.fill();
          x.fillStyle = '#ffffff'; x.beginPath(); x.moveTo(px - 0.085 * u, y - 0.303 * u); x.quadraticCurveTo(px - 0.03 * u, y - 0.352 * u, px, y - 0.4 * u); x.quadraticCurveTo(px + 0.03 * u, y - 0.352 * u, px + 0.085 * u, y - 0.303 * u); x.quadraticCurveTo(px, y - 0.345 * u, px - 0.085 * u, y - 0.303 * u); x.fill();
          glow(x, px, y - 0.264 * u, 0.2 * u, 'rgba(255,170,80,.8)');
        }
      } }
    ],
    front(x, s, R) { // a drift of snow
      const { W, H, u, o } = s;
      for (const [y, a, c0, c1, f] of [[0.925, 0.03, '#dfe5f6', '#b9c4e2', 1.1], [0.96, 0.025, '#ffffff', '#d5dcf0', 1.7]]) {
        const at = px => H * y + a * u * Math.sin(px / u * f * 3 + f * 2) - 0.05 * u * Math.pow(Math.abs(px / W - 0.5) * 2, 2);
        const g = x.createLinearGradient(0, H * (y - 0.05), 0, H); g.addColorStop(0, c0); g.addColorStop(1, c1); x.fillStyle = g;
        x.beginPath(); x.moveTo(-o, H + 1); for (let px = -o; px <= W + o; px += 0.02 * u) x.lineTo(px, at(px)); x.lineTo(W + o, H + 1); x.fill();
        for (let i = 0; i < 9; i++) { const px = R.in(-0.05, 1.05) * W; if (Math.abs(px / W - 0.5) < 0.2) continue; for (let k = 0; k < 5; k++) { const l = u * R.in(0.03, 0.08); x.strokeStyle = '#8b7a6a'; x.lineWidth = 0.0028 * u; x.beginPath(); x.moveTo(px + k * 0.004 * u, at(px) + 0.004 * u); x.quadraticCurveTo(px + k * 0.004 * u, at(px) - l * 0.6, px + R.in(-0.04, 0.05) * u, at(px) - l); x.stroke(); } }
      }
    },
    live(x, s, t) { flakes(x, s, t, 90, 0.0022, 0.05, 0.8); },
    air(x, s, t) { flakes(x, s, t + 50, 34, 0.005, 0.1, 0.95); flakes(x, s, t + 90, 7, 0.014, 0.18, 0.4); }
  };
  function flakes(x, s, t, n, r, speed, alpha) {
    x.fillStyle = `rgba(255,255,255,${alpha})`;
    x.beginPath();
    for (let i = 0; i < n; i++) {
      const v = wrap(i * 0.5698 + t * speed * (0.7 + 0.6 * wrap(i * 0.77))), px = s.W * (wrap(i * 0.7549 + t * speed * 0.35) * 1.1 - 0.05) + 0.03 * s.u * Math.sin(t * 0.9 + i * 1.9), py = s.H * (v * 1.1 - 0.05), k = r * s.u * (0.6 + 0.8 * wrap(i * 0.29));
      x.moveTo(px + k, py); x.arc(px, py, k, 0, TAU);
    }
    x.fill();
  }
  function leaves(x, s, t, n, colors, speed, wind) {
    for (let i = 0; i < n; i++) {
      const v = wrap(i * 0.5698 + t * speed * (0.7 + 0.6 * wrap(i * 0.77))), px = s.W * (wrap(i * 0.7549 + t * speed * wind * 8) * 1.2 - 0.1), py = s.H * (v * 1.15 - 0.08) + 0.03 * s.u * Math.sin(t * 1.7 + i * 2), l = s.u * (0.009 + 0.009 * wrap(i * 0.29));
      x.save(); x.translate(px, py); x.rotate(t * (0.6 + wrap(i * 0.31)) + i); x.scale(1, Math.cos(t * 2.2 + i * 1.7)); x.fillStyle = colors[i % colors.length];
      x.beginPath(); x.moveTo(-l, 0); x.quadraticCurveTo(0, -l * 0.7, l, 0); x.quadraticCurveTo(0, l * 0.7, -l, 0); x.fill(); x.restore();
    }
  }

  /* ------------------------------------------------------------------ *
   *  A place at a given size, ready to draw
   * ------------------------------------------------------------------ */
  const SLIDE = 0.05; // how far the nearest layer moves, as a share of the width

  class Scene {
    constructor(place, W, H) {
      this.place = place;
      const o = Math.ceil(W * SLIDE * 1.2);
      this.s = { W, H, u: Math.min(H, W * 1.15), o };
      const bake = (paint, seed) => {
        const l = makeCanvas(W + 2 * o, H); l.x.translate(o, 0); paint(l.x, this.s, seeded(seed)); return l.c;
      };
      this.layers = place.layers.map((l, i) => ({ depth: l.depth, c: bake(l.paint, 11 + i * 7) }));
      this.front = bake(place.front, 99);
    }
    // view: where you stand, -1 (left) to 1 (right). Near things slide the most.
    back(x, t, view = 0) {
      const { W, o } = this.s, off = d => -view * W * SLIDE * d;
      for (const l of this.layers) x.drawImage(l.c, off(l.depth) - o, 0);
      x.save(); this.place.live(x, this.s, t, off); x.restore();
    }
    over(x, t, view = 0) {
      const { W, o } = this.s;
      x.drawImage(this.front, -view * W * SLIDE * 1.2 - o, 0);
      x.save(); this.place.air(x, this.s, t); x.restore();
    }
  }

  NJ.places = { list: [dusk, grove, falls, snow], Scene };
})(window);
