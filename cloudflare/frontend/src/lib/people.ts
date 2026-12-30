/**
 * What this device remembers about the people its member asks: who they are to
 * the member, and whether to leave them in peace. Names are private, so none
 * of this leaves the device except locked (askBackup.ts).
 */
import { owner } from './askCrypto';
import type { RelationId } from './questions';

const store = () => `heirloom-ask-people:${owner()}`;
export interface Person { relation?: RelationId; /** When this was last changed, so the newer of two devices wins. */ at?: number; /** Died, or simply to be left alone: no waiting, no suggestions, not in "play them all". */ rest?: 'died' | 'quiet' }

const keyOf = (name: string) => name.trim().toLocaleLowerCase();
const read = (): Record<string, Person> => {
  try { return JSON.parse(localStorage.getItem(store()) || '{}'); } catch { return {}; }
};

export const personOf = (name: string): Person => read()[keyOf(name)] ?? {};
export function setPerson(name: string, patch: Person): void {
  const all = read();
  all[keyOf(name)] = { ...all[keyOf(name)], ...patch, at: Date.now() };
  try { localStorage.setItem(store(), JSON.stringify(all)); } catch { /* storage refused: asked again next time */ }
}
export const allPeople = read;
export function mergePeople(other: Record<string, Person>): void {
  const all = read();
  for (const [k, p] of Object.entries(other)) if (!all[k] || (p.at ?? 0) > (all[k].at ?? 0)) all[k] = p;
  try { localStorage.setItem(store(), JSON.stringify(all)); } catch { /* storage refused */ }
}
export const samePerson = (a: string, b: string) => keyOf(a) === keyOf(b);

/** One-word marks kept per ask on this device: heard, hard, resting, asked-next. */
export const marked = (mark: string, token: string): boolean => {
  try { return localStorage.getItem(`ask-${mark}:${token}`) === '1'; } catch { return false; }
};
export const setMark = (mark: string, token: string, on = true): void => {
  try {
    if (on) localStorage.setItem(`ask-${mark}:${token}`, '1'); else localStorage.removeItem(`ask-${mark}:${token}`);
  } catch { /* private mode */ }
};
