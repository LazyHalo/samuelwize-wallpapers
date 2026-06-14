'use strict';
// Generates build/icon.png (1024x1024) for SamuelWize Wallpapers.
// Concept C: a retro CRT monitor showing a sunrise-over-mountains wallpaper scene,
// drawn as 64x64 pixel art and scaled x16. On-brand palette from the games.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BASE = 64, SCALE = 16, OUT = BASE * SCALE;

// --- brand palette ----------------------------------------------------------
const C = {
  tile:   [27, 26, 20],     // #1b1a14
  gold:   [208, 180, 114],  // #d0b472
  goldHi: [240, 216, 154],  // #f0d89a
  oliveDk:[60, 64, 34],     // #3c4022
  dark:   [20, 19, 13],     // #14130d
  steel:  [106, 110, 116],  // #6a6e74
  steelDk:[58, 61, 66],     // #3a3d42
  skyTop: [42, 70, 130],    // deep blue
  skyBot: [120, 156, 214],  // light blue
  mtnBack:[60, 64, 34],     // oliveDk
  mtnFront:[36, 48, 24],    // dark green
  ground: [107, 115, 64],   // #6b7340
};

const buf = new Uint8Array(BASE * BASE * 4); // RGBA, transparent

function set(x, y, c, a) {
  if (x < 0 || y < 0 || x >= BASE || y >= BASE) return;
  const i = (y * BASE + x) * 4;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = a === undefined ? 255 : a;
}
function rect(x, y, w, h, c, a) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, c, a);
}
// rounded-rect fill (corner radius r), used for tile + bezel
function rrect(x, y, w, h, r, c, a) {
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    let inside = true;
    const cx = (xx < r) ? r - 1 - xx : (xx >= w - r) ? xx - (w - r) : -1;
    const cy = (yy < r) ? r - 1 - yy : (yy >= h - r) ? yy - (h - r) : -1;
    if (cx >= 0 && cy >= 0 && (cx * cx + cy * cy) > (r - 0.5) * (r - 0.5)) inside = false;
    if (inside) set(x + xx, y + yy, c, a);
  }
}
function disc(cx, cy, r, c, a) {
  for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++)
    if (xx * xx + yy * yy <= r * r) set(cx + xx, cy + yy, c, a);
}
function lerp(a, b, t) { return [Math.round(a[0]+(b[0]-a[0])*t), Math.round(a[1]+(b[1]-a[1])*t), Math.round(a[2]+(b[2]-a[2])*t)]; }
function darken(x, y, f) {
  const i = (y * BASE + x) * 4;
  if (buf[i + 3] === 0) return;
  buf[i] *= f; buf[i + 1] *= f; buf[i + 2] *= f;
}

// --- compose ----------------------------------------------------------------
// (tile background is drawn at full resolution after upscale, for smooth corners)

// Monitor bezel (gold) with bevel
const bx = 9, by = 9, bw = 46, bh = 36;
rrect(bx, by, bw, bh, 5, C.gold);
// top/left highlight, bottom/right shade
for (let xx = bx; xx < bx + bw; xx++) { set(xx, by + 1, C.goldHi); set(xx, by + bh - 2, C.oliveDk); }
for (let yy = by; yy < by + bh; yy++) { set(bx + 1, yy, C.goldHi); set(bx + bw - 2, yy, C.oliveDk); }

// Screen recess (dark)
const sx = bx + 4, sy = by + 4, sw = bw - 8, sh = bh - 9;
rect(sx - 1, sy - 1, sw + 2, sh + 2, C.dark);

// Scene: sky gradient
for (let yy = 0; yy < sh; yy++) {
  const col = lerp(C.skyTop, C.skyBot, yy / (sh - 1));
  for (let xx = 0; xx < sw; xx++) set(sx + xx, sy + yy, col);
}
// Back mountains (stepped triangles)
const groundY = sy + sh - 4;
function mountain(peakX, peakY, halfW, c) {
  for (let yy = peakY; yy <= groundY; yy++) {
    const spread = Math.round((yy - peakY) * halfW / (groundY - peakY));
    for (let xx = peakX - spread; xx <= peakX + spread; xx++)
      if (xx >= sx && xx < sx + sw && yy < sy + sh) set(xx, yy, c);
  }
}
mountain(sx + 12, sy + 10, 13, C.mtnBack);
mountain(sx + 26, sy + 13, 12, C.mtnBack);
// Front (darker, taller center peak — Machu Picchu nod)
mountain(sx + 19, sy + 7, 11, C.mtnFront);
// Ground band
rect(sx, groundY, sw, sy + sh - groundY, C.ground);

// CRT scanlines across the screen
for (let yy = sy; yy < sy + sh; yy += 2) for (let xx = sx; xx < sx + sw; xx++) darken(xx, yy, 0.82);

// Sun (drawn after scanlines so it stays clean), upper-right of screen
disc(sx + sw - 9, sy + 9, 5, C.gold);
disc(sx + sw - 9, sy + 9, 3, C.goldHi);

// Power LED (small gold dot on bezel)
set(bx + bw - 4, by + bh - 3, C.goldHi);

// Stand: neck + base
rect(30, by + bh, 4, 4, C.steelDk);
rect(29, by + bh, 1, 4, C.steel);
rect(25, by + bh + 4, 14, 2, C.steel);
rect(25, by + bh + 6, 14, 1, C.steelDk);

// --- full-res output: smooth rounded tile, then composite pixel monitor -----
const big = Buffer.alloc(OUT * OUT * 4);
// Smooth rounded-square tile background.
const R = 150, m = 6; // radius, margin
function tileInside(x, y) {
  if (x < m || y < m || x >= OUT - m || y >= OUT - m) return false;
  const cx = (x < m + R) ? (m + R) - x : (x >= OUT - m - R) ? x - (OUT - m - R) : -1;
  const cy = (y < m + R) ? (m + R) - y : (y >= OUT - m - R) ? y - (OUT - m - R) : -1;
  if (cx >= 0 && cy >= 0 && (cx * cx + cy * cy) > R * R) return false;
  return true;
}
for (let y = 0; y < OUT; y++) for (let x = 0; x < OUT; x++) {
  if (!tileInside(x, y)) continue;
  const di = (y * OUT + x) * 4;
  big[di] = C.tile[0]; big[di+1] = C.tile[1]; big[di+2] = C.tile[2]; big[di+3] = 255;
}
// Composite the upscaled pixel-art monitor over the tile.
for (let y = 0; y < OUT; y++) for (let x = 0; x < OUT; x++) {
  const sxp = Math.floor(x / SCALE), syp = Math.floor(y / SCALE);
  const si = (syp * BASE + sxp) * 4;
  if (buf[si + 3] === 0) continue;
  const di = (y * OUT + x) * 4;
  big[di] = buf[si]; big[di+1] = buf[si+1]; big[di+2] = buf[si+2]; big[di+3] = 255;
}

// --- PNG encode (self-contained) --------------------------------------------
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf2) { let c = 0xFFFFFFFF; for (let i = 0; i < buf2.length; i++) c = crcTable[(c ^ buf2[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
const raw = Buffer.alloc(OUT * (1 + OUT * 4));
for (let y = 0; y < OUT; y++) { raw[y * (1 + OUT * 4)] = 0; big.copy(raw, y * (1 + OUT * 4) + 1, y * OUT * 4, (y + 1) * OUT * 4); }
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(OUT, 0); ihdr.writeUInt32BE(OUT, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const outPath = path.join(__dirname, '..', 'build', 'icon.png');
fs.writeFileSync(outPath, png);
console.log('wrote', outPath, png.length, 'bytes,', OUT + 'x' + OUT);
