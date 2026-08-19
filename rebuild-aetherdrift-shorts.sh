#!/usr/bin/env bash
# One-shot rebuild of the Aetherdrift / floating-world Shorts.
# Run from Git Bash:   cd desktop-app && ./rebuild-aetherdrift-shorts.sh
#
# Capture -> build -> retire the old clips -> generate contact sheets you can eyeball.
# Safe to re-run; every step overwrites cleanly.
set -euo pipefail
cd "$(dirname "$0")"

PACK=floating-world
OUT="../promo-assets/shorts/$PACK"
VERIFY="$OUT/_verify"
SONG="wallpapers/$PACK/assets/Audio/Aetherdrift.mp3"

echo "=============================================="
echo " 1/4  CAPTURE  (4s title + 6x5s worlds + 2 rolls = 50s, 1500 frames)"
echo "=============================================="
# SCENE_API=wp  : this pack has no keydown handler; scenes switch via __wp.setWorld()
# ROLL          : append snow->firefly and dandelion->lantern cross-fade segments
# ROLL_PRIME    : pack dwells 20s before fading; cue the fade 1.5s in instead of filming the wait
SCENE_API=wp ROLL="3:8,5:8" ROLL_PRIME='holdT=18.5' \
  node_modules/.bin/electron tools/capture-promo.js "$PACK" video

FRAMES=$(ls .cap/$PACK/video/f_*.png 2>/dev/null | wc -l)
echo "captured $FRAMES frames"
[ "$FRAMES" -eq 1500 ] || { echo "!! expected 1500 frames, got $FRAMES — cut list will not line up. STOPPING."; exit 1; }

echo
echo "=============================================="
echo " 2/4  BUILD SHORTS"
echo "=============================================="
tools/build-shorts.sh "$PACK" "$SONG"

echo
echo "=============================================="
echo " 3/4  RETIRE THE OLD MISLABELLED CLIPS"
echo "=============================================="
for old in sakura-behind firefly-engine lantern-which sakura-isagame maple-pov; do
  if [ -f "$OUT/$old.mp4" ]; then rm -f "$OUT/$old.mp4"; echo "  removed $old.mp4"; fi
done

echo
echo "=============================================="
echo " 4/4  CONTACT SHEETS"
echo "=============================================="
rm -rf "$VERIFY"; mkdir -p "$VERIFY"
for f in "$OUT"/*.mp4; do
  name=$(basename "$f" .mp4)
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
  [ -n "$dur" ] || { echo "  !! could not probe $name, skipping"; continue; }
  rm -f /tmp/_cs_*.png
  # 6 evenly-spaced frames across the clip — on the rolls this straddles the cross-fade
  for i in 0 1 2 3 4 5; do
    t=$(awk -v d="$dur" -v i="$i" 'BEGIN{printf "%.2f", d*(i+0.5)/6}')
    ffmpeg -v error -ss "$t" -i "$f" -frames:v 1 \
      -vf "scale=270:480:flags=neighbor" "/tmp/_cs_$i.png" -y
  done
  ffmpeg -v error -i "/tmp/_cs_%d.png" -filter_complex "tile=6x1" "$VERIFY/$name.png" -y
  echo "  $name.png   (${dur}s)"
done

echo
echo "DONE. Six clips in  promo-assets/shorts/$PACK/"
echo "Contact sheets to check in  promo-assets/shorts/$PACK/_verify/"
echo
echo "What to look for:"
echo "  snow-cursor     all six frames = winter"
echo "  firefly-dusk    all six frames = dusk with fireflies"
echo "  dandelion-calm  all six frames = wishing field"
echo "  lantern-night   all six frames = festival lanterns"
echo "  firefly-roll    starts snow, ends firefly, cross-fade in the middle"
echo "  lantern-roll    starts dandelion, ends lantern, cross-fade in the middle"
