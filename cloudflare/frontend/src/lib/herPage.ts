import { hashOf } from './askCrypto';

/**
 * What the two sides of her page share (pages/HerPage.tsx, lib/askPages.ts).
 * The proof is made from the page's key, so a log that holds only the address
 * of the page holds nothing that can choose or remove an answer.
 */
export const pageProof = (key: string): Promise<string> => hashOf(`heirloom-page:${key}`);
/** What was on her screen when she said yes. The server works out the same from what it holds. */
export const seenAs = (a: { answeredAt: string | null; answerText: string | null; transcript: string | null }): Promise<string> =>
  hashOf(`${a.answeredAt}|${a.answerText ?? a.transcript ?? ''}`);

const store = (token: string) => `ask-reply-seen:${token}`;
export const sawReplies = (token: string, last: string | undefined): void => {
  try { if (last) localStorage.setItem(store(token), last); } catch { /* private mode: it is announced again */ }
};
export const hasNewReply = (a: { token: string; lastReply: string | null }): boolean => {
  if (!a.lastReply) return false;
  try { return localStorage.getItem(store(a.token)) !== a.lastReply; } catch { return true; }
};
