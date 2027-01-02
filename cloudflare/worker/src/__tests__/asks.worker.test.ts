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
import { deleteAskAudio } from '../lib/askAudio';
import { MAX_ACCOUNT_AUDIO_BYTES } from '../routes/asks';
import { runBackup, restoreTable } from '../crons/backup';
import { isAskKey, newAskKey, openBytes, openText, sealBytes, sealText, hashOf } from '../../../frontend/src/lib/askCrypto';
import { pageProof, seenAs } from '../../../frontend/src/lib/herPage';

const API = 'http://localhost';

async function registerUser(ip = '192.0.2.1'): Promise<string> {
  const res = await SELF.fetch(`${API}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify({
      email: `ask-${Date.now()}-${Math.random().toString(36).slice(2)}@heirloom.test`,
      password: 'ValidPassword123!',
      firstName: 'Maya',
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
      toName: await sealText(key, 'Grandma Rose'),
    }),
  });
  expect(res.status).toBe(201);
  return { ...((await res.json()) as any).ask, key };
}

const pub = (token: string, path = '') => `${API}/api/asks/public/${token}${path}`;

/** The recordings of answers held for one ask. Each has a name of its own. */
const answers = async (id: string) => (await env.STORAGE!.list({ prefix: `asks/${id}/answer/` })).objects;

describe('ask crypto', () => {
  it('opens what it seals, and nothing else does', async () => {
    const key = newAskKey();
    expect(isAskKey(key)).toBe(true);
    const sealed = await sealText(key, 'my grandmother');
    expect(sealed).not.toContain('grandmother');
    expect(await openText(key, sealed)).toBe('my grandmother');
    await expect(openText(newAskKey(), sealed)).rejects.toThrow();
    // Same words, fresh iv: two sealings never match.
    expect(await sealText(key, 'my grandmother')).not.toBe(sealed);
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
      body: JSON.stringify({ question: 'What was your first job?', toName: 'Grandma Rose' }),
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
      method: 'POST', headers: json, body: JSON.stringify({ name: 'Sam', body: 'hello' }),
    });
    expect(plainReply.status).toBe(400);
  });

  it('runs the whole loop with a spoken answer, and the server never sees a word', async () => {
    const ask = await createAsk(user);

    // The relative opens the link with no account and decrypts with the #key.
    const before = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(before.fromName).toBe('Maya');
    expect(before.answeredAt).toBeNull();
    expect(await openText(ask.key, before.question)).toBe('What was your first job?');
    expect(await openText(ask.key, before.toName)).toBe('Grandma Rose');

    // A reply has nothing to attach to yet.
    const early = await SELF.fetch(pub(ask.token, '/replies'), {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ name: await sealText(ask.key, 'Sam'), body: await sealText(ask.key, 'hello') }),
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
        name: await sealText(ask.key, 'Sam'),
        body: await sealText(ask.key, 'I never knew that.'),
      }),
    });
    expect(reply.status).toBe(201);

    const after = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(after.hasAudio).toBe(true);
    expect(after.audioType).toBe('audio/webm');
    expect(after.answeredAt).toBeTruthy();
    expect(after.replies).toHaveLength(1);
    expect(await openText(ask.key, after.replies[0].name)).toBe('Sam');
    expect(await openText(ask.key, after.replies[0].body)).toBe('I never knew that.');

    // Nothing readable is held anywhere: not in D1, not in R2, not on the wire.
    const row = JSON.stringify(await env.DB!.prepare(`SELECT * FROM asks WHERE id = ?`).bind(ask.id).first());
    const replyRow = JSON.stringify(await env.DB!.prepare(`SELECT * FROM ask_replies WHERE ask_id = ?`).bind(ask.id).first());
    const wire = JSON.stringify(after);
    for (const held of [row, replyRow, wire]) {
      for (const secret of ['first job', 'Grandma Rose', 'Sam', 'never knew', ask.key]) {
        expect(held).not.toContain(secret);
      }
    }
    const stored = new Uint8Array(await (await env.STORAGE!.get((await answers(ask.id))[0].key))!.arrayBuffer());
    expect(stored).toEqual(sealedAudio);
    expect(stored.length).toBe(12 + audio.length + 16); // iv + ciphertext + GCM tag

    // The asker's list carries the same sealed fields for their device to open.
    const mine = (await (await SELF.fetch(`${API}/api/asks`, { headers: authed(user) })).json()) as any;
    const listed = mine.asks.find((a: any) => a.id === ask.id);
    expect(listed.replies).toBe(1);
    expect(listed.token).toBe(ask.token);
    expect(await openText(ask.key, listed.toName)).toBe('Grandma Rose');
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
    expect(await answers(ask.id)).toHaveLength(0);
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
      body: JSON.stringify({ email: `short-${Date.now()}@heirloom.test`, password: 'ValidPassword123!', firstName: 'Maya', lastName: ' ', acceptedTerms: true, source: 'home' }),
    });
    expect(res.status).toBeLessThan(300);
    const row = await env.DB!.prepare(`SELECT last_name, signup_source FROM users WHERE first_name = 'Maya' AND signup_source = 'home'`).first();
    expect(row).toEqual({ last_name: '', signup_source: 'home' });
  });
});

describe('voice both ways', () => {
  // Its own address: the public writes are limited to 20 a minute per caller.
  const ip = { 'cf-connecting-ip': '192.0.2.7' };
  const octet = { 'Content-Type': 'application/octet-stream', ...ip };
  const json = { 'Content-Type': 'application/json', ...ip };
  const shapeOf = (key: string) => sealText(key, '0123456789abcdef'.repeat(4));
  const q = (o: Record<string, string>) => `?${new URLSearchParams(o)}`;
  let user: string;
  beforeAll(async () => { await applyMigrations(env.DB!); user = await registerUser(); });

  it('refuses a recording once one account holds the ceiling, says so plainly, and never stops words', async () => {
    const member = await registerUser('192.0.2.50');
    const octet = { 'Content-Type': 'application/octet-stream', 'cf-connecting-ip': '192.0.2.51' }; // its own address: the public limit is per address
    const json = { 'Content-Type': 'application/json', 'cf-connecting-ip': '192.0.2.51' };
    const full = await createAsk(member);
    const ask = await createAsk(member);
    const said = await sealBytes(ask.key, new Uint8Array([1, 1, 1]));
    const put = () => SELF.fetch(`${API}/api/asks/${ask.id}/question${q({ type: 'audio/mp4' })}`, { method: 'PUT', headers: { ...authed(member), ...octet }, body: said });
    const hold = (n: number) => env.DB!.prepare(`UPDATE asks SET audio_bytes = ? WHERE id = ?`).bind(n, full.id).run();

    await hold(MAX_ACCOUNT_AUDIO_BYTES - 1);
    expect((await put()).status).toBe(200); // under the ceiling: kept, and its size counted
    expect((await env.DB!.prepare(`SELECT question_audio_bytes n FROM asks WHERE id = ?`).bind(ask.id).first<{ n: number }>())!.n).toBe(said.byteLength);

    const refused = await put(); // now over it
    expect(refused.status).toBe(507);
    expect(((await refused.json()) as any).error).toMatch(/Nothing has been lost/);
    const spoken = await SELF.fetch(pub(ask.token, `/answer${q({ type: 'audio/mp4' })}`), { method: 'POST', headers: octet, body: said });
    expect(spoken.status).toBe(507);
    // Another family is untouched, and a typed answer is never refused.
    const other = await createAsk(user);
    expect((await SELF.fetch(`${API}/api/asks/${other.id}/question${q({ type: 'audio/mp4' })}`, { method: 'PUT', headers: { ...authed(user), ...octet }, body: await sealBytes(other.key, new Uint8Array([2])) })).status).toBe(200);
    expect((await SELF.fetch(pub(ask.token, '/answer'), { method: 'POST', headers: json, body: JSON.stringify({ text: await sealText(ask.key, 'Typed.') }) })).status).toBe(201);
    // Removing a question gives its room back.
    await SELF.fetch(`${API}/api/asks/${full.id}`, { method: 'DELETE', headers: authed(member) });
    const again = await createAsk(member);
    expect((await SELF.fetch(`${API}/api/asks/${again.id}/question${q({ type: 'audio/mp4' })}`, { method: 'PUT', headers: { ...authed(member), ...octet }, body: await sealBytes(again.key, new Uint8Array([3])) })).status).toBe(200);
  });

  it('carries a spoken question, answer and reply, sealed, and removes every one of them', async () => {
    const ask = await createAsk(user);
    const said = await sealBytes(ask.key, new Uint8Array([1, 1, 1]));
    const put = (who: string) => SELF.fetch(`${API}/api/asks/${ask.id}/question${q({ type: 'audio/mp4' })}`, {
      method: 'PUT', headers: { ...authed(who), ...octet }, body: said,
    });
    expect((await put(await registerUser())).status).toBe(404); // not their question
    expect((await put(user)).status).toBe(200);

    let view = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(view).toMatchObject({ hasQuestionAudio: true, questionAudioType: 'audio/mp4', questionShape: null });
    const heard = await (await SELF.fetch(pub(ask.token, '/audio/question'))).arrayBuffer();
    expect(new Uint8Array(await openBytes(ask.key, heard))).toEqual(new Uint8Array([1, 1, 1]));

    const shape = await shapeOf(ask.key);
    expect((await SELF.fetch(pub(ask.token, `/answer${q({ type: 'audio/mp4', shape })}`), {
      method: 'POST', headers: octet, body: await sealBytes(ask.key, new Uint8Array([2, 2])),
    })).status).toBe(201);
    expect((await put(user)).status).toBe(409); // the question cannot change under an answer

    const name = await sealText(ask.key, 'Sam');
    const nameless = await SELF.fetch(pub(ask.token, `/replies${q({ type: 'audio/mp4' })}`), {
      method: 'POST', headers: octet, body: await sealBytes(ask.key, new Uint8Array([3])),
    });
    expect(nameless.status).toBe(400);
    // A readable shape is dropped, and the voice is still kept.
    const replied = await SELF.fetch(pub(ask.token, `/replies${q({ type: 'audio/mp4', name, shape: 'plain' })}`), {
      method: 'POST', headers: octet, body: await sealBytes(ask.key, new Uint8Array([3])),
    });
    expect(replied.status).toBe(201);
    const { id } = (await replied.json()) as any;

    // An app from before voice replies is not told of one: it could not open the ask.
    expect(((await (await SELF.fetch(pub(ask.token))).json()) as any).replies).toEqual([]);
    view = (await (await SELF.fetch(pub(ask.token, '?v=2'))).json()) as any;
    expect(view.shape).toBe(shape);
    expect(view.replies[0]).toMatchObject({ id, hasAudio: true, body: null, shape: null });
    expect(await openText(ask.key, view.replies[0].name)).toBe('Sam');
    const back = await (await SELF.fetch(pub(ask.token, `/audio/reply/${id}`))).arrayBuffer();
    expect(new Uint8Array(await openBytes(ask.key, back))).toEqual(new Uint8Array([3]));
    // A reply is only reachable through its own question's link.
    const other = await createAsk(user);
    expect((await SELF.fetch(pub(other.token, `/audio/reply/${id}`))).status).toBe(404);

    const mine = (await (await SELF.fetch(`${API}/api/asks`, { headers: authed(user) })).json()) as any;
    expect(mine.asks.find((a: any) => a.id === ask.id)).toMatchObject({ shape, hasQuestionAudio: true });

    const held = async () => (await env.STORAGE!.list({ prefix: `asks/${ask.id}` })).objects.length;
    expect(await held()).toBe(3);
    await SELF.fetch(`${API}/api/asks/${ask.id}`, { method: 'DELETE', headers: authed(user) });
    expect(await held()).toBe(0);
  });

  it('lets the person who answered decline, take it back, and answer after all', async () => {
    const ask = await createAsk(user);
    const post = (path: string, body: unknown = {}) => SELF.fetch(pub(ask.token, path), { method: 'POST', headers: json, body: JSON.stringify(body) });
    const view = async () => (await (await SELF.fetch(pub(ask.token))).json()) as any;
    await SELF.fetch(`${API}/api/asks/${ask.id}/question${q({ type: 'audio/mp4' })}`, {
      method: 'PUT', headers: { ...authed(user), ...octet }, body: await sealBytes(ask.key, new Uint8Array([1])),
    });

    expect((await post('/decline')).status).toBe(200);
    expect(await view()).toMatchObject({ outcome: 'declined', answeredAt: null });

    const undo = newAskKey();
    const sent = await SELF.fetch(pub(ask.token, `/answer${q({ type: 'audio/mp4', undo: await hashOf(undo), justUs: '1' })}`), {
      method: 'POST', headers: octet, body: await sealBytes(ask.key, new Uint8Array([2])),
    });
    expect(sent.status).toBe(201);
    // The same phone sending again is told it worked. Anyone else is told no, and nothing of theirs is left behind.
    const send = async (secret: string) => (await SELF.fetch(pub(ask.token, `/answer${q({ type: 'audio/mp4', undo: await hashOf(secret) })}`), {
      method: 'POST', headers: octet, body: await sealBytes(ask.key, new Uint8Array([9])),
    })).status;
    expect(await send(undo)).toBe(200);
    expect(await send(newAskKey())).toBe(409);
    expect(await answers(ask.id)).toHaveLength(1);
    expect(await view()).toMatchObject({ outcome: null, justUs: true, hasAudio: true });
    expect((await post('/decline')).status).toBe(409);
    // The secret itself is not stored, and nobody else with the link can guess at it.
    expect(JSON.stringify(await env.DB!.prepare(`SELECT * FROM asks WHERE id = ?`).bind(ask.id).first())).not.toContain(undo);
    expect((await post('/take-back', { undo: newAskKey() })).status).toBe(403);
    expect((await post('/take-back')).status).toBe(403);

    await post('/replies', { name: await sealText(ask.key, 'Sam'), body: await sealText(ask.key, 'oh') });
    expect((await post('/take-back', { undo })).status).toBe(200);
    expect(await view()).toMatchObject({ outcome: 'taken_back', answeredAt: null, hasAudio: false, justUs: false, hasQuestionAudio: true, replies: [] });
    expect(await answers(ask.id)).toHaveLength(0);
    expect(await env.STORAGE!.get(`asks/${ask.id}/question`)).not.toBeNull();
    // An answer with no secret can never be taken back by guessing nothing.
    expect((await post('/answer', { text: await sealText(ask.key, 'again') })).status).toBe(201);
    expect((await post('/take-back', { undo })).status).toBe(403);
  });

  it('closing an account removes every voice in it', async () => {
    const ask = await createAsk(user);
    await SELF.fetch(pub(ask.token, `/answer${q({ type: 'audio/mp4' })}`), { method: 'POST', headers: octet, body: await sealBytes(ask.key, new Uint8Array([2])) });
    await SELF.fetch(pub(ask.token, `/replies${q({ type: 'audio/mp4', name: await sealText(ask.key, 'Sam') })}`), { method: 'POST', headers: octet, body: await sealBytes(ask.key, new Uint8Array([3])) });
    await env.STORAGE!.put(`asks/${ask.id}/answer/cut-short`, 'x'); // stored, but no row ever pointed to it
    const owner = (await env.DB!.prepare(`SELECT user_id FROM asks WHERE id = ?`).bind(ask.id).first<{ user_id: string }>())!.user_id;
    await deleteAskAudio(env as any, { userId: owner });
    expect((await env.STORAGE!.list({ prefix: `asks/${ask.id}` })).objects).toHaveLength(0);
  });

  it('tells the asker about a reply once an hour, and never about their own', async () => {
    const owner = await registerUser();
    const ask = await createAsk(owner);
    const uid = (await env.DB!.prepare(`SELECT user_id FROM asks WHERE id = ?`).bind(ask.id).first<{ user_id: string }>())!.user_id;
    await env.DB!.prepare(
      `INSERT INTO device_tokens (id, user_id, token, platform, created_at, updated_at) VALUES ('dt-reply', ?, 'tok-r', 'ios', datetime('now'), datetime('now'))`,
    ).bind(uid).run();
    await SELF.fetch(pub(ask.token, '/answer'), { method: 'POST', headers: json, body: JSON.stringify({ text: await sealText(ask.key, 'Peaches.') }) });
    const reply = async (from = '') => SELF.fetch(pub(ask.token, `/replies${from}`), {
      method: 'POST', headers: json, body: JSON.stringify({ name: await sealText(ask.key, 'Sam'), body: await sealText(ask.key, 'hello') }),
    });
    const told = async () => (await env.DB!.prepare(
      `SELECT COUNT(*) AS n FROM push_notification_queue WHERE user_id = ? AND title = 'Someone answered you back'`).bind(uid).first<{ n: number }>())!.n;
    await reply('?from=asker');
    expect(await told()).toBe(0);
    await env.DB!.prepare(`UPDATE ask_replies SET created_at = datetime('now', '-2 hours') WHERE ask_id = ?`).bind(ask.id).run();
    await reply();
    expect(await told()).toBe(1);
    await reply();
    expect(await told()).toBe(1);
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
    expect((await want({ email: 'Maya@Example.com', ref: 'fb' })).status).toBe(201);

    // The book numbers: one asker with ten answers, two scans of a printed code. Totals only.
    const ten = await registerUser('192.0.2.60');
    const tenId = (await env.DB!.prepare(`SELECT user_id FROM asks WHERE id = ?`).bind((await createAsk(ten)).id).first<{ user_id: string }>())!.user_id;
    await env.DB!.prepare(`UPDATE asks SET answered_at = datetime('now') WHERE user_id = ?`).bind(tenId).run();
    for (let i = 0; i < 9; i++) {
      await env.DB!.prepare(`INSERT INTO asks (id, token, user_id, question, to_name, answered_at) VALUES (?, ?, ?, '', '', datetime('now'))`)
        .bind(crypto.randomUUID(), crypto.randomUUID(), tenId).run();
    }
    const scan = () => SELF.fetch(`${API}/api/metrics/visit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'book', path: '/q/x' }) });
    await scan(); await scan();

    expect((await SELF.fetch(`${API}/api/admin/analytics/ask-loop`)).status).toBe(401);
    await env.KV!.put('admin:session:test-admin', JSON.stringify({ adminId: 'a', role: 'ADMIN' }));
    const res = await SELF.fetch(`${API}/api/admin/analytics/ask-loop`, { headers: { Authorization: 'Bearer test-admin' } });
    expect(res.status).toBe(200);
    const m = (await res.json()) as any;
    expect(m.gift).toMatchObject({ wanted: 2, emails: 1 });
    expect(m.askersAtTen).toBe(1);
    expect(m.codeScans).toBe(2);
    expect(m.signupsFromBook).toBe(0);
    expect(m.bookRequests).toEqual({ n: 0, members: 0 });
    expect(m.loop.asks).toBeGreaterThan(0);
    expect(m.loop.answered).toBeGreaterThan(0);
    expect(m.loop.answered).toBeLessThanOrEqual(m.loop.asks);
  });
});

describe('asking for the printed book', () => {
  it('takes a request from a member with ten answers, charges nothing, and counts it', async () => {
    const want = (token: string | null, body: unknown) => SELF.fetch(`${API}/api/asks/book-request`, {
      method: 'POST', headers: token ? authed(token) : json, body: JSON.stringify(body),
    });
    const good = { relative: 'Grandma Rose', copies: 2, country: '  South   Africa ' };
    expect((await want(null, good)).status).toBe(401);

    // Nine answers are not a book.
    const member = await registerUser('192.0.2.70');
    const userId = (await env.DB!.prepare(`SELECT user_id FROM asks WHERE id = ?`).bind((await createAsk(member)).id).first<{ user_id: string }>())!.user_id;
    for (let i = 0; i < 8; i++) {
      await env.DB!.prepare(`INSERT INTO asks (id, token, user_id, question, to_name) VALUES (?, ?, ?, '', '')`)
        .bind(crypto.randomUUID(), crypto.randomUUID(), userId).run();
    }
    await env.DB!.prepare(`UPDATE asks SET answered_at = datetime('now') WHERE user_id = ?`).bind(userId).run();
    expect((await want(member, good)).status).toBe(409);
    await env.DB!.prepare(`INSERT INTO asks (id, token, user_id, question, to_name, answered_at) VALUES (?, ?, ?, '', '', datetime('now'))`)
      .bind(crypto.randomUUID(), crypto.randomUUID(), userId).run();

    for (const bad of [{ ...good, country: 'x'.repeat(61) }, { ...good, copies: 0 }, { ...good, copies: 1.5 },
      { ...good, copies: '2' }, { ...good, copies: 21 }, { ...good, country: '' }, {}]) {
      expect((await want(member, bad)).status).toBe(400);
    }
    // Ten answers, but nobody who gave them has agreed yet. Then nine, then one kept back, then ten.
    expect((await want(member, good)).status).toBe(409);
    const say = (set: string, n: number) => env.DB!.prepare(`UPDATE asks SET ${set} WHERE id IN (SELECT id FROM asks WHERE user_id = ? LIMIT ${n})`).bind(userId).run();
    await say('print_ok = 1', 9);
    expect((await want(member, good)).status).toBe(409);
    await say('print_ok = 1', 10);
    await say('just_us = 1', 1);
    expect((await want(member, good)).status).toBe(409);
    // Someone who has died: the family chooses, but never what was kept back.
    await say('just_us = 0, closed = 2, print_ok = NULL', 10);
    await say('print_ok = 0', 1);
    expect((await want(member, good)).status).toBe(409);
    await say('print_ok = NULL', 1);
    expect((await want(member, good)).status).toBe(201);
    const row = await env.DB!.prepare(`SELECT * FROM book_requests WHERE user_id = ?`).bind(userId).first<Record<string, unknown>>();
    expect(row).toMatchObject({ copies: 2, country: 'South Africa' });
    // Only what was asked: no address, no card, no amount. A relative's name is not kept even when one is sent.
    expect(Object.keys(row!).sort()).toEqual(['copies', 'country', 'created_at', 'id', 'user_id']);

    // Three a day from one member, then a plain refusal.
    expect((await want(member, good)).status).toBe(201);
    expect((await want(member, good)).status).toBe(201);
    expect((await want(member, good)).status).toBe(429);

    await env.KV!.put('admin:session:test-admin', JSON.stringify({ adminId: 'a', role: 'ADMIN' }));
    const admin = { Authorization: 'Bearer test-admin' };
    const m = (await (await SELF.fetch(`${API}/api/admin/analytics/ask-loop`, { headers: admin })).json()) as any;
    expect(m.bookRequests).toEqual({ n: 3, members: 1 });
    expect((await SELF.fetch(`${API}/api/admin/book-requests`)).status).toBe(401);
    const list = (await (await SELF.fetch(`${API}/api/admin/book-requests`, { headers: admin })).json()) as any;
    expect(list.requests).toHaveLength(3);
    expect(list.requests[0]).toMatchObject({ copies: 2, country: 'South Africa' });
    expect(JSON.stringify(list)).not.toContain('Rose');
    expect(list.requests[0].email).toMatch(/@heirloom\.test$/);
  });
});

describe('her page', () => {
  // Public writes are limited by address. These come from one of their own.
  const ip = { 'cf-connecting-ip': '192.0.2.86' };
  const answer = async (a: { token: string; key: string }, text: string) => expect((await SELF.fetch(pub(a.token, '/answer'), {
    method: 'POST', headers: { ...json, ...ip }, body: JSON.stringify({ text: await sealText(a.key, text) }),
  })).status).toBe(201);
  const call = (who: string | null, path: string, body?: unknown, method = 'POST') => SELF.fetch(`${API}/api/ask-pages${path}`, {
    method: body === undefined ? 'GET' : method, headers: who ? authed(who) : { ...json, ...ip }, body: body === undefined ? undefined : JSON.stringify(body),
  });

  it('holds only its own questions, opens with its own key, and lets her choose', async () => {
    const member = await registerUser('192.0.2.80');
    const other = await registerUser('192.0.2.81');
    const a = await createAsk(member);
    const b = await createAsk(member);
    const theirs = await createAsk(other);
    const pageKey = newAskKey();
    const item = async (x: { id: string; key: string }) => ({ id: x.id, key: await sealText(pageKey, x.key) });
    const name = await sealText(pageKey, 'Grandma Rose');
    const proof = await pageProof(pageKey);
    const proofHash = await hashOf(proof);

    expect((await call(member, '', { name, asks: [await item(a)] })).status).toBe(400); // no proof
    expect((await call(null, '', { name, proofHash, asks: [await item(a)] })).status).toBe(401);
    expect((await call(member, '', { name: 'Grandma Rose', proofHash, asks: [await item(a)] })).status).toBe(400);
    expect((await call(member, '', { name, proofHash, asks: [{ id: a.id, key: a.key }] })).status).toBe(400); // a readable key
    expect((await call(member, '', { name, proofHash, asks: [await item(a), await item(theirs)] })).status).toBe(400);
    const made = await call(member, '', { name, proofHash, asks: [await item(a)] });
    expect(made.status).toBe(201);
    const page = ((await made.json()) as any).page as { id: string; token: string };
    expect((await call(other, `/${page.id}/asks`, { asks: [await item(theirs)] })).status).toBe(404);
    expect((await call(member, `/${page.id}/asks`, { asks: [await item(b)] })).status).toBe(200);
    expect(((await (await call(other, '')).json()) as any).pages).toEqual([]);
    expect(((await (await call(member, '')).json()) as any).pages[0].asks.sort()).toEqual([a.id, b.id].sort());

    await answer(a, 'Peaches.');
    const read = async (token = page.token) => (await (await call(null, `/open/${token}`)).json()) as any;
    const seen = await read();
    expect(JSON.stringify(seen)).not.toMatch(/Rose|first job|Peaches/);
    expect(await openText(pageKey, seen.name)).toBe('Grandma Rose');
    const first = seen.asks.find((x: any) => x.id === a.id);
    expect(await openText(await openText(pageKey, first.key), first.answerText)).toBe('Peaches.');
    expect(first.printOk).toBeNull();

    const choose = (askId: string, choice: string, token = page.token, extra = {}) => call(null, `/open/${token}/choice`, { askId, choice, proof, ...extra });
    const seen1 = { seen: await seenAs(first) };
    const now = async () => (await read()).asks.find((x: any) => x.id === a.id);
    expect((await choose(a.id, 'burn')).status).toBe(400);
    expect((await choose(theirs.id, 'print')).status).toBe(404);
    expect((await choose(b.id, 'print')).status).toBe(409);
    // The address alone, as a log might hold it, can do nothing. Nor can a yes to other words.
    expect((await choose(a.id, 'remove', page.token, { proof: undefined })).status).toBe(403);
    expect((await choose(a.id, 'remove', page.token, { proof: proofHash })).status).toBe(403);
    expect((await choose(a.id, 'print')).status).toBe(409);
    expect((await choose(a.id, 'print', page.token, seen1)).status).toBe(200);
    expect(await now()).toMatchObject({ printOk: true, justUs: false });
    expect((await choose(a.id, 'between')).status).toBe(200);
    expect(await now()).toMatchObject({ printOk: false, justUs: true });

    // Another device that does not know of this page cannot empty it, by making one or by adding.
    expect((await call(member, '', { name, proofHash, asks: [await item(a)] })).status).toBe(409);
    const c3 = await createAsk(member);
    const second = ((await (await call(member, '', { name, proofHash, asks: [await item(c3)] })).json()) as any).page;
    await call(member, `/${second.id}/asks`, { asks: [await item(a)] });
    expect((await read(second.token)).asks.map((x: any) => x.id)).toEqual([c3.id]);
    expect((await read()).asks).toHaveLength(2);

    // The link got out: a new page takes everything, and the old link is dead.
    const fresh = ((await (await call(member, '', { name, proofHash, asks: [await item(a), await item(b)], replaces: page.id })).json()) as any).page;
    expect((await call(null, `/open/${page.token}`)).status).toBe(404);
    expect((await choose(a.id, 'remove')).status).toBe(404);
    expect((await read(fresh.token)).asks).toHaveLength(2);
    expect((await choose(a.id, 'remove', fresh.token)).status).toBe(200);
    expect((await read(fresh.token)).asks.find((x: any) => x.id === a.id)).toMatchObject({ answeredAt: null, answerText: null, printOk: null, outcome: 'taken_back' });
    await SELF.fetch(`${API}/api/asks/${a.id}`, { method: 'DELETE', headers: authed(member) });
    expect((await read(fresh.token)).asks.map((x: any) => x.id)).toEqual([b.id]);
  });

  it('closes an answer on every device, says so to nobody, and only for its owner', async () => {
    const member = await registerUser('192.0.2.82');
    const a = await createAsk(member);
    const close = (who: string, closed: unknown) => SELF.fetch(`${API}/api/asks/closed`, { method: 'PUT', headers: authed(who), body: JSON.stringify({ ids: [a.id], closed }) });
    const view = async () => ((await (await SELF.fetch(pub(a.token))).json()) as any).closed;
    expect(await view()).toBe(0);
    await close(await registerUser('192.0.2.83'), 2);
    expect(await view()).toBe(0);
    expect((await close(member, 3)).status).toBe(400);
    expect((await close(member, 2)).status).toBe(200);
    expect(await view()).toBe(2);
    await close(member, 0);
    expect(await view()).toBe(0);
  });

  it('seals a child\u2019s name, asks again when the words change, and counts one family bringing another', async () => {
    const member = await registerUser('192.0.2.84');
    const a = await createAsk(member);
    await SELF.fetch(pub(a.token, '/answer?type=audio%2Fmp4'), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...ip }, body: await sealBytes(a.key, new Uint8Array([1])) });
    await env.DB!.prepare(`UPDATE asks SET print_ok = 1 WHERE id = ?`).bind(a.id).run();
    await SELF.fetch(`${API}/api/asks/${a.id}/transcript`, { method: 'PUT', headers: authed(member), body: JSON.stringify({ text: await sealText(a.key, 'new words') }) });
    expect((await env.DB!.prepare(`SELECT print_ok FROM asks WHERE id = ?`).bind(a.id).first<any>()).print_ok).toBeNull();

    const grand = await registerUser('192.0.2.85');
    const key = newAskKey();
    const ask = async (forName: string) => SELF.fetch(`${API}/api/asks`, { method: 'POST', headers: authed(grand), body: JSON.stringify({
      question: await sealText(key, 'Did you have a dog?'), toName: await sealText(key, 'Opa'), forName, from: a.token }) });
    const made = ((await (await ask(await sealText(key, 'Ben'))).json()) as any).ask;
    const view = (await (await SELF.fetch(pub(made.token))).json()) as any;
    expect(await openText(key, view.forName)).toBe('Ben');
    const origins = async () => (await env.DB!.prepare(`SELECT o.from_user_id AS f, a.user_id AS u FROM ask_origins o JOIN asks a ON a.id = ?`).bind(a.id).all<any>()).results;
    expect(await origins()).toHaveLength(1);
    expect((await origins())[0].f).toBe((await origins())[0].u);
    // A readable name is never kept.
    const plain = ((await (await ask('Ben')).json()) as any).ask;
    expect(((await (await SELF.fetch(pub(plain.token))).json()) as any).forName).toBeNull();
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
    expect(await answers(ask.id)).toHaveLength(1);

    const del = (password: string) => SELF.fetch(`${API}/api/settings/account`, {
      method: 'DELETE', headers: authed(member), body: JSON.stringify({ password, confirmation: 'DELETE' }),
    });
    expect((await del('wrong-password')).status).toBe(401);
    expect((await del('ValidPassword123!')).status).toBe(200);

    expect(await env.DB!.prepare(`SELECT id FROM asks WHERE id = ?`).bind(ask.id).first()).toBeNull();
    expect(await answers(ask.id)).toHaveLength(0);
    expect((await SELF.fetch(pub(ask.token))).status).toBe(404);
  });
});

describe('the locked backup', () => {
  it('keeps the reason and a locked backup, and refuses either in readable form', async () => {
    const user = await registerUser('192.0.2.9');
    const key = newAskKey();
    const made = await SELF.fetch(`${API}/api/asks`, {
      method: 'POST', headers: { ...authed(user), 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: await sealText(key, 'Q?'), toName: await sealText(key, 'Rose'), why: await sealText(key, 'I miss your stories') }),
    });
    const { ask } = (await made.json()) as any;
    const view = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(await openText(key, view.why)).toBe('I miss your stories');

    const put = (blob: string, version = 0, who = user) => SELF.fetch(`${API}/api/asks/backup`, {
      method: 'PUT', headers: { ...authed(who), 'Content-Type': 'application/json' }, body: JSON.stringify({ blob, version }),
    });
    const get = async (who: string) => ((await (await SELF.fetch(`${API}/api/asks/backup`, { headers: authed(who) })).json()) as any).blob;
    expect((await put('{"keys":{}}')).status).toBe(400);
    const sealed = await sealText(key, '{"keys":{}}');
    expect((await put(sealed)).status).toBe(200);
    expect(await get(user)).toBe(sealed);
    // An old copy, or a second "first" one, never lands on a newer one.
    const newer = await sealText(key, '{"keys":{"a":"b"}}');
    expect((await put(newer)).status).toBe(409);
    expect((await put(newer, 1)).status).toBe(200);
    expect((await put(sealed, 1)).status).toBe(409);
    expect(await get(user)).toBe(newer);
    expect(await get(await registerUser('192.0.2.9'))).toBeNull(); // nobody else's
    expect((await SELF.fetch(`${API}/api/asks/backup`)).status).toBe(401);
  });
  it('counts each step of the loop once, and keeps no content', async () => {
    const user = await registerUser('192.0.2.21');
    const ask = await createAsk(user);
    const step = (name: string) => SELF.fetch(pub(ask.token, '/step'), { method: 'POST', headers: { ...json, 'cf-connecting-ip': '192.0.2.77' }, body: JSON.stringify({ step: name }) });
    expect((await step('opened')).status).toBe(200);
    expect((await step('revoked_at')).status).toBe(400); // only the named steps
    expect((await step('opened_at')).status).toBe(400);
    expect((await SELF.fetch(pub('nope', '/step'), { method: 'POST', headers: { ...json, 'cf-connecting-ip': '192.0.2.77' }, body: JSON.stringify({ step: 'opened' }) })).status).toBe(404);
    const at = () => env.DB!.prepare(`SELECT opened_at, started_at, heard_at, shared_at FROM asks WHERE id = ?`).bind(ask.id).first<Record<string, string | null>>();
    const first = await at();
    expect(first!.opened_at).toBeTruthy();
    expect(first!.started_at).toBeNull();
    await env.DB!.prepare(`UPDATE asks SET opened_at = '2000-01-01 00:00:00' WHERE id = ?`).bind(ask.id).run();
    await step('opened');
    expect((await at())!.opened_at).toBe('2000-01-01 00:00:00'); // first time only
  });

  it('a lost ask comes back from the nightly backup', async () => {
    const user = await registerUser('192.0.2.22');
    const ask = await createAsk(user);
    await SELF.fetch(`${API}/api/asks/backup`, { method: 'PUT', headers: authed(user), body: JSON.stringify({ blob: await sealText(ask.key, '{"keys":{}}'), version: 0 }) });
    await SELF.fetch(pub(ask.token, '/answer'), { method: 'POST', headers: { ...json, 'cf-connecting-ip': '192.0.2.77' }, body: JSON.stringify({ text: await sealText(ask.key, 'A typist.') }) });
    await SELF.fetch(pub(ask.token, '/replies'), { method: 'POST', headers: { ...json, 'cf-connecting-ip': '192.0.2.77' }, body: JSON.stringify({ name: await sealText(ask.key, 'Maya'), body: await sealText(ask.key, 'Thank you') }) });
    const before = await env.DB!.prepare(`SELECT * FROM asks WHERE id = ?`).bind(ask.id).first<Record<string, unknown>>();
    const replies = async () => (await env.DB!.prepare(`SELECT COUNT(*) n FROM ask_replies WHERE ask_id = ?`).bind(ask.id).first<{ n: number }>())!.n;
    expect(await replies()).toBe(1);

    const run = await runBackup(env as any);
    expect(run.failed.filter((f) => f.startsWith('ask'))).toEqual([])
    const day = new Date().toISOString().slice(0, 10);

    // The loss: the ask, its reply and every recovery copy are gone.
    await env.DB!.batch([
      env.DB!.prepare(`DELETE FROM ask_replies WHERE ask_id = ?`).bind(ask.id),
      env.DB!.prepare(`DELETE FROM asks WHERE id = ?`).bind(ask.id),
      env.DB!.prepare(`DELETE FROM ask_backups`),
    ]);
    expect((await SELF.fetch(pub(ask.token))).status).toBe(404);

    expect(await restoreTable(env as any, day, 'asks')).toBeGreaterThan(0);
    expect(await restoreTable(env as any, day, 'ask_replies')).toBeGreaterThan(0);
    expect(await restoreTable(env as any, day, 'ask_backups')).toBeGreaterThan(0);
    expect(await env.DB!.prepare(`SELECT * FROM asks WHERE id = ?`).bind(ask.id).first()).toEqual(before);
    expect(await replies()).toBe(1);
    // Still sealed, still opens with the key that never left the device.
    const view = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(await openText(ask.key, view.answerText)).toBe('A typist.');
    // Putting it back twice changes nothing.
    expect(await restoreTable(env as any, day, 'asks')).toBe(0);
  });
});
