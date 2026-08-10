#!/usr/bin/env bash
# wisp-composite.sh — place Wisp into captured pack footage. 16:9, never below 1080p.
#
# The lore-series assembly step. The worlds are already animated; this drops the
# pixel Wisp into them without touching a single source pixel.
#
#   tools/wisp-composite.sh <master.mp4> <out.mp4> [start] [dur] [wx] [wy] [pose]
#
#   start  seconds into the master                    (default 0)
#   dur    clip length in seconds                     (default 12)
#   wx,wy  placement in WORLD pixels, 480x270 space   (default 300 171)
#   pose   vigil | vigil-dim | walk-a..d              (default vigil)
#
#   OUT_H=1080|1620|2160   output height (default: master height, floored at 1080)
#
# ──────────────────────────────────────────────────────────────────────────────
# PLACEMENT IS IN WORLD COORDINATES, NOT PIXELS
#
# Worlds render at 480x270. Every delivery size is an integer multiple of that,
# so the only sane way to say "Wisp stands here" is in world space — 0-480 across,
# 0-270 down, exactly the coordinates the scene itself is built in. The script
# multiplies up to whatever you're rendering.
#
# The alternative — device pixels — means re-deriving every position when you
# change output size, and silently lands you off the world grid when you get the
# arithmetic slightly wrong. World coordinates are integers by definition, so
# that whole class of bug disappears.
#
# Wisp is 26x56 in world space. A world y of 171 puts his feet at 227.
# ──────────────────────────────────────────────────────────────────────────────
# THE OUTPUT LADDER — 16:9, and only integer multiples of 480x270
#
#     scale   output        valid?
#       4x    1920x1080     ✓  delivery floor
#       6x    2880x1620     ✓  unusual, but exact
#       8x    3840x2160     ✓  capture native for ambient masters
#
# ⚠ 1440p IS NOT ON THE LADDER. 1440/270 = 5.33, so a 1440p render would scale
#   the world by a non-integer factor: some world pixels land 5 device px wide
#   and others 6, in a drifting pattern. Static it reads as uneven stippling; in
#   motion the boundaries migrate and features visibly change shape. That's pixel
#   wobble, no upscaler fixes it, and it is why this script refuses 1440.
#
# The floor is 1080p because that's the delivery minimum for the fortnightly
# episodes. Below that the world is scaled under 4x and the art stops reading.
# ──────────────────────────────────────────────────────────────────────────────
# ⚠ overlay=...:format=rgb IS NOT OPTIONAL
#
# ffmpeg's overlay filter defaults to yuv420 internally, whatever you set
# -pix_fmt to. That subsamples chroma across hard 1px edges. Measured on a
# 208x448 11-colour Wisp over 4K pack footage:
#
#   format          sprite colours   max channel dev   background drift
#   yuv420 (default)      35               19                59      ✗ broken
#   yuv444                10                1                 0      ~ok
#   rgb                   10                0                 0      ✓ bit-exact
# ──────────────────────────────────────────────────────────────────────────────
#
# ⚠ NEVER use SamuelWize-Wisp/art/*.png here. Those are the AI-generated concept
# references (32k-81k colours). business-os/14-AI-POLICY.md forbids generated
# imagery in any output, and they are not pixel art. The only publishable Wisp is
# SamuelWize-Wisp/assets/06-pixel/.

set -euo pipefail

MASTER="${1:?usage: wisp-composite.sh <master.mp4> <out.mp4> [start] [dur] [wx] [wy] [pose]}"
OUT="${2:?missing output path}"
START="${3:-0}"
DUR="${4:-12}"
WX="${5:-300}"
WY="${6:-171}"
POSE="${7:-vigil}"

BASE_W=480
BASE_H=270
FLOOR_H=1080

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"          # desktop-app
ROOT="$(cd "$REPO/.." && pwd)"          # Samuelwize stream compile

# SamuelWize-Wisp is a sibling repo, and how far up it sits depends on the
# checkout. Try the known layouts before demanding an env var.
SPRITES=""
for cand in \
  "${WISP_SPRITES:-}" \
  "$ROOT/../SamuelWize-Wisp/assets/06-pixel" \
  "$ROOT/../../SamuelWize-Wisp/assets/06-pixel" \
  "$ROOT/SamuelWize-Wisp/assets/06-pixel" \
  "$HOME/Claude/SamuelWize-Wisp/assets/06-pixel"
do
  [ -n "$cand" ] && [ -d "$cand" ] && { SPRITES="$cand"; break; }
done

if [ -z "$SPRITES" ]; then
  echo "!! can't find SamuelWize-Wisp/assets/06-pixel." >&2
  echo "   Set it explicitly:  WISP_SPRITES=/path/to/SamuelWize-Wisp/assets/06-pixel $0 …" >&2
  exit 8
fi

# ---- read the master ---------------------------------------------------------
# Two ffprobe calls on purpose. `-of csv=p=0:s=' '` fails to parse in this build
# ("Failed to parse option string") and the empty result then sails through the
# checks below — a gate that never ran looks exactly like a gate that passed.

MW="$(ffprobe -v error -select_streams v:0 -show_entries stream=width  -of csv=p=0 "$MASTER" | tr -d '[:space:],')"
MH="$(ffprobe -v error -select_streams v:0 -show_entries stream=height -of csv=p=0 "$MASTER" | tr -d '[:space:],')"

if [ -z "$MW" ] || [ -z "$MH" ]; then
  echo "!! could not read dimensions from $MASTER — is it a video?" >&2; exit 4
fi

# ---- gate: 16:9 --------------------------------------------------------------
if [ $(( MW * 9 )) -ne $(( MH * 16 )) ]; then
  echo "!! master is ${MW}x${MH}, which is not 16:9." >&2
  echo "   Episodes ship 16:9. Recapture, or crop deliberately before this step." >&2
  exit 5
fi

# ---- decide output height ----------------------------------------------------
OUT_H="${OUT_H:-$MH}"
if [ "$OUT_H" -lt "$FLOOR_H" ]; then
  echo "   raising output ${OUT_H}p -> ${FLOOR_H}p (delivery floor)"
  OUT_H="$FLOOR_H"
fi

# ---- gate: output must sit on the integer ladder ------------------------------
if [ $(( OUT_H % BASE_H )) -ne 0 ]; then
  echo "!! ${OUT_H}p is not an integer multiple of the ${BASE_W}x${BASE_H} world." >&2
  echo "   ${OUT_H}/${BASE_H} = $(awk "BEGIN{printf \"%.2f\", $OUT_H/$BASE_H}")x — non-integer scaling" >&2
  echo "   makes some world pixels wider than others, and the boundaries drift as" >&2
  echo "   the scene moves. Valid heights: 1080 (4x), 1620 (6x), 2160 (8x)." >&2
  echo "   Note 1440p is NOT valid here: 1440/270 = 5.33." >&2
  exit 6
fi

SCALE=$(( OUT_H / BASE_H ))
OUT_W=$(( BASE_W * SCALE ))

# ---- gate: master -> output must be an integer ratio either way ---------------
if [ $(( MH % OUT_H )) -ne 0 ] && [ $(( OUT_H % MH )) -ne 0 ]; then
  echo "!! cannot get ${OUT_H}p from a ${MH}p master by an integer factor." >&2
  echo "   ${MH} -> ${OUT_H} is neither an integer upscale nor an exact decimation." >&2
  exit 7
fi

# ---- sprite at the matching scale, generated by exact NN if absent ------------
SPRITE="$SPRITES/wisp_06-pixel_${POSE}_${SCALE}x.png"
SPRITE_DIM="$SPRITES/wisp_06-pixel_vigil-dim_${SCALE}x.png"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

make_sprite() {   # $1 pose -> echoes a path at $SCALE
  # Declared separately on purpose: bash expands every argument to `local`
  # before it assigns any of them, so `local pose="$1" want="...${pose}..."`
  # expands an unset $pose and dies under `set -u`.
  local pose="$1"
  local want="$SPRITES/wisp_06-pixel_${pose}_${SCALE}x.png"
  if [ -f "$want" ]; then echo "$want"; return; fi
  local one="$SPRITES/wisp_06-pixel_${pose}_1x.png"
  [ -f "$one" ] || { echo "!! no sprite for pose '$pose'" >&2; exit 3; }
  local gen="$TMP/${pose}_${SCALE}x.png"
  ffmpeg -v error -i "$one" -vf "scale=iw*${SCALE}:ih*${SCALE}:flags=neighbor" -y "$gen"
  echo "   generated ${pose} at ${SCALE}x by exact nearest-neighbour" >&2
  echo "$gen"
}

SPRITE="$(make_sprite "$POSE")"
[ "$POSE" = "vigil" ] && SPRITE_DIM="$(make_sprite vigil-dim)"

# ---- world coords -> device pixels -------------------------------------------
PX=$(( WX * SCALE ))
PY=$(( WY * SCALE ))

echo "   ${MW}x${MH} master -> ${OUT_W}x${OUT_H} (${SCALE}x world), Wisp at world ${WX},${WY} = ${PX},${PY}px"

# Only rescale the master when it isn't already the target size. Integer NN both
# directions: 2:1 decimation of an 8x render is exactly the 4x render.
if [ "$MH" -eq "$OUT_H" ]; then
  PRE=""
else
  PRE="scale=${OUT_W}:${OUT_H}:flags=neighbor+full_chroma_inp+accurate_rnd,"
fi

mkdir -p "$(dirname "$OUT")"

if [ "$POSE" = "vigil" ]; then
  # vigil and vigil-dim differ by exactly six pixels — the cupped light — so
  # alternating them every 2s is a free breathing glow. 0.25 Hz, comfortably
  # inside the photosensitivity rule.
  ffmpeg -v error -ss "$START" -t "$DUR" -i "$MASTER" -i "$SPRITE" -i "$SPRITE_DIM" \
    -filter_complex "[0]${PRE}null[bg];\
[bg][1]overlay=x=${PX}:y=${PY}:format=rgb:enable='lt(mod(t,4),2)'[a];\
[a][2]overlay=x=${PX}:y=${PY}:format=rgb:enable='gte(mod(t,4),2)'" \
    -pix_fmt yuv444p -c:v libx264 -crf 12 -an -y "$OUT"
else
  ffmpeg -v error -ss "$START" -t "$DUR" -i "$MASTER" -i "$SPRITE" \
    -filter_complex "[0]${PRE}null[bg];[bg][1]overlay=x=${PX}:y=${PY}:format=rgb" \
    -pix_fmt yuv444p -c:v libx264 -crf 12 -an -y "$OUT"
fi

echo "   wrote $OUT  (${DUR}s from ${START}s, $POSE, ${OUT_W}x${OUT_H})"

# ---- verify the COMPOSITE, not the encode ------------------------------------
# Sampling the finished .mp4 measures h264 loss, not overlay behaviour: at crf 12
# in yuv444p expect ~30-40 colours and a deviation of 3-5, which is normal. To
# test whether overlay resampled, run one frame through the same filter chain
# straight to PNG and require bit-exactness there.

python3 - "$MASTER" "$SPRITE" "$PX" "$PY" "$START" "$PRE" <<'PY' || echo "   (verification skipped - python3/PIL unavailable)"
import subprocess, sys, tempfile, os
try:
    from PIL import Image
    import numpy as np
except ImportError:
    sys.exit(1)

master, sprite, x, y, start, pre = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5], sys.argv[6]
with tempfile.TemporaryDirectory() as d:
    f = os.path.join(d, "f.png")
    subprocess.run([
        "ffmpeg", "-v", "error", "-ss", start, "-i", master, "-i", sprite,
        "-filter_complex", "[0]%snull[bg];[bg][1]overlay=x=%d:y=%d:format=rgb" % (pre, x, y),
        "-frames:v", "1", "-y", f], check=True)
    sa = np.array(Image.open(sprite).convert("RGBA"))
    opaque = sa[:, :, 3] == 255
    h, w = sa.shape[:2]
    got = np.array(Image.open(f).convert("RGB"))[y:y+h, x:x+w][opaque]
    want = sa[:, :, :3][opaque]
    n, dev = len(set(map(tuple, got))), int(np.abs(got.astype(int) - want.astype(int)).max())
    src = len(set(map(tuple, want)))
    ok = "bit-exact" if dev == 0 and n == src else "!! OVERLAY RESAMPLED - check format=rgb"
    print("   verify (pre-encode): sprite colours %d/%d, deviation %d  %s" % (n, src, dev, ok))
PY
