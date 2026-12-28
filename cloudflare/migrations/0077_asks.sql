-- The Ask loop (docs/ASK_LOOP_SPEC.md).
--
-- A member asks a relative one question. The relative answers from a link,
-- by voice or text, without an account. The same link then plays the answer
-- to the family, who can leave replies.
--
-- Deliberately separate from thread_entries / voice_recordings: both of those
-- require the author to hold a user account, and the person answering here
-- does not.

-- End-to-end encrypted: question, to_name, answer_text, ask_replies.name and
-- ask_replies.body hold ciphertext made in the browser. The key lives only in
-- the link fragment and on the asker's device. The server cannot read them.

CREATE TABLE IF NOT EXISTS asks (
  id TEXT PRIMARY KEY,
  -- Unguessable link token. Possession of the link is the access control.
  token TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  to_name TEXT NOT NULL,
  answer_text TEXT,
  -- R2 key of the recording, when the answer was spoken.
  audio_key TEXT,
  audio_type TEXT,
  answered_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_asks_user ON asks (user_id, created_at);

CREATE TABLE IF NOT EXISTS ask_replies (
  id TEXT PRIMARY KEY,
  ask_id TEXT NOT NULL REFERENCES asks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ask_replies_ask ON ask_replies (ask_id, created_at);

-- Weekly "this week's question" mail to askers. One row per member: when the
-- last one went, so nobody is nudged more than once a week.
CREATE TABLE IF NOT EXISTS ask_nudges (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sent_at TEXT NOT NULL
);
