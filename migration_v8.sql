-- Apply once after migration_v6.sql. Existing active and cancelled events remain unchanged.
ALTER TABLE events ADD COLUMN is_draft INTEGER NOT NULL DEFAULT 0 CHECK(is_draft IN(0,1) AND (is_draft=0 OR status='cancelled'));
ALTER TABLE events ADD COLUMN repeat_count INTEGER NOT NULL DEFAULT 1 CHECK(repeat_count BETWEEN 1 AND 12 AND typeof(repeat_count)='integer');
UPDATE events SET repeat_count=(SELECT COUNT(*) FROM events AS related WHERE related.series_id=events.series_id) WHERE series_id IS NOT NULL;
