// TEN-402 (step 8 · Head to Head), builder c — Record against each style · Tournament record · Market edge, as rebuilt on
// the design handoff (design_handoff_head_to_head, reference/Head to Head.dc.html; founder 2026-11-16 "pixel for pixel").
// Each test is a ruling someone can apply: the page's own renderers are EXECUTED (tools/h2h-test-harness.js runs the
// shipped window.H2HPage module and slices every page helper it reaches) against the real MarketEdgeCore and the real
// Database join, so a regression in the shipped code (not a copy of the rule) turns this red. Mutants:
// tools/test-ten402-fix-mutants.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const html = readFileSync(process.env.TEN402_HTML || join(HERE, 'bsp-consult-dashboard.html'), 'utf8');
const core = require(join(HERE, 'market-edge-core.js'));
const HX = require(join(HERE, 'tools/h2h-test-harness.js'));
// the profile's band names (player-profile-v2.js MK_BANDS) — the page reads them through PlayerProfileV2._internals
const PPV2 = readFileSync(join(HERE, 'player-profile-v2.js'), 'utf8');
const MK_BANDS = new Function('return ' + /var MK_BANDS = (\[[\s\S]*?\]\]);/.exec(PPV2)[1])();

function sliceFrom(src, start) {
  let d = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}' && --d === 0) break; }
  return src.slice(start, i + 1);
}
function slice(name) {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start > 0, `${name} not found`);
  return sliceFrom(html, start);
}
const H0 = html.indexOf('HEAD-TO-HEAD PAGE');
const h2h = sliceFrom(html, html.indexOf('(function () {', H0));
const text = h => String(h).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const DB_BASE = JSON.parse(readFileSync(join(HERE, 'database-yield.json'), 'utf8'));
const DB_NAMES = JSON.parse(readFileSync(join(HERE, 'database-yield-players.json'), 'utf8'));

// One harness per test (the module memoises joins per player): db = the Database join rows (null = not answered yet).
function page(o) {
  const opt = o || {};
  const h = HX.load({ html, globals: Object.assign({ _careerHistoryShards: opt.careers || {}, PlayerProfileV2: { _internals: Object.assign({ MK_BANDS }, opt.ppv2 || {}) } }, opt.globals || {}) });
  if (opt.db !== undefined) { h.sb._sfDbJoinSt = opt.db ? 'ready' : 'loading'; h.sb._sfDbJoin = opt.db || null; h.sb._sfDbJoinP = opt.db ? null : new Promise(() => {}); }
  return h;
}
const DB = (() => { const h = page(); return h.call(() => h.run('dbPriceJoinRows'))(DB_BASE, DB_NAMES); })();
const DB_ONLY = { rows: DB_BASE.rows, names: DB_NAMES.names, meta: DB_BASE.meta };   // the Database page's rows alone (control)

// The design's values (reference/Head to Head.dc.html, read through the page's --h2h-* tokens).
const SEC = 'background:var(--h2h-card); border:1px solid color-mix(in srgb, var(--h2h-white) 6%, transparent); border-radius:16px; padding:24px;';   // 20 Nov §8
const LEDGER_COLS = '52px 12px minmax(0,1fr) 34px minmax(0,1.1fr) 56px 44px 44px 8px';   // DF career + tournament rows
const BAND_COLS = 'minmax(0,1.1fr) 46px minmax(0,1fr) 54px 60px 8px';              // DF price-band rows
const BLUE = 'var(--h2h-blue)', WHITE = 'var(--h2h-text)';
const re = s => s.replace(/[()]/g, '\\$&');
// rows of one ledger (career / tournament): the cells' text
const ledgerRows = h => [...h.matchAll(new RegExp(`<div class="seg x-row"[^>]*grid-template-columns:${re(LEDGER_COLS)};[^>]*>([\\s\\S]*?)<\\/div>`, 'g'))].map(m => text(m[1]));
const ringOf = h => [...h.matchAll(/class="x-av"[^>]*box-shadow:0 0 0 ([\d.]+)px ([^;]+);/g)].map(m => m[2]);

// ---- a synthetic player: rows in the profile's ruling-B shape, priced, dated inside the last 52 weeks ----
const today = new Date(); const day0 = Math.floor(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) / 86400000);
const iso = d => new Date(d * 86400000).toISOString().slice(0, 10);
function rowsOf(list) {
  const rows = list.map(([ago, price, won], i) => ({ mid: 'r' + i, date: iso(day0 - ago), day: day0 - ago, won, price, oppPrice: 2.5, book: 'P', src: 'td', wo: false, round: 'R32' }));
  rows.win = rows;
  return rows;
}
let _k = 0;
function playerWith(rows, short) { const s = short || 'A. Player'; return { key: 'k' + (++_k), short: s, full: s, mono: 'AP', _cSt: { state: 'ready', me: 'ready', rows } }; }
const marketOf = (h, A, B, S) => { const m = h.call(h.marketVals, A, B, S || {}); return { m, html: h.call(h.marketCard, { market: m, a: A, b: B }) }; };
// one band row = from its opening tag to the next band row / group label / card end
// one band row (CHANGES 2026-11-18 §6, DF L689): from its opening tag to its own closing "</div>" (the row's last line)
const bandRows = h => h.split(/(?=<div class="(?:seg x-row)?"[^>]*grid-template-columns:168px minmax\(0,1fr\) 54px 60px 8px; gap:0 16px; align-items:center;)/).slice(1).map(s => s.slice(0, s.indexOf('\n          </div>') + 17));
const iniRings = h => [...h.matchAll(/class="x-ini" style="[^"]*box-shadow:0 0 0 2px ([^;]+);/g)].map(m => m[1]);

// ════════════════════════════════════════ page structure ════════════════════════════════════════
test('page order (README "Page structure"): Model and playing style → Head to head record → Record against each style → Tournament → Market edge → News; the old stat / hold-break cards are gone', () => {
  const body = sliceFrom(h2h, h2h.indexOf('function bodyHTML('));
  const at = s => body.indexOf(s);
  // round 7 (final design 2026-11-26): the Playing style block lives INSIDE the Model card, after the price boxes
  assert.ok(!/dnaCard|dnaBlock/.test(body), 'no separate Playing style card in the body');
  const mc = sliceFrom(h2h, h2h.indexOf('function modelCard('));
  assert.ok(mc.indexOf("${D ? dnaBlock(v) : ''}") > mc.indexOf('box(v.a'), 'the style block sits under the price boxes, in the same card');
  const order = ['modelCard(v)', 'h2hCard(v)', 'stylesCard(v)', 'tourneyCard(v)', 'marketCard(v)', 'newsCard(v)'];
  order.forEach(s => assert.ok(at(s) > 0, s));
  for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) < at(order[i]), order[i - 1] + ' before ' + order[i]);
  assert.ok(!/H2H_SHOW_STAT_CARDS|function holdbreakCard\(|function statCard\(/.test(h2h), 'the retired stat cards and their flag are deleted');
});

test('surfaces: every section is the design card (--h2h-card #0E1019, 1px 6% white edge, radius 16, padding 24 — 20 Nov §8); tokens hold the design hexes', () => {
  const h = page({ db: DB });
  assert.equal(h.consts.X_SEC, SEC + ' display:flex; flex-direction:column;');
  const A = playerWith(rowsOf([[20, 1.10, true]])), B = playerWith(rowsOf([[20, 2.2, false]]));
  assert.ok(marketOf(h, A, B).html.startsWith(`<div id="h2h-market" class="x-sec" style="${SEC}`), 'Market edge');
  assert.ok(h.call(h.stylesCard, styleView([], [])).startsWith(`<div id="h2h-styles" class="x-sec" style="${SEC}`), 'Record against each style');
  assert.ok(h.call(h.tourneyCard, { tourney: { empty: true, emptyText: 'x' } }).startsWith(`<div id="h2h-tour" class="x-sec" style="${SEC}`), 'Tournament record');
  const tok = readFileSync(join(HERE, 'tokens.css'), 'utf8');
  for (const [k, v] of [['--h2h-card', '#0E1019'], ['--h2h-inner', '#0C0E16'], ['--h2h-raised', '#121521'], ['--h2h-hover', '#171B28'], ['--h2h-track', '#0A0C13'], ['--h2h-blue', '#5B9BFF'], ['--h2h-text', '#E7E9EE'], ['--h2h-grey', '#A3AABE'], ['--h2h-soft', '#DDE0EA']])
    assert.match(tok, new RegExp(`${k}:\\s*${v};`, 'i'), k);
});

// ════════════════════════════════════════ Market edge ════════════════════════════════════════
test('Market edge = the Match analysis maths: the site\'s ten MarketEdgeCore.BANDS, named as the profile names them; Needs = n / Σ price; Won and Edge dash under 5', () => {
  const h = page();
  const A = playerWith(rowsOf([[20, 1.10, true], [21, 1.10, true], [22, 1.18, false], [23, 2.2, true]]), 'A. One');
  const F = playerWith(rowsOf(Array.from({ length: 12 }, (_, i) => [10 + i, 1.5, i < 9])), 'F. Full');   // 9–3 at 1.50: edge +8.3
  const { m, html: card } = marketOf(h, A, F, { mScope: 'l52' });
  assert.equal(core.BANDS.length, 10);
  assert.equal(m.MM[0].bands.length, core.BANDS.length, 'ten bands');
  const rowsA = bandRows(card.slice(0, card.indexOf('F. Full')));
  assert.equal(rowsA.length, 10, 'one row per band, every band drawn');
  assert.deepEqual(rowsA.map(r => /font-size:12px; color:var\(--h2h-grey\); white-space:nowrap;">([^<]+)</.exec(r)[1]), MK_BANDS.map(b => b[2]), 'the profile\'s band names, in order');
  // the odds = three elements (low · grey dash · high), never one string (CHANGES 2026-11-18 §6)
  assert.match(rowsA[0], /<span class="x-odds" style="display:flex; align-items:baseline; gap:9px; font-family:'IBM Plex Mono',monospace; font-size:19px; font-weight:700; line-height:1; white-space:nowrap; color:var\(--h2h-text\);"><span>1\.01<\/span><span style="font-weight:500; color:var\(--h2h-grey\);">–<\/span><span>1\.20<\/span><\/span>/);
  assert.doesNotMatch(card, />1\.01–1\.20</, 'never "1.01–1.20" as one string');
  assert.match(rowsA[9], /<span>6\.00<\/span><span style="font-weight:500; color:var\(--h2h-grey\);">\+<\/span><span><\/span>/, 'the open band reads "6.00 +"');
  assert.match(text(rowsA[0]), /^1\.01 – 1\.20 Heavy favourite — 2–1 — ›$/, 'n = 3: the edge chip and the Return "—"');
  const M = core.playerModel(F._cSt.rows, { scope: 'l52', refDay: day0, winnerRows: F._cSt.rows.win });
  const fb = M.bands[core.bandOf(1.5)];
  const rowF = text(bandRows(card.slice(card.indexOf('F. Full')))[core.bandOf(1.5)]);
  const edge = (fb.won - fb.needs) * 100;   // won − 100 / the band's average price, in points (DF L1342)
  assert.match(rowF, new RegExp(`^1\\.36 – 1\\.50 Favourite ${edge > 0 ? '\\+' : edge < 0 ? '−' : ''}${Math.abs(edge).toFixed(1)} 9–3 \\+1\\.5% ›$`));
  assert.ok(edge > 0, 'control: a real signed edge');
  assert.doesNotMatch(card, /Needs|>Won</, 'no Won / Needs column');
  // the four tiles: As favourite (the group edge over its priced matches) · As underdog · Best band · Worst band
  const tF = text(card.slice(card.indexOf('F. Full'))), gEdge = (9 - 12 * fb.needs) / 12 * 100;
  assert.match(tF, new RegExp(`^F\\. Full 12 priced matches [^ ]+ Total return As favourite \\${gEdge >= 0 ? '+' : '−'}${Math.abs(gEdge).toFixed(1)} 12 matches As underdog — No priced matches Best band \\${edge >= 0 ? '+' : '−'}${Math.abs(edge).toFixed(1)} Favourite Smallest edge \\${edge >= 0 ? '+' : '−'}${Math.abs(edge).toFixed(1)} Favourite `));
  assert.equal(Math.round(fb.needs * 1000), Math.round(12 / (12 * 1.5) * 1000), 'Needs = n / Σ price');
  assert.match(card, /12 priced matches/);
  // half-open bands in thousandths, 2.00 underdog
  assert.deepEqual([1.205, 1.21, 1.949, 1.95, 5.99, 6.0, 21].map(p => core.BANDS[core.bandOf(p)].gk + core.bandOf(p)), ['fav0', 'fav1', 'fav4', 'dog5', 'dog8', 'dog9', 'dog9']);
});

// PRODUCT BUG (reported, not fixed here): the band row prints its Return (units) at n < 5 while Won and Edge dash; the
// ruling (modal-market-edge.md, TEN-380 review item 6; this page's own pre-rebuild test) is that Won, Edge and the 1u
// stake dash TOGETHER under n = 5. A todo so it is reported on every run, never silently passed.
test('Market edge gate: under 5 matches the band\'s Return dashes with Won and Edge (never a stake beside two dashes)', () => {
  const h = page();
  const A = playerWith(rowsOf([[20, 1.10, true], [21, 1.10, true], [22, 1.18, false]]));
  assert.match(text(bandRows(marketOf(h, A, A).html)[0]), /^1\.01 – 1\.20 Heavy favourite — 2–1 — ›$/);
});

test('Market edge (founder 2026-11-19): a band row and a tile open his matches in that band — its own filters, Win rate, Market expected, Backing him, Losses, then every priced match newest first', () => {
  const h = page();
  const L = playerWith(rowsOf(Array.from({ length: 12 }, (_, i) => [10 + i, 1.5, i < 9])), 'L. Large');
  const { m, html: card } = marketOf(h, L, L);
  const bi = core.bandOf(1.5), row = bandRows(card)[bi], hid = /data-hid="(\d+)"/.exec(row)[1];
  h.X.handlers()[+hid]();
  assert.deepEqual(J(h.state.meBox), { i: 0, k: bi }, 'the row opens the pop-up for player one, that band');
  assert.equal(h.state.mBand, bi, 'and still filters the return chart to it (the design)');
  const pop = h.call(h.meBoxHTML, { a: L, b: L, market: h.call(h.marketVals, L, L, {}), showBody: true });
  const t = text(pop);
  assert.match(t, /L\. Large · Favourite · 1\.36–1\.50 \? Last 52 weeks · closing odds/);
  // founder 2026-12-11: the profile's band box — its own filters, then Win rate · Market expected · Backing him · Losses
  assert.match(t, /12 matches Last 52 weeks All surfaces All formats All speeds All styles All ranks/, 'the box carries its own filters');
  assert.match(t, /Win rate 75\.0% 9–3 · 12 matches Market expected 66\.7% \+8\.3pp actual vs implied Backing him \+1\.50% \+12\.5% yield · 12 priced Losses 3 expected 4\.0 · shortest 1\.50/);
  h.state.meBox = { i: 0, k: bi, f: { meFmt: 5 } };   // none of his 12 is a best-of-five
  const none = text(h.call(h.meBoxHTML, { a: L, b: L, market: h.call(h.marketVals, L, L, {}), showBody: true }));
  assert.match(none, /0 matches Reset /, 'a box filter away from the page\'s offers Reset');
  assert.match(none, /No match in this band with these filters/);
  assert.doesNotMatch(none, /Win rate|Backing him/, 'no tiles over an empty list');
  h.state.meBox = { i: 0, k: bi };
  // the box opens on the page's own picks: the page on Career -> the box on Career, with nothing to reset
  const car = text(h.call(h.meBoxHTML, { a: L, b: L, market: h.call(h.marketVals, L, L, { mScope: 'career' }), showBody: true }));
  assert.match(car, /Career · closing odds 12 matches Career All surfaces/);
  assert.doesNotMatch(car, / Reset /, 'the page\'s picks are the box\'s defaults, not a change');
  // ...and a Window picked in the box changes the box only
  h.state.meBox = { i: 0, k: bi, f: { mScope: 'career' } };
  const own = text(h.call(h.meBoxHTML, { a: L, b: L, market: h.call(h.marketVals, L, L, {}), showBody: true }));
  assert.match(own, /Career · closing odds 12 matches Reset Career /);
  assert.notEqual(h.state.mScope, 'career', 'the page keeps its own window');
  h.state.meBox = { i: 0, k: bi };
  assert.equal((pop.match(/class="seg x-row" data-hid/g) || []).length, 12, 'every priced match is a row');
  assert.doesNotMatch(pop, /box-shadow:0 0 0 2px/, 'no ring around his avatar');
  // a tile opens its group / band too
  const tileHid = /<div class="seg x-row" role="button" tabindex="0" title="Open his matches" data-hid="(\d+)"/.exec(card)[1];
  h.X.handlers()[+tileHid]();
  assert.deepEqual(J(h.state.meBox), { i: 0, k: 'fav' }, 'As favourite opens every favourite band');
});
test('Market edge: 5–9 greyed (small sample), 10+ in the signed colour; A ring blue, B ring white; Total return = the sum of the priced matches', () => {
  const h = page();
  const S = playerWith(rowsOf(Array.from({ length: 7 }, (_, i) => [10 + i, 1.5, i < 6])), 'S. Small');
  const L = playerWith(rowsOf(Array.from({ length: 12 }, (_, i) => [10 + i, 1.5, i < 11])), 'L. Large');
  const card = marketOf(h, S, L).html;
  const sRow = bandRows(card.slice(0, card.indexOf('L. Large')))[core.bandOf(1.5)], lRow = bandRows(card.slice(card.indexOf('L. Large')))[core.bandOf(1.5)];
  assert.match(sRow, /title="Small sample · n=7"/);
  assert.match(sRow, /class="x-edgechip" style="[^"]*color:var\(--h2h-up\); background:var\(--h2h-layer\);[^"]*">\+\d+\.\d</, '5–9: the edge keeps its sign colour (founder 2026-11-19: green or red, never grey)');
  assert.match(lRow, /class="x-edgechip" style="[^"]*color:var\(--h2h-up\); background:var\(--h2h-layer\);[^"]*">\+\d+\.\d</, '10+: a positive edge in --h2h-up');
  assert.match(lRow, /<span style="position:absolute; top:0; height:4px; border-radius:2px; left:50\.0%; width:\d+\.\d%; background:var\(--h2h-up\);"><\/span>/, 'the green segment runs right from the centre');
  assert.deepEqual(iniRings(card), [], 'no ringed initials on a Market edge card');
  assert.doesNotMatch(card, /box-shadow:0 0 0 2px var\(--h2h-(blue|text)\)/, 'no blue or white ring around a Market edge avatar (founder 2026-11-19)');
  const M = core.playerModel(L._cSt.rows, { scope: 'l52', refDay: day0, winnerRows: L._cSt.rows.win });
  const u = M.priced.reduce((s2, r) => s2 + core.plCents(r), 0) / 100;
  assert.match(text(card.slice(card.indexOf('L. Large'))), new RegExp(`^L\\. Large 12 priced matches \\+${u.toFixed(1)}% Total return`), 'every return in % (CHANGES 2026-11-17 §4)');
});

test('Market edge windows (round 7): Last 52 weeks (default) · Last 24 months (the same day two years back) · Career, on the box\'s Window chip; Surface · Format · Court speed chips filter the real matches; no scope switch on the chart card', () => {
  const h = page();
  const A = playerWith(rowsOf([[20, 1.10, true], [500, 1.10, true], [800, 1.10, false], [900, 1.10, true]]));
  const n = S => h.call(h.marketVals, A, A, S).MM[0].priced.length;
  assert.equal(n({}), 1, 'default = Last 52 weeks');
  assert.equal(n({ mScope: 'm24' }), 2, 'Last 24 months: 20 and 500 days back, not 800');
  assert.equal(n({ mScope: 'career' }), 4);
  const card = marketOf(h, A, A, { mScope: 'm24' }).html;
  assert.doesNotMatch(card, /class="x-sw/, 'no scope switch in the head or on the chart card');
  // the head: title, its "?" directly after it, the chips at the right; no scope line under it
  assert.match(card, /<span style="margin:0; font-size:18px; font-weight:800; letter-spacing:-0\.01em; color:var\(--h2h-text\);">Market edge<\/span><span style="position:relative; display:flex;"><span class="x-help"/);
  assert.deepEqual([...card.matchAll(/data-frchip="([^"]+)"[^>]*><span>([^<]+)<\/span>/g)].map(x => x[1] + ':' + x[2]), ['Surface:All surfaces', 'Window:Last 24 months', 'Format:All formats', 'Court speed:All speeds']);
  assert.doesNotMatch(text(card), /closing prices|Price sensitivity/, 'no scope line, no sub-head');
  // "Return at a flat 1% stake" carries its "?" directly after it
  assert.match(card, /Return at a flat 1% stake<\/span><span style="position:relative; display:flex;"><span class="x-help"/);
  // the Window menu: three windows; Last 52 weeks writes the scope 'l52'
  h.state.frOpen = 'market:Window';
  const mh = h.call(h.marketCard, { market: h.call(h.marketVals, A, A, h.state), a: A, b: A });
  const menu = mh.slice(mh.indexOf('data-frmenu="market:Window"'));
  assert.deepEqual([...menu.matchAll(/data-frmopt="([^"]+)"/g)].map(x => x[1]), ['w52', 'm24', 'career']);
  const hid = /data-frmopt="w52" class="seg" data-hid="(\d+)"/.exec(menu)[1];
  h.state.mScope = 'career'; h.X.handlers()[+hid]();
  assert.equal(h.state.mScope, 'l52'); assert.equal(h.state.frOpen, null);
  // Surface / Format / Court speed filter the rows (state.meSurf / meFmt / meSpd)
  const B = playerWith(rowsOf([[20, 1.10, true], [21, 1.10, true], [22, 1.10, false]]).map((r, i) => Object.assign(r, { surface: i ? 'Hard' : 'Clay', tourn: i === 2 ? 'US Open' : 'Basel', round: 'R32' })));
  B._cSt.rows.win = B._cSt.rows;
  const nb = S => h.call(h.marketVals, B, B, S).MM[0].priced.length;
  assert.equal(nb({}), 3);
  assert.equal(nb({ meSurf: 'Clay' }), 1, 'Surface');
  assert.equal(nb({ meFmt: 5 }), 1, 'Format: the US Open main draw is best of five');
  assert.equal(nb({ meFmt: 3 }), 2);
});

test('Return chart: each line spans that player\'s own matches (cChartModel), A blue / B white 2px, break even the 60% rule, dotted horizontal guides; a band click filters both lines', () => {
  const h = page();
  const A = playerWith(rowsOf([[300, 1.6, true], [200, 1.6, false], [20, 1.6, true]]), 'A. One');
  const B = playerWith(rowsOf(Array.from({ length: 10 }, (_, i) => [330 - i * 33, 2.4, i % 2 === 0])), 'B. Two');
  const { m, html: card } = marketOf(h, A, B, { mScope: 'career' });
  const C = m.chart;
  assert.deepEqual(C.a.pts.map(p => Math.round(p[0])), [0, 333, 667, 1000], 'A: break even + 3 matches across the full plot');
  assert.equal(C.b.pts.length, 11); assert.equal(C.dateOf, 1, 'the dates follow the longer series');
  const ref = core.chartModel(m.ser[0], m.ser[1], 'career');
  assert.deepEqual([C.lo, C.hi, C.zeroY], [ref.lo, ref.hi, ref.zeroY], 'y = MarketEdgeCore.chartModel\'s own range');
  assert.match(card, new RegExp(`<path data-h2h-series="a" d="[^"]+" fill="none" stroke="${re(BLUE)}" stroke-width="2"`));
  assert.match(card, new RegExp(`<path data-h2h-series="b" d="[^"]+" fill="none" stroke="${re(WHITE)}" stroke-width="2"`));
  assert.match(card, /stroke="color-mix\(in srgb, var\(--h2h-white\) 60%, transparent\)" stroke-width="1\.5"/, 'break even');
  const guides = [...card.matchAll(/<line [^>]*stroke-dasharray="2 6"[^>]*>/g)].map(x => x[0]);
  assert.ok(guides.length >= 2, 'dotted guides');
  guides.forEach(l => { assert.equal(/y1="([^"]+)"/.exec(l)[1], /y2="([^"]+)"/.exec(l)[1], 'horizontal'); assert.match(l, /stroke="color-mix\(in srgb, var\(--h2h-white\) 12%, transparent\)"/); });
  assert.match(text(card.slice(card.indexOf('Return at a flat'))), /Break even/);
  h.state.frOpen = 'help:marketchart';   // owner 2026-11-30: the chart "?" is a click box
  assert.match(marketOf(h, A, B, { mScope: 'career' }).html, /Each line spans that player’s own matches; the dates follow B\. Two’s\./);
  h.state.frOpen = null;
  // a band click filters both series to that band; the chip names it and "All bands" clears it
  const X = playerWith(rowsOf([[20, 1.10, true], [30, 1.10, true], [40, 3.0, false], [50, 3.0, true]]));
  const all = h.call(h.marketVals, X, X, {}), one = h.call(h.marketVals, X, X, { mBand: core.bandOf(3.0) });
  assert.equal(all.ser[0].length, 5); assert.equal(one.ser[0].length, 3); assert.equal(one.ser[0][2].c, 100);
  assert.match(text(h.call(h.marketCard, { market: one, a: X, b: X })), /Priced 3\.00–3\.99 All bands/);
  // founder 2026-12-11: a band chosen on ONE player's table draws the other player in the OPPOSITE rung of the ladder
  // (the prices he gets when the first is priced there), never the same band
  const Y = playerWith(rowsOf([[20, 1.10, true], [30, 1.10, true], [40, 3.0, false], [50, 3.0, true], [60, 1.45, true]]), 'Y. Other');
  const b3 = core.bandOf(3.0), opp = core.BANDS.length - 1 - b3;
  const mir = h.call(h.marketVals, X, Y, { mBand: b3, mBandSide: 0 });
  assert.equal(String(mir.bandBy), String([b3, opp])); assert.equal(opp, core.bandOf(1.45), '3.00–3.99 sits against 1.36–1.50');
  assert.equal(mir.ser[0].length, 3, 'the chosen player: his two matches at 3.00');
  assert.equal(mir.ser[1].length, 2, 'the other player: his one match at 1.45, not his two at 3.00');
  const flip = h.call(h.marketVals, X, Y, { mBand: b3, mBandSide: 1 });
  assert.equal(String(flip.bandBy), String([opp, b3])); assert.equal(flip.ser[0].length, 0, 'X has no match at 1.36–1.50');
  assert.match(text(h.call(h.marketCard, { market: mir, a: X, b: Y })), /3\.00–3\.99 · Y\. Other 1\.36–1\.50 All bands/);
});

// ════════════════════════════════════════ Record against each style ════════════════════════════════════════
const SIN = { key: '2072', full: 'J. Sinner', short: 'J. Sinner', mono: 'JS' }, ALC = { key: '2382', full: 'C. Alcaraz', short: 'C. Alcaraz', mono: 'CA' };
function styleView(rowsA, rowsB, o) {
  const opt = o || {};
  return { a: opt.a || SIN, b: opt.b || ALC, styles: { sides: [
    { p: opt.a || SIN, oth: opt.othA || null, R: Object.assign({ state: 'ready', oppLab: opt.labA || 'All Court Elite', avg: opt.avgA == null ? 50 : opt.avgA, rows: rowsA }, opt.RA || {}) },
    { p: opt.b || ALC, oth: opt.othB || null, R: Object.assign({ state: 'ready', oppLab: opt.labB || 'Big Server', avg: opt.avgB == null ? 55 : opt.avgB, rows: rowsB }, opt.RB || {}) }],
    arch: opt.arch || ['All Court Elite', 'All Court Elite'] } };
}
const recRow = (ago, won, extra) => Object.assign({ won, opponent: 'Player ' + ago, surface: 'hard', tournament: 'Basel', result: won ? '6-4 6-4' : '4-6 4-6', date: iso(day0 - ago), round: 'R32' }, extra || {});
// his matches against every OTHER style (stylesVals' side.oth): w wins of n, dated inside the last 52 weeks
const othRows = (w, n) => Array.from({ length: n }, (_, i) => recRow(30 + i, i < w, { opponent: 'Other ' + i }));
// the three tiles (Record · Win rate · Vs other styles, 20 Nov §6) of each player's record card
const styleCards = h => [...h.matchAll(/<div style="display:grid; grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\) minmax\(0,1\.2fr\);[\s\S]*?(?=<div style="display:flex; flex-direction:column; gap:9px;">)/g)].map(x => text(x[0]));

test('round 7 (final design 2026-11-26, replaces founder ruling 2\'s Career default): Record against each style opens on Last 52 weeks; Window = Last 52 weeks (364 days) · Last 24 months · Career; chips Surface · Window · Format · Court speed, no Filters panel', () => {
  const h = page({ db: DB });
  assert.equal(h.state.psRecWin, 'w52', 'the page state opens on Last 52 weeks');
  const rows = [recRow(20, true), recRow(200, true), recRow(500, false), recRow(1000, true), recRow(1500, true)];
  const card = h.call(h.stylesCard, styleView(rows, []));
  assert.match(text(card), /^Record against each style \? All surfaces Last 52 weeks All formats All speeds /);
  assert.deepEqual([...card.matchAll(/data-frchip="([^"]+)"/g)].map(x => x[1]), ['Surface', 'Window', 'Format', 'Court speed']);
  assert.doesNotMatch(card, /x-filt|Reset filters|>Filters</, 'the Filters button and panel are gone');
  // founder 2026-11-27 ("both"): every card shows Last 52 weeks (block 0) AND Career (block 1); the Window chip sets the list
  assert.match(styleCards(card)[0], /^Record 2–0 /, 'Last 52 weeks = 364 days');
  assert.match(styleCards(card)[1], /^Record 4–1 /, 'Career = every row, in the same card');
  assert.deepEqual([...card.matchAll(/data-style-win="([^"]+)"/g)].map(x => x[1]), ['Last 52 weeks', 'Career', 'Last 52 weeks', 'Career']);
  assert.match(text(card), /Showing 2 of 2/, 'the list follows the Window chip (Last 52 weeks)');
  h.state.psRecWin = 'm24';
  assert.match(text(h.call(h.stylesCard, styleView(rows, []))), /Showing 3 of 3/, 'Last 24 months = the same day two years back');
});

test('Record vs style (20 Nov §6): three tiles; under 5 no rate, 5–9 the rate white with a "small sample" hover, 10+ white; Vs other styles = his win % v this style − HIS OWN win % v every other style (same filters, walkovers out, 5+ each), signed, a bar from the centre', () => {
  const h = page({ db: DB });
  const O = othRows(10, 20);   // 10–10 against every other style → 50%
  const four = [recRow(10, true), recRow(11, true), recRow(12, true), recRow(13, false)];
  assert.equal(styleCards(h.call(h.stylesCard, styleView(four, [], { othA: O })))[0], 'Record 3–1 Win rate — Vs other styles —', 'n 4: record only');
  const seven = four.concat([recRow(14, true), recRow(15, true), recRow(16, false)]);
  const c7 = h.call(h.stylesCard, styleView(seven, [], { othA: O, avgA: 99 }));
  assert.equal(styleCards(c7)[0], 'Record 5–2 Win rate 71% Vs other styles +21 pts', 'the tour matrix average (avg 99) is never read');
  assert.match(c7, /title="Small sample · n=7"/);
  assert.match(c7, /font-size:20px; font-weight:700; line-height:1; color:var\(--h2h-white\);">71%</, '5–9: the rate stays white as the design (founder 2026-11-19); the hover says small sample');
  assert.match(c7, /color:var\(--h2h-up\);">\+21 pts</, 'founder 2026-11-17: the gap keeps its sign colour at n 5–9');
  const ten = Array.from({ length: 10 }, (_, i) => recRow(10 + i, i < 7));   // 7–3 → 70%
  const c10 = h.call(h.stylesCard, styleView(ten, [], { othA: O }));
  assert.equal(styleCards(c10)[0], 'Record 7–3 Win rate 70% Vs other styles +20 pts');
  assert.match(text(c10), /He wins 50% against all other styles/);
  assert.match(c10, /font-size:20px; font-weight:700; line-height:1; color:var\(--h2h-white\);">70%</, '10+: white');
  assert.match(c10, /color:var\(--h2h-up\);">\+20 pts</);
  // the tiles: inner tone, 6% edge, r11, 14/8; labels 11.5/600 grey; the record figure white
  assert.equal((c10.match(/background:var\(--h2h-inner\); border:1px solid color-mix\(in srgb, var\(--h2h-white\) 6%, transparent\); border-radius:11px; padding:14px 8px;/g) || []).length, 12, 'three tiles per window, two windows per card, two cards');
  assert.match(c10, /<span style="font-size:11\.5px; font-weight:600; color:var\(--h2h-grey\);">Record<\/span><span style="[^"]*color:var\(--h2h-white\);">7–3</);
  assert.match(c10, /border:1px solid color-mix\(in srgb, var\(--h2h-white\) 14%, transparent\); border-radius:12px; padding:20px 20px 18px;/, 'the record card edge 14%');
  // the bar: from the centre tick, width = |gap| / 40 × 46%, capped at 46%
  assert.match(c10, /top:4px; height:6px; border-radius:2px; background:var\(--h2h-up\); left:50\.0%; width:23\.0%;/);
  const lose = h.call(h.stylesCard, styleView(Array.from({ length: 12 }, (_, i) => recRow(10 + i, i < 2)), [], { othA: othRows(12, 20) }));
  assert.match(lose, /background:var\(--h2h-down\); left:4\.0%; width:46\.0%;/, '17% − 60% = −43 pts: capped at 46%, toward the left');
  // the other-styles rows follow the same filters: a Last 52 weeks window drops the 400-day half
  const Ow = othRows(10, 10).concat(Array.from({ length: 10 }, (_, i) => recRow(400 + i, false, { opponent: 'Old ' + i })));
  const cw = styleCards(h.call(h.stylesCard, styleView(ten, [], { othA: Ow })));
  assert.match(cw[0], /Vs other styles −30 pts/, 'Last 52 weeks cuts both sides');
  assert.match(cw[1], /Vs other styles \+20 pts/, 'Career reads every row');
  // fewer than 5 against other styles → no rate, no gap
  const c4 = h.call(h.stylesCard, styleView(ten, [], { othA: othRows(3, 4) }));
  assert.equal(styleCards(c4)[0], 'Record 7–3 Win rate 70% Vs other styles —');
  assert.match(text(c4), /Too few matches against other styles for a rate/);
});
test('Record vs style (20 Nov §6): stylesVals builds "other styles" from his own shard — every archetype but the opponent\'s, walkovers out', () => {
  const h = page({ db: DB, globals: { ps2Record: (m, i) => ({ state: 'ready', oppLab: 'Big Server', rows: [], avg: 50 }), ppStyleFor: () => null } });
  const A = { key: 'a', full: 'A. One', short: 'A. One', styleMeetings: { 'Big Server': [recRow(1, true)], 'Counterpuncher': [recRow(2, true), recRow(3, false)], 'Solid Baseliner': [recRow(4, true), Object.assign(recRow(5, true), { result: 'w/o' })] } };
  const B = { key: 'b', full: 'B. Two', short: 'B. Two', styleMeetings: null };
  h.need('ps2IsWalkover');   // the page's own walkover rule (a typeof guard would hide its absence)
  const v = h.call(h.stylesVals, A, B, {});
  assert.deepEqual(Array.from(v.sides[0].oth, r => r.date), [recRow(2, true).date, recRow(3, false).date, recRow(4, true).date], 'the opponent\'s style and the walkover are out');
  assert.equal(v.sides[1].oth, null, 'no shard → no other-styles rate');
});

test('Record vs style filters: Window by the row date, Surface by the row surface, Court speed by the profile\'s one speed rule; a row with no speed rating leaves a picked speed and is counted', () => {
  const ppv2 = { speedRowOf: r => r, speedBandForRow: r => (r.event === 'Basel' ? { key: 'fast', label: 'Fast' } : r.event === 'Rome' ? { key: 'slow', label: 'Slow' } : null) };
  const h = page({ db: DB, ppv2 });
  const rows = [recRow(20, true), recRow(30, true, { surface: 'clay', tournament: 'Rome' }), recRow(400, false), recRow(40, true, { tournament: 'Nowhere' })];
  const st = S => { Object.assign(h.state, S); return /^Record (\S+)/.exec(styleCards(h.call(h.stylesCard, styleView(rows, [])))[0])[1]   /* founder 2026-12-11: the first block IS the chosen window (Career alone on Career) */; };
  assert.equal(st({ psRecWin: 'career', psRecSurf: 'all', psSpeed: 'all' }), '3–1');
  assert.equal(st({ psRecWin: 'w52' }), '3–0', 'Last 52 weeks drops the 400-day row');
  assert.equal(st({ psRecWin: 'career', psRecSurf: 'clay' }), '1–0');
  assert.equal(st({ psRecSurf: 'all', psSpeed: 'fast' }), '1–1', 'Basel only');
  const c = h.call(h.stylesCard, styleView(rows, []));
  assert.match(c, /title="1 with no court-speed rating left out"/, 'Nowhere has no speed rating');
  assert.deepEqual([...c.matchAll(/data-frchip="([^"]+)"[^>]*><span>([^<]+)<\/span>/g)].map(x => x[1] + ':' + x[2]), ['Surface:All surfaces', 'Window:Career', 'Format:All formats', 'Court speed:Fast'], 'the chips show the picks');
  // round 7: Format filters the real matches (a Grand Slam main draw = best of five, xBoOf)
  const slam = rows.concat([recRow(50, false, { tournament: 'US Open', round: 'R16' }), recRow(60, true, { tournament: 'US Open', round: 'Qualifying' })]);
  const fm = S => { Object.assign(h.state, S); return /^Record (\S+)/.exec(styleCards(h.call(h.stylesCard, styleView(slam, [])))[0])[1]   /* founder 2026-12-11: the first block IS the chosen window (Career alone on Career) */; };
  assert.equal(fm({ psRecWin: 'career', psRecSurf: 'all', psSpeed: 'all', psRecFmt: 'all' }), '4–2');
  assert.equal(fm({ psRecFmt: 5 }), '0–1', 'the US Open main-draw match only');
  assert.equal(fm({ psRecFmt: 3 }), '4–1', 'qualifying at a Slam is best of three');
  h.state.psRecFmt = 'all';
});

// The style-meeting rows are a SYNTHETIC fixture in the shard's shape (the committed style-meetings/*.json is rewritten
// daily by the Styles bot): frozen copies of Sinner's 2025 finals v Alcaraz as the shard carried them (edition-start
// dates, the shard's own oddsSelf / oddsOpp = the defect's input); the Database rows are the committed database-yield.json.
const STYLE_ROWS = () => [
  { won: true, opponent: 'Carlos Alcaraz', surface: 'hard', tournament: 'ATP Finals', result: '7-6(4) 7-5', date: '2025-11-10', round: 'F', oddsSelf: 1.5, oddsOpp: 2.8 },
  { won: false, opponent: 'Carlos Alcaraz', surface: 'hard', tournament: 'US Open', result: '2-6 6-3 1-6 4-6', date: '2025-08-24', round: 'F', oddsSelf: 1.53, oddsOpp: 2.71 },
  { won: false, opponent: 'Carlos Alcaraz', surface: 'hard', tournament: 'Cincinnati Masters', result: '0-5 RET', date: '2025-08-07', round: 'F', oddsSelf: 1.53, oddsOpp: 2.71 },
  { won: true, opponent: 'Carlos Alcaraz', surface: 'grass', tournament: 'Wimbledon', result: '4-6 6-4 6-4 6-4', date: '2025-06-30', round: 'F', oddsSelf: 1.85, oddsOpp: 2.07 },
  { won: false, opponent: 'Carlos Alcaraz', surface: 'clay', tournament: 'Roland Garros', result: '6-4 7-6(4) 4-6 6-7(3) 6-7(2)', date: '2025-05-26', round: 'F', oddsSelf: 1.63, oddsOpp: 2.43 },
  { won: false, opponent: 'Carlos Alcaraz', surface: 'clay', tournament: 'Rome Masters', result: '6-7(5) 1-6', date: '2025-05-05', round: 'F', oddsSelf: 1.63, oddsOpp: 2.43 }];
// the fixture rows are 2023–2025 matches: the Career window (round 7 opens the box on Last 52 weeks)
const styleLedger = (h, rows, p) => { h.state.styleAAll = true; h.state.psRecWin = 'career'; return ledgerRows(h.call(h.stylesCard, styleView(rows, [], { a: p || SIN }))); };
test('fix 2: the career-match ledger prices Sinner\'s meetings from the Database — US Open 2025 F 1.81 / 2.12, Roland Garros 2025 F 1.88 / 2.03 (synthetic shard rows)', () => {
  const led = styleLedger(page({ db: DB }), STYLE_ROWS());
  const at = (d, sc) => led.find(t => t.startsWith(d) && t.includes(sc));
  assert.match(at('24.08.', '2-6, 6-3, 1-6, 4-6'), /F 2-6, 6-3, 1-6, 4-6 1–3 1\.81 2\.12 ›$/, 'US Open 2025 F = the archive, not the shard\'s 1.53 / 2.71');
  assert.match(at('26.05.', '6-7(2)'), / 1\.88 2\.03 ›$/, 'Roland Garros 2025 F = the archive, not Rome\'s 1.63 / 2.43');
  assert.match(at('05.05.', '6-7(5), 1-6'), / 1\.63 2\.43 ›$/, 'Rome 2025 F keeps its own price');
  assert.match(at('07.08.', '0–5'), /0–5 ret\. — 1\.53 2\.71 ›$/, 'Cincinnati 2025 F: the retirement priced on the join, sets "—", "0–5 ret." (en dash)');
  assert.match(styleLedger(page({ db: DB_ONLY }), STYLE_ROWS()).find(t => t.startsWith('07.08.')), / — — ›$/, 'control: the Database rows alone void it → dash');
  const led0 = styleLedger(page({ db: null }), STYLE_ROWS());
  assert.equal(led0.length, 6);
  assert.ok(led0.every(t => / — — ›$/.test(t)), 'no Database yet → dashes, never the shard\'s prices');
  // Sets = "pS–oS" (en dash, no spaces); the score is never cut (wraps between sets)
  assert.ok(led.filter(t => !/ret\./.test(t)).every(t => / \d–\d /.test(t)) && !led.some(t => /\d - \d/.test(t)));
  const h = page({ db: DB }); h.state.styleAAll = true; h.state.psRecWin = 'career';
  const c = h.call(h.stylesCard, styleView(STYLE_ROWS(), []));
  const scores = [...c.matchAll(/<span title="[^"]*" style="font-family:'IBM Plex Mono',monospace; font-size:11\.5px; color:var\(--h2h-soft\);([^"]*)">/g)].map(x => x[1]);
  assert.equal(scores.length, 6); scores.forEach(s => { assert.match(s, /white-space:normal;/); assert.doesNotMatch(s, /ellipsis|overflow:hidden|nowrap/); });
});
test('review 2 (c): the career-match ledger joins through the career-history date — Djokovic v Vacherot, Shanghai 2025 SF (shard 24.09) = 1.14 / 6.68', () => {
  const rows = () => [{ won: false, opponent: 'Valentin Vacherot', surface: 'hard', tournament: 'Shanghai Masters', result: '3-6 4-6', date: '2025-09-24', round: 'Semi-finals' }];
  const DJ = { key: '1905', full: 'N. Djokovic', short: 'N. Djokovic', mono: 'ND' };
  const career = { 1905: [{ date: '2025-10-11', tournament: 'Shanghai', round: 'Semi-finals', opponent: 'V. Vacherot', won: false, eventKey: 12160001, level: 'atp' }] };
  assert.match(styleLedger(page({ db: DB, careers: career }), rows(), DJ)[0], / 1\.14 6\.68 ›$/);
  assert.match(styleLedger(page({ db: DB, careers: {} }), rows(), DJ)[0], / — — ›$/, 'control: no career store → 17 days past the window, a dash');
});
const LAJ_DB = { meta: { rounds: ['Quarterfinals'] }, rows: [[20230217, 0, 1, 0, 0, 1.17, 6.20, 1, 0], [20230224, 0, 1, 0, 0, 1.15, 6.61, 1, 0]],
  names: [['Alcaraz C.', 'Lajovic D.'], ['Alcaraz C.', 'Lajovic D.']] };
const LAJ_ROWS = () => [{ won: true, opponent: 'Dusan Lajovic', surface: 'clay', tournament: 'Rio De Janeiro', result: '6-4 6-4', date: '2023-02-20', round: 'Quarter-finals' },
  { won: true, opponent: 'Dusan Lajovic', surface: 'clay', tournament: 'Buenos Aires', result: '6-4 6-2', date: '2023-02-13', round: 'Quarter-finals' }];
const LAJ_CAREER = { 2382: [{ date: '2023-02-18', tournament: 'Buenos Aires', round: 'Quarter-finals', opponent: 'D. Lajovic', won: true, eventKey: 1, level: 'atp' },
  { date: '2023-02-24', tournament: 'Rio de Janeiro', round: 'Quarter-finals', opponent: 'D. Lajovic', won: true, eventKey: 2, level: 'atp' }] };
test('review 3: a start-dated style row takes its own week, never the week before — Alcaraz v Lajovic, Rio 2023 = 1.15 / 6.61, Buenos Aires = 1.17 / 6.20', () => {
  const led = styleLedger(page({ db: LAJ_DB, careers: LAJ_CAREER }), LAJ_ROWS(), ALC);
  assert.match(led.find(t => t.startsWith('20.02.')), / 1\.15 6\.61 ›$/, 'Rio');
  assert.match(led.find(t => t.startsWith('13.02.')), / 1\.17 6\.20 ›$/, 'Buenos Aires');
});
test("review 3: the archive's \"O Connell C.\" joins our C. O'Connell (Sinner, Miami 2024 R16 = 1.06 / 13.39)", () => {
  const db = { meta: { rounds: ['Quarterfinals'] }, rows: [[20240326, 0, 0, 0, 0, 1.06, 13.39, 1, 0]], names: [['Sinner J.', 'O Connell C.']] };
  const career = { 2072: [{ date: '2024-03-26', tournament: 'Miami', round: 'Quarter-finals', opponent: "C. O'Connell", won: true, eventKey: 3, level: 'atp' }] };
  const rows = () => [{ won: true, opponent: "Christopher O'Connell", surface: 'hard', tournament: 'Miami Masters', result: '6-4 6-3', date: '2024-03-20', round: 'Quarter-finals' }];
  assert.match(styleLedger(page({ db, careers: career }), rows())[0], / 1\.06 13\.39 ›$/);
});
test('career-match card: the design\'s grid, six rows then "Show N more matches", grouped by the event\'s ONE name, A ring blue / B ring white', () => {
  const h = page({ db: DB });
  const rows = Array.from({ length: 8 }, (_, i) => recRow(10 + i * 3, i % 2 === 0, { tournament: i < 4 ? 'Shanghai' : 'ATP Finals' }));
  const c = h.call(h.stylesCard, styleView(rows, []));
  assert.equal(ledgerRows(c).length, 6, 'six rows');
  assert.match(text(c), /Showing 6 of 8/);
  assert.match(text(c), /Show 2 more matches/);
  assert.match(c, new RegExp(`grid-template-columns:${re(LEDGER_COLS)}; gap:0 10px; align-items:center; padding:8px 18px; background:var\\(--h2h-card\\); border-top:1px solid color-mix\\(in srgb, var\\(--h2h-white\\) 6%, transparent\\);`), 'the column head on the design grid, card tone (CHANGES 2026-11-18 §3)');
  // the price column head: the player's initials, 24px, 1px 14% edge (20 Nov §8), no ring, never a photo (DF L559; founder ruling 10)
  assert.match(c, /<span class="x-avmini" title="J\. Sinner’s closing price" style="justify-self:end; width:24px; height:24px; border-radius:50%; border:1px solid color-mix\(in srgb, var\(--h2h-white\) 14%, transparent\);[^"]*font-size:9\.5px;[^"]*">JS<\/span>/);
  // the card head (founder 2026-11-19, replaces ruling 10 here): the player's avatar, photo when stored, NO blue / white ring
  assert.match(c, /<span class="x-av"  style="[^"]*width:38px; height:38px; border-radius:50%; background:var\(--h2h-raised\); box-shadow:none;[^"]*"><span class="x-av__i"[^>]*font-size:13px;[^>]*>JS<\/span>(<img[^>]*>)?<\/span><div[^>]*><span[^>]*>J\. Sinner<\/span><span[^>]*>(Career matches|Last 52 weeks, matches|Last 24 months, matches) against/);
  assert.match(text(c), /Shanghai Masters Hard · Masters 1000/, 'the group header prints the one event name (sfEventName)');
  assert.ok(!/>Shanghai</.test(c), 'never the raw key');
  assert.deepEqual(ringOf(c).slice(0, 2), [BLUE, WHITE], 'card A ring blue, card B ring white');
});

// ════════════════════════════════════════ Tournament record ════════════════════════════════════════
test('Tournament: the record is the profile\'s per-event model (trProfileModel shared with trProfileBacking), priced on the Database join', () => {
  const pm = slice('trProfileModel'), pb = slice('trProfileBacking'), px = slice('trDbJoinPx');
  assert.match(pm, /const P = trModelOf\(hist, \{ ch, cl: null, px: trDbJoinPx\(name, ch\) \}, k, name, clean, names, '', 'ready'\);/);
  assert.match(px, /const J = typeof window !== 'undefined' && window\.H2HPage && window\.H2HPage\.priceJoin;/);
  assert.match(px, /J\(js, \{ full: name \}, null, _sfDbJoin, null, ch\);/);
  assert.ok(!/_fhCl/.test(pm + pb), 'the closes shard prices nothing here');
  assert.match(html, /\n    priceJoin: h2hPriceJoin,\n/, 'the Head to Head page exports THE join');
  assert.match(pm, /y\.won = y\.matches\.filter\(x => x\.won\)\.length; y\.lost = y\.matches\.length - y\.won;/);
  // founder 2026-12-15: the profile's Backing reads the same model with his qualifying matches in (withQ); the Head to
  // Head record below keeps the main-draw model
  assert.match(pb, /const P = trProfileModel\(k, name, t, true\);/);
  assert.ok(!/trModelOf\(/.test(pb), 'one join: trProfileBacking no longer builds its own');
  assert.match(h2h, /trProfileModel\(p\.key, p\.full, x\.t\)/, 'the Tournament record reads that model, per event (single or group mode)');
});
const tmk = o => Object.assign({ wo: false, ret: false, sets: [[6, 4], [6, 4], [6, 4]], pS: 3, oS: 0, src: 'td', surface: 'hard' }, o);
// one event's per-player model P (trProfileModel's shape) → the column the card draws: { p, state, agg } with agg the
// shipped xTrAgg over that one event (single mode, Career window)
function tourView(P, o, h) {
  const opt = o || {};
  const agg = P && h ? h.call(h.xTrAgg, [{ ev: { name: 'US Open', surface: 'Hard', speed: 'Medium' }, P }], null, false) : null;
  return { a: SIN, b: ALC, tourney: { empty: false, selName: 'US Open', query: '', listOpen: !!opt.listOpen, hSearch: 1, hOpen: 2, noMatch: false, grp: false, gLbl: 'courts', TW: 'career',
    backLabel: 'Back to US Open', hBack: 9, hClear: 10, selEv: { name: 'US Open', surface: 'Hard', speed: 'Medium' }, chips: { SF: 'all', SPD: 'all', set() {} },
    options: opt.options || [], info: { name: 'US Open', initial: 'U', location: 'New York, USA', surface: 'Hard', meta: [['Level', 'Grand Slam'], ['Draw', '128 · Bo5'], ['Dates', null], ['Court speed', 'Medium']] },
    cols: [{ p: SIN, agg, state: P ? 'ready' : 'loading' }, { p: ALC, agg: null, state: 'none' }] } };
}
const J = x => JSON.parse(JSON.stringify(x));   // a value from the vm realm, compared by content
const tiles = c => /Best result .*? yield · \d+ bets?(?= )/.exec(text(c))[0];
test('ruling 2026-10-08: the Tournament panel draws ONE model — the ledger shows P.all\'s Database prices and Backing = a flat 1% stake over exactly those priced rows', () => {
  const f = tmk({ mid: 'm1', date: '2025-09-07', won: false, round: 'F', opp: 'C. Alcaraz', sets: [[2, 6], [6, 3], [1, 6], [4, 6]], pS: 1, oS: 3, price: 1.81, oppPrice: 2.12, book: 'P' });
  const sf = tmk({ mid: 'm2', date: '2025-09-05', won: true, round: 'SF', opp: 'F. Auger-Aliassime', price: 1.50, oppPrice: 2.60, book: 'B' });
  const qf = tmk({ mid: 'm3', date: '2025-09-03', won: true, round: 'QF', opp: 'L. Musetti', price: null, oppPrice: null, book: null, src: null });
  const r4 = tmk({ mid: 'm4', date: '2025-09-01', won: true, round: 'R16', opp: 'X. Retiree', ret: true, retSettle: true, price: 1.20, oppPrice: 4.5, book: 'P', pS: 1, oS: 0, sets: [[6, 2], [2, 1]] });
  const all = [f, sf, qf, r4], priced = all.filter(core.inWinner);
  const units = priced.reduce((t, r) => t + core.plCents(r), 0) / 100;   // −1 + 0.50 + 0.20 = −0.30
  const P = { eds: [{ year: '2025', won: 3, lost: 1, rows: all }], all, n: 4, W: 3, L: 1, best: null, sT: 9, sW: 8, played: [{ year: '2025', rows: all }], priced, units };
  const h = page({ db: null });   // no Database rows: the panel never re-joins, it shows P's prices
  const c = h.call(h.tourneyCard, tourView(P, null, h));
  const led = ledgerRows(c);
  assert.equal(led.length, 4);
  assert.match(led[0], / 1\.81 2\.12 ›$/, 'the final: the model row\'s Database price');
  assert.match(led[1], / 1\.50 2\.60 ›$/, 'the semi-final: Bet365');
  assert.match(led[2], / — — ›$/, 'a row the join lacks → dash');
  assert.match(led[3], / 1\.20 4\.50 ›$/, 'the retirement is priced');
  assert.match(tiles(c), /Backing him −0\.3% −10\.0% yield · 3 bets$/, 'every return in % (CHANGES 2026-11-17 §4)');
  assert.equal(led.filter(t => !/ — — ›$/.test(t)).length, 3, 'tile "3 priced" = the ledger\'s priced rows');
  assert.match(c, /color:var\(--h2h-down\); white-space:nowrap;">−0\.3%</, 'a loss in --h2h-down, true minus');
  // control: the same edition with the retirement unpriced sums the two completed rows only: −0.5% · 2 bets
  const r4u = Object.assign({}, r4, { price: null, oppPrice: null, book: null, src: null });
  const P2 = { eds: [{ year: '2025', rows: [f, sf, qf, r4u] }] };
  assert.match(tiles(h.call(h.tourneyCard, tourView(P2, null, h))), /Backing him −0\.5% −25\.0% yield · 2 bets$/);
  // the record head: W–L (en dash) and the rate through the gate (n 4 → the count, no %)
  assert.match(text(c), /J\. Sinner At US Open · since 2025 3–1 4 matches/);
  // the tournament rows: the design grid; Sets "pS–oS"; the score wraps, never cut
  assert.match(led[0], /2-6, 6-3, 1-6, 4-6 1–3 /);
  const sc = [...c.matchAll(/style="font-family:'IBM Plex Mono',monospace; font-size:11\.5px; color:var\(--h2h-soft\);([^"]*)">/g)].map(x => x[1]);
  assert.ok(sc.length >= 4 && sc.every(s => /white-space:normal;/.test(s) && !/ellipsis|overflow:hidden|nowrap/.test(s)), 'scores never cut');
  assert.match(text(c), /C\. Alcaraz has not played US Open\./);
});
test('Tournament tiles (xTrAgg): Best result · Sets won · Last played (the newest PLAYED row by date, never the list position) · Backing', () => {
  const r = tmk({ mid: 'x', date: '2024-09-05', won: false, round: 'SF', opp: 'T. Fritz', price: 1.4, oppPrice: 3.1, book: 'P', pS: 1, oS: 3 });
  const old = tmk({ mid: 'y', date: '2023-09-05', won: true, round: 'F', opp: 'D. Medvedev', price: 1.6, oppPrice: 2.4, book: 'P' });
  const P = { eds: [{ year: '2023', result: 'Won', rows: [old] }, { year: '2024', rows: [r] }, { year: '2026', rows: [] }] };
  const h = page({ db: null });
  assert.equal(tiles(h.call(h.tourneyCard, tourView(P, null, h))), 'Best result Won 2023 Sets won 4–3 57% of sets Last played 2024 lost SF v Fritz Backing him −0.4% −20.0% yield · 2 bets');
  assert.equal(P.eds[0].year, '2023', 'control: the list position would read 2023');
});
test('Tournament default (brief 2026-11-16): an event of THIS week whose posted main draw lists both players, else the most recent event both played; never hard-coded', () => {
  const list = [{ name: 'Wimbledon', a: 10, b: 8, la: 2025, lb: 2025 }, { name: 'Basel', a: 4, b: 2, la: 2023, lb: 2024 }, { name: 'Shanghai', a: 6, b: 5, la: 2025, lb: 2024 }, { name: 'Halle', a: 3, b: 0, la: 2025, lb: null }];
  const week = both => [{ name: 'Swiss Indoors', city: 'Basel', sections: [{ title: 'Main draw', players: (both ? [{ playerKey: 2072 }, { playerKey: 2382 }] : [{ playerKey: 2072 }]) }, { title: 'Qualifying', players: [{ playerKey: 2382 }] }] }];
  const h = page({ globals: { EntryListsTab: { currentWeekRows: () => week(true) } } });
  assert.deepEqual(J(h.call(h.xTourDefault, SIN, ALC, {}, list)), { name: 'Basel', why: 'week' }, 'this week, both in the posted main draw');
  const h2 = page({ globals: { EntryListsTab: { currentWeekRows: () => week(false) } } });
  assert.deepEqual(J(h2.call(h2.xTourDefault, SIN, ALC, {}, list)), { name: 'Wimbledon', why: 'recent' }, 'one only in qualifying → the most recent event both played (2025 / 2025)');
  const h3 = page({ globals: { EntryListsTab: null } });
  assert.deepEqual(J(h3.call(h3.xTourDefault, SIN, ALC, {}, list.slice(1))), { name: 'Shanghai', why: 'recent' }, 'the later of the pair\'s last years (2024 v 2023)');
  assert.deepEqual(J(h3.call(h3.xTourDefault, SIN, ALC, {}, [list[3]])), { name: 'Halle', why: 'one' }, 'no shared event → the first listed');
});
test('Tournament picker: a search input (no <select>) on the design menu — raised, 10% edge, radius 12, max 300, the menu shadow', () => {
  const h = page({ db: null });
  const c = h.call(h.tourneyCard, tourView(null, { listOpen: true, options: [{ name: 'US Open', label: 'US Open', meta: 'Hard · Grand Slam', selected: true, hPick: 5 }, { name: 'Halle', label: 'Halle', meta: '', selected: false, hPick: 6 }] }));
  assert.match(c, /<input class="h2hin" id="h2h-input-tour"[^>]*placeholder="Search a tournament…"[^>]*style="background:var\(--h2h-inner\); border:1px solid color-mix\(in srgb, var\(--h2h-white\) 6%, transparent\); border-radius:10px; height:28px;/, 'round 7: the search sits in the head, 28px high');
  assert.match(c, /<div role="listbox" style="position:absolute; top:calc\(100% \+ 6px\); left:0; right:0; min-width:260px; z-index:45; background:var\(--h2h-raised\); border:1px solid color-mix\(in srgb, var\(--h2h-white\) 10%, transparent\); border-radius:12px; padding:6px;[^"]*box-shadow:var\(--h2h-shadow-menu\); max-height:300px; overflow:auto;/);
  assert.match(c, /role="option" aria-selected="true"[^>]*background:var\(--h2h-card\);/);
  // round 7 (final design 2026-11-26): one head line — title · search · "Clear tournament" · the Surface / Court speed chips,
  // FIXED by the picked tournament (grey, no caret, not clickable); no Window filter, no filter box
  assert.match(c, /<span class="seg" data-hid="10" data-tr-clear title="[^"]*" style="[^"]*color:var\(--h2h-blue\);[^"]*">Clear tournament<\/span>/);
  const chips = [...c.matchAll(/<span data-frchip="([^"]+)" class="([^"]*)"([^>]*)title="([^"]+)" style="([^"]*)"><span>([^<]+)<\/span>(<span[^>]*><\/span>)?<\/span>/g)];
  assert.deepEqual(chips.map(x => [x[1], x[6], x[2], x[4], !!x[7]]), [['Surface', 'Hard', '', 'Surface · set by the tournament', false], ['Court speed', 'Medium', '', 'Court speed · set by the tournament', false]]);
  chips.forEach(x => { assert.doesNotMatch(x[3], /data-hid/, 'a fixed chip has no handler'); assert.match(x[5], /color:var\(--h2h-grey\); cursor:default;/); });
  assert.doesNotMatch(c, /data-frchip="Window"|>Last 24 months</, 'no Window filter: every year on record');
  assert.ok(!/<select/i.test(c) && !/<select/i.test(h2h.slice(h2h.indexOf('==== H2H REBUILD'))), 'no native <select> in the rebuilt page');
});
test('Tournament levels read as the ledgers write them: the catalog\'s ATP 1000 = "Masters 1000"', () => {
  const h = page();
  assert.equal(h.cLevel({ category: 'ATP 1000' }), 'Masters 1000');
  assert.equal(h.cLevel({ category: 'Grand Slam' }), 'Grand Slam');
  assert.equal(h.cLevel({ category: 'ATP 500' }), 'ATP 500');
  assert.equal(h.cLevel(null), null);
});
test('formatting: true minus and an explicit sign on returns (in %, never u — CHANGES 2026-11-17 §4), en dash in every record', () => {
  const h = page();
  assert.equal(h.call(() => h.run("meSg(-0.4, 1, '%')")), '−0.4%');
  assert.equal(h.call(() => h.run("meSg(2, 1, '%')")), '+2.0%');
  const rebuilt = h2h.slice(h2h.indexOf('==== H2H REBUILD'));
  assert.ok(rebuilt.includes("w + '–' + l") && rebuilt.includes("A.W + '–' + A.L"));
  assert.ok(!/(?:meSg|sg)\([^)]*'u'\)/.test(rebuilt), 'no return is signed in units anywhere in the rebuilt page');
  // set scores keep the site's "6-4" (house style); no other figure is built with a hyphen-minus
  const noScores = rebuilt.replace(/q\[0\] \+ '-' \+ q\[1\]|r\.sets\[0\]\[0\] \+ '-' \+ r\.sets\[0\]\[1\]|' - '/g, '');
  assert.ok(!/'-' \+ |\+ '-'/.test(noScores), 'no hyphen-minus built into a figure');
});
