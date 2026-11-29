/* Meridian: the table. Pure data in logical units (580 x 1000, y grows downward).
   Everything here is original geometry; script.js turns it into physics and pixels. */
(function () {
  'use strict';

  var W = 580, H = 1000;
  var CX = 290, CY = 300, AR = 270;       // top arch: centre and radius
  var MIRROR = 540;                        // playfield is symmetric about x = 270

  var segs = [];
  function seg(x1, y1, x2, y2, o) {
    var s = { x1: x1, y1: y1, x2: x2, y2: y2, r: 2, e: 0.35, kind: 'wall' };
    if (o) for (var k in o) s[k] = o[k];
    segs.push(s);
    return s;
  }
  // Add a segment and its mirror image (normals flip with x).
  function pair(x1, y1, x2, y2, o) {
    seg(x1, y1, x2, y2, o);
    var m = o ? Object.assign({}, o) : {};
    if (m.nx != null) m.nx = -m.nx;
    seg(MIRROR - x1, y1, MIRROR - x2, y2, m);
  }

  // Top arch, left to right over the top.
  var N = 48;
  for (var i = 0; i < N; i++) {
    var a0 = Math.PI + i * Math.PI / N, a1 = Math.PI + (i + 1) * Math.PI / N;
    seg(CX + AR * Math.cos(a0), CY + AR * Math.sin(a0), CX + AR * Math.cos(a1), CY + AR * Math.sin(a1), { e: 0.3, kind: 'arch' });
  }

  // Outer walls and the plunger lane.
  seg(20, CY, 20, 1010);
  seg(560, CY, 560, 1010);
  seg(520, 330, 520, 1010);
  seg(520, 991, 560, 991, { r: 1 });
  seg(520, 170, 520, 330, { kind: 'gate', oneway: true, nx: -1, ny: 0, r: 1 });

  // Upper-lane dividers (S T A R).
  [150, 210, 270, 330, 390].forEach(function (x) { seg(x, 95, x, 150, { e: 0.5 }); });

  // Lower-field geometry (left, mirrored right).
  pair(20, 600, 50, 690);                      // deflector: keeps the wall from feeding the outlane
  pair(76, 715, 76, 815, { e: 0.45 });         // inlane / outlane divider
  pair(76, 815, 166, 878, { kind: 'guide' });  // inlane floor into the flipper

  // Slingshots. The long edge A-C kicks; the other two are plain wall.
  pair(110, 690, 110, 800);
  pair(110, 800, 162, 838);
  pair(110, 690, 162, 838, { kind: 'sling', nx: 0.9363, ny: -0.3433, e: 0.4, r: 3 });

  // Phase targets: four short bars along the left wall, facing right.
  var targets = [];
  for (var t = 0; t < 4; t++) {
    var tg = seg(38, 420 + t * 40, 38, 452 + t * 40, { kind: 'target', e: 0.3, r: 2.5, down: false });
    targets.push(tg);
  }

  var T = {
    W: W, H: H, R: 11,
    segs: segs,
    targets: targets,
    arch: { cx: CX, cy: CY, r: AR },
    bumpers: [
      { x: 200, y: 310, r: 26 },
      { x: 340, y: 310, r: 26 },
      { x: 270, y: 395, r: 26 }
    ],
    posts: [
      { x: 130, y: 520, r: 8 },
      { x: 410, y: 520, r: 8 }
    ],
    lanes: [180, 240, 300, 360].map(function (x) { return { x: x, y: 125, r: 15 }; }),
    spinner: { y: 470, x1: 432, x2: 506 },
    saucer: { x: 270, y: 560, r: 16 },
    flippers: [
      { px: 170, py: 880, sx: 1 },
      { px: 370, py: 880, sx: -1 }
    ],
    flipper: { L: 88, r0: 12, r1: 6, rest: 28 * Math.PI / 180, up: -22 * Math.PI / 180 },
    lane: { x: 540, rest: 979, floor: 991, left: 520, right: 560, top: 330 },
    inlanes: [{ x1: 76, x2: 110, y: 790 }, { x1: 430, x2: 464, y: 790 }]
  };
  window.TABLE = T;
})();
