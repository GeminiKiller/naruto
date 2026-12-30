/*
 * effects.js: everything that happens on the stage.
 *
 * Show draws one frame from the state of the world the app hands it:
 *   { frame, person, matte, room, palms, eyes, held, charge, at, fresh }
 * frame   mirrored camera picture          person  the same, only the person
 * matte   person mask, box and mouth       room    what is behind the person
 * palms   { L, R } hands with a power      held    seal being made right now
 * eyes    from the face tracker, or null
 * All motion is timed in seconds, so it looks the same at any frame rate.
 */
(function (root) {
  'use strict';
  const NJ = (root.NJ = root.NJ || {});
  const { makeCanvas } = NJ.cutout;
  const { clamp } = NJ.seals;

  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
  const quick = t => 1 - Math.pow(1 - clamp(t), 3);
  const hash = i => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const INK = '#15131c';

  /* ------------------------------------------------------------------ *
   *  Shared brushes
   * ------------------------------------------------------------------ */

  // Cel-painted smoke: one lumpy mass in three flat tones, lit from the top left.
  function makePuff(seed, [line, shade, mid, lit]) {
    const { c, x } = makeCanvas(256, 256), lobes = [[128, 132, 62]];
    for (let i = 0; i < 9; i++) { const a = (i + hash(seed + i) * 0.7) / 9 * TAU, d = 48 + 16 * hash(seed + i + 50); lobes.push([128 + Math.cos(a) * d, 130 + Math.sin(a) * d * 0.88, 25 + 19 * hash(seed + i + 90)]); }
    const mass = (color, k, dx, dy, from = 0) => { x.fillStyle = color; x.beginPath(); lobes.slice(from).forEach(([cx, cy, r]) => { x.moveTo(cx + dx * r + r * k, cy + dy * r); x.arc(cx + dx * r, cy + dy * r, r * k, 0, TAU); }); x.fill(); };
    mass(line, 1.07, 0, 0); mass(shade, 1, 0, 0); x.globalCompositeOperation = 'source-atop';
    mass(mid, 0.86, -0.14, -0.18); mass(lit, 0.6, -0.3, -0.36);
    return c;
  }

  function light(x, cx, cy, r, rgb, alpha) {
    if (r <= 0 || alpha <= 0) return;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(0.4, `rgba(${rgb},${alpha * 0.38})`); g.addColorStop(1, `rgba(${rgb},0)`);
    x.save(); x.globalCompositeOperation = 'screen'; x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2); x.restore();
  }

  // Relights the whole picture from one spot by multiplying colours into it.
  function tone(x, W, H, cx, cy, r, stops, power) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const [at, c] of stops) g.addColorStop(at, `rgb(${c.map(v => Math.round(255 + (v - 255) * power)).join(',')})`);
    x.save(); x.globalCompositeOperation = 'multiply'; x.fillStyle = g; x.fillRect(0, 0, W, H); x.restore();
  }

  function bolt(x, x0, y0, x1, y1, w, rgb, rough = 0.2) {
    let pts = [[x0, y0], [x1, y1]];
    const l = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
    for (let step = l * rough; pts.length < 40; step *= 0.55) {
      const next = [pts[0]];
      for (let i = 1; i < pts.length; i++) { const k = rnd(-step, step), [a, b] = [pts[i - 1], pts[i]]; next.push([(a[0] + b[0]) / 2 + nx * k, (a[1] + b[1]) / 2 + ny * k], b); }
      pts = next;
    }
    x.save(); x.globalCompositeOperation = 'lighter'; x.lineCap = x.lineJoin = 'round';
    for (const [k, c] of [[7, `rgba(${rgb},.16)`], [2.6, `rgba(${rgb},.6)`], [1, 'rgba(255,255,255,.95)']]) {
      x.lineWidth = w * k; x.strokeStyle = c; x.beginPath(); pts.forEach(p => x.lineTo(...p)); x.stroke();
    }
    x.restore();
  }

  // Manga focus lines racing toward (cx, cy).
  function focusLines(x, W, H, cx, cy, inner, alpha, color, seed) {
    x.save(); x.fillStyle = color; x.globalAlpha = alpha; x.beginPath();
    const n = 92, far = Math.hypot(W, H);
    for (let i = 0; i < n; i++) {
      const a = (i + hash(seed + i) * 0.9) / n * TAU, w = 0.003 + 0.019 * Math.pow(hash(seed + i + 200), 2), r = inner * (0.85 + 0.75 * hash(seed + i + 400));
      x.moveTo(cx + Math.cos(a) * r * 1.25, cy + Math.sin(a) * r); x.lineTo(cx + Math.cos(a - w) * far, cy + Math.sin(a - w) * far); x.lineTo(cx + Math.cos(a + w) * far, cy + Math.sin(a + w) * far); x.closePath();
    }
    x.fill(); x.restore();
  }

  /* ------------------------------------------------------------------ *
   *  Lettered sound effects
   * ------------------------------------------------------------------ */
  class Lettering {
    constructor(text, px, py, size, color, { tilt = -0.14, life = 0.9, wait = 0, column = false } = {}) {
      Object.assign(this, { text: [...text], px, py, size, color, tilt, life, column, t: -wait, seed: Math.random() * 99 });
    }
    draw(x, dt) {
      this.t += dt;
      if (this.t < 0) return true;
      const { t, life, size: s, seed } = this, left = life - t;
      if (left <= 0) return false;
      const pop = t < 0.1 ? 1.9 - 0.9 * quick(t / 0.1) : 1 + 0.03 * Math.sin(t * 60) * clamp(1 - t * 3);
      x.save(); x.translate(this.px, this.py); x.rotate(this.tilt); x.scale(pop, pop); x.globalAlpha = clamp(left / 0.16);
      x.font = `400 ${s}px "Dela Gothic One", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
      const glyphs = this.text.map((ch, i) => { const k = 0.84 + 0.36 * hash(seed + i); return { ch, k, w: x.measureText(ch).width * k * 1.02, a: 0.22 * (hash(seed + i + 30) - 0.5), y: 0.16 * s * (hash(seed + i + 60) - 0.5) }; });
      const all = glyphs.reduce((n, g) => n + (this.column ? s * g.k : g.w), 0);
      for (const layer of [0, 1, 2]) {
        let at = -all / 2;
        for (const g of glyphs) {
          const step = this.column ? s * g.k : g.w;
          x.save(); this.column ? x.translate(g.y, at + step / 2) : x.translate(at + step / 2, g.y); x.rotate(g.a); x.scale(g.k, g.k);
          if (layer === 0) { x.strokeStyle = INK; x.lineWidth = s * 0.3; x.strokeText(g.ch, 0, 0); }
          else if (layer === 1) { x.strokeStyle = '#fff'; x.lineWidth = s * 0.15; x.strokeText(g.ch, 0, 0); }
          else { x.fillStyle = this.color; x.fillText(g.ch, 0, 0); }
          x.restore(); at += step;
        }
      }
      x.restore();
      return true;
    }
  }

  /* ------------------------------------------------------------------ *
   *  Shadow clones
   * ------------------------------------------------------------------ */

  // The last second of the person, so each clone can lag by a different amount. What you were
  // casting is kept with every picture. It is drawn once and stamped on each clone that casts
  // it too, which costs far less than casting it seven times.
  class Memory {
    constructor(slots) { this.slots = slots; this.list = []; this.n = 0; }
    clear() { this.n = 0; this.coolDown(); }
    push(src, shape) {
      const k = Math.min(1, 960 / Math.max(src.width, src.height)), w = Math.round(src.width * k), h = Math.round(src.height * k), i = this.n % this.slots;
      let s = this.list[i];
      if (!s || s.w !== w || s.h !== h) { s = this.list[i] = makeCanvas(w, h); s.shape = makeCanvas(shape.width >> 2, shape.height >> 2); }
      s.x.globalCompositeOperation = s.shape.x.globalCompositeOperation = 'copy';
      s.x.drawImage(src, 0, 0, w, h); s.shape.x.drawImage(shape, 0, 0, s.shape.w, s.shape.h); this.n++; // the tiny silhouette makes a soft shadow
      s.x.globalCompositeOperation = 'source-over'; s.orbs = []; s.fire = null;
      return s;
    }
    // The flames of this moment. box: the part of the picture they fill, [left, top, right].
    burn(src, box) {
      const s = this.back(0); if (!s || s.fire) return;
      const w = Math.round(src.width * 0.75), h = Math.round(src.height * 0.75);
      if (!s.flames || s.flames.w !== w || s.flames.h !== h) s.flames = makeCanvas(w, h);
      const { x } = s.flames; x.globalCompositeOperation = 'copy'; x.drawImage(src, 0, 0, w, h);
      if (box[0] < 0 || box[2] > 1) { // where the camera's picture ends, a clone's fire must not
        const g = x.createLinearGradient(0, 0, w, 0); [[0, 0], [0.09, 1], [0.91, 1], [1, 0]].forEach(([at, a]) => g.addColorStop(at, `rgba(0,0,0,${a})`));
        x.globalCompositeOperation = 'destination-in'; x.fillStyle = g; x.fillRect(0, 0, w, h);
      }
      s.fire = box.map(v => clamp(v));
    }
    coolDown() { for (const s of this.list) s.flames = s.fire = null; }
    back(age) {
      const have = Math.min(this.n, this.slots);
      return have ? this.list[(this.n - 1 - Math.min(have - 1, Math.max(0, Math.round(age)))) % this.slots] : null;
    }
  }

  // Where clones stand: sideways offset, size, lift, lag in frames, mirrored.
  // Listed back to front.
  const CROWD = [
    { x: -0.5, k: 0.6, up: 0.15, lag: 13, flip: true }, { x: 0.5, k: 0.61, up: 0.14, lag: 9, flip: false },
    { x: -0.215, k: 0.64, up: 0.2, lag: 6, flip: false }, { x: 0.215, k: 0.63, up: 0.21, lag: 15, flip: true },
    { x: 0.365, k: 0.83, up: 0.03, lag: 4, flip: true }, { x: -0.365, k: 0.84, up: 0.02, lag: 8, flip: false }
  ];
  const ARRIVE = [3, 2, 4, 5, 1, 0]; // the nearest ones pop up first

  class Clones {
    constructor(show, w) {
      const box = w.matte.box, spread = show.W < show.H ? 1.3 : 1;
      this.t = 0; this.life = 9.5;
      this.list = CROWD.map((c, i) => {
        // Keep the crowd in the picture when you stand off to one side.
        let cx = box.cx + c.x * spread;
        if (cx < -0.08 || cx > 1.08) cx = box.cx - c.x * spread * 0.62;
        return { ...c, cx, from: box.cx, near: ARRIVE[i], on: 0.04 + ARRIVE[i] * 0.13, here: false, gone: false, sway: rnd(0, TAU) };
      });
    }

    update(dt, show, w) {
      this.t += dt;
      // They stay for as long as there is something to cast with you.
      if (this.t < this.life && (show.joined || w.charge > 0)) this.life = Math.max(this.life, Math.min(this.t + 1.3, 25));
      for (const c of this.list) {
        c.off = this.life + (5 - c.near) * 0.1;
        const px = c.cx * show.W, py = show.H * (1 - c.up - 0.4 * c.k), s = show.U * c.k;
        if (!c.here && this.t >= c.on) {
          c.here = true; show.poof(px, py, s * 0.52);
          show.sound.play('poof', { side: (c.cx - 0.5) * 1.7, level: 0.55 + 0.45 * c.k, size: 0.8 + 0.4 * c.k });
          if (c.k > 0.8 || c.up > 0.2) show.say('ボンッ', c.cx, 1 - c.up - 0.78 * c.k, 0.085 * (0.6 + 0.5 * c.k), '#ff7a1a', { tilt: rnd(-0.25, 0.2), life: 0.65 });
        }
        if (!c.gone && this.t >= c.off) { c.gone = true; show.poof(px, py, s * 0.46, 0.8); show.sound.play('poof', { side: (c.cx - 0.5) * 1.7, level: 0.5, size: 0.75 }); }
      }
      return this.t < this.life + 0.9;
    }
    draw(x, show, w) {
      const { W, H, U } = show;
      for (const c of this.list) {
        const age = this.t - c.on - 0.08, end = c.off + 0.06 - this.t;
        if (age <= 0 || end <= 0) continue;
        const was = show.memory.back(c.lag + 2.5 * Math.sin(this.t * 0.7 + c.sway));
        if (!was) continue;
        const pop = 1 + 0.07 * Math.sin(clamp(age / 0.22) * Math.PI), k = c.k * pop, hip = 0.88;
        const wide = W * k, h = H * k, lift = c.up * H, left = -wide * c.from; // line your body up with the clone's spot
        const body = ({ c: { width: sw, height: sh }, c: src }, grow, [x0, y0, x1] = [0, 0, 1]) => {
          const at = [sw * x0, sw * (x1 - x0)], to = [left + wide * x0 - grow, wide * (x1 - x0) + grow * 2];
          x.drawImage(src, at[0], sh * y0, at[1], sh * (hip - y0), to[0], h * y0 - grow, to[1], h * (hip - y0) + grow);
          // The camera cuts you off at its bottom edge. Stretch that last strip
          // down so that raised clones do not float.
          x.drawImage(src, at[0], sh * hip, at[1], sh * (1 - hip), to[0], h * hip - 0.5, to[1], h * (1 - hip) + lift + 1);
        };
        const joins = c.near < show.crew, dragon = joins && show.acts.dragon;
        const coil = front => { const d = dragon && dragon.copy(show, front); if (!d || !d.box) return; const [bx, by, bw, bh] = d.box, u = wide / (W * d.k), v = h / (H * d.k); x.drawImage(d.c, bx, by, bw, bh, left - d.pad * wide + bx * u, -d.pad * h + by * v, bw * u, bh * v); };
        x.save();
        x.translate((c.cx + 0.007 * Math.sin(this.t * 1.1 + c.sway)) * W, H - h - lift); if (c.flip) x.scale(-1, 1);
        const a = clamp(age / 0.08) * clamp(end / 0.06);
        x.globalAlpha = a; coil(false);
        x.globalAlpha = a * 0.4; body(was.shape, 0.012 * U); // shadow on whoever stands behind
        x.globalAlpha = a; body(was, 0);
        x.globalAlpha = a * (1 - c.k) * 0.62; body(was.shape, 0); // further back, a little darker
        x.globalAlpha = a; coil(true);
        if (joins) for (const o of was.orbs) show.orb(x, o, left + o.x * wide, o.y * h, o.s * h);
        if (joins && was.fire) { body(was.flames, 0, was.fire); if (!c.lit) show.sound.play('ignite', { side: (c.cx - 0.5) * 1.7, level: 0.4 * c.k }); }
        c.lit = !!was.fire;
        x.restore();
      }
      // Your own shadow on the clones behind you.
      if (w.person && this.list.some(c => c.here && !c.gone)) { const p = show.memory.back(0), g = 0.012 * U; if (p) { x.save(); x.globalAlpha = 0.42; x.drawImage(p.shape.c, -g, -g, W + 2 * g, H + g); x.restore(); } }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Teleport
   * ------------------------------------------------------------------ */

  // The body breaks into streaks. k = 0 is whole, k = 1 is gone.
  function streaks(x, src, k, W, H, cx, tint) {
    const rows = 34, sw = src.width, sh = src.height;
    for (let i = 0; i < rows; i++) {
      const late = hash(i * 3.1) * 0.45, m = clamp((k - late) / (1 - late)); if (m >= 1) continue;
      const go = m * m, y = i / rows * H, h = H / rows, wide = 1 + go * 2.4, tall = h * (1 - 0.88 * go) + 0.6, dx = (hash(i * 7.7) < 0.5 ? -1 : 1) * go * W * (0.35 + 0.6 * hash(i * 5.3));
      x.globalAlpha = 1 - m; x.drawImage(src, 0, sh * i / rows, sw, sh / rows, cx - cx * wide + dx, y + (h - tall) / 2, W * wide, tall);
      if (tint) { x.globalAlpha = (1 - m) * clamp(0.25 + k * 2); x.drawImage(tint, 0, sh * i / rows, sw, sh / rows, cx - cx * wide + dx, y + (h - tall) / 2, W * wide, tall); }
    }
    x.globalAlpha = 1;
  }

  class Trip {
    // to: a Scene, or null for home
    constructor(show, w, to) {
      const { W, H } = show;
      this.t = 0; this.from = show.scene; this.to = to; this.cues = 0;
      this.snap = makeCanvas(W, H); this.snap.x.drawImage(w.person, 0, 0, W, H);
      this.glow = makeCanvas(W, H); this.tint(this.snap.c);
      this.box = w.matte.box;
      // Stay longer in the empty room when it is known well enough to be convincing.
      const empty = this.from ? 0.5 : w.room.known > 0.9 ? 1.25 : 0.8;
      this.gone = 0.3; this.cut = this.gone + empty; this.land = this.cut + 0.36; this.end = this.land + 0.5;
    }
    tint(src) {
      const { x, c } = this.glow, { width: W, height: H } = c;
      x.globalCompositeOperation = 'copy'; x.drawImage(src, 0, 0, W, H); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#ffe95c'; x.fillRect(0, 0, W, H);
    }
    // Which place lights the person right now.
    get scene() { return this.t < this.cut ? this.from : this.to; }

    update(dt, show, w) {
      this.t += dt;
      const { t } = this, cue = (n, at) => { if (this.cues === n && t >= at) { this.cues++; return true; } return false; };
      const cx = this.box.cx;
      if (cue(0, 0)) { show.sound.play('vanish'); show.flash('255,236,110', 0.85); show.focus(cx, 0.45, 0.4, '#15131c'); show.say('シュンッ', cx, 0.3, 0.15, '#ffd400', { tilt: -0.2, life: 0.55 }); }
      if (cue(1, this.gone + 0.12)) { show.poof(cx * show.W, show.H * 0.72, show.U * 0.34, 0.7); if (!this.from) show.say('シーン…', cx, 0.4, 0.085, INK, { tilt: 0, life: this.cut - this.gone - 0.05, wait: 0.12 }); }
      if (cue(2, this.cut)) { show.sound.play('whoosh', { from: 700, to: 3000, dur: 0.34, level: 0.5 }); show.sound.ambience(this.to ? this.to.place.sound || this.to.place.id : null); show.scene = this.to; show.memory.clear(); }
      if (cue(3, this.land)) {
        this.box = w.matte.box || this.box;
        show.sound.play('arrive'); show.flash('255,250,214', 1); show.shake(1); show.focus(this.box.cx, 0.45, 0.55, '#15131c');
        show.say('ドンッ', show.clearSpot(this.box.cx), 0.3, 0.19, '#ffd400', { tilt: -0.16, life: 0.85, wait: 0.05 });
        for (const d of [-0.16, 0, 0.16]) show.poof((this.box.cx + d) * show.W, show.H * 0.96, show.U * 0.3, 0.8);
        show.onArrive(this.to ? this.to.place : null);
      }
      return t < this.end;
    }

    draw(x, show, w) {
      const { t } = this, { W, H, U } = show, cx = this.box.cx * W;
      if (t < this.cut + 0.36) show.backdrop(x, this.from, w, true);
      if (t < this.gone) {
        streaks(x, this.snap.c, t / this.gone, W, H, cx, this.glow.c);
        for (let i = 0; i < 4; i++) { const a = rnd(0, TAU), r = U * rnd(0.12, 0.3); bolt(x, cx + Math.cos(a) * r * 0.5, H * 0.5 + Math.sin(a) * r, cx + Math.cos(a) * r * 2.1, H * 0.5 + Math.sin(a) * r * 2.3, U * 0.003, '255,214,60'); }
      } else if (t < this.cut + 0.3) this.mark(x, cx, H * 0.6, U, t - this.gone);
      if (this.from && t < this.cut + 0.36) this.from.over(x, show.time, show.view);

      if (t >= this.cut) {
        const k = smooth((t - this.cut) / 0.34), lean = 0.2 * H, edge = W + lean - k * (W + 2 * lean);
        x.save();
        if (k < 1) { x.beginPath(); x.moveTo(edge + lean, 0); x.lineTo(W * 2, 0); x.lineTo(W * 2, H); x.lineTo(edge - lean, H); x.closePath(); x.clip(); }
        show.backdrop(x, this.to, w, true);
        if (t >= this.land && w.person) {
          const m = 1 - clamp((t - this.land) / 0.26);
          if (m > 0) { this.tint(w.person); streaks(x, w.person, m, W, H, (w.matte.box || this.box).cx * W, this.glow.c); } else x.drawImage(w.person, 0, 0, W, H);
          if (t < this.land + 0.24) for (let i = 0; i < 4; i++) bolt(x, cx + rnd(-0.25, 0.25) * W, -10, cx + rnd(-0.06, 0.06) * W, H * rnd(0.55, 0.98), U * rnd(0.003, 0.008), '255,214,60', 0.11);
        }
        if (this.to) this.to.over(x, show.time, show.view);
        x.restore();
        if (k < 1) for (const [w1, c] of [[0.05, INK], [0.026, '#fff']]) { x.strokeStyle = c; x.lineWidth = w1 * U; x.beginPath(); x.moveTo(edge + lean * 1.2, -0.1 * H); x.lineTo(edge - lean * 1.2, 1.1 * H); x.stroke(); }
      }
    }

    // The seal left burning in the air where you stood.
    mark(x, cx, cy, U, t) {
      const a = clamp(t / 0.08) * clamp(1 - (t - 0.35) / 0.9), r = U * 0.085; if (a <= 0) return;
      light(x, cx, cy, r * 3.4, '255,196,40', 0.55 * a);
      x.save(); x.translate(cx, cy); x.globalAlpha = a; x.globalCompositeOperation = 'lighter'; x.strokeStyle = x.fillStyle = '#ffd84a'; x.lineWidth = r * 0.07;
      x.beginPath(); x.arc(0, 0, r * 1.15, 0, TAU); x.stroke();
      x.save(); x.rotate(t * 1.4); for (let i = 0; i < 24; i++) { x.rotate(TAU / 24); x.fillRect(r * 1.24, -r * 0.03, r * (i % 3 ? 0.12 : 0.26), r * 0.06); } x.restore();
      x.font = `400 ${r * 1.3}px "Dela Gothic One", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('飛', 0, r * 0.06);
      x.restore();
    }
  }

  /* ------------------------------------------------------------------ *
   *  Great fireball, drawn by a small shader
   * ------------------------------------------------------------------ */
  const NOISE = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;

  float h31(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise(vec3 p){
    vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p){ float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= .5; } return v / .9375; }`;
  const FIRE_FRAG = `${NOISE}
  uniform vec2 uMouth, uBall; uniform float uAspect, uR, uT, uFade, uGo, uHead;

  void main(){
    vec2 p = vec2(uv.x * uAspect, uv.y), b = (p - uBall) / uR;
    float r = length(b); vec2 dir = b / max(r, 1e-3);

    // Flames race outward near the edge and roll upward inside.
    float edge = fbm(vec3(dir * 1.7, r * 1.25 - uT * 1.25));
    vec2 roll = b * 1.9 + vec2(0., uT * 1.5);
    float inner = fbm(vec3(roll + fbm(vec3(roll * .8, uT * .6)) * 1.6, uT * .8));
    float n = mix(inner, edge, .25 + .5 * smoothstep(.3, .95, r));
    float up = smoothstep(.2, -1., b.y);
    float ball = 1. - r * mix(1., .78, up) + (n - .5) * (1.0 + .6 * up) - .45 * smoothstep(1.2, 1.65, r);
    // They part around the face, so that you can see yourself breathe them.
    vec2 g = (p - uMouth + vec2(0., .52 * uHead)) / (uHead * vec2(.56, .62));
    ball -= 1.4 * (1. - smoothstep(.72, 1.28, length(g) + (n - .5) * .5));

    // The breath that feeds it, widening from the mouth.
    vec2 ax = uBall - uMouth; float len = max(length(ax), .02); ax /= len;
    vec2 q = p - uMouth; float s = dot(q, ax), c = dot(q, vec2(-ax.y, ax.x));
    float w = mix(.06 * uHead, uR * .8, pow(clamp(s / len, 0., 1.), 1.1));
    float m = fbm(vec3(c / w * 1.3, s * 9. - uT * 8., uT));
    float jet = ((1. - abs(c) / w) * .62 + (m - .5) * 1.1) * step(0., s) * step(s, len) * uGo;

    float f = max(ball, jet) - uFade * (.75 + 1.4 * n);
    float heat = f * (.72 + .75 * n);
    // Settle into bands, like cel-painted fire.
    float k = heat * 5.; heat = mix(heat, (floor(k) + smoothstep(.25, .75, fract(k))) / 5., .62);

    float a = smoothstep(.015, .13, heat);
    vec3 col = mix(vec3(.42, .03, .02), vec3(.9, .16, .03), smoothstep(.04, .22, heat));
    col = mix(col, vec3(1., .47, .06), smoothstep(.18, .42, heat));
    col = mix(col, vec3(1., .8, .22), smoothstep(.4, .68, heat));
    col = mix(col, vec3(1., .97, .8), smoothstep(.66, .98, heat));
    o = vec4(col * a, a);
  }`;

  // Runs fragment shaders over the whole picture, on one small canvas that all effects
  // share: phones allow a page only a few graphics contexts, and the trackers need most.
  const studio = { gl: null, painters: [] };
  function openStudio() {
    const c = (studio.canvas = document.createElement('canvas')), gl = c.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    const setUp = () => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); studio.gl = gl; };
    if (!gl) return;
    setUp();
    // Phones take the context away when another app needs the memory, and give it back later.
    c.addEventListener('webglcontextlost', e => { e.preventDefault(); studio.gl = null; });
    c.addEventListener('webglcontextrestored', () => { setUp(); studio.painters.forEach(p => p.compile()); });
  }
  class Painter {
    constructor(frag) { this.frag = frag; if (!studio.canvas) openStudio(); studio.painters.push(this); this.compile(); }
    get gl() { return this.program ? studio.gl : null; }
    compile() {
      const { gl } = studio; this.program = null; this.u = {}; this.tex = {};
      if (gl) try {
        const pr = gl.createProgram();
        for (const [t, src] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 p; out vec2 uv; void main(){ uv = vec2(p.x, 1. - p.y); gl_Position = vec4(p * 2. - 1., 0., 1.); }'], [gl.FRAGMENT_SHADER, this.frag]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); }
        gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr);
        if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) || 'link');
        for (let i = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i--;) { const { name } = gl.getActiveUniform(pr, i); this.u[name] = gl.getUniformLocation(pr, name); }
        this.program = pr;
      } catch (e) { console.warn('Simple drawing:', e.message); }
    }
    // values: numbers or [x, y]. pictures: canvases. The result is good until the next call.
    paint(W, H, values, pictures = {}) {
      const { gl, canvas: c } = studio, k = Math.min(1, 400 / Math.min(W, H)), w = Math.round(W * k), h = Math.round(H * k);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      gl.useProgram(this.program); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      for (const [n, v] of Object.entries(values)) Array.isArray(v) ? gl.uniform2fv(this.u[n], v) : gl.uniform1f(this.u[n], v);
      Object.entries(pictures).forEach(([n, src], i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        const first = !this.tex[n]; gl.bindTexture(gl.TEXTURE_2D, (this.tex[n] = this.tex[n] || gl.createTexture()));
        if (first) { for (const q of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, q, gl.CLAMP_TO_EDGE); for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, q, gl.LINEAR); gl.uniform1i(this.u[n], i); }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      });
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return c;
    }
  }

  class Fire {
    constructor(show, w) {
      this.t = 0; this.fade = 0; this.embers = [];
      const m = w.matte.mouth || { x: 0.5, y: 0.45, head: 0.3 };
      this.lips = w.lips || { x: 0, y: 0 }; this.mx = m.x + this.lips.x; this.my = m.y + this.lips.y; this.head = m.head;
      show.sound.play('ignite'); show.sound.loop('fire', { level: 0.75, fade: 0.25 });
      show.focus(m.x, m.y + 0.25, 0.45, '#2a0505'); show.shake(0.6);
      show.say('ゴォォォ', show.clearSpot(m.x), 0.36, 0.13, '#ff3b1f', { tilt: 0.06, life: 1.9, wait: 0.35, column: true });
    }
    end() { this.over = true; }
    update(dt, show, w) {
      this.t += dt;
      const m = w.matte.mouth; if (m) { const k = 1 - Math.exp(-dt / 0.09); this.mx += (m.x + this.lips.x - this.mx) * k; this.my += (m.y + this.lips.y - this.my) * k; this.head += (m.head - this.head) * k; }
      // Burns for as long as the seal is held, up to seven seconds.
      if (this.over || (this.t > 2.1 && !(w.held === 'fire' && this.t < 7))) { if (!this.fade) show.sound.stop('fire', 0.7); this.fade += dt / 0.8; }
      if (this.fade < 0.5) for (let i = 0; i < dt * 60; i++) this.embers.push({ x: this.mx * show.W + rnd(-0.5, 0.5) * show.U, y: show.H * rnd(0.55, 1.02), vx: rnd(-0.12, 0.12) * show.U, vy: -rnd(0.25, 0.8) * show.U, t: 0, life: rnd(0.5, 1.4), s: rnd(0.0016, 0.0045) * show.U });
      if (this.fade > 0.25 && !this.puffed) { this.puffed = true; for (let i = 0; i < 5; i++) show.poof((this.mx + rnd(-0.2, 0.2)) * show.W, show.H * rnd(0.6, 0.9), show.U * 0.22, 0.7, true); }
      this.embers = this.embers.filter(e => (e.t += dt) < e.life);
      for (const e of this.embers) { e.x += (e.vx + Math.sin(e.t * 7 + e.life * 9) * 0.1 * show.U) * dt; e.y += e.vy * dt; }
      return this.fade < 1;
    }
    // Where the ball is, in frame heights.
    ball({ U, H }) {
      const { t } = this, grow = quick((t - 0.12) / 0.75), k = U / H, beat = 1 + 0.03 * Math.sin(t * 21) + 0.02 * Math.sin(t * 34);
      return { grow, beat, by: Math.min(this.my + (0.05 + 0.42 * grow) * k, 1.04), r: (0.05 + 0.43 * grow) * k * beat, power: (1 - clamp(this.fade)) * clamp(t / 0.15) };
    }
    dim(x, show, share) {
      const { W, H, U } = show, { beat, by, power } = this.ball(show);
      tone(x, W, H, this.mx * W, by * H, U * 1.35 * beat, [[0, [255, 205, 150]], [0.5, [236, 128, 86]], [1, [84, 34, 52]]], power * share);
    }
    draw(x, show) {
      const { W, H, U } = show, { t } = this, { grow, beat, by, r, power } = this.ball(show);
      light(x, this.mx * W, by * H, U * 0.85 * beat, '255,120,40', 0.4 * power);
      const painter = show.painter('fire', FIRE_FRAG), mx = this.mx * W / H;
      if (painter.gl) {
        const flames = painter.paint(W, H, { uMouth: [mx, this.my], uBall: [mx, by], uAspect: W / H, uR: r, uT: t * 1.15, uFade: this.fade, uGo: clamp(t / 0.1) * (1 - 0.35 * grow), uHead: this.head });
        x.drawImage(flames, 0, 0, W, H);
        if (show.clones && show.crew) { const far = 1.65 * r, side = far * H / W; show.memory.burn(flames, [this.mx - side, Math.min(by - far, this.my - 0.05), this.mx + side]); }
      } else for (let i = 0; i < 4; i++) light(x, this.mx * W + Math.sin(t * 9 + i * 2) * r * 0.2 * H, by * H + Math.cos(t * 7 + i) * r * 0.2 * H, r * H * (1.5 - i * 0.3), ['255,60,10', '255,120,20', '255,200,60', '255,250,200'][i], power);
      x.save(); x.globalCompositeOperation = 'lighter'; x.lineCap = 'round';
      for (const e of this.embers) { x.globalAlpha = clamp((e.life - e.t) * 3); x.strokeStyle = e.t < e.life * 0.5 ? '#ffd27a' : '#ff6a2a'; x.lineWidth = e.s; x.beginPath(); x.moveTo(e.x, e.y); x.lineTo(e.x - e.vx * 0.03, e.y - e.vy * 0.03); x.stroke(); }
      x.restore();
    }
  }

  /* ------------------------------------------------------------------ *
   *  Palm powers: footage from assets/, tracked to the hand
   * ------------------------------------------------------------------ */
  class Clip { // a video that loops over part of itself and never shows a gap
    constructor(src) {
      const v = (this.v = document.createElement('video'));
      v.muted = v.playsInline = true; v.preload = 'auto'; v.src = src; this.still = null;
      v.addEventListener('error', () => { this.broken = true; });
    }
    wake() { if (!this.broken && this.v.paused) { const p = this.v.play(); if (p) p.catch(() => {}); } }
    rest() { if (!this.v.paused) this.v.pause(); }
    seek(t) { if (this.v.readyState > 0 && !this.v.seeking) this.v.currentTime = t; }
    // Keeps the video inside [a, b] and returns the crop as a canvas.
    crop(a, b, sx, sy, sw, sh) {
      const v = this.v; this.wake();
      if (v.currentTime < a - 0.05 || v.currentTime > b) this.seek(a);
      if (v.readyState >= 2 && !v.seeking) {
        const w = Math.round(v.videoWidth * sw), h = Math.round(v.videoHeight * sh), k = Math.min(1, 640 / w);
        if (!this.still || this.still.w !== Math.round(w * k) || this.still.h !== Math.round(h * k)) this.still = makeCanvas(Math.round(w * k), Math.round(h * k));
        this.still.x.globalCompositeOperation = 'copy'; this.still.x.drawImage(v, v.videoWidth * sx, v.videoHeight * sy, w, h, 0, 0, this.still.w, this.still.h);
      }
      return this.still && this.still.c;
    }
  }

  const POWERS = {
    rasengan: { cry: 'ギュルル', ink: '#1fa4ff', way: 1, dim: [[0, [225, 240, 255]], [0.45, [160, 190, 235]], [1, [88, 104, 160]]] },
    chidori: { cry: 'チチチチ', ink: '#6a5cff', way: -1, dim: [[0, [220, 226, 255]], [0.4, [140, 150, 225]], [1, [70, 72, 140]]] }
  };
  // The deep blue heart of a Rasengan, so that it stands out against a bright wall.
  function heart(x, px, py, r) {
    if (r <= 0) return;
    const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(18,92,220,.9)'); g.addColorStop(0.75, 'rgba(14,74,205,.8)'); g.addColorStop(1, 'rgba(14,74,205,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
  }
  class Palm {
    constructor(show, side) { Object.assign(this, { show, side, kind: 'rasengan', power: 0, open: 0, forced: 0, big: 0, x: 0, y: 0, s: 0.1 }); }
    get on() { return this.power > 0.02; }
    get clip() { return this.show.clips[this.kind]; }
    get twin() { return this.show.palms[this.side === 'R' ? 'L' : 'R']; } // the other hand
    get same() { return this.twin.on && this.twin.kind === this.kind; }
    // Without a hand: beside you, on the side where the title card is not.
    force(kind, cx) { this.kind = kind; this.forced = 3.4; this.off = (this.twin.on ? this.side === 'R' : cx > 0.5) ? 0.27 : -0.27; }

    update(dt, hand, show, w) {
      if (hand && !this.on && !this.forced) this.kind = hand.power;
      if (hand && hand.power !== this.kind) hand = null; // a new shape: let the old power go out first
      this.forced = Math.max(0, this.forced - dt);
      this.open = hand ? this.open + dt : Math.max(0, Math.min(this.open, 0.5) - dt * 2.5);
      const want = this.forced > 0 || this.open > 0.32, was = this.on, { kind, clip } = this, { cry, ink, way } = POWERS[kind];
      let to = null;
      if (hand) to = [hand.palm.x * show.H, hand.palm.y * show.H, hand.size];
      else if (this.forced > 0) { const cx = w.matte.box ? w.matte.box.cx : 0.5; to = [clamp(cx + this.off, 0.14, 0.86) * show.W, show.H * 0.56 * show.floor, 0.16 * show.U / show.H]; }
      if (to) { const k = was ? 1 - Math.exp(-dt / 0.055) : 1; this.x += (to[0] - this.x) * k; this.y += (to[1] - this.y) * k; this.s += (to[2] - this.s) * (was ? k * 0.4 : 1); }
      this.power = clamp(this.power + (want ? dt / 0.32 : -dt / 0.22));
      if (this.on && !was) { if (!this.same) show.onPalm(kind); show.sound.loop(kind, { level: 0.75, fade: 0.2 }); show.say(cry, clamp(this.x / show.W + 0.05 * way, 0.2, 0.8), clamp(this.y / show.H - 0.3, 0.12, 0.8), 0.09, ink, { tilt: 0.12 * way, life: 1.1 }); }
      if (!this.on && was) { if (!this.same) { show.sound.stop(kind, 0.25); clip.rest(); } this.big = 0; }
      if (this.on) this.held = (this.held || 0) + dt; else this.held = 0;
    }

    // The room dims and turns blue around the light.
    dim(x, show, share) {
      if (this.on) tone(x, show.W, show.H, this.x, this.y, show.U * 1.3, POWERS[this.kind].dim, smooth(this.power) * share * (this.kind === 'chidori' && !show.calm ? rnd(0.8, 1) : 1));
    }

    draw(x, show) {
      if (!this.on) return;
      this.big = this.same || this.kind !== 'rasengan' ? 0 : clamp((this.held - 2.6) / 0.35); // keep holding and it opens into the great form
      this.paint(x, show, this.x, this.y, this.s * show.H, show.U, smooth(this.power));
    }
    // s: the size of the hand and U: the short side of the picture, both in pixels. p: 0..1.
    paint(x, show, px, py, s, U, p) {
      const t = show.time;
      x.save();
      if (this.kind === 'rasengan') {
        const d = s * 1.75 * p, big = quick(this.big);
        light(x, px, py, U * (0.42 + 0.35 * big) * p, '60,165,255', 0.55);
        heart(x, px, py, d * 0.6);
        const img = this.big > 0 ? this.clip.crop(3.45, 5.95, 0.05, 0.12, 0.87, 0.8) : this.clip.crop(0.45, 3.15, 0.319, 0.179, 0.34, 0.604);
        x.globalCompositeOperation = 'screen';
        if (img) { const w = this.big > 0 ? s * (3 + 3.4 * big) * p : d * 3.89, h = w * img.height / img.width; x.drawImage(img, px - w * (this.big > 0 ? 0.497 : 0.5), py - h * (this.big > 0 ? 0.45 : 0.5), w, h); }
        x.globalCompositeOperation = 'lighter'; x.lineCap = 'round'; x.translate(px, py);
        for (let i = 0; i < 16; i++) { // threads of wind winding around the sphere, each one tapering off
          x.save(); x.rotate(i * 2.4 + t * 0.8); x.scale(1, 0.25 + 0.7 * hash(i));
          const a = t * (15 + 9 * hash(i + 2)) + i * 2, q = d * (0.16 + 0.36 * hash(i + 4)), v = 0.5 + 0.5 * hash(i + 9);
          for (let j = 0; j < 4; j++) { x.strokeStyle = `rgba(${i % 3 ? '150,215,255' : '255,255,255'},${0.6 * v * (j + 1) / 4})`; x.lineWidth = d * 0.0045 * (j + 1) * v; x.beginPath(); x.arc(0, 0, q, a + j * 0.42, a + (j + 1) * 0.42); x.stroke(); }
          x.restore();
        }
        light(x, 0, 0, d * 0.34, '255,255,255', 0.85);
      } else {
        light(x, px, py, U * 0.62 * p * (show.calm ? 1 : rnd(0.85, 1.1)), '90,130,255', show.calm ? 0.5 : 0.6 * rnd(0.7, 1)); light(x, px, py, s * 1.1 * p, '225,235,255', 0.9);
        const img = this.clip.crop(0.12, 2.9, 0.2, 0.094, 0.6, 0.8), w = s * 7.6 * p, h = w * 0.75;
        x.globalCompositeOperation = 'screen'; if (img) x.drawImage(img, px - w / 2, py - h / 2, w, h);
        for (let i = 0; i < 3; i++) { const a = hash(Math.floor(t * 22) * 3.7 + i) * TAU, l = s * (1.3 + 2.2 * hash(Math.floor(t * 22) + i * 5.1)) * p; bolt(x, px, py, px + Math.cos(a) * l, py + Math.sin(a) * l, U * 0.0022, '110,150,255', 0.24); }
      }
      x.restore();
    }
  }

  /* ------------------------------------------------------------------ *
   *  The show
   * ------------------------------------------------------------------ */
  class Show {
    // hooks: onArrive(place | null), onPalm(name). calm: no shaking or flashing.
    constructor(canvas, sound, { onArrive = () => {}, onPalm = () => {}, calm = false } = {}) {
      Object.assign(this, { canvas, sound, onArrive, onPalm, calm });
      this.x = canvas.getContext('2d', { alpha: false }); this.x.imageSmoothingQuality = 'high';
      this.puffs = [1, 20, 300].map(n => makePuff(n, ['#8f97b5', '#c3c9dd', '#eceff7', '#ffffff'])); this.soot = [5, 40, 77].map(n => makePuff(n, ['#1d1218', '#33232a', '#4a353b', '#66494c']));
      this.memory = new Memory(18);
      this.clips = { rasengan: new Clip('assets/naruto.mp4'), chidori: new Clip('assets/sasuke.mp4') };
      this.palms = { R: new Palm(this, 'R'), L: new Palm(this, 'L') };
      this.painters = {}; this.painter('fire', FIRE_FRAG); for (const act of Object.values(NJ.jutsu)) if (act.warm) act.warm(this);
      this.crew = 6; this.stamps = {}; // how many clones cast with you; fewer on a device that falls behind
      this.acts = {}; this.floor = 1; // how far down the picture can be seen; a phone has its buttons below that
      this.scene = null; this.time = 0; this.view = 0; this.smoke = []; this.words = [];
      this.clones = this.fire = this.trip = this.burst = null; this.jolt = this.along = 0; this.white = null; this.rays = null;
      this.resize(1280, 720);
    }
    resize(W, H) {
      if (this.W === W && this.H === H) return;
      this.W = W; this.H = H; this.U = Math.min(W, H); this.canvas.width = W; this.canvas.height = H; this.x.imageSmoothingQuality = 'high';
      this.memory.clear();
      if (this.scene) this.scene = new NJ.places.Scene(this.scene.place, W, H);
      if (this.trip) this.trip = null;
    }

    /* small things any effect can ask for */
    painter(name, frag) { return (this.painters[name] = this.painters[name] || new Painter(frag)); }
    // Lettering around (fx, fy), moved as far as needed to stay in the visible picture.
    say(text, fx, fy, size, color, options = {}) {
      const { W, H, U } = this, s = size * U, long = [...text].length * s * 0.53, [a, b] = options.column ? [s * 0.65, long] : [long, s * 0.65], keep = (v, m, end) => (m * 2 > end ? end / 2 : clamp(v, m, end - m));
      this.words.push(new Lettering(text, keep(fx * W, a + 0.015 * U, W), keep(fy * H, b + 0.015 * U, H * this.floor), s, color, options));
    }
    // Where big lettering covers neither you nor the title card. The card stands at
    // the edge you are further from.
    clearSpot(cx) { const [a, b] = cx > 0.5 ? [0.32, 0.8] : [0.2, 0.68]; return Math.abs(cx - a) > Math.abs(cx - b) ? a : b; }
    flash(rgb, a) { if (!this.calm) this.white = { rgb, a, t: 0 }; }
    shake(k) { if (!this.calm) this.jolt = Math.max(this.jolt, k); }
    focus(fx, fy, life, color) { this.rays = { x: fx, y: fy, t: 0, life, color }; }
    poof(px, py, r, k = 1, dark = false) {
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * TAU + rnd(-0.3, 0.3), d = i ? r * rnd(0.12, 0.42) : 0;
        this.smoke.push({ x: px, y: py, dx: Math.cos(a) * d * 1.7, dy: Math.sin(a) * d - r * rnd(0.05, 0.28), r0: r * rnd(0.25, 0.4), r1: r * rnd(0.55, 0.95) * k, a: rnd(0, TAU), va: rnd(-0.9, 0.9), t: -rnd(0, 0.05), life: rnd(0.55, 1.0) * (dark ? 1.5 : 1), c: (dark ? this.soot : this.puffs)[i % 3], dark });
      }
    }

    /* what is happening */
    get look() { const s = this.trip ? this.trip.scene : this.scene; return s ? s.place.look : NJ.cutout.NATURAL; }
    get place() { return this.trip ? (this.trip.to ? this.trip.to.place : null) : this.scene ? this.scene.place : null; }
    get list() { return Object.values(this.acts); }
    // Is there something the clones cast with you?
    get joined() { const { R, L } = this.palms, { sharingan, dragon } = this.acts; return !!(this.clones && (this.fire || R.on || L.on || sharingan || (dragon && dragon.t < 3.7))); }
    get busy() { return !!(this.clones || this.trip || this.fire || this.burst || this.list.length || this.palms.R.on || this.palms.L.on); }
    get hidden() { return this.list.some(a => a.hides); }
    get wantsEyes() { return !!this.acts.sharingan; }
    get needsMatte() { return !!(this.layered || this.fire || this.list.some(a => !a.plain)); } // where the person is, in every frame
    get layered() { return !!(this.clones || this.trip || this.scene || this.list.some(a => a.layered)); } // and cut out, too
    active(name) {
      if (name === 'clone') return this.clones && this.clones.t < this.clones.life ? 1 - this.clones.t / this.clones.life : 0;
      if (name === 'fire') return this.fire ? 1 - clamp(this.fire.fade) : 0;
      if (name === 'teleport') return this.trip ? 1 : 0;
      if (NJ.jutsu[name]) return this.acts[name] ? this.acts[name].left : 0;
      return Math.max(...Object.values(this.palms).map(p => (p.kind === name ? p.power : 0)));
    }

    // Starts a jutsu. to: a place (or null for home) when teleporting.
    cast(name, w, to) {
      if (this.trip || this.hidden) return false;
      if (name === 'clone') { if (!this.clones) this.memory.clear(); this.clones = new Clones(this, w); this.sound.play('clone'); this.focus(w.matte.box.cx, 0.45, 0.45, INK); this.shake(0.35); return true; }
      if (name === 'fire') { this.fire = new Fire(this, w); return true; }
      if (name === 'teleport') {
        if (this.clones) { this.clones = null; this.memory.clear(); }
        if (this.fire) { this.sound.stop('fire', 0.2); this.fire = null; }
        this.list.forEach(a => a.end && a.end(this)); this.acts = {};
        this.trip = new Trip(this, w, to ? new NJ.places.Scene(to, this.W, this.H) : null); return true;
      }
      if (name === 'chakra') { const c = w.at || { x: 0.5 * this.W / this.H, y: 0.5 }; this.burst = { x: c.x * this.H, y: c.y * this.H, t: 0, color: to }; return true; }
      if (NJ.jutsu[name]) {
        const on = this.acts[name]; if (on && !on.again) return false;
        if (on) on.again(this, w); else this.acts[name] = new NJ.jutsu[name](this, w);
        return true;
      }
      const { R, L } = this.palms, palm = [R, L].find(p => p.kind === name && p.on) || (name === 'rasengan' ? (R.on ? L : R) : L.on ? R : L);
      if (palm.on && palm.kind !== name) return false;
      palm.force(name, w.matte.box ? w.matte.box.cx : 0.5); return true;
    }

    backdrop(x, scene, w, empty) {
      if (scene) scene.back(x, this.time, this.view);
      else if (empty && w.matte.ready) w.room.drawEmpty(x, w.frame, w.matte, this.W, this.H);
      else x.drawImage(w.frame, 0, 0, this.W, this.H);
    }

    // Advances everything by dt seconds and draws the frame.
    step(dt, w) {
      const { x, W, H, U } = this; this.time += dt;
      const box = w.matte.box; if (box) this.view += ((box.cx - 0.5) * 2 - this.view) * (1 - Math.exp(-dt / 0.35));
      if (w.fresh && w.person && !(this.trip && this.trip.t >= this.trip.gone && this.trip.t < this.trip.cut)) {
        const now = this.memory.push(w.person, w.matte.canvas), { sharingan } = this.acts;
        if (this.clones && sharingan && w.eyes) sharingan.paint(now.x, w.eyes, now.h, sharingan.on, 0.9);
      }

      x.save();
      if (this.jolt > 0) { const j = this.jolt * this.jolt * U * 0.022; x.translate(rnd(-j, j), rnd(-j, j)); x.rotate(rnd(-1, 1) * 0.006 * this.jolt); this.jolt = Math.max(0, this.jolt - dt * 2.4); }

      if (this.trip) { if (!this.trip.update(dt, this, w)) this.trip = null; }
      for (const [name, a] of Object.entries(this.acts)) if (!a.update(dt, this, w)) { if (a.end) a.end(this); delete this.acts[name]; }
      const acts = this.list, { hidden } = this;
      if (this.trip) this.trip.draw(x, this, w);
      else {
        this.backdrop(x, this.scene, w, hidden);
        for (const a of acts) if (a.back) a.back(x, this, w);
        // With so many lights the dark goes behind the crowd, and only a little of it on top.
        this.along += ((this.joined && this.crew ? 1 : 0) - this.along) * (1 - Math.exp(-dt / 0.12));
        if (this.clones) { if (this.along > 0.01) this.dim(x, 0.8 * this.along); if (this.clones.update(dt, this, w)) this.clones.draw(x, this, w); else { this.clones = null; this.memory.coolDown(); } }
        if (this.layered && !hidden && w.person) x.drawImage(w.person, 0, 0, W, H);
        if (this.scene) this.scene.over(x, this.time, this.view);
        for (const a of acts) if (a.front) a.front(x, this, w);
      }

      this.drawSmoke(x, dt);
      const dark = 1 - 0.65 * this.along;
      if (this.fire) { if (this.fire.update(dt, this, w)) { this.fire.dim(x, this, dark); this.fire.draw(x, this); } else this.fire = null; }
      const { R, L } = this.palms, both = R.on && L.on ? 0.6 : 1, busy = this.trip || hidden;
      R.update(dt, busy ? null : w.palms.R, this, w); L.update(dt, busy ? null : w.palms.L, this, w);
      R.dim(x, this, both * dark); L.dim(x, this, both * dark); R.draw(x, this); L.draw(x, this);
      if (this.clones) { const now = this.memory.back(0); if (now && !now.orbs.length) now.orbs = [R, L].filter(p => p.on).map(p => ({ kind: p.kind, x: p.x / W, y: p.y / H, s: p.s, p: smooth(p.power) })); }
      if (this.burst) this.drawBurst(x, dt);
      if (w.charge > 0.02 && w.at) this.drawCharge(x, w);

      if (this.rays) { const r = this.rays; r.t += dt; if (r.t > r.life) this.rays = null; else focusLines(x, W, H, r.x * W, r.y * H, U * (0.36 + 0.5 * r.t / r.life), 0.85 * clamp((r.life - r.t) / 0.18), r.color, Math.floor(this.time * 14) * 17); }
      this.words = this.words.filter(l => l.draw(x, dt));
      x.restore();
      if (this.white) { const f = this.white; f.t += dt; const a = f.a * Math.pow(clamp(1 - f.t / 0.3), 2); if (a <= 0.01) this.white = null; else { x.fillStyle = `rgba(${f.rgb},${a})`; x.fillRect(0, 0, W, H); } }
    }

    // The light of what you cast, on everything drawn so far.
    dim(x, share) { const { R, L } = this.palms, both = R.on && L.on ? 0.6 : 1; if (this.fire) this.fire.dim(x, this, share); R.dim(x, this, both * share); L.dim(x, this, both * share); }

    // A palm power in the hand of a clone. One picture of it, black where there is no light,
    // is painted per frame and serves them all.
    orb(x, { kind, p }, px, py, s) {
      const D = 384, reach = 4.1, from = Object.values(this.palms).find(q => q.on && q.kind === kind), st = (this.stamps[kind] = this.stamps[kind] || makeCanvas(D, D)), r = reach * s * p;
      if (from && st.at !== this.time) {
        st.at = this.time; st.x.globalCompositeOperation = 'source-over'; st.x.fillStyle = '#000'; st.x.fillRect(0, 0, D, D);
        const hand = D / 2 / reach; from.paint(st.x, this, D / 2, D / 2, hand, hand / 0.16, 1);
      }
      x.save(); if (kind === 'rasengan') heart(x, px, py, s * 1.05 * p);
      x.globalCompositeOperation = 'screen'; x.drawImage(st.c, px - r, py - r, 2 * r, 2 * r); x.restore();
    }

    drawSmoke(x, dt) {
      this.smoke = this.smoke.filter(s => (s.t += dt) < s.life);
      for (const s of this.smoke) {
        if (s.t < 0) continue;
        const k = s.t / s.life, g = quick(k * 1.5), r = s.r0 + (s.r1 - s.r0) * g;
        x.save(); x.globalAlpha = (s.dark ? 0.55 : 1) * clamp((1 - k) * 2.2); x.translate(s.x + s.dx * g, s.y + s.dy * (g + k)); x.rotate(s.a + s.va * s.t);
        x.drawImage(s.c, -r, -r, 2 * r, 2 * r); x.restore();
      }
    }

    // A seal with no jutsu of its own: a ring of coloured sparks.
    drawBurst(x, dt) {
      const b = this.burst, U = this.U; b.t += dt; const k = b.t / 0.8; if (k >= 1) { this.burst = null; return; }
      x.save(); x.globalCompositeOperation = 'lighter'; x.strokeStyle = b.color; x.lineCap = 'round'; x.globalAlpha = 1 - k;
      for (let i = 0; i < 40; i++) { const a = i / 40 * TAU + hash(i) * 0.2, r = U * (0.05 + quick(k) * (0.18 + 0.2 * hash(i + 7))), l = U * 0.05 * (1 - k); x.lineWidth = U * 0.005 * (1 - k); x.beginPath(); x.moveTo(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r); x.lineTo(b.x + Math.cos(a) * (r + l), b.y + Math.sin(a) * (r + l)); x.stroke(); }
      x.lineWidth = U * 0.012 * (1 - k); x.beginPath(); x.arc(b.x, b.y, U * 0.05 + U * 0.24 * quick(k), 0, TAU); x.stroke(); x.restore();
    }

    // An inked ring that fills around the hands while a seal charges.
    drawCharge(x, w) {
      const { H, U } = this, cx = w.at.x * H, cy = w.at.y * H, r = Math.max(U * 0.1, w.at.size * H * 1.25), c = clamp(w.charge), a0 = -Math.PI / 2;
      x.save(); x.lineCap = 'butt';
      light(x, cx, cy, r * (1.4 + 0.5 * c), w.rgb, 0.4 * c);
      x.globalAlpha = clamp(c * 6); x.strokeStyle = INK; x.lineWidth = U * 0.03; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.stroke();
      x.strokeStyle = '#fff'; x.lineWidth = U * 0.016; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.stroke();
      x.strokeStyle = `rgb(${w.rgb})`; x.lineWidth = U * 0.017; x.beginPath(); x.arc(cx, cy, r, a0, a0 + TAU * c); x.stroke();
      x.fillStyle = INK; for (let i = 0; i < 12; i++) { const a = a0 + TAU * i / 12; if (i / 12 > c) break; const q = r + U * (0.03 + 0.012 * Math.sin(this.time * 30 + i)); x.beginPath(); x.moveTo(cx + Math.cos(a - 0.05) * q, cy + Math.sin(a - 0.05) * q); x.lineTo(cx + Math.cos(a) * (q + U * 0.05 * c), cy + Math.sin(a) * (q + U * 0.05 * c)); x.lineTo(cx + Math.cos(a + 0.05) * q, cy + Math.sin(a + 0.05) * q); x.fill(); }
      x.restore();
    }

    // After a failed frame: clears any half-finished transform or clip.
    clean() { this.canvas.width = this.W; this.x.imageSmoothingQuality = 'high'; }

    // Everything stops at once: used when the camera goes away.
    reset() {
      for (const n of ['fire', 'rasengan', 'chidori', 'cloak', 'water']) this.sound.stop(n, 0.1);
      this.sound.ambience(null); this.clones = this.fire = this.trip = this.burst = this.scene = null; this.acts = {}; this.smoke = []; this.words = []; this.memory.clear();
      for (const p of Object.values(this.palms)) p.power = p.open = p.forced = 0;
      for (const c of Object.values(this.clips)) c.rest();
    }
  }

  NJ.effects = { Show, brush: { TAU, INK, NOISE, rnd, smooth, quick, hash, light, tone, Painter } };
})(window);
