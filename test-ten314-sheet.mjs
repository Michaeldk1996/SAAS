// TEN-314 (TEN-312 Phase 1, founder 2026-09-28): ONE match stats sheet. fhOpenSheet (Form / H2H / Market edge) and
// the Match Stats tab's old buildMatchStatsSheet path are one component; every match row, dot and cell on every tab
// opens it; the design's Key stats scope is the one it opens on; a match without a box score still opens it, header
// wired, every stat a dash and "Match stats not available for this match" (10.5px, faint) under it.
// Every check names the mutation that turns it red; tools/test-ten314-mutants.js applies each one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(process.env.TEN314_HTML || join(HERE, 'bsp-consult-dashboard.html'), 'utf8');
// TEN-327: the sheet's Serve / Return ratings come from the shared helper the page loads by <script src>.
const HOUSE_RATINGS_SRC = readFileSync(join(HERE, 'house-ratings.js'), 'utf8');
function slice(name) {
  let start = html.indexOf(`\nfunction ${name}(`);
  if (start < 0) start = html.indexOf(`\nasync function ${name}(`);
  assert.ok(start > 0, `${name} not found`);
  let d = 0, i = html.indexOf('{', start);
  for (; i < html.length; i++) { if (html[i] === '{') d++; else if (html[i] === '}' && --d === 0) break; }
  return html.slice(start, i + 1);
}
// Match analysis rebuild 2026-11-23: the tab renderers live in match-analysis-v2.js (inside its IIFE, 2-space indent).
const v2 = readFileSync(process.env.TEN314_V2 || join(HERE, 'match-analysis-v2.js'), 'utf8');
function slice2(name) {
  const start = v2.indexOf(`\n  function ${name}(`);
  assert.ok(start > 0, `${name} not found in match-analysis-v2.js`);
  let d = 0, i = v2.indexOf('{', start);
  for (; i < v2.length; i++) { if (v2[i] === '{') d++; else if (v2[i] === '}' && --d === 0) break; }
  return v2.slice(start, i + 1);
}
function sliceBlock() {
  const a = html.indexOf('/* =====================================================================\n   TEN-263 ');
  const b = html.indexOf('/* ---------- TOURNAMENT SUB-TAB ---------- */');
  assert.ok(a > 0 && b > a, 'TEN-263 block not found');
  return html.slice(a, b);
}
const S = new Function(`
  const document = { addEventListener(){}, getElementById(){ return null; }, querySelector(){ return null; },
    head: { appendChild(){} }, createElement(){ return { set textContent(v){} }; } };
  const playerProfiles = {};
  function aAvatarHtml(name, key){ return '<AV ' + name + '|' + key + '>'; }
  function formPanelHtml(){ return ''; } function ensureFormRows(m){ return Promise.resolve(m); } function loadCareerHistory(){ return Promise.resolve([]); }
  const HouseRatings = (function(){ const window = {}; ${HOUSE_RATINGS_SRC}; return window.HouseRatings; })();
  ${['escapeHtml', 'surnameFirstName', 'psShortName', 'formIni', 'ppCleanTournamentName', 'h2hRoundLabel', 'maRoundName', 'maRoundOf', 'eventKeyOfMatch'].map(slice).join('\n')}
  ${sliceBlock()}
  return { fhSheetModel, fhSheetKeyModel, fhSheetKeyHtml, fhSheetStatsHtml, fhSheetHeadHtml, fhSheetTabs, MA_SHEET_NA, fhSheetRowMa2 };
`)();
const SIDE = (o = {}) => Object.assign({
  'Service:Aces': 5, 'Service:Double Faults': 1, 'Points:Winners': 28, 'Points:Unforced errors': 18,
  raw: { 'Service:1st serve points won': { won: 35, total: 46 }, 'Service:2nd serve points won': { won: 15, total: 30 },
    'Service:Break Points Saved': { won: 4, total: 4 }, 'Return:1st return points won': { won: 12, total: 43 },
    'Return:2nd return points won': { won: 15, total: 27 }, 'Return:Break Points Converted': { won: 2, total: 3 },
    'Points:Service Points Won': { won: 50, total: 76 }, 'Points:Return Points Won': { won: 27, total: 70 },
    'Points:Total Points Won': { won: 77, total: 146 }, 'Games:Service games won': { won: 10, total: 10 },
    'Games:Return games won': { won: 2, total: 10 } } }, o);

// Mutation: drop a Key stats row, or compute Winners / total points over the player's OWN points won (77) instead of
// the match's total points (146).
test('Key stats = the design keySection: six rows, each ratio with its counts, values from the Match model', () => {
  const K = S.fhSheetKeyModel({ own: SIDE(), opp: SIDE({ 'Points:Winners': 20, 'Points:Unforced errors': 25 }) });
  assert.deepEqual(K.map(r => r.label), ['Dominance ratio', 'Serve rating', 'Return rating', 'Winners / total points',
    'Unforced errors / total points', 'Winners / unforced errors']);
  const M = S.fhSheetModel({ own: SIDE(), opp: SIDE() });
  assert.equal(K[0].a.txt, M.dr[0].txt, 'DR is the Match scope\'s DR');
  assert.equal(K[1].a.txt, M.sections[0].rows[0].a.txt, 'Serve rating is the Match scope\'s');
  assert.equal(K[3].a.txt, (28 / 146).toFixed(2)); assert.equal(K[3].a.sub, '(28/146)');
  assert.equal(K[4].b.txt, (25 / 146).toFixed(2));
  assert.equal(K[5].a.txt, (28 / 18).toFixed(2)); assert.equal(K[5].a.sub, '(28/18)');
});

// Mutation: fhSheetStatsHtml returns the old message-only empty state (no sections), or the note is dropped.
test('no box score: the sections still draw, every stat a dash, with the 10.5px label-grey note', () => {
  for (const h of [S.fhSheetStatsHtml(null, 'x'), S.fhSheetKeyHtml(null)]) {
    assert.ok(h.includes(S.MA_SHEET_NA), 'the note');
    assert.match(h, /class="ma-sheet-na" style="font-size:10\.5px; color:var\(--text-label\);/);   // TEN-376: three greys; the faint grey is --text-label
  }
  const full = S.fhSheetStatsHtml(null, 'x');
  assert.ok(/>Service</.test(full) && />Return</.test(full) && />Points won</.test(full), 'every section drawn');
  assert.ok(!/\d+\.\d%/.test(full), 'no figure anywhere');
  assert.equal(S.MA_SHEET_NA, 'Match stats not available for this match');
  assert.ok(!S.fhSheetStatsHtml({ own: SIDE(), opp: SIDE() }).includes(S.MA_SHEET_NA), 'a match with stats carries no note');
});

// Mutation: fhSheetInit opens on 'match' again (the design opens on Key stats), or the Key stats tab is dropped.
test('the sheet opens on Key stats (DF mkSheet default), tabs Match · Key stats · Set n · Point by point', () => {
  assert.match(slice('fhSheetInit'), /\n    scope: 'key',/);
  const tabs = S.fhSheetTabs({ scope: 'key', nSets: 2, sets: { 1: {}, 2: {} }, hasPbp: true, slot: 'tab' });
  assert.deepEqual(tabs.map(t => t.label), ['Match', 'Key stats', 'Set 1', 'Set 2', 'Point by point']);
  assert.ok(tabs.every(t => t.onclick.endsWith(",'tab')")), 'every tab drives its own slot (pop-up and inline tab never cross)');
});

// Mutation: fhSheetHeadHtml back to initials-in-rings (D5), or the inline tab keeps the ✕ / set chips.
test('header: D5 avatars in the 56px ring; the inline copy (Match Stats tab) has no ✕ and no set chips', () => {
  const e = { aName: 'J. Sinner', aKey: 7, bName: 'C. Alcaraz', bKey: 8 };
  const r = { sets: [[6, 4], [4, 6], [7, 6]], pS: 2, oS: 1, won: true, price: 1.54, oppPrice: 2.62, tourn: 'Washington', surface: 'Hard', round: 'QF', date: '2026-07-20' };
  const pop = S.fhSheetHeadHtml(e, r), tab = S.fhSheetHeadHtml(e, r, { inline: true });
  assert.ok(pop.includes('<span class="fh-av"><AV J. Sinner|7></span>') && pop.includes('<AV C. Alcaraz|8>'));
  assert.ok(pop.includes('fhCloseSheet()') && />7-6</.test(pop));
  assert.ok(!tab.includes('fhCloseSheet()') && !/>7-6</.test(tab));
  assert.ok(tab.includes('SINNER WON') || /won 6-4 4-6 7-6/i.test(tab), 'the result pill');
  // TEN-380 (step 3 reference): the avatar is neutral, --selected + 1px --line, letter --text
  assert.match(html, /\.fh-av img, \.fh-av \.avatar-fallback\{ width:56px; height:56px; border-radius:50%; border:1px solid var\(--line\);[^}]*color:var\(--text\); background:var\(--selected\); \}/);
  // both price chips --card + --line, both --text; player B's name --text; the result pill Plex 10/700 on white 5% + --line
  assert.equal((pop.match(/class="fh-price" style="[^"]*color:var\(--text\); background:var\(--card\); border:1px solid var\(--line\);/g) || []).length, 2);
  assert.match(pop, /font-size:18px; font-weight:800; letter-spacing:-0\.015em; color:var\(--text\); text-align:right;">C\. Alcaraz</);
  assert.ok(!/var\(--text-soft\); text-align:right|var\(--edge-10\); border-radius:999px/.test(pop));
  assert.match(tab, /class="fh-result" style="font-family:'IBM Plex Mono',monospace; font-size:10px; font-weight:700; letter-spacing:0\.14em; text-transform:uppercase; color:var\(--text-soft\); background:color-mix\(in srgb, var\(--text\) 5%, transparent\); border:1px solid var\(--line\);/);
});

// Founder 2026-09-29: the header date is the design file's format exactly. DF mkSheet L4856 prints its SOURCE's date:
// a Form row DD.MM (P1 "Washington · Hard · R16 · 18.07"), every other list DD.MM.YY (Tournament L2609, Overview L3140,
// Market edge L3411, H2H L4481, Progression L4043, Playing style L3639), the Match Stats tab's inline copy the long date
// (README §4.3 "Jul 20, 2026"). Mutations: the ".yy" back on a Form sheet; the year dropped for another list; the inline
// copy back to DD.MM.YY.
test('header: the meta date follows the design per source (Form DD.MM · lists DD.MM.YY · Match Stats tab long)', () => {
  const r = { sets: [[6, 4], [6, 4]], pS: 2, oS: 0, won: true, price: 1.05, oppPrice: 10.53, tourn: 'Washington', surface: 'Hard', round: 'R16', date: '2026-07-18' };
  const meta = h => /class="fh-sheet-meta" style="font-family:'IBM Plex Mono',monospace; font-size:11px; letter-spacing:0\.06em; color:var\(--text-label\);">([^<]*)<\/span>/.exec(h)[1];   // TEN-380: the meta line is Plex 11 / 0.06em, sentence case (the step 3 reference)
  assert.equal(meta(S.fhSheetHeadHtml({ aName: 'J. Sinner', bName: 'T. Griekspoor', noYear: true }, r)), 'Washington · Hard · R16 · 18.07');
  assert.equal(meta(S.fhSheetHeadHtml({ aName: 'J. Sinner', bName: 'T. Griekspoor' }, r)), 'Washington · Hard · R16 · 18.07.26');
  assert.equal(meta(S.fhSheetHeadHtml({ aName: 'J. Sinner', bName: 'T. Griekspoor' }, r, { inline: true })), 'Washington · Hard · R16 · Jul 18, 2026');
  assert.match(html, /_fh\.sheetMap\[r\.mid\] = \{ r, aName: name, aKey: key, bName: r\.opp, bKey: r\.oppKey, noYear: true \}/, 'the Form list registers noYear');
});

// 2026-11-23 rebuild: the Match analysis sheet draws through fhSheetHeadMa2 / fhSheetRowMa2 (c4ea08163; the older head and
// row stay for the profile and the Head to Head page). The same rules on the Match analysis copy: the date per source,
// the sheet / tab header avatars through the one resolver, and no track under a row with no bar on either side.
// Mutations: the .yy back on a Form sheet / the year dropped / the inline copy back to DD.MM.YY (fhSheetHeadMa2); a
// number-only or dash row keeps its track (fhSheetRowMa2).
test('Match analysis sheet (ma2): the date per source, avatars through the one resolver, no track without a bar', () => {
  const r = { sets: [[6, 4], [6, 4]], pS: 2, oS: 0, won: true, price: 1.05, oppPrice: 10.53, tourn: 'Washington', surface: 'Hard', round: 'R16', date: '2026-07-18' };
  const meta = h => /class="fh-sheet-meta" title="([^"]*)"/.exec(h)[1];
  const H = (e, o) => S.fhSheetHeadHtml(Object.assign({ aName: 'J. Sinner', aKey: 7, bName: 'T. Griekspoor', bKey: 8 }, e), r, Object.assign({ ma2: true }, o));
  assert.equal(meta(H({ noYear: true })), 'Washington · Hard · R16 · 18.07');
  assert.equal(meta(H({})), 'Washington · Hard · R16 · 18.07.26');
  assert.equal(meta(H({}, { inline: true })), 'Washington · Hard · R16 · Jul 18, 2026');
  assert.ok(H({}).includes('<AV J. Sinner|7>') && H({}).includes('<AV T. Griekspoor|8>'), 'D5: aAvatarHtml, the one resolver');
  assert.ok(H({}).includes('fhCloseSheet()') && !H({}, { inline: true }).includes('fhCloseSheet()'), 'the inline copy has no close');
  const cell = v => ({ v, txt: v == null ? '—' : String(v), sub: '', title: '' });
  const halves = h => (h.match(/fh-shalf/g) || []).length;
  // owner 2026-12-06 (Match stats LOCKED): every row with a figure has a bar, Dominance ratio and W/UE included — a ratio
  // row draws its two track halves and its fills; bar ends are 1.5px (never a pill)
  const ratio = S.fhSheetRowMa2({ label: 'Dominance ratio', kind: 'ratio', a: cell(1.2), b: cell(0.9) }, 54, 40.5);
  assert.equal(halves(ratio), 2, 'ratio row: its track is drawn');
  assert.deepEqual([...ratio.matchAll(/class="fh-sbar" style="width:([\d.]+)%; background:([^;]+); border-radius:([^;]+);"/g)].map(x => x.slice(1)),
    [['54.0', 'var(--ma2-blue)', '1.5px 0 0 1.5px'], ['40.5', 'var(--ma2-text)', '0 1.5px 1.5px 0']], 'ratio row: both fills, A blue / B white, 1.5px outer ends');
  assert.ok(!/border-radius:(3px|999px)/.test(ratio), 'no bar end rounded more than 1.5px');
  assert.equal(halves(S.fhSheetRowMa2({ label: 'Dominance ratio', kind: 'ratio', a: cell(null), b: cell(null) }, null, null)), 0, 'a ratio row of two dashes: no track');
  assert.equal(halves(S.fhSheetRowMa2({ label: 'Winners / total points', kind: 'pct', a: cell(null), b: cell(null) }, null, null)), 0, 'both "—": no track');
  assert.equal(halves(S.fhSheetRowMa2({ label: 'Aces', kind: 'count', a: cell(0), b: cell(0) }, 0, 0)), 0, 'a real 0 | 0: no track');
  assert.equal(halves(S.fhSheetRowMa2({ label: 'Aces', kind: 'count', a: cell(0), b: cell(3) }, 0, 40)), 2, '0 | 3 keeps the track');
});

// Mutation: the Match Stats tab back to buildMatchStatsSheet for a completed match, or maMsSheetInit not called.
test('the Match Stats tab renders THE sheet inline for a finished match, filled from the match\'s own box score', () => {
  assert.match(slice('buildMatchStatsSection'), /if \(hasPointLog\) return maMsSheetHtml\(m\);/);
  // the tab paints THE sheet inline through buildMatchStatsSection + maMsSheetInit; since the PBP carry-over (2026-10-23) it
  // paints the carry-over view of m (pbpLiveView: m itself unless a just-finished match's live row supplies the result)
  assert.match(html, /  matchstats\(m\)\{[\s\S]{0,700}?const mv = pbpLiveView\(m\);\n    aPaint\('aSectionMatchStats', buildMatchStatsSection\(mv\)\); maMsSheetInit\(mv\);/);
  // ruling 5 (founder 2026-10-17): the header prices are the master's join (sfDbPxRows); the card close never stands in
  const mk = px => new Function('eventKeyOfMatch', 'h2hRoundLabel', 'maRoundName', 'maRoundOf', '_mcCardCloseOf', 'sfDbPxRows', `${slice('fhSurfName')}; ${slice('maMsSheetEntry')}; return maMsSheetEntry;`)(
    () => 99, x => x, x => x, m => m.tournamentRound, (m, w) => (w === 'p1' ? 9.99 : 9.99), px);
  const entry = mk(() => [{ price: 1.54, oppPrice: 2.62, book: 'P', src: 'td', srcLabel: 'Pinnacle close · Tennis-Data' }]);
  const none = mk(() => [null])({ p1: 'A', p1Key: 1, p2: 'B', p2Key: 2, tour: 'ATP X', finalScore: { sets: [{ p1: 6, p2: 4 }], p1Sets: 1, p2Sets: 0, winner: 'p1' } });
  assert.deepEqual([none.r.price, none.r.oppPrice], [null, null], 'no join row: a dash, never the card close');
  const E = entry({ p1: 'A', p1Key: 1, p2: 'B', p2Key: 2, tour: 'ATP X', finalScore: { sets: [{ p1: 6, p2: 4 }, { p1: 6, p2: 3 }], p1Sets: 2, p2Sets: 0, winner: 'p1' },
    matchStats: { p1: { 'Service:Aces': 3 }, p2: { 'Service:Aces': 9 } }, setStats: { 1: { p1: { a: 1 }, p2: { a: 2 } } } });
  assert.deepEqual(E.r.sets, [[6, 4], [6, 3]]); assert.equal(E.r.won, true); assert.equal(E.r.ek, '99');
  assert.deepEqual([E.r.price, E.r.oppPrice], [1.54, 2.62]);
  assert.deepEqual(E.r.inline.match, { own: { 'Service:Aces': 3 }, opp: { 'Service:Aces': 9 } }, 'p1 = A, oriented like the header');
  assert.deepEqual(Object.keys(E.r.inline.sets), ['1']);
});

// Mutation: put back meSheetOk (Market edge rows without stats on file stop opening), or drop the row opener from
// the Overview drill / Tournament / Playing-style rows.
// 2026-11-23 rebuild: the rows are drawn in match-analysis-v2.js (meRowHtml, maOvPopV2, trBox, psList) — re-pointed there;
// a walkover row (listed, never a match — founder 2026-10-22) carries no sheet.
test('every match row opens the sheet: Market edge and Tournament rows unconditionally; Overview and Playing style through maRowOnclick', () => {
  const me = slice2('meRowHtml');   // the Market edge band / line pop-up rows
  assert.ok(me.includes(`onclick="meOpenRow(\\'' + r.mid + '\\')"`) && !/meSheetOk|\? ' onclick/.test(me), 'every Market edge row opens');
  assert.ok(!html.includes('function meSheetOk(') && !v2.includes('meSheetOk'), 'the stats-on-file gate is gone');
  assert.match(slice('meOpenRow'), /fhOpenSheet\(/);
  // the Overview pop-up rows: each played match opens the sheet through ovOpenRow → fhOpenSheet
  assert.ok(slice2('maOvPopV2').includes(`onclick="ovOpenRow(\\'' + r.mid + '\\')"`));
  assert.match(slice('ovOpenRow'), /fhStateFor\(S\.m\)\.sheetMap\[mid\] = \{ r,[\s\S]*fhOpenSheet\(mid\);/);
  assert.ok(slice2('trBox').includes(`(r.wo ? '' : ' onclick="fhOpenSheet(\\'' + esc(r.mid) + '\\')"`), 'Tournament: every played row a registered sheet row');
  assert.match(slice2('psList'), /const click = wo \? '' : maRowOnclick\(\{ key, name/, 'Playing style meetings: the shared opener');
});

// The row opener over a fake history; `modalOpen` models #analysisModal.open.
function rowOpener(history, opts = {}) {
  const opened = [], map = {}; let modalOpen = opts.open !== false;
  const document = { getElementById: () => ({ classList: { contains: () => modalOpen } }) };
  const api = new Function('document', 'loadCareerHistory', 'fhLoadCloses', 'meRowFromCareer', 'fhFinishRow', 'fhNameKey', 'fhSafeId', 'fhStateFor', 'fhOpenSheet', '_aMref',
    `let _aM = _aMref; const _maRowReg = {}; let _maRowSeq = 0; ${slice('maRowOnclick')} ${slice('maSameOpp')} let _maRowReq = 0; ${slice('maOpenRowSheet')}
     return { maRowOnclick, maOpenRowSheet, setM: x => { _aM = x; } };`)(
    document, () => (opts.slow ? new Promise(r => setTimeout(() => r(history), 5)) : Promise.resolve(history)), () => Promise.resolve(null),
    (x) => ({ mid: 'career:' + x.eventKey, opp: x.opponent, oppKey: null }), r => { r.finished = true; },
    n => String(n || '').replace(/^[A-Z][-A-Za-z]*\.\s*/, '').toLowerCase().replace(/[^a-z]/g, ''), x => x,
    () => ({ sheetMap: map }), mid => opened.push(mid), { id: 'm' });
  const click = d => { const id = /maOpenRowSheet\('(mr\d+)', this\)/.exec(api.maRowOnclick(d))[1]; api.maOpenRowSheet(id); };
  return { click, opened, map, api, close: () => { modalOpen = false; } };
}
const tick = () => new Promise(r => setTimeout(r, 10));

// Mutation: maOpenRowSheet opens nothing when the career history has no matching row (the fallback dropped).
test('a row the career history cannot place still opens the sheet, headed from the row itself', async () => {
  const O = rowOpener([{ eventKey: 5, date: '2026-01-01', opponent: 'X' }]);
  O.click({ key: 1, name: 'A', ek: null, date: '2025-05-05', opp: 'Y', fallback: { won: true, sets: [[6, 1]] } }); await tick();
  assert.equal(O.opened.length, 1);
  const e = O.map[O.opened[0]];
  assert.ok(e && e.r.finished && e.r.opp === 'Y' && e.r.won === true && e.aName === 'A', 'fallback row, finished, headed from the row');
  O.click({ key: 1, name: 'A', ek: 5, opp: 'X' }); await tick();
  assert.equal(O.opened[1], 'career:5', 'a history row joined by event key goes through meRowFromCareer (prices, flags)');
});

// Mutation: the date join back to exact name keys (review 2026-09-28: 0 of Munar's 235 meetings joined), or it accepts
// one of two same-date candidates.
test('a Playing-style meeting (full names) joins its career-history row (short names) on the date — only when exactly one qualifies', async () => {
  const O = rowOpener([{ eventKey: 7, date: '2026-02-12', opponent: 'K. Khachanov' }, { eventKey: 8, date: '2026-03-01', opponent: 'A. Davidovich Fokina' },
    { eventKey: 9, date: '2026-04-04', opponent: 'J. Lehecka' }, { eventKey: 10, date: '2026-04-04', opponent: 'J. Lehecka' }]);
  O.click({ key: 1, name: 'A', date: '2026-02-12', opp: 'Karen Khachanov' }); await tick();
  O.click({ key: 1, name: 'A', date: '2026-03-01', opp: 'Alejandro Davidovich Fokina' }); await tick();
  O.click({ key: 1, name: 'A', date: '2026-04-04', opp: 'Jiri Lehecka', fallback: { won: false } }); await tick();
  assert.deepEqual(O.opened.slice(0, 2), ['career:7', 'career:8']);
  assert.ok(!String(O.opened[2]).startsWith('career:'), 'two candidates on one date: never a guess');
});

// Mutation: drop the `.open` / request-token guard (a late history fetch opens a sheet into a closed modal, which then
// shows over the next match — review 2026-09-28).
test('a late fetch opens nothing once the modal is closed, reopened, or a later row was clicked', async () => {
  const O = rowOpener([{ eventKey: 5, date: '2026-01-01', opponent: 'X' }], { slow: true });
  O.click({ key: 1, name: 'A', ek: 5, opp: 'X' }); O.close(); for (let i = 0; i < 6; i++) await tick();   // well past the 5 ms fetch
  assert.deepEqual(O.opened, [], 'closed');
  const P = rowOpener([{ eventKey: 5, date: '2026-01-01', opponent: 'X' }, { eventKey: 6, date: '2026-01-02', opponent: 'Y' }], { slow: true });
  P.click({ key: 1, name: 'A', ek: 5, opp: 'X' }); P.click({ key: 1, name: 'A', ek: 6, opp: 'Y' });
  // wait on the outcome, not a fixed 10 ms: under the CI suite's load the 5 ms fake fetch can land later (flaked 2026-09-29)
  for (let i = 0; i < 100 && !P.opened.length; i++) await tick();
  await tick(); await tick();   // and give the first (stale) request time to land too, so it could only fail by opening
  assert.deepEqual(P.opened, ['career:6'], 'only the last click opens');
  assert.match(slice('closeAnalysisModal'), /fhCloseSheet\(\)/);
  assert.match(slice('openAnalysisModal'), /fhCloseSheet\(\); _maMsSheet = null;/);
});

// Mutation: drop the Match-scope switch from printAnalysisReport (the report prints the six Key stats rows only).
test('Download report prints the Match Stats sheet\'s full box score, not its Key stats', () => {
  const p = slice('printAnalysisReport');
  assert.ok(p.indexOf("_maMsSheet.scope = 'match'; fhSheetRender('tab');") > p.indexOf('aBuildForReport()'), 'after the tabs are built');
});

// Mutation: put the footer line back.
test('the modal carries no footer line (founder 2026-09-28: no real data timestamp → nothing)', () => {
  assert.ok(!html.includes('All stats are updated live') && !html.includes('aanalysisfooter'));
});

// TEN-380 review item 5 (founder 2026-10-04): the modal names rounds in our words — 1/16-finals → R32, 1/8-finals → R16,
// 1/4 → Quarter-finals, 1/2 → Semi-finals — on the subtitle and the sheet. Ruling 11's "a number-only row (Dominance ratio,
// W/UE) draws no bar track" is superseded by the owner's Match stats lock (2026-12-06, CLAUDE.md "Match stats — LOCKED"):
// a ratio draws a bar on the fixed scale FH_RATIO_SCALE (2.00 = FH_BAR_CAP), so 1.00 fills 45% of its half and the length
// never depends on the opponent's figure. Mutations: the sheet back on h2hRoundLabel (provider words), or the ratio rows'
// track dropped again.
test('review item 5: rounds in our words on the subtitle and the sheet; a ratio row draws its bar on the fixed 2.00 scale', () => {
  const R = new Function(`${slice('h2hRoundLabel')}; ${slice('maRoundName')}; return maRoundName;`)();
  assert.deepEqual(['ATP Tokyo - 1/16-finals', '1/8-finals', 'ATP Tokyo - 1/4-finals', '1/2-finals', 'Final', '1/32-finals', 'Qualification'].map(R),
    ['R32', 'R16', 'Quarter-finals', 'Semi-finals', 'Final', 'R64', 'Qualification']);
  assert.match(slice('maMsSheetEntry'), /round: maRoundOf\(m\)/, 'the sheet');
  assert.match(slice('openAnalysisModal'), /const roundText = maRoundOf\(m\);/, 'the subtitle');
  // the page's own width rule and constants (never a stub: the stub is what hid the old "ratio = no bar" rule)
  const K = n => { const m = new RegExp(`\\nconst ${n} = ([^;]*);`).exec(html); assert.ok(m, `const ${n} on the page`); return m[0]; };
  const { row, width, CAP, SCALE } = new Function('FH_MONO', 'MA_GREY', 'FH_DASH', 'fhEsc', `${K('FH_BAR_CAP')}${K('FH_RATIO_SCALE')}
    ${slice('fhStatBarWidth')}; ${slice('fhSheetRowHtml')}; return { row: fhSheetRowHtml, width: fhStatBarWidth, CAP: FH_BAR_CAP, SCALE: FH_RATIO_SCALE };`)(
    'x', 'g', 'd', s => String(s));
  const cell = v => ({ v, txt: String(v), sub: '', title: '' });
  assert.deepEqual([CAP, SCALE], [90, 2], 'the ruled constants: a full bar is 2.00, capped at 90% of its half');
  assert.equal(width('ratio', 1, 0.2), 45, 'Dominance ratio 1.00 fills 45% of its half');
  assert.equal(width('ratio', 1, 5), 45, 'whatever the opponent\'s figure');
  assert.equal(width('ratio', 3.4, 1), 90, 'above 2.00 the bar stops at the cap');
  assert.equal(width('ratio', null, 1), null, 'a dash draws no bar');
  const ratio = row({ label: 'Dominance ratio', kind: 'ratio', a: cell(1.2), b: cell(0.9) });
  assert.equal((ratio.match(/fh-shalf/g) || []).length, 2, 'ratio row: its track is drawn');
  assert.deepEqual([...ratio.matchAll(/class="fh-sbar" style="height:6px; width:([\d.]+)%;/g)].map(x => x[1]), ['54.0', '40.5'], '1.20 → 54%, 0.90 → 40.5%');
  assert.deepEqual([...ratio.matchAll(/class="fh-shalf" style="[^"]*border-radius:([^;]+);/g)].map(x => x[1]), ['1.5px 0 0 1.5px', '0 1.5px 1.5px 0'], 'outer ends 1.5px');
  assert.equal((row({ label: 'Serve rating', kind: 'rating', k: 400, a: cell(250), b: cell(220) }).match(/fh-shalf/g) || []).length, 2, 'control: a bar row keeps its two track halves');
});

// Founder review 2 (TEN-380, 2026-10-04, ruling 11): a row where NEITHER side has a bar (both "—", counts only) draws no
// track — the empty line under the three dash rows is gone. One side with a bar keeps the track.
test('review 2: a row with no bar on either side draws no track; one bar keeps it', () => {
  const real = new Function('FH_MONO', 'MA_GREY', 'FH_DASH', 'fhEsc', 'FH_BAR_CAP', `${slice('fhStatBarWidth')}; ${slice('fhSheetRowHtml')}; return fhSheetRowHtml;`)(
    'x', 'g', 'd', s => String(s), 92);
  const dash = { v: null, txt: '—', sub: '', title: '' }, cell = v => ({ v, txt: v + '%', sub: '', title: '' });
  for (const label of ['Winners / total points', 'Unforced errors / total points'])
    assert.ok(!real({ label, kind: 'pct', a: dash, b: dash }).includes('fh-shalf'), label + ': both "—" → no track');
  assert.equal((real({ label: 'Net points won', kind: 'pct', a: cell(60), b: dash }).match(/fh-shalf/g) || []).length, 2, 'one side with a bar keeps both halves');
  const n0 = v => ({ v, txt: String(v), sub: '', title: '' });
  assert.ok(!real({ label: 'Aces', kind: 'count', k: 10, a: n0(0), b: n0(0) }).includes('fh-shalf'), 'a real 0 | 0 count: no fill → no track');
  assert.equal((real({ label: 'Aces', kind: 'count', k: 10, a: n0(0), b: n0(3) }).match(/fh-shalf/g) || []).length, 2, '0 | 3 keeps the track');
  assert.equal((real({ label: 'Net points won', kind: 'pct', a: cell(60), b: cell(55) }).match(/fh-sbar/g) || []).length, 2, 'control: two bars');
});
