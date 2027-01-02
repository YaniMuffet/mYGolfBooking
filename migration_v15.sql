-- Apply after v14. Existing bookings remain confirmed; no existing rows are deleted.
ALTER TABLE bookings ADD COLUMN pending_until INTEGER CHECK(pending_until IS NULL OR pending_until>0);
ALTER TABLE outbox ADD COLUMN verification_id TEXT;
CREATE INDEX IF NOT EXISTS bookings_pending_v15 ON bookings(pending_until) WHERE pending_until IS NOT NULL;
CREATE TABLE IF NOT EXISTS verification_requests(id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT NOT NULL, expires INTEGER NOT NULL, opt_in INTEGER CHECK(opt_in IS NULL OR opt_in IN (0,1)), booking_id TEXT);
CREATE INDEX IF NOT EXISTS verification_requests_email_v15 ON verification_requests(email);
CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT OR IGNORE INTO app_settings(key,value) VALUES('verification_minutes',180);
