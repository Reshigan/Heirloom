-- The size of each sealed recording, so one account's total can be bounded
-- (an abuse guard set far above any family: worker/src/routes/asks.ts).
-- Recordings stored before this count as nothing.
ALTER TABLE asks ADD COLUMN audio_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE asks ADD COLUMN question_audio_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ask_replies ADD COLUMN audio_bytes INTEGER NOT NULL DEFAULT 0;
