#!/usr/bin/env bash
# Regenerate every brand export in static/ from the SVG sources in brand/.
#
#   bash scripts/build_brand.sh
#
# Needs Inkscape 1.x (CLI), ImageMagick 7 (`magick`), fontconfig and python3,
# plus the two @fontsource packages in `node_modules` for the social card's
# text. Idempotent: the same sources, tools and fonts give the same bytes.
#
# The exports are committed, so CI and the site build never run this script
# and never need the fonts. Run it by hand after editing a source in brand/.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRAND="$ROOT/brand"
OUT="$ROOT/static"

missing=0
for tool in inkscape magick fc-match python3 sed; do
  if ! command -v "$tool" >/dev/null; then
    echo "build_brand: '$tool' is not on PATH" >&2
    missing=1
  fi
done
[ "$missing" -eq 0 ] || exit 1

for src in emblem.svg icon.svg og.svg; do
  [ -f "$BRAND/$src" ] || { echo "build_brand: missing brand/$src" >&2; exit 1; }
done

WORK="$(mktemp -d)"
trap 'command rm -rf "$WORK"' EXIT
mkdir -p "$OUT"

# ---------------------------------------------------------------- fonts ----
# The social card's text is rendered with the exact font files the site ships
# (@fontsource, Latin subset), through a fontconfig that sees nothing else, so
# the result does not depend on what this machine has installed.
#
# Each line: fontconfig pattern as og.svg asks for it | @fontsource package |
# file. The static files carry the 500 and 600 weights as their own families.
FACES='Cormorant Garamond:bold|cormorant-garamond|cormorant-garamond-latin-700-normal
Cormorant Garamond Medium:medium:italic|cormorant-garamond|cormorant-garamond-latin-500-italic
Plus Jakarta Sans SemiBold:semibold|plus-jakarta-sans|plus-jakarta-sans-latin-600-normal'

# Pango (Inkscape's text engine) draws empty boxes for WOFF-wrapped fonts even
# though fontconfig lists them, so unpack each WOFF 1.0 file to the plain
# TrueType/OpenType font inside it. WOFF 1.0 is a table directory plus zlib.
woff_to_sfnt() {
  python3 - "$1" "$2" <<'PY'
import struct
import sys
import zlib

with open(sys.argv[1], "rb") as f:
    data = f.read()
signature, flavor, _, count = struct.unpack(">4sIIH", data[:14])
if signature != b"wOFF":
    sys.exit(f"{sys.argv[1]}: not a WOFF 1.0 file")
tables = []
for i in range(count):
    tag, offset, comp_len, orig_len, checksum = struct.unpack(
        ">4sIIII", data[44 + 20 * i : 64 + 20 * i]
    )
    raw = data[offset : offset + comp_len]
    if comp_len != orig_len:
        raw = zlib.decompress(raw)
    if len(raw) != orig_len:
        sys.exit(f"{sys.argv[1]}: table {tag!r} has the wrong length")
    tables.append((tag, checksum, raw))
tables.sort(key=lambda t: t[0])
entry_selector = count.bit_length() - 1
search_range = 16 << entry_selector
out = [struct.pack(">IHHHH", flavor, count, search_range, entry_selector, count * 16 - search_range)]
body = []
offset = 12 + 16 * count
for tag, checksum, raw in tables:
    out.append(struct.pack(">4sIII", tag, checksum, offset, len(raw)))
    raw += bytes(-len(raw) % 4)
    body.append(raw)
    offset += len(raw)
with open(sys.argv[2], "wb") as f:
    f.write(b"".join(out + body))
PY
}

setup_fonts() {
  local fonts="$WORK/fonts" pattern pkg file src got
  mkdir -p "$fonts" "$WORK/fontcache"
  while IFS='|' read -r pattern pkg file; do
    src="$ROOT/node_modules/@fontsource/$pkg/files/$file.woff"
    if [ ! -f "$src" ]; then
      echo "build_brand: missing node_modules/@fontsource/$pkg/files/$file.woff (install the site's dependencies first)" >&2
      return 1
    fi
    woff_to_sfnt "$src" "$fonts/$file.ttf" || return 1
  done <<<"$FACES"
  cat >"$WORK/fonts.conf" <<CONF
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>$fonts</dir>
  <cachedir>$WORK/fontcache</cachedir>
</fontconfig>
CONF
  export FONTCONFIG_FILE="$WORK/fonts.conf"
  # fc-match always answers with something, so compare the file it picked.
  while IFS='|' read -r pattern pkg file; do
    got="$(fc-match -f '%{file}' "$pattern")"
    if [ "$got" != "$fonts/$file.ttf" ]; then
      echo "build_brand: '$pattern' resolves to '${got##*/}', expected $file.ttf" >&2
      return 1
    fi
  done <<<"$FACES"
}

# BRAND_FONT_FALLBACK=1 skips all of that and uses installed fonts (the
# fallbacks named in og.svg); the card will then not match the site's type.
if [ "${BRAND_FONT_FALLBACK:-0}" = "1" ]; then
  echo "build_brand: BRAND_FONT_FALLBACK=1, using installed fonts for og.png" >&2
else
  setup_fonts || {
    echo "build_brand: brand fonts unavailable; set BRAND_FONT_FALLBACK=1 to render og.png with installed fonts instead" >&2
    exit 1
  }
fi

# ------------------------------------------------------------- helpers ----
dither=()
if inkscape --help 2>/dev/null | grep -q -- '--export-png-use-dithering'; then
  # Dithered gradients differ little to the eye and make the PNGs much larger.
  dither=(--export-png-use-dithering=false)
fi

# render <source.svg> <width> <height> <out.png>: rasterise the whole page.
# Text becomes pixels here, so nothing downstream needs the fonts.
render() {
  inkscape "$1" --export-area-page --export-type=png "${dither[@]}" \
    --export-width="$2" --export-height="$3" --export-filename="$4" >/dev/null 2>"$WORK/inkscape.log" ||
    { cat "$WORK/inkscape.log" >&2; exit 1; }
  [ -s "$4" ] || { echo "build_brand: inkscape wrote nothing for $1" >&2; cat "$WORK/inkscape.log" >&2; exit 1; }
}

# png <in.png> <out.png> [magick options]: drop metadata and timestamps so the
# bytes depend only on the pixels.
png() {
  local in="$1" out="$2"
  shift 2
  magick "$in" "$@" -strip -define png:exclude-chunks=date,time \
    -define png:compression-level=9 "$out"
}

# ------------------------------------------------------------- exports ----
# favicon.svg: icon.svg without comments, title or indentation.
# Extended regex (-E): BSD sed has no \| in basic regex, and left the comment in.
sed -E -e ':a' -e 'N' -e '$!ba' \
  -e 's/<!--([^-]|-[^-])*-->//g' \
  -e 's/<title>[^<]*<\/title>//g' \
  -e 's/>[[:space:]]*</></g' \
  -e 's/[[:space:]]*$//' \
  "$BRAND/icon.svg" >"$WORK/favicon.svg"
command cp -f "$WORK/favicon.svg" "$OUT/favicon.svg"

# favicon.ico: 16, 32 and 48px frames.
for size in 16 32 48; do
  render "$BRAND/icon.svg" "$size" "$size" "$WORK/raw-$size.png"
  png "$WORK/raw-$size.png" "$WORK/ico-$size.png"
done
magick "$WORK/ico-16.png" "$WORK/ico-32.png" "$WORK/ico-48.png" "$OUT/favicon.ico"

# Web app manifest icons (rounded tile on transparency).
for size in 192 512; do
  render "$BRAND/icon.svg" "$size" "$size" "$WORK/raw-$size.png"
  png "$WORK/raw-$size.png" "$OUT/icon-$size.png"
done

# Apple touch icon: iOS rounds the corners itself and turns transparency
# black, so the tile becomes a full-bleed square and the alpha channel goes.
sed -e 's/<rect id="tile"[^>]*>/<rect width="64" height="64" fill="url(#g)"\/>/' \
  "$BRAND/icon.svg" >"$WORK/icon-square.svg"
grep -q '<rect width="64" height="64" fill="url(#g)"/>' "$WORK/icon-square.svg" ||
  { echo "build_brand: icon.svg no longer has the one-line <rect id=\"tile\">" >&2; exit 1; }
render "$WORK/icon-square.svg" 180 180 "$WORK/raw-apple.png"
png "$WORK/raw-apple.png" "$OUT/apple-touch-icon.png" \
  -background '#EBF0EC' -alpha remove -alpha off -define png:color-type=2

# Social card. Opaque by design, so the alpha channel goes here too.
render "$BRAND/og.svg" 1200 630 "$WORK/raw-og.png"
png "$WORK/raw-og.png" "$OUT/og.png" \
  -background '#FAFBF9' -alpha remove -alpha off -define png:color-type=2

# site.webmanifest
cat >"$OUT/site.webmanifest" <<'JSON'
{
  "name": "Viva Vere",
  "short_name": "Viva Vere",
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ],
  "theme_color": "#5F7464",
  "background_color": "#FAFBF9",
  "display": "browser"
}
JSON

og_bytes="$(wc -c <"$OUT/og.png")"
if [ "$og_bytes" -gt 300000 ]; then
  echo "build_brand: warning: og.png is $og_bytes bytes (target: under 300000)" >&2
fi

echo "build_brand: wrote to static/:"
for f in favicon.svg favicon.ico apple-touch-icon.png icon-192.png icon-512.png og.png site.webmanifest; do
  printf '  %-22s %8d bytes\n' "$f" "$(wc -c <"$OUT/$f")"
done
