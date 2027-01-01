// Match analysis → Overview vs the player profile's Career record (2026-10-21): the same player under the same tier must
// print the same career record, the same surface records and rates, the same season cells and the same "no surface"
// count in both places. Both sides are RENDERED by their real code — the profile's renderCareerModal (player-profile-v2.js)
// and the Overview's buildYearlyTables → maOverviewV2 (match-analysis-v2.js, the 2026-11-23 rebuild, over the sliced
// dashboard data layer: tools/ten313-overview-v2-vm.mjs) —
// and compared on the printed figures, so a check cannot pass without running the Overview's record code.
//
// Population: a manufactured fixture (an Indoors carve-out, indoor matches with no surface, a "surface not known"
// residual, tier splits, a pre-2021 aggregate with no split), then every player in the deployed player-profiles.json under
// All / ATP / Challenger & ITF. With no deployed store reachable the roster leg says so and is skipped, never passed.
// The last check applies each mutation named below and fails if any survives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { profileWindow } from './ten334-overview-vm.mjs';
import { overviewV2VM } from './ten313-overview-v2-vm.mjs';

const require = createRequire(import.meta.url);
const HTML = readFileSync(new URL('../bsp-consult-dashboard.html', import.meta.url), 'utf8');
const MA2 = readFileSync(new URL('../match-analysis-v2.js', import.meta.url), 'utf8');
const MUT = { ma2: null };   // the mutants' copy of match-analysis-v2.js while they run
const TIERS = ['all', 'atp', 'chitf'];
const COLS = ['total', 'hard', 'clay', 'grass', 'indoors', 'unknown'];   // the profile's season-table order (profile v2: the export's)
const SURFS = ['clay', 'hard', 'indoors', 'grass'];
const OV_COL_ORDER = ['total', 'clay', 'hard', 'indoors', 'grass', 'unknown'];   // the Match analysis Overview's own order (unchanged)
const YEAR = String(new Date().getFullYear());
const norm = s => (s == null ? null : String(s).replace(/[–/]/g, '-').trim());

// ── the profile, rendered ──
// Profile v2 (founder 2026-11-09) removed the Career record's Tier control: the profile RENDERS all tiers only. For ATP and
// Challenger & ITF the profile side is its own calculation — careerTierCells / tierGridCells / rateText, the functions the
// Overview calls through _internals — stated cell by cell exactly as the old tier view printed them.
function profileFiguresComputed(I, p, tier) {
  const wl = c => (c && (c.won || 0) + (c.lost || 0) ? `${c.won || 0}-${c.lost || 0}` : '—');
  const cf = I.careerTierCells(p, tier), tot = cf.total || { won: 0, lost: 0 }, tn = tot.won + tot.lost;
  const bars = {};
  let sw = 0, sl = 0;
  for (const s of SURFS) {
    const c = cf[s], n = c ? (c.won || 0) + (c.lost || 0) : 0;
    if (c) { sw += c.won || 0; sl += c.lost || 0; }
    const r = I.rateText(c ? c.won : 0, c ? c.lost : 0);
    bars[s] = { rec: n ? wl(c) : '—', rate: r === '—' ? null : r };
  }
  const resid = tot.won - sw + tot.lost - sl;
  const seasons = {};
  for (const y of (p.careerByYear || []).filter(y => y && y.total)) {
    const g = I.tierGridCells(y, tier);
    seasons[String(y.year)] = Object.fromEntries(COLS.map(c => [c, wl(g[c])]));
  }
  const hr = I.rateText(tot.won, tot.lost);
  return { rec: tn ? `${tot.won}-${tot.lost}` : '—', rate: hr === '—' ? null : hr, bars, unknownN: resid > 0 ? resid : 0, seasons,
    career: Object.fromEntries(COLS.map(c => [c, wl(cf[c])])), rateText: I.rateText };
}
function profileFigures(win, p, tier) {
  const I = win.PlayerProfileV2._internals;
  if (tier !== 'all') return profileFiguresComputed(I, Object.assign({ key: p.key || 'fx' }, p), tier);
  // the window / no-surface notes sit in Record by season's (?) cr2 since profile v2 — opened so they print
  Object.assign(I.state, { careerTab: 'record', careerScope: 'career', careerTier: tier, careerDrill: null, info: 'cr2' });
  // pp-hand (Dec 2026): each season figure sits in its hover span; read the figure through it
  const h = I.renderCareerModal(p, { archetype: null }).replace(/<span class="pp2-crn">([^<]*)<\/span>/g, '$1');
  const hero = /font-size:26px;font-weight:700;[^>]*>([^<]*)<\/span>(?:<span[^>]*><span style="font-size:14px;font-weight:700;[^>]*>([\d.]+%)|<span style="font-size:14px;font-weight:700;[^>]*>([\d.]+%))?/.exec(h);
  const bars = {};
  for (const s of SURFS) {
    const a = h.indexOf(`data-pp2-srow="${s}"`), b = h.indexOf('data-pp2-srow=', a + 10);
    const sl = h.slice(a, b < 0 ? h.indexOf('Record by season', a) : b);
    const rec = />(\d+–\d+|—)<\/span>/.exec(sl);
    const rate = />(\d+\.\d%)/.exec(sl);
    bars[s] = { rec: norm(rec && rec[1]), rate: rate ? rate[1] : null };
  }
  const un = /(\d+) (?:Davis Cup )?match(?:es)? with no surface/.exec(h);
  const seasons = {};
  const sp = h.slice(h.indexOf('Record by season'));
  // founder 2026-11-14: the profile shows "Surface not known" only for a player who has such a match; without the
  // column it reads as "—" (nothing there), which is what the Overview prints for it
  // founder 2026-11-28: it is no column at all now: five data columns, and the seasons that have such a match are read
  // from the line under the table ("Surface not known, counted in Total only: 2026 1–0 · … · Career 1–1")
  const NC = 5;
  const unk = Object.fromEntries([...sp.matchAll(/data-v="(\d{4}|career)\|unknown"[^>]*>(?:\d{4}|Career) ([^<]*)</g)].map(x => [x[1], norm(x[2])]));
  const re = new RegExp('>(\\d{4})<\\/div>((?:<div[^>]*>[^<]*<\\/div>){' + NC + '})', 'g');
  let m;
  while ((m = re.exec(sp))) {
    const v = [...m[2].matchAll(/>([^<]*)<\/div>/g)].map(x => norm(x[1]));
    seasons[m[1]] = Object.fromEntries(COLS.map((c, i) => [c, i < NC ? v[i] : (unk[m[1]] || '—')]));
  }
  const ft = new RegExp('>Career<\\/div>((?:<div[^>]*>[^<]*<\\/div>){' + NC + '})').exec(sp);
  const oneSeason = Object.keys(unk).filter(k => k !== 'career');   // one season only: the line prints no separate Career figure
  const career = ft ? Object.fromEntries(COLS.map((c, i) => [c, i < NC ? norm([...ft[1].matchAll(/>([^<]*)<\/div>/g)][i][1]) : (unk.career || (oneSeason.length === 1 ? unk[oneSeason[0]] : '—'))])) : null;
  return { rec: norm(hero && hero[1]), rate: hero ? hero[2] || hero[3] || null : null, bars, unknownN: un ? +un[1] : 0, seasons, career,
    rateText: I.rateText };
}

// ── the Overview, rendered (2026-11-23 design: per player a Career card, This season card, Record by season card) ──
const OV_LABEL = { Total: 'total', Clay: 'clay', Hard: 'hard', Indoors: 'indoors', Grass: 'grass', 'Not known': 'unknown' };
const FCARD = '<div style="background:var(--ma2-card); border:1px solid color-mix(in srgb, var(--ma2-white) 6%, transparent); border-radius:16px; padding:24px;';
// owner 2026-12-06 (Overview follows the Head to head rulings): Record and Won are left-aligned under their titles, so the
// two cells are read by their own type (Record: mono 12px grey · Won: mono 12.5px 700) and must close the row
const ovRows = card => Object.fromEntries([...card.matchAll(/font-size:12\.5px; font-weight:600; color:var\(--ma2-text\); white-space:nowrap;">([^<]+)<\/span>[\s\S]*?<span style="font-family:'IBM Plex Mono',monospace; font-size:12px; color:var\(--ma2-grey\); white-space:nowrap;">([^<]*)<\/span><span style="font-family:'IBM Plex Mono',monospace; font-size:12\.5px; font-weight:700; color:[^;"]+;">([^<]*)<\/span><\/div>/g)]
  .map(x => [OV_LABEL[x[1]], { rec: norm(x[2]), rate: /%$/.test(x[3]) ? x[3] : null }]));
function overviewFigures(src, key, p, tier, ma2 = MUT.ma2 || MA2) {
  const vm = overviewV2VM(src, { profiles: { [key]: p }, ma2 });
  const m = { id: 'parity', p1: p.name || key, p2: '—', p1Key: key, p2Key: null };
  vm.buildYearlyTables(m);
  vm._ov.tier = tier;
  const h = vm.buildYearlyTables(m);
  const col = h.split('<div style="display:flex; flex-direction:column; gap:14px; min-width:0;">')[1] || '';
  const [, careerC = '', seasonC = '', tableC = ''] = col.split(FCARD);
  const head = /font-size:26px; font-weight:700; line-height:1; color:[^;]+; white-space:nowrap;">([^<]*)<\/span><span style="font-size:14px; color:var\(--ma2-grey\);">([^<]*)</.exec(careerC);
  const bars = ovRows(careerC), cardRows = ovRows(seasonC);
  const cols = [...tableC.slice(tableC.indexOf('<span>Year</span>'), tableC.indexOf('</div>', tableC.indexOf('<span>Year</span>'))).matchAll(/<span>([^<]+)<\/span>/g)].map(x => OV_LABEL[x[1]]).filter(Boolean);
  const cells = row => [...row.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map(x => norm(x[1]));
  const seasons = {};
  for (const x of tableC.matchAll(/display:flex; align-items:center; gap:6px;">(\d{4})(?:<span[^>]*>ATP<\/span>)?<\/span>([\s\S]*?)<\/div>/g)) {
    const v = cells(x[2]); seasons[x[1]] = Object.fromEntries(OV_COL_ORDER.map(c => [c, cols.includes(c) ? v[cols.indexOf(c)] : '—']));
  }
  const ft = /font-weight:700; color:var\(--ma2-text\);">Career<\/span>([\s\S]*?)<\/div>/.exec(tableC), fv = ft ? cells(ft[1]) : [];
  const career = Object.fromEntries(OV_COL_ORDER.map(c => [c, cols.includes(c) ? fv[cols.indexOf(c)] : '—']));
  const un = career.unknown && career.unknown !== '—' ? career.unknown.split('-').map(Number) : null;
  const cards = Object.fromEntries(SURFS.map(s2 => [s2, cardRows[s2] || { rec: null, rate: null }]));
  return { rec: norm(head && head[1]), rate: head && /%$/.test(head[2]) ? head[2] : null,
    bars: Object.fromEntries(SURFS.map(s2 => [s2, bars[s2] || { rec: null, rate: null }])),
    // the no-surface count = the Career row's "Not known" cell (the column shows only when he has such a match)
    unknownN: un ? un[0] + un[1] : 0, footnote: /(\d+) (?:Davis Cup )?match(?:es)? with no surface/.exec(col), seasons, career, cards };
}

// One player, one tier: every figure the two pages print, compared. Returns the mismatches as strings.
function compare(src, key, p, tier) {
  const win = profileWindow({ [key]: p });
  const P = profileFigures(win, p, tier), O = overviewFigures(src, key, p, tier);
  const bad = [];
  const eq = (what, a, b) => { if (a !== b) bad.push(`${key} ${tier} ${what}: profile ${a} · overview ${b}`); };
  eq('career W-L', P.rec, O.rec);
  eq('career win %', P.rate, O.rate === '—' ? null : O.rate);   // n 0: the profile prints no rate, the Overview's D2 gate a dash
  for (const s of SURFS) { eq(`${s} W-L`, P.bars[s].rec, O.bars[s].rec); eq(`${s} win %`, P.bars[s].rate, O.bars[s].rate); }
  eq('no-surface count', P.unknownN, O.unknownN);
  for (const c of COLS) eq(`Total row ${c}`, P.career && P.career[c], O.career[c]);
  for (const y of Object.keys(P.seasons)) for (const c of COLS) eq(`${y} ${c}`, P.seasons[y][c], (O.seasons[y] || {})[c] || null);
  for (const y of Object.keys(O.seasons)) if (!P.seasons[y] && Object.values(O.seasons[y]).some(v => v !== '—')) bad.push(`${key} ${tier} ${y}: overview prints a season the profile does not`);
  // This season · by surface = the profile's current-season cells, rated by the profile's own formatter
  const cur = P.seasons[YEAR] || {};
  for (const s of SURFS) {
    const c = cur[s] && cur[s] !== '—' ? cur[s].split('-').map(Number) : null;
    eq(`this season ${s} W-L`, c ? `${c[0]}-${c[1]}` : '—', O.cards[s].rec);
    const r = c ? P.rateText(c[0], c[1]) : '—';
    eq(`this season ${s} win %`, r === '—' ? null : r, O.cards[s].rate);
  }
  return { bad, P, O };
}

// ── the manufactured fixture ──
const wl = (won, lost) => ({ won, lost });
const FX = { key: 'fx1', name: 'F. Ixture', careerByYear: [
  // Indoors carved out of Hard; 22-29 on the surfaces against a 22-30 total (one ATP match with no surface)
  { year: YEAR, allTier: true, total: wl(22, 30), clay: wl(13, 13), hard: wl(5, 12), grass: wl(4, 4), indoor: { total: wl(1, 0), clay: null, hard: wl(1, 0), grass: null },
    atp: { total: wl(17, 28), clay: wl(8, 11), hard: wl(5, 12), grass: wl(4, 4), indoor: { total: wl(1, 0), clay: null, hard: wl(1, 0), grass: null } },
    chitf: { total: wl(5, 2), clay: wl(5, 2), hard: null, grass: null, indoor: null } },
  { year: '2025', allTier: true, total: wl(34, 35), clay: wl(13, 8), hard: wl(20, 24), grass: wl(1, 3), indoor: { total: wl(9, 8), clay: null, hard: wl(9, 8), grass: null },
    atp: { total: wl(28, 32), clay: wl(10, 7), hard: wl(17, 22), grass: wl(1, 3), indoor: { total: wl(9, 8), clay: null, hard: wl(9, 8), grass: null } },
    chitf: { total: wl(6, 3), clay: wl(3, 1), hard: wl(3, 2), grass: null, indoor: null } },
  // indoor matches with no surface (Indoors 8-5 > indoor Hard 6-4) and a residual
  { year: '2024', allTier: true, total: wl(30, 20), clay: wl(10, 5), hard: wl(12, 10), grass: wl(0, 0), indoor: { total: wl(8, 5), clay: null, hard: wl(6, 4), grass: null },
    atp: { total: wl(4, 6), clay: wl(1, 2), hard: wl(3, 4), grass: null, indoor: null },
    chitf: { total: wl(26, 14), clay: wl(9, 3), hard: wl(9, 6), grass: null, indoor: { total: wl(8, 5), clay: null, hard: wl(6, 4), grass: null } } },
  // a pre-2021 aggregate: no tier split, no court type
  { year: '2018', allTier: false, total: wl(9, 4), clay: wl(3, 1), hard: wl(4, 3), grass: wl(1, 0), atp: null, chitf: null },
] };
// 51 of 80: the profile's 100 × W / n prints 63.8%, k / n × 100 prints 63.7% (player 1775's Challenger hard, deployed)
const FX2 = { key: 'fx2', name: 'R. Ounding', careerByYear: [
  { year: '2025', allTier: true, total: wl(51, 29), clay: null, hard: wl(51, 29), grass: null, indoor: null,
    atp: null, chitf: { total: wl(51, 29), clay: null, hard: wl(51, 29), grass: null, indoor: null } },
] };

const CHECKS = {
  // the figures themselves, on the fixture: the profile's numbers, independently stated, so a regression on BOTH sides
  // (the shared calculation moving) is caught too
  'fixture: the Overview prints the profile Career record (carved Indoors, residual, one decimal)'(src) {
    const { bad, O } = compare(src, FX.key, FX, 'all');
    assert.deepEqual(bad, []);
    assert.equal(O.rec, '95-89');
    assert.equal(O.rate, '51.6%');
    assert.deepEqual(O.bars.hard, { rec: '25-37', rate: '40.3%' });
    assert.deepEqual(O.bars.indoors, { rec: '18-13', rate: '58.1%' });
    assert.equal(O.unknownN, 12, '2026 0-1 + 2024 6-4 + 2018 1-0 (9-4 less 3-1, 4-3, 1-0) = 7-5');
    assert.deepEqual(O.seasons['2024'], { total: '30-20', clay: '10-5', hard: '6-6', indoors: '8-5', grass: '—', unknown: '6-4' });
    assert.deepEqual(O.cards.hard, { rec: '4-12', rate: '25.0%' });
    assert.deepEqual(O.cards.indoors, { rec: '1-0', rate: null });
  },
  'fixture: ATP and Challenger & ITF match the profile, the pre-2021 row dashed under both'(src) {
    for (const t of ['atp', 'chitf']) {
      const { bad, O } = compare(src, FX.key, FX, t);
      assert.deepEqual(bad, [], t);
      assert.deepEqual(O.seasons['2018'], { total: '—', clay: '—', hard: '—', indoors: '—', grass: '—', unknown: '—' }, t);
    }
  },
  'rates round exactly as the profile does (51 of 80 = 63.8%)'(src) {
    const { bad, O } = compare(src, FX2.key, FX2, 'all');
    assert.deepEqual(bad, []);
    assert.equal(O.rate, '63.8%');
    assert.equal(O.bars.hard.rate, '63.8%');
  },
  'every season row: the surfaces plus Surface not known add up to the total'(src) {
    for (const t of TIERS) {
      const { O } = compare(src, FX.key, FX, t);
      for (const [y, r] of Object.entries(O.seasons)) {
        if (r.total === '—') continue;
        const sum = ['clay', 'hard', 'indoors', 'grass', 'unknown'].reduce((a, c) => { if (r[c] === '—') return a; const [w, l] = r[c].split('-').map(Number); return [a[0] + w, a[1] + l]; }, [0, 0]);
        assert.equal(sum.join('-'), r.total, `${t} ${y}`);
      }
    }
  },
};

// RENDERER GAP (modal-overview.md, founder 2026-10-21, kept 2026-11-23: "the card footnote counts 'N matches with no
// surface on record'"): the rebuilt Overview prints the count only as the "Not known" column; no footnote names it.
const CHECKS_GAP = { 'the card footnote counts the matches with no surface on record'(src) {
  const O = overviewFigures(src, FX.key, FX, 'all');
  assert.ok(O.footnote, 'no "N matches with no surface on record" footnote');
  assert.equal(+O.footnote[1], O.unknownN);
} };

// Mutants of match-analysis-v2.js (the renderer) — 'no-surface footnote dropped' is gone with the footnote (the gap above).
const MUTANTS = [
  // the Overview reads the raw careerByYear cells again (no Indoors carve, no residual) — the pre-fix state
  ['year table reads raw cells', 'const gc = api.tierGridCells(r, tier)', "const gc = tier === 'all' ? r : (r[tier] || {})"],
  ['career ignores the tier', 'api.careerTierCells({ careerByYear: real }, tier)', "api.careerTierCells({ careerByYear: real }, 'all')"],
  ['whole-number win %', "pct = cn && g !== 'nopct' ? api.rateText(cr.won, cr.lost) : DASH", "pct = cn && g !== 'nopct' ? Math.round(cr.won / cn * 100) + '%' : DASH"],
  ['surface rates on the k / n × 100 formula', "const pct = n && g !== 'nopct' ? api.rateText(c.won, c.lost) : DASH", "const pct = n && g !== 'nopct' ? (c.won / n * 100).toFixed(1) + '%' : DASH"],
  ['no Indoors surface', "const OV_S = [['clay', 'Clay'], ['hard', 'Hard'], ['indoors', 'Indoors'], ['grass', 'Grass']];", "const OV_S = [['clay', 'Clay'], ['hard', 'Hard'], ['grass', 'Grass']];"],
  ['no unknown column', "const surfs = OV_S.concat(unk ? [['unknown', 'Not known']] : []);", 'const surfs = OV_S;'],
  ['season cards ignore the tier', 'sg = sr ? api.tierGridCells(sr, tier) : null', "sg = sr ? api.tierGridCells(sr, 'all') : null"],
];

let failed = 0;
const ok = (name, fn) => { try { fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.message).split('\n').slice(0, 12).join('\n    ')}`); } };
console.log('test-overview-profile-parity');
for (const [name, fn] of Object.entries(CHECKS)) ok(name, () => fn(HTML));
for (const [name, fn] of Object.entries(CHECKS_GAP)) ok(name, () => fn(HTML));

// ── the deployed roster, every player, every tier ──
ok('deployed roster: every player, every tier, Overview = profile', () => {
  const store = require('./deployed-store.js').playerProfiles();
  if (store.source === 'committed') { console.log(`    SKIPPED (not passed): no deployed store — ${store.drift && store.drift.why}`); return; }
  const players = Object.entries(store.players).filter(([, p]) => Array.isArray(p.careerByYear) && p.careerByYear.length);
  // owner 2026-12-16: 80, not 100: the off-season board falls to ~91 overnight and blocked every publish
  assert.ok(players.length >= 80, `a roster of ${players.length} players is not a roster`);
  const bad = [];
  let indoorN = 0, unknownN = 0;
  for (const [k, p] of players) for (const t of TIERS) {
    const r = compare(HTML, k, Object.assign({ key: k }, p), t);
    bad.push(...r.bad);
    if (t === 'all') { if (r.O.bars.indoors.rec && r.O.bars.indoors.rec !== '—') indoorN++; if (r.O.unknownN) unknownN++; }
  }
  console.log(`    ${players.length} players × ${TIERS.length} tiers (${store.source} store, ${store.fetchedAt}); Indoors on ${indoorN}, a no-surface residual on ${unknownN}`);
  // a parity run over players with no Indoors and no residual would prove nothing about either
  assert.ok(indoorN > 0 && unknownN > 0, 'the roster carries no Indoors or no residual: nothing measured');
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} mismatches`);
});

ok(`mutants: ${MUTANTS.length} applied, every one caught`, () => {
  const survived = [];
  for (const [label, from, to] of MUTANTS) {
    assert.equal(MA2.split(from).length, 2, `mutant anchor for "${label}" must occur exactly once`);
    MUT.ma2 = MA2.replace(from, to);
    let caught = false;
    try { for (const fn of Object.values(CHECKS)) { try { fn(HTML); } catch (e) { if (e instanceof assert.AssertionError) { caught = true; break; } throw e; } } }
    finally { MUT.ma2 = null; }
    if (!caught) survived.push(label);
  }
  assert.deepEqual(survived, [], 'mutants that survived');
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('all passed');
