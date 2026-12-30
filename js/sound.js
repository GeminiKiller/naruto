/*
 * sound.js: every sound is synthesised here with Web Audio. There are no audio files.
 *
 * One-shot sounds are plain functions of (kit, time, options), so the same code
 * runs in a live AudioContext and in an OfflineAudioContext for testing.
 */
(function (root) {
  'use strict';
  const NJ = (root.NJ = root.NJ || {});
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ------------------------------------------------------------------ *
   *  Building blocks
   * ------------------------------------------------------------------ */

  // Everything a sound needs: the context, where to play, and shared noise.
  function makeKit(ac) {
    const kit = { ac };
    const len = ac.sampleRate * 3;

    kit.white = ac.createBuffer(1, len, ac.sampleRate);
    kit.brown = ac.createBuffer(1, len, ac.sampleRate);
    const w = kit.white.getChannelData(0), b = kit.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * w[i]) / 1.02;
      b[i] = last * 3.5;
    }
    // Fade the ends together so the loops do not click.
    const f = Math.floor(ac.sampleRate * 0.05);
    for (const d of [w, b]) for (let i = 0; i < f; i++) { const t = i / f; d[len - f + i] = d[len - f + i] * (1 - t) + d[i] * t; }

    // A short, slightly dark room so the hits do not sound pasted on.
    const ir = ac.createBuffer(2, Math.floor(ac.sampleRate * 1.6), ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c); let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.4 * t);
        d[i] = lp * Math.pow(1 - t, 3.2);
      }
    }
    kit.out = ac.createGain();
    const wet = ac.createGain(), verb = ac.createConvolver(), limit = ac.createDynamicsCompressor();
    verb.buffer = ir; wet.gain.value = 0.3;
    limit.threshold.value = -10; limit.knee.value = 8; limit.ratio.value = 14;
    limit.attack.value = 0.002; limit.release.value = 0.16;
    kit.dry = ac.createGain();
    kit.dry.connect(limit); kit.dry.connect(wet); wet.connect(verb); verb.connect(limit);
    limit.connect(kit.out); kit.out.connect(ac.destination);
    return kit;
  }

  function chain(...nodes) { for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]); return nodes[0]; }

  function gain(kit, v = 0) { const g = kit.ac.createGain(); g.gain.value = v; return g; }
  function filter(kit, type, freq, q = 0.8) {
    const f = kit.ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f;
  }
  function pan(kit, p) {
    if (!kit.ac.createStereoPanner) return gain(kit, 1);
    const n = kit.ac.createStereoPanner(); n.pan.value = Math.max(-1, Math.min(1, p || 0)); return n;
  }
  // Attack then exponential fall. `end` returns when it is silent.
  function hit(param, t, peak, attack, decay) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return t + attack + decay;
  }
  function noise(kit, t, dur, buffer) {
    const n = kit.ac.createBufferSource(); n.buffer = buffer || kit.white; n.loop = true;
    n.start(t, Math.random() * 2.5); n.stop(t + dur + 0.05); return n;
  }
  function tone(kit, t, dur, type, freq) {
    const o = kit.ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    o.start(t); o.stop(t + dur + 0.05); return o;
  }

  /* ------------------------------------------------------------------ *
   *  One-shot sounds
   * ------------------------------------------------------------------ */
  const S = {
    // Taiko: a falling skin tone and the slap of the stick.
    drum(kit, t, { level = 0.9, pitch = 78, to = kit.dry } = {}) {
      const g = gain(kit), o = tone(kit, t, 0.7, 'sine', pitch * 2.1);
      o.frequency.exponentialRampToValueAtTime(pitch, t + 0.07);
      o.frequency.exponentialRampToValueAtTime(pitch * 0.8, t + 0.6);
      chain(o, g, to); hit(g.gain, t, level, 0.004, 0.6);
      // Laptop speakers lose the low end, so the skin also gets an overtone they can play.
      const v = gain(kit), h = tone(kit, t, 0.2, 'triangle', pitch * 5); h.frequency.exponentialRampToValueAtTime(pitch * 3, t + 0.12);
      chain(h, v, to); hit(v.gain, t, level * 0.42, 0.002, 0.16);
      const s = gain(kit); chain(noise(kit, t, 0.1), filter(kit, 'bandpass', 1300, 0.6), s, to);
      hit(s.gain, t, level * 0.75, 0.001, 0.08);
    },

    // Wooden clappers, the ones that open a kabuki scene.
    clap(kit, t, { level = 0.5, pitch = 1 } = {}) {
      for (const [f, l] of [[1180, 1], [1730, 0.6], [2650, 0.35]]) {
        const g = gain(kit); chain(tone(kit, t, 0.12, 'triangle', f * pitch), g, kit.dry); hit(g.gain, t, level * l, 0.001, 0.09);
      }
      const g = gain(kit); chain(noise(kit, t, 0.03), filter(kit, 'highpass', 2500), g, kit.dry); hit(g.gain, t, level * 0.5, 0.001, 0.02);
    },

    // A seal locks in: palms meet, then a small bright ring.
    seal(kit, t, { step = 0 } = {}) {
      const g = gain(kit); chain(noise(kit, t, 0.1), filter(kit, 'bandpass', 1150, 1.1), g, kit.dry); hit(g.gain, t, 0.9, 0.001, 0.075);
      const f = 660 * Math.pow(2, [0, 3, 5, 7, 10][step % 5] / 12);
      for (const [m, l] of [[1, 0.16], [2.76, 0.07], [5.4, 0.03]]) {
        const r = gain(kit); chain(tone(kit, t, 0.7, 'sine', f * m), r, kit.dry); hit(r.gain, t + 0.01, l, 0.004, 0.65 / Math.sqrt(m));
      }
    },

    // The clone poof: a soft thump, a burst of air, and a trailing hiss.
    poof(kit, t, { side = 0, level = 1, size = 1 } = {}) {
      const p = pan(kit, side); p.connect(kit.dry);
      const o = tone(kit, t, 0.25, 'sine', 190 / size); o.frequency.exponentialRampToValueAtTime(48 / size, t + 0.16);
      const g = gain(kit); chain(o, g, p); hit(g.gain, t, 0.85 * level, 0.003, 0.2);
      const f = filter(kit, 'bandpass', 1500 / size, 0.6); f.frequency.exponentialRampToValueAtTime(260 / size, t + 0.34);
      const b = gain(kit); chain(noise(kit, t, 0.5), f, b, p); hit(b.gain, t, 1.25 * level, 0.006, 0.36);
      const h = gain(kit); chain(noise(kit, t, 0.8), filter(kit, 'highpass', 3800), h, p); hit(h.gain, t + 0.03, 0.13 * level, 0.05, 0.6);
    },

    // Air rushing past, rising or falling.
    whoosh(kit, t, { from = 300, to = 2600, dur = 0.4, level = 0.6, side = 0 } = {}) {
      const f = filter(kit, 'bandpass', from, 1.4); f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
      const g = gain(kit), p = pan(kit, side); chain(noise(kit, t, dur), f, g, p, kit.dry);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    },

    clone(kit, t) { S.drum(kit, t, { level: 0.8, pitch: 92 }); S.whoosh(kit, t, { from: 400, to: 1900, dur: 0.24, level: 0.4 }); },

    // The fire catches: a deep whoomp with a bright front edge.
    ignite(kit, t, { side = 0, level = 1 } = {}) {
      S.drum(kit, t, { level, pitch: 52 });
      const f = filter(kit, 'lowpass', 300, 0.7); f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(5200, t + 0.16); f.frequency.exponentialRampToValueAtTime(420, t + 1.0);
      const g = gain(kit); chain(noise(kit, t, 1.2), f, g, pan(kit, side), kit.dry); hit(g.gain, t, 1.05 * level, 0.09, 1.0);
    },

    // An electric snap; several of these make lightning.
    zap(kit, t, { level = 0.5, side = 0, dur = 0.09 } = {}) {
      const g = gain(kit), p = pan(kit, side), n = Math.max(3, Math.round(dur * 90));
      g.gain.setValueAtTime(0, t);
      for (let i = 0; i < n; i++) g.gain.setValueAtTime(level * Math.random() * (1 - i / n), t + (i / n) * dur);
      g.gain.setValueAtTime(0, t + dur);
      chain(noise(kit, t, dur), filter(kit, 'highpass', 2200, 0.7), g, p, kit.dry);
      const o = tone(kit, t, dur, 'sawtooth', rnd(1400, 2600)); o.frequency.exponentialRampToValueAtTime(120, t + dur);
      const v = gain(kit); chain(o, filter(kit, 'highpass', 500), v, p); hit(v.gain, t, level * 0.28, 0.001, dur);
    },

    // Leaving: a blade-like ring, a rush upward, and then nothing at all.
    vanish(kit, t) {
      for (const [f, l] of [[2093, 0.12], [3151, 0.09], [4710, 0.07], [6890, 0.045]]) {
        const o = tone(kit, t, 0.5, 'sine', f * 0.94); o.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.3);
        const g = gain(kit); chain(o, g, kit.dry); hit(g.gain, t, l, 0.003, 0.42);
      }
      S.whoosh(kit, t, { from: 380, to: 7200, dur: 0.24, level: 0.9 });
      for (let i = 0; i < 4; i++) S.zap(kit, t + i * 0.045, { level: 0.4, side: rnd(-0.6, 0.6), dur: 0.05 });
      S.poof(kit, t + 0.17, { level: 0.55, size: 0.8 });
    },

    // Arriving: thunder underfoot, crackle settling on both sides.
    arrive(kit, t) {
      S.whoosh(kit, t - 0.16 > 0 ? t - 0.16 : t, { from: 5200, to: 260, dur: 0.2, level: 0.55 });
      S.drum(kit, t, { level: 1.1, pitch: 44 }); S.drum(kit, t + 0.02, { level: 0.5, pitch: 88 });
      const f = filter(kit, 'lowpass', 1600, 0.6); f.frequency.exponentialRampToValueAtTime(90, t + 1.2);
      const g = gain(kit); chain(noise(kit, t, 1.4, kit.brown), f, g, kit.dry); hit(g.gain, t, 1.1, 0.01, 1.2);
      for (let i = 0; i < 6; i++) S.zap(kit, t + 0.05 + i * rnd(0.05, 0.1), { level: 0.42 * (1 - i / 8), side: i % 2 ? 0.7 : -0.7, dur: 0.06 });
    },

    // A log hitting the floor: hollow, short, dry.
    knock(kit, t, { level = 0.9, pitch = 1 } = {}) {
      for (const [f, l, d] of [[172, 0.9, 0.16], [418, 0.6, 0.09], [905, 0.32, 0.05]]) {
        const o = tone(kit, t, d, 'sine', f * pitch * 1.18), g = gain(kit); o.frequency.exponentialRampToValueAtTime(f * pitch, t + 0.03);
        chain(o, g, kit.dry); hit(g.gain, t, level * l, 0.001, d);
      }
      const g = gain(kit); chain(noise(kit, t, 0.05), filter(kit, 'bandpass', 760 * pitch, 1.6), g, kit.dry); hit(g.gain, t, level * 0.7, 0.001, 0.035);
    },

    // A beast: a growl torn up by its own flutter, opening like a throat and closing again.
    roar(kit, t, { level = 1, pitch = 1 } = {}) {
      const dur = 1.5, g = gain(kit), throat = filter(kit, 'bandpass', 380 * pitch, 1.1), chest = filter(kit, 'lowpass', 520 * pitch, 0.8), torn = gain(kit, 0.62);
      for (const [f, l] of [[74, 0.5], [111.7, 0.34], [149, 0.2]]) {
        const o = tone(kit, t, dur, 'sawtooth', f * pitch * 0.8), v = gain(kit, l);
        o.frequency.linearRampToValueAtTime(f * pitch * 1.35, t + 0.3); o.frequency.exponentialRampToValueAtTime(f * pitch * 0.62, t + dur);
        chain(o, v, torn);
      }
      chain(noise(kit, t, dur), gain(kit, 0.5), torn); chain(noise(kit, t, dur, kit.brown), gain(kit, 0.9), torn);
      const flutter = tone(kit, t, dur, 'square', 31 * pitch), depth = gain(kit, 0.36); flutter.frequency.linearRampToValueAtTime(19 * pitch, t + dur); chain(flutter, depth, torn.gain);
      throat.frequency.setValueAtTime(300 * pitch, t); throat.frequency.exponentialRampToValueAtTime(1150 * pitch, t + 0.34); throat.frequency.exponentialRampToValueAtTime(260 * pitch, t + dur);
      const a = gain(kit, 1.5); torn.connect(throat); torn.connect(chest); chain(throat, a, g); chest.connect(g); g.connect(kit.dry);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level * 0.85, t + 0.12); g.gain.setValueAtTime(level * 0.85, t + 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      S.drum(kit, t, { level: 0.8 * level, pitch: 46 * pitch });
    },

    // Water heaving up out of nothing, and then bursting on the glass.
    surge(kit, t) {
      const lo = filter(kit, 'lowpass', 200, 0.6), g = gain(kit); lo.frequency.setValueAtTime(160, t); lo.frequency.exponentialRampToValueAtTime(2600, t + 0.75); lo.frequency.exponentialRampToValueAtTime(500, t + 1.7);
      chain(noise(kit, t, 1.8), lo, g, kit.dry); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.8, t + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
      S.drum(kit, t, { level: 0.9, pitch: 50 }); for (let i = 0; i < 14; i++) S.drop(kit, t + 0.1 + i * rnd(0.05, 0.09), { level: 0.13 });
    },
    splash(kit, t) {
      const f = filter(kit, 'bandpass', 900, 0.4), g = gain(kit); f.frequency.setValueAtTime(3600, t); f.frequency.exponentialRampToValueAtTime(520, t + 0.9);
      chain(noise(kit, t, 1.4), f, g, kit.dry); hit(g.gain, t, 1.5, 0.004, 1.2);
      const b = gain(kit), bf = filter(kit, 'lowpass', 700, 0.5); chain(noise(kit, t, 1, kit.brown), bf, b, kit.dry); hit(b.gain, t, 1.2, 0.004, 0.8);
      S.drum(kit, t, { level: 1, pitch: 48 }); for (let i = 0; i < 16; i++) S.drop(kit, t + 0.35 + i * rnd(0.06, 0.13), { level: 0.16 * (1 - i / 20) });
    },
    // One bubble: a tone that jumps up as it closes.
    drop(kit, t, { level = 0.2 } = {}) {
      const f = rnd(420, 1500), o = tone(kit, t, 0.09, 'sine', f), g = gain(kit), p = pan(kit, rnd(-0.8, 0.8)); o.frequency.exponentialRampToValueAtTime(f * rnd(1.6, 2.3), t + 0.06);
      chain(o, g, p, kit.dry); hit(g.gain, t, level, 0.004, 0.07);
    },

    // The eyes open: a thin blade of sound over a drop into silence. deep: 0..2 changes the pitch.
    eyes(kit, t, { deep = 0 } = {}) {
      const k = [1, 0.84, 0.5][deep] || 1;
      for (const [f, l, d] of [[1245, 0.14, 1.3], [1661, 0.1, 1.1], [2489, 0.08, 0.9], [3730, 0.05, 0.7], [4978, 0.03, 0.5]]) { const o = tone(kit, t, d, 'sine', f * k), g = gain(kit); chain(o, g, kit.dry); lfo(kit, t, o.frequency, f * 0.004, 6.5).stop(t + d + 0.1); hit(g.gain, t + 0.02, l, 0.006, d); }
      const o = tone(kit, t, 0.9, 'sine', 210 * k), g = gain(kit); o.frequency.exponentialRampToValueAtTime(38, t + 0.8); chain(o, g, kit.dry); hit(g.gain, t, 0.8, 0.01, 0.85);
      S.whoosh(kit, t, { from: 5200, to: 420, dur: 0.3, level: 0.5 });
      for (const at of [0.42, 0.62, 1.25, 1.45]) S.drum(kit, t + at, { level: 0.42, pitch: 50 }); // a heartbeat
    },

    // A plucked string for good news in the trainer.
    pluck(kit, t, { freq = 440, level = 0.3 } = {}) {
      for (const [m, l] of [[1, 1], [2, 0.45], [3, 0.22], [4.1, 0.1]]) {
        const g = gain(kit); chain(tone(kit, t, 0.9, 'triangle', freq * m), g, kit.dry); hit(g.gain, t, level * l, 0.002, 0.8 / m);
      }
    },
    learned(kit, t) { [392, 466.2, 587.3, 784].forEach((f, i) => S.pluck(kit, t + i * 0.085, { freq: f })); },
    count(kit, t) { S.clap(kit, t, { level: 0.4 }); },
    go(kit, t) { S.clap(kit, t, { level: 0.55, pitch: 1.25 }); S.clap(kit, t + 0.09, { level: 0.35, pitch: 1.25 }); },
    chakra(kit, t, { step = 0 } = {}) {
      const f = 392 * Math.pow(2, [0, 3, 5, 7, 10, 12][step % 6] / 12);
      [1, 1.5, 2.01].forEach((m, i) => { const g = gain(kit); chain(tone(kit, t, 1.1, 'sine', f * m), g, kit.dry); hit(g.gain, t + i * 0.03, 0.17 / (i + 1), 0.02, 0.95); });
      S.whoosh(kit, t, { from: 700, to: 3200, dur: 0.35, level: 0.18 });
    }
  };

  /* ------------------------------------------------------------------ *
   *  Sustained sounds. Each returns { out, stop }.
   * ------------------------------------------------------------------ */

  // Slow random wobble on a parameter; keeps loops from sounding like loops.
  function wobble(kit, t, param, depth, rate) {
    const n = kit.ac.createBufferSource(); n.buffer = kit.brown; n.loop = true; n.playbackRate.value = rate;
    const g = gain(kit, depth); chain(n, g, param); n.start(t, Math.random() * 2); return n;
  }
  function lfo(kit, t, param, depth, freq, type = 'sine') { // returns the oscillator, so it can be stopped
    const o = kit.ac.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = gain(kit, depth); chain(o, g, param); o.start(t); return o;
  }
  function loopNoise(kit, t, buffer) {
    const n = kit.ac.createBufferSource(); n.buffer = buffer; n.loop = true; n.start(t, Math.random() * 2); return n;
  }

  const LOOPS = {
    // Rises in pitch as the seal charges. `level(v)` is driven by the app.
    charge(kit, t, out) {
      const a = kit.ac.createOscillator(), b = kit.ac.createOscillator(), n = loopNoise(kit, t, kit.white);
      a.type = 'sawtooth'; b.type = 'sawtooth'; a.frequency.value = 82; b.frequency.value = 82.9;
      const f = filter(kit, 'lowpass', 240, 5), nf = filter(kit, 'bandpass', 900, 3), g = gain(kit, 0.22), ng = gain(kit, 0.2);
      a.connect(f); b.connect(f); chain(f, g, out); chain(n, nf, ng, out); a.start(t); b.start(t);
      return {
        nodes: [a, b, n],
        level(v, at) {
          a.frequency.setTargetAtTime(82 + 120 * v, at, 0.04); b.frequency.setTargetAtTime(82.9 + 122 * v, at, 0.04);
          f.frequency.setTargetAtTime(240 + 2200 * v * v, at, 0.04); nf.frequency.setTargetAtTime(900 + 3200 * v, at, 0.04);
        }
      };
    },

    fire(kit, t, out) {
      const lo = loopNoise(kit, t, kit.brown), hi = loopNoise(kit, t, kit.white);
      const lf = filter(kit, 'lowpass', 900, 0.5), hf = filter(kit, 'bandpass', 1150, 0.45), lg = gain(kit, 0.95), hg = gain(kit, 0.42);
      chain(lo, lf, lg, out); chain(hi, hf, hg, out);
      return { nodes: [lo, hi, wobble(kit, t, lf.frequency, 420, 0.004), wobble(kit, t, lg.gain, 1.1, 0.006), wobble(kit, t, hg.gain, 0.4, 0.01)],
        grain: { every: [0.02, 0.09], play: (k, at) => { const g = gain(k), p = pan(k, rnd(-0.5, 0.5)); chain(noise(k, at, 0.02), filter(k, 'bandpass', rnd(1800, 5200), 2), g, p, out); hit(g.gain, at, rnd(0.1, 0.55), 0.001, rnd(0.006, 0.025)); } } };
    },

    // A tight sphere of wind, turning about eleven times a second.
    rasengan(kit, t, out) {
      const n = loopNoise(kit, t, kit.white), f = filter(kit, 'bandpass', 950, 3.2), g = gain(kit, 0.42);
      chain(n, f, g, out);
      const o1 = kit.ac.createOscillator(), o2 = kit.ac.createOscillator(), og = gain(kit, 0.1), of = filter(kit, 'lowpass', 900);
      o1.type = 'triangle'; o2.type = 'sawtooth'; o1.frequency.value = 196; o2.frequency.value = 98.6; o1.connect(of); o2.connect(of); chain(of, og, out); o1.start(t); o2.start(t);
      return { nodes: [n, o1, o2, lfo(kit, t, f.frequency, 520, 11), lfo(kit, t, g.gain, 0.2, 11), lfo(kit, t, og.gain, 0.05, 5.5)] };
    },

    // "One thousand birds": short chirps over an electric buzz.
    chidori(kit, t, out) {
      const o = kit.ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 118;
      const f = filter(kit, 'highpass', 800), g = gain(kit, 0.13), n = loopNoise(kit, t, kit.white), nf = filter(kit, 'bandpass', 5200, 0.8), ng = gain(kit, 0.05);
      chain(o, f, g, out); chain(n, nf, ng, out); o.start(t);
      return { nodes: [o, n, wobble(kit, t, o.frequency, 160, 0.05), wobble(kit, t, ng.gain, 0.16, 0.03)],
        grain: { every: [0.022, 0.06], play: (k, at) => {
          const c = k.ac.createOscillator(), v = gain(k), p = pan(k, rnd(-0.8, 0.8)), base = rnd(2300, 5400), d = rnd(0.025, 0.055);
          c.type = 'triangle'; c.frequency.setValueAtTime(base, at); c.frequency.exponentialRampToValueAtTime(base * rnd(1.25, 1.7), at + d * 0.5); c.frequency.exponentialRampToValueAtTime(base * 0.8, at + d);
          chain(c, v, p, out); hit(v.gain, at, rnd(0.16, 0.42), 0.003, d); c.start(at); c.stop(at + d + 0.03);
        } } };
    },

    // Boiling chakra: a low growl with bubbles bursting in it.
    cloak(kit, t, out) {
      const a = kit.ac.createOscillator(), b = kit.ac.createOscillator(), n = loopNoise(kit, t, kit.brown), f = filter(kit, 'lowpass', 340, 2.2), g = gain(kit, 0.34), nf = filter(kit, 'bandpass', 620, 0.5), ng = gain(kit, 0.75);
      a.type = b.type = 'sawtooth'; a.frequency.value = 55; b.frequency.value = 55.7; a.connect(f); b.connect(f); chain(f, g, out); chain(n, nf, ng, out); a.start(t); b.start(t);
      return { nodes: [a, b, n, lfo(kit, t, g.gain, 0.12, 7.3), wobble(kit, t, f.frequency, 260, 0.004), wobble(kit, t, ng.gain, 0.6, 0.005)],
        grain: { every: [0.03, 0.12], play: (k, at) => { const q = rnd(110, 330), o = tone(k, at, 0.08, 'sine', q), v = gain(k), p = pan(k, rnd(-0.6, 0.6)); o.frequency.exponentialRampToValueAtTime(q * 2.2, at + 0.05); chain(o, v, p, out); hit(v.gain, at, rnd(0.08, 0.3), 0.006, 0.06); } } };
    },

    // A river pouring past, close by.
    water(kit, t, out) {
      const a = loopNoise(kit, t, kit.white), b = loopNoise(kit, t, kit.brown), af = filter(kit, 'bandpass', 1100, 0.5), bf = filter(kit, 'lowpass', 600, 0.6), ag = gain(kit, 0.34), bg = gain(kit, 0.9);
      chain(a, af, ag, out); chain(b, bf, bg, out);
      return { nodes: [a, b, lfo(kit, t, af.frequency, 520, 0.85), lfo(kit, t, ag.gain, 0.12, 0.85), wobble(kit, t, af.frequency, 500, 0.004)],
        grain: { every: [0.03, 0.1], play: (k, at) => { const q = rnd(500, 1700), o = tone(k, at, 0.07, 'sine', q), v = gain(k), p = pan(k, rnd(-0.8, 0.8)); o.frequency.exponentialRampToValueAtTime(q * rnd(1.5, 2.2), at + 0.05); chain(o, v, p, out); hit(v.gain, at, rnd(0.04, 0.16), 0.004, 0.055); } } };
    },

    /* Places you can teleport to */
    dusk(kit, t, out) {   // rooftops: wind, far-off crickets
      const n = loopNoise(kit, t, kit.brown), f = filter(kit, 'bandpass', 420, 0.6), g = gain(kit, 0.5); chain(n, f, g, out);
      return { nodes: [n, wobble(kit, t, f.frequency, 380, 0.002), wobble(kit, t, g.gain, 0.4, 0.0015)], grain: cricket(out, 0.035) };
    },
    grove(kit, t, out) {  // bamboo: leaves, crickets, a hollow knock now and then
      const n = loopNoise(kit, t, kit.white), f = filter(kit, 'bandpass', 2900, 0.5), g = gain(kit, 0.09); chain(n, f, g, out);
      const c = cricket(out, 0.06);
      return { nodes: [n, wobble(kit, t, g.gain, 0.2, 0.002)], grain: { every: c.every, play: (k, at) => { c.play(k, at); if (Math.random() < 0.05) { const v = gain(k), o = tone(k, at, 0.2, 'sine', rnd(300, 420)); chain(o, v, out); hit(v.gain, at, 0.22, 0.002, 0.16); } } } };
    },
    falls(kit, t, out) {  // a wall of water
      const a = loopNoise(kit, t, kit.brown), b = loopNoise(kit, t, kit.white), af = filter(kit, 'lowpass', 900, 0.4), bf = filter(kit, 'bandpass', 2400, 0.35), ag = gain(kit, 0.85), bg = gain(kit, 0.11);
      chain(a, af, ag, out); chain(b, bf, bg, out);
      return { nodes: [a, b, wobble(kit, t, bg.gain, 0.05, 0.003)] };
    },
    snow(kit, t, out) {   // a thin, cold wind and a distant temple bell
      const n = loopNoise(kit, t, kit.white), f = filter(kit, 'bandpass', 760, 7), g = gain(kit, 0.16); chain(n, f, g, out);
      return { nodes: [n, wobble(kit, t, f.frequency, 620, 0.0016), wobble(kit, t, g.gain, 0.14, 0.0012)],
        grain: { every: [7, 12], play: (k, at) => { for (const [m, l] of [[1, 0.2], [2.02, 0.09], [2.74, 0.07], [4.1, 0.03]]) { const v = gain(k); chain(tone(k, at, 5, 'sine', 131 * m), v, out); hit(v.gain, at, l, 0.01, 4.6 / m); } } } };
    }
  };
  function cricket(out, level) {
    return { every: [0.5, 1.3], play: (k, at) => { const f = rnd(4100, 4700), p = pan(k, rnd(-0.9, 0.9)); p.connect(out);
      for (let i = 0; i < 4; i++) { const g = gain(k); chain(tone(k, at + i * 0.055, 0.04, 'sine', f), g, p); hit(g.gain, at + i * 0.055, level, 0.008, 0.026); } } };
  }

  // Runs one loop with its grains scheduled a little ahead of the clock.
  function startLoop(kit, name, { level = 1, fade = 0.15, at = kit.ac.currentTime, until = Infinity } = {}) {
    const out = gain(kit, 0); out.connect(kit.dry);
    out.gain.setValueAtTime(0, at); out.gain.linearRampToValueAtTime(level, at + fade);
    const voice = LOOPS[name](kit, at, out);
    let next = at + 0.05, timer = 0;
    const pump = horizon => { const g = voice.grain; while (g && next < horizon) { g.play(kit, next); next += rnd(g.every[0], g.every[1]); } };
    if (until < Infinity) pump(until);
    else if (voice.grain) { pump(at + 0.3); timer = setInterval(() => { next = Math.max(next, kit.ac.currentTime); pump(kit.ac.currentTime + 0.3); }, 120); }
    return {
      name, level: voice.level,
      volume(v, over = 0.1) { out.gain.setTargetAtTime(v, kit.ac.currentTime, over); },
      stop(over = 0.3) {
        clearInterval(timer);
        const now = kit.ac.currentTime;
        out.gain.cancelScheduledValues(now); out.gain.setTargetAtTime(0, now, over / 3);
        voice.nodes.forEach(n => n.stop(now + over + 0.2));
        setTimeout(() => out.disconnect(), (over + 0.4) * 1000);
      }
    };
  }

  /* ------------------------------------------------------------------ *
   *  What the app uses
   * ------------------------------------------------------------------ */
  class Sound {
    constructor() { this.kit = null; this.loops = {}; this.muted = false; }

    // Browsers only allow sound after a click or key press, so call this from one.
    unlock() {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      if (!this.kit) {
        try { this.kit = makeKit(new AC({ latencyHint: 'interactive' })); } catch (e) { return; }
        this.kit.out.gain.value = this.muted ? 0 : 1;
        // Without this an iPhone stays silent whenever its ring switch is off.
        try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* not there yet */ }
      }
      if (this.kit.ac.state !== 'running') this.kit.ac.resume().catch(() => {});
    }
    get ready() { return !!this.kit && this.kit.ac.state === 'running'; }

    mute(on) {
      this.muted = on;
      if (this.kit) this.kit.out.gain.setTargetAtTime(on ? 0 : 1, this.kit.ac.currentTime, 0.03);
    }
    play(name, options, delay = 0) { if (this.ready) S[name](this.kit, this.kit.ac.currentTime + 0.005 + delay, options || {}); }

    loop(name, options) {
      if (!this.ready) return null;
      if (!this.loops[name]) this.loops[name] = startLoop(this.kit, name, options);
      return this.loops[name];
    }
    stop(name, over) { const l = this.loops[name]; if (l) { l.stop(over); delete this.loops[name]; } }

    // Drives the rising hum while a seal is held. 0 turns it off.
    charge(v) {
      if (v <= 0.02) return this.stop('charge', 0.12);
      const l = this.loop('charge', { level: 0.55, fade: 0.06 });
      if (l) l.level(v, this.kit.ac.currentTime);
    }
    // Only one place can be heard at a time.
    ambience(name) {
      if (this.place && this.place !== name) this.stop(this.place, 0.5);
      this.place = name;
      if (name) this.loop(name, { level: 0.55, fade: 1.2 });
    }
    // The page was hidden or shown again.
    sleep(on) { if (this.kit) (on ? this.kit.ac.suspend() : this.kit.ac.resume()).catch(() => {}); }
  }

  NJ.sound = { Sound, makeKit, startLoop, S, LOOPS };
})(window);
