/**
 * End-to-end encryption for the Ask loop (docs/ASK_LOOP_SPEC.md).
 *
 * One AES-256-GCM key per ask, made in the asker's browser. It travels only in
 * the link's #fragment, which a browser never sends to a server, and is kept
 * on the asker's device so their own list can be opened. The server stores
 * what these functions produce and can open none of it.
 *
 * Sealed form: a random 12-byte iv followed by the GCM ciphertext. Text fields
 * carry it base64-encoded behind `e2e:v1:`; recordings carry the raw bytes.
 */

const PREFIX = 'e2e:v1:';
const KEYS_STORE = 'heirloom-ask-keys';

const toB64 = (bytes: Uint8Array): string => {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
};
const fromB64 = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** A new key, as the 43-character base64url string that goes in the link. */
export function newAskKey(): string {
  return toB64(crypto.getRandomValues(new Uint8Array(32)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** True when a string is shaped like a key from newAskKey(). */
export const isAskKey = (k: string | null | undefined): k is string =>
  typeof k === 'string' && /^[A-Za-z0-9_-]{43}$/.test(k);

const importKey = (key: string): Promise<CryptoKey> =>
  crypto.subtle.importKey(
    'raw',
    fromB64(key.replace(/-/g, '+').replace(/_/g, '/')) as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );

export async function sealBytes(key: string, plain: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(key), plain as BufferSource),
  );
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

/** Throws if the key is wrong or the bytes were altered. */
export async function openBytes(key: string, sealed: ArrayBuffer | Uint8Array): Promise<ArrayBuffer> {
  const bytes = sealed instanceof Uint8Array ? sealed : new Uint8Array(sealed);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(0, 12) as BufferSource },
    await importKey(key),
    bytes.subarray(12) as BufferSource,
  );
}

export async function sealText(key: string, text: string): Promise<string> {
  return PREFIX + toB64(await sealBytes(key, new TextEncoder().encode(text)));
}

/** Throws if the key is wrong, the text was altered, or it was never sealed. */
export async function openText(key: string, sealed: string): Promise<string> {
  if (!sealed.startsWith(PREFIX)) throw new Error('not sealed');
  return new TextDecoder().decode(await openBytes(key, fromB64(sealed.slice(PREFIX.length))));
}

/** SHA-256 in hex. What the server keeps of a take-back secret. */
export async function hashOf(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The link a relative opens. The key rides after the #. */
export const askLink = (token: string, key: string): string =>
  `${window.location.origin}/q/${token}#${key}`;

// ── the asker's keys, on this device only ───────────────────────────────────
// They reach another device by the recovery code (askBackup.ts), or one at a
// time when a signed-in asker opens their own link (pages/AskAnswer.tsx).

/** Who is signed in here. Read from storage: this file knows nothing of the app around it. */
export const owner = (): string => {
  try { return JSON.parse(localStorage.getItem('heirloom-auth') || '{}').state?.user?.id ?? ''; } catch { return ''; }
};
// One store per member: two people sharing a computer must not hold each other's keys.
const storeOf = (id: string) => `${KEYS_STORE}:${id}`;
const readStore = (name: string): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(name) || '{}'); } catch { return {}; }
};
const readKeys = () => readStore(storeOf(owner()));

export const allKeys = readKeys;

export function rememberAskKey(askId: string, key: string): void {
  localStorage.setItem(storeOf(owner()), JSON.stringify({ ...readKeys(), [askId]: key }));
}

/** Keys from before there was a store each are found by the ask's id, which the server gives only to its owner. */
export function askKeyFor(askId: string): string | null {
  const k = readKeys()[askId] ?? readStore(KEYS_STORE)[askId];
  return isAskKey(k) ? k : null;
}

/** True when this device asked the question that this key opens. Signed out, any member of this device counts. */
export function isMyAsk(key: string): boolean {
  const names = owner() ? [storeOf(owner())] : Object.keys(localStorage).filter((k) => k.startsWith(KEYS_STORE));
  return names.some((n) => Object.values(readStore(n)).includes(key));
}

export function forgetAskKey(askId: string): void {
  for (const name of [storeOf(owner()), KEYS_STORE]) {
    const keys = readStore(name);
    if (askId in keys) { delete keys[askId]; localStorage.setItem(name, JSON.stringify(keys)); }
  }
}
