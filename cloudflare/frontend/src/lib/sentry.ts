import * as Sentry from '@sentry/react';

/**
 * Initialize Sentry error tracking.
 * No-op when VITE_SENTRY_DSN is not set (dev, or pre-Sentry-project setup).
 * To activate: add VITE_SENTRY_DSN=https://...@sentry.io/... to the
 * Cloudflare Pages environment variables.
 */
export function initSentry(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;

  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    // Sample 10% of transactions for performance monitoring.
    tracesSampleRate: 0.1,
    // No session replays — privacy-first.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    // Don't report errors from browser extensions or local dev.
    denyUrls: [/extensions\//i, /^chrome:\/\//i],
    // A URL #fragment can be a decryption key (the Ask loop link, /q/:token#key).
    // It must never leave the browser, so it is cut from everything reported.
    beforeSend(event) {
      if (event.request?.url) event.request.url = dropFragment(event.request.url);
      return event;
    },
    beforeSendTransaction(event) {
      if (event.request?.url) event.request.url = dropFragment(event.request.url);
      return event;
    },
    beforeBreadcrumb(crumb) {
      for (const k of ['url', 'from', 'to'] as const) {
        if (typeof crumb.data?.[k] === 'string') crumb.data[k] = dropFragment(crumb.data[k]);
      }
      return crumb;
    },
  });
}

const dropFragment = (url: string): string => url.split('#')[0];

export { Sentry };
