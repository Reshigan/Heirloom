# The Heirloom mark

Every svg in this folder is written by `node brand/mark/make.mjs`, and `proof.png` by
`node brand/render.mjs`. Do not edit them, and do not
draw the mark anywhere else by hand. To change the mark, change the script and run it again, then
run `node brand/render.mjs` to carry the result into the website.

## What the mark is

An amber dot and three bone rings, bent by 64 loudness levels the way the product bends a voice, then
smoothed so it holds at 16 pixels (`brand/mark/make.mjs`; the product's own drawing is
`cloudflare/frontend/src/lib/voiceShape.ts`). A loud syllable pushes the water out
and a pause leaves it calm.

The levels are not a recording. They were written to follow the word "Heirloom": a sharp first
syllable, then a longer second. The mark will be recut from a real recording, made with the
product's own recorder, when the owner supplies one: pass its 64 hex digits to the script, and
note beside them who said it and when.

## The files

| File | What it is | Where it is used |
|---|---|---|
| `mark.svg` | Three rings, bone `#f2e6d0`, amber dot `#e0a062` | On the dark ground, above 24px |
| `mark-small.svg` | The small cut: the dot and two heavier rings | 24px and under |
| `mark-ink.svg` | The full cut in one colour, ink `#070d14` | Paper, print, a blind stamp |
| `mark-small-ink.svg` | The small cut in ink | Paper, 24px and under |
| `favicon.svg` | The small cut on the ground `#070d14`, rings at 3.6 | Browser tab |
| `proof.png` | Every cut at 16 to 180px on the ground, paper and white, a one-bit row, and two candidates that are not shipped | For checking the mark, and for showing to people who have not been told what it is |
| `icon.svg` | The small cut at 62% of a full-bleed ground tile | App icon |
| `icon-maskable.svg` | The small cut at 50% of the tile, which is 62% of the part a launcher shows | Android launchers, which cut the tile to their own shape |

## Rules

The rings are never amber, never tinted and never faded. Only the dot is amber, and in the
one-colour cut the dot is ink too. On paper shown on a screen the dot is the voice brown `#8a4f1c`;
in print it is ink. Use the small cut at 24px and under and the full cut above it. The app icons
are the one exception: they carry the small cut at every size (`--icon=full` undoes that).
Keep a sixth of the mark's diameter clear on every side.

The favicon is the small cut with heavier rings, because a tab is 16px.

Smallest sizes. Printed in ink: small cut 4.5mm across, full cut 9mm. Blind stamp or foil: full cut only, 18mm or more. No line under 0.25mm.

The wordmark is the word Heirloom in Fraunces at weight 400, a capital H then lowercase, with
tracking of -0.01em. It is bone on the dark ground and `#070d14` on paper. Beside the mark, the
mark is 1.25 times the cap height across and stands half a cap height from the word.

## What the website takes from here

`node brand/render.mjs` copies `favicon.svg` and `icon.svg` into `cloudflare/frontend/public`,
copies the marks the splash and the logo component use, renders the PNG icons
(`public/icons`), and draws the link cards (`public/og/ask.png` on paper for a question link, the other `public/og` cards on the dark ground,
`public/og-image.png` on the dark ground for the site) with the site's own Fraunces and Source
Serif 4. The full colour and type rules are in `brand/BRAND.md`, sections 6 and 8.
