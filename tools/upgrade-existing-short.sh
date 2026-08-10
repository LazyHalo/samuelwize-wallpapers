#!/usr/bin/env bash
# Retro-fit an ALREADY-FINISHED 1080x1920 Short with the new brand furniture,
# WITHOUT recompositing (the source capture frames are gone). It overlays ONLY
# the NEW elements on top of the existing clip, so the burned-in hook / logo /
# gameplay stay exactly as they were (no double text):
#   * a persistent, centered Microsoft Store badge (baseline y~=1400), and
#   * a last-~3s end card (55% scrim + logo + benefit headline + URL + big badge).
# It is composition-agnostic (works for old blur-fill OR cover-fill clips) and
# matches the styling baked into shorts-from-master.sh so old & new look alike.
#
#   ./upgrade-existing-short.sh <in.mp4> <out.mp4>
# Preserves original duration + audio; re-encodes h264 yuv420p +faststart @30fps.
set -euo pipefail

IN="$1"; OUT="$2"
SDIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SDIR/../.." && pwd)"
LOGO="$ROOT/SamuelWize-CRT-logo-160.png"
# shellcheck source=_short-overlays.sh
source "$SDIR/_short-overlays.sh"

# Reuse a prebuilt asset dir if the caller exports OV_ASSETS (batch speed),
# otherwise build a private temp set for this one clip.
if [ -n "${OV_ASSETS:-}" ] && [ -f "${OV_ASSETS}/badge_small.png" ]; then
  A="$OV_ASSETS"
else
  A="$(mktemp -d)"; trap 'rm -rf "$A"' EXIT
  ov_build_assets "$A" "$LOGO"
fi

# --- timing -------------------------------------------------------------------
DUR=$(ffprobe -v error -select_streams v:0 -show_entries format=duration \
        -of default=noprint_wrappers=1:nokey=1 "$IN")
DUR=${DUR%.*}; [ -z "$DUR" ] && DUR=20
# end card = last ~3s (shrink for very short clips); stagger the reveals
EC=$(awk "BEGIN{d=$DUR; s=d-3; print (s<1)?d*0.6:s}")
EC1=$(awk "BEGIN{print $EC+0.2}")   # logo
EC2=$(awk "BEGIN{print $EC+0.5}")   # headline line 1
EC3=$(awk "BEGIN{print $EC+0.7}")   # headline line 2
EC4=$(awk "BEGIN{print $EC+1.0}")   # url
EC5=$(awk "BEGIN{print $EC+1.3}")   # big store badge (pulses)

# --- filtergraph --------------------------------------------------------------
# inputs: 0 clip | 1 badge_small | 2 scrim | 3 logo | 4 head1 | 5 head2 | 6 url | 7 badge_large
# End-card copy sits LOWER than the fresh-render layout on purpose: the existing
# clip's hook is permanently burned into the top, so we place our card in the
# clear mid/lower band (still inside safe y[270,1440]) to avoid clashing with it.
FG="\
[1:v]fade=t=out:st=${EC}:d=0.4:alpha=1[bs];\
[0:v][bs]overlay=x=(W-w)/2:y=1360[v1];\
[2:v]fade=t=in:st=${EC}:d=0.4:alpha=1[sc];\
[v1][sc]overlay=0:0:enable='gte(t,${EC})'[v2];\
[3:v]fade=t=in:st=${EC1}:d=0.4:alpha=1[lg];\
[v2][lg]overlay=x=(W-w)/2:y=520:enable='gte(t,${EC1})'[v3];\
[4:v]fade=t=in:st=${EC2}:d=0.4:alpha=1[h1];\
[v3][h1]overlay=0:770:enable='gte(t,${EC2})'[v4];\
[5:v]fade=t=in:st=${EC3}:d=0.4:alpha=1[h2];\
[v4][h2]overlay=0:905:enable='gte(t,${EC3})'[v5];\
[6:v]fade=t=in:st=${EC4}:d=0.4:alpha=1[u];\
[v5][u]overlay=0:1075:enable='gte(t,${EC4})'[v6];\
[7:v]fade=t=in:st=${EC5}:d=0.4:alpha=1[bl];\
[v6][bl]overlay=x=(W-w)/2:y='1240+6*sin(2*PI*(t-${EC5})*1.1)':enable='gte(t,${EC5})'[v]"

ffmpeg -y -i "$IN" \
  -loop 1 -i "$A/badge_small.png" \
  -loop 1 -i "$A/scrim.png" \
  -loop 1 -i "$A/logo_end.png" \
  -loop 1 -i "$A/head1.png" \
  -loop 1 -i "$A/head2.png" \
  -loop 1 -i "$A/url.png" \
  -loop 1 -i "$A/badge_large.png" \
  -filter_complex "$FG" \
  -map "[v]" -map 0:a? \
  -t "$DUR" -c:v libx264 -preset veryfast -pix_fmt yuv420p -r 30 -c:a copy -movflags +faststart \
  "$OUT" 2>/dev/null

echo "UPGRADED -> $OUT (${DUR}s)"
