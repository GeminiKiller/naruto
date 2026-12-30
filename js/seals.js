/*
 * seals.js: turns hand landmarks into hand seals.
 *
 * No DOM and no MediaPipe in here, just geometry, so it can be tested in Node.
 * Every coordinate is in mirrored "display" space: the user's right hand is on
 * the right of the screen. Lengths are fractions of the frame height.
 */
(function (root) {
  'use strict';
  const NJ = (root.NJ = root.NJ || {});

  const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]]; // knuckle, middle joint, tip
  const PALM = [0, 5, 9, 13, 17];

  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const unit = (x, y) => { const l = Math.hypot(x, y) || 1e-6; return { x: x / l, y: y / l }; };
  const angleBetween = (a, b) => Math.acos(clamp(a.x * b.x + a.y * b.y, -1, 1)) * 180 / Math.PI;

  /* ------------------------------------------------------------------ *
   *  One hand
   * ------------------------------------------------------------------ */

  // raw: { lm, world, side, score }, where lm is 21 normalised points and side is 'L' | 'R'.
  function readHand(raw, aspect) {
    const p = raw.lm.map(q => ({ x: q.x * aspect, y: q.y, z: (q.z || 0) * aspect }));
    const w = raw.world && raw.world.length === 21 ? raw.world : p;

    // How far each fingertip reaches past its middle joint, seen from the wrist.
    // Joint angles are unreliable when the back of the hand faces the camera;
    // this ratio is not. Extended is above 1.2, curled is below 0.9.
    const reach = FINGERS.map(([, pip, tip]) =>
      (dist(p[tip], p[0]) / (dist(p[pip], p[0]) || 1e-6) +
       dist3(w[tip], w[0]) / (dist3(w[pip], w[0]) || 1e-6)) / 2);

    // Palm length collapses when the hand tilts at the camera, so take palm width too.
    const size = Math.max(dist(p[0], p[9]), 1.3 * dist(p[5], p[17]), 1e-4);

    const palm = { x: 0, y: 0 };
    PALM.forEach(i => { palm.x += p[i].x / PALM.length; palm.y += p[i].y / PALM.length; });

    // 0 = palm edge-on, about 0.6 and up = palm (or back of hand) flat to the camera.
    const facing = Math.abs((p[5].x - p[0].x) * (p[17].y - p[0].y) -
                            (p[5].y - p[0].y) * (p[17].x - p[0].x)) / (size * size);

    // How far the hand leans: 0 = upright, 90 = sideways, 180 = hanging down.
    const lean = angleBetween(unit(p[9].x - p[0].x, p[9].y - p[0].y), { x: 0, y: -1 });

    const [i, m, r, k] = reach;
    // These fingers are up, and clearly higher than the others.
    const only = (up, down, gap) => Math.min(...up) > 1.15 && Math.min(...up) - Math.max(...down) > gap;
    let pose = 'none';
    const apart = dist(p[4], p[8]) / size;
    if ((apart < 0.36 && only([m, r, k], [i], 0.08)) || (apart < 0.46 && facing > 0.25 && only([m, r, k], [i], 0.16))) pose = 'ring'; // thumb and index meet, or nearly
    else if (Math.min(i, m, r, k) > 1.17) pose = 'open';
    else if (only([i, m, r], [k], 0.12)) pose = 'three';
    else if (only([i, k], [m, r], 0.16)) pose = 'horns';
    else if (only([i, m], [r, k], 0.12)) pose = 'two';
    else if (only([i], [m, r, k], 0.16)) pose = 'one';
    else if (only([k], [i, m, r], 0.3) && lean < 35) pose = 'horns'; // the tracker often drops the index finger
    else if (Math.max(i, m, r, k) < 1.12 && thumbUp(p, size)) pose = 'thumb';
    else if (Math.max(i, m, r, k) < 0.98) pose = 'fist';

    const knuckle = pose === 'two' ? mid(p[5], p[9]) : p[5];
    const tip = pose === 'two' ? mid(p[8], p[12]) : p[8];
    return {
      side: raw.side, score: raw.score, p, size, palm, facing, lean, reach, pose, knuckle, tip,
      // From the wrist, not the knuckle: where fingers overlap the joints get mixed
      // up, but this long line still points the right way.
      dir: unit(tip.x - p[0].x, tip.y - p[0].y),
      // Ring and little finger folded right into the palm, or half open because they
      // are laced into the other hand, as in the clasped Tiger seal.
      tucked: Math.max(r, k) < 0.97, laced: Math.max(r, k) > 1
    };
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  // The thumb stands straight up and is the highest part of the hand by far.
  const thumbUp = (p, size) => angleBetween(unit(p[4].x - p[2].x, p[4].y - p[2].y), { x: 0, y: -1 }) < 40 &&
    Math.min(...p.slice(5).map(q => q.y)) - p[4].y > 0.22 * size;

  /* ------------------------------------------------------------------ *
   *  Hands over time
   * ------------------------------------------------------------------ */

  // MediaPipe often loses one hand when two hands touch, and swaps left/right
  // labels while they overlap. The tracker keeps identities steady and remembers
  // how the hands were touching when one of them disappeared.
  class HandTracker {
    constructor() { this.reset(); }
    reset() { this.tracks = []; this.merged = null; this.mergedAt = 0; this.seenAt = 0; this.crossed = this.tips = false; this.twinsAt = 0; }

    // Returns { hands, merged }, where merged is null, 'together', 'crossed' or 'tips'.
    update(raws, aspect, now) {
      const before = this.tracks.filter(t => now - t.at < 260);
      let seen = raws.map(r => readHand(r, aspect));
      // While a hand moves fast, the model can report it twice for a moment. Two fingers up
      // would then pass for two hands held together.
      if (seen.length === 2 && before.length < 2 && twice(...seen)) {
        this.twinsAt = this.twinsAt || now;
        if (now - this.twinsAt < 200) seen = [seen[0].score >= seen[1].score ? seen[0] : seen[1]];
      } else this.twinsAt = 0;

      const pairs = [];
      for (const h of seen) for (const t of this.tracks) {
        const d = dist(h.palm, t.hand.palm) / h.size + (h.side === t.hand.side ? 0 : 0.8);
        if (d < 3) pairs.push({ h, t, d });
      }
      pairs.sort((a, b) => a.d - b.d);

      const next = [], usedH = new Set(), usedT = new Set();
      for (const { h, t } of pairs) {
        if (usedH.has(h) || usedT.has(t)) continue;
        usedH.add(h); usedT.add(t);
        t.votes.L *= 0.92; t.votes.R *= 0.92; t.votes[h.side] += h.score;
        t.hand = h; t.at = now; next.push(t);
      }
      for (const h of seen) if (!usedH.has(h)) {
        next.push({ hand: h, at: now, votes: { L: h.side === 'L' ? h.score : 0, R: h.side === 'R' ? h.score : 0 } });
      }

      if (seen.length === 2) {
        this.merged = null;
        this.tips = isTips(seen[0], seen[1]);
        this.crossed = isCross(seen[0], seen[1]);
      } else if (seen.length === 1 && before.length === 2 && (this.tips || touching(before[0].hand, before[1].hand))) {
        this.merged = this.tips ? 'tips' : this.crossed ? 'crossed' : 'together';
        this.mergedAt = now;
      } else if (now - this.seenAt > 300 || now - this.mergedAt > 6000) {
        this.merged = null;
      }
      if (seen.length) this.seenAt = now;

      // A track survives a few missed frames, so a hand keeps its side when it returns.
      for (const t of this.tracks) if (!usedT.has(t) && now - t.at < 260 && next.length < 2) next.push(t);
      this.tracks = next.slice(0, 2);

      const side = t => (t.votes.R >= t.votes.L ? 'R' : 'L');
      const live = this.tracks.filter(t => t.at === now);
      if (live.length === 2 && side(live[0]) === side(live[1])) {
        const [a, b] = live.sort((u, v) => u.hand.palm.x - v.hand.palm.x);
        a.hand.side = 'L'; b.hand.side = 'R';
      } else live.forEach(t => { t.hand.side = side(t); });
      return { hands: live.map(t => t.hand), merged: this.merged };
    }
  }
  const touching = (a, b) => dist(a.palm, b.palm) < 1.05 * (a.size + b.size);
  const twice = (a, b) => a.side === b.side && dist(a.palm, b.palm) < 0.42 * (a.size + b.size);

  /* ------------------------------------------------------------------ *
   *  Built-in seals (no training needed)
   * ------------------------------------------------------------------ */

  function segmentGap(a1, a2, b1, b2) {
    const cross = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
    if (cross(a1, a2, b1) * cross(a1, a2, b2) < 0 && cross(b1, b2, a1) * cross(b1, b2, a2) < 0) return 0;
    const toSeg = (p, a, b) => {
      const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1e-9;
      const t = clamp(((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l);
      return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
    };
    return Math.min(toSeg(a1, b1, b2), toSeg(a2, b1, b2), toSeg(b1, a1, a2), toSeg(b2, a1, a2));
  }

  const raised = h => h.pose === 'two' || h.pose === 'one';
  const tilt = h => angleBetween(h.dir, { x: 0, y: -1 }); // 0 = fingers straight up, 90 = sideways
  const pointsUp = h => tilt(h) < 40;
  const pointsSideways = h => tilt(h) > 58 && tilt(h) < 122;

  // Which way the first two fingers lean: 0 = up, 90 = to the right, -90 = to the left.
  const slant = h => { const tip = mid(h.p[8], h.p[12]); return Math.atan2(tip.x - h.p[0].x, h.p[0].y - tip.y) * 180 / Math.PI; };

  // Two hands apart, two fingers each, leaning in like a roof until the tips meet: the fire
  // sign. In the clone seal the fingers also touch, but there one hand points up and the
  // other sideways, or they pass each other and cross further down.
  function isTips(a, b) {
    const [l, r] = a.palm.x < b.palm.x ? [a, b] : [b, a], s = (l.size + r.size) / 2, lean = [slant(l), -slant(r)];
    // Hands cut off by the edge of the picture often read as open. That is fine as long as
    // they lean in this much: two open palms never do.
    const fingers = h => raised(h) || (Math.min(...lean) > 30 && Math.min(h.reach[0], h.reach[1]) > 1.15);
    if (!fingers(l) || !fingers(r) || Math.min(...lean) < 12 || Math.max(...lean) > 115 || Math.abs(lean[0] - lean[1]) > 45) return false;
    const ends = h => (h.pose === 'one' ? [h.p[5], h.p[8]] : [mid(h.p[5], h.p[9]), mid(h.p[8], h.p[12])]), [lk, lt] = ends(l), [rk, rt] = ends(r);
    const tips = dist(lt, rt) / s;
    return tips < 1.6 && tips < dist(lk, rk) / s - 0.35 && (lt.x - rt.x) / s < 0.3;
  }

  // Two raised hands whose fingers cross: the clone seal.
  function isCross(a, b) {
    if (!raised(a) || !raised(b) || isTips(a, b)) return false;
    const angle = angleBetween(a.dir, b.dir);
    return angle > 45 && angle < 135 && segmentGap(a.knuckle, a.tip, b.knuckle, b.tip) < 0.3 * (a.size + b.size);
  }

  // What one hand asks for on its own. Every jutsu can be cast this way, because the
  // other hand may be holding the phone.
  function sign(h) {
    if (h.pose === 'two') return pointsSideways(h) ? 'clone' : pointsUp(h) && h.tucked ? 'teleport' : null;
    if (h.pose === 'one') return pointsUp(h) && h.facing > 0.3 ? 'fire' : null; // edge-on, it is a finger on the lips
    if (h.pose === 'three') return pointsUp(h) ? 'dragon' : null;
    if (h.pose === 'ring') return h.lean < 70 ? 'sharingan' : null;
    if (h.pose === 'thumb') return 'swap';
    if (h.pose === 'fist') return h.facing > 0.4 && h.lean < 45 ? 'cloak' : null;
    return null;
  }
  // Powers that sit in the hand for as long as it keeps the shape. An open hand seen
  // edge-on is a clap, and one that hangs down is only resting.
  const power = h => (h.lean > 115 ? null : h.pose === 'open' && h.facing > 0.36 ? 'rasengan' : h.pose === 'horns' ? 'chidori' : null);

  // Returns { seal, palms: { L, R } }. seal is the name of a jutsu or null; a palm is a
  // hand with its `power`, or null.
  function readSeal(hands, merged) {
    const out = { seal: null, palms: { L: null, R: null } };
    const [a, b] = hands;
    const hold = h => { h.power = power(h); if (h.power) out.palms[h.side] = h; };

    if (hands.length === 2) {
      const s = (a.size + b.size) / 2;
      const apart = dist(a.palm, b.palm) / s;
      if (isTips(a, b)) { out.seal = 'fire'; return out; }
      if (isCross(a, b)) out.seal = 'clone';
      else if (raised(a) && raised(b) && angleBetween(a.dir, b.dir) < 38 && pointsUp(a) && pointsUp(b) && apart < 2.8) out.seal = 'fire';
      else if (a.pose === 'two' && b.pose === 'two') out.seal = null; // on the way to one of those
      else if (apart > 2.4) {
        // A fist is also what a resting hand looks like, so any other sign beats it.
        const signs = hands.map(sign), clear = signs.filter(n => n && n !== 'cloak');
        out.seal = clear[0] || (hands.some(power) ? null : signs[0] || signs[1]);
      }
      if (apart > 1.7) hands.forEach(hold);
    } else if (hands.length === 1) {
      // Hands that touch often merge into one. Two fingers held flat across the chest
      // are the clone seal even when the upright hand behind them was missed.
      if (merged) {
        if (merged === 'tips') out.seal = a.reach[0] > 1.1 && Math.abs(slant(a)) > 12 && Math.abs(slant(a)) < 115 ? 'fire' : null;
        else if (raised(a) && merged === 'crossed') out.seal = 'clone';
        else if (raised(a)) out.seal = pointsSideways(a) && a.pose === 'two' ? 'clone' : pointsUp(a) ? 'fire' : null;
      } else {
        out.seal = a.pose === 'two' && a.laced && pointsUp(a) ? 'fire' : sign(a);
        hold(a);
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Holding a seal charges it, then casts once
   * ------------------------------------------------------------------ */
  class SealHold {
    constructor(times) { this.times = times; this.reset(); }
    reset() { this.seal = null; this.charge = 0; this.spent = null; this.quiet = 0; this.gap = 0; }

    // Returns the seal on the one update where it finishes charging, otherwise null.
    update(seal, dt) {
      if (this.spent) {
        this.quiet = seal === this.spent ? 0 : this.quiet + dt;
        if (this.quiet > 0.35) this.spent = null;
      }
      if (seal && seal === this.spent) { this.charge = 0; this.seal = null; return null; }

      if (seal && (seal === this.seal || !this.seal)) {
        this.seal = seal;
        this.gap = 0;
        this.charge += dt / (this.times[seal] || this.times.default);
      } else if (this.seal) {
        // Tracking flickers: a few missing frames only pause the charge.
        this.gap += dt;
        if (this.gap > 0.12) this.charge -= dt / (seal ? 0.12 : 0.3);
        if (this.charge <= 0) { this.charge = 0; this.seal = null; }
      }
      if (this.charge >= 1) {
        const done = this.seal;
        this.spent = done; this.quiet = 0; this.charge = 0; this.seal = null;
        return done;
      }
      return null;
    }
  }

  /* ------------------------------------------------------------------ *
   *  Trained seals: nearest neighbour over landmark shapes
   * ------------------------------------------------------------------ */

  const ZODIAC = [
    ['Rat', '子'], ['Ox', '丑'], ['Tiger', '寅'], ['Hare', '卯'], ['Dragon', '辰'], ['Snake', '巳'],
    ['Horse', '午'], ['Ram', '未'], ['Monkey', '申'], ['Bird', '酉'], ['Dog', '戌'], ['Boar', '亥']
  ].map(([name, kanji]) => ({ name, kanji }));

  const round3 = v => Math.round(v * 1000) / 1000;

  // 20 points relative to the wrist, in hand sizes. Depth is noisier, so it counts half.
  function handShape(h) {
    const o = h.p[0], out = [];
    for (let i = 1; i < 21; i++) {
      out.push(round3((h.p[i].x - o.x) / h.size), round3((h.p[i].y - o.y) / h.size), round3((h.p[i].z - o.z) / h.size / 2));
    }
    return out;
  }

  // A sample is { L, R, d }: the shape of each visible hand and the wrist-to-wrist offset.
  function sampleFrom(hands) {
    if (!hands.length) return null;
    const L = hands.find(h => h.side === 'L'), R = hands.find(h => h.side === 'R');
    const s = { L: L ? handShape(L) : null, R: R ? handShape(R) : null, d: null };
    if (L && R) {
      const k = (L.size + R.size) / 2;
      s.d = [round3((R.p[0].x - L.p[0].x) / k), round3((R.p[0].y - L.p[0].y) / k)];
    }
    return s;
  }

  function shapeGap(a, b) {
    let t = 0;
    for (let i = 0; i < 60; i++) { const v = a[i] - b[i]; t += v * v; }
    return t / 20;
  }

  const LOST_HAND = 0.05, SWAPPED = 0.02;
  function sampleGap(a, b) {
    const two = a.L && a.R, two2 = b.L && b.R;
    if (two && two2) {
      const d = a.d && b.d ? 0.06 * ((a.d[0] - b.d[0]) ** 2 + (a.d[1] - b.d[1]) ** 2) : 0;
      return Math.min((shapeGap(a.L, b.L) + shapeGap(a.R, b.R)) / 2 + d,
                      (shapeGap(a.L, b.R) + shapeGap(a.R, b.L)) / 2 + SWAPPED + d);
    }
    // One side only shows one hand: compare it with whichever hand fits best.
    let best = Infinity;
    for (const x of [a.L, a.R]) if (x) for (const y of [b.L, b.R]) if (y) best = Math.min(best, shapeGap(x, y));
    return best + (two || two2 ? LOST_HAND : 0);
  }

  class SealBook {
    constructor() { this.samples = {}; this.reach = {}; }
    count(name) { return (this.samples[name] || []).length; }
    get total() { return Object.values(this.samples).reduce((n, s) => n + s.length, 0); }
    get trained() { return Object.keys(this.samples).filter(n => this.count(n) >= SealBook.MIN); }

    add(name, sample) {
      const s = (this.samples[name] = this.samples[name] || []);
      s.push(sample);
      // Beyond the cap, thin out evenly instead of refusing new data.
      if (s.length > SealBook.MAX) s.splice(Math.floor(Math.random() * (s.length - 1)), 1);
      delete this.reach[name];
    }
    clear(name) { if (name) { delete this.samples[name]; delete this.reach[name]; } else { this.samples = {}; this.reach = {}; } }

    // How far a pose may stray from the recorded ones and still count.
    radius(name) {
      if (this.reach[name] === undefined) {
        const s = this.samples[name], gaps = [];
        const step = Math.max(1, Math.floor(s.length / 14));
        for (let i = 0; i < s.length; i += step) for (let j = i + step; j < s.length; j += step) gaps.push(sampleGap(s[i], s[j]));
        gaps.sort((x, y) => x - y);
        this.reach[name] = clamp((gaps[Math.floor(gaps.length * 0.7)] || 0) * 1.2, 0.05, 0.12);
      }
      return this.reach[name];
    }

    // { name, sure, half } or null when nothing recorded looks like this. sure runs
    // 0..1. half: a two-handed seal matched from a single visible hand.
    predict(sample) {
      const names = this.trained;
      if (!sample || !names.length) return null;
      const near = [];
      for (const n of names) for (const s of this.samples[n]) near.push([sampleGap(sample, s), n, s]);
      near.sort((x, y) => x[0] - y[0]);

      const [d, name, twin] = near[0];
      const limit = this.radius(name);
      if (d > limit) return null;
      const votes = {}; let all = 0;
      near.slice(0, 7).forEach(([g, n]) => { const v = 1 / (g + 0.004); votes[n] = (votes[n] || 0) + v; all += v; });
      const share = votes[name] / all;
      if (share < 0.6) return null;
      return { name, sure: clamp(share * (1 - 0.5 * d / limit)), half: !!(twin.L && twin.R) && !(sample.L && sample.R) };
    }

    toJSON() { return { format: 'naruto-seals', version: 2, samples: this.samples }; }

    // Accepts this version's files and the ones the first trainer exported.
    // Returns the number of samples read; throws on anything else.
    load(data) {
      if (!data || typeof data !== 'object') throw new Error('Not a seal file');
      const next = data.format === 'naruto-seals' ? checkSamples(data.samples) : fromFirstTrainer(data);
      const n = Object.values(next).reduce((t, s) => t + s.length, 0);
      if (!n) throw new Error('No seals in this file');
      this.samples = next; this.reach = {};
      return n;
    }
  }
  SealBook.MIN = 8;    // fewer samples than this is not enough to recognise anything
  SealBook.MAX = 160;  // per seal; keeps every seal together well inside localStorage

  const okShape = s => s === null || (Array.isArray(s) && s.length === 60 && s.every(Number.isFinite));
  function checkSamples(all) {
    const out = {};
    for (const { name } of ZODIAC) {
      const list = all && Array.isArray(all[name]) ? all[name] : [];
      const good = list.filter(s => s && okShape(s.L) && okShape(s.R) && (s.L || s.R) &&
        (s.d === null || (Array.isArray(s.d) && s.d.length === 2 && s.d.every(Number.isFinite))));
      if (good.length) out[name] = good.slice(-SealBook.MAX);
    }
    return out;
  }

  // The first trainer stored 128 numbers per sample: left hand, right hand and two
  // presence flags, scaled to unit length, on the un-mirrored 16:9 picture.
  function fromFirstTrainer(data) {
    const out = {};
    for (const { name } of ZODIAC) {
      const e = data[name];
      if (!e || !Array.isArray(e.data) || !Array.isArray(e.shape) || e.shape[1] !== 128) continue;
      const list = [];
      for (let r = 0; r < e.shape[0]; r++) {
        const v = e.data.slice(r * 128, r * 128 + 128), scale = Math.max(v[126], v[127]);
        if (!(scale > 0)) continue;
        const hand = (from, flag) => {
          if (!(v[flag] > 0)) return null;
          const p = [];
          for (let i = 0; i < 21; i++) {
            p.push({ x: -v[from + i * 3] / scale * 16 / 9, y: v[from + i * 3 + 1] / scale, z: v[from + i * 3 + 2] / scale * 16 / 9 });
          }
          return handShape({ p, size: Math.max(dist(p[0], p[9]), 1.3 * dist(p[5], p[17]), 1e-4) });
        };
        // Its left/right labels were for a mirrored picture, so they come out swapped.
        const s = { R: hand(0, 126), L: hand(63, 127), d: null };
        if ((s.L || s.R) && okShape(s.L) && okShape(s.R)) list.push(s);
      }
      if (list.length) {
        const step = Math.max(1, list.length / SealBook.MAX);
        out[name] = Array.from({ length: Math.min(list.length, SealBook.MAX) }, (_, i) => list[Math.floor(i * step)]);
      }
    }
    return out;
  }

  NJ.seals = { readHand, readSeal, sign, power, isTips, sampleFrom, sampleGap, HandTracker, SealHold, SealBook, ZODIAC, clamp, dist };
  if (typeof module !== 'undefined' && module.exports) module.exports = NJ.seals;
})(typeof window !== 'undefined' ? window : globalThis);
