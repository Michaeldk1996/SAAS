'use strict';
const production=require('./whopProduction.json');
const catalog=require('./whopCatalog');
function settings(env){
 if(!env.WHOP_SANDBOX_CATALOG)return null;
 const loopback=x=>/^127\.0\.0\.1:\d+$/.test(x||'');
 if(!env.GCLOUD_PROJECT?.startsWith('demo-')||!loopback(env.FIRESTORE_EMULATOR_HOST)||
    !loopback(env.FIREBASE_AUTH_EMULATOR_HOST)||!env.WHOP_SANDBOX_API_KEY||
    !env.WHOP_SANDBOX_WEBHOOK_SECRET)throw Error('Whop sandbox requires isolated emulators and sandbox credentials');
 const {account,products,ids}=JSON.parse(env.WHOP_SANDBOX_CATALOG);
 const reserved=new Set([catalog.account,...Object.values(catalog.products),...Object.values(production).map(v=>v.id)]);
 const valid=(x,prefix)=>typeof x==='string'&&x.startsWith(prefix)&&/^[a-zA-Z0-9]+$/.test(x.slice(prefix.length))&&!reserved.has(x);
 const keys=Object.keys(catalog.offers).filter(k=>!['sharpFounding90','sharpFounding365'].includes(k)||Object.hasOwn(ids||{},k));
 if(!valid(account,'biz_')||!valid(products?.sharp,'prod_')||!valid(products?.syndicate,'prod_')||
 products.sharp===products.syndicate||Object.keys(ids||{}).length!==keys.length||
 new Set(Object.values(ids)).size!==keys.length||keys.some(k=>!valid(ids[k],'plan_')))
   throw Error('Invalid or mixed sandbox identifiers');
 return {account,products,ids,base:'https://sandbox-api.whop.com/api/v1'};
}
module.exports={settings};
