#!/bin/sh
E=/var/lib/webosbrew/entware
L=$E/opt/lib
export ALSA_CONFIG_PATH=$E/opt/share/alsa/alsa.conf
export DBUS_SYSTEM_BUS_ADDRESS="unix:path=/var/run/dbus/system_bus_socket"
mkdir -p /var/run/shairport-sync 2>/dev/null

[ -p /tmp/shairport-sync-metadata ] || mkfifo -m 666 /tmp/shairport-sync-metadata 2>/dev/null || true

SCHED_CMD=""
if chrt -f 45 true 2>/dev/null; then
  SCHED_CMD="chrt -f 45"
elif nice -n -19 true 2>/dev/null; then
  SCHED_CMD="nice -n -19"
fi

exec $SCHED_CMD "$L/ld-linux.so.3" --library-path "$L" \
     "$E/opt/bin/shairport-sync" -c "$E/opt/etc/shairport-sync.conf" "$@"
