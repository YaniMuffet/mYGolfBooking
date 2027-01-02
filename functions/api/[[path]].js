import * as C from '../../lib/core.js';
const {all,one,run,stmt,guard,audit,mail,now,uuid,fail,clean,email,eventInput,slots,tee,eventStatus,open,message,hash,secret,eventPlan,asLocal}=C;
const EVENT_COLS=['title','course','date','first_tee','last_tee','interval','event_end','opens_at','closes_at','start_at','end_at','start_hole','both_tees','break_start','break_end','holes','notes','status','max_players','is_draft'];
const insertEvent=(db,e,id=uuid(),seriesId=null,repeat=1)=>stmt(db,'INSERT INTO events(id,series_id,repeat_count,'+EVENT_COLS.join(',')+') VALUES('+Array(EVENT_COLS.length+3).fill('?').join(',')+')',id,seriesId,repeat,...EVENT_COLS.map(k=>e[k]));
const cookie=(name,value,age)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const json=(v,status=200,headers={})=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
function getCookie(req,name){return (req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)}
async function session(db,req,role){const t=getCookie(req,role==='admin'?'mg_admin':'mg_user');if(!t)return null;return one(db,'SELECT s.email,s.role,u.name,u.email_notifications FROM sessions s LEFT JOIN users u ON s.email=u.email WHERE hash=? AND role=? AND expires>? AND (s.role=\'admin\' OR u.verified=1)',await hash(t),role,now())}
async function rate(db,key,max,period){const bucket=Math.floor(now()/period);const r=await one(db,'INSERT INTO rate_limits(key,bucket,hits) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN bucket=excluded.bucket THEN hits+1 ELSE 1 END,bucket=excluded.bucket RETURNING hits',key,bucket);if(r.hits>max)fail('Too many attempts. Please try again later.',429)}
const actor=(u,a)=>a?'admin':u.email;
const permitted=(b,u,a)=>!!(a||u&&(b.email===u.email||(b.creator_email===u.email&&b.creator_access)));
const privateBooking=(b,u,a)=>({...b,canManage:permitted(b,u,a),isOwner:!!(u&&b.email===u.email),canRevoke:!!(u&&b.email===u.email&&b.creator_email!==b.email&&b.creator_email!=='admin'&&b.creator_access),email:permitted(b,u,a)?b.email:undefined,creator_email:a||u&&b.creator_email===u.email?b.creator_email:undefined,creator_access:permitted(b,u,a)?b.creator_access:undefined});
const publicEvent=e=>({...e,status:e.is_draft?'draft':e.status,booking_status:eventStatus(e),tee_count:slots(e),max_capacity:slots(e)*e.max_players,tee_groups:C.teeGroups(e),opens_local:asLocal(e.opens_at),closes_local:asLocal(e.closes_at)});
async function event(db,id){const e=await one(db,'SELECT * FROM events WHERE id=?',id);if(!e)fail('Event not found',404);return e}
// Explicitly choosing off or newly opting in discards obsolete queued mail for that address.
const preferenceStatements=(db,em,enabled)=>[
 stmt(db,'DELETE FROM outbox WHERE recipient=? AND sent_at IS NULL AND verification_id IS NULL AND (?=0 OR NOT EXISTS(SELECT 1 FROM users WHERE email=? AND email_notifications=1))',em,enabled,em),
 stmt(db,'UPDATE users SET email_notifications=? WHERE email=?',enabled,em)
];
const dayBooking=(db,date,em)=>one(db,"SELECT 1 AS booked FROM bookings b JOIN events e ON e.id=b.event_id WHERE e.status='active' AND e.date=? AND b.email=? COLLATE NOCASE LIMIT 1",date,em);
const playerMail=(db,e,b,base,action)=>mail(db,b.email,'mYGolfBooking – '+action,message(e,b,base,action));
const creatorMail=(db,e,b,base,action)=>b.creator_email!==b.email&&b.creator_access&&b.creator_email!=='admin'?[mail(db,b.creator_email,'mYGolfBooking – '+action,message(e,b,base,action))]:[];
async function waitingMail(db,e,base){const list=await all(db,"SELECT w.email FROM waitlist w WHERE w.event_id=? AND NOT EXISTS(SELECT 1 FROM bookings b JOIN events ev ON ev.id=b.event_id WHERE ev.status='active' AND ev.date=? AND b.email=w.email COLLATE NOCASE) ORDER BY w.created_at",e.id,e.date);return list.map(w=>mail(db,w.email,'mYGolfBooking – place may be available',e.title+' on '+e.date+' may have a free tee place. Bookings are first come, first served: '+base))}
async function commit(db,arr){try{await db.batch(arr)}catch(e){let s=String(e.message);if((s.includes('guard.ok')||s.includes('CHECK constraint failed: ok=1')))fail('Event changed. Refresh and try again.',409);if(s.includes('UNIQUE constraint failed: bookings'))fail('This email already has a booking for this event.',409);if(s.includes('UNIQUE constraint failed: waitlist'))fail('Already on the waiting list.',409);for(const reason of ['Events overlap','Tee time already full','Invalid tee time','Revised schedule cannot hold all bookings','Player already booked','Player already has a booking on this date','Event change would give a player two bookings on the same date'])if(s.includes(reason))fail(reason,409);throw e}}
// Find alternative tee windows without booking or modifying any event.
// All dates in a repeat must be free, and both starting holes share the same calendar.
const shiftLocal=(s,days)=>typeof s==='string'&&s?C.shiftDate(s.slice(0,10),days)+s.slice(10):s;
const weeklyInputs=(b,repeat)=>Array.from({length:repeat},(_,i)=>({...b,date:C.shiftDate(b.date,i*7),opens_at:shiftLocal(b.opens_at,i*7),closes_at:shiftLocal(b.closes_at,i*7)}));
async function checkEventConflicts(db,inputs,events,ignoreIds=[],minimumPlaces=0){
 if(events[0].status!=='active')return;
 const dates=[...new Set(events.map(e=>e.date))];
 if(events.some((e,i)=>events.slice(i+1).some(other=>C.overlaps(e,other))))fail('Selected events would overlap each other. Choose separate dates.',409);
 const occupied=await all(db,"SELECT * FROM events WHERE status='active' AND date IN ("+dates.map(()=>'?').join(',')+")"+(ignoreIds.length?' AND id NOT IN ('+ignoreIds.map(()=>'?').join(',')+')':''),...dates,...ignoreIds);
 const collisions=occupied.filter(e=>events.some(next=>C.overlaps(e,next)));
 if(!collisions.length)return;
 const original=events[0],duration=original.event_end-original.first_tee,blocked=occupied.flatMap(C.activeWindows);
 const minStart=Math.max(0,...inputs.map(b=>b.opens_days==null&&typeof b.closes_at==='string'&&b.closes_at.slice(0,10)===b.date?C.time(b.closes_at.slice(11,16)):0));
 const offsets=Array.from({length:1440-duration},(_,i)=>i).filter(i=>i!==original.first_tee).sort((a,b)=>Math.abs(a-original.first_tee)-Math.abs(b-original.first_tee)||b-a);
 function candidate(start,last,finish,breakStart,breakEnd){
  if(start<minStart)return null;
  const shape={...original,first_tee:start,last_tee:last,event_end:finish,break_start:breakStart,break_end:breakEnd};
  if(C.activeWindows(shape).some(([start,end])=>blocked.some(([s,f])=>start<f&&s<end)))return null;
  const count=slots(shape);if(count*shape.max_players<minimumPlaces)return null;
  const patch={first_tee:C.fmt(start),last_tee:C.fmt(last),event_end:C.fmt(finish),break_start:breakStart==null?'':C.fmt(breakStart),break_end:breakEnd==null?'':C.fmt(breakEnd)};
  try{for(const input of inputs)eventInput({...input,...patch})}catch{return null}
  return {...patch,tee_count:count,max_capacity:count*shape.max_players};
 }
 const suggestions=[],special=[];
 const breakWindows=occupied.filter(e=>e.break_start!=null).map(e=>[e.break_start,e.break_end]);
 // Preserve the requested first and last tees when a single break can cover the conflict.
 const hits=blocked.filter(([a,b])=>a<original.event_end&&b>original.first_tee);
 if(hits.length){
  const lo=Math.min(...hits.map(w=>w[0]),original.break_start??Infinity),hi=Math.max(...hits.map(w=>w[1]),original.break_end??-Infinity);
  if(lo>original.first_tee&&hi<original.event_end&&!(original.last_tee>=lo&&original.last_tee<hi)){
   const option=candidate(original.first_tee,original.last_tee,original.event_end,lo,hi);if(option)special.push({...option,reason:'Add or extend a break to avoid the overlapping event'});
  }
 }
 for(const side of [1,-1]){
  for(const start of offsets){
   if(Math.sign(start-original.first_tee)!==side)continue;
   const delta=start-original.first_tee;
   const suggestion=candidate(start,original.last_tee+delta,original.event_end+delta,original.break_start==null?null:original.break_start+delta,original.break_end==null?null:original.break_end+delta);
   if(suggestion){suggestions.push(suggestion);break}
  }
 }
 // If the whole schedule cannot fit and there is no break, offer shorter free
 // windows, retaining the interval and enough places for existing bookings.
 if(original.break_start==null){
  const blocks=blocked.slice().sort((a,b)=>a[0]-b[0]);let cursor=0;const gaps=[];
  for(const [start,end] of blocks){if(start>cursor)gaps.push([cursor,start]);cursor=Math.max(cursor,end)}
  if(cursor<1439)gaps.push([cursor,1439]);
  const tail=original.event_end-original.last_tee;
  const requestedCount=Math.floor((original.last_tee-original.first_tee)/original.interval)+1;
  function gapCandidate(lo,hi){
   const count=Math.min(requestedCount,Math.floor((hi-lo-tail)/original.interval)+1);
   if(count<1)return null;
   const length=(count-1)*original.interval+tail,first=Math.max(lo,minStart,Math.min(original.first_tee,hi-length));
   if(first+length>hi)return null;
   const suggestion=candidate(first,first+(count-1)*original.interval,first+length,null,null);
   return suggestion?{...suggestion,shortened:count<requestedCount}:null;
  }
  for(const [lo,hi] of gaps)for(const [a,b] of breakWindows){
   const suggestion=gapCandidate(Math.max(lo,a),Math.min(hi,b));
   if(suggestion)special.push({...suggestion,reason:'Use the break in an existing event'});
  }
  if(!suggestions.length&&!special.length){
   const shorter=gaps.map(([lo,hi])=>gapCandidate(lo,hi)).filter(Boolean).sort((a,b)=>b.tee_count-a.tee_count||Math.abs(C.time(a.first_tee)-original.first_tee)-Math.abs(C.time(b.first_tee)-original.first_tee));
   special.push(...shorter.slice(0,3));
  }
 }
 suggestions.sort((a,b)=>Math.abs(C.time(a.first_tee)-original.first_tee)-Math.abs(C.time(b.first_tee)-original.first_tee)||b.tee_count-a.tee_count);
 const named=collisions.slice(0,3).map(e=>e.title+' ('+e.date+', '+C.fmt(e.first_tee)+'–'+C.fmt(e.last_tee)+(e.break_start!=null?', break '+C.fmt(e.break_start)+'–'+C.fmt(e.break_end):'')+')').join(', ');
 const unique=new Map();for(const x of [...special,...suggestions]){const key=[x.first_tee,x.last_tee,x.break_start,x.break_end].join('|');if(!unique.has(key))unique.set(key,x)}
 const options=[...unique.values()].slice(0,5);
 throw Object.assign(new Error('Events overlap: '+named+(options.length?' Choose a suggested schedule or change the times.':' No suitable alternative for this schedule; shorten it or select another date.')),{status:409,suggestions:options});
}
async function relatedEvents(db,e){
 return e.series_id?all(db,'SELECT * FROM events WHERE series_id=? AND id<>? ORDER BY date,first_tee',e.series_id,e.id):[];
}
async function selectedEvents(db,b){
 const primary=await event(db,b.id),related=await relatedEvents(db,primary);
 const ids=b.related_ids??[];
 if(!Array.isArray(ids)||ids.length>11||new Set(ids).size!==ids.length||ids.some(id=>!related.some(e=>e.id===id)))fail('Select only events created in the same series',400);
 return [primary,...related.filter(e=>ids.includes(e.id))];
}
const dateDiff=(a,b)=>(Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000;
export async function onRequest(ctx){
 const {request:req,env}=ctx;const db=env.DB;const url=new URL(req.url),path=url.pathname.replace(/^\/api\/?/,'').replace(/\/$/,'');const base=(env.APP_ORIGIN||url.origin).replace(/\/$/,'');
 const post=req.method==='POST';let b={};
 try{
  if(!db)fail('Database binding DB is not configured.',503);
  if(!['GET','POST'].includes(req.method))fail('Method not allowed',405);
  if(post){if(req.headers.get('Origin')!==url.origin)fail('Invalid request origin',403);if(!req.headers.get('Content-Type')?.includes('application/json'))fail('Expected JSON',415);const raw=await req.text();if(raw.length>3000000)fail('Request is too large',413);try{b=JSON.parse(raw)}catch{fail('Invalid JSON')}if(!b||typeof b!=='object'||Array.isArray(b))fail('Invalid request')}
  await C.expirePending(db);
  const u=await session(db,req,'user'),a=await session(db,req,'admin');
  const admin=()=>{if(!a)fail('Admin access required',403)};
  const auth=()=>{if(!u&&!a)fail('Sign in with your name and email first',401)};
  const ip=req.headers.get('CF-Connecting-IP')||'unknown';
  const enabled=C.mailEnabled(env);
  const send=()=>{if(ctx.waitUntil)ctx.waitUntil(C.flush(env).catch(()=>{}))};
  const notifyMail=(...args)=>enabled?[mail(...args)]:[];
  const notifyBooking=(e,b,action)=>enabled?[playerMail(db,e,b,base,action),...creatorMail(db,e,b,base,action)]:[];
  const notifyWaiting=e=>enabled?waitingMail(db,e,base):[];
  if(path==='me'&&!post)return json({user:u?{email:u.email,name:u.name,emailNotifications:!!u.email_notifications}:null,admin:!!a,emailConfigured:C.mailConfigured(env),notificationsEnabled:enabled});
  const signInSession=async(em,name,opt,batch=[])=>{
    const token=secret(),old=getCookie(req,'mg_user');
    batch.push(stmt(db,'UPDATE users SET name=? WHERE email=?',name,em));
    if(opt!==null)batch.push(...preferenceStatements(db,em,opt?1:0));
    if(old)batch.push(stmt(db,"DELETE FROM sessions WHERE hash=? AND role='user'",await hash(old)));
    batch.push(stmt(db,"INSERT INTO sessions(hash,email,role,expires) VALUES(?,?,'user',?)",await hash(token),em,now()+90*86400));
    await commit(db,batch);send();return json({ok:true},200,{'Set-Cookie':cookie('mg_user',token,90*86400)});
  };
  if(path==='player/signin'&&post){
    const em=email(b.email),name=clean(b.name,'player name');
    if(b.emailNotifications!==undefined&&typeof b.emailNotifications!=='boolean')fail('Choose whether to receive email notifications');
    await rate(db,'signin-ip:'+await hash(ip),60,3600);await rate(db,'signin-email:'+await hash(em),12,3600);
    const registered=await one(db,'SELECT verified FROM users WHERE email=?',em);
    if(registered?.verified===1)return await signInSession(em,name,b.emailNotifications===true);
    if(b.continueOnly===true)fail('Email not verified yet. Open the verification link in your inbox, then continue.',409);
    if(!C.mailConfigured(env))fail('Email verification service is not configured. Ask the administrator.',503);
    await rate(db,'verify-email:'+await hash(em),4,3600);
    const request=await C.verificationRequest(db,em,name,now()+60*await C.verificationMinutes(db),base,b.emailNotifications===true?1:0);
    await commit(db,[stmt(db,"INSERT INTO users(email,name,verified) VALUES(?,?,0) ON CONFLICT(email) DO NOTHING",em,name),...request.statements]);send();
    return json({ok:true,verificationRequired:true,requestId:request.id,expires:request.expires});
  }
  if(path==='player/verification/cancel'&&post){
    const id=clean(b.requestId,'verification request',100);
    await commit(db,[stmt(db,'DELETE FROM outbox WHERE sent_at IS NULL AND verification_id IN (SELECT id FROM verification_requests WHERE id=? AND booking_id IS NULL)',id),stmt(db,'DELETE FROM verification_requests WHERE id=? AND booking_id IS NULL',id)]);return json({ok:true});
  }
  if(path==='verify/confirm'&&post){
    const token=clean(b.token,'verification token',64);if(!/^[a-f0-9]{64}$/.test(token))fail('Invalid verification link');
    await rate(db,'confirm:'+await hash(ip),30,900);
    const h=await hash(token),t=now();
    const valid="hash=? AND expires>unixepoch() AND (booking_id IS NULL OR EXISTS(SELECT 1 FROM bookings b WHERE b.id=verification_requests.booking_id AND b.email=verification_requests.email AND b.pending_until>unixepoch()))";
    const request=await one(db,'SELECT * FROM verification_requests WHERE '+valid,h);if(!request)fail('Verification link expired, cancelled or already used. Sign in again to request a new link.',410);
    const pending=await all(db,'SELECT * FROM bookings WHERE email=? AND pending_until>?',request.email,t);
    const batch=[stmt(db,'INSERT INTO guard(ok) VALUES(EXISTS(SELECT 1 FROM verification_requests WHERE '+valid+'))',h),stmt(db,'DELETE FROM guard'),
      stmt(db,'INSERT INTO users(email,name,verified) VALUES(?,?,1) ON CONFLICT(email) DO UPDATE SET verified=1,name=excluded.name',request.email,request.name),
      stmt(db,'UPDATE bookings SET pending_until=NULL,updated_at=? WHERE email=? AND pending_until>unixepoch()',t,request.email),
      stmt(db,'DELETE FROM verification_requests WHERE email=?',request.email),
      audit(db,request.email,'email verified',{confirmed:pending.length})];
    batch.unshift(...pending.flatMap(p=>[stmt(db,'INSERT INTO guard(ok) VALUES(EXISTS(SELECT 1 FROM bookings WHERE id=? AND email=? AND pending_until>unixepoch()))',p.id,request.email),stmt(db,'DELETE FROM guard')]));
    // Optional booking confirmations are separate from the mandatory verification email.
    if(request.opt_in!==null)batch.push(...preferenceStatements(db,request.email,request.opt_in));
    for(const p of pending){const e=await event(db,p.event_id);batch.push(...notifyBooking(e,p,'Booking confirmed'))}
    return await signInSession(request.email,request.name,null,batch);
  }
  if(path==='player/notifications'&&post){
    if(!u)fail('Sign in with your name and email first',401);
    if(typeof b.emailNotifications!=='boolean')fail('Choose whether to receive email notifications');
    await commit(db,preferenceStatements(db,u.email,b.emailNotifications?1:0));return json({ok:true,emailNotifications:b.emailNotifications});
  }
  if(path==='verify/request'&&post)fail('Refresh the app and sign in with your name and email to request verification.',410);
  if(path==='admin/unlock'&&post){
    if(!env.ADMIN_PASSWORD)fail('Administrator password is not configured',503);
    await rate(db,'admin:'+await hash(ip),8,900);
    const pw=typeof b.password==='string'?b.password:'';
    const [x,y]=await Promise.all([hash(pw),hash(env.ADMIN_PASSWORD)]);let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);if(diff)fail('Incorrect admin password',403);
    const t=secret();await run(db,'INSERT INTO sessions(hash,email,role,expires) VALUES(?,NULL,\'admin\',?)',await hash(t),now()+12*3600);
    return json({ok:true},200,{'Set-Cookie':cookie('mg_admin',t,43200)});
  }
  if(path==='signout'&&post){const role=b.role==='admin'?'admin':'user',name=role==='admin'?'mg_admin':'mg_user',t=getCookie(req,name);if(t)await run(db,'DELETE FROM sessions WHERE hash=?',await hash(t));return json({ok:true},200,{'Set-Cookie':cookie(name,'',0)})}
  if(path==='events'&&!post){
    const month=url.searchParams.get('month')||asLocal(now()).slice(0,7);if(!/^\d{4}-\d{2}$/.test(month))fail('Invalid month');
    const includeDrafts=!!a&&url.searchParams.get('include_drafts')==='1';
    const rows=await all(db,'SELECT e.*, (SELECT COUNT(*) FROM bookings WHERE event_id=e.id) AS booked, (SELECT COUNT(*) FROM waitlist WHERE event_id=e.id) AS waiting FROM events e WHERE date LIKE ?'+(includeDrafts?'':' AND is_draft=0')+' ORDER BY date,first_tee',month+'%');
    return json({events:rows.map(publicEvent)});
  }
  if(path==='event'&&!post){
    const e=await event(db,url.searchParams.get('id'));if(e.is_draft&&!a)fail('Event not found',404);const bs=await all(db,'SELECT * FROM bookings WHERE event_id=? ORDER BY slot,created_at,id',e.id),ws=await all(db,'SELECT * FROM waitlist WHERE event_id=? ORDER BY created_at',e.id);
    return json({event:publicEvent(e),bookings:bs.map(x=>privateBooking(x,u,a)),waiting:ws.map(w=>({id:w.id,name:w.name,canManage:!!(a||u&&w.email===u.email),email:a||u&&w.email===u.email?w.email:undefined}))});
  }
  if(path==='mine'&&!post){
    if(!u)return json({bookings:[],waiting:[]});
    return json({bookings:await all(db,'SELECT b.*,e.title,e.course,e.date,e.first_tee,e.last_tee,e.interval,e.start_hole,e.both_tees,e.break_start,e.break_end,e.status,e.closes_at,e.opens_at,e.end_at FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.email=? OR (b.creator_email=? AND b.creator_access=1) ORDER BY e.date DESC,b.slot',u.email,u.email),waiting:await all(db,'SELECT w.*,e.title,e.date,e.course FROM waitlist w JOIN events e ON e.id=w.event_id WHERE w.email=? ORDER BY e.date DESC',u.email)});
  }
  if(path==='book'&&post){
    auth();const e=await event(db,b.event_id);if(!a)open(e);else if(e.status==='cancelled')fail(e.is_draft?'Draft events are not open for bookings':'Event is cancelled');
    const slot=Number(b.slot);if(!Number.isInteger(slot)||slot<0||slot>=slots(e))fail('Invalid tee time');
    if(!Array.isArray(b.players)||!b.players.length||b.players.length>e.max_players)fail('Enter between 1 and '+e.max_players+' players');
    if(!a)await rate(db,'book:'+await hash(u.email),30,3600);
    const ps=b.players.map(p=>({id:uuid(),event_id:e.id,slot,name:clean(p.name,'player name'),email:email(p.email),creator_email:u?.email||'admin',creator_access:1,created_at:now(),updated_at:now()}));if(new Set(ps.map(p=>p.email)).size!==ps.length)fail('Each player needs a different email');
    for(const p of ps)if(await dayBooking(db,e.date,p.email))fail(p.name+' already has a booking on '+e.date+'. Only one booking per player per day is allowed.',409);
    const batch=[...guard(db,e)],minutes=await C.verificationMinutes(db);
    for(const p of ps){
      const registered=await one(db,'SELECT verified FROM users WHERE email=?',p.email),isPending=registered?.verified!==1,deadline=now()+minutes*60;
      if(isPending){
        if(!C.mailConfigured(env))fail('Email verification is unavailable. A new guest cannot be booked until the administrator configures email delivery.',503);
        await rate(db,'guest-verify:'+await hash(p.email),4,3600);
        const request=await C.verificationRequest(db,p.email,p.name,deadline,base,null,p.id);batch.push(stmt(db,"INSERT INTO users(email,name,verified) VALUES(?,?,0) ON CONFLICT(email) DO NOTHING",p.email,p.name),...request.statements);
      }
      batch.push(stmt(db,'INSERT INTO bookings(id,event_id,slot,name,email,creator_email,creator_access,created_at,updated_at,pending_until) VALUES(?,?,?,?,?,?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM users WHERE email=? AND verified=1) THEN NULL ELSE ? END)',p.id,p.event_id,p.slot,p.name,p.email,p.creator_email,p.creator_access,p.created_at,p.updated_at,p.email,deadline),...(!isPending?notifyBooking(e,p,'Booking confirmed'):[]),audit(db,actor(u,a),isPending?'book pending verification':'book',{id:p.id,event:e.id,player:p.email,slot}));
    }
    await commit(db,batch);send();
    const actual=await all(db,'SELECT pending_until FROM bookings WHERE id IN ('+ps.map(()=>'?').join(',')+')',...ps.map(p=>p.id));
    return json({ok:true,pending:actual.filter(p=>p.pending_until!=null).length,confirmed:actual.filter(p=>p.pending_until==null).length,verificationHours:minutes/60});
  }
  if(['booking/edit','booking/delete','booking/revoke'].includes(path)&&post){
    auth();const old=await one(db,'SELECT * FROM bookings WHERE id=?',b.id);if(!old)fail('Booking not found',404);if(!permitted(old,u,a))fail('You cannot manage this booking',403);
    const e=await event(db,old.event_id);const pending=old.pending_until!=null;
    if(!a&&path!=='booking/revoke'&&(!pending||e.status!=='active'))open(e);
    const batch=[...guard(db,e)];if(pending)batch.push(stmt(db,'INSERT INTO guard(ok) VALUES(EXISTS(SELECT 1 FROM bookings WHERE id=? AND pending_until>unixepoch()))',old.id),stmt(db,'DELETE FROM guard'));let action;
    if(path==='booking/revoke'){
      if(!u||old.email!==u.email)fail('Only the player can revoke creator access',403);
      action='Creator access removed';batch.push(stmt(db,'UPDATE bookings SET creator_access=0,updated_at=? WHERE id=?',now(),old.id));
    }else if(path==='booking/delete'){
      action='Booking cancelled';batch.push(stmt(db,'DELETE FROM verification_requests WHERE booking_id=?',old.id),stmt(db,'DELETE FROM bookings WHERE id=?',old.id),...notifyBooking(e,old,action),...await notifyWaiting(e));
    }else{
      const slot=Number(b.slot),name=clean(b.name,'name');if(!Number.isInteger(slot)||slot<0||slot>=slots(e))fail('Invalid tee time');
      if(!a&&slot!==old.slot)open(e);
      const em=b.email===undefined?old.email:email(b.email),emailChanged=em!==old.email;
      if(emailChanged&&!pending)fail('A confirmed booking email cannot be changed. Cancel and rebook if needed.',409);
      if(emailChanged){
        if(await dayBooking(db,e.date,em))fail('This email already has a booking on this date',409);
        const registered=await one(db,'SELECT verified FROM users WHERE email=?',em),newPending=registered?.verified!==1,deadline=now()+60*await C.verificationMinutes(db);
        if(newPending){
          if(!C.mailConfigured(env))fail('Email verification service is not configured. Ask the administrator.',503);
          await rate(db,'guest-verify:'+await hash(em),4,3600);
        }
        batch.push(stmt(db,'DELETE FROM verification_requests WHERE booking_id=?',old.id));
        if(newPending){const request=await C.verificationRequest(db,em,name,deadline,base,null,old.id);batch.push(stmt(db,"INSERT INTO users(email,name,verified) VALUES(?,?,0) ON CONFLICT(email) DO NOTHING",em,name),...request.statements)}
        batch.push(stmt(db,'UPDATE bookings SET slot=?,name=?,email=?,pending_until=CASE WHEN EXISTS(SELECT 1 FROM users WHERE email=? AND verified=1) THEN NULL ELSE ? END,updated_at=? WHERE id=?',slot,name,em,em,deadline,now(),old.id));
        action=newPending?'Pending booking email corrected':'Booking confirmed';
        if(!newPending)batch.push(...notifyBooking(e,{...old,slot,name,email:em},action));
      }else{
        const next={...old,slot,name};action=pending?'Pending booking updated':'Booking updated';
        batch.push(stmt(db,'UPDATE bookings SET slot=?,name=?,updated_at=? WHERE id=?',slot,name,now(),old.id));
        if(pending)batch.push(stmt(db,'UPDATE verification_requests SET name=? WHERE booking_id=?',name,old.id),stmt(db,'UPDATE users SET name=? WHERE email=? AND verified=0',name,old.email));
        else batch.push(...notifyBooking(e,next,action));
      }
      if(slot!==old.slot)batch.push(...await notifyWaiting(e));
    }
    batch.push(audit(db,actor(u,a),action,{id:old.id,event:e.id}));await commit(db,batch);send();return json({ok:true});
  }
  if(path==='waitlist/join'&&post){
    if(!u)fail('Sign in with your name and email first',401);const e=await event(db,b.event_id);open(e);
    if(await dayBooking(db,e.date,u.email))fail('You already have a booking on '+e.date+'. Only one booking per player per day is allowed.',409);
    const n=await one(db,'SELECT COUNT(*) AS n FROM bookings WHERE event_id=?',e.id);if(n.n<slots(e)*e.max_players)fail('A tee place is available. Book directly.',409);
    await commit(db,[...guard(db,e),stmt(db,'INSERT INTO waitlist(id,event_id,email,name,created_at) VALUES(?,?,?,?,?)',uuid(),e.id,u.email,u.name,now()),...notifyMail(db,u.email,'mYGolfBooking – waiting list','You are on the waiting list for '+e.title+' on '+e.date+'. We will notify you if a place becomes available. '+base)]);send();return json({ok:true});
  }
  if(path==='waitlist/delete'&&post){
    auth();const w=await one(db,'SELECT * FROM waitlist WHERE id=?',b.id);if(!w)fail('Waiting list entry not found',404);if(!a&&w.email!==u.email)fail('Not your waiting list entry',403);await run(db,'DELETE FROM waitlist WHERE id=?',w.id);return json({ok:true});
  }
  if(path==='admin/event/create'&&post){
    admin();const repeat=Number(b.repeat||1);if(!Number.isInteger(repeat)||repeat<1||repeat>12)fail('Create between 1 and 12 weekly events');
    const inputs=weeklyInputs(b,repeat),events=inputs.map(eventInput);
    await checkEventConflicts(db,inputs,events);
    const seriesId=events.length>1?uuid():null;const batch=[];for(const e of events){const id=uuid();batch.push(insertEvent(db,e,id,seriesId,repeat),audit(db,'admin','event created',{id,title:e.title,date:e.date,seriesId,repeat}))}
    try{await commit(db,batch)}catch(err){if(err.message==='Events overlap')await checkEventConflicts(db,inputs,events);throw err}return json({ok:true});
  }
  if(path==='admin/event/related'&&!post){
    admin();const e=await event(db,url.searchParams.get('id'));return json({event:publicEvent(e),related:(await relatedEvents(db,e)).map(publicEvent)});
  }
  if((path==='admin/event/preview'||path==='admin/event/update')&&post){
    admin();const olds=await selectedEvents(db,b);
    const inputs=olds.map((old,i)=>i?{...b,date:old.date,opens_at:shiftLocal(b.opens_at,dateDiff(old.date,b.date)),closes_at:shiftLocal(b.closes_at,dateDiff(old.date,b.date))}:b);
    const nexts=inputs.map(eventInput);
    if(path==='admin/event/update'){
      if(Number(b.revision)!==olds[0].revision||olds.slice(1).some(old=>!b.revisions||Number(b.revisions[old.id])!==old.revision))fail('Events or bookings changed. Review the reschedule again.',409);
    }
    const bookings=await Promise.all(olds.map(old=>all(db,'SELECT * FROM bookings WHERE event_id=? ORDER BY slot,created_at,id',old.id)));
    if(nexts.some(e=>e.is_draft)){
      for(let i=0;i<olds.length;i++)if(nexts[i].is_draft&&(bookings[i].length||(await one(db,'SELECT COUNT(*) AS n FROM waitlist WHERE event_id=?',olds[i].id)).n))fail('Cannot save as draft: '+olds[i].date+' has bookings or waiting-list entries. Resolve these first.',409);
    }
    const ids=olds.map(e=>e.id),minimumPlaces=Math.max(0,...bookings.map(bs=>bs.length));
    await checkEventConflicts(db,inputs,nexts,ids,minimumPlaces);
    for(let i=0;i<olds.length;i++){
      const old=olds[i],next=nexts[i];
      if(next.status==='active'&&(next.date!==old.date||old.status!=='active')){
        const conflict=await one(db,"SELECT 1 AS conflict FROM bookings own JOIN bookings other ON own.email=other.email COLLATE NOCASE JOIN events e ON e.id=other.event_id WHERE own.event_id=? AND e.id<>? AND e.status='active' AND e.date=? LIMIT 1",old.id,old.id,next.date);
        if(conflict)fail('Event change would give a player two bookings on the same date: '+next.date+'. Resolve the conflicting booking first.',409);
      }
    }
    const plans=olds.map((old,i)=>eventPlan(old,nexts[i],bookings[i]));
    const summary=olds.map((old,i)=>({id:old.id,date:nexts[i].date,old_date:old.date,from:C.fmt(old.first_tee)+' – '+C.fmt(old.last_tee),to:C.fmt(nexts[i].first_tee)+' – '+C.fmt(nexts[i].last_tee),slots:slots(nexts[i]),max_capacity:slots(nexts[i])*nexts[i].max_players,status:nexts[i].is_draft?'Draft':nexts[i].status==='cancelled'?'Cancelled':'Active',moved:plans[i].moves.length}));
    if(path==='admin/event/preview')return json({revision:olds[0].revision,revisions:Object.fromEntries(olds.map(e=>[e.id,e.revision])),preview:plans.flatMap((plan,i)=>plan.preview.map(p=>({...p,date:nexts[i].date}))),events:summary,slots:summary[0].slots,max_capacity:summary[0].max_capacity,moved:summary.reduce((n,e)=>n+e.moved,0)});
    const batch=olds.flatMap(e=>guard(db,e));
    for(let i=0;i<olds.length;i++){
      const old=olds[i],next=nexts[i],bs=bookings[i],plan=plans[i];
      for(const p of plan.moves)batch.push(stmt(db,'DELETE FROM bookings WHERE id=?',p.id));
      batch.push(stmt(db,'UPDATE events SET '+EVENT_COLS.map(k=>k+'=?').join(',')+',revision=revision+1 WHERE id=?',...EVENT_COLS.map(k=>next[k]),old.id));
      for(const p of plan.moves)batch.push(stmt(db,'INSERT INTO bookings(id,event_id,slot,name,email,creator_email,creator_access,created_at,updated_at,pending_until) VALUES(?,?,?,?,?,?,?,?,?,?)',p.id,p.event_id,p.slot,p.name,p.email,p.creator_email,p.creator_access,p.created_at,now(),p.pending_until));
      const changed=EVENT_COLS.some(k=>old[k]!==next[k]);
      if(changed)for(const p of bs){if(p.pending_until!=null)continue;const updated=plan.moves.find(x=>x.id===p.id)||p,action=next.status==='cancelled'?'Event cancelled':'Event details updated';batch.push(...notifyBooking(next,updated,action))}
      if(changed){const ws=await all(db,'SELECT email FROM waitlist WHERE event_id=?',old.id);for(const w of ws)batch.push(...notifyMail(db,w.email,'mYGolfBooking – event updated',next.title+' on '+next.date+' has changed ('+next.status+'). Check details: '+base));}
      batch.push(audit(db,'admin','event updated',{id:old.id,moved:plan.moves.length}));
    }
    try{await commit(db,batch)}catch(err){if(err.message==='Events overlap')await checkEventConflicts(db,inputs,nexts,ids,minimumPlaces);throw err}send();return json({ok:true,count:olds.length});
  }
  if(path==='admin/event/delete'&&post){
    admin();if(b.confirm!=='DELETE')fail('Explicit deletion confirmation required');
    const events=await selectedEvents(db,b),batch=events.flatMap(e=>guard(db,e));
    if(b.revisions&&events.some(e=>Number(b.revisions[e.id])!==e.revision))fail('Events or bookings changed. Review the deletion again.',409);
    for(const e of events){
      const bs=await all(db,'SELECT * FROM bookings WHERE event_id=?',e.id),ws=await all(db,'SELECT * FROM waitlist WHERE event_id=?',e.id);
      for(const p of bs)batch.push(...notifyBooking(e,p,'Event deleted and booking cancelled'));
      for(const w of ws)batch.push(...notifyMail(db,w.email,'mYGolfBooking – event deleted',e.title+' on '+e.date+' has been deleted. '+base));
      batch.push(stmt(db,'DELETE FROM events WHERE id=?',e.id),audit(db,'admin','event deleted',{id:e.id,bookings:bs.length}));
    }
    await commit(db,batch);send();return json({ok:true,count:events.length});
  }
  if(path==='admin/backup'&&!post){admin();const result=await db.batch(['events','bookings','waitlist'].map(t=>stmt(db,'SELECT * FROM '+t)));const [events,bookings,waitlist]=result.map(r=>r.results);return json({format:'mYGolfBooking-v15',exported_at:now(),events,bookings,waitlist})}
  if(path==='admin/restore'&&post){
    admin();if(b.confirm!=='RESTORE'||!['mYGolfBooking-v1','mYGolfBooking-v2','mYGolfBooking-v3','mYGolfBooking-v6','mYGolfBooking-v8','mYGolfBooking-v15'].includes(b.backup?.format))fail('Select a valid backup and confirm RESTORE');
    const data=b.backup;if(!['events','bookings','waitlist'].every(k=>Array.isArray(data[k])))fail('Invalid backup');
    const tables={events:['id',...EVENT_COLS,'revision','series_id','repeat_count'],bookings:['id','event_id','slot','email','name','creator_email','creator_access','created_at','updated_at','pending_until'],waitlist:['id','event_id','email','name','created_at']};
    // V1 backups used a single tee and no breaks.
    if(data.format==='mYGolfBooking-v1')data.events=data.events.map(e=>({...e,both_tees:0,break_start:null,break_end:null}));
    if(['mYGolfBooking-v1','mYGolfBooking-v2'].includes(data.format))data.events=data.events.map(e=>({...e,max_players:4}));
    if(!['mYGolfBooking-v6','mYGolfBooking-v8','mYGolfBooking-v15'].includes(data.format))data.events=data.events.map(e=>({...e,series_id:null}));
    if(!['mYGolfBooking-v8','mYGolfBooking-v15'].includes(data.format)){
      const counts=new Map();for(const e of data.events)if(e.series_id)counts.set(e.series_id,(counts.get(e.series_id)||0)+1);
      data.events=data.events.map(e=>({...e,is_draft:0,repeat_count:counts.get(e.series_id)||1}));
    }
    const occupiedEvents=new Set([...data.bookings,...data.waitlist].map(b=>b.event_id));
    for(const e of data.events){
      if(!Number.isInteger(e.repeat_count)||e.repeat_count<1||e.repeat_count>12)fail('Invalid repeat count in backup');
      if(e.is_draft&&occupiedEvents.has(e.id))fail('Draft events cannot contain bookings or waiting-list entries');
    }
    for(const e of data.events)if(e.series_id!==null&&(typeof e.series_id!=='string'||!/^[-a-f0-9]{36}$/.test(e.series_id)))fail('Invalid event series in backup');
    for(const id of new Set(data.events.map(e=>e.series_id).filter(Boolean)))if(data.events.filter(e=>e.series_id===id).length>12)fail('Invalid event series in backup');
    // Validate canonical identity and times before restoring; database triggers enforce capacity and overlap.
    for(const e of data.events){const validated=eventInput({...e,first_tee:C.fmt(e.first_tee),last_tee:C.fmt(e.last_tee),event_end:C.fmt(e.event_end),break_start:e.break_start==null?'':C.fmt(e.break_start),break_end:e.break_end==null?'':C.fmt(e.break_end),opens_at:asLocal(e.opens_at),closes_at:asLocal(e.closes_at)});if(EVENT_COLS.some(k=>validated[k]!==e[k]))fail('Invalid event in backup')}
    for(const p of [...data.bookings,...data.waitlist]){if(email(p.email)!==p.email||clean(p.name,'player name')!==p.name)fail('Invalid player in backup')}
    for(const p of data.bookings)if(p.creator_email!=='admin'&&email(p.creator_email)!==p.creator_email)fail('Invalid creator email');
    for(const p of data.bookings)if(p.pending_until!=null&&(!Number.isSafeInteger(p.pending_until)||p.pending_until<=0))fail('Invalid pending booking deadline in backup');
    data.bookings=data.bookings.filter(p=>p.pending_until==null||p.pending_until>now()).map(p=>({...p,pending_until:p.pending_until??null}));
    const invitations=[];
    for(const p of data.bookings)if(p.pending_until!=null){
      if((await one(db,'SELECT verified FROM users WHERE email=?',p.email))?.verified===1)p.pending_until=null;
      else{if(!C.mailConfigured(env))fail('Configure email delivery before restoring pending bookings',503);const request=await C.verificationRequest(db,p.email,p.name,p.pending_until,base,null,p.id);invitations.push(...request.statements)}
    }
    const batch=[stmt(db,'DELETE FROM waitlist'),stmt(db,'DELETE FROM bookings'),stmt(db,'DELETE FROM events'),stmt(db,'DELETE FROM reminders'),stmt(db,"DELETE FROM outbox WHERE sent_at IS NULL AND (verification_id IS NULL OR verification_id IN (SELECT id FROM verification_requests WHERE booking_id IS NOT NULL))"),stmt(db,'DELETE FROM verification_requests WHERE booking_id IS NOT NULL')];
    for(const [table,cols] of Object.entries(tables))batch.push(stmt(db,'INSERT INTO '+table+'('+cols.join(',')+') SELECT '+cols.map(c=>"json_extract(value, '$."+c+"')").join(',')+' FROM json_each(?)',JSON.stringify(data[table])));
    batch.push(...invitations,audit(db,'admin','backup restored',{events:data.events.length,bookings:data.bookings.length}));await commit(db,batch);return json({ok:true});
  }
  if(path==='admin/verification-settings'&&!post){admin();return json({hours:(await C.verificationMinutes(db))/60})}
  if(path==='admin/verification-settings'&&post){
    admin();const minutes=Number(b.hours)*60;if(!Number.isInteger(minutes)||minutes<15||minutes>4320)fail('Enter a verification window between 0.25 and 72 hours');
    await run(db,"INSERT INTO app_settings(key,value) VALUES('verification_minutes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",minutes);
    return json({ok:true,hours:minutes/60});
  }
  if(path==='admin/unverified'&&!post){
    admin();const rows=await all(db,"WITH candidates AS (SELECT email FROM users WHERE verified=0 UNION SELECT email FROM verification_requests WHERE expires>unixepoch() UNION SELECT email FROM bookings WHERE pending_until IS NOT NULL) SELECT c.email,COALESCE((SELECT name FROM users WHERE email=c.email),(SELECT name FROM verification_requests WHERE email=c.email ORDER BY expires DESC LIMIT 1),(SELECT name FROM bookings WHERE email=c.email LIMIT 1),'') AS name,(SELECT COUNT(*) FROM bookings WHERE email=c.email AND pending_until IS NOT NULL) AS pending,(SELECT COUNT(*) FROM bookings WHERE email=c.email AND pending_until IS NULL) AS confirmed,(SELECT COUNT(*) FROM verification_requests WHERE email=c.email AND expires>unixepoch()) AS requests FROM candidates c WHERE NOT EXISTS(SELECT 1 FROM users WHERE email=c.email AND verified=1) ORDER BY c.email");
    return json({users:rows});
  }
  if(path==='admin/unverified/delete'&&post){
    admin();const em=email(b.email);if(b.confirm!=='DELETE')fail('Confirm cleanup');
    if((await one(db,'SELECT verified FROM users WHERE email=?',em))?.verified===1)fail('This player has already verified. Refresh the list.',409);
    await commit(db,[stmt(db,'INSERT INTO guard(ok) VALUES(NOT EXISTS(SELECT 1 FROM users WHERE email=? AND verified=1))',em),stmt(db,'DELETE FROM guard'),stmt(db,'DELETE FROM outbox WHERE recipient=? AND sent_at IS NULL',em),stmt(db,'DELETE FROM verification_requests WHERE email=?',em),stmt(db,'DELETE FROM bookings WHERE email=? AND pending_until IS NOT NULL',em),stmt(db,'DELETE FROM sessions WHERE email=? AND role=\'user\'',em),stmt(db,'DELETE FROM users WHERE email=? AND verified=0',em),audit(db,'admin','unverified player cleaned',{email:em})]);return json({ok:true});
  }
  if(path==='admin/mail'&&!post){
    admin();const filter="sent_at IS NULL AND ((verification_id IS NOT NULL AND "+C.validVerification+") OR (verification_id IS NULL AND subject<>'mYGolfBooking – verify your email' AND EXISTS(SELECT 1 FROM users WHERE email=outbox.recipient AND email_notifications=1)))";
    return json({configured:C.mailConfigured(env),enabled,pending:await one(db,'SELECT COUNT(*) AS n FROM outbox WHERE '+filter),verificationPending:await one(db,'SELECT COUNT(*) AS n FROM outbox WHERE '+filter+' AND verification_id IS NOT NULL'),failed:await all(db,'SELECT recipient,subject,attempts,last_error FROM outbox WHERE '+filter+' AND last_error IS NOT NULL ORDER BY created_at DESC LIMIT 20')});
  }
  if(path==='admin/mail/retry'&&post){admin();return json(await C.flush(env,20))}
  if(path==='admin/audit'&&!post){admin();return json({rows:await all(db,'SELECT * FROM audit ORDER BY id DESC LIMIT 100')})}
  fail('Endpoint not found',404);
 }catch(e){if(!e.status)console.error(e);return json({error:e.status?e.message:'Unexpected server error. Check Cloudflare logs and database setup.',...(Array.isArray(e.suggestions)?{suggestions:e.suggestions}:{})},e.status||500)}
}
