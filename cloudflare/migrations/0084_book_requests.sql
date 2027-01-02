-- A member with ten answers asked for the printed book. There is no checkout:
-- a person writes back by email about the price, the address and payment.
-- No address and no card is kept here. `relative` is the name the member typed
-- to say whose book it is, in plain text so the person who writes back can read it.
CREATE TABLE IF NOT EXISTS book_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  relative TEXT NOT NULL,
  copies INTEGER NOT NULL DEFAULT 1,
  country TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_book_requests_user ON book_requests (user_id, created_at);
