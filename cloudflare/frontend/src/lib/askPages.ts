/**
 * Her page: one lasting link for a person the member asks (pages/HerPage.tsx).
 *
 * The page has a key of its own, made here, which opens the key of each
 * question on it. It is kept beside the question keys, under the page's id, so
 * the recovery code carries it to another device with everything else.
 */
import { askApi, askPagesApi } from '../services/api';
import { askKeyFor, forgetAskKey, newAskKey, openText, rememberAskKey, sealText } from './askCrypto';
import type { MyAsk } from './asks';
import { marked, personOf, samePerson } from './people';

export interface HerLink { id: string; url: string; asks: string[] }

const linkOf = (token: string, key: string) => `${window.location.origin}/p/${token}#${key}`;
const sealed = (pageKey: string, asks: MyAsk[]) =>
  Promise.all(asks.map(async (a) => ({ id: a.id, key: await sealText(pageKey, a.key) })));

/** The pages this device can open, with whose each one is. */
async function myPages(): Promise<(HerLink & { name: string; key: string })[]> {
  const { data } = await askPagesApi.list();
  const open = await Promise.all(data.pages.map(async (p) => {
    const key = askKeyFor(p.id);
    try { return key ? { id: p.id, key, name: await openText(key, p.name), url: linkOf(p.token, key), asks: p.asks } : null; } catch { return null; }
  }));
  return open.filter((p): p is NonNullable<typeof p> => p !== null);
}

export const pageFor = async (name: string): Promise<HerLink | null> => (await myPages()).find((p) => samePerson(p.name, name)) ?? null;

/** Makes the page, with everything asked so far on it. `replaces`: its link reached the wrong person, and stops working. */
export async function makePage(name: string, asks: MyAsk[], replaces?: string): Promise<HerLink> {
  const key = newAskKey();
  const { data } = await askPagesApi.make({ name: await sealText(key, name), asks: await sealed(key, asks.slice(0, 200)), replaces });
  rememberAskKey(data.page.id, key);
  if (replaces) forgetAskKey(replaces);
  return { id: data.page.id, url: linkOf(data.page.token, key), asks: asks.map((a) => a.id) };
}

/** What every device showing this answer may invite. Only this device knows why. */
export const closedFor = (a: Pick<MyAsk, 'toName' | 'token'>): 0 | 1 | 2 =>
  personOf(a.toName).rest === 'died' ? 2 : marked('hard', a.token) ? 1 : 0;

/**
 * Keeps the server in step with this device: a new question goes on that
 * person's page, and a person marked as having died closes their answers
 * everywhere. It only ever closes: another device may know something this one
 * does not. Opening again is done where the member says so (pages/Voices.tsx).
 */
export async function syncPages(asks: MyAsk[]): Promise<void> {
  if (!asks.length) return;
  for (const level of [1, 2] as const) {
    const ids = asks.filter((a) => closedFor(a) === level && a.closed < level).map((a) => a.id);
    if (ids.length) await askApi.close(ids, level);
  }
  for (const p of await myPages()) {
    const missing = asks.filter((a) => samePerson(a.toName, p.name) && !p.asks.includes(a.id)).slice(0, 200);
    if (missing.length) await askPagesApi.add(p.id, await sealed(p.key, missing));
  }
}
