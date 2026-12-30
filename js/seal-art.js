/*
 * seal-art.js: the hand drawings on the panels.
 *
 * A hand is a few thick rounded strokes. Each group is drawn twice, first in
 * ink and then slightly thinner in white, which leaves a clean outline around
 * the group. Later groups overlap earlier ones.
 */
(function (root) {
  'use strict';
  const NJ = (root.NJ = root.NJ || {});
  const LINE = 6;

  const d = pts => 'M' + pts.map(p => p.join(' ')).join('L');
  const stroke = (pts, w, cls) => `<path class="${cls}" stroke-width="${w}" d="${d(pts)}"/>`;
  // parts: [points, width, closed?]
  const group = parts => ['ink', 'skin'].map(cls => parts.map(([pts, w, solid]) =>
    `<path class="${cls}${solid ? ' solid' : ''}" stroke-width="${cls === 'ink' ? w + LINE : w - LINE / 2}" d="${d(pts)}${solid ? 'Z' : ''}"/>`).join('')).join('');
  const crease = (...lines) => lines.map(l => stroke(l, 3, 'ink')).join('');
  const at = (t, body) => `<g transform="${t}">${body}</g>`;

  // One hand, wrist at (0, 0), fingers up. Index and middle raised, the rest folded.
  const half = group([[[[-20, 34], [-17, -2], [15, -2], [19, 34]], 14, true]]) + // sleeve side of the wrist
    group([[[[33, -44], [33, -58]], 15], [[[19, -48], [19, -66]], 16]]) +
    group([[[[-19, -6], [-24, -38], [-20, -58], [22, -52], [34, -36], [17, -4]], 13, true], [[[-17, -56], [-21, -122]], 16.5], [[[0, -58], [1, -131]], 16.5]]) +
    crease([[-9, -60], [-9.5, -84]], [[-26, -96], [-17, -97]], [[-4, -101], [6, -101]]) +
    group([[[[-22, -20], [-6, -33], [22, -39]], 15]]);

  // Your right hand in the mirror, palm to the camera: thumb on the left.
  const open = group([[[[-18, 34], [-15, -2], [15, -2], [18, 34]], 14, true]]) +
    group([
      [[[-17, -6], [-29, -30], [-25, -57], [27, -55], [29, -30], [16, -6]], 13, true], [[[-22, -20], [-44, -46], [-53, -66]], 17],
      [[[-22, -58], [-31, -108]], 15.5], [[[-6, -60], [-8, -122]], 16], [[[11, -59], [15, -115]], 15.5], [[[26, -54], [37, -95]], 14]
    ]) + crease([[-14, -57], [-15, -68]], [[2.5, -59], [3, -70]], [[18.5, -57], [20, -67]], [[-20, -18], [-10, -30], [-13, -44]]);

  // One hand, palm to the camera, with any fingers up. Fingers: index, middle, ring,
  // little; 1 is up and 0 is folded over the palm. The thumb lies across them.
  const TIPS = [[[-21, -58], [-29, -116], 16], [[-6, -61], [-8, -129], 16.5], [[10, -59], [14, -121], 16], [[25, -54], [35, -101], 14.5]];
  const fingers = (up, thumb = true) => {
    const palm = [[[-17, -6], [-28, -30], [-25, -57], [27, -55], [29, -30], [16, -6]], 13, true];
    const wrist = group([[[[-18, 34], [-15, -2], [15, -2], [18, 34]], 14, true]]);
    const tall = TIPS.filter((_, i) => up[i]).map(([a, b, w]) => [[a, b], w]);
    const down = TIPS.map(([a, , w], i) => up[i] ? '' : group([[[[a[0], a[1] - 3], [a[0] * 0.92 + 1, a[1] + 17]], w]])).join('');
    return wrist + group([...tall, palm]) + TIPS.map(([a, b], i) => up[i] ? crease([[b[0] * 0.55 + a[0] * 0.45 - 6, b[1] * 0.55 + a[1] * 0.45], [b[0] * 0.55 + a[0] * 0.45 + 6, b[1] * 0.55 + a[1] * 0.45 + 0.5]]) : '').join('') + down +
      (thumb ? group([[[[-24, -16], [-17, -27], [9, -33]], 15.5]]) : '');
  };

  // Thumb and index closed into a ring, like an eye, with the other three up.
  const ring = group([[[[-18, 34], [-15, -2], [15, -2], [18, 34]], 14, true]]) +
    group([[[[-6, -60], [-1, -126]], 16.5], [[[11, -58], [21, -118]], 16], [[[25, -53], [42, -97]], 14.5], [[[-14, -6], [-20, -30], [-15, -56], [27, -55], [29, -30], [16, -6]], 13, true]]) +
    crease([[-10, -96], [3, -97]], [[10, -91], [23, -94]]) +
    group([[[[-15, -14], [-39, -22], [-59, -41], [-58, -53]], 16], [[[-17, -54], [-30, -73], [-50, -74], [-58, -57]], 15.5]]) + crease([[-37, -79], [-34, -68]]);

  // A closed fist, knuckles up.
  const fist = group([[[[-18, 34], [-15, -2], [15, -2], [18, 34]], 14, true]]) +
    group([[[[-19, -8], [-30, -32], [-28, -58], [28, -57], [31, -32], [18, -8]], 14, true]]) +
    group([[[[-24, -58], [-24, -36]], 16.5]]) + group([[[[-7.5, -61], [-7.5, -36]], 17]]) + group([[[[10, -60], [10, -36]], 16.5]]) + group([[[[26, -56], [25, -36]], 15]]) +
    group([[[[-29, -20], [-20, -27], [12, -29]], 16.5]]) + crease([[4, -34], [5.5, -26]]);

  // Thumbs up, seen from the side the fingers fold in on.
  const thumb = group([[[[50, 22], [26, 16], [26, -16], [50, -24]], 14, true]]) +
    group([[[[26, 18], [-14, 22], [-20, -20], [22, -26]], 14, true], [[[4, -26], [-6, -52], [-9, -92]], 19]]) + crease([[-14, -66], [-1, -68]]) +
    group([[[[-25, -20], [6, -21]], 15.5]]) + group([[[[-29, -4], [6, -4]], 16]]) + group([[[[-27, 12], [5, 12.5]], 15.5]]) + group([[[[-22, 27], [4, 27]], 14]]);

  // Two hands clasped, index fingers up: the Tiger seal.
  const tiger = (() => {
    const arm = s => group([[[[s * 54, 34], [s * 38, 2], [s * 16, 10], [s * 26, 40]], 13, true]]);
    const palm = s => group([[[[s * 32, 2], [s * 41, -30], [s * 27, -52], [s * 9, -50], [s * 9, 2]], 13, true], [[[s * 10, -46], [s * 8.5, -122]], 16]]);
    let laced = '';
    for (let i = 0; i < 6; i++) { const s = i % 2 ? 1 : -1, y = -44 + i * 9.6; laced += group([[[[s * 27, y + 3], [-s * 18, y - 4]], 11.5]]); }
    return arm(-1) + arm(1) + palm(-1) + palm(1) + crease([[-13, -96], [-4, -96]], [[4, -96], [13, -96]]) + laced;
  })();

  const spiral = (() => {
    let s = '<circle class="spot" cx="0" cy="-40" r="31"/><circle class="line" cx="0" cy="-40" r="31"/>';
    for (let i = 0; i < 5; i++) s += at(`translate(0 -40) rotate(${i * 72})`, '<path class="line" d="M4 3C16 2 24 10 23 22"/>');
    return s + '<circle class="skin solid" cx="0" cy="-40" r="6" stroke="none"/>';
  })();
  const spark = '<path class="spot line" d="M4-94L10-62L33-74L22-49L52-44L24-32L36-6L10-21L-2 10L-9-19L-37-6L-23-32L-54-41L-23-50L-34-77L-9-61Z"/><path class="skin solid" stroke="none" d="M2-62L7-49L20-47L9-39L12-26L1-33L-11-25L-7-39L-19-46L-5-49Z"/>';

  // Small marks that say what comes out of the hand.
  const flame = '<path class="spot line" d="M0 14C-22 12-30-8-17-26C-14-18-11-15-7-14C-10-32 0-46 12-54C10-40 17-34 22-24C31-6 22 13 0 14Z"/><path class="skin solid" stroke="none" d="M1 8C-9 7-12-3-6-12C-3-7-1-6 2-7C2-14 5-19 9-22C9-13 14-10 14-3C14 4 9 8 1 8Z"/>';
  const drop = '<path class="spot line" d="M0-26C10-12 17-3 17 7A17 17 0 0 1-17 7C-17-3-10-12 0-26Z"/><path class="skin" stroke-width="4" d="M-8 8A8 8 0 0 0-2 15"/>';
  const tails = [-62, -38, -14, 14, 38, 62].map(a => at(`rotate(${a})`, '<path class="spot line" d="M-7 0C-20-44-4-66-14-104C10-84 18-40 7 0Z"/>')).join('');
  const eye = '<circle class="spot line" cx="0" cy="0" r="22"/><circle class="line" cx="0" cy="0" r="11.5"/>' + [0, 120, 240].map(a => at(`rotate(${a})`, '<path class="ink solid" stroke-width="1" d="M0-16A5 5 0 1 1 4-7C9-9 11-14 8-18C5-19 2-18 0-16Z"/>')).join('') + '<circle class="ink solid" stroke-width="1" cx="0" cy="0" r="4"/>';
  const puffs = '<path class="skin solid" stroke="none" d="M-54 30a17 17 0 0 1 8-30a19 19 0 0 1 33-10a17 17 0 0 1 28 12a15 15 0 0 1 2 29Z"/><path class="line" d="M-54 30a17 17 0 0 1 8-30a19 19 0 0 1 33-10a17 17 0 0 1 28 12a15 15 0 0 1 2 29"/>';

  const ART = {
    clone: ['-92 -138 184 176', at('translate(-20 2)', half) + at('translate(74 -54) rotate(-90) scale(-1 1)', half)],
    fire: ['-78 -140 156 180', tiger],
    teleport: ['-78 -146 156 184', half],
    rasengan: ['-78 -140 156 178', open + spiral],
    chidori: ['-78 -140 156 178', at('translate(4 -62) scale(.78)', spark) + fingers([1, 0, 0, 1])],
    sharingan: ['-84 -140 156 178', at('translate(-38 -47)', eye) + ring],
    cloak: ['-88 -142 176 180', at('translate(0 -6) scale(1.12)', tails) + fist],
    dragon: ['-78 -140 156 178', fingers([1, 1, 1, 0]) + at('translate(52 -20) scale(.9)', drop) + at('translate(-56 -84) scale(.6)', drop)],
    swap: ['-84 -122 168 166', at('translate(18 26) scale(1.25)', puffs) + at('translate(-4 -2)', thumb)],
    // Signs one hand can make, for when the other one holds the phone.
    clone1: ['-150 -82 176 176', at('translate(24 6) rotate(-90)', half)],
    fire1: ['-78 -140 156 178', fingers([1, 0, 0, 0]) + at('translate(-29 -112) scale(.5)', flame)]
  };

  // one: how a single hand makes the sign, or '' when that is no different.
  NJ.sealArt = (name, one) => one && !ART[name = name + '1'] ? '' : `<svg viewBox="${ART[name][0]}" aria-hidden="true" focusable="false">${ART[name][1]}</svg>`;
})(window);
