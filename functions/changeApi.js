'use strict';
const {service}=require('./upgrades');
function client(scope,key){
  const origin=scope.base||'https://api.whop.com/api/v1';
  if(scope.base && origin!=='https://sandbox-api.whop.com/api/v1')throw Error('Invalid sandbox');
  return async function request(path,{body,key:requestId,method='GET'}={}){
    if(!key||!/^((memberships|members|payments|variants)\/[a-zA-Z0-9_]+|payments(\?[a-zA-Z0-9_=&]+)?|payment_quotes|promo_codes)$/.test(path))
      throw Error('Invalid Whop request');
    const res=await fetch(origin+'/'+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+key,'Api-Version-Date':'2026-12-23','Content-Type':'application/json',
        ...(requestId?{'Idempotency-Key':requestId}:{})},body:body?JSON.stringify(body):undefined});
    if(!res.ok){
      const detail=await res.json().catch(()=>null);
      const reason=detail?.error?.code||detail?.code;
      const unavailable=res.status===403||reason==='variant_change_disabled'||reason==='quote_location_required';
      throw Object.assign(Error('Whop returned '+res.status),
        {rejected:[400,401,403,404,422].includes(res.status),code:res.status,unavailable});
    }
    return res.json();
  };
}
function handler(admin,getService){
  return async (req,res)=>{
    res.set('Cache-Control','private, no-store');
    if(req.method!=='POST')return res.sendStatus(405);
    const token=/^Bearer (\S+)$/.exec(req.get('authorization')||'');
    if(!token)return res.sendStatus(401);
    let user;
    try{user=await admin.auth().verifyIdToken(token[1],true);}
    catch{return res.sendStatus(401);}
    if(!user.email_verified||!user.email||!user.uid)return res.status(403).json({error:'Verify your email before changing your plan.'});
    const {action,to,id}=req.body||{};
    try{
      const svc=getService();
      if(!svc)return res.status(503).json({error:'Plan changes are unavailable. Your subscription is unchanged.'});
      if(action==='quote' && typeof to==='string')return res.json(await svc.quote(user.uid,user.email,to));
      if(action==='status')return res.json(await svc.status(user.uid,id));
      if(action==='confirm' && typeof id==='string'&&req.body.accepted===true)
        return res.json(await svc.confirm(user.uid,user.email,id));
      return res.sendStatus(400);
    }catch(e){
      return res.status(e.status||503).json({error:e.publicError||'Could not verify your membership. Check your account before trying again.'});
    }
  };
}
module.exports={client,handler,service};
