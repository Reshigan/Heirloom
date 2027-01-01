// The mark in the app, as bitmaps at 2x and 3x, drawn from brand/identity
// (which brand/mark/make.mjs writes) by the Chrome that Playwright launches.
//
//   node native/ios/make-assets.mjs     then xcodegen -q
//
// Bitmaps, not vectors: Xcode's own drawing of the svg left hairline gaps in the rings.
// Launch is the mark with the name under it. The app icon is the small cut
// (two rings) across 62% of a full ground tile, with no alpha.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const brand = (f) => readFileSync(join(here, '../../brand/identity', f), 'utf8');
const assets = join(here, 'Heirloom/Assets.xcassets');
const { chromium } = createRequire(join(here, '../../cloudflare/frontend/package.json'))('@playwright/test');
const GROUND = '#070d14', BONE = '#f2e6d0';
const fraunces = readFileSync(join(here, 'Heirloom/Fonts/Fraunces.ttf')).toString('base64');
const sized = (svg, w, h = w) => svg.replace('<svg ', `<svg width="${w}" height="${h}" `);
const inner = (svg) => svg.match(/<svg[^>]*>(.*)<\/svg>/s)[1];

const browser = await chromium.launch({ channel: 'chrome' });

/** One svg as name@2x.png and name@3x.png, clear behind. */
async function imageset(name, svg, w, h = w) {
  const dir = join(assets, `${name}.imageset`);
  mkdirSync(dir, { recursive: true });
  for (const old of readdirSync(dir)) rmSync(join(dir, old));
  for (const scale of [2, 3]) {
    const tab = await browser.newPage({ viewport: { width: Math.ceil(w), height: Math.ceil(h) }, deviceScaleFactor: scale });
    await tab.setContent(`<style>@font-face { font-family: Fraunces; src: url(data:font/ttf;base64,${fraunces}); } * { margin: 0 } svg { display: block }</style>${svg}`);
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: join(dir, `${name}@${scale}x.png`), omitBackground: true });
    await tab.close();
  }
  writeFileSync(join(dir, 'Contents.json'), JSON.stringify({
    images: [2, 3].map((s) => ({ idiom: 'universal', scale: `${s}x`, filename: `${name}@${s}x.png` })),
    info: { author: 'xcode', version: 1 },
  }, null, 2) + '\n');
}

await imageset('Mark', sized(brand('mark.svg'), 96), 96);
// Drawn at twice the size it is set in the header, so large text never stretches it.
await imageset('MarkSmall', sized(brand('mark-small.svg'), 48), 48);

// Launch: the mark 96 wide; under it "Heirloom" in Fraunces 400 at 30, one cap height below.
const size = 30, cap = size * 0.7, baseline = 96 + cap * 2, W = 132, H = Math.round(baseline + size * 0.25);
await imageset('Launch', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <g transform="translate(${(W - 96) / 2} 0) scale(2)">${inner(brand('mark.svg'))}</g>
  <text x="${W / 2}" y="${baseline}" text-anchor="middle" font-family="Fraunces" font-size="${size}" letter-spacing="${-0.01 * size}" fill="${BONE}">Heirloom</text></svg>`, W, H);

// The icon. brand/identity/icon.svg once it carries the small cut; until then the same tile made here.
let icon = brand('icon.svg');
if ((icon.match(/<path/g) || []).length !== 2) {
  icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="${GROUND}"/><g transform="translate(24 24) scale(.62) translate(-24 -24)">${inner(brand('mark-small.svg'))}</g></svg>`;
  console.log('icon: made here from mark-small.svg (brand/identity/icon.svg still has three rings)');
}
const out = join(assets, 'AppIcon.appiconset/AppIcon-512@2x.png');
const tab = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await tab.setContent(`<style>* { margin: 0 } svg { display: block }</style>${sized(icon, 1024)}`);
await tab.screenshot({ path: out });
await browser.close();
// An app icon may not carry an alpha channel.
execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").save(sys.argv[1])', out]);
console.log(`Mark, MarkSmall, Launch (${W} x ${H}), AppIcon`);
