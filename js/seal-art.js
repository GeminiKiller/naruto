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

  const ART = {
    clone: ['-92 -138 184 176', at('translate(-20 2)', half) + at('translate(74 -54) rotate(-90) scale(-1 1)', half)],
    fire: ['-78 -140 156 180', tiger],
    teleport: ['-78 -146 156 184', half],
    rasengan: ['-78 -140 156 178', open + spiral],
    chidori: ['-78 -140 156 178', at('scale(-1 1)', open) + spark]
  };

  NJ.sealArt = name => `<svg viewBox="${ART[name][0]}" aria-hidden="true" focusable="false">${ART[name][1]}</svg>`;
})(window);
