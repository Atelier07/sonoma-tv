var fs = require('fs');
var net = require('net');
var https = require('https');
var http = require('http');
var cp = require('child_process');
var path = require('path');

var DIR = __dirname;
var PORT = 443, HTTP_PORT = 80;
var SOCK = '/tmp/netinput.pointer.sock';
var LUNA = '/usr/bin/luna-send';
var LOG = '/tmp/remote-server.log';
var YOUTUBE = 'youtube.leanback.v4';

function log(m) { try { fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + m + '\n'); } catch (e) {} }
process.on('uncaughtException', function (e) { log('uncaught: ' + (e && e.stack || e)); });

function luna(url, payload, appId, cb) {
  var args = ['-i'];
  if (appId) { args.push('-a', appId); }
  args.push('-f', url, JSON.stringify(payload || {}));
  var p, out = '', done = false;
  function finish(e, j) { if (done) return; done = true; try { p.kill(); } catch (x) {} if (cb) cb(e, j, out); }
  try { p = cp.spawn(LUNA, args); } catch (e) { log('luna spawn fail ' + e.message); if (cb) cb(e); return; }
  p.stdout.on('data', function (d) { out += d; var j = null; try { j = JSON.parse(out); } catch (e) {} if (j) finish(null, j); });
  p.on('error', function (e) { finish(e, null); });
  p.on('exit', function () { finish(null, null); });
  setTimeout(function () { finish(null, null); }, 5000);
}

var sock = null, sockReady = false, queue = [];
function pkt(s) { var b = new Buffer(s, 'utf8'); var h = new Buffer(4); h.writeUInt32BE(b.length, 0); return Buffer.concat([h, b]); }
function openSock() {
  if (sock) return;
  sock = net.connect(SOCK);
  sock.on('connect', function () { sockReady = true; while (queue.length) sock.write(queue.shift()); });
  sock.on('error', function (e) {
    log('netinput error: ' + e.message);
    if (e.code === 'ENOENT' || e.code === 'ECONNREFUSED') { luna('luna://com.webos.service.networkinput/getPointerInputSocket', {}, null); }
  });
  sock.on('close', function () { sock = null; sockReady = false; if (queue.length) setTimeout(openSock, 300); });
}
function send(msg) { var b = pkt(msg); if (sockReady) { sock.write(b); } else { queue.push(b); if (queue.length > 50) queue.shift(); openSock(); } }
function button(name) { send('type:button\nname:' + name + '\n\n'); }
function buttons(name, n) { var i = 0; (function step() { if (i++ >= n) return; button(name); setTimeout(step, 120); })(); }
function move(dx, dy) { send('type:move\ndx:' + dx + '\ndy:' + dy + '\ndown:0\n\n'); }
function scroll(dx, dy) { send('type:scroll\ndx:' + dx + '\ndy:' + dy + '\n\n'); }
function click() { send('type:click\n\n'); }

var apps = [];
function loadApps() {
  luna('luna://com.webos.applicationManager/listLaunchPoints', {}, 'com.webos.surfacemanager', function (e, j) {
    if (j && j.launchPoints) {
      apps = j.launchPoints.map(function (a) { return { id: a.id, title: a.title, icon: a.icon }; });
      log('apps: ' + apps.length);
    } else { log('listLaunchPoints fail'); setTimeout(loadApps, 15000); }
  });
}
function launch(id, params) {
  var p = { id: id }; if (params) p.params = params;
  luna('luna://com.webos.applicationManager/launch', p, 'com.webos.surfacemanager', function (e, j, raw) { log('launch ' + id + ' -> ' + String(raw).replace(/\s+/g, ' ').slice(0, 120)); });
}
var ytWaiters = [];
function youtubeSearch(q) {
  var w = null;
  ytWaiters = ytWaiters.filter(function (x) { return !x.res.finished; });
  for (var i = 0; i < ytWaiters.length; i++) { if (ytWaiters[i].vis) { w = ytWaiters[i]; break; } }
  if (w) {
    ytWaiters.splice(ytWaiters.indexOf(w), 1);
    w.res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    w.res.end(JSON.stringify({ q: q }));
    log('yt in-app search: ' + q);
    return;
  }
  launch(YOUTUBE, { target: { intent: 'searchContent', intentParam: q } });
}
var resultAt = 0;
var ov = { v: 0, s: 'idle', t: '', a: '' }, ovWaiters = [], ovTimer = null;
function ovSend(w) {
  if (w.res.finished) return;
  w.res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
  w.res.end(JSON.stringify(ov));
}
function setOv(st, t, a, lifeMs) {
  ov = { v: ov.v + 1, s: st, t: t || '', a: a || '' };
  var ws = ovWaiters; ovWaiters = [];
  ws.forEach(ovSend);
  clearTimeout(ovTimer);
  if (st !== 'idle') ovTimer = setTimeout(function () { setOv('idle'); }, lifeMs || 5000);
}
var ovClients = {};
function ovVisible() { var now = Date.now(); for (var c in ovClients) { if (ovClients[c].vis && now - ovClients[c].at < 30000) return true; } return false; }
var OVERLAY_JS = path.join(DIR, 'tv/overlay.js');
http.createServer(function (req, res) {
  var u = req.url || '';
  if (u.indexOf('/overlay.js') === 0) {
    return fs.readFile(OVERLAY_JS, function (e, d) { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Access-Control-Allow-Origin': '*' }); res.end(d); });
  }
  if (u.indexOf('/ov') === 0) {
    var mv = u.match(/[?&]v=(-?\d+)/), w0 = { res: res, vis: /[?&]vis=1/.test(u) }, mc = u.match(/[?&]c=([\w.-]+)/);
    ovClients[mc ? mc[1] : 'x'] = { vis: w0.vis, at: Date.now() };
    if (!mv || parseInt(mv[1], 10) !== ov.v) return ovSend(w0);
    ovWaiters.push(w0);
    var t0 = setTimeout(function () { if (!res.finished) { res.writeHead(204, { 'Access-Control-Allow-Origin': '*' }); res.end(); } }, 25000);
    res.on('finish', function () { clearTimeout(t0); });
    req.on('close', function () { clearTimeout(t0); var i = ovWaiters.indexOf(w0); if (i >= 0) ovWaiters.splice(i, 1); });
    return;
  }
  if (u.indexOf('/ytq') !== 0) { res.writeHead(404); return res.end(); }
  var w = { res: res, vis: /[?&]vis=1/.test(u) };
  ytWaiters.push(w);
  var t = setTimeout(function () { if (!res.finished) { res.writeHead(204, { 'Access-Control-Allow-Origin': '*' }); res.end(); } }, 25000);
  res.on('finish', function () { clearTimeout(t); });
  req.on('close', function () { clearTimeout(t); var i = ytWaiters.indexOf(w); if (i >= 0) ytWaiters.splice(i, 1); });
}).listen(8897, '127.0.0.1');
function insertText(t) { luna('luna://com.webos.service.ime/insertText', { text: t, replace: 0 }, null); }
function sendEnter() { luna('luna://com.webos.service.ime/sendEnterKey', {}, null); }
function delChars(n) { luna('luna://com.webos.service.ime/deleteCharacters', { count: n }, null); }
function toast(m) { luna('luna://com.webos.notification/createToast', { sourceId: 'com.apple.aerial.tvos', message: m, noaction: true }, 'com.apple.aerial.tvos'); }

var MAP = {};
(function () {
  var groups = {
    a: 'àáạảãâầấậẩẫăằắặẳẵ', e: 'èéẹẻẽêềếệểễ', i: 'ìíịỉĩ', o: 'òóọỏõôồốộổỗơờớợởỡ',
    u: 'ùúụủũưừứựửữ', y: 'ỳýỵỷỹ', d: 'đ'
  };
  for (var k in groups) { for (var i = 0; i < groups[k].length; i++) { MAP[groups[k][i]] = k; } }
})();
function fold(s) { s = s.toLowerCase(); var o = ''; for (var i = 0; i < s.length; i++) { o += MAP[s[i]] || s[i]; } return o; }

var ALIAS = [
  [/youtube|du tup|diu tup/, YOUTUBE],
  [/spotify|spot/, 'spotify-beehive'],
  [/apple music|nhac apple/, 'com.apple.applemusic'],
  [/trinh duyet|web browser|browser/, 'com.webos.app.browser'],
  [/web video|caster/, 'com.instantbits.cast.webvideo'],
  [/sonoma|aerial|man hinh chinh/, 'com.apple.aerial.tvos'],
  [/anh va video|^anh$|^hinh anh$|video cua toi/, 'com.webos.app.photovideo']
];
function findApp(f) {
  for (var i = 0; i < ALIAS.length; i++) { if (ALIAS[i][0].test(f)) return ALIAS[i][1]; }
  for (var j = 0; j < apps.length; j++) { var t = fold(apps[j].title || ''); if (t && f.indexOf(t) !== -1) return apps[j].id; }
  return null;
}
function num(f, def) { var m = f.match(/(\d+)/); var n = m ? parseInt(m[1], 10) : def; return Math.max(1, Math.min(n, 30)); }

function friendly(did) {
  var m;
  if ((m = did.match(/^YouTube: /))) return 'Đang tìm trên YouTube';
  if ((m = did.match(/^Mở (.+)$/))) { for (var i = 0; i < apps.length; i++) { if (apps[i].id === m[1]) return 'Đang mở ' + apps[i].title; } return 'Đang mở ứng dụng'; }
  if (/^Gõ: /.test(did)) return 'Đã gõ chữ';
  return did;
}
function runVoice(text) {
  var t = String(text || '').replace(/^\s+|\s+$/g, '').replace(/[.?!,]+$/, '');
  var f = fold(t), m;
  if (!t) return 'trống';
  if (/^(tat tieng|im lang|im di|bat tieng|mo tieng)/.test(f)) { button('MUTE'); return 'Tắt/bật tiếng'; }
  if (/^(tam dung|dung lai|dung|pause|ngung)/.test(f)) { button('PAUSE'); return 'Tạm dừng'; }
  if (/^(phat|tiep tuc|chay tiep|play|xem tiep)$/.test(f)) { button('PLAY'); return 'Phát'; }
  if (/^(quay lai|tro lai|tro ve|back)$/.test(f)) { button('BACK'); return 'Quay lại'; }
  if (/^(trang chu|ve nha|home|man hinh chinh)$/.test(f)) { button('HOME'); return 'Home'; }
  if ((m = f.match(/^(go|viet|nhap) (chu )?/))) { var s = t.slice(m[0].length); insertText(s); return 'Gõ: ' + s; }
  if ((m = f.match(/^(tim kiem|tim|kiem|search|mo youtube|youtube|bat youtube) /))) {
    var q = t.slice(m[0].length).replace(/\s*(tren|o|trong) (youtube|du tup)\s*$/i, '');
    var qf = fold(q).replace(/\s*(tren|o|trong) (youtube|du tup)\s*$/, '');
    q = q.slice(0, qf.length);
    if (q) { youtubeSearch(q); return 'YouTube: ' + q; }
  }
  var short = f.split(' ').length <= 5 || /am luong/.test(f);
  if (short && /^(tang|to len|to hon|lon len|lon hon|to them|cho to)/.test(f)) { var n = num(f, 3); buttons('VOLUMEUP', n); return 'Tăng âm lượng ' + n; }
  if (short && /^(giam|nho lai|nho xuong|nho di|nho hon|bot|cho nho)/.test(f)) { var n2 = num(f, 3); buttons('VOLUMEDOWN', n2); return 'Giảm âm lượng ' + n2; }
  if ((m = f.match(/^(mo|bat|vao|chay|xem) (ung dung |app )?/))) {
    var rest = f.slice(m[0].length), id = findApp(rest);
    if (id) { launch(id); return 'Mở ' + id; }
  }
  var only = findApp(f);
  if (only && f.split(' ').length <= 3) { launch(only); return 'Mở ' + only; }
  youtubeSearch(t);
  return 'YouTube: ' + t;
}

function body(req, cb) { var d = ''; req.on('data', function (c) { d += c; if (d.length > 65536) req.destroy(); }); req.on('end', function () { var j = {}; try { j = JSON.parse(d || '{}'); } catch (e) {} cb(j); }); }
function json(res, o) { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); }
var TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.crt': 'application/x-x509-ca-cert', '.apk': 'application/vnd.android.package-archive' };

function route(req, res) {
  var u = (req.url || '/').split('?')[0];
  if (req.method === 'POST') {
    return body(req, function (j) {
      if (u === '/key') { button(String(j.name || '').toUpperCase().replace(/[^A-Z0-9_]/g, '')); return json(res, { ok: 1 }); }
      if (u === '/keys') { buttons(String(j.name || '').toUpperCase().replace(/[^A-Z0-9_]/g, ''), Math.min(j.n | 0 || 1, 30)); return json(res, { ok: 1 }); }
      if (u === '/move') { move(j.dx | 0, j.dy | 0); return json(res, { ok: 1 }); }
      if (u === '/scroll') { scroll(j.dx | 0, j.dy | 0); return json(res, { ok: 1 }); }
      if (u === '/click') { click(); return json(res, { ok: 1 }); }
      if (u === '/text') { insertText(String(j.text || '')); return json(res, { ok: 1 }); }
      if (u === '/enter') { sendEnter(); return json(res, { ok: 1 }); }
      if (u === '/del') { delChars(Math.max(1, j.n | 0)); return json(res, { ok: 1 }); }
      if (u === '/power') { log('power off (from phone)'); luna('luna://com.webos.service.networkinput/controls/power', {}, 'com.webos.surfacemanager', function (e, jj, raw) { log('power -> ' + String(raw).replace(/\s+/g, ' ').slice(0, 120)); }); return json(res, { ok: 1 }); }
      if (u === '/launch') { launch(String(j.id || '')); return json(res, { ok: 1 }); }
      if (u === '/hear') { if (ov.s === 'result' && Date.now() - resultAt < 1500) return json(res, { ok: 1 }); if (j.end) { if (ov.s === 'listen') setOv('idle'); } else setOv('listen', String(j.t || '').slice(0, 200), '', 6000); return json(res, { ok: 1 }); }
      if (u === '/voice') {
        var r = runVoice(j.text), fr = friendly(r);
        log('voice "' + j.text + '" -> ' + r);
        var vis = ovVisible();
        setOv('result', String(j.text || ''), fr, 3500); resultAt = Date.now();
        if (!vis) toast('“' + j.text + '” · ' + fr);
        return json(res, { ok: 1, did: fr });
      }
      if (u === '/log') { log('client: ' + String(j.m || '').slice(0, 400)); return json(res, { ok: 1 }); }
      res.writeHead(404); res.end();
    });
  }
  if (u === '/apps') return json(res, { apps: apps });
  if (u === '/') u = '/index.html';
  var f = path.join(DIR, 'www', path.normalize(u).replace(/^(\.\.[\/\\])+/, ''));
  fs.readFile(f, function (e, data) {
    if (e) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

var DOMAIN = 'your-name.duckdns.org';
var LE = '/var/lib/webosbrew/acme/' + DOMAIN + '/';
var realCert = fs.existsSync(LE + 'fullchain.cer') && fs.existsSync(LE + DOMAIN + '.key');
var tls = { key: fs.readFileSync(realCert ? LE + DOMAIN + '.key' : path.join(DIR, 'certs/server.key')),
  cert: fs.readFileSync(realCert ? LE + 'fullchain.cer' : path.join(DIR, 'certs/server.crt')),
  ciphers: 'ECDHE-RSA-AES128-GCM-SHA256:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-RSA-AES128-SHA256:AES128-GCM-SHA256', honorCipherOrder: true };
log('cert: ' + (realCert ? DOMAIN : 'self-signed'));
var certMtime = realCert ? fs.statSync(LE + 'fullchain.cer').mtime.getTime() : 0;
setInterval(function () {
  try { if (fs.existsSync(LE + 'fullchain.cer') && fs.statSync(LE + 'fullchain.cer').mtime.getTime() !== certMtime) { log('cert changed -> restart'); process.exit(0); } } catch (e) {}
}, 3600000);
https.createServer(tls, function (req, res) { try { route(req, res); } catch (e) { log('route err ' + e.message); try { res.writeHead(500); res.end(); } catch (x) {} } })
  .listen(PORT, '0.0.0.0', function () { log('remote https on :' + PORT); });
http.createServer(function (req, res) {
  if ((req.url || '').indexOf('/ca.crt') === 0) { res.writeHead(200, { 'Content-Type': TYPES['.crt'] }); return res.end(fs.readFileSync(path.join(DIR, 'certs/ca.crt'))); }
  var isApp = /SonomaRemoteApp/.test(req.headers['user-agent'] || '') || /[?&]app=1/.test(req.url || '');
  if (realCert && !isApp && req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) { res.writeHead(302, { Location: 'https://' + DOMAIN + '/' }); return res.end(); }
  try { route(req, res); } catch (e) { log('route err ' + e.message); try { res.writeHead(500); res.end(); } catch (x) {} }
}).listen(HTTP_PORT, '0.0.0.0');

openSock();
loadApps();
try { fs.writeFileSync('/tmp/remote-server.pid', String(process.pid)); } catch (e) {}
