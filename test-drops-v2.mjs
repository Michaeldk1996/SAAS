// Dropping Odds — final design (handoff design_handoff_dropping_odds_final_2026-11-27, LOCKED; founder rulings 2026-11-28)
// on the v2 model (sharp vs soft, founder 2026-11-23). The desktop page and the price history box are the design file's
// markup, compiled into drops-page.js (dc/compile.mjs: dcDesk / dcDrawer) and filled by the ported view logic
// (pageVals / drawerVals); the phone page is the file's isMob block, compiled the same way (dcMob).
// Executed on a frozen slice of the real drops feed (tools/fixtures/drops-v2.json, captured 23 Nov 2026) plus one
// synthetic ATP selection with a board card and a Pinnacle chart. Rules: .claude/rules/drops.md.
// Mutants: tools/test-drops-v2-mutants.js (DROPSV2_SRC / DROPSV2_CSS swap in a mutated copy).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const read = (f) => fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8');
const SRC = process.env.DROPSV2_SRC ? fs.readFileSync(process.env.DROPSV2_SRC, 'utf8') : read('drops-page.js');
const CSS = process.env.DROPSV2_CSS ? fs.readFileSync(process.env.DROPSV2_CSS, 'utf8') : read('drops-page.css');
const FIX = JSON.parse(read('tools/fixtures/drops-v2.json'));
const NOW = Date.parse(FIX.now);
const H = 3600e3;
const DEVIG = createRequire(import.meta.url)('./devig.js');
const M = (() => { const mod = { exports: {} }; vm.runInNewContext(SRC, { module: mod, window: { Devig: DEVIG }, Intl, Date, Math, JSON, String, Number, Object, Array, isFinite, parseFloat, RegExp }); return mod.exports; })();

// the synthetic ATP selection: Alan Alpha v Bruno Beta, Pinnacle 2.12 -> 1.46 on the board card (README's own example)
const iso = (h) => new Date(NOW - h * H).toISOString();
const ATP_ROW = { id: 'syn-1', book: 'Bet105', line: 'Match Winner', tier: 'ATP', playerA: 'Alan Alpha', playerB: 'Bruno Beta', side: 'Alan Alpha',
  open: { at: iso(20), price: '2.15' }, latest: { at: iso(2), price: '1.47' }, detectedAt: iso(2), scheduledStart: iso(-6),
  match: { status: 'not_started', eventKey: '999' } };
const ATP_LINE = { key: 'alpha|beta|alpha', playerA: 'Alan Alpha', playerB: 'Bruno Beta', side: 'Alan Alpha', books: {
  Bet105: { side: [[iso(20), 2.15], [iso(6), 1.8], [iso(2), 1.47]], other: [[iso(20), 1.7], [iso(2), 2.7]], lastSeen: iso(0.1) },
  Superbet: { side: [[iso(30), 2.1], [iso(3), 1.5]], other: [], lastSeen: iso(0.1) } } };
const CARD = { id: 'upcoming-999', p1: 'A. Alpha', p2: 'B. Beta', p1Key: 11, p2Key: 22, date: new Date(NOW).toISOString().slice(0, 10), tour: 'ATP Testville', tournamentRound: 'Quarter-finals' };
const CHART = { books: { 'Pinnacle +30s': { p1: [[iso(22), 2.12], [iso(8), 1.9], [iso(4), 1.46]], p2: [[iso(22), 1.8], [iso(4), 2.85]] } },
  meta: { 'Pinnacle +30s': { source: 'Oddspapi', checkedAt: iso(0.2) } } };

function boot({ rows = FIX.rows.concat([ATP_ROW]), lines = FIX.lines.concat([ATP_LINE]), ageS = 10, reachable = true, tz = 'UTC', board = [CARD], width = 1440, archive = null, clock = null, shard = null, atpDefault = false } = {}) {
  const mk = () => { const o = { _h: '', _l: {}, addEventListener(t, f) { (o._l[t] = o._l[t] || []).push(f); }, contains: () => false, querySelectorAll: () => [], querySelector: () => null,
    closest: () => ({ classList: { contains: () => true } }) }; Object.defineProperty(o, 'innerHTML', { get: () => o._h, set: (v) => { o._h = v; } }); return o; };
  const root = mk(), ov = mk(); ov.remove = () => { mounted = false; };
  let mounted = false; const timers = []; const winL = {};
  const status = { generatedAt: new Date(NOW - ageS * 1000).toISOString(), serverNow: new Date(NOW).toISOString(), ageS };
  const res = (b) => ({ status: 200, ok: true, headers: { get: () => '"e"' }, json: async () => b });
  class FD extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return clock ? clock() : NOW; } }
  const sb = {
    document: { readyState: 'complete', activeElement: null, querySelector: () => null, addEventListener() {}, head: { appendChild() {} },
      getElementById: (id) => (id === 'dropsRoot' ? root : id === 'do3Overlay' ? (mounted ? ov : null) : id === 'dropsTabBtn' ? { style: {} } : null),
      body: { appendChild: () => { mounted = true; } }, createElement: (t) => (t === 'style' ? {} : ov) },
    location: { search: '' }, URLSearchParams, Intl, Date: FD, Promise, JSON, Math, String, Number, Object, Array, isFinite, parseFloat, RegExp, Error,
    localStorage: { getItem: () => null }, newsTz: () => tz, matches: board, roundBadgeText: (r) => (r === 'Quarter-finals' ? 'QF' : r),
    cardStartMs: () => NOW + 6 * H, openAnalysisModal: (id) => { sb._opened = id; }, requestAnimationFrame: (f) => f(), innerWidth: width, scrollTo() {},
    newsPlayerName: (k, n) => ({ 11: 'A. Alpha-Profile', 22: 'B. Beta-Profile' }[k] || n), sfEventName: (raw) => (raw === 'ATP Testville' ? 'Testville Open' : raw),
    playerPhotoImg: (k, n) => '<img class="sf-ph" data-key="' + k + '" alt="' + n + '">',
    ensureOddsMovement: async (m) => { m._oddsLoaded = true; m.oddsMovement = { chart: shard ? shard.chart() : CHART }; if (shard) shard.asks++; },
    forgetOddsShard: shard ? (m) => { shard.forgets++; m._oddsLoaded = false; } : undefined,
    fetch: async (u) => { if (!reachable) throw new Error('down'); if (String(u).endsWith('/archive.json')) { if (!archive) throw new Error('no archive'); return res(archive); }
      return res(String(u).endsWith('/status.json') ? status : { schema: 1, windowHours: 72, rows, lines }); },
    setTimeout: (f, ms) => { timers.push(ms); return timers.length; }, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    addEventListener: (t, f) => { winL[t] = f; },
  };
  sb.window = sb;
  vm.runInNewContext(SRC, sb);
  const D = sb.DropsPage, flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
  const act = async (a, v) => { const el = { getAttribute: (k) => (k === 'data-act' ? a : k === 'data-v' ? (v == null ? null : String(v)) : null) };
    root._l.click.forEach((f) => f({ target: { closest: () => el }, stopPropagation() {}, preventDefault() {} })); await flush(); };
  const ev = { stopPropagation() {}, preventDefault() {}, currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 1000 }) } };
  return { D, st: D._state, root, ov, timers, flush, act, sb, winL, ev,
    start: async () => { D._state.S.tierAuto = !!atpDefault;   /* most tests read every tier; the ATP default has its own test */ D.setActive(true); await flush(); D._state.metaSig = null; D.setActive(true); await flush(); return root.innerHTML; } };
}
const sel = (st, re) => st.sels.find((s) => re.test(s.side));
const kinds = (list, btype) => list.map((s) => { const c = M.calc(s.bk); return btype === 'soft' ? c.soft.r : c.sharp; });

test('readings: every %, implied and pts figure from the two prices shown (README rd)', () => {
  const a = M.rd(2.12, 1.46), b = M.rd(5.30, 3.65);
  assert.deepEqual([a.kind, a.d, a.io, a.inn, a.pts], ['drop', 31.1, 47.2, 68.5, 21.3]);
  assert.deepEqual([b.kind, b.d, b.io, b.inn, b.pts], ['drop', 31.1, 18.9, 27.4, 8.5]);
  assert.equal(M.rd(1.423, 1.33).d, M.rd(1.42, 1.33).d, 'computed on the 2 dp prices printed');
  assert.equal(M.rd(2.5, 2.5).kind, 'flat'); assert.equal(M.rd(2.4, 2.6).kind, 'up');
  assert.equal(M.rd(null, 1.58).kind, 'one'); assert.equal(M.rd(null, null).kind, 'none');
});

test('soft reading: the average of soft books with two prices, "n of m soft books down"; prediction markets are never soft', () => {
  const c = M.calc({ Superbet: { first: 4.05, now: 2.92 }, bet365: { first: 4.10, now: 2.90 }, Bet105: { first: 4.0, now: 3.1 }, Polymarket: { first: 4.2, now: 3.3 } });
  assert.equal(c.soft.lead, 'avg'); assert.equal(c.soft.r.o, 4.08); assert.equal(c.soft.r.n, 2.91); assert.equal(c.soft.quotes, 2);
  assert.equal(M.softCount(c), '2 of 2 soft books down'); assert.equal(c.sharp.kind, 'none', 'never the soft figure in the sharp slot');
  assert.equal(c.best.book, 'Polymarket', 'best now across every quoting book and market (the file\'s allNames)');
  assert.equal(JSON.stringify(M.PRED_BOOKS.map((b) => b[0])), '["Polymarket","Kalshi"]');
});

test('prediction market line: a 5-minute time-weighted median drops best-ask flicker and a stray first offer', () => {
  const S = (pts) => pts.map(([t, v]) => ({ t: t * 1000, v }));
  const open = M.smoothMed(S([[0, 1.042], [15, 2.564], [735, 2.041], [1500, 2.04]]), 1800000);
  assert.equal(open[0].v, 2.564, 'a stray first offer held 15 s is not the opening');
  const flick = []; for (let i = 0; i < 40; i++) flick.push([i * 15, i % 4 === 3 ? 2.632 : 2.439]);
  assert.equal(M.smoothMed(S(flick), 600000).length, 1, 'a price that flickers back every minute draws as one level');
  const move = M.smoothMed(S([[0, 2.5], [600, 2.0]]), 1200000);
  assert.equal(JSON.stringify(move.map((p) => p.v)), '[2.5,2]', 'a real move held for minutes still shows');
});

test('feed names: the endpoint\'s Bet365 is read as bet365', () => {
  const sel = M.buildSelections([{ ...ATP_LINE, books: { ...ATP_LINE.books, Bet365: ATP_LINE.books.Bet105 } }], [ATP_ROW], NOW);
  assert.ok(sel.some((x) => x.bk.bet365), 'the feed\'s Bet365 is read as bet365');
});

test('selections: one per match side from the endpoint lines; the side\'s own line wins; roster books only; 24 h quoting; nothing at or after the cut', () => {
  const s = M.buildSelections(FIX.lines, FIX.rows, NOW);
  const ids = new Set(s.map((x) => x.id)); assert.equal(ids.size, s.length, 'one row per selection');
  const v = s.find((x) => /Villanueva/.test(x.side)), o = s.find((x) => /Alcala/.test(x.side));
  assert.ok(v && o, 'both sides of the match'); assert.notDeepEqual(v.bk.Superbet.series, o.bk.Superbet.series);
  assert.ok(s.every((x) => Object.keys(x.bk).every((b) => M.BOOK_NAMES3().includes(b))), 'only books the page has a source for');
  const old = { ...ATP_LINE, books: { Bet105: { ...ATP_LINE.books.Bet105, lastSeen: iso(25) } } };
  assert.equal(Object.keys(M.buildSelections([old], [ATP_ROW], NOW).find((x) => /Alpha/.test(x.side)).bk).length, 0, 'a book not seen for 24 h is not quoting');
  const cut = { ...ATP_ROW, match: { status: 'in_play', liveAt: iso(5) } };
  const c = M.buildSelections([ATP_LINE], [cut], NOW).find((x) => /Alpha/.test(x.side));
  assert.ok(c.bk.Pinnacle.series.every((p) => p.t < NOW - 5 * H), 'every price is before the live start');
  assert.equal(M.isUpcoming(c, NOW), false, 'a started match is not listed (upcoming only, drops.md r2)');
});

test('no vig: each book keeps its real price; its no-vig price (power method on its own two sides) sits beside it', () => {
  const v = M.buildSelections(FIX.lines, FIX.rows, NOW).find((x) => /Villanueva/.test(x.side)), b = v.bk.Superbet;
  const line = FIX.lines.find((l) => l.books && l.books.Superbet && [l.playerA, l.playerB].some((n) => /Villanueva/.test(n)));
  const own = /Villanueva/.test(line.side) ? 'side' : 'other', oth = own === 'side' ? 'other' : 'side';
  const last = (k) => { const a = line.books.Superbet[k].slice().sort((x, y) => Date.parse(x[0]) - Date.parse(y[0])); return +a[a.length - 1][1]; };
  assert.equal(b.now, last(own), 'the real price is untouched');
  assert.ok(Math.abs(b.nv - 1 / DEVIG.fairPair(last(own), last(oth))[0]) < 1e-9, 'no vig = power method on the two latest sides');
  assert.ok(b.nv > b.now, 'the no-vig price is above the real price (the margin taken out)');
  assert.match(M.dcDrawer.toString(), /No vig/, 'the opened card shows a No vig column');
});

test('sort Biggest sharp drop (default): every sharp reading first, by its drop; then the rest by their soft drop', async () => {
  const p = boot(); await p.start();
  const v = M.view(p.st.sels, M.defaults(), NOW);
  assert.match(v.list[0].side, /Alpha/, 'the Pinnacle drop ranks first');
  const sh = kinds(v.list, 'all'), n = sh.filter((r) => r.d != null).length;
  assert.ok(sh.slice(0, n).every((r) => r.d != null), 'every selection with a sharp reading ranks first');
  assert.deepEqual(sh.slice(0, n).map((r) => r.d), sh.slice(0, n).map((r) => r.d).sort((a, b) => b - a));
});

test('sort Biggest soft drop (founder 2026-11-27): the biggest soft drops first, then no move, then soft rises, then no soft reading — never a rise on top', () => {
  const s = M.buildSelections(FIX.lines, FIX.rows, NOW);
  const S = { ...M.defaults(), sort: 'drop', btype: 'soft' }, list = M.view(s, S, NOW).list, r = kinds(list, 'soft');
  const ORDER = { drop: 0, flat: 1, up: 2, one: 3, none: 3 };
  assert.deepEqual(r.map((x) => ORDER[x.kind]), r.map((x) => ORDER[x.kind]).sort((a, b) => a - b), 'drops, then flat, then rises, then no soft reading: ' + r.map((x) => x.kind + (x.d ?? '')).join(' '));
  const d = r.filter((x) => x.kind === 'drop').map((x) => x.d);
  assert.deepEqual(d, d.slice().sort((a, b) => b - a), 'the drops largest first');
  assert.ok(r.some((x) => x.kind === 'up' && x.d < -1) && r.some((x) => x.kind === 'none'), 'the fixture holds rises over 1% and selections with no soft line (the measured case)');
  const up = r.filter((x) => x.kind === 'up').map((x) => x.d);
  assert.deepEqual(up, up.slice().sort((a, b) => b - a), 'rises: the smallest first');
  // Min drop reads the soft reading when the soft sort is on
  const S5 = { ...S, min: 5 }, kept = kinds(M.view(s, S5, NOW).list, 'soft');
  assert.ok(kept.length && kept.every((x) => x.kind === 'drop' && x.d >= 5), 'Min drop 5% under the soft sort keeps only soft drops of 5% or more');
  const sharpOnly = s.filter((x) => M.isUpcoming(x, NOW)).find((x) => { const c = M.calc(x.bk); return c.sharp.kind === 'drop' && c.sharp.d >= 5 && !(c.soft.r.d >= 5); });
  assert.ok(sharpOnly, 'a selection with a sharp drop of 5% or more and a smaller soft reading exists in the fixture');
  assert.ok(M.view(s, { ...M.defaults(), min: 5 }, NOW).list.includes(sharpOnly), 'control: under the sharp sort it passes');
  assert.ok(!M.view(s, S5, NOW).list.includes(sharpOnly), 'its sharp drop does not pass the soft filter');
});

test('Drops in = Pts implied: ranks by the implied shift and switching resets the sort to the drop', async () => {
  const s = M.buildSelections(FIX.lines, FIX.rows, NOW);
  const r = kinds(M.view(s, { ...M.defaults(), unit: 'pts', btype: 'soft' }, NOW).list, 'soft').filter((x) => x.pts != null && x.kind === 'drop').map((x) => x.pts);
  assert.deepEqual(r, r.slice().sort((a, b) => b - a));
  const p = boot(); await p.start();
  p.st.lastV.sortOpts[2].onClick(); assert.equal(p.st.S.sort, 'recent');
  p.st.lastV.unitOpts[1].onClick(); assert.equal(p.st.S.unit, 'pts'); assert.equal(p.st.S.sort, 'drop');
  assert.match(p.st.lastV.hdrBiggest, /^\+\d+\.\d pts$/, 'header Biggest in pts');
});

test('Meaningful only and the Sharp move chip (the file\'s isMean): Pinnacle (Oddspapi, else Bet105 / 0.9956, owner 2026-12-07), moved 5 pts, or 2 pts with half the soft books following', () => {
  const mk = (sh, softDown) => ({ sharp: sh, soft: { quotes: 2, down: softDown } });
  assert.equal(M.isMean(mk(M.rd(2.12, 1.46), 0)), true, '21 pts');
  assert.equal(M.isMean(mk(M.rd(2.0, 1.9), 1)), true, '2.6 pts, 1 of 2 soft down');
  assert.equal(M.isMean(mk(M.rd(2.0, 1.9), 0)), false, '2.6 pts, no soft follows');
  assert.equal(M.isMean(mk(M.rd(2.0, 1.97), 2)), false, 'under 2 pts');
  const line = { key: 'k', playerA: 'Carl Gamma', playerB: 'Dan Delta', side: 'Carl Gamma', books: {
    Bet105: { side: [[iso(10), 2.10], [iso(6), 1.60]], other: [[iso(10.5), 1.80], [iso(3), 2.40]], lastSeen: iso(0.1) } } };
  const g = M.buildSelections([line], [{ ...ATP_ROW, playerA: 'Carl Gamma', playerB: 'Dan Delta', side: 'Carl Gamma', tier: 'Challenger' }], NOW)[0];
  const c = M.calc(g.bk); assert.equal(c.sharp.src, 'Pinnacle'); assert.equal(M.isMean(c), true, 'a Pinnacle (from Bet105) move counts');
  const t = M.timing(g, c, NOW); assert.equal(t.chipLbl, 'Strong sharp move'); assert.match(t.chipTitle, /^Pinnacle moved this selection by 5 pts implied or more$/);
  const S = { ...M.defaults(), mean: true }, s = M.buildSelections(FIX.lines.concat([ATP_LINE]), FIX.rows.concat([ATP_ROW]), NOW);
  assert.ok(M.view(s, S, NOW).list.every((x) => M.isMean(M.calc(x.bk))));
});

test('header: the design card; the subtitle says first recorded (founder 2026-11-28); Updated = the read\'s generatedAt in the member zone', async () => {
  const p = boot({ tz: 'Asia/Jakarta' }); const html = await p.start();
  assert.match(html, />Prices that have shortened since we first recorded them\. Sharp and soft books are read separately\.</);
  assert.doesNotMatch(html, /since they opened/);
  const up = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(NOW - 10e3));
  assert.equal(p.st.lastV.updatedVal, up);
  const v = M.view(p.st.sels, M.defaults(), NOW);
  assert.equal(p.st.lastV.hdrDrops, String(v.drops)); assert.equal(p.st.lastV.hdrBiggest, v.biggest.toFixed(1) + '%');
  const q = boot({ reachable: false }); const h2 = await q.start();
  assert.equal(q.st.lastV.hdrDrops, '—'); assert.equal(q.st.lastV.updatedVal, '—');
  assert.doesNotMatch(h2, /data-docard/, 'never a card with nothing read');
  assert.doesNotMatch(html, /selections across/, 'the count line is removed (README §3)');
  assert.match(html, /data-doarchive[^>]*>Biggest moves of the past days ›</, 'the archive link (founder 2026-11-28)');
});

test('Pinnacle from Bet105 (owner 2026-12-07): Bet105 / 0.9956 stays the sharp line after a row meets the board, card or no card', async () => {
  for (const board of [[], [CARD]]) {
    const p = boot({ board, rows: [ATP_ROW], lines: [ATP_LINE] }); await p.start();
    const s = sel(p.st, /Alan/);
    assert.ok(s && s.bk.Pinnacle, (board.length ? 'with' : 'without') + ' a card: the Pinnacle line is kept');
    if (!board.length) assert.ok(Math.abs(s.bk.Pinnacle.now - 1.47 / 0.9956) < 1e-9, 'Bet105 1.47 / 0.9956');
  }
});

test('cards: one per selection, the design\'s card markup (5% edge at rest, 16% on hover), sharp label names its source', async () => {
  const p = boot(); const html = await p.start();
  const n = (html.match(/data-docard/g) || []).length;
  assert.equal(n, M.view(p.st.sels, M.defaults(), NOW).list.length);
  assert.match(html, /data-docard[^>]*border:1px solid var\(--do3-edge-5\)[^>]*class="dxh\d+"/);
  assert.match(SRC, /\.dxh\d+:hover\{border-color:var\(--do3-edge-16\) !important\}/);
  assert.match(html, /A\. Alpha-Profile to win/); assert.match(html, /vs B\. Beta-Profile · Testville Open</);
  assert.match(html, />Sharp · Pinnacle</); assert.doesNotMatch(html, /Bet105|Pinnacle Live/, 'one name: Pinnacle');
  assert.match(html, /data-dosharp/, 'a Sharp move chip where isMean holds');
  assert.match(html, />No sharp line</);
  // owner 2026-12-01: no "Opened · biggest move" caption over a card's timing rows (its two column labels say it); the "?" box
  // names the sharp line Pinnacle, and says what the header's Drops counts
  assert.doesNotMatch(html, />Opened · biggest move<\/span><span data-dotime/);
  assert.match(html, /data-dotime[^>]*>[\s\S]{0,400}>Opened<[\s\S]{0,400}>Biggest move</);
  assert.match(SRC, /Sharp is Pinnacle, which tends to move first\./);
  assert.match(SRC, /Keeps a selection when the sharp line has moved it by /);
  assert.match(SRC, />Drops and the list<\/span>/);
});

test('filters: Bookmaker menu (sharp · soft · prediction markets) keeps one on and clears with ×; Min drop, Window; Reset only when something is set; empty state', async () => {
  const p = boot(); await p.start();
  assert.doesNotMatch(p.root.innerHTML, />Reset filters</);
  p.st.lastV.tabMenus[0].onToggle(); assert.equal(p.st.menu, 'book');
  assert.match(p.root.innerHTML, />Prediction markets</); assert.match(p.root.innerHTML, />Kalshi</);
  for (const name of M.BOOK_NAMES3()) p.st.lastV.tabMenus[0].groups.flatMap((x) => x.opts).find((x) => x.label === name).onClick();
  assert.equal(p.st.S.books.length, 1, 'at least one stays on');
  assert.match(p.root.innerHTML, />Reset filters</);
  p.st.lastV.tabMenus[0].onClear(p.ev); assert.equal(p.st.S.books.length, M.BOOK_NAMES3().length);
  p.st.S.q = 'no such player';   /* 2026-12-11: Sharp books now includes selections where the soft books dropped too, so the search empties the list */ p.st.lastV.minOpts[4].onClick(); p.st.lastV.winOpts[1].onClick(); p.st.lastV.mvOpts[1].onClick();
  assert.match(p.root.innerHTML, />No selections match these filters</); assert.match(p.root.innerHTML, />Minimum drop 30% · last 12h</);
  p.st.lastV.resetFilters(); assert.equal(JSON.stringify(p.st.S), JSON.stringify({ ...M.defaults(), tiers: ['ATP'] }), 'Reset goes back to the opening state: ATP while an ATP match is listed');
});

test('box: tiles with their Opening rows, the chart (sharp blue, compared white), legend switches, bookmaker tables; Match analysis only with a board card', async () => {
  const p = boot(); await p.start();
  p.st.lastV.rows.find((r) => /Alpha/.test(r.line)).onClick();
  const b = p.ov.innerHTML, dr = p.st.lastDr;
  assert.match(b, /Match winner · vs B\. Beta-Profile · Testville Open · QF/);
  assert.equal(dr.maD, 'flex'); dr.openMA(); assert.equal(p.sb._opened, 'upcoming-999'); assert.equal(p.st.drawer, null);
  p.st.lastV.rows.find((r) => /Alpha/.test(r.line)).onClick();
  const d = p.st.lastDr;
  assert.equal(d.shLbl, 'Sharp · Pinnacle'); assert.match(d.shOpening, /^2\.12 · \w{3} \d\d:\d\d$/); assert.equal(d.quoting, '2 of 5');   // owner 2026-12-13: no Bet105 in the box
  assert.equal(d.summary, 'Down at 2 of 2 quoting this line (1 of 1 sharp, 1 of 1 soft, no prediction market quoting).');
  assert.equal(d.ch.legend.map((l) => l.name).join('|'), 'Pinnacle|Superbet', 'default compared = highest price outside Pinnacle');
  assert.equal(d.predNote, 'No prediction market quotes this selection, so the chart has no prediction market line.');
  assert.equal(d.ch.opens.length, 2, 'one opening box per line on the chart (owner 2026-12-09)');
  assert.ok(d.ch.opens.every((o) => /^Opening \d\.\d\d · \w{3} \d\d:\d\d$/.test(o.label)), 'the box reads Opening first price · when');
  assert.ok(d.ch.opens.some((o) => o.label.startsWith('Opening 2.10 ')), 'Superbet opened at 2.10');
  const pinBox = d.ch.opens.find((o) => /^Opening 2\.12 /.test(o.label)), sbBox = d.ch.opens.find((o) => o !== pinBox);
  assert.equal(pinBox.logo, 'assets/books/pinnacle.svg'); assert.equal(pinBox.edge, 'var(--do2-brand-pin)', 'the sharp line\'s box wears Pinnacle\'s brand');
  assert.equal(sbBox.logo, 'assets/books/superbet.png', 'owner 2026-12-14: Superbet has its logo too'); assert.equal(sbBox.ink, d.ch.selC);
  assert.equal(d.ch.pinC, 'var(--do2-brand-pin)', 'the Pinnacle line wears Pinnacle orange (owner 2026-12-09)'); assert.equal(d.ch.selC, 'var(--do2-text)', 'a book without a brand keeps the default line colour');
  const q = boot({ lines: FIX.lines.concat([{ ...ATP_LINE, books: { ...ATP_LINE.books, Bet365: { side: [[iso(5), 1.9], [iso(1), 1.44]], other: [], lastSeen: iso(0.1) } } }]) }); await q.start();
  q.st.lastV.rows.find((r) => /Alpha/.test(r.line)).onClick();
  assert.equal(q.st.lastDr.ch.legend.map((l) => l.name).join('|'), 'Pinnacle|bet365', 'bet365 is the default soft line when it quotes (owner 2026-12-09), even below Superbet');
  assert.ok(d.ch.pinPoints && d.ch.points);
  d.ch.legend[0].onClick(); assert.equal(p.st.lastDr.ch.pinPoints, '', 'a legend pill hides its line');
  assert.equal(p.st.lastDr.ch.gridY[0].label, d.ch.gridY[0].label, 'the price scale does not rescale');
  p.st.lastDr.ch.legend[1].onClick(); assert.equal(p.st.lastDr.ch.gridY[0].label, d.ch.gridY[0].label, 'nor with the compared line hidden too');
  p.st.lastDr.ch.legend[0].onClick();
  assert.equal(p.st.lastDr.colA[0].rows.map((r) => r.book).join('|'), 'Pinnacle', 'owner 2026-12-13: no Bet105 row');
  const ch = sel(p.st, /Villanueva/); p.st.drawer = ch.id; p.D.setActive(true); await p.flush();
  assert.equal(p.st.lastDr.maD, 'none', 'no board card, no link');
  assert.equal(p.st.lastDr.pinNote, 'Pinnacle has no line on this selection, so the chart has no sharp overlay.');
});

test('chart (founder 2026-11-28): straight lines through the recorded prices, two dots per line (first recorded, now), the axis never under 1.00', async () => {
  const series = [{ t: NOW - 30 * H, v: 1.12 }, { t: NOW - 10 * H, v: 1.08 }, { t: NOW - 2 * H, v: 1.05 }];
  const s = M.shapeSeries(series, NOW - 24 * H, NOW);
  assert.equal(s.carried, true, 'a price recorded before the window enters at the left edge');
  assert.equal(s.pts.map((x) => x.v).join(' '), '1.11 1.08 1.05 1.05', 'the edge value lies on the straight line to the next price; the last price runs on to now');
  assert.equal(s.pts[s.pts.length - 1].fr, 1);
  const p = boot(); await p.start(); p.st.lastV.rows.find((r) => /Alpha/.test(r.line)).onClick();
  const d = p.st.lastDr, pin = d.ch.pinPoints.split(' ').map((x) => x.split(',').map(Number));
  assert.ok(pin.some((q, i) => i && q[0] !== pin[i - 1][0] && q[1] !== pin[i - 1][1]), 'a move is a slope, never a step');
  assert.equal(d.ch.dots.map((x) => x.s).join(' '), '6px 9px 9px', 'opening (6px) and now (9px) on Pinnacle; Superbet\'s first price is older than the window, so it enters at the edge with no opening dot');
  assert.ok(d.ch.gridY.every((g) => +g.label >= 1));
  const low = { key: 'k', playerA: 'Carl Gamma', playerB: 'Dan Delta', side: 'Carl Gamma', books: {
    Superbet: { side: [[iso(9), 1.06], [iso(4), 1.02]], other: [], lastSeen: iso(0.1) }, 'Napoleon Sports BE': { side: [[iso(8), 1.05], [iso(3), 1.03]], other: [], lastSeen: iso(0.1) } } };
  const q = boot({ rows: [{ ...ATP_ROW, playerA: 'Carl Gamma', playerB: 'Dan Delta', side: 'Carl Gamma' }], lines: [low], board: [] }); await q.start();
  q.st.lastV.rows[0].onClick();
  assert.equal(q.st.lastDr.ch.gridY[4].label, '1.00', 'prices near 1.01: the axis floor is 1.00, never under');
  d.ch.onMove({ currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 1000 }) }, clientX: 700 });
  assert.equal(p.st.lastDr.ch.hov.on, true); assert.equal(p.st.lastDr.ch.hov.rows.length, 2);   // Pinnacle and the compared book (owner 2026-12-13: no Bet105) assert.match(p.st.lastDr.ch.hov.tf, /-100%/, 'past 60% the readout flips left');
});

test('Escape closes an open box menu first, then the box', async () => {
  const p = boot(); await p.start();
  p.st.lastV.rows.find((r) => /Alpha/.test(r.line)).onClick(); p.st.lastDr.pickToggle();
  assert.ok(p.st.drPick);
  const esc = () => { const L = p.sb.sfEscLayers.filter((l) => l.isOpen()).sort((a, b) => b.z - a.z)[0]; if (L) L.close(); };
  esc(); assert.equal(p.st.drPick, false); assert.ok(p.st.drawer);
  esc(); assert.equal(p.st.drawer, null);
});

test('phone (under 820px): the design\'s isMob block, compiled; Filters sheet; the box is the design\'s bottom sheet', async () => {
  const p = boot({ width: 390 }); const h = await p.start(), v = p.st.lastV;
  assert.match(h, /^<div class="do3-wrap"><div style="padding:16px 14px 20px; display:flex;/, 'the column scrolls with the page');
  assert.match(h, /<h1 style="[^"]*">Dropping Odds<\/h1>/); assert.doesNotMatch(h, /ILLUSTRATIVE|LIVE ·|placeholders|opened </);
  assert.match(h, /Match winner · vs [^<]+ · <span style="white-space:nowrap;">first recorded </);
  assert.ok(v.rows.length > 0);
  assert.equal(v.sortLabel, 'Biggest sharp drop'); assert.equal(v.nActive, '');
  assert.equal(v.sheetOpen, false); v.openSheet(); await p.flush(); assert.equal(p.st.lastV.sheetOpen, true);
  assert.match(p.root.innerHTML, /TIER · MEN ONLY/); assert.match(p.root.innerHTML, /PREDICTION MARKETS/);
  assert.match(p.root.innerHTML, new RegExp('Show ' + p.st.lastV.rows.length + ' selections'));
  p.st.lastV.sheetGroups.find((g) => g.title === 'MIN DROP').opts[2].onClick(); await p.flush();
  assert.equal(p.st.S.min, 10); assert.equal(p.st.lastV.nActive, '1');
  p.st.lastV.sheetGroups.find((g) => g.title === 'SORT').opts[1].onClick(); await p.flush(); assert.equal(p.st.lastV.sortLabel, 'Latest move');
  p.st.lastV.closeSheet(); await p.flush(); assert.equal(p.st.lastV.sheetOpen, false);
  p.st.lastV.rows[0].onClick(); await p.flush();
  assert.equal(p.st.lastDr.top, '64px'); assert.equal(p.st.lastDr.rad, '16px 16px 0 0'); assert.equal(p.st.lastDr.maD, 'none');
});

test('safety: feed strings escaped; polling stops when the page is left; no sample data ships', async () => {
  const evil = '<img src=x onerror=alert(1)>';
  const line = { ...ATP_LINE, playerA: evil, side: evil }, row = { ...ATP_ROW, playerA: evil, side: evil };
  const h = await boot({ rows: [row], lines: [line] }).start();
  assert.ok(!h.includes('<img src=x'), 'raw markup reached the page'); assert.match(h, /&lt;img/);
  const p = boot(); p.D.setActive(true); const n = p.timers.length; p.D.setActive(false); await p.flush();
  assert.equal(p.timers.slice(n).filter((ms) => ms === 30000).length, 0);
  for (const bad of ['Unibet', 'Betsson', 'randomuser', '09:19', 'Villanueva', 'Gorzny', 'ILLUSTRATIVE']) assert.ok(!SRC.includes(bad), bad);
});

test('colour: the design\'s colours read through tokens only; red only on drop figures', () => {
  assert.doesNotMatch(SRC, /#[0-9a-fA-F]{6}\b|rgba?\(\s*\d/, 'no raw colour in the page script');
  assert.ok((SRC.match(/var\(--do2-red\)/g) || []).length >= 1);
  assert.match(read('tokens.css'), /--do3-edge-5: rgba\(255, 255, 255, 0\.05\);/);
  assert.match(CSS, /\[data-page="drops"\] \.do3-wrap \*, \.do3-ov, \.do3-ov \* \{ box-sizing: content-box; \}/, 'the design is drawn on the browser\'s default box model');
});

test('founder 2026-12-11: an open tab asks a card\'s shard again every 15 min while it has no Pinnacle line, then shows Pinnacle\'s own opener', async () => {
  let t = NOW, chart = { books: {}, meta: {} };
  const shard = { asks: 0, forgets: 0, chart: () => chart };
  const p = boot({ clock: () => t, shard, board: [{ ...CARD, _oddsLoaded: false, oddsMovement: null, _doShardAsked: false }] }); await p.start();
  const alpha = () => sel(p.st, /Alpha/);
  assert.equal(alpha().bk.Pinnacle.source, undefined, 'no Pinnacle line yet: the Bet105 stand-in');
  const asked = shard.asks;
  t = NOW + 5 * 60e3; p.D.setActive(true); await p.flush();
  assert.equal(shard.forgets, 0, 'not asked again inside 15 min'); assert.equal(shard.asks, asked);
  chart = CHART;                      // Pinnacle opens; the published shard now carries its series
  t = NOW + 16 * 60e3; p.D.setActive(true); await p.flush(); p.D.setActive(true); await p.flush();
  assert.equal(shard.forgets, 1, 'asked again once the 15 min passed, with no reload'); assert.equal(shard.asks, asked + 1);
  assert.equal(alpha().bk.Pinnacle.source, 'Pinnacle +30s', 'the card now reads Pinnacle\'s own line');
  assert.equal(alpha().bk.Pinnacle.series[0].v, 2.12, 'its opener is Pinnacle\'s first recorded price');
  t = NOW + 40 * 60e3; p.D.setActive(true); await p.flush();
  assert.equal(shard.forgets, 1, 'a card that has its Pinnacle line is never asked again');
});

test('wiring: published with tokens; the module loads in node; the Arbitrage view stays retired', () => {
  const req = createRequire(import.meta.url); assert.ok(req('./drops-page.js').buildSelections);
  assert.match(read('tools/site-code.sh'), /drops-page\.js drops-page\.css/);
  assert.ok(!fs.existsSync(new URL('./arb-page.js', import.meta.url))); assert.doesNotMatch(SRC, /ArbPage/);
});

// ─── the archive: "Biggest moves of the past days" (founder 2026-11-28) ───
const AR = (k, over) => ({ key: k, eventKey: 1, playerA: 'Alan Alpha', playerB: 'Bruno Beta', side: 'Alan Alpha', opp: 'Bruno Beta', tier: 'Challenger', event: 'Testville',
  round: 'R16', scheduledAt: iso(20), startAt: iso(20), won: true, status: 'Finished', score: '6-4  7-6', lagMin: 25,
  sharp: { o: 2.12, oAt: iso(30), c: 1.46, cAt: iso(20.1), n: 1.46, drop: 31.1, pts: 21.3, mv: { from: 2.0, to: 1.6, at: iso(25), fromAt: iso(26), pct: 20 }, line: [[iso(30), 2.12], [iso(26), 2.0], [iso(25), 1.6], [iso(20.1), 1.46]] },
  soft: { o: 2.10, oAt: iso(29), c: 1.50, cAt: iso(20.2), n: 1.5, drop: 28.6, pts: 19.1, mv: { from: 1.9, to: 1.6, at: iso(24.6), fromAt: iso(27), pct: 15.8 }, line: [[iso(29), 2.1], [iso(24.6), 1.6], [iso(20.2), 1.5]], book: 'avg' }, ...over });
const ARCH = { schema: 1, generatedAt: iso(0.1), rows: [AR('a'), AR('b', { won: false, sharp: { ...AR('x').sharp, drop: 12, o: 3.0, pts: 3.1 }, scheduledAt: iso(50) }),
  AR('c', { startAt: null, sharp: { ...AR('x').sharp, c: null, drop: 8, pts: 1.2 }, scheduledAt: iso(24 * 20) }), AR('d', { sharp: { ...AR('x').sharp, drop: -3, pts: -1 } })] };

test('archive: the link opens it; rows by day, drops only, biggest first; tiles count with denominators; no close without a verified start', async () => {
  const p = boot({ archive: ARCH }); await p.start();
  assert.match(p.root.innerHTML, /data-doarchive/, 'the link is drawn once the archive exists');
  p.st.lastV.openArchive(p.ev); await p.flush();
  const v = p.st.lastA;
  assert.equal(v.groups.length, 2, 'two days in the last 7 (the 20-day record and the rise are out)');
  assert.equal(v.tiles[0].val, '2'); assert.equal(v.tiles[2].cap, 'Results after all moves'); assert.equal(v.tiles[2].val, '50% won'); assert.equal(v.tiles[2].sub, '1 won · 1 lost');
  assert.equal(v.tiles[3].val, '—', 'under 5 moves: no yield');
  assert.match(v.countLine, /^2 moves on finished matches · sharp books \(Pinnacle\)$/);
  v.tracks[1].opts[1].onClick(); await p.flush();
  const w = p.st.lastA, rows = w.groups.flatMap((g) => g.rows);
  assert.equal(rows.length, 3); assert.ok(rows.some((r) => r.closePx === '—'), 'no verified start and every price recorded after the scheduled start: a dash, never a later snapshot');
  assert.ok(!rows.some((r) => r.drop.startsWith('-')), 'a rise is not a move');
  assert.match(p.root.innerHTML, />Biggest moves · archive</);
});

test('archive: a first price corrected by more than half within 15 minutes is a posting mistake (owner 2026-12-14) — the reading starts at the corrected price and the row leaves the list', async () => {
  const fix = createRequire(import.meta.url)('./drops-page.js').archFix, m = (min) => new Date(Date.parse(iso(40)) + min * 60e3).toISOString();
  const bad = { o: 5.36, oAt: m(0), c: null, n: 1.16, drop: 78.4, pts: 67.5, mv: { from: 5.36, to: 1.15, at: m(9), fromAt: m(0), pct: 78.5 }, line: [[m(0), 5.36], [m(9), 1.15], [m(300), 1.12], [m(600), 1.16]], src: 'Bet105' };
  const f = fix(bad);
  assert.equal(f.o, 1.15); assert.equal(f.oAt, m(9)); assert.equal(f.drop, -0.9); assert.equal(f.line.length, 3); assert.equal(f.src, 'Bet105');
  assert.equal(JSON.stringify(f.mv), JSON.stringify({ from: 1.15, to: 1.12, at: m(300), fromAt: m(9), pct: 2.6 }), 'the biggest step is found again without the mistake');
  assert.equal(fix({ ...bad, line: [[m(0), 1.13], [m(9), 5.14], [m(600), 5.39]] }).o, 5.14, 'the other player, the same swap upward');
  assert.equal(fix({ ...bad, line: [[m(0), 5.36], [m(16), 1.15]] }).o, 5.36, 'after 15 minutes it stands');
  assert.equal(fix({ ...bad, line: [[m(0), 2.10], [m(9), 1.06]] }).o, 5.36, 'half or less stands');
  assert.equal(fix({ ...bad, line: [[m(0), 5.36], [m(9), 1.15]] }), null, 'one real price left: no reading');
  assert.equal(fix(null), null);
  const p = boot({ archive: { ...ARCH, rows: [...ARCH.rows, AR('swap', { sharp: bad, scheduledAt: iso(50) })] } }); await p.start(); p.st.lastV.openArchive(p.ev); await p.flush();
  assert.equal(p.st.lastA.tiles[0].val, '2', 'the swapped row is not a drop'); assert.doesNotMatch(p.st.lastA.tiles[1].val, /78/);
});

test('archive filters (owner 2026-12-14): the move kind (All moves / Sharp moves / Strong sharp moves, the two badges) sets the list AND the tiles; each option says what it means on hover', async () => {
  const big = { ...AR('x').sharp, drop: 20, pts: 6 }, small = { ...AR('x').sharp, drop: 4, pts: 1 };
  const p = boot({ archive: { ...ARCH, rows: [AR('s1', { sharp: big }), AR('s2', { sharp: big, won: false }), AR('s3', { sharp: small, won: false }), AR('s4', { sharp: { ...small, pts: 3 } })] } });
  await p.start(); p.st.lastV.openArchive(p.ev); await p.flush();
  const v = () => p.st.lastA, rows = () => v().groups.flatMap((g) => g.rows), tr = (l) => v().tracks.find((t) => t.label === l);
  assert.equal(JSON.stringify(tr('Move').opts.map((o) => o.label)), JSON.stringify(['All moves', 'Sharp', 'Strong sharp']));
  assert.match(tr('Move').opts[1].tip, /win chance by 2% to 5%/); assert.match(tr('Move').opts[2].tip, /win chance by 5% or more/);
  assert.equal(rows().length, 4);
  tr('Move').opts[1].onClick(); await p.flush(); assert.equal(rows().length, 1, 'the Sharp move badge only: 2 to under 5 pts'); assert.equal(rows()[0].bLbl, 'Sharp move');
  assert.equal(v().tiles[0].val, '1', 'the tiles follow the kind'); assert.match(v().countLine, / · sharp moves only$/);
  tr('Move').opts[2].onClick(); await p.flush(); assert.equal(rows().length, 2, '5 pts or more'); assert.ok(rows().every((r) => r.bLbl === 'Strong sharp move')); assert.match(v().countLine, / · strong sharp moves only$/);
  assert.doesNotMatch(p.root.innerHTML, /Strong moves only<|Any size|\+ pts</, 'no single button, no size wording');
  assert.match(p.root.innerHTML, /title="Pinnacle[^"]*price raised the win chance by 5% or more/);
  tr('Books').opts[2].onClick(); await p.flush();
  assert.equal(JSON.stringify(tr('Move').opts.map((o) => o.label)), JSON.stringify(['All moves', 'Sharp', 'Strong sharp']), 'the same words on every Books view: the kind is read on the sharp book');
  assert.equal(rows().length, 2, 'soft drops whose sharp book made a strong move');
});

test('archive Books: All / Sharp / Soft (owner 2026-12-14) — All lists a selection once, on the book group where it dropped more; no Opening odds filter', async () => {
  const S = AR('x').sharp, so = (drop, pts) => ({ ...AR('x').soft, drop, pts });
  const p = boot({ archive: { ...ARCH, rows: [AR('m1', { sharp: { ...S, drop: 10, pts: 3 }, soft: so(25, 6) }), AR('m2', { sharp: { ...S, drop: 30, pts: 7 }, soft: so(5, 1) }),
    AR('m3', { sharp: { ...S, drop: -2, pts: -1 }, soft: so(8, 2) }), AR('m4', { sharp: { ...S, drop: -2, pts: -1 }, soft: so(-1, -1) })] } });
  await p.start(); p.st.lastV.openArchive(p.ev); await p.flush();
  const v = () => p.st.lastA, rows = () => v().groups.flatMap((g) => g.rows), books = () => v().tracks.find((t) => t.label === 'Books');
  assert.equal(JSON.stringify(books().opts.map((o) => o.label)), JSON.stringify(['All', 'Sharp', 'Soft']));
  assert.equal(rows().length, 2, 'opens on Sharp, as before');
  books().opts[0].onClick(); await p.flush();
  assert.equal(JSON.stringify(rows().map((r) => r.drop + ' ' + r.pts)), JSON.stringify(['30.0 chance +7.0% · sharp', '25.0 chance +6.0% · soft', '8.0 chance +2.0% · soft']), 'each once, on its bigger drop; the rise on both is out');
  assert.equal(v().dropHead, 'Drop'); assert.match(v().countLine, /^3 moves on finished matches · sharp and soft books$/); assert.equal(v().tiles[1].val, '30.0%');
  assert.equal(rows().filter((r) => r.hasBadge).length, 1, 'the sharp badge only on a sharp-book row');
  assert.doesNotMatch(p.root.innerHTML, /data-aodds|Opening odds/, 'the Opening odds filter is gone');
});

test('archive stays when the feed is down (owner 2026-12-14): the last copy this browser loaded is shown, marked as a saved copy; with no copy it says so', async () => {
  const mem = {}, store = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  const a = boot({ archive: ARCH }); a.sb.localStorage = store; await a.start(); a.st.lastV.openArchive(a.ev); await a.flush();
  assert.equal(a.st.lastA.tiles[0].val, '2'); assert.doesNotMatch(a.st.lastA.countLine, /saved copy/);
  assert.ok(mem['stennisfy.drops.archive'], 'a good answer is kept in this browser');
  const b = boot({}); b.sb.localStorage = store; await b.start(); b.st.lastV.openArchive(b.ev); await b.flush();
  assert.equal(b.st.lastA.tiles[0].val, '2', 'the feed gives no archive: the saved copy is on screen');
  assert.equal(b.st.lastA.groups.length, 2); assert.match(b.st.lastA.countLine, /^2 moves on finished matches · .* · saved copy of \w{3} \d\d:\d\d, the live feed is not answering$/);
  const c = boot({}); c.sb.localStorage = { getItem: () => null, setItem() {} }; await c.start(); c.st.lastV.openArchive(c.ev); await c.flush();
  assert.equal(c.st.lastA.countLine, 'The archive could not be loaded just now.', 'nothing saved: the plain message');
  const d = boot({ archive: ARCH }); d.sb.localStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } }; await d.start(); d.st.lastV.openArchive(d.ev); await d.flush();
  assert.equal(d.st.lastA.tiles[0].val, '2', 'a browser that refuses storage still shows the live archive');
});

test('archive (owner 2026-12-14): the results box is named after the Move filter; Odds filter = the price after the biggest move (under 1.70 / 1.70 to 2.20 / above 2.20), list and tiles', async () => {
  const S = AR('x').sharp, mv = (to) => ({ ...S, drop: 20, pts: 6, mv: { ...S.mv, to } });
  const p = boot({ archive: { ...ARCH, rows: [AR('o1', { sharp: mv(1.4) }), AR('o2', { sharp: mv(1.7) }), AR('o3', { sharp: mv(2.2), won: false }), AR('o4', { sharp: mv(2.21) }), AR('o5', { sharp: { ...mv(9), mv: null, n: 1.5, c: null } })] } });
  await p.start(); p.st.lastV.openArchive(p.ev); await p.flush();
  const v = () => p.st.lastA, rows = () => v().groups.flatMap((g) => g.rows), tr = (l) => v().tracks.find((t) => t.label === l);
  assert.equal(v().tiles[2].cap, 'Results after all moves');
  tr('Move').opts[1].onClick(); await p.flush(); assert.equal(v().tiles[2].cap, 'Results after a sharp move');
  tr('Move').opts[2].onClick(); await p.flush(); assert.equal(v().tiles[2].cap, 'Results after a strong sharp move');
  assert.equal(JSON.stringify(tr('Odds').opts.map((o) => o.label)), JSON.stringify(['All odds', 'Under 1.70', '1.70–2.20', 'Over 2.20']));
  assert.equal(rows().length, 5);
  tr('Odds').opts[1].onClick(); await p.flush(); assert.equal(rows().length, 2, '1.40, and 1.50 as the last price where no step was recorded'); assert.equal(v().tiles[0].val, '2'); assert.match(v().countLine, / · odds under 1\.70$/);
  tr('Odds').opts[2].onClick(); await p.flush(); assert.equal(rows().length, 2, '1.70 and 2.20, both ends in'); assert.equal(v().tiles[2].sub, '1 won · 1 lost');
  tr('Odds').opts[3].onClick(); await p.flush(); assert.equal(rows().length, 1, '2.21');
  tr('Odds').opts[0].onClick(); await p.flush(); assert.equal(rows().length, 5);
});

test('archive (owner 2026-12-14): the yield box is named after the Move filter; the filter bar never wraps and an option does not change width when picked; the ? says what the two moves are', async () => {
  const p = boot({ archive: ARCH }); await p.start(); p.st.lastV.openArchive(p.ev); await p.flush();
  const v = () => p.st.lastA, tr = (l) => v().tracks.find((t) => t.label === l);
  assert.equal(v().tiles[3].cap, 'Yield backing after all moves');
  tr('Move').opts[1].onClick(); await p.flush(); assert.equal(v().tiles[3].cap, 'Yield backing after a sharp move');
  tr('Move').opts[2].onClick(); await p.flush(); assert.equal(v().tiles[3].cap, 'Yield backing after a strong sharp move');
  const bar = p.root.innerHTML.match(/<div data-afilters style="([^"]*)"/)[1];
  assert.match(bar, /flex-wrap:nowrap/); assert.match(bar, /overflow-x:auto/);
  assert.equal(new Set(v().tracks.flatMap((t) => t.opts.map((o) => o.w))).size, 1, 'picked or not, one font weight: the bar keeps its width');
  assert.doesNotMatch(p.root.innerHTML, /data-ahelptip/);
  v().tipHelp(); await p.flush();
  const tip = p.root.innerHTML.match(/<span data-ahelptip[\s\S]*?<\/span><\/span><\/span>/)[0];
  assert.match(tip, /Sharp move<[\s\S]*win chance by 2% to 5%/); assert.match(tip, /Strong sharp move<[\s\S]*win chance by 5% or more/); assert.doesNotMatch(tip, /points|pts/);
  p.root._l.mousemove.forEach((f) => f({ target: { closest: () => null } })); await p.flush(); assert.doesNotMatch(p.root.innerHTML, /data-ahelptip/, 'it closes when the pointer leaves');
});

test('archive tiles are buttons (owner 2026-12-13): Biggest move orders biggest first, the results box groups the moves into Won and Lost (owner 2026-12-14), Yield lists each bet with its result in units; Moves logged resets', async () => {
  const p = boot({ archive: ARCH }); await p.start(); p.st.lastV.openArchive(p.ev); await p.flush();
  const v = () => p.st.lastA, rows = () => v().groups.flatMap((g) => g.rows);
  v().tiles[1].onClick(); await p.flush(); assert.equal(p.st.A.view, 'big'); assert.equal(v().tiles[1].on, true);
  v().tiles[1].onClick(); await p.flush(); assert.equal(p.st.A.view, 'day', 'a second click puts it back');
  // owner 2026-12-14: every box opens its own view, from any other view; the results box = the moves in a Won and a Lost group
  v().tiles[1].onClick(); await p.flush(); assert.equal(v().tiles[1].on, true);
  v().tiles[2].onClick(); await p.flush(); assert.equal(p.st.A.focus, 'res'); assert.equal(v().tiles[2].on, true); assert.equal(v().tiles[1].on, false, 'one box lit at a time');
  assert.equal(JSON.stringify(v().groups.map((g) => g.title + ' ' + g.sub)), JSON.stringify(['Won 1 move', 'Lost 1 move']));
  v().tiles[1].onClick(); await p.flush(); assert.equal(v().tiles[1].on, true, 'and back to biggest first from the results view'); assert.equal(v().groups.length, 1);
  v().tiles[2].onClick(); await p.flush(); v().tiles[2].onClick(); await p.flush(); assert.equal(p.st.A.focus, null, 'a second click puts the list back by day'); assert.equal(v().tiles[0].on, true);
  assert.equal(rows().length, 2); assert.equal(v().tiles[2].sub, '1 won · 1 lost'); assert.doesNotMatch(p.root.innerHTML, /Won after the move|Results after the move/);
  v().tiles[3].onClick(); await p.flush(); assert.equal(p.st.A.focus, 'yield'); assert.equal(v().groups.length, 1);
  assert.equal(JSON.stringify(rows().map((r) => r.res)), JSON.stringify(['Won +0.60u', 'Lost −1.00u']), 'newest first, each with its result at the price after the move');
  assert.match(v().groups[0].sub, /^2 bets · −0\.40u$/);
  v().tiles[0].onClick(); await p.flush(); assert.equal(p.st.A.focus, null); assert.equal(p.st.A.view, 'day'); assert.equal(rows().length, 2);
  assert.match(p.root.innerHTML, /data-atile/);
  assert.equal(JSON.stringify(v().tracks.map((t) => t.label)), JSON.stringify(['Books', 'Period', 'Tier', 'Move', 'Odds']), 'owner 2026-12-14: no By day / Biggest first buttons, the Biggest move tile does it');
  assert.doesNotMatch(p.root.innerHTML, />By day<|>Biggest first<|>All results</, 'no Result filter either');
});

test('archive box: the step strip, the recorded prices joined straight, the 1u result at the price after the biggest move; Escape closes it; back returns', async () => {
  const p = boot({ archive: ARCH }); await p.start(); p.st.lastV.openArchive(p.ev); await p.flush();
  p.st.lastA.groups[0].rows[0].onOpen(); await p.flush();
  const m = p.st.lastA.m;
  assert.equal(m.sharpName, 'Pinnacle'); assert.equal(m.sharp.mvFromTo, '2.00 → 1.60'); assert.equal(m.pl, '+0.60u'); assert.equal(m.backPx, '1.60');
  assert.equal(m.sharpLine.split(' ').length, 5, 'one point per recorded price, plus the last price held to the chart end (owner 2026-12-13)'); assert.equal(m.lead, 'soft books followed 25m later');
  // owner 2026-12-13: the hover pop-up never outlives the hover — a pointer move over anything that is not a hover spot closes it
  p.st.lastA.tipChart(); await p.flush(); assert.equal(p.st.A.tip, 'chart');
  p.root._l.mousemove.forEach((f) => f({ target: { closest: (q) => (/data-dc-enter/.test(q) ? {} : null) } })); await p.flush();
  assert.equal(p.st.A.tip, 'chart', 'still on the hover spot: it stays');
  p.root._l.mousemove.forEach((f) => f({ target: { closest: () => null } })); await p.flush();
  assert.equal(p.st.A.tip, null, 'off the hover spot: closed at once');
  // owner 2026-12-13: Opening and Close badges on the archive chart, as the live box's Opening badge
  assert.equal(JSON.stringify(m.marks.map((k) => k.word + ' ' + k.px)), JSON.stringify(['Opening 2.12', 'Close 1.46', 'Opening 2.10', 'Close 1.50']));
  assert.equal((p.root.innerHTML.match(/data-amark/g) || []).length, 4, 'four badges drawn');
  // owner 2026-12-14 (polish): Close badges sit in a gutter right of the plot, Opening badges above their line's start (a dot marks it),
  // the Biggest move chip left the plot for the label under the axis; nothing is drawn on top of a line
  const cl = m.marks.filter((k) => k.word === 'Close'), op = m.marks.filter((k) => k.word === 'Opening');
  assert.ok(cl.every((k) => k.left === '100%' && /^translate\(8px/.test(k.tf)), 'Close: right of the plot');
  assert.ok(Math.abs(parseFloat(cl[0].top) - parseFloat(cl[1].top)) >= 11, 'two Close badges never touch');
  assert.ok(op.every((k) => /calc\(-100% - 10px\)\)$/.test(k.tf)), 'a falling line: the Opening badge sits above its start');
  assert.equal((p.root.innerHTML.match(/data-adot/g) || []).length, 2, 'a dot on each line start');
  assert.match(p.root.innerHTML, /data-amvlbl[^>]*>Biggest move <b[^>]*>−20\.0%<\/b>/); assert.doesNotMatch(p.root.innerHTML, /bottom:8px; transform/, 'no chip inside the plot');
  assert.ok(parseFloat(m.yMax) > 2.12 + 0.1 && parseFloat(m.yMin) < 1.46, 'head and foot room: no line touches the frame');
  // owner 2026-12-14: the box speaks in %, never in points; its lines carry the Dropping Odds page's book colours and logos;
  // the chart's left label is the chart's own start (the earliest first price), not the sharp book's opening
  assert.doesNotMatch(p.root.innerHTML, /\d pts\b/); assert.equal(m.sharp.pts, 'chance +21.3%');
  assert.equal(m.sharp.lc, 'var(--do2-brand-pin)'); assert.equal(m.marks[0].logo, 'assets/books/pinnacle.svg'); assert.equal(m.marks[1].logo, '', 'the logo sits on the Opening badge only');
  assert.match(p.root.innerHTML, /<polyline points="[^"]*" [^>]*style="stroke:var\(--do2-brand-pin\)"/); assert.match(p.root.innerHTML, /data-amark[^>]*><img src="assets\/books\/pinnacle\.svg"/);
  assert.equal(m.startLbl, 'First price ' + m.sharp.openAt, 'the sharp book opened first here');
  p.st.arch.rows[0].soft = { ...p.st.arch.rows[0].soft, book: 'bet365', oAt: iso(40), line: [[iso(40), 2.1]].concat(p.st.arch.rows[0].soft.line.slice(1)) }; p.st.lastA.groups[0].rows[0].onOpen(); await p.flush();
  // owner 2026-12-14: the two book boxes under the chart carry the book's logo in place of the little line
  assert.equal(m.sharp.logo, 'assets/books/pinnacle.svg'); assert.match(p.root.innerHTML, /<img data-aboxlogo src="assets\/books\/pinnacle\.svg"/);
  const m2 = p.st.lastA.m; assert.equal(m2.soft.lc, 'var(--do2-brand-b365)'); assert.equal(m2.marks[2].logo, 'assets/books/bet365.svg');
  assert.equal((p.root.innerHTML.match(/data-aboxlogo/g) || []).length, 2, 'both boxes');
  p.st.arch.rows[0].soft = { ...p.st.arch.rows[0].soft, book: 'Superbet' }; p.st.lastA.groups[0].rows[0].onOpen(); await p.flush();
  assert.equal(p.st.lastA.m.soft.logo, 'assets/books/superbet.png'); assert.ok(fs.existsSync(new URL('./assets/books/superbet.png', import.meta.url)), 'the logo file ships with the site');
  assert.equal(p.st.lastA.m.soft.lc, 'var(--do2-text)', 'Superbet keeps the default line colour: its red is our colour for a loss');
  p.st.arch.rows[0].soft = { ...p.st.arch.rows[0].soft, book: 'bet365' }; p.st.lastA.groups[0].rows[0].onOpen(); await p.flush();
  assert.equal(m2.startLbl, 'First price ' + m2.soft.openAt, 'the soft book opened first: the chart starts there, and says so'); assert.equal(m2.marks[2].left, '3.8%', 'owner 2026-12-14: the earliest opening sits a little after the axis, so the line does not look cut off from an earlier start');
  assert.match(p.root.innerHTML, /data-amodal/);
  const esc = () => { const L = p.sb.sfEscLayers.filter((l) => l.isOpen()).sort((a, b) => b.z - a.z)[0]; if (L) L.close(); };
  esc(); assert.equal(p.st.A.open, null);
  p.st.lastA.back(); await p.flush(); assert.equal(p.st.archive, false); assert.match(p.root.innerHTML, /data-docard/);
});

// 2026-12-11: bet365.svg and polymarket.png were in the repo but in no publish list, so the live page drew broken images
// (pinnacle.svg had the same miss on 6b4b82d11). Every logo the page names must be in all four publish lists.
test('every book logo the page names is published (site-code.sh, pipeline.yml assemble + check, publish-site.mjs)', async () => {
  const fs = await import('node:fs');
  const logos = [...new Set(fs.readFileSync(new URL('./drops-page.js', import.meta.url), 'utf8').match(/assets\/books\/[\w.-]+/g))];
  assert.ok(logos.length >= 3, 'control: the page names its logos');
  for (const f of ['tools/site-code.sh', 'tools/publish-site.mjs', '.github/workflows/pipeline.yml']) {
    const src = fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8');
    for (const l of logos) {
      assert.ok(src.split(l).length - 1 >= (f.endsWith('.yml') ? 2 : 1), l + ' missing from ' + f);
      assert.ok(fs.existsSync(new URL('./' + l, import.meta.url)), l + ' is not in the repo');
    }
  }
});

// founder 2026-12-11: opens on ATP (every tier when no ATP match is listed); the Window measures the drop; three movement choices
test('opens on ATP; with no ATP selection it opens on every tier; picking a tier ends the automatic choice', async () => {
  const p = boot({ atpDefault: true }); await p.start();
  assert.deepEqual([...p.st.S.tiers], ['ATP']);
  assert.ok(p.st.lastV.rows.length > 0 && p.st.lastV.rows.length < M.view(M.buildSelections(FIX.lines.concat([ATP_LINE]), FIX.rows.concat([ATP_ROW]), NOW), M.defaults(), NOW).list.length, 'only the ATP selections are listed');
  const q = boot({ atpDefault: true, rows: FIX.rows, lines: FIX.lines }); await q.start();
  assert.deepEqual([...q.st.S.tiers], [...M.TIERS], 'no ATP match listed: every tier');
  p.st.lastV.tierOpts[1].onClick(); await p.flush();
  assert.equal(p.st.S.tierAuto, false); assert.deepEqual([...p.st.S.tiers].sort(), ['ATP', 'Challenger']);
});
test('Window = the span the drop is measured over: 12h reads each book\'s price 12 hours ago against now', () => {
  const Hh = 3600e3, se = [{ t: NOW - 30 * Hh, v: 3.0 }, { t: NOW - 20 * Hh, v: 2.5 }, { t: NOW - 2 * Hh, v: 2.0 }];
  const sel = [{ id: 'x', bk: { Superbet: { first: 3.0, now: 2.0, series: se, firstT: se[0].t, moveT: se[2].t }, bet365: { first: null, now: 1.9, series: [{ t: NOW - Hh, v: 1.9 }], firstT: NOW - Hh, moveT: null } } }];
  assert.equal(M.winSels(sel, 'open', NOW), sel, 'Since open: the rows as recorded');
  const w = M.winSels(sel, '12h', NOW)[0].bk;
  assert.equal(w.Superbet.first, 2.5, '12 hours ago it stood at 2.50, not the 3.00 it opened at');
  assert.equal(w.Superbet.now, 2.0); assert.equal(w.Superbet.firstT, NOW - 12 * Hh);
  assert.equal(w.bet365.first, null, 'a book with one price stays one price');
  assert.equal(M.winSels(sel, '48h', NOW)[0].bk.Superbet.first, 3.0, 'first recorded inside the window: its own first price');
  assert.equal(sel[0].bk.Superbet.first, 3.0, 'the recorded rows are never changed');
});
test('Dropped at: All / Sharp books / Soft books — a selection where both dropped is in both', () => {
  assert.equal(M.MVL.map((x) => x[1]).join(' / '), 'All / Sharp books / Soft books / Prediction markets');
  const c = (sharpDrop, softDown) => ({ sharp: { kind: sharpDrop ? 'drop' : 'flat' }, soft: { down: softDown } });
  assert.ok(M.mvHit(c(true, 2), 'sharp') && M.mvHit(c(true, 2), 'soft') && M.mvHit(c(false, 0), 'all'));
  assert.ok(!M.mvHit(c(false, 1), 'sharp') && !M.mvHit(c(true, 0), 'soft'));
});

// founder 2026-12-11: "Feed disconnected" never shows; a stale or unreachable feed keeps the last rows on screen
test('no "Feed disconnected" banner: a stale feed keeps its rows, an unreachable one shows the loading state', async () => {
  const stale = boot({ ageS: 4000 }); const h1 = await stale.start();
  assert.doesNotMatch(h1, /FEED DISCONNECTED|Feed disconnected|Reconnect/i);
  assert.ok(stale.st.lastV.rows.length > 0, 'the last rows read stay listed');
  const down = boot({ reachable: false }); const h2 = await down.start();
  assert.doesNotMatch(h2, /FEED DISCONNECTED|Feed disconnected|Reconnect/i);
});

// founder 2026-12-11: a soft drop is a drop, so it is red like the sharp one
test('the card colours a soft-book drop like a sharp drop', async () => {
  const p = boot(); await p.start();
  const rows = p.st.lastV.rows, sharp = rows.find((r) => r.sh.deco === 'line-through'), soft = rows.find((r) => r.so.deco === 'line-through');
  assert.ok(sharp && soft, 'control: the fixture holds a sharp drop and a soft drop');
  assert.equal(soft.so.c, sharp.sh.c, 'one colour for a drop');
  const up = rows.find((r) => /^\+/.test(r.so.big)); assert.ok(up, 'control: the fixture holds a soft rise'); assert.equal(up.so.c, 'var(--do3-green)', 'a price that went up is green');
});


// ---- line markets (founder 2026-12-11: "implement all markets" + the fair line for totals / games handicap) ----
test('fair line: the 50/50 line is read off the ladder, and a shifted line reads as a dropped price', () => {
  // Under 21.5 at 2.20 / Over 1.70, Under 22.5 at 1.70 / Over 2.20 -> the fair line sits exactly between: 22.0
  const open = M.ladderOf([{ x: 21.5, a: 2.20, b: 1.70 }, { x: 22.5, a: 1.70, b: 2.20 }]);
  assert.equal(M.fairX(open).toFixed(2), '22.00');
  // the book moves the whole ladder one game down: lines 20.5 / 21.5 with the same prices -> fair line 21.0
  const now = M.ladderOf([{ x: 20.5, a: 2.20, b: 1.70 }, { x: 21.5, a: 1.70, b: 2.20 }]);
  const fm = M.fairMove(open, now);
  assert.equal(fm.x0.toFixed(1), '22.0'); assert.equal(fm.x1.toFixed(1), '21.0');
  assert.equal(fm.first, 2);
  assert.ok(fm.now < 2, 'the Under at the opening line is now shorter than 2.00: ' + fm.now);
  // nothing moved -> no drop; one rung only -> no fair line (a dash, never a guess)
  assert.equal(M.fairMove(open, open).now.toFixed(3), '2.000');
  assert.equal(M.fairX(M.ladderOf([{ x: 21.5, a: 1.9, b: 1.9 }])), null);
  assert.equal(M.fairMove(M.ladderOf([{ x: 21.5, a: 1.9, b: 1.9 }]), now), null);
  // the opening line far outside today's ladder is not extrapolated
  assert.equal(M.fairMove(open, M.ladderOf([{ x: 14.5, a: 2.2, b: 1.7 }, { x: 15.5, a: 1.7, b: 2.2 }])), null);
});
test('line markets: every market gets its selections, joined by player key, pre-match only', () => {
  const now = Date.parse('2026-12-11T10:00:00Z'), st = '2026-12-11T18:00:00Z', t0 = '2026-12-11T06:00:00Z', t1 = '2026-12-11T09:00:00Z';
  const base = [{ id: 'a|b|a', mk: 'mw', side: 'Al Pha', opp: 'Be Ta', playerA: 'Al Pha', playerB: 'Be Ta', tier: 'ATP', bk: {} },
    { id: 'a|b|b', mk: 'mw', side: 'Be Ta', opp: 'Al Pha', playerA: 'Al Pha', playerB: 'Be Ta', tier: 'ATP', bk: {} }];
  const keyOf = (n) => ({ 'Al Pha': '11', 'Be Ta': '22' })[n] || null;
  const R = (market, side, line, open, price, extra) => Object.assign({ event_key: 9, market, side, line, open_price: open, price, status: 'ok', open_ts: t0, inserted_on: t1, start_ts: st }, extra);
  const rows = [
    R('ml1', '11', 0, 1.80, 1.60), R('ml1', '22', 0, 2.00, 2.30),
    R('sh', '11', -1.5, 2.60, 2.40), R('sh', '22', 1.5, 1.50, 1.55),
    R('ts', 'over', 2.5, 2.50, 2.30), R('ts', 'under', 2.5, 1.50, 1.58), R('ts', 'over', 3.5, 2.0, 1.9),
    R('tg', 'under', 21.5, 2.20, null, { status: 'withdrawn' }), R('tg', 'over', 21.5, 1.70, null, { status: 'withdrawn' }),
    R('tg', 'under', 22.5, 1.70, 2.20), R('tg', 'over', 22.5, 2.20, 1.70),
    R('tg', 'under', 23.5, null, 1.70, { open_ts: null }), R('tg', 'over', 23.5, null, 2.20, { open_ts: null }),
    R('gh', '11', -3.5, 2.10, 1.80), R('gh', '22', 3.5, 1.75, 2.05), R('gh', '11', -2.5, 1.75, 1.55), R('gh', '22', 2.5, 2.10, 2.45),
  ];
  const out = M.marketSels(rows, base, keyOf, now), by = (k) => out.filter((s) => s.mk === k);
  assert.equal(String(Object.keys(M.MK)), 'mw,s1,sh,ds,tg,gh');
  assert.equal(by('s1').length, 2); assert.equal(by('sh').length, 2); assert.equal(by('ds').length, 2);
  assert.equal(by('tg').length, 2); assert.equal(by('gh').length, 2);
  const s1 = by('s1').find((s) => s.side === 'Al Pha');
  assert.equal(s1.mkTitle, 'Al Pha to win set 1');
  assert.ok(Math.abs(s1.bk.Pinnacle.first - 1.80 / 0.9956) < 1e-9 && Math.abs(s1.bk.Pinnacle.now - 1.60 / 0.9956) < 1e-9, 'Bet105 / 0.9956, as Match winner');
  assert.equal(by('ds').map((s) => s.mkTitle).sort().join('|'), 'Deciding set: no|Deciding set: yes');   // the 3.5 line is not a deciding set
  // Total games: the ladder opened 21.5 / 22.5 (fair 22.0) and now stands 22.5 / 23.5 (fair 23.0) -> Over shortened
  const ov = by('tg').find((s) => /over/.test(s.mkTitle)), un = by('tg').find((s) => /under/.test(s.mkTitle));
  assert.match(ov.flTxt, /^fair line 22\.0 → 23\.0 games$/);
  assert.ok(ov.bk.Pinnacle.now < ov.bk.Pinnacle.first && un.bk.Pinnacle.now > un.bk.Pinnacle.first, 'the Over dropped, the Under rose');
  assert.equal(ov.matchLevel, 'Al Pha v Be Ta');
  // Games handicap: Al Pha's fair handicap moved towards him (he needs fewer games)
  const gh = by('gh').find((s) => s.side === 'Al Pha');
  assert.match(gh.flTxt, /^fair line −\d\.\d → −\d\.\d games$/);
  assert.ok(gh.bk.Pinnacle.now < gh.bk.Pinnacle.first);
  // a started match, or a match whose players are not both listed, gives nothing
  assert.equal(M.marketSels(rows.map((r) => Object.assign({}, r, { start_ts: '2026-12-11T09:00:00Z' })), base, keyOf, now).length, 0);
  assert.equal(M.marketSels(rows, base.slice(0, 1), keyOf, now).length, 0);
  assert.equal(M.marketSels(rows, base, () => null, now).length, 0);
});
test('line markets: the feed service serves them and the page reads them', () => {
  const srv = fs.readFileSync(new URL('./stennisfy-drops/server.mjs', import.meta.url), 'utf8');
  assert.match(srv, /lineMarkets: Array\.isArray\(snap\.lineMarkets\)/);
  assert.match(srv, /from public\.line_prices_current where book = 'bet105' and start_ts > now\(\)/);
  assert.match(SRC, /st\.lineRows = Array\.isArray\(x\[1\]\.json\.lineMarkets\)/);
});

test('filters are one kind of control: a named menu with its value (founder 2026-12-11)', async () => {
  const p = boot(); await p.start();
  const v = () => p.st.lastV, names = (v().fMenus.concat(v().tabMenus)).map((m) => m.label);
  assert.equal(String(names), 'Tier,Window,Min drop,Dropped at,Bookmaker');
  assert.equal(v().fMenus[1].value, 'Since open'); assert.equal(v().fMenus[1].active, false);
  v().fMenus[1].onToggle(); assert.equal(p.st.menu, 'win');
  v().fMenus[1].groups[0].opts[2].onClick();   // 24h: the pick sets the filter and closes the menu
  assert.equal(p.st.S.win, '24h'); assert.equal(p.st.menu, null); assert.equal(v().fMenus[1].value, '24h'); assert.equal(v().fMenus[1].active, true);
  v().fMenus[1].onClear(p.ev); assert.equal(p.st.S.win, 'open');
  v().fMenus[2].groups[1].opts[0].onClick(); assert.equal(p.st.S.mean, true); assert.match(v().fMenus[2].value, /strong/);
  const sm = v().sortMenus[0]; assert.equal(sm.label, 'Sort'); assert.equal(sm.value, 'Biggest sharp drop');
  sm.groups[0].opts[3].onClick(); assert.equal(p.st.S.sort, 'soon'); assert.equal(v().sortMenus[0].value, 'Starting soonest');
  v().sortMenus[0].groups[1].opts[1].onClick(); assert.equal(p.st.S.unit, 'pts');
  const html = p.root.innerHTML;
  for (const loose of ['>Sort by<', '>Drops in<', '>Min drop</span>\n            <div']) assert.ok(!html.includes(loose), 'no loose label row: ' + loose);
});

test('Dropped at: Prediction markets = Polymarket or Kalshi shortened (founder 2026-12-11)', () => {
  assert.equal(String(M.MVL.map((m) => m[1])), 'All,Sharp books,Soft books,Prediction markets');
  const q = (f, n) => ({ first: f, now: n });
  const down = M.calc({ Pinnacle: q(2, 2), Polymarket: q(2.10, 1.95) }), flat = M.calc({ Pinnacle: q(2, 1.8), Kalshi: q(2, 2.05), bet365: q(2, 1.7) });
  assert.equal(M.mvHit(down, 'pred'), true); assert.equal(M.mvHit(down, 'sharp'), false);
  assert.equal(M.mvHit(flat, 'pred'), false); assert.equal(M.mvHit(flat, 'soft'), true);
  assert.equal(M.mvHit(M.calc({ Polymarket: { first: null, now: 1.9 } }), 'pred'), false);   // one price is not a drop
});

test('a market that is not a real two-sided price yet is not an opening price (founder 2026-12-12, M. Jones)', () => {
  const P = (t, v) => ({ t, v });
  // both sides 1.05, then 1.47 / 1.43, then a real pair 2.94 / 1.205
  const side = [P(1, 1.053), P(2, 1.471), P(3, 2.941), P(4, 3.03)], other = [P(1, 1.053), P(2, 1.429), P(3, 1.205)];
  assert.equal(String(M.trimJunk(side, other).map((p) => p.v)), '2.941,3.03');
  assert.equal(String(M.trimJunk(other, side).map((p) => p.v)), '1.205');
  // a normal book is untouched; a series with no other side is untouched; a series that never becomes real keeps its last point
  const ok = [P(1, 1.9), P(2, 1.8)];
  assert.equal(M.trimJunk(ok, [P(1, 2.0)]).length, 2);
  assert.equal(M.trimJunk(ok, []).length, 2);
  assert.equal(String(M.trimJunk([P(1, 1.05), P(2, 1.06)], [P(1, 1.05)]).map((p) => p.v)), '1.06');
});
test('odds-movement box: a ? that explains the terms, and one structure for the three top boxes', () => {
  assert.match(SRC, /data-dohelp2 data-dc-click="\$\{H\(v\.dr\.tipToggle\)\}"/);
  for (const t of ['Drop %', 'Pts (implied chance)', 'No-vig price', 'Sharp and soft books', 'Opening', 'Prediction markets']) assert.ok(SRC.includes("['" + t + "', '"), t);
  assert.match(SRC, /'Best price now' : 'Price now'/);
});

test('odds-movement box polish (founder 2026-12-12): the three top boxes are one surface, a rise is green, an unlisted prediction market is not a row', () => {
  const i = SRC.indexOf('function dcDrawer('), top = SRC.slice(i, SRC.indexOf('Price history', i));
  const boxes = top.match(/padding:16px 18px; border-radius:14px; background:var\(--do2-inner\); border:1px solid var\(--do3-edge-5\);/g) || [];
  assert.equal(boxes.length, 3, 'sharp, soft and best-price boxes share one surface and edge: none looks clickable');
  assert.match(SRC, /dc: r\.kind === 'drop' \? T\.red : r\.kind === 'up' \? T\.green : T\.grey/);
  assert.match(SRC, /b\.cls === g\[1\] && \(g\[1\] !== 'pred' \|\| b\.quoted\)/);
  assert.match(SRC, /o0 = b\.first != null \? b\.first :/);
});

test('page polish (founder 2026-12-12): header values sit under their own caps titles; one caps style for every small title', () => {
  const i = SRC.indexOf('data-dohdrstats'), h = SRC.slice(i, SRC.indexOf('${E(v.updatedVal)}', i));
  assert.equal((h.match(/align-items:flex-start; min-width:58px;/g) || []).length, 3);
  assert.ok(!/align-items:flex-end/.test(h), 'no right-aligned stat column');
  for (const t of ['>Drops<', '>Biggest drop<', '>Updated<']) assert.ok(h.includes(t), t);
  assert.ok((SRC.match(/font-size:10\.5px; font-weight:700; letter-spacing:0\.10em; text-transform:uppercase; color:var\(--do2-grey\);/g) || []).length >= 11);
});

test('box: no Bet105 anywhere in it — no row, no line, no pill (owner 2026-12-13); Pinnacle stays the sharp line', async () => {
  const p = boot({ board: [] }); await p.start();
  p.st.lastV.rows.find((x) => /Alpha/.test(x.line)).onClick();
  const d = p.st.lastDr;
  assert.equal(d.colA[0].rows.filter((x) => x.quoted).map((x) => x.book).join('|'), 'Pinnacle');
  assert.ok(!d.ch.legend.some((l) => /Bet105/.test(l.name)), 'no Bet105 pill');
  assert.ok(d.ch.pinPoints, 'the Pinnacle line is drawn'); assert.equal(d.ch.b105Points, '', 'no Bet105 line');
  assert.doesNotMatch(p.ov.innerHTML, /Bet105/, 'the box never names Bet105');
});
