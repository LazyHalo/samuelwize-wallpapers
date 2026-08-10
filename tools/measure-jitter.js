'use strict';
/* Objective A/B for the AI camera-strobe fix. Loads Last Light headless with the virtual clock,
   runs the autopilot in the obstacle-dense mall-lattice night, and measures how often the turn
   direction REVERSES frame-to-frame (the "flashing" metric) with steering hysteresis off vs on.
   Usage: electron tools/measure-jitter.js  */
const { app, BrowserWindow } = require('electron');
const path = require('path');
// arg: 'six-gates' or 'last-light' (default). GATE picks an obstacle-dense level (lattice).
const WHICH = (process.argv[2] || 'last-light').toLowerCase();
const TARGET = WHICH === 'six-gates'
  ? { file: ['Six Gates of Doom', 'six_gates_arcade.html'], gate: 2 }   // the Vaults of Gravity — honeycomb lattice
  : { file: ['Last Light', 'last_light_arcade.html'],        gate: 1 }; // The Strip — mall-aisle lattice
const GAME = path.join(__dirname, '..', '..', ...TARGET.file);
const ENTRY = 'file://' + GAME.replace(/\\/g, '/');
const PRELOAD = path.join(__dirname, 'preload-capture.js');
const wait = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const win = new BrowserWindow({ width: 480, height: 270, show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: false, backgroundThrottling: false } });
  await win.loadURL(ENTRY);
  await wait(1200);
  const evalv = c => win.webContents.executeJavaScript(c, true);

  // Pure NAVIGATION test: no enemies, the AI continuously paths to a far gnome through the mall lattice
  // (keeps it weaving past pillars/corners — the "running into obstacles" case). Counts RAPID reversals
  // (turn-direction flips <6 frames apart = the visible strobe), separate from slow intended pans.
  const G8 = TARGET.gate;
  // Controlled A/B: a seeded PRNG replaces Math.random so each trial's layout/paths are identical
  // across the off/on settings; sum over many seeds to wash out per-trial path divergence.
  const run = (h, sm) => evalv(`(function(){
    function mul(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; var t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
    AI_HYST=${h}; AI_SMOOTH=${sm};
    var totRapid=0, totRev=0, totBig=0, SEEDS=12, FR=600;     // 12 trials x 10s each
    for(var s=1;s<=SEEDS;s++){
      Math.random=mul(s*99991);                              // identical seed per (setting, trial)
      G.lockGate=${G8}; buildGate(${G8}); G.ai=true; G.aiWant=null; enemies.length=0; pickups.length=0;
      for(var i=0;i<30;i++){ player.hp=20;
        if(!pickups.some(function(p){return p.kind==='health'&&!p.dead;})){ var c=freeCell(); pickups.push({x:c.x,y:c.y,kind:'health',bob:0}); }
        __cap.step(16.7); }                                  // settle
      var prev=player.a, pd=0, lastRev=-99;
      for(var i=0;i<FR;i++){
        player.hp=20;                                        // stay "hungry" -> always pathing to a far medkit (both games)
        if(!pickups.some(function(p){return p.kind==='health'&&!p.dead;})){ var c=freeCell(); pickups.push({x:c.x,y:c.y,kind:'health',bob:0}); }
        __cap.step(16.7); var a=player.a;
        var d=a-prev; while(d>Math.PI)d-=6.2832; while(d<-Math.PI)d+=6.2832; prev=a;
        if(Math.abs(d)>0.02){ totBig++; var sg=d>0?1:-1; if(pd!==0 && sg!==pd){ totRev++; if(i-lastRev<6) totRapid++; lastRev=i; } pd=sg; }
      }
    }
    return { trials:SEEDS, rapidReversals:totRapid, reversals:totRev, turningFrames:totBig };
  })()`);

  const off = await run(0, 999);      // hysteresis off, instant facing = old behavior
  const on  = await run(0.34, 6.0);   // the fix
  console.log('OFF (old behavior):', JSON.stringify(off));
  console.log('ON  (fix)        :', JSON.stringify(on));
  console.log('rapid-reversal reduction: ' + (off.rapidReversals ? Math.round((1 - on.rapidReversals / off.rapidReversals) * 100) : 0) + '%');
  app.quit();
}
app.whenReady().then(main).catch(e => { console.error(e); app.exit(1); });
