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
{
  // owner 2026-12-15 · an undated row he met that opponent twice that year (Zverev 2022: ATP Cup + Madrid v Auger-Aliassime):
  // year + opponent is ambiguous, year + EVENT + opponent is not, so H / A still take the join price
  const { I, p, join } = load(true);
  const sb = global.window;
  sb.careerHistory['39864'] = [Object.assign({}, ROW, { year: '2022', date: '2022-01-06', tournament: 'ATP ATP Cup', round: 'RR', opponent: 'F. Auger-Aliassime', oppKey: '1' }),
    Object.assign({}, ROW, { year: '2022', date: '2022-05-06', tournament: 'Madrid', round: 'QF', opponent: 'F. Auger-Aliassime', oppKey: '1' })];
  sb.pp2CareerClose = (k, x) => (join.st === 'ready' ? (x.tournament === 'ATP ATP Cup' ? { price: 1.23, oppPrice: 4.1, book: 'pinnacle', src: 'td' } : { price: 1.49, oppPrice: 2.7, book: 'pinnacle', src: 'td' }) : null);
  sb.trProfileBacking = () => ({ units: 0, n: 0, vm: null, nb: 0, unitsTxt: null, vmTxt: null, small: false });
  sb.trProfilePriceOf = () => null;
  p.tournamentHistory = [{ name: 'Cup', won: 0, lost: 1, firstYear: 2022, lastYear: 2022, titles: 0, bestResult: '', bestYears: [],
    editions: [{ year: 2022, finish: 'RR', matches: [{ res: 'L', round: 'RR', opp: 'F. Auger-Aliassime', oppKey: '1', score: '0 - 2' }] }] }];
  join.st = 'ready';
  const t = I.tournViews(p).find((x) => /Cup$/.test(x.name));
  assert.deepStrictEqual([t.editions[0].matches[0].price, t.editions[0].matches[0].oppPrice], [1.23, 4.1], 'the ATP Cup match, not the Madrid one'); pass++;
}
{
  // owner 2026-12-15 · Bublik 2024: one Davis Cup loss filed under two tie names, "E. Moeller" and "E. Moller" — counted once
  const { I, p } = load(true);
  const tie = (name, opp, score, extra) => ({ name, won: 0, lost: 1, firstYear: 2024, lastYear: 2024, titles: 0, bestResult: '', bestYears: [],
    editions: [{ year: 2024, finish: null, matches: [Object.assign({ res: 'L', round: 'RR', opp, oppKey: '9', score }, extra || {})] }] });
  p.tournamentHistory = [tie('Davis Cup - World Group I', 'E. Moeller', '1 - 2'), tie('Davis Cup WG1 R1: KAZ vs DEN', 'E. Moller', '1 - 2'),
    tie('Davis Cup WG1 PO: KAZ vs DEN', 'H. Rune', '0 - 2')];
  const dc = I.tournViews(p).find((x) => x.name === 'Davis Cup');
  assert.deepStrictEqual([dc.won, dc.lost, dc.editions[0].matches.length], [0, 2, 2], 'one loss to Moeller, one to Rune'); pass++;
}
{
  // owner 2026-12-16 · a dated row the career history does not hold (Medvedev · Brisbane 2019 R16 v A. Murray): no spine row,
  // the Database join holds it → H / A ask the join directly (pp2DbPriceOf); pending model → still nothing
  const ready = { v: false };
  const { I, p, join } = loadT(ready);
  const sb = global.window;
  let asked = null;
  sb.pp2DbPriceOf = (k, n, m) => { asked = m; return m.opp === 'A. Murray' && m.date === '2019-01-02' ? { price: 1.9, oppPrice: 1.95, book: 'pinnacle-history' } : null; };
  p.tournamentHistory = [{ name: 'Brisbane', won: 1, lost: 0, firstYear: 2019, lastYear: 2019, titles: 0, bestResult: '', bestYears: [],
    editions: [{ year: 2019, finish: 'R16', matches: [{ res: 'W', round: 'Round of 16', opp: 'A. Murray', oppKey: '5', score: '2 - 0', date: '2019-01-02' }] }] }];
  join.st = 'ready';
  const row = () => I.tournViews(p).find((t) => t.name === 'Brisbane').editions[0].matches[0];
  assert.strictEqual(row().price, null, 'model pending: nothing yet'); pass++;
  ready.v = true; p.tournamentHistory = p.tournamentHistory.slice();
  assert.deepStrictEqual([row().price, row().oppPrice], [1.9, 1.95], 'the Database price, not a dash'); pass++;
  assert.deepStrictEqual([asked.won, asked.round], [true, 'R16'], 'asked with the row\'s own result and round'); pass++;
}
{
  // owner 2026-12-16 · an UNDATED row whose one spine row is unpriced: the Database is asked on the spine row's date
  const { I, p, join } = loadT({ v: true });
  const sb = global.window;
  sb.pp2CareerClose = () => null;
  let asked = null;
  sb.pp2DbPriceOf = (k, n, m) => { asked = m; return m.date === '2026-10-31' ? { price: 2.81, oppPrice: 1.465, book: 'pinnacle-history' } : null; };
  join.st = 'ready';
  const m = I.tournViews(p).find((t) => t.name === 'Paris').editions[0].matches[0];
  assert.deepStrictEqual([m.price, m.oppPrice, asked && asked.date], [2.81, 1.465, '2026-10-31'], 'asked on the spine row date'); pass++;
}
{
  // owner 2026-12-16 · a row with NO date at all asks by its season, with the dates the profile already holds for that opponent
  const { I, p, join } = loadT({ v: true });
  const sb = global.window;
  let asked = null;
  sb.pp2DbPriceOf = (k, n, m) => { asked = m; return m.date == null && String(m.year) === '2022' ? { price: 2.16, oppPrice: 1.72, book: 'pinnacle-history' } : null; };
  p.tournamentHistory = [{ name: 'US Open', won: 0, lost: 1, firstYear: 2022, lastYear: 2022, titles: 0, bestResult: '', bestYears: [],
    editions: [{ year: 2022, finish: 'Q', matches: [{ res: 'L', round: 'Qualifying', opp: 'Z. Zhang', oppKey: '9', score: '0 - 2' }] }] }];
  join.st = 'ready';
  const m = I.tournViews(p).find((t) => t.name === 'US Open').editions[0].matches[0];
  assert.deepStrictEqual([m.price, m.oppPrice, asked.round, asked.won, Array.isArray(asked.taken)], [2.16, 1.72, 'Q', false, true], 'season search'); pass++;
}
console.log('test-pp-spine-join-late: ' + pass + ' checks passed');
