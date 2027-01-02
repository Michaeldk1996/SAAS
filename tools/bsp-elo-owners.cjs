'use strict';
// Keep shared ambiguous keys blocked. A separate V3 record can be attached to a
// numeric ID only if both profile sources and the original provider ID agree.
const {eloKey,eloNorm}=require('../fetch-elo.js');
function resolve(base,profiles,entries,pool,buildEloMix){
  const out={}, selected={};
  for(const k of base.ambiguous||[]){
    const group=base.collisions?.[k];
    if(!group || group.length<2)continue;
    const owners=profiles.filter(x=>group.some(r=>r.taId===x.taId && eloNorm(x.fullName)===eloNorm(r.name)));
    const candidates=Object.keys(entries).filter(i=>eloKey(entries[i]?.profile?.name)===k);
    if(owners.length!==1 || candidates.length!==1 || owners[0].key!==candidates[0])continue;
    const {key:id,taId}=owners[0], row=group.find(r=>r.taId===taId);
    // No ambiguous abbreviated result may be assigned to either namesake.
    if(pool.some(m=>m.date>=base.taLastUpdate && [m.w,m.l].some(n=>eloKey(n)===k && eloNorm(n)!==eloNorm(row.name)))) continue;
    selected[k]=row.ratings;
    out[id]={key:k,taId,name:row.name};
  }
  if(Object.keys(selected).length){
    const daily=buildEloMix(pool,{...base,elo:{...base.elo,...selected}});
    for(const entry of Object.values(out))entry.daily=daily.elo[entry.key];
  }
  return out;
}
module.exports={resolve};
