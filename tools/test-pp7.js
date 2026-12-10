#!/usr/bin/env node
// tools/test-pp7.js — Player Profile final export parity (design_handoff_player_profile_final_2026-11-26, locked by the
// founder 2026-11-26). Each check runs the shipped renderer on the pinned fixture (player-2840, clock pinned to its asOf)
// and has a CONTROL that applies the pre-ruling code and must go red, so no check passes on an empty set.
//   splits    Level & round: 1300px drawer, 1170 content, equal value columns per view, every head + value centred,
//             short heads with the full name on hover, cards paired by length
//   matchup   Match-up record: head = the title only; the site toolbar (Window then Surface, 12.5 pills, 16% edge);
//             grid minmax(340px,2.6fr); list heads not caps; the Best / Toughest badge directly after the name
//   styles    Playing styles tab: label column 176, rows 54, opened-card list head not caps, average edge mono 24
//   live      Record by situation: ONE grid 190px · situation · 4 × 88px, heads Group … vs tour, the four figure columns
//             centred; spot box third tile "Favourite · underdog" = the real split by closing price
//   results   every results list: avatar + "Opp" heads (never H / A / Price), the Speed chip after a tournament header's
//             text (no altitude), the WO chip after the opponent's name (never under the date)
//   drill     As favourite / As underdog tiles filter the list; a second click shows every match
//   calendar  no Country filter; the swing / month box = four tiles · list head · one list box per tournament · Sets pill
//   ratings   Serve · Return · Under pressure tiles = list box #0C0E16 + 6% edge, pad 14/8/13, value 21 + gap 12.5
//   toolbar   Court speed / Record per tournament: pad 12/14, 12.5 pills, 34px controls; Calendar pad 10/12 loose pills;
//             Record per tournament count "N tournaments · W–L" and the empty-state reset
'use strict';
const fs = require('fs'), path = require('path');
const assert = require('assert');
const L = require('./ten384-figures-lib.js');
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ten384-figures', 'player-2840.json'), 'utf8'));
const H = L.harness();
const KEY = FX.key, p = FX.profile, T = L.text;
const SRC = fs.readFileSync(path.join(__dirname, '..', 'player-profile-v2.js'), 'utf8');
const load = src => L.loadPp2({ src, now: FX.asOf, players: { [KEY]: p }, careerHistory: { [KEY]: FX.careerHistory }, marketEdge: { [KEY]: FX.marketEdge },
  bet365History: FX.bet365History || {} });
const { I } = load();
const tmp = path.join(require('os').tmpdir(), 'pp7-mut-' + process.pid + '.js');
function mutant(pairs) {
  let m = SRC;
  pairs.forEach(([a, b]) => { const n = m.replace(a, b); assert.notStrictEqual(n, m, 'mutation not applied: ' + String(a).slice(0, 60)); m = n; });
  fs.writeFileSync(tmp, m);
  try { return load(tmp).I; } finally { fs.unlinkSync(tmp); }
}
const reset = (X, o) => { X.resetState(KEY); Object.assign(X.state, { key: KEY }, o || {}); };

// ── splits (the draw-record fixture: Zverev's per-match splits, as tools/test-draw-record-drill.js loads it) ──────
const DFX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'draw-drill', 'zverev-1980.json'), 'utf8'));
const DP = { key: '1980', name: 'A. Zverev' };
function loadSplits(src) {
  const m = L.loadPp2({ players: { '1980': DP }, src, extra: { careerSplits: { '1980': DFX.splits }, pp2DrawMatches: () => ({ st: 'ready', d: DFX.file }),
    pp2DrawJoin: () => 'ready', MarketEdgeCore: require(path.join(__dirname, '..', 'market-edge-core.js')) } });
  return m.I;
}
function splitsMutant(pairs) {
  let m = SRC; pairs.forEach(([a, b]) => { const n = m.replace(a, b); assert.notStrictEqual(n, m, 'mutation not applied'); m = n; });
  fs.writeFileSync(tmp, m); try { return loadSplits(tmp); } finally { fs.unlinkSync(tmp); }
}
const splitsOk = X => {
  assert.strictEqual(X.MODAL_WIDTH.splits, 1300, 'drawer width');
  const want = { results: ['W–L', 'Win %', 'vs his avg', 'vs tour'], sets: ['TB won', 'TB / m', 'Games', 'Sets', 'vs his avg', 'vs tour'], service: ['Aces', 'DF', 'Hold', 'Break', 'vs his avg', 'vs tour'] };
  const cols = { results: 'repeat(4,81px)', sets: 'repeat(6,70px)', service: 'repeat(6,68px)' };
  const order = { results: ['By round', 'Extra stats', 'Level', 'Opponent rank'], sets: ['By round', 'Level', 'Opponent rank', 'Extra stats'] };
  Object.keys(want).forEach(v => {
    X.resetState('1980'); Object.assign(X.state, { key: '1980', modal: 'splits', splitScope: 'career', splView: v, fb: null });
    const h = X.renderSplitsModal(DP);
    assert(/min-width:1170px/.test(h), v + ': content min-width');
    const heads = [...h.matchAll(/data-pp2-splhead title="([^"]*)" style="text-align:center;[^"]*font-size:11\.5px;[^>]*>([^<]*)</g)];
    assert(heads.length >= want[v].length, v + ': no centred 11.5 heads');
    assert.deepStrictEqual(heads.slice(0, want[v].length).map(x => x[2]), want[v], v + ': short heads');
    assert(heads.some(x => x[1] !== x[2]), v + ': no full name on hover');
    assert(h.includes('grid-template-columns:minmax(1') && h.includes(cols[v] + ' 18px'), v + ': equal value columns');
    assert(!/class="pp2-splrow[^"]*"[^>]*>[\s\S]{0,400}?text-align:right;white-space:nowrap;">[^<]*%/.test(h.split('data-pp2-splrow')[1] || ''), v + ': a right-aligned value');
    const secs = [...h.matchAll(/data-pp2-splsec="([^"]+)"/g)].map(x => x[1]);
    assert.deepStrictEqual(secs, order[v === 'service' ? 'sets' : v], v + ': card pairing');
  });
};
H.check('splits · 1300 / 1170, equal centred columns, short heads with hover names, cards paired by length', () => splitsOk(loadSplits(path.join(__dirname, '..', 'player-profile-v2.js'))));
H.mustFail('CONTROL · the pre-ruling Level & round (1180, right-aligned long heads) fails', () => splitsOk(splitsMutant([
  ["splits: 1300, market", "splits: 1180, market"],
  ["results: [['W' + ENDASH + 'L'], ['Win %'], ['vs his avg', 0, 'Win rate vs his average']", "results: [['W' + ENDASH + 'L'], ['Win %'], ['vs avg', 0, 'Win rate vs his average']"]])));
H.mustFail('CONTROL · the old pairing (By round, Level, Opponent rank, Extra stats in every view) fails', () => splitsOk(splitsMutant([
  ["(view === 'results' ? ['By round', 'Extra stats', 'Level', 'Opponent rank'] : ['By round', 'Level', 'Opponent rank', 'Extra stats'])", "['By round', 'Level', 'Opponent rank', 'Extra stats']"]])));

// ── matchup ─────────────────────────────────────────────────────────────────────────────────────────────────
const matchupOk = X => {
  reset(X, { modal: 'styles', styTab: 'record' });
  const h = X.renderStylesModal(p), t = T(h);
  const bar = /data-pp2-stybar="1" style="([^"]*)"/.exec(h);
  assert(bar && /padding:12px 14px;margin-bottom:12px/.test(bar[1]), 'the filter bar is not the site toolbar');
  assert(h.indexOf('data-pp2="sty-win"') < h.indexOf('data-pp2="sty-surf"'), 'Window does not come first');
  assert(!/data-v="l24"/.test(h), 'a Last 24 months pill');
  assert(/data-pp2="sty-win"[^>]*aria-pressed="true"[^>]*style="[^"]*font-size:12\.5px;[^"]*border:1px solid var\(--edge-16\)/.test(h), 'the picked pill has no 16% edge');
  assert(!/% win rate/.test(t) && !/>backing him</.test(h), 'record / win rate / yield are back in the head');
  assert(/grid-template-columns:minmax\(340px,2\.6fr\) minmax\(48px,1fr\)/.test(h), 'table grid');
  assert(!/data-pp2="sty-sort"[^>]*style="[^"]*text-transform:uppercase/.test(h), 'caps list heads');
  // the badge sits in the name's own inline-flex (gap 8), never pushed right (the fixture has no archetype file: read the source)
  assert(/\(mk \? '<span data-pp2-stymark title="' \+ esc\(mk\.tip\) \+ '" style="flex:none;align-self:center;'/.test(X.__src || SRC), 'the badge is not directly after the name');
};
H.check('matchup · title-only head, site toolbar Window then Surface, 340px name column, badge after the name', () => matchupOk(I));
H.mustFail('CONTROL · the pre-ruling head (record + win rate + backing) fails', () => matchupOk(mutant([
  ["'<span style=\"font-size:18px;font-weight:800;letter-spacing:-0.01em;color:var(--text);\">' + esc(title) + '</span></div>' +   // final 2026-11-26: the title only",
    "'<span style=\"font-size:18px;font-weight:800;letter-spacing:-0.01em;color:var(--text);\">' + esc(title) + '</span><span>50% win rate</span></div>' +"]])));
H.mustFail('CONTROL · Surface before Window fails', () => matchupOk(mutant([
  ["stySwitch('sty-win', [['l52', 'Last 52 weeks'], ['career', 'Career']], win, 'Window') + stySwitch('sty-surf', STY_SURFS, surf, 'Surface')",
    "stySwitch('sty-surf', STY_SURFS, surf, 'Surface') + stySwitch('sty-win', [['l52', 'Last 52 weeks'], ['career', 'Career']], win, 'Window')"]])));

// ── styles (grid tab; the page's psStylesModel is not in this harness, so the source is read) ────────────────
const stylesOk = src => {
  assert(/var GRID = 'display:grid;grid-template-columns:176px repeat\(/.test(src), 'label column 176');
  assert(/return '<div style="' \+ GRID \+ 'align-items:center;min-height:54px;/.test(src), 'rows 54');
  // founder 2026-12-10: a card opens THE box (the shared float box), the drop-down under the card is gone
  assert(/data-pp2="fb-open" data-box="psarch" data-v="' \+ a\.i/.test(src) && !/"ps-open"|state\.psOpen\b/.test(src), 'a card does not open the box');
  assert(/FB_BUILD\.psarch = function/.test(src) && /lcline\|psarch\)\$/.test(src), 'no archetype box on the shared box');
  assert(/\.pp2-psarch:hover\{border-color:var\(--edge-16\)/.test(src), 'card hover 16%');
};
H.check('styles · grid label 176 / rows 54, a card opens the box, hover 16%', () => stylesOk(SRC));
H.mustFail('CONTROL · the drop-down back fails', () => stylesOk(SRC.replace('data-pp2="fb-open" data-box="psarch"', 'data-pp2="ps-open"')));

// ── live ────────────────────────────────────────────────────────────────────────────────────────────────────
const liveOk = X => {
  reset(X, { modal: 'profile', ltWin: 'career', ltSurf: 'all' });
  const M = X.ltModel(p), h = X.ltCardHtml(p, M);
  const head = /data-lt-head="1" style="([^"]*)">([\s\S]*?)<\/div>/.exec(h);
  assert(head && /grid-template-columns:190px minmax\(0,1fr\) repeat\(4,88px\);gap:0 16px/.test(head[1]), 'head grid');
  const hs = [...head[2].matchAll(/text-align:(\w+);">([^<]*)</g)].map(x => [x[2], x[1]]);
  assert.deepStrictEqual(hs, [['Group', 'left'], ['Situation', 'left'], ['Record', 'center'], ['Rate', 'center'], ['vs his norm', 'center'], ['vs tour', 'center']], 'heads');
  const row = /data-lt-row="[^"]+"[^>]*style="[^"]*display:grid;grid-template-columns:minmax\(0,1fr\) repeat\(4,88px\);gap:0 16px;[^"]*height:46px/.exec(h);
  assert(row, 'value rows do not share the grid');
  // founder 2026-12-10: every row that holds a record is a button that opens its box; its hover padding is cancelled by an equal negative margin, so the columns stay on the head's
  const held = [].concat(...M.groups.map(g => g.rows)).filter(r => r.held);
  assert(held.length && held.every(r => new RegExp('data-lt-row="' + r.id + '" data-pp2="lt-row" data-v="' + r.id + '" role="button"').test(h)), 'a held row is not clickable');
  assert(/margin:3px -13px;padding:0 12px;[^"]*border:1px solid var\(--edge-7\)/.test(h), 'a row is not a tile, or its padding moves the columns off the head');
  assert(!/pp2-ltrow:hover[^}]*background/.test(fs.readFileSync(path.join(__dirname, '..', 'player-profile-v2.js'), 'utf8').match(/\.pp2-ltrow:hover[^}]*}/)[0]), 'a row lights its background on hover');
  assert(!/data-lt-row[\s\S]*?text-align:right/.test(h.slice(h.indexOf('data-lt-row'), h.indexOf('data-lt-row') + 1200)), 'a right-aligned value');
};
H.check('live · Record by situation: one grid 190 · situation · 4 × 88, heads Group … vs tour, figures centred', () => liveOk(I));
H.mustFail('CONTROL · the pre-ruling right-aligned grid fails', () => liveOk(mutant([["var LT_COLS = 'minmax(0,1fr) repeat(4,88px)';", "var LT_COLS = 'minmax(0,1fr) 92px 72px 92px 92px';"]])));
const spotOk = X => {
  reset(X, { modal: 'profile', ltWin: 'career', ltSurf: 'all' });
  const M = X.ltModel(p);
  const r = [].concat(...M.groups.map(g => g.rows)).find(x => x.src === 'set' && x.held && x.n >= 10);
  assert(r, 'vacuous: no set row held');
  const fd = X.ltSpotRoles(M, r);
  const f = fd.c.fav, d = fd.c.dog;
  assert(f[1] + d[1] > 0 && f[1] + d[1] <= r.n && f[0] + d[0] <= r.w, 'the split does not sit inside the spot record');
  assert(f[1] && d[1], 'vacuous: the fixture needs both roles');
  const pc = x => x[1] >= 5 ? Math.round(100 * x[0] / x[1]) + '%' : '—';
  assert.strictEqual(fd.value, pc(f) + ' · ' + pc(d));
  assert.strictEqual(fd.sub, f[0] + ' of ' + f[1] + ' · ' + d[0] + ' of ' + d[1]);
  X.state.ltBox = r.id;
  const box = X.ltSpotBoxHtml(p, M), t = T(box);
  // founder 2026-12-10: Record + Rate are one tile; As favourite and As underdog are their own tiles, clickable filters of the list
  assert(/As favourite/.test(t) && /As underdog/.test(t) && !/Favourite · underdog/.test(t) && !/Vs his norm/i.test(t), 'tile captions');
  assert(!/>Record<\/span><span[^>]*font-size:21px/.test(box) && (box.match(/data-pp2="lt-spotrole"/g) || []).length === 2, 'Record is still its own tile, or a role tile is not clickable');
  X.state.ltSpotRole = 'dog';
  const picked = X.ltSpotBoxHtml(p, M);
  X.state.ltSpotRole = null;
  assert(/data-lt-rolenote/.test(picked) && new RegExp(d[1] + ' match(es)? as underdog').test(T(picked)), 'no note line under a picked role tile');
  const pbp = [].concat(...M.groups.map(g => g.rows)).find(x => x.src === 'pbp');
  if (pbp) assert.strictEqual(X.ltSpotRoles(M, pbp).value, '— · —', 'a point-by-point row claims a split');
};
H.check('live · spot box tiles = Rate · As favourite · As underdog · Vs tour, the real split by closing price (5 floor), role tiles filter the list', () => spotOk(I));
H.mustFail('CONTROL · the pre-ruling Vs his norm tile fails', () => spotOk(mutant([["roleTile('As favourite', 'fav') + roleTile('As underdog', 'dog'));", "tile('Vs his norm', r.N.txt, ''));"]])));

// ── results ─────────────────────────────────────────────────────────────────────────────────────────────────
const resultsOk = X => {
  assert(/data-pp2-subjav="1"/.test(X.hdTxt('H')) && X.hdTxt('A') === 'Opp' && /data-pp2-subjav/.test(X.hdTxt('Price')), 'H / A / Price not replaced');
  const chip = X.evSpeedChip(-0.237);
  assert(/data-evsp="1"/.test(chip) && /Speed<\/span><span[^>]*>−0\.24</.test(chip), 'speed chip: signed, 2 decimals, true minus');
  assert(/>—</.test(X.evSpeedChip(null)), 'a missing speed is not a dash');
  reset(X, { modal: 'career', careerScope: 'career' });
  const h = X.renderDrill(p, { surf: 'hard', year: null, span: true, tier: 'all', box: true, title: 'Hard', won: 1, lost: 1 });
  assert(/data-pp2-subjav="1"/.test(h) && />Opp</.test(h) && !/>H<\/div>|>A<\/div>/.test(h), 'drill heads');
  assert(/data-evsp="1"/.test(h), 'no speed chip on a tournament header');
  assert(!/H \/ A =/.test(h), 'the foot still says H / A');
  assert(!/altitude/.test(h), 'altitude on a header');
};
H.check('results · avatar + Opp heads, the Speed chip after a tournament header, no H / A, no altitude', () => resultsOk(I));
H.mustFail('CONTROL · the pre-ruling H / A heads fail', () => resultsOk(mutant([["function hdTxt(t) { return t === 'H' || t === 'Price' ? subjAvatarHtml() : t === 'A' ? 'Opp' : esc(t); }", "function hdTxt(t) { return esc(t); }"]])));
const woOk = src => {
  assert(/function woDateHtml\(m, text\) \{ return esc\(text\); \}/.test(src), 'WO still under the date');
  ['esc(r.opp ? initialSurname(r.opp) : DASH) + \'</span>\' +\n             (r.wo ? woChipHtml(', "(m.walkover || m.wo ? woChipHtml() : '')", "(r.wo ? woChipHtml() : '')", "(wo ? woChipHtml() : '')"]
    .forEach(s => assert(src.includes(s), 'no WO chip after the name: ' + s.slice(0, 40)));
};
H.check('results · a walkover = the WO chip right of the opponent\'s name in every list, never under the date', () => {
  woOk(SRC);
  const chip = I.woChipHtml();
  assert(/>WO<\/span>$/.test(chip) && /font-size:10px;font-weight:700/.test(chip) && /border-radius:5px/.test(chip), 'chip look');
});
H.mustFail('CONTROL · WO under the date fails', () => woOk(SRC.replace('function woDateHtml(m, text) { return esc(text); }', 'function woDateHtml(m, text) { return esc(text) + "WO"; }')));

// ── drill ───────────────────────────────────────────────────────────────────────────────────────────────────
const drillOk = X => {
  const opts = { surf: '', year: null, span: true, tier: 'all', box: true, title: 'Career', won: 1, lost: 1 };
  reset(X, { modal: 'career' });
  const all = X.renderDrill(p, opts);
  const n = h => (h.match(/data-pp2-drill-row="[WL]"/g) || []).length;
  const tile = /data-pp2="drill-role" data-v="dog" data-k="([^"]*)"/.exec(all);
  assert(tile, 'the As underdog tile is not clickable');
  X.state.drillRole = { key: tile[1], role: 'dog' };
  const fav = X.renderDrill(p, opts);
  assert(n(fav) > 0 && n(fav) < n(all), 'the underdog filter does not filter (' + n(fav) + ' of ' + n(all) + ')');
  assert(/aria-pressed="true"/.test(fav), 'the picked tile is not marked');
  assert(new RegExp('^' + n(fav) + ' matches as underdog · click the tile again for all matches').test((/data-pp2-drill-note="1">([^<]*)/.exec(fav) || [])[1] || ''), 'foot note');
  assert(!/data-pp2-wo-row/.test(fav), 'a walkover in the favourite list');
  const tilesAll = /data-pp2-drilltiles="1"[\s\S]*?<\/div><\/div>/.exec(all)[0].replace(/aria-pressed="\w+"|title="[^"]*"|background:[^;]*;|border:1px solid [^;]*;/g, '');
  const tilesFav = /data-pp2-drilltiles="1"[\s\S]*?<\/div><\/div>/.exec(fav)[0].replace(/aria-pressed="\w+"|title="[^"]*"|background:[^;]*;|border:1px solid [^;]*;/g, '');
  assert.strictEqual(T(tilesFav), T(tilesAll), 'the tile figures moved with the filter');
};
H.check('drill · As underdog filters the list (walkovers out), tile figures stay on the full list, foot says so', () => drillOk(I));
H.mustFail('CONTROL · tiles that do not filter fail', () => drillOk(mutant([["if (role !== 'all' && !chPend) {", "if (false) {"]])));

// ── calendar ────────────────────────────────────────────────────────────────────────────────────────────────
const calOk = X => {
  reset(X, { modal: 'season', calWin: 'career', calSurf: 'all', calView: 'swing', fmOpen: 'cal' });
  const h = X.renderSeasonModalV2(p);
  assert(!/Country|calCtry|Type a country/.test(h), 'a Country filter');
  const key = (/data-pp2="cal-cell2" data-v="([^"]+)"/.exec(h) || [])[1];
  assert(key, 'no calendar cell');
  X.state.fmOpen = null; X.state.calCellV2 = key;
  const b = X.renderSeasonModalV2(p), t = T(b);
  assert(/max-width:740px/.test(b), 'box width (founder 2026-12-10: 740, was 680)');
  ['Win rate', 'Backing him', 'As favourite', 'As underdog'].forEach(w => assert(t.includes(w), 'tile ' + w));
  assert(/data-pp2-calhead="1"[\s\S]*Opponent[\s\S]*Rd[\s\S]*Score[\s\S]*Sets[\s\S]*Opp\.[\s\S]*P&amp;L/.test(b), 'list head');
  assert(/data-pp2-calgrp="1"/.test(b) && /data-evsp="1"/.test(b), 'tournament list boxes with the speed chip');
  assert(/data-pp2-calsets="1"/.test(b), 'no Sets pill');
};
H.check('calendar · no Country filter; the swing box = 680px, four tiles, the list head, one box per tournament, Sets pill', () => calOk(I));
H.mustFail('CONTROL · the pre-ruling Country group fails', () => calOk(mutant([["{ key: 'calOpp', title: 'Opponent level', cur: state.calOpp || 'all', options: OPP_LEVELS, count: cnt('calOpp', 'lvl') }\n    ];",
  "{ key: 'calOpp', title: 'Opponent level', cur: state.calOpp || 'all', options: OPP_LEVELS, count: cnt('calOpp', 'lvl') },\n      { key: 'calCtry', title: 'Country', cur: 'all', options: [['all', 'All countries']], count: function () { return 0; } }\n    ];"]])));

// ── ratings ─────────────────────────────────────────────────────────────────────────────────────────────────
const ratingsOk = X => {
  const h = X.dnaBoxHtml({ f: 'x', label: '1st serve return points won', dp: 1, unit: '%' }, 30.1, 28.0);
  assert(/background:var\(--pp-x-inner\);border:1px solid var\(--edge-6\);border-radius:11px;padding:14px 8px 13px;/.test(h), 'tile box');
  assert(/font-size:21px;[^"]*">30\.1%/.test(h) && /font-size:12\.5px;font-weight:700;/.test(h), 'value 21 + gap 12.5');
  assert(/font-size:12px;font-weight:600;[^"]*white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">1st serve return points won/.test(h), 'label one line');
};
H.check('ratings · tiles = list box 6% edge pad 14/8/13, value 21 + gap 12.5 on one line, label 12/600 one line', () => ratingsOk(I));
H.mustFail('CONTROL · the pre-ruling gap 15 fails', () => ratingsOk(mutant([["'font-size:12.5px;font-weight:700;font-variant-numeric:tabular-nums;color:' + d.col", "'font-size:15px;font-weight:700;font-variant-numeric:tabular-nums;color:' + d.col"]])));

// ── toolbar ─────────────────────────────────────────────────────────────────────────────────────────────────
const toolbarOk = X => {
  reset(X, { modal: 'speed' });
  const s = X.renderSpeedModalV2(p);
  assert(/data-pp2-spdbar="1" style="[^"]*margin-bottom:12px;padding:12px 14px;/.test(s), 'court speed bar');
  assert(/class="pp2-v5fm" style="[^"]*height:34px;/.test(s), 'Filters 34px');
  assert(/data-pp2="spd-win"[^>]*style="[^"]*padding:5px 11px;[^"]*font-size:12\.5px;/.test(s), 'court speed pills');
  reset(X, { modal: 'tourn' });
  const t = X.renderTournModal(p);
  assert(/data-pp2-tournbar="1" style="[^"]*padding:12px 14px 12px 18px;/.test(t), 'tournament bar');
  assert(/width:210px;height:34px;/.test(t), 'search 34px');
  assert(/data-pp2-tournshown="1"/.test(t), 'no count after the "?"');
  assert.strictEqual(X.tournShownText([{ won: 10, lost: 2 }, { won: 4, lost: 3 }]), '2 ATP tournaments · 14–5');
  assert.strictEqual(X.tournShownText([{ won: 1, lost: 0 }]), '1 ATP tournament · 1–0');
  reset(X, { modal: 'tourn', tourLevel: 'ITF', tourSurf: 'Grass', tournQuery: 'zzzz' });
  const e = T(X.renderTournModal(p));
  assert(/No tournaments match these filters/.test(e) && /Back to ATP · all surfaces/.test(e), 'the empty state');
  reset(X, { modal: 'season' });
  const c = X.calHeadRow(p, '');
  assert(/data-pp2-calbar="1" style="[^"]*padding:10px 12px;[^"]*border-radius:12px;/.test(c) && /padding:6px 13px;border-radius:8px;font-size:12px;/.test(c), 'calendar bar');
  const cr = X.careerTabsHtml();
  assert(/padding:6px 13px;border-radius:8px;font-size:12px;/.test(cr) && /padding:14px 24px;gap:8px;/.test(cr) && />Career</.test(cr) && !/All time/.test(cr), 'career band (founder 2026-12-10: 12px pills, 14/24 band, "Career")');
};
H.check('toolbar · compact bars (Court speed, Record per tournament, Calendar, Career record), the count and the reset', () => toolbarOk(I));
H.mustFail('CONTROL · the pre-ruling tall Court speed bar fails', () => toolbarOk(mutant([["data-pp2-spdbar=\"1\" style=\"display:flex;align-items:center;gap:12px 10px;flex-wrap:wrap;margin-bottom:12px;padding:12px 14px;",
  "data-pp2-spdbar=\"1\" style=\"display:flex;align-items:center;gap:12px 10px;flex-wrap:wrap;margin-bottom:16px;padding:22px 24px;"]])));
// ── derived lines + market edge (Michael 2026-11-27: the README review for these two boxes too) ─────────────
const lcOk = X => {
  reset(X, { modal: 'market', marketTab: 'lines' });
  const h = X.renderLinesTabV2(p);
  const labels = [...h.matchAll(/data-pp2-lcrole-label="1" style="([^"]*)">([^<]*)</g)];
  assert.deepStrictEqual(labels.map(x => x[2]), ['All matches', 'As favourite', 'As underdog'], 'role labels');
  labels.forEach(x => assert(/font-size:13px;font-weight:700;/.test(x[1]) && !/uppercase/.test(x[1]), 'a caps role label'));
  const meta = /data-pp2-lcmeta="1"[^>]*>([^<]*)</.exec(h);
  // founder 2026-12-10 (the app's list): never the match count again (the All matches tile has it) — the filters in force and the retired count
  assert(meta && !/\d+ matches/.test(meta[1]) && /^(\d+ retired, not counted)?$/.test(meta[1]), 'the table meta repeats the count or carries a filter with none on: ' + (meta && meta[1]));
  reset(X, { modal: 'market', marketTab: 'lines', info: 'ln1' });
  assert(/best of 3 · career · \d+ matches/.test(T(X.renderLinesTabV2(p))), 'the scope is not in the "?" chip');
  const rows = [].concat(...X.lineCoverage(p, 'bo3', 'all', { win: 'career', tier: 'all' }).groups.map(g => g.rows)).filter(r => r.n >= 5);
  reset(X, { marketTab: 'lines', lcFmt: 'bo3', lcRole: 'all', lcWin: 'career', lcTier: 'all' });
  const b = X.FB_BUILD.lcline(p, rows[0].label);
  assert(b.tailWrap === true, 'the Reliability tail is cut');
  assert(/ 20\d\d$/.test(b.rows[0].cells[3].html), 'the event has no year: ' + b.rows[0].cells[3].html);
};
H.check('derived · role labels sentence case 13/700, table meta = matches · retired (scope in the "?"), line box event + year, tail wraps', () => lcOk(I));
H.mustFail('CONTROL · the pre-ruling scope words beside the title fail', () => lcOk(mutant([[
  "'<span data-pp2-lcmeta=\"1\" style=\"font-size:13px;color:var(--text-label);white-space:nowrap;\">' + total + ' matches'",
  "'<span data-pp2-lcmeta=\"1\" style=\"font-size:13px;color:var(--text-label);white-space:nowrap;\">' + esc(lcScopeTxt(d, fmt)) + ' · ' + total + ' matches'"]])));
H.mustFail('CONTROL · caps role labels fail', () => lcOk(mutant([[
  "'<span data-pp2-lcrole-label=\"1\" style=\"font-family:\\'Hanken Grotesk\\',sans-serif;font-size:13px;font-weight:700;",
  "'<span data-pp2-lcrole-label=\"1\" style=\"font-family:\\'Hanken Grotesk\\',sans-serif;font-size:13px;font-weight:700;text-transform:uppercase;"]])));
const mkOk = src => assert(/data-mk-charthead="1" style="display:inline-flex;align-items:baseline;gap:12px;/.test(src), 'the chart sub line is not on the title line');
H.check('market · "Running yield" and its sub line share one baseline (gap 12)', () => mkOk(SRC));
H.mustFail('CONTROL · the stacked chart head fails', () => mkOk(SRC.replace('data-mk-charthead="1" style="display:inline-flex;align-items:baseline;gap:12px;', 'data-mk-charthead="1" style="display:flex;flex-direction:column;gap:5px;')));
// ── narrow widths (README "known and not fixed in the design", Michael 2026-11-28: fix them) ─────────────────
const narrowOk = X => {
  reset(X, {});
  const h = X.renderPage ? X.renderPage(p) : null;
  const src = X.__src || SRC;
  // the header text column may shrink (min-width 0) and the name wraps, so it never runs under the stat cells
  assert(/data-pp2-headtext="1" style="flex:1 1 300px;min-width:0;/.test(src), 'the header text column cannot shrink');
  assert(/class="pp2-name" style="[^"]*overflow-wrap:anywhere;/.test(src) && !/class="pp2-name" style="[^"]*white-space:nowrap/.test(src), 'the name cannot wrap');
  assert(/class="pp2-style-badge" style="[^"]*max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;/.test(src), 'the archetype badge cannot truncate');
  // the recent-form chips scroll sideways, never cut off under a fade
  assert(/data-pp2-ribbonchips="1" style="display:flex;gap:8px;min-width:0;overflow-x:auto;/.test(src), 'the form chips do not scroll');
  return h;
};
H.check('narrow · header name column shrinks and wraps (never under the stat cells); form chips scroll', () => narrowOk({ resetState: I.resetState, state: I.state }));
H.mustFail('CONTROL · the pre-fix nowrap name with a 260px floor fails', () => narrowOk({ resetState: I.resetState, state: I.state,
  __src: SRC.replace('data-pp2-headtext="1" style="flex:1 1 300px;min-width:0;', 'data-pp2-headtext="1" style="flex:1;min-width:260px;') }));
H.mustFail('CONTROL · the pre-fix clipped chip strip fails', () => narrowOk({ resetState: I.resetState, state: I.state,
  __src: SRC.replace('overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;', 'overflow:hidden;') }));
H.done();
