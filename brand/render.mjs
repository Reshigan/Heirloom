// Puts the mark where the website needs it, draws the link cards, and prints the mark's proof sheet.
//
//   node brand/mark/make.mjs    cuts the mark into brand/identity (run that first if the mark changed)
//   node brand/render.mjs       copies it into the site, renders the icons, the cards and brand/identity/proof.png
//
// Everything here is made from brand/identity and the site's own fonts, with the
// Chrome that Playwright launches. Nothing is drawn by hand.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mark } from './mark/make.mjs';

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
// The ink mark on a screen's paper: the dot is the voice brown.
const onPaper = inline('mark-ink.svg').replace(/(<circle[^>]*fill=")#070d14/, '$1#8a4f1c');
const cards = {
  'og/ask.png': page(
    `<main>${onPaper}<h1>A question from your family.</h1><p>Tap to answer out loud. No app, no account.</p><b>Heirloom</b></main>`,
    `body { background: ${PAPER}; color: ${INK}; }
     main { height: 630px; padding: 64px 90px; display: flex; flex-direction: column; }
     svg { width: 120px; height: 120px; margin-left: -5px; }
     h1 { font-size: 76px; line-height: 1.06; margin-top: 44px; max-width: 900px; font-variation-settings: 'opsz' 30; }
     p { font-family: 'Source Serif 4'; font-size: 40px; line-height: 1.2; color: ${INK2}; margin-top: 22px; }
     b { font-family: Fraunces; font-weight: 400; font-size: 40px; letter-spacing: -0.01em; color: ${INK}; margin-top: auto; }`),
};

// The same dark card for everything else a family shares, and for posts. None of them names anybody.
const dark = (h1, w = 1200, h = 630) => page(
  `<main>${inline('mark.svg')}<h1>${h1}</h1><p>Heirloom</p></main>`,
  `body { width: ${w}px; height: ${h}px; background: ${GROUND}; color: ${BONE}; }
   main { height: ${h}px; padding: ${h > 700 ? '110px 90px' : '64px 90px'}; display: flex; flex-direction: column; }
   svg { width: ${h > 700 ? 190 : 120}px; height: ${h > 700 ? 190 : 120}px; margin-left: -5px; }
   h1 { font-size: ${h > 700 ? 116 : 76}px; line-height: 1.06; margin-top: ${h > 700 ? 80 : 44}px; max-width: 900px; font-variation-settings: 'opsz' 30; }
   p { font-family: Fraunces; font-weight: 400; font-size: ${h > 700 ? 52 : 40}px; letter-spacing: -0.01em; margin-top: auto; }`);
Object.assign(cards, {
  'og/entry.png': dark('A family story, shared with&nbsp;you.'),
  'og/inherit.png': dark('Someone kept this for&nbsp;you.'),
  'og/milestone.png': dark('Remembered by their&nbsp;family.'),
  'og/wrapped.png': dark('A year of their&nbsp;stories.'),
});

// 3. The icons: the cut svg at each size a phone or a browser asks for.
const icons = [
  ['icons/icon-192.png', 'icon.svg', 192], ['icons/icon-512.png', 'icon.svg', 512],
  ['icons/icon-maskable-192.png', 'icon-maskable.svg', 192], ['icons/icon-maskable-512.png', 'icon-maskable.svg', 512],
  ['icons/apple-touch-icon.png', 'icon.svg', 180], ['brand/mark.png', 'icon.svg', 1024],
  ['../../../native/store/play-icon-512.png', 'icon.svg', 512],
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
  // Two frames: on a busy machine the shot could be taken before the resized page was painted, and cut the icon in half.
  await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await tab.screenshot({ path: pub(out) });
  console.log(out);
}

// The mark at the head of an email, which is paper. Mail programs do not draw svg.
await tab.setViewportSize({ width: 144, height: 144 });
await tab.setContent(`<body style="margin:0;background:${PAPER}">${onPaper.replace('<svg ', '<svg width="144" height="144" style="display:block" ')}`);
await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
await tab.screenshot({ path: pub('brand/mark-paper.png') });

// The pictures a browser shows when it offers to install the site, from the running site:
//   SITE=http://localhost:3000 node brand/render.mjs
// The site's own cards are made here too: its record and its headline, at the size of a link card and two posts.
if (process.env.SITE) {
  for (const [out, width, height, h1, disc, place] of [
    ['og-image', 1200, 630, 'font-size:84px;left:64px;top:60px;width:620px', 'width:820px;left:640px;top:-60px', 'bottom:44px'],
    ['social-square', 1080, 1080, 'font-size:98px;left:64px;top:170px;width:960px', 'width:1120px;left:190px;top:510px', 'top:56px'],
    ['social-vertical', 1080, 1920, 'font-size:98px;left:64px;top:330px;width:960px', 'width:1400px;left:60px;top:760px', 'top:190px'],
  ]) {
    const card = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    await card.goto(process.env.SITE, { waitUntil: 'load' });
    await card.waitForSelector('.site-disc.wide .disc-groove');
    await card.evaluate(([h1, disc, place]) => {
      const site = document.querySelector('main.site');
      const say = site.querySelector('h1'), rec = site.querySelector('.site-disc.wide .disc'), logo = site.querySelector('.fa-nav a');
      say.style.cssText = `position:absolute;${h1}`.replace(/font-size:(\w+)/, 'font-size:$1 !important');
      rec.style.cssText = `position:absolute;${disc}`;
      logo.style.cssText = `position:absolute;left:64px;${place};display:flex;align-items:center;gap:10px;transform:scale(1.5);transform-origin:left ${place.split(':')[0]}`;
      const sheet = document.createElement('div');
      sheet.dataset.sleeve = 'pink';
      sheet.style.cssText = 'position:fixed;inset:0;z-index:99;overflow:hidden';
      sheet.append(rec, say, logo);
      site.append(sheet);
    }, [h1, disc, place]);
    await card.evaluate(() => document.fonts.ready);
    await card.screenshot({ path: pub(`${out}.png`) });
    await card.close();
    console.log(`${out}.png`);
  }
  for (const [out, path, width, height, deviceScaleFactor] of [['screenshot-wide', '/', 1280, 800, 1], ['screenshot-narrow', '/', 390, 844, 2], ['screenshot-book', '/book-of-answers', 390, 844, 2]]) {
    const shot = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, reducedMotion: 'reduce' });
    await shot.goto(process.env.SITE + path, { waitUntil: 'load' });
    await shot.waitForTimeout(2500);
    await shot.screenshot({ path: pub(`${out}.png`) });
    await shot.close();
    console.log(`${out}.png`);
  }
}

// 4. The proof sheet: every cut at the sizes it has to hold, on the grounds it meets, at one pixel to the
//    pixel. Bone cuts are shown on the dark ground and ink cuts on paper and white, where each is used;
//    the tiles are shown on all three. Two candidates that are NOT shipped stand beside them, to be
//    shown to people who have not been told what the mark is.
const SIZES = [16, 20, 24, 32, 48, 180];
const wrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">${inner}</svg>`;
const tile = (inner) => wrap(`<rect width="48" height="48" fill="${GROUND}"/><g transform="translate(24 24) scale(.62) translate(-24 -24)">${inner}</g>`);
const at = (svg, n) => svg.replace('<svg ', `<svg width="${n}" height="${n}" `);
const shipped = (f) => [f, inline(f)];
const DARK_CUTS = [shipped('mark.svg'), shipped('mark-small.svg')];
const INK_CUTS = [shipped('mark-ink.svg'), shipped('mark-small-ink.svg')];
const TILES = [shipped('favicon.svg'), shipped('icon.svg'), shipped('icon-maskable.svg')];
const CAND_DOT = 'Candidate, not shipped: small cut, dot r 2.8';
const CAND_TILE = ['Candidate, not shipped: three-ring cut on the icon tile', tile(mark({ pad: 0 }))];
const grounds = [
  [GROUND, BONE, [...DARK_CUTS, ...TILES, [CAND_DOT, wrap(mark({ small: true, dotR: 2.8 }))], CAND_TILE]],
  [PAPER, INK, [...INK_CUTS, ...TILES, [CAND_DOT, wrap(mark({ small: true, dotR: 2.8, line: INK, dot: INK }))], CAND_TILE]],
  ['#ffffff', INK, [...INK_CUTS, ...TILES, [CAND_DOT, wrap(mark({ small: true, dotR: 2.8, line: INK, dot: INK }))], CAND_TILE]],
];
// One colour, no greys: what a laser printer or a stamp maker is given. 300 dots to the inch.
const BITS = [['mark-ink.svg', inline('mark-ink.svg'), [[12, 142], [9, 106]]], ['mark-small-ink.svg', inline('mark-small-ink.svg'), [[12, 142], [4.5, 53]]],
  [CAND_DOT, wrap(mark({ small: true, dotR: 2.8, line: INK, dot: INK })), [[12, 142], [4.5, 53]]]];
const proof = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: 'Source Serif 4'; src: url(${font('source-serif-4', 'source-serif-4-latin-wght-normal.woff2')}); font-weight: 200 900; }
* { margin: 0; box-sizing: border-box; } body { width: 1000px; font: 16px/1.3 'Source Serif 4'; }
section { padding: 28px 32px; } h2 { font-weight: 400; font-size: 20px; margin-bottom: 12px; }
.row { display: flex; align-items: flex-end; gap: 24px; padding: 14px 0; border-top: 1px solid currentColor; }
.row > p { width: 250px; flex: none; } figure { display: grid; gap: 6px; justify-items: start; } figcaption { font-size: 13px; }
svg, canvas { display: block; }
</style>
${grounds.map(([bg, fg, cuts]) => `<section style="background:${bg};color:${fg}"><h2>On ${bg}</h2>${cuts.map(([name, svg]) =>
    `<div class="row"><p>${name}</p>${SIZES.map((n) => `<figure>${at(svg, n)}<figcaption>${n}</figcaption></figure>`).join('')}</div>`).join('')}</section>`).join('')}
<section style="background:#fff;color:${INK}"><h2>One bit, 300 dots to the inch, shown one dot to the pixel</h2>${BITS.map(([name, svg, sizes]) =>
    `<div class="row"><p>${name}</p>${sizes.map(([mm, px]) => `<figure><canvas width="${px}" height="${px}" data-svg="${encodeURIComponent(svg)}"></canvas><figcaption>${mm}mm, ${px} dots</figcaption></figure>`).join('')}</div>`).join('')}</section>`;
await tab.setViewportSize({ width: 1000, height: 800 });
await tab.setContent(proof);
await tab.evaluate(async () => {
  await document.fonts.ready;
  for (const c of document.querySelectorAll('canvas')) {
    const img = new Image();
    img.src = 'data:image/svg+xml,' + c.dataset.svg;
    await img.decode();
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) d.data[i] = d.data[i + 1] = d.data[i + 2] = d.data[i] + d.data[i + 1] + d.data[i + 2] < 384 ? 0 : 255;
    g.putImageData(d, 0, 0);
  }
});
await tab.screenshot({ path: id('proof.png'), fullPage: true });
console.log('identity/proof.png');
await browser.close();
