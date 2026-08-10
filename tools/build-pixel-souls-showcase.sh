#!/usr/bin/env bash
# Assemble a SamuelWize // Pixel Souls PLAYTHROUGH video, scored to the in-game track.
# The film is a genuine organic autopilot run (no teleports) that plays through the kingdoms to the First Ashen
# finale; because a full run is longer than the song, the track is looped to the run length with a fade — so
# these are saved as per-difficulty *playthrough* files (not a song-length showcase).
#
# Run from desktop-app/ :
#   tools/build-pixel-souls-showcase.sh "wallpapers/pixel-souls/assets/pixel-souls.mp3" normal
#   tools/build-pixel-souls-showcase.sh "wallpapers/pixel-souls/assets/pixel-souls.mp3" hard
# Normal also (re)generates the pack thumb.png/preview.gif + the standalone arcade bundle; Hard only renders its playthrough.
set -euo pipefail

AUDIO="${1:-assets-default}"
if [ "$AUDIO" = "assets-default" ]; then AUDIO="wallpapers/pixel-souls/assets/pixel-souls.mp3"; fi
[ -f "$AUDIO" ] || { echo "!! audio not found: $AUDIO"; exit 1; }
DIFF="$(echo "${2:-normal}" | tr '[:upper:]' '[:lower:]')"
[ "$DIFF" = "normal" ] || [ "$DIFF" = "hard" ] || { echo "!! difficulty must be normal|hard"; exit 1; }

ELECTRON="./node_modules/.bin/electron"
PACK="wallpapers/pixel-souls"
OUTDIR="../Pixel Souls"
SILENT=".cap/ps_silent_1080p.mp4"
FINAL="$OUTDIR/pixel_souls_playthrough_${DIFF}_1080p.mp4"
mkdir -p "$OUTDIR"

if [ "$DIFF" = "normal" ]; then
  echo ">> [art] Capturing 1920x1080 title hero -> $PACK/thumb.png"
  "$ELECTRON" tools/capture-pixel-souls.js thumb
  echo ">> [art] Capturing the Cinder Warden duel loop for preview.gif"
  "$ELECTRON" tools/capture-pixel-souls.js gif
  ffmpeg -y -i .cap/ps_gif/f_%05d.png -vf "palettegen=stats_mode=diff" .cap/ps_palette.png
  ffmpeg -y -i .cap/ps_gif/f_%05d.png -i .cap/ps_palette.png \
    -lavfi "paletteuse=dither=bayer:bayer_scale=3" -r 20 "$PACK/preview.gif"
fi

# a full Hard run (grinding every late boss) is ~15min; cap the Hard clip to show the deadly ramp + corruption
if [ "$DIFF" = "hard" ]; then HARD=1; DUR=270; else HARD=0; DUR=260; fi
echo ">> Capturing the ${DIFF} organic playthrough (plays through toward the First Ashen finale)…"
HARD="$HARD" DUR="$DUR" "$ELECTRON" tools/capture-pixel-souls.js film     # self-terminates at the finale

echo ">> Upscaling frames to 1080p (crisp nearest-neighbor)…"
ffmpeg -y -framerate 30 -i .cap/ps_film/f_%05d.png -vf "scale=1920:1080:flags=neighbor" \
  -c:v libx264 -pix_fmt yuv420p -crf 18 "$SILENT"

VLEN=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SILENT")
FADE=$(awk "BEGIN{print $VLEN-3}")
echo ">> Scoring (track looped to the ${VLEN}s run, fade-out at ${FADE}s) → $FINAL"
ffmpeg -y -i "$SILENT" -stream_loop -1 -i "$AUDIO" \
  -filter_complex "[1:a]afade=t=out:st=${FADE}:d=3[a]" \
  -map 0:v -map "[a]" -t "$VLEN" -c:v copy -c:a aac -b:a 192k "$FINAL"

if [ "$DIFF" = "normal" ]; then
  echo ">> Bundling standalone arcade html + soundtrack + artwork"
  cp "$PACK/thumb.png" "$OUTDIR/thumb.png"
  cp "$PACK/preview.gif" "$OUTDIR/preview.gif"
  cp "$AUDIO" "$OUTDIR/soundtrack.mp3"
  cp "$PACK/index.html" "$OUTDIR/pixel_souls_arcade.html"
  mkdir -p "$OUTDIR/assets"; cp "$AUDIO" "$OUTDIR/assets/pixel-souls.mp3"
fi
echo ">> DONE: $FINAL"
