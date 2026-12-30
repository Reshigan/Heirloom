/**
 * A recording that has not been sent yet, kept on this phone so that a call, a
 * locked screen or a closed page cannot lose it. Held already encrypted with
 * the question's own key, and deleted once it is sent.
 */
import { openBytes, sealBytes } from './askCrypto';

export interface Draft { blob: Blob; levels: number[] | null; seconds: number }
interface Stored { sealed: Uint8Array; type: string; levels: number[] | null; seconds: number }

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('heirloom-voice', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('drafts');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('drafts', mode);
      const req = run(tx.objectStore('drafts'));
      tx.oncomplete = () => { resolve(req.result); open.result.close(); };
      tx.onerror = tx.onabort = () => { reject(tx.error); open.result.close(); };
    };
  });
}

// One at a time: a slow early part must never land on top of the finished take.
let line: Promise<unknown> = Promise.resolve();
const inLine = <T,>(run: () => Promise<T>): Promise<T> => {
  const next = line.then(run, run);
  line = next.catch(() => undefined);
  return next;
};

/** True when it is really kept. The page must not claim so otherwise. */
export const keepDraft = (id: string, key: string, d: Draft): Promise<boolean> => inLine(async () => {
  try {
    const row: Stored = { sealed: await sealBytes(key, await d.blob.arrayBuffer()), type: d.blob.type, levels: d.levels, seconds: d.seconds };
    await store('readwrite', (s) => s.put(row, id));
    return true;
  } catch { return false; }
});
export async function findDraft(id: string, key: string): Promise<Draft | null> {
  try {
    const row = await store<Stored | undefined>('readonly', (s) => s.get(id));
    if (!row) return null;
    return { blob: new Blob([await openBytes(key, row.sealed)], { type: row.type }), levels: row.levels, seconds: row.seconds };
  } catch { return null; }
}
export const dropDraft = (id: string): Promise<unknown> => inLine(() => store('readwrite', (s) => s.delete(id))).catch(() => undefined);
