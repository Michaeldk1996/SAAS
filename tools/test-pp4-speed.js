#!/usr/bin/env node
// tools/test-pp4-speed.js — Player Profile v5 · Court speed record (handoff 2026-11-19, CHANGES §3, `modal.isSpeed`;
// founder 2026-11-19: Vs tour replaced by As favourite + As underdog, a Level filter, bands against the surface's average).
// The v4 header below describes the checks this file grew from; the v5 checks are listed above each one.
//
// Runs the shipped renderer on the pinned fixture (tools/fixtures/ten384-figures/player-2840.json, S. Korda, the module
// clock pinned to its asOf) plus one walkover row and a synthetic playing-styles store, and asserts the v4 rules:
//   1 · the shared filter bar: Window pills (Last 52 weeks | Career, Career by default) · divider · surface pills ·
//       Filters at the right; no Applied row while no hidden filter is on
//   2 · the Filters popover: 620px, Price role · Altitude (hint at PP4.ALT_CUT_M) · Opponent archetype as a drop-down of the
//       eight archetype names; every option's count = the rows the filter would keep
//   3 · a hidden filter on: "Filters · 1" in blue, an Applied chip + Clear all, "n of m matches" beside the title, and the
//       band gap reads "vs unfiltered"
//   4 · Vs tour = band win rate − 50% (founder 2026-11-14 follow design), a dash under Price role / archetype; money in units
//   5 · the detail card: five tiles in the export's order, the match grid with no column gap, the group line's speed and
//       altitude, a result bullet on the walkover row
//   6 · a band under PP4.SPEED_FLOOR: a dash + "n matches · min 5", no rate, no click; all bands empty: "No matches for
//       these filters" + Clear all, no detail card
//   CONTROL · each check is re-run against the v3 output it replaces (surfaces-only band, units, four tiles, the 10px-gap
//       grid, the export's 50% placeholder) and MUST fail, so none is vacuous.
'use strict';
const fs = require('fs'), path = require('path');
const assert = require('assert');
const L = require('./ten384-figures-lib.js');
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ten384-figures', 'player-2840.json'), 'utf8'));
const H = L.harness();
const KEY = FX.key;
const WO = { year: '2025', surface: 'hard', level: 'atp', date: '2025-08-22', tournament: 'Winston-Salem', round: 'Semi-finals',
  opponent: 'M. Fucsovics', result: '-', won: false, eventKey: 12064273, src: 'fixtures', indoor: false, walkover: true, incomplete: true };
const ch = FX.careerHistory.concat([WO]).sort((a, b) => String(b.date).localeCompare(String(a.date)));
// a synthetic styles store: two real opponents of the fixture carry an archetype (test-only), the rest stay unlabelled
const opps = [...new Set(FX.careerHistory.filter(r => r.level === 'atp').map(r => r.opponent))].slice(0, 6);
const styles = { players: opps.map((n, i) => ({ name: n, archetype_label: i % 2 ? 'Big Server' : 'Counterpuncher' })) };
const { I } = L.loadPp2({ src: process.env.PP4_SRC || undefined, now: FX.asOf, players: { [KEY]: FX.profile }, careerHistory: { [KEY]: ch }, marketEdge: { [KEY]: FX.marketEdge },
  bet365History: FX.bet365History || {}, extra: { playingStyles: styles } });
const p = FX.profile;
const T = L.text;
const render = (patch) => { I.resetState(KEY); Object.assign(I.state, { modal: 'speed' }, patch || {}); return I.renderSpeedModal(p); };
const PP4 = I.PP4 || { SPEED_FLOOR: 5, ALT_CUT_M: 500 };   // the pre-v4 module (control run) has no PP4 export
const FLOOR = PP4.SPEED_FLOOR;

const checks = {
  // v5 §0.3 · the filter card: Window and Surface as two well switches, Filters right; no Applied row while nothing hidden is on
  bar(html) {
    const band = html.slice(html.indexOf('data-pp2-band="v5"'), html.indexOf('data-pp2-spd="summary"'));
    assert(band.length > 0, 'no v5 filter card');
    const wins = (band.match(/data-pp2="spd-win" data-v="(\w+)"/g) || []).map(x => x.replace(/.*data-v="(\w+)"/, '$1'));
    assert.deepStrictEqual(wins, ['l52', 'career'], 'the Window switch is not Last 52 weeks | Career');
    assert(/data-pp2="spd-win" data-v="career"[^>]*aria-pressed="true"/.test(band), 'Career is not the default window');
    const surfs = (band.match(/data-pp2="spd-surf" data-v="(\w+)"/g) || []).map(x => x.replace(/.*data-v="(\w+)"/, '$1'));
    assert.deepStrictEqual(surfs, ['all', 'Hard', 'Clay', 'Grass', 'Indoors'], 'the surface switch');
    assert((band.match(/border-radius:10px;padding:3px;flex:none;/g) || []).length === 2, 'the two switches are not well tracks');
    assert(/data-pp2="fm-toggle" data-v="spd" class="pp2-v5fm"[^>]*height:34px/.test(band) && /margin-left:auto/.test(band), 'no v5 Filters button at the right');
  },
  // the popover: Level · Price role · Altitude · Opponent archetype; every count = the banded rows the filter keeps
  popover(html) {
    const t = T(html);
    assert(/Price role/.test(t) && /Altitude/.test(t), 'a group is missing');
    // founder 2026-11-20: Court speed is ATP only, so there is no Level filter
    assert(!/data-g="spdLvl"/.test(html) && !/>Level</.test(html), 'a Level filter is back');
    assert(t.includes('Altitude = venues at ' + PP4.ALT_CUT_M + ' m or higher.'), 'the altitude hint does not name PP4.ALT_CUT_M');
    const pool = I.spdPool(p), f = I.spdFilter(), cut = I.last52Cutoff();
    [['spdRole', 'role', ['all', 'fav', 'dog']], ['spdAlt', 'alt', ['all', 'sea', 'alt']]].forEach(([g, k, vs]) => vs.forEach(v => {
      const n = pool.filter(r => I.spdRowOk(r, Object.assign({}, f, { [k]: v }), cut)).length;
      const re = new RegExp('data-pp2="fm-set" data-g="' + g + '" data-v="' + v + '"[\\s\\S]*?font-weight:400;">(\\d+)<');
      const m = re.exec(html); assert(m, g + '=' + v + ' has no count');
      assert.strictEqual(+m[1], n, g + '=' + v + ': count ' + m[1] + ' is not the ' + n + ' rows it keeps');
    }));
  },
  // founder 2026-11-26: the Opponent archetype filter is gone from Court speed
  archGone(html) {
    assert(!/data-g="spdArch"|Opponent archetype/.test(html), 'the Opponent archetype filter is back on Court speed');
  },
  // a hidden filter on: "Filters · 1" lifted (never blue), a lifted Applied chip + Clear all, the gap vs unfiltered
  filterOn(html, title) {
    assert(/Filters<span[^>]*>· 1</.test(html), 'the trigger does not read "Filters · 1"');
    assert(/data-pp2="fm-toggle" data-v="spd"[^>]*background:var\(--pp-x-lifted\)/.test(html), 'the trigger is not lifted with a hidden filter on');
    assert(/data-pp2-applied="spd"[\s\S]*background:var\(--pp-x-lifted\)[\s\S]*As favourite[\s\S]*Clear all/.test(html), 'no lifted Applied chip + Clear all');
    assert(/^\d+ of \d+ matches$/.test(title), 'the title sample is not "n of m matches": ' + title);
    assert(/vs unfiltered/.test(html), 'the gap does not compare with the unfiltered band');
  },
  // founder 2026-11-19: the open row's four tiles are Backing him (founder 2026-11-29; was "On the price") · As favourite · As underdog · Deciding sets; no Vs tour
  detail(html) {
    const det = (html.match(/data-pp2-spd="detail"[\s\S]*?(?=<div class="pp2-tscroll")/) || [''])[0];   // founder 2026-12-10: the band opens in a box; the list is its scroller
    const got = (T(det).match(/Vs tour|Backing him|As favourite|As underdog|Deciding sets/g) || []);
    assert.deepStrictEqual(got, ['Backing him', 'As favourite', 'As underdog', 'Deciding sets'], 'the four tiles');
    assert(/% won/.test(T(det)), 'As favourite / underdog carry no win rate');
    assert(/grid-template-columns:58px 22px minmax\(0,1\.1fr\) 46px 50px minmax\(0,1\.3fr\) 52px 52px;gap:0;/.test(html), 'the match grid');
    assert(/data-pp2-spdgroup="1"[\s\S]*?data-evsp="1"[\s\S]*?>Speed<\/span>/.test(html), 'the group line has no speed chip');   // final 2026-11-26: the lifted Speed chip
    assert(/[+−]\d+\.\d%/.test(T(html)) && /backing him/.test(T(html)) && !/[+−]\d+\.\du\b/.test(T(html)), 'no yield backing him, or units are back');   // founder 2026-12-10: %, never units
  },
};
// ── the checks on the shipped renderer
H.check('1 · the v5 filter card (Window · Surface · Filters), no Applied row when no hidden filter is on', () => {
  const html = render();
  checks.bar(html);
  assert(!/data-pp2-applied=/.test(html), 'an Applied row with no hidden filter on');
  assert.strictEqual((I.MODAL_TITLE_COUNT || {}).speed(p), '', 'the unfiltered title repeats the count the Career line already shows (founder 2026-11-29)');
});
H.check('2 · the Filters popover: Price role, Altitude (no archetype, no Level, ATP only); every count = the rows it keeps', () => {
  checks.popover(render({ fmOpen: 'spd' }));
  checks.archGone(render({ fmOpen: 'spd' }));
});
H.check('3 · a hidden filter on: "Filters · 1" lifted, Applied chip, "n of m" title, gap vs unfiltered', () => {
  checks.filterOn(render({ spdRole: 'fav' }), (I.MODAL_TITLE_COUNT || {}).speed(p));
});
H.check('4 · Level: Challenger and ITF rows carry no band; ATP = All; the "?" names why', () => {
  I.resetState(KEY);
  const rows = I.speedRows(p), off = rows.filter(r => I.spdLvlOf(r) === 'ch' || I.spdLvlOf(r) === 'itf');
  assert(off.length > 0, 'vacuous: the fixture has no Challenger / ITF row');
  const all = I.spdData(p, Object.assign(I.spdFilter(), { lvl: 'all' })), atp = I.spdData(p, Object.assign(I.spdFilter(), { lvl: 'atp' }));
  const ch = I.spdData(p, Object.assign(I.spdFilter(), { lvl: 'ch' }));
  assert.strictEqual(all.tn, atp.tn, 'All and ATP differ although only ATP venues are rated');
  assert.strictEqual(ch.tn, 0, 'a Challenger row was banded off an ATP venue');
  assert(ch.offTour > 0, 'the Challenger rows are not counted as left out');
});
H.check('5 · bands read against the SURFACE average: clay is not all slow, Eastbourne slower than Stuttgart', () => {
  const M = I.spdSurfMeans();
  assert(M && M.clay && M.grass && M.hard && M.indoor, 'no surface averages');
  const mean = k => M[k].cur.reduce((a, b) => a + b, 0) / M[k].cur.length;
  assert(mean('clay') < 0.85 && mean('grass') > 0.95, 'the surface averages are not clay-slow / grass-quick');
  const g = (venue, surface) => I.spdEditionGap({ venue, surface, year: 2025, date: '2025-06-20', speed: null });
  assert(g('Eastbourne', 'grass') < -0.08 && g('Stuttgart', 'grass') > 0.08, 'Eastbourne / Stuttgart are not slow / fast for grass');
  const clayRows = I.speedRows(p).filter(r => String(r.surface).toLowerCase() === 'clay' && I.spdBandOfRow(r));
  const bands = new Set(clayRows.map(I.spdBandOfRow));
  assert(clayRows.length && bands.size > 1, 'every clay row still lands in one band: ' + [...bands]);
  // CONTROL: the tour-average rule (speed − 1.00) puts the clay rows in fewer bands
  const tourBands = new Set(clayRows.map(r => { const sp = r.speed; return sp - 1 > 0.08 ? 'fast' : sp - 1 < -0.08 ? 'slow' : 'medium'; }));
  assert(tourBands.size < bands.size, 'CONTROL: the tour rule spreads clay as widely — this check measures nothing');
  console.log('        clay bands: surface rule ' + [...bands].join('/') + ' · tour rule ' + [...tourBands].join('/'));
});
H.check('6 · the open row: four tiles (no Vs tour), the grid, the group line; a walkover row carries a result bullet', () => {
  I.resetState(KEY);
  const D = I.spdData(p, I.spdFilter());
  const band = D.bands.find(b => b.listed.some(m => m.date === WO.date));
  assert(band, 'the walkover is banded');
  assert(!band.ms.some(m => m.date === WO.date), 'the walkover is counted');
  const html = render({ spdBand: band.key });
  checks.detail(html);
  const row = html.slice(html.indexOf('data-pp2-wo-row="1"'), html.indexOf('data-pp2-wo-row="1"') + 1200);
  assert(/title="Walkover against him · he withdrew"[^>]*color:var\(--neg\);">L</.test(row), 'the walkover row has no red L result letter');   // site rule 2026-12-16: a letter, not a square
});
H.check('7 · accordion: all closed by default, a click opens one, "none" shuts all three; a thin band is a dash and never opens', () => {
  I.resetState(KEY);
  const h0 = render();
  // founder 2026-11-29: all three rows start closed; a click opens exactly one
  assert.strictEqual((h0.match(/data-pp2-spd="detail"/g) || []).length, 0, 'a row is open by default');
  assert.strictEqual((render({ spdBand: 'fast' }).match(/data-pp2-spd="detail"/g) || []).length, 1, 'not exactly one open row after a click on Fast');
  assert(!/data-pp2-spd="detail"/.test(render({ spdBand: 'none' })), 'a row is open after the open row was clicked shut');
  const src = fs.readFileSync(process.env.PP4_SRC || path.join(L.ROOT, 'player-profile-v2.js'), 'utf8');
  // founder 2026-12-10: the band's matches open in a box on top (as the tournament history); its X and its scrim carry data-open="1"
  assert(/state\.spdBand = el\.getAttribute\('data-open'\) === '1' \? 'none' : v;/.test(src), 'the box X / scrim does not shut it');
  const openH = render({ spdBand: 'fast' });
  assert(/data-pp2-spdscrim="1" style="position:fixed;/.test(openH) && /data-pp2-spd="detail" data-pp2="card"/.test(openH), 'the band does not open in a box on top');
  assert(/>Fast courts<\/span>/.test(openH) && /aria-label="Close"/.test(openH.slice(openH.indexOf('data-pp2-spd="detail"'))), 'the box has no title or close button');
  assert(/if \(el\.getAttribute\('data-pp2-spdscrim'\) && e\.target !== el\) return;/.test(src), 'a click inside the box would close it');
  let thin = 0;
  for (const surf of ['all', 'Hard', 'Clay', 'Grass', 'Indoors']) for (const role of ['all', 'fav', 'dog']) {
    const st = { spdSurf: surf, spdRole: role };
    I.resetState(KEY); Object.assign(I.state, st);
    const D = I.spdData(p, I.spdFilter()), html = render(st);
    D.bands.forEach(b => {
      if (!b.n || b.n >= FLOOR) return;
      thin++;
      assert(html.includes(b.n + (b.n === 1 ? ' match' : ' matches') + ' · min ' + FLOOR), 'thin ' + b.key + ' has no "n matches · min" line');
      assert(!html.includes('data-pp2="spd-band" data-v="' + b.key + '"'), 'thin ' + b.key + ' opens');
    });
  }
  assert(thin > 0, 'no thin band was manufactured — this check never ran');
});
H.check('8 · Clear all resets Level, Window and Surface; Reset filters clears the hidden filters only', () => {
  const src = fs.readFileSync(process.env.PP4_SRC || path.join(L.ROOT, 'player-profile-v2.js'), 'utf8');
  assert(/kind === 'spd-clearall'\) \{ state\.spdLvl = 'all'; state\.spdRole = 'all'; state\.spdAlt = 'all'; state\.spdArch = 'all'; state\.spdWin = 'career'; state\.spdSurf = 'all';/.test(src), 'spd-clearall does not reset everything');
  render();
  assert.deepStrictEqual(I.SPD_FM_KEYS, ['spdRole', 'spdAlt'], 'the hidden filters are not Price role · Altitude');
});
// founder 2026-11-26: a venue at PP4.ALT_FAST_M or higher is Fast, as a rule (Kitzbühel, Munich, Madrid, Geneva …)
H.check('9 · altitude venues are Fast: every rated row at ' + PP4.ALT_FAST_M + ' m+ bands fast; Geneva 375 m included', () => {
  I.resetState(KEY);
  const high = I.speedRows(p).filter(r => r.venue && I.spdAltOf(r) != null && I.spdAltOf(r) >= PP4.ALT_FAST_M);
  assert(high.length > 0, 'no altitude row in the fixture — this check never ran');
  high.forEach(r => assert.strictEqual(I.spdBandOfRow(r), 'fast', r.venue + ' (' + I.spdAltOf(r) + ' m) is not Fast'));
  assert(PP4.ALT_FAST_M <= 375, 'the cut leaves Geneva (375 m) out');
  // the rule moved something: at least one high venue reads medium / slow on its speed reading alone
  const moved = high.filter(r => I.spdBandOf(I.spdEditionGap(r)) !== 'fast');
  assert(moved.length > 0, 'no altitude row would have been non-fast — the rule is not exercised');
});
H.mustFail('CONTROL · the reading-only band (pre-rule) fails the altitude check', () => {
  const high = I.speedRows(p).filter(r => r.venue && I.spdAltOf(r) != null && I.spdAltOf(r) >= PP4.ALT_FAST_M);
  high.forEach(r => assert.strictEqual(I.spdBandOf(I.spdEditionGap(r)), 'fast', r.venue));
});
H.mustFail('CONTROL · the archetype filter, painted, fails the gone check', () => checks.archGone('<span data-g="spdArch" data-v="all">All</span>'));
// ── CONTROL: the v4 drawer's markers, fed to the same checks, must go red (each check is not vacuous)
const V4 = '<div data-pp2-band="standalone-card" style="padding:20px 24px;"><span data-pp2="spd-win" data-v="l52">L</span><span data-pp2="spd-win" data-v="career" aria-pressed="true">C</span>' +
  '<span data-pp2="spd-surf" data-v="all">All</span><span data-pp2="fm-toggle" data-v="spd" class="pp2-fmtrig" style="margin-left:auto">Filters</span></div><div data-pp2-spd="summary"></div>';
H.mustFail('CONTROL · the v4 pill band fails the v5 bar check', () => checks.bar(V4));
H.mustFail('CONTROL · the v4 five tiles (Win rate · Vs tour · …) fail the four-tile check', () => checks.detail('<div data-pp2-spd="detail"><span>Win rate</span><span>Vs tour</span><span>On the price</span><span>As favourite</span><span>Deciding sets</span></div><div style="max-height">'));
H.mustFail('CONTROL · a blue trigger and blue chip fail the filter-on check', () => checks.filterOn('<span data-pp2="fm-toggle" data-v="spd" style="background:color-mix(in srgb, var(--bar) 12%, transparent)">Filters<span>· 1</span></span><div data-pp2-applied="spd"><span style="background:color-mix(in srgb, var(--bar) 12%)">As favourite</span>Clear all</div>vs unfiltered', '3 of 9 matches'));
H.done();
