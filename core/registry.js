'use strict';

// Wallpaper pack registry. A "pack" is a folder containing a `wallpaper.json` manifest
// plus its content (an HTML scene, or a static image). The registry scans one or more
// root folders, validates each manifest, resolves asset paths, and returns the usable
// packs (plus a list of errors for the malformed ones, so nothing fails silently).

const fs = require('fs');
const path = require('path');

const VALID_TYPES = ['live', 'minigame', 'static', 'video'];
const MANIFEST = 'wallpaper.json';

// Validate + normalise a single pack folder. Returns { pack } or { error }.
function readPack(dir, source) {
  const manifestPath = path.join(dir, MANIFEST);
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    return { error: { dir, reason: `invalid ${MANIFEST}: ${e.message}` } };
  }

  const id = String(raw.id || path.basename(dir)).trim();
  const name = String(raw.name || id).trim();
  const type = VALID_TYPES.includes(raw.type) ? raw.type : 'live';

  if (!id) return { error: { dir, reason: 'missing id' } };
  if (!raw.entry) return { error: { dir, reason: 'missing "entry"' } };

  const entryAbs = path.join(dir, raw.entry);
  if (!fs.existsSync(entryAbs)) {
    return { error: { dir, reason: `entry not found: ${raw.entry}` } };
  }

  const resolveOpt = (rel) => (rel && fs.existsSync(path.join(dir, rel)) ? path.join(dir, rel) : null);

  return {
    pack: {
      id,
      name,
      type,
      author: raw.author || '',
      description: raw.description || '',
      interactive: raw.interactive !== false && type !== 'static',
      dir,
      entryRel: raw.entry,
      entry: entryAbs,
      thumbnail: resolveOpt(raw.thumbnail),
      preview: resolveOpt(raw.preview),
      settings: Array.isArray(raw.settings) ? raw.settings : [],
      // Monetization (paid packs). locked packs require a valid license to apply.
      locked: raw.locked === true,
      price: raw.price || '',
      store: raw.store || '',          // Lemon Squeezy checkout URL
      productId: raw.productId != null ? raw.productId : null, // LS product/variant id to match a license
      msStoreId: raw.msStoreId || null, // Microsoft Store add-on Store ID (unlock via Store ownership)
      source: source || 'builtin',
    },
  };
}

// Scan a list of { dir, source } roots. Later roots override earlier ones by id, so a
// user-dropped pack can shadow a built-in with the same id.
function scan(roots) {
  const byId = new Map();
  const errors = [];

  for (const root of roots) {
    if (!root || !fs.existsSync(root.dir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch (e) {
      errors.push({ dir: root.dir, reason: `cannot read root: ${e.message}` });
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const dir = path.join(root.dir, ent.name);
      if (!fs.existsSync(path.join(dir, MANIFEST))) continue;
      const res = readPack(dir, root.source);
      if (res.error) errors.push(res.error);
      else byId.set(res.pack.id, res.pack);
    }
  }

  const packs = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { packs, errors };
}

// Default roots: the app's bundled wallpapers/, then a user packs folder (drop-in).
function defaultRoots(appDir, userDataDir) {
  const roots = [{ dir: path.join(appDir, 'wallpapers'), source: 'builtin' }];
  if (userDataDir) roots.push({ dir: path.join(userDataDir, 'wallpapers'), source: 'user' });
  return roots;
}

module.exports = { scan, readPack, defaultRoots, VALID_TYPES };
