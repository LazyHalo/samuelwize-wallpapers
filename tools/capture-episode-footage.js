'use strict';
/* Clean pack footage for the "Behind the Icons" episodes.
   ---------------------------------------------------------------------------
   WHY THIS EXISTS ALONGSIDE THE OTHER capture-*.js SCRIPTS

   The showcase captures (capture-cloud-kingdom.js and friends) record at
   3840x2160 — 8x the 480x270 canvas — because a showcase video exists so a
   viewer can judge whether they want the wallpaper on their own screen, and
   the honest answer is "capture it at the size they'll see it".

   The episodes need the opposite thing. There the footage is not the video;
   it is a 1440x810 rectangle hanging inside a torn-paper room, and the whole
   device depends on that rectangle being the only exactly-crisp object in a
   frame of soft paper. Reusing 8x footage means scaling it by 0.375 on the
   way in, which resamples every hard 1px edge in the art — the exact failure
   the pixel rules in 00b-VISUAL-SPEC-remotion.md exist to prevent, arriving
   through the back door.

   So: capture at exactly the size it will be shown at. 3x for the normal
   screen, 2x for the wide shots, 6x for S01's over-scanned pan. The browser
   then scales nothing at all and `image-rendering: pixelated` in Screen.tsx
   is a safety net rather than the mechanism.

   ---------------------------------------------------------------------------
   --clean, AND WHY IT IS NOT THE DEFAULT

   The wallpapers draw a HUD and a sound toggle as DOM elements, sized in CSS
   pixels rather than painted into the canvas. The showcase scripts keep them
   because a viewer should see what they are actually buying.

   Most episode shots want them gone: the screen is a window into a world, and
   a mute button floating in the window breaks that in one frame. But not all
   of them — S04 is "a messy real desktop, icons over a running world" and S05
   shows the seam itself, and those shots ARE the product claim. Chrome stays
   on by default so removing it is always a decision someone made.

   ---------------------------------------------------------------------------
   Usage, from desktop-app/ :
     electron tools/capture-episode-footage.js --pack cloud-kingdom --scale 3 --seconds 30 --clean
     electron tools/capture-episode-footage.js --pack fishing-in-hell --scale 2 --seconds 20
     electron tools/capture-episode-footage.js --pack pixel-souls --scale 6 --seconds 15 --clean

   Output: .cap/ep_<pack>_<scale>x/f_#####.png + _capture-report.json
   Then:   node ../blog-vlog/episodes/tools/encode-footage.mjs <pack>_<scale>x <name>
*/
const {app, BrowserWindow} = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('high-dpi-support', '1');

const argv = process.argv.slice(2);
const argOf = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};

const PACK = argOf('--pack', 'cloud-kingdom');
// Nine of the packs expose a `world` setting, and it is the difference between waiting out a
// natural cycle and asking for the world you want. The episode needs specific worlds — six
// different palettes carrying the same warm light, a snow village next to a lava cavern —
// so the showcase scripts' "never touch G, record one honest lap" rule does not apply here.
// This is illustration, not a demonstration of default behaviour, and a world index is a
// setting a user can pick anyway.
const WORLD = argOf('--world', null);
const SCALE = parseInt(argOf('--scale', '3'), 10);
const SECONDS = parseFloat(argOf('--seconds', '30'));
const CLEAN = argv.includes('--clean');
const AUDIO_ON = argv.includes('--audio-on');
const FPS = 30;

// 🔴 The whole point of the script. 480x270 is the canvas every pack is authored at; the
// legal episode sizes are integer multiples of it and nothing else. 2.5x looks fine in a
// still and crawls the moment anything moves.
const LEGAL = [2, 3, 4, 6];
if (!LEGAL.includes(SCALE)) {
  console.error(`!! --scale ${SCALE} is not legal. Integer multiples of 480x270 only: ${LEGAL.join(', ')}`);
  console.error(`!! see 00b-VISUAL-SPEC-remotion.md §2`);
  app.exit(2);
}
const W = 480 * SCALE;
const H = 270 * SCALE;
const FRAMES = Math.round(SECONDS * FPS);

const PACK_DIR = path.join(__dirname, '..', 'wallpapers', PACK);
const ENTRY_FILE = path.join(PACK_DIR, 'index.html');
const ENTRY = 'file://' + ENTRY_FILE.replace(/\\/g, '/');
const PRELOAD = path.join(__dirname, 'preload-capture.js');
const TAG = `${PACK}_${SCALE}x` + (WORLD !== null ? `_w${WORLD}` : '');
const OUT = path.join(__dirname, '..', '.cap', `ep_${TAG}`);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(ENTRY_FILE)) {
    console.error('!! entry not found: ' + ENTRY_FILE);
    app.exit(1);
    return;
  }
  fs.rmSync(OUT, {recursive: true, force: true});
  fs.mkdirSync(OUT, {recursive: true});

  const win = new BrowserWindow({
    width: W,
    height: H,
    show: false,
    frame: false,
    useContentSize: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: false,
      nodeIntegration: false,
      backgroundThrottling: false,
      offscreen: false,
    },
  });
  await win.loadURL(ENTRY);
  win.setOpacity(0);
  win.showInactive();
  await wait(1400);

  // --- HARD SIZE GATE ---------------------------------------------------------
  // Windows clamps windows to the WORK AREA, not the screen. A 2880x1620 request
  // silently becomes 2880x1560 with a taskbar showing, and 1560/270 = 5.78 — a
  // non-integer vertical scale, i.e. exactly the wobble this script exists to
  // avoid, and not even 16:9. Never capture a frame without proving the size.
  win.setContentSize(W, H);
  await wait(300);
  const [cw, ch] = win.getContentSize();
  if (cw !== W || ch !== H) {
    console.error(`\n!! SIZE GATE FAILED — asked for ${W}x${H}, got ${cw}x${ch}`);
    console.error(`!! ${H - ch}px short: Windows is clamping to the work area.`);
    console.error(`!! FIX: set the taskbar to auto-hide, then re-run.`);
    console.error(`!! Do NOT capture at the clamped size — ${ch}/270 is not an integer.\n`);
    app.exit(2);
    return;
  }
  console.log(`[ep] size gate OK — ${cw}x${ch} (${cw / 480}x, ${ch / 270}x)`);

  const js = (code) => win.webContents.executeJavaScript(code + ';\n0', true);

  // --- deliver the pack's settings exactly as the app does --------------------
  // main.js: settingDefaults() -> pushSetting() via window.livelyPropertyListener.
  // A bare file load does not get them, so the pack would fall back to internal
  // defaults and could show a different HUD state than a real user sees.
  const packJson = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'wallpaper.json'), 'utf8'));
  const delivered = {};
  for (const s of packJson.settings || []) {
    if (s.default !== undefined) delivered[s.key] = s.default;
    else if (s.type === 'bool') delivered[s.key] = false;
    else if (s.type === 'int') delivered[s.key] = s.min || 0;
    else if (s.type === 'enum' && s.values && s.values.length) {
      const v0 = s.values[0];
      delivered[s.key] = v0 && v0.value !== undefined ? v0.value : v0;
    } else delivered[s.key] = '';
  }
  if (AUDIO_ON && Object.prototype.hasOwnProperty.call(delivered, 'audio')) delivered.audio = true;

  // --clean has to work at the SETTINGS layer too, not just the DOM.
  // Hiding DOM chrome left a HUD bar in the corner of the first episode capture, because
  // some packs paint their HUD into the canvas rather than laying it over as an element.
  // No amount of display:none reaches that; the pack has to be told not to draw it.
  if (CLEAN) {
    for (const key of ['hud', 'titlecard']) {
      if (Object.prototype.hasOwnProperty.call(delivered, key)) delivered[key] = false;
    }
  }

  if (WORLD !== null) {
    if (!Object.prototype.hasOwnProperty.call(delivered, 'world')) {
      console.error(`!! --world given but ${PACK} has no world setting. Capture longer and let it cycle.`);
      app.exit(2);
      return;
    }
    delivered.world = parseInt(WORLD, 10);
  }

  for (const s of packJson.settings || []) {
    await js(
      `try{ if(typeof window.livelyPropertyListener==='function'){` +
        ` window.livelyPropertyListener(${JSON.stringify(s.key)}, ${JSON.stringify(delivered[s.key])}); } }catch(e){}`
    );
  }
  console.log('[ep] settings delivered as the app would:', JSON.stringify(delivered));

  // --eval "<js>" — put the pack into a STATE a real player can reach, before recording.
  // Added for EP02's S05: the Museum hub shows Wisp as a guide beside the next unrestored
  // painting, and the series rule is that he never appears inside pack footage before the
  // reveal. With all six paintings restored — the state the game ends in — there is no guide.
  // Use it for reachable states only; it is not a way to change how a pack draws.
  const EVAL = argOf('--eval', null);
  if (EVAL) {
    await js(EVAL);
    console.log('[ep] --eval applied:', EVAL);
  }

  // Mute the element only, so nothing plays while the virtual clock is stepped.
  await js(`var a=document.getElementById('song-audio'); if(a){ a.muted=true; }`);

  if (CLEAN) {
    // Hide DOM chrome only. The canvas is untouched — this removes the overlay, it
    // does not restyle the art. Anything that is not a canvas and not a wrapper of
    // one goes; that is broader than naming specific ids, and it survives a pack
    // that names its HUD something new.
    await js(`
      (function(){
        var keep = new Set();
        document.querySelectorAll('canvas').forEach(function(c){
          for (var n=c; n && n!==document.documentElement; n=n.parentElement) keep.add(n);
        });
        document.querySelectorAll('body *').forEach(function(el){
          if (!keep.has(el) && el.tagName !== 'CANVAS') el.style.setProperty('display','none','important');
        });
        document.body.style.background = '#000';
        document.body.style.overflow = 'hidden';
      })();
    `);
    // Second class of chrome, and the one that survives everything above: text drawn INTO
    // the canvas with ctx.fillText. six-gates-of-doom paints "WAVE 1 / 3" every frame and
    // announces each wave; spectrum-of-shadows paints its clue cards — "THE DEBT LEDGER",
    // "THE SHIP'S MANIFEST" — over the picture. Neither is a DOM element, so display:none
    // cannot reach them and `hud:false` does not cover them: that flag toggles a body class
    // which only hides `.hud` divs.
    //
    // On this screen that text is actively wrong. S08 is one light, held longer than
    // comfortable, and S10 is "no movement" — a story card sliding in is the loudest thing
    // in a shot whose whole point is stillness. The episode is also a lore film about a
    // WORDLESS light, so words in the window fight it.
    //
    // Blunt on purpose. Nothing in these packs draws art with fillText — the art is rects
    // and sprites — so this removes captions and nothing else.
    await js(`
      (function(){
        var p = CanvasRenderingContext2D.prototype;
        p.fillText = function(){};
        p.strokeText = function(){};
      })();
    `);
    console.log('[ep] --clean: DOM chrome hidden, canvas text suppressed, art untouched');
  }

  const STEP = 1000 / FPS;
  const step = () => js(`__cap.step(${STEP})`);
  for (let i = 0; i < 30; i++) await step(); // warm the renderer, then start clean

  console.log(`[ep] recording ${FRAMES} frames (${SECONDS}s) of ${PACK} at ${W}x${H}`);
  for (let n = 0; n < FRAMES; n++) {
    await step();
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'f_' + String(n).padStart(5, '0') + '.png'), img.toPNG());
    if (n % 150 === 0) console.log(`[ep]   ${n}/${FRAMES}`);
  }

  fs.writeFileSync(
    path.join(OUT, '_capture-report.json'),
    JSON.stringify(
      {
        pack: PACK,
        entry: ENTRY_FILE,
        capturedAt: new Date().toISOString(),
        size: `${W}x${H}`,
        scale: `${SCALE}x of 480x270`,
        fps: FPS,
        frames: FRAMES,
        seconds: SECONDS,
        clean: CLEAN,
        settingsDelivered: delivered,
        audioForcedOn: AUDIO_ON,
        note:
          'Captured at the exact size it is displayed at in the episode, so nothing is ' +
          'resampled between here and the finished frame.',
      },
      null,
      2
    )
  );

  console.log(`\n[ep] DONE — ${FRAMES} frames in ${OUT}`);
  console.log(`[ep] next: node ../blog-vlog/episodes/tools/encode-footage.mjs ${TAG} <name>`);
  app.exit(0);
}

app.whenReady().then(main).catch((e) => {
  console.error(e);
  app.exit(1);
});
