(function () {
  try {
    if (window.__sonomaRemote) { return; }
    window.__sonomaRemote = 1;
    var cur = null;
    function poll() {
      var x = new XMLHttpRequest(), done = false;
      cur = x;
      function next(ms) { if (done) { return; } done = true; setTimeout(poll, ms); }
      x.open('GET', 'http://127.0.0.1:8897/ytq?vis=' + (document.hidden ? 0 : 1) + '&_=' + Date.now(), true);
      x.timeout = 30000;
      x.onload = function () {
        if (x.status === 200) {
          try {
            var q = JSON.parse(x.responseText).q;
            if (q) { location.hash = '#/search?q=' + encodeURIComponent(q); }
          } catch (e) {}
        }
        next(x.status === 200 || x.status === 204 ? 50 : 3000);
      };
      x.onerror = function () { next(3000); };
      x.ontimeout = function () { next(50); };
      x.onabort = function () { next(50); };
      try { x.send(); } catch (e) { next(3000); }
    }
    document.addEventListener('visibilitychange', function () { try { if (cur) { cur.abort(); } } catch (e) {} });
    poll();
  } catch (e) {}
})();
(function () {
  function L(n) {
    var x = new XMLHttpRequest();
    x.open('GET', 'http://127.0.0.1:8897/overlay.js?_=' + Date.now(), true);
    x.onload = function () { if (x.status === 200) { try { (new Function(x.responseText))(); } catch (e) {} } else if (n < 30) { setTimeout(function () { L(n + 1); }, 5000); } };
    x.onerror = function () { if (n < 30) { setTimeout(function () { L(n + 1); }, 5000); } };
    try { x.send(); } catch (e) {}
  }
  L(0);
})();
