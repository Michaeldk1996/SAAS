'use strict';
// Four recurring offers for new sales. Never reuse superseded variant IDs.
const account='biz_oAThTudn9JqOVh';
const products={sharp:'prod_yREkGisM3eFbI',syndicate:'prod_51C1SrI9EKzIi'};
const old=new Set(['plan_TuzKw0sJN3RgD','plan_zWeFOulnII1j7','plan_sN5lY4KNRpMdQ','plan_DA2TwNqItEwOV','plan_FAtwE2u2oSKQW',
  'plan_vECy9dtuXhm5v','plan_8OC2YsptmozWq','plan_y6y4Wuc3wFJdE',
  'plan_pg03ztNue9ahV','plan_oVdIzWrIzRc16','plan_U9yG1w8v0mp82','plan_laYSFJdzMOYwF']);
const offers=Object.freeze({
  sharp90:{product:'sharp',days:90,amount:237},sharp365:{product:'sharp',days:365,amount:697},
  syndicate90:{product:'syndicate',days:90,amount:357},syndicate365:{product:'syndicate',days:365,amount:997}
});
function validate(variants){
  if(!Array.isArray(variants)||variants.length!==4) throw Error('Expected four Whop prices');
  const result={};
  for(const v of variants){
    const entry=Object.entries(offers).find(([,o])=>products[o.product]===v.product?.id&&o.days===v.billing_period);
    if(!entry||result[entry[0]]||!/^plan_[a-zA-Z0-9]+$/.test(v.id)||old.has(v.id)||
      (v.account_id||v.account?.id)!==account||(v.account?.id&&v.account.id!==account)||v.billing_type!=='renewal'||v.currency!=='eur'||v.trial_period_days>0||
      v.renewal_price!==entry[1].amount||v.initial_price!==0||
      Number(v.initial_price_due?.amount)!==entry[1].amount||v.initial_price_due?.currency!=='eur')
        throw Error('Unexpected Whop price or product');
    result[entry[0]]=v.id;
  }
  checkIds(result);
  return result;
}
function checkIds(ids){
  if(!ids||Object.keys(ids).length!==4||new Set(Object.values(ids)).size!==4||
    Object.keys(offers).some(k=>typeof ids[k]!=='string'||!/^plan_[a-zA-Z0-9]+$/.test(ids[k])||old.has(ids[k])))
    throw Error('Invalid Whop configuration');
}
function link(ids,key){
  checkIds(ids);
  if(!Object.hasOwn(offers,key))throw Error('Unknown Whop selection');
  const production=require('./whopProduction.json')[key];
  return production.id===ids[key]?production.url:'https://whop.com/checkout/'+ids[key];
}
const productionIds=Object.freeze(Object.fromEntries(Object.entries(require('./whopProduction.json')).map(([k,v])=>[k,v.id])));
checkIds(productionIds);
function legacy(m){
  return old.has(m.variant_id||m.plan_id||m.plan?.id) &&
    [products.sharp,'prod_qQRjZExf6kCed'].includes(m.product_id||m.product?.id) &&
    (m.account_id||m.account?.id||m.company?.id)===account;
}
function match(m,ids,scope={account,products}){
  checkIds(ids);
  const id=m.plan_id||m.plan?.id||m.variant_id||m.variant?.id;
  const key=Object.keys(offers).find(k=>ids[k]===id);
  const o=offers[key];
  if(!o)return null;
  const product=m.product_id||m.product?.id||m.access_pass_id;
  const days=m.billing_period_days??m.plan?.billing_period??m.variant?.billing_period??m.billing_period;
  const renewal=m.renewal_price;
  if([m.account_id,m.account?.id,m.company?.id].some(a=>a && a!==scope.account) ||
     [m.plan_id,m.plan?.id,m.variant_id,m.variant?.id].some(a=>a && a!==id) ||
     [m.product_id,m.product?.id].some(a=>a && a!==product) ||
     (renewal!=null && Number(renewal.amount ?? renewal)!==o.amount) ||
     [m.currency,renewal?.currency].some(c=>c && c!=='eur')) return null;
  if(product!==scope.products[o.product]||(days!=null&&Number(days)!==o.days)||
    (m.company?.id&&m.company.id!==scope.account)||(m.account_id&&m.account_id!==scope.account))return null;
  return o;
}
module.exports={productionIds,legacy,checkIds,account,products,offers,validate,match,link};
