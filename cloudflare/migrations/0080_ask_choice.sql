-- The person answering stays in charge of what they said (docs/ASK_LOOP_SPEC.md).
--
-- outcome: NULL, 'declined' (they would rather not answer) or 'taken_back'
-- (they removed their answer). Answering clears it: the link still works.
-- undo_hash: SHA-256 of a secret made on the answerer's phone when they send.
-- Holding the secret is what lets them, and nobody else with the link, remove it.
-- just_us: they asked for this one to stay between the two of them. A request
-- the apps honour, not a lock.
ALTER TABLE asks ADD COLUMN outcome TEXT;
ALTER TABLE asks ADD COLUMN undo_hash TEXT;
ALTER TABLE asks ADD COLUMN just_us INTEGER NOT NULL DEFAULT 0;
