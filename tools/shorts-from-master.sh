#!/usr/bin/env bash
# Frame a 16:9 master into a SCROLL-STOPPING 9:16 Short (discovery asset, not the
# letterboxed reel from social-from-master.sh). Full-bleed blur-fill so the whole
# scene stays visible while the frame is filled, a TIMED burned-in hook up top,
# small brand logo + website CTA at the bottom, a persistent Microsoft Store badge,
# and a 3s end card. Optional seamless boomerang loop.
#   ./shorts-from-master.sh <master.mp4> <song|none> <out-dir> <name> <hook> [start] [dur] [loop]
#     <hook>   hook text; split into lines on '|'  e.g. "MY WALLPAPER|IS A GAME"
#     start    seconds into master to begin the clip   (default 0)
#     dur      length of the clip in seconds           (default 12; boomerang doubles it)
#     loop     none (default) | boomerang  (forward+reverse for a seamless loop)
# Produces  <out-dir>/<name>.mp4   (1080x1920, h264, +faststart)
#
# UPGRADE (2026-07): now bakes brand furniture on top of the composited master:
#   * TIMED hook (fades in by 0.3s, holds, fades out by ~3.3s) - no longer full-clip static
#   * bottom CTA is the concrete site "samuelwizewallpapers.co.uk" (was "LINK IN BIO")
#   * a PERSISTENT centered Microsoft Store badge (baseline y~=1400)
#   * an END CARD in the last ~3s: 55% scrim over LIVE footage + logo + benefit
#     headline + URL + a larger, gently pulsing Store badge (staggered fade-ins)
#   * every text element carries a legibility backer box
# Badge + end-card styling live in _short-overlays.sh so freshly-rendered Shorts
# and retro-fitted ones (upgrade-existing-short.sh) look identical.
# Done in two internal passes: (1) composite base + bottom logo + CTA, (2) overlay
# the hook/badge/end card. CLI + inputs are unchanged.
set -euo pipefail

MASTER="$1"; SONG="${2:-none}"; OUTDIR="$3"; NAME="$4"; HOOK="${5:-}"
START="${6:-0}"; DUR="${7:-12}"; LOOP="${8:-none}"
# Bottom CTA is now the real site (override via env if desired)
CTA="${CTA:-samuelwizewallpapers.co.uk}"

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDIR="$(cd "$(dirname "$0")" && pwd)"
LOGO="$ROOT/SamuelWize-CRT-logo-160.png"
[ -f "$LOGO" ] || LOGO="$ROOT/brand-assets/SamuelWize-CRT-logo-160.png"   # asset moved to brand-assets/
FONTSRC="$ROOT/Coast to Coast/_video/PressStart2P.ttf"
mkdir -p "$OUTDIR"
# shellcheck source=_short-overlays.sh
source "$SDIR/_short-overlays.sh"

# drawtext needs a fontfile path free of spaces/drive-colon -> stage relative copies in $SDIR.
# (On Windows+GitBash, an absolute MSYS path like /c/... makes ffmpeg drawtext fall back to
#  fontconfig and fail; a CWD-relative filename is the portable form.)
cp -f "$FONTSRC" "$SDIR/_pixel.ttf"
PIXEL="_pixel.ttf"
# Stage a bold sans locally too (badge + end-card text). Prefer Poppins if present, else a
# Windows bold sans. OV_FONT_SANS (used by _short-overlays.sh) is set to the relative copy.
if [ ! -f "$SDIR/_sans.ttf" ]; then
  for c in /usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf \
           /c/Windows/Fonts/segoeuib.ttf /c/Windows/Fonts/arialbd.ttf; do
    [ -f "$c" ] && { cp -f "$c" "$SDIR/_sans.ttf"; break; }
  done
fi
# Force the staged local copy: _short-overlays.sh defaults OV_FONT_SANS to a Linux Poppins
# path at source time, and drawtext SEGFAULTS this ffmpeg build when the fontfile is missing.
[ -f "$SDIR/_sans.ttf" ] && export OV_FONT_SANS="_sans.ttf"
cd "$SDIR"

# brand palette
GOLD=0xF4D35E; WHITE=0xF2F2F2; MUTE=0x9AA6BA; BG=0x0B0E1A

# scratch for pre-rendered overlay PNGs (store pill, scrim, end-card plates, hook)
A="$(mktemp -d)"; trap 'rm -rf "$A"' EXIT
ov_build_assets "$A" "$LOGO"

# ================================================================= PASS 1 =====
# Composite the 16:9 master into the 9:16 canvas + bottom logo + bottom CTA.
# (No hook here - the hook is a TIMED overlay applied in pass 2.)
SEG="[0:v]"
PRE=""
if [ "$LOOP" = "boomerang" ]; then
  PRE="[0:v]split=2[fwd][rv];[rv]reverse[rvd];[fwd][rvd]concat=n=2:v=1:a=0[seg];"
  SEG="[seg]"
fi

# FILL=cover -> zoom-crop gameplay to fill the whole 9:16 frame (no bands; keeps the
# center, which drops edge HUD/minimap/watermark on first-person packs). Default = blur-fill:
# blurred zoom-cover background + sharp fit-width foreground (whole scene stays visible).
if [ "${FILL:-}" = "cover" ] || [ "${FILL:-}" = "1" ]; then
  FG="${PRE}${SEG}scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,eq=saturation=1.08[base];\
[1:v]scale=150:150[lg];\
[base][lg]overlay=(W-w)/2:H-h-150[wl]"
else
  FG="${PRE}${SEG}split=2[bgsrc][fgsrc];\
[bgsrc]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=22:2,eq=brightness=-0.20:saturation=1.12[bg];\
[fgsrc]scale=1080:-2[fg];\
[bg][fg]overlay=(W-w)/2:(H-h)/2[base];\
[1:v]scale=150:150[lg];\
[base][lg]overlay=(W-w)/2:H-h-150[wl]"
fi
# bottom CTA (persistent, static) pinned just under the logo, with backer box
CTAE="${CTA//\\/\\\\}"; CTAE="${CTAE//:/\\:}"; CTAE="${CTAE//%/\\%}"
FG="$FG;[wl]drawtext=fontfile=_pixel.ttf:text='${CTAE}':fontcolor=${WHITE}:fontsize=26:x=(w-text_w)/2:y=h-90:box=1:boxcolor=${BG}@0.5:boxborderw=12[v]"

# awk, not $((...)): bash arithmetic is integer-only and dies on a fractional dur
# ("4.2*2: invalid arithmetic operator"), which under set -e kills the row. Integers
# still print as integers, so existing cut lists are byte-identical.
TOTAL="$DUR"
[ "$LOOP" = "boomerang" ] && TOTAL=$(awk -v d="$DUR" 'BEGIN{t=d*2; printf (t==int(t))?"%d":"%g", t}')
BASE="$A/_base.mp4"
ffmpeg -y -ss "$START" -t "$DUR" -i "$MASTER" -i "$LOGO" \
  -filter_complex "$FG" -map "[v]" -an \
  -t "$TOTAL" -c:v libx264 -preset veryfast -pix_fmt yuv420p -r 30 "$BASE" 2>/dev/null

# ================================================================= PASS 2 =====
# Overlay the timed hook, persistent Store badge and end card onto the base.
# Pre-render each hook line as its own gold pixel-font plate so text+backer fade
# together (brand-accent pixel font is reserved for the hook flourish).
HOOKPLATES=()
if [ -n "$HOOK" ]; then
  IFS='|' read -ra LINES <<< "$HOOK"
  i=0
  for ln in "${LINES[@]}"; do
    ov_make_plate "$A/hook$i.png" "$ln" 44 "$PIXEL" "$GOLD"
    HOOKPLATES+=("$A/hook$i.png")
    i=$((i+1))
  done
fi

# end-card timing (last ~3s) + staggered reveal offsets
EC=$(awk "BEGIN{d=$TOTAL; s=d-3; print (s<1)?d*0.6:s}")
EC1=$(awk "BEGIN{print $EC+0.2}")   # logo
EC2=$(awk "BEGIN{print $EC+0.5}")   # headline line 1
EC3=$(awk "BEGIN{print $EC+0.7}")   # headline line 2
EC4=$(awk "BEGIN{print $EC+1.0}")   # url
EC5=$(awk "BEGIN{print $EC+1.3}")   # big store badge (pulses)
# hook: in by 0.3s, hold, out by ~3.3s (never past the end card)
HOUT=$(awk "BEGIN{o=3.0; m=$EC-0.5; print (o>m)?((m>0.3)?m:0.3):o}")

# fixed image inputs: 0 base | 1 badge_small | 2 scrim | 3 logo | 4 head1 | 5 head2 | 6 url | 7 badge_large
INARGS=(-i "$BASE" -loop 1 -i "$A/badge_small.png" -loop 1 -i "$A/scrim.png" \
  -loop 1 -i "$A/logo_end.png" -loop 1 -i "$A/head1.png" -loop 1 -i "$A/head2.png" \
  -loop 1 -i "$A/url.png" -loop 1 -i "$A/badge_large.png")

# persistent badge (fades out as the end card takes over) + end card stack
FG2="\
[1:v]fade=t=out:st=${EC}:d=0.4:alpha=1[bs];\
[0:v][bs]overlay=x=(W-w)/2:y=1360[v1];\
[2:v]fade=t=in:st=${EC}:d=0.4:alpha=1[sc];\
[v1][sc]overlay=0:0:enable='gte(t,${EC})'[v2];\
[3:v]fade=t=in:st=${EC1}:d=0.4:alpha=1[lg];\
[v2][lg]overlay=x=(W-w)/2:y=300:enable='gte(t,${EC1})'[v3];\
[4:v]fade=t=in:st=${EC2}:d=0.4:alpha=1[h1];\
[v3][h1]overlay=0:780:enable='gte(t,${EC2})'[v4];\
[5:v]fade=t=in:st=${EC3}:d=0.4:alpha=1[h2];\
[v4][h2]overlay=0:915:enable='gte(t,${EC3})'[v5];\
[6:v]fade=t=in:st=${EC4}:d=0.4:alpha=1[u];\
[v5][u]overlay=0:1085:enable='gte(t,${EC4})'[v6];\
[7:v]fade=t=in:st=${EC5}:d=0.4:alpha=1[bl];\
[v6][bl]overlay=x=(W-w)/2:y='1250+6*sin(2*PI*(t-${EC5})*1.1)':enable='gte(t,${EC5})'[vb]"

# timed hook plates stacked from y=300, all sharing the same fade-in/out window
LAST="[vb]"
idx=8
hy=300
hi=0
for hp in "${HOOKPLATES[@]}"; do
  INARGS+=(-loop 1 -i "$hp")
  FG2="$FG2;[${idx}:v]fade=t=in:st=0:d=0.3:alpha=1,fade=t=out:st=${HOUT}:d=0.3:alpha=1[hk${hi}];\
${LAST}[hk${hi}]overlay=0:${hy}:enable='between(t,0,${HOUT}+0.3)'[vh${hi}]"
  LAST="[vh${hi}]"
  idx=$((idx+1)); hi=$((hi+1)); hy=$((hy+120))
done
# rename final label -> [v]
FG2="$FG2;${LAST}null[v]"

# --- audio (optional song) ----------------------------------------------------
FADE=$(awk "BEGIN{print ($TOTAL>1)?$TOTAL-1:0}")
SONGIN=(); AMAP=(-an)
if [ "$SONG" != "none" ]; then
  SONGIN=(-ss "${SONG_SS:-0}" -i "$SONG")     # song becomes the LAST input (index $idx)
  AMAP=(-map "${idx}:a" -af "atrim=0:${TOTAL},afade=t=out:st=${FADE}:d=1" -c:a aac -b:a 192k)
fi

ffmpeg -y "${INARGS[@]}" "${SONGIN[@]}" \
  -filter_complex "$FG2" -map "[v]" "${AMAP[@]}" \
  -t "$TOTAL" -c:v libx264 -preset veryfast -pix_fmt yuv420p -r 30 -movflags +faststart \
  "$OUTDIR/$NAME.mp4" 2>/dev/null

echo "DONE -> $OUTDIR/$NAME.mp4  (${TOTAL}s, loop=$LOOP)"
