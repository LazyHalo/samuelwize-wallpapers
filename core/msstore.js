'use strict';

// Microsoft Store commerce bridge. Talks to the bundled SamuelWizeStore.exe
// (a small WinRT helper) to check add-on ownership and run the purchase dialog.
// Only meaningful when the app runs with Store package identity (process.windowsStore).
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

// The helper is bundled via electron-builder extraResources -> resources/msstore/.
// In dev it lives in the built publish/ folder.
function helperPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'msstore', 'SamuelWizeStore.exe') : null,
    path.join(__dirname, '..', 'native', 'msstore', 'publish', 'SamuelWizeStore.exe'),
  ].filter(Boolean);
  return candidates.find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } }) || null;
}

function available() { return !!helperPath(); }

// Spawn the helper, resolve its single JSON output line. Never rejects.
function run(args, timeoutMs) {
  return new Promise((resolve) => {
    const exe = helperPath();
    if (!exe) return resolve({ ok: false, error: 'store helper not found' });
    let out = '';
    let done = false;
    const finish = (res) => { if (!done) { done = true; resolve(res); } };
    let child;
    try { child = spawn(exe, args, { windowsHide: true }); }
    catch (e) { return finish({ ok: false, error: e.message }); }
    const timer = setTimeout(() => { try { child.kill(); } catch (e) {} finish({ ok: false, error: 'timeout' }); }, timeoutMs || 20000);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.on('error', (e) => { clearTimeout(timer); finish({ ok: false, error: e.message }); });
    child.on('close', () => {
      clearTimeout(timer);
      const line = out.trim().split(/\r?\n/).filter(Boolean).pop() || '';
      try { finish(JSON.parse(line)); }
      catch (e) { finish({ ok: false, error: 'bad helper output' }); }
    });
  });
}

// Returns { ok, owned:[ids...] } — every id string the Store reports for active add-ons
// (both the license key and the SKU store id, so callers can substring-match loosely).
async function listOwned() {
  const res = await run(['list'], 15000);
  if (!res || !res.ok || !Array.isArray(res.owned)) {
    return { ok: false, error: (res && res.error) || 'failed', owned: [] };
  }
  const ids = [];
  for (const o of res.owned) {
    if (o && o.key) ids.push(String(o.key));
    if (o && o.skuStoreId) ids.push(String(o.skuStoreId));
  }
  return { ok: true, owned: ids };
}

// Launch the Store purchase dialog for an add-on. hwnd = the parent window handle
// (from BrowserWindow.getNativeWindowHandle()). Returns { ok, status }.
//   status: Succeeded | AlreadyPurchased | NotPurchased | NetworkError | ServerError
async function purchase(storeId, hwnd) {
  return run(['purchase', String(storeId), String(hwnd)], 180000);
}

module.exports = { available, listOwned, purchase };
