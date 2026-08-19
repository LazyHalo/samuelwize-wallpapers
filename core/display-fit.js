'use strict';

// Make a window cover exactly one monitor, in THAT monitor's physical pixels.
//
// Electron's win.setBounds() takes device-independent pixels and converts them using the
// DPI context Chromium currently believes the window has. A wallpaper window that has
// been parented into WorkerW inherits the desktop's DPI context — the PRIMARY monitor's —
// and keeps it after we detach, because Windows only re-evaluates a window's DPI once the
// window actually moves. So the first setBounds() after detaching converts with the wrong
// scale factor. Measured on a 4K @125% primary + 1920x1080 @100% secondary: asking for
// the secondary's 1920x1080 produced a 1536x864 window (= 1920 / 1.25).
//
// Two things break when that happens, and both are bad:
//   1. The window no longer covers the monitor, so the user's real Windows wallpaper
//      shows around it and the pack reads as a floating second window — which is exactly
//      what this app exists not to be.
//   2. The packs draw into a fixed 480x270 canvas that is CSS-upscaled with
//      `image-rendering: pixelated`. 1920/480 is a clean x4; 1536/480 is x3.2, so some
//      source pixels land 3 output pixels wide and some 4, and the pixel art crawls.
//
// Calling setBounds() a second time happens to work (the first call is spent triggering
// the DPI re-evaluation, the second lands correctly), but depending on a magic call count
// is fragile. Instead: convert the monitor's real physical rect into DIP using THIS
// window's context, apply it, then verify against the actual HWND rect and retry.
//
// The display's bounds are only trustworthy as DIP in the global space; the physical rect
// is the thing that is unambiguous, so that is what we treat as the target and verify.

const { screen } = require('electron');
const workerw = require('./workerw');

const MAX_ATTEMPTS = 4;

function rectsEqual(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

// Resize/move `win` to fill `disp` exactly. Returns { ok, target, got, attempts }, where
// `target` is the monitor's rect in physical pixels and `got` is what the window actually
// ended up as (null when we cannot read it back, e.g. off-Windows).
function fitToDisplay(win, disp) {
  if (!win || win.isDestroyed() || !disp) return { ok: false, target: null, got: null, attempts: 0 };

  // dipToScreenRect(null, ...) converts in the global DIP space, which is the one
  // display.bounds is expressed in — so this is the monitor's true physical rect.
  let target;
  try { target = screen.dipToScreenRect(null, disp.bounds); }
  catch (e) { target = null; }

  let got = null;
  for (let i = 1; i <= MAX_ATTEMPTS; i++) {
    // Convert the physical target back into DIP for THIS window's current context, so the
    // numbers suit whatever scale factor Chromium is currently applying to it.
    let dip = disp.bounds;
    if (target) {
      try { dip = screen.screenToDipRect(win, target); } catch (e) { dip = disp.bounds; }
    }
    try { win.setBounds(dip); }
    catch (e) { return { ok: false, target, got, attempts: i }; }

    got = workerw.windowRect(win);
    if (!got || !target) return { ok: true, target, got, attempts: i }; // nothing to verify against
    if (rectsEqual(got, target)) return { ok: true, target, got, attempts: i };
  }
  return { ok: false, target, got, attempts: MAX_ATTEMPTS };
}

module.exports = { fitToDisplay };
