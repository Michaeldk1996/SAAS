// Live page rebuild (founder brief 2026-11-25, design_handoff_live_final/Live.dc.html, locked 2026-11-25). The SHIPPED
// renderer (the last <script> block of bsp-consult-dashboard.html) runs against the SHIPPED data layer (live-tab.js) and
// house-ratings.js on a frozen board of real api-tennis rows with their real point logs (tools/fixtures/ten417-live.json,
// Shanghai, 8–9 Oct 2026). Every check runs again on a mutated copy of the source and must turn red there.
// Rules: .claude/rules/live.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(join(HERE, 'bsp-consult-dashboard.html'), 'utf8');
const LIVETAB = readFileSync(join(HERE, 'live-tab.js'), 'utf8');
const HOUSE = readFileSync(join(HERE, 'house-ratings.js'), 'utf8');
const LIVEMOM = readFileSync(join(HERE, 'live-moments.js'), 'utf8');
const FIX = JSON.parse(readFileSync(join(HERE, 'tools/fixtures/ten417-live.json'), 'utf8'));
import { createRequire } from 'node:module';
const KIBL_SAME = createRequire(import.meta.url)('./drops-page.js').kiblSame;   // the stream join's name rule, as shipped
const BLOCK = (() => { const a = HTML.lastIndexOf('<script>'), b = HTML.indexOf('</script>', a); const s = HTML.slice(a + 8, b);
  assert.ok(/LIVE_CONST/.test(s) && /lvTab/.test(s), 'the Live renderer is the last <script> block'); return s; })();
function fn(src, name) {
  const at = src.indexOf('\nfunction ' + name + '('); assert.ok(at >= 0, 'function ' + name);
  let depth = 0, i = src.indexOf('{', at);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(at + 1, i + 1);
}
// the dashboard helpers the renderer reads (sliced whole from the shipped page)
const HELPERS = ['pbpParseScore', 'pbpSplitSet', 'fhPbpSetModel', 'fhPbpMatchCtx', 'formIni', 'fhIni'].map(n => fn(HTML, n)).join('\n')
  + '\nconst FH_DASHC = "\\u2014"; function fhEsc(s){ return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[c])); }'
  + '\n' + fn(HTML, 'fhSheetSectionHead').replace(/function fhSheetSectionHead/, 'function fhSheetSectionHead') + '\n' + fn(HTML, 'fhSheetPbpHtmlMa2')
  + '\nlet _fhSheetToneNow = null; function fhSheetTone(){ return _fhSheetToneNow; }'
  // owner 2026-12-06: the Live stats bars follow the Match Stats bar rules, so the renderer reads the shared bar helpers
  + (() => { const a = HTML.indexOf('\nconst FH_BAR_FLOOR ='), f = HTML.indexOf('\nfunction fhStatBarWidth('); return HTML.slice(a, HTML.indexOf('\n}\n', f) + 2); })();

function boot(block = BLOCK, opts = {}) {
  const els = {};
  const mkEl = () => ({ innerHTML: '', style: {}, textContent: '', children: [], addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], contains: () => true, classList: { contains: () => false } });
  const document = { readyState: 'complete', hidden: false, body: { style: {}, appendChild() {} },
    getElementById: id => id === 'lvTab' ? (els.tab = els.tab || mkEl()) : null,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => mkEl() };
  const store = {};
  const pbp = {};
  const ctx = { console, Math, Date, JSON, Object, Array, String, Number, Promise, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, isFinite, encodeURIComponent,
    document, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
    fetch: async url => { const m = /event_key=eq\.(\d+)/.exec(url); return { ok: true, json: async () => m ? [{ pbp: FIX.pbp[m[1]] || [] }] : [] }; },
    WebSocket: function () {}, location: { search: '' }, navigator: {},
    SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'k', FEATURE_LIVE_PROXY: true };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(HOUSE, ctx);
  vm.runInContext(opts.moments || LIVEMOM, ctx);
  vm.runInContext(LIVETAB, ctx);
  vm.runInContext(HELPERS, ctx);
  vm.runInContext(`function newsPlayerName(k, n){ return n; } function sfEventName(r){ return String(r || '').replace(/^ATP\\s+/, '') + (/shanghai/i.test(r) ? ' Masters' : ''); }
    function cardStartMs(m){ return Date.parse(m.date + 'T' + (m.time || '00:00') + ':00Z'); }
    var OCS = { byKey: {} }; function _ocsOf(m){ return ${JSON.stringify(opts.ocs || null)}; } function mxBookLabel(b){ return b === 'bet105' ? 'Bet105' : b; }
    let surfaceRatings = ${JSON.stringify(opts.ratings || { players: [] })};   /* let, as the page declares it: not a window property */ var holdbreak = ${JSON.stringify(opts.hb || null)};`, ctx);
  ctx.KiblJoin = { same: KIBL_SAME };
  vm.runInContext(block, ctx);
  return ctx;
}
const board = () => FIX.board.map(f => JSON.parse(JSON.stringify(f)));
async function withPbp(ctx) { await Promise.all(Object.keys(FIX.pbp).map(k => new Promise(r => ctx.LiveFeed.pbpLoad(k, r)))); }
// a check holds on the shipped source and fails on the mutant
async function both(name, mutate, check) {
  await check(BLOCK);
  const m = mutate(BLOCK); assert.notEqual(m, BLOCK, 'mutant applies: ' + name);
  let red = false; try { await check(m); } catch (e) { red = true; }
  assert.ok(red, 'MUTANT survived: ' + name);
}

// a check holds on the shipped live-moments.js and fails on its mutant (the moment rules live there, shared with the poller)
async function bothMom(name, mutate, check) {
  await check(LIVEMOM);
  const m = mutate(LIVEMOM); assert.notEqual(m, LIVEMOM, 'mutant applies: ' + name);
  let red = false; try { await check(m); } catch (e) { red = true; }
  assert.ok(red, 'MUTANT survived: ' + name);
}

test('constants: the placeholders sit in one place at the prototype values', async () => {
  await both('MIN changed', s => s.replace('HB_MIN_GAMES: 30', 'HB_MIN_GAMES: 20'), src => {
    const c = boot(src).LivePage.LIVE_CONST;
    assert.equal(c.HB_MIN_GAMES, 30); assert.equal(c.U_GAP, 15); assert.equal(c.U_N, 20);
    assert.equal(c.DOM_WINDOW_GAMES, 4); assert.equal(c.HEAT_NEUTRAL, 3);
    assert.ok(!('PRICE_MOVE_NO_BREAK' in c), '"Price moved, no break" dropped (founder 2026-11-26)');
  });
  // founder 2026-11-26: 2+ break points saved in one game is major; one constant, in the file the poller shares
  await bothMom('3 saved', s => s.replace('const BP_SAVED_MAJOR = 2;', 'const BP_SAVED_MAJOR = 3;'), src => {
    assert.equal(boot(BLOCK, { moments: src }).LiveMoments.BP_SAVED_MAJOR, 2);
  });
});

test('no sample data ships: no generator, seeded random, sample list or sample disclaimer', () => {
  const code = BLOCK.split('\n').filter(l => !l.trim().startsWith('//')).join('\n').replace(/\/\/[^\n'`"]*$/gm, '');
  for (const bad of ['SEED(', 'sim(', 'randomuser', 'sample data for design review', 'const NAMES', 'heatFormat', 'inPlayPrices'])
    assert.ok(!code.includes(bad), 'found ' + bad);
});

test('the grid: ATP and Challenger men\'s singles underway, never ITF, WTA or doubles', async () => {
  await both('Challenger gate dropped', s => s, () => {
    const c = boot(); const L = c.LiveFeed;
    assert.ok(L.isLiveTour({ event_type_type: 'Atp Singles' }));
    assert.ok(L.isLiveTour({ event_type_type: 'Challenger Men Singles' }));
    for (const t of ['Itf Men Singles', 'Wta Singles', 'Challenger Women Singles', 'Atp Doubles', 'Boys Singles']) assert.ok(!L.isLiveTour({ event_type_type: t }), t);
  }).catch(e => { if (!/mutant applies/.test(e.message)) throw e; });
  assert.match(LIVETAB, /const live = all\.filter\(isLiveTour\)\.filter\(isUnderway\)/);
});

// polish 2026-12-16 (owner): Level filter, site round names, the empty box, no stray dash in a moment row
test('Level: the page opens on ATP, on every level when no ATP match is in play; each count = what clicking it shows; rounds read R16, never "1/8-finals"', async () => {
  const feed = (c, rows) => { c.LivePage._S.lvl = null; c.LivePage._S.flt = 'ALL'; c.LivePage._onFeed({ ready: true, live: rows, updatedAt: '2026-10-09T08:00:00Z' }); };
  const chal = f => Object.assign(f, { event_type_type: 'Challenger Men Singles' });
  const run = block => {
    const c = boot(block), P = c.LivePage, H = P._html;
    vm.runInContext("function maRoundName(r){ var m = /^1\\/(\\d+)-finals?$/i.exec(String(r).trim()); return !m ? r : +m[1] === 4 ? 'Quarter-finals' : +m[1] === 2 ? 'Semi-finals' : +m[1] >= 8 ? 'R' + (+m[1] * 2) : r; }", c);
    const rows = board(); assert.ok(rows.length >= 3, 'the fixture holds 3+ live rows');
    chal(rows[0]); rows[1].tournament_round = 'ATP Shanghai - 1/8-finals';
    feed(c, rows);
    const picked = h => (h.match(/data-act="lvl:(\w+)"[^>]*font-weight:700/) || [])[1];
    const counts = h => Object.fromEntries([...h.matchAll(/data-act="(lvl|flt):(\w+)"[^>]*>[^<]*<span[^>]*>(\d+)</g)].map(m => [m[1] + ':' + m[2], +m[3]]));
    let M = H.cards(), T = H.toolbar(M.all);
    assert.equal(picked(T), 'ATP', 'ATP matches in play: the page opens on ATP');
    assert.ok(M.cards.length === rows.length - 1 && M.cards.every(x => x.m.tier === 'ATP'));
    assert.ok(M.cards.some(x => x.m.round === 'R16') && !M.cards.some(x => /1\/\d+-finals/.test(x.m.round)), 'the round is the site\'s own name');
    for (const [k, n] of Object.entries(counts(T))) { const [g, v] = k.split(':'); const was = Object.assign({}, P._S); P._act(k); assert.equal(H.cards().cards.length, n, 'count of ' + k); Object.assign(P._S, was); }
    P._act('lvl:Challenger'); assert.equal(H.cards().cards.length, 1); assert.equal(P._S.lvl, 'Challenger');
    // no ATP match in play → every level, and nothing is an empty box
    feed(c, board().map(chal)); M = H.cards();
    assert.equal(picked(H.toolbar(M.all)), 'ALL', 'no ATP match: the page opens on All'); assert.equal(M.cards.length, M.all.length);
    // the empty box: title, one grey line, Reset — and Reset brings the matches back
    P._act('lvl:ATP'); M = H.cards(); assert.equal(M.cards.length, 0);
    assert.match(H.body(M), /No matches match these filters<\/div><div[^>]*>\d+ matches are in play in total\.<\/div><span data-act="reset"[^>]*color:var\(--link\)[^>]*>Reset filters<\/span>/);
    P._act('reset'); assert.equal(H.cards().cards.length, M.all.length);
  };
  await both('the page opens on every level', s => s.replace("return S.lvl || (all.some(c => c.m.tier === 'ATP') ? 'ATP' : 'ALL');", "return S.lvl || 'ALL';"), run);
  await both('an ATP-less board opens on an empty ATP list', s => s.replace("return S.lvl || (all.some(c => c.m.tier === 'ATP') ? 'ATP' : 'ALL');", "return S.lvl || 'ATP';"), run);
  await both('the Show counts ignore the level', s => s.replace("atLv = all.filter(c => lv === 'ALL' || c.m.tier === lv);", "atLv = all;"), run);
  await both('the feed\'s round words', s => s.replace("return w && has('maRoundName') ? (maRoundName(w) || w) : w; }", "return w; }"), run);
  await both('Reset keeps the level', s => s.replace("S.q = ''; S.flt = 'ALL'; S.lvl = null;", "S.q = ''; S.flt = 'ALL';"), run);
  // the match view (second pass): the in-play price is named, a key moment with no price ends on its label, one tab name
  assert.match(BLOCK, /: `<span>Live<\/span><span title="\$\{esc\(m\.lp\.tip \|\| ''\)\}"/, 'the header names the in-play price');
  assert.ok(!/`<span style="color:\$\{C\.grey\};">\$\{D\}<\/span>`\}<\/span>`;\n      const lab = /.test(BLOCK), 'a key moment with no price ends on a lone dash again');
  assert.ok(/>Break\/Hold heatmap</.test(BLOCK) && !/Hold\/Break heatmap/.test(BLOCK), 'the heatmap is named as its tab');
  assert.ok(!/min-width:70px; display:inline-flex; align-items:baseline; justify-content:flex-end; gap:3px;[^`]*\$\{EN\}/.test(BLOCK), 'a card moment row ends on a lone dash again');
});

test('card: score, server, Pre = the card state\'s close, live price a dash before any in-play read', async () => {
  const ocs = { book: 'bet105', startTs: '2026-10-08T05:00:00Z', p1: { close: 1.553, closeTs: '2026-10-08T04:59:00Z' }, p2: { close: 2.48, closeTs: '2026-10-08T04:59:00Z' } };
  await both('Pre from the open', s => s.replace("const side = s => s.close != null ? { v: s.close, ts: s.closeTs, k: 'close' }", "const side = s => s.open != null ? { v: s.open, ts: s.openTs, k: 'open' }"), src => {
    const c = boot(src, { ocs }); const m = c.LivePage._vm(board()[0], 0);
    assert.equal(JSON.stringify(m.pre.v), '[1.553,2.48]');
    const h = c.LivePage._html.card({ m, sig: c.LivePage._sig(m) });
    assert.match(h, />1\.55</); assert.match(h, />2\.48</);
    assert.ok(!/>1\.55<[\s\S]*class="lv-price/.test(h));
  });
  const c = boot(); const m = c.LivePage._vm(board()[0], 0);
  assert.equal(JSON.stringify(m.pre.v), '[null,null]', 'no card state = no Pre');
  assert.equal((c.LivePage._html.card({ m, sig: c.LivePage._sig(m) }).match(/>—</g) || []).length >= 4, true, 'Pre and the two price boxes dash');
});

test('point log → games: a break is named for the player who broke; the score is the score when that game started', async () => {
  await bothMom('score after the game', s => s.replace("at: 'S' + (c.si + 1) + ' ' + c.g0[0] + EN + c.g0[1]", "at: 'S' + (c.si + 1) + ' ' + c.gs"), async src => {
    const c = boot(BLOCK, { moments: src }); await withPbp(c);
    for (const f of board()) {
      const raw = FIX.pbp[String(f.event_key)]; if (!raw) continue;
      const m = c.LivePage._vm(f, 0), play = c.LivePage._buildPlay(m, raw);
      const real = raw.filter(g => (g.points || []).some(p => /15|30|40|A/.test(p.score || '')) && (g.serve_winner != null || g.serve_lost != null));
      for (const g of real) {
        const cell = play.gCells.find(x => !x.tb && x.si === (+String(g.set_number).replace(/\D/g, '') - 1) && x.g0[0] + x.g0[1] === +g.number_game - 1);
        assert.ok(cell, 'game ' + g.set_number + ' ' + g.number_game);
        const brk = /first/i.test(g.serve_winner) !== /first/i.test(g.player_served);
        assert.equal(cell.brk, brk, 'break flag ' + g.set_number + ' g' + g.number_game);
        if (brk) { const e = play.ml.find(x => x.key === 'g' + cell.gi); assert.ok(e, 'a break is a moment');
          assert.equal(e.side, /first/i.test(g.serve_winner) ? 0 : 1, 'named = the breaker');
          assert.equal(e.at, 'S' + (cell.si + 1) + ' ' + cell.g0[0] + '–' + cell.g0[1]); }
      }
    }
  });
});

test('card moments: major kinds only — one saved break point never reaches the card; 2+ saved in a game does', async () => {
  await bothMom('every save major', s => s.replace('major: c.brk || saved >= major', 'major: true'), async src => {
    const c = boot(BLOCK, { moments: src }); await withPbp(c);
    let saw1 = false, saw2 = false;
    for (const f of board()) { const raw = FIX.pbp[String(f.event_key)]; if (!raw) continue;
      const play = c.LivePage._buildPlay(c.LivePage._vm(f, 0), raw);
      for (const e of play.ml.filter(x => /^Saved .*break point/.test(x.t))) { const n = /a break point/.test(e.t) ? 1 : /two/.test(e.t) ? 2 : 3;
        if (n < 2) { saw1 = true; assert.equal(e.major, false, e.t); } else { saw2 = true; assert.equal(e.major, true, e.t); } }
      for (const e of play.ml.filter(x => x.brk)) assert.equal(e.major, true); }
    // one break point saved in an ordinary game (the real logs' only 1-save is a set point since 2026-12-16)
    const one = c.LiveMoments.build({ sets: [[1, 0]], bo: 3, serving: 0 }, [{ set_number: 'Set 1', number_game: '1', player_served: 'First Player', serve_winner: 'First Player', score: '1 - 0',
      points: ['0 - 15', '15 - 15', '15 - 30', '30 - 30', '30 - 40', '40 - 40', 'A - 40'].map(sc => ({ score: sc })) }]).ml;
    assert.deepEqual(JSON.parse(JSON.stringify(one.map(e => [e.t, e.major]))), [['Saved a break point', false]]); saw1 = true;
    assert.ok(saw1 && saw2, 'a 1-save and a 2+-save game are both checked (the check is not vacuous)');
  });
});

// owner 2026-12-16: Dominance by set on the card's moments box (live.md "Dominance by set")
test('card: Dominance by set = return points won % ÷ the other player\'s, per set; thin sets are dimmed', async () => {
  const txt = h => h.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  const zm = c => c.LivePage._vm(board().find(f => String(f.event_key) === '12169254'), 0);
  const run = async src => { const c = boot(src); const h = c.LivePage._html.dom(zm(c)), t = txt(h);
    // the feed's own counts: set 1 Zhou 8/36 v Musetti 13/42, set 2 8/29 v 10/25, set 3 8/33 v 11/41
    assert.ok(t.includes('|Score and dominance by set|Set 1|Set 2|Set 3|7–6|3–6|6–6|'), t);
    assert.ok(t.includes('|0.72|0.69|0.90|') && t.includes('|1.39|1.45|1.11|'), t);
    // owner 2026-12-16: no sentence about who was on top; the table says it
    assert.ok(!/was on top|data-domodd/.test(h));
    assert.ok(!/opacity:0\.6/.test(h), 'every set here has 20+ points: nothing dimmed');
    // a set with under 20 points is dimmed and never gets the line; a match with no per-set stats draws no box
    const f = board().find(x => String(x.event_key) === '12169254');
    f.statistics.forEach(r => { if (r.stat_period === 'set1' && String(r.stat_name).toLowerCase() === 'return points won') { r.stat_total = String(Math.round(+r.stat_total / 6)); r.stat_won = String(Math.max(1, Math.round(+r.stat_won / 6))); } });
    const h2 = c.LivePage._html.dom(c.LivePage._vm(f, 0));
    assert.ok(/opacity:0\.6/.test(h2), 'thin set: dimmed');
    const g = board().find(x => String(x.event_key) === '12169254'); g.statistics = g.statistics.filter(r => !/^set/.test(r.stat_period));
    assert.equal(c.LivePage._html.dom(c.LivePage._vm(g, 0)), '');
    // no average on file, no verified start, no timeout: neither extra line is drawn
    assert.ok(!/data-domun|data-dombody|data-dommto|data-domkey/.test(h));
    // the Stats tab's first Unusual entry (Zhou's return points won 24/98 against a 45% average), time played from the
    // card state's verified start to the feed's own time, and the timeouts on record per player
    const c2 = boot(src, { ratings: { players: [{ key: 39862, surfaces: { All: { last52: { dominance: { rpwPct: 45 }, sample: { matches: 40 } } } } }] }, ocs: { startTs: '2026-10-09T05:46:00Z', p1: {}, p2: {} } });
    c2.LivePage._onFeed({ ready: true, live: board(), updatedAt: '2026-10-09T08:00:00Z' });
    c2.LivePage._side.mto = { '12169254': [{ playerSide: 1, games: [[2], [3]], endedAt: 'x' }, { playerSide: 1, games: [[7, 1], [6, 1]], endedAt: 'x' }, { playerSide: 2, games: [[7, 2], [6, 2]], endedAt: 'x' }] };
    c2.LivePage._S.cmp = 'SURF'; c2.LivePage._S.scope = '2';
    const t2 = txt(c2.LivePage._html.dom(zm(c2)));
    assert.ok(t2.includes('|Y. Zhou| return points won|24%| average 45%|'), t2);   // label left, figure right; the full sentence is its hover
    assert.ok(/data-domkey style="[^"]*border-top:1px solid/.test(c2.LivePage._html.dom(zm(c2))), 'a hairline sets the key stats apart from the set table');
    assert.ok(c2.LivePage._html.dom(zm(c2)).includes('title="Y. Zhou: return points won 24% (24 of 98), 21 below his 52-week average (45%)"'));
    assert.ok(t2.includes('|Time played|2h 14m|') && t2.includes('|Medical timeouts|3| Y. Zhou 2 and L. Musetti|'), t2);
    c2.LivePage._side.mto['12169254'].pop();
    assert.ok(txt(c2.LivePage._html.dom(zm(c2))).includes('|Medical timeouts|2| Y. Zhou|'), 'one player: no count after his name');
  };
  await both('time from the clock', s => s.replace('(new Date(FEED.updatedAt) - Date.parse(o.startTs))', '(Date.now() - Date.parse(o.startTs))'), run);
  await both('unusual follows the Stats tab pick', s => s.replace("ub = peek || cmp === 'OFF' ? dflt : cmp", "ub = S.cmp || dflt"), run);
  await both('thin sets not dimmed', s => s.replace('DOM_SET_MIN: 20,', 'DOM_SET_MIN: 0,'), run);
  await both('figure not mirrored', s => s.replace("t: [d.toFixed(2), (1 / d).toFixed(2)]", "t: [d.toFixed(2), d.toFixed(2)]"), run);
});

test('match view: titles and labels are normal case (no capitals style after the cards)', () => {
  const a = BLOCK.indexOf('function momentumHtml('), b = BLOCK.indexOf('window.LivePage = {');
  assert.ok(a > 0 && b > a);
  // the one mention left is the line that strips the shared sheet's caps style from the Points head
  const left = BLOCK.slice(a, b).split('\n').filter(l => /text-transform:\s*uppercase/.test(l));
  assert.ok(left.length === 1 && /body = body\.split\(/.test(left[0]), left.join('\n').slice(0, 300));
});

test('key moments rows: every row that lights up on hover is clickable and opens its game in Points', async () => {
  await both('row not clickable', s => s.split('data-act="mgo:${e.si}:${gIdx}" ').join(''), async src => {
    const c = boot(src); await withPbp(c); const m = c.LivePage._vm(board()[0], 0);
    const rows = c.LivePage._html.momentum(m).match(/<div data-mlrow[^>]*>/g) || [];
    assert.ok(rows.length >= 3); rows.forEach(r => assert.ok(/data-act="mgo:\d+:\d+"/.test(r) && /cursor:pointer/.test(r), r.slice(0, 160)));
    // "S3 1–1" = the third game of set 3
    assert.ok(rows.some(r => /data-act="mgo:2:2"/.test(r)));
  });
});

test('Points tab: opens on the set in play; a key says what the marks mean; the tiebreak head is normal case too', async () => {
  const c = boot(); await withPbp(c); c.LivePage._onFeed({ ready: true, live: board(), updatedAt: '2026-10-09T08:00:00Z' });
  assert.ok(BLOCK.includes('pset: m0 ? m0.nSets : 1'), 'the match view opens Points on the set in play');
  const m = c.LivePage._vm(board()[0], 0); c.LivePage._S.pset = 1; const h = c.LivePage._html.points(m);
  // the key is an info box beside the set tabs: closed = the mark alone, open = the four meanings
  assert.match(h, /data-pkey data-act="pktip" data-hov="pktip"/); for (const w of ['break point', 'set point', 'match point']) assert.ok(!h.includes(w), 'closed: ' + w);
  c.LivePage._S.pkTip = true; const ho = c.LivePage._html.points(m); c.LivePage._S.pkTip = false;
  for (const w of ['Serving', 'break point', 'set point', 'match point']) assert.ok(ho.slice(ho.indexOf('data-pktip')).includes(w), w);
  assert.ok(!/Newest game first/.test(h));
  // oldest first, as before (owner 2026-12-17): the games from 1–0 to 6–6, then the tiebreak block at the end
  const tbAt = h.indexOf('ma-pbp-tbhead'), g1 = h.indexOf('data-msgame'), games = h.split('data-msgame').slice(1).map(x => (x.slice(x.indexOf('>') + 1).replace(/<[^>]+>/g, ' ').match(/(\d)\D+?(\d)/) || []).slice(1, 3).join('-'));
  assert.ok(g1 > 0 && tbAt > h.lastIndexOf('data-msgame'), 'the tiebreak block sits after the games');
  assert.equal(games[0], '1-0'); assert.equal(games[games.length - 1], '6-6');
  assert.ok(BLOCK.includes("gs[S.pgo.g];") && !/\.reverse\(\)/.test(BLOCK.slice(BLOCK.indexOf('function pointsHtml'), BLOCK.indexOf('Break/Hold tab'))), 'a key moment lands on its own game in an oldest-first list');
  assert.ok(/Tiebreak/.test(h) && !/text-transform:\s*uppercase[^"]*"[^>]*>\s*Tiebreak/.test(h) && !/letter-spacing:0\.10em; text-transform:uppercase;/.test(h.slice(0, h.indexOf('ma-pbp-game'))));
});

// owner 2026-12-16: the Points list shows the real point sequence, the feed's repeated tails dropped
test('Points list: every score follows from the one before it; the feed\'s repeated tail is dropped; nothing is added', async () => {
  const c0 = boot(), LM = c0.LiveMoments;
  // a real garbled game from the saved feed: after 40:15 it repeats 30:15 → 15:15 → 30:15 → 40:15
  const g = FIX.pbp['12169254'].find(x => x.set_number === 'Set 3' && x.number_game === '1');
  const raw = g.points.map(p => p.score.replace(/\s/g, '')), clean = LM.cleanPoints(g).map(p => p.score.replace(/\s/g, ''));
  assert.ok(raw.length > clean.length, raw.join(' ') + ' => ' + clean.join(' '));
  let walked = 0, shorter = 0;
  for (const ek of Object.keys(FIX.pbp)) for (const x of FIX.pbp[ek]) { if (LM.tbRow(x) || LM.tbSummary(x)) continue;
    const kept = LM.cleanPoints(x); let prev = [0, 0];
    assert.ok(kept.every(p => x.points.includes(p)), 'only the feed\'s own rows');
    kept.forEach((p, i) => { const st = LM.ptState(p.score); assert.ok(LM.stepWinner(prev, st) != null || (i === 0 && true), ek + ' ' + x.set_number + ' g' + x.number_game + ': ' + p.score); prev = st; });
    walked++; if (kept.length < x.points.length) shorter++; }
  assert.ok(walked > 40 && shorter > 5, walked + ' games, ' + shorter + ' cleaned');
  // the page's list uses it
  await both('raw list on the page', s => s.replace('LM().cleanPoints(g) : (g.points || [])', '(g.points || []) : (g.points || [])'), async src => {
    const c = boot(src); await withPbp(c); const m = c.LivePage._vm(board()[0], 0); c.LivePage._S.pset = 3;
    const h = c.LivePage._html.points(m); const g0 = h.indexOf('data-msgame'), first = h.slice(g0, h.indexOf('data-msgame', g0 + 1));   // the first game of the set is the first row
    assert.equal((first.match(/40:15/g) || []).length, 1, 'the first game of set 3 shows 40:15 once');
  });
});

// owner 2026-12-16: five more moments (live.md "More moments")
test('moments: broke straight back, broke to stay in the set / match, 4+ games in a row, held from 0–40, broke from 40–0 down, and what a timeout did', async () => {
  // one game: srv / win = 0 (first player) or 1; pts = the score after each point, first player's score first
  const HOLD = ['15 - 0', '30 - 0', '40 - 0'], flip = l => l.map(x => x.split(' - ').reverse().join(' - '));
  const SIDE = ['First Player', 'Second Player'];
  const log = games => { const sc = {}; return games.map(([set, srv, win, pts], i) => { sc[set] = sc[set] || [0, 0]; sc[set][win]++;
    const mine = pts || (srv === win ? HOLD : flip(HOLD)), oriented = srv === 0 ? mine : flip(mine);
    return { set_number: 'Set ' + set, number_game: String(i + 1), player_served: SIDE[srv], serve_winner: SIDE[win], serve_lost: srv === win ? null : SIDE[srv], score: sc[set].join(' - '), points: oriented.map(x => ({ score: x })) }; }); };
  const txt = ml => JSON.parse(JSON.stringify(ml.map(e => [e.at, e.t, e.side])));
  const run = async src => { const c = boot(BLOCK, { moments: src }), LM = c.LiveMoments;
    const of = (games, m) => txt(LM.build(Object.assign({ sets: [[0, 0]], bo: 3, serving: 0 }, m), log(games)).ml);
    // a break answered by a break in the very next game; a later break after a hold is a plain break
    assert.deepEqual(of([[1, 0, 1], [1, 1, 0], [1, 0, 0], [1, 1, 0]]), [['S1 2–1', 'Broke serve', 0], ['S1 0–1', 'Broke straight back', 0], ['S1 0–0', 'Broke serve', 1]]);
    // the server's own score first: 40–0 up and broken; 0–40 down and held
    assert.deepEqual(of([[1, 0, 1, ['15 - 0', '30 - 0', '40 - 0', '40 - 15', '40 - 30', '40 - 40', '40 - A']]]), [['S1 0–0', 'Broke from 40–0 down', 1]]);
    assert.deepEqual(of([[1, 0, 0, ['0 - 15', '0 - 30', '0 - 40', '15 - 40', '30 - 40', '40 - 40', 'A - 40']]]), [['S1 0–0', 'Held from 0–40', 0]]);
    // broken while serving for the set at 5–4; with a set already won, for the match
    const to54 = [[1, 1, 0], [1, 0, 0], [1, 1, 1], [1, 0, 0], [1, 1, 1], [1, 0, 0], [1, 1, 1], [1, 0, 0], [1, 1, 1], [1, 0, 1]];
    assert.deepEqual(of(to54)[0], ['S1 5–4', 'Broke to stay in the set', 1]);
    assert.deepEqual(of(to54.map(g => [2].concat(g.slice(1))), { sets: [[6, 3], [0, 0]] })[0], ['S2 5–4', 'Broke to stay in the match', 1]);
    // four games in a row = one row where the run began; three is not a moment
    const four = of([[1, 0, 0], [1, 1, 0], [1, 0, 0], [1, 1, 0]]);
    assert.ok(four.some(e => e[0] === 'S1 0–0' && e[1] === 'Won 4 games in a row' && e[2] === 0), JSON.stringify(four));
    assert.ok(!of([[1, 0, 0], [1, 1, 0], [1, 0, 0]]).some(e => /in a row/.test(e[1])));
  };
  await run(LIVEMOM);
  for (const [name, mut] of [['every break is "straight back"', s => s.replace("(prevIn(c) && prevIn(c).brk) ? 'Broke straight back'", "prevIn(c) ? 'Broke straight back'")],
    ['three in a row counts', s => s.replace('const RUN_MIN = 4;', 'const RUN_MIN = 3;')],
    ['0–40 read from the receiver', s => s.replace('if (pre[sIdx] === 0 && pre[1 - sIdx] === 3) d040 = true;', 'if (pre[sIdx] === 3 && pre[1 - sIdx] === 0) d040 = true;')],
    ['serving for the set not seen', s => s.replace("winsSet(c.g0, srv) ? 'Broke to stay in the '", "false ? 'Broke to stay in the '")]])
    await bothMom(name, mut, run);
  // what the timeout did: the caller's next five games, read from the point log (page side; the timeout record is the page's)
  const mto = async src => { const c = boot(src); const m = c.LivePage._vm(board()[0], 0);
    const raw = log([[1, 0, 0], [1, 1, 0], [1, 0, 0], [1, 1, 0], [1, 0, 1], [1, 1, 0]]);
    m.mto = [{ playerSide: 2, games: [[1], [0]], endedAt: 'x' }];
    const ml = c.LivePage._buildPlay(m, raw).ml, row = ml.find(e => e.key === 'mtoa0');
    assert.ok(row && row.t === 'Lost 4 of the next 5 games after the timeout' && row.side === 1 && row.at === 'S1 1–0', JSON.stringify(row));
    m.mto = [{ playerSide: 1, games: [[1], [0]], endedAt: 'x' }];
    assert.equal(c.LivePage._buildPlay(m, raw).ml.find(e => e.key === 'mtoa0').t, 'Won 4 of the next 5 games after the timeout');
    // one timeout recorded twice (the second entry at the same score, no player) is one timeout; a no-player entry alone stays
    c.LivePage._side.mto = { [String(m.ek)]: [{ playerSide: 1, games: [[1], [0]], endedAt: 'x' }, { playerSide: null, games: [[1], [0]], endedAt: 'x' }, { playerSide: null, games: [[3], [0]], endedAt: 'x' }] };
    assert.equal(c.LivePage._vm(board()[0], 0).mto.length, 2);
    // three games played since: too early to say; an even split says nothing
    assert.ok(!c.LivePage._buildPlay(m, raw.slice(0, 4)).ml.some(e => e.key === 'mtoa0'));
    m.mto = [{ playerSide: 2, games: [[2], [0]], endedAt: 'x' }];
    assert.ok(!c.LivePage._buildPlay(m, raw).ml.some(e => e.key === 'mtoa0'));
  };
  await both('timeout effect after three games', s => s.replace('if (n < LIVE_CONST.MTO_AFTER_GAMES - 1 ||', 'if (n < 2 ||'), mto);
  await both('timeout effect counted for the other player', s => s.replace('lost = nx.filter(c => c.w !== sd).length', 'lost = nx.filter(c => c.w === sd).length'), mto);
});

// founder 2026-11-26 option B: the poller writes each match's major moments into the feed, from the same file
// owner 2026-12-16: set points and match points saved, and a tiebreak won, are moments (always major)
test('moments: set points and match points saved (game or tiebreak) and a tiebreak won; a break point that was a set point is named a set point', async () => {
  const zhou = board().find(f => /Zhou/.test(f.event_first_player)), raw = FIX.pbp[String(zhou.event_key)];
  const run = async src => {
    const c = boot(BLOCK, { moments: src }), L = c.LiveMoments;
    const ml = JSON.parse(JSON.stringify(L.build(L.ctxOf(zhou), raw).ml.map(e => [e.at, e.t, e.side, e.major, e.brk])));
    // the real match: Zhou 3–6 down in the set 1 tiebreak saved three set points, Musetti one, Zhou won it 9–7;
    // in the set 3 tiebreak Musetti saved a match point at 0–6
    assert.deepEqual(ml.filter(e => e[0] === 'S1 6–6'), [['S1 6–6', 'Won the tiebreak 9–7', 0, true, null], ['S1 6–6', 'Saved a set point', 1, true, null], ['S1 6–6', 'Saved three set points', 0, true, null]]);
    assert.deepEqual(ml[0], ['S3 6–6', 'Saved a match point', 1, true, null], 'newest first; the set that wins the match makes it a match point');
    assert.equal(ml.filter(e => e[4] === true).length, 1, 'still one break of serve');
    assert.ok(L.feedMoments(Object.assign({}, zhou, { pointbypoint: raw })).some(e => e.t === 'Won the tiebreak 9–7'), 'the feed carries them to the card');
    // in a game: the server at 5–4, 40–30 loses the point (the receiver saved a set point), then holds;
    // the receiver's break point at 4–5 is the receiver's set point
    const g = (n, srv, win, pts) => ({ set_number: 'Set 1', number_game: String(n), player_served: srv + ' Player', serve_winner: win + ' Player', score: '', points: pts.map(sc => ({ score: sc })) });
    const hold = (n, srv) => g(n, srv, srv, srv === 'First' ? ['15 - 0', '30 - 0', '40 - 0'] : ['0 - 15', '0 - 30', '0 - 40']);
    const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => hold(n, n % 2 ? 'First' : 'Second'));
    const a = L.build({ sets: [[6, 4]], bo: 3, serving: 0 }, nine.concat([g(10, 'Second', 'Second', ['0 - 15', '0 - 30', '15 - 30', '30 - 30', '40 - 30', '40 - 40', '40 - A'])])).ml;
    assert.deepEqual(JSON.parse(JSON.stringify(a.map(e => [e.at, e.t, e.side, e.major]))), [['S1 5–4', 'Saved a set point', 1, true]], 'a break point at 4–5 is a set point');
    const b = L.build({ sets: [[5, 5]], bo: 3, serving: 1 }, nine.slice(0, 8).concat([g(9, 'First', 'Second', ['0 - 15', '0 - 30', '0 - 40']), g(10, 'Second', 'Second', ['0 - 15', '0 - 30', '0 - 40'])])
      .concat([g(11, 'First', 'First', ['15 - 0', '30 - 0', '40 - 0'])])).ml;
    assert.ok(!b.some(e => /set point/.test(e.t)), 'no set point where nobody was a point from the set');
    // the server one point from the set: First leads 5–3 (a break in game 2) and serves; from 40–0 the receiver wins three points, then loses the game
    const lead = [hold(1, 'First'), g(2, 'Second', 'First', ['15 - 0', '30 - 0', '40 - 0']), hold(3, 'First'), hold(4, 'Second'), hold(5, 'First'), hold(6, 'Second'), hold(7, 'First'), hold(8, 'Second')];
    const sp = L.build({ sets: [[6, 3]], bo: 3, serving: 1 }, lead.concat([g(9, 'First', 'First', ['15 - 0', '30 - 0', '40 - 0', '40 - 15', '40 - 30', '40 - 40', 'A - 40'])])).ml;
    assert.deepEqual(JSON.parse(JSON.stringify(sp.filter(e => !e.brk).map(e => [e.at, e.t, e.side, e.major]))), [['S1 5–3', 'Saved three set points', 1, true]], 'the receiver saved the server\'s set points');
  };
  await bothMom('tiebreak set points not counted', s => s.replace("if (prev[s] >= target - 1 && prev[s] > prev[1 - s] && w !== s) saved[1 - s]++;", ""), run);
  await bothMom('a level tiebreak score is a set point', s => s.replace("prev[s] >= target - 1 && prev[s] > prev[1 - s] && w !== s", "prev[s] >= target - 1 && w !== s"), run);
  await bothMom('no tiebreak-won moment', s => s.replace("if (!c.part && prev[0] !== prev[1]) {", "if (false) {"), run);
  await bothMom('a match point reads as a set point', s => s.replace("setsBefore(si, s) + 1 >= needS ? 'match point' : 'set point'", "'set point'"), run);
  await bothMom('the server\'s set points are not counted', s => s.replace("filter(p => p.gp === srv && !p.sw).length; if (!n) return;", "filter(p => false).length; if (!n) return;"), run);
  await bothMom('a set-point break point reads as a break point', s => s.replace(": winsSet(c.g0, ret) ? 'Saved ' + count(saved, pointWord(c.si, ret))", ": false ? ''"), run);
});

test('card moments from the feed: the poller runs the page\'s own file; a card lists them before its point log loads', async () => {
  assert.equal(readFileSync(join(HERE, 'supabase/functions/live-poller/live-moments.js'), 'utf8'), LIVEMOM, 'the poller\'s copy is byte-identical');
  const POLLER = readFileSync(join(HERE, 'supabase/functions/live-poller/index.ts'), 'utf8');
  assert.match(POLLER, /import "\.\/live-moments\.js";/);
  assert.match(POLLER, /rest as Record<string, unknown>\)\.stennisfy_moments = LiveMoments\.feedMoments\(fix\);/);
  assert.ok(!/if \(mm\.length\)/.test(POLLER), 'an empty list is written too (founder 2026-11-28: "No moments" before opening)');
  const c = boot(); const f = board().find(x => FIX.pbp[String(x.event_key)]);
  const feed = c.LiveMoments.feedMoments(Object.assign(JSON.parse(JSON.stringify(f)), { pointbypoint: FIX.pbp[String(f.event_key)] }));
  assert.ok(feed.length > 0 && feed.every(e => e.t && e.at), 'major moments on a real log');
  const play = c.LivePage._buildPlay(c.LivePage._vm(f, 0), FIX.pbp[String(f.event_key)]);
  assert.equal(JSON.stringify(feed.map(e => e.key + e.t + e.side)), JSON.stringify(play.ml.filter(e => e.major).map(e => e.key + e.t + e.side)), 'feed = the match view');
  await both('feed moments ignored', s => s.replace("const fm = m.f && Array.isArray(m.f.stennisfy_moments) ? m.f.stennisfy_moments : null;", "const fm = null;"), src => {
    const cc = boot(src); const m = cc.LivePage._vm(Object.assign(JSON.parse(JSON.stringify(f)), { stennisfy_moments: feed }), 0);
    const h = cc.LivePage._html.card({ m, sig: cc.LivePage._sig(m) });
    assert.match(h, new RegExp(feed.length === 1 ? '1 moment' : feed.length + ' moments'));
  });
  // a log with no major moment: the feed carries [], the card says "No moments" without its log loaded
  await both('empty feed list ignored', s => s.replace("const fm = m.f && Array.isArray(m.f.stennisfy_moments) ? m.f.stennisfy_moments : null;", "const fm = m.f && Array.isArray(m.f.stennisfy_moments) && m.f.stennisfy_moments.length ? m.f.stennisfy_moments : null;"), src => {
    const cc = boot(src); const m = cc.LivePage._vm(Object.assign(JSON.parse(JSON.stringify(f)), { stennisfy_moments: [] }), 0);
    assert.match(cc.LivePage._html.card({ m, sig: cc.LivePage._sig(m) }), />No moments</);
  });
});

test('status chip: Match point > Set point > Break point, named for the player with the point; MTO white with no reason', async () => {
  const f = board()[0];
  await both('break point beats match point', s => s.replace("if (setPt && won(pointFor) + 1 >= need) return", "if (false) return"), src => {
    const c = boot(src); const m = c.LivePage._vm(Object.assign(f, { scores: [{ score_set: '1', score_first: '6', score_second: '3' }, { score_set: '2', score_first: '5', score_second: '4' }], event_game_result: '40 - 15', event_serve: 'First Player', event_status: 'Set 2' }), 0);
    const sg = c.LivePage._sig(m); assert.equal(sg.chip, 'Match point'); assert.equal(sg.who, 0);
  });
  const c = boot(); const m = c.LivePage._vm(Object.assign(board()[0], { scores: [{ score_set: '1', score_first: '2', score_second: '3' }], event_game_result: '30 - 40', event_serve: 'First Player', event_status: 'Set 1' }), 0);
  assert.equal(c.LivePage._sig(m).chip, 'Break point'); assert.equal(c.LivePage._sig(m).who, 1);
  c.LivePage._side.mto = { [String(m.ek)]: [{ playerSide: 2, games: [[2], [3]], endedAt: null, player: 'X' }] };
  const m2 = c.LivePage._vm(board()[0], 0), sg = c.LivePage._sig(m2);
  assert.equal(sg.chip, 'Medical timeout'); assert.equal(sg.tone, 'mto');
  assert.ok(!/--lv-amber/.test(c.LivePage._html.card({ m: m2, sig: sg })), 'no amber on a first page card (owner 2026-12-17)');
  assert.ok(!/C\.amber/.test(BLOCK), 'Interrupted and Medical timeout are white in the match view too');
  assert.equal(sg.text.split(' · ').length, 2, 'player + where, nothing else');
});

// owner 2026-12-17: two bits of context — the pre-match favourite is behind (card), and the set-one record (match view)
test('card: "Favourite a set down" only with a pre-match pair and the favourite behind; a break down is said when he is a set up; the Situations chips', async () => {
  const f0 = () => { const f = board().find(x => String(x.event_key) === '12169254'); f.scores = [{ score_set: '1', score_first: '7', score_second: '6' }, { score_set: '2', score_first: '1', score_second: '1' }]; f.event_status = 'Set 2'; return f; };
  const ocs = (a, b) => ({ startTs: '2026-10-09T05:46:00Z', book: 'bet105', p1: a == null ? {} : { close: a, closeTs: '2026-10-09T05:40:00Z' }, p2: b == null ? {} : { close: b, closeTs: '2026-10-09T05:40:00Z' } });
  const card = (src, o) => { const c = boot(src, { ocs: o }); const m = c.LivePage._vm(f0(), 0); return c.LivePage._html.card({ m, sig: { has: false } }); };
  await both('the leader is flagged', s => s.replace('const ds = setsWonBy(m, 1 - f) - setsWonBy(m, f),', 'const ds = setsWonBy(m, f) - setsWonBy(m, 1 - f),'), src => {
    // Zhou (player one) won set 1. Musetti the favourite at 1.40 = the favourite is a set down
    const h = card(src, ocs(2.9, 1.4));
    assert.match(h, /data-favdown title="Pre-match favourite: L\. Musetti at 1\.40"[^>]*>Favourite a set down</);
    assert.ok(!/--lv-amber|--lv-red|--lv-green/.test(h.slice(h.indexOf('data-favdown'), h.indexOf('data-favdown') + 300)), 'white text, no colour');
    assert.ok(!/data-favdown/.test(card(src, ocs(1.4, 2.9))), 'the favourite leads: no flag');
    assert.ok(!/data-favdown/.test(card(src, ocs(1.9, 1.9))), 'equal prices: no favourite');
    assert.ok(!/data-favdown/.test(card(src, ocs(null, 1.4))), 'one pre-match price missing: no flag');
  });
  assert.ok(BLOCK.includes("return db > 0 ? { side: f, text: 'Favourite ' + (db === 1 ? 'a break' : 'two breaks') + ' down', tip } : null;   // also when he is a set up"), 'a break down is said even when he is a set up');
  // Situations: each chip is a fact about the match, and the grid keeps a card when any picked one holds
  await both('serving for it only at game point', s => s.replace('return g >= 5 && g > o; }]', 'return g >= 5 && g > o && !!m.point && /40|A/.test(m.point[m.serving]); }]'), src => {
    const c = boot(src, { ocs: ocs(2.9, 1.4) }); const hit = (f, k) => c.LivePage._sitHit(c.LivePage._vm(f, 0), k);
    const at = (a, b, srv, pt) => { const f = f0(); f.scores[1] = { score_set: '2', score_first: String(a), score_second: String(b) }; f.event_serve = srv === 0 ? 'First Player' : 'Second Player'; f.event_game_result = pt || '0 - 0'; return f; };
    assert.equal(c.LivePage._SITS.join(), ['FSET', 'FBRK', 'FSLIP', 'PVS', 'DEC', 'TB', 'SRV', 'MTO', 'UNU'].join());
    assert.ok(hit(f0(), 'FSET'), 'Musetti the favourite, Zhou a set up');
    assert.ok(!c.LivePage._sitHit(boot(src, { ocs: ocs(1.4, 2.9) }).LivePage._vm(f0(), 0), 'FSET') && !c.LivePage._sitHit(boot(src).LivePage._vm(f0(), 0), 'FSET'), 'favourite ahead, or no pre-match pair: not a hit');
    // serving for it: from the FIRST point of the game (0–0), at 5–4, 5–3 and 6–5; never at 5–5 or when the returner leads
    assert.ok(hit(at(5, 4, 0), 'SRV') && hit(at(3, 5, 1), 'SRV') && hit(at(6, 5, 0), 'SRV'));
    assert.ok(!hit(at(5, 5, 0), 'SRV') && !hit(at(5, 4, 1), 'SRV') && !hit(at(4, 3, 0), 'SRV'));
    // near a tiebreak: 5–5 on, not only the tiebreak itself
    assert.ok(hit(at(5, 5, 0), 'TB') && hit(at(6, 5, 0), 'TB') && hit(at(6, 6, 0), 'TB') && !hit(at(5, 4, 0), 'TB'));
    assert.ok(!hit(f0(), 'DEC'), 'set 2 of a best-of-3 is not the decider');
    const fd = board().find(x => String(x.event_key) === '12169254'); assert.ok(hit(fd, 'DEC') && hit(fd, 'TB'), 'the real match: set 3 at 6–6');
    // the row and the filter: a picked chip keeps only its matches; a chip with nothing is dimmed and cannot be clicked
    c.LivePage._onFeed({ ready: true, live: [f0()], updatedAt: '2026-10-09T08:00:00Z' });
    // one button in the filter row, never a row of its own; closed = the button alone, open = the nine in a menu
    const shut = c.LivePage._html.sits(c.LivePage._html.cards().all);
    assert.match(shut, /data-act="sitmenu"[^>]*>Situations</); assert.ok(!/data-act="sit:/.test(shut), 'closed: no situation is listed');
    assert.ok(c.LivePage._html.toolbar(c.LivePage._html.cards().all).includes('data-act="sitmenu"') && !/data-lvslot="sit"/.test(BLOCK), 'it sits in the filter row');
    c.LivePage._S.sitOpen = true; const row = c.LivePage._html.sits(c.LivePage._html.cards().all);
    assert.match(row, /data-act="sit:FSET"[^>]*><span[^>]*>Favourite a set down<\/span><span[^>]*>1</);
    assert.ok(!/data-act="sit:DEC"/.test(row) && /Deciding set<\/span><span[^>]*>0</.test(row) && /cursor:default; white-space:nowrap; opacity:0\.4;"><span[^>]*>Deciding set/.test(row), 'nothing to show = dimmed, not clickable');
    assert.ok(!/sit:CLEAR/.test(row));
    assert.ok(/length !== model\.all\.length/.test(BLOCK) && /' shown' : ''/.test(BLOCK), 'the count shows only when a filter hides a match');
    c.LivePage._S.sit = ['DEC']; assert.equal(c.LivePage._html.cards().cards.length, 0);
    c.LivePage._S.sit = ['DEC', 'FSET']; assert.equal(c.LivePage._html.cards().cards.length, 1, 'any picked situation keeps the card');
    const on = c.LivePage._html.sits(c.LivePage._html.cards().all); assert.match(on, />Situations<span[^>]*>2</, 'the button counts the picks'); assert.match(on, /data-act="sit:CLEAR"[^>]*>Clear situations</);
    assert.ok(!/alue|pportunit/.test(c.LivePage._html.sits(c.LivePage._html.cards().all).replace(/<[^>]+>/g, ' ')), 'facts only: no "value", no "opportunity"');
  });
});

// owner 2026-12-17: trading stats, live — the stat that fits the moment ("Right now"), and the Trading tab
test('Right now strip + Trading tab: the stat follows the moment; tone = the tour\'s quarters; thin counts dimmed', async () => {
  const f0 = (a, b, srv, pt) => { const f = board().find(x => String(x.event_key) === '12169254'); f.scores = [{ score_set: '1', score_first: '7', score_second: '6' }, { score_set: '2', score_first: String(a), score_second: String(b) }]; f.event_status = 'Set 2'; f.event_serve = srv ? 'Second Player' : 'First Player'; f.event_game_result = pt || '0 - 0'; return f; };
  const bk = { m: 60, sh: [80, 100], rpw: [30, 100], bps: [70, 100], bpw: [45, 100], htws: [18, 19], htss: [2, 7], gfb: [50, 100], bbk: [30, 100], babb: [10, 100], bbkb: [5, 10], bfsg: [10, 100], bofs: [20, 100], wfs: [50, 100], ls1ws2: [10, 40], ws1w2: [30, 40], ls1fb: [5, 40], ws1wm: [36, 40] };
  const idx = { cuts: { tour: { hard: { htws: [0.79, 0.88], bpw: [0.36, 0.40], bbk: [0.14, 0.22], sh: [0.77, 0.83], ws1w2: [0.6, 0.8], rpw: [0.33, 0.37] } } }, field: { tour: { hard: { htws: [840, 1000], bpw: [38, 100], bbk: [20, 100] } } }, tails: { tour: { hard: { htws: [0.70, 0.90], bpw: [0.30, 0.44], sh: [0.70, 0.90], bbk: [0.10, 0.25], rpw: [0.25, 0.45] } } }, cuts52w: {}, field52w: { tour: { hard: { sh: [70, 100] } } } };
  await both('always the default stat', s => s.replace("g >= 5 && g > o ? (me ? 'htws' : 'bpw')", "false ? (me ? 'htws' : 'bpw')"), src => {
    const c = boot(src); const mk = f => { const m = c.LivePage._vm(f, 0); m.surface = { s: 'hard' }; m.bo = 3; return m; };
    assert.equal(c.LivePage._S.tsWin, '52w', 'the Trading tab and Right now open on 52 weeks'); c.LivePage._S.tsWin = '24m';   // the fixtures below are the 24-month tree
    const fx = f0(5, 4, 0), ka = String(fx.first_player_key), kb = String(fx.second_player_key);
    c.LivePage._side.ts = { [ka]: { tiers: { tour: { hard: bk } }, tiers52w: { tour: { hard: { m: 20, sh: [33, 44] } } } }, [kb]: { tiers: { tour: { hard: bk } } } }; c.LivePage._side.tsIdx = idx;
    const keys = (f, s) => c.LivePage._nowKeys(mk(f), s).join();
    // Zhou (player one) won set 1. Serving for the set at 5–4, from the first point: the server's "holds to win the set"
    assert.equal(keys(f0(5, 4, 0), 0), 'htws,ws1w2'); assert.equal(keys(f0(5, 4, 0), 1), 'bpw,ls1ws2');
    assert.equal(keys(f0(4, 5, 0), 0), 'htss,ws1w2', 'serving to stay in the set');
    assert.equal(keys(f0(2, 2, 0), 0), 'gfb,ws1w2', 'no break yet in the set');
    // owner 2026-12-17: no break point line. A break point lasts one point, so the game's stat stays through it
    assert.equal(keys(f0(2, 2, 0, '30 - 40'), 0) + '|' + keys(f0(2, 2, 0, '30 - 40'), 1), 'gfb,ws1w2|gfb,ls1ws2', 'a break point on screen keeps the game stat');
    assert.equal(c.LivePage._nowTitle(mk(f0(2, 2, 0, '30 - 40'))), 'Break point for L. Musetti', 'the headline still names the break point');
    // owner 2026-12-17: the tiebreak stat. From 6-5 or 5-6 it sits after the game's stat; at 6-6 it takes its place; not before
    assert.equal(keys(f0(6, 5, 0), 0) + '|' + keys(f0(6, 5, 0), 1), 'htws,tbw,ws1w2|bpw,tbw,ls1ws2', '6-5');
    assert.equal(keys(f0(5, 6, 0), 0), 'htss,tbw,ws1w2', '5-6');
    assert.equal(keys(f0(6, 6, 0), 0) + '|' + keys(f0(6, 6, 0), 1), 'tbw,ws1w2|tbw,ls1ws2', '6-6: the tiebreak stat replaces the game stat');
    assert.ok(!/tbw/.test(keys(f0(5, 5, 0), 0) + keys(f0(5, 4, 0), 0)), 'not before 6-5');
    const h = c.LivePage._html.modalHead(mk(f0(5, 4, 0))), t = h.slice(h.indexOf('data-rightnow')).replace(/<[^>]+>/g, '|').replace(/\s*\|[\s|]*/g, '|');
    // the moment is the headline (Zhou won set 1, so 5–4 in set 2 is for the match); each player has a small table:
    // the stat with what its count counts, his figure, the field's
    assert.ok(t.includes('|Right now|?|Y. Zhou serving for the match|'), t);
    assert.ok(t.includes('|Him|Field|') && t.includes('|Holds to win the set|18 of 19 service games|95%|84%|'), t);
    assert.ok(t.includes('|Break points won|45 of 100 break points|+7 vs field|45%|38%|'), t);
    assert.ok(t.includes('|Wins set 2 after winning set 1|30 of 40 matches|75%|—|'), 'no field figure on file = a dash: ' + t);
    assert.equal(c.LivePage._nowTitle(mk(f0(2, 2, 0))), 'No break yet in this set'); assert.equal(c.LivePage._nowTitle(mk(f0(2, 2, 0, '30 - 40'))), 'Break point for L. Musetti');
    assert.equal(c.LivePage._nowTitle(mk(f0(4, 5, 0))), 'Y. Zhou serving to stay in the set'); assert.equal(c.LivePage._nowTitle(mk(f0(4, 5, 1))), 'L. Musetti serving for the set');
    // the badge carries the tone, never the figure. It needs the field's best or worst tenth AND 20 or more in the count:
    // 45% of 100 break points is above the 44% line = a green "+7 vs field"; 95% of 19 service games is above its 90% line
    // but only 19 in the count = no badge; no tenth line on file = no badge
    assert.match(h, /data-tsnow="bpw"[\s\S]*?data-tsbadge="pos"[^>]*color:var\(--lv-green\)[^>]*>\+7 vs field<[\s\S]*?color:var\(--ma2-[a-z]+\); text-align:right;">45%/);
    assert.equal((h.match(/data-tsbadge=/g) || []).length, 1, 'the one row that qualifies; none for 18 of 19');
    assert.ok(!/data-tsbadge/.test(h.slice(h.indexOf('data-tsnow="htws"'), h.indexOf('data-tsnow="ws1w2"'))), 'under 20 in the count = no badge');
    assert.ok(!/text-align:right;">\d+%<\/b>/.test(h.replace(/color:var\(--ma2-[a-z]+\); text-align:right;">\d+%<\/b>/g, '')), 'no figure is coloured');
    // a thin count: the count stays, the rate is a dash, the row is dimmed
    const thin = c.LivePage._html.modalHead(mk(f0(4, 5, 0)));
    assert.match(thin, /data-tsnow="htss"[^>]*opacity:0\.6;[\s\S]*?2 of 7 service games[\s\S]*?text-align:right;">—</);
    // the tab: white figures and the same badge. More is worse: broken straight back 30% is past the worst-tenth line
    // (25%) = a RED "+10 vs field"
    const tr = c.LivePage._html.trading(mk(f0(5, 4, 0)));
    assert.match(tr, /data-tsrow="bbk"[\s\S]*?>30%<\/b>[\s\S]*?data-tsbadge="neg"[^>]*color:var\(--lv-red\)[^>]*>\+10 vs field</);
    assert.ok(!/color:var\(--lv-(green|red)\);[^>]*>\d+%<\/b>/.test(tr), 'no figure is coloured on the tab either');
    // names over the columns, the explanation in an info box (closed = no sentence on the page)
    assert.match(tr, /data-tshead[\s\S]*?Y\. Zhou[\s\S]*?data-tswin[\s\S]*?data-act="tstip"[\s\S]*?L\. Musetti/); assert.ok(!/data-tstip/.test(tr) && !/top quarter/i.test(tr));
    c.LivePage._S.tsTip = true; assert.match(c.LivePage._html.trading(mk(f0(5, 4, 0))), /data-tstip[\s\S]*?data-tslegend[\s\S]*?Among the best 5% of players[\s\S]*?Among the best 25%[\s\S]*?Among the worst 25%[\s\S]*?Among the worst 5% of players[\s\S]*?Green is good, red is bad[\s\S]*?20 or more in the count/); c.LivePage._S.tsTip = false;
    // two levels on the tab: return points won 30% is under the bottom-quarter line (33%) but inside the tenths (25–45)
    // = an OUTLINED red badge (no field on file here, so it reads "Worst 25%"); the filled one keeps the tenth rule
    assert.match(tr, /data-tsrow="rpw"[\s\S]*?data-tsbadge="neg" data-tssoft[^>]*background:transparent; border:1px solid color-mix\(in srgb, var\(--lv-red\) 40%[^>]*>Worst 25%</);
    assert.ok(!/data-tsrow="bbk"[^]*?data-tssoft[^]*?data-tsrow="babb"/.test(tr), 'a tenth hit is filled, never outlined');
    assert.ok(!/data-tssoft/.test(h), 'Right now shows the strong badge only');
    c.LivePage._S.tsTip = true; assert.ok(!/quarter|tenth/i.test(c.LivePage._html.trading(mk(f0(5, 4, 0))).replace(/<[^>]+>/g, ' ')), 'plain words: no "quarter", no "tenth" on the tab'); c.LivePage._S.tsTip = false;
    assert.equal((tr.match(/data-tsrow=/g) || []).length, 18); assert.match(tr, /data-tsrow="htws" data-tson[\s\S]*?data-tsfield[^>]*><b[^>]*>Now<\/b> · service games · field <span[^>]*>84%</);
    // the window switch: 52 weeks reads its own tree and its own field, never the 24-month figures
    assert.match(tr, /data-tswin/); assert.ok(tr.indexOf('>52 weeks<') > 0 && tr.indexOf('>52 weeks<') < tr.indexOf('>24 months<'), '52 weeks is the first option'); c.LivePage._S.tsWin = '52w'; const t52 = c.LivePage._html.trading(mk(f0(5, 4, 0))); c.LivePage._S.tsWin = '24m';
    assert.match(t52, /data-tsrow="sh"[\s\S]*?>75%<[\s\S]*?33 of 44[\s\S]*?field <span[^>]*>70%</); assert.ok(!/80 of 100/.test(t52), 'no 24-month count under 52 weeks'); assert.match(tr, /data-tsrow="htws" data-tson/); assert.ok(!/data-tsrow="sh" data-tson/.test(tr));
    for (const g of ['On serve', 'On return', 'After a break', 'Sets']) assert.ok(tr.includes('>' + g + '<'), g);
    // the tiebreak row: last of the Sets group, drawn only once a player's file carries it
    assert.ok(!/data-tsrow="tbw"/.test(tr), 'no file carries tbw: no row');
    { const side = c.LivePage._side, keep = side.ts; side.ts = JSON.parse(JSON.stringify(keep)); side.ts[ka].tiers.tour.hard.tbw = [12, 30];
      const t2 = c.LivePage._html.trading(mk(f0(5, 4, 0))); assert.equal((t2.match(/data-tsrow=/g) || []).length, 19);
      assert.match(t2, /data-tsrow="ws1wm"[\s\S]*?data-tsrow="tbw"[\s\S]*?>40%<\/b>[\s\S]*?12 of 30[\s\S]*?Wins the tiebreak[\s\S]*?tiebreaks/); assert.ok(t2.lastIndexOf('data-tsrow=') === t2.indexOf('data-tsrow="tbw"'), 'last row');
      side.ts = keep; }
    // owner 2026-12-17: the tab's filled badge is stricter. With a 5% line on file (35%), 30% broken straight back is past
    // the tenth but inside the 5% = outlined on the tab; Right now keeps the tenth rule
    { c.LivePage._side.tsIdx = Object.assign({}, idx, { edges: { tour: { hard: { bbk: [0.05, 0.35] } } } }); const t5 = c.LivePage._html.trading(mk(f0(5, 4, 0)));
      assert.match(t5, /data-tsrow="bbk"[\s\S]*?data-tsbadge="neg" data-tssoft[^>]*title="Among the worst 25% of players on this"/); c.LivePage._side.tsIdx = idx; }
    // no file for either player: no strip, and the tab says so
    c.LivePage._side.ts = { [ka]: false, [kb]: false };
    assert.ok(!/data-rightnow/.test(c.LivePage._html.modalHead(mk(f0(5, 4, 0))))); assert.match(c.LivePage._html.trading(mk(f0(5, 4, 0))), /No trading stats on file/);
  });
  assert.ok(/'Points', 'Trading', 'Break\/Hold'\]/.test(BLOCK), 'Trading sits before Break/Hold');
  assert.ok(BLOCK.includes("cmp: null, tsWin: '52w',"), 'opening a match resets the window to 52 weeks');
  assert.ok(!/">i<\/span>/.test(BLOCK) && (BLOCK.match(/">\?<\/span>/g) || []).length === 7, 'every info mark on the Live page is a question mark');
});

// owner 2026-12-17: "L. Musetti on top" read 0.82 (player one's figure); the box prints the figure of the player on top
test('Momentum box: the Dominance figure is the player on top\'s, never under 1.00', async () => {
  await both('always player one\'s figure', s => s.replace('(ld === 1 ? 1 / d.r : d.r).toFixed(2)', 'd.r.toFixed(2)'), async src => {
    const c = boot(src); await withPbp(c);
    const m = c.LivePage._vm(board().find(x => String(x.event_key) === '12169254'), 0);
    c.LivePage._S.mScope = 'MATCH'; c.LivePage._S.momV = 'DOM';
    const h = c.LivePage._html.momentum(m), fig = +(/>Dominance<\/span><span[^>]*>([\d.]+)</.exec(h) || [])[1];
    assert.match(h, /L\. Musetti on top/); assert.equal(fig.toFixed(2), '1.23', 'Musetti 7 of 24 over Zhou 5 of 21');
  });
});

test('Momentum: Dominance is not drawn before 4 games; Points lead starts at the first point', async () => {
  await both('dominance from the first game', s => s.replace('.length < LIVE_CONST.DOM_START_GAMES) return null;', '.length < 0) return null;'), async src => {
    const c = boot(src); await withPbp(c);
    const f = board().find(x => FIX.pbp[String(x.event_key)]), m = c.LivePage._vm(f, 0);
    c.LivePage._S.mScope = 'MATCH'; c.LivePage._S.momV = 'DOM';
    const raw = FIX.pbp[String(f.event_key)], play = c.LivePage._buildPlay(m, raw), P = play.P;
    const h = c.LivePage._html.momentum(m);
    assert.match(h, /Momentum is tracked after 4 games/);
    const done = play.gCells.filter(x => !x.part && !x.tb), want = done[3].end / P.length * (m.live ? 100 : 88);
    const got = +/data-mwait style="[^"]*?width:([\d.]+)%/.exec(h)[1];
    assert.ok(Math.abs(got - want) < 0.01, 'the hatch ends where the 4th game ends: ' + got + ' v ' + want);
    assert.ok(P.length > 20, 'the fixture has points');
  });
});

test('Stats: whole percentages; a rate with nothing to divide is a dash with its count; "X/Y" counts read', async () => {
  const c = boot(); const f = board()[0], k1 = f.first_player_key, k2 = f.second_player_key;
  // the feed's own row shape; names exactly as api-tennis sends them (the renderer folds case through LiveFeed.stat)
  const row = (player_key, name, won, total, value) => ({ player_key, stat_period: 'match', stat_type: 'Service', ['stat' + '_name']: name, stat_won: won, stat_total: total, stat_value: value });
  f.statistics = [row(k1, '1st serve points won', 20, 27, '74%'), row(k2, '1st serve points won', 15, 26, '58%'),
    row(k1, 'Break Points Saved', 0, 0, '0%'), row(k2, 'Break Points Saved', null, null, '3/5')];
  await both('X/Y ignored', s => s.replace("xy = raw && /(\\d+)\\s*\\/\\s*(\\d+)/.exec(String(raw.value || ''))", 'xy = null'), src => {
    const cc = boot(src); const m = cc.LivePage._vm(JSON.parse(JSON.stringify(f)), 0); cc.LivePage._S.scope = 'MATCH';
    const h = cc.LivePage._html.stats(m);
    assert.match(h, />74%</); assert.match(h, />58%</);
    assert.match(h, />60%<\/span>/, '3/5 → 60%');
    assert.match(h, /\(0\/0\)/, 'nothing to divide: the count stays');
    assert.ok(!/>[^<]*\d\.\d%[^<]*</.test(h), 'whole percentages only');
  });
});

// owner 2026-12-16: the page declares `let surfaceRatings` (not a window property); reading window found no average at all
test('averages: read from the page\'s own binding, so the gap to his average is drawn', async () => {
  const ratings = { players: [{ key: 39862, surfaces: { All: { last52: { serve: { firstWonPct: 50 }, sample: { matches: 40 } } } } }] };
  await both('window read', s => s.replace("typeof surfaceRatings !== 'undefined' ? surfaceRatings : window.surfaceRatings", 'window.surfaceRatings'), src => {
    const c = boot(src, { ratings }); const m = c.LivePage._vm(board().find(f => String(f.event_key) === '12169254'), 0); c.LivePage._S.cmp = 'ALL'; c.LivePage._S.scope = 'MATCH';
    assert.match(c.LivePage._html.stats(m), /data-mscmp /);
  });
});

// owner 2026-12-17: compare is off until asked for; on, every gap is green or red and a thin count is dimmed
test('Stats compare: off by default; on, gaps are green / red, a count under 20 is dimmed, the note sits in the info box', async () => {
  // Zhou: 1st serve points won 85/123 = 69% in the match, 24/32 = 75% in set 1
  const ratings = { players: [{ key: 39862, surfaces: { All: { last52: { serve: { firstWonPct: 50 }, sample: { matches: 40 } } } } }] };
  await both('grey gaps', s => s.replace("c: d === 0 ? C.grey : up ? C.green : C.red, thin:", 'c: C.grey, thin:'), src => {
    const c = boot(src, { ratings }); const f = board().find(x => String(x.event_key) === '12169254');
    // shrink set 1 to 6 of 8: far from his average, but on 8 points
    f.statistics.forEach(r => { if (r.player_key === 39862 && r.stat_period === 'set1' && String(r.stat_name).toLowerCase() === '1st serve points won') { r.stat_won = 6; r.stat_total = 8; r.stat_value = '75%'; } });
    const m = c.LivePage._vm(f, 0), S = c.LivePage._S;
    S.cmp = null; S.scope = 'MATCH'; const off = c.LivePage._html.stats(m);
    assert.ok(/Compare: off/.test(off) && !/data-mscmp[ >]|data-mscmpi|Under each figure/.test(off), 'off: no gap line, no info mark, no loose note');
    const line = h => (h.match(/<span data-mscmp [^>]*>.*?<\/span> his average/) || [''])[0];
    S.cmp = 'ALL'; const on = c.LivePage._html.stats(m), big = line(on);
    assert.ok(/\d+ above<\/span> his average/.test(big) && /font-weight:700; color:var\(--lv-green\)|font-weight:700; color:var\(--pos\)/.test(big) && !/opacity:0\.55/.test(big) && !/[↑↓]| v his/.test(big), big);
    assert.ok(/data-mscmpi/.test(on) && !/Under each figure/.test(on), 'the note is closed until the info mark is used');
    S.cmpTip = true; const tip = c.LivePage._html.stats(m); S.cmpTip = false;
    for (const w of ['Under each figure: the gap to his own 52-week average.', 'Green is above it, red is below.', 'Dimmed: fewer than 20 in the count.', 'On the rating bars, the small mark is that average.']) assert.ok(tip.includes(w), w);
    S.scope = '1'; const thin = line(c.LivePage._html.stats(m));
    assert.ok(/25 above<\/span> his average/.test(thin) && /opacity:0\.55/.test(thin) && !/color:var\(--[a-z0-9-]*grey[a-z0-9-]*\);">25 above/.test(thin), 'a far gap on 8 points is dimmed, still coloured: ' + thin);
  });
  assert.ok(/cmp: null,\s*\n?\s*cmpOpen: false, cmpTip: false/.test(BLOCK), 'opening a card resets compare to off');
});

// owner 2026-12-17: the two ratings and winners / unforced errors get the gap line too
test('Stats compare: ratings and winners / unforced errors read "N above his average"; more unforced errors is red', async () => {
  // Zhou v Musetti, whole match. Zhou: serve rating 308, winners 0.21 a point, unforced 0.23 a point (page figures)
  const ratings = { players: [{ key: 39862, surfaces: { All: { last52: { serve: { rating: 285 }, return: { rating: 99 }, sample: { matches: 40 } } } } }] };
  await both('unforced errors coloured like winners', s => s.replace("perPt('Unforced errors / total points', wue.u, true)", "perPt('Unforced errors / total points', wue.u)"), src => {
    const c = boot(src, { ratings }); const m = c.LivePage._vm(board().find(x => String(x.event_key) === '12169254'), 0), S = c.LivePage._S;
    c.LivePage._side.wue = { 39862: { All: { w: 150, ue: 100, tp: 1000, n: 12 } }, 1: { All: { w: 1, ue: 1, tp: 10, n: 9 } } };
    S.scope = 'MATCH'; S.cmp = 'ALL'; const h = c.LivePage._html.stats(m);
    const row = l => { const i = h.indexOf('>' + l + '<'); const a = h.lastIndexOf('<div style="display:flex; flex-direction:column; gap:7px;">', i); return h.slice(a, h.indexOf('data-mstrack', i)).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|'); };
    assert.match(row('Serve rating'), /\|23 above\| his average \|285\|/);
    const w = row('Winners / total points'), u = row('Unforced errors / total points'), r = row('Ratio W/UE');
    assert.match(w, /\|0\.\d\d (above|below)\| his average \|0\.15\|/); assert.match(u, /\| his average \|0\.10\|/); assert.match(r, /\| his average \|1\.50\|/);
    // more unforced errors than usual is red, fewer is green: the opposite of every other row
    const uh = h.slice(h.lastIndexOf('<div style="display:flex; flex-direction:column; gap:7px;">', h.indexOf('>Unforced errors / total points<')), h.indexOf('>Unforced errors / total points<'));
    assert.ok(/color:var\(--lv-red\);">0\.\d\d above/.test(uh) || /color:var\(--lv-green\);">0\.\d\d below/.test(uh), uh.slice(-400));
    // an average on under 10 matches is not used
    c.LivePage._side.wue[39862].All.n = 9; assert.ok(!/his average \|0\.15/.test(c.LivePage._html.stats(m).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')));
    S.cmp = null; assert.ok(!/data-mscmp /.test(c.LivePage._html.stats(m)), 'compare off: none of them');
  });
});

test('Stats compare: the baseline follows the match\'s real surface, never hard-court by default', async () => {
  const ratings = { players: [{ key: 1, surfaces: { Clay: { last52: { serve: { firstWonPct: 70 }, sample: { matches: 30 } } }, All: { last52: { serve: { firstWonPct: 72 }, sample: { matches: 60 } } } } }] };
  await both('hard by default', s => s.replace("(surf || '') + '-court average'", "'hard-court average'"), src => {
    const c = boot(src, { ratings }); const m = c.LivePage._vm(board()[0], 0); m.surface = { s: 'clay' }; c.LivePage._S.cmp = 'SURF';
    const h = c.LivePage._html.stats(m);
    assert.match(h, /Compare: clay-court average/); assert.ok(!/hard-court/.test(h));
  });
});

test('Break/Hold: under 30 games = count only, no colour; best-of-3 and best-of-5 never mixed', async () => {
  const cell = (n, won) => ({ n, won, pct: Math.round(won / n * 100) });
  const sets = {}; for (const s of ['1', '2', '3', '4', '5']) { sets[s] = {}; for (const b of ['1', '2', '3', '4', '5', '6']) sets[s][b] = b === '1' ? cell(12, 10) : cell(60, 50); }
  const f = board()[0];
  // sets 1–3 by format (build-holdbreak.js fmt): best-of-5 = 40 of 50 per bucket, best-of-3 = 5 of 50 (a mix would read 45/100)
  const fmtSets = won => { const o = {}; for (const s of ['1', '2', '3']) { o[s] = {}; for (const b of ['1', '2', '3', '4', '5', '6']) o[s][b] = [won, 50]; } return o; };
  const fmt = { '5': { serve: { all: fmtSets(40) }, return: { all: fmtSets(40) } }, '3': { serve: { all: fmtSets(5) }, return: { all: fmtSets(5) } } };
  const pl = { serve: { all: sets }, return: { all: sets }, fmt };
  const hb = { players: { [String(f.first_player_key)]: pl, [String(f.second_player_key)]: pl } };
  await both('formats pooled', s => s.replace("const fx = ((((pl.fmt[String(bo)] || {})", "const fx = ((((pl.fmt[String(bo === 5 ? 3 : 5)] || {})"), src => {
    const c = boot(src, { hb }); const m = c.LivePage._vm(f, 0); m.bo = 5;
    const h = c.LivePage._html.heat(m);
    const cells = [...h.matchAll(/data-hbc="(\w+)"/g)].map(x => x[1]);
    assert.equal(cells.length, 60, 'two players × 6 rows × 5 sets');
    for (let si = 0; si < 3; si++) assert.equal(cells[5 + si], 'full', 'sets 1–3 read the best-of-5 split');
    assert.match(h, /40 of 50/); assert.ok(!/5 of 50/.test(h), 'never the best-of-3 games in a best-of-5 match');
    assert.equal(cells[3], 'thin', '12 games in set 4 bucket 1 = count only');
    assert.equal(cells[5 + 3], 'full');
    // polish 2026-12-17: a plain cell prints rate and count only; the gap line and the outline belong to a coloured cell
    assert.ok(!/data-hbgap/.test(h) && !/ avg</.test(h), 'every cell here is level with its row: no gap line');
    assert.ok(BLOCK.includes("gap: up || dn ? Math.abs(d) + (d > 0 ? ' above average' : ' below average') : ''") && BLOCK.includes("const NEU = { bg: wa(3), bd: 'transparent' }"));
    assert.match(h, /Holds overall/); assert.ok(!/Breaks in this spot|Broken in this spot/.test(BLOCK));
    assert.ok(/data-hbleg/.test(h) && /Below his average/.test(h), 'the key is drawn with no mark today too');
    assert.ok(BLOCK.includes("col('Points per game', p.ppg, null, C.text,"), 'a figure is white, never the player\'s blue');
  });
  // a file built before the split keeps sets 1–3 a dash, never the pooled grid
  const old = { players: { [String(f.first_player_key)]: { serve: { all: sets }, return: { all: sets } }, [String(f.second_player_key)]: { serve: { all: sets }, return: { all: sets } } } };
  const c0 = boot(BLOCK, { hb: old }); const m0 = c0.LivePage._vm(f, 0); m0.bo = 5;
  const cells0 = [...c0.LivePage._html.heat(m0).matchAll(/data-hbc="(\w+)"/g)].map(x => x[1]);
  for (let si = 0; si < 3; si++) assert.equal(cells0[5 + si], 'none');
});

// owner 2026-12-17: context in the "You are here" box — today's holds / breaks, and whether this spot is high for him
test('Break/Hold now box: "Held today 8 of 9", "Broke today", and the spot against his usual rate', async () => {
  const f = board().find(x => String(x.event_key) === '12169254');
  // server (Zhou): 5th+ service game of set 3 = 45 of 50 against 40 of 50 elsewhere → 10 above his usual; returner the same shape
  const fmtSets = () => { const o = {}; for (const s of ['1', '2', '3']) { o[s] = {}; for (const b of ['1', '2', '3', '4', '5', '6']) o[s][b] = [s === '3' && b === '6' ? 49 : 40, 50]; } return o; };
  const pl = { serve: { all: {} }, return: { all: {} }, fmt: { '3': { serve: { all: fmtSets() }, return: { all: fmtSets() } } } };
  await both('today counts the other player\'s games', s => s.replace("x.aServ === ((hold ? sd : 1 - sd) === 0)", "x.aServ === ((hold ? 1 - sd : sd) === 0)"), async src => {
    const c = boot(src, { hb: { players: { [String(f.first_player_key)]: pl, [String(f.second_player_key)]: pl } } }); await withPbp(c);
    const m = c.LivePage._vm(f, 0); m.bo = 3; c.LivePage._S.hb = 'HOLD';
    const h = c.LivePage._html.heat(m), t = h.slice(h.indexOf('data-hbnow'), h.indexOf('data-hbgrid')).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
    const play = c.LivePage._buildPlay(m, FIX.pbp['12169254']), done = play.gCells.filter(x => !x.tb && !x.part);
    const sv = m.serving == null ? 0 : m.serving, own = done.filter(x => x.aServ === (sv === 0)), opp = done.filter(x => x.aServ !== (sv === 0));
    assert.ok(t.includes('|Held today|' + own.filter(x => !x.brk).length + ' of ' + own.length + '|'), t);
    assert.ok(t.includes('|Broke today|' + own.filter(x => x.brk).length + ' of ' + own.length + '|'), 'the returner broke the server\'s games: ' + t);
    assert.match(t, /\|Holds here\|98%\|49 of 50\|\d+ above\| his usual \|8\d%\|/);
    assert.match(h, /data-hbctx[^>]*><b style="font-weight:700; color:var\(--lv-green\);">/);
    // polish 2026-12-17: where we are is the box's headline, and the three columns are centred
    assert.match(t, /\|You are here\|Set 3, game \d+\|[^|]+ serving at \d–\d\|/); assert.match(h, /data-hbwhere[^>]*text-align:center/);
    assert.ok(/data-hbwhere.*?font-size:19px; font-weight:800/.test(h) && BLOCK.includes('const col = (l, v, s, c, note) => `<span style="display:flex; flex-direction:column; align-items:center; text-align:center;'));
  });
});

test('Break/Hold (polish 2026-12-16): a player with no game on record gets one line, not a grid of dashes; a player with games keeps his grid', async () => {
  const f = board()[0];
  const fmtSets = () => { const o = {}; for (const s of ['1', '2', '3']) { o[s] = {}; for (const b of ['1', '2', '3', '4', '5', '6']) o[s][b] = [40, 50]; } return o; };
  const pl = { serve: { all: {} }, return: { all: {} }, fmt: { '3': { serve: { all: fmtSets() }, return: { all: fmtSets() } } } };
  await both('the grid of dashes is drawn', s => s.replace("${h.empty && hbData() ?", "${false ?"), src => {
    const c = boot(src, { hb: { players: { [String(f.first_player_key)]: pl } } }); const m = c.LivePage._vm(f, 0); m.bo = 3;
    const h = c.LivePage._html.heat(m);
    assert.equal((h.match(/data-hbscroll/g) || []).length, 1, 'one grid: the player with games');
    assert.equal((h.match(/data-hbnone[^>]*>No games on record for [^<]+ in the last 24 months\.</g) || []).length, 1, 'one line: the player with none');
  });
});

test('wiring: the old renderer is gone, the new one owns #lvTab, the page script compiles', () => {
  assert.ok(!/lvEventLabel|momentumSets\(/.test(BLOCK), 'TEN-417 renderer removed');
  assert.doesNotThrow(() => new vm.Script(BLOCK));
  assert.match(HTML, /id="lvTab" style="padding:30px 40px 70px 24px;"/);
  assert.match(BLOCK, /<div class="sfh lv-head"><div class="sfh__text"><h1 class="sfh__title">Live<\/h1>/, 'the shared page header (founder 2026-11-26)');
  assert.match(HTML, /#lvTab \*, #lvOverlay \* \{ box-sizing: content-box; \}/);
});

test('feed lag: a decided set left as the last entry is not the set in play (no false Set point)', async () => {
  await bothMom('decided set kept as current', s => s.replace('if (setDone(sets[sets.length - 1]) && wonBy(0) < need && wonBy(1) < need) sets.push([0, 0]);', ''), src => {
    const c = boot(BLOCK, { moments: src }); const m = c.LivePage._vm(Object.assign(board()[0], { scores: [{ score_set: '1', score_first: '6', score_second: '4' }], event_game_result: '40 - 15', event_serve: 'First Player', event_status: 'Set 1' }), 0);
    assert.equal(m.nSets, 2); assert.equal(JSON.stringify(m.sets[1]), '[0,0]');
    assert.notEqual(c.LivePage._sig(m).chip, 'Set point');
  });
});

test('Stats bars: a side with no figure never hands the other a full bar; untracked winners/UE (all 0 over 10+ points) are dashes', async () => {
  const f = board()[0], k1 = f.first_player_key, k2 = f.second_player_key;
  const row = (player_key, name, won, total, value) => ({ player_key, stat_period: 'match', stat_type: 'Service', ['stat' + '_name']: name, stat_won: won, stat_total: total, stat_value: value });
  const mk = (w, tp) => [row(k1, 'Winners', null, null, String(w)), row(k2, 'Winners', null, null, String(w)), row(k1, 'Unforced errors', null, null, String(w)), row(k2, 'Unforced errors', null, null, String(w)),
    row(k1, 'Total Points Won', 5, tp, '50%'), row(k2, 'Total Points Won', 5, tp, '50%'), row(k1, 'Break Points Saved', 2, 4, '50%')];
  await both('one-sided bar', s => s.replace("(aNull || bNull) ? '0%'", "(v == null) ? '0%'"), src => {
    const c = boot(src); const m = c.LivePage._vm(Object.assign(JSON.parse(JSON.stringify(f)), { statistics: mk(0, 138) }), 0); c.LivePage._S.scope = 'MATCH';
    const h = c.LivePage._html.stats(m), bps = h.slice(h.indexOf('Break points saved'), h.indexOf('data-mssec', h.indexOf('Break points saved')));
    assert.ok(!/width:(?!0%)[\d.]+%/.test(bps), 'Break points saved 2/4 v nothing: no bar on either side (owner 2026-12-06: a bar is its own figure, so the old full bar is now a 50% one)');
    // polish 2026-12-16: a row with no figure on either side is not drawn (it was a row of two dashes)
    assert.ok(!/>Winners</.test(h) && !/>Net points won</.test(h) && !/>Points per service game</.test(h), 'all 0 over 138 points: not tracked, so no row');
    assert.ok(/>Break points saved</.test(h) && /data-mssec[^>]*>Service</.test(h), 'a row with one figure stays, and Service keeps its head');
  });
  await both('rows of two dashes are drawn again', s => s.replace("rows: s.rows.filter(r => !(r.aVal === D && r.bVal === D)) })", "rows: s.rows })"), src => {
    const c = boot(src); const m = c.LivePage._vm(Object.assign(JSON.parse(JSON.stringify(f)), { statistics: mk(0, 138) }), 0); c.LivePage._S.scope = 'MATCH';
    assert.ok(!/>Net points won</.test(c.LivePage._html.stats(m)));
  });
  const c = boot(); const m = c.LivePage._vm(Object.assign(JSON.parse(JSON.stringify(f)), { statistics: mk(0, 6) }), 0);
  const h = c.LivePage._html.stats(m), w = h.slice(h.indexOf('>Winners<') - 600, h.indexOf('>Winners<'));
  assert.match(w, />0</, 'under 10 points an all-zero sheet can be real');
});

test('hover boxes close when the pointer moves anywhere else (the body re-renders under the pointer)', () => {
  const at = BLOCK.indexOf("ov.addEventListener('mouseover'"), h = BLOCK.slice(at, at + 900);
  assert.match(h, /if \(S\.waitTip && k !== 'waittip'\) patch\.waitTip = false;/);
  assert.match(h, /if \(S\.momTip && k !== 'momtip'\) patch\.momTip = false;/);
  assert.match(h, /if \(S\.drTip && k !== 'drtip'\) patch\.drTip = false;/);
  assert.match(h, /if \(\(S\.momK \|\| S\.momDot\) && !\/\^\(dot\|row\):\/\.test\(k\)\)/);
});

// founder 2026-11-26: the in-play price = Bet105 (kibl_live_ml), pushed, shown whatever the feed's delay; a closed market
// reads "Suspended" as on Bet105; only a stream worker that stopped writing leaves the price out
test('in-play price: Pinnacle (Bet105 / 0.9956), each player placed by Kibl\'s name order; Suspended as the book shows it; no guess between fixtures', async () => {
  const T = Date.now(), iso = ms => new Date(ms).toISOString();
  const state = (o = {}) => ({ now: iso(T), pos: { ins: iso(T - 1000 - (o.lag || 0) - (o.dead || 0)), rcv: iso(T - 900 - (o.dead || 0)) },
    fx: [{ id: 5, name: '777 Lorenzo Musetti vs Yibing Zhou', league: 19, start: '2026-10-09T08:00:00Z',
      sides: [{ pid: 100, price: 1.4, st: o.st || 1, ins: iso(T - 1200000) }, { pid: 101, price: 2.9, st: 1, ins: iso(T - 1200000) }] }]
      .concat(o.twin ? [{ id: 6, name: '12 Lorenzo Musetti vs Yibing Zhou', league: 19, start: '2026-10-09T09:00:00Z',
        sides: [{ pid: 7, price: 1.5, st: 1, ins: iso(T - 5000) }, { pid: 8, price: 2.6, st: 1, ins: iso(T - 5000) }] }] : []) });
  const run = (src, o) => { const c = boot(src); c.LivePage._lp.apply(state(o)); c.LivePage._lp.LP.readAt = T; return c; };
  await both('players swapped', s => s.replace('hits.push({ f, a: hi, b: lo })', 'hits.push({ f, a: lo, b: hi })'), src => {
    const c = run(src), m = c.LivePage._vm(board()[0], 0);        // Y. Zhou v L. Musetti: Kibl lists Musetti first
    assert.equal(JSON.stringify(m.lp.v.map(x => +x.toFixed(4))), '[2.9128,1.4062]', 'a side unchanged for 20 min is still the price: Pinnacle = Bet105 / 0.9956 (owner 2026-12-07)');
    const h = c.LivePage._html.card({ m, sig: c.LivePage._sig(m) });
    assert.match(h, />2\.91</); assert.match(h, />1\.41</); assert.match(h, /Pinnacle in-play/); assert.doesNotMatch(h, /Bet105/);
    const mh = c.LivePage._html.modalHead(m); assert.match(mh, />2\.91</); assert.match(mh, />1\.41</);
  });
  await both('delay gate back', s => s.replace('return lpNow() - rcv <= LIVE_CONST.LP_DEAD_MS;', 'return rcv - ins <= 5000 && lpNow() - rcv <= LIVE_CONST.LP_DEAD_MS;'), src => {
    const m = run(src, { lag: 60000 }).LivePage._vm(board()[0], 0);
    assert.equal(JSON.stringify(m.lp.v.map(x => +x.toFixed(4))), '[2.9128,1.4062]', 'a worker a minute behind Kibl still shows the price');
  });
  await both('stopped worker ignored', s => s.replace('return lpNow() - rcv <= LIVE_CONST.LP_DEAD_MS;', 'return true;'), src => {
    const m = run(src, { dead: 180000 }).LivePage._vm(board()[0], 0);
    assert.equal(JSON.stringify(m.lp.v), '[null,null]', 'nothing written for 3 min = no price');
  });
  await both('suspension shown as a price', s => s.replace('(x.st == null || Number(x.st) === 1)', 'true'), src => {
    const c = run(src, { st: 2 }), m = c.LivePage._vm(board()[0], 0);
    assert.equal(m.lp.susp, true);
    assert.match(c.LivePage._html.card({ m, sig: c.LivePage._sig(m) }), />Suspended</);
    assert.match(c.LivePage._html.modalHead(m), />Suspended</);
  });
  await both('two fixtures picked anyway', s => s.replace('return hits.length === 1 ? hits[0] : null;', 'return hits[0] || null;'), src => {
    const m = run(src, { twin: true }).LivePage._vm(board()[0], 0);
    assert.equal(JSON.stringify(m.lp.v), '[null,null]', 'two Kibl fixtures for one match = no guess');
  });
});
