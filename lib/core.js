export const TZ='Australia/Sydney';
export const now=()=>Math.floor(Date.now()/1000);
export const uuid=()=>crypto.randomUUID();
export const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
export const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
export const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
export const clean=(v,label,max=100)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)fail('Enter a valid '+label);return v.trim()};
export const email=v=>{v=clean(v,'email address',254).toLowerCase();if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v))fail('Enter a valid email address');return v};
export const time=v=>{if(typeof v!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))fail('Invalid time');return +v.slice(0,2)*60 + +v.slice(3)};
export const fmt=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
// Slots are ordinal groups: chronological, then hole 1 before hole 10.
export function teeGroups(e){
 const groups=[];
 for(let t=e.first_tee;t<=e.last_tee;t+=e.interval){
  if(e.break_start!=null&&t>=e.break_start&&t<e.break_end)continue;
  for(const hole of e.both_tees?[1,10]:[e.start_hole])groups.push({time:t,hole});
 }
 return groups;
}
export const slots=e=>teeGroups(e).length;
export const tee=(e,slot)=>{const g=teeGroups(e)[slot];return g?fmt(g.time)+' · Hole '+g.hole:'Invalid tee time'};
export const activeWindows=e=>e.break_start==null?[[e.first_tee,e.event_end]]:[[e.first_tee,e.break_start],[e.break_end,e.event_end]];
export const overlaps=(a,b)=>a.date===b.date&&activeWindows(a).some(([start,end])=>activeWindows(b).some(([s,f])=>start<f&&s<end));
export const localParts=(ms)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(ms).map(p=>[p.type,p.value]));
export function localToEpoch(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))fail('Enter a valid date and time');
 const ms=Date.parse(value+'Z');if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,16)!==value)fail('Invalid date and time');
 const matches=[10,11].map(offset=>ms-offset*3600000).filter(t=>{let p=localParts(t);return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute===value});
 if(matches.length!==1)fail('Choose a time outside the daylight-saving changeover');
 return matches[0]/1000;
}
export const asLocal=ts=>{let p=localParts(ts*1000);return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute};
export const shiftDate=(date,days)=>{const d=new Date(date+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==date)fail('Invalid event date');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
export function eventInput(b){
 const title=clean(b.title,'event name'),course=clean(b.course,'comp'),date=clean(b.date,'date',10);
 const first_tee=time(b.first_tee),requestedLast=time(b.last_tee),interval=Number(b.interval);
 if(!Number.isInteger(interval)||interval<1||interval>120||requestedLast<first_tee)fail('Check first tee, last tee and interval');
 const last_tee=first_tee+Math.floor((requestedLast-first_tee)/interval)*interval;
 const event_end=b.event_end?time(b.event_end):last_tee+interval;
 if(event_end<=last_tee||event_end>1439)fail('Check event finish: final interval must end before midnight');
 const start_at=localToEpoch(date+'T'+fmt(first_tee)),end_at=localToEpoch(date+'T'+fmt(event_end)),relative=b.opens_days!=null||b.opens_time!=null||b.closes_hours!=null;
 let opens_at,closes_at;
 if(relative){
  const days=Number(b.opens_days??6),hours=Number(b.closes_hours),openTime=b.opens_time;
  if(!Number.isInteger(days)||days<0||days>365||b.closes_hours==null||b.closes_hours===''||!Number.isFinite(hours)||hours<0||hours>8760)fail('Enter valid opening days and closing hours before the first tee');
  time(openTime);opens_at=localToEpoch(shiftDate(date,-days)+'T'+openTime);
  closes_at=start_at-Math.round(hours*60)*60;
 }else{opens_at=localToEpoch(b.opens_at);closes_at=localToEpoch(b.closes_at);}
 if(opens_at>=closes_at||closes_at>start_at)fail('Booking opening must precede closing, and closing must be at or before the first tee time');
 const both_tees=b.start_hole==='both'||b.both_tees===1?1:0;
 const start_hole=both_tees?1:Number(b.start_hole),holes=String(b.holes)==='9'?(start_hole===10?'Back 9':'Front 9'):String(b.holes);
 const max_players=Number(b.max_players??4);if(!Number.isInteger(max_players)||max_players<1||max_players>12)fail('Maximum players per tee must be between 1 and 12');
 const hasStart=b.break_start!=null&&b.break_start!=='',hasEnd=b.break_end!=null&&b.break_end!=='';
 if(hasStart!==hasEnd)fail('Enter both break start and finish, or leave both blank');
 const break_start=hasStart?time(b.break_start):null,break_end=hasEnd?time(b.break_end):null;
 if(hasStart&&(break_start<=first_tee||break_start>=break_end||break_end>=event_end||(last_tee>=break_start&&last_tee<break_end)))fail('Break must be inside the event, and first and last tee must be outside the break');
 if(hasStart){localToEpoch(date+'T'+fmt(break_start));localToEpoch(date+'T'+fmt(break_end));}
 if(![1,10].includes(start_hole)||!['18','Front 9','Back 9'].includes(holes))fail('Invalid holes or starting hole');
 const notes=typeof b.notes==='string'?b.notes.trim():'';
 if(notes.length>1000)fail('Notes are too long');
 const is_draft=b.status==='draft'||(b.status==='cancelled'&&b.is_draft===1)?1:0;
 const status=is_draft||b.status==='cancelled'?'cancelled':'active';
 return {title,course,date,first_tee,last_tee,interval,event_end,opens_at,closes_at,start_at,end_at,start_hole,both_tees,break_start,break_end,holes,notes,status,max_players,is_draft};
}
export const eventStatus=e=>e.is_draft?'Draft':e.status==='cancelled'?'Cancelled':now()>=e.end_at?'Completed':now()<e.opens_at?'Upcoming':now()>=e.closes_at?'Closed':'Open';
export const open=e=>{if(eventStatus(e)!=='Open')fail('Booking changes are not open for this event',409)};
export const stmt=(db,s,...v)=>db.prepare(s).bind(...v);
export const all=async(db,s,...v)=>(await stmt(db,s,...v).all()).results;
export const one=(db,s,...v)=>stmt(db,s,...v).first();
export const run=(db,s,...v)=>stmt(db,s,...v).run();
export const guard=(db,e)=>[stmt(db,'INSERT INTO guard(ok) VALUES(COALESCE((SELECT revision=? FROM events WHERE id=?),0))',e.revision,e.id),stmt(db,'DELETE FROM guard')];
export const audit=(db,actor,action,detail)=>stmt(db,'INSERT INTO audit(at,actor,action,detail) VALUES(?,?,?,?)',now(),actor,action,JSON.stringify(detail));
export const mail=(db,to,subject,body)=>stmt(db,'INSERT INTO outbox(id,recipient,subject,body,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE email=? AND email_notifications=1 AND verified=1)',uuid(),to,subject,body,now(),to);
export function message(e,b,base,action){
 return `${action}\n\nPlayer: ${b.name}\nEvent: ${e.title}\nComp: ${e.course}\nDate: ${e.date}\nTee time: ${tee(e,b.slot)} (Sydney time)\n\nManage your booking using your name and email: ${base}\n\nmYGolfBooking`;
}
export function eventPlan(old,next,bookings){
 const oldGroups=teeGroups(old),newGroups=teeGroups(next),n=newGroups.length,groups=Array.from({length:n},()=>[]);
 const overflow=[],moves=[];
 const capacity=next.max_players??4;
 if(bookings.length>n*capacity)fail('Not enough places for existing bookings. Increase the number of tee times or cancel bookings explicitly.',409);
 // Preserve each old hole's ordinal tee group when possible; allocate removed groups safely.
 const oldHoles=old.both_tees?[1,10]:[old.start_hole], newHoles=next.both_tees?[1,10]:[next.start_hole];
 for(const batch of Object.values(Object.groupBy(bookings,b=>b.slot))){
  const slot=batch[0].slot,g=oldGroups[slot],ordinal=Math.floor(slot/oldHoles.length);
  const h=newHoles.indexOf(g.hole);
  const target=h>=0?ordinal*newHoles.length+h:-1;
  if(target>=0&&target<n&&groups[target].length+batch.length<=capacity){
   for(const b of batch){groups[target].push(b);if(target!==b.slot)moves.push({...b,slot:target})}
  }else overflow.push(batch);
 }
 for(const batch of overflow){
  const fit=groups.findIndex(g=>g.length+batch.length<=capacity);
  if(fit>=0){for(const b of batch){groups[fit].push(b);if(fit!==b.slot)moves.push({...b,slot:fit})}}
  else for(const b of batch){const i=groups.findIndex(g=>g.length<capacity);groups[i].push(b);if(i!==b.slot)moves.push({...b,slot:i})}
 }
 return {moves,preview:bookings.map(b=>{const m=moves.find(x=>x.id===b.id)||b;return {name:b.name,from:tee(old,b.slot),to:tee(next,m.slot)}})};
}
export const verificationMinutes=async db=>(await one(db,"SELECT value FROM app_settings WHERE key='verification_minutes'"))?.value??180;
export const mailConfigured=env=>env.EMAIL_PROVIDER==='gmail'?!!(env.GMAIL_CLIENT_ID&&env.GMAIL_CLIENT_SECRET&&env.GMAIL_REFRESH_TOKEN&&env.GMAIL_FROM):!!(env.RESEND_API_KEY&&env.MAIL_FROM);
export const mailEnabled=env=>String(env.EMAIL_NOTIFICATIONS??'').toLowerCase()==='true'&&mailConfigured(env);
// Verification is mandatory and independent of optional notification preferences.
export async function verificationRequest(db,em,name,expires,base,optIn=null,bookingId=null){
 const id=uuid(),token=secret(),h=await hash(token),subject='mYGolfBooking – verify your email';
 const body=(bookingId?'A tee place is being held for you pending email verification.':'Verify your email address to sign in.')+'\n\nOpen this link and confirm before '+asLocal(expires).replace('T',' ')+' (Sydney time):\n'+base+'/#verify='+token+'\n\nIf you did not request this or do not wish to play, ignore this message. An unverified provisional booking will expire.';
 return {id,expires,statements:[stmt(db,'INSERT INTO verification_requests(id,hash,email,name,expires,opt_in,booking_id) VALUES(?,?,?,?,?,?,?)',id,h,em,name,expires,optIn,bookingId),stmt(db,'INSERT INTO outbox(id,recipient,subject,body,created_at,verification_id) VALUES(?,?,?,?,?,?)',uuid(),em,subject,body,now(),id)]};
}
export const validVerification="EXISTS(SELECT 1 FROM verification_requests v WHERE v.id=outbox.verification_id AND v.expires>unixepoch() AND (v.booking_id IS NULL OR EXISTS(SELECT 1 FROM bookings b WHERE b.id=v.booking_id AND b.email=v.email AND b.pending_until>unixepoch())))";
export async function expirePending(db){
 const t=now();
 if(await one(db,'SELECT 1 AS expired FROM bookings WHERE pending_until IS NOT NULL AND pending_until<=? LIMIT 1',t)){
  await db.batch([stmt(db,"INSERT INTO audit(at,actor,action,detail) SELECT ?,'system','pending booking expired',json_object('id',id,'event',event_id) FROM bookings WHERE pending_until IS NOT NULL AND pending_until<=?",t,t),stmt(db,'DELETE FROM bookings WHERE pending_until IS NOT NULL AND pending_until<=?',t)]);
 }
}
const b64=s=>{const bytes=new TextEncoder().encode(s);let chars='';for(let i=0;i<bytes.length;i+=8192)chars+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(chars)};
async function gmailToken(env){
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,client_secret:env.GMAIL_CLIENT_SECRET,refresh_token:env.GMAIL_REFRESH_TOKEN,grant_type:'refresh_token'})});
 if(!response.ok)throw Error('Gmail authorization HTTP '+response.status);
 const data=await response.json();if(!data.access_token)throw Error('Gmail authorization returned no token');return data.access_token;
}
async function deliver(env,m,getToken){
 if(env.EMAIL_PROVIDER==='gmail'){
  const from=email(env.GMAIL_FROM),to=email(m.recipient),subject='=?UTF-8?B?'+b64(m.subject)+'?=';
  const mime=['From: mYGolfBooking <'+from+'>','To: '+to,'Subject: '+subject,'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',b64(m.body).replace(/.{1,76}/g,'$&\r\n')].join('\r\n');
  const raw=b64(mime).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const r=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+await getToken(),'Content-Type':'application/json'},body:JSON.stringify({raw})});
  if(!r.ok)throw Error('Gmail delivery HTTP '+r.status);
 }else{
  const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':m.id},body:JSON.stringify({from:env.MAIL_FROM,to:[m.recipient],subject:m.subject,text:m.body})});
  if(!r.ok)throw Error('Email provider HTTP '+r.status);
 }
}
export async function flush(env,limit=10){
 const db=env.DB;
 await expirePending(db);
 await run(db,"DELETE FROM verification_requests WHERE expires<=unixepoch() OR (booking_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.id=verification_requests.booking_id AND b.email=verification_requests.email AND b.pending_until>unixepoch()))");
 await run(db,"DELETE FROM outbox WHERE sent_at IS NULL AND ((verification_id IS NOT NULL AND NOT "+validVerification+") OR (verification_id IS NULL AND (subject='mYGolfBooking – verify your email' OR NOT EXISTS(SELECT 1 FROM users WHERE email=outbox.recipient AND email_notifications=1 AND verified=1))))");
 if(!mailConfigured(env))return {sent:0,configured:false,enabled:false};
 const eligible='((verification_id IS NOT NULL AND '+validVerification+') OR (verification_id IS NULL AND ?=1 AND EXISTS(SELECT 1 FROM users WHERE email=outbox.recipient AND email_notifications=1 AND verified=1)))';
 const enabled=mailEnabled(env);
 const rows=await all(db,'SELECT * FROM outbox WHERE sent_at IS NULL AND lease_until<=? AND '+eligible+' ORDER BY verification_id IS NULL,created_at LIMIT ?',now(),enabled?1:0,limit);let sent=0,token;
 for(const m of rows){
  const claim=await run(db,'UPDATE outbox SET lease_until=?, attempts=attempts+1 WHERE id=? AND sent_at IS NULL AND lease_until<=? AND '+eligible,now()+120,m.id,now(),enabled?1:0);if(!claim.meta.changes)continue;
  try{await deliver(env,m,()=>token??=gmailToken(env));
   await run(db,"UPDATE outbox SET sent_at=?,body='',last_error=NULL,lease_until=0 WHERE id=?",now(),m.id);sent++;
  }catch(e){await run(db,'UPDATE outbox SET last_error=?,lease_until=? WHERE id=?',String(e.message).slice(0,200),now()+Math.min(3600,60*2**Math.min(6,m.attempts)),m.id)}
 }
 return {sent,configured:true,enabled};
}
