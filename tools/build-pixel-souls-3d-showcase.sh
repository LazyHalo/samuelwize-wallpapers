#!/usr/bin/env bash
# Assemble a SamuelWize // Pixel Souls (3D) PLAYTHROUGH video, scored to the in-game track.
# Genuine organic autopilot run through the bespoke-3D kingdoms to the First Ashen finale. A full HARD run is
# long (deaths grind the late bosses down + mutate the world into the corrupted/restored 3D zones), so the track
# is LOOPED to the run length with a fade. Captured at native 480x270 → crisp ×4 upscale to 1080p.
# Outputs to its OWN folder so the 2D "Pixel Souls" showcase is never touched.
#
# Run from desktop-app/ :
#   tools/build-pixel-souls-3d-showcase.sh "wallpapers/pixel-souls-3d/assets/pixel-souls.mp3" hard
#   tools/build-pixel-souls-3d-showcase.sh "wallpapers/pixel-souls-3d/assets/pixel-souls.mp3" normal
set -euo pipefail

AUDIO="${1:-assets-default}"
if [ "$AUDIO" = "assets-default" ]; then AUDIO="wallpapers/pixel-souls-3d/assets/pixel-souls.mp3"; fi
[ -f "$AUDIO" ] || { echo "!! audio not found: $AUDIO"; exit 1; }
DIFF="$(echo "${2:-hard}" | tr '[:upper:]' '[:lower:]')"
[ "$DIFF" = "normal" ] || [ "$DIFF" = "hard" ] || { echo "!! difficulty must be normal|hard"; exit 1; }

ELECTRON="./node_modules/.bin/electron"
PACK="wallpapers/pixel-souls-3d"
OUTDIR="../Pixel Souls 3D"
SILENT=".cap/ps3d_silent_1080p.mp4"
FINAL="$OUTDIR/pixel_souls_3d_playthrough_${DIFF}_1080p.mp4"
mkdir -p "$OUTDIR"

# refresh the 3D pack artwork (fresh 3D-look thumb + preview)
echo ">> [art] thumb.png (title hero over the Cinder Warden showdown)"
"$ELECTRON" tools/capture-pixel-souls-3d.js thumb
echo ">> [art] preview.gif (Cinder Warden duel loop)"
"$ELECTRON" tools/capture-pixel-souls-3d.js gif
ffmpeg -y -i .cap/ps3d_gif/f_%05d.png -vf "palettegen=stats_mode=diff" .cap/ps3d_palette.png
ffmpeg -y -i .cap/ps3d_gif/f_%05d.png -i .cap/ps3d_palette.png \
  -lavfi "paletteuse=dither=bayer:bayer_scale=3,scale=480:270:flags=neighbor" -r 20 "$PACK/preview.gif"

# full HARD run plays to completion (high DUR cap); the film self-terminates at the finale
if [ "$DIFF" = "hard" ]; then HARD=1; DUR="${DUR:-1500}"; else HARD=0; DUR="${DUR:-320}"; fi
echo ">> Capturing the ${DIFF} organic playthrough (super-sampled to native 1920x1080 @ DPR4 — sharp text; plays to the First Ashen finale; DUR cap ${DUR}s)…"
HARD="$HARD" DUR="$DUR" "$ELECTRON" tools/capture-pixel-souls-3d.js film

echo ">> Encoding native-1080p frames → high-quality YouTube master (crf 15, slow)…"
ffmpeg -y -framerate 30 -i .cap/ps3d_film/f_%05d.png \
  -c:v libx264 -preset slow -crf 15 -pix_fmt yuv420p -movflags +faststart "$SILENT"

VLEN=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SILENT")
FADE=$(awk "BEGIN{print $VLEN-3}")
echo ">> Scoring (track looped to the ${VLEN}s run, fade-out at ${FADE}s) → $FINAL"
ffmpeg -y -i "$SILENT" -stream_loop -1 -i "$AUDIO" \
  -filter_complex "[1:a]afade=t=out:st=${FADE}:d=3[a]" \
  -map 0:v -map "[a]" -t "$VLEN" -c:v copy -c:a aac -b:a 192k "$FINAL"

echo ">> Bundling standalone arcade html + assets + soundtrack + artwork"
cp "$PACK/thumb.png" "$OUTDIR/thumb.png"
cp "$PACK/preview.gif" "$OUTDIR/preview.gif"
cp "$AUDIO" "$OUTDIR/soundtrack.mp3"
cp "$PACK/index.html" "$OUTDIR/pixel_souls_3d_arcade.html"
rm -rf "$OUTDIR/assets"; cp -r "$PACK/assets" "$OUTDIR/assets"   # 3D pack needs its baked PNG assets for the standalone to run
echo ">> DONE: $FINAL"
