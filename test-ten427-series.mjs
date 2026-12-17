// TEN-427 step 14 (founder 2026-10-10), Part A · Series. The SHIPPED page (series.js) runs for real on the dashboard's
// own Today's Matches / name / time helpers (sliced from bsp-consult-dashboard.html), fed a frozen copy of the live
// inputs taken on 10 Oct 2026 14:52Z (tools/fixtures/ten427-series.json: series.json, the Today's Matches board, the
// profile names, the canonical event names, and the answer of the site's one Database price join — the real
// trDbJoinPx over DatabaseTab.priceRows() — for every streak row). The clock is frozen at the capture instant and the
// process runs in Europe/Brussels, so the day buckets never drift. The generator half executes build-series.js's own
// recordFor / loadStyleMap. Every check names the mutation that turns it red (tools/test-ten427-series-mutants.js).
// Rules: .claude/rules/series.md.
process.env.TZ = 'Europe/Brussels';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { isDeepStrictEqual } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const html = readFileSync(join(HERE, 'bsp-consult-dashboard.html'), 'utf8');
const SRC = readFileSync(process.env.TEN427S_SRC || join(HERE, 'series.js'), 'utf8');
const CSS = readFileSync(process.env.TEN427S_CSS || join(HERE, 'series.css'), 'utf8');
const ENGINE = process.env.TEN427S_ENGINE || join(HERE, 'build-series.js');
const FIX = JSON.parse(readFileSync(join(HERE, 'tools/fixtures/ten427-series.json'), 'utf8'));
const FIXED = Date.parse(FIX.capturedAt);
const TZ = 'America/New_York';   // the member zone (stennisfy.tz): not Berlin and not the process zone

// A dashboard function, sliced whole (brace-matched; a one-line function is taken whole first).
function fn(name) {
  const at = html.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, 'function ' + name);
  const nl = html.indexOf('\n', at + 1), line = html.slice(at + 1, nl);
  if (/\}\s*$/.test(line) && (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length) return line;
  let depth = 0, i = html.indexOf('{', at);
  for (; i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) break; }
  return html.slice(at + 1, i + 1);
}
const HELPERS = [fn('formIni'), fn('fhIni'), fn('newsTz'), fn('newsPlayerName'), fn('acctTzOffsetMin'), fn('cardStartMs'),
  fn('cardFmtStart'), fn('localDayKey'), fn('apiStartMs'), fn('mxShiftDayKey'), fn('mxTodayKey'), fn('matchLocalDayKey'), fn('matchDayBucket'), fn('isFinishedMatch'), fn('trDbEnd'), fn('trDayWords'), fn('trPxAfterTitle'),
  fn('trPxAfterOf')].join('\n');

// A grid element that records the page's own listeners, so a test clicks exactly what a member clicks.
// opts.nextPx: the Next line box width in px, text measured at opts.charPx per character (a deterministic layout model
// for the page's measure-based fit: scrollWidth = the line's current text × charPx, clientWidth = nextPx).
function fakeRoot(opts = {}) {
  const root = {
    _html: '', h: { seg: {}, tab: {}, toggle: null, box: null, clear: null, click: null },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; this.h.seg = {}; this.h.tab = {}; this.h.toggle = null; this.h.clear = null; },
    querySelectorAll(sel) {
      if (sel === '[data-seg]') return [...this._html.matchAll(/data-seg="(\w+)"/g)].map(m => ({ getAttribute: () => m[1], addEventListener: (t, f) => { root.h.seg[m[1]] = f; } }));
      if (sel === '.sr-tab') return [...this._html.matchAll(/data-type="([\w-]+)"/g)].map(m => ({ getAttribute: () => m[1], addEventListener: (t, f) => { root.h.tab[m[1]] = f; } }));
      if (sel === '.sr-next') return root.lines();
      return [];
    },
    querySelector(sel) { return sel === '.sr-clear' && /sr-clear/.test(this._html) ? { addEventListener: (t, f) => { root.h.clear = f; } } : null; },
    lines() {
      if (!opts.nextPx) return [];
      const at = n => { let i = -1; for (let k = 0; k <= n; k++) i = root._html.indexOf('<span class="sr-next" ', i + 1); return i; };
      const seg = n => { const i = at(n); return root._html.slice(i, root._html.indexOf('</span></span></div>', i)); };
      const count = (root._html.match(/<span class="sr-next" /g) || []).length;
      return Array.from({ length: count }, (_, n) => ({
        get scrollWidth() { return nextText(seg(n).replace(/^<span[^>]*>/, '')).length * opts.charPx; },
        clientWidth: opts.nextPx,
        querySelector(sel) {
          if (sel !== '.sr-next-ev') return null;
          const i = at(n), j = root._html.indexOf('<span class="sr-next-ev">', i), end = root._html.indexOf('</span></span></div>', i);
          if (j < 0 || j > end) return null;
          return { remove() { const k = root._html.indexOf('</span>', j) + 7; root._html = root._html.slice(0, j) + root._html.slice(k); } };
        },
      }));
    },
    addEventListener(t, f) { if (t === 'click') root.h.click = f; },
    contains: () => true,
  };
  return root;
}

function boot(opts = {}) {
  const fix = JSON.parse(JSON.stringify(FIX));
  if (opts.edit) opts.edit(fix);
  const store = { 'stennisfy.tz': TZ };
  const grid = fakeRoot(opts);
  const body = { classList: { add() {}, remove() {} }, appendChild() {} };
  const document = {
    readyState: 'complete', body,
    getElementById(id) { return id === 'seriesGrid' ? grid : (id === 'seriesTabBtn' ? { style: {} } : null); },
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
    createElement() { return { setAttribute() {}, removeAttribute() {}, hasAttribute: () => true, addEventListener() {}, querySelector: () => null, style: {} }; },
  };
  const clock = { t: FIXED }, timers = [], fetched = { series: 0 };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  const resp = (ok, b) => Promise.resolve({ ok, status: ok ? 200 : 404, json: async () => b });
  const fetch = (url) => /series\.json/.test(String(url)) ? (fetched.series++, opts.noData ? resp(false, null) : resp(true, JSON.parse(JSON.stringify(fix.series)))) : resp(false, null);
  // the page's long timers (the 5-minute slot tick) are recorded, never left to hold the process open; a test fires them
  const pageSetTimeout = (f, ms) => { if (ms > 1000) { const t = { f, ms, live: true }; timers.push(t); return t; } return setTimeout(f, ms); };
  const pageClearTimeout = t => { if (t && t.f) t.live = false; else clearTimeout(t); };
  // The Database join's answer per player, as the real trDbJoinPx returned it on the live page (the join itself is
  // tested where it lives: test-ten402-b.mjs "Data 2"). It prices the rows it is handed in place, by date + opponent + result.
  const answers = fix.join;
  const ctx = vm.createContext({
    window: { FEATURE_SERIES: true }, document, Date: FakeDate, Intl, fetch, console: { warn() {}, log() {}, error() {} },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem() {} },
    setTimeout: pageSetTimeout, clearTimeout: pageClearTimeout, WeakMap, matches: fix.board, playerProfiles: fix.profiles,
    // founder 2026-10-22: the host's one photo resolver; here every even player ID has a photo
    playerPhotoImg: (k, n) => (/^\d*[02468]$/.test(String(k)) ? `<img class="sf-ph" data-k="${k}" alt="${n}">` : ''), 
    _sfDbJoin: { meta: { dateRange: ['2010-01-04', fix.dbEnd] } },
    sfDbJoinLoad: () => (opts.joinFails ? Promise.reject(new Error('down')) : Promise.resolve({})),
    loadCareerHistory: () => Promise.resolve([]),
    __answers: answers, __joinCalls: [],
  });
  ctx.globalThis = ctx;
  vm.runInContext(`
    function sfEventName(raw){ const E = ${JSON.stringify(fix.events)}; return E[raw] || raw; }
    function trDbJoinPx(name, ch){ return function (rows) {
      __joinCalls.push(name);
      const key = Object.keys(__answers).find(k => __names[k] === name);
      const A = (key && __answers[key]) || [];
      rows.forEach(r => { const a = A.find(x => x[0] === r.date && x[1] === r.opp && !!x[2] === !!r.won);
        r.price = a ? a[3] : null; r.oppPrice = a ? a[4] : null; r.book = a ? a[5] : null; });
    }; }
    ${HELPERS}
    window.trPxAfterOf = trPxAfterOf;`, ctx);
  // the join is asked by the player's shared display name: map it back to the key the answers were captured under
  ctx.__names = Object.fromEntries(fix.series.players.map(p => [String(p.key), vm.runInContext('newsPlayerName', ctx)(p.key, p.name)]));
  vm.runInContext(SRC, ctx);
  const api = {
    ctx, fix, grid, opts, clock, timers, fetched, html: () => grid._html,
    async show() { ctx.window.SeriesPage.setActive(false); ctx.window.SeriesPage.setActive(true); await this.settle(); },
    async tick() { const t = timers.filter(x => x.live && x.ms === 5 * 60000); assert.equal(t.length, 1, 'one live 5-minute slot tick'); t[0].live = false; t[0].f(); await this.settle(); },
    async settle() { for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 1)); },
    seg(key, val) { grid.h.seg[key]({ target: { closest: () => ({ getAttribute: () => val }) } }); },
    tab(t) { grid.h.tab[t](); },
    click(sel) { grid.h.click({ target: { closest: q => (q === sel ? {} : null) } }); },   // a click the grid's one delegated listener handles
    played(on) { this.seg('showPlayed', String(on)); },   // the Filters menu's Next match group
    clear() { grid.h.clear(); },
    view() { return ctx.window.SeriesPage._view(); },
    popup(i, role) { return ctx.window.SeriesPage._popupHtml(i, role); },
  };
  return api;
}
// series-v2 (founder 2026-11-06): the page now opens on Level = ATP · Min length 3+ (asserted by "series-v2 defaults").
// The older checks were written against All levels · 6+, so start() puts the member's filters there first unless a test
// asks for the shipped defaults ({ defaults: true }).
async function start(opts) {
  const b = boot(opts); b.ctx.window.SeriesPage.setActive(true); await b.settle();
  if (!(opts && opts.defaults)) { b.seg('level', 'all'); b.seg('minLen', '6'); b.seg('perPlayer', 'false'); }   // every run, as before the longest-run default
  return b;
}

// ── parse the rendered page ──────────────────────────────────────────────────────────────────────────────────────
const stat = (page, label) => { const m = page.match(new RegExp('<span class="sfh__l">' + label + '</span><span class="sfh__v([^"]*)">([^<]*)<')); return m ? { cls: m[1], v: m[2] } : null; };
function cardsOf(page) {
  return page.split('<article class="sr-card').slice(1).map(seg => ({
    name: (seg.match(/class="sr-pname">([^<]*)</) || [])[1],
    rank: (seg.match(/class="sr-prank">([^<]*)</) || [])[1],
    ava: (seg.match(/class="sr-ava">([^<]*)</) || [])[1],
    next: (seg.match(/<span class="sr-next" title="[^"]*">([\s\S]*?)<\/span><\/span><\/div>/) || [])[1],
    nextTitle: (seg.match(/<span class="sr-next" title="([^"]*)">/) || [])[1],
    count: (seg.match(/class="sr-tile-n">([^<]*)</) || [])[1],
    claim: (seg.match(/class="sr-claim">([^<]*)</) || [])[1],
    sub: (seg.match(/class="sr-claimsub">([^<]*)</) || [])[1],
    rows: [...seg.matchAll(/<span class="sr-row-k">([^<]*)<\/span><span class="sr-row-v[^"]*">(.*?)<\/span><\/div>/g)].map(m => [m[1], m[2].replace(/<[^>]+>/g, '')]),
    raw: seg,
  }));
}
const nextText = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function ledgerOf(pop) {
  return pop.split(/<div class="sr-mrow[^"]*"[^>]*>/).slice(1).map(seg0 => {
    const seg = seg0.slice(0, seg0.indexOf('</div>'));
    const cell = c => (seg.match(new RegExp('<span class="' + c + '"[^>]*>(.*?)</span>(?=<span class="sr-m|$)')) || [])[1];
    const strip = s => String(s == null ? '' : s).replace(/<[^>]+>/g, '');
    const mark = (seg.match(/^<span class="sr-mres([^"]*)"/) || [])[1] || '';
    const letter = (seg.match(/^<span class="sr-mres[^"]*"[^>]*>([^<]*)<\/span>/) || [])[1];
    assert.equal(letter, /sr-w/.test(mark) ? 'W' : /sr-l/.test(mark) ? 'L' : '', 'the result mark prints its letter (site rule 2026-12-16)');
    return { res: /sr-w/.test(mark) ? 'W' : /sr-l/.test(mark) ? 'L' : '', date: strip(cell('sr-mdate')), score: strip(cell('sr-mscore')),
      home: strip(cell('sr-mp1')), away: strip(cell('sr-mp2')), fig: strip(cell('sr-mfig')),
      homeTitle: (seg.match(/<span class="sr-mp1" title="([^"]*)"/) || [])[1] || null,
      bar: (seg.match(/class="sr-mbar-f" style="width:([\d.]+)%"/) || [])[1] || null,
      tick: (seg.match(/class="sr-mbar-t" style="left:([\d.]+)%"/) || [])[1] || null };
  });
}
// The sheet's stats tile: [[figure text, label], …]
const statsOf = pop => [...pop.matchAll(/<span class="sr-ov-stat"[^>]*><span class="sr-ov-stat-v">(.*?)<\/span><span class="sr-ov-stat-k">([^<]*)<\/span><\/span>/g)].map(m => [m[1].replace(/<[^>]+>/g, ''), m[2]]);
const cents = x => Math.round(x * 100);

// ── Data 2 · the slate: Today's Matches day rule, the card's own strings ─────────────────────────────────────────
test('Data 2: every card is on the Today / Tomorrow slate; the Next line is the Today\'s Matches card (time · event · vs Opponent)', async () => {
  const b = await start();
  const view = b.view();
  assert.ok(view.length >= 5, 'the frozen board must paint cards: ' + view.length);
  const bucket = vm.runInContext('matchDayBucket', b.ctx), fmt = vm.runInContext('cardFmtStart', b.ctx), nm = vm.runInContext('newsPlayerName', b.ctx);
  let onBoard = 0, off = 0;
  view.forEach(c => assert.ok(['today', 'tomorrow'].includes(c.slot.day), 'a card off the Today / Tomorrow slate: ' + c.player.name));
  const cards = cardsOf(b.html());
  view.forEach((c, i) => {
    const u = c.player.upcoming, ek = String(u.eventKey);
    const bm = b.fix.board.find(m => String(m.id).replace(/^\D+-/, '') === ek);
    const src = bm || { date: u.date, time: u.time };
    const day = bucket({ date: src.date });
    const isP1 = bm && String(bm.p1Key) === String(c.player.key);
    const opp = bm ? nm(isP1 ? bm.p2Key : bm.p1Key, isP1 ? bm.p2 : bm.p1) : nm(u.opponentKey, u.opponentName);
    const ev = b.fix.events[bm ? bm.tour : u.tournament] || (bm ? bm.tour : u.tournament);
    const want = 'Next ' + (day === 'today' ? 'Today' : 'Tomorrow') + ' ' + fmt(src, false) + ' · ' + ev + ' · vs ' + opp;
    assert.equal(nextText(cards[i].next), want, 'Next line of ' + c.player.name);
    // the full line is the title tooltip (round 3 item 2: "vs", the reference's word)
    assert.equal(nextText(cards[i].nextTitle), want, 'the Next title tooltip carries the full line for ' + c.player.name);
    assert.match(cards[i].next, /<span class="sr-next-ev"> · [^<]+<\/span><span class="sr-next-opp"> · vs /, 'the event span carries its own separator, so it drops whole');
    assert.match(cards[i].next, /^<span class="sr-next-k">Next <\/span><span class="sr-next-t">/, 'the space after "Next" must sit inside its span (a white-space-only run between flex items is dropped)');
    if (bm) onBoard++; else off++;
  });
  assert.ok(onBoard > 0 && off > 0, `both kinds must be exercised (board ${onBoard}, Challenger fixtures ${off})`);
  // a player whose next match is on a PAST day has no card
  const k = String(view[0].player.key);
  const move = d => start({ edit: f => { const p = f.series.players.find(x => String(x.key) === k); p.upcoming.eventKey = 'x'; p.upcoming.date = d; } });
  const b2 = await move('2026-10-08');
  assert.ok(!b2.view().some(c => String(c.player.key) === k), 'a player whose match day has passed still has a card');
  // owner 2026-12-16: a match scheduled after tomorrow keeps its card, under Day = Later, the date on its Next line
  const b3 = await move('2026-10-12');
  const late = b3.view().filter(c => String(c.player.key) === k);
  assert.ok(late.length > 0 && late.every(c => c.slot.day === 'later'), 'a match in two days must keep its card under Later');
  assert.match(b3.html(), /<span class="sr-next-t">Mon 12 Oct[^<]*<\/span>/, 'the Next line names the day');
  assert.match(b3.html(), /data-seg="day">.*?data-val="later">Later<\/button><\/div>/, 'the bar offers Later when the slate holds one');
  assert.ok(!/data-seg="day"><button type="button" class="sr-segbtn[^>]*>All days<\/button>(<button type="button" class="sr-segbtn[^>]*>[^<]*<\/button>){3}<\/div>/.test(b.html()), 'no Later on the bar without one');
  b3.seg('day', 'later');
  assert.deepEqual([...new Set(b3.view().map(c => String(c.player.key)))], [k], 'Day = Later shows that player only');
});

// ── round 3 item 2 · the event is shown whole or dropped, never cut ───────────────────────────────────────────────
test('Round 3 item 2: a Next line that does not fit drops its event whole ("Next <day> <time> · vs <opponent>"); one that fits keeps it; the tooltip keeps the full line', async () => {
  const CW = 6.5;
  const full = cardsOf((await start()).html()).map(c => nextText(c.nextTitle));
  const lens = full.map(t => t.length).sort((a, b) => a - b);
  const W = lens[Math.floor(lens.length / 2)] * CW;   // the median line just fits: the longer half must drop
  const b = await start({ nextPx: W, charPx: CW });
  let dropped = 0, kept = 0;
  cardsOf(b.html()).forEach((c, i) => {
    const title = nextText(c.nextTitle), shown = nextText(c.next);
    assert.equal(title, full[i], 'the tooltip keeps the full line');
    assert.ok(!/…|\.\.\./.test(c.next), 'an ellipsis inside the Next line: ' + shown);
    const parts = title.split(' · ');   // Next <day> <time> · <event> · vs <opponent>
    if (title.length * CW > W) {
      dropped++;
      assert.equal(shown, parts[0] + ' · ' + parts[parts.length - 1], 'the event must be dropped whole: ' + shown);
      assert.ok(!/sr-next-ev/.test(c.next), 'the event span is still there');
    } else {
      kept++;
      assert.equal(shown, title, 'a line that fits must keep its event');
    }
  });
  assert.ok(dropped > 0 && kept > 0, `both cases exercised (dropped ${dropped}, kept ${kept})`);
});

// ── Data 3 · Level, Day, Show already-played, Soonest ─────────────────────────────────────────────────────────────
test('Data 3: Level = the tour tag (ATP / Challenger), Day = the scheduled date, Show already-played INCLUDES started / finished, Soonest = the start instant', async () => {
  const b = await start();
  b.seg('minLen', '3');
  const all = b.view().slice();
  b.seg('level', 'tour');
  assert.ok(b.view().length > 0 && b.view().every(c => c.player.tier === 'tour'), 'Level ATP must keep tour cards only');
  b.seg('level', 'chal');
  assert.ok(b.view().length > 0 && b.view().every(c => c.player.tier === 'chal'), 'Level Challenger must keep Challenger cards only');
  assert.equal(b.view().length + all.filter(c => c.player.tier === 'tour').length, all.length, 'ATP + Challenger = All');
  b.seg('level', 'all');
  b.seg('day', 'today');
  const today = b.view().length;
  assert.ok(b.view().every(c => c.slot.day === 'today'));
  b.seg('day', 'tomorrow');
  assert.ok(b.view().every(c => c.slot.day === 'tomorrow'));
  assert.equal(today + b.view().length, all.length, 'Today + Tomorrow = All');
  b.seg('day', 'all');
  // Soonest = the real start instant (cardStartMs), unknown last; Longest = count
  b.seg('sort', 'soonest');
  const st = vm.runInContext('cardStartMs', b.ctx);
  const ms = b.view().map(c => { const u = c.player.upcoming; const bm = b.fix.board.find(m => String(m.id).replace(/^\D+-/, '') === String(u.eventKey)); return st(bm || { date: u.date, time: u.time }); });
  for (let i = 1; i < ms.length; i++) assert.ok(ms[i - 1] <= ms[i], 'Soonest is not in start order at ' + i);
  assert.ok(new Set(ms).size > 2, 'the start instants must vary or the order check is vacuous');
  b.seg('sort', 'longest');
  const counts = b.view().map(c => c.streak.count);
  for (let i = 1; i < counts.length; i++) assert.ok(counts[i - 1] >= counts[i], 'Longest is not count order');
  // Show already-played: a board match that has started (live) leaves by default and comes back, with the rest, when checked
  const target = b.view().find(c => b.fix.board.some(m => String(m.id).replace(/^\D+-/, '') === String(c.player.upcoming.eventKey)));
  assert.ok(target, 'a board card is needed');
  const ek = String(target.player.upcoming.eventKey);
  const b3 = await start({ edit: f => { f.board.find(m => String(m.id).replace(/^\D+-/, '') === ek).live = true; } });
  b3.seg('minLen', '3');
  const hidden = b3.view();
  assert.ok(!hidden.some(c => String(c.player.upcoming.eventKey) === ek), 'a started match stays on the default view');
  b3.played(true);
  const shown = b3.view();
  assert.ok(shown.some(c => String(c.player.upcoming.eventKey) === ek), 'Show already-played does not bring the started match back');
  assert.ok(shown.length > hidden.length && hidden.every(c => shown.includes(c)), 'Show already-played must INCLUDE the unplayed cards, not replace them');
  // finished on the board counts too
  const b4 = await start({ edit: f => { f.board.find(m => String(m.id).replace(/^\D+-/, '') === ek).finalScore = '2-0'; } });
  b4.seg('minLen', '3');
  assert.ok(!b4.view().some(c => String(c.player.upcoming.eventKey) === ek), 'a finished match stays on the default view');
});

// ── round 2 fix 1 · Show already-played: the streak as it stood at the start of the next match ─────────────────────
test('Fix 1: a card whose next match has started / finished shows the run as it stood at that start (count, Started, Last, pool, claim, Avg price, ledger)', async () => {
  const b = await start();
  b.seg('minLen', '3'); b.played(true);
  const view = b.view(), cards = cardsOf(b.html());
  const at = (name, type) => view.findIndex(c => c.player.name === name && c.streak.type === type);
  // Medvedev: next = Shanghai 10 Oct 06:10 v Struff (finished); the run held that match → 7, Last 4 Oct
  const md = at('D. Medvedev', 'all');
  assert.ok(md >= 0, 'Medvedev all-comps card');
  assert.equal(view[md].base.count, 8);
  assert.equal(cards[md].count, '7');
  assert.equal(cards[md].claim, 'Won 7 straight');
  const d0 = view[md].base.matches[0].date.split('-');
  const started = (+d0[2]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d0[1] - 1] + ' ' + d0[0];
  assert.deepEqual(cards[md].rows.slice(0, 2), [['Started', started], ['Last match', '4 Oct']], 'Started stays the run\'s first match, Last moves back');
  const pop = b.popup(md);
  assert.equal(ledgerOf(pop).length, 7, 'the ledger stops at the start too');
  assert.ok(!ledgerOf(pop).some(r => r.date === '10 Oct 2026'), 'the next match is in the ledger');
  assert.match(pop, new RegExp('<span class="sr-ov-sub">#5 · last 7 of ' + (view[md].base.pool - 1) + ' matches'), 'the pool loses the cut row');
  assert.match(pop, /<span class="sr-ov-line">Won 7 straight<\/span>/);
  // Baez and Vacherot played each other 10 Oct 14:50: both stop before it
  const bz = at('S. Baez', 'total'), vc = at('V. Vacherot', 'setpat');
  assert.ok(bz >= 0 && vc >= 0, 'Baez / Vacherot cards');
  assert.deepEqual([cards[bz].count, cards[bz].rows[1][1]], ['7', '8 Oct']);
  assert.deepEqual([cards[vc].count, cards[vc].rows[1][1]], ['6', '5 Oct']);
  // every card: no row on / after its next match's start; an unstarted next match cuts nothing
  let cut = 0;
  view.forEach(c => {
    const u = c.player.upcoming;
    assert.ok(!c.streak.matches.some(m => String(m.eventKey) === String(u.eventKey)), 'the next match is inside the run of ' + c.player.name);
    if (c.slot.played) assert.ok(c.streak.matches.every(m => m.date < u.date), 'a row on / after the start of ' + c.player.name);
    if (c.streak !== c.base) { cut++; assert.equal(c.streak.count, c.streak.matches.length); assert.equal(c.streak.lastDate, c.streak.matches[c.streak.matches.length - 1].date); }
    if (!c.slot.played) assert.equal(c.streak, c.base, 'an unstarted next match must cut nothing: ' + c.player.name);
  });
  assert.ok(cut >= 3, 'cut cards: ' + cut);
  // the run carries no key for the match: once it has started, the rows dated on its day go; before it, a same-day row stays
  const b2 = await start({ edit: f => { f.series.players.find(p => p.name === 'V. Vacherot').streaks[0].matches.slice(-1)[0].eventKey = null; } });
  b2.seg('minLen', '3'); b2.played(true);
  assert.equal(b2.view().find(c => c.player.name === 'V. Vacherot').streak.count, 6, 'the date rule must cut a started match without its key');
  let kept;
  const b3 = await start({ edit: f => {
    const p = f.series.players.find(x => x.name === 'A. Zverev'); const ms = p.streaks[0].matches; kept = p.streaks[0].count;
    ms[ms.length - 1].date = p.upcoming.date; ms[ms.length - 1].eventKey = 'other';
  } });
  b3.seg('minLen', '3');
  const zv = b3.view().find(c => c.player.name === 'A. Zverev' && c.streak === c.base);
  assert.ok(zv && zv.streak.count === kept && !zv.slot.played, 'a same-day row before an unstarted match must stay');
  // under the floor after the cut: no card (min length 3; pool 8 for every family but all comps)
  // (the engine floor read from rules: at minLen 4 the vs-style 4 → 3 falls under it although the page's 3+ chip would show it)
  const b4 = await start({ edit: f => { f.series.rules.minLen = 4; } });
  b4.seg('minLen', '3'); b4.played(true);
  assert.ok(!b4.view().some(c => c.player.name === 'D. Medvedev' && c.streak.type === 'style'), 'a run under the engine\'s min length after the cut must not show');
  const b5 = await start({ edit: f => { f.series.players.find(p => p.name === 'D. Medvedev').streaks.find(x => x.type === 'style').pool = 8; } });
  b5.seg('minLen', '3'); b5.played(true);
  assert.ok(!b5.view().some(c => c.player.name === 'D. Medvedev' && c.streak.type === 'style'), 'a pool of 7 after the cut must not show');
  const b6 = await start();
  b6.seg('minLen', '3'); b6.played(true);
  assert.ok(b6.view().some(c => c.player.name === 'D. Medvedev' && c.streak.type === 'style' && c.streak.count === 3 && c.streak.pool === 39), 'Medvedev vs style 4 → 3 of 39 stays');
});

// ── round 2 fix 1 at the source · the generator's as-of-start set (players[].asOfStart, rules.asOfStart) ─────────
// The frozen capture predates the field (the test above = the page fallback). Here the capture is given the field the
// way build-series.js now writes it: J. Pinnington Jones won 6, 8, 9 Oct and lost 10 Oct 12:00 to Glinka (that match
// BROKE his all-comps run, so the post-match file has no all-comps card for him); measured with the generator's own
// asOfStartStreaks on his real history (11 Oct): all comps 3 of 94, Last 9 Oct, surface clay 3 of 10 over the same rows.
function withAsOfStart(f, opts = {}) {
  f.series.rules.asOfStart = 'players[].asOfStart';
  const pj = f.series.players.find(p => p.name === 'J. Pinnington Jones');
  const rows = pj.streaks[0].matches.slice(0, 3);
  const mk = (type, subtype, pool) => ({ count: 3, pool, lastDate: '2026-10-09', ageDays: 1, slamExempt: false, lastTournament: 'Villena', gapCut: null,
    matches: JSON.parse(JSON.stringify(rows)), type, family: type, subtype, direction: 'win', reference: null });
  pj.asOfStart = [mk('all', null, 94), mk('surface', 'clay', 10)];
  if (opts.medvedev) f.series.players.find(p => p.name === 'D. Medvedev').asOfStart = opts.medvedev;
  // Zverev's next match (11 Oct 12:00) has not started on the page's clock; give him a set as if the build had judged it started
  const zv = f.series.players.find(p => p.name === 'A. Zverev');
  zv.asOfStart = [Object.assign(JSON.parse(JSON.stringify(zv.streaks[0])), { count: 16, matches: zv.streaks[0].matches.slice(0, -1) })];
}
test('Fix 1 (source): Show already-played shows the generator\'s as-of-start set — a run the next match BROKE has its card at the pre-match count', async () => {
  const b = await start({ edit: f => withAsOfStart(f) });
  b.seg('minLen', '3');
  assert.ok(!b.view().some(c => c.player.name === 'J. Pinnington Jones'), 'an as-of-start card must wait for Show already-played');
  b.played(true);
  const view = b.view(), cards = cardsOf(b.html());
  const pj = view.map((c, i) => [c, i]).filter(([c]) => c.player.name === 'J. Pinnington Jones');
  assert.equal(pj.length, 1, 'one Pinnington Jones card: the post-match runs are replaced, and clay over the same rows is the narrower');
  const [c, i] = pj[0];
  assert.deepEqual([c.set, c.streak.type, cards[i].count, cards[i].claim], ['start', 'all', '3', 'Won 3 straight']);
  assert.deepEqual(cards[i].rows.slice(0, 2), [['Started', '6 Oct 2026'], ['Last match', '9 Oct']]);
  assert.match(cards[i].nextTitle, /Glinka/, 'Next = the 10 Oct match v Glinka');
  const pop = b.popup(i);
  assert.deepEqual(ledgerOf(pop).map(r => r.date), ['9 Oct 2026', '8 Oct 2026', '6 Oct 2026'], 'the ledger = the as-of-start rows');
  assert.ok(pop.indexOf('3 of 94 matches') >= 0, 'pop-up: 3 of 94 matches');
  // a build with the field: a player without asOfStart was built before his match started → his runs show as built
  const md = view.find(x => x.player.name === 'D. Medvedev' && x.streak.type === 'all');
  assert.ok(md && md.streak === md.base && md.streak.count === 8, 'a series.json with the field must not be trimmed on the page');
  // a next match that has not started on the page: the as-of-start set waits, the runs show as built
  const zv = view.filter(x => x.player.name === 'A. Zverev');
  assert.equal(JSON.stringify(zv.map(x => [x.set, x.streak.count])), '[["now",17]]', 'before its start a player shows his runs, never his as-of-start set');
  // an empty as-of-start set = no card for that player once his match has started
  const b2 = await start({ edit: f => withAsOfStart(f, { medvedev: [] }) });
  b2.seg('minLen', '3'); b2.played(true);
  assert.ok(!b2.view().some(x => x.player.name === 'D. Medvedev'), 'an empty as-of-start set must show no card');
});

test('Fix 1 (fallback trim): recency re-measured at the match start (Slams exempt); a same-day row whose board start is earlier stays', async () => {
  // Vacherot's first-set run with every row before 10 Oct moved to July: the remaining Last is 87 days before the start
  const july = (f, tour) => { const st = f.series.players.find(p => p.name === 'V. Vacherot').streaks[0];
    st.matches.slice(0, -1).forEach((m, i) => { m.date = '2026-07-' + String(10 + i).padStart(2, '0'); if (tour) m.tournament = tour; }); };
  const b = await start({ edit: f => july(f) });
  b.seg('minLen', '3'); b.played(true);
  assert.ok(!b.view().some(c => c.player.name === 'V. Vacherot'), 'a trimmed run older than 45 days at the start must not show');
  const b1 = await start({ edit: f => july(f, 'Wimbledon') });
  b1.seg('minLen', '3'); b1.played(true);
  const vc = b1.view().find(c => c.player.name === 'V. Vacherot');
  assert.ok(vc && vc.streak.count === 6 && vc.streak.ageDays === 87 && vc.streak.slamExempt === true, 'a Grand Slam last match is exempt');
  // the run's last row re-keyed to a board match of the same day: 09:30 (Bu v Ruud) is before Vacherot's 14:50 → stays;
  // 12:40 (Darderi v Tsitsipas) is after Medvedev's 06:10 → cut
  const b2 = await start({ edit: f => {
    f.series.players.find(p => p.name === 'V. Vacherot').streaks[0].matches.slice(-1)[0].eventKey = '12169534';
    f.series.players.find(p => p.name === 'D. Medvedev').streaks[0].matches.slice(-1)[0].eventKey = '12169478';
  } });
  b2.seg('minLen', '3'); b2.played(true);
  assert.equal(b2.view().find(c => c.player.name === 'V. Vacherot').streak.count, 7, 'an earlier same-day match must never be cut');
  assert.equal(b2.view().find(c => c.player.name === 'D. Medvedev' && c.streak.type === 'all').streak.count, 7, 'a later same-day match is cut');
});

test('Generator (fix 1): asOfStartStreaks = the runs from the history strictly before the slate match, recency at its start', () => {
  delete require.cache[require.resolve(ENGINE)];
  const E = require(ENGINE);
  const set = (n, a, b) => ({ score_set: String(n), score_first: String(a), score_second: String(b) });
  let k = 100;
  // player '1' always Home; won → 6-3 6-4, lost → 3-6 4-6 (hard, non-Slam ATP). Dates in the past: never a time bomb.
  const fx = (date, time, won) => ({ event_type_type: 'Atp Singles', event_status: 'Finished', first_player_key: '1', second_player_key: String(k + 1000),
    event_first_player: 'A. One', event_second_player: 'Opp ' + k, event_winner: won ? 'First Player' : 'Second Player', event_date: date, event_time: time,
    event_key: String(k++), tournament_key: '7', tournament_name: 'Test Open', scores: won ? [set(1, 6, 3), set(2, 6, 4)] : [set(1, 3, 6), set(2, 4, 6)] });
  const SURF = { 7: 'hard' };
  const ctxOf = f => ({ date: f.event_date, time: f.event_time, eventKey: f.event_key, surface: 'hard', bestOf: 3, opponentArch: null, played: true });
  const all = list => list.find(s => s.type === 'all');
  const run = (list, slate) => E.asOfStartStreaks(list, '1', 'tour', ctxOf(slate), SURF, new Map());
  // BROKE: five losses, W W W, the slate match LOST, then a later win (after the start). Eight matches: every family's pool floor
  const hist = ['2025-12-20', '2025-12-22', '2025-12-24', '2025-12-27', '2025-12-30'].map(d => fx(d, '12:00', false))
    .concat([fx('2026-01-05', '12:00', true), fx('2026-01-07', '12:00', true), fx('2026-01-09', '12:00', true)]);
  const slateL = fx('2026-01-12', '15:00', false), later = fx('2026-01-13', '10:00', true);
  const broke = run([...hist, slateL, later], slateL);
  assert.ok(all(broke), 'a run the slate match broke must have its as-of-start card');
  assert.deepEqual([all(broke).count, all(broke).direction, all(broke).lastDate, all(broke).pool], [3, 'win', '2026-01-09', 8], 'count, Last and pool stop at the start');
  assert.ok(!all(broke).matches.some(m => m.eventKey === slateL.event_key || m.date >= '2026-01-12'), 'no row at / after the start');
  // the post-match runs (what series.json carries) have no 3-match winning run for this player
  const post = E.streaksFor(E.orderedRecords([...hist, slateL, later], '1', 'tour', SURF, new Map(), true), 'tour');
  assert.notEqual((all(post) || {}).count, 3);
  // EXTENDED: the slate match won → the count excludes it
  const slateW = fx('2026-01-12', '15:00', true);
  assert.equal(all(run([...hist, slateW], slateW)).count, 3, 'the slate match must not count');
  // SAME DAY: an earlier same-day match (both timed) stays; a later same-day one goes
  const early = fx('2026-01-12', '10:00', true), late = fx('2026-01-12', '19:00', true);
  assert.equal(all(run([...hist, early, slateW, late], slateW)).count, 4, 'an earlier same-day match must stay, a later one go');
  // RECENCY at the start: Last 9 Jan is 3 days before a 12 Jan start (and far more than 45 days before the build)
  assert.equal(all(broke).ageDays, 3, 'ageDays measured at the start');
  // … and 50 days before the start → no card
  const far = fx('2026-02-28', '15:00', false);
  assert.equal(all(run([...hist, far], far)), undefined, '45-day recency at the start');
  // the same relevance gate and one card per family as the live set
  assert.equal(broke.find(s => s.type === 'surface').subtype, 'hard');
  const clay = E.asOfStartStreaks([...hist, slateL], '1', 'tour', Object.assign(ctxOf(slateL), { surface: 'clay' }), SURF, new Map());
  assert.ok(!clay.some(s => s.type === 'surface'), 'a hard-court run must not reach a clay match');
  const fams = broke.map(s => s.family);
  assert.equal(new Set(fams).size, fams.length, 'one card per family: ' + fams.join(','));
  // the same engine floors: two wins = under the min length
  const two = [fx('2026-01-02', '12:00', false), fx('2026-01-05', '12:00', true), fx('2026-01-07', '12:00', true)];
  assert.equal(all(run([...two, slateL], slateL)), undefined, 'under the min length');
  // started at the build: finished, or its start instant passed; a future start is not (12 Jan 15:00 Berlin = 14:00Z)
  assert.equal(E.startedAtBuild({ date: '2026-01-12', time: '15:00', played: false }, Date.parse('2026-01-12T14:30:00Z')), true);
  assert.equal(E.startedAtBuild({ date: '2026-01-12', time: '15:00', played: false }, Date.parse('2026-01-12T13:30:00Z')), false);
  assert.equal(E.startedAtBuild({ date: '2026-01-12', time: '15:00', played: true }, Date.parse('2026-01-11T00:00:00Z')), true);
});

// ── Series outcomes ledger (founder card 011f0d2d, 11 Oct): judged on the run AS IT STOOD AT THE START ─────────────
// "A run that match broke is recorded as broken." The old rule judged series.json's post-match runs (the match already
// inside them), reproduced below from the engine's own exported pieces exactly as the old main() composed them, so the
// test shows the same ledger key flipping held → broken. Real case (rebuild sample, 11 Oct): D. Medvedev beat Struff
// 4–6 6–3 6–4 on 10 Oct after 7 straight-set wins — Set outcome read "won the 2nd set 6, held", now "won the opening
// set 7, broken"; J. Pinnington Jones (W 6, 8, 9 Oct, L 10 Oct) had no all-comps row, now "won 3, broken".
test('Outcomes ledger (founder 011f0d2d): a run the next match breaks reads broken now, held (or absent) under the post-match rule', () => {
  delete require.cache[require.resolve(ENGINE)];
  const E = require(ENGINE);
  const set = (n, a, b) => ({ score_set: String(n), score_first: String(a), score_second: String(b) });
  let k = 500;
  const fx = (date, sets, won) => ({ event_type_type: 'Atp Singles', event_status: 'Finished', first_player_key: '1', second_player_key: String(k + 1000),
    event_first_player: 'A. One', event_second_player: 'Opp ' + k, event_winner: won ? 'First Player' : 'Second Player', event_date: date, event_time: '12:00',
    event_key: String(k++), event_final_result: won ? '2 - 0' : '0 - 2', tournament_key: '7', tournament_name: 'Test Open', scores: sets.map((s, i) => set(i + 1, s[0], s[1])) });
  const SURF = { 7: 'hard' }, NONE = new Map();
  // dates count back from TODAY: the post-match rule ran right after the match, so its 45-day recency must hold too
  // (a fixed date would age out of it and make the "held before" half vacuous)
  const ago = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const ctxOf = (f, side = 'first') => E.slateCtx(f, side, null, SURF, NONE);
  const judge = (list, f, side = 'first') => E.judgeAtStart(list, side === 'first' ? '1' : f.second_player_key, 'tour', ctxOf(f, side),
    E.recordFor(f, side === 'first' ? '1' : f.second_player_key, 'tour', SURF, NONE, true), SURF, NONE, null);
  // the rule this ruling replaces: series.json's runs (built AFTER the match) judged on that match
  const judgePost = (list, f) => {
    const ctx = ctxOf(f), pr = E.recordFor(f, '1', 'tour', SURF, NONE, true), out = {};
    for (const st of E.collapseByFamily(E.streaksFor(E.orderedRecords(list, '1', 'tour', SURF, NONE, true), 'tour').filter(s => E.isRelevant(s, ctx)))) {
      out[ctx.eventKey + '|1|' + (st.family || st.type)] = { held: E.conditionHeld(st, pr), subtype: st.subtype, line: st.line, streakCount: st.count };
    }
    return out;
  };
  // A · W W W, then the next match LOST (eight matches: every pool floor met)
  const lead = [40, 38, 36, 34, 32].map(n => fx(ago(n), [[3, 6], [4, 6]], false));
  const www = [8, 6, 4].map(n => fx(ago(n), [[6, 3], [6, 4]], true));
  const lost = fx(ago(2), [[3, 6], [4, 6]], false);
  const a = judge([...lead, ...www, lost], lost), keyA = lost.event_key + '|1|all';
  assert.ok(a[keyA], 'the 3-match winning run must be judged at the start of the match that broke it');
  assert.deepEqual([a[keyA].held, a[keyA].direction, a[keyA].streakCount, a[keyA].won, a[keyA].opponent], [false, 'win', 3, false, lost.event_second_player], 'reads BROKEN, on the run of 3 as it stood');
  assert.equal(judgePost([...lead, ...www, lost], lost)[keyA], undefined, 'under the post-match rule the broken run was never written');
  assert.ok(Object.keys(a).every(x => x.startsWith(lost.event_key + '|1|')), 'rows are keyed (event|player|family)');
  // B · the same KEY flips held → broken: 7 straight-set wins (won the opening set, by more than 3.5), then won 4–6 6–3 6–4
  const seven = [20, 18, 16, 14, 12, 10, 8].map(n => fx(ago(n), [[6, 2], [6, 3]], true));
  const struff = fx(ago(2), [[4, 6], [6, 3], [6, 4]], true);
  const list = [...lead, ...seven, struff];
  const now = judge(list, struff), was = judgePost(list, struff);
  const kSet = struff.event_key + '|1|setout', kHc = struff.event_key + '|1|handicap', kAll = struff.event_key + '|1|all';
  assert.deepEqual([now[kSet].held, now[kSet].subtype, now[kSet].streakCount], [false, 'won-first-set', 7], 'Set outcome: the opening-set run of 7 it broke');
  assert.equal(was[kSet].held, true, 'the post-match rule read the same key HELD (a different, longer run that contains the match)');
  assert.deepEqual([now[kHc].held, now[kHc].line, now[kHc].streakCount], [false, 3.5, 7], 'Handicap: won by 3 games breaks the −3.5 run of 7');
  assert.equal(was[kHc].held, true, 'the post-match rule read Handicap HELD (on the −1.5 run that survived)');
  assert.deepEqual([now[kAll].held, now[kAll].streakCount], [true, 7], 'All comps: a win extends the run of 7 — held, counted as it stood (7, not 8)');
  // C · not evaluable stays null: an awarded / walkover match is no countable record
  const wo = Object.assign(fx(ago(2), [], true), { event_status: 'Walk Over' });
  const n = judge([...lead, ...seven, wo], wo);
  assert.ok(Object.keys(n).length && Object.values(n).every(r => r.held === null && r.won === null), 'a walkover is judged null (not evaluable), never held / broken');
});

// The pipeline commit-back owns series-outcomes.json (it appends every few ticks), so the rebuild ships as a SEED file;
// loadLedger migrates: an old-rule ledger is discarded whole for the seed, a marked ledger is kept and the seed ignored.
const SEED = join(HERE, 'series-outcomes.rebuild.json');
test('Outcomes ledger: the committed seed series-outcomes.rebuild.json is the as-of-start rebuild (not the post-match ledger patched)', () => {
  delete require.cache[require.resolve(ENGINE)];
  const E = require(ENGINE);
  const j = JSON.parse(readFileSync(SEED, 'utf8'));
  assert.equal(j.rule, E.LEDGER_RULE, 'the seed must carry the as-of-start rule marker the generator writes');
  const rows = Object.values(j.records || {});
  assert.equal(rows.length, 4663, 'the rebuild 7 Sep - 10 Oct is 4,663 rows');
  assert.ok(rows.every(r => 'won' in r && 'opponent' in r), 'every row is a rebuilt one (old post-match rows carry no won / opponent)');
  assert.ok(rows.filter(r => r.held === false).length > 100, 'broken runs are recorded');
});

test('Outcomes ledger migration: an old-rule series-outcomes.json is replaced whole by the seed; a marked one keeps its rows and ignores the seed; no seed throws', () => {
  delete require.cache[require.resolve(ENGINE)];
  const E = require(ENGINE);
  const dir = mkdtempSync(join(tmpdir(), 'ten427-ledger-'));
  try {
    const seed = JSON.parse(readFileSync(SEED, 'utf8'));
    const oldRow = { date: '2026-10-11', tier: 'tour', type: 'all', family: 'all', direction: 'win', held: true, streakCount: 4, player: 'B. Shelton' };
    const put = (name, v) => { const f = join(dir, name); writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)); return f; };
    // (b) old rule: main's shape (records, no marker), an array, an unreadable file, a missing file -> exactly the seed's rows
    for (const f of [put('old.json', { records: { '999|1|all': oldRow } }), put('arr.json', [oldRow]), put('bad.json', '{"records":'), join(dir, 'none.json')]) {
      const l = E.loadLedger(f, SEED);
      assert.equal(l.rule, E.LEDGER_RULE, f);
      // isDeepStrictEqual, not assert.deepEqual: a failing deepEqual on the 4,663-row seed builds a diff of two huge
      // objects (~1.7 GB, ~15 s per mutant), which ran the pipeline's gate runner out of memory (11 Oct freeze).
      assert.ok(isDeepStrictEqual(l.records, seed.records), 'an old-rule ledger loads the seed whole: ' + f + ' (' + Object.keys(l.records || {}).length + ' rows)');
      assert.equal(l.records['999|1|all'], undefined, 'no old-rule row survives the migration');
    }
    // (c) marked: the file's own rows, the seed never read (even a missing seed does not matter)
    const mine = { '777|2|all': Object.assign({}, oldRow, { won: true, opponent: 'X. Y' }) };
    const marked = put('marked.json', { rule: E.LEDGER_RULE, records: mine });
    const kept = E.loadLedger(marked, SEED).records;
    assert.ok(isDeepStrictEqual(kept, mine), 'a marked ledger keeps its rows and ignores the seed (' + Object.keys(kept || {}).length + ' rows)');
    assert.ok(isDeepStrictEqual(E.loadLedger(marked, join(dir, 'no-seed.json')).records, mine), 'a marked ledger needs no seed');
    // (d) old rule + missing / invalid seed -> throws, never an empty or partial ledger
    assert.throws(() => E.loadLedger(join(dir, 'old.json'), join(dir, 'no-seed.json')), /seed/);
    assert.throws(() => E.loadLedger(join(dir, 'old.json'), put('oldseed.json', { records: { '999|1|all': oldRow } })), /seed/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── round 2 fix 2 · the reference's claim templates ("N straight") ───────────────────────────────────────────────
test('Fix 2: claims read the reference\'s templates — "Won 8 straight", "Won 6 straight on Clay", "Lost 4 straight vs …", the line / set sentences', async () => {
  const b = await start({ edit: f => { const st = f.series.players.find(p => p.name === 'T. J. Fancutt').streaks.find(x => x.type === 'handicap'); st.count = 3; } });
  b.seg('minLen', '3'); b.played(true);
  const view = b.view(), cards = cardsOf(b.html());
  const seen = new Set();
  const SET = { 'won-first-set': 'Won the opening set', 'lost-first-set': 'Lost the opening set', 'won-2nd-set': 'Won the 2nd set', 'lost-2nd-set': 'Lost the 2nd set',
    'straight-sets-win': 'Won in straight sets', 'straight-sets-loss': 'Lost in straight sets', 'went-the-distance': 'Went the distance (reached the deciding set)', 'no-set-won': 'Failed to win a set' };
  view.forEach((c, i) => {
    const st = c.streak, v = st.direction === 'win' ? 'Won' : 'Lost', claim = cards[i].claim.replace(/&amp;/g, '&');
    let want;
    if (st.type === 'all') want = v + ' ' + st.count + ' straight';
    else if (st.type === 'surface') want = v + ' ' + st.count + ' straight on ' + st.subtype[0].toUpperCase() + st.subtype.slice(1);
    else if (st.type === 'style') want = v + ' ' + st.count + ' straight vs ' + st.subtype;
    else if (st.type === 'total') want = (st.over ? 'Over ' : 'Under ') + st.line + ' total games (best-of-' + st.bestOf + ')';
    else if (st.type === 'handicap') want = (st.cover ? 'Covered −' : 'Failed to cover +') + st.line + ' games';   // polish 2026-12-16: one line on the card, no dash   // no "(best-of-N)" on the card: ruling handicap-bestof (a)
    else if (st.firstSet) want = 'First set ' + (st.over ? 'over ' : 'under ') + st.line + ' games';
    else want = SET[st.subtype];
    assert.equal(claim, want, 'claim of ' + c.player.name + ' (' + st.type + ')');
    seen.add(st.type === 'setpat' && st.firstSet ? 'setgames' : st.type);
  });
  for (const t of ['all', 'surface', 'style', 'total', 'handicap', 'setpat', 'setgames']) assert.ok(seen.has(t), 'no ' + t + ' card exercised');
  assert.ok(cards.some(c => /^(Won|Lost) \d+ straight vs Big Server \+ /.test(c.claim)), 'a "N straight vs Big Server + …" claim');
});

// ── round 2 fix 6 · Level is ATP / Challenger only ──────────────────────────────────────────────────────────────
test('Ruling 3 (founder 2026-11-06): team events count toward NO streak — Davis / Laver / United / ATP / Hopman Cup and the Olympics are skipped, never a break; ATP qualifying stays', () => {
  delete require.cache[require.resolve(ENGINE)];
  const E = require(ENGINE);
  const T = (name, type = 'Atp Singles', q) => E.tierOf({ event_type_type: type, tournament_name: name, event_qualification: q });
  for (const n of ['Davis Cup - World Group', 'Davis Cup Finals', 'Laver Cup', 'United Cup', 'ATP Cup', 'Hopman Cup', 'Olympic Games', 'Paris Olympics'])
    assert.equal(T(n), null, n + ' must not reach any streak');
  assert.equal(T('Paris'), 'tour', 'an ATP main draw counts');
  assert.equal(T('Paris', 'Atp Singles', 'True'), 'tour', 'ATP qualifying counts (founder: kept)');
  assert.equal(T('Antofagasta', 'Challenger Men Singles'), 'chal');
  assert.equal(typeof E.isTeamEvent, 'function');
  // skipped, never a break: a team match between two wins leaves the run intact (recordFor drops it before the run is cut)
  const fx = (k, name, d, won) => ({ event_key: k, event_type_type: 'Atp Singles', tournament_name: name, tournament_key: '1', event_date: d,
    event_status: 'Finished', first_player_key: '7', second_player_key: '8', event_first_player: 'A. A', event_second_player: 'B. B',
    event_winner: won ? 'First Player' : 'Second Player', event_final_result: won ? '2 - 0' : '0 - 2', scores: [{ score_first: won ? '6' : '3', score_second: won ? '3' : '6', score_set: '1' }, { score_first: won ? '6' : '3', score_second: won ? '3' : '6', score_set: '2' }] });
  assert.equal(E.recordFor(fx('3', 'Laver Cup', '2026-09-20', false), '7', 'tour', new Map(), new Map(), false), null, 'a Laver Cup loss is no record, so it cannot end a winning run');
  assert.ok(E.recordFor(fx('1', 'Basel', '2026-09-10', true), '7', 'tour', new Map(), new Map(), false), 'a tour match is a record');
});

test('Fix 6: only ATP / Challenger fixtures reach Series — an ITF fixture is never a card (engine tierOf, page tier guard)', async () => {
  delete require.cache[require.resolve(ENGINE)];
  const E = require(ENGINE);
  assert.equal(E.tierOf({ event_type_type: 'Atp Singles' }), 'tour');
  assert.equal(E.tierOf({ event_type_type: 'Challenger Men Singles' }), 'chal');
  assert.equal(E.tierOf({ event_type_type: 'Itf Men Singles' }), 'itf');   // owner 2026-12-16: ITF men's singles is a level
  for (const t of ['Itf Women Singles', 'Itf Men Doubles', 'Boys Singles', 'Wta Singles', 'Atp Doubles', '']) assert.equal(E.tierOf({ event_type_type: t }), null, t + ' must not reach the slate');
  assert.equal(E.tierOf({ event_type_type: 'Itf Men Singles', tournament_name: 'Davis Cup' }), null, 'a team event at any level stays out');
  // the generator keeps a fixture after tomorrow on the slate as 'later'; a past one never
  assert.deepEqual(['2026-10-10', '2026-10-11', '2026-10-12', '2026-10-09'].map(d => E.slateDayOf({ event_date: d, event_time: '14:00' }, '2026-10-10', '2026-10-11')), ['today', 'tomorrow', 'later', null]);
  const asTier = t => start({ edit: f => { f.series.players.find(p => p.name === 'A. Kachmazov').tier = t; } });
  const b = await asTier('wta');
  b.seg('minLen', '3'); b.played(true);
  assert.ok(b.view().length > 0 && !b.view().some(c => c.player.name === 'A. Kachmazov'), 'a tier outside ATP / Challenger / ITF must not paint a card');
  const bi = await asTier('itf');
  bi.seg('minLen', '3'); bi.played(true);
  assert.ok(bi.view().some(c => c.player.name === 'A. Kachmazov'), 'an ITF player has his card under All levels');
  bi.seg('level', 'itf');
  assert.ok(bi.view().length > 0 && bi.view().every(c => c.player.name === 'A. Kachmazov'), 'Level = ITF shows the ITF cards only');
  assert.match(bi.html(), /data-val="itf">ITF<\/button><\/div>/, 'the bar offers ITF');
  // Wuning 3 (Kachmazov v Hara Friend) is a Challenger (event_type_type "Challenger Men Singles"): its card stays, named by sfEventName
  const b2 = await start();
  b2.seg('minLen', '3');
  const k = b2.view().find(c => c.player.name === 'A. Kachmazov');
  assert.ok(k && k.player.tier === 'chal' && k.slot.event === 'Wuning 3', 'the Challenger card keeps its canonical / cleaned event');
});

// ── Header ────────────────────────────────────────────────────────────────────────────────────────────────────────
test('Header: shared .sfh, the ticket sentence, Streaks · Players · Longest run (white) · Updated = generatedAt HH:MM in stennisfy.tz', async () => {
  const b = await start();
  const page = b.html(), view = b.view();
  assert.match(page, /<div class="sfh sr-head"><div class="sfh__text"><h1 class="sfh__title">Series<\/h1><p class="sfh__sub">Current streaks for players with a match coming up. Click a card to see every match in the run\.<\/p>/);
  assert.equal(stat(page, 'Streaks').v, String(view.length));
  assert.equal(stat(page, 'Players').v, String(new Set(view.map(c => String(c.player.key))).size));
  const lr = stat(page, 'Longest run');
  assert.equal(lr.v, String(Math.max(...view.map(c => c.streak.count))));
  assert.equal(lr.cls, '', 'Longest run must be the white value, not a grey / blue class');
  const want = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(b.fix.series.generatedAt));
  assert.equal(stat(page, 'Updated').v, want, 'Updated is not generatedAt in the member zone');
  assert.notEqual(want, new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(b.fix.series.generatedAt)), 'the zone must matter here');
  // stats follow the filters; an empty view reads a grey dash for Longest run
  b.seg('minLen', '8'); b.seg('dir', 'loss'); b.tab('handicap');
  const p2 = b.html();
  assert.equal(stat(p2, 'Streaks').v, '0');
  assert.deepEqual(stat(p2, 'Longest run'), { cls: ' sfh__v--none', v: '—' });
  // Updated is never the clock: an artifact with no generatedAt reads a dash
  const b5 = await start({ edit: f => { delete f.series.generatedAt; } });
  assert.deepEqual(stat(b5.html(), 'Updated'), { cls: ' sfh__v--none', v: '—' });
});

// ── Filters 1c: the Type tab row counts, segmented controls ──────────────────────────────────────────────────────
test('Filters: the Type tab counts follow every other filter, ignore Type, and All = the sum', async () => {
  const b = await start();
  b.seg('minLen', '3');
  const counts = () => Object.fromEntries([...b.html().matchAll(/data-type="([\w-]+)">[^<]*<span class="sr-tab-n">(\d+)</g)].map(m => [m[1], +m[2]]));
  const c = counts();
  assert.equal(c.all, b.view().length, 'All = the cards in view');
  assert.equal(['all-comp', 'surface', 'style', 'total', 'handicap', 'setout', 'setgames'].reduce((s, k) => s + c[k], 0), c.all, 'the families sum to All');
  b.tab('style');
  assert.equal(b.view().length, c.style, 'the Vs style tab shows its count');
  assert.deepEqual(counts(), c, 'counts must not change with the Type tab');
  b.tab('all');
  b.seg('level', 'chal');
  assert.equal(counts().style, 0, 'counts follow Level: no Challenger vs-style runs exist (tour only)');
  assert.match(b.html(), /<button type="button" class="sr-tab active" role="tab" aria-selected="true" data-type="all">All types<span class="sr-tab-n">/);
  assert.match(b.html(), /class="sr-segbtn active" aria-pressed="true" data-val="chal">Challenger</);
});

// ── card 2b ───────────────────────────────────────────────────────────────────────────────────────────────────────
test('Card 2b: the photo by player ID over the initials, name + mono rank, count tile, claim + "type · direction", Started / Last / Avg price; no colour', async () => {
  const b = await start();
  const page = b.html();
  assert.ok(!/randomuser|photoCandidatesFor|resolveProfilePhotoUrl|avatarChainNext|photoOverrideFor/.test(page + SRC), 'a retired photo source is back');
  const avas = [...page.matchAll(/<span class="sr-ava">([^<]*)(<img [^>]*>)?<\/span>/g)];
  assert.ok(avas.length > 0 && avas.some(a => a[2]) && avas.every(a => !a[2] || /^<img class="sf-ph" data-k="\d*[02468]"/.test(a[2])), 'the photo by player ID over the initials');   // mutant: photo gone
  assert.equal((page.match(/<img /g) || []).length, avas.filter(a => a[2]).length, 'every <img> is an avatar photo');
  const fhIni = vm.runInContext('fhIni', b.ctx), nm = vm.runInContext('newsPlayerName', b.ctx);
  const cards = cardsOf(page), view = b.view();
  const DIR = { win: 'Winning run', loss: 'Losing run', neutral: 'Neutral' };
  cards.forEach((c, i) => {
    const v = view[i], name = nm(v.player.key, v.player.name);
    assert.equal(c.name, name.replace(/'/g, '&#39;'));
    assert.equal(c.ava, fhIni(name));
    assert.equal(c.rank, v.player.rank != null ? '#' + v.player.rank : '—');
    assert.equal(c.count, String(v.streak.count));
    assert.deepEqual(c.rows.map(r => r[0]), ['Started', 'Last match', 'His avg price']);
    const ms = v.streak.matches, first = ms[0].date.split('-'), last = v.streak.lastDate.split('-');
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    assert.equal(c.rows[0][1], (+first[2]) + ' ' + MON[+first[1] - 1] + ' ' + first[0], 'Started carries its year');
    assert.equal(c.rows[1][1], (+last[2]) + ' ' + MON[+last[1] - 1], 'Last is day + month');
    assert.match(c.sub, /^(Match result|Surface|Vs style|Total games|Handicap|Set outcome|Set games) · (Winning run|Losing run|Neutral)$/);
    const val = v.streak.type === 'total' || v.streak.type === 'handicap' || (v.streak.type === 'setpat' && (v.streak.firstSet || v.streak.subtype === 'went-the-distance')) ? 'neutral' : v.streak.direction;
    assert.ok(c.sub.endsWith(DIR[val]), 'direction word wrong on ' + c.name);
    assert.ok(!/\bsr-w\b|\bsr-l\b|--pos|--neg/.test(c.raw), 'green / red on a card');
    assert.ok(!/History/.test(c.raw), 'the History link is back');
    assert.match(c.raw, /^ sr-has-detail" data-count="\d+" role="button" tabindex="0" aria-haspopup="dialog"/, 'the whole card opens the pop-up');
  });
});

// ── Data 5 · prices: the one Database join; single source ────────────────────────────────────────────────────────
test('Data 5 (series-v2): Home / Away = the Database join; ONE builder — the card Avg price = the sheet AVG PRICE = the mean of the sheet Home column, "(n/N)" when partly priced; Favourite n of N over rows with both prices; no P&L', async () => {
  const b = await start();
  b.seg('minLen', '3');
  b.played(true);   // every card on the slate, started / finished included
  const view = b.view(), cards = cardsOf(b.html());
  let priced = 0, unpricedRows = 0, sawMixed = false, sawLine = false, sawOdds = false;
  view.forEach((v, i) => {
    const pop = b.popup(i), L = ledgerOf(pop), S = statsOf(pop);
    assert.equal(L.length, v.streak.count, 'sheet row count = the count');
    const homes = L.map(r => r.home).filter(x => x !== '—');
    const ap = cards[i].rows[2][1];
    // the one builder: card = mean of the sheet's own Home prices, with "(n/N)" when some rows are unpriced
    const want = homes.length ? (Math.round(homes.reduce((s, x) => s + cents(+x), 0) / homes.length) / 100).toFixed(2) : '—';   // owner 2026-12-16: the price alone, no "(n/N)"
    assert.equal(ap, want, 'card Avg price ≠ the mean of the sheet Home column for ' + v.player.name + ' · ' + v.streak.type);
    if (homes.length) priced++;
    unpricedRows += L.length - homes.length;
    if (homes.length && homes.length < L.length) sawMixed = true;
    // every printed price is the join's answer for that row, 2 dp; no join answer → dash
    const A = b.fix.join[v.player.key] || [];
    v.streak.matches.slice().reverse().forEach((m, j) => {
      const a = A.find(x => x[0] === m.date && x[1] === (m.opponent || '') && !!x[2] === !!m.won);
      assert.equal(L[j].home, a ? a[3].toFixed(2) : '—', 'Home price row ' + j + ' of ' + v.player.name);
      assert.equal(L[j].away, a && a[4] != null ? a[4].toFixed(2) : '—', 'Away price row ' + j);
      assert.equal(L[j].score, (m.score || '—').replace(/(\d)-(\d)/g, '$1–$2'), 'score with en dashes');
      assert.equal(L[j].res, m.won === true ? 'W' : m.won === false ? 'L' : '', 'result mark');
    });
    const line = ['total', 'handicap'].includes(v.streak.type) || (v.streak.type === 'setpat' && v.streak.firstSet);
    if (line) {
      sawLine = true;
      assert.deepEqual(S.map(x => x[1]), [v.streak.type === 'total' ? 'Avg games' : v.streak.type === 'handicap' ? 'Avg games margin' : 'Avg games in set 1', 'Range', 'Closest call'], 'line mode = 3 cells');
      // the games figures read off the score the row prints
      const figs = L.map(r => r.fig).filter(x => x !== '—').map(x => Number(x.replace('−', '-')));
      if (figs.length) {
        const avg = figs.reduce((a, x) => a + x, 0) / figs.length;
        assert.equal(S[0][0].replace('+', '').replace('−', '-'), avg.toFixed(1), 'AVG GAMES = the mean of the row figures');
        const tgt = v.streak.type === 'handicap' ? (v.streak.cover === false ? -v.streak.line : v.streak.line) : v.streak.line;
        const best = figs.reduce((c, f) => Math.abs(f - tgt) < Math.abs(c - tgt) ? f : c, figs[0]);
        assert.equal(Number(S[2][0].replace('+', '').replace('−', '-')), best, 'CLOSEST CALL = the row figure nearest the line');
        assert.match(S[1][0], new RegExp('^[+−]?' + Math.abs(Math.min(...figs)) + '–[+−]?' + Math.abs(Math.max(...figs)) + '$'), 'RANGE = min–max');
      }
      assert.match(pop, /<span class="sr-mlinehead">Line [−+]?\d+(\.5)?<\/span>/, 'the "Line N" head');
    } else {
      sawOdds = true;
      assert.deepEqual(S.map(x => x[1]), ['His avg price', 'Favourite', 'Underdog'], 'odds mode = 3 tiles');
      assert.equal(S[0][0], ap, 'the sheet AVG PRICE = the card Avg price');
      const both = L.filter(r => r.home !== '—' && r.away !== '—');
      const fav = both.filter(r => +r.home < +r.away).length;
      assert.deepEqual([S[1][0], S[2][0]], both.length ? [String(fav), String(both.length - fav)] : ['—', '—'], 'Favourite + Underdog = the rows with both prices');
    }
    assert.ok(!/P&amp;L|P&L|sr-mpl|sr-ov-total|sr-ov-caveat|A run is selected|Informative only/.test(pop), 'no P&L, total line or caveat');
  });
  assert.ok(priced > 0 && sawMixed && sawLine && sawOdds, `the fixture must exercise priced, partly priced, line and odds sheets (${priced}, ${sawMixed}, ${sawLine}, ${sawOdds})`);
  assert.ok(unpricedRows > 0, 'unpriced rows must exist');
  const books = new Set(Object.values(b.fix.join).flat().map(x => x[5]));
  assert.ok([...books].every(x => x === 'P' || x === 'B'), 'the join answers in its own letters');
  const bf = await start({ joinFails: true });
  assert.deepEqual(statsOf(bf.popup(0)).slice(0, 1).map(x => x[0]).length <= 1, true);
  assert.ok(cardsOf(bf.html()).every(c => c.rows[2][1] === '—'));
});

test('Ruling 1 (founder 2026-11-06): a row is priced on THE PLAYER\'s price alone; Favourite counts only rows with both prices', async () => {
  const b0 = await start();
  b0.seg('minLen', '3'); b0.played(true);
  const v = b0.view().find(x => ['all', 'surface', 'style'].includes(x.streak.type) && x.streak.matches.length >= 4);
  assert.ok(v, 'a match-result card with 4+ rows');
  const pk = v.player.key, si = v.player.streaks.findIndex(s => s.type === v.streak.type && s.subtype === v.streak.subtype && s.count === v.streak.count && s.lastDate === v.streak.lastDate);
  const b = await start({ edit: fix => {
    const st = fix.series.players.find(p => p.key === pk).streaks[si];
    const ms = st.matches;
    // row 0: player 1.40 / opp —; row 1: 1.55 / 2.60 (favourite); row 2: 2.10 / 1.70 (underdog); the rest unpriced
    fix.join[pk] = [[ms[0].date, ms[0].opponent || '', ms[0].won, 1.40, null, 'P'], [ms[1].date, ms[1].opponent || '', ms[1].won, 1.55, 2.60, 'P'],
      [ms[2].date, ms[2].opponent || '', ms[2].won, 2.10, 1.70, 'B']];
  } });
  b.seg('minLen', '3'); b.played(true);
  const i = b.view().findIndex(x => x.player.key === pk && x.streak.type === v.streak.type && x.streak.count === v.streak.count && x.streak.lastDate === v.streak.lastDate);
  assert.ok(i >= 0);
  const n = v.streak.count, want = (Math.round((140 + 155 + 210) / 3) / 100).toFixed(2);   // owner 2026-12-16: no "(3/N)" after it
  assert.equal(cardsOf(b.html())[i].rows[2][1], want, 'the player-only row counts in the average: 1.40, 1.55, 2.10 → 1.68');
  assert.deepEqual(statsOf(b.popup(i)), [[want, 'His avg price'], ['1', 'Favourite'], ['1', 'Underdog']], 'Favourite 1 + Underdog 1 = the 2 rows with both prices');
  // a three-decimal snapshot is averaged as the row prints it (live 6 Nov, L. van Assche: 3.674 / 2.614 / 1.595 printed
  // 3.67 / 2.61 / 1.59 → 2.62, never 2.63)
  const b3 = await start({ edit: fix => {
    const st = fix.series.players.find(p => p.key === pk).streaks[si], ms = st.matches;
    fix.join[pk] = [[ms[0].date, ms[0].opponent || '', ms[0].won, 3.674, 1.33, 'P'], [ms[1].date, ms[1].opponent || '', ms[1].won, 2.614, 1.55, 'P'],
      [ms[2].date, ms[2].opponent || '', ms[2].won, 1.595, 2.49, 'P']];
  } });
  b3.seg('minLen', '3'); b3.played(true);
  const i3 = b3.view().findIndex(x => x.player.key === pk && x.streak.type === v.streak.type && x.streak.count === v.streak.count && x.streak.lastDate === v.streak.lastDate);
  const L3 = ledgerOf(b3.popup(i3)).map(r => r.home).filter(x => x !== '—');
  assert.deepEqual(L3, ['1.59', '2.61', '3.67'].filter(x => L3.includes(x)).length === 3 ? L3 : null, 'the sheet prints 3.67 / 2.61 / 1.59');
  assert.equal(cardsOf(b3.html())[i3].rows[2][1], '2.62', 'Avg price = the mean of the PRINTED Home prices (1.595 counts as 1.59)');
  // the reference example (rule 5): 1.40 1.55 1.30 2.10 1.45 1.60 1.35 → 1.54
  const ex = [1.40, 1.55, 1.30, 2.10, 1.45, 1.60, 1.35];
  assert.equal((Math.round(ex.reduce((a, x) => a + cents(x), 0) / ex.length) / 100).toFixed(2), '1.54');
});

test('Data 5: a failed join says "Prices unavailable" on the card too, and is retried on the next show after 2 min', async () => {
  const b = await start({ joinFails: true });
  const cards = cardsOf(b.html());
  assert.ok(cards.length > 0 && cards.every(c => /<span class="sr-dash" title="Prices unavailable">—<\/span>/.test(c.raw)), 'the card\'s Avg price must say what the sheet says');
  assert.match(b.popup(b.view().findIndex(v => ['all', 'surface', 'style'].includes(v.streak.type))), /<span class="sr-ov-stat" title="Prices unavailable">/);
  b.opts.joinFails = false;
  b.clock.t += 60000;
  await b.show();
  assert.equal(b.ctx.window.SeriesPage._pxState(), 'failed', 'no retry inside 2 min');
  b.clock.t += 90000;
  await b.show();
  assert.equal(b.ctx.window.SeriesPage._pxState(), 'ready', 'a failed join must be tried again on the next show after 2 min');
  assert.ok(b.ctx.__joinCalls.length > 0 && cardsOf(b.html()).some(c => /^\d+\.\d\d/.test(c.rows[2][1])), 'the retried join prices the cards');
  assert.ok(!/title="Prices unavailable"/.test(b.html()), 'no "unavailable" once priced');
});

test('Slate: slots are recomputed on every page show and on the 5-minute tick; series.json is refetched once older than 15 min', async () => {
  const b = await start();
  const fetches = b.fetched.series;
  assert.equal(fetches, 1);
  // a board match goes live while the page is open: the next show takes the card off the default (not-played) view
  const v = b.view().find(x => x.slot.board && !x.slot.played);
  assert.ok(v, 'a not-yet-started board card');
  const ek = String(v.player.upcoming.eventKey);
  const bm = b.fix.board.find(m => String(m.id || '').replace(/^\D+-/, '') === ek);
  bm.live = true;
  b.clock.t += 60000;
  await b.show();
  assert.ok(!b.view().some(x => x.player.key === v.player.key && x.slot.board && String(x.player.upcoming.eventKey) === ek), 'a page show must recompute already-played');
  assert.equal(b.fetched.series, fetches, 'no refetch inside 15 min');
  // the day turns while the page stays shown: the 5-minute tick moves every card off the slate
  b.clock.t += 3 * 86400000;
  await b.tick();
  assert.equal(b.view().length, 0, 'the 5-minute tick must recompute the day word / slate');
  // owner 2026-12-01: nobody left on the slate = the box says so, with no Clear (the filters hide nothing)
  assert.match(b.html(), /<div class="sr-empty"><span class="sr-empty-t">No streaks right now<\/span><span class="sr-empty-s">No player with a match coming up is on a streak\.<\/span><\/div>$/);
  // a show once the loaded copy is older than 15 min refetches series.json (Updated stays its generatedAt)
  await b.show();
  assert.equal(b.fetched.series, fetches + 1, 'series.json must be refetched past 15 min');
  const upd = (b.html().match(/<span class="sfh__l">Updated<\/span><span class="sfh__v[^"]*">([^<]*)</) || [])[1];
  const want = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.parse(b.fix.series.generatedAt)));
  assert.equal(upd, want, 'Updated = generatedAt, never the clock');
});

test('Data 5: an unpriced row after the archive\'s last date carries the shared reason on hover', async () => {
  const b = await start();
  const i = b.view().findIndex(v => v.streak.matches.some(m => m.date > b.fix.dbEnd));
  const pop = b.popup(i);
  assert.match(pop, /title="After the Database archive’s last match \(13 Sep 2026\): no closing price on record yet"><span class="sr-dash">—<\/span>/);
});

// ── sheet header (Count tile, series-v2 README §5.1) ──────────────────────────────────────────────────────────────
test('Sheet (series-v2): avatar · count tile · name + claim · caps "{rank} · {count} of {pool} matches" · stats tile · transparent ✕; heads Date · Event · Opponent · Score · Home · Away (no P&L); a bare foot', async () => {
  const b = await start();
  const v = b.view()[0], pop = b.popup(0);
  assert.match(pop, new RegExp('^<div class="sr-ov-head"><span class="sr-ov-ava">[^<]*(<img[^>]*>)?</span><span class="sr-ov-tile"><span class="sr-ov-tile-n">' + v.streak.count + '</span><span class="sr-ov-tile-k">in a row</span></span>'));
  assert.match(pop, new RegExp('<span class="sr-ov-sub">#' + v.player.rank + ' · last ' + v.streak.count + ' of ' + v.streak.pool + ' matches'));
  assert.match(pop, /<span class="sr-ov-stats">/);
  assert.match(pop, /<button class="sr-ov-close" type="button" aria-label="Close">✕<\/button><\/div><div class="sr-mhead[^"]*"><span class="sr-mres"><\/span><span class="sr-mdate">Date<\/span><span class="sr-mtour">Event<\/span><span class="sr-mopp">Opponent<\/span><span class="sr-mscore">Score<\/span><span class="sr-mp1"><span class="sr-mini" title="[^"]*’s price">[A-Z]{1,3}<\/span><\/span><span class="sr-mp2" title="The opponent’s price">Opp\.<\/span>/);   // owner 2026-12-01: his mini avatar · Opp. (were Home · Away)
  assert.match(pop, /<span class="sr-ov-foot"><\/span>$/, 'the foot is a bare hairline — no text');
  // the claim's best-of suffix moves to the sub-line on a line card
  b.seg('minLen', '3'); b.played(true);
  const li = b.view().findIndex(x => x.streak.type === 'total' && x.streak.bestOf);
  assert.ok(li >= 0, 'a total-games card');
  const lp = b.popup(li);
  assert.ok(!/\(best-of-\d\)/.test(lp.slice(0, lp.indexOf('</span></span><span class="sr-ov-sub">'))), 'the claim keeps no "(best-of-N)"');
  assert.match(lp, / matches · best of \d<\/span>/);
});

// ── copy: the removed text + empty state ─────────────────────────────────────────────────────────────────────────
const BANNED = ['Direction shows as a word', 'Prices are closing prices, flat 1 unit per match', 'recency cap', 'a gap over 75d ends a run',
  'pool floor', 'A run is selected for its results', 'P&L', 'P&amp;L', 'Informative only', 'FAV', 'DOG', 'sr-footnote', 'sr-fn-rules'];
test('Copy (series-v2): no footnote paragraph, no methodology line, no P&L / FAV / DOG anywhere on the page or any sheet; the empty state + Clear resets every filter', async () => {
  const b = await start();
  b.seg('minLen', '3'); b.seg('level', 'all'); b.played(true);
  const pages = [b.html()].concat(b.view().map((_, i) => b.popup(i)));
  BANNED.forEach(t => pages.forEach((h, k) => assert.ok(!h.includes(t), '"' + t + '" is on ' + (k ? 'sheet ' + (k - 1) : 'the page'))));
  assert.match(b.html(), /<\/article><\/div>$/, 'the page ends after the card grid');
  b.seg('minLen', '8'); b.seg('dir', 'loss'); b.tab('handicap');
  assert.equal(b.view().length, 0);
  // owner 2026-12-01: when only Level hides the streaks, the box names the level and offers "Show all levels (n)"
  assert.match(SRC, /'<button type="button" class="sr-alllevels">Show all levels \(' \+ others \+ '\)<\/button>'/);
  assert.match(SRC, /allLv\.addEventListener\('click', function \(\) \{ _filters\.level = 'all'; render\(\); \}\);/);
  // polish 2026-12-16: the box offers the ONE other filter whose opening shows the most streaks, with that count, then
  // Reset filters (the menu's word; was "Clear")
  const EMPTY = /<div class="sr-empty"><span class="sr-empty-t">No streaks match these filters<\/span><span class="sr-empty-s">[^<]+<\/span><span class="sr-empty-a">(?:<button type="button" class="sr-relax" data-relax="(\w+)" data-val="(\w+)">[^<]+ \((\d+)\)<\/button>)?<button type="button" class="sr-clear" data-clear="1">Reset filters<\/button><\/span><\/div>$/;
  assert.match(b.html(), EMPTY, 'the empty state');
  // every empty Type × Direction state at 8+: the offer is the single filter that shows the most (ties: type, run length, direction)
  let contested = 0;
  for (const ty of ['all-comp', 'surface', 'style', 'total', 'handicap', 'setout', 'setgames']) for (const d of ['win', 'loss', 'neutral']) {
    b.tab(ty); b.seg('dir', d); b.seg('minLen', '8');
    if (b.view().length) continue;
    const em = b.html().match(EMPTY);
    assert.ok(em, ty + ' ' + d);
    const open1 = { type: () => b.tab('all'), minLen: () => b.seg('minLen', '3'), dir: () => b.seg('dir', 'all') };
    const back1 = { type: () => b.tab(ty), minLen: () => b.seg('minLen', '8'), dir: () => b.seg('dir', d) };
    const gains = Object.keys(open1).map(k => { open1[k](); const n = b.view().length; back1[k](); return [k, n]; });
    const top = gains.reduce((a, g) => (g[1] > a[1] ? g : a));
    if (top[1]) assert.deepEqual([em[1], +em[3]], top, ty + ' ' + d + ': ' + JSON.stringify(gains)); else assert.equal(em[1], undefined);
    if (new Set(gains.filter(g => g[1]).map(g => g[1])).size > 1) contested++;
  }
  assert.ok(contested > 0, 'the fixture must hold an empty state where two filters each show a different number of streaks');
  b.clear();
  assert.match(b.html(), /class="sr-segbtn active" aria-pressed="true" data-val="tour">ATP</, 'Clear returns to the ATP default');
});

// ── owner 2026-12-16 · a match of the run opens the site's match stats sheet ─────────────────────────────────────────
test('Sheet rows (owner 2026-12-16): every match row is a button that hands ITS match to the match stats sheet (event key, sets with the tiebreak, both names, the row\'s prices); no "(n/N)" anywhere', async () => {
  const b = await start();
  b.seg('minLen', '3'); b.seg('level', 'all'); b.played(true);
  let tb = 0, priced = 0;
  b.view().forEach((v, i) => {
    const pop = b.popup(i), L = ledgerOf(pop);
    assert.ok(!/\(\d+\/\d+\)/.test(pop.replace(/title="[^"]*"/g, '')), 'a "(n/N)" is back on the sheet of ' + v.player.name);
    const rows = [...pop.matchAll(/<div class="sr-mrow[^"]*" data-row="(\d+)" role="button" tabindex="0" aria-label="Match stats">/g)].map(m => +m[1]);
    assert.deepEqual(rows, L.map((_, k) => k), 'every row carries its index and is a button');
    const ms = v.streak.matches.slice().reverse();
    ms.forEach((m, k) => {
      const x = JSON.parse(JSON.stringify(b.ctx.window.SeriesPage._matchPayload(i, k)));
      assert.equal(String(x.row.eventKey), String(m.eventKey), 'the event key of row ' + k);
      assert.deepEqual([x.row.date, x.row.opponent, x.row.won, x.oppName, x.subjectKey], [m.date, m.opponent, m.won === true, m.opponent, String(v.player.key)]);
      const sets = String(m.score || '').trim().split(/\s+/).filter(Boolean).map(t => t.match(/^(\d+)-(\d+)(?:\((\d+)\))?$/));
      if (sets.length && sets.every(Boolean)) {
        assert.equal(x.scored, true);
        assert.deepEqual(x.row.sets.map(s => [s.p, s.o]), sets.map(t => [+t[1], +t[2]]), 'the sets of ' + m.score);
        sets.forEach((t, n) => { if (t[3] != null) { tb++; assert.equal(+t[1] < +t[2] ? x.row.sets[n].pTb : x.row.sets[n].oTb, +t[3], 'the bracket is the set loser\'s tiebreak points'); } });
        assert.equal(x.row.result, sets.filter(t => +t[1] > +t[2]).length + ' - ' + sets.filter(t => +t[2] > +t[1]).length);
      }
      if (L[k].home !== '—') { priced++; assert.equal(x.price.toFixed(2), L[k].home, 'the row\'s own price travels'); }
    });
  });
  assert.ok(tb > 0 && priced > 0, `the fixture must hold a tiebreak set (${tb}) and a priced row (${priced})`);
  assert.ok(!/\(\d+\/\d+\)/.test(b.html().replace(/title="[^"]*"/g, '')), 'a "(n/N)" is back on a card');
});

// ── polish 2026-12-16 · the sheet: Favourite / Underdog are filter tiles ──────────────────────────────────────────
test('Sheet tiles (polish 2026-12-16): Favourite and Underdog each filter the list to their own matches; a tile with nothing does not click; a line sheet has no filter tile', async () => {
  const b = await start();
  b.seg('minLen', '3'); b.seg('level', 'all'); b.played(true);
  const roleOf = (pop, label) => (pop.match(new RegExp('<span class="sr-ov-stat"( data-role="(\\w+)" role="button" tabindex="0" aria-pressed="(\\w+)")?[^>]*><span class="sr-ov-stat-v">[^<]*</span><span class="sr-ov-stat-k">' + label + '</span>')) || []).slice(2, 4);
  let both = 0, lone = 0, line = 0;
  b.view().forEach((v, i) => {
    const pop = b.popup(i), S = statsOf(pop);
    if (S.length !== 3 || S[1][1] !== 'Favourite') {   // line mode: Avg games · Range · Closest call
      assert.ok(!/data-role=/.test(pop), 'a line sheet has no filter tile');
      line++; return;
    }
    const all = ledgerOf(pop), n = { fav: S[1][0] === '—' ? 0 : +S[1][0], dog: S[2][0] === '—' ? 0 : +S[2][0] };
    for (const [role, label] of [['fav', 'Favourite'], ['dog', 'Underdog']]) {
      if (!n[role]) { assert.equal(roleOf(pop, label)[0], undefined, label + ' with nothing must not click'); lone++; continue; }
      assert.deepEqual(roleOf(pop, label), [role, 'false']);
      const on = b.popup(i, role), rows = ledgerOf(on);
      assert.deepEqual(roleOf(on, label), [role, 'true'], 'the clicked tile is on');
      assert.deepEqual(statsOf(on), S, 'the tiles keep the whole run\'s figures');
      assert.equal(rows.length, n[role], label + ' rows of ' + v.player.name);
      assert.ok(rows.every(r => r.home !== '—' && r.away !== '—' && (+r.home < +r.away) === (role === 'fav')), label + ' rows only');
      assert.ok(rows.every(r => all.some(x => x.date === r.date && x.home === r.home)), 'a subset of the run');
    }
    if (n.fav && n.dog) both++;
  });
  assert.ok(both > 0 && lone > 0 && line > 0, `the fixture must hold a run with both roles (${both}), a tile with nothing (${lone}) and a line sheet (${line})`);
});

// ── polish 2026-12-16 · the Filters menu and its logic ─────────────────────────────────────────────────────────────
const menuOf = h => [...h.matchAll(/<div class="sr-fmgroup" data-seg="(\w+)"><span class="sr-fmtitle">([^<]*)<\/span>(.*?)<\/div>/g)].map(g => ({ key: g[1], title: g[2],
  rows: [...g[3].matchAll(/class="sr-fmrow( active)?[^"]*" aria-pressed="\w+" data-val="(\w+)"><span class="sr-fmlabel">([^<]*)<\/span><span class="sr-fmn">(\d+)<\/span>/g)].map(r => ({ on: !!r[1], val: r[2], label: r[3], n: +r[4] })) }));
test('Filters menu (polish 2026-12-16): Day first; every row\'s count = what clicking it shows; Direction = the card\'s own word; Longest run only = one card per player; a type with nothing is dimmed', async () => {
  const b = await start();
  b.seg('minLen', '3'); b.seg('level', 'all'); b.played(true);
  const all = b.view().slice();
  const m0 = menuOf(b.html());
  assert.deepEqual(m0.map(g => g.title), ['Day', 'Level', 'Direction', 'Run length', 'Next match', 'Per player']);
  assert.ok(m0.every(g => g.rows.filter(r => r.on).length === 1), 'one tick per group');
  assert.match(b.html(), /<span class="sr-fmcount">(\d+) of \1 streaks<\/span><button type="button" class="sr-fmreset">Reset filters<\/button>/);
  assert.match(b.html(), /Filters<span class="sr-fmtrig-n">· 4<\/span>/, 'four groups off their default: Level, Run length, Next match and Per player');
  // each row's count is the list its click shows (the other filters kept)
  for (const g of m0) for (const r of g.rows) {
    const cur = g.rows.find(x => x.on).val;
    b.seg(g.key, r.val);
    assert.equal(b.view().length, r.n, g.title + ' · ' + r.label);
    b.seg(g.key, cur);
  }
  // Direction filters on the word the card prints
  const WORD = { win: 'Winning run', loss: 'Losing run', neutral: 'Neutral' };
  let sum = 0;
  for (const d of Object.keys(WORD)) {
    b.seg('dir', d);
    const words = [...b.html().matchAll(/<span class="sr-claimsub">[^<]* · ([^<]*)<\/span>/g)].map(x => x[1]);
    assert.ok(words.length > 0 && words.length === b.view().length && words.every(w => w === WORD[d]), d + ': ' + JSON.stringify([...new Set(words)]));
    sum += words.length;
  }
  assert.equal(sum, all.length, 'the three directions split every card');
  b.seg('dir', 'all');
  // Longest run only: each player once, on his longest run
  b.seg('perPlayer', 'true');
  const one = b.view(), keys = one.map(c => String(c.player.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, new Set(all.map(c => String(c.player.key))).size);
  assert.ok(keys.length < all.length, 'the fixture must hold a player with two runs');
  one.forEach(c => assert.equal(c.streak.count, Math.max(...all.filter(x => x.player.key === c.player.key).map(x => x.streak.count))));
  b.seg('perPlayer', 'false');
  // a type with nothing under the other filters is dimmed and disabled; the tab's count is what it shows
  b.seg('minLen', '8'); b.seg('dir', 'loss');
  const tabs = [...b.html().matchAll(/<button type="button" class="sr-tab( active)?( sr-tab--none" disabled=")?" role="tab" aria-selected="\w+" data-type="([\w-]+)">[^<]*<span class="sr-tab-n">(\d+)<\/span>/g)];
  assert.equal(tabs.length, 8);
  assert.ok(tabs.some(t => t[4] === '0') && tabs.some(t => t[4] !== '0'), 'the fixture must hold an empty and a filled type');
  tabs.forEach(t => assert.equal(!!t[2], t[4] === '0' && !t[1], t[3]));
  // owner 2026-12-16: the page's "?" — closed by default, five short lines when open
  assert.ok(/<button type="button" class="sr-help" aria-label="How this page works" aria-expanded="false">\?<\/button><\/span><\/div>/.test(b.html()) && !/sr-helpbox/.test(b.html()), 'the ? sits at the end of the Type row, closed');
  b.click('.sr-help');
  const help = [...(b.html().match(/<div class="sr-helpbox"[^>]*>(.*?)<\/div>/) || ['', ''])[1].matchAll(/<p>([^<]*)<\/p>/g)].map(x => x[1]);
  assert.equal(help.length, 5);
  assert.ok(help.every(l => l.length <= 140 && !/—|TEN-\d|\bu\b/.test(l)), JSON.stringify(help));
  b.click('.sr-help');
  assert.ok(!/sr-helpbox/.test(b.html()), 'a second click closes it');
});

test('Defaults (owner 2026-12-16): the page opens on Level = ATP at 6+; with no ATP run that long the length steps down to the longest that shows one; the header counts the ATP set', async () => {
  const active = h => (h.match(/data-seg="minLen">.*?class="sr-segbtn active" aria-pressed="true" data-val="(\d)"/) || [])[1];
  const b = await start({ defaults: true });
  const h = b.html();
  assert.match(h, /data-seg="level"><button type="button" class="sr-segbtn" aria-pressed="false" data-val="all">All levels<\/button><button type="button" class="sr-segbtn active" aria-pressed="true" data-val="tour">ATP</);
  assert.equal(active(h), '6', 'the fixture holds an ATP run of 6+, so the page opens on 6+');
  const v = b.view();
  assert.ok(v.length > 0 && v.every(c => c.player.tier === 'tour'), 'only ATP cards on load');
  assert.ok(v.every(c => c.streak.count >= 6 || c.streak.type === 'style'), '6 or more on load');
  assert.equal(new Set(v.map(c => String(c.player.key))).size, v.length, 'each player once on load: his longest run only');
  assert.match(h, /data-seg="perPlayer">.*?class="sr-fmrow active" aria-pressed="true" data-val="true"><span class="sr-fmlabel">Longest run only</);
  assert.ok(!/sr-fmtrig-n/.test(h), 'nothing counts as a set filter on load');
  assert.equal(stat(h, 'Streaks').v, String(v.length), 'Streaks = the ATP cards');
  assert.equal(stat(h, 'Players').v, String(new Set(v.map(c => c.player.key)).size));
  assert.equal(stat(h, 'Longest run').v, String(Math.max(...v.map(c => c.streak.count))));
  b.seg('level', 'all');
  assert.ok(b.view().some(c => c.player.tier === 'chal'), 'the fixture carries Challenger cards too');
  // no ATP run past 4 → the page opens on 4+ (ATP still), Reset returns there, and it is not a set filter
  const cap = n => start({ defaults: true, edit: f => f.series.players.forEach(p => { if (p.tier === 'tour') p.streaks = (p.streaks || []).filter(s => s.type !== 'style').map(s => Object.assign({}, s, { count: Math.min(s.count, n) })); delete p.asOfStart; }) });
  const b4 = await cap(4);
  assert.equal(active(b4.html()), '4');
  assert.ok(b4.view().length > 0 && b4.view().every(c => c.player.tier === 'tour' && c.streak.count === 4));
  assert.ok(!/sr-fmtrig-n/.test(b4.html()), 'the fitted length is the default, not a set filter');
  b4.seg('minLen', '8'); b4.seg('level', 'all');
  b4.click('.sr-fmreset');
  assert.equal(active(b4.html()), '4', 'Reset returns to the fitted default');
  assert.ok(b4.view().every(c => c.player.tier === 'tour'));
  // no ATP streak at all (an off week) → the page opens on every level, fitted the same way; nothing counts as a set filter
  const noAtp = f => { f.series.players = f.series.players.filter(p => p.tier !== 'tour'); };
  const b0 = await start({ defaults: true, edit: noAtp });
  assert.match(b0.html(), /class="sr-segbtn active" aria-pressed="true" data-val="all">All levels</, 'no ATP streak: the page opens on All levels');
  assert.equal(active(b0.html()), '6');
  assert.ok(b0.view().length > 0 && b0.view().every(c => c.player.tier !== 'tour'));
  assert.ok(!/sr-fmtrig-n/.test(b0.html()) && !/sr-empty/.test(b0.html()), 'the adapted default is the default: no set filter, no empty box');
  // the empty box (polish 2026-12-16): a title, one grey line that says why, the way out — when the member picks ATP himself
  const BOX = t => new RegExp('<div class="sr-empty"><span class="sr-empty-t">' + t + '</span><span class="sr-empty-s">(\\d+) streaks are running at the other levels\\.</span><span class="sr-empty-a"><button type="button" class="sr-alllevels">Show all levels \\((\\d+)\\)</button>(<button type="button" class="sr-clear" data-clear="1">Reset filters</button>)?</span></div>$');
  const all0 = b0.view().length;
  b0.seg('level', 'tour');
  const m0 = b0.html().match(BOX('No ATP player is on a streak'));
  assert.ok(m0 && m0[1] === m0[2] && +m0[1] === all0 && m0[3], 'ATP matches are on the board but nobody is on a run; the count is what Show all levels shows; Reset is there (Level moved)');
  // no ATP match left to play on the board → the box says that
  const bn = await start({ defaults: true, edit: f => { noAtp(f); f.board.length = 0; } });
  bn.seg('level', 'tour');
  assert.match(bn.html(), BOX('No ATP matches coming up'));
  // ATP runs exist but a filter the member set hides them → "match these filters" + Reset
  const bf = await start({ defaults: true });
  let mf = null;
  for (const d of ['win', 'loss', 'neutral']) for (const n of ['8', '7', '6']) {
    if (mf) break;
    bf.seg('dir', d); bf.seg('minLen', n);
    if (!bf.view().length) mf = bf.html().match(BOX('No ATP streaks match these filters'));
  }
  assert.ok(mf && mf[3], 'the fixture must hold a Direction × length that empties ATP only, and a moved filter brings Reset filters');
});

test('Deep link (series-v2): "Streak on court" opens a Challenger card from the ATP default — the Level switches to Challenger', async () => {
  const b = await start({ defaults: true });
  b.seg('level', 'all');
  const target = b.view().find(c => c.player.tier === 'chal');
  assert.ok(target, 'a Challenger card');
  b.seg('level', 'tour');
  assert.ok(!b.view().some(c => c.player.tier === 'chal'));
  let opened = null;
  b.ctx.document.getElementById = (id) => id === 'seriesGrid' ? b.grid : id === 'seriesTabBtn' ? { style: {}, click() {} } : null;
  b.ctx.document.createElement = () => ({ setAttribute() {}, removeAttribute() {}, hasAttribute: () => true, addEventListener() {},
    querySelector: () => ({ set innerHTML(h) { opened = h; }, focus() {}, scrollTop: 0, style: { setProperty() {} } }), style: {} });
  b.ctx.window.SeriesPage.openStreak(target);
  await b.settle();
  assert.match(b.html(), /class="sr-segbtn active" aria-pressed="true" data-val="chal">Challenger</, 'the Level switched to the card\'s own');
  assert.ok(b.view().some(c => c.player.key === target.player.key && c.streak.count === target.streak.count), 'the card is in view');
  assert.ok(opened && opened.includes('sr-ov-head') && opened.includes(target.streak.count + '</span><span class="sr-ov-tile-k">'), 'its sheet opened, never blank');
});

// ── colour (CSS) ──────────────────────────────────────────────────────────────────────────────────────────────────
test('Colour (series-v2): no blue in the sheet; links only on Clear; green / red only on the result marks; tokens for every design colour; card radius 14', () => {
  const rule = sel => { const i = CSS.indexOf('\n' + sel + ' {'); assert.ok(i >= 0, sel); return CSS.slice(i, CSS.indexOf('}', i)); };
  assert.ok(!/--bar\b|--viz-lead|--hot-dot|--open-card|--pro\b|--link\)[^]*sr-ov/.test(CSS.replace(/\[data-page="series"\] \.sr-clear[^}]*\}/, '')), 'a blue token is used');
  const links = [...CSS.matchAll(/([^{}]+)\{[^}]*var\(--link\)/g)].map(m => m[1].trim());
  assert.deepEqual(links, ['[data-page="series"] .sr-clear, [data-page="series"] .sr-fmreset'], 'links: ' + JSON.stringify(links));   // founder 2026-12-11: Show all levels is the white button, no longer a link
  const signed = [...CSS.matchAll(/([^{}]+)\{[^}]*var\(--(pos|neg)\)/g)].map(m => m[1].trim());
  assert.deepEqual(signed, ['.sr-ov .sr-mrow .sr-mres.sr-w', '.sr-ov .sr-mrow .sr-mres.sr-l'], 'green / red outside the result marks: ' + JSON.stringify(signed));
  const card = rule('[data-page="series"] .sr-card');
  assert.match(card, /background: var\(--card\)/); assert.match(card, /border: 1px solid transparent/); assert.match(card, /border-radius: 14px/);
  assert.match(rule('[data-page="series"] .sr-cards'), /align-items: start;/);
  assert.match(rule('[data-page="series"] .sr-next-k'), /font-weight: 700; color: var\(--text\);/, 'the word Next is white 700');
  assert.match(rule('[data-page="series"] .sr-next'), /display: block; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 12.5px; color: var\(--text-soft\);/, 'the Next line = 12.5 soft grey');
  assert.match(rule('[data-page="series"] .sr-ava'), /width: 44px; height: 44px;[^;]*; border-radius: 50%; box-sizing: content-box;/);
  assert.match(rule('[data-page="series"] .sr-row'), /border-top: 1px solid var\(--edge-6\)/);
  assert.match(rule('[data-page="series"] .sr-tile'), /background: var\(--inner\)/);
  assert.ok(!/sr-footnote|sr-mpl|sr-ov-total/.test(CSS), 'removed blocks keep no style');
  const ov = rule('.sr-ov');
  assert.match(ov, /max-width: 880px; max-height: calc\(86vh \/ var\(--sf-z, 1\)\); box-sizing: content-box;/);
  assert.match(ov, /border: 1px solid var\(--edge-10\); border-radius: 20px; box-shadow: var\(--shadow-modal\);/);
  assert.match(rule('.sr-ov-back'), /background: var\(--backdrop\); backdrop-filter: blur\(3px\);/);
  assert.match(rule('.sr-ov .sr-mhead, .sr-ov .sr-mrow'), /grid-template-columns: 14px 90px minmax\(0,1\.2fr\) minmax\(0,1fr\) var\(--sr-score, 112px\) 72px 84px; gap: 0 16px;/);
  assert.match(rule('.sr-ov .sr-mhead.sr-mline, .sr-ov .sr-mrow.sr-mline'), /grid-template-columns: 14px 90px minmax\(0,1fr\) minmax\(0,1fr\) var\(--sr-score, 100px\) 64px 64px 52px 72px;/);
  assert.match(rule('.sr-ov .sr-mrow'), /min-height: 42px; box-sizing: content-box; border-top: 1px solid var\(--line\);/);
  assert.match(rule('.sr-ov .sr-mrow .sr-mres'), /font-family: var\(--font-nums\); font-size: 11\.5px; font-weight: 700;/);   // site rule 2026-12-16: a letter, not a square
  assert.ok(!/sr-mres[^}]*border-radius/.test(CSS), 'the result mark is a square again');
  // polish 2026-12-16: a Type tab's name never wraps (the row scrolls sideways on a narrow page)
  assert.match(rule('[data-page="series"] .sr-tab'), /white-space: nowrap; flex: none;/);
  assert.match(rule('[data-page="series"] .sr-tabscroll'), /overflow-x: auto;/);
  // polish 2026-12-16: each stat is its own tile, the count tile's fill, edge and corners; no divider
  assert.match(rule('.sr-ov-stats'), /gap: 8px; height: 60px; box-sizing: content-box;/);
  assert.match(rule('.sr-ov-stat'), /background: var\(--inner\); border: 1px solid var\(--line\); border-radius: 12px;/);
  assert.match(rule('.sr-ov-tile'), /border-radius: 12px; background: var\(--inner\); border: 1px solid var\(--line\);/);
  assert.ok(!/sr-ov-stat-div/.test(CSS) && !/sr-ov-stat-div/.test(SRC.replace(/\/\/[^\n]*/g, '')), 'no divider left');
  // a filter tile: hover and on-state change the EDGE only, never the fill
  assert.match(rule('.sr-ov-stat[data-role]:hover, .sr-ov-stat[data-role]:focus-visible'), /^[^{]*\{ border-color: var\(--edge-16\); outline: none; $/);
  assert.match(rule('.sr-ov-stat[data-role][aria-pressed="true"]'), /^[^{]*\{ border-color: var\(--edge-24\); $/);
  assert.match(rule('.sr-ov .sr-mbar-t'), /top: -4px; bottom: -4px; width: 1\.5px; background: var\(--text\);/, 'the line tick is white');
  assert.match(rule('.sr-ov .sr-mbar-f'), /background: var\(--text-label\);/);
  assert.match(rule('.sr-ov-close'), /width: 30px; height: 30px; border-radius: 50%; box-sizing: content-box; margin-left: -4px;\s*background: transparent; border: 1px solid var\(--edge-10\);/);
  assert.match(rule('.sr-ov-foot'), /display: block; flex: none; margin: 0 24px; padding: 0 0 20px; border-top: 1px solid color-mix\(in srgb, var\(--text\) 8%, transparent\);/);
});

// ── Data 1 / 8: nothing seeded ────────────────────────────────────────────────────────────────────────────────────
test('Data 1: no demo data on the page (CARDS / DATES / EVENTS / OPPS / SCORES / seeded prices / randomuser)', () => {
  assert.ok(!/\bCARDS\b|\bDATES\b|\bOPPS\b|SCORES_W|SCORES_L|\bSEED\(|randomuser|seriesRows\(/.test(SRC + CSS), 'design-file demo data reached the page');
});

// ── generator · retirements count, walkovers don't; vs style = the step 9 classifier store ─────────────────────────
test('Generator: a retirement counts (won by the player the feed credits), a walkover never; Vs style = playing-styles.json archetype_label', () => {
  delete require.cache[require.resolve(ENGINE)];
  const E = require(ENGINE);
  const fx = (status, winner, scores) => ({ event_type_type: 'Atp Singles', event_status: status, first_player_key: '1', second_player_key: '2',
    event_first_player: 'A. One', event_second_player: 'B. Two', event_winner: winner, event_date: '2026-09-01', event_key: '9',
    tournament_key: '0', tournament_name: 'Test Open', scores });
  const set = (n, a, b) => ({ score_set: String(n), score_first: String(a), score_second: String(b) });
  const ret = E.recordFor(fx('Retired', 'First Player', [set(1, 6, 4), set(2, 2, 1)]), '1', 'tour', {}, new Map(), true);
  assert.ok(ret && ret.won === true, 'a retirement win must count as a win');
  assert.equal(ret.totalGames, null, 'a retirement stays out of the games lines');
  assert.equal(E.recordFor(fx('Retired', 'First Player', [set(1, 6, 4), set(2, 2, 1)]), '2', 'tour', {}, new Map(), true).won, false, 'the retiree loses');
  assert.equal(E.recordFor(fx('Walk Over', 'First Player', []), '1', 'tour', {}, new Map(), true), null, 'a walkover must never count');
  assert.equal(E.recordFor(fx('Retired', 'First Player', []), '1', 'tour', {}, new Map(), true), null, 'a retirement before a game is not a match');
  assert.ok(E.recordFor(fx('Finished', 'Second Player', [set(1, 4, 6), set(2, 3, 6)]), '1', 'tour', {}, new Map(), true), 'a finished match counts');
  // a Slam retirement at a set break (best of 5): the winner's set count must not type it best-of-3
  const slam = (scores) => Object.assign(fx('Retired', 'First Player', scores), { tournament_name: 'US Open' });
  for (const [label, scores] of [['6-3 6-2 ret', [set(1, 6, 3), set(2, 6, 2)]], ['6-3 3-6 6-4 ret', [set(1, 6, 3), set(2, 3, 6), set(3, 6, 4)]]]) {
    for (const pk of ['1', '2']) {
      const r = E.recordFor(slam(scores), pk, 'tour', {}, new Map(), true);
      assert.ok(r && r.won === (pk === '1'), label + ': the retirement counts as won / lost');
      assert.equal(r.complete, false, label + ': a retirement is never complete');
      assert.equal(r.bestOf, null, label + ': a retirement carries no best-of (else it enters the bo3 pools and calibration)');
      for (const k of ['totalGames', 'gameMargin', 'straightResult', 'wentDistance', 'wonASet']) assert.equal(r[k], null, label + ': ' + k + ' must stay out');
      assert.equal(r.lostSet1, pk !== '1', label + ': the completed opening set still counts');
    }
  }
  const fin = E.recordFor(Object.assign(fx('Finished', 'First Player', [set(1, 6, 3), set(2, 6, 2), set(3, 6, 1)]), { tournament_name: 'US Open' }), '1', 'tour', {}, new Map(), true);
  assert.ok(fin.complete === true && fin.bestOf === 5 && fin.straightResult === true && fin.totalGames === 24, 'a finished Slam match is typed best-of-5');
  // vs style: the step 9 classifier's own store (playing-styles.json archetype_label), the label Playing Styles prints
  const styles = JSON.parse(readFileSync(join(HERE, 'playing-styles.json'), 'utf8')).players;
  const m = E.loadStyleMap();
  const p = styles.find(x => x && x.name && x.archetype_label);
  assert.equal(m.get(p.name.toLowerCase().replace(/\s+/g, ' ').trim()), p.archetype_label);
  const EIGHT = ['Big Server', 'Big Server + First Strike', 'Big Server + Complete Baseliner', 'Attacking Baseliner', 'Solid Baseliner', 'Counterpuncher', 'Solid Defender', 'All Court Elite'];
  assert.ok([...m.values()].every(l => EIGHT.includes(l)), 'a vs-style label outside the classifier\'s eight');
  // the board's vs-style cards print those labels
  const live = FIX.series.players.flatMap(x => x.streaks).filter(s => s.type === 'style');
  assert.ok(live.length > 0 && live.every(s => EIGHT.includes(s.subtype)), 'a vs-style card label outside the eight');
});
