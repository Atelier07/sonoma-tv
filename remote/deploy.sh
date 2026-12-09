#!/usr/bin/env bash
set -e
TV_IP="192.168.1.50"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SSH=(ssh -i "$HOME/.ssh/webos_rsa" -o StrictHostKeyChecking=no -o HostKeyAlgorithms=+ssh-rsa -o PubkeyAcceptedKeyTypes=+ssh-rsa "root@$TV_IP")
SCP=(scp -q -i "$HOME/.ssh/webos_rsa" -o StrictHostKeyChecking=no -o HostKeyAlgorithms=+ssh-rsa -o PubkeyAcceptedKeyTypes=+ssh-rsa)
R=/var/lib/webosbrew/remote
"${SSH[@]}" "mkdir -p $R/www $R/certs"
"${SCP[@]}" "$DIR/remote-server.js" "$DIR/renew.sh" "root@$TV_IP:$R/"
"${SCP[@]}" "$DIR"/www/* "root@$TV_IP:$R/www/"
"${SCP[@]}" "$DIR/certs/server.crt" "$DIR/certs/ca.crt" "root@$TV_IP:$R/certs/"
[ -f "$DIR/certs/server.key" ] && "${SCP[@]}" "$DIR/certs/server.key" "root@$TV_IP:$R/certs/"
"${SCP[@]}" "$DIR/23-remote" "root@$TV_IP:/var/lib/webosbrew/init.d/23-remote"
"${SSH[@]}" "mkdir -p $R/tv"
"${SCP[@]}" "$DIR/tv/overlay.js" "root@$TV_IP:$R/tv/"
"${SCP[@]}" "$DIR/yt-remote-snippet.js" "$DIR/tv/launcher-loader.html" "$DIR/tv/inject.sh" "root@$TV_IP:/tmp/"
"${SSH[@]}" "chmod +x /var/lib/webosbrew/init.d/23-remote $R/renew.sh
Y=/media/developer/apps/usr/palm/applications/youtube.leanback.v4/webOSUserScripts/userScript.js
sh /tmp/inject.sh
[ -f /tmp/remote-server.pid ] && kill \$(cat /tmp/remote-server.pid) 2>/dev/null || true
ps -ef | grep -q '[2]3-remote' || sh /var/lib/webosbrew/init.d/23-remote --now
sleep 8; tail -3 /tmp/remote-server.log"
echo "=== remote deployed: https://your-name.duckdns.org ==="
