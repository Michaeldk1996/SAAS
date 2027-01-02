'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {price}=require('../upgrades');
const {offers}=require('../whopCatalog');
const cases=[
 ['sharpFounding90','syndicate90',18000,22425,26850,31275,35700],
 ['sharpFounding90','sharpFounding365',32000,36425,40850,45275,49700],
 ['sharpFounding90','syndicate365',82000,86425,90850,95275,99700],
 ['sharp90','syndicate90',12000,17925,23850,29775,35700],
 ['sharpFounding365','syndicate365',50000,62425,74850,87275,99700],
 ['sharp365','syndicate365',30000,47425,64850,82275,99700],
 ['sharp90','sharpFounding365',26000,31925,37850,43775,49700],
 ['sharp90','syndicate365',76000,81925,87850,93775,99700],
 ['syndicate90','syndicate365',64000,72925,81850,90775,99700]
];
const day=86400000,start=Date.UTC(2026,11,29);
for(const [from,to,first,early,half,late,renewal] of cases){
 test(from+' -> '+to+' at 0%, 25%, 50%, 75%, near renewal and expiry',()=>{
   const term=offers[from].days*day,end=start+term;
   for(const [i,due] of [first,early,half,late].entries()){
     const now=start+i*term/4,change=price(from,to,start,end,now);
     assert.equal(change.due,due);assert.equal(change.renewal,renewal);
     assert.equal(change.renewAt,now+offers[to].days*day);
     assert.equal(change.renewal-change.credit,due);
   }
   for(const now of [start-1,end-299000,end,end+day])assert.throws(()=>price(from,to,start,end,now),{status:409});
   const shortened=price(from,to,start,start+term/2,start);
   assert.equal(shortened.due,half);
 });
}
test('invalid or lower destinations never become an upgrade',()=>{
 let blocked=0;
 for(const a of Object.keys(offers))for(const b of Object.keys(offers)){
  if(cases.some(([from,to])=>a===from&&b===to))continue;
  assert.throws(()=>price(a,b,start,start+offers[a].days*day,start),{status:409});blocked++;
 }
 assert.equal(blocked,27);
});
