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
