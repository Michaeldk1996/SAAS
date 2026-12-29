const {test}=require('node:test');
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const {features,planRank,activeRank}=require('../permissions');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');
test('Server and web tier logic are identical, including legacy aliases and expiry',()=>{
  const auth=read('auth.js');
  const effectivePlan=vm.runInNewContext(auth.slice(auth.indexOf('  function planRank'),auth.indexOf('  // a small picture'))+';effectivePlan');
  for(const fn of [planRank,activeRank])assert.ok(auth.split('\n').map(l=>l.slice(2)).join('\n').includes(fn.toString()));
  for(const file of ['account.html','bsp-consult-dashboard.html']){
    const html=read(file), a=html.indexOf('window.sfPlanLocks = function'), b=html.indexOf('window.sfPlanLocks(null);',a);
    assert(a>0 && b>a);
    let locks={};
    const window={sfNavLock:(name,state)=>locks[name]=state};
    vm.runInNewContext(html.slice(a,b),{window});
    for(const [plan,planSource,n] of [
      ['sharp','whop',10],['edge','whop',10],['sharp','bsp',10],[8,'direct',10],['edge','bsp',10],
      ['platinum','bsp',12],['pro','bsp',12],['syndicate','whop',14],['pro','whop',14],
      [9,'direct',14],['10','direct',14],['syndicate','bsp',0],['free','direct',0],['not-a-plan','direct',0]
    ]){
      const profile={plan,planSource,accessUntil:new Date(Date.now()+86400000)};
      const tools=features(profile), u=effectivePlan(profile);
      assert.equal(tools.length,n);assert.equal(new Set(tools).size,n);
      assert.equal(u.plan,({0:'free',10:'edge',12:'platinum',14:'pro'})[n]);
      locks={};window.sfPlanLocks({...u,planSource,uid:'member'});
      for(const [tab,tool] of Object.entries({edge:'model',picks:'valueBets',live:'momentum',trading:'tradingSheet'})){
        assert.equal(window.sfBspTab(tab),tools.includes(tool));assert.equal(locks[tab],!tools.includes(tool));
      }
      for(const tool of ['moneyBoard','players','matchups','tournaments','streaks','tracker','intel','records','moneyAlerts','medicalAlerts'])
        assert.equal(tools.includes(tool),n>0);
      for(const accessUntil of [new Date(Date.now()-1),'invalid']){
        const expired={...profile,accessUntil};
        assert.equal(features(expired).length,0);assert.equal(effectivePlan(expired).tier,'free');
      }
      if(planSource!=='direct')assert.equal(features({plan,planSource}).length,0);
    }
  }
});
