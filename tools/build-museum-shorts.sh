#!/usr/bin/env bash
# Shorts factory for The Museum Between Worlds.
#   bash tools/build-museum-shorts.sh [song-path|none] [clip-name ...]
# Run from desktop-app/. With no clip names, builds every row in the cut list.
#
# WHY THIS EXISTS INSTEAD OF build-shorts.sh
# The Museum was captured by capture-museum-between-worlds.js, which uses its own
# convention and does NOT match what build-shorts.sh expects:
#     build-shorts.sh wants   .cap/<pack-id>/video/f_%04d.png   at 1920x1080
#     the Museum has          .cap/mbw_film/f_%05d.png          at  960x540
# Both differences are silent failures - %04d simply matches none of the 5-digit
# filenames, and a 960x540 master would yield half-resolution Shorts. So the master
# is built here the same way build-museum-showcase.sh builds its own: an INTEGER 2x
# NEAREST-NEIGHBOUR scale to 1920x1080. Never let ffmpeg pick the default scaler here
# - bicubic on 16-colour pixel art invents hundreds of off-palette colours.
#
# Everything downstream (hooks, badge, CTA, end card, boomerang, font staging) is
# shorts-from-master.sh unchanged, so these Shorts match the rest of the catalogue.
#
# Reads   tools/shorts/museum-between-worlds.tsv   (TAB-separated; '#' lines ignored)
# Writes  promo-assets/shorts/museum-between-worlds/<name>.mp4
set -euo pipefail

SONG="${1:-none}"; shift || true
# shorts-from-master.sh cd's into its own dir, so a relative song path would break -> absolutize
[ "$SONG" != "none" ] && SONG="$(cd "$(dirname "$SONG")" && pwd)/$(basename "$SONG")"

SDIR="$(cd "$(dirname "$0")" && pwd)"          # tools/
DA="$(cd "$SDIR/.." && pwd)"                    # desktop-app/
ROOT="$(cd "$DA/.." && pwd)"                    # repo root
PACK="museum-between-worlds"
FRAMES="$DA/.cap/mbw_film/f_%05d.png"
LIST="$SDIR/shorts/$PACK.tsv"
OUT="$ROOT/promo-assets/shorts/$PACK"
MASTER="$DA/.cap/mbw_film/_short_master.mp4"

# The Museum is a PREMIUM pack. The app is free; this world is not. Same honest overlay
# copy the other premium packs were re-rendered with on 2026-07-22 - do not fall back to
# the free-pack defaults in _short-overlays.sh ("Free on the Microsoft Store"), which
# would read as though the pack itself were free.
export OV_BADGE_TEXT="${OV_BADGE_TEXT:-Free app on Microsoft Store}"
export OV_HEAD2="${OV_HEAD2:-2 free worlds inside}"

[ -f "$LIST" ] || { echo "no cut list: $LIST"; exit 1; }
ls "$DA/.cap/mbw_film/f_00000.png" >/dev/null || { echo "no frames in .cap/mbw_film - re-capture with tools/capture-museum-between-worlds.js film"; exit 1; }
mkdir -p "$OUT"

# 1. silent 16:9 1080p master, integer 2x nearest-neighbour (reused by every Short)
if [ ! -f "$MASTER" ]; then
  echo "== building master (960x540 -> 1920x1080, 2x neighbor) =="
  ffmpeg -y -v error -framerate 30 -i "$FRAMES" \
    -vf "scale=1920:1080:flags=neighbor" \
    -c:v libx264 -pix_fmt yuv420p -r 30 -an "$MASTER" </dev/null
fi

# 2. one Short per requested row (default: all rows)
WANT=("$@")
while IFS=$'\t' read -r name start dur loop hook; do
  [ -z "${name:-}" ] && continue
  case "$name" in \#*) continue;; esac
  if [ ${#WANT[@]} -gt 0 ]; then
    match=0; for w in "${WANT[@]}"; do [ "$w" = "$name" ] && match=1; done
    [ $match -eq 1 ] || continue
  fi
  echo "== short: $name (start=$start dur=$dur loop=$loop) =="
  # one bad clip shouldn't abort the batch - batches usually run unattended
  bash "$SDIR/shorts-from-master.sh" "$MASTER" "$SONG" "$OUT" "$name" "$hook" "$start" "$dur" "$loop" \
    || echo "!! FAILED: $name (skipped)"
done < "$LIST"

# Master is ~200s of 1080p and rebuilds in a couple of minutes; keep it while iterating
# on cut points, delete it when the batch is final.
echo
echo "DONE -> $OUT"; ls -la "$OUT"
echo "master kept at $MASTER (delete when the cut list is settled)"
