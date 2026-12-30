/**
 * The Ask loop, end to end through the real handlers (docs/ASK_LOOP_SPEC.md).
 *
 * The loop is end-to-end encrypted, so these tests play both roles: they seal
 * and open with the browser's own code (frontend/src/lib/askCrypto) and drive
 * the worker with what that produces. That proves the two halves agree, and
 * lets the tests assert the property that matters most: nothing readable ever
 * reaches the server, and the server refuses readable text if it is sent.
 *
 * The public half runs with no account, so its guards are tested too: an ask
 * is answered once, a revoked link is dead, replies wait for an answer, and
 * one member cannot revoke another's ask.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { applyMigrations } from './helpers/migrate';
import { sendPushToUser } from '../routes/push-notifications';
import { askNudgeCandidates } from '../crons/ask-nudge';
import { isAskKey, newAskKey, openBytes, openText, sealBytes, sealText } from '../../../frontend/src/lib/askCrypto';

const API = 'http://localhost';

async function registerUser(): Promise<string> {
  const res = await SELF.fetch(`${API}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `ask-${Date.now()}-${Math.random().toString(36).slice(2)}@heirloom.test`,
      password: 'ValidPassword123!',
      firstName: 'Thandi',
      lastName: 'Test',
      acceptedTerms: true,
    }),
  });
  expect(res.status).toBeLessThan(300);
  const body = (await res.json()) as any;
  return body.token ?? body.accessToken;
}

const authed = (token: string) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
const json = { 'Content-Type': 'application/json' };

async function createAsk(token: string): Promise<{ id: string; token: string; key: string }> {
  const key = newAskKey();
  const res = await SELF.fetch(`${API}/api/asks`, {
    method: 'POST',
    headers: authed(token),
    body: JSON.stringify({
      question: await sealText(key, 'What was your first job?'),
      toName: await sealText(key, 'Gogo'),
    }),
  });
  expect(res.status).toBe(201);
  return { ...((await res.json()) as any).ask, key };
}

const pub = (token: string, path = '') => `${API}/api/asks/public/${token}${path}`;

describe('ask crypto', () => {
  it('opens what it seals, and nothing else does', async () => {
    const key = newAskKey();
    expect(isAskKey(key)).toBe(true);
    const sealed = await sealText(key, 'umama wami');
    expect(sealed).not.toContain('umama');
    expect(await openText(key, sealed)).toBe('umama wami');
    await expect(openText(newAskKey(), sealed)).rejects.toThrow();
    // Same words, fresh iv: two sealings never match.
    expect(await sealText(key, 'umama wami')).not.toBe(sealed);
    // A flipped byte is caught, not decrypted to garbage.
    const bytes = await sealBytes(key, new Uint8Array([1, 2, 3]));
    bytes[bytes.length - 1] ^= 1;
    await expect(openBytes(key, bytes)).rejects.toThrow();
  });
});

describe('the Ask loop', () => {
  let user: string;

  beforeAll(async () => {
    await applyMigrations(env.DB!);
    user = await registerUser();
  });

  it('refuses to create an ask without a session', async () => {
    const key = newAskKey();
    const res = await SELF.fetch(`${API}/api/asks`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ question: await sealText(key, 'q'), toName: await sealText(key, 'n') }),
    });
    expect(res.status).toBe(401);
  });

  it('refuses readable text everywhere it takes content', async () => {
    const plainAsk = await SELF.fetch(`${API}/api/asks`, {
      method: 'POST',
      headers: authed(user),
      body: JSON.stringify({ question: 'What was your first job?', toName: 'Gogo' }),
    });
    expect(plainAsk.status).toBe(400);

    const ask = await createAsk(user);
    const plainAnswer = await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST', headers: json, body: JSON.stringify({ text: 'I sold newspapers.' }),
    });
    expect(plainAnswer.status).toBe(400);

    await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST', headers: json, body: JSON.stringify({ text: await sealText(ask.key, 'I sold newspapers.') }),
    });
    const plainReply = await SELF.fetch(pub(ask.token, '/replies'), {
      method: 'POST', headers: json, body: JSON.stringify({ name: 'Sipho', body: 'hello' }),
    });
    expect(plainReply.status).toBe(400);
  });

  it('runs the whole loop with a spoken answer, and the server never sees a word', async () => {
    const ask = await createAsk(user);

    // The relative opens the link with no account and decrypts with the #key.
    const before = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(before.fromName).toBe('Thandi');
    expect(before.answeredAt).toBeNull();
    expect(await openText(ask.key, before.question)).toBe('What was your first job?');
    expect(await openText(ask.key, before.toName)).toBe('Gogo');

    // A reply has nothing to attach to yet.
    const early = await SELF.fetch(pub(ask.token, '/replies'), {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ name: await sealText(ask.key, 'Sipho'), body: await sealText(ask.key, 'hello') }),
    });
    expect(early.status).toBe(409);

    const audio = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const sealedAudio = await sealBytes(ask.key, audio);
    const answer = await SELF.fetch(pub(ask.token, `/answer?type=${encodeURIComponent('audio/webm')}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: sealedAudio,
    });
    expect(answer.status).toBe(201);

    // Answered once. A second voice does not overwrite the first.
    const again = await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ text: await sealText(ask.key, 'someone else') }),
    });
    expect(again.status).toBe(409);

    // The family listens: the server hands back the sealed bytes untouched...
    const got = await SELF.fetch(pub(ask.token, '/audio'));
    expect(got.status).toBe(200);
    expect(got.headers.get('Content-Type')).toBe('application/octet-stream');
    const gotBytes = new Uint8Array(await got.arrayBuffer());
    expect(gotBytes).toEqual(sealedAudio);
    // ...and only the key in the link turns them back into the recording.
    expect(new Uint8Array(await openBytes(ask.key, gotBytes))).toEqual(audio);
    await expect(openBytes(newAskKey(), gotBytes)).rejects.toThrow();

    // ...and replies.
    const reply = await SELF.fetch(pub(ask.token, '/replies'), {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        name: await sealText(ask.key, 'Sipho'),
        body: await sealText(ask.key, 'I never knew that.'),
      }),
    });
    expect(reply.status).toBe(201);

    const after = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(after.hasAudio).toBe(true);
    expect(after.audioType).toBe('audio/webm');
    expect(after.answeredAt).toBeTruthy();
    expect(after.replies).toHaveLength(1);
    expect(await openText(ask.key, after.replies[0].name)).toBe('Sipho');
    expect(await openText(ask.key, after.replies[0].body)).toBe('I never knew that.');

    // Nothing readable is held anywhere: not in D1, not in R2, not on the wire.
    const row = JSON.stringify(await env.DB!.prepare(`SELECT * FROM asks WHERE id = ?`).bind(ask.id).first());
    const replyRow = JSON.stringify(await env.DB!.prepare(`SELECT * FROM ask_replies WHERE ask_id = ?`).bind(ask.id).first());
    const wire = JSON.stringify(after);
    for (const held of [row, replyRow, wire]) {
      for (const secret of ['first job', 'Gogo', 'Sipho', 'never knew', ask.key]) {
        expect(held).not.toContain(secret);
      }
    }
    const stored = new Uint8Array(await (await env.STORAGE!.get(`asks/${ask.id}`))!.arrayBuffer());
    expect(stored).toEqual(sealedAudio);
    expect(stored.length).toBe(12 + audio.length + 16); // iv + ciphertext + GCM tag

    // The asker's list carries the same sealed fields for their device to open.
    const mine = (await (await SELF.fetch(`${API}/api/asks`, { headers: authed(user) })).json()) as any;
    const listed = mine.asks.find((a: any) => a.id === ask.id);
    expect(listed.replies).toBe(1);
    expect(listed.token).toBe(ask.token);
    expect(await openText(ask.key, listed.toName)).toBe('Gogo');
  });

  it('accepts a typed answer', async () => {
    const ask = await createAsk(user);
    const res = await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ text: await sealText(ask.key, 'I sold newspapers.') }),
    });
    expect(res.status).toBe(201);
    const view = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(view.hasAudio).toBe(false);
    expect(await openText(ask.key, view.answerText)).toBe('I sold newspapers.');
  });

  it('tells the asker by push when they have a device, and queues none when they do not', async () => {
    const queued = async () =>
      (await env.DB!.prepare(`SELECT title, body, data FROM push_notification_queue WHERE title = 'Your question has been answered'`).all<any>()).results;
    const answer = async (token: string, key: string) =>
      SELF.fetch(pub(token, '/answer'), { method: 'POST', headers: json, body: JSON.stringify({ text: await sealText(key, 'Peaches.') }) });

    const before = (await queued()).length;
    const noDevice = await createAsk(user);
    expect((await answer(noDevice.token, noDevice.key)).status).toBe(201);
    expect((await queued()).length).toBe(before);

    const owner = await env.DB!.prepare(`SELECT user_id FROM asks WHERE id = ?`).bind(noDevice.id).first<{ user_id: string }>();
    await env.DB!.prepare(
      `INSERT INTO device_tokens (id, user_id, token, platform, created_at, updated_at) VALUES ('dt-ask', ?, 'tok', 'ios', datetime('now'), datetime('now'))`,
    ).bind(owner!.user_id).run();
    const withDevice = await createAsk(user);
    expect((await answer(withDevice.token, withDevice.key)).status).toBe(201);
    const rows = await queued();
    expect(rows.length).toBe(before + 1);
    // The notice carries no content: the server has none to give.
    expect(rows[rows.length - 1].body).not.toContain('Peaches');
    expect(JSON.parse(rows[rows.length - 1].data).route).toBe('/ask');
    await env.DB!.prepare(`DELETE FROM device_tokens WHERE id = 'dt-ask'`).run();

    // A device on a platform this deployment cannot reach is not a push:
    // nothing is queued, so the email fallback runs.
    await env.DB!.prepare(
      `INSERT INTO device_tokens (id, user_id, token, platform, created_at, updated_at) VALUES ('dt-ask-a', ?, 'tok-a', 'android', datetime('now'), datetime('now'))`,
    ).bind(owner!.user_id).run();
    const unreachable = await createAsk(user);
    expect((await answer(unreachable.token, unreachable.key)).status).toBe(201);
    expect((await queued()).length).toBe(before + 1);
    await env.DB!.prepare(`DELETE FROM device_tokens WHERE id = 'dt-ask-a'`).run();
  });

  it('counts a browser as told, but not as the app, so the mail still goes', async () => {
    const ask = await createAsk(user);
    const owner = (await env.DB!.prepare(`SELECT user_id FROM asks WHERE id = ?`).bind(ask.id).first<{ user_id: string }>())!.user_id;
    await env.DB!.prepare(
      `INSERT INTO device_tokens (id, user_id, token, platform, created_at, updated_at) VALUES ('dt-ask-w', ?, '{}', 'web', datetime('now'), datetime('now'))`,
    ).bind(owner).run();
    const told = await sendPushToUser({ ...env, DB: env.DB, VAPID_PRIVATE_KEY: 'test-only' }, owner, { title: 't', body: 'b' });
    expect(told).toMatchObject({ success: true, sentCount: 1, apps: 0 });
    await env.DB!.prepare(`DELETE FROM device_tokens WHERE id = 'dt-ask-w'`).run();
  });

  it('has a public push key a browser will accept', async () => {
    // It once lost its first byte, and every browser refused to subscribe.
    const b64 = (env as any).VAPID_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/');
    const raw = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
    expect(raw.length).toBe(65);
    await crypto.subtle.importKey('raw', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  });

  it('accepts only real-looking device tokens and moves a phone to its latest member', async () => {
    const reg = (who: string, token: string) => SELF.fetch(`${API}/api/push/register`, {
      method: 'POST', headers: authed(who), body: JSON.stringify({ token, platform: 'ios' }),
    });
    expect((await reg(user, '../../x?y')).status).toBe(400);
    const phone = 'ab'.repeat(32);
    expect((await reg(user, phone)).status).toBe(200);
    const next = await registerUser();
    expect((await reg(next, phone)).status).toBe(200);
    const rows = await env.DB!.prepare(`SELECT is_active FROM device_tokens WHERE token = ? ORDER BY is_active`).bind(phone).all<{ is_active: number }>();
    expect(rows.results.map((r) => r.is_active)).toEqual([0, 1]);
    await env.DB!.prepare(`DELETE FROM device_tokens WHERE token = ?`).bind(phone).run();
  });

  it('rejects a recording with no type or no content', async () => {
    const ask = await createAsk(user);
    const noType = await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: await sealBytes(ask.key, new Uint8Array([1, 2, 3])),
    });
    expect(noType.status).toBe(400);
    const empty = await SELF.fetch(pub(ask.token, '/answer?type=audio%2Fmp4'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(28),
    });
    expect(empty.status).toBe(400);
  });

  it('only lets the asker revoke, and revoking kills the link and the audio', async () => {
    const ask = await createAsk(user);
    await SELF.fetch(pub(ask.token, '/answer?type=audio%2Fmp4'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: await sealBytes(ask.key, new Uint8Array([9, 9, 9])),
    });

    const stranger = await registerUser();
    const denied = await SELF.fetch(`${API}/api/asks/${ask.id}`, { method: 'DELETE', headers: authed(stranger) });
    expect(denied.status).toBe(404);
    expect((await SELF.fetch(pub(ask.token))).status).toBe(200);

    const revoked = await SELF.fetch(`${API}/api/asks/${ask.id}`, { method: 'DELETE', headers: authed(user) });
    expect(revoked.status).toBe(200);
    expect((await SELF.fetch(pub(ask.token))).status).toBe(404);
    expect((await SELF.fetch(pub(ask.token, '/audio'))).status).toBe(404);
    expect(await env.STORAGE!.get(`asks/${ask.id}`)).toBeNull();
    // Removed means erased, not hidden.
    const left = await env.DB!.prepare(`SELECT question, to_name, answer_text, audio_key FROM asks WHERE id = ?`).bind(ask.id).first();
    expect(left).toEqual({ question: '', to_name: '', answer_text: null, audio_key: null });
  });

  it('404s an unknown link', async () => {
    expect((await SELF.fetch(pub('nope'))).status).toBe(404);
  });
});

describe('the short signup', () => {
  it('needs a first name only', async () => {
    const res = await SELF.fetch(`${API}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `short-${Date.now()}@heirloom.test`, password: 'ValidPassword123!', firstName: 'Thandi', lastName: ' ', acceptedTerms: true, source: 'home' }),
    });
    expect(res.status).toBeLessThan(300);
    const row = await env.DB!.prepare(`SELECT last_name, signup_source FROM users WHERE first_name = 'Thandi' AND signup_source = 'home'`).first();
    expect(row).toEqual({ last_name: '', signup_source: 'home' });
  });
});

describe('writing a spoken answer down', () => {
  it('keeps only sealed words, only for the owner, only for a spoken answer', async () => {
    const member = await registerUser();
    const put = (who: string, id: string, text: unknown) => SELF.fetch(`${API}/api/asks/${id}/transcript`, {
      method: 'PUT', headers: authed(who), body: JSON.stringify({ text }),
    });
    const typed = await createAsk(member);
    await SELF.fetch(pub(typed.token, '/answer'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: await sealText(typed.key, 'typed') }),
    });
    expect((await put(member, typed.id, await sealText(typed.key, 'words'))).status).toBe(409);

    const ask = await createAsk(member);
    await SELF.fetch(pub(ask.token, '/answer?type=audio%2Fmp4'), {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
      body: await sealBytes(ask.key, new Uint8Array([1, 2, 3])),
    });
    expect((await put(member, ask.id, 'We ate samp and beans.')).status).toBe(400); // readable text refused
    expect((await put(await registerUser(), ask.id, await sealText(ask.key, 'x'))).status).toBe(404);
    expect((await put(member, ask.id, await sealText(ask.key, 'We ate samp and beans.'))).status).toBe(200);

    const open = (await (await SELF.fetch(pub(ask.token))).json()) as { transcript: string };
    expect(await openText(ask.key, open.transcript)).toBe('We ate samp and beans.');
    const list = (await (await SELF.fetch(`${API}/api/asks`, { headers: authed(member) })).json()) as
      { asks: { id: string; hasAudio: boolean; transcript: string | null }[] };
    expect(list.asks.find((a) => a.id === ask.id)).toMatchObject({ hasAudio: true, transcript: open.transcript });

    expect((await put(member, ask.id, null)).status).toBe(200);
    expect(((await (await SELF.fetch(pub(ask.token))).json()) as { transcript: null }).transcript).toBeNull();
  });
});

describe('the gift demand test and the loop numbers', () => {
  it('records interest and reports the loop to an admin only', async () => {
    const want = (body: unknown) => SELF.fetch(`${API}/api/asks/gift-interest`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    expect((await want({ email: 'not-an-email' })).status).toBe(400);
    expect((await want({})).status).toBe(201);
    expect((await want({ email: 'Thandi@Example.com', ref: 'fb' })).status).toBe(201);

    expect((await SELF.fetch(`${API}/api/admin/analytics/ask-loop`)).status).toBe(401);
    await env.KV!.put('admin:session:test-admin', JSON.stringify({ adminId: 'a', role: 'ADMIN' }));
    const res = await SELF.fetch(`${API}/api/admin/analytics/ask-loop`, { headers: { Authorization: 'Bearer test-admin' } });
    expect(res.status).toBe(200);
    const m = (await res.json()) as any;
    expect(m.gift).toMatchObject({ wanted: 2, emails: 1 });
    expect(m.loop.asks).toBeGreaterThan(0);
    expect(m.loop.answered).toBeGreaterThan(0);
    expect(m.loop.answered).toBeLessThanOrEqual(m.loop.asks);
  });
});

describe('deleting an account', () => {
  it('erases the member, their asks, replies and recordings, and kills the links', async () => {
    const member = await registerUser();
    const ask = await createAsk(member);
    await SELF.fetch(pub(ask.token, '/answer?type=audio%2Fmp4'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: await sealBytes(ask.key, new Uint8Array([7, 7, 7])),
    });
    expect(await env.STORAGE!.get(`asks/${ask.id}`)).not.toBeNull();

    const del = (password: string) => SELF.fetch(`${API}/api/settings/account`, {
      method: 'DELETE', headers: authed(member), body: JSON.stringify({ password, confirmation: 'DELETE' }),
    });
    expect((await del('wrong-password')).status).toBe(401);
    expect((await del('ValidPassword123!')).status).toBe(200);

    expect(await env.DB!.prepare(`SELECT id FROM asks WHERE id = ?`).bind(ask.id).first()).toBeNull();
    expect(await env.STORAGE!.get(`asks/${ask.id}`)).toBeNull();
    expect((await SELF.fetch(pub(ask.token))).status).toBe(404);
  });
});

describe('the weekly question', () => {
  const seed = async (id: string, opts: { verified?: boolean; askAgeDays: number | null; optedOut?: boolean; nudgedDaysAgo?: number }) => {
    await env.DB!.prepare(
      `INSERT INTO users (id, email, password_hash, first_name, last_name, email_verified) VALUES (?, ?, 'x', 'N', 'T', ?)`,
    ).bind(id, `${id}@heirloom.test`, opts.verified === false ? 0 : 1).run();
    if (opts.askAgeDays != null) {
      await env.DB!.prepare(
        `INSERT INTO asks (id, token, user_id, question, to_name, created_at) VALUES (?, ?, ?, 'x', 'x', datetime('now', ?))`,
      ).bind(`ask-${id}`, `tok-${id}`, id, `-${opts.askAgeDays} days`).run();
    }
    if (opts.optedOut) {
      await env.DB!.prepare(
        `INSERT INTO email_preferences (id, user_id, content_prompts, created_at, updated_at) VALUES (?, ?, 0, datetime('now'), datetime('now'))`,
      ).bind(`ep-${id}`, id).run();
    }
    if (opts.nudgedDaysAgo != null) {
      await env.DB!.prepare(`INSERT INTO ask_nudges (user_id, sent_at) VALUES (?, datetime('now', ?))`)
        .bind(id, `-${opts.nudgedDaysAgo} days`).run();
    }
  };

  it('goes only to verified members who asked before, not this week, and have not opted out', async () => {
    await applyMigrations(env.DB!);
    await seed('n-due', { askAgeDays: 8 });
    await seed('n-due-again', { askAgeDays: 20, nudgedDaysAgo: 7 });
    await seed('n-recent-ask', { askAgeDays: 2 });
    await seed('n-never-asked', { askAgeDays: null });
    await seed('n-opted-out', { askAgeDays: 8, optedOut: true });
    await seed('n-unverified', { askAgeDays: 8, verified: false });
    await seed('n-just-nudged', { askAgeDays: 8, nudgedDaysAgo: 1 });

    const ids = (await askNudgeCandidates(env as any)).map((c) => c.id).filter((id) => id.startsWith('n-')).sort();
    expect(ids).toEqual(['n-due', 'n-due-again']);
  });
});
