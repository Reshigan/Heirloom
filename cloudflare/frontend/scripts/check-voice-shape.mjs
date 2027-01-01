// The one check on the voice shape: a fixed level string gives fixed ring radii.
// VoiceShape.swift and Shape.kt must give the same numbers to 1e-9.   node scripts/check-voice-shape.mjs
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
const src = readFileSync(new URL('../src/lib/voiceShape.ts', import.meta.url), 'utf8');
const { decodeShape, ringRadius } = await import('data:text/javascript,' + encodeURIComponent(transformSync(src, { loader: 'ts' }).code));

export const SHAPE = '850a61adaca5398524ebdca850ada951bcacfd718fc9ba849cddc751cbcba740';
const WANT = { 0: 0.2231232512, 4: 0.44543065173333335, 8: 0.6412970338986668 }; // ringRadius(levels, ring, 0.25)
const levels = decodeShape(SHAPE);
for (const [ring, want] of Object.entries(WANT)) {
  const got = ringRadius(levels, +ring, 0.25);
  console.log(`ringRadius(ring ${ring}, turn 0.25) = ${got}`);
  if (Math.abs(got - want) > 1e-9) { console.error(`  expected ${want}`); process.exitCode = 1; }
}
// For the record only: how far a ring's heading turns between 1-degree points. A lively recording turns
// sharply because its levels do; the 6-degree limit is for the mark's cuts (brand/render.mjs checks those).
let worst = 0;
for (let ring = 0; ring < 9; ring++) {
  const p = Array.from({ length: 360 }, (_, i) => { const a = (i / 360) * 2 * Math.PI, r = ringRadius(levels, ring, i / 360); return [Math.cos(a) * r, Math.sin(a) * r]; });
  for (let i = 0; i < 360; i++) {
    const [a, b, c] = [p[i], p[(i + 1) % 360], p[(i + 2) % 360]];
    const d = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    worst = Math.max(worst, Math.abs(((d + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * 180 / Math.PI);
  }
}
console.log(`largest turn between 1-degree points, all 9 rings: ${worst.toFixed(2)} degrees`);
console.log(process.exitCode ? 'FAIL' : 'ok');
