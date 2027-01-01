-- Where the loop stops. One timestamp per step, set the first time it happens.
-- Content-blind: these say that a step happened, never what was said.
ALTER TABLE asks ADD COLUMN opened_at TEXT;   -- the relative opened the link
ALTER TABLE asks ADD COLUMN started_at TEXT;  -- the relative began to record
ALTER TABLE asks ADD COLUMN heard_at TEXT;    -- someone played the answer
ALTER TABLE asks ADD COLUMN shared_at TEXT;   -- the asker sent the link on
