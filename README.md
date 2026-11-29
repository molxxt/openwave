<div align="center">

<img src="src/assets/logo.svg" width="72" alt="OpenWave logo" />

# OpenWave 🌊

**Free, open-source music player for desktop. Streams from YouTube and SoundCloud.**

No accounts · No ads · No subscriptions · No telemetry

[![Latest release](https://img.shields.io/badge/release-v0.10.0-2ea44f)](https://github.com/molxxt/openwave/releases)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows-lightgrey)](#download)

</div>

---

## ✨ Screenshots

![Expanded player](docs/screenshots/player.png)

*The expanded player — big artwork, a live spectrum visualizer, and your queue right beside it.*

| Home | Settings |
|:---:|:---:|
| ![Home](docs/screenshots/home.png) | ![Settings](docs/screenshots/settings.png) |

Frosted glass interface, themes (dark / OLED / light),
custom accent colors, and a floating player bar — all of it yours to tweak.

## 🎧 What it does

OpenWave is a desktop music player built with **Electron** and powered by
**[yt-dlp](https://github.com/yt-dlp/yt-dlp)**. Search YouTube or SoundCloud,
paste a link, or point it at the music already on your disk. No accounts, no ads,
no tracking — your playlists, likes, history and local library stay on your computer.

- 🔍 **Search or paste a link** — YouTube and SoundCloud share one search field; drop in a song, album or playlist URL and it queues up
- 💽 **Local music library** — add folders of MP3, FLAC, M4A, OGG, Opus, WAV and more; OpenWave reads their tags and never uploads anything
- 🖥️ **Expanded player** — big artwork, live spectrum visualizer, your queue beside it
- 📋 **Playlists & queue** — drag & drop from search, drag to reorder, a pinned now-playing card, and an up-next popover in the player bar
- 🎚️ **Crossfade or gapless** — blend tracks over 3, 6 or 9 seconds, or hand off with no gap at all
- 📌 **Mini player** — shrink to a compact always-on-top window and keep controls within reach
- 🎛️ **System media controls** — MPRIS on Linux (GNOME, KDE and friends), with track info, play/pause, seek, next/prev and volume
- 💬 **Discord Rich Presence** — optionally show the track you're playing on your Discord profile, with a link back to OpenWave (off by default)
- 🕘 **Recently played sidebar** — playlists you actually played rise to the top; history is one click away
- 🪟 **Remembers your window** — size and maximized state come back on the next launch (position too on X11; Wayland compositors choose placement)
- 🩺 **yt-dlp health + updater** — see which binary is in use and update it from Settings if a site stops working
- ❤️ **Liked songs & recommendations** — based on what you actually play
- ⏯️ **Resume playback** — picks up where you left off, down to the second
- ⌨️ **Keyboard first** — `Space` play/pause · `N`/`P` next/prev · `←`/`→` seek · `↑`/`↓` volume · `E` expanded player · `U` up next · `?` all shortcuts
- 🌙 Sleep timer ready · 🌐 YouTube/SoundCloud source toggle · 🔔 Update checker
- 🎨 **Make it yours** — 3 themes, 3 roundness presets, custom accent color, collapsible sidebar, interface scaling

## ⬇️ Download

Grab the latest build from the
[**Releases page**](https://github.com/molxxt/openwave/releases):

| File | Platform |
|:---|:---|
| `OpenWave.AppImage` | Linux — download, `chmod +x`, run |
| `OpenWave.tar.gz` | Linux — archive |
| `OpenWave-Setup.exe` | Windows — recommended, installs like a normal app |
| `OpenWave-Portable.exe` | Windows — no install, just run it |

**No setup required.** yt-dlp ships bundled with the app — install nothing.

> **Windows note:** OpenWave isn't code-signed (signing costs money), so
> SmartScreen may warn on first run — click *More info → Run anyway*.

> **yt-dlp note:** a bundled yt-dlp ships with the app. If a site changes and
> playback breaks, open **Settings → Playback → Update yt-dlp**; OpenWave writes
> the update to its own data folder, verifies that it runs, and rolls back if it
> doesn't. A system copy is used automatically when no bundled binary is available.

## 🔨 Build from source

```bash
git clone https://github.com/molxxt/openwave
cd openwave
npm install
npm start        # run in dev
npm run dist     # build AppImage / tar.gz / Windows exes
```

Requires Node.js (LTS) and `ffmpeg` on the system. Building also pulls the
latest yt-dlp binaries into `build/` via CI, or fetch them manually:

```bash
curl -fL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o build/yt-dlp-linux
chmod +x build/yt-dlp-linux
```

## 💬 Discord Rich Presence

OpenWave can show the current song on your Discord profile. It is **off by
default** and only shares the track title, artist, album-art URL for streaming
tracks, play/pause state and playback position. Local files use the OpenWave
icon instead of sending a local image. Nothing about your account, playlists,
library or listening history is sent anywhere.

Enable it in **Settings → Integrations**. Rich Presence uses the Discord
desktop app over its local IPC socket; Discord in a browser is not enough.

### Artwork setup

Release builds already include OpenWave's public Discord application ID, so
there is nothing to create or paste. The presence card needs one uploaded art
asset named **`openwave`**:

1. Open the [Discord Developer Portal](https://discord.com/developers/applications)
   and select the **OpenWave** application.
2. In the left sidebar, open **Rich Presence**, then find **Art Assets**.
3. Upload `build/icon.png`. Before uploading you can copy it to a file named
   `openwave.png`; Discord uses the filename as the asset key.
4. If the portal lets you edit the asset name, set it to **`openwave`** —
   lowercase, no `.png`. Save the changes.

Discord caches assets for a few minutes. If the key is missing or misspelled,
Discord rejects the activity and OpenWave shows the error under
**Settings → Integrations**.

### Custom Discord applications

To use your own application instead, set `OPENWAVE_DISCORD_CLIENT_ID` to its
public Application ID. A malformed override falls back to the Application ID
field in Settings. The ID is public and safe to ship; never put a bot token in
OpenWave. If your Discord install uses a non-standard socket, set
`OPENWAVE_DISCORD_SOCKET`.

## ⚠️ Legal note

Streaming from YouTube violates YouTube's Terms of Service. Personal use is a
well-established gray area — the same one every other FOSS media player lives in.
Don't distribute this app through app stores, and don't monetize it.

## 📜 License

[MIT](LICENSE) — do whatever you want, just keep the license notice.

---

<div align="center">

Made with 🌊 and questionable taste in memes.
Discord community — *coming soon.*

</div>
