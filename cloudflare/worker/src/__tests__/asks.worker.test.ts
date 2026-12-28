/**
 * The Ask loop, end to end through the real handlers (docs/ASK_LOOP_SPEC.md).
 *
 * The public half runs with no account, so its guards are the part worth
 * testing: an ask is answered once, a revoked link is dead, replies wait for
 * an answer, and one member cannot revoke another's ask.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { applyMigrations } from './helpers/migrate';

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

async function createAsk(token: string): Promise<{ id: string; token: string }> {
  const res = await SELF.fetch(`${API}/api/asks`, {
    method: 'POST',
    headers: authed(token),
    body: JSON.stringify({ question: 'What was your first job?', toName: 'Gogo' }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as any).ask;
}

const pub = (token: string, path = '') => `${API}/api/asks/public/${token}${path}`;

describe('the Ask loop', () => {
  let user: string;

  beforeAll(async () => {
    await applyMigrations(env.DB!);
    user = await registerUser();
  });

  it('refuses to create an ask without a session', async () => {
    const res = await SELF.fetch(`${API}/api/asks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'q', toName: 'n' }),
    });
    expect(res.status).toBe(401);
  });

  it('needs both a question and a name', async () => {
    const res = await SELF.fetch(`${API}/api/asks`, {
      method: 'POST',
      headers: authed(user),
      body: JSON.stringify({ question: '   ', toName: 'Gogo' }),
    });
    expect(res.status).toBe(400);
  });

  it('runs the whole loop with a spoken answer', async () => {
    const ask = await createAsk(user);

    // The relative opens the link with no account.
    const before = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(before).toMatchObject({ question: 'What was your first job?', toName: 'Gogo', fromName: 'Thandi', answeredAt: null });

    // A reply has nothing to attach to yet.
    const early = await SELF.fetch(pub(ask.token, '/replies'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sipho', body: 'hello' }),
    });
    expect(early.status).toBe(409);

    const audio = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const answer = await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST',
      headers: { 'Content-Type': 'audio/webm;codecs=opus' },
      body: audio,
    });
    expect(answer.status).toBe(201);

    // Answered once. A second voice does not overwrite the first.
    const again = await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'someone else' }),
    });
    expect(again.status).toBe(409);

    // The family listens: whole file, then a byte range as <audio> asks for it.
    const whole = await SELF.fetch(pub(ask.token, '/audio'));
    expect(whole.status).toBe(200);
    expect(whole.headers.get('Content-Type')).toBe('audio/webm');
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(audio);

    const part = await SELF.fetch(pub(ask.token, '/audio'), { headers: { Range: 'bytes=2-5' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('Content-Range')).toBe('bytes 2-5/8');
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(audio.slice(2, 6));

    // ...and replies.
    const reply = await SELF.fetch(pub(ask.token, '/replies'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sipho', body: 'I never knew that.' }),
    });
    expect(reply.status).toBe(201);

    const after = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(after.hasAudio).toBe(true);
    expect(after.answeredAt).toBeTruthy();
    expect(after.replies).toEqual([expect.objectContaining({ name: 'Sipho', body: 'I never knew that.' })]);

    // The asker sees it in their list.
    const mine = (await (await SELF.fetch(`${API}/api/asks`, { headers: authed(user) })).json()) as any;
    expect(mine.asks.find((a: any) => a.id === ask.id)).toMatchObject({ replies: 1, toName: 'Gogo' });
  });

  it('accepts a typed answer', async () => {
    const ask = await createAsk(user);
    const res = await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'I sold newspapers.' }),
    });
    expect(res.status).toBe(201);
    const view = (await (await SELF.fetch(pub(ask.token))).json()) as any;
    expect(view).toMatchObject({ answerText: 'I sold newspapers.', hasAudio: false });
  });

  it('rejects an empty answer', async () => {
    const ask = await createAsk(user);
    const res = await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '  ' }),
    });
    expect(res.status).toBe(400);
  });

  it('only lets the asker revoke, and revoking kills the link and the audio', async () => {
    const ask = await createAsk(user);
    await SELF.fetch(pub(ask.token, '/answer'), {
      method: 'POST',
      headers: { 'Content-Type': 'audio/mp4' },
      body: new Uint8Array([9, 9, 9]),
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
  });

  it('404s an unknown link', async () => {
    expect((await SELF.fetch(pub('nope'))).status).toBe(404);
  });
});
