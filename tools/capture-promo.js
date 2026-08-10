'use strict';
/* Generic deterministic promo capture for any 6-scene SamuelWize wallpaper pack.
   Loads <pack>/index.html in an invisible-but-rendering Electron window with the
   virtual-clock preload, hides dev UI, tours the 6 scenes frame-by-frame, grabs each.
   The fixed 480x270 pixel buffer is CSS-upscaled to the window size (pixelated, crisp).

   Usage:
     electron tools/capture-promo.js <pack> [mode]
       <pack>  folder name under wallpapers/  (e.g. golden-road, cloud-kingdom)
       mode    video (default) -> .cap/<pack>/video/f_####.png  1920x1080 @30fps, 4s title + 6x5s tour
               gif             -> .cap/<pack>/gif/f_####.png      480x270   @20fps, single-scene loop

   ffmpeg then frames each master into 16:9 / 1:1 / 9:16 deliverables and scores them. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('high-dpi-support', '1');

const PACK_ID = (process.argv[2] || 'golden-road').toLowerCase();
const MODE = (process.argv[3] || 'video').toLowerCase();
const PACK = path.join(__dirname, '..', 'wallpapers', PACK_ID);
const ENTRY = 'file://' + path.join(PACK, 'index.html').replace(/\\/g, '/');
const PRELOAD = path.join(__dirname, 'preload-capture.js');
const GIF_SCENE = parseInt(process.env.SCENE || '1', 10); // 1-6, which scene the gif loops

const CFG = MODE === 'gif'
  ? { W: 480, H: 270, fps: 20, dir: 'gif' }
  : { W: 1920, H: 1080, fps: 30, dir: 'video' };

const OUT = path.join(__dirname, '..', '.cap', PACK_ID, CFG.dir);
const wait = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const win = new BrowserWindow({
    width: CFG.W, height: CFG.H, show: false, frame: false, useContentSize: true,
    webPreferences: {
      preload: PRELOAD, contextIsolation: false, nodeIntegration: false,
      backgroundThrottling: false, offscreen: false
    }
  });
  await win.loadURL(ENTRY);
  win.setOpacity(0);
  win.showInactive();
  await wait(400);

  const js = code => win.webContents.executeJavaScript(code, true);
  const STEP = 1000 / CFG.fps;
  let n = 0;

  // hide dev-only chrome (button bar, REC dot, sound toggle) so footage is clean
  await js(`(function(){var s=document.createElement('style');
    s.textContent='#bar,#recDot,#snd{display:none!important}';
    document.head.appendChild(s);})()`);

  // HIDE_HINTS=1 -> strip canvas-drawn wallpaper/autopilot help text (FPS packs draw it
  // via ctx.fillText, so CSS can't touch it). Patch fillText to drop those specific lines.
  if (process.env.HIDE_HINTS) {
    await js(`(function(){var C=CanvasRenderingContext2D.prototype,f=C.fillText;
      C.fillText=function(t){ if(typeof t==='string' && (t.indexOf('CTRL + ALT + P')>=0
        || t.indexOf('SAM ON AUTOPILOT')>=0 || t.indexOf('EXIT TO WALLPAPER')>=0
        || t.indexOf('LOCKED ENVIRONMENT')>=0)) return; return f.apply(this,arguments); };})()`);
  }
  // EXEC=<js> -> run arbitrary page-context JS after load (generic per-pack hook).
  // Wrapped in an IIFE returning void so a non-serializable result (e.g. a function
  // assignment) can't break the executeJavaScript IPC clone.
  if (process.env.EXEC) await js('(function(){' + process.env.EXEC + '})(); void 0');

  const grab = async () => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'f_' + String(n++).padStart(4, '0') + '.png'), img.toPNG());
  };
  const run = async (frames) => {
    for (let i = 0; i < frames; i++) { await js(`__cap.step(${STEP})`); await grab(); }
  };
  const scene = s => js(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit${s}'}))`);
  // title card (#center) exists on most packs; fade it via opacity, ignore if absent
  const setCenter = o => js(`(function(){var c=document.getElementById('center'); if(c) c.style.opacity=${o};})()`);

  // warm a few steps so scenes/particles populate before first frame
  for (let i = 0; i < 30; i++) await js(`__cap.step(${STEP})`);

  if (MODE === 'gif') {
    await scene(GIF_SCENE); setCenter(0);
    for (let i = 0; i < 24; i++) await js(`__cap.step(${STEP})`); // settle
    await run(100); // ~5s loop @20fps
  } else {
    // master tour: 4s branded title card on scene 1, then 5s per scene x6
    await scene(1);
    setCenter(1);
    await run(120);                 // 4s title card (packs with a canvas title screen show it here)
    setCenter(0);
    await js('typeof __skipTitle==="function" && __skipTitle()');   // fly past any intro title state
    for (let s = 1; s <= 6; s++) {
      await scene(s);
      for (let i = 0; i < 8; i++) await js(`__cap.step(${STEP})`); // settle transition
      await run(150);               // 5s gameplay per scene
      console.log('scene ' + s + ' done, frames=' + n);
    }
  }

  console.log('FRAMES=' + n);
  await wait(150);
  app.quit();
}

app.whenReady().then(main).catch(e => { console.error(e); app.exit(1); });
