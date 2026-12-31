/* The buttons, the link and the countdown around the fireworks. */
(function () {
  'use strict';
  var T = window.WISH, F = window.Fireworks, doc = document, root = doc.documentElement, C = F.colors;
  var $ = function (id) { return doc.getElementById(id); };
  var now = new Date(), Y = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear(), year = String(Y);
  var form = $('form'), panel = $('panel'), out = $('out'), say = $('say');
  var hello = T.hello, touch = matchMedia('(hover: none)').matches, canShare = !!navigator.share && touch;

  function hash() {
    var h = new URLSearchParams(location.hash.replace(/^#/, ''));
    return { to: F.clean(h.get('to'), 24), from: F.clean(h.get('from'), 24), m: F.clean(h.get('m'), 60) };
  }
  function values() {
    var f = form.elements;
    return { to: F.clean(f.to.value, 24), from: F.clean(f.from.value, 24), m: F.clean(f.m.value, 60) };
  }
  function show(v, end) {
    var list = [], last = function () { if (end) { var f = end; end = null; f(); } };
    if (v.to) list.push({ words: v.to, c: C.GOLD, hold: 1.8 });
    list.push({ words: v.m || hello, c: [C.WHITE, C.GOLD], hold: 2.6 });
    if (!v.m || v.m === hello) list.push({ words: year, c: C.RED, hold: 1.7 });
    list.push({ call: last });
    if (v.from) { list.push({ words: v.from, c: C.PINK, hold: 2 }); }
    list.push({ salvo: 7, wait: 2.6 });
    F.play(list.filter(function (s) { return s.words !== ''; }), last);
    say.textContent = [v.to, v.m || hello, v.from].filter(Boolean).join(', ');
  }

  // ---------- the link ----------
  function link(v) {
    var h = new URLSearchParams();
    if (v.to) h.set('to', v.to); if (v.from) h.set('from', v.from); if (v.m && v.m !== hello) h.set('m', v.m);
    var q = h.toString().replace(/\+/g, '%20');
    return (T.base || location.origin + T.home + 'open/') + (q ? '#' + q : '');
  }
  // Puts a name in a sentence; in Japanese a name that already has an honorific does not get a second one.
  function name(line, key, n) {
    if (T.lang === 'ja' && /(さん|さま|様|ちゃん|くん|君)$/.test(n)) line = line.replace(key + 'さん', key);
    return line.replace(key, function () { return n; });
  }
  function words(v) { return (v.from ? name(T.shareFrom, '{from}', v.from) : T.shareSomeone) + ' 🎆'; }
  function chat(v) {
    var u = encodeURIComponent(link(v)), t = encodeURIComponent(words(v));
    if (T.chat === 'line') return 'https://line.me/R/share?text=' + t + '%20' + u;
    if (T.chat === 'telegram') return 'https://t.me/share/url?url=' + u + '&text=' + t;
    return 'https://wa.me/?text=' + t + '%20' + u;
  }
  function tell(t) { out.textContent = t; }
  function copy(v) {
    var u = link(v);
    (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { tell(T.copied); }, function () { tell(u); });
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault(); var v = values();
    if (canShare) navigator.share({ text: words(v), url: link(v) }).then(function () { tell(T.sent); }, function (err) { if (!err || err.name !== 'AbortError') copy(v); });
    else copy(v);
  });
  var chatBtn = $('chat');
  if (chatBtn) chatBtn.addEventListener('click', function () { chatBtn.href = chat(values()); });
  $('peek').addEventListener('click', function () { this.href = link(values()); });
  if (canShare) $('send').textContent = T.send;
  var typing;
  form.addEventListener('input', function (e) {
    tell(''); clearTimeout(typing);
    typing = setTimeout(function () {
      var v = values(), name = e.target.name; F.clear();
      var order = name === 'from' ? [v.from] : name === 'm' ? [v.m || hello] : [v.to];
      if (!order[0]) return show(v);
      F.play([{ words: order[0], c: name === 'from' ? C.PINK : name === 'm' ? [C.WHITE, C.GOLD] : C.GOLD, hold: 2.6 }], function () { show(v); });
    }, 650);
  });

  // ---------- sound ----------
  var snd = $('sound');
  function setSound(v) { F.sound.set(v); snd.setAttribute('aria-pressed', String(v)); snd.querySelector('span').textContent = v ? T.soundOff : T.soundOn; }
  snd.addEventListener('click', function () { setSound(!F.sound.on); });

  // ---------- countdown ----------
  var midnight = new Date(Y, 0, 1, 0, 0, 0).getTime(), clock = $('clock'), big = $('big'), lastSec = null, lock = null, done = false;
  if (Date.now() - new Date(now.getFullYear(), 0, 1).getTime() < 864e5 * 40 && now.getMonth() < 2) { midnight = 0; }
  function two(n) { return n < 10 ? '0' + n : '' + n; }
  function tick() {
    if (!midnight) { clock.hidden = true; return; }
    var left = Math.ceil((midnight - Date.now()) / 1000);
    if (left === lastSec) return; lastSec = left;
    if (left <= 0) { if (!done) { done = true; if (left > -20) midnightNow(); } clock.hidden = true; return; }
    var d = Math.floor(left / 86400), h = Math.floor(left % 86400 / 3600), m = Math.floor(left % 3600 / 60), s = left % 60, t = two(h) + ':' + two(m) + ':' + two(s);
    clock.textContent = (d ? T.countDays.replace('{d}', d).replace('{t}', t) : T.count.replace('{t}', t));
    big.innerHTML = ''; var b = doc.createElement('b'); b.textContent = d ? d + 'd ' + t : t; var i = doc.createElement('i'); i.textContent = T.until.replace('{y}', year); big.appendChild(b); big.appendChild(i);
    if (left <= 10) {
      if (!root.classList.contains('last')) { root.classList.add('last', 'tv'); F.play([]); F.lively(0); F.clear(); }
      F.clear(); F.write(String(left), left <= 3 ? C.RED : left % 2 ? C.GOLD : C.WHITE, 0.42, 0, true);
    }
  }
  function midnightNow() {
    root.classList.remove('last'); big.innerHTML = ''; F.clear(); F.lively(3.2); F.salvo(9);
    var v = T.open ? hash() : values(), list = [{ salvo: 9, wait: 0.7 }, { words: year, c: [C.GOLD], hold: 4.2 }, { salvo: 9, wait: 1.6 }, { words: v.m || hello, c: [C.WHITE, C.GOLD], hold: 4 }, { salvo: 9, wait: 1.4 }];
    if (v.to) list.push({ words: v.to, c: C.PINK, hold: 3 }); list.push({ salvo: 9, wait: 2 }); F.play(list);
    setTimeout(function () { F.lively(1.3); }, 90000);
  }
  function tv(v) {
    root.classList.toggle('tv', v);
    if (v) {
      scrollTo(0, 0); var el = root, fs = el.requestFullscreen || el.webkitRequestFullscreen; if (fs) try { var pr = fs.call(el); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
      if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { lock = l; }, function () {});
      F.play([]); F.lively(0.5); setTimeout(F.resize, 300);
    } else {
      root.classList.remove('last'); if (doc.fullscreenElement) doc.exitFullscreen(); if (lock) { lock.release(); lock = null; } F.lively(1); setTimeout(function () { F.resize(); show(values()); }, 300);
    }
  }
  var tvBtn = $('tv'); if (tvBtn) tvBtn.addEventListener('click', function () { tv(true); });
  $('leave').addEventListener('click', function () { tv(false); });
  doc.addEventListener('fullscreenchange', function () { if (!doc.fullscreenElement && root.classList.contains('tv') && !root.classList.contains('last')) tv(false); });
  function rehearse() { scrollTo(0, 0); done = false; lastSec = null; midnight = Date.now() + 12000; clock.hidden = false; tv(true); setTimeout(function () { midnight = new Date(Y, 0, 1).getTime(); done = false; lastSec = null; clock.hidden = false; }, 60000); }
  doc.querySelectorAll('[data-rehearse]').forEach(function (b) { b.addEventListener('click', function () { setSound(true); rehearse(); }); });
  doc.querySelectorAll('[data-tv]').forEach(function (b) { b.addEventListener('click', function () { tv(true); }); });
  setInterval(tick, 200); tick();

  // ---------- opening a wish ----------
  function fill(to, from) { var f = form.elements; f.to.value = to; f.from.value = from; f.m.value = ''; }
  if (T.open) {
    var got = hash(), env = $('envelope'), lit = false;
    $('who').textContent = got.from ? name(T.openFrom, '{from}', got.from) : T.openSomeone;
    $('whom').textContent = got.to ? name(T.openFor, '{to}', got.to) : '';
    F.lively(0.35);
    var light = function (withSound) {
      if (lit) return; lit = true; if (withSound) setSound(true); env.classList.add('gone'); F.lively(1); F.loop(true);
      show(got, function () { root.classList.add('answer'); });
    };
    $('light').addEventListener('click', function () { light(true); });
    setTimeout(function () { light(false); }, 9000);
    var back = $('back'), other = $('other');
    if (got.from) back.textContent = name(T.back, '{from}', got.from); else back.hidden = true;
    var openForm = function (to) { fill(to, got.to); root.classList.add('answer', 'writing'); F.clear(); F.resize(); show(values()); setTimeout(function () { (to ? form.elements.m : form.elements.to).focus({ preventScroll: true }); }, 60); };
    back.addEventListener('click', function () { openForm(got.from); });
    other.addEventListener('click', function () { openForm(''); });
    $('again').addEventListener('click', function () { root.classList.remove('writing'); F.clear(); F.resize(); show(got); });
  } else {
    var pre = hash(); if (pre.to || pre.from || pre.m) { form.elements.to.value = pre.to; form.elements.from.value = pre.from; form.elements.m.value = pre.m; }
    F.loop(true);
    var first = function () { show(values()); };
    if (doc.fonts && doc.fonts.load) Promise.race([doc.fonts.load('600 80px Geist', hello), new Promise(function (ok) { setTimeout(ok, 1200); })]).then(first, first); else first();
  }
  // Someone whose browser speaks another language gets a way there, next to the clock.
  if (!T.open) {
    var mine = (navigator.languages || [navigator.language || '']).map(function (l) { return l.slice(0, 2); })[0];
    var way = mine && mine !== T.lang && doc.querySelector('.langs a[hreflang="' + mine + '"]');
    if (way) { var chip = doc.createElement('a'); chip.className = 'chip lang'; chip.href = way.getAttribute('href') + location.hash; chip.lang = mine; chip.textContent = way.textContent; snd.parentNode.insertBefore(chip, snd); }
  }
  addEventListener('hashchange', function () { location.reload(); });
})();
