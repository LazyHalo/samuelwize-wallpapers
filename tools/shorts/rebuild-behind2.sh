#!/usr/bin/env bash
# Rebuild the three "behind"-hook VARIANT Shorts (v2) — A/B refresh for weak upcoming calendar
# slots (2026-07-22). Fresh hook text + fresh music + full-bleed blur-fill framing (whole 16:9
# scene visible in the 9:16 frame, like the Star Cruise edit). Each cut is picked for ACTION —
# the autopilot engaging enemies — not the calmer original seam beat.
#
# Each variant deliberately uses a DIFFERENT backing track from its own pack, so they can't ride
# build-shorts.sh's one-song-per-pack path (that would also re-score the pack's other Shorts).
# This script is the source of truth for the v2 cuts; it renders each one individually.
#
#   pack               name        hook                                  track (new)                 fill  start  window
#   star-cruise        sc-behind2  A GALAXY IS|BEHIND MY|DESKTOP ICONS   star-salvagers              blur  15s    Sector 3 derelict fleet
#   last-light         ll-behind2  A HORDE IS|BEHIND MY|DESKTOP ICONS    pixel-souls                 blur  12s    green-zombie swarm (Night 3)
#   six-gates-of-doom  sg-behind2  HELL IS|BEHIND MY|DESKTOP ICONS       The Six Ascents/six-climbs  blur  20s    crimson demon boss
#
# Usage:  bash tools/shorts/rebuild-behind2.sh
# Re-captures frames only if missing; writes to promo-assets/shorts/<pack>/<name>.mp4.
set -euo pipefail
SDIR="$(cd "$(dirname "$0")/.." && pwd)"     # tools/
DA="$(cd "$SDIR/.." && pwd)"                  # desktop-app/
ROOT="$(cd "$DA/.." && pwd)"                   # repo root
EL="$DA/node_modules/.bin/electron"

# These are ALL PREMIUM worlds (£2.99 each — only the 2 starter worlds are free). Override the
# default overlay copy so the burned-in text never implies the wallpaper is free: the APP is free,
# this world is not. (Free-pack Shorts keep the defaults in _short-overlays.sh.)
export OV_BADGE_TEXT="Free app on Microsoft Store"
export OV_HEAD2="2 free worlds inside"

render_variant() {  # <pack> <name> <hook> <song-abs> <fill:cover|blur> <start-sec> <hide-hints:0|1>
  local pack="$1" name="$2" hook="$3" song="$4" fill="$5" start="$6" hints="$7"
  local frames="$DA/.cap/$pack/video" master="$DA/.cap/$pack/_v2_master.mp4"
  local out="$ROOT/promo-assets/shorts/$pack"
  # deterministic capture if frames are absent. FPS packs (hints=1) draw help text on the canvas
  # (CTRL+ALT+P / autopilot / wave banners) — strip it at capture time.
  if [ ! -f "$frames/f_1019.png" ]; then
    if [ "$hints" = "1" ]; then
      HIDE_HINTS=1 EXEC='drawBanner=function(){};drawWaveAnnounce=function(){};' \
        "$EL" "$SDIR/capture-promo.js" "$pack" video </dev/null
    else
      "$EL" "$SDIR/capture-promo.js" "$pack" video </dev/null
    fi
  fi
  # silent 16:9 master from the frame sequence, then one framed 9:16 Short
  ffmpeg -y -framerate 30 -i "$frames/f_%04d.png" -c:v libx264 -pix_fmt yuv420p -r 30 -an "$master" </dev/null 2>/dev/null
  local fillenv=(); [ "$fill" = "cover" ] && fillenv=(FILL=cover)
  local n=0; while [ $n -lt 4 ]; do
    env "${fillenv[@]}" bash "$SDIR/shorts-from-master.sh" "$master" "$song" "$out" "$name" "$hook" "$start" 12 none </dev/null && break
    n=$((n+1)); echo "  retry $n ($name)"; sleep 1
  done
  rm -f "$master"
  echo "OK -> $out/$name.mp4"
}

render_variant star-cruise       sc-behind2 "A GALAXY IS|BEHIND MY|DESKTOP ICONS" "$DA/wallpapers/star-salvagers/assets/star-salvagers.mp3" blur 15 0
render_variant last-light        ll-behind2 "A HORDE IS|BEHIND MY|DESKTOP ICONS"  "$DA/wallpapers/pixel-souls/assets/pixel-souls.mp3"       blur 12 1
render_variant six-gates-of-doom sg-behind2 "HELL IS|BEHIND MY|DESKTOP ICONS"     "$ROOT/The Six Ascents/assets/audio/six-climbs.mp3"       blur 20 1
echo "ALL DONE"
