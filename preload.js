const { contextBridge, ipcRenderer } = require('electron');

// Bridge for the launcher gallery (and any control UI).
contextBridge.exposeInMainWorld('wallpaperApp', {
  list: () => ipcRenderer.invoke('wallpapers:list'),
  getActive: () => ipcRenderer.invoke('wallpapers:getActive'),
  apply: (id) => ipcRenderer.invoke('wallpapers:apply', id),
  playWindow: (id) => ipcRenderer.invoke('wallpapers:playWindow', id),
  getSettings: (id) => ipcRenderer.invoke('wallpapers:getSettings', id),
  setSetting: (id, key, value) => ipcRenderer.invoke('wallpapers:setSetting', id, key, value),
  addImage: () => ipcRenderer.invoke('wallpapers:addImage'),
  setDesktopWallpaper: (id) => ipcRenderer.invoke('wallpapers:setDesktopWallpaper', id),
  listDisplays: () => ipcRenderer.invoke('displays:list'),
  selectDisplay: (value) => ipcRenderer.invoke('displays:select', value),
  onActiveChanged: (cb) => {
    const handler = (_e, id) => cb(id);
    ipcRenderer.on('wallpapers:active-changed', handler);
    return () => ipcRenderer.removeListener('wallpapers:active-changed', handler);
  },
});

// Legacy bridge kept for wallpaper packs that listen for tray stage jumps.
// (Proper per-pack settings arrive in P4.)
contextBridge.exposeInMainWorld('streetforce', {
  onStage: (cb) => ipcRenderer.on('stage', (_e, n) => cb(n)),
});
