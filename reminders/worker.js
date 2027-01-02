import {now,all,stmt,mail,message,flush,run,mailEnabled,expirePending} from '../lib/core.js';
export default {
 async scheduled(controller,env,ctx){
  const db=env.DB;
  await expirePending(db);
  if(mailEnabled(env)){
  if(!env.APP_ORIGIN)throw Error('Configure APP_ORIGIN and DB');
  // Enqueue one reminder per event/player in the 24 hours before the first tee.
  const players=await all(db,"SELECT e.*,b.email,b.name,b.slot,b.id AS booking_id FROM events e JOIN bookings b ON e.id=b.event_id JOIN users u ON u.email=b.email AND u.email_notifications=1 AND u.verified=1 LEFT JOIN reminders r ON r.event_id=e.id AND r.email=b.email WHERE b.pending_until IS NULL AND e.status='active' AND e.start_at>? AND e.start_at<=? AND r.email IS NULL ORDER BY e.start_at LIMIT 100",now(),now()+86400);
  for(const b of players){
   try{await db.batch([stmt(db,'INSERT INTO guard(ok) VALUES(EXISTS(SELECT 1 FROM events e JOIN bookings b ON b.event_id=e.id WHERE e.id=? AND e.revision=? AND b.id=?))',b.id,b.revision,b.booking_id),stmt(db,'DELETE FROM guard'),stmt(db,'INSERT INTO reminders(event_id,email) VALUES(?,?)',b.id,b.email),mail(db,b.email,'mYGolfBooking – golf reminder',message(b,b,env.APP_ORIGIN,'Your golf event is coming up'))])}catch(err){if(!/UNIQUE constraint failed|CHECK constraint failed/.test(String(err.message)))throw err}
  }
  }
  await flush(env,20);
  await db.batch([
   stmt(db,'DELETE FROM sessions WHERE expires<?',now()),stmt(db,'DELETE FROM challenges WHERE expires<?',now()),
   stmt(db,"DELETE FROM outbox WHERE subject='mYGolfBooking – verify your email' AND created_at<? AND sent_at IS NULL",now()-1200),
   stmt(db,'DELETE FROM outbox WHERE sent_at IS NOT NULL AND sent_at<?',now()-30*86400)
  ]);
 }
};
