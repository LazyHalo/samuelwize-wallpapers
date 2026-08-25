#!/usr/bin/env bash
# Mass-produce 9:16 Shorts for a pack from a hook/cut list. The Shorts factory:
# one command -> a folder of ready-to-post vertical clips.
#   ./build-shorts.sh <pack-id> [song-path|none]
# Reads frames from   desktop-app/.cap/<pack-id>/video/f_%04d.png  (1920x1080 @30fps)
# Reads the cut list   tools/shorts/<pack-id>.tsv   (TAB-separated, '#' lines ignored):
#     name <TAB> start <TAB> dur <TAB> loop <TAB> hook
#     blossom-hook  6   10  boomerang  MY WALLPAPER|IS A GAME
# Writes  promo-assets/shorts/<pack-id>/<name>.mp4
set -euo pipefail

PACK="$1"; SONG="${2:-none}"
# shorts-from-master.sh cd's into its own dir, so a relative song path would break -> absolutize
[ "$SONG" != "none" ] && SONG="$(cd "$(dirname "$SONG")" && pwd)/$(basename "$SONG")"
SDIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SDIR/../.." && pwd)"
FRAMES="$ROOT/desktop-app/.cap/$PACK/video/f_%04d.png"
LIST="$SDIR/shorts/$PACK.tsv"
OUT="$ROOT/promo-assets/shorts/$PACK"
mkdir -p "$OUT"

[ -f "$LIST" ] || { echo "no cut list: $LIST  (copy shorts/_template.tsv)"; exit 1; }

# Overlay honesty. _short-overlays.sh defaults to the FREE-pack copy ("Free on the
# Microsoft Store" / "you can play - free"), which on a premium world reads as though
# that world were free. Only the two starter worlds are free; everything else is a paid
# add-on, so default to the premium copy and opt IN to the free copy by pack id.
# Fail-safe direction: a pack nobody listed gets the honest-but-conservative wording.
# (Regression: the Star Cruise II rebuild of 2026-08-11 shipped the free copy this way.)
case "$PACK" in
  cloud-kingdom|golden-road) ;;                                   # genuinely free worlds
  *) export OV_BADGE_TEXT="${OV_BADGE_TEXT:-Free app on Microsoft Store}"
     export OV_HEAD2="${OV_HEAD2:-2 free worlds inside}" ;;
esac

# 1. silent 16:9 master from the captured frame sequence (reused by every Short)
MASTER="$ROOT/desktop-app/.cap/$PACK/_short_master.mp4"
ffmpeg -y -framerate 30 -i "$FRAMES" -c:v libx264 -pix_fmt yuv420p -r 30 -an "$MASTER"

# 2. one Short per row in the cut list
while IFS=$'\t' read -r name start dur loop hook; do
  [ -z "${name:-}" ] && continue
  case "$name" in \#*) continue;; esac
  echo "== short: $name (start=$start dur=$dur loop=$loop) =="
  # one bad clip shouldn't abort the whole batch
  # </dev/null is load-bearing: ffmpeg inside the child reads stdin, which is the cut
  # list here, so without it the child swallows the remaining rows and the batch stops
  # after the first clip -- silently, and looking like a success.
  bash "$SDIR/shorts-from-master.sh" "$MASTER" "$SONG" "$OUT" "$name" "$hook" "$start" "$dur" "$loop" </dev/null \
    || echo "!! FAILED: $name (skipped)"
done < "$LIST"

rm -f "$MASTER"
echo "DONE -> $OUT"; ls -la "$OUT"
