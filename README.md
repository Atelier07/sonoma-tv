# Sonoma TV

Custom launcher and system tweaks for rooted LG webOS 4.5 TVs. Tested on LG 49SM8100PTA.

[![Video](docs/screenshots/demo/showcase.gif)](docs/showcase-nhac.mp4)

![](docs/screenshots/demo/nhac-vien-len.jpg)

| | | |
| :---: | :---: | :---: |
| ![](docs/screenshots/demo/home.jpg) | ![](docs/screenshots/demo/home-hao-quang.jpg) | ![](docs/screenshots/demo/home-vien-len.jpg) |
| ![](docs/screenshots/demo/nhac-hao-quang.jpg) | ![](docs/screenshots/demo/nhac-khong-vien.jpg) | ![](docs/screenshots/demo/dock.jpg) |

## Features

**Launcher** — `src/index.html`
- Replaces the LG home screen; the TV boots straight into it (`config/bootd.json`)
- 53 Apple aerial scenes streamed from Apple, nothing stored on the TV
- Lock-screen style scene transitions (still frame covers the decoder swap, no black flash)
- Recovers by itself when a video stalls
- Clock and weather, app dock with the apps installed on the TV
- Borders that take their colour from the current scene: knit, halo, none

**AirPlay** — `config/shairport-sync.conf`, `scripts/aerial-daemon.js`
- shairport-sync receiver, real-time priority, tuned buffers for Wi-Fi jitter
- Now playing screen: album art, title, synced lyrics from lrclib.net
- Separate set of calm scenes while music is playing
- `scripts/mdns-relay.js`: makes the TV visible to Macs when the router drops multicast
- `scripts/mac-nowplaying.py`: art and lyrics when a Mac plays Spotify through system audio

**Debloat** — `scripts/10-debloat`, `config/hosts`
- Stops LG telemetry, ad and recommendation services (`uploadd`, `rdxd`, `admanager`, `contentminer`, …)
- Blocks ad, telemetry and firmware-update hosts, so root survives
- Turns off home promotions, ad cookie and viewing history collection
- Disables the stock LG AirPlay/HomeKit so only one receiver shows up
- Network buffers for 4K streaming, lower swappiness to spare the eMMC

**Phone remote** — `remote/`, `apps/remote-qr`
- Web app and Android app; keys go through webOS network input, so they work in every app
- Install from the TV: open "Tải Remote" in the dock, scan the QR, the APK downloads over the local network
- Hold to talk: the phone turns speech into text, the TV runs the command (open app, YouTube search, volume, typing)
- Wake-on-LAN

| Dock → "Tải Remote" | QR on the TV |
| :---: | :---: |
| ![](docs/screenshots/demo/dock-remote.jpg) | ![](docs/screenshots/demo/remote-qr.jpg) |

![](docs/screenshots/demo/phone-remote.jpg)

| Listening | Done |
| :---: | :---: |
| ![](docs/screenshots/demo/voice-nghe.jpg) | ![](docs/screenshots/demo/voice-ketqua.jpg) |

**YouTube** — `apps/youtube-adfree-tv`: ad-free build from webosbrew

## Install

Requires root (Homebrew Channel + SSH). Set `TV_IP` in `scripts/deploy.sh`, then:

```bash
./scripts/deploy.sh
```

## Remote keys

| Key | Action |
| :--- | :--- |
| Left / Right, OK | Dock |
| HOME | Launcher (hold: LG home) |
| Red / Green | Next / previous scene |
| Yellow | Toggle clock |
| Blue, 1 | Border style |
