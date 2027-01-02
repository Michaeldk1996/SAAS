#!/usr/bin/env node
// Founder 2026-10-31 (publish-and-qualifying): qualifying matches are carded on Today's Matches, labelled Q1 / Q2 (or
// "Qualifying" when the round is unknown) in the round slot, and filtered by their own chip "<Event> · Qualifying".
//
//  A. board-qualifying.js on REAL rows (tools/fixtures/board-qualifying/real.json: api-tennis get_fixtures for 24-25 and
//     31 Oct + the deployed draws.json): Basel / Vienna qualifying (flagged) -> Q1 / Q2; the 14 Paris rows of 31 Oct
//     (flag null, no round) -> qualifying, no round; the SFs and Almaty -> main draw.
//  B. the pipeline cards a flagged qualifying fixture (isCardableFixture) and builds the board fields.
//  C. the page helpers, sliced from the shipped dashboard and executed: the round label, the chip key / name, the
//     filter and the header count.
// Each group ends with mutants that must turn it red.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..');
const BQ = require(path.join(ROOT, 'board-qualifying.js'));
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/board-qualifying/real.json'), 'utf8'));
const TIER = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/points-at-risk/atp-tier-map-v1.json'), 'utf8'));
const HTML = fs.readFileSync(path.join(ROOT, 'bsp-consult-dashboard.html'), 'utf8');
const SRC = fs.readFileSync(path.join(ROOT, 'board-qualifying.js'), 'utf8');

let pass = 0, fail = 0;
const check = (name, fn) => { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ' :: ' + e.message); } };

function tally(bq) {
  const idx = bq.buildIndex(FX.draws, TIER), out = {};
  for (const f of FX.fixtures) {
    const r = bq.classify(f, idx);
    const k = `${f.tournament_name}|${f.event_date}|${r.qualifying}|${r.round || '-'}|${r.basis || '-'}`;
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}
function checkA(bq) {
  const t = tally(bq);
  assert.strictEqual(t['Basel|2026-10-24|true|Q1|flag'], 8, 'Basel 24 Oct: 8 Q1 ' + JSON.stringify(t));
  assert.strictEqual(t['Basel|2026-10-25|true|Q2|flag'], 4, 'Basel 25 Oct: 4 Q2');
  assert.strictEqual(t['Vienna|2026-10-24|true|Q1|flag'], 8, 'Vienna 24 Oct: 8 Q1');
  assert.strictEqual(t['Vienna|2026-10-25|true|Q2|flag'], 4, 'Vienna 25 Oct: 4 Q2');
  assert.strictEqual(t['Paris|2026-10-31|true|-|before-main-draw'], 14, 'Paris 31 Oct: 14 qualifying, no round ' + JSON.stringify(t));
  assert.strictEqual(t['Vienna|2026-10-31|false|-|-'], 2, 'the Vienna SFs stay main draw');
  assert.strictEqual(t['Basel|2026-10-31|false|-|-'], 2, 'the Basel SFs stay main draw');
  assert.strictEqual(t['Almaty|2026-10-24|false|-|-'], 2, 'Almaty (no sheet in the fixture) stays main draw');
  // a flagged row whose qualifying sheet is not posted: qualifying, round blank (never guessed)
  const noSheet = JSON.parse(JSON.stringify(FX.draws)); noSheet.tournaments['328'].qualifying = { status: 'not_posted' };
  const r = bq.classify(FX.fixtures.find(f => f.tournament_name === 'Basel' && /Semi-finals/.test(f.tournament_round || '') && f.event_qualification === 'True'), bq.buildIndex(noSheet, TIER));
  assert.strictEqual(r.qualifying, true); assert.strictEqual(r.round, null, 'no sheet depth -> no round');
}
console.log('A · board-qualifying.js on real rows');
check('Basel / Vienna Q1 / Q2 from the flag + the sheet depth; Paris 14 of 14 qualifying with no round; SFs main draw', () => checkA(BQ));
const load = src => { const m = { exports: {} }; new Function('module', 'globalThis', src)(m, {}); return m.exports; };
for (const [name, from, to] of [
  ['the date test dropped (a main-draw row before the start would also count)', "String(f.event_date) < String(draw.startDate)", 'true'],
  ['a main-draw entrant not refused', "if (a && b && !mk.has(a) && !mk.has(b)) basis = 'before-main-draw';", "basis = 'before-main-draw';"],
  ['a round guessed without the sheet depth', "const k = roundWord(f.tournament_round);", "const k = roundWord(f.tournament_round); if (k != null) return { qualifying: true, round: 'Q' + (2 - k), basis };"],
  ['the flag ignored', "const flag = f && f.event_qualification === 'True';", 'const flag = false;'],
]) {
  check('MUTANT caught: ' + name, () => {
    assert.ok(SRC.includes(from), 'anchor missing');
    const mut = load(SRC.replace(from, to));
    let red = false; try { checkA(mut); } catch (e) { red = true; }
    // the "date dropped" and "entrant not refused" mutants only bite on a main-draw row before the start: add one
    if (!red) {
      const idx = mut.buildIndex(FX.draws, TIER);
      const zv = mut.classify({ event_date: '2026-10-31', tournament_key: 1725, first_player_key: '1980', second_player_key: '2849', event_qualification: null }, idx);
      const late = mut.classify({ event_date: '2026-11-02', tournament_key: 1725, first_player_key: '9', second_player_key: '8', event_qualification: null }, idx);
      red = zv.qualifying || late.qualifying;
    }
    assert.ok(red, 'the mutant survived');
  });
}
check('a main-draw entrant before the start is NOT qualifying (Zverev 1980 v Musetti 2849, 31 Oct, Paris)', () => {
  const r = BQ.classify({ event_date: '2026-10-31', tournament_key: 1725, first_player_key: '1980', second_player_key: '2849', event_qualification: null }, BQ.buildIndex(FX.draws, TIER));
  assert.strictEqual(r.qualifying, false);
});
check('a fixture on the main-draw start is NOT qualifying by date (2 Nov, Paris)', () => {
  const r = BQ.classify({ event_date: '2026-11-02', tournament_key: 1725, first_player_key: '9', second_player_key: '8', event_qualification: null }, BQ.buildIndex(FX.draws, TIER));
  assert.strictEqual(r.qualifying, false);
});

console.log('B · the pipeline cards qualifying');
const P = require(path.join(ROOT, 'bsp-pipeline.js'));
const fx = o => Object.assign({ event_key: 1, event_status: '', event_live: '0', event_qualification: 'False', event_winner: null, first_player_key: 1, second_player_key: 2 }, o);
check('isCardableFixture: a flagged qualifying fixture is cardable', () => assert.strictEqual(P.isCardableFixture(fx({ event_qualification: 'True' })), true));
const PIPE = fs.readFileSync(path.join(ROOT, 'bsp-pipeline.js'), 'utf8');
check('both card builders carry boardQualifying / qualifyingRound / qualifyingBasis; `qualifying` stays the raw feed flag',
  () => { assert.strictEqual((PIPE.match(/\.\.\.boardQualFields\(fixture\),/g) || []).length, 2); assert.strictEqual((PIPE.match(/qualifying: fixture\.event_qualification === 'True',   \/\/ founder ruling 2026-10-18/g) || []).length, 2); });

console.log('C · the page');
function fn(name, html = HTML) {
  const HTML_ = html;
  const at = HTML_.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, 'function ' + name);
  const nl = HTML_.indexOf('\n', at + 1), line = HTML_.slice(at + 1, nl);
  if (/\}\s*$/.test(line) && (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length) return line;
  let d = 0, i = HTML_.indexOf('{', at);
  for (; i < HTML_.length; i++) { if (HTML_[i] === '{') d++; else if (HTML_[i] === '}' && --d === 0) break; }
  return HTML_.slice(at + 1, i + 1);
}
const constLine = (n, html = HTML) => { const m = html.match(new RegExp('\\nconst ' + n + ' = [^\\n]*')); assert.ok(m, n); return m[0]; };
const page = (html) => new Function(`
  const sfEventName = t => ({ 'ATP Paris': 'Paris Masters', 'ATP Vienna': 'Vienna Open' })[t] || t;
  const roundBadgeText = r => (/semi-finals/i.test(r || '') ? 'SF' : r ? 'R' : '');
  ${constLine('MX_QUAL_SUFFIX', html)} ${['mxEventName', 'mxIsQual', 'mxRoundLabel', 'mxTourKey', 'mxTourKeyName'].map(n => fn(n, html)).join('\n')}
  return { mxRoundLabel, mxTourKey, mxTourKeyName };`)();
const board = [
  { tour: 'ATP Paris', boardQualifying: true, qualifyingRound: null, tournamentRound: null },
  { tour: 'ATP Paris', boardQualifying: true, qualifyingRound: 'Q2', tournamentRound: 'ATP Paris - Final' },
  { tour: 'ATP Vienna', boardQualifying: false, tournamentRound: 'ATP Vienna - Semi-finals' },
  { tour: 'ATP Vienna', qualifying: true, tournamentRound: 'ATP Vienna - Semi-finals' },   // a board built before the field
];
function checkC(api) {
  assert.deepStrictEqual(board.map(api.mxRoundLabel), ['Qualifying', 'Q2', 'SF', 'Qualifying'], 'round label');
  const keys = [...new Set(board.map(api.mxTourKey))];
  assert.deepStrictEqual(keys.map(api.mxTourKeyName), ['Paris Masters · Qualifying', 'Vienna Open', 'Vienna Open · Qualifying'], 'chips');
  const only = new Set(['ATP Paris · Qualifying']);
  assert.strictEqual(board.filter(m => only.has(api.mxTourKey(m))).length, 2, 'the qualifying chip shows only its cards');
  assert.strictEqual(new Set(board.map(api.mxTourKey)).size, 3, 'header Tournaments = distinct chips');
}
check('label Qualifying / Q2 / SF; chips "Paris Masters · Qualifying" beside the main draw; the chip filters; count = chips', () => checkC(page(HTML)));
check('the shipped page reads the label, chip key and count through these helpers', () => {
  assert.ok(HTML.includes('const roundBadge = mxRoundLabel(m);'));
  assert.ok(HTML.includes('if (state.tournaments.size && !state.tournaments.has(mxTourKey(m))) return false;'));
  assert.ok(HTML.includes('const tours = new Set(shown.map(mxTourKey).filter(Boolean)).size;'));
  assert.ok(HTML.includes('.map(mxTourKey).filter(Boolean)'));
});
check('MUTANT caught: qualifying cards share the main-draw chip', () => {
  const mut = HTML.replace("function mxTourKey(m){ return m && m.tour ? m.tour + (mxIsQual(m) ? MX_QUAL_SUFFIX : '') : ''; }", "function mxTourKey(m){ return m && m.tour ? m.tour : ''; }");
  assert.notStrictEqual(mut, HTML); assert.throws(() => checkC(page(mut)));
});
check('MUTANT caught: the round slot keeps the feed word ("SF") on a qualifying card', () => {
  const mut = HTML.replace("function mxRoundLabel(m){ return mxIsQual(m) ? (m.qualifyingRound || 'Qualifying') : (roundBadgeText(m && m.tournamentRound) || ''); }", "function mxRoundLabel(m){ return roundBadgeText(m && m.tournamentRound) || ''; }");
  assert.notStrictEqual(mut, HTML); assert.throws(() => checkC(page(mut)));
});

// Founder 2027-01-02: the Match analysis header + match-stats sheet (maRoundOf), the Tournament tab's Round cell
// (trRoundWords), Progression (pgModel) and Live (roundOf) name a qualifying match as qualifying — Brisbane qualifying
// read "Semi-finals" / "Road to the semi-final" on all four (the feed's word for a qualifying round).
const modal = (html) => new Function(`
  const roundBadgeText = r => (/semi-finals/i.test(r || '') ? 'SF' : r ? 'R' : '');
  const maRoundName = r => String(r || '').split(' - ').pop();
  const TR_RESULT = {}, psRoundAbbr = r => r;
  const has = () => true;
  ${['mxIsQual', 'mxRoundLabel', 'maRoundOf', 'trRoundWords'].map(n => fn(n, html)).join('\n')}
  ${(html.match(/\n  (function roundOf\(f\) \{[^\n]*)/) || [])[1] || 'function roundOf(){ throw new Error("roundOf not found"); }'}
  return { maRoundOf, trRoundWords, roundOf };`)();
function checkC2(html) {
  const api = modal(html);
  const q = { tour: 'ATP Brisbane', boardQualifying: true, qualifyingRound: null, tournamentRound: 'ATP Brisbane - Semi-finals' };
  const q2 = Object.assign({}, q, { qualifyingRound: 'Q2', tournamentRound: 'ATP Brisbane - Final' });
  const main = { tour: 'ATP Brisbane', boardQualifying: false, tournamentRound: 'ATP Brisbane - Semi-finals' };
  assert.deepStrictEqual([q, q2, main].map(api.maRoundOf), ['Qualifying', 'Q2', 'Semi-finals'], 'modal header / sheet');
  assert.deepStrictEqual([q, q2, main].map(api.trRoundWords), ['Qualifying', 'Q2', 'Semi-finals'], 'Tournament tab Round');
  assert.strictEqual(api.roundOf({ tournament_round: 'ATP Brisbane - Semi-finals', event_qualification: 'True' }), 'Qualifying', 'Live card');
  assert.strictEqual(api.roundOf({ tournament_round: 'ATP Brisbane - Semi-finals', event_qualification: 'False' }), 'Semi-finals', 'Live main-draw control');
  assert.ok(html.includes('round: maRoundOf(m), date: m.date,') && html.includes('const roundText = maRoundOf(m);'), 'the header and the sheet read maRoundOf');
  assert.ok(/let fi = \(typeof mxIsQual === 'function' && mxIsQual\(m\)\) \? -1 : pgRoundIdx\(m\.tournamentRound\);/.test(html), 'Progression: a qualifying round is no main-draw round');
}
check('a qualifying match reads Qualifying / Q2 in the modal header, the sheet, the Tournament tab and Live; main draw keeps its round', () => checkC2(HTML));
for (const [name, from, to] of [
  ['the modal header keeps the feed word', "function maRoundOf(m){ return (m && typeof mxIsQual === 'function' && mxIsQual(m)) ? mxRoundLabel(m) : maRoundName(m && m.tournamentRound); }", "function maRoundOf(m){ return maRoundName(m && m.tournamentRound); }"],
  ['the Tournament tab keeps the feed word', "  if (typeof mxIsQual === 'function' && mxIsQual(m)) return mxRoundLabel(m);", ''],
  ['Live keeps the feed word', "if (String(f.event_qualification) === 'True') return 'Qualifying';", ''],
  ['Progression treats qualifying as a main-draw round', "(typeof mxIsQual === 'function' && mxIsQual(m)) ? -1 : pgRoundIdx(m.tournamentRound)", 'pgRoundIdx(m.tournamentRound)'],
]) check('MUTANT caught: ' + name, () => { const mut = HTML.replace(from, to); assert.notStrictEqual(mut, HTML); assert.throws(() => checkC2(mut)); });

// Founder 2026-10-31 ("Yes, card them"): a FINISHED qualifying match is a Completed card too. The Completed builder's
// filter is evaluated as shipped on a flagged, finished Paris qualifier (Carreno-Busta v Bellucci, 12176007) and a
// main-draw control; the Upsets tile names the round through the same label as the card.
const pastFilter = (pipe) => {
  const m = pipe.match(/const finishedPastFixtures = pastFixtures\.filter\((f =>[\s\S]*?)\n  \);/);
  assert.ok(m, 'finishedPastFixtures filter not found');
  return new Function('RECORD_STATUSES', 'isInterruptedFixture', 'isUnplayedFinishedFixture', 'return (' + m[1] + ');')(
    ['Finished', 'Retired', 'Walk Over'], f => /interrupt|suspend/i.test(f.event_status || ''), P.isUnplayedFinishedFixture);
};
const finishedQual = fx({ event_key: 12176007, event_status: 'Finished', event_qualification: 'True', event_winner: 'First Player',
  event_final_result: '2 - 0', scores: [{ score_first: '6', score_second: '4', score_set: '1' }, { score_first: '6', score_second: '3', score_set: '2' }] });
const finishedMain = Object.assign({}, finishedQual, { event_key: 2, event_qualification: 'False' });
function checkD(pipe) {
  const keep = pastFilter(pipe);
  assert.strictEqual(keep(finishedMain), true, 'main-draw control');
  assert.strictEqual(keep(finishedQual), true, 'a finished qualifier is dropped from Completed');
  assert.ok(!/const unplayed = pastFixtures\.filter\([^\n]*event_qualification/.test(pipe), 'the unplayed log still skips qualifying');
}
check('Completed: a finished qualifying match is carded (flag True, Finished), the main-draw control too', () => checkD(PIPE));
check('MUTANT caught: the Completed builder skips qualifying again', () => {
  const mut = PIPE.replace("    (RECORD_STATUSES.includes(f.event_status) || isInterruptedFixture(f))\n", "    (RECORD_STATUSES.includes(f.event_status) || isInterruptedFixture(f))\n    && f.event_qualification !== 'True'\n");
  assert.notStrictEqual(mut, PIPE); assert.throws(() => checkD(mut));
});
check('the Completed Upsets tile names the round through mxRoundLabel, never the feed word', () => {
  assert.ok(HTML.includes('[mxEventName(u0.m.tour), mxRoundLabel(u0.m)]'));
  assert.ok(!HTML.includes('roundBadgeText(u0.m.tournamentRound)'));
});

// Founder 2026-11-01: the Stennisfy Model page (edgeRoundCode) and the profile's Next match (pp2NextMatchFor) name a
// qualifying round through the card's label, never the feed word ("Semi-finals" on the Paris qualifiers of 31 Oct).
const fnSrc = (n, html = HTML) => { const m = html.match(new RegExp('\\nfunction ' + n + '\\([^\\n]*')); assert.ok(m, n); return m[0]; };
const edge = (html) => new Function(`${constLine('MX_QUAL_SUFFIX', html)}
  function roundBadgeText(r){ return /Semi-finals/.test(r || '') ? 'SF' : /32-finals/.test(r || '') ? 'R64' : null; }
  ${fnSrc('mxIsQual', html)} ${fnSrc('mxRoundLabel', html)} ${fnSrc('edgeRoundCode', html)}
  return edgeRoundCode;`)();
function checkE(html) {
  const er = edge(html);
  assert.strictEqual(er({ tournamentRound: 'ATP Paris - Semi-finals', boardQualifying: true, qualifyingRound: null }, null), 'Qualifying');
  assert.strictEqual(er({ tournamentRound: 'ATP Paris - Semi-finals', boardQualifying: true, qualifyingRound: 'Q2' }, null), 'Q2');
  assert.strictEqual(er({ tournamentRound: 'ATP Paris - 1/32-finals', boardQualifying: false }, null), 'R64');
  assert.ok(html.includes('const rd = mxRoundLabel(m) || null;'), 'pp2NextMatchFor reads the card label');
}
check('Model page + Next match: a qualifier reads Qualifying / Q2, a main-draw match its round badge', () => checkE(HTML));
check('MUTANT caught: the Model page prints the feed word on a qualifier', () => {
  const mut = HTML.replace("function edgeRoundCode(m, e){ if (mxIsQual(m)) return mxRoundLabel(m); return", "function edgeRoundCode(m, e){ return");
  assert.notStrictEqual(mut, HTML); assert.throws(() => checkE(mut));
});

console.log(`\nboard-qualifying: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
