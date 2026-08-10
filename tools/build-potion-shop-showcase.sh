#!/usr/bin/env bash
# Assemble the SamuelWize // Potion Shop Panic showcase, scored to a user-supplied track.
# Produces: pack thumb.png (1920x1080 Ember title hero), pack preview.gif (Ember serve+blast loop),
# and a scored 1080p showcase mp4 (full six-realm tour ending on the Celestial Sanctum dragon reveal).
# The six-realm tour is recaptured to the EXACT song length so the finale lands on the last bar.
#
# Run from desktop-app/ :
#   tools/build-potion-shop-showcase.sh "/c/Users/lazy_/Downloads/Mooglight-Symphony.mp3"
set -euo pipefail

AUDIO="${1:-assets-default}"
if [ "$AUDIO" = "assets-default" ]; then AUDIO="wallpapers/potion-shop-panic/assets/potion-shop-panic.mp3"; fi
[ -f "$AUDIO" ] || { echo "!! audio not found: $AUDIO"; exit 1; }

ELECTRON="./node_modules/.bin/electron"
PACK="wallpapers/potion-shop-panic"
OUTDIR="../Potion Shop Panic"
SILENT=".cap/psp_silent_1080p.mp4"
FINAL="$OUTDIR/potion_shop_panic_showcase_1080p.mp4"
mkdir -p "$OUTDIR"

echo ">> [1/5] Capturing 1920x1080 title hero -> $PACK/thumb.png"
"$ELECTRON" tools/capture-potion-shop-panic.js thumb

echo ">> [2/5] Capturing the Ember serve+blast loop for preview.gif"
"$ELECTRON" tools/capture-potion-shop-panic.js gif
ffmpeg -y -i .cap/psp_gif/f_%05d.png -vf "palettegen=stats_mode=diff" .cap/psp_palette.png
ffmpeg -y -i .cap/psp_gif/f_%05d.png -i .cap/psp_palette.png \
  -lavfi "paletteuse=dither=bayer:bayer_scale=3" -r 20 "$PACK/preview.gif"

LEN=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$AUDIO")
LEN_I=$(awk "BEGIN{printf \"%d\", $LEN}")
echo ">> [3/5] Track is ${LEN}s — recapturing the six-realm tour to match…"
DUR="$LEN_I" "$ELECTRON" tools/capture-potion-shop-panic.js film

echo ">> [4/5] Upscaling frames to 1080p (crisp nearest-neighbor)…"
ffmpeg -y -framerate 30 -i .cap/psp_film/f_%05d.png -vf "scale=1920:1080:flags=neighbor" \
  -c:v libx264 -pix_fmt yuv420p -crf 18 "$SILENT"

VLEN=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SILENT")
FADE=$(awk "BEGIN{print $VLEN-3}")
echo ">> [5/5] Scoring (audio fade-out at ${FADE}s) → $FINAL"
ffmpeg -y -i "$SILENT" -i "$AUDIO" \
  -filter_complex "[1:a]afade=t=out:st=${FADE}:d=3[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -shortest "$FINAL"

cp "$PACK/thumb.png" "$OUTDIR/thumb.png"
cp "$PACK/preview.gif" "$OUTDIR/preview.gif"
echo ">> DONE:"
echo "   $FINAL"
echo "   $PACK/thumb.png  +  $PACK/preview.gif"
