#!/usr/bin/env node
// Tournaments tab rebuild — Overview (tournaments-overview.js, window.TTOverview), founder 2026-11-15 "Design wins".
// Executes the SHIPPED module on a real-data fixture (tools/fixtures/tt-overview/: the deployed tournament-market.json,
// database-yield.json, event-hold.json, how-it-plays.json and a quotes subset, fetched 2026-11-15) beside the
// dashboard's own catalog, court-conditions sheet and quote rules (sliced from bsp-consult-dashboard.html), and checks:
//   1. the year window recomputes from database-yield.json rows through settlement.js — every all-years event equals
//      tournament-market.json (so the window is the builder's population, never an offset);
//   2. a window recomputes the event, the tour baseline and the rank over the SAME years;
//   3. TT_SPEED_SOURCE 'ta' (default, founder 2026-11-16) = Tennis Abstract, credited on hover; 'own' = every figure a dash;
//   4. Service hold = event-hold.json held / games; 1st serve = how-it-plays.json num / den; n in the hover title;
//   5. ROI yields green / red by their OWN sign (2026-11-20 handoff); reliability rank of N; dashes, never 0;
//   6. structure: rail groups, quotes card (traceable count / dash), overlays, page-scoped CSS;
//   7. 2026-11-20 handoff data: speed by year = court-speed-history.json ta (only years with a reading); CPI for Masters
//      1000 only, Canadian Open = Montreal + Toronto; 1st serve = event-hold.json fsWon / fsPlayed first; logo tile;
//      the backing box mounts the Database on the tiles' window.
// Every check is re-run against mutants of the module source; each mutant must turn a check red.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FX = path.join(ROOT, 'tools/fixtures/tt-overview');
const require = createRequire(import.meta.url);
const DASH_SRC = fs.readFileSync(path.join(ROOT, 'bsp-consult-dashboard.html'), 'utf8');
const MOD_SRC = fs.readFileSync(path.join(ROOT, 'tournaments-overview.js'), 'utf8');
const J = f => JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
const MKT = J('tournament-market.json'), HOLD = J('event-hold.json'), HIP = J('how-it-plays.json'), QUOTES = J('tournament-quotes.json').tournaments;
const DB = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(FX, 'database-yield.json.gz'))));
const Settlement = require(path.join(ROOT, 'settlement.js'));
// committed data files the module reads (not fixtures: court-speed-history.json is committed, built by its tool)
const CSH = JSON.parse(fs.readFileSync(path.join(ROOT, 'court-speed-history.json'), 'utf8'));
const LOGOS = { Wimbledon: 'wimbledon-540.webp', 'Monte-Carlo': 'monte-carlo-410.webp' };
// event-hold.json with the 1st-serve counts the builder now writes (fsWon / fsPlayed / fsMatches): Wimbledon's own figures
const HOLD_FS = JSON.parse(JSON.stringify(HOLD));
{ const w = Object.values(HOLD_FS.events).find(x => (x.names || [x.name]).includes('Wimbledon')); Object.assign(w, { fsWon: 41662, fsPlayed: 56357, fsMatches: 378 }); }

function fnSource(name){
  const i = DASH_SRC.indexOf('\nfunction ' + name + '(');
  if (i < 0) throw new Error('not in the dashboard: ' + name);
  const lineEnd = DASH_SRC.indexOf('\n', i + 1), line = DASH_SRC.slice(i + 1, lineEnd);
  if (/\}\s*(\/\/.*)?$/.test(line) && (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length) return line;
  const j = DASH_SRC.indexOf('\n}\n', i);
  return DASH_SRC.slice(i + 1, j + 2);
}
function constSource(name){
  const re = new RegExp('\\n(const|let) ' + name + '\\b');
  const m = re.exec(DASH_SRC); if (!m) throw new Error('not in the dashboard: ' + name);
  const i = m.index + 1, first = DASH_SRC.slice(i, DASH_SRC.indexOf('\n', i));
  if (/;\s*(\/\/.*)?$/.test(first)) return first;
  const ends = ['\n];', '\n};'].map(e => DASH_SRC.indexOf(e, i)).filter(x => x > 0);
  return DASH_SRC.slice(i, Math.min(...ends) + 3);
}
const SLICE = [constSource('TOURNAMENT_CATALOG'), constSource('COURT_CONDITIONS'), fnSource('courtSpeedCategory'),
  fnSource('tourxConditionRegistry'), fnSource('tourxOverviewEvents'), constSource('TOURX_QUOTE_RULE'), constSource('TOURX_QUOTE_EXCLUDE'),
  constSource('tourxQuoteEventNamesMemo'), fnSource('tourxQuoteEventNames'), fnSource('tourxQuoteOtherEvent'), fnSource('tourxQuoteTraceable'),
  fnSource('tourxQuotesFor'), fnSource('tourxQuoteSurname'), constSource('tourxQuoteCleanCache'), fnSource('tourxQuoteClean')].join('\n');

// One sandbox per run: the dashboard slice + the module (optionally mutated / with the 'ta' switch).
function boot(modSrc, opts = {}){
  const win = { Settlement, TT_SPEED_SOURCE: opts.speed, DatabaseTab: { mount: (h, o) => { win.__mounted = o; } } };
  const ctx = vm.createContext({ window: win, console, Map, Set, WeakMap, Math, JSON, Number, String, Object, Array, Date, RegExp, Intl });
  vm.runInContext(SLICE + `
    const tourxState = { section: 'overview', tsSel: 'Wimbledon', tsQ: '', speedPanel: false, quotesPanel: false, roiPanel: null };
    let tourxMarketData = null, tourxMarketFailed = false, _trHoldData = undefined;
    const tourxQuotes = ${JSON.stringify(QUOTES)};
    function tourxActiveWeekNames(){ return new Set(['Turin']); }
    this.__set = (k, v) => { if (k === 'mkt') tourxMarketData = v; if (k === 'hold') _trHoldData = v; };
    this.__ts = tourxState; this.__cc = COURT_CONDITIONS;
  `, ctx);
  vm.runInContext(modSrc, ctx);
  ctx.__set('mkt', MKT); ctx.__set('hold', opts.hold || HOLD);
  const T = win.TTOverview, I = T._internals;
  I.state.hip = HIP; I.state.db = DB; I.state.csh = opts.csh !== undefined ? opts.csh : CSH; I.state.logos = LOGOS;
  return { T, I, win, ts: ctx.__ts, cc: ctx.__cc };
}
const text = h => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const between = (h, cls) => { const i = h.indexOf(cls); return i < 0 ? '' : h.slice(i, h.indexOf('</span>', i)); };

// ---------------------------------------------------------------- the checks (each returns null or a failure message)
const CHECKS = {
  'window recompute = builder: every all-years event equals tournament-market.json'(B){
    const m = B.I.marketModel(DB, MKT, Settlement, null, null);
    const bad = [];
    for (const [k, t] of Object.entries(MKT.tournaments)) {
      const a = m.tours[k];
      if (!a || ['n', 'roiFav', 'roiDog', 'favRel', 'nRel'].some(f => a[f] !== t[f])) bad.push(k);
    }
    const b = m.baseline, B0 = MKT.baseline;
    if (['n', 'roiFav', 'roiDog', 'favRel', 'nRel'].some(f => b[f] !== B0[f])) bad.push('baseline');
    return bad.length ? 'differs from the builder: ' + bad.slice(0, 6).join(', ') + ` (${bad.length})` : null;
  },
  'a window recomputes event, tour baseline and rank over the same years'(B){
    const m = B.I.marketModel(DB, MKT, Settlement, 2023, 2025);
    const yrs = r => Math.floor(r[0] / 10000);
    const exp = DB.rows.filter(r => yrs(r) >= 2023 && yrs(r) <= 2025).length;
    const retStand = (DB.retRows || []).filter((r, i) => yrs(r) >= 2023 && yrs(r) <= 2025 && Settlement.betCounts({ comment: DB.retComment[i], fs: DB.retFs[i] })).length;
    if (m.baseline.n !== exp + retStand) return `baseline n ${m.baseline.n} != rows in 2023–2025 ${exp + retStand}`;
    const w = m.tours.Wimbledon;
    if (!w || w.n >= MKT.tournaments.Wimbledon.n || w.n < 20) return 'Wimbledon 2023–2025 is not its own population: ' + JSON.stringify(w);
    const r = B.I.relRank(m, 'Wimbledon');
    const exR = 1 + Object.values(m.tours).filter(a => a.n >= 20 && a.favRel > w.favRel).length;
    if (!r || r.rank !== exR || r.of !== Object.values(m.tours).filter(a => a.n >= 20).length) return 'rank not over the window: ' + JSON.stringify(r);
    // one season: some events fall under the 20-match minimum and leave the rank's field (else the floor is untested)
    const m1 = B.I.marketModel(DB, MKT, Settlement, 2024, 2024), all1 = Object.values(m1.tours).filter(a => a && a.favRel != null), in1 = all1.filter(a => a.n >= 20);
    const r1 = B.I.relRank(m1, 'Wimbledon');
    if (in1.length === all1.length) return 'no 2024 event under 20 matches: the floor check is vacuous';
    if (!r1 || r1.of !== in1.length) return 'one-season rank not over the 20+ events: ' + JSON.stringify(r1) + ' v ' + in1.length;
    return null;
  },
  'the rendered window tiles read the window model (never the all-years figure)'(B){
    B.T.setYear('from', 2024); B.T.setYear('to', 2024);
    const h = B.I.marketHtml(B.I.events().find(t => t.name === 'Wimbledon'));
    const m = B.I.marketModel(DB, MKT, Settlement, 2024, 2024), w = m.tours.Wimbledon;
    B.T.resetYears();
    if (!/2024 edition/.test(h)) return 'label is not "2024 edition"';
    if (!w || w.n < 20) return h.includes('—') ? null : 'a thin window must dash';
    const fav = (w.roiFav > 0 ? '+' : w.roiFav < 0 ? '−' : '') + Math.abs(w.roiFav).toFixed(1) + '%';
    return h.includes(fav) ? null : `fav yield ${fav} not printed for the 2024 window`;
  },
  'a window still loading prints blank tiles, never the no-data dash'(B){
    const keep = B.I.state.db; B.I.state.db = undefined; B.I.state.dbP = Promise.resolve();   // rows in flight
    B.T.setYear('from', 2023); B.T.setYear('to', 2025);
    const h = B.I.marketHtml(B.I.events().find(t => t.name === 'Wimbledon'));
    B.T.resetYears(); B.I.state.db = keep; B.I.state.dbP = null;
    const tiles = h.slice(h.indexOf('tt-ov-tiles'));
    if (!/data-tt-pending/.test(tiles)) return 'no pending marker on the loading tiles';
    return text(tiles).includes('—') ? 'a loading tile prints the em dash' : null;
  },
  "court speed 'own': every speed figure is a dash"(){
    const B = boot(MOD_SRC, { speed: 'own' });
    const c = B.I.events().find(t => t.name === 'Wimbledon');
    const card = B.I.speedCardHtml(c), rail = B.I.railHtml(), box = B.I.speedBoxHtml(), yr = B.I.speedYearsHtml(c);
    if (!between(card, 'tt-ov-fig48').endsWith('—')) return 'the 48px figure is not a dash';
    if (/\b[01]\.\d\d\b/.test(text(rail))) return 'a speed figure in the rail';
    if (/\b[01]\.\d\d\b/.test(text(box))) return 'a speed figure in the speed box';
    if (/\b[01]\.\d\d\b/.test(text(yr)) || /<polyline/.test(yr)) return 'a speed figure / line in the speed-by-year chart';
    if (/Tennis Abstract/.test(B.I.conditionsText(c))) return 'Conditions read cites Tennis Abstract under own';
    return null;
  },
  "court speed defaults to the Tennis Abstract figure, credited on hover"(B2){
    const c = B2.I.events().find(t => t.name === 'Wimbledon'), as = B2.cc.Wimbledon.abstractSpeed;
    const card = B2.I.speedCardHtml(c);
    if (!card.includes('>' + as.toFixed(2) + '<')) return 'figure is not COURT_CONDITIONS.abstractSpeed';
    if (!/title="Court-speed index/.test(card)) return 'no court-speed hover';
    if (/Tennis Abstract|tennisabstract|courtspeed/i.test(card)) return 'the speed source is named on the page (founder 2026-11-26: never)';
    if (!new RegExp('>' + B2.I.speedLabel(as) + '<').test(card)) return 'band word is not the 4-band label';
    return null;
  },
  // owner 2026-12-13: the box scores file Roland Garros under "French Open" and Turin under "Finals - Turin"
  'Roland Garros and Turin find their serve figures under the feed name'(B){
    for (const [page, feed] of [['Roland Garros', 'french open'], ['Turin', 'finals - turin']]) {
      const e = HOLD.events[HOLD.byName[feed]], c = B.I.events().find(t => t.name === page);
      if (!e || !c) return 'vacuous: ' + page;
      const h = B.I.holdOf(c), f = B.I.firstServeOf(c);
      if (!h || h.games !== e.games) return page + ': no service hold';
      if (e.fsPlayed > 0 && (!f || f.den !== e.fsPlayed)) return page + ': no 1st-serve figure';
    }
    return null;
  },
  'service hold = event-hold.json held / games, n on hover'(B){
    const c = B.I.events().find(t => t.name === 'Wimbledon');
    const h = B.I.holdOf(c), e = Object.values(HOLD.events).find(x => (x.names || [x.name]).includes('Wimbledon'));
    if (!h || !e || Math.round(h.pct) !== Math.round(100 * e.held / e.games)) return 'hold is not held / games';
    const card = B.I.speedCardHtml(c);
    if (!card.includes(`>${Math.round(100 * e.held / e.games)}<`)) return 'hold not printed';
    if (!card.includes(`n = ${e.games.toLocaleString('en-US')}`)) return 'hold n missing from the hover';
    return null;
  },
  '1st serve won = how-it-plays.json num / den when the hold file has no 1st-serve count; a dash on grass'(B){
    const hard = Object.values(HIP.events).find(e => e.past && e.past.metrics && e.past.metrics.firstServeWon && B.I.events().some(t => t.name === e.name));
    if (!hard) return 'no hard fixture event';
    const c = B.I.events().find(t => t.name === hard.name), f = B.I.firstServeOf(c), m = hard.past.metrics.firstServeWon;
    if (!f || Math.round(f.pct) !== Math.round(100 * m.num / m.den)) return '1st serve is not num / den for ' + hard.name;
    if (B.I.firstServeOf(B.I.events().find(t => t.name === 'Wimbledon'))) return 'grass Wimbledon has a 1st-serve figure';
    return null;
  },
  '1st serve won = event-hold.json fsWon / fsPlayed when it carries them (n points + matches on hover)'(_, src){
    const B = boot(src, { hold: HOLD_FS });
    const c = B.I.events().find(t => t.name === 'Wimbledon'), f = B.I.firstServeOf(c);
    if (!f || f.num !== 41662 || f.den !== 56357 || f.n !== 378) return 'not fsWon / fsPlayed: ' + JSON.stringify(f);
    const card = B.I.speedCardHtml(c);
    if (!card.includes('>74<')) return '73.9% not printed as 74';
    return /n = 56,357 points, 378 matches/.test(card) ? null : 'n missing from the 1st-serve hover';
  },
  'ROI yields green / red by their own sign; reliability rank of N'(B){
    const c = B.I.events().find(t => t.name === 'Wimbledon'), h = B.I.marketHtml(c);
    const w = MKT.tournaments.Wimbledon;
    const fav = h.slice(h.indexOf('data-tt-tile="fav"'), h.indexOf('data-tt-tile="dog"'));
    const r = Math.round(w.roiFav * 10) / 10, want = r > 0 ? 'var(--tt-green)' : r < 0 ? 'var(--tt-red)' : 'var(--tt-muted)';
    if (!fav.includes('style="color:' + want + ';"')) return 'fav yield colour is not its own sign (' + want + ')';
    if (!/vs tour average/.test(fav)) return 'gap line is not "… vs tour average"';
    const of = Object.values(MKT.tournaments).filter(a => a.n >= 20).length, rank = 1 + Object.values(MKT.tournaments).filter(a => a.n >= 20 && a.favRel > w.favRel).length;
    const ordn = n => n + (['th', 'st', 'nd', 'rd'][((n % 100) - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
    if (!text(h).includes(`${ordn(rank)} of ${of} tournaments`)) return `rank line is not "${ordn(rank)} of ${of} tournaments"`;
    if (!h.includes('n = ' + w.n.toLocaleString('en-US'))) return 'yield n missing from the hover';
    return null;
  },
  'no market = dashes, never 0'(B){
    B.T._internals.state.yF = 2020;
    const c = { name: 'Nowhere', category: 'ATP 250', surface: 'hard' };
    const h = B.I.marketHtml(c), t = text(h);
    if (/\b0\.0%|\b0%/.test(t)) return 'a 0 where there is no data';
    return (t.match(/—/g) || []).length >= 3 ? null : 'tiles do not dash';
  },
  'rail: This week / Season heads always; search filters both'(B){
    B.ts.tsQ = 'zzz'; const e = B.I.railHtml(); B.ts.tsQ = 'ma'; const f = B.I.railHtml(); B.ts.tsQ = '';
    const all = B.I.railHtml(), rows = (all.match(/class="tt-ov-row /g) || []).length;
    if (rows !== B.I.events().length) return `rail rows ${rows} != events ${B.I.events().length}`;
    if (!(/This week/.test(e) && /Season/.test(e)) || /tt-ov-row /.test(e)) return 'empty search must keep both heads and no rows';
    if (!(/Madrid/.test(f) && !/Wimbledon/.test(f))) return 'search does not filter';
    // owner 2026-11-30: the figures are labelled; the off-week line never shows under a search
    if (!/<span>Season<\/span><span>Court speed<\/span>/.test(all)) return 'the rail figures are not labelled Court speed';
    if (/No tournament this week/.test(e) || /No tournament this week/.test(f)) return 'a search prints the off-week line';
    if (/No tournament this week/.test(all) !== !/This week<\/div><div class="tt-ov-row /.test(all)) return 'the off-week line does not follow an empty week';
    const names = B.I.events().map(t => t.name), cat = vm.runInNewContext(constSource('TOURNAMENT_CATALOG') + ';TOURNAMENT_CATALOG').map(t => t.name);
    const ix = names.map(n => cat.indexOf(n)).filter(x => x >= 0);
    return ix.every((x, i) => i === 0 || x > ix[i - 1]) ? null : 'rail is not in catalog order';
  },
  'quotes: traceable count + lead; no quote = a dash card with no click'(B){
    const c = B.I.events().find(t => t.name === 'Wimbledon'), h = B.I.quotesCardHtml(c);
    const n = (QUOTES.Wimbledon || []).filter(q => q.player && q.year && q.playerMatch === 'entrant').length;
    const m = /Read all (\d+)/.exec(h);
    if (!m || +m[1] > n || +m[1] < 1) return 'Read all N is not the traceable count';
    const none = B.I.quotesCardHtml({ name: 'Basel' });
    if (/onclick/.test(none) || !none.includes('—')) return 'a quote-less event must show a dash card without a click';
    B.ts.quotesPanel = true; const box = B.I.quotesBoxHtml(); B.ts.quotesPanel = false;
    if (!/All years/.test(box) || !/· Speed (\d\.\d\d|—)/.test(box)) return 'quotes box: year pills must carry the speed reading or a dash';
    return null;
  },
  'CSS: every selector page-scoped, the export borders kept'(B){
    const css = B.I.CSS;
    const bad = css.split('\n').filter(l => !/^@media/.test(l)).filter(l => l.split('{')[0].split(',').some(s => !s.trim().startsWith('.tabpage[data-page="tournaments"]')));
    if (bad.length) return 'unscoped: ' + bad[0].slice(0, 90);
    if (/#[0-9a-f]{3,8}\b|rgba?\(/i.test(css)) return 'raw colour in the CSS';
    if (!/\.tt-ov-card\{[^}]*background:var\(--tt-inset\); border:1px solid [^;]*6%[^;]*; border-radius:16px/.test(css)) return 'big card is not --tt-inset + 1px 6% edge r16';
    if (/text-transform:uppercase/.test(css.split('\n').filter(l => !/tt-ov-gh|tourx-head/.test(l)).join('\n'))) return 'caps label outside the untouched rail';
    return null;
  },
  'speed by year = court-speed-history.json ta; only years with a reading are plotted'(B, src){
    const c = B.I.events().find(t => t.name === 'Wimbledon'), h = B.I.speedYearsHtml(c), ta = CSH.ta.Wimbledon;
    const ys = Object.keys(ta).map(Number).filter(y => y >= 2020 && y <= 2026).sort();
    if (!h.includes(`Court speed · ${ys[0]}–${ys[ys.length - 1]}`)) return 'title range is not the years with a reading';
    const pv = [...h.matchAll(/class="tt-ov-pv"[^>]*>([^<]+)</g)].map(m => m[1]);
    if (pv.join(',') !== ys.map(y => ta[y].toFixed(2)).join(',')) return 'plotted values ' + pv.join(',') + ' != ta ' + ys.map(y => ta[y]).join(',');
    if (/>2020</.test(h) && ta[2020] == null) return 'a year with no reading is drawn';
    const F = boot(src, { csh: null });
    const hf = F.I.speedYearsHtml(c);
    return /<polyline/.test(hf) || !/tt-ov-none tt-ov-dash/.test(hf) ? 'a failed history load must be a dash, never a line' : null;
  },
  'CPI: Masters 1000 only, Canadian Open = Montreal + Toronto by year, courtspeed.com credited'(B){
    const ev = n => B.I.events().find(t => t.name === n) || { name: n, category: 'ATP 1000' };
    if (!B.I.cpiOf(ev('Madrid'))) return 'Madrid has no CPI';
    if (B.I.cpiOf(ev('Wimbledon')) || B.I.cpiOf(ev('Turin')) || B.I.cpiOf({ name: 'Madrid', category: 'ATP 500' })) return 'CPI shown outside the Masters 1000';
    const mo = B.I.cpiOf(ev('Montreal')), to = B.I.cpiOf(ev('Toronto'));
    const want = Object.assign({}, CSH.cpi.Montreal, CSH.cpi.Toronto);
    if (JSON.stringify(mo) !== JSON.stringify(to) || Object.keys(want).some(y => mo[y] !== want[y])) return 'Canadian Open is not Montreal + Toronto merged';
    const card = B.I.speedCardHtml(ev('Madrid'));
    if (!/data-tt-cpi="1"/.test(card) || /courtspeed/i.test(card)) return 'no CPI row, or the CPI source named on the page';
    if (!/data-tt-cpi="1"[^>]*onclick="[^"]*openSpeeds\(\)/.test(card)) return 'the CPI row opens no box (founder 2026-11-26: it opens Compare all on CPI)';
    if (/data-tt-cpi/.test(B.I.speedCardHtml(ev('Wimbledon')))) return 'CPI row on a Slam';
    B.T.select('Madrid'); B.T.metric('cpi');
    const h = B.I.speedYearsHtml(ev('Madrid')); B.T.metric('speed');
    const ys = Object.keys(CSH.cpi.Madrid).map(Number).filter(y => y >= 2020 && y <= 2026).sort();
    return h.includes(`Court Pace Index · ${ys[0]}–${ys[ys.length - 1]}`) ? null : 'CPI trend is not the 2020–2026 years with a reading';
  },
  'Compare all CPI: nine Masters 1000, From / To over every year in the file, a missing reading is an empty cell'(B){
    B.T.select('Toronto'); B.T.spYear('from', 2012); B.T.spYear('to', 2026);
    const m = B.I.cpiModel();
    if (m.rows.length !== 9) return 'rows ' + m.rows.length + ' != 9';
    if (m.allY[0] > 2016) return 'From / To do not reach back to the file\'s first year';
    const on = m.rows.filter(r => r.on).map(r => r.name);
    if (on.join() !== 'Canadian Open') return 'Toronto does not light the Canadian Open row';
    if (m.rows.some((r, i) => i && r.last > m.rows[i - 1].last)) return 'not ranked by the latest reading';
    B.ts.speedPanel = true; B.T.spMetric('cpi'); const box = B.I.speedBoxHtml(); B.ts.speedPanel = false;
    return /Masters 1000 events/.test(box) && /tt-ov-cpr/.test(box) ? null : 'CPI view not drawn';
  },
  'head: logo tile = tournament-logos file, else the three-letter code'(B){
    const h = B.I.headHtml(B.I.events().find(t => t.name === 'Wimbledon'));
    if (!h.includes('./tournament-logos/wimbledon-540.webp')) return 'no logo image for Wimbledon';
    const mc = B.I.headHtml(B.I.events().find(t => t.name === 'Monte Carlo'));
    if (!mc.includes('monte-carlo-410.webp')) return 'Monte Carlo misses its Database-label logo';
    const no = B.I.headHtml({ name: 'Nowhere', category: 'ATP 250', surface: 'hard' });
    return /<img/.test(no) || !/>NOW</.test(no) ? 'no file must be the mono code, no image' : null;
  },
  'backing box: one box, title + close only, Database body on the tiles\' window'(B){
    B.T.setYear('from', 2023); B.T.setYear('to', 2025);
    const t = B.ts; t.roiPanel = 'dog';
    const h = B.I.roiBoxHtml(); B.T.resetYears(); t.roiPanel = null;
    if (!/Wimbledon · Backing underdogs/.test(h) || /data-dbview="tour"[^]*Favourites · Underdogs/.test(h)) return 'head is not "Name · Backing underdogs"';
    if (/[+−]\d+\.\d%/.test(text(h))) return 'a yield in the box head';
    const css = B.I.CSS;
    return /\[data-db-root="roi"\] \.db-ctltop\{ display:none; \}/.test(css) ? null : 'the View row is not hidden';
  },
};

// ---------------------------------------------------------------- mutants (each must turn at least one check red)
const MUTANTS = [
  ['settlement dropped (every retirement in the ROI)', s => s.replace("bet: Settle.betCounts({ comment: retC[i], fs: retF[i] }),", 'bet: true,')],
  ['window ignores the years', s => s.replace('return yF == null || (y >= yF && y <= yT);', 'return true;')],
  ['tour baseline kept at all years under a window', s => s.replace('return { baseline: aggRows(rows), tours };', 'return { baseline: mkt.baseline, tours };')],
  ['archiveFilter ignored (Montreal pools Toronto years)', s => s.replace("pool = pool.concat(f ? rs.filter(", 'pool = pool.concat(false ? rs.filter(')],
  ['speed switch defaults to dashes (own)', s => s.replace("(root && root.TT_SPEED_SOURCE) || 'ta'", "(root && root.TT_SPEED_SOURCE) || 'own'")],
  ['hold from the sheet (count-less)', s => s.replace('return { pct: 100 * e.held / e.games,', 'return { pct: 81,')],
  ['ROI coloured by its gap to the tour', s => s.replace("${ok ? ` style=\"color:${signCol(v)};\"` : ''}", "${ok ? ` style=\"color:${signCol(d)};\"` : ''}")],
  ['CPI on every tier', s => s.replace("const isM1000 = c => !!c && /^ATP (Masters )?1000$/.test(String(c.category || ''));", 'const isM1000 = c => !!c;')],
  ['Canadian Open = Montreal only', s => s.replace("[d.Montreal, d.Toronto]", "[d.Montreal]")],
  // (2026-11-20: COURT_CONDITIONS now carries every season too, so "read the table" is no longer a wrong answer; the old
  // fault was the 2023–2025 window, which is what this mutant brings back)
  ['trend back on the 2023–2025 window', s => s.replace("const v = (st.csh.ta[name] || {})[y];", "const v = y < 2023 || y > 2025 ? null : (st.csh.ta[name] || {})[y];")],
  ['1st serve ignores the hold file', s => s.replace('if (h && h.fsPlayed > 0)', 'if (false)')],
  ['CPI table From / To clipped to 2020', s => s.replace('const ys = allY.filter(y => y >= f && y <= t);', 'const ys = allY.filter(y => y >= Math.max(f, 2020) && y <= t);').replace("const allY = [...new Set(", "const allY0 = [...new Set(").replace(".sort((a, b) => a - b);\n  let f = st.spF", ".sort((a, b) => a - b), allY = allY0.filter(y => y >= 2020);\n  let f = st.spF")],
  ['logo by catalog name only', s => s.replace('return L[name] || L[LOGO_ALIAS[name]] ||', 'return L[name] ||')],
  ['View row shown in the backing box', s => s.replace("`${P}[data-db-root=\"roi\"] .db-ctltop{ display:none; }`,", '')],
  ['rank over all events (no 30-match floor)', s => s.replace('const ok = Object.values(mk.tours).filter(a => a && a.n >= MIN_MATCHES && a.favRel != null);', 'const ok = Object.values(mk.tours).filter(a => a);')],
  ['tiles show 0 when there is no data', s => s.replace("const fig = ok ? signed(v, 1) + '%' : pend ? '&nbsp;' : DASH;", "const fig = ok ? signed(v, 1) + '%' : '0.0%';")],
  ['loading tiles print the no-data dash', s => s.replace("const fig = ok ? signed(v, 1) + '%' : pend ? '&nbsp;' : DASH;", "const fig = ok ? signed(v, 1) + '%' : DASH;")],
  ['rail sorted by speed', s => s.replace('return list.slice().sort((a, b) => (ix.has(a.name)', 'return list.slice().sort((a, b) => 0 || (ix.has(a.name)').replace('function events(){', 'function events(){ return (typeof tourxOverviewEvents === "function" ? tourxOverviewEvents() : catalog()).slice().sort((a, b) => (b.abstractSpeed || 0) - (a.abstractSpeed || 0));')],
  ['empty search hides the heads', s => s.replace('<div class="tt-ov-list"><div class="tt-ov-gh">This week</div>${wk.map(row).join(\'\')}', '<div class="tt-ov-list">${wk.length ? \'<div class="tt-ov-gh">This week</div>\' : \'\'}${wk.map(row).join(\'\')}')],
  ['quote-less card clickable', s => s.replace('<div class="tt-ov-card tt-ov-qcard" data-tt-quotes="0">', '<div class="tt-ov-card tt-ov-qcard" data-tt-quotes="0" onclick="TTOverview.openQuotes()">')],
  ['unscoped CSS rule', s => s.replace("`${P}.tt-ov-lab{", "`.tt-ov-lab{")],
];

function runAll(src, label){
  const fails = [];
  for (const [name, fn] of Object.entries(CHECKS)) {
    let r; try { r = fn(boot(src), src); } catch (e) { r = 'threw: ' + e.message; }
    if (r) fails.push(name + ' — ' + r);
  }
  return fails;
}
let failed = 0;
const base = runAll(MOD_SRC);
for (const name of Object.keys(CHECKS)) {
  const f = base.find(x => x.startsWith(name + ' — '));
  console.log((f ? 'FAIL ' : 'ok   ') + (f || name));
  if (f) failed++;
}
for (const [label, mut] of MUTANTS) {
  const src = mut(MOD_SRC);
  if (src === MOD_SRC) { console.log('FAIL mutant did not apply: ' + label); failed++; continue; }
  const f = runAll(src);
  console.log((f.length ? 'ok   mutant caught: ' : 'FAIL mutant survived: ') + label);
  if (!f.length) failed++;
}
// owner 2026-12-13: no Withdrawals card on the Overview (the feed and its builders stay); header figures centred
for (const [label, bad] of [
  ['the Overview draws no Withdrawals card', /\$\{wdCardHtml\(c\)\}/.test(MOD_SRC) || /loadCsh\(\); loadLogos\(\); loadWd\(\);/.test(MOD_SRC)],
  ['a missing figure is one dash: no unit beside it', !MOD_SRC.includes('<span class="u">${v == null ? \'\' : unit}</span>')],
  ['one speed reading: a short note, never a trend or a dash', !MOD_SRC.includes("pts.length === 1 ? `<span class=\"tt-ov-trend\"><span class=\"w tt-ov-dash\">Only one edition measured</span></span>` : ''")],
  ['a market tile with no figure is one dash, not two', /pend \? '&nbsp;' : DASH;\n    const tip/.test(MOD_SRC) || /' tournaments' : pend \? '&nbsp;' : DASH\}/.test(MOD_SRC)],
  // owner 2026-12-13: a first edition shows its market figures (27 matches in a 28-player draw): the minimum is 20, and under 30 the head says so
  ['the market minimum is 20 matches on the page and in the builder', !/const MIN_MATCHES = 20;/.test(MOD_SRC) || !/const MIN_MATCHES = 20;/.test(fs.readFileSync(path.join(ROOT, 'build-tournament-market.js'), 'utf8'))],
  ['under 30 matches the Betting market head says small sample', !MOD_SRC.includes("${ok && a.n < SMALL_SAMPLE ? ' · small sample' : ''}") || !/const SMALL_SAMPLE = 30;/.test(MOD_SRC)],
  // owner 2026-12-13: Lyon (France) is played at the LDLC Arena, Décines-Charpieu: 191 m (EU-DEM ground height at the arena)
  ['Lyon (France) carries its venue altitude', !/name: 'Lyon \(France\)'[^}]*altitude: 191[,} ]/.test(DASH_SRC)],
  // owner 2026-12-13: Brussels is played at Brussels Expo (Palais 12 / Palais 5), Heysel: about 75 m (EU-DEM; the site slopes, 72 to 83 m)
  ['Brussels carries its venue altitude', !/name: 'Brussels'[^}]*altitude: 75[,} ]/.test(DASH_SRC)],
  // owner 2026-12-13: the lead quote on the card carries the player's photo; a name in the box opens his profile
  ['the quote card shows the lead player photo', !MOD_SRC.includes('<div class="tt-ov-qfoot">${qAv(lead)}<span class="tt-ov-qby">')],
  ['a name in the quotes box opens the player profile', !MOD_SRC.includes('onclick="TTOverview.openPlayer(\'${esc(String(q.playerKey))}\')"') || !/openPlayer\(key\)\{[^}]*psOpenProfile\(String\(key\)\)/.test(MOD_SRC) || !MOD_SRC.includes('const qProf = q => q.playerKey != null && (typeof newsHasProfile !== \'function\' || newsHasProfile(String(q.playerKey)));')],
  ['the header figures are centred under their labels', !/<div class="sfh__stats sfh__stats--c" id="tourxHeadStats"/.test(DASH_SRC)],
  // owner 2026-12-13: the page's own rule pushed the figures right although the shared header centres them
  ['the Tournaments header rule centres its figures', !MOD_SRC.includes('.tourx-head .sfh__stat{ display:block; text-align:center; }')],
]) { console.log((bad ? 'FAIL ' : 'ok   ') + label); if (bad) failed++; }
console.log(`\ntest-tt-overview: ${Object.keys(CHECKS).length} checks, ${MUTANTS.length} mutants, ${failed} failed`);
process.exit(failed ? 1 : 0);
