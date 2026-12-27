#!/bin/sh
# Makes the PNG icons from public/icon.svg. Run it again when the drawing changes. Needs rsvg-convert (librsvg).
set -eu
cd "$(dirname "$0")/../public"

# The edits below rely on these exact pieces, in this order: rounded background, its colour, then the drawing from the circle on.
grep -q 'rx="13" fill="#0a0322"/><circle' icon.svg || { echo "icon.svg changed: update the sed edits and colours in $0" >&2; exit 1; }

for size in 32 192 512; do rsvg-convert -w "$size" -h "$size" icon.svg -o "icon-$size.png"; done

# iOS and Android cut the corners themselves, so these two fill the whole square.
square=$(sed 's/ rx="13"//' icon.svg)
printf '%s' "$square" | rsvg-convert -w 180 -h 180 -b '#0a0322' -o apple-touch-icon.png

# Android may cut a maskable icon down to a circle 80% as wide. The drawing is shrunk and moved up to fit inside it.
printf '%s' "$square" |
  sed 's|<circle|<g transform="translate(32 32) scale(.8) translate(-32 -35.75)"><circle|; s|</svg>|</g></svg>|' |
  rsvg-convert -w 512 -h 512 -b '#0a0322' -o icon-maskable-512.png
