const {test}=require('node:test');
const assert=require('node:assert/strict');
const {accept,sync,mergeGrants,validOrder}=require('../bspAccess');
const now=Date.UTC(2026,11,27), day=86400000;
const order={owner:'u1',email:'m@example.invalid',program:'platinum',paidThrough:now+365*day};
function fixture(){
  const rows=new Map(),users=new Map();let created=0;
  const snap=id=>({exists:rows.has(id),get:k=>rows.get(id)?.[k],data:()=>rows.get(id)});
  const db={collection:path=>({doc:id=>({id:path+'/'+id,get:async()=>snap(path+'/'+id)})}),
    runTransaction:fn=>fn({get:async ref=>snap(ref.id),set:(ref,d,opts)=>{
      const next=Object.assign({},opts?.merge?rows.get(ref.id):{},d);
      for(const k in next) if(next[k]==='DELETE') delete next[k]; rows.set(ref.id,next);
    }})};
  const auth={getUserByEmail:async e=>{if(!users.has(e))throw Object.assign(Error(),{code:'auth/user-not-found'});return users.get(e)},
    createUser:async({email})=>{created++;const u={uid:'t'+created,email};users.set(email,u);return u}};
  const admin={auth:()=>auth,firestore:{FieldValue:{delete:()=>'DELETE',serverTimestamp:()=>new Date(now)}}};
  return {db,admin,rows,users,created:()=>created};
}
test('paid Platinum creates exactly one same-email Stennisfy account, renews and ignores stale delivery',async()=>{
  const {db,admin,rows,created}=fixture();
  for(const [start,until] of [[now,order.paidThrough],[now,order.paidThrough],[now+364*day,order.paidThrough+365*day],[now+364*day,order.paidThrough]]){
    const result=await accept(db,admin,{...order,paidThrough:until},start);
    assert.equal(result.status,'active');
    assert.equal(rows.get('users/t1').plan,'platinum');
  }
  assert.equal(created(),1);assert.equal(+rows.get('users/t1').accessUntil,order.paidThrough+365*day);
  assert.equal((await accept(db,admin,{...order,owner:'different'},now)).status,'review');
  assert.equal((await accept(db,admin,{...order,email:'another@example.invalid'},now)).status,'review');
  assert.equal(created(),1);
});
test('Gold + Sharp grants only Sharp and a separate Whop subscription survives',async()=>{
  const {db,admin,rows,users,created}=fixture();
  users.set(order.email,{uid:'existing',email:order.email});
  rows.set('users/existing',{plan:'pro',planSource:'whop',accessUntil:new Date(now+day),name:'Existing'});
  await accept(db,admin,{...order,program:'goldSharp'},now);
  assert.equal(created(),0);assert.equal(rows.get('users/existing').plan,'pro');
  assert.equal(rows.get('subscriptionSources/existing').revisit,now+day);
  await sync(db,admin,'existing',{kind:'refresh'},{},now+2*day);
  assert.equal(rows.get('users/existing').plan,'sharp');
  await sync(db,admin,'existing',{kind:'whop',active:false},{},now+3*day);
  assert.equal(rows.get('users/existing').plan,'sharp');
  assert.equal(rows.get('users/existing').name,'Existing');
  await sync(db,admin,'existing',{kind:'refresh'},{},order.paidThrough);
  assert.equal(rows.get('users/existing').plan,'free');
});
test('Whop cancellation cannot revoke a paid Platinum term and manual higher access survives',async()=>{
  const {db,admin,rows}=fixture();
  await accept(db,admin,order,now);
  await sync(db,admin,'t1',{kind:'whop',active:false},{},now+day);
  assert.equal(rows.get('users/t1').plan,'platinum');
  const r=mergeGrants(null,{plan:'syndicate'},{kind:'bsp',plan:'pro',end:order.paidThrough},now);
  assert.equal(r.effective.plan,'syndicate');
});
test('invalid products, invalid dates and disabled accounts are rejected',async()=>{
  for (const p of [{program:'gold'},{program:'__proto__'},{paidThrough:now},{paidThrough:now+400*day},{owner:''},{email:''}])
    assert.equal(validOrder({...order,...p},now),false);
  const {db,admin,users,rows}=fixture();
  users.set(order.email,{uid:'existing',email:order.email,disabled:true});
  assert.equal((await accept(db,admin,order,now)).status,'review'); assert.equal(rows.size,0);
});

test('direct sign-in uses the existing bound identity and never creates or extends a membership',async()=>{
  const {session}=require('../bspAccess');
  const {db,admin,users,rows,created}=fixture();
  const auth=admin.auth();
  let issued=0;
  const existing={uid:'tennis1',email:order.email};
  users.set(order.email,existing);
  auth.getUser=async uid=>uid===existing.uid?existing:null;
  auth.createCustomToken=async uid=>{assert.equal(uid,existing.uid);issued++;return 'test-token'};
  const data={...order,action:'session'};
  const run=(patch={},time=now)=>session(db,admin,{...data,...patch},time);
  assert.equal((await run()).status,'review');
  assert.equal(rows.size,0);
  await accept(db,admin,order,now);
  const original=JSON.stringify([...rows]);
  assert.equal((await run()).token,'test-token');
  for(const patch of [{owner:'different'},{action:'no'},{email:'other@example.invalid'},
    {program:'goldSharp'},{paidThrough:order.paidThrough+1}]) assert.equal((await run(patch)).status,'review');
  assert.equal((await run({},order.paidThrough)).status,'review');
  for(const field of ['disabled','multiFactor']){
    existing[field]=field==='disabled'?true:{enrolledFactors:[{}]};
    assert.equal((await run()).status,'review');
    delete existing[field];
  }
  assert.equal(JSON.stringify([...rows]),original);
  rows.get('subscriptionSources/tennis1').owner='other';
  assert.equal((await run()).status,'review');
  assert.equal(created(),0);assert.equal(issued,1);
});

const {revoke}=require('../bspAccess');
const remove=(revision,owner=order.owner)=>({action:'revoke',owner,revision});
test('a manual downgrade removes only the BSP term and blocks delayed grants',async()=>{
  const {db,admin,rows,created}=fixture();
  const grant=revision=>accept(db,admin,{...order,revision},now);
  await grant(1);
  const user=()=>rows.get('users/t1');
  assert.equal(user().plan,'platinum');
  for(const revision of [2,2]) assert.equal((await revoke(db,admin,remove(revision),now)).status,'revoked');
  assert.equal(user().plan,'free');
  assert.equal(user().accessUntil,undefined);
  assert.equal(rows.get('subscriptionSources/t1').sources.bsp,undefined);
  for(const revision of [undefined,1,2]) assert.equal((await grant(revision)).status,'stale');
  assert.equal(user().plan,'free');
  await grant(3);
  assert.equal((await revoke(db,admin,remove(2),now)).status,'stale');
  assert.equal(user().plan,'platinum');
  assert.equal(created(),1);
});
test('an early revoke prevents late account creation and allows a later re-upgrade',async()=>{
  const {db,admin,rows,created}=fixture();
  for(const revision of [null,undefined,-1,0,1.5,'2']) {
    assert.equal((await revoke(db,admin,remove(revision),now)).status,'review');
    assert.equal((await accept(db,admin,{...order,revision:revision??0},now)).status,'review');
  }
  assert.equal(rows.size,0);
  await revoke(db,admin,remove(2),now);
  assert.equal((await accept(db,admin,{...order,revision:1},now)).status,'stale');
  assert.equal(created(),0);
  assert.equal((await accept(db,admin,{...order,revision:3},now)).status,'active');
  assert.equal(created(),1);
});
test('downgrade to Sharp and shortened expiry replace a longer Sharp+ grant',async()=>{
  const {db,admin,rows}=fixture();
  await accept(db,admin,order,now); // A legacy, unversioned order.
  const lower={...order,program:'goldSharp',revision:1,paidThrough:now+7*day};
  await accept(db,admin,lower,now);
  assert.equal(rows.get('users/t1').plan,'sharp');
  assert.equal(+rows.get('users/t1').accessUntil,lower.paidThrough);
  assert.equal((await accept(db,admin,{...order,revision:1},now)).status,'review');
  assert.equal((await accept(db,admin,order,now)).status,'stale');
  assert.equal(rows.get('users/t1').plan,'sharp');
});
test('a BSP revoke preserves separate direct and Whop purchases and cannot affect another owner',async()=>{
  for(const [source,plan] of [['whop','edge'],['direct',9],['whop','pro']]){
    const {db,admin,rows,users}=fixture();
    users.set(order.email,{uid:'paid',email:order.email});
    const profile={plan,planSource:source,billing:'quarterly',accessUntil:new Date(now+12*day),name:'Paid'};
    rows.set('users/paid',profile);
    await accept(db,admin,{...order,revision:1},now);
    const record=()=>rows.get('subscriptionSources/paid');
    await revoke(db,admin,remove(2,'someone-else'),now);
    assert.equal(record().sources.bsp.plan,'platinum');
    users.clear(); // The original email no longer exists.
    await revoke(db,admin,remove(2),now);
    const {planUpdatedAt,...rest}=rows.get('users/paid');
    assert.deepEqual(rest,profile);
    assert.equal(record().sources.bsp,undefined);
    assert.equal(record().revisit,null);
  }
});
test('a mismatched reverse binding cannot remove access or recreate a deleted profile',async()=>{
  const {db,admin,rows}=fixture();
  await accept(db,admin,{...order,revision:1},now);
  const record=rows.get('subscriptionSources/t1');
  record.owner='another';
  assert.equal((await revoke(db,admin,remove(2),now)).status,'review');
  assert.equal(record.sources.bsp.plan,'platinum');
  record.owner=order.owner;
  rows.delete('users/t1');
  assert.equal((await revoke(db,admin,remove(2),now)).status,'revoked');
  assert.equal(rows.has('users/t1'),false);
});

test('a previously materialized BSP plan is never imported as an independent subscription',()=>{
  const result=mergeGrants(null,{plan:'pro',planSource:'bsp'},{
    kind:'bsp',plan:'edge',end:order.paidThrough,revision:2
  },now);
  assert.equal(result.sources.direct,undefined);
  assert.equal(result.effective.plan,'edge');
});

test('Gold pass expires at 90 days and never replaces an independent plan',async()=>{
  const pass={...order,program:'goldSharp90',paidThrough:now+90*day,revision:1};
  assert.ok(validOrder(pass,now));
  assert.equal(validOrder({...pass,paidThrough:pass.paidThrough+1},now),false);
  const {admin,db,rows}=fixture();
  assert.equal((await accept(db,admin,pass,now)).status,'active');
  assert.equal(+rows.get('users/t1').accessUntil,pass.paidThrough);
  assert.equal(rows.get('users/t1').plan,'sharp');
  assert.equal(rows.get('users/t1').planSource,'bsp');
  const r=mergeGrants({sources:{whop:{plan:'pro',end:now+day}}},{},{kind:'bsp',plan:'pro',end:now+7*day},now);
  assert.equal(r.effective.source,'whop');
  assert.equal(r.effective.revisit,now+day);
});

const {features} = require('../permissions');
const {session} = require('../bspAccess');
for (const [source,plan] of [['whop','sharp'],['whop','edge'],['direct',8],['direct','sharp']]) {
  test(source+' '+plan+': same identity, 10 → 12, sign in, 12 → 10 → expired',async()=>{
    const {db,admin,users,rows,created}=fixture();
    const auth=admin.auth(), member={uid:'paid',email:order.email,emailVerified:true};
    auth.getUser=async uid=>uid===member.uid?member:null;
    auth.createCustomToken=async uid=>uid;
    users.set(order.email,member);
    const end=now+369*day;
    rows.set('users/paid',{plan,planSource:source,accessUntil:new Date(end),name:'Existing'});
    const user=()=>rows.get('users/paid'), n=t=>features(user(),t).length;
    assert.equal(n(now),10);
    for(const revision of [1,1]){
      assert.equal((await accept(db,admin,{...order,revision},now)).status,'active');
      assert.equal(n(now),12); assert.equal(user().planSource,'bsp'); assert.equal(user().name,'Existing');
      assert.equal((await session(db,admin,{...order,action:'session'},now)).token,'paid');
      assert.equal((await session(db,admin,{...order,action:'verification'},now)).status,'active');
    }
    assert.equal(created(),0); assert.equal(rows.get('subscriptionSources/paid').revisit,order.paidThrough);
    await sync(db,admin,'paid',{kind:'refresh'},{},order.paidThrough);
    assert.equal(n(order.paidThrough),10); assert.equal(user().planSource,source);
    assert.equal(+user().accessUntil,end); assert.equal(n(end),0);
    assert.equal((await session(db,admin,{...order,action:'session'},order.paidThrough)).status,'review');
  });
}
test('Whop renewal, cancellation, Syndicate priority and active BSP fallback',async()=>{
  const {db,admin,rows}=fixture();
  await accept(db,admin,order,now);
  const n=()=>features(rows.get('users/t1'),now).length;
  const update=(plan,active=true)=>sync(db,admin,'t1',{kind:'whop',active,plan,end:now+90*day},{},now);
  await update('sharp');assert.equal(n(),12);
  await update('syndicate');assert.equal(n(),14);
  await update('syndicate',false);assert.equal(n(),12);
  await update('edge');assert.equal(n(),12);
  await revoke(db,admin,remove(1),now);assert.equal(n(),10);
});
test('legacy BSP pro and a new named Platinum order identify the same subscription',async()=>{
  const {db,admin,rows,users}=fixture();
  await accept(db,admin,{...order,revision:1},now);
  rows.get('subscriptionSources/t1').sources.bsp.plan='pro';
  rows.get('users/t1').plan='pro';
  admin.auth().getUser=async()=>users.get(order.email);
  assert.equal((await accept(db,admin,{...order,revision:1},now)).status,'active');
  assert.equal((await session(db,admin,{...order,action:'verification'},now)).status,'active');
  assert.equal(features(rows.get('users/t1'),now).length,12);
});

test('one-tap access requires the same verified Platinum binding and 12 tools',async()=>{
  const {session}=require('../bspAccess');
  const {db,admin,users,rows}=fixture();
  const auth=admin.auth();
  const user={uid:'linked',email:order.email,emailVerified:true};
  users.set(order.email,user);
  auth.getUser=async()=>user;
  let issued=0;
  auth.createCustomToken=async uid=>{assert.equal(uid,user.uid);issued++;return 'mock'};
  const run=(action='mobileSession',destination=user.uid)=>session(db,admin,{...order,action,destination,bspVerified:true},now);
  assert.equal((await run()).status,'review');
  await accept(db,admin,order,now);
  assert.equal(require('../permissions').features(rows.get('users/linked'),now).length,12);
  assert.deepEqual(await run('mobileCheck'),{status:'active',uid:user.uid});
  assert.equal(issued,0);
  assert.equal((await run()).token,'mock');
  assert.equal((await run('mobileSession','another')).status,'review');
  for(const patch of [{emailVerified:false},{disabled:true},{multiFactor:{enrolledFactors:[{}]}}]){
    Object.assign(user,patch);
    assert.equal((await run()).status,'review');
    Object.assign(user,{emailVerified:true,disabled:false,multiFactor:null});
  }
  rows.get('bspBindings/u1').revoked=true;
  assert.equal((await run()).status,'review');
  assert.equal(issued,1);
});
test('only a provisioned, single-source Platinum UID gets a scoped session', async()=>{
 const {db,admin,users,rows}=fixture();
 const {session}=require('../bspAccess');
 await accept(db,admin,order,now);
 const user=users.get(order.email);
 const auth=admin.auth();
 auth.getUser=async()=>user;
 auth.createCustomToken=async(uid,claims)=>{assert.equal(uid,user.uid);assert.equal(claims.bspMobileUntil,order.paidThrough);return 'mock'};
 const run=()=>session(db,admin,{...order,action:'mobileSession',destination:user.uid,bspVerified:false},now);
 assert.equal((await run()).token,'mock');
 user.emailVerified=true;assert.equal((await run()).status,'review');user.emailVerified=false;
 user.providerData=[{}];assert.equal((await run()).status,'review');user.providerData=[];
 const sources=rows.get('subscriptionSources/'+user.uid).sources;
 sources.direct={};assert.equal((await run()).status,'review');delete sources.direct;
 delete rows.get('bspBindings/u1').mobileOrigin;assert.equal((await run()).status,'review');
});
