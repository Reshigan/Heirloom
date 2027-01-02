/**
 * Living Book routes — order intake + Lulu webhook + status read.
 *
 * Order flow:
 *   POST /api/threads/:id/book        (auth) → creates COMPILING order, kicks off PDF render
 *   GET  /api/book-orders/:id         (auth) → status for the order
 *   POST /api/book-orders/webhook     (no auth, Lulu signature) → status update
 *
 * PDF rendering happens async via waitUntil() — the response returns
 * immediately while pdf-lib builds the interior + cover in the background,
 * uploads to R2, and submits the Lulu print job.
 */

import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { sendBookShippedEmail } from '../services/book';
import { timingSafeEqual } from '../utils/timingSafe';
import { offSale } from '../lib/offSale';

export const bookOrderRoutes = new Hono<AppEnv>();
export const bookOrderProtectedRoutes = new Hono<AppEnv>();


// POST /api/threads/:id/book
bookOrderProtectedRoutes.post('/threads/:id/book', offSale);

// POST /api/book-orders/checkout — create a Stripe Checkout Session for a
// paid Living Book print order.
//
// The book_orders row IS created here (status PENDING) so the purchaser's
// full wizard config — ship-to, cover, title/subtitle/dedication, and the
// hand-picked entries — survives the round trip to Stripe without being
// squeezed through the 500-char metadata value limit. Only the order id
// rides in the session metadata; checkout.session.completed (see billing
// webhook) verifies it, flips it to COMPILING, and kicks off rendering —
// so we still only ever render+print once payment is confirmed.
bookOrderProtectedRoutes.post('/book-orders/checkout', offSale);

// GET /api/book-orders/:id — status for a specific order
bookOrderProtectedRoutes.get('/book-orders/:id', async (c) => {
  const userId = c.get('userId');
  if (!userId) return c.json({ error: 'Authentication required' }, 401);

  const id = c.req.param('id');
  const order = await c.env.DB.prepare(
    `SELECT id, status, lulu_status, tracking_url, total_cents, currency,
            created_at, updated_at
     FROM book_orders WHERE id = ? AND purchaser_user_id = ?`,
  ).bind(id, userId).first();
  if (!order) return c.json({ error: 'Order not found' }, 404);
  return c.json({ book_order: order });
});

// POST /api/book-orders/webhook — Lulu lifecycle webhook
bookOrderRoutes.post('/webhook', async (c) => {
  // Lulu webhook signature: HMAC-SHA256 of payload using LULU_WEBHOOK_SECRET.
  const secret = (c.env as AppEnv['Bindings'] & { LULU_WEBHOOK_SECRET?: string }).LULU_WEBHOOK_SECRET;
  const signature = c.req.header('x-lulu-hmac-sha256');
  const raw = await c.req.text();

  if (secret && signature) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(raw));
    const expected = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));
    if (!timingSafeEqual(expected, signature)) {
      return c.json({ error: 'invalid signature' }, 401);
    }
  }

  let payload: { topic?: string; data?: { id?: number; status?: { name?: string }; tracking_urls?: string[]; external_id?: string } };
  try {
    payload = JSON.parse(raw);
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }

  const externalId = payload.data?.external_id;
  const luluStatus = payload.data?.status?.name;
  const trackingUrl = payload.data?.tracking_urls?.[0];
  if (!externalId || !luluStatus) return c.json({ ok: true, ignored: true });

  const localStatus =
    luluStatus === 'SHIPPED' ? 'SHIPPED' :
    luluStatus === 'REJECTED' || luluStatus === 'CANCELED' ? 'FAILED' :
    'PRINTING';

  if (localStatus === 'SHIPPED') {
    // Atomically claim the ship transition. Lulu delivers webhooks
    // at-least-once and the cron backstop can fire on the same order, so only
    // the update that actually flips the row out of a non-SHIPPED state emails
    // the purchaser — re-deliveries see status already SHIPPED and no-op.
    const claim = await c.env.DB.prepare(
      `UPDATE book_orders
       SET lulu_status = ?, status = 'SHIPPED', tracking_url = COALESCE(?, tracking_url),
           updated_at = datetime('now')
       WHERE id = ? AND status != 'SHIPPED'`,
    ).bind(luluStatus, trackingUrl ?? null, externalId).run();
    if ((claim.meta?.changes ?? 0) > 0) {
      c.executionCtx.waitUntil(sendBookShippedEmail(c.env, externalId, trackingUrl));
    }
  } else {
    await c.env.DB.prepare(
      `UPDATE book_orders
       SET lulu_status = ?, status = ?, tracking_url = COALESCE(?, tracking_url),
           updated_at = datetime('now')
       WHERE id = ?`,
    ).bind(luluStatus, localStatus, trackingUrl ?? null, externalId).run();
  }

  return c.json({ ok: true });
});
