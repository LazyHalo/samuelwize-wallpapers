#!/usr/bin/env bash
# Re-render the UPCOMING, not-yet-posted PREMIUM-pack Shorts with the HONEST overlay copy
# (the app is free; these £2.99 worlds are not — only the 2 starter worlds are free). Each clip
# keeps its original song, window and hook (read live from the pack TSV). Framing is blur-fill /
# full-screen for ALL packs — the FPS packs last-light/six-gates were converted off their original
# cover-fill to full-screen 2026-07-22 at the user's request, to match the behind2 variants.
#
# Scope = the premium slots on Days 37-64 as of 2026-07-22 (already-posted clips and the 2 FREE
# packs are left alone; the 3 *-behind2 variants were fixed separately). Clip params are read live
# from each pack's tools/shorts/<pack>.tsv, so this reproduces the exact cuts.
#
# Usage:  bash tools/shorts/rebuild-premium-overlays.sh
set -euo pipefail
SDIR="$(cd "$(dirname "$0")/.." && pwd)"     # tools/
DA="$(cd "$SDIR/.." && pwd)"                  # desktop-app/
ROOT="$(cd "$DA/.." && pwd)"                   # repo root
EL="$DA/node_modules/.bin/electron"

# Honest overlay copy for PREMIUM worlds (see _short-overlays.sh for the free-pack defaults).
export OV_BADGE_TEXT="Free app on Microsoft Store"
export OV_HEAD2="2 free worlds inside"

render_pack() {  # <pack> <song-abs> <fill:cover|blur> <hints:0|1> <clip>...
  local pack="$1" song="$2" fill="$3" hints="$4"; shift 4
  local frames="$DA/.cap/$pack/video" master="$DA/.cap/$pack/_batch_master.mp4"
  local out="$ROOT/promo-assets/shorts/$pack" tsv="$SDIR/shorts/$pack.tsv"
  echo "### $pack ($# clips: $*)"
  if [ ! -f "$frames/f_1019.png" ]; then
    if [ "$hints" = 1 ]; then
      HIDE_HINTS=1 EXEC='drawBanner=function(){};drawWaveAnnounce=function(){};' \
        "$EL" "$SDIR/capture-promo.js" "$pack" video </dev/null
    else
      "$EL" "$SDIR/capture-promo.js" "$pack" video </dev/null
    fi
  fi
  ffmpeg -y -framerate 30 -i "$frames/f_%04d.png" -c:v libx264 -pix_fmt yuv420p -r 30 -an "$master" </dev/null 2>/dev/null
  local fillenv=(); [ "$fill" = cover ] && fillenv=(FILL=cover)
  local clip row start dur loop hook n
  for clip in "$@"; do
    row=$(awk -F'\t' -v n="$clip" '$1==n{print;exit}' "$tsv")   # bare print keeps original tabs
    [ -z "$row" ] && { echo "  !! $clip not found in $pack.tsv — skipped"; continue; }
    start=$(printf '%s' "$row" | cut -f2); dur=$(printf '%s' "$row" | cut -f3)
    loop=$(printf '%s' "$row" | cut -f4); hook=$(printf '%s' "$row" | cut -f5)
    n=0; while [ $n -lt 4 ]; do
      env "${fillenv[@]}" bash "$SDIR/shorts-from-master.sh" "$master" "$song" "$out" "$clip" "$hook" "$start" "$dur" "$loop" </dev/null && break
      n=$((n+1)); echo "  retry $n $clip"; sleep 1
    done
    echo "  OK $clip"
  done
  rm -f "$master"
}

render_pack coast-to-coast      "$DA/wallpapers/coast-to-coast/assets/Audio/Coast-to-Coast.mp3"              blur  0 cc-nyc cc-which cc-engine
render_pack star-cruise         "$DA/wallpapers/star-cruise/assets/Audio/star-cruise.mp3"                    blur  0 sc-patrol sc-which sc-engine
render_pack dungeon-dash        "$DA/wallpapers/dungeon-dash/assets/Audio/Dungeon-Dash.mp3"                  blur  0 dd-traps dd-rate dd-engine
render_pack baobab-circuit      "$DA/wallpapers/baobab-circuit/assets/Audio/Echoes-of-the-Baobab-Circuit.mp3" blur 0 bc-poachers bc-which bc-engine
# floating-world clip names changed 2026-08-15 when the cut list was rebuilt per-scene:
# lantern-which -> lantern-night, firefly-engine -> firefly-dusk, sakura-behind dropped.
render_pack floating-world      "$DA/wallpapers/floating-world/assets/Audio/Aetherdrift.mp3"                 blur  0 lantern-night firefly-dusk dandelion-calm snow-cursor
render_pack star-cruise-cockpit "$DA/wallpapers/star-cruise-cockpit/soundtrack.mp3"                          blur  0 sk-which sk-engine sk-behind sk-fly
render_pack last-light          "$DA/wallpapers/last-light/assets/Audio/last-light.mp3"                      blur  1 ll-pov ll-engine
render_pack six-gates-of-doom   "$DA/wallpapers/six-gates-of-doom/assets/Audio/Apocalypse-of-Eternity.mp3"   blur  1 sg-rate sg-engine
echo "ALL DONE"
