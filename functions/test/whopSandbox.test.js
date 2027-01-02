const test=require('node:test'),assert=require('node:assert/strict');
const {settings}=require('../whopSandbox');
const catalog=require('../whopCatalog');
const ids=Object.fromEntries(Object.keys(catalog.offers).map(k=>[k,'plan_sandbox'+k]));
const config={ids,account:'biz_demo',products:{sharp:'prod_fakeSharp',syndicate:'prod_fakeSyndicate'}};
const env={GCLOUD_PROJECT:'demo-tennis-edits',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8282',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9292',WHOP_SANDBOX_WEBHOOK_SECRET:'fixture',WHOP_SANDBOX_API_KEY:'fixture',WHOP_SANDBOX_CATALOG:JSON.stringify(config)};
test('sandbox requires isolated Auth, Firestore and a demo project',()=>{
 assert.equal(settings({}),null);
 for(const key of Object.keys(env).filter(k=>k!=='WHOP_SANDBOX_CATALOG'))assert.throws(()=>settings({...env,[key]:''}));
 assert.throws(()=>settings({...env,GCLOUD_PROJECT:'production'}));
 for(const bad of [{account:catalog.account},{products:catalog.products},{ids:{...ids,sharp90:require('../whopProduction.json').sharp90.id}}])
  assert.throws(()=>settings({...env,WHOP_SANDBOX_CATALOG:JSON.stringify({...config,...bad})}));
});
test('the sandbox accepts only matching sandbox product, account, variant and term',()=>{
 const scope=settings(env);
 assert.equal(scope.base,'https://sandbox-api.whop.com/api/v1');
 for(const [k,o] of Object.entries(catalog.offers)){
  const m={variant_id:ids[k],product_id:config.products[o.product],account_id:config.account,billing_period:o.days};
  assert.equal(catalog.match(m,ids,scope),o);
  assert.equal(catalog.match(m,ids),null);
  for(const bad of [{product_id:catalog.products[o.product]},{account_id:catalog.account},{billing_period:30}])
   assert.equal(catalog.match({...m,...bad},ids,scope),null);
 }
});
test('existing sandbox without founding pricing still recognizes standard Sharp',()=>{
 const {sharpFounding90,sharpFounding365,...standard}=ids;
 const scope=settings({...env,WHOP_SANDBOX_CATALOG:JSON.stringify({...config,ids:standard})});
 const m={variant_id:standard.sharp90,product_id:config.products.sharp,account_id:config.account,billing_period:90};
 assert.equal(catalog.match(m,standard,scope).amount,237);
 assert.equal(catalog.match({...m,variant_id:sharpFounding90},standard,scope),null);
 assert.equal(catalog.match({...m,variant_id:undefined},standard,scope),null);
 assert.throws(()=>catalog.link(standard,'sharpFounding90'));
});
