'use strict';
/* Store-listing screenshot candidates for the 3 new add-on packs
   (fishing-in-hell, goblin-courier, pixel-souls) at 1920x1080.
   Same deterministic virtual-clock approach as the per-pack capture scripts,
   steering each pack to its distinct worlds / action beats so the listing
   shots show variety instead of four frames of the first scene.
   Run:  node_modules/.bin/electron tools/capture-addon-screenshots.js
   Output: .cap/addon_shots/<pack>-<scene>.png  (pick the best 2 per pack
   and copy them to store-screenshots/<pack>-1.png / -2.png) */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('high-dpi-support', '1');

const W = 1920, H = 1080, FPS = 30;
const OUT = path.join(__dirname, '..', '.cap', 'addon_shots');
const PRELOAD = path.join(__dirname, 'preload-capture.js');
const wait = ms => new Promise(r => setTimeout(r, ms));

async function openPack(id) {
  const entry = 'file://' + path.join(__dirname, '..', 'wallpapers', id, 'index.html').replace(/\\/g, '/');
  const win = new BrowserWindow({
    width: W, height: H, show: false, frame: false, useContentSize: true,
    webPreferences: { preload: PRELOAD, contextIsolation: false, nodeIntegration: false, backgroundThrottling: false, offscreen: false }
  });
  try {
    await win.loadURL(entry);
  } catch (e) {
    console.warn('load failed, retrying:', id, e.code || e.message);
    await wait(1000);
    await win.loadURL(entry);   // one retry — first load can abort under teardown pressure
  }
  win.setOpacity(0); win.showInactive();
  await wait(1400);                                                  // real time for the webfont to load
  const js = code => win.webContents.executeJavaScript(code + ';\n0', true);
  const step = () => js(`__cap.step(${1000 / FPS})`);
  const settle = async k => { for (let i = 0; i < k; i++) await step(); };
  const grab = async name => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
    console.log('shot', name);
  };
  return { win, js, step, settle, grab };
}

async function fishingInHell() {
  const { win, js, step, settle, grab } = await openPack('fishing-in-hell');
  await js(`__fish.ui(false)`);
  await settle(20);
  await settle(1800);                                                // ~60s of auto-fishing so the HAUL counter shows a real session
  for (let i = 1; i <= 6; i++) {                                     // one clean shot per infernal sea
    await js(`__fish.sea(${i})`); await settle(90); await step();
    await grab('fishing-in-hell-sea' + i);
  }
  for (const i of [1, 5]) {                                          // creature gallery: one of every species, guaranteed
    await js(`__fish.sea(${i})`); await js(`__fish.demo()`); await settle(40); await step();
    await grab('fishing-in-hell-gallery' + i);
  }
  win.destroy();
}

async function goblinCourier() {
  const { win, js, step, settle, grab } = await openPack('goblin-courier');
  await js(`__courier.ui(false)`);
  await settle(20);
  for (let i = 1; i <= 6; i++) {                                     // ride + deliveries in each colour kingdom
    await js(`__courier.realm(${i})`); await js(`__courier.demo()`); await settle(70); await step();
    await grab('goblin-courier-kingdom' + i);
  }
  win.destroy();
}

async function pixelSouls() {
  const { win, js, settle, grab } = await openPack('pixel-souls');
  const clearToast = () => js(`var t=document.getElementById('toast'); if(t){ t.style.transition='none'; t.style.opacity=0; }`);
  await js(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyR'}))`);   // wipe save -> deterministic
  await settle(20);
  await js(`__souls.ui(false)`);
  for (let i = 1; i <= 6; i++) {                                     // mid-duel against each region's demon boss
    await js(`__souls.grantMem(4)`); await js(`__souls.region(${i})`); await js(`__souls.toBoss()`);
    await settle(60); await clearToast();
    await grab('pixel-souls-demon' + i);
  }
  win.destroy();
}

const JOBS = { 'fishing-in-hell': fishingInHell, 'goblin-courier': goblinCourier, 'pixel-souls': pixelSouls };

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // one pack per process (CAP_ONLY=<id>) — loading a second pack after a window
  // teardown aborts with ERR_FAILED, so the runner invokes this once per pack
  const ids = process.env.CAP_ONLY ? [process.env.CAP_ONLY] : Object.keys(JOBS);
  for (const id of ids) await JOBS[id]();
  console.log('DONE -> ' + OUT);
  app.quit();
}
app.whenReady().then(main).catch(e => { console.error(e); app.quit(); });
