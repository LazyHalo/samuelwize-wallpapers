'use strict';
/* Virtual-clock shim for deterministic frame capture.
   Runs in the page's main world BEFORE its scripts (contextIsolation:false),
   so the game's requestAnimationFrame loop is driven by a clock WE advance.
   That makes the captured footage perfectly smooth no matter how slow
   capturePage() is — sim time only moves when we say step(). */
(function () {
  let vnow = 0;        // virtual time, ms
  let cb = null;       // the single pending rAF callback (the game's frame())
  window.requestAnimationFrame = function (fn) { cb = fn; return 1; };
  window.cancelAnimationFrame = function () { cb = null; };
  const realNow = performance.now.bind(performance);
  performance.now = function () { return vnow; };
  window.Date.now = (function (orig) { return function () { return orig(); }; })(Date.now);

  window.__cap = {
    // advance the sim by dtMs and run exactly one game frame
    step: function (dtMs) {
      vnow += dtMs;
      if (cb) { const f = cb; cb = null; f(vnow); }
    },
    now: function () { return vnow; },
    real: realNow
  };
})();
