-- why: one sealed line from the asker, "why I am asking you".
-- together: answered on the asker's own phone with both of them there. Counted
-- apart, so it does not flatter how often a sent link gets answered.
ALTER TABLE asks ADD COLUMN why TEXT;
ALTER TABLE asks ADD COLUMN together INTEGER NOT NULL DEFAULT 0;

-- A member's question keys and private marks, sealed on their device with a
-- recovery code only they hold (frontend/src/lib/askBackup.ts). The server
-- cannot open it, and cannot help someone who loses the code.
CREATE TABLE IF NOT EXISTS ask_backups (
  user_id TEXT PRIMARY KEY,
  blob TEXT NOT NULL,
  -- Goes up by one with each save, so an old copy can never land on a newer one.
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
