# Studio's walls (#153)

The pictures behind Studio's windows when it runs on its own, in Fornax's palette. A host's wallpaper is drawn instead
when Studio is hosted, and the neutral palette has a plain wall. **Ember glow** (`embers`) is the default in light and dark; **Clay glow** (`clay`) is
the other choice, in Settings → Appearance → Background.

Each was made with `fornax image` (Fornax4j 0.3.11), from z-image-turbo (Apache-2.0), at 2560x1600, 8 steps, CFG 1.0,
and saved as WebP at quality 88 (`public/walls/`).

| Wall | Seed | Prompt |
|---|---|---|
| embers | 15301 | Abstract wallpaper, deep soot-brown darkness, a soft warm ember glow rising from the lower edge, faint drifting smoke, very low contrast, smooth gradients, minimal detail, calm and quiet, no text, no objects |
| clay | 15302 | Abstract wallpaper, soft warm cream and pale clay tones like unglazed fired ceramic, a faint peach-orange glow along the lower edge, very subtle grain, very low contrast, smooth gradients, minimal detail, calm and quiet, no text, no objects |

## The candidates

Two more were made with the same settings and not used:

| Seed | Prompt | Why not |
|---|---|---|
| 15303 | Abstract wallpaper, the faint silhouette of a brick kiln arch far away in deep soot-brown darkness, a dim ember glow inside it, heavily blurred, very low contrast, minimal detail, calm and quiet, no text | artefacts: ray marks beside the arch, smudges like text at the bottom right |
| 15304 | Abstract wallpaper, deep warm brown darkness with soft slow curls of smoke lit faintly orange from below, very low contrast, smooth, minimal detail, calm and quiet, no text, no objects | high-contrast detail mid-frame, where windows sit |

## Reading on them

`--studio-wall` in `src/studio/theme.css` holds each picture's colours from top to bottom (the mean of its top tenth,
middle fifth and bottom tenth). They show while the picture loads, and `theme.test.ts` checks text against them: the
welcome sits on Desk's on-wallpaper panel, held at the least opacity that keeps its ink 4.5:1 and the accent 3:1 over
every one, and its buttons' edge (theme.css gives the welcome its own, 70% ink) 3:1 over every one and over the button's fill.
A new wall brings its colours with it.
