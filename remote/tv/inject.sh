#!/bin/sh
Y=/media/developer/apps/usr/palm/applications/youtube.leanback.v4/webOSUserScripts/userScript.js
if [ -f "$Y" ]; then
  if [ ! -f "$Y.orig_pre_remote" ]; then
    if grep -q __sonomaRemote "$Y"; then cp "$Y.bak_pre_remote_1116" "$Y.orig_pre_remote"; else cp "$Y" "$Y.orig_pre_remote"; fi
  fi
  cat /tmp/yt-remote-snippet.js "$Y.orig_pre_remote" > /tmp/yt-new.js
  cmp -s /tmp/yt-new.js "$Y" || { cp /tmp/yt-new.js "$Y"; echo "userScript YouTube: đã cập nhật (mở lại YouTube để nạp)"; }
fi
L=/media/developer/apps/usr/palm/applications/com.apple.aerial.tvos/index.html
if [ -f "$L" ] && ! grep -q sonoma-remote-overlay "$L"; then
  cp "$L" "$L.bak_pre_overlay"
  n=$(grep -n "</body>" "$L.bak_pre_overlay" | tail -1 | cut -d: -f1)
  { head -n $((n - 1)) "$L.bak_pre_overlay"; cat /tmp/launcher-loader.html; tail -n +"$n" "$L.bak_pre_overlay"; } > "$L"
  echo "launcher: đã chèn lớp phủ"
fi
