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

## Publishing updates (auto-update)

The installed app auto-updates from **GitHub Releases** at
`https://github.com/LazyHalo/samuelwize-wallpapers` (configured in `build.publish`).
On launch (and every 6h) it checks `latest.yml` there, downloads a newer installer in the
background, and installs it on the next restart (the launcher shows a "Restart now" banner).

### One-time setup
1. Create a **public** repo `LazyHalo/samuelwize-wallpapers` on GitHub (empty is fine).
2. Create a Personal Access Token: github.com/settings/tokens → *Generate new token (classic)*
   → scope **`repo`** → copy it (keep it secret).

### Cut a release
1. Bump `"version"` in `package.json` (e.g. `0.1.0` → `0.1.1`). Updates only trigger when the
   published version is higher than the installed one.
2. In PowerShell:
   ```powershell
   $env:GH_TOKEN = "<your token>"
   npm run release
   ```
   This builds the installer + `latest.yml` and uploads them to a GitHub Release (draft by
   default — publish the draft on GitHub to make it live, or it auto-publishes per config).
3. Installed apps pick it up automatically within a few hours, or immediately via tray →
   *Check for updates*.

Notes:
- The app is **unsigned**, so SmartScreen may warn on each update's installer. Add a code-sign
  cert (`CSC_LINK`/`CSC_KEY_PASSWORD`) to remove that.
- `npm run dist:win` (no publish) just builds locally + writes `dist/latest.yml`.

## Cross-platform
`npm run dist:mac` / `npm run dist:linux` exist but must run on those OSes (electron-builder
can't make a signed mac build from Windows). The behind-the-icons WorkerW logic is
Windows-only; mac/Linux fall back to a desktop-level ambient window.
