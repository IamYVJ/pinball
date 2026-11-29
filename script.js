/* Pinball — engine. Plain JS, no dependencies. Table geometry lives in table.js. */
(function () {
  'use strict';

  /* 1. CONFIG ------------------------------------------------------------ */
  var T = window.TABLE;
  var R = T.R;
  var K = {
    G: 1250, MAXV: 2600, DRAG: 0.9998, SUB: 4, STEP: 1 / 120,
    E_POST: 0.55, E_BUMP: 0.5, BUMP_K: 640, SLING_K: 480,
    FLIP_W: 18, FLIP_E: 0.3, FLIP_MU: 0.12, WALL_MU: 0.05,
    PLUNGE_MAX: 2000, PLUNGE_MIN: 1350, PLUNGE_TIME: 0.8, PULL_PX: 30, SAVE_T: 8, BALLS: 3, TILT_AT: 3
  };
  var RANKS = ['Observer', 'Surveyor', 'Navigator', 'Astronomer'];
  var SURVEYS = [
    { id: 'bump',  txt: 'Strike the bumpers',      n: 20 },
    { id: 'phase', txt: 'Clear the Phases',        n: 2 },
    { id: 'spin',  txt: 'Spin the Orrery',         n: 30 },
    { id: 'star',  txt: 'Light S T A R',           n: 2 },
    { id: 'comet', txt: 'Visit the Comet saucer',  n: 2 }
  ];
  var params = new URLSearchParams(location.search);
  var DEBUG = params.has('debug');
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 2. STORAGE ----------------------------------------------------------- */
  var store = {
    get: function (k) { try { return localStorage.getItem('pinball.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('pinball.' + k, v); } catch (e) {} }
  };

  /* 3. DOM --------------------------------------------------------------- */
  function $(id) { return document.getElementById(id); }
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var stage = $('stage'), toastEl = $('toast'), touchEl = $('touch'), hintEl = $('hint'), fineEl = $('fine');
  var overlays = ['ov-menu', 'ov-pause', 'ov-over'];

  /* 4. STATE ------------------------------------------------------------- */
  var mode = 'menu';           // menu | launch | play | drain | over
  var paused = false;
  var G = null;                // game state
  var ball = { x: 540, y: T.lane.rest, vx: 0, vy: 0, hold: 0, trail: [] };
  var fl = T.flippers.map(function (f) { return { px: f.px, py: f.py, sx: f.sx, ang: T.flipper.rest, w: 0, down: false }; });
  var keys = {};
  var pulling = false, pull = 0;
  var colors = {};
  var best = parseInt(store.get('best') || '0', 10) || 0;
  var fx = { bump: [0, 0, 0], sling: [0, 0], shake: 0, nudgeT: 0, spin: 0, spinV: 0, saucerT: 0 };
  var toastT = 0, drainT = 0, stuckT = 0, lastSpinSnd = 0;
  var stepsLast = 0, fps = 0;

  function newGame() {
    return {
      ball: 1, score: 0, mult: 1, rank: 0, extraUsed: false, extraPending: false,
      lanes: [false, false, false, false], survey: null, progress: 0,
      bumps: 0, hits: 0, spins: 0, playT: 0, tilt: 0, tilted: false, comet: 0, sling: 0,
      cleared: 0
    };
  }
  G = newGame();

  /* 5. AUDIO ------------------------------------------------------------- */
  var actx = null, muted = store.get('muted') === '1';
  function ensureAudio() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
    if (actx && actx.state === 'suspended') actx.resume();
  }
  function blip(f0, f1, dur, type, gain, delay) {
    if (muted || !actx) return;
    var t = actx.currentTime + (delay || 0);
    var o = actx.createOscillator(), g = actx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(gain || 0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(actx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  var snd = {
    flip: function () { blip(140, 90, 0.05, 'square', 0.035); },
    bump: function () { blip(520, 780, 0.07, 'triangle', 0.06); },
    sling: function () { blip(300, 200, 0.04, 'square', 0.04); },
    lane: function () { blip(880, 880, 0.12, 'sine', 0.05); },
    target: function () { blip(220, 180, 0.08, 'triangle', 0.07); },
    spin: function () { var n = performance.now(); if (n - lastSpinSnd > 40) { lastSpinSnd = n; blip(1200, 1100, 0.02, 'square', 0.015); } },
    plunge: function () { blip(90, 400, 0.18, 'sawtooth', 0.04); },
    drain: function () { blip(300, 70, 0.45, 'triangle', 0.07); },
    survey: function () { [523, 659, 784, 1047].forEach(function (f, i) { blip(f, f, 0.16, 'sine', 0.06, i * 0.09); }); },
    saucer: function () { blip(180, 360, 0.2, 'triangle', 0.06); },
    tilt: function () { blip(70, 55, 0.5, 'sawtooth', 0.06); },
    wall: function () { blip(160, 120, 0.03, 'sine', 0.02); }
  };

  /* 6. HUD / OVERLAYS ---------------------------------------------------- */
  function pad(n, w) { n = String(Math.max(0, Math.floor(n))); while (n.length < w) n = '0' + n; return n; }
  function hud() {
    $('h-ball').textContent = Math.min(G.ball, K.BALLS) + '/' + K.BALLS;
    $('h-score').textContent = pad(G.score, 8);
    $('h-mult').textContent = '×' + G.mult;
    $('h-rank').textContent = RANKS[G.rank];
  }
  function toast(text, ms) {
    toastEl.textContent = text; toastEl.classList.add('show'); toastT = (ms || 1600) / 1000;
    $('sr').textContent = text;
  }
  function showOverlay(id) {
    overlays.forEach(function (o) { $(o).hidden = (o !== id); });
    if (id) { var p = $(id).querySelector('[data-primary]'); if (p) p.focus({ preventScroll: true }); }
    else stage.focus({ preventScroll: true });
  }

  /* 7. THEME ------------------------------------------------------------- */
  function readColors() {
    var cs = getComputedStyle(document.documentElement);
    function v(n, d) { return (cs.getPropertyValue(n) || d).trim() || d; }
    colors = { ink: v('--ink', '#141414'), accent: v('--accent', '#E4572E'), muted: v('--muted', '#6E6B66'),
               surface: v('--surface', '#FBFAF7'), bg: v('--bg', '#F4F2ED'), tile: v('--tile', '#DAD5CB') };
  }
  function themeLabel() {
    var t = document.documentElement.getAttribute('data-theme');
    $('b-theme').textContent = 'Theme: ' + (t || 'auto');
  }
  function cycleTheme() {
    var t = document.documentElement.getAttribute('data-theme');
    var n = t === null ? 'light' : t === 'light' ? 'dark' : null;
    if (n) document.documentElement.setAttribute('data-theme', n); else document.documentElement.removeAttribute('data-theme');
    store.set('theme', n || 'auto');
    themeLabel(); readColors();
  }
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readColors);

  /* 8. SCORING / SURVEYS ------------------------------------------------- */
  function add(n) {
    G.score += n;
    if (!G.extraUsed && G.score >= 1000000) grantExtra();
  }
  function grantExtra() {
    if (G.extraUsed) return;
    G.extraUsed = true; G.extraPending = true;
    toast('Extra ball', 2200); snd.survey();
  }
  function pickSurvey() {
    var cur = G.survey ? G.survey.id : null, opts = SURVEYS.filter(function (s) { return s.id !== cur; });
    G.survey = opts[Math.floor(Math.random() * opts.length)];
    G.progress = 0;
  }
  function surveyTick(id, n) {
    if (!G.survey || G.survey.id !== id) return;
    G.progress += n;
    if (G.progress >= G.survey.n) {
      var prize = 25000 * (G.rank + 1);
      if (G.rank < RANKS.length - 1) { G.rank++; if (G.rank === RANKS.length - 1) grantExtra(); }
      add(prize);
      toast('Survey complete · ' + RANKS[G.rank] + ' · +' + prize.toLocaleString('en-US'), 2400);
      snd.survey();
      pickSurvey();
    }
  }

  /* 9. BALL LIFECYCLE ---------------------------------------------------- */
  function startGame() {
    G = newGame(); pickSurvey();
    T.targets.forEach(function (t) { t.down = false; });
    beginBall();
  }
  function beginBall() {
    mode = 'launch'; pull = 0; pulling = false;
    ball.x = T.lane.x; ball.y = T.lane.rest; ball.vx = ball.vy = 0; ball.hold = 0; ball.trail.length = 0;
    G.tilt = 0; G.tilted = false; G.playT = 0;
    if (!G.saved) { G.saveUsed = false; G.mult = 1; G.lanes = [false, false, false, false]; G.bumps = 0; G.hits = 0; G.spins = 0; }
    G.saved = false;
    hud();
    toast('Hold space, release to launch', 2000);
  }
  function launch(power) {
    var jitter = 1 + (Math.random() - 0.5) * 0.06;
    ball.vx = 0; ball.vy = -(K.PLUNGE_MIN + power * (K.PLUNGE_MAX - K.PLUNGE_MIN)) * jitter;
    mode = 'play'; G.playT = 0; snd.plunge();
  }
  function drainBall() {
    snd.drain();
    if (G.playT < K.SAVE_T && !G.tilted && !G.saveUsed) {
      G.saved = true; G.saveUsed = true; toast('Ball saved', 1800); beginBall(); return;
    }
    var bonus = G.tilted ? 0 : (G.bumps * 100 + G.hits * 500 + Math.round(G.spins) * 10) * G.mult;
    add(bonus);
    toast(G.tilted ? 'Tilt · no bonus' : 'Bonus ' + bonus.toLocaleString('en-US') + ' · ×' + G.mult, 2000);
    mode = 'drain'; drainT = 2.2; hud();
  }
  function afterDrain() {
    if (G.extraPending) { G.extraPending = false; beginBall(); return; }
    if (G.ball >= K.BALLS) return gameOver();
    G.ball++; beginBall();
  }
  function gameOver() {
    mode = 'over';
    var isNew = G.score > best;
    if (isNew) { best = G.score; store.set('best', String(best)); }
    $('ov-table').innerHTML =
      '<dt>Score</dt><dd>' + pad(G.score, 8) + '</dd>' +
      '<dt>Rank</dt><dd>' + RANKS[G.rank] + '</dd>' +
      '<dt class="total">Best</dt><dd class="total">' + pad(best, 8) + '</dd>';
    $('ov-new').hidden = !isNew;
    showOverlay('ov-over');
  }

  /* 10. INPUT ------------------------------------------------------------ */
  function rotateLanes(dir) {
    var l = G.lanes;
    if (dir < 0) l.push(l.shift()); else l.unshift(l.pop());
  }
  function setFlip(i, down) {
    var f = fl[i];
    if (f.down === down) return;
    f.down = down;
    if (down && !paused && (mode === 'play' || mode === 'launch') && !G.tilted) { snd.flip(); rotateLanes(i === 0 ? -1 : 1); }
  }
  function setPull(on) {
    if (on === pulling) return;
    pulling = on;
    if (!on && mode === 'launch' && !paused && pull > 0.02) launch(pull);
    else if (!on) pull = 0;
  }
  function nudge(dx, dy) {
    if (mode !== 'play' || paused || G.tilted || fx.nudgeT > 0) return;
    fx.nudgeT = 0.25; fx.shake = 0.15;
    ball.vx += dx; ball.vy += dy;
    G.tilt += 1;
    if (G.tilt >= K.TILT_AT) { G.tilted = true; toast('Tilt', 2000); snd.tilt(); fl.forEach(function (f) { f.down = false; }); }
  }
  function clearInput() { keys = {}; fl.forEach(function (f) { f.down = false; }); pulling = false; pull = 0; }

  function key(code, down, e) {
    var handled = true;
    switch (code) {
      case 'KeyZ': case 'ArrowLeft': if (mode !== 'menu' && mode !== 'over') setFlip(0, down); else handled = false; break;
      case 'Slash': case 'ArrowRight': if (mode !== 'menu' && mode !== 'over') setFlip(1, down); else handled = false; break;
      case 'Space': case 'ArrowDown':
        if (mode === 'launch' || mode === 'play') setPull(down); else handled = false; break;
      case 'KeyQ': if (down) nudge(-170, -80); break;
      case 'KeyE': if (down) nudge(170, -80); break;
      case 'KeyC': if (down) nudge(0, -170); break;
      case 'KeyP': case 'Escape': if (down) togglePause(); break;
      case 'KeyM': if (down) toggleMute(); break;
      default: handled = false;
    }
    if (handled && e) e.preventDefault();
    return handled;
  }
  window.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    ensureAudio();
    if (e.repeat) { if (['Space', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash'].indexOf(e.code) >= 0) e.preventDefault(); return; }
    if (paused || mode === 'menu' || mode === 'over') {
      if (e.code === 'KeyP' || e.code === 'Escape' || e.code === 'KeyM') { key(e.code, true, e); return; }
      return; // buttons handle Enter/Space natively
    }
    key(e.code, true, e);
  });
  window.addEventListener('keyup', function (e) { key(e.code, false, null); });
  window.addEventListener('blur', function () { clearInput(); if (mode === 'play' || mode === 'launch') pause(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { clearInput(); if (mode === 'play' || mode === 'launch') pause(); } });

  // Touch: dedicated buttons, plus left / right halves of the table.
  function hold(el, on, off) {
    el.addEventListener('pointerdown', function (e) { e.preventDefault(); ensureAudio(); try { el.setPointerCapture(e.pointerId); } catch (x) {} on(); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { el.addEventListener(ev, function () { off(); }); });
  }
  hold($('t-left'), function () { setFlip(0, true); }, function () { setFlip(0, false); });
  hold($('t-right'), function () { setFlip(1, true); }, function () { setFlip(1, false); });
  hold($('t-plunge'), function () { setPull(true); }, function () { setPull(false); });
  var ptrs = {};
  canvas.addEventListener('pointerdown', function (e) {
    if (mode !== 'play' && mode !== 'launch') return;
    ensureAudio();
    var r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (mode === 'launch' && x > 0.88 && y > 0.8) { ptrs[e.pointerId] = 'p'; setPull(true); }
    else { var side = x < 0.5 ? 0 : 1; ptrs[e.pointerId] = side; setFlip(side, true); }
    try { canvas.setPointerCapture(e.pointerId); } catch (x2) {}
  });
  function ptrEnd(e) {
    var s = ptrs[e.pointerId]; if (s === undefined) return;
    delete ptrs[e.pointerId];
    if (s === 'p') setPull(false); else setFlip(s, false);
  }
  canvas.addEventListener('pointerup', ptrEnd);
  canvas.addEventListener('pointercancel', ptrEnd);

  function pause() { if (paused || (mode !== 'play' && mode !== 'launch' && mode !== 'drain')) return; paused = true; clearInput(); showOverlay('ov-pause'); $('b-pause').textContent = 'Resume'; }
  function resume() { if (!paused) return; paused = false; showOverlay(null); $('b-pause').textContent = 'Pause'; last = performance.now(); }
  function togglePause() { if (paused) resume(); else pause(); }
  function toggleMute() {
    muted = !muted; store.set('muted', muted ? '1' : '0'); muteLabel();
  }
  function muteLabel() { $('b-mute').textContent = muted ? 'Sound off' : 'Sound on'; $('b-mute').setAttribute('aria-pressed', String(muted)); }

  $('b-play').addEventListener('click', function () { ensureAudio(); showOverlay(null); startGame(); });
  $('b-again').addEventListener('click', function () { ensureAudio(); showOverlay(null); startGame(); });
  $('b-resume').addEventListener('click', resume);
  $('b-restart').addEventListener('click', function () { paused = false; $('b-pause').textContent = 'Pause'; showOverlay(null); startGame(); });
  $('b-pause').addEventListener('click', togglePause);
  $('b-mute').addEventListener('click', function () { ensureAudio(); toggleMute(); });
  $('b-theme').addEventListener('click', cycleTheme);

  /* 11. PHYSICS ---------------------------------------------------------- */
  // Resolve a contact. n points from the surface toward the ball. vs is surface velocity.
  // Returns the impact speed along the normal (>0 when the ball was moving into the surface).
  function resolve(nx, ny, pen, e, mu, vsx, vsy) {
    ball.x += nx * pen; ball.y += ny * pen;
    var rvx = ball.vx - vsx, rvy = ball.vy - vsy;
    var vn = rvx * nx + rvy * ny;
    if (vn >= 0) return 0;
    var ee = -vn < 60 ? 0 : e;                 // no bounce for resting contact
    rvx -= (1 + ee) * vn * nx; rvy -= (1 + ee) * vn * ny;
    var tx = -ny, ty = nx, vt = rvx * tx + rvy * ty;
    var dv = Math.min(Math.abs(vt), mu * (1 + ee) * -vn);
    var s = vt > 0 ? -1 : 1;
    rvx += s * dv * tx; rvy += s * dv * ty;
    ball.vx = rvx + vsx; ball.vy = rvy + vsy;
    return -vn;
  }

  function collideSeg(s) {
    var ex = s.x2 - s.x1, ey = s.y2 - s.y1, l2 = ex * ex + ey * ey;
    var t = ((ball.x - s.x1) * ex + (ball.y - s.y1) * ey) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    var qx = s.x1 + ex * t, qy = s.y1 + ey * t;
    var nx = ball.x - qx, ny = ball.y - qy, d = Math.sqrt(nx * nx + ny * ny), rr = R + s.r;
    if (d >= rr) return;
    if (s.oneway) {
      var side = (ball.x - s.x1) * s.nx + (ball.y - s.y1) * s.ny;
      if (side <= 0 || ball.vx * s.nx + ball.vy * s.ny >= 0) return;
    }
    if (s.kind === 'target' && s.down) return;
    if (d < 1e-6) { var l = Math.sqrt(l2); nx = -ey / l; ny = ex / l; d = 0; } else { nx /= d; ny /= d; }
    var imp = resolve(nx, ny, rr - d, s.e, K.WALL_MU, 0, 0);
    if (imp <= 0) return;
    if (s.kind === 'sling') {
      if (imp > 60 && !s.cool) {
        var out = ball.vx * s.nx + ball.vy * s.ny;
        if (out < K.SLING_K) { ball.vx += s.nx * (K.SLING_K - out); ball.vy += s.ny * (K.SLING_K - out); }
        s.cool = 0.1; s.flash = 0.12; add(50); snd.sling();
      }
    } else if (s.kind === 'target') {
      s.down = true; s.flash = 0.2; G.hits++; add(500 * G.mult); snd.target();
      if (T.targets.every(function (t) { return t.down; })) {
        G.cleared++; add(5000); surveyTick('phase', 1); toast('Phases clear', 1400);
        if (G.mult < 5) { G.mult++; hud(); }
        fx.resetTargets = 1.0;
      }
    } else if (imp > 300) snd.wall();
  }

  function collideCircle(c, e, bump) {
    var nx = ball.x - c.x, ny = ball.y - c.y, d = Math.sqrt(nx * nx + ny * ny), rr = R + c.r;
    if (d >= rr) return;
    if (d < 1e-6) { nx = 0; ny = -1; d = 0; } else { nx /= d; ny /= d; }
    var imp = resolve(nx, ny, rr - d, e, 0.02, 0, 0);
    if (bump) {
      var out = ball.vx * nx + ball.vy * ny;
      if (out < K.BUMP_K) { ball.vx += nx * (K.BUMP_K - out); ball.vy += ny * (K.BUMP_K - out); }
      return true;
    }
    if (imp > 300) snd.wall();
    return false;
  }

  function collideFlipper(f) {
    var F = T.flipper, L = F.L, ca = Math.cos(f.ang), sa = Math.sin(f.ang);
    var dx = f.sx * ca * L, dy = sa * L;
    var rx = ball.x - f.px, ry = ball.y - f.py;
    var t = (rx * dx + ry * dy) / (dx * dx + dy * dy);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    var qx = f.px + dx * t, qy = f.py + dy * t, rad = F.r0 + (F.r1 - F.r0) * t;
    var nx = ball.x - qx, ny = ball.y - qy, d = Math.sqrt(nx * nx + ny * ny);
    if (d >= rad + R) return;
    if (d < 1e-6) { nx = 0; ny = -1; d = 0; } else { nx /= d; ny /= d; }
    var rt = t * L;
    resolve(nx, ny, rad + R - d, K.FLIP_E, K.FLIP_MU, f.w * rt * (-f.sx * sa), f.w * rt * ca);
  }

  var prevBall = { x: 0, y: 0 }, inLane = [false, false, false, false], inSauc = false;
  function sensors() {
    // S T A R rollovers
    for (var i = 0; i < T.lanes.length; i++) {
      var l = T.lanes[i], dx = ball.x - l.x, dy = ball.y - l.y, inside = dx * dx + dy * dy < l.r * l.r;
      if (inside && !inLane[i]) {
        if (!G.lanes[i]) { G.lanes[i] = true; add(500); snd.lane(); }
        if (G.lanes.every(Boolean)) {
          G.lanes = [false, false, false, false];
          if (G.mult < 5) G.mult++;
          add(5000); toast('S T A R · bonus ×' + G.mult, 1600); snd.survey(); surveyTick('star', 1); hud();
        }
      }
      inLane[i] = inside;
    }
    // Orrery (spinner): crossing the line
    var sp = T.spinner;
    if ((prevBall.y - sp.y) * (ball.y - sp.y) < 0 && ball.x > sp.x1 && ball.x < sp.x2) {
      var revs = Math.max(0.5, Math.min(6, Math.hypot(ball.vx, ball.vy) / 380));
      fx.spinV = Math.max(fx.spinV, revs * 4 * Math.PI);
      G.spins += revs; add(Math.round(revs * 50)); surveyTick('spin', revs); snd.spin();
    }
    // inlane sensors
    for (var k = 0; k < T.inlanes.length; k++) {
      var il = T.inlanes[k];
      if ((prevBall.y - il.y) * (ball.y - il.y) < 0 && ball.x > il.x1 && ball.x < il.x2 && ball.vy > 0) add(250);
    }
    // Comet saucer
    var s = T.saucer, ddx = ball.x - s.x, ddy = ball.y - s.y;
    var near = ddx * ddx + ddy * ddy < (s.r - 2) * (s.r - 2);
    if (near && !inSauc && fx.saucerT <= 0 && Math.hypot(ball.vx, ball.vy) < 1100) {
      ball.hold = 0.9; ball.x = s.x; ball.y = s.y; ball.vx = ball.vy = 0;
      add(1000 * G.mult); G.comet++; surveyTick('comet', 1); snd.saucer(); fx.saucerT = 2.2;
    }
    inSauc = near;
  }

  function stepFlippers(h) {
    for (var i = 0; i < fl.length; i++) {
      var f = fl[i], tgt = (f.down && !G.tilted) ? T.flipper.up : T.flipper.rest;
      if (f.ang === tgt) { f.w = 0; continue; }
      var dir = tgt > f.ang ? 1 : -1, na = f.ang + dir * K.FLIP_W * h;
      if ((dir > 0 && na > tgt) || (dir < 0 && na < tgt)) na = tgt;
      f.w = (na - f.ang) / h; f.ang = na;
    }
  }

  function physics(dt) {
    var h = dt / K.SUB;
    for (var sub = 0; sub < K.SUB; sub++) {
      stepFlippers(h);
      if (ball.hold > 0) continue;
      prevBall.x = ball.x; prevBall.y = ball.y;
      ball.vy += K.G * h;
      ball.vx *= K.DRAG; ball.vy *= K.DRAG;
      var sp = Math.hypot(ball.vx, ball.vy);
      if (sp > K.MAXV) { ball.vx *= K.MAXV / sp; ball.vy *= K.MAXV / sp; }
      ball.x += ball.vx * h; ball.y += ball.vy * h;
      for (var pass = 0; pass < 2; pass++) {
        var segs = T.segs;
        for (var j = 0; j < segs.length; j++) collideSeg(segs[j]);
        for (var b = 0; b < T.bumpers.length; b++) {
          if (collideCircle(T.bumpers[b], K.E_BUMP, true) && pass === 0) {
            fx.bump[b] = 0.15; G.bumps++; add(100 * G.mult); surveyTick('bump', 1); snd.bump();
          }
        }
        for (var p = 0; p < T.posts.length; p++) collideCircle(T.posts[p], K.E_POST, false);
        for (var q = 0; q < fl.length; q++) collideFlipper(fl[q]);
      }
      sensors();
    }
  }

  /* 12. UPDATE ----------------------------------------------------------- */
  function update(dt) {
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.classList.remove('show'); }
    fx.nudgeT = Math.max(0, fx.nudgeT - dt); fx.shake = Math.max(0, fx.shake - dt);
    for (var i = 0; i < 3; i++) fx.bump[i] = Math.max(0, fx.bump[i] - dt);
    T.segs.forEach(function (s) { if (s.cool) s.cool = Math.max(0, s.cool - dt); if (s.flash) s.flash = Math.max(0, s.flash - dt); });
    fx.spin += fx.spinV * dt; fx.spinV *= Math.exp(-3.2 * dt); if (fx.spinV < 0.2) fx.spinV = 0;
    fx.saucerT = Math.max(0, fx.saucerT - dt);
    if (fx.resetTargets > 0) { fx.resetTargets -= dt; if (fx.resetTargets <= 0) T.targets.forEach(function (t) { t.down = false; }); }
    if (G.tilt > 0) G.tilt = Math.max(0, G.tilt - 0.4 * dt);

    if (mode === 'launch') {
      if (pulling) pull = Math.min(1, pull + dt / K.PLUNGE_TIME);
      ball.y = T.lane.rest + pull * K.PULL_PX;
    } else if (mode === 'play') {
      G.playT += dt;
      if (ball.hold > 0) {
        ball.hold -= dt;
        if (ball.hold <= 0) {
          var a = (-90 + (Math.random() - 0.5) * 30) * Math.PI / 180;
          ball.vx = Math.cos(a) * 1000; ball.vy = Math.sin(a) * 1000;
        }
      }
      physics(dt);
      pull = Math.max(0, pull - dt * 7);
      var sp = Math.hypot(ball.vx, ball.vy);
      // fell back into the plunger lane
      if (ball.x > T.lane.left && ball.y > 940 && sp < 40 && ball.hold <= 0) { mode = 'launch'; pull = 0; ball.vx = ball.vy = 0; ball.x = T.lane.x; ball.y = T.lane.rest; toast('Hold space, release to launch', 1800); }
      else if (ball.y > T.H + 40) drainBall();
      // stuck detector
      if (sp < 8 && ball.hold <= 0 && ball.y < 940) { stuckT += dt; if (stuckT > 3) { ball.vx += (Math.random() - 0.5) * 300; ball.vy -= 260; stuckT = 0; } } else stuckT = 0;
      // trail
      if (!reduced) { ball.trail.push(ball.x, ball.y); if (ball.trail.length > 18) ball.trail.splice(0, 2); }
    } else if (mode === 'drain') {
      ball.trail.length = 0;
      drainT -= dt; if (drainT <= 0) afterDrain();
    }
    // keep flippers animating while the ball is in the lane
    if (mode === 'launch') stepFlippers(dt);
    hud();
  }

  /* 13. RENDER ----------------------------------------------------------- */
  var view = { s: 1, w: 580, h: 1000 };
  function resize() {
    var top = stage.getBoundingClientRect().top + window.scrollY;
    var reserve = 24;
    if (touchEl.classList.contains('on')) reserve += touchEl.offsetHeight + 12;
    if (hintEl && hintEl.offsetParent) reserve += hintEl.offsetHeight + 12;
    if (fineEl && !fineEl.hidden) reserve += fineEl.offsetHeight + 12;
    var availH = Math.max(320, window.innerHeight - top - reserve);
    var availW = stage.parentElement.clientWidth;
    var h = availH, w = h * (T.W / T.H);
    if (w > availW) { w = availW; h = w * (T.H / T.W); }
    stage.style.width = Math.floor(w) + 'px'; stage.style.height = Math.floor(h) + 'px';
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    view.s = canvas.width / T.W; view.w = canvas.width; view.h = canvas.height;
  }

  function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function text(str, x, y, font, color, align, alpha, spacing) {
    ctx.save(); ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = spacing;
    ctx.fillText(str, x, y); ctx.restore();
  }

  function draw() {
    var c = colors;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = c.surface; ctx.fillRect(0, 0, view.w, view.h);
    var sx = 0, sy = 0;
    if (fx.shake > 0 && !reduced) { sx = (Math.random() - 0.5) * 6; sy = (Math.random() - 0.5) * 6; }
    ctx.setTransform(view.s, 0, 0, view.s, sx * view.s, sy * view.s);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // typographic centrepiece
    text('Meridian', 270, 700, 'italic 300 64px Fraunces, Georgia, serif', c.ink, 'center', 0.07);
    if (G.survey && mode !== 'menu') {
      text('SURVEY · ' + RANKS[G.rank].toUpperCase(), 270, 470, '500 11px "IBM Plex Mono", monospace', c.muted, 'center', 1, '2px');
      text(G.survey.txt, 270, 496, 'italic 300 22px Fraunces, Georgia, serif', c.ink, 'center', 0.9);
      text(Math.min(Math.floor(G.progress), G.survey.n) + ' / ' + G.survey.n, 270, 522, '500 12px "IBM Plex Mono", monospace', c.accent, 'center', 1, '1px');
    }

    // walls
    ctx.strokeStyle = c.ink; ctx.lineWidth = 2; ctx.globalAlpha = 0.7;
    T.segs.forEach(function (s) {
      if (s.kind === 'target' || s.kind === 'sling' || s.kind === 'gate') return;
      line(s.x1, s.y1, s.x2, s.y2);
    });
    ctx.globalAlpha = 1;
    // gate (dashed)
    ctx.save(); ctx.setLineDash([3, 6]); ctx.strokeStyle = c.muted; ctx.lineWidth = 1.5; line(520, 170, 520, 330); ctx.restore();
    // slings
    T.segs.forEach(function (s) {
      if (s.kind !== 'sling') return;
      ctx.strokeStyle = s.flash > 0 ? c.accent : c.ink; ctx.lineWidth = s.flash > 0 ? 4 : 2.5; ctx.globalAlpha = s.flash > 0 ? 1 : 0.85;
      line(s.x1, s.y1, s.x2, s.y2); ctx.globalAlpha = 1;
    });
    // phases
    T.targets.forEach(function (s, i) {
      ctx.lineWidth = 5; ctx.strokeStyle = s.down ? c.muted : (s.flash > 0 ? c.ink : c.accent); ctx.globalAlpha = s.down ? 0.25 : 1;
      line(s.x1, s.y1, s.x2, s.y2); ctx.globalAlpha = 1;
    });
    text('PHASES', 58, 400, '500 9px "IBM Plex Mono", monospace', c.muted, 'left', 1, '2px');
    // lane lights
    var letters = ['S', 'T', 'A', 'R'];
    T.lanes.forEach(function (l, i) {
      var on = G.lanes[i];
      ctx.beginPath(); ctx.arc(l.x, l.y, l.r - 2, 0, Math.PI * 2);
      if (on) { ctx.fillStyle = c.accent; ctx.fill(); } else { ctx.strokeStyle = c.muted; ctx.lineWidth = 1; ctx.stroke(); }
      text(letters[i], l.x, l.y + 1, '500 13px "IBM Plex Mono", monospace', on ? c.surface : c.muted, 'center');
    });
    // bumpers
    T.bumpers.forEach(function (b, i) {
      var f = fx.bump[i] > 0;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = f ? c.accent : c.surface; ctx.fill();
      ctx.strokeStyle = f ? c.accent : c.ink; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 8, 0, Math.PI * 2); ctx.strokeStyle = f ? c.surface : c.accent; ctx.lineWidth = 1.5; ctx.stroke();
    });
    // posts
    T.posts.forEach(function (p) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fillStyle = c.ink; ctx.globalAlpha = 0.75; ctx.fill(); ctx.globalAlpha = 1; });
    // orrery (spinner)
    var sp = T.spinner, mid = (sp.x1 + sp.x2) / 2, half = (sp.x2 - sp.x1) / 2;
    ctx.strokeStyle = c.muted; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); line(sp.x1, sp.y, sp.x2, sp.y); ctx.setLineDash([]);
    ctx.strokeStyle = c.accent; ctx.lineWidth = 3; var w = Math.cos(fx.spin) * half; line(mid - w, sp.y, mid + w, sp.y);
    text('ORRERY', mid, sp.y + 22, '500 9px "IBM Plex Mono", monospace', c.muted, 'center', 1, '2px');
    // comet saucer
    var sc = T.saucer;
    ctx.beginPath(); ctx.arc(sc.x, sc.y, sc.r, 0, Math.PI * 2); ctx.fillStyle = c.tile; ctx.globalAlpha = 0.6; ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = fx.saucerT > 1.4 ? c.accent : c.ink; ctx.lineWidth = 2; ctx.stroke();
    text('COMET', sc.x, sc.y + 32, '500 9px "IBM Plex Mono", monospace', c.muted, 'center', 1, '2px');
    // flippers
    var F = T.flipper;
    fl.forEach(function (f) {
      var ex = f.px + f.sx * Math.cos(f.ang) * F.L, ey = f.py + Math.sin(f.ang) * F.L;
      var ang = Math.atan2(ey - f.py, ex - f.px), nx = -Math.sin(ang), ny = Math.cos(ang);
      ctx.beginPath();
      ctx.moveTo(f.px + nx * F.r0, f.py + ny * F.r0); ctx.lineTo(ex + nx * F.r1, ey + ny * F.r1);
      ctx.arc(ex, ey, F.r1, ang + Math.PI / 2, ang - Math.PI / 2, true);
      ctx.lineTo(f.px - nx * F.r0, f.py - ny * F.r0);
      ctx.arc(f.px, f.py, F.r0, ang - Math.PI / 2, ang + Math.PI / 2, true);
      ctx.closePath(); ctx.fillStyle = c.ink; ctx.fill();
      ctx.beginPath(); ctx.arc(f.px, f.py, 3, 0, Math.PI * 2); ctx.fillStyle = c.surface; ctx.fill();
    });
    // plunger
    var py = (mode === 'launch' ? ball.y : T.lane.rest + pull * K.PULL_PX) + R + 1;
    ctx.strokeStyle = c.muted; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(540, 991);
    for (var z = 1; z <= 7; z++) ctx.lineTo(540 + (z % 2 ? 8 : -8), 991 - (991 - py) * z / 7);
    ctx.lineTo(540, py); ctx.stroke();
    ctx.fillStyle = c.ink; ctx.fillRect(528, py - 3, 24, 3);
    if (mode === 'launch') {
      ctx.strokeStyle = c.accent; ctx.lineWidth = 2; line(572, 985, 572, 985 - pull * 120);
    }
    // ball trail + ball
    if (!reduced && ball.trail.length > 4) {
      for (var t = 0; t < ball.trail.length - 2; t += 2) {
        ctx.globalAlpha = (t / ball.trail.length) * 0.35; ctx.fillStyle = c.accent;
        ctx.beginPath(); ctx.arc(ball.trail[t], ball.trail[t + 1], R * (0.4 + 0.5 * t / ball.trail.length), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (mode !== 'menu' && mode !== 'over' && mode !== 'drain') {
      ctx.beginPath(); ctx.arc(ball.x, ball.y, R, 0, Math.PI * 2); ctx.fillStyle = c.ink; ctx.fill();
      ctx.beginPath(); ctx.arc(ball.x - 3.5, ball.y - 3.5, 3, 0, Math.PI * 2); ctx.fillStyle = c.surface; ctx.globalAlpha = 0.5; ctx.fill(); ctx.globalAlpha = 1;
    }
    if (G.tilt >= 2 && !G.tilted) text('CAREFUL', 270, 620, '500 12px "IBM Plex Mono", monospace', c.accent, 'center', 1, '3px');
    if (G.tilted) text('TILT', 270, 600, 'italic 300 56px Fraunces, Georgia, serif', c.accent, 'center', 0.9);
    if (DEBUG) text(fps + ' fps · ' + stepsLast + ' steps', 10, 14, '11px monospace', c.muted, 'left');
  }

  /* 14. LOOP ------------------------------------------------------------- */
  var last = performance.now(), acc = 0, fpsT = 0, fpsN = 0;
  function frame(now) {
    var dt = Math.min(0.1, (now - last) / 1000); last = now;
    fpsT += dt; fpsN++; if (fpsT >= 0.5) { fps = Math.round(fpsN / fpsT); fpsT = 0; fpsN = 0; }
    if (!paused) {
      acc += dt; var n = 0;
      while (acc >= K.STEP && n < 8) { update(K.STEP); acc -= K.STEP; n++; }
      if (n === 8) acc = 0;
      stepsLast = n;
    }
    draw();
    requestAnimationFrame(frame);
  }

  /* 15. INIT ------------------------------------------------------------- */
  (function init() {
    var saved = store.get('theme');
    themeLabel(); muteLabel(); readColors();
    $('best-menu').textContent = pad(best, 8);
    if (window.matchMedia && matchMedia('(pointer: coarse)').matches) touchEl.classList.add('on');
    resize(); window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 150); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { resize(); readColors(); });
    pickSurvey(); hud();
    showOverlay('ov-menu');
    requestAnimationFrame(frame);

    if (DEBUG) {
      window.__pinball = {
        T: T, K: K, fl: fl, ball: ball,
        get: function () { return { mode: mode, x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy, score: G.score, ball: G.ball, mult: G.mult, rank: G.rank, G: G }; },
        place: function (x, y, vx, vy) { ball.x = x; ball.y = y; ball.vx = vx || 0; ball.vy = vy || 0; ball.hold = 0; },
        flip: function (i, d) { setFlip(i, d); },
        start: function () { showOverlay(null); startGame(); },
        launch: function (p) { if (mode === 'launch') launch(p); },
        step: function (n) { for (var i = 0; i < n; i++) update(K.STEP); },
        play: function () { mode = 'play'; }
      };
    }
  })();
})();
