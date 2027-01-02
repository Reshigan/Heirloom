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
import { askAnsweredEmail, askReplyEmail } from '../email-templates';
import { deleteAskAudio } from '../lib/askAudio';
import { sendPushToUser } from './push-notifications';

export const asksRoutes = new Hono<AppEnv>();

// Plaintext limits, enforced by the client before it encrypts. The server can
// only bound the ciphertext, so each cap below is the largest sealed form a
// plaintext of that many characters can produce.
const MAX_QUESTION = 300;
export const MAX_NAME = 60;
const MAX_WHY = 200;
const MAX_BACKUP = 400_000;
const MAX_ANSWER_TEXT = 5000;
const MAX_REPLY = 500;
const MAX_REPLIES_PER_ASK = 50;
const MAX_ASKS_PER_DAY = 20;
const ANSWERS_FOR_A_BOOK = 10; // as frontend/src/lib/bookOffer.ts
const MAX_BOOK_REQUESTS_PER_DAY = 3;
const MAX_COPIES = 20;
const GCM_OVERHEAD = 12 + 16; // iv + tag
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024 + GCM_OVERHEAD;
// Every recording one account holds: spoken questions, answers and replies.
// An abuse guard, not a plan limit. A family answering every week at the longest
// recording uses about 150 MB a year, so nobody real comes near it and asking stays free.
// ponytail: recordings stored before migration 0083 count as nothing; backfill from R2 sizes if that ever matters.
export const MAX_ACCOUNT_AUDIO_BYTES = 2 * 1024 * 1024 * 1024;
const ACCOUNT_FULL = 'This account already holds more recordings than Heirloom can keep for one family. Nothing has been lost. Please write to support@heirloom.blue and we will make room.';

const SEALED = 'e2e:v1:';
const MAX_TRANSCRIPT = 6000;
const SHAPE_LEVELS = 64;

/**
 * Accept a client-sealed field or nothing. This cannot prove the bytes are
 * ciphertext, but it does refuse the mistake that matters: a client sending
 * readable text to a server that promised never to hold any.
 */
export function sealedField(v: unknown, maxChars: number): string | null {
  if (typeof v !== 'string' || !v.startsWith(SEALED)) return null;
  const b64 = v.slice(SEALED.length);
  const maxB64 = Math.ceil(((maxChars * 4 + GCM_OVERHEAD) * 4) / 3) + 4;
  if (b64.length < 40 || b64.length > maxB64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  return v;
}

type Recording = { type: string; bytes: ArrayBuffer; shape: string | null };

const isRecording = (c: Context<AppEnv>) =>
  (c.req.header('Content-Type') || '').split(';')[0].trim().toLowerCase() === 'application/octet-stream';

/**
 * A sealed recording from the request body, or the response that refuses it.
 * Its real media type and its sealed shape ride in the query string because
 * the bytes themselves say nothing (and a custom header would need a CORS
 * allowance this API does not otherwise give).
 */
async function readRecording(c: Context<AppEnv>, userId: string): Promise<Recording | Response> {
  const type = (c.req.query('type') || '').split(';')[0].trim().toLowerCase();
  if (!/^audio\/[a-z0-9.+-]{1,40}$/.test(type)) return c.json({ error: 'A recording type is required' }, 400);
  // Refuse on the declared size before reading, then again on what arrived:
  // Content-Length is the client's word, not a measurement.
  if (Number(c.req.header('Content-Length') || 0) > MAX_AUDIO_BYTES) {
    return c.json({ error: 'That recording is too long' }, 413);
  }
  const held = await c.env.DB.prepare(
    `SELECT COALESCE((SELECT SUM(audio_bytes + question_audio_bytes) FROM asks WHERE user_id = ?1), 0)
          + COALESCE((SELECT SUM(r.audio_bytes) FROM ask_replies r JOIN asks a ON a.id = r.ask_id WHERE a.user_id = ?1), 0) AS n`,
  ).bind(userId).first<{ n: number }>();
  if ((held?.n ?? 0) >= MAX_ACCOUNT_AUDIO_BYTES) return c.json({ error: ACCOUNT_FULL }, 507);
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength <= GCM_OVERHEAD) return c.json({ error: 'The recording was empty' }, 400);
  if (bytes.byteLength > MAX_AUDIO_BYTES) return c.json({ error: 'That recording is too long' }, 413);
  // A shape is decoration: a bad one is dropped, never a reason to lose a voice.
  return { type, bytes, shape: sealedField(c.req.query('shape'), SHAPE_LEVELS) };
}

async function sendRecording(c: Context<AppEnv>, key: string | null | undefined): Promise<Response> {
  const object = key ? await c.env.STORAGE.get(key) : null;
  if (!object) return c.json({ error: 'Not found' }, 404);
  return new Response(object.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(object.size),
      'Cache-Control': 'private, no-store',
    },
  });
}

/**
 * Tells the asker something arrived. Names nobody and quotes nothing: the
 * server cannot read either. Push first: it opens the app on the device that
 * holds the key. Mail goes to everyone without the app registered, a browser
 * notice or not: a browser subscription dies silently, and the mail is then
 * the only notice. Never throws: what arrived is already safe.
 * ponytail: "pushed" means queued for a device, not delivered. If a dead token
 * swallows it the member gets nothing; add a delivery-receipt fallback if that
 * shows up in practice.
 */
async function tellAsker(c: Context<AppEnv>, userId: string, what: 'answer' | 'reply') {
  try {
    const asker = await c.env.DB.prepare(`SELECT email, first_name FROM users WHERE id = ?`)
      .bind(userId).first<{ email: string; first_name: string }>();
    const pushed = await sendPushToUser(c.env, userId, {
      title: what === 'answer' ? 'Your question has been answered' : 'Someone answered you back',
      body: 'Open Heirloom to hear it.',
      data: { route: '/ask' },
    });
    if (pushed.apps || !asker?.email) return;
    const url = `${c.env.APP_URL || 'https://heirloom.blue'}/ask`;
    const mail = what === 'answer' ? askAnsweredEmail(asker.first_name, url) : askReplyEmail(asker.first_name, url);
    await sendEmail(c.env, { from: 'Heirloom <noreply@heirloom.blue>', to: asker.email, ...mail },
      what === 'answer' ? 'ask_answered' : 'ask_reply');
  } catch (err) {
    console.error(`ask ${what} notice failed:`, err);
  }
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
  shape: string | null;
  question_audio_key: string | null;
  question_audio_type: string | null;
  question_shape: string | null;
  outcome: 'declined' | 'taken_back' | null;
  undo_hash: string | null;
  just_us: number;
  answered_at: string | null;
  revoked_at: string | null;
  created_at: string;
  why: string | null;
  closed: number;
  for_name: string | null;
  print_ok: number | null;
}

export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 96 random bits, base64url — short enough to survive a chat message. */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

/** An answer goes, with every reply to it, and the question is open again. */
export async function takeBackAnswer(env: AppEnv['Bindings'], askId: string): Promise<void> {
  await deleteAskAudio(env, { askId, keepQuestion: true });
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM ask_replies WHERE ask_id = ?`).bind(askId),
    env.DB.prepare(
      `UPDATE asks SET outcome = 'taken_back', answered_at = NULL, answer_text = NULL, audio_key = NULL, audio_bytes = 0,
              audio_type = NULL, transcript = NULL, shape = NULL, undo_hash = NULL, just_us = 0, together = 0, print_ok = NULL WHERE id = ?`,
    ).bind(askId),
  ]);
}

async function liveAsk(c: Context<AppEnv>, token: string): Promise<AskRow | null> {
  const row = await c.env.DB.prepare(
    `SELECT * FROM asks WHERE token = ? AND revoked_at IS NULL`,
  ).bind(token).first<AskRow>();
  return row ?? null;
}

// Per-IP limit on the unauthenticated writes. Fails open: a limiter outage
// must not stop a grandmother answering, and the per-ask caps still hold.
export async function publicWriteLimit(c: Context<AppEnv>, next: Next) {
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

  const why = sealedField(body.why, MAX_WHY); // optional
  const forName = sealedField(body.forName, MAX_NAME); // optional: a child whose question it is

  const today = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM asks WHERE user_id = ? AND created_at > datetime('now', '-1 day')`,
  ).bind(userId).first<{ n: number }>();
  if ((today?.n ?? 0) >= MAX_ASKS_PER_DAY) {
    return c.json({ error: 'That is a lot of questions for one day. Try again tomorrow.' }, 429);
  }

  const id = crypto.randomUUID();
  const token = newToken();
  await c.env.DB.prepare(
    `INSERT INTO asks (id, token, user_id, question, to_name, why, for_name) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, token, userId, question, toName, why, forName).run();
  // Their very first question, and it followed someone's answer: remember whose
  // account that was, so spread between families can be counted. Never their own.
  if (typeof body.from === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(body.from)) {
    await c.env.DB.prepare(
      `INSERT OR IGNORE INTO ask_origins (user_id, from_user_id)
       SELECT ?1, a.user_id FROM asks a WHERE a.token = ?2 AND a.user_id <> ?1
         AND (SELECT COUNT(*) FROM asks WHERE user_id = ?1) = 1`,
    ).bind(userId, body.from).run().catch((err) => console.error('ask origin not counted:', err));
  }

  return c.json({ ask: { id, token } }, 201);
});

// GET, PUT /api/asks/backup — the member's keys, locked with a code only they
// hold. Merging happens on their device, which reads this before it writes.
asksRoutes.get('/backup', requireAuth, async (c) => {
  const row = await c.env.DB.prepare(`SELECT blob, version FROM ask_backups WHERE user_id = ?`)
    .bind(c.get('userId')).first<{ blob: string; version: number }>();
  c.header('Cache-Control', 'no-store');
  return c.json({ blob: row?.blob ?? null, version: row?.version ?? 0 });
});
asksRoutes.put('/backup', requireAuth, async (c) => {
  const body = await c.req.json().catch(() => ({})) as { blob?: unknown; version?: unknown };
  const blob = sealedField(body.blob, MAX_BACKUP);
  if (!blob) return c.json({ error: 'An encrypted backup is required' }, 400);
  // `version` is the copy the device last read; 0 means it saw none. Anything
  // else has been saved since, and must be read before it is written over.
  const seen = Number.isInteger(body.version) ? body.version as number : -1;
  const saved = seen === 0
    ? await c.env.DB.prepare(`INSERT INTO ask_backups (user_id, blob) VALUES (?, ?) ON CONFLICT(user_id) DO NOTHING`)
        .bind(c.get('userId'), blob).run()
    : await c.env.DB.prepare(
        `UPDATE ask_backups SET blob = ?, version = version + 1, updated_at = datetime('now') WHERE user_id = ? AND version = ?`,
      ).bind(blob, c.get('userId'), seen).run();
  if (!saved.meta.changes) return c.json({ error: 'A newer copy was saved from another device' }, 409);
  return c.json({ success: true, version: seen + 1 });
});

// GET /api/asks — the caller's asks, newest first. Fields are still sealed.
asksRoutes.get('/', requireAuth, async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT a.id, a.token, a.question, a.to_name, a.answered_at, a.created_at,
            a.transcript, a.shape, a.outcome, a.just_us, a.closed, a.for_name, a.print_ok, a.audio_key IS NOT NULL AS has_audio,
            a.question_audio_key IS NOT NULL AS has_question_audio,
            (SELECT COUNT(*) FROM ask_replies r WHERE r.ask_id = a.id) AS replies
     FROM asks a
     WHERE a.user_id = ? AND a.revoked_at IS NULL
     ORDER BY a.created_at DESC
     LIMIT 1000`,
  ).bind(c.get('userId')).all<{
    id: string; token: string; question: string; to_name: string;
    answered_at: string | null; created_at: string; replies: number;
    transcript: string | null; shape: string | null; has_audio: number; has_question_audio: number;
    outcome: string | null; just_us: number; closed: number; for_name: string | null; print_ok: number | null;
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
      hasQuestionAudio: !!r.has_question_audio,
      transcript: r.transcript,
      shape: r.shape,
      outcome: r.outcome,
      justUs: !!r.just_us,
      closed: r.closed,
      forName: r.for_name,
      printOk: r.print_ok === null ? null : !!r.print_ok,
    })),
  });
});

// DELETE /api/asks/:id — revoke the link and remove the recording
asksRoutes.delete('/:id', requireAuth, async (c) => {
  const ask = await c.env.DB.prepare(
    `SELECT id FROM asks WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
  ).bind(c.req.param('id'), c.get('userId')).first<{ id: string }>();
  if (!ask) return c.json({ error: 'Not found' }, 404);

  await deleteAskAudio(c.env, { askId: ask.id });
  // Removed means gone: the sealed words and replies are erased, not just
  // hidden. The emptied row stays so the daily ask limit still counts it.
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM ask_replies WHERE ask_id = ?`).bind(ask.id),
    c.env.DB.prepare(`DELETE FROM ask_page_items WHERE ask_id = ?`).bind(ask.id),
    c.env.DB.prepare(
      `UPDATE asks SET revoked_at = datetime('now'), question = '', to_name = '',
              why = NULL, for_name = NULL, print_ok = NULL, answer_text = NULL, audio_key = NULL, audio_type = NULL, transcript = NULL, shape = NULL,
              audio_bytes = 0, question_audio_bytes = 0, question_audio_key = NULL, question_audio_type = NULL, question_shape = NULL, undo_hash = NULL WHERE id = ?`,
    ).bind(ask.id),
  ]);
  return c.json({ success: true });
});

// PUT /api/asks/:id/question?type=&shape= — the asker saying the question
// aloud. The written question stays: it is what a list, a book and a relative
// who cannot hear well read.
asksRoutes.put('/:id/question', requireAuth, async (c) => {
  if (!isRecording(c)) return c.json({ error: 'An encrypted recording is required' }, 400);
  const ask = await c.env.DB.prepare(
    `SELECT id, answered_at FROM asks WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
  ).bind(c.req.param('id'), c.get('userId')).first<{ id: string; answered_at: string | null }>();
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (ask.answered_at) return c.json({ error: 'This question has already been answered' }, 409);
  const rec = await readRecording(c, c.get('userId') as string);
  if (rec instanceof Response) return rec;
  const key = `asks/${ask.id}/question`;
  await c.env.STORAGE.put(key, rec.bytes);
  await c.env.DB.prepare(
    `UPDATE asks SET question_audio_key = ?, question_audio_type = ?, question_shape = ?, question_audio_bytes = ? WHERE id = ?`,
  ).bind(key, rec.type, rec.shape, rec.bytes.byteLength, ask.id).run();
  return c.json({ success: true });
});

// PUT /api/asks/:id/transcript — the words of a spoken answer, written down on
// the member's device and sealed there. Null clears it. She said yes to the
// words as they stood, so new words ask her again.
asksRoutes.put('/:id/transcript', requireAuth, async (c) => {
  const body = await c.req.json().catch(() => ({})) as { text?: unknown };
  const text = body.text === null ? null : sealedField(body.text, MAX_TRANSCRIPT);
  if (body.text !== null && !text) return c.json({ error: 'An encrypted transcript is required' }, 400);

  const ask = await c.env.DB.prepare(
    `SELECT audio_key FROM asks WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
  ).bind(c.req.param('id'), c.get('userId')).first<{ audio_key: string | null }>();
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (!ask.audio_key) return c.json({ error: 'Only a spoken answer can be written down' }, 409);

  await c.env.DB.prepare(`UPDATE asks SET transcript = ?, print_ok = CASE WHEN print_ok = 1 THEN NULL ELSE print_ok END WHERE id = ?`).bind(text, c.req.param('id')).run();
  return c.json({ success: true });
});

// PUT /api/asks/closed { ids, closed } — what every device showing these
// answers may invite: 0 anything, 1 a reply but no more questions, 2 nothing.
// The member's device knows why. This never does.
asksRoutes.put('/closed', requireAuth, async (c) => {
  const { ids, closed } = await c.req.json().catch(() => ({})) as { ids?: unknown; closed?: unknown };
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || ids.some((i) => typeof i !== 'string') || ![0, 1, 2].includes(closed as number)) {
    return c.json({ error: 'Your own questions and 0, 1 or 2 are required' }, 400);
  }
  await c.env.DB.prepare(
    `UPDATE asks SET closed = ? WHERE user_id = ? AND revoked_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
  ).bind(closed, c.get('userId'), JSON.stringify(ids)).run();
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

// POST /api/asks/book-request — a member with ten answers asks for the printed
// book. Nothing is charged and nothing is ordered: the row is a note for the
// person who writes back by email about the price, the address and payment.
// It holds no relative's name: names are sealed everywhere else, so that person asks whose book it is.
asksRoutes.post('/book-request', requireAuth, async (c) => {
  const userId = c.get('userId');
  const b = await c.req.json().catch(() => ({})) as { copies?: unknown; country?: unknown };
  const short = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
  const country = short(b.country);
  if (!country || country.length > MAX_NAME) return c.json({ error: 'Please say which country the book would be posted to.' }, 400);
  if (!Number.isInteger(b.copies) || (b.copies as number) < 1 || (b.copies as number) > MAX_COPIES) {
    return c.json({ error: `Please choose between 1 and ${MAX_COPIES} copies.` }, 400);
  }

  const have = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM asks WHERE user_id = ?1 AND answered_at IS NOT NULL AND revoked_at IS NULL) AS answers,
            (SELECT COUNT(*) FROM asks WHERE user_id = ?1 AND answered_at IS NOT NULL AND revoked_at IS NULL
              AND just_us = 0 AND (print_ok = 1 OR (closed = 2 AND print_ok IS NULL))) AS agreed,
            (SELECT COUNT(*) FROM book_requests WHERE user_id = ?1 AND created_at > datetime('now', '-1 day')) AS today`,
  ).bind(userId).first<{ answers: number; agreed: number; today: number }>();
  if ((have?.answers ?? 0) < ANSWERS_FOR_A_BOOK) return c.json({ error: 'A bound book needs ten answers.' }, 409);
  // Nothing is bound that the person who said it has not seen and agreed to. When
  // they have died, the family chooses, except for what they had asked to keep back.
  if ((have?.agreed ?? 0) < ANSWERS_FOR_A_BOOK) {
    return c.json({ error: 'A bound book needs ten answers that the person who gave them has agreed to print. Send them their page so they can choose.' }, 409);
  }
  if ((have?.today ?? 0) >= MAX_BOOK_REQUESTS_PER_DAY) {
    return c.json({ error: 'We already have your request. Someone will write to you by email.' }, 429);
  }

  await c.env.DB.prepare(`INSERT INTO book_requests (id, user_id, copies, country) VALUES (?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), userId, b.copies as number, country).run();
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
        `SELECT id, name, body, audio_key IS NOT NULL AS has_audio, audio_type, shape, created_at
         FROM ask_replies WHERE ask_id = ? ORDER BY created_at ASC, rowid ASC`,
      ).bind(ask.id).all<{
        id: string; name: string; body: string; has_audio: number;
        audio_type: string | null; shape: string | null; created_at: string;
      }>()).results
    : [];

  // Apps from before voice replies cannot open an ask that holds one, so they
  // are told only of the written ones. Newer apps say so with ?v=2.
  const said = c.req.query('v') === '2' ? replies : replies.filter((r) => r.body);

  c.header('Cache-Control', 'no-store');
  return c.json({
    question: ask.question,
    why: ask.why,
    forName: ask.for_name,
    closed: ask.closed,
    toName: ask.to_name,
    // Account data the server already holds; not part of the sealed content.
    fromName: asker?.first_name ?? 'Your family',
    answeredAt: ask.answered_at,
    answerText: ask.answer_text,
    hasAudio: !!ask.audio_key,
    audioType: ask.audio_type,
    transcript: ask.transcript,
    shape: ask.shape,
    hasQuestionAudio: !!ask.question_audio_key,
    questionAudioType: ask.question_audio_type,
    questionShape: ask.question_shape,
    outcome: ask.outcome,
    justUs: !!ask.just_us,
    replies: said.map((r) => ({
      id: r.id, name: r.name, body: r.body || null, hasAudio: !!r.has_audio,
      audioType: r.audio_type, shape: r.shape, createdAt: r.created_at,
    })),
  });
});

// POST /api/asks/public/:token/answer — answer once, by voice or by text
asksRoutes.post('/public/:token/answer', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);

  // Flags ride in the query for both kinds, since a recording has no fields.
  // Only the hash of the take-back secret is sent here: addresses get logged.
  const undo = c.req.query('undo') || '';
  const undoHash = /^[0-9a-f]{64}$/.test(undo) ? undo : null;
  if (ask.answered_at) {
    // The same phone trying again, because it never heard that the first try worked.
    if (undoHash && undoHash === ask.undo_hash) return c.json({ success: true });
    return c.json({ error: 'This question has already been answered' }, 409);
  }
  const justUs = c.req.query('justUs') === '1' ? 1 : 0;
  const together = c.req.query('together') === '1' ? 1 : 0;

  let answerText: string | null = null;
  let rec: Recording | null = null;
  if (isRecording(c)) {
    const read = await readRecording(c, ask.user_id);
    if (read instanceof Response) return read;
    rec = read;
  } else {
    const body = await c.req.json().catch(() => ({}));
    answerText = sealedField(body.text, MAX_ANSWER_TEXT);
    if (!answerText) return c.json({ error: 'An encrypted answer is required' }, 400);
  }
  // Stored first, under a name of its own, so a question is never marked as
  // answered without its recording and nobody can write over somebody else's.
  const audioKey = rec ? `asks/${ask.id}/answer/${crypto.randomUUID()}` : null;
  if (audioKey && rec) {
    try { await c.env.STORAGE.put(audioKey, rec.bytes); } catch (err) {
      console.error('asks: recording store failed:', err);
      return c.json({ error: 'The recording could not be saved. Please try again.' }, 503);
    }
  }

  // The WHERE guards the race between two people answering the same link.
  const claimed = await c.env.DB.prepare(
    `UPDATE asks SET answer_text = ?, audio_key = ?, audio_type = ?, audio_bytes = ?, shape = ?, undo_hash = ?, just_us = ?, together = ?,
            outcome = NULL, answered_at = datetime('now')
     WHERE id = ? AND answered_at IS NULL AND revoked_at IS NULL`,
  ).bind(answerText, audioKey, rec?.type ?? null, rec?.bytes.byteLength ?? 0, rec?.shape ?? null, undoHash, justUs, together, ask.id).run();
  if (!claimed.meta.changes) {
    if (audioKey) await c.env.STORAGE.delete(audioKey).catch((err) => console.error('asks: spare recording left behind:', err));
    const now = await liveAsk(c, ask.token);
    if (undoHash && now?.undo_hash === undoHash) return c.json({ success: true });
    return c.json({ error: 'This question has already been answered' }, 409);
  }

  // Telling the asker is the return trip of the loop.
  await tellAsker(c, ask.user_id, 'answer');

  return c.json({ success: true }, 201);
});

// POST /api/asks/public/:token/step { step } — a step of the loop happened.
// Kept so the funnel can be counted; first time only, and no content.
const STEPS: Record<string, string> = { opened: 'opened_at', started: 'started_at', heard: 'heard_at', shared: 'shared_at' };
asksRoutes.post('/public/:token/step', async (c) => {
  const col = STEPS[String(((await c.req.json().catch(() => ({}))) as { step?: unknown }).step)];
  if (!col) return c.json({ error: 'Unknown step' }, 400);
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);
  // col comes from the fixed map above, never from the request.
  await c.env.DB.prepare(`UPDATE asks SET ${col} = datetime('now') WHERE id = ? AND ${col} IS NULL`).bind(ask.id).run();
  return c.json({ success: true });
});

// POST /api/asks/public/:token/decline — they would rather not answer this
// one. No reason is asked for, and the link still works if they change their mind.
asksRoutes.post('/public/:token/decline', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (ask.answered_at) return c.json({ error: 'This question has already been answered' }, 409);
  await c.env.DB.prepare(`UPDATE asks SET outcome = 'declined' WHERE id = ? AND answered_at IS NULL`).bind(ask.id).run();
  return c.json({ success: true });
});

// POST /api/asks/public/:token/take-back { undo } — the answerer removes what
// they said. The secret was made on their phone, so the family cannot do it
// for them. Replies go too: they answer something that is no longer there.
asksRoutes.post('/public/:token/take-back', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);
  const { undo } = await c.req.json().catch(() => ({})) as { undo?: unknown };
  if (typeof undo !== 'string' || !ask.undo_hash || (await sha256(undo)) !== ask.undo_hash) {
    return c.json({ error: 'Only the person who answered can take it back, from the phone they used' }, 403);
  }
  await takeBackAnswer(c.env, ask.id);
  return c.json({ success: true });
});

// GET /api/asks/public/:token/audio[...] — a sealed recording, whole. The
// reader decrypts it in the browser, so there is no Range to honour.
asksRoutes.get('/public/:token/audio', async (c) =>
  sendRecording(c, (await liveAsk(c, c.req.param('token')))?.audio_key));

asksRoutes.get('/public/:token/audio/question', async (c) =>
  sendRecording(c, (await liveAsk(c, c.req.param('token')))?.question_audio_key));

asksRoutes.get('/public/:token/audio/reply/:replyId', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  const reply = ask && await c.env.DB.prepare(`SELECT audio_key FROM ask_replies WHERE id = ? AND ask_id = ?`)
    .bind(c.req.param('replyId'), ask.id).first<{ audio_key: string | null }>();
  return sendRecording(c, reply?.audio_key);
});

// POST /api/asks/public/:token/replies — someone answers back, by voice or by
// text. A voice carries its sealed name in the query: `?type=&name=&shape=`.
// `from=asker` means the asker is the one speaking, so nobody needs telling.
// It is taken on trust: all a false one can do is suppress a notice.
asksRoutes.post('/public/:token/replies', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (!ask.answered_at) return c.json({ error: 'There is nothing to reply to yet' }, 409);

  // Before the body is read, so a full ask never costs an upload.
  const held = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n, COALESCE(MAX(created_at) > datetime('now', '-1 hour'), 0) AS recent
     FROM ask_replies WHERE ask_id = ?`,
  ).bind(ask.id).first<{ n: number; recent: number }>();
  if ((held?.n ?? 0) >= MAX_REPLIES_PER_ASK) {
    return c.json({ error: 'This answer has all the replies it can hold' }, 409);
  }

  const id = crypto.randomUUID();
  let name: string | null;
  let text: string | null = null;
  let rec: Recording | null = null;
  if (isRecording(c)) {
    name = sealedField(c.req.query('name'), MAX_NAME);
    if (!name) return c.json({ error: 'An encrypted name is required' }, 400);
    const read = await readRecording(c, ask.user_id);
    if (read instanceof Response) return read;
    rec = read;
  } else {
    const body = await c.req.json().catch(() => ({}));
    name = sealedField(body.name, MAX_NAME);
    text = sealedField(body.body, MAX_REPLY);
    if (!name || !text) return c.json({ error: 'An encrypted name and reply are required' }, 400);
  }

  const audioKey = rec ? `asks/${ask.id}/reply/${id}` : null;
  if (audioKey && rec) await c.env.STORAGE.put(audioKey, rec.bytes);
  await c.env.DB.prepare(
    `INSERT INTO ask_replies (id, ask_id, name, body, audio_key, audio_type, shape, audio_bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, ask.id, name, text ?? '', audioKey, rec?.type ?? null, rec?.shape ?? null, rec?.bytes.byteLength ?? 0).run();

  // One notice an hour per question: a lively family is not a flood of mail.
  if (c.req.query('from') !== 'asker' && !held?.recent) await tellAsker(c, ask.user_id, 'reply');
  return c.json({ success: true, id }, 201);
});
