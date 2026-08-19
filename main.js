const { app, BrowserWindow, Tray, Menu, globalShortcut, screen, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { autoUpdater } = require('electron-updater');
const registry = require('./core/registry');
const license = require('./core/license');
const msstore = require('./core/msstore');
const { fitToDisplay } = require('./core/display-fit');

// Store / monetization config (the "unlock everything" bundle). Per-pack store details
// live in each pack's wallpaper.json (locked/price/store/productId).
let STORE = { bundle: { productId: null, price: '', store: '' } };
try { STORE = JSON.parse(fs.readFileSync(path.join(__dirname, 'store-config.json'), 'utf8')); } catch (e) {}

const APP_DIR = __dirname;
const ICON = path.join(APP_DIR, 'build', 'icon.png');
const PRELOAD = path.join(APP_DIR, 'preload.js');
const LAUNCHER = path.join(APP_DIR, 'launcher', 'index.html');
const STATIC_VIEWER = path.join(APP_DIR, 'static-viewer.html');

// Windows "behind the icons" wallpaper via the WorkerW technique (no native build —
// koffi calls user32 directly). Ambient behind icons; real input happens in Play mode.
let workerw = null;
if (process.platform === 'win32') {
  try { workerw = require('./core/workerw'); }
  catch (e) { console.warn('[wallpaper] workerw module unavailable:', e.message); }
}

let tray = null;
let launcherWin = null;     // the gallery / control panel
let wallpaperWins = [];     // [{ win, packId, displayId }] — one per assigned display
let playWin = null;         // "play in a window" (full input)
let playMode = null;        // { displayId, packId } when a wallpaper is raised for in-place play
let clickWatch = null;      // interval polling for the opt-in "click desktop to play" trigger
let lastBtnDown = false;    // edge-detect state for the click watcher
let playIdleTimer = null;   // while in Play mode: returns to ambient after PLAY_IDLE_MS idle
let playLastActivity = 0;   // timestamp (ms) of the last input seen in Play mode
let playLastCursor = null;  // last sampled cursor point, to detect mouse movement
const PLAY_IDLE_MS = 30000; // auto-return after 30s with no mouse/keyboard input
let quitting = false;
let config = {};            // { displayPacks:{[id]:packId}, packSettings, targetDisplay, clickToPlay }
let msOwned = [];           // Microsoft Store: ids of owned add-ons (Store build only)

// --- config persistence -----------------------------------------------------
function configPath() { return path.join(app.getPath('userData'), 'config.json'); }
function loadConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch (e) { return {}; }
}
function saveConfig() {
  try { fs.writeFileSync(configPath(), JSON.stringify(config, null, 2)); }
  catch (e) { console.warn('[config] save failed:', e.message); }
}

// --- registry ---------------------------------------------------------------
function getPacks() {
  const { packs, errors } = registry.scan(registry.defaultRoots(APP_DIR, app.getPath('userData')));
  if (errors.length) errors.forEach((e) => console.warn('[registry]', e.dir, '-', e.reason));
  return packs;
}
function getPack(id) { return getPacks().find((p) => p.id === id) || null; }

// --- licensing / paid packs -------------------------------------------------
function bundleProductId() { return STORE && STORE.bundle ? STORE.bundle.productId : null; }
function licenseMatches(lic, productId) {
  if (productId == null) return false;
  return lic.productId === productId || lic.variantId === productId;
}
// A pack is unlocked if it isn't locked, or a stored license matches its productId
// (or the "unlock everything" bundle productId).
function isMsOwned(pack) {
  if (!pack || !pack.msStoreId) return false;
  const want = String(pack.msStoreId).toLowerCase();
  return msOwned.some((id) => String(id).toLowerCase().includes(want));
}
function isUnlocked(pack) {
  if (!pack || !pack.locked) return true;
  if (isMsOwned(pack)) return true;                 // Microsoft Store add-on ownership
  // Store build unlocks ONLY via Store ownership — ignore Lemon Squeezy keys (the web
  // channel). The two builds can share %APPDATA%, so an LS key must not leak into the Store.
  if (process.windowsStore) return false;
  const lics = config.licenses || [];
  const bid = bundleProductId();
  return lics.some((l) => licenseMatches(l, pack.productId) || (bid != null && licenseMatches(l, bid)));
}
// Refresh Microsoft Store ownership (Store build only); cache in config for offline use.
async function refreshMsOwnership() {
  if (!process.windowsStore || !msstore.available()) return;
  try {
    const res = await msstore.listOwned();
    if (res && res.ok) {
      msOwned = res.owned || [];
      config.msOwned = msOwned;
      saveConfig();
      notifyLauncher();
      refreshTray();
    }
  } catch (e) { console.warn('[msstore] refresh failed:', e.message); }
}

// --- displays ---------------------------------------------------------------
function listDisplays() {
  const all = screen.getAllDisplays();
  const primaryId = screen.getPrimaryDisplay().id;
  return all.map((d, i) => ({
    id: d.id,
    primary: d.id === primaryId,
    label: (d.label && d.label.trim()) ? d.label : ('Display ' + (i + 1)),
    bounds: d.bounds,
    width: d.size.width,
    height: d.size.height,
  }));
}
// --- settings (plugin contract via the Lively property convention) ----------
function settingDefaults(pack) {
  const d = {};
  for (const s of pack.settings || []) {
    if (s.default !== undefined) d[s.key] = s.default;
    else if (s.type === 'bool') d[s.key] = false;
    else if (s.type === 'int') d[s.key] = s.min || 0;
    else if (s.type === 'enum' && s.values && s.values.length) {
      const v0 = s.values[0];
      d[s.key] = v0 && v0.value !== undefined ? v0.value : v0;
    } else d[s.key] = '';
  }
  return d;
}
function mergedSettings(pack) {
  const saved = (config.packSettings && config.packSettings[pack.id]) || {};
  return Object.assign(settingDefaults(pack), saved);
}
// Deliver one setting to a wallpaper webContents using the Lively convention.
function pushSetting(win, key, value) {
  if (!win || win.isDestroyed()) return;
  const js = `try{ if(typeof window.livelyPropertyListener==='function'){`
    + ` window.livelyPropertyListener(${JSON.stringify(key)}, ${JSON.stringify(value)}); } }catch(e){}`;
  win.webContents.executeJavaScript(js).catch(() => {});
}
function pushAllSettings(win, pack) {
  const values = mergedSettings(pack);
  for (const s of pack.settings || []) pushSetting(win, s.key, values[s.key]);
}

function webPrefs() {
  return { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false };
}

// --- launcher (gallery) -----------------------------------------------------
function openLauncher() {
  if (launcherWin && !launcherWin.isDestroyed()) { launcherWin.show(); launcherWin.focus(); return; }
  launcherWin = new BrowserWindow({
    width: 1100, height: 740, minWidth: 720, minHeight: 480, show: false,
    backgroundColor: '#0d1c11', title: 'SamuelWize Wallpapers', icon: ICON,
    webPreferences: webPrefs(),
  });
  launcherWin.setMenuBarVisibility(false);
  launcherWin.loadFile(LAUNCHER);
  launcherWin.once('ready-to-show', () => { launcherWin.show(); launcherWin.focus(); });
  launcherWin.on('closed', () => { launcherWin = null; });
}

// --- wallpaper (behind the icons) -------------------------------------------
function destroyWallpaper() {
  playMode = null; // any raised play window is among these and is about to be torn down
  if (playIdleTimer) { clearInterval(playIdleTimer); playIdleTimer = null; }
  for (const e of wallpaperWins) {
    const w = e.win;
    if (workerw && w && !w.isDestroyed()) { try { workerw.detach(w); } catch (er) {} }
    if (w && !w.isDestroyed()) { try { w.destroy(); } catch (er) {} }
  }
  wallpaperWins = [];
}

// Create one wallpaper window for a single display and attach it behind that monitor's icons.
function createWallpaperWindow(pack, disp) {
  const b = disp.bounds; // device-independent pixels; Electron places it on the right monitor
  const opts = {
    x: b.x, y: b.y, width: b.width, height: b.height,
    show: false, frame: false, skipTaskbar: true,
    backgroundColor: '#000000', icon: ICON, webPreferences: webPrefs(),
  };
  if (process.platform !== 'win32') { opts.type = 'desktop'; opts.focusable = false; }

  const win = new BrowserWindow(opts);
  wallpaperWins.push({ win, packId: pack.id, displayId: disp.id });

  if (pack.type === 'static') {
    win.loadFile(STATIC_VIEWER, { query: { img: pathToFileURL(pack.entry).href } });
  } else {
    win.loadFile(pack.entry);
  }
  win.webContents.once('did-finish-load', () => pushAllSettings(win, pack));
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    win.show();
    if (process.platform === 'win32') {
      if (workerw) {
        const phys = screen.dipToScreenRect(null, b); // physical pixels for SetWindowPos
        const res = workerw.attach(win, { x: phys.x, y: phys.y, width: phys.width, height: phys.height });
        if (!res.ok) console.error('[wallpaper] WorkerW attach failed (via=' + res.via + ')');
      }
    } else {
      try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}
    }
  });
  return win;
}

// Rebuild every wallpaper window from the per-display assignments (config.displayPacks).
function renderWallpapers() {
  destroyWallpaper();
  paused = false;
  config.displayPacks = config.displayPacks || {};
  const displays = screen.getAllDisplays();
  let n = 0;
  for (const disp of displays) {
    const packId = config.displayPacks[disp.id];
    if (!packId) continue;
    const pack = getPack(packId);
    if (!pack) { console.warn('[wallpaper] display', disp.id, 'has unknown pack', packId); continue; }
    if (pack.locked && !isUnlocked(pack)) { console.warn('[wallpaper] display', disp.id, 'pack locked, skipping', packId); continue; }
    createWallpaperWindow(pack, disp);
    n++;
  }
  console.log('[wallpaper] rendering on', n, 'of', displays.length, 'display(s)');
  notifyLauncher();
  refreshTray();
}

// Resolve an apply target ('all' | <id> | 'primary') to a list of display ids.
function resolveTargetIds(target) {
  const all = screen.getAllDisplays();
  if (target === 'all') return all.map((d) => d.id);
  if (typeof target === 'number' && all.some((d) => d.id === target)) return [target];
  return [screen.getPrimaryDisplay().id];
}

// Assign a pack to the current (or given) apply target, then re-render.
function assignPack(id, target) {
  const pack = getPack(id);
  if (!pack) { console.warn('[wallpaper] unknown pack:', id); return false; }
  if (pack.locked && !isUnlocked(pack)) { console.warn('[store] locked pack, not applied:', id); return false; }
  config.displayPacks = config.displayPacks || {};
  for (const did of resolveTargetIds(target === undefined ? (config.targetDisplay || 'all') : target)) {
    config.displayPacks[did] = id;
  }
  saveConfig();
  renderWallpapers();
  return true;
}

// Clear a single display's wallpaper.
function clearDisplay(displayId) {
  if (config.displayPacks) delete config.displayPacks[displayId];
  saveConfig();
  renderWallpapers();
}

// Set the apply target (where the next Apply lands) — does not re-render existing wallpapers.
function selectDisplay(value) {
  config.targetDisplay = value; // 'all' | <id number> | 'primary'
  saveConfig();
  refreshTray();
  notifyLauncher();
}

function notifyLauncher() {
  if (launcherWin && !launcherWin.isDestroyed()) launcherWin.webContents.send('wallpapers:changed');
}

// First pack assigned to the primary display (used as a default for Play-in-window).
function primaryPackId() {
  const pid = screen.getPrimaryDisplay().id;
  return (config.displayPacks && config.displayPacks[pid]) || null;
}

// --- play in a normal window (full input) -----------------------------------
function playInWindow(id) {
  const pack = getPack(id || primaryPackId());
  if (!pack) return;
  if (playWin && !playWin.isDestroyed()) { playWin.destroy(); playWin = null; }
  playWin = new BrowserWindow({
    width: 1280, height: 720, show: false, backgroundColor: '#000000',
    title: pack.name, icon: ICON, webPreferences: webPrefs(),
  });
  playWin.setMenuBarVisibility(false);
  playWin.loadFile(pack.entry);
  playWin.once('ready-to-show', () => { playWin.show(); playWin.focus(); });
  playWin.on('closed', () => { playWin = null; });
}

// --- play in place (raise the behind-icons wallpaper for full input) ---------
// Behind the icons, Windows Explorer eats all input, so the games never leave attract
// mode. "Play mode" detaches the wallpaper on one monitor from the WorkerW layer and
// re-shows it as a focusable, on-top, full-monitor window — real mouse/keyboard reach
// the game. The other monitors keep their ambient attract. Esc (or the toggle) drops it
// back behind the icons by rebuilding the window in a clean attract state.

// Which display the cursor is currently over (where Play mode should act).
function displayUnderCursor() {
  try { return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id; }
  catch (e) { return screen.getPrimaryDisplay().id; }
}

// Generic "start playing" nudge fired on entering Play mode. The global Ctrl+Alt+P
// shortcut is consumed by Electron (see register() below), so each pack's own in-page
// Ctrl+Alt+P handler — the one that flips it from the self-playing autopilot/attract
// demo to hands-on play — never receives the key. This bridges that gap.
//
//   1. Preferred: call window.__wp.play(), the pack's explicit "hand control to the
//      user" hook. The autopilot games (spectrum-of-shadows, last-light, six-gates)
//      ignore stray clicks while in demo, so they REQUIRE this hook to leave autopilot.
//   2. Fallback for older click-to-start packs (golden-road: `click`,
//      cloud-kingdom: `pointerdown`): synthesize the first interaction.
const PLAY_KICK_JS = `(function(){try{
  var c=document.querySelector('canvas'); if(c&&c.focus) c.focus();
  if(window.__wp && typeof window.__wp.play==='function'){ window.__wp.play(); return; }
  if(!c)return;
  var x=c.clientWidth/2, y=c.clientHeight/2, o={bubbles:true,cancelable:true,clientX:x,clientY:y};
  try{ c.dispatchEvent(new PointerEvent('pointerdown',o)); }catch(e){}
  c.dispatchEvent(new MouseEvent('mousedown',o));
  c.dispatchEvent(new MouseEvent('click',o));
}catch(e){}})();`;

// Keyboard inside a play window counts as activity; Esc exits Play mode.
function onPlayInput(_event, input) {
  if (input.type === 'keyDown' || input.type === 'keyUp') playLastActivity = Date.now();
  if (input.type === 'keyDown' && input.key === 'Escape') exitPlayMode();
}

// While in Play mode, sample mouse movement/clicks (keyboard is handled by onPlayInput)
// and drop back to ambient attract once nothing has happened for PLAY_IDLE_MS.
function playIdleTick() {
  if (!playMode) { if (playIdleTimer) { clearInterval(playIdleTimer); playIdleTimer = null; } return; }
  try {
    const p = screen.getCursorScreenPoint();
    if (!playLastCursor || p.x !== playLastCursor.x || p.y !== playLastCursor.y) {
      playLastActivity = Date.now(); playLastCursor = p;
    }
  } catch (e) {}
  if (workerw && workerw.isLeftButtonDown()) playLastActivity = Date.now();
  if (Date.now() - playLastActivity >= PLAY_IDLE_MS) exitPlayMode();
}

function enterPlayMode(displayId) {
  if (playMode) { if (playMode.displayId === displayId) return; exitPlayMode(); }
  const entry = wallpaperWins.find((e) => e.displayId === displayId);
  if (!entry || !entry.win || entry.win.isDestroyed()) return; // no wallpaper on that monitor
  const disp = screen.getAllDisplays().find((d) => d.id === displayId);
  if (!disp) return;
  const win = entry.win;

  if (workerw) { try { workerw.detach(win); } catch (e) {} }
  try {
    // Cover the monitor in ITS OWN pixels. A plain setBounds(disp.bounds) is wrong here:
    // the window just came out of WorkerW and still carries the desktop's (primary
    // monitor's) DPI context, so on a mixed-DPI setup it converts with the wrong scale
    // factor and lands short — 1536x864 on a 1920x1080 @100% screen beside a @125%
    // primary, which both leaves the real wallpaper showing around the edges and puts the
    // packs' 480x270 canvas on a 3.2x upscale instead of a clean 4x. See core/display-fit.js.
    const fit = fitToDisplay(win, disp);
    if (!fit.ok) {
      console.warn('[playmode] window did not fill display ' + displayId +
        ' — wanted ' + JSON.stringify(fit.target) + ', got ' + JSON.stringify(fit.got));
    }
    win.setSkipTaskbar(false);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.show();
    win.focus();
    win.webContents.on('before-input-event', onPlayInput);
    win.webContents.executeJavaScript(PLAY_KICK_JS).catch(() => {});
  } catch (e) { console.warn('[playmode] enter failed:', e.message); return; }

  playMode = { displayId, packId: entry.packId };
  playLastActivity = Date.now();
  try { playLastCursor = screen.getCursorScreenPoint(); } catch (e) { playLastCursor = null; }
  if (playIdleTimer) clearInterval(playIdleTimer);
  playIdleTimer = setInterval(playIdleTick, 1000);
  console.log('[playmode] entered on display', displayId);
  refreshTray();
}

function exitPlayMode() {
  if (!playMode) return;
  const { displayId, packId } = playMode;
  playMode = null;
  if (playIdleTimer) { clearInterval(playIdleTimer); playIdleTimer = null; }
  const idx = wallpaperWins.findIndex((e) => e.displayId === displayId);
  const disp = screen.getAllDisplays().find((d) => d.id === displayId);
  const pack = getPack(packId);

  // Tear down the raised window and rebuild it behind the icons (clean attract state).
  if (idx !== -1) {
    const w = wallpaperWins[idx].win;
    if (w && !w.isDestroyed()) {
      try { w.webContents.removeListener('before-input-event', onPlayInput); } catch (e) {}
      try { w.setAlwaysOnTop(false); } catch (e) {}
      if (workerw) { try { workerw.detach(w); } catch (e) {} }
      try { w.destroy(); } catch (e) {}
    }
    wallpaperWins.splice(idx, 1);
  }
  if (pack && disp) createWallpaperWindow(pack, disp);
  console.log('[playmode] exited on display', displayId);
  refreshTray();
}

function togglePlayMode() {
  if (playMode) exitPlayMode();
  else enterPlayMode(displayUnderCursor());
}

// --- opt-in "click desktop to play" -----------------------------------------
// Polls the global left-button state; on a fresh press while the desktop shell is the
// foreground surface (so the click landed on our wallpaper, not another app), enters
// Play mode on the monitor under the cursor. Off by default — when on, ordinary desktop
// clicks (empty-space, rubber-band select) will also start the game.
function clickWatchTick() {
  if (!workerw || playMode) { lastBtnDown = workerw ? workerw.isLeftButtonDown() : false; return; }
  const down = workerw.isLeftButtonDown();
  if (down && !lastBtnDown && workerw.isDesktopForeground()) {
    const id = displayUnderCursor();
    if (wallpaperWins.some((e) => e.displayId === id)) enterPlayMode(id);
  }
  lastBtnDown = down;
}
function updateClickToPlay() {
  if (clickWatch) { clearInterval(clickWatch); clickWatch = null; }
  if (config.clickToPlay && process.platform === 'win32' && workerw) {
    lastBtnDown = workerw.isLeftButtonDown(); // avoid firing on a click that's already held
    clickWatch = setInterval(clickWatchTick, 70);
  }
}

// --- add a static-image pack from a picked file -----------------------------
function userWallpapersDir() { return path.join(app.getPath('userData'), 'wallpapers'); }

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'image';
}

function addStaticImagePack(filePath) {
  const base = path.basename(filePath);
  const name = base.replace(/\.[^.]+$/, '');
  let id = slugify(name);
  const root = userWallpapersDir();
  fs.mkdirSync(root, { recursive: true });
  let dir = path.join(root, id), n = 2;
  while (fs.existsSync(dir)) { id = slugify(name) + '-' + n++; dir = path.join(root, id); }
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(filePath, path.join(dir, base));
  const manifest = {
    id, name, type: 'static', entry: base, thumbnail: base,
    author: '', description: 'Static image wallpaper.', interactive: false,
  };
  fs.writeFileSync(path.join(dir, 'wallpaper.json'), JSON.stringify(manifest, null, 2));
  return id;
}

// --- preferences: start with Windows ----------------------------------------
function getAutostart() {
  try { return app.getLoginItemSettings().openAtLogin; } catch (e) { return false; }
}
function setAutostart(on) {
  try { app.setLoginItemSettings({ openAtLogin: !!on, args: ['--autostarted'] }); } catch (e) {}
}

// --- detect other wallpaper hosts (Lively / Wallpaper Engine) ---------------
function detectConflicts() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    execFile('tasklist', ['/fo', 'csv', '/nh'], { windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const low = stdout.toLowerCase();
      const found = [];
      if (low.includes('lively.exe') || low.includes('livelywpf') || low.includes('lively.player')) found.push('Lively Wallpaper');
      if (low.includes('wallpaper64.exe') || low.includes('wallpaper32.exe') || low.includes('wallpaperengine')) found.push('Wallpaper Engine');
      resolve(found);
    });
  });
}

// --- auto-update (electron-updater) -----------------------------------------
let updateState = { status: 'idle', version: null }; // idle|checking|downloading|ready|dev
function sendUpdateStatus() {
  if (launcherWin && !launcherWin.isDestroyed()) launcherWin.webContents.send('app:update-status', updateState);
}
function setUpdateState(status, version) {
  updateState = { status, version: version || updateState.version };
  sendUpdateStatus();
  refreshTray();
}
function initAutoUpdate() {
  if (!app.isPackaged) return; // no update feed when running from source
  if (process.windowsStore) return; // Microsoft Store delivers updates; never self-update
  try {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('checking-for-update', () => setUpdateState('checking'));
    autoUpdater.on('update-available', (info) => setUpdateState('downloading', info && info.version));
    autoUpdater.on('update-not-available', () => setUpdateState('idle'));
    autoUpdater.on('download-progress', () => { if (updateState.status !== 'downloading') setUpdateState('downloading'); });
    autoUpdater.on('update-downloaded', (info) => setUpdateState('ready', info && info.version));
    autoUpdater.on('error', (e) => { console.warn('[update] error:', e && e.message); setUpdateState('idle'); });
    autoUpdater.checkForUpdates().catch(() => {});
    setInterval(() => { autoUpdater.checkForUpdates().catch(() => {}); }, 6 * 60 * 60 * 1000);
  } catch (e) { console.warn('[update] init failed:', e.message); }
}
function checkForUpdatesManual() {
  if (process.windowsStore) { setUpdateState('idle'); return; } // updates come from the Store
  if (!app.isPackaged) { setUpdateState('dev'); return; }
  setUpdateState('checking');
  autoUpdater.checkForUpdates().catch((e) => { console.warn('[update]', e && e.message); setUpdateState('idle'); });
}
function quitAndInstall() { try { autoUpdater.quitAndInstall(); } catch (e) {} }

// --- auto-pause when a fullscreen app is foreground -------------------------
let paused = false;
let pauseTimer = null;

function monitorPhysRects() {
  return screen.getAllDisplays().map((d) => screen.dipToScreenRect(null, d.bounds));
}
function pauseAll() {
  paused = true;
  for (const e of wallpaperWins) {
    if (e.win && !e.win.isDestroyed()) {
      try { e.win.webContents.setBackgroundThrottling(true); e.win.hide(); } catch (er) {}
    }
  }
  console.log('[autopause] paused (fullscreen app)');
}
function resumeAll() {
  paused = false;
  for (const e of wallpaperWins) {
    if (!e.win || e.win.isDestroyed()) continue;
    try {
      e.win.webContents.setBackgroundThrottling(false);
      e.win.show();
      const disp = screen.getAllDisplays().find((d) => d.id === e.displayId);
      if (disp && workerw) {
        const phys = screen.dipToScreenRect(null, disp.bounds);
        workerw.attach(e.win, { x: phys.x, y: phys.y, width: phys.width, height: phys.height });
      }
    } catch (er) {}
  }
  console.log('[autopause] resumed');
}
function checkFullscreen() {
  if (config.autoPause === false || !workerw || playMode) return;
  const fs = workerw.isFullscreenForeground(monitorPhysRects());
  if (fs && !paused) pauseAll();
  else if (!fs && paused) resumeAll();
}
function updateAutoPause() {
  if (pauseTimer) { clearInterval(pauseTimer); pauseTimer = null; }
  if (config.autoPause !== false && process.platform === 'win32') {
    pauseTimer = setInterval(checkFullscreen, 2000);
  } else if (paused) {
    resumeAll();
  }
}

// --- tray -------------------------------------------------------------------
function refreshTray() {
  if (!tray) return;
  const packs = getPacks();
  const dp = config.displayPacks || {};
  const sel = config.targetDisplay || 'all';

  // Apply-to target picker (where "Wallpaper ▸" assigns).
  const targetItems = [
    { label: 'All screens', type: 'radio', checked: sel === 'all', click: () => selectDisplay('all') },
    { type: 'separator' },
    ...listDisplays().map((d) => ({
      label: d.label + (d.primary ? ' (primary)' : ''),
      type: 'radio', checked: sel === d.id, click: () => selectDisplay(d.id),
    })),
  ];
  // Assign a pack to the current target.
  const packItems = packs.length
    ? packs.map((p) => ({ label: p.name, click: () => assignPack(p.id) }))
    : [{ label: '(no packs found)', enabled: false }];
  // Per-monitor control: set each screen independently or clear it.
  const screenItems = listDisplays().map((d) => {
    const cur = dp[d.id];
    const curName = cur ? (getPack(cur) ? getPack(cur).name : cur) : 'None';
    return {
      label: d.label + (d.primary ? ' (primary)' : '') + ' — ' + curName,
      submenu: [
        ...packs.map((p) => ({ label: p.name, type: 'radio', checked: p.id === cur, click: () => assignPack(p.id, d.id) })),
        { type: 'separator' },
        { label: 'Clear this screen', enabled: !!cur, click: () => clearDisplay(d.id) },
      ],
    };
  });

  const menu = Menu.buildFromTemplate([
    { label: 'SamuelWize Wallpapers', enabled: false },
    { type: 'separator' },
    { label: 'Open Gallery…  (Ctrl+Alt+W)', click: openLauncher },
    { label: 'Apply to', submenu: targetItems },
    { label: 'Set wallpaper (to “Apply to”)', submenu: packItems },
    { label: 'Per screen', submenu: screenItems },
    { type: 'separator' },
    (playMode
      ? { label: 'Exit Play mode  (Esc)', click: () => exitPlayMode() }
      : { label: 'Play here  (Ctrl+Alt+P)', enabled: wallpaperWins.length > 0, click: () => enterPlayMode(displayUnderCursor()) }),
    { label: 'Click desktop to play', type: 'checkbox', checked: !!config.clickToPlay,
      click: (mi) => { config.clickToPlay = mi.checked; saveConfig(); updateClickToPlay(); } },
    { label: 'Play in window', enabled: !!primaryPackId(), click: () => playInWindow(null) },
    { type: 'separator' },
    (process.windowsStore
      ? { label: 'Updates managed by Microsoft Store', enabled: false }
      : updateState.status === 'ready'
      ? { label: 'Restart to update' + (updateState.version ? ' to v' + updateState.version : ''), click: quitAndInstall }
      : updateState.status === 'checking' ? { label: 'Checking for updates…', enabled: false }
      : updateState.status === 'downloading' ? { label: 'Downloading update…', enabled: false }
      : { label: 'Check for updates', click: checkForUpdatesManual }),
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: getAutostart(), click: (mi) => { setAutostart(mi.checked); } },
    { label: 'Pause on fullscreen apps', type: 'checkbox', checked: config.autoPause !== false, click: (mi) => { config.autoPause = mi.checked; saveConfig(); updateAutoPause(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setToolTip('SamuelWize Wallpapers');
  tray.setContextMenu(menu);
}

// --- IPC (launcher <-> main) ------------------------------------------------
// Map packId -> [display labels it is currently shown on].
function screensForPack(packId) {
  const dp = config.displayPacks || {};
  return listDisplays().filter((d) => dp[d.id] === packId).map((d) => d.label);
}
ipcMain.handle('wallpapers:list', () => getPacks().map((p) => {
  const onScreens = screensForPack(p.id);
  return {
    id: p.id, name: p.name, type: p.type, description: p.description, author: p.author,
    interactive: p.interactive, hasSettings: (p.settings || []).length > 0,
    thumbnail: p.thumbnail ? pathToFileURL(p.thumbnail).href : null,
    preview: p.preview ? pathToFileURL(p.preview).href : null,
    onScreens, active: onScreens.length > 0,
    locked: !!p.locked, unlocked: isUnlocked(p), price: p.price || '', store: p.store || '',
    msStoreId: p.msStoreId || null,
  };
}));
ipcMain.handle('wallpapers:getActive', () => primaryPackId());
ipcMain.handle('wallpapers:apply', (_e, id, target) => assignPack(id, target));
ipcMain.handle('wallpapers:clearDisplay', (_e, displayId) => { clearDisplay(displayId); return true; });
ipcMain.handle('wallpapers:playWindow', (_e, id) => { playInWindow(id); return true; });
ipcMain.handle('playmode:enter', (_e, displayId) => { enterPlayMode(displayId != null ? displayId : displayUnderCursor()); return !!playMode; });
ipcMain.handle('playmode:exit', () => { exitPlayMode(); return true; });
ipcMain.handle('playmode:toggle', () => { togglePlayMode(); return !!playMode; });
ipcMain.handle('playmode:state', () => playMode);
ipcMain.handle('wallpapers:getSettings', (_e, id) => {
  const pack = getPack(id);
  if (!pack) return null;
  return { schema: pack.settings || [], values: mergedSettings(pack) };
});
ipcMain.handle('wallpapers:setSetting', (_e, id, key, value) => {
  config.packSettings = config.packSettings || {};
  config.packSettings[id] = config.packSettings[id] || {};
  config.packSettings[id][key] = value;
  saveConfig();
  for (const e of wallpaperWins) if (e.packId === id) pushSetting(e.win, key, value);
  return true;
});
ipcMain.handle('displays:list', () => {
  const dp = config.displayPacks || {};
  const displays = listDisplays().map((d) => {
    const pid = dp[d.id] || null;
    const pack = pid ? getPack(pid) : null;
    return {
      ...d, packId: pid, packName: pack ? pack.name : null,
      packThumb: pack && pack.thumbnail ? pathToFileURL(pack.thumbnail).href : null,
      packType: pack ? pack.type : null,
    };
  });
  return { displays, target: config.targetDisplay || 'all' };
});
ipcMain.handle('displays:select', (_e, value) => { selectDisplay(value); return true; });
ipcMain.handle('wallpapers:addImage', async () => {
  const res = await dialog.showOpenDialog(launcherWin || undefined, {
    title: 'Add an image wallpaper', properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'avif'] }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  try {
    const id = addStaticImagePack(res.filePaths[0]);
    refreshTray();
    return id;
  } catch (e) { console.error('[addImage]', e.message); return null; }
});
ipcMain.handle('wallpapers:setDesktopWallpaper', (_e, id) => {
  const pack = getPack(id);
  if (!pack || pack.type !== 'static' || !workerw) return false;
  return workerw.setDesktopWallpaper(pack.entry);
});
ipcMain.handle('app:getPrefs', () => ({ autostart: getAutostart(), autoPause: config.autoPause !== false }));
ipcMain.handle('app:setAutostart', (_e, on) => { setAutostart(on); refreshTray(); return getAutostart(); });
ipcMain.handle('app:setAutoPause', (_e, on) => { config.autoPause = !!on; saveConfig(); updateAutoPause(); refreshTray(); return config.autoPause; });
ipcMain.handle('app:conflicts', () => detectConflicts());
ipcMain.handle('app:getVersion', () => app.getVersion());
// --- store / licensing IPC --------------------------------------------------
ipcMain.handle('store:bundle', () => (STORE && STORE.bundle) || { productId: null, price: '', store: '' });
ipcMain.handle('store:checkout', (_e, url) => { if (url) shell.openExternal(String(url)); return true; });
ipcMain.handle('app:isStoreBuild', () => !!process.windowsStore);
ipcMain.handle('store:purchase', async (_e, storeId) => {
  if (!process.windowsStore || !msstore.available()) return { ok: false, error: 'not the Microsoft Store build' };
  if (!storeId) return { ok: false, error: 'no store id' };
  let hwnd = '0';
  try {
    const win = launcherWin && !launcherWin.isDestroyed() ? launcherWin : null;
    if (win) hwnd = win.getNativeWindowHandle().readBigInt64LE(0).toString();
  } catch (e) { hwnd = '0'; }
  const res = await msstore.purchase(storeId, hwnd);
  if (res && res.ok && (res.status === 'Succeeded' || res.status === 'AlreadyPurchased')) {
    await refreshMsOwnership();
  }
  return res;
});
ipcMain.handle('license:activate', async (_e, key) => {
  const res = await license.validateAndActivate(key, 'SamuelWize Wallpapers');
  if (!res.ok) return { ok: false, error: res.error };
  config.licenses = config.licenses || [];
  const k = String(key).trim();
  if (!config.licenses.some((l) => l.key === k)) {
    config.licenses.push({ key: k, productId: res.productId, variantId: res.variantId, instanceId: res.instanceId, ts: Date.now() });
    saveConfig();
  }
  refreshTray();
  notifyLauncher();
  // Report which packs this unlocked.
  const unlocked = getPacks().filter((p) => p.locked && isUnlocked(p)).map((p) => p.id);
  return { ok: true, unlocked };
});
ipcMain.handle('app:getUpdateStatus', () => updateState);
ipcMain.handle('app:checkForUpdates', () => { checkForUpdatesManual(); return updateState; });
ipcMain.handle('app:restartToUpdate', () => { quitAndInstall(); return true; });

// --- lifecycle --------------------------------------------------------------
// Single-instance lock: only one copy may drive the desktop. Without this, launching
// the app again (e.g. clicking the shortcut while it's already autostarted in the tray)
// spins up a second instance, and the two fight over the WorkerW layer — wallpapers
// flicker, show the wrong pack, or don't show at all. A second launch just surfaces the
// existing gallery instead.
const gotInstanceLock = app.requestSingleInstanceLock();
if (!gotInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (launcherWin && launcherWin.isDestroyed()) launcherWin = null;
    openLauncher();
  });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  config = loadConfig();
  msOwned = Array.isArray(config.msOwned) ? config.msOwned : [];
  refreshMsOwnership(); // async; populates when the Store responds (Store build only)
  // Migrate the old single-active model to per-display assignments.
  if (!config.displayPacks) {
    config.displayPacks = {};
    if (config.activePackId) {
      for (const did of resolveTargetIds(config.targetDisplay || 'primary')) config.displayPacks[did] = config.activePackId;
    }
    delete config.activePackId;
    saveConfig();
  }
  try { tray = new Tray(ICON); } catch (e) { tray = null; }
  if (tray) tray.on('double-click', () => openLauncher());
  refreshTray();
  // When launched at login, boot straight to the tray (don't pop the gallery).
  if (!process.argv.includes('--autostarted')) openLauncher();
  renderWallpapers();
  updateAutoPause();
  updateClickToPlay();
  initAutoUpdate();
  try { globalShortcut.register('Control+Alt+W', openLauncher); } catch (e) {}
  try { globalShortcut.register('Control+Alt+P', togglePlayMode); } catch (e) {}
  screen.on('display-added', renderWallpapers);
  screen.on('display-removed', renderWallpapers);
});

app.on('window-all-closed', () => { /* stay alive in the tray */ });
app.on('before-quit', () => {
  quitting = true;
  if (workerw) for (const e of wallpaperWins) { if (e.win && !e.win.isDestroyed()) { try { workerw.detach(e.win); } catch (er) {} } }
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); });

} // end single-instance guard
