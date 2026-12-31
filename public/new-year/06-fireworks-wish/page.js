// Puts the page together in the right language. With a name after the # it is a wish that somebody opens.
(function () {
  var all = window.WISHES, asked = new URLSearchParams(location.search).get('lang'), root = document.documentElement;
  var lang = [asked].concat(navigator.languages || [navigator.language]).map(function (l) { return (l || '').slice(0, 2); }).filter(function (l) { return all[l]; })[0] || 'en';
  var T = all[lang], h = new URLSearchParams(location.hash.slice(1));
  T.lang = lang; T.open = h.has('to') || h.has('from') || h.has('m');
  T.base = location.href.split(/[?#]/)[0] + (lang === 'en' ? '' : '?lang=' + lang);
  root.lang = lang; if (T.open) root.classList.add('is-open');
  document.title = T.open ? '🎆 ' + T.ogo : T.og;
  function e(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  document.getElementById('stage').innerHTML =
    '<canvas id="scene" aria-hidden="true"></canvas><canvas id="fx" aria-hidden="true"></canvas>' +
    '<div class="big" id="big" aria-hidden="true"></div><p class="sr" id="say" aria-live="polite"></p>' +
    '<div class="top"><span class="gap"></span><span id="clock"></span>' +
      '<button class="chip" id="sound" type="button" aria-pressed="false"><span>' + e(T.soundOn) + '</span></button>' +
      (T.open ? '' : '<button class="chip" id="tv" type="button">' + e(T.tv) + '</button>') +
      '<button class="chip" id="leave" type="button">' + e(T.leave) + '</button></div>' +
    (T.open ? '<div class="envelope" id="envelope"><p id="who">' + e(T.openSomeone) + '</p><p class="whom" id="whom"></p><button class="btnx" id="light" type="button">' + e(T.light) + '</button></div>' +
      '<div class="answers"><button class="btnx" id="back" type="button"></button><button class="btnx soft" id="other" type="button">' + e(T.other) + '</button><button class="btnx soft" id="again" type="button">' + e(T.again) + '</button></div>' : '') +
    '<div class="panel" id="panel"><h1 class="ttl">' + e(T.h1) + '</h1><p class="lead">' + e(T.lead) + '</p><form id="form" autocomplete="off"><div class="row">' +
      '<label>' + e(T.l_to) + '<input name="to" maxlength="24" placeholder="' + e(T.ph_to) + '"></label>' +
      '<label class="wide">' + e(T.l_m) + '<input name="m" maxlength="60" placeholder="' + e(T.hello) + '"></label>' +
      '<label>' + e(T.l_from) + '<input name="from" maxlength="24" placeholder="' + e(T.ph_from) + '"></label>' +
      '<div class="go"><button class="btnx" type="submit" id="send">' + e(T.copy) + '</button>' + (T.chat ? '<a class="btnx soft" id="chat" href="#" target="_blank" rel="noopener">' + e(T.chatname) + '</a>' : '') + '</div></div>' +
      '<p class="under"><span id="out" aria-live="polite"></span><a id="peek" href="#" target="_blank" rel="noopener">' + e(T.peek) + '</a></p></form></div>';
  window.WISH = T;
})();
