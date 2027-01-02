-- One lasting page per person asked, her say over what is printed, a closed
-- state every device can see, and which account a new asker came from.
-- Every ADD COLUMN has a default, so the API already running keeps working.

-- 0 open. 1 quiet: nobody is prompted to ask more after this answer.
-- 2 closed: nothing invites a reply or another question. Never why.
ALTER TABLE asks ADD COLUMN closed INTEGER NOT NULL DEFAULT 0;
-- Sealed: the child whose question this is. The member holds the account.
ALTER TABLE asks ADD COLUMN for_name TEXT;
-- What the person who answered said about the printed book: 1 print it, 0 do not. NULL: not asked yet.
ALTER TABLE asks ADD COLUMN print_ok INTEGER;

-- The link she keeps. Its key is made on the asker's device and travels after
-- the #, as every other key does. `name` is sealed with it.
CREATE TABLE IF NOT EXISTS ask_pages (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  -- Hash of a proof made from the page's key. The link's address alone, as a log
  -- might hold it, must not be enough to choose or remove anything.
  proof_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ask_pages_user ON ask_pages (user_id);

-- Which questions her page holds: each question's own key, sealed with the page's.
CREATE TABLE IF NOT EXISTS ask_page_items (
  ask_id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  sealed_key TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ask_page_items_page ON ask_page_items (page_id);

-- A member whose first question followed someone's answer, and the account that
-- answer belongs to. Counted, never shown to either family.
CREATE TABLE IF NOT EXISTS ask_origins (
  user_id TEXT PRIMARY KEY,
  from_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ask_origins_from ON ask_origins (from_user_id);
