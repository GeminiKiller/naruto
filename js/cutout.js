/*
 * cutout.js: separates the person from the room.
 *
 *  Matte   turns MediaPipe's small, soft mask into a steady one.
 *  Cutout  lifts the person out of the frame with clean edges, and can relight
 *          them to belong in another place.
 *  Room    remembers what is behind the person, so they can vanish from it.
 */
(function (root) {
  'use strict';
  const NJ = (root.NJ = root.NJ || {});

  const { clamp } = NJ.seals;

  function makeCanvas(w, h, options) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d', options);
    x.imageSmoothingQuality = 'high';
    return { c, x, w, h };
  }

  /* ------------------------------------------------------------------ *
   *  Matte
   * ------------------------------------------------------------------ */
  const SURELY = 0.93, SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  class Matte {
    constructor() { this.ready = false; }

    // values: Float32Array of person confidence, 0..1. hands: from seals.js.
    // bare: optional, the cells that look exactly like the empty room (Room.bare).
    update(values, w, h, hands, aspect, bare) {
      if (!this.ready || this.w !== w || this.h !== h) {
        this.w = w; this.h = h;
        this.soft = new Float32Array(w * h);
        this.small = makeCanvas(w, h);
        this.image = this.small.x.createImageData(w, h);
        this.ready = true;
        this.soft.set(values);
      }
      if (bare) values = this.withoutRoom(values, w, h, bare);
      values = this.withoutStrays(values, w, h, hands, aspect);
      const s = this.soft, d = this.image.data;
      let area = 0, sx = 0, x0 = w, x1 = 0, y0 = h;
      for (let i = 0; i < s.length; i++) {
        // Follow real movement at once, but smooth out flicker around still edges.
        const diff = values[i] - s[i];
        s[i] += diff * (Math.abs(diff) > 0.4 ? 0.9 : 0.5);
        const v = s[i];
        d[i * 4 + 3] = v * 255;
        if (v > 0.5) {
          const x = i % w, y = (i / w) | 0;
          area++; sx += x;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y;
        }
      }
      this.small.x.putImageData(this.image, 0, 0);
      this.area = area / s.length;
      this.box = area ? { cx: sx / area / w, left: x0 / w, right: (x1 + 1) / w, top: y0 / h } : null;
      this.mouth = area ? this.findMouth(y0, aspect) : null;
      if (hands && hands.length && this.area > 0.01) this.addHands(hands, aspect);
      return this;
    }

    // Follows the silhouette down from the crown until it is as wide as a head.
    // Returns frame fractions; the fireball starts here.
    findMouth(y0, aspect) {
      const { soft: s, w, h } = this;
      let c = -1, wide = 0;
      for (let y = y0; y < h; y++) {
        let best = null;
        for (let x = 0; x < w; x++) if (s[y * w + x] > 0.5) {
          const from = x; while (x < w && s[y * w + x] > 0.5) x++;
          const gap = c < 0 ? from - x : c < from ? from - c : c > x ? c - x : 0; // first row: the longest run
          if (!best || gap < best.gap) best = { from, to: x, gap };
        }
        if (!best) break;
        c = c < 0 ? (best.from + best.to) / 2 : c + ((best.from + best.to) / 2 - c) * 0.4;
        wide = Math.max(wide, best.to - best.from);
        if (y - y0 > 0.75 * wide * h * aspect / w) break;
      }
      const head = clamp(wide / w * aspect, 0.1, 0.55); // head width in frame heights
      return { x: c / w, y: clamp(y0 / h + head, 0.1, 0.85), head }; // measured on 194 faces
    }

    // The model often takes a lamp or a shelf beside you for a part of you. Where the
    // picture still matches the empty room it is the room, unless the model is certain:
    // your shirt may be the colour of the wall. Even then a small matching patch on the
    // outline goes if it has a pattern, or stands out from the part of you next to it.
    withoutRoom(values, w, h, bare) {
      const n = w * h;
      if (!this.trimmed || this.trimmed.length !== n) { this.trimmed = new Float32Array(n); this.seen = new Uint8Array(n); this.line = new Int32Array(n); }
      const { trimmed: out, seen, line } = this; let area = 0;
      out.set(values); seen.fill(0);
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
        if (values[i] > 0.5) area++;
        if (!bare[i] || values[i] >= SURELY) continue;
        let near = 0; // a lone matching cell is chance, a patch of them is the wall
        for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) near += bare[b * w + a] ? 1 : 0;
        if (near >= 6) out[i] = 0;
      }
      const { now } = bare, apart = (a, b) => Math.max(Math.abs(now[a * 4] - now[b * 4]), Math.abs(now[a * 4 + 1] - now[b * 4 + 1]), Math.abs(now[a * 4 + 2] - now[b * 4 + 2]));
      for (let i = 0; i < n; i++) {
        if (seen[i] || bare[i] < 2 || out[i] < 0.5) continue;
        let a = 0, b = 1, open = false, pattern = 0, sides = 0, step = 0; line[0] = i; seen[i] = 1;
        while (a < b) {
          const c = line[a++], x = c % w, y = (c / w) | 0;
          pattern = Math.max(pattern, apart(i, c));
          for (const [dx, dy] of SIDES) {
            const u = x + dx, v = y + dy, d = v * w + u;
            if (u < 0 || v < 0 || u >= w || v >= h) continue;
            if (out[d] < 0.5) open = true;
            else if (bare[d] < 2) { // you are next to it: compare the two, a little apart
              const p = x + 3 * dx, q = y + 3 * dy;
              if (p >= 0 && q >= 0 && p < w && q < h && out[q * w + p] >= 0.5) { sides++; step += apart(c, q * w + p); }
            } else if (!seen[d]) { seen[d] = 1; line[b++] = d; }
          }
        }
        if (open && b >= 12 && b < 0.04 * area && (pattern > 30 || step > 36 * Math.max(4, sides))) for (let k = 0; k < b; k++) out[line[k]] = 0;
      }
      return out;
    }

    // Lamps, clocks and posters sometimes pass for people. Drop every separate
    // patch that is small next to the largest one, unless it is a hand.
    withoutStrays(values, w, h, hands, aspect) {
      const n = w * h;
      if (!this.label || this.label.length !== n) { this.label = new Uint8Array(n); this.queue = new Int32Array(n); this.clean = new Float32Array(n); }
      const { label, queue, clean } = this, sizes = [0], SURE = 0.5;
      label.fill(0);
      for (let i = 0; i < n; i++) {
        if (label[i] || values[i] < SURE || sizes.length > 250) continue;
        const id = sizes.length; let a = 0, b = 1; queue[0] = i; label[i] = id;
        while (a < b) {
          const c = queue[a++], x = c % w;
          if (x > 0 && !label[c - 1] && values[c - 1] >= SURE) { label[c - 1] = id; queue[b++] = c - 1; }
          if (x < w - 1 && !label[c + 1] && values[c + 1] >= SURE) { label[c + 1] = id; queue[b++] = c + 1; }
          if (c >= w && !label[c - w] && values[c - w] >= SURE) { label[c - w] = id; queue[b++] = c - w; }
          if (c < n - w && !label[c + w] && values[c + w] >= SURE) { label[c + w] = id; queue[b++] = c + w; }
        }
        sizes.push(b);
      }
      const keep = sizes.map(v => v > 0.12 * Math.max(...sizes));
      for (const { p } of hands || []) for (const q of p) {
        const x = Math.round(q.x / aspect * w), y = Math.round(q.y * h);
        if (x >= 0 && x < w && y >= 0 && y < h) keep[label[y * w + x]] = true;
      }
      keep[0] = false;

      // Copy what stays, then its soft edge: up to four cells further out.
      let end = 0;
      for (let i = 0; i < n; i++) { const on = keep[label[i]]; clean[i] = on ? values[i] : 0; label[i] = on ? 1 : 0; if (on) queue[end++] = i; }
      for (let from = 0, step = 0; step < 4; step++) {
        const stop = end;
        for (; from < stop; from++) {
          const c = queue[from], x = c % w;
          for (const d of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) {
            if (d >= 0 && d < n && !label[d]) { label[d] = 1; clean[d] = values[d]; queue[end++] = d; }
          }
        }
      }
      return clean;
    }

    // The mask often drops raised hands. We know where they are, so draw them in.
    addHands(hands, aspect) {
      const { x, w, h } = this.small;
      x.save();
      x.scale(w / aspect, h);
      x.lineCap = x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = '#000';
      for (const { p, size } of hands) {
        x.beginPath();
        [0, 1, 5, 9, 13, 17].forEach((i, n) => (n ? x.lineTo(p[i].x, p[i].y) : x.moveTo(p[i].x, p[i].y)));
        x.closePath(); x.lineWidth = size * 0.16; x.fill(); x.stroke();
        x.lineWidth = size * 0.19;
        for (const f of [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]) {
          x.beginPath(); f.forEach((i, n) => (n ? x.lineTo(p[i].x, p[i].y) : x.moveTo(p[i].x, p[i].y))); x.stroke();
        }
      }
      x.restore();
    }
    get canvas() { return this.small.c; }
  }

  /* ------------------------------------------------------------------ *
   *  Cutout (WebGL2, with a plain canvas fallback)
   * ------------------------------------------------------------------ */
  const VERT = `#version 300 es
  in vec2 p; out vec2 uv;
  void main(){ uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

  const FRAG = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D uFrame, uMask;
  uniform vec2 uPx, uCell, uSun;     // one frame pixel, one mask cell, direction of the light
  uniform vec3 uTint, uLift, uRim;
  uniform float uPaint, uRimSize, uSat;

  float mask(vec2 q){ return texture(uMask, q).a; }
  float lum(vec3 c){ return dot(c, vec3(.299, .587, .114)); }

  void main(){
    vec3 here = texture(uFrame, uv).rgb;

    // Well inside or well outside the person there is nothing to refine.
    float lo = 1., hi = 0.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { float m = mask(uv + vec2(float(x), float(y)) * uCell * 2.5); lo = min(lo, m); hi = max(hi, m); }
    if (hi < .05) { o = vec4(0.); return; }
    if (lo > .97 && uPaint == 0. && uRimSize == 0.) { o = vec4(here, 1.); return; }

    // Snap the soft mask to the edges in the picture: neighbours only count
    // when they look like this pixel.
    float a = 0., wa = 0.; vec3 smoothed = vec3(0.); float wc = 0.;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      vec2 off = vec2(float(x), float(y));
      vec3 c = texture(uFrame, uv + off * uCell).rgb, d = c - here;
      float w = exp(-dot(d, d) * 46. - dot(off, off) * .2);
      a += w * mask(uv + off * uCell); wa += w;
      if (uPaint > 0.) {
        vec3 n = texture(uFrame, uv + off * uPx * 2.2).rgb, e = n - here;
        float v = exp(-dot(e, e) * 30.); smoothed += v * n; wc += v;
      }
    }
    a = smoothstep(.36, .72, a / wa);
    if (a < .004) { o = vec4(0.); return; }

    // Along the outline, borrow colour from further inside so that no trace of
    // the old background comes along.
    vec2 g = vec2(mask(uv + vec2(uCell.x, 0.)) - mask(uv - vec2(uCell.x, 0.)),
                  mask(uv + vec2(0., uCell.y)) - mask(uv - vec2(0., uCell.y)));
    vec2 inward = length(g) > .02 ? normalize(g) : vec2(0.);
    vec3 col = mix(texture(uFrame, uv + inward * uPx * 5.).rgb, here, smoothstep(.55, 1., a));

    if (uPaint > 0.) {
      // Settle the photo into a painted scene: flatter areas, stepped light, ink lines.
      vec3 s = mix(col, smoothed / wc, .85 * smoothstep(.5, 1., a));
      float l = max(lum(s), .001), n = 6., q = l * n;
      float stepped = (floor(q) + smoothstep(.32, .68, fract(q))) / n;
      vec3 p = s * mix(1., stepped / l, .55);
      float ex = lum(texture(uFrame, uv + vec2(uPx.x * 1.6, 0.)).rgb) - lum(texture(uFrame, uv - vec2(uPx.x * 1.6, 0.)).rgb);
      float ey = lum(texture(uFrame, uv + vec2(0., uPx.y * 1.6)).rgb) - lum(texture(uFrame, uv - vec2(0., uPx.y * 1.6)).rgb);
      p *= 1. - .5 * smoothstep(.13, .42, length(vec2(ex, ey)));
      col = mix(col, p, uPaint);
    }

    col = mix(vec3(lum(col)), col, uSat);
    col = col * uTint + uLift;

    // Light from the scene catches the side that faces it; the far side falls off.
    if (uRimSize > 0.) {
      float lit = 0., dark = 0.;
      for (int i = 1; i <= 8; i++) {
        float k = float(i) * .2;
        lit += 1. - mask(uv + uSun * uRimSize * k); dark += 1. - mask(uv - uSun * uRimSize * k * 3.);
      }
      col *= 1. - .34 * dark / 8.;
      col += uRim * pow(lit / 8., 2.2) * (.55 + .5 * lum(col));
    }
    o = vec4(clamp(col, 0., 1.) * a, a);
  }`;

  const NATURAL = { tint: [1, 1, 1], lift: [0, 0, 0], rim: [0, 0, 0], sun: [0, 0], rimSize: 0, paint: 0, sat: 1 };

  class Cutout {
    constructor() {
      this.gl = null;
      try { this.start(); } catch (e) { console.warn('Clean edges are off:', e.message); this.gl = null; }
    }
    start() {
      const c = (this.canvas = document.createElement('canvas'));
      const gl = c.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: true });
      if (!gl) throw new Error('no WebGL2');
      const build = (type, src) => {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
        return s;
      };
      const pr = gl.createProgram();
      gl.attachShader(pr, build(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, build(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) || 'link');
      gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const at = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
      this.u = {};
      for (const n of ['uFrame', 'uMask', 'uPx', 'uCell', 'uSun', 'uTint', 'uLift', 'uRim', 'uPaint', 'uRimSize', 'uSat']) this.u[n] = gl.getUniformLocation(pr, n);
      this.tex = [0, 1].map(i => {
        const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
        for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        return t;
      });
      gl.uniform1i(this.u.uFrame, 0); gl.uniform1i(this.u.uMask, 1);
      c.addEventListener('webglcontextlost', e => { e.preventDefault(); this.gl = null; });
      c.addEventListener('webglcontextrestored', () => { try { this.start(); } catch (e) { this.gl = null; } });
      this.gl = gl;
    }

    // Returns a canvas the size of `frame` holding only the person.
    render(frame, matte, look = NATURAL) {
      return this.gl ? this.renderGL(frame, matte, look) : this.render2D(frame, matte);
    }

    renderGL(frame, matte, look) {
      const gl = this.gl, u = this.u, c = this.canvas, m = matte.canvas;
      if (c.width !== frame.width || c.height !== frame.height) { c.width = frame.width; c.height = frame.height; }
      gl.viewport(0, 0, c.width, c.height);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex[0]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tex[1]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, m);
      gl.uniform2f(u.uPx, 1 / c.width, 1 / c.height); gl.uniform2f(u.uCell, 1 / m.width, 1 / m.height);
      gl.uniform2f(u.uSun, look.sun[0], look.sun[1] * c.width / c.height);
      gl.uniform3fv(u.uTint, look.tint); gl.uniform3fv(u.uLift, look.lift); gl.uniform3fv(u.uRim, look.rim);
      gl.uniform1f(u.uPaint, look.paint); gl.uniform1f(u.uRimSize, look.rimSize); gl.uniform1f(u.uSat, look.sat);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return c;
    }

    render2D(frame, matte) {
      if (!this.flat || this.flat.w !== frame.width || this.flat.h !== frame.height) this.flat = makeCanvas(frame.width, frame.height);
      const { c, x, w, h } = this.flat;
      x.globalCompositeOperation = 'copy'; x.drawImage(matte.canvas, 0, 0, w, h);
      x.globalCompositeOperation = 'source-in'; x.drawImage(frame, 0, 0, w, h);
      return c;
    }
  }

  /* ------------------------------------------------------------------ *
   *  Room
   * ------------------------------------------------------------------ */
  class Room {
    constructor() { this.known = 0; this.size = ''; this.alone = 0; }

    resize(w, h) {
      if (this.size === w + 'x' + h) return;
      this.size = w + 'x' + h;
      const old = this.plate, known = this.known, doubt = this.doubt;
      for (const n of ['plate', 'seen', 'full', 'patch']) this[n] = makeCanvas(w, h);
      const grid = (this.grid = makeCanvas(Math.round(64 * Math.min(1, w / h)), Math.round(64 * Math.min(1, h / w)), { willReadFrequently: true }));
      grid.image = grid.x.createImageData(grid.w, grid.h);
      for (const n of ['doubt', 'near', 'row']) this[n] = new Uint8Array(grid.w * grid.h);
      this.steps = [];
      for (const k of [2, 4, 8]) this.steps.push(makeCanvas(Math.ceil(w / k), Math.ceil(h / k)));
      this.probe = makeCanvas(32, 18, { willReadFrequently: true }); this.scout = makeCanvas(grid.w, grid.h, { willReadFrequently: true });
      this.guess = makeCanvas(160, 90, { willReadFrequently: true });
      this.forget();
      if (old && Math.abs(old.w / old.h - w / h) < 0.02) {
        this.plate.x.drawImage(old.c, 0, 0, w, h); this.known = known;
        if (doubt.length === this.doubt.length) this.doubt.set(doubt);
      }
    }
    forget() {
      if (this.plate) { this.plate.x.clearRect(0, 0, this.plate.w, this.plate.h); this.doubt.fill(1); }
      this.known = 0; this.stale = this.miniOld = true; this.odd = 0; this.anchor = null;
    }

    // Did the camera itself move, as a phone in the hand does? Then what is seen now fits
    // the first view better a little to the side than in place. The part of the room behind
    // you has moved along, so what was remembered of it is worth nothing.
    moved() {
      const { x, w, h } = this.scout;
      x.globalCompositeOperation = 'copy'; x.drawImage(this.seen.c, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data, now = new Float32Array(w * h);
      let sum = 0, n = 0;
      for (let i = 0; i < now.length; i++) { const on = d[i * 4 + 3] > 240; now[i] = on ? d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11 : -1; if (on) { sum += now[i]; n++; } }
      const level = n ? sum / n : 1; for (let i = 0; i < now.length; i++) if (now[i] >= 0) now[i] *= 110 / Math.max(level, 8); // the exposure does not matter
      const was = this.anchor; if (!was) { this.anchor = now; return false; }
      const gap = (dx, dy) => { let t = 0, m = 0; for (let j = Math.max(0, -dy); j < h - Math.max(0, dy); j++) for (let i = Math.max(0, -dx); i < w - Math.max(0, dx); i++) { const a = was[j * w + i], b = now[(j + dy) * w + i + dx]; if (a >= 0 && b >= 0) { t += Math.abs(a - b); m++; } } return m > w * h * 0.12 ? t / m : Infinity; };
      const here = gap(0, 0); if (!(here > 2.2)) return false;
      let best = here; for (const r of [1, 2, 4]) for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) best = Math.min(best, gap(dx, dy));
      if (best > here * 0.7) return false;
      this.anchor = now; return true;
    }

    // The person's silhouette grown by `m` pixels, used as a stamp.
    static stamp(x, matte, w, h, m) {
      for (const [dx, dy] of [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m], [m, m], [-m, m], [m, -m], [-m, -m]]) x.drawImage(matte.canvas, dx, dy, w, h);
    }

    // Your shadow, and thin things that the outline misses, stay close to you. So what was
    // seen of the room while you were well away from it beats what is seen there now.
    // On a coarse grid, `near` marks what is close to you now and `doubt` what was never
    // seen without you close by.
    around(matte) {
      const { near, row, grid: { x, w, h } } = this, n = near.length, r = Math.round(0.12 * w);
      x.globalCompositeOperation = 'copy'; x.drawImage(matte.canvas, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data;
      row.fill(0); near.fill(0);
      for (let i = 0; i < n; i++) if (d[i * 4 + 3] > 90) row.fill(1, i - Math.min(r, i % w), i + Math.min(r, w - 1 - i % w) + 1);
      for (let i = 0; i < n; i++) if (row[i]) for (let j = Math.max(i % w, i - r * w); j <= i + r * w && j < n; j += w) near[j] = 1;
    }
    stencil(on) {
      const { near, doubt, grid: { x, c, image } } = this;
      for (let i = 0; i < near.length; i++) image.data[i * 4 + 3] = on(near[i], doubt[i]) ? 255 : 0;
      x.putImageData(image, 0, 0);
      return c;
    }
    get better() { return this.stencil((near, doubt) => near && !doubt); }

    glance(src) { // a very small copy
      const { x, w, h } = this.probe;
      x.globalCompositeOperation = 'copy'; x.drawImage(src, 0, 0, w, h);
      return x.getImageData(0, 0, w, h).data;
    }

    // Nobody in view: did they leave, or did the person model lose them for a moment? If
    // they left, the place where their head was looks different now. Otherwise it hardly
    // changes from one look to the next, and they must not be learned as part of the room.
    lost(frame, matte, now) {
      const { w, h } = this.probe, view = this.glance(frame), was = this.view;
      this.view = view;
      const change = (a, b, shift) => { // average over the head, `shift` cells to the side
        let sum = 0, n = 0;
        for (const i of this.head) {
          const q = i % w + shift, j = (i + shift) * 4, k = i * 4;
          if (q >= 0 && q < w) { n++; sum += Math.max(Math.abs(a[j] - b[k]), Math.abs(a[j + 1] - b[k + 1]), Math.abs(a[j + 2] - b[k + 2])); }
        }
        return n ? sum / n : 255;
      };
      if (matte.area >= 0.015) {
        const m = this.glance(matte.canvas), neck = Math.floor(h * (0.4 + 0.6 * matte.box.top));
        this.head = []; for (let i = 0; i < w * neck; i++) if (m[i * 4 + 3] > 230) this.head.push(i);
        this.contrast = Math.min(change(view, view, -8), change(view, view, 8)); // how much they stand out
        this.still = this.head.length > 4; this.gone = 0;
        return false;
      }
      this.gone = this.gone || now;
      if (this.still) this.still = now - this.gone < 4000 && Math.min(...[-2, -1, 0, 1, 2].map(s => change(view, was, s))) < this.contrast / 2;
      return this.still;
    }

    // Adds whatever is visible around the person in this frame.
    learn(frame, matte) {
      this.resize(frame.width, frame.height);
      if (this.lost(frame, matte, performance.now())) return;
      const { x, w, h, c } = this.seen, p = this.plate.x;
      x.globalCompositeOperation = 'copy'; x.drawImage(frame, 0, 0);
      // Rub out the person with a wide margin, so their edges never stain the wall. While
      // nobody is there, whatever still passes for a person is a lamp or a poster.
      this.alone = matte.area < 0.015 ? this.alone + 1 : 0;
      x.globalCompositeOperation = 'destination-out'; if (this.alone < 3) Room.stamp(x, matte, w, h, w * 0.022);
      x.globalCompositeOperation = 'source-over';
      if (this.moved()) { const { anchor } = this; this.forget(); this.anchor = anchor; }
      if (!this.compare()) return;
      p.globalCompositeOperation = 'destination-over'; p.drawImage(c, 0, 0); // new parts count at once
      p.globalCompositeOperation = 'source-over';

      // So does the first good look at a part that was in doubt.
      const { doubt, near, patch: { x: t, c: good } } = this;
      this.around(matte);
      t.globalCompositeOperation = 'copy'; t.drawImage(this.stencil((near, doubt) => doubt && !near), 0, 0, w, h);
      t.globalCompositeOperation = 'source-in'; t.drawImage(c, 0, 0);
      p.drawImage(good, 0, 0);
      for (let i = 0; i < near.length; i++) if (!near[i]) doubt[i] = 0;

      // The rest follows gently, except close to you where a better look is known.
      x.globalCompositeOperation = 'destination-out'; x.drawImage(this.better, 0, 0, w, h); x.globalCompositeOperation = 'source-over';
      p.globalAlpha = 0.34; p.drawImage(c, 0, 0); p.globalAlpha = 1;
      this.stale = this.miniOld = true;
    }

    // Compares what is seen now with what is remembered: measures how much is
    // known, follows the camera's exposure, and notices when the camera moved.
    compare() {
      const { w, h } = this.probe, p = this.glance(this.plate.c), s = this.glance(this.seen.c), ratio = [[], [], []];
      let full = 0, n = 0, off = 0;
      for (let i = 0; i < p.length; i += 4) {
        if (p[i + 3] > 200 || s[i + 3] > 200) full++;
        if (p[i + 3] < 240 || s[i + 3] < 240) continue;
        for (let k = 0; k < 3; k++) if (p[i + k] > 24 && p[i + k] < 235 && s[i + k] < 250) ratio[k].push(s[i + k] / p[i + k]);
      }
      this.known = full / (w * h);

      // Webcams brighten and darken as people come and go. Scale the whole memory
      // by the change, so the part behind the person still matches the rest.
      const gain = ratio.map(r => (r.length < 30 ? 1 : Math.min(2, Math.max(0.5, r.sort((a, b) => a - b)[r.length >> 1]))));
      for (let i = 0; i < p.length; i += 4) if (p[i + 3] >= 240 && s[i + 3] >= 240) { n++; for (let k = 0; k < 3; k++) off += Math.abs(p[i + k] * gain[k] - s[i + k]) / 3; }
      this.odd = n > 40 && off / n > 26 ? this.odd + 1 : 0;
      if (this.odd >= 3) { this.forget(); return true; }
      if (this.odd) return false; // something big changed: wait and see
      if (gain.some(g => Math.abs(g - 1) > 0.012)) this.expose(gain);
      return true;
    }
    expose(gain) {
      const { x, w, h, c } = this.plate, t = this.patch.x, rgb = f => `rgb(${gain.map(g => f(g) * 255).join(',')})`;
      t.globalCompositeOperation = 'copy'; t.drawImage(c, 0, 0);
      x.globalCompositeOperation = 'multiply'; x.fillStyle = rgb(g => Math.min(1, g)); x.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'color-dodge'; x.fillStyle = rgb(g => 1 - 1 / Math.max(1, g)); x.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'destination-in'; x.drawImage(this.patch.c, 0, 0); // unknown parts stay unknown
      x.globalCompositeOperation = 'source-over';
    }

    // Marks the cells of a small picture that look like the empty room, after allowing
    // for a change in the camera's exposure: 1 much alike, 2 the same. `now` holds the
    // picture's colours. Null while too little is known.
    bare(small, matte) {
      if (this.known < 0.3 || !matte.ready) return null;
      const { c, x, w, h } = small, n = w * h, now = x.getImageData(0, 0, w, h).data;
      if (!this.mini || this.mini.w !== w || this.mini.h !== h) { this.mini = makeCanvas(w, h, { willReadFrequently: true }); this.miniOld = true; }
      if (this.miniOld) { this.miniOld = false; this.mini.x.globalCompositeOperation = 'copy'; this.mini.x.drawImage(this.plate.c, 0, 0, w, h); this.miniData = this.mini.x.getImageData(0, 0, w, h).data; }
      const was = this.miniData, gain = [1, 1, 1], out = this.same && this.same.length === n ? this.same : (this.same = new Uint8Array(n));
      for (let k = 0; k < 3; k++) {
        const r = []; for (let i = 0; i < n; i += 7) { const a = was[i * 4 + k], b = now[i * 4 + k]; if (was[i * 4 + 3] > 240 && matte.soft[i] < 0.05 && a > 40 && b < 245) r.push(b / a); }
        if (r.length > 60) gain[k] = r.sort((p, q) => p - q)[r.length >> 1];
      }
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const off = Math.max(Math.abs(was[j] * gain[0] - now[j]), Math.abs(was[j + 1] * gain[1] - now[j + 1]), Math.abs(was[j + 2] * gain[2] - now[j + 2]));
        out[i] = was[j + 3] < 240 || off > 13 ? 0 : off > 6 ? 1 : 2;
      }
      out.now = now;
      return out;
    }

    // The whole empty room. Parts never seen are guessed from their surroundings.
    get picture() {
      const { x, w, h, c } = this.full;
      if (this.stale) {
        this.stale = false;
        this.fillGaps();
        x.drawImage(this.guess.c, 0, 0, w, h);
        let from = this.plate.c;
        for (const s of this.steps) { s.x.globalCompositeOperation = 'copy'; s.x.drawImage(from, 0, 0, s.w, s.h); from = s.c; }
        for (const s of this.steps.slice().reverse()) x.drawImage(s.c, 0, 0, w, h); // ease from the guess into what is known
        x.drawImage(this.plate.c, 0, 0);
      }
      return c;
    }

    // Row by row, blends from the last known colour on the left to the first on the
    // right, so shelves, table edges and skirting boards carry on across the gap.
    fillGaps() {
      const { x, w, h } = this.guess;
      x.globalCompositeOperation = 'copy'; x.drawImage(this.plate.c, 0, 0, w, h);
      const img = x.getImageData(0, 0, w, h), d = img.data, known = new Uint8Array(w * h), done = new Uint8Array(h);
      for (let i = 0; i < known.length; i++) known[i] = d[i * 4 + 3] > 200 ? 1 : 0;
      const side = (y, from, step) => { // average of a few known cells next to the gap
        const c = [0, 0, 0]; let n = 0;
        for (let q = from; q >= 0 && q < w && n < 4 && known[y * w + q]; q += step, n++) for (let k = 0; k < 3; k++) c[k] += d[(y * w + q) * 4 + k];
        return n ? c.map(v => v / n) : null;
      };
      for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) {
        if (known[y * w + q]) { done[y] = 1; continue; }
        let e = q; while (e < w && !known[y * w + e]) e++;
        const a = side(y, q - 1, -1), b = side(y, e, 1);
        if (a || b) {
          done[y] = 1;
          for (let i = q; i < e; i++) {
            const t = !a ? 1 : !b ? 0 : (i - q + 1) / (e - q + 1), m = t * t * (3 - 2 * t);
            for (let k = 0; k < 3; k++) d[(y * w + i) * 4 + k] = (a || b)[k] * (1 - m) + (b || a)[k] * m;
          }
        }
        q = e - 1;
      }
      // Rows with nothing known at all copy the nearest row that has something.
      for (let y = 0; y < h; y++) if (!done[y]) {
        let near = -1; for (let r = 1; r < h && near < 0; r++) near = done[y - r] === 1 ? y - r : done[y + r] === 1 ? y + r : -1;
        if (near >= 0) d.copyWithin(y * w * 4, near * w * 4, (near + 1) * w * 4); else d.fill(128, y * w * 4, (y + 1) * w * 4);
      }
      // Soften the seams between guessed rows.
      for (let pass = 0; pass < 3; pass++) {
        const was = d.slice();
        for (let y = 1; y < h - 1; y++) for (let q = 0; q < w; q++) if (!known[y * w + q]) {
          const i = (y * w + q) * 4; for (let k = 0; k < 3; k++) d[i + k] = (was[i + k] * 2 + was[i + k - w * 4] + was[i + k + w * 4]) / 4;
        }
      }
      for (let i = 3; i < d.length; i += 4) d[i] = 255;
      x.putImageData(img, 0, 0);
    }

    // Draws the live picture onto x with the person taken out of it.
    drawEmpty(x, frame, matte, W, H) {
      this.resize(frame.width, frame.height);
      const t = this.patch.x, { w, h, c } = this.patch;
      x.drawImage(frame, 0, 0, W, H);
      t.globalCompositeOperation = 'copy'; t.drawImage(matte.canvas, 0, 0, w, h);
      t.globalCompositeOperation = 'source-over'; Room.stamp(t, matte, w, h, w * 0.014);
      this.around(matte); t.drawImage(this.better, 0, 0, w, h);
      t.globalCompositeOperation = 'source-in'; t.drawImage(this.picture, 0, 0);
      x.drawImage(c, 0, 0, W, H);
    }
  }

  NJ.cutout = { Matte, Cutout, Room, makeCanvas, NATURAL };
})(window);
