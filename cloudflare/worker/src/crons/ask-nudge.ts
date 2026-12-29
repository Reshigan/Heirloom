/**
 * The weekly question — the Ask loop's return trip (docs/ASK_LOOP_SPEC.md).
 *
 * One answered question is a moment. One a week is a life story, and nobody
 * keeps that up unprompted. Each Sunday, members who have asked before and
 * have not asked in the last six days get one mail carrying one question,
 * with a link that opens /ask with that question already written.
 *
 * The loop is end-to-end encrypted, so this job knows nothing about what was
 * asked or of whom. The question it offers comes from the public starter list.
 *
 * Honours email_preferences.content_prompts. A member with no preferences row
 * has not opted out.
 */

import type { AppEnv } from '../index';
import { sendEmail } from '../utils/email';
import { askWeeklyEmail } from '../email-templates';
import { sendPushToUser } from '../routes/push-notifications';

type Env = AppEnv['Bindings'];

const BATCH = 50;

interface Candidate {
  id: string;
  email: string;
  first_name: string;
}

/** Members due a weekly question. Exported for the test. */
export async function askNudgeCandidates(env: Env): Promise<Candidate[]> {
  const rows = await env.DB.prepare(
    `SELECT u.id, u.email, u.first_name
     FROM users u
     LEFT JOIN email_preferences ep ON ep.user_id = u.id
     LEFT JOIN ask_nudges n ON n.user_id = u.id
     WHERE u.email_verified = 1
       AND COALESCE(ep.content_prompts, 1) = 1
       AND (n.sent_at IS NULL OR n.sent_at < datetime('now', '-6 days'))
       AND (SELECT MAX(a.created_at) FROM asks a
            WHERE a.user_id = u.id AND a.revoked_at IS NULL) < datetime('now', '-6 days')
     -- Longest-waiting first, so a member whose send keeps failing cannot starve the rest.
     ORDER BY COALESCE(n.sent_at, '') ASC, u.id
     LIMIT ?`,
  ).bind(BATCH).all<Candidate>();
  return rows.results;
}

export async function sendAskNudges(env: Env): Promise<{ candidates: number; sent: number }> {
  const candidates = await askNudgeCandidates(env);
  if (!candidates.length) return { candidates: 0, sent: 0 };

  const prompts = (await env.DB.prepare(
    `SELECT prompt_text FROM starter_prompts
     WHERE active = 1 AND suggested_audience IN ('parent', 'grandparent', 'any')
     ORDER BY RANDOM() LIMIT ?`,
  ).bind(candidates.length).all<{ prompt_text: string }>()).results;
  if (!prompts.length) return { candidates: candidates.length, sent: 0 };

  const appUrl = env.APP_URL || 'https://heirloom.blue';
  let sent = 0;
  for (let i = 0; i < candidates.length; i++) {
    const user = candidates[i];
    const question = prompts[i % prompts.length].prompt_text;
    try {
      const path = `/ask?q=${encodeURIComponent(question)}`;
      // Push first, mail for members with no registered device (same rule as
      // the answered notice in routes/asks.ts).
      let result: { success: boolean } = await sendPushToUser(env, user.id, {
        title: 'This week\u2019s question',
        body: question,
        data: { url: path },
      });
      if (!result.success) {
        const mail = askWeeklyEmail(user.first_name, question, `${appUrl}${path}`);
        result = await sendEmail(env, { from: 'Heirloom <noreply@heirloom.blue>', to: user.email, ...mail }, 'ask_weekly');
      }
      // Only a notice that left counts: a failed send is retried next Sunday.
      if (!result.success) continue;
      await env.DB.prepare(
        `INSERT INTO ask_nudges (user_id, sent_at) VALUES (?, datetime('now'))
         ON CONFLICT(user_id) DO UPDATE SET sent_at = excluded.sent_at`,
      ).bind(user.id).run();
      sent++;
    } catch (err) {
      console.error(`ask nudge failed for ${user.id}:`, err);
    }
  }
  return { candidates: candidates.length, sent };
}
