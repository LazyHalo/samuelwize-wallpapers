# SamuelWize // STREET FORCE — Desktop Edition (Electron)

The sellable "Interactive Desktop Edition": a single app that is both your **living wallpaper**
and the **playable game**, with a tray icon and a hotkey to flip between them.

```
desktop-app/
  main.js            app lifecycle, window, tray, hotkey, wallpaper toggle
  preload.js         safe bridge (tray "Jump to stage" -> game)
  renderer/index.html the game (your arcade, dev toolbar hidden)
  build/icon.png     1024x1024 app/tray icon (electron-builder auto-derives .ico/.icns)
  package.json       scripts + electron-builder config
```

## What it does

- **Play (window) mode** — a normal 1280x720 game window with full keyboard/mouse. Works on
  **Windows, macOS, and Linux**.
- **Wallpaper (ambient) mode** — runs as your desktop background.
  - **Windows:** true *behind-the-icons* wallpaper **with keyboard + mouse forwarded into the
    game** (via `electron-as-wallpaper`). This is the thing Wallpaper Engine and Lively can't do —
    you can actually play it in place.
  - **macOS / Linux:** true *behind-the-icons* ambient wallpaper via Electron's `type: 'desktop'`
    window. Those desktop-level windows can't receive keyboard/mouse (Electron limitation), so on
    mac/Linux you interact through **Play** mode. (Tray "Jump to stage" still works in ambient mode.)
- **Tray menu:** Play / Wallpaper toggle, **Jump to stage 1–6**, Quit.
- **Global hotkey:** `Ctrl+Alt+S` flips between play and wallpaper. App lives in the tray.

## Run it (development)

You already have Node.js installed. From this folder:

```bash
npm install        # pulls electron + electron-builder (electron-as-wallpaper is optional, Windows-only)
npm start          # launches the app
```

If `electron-as-wallpaper` fails to install/build on a non-Windows machine, that's fine — it's an
`optionalDependency`, so `npm install` still succeeds and the app falls back to window/background mode.

## Build installers

```bash
npm run dist:win     # NSIS installer + portable .exe   (run on Windows)
npm run dist:mac     # .dmg + .zip                       (run on macOS)
npm run dist:linux   # AppImage + .deb                   (run on Linux, or via Docker)
```

Realistic cross-compile note: you generally build **each OS on that OS** (electron-builder can't make
a signed macOS `.dmg` from Windows). The easy path to all three at once is a CI service (GitHub
Actions has ready-made Electron workflows). Icons are auto-generated from `build/icon.png`.

## Platforms — the honest map

| Target | How | Status |
|---|---|---|
| Windows desktop | Electron | ✅ full: window + true wallpaper + keyboard/mouse forwarding |
| macOS desktop | Electron | ✅ window; ✅ wallpaper behind icons (`type:'desktop'`, ambient; play in window mode) |
| Linux desktop | Electron | ✅ window; ✅ wallpaper behind icons on X11 (`type:'desktop'`, ambient; Wayland limited) |
| **Android / iOS** | **NOT Electron** | ➡️ wrap the same HTML with **Capacitor** as a normal mobile app |
| Android *live wallpaper* | Native `WallpaperService` | ➡️ separate, bigger native effort (host the web view in a live-wallpaper service) |

So: **Electron = the three desktop OSes from one codebase.** Mobile is a different wrapper. Because the
game is plain HTML5 canvas, the Capacitor route is straightforward when you want it:

```bash
# future mobile path (separate project)
npm create @capacitor/app
# drop renderer/ in as the web assets, then:
npx cap add android   # and/or: npx cap add ios   (iOS build needs a Mac + Xcode)
```

## Roadmap to a shippable v1

1. **In-place input on mac/Linux wallpaper** — `type:'desktop'` gives behind-the-icons ambient there
   but no keyboard/mouse; explore a global-input shim to allow playing in-place like Windows, plus
   proper Wayland support. (Today: play via window mode on mac/Linux.)
2. **Settings panel** — choose which stage(s) loop, audio on/off, FPS cap, start-with-OS.
3. **Bundle the soundtrack** for an audio-reactive ambient mode (optional, off by default).
4. **Code-sign** (Windows + macOS) so installers don't trip SmartScreen/Gatekeeper.
5. **List it** — itch.io / Gumroad first (fast), then Steam. See `../STREET_FORCE_gotomarket_plan.md` §8.

This is the product you charge for; the free Wallpaper Engine / Lively versions are the funnel to it.
