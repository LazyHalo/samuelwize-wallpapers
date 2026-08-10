'use strict';
/* Capture Store-ready screenshots (1920x1080, well above the 1366x768 minimum)
   for the free packs. Renders each pack in an invisible, non-focused window so
   it animates without disturbing the desktop, then grabs several frames spaced
   out in time so attract-mode has moved to different scenes.
   Run:  node_modules/.bin/electron tools/capture-store-screenshots.js
   Output: store-screenshots/<pack>-<n>.png */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const OUT   = path.join(__dirname, '..', 'store-screenshots');
const W = 1920, H = 1080;
const PACKS = process.env.CAP_PACKS ? process.env.CAP_PACKS.split(',') : ['cloud-kingdom', 'golden-road'];
const SHOTS = 4;       // frames per pack
const BOOT  = 3000;    // ms to let the scene boot + start animating
const GAP   = 6000;    // ms between frames
const wait  = ms => new Promise(r => setTimeout(r, ms));

async function capturePack(id) {
  const entry = 'file://' + path.join(__dirname, '..', 'wallpapers', id, 'index.html').replace(/\\/g, '/');
  const win = new BrowserWindow({
    width: W, height: H, show: false, frame: false,
    webPreferences: { backgroundThrottling: false, offscreen: false }
  });
  try {
    await win.loadURL(entry);
  } catch (e) {
    console.warn('load failed, retrying:', id, e.code || e.message);
    await wait(1000);
    await win.loadURL(entry);   // one retry — first load can abort under teardown pressure
  }
  win.setOpacity(0);     // invisible to the user...
  win.showInactive();    // ...but "shown" so the page animates
  const js = code => win.webContents.executeJavaScript(code, true).catch(() => {});
  // hide any on-screen sound toggle for a clean shot
  await js(`(()=>{ const s=document.getElementById('snd'); if(s) s.style.display='none'; return 1; })()`);
  await wait(BOOT);
  for (let i = 0; i < SHOTS; i++) {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, `${id}-${i + 1}.png`), img.toPNG());
    console.log('shot', id, i + 1);
    if (i < SHOTS - 1) await wait(GAP);
  }
  win.destroy();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const id of PACKS) await capturePack(id);
  console.log('DONE -> ' + OUT);
  app.quit();
}
app.whenReady().then(main).catch(e => { console.error(e); app.quit(); });
