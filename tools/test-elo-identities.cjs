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
  fs.mkdirSync(path.join(dir,'tml-cache'));
  const fixture = 'Last update: 2026-12-14<a href="player.cgi?p=AlexanderShevchenko">Changed Name</a></td>'
      + '<td>26</td><td>1662</td><td></td><td>13</td><td>1623</td><td>17</td><td>1632</td><td>19</td><td>1455</td>';
  fs.writeFileSync(path.join(dir,'tml-cache/atp_elo.html'),fixture);
  fs.writeFileSync(path.join(dir,'offline.cjs'),'global.fetch = async () => null;');
  require('node:child_process').execFileSync(process.execPath,['-r','./offline.cjs','./fetch-elo.js'],{cwd:dir});
  const feed = JSON.parse(fs.readFileSync(path.join(dir,'elo-ratings.json'),'utf8'));
  assert.equal(feed.taIds['name|c'], 'AlexanderShevchenko');
  assert.equal(playerKeys(feed,rows)['566'],'name|c');
});
