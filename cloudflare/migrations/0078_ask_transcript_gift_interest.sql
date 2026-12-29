-- The words of a spoken answer, written down on the member's own device and
-- sealed with the ask's key like every other field. The server cannot read it.
ALTER TABLE asks ADD COLUMN transcript TEXT;

-- Demand test for the gift ("a year of questions and a bound book"). One row
-- per person who said they want it. The email is optional and is only used to
-- tell them when it goes on sale.
CREATE TABLE IF NOT EXISTS gift_interest (
  id TEXT PRIMARY KEY,
  email TEXT,
  ref TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
