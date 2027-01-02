-- Add per-player opt-in. Every existing and new player defaults to off.
ALTER TABLE users ADD COLUMN email_notifications INTEGER NOT NULL DEFAULT 0 CHECK(email_notifications IN (0,1));
