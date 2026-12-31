/* New Year fireworks that write your words. By Yorben Vander Sleyen, yorben.me/new-year */
(function () {
  'use strict';
  var T = window.WISH || {}, doc = document, root = doc.documentElement;
  var sceneC = doc.getElementById('scene'), fxC = doc.getElementById('fx');
  var sctx = sceneC.getContext('2d'), ctx = fxC.getContext('2d');
  var params = new URLSearchParams(location.search), manual = params.has('manual');
  var calm = !manual && window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- helpers ----------
  var seed = 20270101;
  function srand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  var rnd = manual ? srand : Math.random;
  function r(a, b) { return a + (b - a) * rnd(); }
  function pick(a) { return a[Math.floor(rnd() * a.length)]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function clean(v, n) { return Array.from((v || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim()).slice(0, n).join(''); }

  var COLORS = [[255, 205, 120], [226, 238, 255], [255, 104, 92], [120, 200, 255], [255, 158, 196], [124, 232, 196], [190, 160, 255], [255, 170, 84]];
  var GOLD = 0, WHITE = 1, RED = 2, BLUE = 3, PINK = 4, MINT = 5, VIOLET = 6, AMBER = 7;

  // ---------- size ----------
  var thrift = 1, slow = 0, W = 0, H = 0, D = 1, ground = 0, lakeTop = 0, lakeBottom = 0;
  var light = doc.createElement('canvas'), mask = doc.createElement('canvas'), lx = light.getContext('2d'), mx = mask.getContext('2d'), LQ = 4;
  // The glow: the sky made smaller step by step, and added up again on the way back.
  var chain = [2, 4, 8, 16, 32].map(function (q) { var k = doc.createElement('canvas'); return { q: q, c: k, x: k.getContext('2d') }; });
  var bloomA = chain[1].c, BA = 4;

  function resize() {
    var box = sceneC.parentNode.getBoundingClientRect(), w = Math.round(box.width), h = Math.round(box.height);
    if (!w || !h) return;
    W = w; H = h; D = manual ? (window.devicePixelRatio || 1) : Math.min(window.devicePixelRatio || 1, 2) * thrift;
    [sceneC, fxC].forEach(function (c) { c.width = W * D; c.height = H * D; });
    chain.forEach(function (k) { k.c.width = Math.ceil(W / k.q); k.c.height = Math.ceil(H / k.q); k.x.imageSmoothingQuality = 'high'; });
    light.width = mask.width = Math.ceil(W / LQ); light.height = mask.height = Math.ceil(H / LQ);
    var u = clamp(W / 1000, 0.52, 1.25), pb = doc.getElementById('panel'), pt = pb && pb.offsetParent && !root.classList.contains('tv') ? pb.getBoundingClientRect().top - box.top : 0;
    ground = Math.round(pt > 200 ? pt - (W < 700 ? 34 : 44) * u : H * 0.74);
    paintScene();
  }

  // ---------- the village ----------
  var plowY = 0, windows = [];
  function ridge(c, y, amp, seedN, step, fill, H2) {
    c.beginPath(); c.moveTo(-10, H2);
    for (var x = -10; x <= W + 10; x += step) {
      var n = Math.sin(x * 0.0031 + seedN) * 0.55 + Math.sin(x * 0.0079 + seedN * 2.3) * 0.3 + Math.sin(x * 0.019 + seedN * 4.1) * 0.15;
      c.lineTo(x, y - n * amp);
    }
    c.lineTo(W + 10, H2); c.closePath(); c.fillStyle = fill; c.fill();
  }
  function ridgeY(x, y, amp, seedN) { return y - (Math.sin(x * 0.0031 + seedN) * 0.55 + Math.sin(x * 0.0079 + seedN * 2.3) * 0.3 + Math.sin(x * 0.019 + seedN * 4.1) * 0.15) * amp; }

  function pine(c, m, x, y, s, dark) {
    for (var i = 0; i < 4; i++) {
      var w = s * (0.17 + i * 0.085), t = y - s + i * s * 0.2, b = t + s * 0.36;
      c.fillStyle = dark; c.beginPath(); c.moveTo(x, t); c.lineTo(x + w, b); c.lineTo(x - w, b); c.closePath(); c.fill();
      [c, m].forEach(function (k, j) {
        k.fillStyle = j ? 'rgba(255,255,255,.8)' : 'rgba(150,172,216,.42)';
        k.beginPath(); k.moveTo(x, t); k.lineTo(x + w * 0.62, t + (b - t) * 0.62); k.quadraticCurveTo(x + w * 0.2, t + (b - t) * 0.5, x, t + (b - t) * 0.7); k.quadraticCurveTo(x - w * 0.24, t + (b - t) * 0.46, x - w * 0.62, t + (b - t) * 0.62); k.closePath(); k.fill();
      });
    }
  }
  function house(c, m, x, y, w, h, lit) {
    var roof = h * 0.62;
    c.fillStyle = '#141b30'; c.fillRect(x, y - h, w, h);
    c.fillStyle = 'rgba(120,145,200,.10)'; c.fillRect(x, y - h, w * 0.5, h);
    [c, m].forEach(function (k, j) {
      k.fillStyle = j ? '#fff' : '#5a6c98';
      k.beginPath(); k.moveTo(x - w * 0.12, y - h); k.lineTo(x + w * 0.5, y - h - roof); k.lineTo(x + w * 1.12, y - h); k.quadraticCurveTo(x + w * 1.1, y - h + 3, x + w, y - h + 2.5); k.lineTo(x, y - h + 2.5); k.quadraticCurveTo(x - w * 0.1, y - h + 3, x - w * 0.12, y - h); k.closePath(); k.fill();
    });
    var n = w > 24 ? 2 : 1, ww = Math.max(2.4, w * 0.16), wh = ww * 1.25;
    for (var i = 0; i < n; i++) {
      if (!lit[i % lit.length]) continue;
      var cx = x + w * (n === 2 ? 0.27 + i * 0.46 : 0.5), cy = y - h * 0.5;
      var g = c.createRadialGradient(cx, cy, 0, cx, cy, ww * 5); g.addColorStop(0, 'rgba(255,190,96,.42)'); g.addColorStop(1, 'rgba(255,190,96,0)');
      c.fillStyle = g; c.fillRect(cx - ww * 5, cy - ww * 5, ww * 10, ww * 10);
      c.fillStyle = '#ffd793'; c.fillRect(cx - ww / 2, cy - wh / 2, ww, wh); if (i === 0) windows.push(cx);
      c.fillStyle = 'rgba(60,34,10,.7)'; c.fillRect(cx - 0.4, cy - wh / 2, 0.8, wh); c.fillRect(cx - ww / 2, cy - 0.4, ww, 0.8);
    }
  }
  function paintScene() {
    var c = sctx, m = mx, keep = seed; seed = 77; windows = [];
    c.setTransform(D, 0, 0, D, 0, 0); m.setTransform(1 / LQ, 0, 0, 1 / LQ, 0, 0); m.clearRect(0, 0, W, H);
    var g = c.createLinearGradient(0, 0, 0, ground);
    g.addColorStop(0, '#04060f'); g.addColorStop(0.45, '#0a1124'); g.addColorStop(0.82, '#16203d'); g.addColorStop(1, '#26304f');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (var i = 0; i < W * ground / 3600; i++) {
      var sx = srand() * W, sy = Math.pow(srand(), 1.35) * ground * 0.95, a = 0.12 + srand() * 0.6;
      c.fillStyle = 'rgba(214,226,255,' + (a * (1 - sy / ground * 0.75)).toFixed(3) + ')'; var ss = srand() < 0.08 ? 1.7 : 0.95; c.fillRect(sx, sy, ss, ss);
    }
    var u = clamp(W / 1000, 0.52, 1.25);
    ridge(c, ground - 34 * u, 40 * u, 1.2, 8, '#1b2644', H); ridge(m, ground - 34 * u, 40 * u, 1.2, 8, 'rgba(255,255,255,.26)', H);
    ridge(c, ground - 12 * u, 26 * u, 4.4, 8, '#141d37', H); m.globalCompositeOperation = 'destination-out'; ridge(m, ground - 12 * u, 26 * u, 4.4, 8, '#fff', H); m.globalCompositeOperation = 'source-over'; ridge(m, ground - 12 * u, 26 * u, 4.4, 8, 'rgba(255,255,255,.4)', H);
    var x;
    for (x = -10; x < W + 20; x += r2(9, 20) * u) pine(c, m, x, ridgeY(x, ground - 9 * u, 26 * u, 4.4) + 4, r2(15, 31) * u, '#0a1022');
    function r2(a, b) { return a + (b - a) * srand(); }
    // the shore the village stands on
    var shore = ground + 12 * u;
    [c, m].forEach(function (k, j) {
      k.beginPath(); k.moveTo(-10, H); k.lineTo(-10, shore - 6 * u);
      for (var q = -10; q <= W + 10; q += 12) k.lineTo(q, shore - 7 * u - Math.sin(q * 0.011 + 0.6) * 5 * u - Math.sin(q * 0.027) * 2 * u);
      k.lineTo(W + 10, H); k.closePath();
      if (j) { k.globalCompositeOperation = 'destination-out'; k.fillStyle = '#fff'; k.fill(); k.globalCompositeOperation = 'source-over'; k.fillStyle = 'rgba(255,255,255,.85)'; }
      else { var gg = c.createLinearGradient(0, shore - 14 * u, 0, shore + 20 * u); gg.addColorStop(0, '#5a6b98'); gg.addColorStop(1, '#33416a'); k.fillStyle = gg; }
      k.fill();
    });
    // houses, and the church in the middle of them
    var mid = W * (W < 700 ? 0.5 : 0.5), span = Math.min(W * 0.92, 620 * u + 120), hx = mid - span / 2;
    while (hx < mid + span / 2) {
      var hw = r2(17, 30) * u, hh = r2(11, 17) * u;
      if (Math.abs(hx + hw / 2 - (mid + 70 * u)) > 30 * u) house(c, m, hx, shore - 4 * u - Math.sin(hx * 0.011 + 0.6) * 4 * u, hw, hh, [srand() < 0.85, srand() < 0.6]);
      hx += hw + r2(5, 26) * u;
      if (srand() < 0.34) { pine(c, m, hx + 4 * u, shore - 1 * u, r2(24, 42) * u, '#0a1124'); hx += 16 * u; }
    }
    var tx = mid + 70 * u, ty = shore - 5 * u;
    house(c, m, tx - 2 * u, ty, 34 * u, 19 * u, [true, true]);
    c.fillStyle = '#10172b'; c.fillRect(tx - 12 * u, ty - 44 * u, 13 * u, 44 * u);
    c.fillStyle = '#ffd793'; c.fillRect(tx - 7.4 * u, ty - 36 * u, 3.6 * u, 6.4 * u);
    [c, m].forEach(function (k, j) { k.fillStyle = j ? 'rgba(255,255,255,.9)' : '#52638f'; k.beginPath(); k.moveTo(tx - 14 * u, ty - 43 * u); k.lineTo(tx - 5.5 * u, ty - 82 * u); k.lineTo(tx + 3 * u, ty - 43 * u); k.closePath(); k.fill(); });
    // the frozen lake
    lakeTop = shore + 9 * u; lakeBottom = Math.min(H, lakeTop + Math.max(70, (H - lakeTop) * 0.62));
    var lg = c.createLinearGradient(0, lakeTop, 0, lakeBottom); lg.addColorStop(0, '#1d2847'); lg.addColorStop(0.5, '#121a33'); lg.addColorStop(1, '#0c1226');
    c.fillStyle = lg; c.fillRect(0, lakeTop, W, H - lakeTop);
    m.clearRect(0, lakeTop, W, H - lakeTop);
    for (i = 0; i < 46; i++) { var ly = lakeTop + Math.pow(srand(), 1.6) * (lakeBottom - lakeTop), lw = r2(18, 150) * u * (0.4 + (ly - lakeTop) / 90); c.fillStyle = 'rgba(170,192,236,' + (0.02 + srand() * 0.055).toFixed(3) + ')'; c.fillRect(srand() * W - lw / 2, ly, lw, 1); }
    // window light on the ice
    windows.forEach(function (wx) {
      for (var k = 0; k < 9; k++) { var ww = (5 + srand() * 13) * u * (1 - k * 0.05); c.fillStyle = 'rgba(255,196,110,' + (0.2 * Math.pow(1 - k / 9, 1.4)).toFixed(3) + ')'; c.fillRect(wx - ww / 2 + (srand() - 0.5) * 5 * u, lakeTop + 2 + k * 4.4 * u + srand() * 2, ww, 1.2 * u); }
    });
    // the near bank, where the plow drives
    var bank = lakeBottom - 26 * u; plowY = bank + 9 * u;
    [c, m].forEach(function (k, j) {
      k.beginPath(); k.moveTo(-10, H + 10); k.lineTo(-10, bank);
      for (var q = -10; q <= W + 10; q += 14) k.lineTo(q, bankY(q, bank, u));
      k.lineTo(W + 10, H + 10); k.closePath();
      if (j) k.fillStyle = 'rgba(255,255,255,.62)';
      else { var bg = c.createLinearGradient(0, bank - 16 * u, 0, H); bg.addColorStop(0, '#6d7fae'); bg.addColorStop(0.12, '#4a5a87'); bg.addColorStop(0.55, '#27335a'); bg.addColorStop(1, '#141c36'); k.fillStyle = bg; }
      k.fill();
    });
    bankAt = bank; unit = u;
    seed = keep;
  }
  var bankAt = 0, unit = 1;
  function bankY(x, b, u) { return b - Math.sin(x * 0.006 + 1.1) * 9 * u - Math.sin(x * 0.017 + 2) * 3.4 * u; }

  // ---------- sparks ----------
  var sparks = [], shells = [], flashes = [], letters = [], smoke = [], time = 0;
  function spark(x, y, vx, vy, life, c, o) {
    if (sparks.length > 2600) return;
    o = o || {};
    sparks.push({ x: x, y: y, lx: x, ly: y, vx: vx, vy: vy, age: 0, life: life, c: c, c2: o.c2, drag: o.drag === undefined ? 1.7 : o.drag, g: o.g === undefined ? 46 : o.g, w: o.w || 1.5, tw: o.tw || 0, lag: o.lag || 6, crackle: o.crackle || 0 });
  }
  function flash(x, y, c, p) { flashes.push({ x: x, y: y, c: COLORS[c], p: p, age: 0 }); if (flashes.length > 9) flashes.shift(); }
  function puff(x, y, n, s) { if (calm) return; for (var i = 0; i < n; i++) smoke.push({ x: x + r(-s, s) * 0.4, y: y + r(-s, s) * 0.4, s: s * r(0.6, 1.1), vx: r(-3, 9), age: 0, life: r(3.5, 6) }); if (smoke.length > 34) smoke.splice(0, smoke.length - 34); }

  var size = function () { return clamp(Math.min(W * 1.5, (ground - 40) * 1.7) / 720, 0.62, 1.9); };
  var KINDS = {
    peony: function (x, y, s, c) { var c2 = rnd() < 0.3 ? (c === GOLD ? RED : GOLD) : undefined; ball(x, y, 130, 225 * s, 1.9, c, { c2: c2, w: 1.9 }); ball(x, y, 36, 90 * s, 1.2, WHITE, {}); },
    twin: function (x, y, s, c) { ball(x, y, 110, 235 * s, 1.9, c, { w: 1.9 }); ball(x, y, 56, 120 * s, 1.7, c === WHITE ? RED : WHITE, { tw: 1 }); },
    willow: function (x, y, s) { ball(x, y, 120, 185 * s, 3.3, GOLD, { drag: 1.15, g: 58, lag: 2.6, w: 1.5, tw: 0.5 }); },
    crackle: function (x, y, s) { ball(x, y, 100, 205 * s, 1.6, AMBER, { crackle: 1, tw: 1, w: 1.9 }); },
    ring: function (x, y, s, c) { var t = r(0.25, 0.6), a0 = r(-0.5, 0.5); for (var i = 0; i < 54; i++) { var a = i / 54 * 6.2832, px = Math.cos(a) * 200 * s, py = Math.sin(a) * 200 * s * t; spark(x, y, px * Math.cos(a0) - py * Math.sin(a0), px * Math.sin(a0) + py * Math.cos(a0), 1.7, c, {}); } ball(x, y, 34, 70 * s, 1.3, WHITE, {}); },
    snowflake: function (x, y, s) {
      var a0 = r(0, 1); for (var k = 0; k < 6; k++) { var a = a0 + k * Math.PI / 3, ca = Math.cos(a), sa = Math.sin(a);
        for (var j = 1; j <= 11; j++) spark(x, y, ca * j * 21 * s, sa * j * 21 * s, r(1.9, 2.3), j % 3 ? WHITE : BLUE, { g: 26, tw: 0.5 });
        [5, 8].forEach(function (b) { for (var q = 1; q <= 3; q++) [-1, 1].forEach(function (d) { var e = a + d * 1.02; spark(x, y, (ca * b * 21 + Math.cos(e) * q * 20) * s, (sa * b * 21 + Math.sin(e) * q * 20) * s, r(1.9, 2.2), BLUE, { g: 26, tw: 0.5 }); }); }); }
    },
    heart: function (x, y, s) { for (var i = 0; i < 84; i++) { var t = i / 84 * 6.2832, hx = 16 * Math.pow(Math.sin(t), 3), hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)); spark(x, y, hx * 12.4 * s, hy * 12.4 * s, r(2.1, 2.5), i % 5 ? RED : PINK, { g: 24, tw: 0.4 }); } }
  };
  function ball(x, y, n, sp, life, c, o) {
    if (calm) n = Math.round(n * 0.4);
    for (var i = 0; i < n; i++) {
      var a = r(0, 6.2832), z = r(-1, 1), q = Math.sqrt(1 - z * z), v = sp * r(0.88, 1.06);
      spark(x, y, Math.cos(a) * q * v, z * v, life * r(0.72, 1.08), c, o);
    }
  }
  function launch(x, y, kind, c, delay, then, scale) {
    var sx = clamp(x + r(-60, 60) * unit, W * 0.06, W * 0.94);
    shells.push({ sx: sx, sy: lakeTop - 2, x: sx, y: lakeTop, tx: x, ty: y, t: -(delay || 0), T: r(0.95, 1.15) * clamp((lakeTop - y) / 420, 0.72, 1.15), kind: kind, c: c, then: then, scale: scale || 1, whistled: false });
  }
  function burst(s) {
    var k = size();
    if (s.then) { s.then(s.x, s.y); flash(s.x, s.y, s.c, 0.95); puff(s.x, s.y, 3, 70 * k); sound.boom(0.85, s.x / W); return; }
    KINDS[s.kind](s.x, s.y, k * s.scale * r(0.8, 1.12), s.c);
    flash(s.x, s.y, s.kind === 'willow' || s.kind === 'crackle' ? GOLD : s.kind === 'snowflake' ? BLUE : s.kind === 'heart' ? RED : s.c, 1);
    puff(s.x, s.y, 4, 84 * k); sound.boom(1, s.x / W); if (s.kind === 'crackle' || s.kind === 'willow') sound.crackle(s.x / W);
  }

  // ---------- words ----------
  var FONT = "'Geist', 'Helvetica Neue', 'Noto Sans', system-ui, sans-serif";
  var tc = doc.createElement('canvas'), tx2 = tc.getContext('2d', { willReadFrequently: true });
  function pieces(text) {
    if (/\s/.test(text)) return { list: text.split(' '), glue: ' ' };
    if (/[\u3040-\u30ff\u3400-\u9fff]/.test(text)) {
      try { return { list: Array.from(new Intl.Segmenter(T.lang, { granularity: 'word' }).segment(text), function (q) { return q.segment; }), glue: '' }; } catch (e) { return { list: Array.from(text), glue: '' }; }
    }
    return { list: [text], glue: ' ' };
  }
  function layout(text, zw, zh) {
    var p = pieces(text), n = p.list.length, best = null;
    tx2.font = '600 100px ' + FONT;
    for (var k = 1; k <= Math.min(4, n); k++) {
      // spread the words over k lines as evenly as possible
      var widths = p.list.map(function (w) { return tx2.measureText(w).width; }), lines = null, lo = Math.max.apply(null, widths), hi = tx2.measureText(p.list.join(p.glue)).width + 1;
      for (var it = 0; it < 14; it++) {
        var midW = (lo + hi) / 2, out = [], cur = '';
        p.list.forEach(function (w) { var next = cur ? cur + p.glue + w : w; if (cur && tx2.measureText(next).width > midW) { out.push(cur); cur = w; } else cur = next; }); out.push(cur);
        if (out.length <= k) { hi = midW; lines = out; } else lo = midW;
      }
      if (!lines) continue;
      var wide = Math.max.apply(null, lines.map(function (l) { return tx2.measureText(l).width; }));
      var f = Math.min(zw / wide * 100, zh / (lines.length * 1.04), W < 700 ? 118 : root.classList.contains('tv') ? 330 : 176);
      if (!best || f > best.f * 1.06) best = { f: f, lines: lines };
    }
    return best;
  }
  var wordBox = null;
  function points(line, f, cx, cy, budget) {
    var q = 1, w = Math.ceil(measure(line, f) + f * 0.5), h = Math.ceil(f * 1.5);
    tc.width = w; tc.height = h; tx2.font = '600 ' + f + 'px ' + FONT; tx2.textBaseline = 'middle'; tx2.textAlign = 'center'; tx2.fillStyle = '#fff';
    tx2.fillText(line, w / 2, h / 2);
    var d = tx2.getImageData(0, 0, w, h).data, area = 0, i;
    for (i = 3; i < d.length; i += 4 * 3) if (d[i] > 120) area++;
    area *= 3;
    var step = Math.max(W < 700 ? 3.3 : 3.6, Math.sqrt(area / budget)), out = [];
    for (var y = step / 2, row = 0; y < h; y += step * 0.87, row++) for (var x = (row % 2) * step / 2; x < w; x += step) {
      var X = Math.round(x + (rnd() - 0.5) * step * 0.35), Y = Math.round(y + (rnd() - 0.5) * step * 0.35);
      if (X >= 0 && Y >= 0 && X < w && Y < h && d[(Y * w + X) * 4 + 3] > 120) out.push([cx - w / 2 + X, cy - h / 2 + Y]);
    }
    return { p: out, step: step };
  }
  function measure(line, f) { tx2.font = '600 ' + f + 'px ' + FONT; return tx2.measureText(line).width; }
  function zone() {
    var top = 74, bottom = ground - 54 * unit, el = doc.getElementById('panel');
    if (el && el.offsetParent && !root.classList.contains('tv')) { var b = el.getBoundingClientRect(), p = fxC.getBoundingClientRect(); if (b.height) bottom = Math.min(bottom, b.top - p.top - 30); }
    if (root.classList.contains('tv')) top = H * 0.08;
    return { top: top, bottom: Math.max(bottom, top + 90), w: Math.min(W * 0.9, 1040) };
  }
  // Writes a text in the sky: one rocket per line, and every spark flies to its own place in a letter.
  function write(text, c, hold, delay, instant) {
    if (!text) return 0;
    var z = zone(), l = layout(text, z.w, (z.bottom - z.top) * 0.86), total = l.lines.length * l.f * 1.04, y = (z.top + z.bottom) / 2 - total / 2 + l.f * 0.52;
    var budget = (W < 700 ? 620 : 980) / l.lines.length;
    wordBox = [y - l.f * 0.6, y - l.f * 0.6 + total];
    l.lines.forEach(function (line, i) {
      var cy = y + i * l.f * 1.04, set = points(line, l.f, W / 2, cy, budget), col = Array.isArray(c) ? c[i % c.length] : c;
      var go = function (bx, by) {
        var k = Math.max(0.95, set.step * 0.6);
        set.p.forEach(function (p) {
          letters.push({ x0: bx, y0: by, x: bx, y: by, lx: bx, ly: by, tx: p[0], ty: p[1], age: 0, fly: instant ? r(0.16, 0.26) : r(0.62, 0.98), hold: hold + r(-0.12, 0.5), c: rnd() < 0.2 ? WHITE : col, s: k * r(0.8, 1.2), ph: r(0, 6.28), sp: r(5, 13) });
        });
        ball(bx, by, 26, 250 * size(), 0.9, WHITE, { tw: 1 });
      };
      if (instant) { go(W / 2, cy); flash(W / 2, cy, col, 0.6); sound.boom(0.5, 0.5); }
      else launch(W / 2 + (i % 2 ? 1 : -1) * Math.min(90, W * 0.08) * (l.lines.length > 1 ? 1 : 0), cy, 'words', col, (delay || 0) + i * 0.28, go);
    });
    return hold + 1.95;
  }

  // ---------- drawing ----------
  var dots = COLORS.map(function (c) {
    var k = doc.createElement('canvas'); k.width = k.height = 48; var g2 = k.getContext('2d'), g = g2.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.13, 'rgba(255,255,255,.9)'); g.addColorStop(0.27, 'rgba(' + c + ',.95)'); g.addColorStop(0.5, 'rgba(' + c + ',.2)'); g.addColorStop(1, 'rgba(' + c + ',0)');
    g2.fillStyle = g; g2.fillRect(0, 0, 48, 48); return k;
  });
  var fog = (function () { var k = doc.createElement('canvas'); k.width = k.height = 64; var q = k.getContext('2d'), g = q.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(180,195,230,.5)'); g.addColorStop(1, 'rgba(180,195,230,0)'); q.fillStyle = g; q.fillRect(0, 0, 64, 64); return k; })();
  var A = 7;
  function draw(dt) {
    var i, s, c = ctx, buckets = {};
    c.setTransform(D, 0, 0, D, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, W, H);
    // smoke, lit by the bursts around it
    var glowNow = 0; flashes.forEach(function (f) { glowNow += f.v || 0; });
    for (i = smoke.length - 1; i >= 0; i--) {
      s = smoke[i]; s.age += dt; if (s.age > s.life) { smoke.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y -= 3 * dt; var q = s.age / s.life, sz = s.s * (1 + q * 1.5);
      c.globalAlpha = 0.045 * (1 - q) * clamp(0.35 + glowNow, 0, 1.4); c.drawImage(fog, s.x - sz, s.y - sz, sz * 2, sz * 2);
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'lighter';
    function seg(x1, y1, x2, y2, col, al, w) {
      var k = col * 100 + Math.min(A - 1, Math.floor(al * A)) * 10 + (w > 1.7 ? 1 : 0);
      (buckets[k] || (buckets[k] = [])).push(x1, y1, x2, y2);
    }
    // rockets
    for (i = shells.length - 1; i >= 0; i--) {
      s = shells[i]; s.t += dt; if (s.t < 0) continue;
      if (!s.whistled) { s.whistled = true; sound.lift(s.sx / W); }
      var e = clamp(s.t / s.T, 0, 1), k = 1 - Math.pow(1 - e, 2.3), ox = s.x, oy = s.y;
      s.x = s.sx + (s.tx - s.sx) * k + Math.sin(e * 9 + s.sx) * 2 * (1 - e); s.y = s.sy + (s.ty - s.sy) * k;
      if (e >= 1) { shells.splice(i, 1); burst(s); continue; }
      seg(ox, oy + 3, s.x, s.y, GOLD, 0.9 * (1 - e * 0.55), 2);
      if (rnd() < dt * 90) spark(s.x, s.y + 3, r(-9, 9), r(14, 60), r(0.25, 0.7), GOLD, { drag: 2.4, g: 40, w: 1, tw: 1, lag: 16 });
    }
    // sparks
    for (i = sparks.length - 1; i >= 0; i--) {
      s = sparks[i]; s.age += dt; var p = s.age / s.life;
      if (p >= 1) {
        if (s.crackle && !calm) for (var n = 0; n < 3; n++) spark(s.x, s.y, r(-46, 46), r(-46, 46), r(0.12, 0.34), WHITE, { drag: 4, g: 20, w: 1, lag: 22 });
        sparks[i] = sparks[sparks.length - 1]; sparks.pop(); continue;
      }
      var dr = Math.exp(-s.drag * dt); s.vx *= dr; s.vy = s.vy * dr + s.g * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      var lg = 1 - Math.exp(-s.lag * dt); s.lx += (s.x - s.lx) * lg; s.ly += (s.y - s.ly) * lg;
      var al = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45; if (s.tw && p > 0.35 && rnd() < s.tw * 0.5) al *= 0.15; if (al < 0.03) continue;
      var col = s.c2 !== undefined && p > 0.5 ? s.c2 : s.c, mxx = (s.x + s.lx) / 2, my = (s.y + s.ly) / 2;
      seg(s.lx, s.ly, mxx, my, col, al * 0.36, s.w); seg(mxx, my, s.x, s.y, col, al * 0.95, s.w);
    }
    // sparks that are part of a letter; laid over each other instead of added up, so they keep their colour
    c.lineCap = 'round'; c.globalCompositeOperation = 'source-over';
    for (i = letters.length - 1; i >= 0; i--) {
      s = letters[i]; s.age += dt; var a2 = s.age;
      if (a2 < s.fly) {
        var f = a2 / s.fly, z = 1 - Math.pow(1 - f, 3.4), px = s.x, py = s.y;
        s.x = s.x0 + (s.tx - s.x0) * z; s.y = s.y0 + (s.ty - s.y0) * z + Math.sin(f * 3.1416) * 7;
        seg(px - (s.x - px) * 1.6, py - (s.y - py) * 1.6, s.x, s.y, s.c, 0.62, 1.4); c.globalAlpha = 0.9; dot(s, s.s * 2.1); continue;
      }
      if (a2 > s.fly + s.hold) {
        if (!calm || rnd() < 0.3) spark(s.x, s.y, r(-26, 26), r(-22, 18), r(0.7, 1.7), s.c, { g: 74, drag: 1.1, w: 1.2, tw: 0.9, lag: 6 });
        letters[i] = letters[letters.length - 1]; letters.pop(); continue;
      }
      var settle = Math.min(1, (a2 - s.fly) / 0.5), tw = 0.72 + 0.28 * Math.sin(time * s.sp + s.ph), late = clamp((s.fly + s.hold - a2) / 0.6, 0.5, 1);
      s.x = s.tx; s.y = s.ty + (a2 - s.fly) * 1.5; c.globalAlpha = (1 - 0.06 * settle) * (calm ? 1 : tw) * late; dot(s, s.s * (2.7 - 0.5 * settle));
    }
    function dot(o, w2) { c.drawImage(dots[o.c], o.x - w2, o.y - w2, w2 * 2, w2 * 2); }
    c.globalAlpha = 1; c.globalCompositeOperation = 'lighter';
    for (var key in buckets) {
      var b = buckets[key], kk = +key, cc = COLORS[Math.floor(kk / 100)], alpha = (Math.floor(kk / 10) % 10 + 1) / A;
      c.strokeStyle = 'rgba(' + cc + ',' + alpha.toFixed(2) + ')'; c.lineWidth = kk % 10 ? 2.3 : 1.45; c.beginPath();
      for (i = 0; i < b.length; i += 4) { c.moveTo(b[i], b[i + 1]); c.lineTo(b[i + 2], b[i + 3]); }
      c.stroke();
    }
    // bloom: the same picture, small and blurred, laid over itself
    var from = fxC, many = clamp(1 - letters.length / 1700, 0.4, 1), n5 = chain.length;
    for (i = 0; i < n5; i++) { var ch = chain[i]; ch.x.globalCompositeOperation = 'copy'; ch.x.globalAlpha = 1; ch.x.drawImage(from, 0, 0, ch.c.width, ch.c.height); from = ch.c; }
    for (i = n5 - 2; i >= 1; i--) { ch = chain[i]; ch.x.globalCompositeOperation = 'lighter'; ch.x.globalAlpha = 0.85; ch.x.drawImage(chain[i + 1].c, 0, 0, ch.c.width, ch.c.height); }
    c.globalAlpha = 0.95 * many; c.drawImage(bloomA, 0, 0, W, H); c.globalAlpha = 1;
    // light on the snow
    lx.globalCompositeOperation = 'source-over'; lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, light.width, light.height); lx.setTransform(1 / LQ, 0, 0, 1 / LQ, 0, 0); lx.globalCompositeOperation = 'lighter';
    var any = false;
    for (i = flashes.length - 1; i >= 0; i--) {
      f = flashes[i]; f.age += dt; f.v = f.p * (f.age < 0.06 ? f.age / 0.06 : Math.exp(-(f.age - 0.06) * 1.9)); if (f.age > 2.6) { flashes.splice(i, 1); continue; }
      var R = W * 0.62 + 160, v = f.v * (calm ? 0.35 : 1); any = true;
      var gr = lx.createRadialGradient(f.x, ground, 0, f.x, ground, R); gr.addColorStop(0, 'rgba(' + f.c + ',' + (0.5 * v).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(' + f.c + ',0)');
      lx.fillStyle = gr; lx.fillRect(0, ground - 120, W, H);
      var hr = 260 * size(), hg = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, hr); hg.addColorStop(0, 'rgba(' + f.c + ',' + (0.17 * v).toFixed(3) + ')'); hg.addColorStop(1, 'rgba(' + f.c + ',0)');
      c.fillStyle = hg; c.fillRect(f.x - hr, f.y - hr, hr * 2, hr * 2);
    }
    if (letters.length) {
      any = true; var ln = letters[0], la = Math.min(1, letters.length / 420) * 0.26, lc = COLORS[ln.c === WHITE ? GOLD : ln.c], g3 = lx.createRadialGradient(W / 2, ground, 0, W / 2, ground, W * 0.6 + 120);
      g3.addColorStop(0, 'rgba(' + lc + ',' + la.toFixed(3) + ')'); g3.addColorStop(1, 'rgba(' + lc + ',0)'); lx.fillStyle = g3; lx.fillRect(0, ground - 120, W, H);
    }
    if (any) { lx.setTransform(1, 0, 0, 1, 0, 0); lx.globalCompositeOperation = 'destination-in'; lx.drawImage(mask, 0, 0); c.drawImage(light, 0, 0, W, H); }
    // the sky once more, upside down in the ice
    var lh = Math.min(lakeBottom, H) - lakeTop, strips = 12;
    c.save(); c.beginPath(); c.moveTo(0, lakeTop); c.lineTo(W, lakeTop); for (var bx = W; bx >= 0; bx -= 40) c.lineTo(bx, bankY(bx, bankAt, unit) - 1); c.lineTo(0, bankY(0, bankAt, unit) - 1); c.closePath(); c.clip();
    var srcH = lakeTop / BA;
    for (i = 0; i < strips; i++) {
      var y0 = i / strips, y1 = (i + 1) / strips, sy0 = srcH * (1 - y1), sh = srcH / strips, wob = Math.sin(time * 1.6 + i * 1.7) * (1.2 + i * 0.35);
      c.globalAlpha = 0.62 * (1 - y0 * 0.72);
      c.save(); c.translate(wob, lakeTop + lh * y1); c.scale(1, -1); c.drawImage(bloomA, 0, sy0, bloomA.width, sh, 0, 0, W, lh / strips + 0.6); c.restore();
    }
    c.restore(); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    drawPlow(dt);
  }

  // ---------- the little red plow ----------
  var plow = { x: -80, dir: 1, wait: 5 };
  function drawPlow(dt) {
    if (plow.wait > 0) { plow.wait -= dt; return; }
    plow.x += plow.dir * 34 * unit * dt;
    if (plow.x > W + 90 || plow.x < -90) { plow.dir *= -1; plow.wait = r(9, 20); plow.x = clamp(plow.x, -85, W + 85); return; }
    var c = ctx, x = plow.x, y = bankY(x, bankAt, unit) + 5 * unit, a = Math.atan2(bankY(x + 8, bankAt, unit) - bankY(x - 8, bankAt, unit), 16), s = 0.62 * Math.max(0.8, unit);
    c.save(); c.translate(x, y); c.rotate(a); c.scale(plow.dir * s, s); c.translate(0, -1);
    var hg = c.createLinearGradient(30, 0, 120, 0); hg.addColorStop(0, 'rgba(255,226,160,.34)'); hg.addColorStop(1, 'rgba(255,226,160,0)'); c.fillStyle = hg; c.beginPath(); c.moveTo(26, -13); c.lineTo(120, -20); c.lineTo(120, 6); c.lineTo(26, -6); c.closePath(); c.fill();
    c.fillStyle = '#d8382c'; rr(c, -24, -21, 30, 15, 3); c.fill(); c.fillStyle = '#ee4b3c'; rr(c, 2, -32, 19, 26, 4); c.fill();
    c.fillStyle = '#ffe3a3'; rr(c, 7, -28, 11, 9, 2); c.fill(); c.fillStyle = '#fff'; c.fillRect(-23, -24, 27, 4);
    c.fillStyle = '#ffb52e'; c.globalAlpha = 0.55 + 0.45 * Math.sin(time * 9); c.beginPath(); c.arc(11, -35, 2.6, 0, 7); c.fill(); c.globalAlpha = 1;
    c.fillStyle = '#0d1220'; [-15, 12].forEach(function (w) { c.beginPath(); c.arc(w, -4, 6, 0, 7); c.fill(); });
    c.strokeStyle = '#ffb52e'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(27, -18); c.quadraticCurveTo(22, -8, 30, 0); c.stroke();
    c.fillStyle = '#e9eef9'; c.beginPath(); c.arc(35, -3, 6, 0, 7); c.arc(40, -1, 4.5, 0, 7); c.fill(); c.restore();
  }
  function rr(c, x, y, w, h, q) { c.beginPath(); c.moveTo(x + q, y); c.arcTo(x + w, y, x + w, y + h, q); c.arcTo(x + w, y + h, x, y + h, q); c.arcTo(x, y + h, x, y, q); c.arcTo(x, y, x + w, y, q); c.closePath(); }

  // ---------- sound, made on the spot ----------
  var sound = (function () {
    var ac = null, out, wet, noise, on = false;
    function start() {
      if (ac) return; var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ac = new AC(); out = ac.createDynamicsCompressor(); out.connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); var d = noise.getChannelData(0); for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      var ir = ac.createBuffer(2, ac.sampleRate * 2.6, ac.sampleRate); for (var ch = 0; ch < 2; ch++) { var b = ir.getChannelData(ch); for (i = 0; i < b.length; i++) b[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / b.length, 3.2) * (i < 900 ? 0 : 1); }
      wet = ac.createConvolver(); wet.buffer = ir; var g = ac.createGain(); g.gain.value = 0.55; wet.connect(g); g.connect(out);
    }
    function chain(pan, gain) { var g = ac.createGain(); g.gain.value = gain; var last = g; if (ac.createStereoPanner) { var p = ac.createStereoPanner(); p.pan.value = clamp((pan - 0.5) * 1.3, -0.8, 0.8); g.connect(p); last = p; } last.connect(out); last.connect(wet); return g; }
    function hiss(at, dur, type, f0, f1, vol, pan) {
      var s = ac.createBufferSource(); s.buffer = noise; s.loop = true; s.loopStart = Math.random(); var f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + dur); f.Q.value = type === 'bandpass' ? 3 : 0.4;
      var g = ac.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.03, dur * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, at + dur); s.connect(f); f.connect(g); g.connect(chain(pan, 1)); s.start(at, Math.random()); s.stop(at + dur + 0.05);
    }
    var last = 0;
    return {
      get on() { return on; },
      set: function (v) { on = v; if (v) { start(); if (ac && ac.state === 'suspended') ac.resume(); } else if (ac) ac.suspend(); },
      lift: function (pan) { if (on && ac) hiss(ac.currentTime, 0.75, 'bandpass', 700, 2600, 0.05, pan); },
      boom: function (v, pan) {
        if (!on || !ac) return; var t = ac.currentTime + 0.1; if (t - last < 0.05) return; last = t;
        var o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.35); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.75 * v, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7); o.connect(g); g.connect(chain(pan, 0.8)); o.start(t); o.stop(t + 0.75);
        hiss(t, 0.5, 'lowpass', 2400, 160, 0.5 * v, pan);
      },
      crackle: function (pan) { if (!on || !ac) return; for (var i = 0; i < 26; i++) hiss(ac.currentTime + 0.9 + Math.random() * 1.2, 0.035, 'highpass', 2600, 4200, 0.05 + Math.random() * 0.12, pan); }
    };
  })();

  // ---------- the show ----------
  var queue = [], nextShell = 0, busyUntil = 0, script = [], pos = 0, onEnd = null, lively = 1;
  function play(list, end) { script = list; pos = 0; onEnd = end || null; busyUntil = time + 0.25; }
  function direct() {
    if (time >= busyUntil && script.length) {
      if (pos >= script.length) { if (onEnd) { var f = onEnd; onEnd = null; f(); } pos = 0; busyUntil = time + (looping ? 3.4 : 1e9); return; }
      var s = script[pos++];
      if (s.call) s.call();
      else if (s.words) busyUntil = time + write(s.words, s.c, s.hold || 2.7) - 0.25;
      else if (s.salvo) { salvo(s.salvo); busyUntil = time + (s.wait || 2.2); }
      else busyUntil = time + (s.wait || 1);
    }
    if (time >= nextShell && lively > 0) {
      nextShell = time + r(0.7, 1.9) / lively / (calm ? 0.4 : 1);
      // While words hang in the sky, the other fireworks stay at the sides.
      var words = letters.length > 0, x = words ? (rnd() < 0.5 ? r(0.05, 0.17) : r(0.83, 0.95)) * W : r(0.12, 0.88) * W, y = ground * r(words ? 0.3 : 0.16, words ? 0.62 : 0.5), small = 1;
      if (words && W < 700) { var z = wordBox; small = 0.5; x = r(0.12, 0.88) * W; y = z && rnd() < 0.55 && z[0] > 150 ? r(74, z[0] - 62) : Math.min(ground - 40, (z ? z[1] : ground * 0.6) + r(48, 90)); }
      launch(x, Math.max(56, y), pick(['peony', 'peony', 'twin', 'willow', 'ring', 'snowflake', 'crackle']), pick([GOLD, WHITE, RED, BLUE, PINK, MINT, VIOLET]), 0, null, small);
    }
  }
  function salvo(n) { for (var i = 0; i < n; i++) launch((n === 1 ? 0.5 : 0.12 + 0.76 * i / (n - 1)) * W, Math.max(60, ground * (0.24 + 0.16 * ((i + 1) % 2))), pick(['peony', 'twin', 'willow', 'ring', 'snowflake']), pick([GOLD, RED, BLUE, MINT, PINK, VIOLET]), i * 0.13); }
  var looping = true;

  var past = 0, running = false, hidden = false;
  function step(dt) { time += dt; direct(); draw(dt); }
  function frame(t) {
    if (!running) return; requestAnimationFrame(frame);
    var dt = Math.min(0.05, (t - past) / 1000 || 0.016); past = t; if (hidden) return; step(dt);
    // A device that cannot keep up gets a coarser picture instead of a slower show.
    slow = dt > 0.045 ? slow + 1 : Math.max(0, slow - 1); if (slow > 70 && thrift > 0.5 && time > 2) { thrift *= 0.72; slow = 0; resize(); }
  }
  function start() { if (running || manual) return; running = true; past = performance.now(); requestAnimationFrame(frame); }

  var api = window.Fireworks = {
    play: play, write: write, launch: launch, salvo: salvo, sound: sound, step: step, clean: clean, resize: resize,
    colors: { GOLD: GOLD, WHITE: WHITE, RED: RED, BLUE: BLUE, PINK: PINK, MINT: MINT, VIOLET: VIOLET, AMBER: AMBER },
    loop: function (v) { looping = v; }, lively: function (v) { lively = v; }, clear: function () { letters.forEach(function (l) { l.hold = 0; }); shells = shells.filter(function (q) { return !q.then; }); }, get time() { return time; }, get size() { return [W, H, ground]; }
  };
  resize();
  if (window.ResizeObserver) { var tmo; new ResizeObserver(function () { clearTimeout(tmo); tmo = setTimeout(function () { var b = sceneC.parentNode.getBoundingClientRect(); if (Math.round(b.width) !== W || Math.abs(Math.round(b.height) - H) > 90) resize(); }, 120); }).observe(sceneC.parentNode); }
  // The show rests when nobody can see it.
  if (window.IntersectionObserver) new IntersectionObserver(function (e) { hidden = !e[0].isIntersecting; }).observe(sceneC.parentNode);
  fxC.addEventListener('pointerdown', function (e) { var b = fxC.getBoundingClientRect(), y = e.clientY - b.top; if (y > ground) y = ground * r(0.2, 0.5); launch(e.clientX - b.left, Math.max(50, y), pick(['peony', 'twin', 'willow', 'ring', 'snowflake', 'heart', 'crackle']), pick([GOLD, RED, BLUE, MINT, PINK, VIOLET]), 0); });
  start();
})();
