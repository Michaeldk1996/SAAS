import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { marketSignal, policy, publishSignals } from './market-signal.mjs';

const match = { id: 'past-42', tour: 'ATP United Cup', date: '2027-01-01', time: '13:00', surface: 'hard',
  p1: 'H. Hurkacz', p2: 'J. Kym', finalScore: { winner: 'p1' }, pinClose: { p1: 1.381, p2: 3.32 },
  apiTennisClose: { book: 'bet365', p1: 1.33, p2: 3.4, seenAt: '2027-01-02T01:00:00Z' } };
const report = { asOf: '2026-12-14', taLastUpdate: '2026-12-14', ratings: { 'hurkacz|h': 1893, 'kym|j': 1734 },
  surface: { hard: { 'hurkacz|h': 1842, 'kym|j': 1711 } } };
const chart = { books: { Superbet: {
  p1: [['2027-01-01T09:00:00Z', 1.4], ['2027-01-01T11:55:00Z', 1.30], ['2027-01-01T12:05:00Z', 1.02]],
  p2: [['2027-01-01T11:55:00Z', 3.45], ['2027-01-01T12:05:00Z', 21]] } } };
const data = { history: { snapshots: [report] }, conflicts: {}, chart };

test('the same policy applies through the off-season and in team competitions', () => {
  const s = marketSignal(match, data);
  assert.equal(s.book.label, 'Bet365');
  assert.equal(s.pinnacle.p1, 1.381);
  assert.equal(s.tick, s.pinnacle.pct);
  assert.equal(Math.round(s.book.pct), 72);
  assert.equal(Math.round(s.elo.overall.pct), 71);
  assert.equal(Math.round(s.elo.surface.pct), 68);
  assert.equal(s.elo.ageDays, 18);
  const changed = marketSignal(match, data, { ...policy, maxEloAgeDays: 7, bookmakerOrder: ['Superbet', 'Bet365'] });
  assert.equal(changed.elo.overall, null);
  assert.equal(changed.book.label, 'Superbet');
});

test('last available per player and surface, without lookahead or name collisions', () => {
  const snapshots = [report, { asOf: '2026-12-20', ratings: { 'kym|j': 1750 } },
    { ...report, asOf: match.date }, { ...report, asOf: '2026-12-31', taLastUpdate: match.date }];
  const read = extra => marketSignal(match, { ...data, history: { snapshots }, ...extra }).elo;
  assert.deepEqual(read().overall.dates, ['2026-12-14', '2026-12-20']);
  assert.deepEqual(read().surface.dates, ['2026-12-14', '2026-12-14']);
  assert.equal(read({ conflicts: { 'kym|j': [1, 2] } }).overall, null);
  assert.equal(read({ conflicts: null }).overall, null);
  const current = { lastKnown: { 'hurkacz|h': { report: '2026-12-24', all: { rating: 1600 } } } };
  assert.equal(read({ current }).overall.dates[0], '2026-12-24');
  current.lastKnown['hurkacz|h'].report = match.date;
  assert.equal(read({ current }).overall.dates[0], report.asOf);
  snapshots.push({ ...report, asOf: '2026-12-29', ambiguous: ['hurkacz|h'] });
  assert.equal(read().overall, null);
});

test('no suspended pair, mixed legs, unknown-time close or in-play fallback', () => {
  for (const apiTennisClose of [null, { p1: 1.1 }, { p1: 1.1, p2: 1.1 }, { p1: 1.2, p2: Infinity }]) {
    const m = { ...match, apiTennisClose };
    const q = marketSignal(m, data).book;
    assert.deepEqual([q.label, q.p1, q.p2], ['Superbet', 1.30, 3.45]);
    assert.equal(marketSignal(m, {}).book, null);
    assert.equal(marketSignal({ ...m, time: '' }, data).book, null);
  }
  const cards = { '2027-01-01|hurkacz|kym': { book: 'bet105', sides: { kym: { close: 3.12 }, hurkacz: { close: 1.41 } } } };
  const s = marketSignal({ ...match, pinClose: null }, { cards });
  assert.equal(s.pinnacle.p1, 1.41 / 0.9956);
  assert.equal(s.tick, null);
});

test('upcoming uses current ratings and opens without reading the close', () => {
  const current = { elo: { 'hurkacz|h': { all: { rating: 1800 } }, 'kym|j': { all: { rating: 1800 } } } };
  const m = { ...match, finalScore: null };
  const s = marketSignal(m, { ...data, current });
  assert.equal(s.stage, 'open');
  assert.equal(s.pinnacle, null);
  assert.equal(s.book.p1, 1.4);
  assert.equal(s.elo.overall.pct, 50);
  assert.equal(s.elo.surface, null);
  assert.equal(marketSignal({ ...m, bookOpens: { bet365: { p1: 1.5, p2: 2.55 } } }, data).book.label, 'Bet365');
});

test('republish replaces previous decisions, keeps the input fields, reads only the matching shard', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'odds'));
  const write = (name, json) => fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(json));
  const read = () => JSON.parse(fs.readFileSync(path.join(dir, 'matches.json'), 'utf8'))[0];
  write('matches', [match]);
  write('odds/42', { eventKey: '42', chart });
  publishSignals(dir);
  assert.equal(read().marketSignal.book.label, 'Bet365');
  const changed = { ...policy, bookmakerOrder: ['Superbet'] };
  publishSignals(dir, changed);
  const { marketSignal: s, matchFacts, ...unchanged } = read();
  assert.equal(matchFacts.v,1);
  assert.deepEqual(unchanged, match);
  assert.equal(s.book.label, 'Superbet');
  write('odds/42', { eventKey: '43', chart });
  publishSignals(dir, changed);
  assert.equal(read().marketSignal.book, null);
});

import {productRules,boardEngine} from './product-rules.mjs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
test('website and iOS use the published rules and a single market read even without inline charts',()=>{
  const config = productRules();
  assert.equal(config.metrics.lines.bo3.t.length,20);
  assert.ok(config.events.catalog.length>60);
  assert.equal(config.access.trading,2);
  assert.equal(config.ranks.bsp.pro,2);
  assert.equal(config.ranks.whop.pro,3);
  assert.equal(config.ranks.free.pro,0);
  const close={p1:1.5,p2:2.8,startTs:'2027-01-01T12:00:00Z',p1At:'2027-01-01T11:30:00Z',p2At:'2027-01-01T11:30:00Z'};
  const m={...match,finalScore:{winner:'p1'},pinClose:close,marketSignal:marketSignal(match,data)};
  const chart={books:{'Pinnacle +30s':{p1:[['2027-01-01T09:00:00Z',1.8]],p2:[['2027-01-01T09:00:00Z',2.1]]}}};
  const read=boardEngine([m],{},config);
  assert.equal(read(m,chart).right,true);
  assert.equal(read(m,null).right,null);
  assert.equal(read({...m,pinClose:{...close,p1At:'2026-12-30T09:00:00Z'}},chart).right,null);
  assert.equal(read({...m,time:'03:00'},chart).start,null);
  assert.equal(read({...m,time:'13:00'},chart).start,'2027-01-01T12:00:00.000Z');
  assert.equal(read({...m,finalScore:null,live:true},chart).stage,'live');
  assert.equal(read({...m,finalScore:null,walkover:true},chart).stage,'ended');
  assert.equal(m.__ocsGen,undefined);
});
test('private projection uses the same ledger and plan policy, no writes or personal fields',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rule-reader-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  execFileSync('bash',['tools/decision-service/build.sh',dir]);
  const {decisions}=createRequire(import.meta.url)(path.join(dir,'service/calculations.js'));
  const a={plan:'pro',planSource:'whop',accessUntil:1001};
  const req={action:'picks',day:'2027-01-02',rows:[['won','2027-01-01',1,2.1,2.03,1.787,false],['void','2027-01-02',1,1.2,null,null,true]]};
  assert.equal(decisions(a,req,1001),null);
  assert.equal(decisions(a,{action:'membership'},1000).membership.rank,3);
  assert.equal(decisions(a,{action:'membership'},1000).membership.until,1001);
  const verdict=createRequire(import.meta.url)(path.join(dir,'service/verdict.js'));
  const model={action:'model',row:[.7,.3,0,0,0,0,0,0,0,0,2,null,.5]};
  assert.equal(decisions({plan:'platinum'},model,1000,verdict),null);
  assert.equal(decisions(a,model,1001,verdict),null);
  assert.deepEqual(decisions(a,model,1000,verdict).labels.p1,{t:'Strong value',c:'pos strong',source:'prediction'});
  model.row[10]=1;
  assert.equal(decisions(a,model,1000,verdict).labels.p1.t,'No Pinnacle line yet');
  assert.throws(()=>decisions(a,{action:'model',row:['invalid']},1000,verdict));
  const data=productRules();
  const page = fs.readFileSync(new URL('../bsp-consult-dashboard.html',import.meta.url),'utf8');
  assert.equal(data.price.factor,Number(page.match(/\bEDGE_B105_K\s*=\s*([\d.]+)/)[1]));
  assert.equal(data.events.style.paris.tier,'Masters 1000');
  assert.equal(data.streaks.breadth.surface,2);
  const out=decisions(a,req,1000);
  assert.equal(out.periods.season.n,2);
  assert.equal(out.periods.season.roi,1.1);
  assert.ok(Math.abs(out.rows[0][1]+0.02214435534)<1e-9);
  assert.deepEqual(out.rows[1],[0,null]);
  assert.throws(()=>decisions(a,{...req,rows:[[1]]},1000));
});
