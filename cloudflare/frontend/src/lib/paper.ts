import { isAskKey, isMyAsk } from './askCrypto';

/**
 * Whether a page opens on paper: a question link (/q/:token) opened by anyone
 * but the person who asked. Read before the question has been fetched, so the
 * first paint is already paper and the water is never started on that phone.
 * The page itself settles it once it knows (pages/AskAnswer.tsx), by setting
 * `data-paper` on <html> and sending `hl:paper`.
 */
export function opensOnPaper(): boolean {
  try {
    if (window.location.pathname.startsWith('/p/')) return true; // the page a relative keeps
    const token = /^\/q\/([^/]+)/.exec(window.location.pathname)?.[1];
    if (!token || localStorage.getItem('token')) return false;
    const fromLink = window.location.hash.slice(1);
    return !isMyAsk(isAskKey(fromLink) ? fromLink : sessionStorage.getItem(`ask-key:${token}`) ?? '');
  } catch { return true; }
}
