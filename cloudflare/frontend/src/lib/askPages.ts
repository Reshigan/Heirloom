/**
 * Her page: one lasting link for a person the member asks (pages/HerPage.tsx).
 *
 * The page has a key of its own, made here, which opens the key of each
 * question on it. It is kept beside the question keys, under the page's id, so
 * the recovery code carries it to another device with everything else.
 *
 * Whoever holds the link hears everything on it, so two people with one name
 * must never share a page. Names are all this device has to go by: the member
 * says which questions go on (voice/HerLink.tsx), and nothing is added by
 * itself while it is in doubt.
 */
import { askApi, askPagesApi } from '../services/api';
import { askKeyFor, forgetAskKey, hashOf, newAskKey, openText, rememberAskKey, sealText } from './askCrypto';
import type { MyAsk } from './asks';
import { pageProof } from './herPage';
import { marked, personOf, samePerson, setMark, setPerson } from './people';

/** `url` is null when the page was made on a device whose key has not reached this one. */
export interface HerLink { id: string; url: string | null; key: string | null; name: string | null; asks: string[]; createdAt: string }

const sealed = (pageKey: string, asks: MyAsk[]) =>
  Promise.all(asks.map(async (a) => ({ id: a.id, key: await sealText(pageKey, a.key) })));

/** Every page of this member, opened where this device can. Throws when they cannot be loaded: that is not "none". */
async function myPages(): Promise<HerLink[]> {
  const { data } = await askPagesApi.list();
  return Promise.all(data.pages.map(async (p) => {
    const key = askKeyFor(p.id);
    const name = key ? await openText(key, p.name).catch(() => null) : null;
    return { id: p.id, asks: p.asks, createdAt: p.createdAt, name, ...(key && name !== null
      ? { key, url: `${window.location.origin}/p/${p.token}#${key}` } : { key: null, url: null }) };
  }));
}

/** The pages that hold any of these questions, and the questions on no page at all. */
export async function pagesFor(asks: MyAsk[]): Promise<{ pages: HerLink[]; loose: MyAsk[] }> {
  await syncPages(asks);
  const all = await myPages();
  return { pages: all.filter((p) => asks.some((a) => p.asks.includes(a.id))), loose: asks.filter((a) => !all.some((p) => p.asks.includes(a.id))) };
}

/** Makes a page with these questions on it. `replaces`: its link reached the wrong person, and stops working. */
export async function makePage(name: string, asks: MyAsk[], replaces?: string): Promise<void> {
  const key = newAskKey();
  const { data } = await askPagesApi.make({
    name: await sealText(key, name), proofHash: await hashOf(await pageProof(key)), asks: await sealed(key, asks.slice(0, 200)), replaces,
  });
  rememberAskKey(data.page.id, key);
  if (replaces) forgetAskKey(replaces);
}
export const addToPage = async (page: HerLink, asks: MyAsk[]) => { await askPagesApi.add(page.id, await sealed(page.key!, asks.slice(0, 200))); };

/** What every device showing this answer may invite. Only this device knows why. */
export const closedFor = (a: Pick<MyAsk, 'toName' | 'token'>): 0 | 1 | 2 =>
  personOf(a.toName).rest === 'died' ? 2 : marked('hard', a.token) ? 1 : 0;

// What this device has already told the server, so that undoing it elsewhere is not undone again from here.
const told = (token: string) => `ask-closed-told:${token}`;
const toldOf = (token: string) => { try { return Number(localStorage.getItem(told(token)) || 0); } catch { return 0; } };
export async function setClosed(asks: { id: string; token: string }[], level: 0 | 1 | 2): Promise<void> {
  if (!asks.length) return;
  await askApi.close(asks.map((a) => a.id), level);
  for (const a of asks) { try { localStorage.setItem(told(a.token), String(level)); } catch { /* told again next time */ } }
}

/**
 * Keeps the server in step with this device, and this device with the others: a
 * person marked as having died closes their answers everywhere, and undoing
 * that on one device undoes it here. A new question goes on that person's page
 * when there is no doubt whose it is.
 */
export async function syncPages(asks: MyAsk[]): Promise<void> {
  if (!asks.length) return;
  for (const a of asks) {
    const level = closedFor(a);
    if (!level || a.closed >= level || toldOf(a.token) !== level) continue;
    if (level === 2) setPerson(a.toName, { rest: undefined }); else setMark('hard', a.token, false);
  }
  for (const level of [1, 2] as const) await setClosed(asks.filter((a) => closedFor(a) === level && a.closed < level), level);

  const pages = await myPages();
  const loose = asks.filter((a) => !pages.some((p) => p.asks.includes(a.id)));
  for (const p of pages) {
    const theirs = loose.filter((a) => p.name !== null && samePerson(a.toName, p.name));
    // One left off when the page was made, or a second page under this name: two people share it. The member says.
    const doubt = theirs.some((a) => a.createdAt <= p.createdAt) || pages.some((o) => o !== p && (o.name === null || samePerson(o.name, p.name ?? '')));
    if (theirs.length && !doubt && p.key) await addToPage(p, theirs);
  }
}
