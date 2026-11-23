// Wisp and Dorothy wallpaper runtime: runs kit scenes live as a desktop wallpaper.
//
// The films draw every frame from song time; a wallpaper draws every frame from the clock. A scene is
// `draw(c: SC)` exactly like a film shot, so the kit, the puppets and the creature rigs are reused as-is.
//
// Pacing for a desktop: motion is drawn at STEP_FPS (12, the films' "on twos"); paper boil (the re-cut
// wobble of torn edges) is slowed to BOIL_FPS so the paper breathes instead of fizzing behind icons.

import { DEV, H, W, base, drawGrain, drawVignette, makeSheets, type SC, type Sheets } from '@kit';

export type Scene = { id: string; name: string; draw: (c: SC) => void; /** seconds before auto-cycle moves on */ hold?: number };

const STEP_FPS = 12;
const BOIL_FPS = 1.5; // kit re-cuts paper every 3 steps -> step fed as floor(t * BOIL_FPS * 3)

export function frame(ctx: CanvasRenderingContext2D, S: Sheets, scene: Scene, t: number, width: number, height: number, o: { grain?: boolean } = {}) {
  DEV.s = width / W;
  const tq = Math.floor(t * STEP_FPS) / STEP_FPS;
  const step = Math.floor(t * BOIL_FPS * 3);
  const c: SC = { ctx, S, t, tq, lt: tq, lc: t, k: 0, dur: 1e9, step };
  base(ctx);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#05040a';
  ctx.fillRect(-10, -10, W + 20, H + 20);
  scene.draw(c);
  base(ctx);
  drawVignette(ctx, 0.5);
  if (o.grain !== false) drawGrain(ctx, S, step, 0.5);
}

/** Browser entry: covers the screen, honours the pack settings (scene / audio / volume), dips to dark
 *  between scenes when cycling, and stops drawing (and the music) whenever the desktop is hidden. */
export function run(scenes: Scene[], o: { audio?: string; cycle?: number; maxPx?: number } = {}) {
  const cv = document.createElement('canvas');
  document.body.style.cssText = 'margin:0;background:#05040a;overflow:hidden';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d')!;
  let S: Sheets | null = null;
  const qs = new URLSearchParams(location.search);
  let pick = Number(qs.get('scene') ?? 0); // 0 = auto-cycle
  const per = o.cycle ?? 120; // seconds per scene when cycling
  const maxPx = o.maxPx ?? 2560; // render cap: above this the canvas is upscaled (paper doesn't need 4K pixels)
  // ADAPTIVE QUALITY: if a frame takes too long for 12 fps on this machine, render fewer pixels (the CSS
  // stretch hides it: torn paper survives upscaling far better than pixel art would). Never below 960 wide.
  let q = 1;
  const debug = qs.has('debug');
  const resize = () => {
    // COVER the screen at 16:9 (ultrawide / portrait crop the edges rather than letterbox)
    const sc = Math.max(innerWidth / W, innerHeight / H);
    const cssW = W * sc, cssH = H * sc;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(960, Math.round(Math.min(maxPx, cssW * dpr) * q));
    cv.width = pw;
    cv.height = Math.round((pw * H) / W);
    cv.style.cssText = `position:fixed;left:50%;top:50%;width:${cssW}px;height:${cssH}px;transform:translate(-50%,-50%)`;
    S = makeSheets(cv.width, cv.height);
  };
  resize();
  addEventListener('resize', resize);
  // music: off by default (family convention), looped, paused whenever the wallpaper is hidden
  const song = o.audio ? new Audio(o.audio) : null;
  let soundOn = false;
  if (song) { song.loop = true; song.volume = 0.55; }
  const syncSound = () => {
    if (!song) return;
    if (soundOn && !document.hidden) song.play().catch(() => {});
    else song.pause();
  };
  document.addEventListener('visibilitychange', syncSound);
  (window as any).livelyPropertyListener = (k: string, v: unknown) => {
    if (k === 'scene') pick = Number(v);
    if (k === 'audio') { soundOn = !!v; syncSound(); }
    if (k === 'volume' && song) song.volume = Math.max(0, Math.min(1, Number(v) / 100));
  };
  const t0 = performance.now();
  let last = 0, avg = 0, n = 0;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    if (document.hidden || !S) return;
    if (now - last < 1000 / STEP_FPS - 2) return;
    last = now;
    const t = now / 1000;
    let sc: Scene;
    let dip = 0;
    if (pick > 0 && scenes[pick - 1]) sc = scenes[pick - 1];
    else {
      const e = (now - t0) / 1000;
      sc = scenes[Math.floor(e / per) % scenes.length];
      const u = e % per;
      dip = u < 1.2 ? 1 - u / 1.2 : u > per - 1.2 ? (u - (per - 1.2)) / 1.2 : 0; // dip to dark at each change
    }
    const a = performance.now();
    frame(ctx, S, sc, t, cv.width, cv.height);
    const ms = performance.now() - a;
    avg = avg * 0.9 + ms * 0.1;
    if (++n % 36 === 0) {
      // re-evaluate every 3 s: too slow -> drop a step; lots of headroom -> climb back
      if (avg > 55 && q > 0.5) { q = Math.max(0.5, q - 0.15); resize(); }
      else if (avg < 22 && q < 1) { q = Math.min(1, q + 0.15); resize(); }
    }
    if (debug) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000a'; ctx.fillRect(8, 8, 330, 30); ctx.fillStyle = '#fff'; ctx.font = '16px monospace'; ctx.fillText(`${sc.id}  ${avg.toFixed(1)} ms  ${cv.width}x${cv.height}  q${q.toFixed(2)}`, 16, 29); }
    if (dip > 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(5,4,10,${dip.toFixed(3)})`; ctx.fillRect(0, 0, cv.width, cv.height); }
  };
  requestAnimationFrame(loop);
}
