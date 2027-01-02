/**
 * The launch flow in a real browser against a real local API: nothing is mocked.
 * A child's question, a spoken answer, her page, her choices, a reply, the bound
 * book, and the closed state on a family phone. Fails on the first thing wrong.
 *
 *   CHANNEL=chrome WEB=http://localhost:3000 API=http://127.0.0.1:8787/api OUT=/tmp/shots node scripts/launch-flow.mjs
 */
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const WEB = process.env.WEB ?? 'http://localhost:3000';
const API = process.env.API ?? 'http://127.0.0.1:8787/api';
const OUT = process.env.OUT ?? 'launch-shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: process.env.CHANNEL, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const problems = [];
const open = [];
process.on('uncaughtException', async (e) => {
  console.error(e.message, e.stack?.match(/launch-flow\.mjs:\d+/)?.[0]);
  for (const [i, p] of open.entries()) console.error(i, p.url().split('#')[0], await p.screenshot({ path: `${OUT}/failed-${i}.png` }).then(() => 'see failed shot', String));
  process.exit(1);
});
async function phone(size = {}) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block',
    permissions: ['microphone', 'clipboard-read', 'clipboard-write'], ...size });
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined }); });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  open.push(page);
  page.on('pageerror', (e) => problems.push(String(e)));
  return page;
}
async function member(email) {
  const body = { email, password: 'ValidPassword123!', firstName: 'Maya', lastName: 'Test', acceptedTerms: true };
  const r = await (await fetch(`${API}/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  assert(r.token, JSON.stringify(r));
  const page = await phone();
  await page.context().addInitScript((r) => {
    if (location.protocol === 'about:' || localStorage.getItem('token')) return;
    localStorage.setItem('token', r.token); localStorage.setItem('refreshToken', r.refreshToken);
    localStorage.setItem('heirloom-auth', JSON.stringify({ state: { user: r.user, isAuthenticated: true }, version: 0 }));
  }, r);
  return { page, token: r.token };
}
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });
const clip = (p) => p.evaluate(() => navigator.clipboard.readText());
const button = (p, name) => p.getByRole('button', { name, exact: true });

// 1. A child's question, with the child's voice only after a guardian says yes.
const { page: maya, token } = await member(`flow-${Date.now()}@example.com`);
await maya.goto(`${WEB}/ask/new`);
await maya.getByLabel('Who would you like to ask?').fill('Grandma');
await maya.getByLabel('Your question').fill('Did you have a dog when you were small?');
await maya.getByLabel('A child is asking this, with me').check();
await maya.getByLabel('The child’s first name').fill('Ben');
assert.equal(await button(maya, 'Say it aloud').count(), 0, 'no recorder before the guardian agrees');
await maya.getByLabel(/parent or guardian/).check();
await button(maya, 'Say it aloud').waitFor();
await shot(maya, '01-child-question');
await button(maya, 'Ask this question').click();
await maya.getByText('Ready for Grandma').waitFor();
await button(maya, 'Copy the message and link').click();
const message = await clip(maya);
assert.match(message, /Ben has a question for you/);
const ask = message.match(/http\S+\/q\/\S+/)[0];
await shot(maya, '02-ready');

// 2. Her page, before she has answered anything.
await maya.goto(`${WEB}/ask`);
await maya.getByRole('link', { name: /Grandma/ }).first().click();
await maya.getByRole('button', { name: /Make a page for/ }).click();
await maya.getByText('Send it only to').waitFor();
const copies = button(maya, 'Copy the message and link');
await copies.last().click();
const hers = (await clip(maya)).match(/http\S+\/p\/\S+/)[0];
await maya.getByText('A page for Grandma to keep').scrollIntoViewIfNeeded();
await shot(maya, '03-make-page');

const rose = await phone();
await rose.goto(hers);
await rose.getByText('Ben asked you, with Maya:').waitFor();
await shot(rose, '04-her-next-question');
assert(!rose.url().includes('#'), 'the key leaves the address bar');

// 3. She answers out loud, from her page.
await rose.getByRole('link', { name: 'Answer this' }).click();
await button(rose, 'Record my answer').click();
await rose.waitForTimeout(3500);
await button(rose, 'I am finished').click();
await button(rose, 'Send to Maya').click();
await rose.getByText('Thank you. Maya will hear this.').waitFor();

// 4. The page opens again from a plain address, and she sees her answer and chooses.
await rose.getByRole('link', { name: 'Back to my page' }).click();
await rose.getByText('There is nothing you need to do').waitFor();
await shot(rose, '05-nothing-to-do');
await button(rose, 'See my answers').click();
await rose.getByText('May this be printed in the book?').waitFor();
await rose.waitForTimeout(600);
await shot(rose, '06-her-choice');
await button(rose, 'Yes, it may be printed').click();
await rose.getByText('You said this may be printed.').waitFor();
await shot(rose, '07-chosen');

// 5. Maya writes the words down, which asks Rose again, and answers back.
await maya.goto(`${WEB}/ask/book`);
await maya.getByLabel(/words, written down/).fill('We had a brown dog called Simba. He slept under the stove, and my father pretended not to know.');
await button(maya, 'Save these words').click();
await maya.getByText('Saved. They are on the page above.').waitFor();
await maya.goto(`about:blank`);
await maya.goto(ask);
await maya.getByRole('button', { name: /Go on without listening/ }).click();
await button(maya, 'Type my reply').click();
await maya.getByLabel('Your reply').fill('Ben wants to know what Simba ate.');
await button(maya, 'Send my reply').click();
await maya.getByText('Your reply is saved').waitFor();
await rose.goto(hers);
await rose.getByText('Grandma, there is a message for you.').waitFor();
await shot(rose, '08-reply');
await rose.getByRole('link', { name: 'Open the message' }).click();
await rose.getByText('Ben wants to know what Simba ate.').waitFor();
await rose.goto(hers.split('#')[0]);
await rose.getByText('There is nothing you need to do').waitFor();
await button(rose, 'See my answers').click();
await rose.getByText('We had a brown dog called Simba').waitFor();
await button(rose, 'Yes, it may be printed').click();
await rose.getByText('You said this may be printed.').waitFor();

// 6. A typed answer, and the bound book: only what she agreed to.
const seeded = await maya.evaluate(async ({ API, token }) => {
  const c = await import('/src/lib/askCrypto.ts');
  const post = (u, b, auth) => fetch(API + u, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(b) }).then((r) => r.json());
  for (const [q, a] of [['What did your mother cook on a Sunday?', 'Chicken and yellow rice, and beans if there was money. She sang while she cooked, always the same hymn, and we knew from the verse how long we still had to wait.'],
    ['What is the longest journey you ever made, and who was with you when you set out, and what did you carry, and what did you leave behind that you still think about today?', 'The train to Durban in 1961.']]) {
    const key = c.newAskKey();
    const { ask } = await post('/asks', { question: await c.sealText(key, q), toName: await c.sealText(key, 'Grandma') }, true);
    c.rememberAskKey(ask.id, key);
    await post(`/asks/public/${ask.token}/answer`, { text: await c.sealText(key, a) });
  }
  return true;
}, { API, token });
assert(seeded);
await maya.goto(`${WEB}/ask`); // puts the new ones on her page
await maya.getByRole('heading', { name: 'Your people' }).waitFor();
await maya.waitForTimeout(1200);
await rose.goto(hers);
await button(rose, 'See my answers').click();
await button(rose, 'Yes, it may be printed').first().click();
await rose.waitForTimeout(800);
await shot(rose, '09-her-answers');
// One taken back is not asked for again, and it is not announced. Nor is her own reply.
const sunday = rose.locator('section').filter({ hasText: 'cook on a Sunday' });
if (await button(sunday, 'Change this').count()) await button(sunday, 'Change this').click();
await button(sunday, 'Take my answer back').click();
await button(sunday, 'Yes, remove it').click();
await rose.getByText('Chicken and yellow rice').waitFor({ state: 'detached' });
await button(rose, 'Back').click();
await rose.getByText('There is nothing you need to do').waitFor();
await rose.goto(hers.split('#')[0]);
await button(rose, 'See my answers').click();
await button(rose, 'Yes, it may be printed').first().click();
await rose.waitForTimeout(600);
// The address of the page without its key can do nothing.
const bareToken = hers.split('#')[0].split('/').pop();
const { asks: onPage } = await (await fetch(`${API}/ask-pages/open/${bareToken}`)).json();
assert.equal((await fetch(`${API}/ask-pages/open/${bareToken}/choice`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ askId: onPage[0].id, choice: 'remove' }) })).status, 403);
await maya.goto(`${WEB}/ask/book?bound=1`);
await maya.getByText('The bound book.').waitFor();
await maya.getByText('2 answers that may be printed.').waitFor();
assert.equal(await maya.getByText('Ben wants to know what Simba ate.').count(), 0, 'no reply she was not asked about');
await maya.goto(`${WEB}/ask/book`);
await maya.waitForTimeout(1200);
await shot(maya, '10-book-screen');
await maya.pdf({ path: `${OUT}/book.pdf`, preferCSSPageSize: true, printBackground: true });

// 7. Someone else in the family, then the same phone after Grandma has died.
const sam = await phone();
await sam.goto(ask);
await sam.getByRole('button', { name: /Go on without listening/ }).click();
await sam.getByText('Is there someone whose voice').waitFor();
await sam.getByText('Say something back to Grandma').waitFor();
await maya.goto(`${WEB}/ask`);
await maya.getByRole('link', { name: /Grandma/ }).last().click();
await button(maya, 'Stop asking Grandma').click();
await button(maya, 'Grandma has died').click();
await maya.waitForTimeout(1000);
await shot(maya, '11-died');
await sam.goto('about:blank');
await sam.goto(ask);
await sam.getByRole('button', { name: 'Share this answer' }).or(sam.getByRole('button', { name: /Go on/ })).first().waitFor();
if (await sam.getByRole('button', { name: /Go on/ }).count()) await sam.getByRole('button', { name: /Go on/ }).click();
await sam.getByRole('button', { name: 'Share this answer' }).waitFor();
assert.equal(await sam.getByText('Say something back').count(), 0, 'no reply is invited');
assert.equal(await sam.getByText('Is there someone whose voice').count(), 0, 'no prompt after a death');
await shot(sam, '12-family-closed');

// 8. Narrow phone, large text, a dead link, and no link key.
const small = await phone({ viewport: { width: 320, height: 568 } });
await small.goto(hers);
await button(small, 'See my answers').click();
await small.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
await small.waitForTimeout(500);
assert(await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off a small phone at large text');
await shot(small, '13-small-large-text');
await small.goto(`${WEB}/p/nothing-here#${'A'.repeat(43)}`);
await small.getByText('This link no longer works.').waitFor();
const bare = await phone();
await bare.goto(hers.split('#')[0]);
await bare.getByText('To open your page, go back to the message').waitFor();
await shot(bare, '14-no-key');

assert.deepEqual(problems, []);
await browser.close();
console.log('launch flow: ok');
