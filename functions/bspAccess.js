'use strict';

// Keep independent paid terms in a server-only collection. The website and app
// both consume the same materialized users/{uid}.plan and accessUntil.
const {rank,tiers}=require('./permissions');
const sameBspPlan=(a,b)=>rank(a,'bsp')>0 && rank(a,'bsp')===rank(b,'bsp');
const millis = t => t?.toMillis?.() ?? (t instanceof Date ? +t : t);
const validOwner = owner => typeof owner==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(owner);
const validRevision = n => Number.isSafeInteger(n) && n>0;
// Once an owner has a versioned change, an old unversioned payment can never
// undo it. Keep the high-water mark even when there is no linked account yet.
function outdated(binding,revision,revoking=false) {
  const current=binding.get('revision') || 0;
  return current>(revision || 0) ||
    (current===revision && !!binding.get('revoked')!==revoking);
}
function choose(sources, now) {
  const active = Object.entries(sources).filter(([key,s]) =>
    s && rank(s.plan,key)>0 && ((s.end===null && key==='direct') ||
      (Number.isSafeInteger(s.end) && s.end>now)));
  // Pick the strongest active tier. Retain every source and its original end date.
  active.sort(([sa,a],[sb,b]) => rank(b.plan,sb)-rank(a.plan,sa) ||
    (b.end ?? Infinity)-(a.end ?? Infinity) || Number(sa==='bsp')-Number(sb==='bsp'));
  const [source, best] = active[0] || ['free',{plan:'free',end:null}];
  const fallback = best.end && active.slice(1).some(([,s])=>s.end===null || s.end>best.end);
  return {source:source.startsWith('whop_')?'whop':source, ...best, revisit:fallback ? best.end : null};
}
function validOrder(data, now) {
  return data && typeof data.program==='string' && Object.hasOwn(tiers,data.program) &&
    validOwner(data.owner) && (data.revision===undefined || validRevision(data.revision)) &&
    typeof data.email==='string' &&
    data.email.length<=254 && /^[^\s@]+@[^\s@]+$/.test(data.email) &&
    Number.isSafeInteger(data.paidThrough) && data.paidThrough>now &&
    data.paidThrough<=now+(data.program==='goldSharp90'?90:370)*86400000;
}
function mergeGrants(existing, profile, event, now) {
  const sources = {...existing?.sources};
  if(sources.whop && validOwner(profile.whopMembershipId)){
    sources['whop_'+profile.whopMembershipId]=sources.whop;
    delete sources.whop;
  }
  if (sources.bsp?.plan==='pro') sources.bsp={...sources.bsp,plan:'platinum'};
  // Import any pre-existing Whop, manual or higher-tier access once.
  if (!existing && profile.planSource!=='bsp' && rank(profile.plan)) {
    const key=profile.planSource==='whop' ?
      (validOwner(profile.whopMembershipId) ? 'whop_'+profile.whopMembershipId : 'whop') : 'direct';
    sources[key]={plan:profile.plan,end:millis(profile.accessUntil)??null,billing:profile.billing||null};
  }
  if (event.kind==='bsp') {
    const old=sources.bsp;
    // Ordered changes can shorten a term or move from Sharp+ to Sharp.
    // Older, unversioned payments can only increase access.
    if (event.revision || !old || old.end<event.end || (old.end===event.end && rank(event.plan)>rank(old.plan))) {
      sources.bsp={plan:event.plan,end:event.end,billing:event.billing||'yearly'};
    }
  }
  if (event.kind==='revoke') delete sources.bsp;
  if (event.kind==='whop') {
    const key=event.membershipId && validOwner(event.membershipId) ? 'whop_'+event.membershipId : 'whop';
    if(event.active && Number.isSafeInteger(event.end)) sources[key]={plan:event.plan,end:event.end,billing:event.billing||null,variant:event.variant||null,
      ...(event.cancelAtPeriodEnd?{cancelAtPeriodEnd:true}:{})};
    else delete sources[key];
  }
  const effective=choose(sources,now);
  return {sources,effective};
}
async function sync(db, admin, uid, event, other={}, now=Date.now()) {
  const revoking=event.kind==='revoke';
  const owner=event.kind==='bsp' || revoking ? db.collection('bspBindings').doc(event.owner) : null;
  return db.runTransaction(async tx=>{
    const whop=event.kind==='whop' && validOwner(event.membershipId) ?
      db.collection('whopBindings').doc(event.membershipId) : null;
    const binding=whop && await tx.get(whop);
    const whopOwner=binding && binding.get('uid');
    if(binding && event.updatedAt && binding.get('updatedAt')>event.updatedAt) return {status:'stale'};
    if(whopOwner && whopOwner!==uid) return {status:'review'};
    const bound=owner && await tx.get(owner);
    if (bound && outdated(bound,event.revision,revoking)) return {status:'stale'};
    const linked=bound?.get('uid');
    // Revocations target only the original UID, even after an email change.
    if (revoking && !linked) {
      tx.set(owner,{revision:event.revision,revoked:true});
      return {status:'revoked'};
    }
    const target=revoking ? linked : uid;
    if (linked && linked!==target) return {status:'review'};
    const profile=db.collection('users').doc(target);
    const access=db.collection('subscriptionSources').doc(target);
    const member=await tx.get(profile);
    const record=await tx.get(access);
    const old=record.data();
    if (owner && ((old?.owner && old.owner!==event.owner) ||
        (revoking && old?.owner!==event.owner))) return {status:'review'};
    if (owner && event.revision && bound.get('revision')===event.revision) {
      if (revoking) return {status:'revoked'};
      const existing=old?.sources?.bsp;
      return {status:sameBspPlan(existing?.plan,event.plan) && existing?.end===event.end ? 'active' : 'review'};
    }
    if(event.kind==='refresh' && (!record.exists || !member.exists)) {
      if (record.exists) tx.update(access,{revisit:null});
      return {status:'skipped'};
    }
    const {sources,effective}=mergeGrants(old,member.data()||{},event,now);
    const del=admin.firestore.FieldValue.delete();
    if(whop) {
      tx.set(whop,{uid:target,updatedAt:event.updatedAt||binding.get('updatedAt')||0});
    }
    // A canceled quarterly term can outlast a shortened annual term. Keep
    // paid access through the longer term, but show the renewing subscription.
    const primary=Object.entries(sources).filter(([k,v])=>k.startsWith('whop_') && v?.end>now && rank(v.plan)>0)
      .sort(([,a],[,b])=>rank(b.plan)-rank(a.plan) ||
        Number(!!a.cancelAtPeriodEnd)-Number(!!b.cancelAtPeriodEnd) || b.end-a.end)[0];
    if(primary) {
      const [key,term]=primary,mid=key.slice(5);
      if(whop && mid!==event.membershipId) other={whopMembershipId:mid};
      else other={...other,whopMembershipId:mid};
      if(effective.source==='whop' && rank(term.plan)===rank(effective.plan)){
        effective.billing=term.billing;
        if(term.end<effective.end)effective.revisit=Math.min(term.end,effective.revisit??Infinity);
      }
    }
    // Preserve origin only when BSP itself created this exact Firebase identity.
    const provisioned = event.createdForBsp===true || bound?.get('mobileOrigin')===target;
    if(owner) tx.set(owner,{uid:target,...(provisioned ? {mobileOrigin:target}:{}),...(event.revision ? {revision:event.revision,revoked:revoking} : {})});
    tx.set(access,{sources,owner:event.owner||old?.owner||null,revisit:effective.revisit});
    if (revoking && !member.exists) return {status:'revoked'};
    tx.set(profile,{...other,plan:effective.plan,planSource:effective.source,
      billing:effective.billing||del, accessUntil:effective.end ? new Date(effective.end) : del,
      planUpdatedAt:admin.firestore.FieldValue.serverTimestamp()}, {merge:true});
    return {status:revoking?'revoked':effective.source==='free'?'free':'active',plan:effective.plan};
  });
}
async function accept(db,admin,data,now=Date.now()) {
  if(!validOrder(data,now)) return {status:'review'};
  const binding=await db.collection('bspBindings').doc(data.owner).get();
  if(outdated(binding,data.revision)) return {status:'stale'};
  const email=data.email.toLowerCase();
  const auth=admin.auth();
  let user,createdForBsp=false;
  try { user=await auth.getUserByEmail(email); }
  catch(e) {
    if(e.code!=='auth/user-not-found') throw e;
    if(binding.get('uid')) return {status:'review'};
    try { user=await auth.createUser({email}); createdForBsp=true; }
    catch(error) {
      if(error.code!=='auth/email-already-exists') throw error;
      user=await auth.getUserByEmail(email);
    }
  }
  if(user.disabled || user.email?.toLowerCase()!==email) return {status:'review'};
  const result=await sync(db,admin,user.uid,{kind:'bsp',owner:data.owner,createdForBsp,
    plan:tiers[data.program],billing:data.program==='goldSharp90'?'90-day pass':'yearly',end:data.paidThrough,revision:data.revision},{},now);
  return {status:result.status,paidThrough:data.paidThrough};
}

async function revoke(db,admin,data,now=Date.now()) {
  if(data?.action!=='revoke' || !validOwner(data.owner) || !validRevision(data.revision))
    return {status:'review'};
  return sync(db,admin,null,{kind:'revoke',owner:data.owner,revision:data.revision},{},now);
}

// IAM-only sign-in. A session request must never create a user or extend a grant.
async function session(db,admin,data,now=Date.now()) {
  const denied={status:'review'};
  if (!validOrder(data,now) || !['session','verification','mobileCheck','mobileSession'].includes(data.action)) return denied;
  const binding=await db.collection('bspBindings').doc(data.owner).get();
  if(data.action.startsWith('mobile') && binding.get('revoked')) return denied;
  const uid=binding.get('uid');
  if (!uid) return denied;
  const [record,profile,user]=await Promise.all([
    db.collection('subscriptionSources').doc(uid).get(),
    db.collection('users').doc(uid).get(),
    admin.auth().getUser(uid)
  ]);
  const grant=record.get('sources')?.bsp;
  const expiry=millis(profile.get('accessUntil'));
  if (!user || user.disabled || user.multiFactor?.enrolledFactors?.length ||
      user.email?.toLowerCase()!==data.email.toLowerCase() ||
      record.get('owner')!==data.owner || !sameBspPlan(grant?.plan,tiers[data.program]) ||
      grant.end!==data.paidThrough || rank(profile.get('plan'),profile.get('planSource'))<rank(grant.plan,'bsp') ||
      (expiry==null ? ['bsp','whop'].includes(profile.get('planSource')) : !(expiry>now))) return denied;
  if (data.action==='mobileCheck' || data.action==='mobileSession') {
    // An independent account requires both verified addresses. For a BSP-created
    // identity, authenticate the bound UID only while BSP remains its sole source.
    const dedicated = binding.get('mobileOrigin')===uid && !user.emailVerified &&
      !user.providerData?.length && !user.phoneNumber && !user.passwordHash &&
      profile.get('planSource')==='bsp' && Object.keys(record.get('sources')).length===1;
    const verified = user.emailVerified===true && data.bspVerified===true;
    if(data.program!=='platinum' || user.uid!==uid || !(verified || dedicated) ||
       require('./permissions').features(profile.data(),now).length<12) return denied;
    if(data.action==='mobileCheck') return {status:'active',uid};
    if(data.destination!==uid) return denied;
    const claims=dedicated ? {bspMobileUntil:grant.end} : undefined;
    return {status:'active',uid,token:await admin.auth().createCustomToken(uid,claims)};
  }
  // Native status checks must never mint a sign-in token or verify an address.
  if (data.action==='verification') {
    return {status:'active',emailVerified:user.emailVerified===true};
  }
  return {status:'active',token:await admin.auth().createCustomToken(uid)};
}
module.exports={accept,revoke,session,sync,mergeGrants,validOrder};
