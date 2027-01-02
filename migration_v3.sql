-- Upgrade v2 to v3 once only. Existing events retain four places per tee.
ALTER TABLE events ADD COLUMN max_players INTEGER NOT NULL DEFAULT 4 CHECK(max_players BETWEEN 1 AND 12 AND typeof(max_players)='integer');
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
DROP TRIGGER IF EXISTS events_slots_update_v2;
DROP TRIGGER IF EXISTS bookings_limit_insert_v2;
DROP TRIGGER IF EXISTS bookings_limit_update_v2;
