# Emblem directions (not adopted)

Candidates for replacing the leaf in `brand/emblem.svg` and `brand/icon.svg`.
Nothing here is used by the site or by `scripts/build_brand.sh`. Delete this
folder once a direction is chosen and applied.

## Why

Rendered with the real tools, today's mark has two problems:

- The leaf reads as a sail. A lopsided shape with no centre vein, standing on
  water, looks like a small boat.
- At 16px it is a low-contrast grey blob (sage on a pale tile).

The social card (`og.svg`) is otherwise fine; it only carries a copy of the icon.

## Candidates

`comparison.png` shows, top to bottom, today's icon then A, B, C; left to
right, full size, 32px and 16px (the small sizes enlarged without smoothing).

| File | Direction | Trade-off |
| --- | --- | --- |
| `a-leaf-midrib.svg` | Symmetric leaf with a midrib, tilted over the waves | Smallest change; clearly a leaf at full size, still soft at 16px |
| `b-sprout.svg` | Two leaves on a stem above the waves | Reads as a plant even at 16px; a common wellness motif |
| `c-solid-tile.svg` | White leaf and waves on a deep sage tile | Strongest contrast at small sizes; changes the feel of the brand |

All three are 64x64 icon tiles in the existing palette, with the waves moved
down 2 units from `icon.svg` to give the leaf room.

## Status

The owner has not picked one. A suggested mix: B's mark everywhere, on C's
dark tile for the favicon and app icons only, so the header keeps its light look.

## Applying a choice

1. Redraw `brand/icon.svg` from the chosen file. Keep the `<title>`, the
   comment, and the one-line `<rect id="tile" ...>` that `build_brand.sh` swaps
   for the Apple touch icon (C has no stroke on its tile; adjust the script's
   `sed` and the apple-touch background colour if the tile changes).
2. Redraw `brand/emblem.svg` (32x32, no tile, lighter strokes) to match.
3. Update the copy of the icon inside `brand/og.svg`.
4. Update both tones in `src/lib/components/Emblem.svelte`.
5. `pnpm install`, then `bash scripts/build_brand.sh` twice; the exports must
   be byte-identical between runs. Look at the 16px favicon frame.
6. `pnpm build`, `pnpm check`, `pnpm test`, `pnpm test:scripts`.
