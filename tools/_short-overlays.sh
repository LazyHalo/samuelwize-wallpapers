#!/usr/bin/env bash
# Shared overlay toolkit for SamuelWize 9:16 Shorts.
# Sourced by both shorts-from-master.sh (fresh renders) and
# upgrade-existing-short.sh (retro-fit finished clips) so the persistent
# Microsoft Store badge + end card look IDENTICAL no matter the path.
#
# It pre-renders the styled elements as transparent PNGs (rounded store pill,
# text plates) into an asset dir. Drawing them as PNGs (rather than live
# drawtext) lets us cross-fade the text AND its backer box together cleanly,
# and keeps the rounded-pill geometry pixel-identical everywhere.
#
# Brand palette:  GOLD accent, WHITE legibility text, near-black BG.
OV_GOLD=0xF4D35E
OV_WHITE=0xF2F2F2
OV_BG=0x0B0E1A

# Clean bold sans for legibility text (checked via fc-list); pixel font is
# reserved for brand-accent flourishes only.
OV_FONT_SANS="${OV_FONT_SANS:-/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf}"

# Overridable overlay copy. Defaults suit the FREE packs (Cloud Kingdom, Golden Road). For a
# PREMIUM world (£2.99 — only the 2 starter worlds are free) the caller MUST override these so the
# burned-in overlay doesn't imply the wallpaper itself is free, e.g.:
#   OV_BADGE_TEXT="Free app on Microsoft Store"  OV_HEAD2="2 free worlds inside"
# (the APP is free; the shown world is not). Keep OV_BADGE_TEXT ~27 chars so it fits the pill.
OV_BADGE_TEXT="${OV_BADGE_TEXT:-Free on the Microsoft Store}"
OV_HEAD1="${OV_HEAD1:-Living wallpaper}"
OV_HEAD2="${OV_HEAD2:-you can play - free}"

# ov_make_badge <out.png> <W> <H> <fontsize>
# Rounded dark "pill" (~90% opacity) with a drawn 4-square Windows glyph (gold)
# on the left and the text "Free on the Microsoft Store". Compliant drawn
# fallback for the official "Get it from Microsoft" badge.
ov_make_badge() {
  local out="$1" W="$2" H="$3" fs="$4"
  local R sq gap lp gtop sx2 sy2 tx
  R=$(awk "BEGIN{print $H/2}")                  # capsule radius = half height
  sq=$(awk "BEGIN{print int($H*0.19)}")         # glyph square size
  gap=$(awk "BEGIN{g=int($H*0.055); print (g<3)?3:g}")
  lp=$(awk "BEGIN{print int($H*0.50)}")         # left padding to glyph
  gtop=$(awk "BEGIN{print int(($H-(2*$sq+$gap))/2)}")
  sx2=$(awk "BEGIN{print $lp+$sq+$gap}")
  sy2=$(awk "BEGIN{print $gtop+$sq+$gap}")
  tx=$(awk "BEGIN{print $lp+2*$sq+$gap+int($H*0.22)}")
  ffmpeg -y -f lavfi -i color=c=${OV_BG}:s=${W}x${H} -frames:v 1 -vf "format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(sqrt(pow(max(abs(X-(W/2))-((W/2)-${R}),0),2)+pow(max(abs(Y-(H/2))-((H/2)-${R}),0),2)),${R}),230,0)',drawbox=x=${lp}:y=${gtop}:w=${sq}:h=${sq}:color=${OV_GOLD}@1:t=fill,drawbox=x=${sx2}:y=${gtop}:w=${sq}:h=${sq}:color=${OV_GOLD}@1:t=fill,drawbox=x=${lp}:y=${sy2}:w=${sq}:h=${sq}:color=${OV_GOLD}@1:t=fill,drawbox=x=${sx2}:y=${sy2}:w=${sq}:h=${sq}:color=${OV_GOLD}@1:t=fill,drawtext=fontfile=${OV_FONT_SANS}:text='${OV_BADGE_TEXT}':fontcolor=${OV_WHITE}:fontsize=${fs}:x=${tx}:y=(h-text_h)/2-1" "$out" 2>/dev/null
}

# ov_make_plate <out.png> <text> <fontsize> <fontfile> <fontcolor>
# Full 1080-wide transparent canvas with centered text on a spec backer box
# (box=1:boxcolor=black@0.5:boxborderw=16). Overlaid at x=0 so the caller only
# picks a y. Rendered as PNG so text+backer fade as one unit.
# NB: lavfi color drops the "@0" alpha, so force a transparent base with
# colorchannelmixer=aa=0; only the text + backer box stay opaque.
ov_make_plate() {
  local out="$1" txt="$2" fs="$3" ff="$4" fc="$5" H
  H=$(awk "BEGIN{print int($fs+90)}")
  txt="${txt//\\/\\\\}"; txt="${txt//:/\\:}"; txt="${txt//%/\\%}"
  ffmpeg -y -f lavfi -i color=c=black:s=1080x${H} -frames:v 1 -vf "format=rgba,colorchannelmixer=aa=0,drawtext=fontfile=${ff}:text='${txt}':fontcolor=${fc}:fontsize=${fs}:x=(w-text_w)/2:y=(h-text_h)/2:box=1:boxcolor=black@0.5:boxborderw=16" "$out" 2>/dev/null
}

# ov_make_scrim <out.png>
# Full-frame black at 55% alpha for the end card. Keeps the LIVING wallpaper
# footage visible behind (never a dead flat color).
ov_make_scrim() {
  ffmpeg -y -f lavfi -i color=c=black:s=1080x1920 -frames:v 1 -vf "format=rgba,geq=r=0:g=0:b=0:a=140" "$1" 2>/dev/null
}

# ov_build_assets <assetdir> <logo>
# Renders every reusable overlay PNG once. Call before composing.
# Produces: badge_small.png badge_large.png scrim.png logo_end.png head1/2 url
ov_build_assets() {
  local d="$1" logo="$2"
  mkdir -p "$d"
  ov_make_badge "$d/badge_small.png" 560 70  28     # persistent low-profile pill
  ov_make_badge "$d/badge_large.png" 760 100 40     # larger end-card pill
  ov_make_scrim "$d/scrim.png"
  ffmpeg -y -i "$logo" -vf "scale=230:-1" "$d/logo_end.png" 2>/dev/null
  ov_make_plate "$d/head1.png" "$OV_HEAD1"                  48 "$OV_FONT_SANS" "$OV_WHITE"
  ov_make_plate "$d/head2.png" "$OV_HEAD2"                  48 "$OV_FONT_SANS" "$OV_GOLD"
  ov_make_plate "$d/url.png"   "${OV_URL:-samuelwizewallpapers.co.uk}" 36 "$OV_FONT_SANS" "$OV_WHITE"   # OV_URL: Dorothy's music-film drafts (27 Nov 2026)
}
