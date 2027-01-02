// Zero-cost, first-party attribution.
//
// captureRef(): on boot, lift ?ref= off the landing URL into localStorage (so
// it survives the browse → signup journey) and fire one page-view beacon per
// session to the worker's site_visits counter (day × ref × path only — no
// cookies, no IP, no fingerprinting).
//
// signupSource(): what Signup sends with /auth/register.

const KEY = 'heirloom-ref';

export function captureRef(): void {
  try {
    const params = new URLSearchParams(window.location.search);
    // A shared question link (/ask?q=) that names no source is still a source.
    const ref = params.get('ref') ?? (window.location.pathname === '/ask' && params.has('q') ? 'question' : null);
    if (ref && /^[a-z0-9_-]{1,32}$/i.test(ref)) localStorage.setItem(KEY, ref);
    if (!sessionStorage.getItem('hl-visit-sent')) {
      sessionStorage.setItem('hl-visit-sent', '1');
      // Mirrors services/api.ts — VITE_API_URL already carries the /api suffix.
      const base = import.meta.env.VITE_API_URL || 'https://api.heirloom.blue/api';
      navigator.sendBeacon?.(
        `${base}/metrics/visit`,
        new Blob(
          [JSON.stringify({ ref: ref ?? localStorage.getItem(KEY) ?? '', path: window.location.pathname.replace(/^\/([qp])\/.*/, '/$1') })],
          { type: 'application/json' },
        ),
      );
    }
  } catch { /* attribution must never break the app */ }
}

export function signupSource(): string | undefined {
  try { return localStorage.getItem(KEY) ?? undefined; } catch { return undefined; }
}

/** The link whose answer led someone here. It goes with their first question, so that families bringing in families can be counted. */
const ORIGIN = 'heirloom-from-ask';
export const setOrigin = (token: string): void => { try { localStorage.setItem(ORIGIN, token); } catch { /* not counted */ } };
export const origin = (): string | undefined => { try { return localStorage.getItem(ORIGIN) ?? undefined; } catch { return undefined; } };
export const dropOrigin = (): void => { try { localStorage.removeItem(ORIGIN); } catch { /* nothing kept */ } };

const apiBase = () => import.meta.env.VITE_API_URL || 'https://api.heirloom.blue/api';
const beacon = (path: string, body: unknown) => {
  try { navigator.sendBeacon?.(`${apiBase()}${path}`, new Blob([JSON.stringify(body)], { type: 'application/json' })); } catch { /* counting must never break the app */ }
};
const stepped = new Set<string>();

/**
 * A step of the loop happened: the link was sent on, opened, a recording was
 * begun, the answer was heard. The server keeps the first time only, and no
 * content, so the funnel can be counted.
 */
export function askStep(token: string, step: 'shared' | 'opened' | 'started' | 'heard'): void {
  if (!token || stepped.has(`${token}:${step}`)) return;
  stepped.add(`${token}:${step}`);
  beacon(`/asks/public/${encodeURIComponent(token)}/step`, { step });
}

/** A page-level count with no ask behind it, such as the book being printed. */
export const countVisit = (path: string): void => beacon('/metrics/visit', { ref: '', path });
