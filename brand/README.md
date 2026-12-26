# Brand sources

Hand-written SVG, the editable source for every image in `static/`.

| Source | What it is |
| --- | --- |
| `emblem.svg` | The leaf over two waves on its own (32×32), as drawn in the site header. |
| `icon.svg` | The emblem in its rounded gradient tile (64×64). Redrawn with heavier strokes and wider-spaced waves so it still reads at 16px. |
| `og.svg` | The 1200×630 social card, with live text in Cormorant Garamond and Plus Jakarta Sans. It carries a copy of the icon: change both together. |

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
pixels; `og.svg` stays the place to edit the wording.

The card's text is rendered only with the three font faces listed in `FACES`
at the top of the script, so installed fonts cannot change the result. Add a
line there when `og.svg` starts using another weight or style.
`BRAND_FONT_FALLBACK=1` renders with installed fonts instead, for a quick look
without `node_modules`; do not commit a card built that way.
