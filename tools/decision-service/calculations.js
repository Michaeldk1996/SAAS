'use strict';
// Only the numeric fields already visible to the signed-in client cross this
// boundary. Do not query the ledger, save requests, or expose account data.
const picks = require('./picks-core');
const permissions = require('./permissions');
function decisions(profile, request, now, verdict) {
  const rank = permissions.activeRank(profile, now);
  const raw=profile.accessUntil;
  const until=raw==null?null:typeof raw.toMillis==='function'?raw.toMillis():+new Date(raw);
  const membership = {rank, until:Number.isFinite(until)?until:null, features:permissions.features(profile,now)};
  if (request?.action === 'membership') return {v:1, membership};
  if (!rank) return null;
  if (request?.action === 'model') {
    if(!membership.features.includes('model'))return null;
    // No player names, match IDs, notes, user IDs or stored model files.
    const r=request.row;
    if (!Array.isArray(r) || r.length!==13 ||
        r.some(v=>v!==null && !Number.isFinite(v)) ||
        [r[0],r[1]].some(p=>p!==null && (p<0 || p>1)) ||
        r.slice(6,10).some(b=>b!==0 && b!==1) ||
        ![0,1,2].includes(r[10])) throw Error('bad verdict inputs');
    const flags=[];
    for(let i=0;i<4;i++) if(r[i+6]) flags.push({type:i<2?'sharp':'soft',side:i%2?'p2':'p1'});
    const e={stage1:{baseState:{state:r[10]}},
      stage2:{rankCeil:{clamped:r[11]!==null},adjustedP1:r[11]},
      stage3:{fair:{p1:{prob:r[0]},p2:{prob:r[1]}},flags,sharp:{edge:{p1:r[2],p2:r[3]}},soft:{edge:{p1:r[4],p2:r[5]}}}};
    const p=r[12];
    const pred=p>0 && p<1?{now:{p1:1/p,p2:1/(1-p)}}:null;
    const labels=verdict(e,pred);
    // For provenance use the same verdict with only the prediction market selected.
    const prediction=pred && verdict({...e,stage3:{...e.stage3,flags:[]}},pred);
    for(const [i,k] of ['p1','p2'].entries()){
      labels[k].source=!labels[k].c.startsWith('pos')?null:r[i+6]?'sharp':
        prediction?.[k].c.startsWith('pos')?'prediction':'soft';
    }
    return {v:1,labels};
  }
  if (request?.action !== 'picks' || !Array.isArray(request.rows) ||
      request.rows.length > 5000 || !/^\d{4}-\d{2}-\d{2}$/.test(request.day)) throw Error('bad request');
  const rows = request.rows.map(r => {
    if (!Array.isArray(r) || r.length !== 7 || !['won','lost','void'].includes(r[0]) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(r[1]) || r.slice(2,6).some(n => n!=null && !Number.isFinite(n))) throw Error('bad row');
    const [status,date,stake,posted_price,close_price,opp_close_price,outright] = r;
    return {status,date,stake,posted_price,close_price,opp_close_price,kind:outright===true?'outright':'match'};
  });
  const periods = {};
  for (const key of Object.keys(picks.PERIODS)) {
    const {n,thin,w,l,profit,roi,avgClv} = picks.record(rows,key,request.day);
    periods[key]={n,thin,w,l,profit,roi,avgClv};
  }
  return {v:1,day:request.day,periods,rows:rows.map(p=>[picks.plOf(p),picks.clvOf(p)])};
}
module.exports={decisions};
