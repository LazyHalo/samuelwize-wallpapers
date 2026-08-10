const { contextBridge, ipcRenderer } = require('electron');

// Bridge for the launcher gallery (and any control UI).
contextBridge.exposeInMainWorld('wallpaperApp', {
  list: () => ipcRenderer.invoke('wallpapers:list'),
  getActive: () => ipcRenderer.invoke('wallpapers:getActive'),
  apply: (id, target) => ipcRenderer.invoke('wallpapers:apply', id, target),
  clearDisplay: (displayId) => ipcRenderer.invoke('wallpapers:clearDisplay', displayId),
  playWindow: (id) => ipcRenderer.invoke('wallpapers:playWindow', id),
  enterPlayMode: (displayId) => ipcRenderer.invoke('playmode:enter', displayId),
  exitPlayMode: () => ipcRenderer.invoke('playmode:exit'),
  togglePlayMode: () => ipcRenderer.invoke('playmode:toggle'),
  getPlayMode: () => ipcRenderer.invoke('playmode:state'),
  getSettings: (id) => ipcRenderer.invoke('wallpapers:getSettings', id),
  setSetting: (id, key, value) => ipcRenderer.invoke('wallpapers:setSetting', id, key, value),
  addImage: () => ipcRenderer.invoke('wallpapers:addImage'),
  setDesktopWallpaper: (id) => ipcRenderer.invoke('wallpapers:setDesktopWallpaper', id),
  listDisplays: () => ipcRenderer.invoke('displays:list'),
  selectDisplay: (value) => ipcRenderer.invoke('displays:select', value),
  getPrefs: () => ipcRenderer.invoke('app:getPrefs'),
  setAutostart: (on) => ipcRenderer.invoke('app:setAutostart', on),
  setAutoPause: (on) => ipcRenderer.invoke('app:setAutoPause', on),
  conflicts: () => ipcRenderer.invoke('app:conflicts'),
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  getBundle: () => ipcRenderer.invoke('store:bundle'),
  checkout: (url) => ipcRenderer.invoke('store:checkout', url),
  isStoreBuild: () => ipcRenderer.invoke('app:isStoreBuild'),
  purchaseStore: (storeId) => ipcRenderer.invoke('store:purchase', storeId),
  activateLicense: (key) => ipcRenderer.invoke('license:activate', key),
  getUpdateStatus: () => ipcRenderer.invoke('app:getUpdateStatus'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),
  restartToUpdate: () => ipcRenderer.invoke('app:restartToUpdate'),
  onUpdateStatus: (cb) => {
    const handler = (_e, s) => cb(s);
    ipcRenderer.on('app:update-status', handler);
    return () => ipcRenderer.removeListener('app:update-status', handler);
  },
  onChanged: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('wallpapers:changed', handler);
    return () => ipcRenderer.removeListener('wallpapers:changed', handler);
  },
});

// Legacy bridge kept for wallpaper packs that listen for tray stage jumps.
// (Proper per-pack settings arrive in P4.)
contextBridge.exposeInMainWorld('streetforce', {
  onStage: (cb) => ipcRenderer.on('stage', (_e, n) => cb(n)),
});
