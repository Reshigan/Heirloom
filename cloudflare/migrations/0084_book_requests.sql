-- A member with ten answers asked for the printed book. There is no checkout:
-- a person writes back by email about the price, the address and payment.
-- No address and no card is kept here, and no relative's name: every name in the
-- ask loop is sealed on the member's device, so whose book it is gets asked by email.
CREATE TABLE IF NOT EXISTS book_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  copies INTEGER NOT NULL DEFAULT 1,
  country TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_book_requests_user ON book_requests (user_id, created_at);
