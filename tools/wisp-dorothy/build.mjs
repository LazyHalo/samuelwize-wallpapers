// Build a Wisp and Dorothy wallpaper pack from its scene source, and (optionally) render sample stills.
//
//   node tools/wisp-dorothy/build.mjs "<Pack folder>"              -> desktop-app/wallpapers/<slug>/index.html
//   node tools/wisp-dorothy/build.mjs "<Pack folder>" --stills      -> also "<Pack folder>/samples/*.png"
//
// The pack folder (e.g. "The Wolf Under the Mountain") holds wallpaper-src/pack.json + scenes.ts.
// Imports available to scenes:  '@kit' (the series kit), '@ep' (the episode's src: creatures, sets),
// '@rt' (this runtime). Nothing is copied: the wallpaper is bundled from the same code as the films.
//
// Needs esbuild (npm i -D esbuild). Stills also need @napi-rs/canvas.
// WD_ROOT can point at the "Wisp and Dorothy" folder if it isn't found automatically.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..', '..');
const project = path.resolve(desktop, '..');
const req = createRequire(path.join(process.cwd(), 'x.js'));
const esbuild = req('esbuild');

const packArg = process.argv[2];
if (!packArg) throw new Error('usage: build.mjs "<Pack folder>" [--stills]');
const packDir = path.resolve(project, packArg);
const src = path.join(packDir, 'wallpaper-src');
const cfg = JSON.parse(fs.readFileSync(path.join(src, 'pack.json'), 'utf8'));

const wdCandidates = [process.env.WD_ROOT, path.resolve(project, '..', 'Wisp and Dorothy'), path.resolve(project, '..', '..', 'Wisp and Dorothy')].filter(Boolean);
const WD = wdCandidates.find((d) => fs.existsSync(path.join(d, 'kit', 'src', 'index.ts')));
if (!WD) throw new Error('Wisp and Dorothy folder not found; set WD_ROOT');
const alias = {
  '@kit': path.join(WD, 'kit', 'src', 'index.ts'),
  '@ep': path.join(WD, cfg.episode),
  '@rt': path.join(here, 'runtime.ts'),
};
const common = { bundle: true, alias, absWorkingDir: src, logLevel: 'warning', target: 'es2022', legalComments: 'none' };

// 1) the pack page
const web = await esbuild.build({
  ...common,
  stdin: { contents: `import { SCENES } from './scenes'; import { run } from '@rt'; run(SCENES, ${JSON.stringify(cfg.run ?? {})});`, resolveDir: src, loader: 'ts' },
  format: 'iife', platform: 'browser', minify: true, write: false,
});
const out = path.join(desktop, 'wallpapers', cfg.slug);
fs.mkdirSync(out, { recursive: true });
const html = `<!doctype html><html><head><meta charset="utf-8"><title>${cfg.name}</title>
<meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<script>${web.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script></body></html>`;
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log('wrote', path.relative(project, path.join(out, 'index.html')), (html.length / 1024).toFixed(0) + ' KB');

// 2) sample stills
if (process.argv.includes('--stills') || process.env.VIDEO || process.env.TIME) {
  const nodeB = await esbuild.build({
    ...common,
    stdin: { contents: `export { SCENES } from './scenes'; export { frame } from '@rt'; export { makeSheets } from '@kit';`, resolveDir: src, loader: 'ts' },
    format: 'cjs', platform: 'node', write: false,
  });
  const { createCanvas, Path2D, DOMMatrix } = req('@napi-rs/canvas');
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  globalThis.Path2D = Path2D;
  globalThis.DOMMatrix = DOMMatrix;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', nodeB.outputFiles[0].text)(mod, mod.exports, req);
  const { SCENES, frame, makeSheets } = mod.exports;
  const wpx = Number(process.env.STILL_W || 1920), hpx = Math.round((wpx * 9) / 16);
  const cv = createCanvas(wpx, hpx);
  const S = makeSheets(wpx, hpx);
  const dir = path.join(packDir, 'samples');
  fs.mkdirSync(dir, { recursive: true });
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  if (process.env.TIME) {
    // TIME=1 -> ms per frame for every scene at 1080p, 1440p and 2160p (24 frames each, after 4 warm-up)
    for (const w of [1920, 2560, 3840]) {
      const h = (w * 9) / 16, c2 = createCanvas(w, h), S2 = makeSheets(w, h), row = [];
      for (const sc of SCENES) {
        for (let i = 0; i < 4; i++) frame(c2.getContext('2d'), S2, sc, i / 12, w, h);
        const a = performance.now();
        for (let i = 0; i < 24; i++) frame(c2.getContext('2d'), S2, sc, 10 + i / 12, w, h);
        row.push(`${sc.id} ${((performance.now() - a) / 24).toFixed(0)}ms`);
      }
      console.log(`${w}x${h}: ` + row.join(' | '));
    }
    process.exit(0);
  }
  if (process.env.VIDEO) {
    // VIDEO="scene-id:t0:t1" -> <Pack>/samples/<scene>-preview.mp4 (12 fps, the wallpaper's own rate)
    const [id, a, b] = process.env.VIDEO.split(':');
    const sc = SCENES.find((x) => x.id === id);
    const tmp = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'wd-'));
    let n = 0;
    for (let t = Number(a); t < Number(b); t += 1 / 12) {
      frame(cv.getContext('2d'), S, sc, t, wpx, hpx);
      fs.writeFileSync(path.join(tmp, `f${String(n++).padStart(5, '0')}.png`), cv.toBuffer('image/png'));
    }
    const mp4 = path.join(dir, `${id}-preview.mp4`);
    (await import('node:child_process')).execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '12', '-i', path.join(tmp, 'f%05d.png'), '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '24', '-movflags', '+faststart', mp4]);
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log('video', path.relative(project, mp4), n, 'frames');
    process.exit(0);
  }
  for (const sc of SCENES) {
    if (only && !only.includes(sc.id)) continue;
    for (const t of sc.stills ?? [10]) {
      frame(cv.getContext('2d'), S, sc, t, wpx, hpx);
      const f = path.join(dir, `${sc.id}-${String(t).replace('.', '_')}s.png`);
      fs.writeFileSync(f, cv.toBuffer('image/png'));
      console.log('still', path.relative(project, f));
    }
  }
}
