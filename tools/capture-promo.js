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
// SCENE_API=wp -> switch scenes via window.__wp.setWorld(n) instead of a Digit keypress.
// Ambient packs (floating-world) have NO keydown handler at all — the default key
// dispatch is a silent no-op there, so the capture just records the pack's own
// auto-cycle and every clip comes out labelled with the wrong world. Opt-in, because
// pixel-souls/pixel-souls-3d expose setWorld AND handle keys, and must keep using keys.
const SCENE_API = (process.env.SCENE_API || 'key').toLowerCase();
// ROLL="<world>:<secs>[,<world>:<secs>…]" -> after the locked tour, append "rolling"
// segments to the same master: lock to <world>, then release to auto-cycle and film the
// pack's OWN cross-fade into the next world. The locked tour hard-cuts between scenes
// (setWorld cancels any in-flight transition), so the drift between worlds — the thing
// the pack is actually sold on — never appears in it otherwise.
// ROLL_PRIME is page-context JS run at the instant of release, for skipping a long idle
// dwell. floating-world holds 20s then fades over 2.4s, so ROLL_PRIME='holdT=18.5' cues
// the fade 1.5s in. The transition filmed is entirely the pack's own; only the wait is cut.
const ROLL = (process.env.ROLL || '').trim();
const ROLL_PRIME = process.env.ROLL_PRIME || '';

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
  const scene = s => js(SCENE_API === 'wp'
    ? `(function(){
         if (!window.__wp || typeof window.__wp.setWorld !== 'function')
           throw new Error('SCENE_API=wp but pack exposes no __wp.setWorld');
         window.__wp.setWorld(${s});
       })(); void 0`
    : `window.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit${s}'}))`);
  // Assert the switch actually took, rather than silently touring one world six times.
  const assertScene = async s => {
    if (SCENE_API !== 'wp') return;
    // CFG is a top-level `const`, so it's a lexical global and NOT a window property —
    // window.CFG is undefined. Read the bare binding.
    const got = await js(`(typeof CFG !== 'undefined' ? CFG.world : null)`);
    if (got !== s) throw new Error(`scene ${s} requested but CFG.world=${got}`);
  };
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
      await assertScene(s);
      await run(150);               // 5s gameplay per scene
      console.log('scene ' + s + ' done, frames=' + n);
    }

    // rolling segments, appended after the locked tour so one master serves both
    for (const seg of ROLL.split(',').filter(Boolean)) {
      const [w, secs] = seg.split(':').map(Number);
      if (!(w >= 1 && w <= 6) || !(secs > 0)) throw new Error(`bad ROLL segment: "${seg}"`);
      await scene(w);
      for (let i = 0; i < 8; i++) await js(`__cap.step(${STEP})`); // settle onto the start world
      await assertScene(w);
      // release the lock -> pack resumes its own auto-cycle and transitions on its own clock
      await js(SCENE_API === 'wp'
        ? `window.__wp.setWorld(0); void 0`
        : `window.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit0'}))`);
      if (ROLL_PRIME) await js('(function(){' + ROLL_PRIME + '})(); void 0');
      await run(Math.round(secs * CFG.fps));
      console.log('roll from world ' + w + ' done (' + secs + 's), frames=' + n);
    }
  }

  console.log('FRAMES=' + n);
  await wait(150);
  app.quit();
}

app.whenReady().then(main).catch(e => { console.error(e); app.exit(1); });
