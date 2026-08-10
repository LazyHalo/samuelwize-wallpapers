#!/usr/bin/env bash
# Frame a 16:9 master video into social deliverables with a SOLID brand backdrop,
# gold accent rules, logo, and Press Start 2P call-to-action text.
#   ./social-from-master.sh <master.mp4> <song|none> <out-dir> <prefix> [secs]
# Produces  <out-dir>/<prefix>-{wide-16x9,square-1x1,reel-9x16}.mp4
# Single source of truth for vertical/square framing — used by build-promo-videos.sh
# (per pack) and directly for the hero. CTA lines override via env: CTA1 CTA2 CTA3.
set -euo pipefail

MASTER="$1"; SONG="${2:-none}"; OUTDIR="$3"; PREFIX="$4"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDIR="$(cd "$(dirname "$0")" && pwd)"
LOGO="$ROOT/SamuelWize-CRT-logo-160.png"
FONTSRC="$ROOT/Coast to Coast/_video/PressStart2P.ttf"
mkdir -p "$OUTDIR"

# drawtext needs a fontfile path free of spaces/drive-colon -> stage a relative copy
cp -f "$FONTSRC" "$SDIR/_pixel.ttf"
cd "$SDIR"                                   # so fontfile=_pixel.ttf resolves cleanly

DUR="${5:-}"
if [ -z "$DUR" ]; then
  DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$MASTER"); DUR=${DUR%.*}
fi
FADE=$((DUR-2))

# brand palette
GOLD=0xF4D35E; RULE=0xD4AF37; WHITE=0xF2F2F2; MUTE=0x9AA6BA; BG=0x0B0E1A
C1="${CTA1:-FREE}"; C2="${CTA2:-LIVING WALLPAPER}"; C3="${CTA3:-WINDOWS APP - LINK IN BIO}"

# optional song input (#2) + output audio args (paths may contain spaces -> arrays)
SONGIN=(); AMAP=()
if [ "$SONG" != "none" ]; then
  SONGIN=(-i "$SONG")
  AMAP=(-map "2:a" -af "afade=t=out:st=${FADE}:d=2" -c:a aac -b:a 192k)
fi

vencode=(-t "$DUR" -c:v libx264 -pix_fmt yuv420p -r 30 -movflags +faststart)

echo "== $PREFIX : 16:9 wide =="
ffmpeg -y -i "$MASTER" -i "$LOGO" "${SONGIN[@]}" \
  -filter_complex "[1:v]scale=72:72[lg];[0:v][lg]overlay=W-w-24:24[v]" \
  -map "[v]" "${AMAP[@]}" "${vencode[@]}" "$OUTDIR/$PREFIX-wide-16x9.mp4"

echo "== $PREFIX : 1:1 square =="
ffmpeg -y -i "$MASTER" -i "$LOGO" "${SONGIN[@]}" \
  -filter_complex "color=c=${BG}:s=1080x1080:r=30[bg];[0:v]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1[c1];[c1]drawbox=x=60:y=230:w=960:h=3:color=${RULE}:t=fill,drawbox=x=60:y=846:w=960:h=3:color=${RULE}:t=fill[c2];[1:v]scale=120:120[lg];[c2][lg]overlay=(W-w)/2:60[c3];[c3]drawtext=fontfile=_pixel.ttf:text='${C1} ${C2}':fontcolor=${GOLD}:fontsize=26:x=(w-text_w)/2:y=900,drawtext=fontfile=_pixel.ttf:text='${C3}':fontcolor=${MUTE}:fontsize=17:x=(w-text_w)/2:y=952[v]" \
  -map "[v]" "${AMAP[@]}" "${vencode[@]}" "$OUTDIR/$PREFIX-square-1x1.mp4"

echo "== $PREFIX : 9:16 reel =="
ffmpeg -y -i "$MASTER" -i "$LOGO" "${SONGIN[@]}" \
  -filter_complex "color=c=${BG}:s=1080x1920:r=30[bg];[0:v]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1[c1];[c1]drawbox=x=60:y=650:w=960:h=3:color=${RULE}:t=fill,drawbox=x=60:y=1267:w=960:h=3:color=${RULE}:t=fill[c2];[1:v]scale=190:190[lg];[c2][lg]overlay=(W-w)/2:300[c3];[c3]drawtext=fontfile=_pixel.ttf:text='${C1}':fontcolor=${GOLD}:fontsize=86:x=(w-text_w)/2:y=1420,drawtext=fontfile=_pixel.ttf:text='${C2}':fontcolor=${WHITE}:fontsize=34:x=(w-text_w)/2:y=1540,drawtext=fontfile=_pixel.ttf:text='${C3}':fontcolor=${MUTE}:fontsize=20:x=(w-text_w)/2:y=1620[v]" \
  -map "[v]" "${AMAP[@]}" "${vencode[@]}" "$OUTDIR/$PREFIX-reel-9x16.mp4"

echo "DONE -> $OUTDIR ($PREFIX, ${DUR}s)"
