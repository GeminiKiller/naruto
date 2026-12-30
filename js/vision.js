/*
 * vision.js: loads MediaPipe and runs its models on the camera picture.
 * Nothing is uploaded. The models are downloaded once and run on this device.
 */
(function (root) {
  'use strict';
  const NJ = (root.NJ = root.NJ || {});

  // Pinned on purpose: newer releases report usage statistics to Google.
  const VERSION = '0.10.21';
  const HOSTS = [`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`, `https://unpkg.com/@mediapipe/tasks-vision@${VERSION}`];
  const MODELS = 'https://storage.googleapis.com/mediapipe-models';
  const HANDS = { url: `${MODELS}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`, size: 7819105 };
  // The person model comes in two shapes. An upright phone picture squeezed into the wide
  // one lets a tenth of the wall through as if it were you.
  const WIDE = { url: `${MODELS}/image_segmenter/selfie_segmenter_landscape/float16/1/selfie_segmenter_landscape.tflite`, size: 250177 };
  const UPRIGHT = { url: `${MODELS}/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite`, size: 249537 };
  const FACE = { url: `${MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`, size: 3758596 }; // only for the eyes, fetched later
  const ENGINE_SIZE = 9570000;

  // The face model's points around each eye, and the middle and rim of each iris.
  const EYES = [
    { lid: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], iris: [468, 469, 470, 471, 472] },
    { lid: [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382], iris: [473, 474, 475, 476, 477] }
  ];

  const wait = ms => new Promise(r => setTimeout(r, ms));
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  // Downloads a file, reporting bytes as they arrive. Gives up when the
  // connection stalls, tries again once, and keeps a copy for next time.
  async function download(url, onBytes) {
    let store = null;
    try { store = await caches.open('naruto-vision-' + VERSION); const hit = await store.match(url); if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); onBytes(b.length); return b; } } catch (e) { store = null; }
    for (let attempt = 0; ; attempt++) {
      let got = 0, stall = 0;
      const stop = new AbortController(), alive = () => { clearTimeout(stall); stall = setTimeout(() => stop.abort(), 20000); };
      try {
        alive();
        const res = await fetch(url, { signal: stop.signal });
        if (!res.ok) throw new Error(`${res.status} for ${url}`);
        const parts = [], reader = res.body.getReader();
        for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onBytes(value.length); alive(); }
        clearTimeout(stall);
        const all = new Uint8Array(got); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
        if (store) store.put(url, new Response(all.slice())).catch(() => {});
        return all;
      } catch (e) {
        clearTimeout(stall); onBytes(-got);
        if (attempt >= 1) throw e;
        await wait(600);
      }
    }
  }

  // A drawn person holding up an open hand, 640 by 360. Some phones have graphics
  // drivers that run the models without an error and return nonsense, and this shows it.
  const CARD = { hand: { x: 500, y: 236 }, head: [260, 130], chest: [260, 312], wall: [[30, 50], [600, 30]] };
  function drawCard() {
    const c = canvas(640, 360), x = c.getContext('2d'), skin = '#f0c4a6', edge = '#c98f72';
    x.fillStyle = '#cfd3da'; x.fillRect(0, 0, 640, 360); x.lineCap = x.lineJoin = 'round';
    x.fillStyle = '#2b3350'; x.beginPath(); x.moveTo(110, 360); x.quadraticCurveTo(130, 240, 230, 232); x.lineTo(290, 232); x.quadraticCurveTo(390, 240, 410, 360); x.fill();
    x.fillStyle = skin; x.fillRect(236, 190, 48, 50); x.beginPath(); x.ellipse(260, 130, 52, 68, 0, 0, 7); x.fill();
    x.fillStyle = '#2a1c17'; x.beginPath(); x.ellipse(260, 96, 58, 50, 0, Math.PI, 0); x.fill();
    x.fillStyle = '#222'; x.fillRect(236, 124, 12, 7); x.fillRect(272, 124, 12, 7); x.fillStyle = '#a5564a'; x.fillRect(246, 164, 28, 5);
    x.translate(500, 300); x.scale(1.3, 1.3);
    const hand = [[[[-17, -6], [-29, -30], [-25, -57], [27, -55], [29, -30], [16, -6]], 13, true], [[[-10, 40], [-10, 0], [10, 0], [10, 40]], 14, true], [[[-22, -20], [-44, -46], [-53, -66]], 17], [[[-22, -58], [-31, -108]], 15.5], [[[-6, -60], [-8, -122]], 16], [[[11, -59], [15, -115]], 15.5], [[[26, -54], [37, -95]], 14]];
    for (const [color, more] of [[edge, 5], [skin, 0]]) for (const [pts, w, solid] of hand) { x.strokeStyle = x.fillStyle = color; x.lineWidth = w + more; x.beginPath(); pts.forEach(p => x.lineTo(...p)); if (solid) { x.closePath(); x.fill(); } x.stroke(); }
    x.strokeStyle = edge; x.lineWidth = 1.6; for (const l of [[[-20, -18], [-10, -30], [-13, -46]], [[-24, -44], [0, -40], [14, -46]], [[-18, -36], [6, -32], [24, -40]]]) { x.beginPath(); l.forEach(p => x.lineTo(...p)); x.stroke(); }
    return c;
  }

  // A software renderer pretending to be a graphics card is slower than the CPU path.
  function hasFastGraphics() {
    try { const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }); if (!gl) return false; const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); return true; } catch (e) { return false; }
  }

  class Vision {
    constructor() { this.fast = hasFastGraphics(); this.cost = { hands: 0, close: 0, people: 0, eyes: 0 }; this.stamp = 0; this.zoom = canvas(448, 448); this.square = canvas(256, 256); this.blank = canvas(64, 36); this.upright = false; this.builds = 0; }

    // onProgress(0..1). Safe to call again, during a load or after a failure.
    load(onProgress) {
      this.onProgress = onProgress;
      if (!this.loading) this.loading = this.run(p => this.onProgress(p)).catch(e => { this.loading = null; throw e; });
      return this.loading;
    }
    async run(onProgress) {
      const total = ENGINE_SIZE + HANDS.size + WIDE.size + UPRIGHT.size; let got = 0;
      const bytes = n => { got += n; onProgress(Math.min(0.99, got / total)); };
      const engine = (async () => {
        let last;
        for (const host of HOSTS) try {
          const lib = await import(`${host}/vision_bundle.mjs`), files = await lib.FilesetResolver.forVisionTasks(`${host}/wasm`);
          const wasm = await download(files.wasmBinaryPath, bytes);
          files.wasmBinaryPath = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
          return { lib, files };
        } catch (e) { last = e; }
        throw last;
      })();
      const [{ lib, files }, hands, wide, upright] = await Promise.all([engine, ...[HANDS, WIDE, UPRIGHT].map(m => download(m.url, bytes))]);
      Object.assign(this, { lib, files, models: { hands, wide, upright } });
      onProgress(1);
      await wait(30);
      try { await this.build(this.fast ? 'GPU' : 'CPU'); if (this.fast && !this.sane) throw new Error('the graphics card gives wrong answers'); }
      catch (e) { if (!this.fast) throw e; console.warn('Using the CPU:', e.message); this.fast = false; await this.build('CPU'); }
      this.ready = true;
    }

    async build(delegate) {
      const { lib, files, models } = this;
      this.close(); this.builds++; this.delegate = delegate;
      this.handModel = await lib.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: models.hands.slice(), delegate }, runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4
      });
      this.closeModel = await lib.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: models.hands.slice(), delegate }, runningMode: 'IMAGE', numHands: 2,
        minHandDetectionConfidence: 0.15, minHandPresenceConfidence: 0.15
      });
      this.personModel = await this.buildPerson(this.upright);
      if (models.face) await this.buildFace();
      // The first run compiles everything. Do it now, not in the middle of a jutsu, and on
      // a picture with a known answer. The second run shows how fast this device is.
      const card = drawCard(), small = canvas(256, 144); small.getContext('2d').drawImage(card, 0, 0, 256, 144);
      const look = () => this.people(small, card);
      const near = found => found.some(({ lm }) => Math.hypot(lm[9].x * 640 - CARD.hand.x, lm[9].y * 360 - CARD.hand.y) < 90);
      const hand = near(this.hands(card)); await wait(0);
      const close = near(this.closer(card, { x: CARD.hand.x / 360, y: CARD.hand.y / 360, side: 2.6 })); await wait(0);
      const mask = look(), at = ([x, y]) => mask[Math.round(y * 0.4) * 256 + Math.round(x * 0.4)]; await wait(0);
      this.sane = (hand || close) && at(CARD.head) > 0.5 && at(CARD.chest) > 0.5 && CARD.wall.every(p => at(p) < 0.5);
      this.canCheck = close; // whether a closer look knows a hand when it sees one
      this.cost = { hands: 0, close: 0, people: 0, eyes: this.cost.eyes };
      this.hands(card); look(); await wait(0);
      this.pace = this.cost.hands + this.cost.people;
    }

    async buildPerson(upright) {
      const model = await this.lib.ImageSegmenter.createFromOptions(this.files, {
        baseOptions: { modelAssetBuffer: this.models[upright ? 'upright' : 'wide'].slice(), delegate: this.delegate }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false
      });
      model.upright = upright; return model;
    }
    // The picture is now upright, or wide. The old model carries on until the new one is ready.
    async turn(upright) {
      if (this.upright === upright) return;
      this.upright = upright;
      if (!this.ready) return;
      const { builds } = this, model = await this.buildPerson(upright);
      if (builds !== this.builds || upright !== this.upright) return model.close();
      const old = this.personModel; this.personModel = model; old.close();
    }

    // The eyes need a model of their own. It comes once everything else runs, and only
    // when something wants it.
    loadFace(calm = () => {}) {
      if (!this.faceLoading) this.faceLoading = (async () => {
        const model = this.models.face || await download(FACE.url, () => {});
        await calm(); // building it makes the picture stand still for a moment
        this.models.face = model; await this.buildFace();
      })().catch(e => { console.warn('No eye tracking:', e.message); this.faceLoading = null; });
      return this.faceLoading;
    }
    async buildFace() {
      const { builds } = this, model = await this.lib.FaceLandmarker.createFromOptions(this.files, {
        baseOptions: { modelAssetBuffer: this.models.face.slice(), delegate: this.delegate }, runningMode: 'VIDEO', numFaces: 1,
        minFaceDetectionConfidence: 0.4, minFacePresenceConfidence: 0.4, minTrackingConfidence: 0.4
      });
      if (builds !== this.builds) return model.close();
      if (this.faceModel) this.faceModel.close();
      this.faceModel = model; this.eyes(drawCard()); this.cost.eyes = 0;
    }
    close() { for (const n of ['handModel', 'closeModel', 'personModel', 'faceModel']) { if (this[n]) try { this[n].close(); } catch (e) { /* already gone */ } this[n] = null; } }

    // If the graphics driver gives up mid-session, carry on with the CPU.
    async rescue() {
      if (this.rescuing) return; this.rescuing = true; this.ready = false;
      try { this.fast = false; await this.build('CPU'); this.ready = true; } finally { this.rescuing = false; }
    }

    timed(name, run) {
      const t = performance.now(), out = run(), ms = performance.now() - t;
      this.cost[name] = this.cost[name] ? this.cost[name] * 0.85 + ms * 0.15 : ms;
      return out;
    }

    // Up to two hands. The picture is mirrored, so MediaPipe's "Left" is the user's right.
    hands(canvas) {
      return this.timed('hands', () => {
        this.stamp = Math.max(this.stamp + 1, performance.now());
        return this.unpack(this.handModel.detectForVideo(canvas, this.stamp));
      });
    }
    // The model follows two hands at most, and only searches while it has fewer. An empty
    // picture makes it let go, so that something that is no hand cannot keep a real one out.
    letGo() { this.hands(this.blank); }
    unpack(r) { return r.landmarks.map((lm, i) => ({ lm, world: r.worldLandmarks[i], side: r.handedness[i][0].categoryName === 'Left' ? 'R' : 'L', score: r.handedness[i][0].score })); }

    // The model shrinks the whole picture to 192 pixels, so it misses small hands and
    // hands that overlap. This looks again at one square, enlarged. x, y and side are
    // in frame heights; the answer is in the same form as hands().
    closer(canvas, { x, y, side }) {
      return this.timed('close', () => {
        const { width: w, height: h } = canvas, px = side * h, x0 = x * h - px / 2, y0 = y * h - px / 2, c = this.zoom.getContext('2d');
        c.fillStyle = '#000'; c.fillRect(0, 0, 448, 448); c.drawImage(canvas, x0, y0, px, px, 0, 0, 448, 448);
        const found = this.unpack(this.closeModel.detect(this.zoom));
        for (const f of found) f.lm = f.lm.map(q => ({ x: (q.x * px + x0) / w, y: (q.y * px + y0) / h, z: q.z * px / w }));
        return found;
      });
    }

    // How much each cell looks like a person, 0..1, at the size of `small`, which is a small
    // copy of `full`.
    people(small, full) {
      return this.timed('people', () => {
        const run = (picture, use) => { const r = this.personModel.segment(picture), out = use(r.confidenceMasks[0].getAsFloat32Array()); r.close(); return out; };
        if (!this.personModel.upright) return run(small, v => v.slice());
        // The upright model is square. It does best with the picture drawn a little too
        // wide, and with the sides filled by smearing the picture's own edges.
        const { width: w, height: h } = small, side = 256, wide = Math.min(side, Math.round(side * w / h * 1.6)), x0 = (side - wide) >> 1, x = this.square.getContext('2d');
        x.drawImage(small, 0, 0, 1, h, 0, 0, x0 + 1, side); x.drawImage(small, w - 1, 0, 1, h, x0 + wide - 1, 0, side - x0 - wide + 1, side);
        x.drawImage(full, x0, 0, wide, side);
        return run(this.square, v => {
          const out = new Float32Array(w * h), kx = wide / w, ky = side / h;
          for (let q = 0, i = 0; q < h; q++) {
            const sy = Math.max(0, (q + 0.5) * ky - 0.5), ya = Math.min(side - 1, sy | 0), yb = Math.min(side - 1, ya + 1), fy = sy - ya;
            for (let p = 0; p < w; p++, i++) {
              const sx = Math.max(0, (p + 0.5) * kx - 0.5), xa = Math.min(wide - 1, sx | 0), xb = Math.min(wide - 1, xa + 1), fx = sx - xa, a = ya * side + x0, b = yb * side + x0;
              out[i] = (v[a + xa] * (1 - fx) + v[a + xb] * fx) * (1 - fy) + (v[b + xa] * (1 - fx) + v[b + xb] * fx) * fy;
            }
          }
          return out;
        });
      });
    }

    // Both eyes, or null: { x, y, r } of the iris and the outline of the lids, in frame heights.
    // The list also has the `mouth`.
    eyes(canvas) {
      return this.timed('eyes', () => {
        this.stamp = Math.max(this.stamp + 1, performance.now());
        const face = this.faceModel.detectForVideo(canvas, this.stamp).faceLandmarks[0], aspect = canvas.width / canvas.height;
        if (!face || face.length < 478) return null;
        const p = i => ({ x: face[i].x * aspect, y: face[i].y });
        const eyes = EYES.map(({ lid, iris }) => { const [c, ...rim] = iris.map(p); return { x: c.x, y: c.y, r: rim.reduce((t, q) => t + Math.hypot(q.x - c.x, q.y - c.y), 0) / rim.length, lid: lid.map(p) }; });
        eyes.mouth = { x: (p(13).x + p(14).x) / 2, y: (p(13).y + p(14).y) / 2 };
        return eyes;
      });
    }
  }

  NJ.Vision = Vision;
})(window);
