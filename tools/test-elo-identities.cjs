'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {playerKeys,readProfiles} = require('./elo-identities.cjs');
const rows = [{key:'566', taId:'AlexanderShevchenko', fullName:'Alexander Shevchenko'},
  {key:'10869', taId:'DinoPrizmic', fullName:'Dino Prizmic'}];
const report = {taIds:{x:'AlexanderShevchenko',y:'DinoPrizmic'},
  names:{x:'Changed name',y:'Changed name'},
  elo:{x:{all:{rating:1662}},y:{all:{rating:1750}}}};
test('ID mapping works if source labels change, are identical or are missing', () => {
  assert.deepEqual(playerKeys(report,rows),{566:'x',10869:'y'});
  assert.deepEqual(playerKeys({...report,names:{}},rows),{566:'x',10869:'y'});
  assert.deepEqual(playerKeys({...report,taIds:{},names:{x:rows[0].fullName}},rows),{});
});
test('unresolved identities cannot borrow another rating', () => {
  assert.deepEqual(playerKeys({...report,taIds:{x:rows[0].taId,y:rows[0].taId}},rows),{});
  assert.deepEqual(playerKeys(report,[...rows,{...rows[0],key:'888'}]),{10869:'y'});
  assert.deepEqual(playerKeys(report,[...rows,{...rows[0],taId:'different'}]),{10869:'y'});
  assert.deepEqual(playerKeys({...report,ambiguous:['x']},rows),{10869:'y'});
  assert.deepEqual(playerKeys({...report,taIds:null},rows),{});
});
test('old reports require a unique complete provider name', () => {
  const {taIds,...legacy}=report;
  legacy.names = {x:rows[0].fullName,y:'Dino Prižmić'};
  assert.deepEqual(playerKeys(legacy,rows),{566:'x',10869:'y'});
  legacy.names.x = 'A. Shevchenko';
  assert.deepEqual(playerKeys(legacy,rows),{10869:'y'});
  legacy.names.x = legacy.names.y;
  assert.deepEqual(playerKeys(legacy,rows),{});
});
test('Shards tie all six affected IDs to their source identifiers', () => {
  const profiles = readProfiles(require('node:path').join(__dirname,'..','splits-matches'));
  const source = new Map(profiles.map(p=>[p.key,p.taId]));
  for (const [id,ta] of Object.entries({566:'AlexanderShevchenko',796:'BuYunchaokete',978:'DanielMeridaAguilar',
      9219:'AbedallahShelbayh',1883:'LiTu',39675:'ElmerMoller'})) assert.equal(source.get(id),ta);
});
test('weekly parser takes the provider ID from the player link even when the visible name changes', t => {
  const fs = require('node:fs'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'elo-id-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync(path.join(__dirname,'../fetch-elo.js'), path.join(dir,'fetch-elo.js'));
  fs.mkdirSync(path.join(dir,'tools'));
  fs.copyFileSync(path.join(__dirname,'ta-weekly.cjs'),path.join(dir,'tools/ta-weekly.cjs'));
  const fixture = weeklyPage(1,300);
  fs.writeFileSync(path.join(dir,'offline.cjs'),'global.fetch = async () => new Response('+JSON.stringify(fixture)+');');
  require('node:child_process').execFileSync(process.execPath,['-r','./offline.cjs','./fetch-elo.js'],{cwd:dir});
  const feed = JSON.parse(fs.readFileSync(path.join(dir,'elo-ratings.json'),'utf8'));
  assert.equal(feed.taIds['name|c'], 'AlexanderShevchenko');
  assert.equal(playerKeys(feed,rows)['566'],'name|c');
});
function weeklyPage(a,b,date='Dec 14, 2026'){
  let data='<span>Updated '+date+'. Sorted by Elo.</span><span>'+a+'&ndash;'+b+' of 300</span>'+
    '<table><tr><th>hElo Rank hElo cElo Rank cElo gElo Rank gElo Peak Elo Peak Month</th></tr>';
  for(let n=a;n<=b;n++){
    const player=n===1?'AlexanderShevchenko':'Id'+n;
    const row=[n,'<a href="player.cgi?p='+player+'">'+(n===1?'Changed Name':'Other Name'+n)+'</a>',
      26,1890-n,13,1623,17,1632,19,1455,1900,'May 2026',10,0];
    data+='<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>';
  }
  return data+'</table>'+(b<300?'<a rel="next" href="?t=atp&amp;v=elo&amp;page=2">Next</a>':'');
}
test('reports require one date, every page and every unique provider row',async()=>{
  const {report}=require('./ta-weekly.cjs');
  const get=second=>report(async url=>new Response(url.includes('page=2')?second:weeklyPage(1,150)),async()=>{});
  const result=await get(weeklyPage(151,300));
  assert.equal(result.rows.length,300);
  assert.equal(result.rows[0][12],'2026-05');
  await assert.rejects(get(weeklyPage(151,300,'Dec 21, 2026')),/Mixed/);
  await assert.rejects(get(weeklyPage(152,300)),/Mixed/);
  await assert.rejects(get(weeklyPage(151,300).replace('Id151','Id150')),/Duplicate/);
  await assert.rejects(report(async()=>new Response('Access denied',{status:403})),/403/);
});
test('same-initial evidence is separate and never assigns an ambiguous result',()=>{
  const {resolve}=require('./bsp-elo-owners.cjs'),k='smith|a';
  const base={ambiguous:[k],taLastUpdate:'2026-12-14',collisions:{[k]:[
    {name:'Ann Smith',taId:'AnnSmith',ratings:{all:{rating:1600}}},
    {name:'Amy Smith',taId:'AmySmith',ratings:{all:{rating:1400}}}]}};
  const profiles=[{key:'1',fullName:'Ann Smith',taId:'AnnSmith'}], entries={1:{profile:{name:'A. Smith'}}};
  const get=pool=>resolve(base,profiles,entries,pool,(_,b)=>b);
  assert.equal(get([])['1'].daily.all.rating,1600);
  assert.deepEqual(get([{date:'2026-12-16',w:'A. Smith',l:'B. Doe'}]),{});
  entries[2]={profile:{name:'A. Smith'}};
  assert.deepEqual(get([]),{});
  assert.deepEqual(base.ambiguous,[k]);
});
