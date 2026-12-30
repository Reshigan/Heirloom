/**
 * A question begun before there was an account, or suggested after an answer.
 * It waits in this tab only, until it is sent. A spoken question waits with
 * it, so what someone recorded on the home page is still there after signing up.
 */
import type { Take } from './useRecorder';

const KEY = 'hl-first-ask';
export interface FirstAsk { toName: string; question: string; take: Take | null }

export async function leaveFirstAsk(a: FirstAsk): Promise<void> {
  const base = { toName: a.toName, question: a.question };
  try {
    let voice;
    if (a.take) {
      const bytes = new Uint8Array(await a.take.blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      voice = { data: btoa(bin), type: a.take.blob.type, levels: a.take.levels, seconds: a.take.seconds };
    }
    sessionStorage.setItem(KEY, JSON.stringify({ ...base, voice }));
  } catch {
    // Too large, or storage refused. The words matter more than the voice.
    try { sessionStorage.setItem(KEY, JSON.stringify(base)); } catch { /* they can type it again */ }
  }
}

export const dropFirstAsk = () => { try { sessionStorage.removeItem(KEY); } catch { /* nothing kept */ } };

/** Reading does not use it up: React may draw a page twice before it settles. */
export function readFirstAsk(): FirstAsk | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const a = JSON.parse(raw);
    const v = a.voice;
    return {
      toName: String(a.toName ?? '').slice(0, 60),
      question: String(a.question ?? '').slice(0, 300),
      take: v ? { blob: new Blob([Uint8Array.from(atob(v.data), (c) => c.charCodeAt(0))], { type: v.type }), levels: v.levels, seconds: v.seconds, cut: false } : null,
    };
  } catch { return null; }
}
