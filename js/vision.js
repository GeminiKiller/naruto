/*
 * vision.js: loads MediaPipe and runs its two models on the camera picture.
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
  const PEOPLE = { url: `${MODELS}/image_segmenter/selfie_segmenter_landscape/float16/1/selfie_segmenter_landscape.tflite`, size: 250177 };
  const ENGINE_SIZE = 9570000;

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

  // A software renderer pretending to be a graphics card is slower than the CPU path.
  function hasFastGraphics() {
    try { const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }); if (!gl) return false; const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); return true; } catch (e) { return false; }
  }

  class Vision {
    constructor() { this.fast = hasFastGraphics(); this.cost = { hands: 0, close: 0, people: 0 }; this.stamp = 0; this.zoom = canvas(448, 448); }

    // onProgress(0..1). Safe to call again, during a load or after a failure.
    load(onProgress) {
      this.onProgress = onProgress;
      if (!this.loading) this.loading = this.run(p => this.onProgress(p)).catch(e => { this.loading = null; throw e; });
      return this.loading;
    }
    async run(onProgress) {
      const total = ENGINE_SIZE + HANDS.size + PEOPLE.size; let got = 0;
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
      const [{ lib, files }, hands, people] = await Promise.all([engine, download(HANDS.url, bytes), download(PEOPLE.url, bytes)]);
      Object.assign(this, { lib, files, models: { hands, people } });
      onProgress(1);
      await wait(30);
      try { await this.build(this.fast ? 'GPU' : 'CPU'); }
      catch (e) { if (!this.fast) throw e; console.warn('Using the CPU:', e.message); this.fast = false; await this.build('CPU'); }
      this.ready = true;
    }

    async build(delegate) {
      const { lib, files, models } = this;
      this.close();
      this.handModel = await lib.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: models.hands.slice(), delegate }, runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4
      });
      this.closeModel = await lib.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: models.hands.slice(), delegate }, runningMode: 'IMAGE', numHands: 2,
        minHandDetectionConfidence: 0.15, minHandPresenceConfidence: 0.15
      });
      this.personModel = await lib.ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: models.people.slice(), delegate }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false
      });
      // The first run compiles everything. Do it now, not in the middle of a jutsu.
      const c = canvas(256, 144); c.getContext('2d').fillRect(0, 0, 256, 144);
      this.hands(c); await wait(0); this.closer(c, { x: 0.5, y: 0.5, side: 1 }); await wait(0); this.people(c); await wait(0);
      this.cost = { hands: 0, close: 0, people: 0 };
    }
    close() { for (const n of ['handModel', 'closeModel', 'personModel']) { if (this[n]) try { this[n].close(); } catch (e) { /* already gone */ } this[n] = null; } }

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

    // How much each cell looks like a person, 0..1, at the canvas's own size.
    people(canvas) {
      return this.timed('people', () => { const r = this.personModel.segment(canvas), v = r.confidenceMasks[0].getAsFloat32Array().slice(); r.close(); return v; });
    }
  }

  NJ.Vision = Vision;
})(window);
