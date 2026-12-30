-- Run ONCE against an existing v1 database before uploading v2 source.
ALTER TABLE events ADD COLUMN both_tees INTEGER NOT NULL DEFAULT 0 CHECK(both_tees IN(0,1));
ALTER TABLE events ADD COLUMN break_start INTEGER;
ALTER TABLE events ADD COLUMN break_end INTEGER CHECK((break_start IS NULL AND break_end IS NULL) OR (break_start IS NOT NULL AND break_end IS NOT NULL AND break_start>first_tee AND break_start<break_end AND break_end<event_end AND (last_tee<break_start OR last_tee>=break_end)));
CREATE TRIGGER IF NOT EXISTS events_no_overlap_insert_v2 BEFORE INSERT ON events WHEN NEW.status='active' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM events e WHERE e.status='active' AND e.date=NEW.date AND ((MAX(e.first_tee,NEW.first_tee)<MIN(COALESCE(e.break_start,e.event_end),COALESCE(NEW.break_start,NEW.event_end))) OR (MAX(e.first_tee,COALESCE(NEW.break_end,NEW.event_end))<MIN(COALESCE(e.break_start,e.event_end),NEW.event_end)) OR (MAX(COALESCE(e.break_end,e.event_end),NEW.first_tee)<MIN(e.event_end,COALESCE(NEW.break_start,NEW.event_end))) OR (MAX(COALESCE(e.break_end,e.event_end),COALESCE(NEW.break_end,NEW.event_end))<MIN(e.event_end,NEW.event_end)))) THEN RAISE(ABORT,'Events overlap') END;
END;
CREATE TRIGGER IF NOT EXISTS events_no_overlap_update_v2 BEFORE UPDATE OF date,first_tee,event_end,break_start,break_end,status ON events WHEN NEW.status='active' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM events e WHERE e.id<>NEW.id AND e.status='active' AND e.date=NEW.date AND ((MAX(e.first_tee,NEW.first_tee)<MIN(COALESCE(e.break_start,e.event_end),COALESCE(NEW.break_start,NEW.event_end))) OR (MAX(e.first_tee,COALESCE(NEW.break_end,NEW.event_end))<MIN(COALESCE(e.break_start,e.event_end),NEW.event_end)) OR (MAX(COALESCE(e.break_end,e.event_end),NEW.first_tee)<MIN(e.event_end,COALESCE(NEW.break_start,NEW.event_end))) OR (MAX(COALESCE(e.break_end,e.event_end),COALESCE(NEW.break_end,NEW.event_end))<MIN(e.event_end,NEW.event_end)))) THEN RAISE(ABORT,'Events overlap') END;
END;
CREATE TRIGGER IF NOT EXISTS events_slots_update_v2 BEFORE UPDATE OF first_tee,last_tee,interval,break_start,break_end,both_tees ON events BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings WHERE event_id=NEW.id AND slot>=(((NEW.last_tee-NEW.first_tee)/NEW.interval+1-CASE WHEN NEW.break_start IS NULL THEN 0 ELSE MIN((NEW.last_tee-NEW.first_tee)/NEW.interval+1,(NEW.break_end-NEW.first_tee+NEW.interval-1)/NEW.interval)-MIN((NEW.last_tee-NEW.first_tee)/NEW.interval+1,(NEW.break_start-NEW.first_tee+NEW.interval-1)/NEW.interval) END)*(1+NEW.both_tees))) THEN RAISE(ABORT,'Revised schedule cannot hold all bookings') END;
END;
CREATE TRIGGER IF NOT EXISTS bookings_limit_insert_v2 BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id AND NEW.slot<(((last_tee-first_tee)/interval+1-CASE WHEN break_start IS NULL THEN 0 ELSE MIN((last_tee-first_tee)/interval+1,(break_end-first_tee+interval-1)/interval)-MIN((last_tee-first_tee)/interval+1,(break_start-first_tee+interval-1)/interval) END)*(1+both_tees))) THEN RAISE(ABORT,'Invalid tee time') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM bookings WHERE event_id=NEW.event_id AND slot=NEW.slot)>=4 THEN RAISE(ABORT,'Tee time already full') END;
END;
CREATE TRIGGER IF NOT EXISTS bookings_limit_update_v2 BEFORE UPDATE OF slot,event_id ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id AND NEW.slot<(((last_tee-first_tee)/interval+1-CASE WHEN break_start IS NULL THEN 0 ELSE MIN((last_tee-first_tee)/interval+1,(break_end-first_tee+interval-1)/interval)-MIN((last_tee-first_tee)/interval+1,(break_start-first_tee+interval-1)/interval) END)*(1+both_tees))) THEN RAISE(ABORT,'Invalid tee time') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM bookings WHERE event_id=NEW.event_id AND slot=NEW.slot AND id<>OLD.id)>=4 THEN RAISE(ABORT,'Tee time already full') END;
END;

-- Remove old, stricter v1 triggers only after all replacements are installed.
DROP TRIGGER IF EXISTS events_no_overlap_insert;
DROP TRIGGER IF EXISTS events_no_overlap_update;
DROP TRIGGER IF EXISTS events_slots_update;
DROP TRIGGER IF EXISTS bookings_limit_insert;
DROP TRIGGER IF EXISTS bookings_limit_update;
