'use strict';
/* Honest long-form capture for SamuelWize // STREET FORCE: The Golden Road.
   ---------------------------------------------------------------------------
   Companion to capture-cloud-kingdom.js. Same principles, one difference that
   forced a different technique — see LAP DETECTION below.

   THIS SCRIPT DELIBERATELY DOES NOT DRIVE THE GAME.
   It loads the SHIPPED app entry, leaves the game state alone, records one or
   more COMPLETE natural attract cycles, and stops. No stage forcing, no
   teleports, no staging, no HUD tampering.

   LAP DETECTION — why this differs from Cloud Kingdom.
   Golden Road wraps its entire runtime in an IIFE. `game`, `STAGES` and `NS`
   are closure-scoped and CANNOT be read from outside, so the Cloud Kingdom
   trick of polling `G.world` is impossible here.
   The pack does, however, write the live stage name into a DOM element:
       document.getElementById('stageName').textContent = STAGES[game.stage]
   The DOM is global. So we read the rendered stage name — observing what the
   user can actually see, which is arguably the more honest signal anyway.

   Its cycle is TIME-based (`game.stageT > game.cycle`), where Cloud Kingdom's
   was distance-based. Doesn't change the method; laps just tend to be even.

   Captured at TRUE 3840x2160 — 8x the 480x270 canvas, no scaling anywhere in
   the chain. Native capture would render the DOM chrome 8x too prominent; a
   1080p capture would need an upscale. Both were tried and rejected 1 Aug.

   SIZE GATE: Windows clamps windows to the WORK AREA, so a 2160-tall request
   silently became 2100 on a 4K display with a 60px taskbar. 2100/270 = 7.78 —
   a non-integer vertical scale. Set the taskbar to auto-hide. The gate below
   refuses to capture a single frame unless the size is exactly right.

   Usage, from desktop-app/ :
     electron tools/capture-golden-road.js --laps 3 --max-min 20 --audio-on

   Output: .cap/gr_film/f_#####.png  +  .cap/gr_film/_capture-report.json
   Then:   bash tools/build-ambient.sh golden-road
*/
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('high-dpi-support', '1');

const argv = process.argv.slice(2);
const argOf = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };

const W = 3840, H = 2160, FPS = 30;
const LAPS      = parseInt(argOf('--laps', '3'), 10);
const MAX_MIN   = parseFloat(argOf('--max-min', '25'));
const MAX_FRAMES = Math.round(MAX_MIN * 60 * FPS);
const AUDIO_ON  = argv.includes('--audio-on');
const PACK = 'golden-road';

const ENTRY_FILE = path.join(__dirname, '..', 'wallpapers', PACK, 'index.html');
const ENTRY   = 'file://' + ENTRY_FILE.replace(/\\/g, '/');
const PRELOAD = path.join(__dirname, 'preload-capture.js');
const OUT     = path.join(__dirname, '..', '.cap', 'gr_film');
const wait = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(ENTRY_FILE)) { console.error('!! entry not found: ' + ENTRY_FILE); app.exit(1); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const win = new BrowserWindow({
    width: W, height: H, show: false, frame: false, useContentSize: true,
    webPreferences: { preload: PRELOAD, contextIsolation: false, nodeIntegration: false,
                      backgroundThrottling: false, offscreen: false }
  });
  await win.loadURL(ENTRY);
  win.setOpacity(0); win.showInactive();
  await wait(1400);

  // --- HARD SIZE GATE ---------------------------------------------------------
  win.setContentSize(W, H);
  await wait(300);
  const [cw, ch] = win.getContentSize();
  if (cw !== W || ch !== H) {
    console.error(`\n!! SIZE GATE FAILED — asked for ${W}x${H}, got ${cw}x${ch}`);
    console.error(`!! ${H - ch}px short: Windows is clamping to the work area.`);
    console.error(`!! FIX: Settings > Personalisation > Taskbar > Taskbar behaviours >`);
    console.error(`!!      Automatically hide the taskbar. Then re-run.`);
    console.error(`!! Do NOT capture at the clamped size — ${ch}/270 is not an integer.\n`);
    app.exit(2); return;
  }
  console.log(`[gr] size gate OK — ${cw}x${ch} (${cw / 480}x horizontal, ${ch / 270}x vertical)`);

  const js   = code => win.webContents.executeJavaScript(code + ';\n0', true);
  const read = expr => win.webContents.executeJavaScript(expr, true);
  const STEP = 1000 / FPS;
  const step = () => js(`__cap.step(${STEP})`);

  // --- deliver settings exactly as the app does (Lively property contract) ----
  const packJson = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', 'wallpapers', PACK, 'wallpaper.json'), 'utf8'));
  const defaults = {};
  for (const s of packJson.settings || []) {
    if (s.default !== undefined) defaults[s.key] = s.default;
    else if (s.type === 'bool') defaults[s.key] = false;
    else if (s.type === 'int') defaults[s.key] = s.min || 0;
    else if (s.type === 'enum' && s.values && s.values.length) {
      const v0 = s.values[0]; defaults[s.key] = (v0 && v0.value !== undefined) ? v0.value : v0;
    } else defaults[s.key] = '';
  }
  const delivered = Object.assign({}, defaults);
  // stage:0 is the attract auto-cycle — the default, and what we want. Never force a stage.
  if (AUDIO_ON && Object.prototype.hasOwnProperty.call(delivered, 'audio')) delivered.audio = true;
  for (const s of packJson.settings || []) {
    await js(`try{ if(typeof window.livelyPropertyListener==='function'){`
           + ` window.livelyPropertyListener(${JSON.stringify(s.key)}, ${JSON.stringify(delivered[s.key])}); } }catch(e){}`);
  }
  console.log('[gr] settings delivered as the app would:', JSON.stringify(delivered));
  if (AUDIO_ON) console.log('[gr] NOTE: audio forced ON (app default is off) so the on-screen toggle matches the muxed soundtrack');
  if (delivered.stage) console.warn('[gr] WARNING: stage is not 0 — the pack will HOLD one stage instead of cycling');

  await js(`var a=document.getElementById('song-audio'); if(a){ a.muted=true; }`);
  for (let i = 0; i < 30; i++) await step();

  // --- lap detection via the rendered stage name ------------------------------
  const stageName = () => read(`(document.getElementById('stageName')||{}).textContent||''`);
  const startStage = await stageName();
  if (!startStage) { console.error('!! could not read #stageName — the pack markup may have changed'); app.exit(3); return; }
  console.log(`[gr] starting stage: "${startStage}" — recording ${LAPS} lap(s), cap ${MAX_MIN}min`);

  const seen = new Set([startStage]);
  let prev = startStage, lapsDone = 0, n = 0, stageCount = 0;
  const transitions = [];

  while (n < MAX_FRAMES) {
    await step();
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'f_' + String(n).padStart(5, '0') + '.png'), img.toPNG());
    n++;

    if (n % 5 !== 0) continue;                       // stage changes are seconds apart; poll 6x/sec
    const cur = await stageName();
    if (cur && cur !== prev) {
      seen.add(cur); stageCount = Math.max(stageCount, seen.size);
      transitions.push({ frame: n, seconds: +(n / FPS).toFixed(2), from: prev, to: cur,
                         toIndex: [...seen].indexOf(cur) });
      console.log(`[gr] ${prev}  ->  ${cur}   at ${(n / FPS).toFixed(1)}s`);
      prev = cur;
      if (cur === startStage && seen.size >= 2) {
        lapsDone++;
        console.log(`[gr] lap ${lapsDone} complete at ${(n / FPS).toFixed(1)}s (${seen.size} stages seen)`);
        if (lapsDone >= LAPS) break;
        seen.clear(); seen.add(cur);
      }
    }
  }

  const secs = n / FPS;
  // shape kept compatible with build-ambient.sh's chapter printer
  const report = {
    pack: PACK, entry: ENTRY_FILE, capturedAt: new Date().toISOString(),
    nativeSize: `${W}x${H}`, fps: FPS, frames: n, seconds: +secs.toFixed(2),
    runtime: `${Math.floor(secs / 60)}m ${Math.round(secs % 60)}s`,
    laps: lapsDone, worldCount: stageCount, startWorld: startStage, startStageName: startStage,
    transitions,                                   // `to` stays the real stage NAME
    hitSafetyCap: n >= MAX_FRAMES,
    settingsDelivered: delivered, audioForcedOn: AUDIO_ON,
    note: 'Unmodified attract-mode run. No stage forcing, no teleports, no staging. '
        + 'Lap detection reads the rendered #stageName element — the pack is IIFE-scoped, '
        + 'so game state is unreachable from outside. '
        + (AUDIO_ON ? 'Sole deviation from app defaults: audio set true so the on-screen toggle matches the muxed soundtrack.'
                    : 'App defaults verbatim — the sound toggle will read OFF.')
  };
  fs.writeFileSync(path.join(OUT, '_capture-report.json'), JSON.stringify(report, null, 2));

  console.log(`\n[gr] DONE — ${n} frames, ${report.runtime}, ${lapsDone} lap(s), ${stageCount} stages`);
  if (report.hitSafetyCap) console.warn('[gr] !! stopped on the safety cap, not a completed lap. Re-run with a larger --max-min');
  console.log(`[gr] next: bash tools/build-ambient.sh golden-road`);
  app.exit(0);
}

app.whenReady().then(main).catch(e => { console.error(e); app.exit(1); });
