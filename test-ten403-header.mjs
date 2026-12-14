// TEN-403 part 1 (founder shell refresh, 2026-10-08) — the "35b" page header, ONE component (.sfh) on every page
// header card: Today's Matches / Results, Live, Trading Report, Dropping Odds, Series, Players, Tournaments, Database,
// News, and Head to Head on the .sfh--ctl variant (pickers + context strip under the row, sticky with its shadow). Values = the COMPUTED 35b header of the
// 2026-10-08 reference export at 1512 night (card 18x26, centred row, gap 28, radius 12; title Hanken 24/800 -0.015em
// lh 1.1; ONE 13px --text-soft sentence nowrap+ellipsis with an optional --text-label tail; NO caps line; stats gap 30,
// caps 10.5/700/0.10em over Plex Mono 15/700; clocks --text-soft; Today's Matches' first column = live dot + clock).
// Rules: .claude/rules/app-shell.md "Page header (35b, TEN-403)". Every check runs against mutants at the bottom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const read = f => fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8');
const DASH = read('bsp-consult-dashboard.html');
const JS = { trading: read('trading-report.js'), series: read('series.js'), drops: read('drops-page.js') };
const CSS = { series: read('series.css'), drops: read('drops-page.css') };

// the LAST rule whose selector list is exactly `sel` (the cascade winner among equal-specificity rules)
function rule(src, sel) {
  const css = [...src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n') || src;
  let out = null;
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');   // top-level rules only
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if (m[1].trim() === sel) out = m[2];
  return out;
}
function slice(src, name) {
  const at = src.indexOf(`function ${name}(`);
  if (at < 0) throw new Error(`function ${name} not found`);
  let depth = 0;
  for (let j = src.indexOf('{', at); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && !--depth) return src.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

// ── 1. the component's values ──────────────────────────────────────────────────────────────────────────────────
const WANT = {
  '.sfh': ['display:flex', 'align-items:center', 'justify-content:space-between', 'gap:28px', 'padding:18px 26px', 'border:0',
    'border-radius:12px', 'background:var(--card)', 'box-shadow:var(--top-light)'],
  '.sfh__text': ['flex:1 1 0', 'min-width:0', 'flex-direction:column', 'gap:5px'],
  '.sfh__title': ['margin:0', 'font-family:var(--font-words)', 'font-size:24px', 'font-weight:800', 'letter-spacing:-0.015em', 'line-height:1.1', 'color:var(--text)'],
  '.sfh__sub': ['margin:0', 'font-size:13px', 'font-weight:400', 'color:var(--text-soft)', 'white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis'],
  '.sfh__tail': ['color:var(--text-label)'],
  '.sfh__stats': ['display:flex', 'align-items:flex-end', 'gap:30px', 'flex:0 0 auto'],
  '.sfh__stat': ['flex-direction:column', 'align-items:center', 'gap:4px'],   // owner 2026-12-13: every page header centres its figures
  '.sfh__l': ['font-family:var(--font-words)', 'font-size:10.5px', 'font-weight:700', 'letter-spacing:0.10em', 'text-transform:uppercase', 'color:var(--text-label)'],
  '.sfh__v': ['font-family:var(--font-nums)', 'font-size:15px', 'font-weight:700', 'color:var(--text)'],
  '.sfh__v--soft': ['color:var(--text-soft)'],
  '.sfh__live': ['display:flex', 'align-items:center', 'gap:7px'],
  '.sfh__dot': ['width:7px', 'height:7px', 'border-radius:50%', 'background:var(--pos)'],
  // controls under the row (Head to Head pickers): 18x26x22, row margin-bottom 16
  '.sfh.sfh--ctl': ['display:block', 'padding:18px 26px 22px'],
  '.sfh--ctl > .sfh__row': ['display:flex', 'align-items:center', 'justify-content:space-between', 'gap:28px', 'margin:0 0 16px'],
};
function checkComponent(src) {
  for (const [sel, decls] of Object.entries(WANT)) {
    const body = rule(src, sel);
    if (body == null) return `no rule ${sel}`;
    const got = body.split(';').map(d => d.trim().replace(/\s*:\s*/, ':')).filter(Boolean);
    for (const d of decls) if (!got.includes(d)) return `${sel} lacks ${d} (has: ${got.join('; ')})`;
  }
  return null;
}

// ── 2. every page header card IS the component, with no caps line and no page-owned override ───────────────────
const STATIC = [   // [page, the header markup's opening, the title]
  ['matches', '<div class="sfh mx-titlerow">', "Today's Matches"],
  ['players', '<div class="sfh pgh-card">', 'Players'],
  ['tournaments', '<div class="sfh tourx-head">', 'Tournaments'],
  ['database', '<div class="sfh db-headcard" data-db="head">\n', 'Database'],   // the page mount (the two overlay mounts are one line)
  ['styles', '<div class="sfh ps-head">', 'Matchup grid'],   // TEN-408 step 9
  // Stennisfy Model left the shared header on 2026-11-16: its handoff (design_handoff_stennisfy_model) draws its own head.
  // Tennis News left it on 2026-11-19: its handoff (design_handoff_news_v2) draws its own header card with stat pills.
  // Dropping Odds left it on 2026-11-23: its handoff (design_handoff_dropping_odds_v2) draws its own header card.
  ['live', '<div class="sfh lv-head">', 'Live'],   // back on the shared header, founder 2026-11-26
];
function checkPages(dash, js, css) {
  for (const [page, open, title] of STATIC) {
    const at = dash.indexOf(open);
    if (at < 0) return `${page}: header is not the 35b .sfh card`;
    const head = dash.slice(at, at + 900);
    if (!new RegExp(`<h1 class="sfh__title[^"]*">${title.replace(/'/g, "'")}</h1>`).test(head)) return `${page}: title is not .sfh__title "${title}"`;
    if (!/<p class="sfh__sub"/.test(head)) return `${page}: no one-line .sfh__sub sentence`;
  }
  // the two embedded Database mounts (ROI overlays) carry the same header — the Tournaments one lives in
  // tournaments-overview.js since the 2026-11-15 rebuild
  if (((dash + read('tournaments-overview.js')).match(/<div class="sfh db-headcard" data-db="head"><div class="sfh__text"><h1 class="sfh__title">Database<\/h1><p class="sfh__sub" data-db="subtitle"><\/p><\/div><div class="sfh__stats" data-db="fresh"><\/div><\/div>/g) || []).length !== 2)
    return 'database: an embedded mount is not the 35b header';
  const jsHeads = { trading: /'<div class="sfh tr-hdr">' \+\s*'<div class="sfh__text">' \+\s*'<h1 class="sfh__title">Trading Report<\/h1>' \+\s*'<p class="sfh__sub">/,
    series: /'<div class="sfh sr-head">' \+\s*'<div class="sfh__text"><h1 class="sfh__title">Series<\/h1><p class="sfh__sub">'/
  };
  // Dropping Odds (final design, 2026-11-27): its own header card, the locked file's (title 22/800, one grey sentence, Drops · Biggest · Updated)
  if (!/<h1 style="margin:0; font-size:22px; font-weight:800; letter-spacing:-0\.015em; line-height:1\.1;">\$\{E\(v\.tabName\)\}<\/h1>/.test(js.drops)) return 'drops: header is not the final design head';
  for (const [k, re] of Object.entries(jsHeads)) if (!re.test(js[k])) return `${k}: header is not the 35b .sfh card`;
  // no caps label line above any title (the old headers' "ATP TOUR · …" eyebrows)
  // (founder 2026-12-09: Players carries "· ATP tour · this week's draws" as the grey tail of its one line — allowed there only)
  if (/pgh-eyebrow|tourx-headcap|db-headcap|(?<!<span class="sfh__tail">· )ATP tour · this week's draws|ATP tour · Season calendar|ATP tour · closing-line archive/.test(dash))
    return 'a caps line above a header title came back';
  // no page-owned rule restyling the header (the 29px / 22x26 / 13.5px copies are gone)
  const OLD = [/\[data-page="matches"\] \.mx-titlerow\{[^}]*padding/, /\[data-page="matches"\] \.mx-h1\{[^}]*font-size/, /\.pgh-card\{/, /\.pgh-title\{/,
    /#tourListView \.tourx-head h1\{/, /\.db-headcard\{/, /\.db-headcard h1\{/, /\[data-page="trading"\] \.tr-hdr\{/, /\[data-page="trading"\] \.tr-hdr-title\{/,
    /\[data-page="news"\] \.news-head h1\{/, /font-size:29px;font-weight:800;letter-spacing:-0\.015em;line-height:1\.1;">Live/];
  for (const re of OLD) if (re.test(dash)) return 'a page-owned header rule is back: ' + re;
  if (/\.sr-head \{|\.sr-h1 \{/.test(css.series)) return 'series.css restyles the header';
  return null;
}

// ── 2b. Head to Head: rebuilt on its own design handoff (design_handoff_head_to_head, founder 2026-11-16, "pixel for
//      pixel") — it no longer draws the 35b .sfh card: the design's page head (title 29/800, one sentence 13.5 soft, the
//      coverage line on the "?"), no caps line above the title, then the sticky picker card (top 0, the design's sticky
//      shadow) with the pickers and the context strip inside it. Rendered by the shipped module (tools/h2h-test-harness.js).
const HX = createRequire(import.meta.url)(new URL('./tools/h2h-test-harness.js', import.meta.url).pathname);
function checkH2H(dash) {
  const h = HX.load({ html: dash });
  const cov = /coverageLine: '([^']*)'/.exec(dash);
  // TEN-403 R1 nit (founder 2026-10-09): "a dash means not covered"
  if (!cov || cov[1] !== 'a dash means not covered') return 'h2h: the coverage line reads ' + JSON.stringify(cov && cov[1]);
  const v = { coverageLine: cov[1], aPicked: false, bPicked: false, aSearching: true, bSearching: true, aListOpen: false, bListOpen: false, aQuery: '', bQuery: '',
    a: {}, b: {}, ctxShow: true, nav: [{ id: 'h2h-model', label: 'Model' }],
    showEmpty: false, showLoading: false, showBody: false };
  const pg = h.call(h.pageHTML, v);
  const head = pg.slice(0, pg.indexOf('class="x-stick"'));
  // the design's header card (CHANGES 2026-11-18 §2): title 24/800 over one 13px grey sentence, inside the card
  const m = /<div class="x-hcard" style="[^"]*background:var\(--h2h-card\);[^"]*border-radius:12px; padding:18px 26px;">[\s\S]*?<h1 style="margin:0; font-size:24px; font-weight:800; letter-spacing:-0\.015em; line-height:1\.15;">Head to Head<\/h1><span class="x-help"[^>]*>\?<\/span><\/div>\s*<div style="font-size:13px; color:var\(--h2h-grey\); text-wrap:pretty;">([^<]+)<\/div>/.exec(head);
  if (!m) return 'h2h: the page head is not the design\'s (the header card: title 24/800 over one 13px grey sentence)';
  if (m[1].trim().length > 120 || (m[1].match(/[.!?](\s|$)/g) || []).length > 1) return 'h2h: header copy is longer than one sentence';
  if (!new RegExp(`<span class="x-help" title="${cov[1]}"`).test(head)) return 'h2h: the coverage line is not on the head\'s "?"';
  if (/text-transform:uppercase/.test(head.slice(0, head.indexOf('<h1'))) || /h2h-cap h2h-eyebrow|H2H_EYEBROW/.test(dash)) return 'h2h: a caps line above the title came back';
  const bar = pg.slice(pg.indexOf('class="x-stick"'));
  if (!/^class="x-stick" style="position:sticky; top:0; z-index:30;/.test(bar)) return 'h2h: the picker is not sticky at the top';
  if (!/<div id="h2h-sticky" style="[^"]*box-shadow:var\(--h2h-shadow-sticky\);">/.test(bar)) return 'h2h: the sticky shadow is gone';
  const card = bar.slice(bar.indexOf('id="h2h-sticky"'));
  if (!/class="x-pick"/.test(card) || !/data-h2h-jump="h2h-model"/.test(card) ) return 'h2h: the pickers / section nav left the sticky card';
  // round 7 (final design 2026-11-26): no page-level filters in the sticky card
  if (/>Surface<|>Best of 3</.test(card)) return 'h2h: a page-level filter came back in the sticky card';
  if (/class="sfh/.test(pg)) return 'h2h: the 35b card is back on a page that draws its own design head';
  return null;
}

// ── 3. ONE line per header: the reference's own Today's Matches line is two short sentences on one line, so the rule is
//      the line, not the full stop — every header's copy stays at or under 120 characters (Trading's 119 is the
//      longest; Series' TEN-194 paragraph was trimmed to get there; Drops' TEN-427 sentence is 104 with "Biggest drops first."). ──
function checkOneSentence(dash, js) {
  const subs = [...dash.matchAll(/<p class="sfh__sub"[^>]*>(?:<span class="[^"]*">)?([^<]+)</g)].map(m => m[1].trim());
  const series = (/var SUBTITLE = '([^']+)'/.exec(js.series) || [])[1];
  const trading = (/<p class="sfh__sub">([^<]+)(?:<span class="sfh__tail">[^<]*<\/span>)?<\/p>/.exec(js.trading) || [])[1];   // TEN-421: grey tail allowed
  const all = subs.concat([series, trading]);   // Dropping Odds v2 left .sfh (its design head, 2026-11-23)
  if (all.some(s => !s)) return 'a header sentence could not be read: ' + JSON.stringify(all);
  // Exception (founder, TEN-408 fix 4, 2026-10-09): Playing Styles carries the reference's full two-sentence line (128
  // characters; it fits one line at 1512).
  // Exception (founder ticket TEN-427 step 14, 2026-10-10): Series carries the ticket's sentence verbatim (128
  // characters; it fits one line at 1512 beside the four stats).
  const LONG_OK = ['Row beats column: the figure is the edge vs an even 50% split, the raw win rate sits beneath. Hover to isolate a row and column.',
    'Current streaks for players scheduled today and tomorrow, each with the pool it was drawn from and the date of its latest match.'];
  for (const s of all) if ((s.length > 120 && !LONG_OK.includes(s)) || (s.match(/[.!?](\s|$)/g) || []).length > 2) return 'header copy is longer than one line: ' + s;
  return null;
}

// ── 4. Today's Matches: the live column (dot + clock, mono soft) and the Completed tail ─────────────────────────
function liveHtml(src) {
  const body = `const escapeHtml = s => String(s); const headerClockFmt = d => d.toISOString().slice(11, 19); const dataLoadedAt = new Date('2026-10-08T09:00:00Z');
    const mxOddsAgeBound = () => B;\n${slice(src, 'mxHeaderStatusHtml')}\nreturn mxHeaderStatusHtml();`;
  return B => new Function('B', body)(B);
}
function checkLive(src) {
  const run = liveHtml(src);
  for (const [B, label] of [[{ oldest: Date.parse('2026-10-08T08:45:12Z'), dated: 3, undated: 0, shown: 3 }, 'Live · oldest odds'],
    [{ oldest: null, dated: 0, undated: 2, shown: 2 }, 'Live · loaded']]) {
    const h = run(B);
    const m = /^<span class="sfh__l mx-live-txt"[^>]*>([^<]+)<\/span><span class="sfh__v sfh__v--soft sfh__live"><span class="sfh__dot" aria-hidden="true"><\/span><span class="mx-clock"[^>]*>(\d\d:\d\d:\d\d)<\/span><\/span>$/.exec(h);
    if (!m) return 'the live column is not caps label over dot + soft mono clock: ' + h;
    if (m[1] !== label) return `label "${m[1]}" want "${label}" (ruling A wording kept)`;
  }
  // markup: the live column is the FIRST column of the stats row, before the four board stats
  if (!/<div class="sfh__stats sfh__stats--c">\s*<div class="sfh__stat mx-datastatus" id="dataStatus">[\s\S]*?<\/div>\s*<div class="mx-hstats" id="mxHeaderStats"/.test(src)) return 'live column is not first in the stats row';
  if (!/\[data-page="matches"\] \.mx-hstats\{ display:contents; \}/.test(src)) return 'the four stats are not in the same row';
  // Completed: no live column; "Settled · <date>" + the zone ride in the grey sentence tail; Upcoming tail = the zone
  const chrome = slice(src, 'updateMatchesHeaderChrome');
  // CHANGES_2026-11-11 A1 / C1: no tail at all — the zone is the short offset after the date bar's ›, both views
  if (!/mxPaintTzLabel\(\);/.test(chrome)) return 'the zone label is not painted with the chrome';
  if (/id="tzLine"|Settled · \$\{settledDateLabel/.test(src)) return 'a sentence tail is back';
  if (!/id="dayTabsRight"[^>]*>›<\/button>\s*<span class="mx-tzlabel" id="mxTzLabel"><\/span>/.test(src)) return 'the zone label is not right after the ›';
  if (!/\.sfh__stats--c \.sfh__stat\{ align-items:center; \}/.test(src)) return 'A3: values are not centred under their labels';
  if (!/if \(completed\)\{\n[^\n]*\n\s*ds\.style\.display = 'none';/.test(chrome)) return 'Completed still shows the live column';
  return null;
}

test('the 35b component: card, title, one-line sentence, stats, live dot, controls-under variant', () => assert.equal(checkComponent(DASH), null));
test('every page header card is the component; no caps line; no page-owned header rule left', () => assert.equal(checkPages(DASH, JS, CSS), null));
test('Head to Head (rebuilt on its design): the design head (29/800, one sentence, coverage on the "?"), no caps line, the sticky picker card with its shadow', () => assert.equal(checkH2H(DASH), null));
test('one line per header (trimmed copy, at most 120 characters)', () => assert.equal(checkOneSentence(DASH, JS), null));
test("Today's Matches: live column first (dot + soft mono clock), Completed puts Settled in the tail", () => assert.equal(checkLive(DASH), null));

test('CONTROL: each check goes red on its mutant', () => {
  const m = (src, a, b) => { assert.equal(src.split(a).length, 2, 'mutant anchor not found exactly once: ' + a.slice(0, 70)); return src.replace(a, b); };
  const red = f => { try { return f() !== null; } catch (e) { return true; } };
  // component values
  assert.ok(red(() => checkComponent(m(DASH, 'gap:28px; padding:18px 26px; margin:0; border:0;', 'gap:28px; padding:22px 26px; margin:0; border:0;'))), 'old 22x26 padding');
  assert.ok(red(() => checkComponent(m(DASH, 'font-size:24px; font-weight:800; letter-spacing:-0.015em;', 'font-size:29px; font-weight:800; letter-spacing:-0.015em;'))), '29px title');
  assert.ok(red(() => checkComponent(m(DASH, 'color:var(--text-soft);\n    white-space:nowrap;', 'color:var(--text-soft);\n    white-space:normal;'))), 'sentence wraps');
  assert.ok(red(() => checkComponent(m(DASH, '.sfh__stats{ display:flex; align-items:flex-end; gap:30px;', '.sfh__stats{ display:flex; align-items:flex-end; gap:34px;'))), 'stats gap 34');
  assert.ok(red(() => checkComponent(m(DASH, 'font-family:var(--font-nums); font-size:15px; font-weight:700;', 'font-family:var(--font-nums); font-size:17px; font-weight:700;'))), 'value 17px');
  assert.ok(red(() => checkComponent(m(DASH, '.sfh--ctl > .sfh__row{ display:flex; align-items:center; justify-content:space-between; gap:28px; margin:0 0 16px; }', '.sfh--ctl > .sfh__row{ display:flex; align-items:center; justify-content:space-between; gap:28px; margin:0 0 12px; }'))), 'H2H row gap');
  // pages
  assert.ok(red(() => checkPages(m(DASH, '<h1 class="sfh__title">Players</h1>', '<div class="pgh-eyebrow">ATP tour · this week\'s draws</div><h1 class="sfh__title">Players</h1>'), JS, CSS)), 'caps line back');
  assert.ok(red(() => checkPages(m(DASH, '<div class="sfh db-headcard" data-db="head">\n', '<div class="db-headcard" data-db="head">\n'), JS, CSS)), 'database off the component');
  assert.ok(red(() => checkPages(DASH, { ...JS, series: m(JS.series, "'<div class=\"sfh sr-head\">'", "'<div class=\"sr-head\">'") }, CSS)), 'series off the component');
  assert.ok(red(() => checkPages(m(DASH, '#tourListView .tourx-head{ margin-bottom:16px; }', '#tourListView .tourx-head h1{ font-size:29px; }'), JS, CSS)), 'page-owned title rule');
  assert.ok(red(() => checkPages(DASH, { ...JS, drops: m(JS.drops, '<h1 style="margin:0; font-size:22px;', '<h1 class="sfh__title" style="margin:0; font-size:22px;') }, CSS)), 'drops off its final design head');
  // head to head (the rebuilt design head + sticky picker)
  assert.ok(red(() => checkH2H(m(DASH, '<h1 style="margin:0; font-size:24px; font-weight:800;', '<h1 style="margin:0; font-size:29px; font-weight:800;'))), 'h2h title off the design');
  assert.ok(red(() => checkH2H(m(DASH, "coverageLine: 'a dash means not covered'", "coverageLine: 'Data honesty · em dash means not covered'"))), 'h2h old coverage line back');
  assert.ok(red(() => checkH2H(m(DASH, '          <h1 style="margin:0; font-size:24px;', '          <div style="font-size:10.5px; text-transform:uppercase;">ATP tour · all-level head to head</div><h1 style="margin:0; font-size:24px;'))), 'h2h caps line back');
  assert.ok(red(() => checkH2H(m(DASH, '<div class="x-stick" style="position:sticky; top:0;', '<div class="x-stick" style="position:relative; top:0;'))), 'h2h picker not sticky');
  assert.ok(red(() => checkH2H(m(DASH, 'padding:16px 18px; box-shadow:var(--h2h-shadow-sticky);">', 'padding:16px 18px;">'))), 'h2h sticky shadow gone');
  assert.ok(red(() => checkH2H(m(DASH, '        ${xHelp(v.coverageLine)}\n      </div>\n      </div>\n      ${selectorBar(v)}', '      </div>\n      </div>\n      ${selectorBar(v)}'))), 'h2h coverage "?" dropped');
  // one sentence
  assert.ok(red(() => checkOneSentence(DASH, { ...JS, series: m(JS.series, "'Current streaks for players scheduled today and tomorrow, each with the pool it was drawn from and the date of its latest match.'", "'Current streaks for players scheduled today and tomorrow — runs of wins or losses against a playing style, on a surface, straight across all competitions.'") })), 'the old paragraph');
  // live column
  assert.ok(red(() => checkLive(m(DASH, '<span class="sfh__dot" aria-hidden="true"></span><span class="mx-clock" title="${escapeHtml(detail)}">', '<span class="mx-clock" title="${escapeHtml(detail)}">'))), 'no dot');
  assert.ok(red(() => checkLive(m(DASH, "      ds.style.display = 'none';\n      ds.classList.add('settled');", "      ds.style.display = '';\n      ds.classList.add('settled');"))), 'Completed live column');
  assert.ok(red(() => checkLive(m(DASH, '[data-page="matches"] .mx-hstats{ display:contents; }', '[data-page="matches"] .mx-hstats{ display:flex; gap:34px; }'))), 'stats in their own row');
});
