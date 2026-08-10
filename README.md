# SamuelWize Wallpapers

A standalone Windows app that runs **live, interactive wallpapers behind your desktop icons** —
no Wallpaper Engine or Lively required. Browse a library of animated/playable "packs", set a
**different wallpaper per screen**, and drop into one to actually play it.

## Features

- **Behind-the-icons live wallpapers** on Windows (via the WorkerW technique, implemented in pure
  JS with [koffi](https://koffi.dev/) — no native compiler needed).
- **Per-screen assignment** — each monitor can show a different pack. Pick a game from the dropdown
  on each screen in the gallery; it applies instantly.
- **Play mode** — flip a wallpaper into a focusable window to play it with full keyboard/mouse
  (global hotkey `Ctrl+Alt+P`, or an opt-in "click desktop to play").
- **Pack settings** — per-pack options (stage/world, audio, volume, HUD, CRT scanlines, …) via a
  Lively-compatible settings contract.
- **Static images too** — add your own image as a wallpaper, optionally set as the real Windows
  desktop background.
- **Quality-of-life** — start with Windows, auto-pause when a fullscreen app is open, and a warning
  if Wallpaper Engine / Lively are running and would cover this app.
- **Auto-update** via GitHub Releases.

## Wallpaper packs

A "pack" is a folder under `wallpapers/<id>/` containing a `wallpaper.json` manifest plus its
content (an HTML scene or a static image). The app scans `wallpapers/` on startup, so adding a pack
is just dropping in a folder — no code changes.

Minimal manifest:

```json
{
  "id": "my-pack",
  "name": "My Pack",
  "type": "live",
  "entry": "index.html",
  "thumbnail": "thumb.png",
  "interactive": true
}
```

`type` is one of `live`, `minigame`, `static`, or `video`. The manifest is a superset of the
Lively `LivelyInfo` / `project.json` shape, so existing web wallpapers port over easily.

Some packs are **paid** (`"locked": true`): they appear in the gallery with an Unlock button that
opens a checkout, and a purchased license key unlocks them in place. Free starter packs ship
unlocked.

## Run it (development)

From this folder, with Node.js installed:

```bash
npm install
npm start
```

To launch straight into wallpaper mode for testing, set `WP_START_MODE=wallpaper`.

## Build installers

```bash
npm run dist:win     # NSIS installer + portable .exe (run on Windows)
```

Installers are written to `dist/`. See `BUILD.md` for environment notes specific to this project.

## Project layout

```
main.js              app lifecycle, tray, hotkeys, per-screen wallpaper windows
preload.js           safe IPC bridge to the launcher/gallery
launcher/index.html  the gallery UI (browse packs, assign per screen, settings)
core/                workerw (behind-icons attach), registry (pack scan), license
wallpapers/<id>/     individual wallpaper packs (manifest + content)
static-viewer.html   host page for static-image packs
build/icon.png       app/tray icon
```

## Attribution & compatibility

SamuelWize Wallpapers is an independent, standalone app — **not** a fork of, and
it contains no source code from, the Lively Wallpaper project. It is *compatible*
with the Lively format: it reads Lively-style manifests (`LivelyInfo.json` /
`project.json`) and its packs implement Lively's documented
`window.livelyPropertyListener` settings convention. That is interoperability
with a published format and documented interface — no Lively code is copied or
redistributed.

Lively Wallpaper is free and open-source software by **rocksdanister (Dani
John)**, licensed under the Microsoft Public License (Ms-PL):
https://github.com/rocksdanister/lively

"Lively" and "Lively Wallpaper" are names of that original project and its
author. SamuelWize Wallpapers is not affiliated with, sponsored by, or endorsed
by the Lively Wallpaper project or its author.

See [`ATTRIBUTION.md`](ATTRIBUTION.md) for the full notice.

## License

UNLICENSED — © SamuelWize. Not for redistribution.
