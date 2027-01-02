const {test}=require('node:test');
const assert=require('node:assert/strict');
const {products,account,validate,link,match}=require('../whopCatalog');
const rows=[['sharp',90,237],['sharp',90,177],['sharp',365,697],['sharp',365,497],['syndicate',90,357],['syndicate',365,997]]
 .map(([p,d,a])=>({id:'plan_fixture'+p+d+a,account_id:account,product:{id:products[p]},currency:'eur',billing_type:'renewal',
 billing_period:d,renewal_price:a,initial_price:0,initial_price_due:{amount:a.toFixed(2),currency:'eur'}}));
for(const v of rows)test(v.id+' verifies price, link and membership',()=>{
 const ids=validate(rows);
 const key=Object.keys(ids).find(k=>ids[k]===v.id);
 assert.equal(link(ids,key),'https://whop.com/checkout/'+v.id);
 const m={plan_id:v.id,product:v.product,billing_period_days:v.billing_period};
 assert.equal(match(m,ids).amount,v.renewal_price);
 assert.equal(match({...m,billing_period_days:30},ids),null);
 assert.equal(match({...m,product_id:'wrong'},ids),null);
 assert.equal(match({...m,plan_id:'plan_old'},ids),null);
});
test('incorrect intervals, prices, old IDs and missing or conflicting plans fail closed',()=>{
 for(const bad of [{currency:'usd'},{initial_price:177},{renewal_price:147},{billing_period:30},{id:'plan_y6y4Wuc3wFJdE'},
  {id:rows[1].id},{account_id:'other'},{initial_price_due:{amount:'0.00',currency:'eur'}}])assert.throws(()=>validate([{...rows[0],...bad},...rows.slice(1)]));
 assert.throws(()=>link({},'sharp90'));
});
test('all staged Whop checkout configurations match the six recurring offers',()=>{
 const production=require('../whopProduction.json');
 const ids=Object.fromEntries(Object.entries(production).map(([k,v])=>[k,v.id]));
 const urls=new Set();
 for(const [key,o] of Object.entries(require('../whopCatalog').offers)){
  const p=production[key];
  assert.equal(p.days,o.days);assert.equal(p.amount,o.amount);
  assert.equal(link(ids,key),p.url);
  assert.match(p.url,/^https:\/\/whop\.com\/checkout\/ch_[A-Za-z0-9]+\/$/);
  assert.equal(match({plan_id:p.id,product_id:products[o.product],billing_period_days:o.days},ids),o);
  assert.equal(p.redirect,'https://stennisfy.com/thanks?plan='+o.product+'&bill='+(o.days===90?'q':'y')+'&value='+o.amount);
  urls.add(p.url);
 }
 assert.equal(urls.size,6);
});
test('founding and standard Sharp preserve distinct membership grants',()=>{
 const {productionIds:ids,offerKey}=require('../whopCatalog');
 for(const [key,amount,other,days] of [['sharp90',237,177,90],['sharpFounding90',177,237,90],['sharp365',697,497,365],['sharpFounding365',497,697,365]]){
  const m={variant_id:ids[key],account_id:account,product_id:products.sharp,billing_period_days:days,renewal_price:{amount,currency:'eur'}};
  assert.equal(offerKey(match(m,ids)),key);
  assert.equal(match({...m,renewal_price:other},ids),null);
  assert.equal(match({...m,variant_id:days===90?'plan_TuzKw0sJN3RgD':'plan_zWeFOulnII1j7'},ids),null);
 }
});
