'use strict';
// Use exactly the live daily builder, including its historical match counts and deduplication.
const fs=require('node:fs'), {execFileSync}=require('node:child_process');
const clock=new Date(), year=clock.getUTCFullYear(), day=clock.toISOString().slice(0,10);
const run=(...args)=>execFileSync(process.execPath,args,{stdio:'inherit'});
async function refresh(){
  const old=JSON.parse(fs.readFileSync('elo-mix.json'));
  fs.mkdirSync('tml-cache',{recursive:true});
  for(let season=2000;season<=year;season++){
    const r=await fetch('https://raw.githubusercontent.com/Tennismylife/TML-Database/master/'+season+'.csv',
                        {signal:AbortSignal.timeout(30000)});
    if(season===year && r.status===404) continue;
    if(!r.ok) throw Error('TML '+season+' HTTP '+r.status);
    const csv=await r.text();
    if(!csv.split('\n')[0].includes('winner_name') || (season<2026 && csv.split('\n').length<500))
      throw Error('Incomplete TML '+season);
    fs.writeFileSync('tml-cache/'+season+'.csv',csv);
  }
  for(let season=2026;season<=year;season++){
    const elapsed=Math.floor((+clock-Date.UTC(season,0,1))/86400000);
    run('tools/fetch-apitennis-fixtures.js','--season',String(season),'--min-rows',String(Math.min(500,Math.max(0,elapsed-6))),'--strict');
  }
  run('tools/build-games-elo.mjs');
  const mix=JSON.parse(fs.readFileSync('elo-mix.json')), base=JSON.parse(fs.readFileSync('elo-ratings.json'));
  const {readProfiles}=require('./elo-identities.cjs');
  const {readPool,buildEloMix}=await import('./build-games-elo.mjs');
  const {resolve}=require('./bsp-elo-owners.cjs');
  const entries=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync('player-profiles-cache.json.gz'))).players;
  mix.bspOwners=resolve(base,readProfiles('splits-matches'),entries,readPool(),buildEloMix);
  console.log('ID-backed same-initial ratings:',Object.keys(mix.bspOwners).length);
  if(mix.taLastUpdate!==base.taLastUpdate || mix.generatedAt<=old.generatedAt ||
     mix.through<old.through || mix.through<base.taLastUpdate || mix.through>day ||
     mix.count!==Object.keys(base.elo).length || Object.keys(mix.playerKeys).length < 0.9*Object.keys(old.playerKeys||{}).length ||
     (mix.taLastUpdate===old.taLastUpdate && mix.moved<old.moved)) throw Error('Incomplete daily Elo replay');
  fs.writeFileSync('elo-mix.json', JSON.stringify(mix));
}
refresh().catch(e=>{ console.error(e.message);process.exitCode=1; });
