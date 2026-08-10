#!/usr/bin/env node
'use strict';
/* Pre-build guard — refuse to build a release containing unreleased work.
   ---------------------------------------------------------------------------
   WHY THIS EXISTS (1 Aug 2026)
   Unreleased packs live in the same wallpapers/ folder as released ones. They
   are kept out of shipped builds ONLY by not being listed in the builder
   config's `files:` allowlist. Nothing enforced that. One wildcard, one tidy-up,
   one merge, and five unreleased products ship silently — and you find out from
   a customer.

   `npm start` auto-discovers everything on disk, which is correct for dev and is
   precisely why the allowlists must be right.

   WHAT IT CHECKS
     1. Every wallpaper listed in the config exists on disk with a valid
        wallpaper.json whose id matches its folder.
     2. STORE build: every listed pack that is `locked: true` has an `msStoreId`.
        A paid pack with no Store ID has no add-on to buy — it is unreleased.
     3. WEB build: every listed pack that is `locked: true` has a Lemon Squeezy
        `store` URL or `productId`. Same logic, different channel.
     4. Reports which on-disk packs are deliberately excluded, so the omission is
        visible and intentional rather than accidental.

   USAGE  (from desktop-app/)
     node tools/check-build-manifest.js store
     node tools/check-build-manifest.js web
     node tools/check-build-manifest.js both

   Exits non-zero on failure so it can gate a build:
     "predist:store": "node tools/check-build-manifest.js store"
*/
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WPDIR = path.join(ROOT, 'wallpapers');
const CONFIGS = {
  store: { file: 'electron-builder.store.yml', channel: 'Microsoft Store' },
  web:   { file: 'electron-builder.yml',       channel: 'web / GitHub release' },
};

const RED = s => `\x1b[31m${s}\x1b[0m`;
const GRN = s => `\x1b[32m${s}\x1b[0m`;
const YEL = s => `\x1b[33m${s}\x1b[0m`;

/* Pull wallpaper ids out of the `files:` allowlist. Deliberately ignores
   commented lines — a commented pack is an excluded pack. */
function listedPacks(ymlPath) {
  const lines = fs.readFileSync(ymlPath, 'utf8').split(/\r?\n/);
  const ids = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('- "!') || line.startsWith("- '!") || line.startsWith('- !')) continue; // exclusion rule
    const m = line.match(/^-\s*["']?wallpapers\/([A-Za-z0-9_-]+)\//);
    if (m) ids.push(m[1]);
  }
  return ids;
}

function wildcardRisk(ymlPath) {
  const lines = fs.readFileSync(ymlPath, 'utf8').split(/\r?\n/);
  return lines.filter(l => {
    const t = l.trim();
    if (!t || t.startsWith('#')) return false;
    return /^-\s*["']?wallpapers\/\*/.test(t);          // e.g. - wallpapers/**
  });
}

function readPack(id) {
  const jp = path.join(WPDIR, id, 'wallpaper.json');
  if (!fs.existsSync(jp)) return { error: 'no wallpaper.json' };
  try { return { json: JSON.parse(fs.readFileSync(jp, 'utf8')) }; }
  catch (e) { return { error: 'invalid JSON: ' + e.message }; }
}

function checkOne(kind) {
  const cfg = CONFIGS[kind];
  const ymlPath = path.join(ROOT, cfg.file);
  console.log(`\n=== ${cfg.file}  (${cfg.channel}) ===`);

  if (!fs.existsSync(ymlPath)) { console.error(RED(`  MISSING CONFIG: ${cfg.file}`)); return 1; }

  const failures = [];

  const wild = wildcardRisk(ymlPath);
  if (wild.length) {
    failures.push(`wildcard in the wallpapers allowlist — this sweeps in EVERY pack on disk, released or not:\n      ${wild.join('\n      ')}`);
  }

  const listed = listedPacks(ymlPath);
  if (!listed.length) failures.push('no wallpaper packs listed at all — is the allowlist intact?');

  const onDisk = fs.readdirSync(WPDIR).filter(d => fs.statSync(path.join(WPDIR, d)).isDirectory());

  console.log(`  listed: ${listed.length} pack(s) | on disk: ${onDisk.length}`);
  console.log(`  ${'pack'.padEnd(24)}${'price'.padEnd(9)}${'locked'.padEnd(8)}release key`);

  for (const id of listed) {
    const { json, error } = readPack(id);
    if (error) { failures.push(`${id}: ${error}`); console.log(`  ${RED(id.padEnd(24) + error)}`); continue; }
    if (json.id !== id) failures.push(`${id}: wallpaper.json id is "${json.id}" — must match the folder name`);

    const locked = !!json.locked;
    const key = kind === 'store' ? json.msStoreId : (json.store || json.productId);
    const keyLabel = kind === 'store' ? 'msStoreId' : 'LS store/productId';
    const shown = key || '-';
    const bad = locked && !key;
    if (bad) failures.push(`${id}: locked:true but no ${keyLabel} — it is NOT RELEASED on this channel and must not ship`);

    const row = id.padEnd(24) + String(json.price || '-').padEnd(9) + String(locked).padEnd(8) + shown;
    console.log('  ' + (bad ? RED(row + '   <-- UNRELEASED') : row));
  }

  const excluded = onDisk.filter(d => !listed.includes(d));
  if (excluded.length) {
    console.log(YEL(`\n  deliberately excluded (${excluded.length}): ${excluded.join(', ')}`));
    console.log('  If any of those should be shipping, add it to the allowlist — do not widen the pattern.');
  }

  if (failures.length) {
    console.error(RED(`\n  BUILD BLOCKED — ${failures.length} problem(s):`));
    for (const f of failures) console.error(RED('    * ' + f));
    return 1;
  }
  console.log(GRN('\n  OK — every listed pack is released on this channel.'));
  return 0;
}

const arg = (process.argv[2] || 'both').toLowerCase();
const kinds = arg === 'both' ? ['store', 'web'] : [arg];
if (kinds.some(k => !CONFIGS[k])) {
  console.error('usage: node tools/check-build-manifest.js [store|web|both]');
  process.exit(2);
}
const code = kinds.map(checkOne).reduce((a, b) => a + b, 0);
if (code) { console.error(RED('\nRefusing to build. Fix the above, or remove the pack from the allowlist.\n')); process.exit(1); }
console.log(GRN('\nAll manifests clean.\n'));
