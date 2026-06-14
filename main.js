const { app, BrowserWindow, Tray, Menu, globalShortcut, screen, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const registry = require('./core/registry');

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
let wallpaperWins = [];     // active wallpaper windows (one per selected display)
let playWin = null;         // "play in a window" (full input)
let quitting = false;
let config = {};            // { activePackId, packSettings, targetDisplay }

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
// Resolve config.targetDisplay ('all' | <id> | 'primary'/undefined) to actual displays.
function targetDisplays() {
  const all = screen.getAllDisplays();
  const sel = config.targetDisplay;
  if (sel === 'all') return all;
  if (typeof sel === 'number') {
    const found = all.find((d) => d.id === sel);
    if (found) return [found];
  }
  return [screen.getPrimaryDisplay()];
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
    backgroundColor: '#14110c', title: 'SamuelWize Wallpapers', icon: ICON,
    webPreferences: webPrefs(),
  });
  launcherWin.setMenuBarVisibility(false);
  launcherWin.loadFile(LAUNCHER);
  launcherWin.once('ready-to-show', () => { launcherWin.show(); launcherWin.focus(); });
  launcherWin.on('closed', () => { launcherWin = null; });
}

// --- wallpaper (behind the icons) -------------------------------------------
function destroyWallpaper() {
  for (const w of wallpaperWins) {
    if (workerw && w && !w.isDestroyed()) { try { workerw.detach(w); } catch (e) {} }
    if (w && !w.isDestroyed()) { try { w.destroy(); } catch (e) {} }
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
  wallpaperWins.push(win);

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

// Change which display(s) the wallpaper renders on and re-apply the active pack.
function selectDisplay(value) {
  config.targetDisplay = value; // 'all' | <id number> | 'primary'
  saveConfig();
  if (config.activePackId) applyWallpaper(config.activePackId);
  refreshTray();
  if (launcherWin && !launcherWin.isDestroyed()) launcherWin.webContents.send('displays:changed', value);
}

function applyWallpaper(id) {
  const pack = getPack(id);
  if (!pack) { console.warn('[wallpaper] unknown pack:', id); return false; }
  destroyWallpaper();

  const displays = targetDisplays();
  console.log('[wallpaper] applying', id, 'on', displays.length, 'display(s)');
  for (const disp of displays) createWallpaperWindow(pack, disp);

  config.activePackId = id;
  saveConfig();
  if (launcherWin && !launcherWin.isDestroyed()) launcherWin.webContents.send('wallpapers:active-changed', id);
  refreshTray();
  return true;
}

// --- play in a normal window (full input) -----------------------------------
function playInWindow(id) {
  const pack = getPack(id || config.activePackId);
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

// --- tray -------------------------------------------------------------------
function refreshTray() {
  if (!tray) return;
  const packs = getPacks();
  const active = config.activePackId;
  const packItems = packs.length
    ? packs.map((p) => ({ label: p.name, type: 'radio', checked: p.id === active, click: () => applyWallpaper(p.id) }))
    : [{ label: '(no packs found)', enabled: false }];
  const sel = config.targetDisplay || 'primary';
  const displayItems = [
    { label: 'All screens', type: 'radio', checked: sel === 'all', click: () => selectDisplay('all') },
    { label: 'Primary screen', type: 'radio', checked: sel === 'primary', click: () => selectDisplay('primary') },
    { type: 'separator' },
    ...listDisplays().map((d) => ({
      label: d.label + (d.primary ? ' (primary)' : '') + '  ' + d.width + '×' + d.height,
      type: 'radio', checked: sel === d.id, click: () => selectDisplay(d.id),
    })),
  ];
  const menu = Menu.buildFromTemplate([
    { label: 'SamuelWize Wallpapers', enabled: false },
    { type: 'separator' },
    { label: 'Open Gallery…  (Ctrl+Alt+W)', click: openLauncher },
    { label: 'Wallpaper', submenu: packItems },
    { label: 'Screen', submenu: displayItems },
    { type: 'separator' },
    { label: 'Play active in window', enabled: !!active, click: () => playInWindow(active) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setToolTip('SamuelWize Wallpapers');
  tray.setContextMenu(menu);
}

// --- IPC (launcher <-> main) ------------------------------------------------
ipcMain.handle('wallpapers:list', () => getPacks().map((p) => ({
  id: p.id, name: p.name, type: p.type, description: p.description, author: p.author,
  interactive: p.interactive, hasSettings: (p.settings || []).length > 0,
  thumbnail: p.thumbnail ? pathToFileURL(p.thumbnail).href : null,
  preview: p.preview ? pathToFileURL(p.preview).href : null,
  active: p.id === config.activePackId,
})));
ipcMain.handle('wallpapers:getActive', () => config.activePackId || null);
ipcMain.handle('wallpapers:apply', (_e, id) => applyWallpaper(id));
ipcMain.handle('wallpapers:playWindow', (_e, id) => { playInWindow(id); return true; });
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
  if (id === config.activePackId) for (const w of wallpaperWins) pushSetting(w, key, value);
  return true;
});
ipcMain.handle('displays:list', () => ({ displays: listDisplays(), target: config.targetDisplay || 'primary' }));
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

// --- lifecycle --------------------------------------------------------------
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  config = loadConfig();
  try { tray = new Tray(ICON); } catch (e) { tray = null; }
  refreshTray();
  openLauncher();
  if (config.activePackId) applyWallpaper(config.activePackId);
  try { globalShortcut.register('Control+Alt+W', openLauncher); } catch (e) {}
});

app.on('window-all-closed', () => { /* stay alive in the tray */ });
app.on('before-quit', () => {
  quitting = true;
  if (workerw) for (const w of wallpaperWins) { if (w && !w.isDestroyed()) { try { workerw.detach(w); } catch (e) {} } }
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); });
