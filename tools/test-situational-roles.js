#!/usr/bin/env node
'use strict';
// tools/test-situational-roles.js — founder 2026-11-29: the point-by-point situations carry a favourite / underdog split.
//   BUILDER  build-situational.js counts each priced match once more under the role the player closed in (`fav` / `dog`,
//            per player and in `w52`); the totals do not move; no closing pair or an exact tie is in neither.
//   TILE     the situation popup's "Favourite · underdog" tile reads those nodes for a point-by-point row; a role under
//            10 occasions shows its count and no rate; a file without the nodes keeps the three-tile popup.
// Fixtures: three real api-tennis rows of one player (tools/fixtures/pp6/hb-cache: 22 Oct 2024, 3 Oct 2025, 19 Oct 2026)
// and his three real closing pairs for those days (tools/fixtures/situational-roles/prices): favourite, underdog, favourite.
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const CACHE = path.join(__dirname, 'fixtures', 'pp6', 'hb-cache');
const PRICES = path.join(__dirname, 'fixtures', 'situational-roles', 'prices');
const B = require('../build-situational.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sit-roles-'));
let fails = 0;
const check = (name, fn) => { try { fn(); console.log('  PASS  ' + name); } catch (e) { fails++; console.log('  FAIL  ' + name + ' :: ' + e.message); } };
const build = (priceDir, out) => {
  execFileSync(process.execPath, [path.join(ROOT, 'build-situational.js')],
    { env: Object.assign({}, process.env, { SITUATIONAL_CACHE_DIR: CACHE, SITUATIONAL_OUT: out, SITUATIONAL_PRICE_DIR: priceDir }), stdio: 'pipe' });
  return JSON.parse(fs.readFileSync(out, 'utf8'));
};
const n = r => r.w + r.l;

console.log('\nbuilder · favourite / underdog split\n');
const empty = path.join(tmp, 'no-prices'); fs.mkdirSync(empty);
const plain = build(empty, path.join(tmp, 'plain.json'));
const split = build(PRICES, path.join(tmp, 'split.json'));

check('no prices: no fav / dog node anywhere, the file is as before', () => {
  Object.values(plain.players).forEach(p => assert(!p.fav && !p.dog && !(p.w52 && (p.w52.fav || p.w52.dog)), p.name + ' carries a split'));
  assert.deepStrictEqual(plain.meta.roles, { priced: 0, matches: 3 });
});
check('the totals do not move when prices are joined', () => {
  Object.keys(plain.players).forEach(k => {
    assert.deepStrictEqual(split.players[k].rows, plain.players[k].rows, k + ' rows');
    assert.deepStrictEqual((split.players[k].w52 || {}).rows, (plain.players[k].w52 || {}).rows, k + ' w52 rows');
  });
  assert.deepStrictEqual(split.tour, plain.tour); assert.deepStrictEqual(split.tour52, plain.tour52);
});
check('all 3 matches priced: fav + dog = total on every row, and both roles hold something', () => {
  const p = split.players['2848'];
  assert.deepStrictEqual(split.meta.roles, { priced: 3, matches: 3 });
  split.meta.rows.forEach(id => {
    assert.strictEqual(p.fav[id].w + p.dog[id].w, p.rows[id].w, id + ' w');
    assert.strictEqual(p.fav[id].l + p.dog[id].l, p.rows[id].l, id + ' l');
  });
  // per-match rows: he was the favourite in two matches and the underdog in one
  assert.strictEqual(n(p.fav.brokenFirstSvc), 2); assert.strictEqual(n(p.dog.brokenFirstSvc), 1);
});
check('the 52-week node holds the one match of that window, as favourite', () => {
  const p = split.players['2848'];
  assert.deepStrictEqual(p.w52.fav, p.w52.rows);
  split.meta.rows.forEach(id => assert.strictEqual(n(p.w52.dog[id]), 0, id));
});
check('the opponent gets the opposite role from the same closing pair (he has no price file of his own)', () => {
  const tien = split.players['10520'];           // 3 Oct 2025: closed the favourite against the subject
  assert.strictEqual(n(tien.fav.brokenFirstSvc), 1); assert.strictEqual(n(tien.dog.brokenFirstSvc), 0);
});
check('favSide: same day, one day either side, the other player\'s file, a tie and a stranger', () => {
  const dir = path.join(tmp, 'p'); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, '1.json'), JSON.stringify({ matches: [
    { date: '2026-05-10', opp: 'Auger-Aliassime F.', price: 1.5, oppPrice: 2.6 },
    { date: '2026-05-20', opp: 'Tied T.', price: 1.9, oppPrice: 1.9 },
    { date: '2026-06-01', opp: 'Noprice N.', price: 1.5, oppPrice: null }] }));
  const P = B.loadPrices(dir);
  const row = (d, a, ak, b, bk) => ({ event_date: d, event_first_player: a, first_player_key: ak, event_second_player: b, second_player_key: bk });
  assert.strictEqual(B.favSide(P, row('2026-05-10', 'A. One', 1, 'F. Auger-Aliassime', 2)), 'First Player');
  assert.strictEqual(B.favSide(P, row('2026-05-11', 'F. Auger Aliassime', 2, 'A. One', 1)), 'Second Player', 'one day on, read from the second player\'s file');
  assert.strictEqual(B.favSide(P, row('2026-05-12', 'A. One', 1, 'F. Auger-Aliassime', 2)), null, 'two days apart must not join');
  assert.strictEqual(B.favSide(P, row('2026-05-20', 'A. One', 1, 'T. Tied', 3)), null, 'an exact tie is neither');
  assert.strictEqual(B.favSide(P, row('2026-06-01', 'A. One', 1, 'N. Noprice', 4)), null, 'one price is no pair');
  assert.strictEqual(B.favSide(P, row('2026-05-10', 'A. One', 1, 'S. Stranger', 5)), null, 'another opponent that day');
});

console.log('\ntile · Favourite · underdog on a point-by-point situation\n');
const DAY = 86400000, iso = d => new Date(Date.now() - d * DAY).toISOString().slice(0, 10);
const HIST = []; for (let i = 0; i < 12; i++) HIST.push({ year: iso(10 + i * 7).slice(0, 4), date: iso(10 + i * 7), surface: 'hard', level: 'atp',
  tournament: 'Somewhere', round: 'R32', opponent: 'X. Opp', oppKey: '99', result: '2 - 0', won: true, src: 'fixtures', indoor: false, sets: [{ p: 6, o: 4 }, { p: 6, o: 3 }] });
const ROWS = { brokenFirstSvc: { w: 4, l: 36 }, firstBreak: { w: 21, l: 13 }, brokenBack: { w: 3, l: 9 }, breakBack: { w: 18, l: 26 },
  lostS1FirstBreakS2: { w: 7, l: 10 }, holdWinSet: { w: 460, l: 305 }, holdStaySet: { w: 14, l: 6 }, breakOppServing: { w: 6, l: 14 } };
const zero = () => { const o = {}; Object.keys(ROWS).forEach(k => { o[k] = { w: 0, l: 0 }; }); return o; };
const FAV = Object.assign(zero(), { holdWinSet: { w: 456, l: 163 } }), DOG = Object.assign(zero(), { holdWinSet: { w: 4, l: 3 } });
const TOUR = {}; Object.keys(ROWS).forEach(k => { TOUR[k] = { pct: 50 }; });
function load(withSplit) {
  const rec = { matches: 40, rows: ROWS };
  if (withSplit) { rec.fav = FAV; rec.dog = DOG; }
  const sandbox = { FEATURE_PP2: true, playerProfiles: { players: { 1: { key: 1, name: 'A. Subject', recentForm: { matches: [] } } } },
    careerHistory: { 1: HIST }, situational: { meta: { players: 1, windowMonths: 24 }, tour: TOUR, players: { 1: rec } } };
  global.window = sandbox;
  new Function('window', fs.readFileSync(path.join(ROOT, 'player-profile-v2.js'), 'utf8'))(sandbox);
  const X = sandbox.PlayerProfileV2._internals, p = sandbox.playerProfiles.players[1];
  X.resetState(1); X.state.ltWin = 'm24'; X.state.ltBox = 'holdWinSet';
  const M = X.ltModel(p); let r = null;
  M.groups.forEach(g => g.rows.forEach(x => { if (x.id === 'holdWinSet') r = x; }));
  assert(r && r.held, 'the fixture does not hold the pbp row (vacuous)');
  return { X, p, M, r, box: X.ltSpotBoxHtml(p, M).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|') };
}
check('with the split: rate · count for the favourite, count only for an underdog under 10 occasions', () => {
  const L = load(true), fd = L.X.ltSpotRoles(L.M, L.r);
  assert.strictEqual(fd.value, '74% · —'); assert.strictEqual(fd.sub, '456 of 619 · 4 of 7'); assert(!fd.none);
  // founder 2026-12-10: two tiles, As favourite and As underdog (a point-by-point row keeps no match list, so they are not clickable)
  assert(/\|As favourite\|74%\|456 of 619\|/.test(L.box) && /\|As underdog\|—\|4 of 7\|/.test(L.box), 'the popup does not show the role tiles: ' + L.box.slice(0, 400));
  assert(!/no match list for this row/.test(L.box));
});
check('CONTROL · a file without the split keeps the three-tile popup', () => {
  const L = load(false), fd = L.X.ltSpotRoles(L.M, L.r);
  assert.strictEqual(fd.none, true); assert.strictEqual(fd.value, '— · —');
  assert(!/As favourite|As underdog/.test(L.box), 'a role tile rendered with nothing to show');
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log('\n' + (fails ? fails + ' FAILED' : 'all passed'));
process.exit(fails ? 1 : 0);
