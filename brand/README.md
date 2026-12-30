# Brand sources

SVG, the editable source for every image in `static/`. Generated files say
so in their header comment; edit their script, not the SVG.

| Source | What it is |
| --- | --- |
| `sprout.svg` | The mark: a small tuft of microgreens (200×200), written by `sprout.py` (fixed seeds, so a rerun gives the same file). A copy is served as `static/sprout.svg`. |
| `favicon-sprout.svg` | The mark on its pastel blue tile (`#D8E8EE`) at 200×200; `static/favicon.svg` is a copy until `build_brand.sh` next runs. |
| `icon.svg` | The same tile and mark at 64×64, the source of the favicon and app icons. The mark is embedded as a nested `<svg>` with its gradient ids prefixed `i-`: after rerunning `sprout.py`, copy its body in again. |
| `og.svg` | The 1200×630 social card: cream ground, leafy sprigs, sage hills, the tile and mark, and live text in Cormorant Garamond and Plus Jakarta Sans. Written by `og_background.py` (`python3 brand/og_background.py`), which reads `sprout.svg`; change the wording there. |
| `emblem.svg` | The retired leaf-over-waves emblem (32×32), kept until the old mark is removed. |

## Rebuild

```sh
pnpm install                  # the card's fonts come from node_modules/@fontsource
bash scripts/build_brand.sh
```

Needs Inkscape 1.x, ImageMagick 7 (`magick`), fontconfig and python3 on
`PATH`. Nothing is downloaded. The script writes `favicon.svg`, `favicon.ico`
(16/32/48), `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `og.png`
and `site.webmanifest` into `static/`, and running it twice gives the same
bytes.

The exports are committed and are what the site serves, so CI and the site
build never need Inkscape or the fonts. `og.png` has its text baked in as
pixels; `og_background.py` stays the place to edit the wording.

The card's text is rendered only with the three font faces listed in `FACES`
at the top of the script, so installed fonts cannot change the result. Add a
line there when the card starts using another weight or style.
`BRAND_FONT_FALLBACK=1` renders with installed fonts instead, for a quick look
without `node_modules`; do not commit a card built that way.
