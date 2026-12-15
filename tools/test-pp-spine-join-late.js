#!/usr/bin/env node
// Player profile: the Database price join lands AFTER the profile's first paint (pp2DbJoinAfterPaint), and the
// profile's row spine (calSpine → Court speed, Calendar, Last 52 weeks, Career drills, Derived lines roles) prices a row
// the Market edge shard does not hold through window.pp2CareerClose, which reads that join. The spine memo must
// rebuild when the join lands: built while it was pending, it kept a dash on every such row for good (owner's
// screenshot 2026-12-15: L. Landaluce · Fast courts · Paris 2026 Q v T. Machac read "–" / "–", live data 2.81 / 1.465).
// Control: the same run with the memo blind to the join (pp2DbJoinOf absent) keeps the stale dash.
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'player-profile-v2.js'), 'utf8');
const ROW = { year: '2026', surface: 'hard', level: 'atp', date: '2026-10-31', tournament: 'Paris', round: 'Qualifying',
  opponent: 'T. Machac', oppKey: '2981', result: '0 - 2', won: false, src: 'fixtures', indoor: true };
function load(withJoinHook) {
  const join = { st: null, d: { rows: [] } };
  const cl = { rows: [], cap: [] };   // the closes shard has answered (its identity never changes below)
  const sb = { FEATURE_PP2: true, playerProfiles: { players: { 39864: { key: '39864', name: 'M. Landaluce', careerByYear: [] } } },
    careerHistory: { 39864: [ROW] },
    pp2ClosesOf: () => cl,
    // the host's bridge: priced only once the Database join is ready (sfDbPxRows returns null before)
    pp2CareerClose: (k, x) => (join.st === 'ready' && x.opponent === 'T. Machac' ? { price: 2.81, oppPrice: 1.465, book: 'pinnacle-history', src: 'hist' } : null) };
  if (withJoinHook) sb.pp2DbJoinOf = () => (join.st === 'ready' ? join.d : null);
  global.window = sb; new Function('window', SRC)(sb);
  const I = sb.PlayerProfileV2._internals;
  return { I, p: I.profileFor('39864'), join };
}
const priceOf = (I, p) => { const r = I.calSpine(p).find((x) => x.opp === 'T. Machac'); return r ? [r.price, r.oppPrice] : 'no row'; };
let pass = 0;
{
  const { I, p, join } = load(true);
  assert.deepStrictEqual(priceOf(I, p), [null, null], 'join pending: the row is a dash'); pass++;
  join.st = 'ready';
  assert.deepStrictEqual(priceOf(I, p), [2.81, 1.465], 'join landed: the spine rebuilds and prices the row'); pass++;
  assert.deepStrictEqual((function () { const r = I.calSpineAll(p).find((x) => x.opp === 'T. Machac'); return [r.price, r.oppPrice]; }()), [2.81, 1.465], 'calSpineAll (the lists) agrees'); pass++;
  assert.strictEqual(I.calSpine(p), I.calSpine(p), 'still memoised while nothing changes'); pass++;
}
{
  const { I, p, join } = load(false);   // control: the pre-fix memo (no join identity)
  assert.deepStrictEqual(priceOf(I, p), [null, null]);
  join.st = 'ready';
  assert.deepStrictEqual(priceOf(I, p), [null, null], 'control: a memo blind to the join keeps the stale dash'); pass++;
}
// Record per tournament (owner 2026-12-15): a row outside the per-event Backing model (qualifying here) shows the
// spine's join price in H / A — display only, the Backing figure unchanged; pending model → still pending (no price).
function loadT(modelReady) {
  const r = load(true);
  const sb = global.window;
  sb.trProfileBacking = () => (modelReady.v ? { units: 0, n: 0, vm: null, nb: 0, unitsTxt: null, vmTxt: null, small: false } : null);
  sb.trProfilePriceOf = () => null;   // the Machac row is qualifying: never a model row
  r.p.tournamentHistory = [{ name: 'Paris', won: 0, lost: 1, firstYear: 2026, lastYear: 2026, titles: 0, bestResult: '', bestYears: [2026],
    editions: [{ year: 2026, finish: 'Q', finishWon: false, matches: [{ res: 'L', round: 'Q', opp: 'T. Machac', oppKey: '2981', score: '0 - 2' }] }] }];
  return r;
}
{
  const ready = { v: false };
  const { I, p, join } = loadT(ready);
  join.st = 'ready';
  const row = () => I.tournViews(p).find((t) => t.name === 'Paris').editions[0].matches[0];
  assert.strictEqual(row().price, null, 'model pending: H / A stay pending (no price from another source first)'); pass++;
  ready.v = true; p.tournamentHistory = p.tournamentHistory.slice();   // a new stores identity, as a landed load gives
  assert.deepStrictEqual([row().price, row().oppPrice], [2.81, 1.465], 'qualifying row: H / A = the spine join price'); pass++;
  const t = I.tournViews(p).find((x) => x.name === 'Paris');
  assert.deepStrictEqual([t.pinN, t.pinPl], [0, null], 'display only: the Backing stays unpriced'); pass++;
}
{
  // a model row the model's own join leaves unpriced (Next Gen Finals / Davis Cup: ME_NONSTD_EVENT) takes the same price
  const ready = { v: true };
  const { I, p, join } = loadT(ready);
  global.window.trProfilePriceOf = () => ({ price: null, oppPrice: null, book: null, settle: null });
  join.st = 'ready';
  const m = I.tournViews(p).find((t) => t.name === 'Paris').editions[0].matches[0];
  assert.deepStrictEqual([m.price, m.oppPrice], [2.81, 1.465], 'unpriced model row: H / A = the spine join price'); pass++;
}
console.log('test-pp-spine-join-late: ' + pass + ' checks passed');
