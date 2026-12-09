#!/usr/bin/env bash
set -e
TV_IP="192.168.1.50"; ID=com.sonoma.remoteqr
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; ROOT="$DIR/../.."
OPT=(-i "$HOME/.ssh/webos_rsa" -o StrictHostKeyChecking=no -o HostKeyAlgorithms=+ssh-rsa -o PubkeyAcceptedKeyTypes=+ssh-rsa)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/data/usr/palm/applications/$ID" "$T/ctl"
cp "$DIR"/{appinfo.json,index.html,qr.svg,icon.png,largeIcon.png} "$T/data/usr/palm/applications/$ID/"
V=$(python3 -c "import json;print(json.load(open('$DIR/appinfo.json'))['version'])")
printf 'Package: %s\nVersion: %s\nSection: misc\nPriority: optional\nArchitecture: all\nMaintainer: local\nDescription: QR tai Remote TV\nwebOS-Package-Format-Version: 2\nwebOS-Packager-Version: x.y.x\n' "$ID" "$V" > "$T/ctl/control"
printf '2.0\n' > "$T/debian-binary"
COPYFILE_DISABLE=1 tar --format ustar -czf "$T/control.tar.gz" -C "$T/ctl" ./control
COPYFILE_DISABLE=1 tar --format ustar --uid 0 --gid 0 -czf "$T/data.tar.gz" -C "$T/data" ./usr
IPK="$DIR/${ID}_${V}_all.ipk"; rm -f "$IPK"
python3 - "$T" "$IPK" <<'PY'
import sys, os
t, out = sys.argv[1], sys.argv[2]
with open(out, 'wb') as f:
    f.write(b'!<arch>\n')
    for n in ('debian-binary', 'control.tar.gz', 'data.tar.gz'):
        d = open(os.path.join(t, n), 'rb').read()
        f.write(('%-16s%-12d%-6d%-6d%-8s%-10d`\n' % (n + '/', 0, 0, 0, '100644', len(d))).encode() + d + (b'\n' if len(d) % 2 else b''))
PY
cp "$ROOT/remote/android/out/RemoteTV.apk" "$ROOT/remote/www/RemoteTV.apk"
scp -q "${OPT[@]}" "$ROOT/remote/www/RemoteTV.apk" "root@$TV_IP:/var/lib/webosbrew/remote/www/RemoteTV.apk"
scp -q "${OPT[@]}" "$IPK" "root@$TV_IP:/tmp/app.ipk"
ssh "${OPT[@]}" "root@$TV_IP" "luna-send -i -f luna://com.webos.appInstallService/dev/install '{\"id\":\"$ID\",\"ipkUrl\":\"/tmp/app.ipk\",\"subscribe\":true}' > /tmp/ipk.log 2>&1 & sleep 8; kill \$! 2>/dev/null; cat /tmp/ipk.log | grep -o '\"state\": *\"[^\"]*\"' | tail -3; ls /media/developer/apps/usr/palm/applications/ | grep $ID"
