// TEN-402 round 2, builder N (founder card 7bc622d5, 2026-10-09: "Yes — rename the Tournaments page too (follow-up
// commit)"). The Tournaments page prints the ONE event name sfEventName prints on Head to Head, Match analysis and every
// sheet; the registry key (the city) stays the data key. Every check EXECUTES the shipped code sliced out of
// bsp-consult-dashboard.html (TEN402_HTML overrides it for tools/test-ten402-r2n-mutants.js); TournamentIdentity is the
// real tournament-identity.js. Each rule carries a control so a pass cannot be vacuous.
//
// The rule, as a test someone can apply: pick any event on the Tournaments page (rail row, hero title, Compare all row,
// What players say / ROI overlay title, Reports picker chip + monogram, match-stats sheet header, an ATP-tour Entry list
// row, the H2H suggestion chip). The words printed are sfEventName(key) — plus " · {city}" only when two registry events
// share that name (Montreal / Toronto). Search finds it by that name AND by the city. Every number is unchanged.
//
// Run: node --test test-ten402-r2n.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(process.env.TEN402_HTML || join(HERE, 'bsp-consult-dashboard.html'), 'utf8');
// Match analysis rebuild (2026-11-23): the modal's tab renderers live in match-analysis-v2.js (TEN402_MA2 = a mutated copy)
const MA2 = readFileSync(process.env.TEN402_MA2 || join(HERE, 'match-analysis-v2.js'), 'utf8');
const ma2Fn = name => { const a = MA2.indexOf(`\n  function ${name}(`) + 1; assert.ok(a > 0, name); let d = 0, i = MA2.indexOf('{', a); for (; i < MA2.length; i++) { if (MA2[i] === '{') d++; else if (MA2[i] === '}' && --d === 0) break; } return MA2.slice(a, i + 1); };
const TI = createRequire(import.meta.url)(join(HERE, 'tournament-identity.js'));

function sliceFrom(start, label) {
  assert.ok(start >= 0, `${label} not found`);
  let depth = 0, i = html.indexOf('{', start);
  const open = i;
  for (; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}') { depth--; if (depth === 0) break; }
  }
  assert.ok(i > open, `${label} braces did not balance`);
  return html.slice(start, i + 1);
}
const fnSrc = name => sliceFrom(html.indexOf(`\nfunction ${name}(`) + 1, name);
const innerFn = name => sliceFrom(html.indexOf(`\n  function ${name}(`) + 1, name);   // a function inside window.EntryListsTab
const objSrc = name => sliceFrom(html.indexOf(`\nconst ${name} = {`) + 1, name) + ';';
const arrSrc = name => { const a = html.indexOf(`\nconst ${name} = [`) + 1; assert.ok(a > 0, name); return html.slice(a, html.indexOf('\n];', a) + 3); };
const lineSrc = start => { const a = html.indexOf('\n' + start) + 1; assert.ok(a > 0, start); return html.slice(a, html.indexOf('\n', a)); };
// The block of the r2 helpers: the suffix constant through tourxEventSearchText.
const helperSrc = () => {
  const a = html.indexOf('\nconst TOURX_EVENT_CITY_SUFFIX') + 1;
  assert.ok(a > 0, 'TOURX_EVENT_CITY_SUFFIX not found');
  const b = sliceFrom(html.indexOf('\nfunction tourxEventSearchText(') + 1, 'tourxEventSearchText');
  return html.slice(a, html.indexOf(b) + b.length);
};

// The registry, the one-name table and the page helpers, as shipped.
const BASE = [arrSrc('TOURNAMENT_CATALOG'), objSrc('COURT_CONDITIONS'), fnSrc('courtSpeedCategory'), fnSrc('tourxConditionRegistry'), fnSrc('tourxOverviewEvents'),
  objSrc('SF_EVENT_NAMES'), objSrc('SF_EVENT_ALIAS'), objSrc('SF_EVENT_LITERAL'), 'let _sfEventIx = null;', fnSrc('ppCleanTournamentName'), fnSrc('fhTournClean'),
  fnSrc('sfEventKey'), fnSrc('sfEventName'), helperSrc()].join('\n');
const make = (extra, ret, env) => new Function('window', ...Object.keys(env || {}), BASE + '\n' + (extra || '') + '\nreturn ' + ret + ';')({ TournamentIdentity: TI }, ...Object.values(env || {}));
const P = make('', '{ tourxEventName, tourxEventSearchText, sfEventName, sfEventKey, reg: tourxConditionRegistry(), SF_EVENT_NAMES }');

// ── 1 · the printed name ─────────────────────────────────────────────────────────────────────────────────────────────
test('r2.1 every registry event prints sfEventName\'s name — the founder\'s list, an ATP 250 keeps its key', () => {
  const want = { Turin: 'ATP Finals', Cincinnati: 'Cincinnati Open', Beijing: 'China Open', 'Monte Carlo': 'Monte-Carlo Masters', Shanghai: 'Shanghai Masters',
    Tokyo: 'Japan Open', Vienna: 'Vienna Open', Basel: 'Swiss Indoors', Rome: 'Italian Open', London: "Queen's Club Championships", Hamburg: 'Hamburg Open',
    'Roland Garros': 'Roland Garros', Wimbledon: 'Wimbledon', Antwerp: 'Antwerp', Chengdu: 'Chengdu', Doha: 'Doha',
    Montreal: 'Canadian Open · Montreal', Toronto: 'Canadian Open · Toronto' };
  for (const [k, v] of Object.entries(want)) assert.equal(P.tourxEventName(k), v, k);
  // the ONE name site-wide: on every registry event the page's name starts with exactly what sfEventName prints elsewhere
  for (const t of P.reg) {
    const one = P.sfEventName(t.name), shown = P.tourxEventName(t.name);
    assert.ok(shown === one || shown === one + ' · ' + t.name, `${t.name}: page "${shown}" vs site "${one}"`);
    if (t.category === 'ATP 250') assert.equal(shown, t.name, `${t.name} (ATP 250) keeps the registry name`);
  }
  // control: the renamed set is real — 24 of the 64 rated events print a name that is not their key
  assert.equal(P.reg.length, 64);
  assert.equal(P.reg.filter(t => P.tourxEventName(t.name) !== t.name).length, 24);
});

test('r2.1 Montreal / Toronto: one official name, two rows — the city tells them apart; no two registry rows print alike', () => {
  const shown = P.reg.map(t => P.tourxEventName(t.name));
  assert.equal(new Set(shown).size, shown.length, 'two rail / Compare all rows print the same words');
  // control: with the suffix off ('' — the flip) the two Canadian rows collide
  const off = new Function('window', BASE.replace("const TOURX_EVENT_CITY_SUFFIX = ' · ';", "const TOURX_EVENT_CITY_SUFFIX = '';")
    + '\nreturn tourxConditionRegistry().map(t => tourxEventName(t.name));')({ TournamentIdentity: TI });
  assert.equal(off.filter(x => x === 'Canadian Open').length, 2, 'control: without the suffix Montreal and Toronto print the same row');
  // Roland Garros / French Open: two catalog entries, ONE event. Only Roland Garros is rated (in the registry); both print
  // "Roland Garros", so the page shows it once.
  assert.equal(P.sfEventName('French Open'), 'Roland Garros');
  assert.deepEqual(P.reg.filter(t => /Roland|French/.test(t.name)).map(t => t.name), ['Roland Garros']);
});

// ── 2 · search ───────────────────────────────────────────────────────────────────────────────────────────────────
// RETIRED 2026-11-15 (founder ruling 1, Tournaments tab rebuild: "city names as the design prints them, not tourxEventName"):
// r2.2 "the rail prints the one name" and both r2.3 checks (hero title, Compare all rows, ROI / What players say titles, the
// ROI join) locked the deleted renderTourxOverview / tourxOverviewListHtml / tourxConditionsPanelHtml / tourx*PanelHtml. The
// rebuilt Overview (tournaments-overview.js) prints the city key; its rail search still reads tourxEventSearchText, and its
// ROI join reads tournament-market.json archiveNames by the key (tools/test-tt-overview.mjs, test-ten242-rulings.mjs phase 2 B).
const findKeys = q => P.reg.map(t => t.name).filter(k => P.tourxEventSearchText(k).includes(String(q).toLowerCase()));
test('r2.2 search: "Cincinnati Open" and "Cincinnati" both find it; the city, the official name and another spelling all work', () => {
  assert.deepEqual(findKeys('Cincinnati Open'), ['Cincinnati']);
  assert.deepEqual(findKeys('cincinnati'), ['Cincinnati']);
  assert.deepEqual(findKeys('ATP Finals'), ['Turin']);
  assert.deepEqual(findKeys('china open'), ['Beijing']);
  assert.deepEqual(findKeys('Beijing'), ['Beijing'], 'the city key itself (the printed and official names are China Open)');
  assert.deepEqual(findKeys('Monte-Carlo'), ['Monte Carlo']);
  assert.deepEqual(findKeys('French'), ['Roland Garros'], 'the other catalog spelling of the same event');
  assert.deepEqual(findKeys('Toronto'), ['Toronto']);
  assert.deepEqual(findKeys('Zzyzx'), []);
});

// ── 4 · Reports ──────────────────────────────────────────────────────────────────────────────────────────────────────
// RETIRED 2026-11-15 (founder ruling 1, Tournaments tab rebuild: "city names as the design prints them, not
// tourxEventName"): the two r2.4 checks — the old Reports picker printing sfEventName + a monogram, and the old
// match-stats sheet header / empty lines printing the event name — locked the deleted renderTourxReports /
// tourxMatchSheetHtml. The rebuilt Reports (tournaments-reports.js) prints the city key as the design does:
test('r2.4 Reports (rebuild): the tournament pill prints the city key, as the design does (the sheet is Match analysis since 2026-11-24)', () => {
  const tt = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'tournaments-reports.js'), 'utf8');
  // 2026-11-20 handoff rebuild: the pill prints the entry's city (`display` = the key's city, "Finals - Turin" → "Turin").
  assert.match(tt, /data-act="tour" data-v="\$\{esc\(t\.key\)\}">\$\{esc\(t\.display\)\} <span class="tt-rp-pfig">/);
  // owner 2026-12-13: the Next Gen Finals prints its own name (not the old city); every other event the last part of its key
  assert.match(tt, /const displayOf = key => \(\/\^\(\?:ATP \)\?Next Gen Finals\/i\.test\(String\(key\)\) \? 'Next Gen Finals' : String\(key\)\.split\(' - '\)\.pop\(\)\);/);
  assert.doesNotMatch(tt, /tourxEventName|sfEventName/, 'the rebuilt Reports never renames the event');
});

// ── 5 · Entry list: RETIRED 2026-11-15 (founder ruling 1, Tournaments tab rebuild: the Entry list prints the city key as the
// export does, never tourxEventName — tournaments-entry.js, locked in tools/test-tt-entry.mjs).

// ── 6 · H2H suggestion chips ─────────────────────────────────────────────────────────────────────────────────────────
test('r2.6 the H2H suggestion chip prints the event\'s one name ("Shanghai" → Shanghai Masters); the pair keeps the board word', () => {
  assert.match(html, /event: pr\[2\] \? \(typeof sfEventName === 'function' \? sfEventName\(pr\[2\]\) : pr\[2\]\) : '',/);
  assert.equal(P.sfEventName('Shanghai'), 'Shanghai Masters');
  assert.equal(P.sfEventName('Beijing'), 'China Open');
  // suggestionPairs still returns the board's word (test-ten402-a.mjs pins ['3', '9', 'Shanghai'])
  assert.match(html, /ev: String\(m\.tour \|\| ''\)\.replace\(\/\^ATP\\s\+\/i, ''\) \}\);/);
});

// ══ round 3 (TEN-402 follow-up review, founder 2026-10-09 fix 2: "One tournament name per event, site-wide") ══════════
// The rule, as a test someone can apply: on ANY surface that prints an event — Match analysis (modal subtitle, Tournament
// tab title / "Record at …" / edition headers / hold tip / ROI chip, Key factors' Tournament card), the Matches board (card
// head, story strip, tournament chips), Player Profile → Record per tournament (row, detail, "best event") and the Entry
// list — the words are sfEventName(the data name); the tier is never part of the name; the data name (m.tour, t.name, the
// chip's data-tournament, the hold-rate / catalog keys) is unchanged. Every number is unchanged.
const PP2 = process.env.TEN402_PP2 || join(HERE, 'player-profile-v2.js');
const req = createRequire(import.meta.url);
const tag = (h, re) => (h.match(re) || [])[1];

test('r3.1 Match analysis → Tournament tab: the title, "Record at …", the edition headers and the empty line print the one name; the location line and the data name stay', () => {
  const env = { fhSurfName: s => s, trRoundWords: () => 'Round of 64', maTipHtml: h => h, fhEsc: s => String(s), trSpeedNote: () => '', trHoldHtml: () => '80%', TR_MONO: '' };
  const T = make([fnSrc('trClean'), fnSrc('trName')].join('\n'), '{ trClean, trName }', env);
  const m = { tour: 'ATP Shanghai', surface: 'Hard', venue: { city: 'Shanghai', country: 'CN', category: 'ATP 1000' } };
  assert.equal(T.trName(m), 'Shanghai Masters');
  assert.equal(T.trClean(m), 'Shanghai', 'the data name is unchanged');
  assert.equal(T.trName({ tour: 'ATP Chengdu' }), 'Chengdu', 'an ATP 250 keeps its city');
  assert.equal(T.trName({ tour: 'ATP Canadian Open' }), 'Canadian Open');
  assert.equal(T.trName({}), 'Tournament');
  // the rebuilt tab (maTournamentV2, match-analysis-v2.js) EXECUTED over the real trClean / trName, its data model stubbed
  const P = eds => ({ eds, all: [], priced: [], name: 'A. Rublev', key: '1', n: 4, W: 3, L: 1, best: null, sW: 0, sT: 0, units: 0, state: 'ready', hasHist: !!eds.length, names: [] });
  const models = [P([{ year: '2025', result: 'QF', won: 3, lost: 1, rows: [] }, { year: '2024', result: 'R32', won: 1, lost: 1, rows: [] }]), P([])];
  const tab = make([fnSrc('trClean'), fnSrc('trName'), fnSrc('trLastPlayed'), `const __M = (function(){ const window = {}; ${MA2}; return window; })();`].join('\n'), '__M.maTournamentV2', Object.assign({}, env, {
    trStateFor: () => ({ S: { more: false } }), trKeyOf: () => null, trMarketFor: () => null, maGate: n => ({ mode: n ? 'full' : 'none' }), trModelFor: (mm, i) => models[i],
    fhStateFor: () => ({ sheetMap: {} }), fhSurname: s => s, fhNameLink: n => '<span>' + n + '</span>', TR_LIM: 3, TR_RESULT: {}, TR_BEST_RANK: {}, TR_SPEED_YEARS: [2023, 2024, 2025],
    _fh: null, _careerHistoryShards: {}, _sfDbJoinSt: 'ready', TR_VS_MKT_MIN: 5, trDayWords: d => String(d), meSg: v => String(v), fhSrcTitle: () => '', trRender: () => {}, loadCareerHistory: () => Promise.resolve(), fetch: () => Promise.resolve({ ok: false }) }));
  const sec = tab(m);
  assert.match(sec, /font-size:20px; font-weight:800; letter-spacing:-0\.01em;">Shanghai Masters</, 'the title');
  assert.match(sec, />Shanghai, CN · Hard</, 'the location line stays a location');
  assert.match(sec, />Record at Shanghai Masters</);
  assert.doesNotMatch(sec, />Record at Shanghai</, 'control: the city is not printed');
  // owner 2026-12-06 (Tournament tab = the Meetings pattern): the edition head is padding 10px 10px 4px with no rule over it
  assert.deepEqual([...sec.matchAll(/padding:10px 10px 4px; min-width:0;">\s*<span[^>]*>([^<]*)<\/span>/g)].map(x => x[1]), ['Shanghai Masters 2025', 'Shanghai Masters 2024'], 'the edition headers');
  assert.match(sec, /No main-draw record at Shanghai Masters on file\./, 'the empty line');
  // the hold rate: READ by the data name (event-hold.json byName "shanghai"), PRINTED by the one name
  const H = make([fnSrc('trClean'), fnSrc('trName'), 'let _trHoldData = { byName: { shanghai: 0 }, events: [{ games: 200, held: 160, matches: 9, years: [2024, 2025] }] }, _trHoldP = null;',
    fnSrc('trHoldOf'), fnSrc('trHoldTip')].join('\n'), '{ trHoldOf, trHoldTip }', {});
  const h = H.trHoldOf(m);
  assert.equal(h.state, 'ok', 'the hold-rate lookup still finds the event by its data name');
  assert.match(H.trHoldTip(m, h), /^Service hold at Shanghai Masters: 160 of 200/);
  assert.match(H.trHoldTip(m, { state: 'none' }), /No box score on file for Shanghai Masters/);
});

test('r3.1 Match analysis: the modal subtitle prints the one name; Key factors\' Tournament card and the ROI chip print it, their joins read the data name', () => {
  const ctx = make([fnSrc('aContextLine')].join('\n'), 'aContextLine', { apiStartMs: () => 1, cardFmtStart: () => '12:00' });
  assert.equal(ctx({ tour: 'ATP Shanghai' }, 'R64'), 'Shanghai Masters · R64 · 12:00');
  assert.equal(ctx({ tour: 'ATP Chengdu' }, 'Quarter-finals'), 'Chengdu · Quarter-finals · 12:00', 'an ATP 250 keeps its city');
  assert.equal(ctx({ tour: 'ATP Laver Cup' }, 'RR'), 'Laver Cup · RR · 12:00', 'off the registry: the cleaned name');
  // Key factors' Tournament box (kfTourBox, match-analysis-v2.js): the scope line prints trName, the joins read the data name
  const kf = ma2Fn('kfTourBox');
  assert.match(kf, /const tn = trName\(m\), scope = esc\(tier && tier\.toLowerCase\(\) !== tn\.toLowerCase\(\) \? tn \+ ' · ' \+ tier : tn\)/, 'the box prints trName');
  assert.match(kf, /const clean = trClean\(m\), catHit = TOURNAMENT_CATALOG\.find\(t => t\.name\.toLowerCase\(\) === clean\.toLowerCase\(\)\);/, 'the catalog match reads the data name');
  assert.match(kf, /const names = \[clean\]\.concat\(trArchiveNames\(mk\)\)/, 'the career join reads the data name');
  assert.match(fnSrc('trModelFor'), /const clean = trClean\(m\), mk = trMarketFor\(trKeyOf\(m\)\);/, 'the Tournament tab model joins on the data name');
  assert.match(fnSrc('trRenderRoi'), /initialTournamentNames: mkt\.archiveNames, initialTournamentFilter: mkt\.archiveFilter \|\| null, initialTournamentLabel: typeof tourxEventName === 'function' \? tourxEventName\(key\) : key,/);
  // Progression: the road's sub line and the two first-round lines print the one name; the draw lookup reads the data name
  // (the rebuilt draw-average cells name no event, so there is no tip to rename)
  const ON = s => `typeof sfEventName === 'function' ? sfEventName(${s}) : ${s}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(MA2, new RegExp('const P = pgModel\\(m\\), ev = ' + ON('P.tourn') + ';'));
  assert.match(MA2, /esc\(ev \+ ' · ' \+ P\.sub\)/, 'the road\'s sub line prints it');
  assert.equal((html.match(new RegExp("at ' \\+ \\(" + ON('tourn') + "\\) \\+ '", 'g')) || []).length, 2, 'the two first-round lines');
  assert.match(html, /const t = \(tournamentProgression && tournamentProgression\.tournaments \|\| \{\}\)\[tourn\] \|\| null;/, 'the draw lookup reads the data name');
  // Weather: "Court speed · {tour}" prints the one name (the weather index still reads m.tour)
  assert.match(html, /const tourName = \(m && m\.tour && typeof sfEventName === 'function' \? sfEventName\(m\.tour\) : /);
  assert.match(html, /(?:const|let) entry = \(m && idx\.tours && idx\.tours\[m\.tour\]\) \|\| null;/);
});

test('r3.2 Player Profile → Record per tournament: each row prints sfEventName, the tier is the row\'s meta, the data name stays the key', () => {
  const L = req('./tools/ten384-figures-lib.js');
  const FX = JSON.parse(readFileSync(join(HERE, 'tools', 'fixtures', 'ten384-figures', 'player-2840.json'), 'utf8'));
  const p = Object.assign({}, FX.profile, { tournamentHistory: TI.mergeHistory(FX.tournamentHistory) });
  const load = sf => L.loadPp2({ src: PP2, now: FX.asOf, players: { [FX.key]: p }, careerHistory: { [FX.key]: FX.careerHistory }, marketEdge: { [FX.key]: FX.marketEdge },
    bet365History: FX.bet365History, extra: Object.assign({ TournamentIdentity: TI, trProfileBacking: () => null, trProfilePriceOf: () => null, pp2DbJoinNeed: () => {} }, sf ? { sfEventName: sf } : {}) }).I;
  const I = load(P.sfEventName);
  const want = { Cincinnati: 'Cincinnati Open', Beijing: 'China Open', 'Monte Carlo': 'Monte-Carlo Masters', Rome: 'Italian Open', 'Canada Masters': 'Canadian Open',
    'Tour Finals': 'ATP Finals', Cup: 'ATP Cup', 'French Open': 'Roland Garros', Shanghai: 'Shanghai Masters', Estoril: 'Estoril', 'Davis Cup QLS R1: USA vs COL': 'Davis Cup QLS R1: USA vs COL' };
  for (const [k, v] of Object.entries(want)) { assert.equal(I.tournDisplayName(k, 'Masters 1000'), v, k); assert.equal(P.sfEventName(k), v, 'the page\'s one name: ' + k); }
  assert.equal(I.tournLevelMeta('Masters 1000'), 'Masters 1000');
  assert.equal(I.tournLevelMeta('ATP 500'), 'ATP 500');
  // founder 2026-11-29: every row carries its level, Grand Slams and the Tour Finals too
  for (const l of ['Grand Slam', 'Tour Finals']) assert.equal(I.tournLevelMeta(l), l);
  assert.equal(I.tournLevelMeta(null), '');
  // the list, rendered: S. Korda's 54 rows (Davis Cup folded)
  const st = I.state, saved = Object.assign({}, st);
  Object.assign(st, { key: p.key, modal: 'tourn', tournOpen: null, tournQuery: '' });
  let list; try { list = I.renderTournModal(p); } finally { Object.keys(st).forEach(k => delete st[k]); Object.assign(st, saved); }
  const rows = [...list.matchAll(/data-pp2="tourn-row" data-t="([^"]*)"[\s\S]*?min-width:0;">([^<]*)<\/span>(?:<span class="pp2-tlevel"[^>]*>([^<]*)<\/span>)?/g)]
    .map(x => ({ key: x[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&'), name: x[2].replace(/&#39;/g, "'").replace(/&amp;/g, '&'), meta: x[3] || '' }));
  // Profile v2 (founder 2026-11-09): Davis Cup is ONE event — Korda's two ties fold into one row (55 → 54).
  assert.equal(rows.length, 54);
  assert.equal(rows.filter(r => /^Davis Cup/.test(r.key)).length, 1, 'Davis Cup is one row');
  const views = I.tournViews(p);
  for (const r of rows) {
    assert.equal(r.name, P.sfEventName(r.key), r.key);
    assert.doesNotMatch(r.name, /(Masters 1000|ATP 500|ATP 250)$/, 'a tier in the name: ' + r.name);
    assert.equal(r.meta, I.tournLevelMeta(views.find(v => v.name === r.key).level), 'meta of ' + r.key);
  }
  const by = k => rows.find(r => r.key === k);
  assert.deepEqual(by('Cincinnati'), { key: 'Cincinnati', name: 'Cincinnati Open', meta: 'Masters 1000' });
  assert.deepEqual(by('Canada Masters'), { key: 'Canada Masters', name: 'Canadian Open', meta: 'Masters 1000' });
  assert.equal(by('French Open').meta, 'Grand Slam', 'a Slam carries its level (founder 2026-11-29)');
  // the record is untouched by the name: the same W–L per data name with or without the one-name function
  const old = load(null).tournViews(p);
  assert.deepEqual(views.map(v => [v.name, v.won, v.lost, v.n]).sort(), old.map(v => [v.name, v.won, v.lost, v.n]).sort());
  // control: without the page's function the module falls back to its own map — the city names come back
  assert.equal(old.find(v => v.name === 'Cincinnati').display, 'Cincinnati');
  // search still finds a row by its data name, its one name and its tier
  const q = s => { Object.assign(st, { key: p.key, modal: 'tourn', tournOpen: null, tournQuery: s }); try { return (I.renderTournModal(p).match(/data-pp2="tourn-row"/g) || []).length; } finally { Object.keys(st).forEach(k => delete st[k]); Object.assign(st, saved); } };
  assert.equal(q('cincinnati open'), 1);
  assert.equal(q('canada'), 1);
  assert.ok(q('masters 1000') >= 5, 'the tier still filters');
});

test('r3.3 Matches board: the card head, the story strip and the chips print the one name; the filter keeps the data name', () => {
  const B = make(fnSrc('mxEventName'), 'mxEventName', {});
  assert.equal(B('ATP Shanghai'), 'Shanghai Masters');
  assert.equal(B('ATP Beijing'), 'China Open');
  assert.equal(B('ATP Tokyo'), 'Japan Open');
  assert.equal(B('ATP Chengdu'), 'Chengdu');
  assert.equal(B(''), '');
  assert.equal(B(undefined), '');
  const rm = fnSrc('renderMatches');
  assert.match(rm, /<span class="mc-tourn"\$\{mxTierTitle\(m\) \? ` title="\$\{psEsc\(mxTierTitle\(m\)\)\}"` : ''\}>\$\{mxEventName\(m\.tour\)\}<\/span>/, 'step 15: the tier rides on the name\'s hover');
  assert.doesNotMatch(rm, /tierSuffix/, 'TEN-407: no level suffix after the name ("Shanghai Masters", not "· ATP 1000")');
  assert.equal((rm.match(/\$\{bmv\.tour \? ' · ' \+ mxEventName\(bmv\.tour\) : ''\}/g) || []).length, 2);
  // step 15: Shortest price / Tightest match are gone; the Upsets tile prints the one name
  assert.match(rm, /<div class="mc-story__ctx">\$\{\[mxEventName\(u0\.m\.tour\), mxRoundLabel\(u0\.m\)/);
  assert.doesNotMatch(rm, /\$\{m\.tour\}/, 'control: no raw m.tour printed in the board');
  // the chips, executed: printed name in the label, the data name in data-tournament (the filter reads it)
  const group = { innerHTML: '' };
  const state = { view: 'upcoming', day: 'd0', tournaments: new Set(['ATP Shanghai']) };
  make(fnSrc('mxEventName') + "\nconst MX_QUAL_SUFFIX = ' · Qualifying';\n" + ['mxIsQual', 'mxTourKey', 'mxTourKeyName'].map(fnSrc).join('\n') + '\n' + fnSrc('buildTournamentFilters'), 'buildTournamentFilters()', {
    document: { getElementById: () => group }, state, isFinishedMatch: () => false, isUpcomingOrLive: () => true, matchDayBucket: () => 'd0',
    matches: [{ tour: 'ATP Shanghai' }, { tour: 'ATP Tokyo' }, { tour: 'ATP Chengdu' }, { tour: 'ATP Shanghai' }] });
  const chips = [...group.innerHTML.matchAll(/data-tournament="([^"]*)" aria-pressed="(true|false)">([^<]*)/g)].map(x => [x[1], x[3].trim()]);
  assert.deepEqual(chips, [['', 'All tournaments'], ['ATP Chengdu', 'Chengdu'], ['ATP Tokyo', 'Japan Open'], ['ATP Shanghai', 'Shanghai Masters']], 'ordered by the printed name');
  assert.deepEqual([...state.tournaments], ['ATP Shanghai'], 'the selection is still the data name');
});

// r3.4 (the Entry list's Canadian Open · Toronto) RETIRED 2026-11-15 with r2.5 above (founder ruling 1: city key).
// The Entry list was sfEventKey(name, city)'s only caller; the city branch is locked here directly so it stays right if reused.
test('r3.4b sfEventKey(name, city): a shared official name takes the row\'s city; a city never moves a different event', () => {
  assert.equal(P.sfEventKey('Canadian Open'), 'Montreal', 'the shared name alone reads back to Montreal');
  assert.equal(P.sfEventKey('Canadian Open', 'Toronto'), 'Toronto', 'a Toronto row keeps Toronto');
  assert.equal(P.sfEventKey('Swiss Indoors', 'Paris'), 'Basel', 'a city never moves a row onto another event');
});

test('r3.5 the ATP Cup prints "ATP Cup" (the cleaner strips "ATP " to "Cup"); other team events keep their names', () => {
  for (const s of ['Cup', 'ATP Cup', 'cup']) assert.equal(P.sfEventName(s), 'ATP Cup', s);
  for (const s of ['Davis Cup', 'Laver Cup', 'United Cup', 'ATP Laver Cup']) assert.equal(P.sfEventName(s), s.replace(/^ATP /, ''), s);
  assert.equal(P.sfEventKey('Cup'), null, 'display only: it is not a registry event');
});

test('TEN-407 review: the sheet head, favourites strip, profile Next match, Playing styles group titles and the Progression tooltip print the one name', () => {
  assert.match(html, /const meta = \[r\.tourn && \(typeof sfEventName === 'function' \? sfEventName\(r\.tourn\) : r\.tourn\), r\.surface/);
  assert.match(fnSrc('mxFavStripHtml'), /const meta = \[mxEventName\(m\.tour\), mxRoundLabel\(m\)/);
  assert.match(html, /const event = \(m\.tour && typeof sfEventName === 'function' \? sfEventName\(m\.tour\)/);
  // the Head to Head career-match ledger's group titles (stylesCard, rebuilt): executed on the shipped module
  const HX = createRequire(import.meta.url)(join(HERE, 'tools/h2h-test-harness.js'));
  const h = HX.load({ html, globals: { _careerHistoryShards: {}, _sfDbJoinSt: 'loading', _sfDbJoinP: new Promise(() => {}) } });
  const p = { key: '1', short: 'A. One', full: 'A. One', mono: 'AO' }, q = { key: '2', short: 'B. Two', full: 'B. Two', mono: 'BT' };
  const rows = [{ won: true, opponent: 'X Y', surface: 'hard', tournament: 'Shanghai', result: '6-4 6-4', date: '2025-10-05', round: 'R32' },
    { won: true, opponent: 'X Z', surface: 'hard', tournament: 'Beijing', result: '6-4 6-4', date: '2025-09-28', round: 'R32' }];
  h.state.psRecWin = 'career';   // dated fixture rows: the Career window (round 7 opens the box on Last 52 weeks)
  const card = h.call(h.stylesCard, { a: p, b: q, styles: { sides: [{ p, R: { state: 'ready', oppLab: 'Big Server', avg: 50, rows } }, { p: q, R: { state: 'ready', oppLab: 'Big Server', avg: 50, rows: [] } }], arch: ['x', 'y'] } });
  const titles = [...card.matchAll(/<span style="font-size:13px; font-weight:700; color:var\(--h2h-text\); white-space:nowrap;">([^<]+)<\/span>/g)].map(m => m[1]);
  assert.deepEqual(titles, ['Shanghai Masters', 'China Open'], 'the group titles print the one event name');
  // the rebuilt Progression (2026-11-23) names the event once, in the road's sub line, by the one name (its cell hovers name none)
  assert.match(MA2, /const P = pgModel\(m\), ev = typeof sfEventName === 'function' \? sfEventName\(P\.tourn\) : P\.tourn;/);
});
