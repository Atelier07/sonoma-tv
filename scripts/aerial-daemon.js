var fs = require('fs');
var cp = require('child_process');
var http = require('http');

var APP = 'com.apple.aerial.tvos';
var STOCK_HOME = 'com.webos.app.home';
var HOME_CODE = 773;
var EV_KEY = 1, EV_SIZE = 16, O_NONBLOCK = 2048;
var LUNA = '/usr/bin/luna-send';
var LOG = '/tmp/aerial-homewatch.log';
var CMD = '/tmp/aerial-homewatch-cmd';
var LONG_MS = 3000;

function log(m) { try { fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + m + '\n'); } catch (e) {} }

var shHelper = null;
function shStart() {
  try {
    shHelper = cp.spawn('/bin/sh', [], { stdio: ['pipe', 'ignore', 'ignore'] });
    shHelper.stdin.on('error', function () {});
    shHelper.on('exit', function () { shHelper = null; });
  } catch (e) { shHelper = null; }
}
function shRun(cmd) {
  try {
    if (!shHelper) { shStart(); }
    if (shHelper) { shHelper.stdin.write('(' + cmd + ') &\n'); }
  } catch (e) { log('shRun error: ' + e.message); }
}
shStart();

function shq(x) { return "'" + String(x).replace(/'/g, "'\\''") + "'"; }

function luna(id, reason) {
  log('launch ' + id + ' (' + reason + ')');
  shRun(LUNA + " -a webosbrew -f -n 1 luna://com.webos.applicationManager/launch " + shq('{"id":"' + id + '"}') + " >/dev/null 2>&1");
}

function lunaClose(id, reason) {
  log('close ' + id + ' (' + reason + ')');
  var arg = shq('{"id":"' + id + '"}');
  shRun("for m in luna://com.webos.service.applicationmanager/closeByAppId luna://com.webos.applicationManager/closeByAppId; do " +
        "r=$(" + LUNA + " -a webosbrew -f -n 1 $m " + arg + " 2>&1); " +
        "case \"$r\" in *'\"returnValue\": true'*|*'\"returnValue\":true'*|*'not running'*) break;; esac; done");
}

function fg(cb) {
  shRun(LUNA + " -a webosbrew -n 1 luna://com.webos.applicationManager/getForegroundAppInfo '{}' >/tmp/aerial-fg.out 2>&1");
  setTimeout(function () {
    var so = '', id = '';
    try { so = fs.readFileSync('/tmp/aerial-fg.out', 'utf8'); } catch (e) {}
    try {
      var o = JSON.parse(so);
      id = o.appId || (o.foregroundAppInfo && o.foregroundAppInfo.appId) || '';
    } catch (e) {}
    cb(id, String(so).replace(/\s+$/, ''));
  }, 700);
}

var bringBusy = false;
function stopBring() { bringBusy = false; }
function bringBack() {
  if (bringBusy) return;
  bringBusy = true;
  luna(APP, 'bring');
  setTimeout(function () { bringBusy = false; }, 2000);
}

var BOOT_UNTIL = Date.now() + 150000;
function bootBring() {
  var iv = null;
  function tick() {
    if (Date.now() > BOOT_UNTIL) { log('boot bring: deadline'); if (iv) clearInterval(iv); return; }
    fg(function (id) {
      if (id === APP) {
        log('boot bring: launcher is foreground');
        if (iv) clearInterval(iv);
        return;
      }
      log('boot bring: fg=' + (id || '?') + ' -> launch ' + APP);
      luna(APP, 'boot');
    });
  }
  tick();
  iv = setInterval(tick, 1000);
}

try { fs.writeFileSync('/tmp/aerial-homewatch.pid', String(process.pid)); } catch (e) {}
log('aerial-daemon start pid=' + process.pid);
setInterval(function () {
  try { fs.writeFileSync('/tmp/aerial-daemon.beat', String(Math.floor(Date.now() / 1000))); } catch (e) {}
}, 5000);
try { fs.writeFileSync('/tmp/aerial-daemon.beat', String(Math.floor(Date.now() / 1000))); } catch (e) {}

var names = {};
try {
  fs.readFileSync('/proc/bus/input/devices', 'utf8').split(/\n\n+/).forEach(function (blk) {
    var m = blk.match(/N: Name="([^"]+)"[\s\S]*?H: Handlers=([^\n]*)/);
    if (m) { (m[2].match(/event\d+/g) || []).forEach(function (e) { names[e] = m[1]; }); }
  });
} catch (e) {}

var fds = {};
fs.readdirSync('/dev/input').filter(function (f) { return /^event\d+$/.test(f); })
  .forEach(function (f) { try { fds[f] = fs.openSync('/dev/input/' + f, 0 | O_NONBLOCK); } catch (e) {} });
log('watching ' + Object.keys(fds).length + ' devices');

var keyBuf = new Buffer(EV_SIZE * 64);
var longTimer = null;
var longFired = false;
var stockHomeAllowed = false;
var stockHomeTimer = null;

function allowStockHome(ms) {
  stockHomeAllowed = true;
  if (stockHomeTimer) clearTimeout(stockHomeTimer);
  stockHomeTimer = setTimeout(function () {
    stockHomeAllowed = false;
  }, ms || 60000);
}

function reapHdmi(reason) {
  log('reapHdmi(' + reason + ')');
  shRun("fg=$(" + LUNA + " -a webosbrew -n 1 luna://com.webos.applicationManager/getForegroundAppInfo '{}' 2>/dev/null | grep -o '\"appId\":\"[^\"]*\"'); " +
        "case \"$fg\" in *hdmi*|*inputcommon*|'') exit 0;; esac; " + LUNA + " -a webosbrew -f -n 1 luna://com.webos.applicationManager/closeByAppId '{\"id\":\"com.webos.app.hdmi1\"}' >/dev/null 2>&1");
}

var fgYield = false;
var YIELD_IGNORE = { 'com.webos.app.home': 1, 'com.webos.app.fullhome': 1, 'airplay': 1,
                     'com.webos.app.screensaver': 1, 'com.webos.app.notification': 1 };
function yieldAirPlay(id) {
  if (isSuspended || YIELD_IGNORE[id]) { return; }
  if (!fgYield) {
    log('foreground ' + id + ' -> AirPlay yields (disconnect + hold), session=' + (airplayEstablished() ? 'ESTABLISHED' : 'none'));
    fgYield = true;
    try { fs.writeFileSync('/tmp/tv_suspended', '1'); } catch (e) {}
    killShairport('fg:' + id, 1);
    resetNowPlaying();
  } else if (fgYield) {
    try { fs.writeFileSync('/tmp/tv_suspended', '1'); } catch (e) {}
  }
}
function releaseAirPlay() {
  if (!fgYield) { return; }
  fgYield = false;
  log('launcher foreground again -> AirPlay receiver allowed');
  if (!isSuspended) { try { if (fs.existsSync('/tmp/tv_suspended')) fs.unlinkSync('/tmp/tv_suspended'); } catch (e) {} }
}

function watchForeground() {
  log('starting foreground subscription watcher...');
  var sub = cp.spawn(LUNA, ['-a', 'webosbrew', '-i',
    'luna://com.webos.applicationManager/getForegroundAppInfo', '{"subscribe":true}']);

  var buf = '';
  sub.stdout.on('data', function (data) {
    buf += data.toString();
    var lines = buf.split('\n');
    buf = lines.pop();
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      try {
        var o = JSON.parse(line);
        var id = o.appId || (o.foregroundAppInfo && o.foregroundAppInfo.appId) || '';
        if (id) {
          log('fg sub event -> ' + id);
          if (id === 'com.webos.app.home' || id === 'com.webos.app.fullhome') {
            if (!stockHomeAllowed) {
              log('blocked STOCK_HOME in foreground -> returning to ' + APP);
              bringBack();
            } else {
              log('STOCK_HOME allowed by hotkey');
            }
          } else if (id === 'airplay' || id === 'com.webos.app.screensaver') {
            log('blocked rogue overlay (' + id + ') -> closing and returning to ' + APP);
            lunaClose(id, 'blocked');
            bringBack();
          } else if (id === APP) {
            stockHomeAllowed = false;
            releaseAirPlay();
          } else {
            yieldAirPlay(id);
            if (id.indexOf('hdmi') < 0 && id.indexOf('inputcommon') < 0) setTimeout(function () { reapHdmi('fg'); }, 3000);
          }
        }
      } catch (e) {}
    }
  });

  sub.on('exit', function (code) {
    log('fg sub exited code=' + code + ', restarting in 2s');
    setTimeout(watchForeground, 2000);
  });

  sub.on('error', function (err) {
    log('fg sub error: ' + (err ? err.message : '-'));
  });
}

function onPress() {
  stopBring();
  longFired = false;
  if (longTimer) { clearTimeout(longTimer); longTimer = null; }
  longTimer = setTimeout(function () {
    longFired = true;
    stopBring();
    log('HOME hold >= ' + (LONG_MS / 1000) + 's -> launch stock home');
    allowStockHome(60000);
    luna(STOCK_HOME, 'cold-start-hotkey');
  }, LONG_MS);
}
function onRelease() {
  if (longTimer) { clearTimeout(longTimer); longTimer = null; }
  if (!longFired) {
    log('HOME short press -> bring back ' + APP);
    stockHomeAllowed = false;
    bringBack();
  }
}

watchForeground();
setTimeout(function () { reapHdmi('boot30'); }, 30000);
setTimeout(function () { reapHdmi('boot120'); }, 120000);

setInterval(function () {
  for (var f in fds) {
    var n = 0;
    try { n = fs.readSync(fds[f], keyBuf, 0, keyBuf.length, null); } catch (e) { continue; }
    for (var off = 0; off + EV_SIZE <= n; off += EV_SIZE) {
      var type = keyBuf.readUInt16LE(off + 8);
      var code = keyBuf.readUInt16LE(off + 10);
      var val = keyBuf.readInt32LE(off + 12);
      if (type === EV_KEY) {
        if (isSuspended && val === 1 && Date.now() - suspendedAt > 30000) { onResume('key-activity'); }
        if (code === HOME_CODE) {
          log('HOME773 dev=' + f + ' val=' + val);
          if (val === 1) onPress();
          else if (val === 0) onRelease();
        } else if (code === 116) {
          log('KEY dev=' + f + ' code=116 val=' + val);
          if (val === 1) { onPowerKey(); }
        } else {
          log('KEY dev=' + f + ' code=' + code + ' val=' + val);
        }
      }
    }
  }
}, 50);

setInterval(function () {
  try {
    if (fs.existsSync(CMD)) {
      var id = ('' + fs.readFileSync(CMD)).trim();
      fs.unlinkSync(CMD);
      if (id === 'fg') {
        fg(function (a, raw) { log('cmd fg -> appId=' + (a || '(none)') + ' raw=' + raw); });
      } else if (id === 'reap') {
        log('cmd -> reap ' + STOCK_HOME);
        lunaClose(STOCK_HOME, 'cmd');
      } else if (id.indexOf('close ') === 0) {
        log('cmd -> close ' + id.substring(6));
        lunaClose(id.substring(6).replace(/^\s+|\s+$/g, ''), 'cmd');
      } else if (id) { log('cmd -> launch ' + id); luna(id, 'cmd'); }
    }
  } catch (e) {}
}, 250);

var PIPE = '/tmp/shairport-sync-metadata';
var STATE = '/tmp/nowplaying.json';
var ART = '/tmp/airplay-art.jpg';
var PORT = 8899;
var CURL = '/usr/bin/curl';

var st = {
  active: false,
  title: '',
  artist: '',
  album: '',
  volume: null,
  progress: null,
  hasArt: false,
  artSeq: 0,
  lyrics: null,
  lyricsSynced: null,
  updated: 0
};

var artBytes = null;
var lastArtUrl = '';
var lastLyricKey = '';
var metaBuf = '';
var prgrBase = 0;
var prgrAt = 0;
var extOwned = false;
var extPaused = false;

function resetNowPlaying() {
  st.active = false;
  st.title = '';
  st.artist = '';
  st.album = '';
  st.progress = null;
  st.volume = null;
  st.lyrics = null;
  st.lyricsSynced = null;
  st.hasArt = false;
  st.artSeq = st.artSeq + 1;
  artBytes = null;
  prgrBase = 0;
  prgrAt = 0;
  lastLyricKey = '';
  extOwned = false;
  extPaused = false;
  persist();
}

function restore() {
  try {
    if (fs.existsSync(ART)) { artBytes = fs.readFileSync(ART); }
  } catch (e) {}
  try { if (fs.existsSync('/tmp/tv_suspended')) fs.unlinkSync('/tmp/tv_suspended'); } catch (e) {}
  resetNowPlaying();
}

function persist() {
  st.updated = Date.now();
  try { fs.writeFileSync(STATE, JSON.stringify(st)); } catch (e) {}
}

function decodeData(b64) {
  try { return new Buffer(b64, 'base64').toString('utf8'); } catch (e) { return ''; }
}

function hexToAscii(h) {
  try { return new Buffer(h, 'hex').toString('ascii'); } catch (e) { return ''; }
}

function sanitize(s) {
  if (!s) { return ''; }
  var i = s.indexOf('\u2022');
  if (i > 0) { s = s.substring(0, i); }
  i = s.indexOf('\u00b7');
  if (i > 0) { s = s.substring(0, i); }
  s = s.replace(/^\s+/, '').replace(/\s+$/, '');
  s = s.replace(/\s*\((feat|ft|with)[^)]*\)/i, '');
  return s.replace(/\s+$/, '');
}

function setArt(b64) {
  try {
    var b = new Buffer(b64, 'base64');
    if (b && b.length > 0 && artBytes && st.hasArt && artBytes.length === b.length && artBytes.equals(b)) { return; }
    if (b && b.length > 0) {
      artBytes = b;
      fs.writeFileSync(ART, b);
      st.hasArt = true;
      st.artSeq = st.artSeq + 1;
    }
  } catch (e) {
    st.hasArt = false;
  }
}

function handleItem(typeHex, codeHex, dataB64) {
  var code = hexToAscii(codeHex);
  if (code === 'minm') {
    var newTitle = decodeData(dataB64);
    log('meta minm "' + newTitle + '"' + (newTitle !== st.title ? ' (new track)' : ' (same)'));
    extOwned = false;
    if (newTitle && newTitle !== st.title) {
      st.title = newTitle;
      st.active = true;
      st.hasArt = false;
      artBytes = null;
      st.artSeq = st.artSeq + 1;
      persist();
    }
  } else if (code === 'asar') {
    st.artist = decodeData(dataB64);
    persist();
  } else if (code === 'asal') {
    st.album = decodeData(dataB64);
    persist();
  } else if (code === 'pvol') {
    st.volume = decodeData(dataB64);
    persist();
  } else if (code === 'prgr') {
    var raw = decodeData(dataB64);
    st.progress = raw;
    var mp = String(raw).split('/');
    if (mp.length >= 2) {
      var s0 = parseFloat(mp[0]), n0 = parseFloat(mp[1]);
      if (isFinite(s0) && isFinite(n0)) { prgrBase = Math.max(0, (n0 - s0) / 44100); prgrAt = Date.now(); }
    }
    st.active = true;
    persist();
  } else if (code === 'pbeg' || code === 'prsm') {
    st.active = true;
    if (code === 'pbeg') { prgrBase = 0; }
    prgrAt = Date.now();
    persist();
  } else if (code === 'pcst') {
    persist();
  } else if (code === 'pend' || code === 'aend') {
    log('AirPlay session end (' + code + ') -> resetting NowPlaying');
    resetNowPlaying();
  } else if (code === 'pfls') {
    if (prgrAt) { prgrBase += (Date.now() - prgrAt) / 1000; }
    prgrAt = 0;
    persist();
  } else if (code === 'PICT') {
    log('meta PICT b64=' + dataB64.length + ' (~' + Math.round(dataB64.length * 0.75 / 1024) + 'KB)');
    setArt(dataB64);
    persist();
  }
}

function processItemBody(body) {
  var t = /<type>([0-9a-fA-F]+)<\/type>/.exec(body);
  var c = /<code>([0-9a-fA-F]+)<\/code>/.exec(body);
  var d = /<data encoding="base64">([\s\S]*?)<\/data>/.exec(body);
  if (!c) { return; }
  var typeHex = t ? t[1] : '';
  var codeHex = c[1];
  var dataB64 = d ? d[1].replace(/\s+/g, '') : '';
  handleItem(typeHex, codeHex, dataB64);
}

function parseBuf() {
  if (metaBuf.indexOf('</item>') === -1) {
    if (metaBuf.length > 4000000) { metaBuf = ''; }
    return;
  }
  var re = /<item>([\s\S]*?)<\/item>/g;
  var m, consumed = 0;
  while ((m = re.exec(metaBuf)) !== null) {
    processItemBody(m[1]);
    consumed = re.lastIndex;
  }
  if (consumed > 0) { metaBuf = metaBuf.substring(consumed); }
  if (metaBuf.length > 4000000) { metaBuf = ''; }
}

var pipeStream = null;
var reopenTimer = null;
function scheduleReopen(delay) {
  if (reopenTimer) return;
  reopenTimer = setTimeout(function () {
    reopenTimer = null;
    openPipe();
  }, delay || 500);
}

function openPipe() {
  if (pipeStream) {
    try { pipeStream.destroy(); } catch (e) {}
    pipeStream = null;
  }
  try {
    pipeStream = fs.createReadStream(PIPE, { encoding: 'utf8' });
    pipeStream.on('data', function (chunk) { metaBuf += chunk; parseBuf(); });
    pipeStream.on('error', function () { scheduleReopen(1000); });
    pipeStream.on('end', function () { scheduleReopen(300); });
    pipeStream.on('close', function () { scheduleReopen(300); });
  } catch (e) {
    scheduleReopen(1000);
  }
}

function cors() {
  return { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
}

var server = http.createServer(function (req, res) {
  if (req.url && req.url.indexOf('/state') !== 0 && req.url.indexOf('/art') !== 0) {
    log('HTTP ' + req.method + ' ' + req.url);
  }
  try { route(req, res); }
  catch (e) {
    log('HTTP error: ' + (e ? e.message : e));
    try { res.writeHead(500, cors()); res.end('err'); } catch (x) {}
  }
});

function route(req, res) {
  var u = req.url || '/';
  if (u.indexOf('/art') === 0) {
    if (artBytes && u !== lastArtUrl) { lastArtUrl = u; log('art served ' + u + ' ' + artBytes.length + 'B'); }
    if (!artBytes) { res.writeHead(404, cors()); res.end('no art'); return; }
    var h = cors();
    h['Content-Type'] = 'image/jpeg';
    res.writeHead(200, h);
    res.end(artBytes);
  } else if (u.indexOf('/state') === 0) {
    st.position = (extOwned && extPaused) ? prgrBase
      : prgrAt ? (prgrBase + (st.active ? (Date.now() - prgrAt) / 1000 : 0)) : null;
    var h2 = cors();
    h2['Content-Type'] = 'application/json';
    res.writeHead(200, h2);
    res.end(JSON.stringify(st));
  } else if (u.indexOf('/refetch') === 0) {
    res.writeHead(200, cors());
    res.end('client-side');
  } else {
    res.writeHead(200, cors());
    res.end('airplay-bridge ok');
  }
}

process.on('uncaughtException', function (e) {
  try { fs.appendFileSync('/tmp/airplay-bridge.err', (new Date()) + ' ' + e + '\n'); } catch (x) {}
});

var isSuspended = false;
var suspendedAt = 0;

function shairportPids() {
  var pids = [], names;
  try { names = fs.readdirSync('/proc'); } catch (e) { return pids; }
  for (var i = 0; i < names.length; i++) {
    if (!/^[0-9]+$/.test(names[i])) { continue; }
    try {
      var cmd = fs.readFileSync('/proc/' + names[i] + '/cmdline', 'utf8');
      if (cmd.indexOf('opt/bin/shairport-sync') !== -1) { pids.push(parseInt(names[i], 10)); }
    } catch (e) {}
  }
  return pids;
}

function killShairport(reason, attempt) {
  var pids = shairportPids();
  for (var i = 0; i < pids.length; i++) {
    try { process.kill(pids[i], 'SIGKILL'); } catch (e) {}
  }
  log('killShairport(' + reason + ') attempt=' + attempt + ' pids=[' + pids.join(',') + ']');
  if (pids.length && attempt < 3) {
    setTimeout(function () {
      if (isSuspended || reason !== 'suspend') { killShairport(reason, attempt + 1); }
    }, 1500);
  }
}

function airplayEstablished() {
  var tcp = '';
  try { tcp += fs.readFileSync('/proc/net/tcp', 'utf8'); } catch (e) {}
  try { tcp += fs.readFileSync('/proc/net/tcp6', 'utf8'); } catch (e) {}
  var lines = tcp.split('\n');
  for (var i = 0; i < lines.length; i++) {
    var parts = lines[i].trim().split(/\s+/);
    if (parts.length >= 4 && parts[1].indexOf(':1389') !== -1 && parts[3] === '01') { return true; }
  }
  return false;
}

function onPowerKey() {
  if (isSuspended) { return; }
  var est = airplayEstablished();
  log('power key: airplay session=' + (est ? 'ESTABLISHED' : 'none') + ' active=' + st.active);
  if (est || st.active) {
    killShairport('powerkey', 1);
    resetNowPlaying();
  }
}

function onSuspend(pwrState) {
  if (isSuspended) return;
  isSuspended = true;
  suspendedAt = Date.now();
  log('TV entering sleep (' + pwrState + ') -> terminating AirPlay & resetting state');

  try { fs.writeFileSync('/tmp/tv_suspended', '1'); } catch (e) {}

  resetNowPlaying();

  if (pipeStream) {
    try { pipeStream.destroy(); } catch (e) {}
    pipeStream = null;
  }

  log('suspend: airplay session=' + (airplayEstablished() ? 'ESTABLISHED' : 'none'));
  killShairport('suspend', 1);
}

function onResume(pwrState) {
  if (!isSuspended) return;
  isSuspended = false;
  log('TV woke up (' + pwrState + ') -> starting clean AirPlay receiver & resetting state');

  if (!fgYield) { try { if (fs.existsSync('/tmp/tv_suspended')) fs.unlinkSync('/tmp/tv_suspended'); } catch (e) {} }

  resetNowPlaying();

  setTimeout(function () { reapHdmi('resume'); }, 20000);

  setTimeout(function () {
    if (!isSuspended && shairportPids().length === 0) {
      log('resume: shairport not started by babysitter -> starting it');
      shRun('sh /var/lib/webosbrew/start-airplay.sh >/dev/null 2>&1 &');
    }
  }, 15000);

  scheduleReopen(1200);
}

function watchPower() {
  log('starting power wake/sleep subscription watcher...');
  var pwr = cp.spawn(LUNA, ['-a', 'webosbrew', '-i',
    'luna://com.webos.service.tvpower/power/getPowerState', '{"subscribe":true}']);

  var pbuf = '';
  pwr.stdout.on('data', function (data) {
    pbuf += data.toString();
    var lines = pbuf.split('\n');
    pbuf = lines.pop();
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      try {
        var o = JSON.parse(line);
        var state = o.state || '';
        log('power state event -> ' + state);
        if (state === 'Active' || state === 'active') {
          if (!fgYield) { try { if (fs.existsSync('/tmp/tv_suspended')) fs.unlinkSync('/tmp/tv_suspended'); } catch (e) {} }
          onResume(state);
        } else if (state === 'Suspend' || state === 'Active Standby' || state === 'standby' ||
                   state === 'Suspend Prepare' || state === 'Prepare Suspend') {
          onSuspend(state);
        }
      } catch (e) {}
    }
  });

  pwr.on('exit', function (code) {
    log('power sub exited code=' + code + ', restarting in 2s');
    setTimeout(watchPower, 2000);
  });

  pwr.on('error', function (err) {
    log('power sub error: ' + (err ? err.message : '-'));
  });
}

var noConnCount = 0;

function checkAirPlayConnection() {
  if (isSuspended) return;

  if (st.active) {
    var hasEst = false;
    try {
      var tcp = '';
      try { tcp += fs.readFileSync('/proc/net/tcp', 'utf8'); } catch (e) {}
      try { tcp += fs.readFileSync('/proc/net/tcp6', 'utf8'); } catch (e) {}

      var lines = tcp.split('\n');
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line) continue;
        var parts = line.split(/\s+/);
        if (parts.length >= 4) {
          var local = parts[1];
          var connState = parts[3];
          if (local.indexOf(':1389') !== -1 && connState === '01') {
            hasEst = true;
            break;
          }
        }
      }
    } catch (e) {}

    if (!hasEst) {
      noConnCount++;
      if (noConnCount >= 2) {
        log('Watchdog: No established connection on 5001 for 4s -> resetting AirPlay state');
        resetNowPlaying();
        noConnCount = 0;
      }
    } else {
      noConnCount = 0;
    }
  } else {
    noConnCount = 0;
  }
}

restore();
persist();
openPipe();
watchPower();
setInterval(checkAirPlayConnection, 2000);
function applyExt(j) {
  if (!st.active) {
    if (!airplayEstablished()) { return 'no-session'; }
    st.active = true;
  }
  if (st.title && !extOwned) { return 'has-meta'; }
  var title = String(j.title || ''), changed = title !== st.title;
  extOwned = true;
  if (changed) {
    st.title = title;
    st.hasArt = false;
    artBytes = null;
    st.artSeq = st.artSeq + 1;
    log('ext track "' + title + '"');
  }
  st.artist = String(j.artist || '');
  st.album = String(j.album || '');
  if (j.art) { setArt(String(j.art)); }
  var lat = isFinite(+j.latency) ? +j.latency : 2.0;
  var pos = Math.max(0, (+j.position || 0) - lat);
  extPaused = !j.playing;
  prgrBase = pos;
  prgrAt = extPaused ? 0 : Date.now();
  persist();
  return changed ? 'new' : 'ok';
}
var extServer = http.createServer(function (req, res) {
  var ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (req.method !== 'POST' || (req.url || '').indexOf('/ext') !== 0 || ip.indexOf('192.168.1.') !== 0) {
    res.writeHead(404, cors()); res.end(); return;
  }
  var body = '';
  req.setEncoding('utf8');
  req.on('data', function (c) { body += c; if (body.length > 3000000) { req.destroy(); } });
  req.on('end', function () {
    var out = 'bad';
    try { out = applyExt(JSON.parse(body)); } catch (e) { log('ext error: ' + e.message); }
    var h = cors(); h['Content-Type'] = 'text/plain';
    res.writeHead(200, h); res.end(out);
  });
});
extServer.on('error', function (e) { log('ext server error: ' + e.message); });
extServer.listen(8898, '0.0.0.0');

server.listen(PORT, '127.0.0.1', function () {
  log('AirPlay bridge listening on 127.0.0.1:' + PORT);
});
try { fs.writeFileSync('/tmp/airplay-bridge.pid', String(process.pid)); } catch (e) {}
