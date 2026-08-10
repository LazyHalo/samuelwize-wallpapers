#!/usr/bin/env bash
# Assemble the SamuelWize // Fishing in Hell showcase, scored to a user-supplied track.
# Recaptures the six-sea tour to the EXACT song length (so the Ivory Silence finale lands
# on the last bar), upscales to 1080p, and muxes the audio with a 3s fade-out.
#
# Run from desktop-app/ :
#   tools/build-fishing-showcase.sh "../Fishing in Hell/soundtrack.mp3"
set -euo pipefail

AUDIO="${1:?Usage: build-fishing-showcase.sh <path-to-soundtrack.mp3>}"
ELECTRON="./node_modules/.bin/electron"
OUTDIR="../Fishing in Hell"
SILENT=".cap/fish_silent_1080p.mp4"
FINAL="$OUTDIR/fishing_in_hell_showcase_1080p.mp4"

LEN=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$AUDIO")
LEN_I=$(awk "BEGIN{printf \"%d\", $LEN}")
echo ">> Track is ${LEN}s — recapturing the six-sea tour to match…"
DUR="$LEN_I" "$ELECTRON" tools/capture-fishing-in-hell.js film

echo ">> Upscaling frames to 1080p…"
ffmpeg -y -framerate 30 -i .cap/fish_film/f_%05d.png -vf "scale=1920:1080:flags=neighbor" \
  -c:v libx264 -pix_fmt yuv420p -crf 18 "$SILENT"

VLEN=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SILENT")
FADE=$(awk "BEGIN{print $VLEN-3}")
echo ">> Scoring (audio fade-out at ${FADE}s) → $FINAL"
ffmpeg -y -i "$SILENT" -i "$AUDIO" \
  -filter_complex "[1:a]afade=t=out:st=${FADE}:d=3[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -shortest "$FINAL"

echo ">> DONE: $FINAL"
