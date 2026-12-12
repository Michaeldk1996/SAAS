#!/usr/bin/env node
// Model anchor — api-tennis Pinnacle (founder brief 2026-10-30). The model's Pinnacle line (State-2 anchor and the
// sharp reference) is api-tennis's Pinnacle quote: m.bookOpens.Pncl (first sighting) and m.bookNow.Pncl (the latest
// pipeline read). It is never oddsMovement.books.Pinnacle (Oddspapi plain pinnacle, not written since 2 Sep), never
// the bestOdds "Pinnacle best on both sides" path, never another book. Each check runs against mutated copies of
// h2h-model/price.js and must fail on every one (a check that passes on its mutant is vacuous).
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PRICE = path.join(ROOT, 'h2h-model', 'price.js');
const SRC = fs.readFileSync(PRICE, 'utf8');
const T_OPEN = '2026-10-30T03:30:43.238Z', T_NOW = '2026-10-30T12:00:39.622Z';
// 30 Oct 20:00 Berlin (CET) = 19:00Z → pre-match cut 16:00Z: both reads are pre-match.
const base = () => ({ id: 'upcoming-1', date: '2026-10-30', time: '20:00', p1: 'A. One', p2: 'B. Two' });
const withPncl = () => Object.assign(base(), {
  bookOpens: { Pncl: { p1: 2.94, p2: 1.45, seenAt: T_OPEN }, bet365: { p1: 2.75, p2: 1.44, seenAt: T_OPEN } },
  bookNow: { Pncl: { p1: 2.95, p2: 1.45, seenAt: T_NOW, since: T_NOW }, bet365: { p1: 2.8, p2: 1.44, seenAt: T_NOW } },
});

function load(src) {
  // A copy beside the original so its relative requires (./config, ../berlin-time) resolve.
  const f = path.join(ROOT, 'h2h-model', `.price-mut-${process.pid}-${Math.random().toString(36).slice(2)}.js`);
  fs.writeFileSync(f, src);
  try { delete require.cache[require.resolve(f)]; return require(f); } finally { fs.unlinkSync(f); }
}

const CHECKS = [
  ['the anchor is the api-tennis Pinnacle quote: first sighting = opening, latest read = current, each with its read time', (P) => {
    const s = P.pinnacleSeries(withPncl());
    assert.ok(s, 'a Pinnacle line');
    assert.deepStrictEqual([s.opening.p1, s.opening.p2, s.opening.ts], [2.94, 1.45, T_OPEN]);
    assert.deepStrictEqual([s.current.p1, s.current.p2, s.current.ts], [2.95, 1.45, T_NOW]);
    assert.match(s.source, /^Pinnacle \(api-tennis/);
  }],
  ['only a latest read: it is both the opening and the current line', (P) => {
    const m = withPncl(); delete m.bookOpens.Pncl;
    const s = P.pinnacleSeries(m);
    assert.deepStrictEqual([s.opening.p1, s.current.p1, s.opening.ts], [2.95, 2.95, T_NOW]);
  }],
  ['never the old field: oddsMovement.books.Pinnacle alone is no Pinnacle line', (P) => {
    const m = base();
    m.oddsMovement = { books: { Pinnacle: { p1: [[T_OPEN, 2.1]], p2: [[T_OPEN, 1.8]] } } };
    assert.strictEqual(P.pinnacleSeries(m), null);
  }],
  ['never the old field: with both, the api-tennis quote is the line', (P) => {
    const m = withPncl();
    m.oddsMovement = { books: { Pinnacle: { p1: [[T_OPEN, 2.1]], p2: [[T_OPEN, 1.8]] } } };
    assert.strictEqual(P.pinnacleSeries(m).opening.p1, 2.94);
  }],
  ['never the bestOdds path: Pinnacle best on both sides with no Pncl quote is no line', (P) => {
    const m = base();
    m.bestOdds = { p1: { price: 2.95, bookmaker: 'Pncl' }, p2: { price: 1.45, bookmaker: 'Pncl' } };
    assert.strictEqual(P.pinnacleSeries(m), null);
  }],
  ['never another book: bet365 (or any non-Pinnacle quote) alone is no Pinnacle line', (P) => {
    const m = withPncl(); delete m.bookOpens.Pncl; delete m.bookNow.Pncl;
    assert.strictEqual(P.pinnacleSeries(m), null);
    assert.strictEqual(P.pinnaclePrices ? null : null, null);
  }],
  // Founder 2026-11-01: the model never falls back to the bet105 line (the Model page's "bet105 (margin removed)",
  // display only, 5c807fd22) as its anchor — not as a bookNow / bookOpens key, not from the chart series.
  ['never the bet105 line: a bet105 quote (any spelling) with no Pncl quote is no Pinnacle line', (P) => {
    const m = base();
    const q = { p1: 2.94 * 0.9956, p2: 1.45 * 0.9956, seenAt: T_NOW };
    m.bookOpens = { Bet105: q, bet105: q, 'bet105 (margin removed)': q, Kibl: q };
    m.bookNow = { Bet105: q, bet105: q, 'bet105 (margin removed)': q, Kibl: q };
    m.oddsMovement = { chart: { books: { Bet105: { p1: [[T_OPEN, 2.92]], p2: [[T_OPEN, 1.44]] } } } };
    assert.strictEqual(P.pinnacleSeries(m), null);
    const both = withPncl(); Object.assign(both.bookNow, { Bet105: { p1: 3.5, p2: 1.3, seenAt: T_NOW } });
    assert.strictEqual(P.pinnacleSeries(both).current.p1, 2.95, 'with both, the api-tennis Pinnacle quote is the line');
  }],
  ['both legs or nothing: a one-sided Pncl quote is no line', (P) => {
    const m = withPncl(); m.bookOpens.Pncl.p2 = null; m.bookNow.Pncl.p2 = 0;
    assert.strictEqual(P.pinnacleSeries(m), null);
  }],
];

function runAll(P) { const fails = []; for (const [n, f] of CHECKS) { try { f(P); } catch (e) { fails.push(n + ' :: ' + e.message.split('\n')[0]); } } return fails; }

// 1) the shipped price.js passes every check
const real = runAll(require(PRICE));
for (const [n] of CHECKS) console.log((real.some(x => x.startsWith(n)) ? '  FAIL  ' : '  PASS  ') + n);
real.forEach(f => console.log('    ' + f));

// 2) the model picks State 2 on the api-tennis quote, State 3 without it (never another book standing in)
let modelFail = 0;
try {
  const { selectMarketAnchor } = require(path.join(ROOT, 'h2h-model', 'model.js'));
  const a = selectMarketAnchor(withPncl());
  assert.deepStrictEqual([a.state, a.anchorPrice.p1, a.anchorPrice.p2, a.anchorPrice.ts], [2, 2.94, 1.45, T_OPEN]);
  const old = base(); old.oddsMovement = { books: { Pinnacle: { p1: [[T_OPEN, 2.1]], p2: [[T_OPEN, 1.8]] } } };
  assert.notStrictEqual(selectMarketAnchor(old).state, 2, 'the old field never confirms State 2');
  const bo = base(); bo.bestOdds = { p1: { price: 2.95, bookmaker: 'Pncl' }, p2: { price: 1.45, bookmaker: 'Pncl' } };
  assert.notStrictEqual(selectMarketAnchor(bo).state, 2, 'bestOdds never confirms State 2');
  const b105 = base(); const bq = { p1: 2.93, p2: 1.44, seenAt: T_NOW };
  b105.bookOpens = { Bet105: bq, bet105: bq }; b105.bookNow = { Bet105: bq, bet105: bq };
  b105.oddsMovement = { chart: { books: { Bet105: { p1: [[T_OPEN, 2.92]], p2: [[T_OPEN, 1.44]] } } } };
  assert.notStrictEqual(selectMarketAnchor(b105).state, 2, 'a bet105 quote never confirms State 2');
  const a1 = selectMarketAnchor(b105);
  assert.deepStrictEqual([a1.state, a1.book, a1.anchorPrice.p1, a1.anchorPrice.p2], [1, 'Bet105', 2.92, 1.44], 'owner 2026-12-12: no Pinnacle quote = State 1 on Bet105\'s first chart price');
  const b365 = base(); b365.bookOpens = { bet365: { p1: 2.75, p2: 1.44, seenAt: T_OPEN } };
  const a2 = selectMarketAnchor(b365);
  assert.deepStrictEqual([a2.state, a2.book, a2.anchorPrice.p1, a2.anchorPrice.ts], [1, 'Bet365', 2.75, T_OPEN], 'no Bet105 either = State 1 on Bet365\'s first sighting');
  const late = base(); late.bookOpens = { bet365: { p1: 2.75, p2: 1.44, seenAt: '2026-10-30T18:30:00.000Z' } };
  assert.strictEqual(selectMarketAnchor(late).state, 3, 'a first sighting after the pre-match cut is not an anchor');
  assert.strictEqual(selectMarketAnchor(base()).state, 3, 'no book at all = State 3');
  console.log('  PASS  model: State 2 on the api-tennis quote (anchor = first sighting + its time), never on the old field, bestOdds or bet105');
} catch (e) { modelFail = 1; console.log('  FAIL  model: ' + e.message.split('\n')[0]); }

// 3) the pipeline freezes the opening's time from the api-tennis sighting and reads no oddsMovement.books.Pinnacle
const pipe = fs.readFileSync(path.join(ROOT, 'bsp-pipeline.js'), 'utf8');
const pipeReads = pipe.split('\n').filter(l => /oddsMovement\.books\.Pinnacle/.test(l) && !/^\s*\/\//.test(l));
const fnBody = (() => { const a = SRC.indexOf('function apiTennisPinnacle('), b = SRC.indexOf('\nfunction bookSeries(', a); return a > 0 && b > a ? SRC.slice(a, b) : null; })();
const priceReads = fnBody == null ? ['pinnacleSeries / apiTennisPinnacle not found'] : fnBody.split('\n').filter(l => /books\.Pinnacle|bestOdds|sharpBooks/.test(l) && !/^\s*(\/\/|\*)/.test(l));
// the model never reads the bet105 stream or the page's derived line (founder 2026-11-01): no h2h-model file names it
const modelDir = path.join(ROOT, 'h2h-model');
const b105Reads = fs.readdirSync(modelDir).filter(f => /\.js$/.test(f) && !/^test-|^\.price-mut-/.test(f))
  .flatMap(f => fs.readFileSync(path.join(modelDir, f), 'utf8').split('\n').filter(l => /bet105|kibl|EDGE_B105|margin removed/i.test(l) && !/^\s*(\/\/|\*)/.test(l))
    // founder 2026-11-20 ("we have bet105 so base yourself on that"): the odds movement layer's lead book is the ONE
    // allowed Bet105 read (config oddsMovement.lead → chartSeries); the anchor and every price reader stay Bet105-free.
    .filter(l => !(f === 'config.js' && /^\s*lead: 'Bet105',/.test(l)))
    // owner 2026-12-12 (replaces the 1 Nov ruling for the BASE only): with no Pinnacle quote the base may anchor on
    // Bet105's first chart price (config marketAnchorBooks.bet105Chart → model.js selectMarketAnchor). Still never State 2.
    .filter(l => !((f === 'config.js' || f === 'model.js') && /bet105Chart/.test(l))).map(l => f + ': ' + l.trim()));
priceReads.push(...b105Reads);
const staticOk = pipeReads.length === 0 && priceReads.length === 0;
console.log((staticOk ? '  PASS  ' : '  FAIL  ') + 'no code line in bsp-pipeline.js, or in price.js\'s Pinnacle reader, reads oddsMovement.books.Pinnacle / bestOdds / sharpBooks' + (staticOk ? '' : ' :: ' + pipeReads.concat(priceReads).join(' | ')));

// 4) mutants: each must turn at least one check red
const MUTANTS = [
  ['reads the old field again', "const pinTicks = apiTennisPinnacle(match);",
    "const _om = match.oddsMovement && match.oddsMovement.books && match.oddsMovement.books.Pinnacle;\n  const pinTicks = _om ? _om.p1.map((x, k) => ({ p1: x[1], p2: _om.p2[k][1], ts: x[0] })) : apiTennisPinnacle(match);"],
  ['bestOdds fallback back', "  // No api-tennis Pinnacle quote on both legs = no Pinnacle line. Never another book standing in.\n  return null;",
    "  const bo = match.bestOdds;\n  if (bo && bo.p1 && bo.p2 && bo.p1.bookmaker === 'Pncl' && bo.p2.bookmaker === 'Pncl') { const two = { p1: bo.p1.price, p2: bo.p2.price }; return { opening: two, current: two, closingUsed: true, source: 'bestOdds' }; }\n  return null;"],
  ['another book stands in', "const open = leg(match.bookOpens && match.bookOpens.Pncl);",
    "const open = leg(match.bookOpens && (match.bookOpens.Pncl || match.bookOpens.bet365));"],
  ['another book stands in (now)', "const now = leg(match.bookNow && match.bookNow.Pncl);",
    "const now = leg(match.bookNow && (match.bookNow.Pncl || match.bookNow.bet365));"],
  ['bet105 stands in for a missing Pncl quote', "const now = leg(match.bookNow && match.bookNow.Pncl);",
    "const now = leg(match.bookNow && (match.bookNow.Pncl || match.bookNow.Bet105 || match.bookNow.bet105));"],
  ['bet105 stands in (opening)', "const open = leg(match.bookOpens && match.bookOpens.Pncl);",
    "const open = leg(match.bookOpens && (match.bookOpens.Pncl || match.bookOpens.Bet105));"],
  ['the read time dropped', "{ p1: rec.p1, p2: rec.p2, ts: rec.seenAt || null }", "{ p1: rec.p1, p2: rec.p2, ts: null }"],
];
let survived = 0;
for (const [name, from, to] of MUTANTS) {
  if (SRC.split(from).length !== 2) { console.log('  FAIL  mutant anchor not found once: ' + name); survived++; continue; }
  let fails;
  try { fails = runAll(load(SRC.replace(from, to))); } catch (e) { fails = ['load: ' + e.message]; }
  if (fails.length) console.log('  caught  ' + name); else { console.log('  SURVIVED  ' + name); survived++; }
}
// control: the unmutated copy loaded the same way passes
const ctl = runAll(load(SRC));
if (ctl.length) { console.log('  FAIL  control: the unmutated copy is red — mutants are meaningless'); survived++; }

const bad = real.length + modelFail + (staticOk ? 0 : 1) + survived;
console.log(`\nRESULT: ${CHECKS.length + 2 - real.length - modelFail - (staticOk ? 0 : 1)} passed, ${real.length + modelFail + (staticOk ? 0 : 1)} failed; mutants ${MUTANTS.length - survived} caught, ${survived} survived`);
process.exit(bad ? 1 : 0);
