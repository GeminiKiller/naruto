/*
 * jutsu.js: the jutsu that change you, or the room around you, for a while.
 *
 * Each one is an act with the same few parts, run by Show in effects.js:
 *   update(dt, show, w)  moves it on; returns false when it is over
 *   back(x, show, w)     draws behind the person    front(x, show, w)  in front
 *   left                 1 when it starts, 0 when it ends
 *   layered              true when the person has to be cut out of the picture
 *   hides                true while the person must not be seen at all
 *   plain                true when it does not care where the person is
 *   again(show, w)       optional: what happens when it is cast a second time
 */
(function (root) {
  'use strict';
  const NJ = (root.NJ = root.NJ || {});
  const { makeCanvas } = NJ.cutout;
  const { clamp } = NJ.seals;
  const { TAU, INK, NOISE, rnd, smooth, quick, hash, light, tone, Painter } = NJ.effects.brush;

  const path = (x, pts) => { x.beginPath(); pts.forEach(([a, b]) => x.lineTo(a, b)); };

  // A tapering band along points of [x, y, half width]. k scales the width; dx and dy
  // shift it by parts of the width, for the lit side.
  function ribbon(x, pts, k = 1, dx = 0, dy = 0) {
    if (pts.length < 2) return;
    const L = [], R = [];
    pts.forEach(([px, py, w], i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / l * w * k, ny = (b[0] - a[0]) / l * w * k;
      L.push([px + dx * w + nx, py + dy * w + ny]); R.unshift([px + dx * w - nx, py + dy * w - ny]);
    });
    path(x, [...L, ...R]); x.closePath(); x.fill();
  }

  /* ------------------------------------------------------------------ *
   *  Substitution: a puff of smoke, and you turn out to be a log
   * ------------------------------------------------------------------ */
  function drawLog() {
    const { c, x } = makeCanvas(330, 560); x.lineJoin = x.lineCap = 'round';
    const line = (pts, w, color) => { x.lineWidth = w; x.strokeStyle = color; path(x, pts); x.stroke(); };
    const trunk = () => { x.beginPath(); x.moveTo(52, 92); x.bezierCurveTo(60, 230, 42, 360, 48, 480); x.bezierCurveTo(60, 538, 238, 538, 250, 480); x.bezierCurveTo(254, 350, 238, 220, 246, 92); x.closePath(); };
    const leaf = (tx, ty, a, k) => {
      x.save(); x.translate(tx, ty); x.rotate(a); x.scale(k, k);
      x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(14, -34, 52, -36, 74, -4); x.bezierCurveTo(48, 20, 16, 18, 0, 0); x.fillStyle = '#56b84d'; x.strokeStyle = INK; x.lineWidth = 9 / k; x.stroke(); x.fill();
      line([[6, -1], [58, -5]], 4 / k, '#2d7a35'); x.restore();
    };
    line([[232, 236], [282, 182]], 50, INK); line([[232, 236], [282, 182]], 30, '#8a5a34');
    leaf(280, 172, -1.25, 0.9); leaf(286, 180, -0.25, 0.62);
    trunk(); x.strokeStyle = INK; x.lineWidth = 20; x.stroke(); x.fillStyle = '#80532f'; x.fill();
    x.save(); trunk(); x.clip();
    x.fillStyle = '#583620'; x.beginPath(); x.moveTo(190, 60); x.bezierCurveTo(176, 240, 206, 380, 182, 560); x.lineTo(280, 560); x.lineTo(280, 60); x.fill();
    x.fillStyle = '#b07a48'; x.beginPath(); x.moveTo(66, 110); x.bezierCurveTo(78, 240, 56, 360, 66, 500); x.lineTo(84, 500); x.bezierCurveTo(78, 370, 96, 240, 88, 110); x.fill();
    for (const [a, y0, y1, b] of [[112, 150, 236, 7], [104, 420, 500, -5], [148, 128, 170, 4], [208, 140, 250, 8], [216, 330, 500, -8], [196, 280, 330, 5], [70, 300, 350, 4], [150, 470, 520, 3]]) { x.beginPath(); x.moveTo(a, y0); x.quadraticCurveTo(a + b, (y0 + y1) / 2, a - b / 2, y1); x.strokeStyle = INK; x.lineWidth = 5; x.stroke(); }
    x.restore();
    x.beginPath(); x.ellipse(149, 92, 98, 40, 0, 0, TAU); x.strokeStyle = INK; x.lineWidth = 20; x.stroke(); x.fillStyle = '#f0cd98'; x.fill();
    for (const [k, w] of [[0.76, 5], [0.5, 5], [0.24, 6]]) { x.beginPath(); x.ellipse(149 - 6 * (1 - k), 92, 98 * k, 40 * k, 0, 0, TAU); x.strokeStyle = '#b98449'; x.lineWidth = w; x.stroke(); }
    line([[176, 78], [226, 70]], 4, '#b98449');
    // The paper charm that gives it away.
    x.save(); x.translate(142, 322); x.rotate(-0.07); x.fillStyle = INK; x.fillRect(-47, -99, 94, 198); x.fillStyle = '#fffdf2'; x.fillRect(-39, -91, 78, 182);
    x.strokeStyle = '#d3202a'; x.lineWidth = 5; x.strokeRect(-30, -82, 60, 164); x.fillStyle = '#d3202a'; x.font = '400 54px "Dela Gothic One", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('変', 0, -36); x.fillText('身', 0, 36);
    x.restore();
    return c;
  }

  class Swap {
    constructor(show, w) {
      this.t = 0; this.cx = w.matte.box.cx; this.log = drawLog();
      this.puff(show, w, 1.35); show.focus(this.cx, 0.45, 0.35, INK); show.shake(0.4);
      show.say('ドロンッ', show.clearSpot(this.cx), 0.26, 0.13, '#3fae5a', { life: 0.8 });
    }
    get hides() { return this.t > 0.15 && this.t < 2.78; }
    get left() { return clamp(1 - this.t / 2.78); }
    puff(show, w, size) {
      const { W, H, U } = show, box = w.matte.box || { cx: this.cx, top: 0.3 }, y = (box.top + show.floor) / 2 * H, x = box.cx * W;
      for (const [dx, dy, r] of [[0, 0, 0.5], [-0.17, 0.2, 0.36], [0.17, 0.2, 0.36], [0, -0.2, 0.36]]) show.poof(x + dx * U, y + dy * U, U * r);
      show.sound.play('poof', { size });
    }
    update(dt, show, w) {
      const was = this.t; this.t += dt;
      const now = at => was < at && this.t >= at;
      if (now(0.44)) { show.sound.play('knock'); show.shake(0.3); show.say('コロン', show.clearSpot(this.cx), 0.5, 0.09, '#fff', { tilt: 0.12, life: 0.9 }); for (const d of [-1, 1]) show.poof(this.cx * show.W + d * show.U * 0.16, show.H * show.floor * 0.97, show.U * 0.13, 0.7); }
      if (now(0.68)) show.sound.play('knock', { level: 0.45, pitch: 1.12 });
      if (now(2.6)) this.puff(show, w, 1.1);
      return this.t < 3.1;
    }
    front(x, show) {
      const { W, H, U } = show, t = this.t - 0.14; if (t < 0 || !this.hides) return;
      // Drops, bounces twice, and rocks to a standstill.
      const hop = (from, dur, high) => { const u = (t - from) / dur; return u > 0 && u < 1 ? 4 * u * (1 - u) * high : 0; };
      const up = U * (t < 0.3 ? 0.55 * (1 - (t / 0.3) ** 2) : hop(0.3, 0.24, 0.07) + hop(0.54, 0.16, 0.02)), h = U * 0.68, k = h / 560;
      const lean = t < 0.3 ? 0.5 * (1 - t / 0.3) + 0.05 : 0.05 + 0.13 * Math.exp(-3.4 * (t - 0.3)) * Math.sin(15 * (t - 0.3));
      x.save(); x.translate(this.cx * W, H * show.floor * 0.985);
      x.globalAlpha = 0.35 * clamp(1 - up / (0.5 * U)); x.fillStyle = INK; x.beginPath(); x.ellipse(0, 0, 0.21 * U, 0.03 * U, 0, 0, TAU); x.fill(); x.globalAlpha = 1;
      x.translate(0, -up); x.rotate(lean); x.scale(k, k); x.drawImage(this.log, -149, -528); x.restore();
    }
  }

  /* ------------------------------------------------------------------ *
   *  Nine-tails cloak: chakra boils up around you and grows ears and tails
   * ------------------------------------------------------------------ */
  const CLOAK_FRAG = `${NOISE}
  uniform sampler2D uBody, uTails, uNear;   // you; the ears and tails; both of them blurred
  uniform float uAspect, uT, uPower;

  void main(){
    vec2 p = vec2(uv.x * uAspect, uv.y);
    float n = fbm(vec3(p * 5. + vec2(0., uT * 1.5), uT * .5));
    float fine = fbm(vec3(p * 13. + vec2(n * 1.6, uT * 3.), uT));
    vec2 sway = vec2((n - .5) * .07 / uAspect, 0.);

    // Tongues of chakra: look down from here for the shape they rise from.
    float f = 0.;
    for (int i = 0; i < 9; i++) {
      float k = float(i) / 9.;
      f = max(f, texture(uNear, uv + sway * k + vec2(0., k * .15)).a * (1. - k * (1.7 - 1.2 * n)));
    }
    f = clamp(f * 1.5 - .2 - (1. - fine) * .5, 0., 1.);
    float body = smoothstep(.4, .62, texture(uBody, uv).a), near = texture(uNear, uv).a;
    float tail = texture(uTails, uv + (vec2(n, fine) - .5) * .012).a;
    float flow = fbm(vec3(p.x * 9. + n * 2., p.y * 6. + uT * 2.6, uT * .7));
    f = mix(f, .3 + .62 * smoothstep(.3, .74, flow), tail * smoothstep(.55, .95, near)); // inside, currents of brighter chakra
    f = max(f, tail * .34);

    float k = f * 4.; float steps = mix(f, (floor(k) + smoothstep(.3, .7, fract(k))) / 4., .5); // cel-painted, like the fire
    vec3 col = mix(vec3(.42, .02, .01), vec3(.9, .17, .02), smoothstep(.06, .36, steps));
    col = mix(col, vec3(1., .46, .06), smoothstep(.36, .66, steps));
    col = mix(col, vec3(1., .8, .34), smoothstep(.76, 1., steps));
    float a = smoothstep(.07, .24, f) * .92;

    // Over you it is a thin red veil, bright along the outline, with bubbles rising in it.
    float rim = 1. - smoothstep(.5, .97, near);
    vec2 q = p * 15. + vec2(0., uT * 2.2), c = floor(q); float bubble = 0.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 s = vec3(c + vec2(float(x), float(y)), 7.); vec2 at = s.xy + .5 + (vec2(h31(s), h31(s + 3.)) - .5) * .8;
      float r = .12 + .3 * h31(s + 9.) * h31(s + 5.), d = length(q - at); bubble = max(bubble, smoothstep(r + .06, r, d) * (.35 + .65 * smoothstep(r * .5, r, d)));
    }
    vec3 veil = mix(vec3(.95, .2, .03), vec3(1., .62, .16), clamp(rim * 1.1 + bubble * .5, 0., 1.));
    float va = .2 + .62 * rim + .3 * bubble * (.35 + rim) + .14 * n;
    o = mix(vec4(col * a, a), vec4(veil * va, va), body) * uPower;
  }`;

  const TAIL_ORDER = [4, 3, 5, 2, 6, 1, 7, 0, 8]; // from the middle outward
  class Cloak {
    constructor(show, w) {
      this.t = 0; this.life = 10; this.x = w.matte.box.cx; this.top = w.matte.box.top; this.head = w.matte.mouth.head; this.floor = show.floor; this.rocks = [];
      show.sound.play('roar'); show.sound.loop('cloak', { level: 0.7, fade: 0.5 });
      show.flash('255,110,30', 0.7); show.shake(1); show.focus(this.x, 0.5, 0.6, '#2a0505');
      show.say('ゴゴゴゴ', show.clearSpot(this.x), 0.36, 0.13, '#ff4a12', { tilt: 0.05, life: 1.9, wait: 0.25, column: true });
    }
    get layered() { return false; }
    get left() { return clamp(1 - this.t / this.life); }
    again() { this.t = Math.min(this.t, 1.7); }
    update(dt, show, w) {
      const { W, H, U } = show, { box, mouth } = w.matte, was = this.t; this.t += dt;
      if (box) { const k = 1 - Math.exp(-dt / 0.12); this.x += (box.cx - this.x) * k; this.top += (box.top - this.top) * k; if (mouth) this.head += (mouth.head - this.head) * k; }
      for (let i = 0; i < 9; i++) { const at = 0.3 + i * 0.11; if (was < at && this.t >= at) show.sound.play('drum', { level: 0.22, pitch: 60 + i * 5 }); }
      if (was < this.life - 0.6 && this.t >= this.life - 0.6) show.sound.stop('cloak', 0.6);
      // Loose stones lift off the floor.
      if (this.t < this.life - 1.2 && Math.random() < dt * 9) this.rocks.push({ x: clamp(this.x + rnd(-0.45, 0.45) * U / W, 0, 1) * W, y: H * (show.floor + 0.04), v: rnd(0.16, 0.42) * U, a: rnd(0, TAU), va: rnd(-2, 2), r: rnd(0.008, 0.024) * U, seed: rnd(0, 99), t: 0 });
      this.rocks = this.rocks.filter(r => (r.t += dt) < 2.4); for (const r of this.rocks) { r.y -= r.v * dt; r.a += r.va * dt; }
      return this.t < this.life;
    }
    // Ears and tails as plain shapes; the shader sets them on fire.
    shape(W, H, w) {
      const k = 210 / Math.min(W, H), sw = Math.round(W * k), sh = Math.round(H * k), U = 210, { t } = this;
      if (!this.tails || this.tails.w !== sw || this.tails.h !== sh) { this.tails = makeCanvas(sw, sh); this.near = makeCanvas(Math.round(sw / 7), Math.round(sh / 7)); }
      const { x, c } = this.tails, cx = this.x * sw;
      x.clearRect(0, 0, sw, sh); x.fillStyle = '#000';
      TAIL_ORDER.forEach((i, n) => {
        const grow = quick((t - 0.3 - n * 0.11) / 0.55); if (grow <= 0) return;
        // The middle one leans to a side, or it would hide the ears.
        const a = i === 4 ? 0.34 * Math.sin(t * 0.8 + 0.6) : (i - 4) / 4, L = U * (0.98 - 0.12 * Math.abs(a)) * grow, pts = []; let px = cx + a * 0.16 * U, py = sh * this.floor * 0.98;
        for (let j = 0; j <= 18; j++) {
          const s = j / 18, dir = a * 1.75 * (1 - 0.8 * s) + 0.62 * s * Math.sin(s * 3.6 - t * 1.9 + i * 1.4);
          pts.push([px, py, U * (0.022 + 0.04 * Math.sin(Math.PI * Math.pow(s, 0.8))) * (0.4 + 0.6 * grow) * (s > 0.97 ? 0.1 : 1)]);
          px += Math.sin(dir) * L / 18; py -= Math.cos(dir) * L / 18;
        }
        ribbon(x, pts);
      });
      const up = quick((t - 0.12) / 0.35), hw = this.head * sh, top = this.top * sh;
      for (const s of [-1, 1]) { x.beginPath(); x.moveTo(cx + s * hw * 0.07, top + hw * 0.14); x.quadraticCurveTo(cx + s * hw * 0.22, top - hw * 0.26 * up, cx + s * hw * (0.46 + 0.03 * Math.sin(t * 5)), top - hw * 0.5 * up); x.quadraticCurveTo(cx + s * hw * 0.5, top - hw * 0.08, cx + s * hw * 0.38, top + hw * 0.24); x.fill(); }
      const q = this.near; q.x.globalCompositeOperation = 'copy'; q.x.drawImage(c, 0, 0, q.w, q.h); q.x.globalCompositeOperation = 'source-over'; q.x.drawImage(w.matte.canvas, 0, 0, q.w, q.h);
    }
    front(x, show, w) {
      const { W, H, U } = show, { t } = this, power = smooth(t / 0.3) * smooth((this.life - t) / 0.6), cx = this.x * W;
      tone(x, W, H, cx, H * 0.62, U * 1.25, [[0, [255, 214, 180]], [0.45, [214, 120, 96]], [1, [74, 36, 58]]], power);
      light(x, cx, H * 0.7, U * 0.9, '255,90,20', 0.32 * power);
      this.shape(W, H, w);
      const p = show.painter('cloak', CLOAK_FRAG);
      if (p.gl) {
        const c = p.paint(W, H, { uAspect: W / H, uT: t % 300, uPower: power }, { uBody: w.matte.canvas, uTails: this.tails.c, uNear: this.near.c });
        x.drawImage(c, 0, 0, W, H); x.save(); x.globalCompositeOperation = 'screen'; x.globalAlpha = 0.3; x.drawImage(c, -W * 0.012, -H * 0.012, W * 1.024, H * 1.024); x.restore();
      } else { // no shader: a plain orange glow in the same shape
        const g = this.near; g.x.globalCompositeOperation = 'source-in'; g.x.fillStyle = '#ff6a1a'; g.x.fillRect(0, 0, g.w, g.h); g.x.globalCompositeOperation = 'source-over'; x.save(); x.globalAlpha = 0.6 * power; x.drawImage(g.c, 0, 0, W, H); x.restore();
      }
      x.save(); x.globalAlpha = power; x.lineJoin = 'round';
      for (const r of this.rocks) { x.save(); x.globalAlpha = power * clamp((2.4 - r.t) * 2); x.translate(r.x, r.y); x.rotate(r.a); x.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, d = r.r * (0.7 + 0.6 * hash(r.seed + i)); x.lineTo(Math.cos(a) * d, Math.sin(a) * d); } x.closePath(); x.fillStyle = '#4a3a44'; x.strokeStyle = INK; x.lineWidth = r.r * 0.36; x.stroke(); x.fill(); x.fillStyle = '#e8743a'; x.beginPath(); x.arc(r.r * 0.2, r.r * 0.25, r.r * 0.36, 0, TAU); x.fill(); x.restore(); }
      x.restore();
    }
    end(show) { show.sound.stop('cloak', 0.3); }
  }

  /* ------------------------------------------------------------------ *
   *  Water dragon: up out of the floor, around you, and into the lens
   * ------------------------------------------------------------------ */
  const DEEP = '#07264f', BLUE = '#1766c6', SKY = '#43b4f4', FOAM = '#dcf7ff';

  // Faces right, about one unit long. gape opens the jaw, in radians.
  function dragonHead(x, gape, t) {
    const shape = (fill, draw, line = 0.07) => { x.beginPath(); draw(); x.closePath(); x.strokeStyle = DEEP; x.lineWidth = line; if (line) x.stroke(); x.fillStyle = fill; x.fill(); };
    const fang = (px, py, w, h) => shape('#fff', () => { x.moveTo(px - w, py); x.lineTo(px + w, py); x.lineTo(px + w * 0.2, py + h); }, 0.03);
    x.save(); x.lineJoin = x.lineCap = 'round';
    // A mane of spray.
    shape(SKY, () => { x.moveTo(0.02, -0.3); for (let i = 0; i < 7; i++) { const a = 1.72 + i * 0.4, r = 0.62 + 0.26 * hash(i * 3 + 1) + 0.05 * Math.sin(t * 11 + i * 2.1); x.lineTo(-0.08 + Math.cos(a) * r * 1.15, -Math.sin(a) * r * 0.78); x.lineTo(-0.08 + Math.cos(a + 0.2) * 0.44, -Math.sin(a + 0.2) * 0.36); } x.lineTo(0.05, 0.3); });
    for (const [dy, len] of [[0, 1], [0.07, 0.72]]) shape(FOAM, () => { x.moveTo(0.04, -0.28 + dy); x.quadraticCurveTo(-0.22, -0.66 * len, -0.78 * len, -0.74 * len); x.quadraticCurveTo(-0.44 * len, -0.5 * len, -0.2, -0.18 + dy); }, 0.05); // horns
    x.save(); x.translate(-0.06, 0.1); x.rotate(gape);
    shape('#8c1f3a', () => { x.moveTo(-0.1, -0.16); x.lineTo(0.34, -0.06); x.lineTo(0.44, 0.06); x.lineTo(-0.1, 0.1); }, 0); // mouth
    shape(BLUE, () => { x.moveTo(-0.2, -0.08); x.quadraticCurveTo(0.16, 0.05, 0.5, -0.03); x.quadraticCurveTo(0.68, 0.02, 0.54, 0.14); x.quadraticCurveTo(0.2, 0.28, -0.22, 0.2); });
    shape(SKY, () => { x.moveTo(-0.14, 0.1); x.quadraticCurveTo(0.2, 0.17, 0.53, 0.07); x.quadraticCurveTo(0.4, 0.2, -0.16, 0.17); }, 0);
    for (const q of [0.18, 0.31]) fang(q, 0, 0.032, -0.085); fang(0.45, -0.02, 0.036, -0.13);
    x.restore();
    shape(BLUE, () => { x.moveTo(-0.44, 0.2); x.quadraticCurveTo(-0.56, -0.2, -0.16, -0.32); x.quadraticCurveTo(0.08, -0.4, 0.22, -0.23); x.quadraticCurveTo(0.42, -0.2, 0.58, -0.24); x.quadraticCurveTo(0.82, -0.2, 0.76, 0.02); x.quadraticCurveTo(0.62, 0.12, 0.38, 0.05); x.quadraticCurveTo(0.12, 0.0, -0.06, 0.1); x.quadraticCurveTo(-0.2, 0.22, -0.44, 0.2); });
    shape(SKY, () => { x.moveTo(-0.38, -0.02); x.quadraticCurveTo(-0.3, -0.26, -0.06, -0.28); x.quadraticCurveTo(0.08, -0.3, 0.2, -0.17); x.quadraticCurveTo(0.42, -0.14, 0.62, -0.18); x.quadraticCurveTo(0.4, -0.06, 0.16, -0.08); x.quadraticCurveTo(-0.14, -0.1, -0.38, -0.02); }, 0);
    fang(0.6, 0.06, 0.045, 0.2); for (const q of [0.45, 0.32, 0.2]) fang(q, 0.04, 0.03, 0.09);
    shape(DEEP, () => { x.ellipse(0.66, -0.13, 0.045, 0.026, -0.3, 0, TAU); }, 0);
    shape('#fff27a', () => { x.moveTo(0.0, -0.13); x.quadraticCurveTo(0.12, -0.25, 0.27, -0.13); x.quadraticCurveTo(0.12, -0.07, 0.0, -0.13); }, 0.045);
    shape(DEEP, () => { x.ellipse(0.15, -0.145, 0.018, 0.045, 0, 0, TAU); }, 0);
    shape(DEEP, () => { x.moveTo(-0.08, -0.2); x.quadraticCurveTo(0.12, -0.32, 0.32, -0.15); x.quadraticCurveTo(0.12, -0.25, -0.08, -0.2); }, 0.02); // brow
    x.strokeStyle = DEEP; for (const [w, c] of [[0.07, DEEP], [0.034, FOAM]]) for (const s of [0, 1]) { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(0.62, -0.02 + s * 0.05); const q = Math.sin(t * 7 + s * 2) * 0.12; x.bezierCurveTo(0.5, 0.36 + q, 0.05, 0.3 - q + s * 0.2, -0.42 - s * 0.16, 0.42 + q + s * 0.24); x.stroke(); } // whiskers
    x.restore();
  }

  class Dragon {
    constructor(show, w) {
      const box = w.matte.box;
      this.t = 0; this.x = clamp(box.cx, 0.3, 0.7); this.R = Math.min(0.47 * show.U, 0.4 * show.W); this.spray = []; this.drops = null; this.copies = []; this.top = clamp(box.top, 0.12, 0.4);
      show.sound.play('surge'); show.sound.loop('water', { level: 0.6, fade: 0.3 }); show.shake(0.7);
      show.say('ザバァッ', show.clearSpot(this.x), 0.62, 0.13, '#2f9df0', { tilt: -0.1, life: 1.1, wait: 0.15 });
    }
    get layered() { return this.t < 4.6; }
    get left() { return clamp(1 - this.t / 4.4); }

    // Where the head is at time t. z runs from -1, behind you, to 1, in front.
    at(t, show) {
      const { W, H, U } = show, s = clamp((t - 0.1) / 3.1), a = 3.5 + s * TAU * 1.5, floor = show.floor * H;
      const p = { x: this.x * W + Math.cos(a) * this.R * (1 - 0.18 * s), y: floor + 0.14 * U + (this.top * H + 0.06 * U - floor - 0.14 * U) * (1 - Math.pow(1 - s, 1.5)) + 0.02 * U * Math.sin(t * 6), z: Math.sin(a) };
      p.k = 1 + 0.32 * p.z;
      const go = clamp((t - 3.2) / 0.5); // then straight at you
      if (go > 0) { const q = go * go; p.x += (0.5 * W - p.x) * q; p.y += (0.52 * H - p.y) * q; p.z = 1; p.k += 5.4 * q * go; }
      return p;
    }
    update(dt, show, w) {
      const { W, H, U } = show, was = this.t; this.t += dt; const { t } = this, now = at => was < at && t >= at;
      if (now(0.75)) show.sound.play('roar', { pitch: 1.35, level: 0.6 });
      if (now(3.2)) { show.say('グオォッ', 0.5, 0.24, 0.15, '#1766c6', { life: 0.6 }); show.sound.play('roar', { pitch: 1.15, level: 0.9 }); }
      if (now(3.66)) { show.flash('225,246,255', 1); show.shake(1); show.sound.play('splash'); show.sound.stop('water', 0.8); this.burst(show); this.drops = Array.from({ length: 17 }, (_, i) => ({ x: rnd(0.04, 0.96) * W, y: rnd(0.03, 0.8) * H, r: U * rnd(0.018, 0.058), wait: rnd(0.5, 1.6), v: 0 })); }
      if (t > 0.1 && t < 3.6) { const p = this.at(t, show); for (let i = 0; i < dt * 70; i++) this.spray.push({ x: p.x + rnd(-0.07, 0.07) * U, y: p.y + rnd(-0.05, 0.05) * U, vx: rnd(-0.3, 0.3) * U, vy: rnd(-0.45, 0.1) * U, r: rnd(0.003, 0.01) * U * p.k, t: 0, front: p.z > 0 }); }
      for (const s of this.spray) { s.t += dt; s.vy += 1.5 * U * dt; s.x += s.vx * dt; s.y += s.vy * dt; } this.spray = this.spray.filter(s => s.t < 1 && s.y < H * 1.1);
      if (this.drops) for (const d of this.drops) { d.wait -= dt; if (d.wait < 0) { d.v += (0.5 + 9 * d.r / U) * U * dt * 0.7; d.y += d.v * dt; d.r *= 1 - 0.12 * dt; } }
      return t < 6.4;
    }
    burst(show) { const { W, H, U } = show; for (let i = 0; i < 90; i++) { const a = rnd(0, TAU), v = rnd(0.5, 2) * U; this.spray.push({ x: W / 2, y: H / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.4 * U, r: rnd(0.005, 0.024) * U, t: 0, front: true }); } }

    // One picture of the half behind and one of the half in front, for the clones. Theirs come
    // a little later than yours, and are gone when the wave hits the lens.
    copy(show, front) {
      const { W, H } = show, k = 0.6, pad = 0.12, t = this.t - 0.22; if (t < 0.1 || t > 3.3) return null;
      const d = (this.copies[+front] = this.copies[+front] || { ...makeCanvas(Math.round(W * k * (1 + 2 * pad)), Math.round(H * k * (1 + 2 * pad))), pad, k });
      if (d.at !== this.t) { d.at = this.t; d.x.setTransform(1, 0, 0, 1, 0, 0); d.x.clearRect(0, 0, d.w, d.h); d.x.setTransform(k, 0, 0, k, pad * W * k, pad * H * k);
        const e = this.body(d.x, show, front, t), left = e && Math.max(0, Math.floor((e[0] + pad * W) * k)), top = e && Math.max(0, Math.floor((e[1] + pad * H) * k)); // stamp no more than what is painted
        d.box = e && [left, top, Math.min(d.w, (e[2] + pad * W) * k) - left, Math.min(d.h, (e[3] + pad * H) * k) - top]; if (d.box && (d.box[2] < 1 || d.box[3] < 1)) d.box = null;
      }
      return d;
    }
    // Paints one half, as it is at the moment `now`. Returns the space it takes: left, top, right, bottom.
    body(x, show, front, now = this.t) {
      const { U } = show, pts = [], n = 46;
      for (let i = n; i >= 0; i--) { // tail first
        const p = this.at(now - 0.05 - i * 0.03, show), s = 1 - i / n;
        pts.push([p.x, p.y, U * 0.066 * p.k * Math.min(1, 0.06 + 1.5 * Math.pow(s, 0.8)) * (s > 0.9 ? 1 - 2 * (s - 0.9) : 1), p.z > 0, i]);
      }
      if (now - n * 0.03 < 0.2 && now < 0.2) return null;
      let box = null; const takes = (px, py, r) => { const b = box || [px, py, px, py]; box = [Math.min(b[0], px - r), Math.min(b[1], py - r), Math.max(b[2], px + r), Math.max(b[3], py + r)]; };
      const runs = []; let run = null;
      pts.forEach((p, i) => { if (p[3] === front) { if (!run) runs.push((run = i ? [pts[i - 1]] : [])); run.push(p); } else { if (run) run.push(p); run = null; } });
      for (const r of runs) {
        for (const p of r) takes(p[0], p[1], p[2] * 2.4 + 0.05 * U);
        const fins = r.filter(p => p[4] % 3 === 0 && p[4] > 2 && p[4] < n - 3);
        for (const [grow, c] of [[0.012 * U, DEEP], [0, SKY]]) for (const p of fins) { // fins along the outer side
          const q = pts[Math.min(n, n - p[4] + 1)], a = Math.atan2(q[1] - p[1], q[0] - p[0]), side = a > -Math.PI / 2 && a < Math.PI / 2 ? -1 : 1, w = p[2];
          x.save(); x.translate(p[0], p[1]); x.rotate(a); x.beginPath(); x.moveTo(-0.9 * w, side * w * 0.8); x.lineTo(-1.5 * w - grow, side * (w * 1.75 + grow)); x.lineTo(0.7 * w + grow, side * w * 0.8); x.closePath(); x.fillStyle = c; x.fill(); if (grow) { x.strokeStyle = c; x.lineWidth = grow; x.stroke(); } x.restore();
        }
        x.fillStyle = DEEP; ribbon(x, r.map(p => [p[0], p[1], p[2] + 0.009 * U]));
        x.fillStyle = BLUE; ribbon(x, r); x.fillStyle = SKY; ribbon(x, r, 0.6, -0.2, -0.26); x.fillStyle = FOAM; ribbon(x, r, 0.13, -0.42, -0.5);
        x.save(); x.lineCap = 'round'; x.strokeStyle = 'rgba(220,247,255,.75)'; // water running along it
        for (let j = 0; j < 2; j++) { x.lineWidth = U * 0.005; x.setLineDash([U * 0.05, U * 0.07]); x.lineDashOffset = now * U * 0.9 + j * 30; path(x, r.map(p => [p[0] + p[2] * (j ? 0.5 : 0.12), p[1] + p[2] * (j ? 0.35 : 0.1)])); x.stroke(); }
        x.restore();
      }
      if (now > 0.2 && now < 3.72) { const p = this.at(now, show); if (p.z > 0 === front) { const q = this.at(now - 0.05, show), a = now > 3.2 ? Math.atan2(p.y - q.y, p.x - q.x) * 0.5 : Math.atan2(p.y - q.y, p.x - q.x), flip = Math.cos(a) < 0 ? -1 : 1, k = U * 0.3 * p.k, go = clamp((now - 3.2) / 0.4); x.save(); x.translate(p.x, p.y); x.rotate(a); x.scale(k, k * flip); dragonHead(x, 0.28 + 0.12 * Math.sin(now * 5) + 0.45 * go, now); x.restore(); takes(p.x, p.y, k * 1.25); } }
      return box;
    }
    water(x, show, front) { // the flooded floor
      const { W, H, U } = show, { t } = this, up = U * 0.17 * smooth(t / 0.55) * (1 - smooth((t - 4.3) / 1.1)); if (up < 1) return;
      const y = i => H * show.floor - up * (front ? 0.62 : 1) + Math.sin(i * 0.9 + t * (front ? 4.2 : -3.1)) * U * 0.012 + Math.sin(i * 0.37 + t * 2.3) * U * 0.01;
      const top = []; for (let i = 0; i <= 24; i++) top.push([W * i / 24, y(i)]);
      path(x, [...top, [W, H], [0, H]]); x.closePath(); x.fillStyle = front ? 'rgba(23,102,198,.72)' : 'rgba(11,62,134,.86)'; x.fill();
      for (const [w, c, d] of [[0.02, DEEP, 0], [0.011, FOAM, 0], [0.006, SKY, 0.032]]) { x.strokeStyle = c; x.lineWidth = w * U; path(x, top.map(([a, b]) => [a, b + d * U])); x.stroke(); }
    }
    sprayed(x, front) { for (const s of this.spray) if (s.front === front) { x.globalAlpha = clamp((1 - s.t) * 2.5); x.fillStyle = SKY; x.beginPath(); x.arc(s.x, s.y, s.r, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(s.x - s.r * 0.25, s.y - s.r * 0.25, s.r * 0.5, 0, TAU); x.fill(); } x.globalAlpha = 1; }
    back(x, show) {
      const { W, H, U } = show, p = smooth(this.t / 0.4) * (1 - smooth((this.t - 3.7) / 0.8));
      tone(x, W, H, this.x * W, H * 0.5, U * 1.4, [[0, [216, 236, 255]], [0.5, [150, 190, 235]], [1, [70, 100, 165]]], p);
      if (this.t < 3.72) { this.water(x, show, false); this.body(x, show, false); this.sprayed(x, false); } else this.water(x, show, false);
    }
    front(x, show) {
      const { W, H, U } = show, { t } = this;
      this.water(x, show, true); if (t < 3.72) this.body(x, show, true);
      const k = clamp((t - 3.5) / 0.16); // the wave that hits the lens
      if (k > 0 && t < 4.2) { x.save(); x.globalAlpha = 1 - smooth((t - 3.72) / 0.45); x.fillStyle = BLUE; x.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 40 * TAU, r = U * 1.5 * k * (0.9 + 0.2 * hash(i % 40)); x.lineTo(W / 2 + Math.cos(a) * r * W / U, H / 2 + Math.sin(a) * r * H / U); } x.fill(); x.translate(W / 2, H / 2); x.scale(W / U, H / U);
        for (const [n, c, from] of [[26, '#0d4da3', 0.1], [30, SKY, 0.16], [34, FOAM, 0.24]]) { x.fillStyle = c; for (let i = 0; i < n; i++) { const a = (i + hash(i + n)) / n * TAU, r0 = U * from * (0.6 + 0.9 * hash(i * 3 + n)), r1 = r0 + U * (0.25 + 0.5 * hash(i + n * 2)) * k, w = 0.012 + 0.03 * hash(i * 7 + n); x.beginPath(); x.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); x.lineTo(Math.cos(a - w) * r1, Math.sin(a - w) * r1); x.arc(Math.cos(a) * r1, Math.sin(a) * r1, r1 * Math.sin(w), a - Math.PI / 2, a + Math.PI / 2); x.fill(); } }
        x.restore(); }
      this.sprayed(x, true);
      if (this.drops && t > 3.8) this.lens(x, show);
    }
    // Drops left on the glass, each a tiny upside-down picture of the room.
    lens(x, show) {
      const { canvas, W, H } = show, fade = clamp((6.4 - this.t) / 0.5);
      if (!this.view) this.view = makeCanvas(Math.round(W / 6), Math.round(H / 6)); this.view.x.drawImage(canvas, 0, 0, this.view.w, this.view.h);
      x.save(); x.globalAlpha = fade;
      for (const d of this.drops) {
        const { r } = d, tall = 1 + Math.min(0.5, d.v / show.U); if (d.y > H + r * 2) continue;
        x.save(); x.translate(d.x, d.y); x.scale(1, tall); x.beginPath(); x.arc(0, 0, r, 0, TAU); x.save(); x.clip();
        x.save(); x.rotate(Math.PI); x.drawImage(this.view.c, this.view.w * clamp(d.x / W - 0.25, 0, 0.5), this.view.h * clamp(d.y / H - 0.25, 0, 0.5), this.view.w * 0.5, this.view.h * 0.5, -r, -r, 2 * r, 2 * r); x.restore();
        const g = x.createRadialGradient(-r * 0.25, -r * 0.35, r * 0.2, 0, 0, r); g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(0.72, 'rgba(120,200,255,.12)'); g.addColorStop(1, 'rgba(4,30,70,.62)'); x.fillStyle = g; x.fillRect(-r, -r, 2 * r, 2 * r); x.restore();
        x.fillStyle = 'rgba(255,255,255,.95)'; x.beginPath(); x.ellipse(-r * 0.36, -r * 0.42, r * 0.2, r * 0.13, -0.7, 0, TAU); x.fill(); x.restore();
      }
      x.restore();
    }
    end(show) { show.sound.stop('water', 0.3); }
  }

  /* ------------------------------------------------------------------ *
   *  Sharingan: your own eyes, changed. w.eyes comes from the face tracker.
   * ------------------------------------------------------------------ */

  // One iris of radius 1 around (0, 0). kind 0: three commas, 1: a pinwheel, 2: ripples.
  function iris(x, kind, spin) {
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [at, c] of kind === 2 ? [[0, '#efe6ff'], [0.6, '#b9a3e3'], [1, '#6a4f9e']] : [[0, '#ff5a3c'], [0.5, '#e0161c'], [0.86, '#9b0710'], [1, '#2a0004']]) g.addColorStop(at, c);
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 1, 0, TAU); x.fill();
    x.fillStyle = x.strokeStyle = '#0c0306';
    if (kind === 2) { x.lineWidth = 0.07; for (const r of [0.36, 0.58, 0.8]) { x.beginPath(); x.arc(0, 0, r, 0, TAU); x.stroke(); } x.beginPath(); x.arc(0, 0, 0.15, 0, TAU); x.fill(); x.lineWidth = 0.1; x.beginPath(); x.arc(0, 0, 0.96, 0, TAU); x.stroke(); return; }
    x.lineWidth = 0.13; x.beginPath(); x.arc(0, 0, 0.95, 0, TAU); x.stroke();
    x.save(); x.rotate(spin);
    if (kind === 0) {
      x.lineWidth = 0.035; x.beginPath(); x.arc(0, 0, 0.56, 0, TAU); x.stroke();
      for (let i = 0; i < 3; i++) { x.rotate(TAU / 3); x.beginPath(); x.arc(0.56, 0, 0.17, 0, TAU); x.fill(); x.beginPath(); x.moveTo(0.73, 0.02); x.quadraticCurveTo(0.76, -0.3, 0.46, -0.46); x.quadraticCurveTo(0.54, -0.2, 0.42, -0.06); x.fill(); }
      x.beginPath(); x.arc(0, 0, 0.2, 0, TAU); x.fill();
    } else {
      for (let i = 0; i < 3; i++) { x.rotate(TAU / 3); x.beginPath(); x.moveTo(-0.16, -0.12); x.bezierCurveTo(0.1, -0.5, 0.5, -0.72, 0.9, -0.3); x.bezierCurveTo(0.6, -0.42, 0.34, -0.2, 0.2, 0.14); x.closePath(); x.fill(); }
      x.fillStyle = '#d5121b'; x.beginPath(); x.arc(0, 0, 0.13, 0, TAU); x.fill();
    }
    x.restore();
  }
  const EYES = [{ name: 'Sharingan', kanji: '写輪眼', rgb: '214,18,30', cry: 'キィィン' }, { name: 'Mangekyo Sharingan', kanji: '万華鏡写輪眼', rgb: '214,18,30', cry: 'キィィン' }, { name: 'Rinnegan', kanji: '輪廻眼', rgb: '150,110,230', cry: 'ゴォォン' }];

  class Sharingan {
    constructor(show, w) { this.kind = 0; this.life = 11; this.open(show, w); }
    get left() { return clamp(1 - this.t / this.life); }
    get plain() { return true; }
    get on() { return smooth(this.t / 0.25) * smooth((this.life - this.t) / 0.5); }
    get look() { return EYES[this.kind]; }
    again(show, w) { this.kind = (this.kind + 1) % EYES.length; this.open(show, w); }
    open(show, w) {
      this.t = 0; this.eyes = w.eyes; this.seen = 0; this.cut = 1.55;
      show.sound.play('eyes', { deep: this.kind }); show.flash(this.look.rgb, 0.55);
      show.say(this.look.cry, 0.5, this.bandY(show) - 0.2, 0.12, `rgb(${this.look.rgb})`, { tilt: -0.08, life: 1.2, wait: 0.12 });
    }
    bandY(show) { return show.W < show.H ? 0.42 : 0.5; }
    update(dt, show, w) {
      this.t += dt;
      if (w.eyes) { this.eyes = w.eyes; this.seen = 1; } else this.seen = Math.max(0, this.seen - dt / 0.25);
      return this.t < this.life;
    }
    spin(boost) { return this.t * 1.5 + boost * 9 * Math.pow(clamp(1 - this.t / 0.9), 2); }

    // Paints both eyes where they are; `s` turns frame heights into pixels.
    paint(x, eyes, s, alpha, glow) {
      for (const e of eyes) {
        x.save(); x.globalAlpha = alpha; x.beginPath(); e.lid.forEach(p => x.lineTo(p.x * s, p.y * s)); x.closePath(); x.clip();
        const r = e.r * s * 1.07;
        if (this.kind === 2) { x.fillStyle = 'rgba(196,178,236,.85)'; x.fillRect((e.x - e.r * 3) * s, (e.y - e.r * 3) * s, e.r * 6 * s, e.r * 6 * s); x.strokeStyle = 'rgba(12,3,6,.8)'; x.lineWidth = r * 0.08; for (const k of [1.35, 1.75]) { x.beginPath(); x.arc(e.x * s, e.y * s, r * k, 0, TAU); x.stroke(); } }
        x.translate(e.x * s, e.y * s); x.scale(r, r); iris(x, this.kind, this.spin(1));
        const shade = x.createLinearGradient(0, -1, 0, 0.3); shade.addColorStop(0, 'rgba(10,0,4,.62)'); shade.addColorStop(1, 'rgba(10,0,4,0)'); x.fillStyle = shade; x.fillRect(-3, -1.2, 6, 1.6); // under the lid
        x.fillStyle = 'rgba(255,255,255,.92)'; x.beginPath(); x.ellipse(-0.34, -0.4, 0.17, 0.12, -0.6, 0, TAU); x.fill();
        x.restore();
        if (glow) light(x, e.x * s, e.y * s, r * 4.2, this.look.rgb, glow * alpha);
      }
    }
    front(x, show, w) {
      const { W, H, U } = show, { t, on } = this;
      tone(x, W, H, W / 2, H * 0.45, Math.hypot(W, H) * 0.62, this.kind === 2 ? [[0, [255, 255, 255]], [0.55, [222, 206, 250]], [1, [92, 66, 140]]] : [[0, [255, 255, 255]], [0.55, [255, 206, 200]], [1, [126, 26, 38]]], on * (0.85 + 0.15 * Math.sin(t * 5)));
      if (this.eyes && this.seen > 0) this.paint(x, this.eyes, H, on * this.seen, 0.5 + 0.12 * Math.sin(t * 7));
      if (t < this.cut && this.eyes) this.closeUp(x, show, w);
    }

    // The manga close-up: a slanted panel with only the eyes in colour.
    closeUp(x, show, w) {
      const { W, H, U } = show, { t, eyes: [a, b] } = this, into = quick(t / 0.16), out = smooth((t - this.cut + 0.2) / 0.2), my = this.bandY(show) * H, half = Math.min(0.17 * H, 0.3 * W), lean = 0.11 * W * 0.5;
      const gap = Math.hypot(b.x - a.x, b.y - a.y) || 0.1, zoom = (0.42 + 0.03 * t) * Math.min(W, H * 1.35) / (gap * H), cx = (a.x + b.x) / 2 * H, cy = (a.y + b.y) / 2 * H, roll = Math.atan2(b.y - a.y, b.x - a.x);
      const edge = (h, grow) => { const l = -W * 0.03 + W * 1.06 * out, r = -W * 0.03 + W * 1.06 * into; x.beginPath(); x.moveTo(l, my - h + lean * (1 - 2 * l / W) - grow); x.lineTo(r, my - h + lean * (1 - 2 * r / W) - grow); x.lineTo(r, my + h + lean * (1 - 2 * r / W) + grow); x.lineTo(l, my + h + lean * (1 - 2 * l / W) + grow); x.closePath(); };
      x.save(); x.fillStyle = INK; edge(half, U * 0.026); x.fill(); x.fillStyle = '#fff'; edge(half, U * 0.016); x.fill(); x.fillStyle = INK; edge(half, U * 0.005); x.fill();
      edge(half, 0); x.clip();
      x.save(); x.translate(W / 2, my); x.rotate(Math.abs(roll) < 0.6 ? -roll : 0); x.scale(zoom, zoom); x.translate(-cx, -cy); x.drawImage(w.frame, 0, 0, W, H); x.globalCompositeOperation = 'overlay'; x.globalAlpha = 0.75; x.drawImage(w.frame, 0, 0, W, H); x.restore(); // twice, for contrast
      x.globalCompositeOperation = 'saturation'; x.fillStyle = '#808080'; x.fillRect(0, my - H / 2, W, H);
      x.globalCompositeOperation = 'multiply'; const g = x.createLinearGradient(0, my - half, 0, my + half); g.addColorStop(0, '#4a4657'); g.addColorStop(0.3, '#fff'); g.addColorStop(0.72, '#fff'); g.addColorStop(1, '#5d596b'); x.fillStyle = g; x.fillRect(0, my - H / 2, W, H);
      x.fillStyle = this.dots(x, U); x.fillRect(0, my - H / 2, W, H);
      x.globalCompositeOperation = 'source-over';
      x.save(); x.translate(W / 2, my); x.rotate(Math.abs(roll) < 0.6 ? -roll : 0); x.scale(zoom, zoom); x.translate(-cx, -cy); this.paint(x, this.eyes, H, 1, 0.42); x.restore();
      x.restore();
    }
    dots(x, U) { // screentone
      const d = Math.max(4, Math.round(U * 0.0085)); if (!this.tone || this.tone.d !== d) { const { c, x: q } = makeCanvas(d * 2, d * 2); q.fillStyle = '#6f6b7d'; for (const [a, b] of [[d / 2, d / 2], [d * 1.5, d * 1.5]]) { q.beginPath(); q.arc(a, b, d * 0.27, 0, TAU); q.fill(); } this.tone = { d, p: x.createPattern(c, 'repeat') }; }
      return this.tone.p;
    }
  }

  Cloak.warm = show => show.painter('cloak', CLOAK_FRAG);

  NJ.jutsu = { swap: Swap, cloak: Cloak, dragon: Dragon, sharingan: Sharingan };
})(window);
