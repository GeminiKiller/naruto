/*
 * app.js: the camera, the main loop, the panels and the seal trainer.
 */
(function () {
  'use strict';
  const { readSeal, sampleFrom, HandTracker, SealHold, SealBook, ZODIAC, clamp } = NJ.seals;
  const { Matte, Cutout, Room, makeCanvas } = NJ.cutout;
  const PLACES = NJ.places.list;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

  const JUTSU = {
    clone: { name: 'Shadow clone', short: 'Clones', kanji: '影分身の術', how: 'Cross two fingers of each hand', rgb: '255,122,26' },
    fire: { name: 'Great fireball', short: 'Fireball', kanji: '豪火球の術', how: 'Clasp both hands, index fingers up', rgb: '240,52,43' },
    teleport: { name: 'Flying thunder god', short: 'Teleport', kanji: '飛雷神の術', how: 'Raise two fingers of one hand', rgb: '255,212,0' },
    rasengan: { name: 'Rasengan', short: 'Rasengan', kanji: '螺旋丸', how: 'Open your right palm, and hold it to grow', rgb: '31,164,255' },
    chidori: { name: 'Chidori', short: 'Chidori', kanji: '千鳥', how: 'Open your left palm', rgb: '123,108,255' }
  };
  const NAMES = Object.keys(JUTSU);

  /* ------------------------------------------------------------------ *
   *  Saved between visits
   * ------------------------------------------------------------------ */
  const KEEP = 'naruto_seals', OLD = 'naruto_knn', PREFS = 'naruto_prefs';
  const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; } };

  const book = new SealBook();
  // What each trained seal casts. 'spark' is a burst of coloured chakra.
  let casts = { Tiger: 'fire', Dragon: 'fire', Snake: 'fire', Ram: 'clone', Bird: 'clone' };
  (() => {
    const saved = read(KEEP) || read(OLD);
    try { if (saved) { book.load(saved); if (saved.casts) casts = cleanCasts(saved.casts); } } catch (e) { /* nothing worth keeping */ }
  })();
  function cleanCasts(c) { const out = {}; for (const { name } of ZODIAC) if (['clone', 'fire', 'teleport'].includes(c[name])) out[name] = c[name]; return out; }
  const saveSeals = () => write(KEEP, { ...book.toJSON(), casts });
  const prefs = { muted: false, ...(read(PREFS) || {}) };

  /* ------------------------------------------------------------------ *
   *  Parts
   * ------------------------------------------------------------------ */
  const sound = new NJ.sound.Sound(), vision = new NJ.Vision(), cutout = new Cutout(), matte = new Matte(), room = new Room();
  const tracker = new HandTracker(), hold = new SealHold({ clone: 0.45, fire: 0.45, teleport: 0.7, default: 0.6 });
  const show = new NJ.effects.Show($('view'), sound, { onArrive: arrived, onPalm: name => announce(JUTSU[name], JUTSU[name].rgb), calm: matchMedia('(prefers-reduced-motion: reduce)').matches });
  const video = document.createElement('video'); video.muted = video.playsInline = true;
  // Safari only keeps videos running that are part of the page.
  for (const v of [video, show.palms.R.clip.v, show.palms.L.clip.v]) { v.className = 'feed'; v.setAttribute('aria-hidden', 'true'); $('view').after(v); }
  const frame = makeCanvas(1280, 720), small = makeCanvas(256, 144, { willReadFrequently: true });
  let running = false, starting = false, stream = null, hands = [], person = null, pending = null, visits = 0;
  const world = { frame: frame.c, matte, room, person: null, palms: { L: null, R: null }, held: null, charge: 0, at: null, rgb: '255,255,255', fresh: false };

  /* ------------------------------------------------------------------ *
   *  Starting up
   * ------------------------------------------------------------------ */
  const PROBLEMS = {
    NotAllowedError: ['The camera is blocked.', 'Allow it from the icon in the address bar, then try again.'],
    NotFoundError: ['No camera found.', 'Plug one in, then try again.'],
    NotReadableError: ['Another app is using the camera.', 'Close it, then try again.'],
    Insecure: ['This page cannot use the camera.', 'Browsers allow it on https pages, on localhost, or when you open index.html from your own computer.'],
    Ended: ['The camera stopped.', 'Check that it is plugged in, then try again.'],
    Download: ['The hand tracker did not download.', 'Check your connection, then try again.'],
    Engine: ['The hand tracker could not start here.', 'Try again in an up-to-date Chrome, Edge or Safari.']
  };
  PROBLEMS.SecurityError = PROBLEMS.NotAllowedError; PROBLEMS.OverconstrainedError = PROBLEMS.NotFoundError; PROBLEMS.AbortError = PROBLEMS.NotReadableError;

  function state(name) { document.body.dataset.state = name; }
  function progress(p, text) {
    const bar = document.querySelector('.load'), v = Math.round(p * 100);
    bar.style.setProperty('--p', p); bar.setAttribute('aria-valuenow', v); bar.querySelector('b').textContent = text || (v < 100 ? `Loading the hand tracker, ${v}%` : 'Warming up');
  }
  function fail(kind) {
    const [title, fix] = PROBLEMS[kind] || PROBLEMS.NotReadableError;
    running = false; show.reset(); closeCamera(); state('problem');
    $('pitch').textContent = ''; $('pitch').append(el('b', '', ''), ' ' + fix); $('pitch').firstChild.textContent = title;
    $('start').firstChild.textContent = 'Try again';
    say(WELCOME, 0);
  }

  async function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'Insecure' });
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (running) fail('Ended'); });
    video.srcObject = stream;
    await video.play();
  }
  function closeCamera() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; }

  async function start() {
    if (starting || running) return;
    starting = true;
    try { await begin(); } finally { starting = false; }
  }
  async function begin() {
    sound.unlock(); setTimeout(() => sound.play('clap'), 80);
    for (const p of Object.values(show.palms)) { p.clip.wake(); p.clip.rest(); } // phones only play video after a tap
    state('loading'); progress(0);
    let kind = null, seen = false, done = 0;
    const engine = vision.load(p => { done = p; progress(p, p >= 1 && !seen ? 'Allow the camera to begin' : ''); })
      .catch(e => { console.error(e); kind = kind || (vision.models ? 'Engine' : 'Download'); });
    await openCamera().catch(e => { console.warn(e); kind = e.name; });
    if (kind) return fail(kind);
    seen = true; progress(done);
    await engine;
    if (kind) return fail(kind);
    fit(); tracker.reset(); hold.reset();
    running = true; last = 0; restarts = 0; state('live'); sound.play('drum');
    requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------------ *
   *  Picture size. Drops a step when the device cannot keep up.
   * ------------------------------------------------------------------ */
  const SIZES = [1280, 960, 720, 540];
  let size = vision.fast ? 0 : 2, slow = 0;
  function fit() {
    const vw = video.videoWidth || 1280, vh = video.videoHeight || 720, k = Math.min(1, SIZES[size] / Math.max(vw, vh));
    const W = Math.round(vw * k / 2) * 2, H = Math.round(vh * k / 2) * 2;
    if (frame.c.width === W && frame.c.height === H && show.W === W && show.H === H) return;
    frame.c.width = W; frame.c.height = H; frame.w = W; frame.h = H;
    small.w = small.c.width = W >= H ? 256 : Math.round(256 * W / H); small.h = small.c.height = W >= H ? Math.round(256 * H / W) : 256;
    show.resize(W, H); person = null; matte.ready = false;
    document.documentElement.style.setProperty('--ar', (W / H).toFixed(4)); document.body.classList.toggle('upright', W < H);
  }
  function pace(ms) {
    slow = clamp(slow + (ms > 60 ? 0.05 : -0.04), 0, 1);
    if (slow === 1 && size < SIZES.length - 1 && !show.trip) { size++; slow = 0; fit(); }
  }

  /* ------------------------------------------------------------------ *
   *  Main loop
   * ------------------------------------------------------------------ */
  let last = 0, seenTime = -1, handsAt = 0, handsRan = 0, peopleAt = 0;

  function tick(now) {
    if (!running) return;
    requestAnimationFrame(tick);
    if (document.hidden) { last = 0; return; }
    const gap = last ? (now - last) / 1000 : 1 / 60, dt = Math.min(gap, 0.25); last = now;
    const fresh = video.readyState >= 2 && video.currentTime !== seenTime;
    if (fresh) { seenTime = video.currentTime; grab(); }
    if (seenTime < 0) return;
    guard('tracking', () => { if (vision.ready) sense(now, fresh); }, restartTracker);
    guard('drawing', () => {
      if (pending) launch(now);
      show.step(dt, world);
      if (training) drawHands(show.x, show.H);
      panels(now, dt);
    }, () => { pending = null; show.reset(); });
    pace(gap * 1000);
  }

  // One bad frame never ends the session. When a part keeps failing, it is replaced:
  // the tracker restarts on the CPU, and an effect that cannot draw is dropped.
  const faults = { tracking: 0, drawing: 0 };
  function guard(part, run, replace) {
    try { run(); faults[part] = Math.max(0, faults[part] - 0.05); }
    catch (e) {
      console.error(e);
      if (part === 'drawing') show.clean();
      if (++faults[part] >= 3) { faults[part] = 0; replace(); }
    }
  }
  let restarts = 0;
  function restartTracker() { if (restarts++) fail('Engine'); else vision.rescue().catch(() => fail('Engine')); }

  // Copies the camera into `frame`, mirrored. Everything after this works on the
  // mirrored picture, so left and right are simply what you see.
  function grab() {
    if (Math.abs(video.videoWidth / video.videoHeight - frame.w / frame.h) > 0.01) fit(); // phone turned
    const { x, w, h } = frame;
    x.setTransform(-1, 0, 0, 1, w, 0); x.drawImage(video, 0, 0, w, h); x.setTransform(1, 0, 0, 1, 0, 0);
  }

  function sense(now, fresh) {
    // Hands: as often as the device allows without starving the animation. A slow
    // device sits out the short teleport animation.
    if (fresh && (!show.trip || vision.cost.hands < 40) && now - handsAt >= Math.max(30, vision.cost.hands * 1.5)) {
      const dt = handsRan ? Math.min(0.36, (now - handsRan) / 1000) : 0.03; handsRan = now;
      const aspect = frame.w / frame.h, seen = tracker.update(lookCloser(vision.hands(frame.c), aspect, now), aspect, now);
      hands = seen.hands; think(seen, dt); handsAt = performance.now();
    }

    // The person: every frame while an effect needs them, otherwise now and then to
    // learn the room. The cutout always comes from the frame being shown.
    const need = show.needsPerson || pending || hold.charge > 0;
    // The room is only learned while the hands are known exactly, or a raised hand
    // would be taken for a part of the wall.
    const sure = now - handsRan < 100;
    world.fresh = false;
    if (fresh && (need || (sure && now - peopleAt > Math.max(260, vision.cost.people * 6)))) {
      peopleAt = now;
      small.x.drawImage(frame.c, 0, 0, small.c.width, small.c.height);
      // Raised hands are part of you. On a slow device, or while you vanish, their last
      // known position has to do.
      const known = now - handsRan < Math.max(200, vision.cost.hands * 2.2) || (show.trip && show.trip.t < show.trip.cut) ? hands : [];
      // Learning the room uses the plain mask, so that a mistake in one cannot feed the other.
      matte.update(vision.people(small.c), small.w, small.h, known, frame.w / frame.h, need ? room.bare(small, matte) : null);
      // Just before a teleport, look once more so the empty room matches this moment.
      if (sure && !show.needsPerson && (pending || now - learnedAt > 250)) { learnedAt = now; room.learn(frame.c, matte); }
      if (need) { person = cutout.render(frame.c, matte, show.look); world.fresh = true; }
    }
    if (!need) person = null;
    world.person = matte.area > 0.015 ? person : null;
  }
  let learnedAt = 0, closeAt = 0, closeUntil = 0;

  // When a hand seems to be missing, look again from closer up: around the hand
  // that was found, or in front of the chest when there was none.
  function lookCloser(raws, aspect, now) {
    if (raws.length === 2 || !matte.box) return raws;
    const one = raws.length ? NJ.seals.readHand(raws[0], aspect) : null;
    if (one && one.pose === 'open') return raws;
    if (now - closeAt < Math.max(one || now < closeUntil ? 90 : 350, vision.cost.close * 3)) return raws;
    closeAt = now;
    const more = vision.closer(frame.c, one ? { ...one.palm, side: 4.4 * one.size } : { x: matte.box.cx * aspect, y: matte.mouth.y + 0.32, side: 0.9 });
    if (more.length <= raws.length) return raws;
    closeUntil = now + 1200;
    return more;
  }

  // Turns the hands into a seal, and a held seal into a jutsu.
  function think({ hands: seen, merged }, dt) {
    if (show.trip) { hold.reset(); world.palms = { L: null, R: null }; world.held = null; world.charge = 0; return; }
    const sample = sampleFrom(seen);
    if (recording) { if (recording.taking) take(sample, dt); world.palms = { L: null, R: null }; world.held = null; world.charge = 0; return; }

    let { seal, palms } = readSeal(seen, merged);
    let known = book.predict(sample);
    // One clear raised hand is the teleport seal, not half of a two-handed one.
    if (known && known.half && seal === 'teleport') known = null;
    guess = known;
    if (known) { seal = casts[known.name] || 'spark:' + known.name; palms = { L: null, R: null }; }
    if (training) { seal = null; palms = { L: null, R: null }; }

    world.palms = palms; world.held = seal;
    if (seen.length) {
      const n = seen.length, k = 0.5, to = { x: seen.reduce((t, h) => t + h.palm.x, 0) / n, y: seen.reduce((t, h) => t + h.palm.y, 0) / n, size: Math.max(...seen.map(h => h.size)) * (n > 1 ? 1.25 : 1) };
      const a = world.at; world.at = a ? { x: a.x + (to.x - a.x) * k, y: a.y + (to.y - a.y) * k, size: a.size + (to.size - a.size) * k } : to;
    }
    const ready = hold.update(seal, dt);
    world.charge = hold.charge; sound.charge(hold.charge);
    if (hold.seal) world.rgb = JUTSU[hold.seal] ? JUTSU[hold.seal].rgb : sparkRGB(hold.seal);
    if (ready) { sound.play('seal', { step: visits }); pending = { name: ready }; }
    if (!seen.length && !hold.seal) world.at = null;
  }

  /* ------------------------------------------------------------------ *
   *  Casting
   * ------------------------------------------------------------------ */
  const hue = seal => ZODIAC.findIndex(z => z.name === seal) * 30;
  function sparkRGB(id) { const h = hue(id.slice(6)) / 60, c = i => { const k = (i + h) % 6; return Math.round(255 * clamp(1 - 0.85 * clamp(Math.min(k, 4 - k), 0, 1), 0.15, 1)); }; return `${c(5)},${c(3)},${c(1)}`; }

  // Gestures walk through the places in order and then bring you home.
  function nextPlace() { const here = show.place, i = here ? PLACES.indexOf(here) : -1; return PLACES[i + 1] || null; }

  // A jutsu waits here until the person has been cut out of the current picture.
  function launch(now) {
    const { name, to } = pending;
    if (world.person || !['clone', 'teleport'].includes(name)) { pending = null; return cast(name, to); }
    pending.since = pending.since || now;
    if (now - pending.since > 900) { pending = null; say('<b>Nobody in view.</b> Step in front of the camera first.', 3); }
  }

  // Ask for a jutsu from a click or a key.
  function request(name, to) {
    if (!running) return start();
    sound.unlock();
    if (recording || show.trip) return;
    pending = { name, to };
  }
  function cast(name, to) {
    if (name.startsWith('spark:')) {
      const seal = name.slice(6); show.cast('chakra', world, `rgb(${sparkRGB(name)})`); sound.play('chakra', { step: ZODIAC.findIndex(z => z.name === seal) });
      return announce({ name: `${seal} seal`, kanji: ZODIAC.find(z => z.name === seal).kanji }, sparkRGB(name));
    }
    if (name === 'teleport') { if (to === undefined) to = nextPlace(); if (to === show.place) return say(to ? `<b>You are already there.</b> Pick another place.` : '<b>You are already home.</b> Pick a place to go to.', 3); }
    if (!show.cast(name, world, to)) return;
    if (name === 'clone' || name === 'fire') announce(JUTSU[name], JUTSU[name].rgb);
    if (name === 'clone') say('<b>Seven of you.</b> Move, and they follow a moment later.', 5);
    if (name === 'fire') say('<b>Keep the seal closed</b> and the fire keeps burning.', 3);
    if (name === 'teleport') { announce(JUTSU.teleport, JUTSU.teleport.rgb); sound.charge(0); say('<b>Gone.</b> Stay in front of the camera.', 3); }
  }
  function arrived(place) {
    visits++;
    announce(place ? { name: place.name, kanji: place.kanji } : { name: 'Home', kanji: 'ただいま' }, JUTSU.teleport.rgb);
    say(place ? `<b>${place.name}.</b> Move around, or cast something here. Raise two fingers to go on.` : '<b>Home again.</b>', 7);
  }

  let cardTimer = 0;
  function announce({ name, kanji }, rgb) {
    const c = $('card'), box = matte.box; clearTimeout(cardTimer);
    c.classList.remove('in'); void c.offsetWidth;
    c.querySelector('b').textContent = kanji; c.querySelector('span').textContent = name; c.style.setProperty('--spot', `rgb(${rgb})`);
    c.classList.toggle('left', !!box && box.cx > 0.5); c.classList.add('in');
    cardTimer = setTimeout(() => c.classList.remove('in'), 1900);
  }

  /* ------------------------------------------------------------------ *
   *  Panels
   * ------------------------------------------------------------------ */
  const cards = {};
  NAMES.forEach((name, i) => {
    const j = JUTSU[name], b = el('button', 'panel jutsu-panel'); b.type = 'button'; b.style.setProperty('--i', i); b.style.setProperty('--spot', `rgb(${j.rgb})`); b.dataset.jutsu = name;
    b.innerHTML = `<span class="face"><span class="flood"></span><span class="art">${NJ.sealArt(name)}</span><span class="words"><span class="kanji" aria-hidden="true">${j.kanji}</span><span class="name">${j.name}</span><span class="short" aria-hidden="true">${j.short}</span><span class="how">${j.how}</span></span></span>`;
    b.title = `Press ${i + 1}`;
    b.addEventListener('click', () => request(name));
    $('jutsu').append(b); cards[name] = b;
  });
  document.querySelector('.hero').innerHTML = NJ.sealArt('clone');

  const doors = [null, ...PLACES].map(place => {
    const b = el('button', 'door', `<canvas width="192" height="108"></canvas><span>${place ? place.name.split(' ').slice(-1)[0].replace(/^./, c => c.toUpperCase()) : 'Home'}</span>`);
    b.type = 'button'; b.setAttribute('aria-label', place ? `Teleport to ${place.name}` : 'Teleport home'); b.addEventListener('click', () => request('teleport', place));
    $('doors').append(b); return { place, b, x: b.querySelector('canvas').getContext('2d') };
  });
  const paintDoors = () => doors.forEach(({ place, x }) => {
    if (place) { const s = new NJ.places.Scene(place, 192, 108); s.back(x, 3); s.over(x, 3); }
    else { x.fillStyle = '#dfe2ec'; x.fillRect(0, 0, 192, 108); x.fillStyle = '#15131c'; x.font = '400 62px "Dela Gothic One"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('家', 96, 57); }
  });
  if (document.fonts && document.fonts.load) document.fonts.load('20px "Dela Gothic One"', '雪家').then(paintDoors, paintDoors); else paintDoors();

  const WELCOME = $('coach').innerHTML;
  let quiet = 0, saying = WELCOME, homeAt = 0;
  // Shows a line of advice and keeps it up for at least `secs` seconds.
  function say(html, secs) { if (html !== saying) { saying = html; $('coach').innerHTML = html; } quiet = secs; }

  function coach(dt) {
    quiet = Math.max(0, quiet - dt);
    if (hold.seal && hold.charge > 0.12) { const j = JUTSU[hold.seal]; return say(`<b>Hold it.</b> ${j ? j.name : hold.seal.slice(6) + ' seal'} is charging.`, 0.5); }
    if (quiet > 0) return;
    const seen = Math.floor(room.known * 10) * 10;
    if (matte.ready && matte.area < 0.015) return say(room.known > 0.97 ? '<b>Got it.</b> The empty room is learned. Come back in.' : '<b>Nobody in view.</b> Good moment to learn the empty room.', 0.6);
    if (show.palms.R.on) return say('<b>Rasengan.</b> Keep your palm open and it grows.', 1);
    if (show.palms.L.on) return say('<b>Chidori.</b> Move your hand and the lightning follows.', 1);
    if (show.scene) return say(`<b>${show.scene.place.name}.</b> Raise two fingers to go on, or press Home.`, 1);
    if (!hands.length) return say(room.known < 0.9 ? `<b>Step out of view for a second.</b> Then your room looks truly empty when you teleport. ${seen}% learned.` : '<b>Hands up.</b> Match one of the drawings and hold it.', 1.2);
    return say(`<b>${hands.length > 1 ? 'Two hands' : 'One hand'} in view.</b> Match one of the drawings and hold it.`, 1.2);
  }

  function panels(now, dt) {
    for (const n of NAMES) {
      const live = show.active(n), charge = hold.seal === n ? hold.charge : 0, v = Math.max(live, charge), c = cards[n];
      if (c.v !== v) { c.v = v; c.style.setProperty('--v', v.toFixed(3)); c.classList.toggle('on', live > 0.02); c.classList.toggle('charging', charge > 0); }
    }
    const next = nextPlace();
    for (const d of doors) { d.b.classList.toggle('here', d.place === show.place); d.b.classList.toggle('next', d.place === next); }
    if (now - homeAt > 900 && room.plate) { homeAt = now; const x = doors[0].x; x.fillStyle = '#fff'; x.fillRect(0, 0, 192, 108); x.drawImage(room.plate.c, 0, 0, 192, 108); }
    if (training) trainerTick(); else coach(dt);
  }

  /* ------------------------------------------------------------------ *
   *  Trainer
   * ------------------------------------------------------------------ */
  let training = false, recording = null, chosen = 'Tiger', guess = null;
  const WANT = 45;
  const stamps = {};
  for (const { name, kanji } of ZODIAC) {
    const b = el('button', 'seal', `<i>${kanji}</i><span>${name}</span><em></em>`); b.type = 'button'; b.setAttribute('role', 'radio');
    b.addEventListener('click', () => { if (!recording) { chosen = name; trainer(); } });
    b.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d && !recording) { e.preventDefault(); chosen = ZODIAC[(ZODIAC.findIndex(z => z.name === chosen) + d + 12) % 12].name; trainer(); stamps[chosen].focus(); } });
    $('stamps').append(b); stamps[name] = b;
  }
  for (const [v, t] of [['spark', 'Chakra burst'], ['clone', 'Clones'], ['fire', 'Fireball'], ['teleport', 'Teleport']]) { const o = el('option', '', t); o.value = v; $('casts').append(o); }

  function trainer() { // redraw
    for (const { name } of ZODIAC) { const b = stamps[name], n = book.count(name), on = name === chosen; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; b.classList.toggle('known', n >= SealBook.MIN); b.querySelector('em').textContent = n || ''; b.setAttribute('aria-label', `${name}, ${n ? n + ' samples' : 'not trained'}`); }
    $('record').firstChild.textContent = recording ? 'Stop' : `Record ${chosen}`; $('casts').value = casts[chosen] || 'spark';
    $('forget').disabled = !!recording || !book.count(chosen); $('export').disabled = !book.total; $('casts').disabled = $('import').disabled = !!recording;
  }
  function openTrainer(on) {
    if (on === training) return;
    if (!on && recording) stopRecording();
    if (on) document.body.classList.remove('wide');
    training = on; $('trainer').hidden = !on; $('jutsu').hidden = on; $('train').setAttribute('aria-expanded', on); document.body.classList.toggle('training', on);
    hold.reset(); sound.charge(0); quiet = 0;
    if (on) { trainer(); $('reading').textContent = ''; say(running ? '<b>Training.</b> Jutsu are paused while this is open.' : '<b>Training needs the camera.</b> Start it first.', 1); $('record').focus({ preventScroll: true }); } else { if (running) say(book.trained.length ? '<b>Your seals are ready.</b> Make one and hold it.' : '<b>Jutsu are back on.</b>', 2); else say(WELCOME, 0); $('train').focus(); }
  }
  function trainerTick() {
    if (recording) return countdown();
    const text = guess ? `I see ${guess.name}, ${Math.round(guess.sure * 100)}% sure.` : book.trained.length ? (hands.length ? 'Not a seal I know.' : 'Make a trained seal to test it.') : 'Nothing trained yet.';
    if ($('reading').textContent !== text) $('reading').textContent = text;
  }

  // While training, show exactly what the tracker sees.
  const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17, 0], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
  function drawHands(x, H) {
    if (performance.now() - handsRan > 400) return;
    x.save(); x.scale(H, H); x.lineCap = x.lineJoin = 'round';
    for (const [style, w] of [['#15131c', 0.016], ['#ffd400', 0.007]]) for (const { p } of hands) {
      x.strokeStyle = style; x.lineWidth = w; x.beginPath();
      for (const line of BONES) line.forEach((i, n) => (n ? x.lineTo(p[i].x, p[i].y) : x.moveTo(p[i].x, p[i].y)));
      x.stroke();
    }
    x.restore();
  }

  // Both hands are busy making the seal, so recording runs on a countdown.
  function record() {
    if (recording) return stopRecording();
    if (!running) return start();
    recording = { name: chosen, started: performance.now(), beat: 4, taking: false, list: [], blind: 0, time: 0 }; trainer();
    say(`<b>Get ready.</b> Make ${chosen} and hold it when the count ends.`, 1);
  }
  function countdown() {
    const r = recording, left = 3 - (performance.now() - r.started) / 1000, n = Math.ceil(left);
    if (!r.taking && n !== r.beat) { r.beat = n; if (n > 0) { $('count').textContent = n; $('count').classList.remove('in'); void $('count').offsetWidth; $('count').classList.add('in'); sound.play('count'); } else { r.taking = true; $('count').classList.remove('in'); sound.play('go'); } }
    if (r.taking) { const p = Math.round(100 * r.list.length / WANT); say(r.blind > 0.7 ? `<b>I can't see your hands.</b> Turn ${r.name} toward the camera or move back a little.` : `<b>Hold ${r.name}.</b> Tilt it slightly while I look. ${p}%`, 0); }
  }
  function take(sample, dt) {
    const r = recording; r.time += dt;
    if (sample) { r.list.push(sample); r.blind = 0; } else r.blind += dt;
    if (r.list.length >= WANT || r.time > 9) stopRecording();
  }
  function stopRecording() {
    const r = recording; recording = null; $('count').classList.remove('in');
    const enough = r.list.length >= SealBook.MIN;
    if (enough) { r.list.forEach(s => book.add(r.name, s)); const ok = saveSeals(); sound.play('learned'); say(`<b>Learned ${r.name}.</b> ` + (ok ? `${book.count(r.name)} samples. Record it again from another angle to make it surer.` : 'This browser will forget it when you leave, so use "Save to a file".'), 5); }
    else if (r.taking) say(r.name === 'Boar' ? '<b>Boar is hard to see.</b> The hand tracker usually loses fists pressed together. Try another seal.' : `<b>I only caught ${r.list.length} of ${SealBook.MIN} samples.</b> Turn ${r.name} toward the camera and record again.`, 6);
    trainer();
  }

  function exportSeals() {
    const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...book.toJSON(), casts })], { type: 'application/json' })); a.download = 'naruto-seals.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function importSeals(file) {
    try { const data = JSON.parse(await file.text()), n = book.load(data); if (data.casts) casts = cleanCasts(data.casts); saveSeals(); const k = Object.keys(book.samples).length; say(`<b>Opened.</b> ${n} samples of ${k} seal${k > 1 ? 's' : ''}.`, 5); sound.play('learned'); }
    catch (e) { say('<b>That is not a seal file.</b> Pick a naruto-seals.json saved from this app.', 5); }
    trainer();
  }

  /* ------------------------------------------------------------------ *
   *  Controls
   * ------------------------------------------------------------------ */
  function setMuted(on) { prefs.muted = on; sound.mute(on); $('sound').setAttribute('aria-pressed', !on); $('sound').firstChild.textContent = on ? 'Sound off' : 'Sound on'; }
  function mute(on) { setMuted(on); write(PREFS, prefs); if (!on) { sound.unlock(); setTimeout(() => sound.play('clap'), 80); } }
  function wide(on) { document.body.classList.toggle('wide', on); if (on) openTrainer(false); (on ? $('show') : $('hide')).focus({ preventScroll: true }); }

  $('start').addEventListener('click', start);
  $('sound').addEventListener('click', () => mute(!prefs.muted));
  $('train').addEventListener('click', () => openTrainer(!training)); $('close').addEventListener('click', () => openTrainer(false));
  $('hide').addEventListener('click', () => wide(true)); $('show').addEventListener('click', () => wide(false));
  $('record').addEventListener('click', record);
  $('casts').addEventListener('change', e => { if (e.target.value === 'spark') delete casts[chosen]; else casts[chosen] = e.target.value; saveSeals(); });
  $('forget').addEventListener('click', () => { const n = chosen; book.clear(n); saveSeals(); say(`<b>Forgot ${n}.</b>`, 3); trainer(); });
  $('export').addEventListener('click', exportSeals); $('import').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', e => { if (e.target.files[0]) importSeals(e.target.files[0]); e.target.value = ''; });

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') { if (training) openTrainer(false); else if (document.body.classList.contains('wide')) wide(false); return; }
    if (k === 't') return openTrainer(!training);
    if (k === 'm') return mute(!prefs.muted);
    if (k === 'h') return wide(!document.body.classList.contains('wide'));
    if (training) return;
    if (k === '0') return request('teleport', null);
    if (NAMES[k - 1]) request(NAMES[k - 1]);
  });
  document.addEventListener('visibilitychange', () => { sound.sleep(document.hidden); last = 0; handsRan = 0; if (!document.hidden) { tracker.reset(); hold.reset(); sound.charge(0); if (running && video.paused) video.play().catch(() => {}); } });

  setMuted(prefs.muted);
  if (location.hash === '#debug') window.debug = { get stream() { return stream; }, show, room, matte, vision, hold, world, sound, book, casts, request, get size() { return SIZES[size]; }, get hands() { return hands; } };
})();
