-- Voice both ways (docs/ASK_LOOP_SPEC.md, "Voice"). The asker can say the
-- question aloud, and the family can answer back aloud. Recordings live in R2
-- as ciphertext, like the answer's own.
--
-- A shape is 64 loudness levels taken from a recording on the device that made
-- it, sealed with the ask's key. It lets a list draw each voice without
-- downloading the recording. The server cannot read it.
ALTER TABLE asks ADD COLUMN shape TEXT;
ALTER TABLE asks ADD COLUMN question_audio_key TEXT;
ALTER TABLE asks ADD COLUMN question_audio_type TEXT;
ALTER TABLE asks ADD COLUMN question_shape TEXT;
ALTER TABLE ask_replies ADD COLUMN audio_key TEXT;
ALTER TABLE ask_replies ADD COLUMN audio_type TEXT;
ALTER TABLE ask_replies ADD COLUMN shape TEXT;
