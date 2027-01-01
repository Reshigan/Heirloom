// Puts the mark where the website needs it, and draws the two link cards.
//
//   node brand/mark/make.mjs    cuts the mark into brand/identity (run that first if the mark changed)
//   node brand/render.mjs       copies it into the site, renders the icons and the cards
//
// Everything here is made from brand/identity and the site's own fonts, with the
// Chrome that Playwright launches. Nothing is drawn by hand.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const id = (f) => join(here, 'identity', f);
const site = join(here, '..', 'cloudflare', 'frontend');
const pub = (f) => join(site, 'public', f);
const need = createRequire(join(site, 'package.json'));
const { chromium } = need('@playwright/test');

// 1. The svg files the site serves or builds in, exactly as cut.
mkdirSync(pub('brand'), { recursive: true });
mkdirSync(join(site, 'src', 'loom', 'mark'), { recursive: true });
copyFileSync(id('favicon.svg'), pub('favicon.svg'));
copyFileSync(id('icon.svg'), pub('icon.svg'));
copyFileSync(id('mark.svg'), pub('brand/mark.svg'));          // the splash, before the app has loaded
copyFileSync(id('mark-ink.svg'), pub('brand/mark-ink.svg'));  // the same, on paper
copyFileSync(id('mark-small.svg'), pub('brand/mark-small.svg')); // the offline page's corner
copyFileSync(id('mark.svg'), join(site, 'src/loom/mark/mark.svg'));             // HLogo, 25px and up
copyFileSync(id('mark-small.svg'), join(site, 'src/loom/mark/mark-small.svg')); // HLogo, 24px and under

const GROUND = '#070d14', BONE = '#f2e6d0', PAPER = '#f4ecdc', INK = '#070d14', INK2 = '#3d382f';
// Inlined: a page set from a string may not read font files from the disk.
const font = (pkg, file) => `data:font/woff2;base64,${readFileSync(join(site, 'node_modules', '@fontsource-variable', pkg, 'files', file)).toString('base64')}`;
const inline = (f) => readFileSync(id(f), 'utf8');
const page = (body, css) => `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Fraunces; src: url(${font('fraunces', 'fraunces-latin-full-normal.woff2')}); font-weight: 100 900; }
@font-face { font-family: 'Source Serif 4'; src: url(${font('source-serif-4', 'source-serif-4-latin-wght-normal.woff2')}); font-weight: 200 900; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; -webkit-font-smoothing: antialiased; }
h1 { font-family: Fraunces; font-weight: 400; letter-spacing: -0.015em; text-wrap: balance; }
svg { display: block; }
${css}</style>${body}`;

// 2. The cards: one family, the same 90px left margin, the mark at the top and
//    the wordmark at the foot. The question card is paper, as the page it opens
//    is, with the mark's dot in the voice brown. It names nobody: the question
//    and who asked stay behind the link.
const cards = {
  'og/ask.png': page(
    `<main>${inline('mark-ink.svg').replace(/(<circle[^>]*fill=")#070d14/, '$1#8a4f1c')}<h1>A question from your family.</h1><p>Tap to answer out loud. No app, no account.</p><b>Heirloom</b></main>`,
    `body { background: ${PAPER}; color: ${INK}; }
     main { height: 630px; padding: 64px 90px; display: flex; flex-direction: column; }
     svg { width: 120px; height: 120px; margin-left: -5px; }
     h1 { font-size: 76px; line-height: 1.06; margin-top: 44px; max-width: 900px; }
     p { font-family: 'Source Serif 4'; font-size: 40px; line-height: 1.2; color: ${INK2}; margin-top: 22px; }
     b { font-family: Fraunces; font-weight: 400; font-size: 40px; letter-spacing: -0.01em; color: ${INK}; margin-top: auto; }`),
  'og-image.png': page(
    `<main>${inline('mark.svg')}<h1>Ask someone you love one question.</h1><p>Heirloom</p></main>`,
    `body { background: ${GROUND}; color: ${BONE}; }
     main { height: 630px; padding: 64px 90px; display: flex; flex-direction: column; }
     svg { width: 120px; height: 120px; margin-left: -5px; }
     h1 { font-size: 76px; line-height: 1.06; margin-top: 44px; max-width: 900px; }
     p { font-family: Fraunces; font-weight: 400; font-size: 40px; letter-spacing: -0.01em; margin-top: auto; }`),
};

// 3. The icons: the cut svg at each size a phone or a browser asks for.
const icons = [
  ['icons/icon-192.png', 'icon.svg', 192], ['icons/icon-512.png', 'icon.svg', 512],
  ['icons/icon-maskable-192.png', 'icon-maskable.svg', 192], ['icons/icon-maskable-512.png', 'icon-maskable.svg', 512],
  ['icons/apple-touch-icon.png', 'icon.svg', 180], ['brand/mark.png', 'icon.svg', 1024],
];

const browser = await chromium.launch({ channel: 'chrome' });
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [out, html] of Object.entries(cards)) {
  await tab.setContent(html);
  await tab.evaluate(() => document.fonts.ready);
  // The one check: a card set in a fallback face is not the card.
  const set = await tab.evaluate(() => document.fonts.check('72px Fraunces') && ![...document.fonts].some((f) => f.status === 'error'));
  if (!set) throw new Error(`${out}: the fonts did not load`);
  await tab.screenshot({ path: pub(out) });
  console.log(out);
}
for (const [out, svg, size] of icons) {
  await tab.setViewportSize({ width: size, height: size });
  await tab.setContent(`<body style="margin:0">${inline(svg).replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}`);
  await tab.screenshot({ path: pub(out) });
  console.log(out);
}
await browser.close();
