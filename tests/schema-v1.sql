PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, name TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)));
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
 notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','cancelled')),
 revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bookings(
 id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 slot INTEGER NOT NULL CHECK(slot>=0),email TEXT NOT NULL,name TEXT NOT NULL,
 creator_email TEXT NOT NULL, creator_access INTEGER NOT NULL DEFAULT 1 CHECK(creator_access IN(0,1)),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 UNIQUE(event_id,email)
);
CREATE INDEX IF NOT EXISTS bookings_slot ON bookings(event_id,slot);
CREATE INDEX IF NOT EXISTS bookings_owner ON bookings(email);
CREATE INDEX IF NOT EXISTS bookings_creator ON bookings(creator_email);
CREATE TABLE IF NOT EXISTS waitlist(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,email TEXT NOT NULL,name TEXT NOT NULL,created_at INTEGER NOT NULL, UNIQUE(event_id,email));
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,recipient TEXT NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL,sent_at INTEGER,attempts INTEGER NOT NULL DEFAULT 0,last_error TEXT,lease_until INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS outbox_pending ON outbox(sent_at,lease_until);
CREATE TABLE IF NOT EXISTS reminders(event_id TEXT NOT NULL, email TEXT NOT NULL, PRIMARY KEY(event_id,email));
CREATE TABLE IF NOT EXISTS guard(ok INTEGER NOT NULL CHECK(ok=1));
CREATE TRIGGER IF NOT EXISTS events_no_overlap_insert BEFORE INSERT ON events WHEN NEW.status='active' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM events WHERE status='active' AND start_at<NEW.end_at AND end_at>NEW.start_at) THEN RAISE(ABORT,'Events overlap') END;
END;
CREATE TRIGGER IF NOT EXISTS events_no_overlap_update BEFORE UPDATE OF start_at,end_at,status ON events WHEN NEW.status='active' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM events WHERE id<>NEW.id AND status='active' AND start_at<NEW.end_at AND end_at>NEW.start_at) THEN RAISE(ABORT,'Events overlap') END;
END;
CREATE TRIGGER IF NOT EXISTS events_slots_update BEFORE UPDATE OF first_tee,last_tee,interval ON events BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE event_id=NEW.id AND slot>(NEW.last_tee-NEW.first_tee)/NEW.interval) THEN RAISE(ABORT,'Revised schedule cannot hold all bookings') END;
END;
CREATE TRIGGER IF NOT EXISTS bookings_limit_insert BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id AND NEW.slot<=(last_tee-first_tee)/interval) THEN RAISE(ABORT,'Invalid tee time') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM bookings WHERE event_id=NEW.event_id AND slot=NEW.slot)>=4 THEN RAISE(ABORT,'Tee time already full') END;
END;
CREATE TRIGGER IF NOT EXISTS bookings_limit_update BEFORE UPDATE OF slot,event_id ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id AND NEW.slot<=(last_tee-first_tee)/interval) THEN RAISE(ABORT,'Invalid tee time') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM bookings WHERE event_id=NEW.event_id AND slot=NEW.slot AND id<>OLD.id)>=4 THEN RAISE(ABORT,'Tee time already full') END;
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
