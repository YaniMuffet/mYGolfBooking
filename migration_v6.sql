-- Apply once to an existing v3/v4/v5 database. Existing events remain standalone.
ALTER TABLE events ADD COLUMN series_id TEXT;
CREATE INDEX IF NOT EXISTS events_series ON events(series_id);
