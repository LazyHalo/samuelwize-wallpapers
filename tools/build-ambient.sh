#!/usr/bin/env bash
# Assemble an ambient long-form video from an honest capture.
# ---------------------------------------------------------------------------
# Pairs with capture-<pack>.js runs that record ONE COMPLETE NATURAL CYCLE.
# No cuts, no edits, no transitions added here — this is an encode, not an edit.
#
#   bash tools/build-ambient.sh cloud-kingdom
#
# Run from desktop-app/.
#
# NO SCALING HAPPENS HERE. The capture is already true 3840x2160.
#   Sam's call, 1 Aug 2026: "It doesn't need to be fast, it needs to be Right."
#   Two earlier attempts were wrong — native 480x270 made the DOM chrome 8x too
#   prominent; 1080p-then-upscale was faithful but chose cheapness over fidelity
#   on a video whose entire job is showing people what they'd actually install.
#   3840x2160 is exactly 8x the 480x270 canvas, so image-rendering:pixelated does
#   the nearest-neighbour losslessly in the browser and ffmpeg touches nothing.
#   yuv420p bleeds colour across hard edges, so the master is yuv444p.
set -euo pipefail

PACK="${1:-cloud-kingdom}"

case "$PACK" in
  cloud-kingdom) CAPDIR=".cap/ck_film"; SONG="wallpapers/cloud-kingdom/assets/Audio/Pathways-Edge.mp3"; TITLE="The Cloud Kingdom" ;;
  golden-road)   CAPDIR=".cap/gr_film"; SONG="$(ls wallpapers/golden-road/assets/Audio/*.mp3 2>/dev/null | head -1)"; TITLE="STREET FORCE: The Golden Road" ;;
  *) echo "!! unknown pack: $PACK"; exit 1 ;;
esac

FPS=30
OUTDIR="promo-assets/ambient/$PACK"
OUT="$OUTDIR/${PACK}-ambient-4k.mp4"

[ -d "$CAPDIR" ]  || { echo "!! no capture at $CAPDIR — run the capture first"; exit 1; }
[ -f "$SONG" ]    || { echo "!! soundtrack not found: $SONG"; exit 1; }
mkdir -p "$OUTDIR"

FRAMES=$(ls "$CAPDIR"/f_*.png 2>/dev/null | wc -l)
[ "$FRAMES" -gt 0 ] || { echo "!! no frames in $CAPDIR"; exit 1; }
DUR=$(awk "BEGIN{printf \"%.3f\", $FRAMES/$FPS}")
echo "== $TITLE — $FRAMES frames @ ${FPS}fps = ${DUR}s"
[ -f "$CAPDIR/_capture-report.json" ] && grep -E '"runtime"|"laps"|"hitSafetyCap"' "$CAPDIR/_capture-report.json" || true

# Frames -> 4K master. Integer 8x nearest-neighbour, chroma preserved.
# The pack's OWN soundtrack, looped exactly as the <audio loop> tag loops it
# in the shipped wallpaper, trimmed to the video length. Nothing else is added.
ffmpeg -y -hide_banner \
  -framerate "$FPS" -i "$CAPDIR/f_%05d.png" \
  -stream_loop -1 -i "$SONG" \
  -filter_complex "[1:a]afade=t=out:st=$(awk "BEGIN{printf \"%.3f\", $DUR-4}"):d=4[a]" \
  -map 0:v -map "[a]" \
  -t "$DUR" \
  -c:v libx264 -preset slow -crf 17 -pix_fmt yuv444p \
  -c:a aac -b:a 256k \
  -movflags +faststart \
  "$OUT"

echo
echo "== wrote $OUT"
ls -lh "$OUT"
echo
echo "Chapter markers for the YouTube description (one per world):"
if [ -f "$CAPDIR/_capture-report.json" ]; then
  python3 - "$CAPDIR/_capture-report.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
start=r.get("startWorld",0); total=r.get("seconds",0)
def ts(s): s=int(s); return f"{s//60:02d}:{s%60:02d}"
# `to` is a real stage NAME on packs that expose one (golden-road), or an index
# on packs where laps are detected from game state (cloud-kingdom).
def label(v): return v if isinstance(v,str) else f"World {v+1}"
print(f"00:00 {label(start)}")
lap=1
for t in r.get("transitions",[]):
    # the final transition is where recording STOPS, not a chapter — drop it
    if t["seconds"] >= total-1: break
    if t["to"]==start:                     # back to the start = a new lap, not a new stage
        lap+=1
        print(f"{ts(t['seconds'])} Lap {lap} — {label(start)}")
    else:
        print(f"{ts(t['seconds'])} {label(t['to'])}")
PY
else
  echo "  (no capture report found — add them by hand)"
fi
