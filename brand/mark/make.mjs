// The Heirloom mark: an amber dot and three rings, bent by a voice.
//
// The mark is drawn the way the product draws a voice: from 64 loudness levels,
// read with the product's own interpolation (voiceShape.ts levelAt); the radius law and
// three smoothing passes are the mark's own (cloudflare/frontend/src/lib/voiceShape.ts). A loud word pushes the water out,
// a pause leaves it calm. The levels below are NOT a recording. They were written
// by hand to follow the word "Heirloom": a sharp first syllable, a longer, softer
// second, then quiet. The mark will be recut from a real recording, made with the
// product's own recorder, when the owner supplies one. To do that, pass its 64 hex
// digits, and note beside WORD who said it and when:
//
//   node brand/mark/make.mjs [64 hex digits] [--icon=full]
//
// --icon=full puts the three-ring cut on the app icons. Without it the icons
// carry the small cut (the dot and two heavier rings), which holds at 29px.
//
// Writes every file in brand/identity. Nothing else draws the mark by hand.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const N = 64;
export const WORD = '0000013489cfeb96422234567899aba98765433222110000000000000000000000'.slice(0, N);
const hex = process.argv.slice(2).find((a) => /^[0-9a-f]{64}$/.test(a)) ?? WORD;
const ICON_SMALL = !process.argv.includes('--icon=full');
// Sixteen steps of loudness draw corners. Three soft passes round the levels into water.
let L = [...hex].map((c) => parseInt(c, 16) / 15);
for (let pass = 0; pass < 3; pass++) L = L.map((v, i) => (L[(i + N - 1) % N] + 2 * v + L[(i + 1) % N]) / 4);
const mean = L.reduce((a, b) => a + b) / N;

const levelAt = (t) => {
  // Catmull-Rom through four neighbours, with no corner at each level.
  const x = (((t % 1) + 1) % 1) * N, i = Math.floor(x), f = x - i;
  const p0 = L[(i + N - 1) % N], p1 = L[i % N], p2 = L[(i + 1) % N], p3 = L[(i + 2) % N];
  return Math.max(0, 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f));
};
const read = (t, w) => (levelAt(t - w) + 2 * levelAt(t) + levelAt(t + w)) / 4;

/** Points of one ring around the origin. Outer rings bend more and arrive later. */
function points(R, bend, late, w = 0.02) {
  return Array.from({ length: 360 }, (_, i) => {
    const t = i / 360, a = t * 2 * Math.PI - Math.PI / 2, r = R * (1 + bend * (read(t - late, w) - mean));
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
}

/** Fits rings into a 48 box with `pad` clear on every side; the dot keeps its place among them. */
function fit(rings, pad) {
  const all = rings.flat();
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = (48 - 2 * pad) / Math.max(x1 - x0, y1 - y0);
  const at = ([x, y]) => [24 + (x - (x0 + x1) / 2) * k, 24 + (y - (y0 + y1) / 2) * k];
  return { k, dot: at([0, 0]), paths: rings.map((r) => r.map(at).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(3)} ${y.toFixed(3)}`).join('') + 'Z') };
}

/**
 * The mark. `small` is the cut for 24px and under: the dot and two heavier rings.
 * `stroke` is for the favicon alone, and `dotR` for the proof sheet's candidate: no shipped cut sets it.
 */
export function mark({ small = false, line = '#f2e6d0', dot = '#e0a062', pad = 1.6, stroke = small ? 3 : 2.4, dotR = small ? 4 : 4.2 } = {}) {
  const rings = small ? [points(10.5, 0.26, 0.015, 0.03), points(18, 0.42, 0, 0.03)] : [points(9.5, 0.22, 0.02), points(15, 0.34, 0.01), points(20.5, 0.44, 0)];
  const f = fit(rings, pad + stroke / 2);
  return `<circle cx="${f.dot[0].toFixed(3)}" cy="${f.dot[1].toFixed(3)}" r="${(dotR * f.k).toFixed(3)}" fill="${dot}"/>`
    + f.paths.map((d) => `<path d="${d}" fill="none" stroke="${line}" stroke-width="${stroke}" stroke-linejoin="round"/>`).join('');
}
const svg = (inner, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"${extra}>${inner}</svg>\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'identity');
  mkdirSync(out, { recursive: true });
  const GROUND = '#070d14', INK = '#070d14';
  const files = {
    'mark.svg': svg(mark()),
    'mark-small.svg': svg(mark({ small: true })),
    'mark-ink.svg': svg(mark({ line: INK, dot: INK })),           // one colour: paper, print, blind stamp
    'mark-small-ink.svg': svg(mark({ small: true, line: INK, dot: INK })),
    'favicon.svg': svg(`<rect width="48" height="48" fill="${GROUND}"/>` + mark({ small: true, pad: 2, stroke: 3.6 })), // heavier rings: a tab is 16px
    // App icon: the mark spans 62% of a full-bleed tile. Maskable: a launcher shows the middle 80% of the
    // tile, so 50% of the tile is the same 62% of what is seen, and stays inside every launcher's cut.
    'icon.svg': svg(`<rect width="48" height="48" fill="${GROUND}"/><g transform="translate(24 24) scale(.62) translate(-24 -24)">${mark({ small: ICON_SMALL, pad: 0 })}</g>`),
    'icon-maskable.svg': svg(`<rect width="48" height="48" fill="${GROUND}"/><g transform="translate(24 24) scale(.5) translate(-24 -24)">${mark({ small: ICON_SMALL, pad: 0 })}</g>`),
  };
  for (const [name, body] of Object.entries(files)) writeFileSync(join(out, name), body);
  // The one check: every point of every file stays inside the box, and the cut is the same every run.
  for (const body of Object.values(files)) {
    for (const m of body.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) {
      if (+m[1] < 0 || +m[1] > 48 || +m[2] < 0 || +m[2] > 48) throw new Error('the mark leaves its box');
    }
  }
  // And no corner: along any ring, the heading turns less than 6 degrees from one 1-degree point to the next.
  let worst = 0;
  for (const [name, body] of Object.entries(files)) {
    let most = 0;
    for (const [, d] of body.matchAll(/ d="([^"]+)"/g)) {
      const p = [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
      for (let i = 0; i < p.length; i++) {
        const [a, b, c] = [p[i], p[(i + 1) % p.length], p[(i + 2) % p.length]];
        const t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
        most = Math.max(most, Math.abs(((t + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * 180 / Math.PI);
      }
    }
    console.log(`${name}: largest turn ${most.toFixed(2)} degrees`);
    worst = Math.max(worst, most);
  }
  if (worst > 6) throw new Error(`a ring turns ${worst.toFixed(2)} degrees between two points: the mark has a corner`);
  console.log(`mark cut from ${hex}, icons in the ${ICON_SMALL ? 'small' : 'full'} cut: ${Object.keys(files).join(', ')}`);
}
