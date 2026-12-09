var dgram = require('dgram'), os = require('os');
var SELF = '192.168.1.50', BCAST = '192.168.1.255';
var seen = {};
var rx = dgram.createSocket({ type: 'udp4', reuseAddr: true });
var tx = dgram.createSocket('udp4');
tx.bind(function () { tx.setBroadcast(true); });
rx.on('message', function (m, r) {
  if (r.address !== SELF || m.length < 12) return;
  if (!(m[2] & 0x80)) return;
  var k = m.toString('base64'), now = Date.now();
  if (seen[k] && now - seen[k] < 1500) return;
  seen[k] = now;
  tx.send(m, 0, m.length, 5353, BCAST);
});
setInterval(function () { var n = Date.now(); for (var k in seen) if (n - seen[k] > 5000) delete seen[k]; }, 10000);
rx.bind(5353, function () { rx.addMembership('224.0.0.251'); rx.setMulticastLoopback(true); });
