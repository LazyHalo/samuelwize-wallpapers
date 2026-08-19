'use strict';

// Standalone "behind the desktop icons" wallpaper attach for Windows, with no native
// compilation. We call the Win32 user32 APIs directly via koffi (which ships prebuilt
// binaries), reproducing the WorkerW technique that Wallpaper Engine / Lively use:
//
//   1. Ask Progman (the desktop window) to spawn a WorkerW behind the icons by sending
//      the undocumented 0x052C message.
//   2. Find that WorkerW: it is the top-level window that is the sibling *after* the
//      window which owns the "SHELLDLL_DefView" (the icon view) child.
//   3. Re-parent our Electron window into that WorkerW so it renders under the icons.
//
// Note: a WorkerW-parented window does not receive normal keyboard/mouse input (clicks
// go to the desktop). That is expected — ambient/cursor-hover effects work via global
// cursor polling, and real input happens in the app's "Play mode" overlay.

let koffi = null;
let user32 = null;
let fns = null;
let available = false;

function init() {
  if (fns) return available;
  if (process.platform !== 'win32') { available = false; return false; }
  try {
    koffi = require('koffi');
    user32 = koffi.load('user32.dll');

    koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });

    // Handles are treated as opaque address-sized integers (uintptr_t). 0 == NULL.
    fns = {
      FindWindowW: user32.func('uintptr_t __stdcall FindWindowW(str16, str16)'),
      FindWindowExW: user32.func('uintptr_t __stdcall FindWindowExW(uintptr_t, uintptr_t, str16, str16)'),
      SendMessageTimeoutW: user32.func('intptr_t __stdcall SendMessageTimeoutW(uintptr_t, uint, uintptr_t, intptr_t, uint, uint, _Out_ uintptr_t *)'),
      EnumWindows: user32.func('bool __stdcall EnumWindows(void *, intptr_t)'),
      SetParent: user32.func('uintptr_t __stdcall SetParent(uintptr_t, uintptr_t)'),
      GetParent: user32.func('uintptr_t __stdcall GetParent(uintptr_t)'),
      SetWindowPos: user32.func('bool __stdcall SetWindowPos(uintptr_t, uintptr_t, int, int, int, int, uint)'),
      GetWindowRect: user32.func('bool __stdcall GetWindowRect(uintptr_t, _Out_ RECT *)'),
      GetForegroundWindow: user32.func('uintptr_t __stdcall GetForegroundWindow()'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(uintptr_t, char16_t *, int)'),
      ShowWindow: user32.func('bool __stdcall ShowWindow(uintptr_t, int)'),
      SystemParametersInfoW: user32.func('bool __stdcall SystemParametersInfoW(uint, uint, str16, uint)'),
      GetAsyncKeyState: user32.func('short __stdcall GetAsyncKeyState(int)'),
    };
    // Prototype for the EnumWindows callback.
    fns.EnumProto = koffi.proto('bool __stdcall EnumWindowsProc(uintptr_t hwnd, intptr_t lparam)');
    available = true;
  } catch (e) {
    console.warn('[workerw] koffi/user32 unavailable:', e.message);
    available = false;
  }
  return available;
}

// 0 (number) or 0n (BigInt) both mean NULL depending on how koffi returns the value.
function isNull(h) { return h === null || h === undefined || h === 0 || h === 0n; }

// Find (or create) the window to parent our wallpaper into. Returns
// { target, via } where `via` describes which strategy succeeded.
function findWallpaperTarget() {
  const progman = fns.FindWindowW('Progman', null);
  if (isNull(progman)) return { target: 0, via: 'none' };

  // Tell Progman to create the WorkerW layer behind the desktop icons (Win10 path).
  const out = [0];
  fns.SendMessageTimeoutW(progman, 0x052C, 0, 0, 0 /*SMTO_NORMAL*/, 1000, out);

  // Strategy A (Win10): the WorkerW we want is the sibling that comes *after* the
  // top-level window hosting SHELLDLL_DefView.
  let workerw = 0;
  const cb = koffi.register((hwnd /*, lparam */) => {
    const defView = fns.FindWindowExW(hwnd, 0, 'SHELLDLL_DefView', null);
    if (!isNull(defView)) {
      const sibling = fns.FindWindowExW(0, hwnd, 'WorkerW', null);
      if (!isNull(sibling)) workerw = sibling;
    }
    return true; // keep enumerating
  }, koffi.pointer(fns.EnumProto));
  try { fns.EnumWindows(cb, 0); } finally { koffi.unregister(cb); }
  if (!isNull(workerw)) return { target: workerw, via: 'workerw-sibling' };

  // Strategy B: a WorkerW directly under Progman.
  const direct = fns.FindWindowExW(progman, 0, 'WorkerW', null);
  if (!isNull(direct)) return { target: direct, via: 'workerw-under-progman' };

  // Strategy C (Win11 fallback, Lively's approach): parent straight into Progman,
  // alongside SHELLDLL_DefView. The icons stay on top because DefView is transparent.
  return { target: progman, via: 'progman' };
}

function hwndOf(win) {
  // Electron returns the HWND as the bytes of a pointer; read it as an integer.
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
}

const SWP_NOACTIVATE = 0x0010;
const SWP_SHOWWINDOW = 0x0040;
const SW_SHOW = 5;

// Attach an Electron BrowserWindow behind the desktop icons.
// `bounds` is the target monitor's rect in PHYSICAL screen pixels {x,y,width,height}.
// We position the child relative to the parent's own top-left, so it lands on the right
// monitor even when the WorkerW/Progman origin isn't (0,0) and monitors sit at arbitrary
// virtual-desktop offsets. Returns { ok, via }.
function attach(win, bounds) {
  if (!init()) return { ok: false, via: 'unavailable' };
  try {
    const child = hwndOf(win);
    const { target, via } = findWallpaperTarget();
    if (isNull(target)) { console.warn('[workerw] no desktop target found'); return { ok: false, via }; }

    fns.SetParent(child, target);

    let lx = 0, ly = 0, w = 0, h = 0;
    if (bounds) {
      let ox = 0, oy = 0;
      try { const r = {}; fns.GetWindowRect(target, r); ox = r.left | 0; oy = r.top | 0; } catch (e) {}
      lx = (bounds.x | 0) - ox;
      ly = (bounds.y | 0) - oy;
      w = bounds.width | 0;
      h = bounds.height | 0;
    }
    fns.SetWindowPos(child, 0, lx, ly, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    fns.ShowWindow(child, SW_SHOW);
    win.__workerwAttached = true;
    console.log('[workerw] attached via ' + via + ' at local (' + lx + ',' + ly + ') ' + w + 'x' + h);
    return { ok: true, via };
  } catch (e) {
    console.error('[workerw] attach failed:', e.message);
    return { ok: false, via: 'error' };
  }
}

// Re-parent the window back to the desktop (top-level) so it can be shown/closed normally.
function detach(win) {
  if (!available || !win || win.isDestroyed?.()) return;
  try {
    const child = hwndOf(win);
    fns.SetParent(child, 0);
    win.__workerwAttached = false;
  } catch (e) {
    console.warn('[workerw] detach failed:', e.message);
  }
}

// The window's rect in PHYSICAL screen pixels, or null if it can't be read. Lets callers
// verify that a resize actually landed where they asked for it (see core/display-fit.js),
// which Electron's own DIP-based getBounds() cannot tell them.
function windowRect(win) {
  if (!init() || !win || win.isDestroyed?.()) return null;
  try {
    const r = {};
    if (!fns.GetWindowRect(hwndOf(win), r)) return null;
    return { x: r.left | 0, y: r.top | 0, width: (r.right - r.left) | 0, height: (r.bottom - r.top) | 0 };
  } catch (e) { return null; }
}

// Set the real Windows desktop wallpaper (persists outside our app). imgPath must be a
// local file. Returns true on success.
function setDesktopWallpaper(imgPath) {
  if (!init()) return false;
  const SPI_SETDESKWALLPAPER = 0x0014;
  const SPIF_UPDATEINIFILE = 0x01, SPIF_SENDCHANGE = 0x02;
  try {
    return !!fns.SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, imgPath, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE);
  } catch (e) {
    console.error('[workerw] setDesktopWallpaper failed:', e.message);
    return false;
  }
}

// Class names that are the shell/desktop, not a real foreground app.
const SHELL_CLASSES = ['Progman', 'WorkerW', 'Shell_TrayWnd', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow', 'ForegroundStaging', ''];
function classNameOf(hwnd) {
  const buf = Buffer.alloc(256 * 2);
  const n = fns.GetClassNameW(hwnd, buf, 256);
  return buf.toString('utf16le', 0, Math.max(0, n) * 2);
}

// True if a real (non-shell) foreground window covers an entire monitor — i.e. a
// fullscreen game or video. `rects` are the monitors' physical bounds {x,y,width,height}.
function isFullscreenForeground(rects) {
  if (!init()) return false;
  try {
    const hwnd = fns.GetForegroundWindow();
    if (isNull(hwnd)) return false;
    if (SHELL_CLASSES.includes(classNameOf(hwnd))) return false;
    const r = {};
    fns.GetWindowRect(hwnd, r);
    for (const m of (rects || [])) {
      if (r.left <= m.x + 2 && r.top <= m.y + 2 &&
          r.right >= m.x + m.width - 2 && r.bottom >= m.y + m.height - 2) return true;
    }
    return false;
  } catch (e) { return false; }
}

// True when the desktop shell itself is the foreground surface — i.e. a click right now
// lands on the desktop (and so, behind the icons, on our wallpaper) rather than in some
// other app. Used to gate the opt-in "click desktop to play" trigger.
function isDesktopForeground() {
  if (!init()) return false;
  try {
    const hwnd = fns.GetForegroundWindow();
    if (isNull(hwnd)) return true; // no foreground app == desktop has focus
    return SHELL_CLASSES.includes(classNameOf(hwnd));
  } catch (e) { return false; }
}

// True if the primary (left, swapped-aware) mouse button is currently held down.
// The high bit (0x8000) means "down right now"; callers track edges themselves.
const VK_LBUTTON = 0x01;
function isLeftButtonDown() {
  if (!init()) return false;
  try { return (fns.GetAsyncKeyState(VK_LBUTTON) & 0x8000) !== 0; }
  catch (e) { return false; }
}

module.exports = {
  init, attach, detach, windowRect, setDesktopWallpaper, isFullscreenForeground,
  isDesktopForeground, isLeftButtonDown, isAvailable: () => init(),
};
