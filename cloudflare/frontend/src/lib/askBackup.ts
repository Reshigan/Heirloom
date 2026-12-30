/**
 * One code that brings every voice back after a lost phone.
 *
 * The keys to a member's questions live on their devices. This locks a copy of
 * them, with the marks kept beside them (who has died, what has been heard),
 * under a code made here. The server stores the locked copy and never sees the
 * code, so a lost code cannot be recovered by anyone. The page says so.
 */
import { askApi } from '../services/api';
import { allKeys, hashOf, openText, owner, rememberAskKey, sealText } from './askCrypto';
import { allPeople, mergePeople, type Person } from './people';

// Per member: two people sharing one computer must never share a code.
const slot = () => `heirloom-ask-code:${owner()}`;
// No I, L, O or U: read aloud or copied by hand, they are mistaken for others.
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MARKS = /^ask-(heard|hard|resting):[A-Za-z0-9_-]+$/;

interface Backup { keys: Record<string, string>; people: Record<string, Person>; marks: string[] }

export const savedCode = (): string | null => { try { return localStorage.getItem(slot()); } catch { return null; } };
/** Six groups of four: 120 random bits. */
export const newCode = (): string =>
  [...crypto.getRandomValues(new Uint8Array(24))].map((b, i) => (i && i % 4 === 0 ? '-' : '') + LETTERS[b & 31]).join('');
/** What someone typed, as it was made: case, spaces and look-alike letters forgiven. */
export const tidyCode = (typed: string): string =>
  (typed.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '').match(/.{1,4}/g) ?? []).join('-');

// The code is 120 random bits, so one hash is enough: there is nothing to guess.
async function keyOf(code: string): Promise<string> {
  const hex = await hashOf(`heirloom-backup:${code}`);
  const bin = String.fromCharCode(...hex.match(/../g)!.map((h) => parseInt(h, 16)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Marks are named by link, and a computer may hold several members' links: only
// those of this member's own questions are theirs to carry.
let own: Set<string> = new Set();
const marksHere = () => Object.keys(localStorage).filter((k) => MARKS.test(k) && own.has(k.slice(k.indexOf(':') + 1)));

const status = (e: unknown) => (e as { response?: { status?: number } }).response?.status;
class WrongCode extends Error {}

/** Adds what this device was missing. */
async function merge(key: string, blob: string): Promise<void> {
  let b: Backup;
  try { b = JSON.parse(await openText(key, blob)) as Backup; } catch { throw new WrongCode(); }
  const here = allKeys();
  for (const [id, k] of Object.entries(b.keys)) if (!here[id]) rememberAskKey(id, k);
  mergePeople(b.people);
  for (const m of b.marks) if (MARKS.test(m)) localStorage.setItem(m, '1');
}
async function push(key: string, version: number): Promise<void> {
  const b: Backup = { keys: allKeys(), people: allPeople(), marks: marksHere() };
  await askApi.putBackup(await sealText(key, JSON.stringify(b)), version);
}

/** Reads, merges and saves; once more if another device saved in between. */
async function level(key: string, retry = true): Promise<void> {
  const { data } = await askApi.getBackup();
  if (data.blob) await merge(key, data.blob);
  try { await push(key, data.version); } catch (e) {
    if (status(e) !== 409 || !retry) throw e;
    await level(key, false);
  }
}

/** Brings in what other devices added. Quiet, and nothing at all until there is a code. */
export async function pullBackup(): Promise<void> {
  const code = savedCode();
  // The copy there is still the old one, which a new code is about to replace.
  if (!code || replacing()) return;
  const { data } = await askApi.getBackup();
  if (!data.blob) return;
  try { await merge(await keyOf(code), data.blob); } catch (e) {
    // Another device made a new code, so this one is dead paper. Forget it: the
    // page then asks for the new one, and nobody trusts a code that fails.
    if (e instanceof WrongCode) localStorage.removeItem(slot());
  }
}
/** Saves this device's keys and marks. `tokens` are the links of the member's own questions. */
export async function pushBackup(tokens: string[]): Promise<void> {
  own = new Set(tokens);
  const code = savedCode();
  if (!code) return;
  if (replacing()) {
    const key = await keyOf(code);
    const { data } = await askApi.getBackup();
    // The first save may have arrived after all, and been added to since.
    if (data.blob) await merge(key, data.blob).catch((e) => { if (!(e instanceof WrongCode)) throw e; });
    await push(key, data.version);
    localStorage.removeItem(`${slot()}:new`);
  } else await level(await keyOf(code));
}

/** A new code was made for a lost one, and the old copy has not been written over yet. */
const replacing = () => localStorage.getItem(`${slot()}:new`) !== null;

export const hasBackup = async (): Promise<boolean> => Boolean((await askApi.getBackup()).data.blob);

/**
 * Makes a code. It is kept here before the copy is saved, so an answer lost on
 * the way back can never leave a copy that nobody holds the code to.
 * `replace`: the old code is lost, and stops working.
 */
export async function startBackup(replace = false): Promise<void> {
  const code = newCode();
  const version = replace ? (await askApi.getBackup()).data.version : 0;
  localStorage.setItem(slot(), code);
  if (replace) localStorage.setItem(`${slot()}:new`, '1');
  try { await push(await keyOf(code), version); } catch (e) {
    if (status(e) === 409) { localStorage.removeItem(slot()); localStorage.removeItem(`${slot()}:new`); } // another device was first
    throw e;
  }
  localStorage.removeItem(`${slot()}:new`);
}
export async function openBackup(typed: string): Promise<boolean> {
  const code = tidyCode(typed);
  // Nothing is stored, so nothing fits. Going on would make a copy under whatever was typed.
  if (!(await hasBackup())) return false;
  const key = await keyOf(code);
  try { await level(key); } catch (e) { if (e instanceof WrongCode) return false; throw e; }
  localStorage.setItem(slot(), code);
  localStorage.removeItem(`${slot()}:new`);
  return true;
}
