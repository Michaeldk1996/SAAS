'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {service}=require('../upgrades');
const {offers}=require('../whopCatalog');

function setup(){
 const now=Date.now(),day=86400000,member='mber_test',email='buyer@example.invalid';
 const scope={ids:{sharp90:'plan_a',sharp365:'plan_b',syndicate90:'plan_c',syndicate365:'plan_d'},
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
 const state={fail:'',reads:0};
 const api=async(path,{method}={})=>{
  if(method==='POST')writes.push(path);
  else state.reads++;
  if(state.fail===path)throw Error('Test timeout');
  if(path==='memberships/mem_old')return old;
  if(path==='members/'+member)return {id:member,email};
  if(path.startsWith('payments?'))return {data:payments};
  if(path==='variants/plan_d')return {id:'plan_d',account_id:scope.account,product:{id:'prod_syndicate'},
   currency:'eur',billing_type:'renewal',billing_period:365,initial_price:0,unlimited_stock:true,
   renewal_price:offers.syndicate365.amount,initial_price_due:euro(997)};
  if(path==='promo_codes')return {id:'promo_qa',promo_duration_months:1};
  if(path==='payment_quotes')return {id:'pq_qa',account_id:scope.account,tax_status:'calculated',total:euro(878.50)};
  throw Error('Unexpected request '+path);
 };
 const svc=service({db,scope,api,clock:()=>now,sync:()=>assert.fail('no access change expected')});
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
