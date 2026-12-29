'use strict';

// Keep independent paid terms in a server-only collection. The website and app
// both consume the same materialized users/{uid}.plan and accessUntil.
const {planRank: rank} = require('./permissions');
const tiers = {platinum:'platinum', goldSharp:'sharp', goldSharp90:'sharp'};
const sameBspPlan = (a,b) => rank(a,'bsp') > 0 && rank(a,'bsp') === rank(b,'bsp');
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
  return {source, ...best, revisit:fallback ? best.end : null};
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
  // Import any pre-existing Whop, manual or higher-tier access once.
  if (!existing && profile.planSource!=='bsp' && rank(profile.plan,profile.planSource)) {
    const key=profile.planSource==='whop' ? 'whop' : 'direct';
    sources[key]={plan:profile.plan,end:millis(profile.accessUntil)??null,billing:profile.billing||null};
  }
  if (event.kind==='bsp') {
    const old=sources.bsp;
    // Ordered changes can shorten a term or move from Sharp+ to Sharp.
    // Older, unversioned payments can only increase access.
    if (event.revision || !old || old.end<event.end || (old.end===event.end && rank(event.plan,'bsp')>rank(old.plan,'bsp'))) {
      sources.bsp={plan:event.plan,end:event.end,billing:event.billing||'yearly'};
    }
  }
  if (event.kind==='revoke') delete sources.bsp;
  if (event.kind==='whop') {
    if(event.active) sources.whop={plan:event.plan,end:event.end,billing:event.billing||null};
    else delete sources.whop;
  }
  const effective=choose(sources,now);
  return {sources,effective};
}
async function sync(db, admin, uid, event, other={}, now=Date.now()) {
  const revoking=event.kind==='revoke';
  const owner=event.kind==='bsp' || revoking ? db.collection('bspBindings').doc(event.owner) : null;
  return db.runTransaction(async tx=>{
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
    if(owner) tx.set(owner,{uid:target,...(event.revision ? {revision:event.revision,revoked:revoking} : {})});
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
  let user;
  try { user=await auth.getUserByEmail(email); }
  catch(e) {
    if(e.code!=='auth/user-not-found') throw e;
    if(binding.get('uid')) return {status:'review'};
    try { user=await auth.createUser({email}); }
    catch(error) {
      if(error.code!=='auth/email-already-exists') throw error;
      user=await auth.getUserByEmail(email);
    }
  }
  if(user.disabled || user.email?.toLowerCase()!==email) return {status:'review'};
  const result=await sync(db,admin,user.uid,{kind:'bsp',owner:data.owner,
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
  if (!validOrder(data,now) || !['session','verification'].includes(data.action)) return denied;
  const uid=(await db.collection('bspBindings').doc(data.owner).get()).get('uid');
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
  // Native status checks must never mint a sign-in token or verify an address.
  if (data.action==='verification') {
    return {status:'active',emailVerified:user.emailVerified===true};
  }
  return {status:'active',token:await admin.auth().createCustomToken(uid)};
}
module.exports={accept,revoke,session,sync,mergeGrants,validOrder};
