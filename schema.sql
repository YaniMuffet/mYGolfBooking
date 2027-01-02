PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, name TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)), email_notifications INTEGER NOT NULL DEFAULT 0 CHECK(email_notifications IN (0,1)));
CREATE TABLE IF NOT EXISTS challenges(hash TEXT PRIMARY KEY,email TEXT NOT NULL,name TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,email TEXT,role TEXT NOT NULL CHECK(role IN ('user','admin')),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY, bucket INTEGER NOT NULL, hits INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events(
 id TEXT PRIMARY KEY, title TEXT NOT NULL, course TEXT NOT NULL, date TEXT NOT NULL,
 first_tee INTEGER NOT NULL CHECK(first_tee BETWEEN 0 AND 1439), last_tee INTEGER NOT NULL CHECK(last_tee BETWEEN first_tee AND 1439),
 interval INTEGER NOT NULL CHECK(interval BETWEEN 1 AND 120), event_end INTEGER NOT NULL CHECK(event_end BETWEEN last_tee+1 AND 1439),
 opens_at INTEGER NOT NULL, closes_at INTEGER NOT NULL CHECK(closes_at>opens_at),
 start_at INTEGER NOT NULL CHECK(start_at>=closes_at), end_at INTEGER NOT NULL CHECK(end_at>start_at),
 start_hole INTEGER NOT NULL CHECK(start_hole IN(1,10)), holes TEXT NOT NULL CHECK(holes IN('18','Front 9','Back 9')),
 both_tees INTEGER NOT NULL DEFAULT 0 CHECK(both_tees IN(0,1)),
 break_start INTEGER,
 break_end INTEGER CHECK((break_start IS NULL AND break_end IS NULL) OR (break_start IS NOT NULL AND break_end IS NOT NULL AND break_start>first_tee AND break_start<break_end AND break_end<event_end AND (last_tee<break_start OR last_tee>=break_end))),
 notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','cancelled')),
 revision INTEGER NOT NULL DEFAULT 0,
 max_players INTEGER NOT NULL DEFAULT 4 CHECK(max_players BETWEEN 1 AND 12 AND typeof(max_players)='integer'),
 series_id TEXT,
 is_draft INTEGER NOT NULL DEFAULT 0 CHECK(is_draft IN(0,1) AND (is_draft=0 OR status='cancelled')),
 repeat_count INTEGER NOT NULL DEFAULT 1 CHECK(repeat_count BETWEEN 1 AND 12 AND typeof(repeat_count)='integer')
);
CREATE INDEX IF NOT EXISTS events_series ON events(series_id);
CREATE TABLE IF NOT EXISTS bookings(
 id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 slot INTEGER NOT NULL CHECK(slot>=0),email TEXT NOT NULL,name TEXT NOT NULL,
 creator_email TEXT NOT NULL, creator_access INTEGER NOT NULL DEFAULT 1 CHECK(creator_access IN(0,1)),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 pending_until INTEGER CHECK(pending_until IS NULL OR pending_until>0),
 UNIQUE(event_id,email)
);
CREATE INDEX IF NOT EXISTS bookings_slot ON bookings(event_id,slot);
CREATE INDEX IF NOT EXISTS bookings_owner ON bookings(email);
CREATE INDEX IF NOT EXISTS bookings_creator ON bookings(creator_email);
CREATE TABLE IF NOT EXISTS waitlist(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,email TEXT NOT NULL,name TEXT NOT NULL,created_at INTEGER NOT NULL, UNIQUE(event_id,email));
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,recipient TEXT NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL,sent_at INTEGER,attempts INTEGER NOT NULL DEFAULT 0,last_error TEXT,lease_until INTEGER NOT NULL DEFAULT 0,verification_id TEXT);
CREATE INDEX IF NOT EXISTS outbox_pending ON outbox(sent_at,lease_until);
CREATE TABLE IF NOT EXISTS reminders(event_id TEXT NOT NULL, email TEXT NOT NULL, PRIMARY KEY(event_id,email));
CREATE TABLE IF NOT EXISTS guard(ok INTEGER NOT NULL CHECK(ok=1));
CREATE TRIGGER IF NOT EXISTS events_no_overlap_insert_v2 BEFORE INSERT ON events WHEN NEW.status='active' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM events e WHERE e.status='active' AND e.date=NEW.date AND ((MAX(e.first_tee,NEW.first_tee)<MIN(COALESCE(e.break_start,e.event_end),COALESCE(NEW.break_start,NEW.event_end))) OR (MAX(e.first_tee,COALESCE(NEW.break_end,NEW.event_end))<MIN(COALESCE(e.break_start,e.event_end),NEW.event_end)) OR (MAX(COALESCE(e.break_end,e.event_end),NEW.first_tee)<MIN(e.event_end,COALESCE(NEW.break_start,NEW.event_end))) OR (MAX(COALESCE(e.break_end,e.event_end),COALESCE(NEW.break_end,NEW.event_end))<MIN(e.event_end,NEW.event_end)))) THEN RAISE(ABORT,'Events overlap') END;
END;
CREATE TRIGGER IF NOT EXISTS events_no_overlap_update_v2 BEFORE UPDATE OF date,first_tee,event_end,break_start,break_end,status ON events WHEN NEW.status='active' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM events e WHERE e.id<>NEW.id AND e.status='active' AND e.date=NEW.date AND ((MAX(e.first_tee,NEW.first_tee)<MIN(COALESCE(e.break_start,e.event_end),COALESCE(NEW.break_start,NEW.event_end))) OR (MAX(e.first_tee,COALESCE(NEW.break_end,NEW.event_end))<MIN(COALESCE(e.break_start,e.event_end),NEW.event_end)) OR (MAX(COALESCE(e.break_end,e.event_end),NEW.first_tee)<MIN(e.event_end,COALESCE(NEW.break_start,NEW.event_end))) OR (MAX(COALESCE(e.break_end,e.event_end),COALESCE(NEW.break_end,NEW.event_end))<MIN(e.event_end,NEW.event_end)))) THEN RAISE(ABORT,'Events overlap') END;
END;
CREATE TRIGGER IF NOT EXISTS events_slots_update_v3 BEFORE UPDATE OF first_tee,last_tee,interval,break_start,break_end,both_tees,max_players ON events BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE event_id=NEW.id AND slot>=(((NEW.last_tee-NEW.first_tee)/NEW.interval+1-CASE WHEN NEW.break_start IS NULL THEN 0 ELSE MIN((NEW.last_tee-NEW.first_tee)/NEW.interval+1,(NEW.break_end-NEW.first_tee+NEW.interval-1)/NEW.interval)-MIN((NEW.last_tee-NEW.first_tee)/NEW.interval+1,(NEW.break_start-NEW.first_tee+NEW.interval-1)/NEW.interval) END)*(1+NEW.both_tees))) THEN RAISE(ABORT,'Revised schedule cannot hold all bookings') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE event_id=NEW.id GROUP BY slot HAVING COUNT(*)>NEW.max_players) THEN RAISE(ABORT,'Revised schedule cannot hold all bookings') END;
END;
CREATE TRIGGER IF NOT EXISTS bookings_limit_insert_v3 BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id AND NEW.slot<(((last_tee-first_tee)/interval+1-CASE WHEN break_start IS NULL THEN 0 ELSE MIN((last_tee-first_tee)/interval+1,(break_end-first_tee+interval-1)/interval)-MIN((last_tee-first_tee)/interval+1,(break_start-first_tee+interval-1)/interval) END)*(1+both_tees))) THEN RAISE(ABORT,'Invalid tee time') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM bookings WHERE event_id=NEW.event_id AND slot=NEW.slot)>=(SELECT max_players FROM events WHERE id=NEW.event_id) THEN RAISE(ABORT,'Tee time already full') END;
END;
CREATE TRIGGER IF NOT EXISTS bookings_limit_update_v3 BEFORE UPDATE OF slot,event_id ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id AND NEW.slot<(((last_tee-first_tee)/interval+1-CASE WHEN break_start IS NULL THEN 0 ELSE MIN((last_tee-first_tee)/interval+1,(break_end-first_tee+interval-1)/interval)-MIN((last_tee-first_tee)/interval+1,(break_start-first_tee+interval-1)/interval) END)*(1+both_tees))) THEN RAISE(ABORT,'Invalid tee time') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM bookings WHERE event_id=NEW.event_id AND slot=NEW.slot AND id<>OLD.id)>=(SELECT max_players FROM events WHERE id=NEW.event_id) THEN RAISE(ABORT,'Tee time already full') END;
END;
CREATE TRIGGER IF NOT EXISTS booking_added AFTER INSERT ON bookings BEGIN
 DELETE FROM waitlist WHERE event_id=NEW.event_id AND email=NEW.email;
 UPDATE events SET revision=revision+1 WHERE id=NEW.event_id;
END;
CREATE TRIGGER IF NOT EXISTS booking_modified AFTER UPDATE ON bookings BEGIN UPDATE events SET revision=revision+1 WHERE id=NEW.event_id; END;
CREATE TRIGGER IF NOT EXISTS booking_removed AFTER DELETE ON bookings BEGIN UPDATE events SET revision=revision+1 WHERE id=OLD.event_id; END;
CREATE TRIGGER IF NOT EXISTS waitlist_unbooked BEFORE INSERT ON waitlist BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE event_id=NEW.event_id AND email=NEW.email) THEN RAISE(ABORT,'Player already booked') END;
END;
CREATE TRIGGER IF NOT EXISTS waiting_added AFTER INSERT ON waitlist BEGIN UPDATE events SET revision=revision+1 WHERE id=NEW.event_id; END;
CREATE TRIGGER IF NOT EXISTS waiting_removed AFTER DELETE ON waitlist BEGIN UPDATE events SET revision=revision+1 WHERE id=OLD.event_id; END;
-- Apply after v8. These triggers do not change existing events or bookings.
-- Check for legacy same-day duplicates before applying; resolve them manually.
CREATE TRIGGER IF NOT EXISTS bookings_day_insert_v11 BEFORE INSERT ON bookings
WHEN EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id AND status='active')
BEGIN
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM bookings b JOIN events e ON e.id=b.event_id
  WHERE e.status='active' AND e.date=(SELECT date FROM events WHERE id=NEW.event_id)
    AND b.email=NEW.email COLLATE NOCASE
 ) THEN RAISE(ABORT,'Player already has a booking on this date') END;
END;
CREATE TRIGGER IF NOT EXISTS bookings_day_update_v11 BEFORE UPDATE OF email,event_id ON bookings
WHEN (NEW.email<>OLD.email COLLATE NOCASE OR NEW.event_id<>OLD.event_id)
 AND EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id AND status='active')
BEGIN
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM bookings b JOIN events e ON e.id=b.event_id
  WHERE b.id<>OLD.id AND e.status='active' AND e.date=(SELECT date FROM events WHERE id=NEW.event_id)
    AND b.email=NEW.email COLLATE NOCASE
 ) THEN RAISE(ABORT,'Player already has a booking on this date') END;
END;
CREATE TRIGGER IF NOT EXISTS events_day_update_v11 BEFORE UPDATE OF date,status ON events
WHEN NEW.status='active' AND (NEW.date<>OLD.date OR OLD.status<>'active')
BEGIN
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM bookings own JOIN bookings other ON own.email=other.email COLLATE NOCASE
  JOIN events e ON e.id=other.event_id
  WHERE own.event_id=NEW.id AND own.id<>other.id AND (e.id=NEW.id OR (e.status='active' AND e.date=NEW.date))
 ) THEN RAISE(ABORT,'Event change would give a player two bookings on the same date') END;
END;

CREATE INDEX IF NOT EXISTS bookings_pending_v15 ON bookings(pending_until) WHERE pending_until IS NOT NULL;
CREATE TABLE IF NOT EXISTS verification_requests(id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT NOT NULL, expires INTEGER NOT NULL, opt_in INTEGER CHECK(opt_in IS NULL OR opt_in IN (0,1)), booking_id TEXT);
CREATE INDEX IF NOT EXISTS verification_requests_email_v15 ON verification_requests(email);
CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT OR IGNORE INTO app_settings(key,value) VALUES('verification_minutes',180);
