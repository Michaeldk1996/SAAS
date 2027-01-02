'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {service}=require('../upgrades');
const {offers}=require('../whopCatalog');

function setup(){
 const now=Date.now(),day=86400000,member='mber_test',email='buyer@example.invalid';
 const scope={ids:{sharpFounding90:'plan_founder',sharp90:'plan_a',sharp365:'plan_b',syndicate90:'plan_c',syndicate365:'plan_d'},
  products:{sharp:'prod_sharp',syndicate:'prod_syndicate'},account:'biz_qa'};
 const euro=amount=>({currency:'eur',amount});
 const old={id:'mem_old',status:'active',member_id:member,account_id:scope.account,
  variant_id:'plan_a',product_id:'prod_sharp',renewal_price:euro(237),billing_period_days:90,
  current_period_start:now-45*day,current_period_end:now+45*day};
 const rows=new Map([
  ['users/qa',{planSource:'whop',whopMembershipId:old.id}],
  ['subscriptionSources/qa',{sources:{whop_mem_old:{end:old.current_period_end}}}],
  ['whopBindings/mem_old',{uid:'qa'}]
 ]);
 const db={collection:name=>({doc:id=>{
  const path=name+'/'+id;
  return {get:async()=>({data:()=>rows.get(path),get:k=>rows.get(path)?.[k]}),set:data=>rows.set(path,data)};
 }}),runTransaction:fn=>fn({get:ref=>ref.get(),set:(ref,data)=>ref.set(data),update:(ref,v)=>ref.set({...rows.get('whopChanges/qa'),...v})})};
 const source={id:'pay_start',membership_id:old.id,status:'paid',member_id:member,payment_method_id:'payt_saved',
  billing_reason:'subscription_create',total:euro(237),paid_at:old.current_period_start,billing_address:{country:'US'}};
 const payments=[source],writes=[];
 const state={fail:'',reads:0,now,alerts:[],synced:[]};
 const api=async(path,{method,body}={})=>{
  if(path==='promo_codes')state.discount=body;
  if(method==='POST')writes.push(path);
  else state.reads++;
  if(state.fail===path)throw Error('Test timeout');
  if(state.pending&&path==='payments')return {id:'pay_slow'};
  if(state.pending&&path==='payments/pay_slow')return state.pending;
  if(state.next&&path==='memberships/mem_next')return state.next;
  if(path==='memberships/mem_old'&&method==='PATCH'){
    assert.equal(state.pending.status,'paid');
    assert.equal(body.cancel_at_period_end,true);
    old.cancel_at_period_end=true;
  }
  if(path==='memberships/mem_old')return old;
  if(path==='members/'+member)return {id:member,email};
  if(path.startsWith('payments?'))return {data:payments};
  if(path==='variants/plan_d')return {id:'plan_d',account_id:scope.account,product:{id:'prod_syndicate'},
   currency:'eur',billing_type:'renewal',billing_period:365,initial_price:0,unlimited_stock:true,
   renewal_price:offers.syndicate365.amount,initial_price_due:euro(997)};
  if(path==='promo_codes')return {id:'promo_qa',promo_duration_months:1};
  if(path==='payment_quotes')return {id:'pq_qa',account_id:scope.account,tax_status:'calculated',total:euro(997-state.discount.amount_off)};
  throw Error('Unexpected request '+path);
 };
 const svc=service({db,scope,api,clock:()=>state.now,onDelay:info=>state.alerts.push(info),sync:id=>{assert.equal(id,state.next.id);state.synced.push(id)}});
 return {old,svc,rows,state,payments,writes,source,quote:()=>svc.quote('qa',email,'syndicate365'),confirm:id=>svc.confirm('qa',email,id)};
}
for(const target of ['promo_codes','payment_quotes']){
 test(target+' timeout stops before charging and permits a fresh quote',async()=>{
  const f=setup();f.state.fail=target;
  const q=await f.quote();
  const failed=await f.confirm(q.id);
  assert.equal(failed.state,'failed');assert.equal(failed.unavailable,true);
  assert.equal(f.writes.includes('payments'),false);
  assert.notEqual((await f.quote()).id,q.id);
 });
}
test('lost response resumes the same payment, even with overlapping grants',async()=>{
 const f=setup();
 assert.equal((await f.svc.status('qa')).state,'idle');
 const q=await f.quote();
 assert.equal((await f.svc.status('qa')).state,'idle');
 f.state.fail='payments';
 assert.equal((await f.confirm(q.id)).state,'processing');
 f.old.cancel_at_period_end=true;
 const reads=f.state.reads;
 for(const reply of [await f.svc.status('qa'),await f.quote(),await f.confirm(q.id)]){
  assert.equal(reply.id,q.id);assert.equal(reply.state,'processing');
 }
 assert.equal(f.state.reads,reads);
 assert.equal((await f.svc.status('different')).state,'idle');
 await assert.rejects(f.svc.status('different',q.id),{status:404});
 assert.equal(f.writes.filter(p=>p==='payments').length,1);
});
for(const which of ['refunded','no saved method','stale','ambiguous']){
 test('never use an older receipt when current payment is '+which,async()=>{
  const f=setup();
  const newer={...f.source,id:'pay_current',billing_reason:'subscription_cycle'};
  if(which==='refunded')newer.refunded_amount={currency:'eur',amount:1};
  if(which==='no saved method')newer.payment_method_id=null;
  if(which!=='ambiguous')f.source.paid_at-=90*86400000;
  if(which!=='stale')f.payments.push(newer);
  const q=await f.quote();
  await assert.rejects(f.confirm(q.id),{status:409});
  assert.deepEqual(f.writes,[]);
 });
}
test('founding receipt credits only €88.50 halfway through a quarter',async()=>{
 const f=setup();
 f.old.variant_id=f.source.variant_id='plan_founder';
 f.old.renewal_price=f.source.total={currency:'eur',amount:177};
 const q=await f.quote();
 assert.equal(q.from,'sharpFounding90');
 assert.equal(q.due,90850);
 f.state.fail='payments';
 assert.equal((await f.confirm(q.id)).state,'processing');
 assert.equal(f.state.discount.amount_off,88.5);
 assert.equal(f.state.discount.promo_duration_months,1);
 assert.deepEqual(f.state.discount.variant_ids,['plan_d']);
});
test('standard and founding payments cannot be substituted for each other',async()=>{
 const f=setup();
 f.old.variant_id='plan_founder';
 f.old.renewal_price={currency:'eur',amount:177};
 const q=await f.quote();
 await assert.rejects(f.confirm(q.id),{status:409});
 assert.deepEqual(f.writes,[]);
});
for(const outcome of ['paid','void','incomplete']){
 test('open payment stays locked and reconciles safely when '+outcome,async()=>{
  const f=setup(),s=f.state,q=await f.quote(),day=86400000;
  s.pending={id:'pay_slow',member_id:f.old.member_id,variant_id:'plan_d',
    metadata:{stennisfy_order:q.id},status:'open',substatus:'incomplete',
    total:{currency:'eur',amount:q.due/100},membership_id:'mem_next'};
  assert.equal((await f.confirm(q.id)).state,'processing');
  s.now+=5*60000;
  assert.equal((await f.svc.status('qa')).delayed,true);
  s.now+=60000;
  for(const r of [await f.svc.status('qa'),await f.quote(),await f.confirm(q.id)]){
    assert.equal(r.id,q.id);assert.equal(r.state,'processing');
  }
  assert.equal(s.alerts.length,1);
  assert.equal(f.old.cancel_at_period_end,undefined);
  assert.deepEqual(s.synced,[]);
  s.now+=outcome==='incomplete'?day:60000;
  if(outcome==='paid'){
    Object.assign(s.pending,{status:'paid',substatus:'succeeded'});
    s.next={...f.old,id:'mem_next',product_id:'prod_syndicate',variant_id:'plan_d',
      billing_period_days:365,renewal_price:{currency:'eur',amount:997},
      current_period_start:s.now,current_period_end:s.now+365*day};
  }else if(outcome==='void')s.pending.status='void';
  const expected={paid:'applied',void:'failed',incomplete:'review'}[outcome];
  assert.equal((await f.svc.status('qa',q.id)).state,expected);
  assert.equal((await f.confirm(q.id)).state,expected);
  assert.equal(!!f.old.cancel_at_period_end,outcome==='paid');
  assert.deepEqual(s.synced,outcome==='paid'?['mem_next']:[]);
  assert.equal(f.writes.filter(x=>x==='payments').length,1);
  if(outcome==='incomplete')assert.equal((await f.quote()).state,'review');
 });
}
test('existing yearly button quotes the founding offer without changing the old page label',async()=>{
 const f=setup();
 const q=await f.svc.quote('qa','buyer@example.invalid','sharp365');
 assert.equal(q.to,'sharp365');
 assert.equal(q.renewal,49700);
 assert.equal(q.due,37850);
 assert.equal(f.rows.get('whopChanges/qa').terms.to,'sharpFounding365');
});
