import * as C from '../../lib/core.js';
const {all,one,run,stmt,guard,audit,mail,now,uuid,fail,clean,email,eventInput,slots,tee,eventStatus,open,message,hash,secret,eventPlan,asLocal}=C;
const EVENT_COLS=['title','course','date','first_tee','last_tee','interval','event_end','opens_at','closes_at','start_at','end_at','start_hole','both_tees','break_start','break_end','holes','notes','status','max_players'];
const insertEvent=(db,e,id=uuid())=>stmt(db,'INSERT INTO events(id,'+EVENT_COLS.join(',')+') VALUES('+Array(EVENT_COLS.length+1).fill('?').join(',')+')',id,...EVENT_COLS.map(k=>e[k]));
const cookie=(name,value,age)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const json=(v,status=200,headers={})=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
function getCookie(req,name){return (req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)}
async function session(db,req,role){const t=getCookie(req,role==='admin'?'mg_admin':'mg_user');if(!t)return null;return one(db,'SELECT s.email,s.role,u.name FROM sessions s LEFT JOIN users u ON s.email=u.email WHERE hash=? AND role=? AND expires>?',await hash(t),role,now())}
async function rate(db,key,max,period){const bucket=Math.floor(now()/period);const r=await one(db,'INSERT INTO rate_limits(key,bucket,hits) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN bucket=excluded.bucket THEN hits+1 ELSE 1 END,bucket=excluded.bucket RETURNING hits',key,bucket);if(r.hits>max)fail('Too many attempts. Please try again later.',429)}
const actor=(u,a)=>a?'admin':u.email;
const permitted=(b,u,a)=>!!(a||u&&(b.email===u.email||(b.creator_email===u.email&&b.creator_access)));
const privateBooking=(b,u,a)=>({...b,canManage:permitted(b,u,a),isOwner:!!(u&&b.email===u.email),canRevoke:!!(u&&b.email===u.email&&b.creator_email!==b.email&&b.creator_email!=='admin'&&b.creator_access),email:permitted(b,u,a)?b.email:undefined,creator_email:a||u&&b.creator_email===u.email?b.creator_email:undefined,creator_access:permitted(b,u,a)?b.creator_access:undefined});
const publicEvent=e=>({...e,booking_status:eventStatus(e),tee_count:slots(e),max_capacity:slots(e)*e.max_players,tee_groups:C.teeGroups(e),opens_local:asLocal(e.opens_at),closes_local:asLocal(e.closes_at)});
async function event(db,id){const e=await one(db,'SELECT * FROM events WHERE id=?',id);if(!e)fail('Event not found',404);return e}
const playerMail=(db,e,b,base,action)=>mail(db,b.email,'mYGolfBooking – '+action,message(e,b,base,action));
const creatorMail=(db,e,b,base,action)=>b.creator_email!==b.email&&b.creator_access&&b.creator_email!=='admin'?[mail(db,b.creator_email,'mYGolfBooking – '+action,message(e,b,base,action))]:[];
async function waitingMail(db,e,base){const list=await all(db,'SELECT email FROM waitlist WHERE event_id=? ORDER BY created_at',e.id);return list.map(w=>mail(db,w.email,'mYGolfBooking – place may be available',e.title+' on '+e.date+' may have a free tee place. Bookings are first come, first served: '+base))}
async function commit(db,arr){try{await db.batch(arr)}catch(e){let s=String(e.message);if((s.includes('guard.ok')||s.includes('CHECK constraint failed: ok=1')))fail('Event changed. Refresh and try again.',409);if(s.includes('UNIQUE constraint failed: bookings'))fail('This email already has a booking for this event.',409);if(s.includes('UNIQUE constraint failed: waitlist'))fail('Already on the waiting list.',409);for(const reason of ['Events overlap','Tee time already full','Invalid tee time','Revised schedule cannot hold all bookings','Player already booked'])if(s.includes(reason))fail(reason,409);throw e}}
export async function onRequest(ctx){
 const {request:req,env}=ctx;const db=env.DB;const url=new URL(req.url),path=url.pathname.replace(/^\/api\/?/,'').replace(/\/$/,'');const base=(env.APP_ORIGIN||url.origin).replace(/\/$/,'');
 const post=req.method==='POST';let b={};
 try{
  if(!db)fail('Database binding DB is not configured.',503);
  if(!['GET','POST'].includes(req.method))fail('Method not allowed',405);
  if(post){if(req.headers.get('Origin')!==url.origin)fail('Invalid request origin',403);if(!req.headers.get('Content-Type')?.includes('application/json'))fail('Expected JSON',415);const raw=await req.text();if(raw.length>3000000)fail('Request is too large',413);try{b=JSON.parse(raw)}catch{fail('Invalid JSON')}if(!b||typeof b!=='object'||Array.isArray(b))fail('Invalid request')}
  const u=await session(db,req,'user'),a=await session(db,req,'admin');
  const admin=()=>{if(!a)fail('Admin access required',403)};
  const auth=()=>{if(!u&&!a)fail('Verify your email first',401)};
  const ip=req.headers.get('CF-Connecting-IP')||'unknown';
  const send=()=>{if(ctx.waitUntil)ctx.waitUntil(C.flush(env).catch(()=>{}))};
  if(path==='me'&&!post)return json({user:u?{email:u.email,name:u.name}:null,admin:!!a,emailConfigured:!!(env.RESEND_API_KEY&&env.MAIL_FROM)});
  if(path==='verify/request'&&post){
    if(!env.RESEND_API_KEY||!env.MAIL_FROM)fail('Email service is not configured. Ask the administrator.',503);
    const em=email(b.email),name=clean(b.name,'player name');
    await rate(db,'verify-ip:'+await hash(ip),12,3600);await rate(db,'verify-email:'+await hash(em),4,3600);
    const token=secret();
    await commit(db,[stmt(db,'DELETE FROM challenges WHERE expires<?',now()),stmt(db,'INSERT INTO challenges(hash,email,name,expires) VALUES(?,?,?,?)',await hash(token),em,name,now()+1200),mail(db,em,'mYGolfBooking – verify your email','Open this link within 20 minutes and confirm your email on the app:\n'+base+'/#verify='+token+'\n\nIf you did not request this link, ignore this message.')]);
    send();return json({ok:true});
  }
  if(path==='verify/confirm'&&post){
    const token=clean(b.token,'verification token',64);if(!/^[a-f0-9]{64}$/.test(token))fail('Invalid verification link');
    await rate(db,'confirm:'+await hash(ip),30,900);
    const h=await hash(token),ch=await one(db,'SELECT * FROM challenges WHERE hash=? AND expires>?',h,now());if(!ch)fail('Verification link expired or already used',410);
    const sessionToken=secret();
    await commit(db,[stmt(db,'INSERT INTO guard(ok) VALUES(EXISTS(SELECT 1 FROM challenges WHERE hash=? AND expires>?))',h,now()),stmt(db,'DELETE FROM guard'),stmt(db,'DELETE FROM challenges WHERE hash=?',h),stmt(db,'INSERT INTO users(email,name,verified) VALUES(?,?,1) ON CONFLICT(email) DO UPDATE SET name=excluded.name,verified=1',ch.email,ch.name),stmt(db,'INSERT INTO sessions(hash,email,role,expires) VALUES(?,?,\'user\',?)',await hash(sessionToken),ch.email,now()+90*86400)]);
    return json({ok:true},200,{'Set-Cookie':cookie('mg_user',sessionToken,90*86400)});
  }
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
    const rows=await all(db,'SELECT e.*, (SELECT COUNT(*) FROM bookings WHERE event_id=e.id) AS booked, (SELECT COUNT(*) FROM waitlist WHERE event_id=e.id) AS waiting FROM events e WHERE date LIKE ? ORDER BY date,first_tee',month+'%');
    return json({events:rows.map(publicEvent)});
  }
  if(path==='event'&&!post){
    const e=await event(db,url.searchParams.get('id')),bs=await all(db,'SELECT * FROM bookings WHERE event_id=? ORDER BY slot,created_at,id',e.id),ws=await all(db,'SELECT * FROM waitlist WHERE event_id=? ORDER BY created_at',e.id);
    return json({event:publicEvent(e),bookings:bs.map(x=>privateBooking(x,u,a)),waiting:ws.map(w=>({id:w.id,name:w.name,canManage:!!(a||u&&w.email===u.email),email:a||u&&w.email===u.email?w.email:undefined}))});
  }
  if(path==='mine'&&!post){
    if(!u)return json({bookings:[],waiting:[]});
    return json({bookings:await all(db,'SELECT b.*,e.title,e.course,e.date,e.first_tee,e.last_tee,e.interval,e.start_hole,e.both_tees,e.break_start,e.break_end,e.status,e.closes_at,e.opens_at,e.end_at FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.email=? OR (b.creator_email=? AND b.creator_access=1) ORDER BY e.date DESC,b.slot',u.email,u.email),waiting:await all(db,'SELECT w.*,e.title,e.date,e.course FROM waitlist w JOIN events e ON e.id=w.event_id WHERE w.email=? ORDER BY e.date DESC',u.email)});
  }
  if(path==='book'&&post){
    auth();const e=await event(db,b.event_id);if(!a)open(e);else if(e.status==='cancelled')fail('Event is cancelled');
    const slot=Number(b.slot);if(!Number.isInteger(slot)||slot<0||slot>=slots(e))fail('Invalid tee time');
    if(!Array.isArray(b.players)||!b.players.length||b.players.length>e.max_players)fail('Enter between 1 and '+e.max_players+' players');
    if(!a)await rate(db,'book:'+await hash(u.email),30,3600);
    const ps=b.players.map(p=>({id:uuid(),event_id:e.id,slot,name:clean(p.name,'player name'),email:email(p.email),creator_email:u?.email||'admin',creator_access:1,created_at:now(),updated_at:now()}));if(new Set(ps.map(p=>p.email)).size!==ps.length)fail('Each player needs a different email');
    const batch=[...guard(db,e)];for(const p of ps){batch.push(stmt(db,'INSERT INTO bookings(id,event_id,slot,name,email,creator_email,creator_access,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',p.id,p.event_id,p.slot,p.name,p.email,p.creator_email,p.creator_access,p.created_at,p.updated_at),playerMail(db,e,p,base,'Booking confirmed'),...creatorMail(db,e,p,base,'Booking confirmed'),audit(db,actor(u,a),'book',{id:p.id,event:e.id,player:p.email,slot}));}
    await commit(db,batch);send();return json({ok:true});
  }
  if(['booking/edit','booking/delete','booking/revoke'].includes(path)&&post){
    auth();const old=await one(db,'SELECT * FROM bookings WHERE id=?',b.id);if(!old)fail('Booking not found',404);if(!permitted(old,u,a))fail('You cannot manage this booking',403);
    const e=await event(db,old.event_id);if(!a&&path!=='booking/revoke')open(e);
    const batch=[...guard(db,e)];let action;
    if(path==='booking/revoke'){
      if(!u||old.email!==u.email)fail('Only the player can revoke creator access',403);
      action='Creator access removed';batch.push(stmt(db,'UPDATE bookings SET creator_access=0,updated_at=? WHERE id=?',now(),old.id));
    }else if(path==='booking/delete'){
      action='Booking cancelled';batch.push(stmt(db,'DELETE FROM bookings WHERE id=?',old.id),playerMail(db,e,old,base,action),...creatorMail(db,e,old,base,action),...await waitingMail(db,e,base));
    }else{
      const slot=Number(b.slot),name=clean(b.name,'name');if(!Number.isInteger(slot)||slot<0||slot>=slots(e))fail('Invalid tee time');
      const next={...old,slot,name};action='Booking updated';batch.push(stmt(db,'UPDATE bookings SET slot=?,name=?,updated_at=? WHERE id=?',slot,name,now(),old.id),playerMail(db,e,next,base,action),...creatorMail(db,e,next,base,action));if(slot!==old.slot)batch.push(...await waitingMail(db,e,base));
    }
    batch.push(audit(db,actor(u,a),action,{id:old.id,event:e.id}));await commit(db,batch);send();return json({ok:true});
  }
  if(path==='waitlist/join'&&post){
    if(!u)fail('Verify your email first',401);const e=await event(db,b.event_id);open(e);
    const n=await one(db,'SELECT COUNT(*) AS n FROM bookings WHERE event_id=?',e.id);if(n.n<slots(e)*e.max_players)fail('A tee place is available. Book directly.',409);
    await commit(db,[...guard(db,e),stmt(db,'INSERT INTO waitlist(id,event_id,email,name,created_at) VALUES(?,?,?,?,?)',uuid(),e.id,u.email,u.name,now()),mail(db,u.email,'mYGolfBooking – waiting list','You are on the waiting list for '+e.title+' on '+e.date+'. We will notify you if a place becomes available. '+base)]);send();return json({ok:true});
  }
  if(path==='waitlist/delete'&&post){
    auth();const w=await one(db,'SELECT * FROM waitlist WHERE id=?',b.id);if(!w)fail('Waiting list entry not found',404);if(!a&&w.email!==u.email)fail('Not your waiting list entry',403);await run(db,'DELETE FROM waitlist WHERE id=?',w.id);return json({ok:true});
  }
  if(path==='admin/event/create'&&post){
    admin();const first=eventInput(b),repeat=Number(b.repeat||1);if(!Number.isInteger(repeat)||repeat<1||repeat>12)fail('Create between 1 and 12 weekly events');
    const shift=(s,days)=>{let d=new Date(s.slice(0,10)+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)+s.slice(10)};
    const batch=[];for(let i=0;i<repeat;i++){const e=i?eventInput({...b,date:shift(b.date,i*7),opens_at:b.opens_at?shift(b.opens_at,i*7):undefined,closes_at:b.closes_at?shift(b.closes_at,i*7):undefined}):first;const id=uuid();batch.push(insertEvent(db,e,id),audit(db,'admin','event created',{id,title:e.title,date:e.date}))}
    await commit(db,batch);return json({ok:true});
  }
  if((path==='admin/event/preview'||path==='admin/event/update')&&post){
    admin();const old=await event(db,b.id),next=eventInput(b);
    if(path==='admin/event/update'&&Number(b.revision)!==old.revision)fail('Bookings changed. Review the reschedule again.',409);
    const overlap=(await all(db,"SELECT * FROM events WHERE id<>? AND status='active' AND date=?",old.id,next.date)).find(e=>C.overlaps(e,next));if(next.status==='active'&&overlap)fail('Overlaps with '+overlap.title,409);
    const bs=await all(db,'SELECT * FROM bookings WHERE event_id=? ORDER BY slot,created_at,id',old.id),plan=eventPlan(old,next,bs);
    if(path==='admin/event/preview')return json({revision:old.revision,preview:plan.preview,slots:slots(next),max_capacity:slots(next)*next.max_players,moved:plan.moves.length});
    const batch=[...guard(db,old)];
    // Move affected groups atomically: remove moving rows first, update event, then reinsert.
    for(const p of plan.moves)batch.push(stmt(db,'DELETE FROM bookings WHERE id=?',p.id));
    batch.push(stmt(db,'UPDATE events SET '+EVENT_COLS.map(k=>k+'=?').join(',')+',revision=revision+1 WHERE id=?',...EVENT_COLS.map(k=>next[k]),old.id));
    for(const p of plan.moves)batch.push(stmt(db,'INSERT INTO bookings(id,event_id,slot,name,email,creator_email,creator_access,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',p.id,p.event_id,p.slot,p.name,p.email,p.creator_email,p.creator_access,p.created_at,now()));
    const changed=EVENT_COLS.some(k=>old[k]!==next[k]);
    if(changed)for(const p of bs){const updated=plan.moves.find(x=>x.id===p.id)||p,action=next.status==='cancelled'?'Event cancelled':'Event details updated';batch.push(playerMail(db,next,updated,base,action),...creatorMail(db,next,updated,base,action))}
    if(changed){const ws=await all(db,'SELECT email FROM waitlist WHERE event_id=?',old.id);for(const w of ws)batch.push(mail(db,w.email,'mYGolfBooking – event updated',next.title+' on '+next.date+' has changed ('+next.status+'). Check details: '+base));}
    batch.push(audit(db,'admin','event updated',{id:old.id,moved:plan.moves.length}));await commit(db,batch);send();return json({ok:true});
  }
  if(path==='admin/event/delete'&&post){
    admin();const e=await event(db,b.id),bs=await all(db,'SELECT * FROM bookings WHERE event_id=?',e.id),ws=await all(db,'SELECT * FROM waitlist WHERE event_id=?',e.id);
    if(b.confirm!=='DELETE')fail('Explicit deletion confirmation required');const batch=[...guard(db,e)];
    for(const p of bs)batch.push(playerMail(db,e,p,base,'Event deleted and booking cancelled'),...creatorMail(db,e,p,base,'Event deleted and booking cancelled'));
    for(const w of ws)batch.push(mail(db,w.email,'mYGolfBooking – event deleted',e.title+' on '+e.date+' has been deleted. '+base));
    batch.push(stmt(db,'DELETE FROM events WHERE id=?',e.id),audit(db,'admin','event deleted',{id:e.id,bookings:bs.length}));await commit(db,batch);send();return json({ok:true});
  }
  if(path==='admin/backup'&&!post){admin();const result=await db.batch(['events','bookings','waitlist'].map(t=>stmt(db,'SELECT * FROM '+t)));const [events,bookings,waitlist]=result.map(r=>r.results);return json({format:'mYGolfBooking-v3',exported_at:now(),events,bookings,waitlist})}
  if(path==='admin/restore'&&post){
    admin();if(b.confirm!=='RESTORE'||!['mYGolfBooking-v1','mYGolfBooking-v2','mYGolfBooking-v3'].includes(b.backup?.format))fail('Select a valid backup and confirm RESTORE');
    const data=b.backup;if(!['events','bookings','waitlist'].every(k=>Array.isArray(data[k])))fail('Invalid backup');
    const tables={events:['id',...EVENT_COLS,'revision'],bookings:['id','event_id','slot','email','name','creator_email','creator_access','created_at','updated_at'],waitlist:['id','event_id','email','name','created_at']};
    // V1 backups used a single tee and no breaks.
    if(data.format==='mYGolfBooking-v1')data.events=data.events.map(e=>({...e,both_tees:0,break_start:null,break_end:null}));
    if(data.format!=='mYGolfBooking-v3')data.events=data.events.map(e=>({...e,max_players:4}));
    // Validate canonical identity and times before restoring; database triggers enforce capacity and overlap.
    for(const e of data.events){const validated=eventInput({...e,first_tee:C.fmt(e.first_tee),last_tee:C.fmt(e.last_tee),event_end:C.fmt(e.event_end),break_start:e.break_start==null?'':C.fmt(e.break_start),break_end:e.break_end==null?'':C.fmt(e.break_end),opens_at:asLocal(e.opens_at),closes_at:asLocal(e.closes_at)});if(EVENT_COLS.some(k=>validated[k]!==e[k]))fail('Invalid event in backup')}
    for(const p of [...data.bookings,...data.waitlist]){if(email(p.email)!==p.email||clean(p.name,'player name')!==p.name)fail('Invalid player in backup')}
    for(const p of data.bookings)if(p.creator_email!=='admin'&&email(p.creator_email)!==p.creator_email)fail('Invalid creator email');
    const batch=[stmt(db,'DELETE FROM waitlist'),stmt(db,'DELETE FROM bookings'),stmt(db,'DELETE FROM events'),stmt(db,'DELETE FROM reminders'),stmt(db,"DELETE FROM outbox WHERE sent_at IS NULL AND subject<>'mYGolfBooking – verify your email'")];
    for(const [table,cols] of Object.entries(tables))batch.push(stmt(db,'INSERT INTO '+table+'('+cols.join(',')+') SELECT '+cols.map(c=>"json_extract(value, '$."+c+"')").join(',')+' FROM json_each(?)',JSON.stringify(data[table])));
    batch.push(audit(db,'admin','backup restored',{events:data.events.length,bookings:data.bookings.length}));await commit(db,batch);return json({ok:true});
  }
  if(path==='admin/mail'&&!post){admin();return json({configured:!!(env.RESEND_API_KEY&&env.MAIL_FROM),pending:await one(db,'SELECT COUNT(*) AS n FROM outbox WHERE sent_at IS NULL'),failed:await all(db,'SELECT subject,attempts,last_error FROM outbox WHERE last_error IS NOT NULL AND sent_at IS NULL ORDER BY created_at DESC LIMIT 20')})}
  if(path==='admin/mail/retry'&&post){admin();return json(await C.flush(env,20))}
  if(path==='admin/audit'&&!post){admin();return json({rows:await all(db,'SELECT * FROM audit ORDER BY id DESC LIMIT 100')})}
  fail('Endpoint not found',404);
 }catch(e){if(!e.status)console.error(e);return json({error:e.status?e.message:'Unexpected server error. Check Cloudflare logs and database setup.'},e.status||500)}
}
