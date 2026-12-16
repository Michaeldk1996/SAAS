// tools/test-ten384-fx6.js — TEN-384 fix round 6 (fx6, 2026-10-07): the founder's round-2 list (comment aabecee6).
//
// Every check runs on PINNED inputs (the committed fixture, sliced page code, constructed rows), so it is identical
// in every checkout, CI included. Each one fails on 4d9b30b4 — the control: `FX6_BASE=4d9b30b4 node
// tools/test-ten384-fx6.js` runs the same checks against that commit's player-profile-v2.js (read with `git show`).
//
//   1 · Last 52 surfaces  the window splits Indoors out of its surfaces on the season table's court: the window's
//                         rows of a season = that season's row in the season table, surface by surface.
//   2 · Match shape       the Match shape rows = All matches, every format and role: a per-set list short of the
//                         result (US Open 2021 v Gojowczyk, "3 - 2" with four sets on file) takes the result's count.
//   5 · Swing row         five FIXED tour bands: HARD Jan–Mar · CLAY Apr–May · GRASS Jun–Jul · HARD Aug–Sep ·
//                         INDOORS Oct–Nov, December empty; same bars (4px, r2, 75%, band colour, caps label).
//   6 · Tokyo prices      a career row the Market edge shard does not price takes the page's match-closes join (the
//                         Match analysis meRowFromCareer -> fhCloseFor, sliced from the dashboard), display only.
//   7 · Career subtitle   exactly "Record by surface and season, and his ratings against the field".
//   8 · Draw tile         a player with no career-splits entry: the figure slot is EMPTY (not "—"), the support line
//                         stays, min-height 132; tile and modal print the same words, no trailing period in either.
//
// Run: node tools/test-ten384-fx6.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const L = require('./ten384-figures-lib.js');

const ROOT = L.ROOT;
const BASE = process.env.FX6_BASE || null;
const CTRL_DIR = BASE ? fs.mkdtempSync(path.join(os.tmpdir(), 'fx6-control-' + BASE + '-')) : null;
function srcOf(rel) {
  if (!BASE) return path.join(ROOT, rel);
  const f = path.join(CTRL_DIR, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!fs.existsSync(f)) fs.writeFileSync(f, execFileSync('git', ['-C', ROOT, 'show', BASE + ':' + rel], { maxBuffer: 64 << 20 }));
  return f;
}
const PP2 = srcOf('player-profile-v2.js');
const DASH_SRC = fs.readFileSync(srcOf('bsp-consult-dashboard.html'), 'utf8');
// eslint-disable-next-line import/no-dynamic-require
const TI = require(srcOf('tournament-identity.js'));
const H = L.harness();
const T = L.text;
console.log('TEN-384 fx6 — ' + (BASE ? 'CONTROL against ' + BASE : 'working tree'));

const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ten384-figures', 'player-2840.json'), 'utf8'));
function fxModule(opts) {
  opts = opts || {};
  const p = Object.assign({}, FX.profile, opts.profile || {});
  delete p.tournamentHistory;
  const th = opts.th || FX.tournamentHistory;
  p.tournamentHistory = TI.mergeHistory ? TI.mergeHistory(th) : th;
  const m = L.loadPp2({
    src: PP2, now: FX.asOf, players: { [FX.key]: p }, careerHistory: { [FX.key]: opts.ch || FX.careerHistory },
    marketEdge: { [FX.key]: opts.me || FX.marketEdge }, bet365History: FX.bet365History,
    extra: Object.assign({ TournamentIdentity: TI }, opts.extra || {})
  });
  return { I: m.I, W: m.W, p };
}
function withState(I, patch, fn) {
  const saved = Object.assign({}, I.state);
  Object.assign(I.state, patch);
  try { return fn(); } finally { Object.keys(I.state).forEach(k => delete I.state[k]); Object.assign(I.state, saved); }
}
const wl = c => (c ? (c.won || 0) + '–' + (c.lost || 0) : '—');
const SURFS = ['hard', 'clay', 'grass', 'indoors'];

function main() {
// ════════════════════════════════════════════════════════════════════════════
// 1 · Last 52: the window's surfaces = the season table's surfaces
// ════════════════════════════════════════════════════════════════════════════
H.check('1 · Korda: the window\'s rows of each season it holds = that season\'s row of the season table, surface by surface', () => {
  const { I, p } = fxModule();
  const out = [];
  ['2026', '2025'].forEach(yr => {
    const y = (p.careerByYear || []).find(r => String(r.year) === yr);
    assert(y && y.indoor, 'fixture season ' + yr + ' carries no indoor split');
    const season = I.gridCells(y);
    // drillRows(p, surf, year, since) is the Last 52 window's own filter (since = the cut); a since of the
    // season's 1 January runs the same filter over the whole season.
    SURFS.forEach(s => {
      const rows = I.drillRows(p, s, yr, yr + '-01-01');
      const got = { won: rows.filter(r => r.won).length, lost: rows.filter(r => !r.won).length };
      const want = season[s] || { won: 0, lost: 0 };
      assert.strictEqual(wl(got), wl(want), yr + ' ' + s + ': the window lists ' + wl(got) + ', the season table ' + wl(want));
    });
    out.push(yr + ' ' + SURFS.map(s => s + ' ' + wl(season[s])).join(' · '));
  });
  return out.join(' | ');
});
H.check('1 · Korda Last 52 cells: Indoors is carved out (9–5), Hard is outdoor only (14–6), the total holds (23–11)', () => {
  const { I, p } = fxModule();
  const g = I.last52GridCells(p, 'all');
  assert.strictEqual(wl(g.cells.indoors), '9–5', 'Indoors ' + wl(g.cells.indoors));
  assert.strictEqual(wl(g.cells.hard), '14–6', 'Hard ' + wl(g.cells.hard));
  assert.strictEqual(wl(g.total), '23–11', 'total ' + wl(g.total));
  const sum = SURFS.reduce((a, s) => a + (g.cells[s] ? g.cells[s].won + g.cells[s].lost : 0), 0);
  assert.strictEqual(sum, 34, 'the four rows sum to ' + sum);
  // the 2026 season sits wholly inside the window: its share of the window = its season row
  const cut = I.last52Cutoff();
  const y26 = I.gridCells(p.careerByYear.find(r => String(r.year) === '2026'));
  const in26 = I.drillRows(p, 'indoors', '2026', cut).length;
  assert.strictEqual(in26, y26.indoors.won + y26.indoors.lost);
  return `Hard ${wl(g.cells.hard)} · Indoors ${wl(g.cells.indoors)} · total ${wl(g.total)}`;
});
H.check('1 · Korda Career record, Last 52 scope: the Indoors row prints its W–L (not "—" / "No court type in the dated window")', () => {
  const { I, p } = fxModule();
  const t = withState(I, { key: p.key, careerTab: 'record', careerScope: 'l52', careerTier: 'all', careerDrill: null },
    () => T(I.renderCareerModal(p, {})));
  assert(!/No court type in the dated window/.test(t), 'the Last 52 Indoors row still refuses');
  assert(/Indoors\s+9–5/.test(t), 'no "Indoors 9–5" in the Last 52 table: ' + (t.match(/Indoors.{0,60}/) || [''])[0]);
  return (t.match(/Indoors\s+9–5.{0,30}/) || [''])[0].trim();
});

// ════════════════════════════════════════════════════════════════════════════
// 2 · Derived lines: the Match shape rows = All matches
// ════════════════════════════════════════════════════════════════════════════
// Alcaraz's live row, as career-history holds it: result "3 - 2", four per-set scores (the fifth is missing).
const GOJ = { year: '2021', surface: 'hard', level: 'atp', date: '2021-09-05', tournament: 'US Open', round: 'R32',
  opponent: 'P. Gojowczyk', result: '3 - 2', won: true, bestOf: 5,
  sets: [{ p: 5, o: 7 }, { p: 6, o: 1 }, { p: 5, o: 7 }, { p: 6, o: 2 }] };
// and a best-of-3 win whose list holds one set ("2 - 0", 6-2 on file)
const ONE = { year: '2023', surface: 'hard', level: 'atp', date: '2023-03-24', tournament: 'Miami', round: 'R64',
  opponent: 'F. Bagnis', result: '2 - 0', won: true, bestOf: 3, sets: [{ p: 6, o: 2 }] };
function shapeSums(I, p) {
  const out = [];
  ['bo3', 'bo5'].forEach(f => ['all', 'fav', 'dog'].forEach(role => {
    const c = I.lineCoverage(p, f, role);
    // Profile v2 (founder 2026-11-09): Match shape is gone; every counted match is evaluated on the ±1.5 set handicap
    // (no games needed), so the −1.5 sets row's covered + missed = the table's matches.
    const sh = c.groups.find(g => g.title === 'Set handicap');
    const r15 = sh.rows.find(r => r.label === '−1.5 sets');
    const sum = r15.n;
    out.push({ f, role, sum, n: c.n, hits: [r15.hit, r15.n - r15.hit], c });
  }));
  return out;
}
H.check('2 · Korda (fixture): in Bo3 and Bo5, under All / As favourite / As underdog, the ±1.5 set rows evaluate every one of the table\'s matches', () => {
  const { I, p } = fxModule();
  const s = shapeSums(I, p);
  s.forEach(x => assert.strictEqual(x.sum, x.n, x.f + '/' + x.role + ': ' + x.hits.join(' + ') + ' = ' + x.sum + ', not ' + x.n));
  return s.filter(x => x.role === 'all').map(x => x.f + ' ' + x.hits.join(' + ') + ' = ' + x.n).join(' · ');
});
H.check('2 · a "3 - 2" win with four sets on file is a best-of-5 won 3–2 (not a shapeless Bo3 2–2); its games lines are not summed short', () => {
  const { I, p } = fxModule({ ch: FX.careerHistory.concat([GOJ]) });
  const base = fxModule();
  const s = shapeSums(I, p), b = shapeSums(base.I, base.p);
  s.forEach(x => assert.strictEqual(x.sum, x.n, x.f + '/' + x.role + ': ' + x.hits.join(' + ') + ' = ' + x.sum + ', not ' + x.n));
  const bo3 = s.find(x => x.f === 'bo3' && x.role === 'all'), bo5 = s.find(x => x.f === 'bo5' && x.role === 'all');
  const bo3b = b.find(x => x.f === 'bo3' && x.role === 'all'), bo5b = b.find(x => x.f === 'bo5' && x.role === 'all');
  assert.strictEqual(bo3.n, bo3b.n, 'the Bo3 table took the match (' + bo3b.n + ' -> ' + bo3.n + ')');
  assert.strictEqual(bo5.n, bo5b.n + 1, 'the Bo5 table did not take it');
  // a 3–2 win covers +1.5 sets and misses −1.5 sets (v2: Match shape gone)
  const setRow = (X, P, l) => X.lineCoverage(P, 'bo5', 'all').groups.find(g => g.title === 'Set handicap').rows.find(r => r.label === l);
  const won32 = setRow(I, p, '+1.5 sets'), won32b = setRow(base.I, base.p, '+1.5 sets');
  assert.strictEqual(won32.hit, won32b.hit + 1, 'the 3–2 win did not cover +1.5 sets');
  const m15 = setRow(I, p, '−1.5 sets'), m15b = setRow(base.I, base.p, '−1.5 sets');
  assert.strictEqual(m15.n - m15.hit, m15b.n - m15b.hit + 1, 'the 3–2 win did not miss −1.5 sets');
  assert.strictEqual(bo5.c.withGames, bo5b.c.withGames, 'its four-set games entered the games lines');
  return `Bo5 ${bo5b.n} -> ${bo5.n}, +1.5 sets covered ${won32b.hit} -> ${won32.hit}; Bo3 stays ${bo3.n}; games lines stay on ${bo5.c.withGames}`;
});
H.check('2 · a "2 - 0" win with one set on file is a Bo3 won 2–0, not dropped from both formats', () => {
  const { I, p } = fxModule({ ch: FX.careerHistory.concat([ONE]) });
  const base = fxModule();
  const a = I.lineCoverage(p, 'bo3', 'all'), b = base.I.lineCoverage(base.p, 'bo3', 'all');
  assert.strictEqual(a.n, b.n + 1, 'Bo3 ' + b.n + ' -> ' + a.n);
  const r15 = (X, P) => X.lineCoverage(P, 'bo3', 'all').groups.find(g => g.title === 'Set handicap').rows.find(r => r.label === '−1.5 sets');
  assert.strictEqual(r15(I, p).n, a.n, 'the −1.5 sets row does not evaluate every match');
  assert.strictEqual(r15(I, p).hit, r15(base.I, base.p).hit + 1, 'the 2–0 win did not cover −1.5 sets');
  return `Bo3 ${b.n} -> ${a.n}, −1.5 sets covered +1`;
});

// ════════════════════════════════════════════════════════════════════════════
// 5 · Swing row = the five fixed tour bands
// ════════════════════════════════════════════════════════════════════════════
const BANDS = [['hard', 3, 'Hard', 'var(--viz-hard)'], ['clay', 2, 'Clay', 'var(--viz-clay)'], ['grass', 2, 'Grass', 'var(--viz-grass)'],
  ['hard', 2, 'Hard', 'var(--viz-hard)'], ['indoors', 2, 'Indoors', 'var(--viz-indoor)'], ['', 1, '', 'transparent']];
function swingOf(I, p) {
  const html = withState(I, { key: p.key, calTab: 'calendar', calSurface: 'all', calCell: null }, () => I.renderSeasonModal(p));
  const re = /grid-column:span (\d+);[^>]*>\s*<span data-pp2-swing="([a-z]*)" style="([^"]*)"><\/span>\s*<span style="([^"]*)">([^<]*)<\/span>/g;
  return [...html.matchAll(re)].map(m => ({ len: +m[1], surface: m[2], bg: (/background:([^;]+);/.exec(m[3]) || [])[1],
    look: /height:4px/.test(m[3]) && /border-radius:2px/.test(m[3]) && /opacity:0\.75/.test(m[3]),
    label: m[5].replace(/&nbsp;/g, '').trim(), capsLabel: /text-transform:uppercase/.test(m[4]) && /var\(--text-label\)/.test(m[4]) }));
}
// profile v2 (founder 2026-11-09): the fixed five-band Swing row is retired; its check went with it.
// profile v2 (founder 2026-11-09): the fixed five-band Swing row is retired; its check went with it.
// ════════════════════════════════════════════════════════════════════════════
// 7 · Career record subtitle
// ════════════════════════════════════════════════════════════════════════════
H.check('7 · the Career record modal subtitle = "Record by surface and season, and his ratings against the field"', () => {
  const { I, p } = fxModule();
  const sub = I.modalSubtitle('career', p, {});
  assert.strictEqual(sub, 'Record by surface and season, and his ratings against the field');
  // and the rendered modal head carries it
  const html = withState(I, { key: p.key, modal: 'career', careerTab: 'record', careerScope: 'career', careerTier: 'all', careerDrill: null },
    () => I.renderModal(p, I.build ? I.build(p) : {}));
  assert(T(html).includes('Record by surface and season, and his ratings against the field'), 'the modal head does not print it');
  return '"' + sub + '"';
});

// ════════════════════════════════════════════════════════════════════════════
// 8 · Draw record tile for a player with no career-splits entry (Thompson, 207)
// ════════════════════════════════════════════════════════════════════════════
H.check('8 · no splits entry: the Draw tile\'s figure slot is empty (not "—"), the support line stays, min-height 132; the modal says the same words', () => {
  // TEN-391: one file per player — the host stores NULL for him when the server answered "no file" (genuinely
  // not built); another player's entry beside it changes nothing
  const { I, p } = fxModule({ extra: { careerSplits: { 99999: { career: {} }, [FX.key]: null } } });
  const ctx = { rows: I.ledgerMatches(p) };
  ctx.boxVals = I.boxValues(p, ctx);
  const html = I.renderBoxes(ctx);
  const i = html.indexOf('data-box="splits"');
  assert(i >= 0, 'no Draw record tile');
  const tile = html.slice(html.lastIndexOf('<div class="pp2-box"', i), html.indexOf('<div class="pp2-box"', i + 1) > 0 ? html.indexOf('<div class="pp2-box"', i + 1) : undefined);
  const divs = [...tile.matchAll(/<div[^>]*style="([^"]*)"[^>]*>([^<]*)<\/div>/g)].map(m => ({ style: m[1], text: m[2] }));
  const fig = divs.find(d => /IBM Plex Mono/.test(d.style));
  const sup = divs.find(d => /font-size:11\.5px/.test(d.style));
  assert(fig, 'no figure slot');
  assert.strictEqual(fig.text, '&nbsp;', 'the figure slot prints "' + fig.text + '"');
  assert(/font-size:\d+px/.test(fig.style), 'the empty slot lost its size (the tile would shrink)');
  assert(/min-height:132px/.test(tile), 'the tile lost min-height 132');
  assert.strictEqual(sup && sup.text, 'Splits not built for this player yet');
  const modal = T(I.renderSplitsModal(p)).trim();
  assert.strictEqual(modal, sup.text, 'tile "' + sup.text + '" vs modal "' + modal + '"');
  return 'figure slot &nbsp; · support / modal "' + modal + '"';
});

// ════════════════════════════════════════════════════════════════════════════
// 6 · Tokyo 2026 H / A: the page's match-closes join prices what the shard does not
// ════════════════════════════════════════════════════════════════════════════
function sliceFn(name) {
  const start = DASH_SRC.indexOf('\nfunction ' + name + '(');
  if (start < 0) return '';
  let d = 0, i = DASH_SRC.indexOf('{', start);
  for (; i < DASH_SRC.length; i++) { if (DASH_SRC[i] === '{') d++; else if (DASH_SRC[i] === '}' && --d === 0) break; }
  return DASH_SRC.slice(start, i + 1);
}
function constStmt(name) {
  const st = DASH_SRC.indexOf('\nconst ' + name + ' = ');
  return st < 0 ? '' : DASH_SRC.slice(st, DASH_SRC.indexOf(';\n', st) + 2);
}
/** The host's real bridge (window.pp2ClosesOf / pp2CareerClose) over the real join, on a given closes shard. */
function hostBridge(closesJson, key) {
  const a = DASH_SRC.indexOf('window.pp2ClosesOf = ');
  if (a < 0) throw new Error('the dashboard defines no window.pp2ClosesOf / pp2CareerClose bridge');
  const b = DASH_SRC.indexOf('\n};\n', DASH_SRC.indexOf('window.pp2CareerClose = ', a)) + 3;
  const fns = ['meRowFromCareer', 'fhCloseFor', 'fhPickBook', 'fhDayNum', 'fhNameKey', 'fhFinishRow', 'fhSafeId', 'fhTournClean',
    'fhSurfName', 'fhRoundCode', 'fhLevelOf', 'fhSetsFrom', 'fhParseCloses', 'ppCleanTournamentName', 'psRoundAbbr',
    'h2hRoundLabel', 'fhSetDone', 'fhBestOf', 'psNormTour', 'fhIsInitial'];
  const src = fns.map(sliceFn).join('\n') + ['FH_BOOK_ORDER', 'ME_NONSTD_EVENT', 'FH_DASHC', 'FH_SLAMS'].map(constStmt).join('\n') +
    '\nconst _fhCl = {}; _fhCl[KEY] = fhParseCloses(CL);\n' + DASH_SRC.slice(a, b) + '\nreturn window;';
  // eslint-disable-next-line no-new-func
  return new Function('window', 'KEY', 'CL', src)({}, String(key), closesJson);
}
// Alcaraz's Tokyo R32 as career-history and recentForm hold it, on Korda's fixture (whose shard ends 2026-03-24),
// and the closes shard's captured Pinnacle row for it (match-closes/2382.json `cap`, keyed by eventKey).
const TOKYO_CH = { year: '2026', surface: 'hard', level: 'atp', date: '2026-10-01', tournament: 'Tokyo', round: '1/16-finals',
  opponent: 'A. Michelsen', result: '2 - 1', won: true, eventKey: 12166489, src: 'fixtures',
  sets: [{ p: 7, o: 6, pTb: 7, oTb: 1 }, { p: 4, o: 6 }, { p: 6, o: 1 }] };
const TOKYO_RF = { date: '2026-10-01', opponent: 'A. Michelsen', opponentKey: '10884', tournament: 'Tokyo', round: '1/16-finals',
  result: '2 - 1', won: true, sets: [{ p: 7, o: 6 }, { p: 4, o: 6 }, { p: 6, o: 1 }], eventKey: 12166489, tier: 'atp' };
const TOKYO_CLOSES = { key: FX.key, rows: [], cap: [['2026-10-01', '10884', 1.182, 5.48, null, null, '12166489']] };
function tokyoModule(withBridge) {
  const rf = Object.assign({}, FX.profile.recentForm, { matches: [TOKYO_RF].concat((FX.profile.recentForm || {}).matches || []) });
  const host = withBridge ? hostBridge(TOKYO_CLOSES, FX.key) : {};
  return fxModule({ ch: FX.careerHistory.concat([TOKYO_CH]), profile: { recentForm: rf },
    extra: { pp2ClosesOf: host.pp2ClosesOf, pp2CareerClose: host.pp2CareerClose } });
}
H.check('6 · a Tokyo 2026 row the shard does not reach: the ledger prints the closes-shard Pinnacle pair (1.18 / 5.48), not "—"', () => {
  const { I, p } = tokyoModule(true);
  I.state.key = p.key;
  try {
    const row = I.ledgerRows(p).find(r => r.m.date === '2026-10-01');
    assert(row, 'the Tokyo row is not on the ledger');
    // founder ruling 2026-10-17 (one price per match): a captured close keeps its own source name, 'pinnacle-capture' (the
    // Market edge shard's name for it), so the profile's hover is the one every surface prints
    assert.deepStrictEqual([row.price, row.oppPrice, row.book], [1.182, 5.48, 'pinnacle-capture'], 'ledger ' + JSON.stringify([row.price, row.oppPrice, row.book]));
    const cells = I.ledgerRowHtml(row).split('<span').slice(-2).map(c => T('<span' + c).trim());
    assert.deepStrictEqual(cells, ['1.18', '5.48']);
    // display only: the row carries no P&L, so no yield, unit or Derived-lines role moves
    const sp = I.calSpine(p).find(r => r.date === '2026-10-01');
    assert.strictEqual(sp.cents, null, 'the display price entered the P&L');
    assert.strictEqual(sp.priceBasis, 'closes');
    return 'H / A ' + cells.join(' / ') + ' (basis ' + sp.priceBasis + ', cents null)';
  } finally { I.state.key = null; }
});
H.check('6 · the closes shard not landed (bridge answers null): the row stays unpriced and nothing else moves', () => {
  const a = tokyoModule(false), b = tokyoModule(true);
  const ra = a.I.ledgerRows(a.p).find(r => r.m.date === '2026-10-01');
  assert.strictEqual(ra.price, null);
  // every shard-priced row is untouched by the bridge
  const pa = a.I.calSpine(a.p).filter(r => r.priceBasis === 'close').map(r => r.date + r.price);
  const pb = b.I.calSpine(b.p).filter(r => r.priceBasis === 'close').map(r => r.date + r.price);
  assert.deepStrictEqual(pb, pa);
  return pa.length + ' shard-priced rows identical with and without the bridge';
});

H.check('owner 2026-12-16 · a player with NO closes shard (404, J. Thompson): the bridge still prices a row the Database join holds', () => {
  // Adelaide 2 2023 Q v M. Ymer: the Database row holds 2.25 / 1.68; match-closes/207.json does not exist (fhParseCloses(null) = null)
  const X = { year: '2023', surface: 'hard', level: 'atp', date: '2023-01-09', tournament: 'Adelaide 2', round: 'Qualifying',
    opponent: 'M. Ymer', result: '0 - 2', won: false, src: 'fixtures' };
  global.sfDbPxRows = (k, n, q) => { const out = q.map(r => (r.opp === 'M. Ymer' && r.date === '2023-01-09'
    ? { price: 2.25, oppPrice: 1.68, book: 'P', src: 'hist' } : null)); out.why = q.map(() => null); return out; };
  try {
    const host = hostBridge(null, '207');
    assert.notStrictEqual(host.pp2ClosesOf('207'), null, 'an answered, absent shard reads as answered (empty), not as pending');
    const c = host.pp2CareerClose('207', X);
    assert(c && c.price === 2.25 && c.oppPrice === 1.68, 'the Database price, not a dash: ' + JSON.stringify(c));
    assert.strictEqual(host.pp2ClosesOf('999'), null, 'a shard never requested stays pending (null)');
  } finally { delete global.sfDbPxRows; }
});

H.check('owner 2026-12-16 · an UNDATED row (Bergs · US Open 2022 Q v Z. Zhang): the season search takes the one match the Database holds, never a held date, never a guess between two', () => {
  const a = DASH_SRC.indexOf('const _pp2DbYearMemo'), b = DASH_SRC.indexOf('\n};\n', DASH_SRC.indexOf('window.pp2DbPriceOf = ', a)) + 3;
  assert(a > 0 && b > a, 'the dashboard defines pp2DbPriceOf');
  const run = (db) => {
    const w = {};
    // the join reads a match within 14 days of the asked date, checking round and result
    const sfDbPxRows = (k, n, q) => q.map((v) => { const t = Date.parse(v.date);
      const hit = db.find((d) => d.opp === v.opp && d.round === v.round && d.won === v.won && Math.abs(Date.parse(d.date) - t) <= 14 * 864e5);
      return hit ? { price: hit.price, oppPrice: hit.oppPrice, book: 'P', src: 'hist' } : null; });
    // eslint-disable-next-line no-new-func
    new Function('window', 'sfDbPxRows', 'pp2BookName', '_sfDbJoinSt', '_sfDbJoin', DASH_SRC.slice(a, b))(w, sfDbPxRows, () => 'pinnacle-history', 'ready', {});
    return w.pp2DbPriceOf;
  };
  const Q = { year: 2022, round: 'Q', won: false, opp: 'Z. Zhang' };
  const f1 = run([{ opp: 'Z. Zhang', round: 'Q', won: false, date: '2022-08-24', price: 2.16, oppPrice: 1.72 }]);
  const one = f1('1', 'Z. Bergs', Q);
  assert(one && one.price === 2.16 && one.oppPrice === 1.72, 'the one match: ' + JSON.stringify(one));
  assert.strictEqual(f1('1', 'Z. Bergs', Object.assign({}, Q, { won: true })), null, 'another result: no price');
  assert.strictEqual(f1('1', 'Z. Bergs', Object.assign({}, Q, { round: 'R32' })), null, 'another round: no price');
  const two = [{ opp: 'Z. Zhang', round: 'Q', won: false, date: '2022-03-01', price: 1.5, oppPrice: 2.6 },
    { opp: 'Z. Zhang', round: 'Q', won: false, date: '2022-08-24', price: 2.16, oppPrice: 1.72 }];
  assert.strictEqual(run(two)('1', 'Z. Bergs', Q), null, 'two meetings that season: no guess');
  const held = run(two)('1', 'Z. Bergs', Object.assign({}, Q, { taken: ['2022-03-01'] }));
  assert(held && held.price === 2.16, 'the meeting the profile already dates is left out: ' + JSON.stringify(held));
});

H.done();
}
main();
