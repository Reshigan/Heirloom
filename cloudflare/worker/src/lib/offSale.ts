import type { Context } from 'hono';

/**
 * The refusal every old buy route now gives (January 2027).
 *
 * Heirloom sells one thing, a printed book of a relative's answers, and the
 * first books are sold by hand. Plans, the colour book, gift vouchers and the
 * influencer scheme are off sale. Nothing here touches what people already
 * have: existing subscribers keep access, can see and cancel their plan, and
 * the Stripe webhook still serves them. Vouchers already bought still redeem.
 */
export const OFF_SALE = 'This is no longer sold. Asking and answering are free, and the one thing Heirloom sells is the printed book.';
export const offSale = (c: Context) => c.json({ error: OFF_SALE, closed: true }, 410);
