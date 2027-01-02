/**
 * Her page: one lasting link for each person a member asks (migration 0085).
 *
 * The family's replies, the next question and her say over the printed book
 * wait behind one link, so nothing has to be found again in a chat. The page
 * has a key of its own, which opens the key of each question on it. Both are
 * made on the asker's device and neither ever reaches this server.
 *
 * Whoever holds the link speaks for her: it prints, keeps back and removes.
 * The asker holds it too, since they make it, and could always remove an answer.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../lib/auth';
import { MAX_NAME, newToken, publicWriteLimit, sealedField, sha256, takeBackAnswer } from './asks';

export const askPagesRoutes = new Hono<AppEnv>();

const MAX_ITEMS = 200; // one request; a member may send more in turn
const KEY_CHARS = 43;

interface Item { id: string; key: string }

/** The questions named in a request, when every one is this member's and every key is sealed. */
async function ownItems(c: Context<AppEnv>, raw: unknown): Promise<Item[] | null> {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_ITEMS) return null;
  const items: Item[] = [];
  for (const r of raw as { id?: unknown; key?: unknown }[]) {
    const key = sealedField(r?.key, KEY_CHARS);
    if (typeof r?.id !== 'string' || !key) return null;
    items.push({ id: r.id, key });
  }
  const own = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM asks WHERE user_id = ?1 AND revoked_at IS NULL AND id IN (SELECT value FROM json_each(?2))`,
  ).bind(c.get('userId'), JSON.stringify(items.map((i) => i.id))).first<{ n: number }>();
  return own?.n === new Set(items.map((i) => i.id)).size ? items : null;
}

/** A question sits on one page only, and nothing moves it: a page she keeps must never empty by itself. */
const put = (c: Context<AppEnv>, pageId: string, items: Item[], orIgnore = '') => items.map((i) =>
  c.env.DB.prepare(`INSERT ${orIgnore} INTO ask_page_items (ask_id, page_id, sealed_key) VALUES (?, ?, ?)`).bind(i.id, pageId, i.key));

const ownPage = (c: Context<AppEnv>) => c.env.DB.prepare(`SELECT id FROM ask_pages WHERE id = ? AND user_id = ?`)
  .bind(c.req.param('id'), c.get('userId')).first<{ id: string }>();

// GET /api/ask-pages — the member's pages and what is on each
askPagesRoutes.get('/', requireAuth, async (c) => {
  const pages = (await c.env.DB.prepare(`SELECT id, token, name, created_at FROM ask_pages WHERE user_id = ? ORDER BY created_at, rowid`)
    .bind(c.get('userId')).all<{ id: string; token: string; name: string; created_at: string }>()).results;
  const items = (await c.env.DB.prepare(
    `SELECT i.page_id, i.ask_id FROM ask_page_items i JOIN ask_pages p ON p.id = i.page_id WHERE p.user_id = ?`,
  ).bind(c.get('userId')).all<{ page_id: string; ask_id: string }>()).results;
  return c.json({ pages: pages.map(({ created_at, ...p }) => ({ ...p, createdAt: created_at, asks: items.filter((i) => i.page_id === p.id).map((i) => i.ask_id) })) });
});

// POST /api/ask-pages { name, proofHash, asks: [{ id, key }], replaces? } — make a page.
// 409 when a question is on another page already, which this device may not know.
// `replaces` is the page whose link got out. It is a new row, not a new key on
// the old one, so the member's other devices never hold a key that is stale.
askPagesRoutes.post('/', requireAuth, async (c) => {
  const body = await c.req.json().catch(() => ({})) as { name?: unknown; proofHash?: unknown; asks?: unknown; replaces?: unknown };
  const name = sealedField(body.name, MAX_NAME);
  const items = await ownItems(c, body.asks);
  const proofHash = typeof body.proofHash === 'string' && /^[0-9a-f]{64}$/.test(body.proofHash) ? body.proofHash : null;
  if (!name || !items || !proofHash) return c.json({ error: 'An encrypted name and your own questions are required' }, 400);
  const old = typeof body.replaces === 'string' ? body.replaces : null;
  const id = crypto.randomUUID();
  const token = newToken();
  const batch = [
    ...(old ? [
      c.env.DB.prepare(`DELETE FROM ask_page_items WHERE page_id IN (SELECT id FROM ask_pages WHERE id = ? AND user_id = ?)`).bind(old, c.get('userId')),
      c.env.DB.prepare(`DELETE FROM ask_pages WHERE id = ? AND user_id = ?`).bind(old, c.get('userId')),
    ] : []),
    c.env.DB.prepare(`INSERT INTO ask_pages (id, token, user_id, name, proof_hash) VALUES (?, ?, ?, ?, ?)`).bind(id, token, c.get('userId'), name, proofHash),
    ...put(c, id, items),
  ];
  // All or nothing: when one question is on another page, the old page stays as it was.
  try { await c.env.DB.batch(batch); } catch (err) {
    if (!String(err).includes('UNIQUE')) throw err;
    return c.json({ error: 'There is already a page with one of these questions on it.' }, 409);
  }
  return c.json({ page: { id, token } }, 201);
});

// POST /api/ask-pages/:id/asks { asks } — put more questions on it
askPagesRoutes.post('/:id/asks', requireAuth, async (c) => {
  const page = await ownPage(c);
  if (!page) return c.json({ error: 'Not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as { asks?: unknown };
  const items = await ownItems(c, body.asks);
  if (!items) return c.json({ error: 'Your own questions are required' }, 400);
  await c.env.DB.batch(put(c, page.id, items, 'OR IGNORE'));
  return c.json({ success: true });
});

// ── her side: no account, the link is the access ────────────────────────────

askPagesRoutes.use('/open/*', publicWriteLimit);

// GET /api/ask-pages/open/:token — everything on her page, still sealed
askPagesRoutes.get('/open/:token', async (c) => {
  const page = await c.env.DB.prepare(
    `SELECT p.id, p.name, u.first_name FROM ask_pages p LEFT JOIN users u ON u.id = p.user_id WHERE p.token = ?`,
  ).bind(c.req.param('token')).first<{ id: string; name: string; first_name: string | null }>();
  if (!page) return c.json({ error: 'Not found' }, 404);
  const rows = (await c.env.DB.prepare(
    `SELECT a.id, a.token, i.sealed_key, a.question, a.for_name, a.answered_at, a.answer_text, a.transcript,
            a.audio_key IS NOT NULL AS has_audio, a.audio_type, a.shape, a.outcome, a.just_us, a.closed, a.print_ok,
            (SELECT r.id FROM ask_replies r WHERE r.ask_id = a.id ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1) AS last_reply
     FROM ask_page_items i JOIN asks a ON a.id = i.ask_id
     WHERE i.page_id = ? AND a.revoked_at IS NULL ORDER BY a.created_at, a.rowid`,
  ).bind(page.id).all<Record<string, any>>()).results;
  c.header('Cache-Control', 'no-store');
  return c.json({
    name: page.name,
    fromName: page.first_name ?? 'Your family',
    asks: rows.map((r) => ({
      id: r.id, token: r.token, key: r.sealed_key, question: r.question, forName: r.for_name,
      answeredAt: r.answered_at, answerText: r.answer_text, transcript: r.transcript,
      hasAudio: !!r.has_audio, audioType: r.audio_type, shape: r.shape, outcome: r.outcome,
      justUs: !!r.just_us, closed: r.closed, printOk: r.print_ok === null ? null : !!r.print_ok, lastReply: r.last_reply,
    })),
  });
});

/** An answered question that is on the page this link opens. */
const onPage = (c: Context<AppEnv>, askId: unknown) => c.env.DB.prepare(
  `SELECT a.id, a.answered_at, a.answer_text, a.transcript, p.proof_hash FROM ask_pages p JOIN ask_page_items i ON i.page_id = p.id JOIN asks a ON a.id = i.ask_id
   WHERE p.token = ? AND a.id = ? AND a.revoked_at IS NULL`,
).bind(c.req.param('token'), typeof askId === 'string' ? askId : '').first<{ id: string; answered_at: string | null; answer_text: string | null; transcript: string | null; proof_hash: string }>();

// POST /api/ask-pages/open/:token/choice { askId, choice, proof, seen } — print it, keep it between
// us, or remove it. `proof` comes from the page's key. `seen` is the hash of what was on her screen:
// a yes must be to those words and no others.
askPagesRoutes.post('/open/:token/choice', async (c) => {
  const { askId, choice, proof, seen } = await c.req.json().catch(() => ({})) as { askId?: unknown; choice?: unknown; proof?: unknown; seen?: unknown };
  if (choice !== 'print' && choice !== 'between' && choice !== 'remove') return c.json({ error: 'Unknown choice' }, 400);
  const ask = await onPage(c, askId);
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (typeof proof !== 'string' || (await sha256(proof)) !== ask.proof_hash) return c.json({ error: 'This link cannot do that' }, 403);
  if (!ask.answered_at) return c.json({ error: 'There is no answer here' }, 409);
  if (choice === 'print' && seen !== await sha256(`${ask.answered_at}|${ask.answer_text ?? ask.transcript ?? ''}`)) {
    return c.json({ error: 'This answer has changed', changed: true }, 409);
  }
  if (choice === 'remove') await takeBackAnswer(c.env, ask.id);
  else {
    await c.env.DB.prepare(`UPDATE asks SET print_ok = ?, just_us = ? WHERE id = ?`)
      .bind(choice === 'print' ? 1 : 0, choice === 'print' ? 0 : 1, ask.id).run();
  }
  return c.json({ success: true });
});
