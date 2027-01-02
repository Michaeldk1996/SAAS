'use strict';
// All prices are integer euro cents. The browser selects a destination, never
// a customer, payment method, credit, current plan, renewal date or charge.
const {randomUUID}=require('node:crypto');
const {offers,match,offerKey}=require('./whopCatalog');
const routes=Object.freeze({
  sharpFounding90:['syndicate90','sharpFounding365','syndicate365'],
  sharp90:['syndicate90','sharpFounding365','syndicate365'],
  sharpFounding365:['syndicate365'],
  sharp365:['syndicate365'],syndicate90:['syndicate365'],syndicate365:[]
});
const day=86400000;
const reject=(message='Membership changed. Refresh your account.',code=409)=>{
  throw Object.assign(Error(message),{publicError:message,status:code});
};
const id=(v,prefix)=>typeof v==='string' && v.startsWith(prefix) && /^[a-zA-Z0-9_]+$/.test(v);
const date=v=>typeof v==='number' ? (v<1e11?v*1000:v) : Date.parse(v);
const euros=m=>m?.currency==='eur'?Math.round(Number(m.amount)*100):NaN;
function price(from,to,start,end,now){
  if(!Object.hasOwn(routes,from)||!routes[from].includes(to)) reject('This change is unavailable.');
  const a=offers[from],b=offers[to],annual=b.days===365;
  if(![start,end,now].every(Number.isSafeInteger)||start>now||end<=now||end-start>(a.days+2)*day)reject();
  // A manually shortened term cannot increase the credit.
  const left=Math.min(1,(end-now)/Math.max(end-start,a.days*day));
  const renewal=b.amount*100;
  const credit=Math.round(a.amount*100*left);
  const due=renewal-credit;
  if(due<100||end-now<5*60000)reject('This term is about to renew. Try again after renewal.');
  return {from,to,annual,credit,due,renewal,renewAt:now+b.days*day,days:b.days,freshTerm:true};
}
function identify(m,scope){
  const offer=match(m,scope.ids,scope);
  if(!offer||!id(m.id,'mem_')||!id(m.member_id,'mber_')||
    (m.account_id||m.account?.id)!==scope.account||euros(m.renewal_price)!==offer.amount*100||
    Number(m.billing_period_days)!==offer.days)reject();
  return offerKey(offer);
}
const receipt=o=>({id:o.id,state:o.state,expires:o.expires,...o.terms,
  ...(o.legacySharpLabel?{to:'sharp365'}:{}),
  ...(o.delayedAt&&o.state==='processing'?{delayed:true}:{}),
  ...(o.unavailable?{unavailable:true}:{})});
function service({db,scope,api,sync,onDelay=()=>{},clock=Date.now}){
  const orders=db.collection('whopChanges');
  const read=mid=>api('memberships/'+mid);
  const write=(path,body,key,method='POST')=>api(path,{method,body,key});
  async function current(uid,email){
    const [profile,record]=await Promise.all(['users','subscriptionSources'].map(c=>db.collection(c).doc(uid).get()));
    const p=profile.data(), sources=record.get('sources')||{};
    const paid=Object.keys(sources).filter(k=>k.startsWith('whop_') && sources[k].end>clock());
    if(!p||p.planSource!=='whop'||!id(p.whopMembershipId,'mem_')||
       !paid.includes('whop_'+p.whopMembershipId))reject('Only one active Whop plan can be changed here.');
    const mid=p.whopMembershipId;
    const binding=await db.collection('whopBindings').doc(mid).get();
    if(binding.get('uid')!==uid)reject('Your membership needs verification.',403);
    const m=await read(mid);
    if(m.id!==mid||m.status!=='active'||m.cancel_at_period_end||m.scheduled_variant_id||
      ['pending','refund_processing','refund_failed'].includes(m.latest_variant_change?.status))reject();
    // A replaced grant can still be in its paid or grace window.
    // Never offer a second upgrade if another subscription is still renewing.
    for(const key of paid){
      if(key==='whop_'+mid)continue;
      const previous=await read(key.slice(5));
      if(previous.id!==key.slice(5)||previous.member_id!==m.member_id||
        !previous.cancel_at_period_end&&!['canceled','cancelled','expired','completed'].includes(previous.status))reject();
    }
    const from=identify(m,scope);
    const member=await api('members/'+m.member_id);
    const owner=member.email||member.user?.email;
    if(member.id!==m.member_id||!owner||owner.trim().toLowerCase()!==email.trim().toLowerCase())reject('Membership owner mismatch.',403);
    return {mid,from,member:m.member_id,start:date(m.current_period_start),end:date(m.current_period_end)};
  }
  async function quote(uid,email,to){
    const ref=orders.doc(uid);
    // The replacement may already be active while the original is being stopped.
    // Recover that order before checking eligibility for another purchase.
    const open=(await ref.get()).data();
    if(open && ['processing','review'].includes(open.state))return receipt(open);
    const source=await current(uid,email),now=clock();
    // The existing account page recognizes only the original yearly label.
    // The stored target, consent amount and Whop variant use the founding offer.
    const legacySharpLabel=to==='sharp365';
    const terms=price(source.from,legacySharpLabel?'sharpFounding365':to,source.start,source.end,now);
    const o={uid,id:randomUUID(),state:'quoted',source,terms,legacySharpLabel,created:now,expires:now+120000};
    return db.runTransaction(async tx=>{
      const last=(await tx.get(ref)).data();
      if(last&&['processing','review'].includes(last.state))return receipt(last);
      // Another tab may have completed an upgrade during the provider lookup.
      if(last?.state==='applied' && (last.id!==open?.id || open.state!=='applied'))reject();
      tx.set(ref,o);
      return receipt(o);
    });
  }
  async function update(o,values){
    const ref=orders.doc(o.uid);
    return db.runTransaction(async tx=>{
      const old=(await tx.get(ref)).data();
      if(old?.id!==o.id)reject();
      if(old.state!=='processing')return old;
      const next={...old,...values};
      tx.set(ref,next);return next;
    });
  }
  async function paymentMethod(o){
    const {mid,member}=o.source;
    const list=await api('payments?'+new URLSearchParams({account_id:scope.account,membership_id:mid,first:'20'}));
    // Select the latest receipt first. An older card must never be substituted
    // when the current payment was refunded or has no reusable method.
    const receipts=list.data.filter(p=>p.status==='paid'&&p.membership_id===mid&&p.member_id===member&&
      ['subscription_create','subscription_cycle','subscription_renewal'].includes(p.billing_reason));
    if(receipts.length>1 && receipts.some(p=>!Number.isFinite(date(p.paid_at))))
      reject('Could not verify the current payment. Contact support before upgrading.');
    const p=receipts.sort((a,b)=>date(b.paid_at)-date(a.paid_at))[0];
    if(!p || !id(p.payment_method_id,'payt_'))reject('No eligible saved payment method. Update your card in Whop.');
    if(p.paid_at!=null && (!Number.isFinite(date(p.paid_at)) || date(p.paid_at)<o.source.start-day ||
       date(p.paid_at)>=o.source.end || receipts[1] && date(receipts[1].paid_at)===date(p.paid_at)))
      reject('Could not verify the current payment. Contact support before upgrading.');
    // An earlier upgrade paid partly by credit is worth its full new term.
    // Only a server-recorded upgrade can explain a below-list source payment.
    const full=offers[o.source.from].amount*100;
    const prior=euros(p.total)!==full && id(p.id,'pay_') ?
      (await db.collection('whopUpgradeReceipts').doc(p.id).get()).data() : null;
    const carried=prior && prior.uid===o.uid && prior.mid===mid && prior.plan===o.source.from &&
      prior.order===p.metadata?.stennisfy_order && prior.amount===euros(p.total) &&
      prior.credit+prior.amount===full;
    if((euros(p.total)!==full&&!carried)||Number(p.refunded_amount?.amount||0)>0||
       (p.variant_id&&p.variant_id!==scope.ids[o.source.from])||(p.account_id&&p.account_id!==scope.account))
      reject('The original payment differs from the standard euro price or has a refund. Contact support for an upgrade quote.');
    // Whop calculates tax using the billing location on the original payment.
    // Never accept an address from the browser or save it to the order.
    const address={};
    for(const field of ['country','state','postal_code']){
      const value=p.billing_address?.[field];
      if(typeof value==='string'&&value.trim())address[field]=value.trim();
    }
    if(!/^[A-Z]{2}$/.test(address.country||''))reject('Check your billing location in Whop before upgrading.');
    return {id:p.payment_method_id,address};
  }
  async function verifyTarget(terms) {
    const offer=offers[terms.to], target=scope.ids[terms.to];
    const v=await api('variants/'+target);
    if(v.id!==target || (v.account_id||v.account?.id)!==scope.account ||
       (v.account?.id&&v.account.id!==scope.account) || v.product?.id!==scope.products[offer.product] ||
       v.currency!=='eur'||v.billing_type!=='renewal'||v.billing_period!==offer.days||
       v.trial_period_days>0||Number(v.initial_price)!==0||v.unlimited_stock!==true||
       Number(v.renewal_price)!==offer.amount||euros(v.initial_price_due)!==terms.renewal||
       terms.renewal!==offer.amount*100)reject('The offer changed. Refresh your account before continuing.');
  }
  async function confirm(uid,email,orderId){
    const ref=orders.doc(uid);
    let o=(await ref.get()).data();
    if(!o||o.id!==orderId)reject('Request a new price first.');
    if(o.state!=='quoted')return receipt(o);
    // Never use consent for a former difference-only quote to start a new term.
    if(!o.terms.freshTerm || o.expires<=clock())reject('Request a new price first.');
    const fresh=await current(uid,email);
    if(Object.keys(fresh).some(k=>fresh[k]!==o.source[k]))reject();
    await verifyTarget(o.terms);
    const method=await paymentMethod(o);
    const claimed=await db.runTransaction(async tx=>{
      const now=clock(),data=(await tx.get(ref)).data();
      if(data?.id!==orderId||data.expires<=now)reject('This price has expired. Refresh your quote.');
      if(data.state!=='quoted')return false;
      const processing={...data,state:'processing',started:now,retryAt:now+60000};
      tx.set(ref,processing);
      return processing;
    });
    if(!claimed)return status(uid,orderId);
    o=claimed;
    const {member}=o.source, target=scope.ids[o.terms.to];
    let submitted=false;
    try{
      // A private single-use credit is limited to the replacement's first payment.
      let promo;
      if(o.terms.credit){
        const code='SF'+randomUUID().replaceAll('-','').slice(0,18).toUpperCase();
        const discount=await write('promo_codes',{account_id:scope.account,code,
          amount_off:o.terms.credit/100,base_currency:'eur',promo_type:'flat_amount',
          promo_duration_months:1,stock:1,unlimited_stock:false,one_per_customer:true,
          variant_ids:[target],expires_at:new Date(clock()+300000).toISOString()},o.id+'-credit');
        if(!discount.id || (discount.promo_duration_months!=null && discount.promo_duration_months!==1))
          return receipt(await update(o,{state:'failed',unavailable:true,retryAt:null}));
        promo=code;
      }
      const purchase={account_id:scope.account,variant_id:target,...(promo?{promo_code:promo}:{})};
      const estimate=await write('payment_quotes',{...purchase,address:method.address},o.id+'-estimate');
      if(!id(estimate.id,'pq_')||estimate.account_id!==scope.account||
        !['calculated','not_applicable'].includes(estimate.tax_status)||euros(estimate.total)!==o.terms.due)
        return receipt(await update(o,{state:'failed',unavailable:true,retryAt:null}));
      submitted=true;
      const p=await write('payments',{...purchase,member_id:member,
        payment_method_id:method.id,quote_id:estimate.id,off_session:true,
        metadata:{stennisfy_order:o.id}},o.id+'-replacement');
      if(!id(p.id,'pay_'))throw Error('Missing charge reference');
      o=await update(o,{payment:p.id});
    }catch(e){
      // A failed discount or tax estimate cannot have charged the card.
      if(!submitted || e.rejected)return receipt(await update(o,{state:'failed',unavailable:!submitted||!!e.unavailable,retryAt:null}));
      // Ambiguous network results must never trigger a second charge.
    }
    return settle(o);
  }
  async function settle(o){
    const {mid,member,end}=o.source;
    const paid=o.terms.due;
    // Poll the original payment only. A slow response is never permission to resubmit.
    const pending=async()=>{
      const now=clock(),elapsed=now-o.started;
      const delayed=elapsed>=5*60000&&!o.delayedAt;
      const next=await update(o,{
        ...(delayed?{delayedAt:now}:{}),
        ...(elapsed>=day?{state:'review',retryAt:null}:{retryAt:now+60000})
      });
      if(delayed&&next.delayedAt===now)onDelay({order:o.id,payment:o.payment||null});
      return receipt(next);
    };
    const failed=async()=>receipt(await update(o,{state:'failed',retryAt:null}));
    try{
      const old=await read(mid);
      if(old.id!==mid||old.member_id!==member||(old.account_id||old.account?.id)!==scope.account) return pending();
      // Previously submitted annual replacements can still be reconciled.
      // A pending legacy in-place change must never trigger another purchase.
      if(!o.terms.freshTerm&&!o.terms.annual)return receipt(await update(o,{state:'review',retryAt:null}));
      if(!o.payment){
        const found=await api('payments?'+new URLSearchParams({account_id:scope.account,member_id:member,variant_id:scope.ids[o.terms.to],first:'25'}));
        const p=found.data.find(p=>p.metadata?.stennisfy_order===o.id);
        if(!p||!id(p.id,'pay_'))return pending();
        o=await update(o,{payment:p.id});
      }
      const p=await api('payments/'+o.payment);
      if(p.member_id!==member||p.id!==o.payment||(p.account_id&&p.account_id!==scope.account)||
        p.metadata?.stennisfy_order!==o.id||(p.variant_id&&p.variant_id!==scope.ids[o.terms.to]))return pending();
      if(['failed','canceled','cancelled','uncollectible','void'].includes(p.status))return failed();
      if(p.status!=='paid'||p.substatus&&p.substatus!=='succeeded'||Number(p.refunded_amount?.amount||0)>0||euros(p.total)!==o.terms.due||!id(p.membership_id,'mem_')||p.membership_id===mid)return pending();
      const next=p.membership_id;
      const m=await read(next);
      if(m.id!==next||m.member_id!==member||identify(m,scope)!==o.terms.to||m.status!=='active'||
         m.cancel_at_period_end||!(date(m.current_period_end)>clock()))return pending();
      const start=date(m.current_period_start),finish=date(m.current_period_end);
      if(!Number.isFinite(start)||start<o.started-60000||start>clock()+60000||
         Math.abs(finish-start-o.terms.days*day)>2*day)return pending();
      if(!old.cancel_at_period_end && !['canceled','cancelled','expired','completed'].includes(old.status)){
        if(old.status!=='active')return pending();
        if(identify(old,scope)!==o.source.from||date(old.current_period_end)!==end)return pending();
        const stopped=await write('memberships/'+mid,{cancel_at_period_end:true},o.id+'-stop','PATCH');
        if(stopped.id!==mid||stopped.cancel_at_period_end!==true)return pending();
      }
      await db.collection('whopUpgradeReceipts').doc(p.id).set({
        uid:o.uid,mid:next,order:o.id,plan:o.terms.to,amount:paid,credit:o.terms.credit
      });
      await sync(next,o.uid);
      return receipt(await update(o,{state:'applied',retryAt:null,terms:{...o.terms,due:paid,renewAt:date(m.current_period_end)}}));
    }catch{return pending();}
  }
  async function status(uid,orderId){
    const o=(await orders.doc(uid).get()).data();
    if(orderId===undefined){
      // Fresh page loads resume outstanding orders even in a different tab.
      // Never restore an unconfirmed quote or an old success as a new purchase.
      if(!o || !['processing','review'].includes(o.state))return {state:'idle'};
    }else if(!o || o.id!==orderId)reject('No matching order.',404);
    return o.state==='processing' && o.retryAt<=clock()?settle(o):receipt(o);
  }
  async function retry(){
    const due=await orders.where('retryAt','>',0).where('retryAt','<=',clock()).limit(25).get();
    for(const row of due.docs){
      // A stale snapshot of a completed order must not delay other members.
      try{ await status(row.id,row.data().id); }
      catch(e){ if(e.status!==404)throw e; }
    }
  }
  return {quote,confirm,status,retry};
}
module.exports={routes,price,service,identify};
