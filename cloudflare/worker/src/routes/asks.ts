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
 * At rest: every word and every recording is AES-256-GCM encrypted with the
 * worker's ENCRYPTION_MASTER_KEY before it reaches D1 or R2. Unlike the legacy
 * tables this fails CLOSED — with no key configured, nothing is stored. The
 * platform holds the key, so this is encryption at rest, not end-to-end.
 */

import { Hono } from 'hono';
import type { Context, Next } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../lib/auth';
import { sendEmail } from '../utils/email';
import { askAnsweredEmail } from '../email-templates';
import { deriveKey } from '../lib/legacyArchive';

export const asksRoutes = new Hono<AppEnv>();

const MAX_QUESTION = 300;
const MAX_NAME = 60;
const MAX_ANSWER_TEXT = 5000;
const MAX_REPLY = 500;
const MAX_REPLIES_PER_ASK = 50;
const MAX_ASKS_PER_DAY = 20;
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

interface AskRow {
  id: string;
  token: string;
  user_id: string;
  question: string;
  to_name: string;
  answer_text: string | null;
  audio_key: string | null;
  audio_type: string | null;
  answered_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

// ── encryption at rest ──────────────────────────────────────────────────────
// Sealed form is iv (12 bytes) followed by the GCM ciphertext. Text columns
// hold it base64-encoded behind a version prefix.
const SEALED = 'enc:v1:';

class NoKeyError extends Error {}

async function key(env: AppEnv['Bindings']): Promise<CryptoKey> {
  const k = await deriveKey(env);
  if (!k) throw new NoKeyError('ENCRYPTION_MASTER_KEY is not configured');
  return k;
}

async function sealBytes(env: AppEnv['Bindings'], plain: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), plain as BufferSource));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

async function openBytes(env: AppEnv['Bindings'], sealed: Uint8Array): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: sealed.subarray(0, 12) as BufferSource },
    await key(env),
    sealed.subarray(12) as BufferSource,
  );
}

async function seal(env: AppEnv['Bindings'], text: string): Promise<string> {
  const sealed = await sealBytes(env, new TextEncoder().encode(text));
  let bin = '';
  for (let i = 0; i < sealed.length; i++) bin += String.fromCharCode(sealed[i]);
  return SEALED + btoa(bin);
}

async function open(env: AppEnv['Bindings'], stored: string): Promise<string>;
async function open(env: AppEnv['Bindings'], stored: string | null): Promise<string | null>;
async function open(env: AppEnv['Bindings'], stored: string | null): Promise<string | null> {
  if (stored == null) return null;
  if (!stored.startsWith(SEALED)) throw new Error('ask field is not sealed');
  const bin = atob(stored.slice(SEALED.length));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(await openBytes(env, bytes));
}

// No key means no storage, not cleartext storage.
asksRoutes.onError((err, c) => {
  if (err instanceof NoKeyError) {
    console.error('asks: refusing to store or read without an encryption key');
    return c.json({ error: 'This is not available right now. Please try again later.' }, 503);
  }
  console.error('asks route error:', err);
  return c.json({ error: 'Something went wrong. Please try again.' }, 500);
});

const clean = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

/** 96 random bits, base64url — short enough to survive a chat message. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

const askUrl = (c: Context<AppEnv>, token: string) =>
  `${c.env.APP_URL || 'https://heirloom.blue'}/q/${token}`;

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

// POST /api/asks — create an ask and get its link
asksRoutes.post('/', requireAuth, async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => ({}));
  const question = clean(body.question, MAX_QUESTION);
  const toName = clean(body.toName, MAX_NAME);
  if (!question || !toName) {
    return c.json({ error: 'A question and a name are required' }, 400);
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
  ).bind(id, token, userId, await seal(c.env, question), await seal(c.env, toName)).run();

  return c.json({ ask: { id, token, url: askUrl(c, token), question, toName } }, 201);
});

// GET /api/asks — the caller's asks, newest first
asksRoutes.get('/', requireAuth, async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT a.id, a.token, a.question, a.to_name, a.answered_at, a.created_at,
            (SELECT COUNT(*) FROM ask_replies r WHERE r.ask_id = a.id) AS replies
     FROM asks a
     WHERE a.user_id = ? AND a.revoked_at IS NULL
     ORDER BY a.created_at DESC
     LIMIT 100`,
  ).bind(c.get('userId')).all<{
    id: string; token: string; question: string; to_name: string;
    answered_at: string | null; created_at: string; replies: number;
  }>();

  return c.json({
    asks: await Promise.all(rows.results.map(async (r) => ({
      id: r.id,
      url: askUrl(c, r.token),
      question: await open(c.env, r.question),
      toName: await open(c.env, r.to_name),
      answeredAt: r.answered_at,
      createdAt: r.created_at,
      replies: r.replies,
    }))),
  });
});

// DELETE /api/asks/:id — revoke the link and remove the recording
asksRoutes.delete('/:id', requireAuth, async (c) => {
  const ask = await c.env.DB.prepare(
    `SELECT id, audio_key FROM asks WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
  ).bind(c.req.param('id'), c.get('userId')).first<{ id: string; audio_key: string | null }>();
  if (!ask) return c.json({ error: 'Not found' }, 404);

  await c.env.DB.prepare(`UPDATE asks SET revoked_at = datetime('now') WHERE id = ?`).bind(ask.id).run();
  if (ask.audio_key) await c.env.STORAGE.delete(ask.audio_key);
  return c.json({ success: true });
});

// ============================================================================
// LINK SIDE — no account
// ============================================================================

// GET /api/asks/public/:token — the ask, its answer, its replies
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

  // The link is the key to this page, so nothing between here and the reader
  // may keep a copy.
  c.header('Cache-Control', 'no-store');
  return c.json({
    question: await open(c.env, ask.question),
    toName: await open(c.env, ask.to_name),
    fromName: asker?.first_name ?? 'Your family',
    answeredAt: ask.answered_at,
    answerText: await open(c.env, ask.answer_text),
    hasAudio: !!ask.audio_key,
    replies: await Promise.all(replies.map(async (r) => ({
      name: await open(c.env, r.name),
      body: await open(c.env, r.body),
      createdAt: r.created_at,
    }))),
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

  if (contentType.startsWith('audio/')) {
    // Refuse on the declared size before reading, then again on what arrived:
    // Content-Length is the client's word, not a measurement.
    if (Number(c.req.header('Content-Length') || 0) > MAX_AUDIO_BYTES) {
      return c.json({ error: 'That recording is too long' }, 413);
    }
    const bytes = await c.req.arrayBuffer();
    if (bytes.byteLength === 0) return c.json({ error: 'The recording was empty' }, 400);
    if (bytes.byteLength > MAX_AUDIO_BYTES) return c.json({ error: 'That recording is too long' }, 413);
    audioKey = `asks/${ask.id}`;
    await c.env.STORAGE.put(audioKey, await sealBytes(c.env, bytes));
  } else {
    const body = await c.req.json().catch(() => ({}));
    answerText = clean(body.text, MAX_ANSWER_TEXT);
    if (!answerText) return c.json({ error: 'An answer is required' }, 400);
  }

  // The WHERE guards the race between two people answering the same link.
  const claimed = await c.env.DB.prepare(
    `UPDATE asks SET answer_text = ?, audio_key = ?, audio_type = ?, answered_at = datetime('now')
     WHERE id = ? AND answered_at IS NULL`,
  ).bind(answerText ? await seal(c.env, answerText) : null, audioKey, audioKey ? contentType : null, ask.id).run();
  if (!claimed.meta.changes) return c.json({ error: 'This question has already been answered' }, 409);

  // Telling the asker is the return trip of the loop, but the answer is
  // already safe — a mail failure must not fail the relative's request.
  try {
    const asker = await c.env.DB.prepare(`SELECT email, first_name FROM users WHERE id = ?`)
      .bind(ask.user_id).first<{ email: string; first_name: string }>();
    if (asker?.email) {
      const mail = askAnsweredEmail(
        asker.first_name,
        await open(c.env, ask.to_name),
        await open(c.env, ask.question),
        askUrl(c, ask.token),
        `${c.env.APP_URL || 'https://heirloom.blue'}/ask`,
      );
      await sendEmail(c.env, { from: 'Heirloom <noreply@heirloom.blue>', to: asker.email, ...mail }, 'ask_answered');
    }
  } catch (err) {
    console.error('ask answered email failed:', err);
  }

  return c.json({ success: true }, 201);
});

// GET /api/asks/public/:token/audio — the recording, with Range for <audio>
asksRoutes.get('/public/:token/audio', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask?.audio_key) return c.json({ error: 'Not found' }, 404);

  const object = await c.env.STORAGE.get(ask.audio_key);
  if (!object) return c.json({ error: 'Not found' }, 404);
  // The recording is sealed as one piece, so it is opened whole and any Range
  // is cut from the plaintext. Bounded by MAX_AUDIO_BYTES.
  // ponytail: whole-file decrypt per request; chunked sealing if recordings grow.
  const audio = new Uint8Array(await openBytes(c.env, new Uint8Array(await object.arrayBuffer())));

  const headers = new Headers({
    'Content-Type': ask.audio_type || 'audio/webm',
    'Accept-Ranges': 'bytes',
    // The link can be revoked, and the bytes are private: no shared caches.
    'Cache-Control': 'private, no-store',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });

  const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header('Range') || '');
  if (range && (range[1] || range[2])) {
    const size = audio.length;
    // "bytes=-N" is the last N bytes; otherwise start-end with an open end allowed.
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(audio.slice(start, end + 1), { status: 206, headers });
  }
  headers.set('Content-Length', String(audio.length));
  return new Response(audio, { headers });
});

// POST /api/asks/public/:token/replies — the family answers back
asksRoutes.post('/public/:token/replies', async (c) => {
  const ask = await liveAsk(c, c.req.param('token'));
  if (!ask) return c.json({ error: 'Not found' }, 404);
  if (!ask.answered_at) return c.json({ error: 'There is nothing to reply to yet' }, 409);

  const body = await c.req.json().catch(() => ({}));
  const name = clean(body.name, MAX_NAME);
  const text = clean(body.body, MAX_REPLY);
  if (!name || !text) return c.json({ error: 'Your name and a few words are required' }, 400);

  const count = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ask_replies WHERE ask_id = ?`)
    .bind(ask.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_REPLIES_PER_ASK) {
    return c.json({ error: 'This answer has all the replies it can hold' }, 409);
  }

  await c.env.DB.prepare(`INSERT INTO ask_replies (id, ask_id, name, body) VALUES (?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), ask.id, await seal(c.env, name), await seal(c.env, text)).run();
  return c.json({ success: true }, 201);
});
