// Database, Cumulative return (owner 2026-12-12): a short season (2020) keeps its year label on a 1440px screen.
// The label is 4 figures of 11px mono (about 27px); it shows when its own segment has 28px or more.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'bsp-consult-dashboard.html'), 'utf8');
const m = html.match(/ss\.length===1 \|\| fRoom\*plotW>=(\d+)\)/);
assert.ok(m, 'the year label room rule is in the dashboard');
const need = +m[1], plotW = Math.min(1360, 1440 - 92 - 80) - 52 - 104 - 24 - 52;   // the page's own plot width at 1440px
assert.ok(0.0296 * plotW >= need, '2020 (2.96% of the matches) shows its label at 1440px');
assert.ok(need >= 28, 'a label never gets less room than its own width');
// Odds band box (owner 2026-12-12): Won and Lost pills are one width, so the Result column has one clean edge on each side.
assert.match(html, /\.db3-lr \.rp\{ justify-self:end; box-sizing:border-box; min-width:46px; text-align:center; /, 'Won / Lost pills share one width');
// Odds band box of one event (owner 2026-12-12, Australian Open): the Event column is gone (every row is that event; the
// name sits in the box's sub-line), so the list fits the box without scrolling sideways. Rows are tighter: 12 fit a 900px screen.
const at = html.indexOf('\n  function db3BoxCols('), cut = html.slice(at, html.indexOf('\n', at + 5));
const cols = new Function(cut.replace('function db3BoxCols', 'return function') )();
assert.equal(cols(191, 123).split(' ').length, 8, 'all events: eight tracks, Event among them');
assert.equal(cols(191, 220, true), '76px minmax(191px,1.5fr) 36px 220px 50px 62px 62px', 'one event: no Event track');
assert.match(html, /var oneEv=ms\.length>0 && ms\.every\(function\(m\)\{ return m\.ev===ms\[0\]\.ev; \}\);/, 'the column goes only when every match is the same event');
assert.match(html, /\(noEv\?'':'<span>Event<\/span>'\)/, 'the Event heading goes with it');
assert.match(html, /\.db3-lr\{ display:grid; gap:0 12px; align-items:center; padding:8px 16px;/, 'tighter rows');
// Tournament view (owner 2026-12-12): no Level and no Surface filter (the picked event already fixes both), and a
// value left over from the Tour view never filters the event silently. Compare cards: the Matches track is as wide as
// the Tour view's (64px), so a record like 201–134 stays on one line.
const tv = html.slice(html.indexOf("placeholder:'Search tournaments…', placeholder2:'Add an event…'"), html.indexOf("// Locked embed (Tournaments → ROI overlay)"));
assert.ok(tv.length > 200, 'the Tournament view filter block is found');
assert.doesNotMatch(tv, /trigger\('Level'|trigger\('Surface'/, 'no Level / Surface filter in the Tournament view');
assert.match(tv, /state\.levels=null; state\.surfaces=null;/, 'left-over Level / Surface picks are cleared');
assert.match(tv, /trigger\('Round'/, 'Round stays');
assert.match(html, /\.db3-pgh, \[data-db-root\] \.db3-pgr\{ display:grid; grid-template-columns:132px minmax\(0,1fr\) 64px 8px;/, 'compare cards: 64px Matches track');
assert.match(html, /\.db3-bm small\{ display:block; margin-top:4px; font:600 11\.5px var\(--db-mono\); color:var\(--db2-ink-2\); text-align:right; white-space:nowrap; \}/, 'a record never wraps');
// Player view + odds band box (owner 2026-12-12): the Last 52 weeks · Career switch leaves the Player filter row (one line);
// the window moves INTO the box as Last 52 weeks · Last 24 months · Career and recomputes the tiles and the list.
const pv = html.slice(html.indexOf("placeholder:'Search players\\u2026'"), html.indexOf("var reset=el('button','db-reset','Reset')"));
assert.ok(pv.length > 200, 'the Player view filter block is found');
assert.doesNotMatch(pv, /db3-psw|'Last 52 weeks'/, 'no period switch in the Player filter row');
assert.match(pv, /state\.period='all';/, 'a saved Last 52 weeks pick never filters the page unseen');
const grab = name => { const i = html.indexOf('\n  function ' + name + '('); assert.ok(i >= 0, name); let d = 0, j = html.indexOf('{', i); for (; j < html.length; j++) { if (html[j] === '{') d++; else if (html[j] === '}' && --d === 0) break; } return html.slice(i, j + 1); };
const api = new Function(grab('db3WinCut') + grab('db3WinStats') + '\nreturn { db3WinCut, db3WinStats };')();
assert.equal(api.db3WinCut('all', '2026-11-14'), 0);
assert.equal(api.db3WinCut('w52', '2026-11-14'), 20251114, 'the same one-year cut the Fade finder box uses');
assert.equal(api.db3WinCut('y2', '2026-11-14'), 20241114);
const st = api.db3WinStats([{ p: 1.50, won: true }, { p: 1.30, won: false }, { p: 1.40, won: true }, { p: 1.20, won: true }]);
assert.equal(st.n, 4); assert.equal(st.wins, 3);
assert.ok(Math.abs(st.yield - (0.5 - 1 + 0.4 + 0.2) / 4) < 1e-12, 'yield = flat stake profit per match');
assert.ok(Math.abs(st.median - 1.35) < 1e-12, 'median of an even count = the middle two averaged');
assert.equal(api.db3WinStats([]), null, 'no match in the window: no figures');
assert.match(html, /db3SwLocal\(\[\['w52','Last 52 weeks'\],\['y2','Last 24 months'\],\['all','Career'\]\], win, function\(v\)\{ db3BandBox\(ctx, from, v\); \}\)/, 'the box carries the three-way switch');
// the box grows to the width its list needs (never past the screen: the overlay keeps 24px each side)
assert.match(html, /bx\.style\.maxWidth=Math\.max\(1000, need\+54\)\+'px';/, 'the box is as wide as its list');
// Two players compared (owner 2026-12-12): the filters stay on one line (no "Two players maximum" note widening the search
// box) and the chart names each line the way the rest of the page does ("A. Zverev", not "Zverev A.").
assert.doesNotMatch(pv, /capNote:'Two players maximum'/, 'no cap note in the Player search box');
assert.match(html, /if\(o\.picks\.length>=o\.cap\)\{\n\s*if\(o\.capNote\) box\.appendChild/, 'a search box without a note shows none');
assert.match(html, /return \{ label:PM\?db3Nm\(e\.label\):e\.label, color:DB2_SERIES/, 'chart lines carry the page\'s own player name');
// Compared players (owner 2026-12-12): no dot beside the name; the avatar carries a ring in the player's line colour.
assert.match(html, /function db2Mark\(ev, mode, i\)\{\s*var lg=db2Logo\(ev, mode\); if\(mode==='player'\)\{ lg\.classList\.add\('ring'\); lg\.style\.setProperty\('--ring', DB2_SERIES\[i\]\.c\); return \[lg\]; \}/, 'a player gets a ring, no dot');
assert.match(html, /\.db2-logo\.ring\{ border:2px solid var\(--ring\); \}/, 'the ring style');
assert.equal((html.match(/el\('span','db2-dot'\)/g) || []).length, 1, 'the dot is made in one place only (events keep it)');
// Fade finder (owner 2026-12-12): the yield bars are drawn against the largest yield on screen, so a +88% row reads longer
// than a +28% row (a fixed 20% scale drew every row of the top list at full length).
const fs = new Function(grab('db3BarScale') + '\nreturn db3BarScale;')();
assert.equal(fs([0.876, 0.278, -0.1]), 87.6, 'the scale is the largest yield shown');
assert.equal(fs([0.05, -0.02]), 20, 'never under 20%: small yields do not fill the track');
assert.equal(fs([]), 20);
assert.match(html, /var ylr=db3YieldLine\(\{n:x\.n, yield:x\.y\}, fsc, 1\);/, 'the rows use that scale');
// Fade finder names (owner 2026-12-12): initial first, like the Player tab ("L. Draxl", not "Draxl L.").
const nm = new Function(grab('db3Nm') + '\nreturn db3Nm;')();
assert.equal(nm('Draxl L.'), 'L. Draxl'); assert.equal(nm('Tseng C.H.'), 'C.H. Tseng'); assert.equal(nm('Budkov Kjaer N.'), 'N. Budkov Kjaer');
const ff = html.slice(html.indexOf('if(pinned){ var ch=el('), html.indexOf('function renderCurveCard('));
assert.equal((ff.match(/<span class="nm">'\+esc\(db3Nm\(x\.name\)\)/g) || []).length, 2, 'the list rows and the box title');
assert.match(ff, /'<span>'\+esc\(db3Nm\(pinned\.name\)\)\+'<\/span>'/, 'the pinned chip');
assert.match(ff, /white-space:nowrap">'\+esc\(db3Nm\(x\.name\)\)/, 'the search suggestions');
// "updates pending" (owner 2026-12-12): the note follows the day the archive file was last rebuilt (the server's
// Last-Modified), not the newest match: in the off-season the newest match is weeks old while the archive is current.
const stale = new Function(grab('dbArchiveStale') + '\nreturn dbArchiveStale;')();
assert.equal(stale('2026-12-12T06:11:07.000Z', Date.parse('2026-12-12T12:00:00Z')), false, 'rebuilt today: no note');
assert.equal(stale('2026-11-20T06:00:00.000Z', Date.parse('2026-12-12T12:00:00Z')), true, 'not rebuilt for 22 days: the note shows');
// a reply with no headers (a stubbed fetch: test-ten402) must not throw, it just has no date
assert.match(html, /var lm=Date\.parse\(\(r\.headers && r\.headers\.get && r\.headers\.get\('last-modified'\)\)\|\|''\);/, 'the rebuild day is read from the file itself');
assert.match(html, /if\(!isNaN\(lm\)\) M\.servedAt=new Date\(lm\)\.toISOString\(\);/);
assert.match(html, /var stale = dbArchiveStale\(M\.servedAt \|\| M\.dateRange\[1\], Date\.now\(\)\);/, 'no rebuild day known: the newest match decides, as before');
// Fade finder, "hot to fade" (owner 2026-12-12): the list is ranked on a window (Last 52 weeks first), a Playing filter keeps
// players with a match today / tomorrow or on an entry list, and each row says when he plays next.
const ei = new Function(grab('db3EntryIndex') + '\nreturn db3EntryIndex;')();
const EJ = { tournaments: [
  { name: 'Old Open', startDate: '2026-11-30', sections: [{ title: 'Main Draw', players: [{ playerKey: '1' }] }] },
  { name: 'Later Open', startDate: '2027-01-11', sections: [{ title: 'Main Draw', players: [{ playerKey: '2' }] }] },
  { name: 'Brisbane', startDate: '2027-01-04', sections: [{ title: 'Main Draw', players: [{ playerKey: '2' }, { playerKey: null }] },
    { title: 'Qualifying', players: [{ playerKey: '3' }] }, { title: 'Alternates & Reserves', players: [{ playerKey: '4' }] }] },
  { name: 'This Week', startDate: '2026-12-07', sections: [{ title: 'Main Draw', players: [{ playerKey: '5' }] }] }] };
const ix = ei(EJ, '2026-12-12');
assert.deepEqual(ix['2'], { ev: 'Brisbane', start: '2027-01-04' }, 'his EARLIEST coming event');
assert.equal(ix['1'], undefined, 'an event that started more than 6 days ago is over');
assert.deepEqual(ix['5'], { ev: 'This Week', start: '2026-12-07' }, 'this week\'s event still counts');
assert.ok(ix['3'] && !ix['4'], 'qualifying counts, alternates do not');
assert.deepEqual(ei(null, '2026-12-12'), {}, 'no entry file: nobody is entered');
const fm = grab('db3FadeModel');
assert.match(fm, /win=state\.fadeWin\|\|'w52', cutW=db3WinCut\(win, end\)/, 'the list opens on Last 52 weeks');
assert.match(fm, /if\(!cutW \|\| r\[0\]>cutW\)\{ x\.n\+\+;/, 'only matches in the window are counted');
assert.match(fm, /x\.ms\.push\(/, 'the box still gets every match');
assert.match(fm, /if\(play!=='all' && !db3Next\(nm, play==='soon'\)\) return false;/, 'the Playing filter removes players');
assert.match(html, /db3Sw\(\[\['w52','Last 52 weeks'\],\['y2','Last 24 months'\],\['all','All'\]\], F\.win, function\(v\)\{ state\.fadeWin=v; state\.fadeAll=false; \}\)/, 'the window switch');
assert.match(html, /trigger\('Playing', /, 'the Playing filter in the bar');
assert.match(html, /r\.onclick=function\(\)\{ db3FadeBox\(x, F, r, F\.win\); \};/, 'the box opens on the list\'s window');
// owner 2026-12-12: on Last 52 weeks a player is listed from 3 matches (four Grand Slams a year: nobody plays 5 first rounds
// there in 52 weeks, so Grand Slam + 1st Round listed nobody); 24 months and All keep 5. The empty state says what to do.
const fmin = new Function('var FADE_MIN=5;' + grab('db3FadeMin') + '\nreturn db3FadeMin;')();
assert.equal(fmin('w52'), 3); assert.equal(fmin('y2'), 5); assert.equal(fmin('all'), 5);
assert.match(fm, /P\[k\]\.n>=fmin;/, 'the list uses the window\'s minimum');
assert.match(html, /Too few matches in the '\+\(F\.win==='w52'\?'last 52 weeks':'last 24 months'\)\+' under these filters\./, 'the empty state names the window');
// Edge finder polish (owner 2026-12-12): the line under the title never says "2010–2026 · last 52 weeks" (the window
// replaces the untouched years); the second column compares with a window the list is NOT on (it repeated the main figure
// on Last 24 months); the row hint names the player initial first.
const sc = new Function('state', 'yearRangeTxt', grab('db3FadeWhen') + '\nreturn db3FadeWhen;');
assert.equal(sc({ yearMin: null, yearMax: null }, () => '2010–2026')('w52'), 'last 52 weeks');
assert.equal(sc({ yearMin: null, yearMax: null }, () => '2010–2026')('all'), '2010–2026');
assert.equal(sc({ yearMin: 2024, yearMax: null }, () => '2024–2026')('y2'), '2024–2026 · last 24 months', 'years the member moved stay named');
const fm2 = grab('db3FadeModel');
assert.match(fm2, /cmp52=win==='y2'/, 'on Last 24 months the column compares with the last 52 weeks');
assert.match(fm2, /x\.y24=cmp52 \? \(x\.n52\?x\.pr52\/x\.n52:null\) : \(x\.n24\?x\.pr24\/x\.n24:null\); x\.nc=cmp52\?x\.n52:x\.n24;/);
assert.match(html, /\['l24', F\.cmp52\?'52 weeks':'24 months'\]/, 'the column head names its window');
assert.match(html, /r\.title='See the matches of '\+db3Nm\(x\.name\);/);
// owner 2026-12-12: no Years filter on the Edge finder (the window switch took its job); a Tour-view pick is cleared so it
// never filters the list unseen.
assert.match(html, /if\(state\.view==='fade'\)\{ state\.yearMin=null; state\.yearMax=null; \} else zR\.appendChild\(yearControl\(\)\);/);
// Lines polish (owner 2026-12-12): a small edge no longer hides under its own label (the bar starts past the pill, as the
// Edge finder's does, and is scaled per family); the head line leaves out the untouched "all surfaces" / "all matches".
const edge = new Function('lnSgnCol', 'lnSgn', grab('db3EdgeLine') + '\nreturn db3EdgeLine;')(() => 'g', d => (d > 0 ? '+' : '') + d);
const wOf = h => +/width:([\d.]+)%/.exec(h)[1];
assert.ok(wOf(edge(0.3, 10)) >= 14, 'a +0.3 pts bar clears the pill');
assert.equal(wOf(edge(10, 10)), 46); assert.equal(wOf(edge(40, 10)), 46, 'never past the track');
assert.equal(wOf(edge(null, 10)), 0); assert.match(edge(-5, 10), /left:20\.0%/, 'a negative edge grows to the left');
assert.match(html, /db3EdgeLine\(m\.show\?m\.delta:null, edgeSc\)/, 'rows pass the family scale');
const lsub = st => new Function('state', 'db2LnBandDef', grab('db2LnScopeTxt') + grab('db2LnSub') + '\nreturn db2LnSub;')(st, () => null)(42);
assert.equal(lsub({ lnFmt: 'bo3', lnSurf: 'All', lnScope: 'l52', lnSide: 'all' }), '42 lines · Best of 3 · last 52 weeks');
assert.equal(lsub({ lnFmt: 'bo3', lnSurf: 'All', lnScope: 'l24', lnSide: 'all' }), '42 lines · Best of 3 · last 24 months');
assert.equal(lsub({ lnFmt: 'bo5', lnSurf: 'Clay', lnScope: 'car', lnSide: 'fav' }), '42 lines · Best of 5 · clay · career · as favourite');
// owner 2026-12-12: each Lines section (Game handicap, Set handicap, Total games) is ONE box: its head, then the two
// sides (Minus / Plus, Over / Under) as two halves inside it.
const ls = grab('db2LnSingle');
assert.match(ls, /var box=el\('div','db3-lnbox'\);/); assert.match(ls, /box\.appendChild\(grid\); host\.appendChild\(box\);/);
assert.doesNotMatch(ls, /host\.appendChild\(grid\)/, 'the two sides are not left outside the box');
assert.match(html, /\.db3-lnbox \.db3-bcard\{[^}]*border:0;/, 'no box inside the box');
// owner 2026-12-12: Lines has a Last 24 months window between Last 52 weeks and Career; the field file carries its slices.
const lnc = new Function('LNF', grab('lnCutoff') + grab('lnPartition') + '\nreturn {lnCutoff, lnPartition};')({ l52Cutoff: '2026-01-01', l24Cutoff: '2025-01-01' });
assert.equal(lnc.lnCutoff(), '2026-01-01'); assert.equal(lnc.lnCutoff('l52'), '2026-01-01'); assert.equal(lnc.lnCutoff('l24'), '2025-01-01');
const lrows = [{ date: '2024-06-01' }, { date: '2025-06-01' }, { date: '2026-06-01' }];
assert.equal(lnc.lnPartition(lrows, 'All', 'l24').scoped.length, 2); assert.equal(lnc.lnPartition(lrows, 'All', 'l52').scoped.length, 1);
assert.equal(lnc.lnPartition(lrows, 'All', 'career').scoped.length, 3);
assert.match(html, /\[\['l52','Last 52 weeks'\],\['l24','Last 24 months'\],\['career','Career'\]\], state\.lnScope/);
const bsrc = readFileSync(new URL('../build-lines-field.js', import.meta.url), 'utf8');
assert.match(bsrc, /SCOPE = \['career', 'l24', 'l52'\]/); assert.match(bsrc, /l24Cutoff: cutoff24,/);
// owner 2026-12-12: as favourite a +handicap is not a bet anyone is offered (as underdog, a −handicap): the highlights and
// the section summary only pick from the lines that side can be bet on. Totals are always in.
const play = new Function(grab('db2LnIsL') + grab('db2LnMag') + grab('db2LnPlayable') + '\nreturn db2LnPlayable;')();
// measured on 3,016 Bet105 matches (12 Dec 2026): the other side's line is offered only near even money, up to 1.5
assert.equal(play('Games handicap', '+1.5', 'fav'), true); assert.equal(play('Games handicap', '+2', 'fav'), false);
assert.equal(play('Games handicap', '−1.5', 'dog'), true); assert.equal(play('Games handicap', '−2', 'dog'), false);
assert.equal(play('Set handicap', '+1.5', 'fav'), false, 'a set handicap +1.5 on a favourite is not a near-even line');
assert.equal(play('Games handicap', '+3', 'fav'), false); assert.equal(play('Games handicap', '−3', 'fav'), true);
assert.equal(play('Set handicap', '−1.5', 'dog'), false); assert.equal(play('Set handicap', '+1.5', 'dog'), true);
assert.equal(play('Total games', 'under 20.5', 'fav'), true); assert.equal(play('Games handicap', '+3', 'all'), true);
// owner 2026-12-12 ("Use 1 and 2"): a favourite always beats the field, so each line is measured against players at the
// same closing match price (idea 1), and one tile gives his record against the line that price implies (idea 2).
const pxf = new Function('state', 'DB2_LN_PXT', 'DB2_LN_OWN', 'lnHit', grab('db2LnBk') + grab('db2LnPxIdx') + grab('db2LnExp') + grab('db2LnOwn') + '\nreturn { db2LnBk, db2LnExp, db2LnOwn };');
const hitGm = (r, k, arg) => { const g = r.m + arg; return { hit: g > 0 ? true : g < 0 ? false : null }; };
const T = { bo3: { labels: ['−1.5', '−3.5'], t: Array.from({ length: 20 }, (_, b) => b === 15 ? [700, 500] : b === 10 ? [400, -1] : null) } };
const own = Array.from({ length: 20 }, (_, b) => b === 15 ? -4 : b === 10 ? -1 : 0);
const P = pxf({ lnFmt: 'bo3' }, T, own, hitGm);
assert.equal(P.db2LnBk({ p: 1.25, op: 4.2 }), 15, 'a 1.25 favourite sits in the 75-80% bucket (the margin taken out)');
assert.equal(P.db2LnBk({ p: 1.9, op: 1.9 }), 10); assert.equal(P.db2LnBk({ p: 1.01, op: 30 }), 19);
const rA = { m: 2 }, rB = { m: 5 }, rC = { m: 1 }, rD = { m: 9 }, rE = { m: 4 };
const px = new Map([[rA, { p: 1.25, op: 4.2 }], [rB, { p: 1.25, op: 4.2 }], [rC, { p: 1.9, op: 1.9 }], [rE, { p: 1.25, op: 4.2 }]]);
const e1 = P.db2LnExp([rA, rB, rC, rD], ['−1.5', 'gm', -1.5], px);
assert.equal(e1.n, 3, 'a match with no closing price is in no comparison'); assert.equal(e1.hit, 2);
assert.ok(Math.abs(e1.exp - (70 + 70 + 40) / 3) < 1e-9, 'expected = the mean cover of players at each match price');
const e2 = P.db2LnExp([rA, rB, rC], ['−3.5', 'gm', -3.5], px);
assert.equal(e2.n, 2, 'a price with too few comparison matches (-1 in the table) is left out'); assert.equal(e2.exp, 50);
assert.equal(P.db2LnExp([rD], ['−1.5', 'gm', -1.5], px), null); assert.equal(P.db2LnExp([rA], ['−9', 'gm', -9], px), null, 'a line the table does not carry');
assert.deepEqual(P.db2LnOwn([rA, rB, rC, rD, rE], px), { w: 1, l: 1, p: 2 }, '1.25 -> -4: 2 misses, 5 covers, 4 pushes; even money -> -1: a 1-game win pushes');
assert.equal(pxf({ lnFmt: 'bo5' }, T, own, hitGm).db2LnOwn([rA], px), null, 'the own line is measured on best of three only');
// the measured table itself: 20 price buckets, one figure per ladder line, and stronger favourites cover -1.5 more often
const LAD = new Function(html.slice(html.indexOf('  var LN_LADDERS = {'), html.indexOf('  var LN_GROUPS')) + '\nreturn LN_LADDERS;')();
const PXT = new Function(html.slice(html.indexOf('  var DB2_LN_PXT='), html.indexOf('  var DB2_LN_OWN=')) + '\nreturn DB2_LN_PXT;')();
for (const f of ['bo3', 'bo5']) {
  assert.deepEqual(PXT[f].labels, [].concat(...['Games handicap', 'Set handicap', 'Total games'].map(g => (LAD[f][g] || []).map(s => s[0]))), f + ': the table follows the ladders');
  assert.equal(PXT[f].t.length, 20); PXT[f].t.forEach(r => r && assert.equal(r.length, PXT[f].labels.length));
}
const i15 = PXT.bo3.labels.indexOf('−1.5 games'); assert.ok(PXT.bo3.t[16][i15] > PXT.bo3.t[11][i15] && PXT.bo3.t[11][i15] > PXT.bo3.t[5][i15]);
const OWN = new Function(html.slice(html.indexOf('  var DB2_LN_OWN='), html.indexOf('\n', html.indexOf('  var DB2_LN_OWN='))) + '\nreturn DB2_LN_OWN;')();
assert.equal(OWN.length, 20); assert.ok(OWN[15] < 0 && OWN[4] > 0 && OWN[15] === -OWN[4], 'the favourite gives what the underdog gets');
// the page says what it now compares with
assert.match(html, /<\/b><span>expected /);
assert.match(html, />Against his own line</);
assert.doesNotMatch(html, /'Most above the field'/); assert.doesNotMatch(html, /average edge on the field/);
// owner 2026-12-12 ("Agree"): two players side by side are measured against their own prices too; the shared Field column is gone
const cmp = grab('db2LnCompare');
// owner 2026-12-12 ("3 is good!", picked from five live versions): two or three players = a tile per player in the head
// (average edge, lines above his price), then one box per family in the one-player view's own parts; heads Cover · Edge on his price
assert.match(cmp, /'Above his price on '\+A\.up\+' of '\+A\.n\+' lines'/); assert.match(cmp, />average edge</);
assert.match(cmp, /:'Too few priced matches'\)/, 'a tile with no figure says so in three words, so the head stays low');
// owner 2026-12-12 ("+6.5 for a favourite shouldn't be there as a line"): as favourite / as underdog the comparison lists
// only the lines that side can be bet on (db2LnPlayable, the highlights' own rule), and the head's line count follows
assert.match(cmp, /\.filter\(function\(s\)\{ return db2LnPlayable\(f, s\[0\], state\.lnSide\); \}\)/);
// owner 2026-12-12 ("Agree"): the one-player view hides them too, and a side left with no line draws no card
assert.match(grab('db2LnPaint'), /\.filter\(function\(s\)\{ return db2LnPlayable\(f, s\[0\], state\.lnSide\); \}\)\.length/); assert.doesNotMatch(grab('db2LnPaint'), /cmp \? db2LnPlayable/);
assert.match(grab('db2LnSingle'), /\.filter\(function\(spec\)\{ return db2LnPlayable\(fam, spec\[0\], state\.lnSide\); \}\)\.map\(/);
assert.match(grab('db2LnSingle'), /if\(!rows\.length\) return;/);
// Ratings tidy (owner 2026-12-12, "refine, polish and clean"): the store's 9999 means "no ranking", so no "#9999" chip
// anywhere on the tab; the board's scope line drops the constant "all players" (the count already says it)
assert.match(html, /RAT=a\[0\]; \(RAT\.players\|\|\[\]\)\.forEach\(function\(p\)\{ if\(p\.rank>=9999\) p\.rank=null; \}\);/, 'rank 9999 is read as no ranking');
assert.doesNotMatch(grab('renderRatings'), /all players/);
// owner 2026-12-12 ("Agree"): a board lists 50 players, then "Show 50 more players" (the rest when fewer are left); the
// sort and the medians still run over the whole field; a board switch starts at 50 again
assert.match(html, /var DB2_RAT_PAGE=50;/);
for (const fn of ['db2RatOverview', 'db2RatBoard']) {
  assert.match(grab(fn), /rows\.slice\(0, db2RatShown\(\)\)\.forEach\(function\(o,i\)\{/, fn + ' paints one page of rows');
  assert.match(grab(fn), /db2RatMore\(sc, rows\.length\);/, fn + ' ends with the show-more button');
}
assert.match(grab('db2RatMore'), /'Show '\+Math\.min\(DB2_RAT_PAGE, left\)\+' more '\+\(left===1\?'player':'players'\)/);
assert.match(grab('db2RatMore'), /state\.ratShow=db2RatShown\(\)\+DB2_RAT_PAGE; render\(\);/);
assert.match(grab('renderRatings'), /state\.ratBoard=t\[0\]; state\.ratShow=0;/);
assert.match(html, /\.db3-lntiles:has\(> \.db3-lntile:nth-child\(3\)\)\{ flex-basis:680px; \}[^\n]*\n\s*\[data-db-root\] \.db3-lntiles:has\(> \.db3-lntile:nth-child\(3\) \.db2-lncmpp\)/, 'one player: three head tiles that cannot sit side by side (1024px) go under the name, never two over one; the comparison rule follows and wins');
assert.match(html, /\.db3-lntiles:has\(> \.db3-lntile:nth-child\(3\) \.db2-lncmpp\)\{ flex-basis:750px; \}/, 'three player tiles too narrow for a name (1280px) take their own row under the title, never two over one');
assert.match(grab('db2LnSingle'), /' of '\+rt\.length\+\(rt\.length===1\?' line':' lines'\)/, 'one line left reads "1 of 1 line"');
assert.match(html, /\.db3-lnbox \.db3-lnrow\{ flex:0 0 auto; \}/, 'a side with two lines keeps its rows together at the top, not spread over the taller side');
// owner 2026-12-12 ("add the small sample note on the tile"): under DB2_LN_FULL matches the tile says so, with the count
assert.match(cmp, /A\.mx<DB2_LN_FULL \? '<br>Small sample \\u00b7 '\+A\.mx\+\(A\.mx===1\?' match':' matches'\)/);
assert.match(cmp, /el\('div','db3-lnbox'\)/); assert.match(cmp, /el\('div','db3-brow db3-lnrow db3-lncmprow'\)/);
assert.match(cmp, /<span>Cover<\/span><span>Edge on his price<\/span>/); assert.match(cmp, /<span>expected '/);
assert.doesNotMatch(cmp, /'Rate'|'Vs his price'|db2-lncmprow|db2-lncmph/);
assert.doesNotMatch(html, /Preview only|lnCmpOpt|db2LnCompareOpt|db2-lncmprow|db2-lncmph2|db2-lncmpfam|db2-lncmprate/, 'the choosing switch and the old flat table are gone');
assert.match(html, /\.db3-lncmpc\{[^}]*border-left:1px solid var\(--db2-h6\)/, 'a hairline parts the players');
assert.doesNotMatch(cmp, /Vs field|'Field'|db2-lncmpf'/);
assert.match(cmp, /db2LnMetric\(p\.pool, s, p\.nm\)/); assert.doesNotMatch(html, /byField/);
assert.match(cmp, /expected '\+m\.field\.toFixed\(1\)\+'% at his prices/, 'the hover names what he was expected to cover');
// owner 2026-12-12 ("Just keep edge on his price"; replaces the same day's "maybe a toggle yeah"): the Lines bars, tiles
// and summaries show the edge only; the Cover rate switch and everything that fed it are gone
assert.doesNotMatch(html, /lnView|db3CoverLine|db3-lnview|Bars show|Highest cover|Lowest cover|average cover/);
assert.match(html, /\['Most above his price','Most below his price'\]/); assert.match(html, />average edge on his price</);
assert.match(grab('db2LnSingle'), /<span style="text-align:center">Edge on his price<\/span>/);
// tidy 2026-12-12: the one-player head no longer repeats the tab's name, so its scope line sits on one line at 1440px (measured in the preview)
assert.doesNotMatch(grab('db2LnPaint'), /'Line coverage \u00b7 '/); assert.match(html, /\.db3-lntile \.db2-caps\{ white-space:nowrap; \}/, 'a tile caption never breaks in two (it did beside 100.0%)');
// owner 2026-12-12 ("why when i go on sinner i only see dashes?"): the profile file can lack a rated player (146 of 284
// that day, Sinner among them); his match file is then found through the ratings list, which carries the same key
const keyFor = (profiles, roster) => new Function('ppRosterMap', 'ratRoster', grab('lnKeyForName') + '\nreturn lnKeyForName;')(() => profiles, () => roster);
assert.equal(keyFor({ 1980: { name: 'A. Zverev' } }, [{ name: 'J. Sinner', key: '2072' }])('J. Sinner'), '2072');
assert.equal(keyFor({ 1980: { name: 'A. Zverev' } }, [{ name: 'A. Zverev', key: '9' }])('A. Zverev'), '1980', 'the profile still decides when it has him');
assert.equal(keyFor({}, [{ name: 'J. Sinner' }])('J. Sinner'), null); assert.equal(keyFor({}, [])('Nobody'), null);
// owner 2026-12-12 ("Agree"): the page compares by price, so nothing reads the side / band field cuts any more:
// the data run no longer builds them and the page carries no reader for them. lines-field.json stays (the window dates).
const yml = readFileSync(new URL('../.github/workflows/pipeline.yml', import.meta.url), 'utf8');
assert.doesNotMatch(yml, /lines-field-cuts/); assert.match(yml, /node build-lines-field\.js/);
assert.doesNotMatch(html, /lines-field-cuts\.json|db2LnCutStats|db2LnCutTally|db2LnFieldOK/);
console.log('database polish: 147 checks passed');
