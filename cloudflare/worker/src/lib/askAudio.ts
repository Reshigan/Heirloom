import type { AppEnv } from '../index';

/**
 * Deletes every recording held for one ask, or for all of a member's asks:
 * spoken questions, answers and replies. The one place that knows where they
 * are, so removing a question and closing an account cannot miss a voice.
 * Call it before the rows go. A failed delete is logged and skipped.
 */
export async function deleteAskAudio(
  env: AppEnv['Bindings'], of: { askId: string; keepQuestion?: boolean } | { userId: string },
): Promise<void> {
  const [col, id] = 'askId' in of ? ['a.id', of.askId] : ['a.user_id', of.userId];
  const rows = await env.DB.prepare(
    `SELECT a.audio_key AS k FROM asks a WHERE ${col} = ?1 AND a.audio_key IS NOT NULL
     UNION SELECT a.question_audio_key FROM asks a WHERE ${col} = ?1 AND a.question_audio_key IS NOT NULL
     UNION SELECT r.audio_key FROM ask_replies r JOIN asks a ON a.id = r.ask_id
           WHERE ${col} = ?1 AND r.audio_key IS NOT NULL`,
  ).bind(id).all<{ k: string }>();
  // A recording is stored a moment before its row points to it. If that moment
  // was cut short, only its place under the ask still says whose it is.
  const asks = 'askId' in of ? [of.askId]
    : (await env.DB.prepare(`SELECT id FROM asks WHERE user_id = ?`).bind(of.userId).all<{ id: string }>()).results.map((r) => r.id);
  const keys = new Set(rows.results.map((r) => r.k));
  for (const id of asks) {
    try {
      for (const o of (await env.STORAGE.list({ prefix: `asks/${id}/` })).objects) keys.add(o.key);
    } catch (err) { console.error('ask recordings could not be listed:', err); }
  }
  const keep = 'keepQuestion' in of && of.keepQuestion;
  for (const k of keys) {
    if (keep && k.endsWith('/question')) continue;
    try { await env.STORAGE.delete(k); } catch (err) { console.error('ask recording delete failed:', err); }
  }
}
