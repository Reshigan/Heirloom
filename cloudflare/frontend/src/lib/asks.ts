import { useQuery } from '@tanstack/react-query';
import { askApi, type AskOutcome } from '../services/api';
import { allKeys, rememberAskKey, askKeyFor, askLink, openBytes, openText } from './askCrypto';
import { pullBackup, pushBackup } from './askBackup';
import { decodeShape } from './voiceShape';
import { marked, personOf, samePerson } from './people';
import { syncPages } from './askPages';
import type { VoiceItem } from '../voice/VoicePlayer';

/** The member's questions, opened on this device. */
export interface MyAsk {
  id: string; token: string; key: string; url: string;
  question: string; toName: string;
  answeredAt: string | null; createdAt: string; replies: number;
  hasAudio: boolean; levels: number[] | null;
  outcome: AskOutcome; justUs: boolean;
  closed: number; child: string | null; printOk: boolean | null;
}
/** Asked from another device: this one does not hold the key. */
export interface LockedAsk { id: string; answeredAt: string | null; createdAt: string }

/** Everyone asked, the person with news first. */
export interface PersonAsks { name: string; id: string; asks: MyAsk[]; answered: MyAsk[]; rest?: 'died' | 'quiet'; latest: MyAsk }

async function load(): Promise<{ asks: MyAsk[]; locked: LockedAsk[]; tokens: string[] }> {
  const { data } = await askApi.list();
  const asks: MyAsk[] = [];
  const locked: LockedAsk[] = [];
  await Promise.all(data.asks.map(async (a, i) => {
    const key = askKeyFor(a.id);
    try {
      if (!key) throw new Error('no key here');
      if (!allKeys()[a.id]) rememberAskKey(a.id, key); // from the store members used to share
      asks[i] = {
        id: a.id, token: a.token, key, url: askLink(a.token, key),
        question: await openText(key, a.question), toName: await openText(key, a.toName),
        answeredAt: a.answeredAt, createdAt: a.createdAt, replies: a.replies, hasAudio: a.hasAudio,
        levels: a.shape ? decodeShape(await openText(key, a.shape).catch(() => null)) : null,
        outcome: a.outcome, justUs: a.justUs,
        closed: a.closed ?? 0, child: a.forName ? await openText(key, a.forName) : null, printOk: a.printOk ?? null,
      };
    } catch { locked.push({ id: a.id, answeredAt: a.answeredAt, createdAt: a.createdAt }); }
  }));
  return { asks: asks.filter(Boolean), locked, tokens: data.asks.map((a) => a.token) };
}

export const useAsks = (enabled = true) => useQuery({
  enabled,
  queryKey: ['asks'],
  queryFn: async () => {
    // The locked copy first, so another device's questions open here.
    await pullBackup().catch(() => { /* offline: this device still has its own */ });
    const { tokens, ...mine } = await load();
    void syncPages(mine.asks).catch(() => { /* done the next time this opens */ }).then(() => pushBackup(tokens)).catch(() => { /* saved the next time this opens */ });
    return mine;
  },
});

export const unheard = (a: MyAsk) => Boolean(a.answeredAt) && !marked('heard', a.token);

export function byPerson(asks: MyAsk[]): PersonAsks[] {
  const people: PersonAsks[] = [];
  for (const a of asks) { // newest first, as the server sends them
    const p = people.find((x) => samePerson(x.name, a.toName));
    if (p) p.asks.push(a);
    else people.push({ name: a.toName, id: a.id, asks: [a], answered: [], rest: personOf(a.toName).rest, latest: a });
  }
  for (const p of people) {
    // Another device may have said so. What the server holds wins over a rest from asking set here.
    if (p.asks.some((a) => a.closed === 2)) p.rest = 'died';
    p.answered = p.asks.filter((a) => a.answeredAt);
    p.latest = p.answered.find((a) => a.levels) ?? p.answered[0] ?? p.asks[0];
  }
  return people.sort((x, y) => Number(y.asks.some(unheard)) - Number(x.asks.some(unheard)));
}

export const voiceOf = (a: MyAsk): VoiceItem => ({
  id: a.id, levels: a.levels, water: a.token,
  // The media type matters little to a decoder that reads the bytes; MP4 is what we record first.
  load: async () => new Blob([await openBytes(a.key, (await askApi.publicAudio(a.token)).data)], { type: 'audio/mp4' }),
});

// The worker's timestamps are UTC without a zone mark.
const date = (stamp: string) => new Date(stamp.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(stamp) ? '' : 'Z'));
export const day = (stamp: string) => {
  const d = date(stamp);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};
export const daysSince = (stamp: string) => Math.floor((Date.now() - date(stamp).getTime()) / 86_400_000);
