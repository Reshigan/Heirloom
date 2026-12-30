/**
 * The Ask loop — see /docs/ASK_LOOP_SPEC.md and migration 0077_asks.sql.
 *
 * A member asks a relative one question. The relative answers from a link, by
 * voice or text, with no account. The same link then plays the answer to the
 * family, who can reply.
 *
 * Auth: the member-side routes use requireAuth. Everything under /public is
 * open to whoever holds the link token, and is rate limited per IP.
 *
 * End-to-end encrypted. The key is made in the asker's browser and travels
 * only in the link's #fragment, which browsers never send to a server. Every
 * word and every recording arrives here already encrypted, and this worker
 * holds nothing that can open them. It stores and returns opaque blobs; it
 * cannot read a question, transcribe an answer, or quote either in an email.
 */

import { Hono } from 'hono';
import type { Context, Next } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../lib/auth';
import { sendEmail } from '../utils/email';
import { askAnsweredEmail } from '../email-templates';
import { sendPushToUser } from './push-notifications';

export const asksRoutes = new Hono<AppEnv>();

// Plaintext limits, enforced by the client before it encrypts. The server can
// only bound the ciphertext, so each cap below is the largest sealed form a
// plaintext of that many characters can produce.
const MAX_QUESTION = 300;
const MAX_NAME = 60;
const MAX_ANSWER_TEXT = 5000;
const MAX_REPLY = 500;
const MAX_REPLIES_PER_ASK = 50;
const MAX_ASKS_PER_DAY = 20;
const GCM_OVERHEAD = 12 + 16; // iv + tag
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024 + GCM_OVERHEAD;

const SEALED = 'e2e:v1:';
const MAX_TRANSCRIPT = 6000;

/**
 * Accept a client-sealed field or nothing. This cannot prove the bytes are
 * ciphertext, but it does refuse the mistake that matters: a client sending
 * readable text to a server that promised never to hold any.
 */
function sealedField(v: unknown, maxChars: number): string | null {
  if (typeof v !== 'string' || !v.startsWith(SEALED)) return null;
  const b64 = v.slice(SEALED.length);
  const maxB64 = Math.ceil(((maxChars * 4 + GCM_OVERHEAD) * 4) / 3) + 4;
  if (b64.length < 40 || b64.length > maxB64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  return v;
}

interface AskRow {
  id: string;
  token: string;
  user_id: string;
  question: string;
  to_name: string;
  answer_text: string | null;
  transcript: string | null;
  audio_key: string | null;
  audio_type: string | null;
  answered_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

/** 96 random bits, base64url — short enough to survive a chat message. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

async function liveAsk(c: Context<AppEnv>, token: string): Promise<AskRow | null> {
  const row = await c.env.DB.prepare(
    `SELECT * FROM asks WHERE token = ? AND revoked_at IS NULL`,
  ).bind(token).first<AskRow>();
  return row ?? null;
}

// Per-IP limit on the unauthenticated writes. Fails open: a limiter outage
// must not stop a grandmother answering, and the per-ask caps still hold.
async function publicWriteLimit(c: Context<AppEnv>, next: Next) {
  if (c.req.method !== 'POST') return next();
  const ip = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || 'unknown';
  try {
    const limiter = c.env.RATE_LIMITER.get(c.env.RATE_LIMITER.idFromName(`asks:${ip}`));
    const res = await limiter.fetch(
      new Request(`http://internal/check?ip=${encodeURIComponent(ip)}&limit=20&window=60000`),
    );
    const result = (await res.json()) as { allowed: boolean; reset: number };
    if (!result.allowed) {
      return c.json(
        { error: 'Too many requests. Please try again in a minute.' },
        { status: 429, headers: { 'Retry-After': String(result.reset) } },
      );
    }
  } catch (err) {
    console.error('asks rate limiter error:', err);
  }
  return next();
}

asksRoutes.use('/public/*', publicWriteLimit);

// ============================================================================
// MEMBER SIDE
// ============================================================================

// POST /api/asks — create an ask. The client builds the link: only it has the key.
asksRoutes.post('/', requireAuth, async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => ({}));
  const question = sealedField(body.question, MAX_QUESTION);
  const toName = sealedField(body.toName, MAX_NAME);
  if (!question || !toName) {
    return c.json({ error: 'An encrypted question and name are required' }, 400);
  }

  const today = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM asks WHERE user_id = ? AND created_at > datetime('now', '-1 day')`,
  ).bind(userId).first<{ n: number }>();
  if ((today?.n ?? 0) >= MAX_ASKS_PER_DAY) {
    return c.json({ error: 'That is a lot of questions for one day. Try again tomorrow.' }, 429);
  }

  const id = crypto.randomUUID();
  const token = newToken();
  await c.env.DB.prepare(
    `INSERT INTO asks (id, token, user_id, question, to_name) VALUES (?, ?, ?, ?, ?)`,
  ).bind(id, token, userId, question, toName).run();

  return c.json({ ask: { id, token } }, 201);
});

// GET /api/asks — the caller's asks, newest first. Fields are still sealed.
asksRoutes.get('/', requireAuth, async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT a.id, a.token, a.question, a.to_name, a.answered_at, a.created_at,
            a.transcript, a.audio_key IS NOT NULL AS has_audio,
            (SELECT COUNT(*) FROM ask_replies r WHERE r.ask_id = a.id) AS replies
     FROM asks a
     WHERE a.user_id = ? AND a.revoked_at IS NULL
     ORDER BY a.created_at DESC
     LIMIT 100`,
  ).bind(c.get('userId')).all<{
    id: string; token: string; question: string; to_name: string;
    answered_at: string | null; created_at: string; replies: number;
    transcript: string | null; has_audio: number;
  }>();

  return c.json({
    asks: rows.results.map((r) => ({
      id: r.id,
      token: r.token,
      question: r.question,
      toName: r.to_name,
      answeredAt: r.answered_at,
      createdAt: r.created_at,
      replies: r.replies,
      hasAudio: !!r.has_audio,
      transcript: r.transcript,
    })),
  });
});

// DELETE /api/asks/:id — revoke the link and remove the recording
asksRoutes.delete('/:id', requireAuth, async (c) => {
  const ask = await c.env.DB.prepare(
    `SELECT id, audio_key FROM asks WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
  ).bind(c.req.param('id'), c.get('userId')).first<{ id: string; audio_key: string | null }>();
  if (!ask) return c.json({ error: 'Not found' }, 404);

  // Removed means gone: the sealed words and replies are erased, not just
  // hidden. The emptied row stays so the daily ask limit still counts it.
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM ask_replies WHERE ask_id = ?`).bind(ask.id),
    c.env.DB.prepare(
      `UPDATE asks SET revoked_at = datetime('now'), question = '', to_name = '',
              answer_text = NULL, audio_key = NULL, audio_type = NULL, transcript = NULL WHERE id = ?`,
    ).bind(ask.id),
  ]);
  if (ask.audio_key) await c.env.STORAGE.delete(ask.audio_key);
  return c.json({ success: true });
});

// PUT /api/asks/:id/transcript — the words of a spoken answer, written down on
// the member's device and sealed there. Null clears it.
asksRoutes.put('/:id/transcript', requireAuth, async (c) => {
  const body = await c.req.json().catch(() => ({})) as { text?: unknown };
  const text = body.text === null ? null : sealedField(body.text, MAX_TRANSCRIPT);
  if (body.text !== null && !text) return c.json({ error: 'An encrypted transcript is required' }, 400);

  const ask = await c.env.DB.prepare(
    `SELECT audio_key FROM asks WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
  ).bind(c.req.param('id'), c.get('userId')).first<{ audio_key: string | null }>();
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (!ask.audio_key) return c.json({ error: 'Only a spoken answer can be written down' }, 409);

  await c.env.DB.prepare(`UPDATE asks SET transcript = ? WHERE id = ?`).bind(text, c.req.param('id')).run();
  return c.json({ success: true });
});

// POST /api/asks/gift-interest — someone said they want the gift. Public.
// ponytail: no rate limit beyond Cloudflare's own; add one if the table is abused.
asksRoutes.post('/gift-interest', async (c) => {
  const b = await c.req.json().catch(() => ({})) as { email?: unknown; ref?: unknown };
  const email = typeof b.email === 'string' && /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(b.email.trim())
    ? b.email.trim().toLowerCase() : null;
  if (b.email && !email) return c.json({ error: 'That email address does not look right' }, 400);
  const ref = typeof b.ref === 'string' && /^[a-z0-9_-]{1,32}$/i.test(b.ref) ? b.ref : '';
  await c.env.DB.prepare(`INSERT INTO gift_interest (id, email, ref) VALUES (?, ?, ?)`)
    .bind(crypto.randomUUID(), email, ref).run();
  return c.json({ success: true }, 201);
});

// ============================================================================
// LINK SIDE — no account
// ============================================================================

// GET /api/asks/public/:token — the ask, its answer, its replies, all sealed
asksRoutes.get('/public/:token', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);

  const asker = await c.env.DB.prepare(`SELECT first_name FROM users WHERE id = ?`)
    .bind(ask.user_id).first<{ first_name: string }>();
  const replies = ask.answered_at
    ? (await c.env.DB.prepare(
        `SELECT name, body, created_at FROM ask_replies WHERE ask_id = ? ORDER BY created_at ASC`,
      ).bind(ask.id).all<{ name: string; body: string; created_at: string }>()).results
    : [];

  c.header('Cache-Control', 'no-store');
  return c.json({
    question: ask.question,
    toName: ask.to_name,
    // Account data the server already holds; not part of the sealed content.
    fromName: asker?.first_name ?? 'Your family',
    answeredAt: ask.answered_at,
    answerText: ask.answer_text,
    hasAudio: !!ask.audio_key,
    audioType: ask.audio_type,
    transcript: ask.transcript,
    replies: replies.map((r) => ({ name: r.name, body: r.body, createdAt: r.created_at })),
  });
});

// POST /api/asks/public/:token/answer — answer once, by voice or by text
asksRoutes.post('/public/:token/answer', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (ask.answered_at) return c.json({ error: 'This question has already been answered' }, 409);

  const contentType = (c.req.header('Content-Type') || '').split(';')[0].trim().toLowerCase();
  let answerText: string | null = null;
  let audioKey: string | null = null;
  let audioType: string | null = null;
  let audioBytes: ArrayBuffer | null = null;

  if (contentType === 'application/octet-stream') {
    // A sealed recording. Its real media type rides in the query string
    // because the bytes themselves say nothing (and a custom header would
    // need a CORS allowance this API does not otherwise give).
    audioType = (c.req.query('type') || '').split(';')[0].trim().toLowerCase();
    if (!/^audio\/[a-z0-9.+-]{1,40}$/.test(audioType)) {
      return c.json({ error: 'A recording type is required' }, 400);
    }
    // Refuse on the declared size before reading, then again on what arrived:
    // Content-Length is the client's word, not a measurement.
    if (Number(c.req.header('Content-Length') || 0) > MAX_AUDIO_BYTES) {
      return c.json({ error: 'That recording is too long' }, 413);
    }
    const bytes = await c.req.arrayBuffer();
    if (bytes.byteLength <= GCM_OVERHEAD) return c.json({ error: 'The recording was empty' }, 400);
    if (bytes.byteLength > MAX_AUDIO_BYTES) return c.json({ error: 'That recording is too long' }, 413);
    audioKey = `asks/${ask.id}`;
    audioBytes = bytes;
  } else {
    const body = await c.req.json().catch(() => ({}));
    answerText = sealedField(body.text, MAX_ANSWER_TEXT);
    if (!answerText) return c.json({ error: 'An encrypted answer is required' }, 400);
  }

  // The WHERE guards the race between two people answering the same link.
  const claimed = await c.env.DB.prepare(
    `UPDATE asks SET answer_text = ?, audio_key = ?, audio_type = ?, answered_at = datetime('now')
     WHERE id = ? AND answered_at IS NULL AND revoked_at IS NULL`,
  ).bind(answerText, audioKey, audioType, ask.id).run();
  if (!claimed.meta.changes) return c.json({ error: 'This question has already been answered' }, 409);

  // Store the recording only after winning the claim, so a second answerer
  // can never overwrite the first one's recording. If storage fails, give the
  // claim back so the relative can try again.
  if (audioKey && audioBytes) {
    try {
      await c.env.STORAGE.put(audioKey, audioBytes);
    } catch (err) {
      await c.env.DB.prepare(
        `UPDATE asks SET audio_key = NULL, audio_type = NULL, answered_at = NULL WHERE id = ?`,
      ).bind(ask.id).run();
      console.error('asks: recording store failed:', err);
      return c.json({ error: 'The recording could not be saved. Please try again.' }, 503);
    }
  }

  // Telling the asker is the return trip of the loop, but the answer is
  // already safe — a failure here must not fail the relative's request. The
  // notice names nobody and quotes nothing: the server cannot read either, and
  // it sends the asker to /ask because only their own device holds the key.
  try {
    const asker = await c.env.DB.prepare(`SELECT email, first_name FROM users WHERE id = ?`)
      .bind(ask.user_id).first<{ email: string; first_name: string }>();
    // Push first: it opens the app on the device that holds the key. Mail goes
    // to everyone without the app registered, a browser notice or not: a
    // browser subscription dies silently, and the mail is then the only notice.
    // ponytail: "pushed" means queued for a device, not delivered. If a dead
    // token swallows it the member gets nothing; add a delivery-receipt
    // fallback if that shows up in practice.
    const pushed = await sendPushToUser(c.env, ask.user_id, {
      title: 'Your question has been answered',
      body: 'Open Heirloom to hear it.',
      data: { route: '/ask' },
    });
    if (!pushed.apps && asker?.email) {
      const mail = askAnsweredEmail(asker.first_name, `${c.env.APP_URL || 'https://heirloom.blue'}/ask`);
      await sendEmail(c.env, { from: 'Heirloom <noreply@heirloom.blue>', to: asker.email, ...mail }, 'ask_answered');
    }
  } catch (err) {
    console.error('ask answered email failed:', err);
  }

  return c.json({ success: true }, 201);
});

// GET /api/asks/public/:token/audio — the sealed recording, whole. The reader
// decrypts it in the browser, so there is no Range to honour.
asksRoutes.get('/public/:token/audio', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask?.audio_key) return c.json({ error: 'Not found' }, 404);
  const object = await c.env.STORAGE.get(ask.audio_key);
  if (!object) return c.json({ error: 'Not found' }, 404);

  return new Response(object.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(object.size),
      'Cache-Control': 'private, no-store',
    },
  });
});

// POST /api/asks/public/:token/replies — the family answers back
asksRoutes.post('/public/:token/replies', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (!ask.answered_at) return c.json({ error: 'There is nothing to reply to yet' }, 409);

  const body = await c.req.json().catch(() => ({}));
  const name = sealedField(body.name, MAX_NAME);
  const text = sealedField(body.body, MAX_REPLY);
  if (!name || !text) return c.json({ error: 'An encrypted name and reply are required' }, 400);

  const count = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ask_replies WHERE ask_id = ?`)
    .bind(ask.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_REPLIES_PER_ASK) {
    return c.json({ error: 'This answer has all the replies it can hold' }, 409);
  }

  await c.env.DB.prepare(`INSERT INTO ask_replies (id, ask_id, name, body) VALUES (?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), ask.id, name, text).run();
  return c.json({ success: true }, 201);
});
