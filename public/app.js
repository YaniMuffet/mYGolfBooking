const $=s=>document.querySelector(s),view=$('#view'),dialog=$('#dialog'),dbody=$('#dialog-body');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts().map(p=>[p.type,p.value]));return p.year+'-'+p.month+'-'+p.day};
const fmt=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
function teeGroups(e){
 if(e.tee_groups)return e.tee_groups;
 const groups=[];for(let t=e.first_tee;t<=e.last_tee;t+=e.interval){
  if(e.break_start!=null&&t>=e.break_start&&t<e.break_end)continue;
  for(const hole of e.both_tees?[1,10]:[e.start_hole])groups.push({time:t,hole});
 }return groups;
}
const teeLabel=(e,i)=>{let g=teeGroups(e)[i];return g?fmt(g.time)+' · Hole '+g.hole:'Invalid tee time'};
const capPerTee=e=>e.max_players??4;
const holeCount=e=>e.holes==='18'?18:9;
const holeLabel=e=>e.both_tees?'1 & 10':String(e.start_hole);
const deadlineLabel=t=>new Date(t*1000).toLocaleString('en-AU',{timeZone:'Australia/Sydney',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const breakLabel=e=>e.break_start==null?'None':fmt(e.break_start)+' – '+fmt(e.break_end);
const dateLabel=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const monthLabel=m=>new Date(m+'-01T12:00:00Z').toLocaleDateString('en-AU',{month:'long',year:'numeric',timeZone:'UTC'});
const localLabel=s=>s?dateLabel(s.slice(0,10))+' '+s.slice(0,4)+' · '+s.slice(11,16):'';
const btn=(label,action,data='',cls='')=>'<button type="button" class="btn '+cls+'" data-act="'+esc(action)+'" data-id="'+esc(data)+'">'+esc(label)+'</button>';
const empty=(title,desc='')=>'<div class="empty"><strong>'+esc(title)+'</strong><p>'+esc(desc)+'</p></div>';
let state={me:{},tab:'calendar',month:today().slice(0,7),date:today(),events:[],detail:null,course:'',allMonth:today().slice(0,7),adminMonth:today().slice(0,7),adminDate:today(),related:[],mine:[],waiting:[]};
let epoch=0;
async function api(path,data){const options={credentials:'same-origin',cache:'no-store'};if(data!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});let r;try{r=await fetch('/api/'+path,options)}catch{throw Error('Connection unavailable. Bookings require an internet connection.')}let b;try{b=await r.json()}catch{throw Error('The server is unavailable. Check the deployment and database.')}if(!r.ok)throw Object.assign(Error(b.error||'Request failed'),{suggestions:b.suggestions});return b}
function note(msg,error=false){let n=$('#notice');n.hidden=!msg;n.textContent=msg;n.className='notice'+(error?' error':'');if(msg)window.scrollTo({top:0,behavior:'smooth'})}
function modal(title,html){$('#dialog-title').textContent=title;dbody.innerHTML='<div class="dialog-error" hidden role="alert"></div>'+html;if(!dialog.open)dialog.showModal()}
function modalError(e){const n=dbody.querySelector('.dialog-error');if(n){n.textContent=e.message||e;n.hidden=false;n.scrollIntoView({block:'nearest'})}}
function close(){if(dialog.open)dialog.close()}
function bindForm(id,fn){const f=$(id);f.addEventListener('submit',async ev=>{ev.preventDefault();const submits=Array.from(f.querySelectorAll('[type=submit]'));if(submits.some(b=>b.disabled))return;submits.forEach(b=>b.disabled=true);try{await fn(Object.fromEntries(new FormData(f)),f,ev.submitter)}catch(e){modalError(e)}finally{submits.forEach(b=>b.disabled=false)}})}
function updateProfile(){const u=state.me.user;$('#profile').innerHTML='<span class="avatar">'+esc(u?u.name[0].toUpperCase():state.me.admin?'A':'?')+'</span><span class="profile-label">'+esc(u?.name||(state.me.admin?'Admin':'Sign in'))+'</span>'}
const PLAYER_PREF_KEY='mygolfbooking-player';
function rememberedPlayer(){try{const p=JSON.parse(localStorage.getItem(PLAYER_PREF_KEY)||'null');return p&&typeof p.name==='string'&&typeof p.email==='string'?{name:p.name,email:p.email,emailNotifications:p.emailNotifications===true}:null}catch{return null}}
function rememberPlayer(u){try{if(u)localStorage.setItem(PLAYER_PREF_KEY,JSON.stringify({name:u.name,email:u.email,emailNotifications:!!u.emailNotifications}))}catch{}}
function forgetPlayer(){try{localStorage.removeItem(PLAYER_PREF_KEY)}catch{}}
async function getMe(){state.me=await api('me');rememberPlayer(state.me.user);updateProfile()}
function dateChange(m,delta){let [y,n]=m.split('-').map(Number);let d=new Date(Date.UTC(y,n-1+delta,1));return d.toISOString().slice(0,7)}
function status(e){return e.booking_status==='Open'&&e.booked>=e.tee_count*capPerTee(e)?'Full':e.booking_status}
function eventCard(e){let capacity=e.tee_count*capPerTee(e),st=status(e);return '<article class="event-card '+(state.detail?.event.id===e.id?'selected-event':'')+'"><div class="event-title"><div><h3>'+esc(e.title)+'</h3><div class="meta">'+esc(e.course)+'</div></div><span class="tag '+st.toLowerCase()+'">'+ 'Status: '+esc(st)+'</span></div><div class="meta">'+fmt(e.first_tee)+' – '+fmt(e.last_tee)+' · '+holeCount(e)+' holes · Start: '+holeLabel(e)+' · '+e.tee_count+' tee groups</div><div class="progress"><div style="width:'+Math.min(100,100*e.booked/capacity)+'%"></div></div><div class="spread"><span class="meta">'+e.booked+' / '+capacity+' booked · '+(capacity-e.booked)+' available</span>'+'<div class="actions">'+(state.tab==='admin'&&state.me.admin?btn('Edit','edit-event',e.id,'small secondary'):'')+btn('View tee times','detail',e.id,'small secondary')+'</div>'+'</div></article>'}
function calendarSection(admin=false){
 const m=admin?state.adminMonth:state.month,selected=admin?state.adminDate:state.date,offset=(new Date(m+'-01T12:00:00Z').getUTCDay()+6)%7,[y,n]=m.split('-').map(Number),days=new Date(Date.UTC(y,n,0)).getUTCDate();
 const events=state.events.filter(e=>admin||!state.course||e.course===state.course),onDate=events.filter(e=>e.date===selected),courses=[...new Set(state.events.map(e=>e.course))].sort();
 let grid=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>'<div class="weekday">'+x+'</div>').join('')+'<div></div>'.repeat(offset);
 const prefix=admin?'admin-':'';
 for(let d=1;d<=days;d++){let date=m+'-'+String(d).padStart(2,'0'),has=events.some(e=>e.date===date);grid+='<button class="day '+(date===today()?'today ':'')+(date===selected?'selected':'')+'" data-act="'+prefix+'date" data-id="'+date+'" aria-label="'+esc(dateLabel(date))+(has?', has events':'')+'" aria-pressed="'+(date===selected)+'">'+d+(has?'<span class="dot"></span>':'')+'</button>'}
 return '<div class="layout"><section class="panel calendar-panel"><div class="cal-head"><button class="icon-button" data-act="'+prefix+'prev" aria-label="Previous month">‹</button><h2>'+monthLabel(m)+'</h2><button class="icon-button" data-act="'+prefix+'next" aria-label="Next month">›</button></div><div class="cal-grid">'+grid+'</div><div class="cal-foot"><span><i class="dot"></i> Event scheduled</span>'+btn('Today',prefix+'today','','small secondary')+'</div>'+(!admin&&courses.length>1?'<label style="margin-top:12px">Comp<select id="course-filter"><option value="">All comps</option>'+courses.map(c=>'<option '+(state.course===c?'selected':'')+'>'+esc(c)+'</option>').join('')+'</select></label>':'')+'</section><section><div class="section-head"><h2>'+dateLabel(selected)+'</h2><span class="count">'+onDate.length+' event'+(onDate.length!==1?'s':'')+'</span></div><div class="event-list">'+(onDate.length?onDate.map(eventCard).join(''):empty('No scheduled events','Select another date on the calendar.'))+'</div></section></div><div id="detail">'+(state.detail?detailHTML(state.detail):'')+'</div>';
}
function calendar(){view.innerHTML='<div class="page-head"><div><h1>Golf bookings</h1><p>Choose a date and reserve your tee time.</p></div>'+(state.me.admin?btn('+ Event','create'):'')+'</div>'+calendarSection()}
function detailHTML(d){
 const e=d.event,bs=d.bookings,can=state.me.admin?e.status==='active':e.booking_status==='Open',early=can&&state.me.admin&&e.booking_status==='Upcoming';let tees='';
 for(let s=0;s<e.tee_count;s++){let players=bs.filter(b=>b.slot===s),available=capPerTee(e)-players.length;tees+='<div class="tee-row"><div class="tee-head"><strong>'+teeLabel(e,s)+'</strong><div class="actions"><span>'+available+' available</span>'+(available&&can?btn(early?'Book early':'Book','book',s,'small'):'')+'</div></div><div class="tee-players">'+players.map(b=>b.canManage?'<button class="player manage" data-act="manage" data-id="'+esc(b.id)+'"><span>●</span><span class="player-name">'+esc(b.name)+'<small>'+esc(b.pending_until?'Pending verification · '+deadlineLabel(b.pending_until):b.isOwner?'Your booking':'Manage booking')+'</small></span></button>':'<div class="player"><span>●</span><span class="player-name">'+esc(b.name)+(b.pending_until?'<small>Pending verification</small>':'')+'</span></div>').join('')+Array.from({length:available},()=>'<div class="player empty-seat"><span>＋</span> Available</div>').join('')+'</div></div>'}
 const full=bs.length>=e.tee_count*capPerTee(e);
 return '<section class="panel detail"><div class="detail-head"><div><h2>'+esc(e.title)+'</h2><p class="meta">'+esc(e.course)+' · '+dateLabel(e.date)+'</p></div>'+btn('Close','close-detail','','small secondary')+'</div><div class="detail-meta"><div><small>Status</small><strong>'+esc(status({...e,booked:bs.length}))+'</strong></div><div><small>First / last tee</small><strong>'+fmt(e.first_tee)+' / '+fmt(e.last_tee)+'</strong></div><div><small>Reserved until</small><strong>'+fmt(e.event_end)+'</strong></div><div><small>Bookings open</small><strong>'+esc(localLabel(e.opens_local))+'</strong></div><div><small>Bookings close</small><strong>'+esc(localLabel(e.closes_local))+'</strong></div><div><small>Starting hole</small><strong>'+holeLabel(e)+'</strong></div><div><small>Break</small><strong>'+breakLabel(e)+'</strong></div><div><small>Interval</small><strong>'+e.interval+' minutes · max '+capPerTee(e)+' per tee</strong></div></div>'+(e.notes?'<p class="meta" style="margin-bottom:12px">'+esc(e.notes)+'</p>':'')+(state.me.admin?'<div class="actions" style="margin-bottom:12px">'+btn('Edit event','edit-event',e.id,'secondary')+btn('Delete event','delete-event',e.id,'danger')+btn('Copy event','copy-event',e.id,'secondary')+'</div>':'')+(early?'<p class="form-note" style="margin-bottom:12px">Admin can book available tee times before public bookings open.</p>':'')+'<div class="section-head"><h3>Tee groups</h3><span class="count">'+bs.length+' / '+(e.tee_count*capPerTee(e))+' booked</span></div><div class="tee-list">'+tees+'</div><div class="section-head" style="margin-top:20px"><h3>Waiting list ('+d.waiting.length+')</h3>'+(full&&e.booking_status==='Open'?btn('Join waiting list','join-wait',e.id,'small secondary'):'')+'</div>'+(d.waiting.length?d.waiting.map(w=>'<div class="list-item"><div>'+esc(w.name)+'</div>'+(w.canManage?btn('Remove','leave-wait',w.id,'small danger'):'')+'</div>').join(''):'<p class="meta">No players waiting.</p>')+'</section>';
}
function mine(){let u=state.me.user;if(!u){view.innerHTML='<div class="page-head"><h1>My bookings</h1></div>'+empty('Sign in to manage bookings','Bookings made by other players for your email will appear here.')+'<div style="margin-top:12px">'+btn('Sign in','profile')+'</div>';return}
 let own=state.mine.filter(b=>b.email===u.email),created=state.mine.filter(b=>b.email!==u.email);
 const rows=ls=>ls.length?ls.map(b=>'<div class="list-item"><div><div class="list-title">'+esc(b.name)+' · '+teeLabel(b,b.slot)+'</div><p>'+esc(b.title)+' · '+esc(b.date)+'</p><p>'+esc(b.course)+(b.status==='cancelled'?' · Cancelled':b.pending_until?' · Pending verification until '+esc(deadlineLabel(b.pending_until)):'')+'</p></div>'+btn('View','detail',b.event_id,'small secondary')+'</div>').join(''):empty('No bookings');
 view.innerHTML='<div class="page-head"><div><h1>My bookings</h1><p>'+esc(u.email)+'</p></div></div><section class="panel"><h2>Your bookings</h2>'+rows(own)+'</section><section class="panel"><h2>Bookings you created</h2>'+rows(created)+'</section><section class="panel"><h2>Waiting list</h2>'+(state.waiting.length?state.waiting.map(w=>'<div class="list-item"><div><strong>'+esc(w.title)+'</strong><p>'+esc(w.date)+'</p></div>'+btn('Remove','leave-wait',w.id,'small danger')+'</div>').join(''):empty('No waiting list entries'))+'</section><div id="detail">'+(state.detail?detailHTML(state.detail):'')+'</div>';
}
function allView(){view.innerHTML='<div class="page-head"><div><h1>All bookings</h1><p>View the tee groups for every event.</p></div></div><section class="panel"><div class="filters"><label>Month<input type="month" id="list-month" value="'+state.allMonth+'"></label></div><div class="event-list">'+(state.events.length?state.events.map(e=>'<div><p class="meta" style="margin:0 0 5px 3px">'+dateLabel(e.date)+'</p>'+eventCard(e)+'</div>').join(''):empty('No events this month'))+'</div></section><div id="detail">'+(state.detail?detailHTML(state.detail):'')+'</div>'}
function adminView(){
 if(!state.me.admin){view.innerHTML='<div class="page-head"><h1>Administration</h1></div><section class="panel"><h2>Admin access</h2><p style="margin:8px 0 15px">Unlock administration to create events, manage tee times and bookings.</p>'+btn('Unlock admin','admin-login')+'</section>';return}
 view.innerHTML='<div class="page-head"><div><h1>Administration</h1><p>Manage events, bookings and data.</p></div>'+btn('+ Event','create')+'</div><div class="admin-boxes"><section class="panel"><h3>Data management</h3><div class="actions">'+btn('Backup JSON','backup','','secondary')+btn('Restore backup','restore','','secondary')+btn('CSV export','csv','','secondary')+'</div></section><section class="panel"><h3>Email & activity</h3><div class="actions">'+btn('Email status','mail','','secondary')+btn('Verification settings','verification-settings','','secondary')+btn('Unverified users','unverified','','secondary')+btn('Audit history','audit','','secondary')+btn('Lock admin','admin-lock','','secondary')+'</div></section></div>'+calendarSection(true);
}
function render(){document.querySelectorAll('[data-nav]').forEach(x=>x.classList.toggle('active',x.dataset.nav===state.tab));({calendar,mine,all:allView,admin:adminView}[state.tab])()}
async function load(keep=false){const n=++epoch;const tab=state.tab,month=tab==='all'?state.allMonth:tab==='admin'?state.adminMonth:state.month;let events=[],mine=[],waiting=[],detail=null;
 try{if(tab==='mine'){const m=await api('mine');mine=m.bookings;waiting=m.waiting}else if(tab!=='admin'||state.me.admin)events=(await api('events?month='+encodeURIComponent(month)+(tab==='admin'?'&include_drafts=1':''))).events;
 if(keep&&state.detail)detail=await api('event?id='+encodeURIComponent(state.detail.event.id));
 if(n!==epoch)return;Object.assign(state,{events,mine,waiting,detail});render()}catch(e){if(n!==epoch)return;view.innerHTML=empty('Unable to load bookings',e.message)+btn('Try again','refresh','','secondary');note(e.message,true)}}
async function showDetail(id){const d=await api('event?id='+encodeURIComponent(id));state.detail=d;render();requestAnimationFrame(()=>$('#detail')?.scrollIntoView({behavior:'smooth',block:'start'}))}
function identity(draft=null){const u=state.me.user;
 const switchHTML=on=>'<label class="notification-switch"><span>Email notifications</span><input type="checkbox" role="switch" name="emailNotifications" '+(on?'checked':'')+'><span class="switch-track" aria-hidden="true"></span></label>';
 const deliveryNote=state.me.notificationsEnabled?'Receive booking updates and reminders at this address when switched on.':'Optional email notifications are currently unavailable. Verification emails require a configured email provider.';
 if(u){modal('Your player profile','<form id="notification-form" class="form-stack"><strong>'+esc(u.name)+'</strong><p>'+esc(u.email)+'</p><p class="form-note">Email is your booking identity. Your name can be corrected at your next sign-in.</p>'+switchHTML(u.emailNotifications)+'<p class="form-note">'+deliveryNote+'</p><button class="btn" type="submit">Save preference</button>'+btn('Sign out','signout','','secondary')+btn('Forget this device','forget-player','','secondary')+'</form>');
 bindForm('#notification-form',async d=>{await api('player/notifications',{emailNotifications:d.emailNotifications==='on'});await getMe();await after('Notification preference saved.')});return}
 const saved=draft||rememberedPlayer();
 modal('Sign in','<form id="identity" class="form-stack"><p>Enter your name and email. New email addresses must be verified once. Check your details carefully and use only your own.</p><label>Player name<input name="name" autocomplete="name" value="'+esc(saved?.name||'')+'" required maxlength="100"></label><label>Email address<input name="email" type="email" autocomplete="email" value="'+esc(saved?.email||'')+'" required></label>'+switchHTML(!!saved?.emailNotifications)+'<p class="form-note">'+deliveryNote+'</p><button class="btn" type="submit">Sign in</button>'+(saved?btn('Forget saved details','forget-player','','secondary'):'')+'</form>');
 bindForm('#identity',async data=>{
  const details={name:data.name,email:data.email,emailNotifications:data.emailNotifications==='on'};
  const r=await api('player/signin',details);
  if(!r?.verificationRequired){await getMe();await after('Signed in.');return}
  modal('Verify your email','<div class="form-stack"><p>A verification link has been requested for <strong>'+esc(details.email)+'</strong>. Open the email and confirm before '+esc(deadlineLabel(r.expires))+'. Then continue here, or cancel and correct your email.</p><button type="button" class="btn" id="continue-signin">Continue</button><button type="button" class="btn secondary" id="cancel-signin">Cancel and edit details</button></div>');
  $('#continue-signin').addEventListener('click',async ev=>{ev.target.disabled=true;try{await api('player/signin',{...details,continueOnly:true});await getMe();await after('Signed in.')}catch(err){modalError(err)}finally{ev.target.disabled=false}});
  $('#cancel-signin').addEventListener('click',async ev=>{ev.target.disabled=true;try{await api('player/verification/cancel',{requestId:r.requestId});identity(details)}catch(err){modalError(err)}finally{ev.target.disabled=false}});
 });
}
function adminLogin(){modal('Unlock admin','<form id="admin-form" class="form-stack"><label>Admin password<input name="password" type="password" required autocomplete="current-password"></label><button class="btn" type="submit">Unlock</button></form>');bindForm('#admin-form',async d=>{await api('admin/unlock',d);await getMe();close();state.tab='admin';await load()})}
function needsIdentity(){if(state.me.user||state.me.admin)return false;identity();return true}
async function after(msg,keep=true){close();note(msg);await load(keep)}
function bookingForm(slot){if(needsIdentity())return;const e=state.detail.event,free=capPerTee(e)-state.detail.bookings.filter(b=>b.slot===slot).length,u=state.me.user;
 const fields=Array.from({length:free},(_,i)=>'<div class="seat-box"><div class="seat-head"><h3>Player '+(i+1)+'</h3>'+(i===0&&u?'<button type="button" class="inline-link" id="use-self">Use my details</button>':'')+'</div><label>Player name<input name="name'+i+'" maxlength="100" '+(!i?'required':'')+'></label><label>Player email<input name="email'+i+'" type="email" '+(!i?'required':'')+'></label></div>').join('');
 modal('Book '+teeLabel(e,slot),'<form id="book-form" class="form-stack"><p>'+esc(e.title)+' · '+esc(e.date)+' · '+free+' places available</p>'+fields+'<p class="form-note">Only one booking per player per day across all events. Each player manages their booking using their registered name and email. You can also manage the bookings you create, unless the player revokes access.</p><button type="submit" class="btn">Confirm booking</button></form>');
 $('#use-self')?.addEventListener('click',()=>{const f=$('#book-form');f.elements.name0.value=u.name;f.elements.email0.value=u.email});
 bindForm('#book-form',async d=>{const players=[];for(let i=0;i<free;i++){if(d['name'+i]||d['email'+i]){if(!d['name'+i]?.trim()||!d['email'+i]?.trim())throw Error('Enter a name and email for each player');players.push({name:d['name'+i],email:d['email'+i]})}}const r=await api('book',{event_id:e.id,slot,players});await after(r.pending?r.confirmed+' confirmed, '+r.pending+' pending email verification (up to '+r.verificationHours+' hours).':'Booking confirmed.')});
}
function manage(id){const {event:e,bookings}=state.detail,b=bookings.find(p=>p.id===id);if(!b?.canManage)return;const pending=!!b.pending_until,allowed=state.me.admin||e.booking_status==='Open'||pending&&e.status==='active',canMove=state.me.admin||e.booking_status==='Open';let options=Array.from({length:e.tee_count},(_,i)=>{let free=capPerTee(e)-bookings.filter(p=>p.slot===i).length;return '<option value="'+i+'" '+(i===b.slot?'selected':free===0?'disabled':'')+'>'+teeLabel(e,i)+(i===b.slot?' (current)':' · '+free+' free')+'</option>'}).join('');
 modal('Manage booking','<form id="manage-form" class="form-stack"><p>'+esc(e.title)+' · '+esc(e.date)+'</p>'+(pending?'<p class="form-note">Pending until '+esc(deadlineLabel(b.pending_until))+'. Correct the email to send a new verification link.</p>':'')+'<label>Player name<input name="name" value="'+esc(b.name)+'" maxlength="100" required '+(!allowed?'disabled':'')+'></label><label>Player email<input type="email" name="email" value="'+esc(b.email||'')+'" '+(pending&&allowed?'required':'disabled')+'></label><label>Tee time<select name="slot" '+(!canMove?'disabled':'')+'>'+options+'</select></label>'+(allowed?'<button class="btn" type="submit">Save changes</button>'+btn('Cancel booking','cancel-booking',id,'danger block'):'<p class="form-note">The booking window is closed. Contact the administrator for changes.</p>')+(b.canRevoke?btn('Remove creator access','revoke',id,'secondary block'):'')+'</form>');
 bindForm('#manage-form',async d=>{await api('booking/edit',{id,name:d.name,email:d.email,slot:d.slot===undefined?b.slot:Number(d.slot)});await after('Booking updated.')});
}
function shiftDate(date,days){const d=new Date(date+'T00:00:00Z');if(!Number.isFinite(+d)||!Number.isFinite(days))return '';d.setUTCDate(d.getUTCDate()+days);return Number.isFinite(+d)?d.toISOString().slice(0,10):''}
function sydneyLocal(ms){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(ms).map(p=>[p.type,p.value]));return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute}
function sydneyEpoch(local){const ms=Date.parse(local+'Z');if(!Number.isFinite(ms))return NaN;const matches=[10,11].map(h=>ms-h*3600000).filter(t=>sydneyLocal(t)===local);return matches.length===1?matches[0]:NaN}
// The requested last tee is a cutoff, not necessarily an exact interval.
function alignedLastTee(first,last,interval){
 if(!Number.isInteger(first)||!Number.isInteger(last)||!Number.isInteger(interval)||interval<1||interval>120||first>last)return NaN;
 return first+Math.floor((last-first)/interval)*interval;
}
function relatedChecklist(events,selected=[]){
 if(!events.length)return '';
 return '<fieldset class="series-picker"><legend>Also apply to events created together</legend>'+events.map(e=>'<label class="series-choice"><input type="checkbox" name="related_event" value="'+esc(e.id)+'" '+(selected.includes(e.id)?'checked':'')+'><span><strong>'+esc(dateLabel(e.date)+' '+e.date.slice(0,4))+'</strong><small>'+esc(e.title)+' · '+fmt(e.first_tee)+' – '+fmt(e.last_tee)+(e.break_start!=null?' · Break '+fmt(e.break_start)+'–'+fmt(e.break_end):'')+'</small></span></label>').join('')+'</fieldset>';
}
function eventForm(kind,id,draft=null,conflict=null){
 const existing=kind==='create'?null:state.detail?.event?.id===id?state.detail.event:null,isEdit=kind==='edit-event';
 const date=existing?.date||(state.tab==='admin'?state.adminDate:state.date)||today(), e=existing||{title:'',course:'',date,first_tee:420,last_tee:460,interval:8,start_hole:1,holes:'18',notes:'',status:'active',max_players:4};
 const copyRepeat=kind==='copy-event'?e.repeat_count??((state.related||[]).length+1):1;
 const days=existing?Math.round((Date.parse(e.date+'T00:00:00Z')-Date.parse(e.opens_local.slice(0,10)+'T00:00:00Z'))/86400000):6;
 const hours=existing?Number(((e.start_at-e.closes_at)/3600).toFixed(6)):0.5;
 const field=(label,name,type,value,extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+' required></label>';
 modal(isEdit?'Edit event':kind==='copy-event'?'Copy event':'Create event','<form id="event-form" class="form-stack">'+(isEdit?'<div class="actions"><button type="button" class="btn secondary" id="copy-from-edit">Copy</button><button type="button" class="btn danger" id="delete-from-edit">Delete</button></div>':kind==='copy-event'?'<p class="form-note">Copy event settings to a new event. Choose a date and create it. Existing bookings and the original event are unchanged.</p>':'')+'<div class="form-grid">'+
 field('Event name','title','text',e.title,'maxlength="100"')+field('Comp','course','text',e.course,'maxlength="100"')+
 field('Event date','date','date',e.date)+field('First tee time','first_tee','time',fmt(e.first_tee))+field('Last tee time','last_tee','time',fmt(e.last_tee))+field('Interval (minutes)','interval','number',e.interval,'min="1" max="120"')+'<p class="wide form-note" id="last-tee-adjustment" role="status" hidden></p>'+
 field('Maximum players per tee','max_players','number',capPerTee(e),'min="1" max="12"')+
 '<label>Holes<select name="holes"><option value="9" '+(holeCount(e)===9?'selected':'')+'>9</option><option value="18" '+(holeCount(e)===18?'selected':'')+'>18</option></select></label>'+
 '<label>Start hole<select name="start_hole"><option value="1" '+(!e.both_tees&&e.start_hole===1?'selected':'')+'>Hole 1</option><option value="10" '+(!e.both_tees&&e.start_hole===10?'selected':'')+'>Hole 10</option><option value="both" '+(e.both_tees?'selected':'')+'>Both (1 and 10)</option></select></label>'+
 '<label>Break start (optional)<input type="time" name="break_start" value="'+(e.break_start==null?'':fmt(e.break_start))+'"></label><label>Break end (optional)<input type="time" name="break_end" value="'+(e.break_end==null?'':fmt(e.break_end))+'"></label>'+
 '<div class="wide event-calculation" id="capacity" aria-live="polite"></div>'+
 field('Booking opens (days before event)','opens_days','number',days,'min="0" max="365"')+
 '<label>Opening date<output id="opening-date" class="calculated-date"></output></label>'+
 field('Opening time (Sydney)','opens_time','time',existing?e.opens_local.slice(11):'00:00')+
 field('Booking closes (hours before first tee)','closes_hours','number',hours,'min="0" max="8760" step="any"')+
 '<label class="wide">Closing date and time (Sydney)<output id="closing-date" class="calculated-date"></output></label>'+
 (!isEdit?field('Weeks to repeat (including first event)','repeat','number',copyRepeat,'min="1" max="12"'):'')+
 (isEdit?'<label>Status<select name="status"><option value="active" '+(e.status==='active'?'selected':'')+'>Active</option><option value="cancelled" '+(e.status==='cancelled'?'selected':'')+'>Cancelled</option><option value="draft" '+(e.status==='draft'?'selected':'')+'>Draft</option></select></label>':'')+
 '<label class="wide">Notes<textarea name="notes" maxlength="1000">'+esc(e.notes)+'</textarea></label></div>'+(isEdit?relatedChecklist(state.related||[],draft?.related_ids||[]):'')+(isEdit&&(state.related||[]).length?'<p class="form-note">Selected events keep their own dates and use the revised event settings, including tee times and booking windows.</p>':'')+'<div id="conflict-options" class="form-stack" role="status" hidden></div><p class="form-note" id="timing-note" role="status"></p>'+(isEdit?'<p class="form-note">Drafts are visible only in Admin and do not reserve tee times. Select Active to publish.</p><div class="actions"><button type="submit" class="btn" id="event-review">Review changes</button><button type="submit" class="btn secondary" id="save-draft">Save draft</button></div>':kind==='copy-event'?'<p class="form-note">Save draft to keep the copied event and its repetitions private until published.</p><div class="actions"><button type="submit" class="btn">Create event</button><button type="submit" class="btn secondary" id="save-draft">Save draft</button></div>':'<button type="submit" class="btn">Create event</button>')+'</form>');
 const f=$('#event-form'),mins=s=>s?Number(s.split(':')[0])*60+Number(s.split(':')[1]):NaN;
 if(draft)for(const [name,value] of Object.entries(draft)){if(name!=='related_event'&&f.elements[name])f.elements[name].value=value??''}
 let requestedLast=f.elements.last_tee.value;
 let applied=null;
 const scheduleKey=d=>[d.date,d.first_tee,d.last_tee,d.interval,d.break_start,d.break_end].join('|');
 if(draft?.event_end)applied={key:scheduleKey(draft),finish:mins(draft.event_end)};
 function showConflict(err){
   const panel=$('#conflict-options');if(!panel)return;
   panel.hidden=false;
   panel.innerHTML='<p class="dialog-error">'+esc(err.message)+'</p>'+err.suggestions.map((s,i)=>'<div class="seat-box"><strong>'+esc(s.first_tee)+' – '+esc(s.last_tee)+'</strong><p class="form-note">'+s.tee_count+' tee times · '+s.max_capacity+' maximum players · Reserved until '+esc(s.event_end)+(s.break_start?' · Break '+esc(s.break_start)+'–'+esc(s.break_end):'')+(s.shortened?' · Shorter schedule':'')+(s.reason?' · '+esc(s.reason):'')+'</p><button type="button" class="btn secondary" data-suggestion="'+i+'">Use these times</button></div>').join('');
   panel.querySelectorAll('[data-suggestion]').forEach(button=>button.addEventListener('click',()=>{
    const suggestion=err.suggestions[Number(button.dataset.suggestion)];
    for(const name of ['first_tee','last_tee','break_start','break_end'])f.elements[name].value=suggestion[name]??'';
    requestedLast=suggestion.last_tee;
    applied={key:scheduleKey(Object.fromEntries(new FormData(f))),finish:mins(suggestion.event_end)};
    panel.hidden=true;calc();f.elements.first_tee.scrollIntoView?.({block:'center'});
   }));
   panel.scrollIntoView?.({block:'nearest'});
 }
 function scheduleFinish(d){
   if(applied?.key===scheduleKey(d))return applied.finish;
   return unchangedSchedule(d)?e.event_end:mins(d.last_tee)+Number(d.interval);
 }
 function align(d,commit=false){
   const adjusted=alignedLastTee(mins(d.first_tee),mins(requestedLast),Number(d.interval));
   const notice=$('#last-tee-adjustment');
   const changed=Number.isFinite(adjusted)&&fmt(adjusted)!==requestedLast;
   notice.hidden=!changed;
   notice.textContent=changed?'Last tee adjusted from '+requestedLast+' to '+fmt(adjusted)+' to fit the interval.':'';
   if(Number.isFinite(adjusted)){
    d.last_tee=fmt(adjusted);
    if(commit)f.elements.last_tee.value=d.last_tee;
   }
   return d;
 }
 function unchangedSchedule(d){return isEdit&&d.date===e.date&&mins(d.first_tee)===e.first_tee&&mins(d.last_tee)===e.last_tee&&Number(d.interval)===e.interval&&(d.break_start?mins(d.break_start):null)===(e.break_start??null)&&(d.break_end?mins(d.break_end):null)===(e.break_end??null)}
 function calc(){
  const d=align(Object.fromEntries(new FormData(f))),first=mins(d.first_tee),last=mins(d.last_tee),iv=Number(d.interval),start=mins(d.break_start),end=mins(d.break_end),finish=scheduleFinish(d),max=Number(d.max_players),msg=$('#capacity');
  const opening=shiftDate(d.date,-Number(d.opens_days)),firstEpoch=sydneyEpoch(d.date+'T'+d.first_tee),closeEpoch=firstEpoch-Math.round(Number(d.closes_hours)*60)*60000;
  const closes=Number.isFinite(closeEpoch)?sydneyLocal(closeEpoch):'';
  $('#opening-date').textContent=opening?dateLabel(opening)+' '+opening.slice(0,4):'—';
  $('#closing-date').textContent=closes?localLabel(closes):'—';
  const opensEpoch=sydneyEpoch(opening+'T'+d.opens_time);
  $('#timing-note').textContent=(!Number.isFinite(opensEpoch)||!Number.isFinite(closeEpoch)||opensEpoch>=closeEpoch||closeEpoch>firstEpoch)?'Check booking opening and closing times: opening must come before closing.':'';
  if(!Number.isFinite(first)||!Number.isFinite(last)||!Number.isInteger(iv)||iv<1||iv>120||last<first||(last-first)%iv!==0||finish>1439||!Number.isInteger(max)||max<1||max>12){msg.textContent='Check tee times, interval, and maximum players. The last tee must be on or after the first, with the final interval before midnight.';return}
  if(Number.isFinite(start)!==Number.isFinite(end)||(Number.isFinite(start)&&!(first<start&&start<end&&end<finish&&(last<start||last>=end)))){msg.textContent='Enter both break times inside the event, with no first or last tee during the break.';return}
  const both=d.start_hole==='both',groups=teeGroups({first_tee:first,last_tee:last,interval:iv,start_hole:Number(d.start_hole),both_tees:both,break_start:Number.isFinite(start)?start:null,break_end:end}).length;
  msg.innerHTML='<strong>'+groups+' tee times</strong><strong>'+groups*max+' maximum players</strong><span>'+(both?groups/2+' clock times · Hole 1 and 10 · ':'')+'Reserved until '+fmt(finish)+(Number.isFinite(start)?' · Break excluded':'')+'</span>';
 }
 f.addEventListener('input',ev=>{if(ev.target.name==='last_tee')requestedLast=ev.target.value;const panel=$('#conflict-options');if(panel)panel.hidden=true;calc()});
 f.addEventListener('change',ev=>{
   if(ev.target.name==='last_tee')requestedLast=ev.target.value;
   if(['first_tee','last_tee','interval'].includes(ev.target.name)){align(Object.fromEntries(new FormData(f)),true);calc()}
 });
 function editDraft(){
   const d=align(Object.fromEntries(new FormData(f)));
   d.related_ids=Array.from(f.querySelectorAll('[name=related_event]:checked'),x=>x.value);
   if(applied?.key===scheduleKey(d)||unchangedSchedule(d))d.event_end=fmt(scheduleFinish(d));
   return d;
 }
 if(isEdit){
   $('#copy-from-edit').addEventListener('click',()=>{
    const d=editDraft();
    for(const key of ['id','series_id','related_ids','related_event','status','revision','revisions'])delete d[key];
    d.repeat=String(e.repeat_count??((state.related||[]).length+1));
    eventForm('copy-event',id,d);
   });
   $('#delete-from-edit').addEventListener('click',async ev=>{
    ev.target.disabled=true;
    try{await deleteEventForm(id,editDraft())}catch(err){modalError(err)}finally{ev.target.disabled=false}
   });
 }
 calc();if(conflict)showConflict(conflict);
 bindForm('#event-form',async(d,form,submitter)=>{
  align(d,true);
  if((isEdit||kind==='copy-event')&&submitter?.id==='save-draft')d.status='draft';
  else if(kind==='copy-event')d.status='active';
  if(isEdit)d.related_ids=Array.from(f.querySelectorAll('[name=related_event]:checked'),x=>x.value);
  if(applied?.key===scheduleKey(d)||unchangedSchedule(d))d.event_end=fmt(scheduleFinish(d));
  try{
  if(!isEdit){await api('admin/event/create',d);state.month=d.date.slice(0,7);state.adminMonth=state.month;state.adminDate=d.date;state.date=d.date;state.course='';await after(d.status==='draft'?(Number(d.repeat)>1?d.repeat+' weekly drafts saved.':'Event saved as draft.'):(Number(d.repeat)>1?d.repeat+' weekly events created.':'Event created.'),false);return}
  d.id=id;const preview=await api('admin/event/preview',d);d.revision=preview.revision;d.revisions=preview.revisions;
  modal(d.status==='draft'?'Review draft':'Review event changes','<div class="form-stack"><p>'+preview.events.length+' event(s) to update · '+preview.moved+' players reallocated if necessary.</p><div class="table-wrap"><table><thead><tr><th>Event date</th><th>Original tees</th><th>Revised tees</th><th>Capacity</th><th>Status</th></tr></thead><tbody>'+preview.events.map(p=>'<tr><td>'+esc(p.date)+'</td><td>'+esc(p.from)+'</td><td>'+esc(p.to)+'</td><td>'+p.max_capacity+'</td><td>'+esc(p.status)+'</td></tr>').join('')+'</tbody></table></div>'+(preview.preview.length?'<div class="table-wrap"><table><thead><tr><th>Event date</th><th>Player</th><th>Original tee</th><th>Revised tee</th></tr></thead><tbody>'+preview.preview.map(p=>'<tr><td>'+esc(p.date)+'</td><td>'+esc(p.name)+'</td><td>'+esc(p.from)+'</td><td>'+esc(p.to)+'</td></tr>').join('')+'</tbody></table></div>':'')+'<p class="form-note">No bookings will be silently removed. Affected players will be notified.</p><button class="btn" id="confirm-event">'+(d.status==='draft'?'Save draft':'Save changes')+'</button><button type="button" class="btn secondary" id="back-event">Back to editing</button></div>');
  $('#back-event').addEventListener('click',()=>eventForm(kind,id,d));
  $('#confirm-event').addEventListener('click',async ev=>{ev.target.disabled=true;try{const result=await api('admin/event/update',d);state.month=d.date.slice(0,7);state.adminMonth=state.month;state.adminDate=d.date;state.date=d.date;await after(d.status==='draft'?result.count+' event(s) saved as draft.':result.count+' event(s) updated.',false)}catch(err){if(Array.isArray(err.suggestions))eventForm(kind,id,d,err);else modalError(err)}finally{ev.target.disabled=false}})
  }catch(err){if(Array.isArray(err.suggestions))showConflict(err);else throw err}
 });
}
function download(filename,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function confirmAction(title,description,action){modal(title,'<div class="form-stack"><p>'+esc(description)+'</p><button id="confirm-action" class="btn danger">Confirm</button></div>');$('#confirm-action').addEventListener('click',async e=>{e.target.disabled=true;try{await action()}catch(err){modalError(err)}finally{e.target.disabled=false}})}
async function loadSeries(id){
 const [detail,series]=await Promise.all([api('event?id='+encodeURIComponent(id)),api('admin/event/related?id='+encodeURIComponent(id))]);
 state.detail=detail;state.related=series.related;render();return series;
}
async function deleteEventForm(id,editDraft=null){
 const series=await loadSeries(id),e=series.event;
 modal('Delete event','<form id="delete-events" class="form-stack"><p><strong>'+esc(e.title)+'</strong> · '+esc(dateLabel(e.date))+' · '+fmt(e.first_tee)+' – '+fmt(e.last_tee)+'</p>'+relatedChecklist(series.related,editDraft?.related_ids||[])+'<p class="form-note">The current event and any checked events will be permanently deleted, along with their bookings and waiting lists. Affected players will be notified.</p>'+(editDraft?'<p class="form-note">Unsaved edits will not be saved if you delete the event.</p>':'')+'<button type="submit" class="btn danger">Review deletion</button>'+(editDraft?'<button type="button" class="btn secondary" id="back-delete-edit">Back to editing</button>':'')+'</form>');
 if(editDraft)$('#back-delete-edit').addEventListener('click',()=>eventForm('edit-event',id,editDraft));
 bindForm('#delete-events',async(d,f)=>{
  const ids=Array.from(f.querySelectorAll('[name=related_event]:checked'),x=>x.value),events=[e,...series.related.filter(x=>ids.includes(x.id))];
  modal('Confirm deletion','<div class="form-stack"><p>Delete '+events.length+' event(s)? This cannot be undone.</p>'+events.map(x=>'<p>'+esc(dateLabel(x.date)+' '+x.date.slice(0,4))+' · '+fmt(x.first_tee)+' – '+fmt(x.last_tee)+'</p>').join('')+'<button type="button" class="btn danger" id="confirm-series-delete">Delete selected events</button>'+(editDraft?'<button type="button" class="btn secondary" id="back-delete-edit">Back to editing</button>':'')+'</div>');
  if(editDraft)$('#back-delete-edit').addEventListener('click',()=>eventForm('edit-event',id,{...editDraft,related_ids:ids}));
  $('#confirm-series-delete').addEventListener('click',async ev=>{ev.target.disabled=true;try{const result=await api('admin/event/delete',{id,related_ids:ids,revisions:Object.fromEntries(events.map(x=>[x.id,x.revision])),confirm:'DELETE'});await after(result.count+' event(s) deleted.',false)}catch(err){modalError(err)}finally{ev.target.disabled=false}});
 });
}
async function act(action,id){switch(action){
 case 'admin-date':state.adminDate=id;state.detail=null;render();break;
 case 'admin-prev':case 'admin-next':state.adminMonth=dateChange(state.adminMonth,action==='admin-prev'?-1:1);state.adminDate=state.adminMonth+'-01';await load();break;
 case 'admin-today':state.adminDate=today();state.adminMonth=state.adminDate.slice(0,7);await load();break;
 case 'date':state.date=id;state.detail=null;render();break;
 case 'prev':case 'next':state.month=dateChange(state.month,action==='prev'?-1:1);state.date=state.month+'-01';state.course='';await load();break;
 case 'today':state.date=today();state.month=state.date.slice(0,7);state.course='';await load();break;
 case 'detail':await showDetail(id);break;
 case 'close-detail':state.detail=null;render();break;
 case 'profile':identity();break;
 case 'admin-login':adminLogin();break;
 case 'signout':await api('signout',{role:'user'});await getMe();await after('Signed out. Your sign-in details are remembered on this device.',false);break;
 case 'forget-player':if(state.me.user){await api('signout',{role:'user'});forgetPlayer();await getMe();await after('Device forgotten.',false)}else{forgetPlayer();identity()}break;
 case 'admin-lock':await api('signout',{role:'admin'});await getMe();await after('Admin locked.',false);break;
 case 'book':bookingForm(Number(id));break;
 case 'manage':manage(id);break;
 case 'cancel-booking':confirmAction('Cancel booking?','The place will become available. An email will be sent only if notifications are enabled.',async()=>{await api('booking/delete',{id});await after('Booking cancelled.')});break;
 case 'revoke':confirmAction('Remove creator access?','Only you and administrators will be able to manage this booking.',async()=>{await api('booking/revoke',{id});await after('Creator access removed.')});break;
 case 'join-wait':if(needsIdentity())break;if(!state.me.user){identity();break}await api('waitlist/join',{event_id:id});await after('Joined waiting list.');break;
 case 'leave-wait':await api('waitlist/delete',{id});await after('Removed from waiting list.');break;
 case 'create':eventForm(action,id);break;
 case 'edit-event':case 'copy-event':await loadSeries(id);eventForm(action,id);break;
 case 'delete-event':await deleteEventForm(id);break;
 case 'backup':download('mYGolfBooking-backup-'+today()+'.json',JSON.stringify(await api('admin/backup'),null,2),'application/json');note('Backup downloaded. Keep it private: it contains email addresses.');break;
 case 'csv':{const b=await api('admin/backup'),by=Object.fromEntries(b.events.map(e=>[e.id,e]));const quote=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,m=>"'"+m).replace(/"/g,'""')+'"';const rows=[['Event','Comp','Date','Tee time','Player','Email','Booked by','Event status','Booking status','Verification deadline'],...b.bookings.map(p=>{let e=by[p.event_id];return [e.title,e.course,e.date,teeLabel(e,p.slot),p.name,p.email,p.creator_email,e.status,p.pending_until?'Pending verification':'Confirmed',p.pending_until?deadlineLabel(p.pending_until):'']})];download('mYGolfBooking-bookings-'+today()+'.csv',rows.map(r=>r.map(quote).join(',')).join('\r\n'),'text/csv');break}
 case 'restore':modal('Restore backup','<form id="restore" class="form-stack"><p>This replaces all events, bookings and waiting lists. Download a current backup first. Restoring does not send emails.</p><label>Select JSON backup<input type="file" name="file" accept=".json,application/json" required></label><label>Type RESTORE to confirm<input name="confirm" required></label><button class="btn danger" type="submit">Replace data</button></form>');bindForm('#restore',async(d,f)=>{let backup=JSON.parse(await f.elements.file.files[0].text());await api('admin/restore',{confirm:d.confirm,backup});await after('Backup restored.',false)});break;
 case 'verification-settings':{const cfg=await api('admin/verification-settings');modal('Verification settings','<form id="verification-settings-form" class="form-stack"><label>Hours allowed for verification<input name="hours" type="number" min="0.25" max="72" step="0.25" value="'+esc(cfg.hours)+'" required></label><p class="form-note">Changes apply to new verification requests and corrected email addresses. Existing deadlines are unchanged.</p><button class="btn" type="submit">Save</button></form>');bindForm('#verification-settings-form',async d=>{await api('admin/verification-settings',{hours:Number(d.hours)});await after('Verification settings saved.',false)});break}
 case 'unverified':{const r=await api('admin/unverified');modal('Unverified users','<div class="form-stack"><p>Expired pending bookings are automatically released. Remove unverified records and their outstanding requests; existing confirmed bookings are retained.</p>'+(r.users.length?r.users.map(u=>'<div class="list-item"><div><strong>'+esc(u.name||'Unregistered')+'</strong><p>'+esc(u.email)+'</p><p>'+u.pending+' pending · '+u.requests+' requests · '+u.confirmed+' existing confirmed</p></div>'+btn('Remove','unverified-delete',u.email,'small danger')+'</div>').join(''):'<p>No unverified users.</p>')+'</div>');break}
 case 'unverified-delete':confirmAction('Remove unverified user?','Remove the unverified identity, pending bookings and outstanding verification requests for '+id+'? Existing confirmed bookings are retained.',async()=>{await api('admin/unverified/delete',{email:id,confirm:'DELETE'});note('Unverified user removed.');await act('unverified')});break;
 case 'mail':{const m=await api('admin/mail');modal('Email delivery','<div class="form-stack"><p>'+(m.configured?'Verification provider configured.':'Email verification provider is not configured.')+'</p><p>'+(m.enabled?'Optional notifications enabled.':'Optional notifications off.')+'</p><strong>'+m.pending.n+' pending email(s), including '+m.verificationPending.n+' verification email(s)</strong>'+m.failed.map(f=>'<p>'+esc(f.recipient||'')+' · '+esc(f.subject)+' · '+esc(f.last_error)+' ('+f.attempts+' attempts)</p>').join('')+(m.configured?btn('Process pending emails','retry-mail','','secondary'):'')+'</div>');break}
 case 'retry-mail':{const r=await api('admin/mail/retry',{});note(r.sent+' email(s) sent.');await act('mail');break}
 case 'audit':{const a=await api('admin/audit');modal('Recent audit history','<div class="table-wrap"><table><tr><th>When</th><th>Actor</th><th>Action</th></tr>'+a.rows.map(r=>'<tr><td>'+esc(new Date(r.at*1000).toLocaleString('en-AU',{timeZone:'Australia/Sydney'}))+'</td><td>'+esc(r.actor)+'</td><td>'+esc(r.action)+'</td></tr>').join('')+'</table></div>');break}
 case 'refresh':await load(true);break;
}}
document.addEventListener('click',async ev=>{const nav=ev.target.closest('[data-nav]'),el=ev.target.closest('[data-act]');if(nav){state.tab=nav.dataset.nav;state.detail=null;note('');await load();return}if(!el)return;el.disabled=true;try{await act(el.dataset.act,el.dataset.id)}catch(e){if(dialog.open)modalError(e);else note(e.message,true)}finally{el.disabled=false}});
document.addEventListener('change',async ev=>{if(ev.target.id==='course-filter'){state.course=ev.target.value;state.detail=null;render()}else if(ev.target.id==='list-month'){state.allMonth=ev.target.value;await load()}else if(ev.target.id==='admin-month'){state.adminMonth=ev.target.value;await load()}});
$('#profile').addEventListener('click',()=>identity());$('#dialog-close').addEventListener('click',close);$('#home').addEventListener('click',e=>{e.preventDefault();state.tab='calendar';state.detail=null;load()});
async function init(){try{await getMe();await load();const match=location.hash.match(/^#verify=([a-f0-9]{64})$/);if(match){history.replaceState(null,'',location.pathname);modal('Confirm your email','<div class="form-stack"><p>Confirm your email to sign in and confirm any unexpired pending bookings.</p><button id="verify-confirm" class="btn">Verify email</button></div>');$('#verify-confirm').addEventListener('click',async ev=>{ev.target.disabled=true;try{await api('verify/confirm',{token:match[1]});await getMe();await after('Email verified. Pending bookings confirmed if still within their deadline.',false)}catch(err){modalError(err)}finally{ev.target.disabled=false}})}}catch(e){view.innerHTML=empty('Unable to connect',e.message)+btn('Refresh','refresh','','secondary');note(e.message,true)}}
init();if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
