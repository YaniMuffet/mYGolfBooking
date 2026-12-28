import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/[[path]].js';
import {LocalDB} from './local-db.js';
import {now,asLocal,localToEpoch,hash,secret,fmt,eventPlan} from '../lib/core.js';
const db=new LocalDB(),env={DB:db,ADMIN_PASSWORD:'a-long-test-password',APP_ORIGIN:'https://test.local'};
const base=env.APP_ORIGIN;
let admin='',alice='',bob='',charlie='',eventId='',revision=0,bookingId='';
async function call(path,data,cookie=''){const headers={Cookie:cookie};if(data!==undefined)Object.assign(headers,{Origin:base,'Content-Type':'application/json'});const r=await onRequest({env,request:new Request(base+'/api/'+path,{method:data===undefined?'GET':'POST',headers,body:data===undefined?undefined:JSON.stringify(data)})});let body=await r.json();return {status:r.status,body,cookie:r.headers.get('set-cookie')?.split(';')[0]}}
async function user(email,name){const t=secret();db.db.prepare('INSERT INTO users(email,name,verified) VALUES(?,?,1)').run(email,name);db.db.prepare("INSERT INTO sessions(hash,email,role,expires) VALUES(?,?,'user',?)").run(await hash(t),email,now()+86400);return 'mg_user='+t}
const tomorrow=asLocal(now()+2*86400).slice(0,10), month=tomorrow.slice(0,7);
const event={title:'Social golf',course:'North Course',date:tomorrow,first_tee:'07:00',last_tee:'07:16',interval:8,event_end:'12:00',opens_at:asLocal(now()-86400),closes_at:tomorrow+'T06:30',start_hole:1,holes:'18',status:'active',notes:'Bring clubs'};
test('timezone and admin authentication',async()=>{
 assert.equal(localToEpoch('2027-01-06T07:00'),Date.parse('2027-01-05T20:00:00Z')/1000);
 assert.equal(localToEpoch('2027-07-06T07:00'),Date.parse('2027-07-05T21:00:00Z')/1000);
 assert.throws(()=>localToEpoch('2027-10-03T02:30'));
 assert.equal((await call('admin/event/create',event)).status,403);
 assert.equal((await call('admin/unlock',{password:'wrong'})).status,403);
 let r=await call('admin/unlock',{password:env.ADMIN_PASSWORD});assert.equal(r.status,200);admin=r.cookie;
 alice=await user('alice@example.com','Alice');bob=await user('bob@example.com','Bob');charlie=await user('charlie@example.com','Charlie');
});
test('event creation, overlap rejection, adjacency, booking windows',async()=>{
 assert.equal((await call('admin/event/create',event,admin)).status,200);
 let r=await call('events?month='+month);eventId=r.body.events[0].id;
 assert.equal((await call('admin/event/create',{...event,title:'Overlaps',first_tee:'11:00',last_tee:'11:16',event_end:'14:00'},admin)).status,409);
 assert.equal((await call('admin/event/create',{...event,title:'Afternoon',first_tee:'12:00',last_tee:'12:16',event_end:'16:00'},admin)).status,200);
 assert.equal((await call('admin/event/create',{...event,closes_at:tomorrow+'T08:00'},admin)).status,400);
});
test('guest ownership, 4-seat cap, duplicate prevention, privacy',async()=>{
 let r=await call('book',{event_id:eventId,slot:0,players:[{name:'Alice',email:'ALICE@example.com'},{name:'Bob',email:'bob@example.com'},{name:'Guest 3',email:'g3@example.com'},{name:'Guest 4',email:'g4@example.com'}]},alice);assert.equal(r.status,200,JSON.stringify(r.body));
 r=await call('book',{event_id:eventId,slot:0,players:[{name:'Charlie',email:'charlie@example.com'}]},charlie);assert.equal(r.status,409);
 r=await call('book',{event_id:eventId,slot:1,players:[{name:'Bob duplicate',email:'bob@example.com'}]},charlie);assert.equal(r.status,409);
 r=await call('event?id='+eventId);assert.equal(r.body.bookings.length,4);assert.ok(r.body.bookings.every(p=>!p.email&&!p.creator_email&&!p.canManage));
 r=await call('event?id='+eventId,undefined,bob);const b=r.body.bookings.find(p=>p.name==='Bob');assert.equal(b.isOwner,true);assert.equal(b.canManage,true);assert.equal(b.email,'bob@example.com');bookingId=b.id;
 assert.equal((await call('booking/delete',{id:bookingId},charlie)).status,403);
 assert.equal((await call('booking/edit',{id:bookingId,name:'Bobby',slot:1},alice)).status,200);
 assert.equal((await call('booking/revoke',{id:bookingId},bob)).status,200);
 assert.equal((await call('booking/delete',{id:bookingId},alice)).status,403);
 assert.equal((await call('booking/edit',{id:bookingId,name:'Bob',slot:2},bob)).status,200);
 assert.equal((await call('mine',undefined,bob)).body.bookings[0].email,'bob@example.com');
});
test('reschedule with occupied eliminated slot; no lost bookings; stale preview rejected',async()=>{
 let r=await call('admin/event/preview',{...event,id:eventId,last_tee:'07:10',interval:10},admin);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.moved,1);revision=r.body.revision;
 r=await call('admin/event/update',{...event,id:eventId,last_tee:'07:10',interval:10,revision},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 r=await call('event?id='+eventId);assert.equal(r.body.bookings.length,4);assert.ok(r.body.bookings.every(b=>b.slot<2));
 assert.equal((await call('admin/event/update',{...event,id:eventId,last_tee:'07:10',interval:10,revision},admin)).status,409);
 assert.equal((await call('book',{event_id:eventId,slot:1,players:[{name:'Charlie',email:'charlie@example.com'}]},charlie)).status,200);
 assert.equal((await call('admin/event/preview',{...event,id:eventId,last_tee:'07:00'},admin)).status,409);
});
test('close window and enforce ownership; admin override; waitlist and release',async()=>{
 const e=(await call('event?id='+eventId)).body.event;
 const edited={...event,id:eventId,last_tee:'07:10',interval:10,closes_at:asLocal(now()-60),opens_at:asLocal(now()-86400),revision:e.revision};
 assert.equal((await call('admin/event/update',edited,admin)).status,200);
 assert.equal((await call('booking/delete',{id:bookingId},bob)).status,409);
 let r=await call('event?id='+eventId);assert.equal(r.body.event.booking_status,'Closed');
 assert.equal((await call('admin/event/update',{...edited,closes_at:tomorrow+'T06:30',revision:r.body.event.revision},admin)).status,200);
 r=await call('event?id='+eventId);for(let s=0;s<2;s++){let available=4-r.body.bookings.filter(x=>x.slot===s).length;if(available){let p=Array.from({length:available},(_,i)=>({name:'Fill '+s+i,email:'f'+s+i+'@example.com'}));assert.equal((await call('book',{event_id:eventId,slot:s,players:p},admin)).status,200)}}
 const waiter=await user('wait@example.com','Waiter');assert.equal((await call('waitlist/join',{event_id:eventId},waiter)).status,200);
 assert.equal((await call('booking/delete',{id:bookingId},bob)).status,200);assert.ok(db.db.prepare("SELECT * FROM outbox WHERE recipient='wait@example.com' AND subject LIKE '%place may%'").get());
});
test('email verification token is one time and signout works',async()=>{
 const t=secret();db.db.prepare('INSERT INTO challenges(hash,email,name,expires) VALUES(?,?,?,?)').run(await hash(t),'verify@example.com','Verify',now()+100);
 let r=await call('verify/confirm',{token:t});assert.equal(r.status,200);assert.equal((await call('me',undefined,r.cookie)).body.user.email,'verify@example.com');assert.equal((await call('verify/confirm',{token:t})).status,410);assert.equal((await call('signout',{role:'user'},r.cookie)).status,200);assert.equal((await call('me',undefined,r.cookie)).body.user,null);
});
test('backup/restore, recurring events, delete & audit',async()=>{
 let r=await call('admin/backup',undefined,admin);assert.equal(r.status,200);let backup=r.body;
 assert.equal((await call('admin/restore',{backup,confirm:'RESTORE'},admin)).status,200);
 assert.equal((await call('event?id='+eventId)).body.bookings.length,7);
 assert.equal((await call('admin/event/delete',{id:eventId,confirm:'DELETE'},admin)).status,200);
 assert.equal((await call('event?id='+eventId)).status,404);
 assert.equal((await call('admin/event/create',{...event,repeat:2},admin)).status,200);
 assert.ok((await call('admin/audit',undefined,admin)).body.rows.length);
});
test('email verification request and queued provider delivery (mock)',async()=>{
 const originalFetch=globalThis.fetch;const requests=[];globalThis.fetch=async(url,opts)=>{requests.push({url,headers:opts.headers,body:JSON.parse(opts.body)});return new Response(JSON.stringify({id:'mock'}),{status:200})};
 const wait=[];try{
  const req=new Request(base+'/api/verify/request',{method:'POST',headers:{Origin:base,'Content-Type':'application/json','CF-Connecting-IP':'127.0.0.2'},body:JSON.stringify({email:'delivery@example.com',name:'Delivery Test'})});
  const r=await onRequest({request:req,env:{...env,RESEND_API_KEY:'mock-only',MAIL_FROM:'mYGolfBooking <test@example.com>'},waitUntil:p=>wait.push(p)});assert.equal(r.status,200);await Promise.all(wait);
  const verified=requests.find(x=>x.body.to[0]==='delivery@example.com');assert.ok(verified);assert.match(verified.body.text,/#verify=[a-f0-9]{64}/);
  assert.ok(verified.headers['Idempotency-Key']);assert.ok(db.db.prepare("SELECT sent_at FROM outbox WHERE recipient='delivery@example.com'").get().sent_at);
 }finally{globalThis.fetch=originalFetch}
});
test('strict origin and capacity constraint independent of client',async()=>{
 const r=await onRequest({request:new Request(base+'/api/admin/unlock',{method:'POST',headers:{Origin:'https://unrelated.example','Content-Type':'application/json'},body:JSON.stringify({password:env.ADMIN_PASSWORD})}),env});assert.equal(r.status,403);
 const e=db.db.prepare('SELECT id FROM events LIMIT 1').get();
 for(let i=0;i<4;i++)db.db.prepare('INSERT INTO bookings(id,event_id,slot,email,name,creator_email,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('direct'+i,e.id,0,'direct'+i+'@example.com','Direct '+i,'admin',now(),now());
 assert.throws(()=>db.db.prepare('INSERT INTO bookings(id,event_id,slot,email,name,creator_email,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('direct4',e.id,0,'direct4@example.com','Direct 4','admin',now(),now()),/Tee time already full/);
});
