#!/usr/bin/env bash
# Build scored social-video deliverables for a captured pack.
#   ./build-promo-videos.sh <pack-id> <song-path|none> [seconds]
# Reads frames from   desktop-app/.cap/<pack-id>/video/f_%04d.png  (1920x1080 @30fps)
# Renders a silent 16:9 master, then frames it (solid brand backdrop + CTA) via
# social-from-master.sh into  promo-assets/videos/<pack-id>/<pack-id>-{wide,square,reel}.mp4
set -euo pipefail

PACK="$1"; SONG="${2:-none}"; DUR="${3:-34}"
SDIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SDIR/../.." && pwd)"
FRAMES="$ROOT/desktop-app/.cap/$PACK/video/f_%04d.png"
OUT="$ROOT/promo-assets/videos/$PACK"
mkdir -p "$OUT"

# 1. silent 16:9 master from the frame sequence
MASTER="$ROOT/desktop-app/.cap/$PACK/_master.mp4"
ffmpeg -y -framerate 30 -i "$FRAMES" -c:v libx264 -pix_fmt yuv420p -r 30 -an "$MASTER"

# 2. frame + score into wide / square / reel (single source of truth)
bash "$SDIR/social-from-master.sh" "$MASTER" "$SONG" "$OUT" "$PACK" "$DUR"

rm -f "$MASTER"
echo "DONE -> $OUT"; ls -la "$OUT"
