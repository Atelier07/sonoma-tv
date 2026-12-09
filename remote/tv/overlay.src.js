(function () {
  try {
    if (window.__sonomaOv) { return; }
    window.__sonomaOv = 1;
    var FONT_VI = '__FONT_VI__', FONT_LA = '__FONT_LA__';
    var css =
      '@font-face{font-family:"SRBe";font-weight:500;src:url(data:font/woff2;base64,' + FONT_VI + ') format("woff2");unicode-range:__RANGE_VI__}' +
      '@font-face{font-family:"SRBe";font-weight:500;src:url(data:font/woff2;base64,' + FONT_LA + ') format("woff2");unicode-range:__RANGE_LA__}' +
      '#srov{position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;pointer-events:none;opacity:0;visibility:hidden;' +
        'transition:opacity .35s ease,visibility 0s linear .35s;' +
        'background:linear-gradient(0deg,rgba(0,0,0,.7) 0,rgba(0,0,0,.35) 26%,rgba(0,0,0,0) 48%)}' +
      '#srov.on{opacity:1;visibility:visible;transition:opacity .25s ease}' +
      '#srov .b{position:absolute;left:12%;right:12%;bottom:8%;text-align:center;color:#fff;font-family:"SRBe","LG Smart UI",sans-serif;font-weight:500}' +
      '#srov .t{font-size:3.4vw;line-height:1.22;letter-spacing:-.01em;text-shadow:0 .1vw .8vw rgba(0,0,0,.35)}' +
      '#srov .t.m{font-size:2.8vw}#srov .t.s{font-size:2.3vw}' +
      '#srov .g{margin:1.6vw auto 0;width:40%;height:.18vw;border-radius:1vw;' +
        'background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.9),rgba(255,255,255,0));background-size:200% 100%;' +
        '-webkit-animation:srsl 1.6s linear infinite;animation:srsl 1.6s linear infinite}' +
      '#srov.res .g{-webkit-animation:none;animation:none;background:rgba(255,255,255,.35)}' +
      '#srov .a{font-size:1.45vw;color:rgba(255,255,255,.72);margin-top:1vw;min-height:1.8vw;opacity:0;transition:opacity .3s}' +
      '#srov.res .a{opacity:1}' +
      '@-webkit-keyframes srsl{from{background-position:100% 0}to{background-position:-100% 0}}' +
      '@keyframes srsl{from{background-position:100% 0}to{background-position:-100% 0}}';
    var st = document.createElement('style');
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
    var root = document.createElement('div');
    root.id = 'srov';
    root.innerHTML = '<div class="b"><div class="t"></div><div class="g"></div><div class="a"></div></div>';
    function attach() { (document.body || document.documentElement).appendChild(root); }
    if (document.body) { attach(); } else { document.addEventListener('DOMContentLoaded', attach); }
    var elT = root.querySelector('.t'), elA = root.querySelector('.a');

    function render(o) {
      if (!o || o.s === 'idle') { root.className = ''; return; }
      var t = o.s === 'listen' ? (o.t || 'Đang nghe…') : (o.t || '');
      elT.textContent = t;
      elT.className = 't' + (t.length > 48 ? ' s' : (t.length > 30 ? ' m' : ''));
      elA.textContent = o.s === 'result' ? (o.a || '') : '';
      root.className = 'on' + (o.s === 'result' ? ' res' : '');
    }

    var ver = -1, cur = null;
    function poll() {
      var x = new XMLHttpRequest(), done = false;
      cur = x;
      function next(ms) { if (done) { return; } done = true; setTimeout(poll, ms); }
      x.open('GET', 'http://127.0.0.1:8897/ov?v=' + ver + '&vis=' + (document.hidden ? 0 : 1) + '&c=' + encodeURIComponent(location.host || 'app') + '&_=' + Date.now(), true);
      x.timeout = 30000;
      x.onload = function () {
        if (x.status === 200) { try { var o = JSON.parse(x.responseText); ver = o.v; render(o); } catch (e) {} }
        next(x.status === 200 || x.status === 204 ? 30 : 3000);
      };
      x.onerror = function () { next(3000); };
      x.ontimeout = function () { next(30); };
      x.onabort = function () { next(30); };
      try { x.send(); } catch (e) { next(3000); }
    }
    document.addEventListener('visibilitychange', function () { if (document.hidden) { root.className = ''; } try { if (cur) { cur.abort(); } } catch (e) {} });
    poll();
  } catch (e) {}
})();
