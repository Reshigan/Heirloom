// Renders the launcher's two layers and the launch mark as PNGs from brand/identity (made by brand/mark/make.mjs),
// with the Chrome that Playwright drives, as brand/render.mjs renders the web's icons. Run: node native/android/make_icons.mjs
//
// Why these three are not vector drawables: Android's own rasteriser leaves a one-pixel tick across a stroked ring where
// it turns back on itself (its leftmost and rightmost points). The same paths drawn by Chrome at the same size have none.
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const res = join(here, 'app', 'src', 'main', 'res');
const { chromium } = createRequire(join(repo, 'cloudflare', 'frontend', 'package.json'))('@playwright/test');

/** The cut's dot and rings alone, on nothing, held at [scale] about the middle of its 48 box. [one]: every shape in this colour. */
function layer(name, scale, one) {
  const svg = readFileSync(join(repo, 'brand', 'identity', name), 'utf8');
  const shapes = [...svg.matchAll(/<(?:circle|path) [^>]+\/>/g)].map((m) => m[0]);
  if (shapes.length < 3) throw new Error(`${name}: no dot and rings found`);
  const body = one ? shapes.join('').replace(/(fill|stroke)="#\w+"/g, `$1="${one}"`) : shapes.join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><g transform="translate(24 24) scale(${scale}) translate(-24 -24)">${body}</g></svg>`;
}

// Launcher: a mask shows the middle 72 of 108. The small cut (two rings) spans 62% of what shows, as in icon.svg.
const ICON = (0.62 * 72) / 108;
// Launch: Android 12 cuts the icon to a circle two thirds of its box. Held at 0.58 it reaches 91.5dp of the 96dp circle, and was shot whole at that (0.66 was cut).
const MARK = 0.58;
const cuts = [
  ['mipmap', 'ic_launcher_foreground', 108, layer('icon.svg', ICON)],
  ['mipmap', 'ic_launcher_monochrome', 108, layer('icon.svg', ICON, '#ffffff')], // themed icons: the system supplies the colour
  ['drawable', 'mark', 288, layer('mark.svg', MARK)],
];
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

const browser = await chromium.launch({ channel: 'chrome' });
for (const [folder, file, dp, svg] of cuts) {
  for (const [name, k] of Object.entries(densities)) {
    const px = dp * k;
    const tab = await browser.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
    await tab.setContent(`<body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${px}" height="${px}" style="display:block" `)}</body>`);
    mkdirSync(join(res, `${folder}-${name}`), { recursive: true });
    await tab.screenshot({ path: join(res, `${folder}-${name}`, `${file}.png`), omitBackground: true });
    await tab.close();
    console.log(`${folder}-${name}/${file}.png ${px}px`);
  }
}
await browser.close();
