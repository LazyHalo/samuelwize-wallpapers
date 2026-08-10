#!/usr/bin/env bash
# Assemble the SamuelWize // The Museum Between Worlds release package:
#   - pack art:  thumb.png (1920x1080 story cover: a restored painting, a fading one,
#                and WISP waiting beside it with that world's light) + preview.gif (480x270 loop)
#   - showcase:  a scored 1080p film of a GENUINE autopilot tour that restores all six
#                paintings end-to-end (no teleports, no scripted camera cuts)
#   - bundle:    standalone html + soundtrack + artwork, ready to ship
#
# Run from desktop-app/ :
#   tools/build-museum-showcase.sh
#   DUR=200 tools/build-museum-showcase.sh "wallpapers/museum-between-worlds/assets/the-museum.mp3"
set -euo pipefail

AUDIO="${1:-wallpapers/museum-between-worlds/assets/the-museum.mp3}"
[ -f "$AUDIO" ] || { echo "!! audio not found: $AUDIO"; exit 1; }

ELECTRON="./node_modules/.bin/electron"
PACK="wallpapers/museum-between-worlds"
OUTDIR="../The Museum Between Worlds"
SILENT=".cap/mbw_silent_1080p.mp4"
FINAL="$OUTDIR/museum_between_worlds_showcase_1080p.mp4"
DUR="${DUR:-200}"                  # a full tour restores all six in ~160-185s; 200 leaves headroom
mkdir -p "$OUTDIR"

echo ">> [art] 1920x1080 story cover (painting I living · II fading · WISP waiting) -> $PACK/thumb.png"
"$ELECTRON" tools/capture-museum-between-worlds.js thumb
cp .cap/mbw_thumb/cover.png "$PACK/thumb.png"

echo ">> [art] mid-course loop -> $PACK/preview.gif"
"$ELECTRON" tools/capture-museum-between-worlds.js gif
ffmpeg -y -v error -i .cap/mbw_gif/f_%05d.png -vf "palettegen=stats_mode=diff" .cap/mbw_palette.png
ffmpeg -y -v error -i .cap/mbw_gif/f_%05d.png -i .cap/mbw_palette.png \
  -lavfi "paletteuse=dither=bayer:bayer_scale=3" -r 20 "$PACK/preview.gif"

echo ">> [film] capturing a ${DUR}s organic autopilot tour (hub -> all six paintings restored)…"
DUR="$DUR" "$ELECTRON" tools/capture-museum-between-worlds.js film

echo ">> upscaling frames to 1080p (crisp nearest-neighbour)…"
ffmpeg -y -v error -framerate 30 -i .cap/mbw_film/f_%05d.png -vf "scale=1920:1080:flags=neighbor" \
  -c:v libx264 -pix_fmt yuv420p -crf 18 "$SILENT"

VLEN=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SILENT")
FADE=$(awk "BEGIN{print $VLEN-4}")
echo ">> scoring with 'The Museum' (looped to ${VLEN}s, fade-out at ${FADE}s) -> $FINAL"
ffmpeg -y -v error -i "$SILENT" -stream_loop -1 -i "$AUDIO" \
  -filter_complex "[1:a]afade=t=out:st=${FADE}:d=4[a]" \
  -map 0:v -map "[a]" -t "$VLEN" -c:v copy -c:a aac -b:a 192k "$FINAL"

echo ">> bundling release package -> $OUTDIR"
cp "$PACK/thumb.png"   "$OUTDIR/thumb.png"
cp "$PACK/preview.gif" "$OUTDIR/preview.gif"
cp "$AUDIO"            "$OUTDIR/soundtrack.mp3"
cp "$PACK/index.html"  "$OUTDIR/museum_between_worlds.html"
mkdir -p "$OUTDIR/assets"; cp "$AUDIO" "$OUTDIR/assets/the-museum.mp3"

echo ">> DONE"
ls -la "$OUTDIR"
