#!/usr/bin/env python3
"""Mac -> TV: gửi thông tin bài Spotify (tên, ca sĩ, bìa, vị trí) cho bridge trên TV (POST :8898/ext).
Lý do: chọn loa "Sonoma TV" ở menu Âm thanh macOS thì AirPlay chỉ truyền tiếng, không có metadata,
nên TV không hiện bìa/lời. Chạy nền bằng LaunchAgent com.sonoma.mac-nowplaying.
LATENCY: tiếng ở TV trễ hơn vị trí Spotify trên Mac ~2s (AirPlay 1); lời lệch đều thì chỉnh số này."""
import base64, json, subprocess, time, urllib.request

TV = "http://192.168.1.50:8898/ext"
LATENCY = 2.0
SCRIPT = '''tell application "Spotify"
  set t to current track
  return (player state as string) & "\\n" & (name of t) & "\\n" & (artist of t) & "\\n" & (album of t) & "\\n" & (player position as string) & "\\n" & (artwork url of t) & "\\n" & (id of t)
end tell'''

def spotify():
    if subprocess.run(["pgrep", "-x", "Spotify"], capture_output=True).returncode != 0:
        return None
    r = subprocess.run(["osascript", "-e", SCRIPT], capture_output=True, text=True, timeout=5)
    p = r.stdout.rstrip("\n").split("\n")
    if r.returncode != 0 or len(p) < 7:
        status("osascript lỗi: " + r.stderr.strip()[:200])
        return None
    return {"state": p[0], "title": p[1], "artist": p[2], "album": p[3],
            "position": float(p[4].replace(",", ".") or 0), "art_url": p[5], "id": p[6]}

def status(msg):
    try:
        open("/tmp/mac-nowplaying.status", "w").write(time.strftime("%H:%M:%S ") + msg + "\n")
    except Exception:
        pass

def post(d):
    req = urllib.request.Request(TV, data=json.dumps(d).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    return urllib.request.urlopen(req, timeout=3).read().decode()

def main():
    sent_art_for = ""
    while True:
        try:
            s = spotify()
            if s:
                d = {"title": s["title"], "artist": s["artist"], "album": s["album"],
                     "position": s["position"], "playing": s["state"] == "playing", "latency": LATENCY}
                if s["id"] != sent_art_for and s["art_url"].startswith("http"):
                    try:
                        d["art"] = base64.b64encode(urllib.request.urlopen(s["art_url"], timeout=5).read()).decode()
                    except Exception:
                        pass
                r = post(d)
                status("TV trả lời: " + r + " | " + s["title"])
                if "art" in d and r in ("new", "ok"):
                    sent_art_for = s["id"]
                elif r in ("no-session", "has-meta"):
                    sent_art_for = ""
        except Exception:
            pass
        time.sleep(1)

if __name__ == "__main__":
    main()
