#!/usr/bin/env bash
# Shorts for a Wisp and Dorothy pack. Same framing as every other pack (shorts-from-master.sh: blur-fill 9:16,
# timed hook, Store badge, end card) but no capture step: each scene's rendered clip IS its master.
#   tools/wisp-dorothy/build-shorts.sh "<Pack folder>"        (run from desktop-app/)
# Reads   <Pack folder>/wallpaper-src/pack.json        (slug)
#         <Pack folder>/samples/<scene>-preview.mp4    (one per scene, made by build.mjs VIDEO=...)
#         tools/shorts/<slug>.tsv                       name(=scene id) TAB start TAB dur TAB loop TAB hook
#         wallpapers/<slug>/wallpaper.json              price -> honest end-card copy
#         wallpapers/<slug>/assets/Audio/*.mp3          the soundtrack (always pass the song)
# Writes  promo-assets/shorts/<slug>/<scene>.mp4
set -euo pipefail
PACKDIR="$1"
SDIR="$(cd "$(dirname "$0")/.." && pwd)"          # desktop-app/tools
ROOT="$(cd "$SDIR/../.." && pwd)"                 # project root
PACK="$ROOT/$PACKDIR"
SLUG="$(sed -n 's/.*"slug": *"\([^"]*\)".*/\1/p' "$PACK/wallpaper-src/pack.json")"
LIST="$SDIR/shorts/$SLUG.tsv"
OUT="$ROOT/promo-assets/shorts/$SLUG"
SONG="$(ls "$ROOT/desktop-app/wallpapers/$SLUG/assets/Audio/"*.mp3 | head -1)"
PRICE="$(sed -n 's/.*"price": *"\([^"]*\)".*/\1/p' "$ROOT/desktop-app/wallpapers/$SLUG/wallpaper.json")"
[ -f "$LIST" ] && [ -n "$SLUG" ] && [ -f "$SONG" ] || { echo "missing cut list / slug / song"; exit 1; }
mkdir -p "$OUT"
# Overlay honesty: these packs are NOT interactive (never "play"), and the end card states the real price.
export OV_BADGE_TEXT="Free app on Microsoft Store"
export OV_HEAD1="Living wallpaper"
if [ "$PRICE" = "Free" ]; then export OV_HEAD2="free in the app"; else export OV_HEAD2="$PRICE add-on in the app"; fi
n=0
while IFS=$'\t' read -r name start dur loop hook; do
  [ -z "${name:-}" ] && continue
  case "$name" in \#*) continue;; esac
  n=$((n+1))
  echo "== $SLUG/$name (start=$start dur=$dur) =="
  # a different stretch of the song for each Short; </dev/null so the child's ffmpeg can't eat the list
  SONG_SS=$(( (n * 17) % 90 )) bash "$SDIR/shorts-from-master.sh" "$PACK/samples/$name-preview.mp4" "$SONG" "$OUT" "$name" "$hook" "$start" "$dur" "$loop" </dev/null \
    || echo "!! FAILED: $name (skipped)"
done < "$LIST"
echo "DONE -> $OUT ($n rows)"; ls "$OUT"
