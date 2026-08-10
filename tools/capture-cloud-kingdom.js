'use strict';
/* Honest long-form capture for SamuelWize // The Cloud Kingdom.
   ---------------------------------------------------------------------------
   THIS SCRIPT DELIBERATELY DOES NOT DRIVE THE GAME.

   The other capture-*.js scripts stage their footage — capture-last-light.js
   forces scene changes at computed frame boundaries, weights the finale for
   screen time, and pre-arms the player "so the footage has consistent gunplay".
   That is right for a scored showcase cut to a song. It is wrong here.

   This capture exists to show a viewer EXACTLY what the wallpaper does on their
   desktop after they install it and walk away. So:
     - it loads the SHIPPED app entry (wallpapers/cloud-kingdom/index.html),
       not the standalone arcade build
     - it leaves G untouched. No world forcing, no teleports, no arming, no
       HUD tampering, no weighting. It only READS G.world to know when a lap
       is done
     - it records one COMPLETE natural cycle of all six worlds and stops.
       World transitions in this pack are distance-based (G.dist >= world.len),
       so the runtime is whatever the pack takes. That number is the answer to
       "how long should the video be" — do not pad it and do not cut it short

   Captured at TRUE 3840x2160. There is no scaling anywhere in the chain.

   Why not native 480x270 (the first attempt, wrong): the HUD and sound toggle
   are DOM elements sized in CSS pixels, NOT drawn into the canvas. In a
   480x270 window a 24px control eats 5% of the frame; on a 3840-wide desktop
   it is 0.6%. Native capture renders the art perfectly and every overlay eight
   times too big.

   Why not 1080p-then-upscale (the second attempt, also wrong): it's faithful
   enough and much cheaper, but "cheaper" is the wrong axis. This video exists
   so a viewer can judge whether they want the wallpaper on their own screen.
   Capture it at the size they'll see it and scale nothing.

   3840x2160 is exactly 8x the 480x270 canvas, so `image-rendering: pixelated`
   does lossless nearest-neighbour on the art, and the DOM chrome lands at true
   proportion. Expect ~0.3-1MB per PNG; a 9-minute run is roughly 5-13GB of
   scratch, which clears on the next run.

   SETTINGS FIDELITY: the app delivers pack settings via the Lively convention
   (`window.livelyPropertyListener(key, value)`), merged from wallpaper.json
   defaults — see settingDefaults()/pushAllSettings() in main.js. A bare file
   load does NOT get them, so the pack would fall back to its internal defaults
   and could show a different HUD/scanline/audio state than a real user sees.
   This script reproduces that delivery exactly.

   Usage, from desktop-app/ :
     electron tools/capture-cloud-kingdom.js
     electron tools/capture-cloud-kingdom.js --max-min 40     (safety cap)
     electron tools/capture-cloud-kingdom.js --laps 2         (two full cycles)

   Output: .cap/ck_film/f_#####.png  +  .cap/ck_film/_capture-report.json
   Then:   bash tools/build-ambient.sh cloud-kingdom
*/
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('high-dpi-support', '1');

const argv = process.argv.slice(2);
const argOf = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};

const W = 3840, H = 2160, FPS = 30;      // 8x the 480x270 canvas, no scaling anywhere — see header
const LAPS    = parseInt(argOf('--laps', '1'), 10);
const MAX_MIN = parseFloat(argOf('--max-min', '45'));          // hard safety stop
const MAX_FRAMES = Math.round(MAX_MIN * 60 * FPS);

const ENTRY_FILE = path.join(__dirname, '..', 'wallpapers', 'cloud-kingdom', 'index.html');
const ENTRY   = 'file://' + ENTRY_FILE.replace(/\\/g, '/');
const PRELOAD = path.join(__dirname, 'preload-capture.js');
const OUT     = path.join(__dirname, '..', '.cap', 'ck_film');

const wait = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(ENTRY_FILE)) { console.error('!! entry not found: ' + ENTRY_FILE); app.exit(1); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const win = new BrowserWindow({
    width: W, height: H, show: false, frame: false, useContentSize: true,
    webPreferences: {
      preload: PRELOAD, contextIsolation: false, nodeIntegration: false,
      backgroundThrottling: false, offscreen: false
    }
  });
  await win.loadURL(ENTRY);
  win.setOpacity(0); win.showInactive();
  await wait(1400);                                            // real time for webfonts

  // --- HARD SIZE GATE ---------------------------------------------------------
  // Windows clamps windows to the WORK AREA, not the screen, so a 3840x2160
  // request silently became 3840x2100 on a 4K display with a 60px taskbar
  // (1 Aug 2026). 2100/270 = 7.78 — a NON-INTEGER vertical scale, i.e. exactly
  // the pixel wobble this pipeline exists to avoid, and not even 16:9.
  // Never capture a frame without proving the size first.
  win.setContentSize(W, H);
  await wait(300);
  const [cw, ch] = win.getContentSize();
  if (cw !== W || ch !== H) {
    console.error(`\n!! SIZE GATE FAILED — asked for ${W}x${H}, got ${cw}x${ch}`);
    console.error(`!! ${H - ch}px short: Windows is clamping to the work area.`);
    console.error(`!! FIX: set the taskbar to auto-hide (Settings > Personalisation >`);
    console.error(`!!      Taskbar > Taskbar behaviours > Automatically hide), then re-run.`);
    console.error(`!! Do NOT capture at the clamped size — ${ch}/270 is not an integer.\n`);
    app.exit(2); return;
  }
  console.log(`[ck] size gate OK — ${cw}x${ch} (${cw / 480}x horizontal, ${ch / 270}x vertical)`);

  const js = code => win.webContents.executeJavaScript(code + ';\n0', true);
  const read = expr => win.webContents.executeJavaScript(expr, true);
  const STEP = 1000 / FPS;
  const step = () => js(`__cap.step(${STEP})`);

  // --- deliver the pack's settings exactly as the app does --------------------
  // main.js: settingDefaults() -> pushSetting() via window.livelyPropertyListener.
  // Without this the pack falls back to its own internal defaults, which are not
  // necessarily the state a user sees. Mirrored here rather than guessed.
  const packJson = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', 'wallpapers', 'cloud-kingdom', 'wallpaper.json'), 'utf8'));
  const defaults = {};
  for (const s of packJson.settings || []) {
    if (s.default !== undefined) defaults[s.key] = s.default;
    else if (s.type === 'bool') defaults[s.key] = false;
    else if (s.type === 'int') defaults[s.key] = s.min || 0;
    else if (s.type === 'enum' && s.values && s.values.length) {
      const v0 = s.values[0];
      defaults[s.key] = (v0 && v0.value !== undefined) ? v0.value : v0;
    } else defaults[s.key] = '';
  }
  // --audio-on: the ONE deliberate deviation, and it must be deliberate.
  // The pack ships with audio:false, so a straight default capture shows the
  // sound toggle reading OFF — while the encode lays the pack's soundtrack over
  // the top. That contradiction is more misleading than the deviation. Turning
  // it on is a state any user reaches with one click, so the frames match the
  // track. Recorded in the capture report either way; never applied silently.
  const AUDIO_ON = argv.includes('--audio-on');
  const delivered = Object.assign({}, defaults);
  if (AUDIO_ON && Object.prototype.hasOwnProperty.call(delivered, 'audio')) delivered.audio = true;

  for (const s of packJson.settings || []) {
    await js(`try{ if(typeof window.livelyPropertyListener==='function'){`
           + ` window.livelyPropertyListener(${JSON.stringify(s.key)}, ${JSON.stringify(delivered[s.key])}); } }catch(e){}`);
  }
  console.log('[ck] settings delivered as the app would:', JSON.stringify(delivered));
  if (AUDIO_ON) console.log('[ck] NOTE: audio forced ON (app default is off) so the on-screen toggle matches the muxed soundtrack');

  // Mute the element only so nothing tries to play while the virtual clock is
  // stepped. The song is muxed at encode time from the pack's own file, so it is
  // sample-accurate. Nothing else about the running pack is altered.
  await js(`var a=document.getElementById('song-audio'); if(a){ a.muted=true; }`);

  for (let i = 0; i < 30; i++) await step();                   // warm the renderer, then start clean

  const worldCount = await read(`WORLDS.length`);
  const startWorld = await read(`G.world`);
  const mode       = await read(`G.mode`);
  console.log(`[ck] worlds=${worldCount} startWorld=${startWorld} mode=${mode} — recording ${LAPS} lap(s), cap ${MAX_MIN}min`);
  if (mode !== 'attract') console.warn('[ck] WARNING: pack is not in attract mode — footage will not represent default behaviour');

  const seen = new Set([startWorld]);
  let prevWorld = startWorld, lapsDone = 0, n = 0;
  const transitions = [];

  while (n < MAX_FRAMES) {
    await step();
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'f_' + String(n).padStart(5, '0') + '.png'), img.toPNG());
    n++;

    const w = await read(`G.world`);
    if (w !== prevWorld) {
      transitions.push({ frame: n, seconds: +(n / FPS).toFixed(2), from: prevWorld, to: w });
      console.log(`[ck] world ${prevWorld} -> ${w} at ${(n / FPS).toFixed(1)}s (frame ${n})`);
      prevWorld = w;
      seen.add(w);
      // a lap completes when every world has been seen AND we are back at the start
      if (seen.size >= worldCount && w === startWorld) {
        lapsDone++;
        console.log(`[ck] lap ${lapsDone} complete at ${(n / FPS).toFixed(1)}s`);
        if (lapsDone >= LAPS) break;
        seen.clear(); seen.add(w);
      }
    }
  }

  const secs = n / FPS;
  const report = {
    pack: 'cloud-kingdom',
    entry: ENTRY_FILE,
    capturedAt: new Date().toISOString(),
    nativeSize: `${W}x${H}`, fps: FPS,
    frames: n, seconds: +secs.toFixed(2),
    runtime: `${Math.floor(secs / 60)}m ${Math.round(secs % 60)}s`,
    laps: lapsDone, worldCount, startWorld, transitions,
    hitSafetyCap: n >= MAX_FRAMES,
    settingsDelivered: delivered,
    audioForcedOn: AUDIO_ON,
    note: 'Unmodified attract-mode run. No world forcing, no teleports, no staging. '
        + (AUDIO_ON ? 'Sole deviation from app defaults: audio set true so the on-screen toggle matches the muxed soundtrack.'
                    : 'App defaults used verbatim — note the sound toggle will read OFF.')
  };
  fs.writeFileSync(path.join(OUT, '_capture-report.json'), JSON.stringify(report, null, 2));

  console.log(`\n[ck] DONE — ${n} frames, ${report.runtime}, ${lapsDone} lap(s)`);
  if (report.hitSafetyCap) console.warn('[ck] !! stopped on the safety cap, not a completed lap. Re-run with a larger --max-min');
  console.log(`[ck] next: bash tools/build-ambient.sh cloud-kingdom`);
  app.exit(0);
}

app.whenReady().then(main).catch(e => { console.error(e); app.exit(1); });
