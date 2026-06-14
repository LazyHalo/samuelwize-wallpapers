# Building SamuelWize Wallpapers

## Run from source
```bash
npm install          # electron + electron-builder (dev), koffi (runtime, prebuilt)
npm start            # launch the app
```

## Regenerate the app icon
```bash
npm run icon         # writes build/icon.png from tools/generate-icon.js
```

## Build the Windows installer + portable
```bash
npm run dist:win
```
Outputs to `dist/`:
- `SamuelWize Wallpapers Setup <version>.exe` — NSIS installer (per-user, choose folder)
- `SamuelWize Wallpapers <version>.exe` — portable single-exe
- `win-unpacked/` — the unpacked app (zip it for a no-installer distribution)

electron-builder derives the `.ico` from `build/icon.png` automatically. koffi's native
binary is kept out of the asar via `build.asarUnpack`.

### One-time gotcha on this machine: winCodeSign symlink error
electron-builder downloads a `winCodeSign` bundle that contains a couple of macOS
symlinks. Extracting symlinks on Windows needs **Developer Mode** or admin, otherwise the
build fails with:
`Cannot create symbolic link ... A required privilege is not held by the client`.

Fix once (any one of these):
- **Recommended:** enable Windows **Developer Mode** (Settings → Privacy & security → For
  developers → Developer Mode = On), then `npm run dist:win`. -- OR --
- Pre-extract the bundle without the mac symlinks (what we did), into the cache so the build
  reuses it:
  ```bash
  7za x <cache>/winCodeSign/<any>.7z \
     -o"<cache>/winCodeSign/winCodeSign-2.6.0" -x!darwin -y
  ```
  where `<cache>` is `%LOCALAPPDATA%/electron-builder/Cache`. Once `winCodeSign-2.6.0`
  exists, electron-builder reuses it and skips the failing extraction.

We are **not code-signing** (no certificate), so installs may show a SmartScreen prompt.
To sign later, set `CSC_LINK`/`CSC_KEY_PASSWORD` (a .pfx) — see electron-builder docs.

## Cross-platform
`npm run dist:mac` / `npm run dist:linux` exist but must run on those OSes (electron-builder
can't make a signed mac build from Windows). The behind-the-icons WorkerW logic is
Windows-only; mac/Linux fall back to a desktop-level ambient window.
