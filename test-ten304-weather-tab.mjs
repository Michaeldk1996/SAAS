// TEN-304 Wave B · Match analysis → Weather tab, on the 2026-11-23 rebuild: executes the PAGE's renderer — maWeatherV2
// (match-analysis-v2.js) over the page's own data layer (wxModel, WX_CONFIG, WX_COPY sliced from bsp-consult-dashboard.html),
// tools/ma2-weather-vm.mjs — no rule is re-implemented here. Each test names the mutation that makes it fail;
// tools/test-ten304-mutants.js runs them (a mutant is caught when a test that passes on the shipped code goes red).
// Rules: .claude/rules/modal-weather.md. Checks that fail on the shipped code are renderer gaps (named in the test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildTips, buildCache, buildReport, makeFile, HTML } from './tools/ten304-weather-harness.mjs';
import { build, V2, card, boxes, days, day, dayOf, chip, scope, textOf, txt } from './tools/ma2-weather-vm.mjs';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
// TEN-376: the modal's token file (match-analysis-tokens.css) is gone — every colour resolves through tokens.css (Night).
const FOUNDATION_CSS = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const NIGHT_TOKENS = (() => {
  const T = {};
  for (const b of FOUNDATION_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/day/.test(b[1])) continue;                               // Night = :root / [data-theme="night"]
    for (const m of b[2].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) T[m[1]] = m[2].trim();
  }
  return T;
})();
function resolveToken(value, depth = 0) {                         // var() chains + color-mix(…, transparent) → #RRGGBB / RGBA(r,g,b,a)
  if (depth > 20) throw new Error('var() cycle at ' + value);
  const rgba = v => { const s = String(v).replace(/\s+/g, '').toUpperCase(); let m = /^#([0-9A-F]{6})$/.exec(s);
    if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
    m = /^RGBA?\(([\d.]+),([\d.]+),([\d.]+)(?:,([\d.]+))?\)$/.exec(s); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null; };
  const fmt = c => c[3] === 1 ? '#' + c.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase() : `RGBA(${c[0]},${c[1]},${c[2]},${+c[3].toFixed(4)})`;
  let v = String(value).trim().replace(/var\(--([\w-]+)\)/g, (_, n) => {
    if (!(n in NIGHT_TOKENS)) throw new Error(`--${n} is not set by tokens.css`);
    return resolveToken(NIGHT_TOKENS[n], depth + 1);
  });
  v = v.replace(/color-mix\(in srgb,\s*([^%]+?)\s+([\d.]+)%\s*,\s*transparent\)/g, (all, c, p) => {
    const x = rgba(c); if (!x) throw new Error('color-mix of a non-colour: ' + all); return fmt([x[0], x[1], x[2], x[3] * p / 100]); });
  const c = rgba(v); return c ? fmt(c) : v;
}
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// build-weather.js itself (the mutant runner points TEN304_BW at a mutated copy)
const BW = createRequire(import.meta.url)(process.env.TEN304_BW || './build-weather.js');

const NOW = Date.parse('2026-09-27T04:00:00Z');                       // 12:00 in Chengdu
const FETCHED = '2026-09-27T02:00:00Z';                               // 2 h old
const ENTRY = { key: 'Chengdu', indoor: false, file: 'weather/chengdu.json' };
// Mannarino v Shapovalov: 10:00 Berlin (CEST) = 08:00Z = 16:00 Chengdu.
const M = { tour: 'ATP Chengdu', date: '2026-09-27', time: '10:00', surface: 'Hard',
            courtSpeed: { abstractSpeed: 1.17, category: 'Fast' } };
const M0 = M;
const file = (hour, extra = {}) => makeFile(Object.assign({ from: '2026-09-25', fetchedAt: FETCHED, hour }, extra));
const render = (f, opts = {}, m = M, entry = ENTRY, now = NOW) => build(opts).buildWeatherSection(m, entry, f, now);

// ---- reading the rebuilt tab (tools/ma2-weather-vm.mjs) ----
const matchBoxes = h => boxes(card(h, 'match'));
const fac = (h, name) => matchBoxes(h).find(b => b.name === name);
const leads = h => matchBoxes(h).filter(b => b.lead && b.name !== 'Court speed');
const pace = h => fac(h, 'Court speed');
const badge = h => days(h).map(day).map(x => x.tag).find(t => /^Match /.test(t || '')) || null;
const banner = h => h.includes(build().WX_COPY.banner);
const mscope = h => scope(card(h, 'match'));
const openDay = (f, date, opts = {}, m = M, entry = ENTRY, now = NOW) => {
  const i = days(build(opts).buildWeatherSection(m, entry, f, now)).findIndex(d => d.includes(`data-date="${date}"`));
  assert.ok(i >= 0, date + ' is on the strip');
  return build(Object.assign({}, opts, { sel: i })).buildWeatherSection(m, entry, f, now);
};
const dayBox = (h, name) => boxes(card(h, 'day')).find(b => b.name === name);

// Mutation: drop the `v == null → 'u'` branch in wxSev (a null reads as calm) or let a 'u' factor lead.
test('a factor with a null headline value renders "—", is UNAVAILABLE, and is never the lead', () => {
  const f = file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: null, wind: 30, feels: 36 } : {});
  const html = render(f);
  assert.equal(leads(html).length, 1);
  assert.equal(chip(html), 'Heat is the main factor');
  assert.equal(leads(html)[0].name, 'Heat', 'heat (a real CONCERN value) leads, not the missing wind');
  const wind = fac(html, 'Wind');
  assert.ok(wind, 'wind box rendered');
  assert.equal(wind.fig, '—');
  assert.equal(wind.stat, 'Unavailable');
  assert.ok(!matchBoxes(html).some(b => b.fig === '0'), 'a missing gust never shows as 0');
  // gusts missing and nothing else hot → no lead at all, never "no concern" from a partial read
  const h2 = render(file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: null } : {}));
  assert.equal(leads(h2).length, 0);
  assert.notEqual(chip(h2), 'No weather concern');
});

// Mutation: remove the `if (vm.indoor) return wrap(<indoor panel>)` early return.
test('indoor flag true → only the indoor panel renders (no strip, no tiles)', () => {
  const html = render(null, {}, M, { key: 'Basel', indoor: true, file: null });
  assert.match(html, /Indoor event, weather is not a factor/);
  assert.equal(card(html, 'match') + card(html, 'week'), '');
  assert.equal(days(html).length + boxes(html).length, 0);
});

// Mutation: raise/ignore staleHours.unavailable, or print "—" instead of the real stamp.
test('a forecast older than the cut-off → unavailable, with the real last-update time in the freshness line', () => {
  const html = render(file(() => ({}), { fetchedAt: '2026-09-26T00:00:00Z' }));     // 28 h old
  assert.ok(banner(html));
  const s = mscope(html);
  assert.match(s, /last successful update Sep 26, 08:00/, s);                           // 00:00Z = 08:00 venue time
  assert.ok(!s.includes('update —'));
  assert.match(s, /· Open-Meteo$/, 'the real provider is named');
  assert.ok(days(html).map(day).every(d => d.hi === '—'));
  assert.ok(matchBoxes(html).every(b => b.fig === '—'), 'every figure dashed, the court speed too (as the old pace value)');
  assert.ok(!banner(render(file(() => ({})))), 'control: 2 h old is not unavailable');
});

// Mutation: badge in the viewer zone; header formatted in UTC. The renderer runs in a child process
// whose REAL process zone is set with TZ (no zone preference: newsTz() is undefined, as on the page).
test('Chengdu match viewed with TZ=Asia/Shanghai vs TZ=UTC: badge (venue time) and header (viewer time) are one instant', () => {
  const vmUrl = new URL('./tools/ma2-weather-vm.mjs', import.meta.url).href, hUrl = new URL('./tools/ten304-weather-harness.mjs', import.meta.url).href;
  const child = `import { build, days, day, card, scope } from ${JSON.stringify(vmUrl)}; import { makeFile } from ${JSON.stringify(hUrl)};
    const M = ${JSON.stringify(M)}, ENTRY = ${JSON.stringify(ENTRY)};
    const R = build({});
    const f = makeFile({ from: '2026-09-25', fetchedAt: ${JSON.stringify(FETCHED)} });
    const html = R.buildWeatherSection(M, ENTRY, f, ${NOW});
    console.log(JSON.stringify({ header: R.aContextLine(M, 'Quarter-finals'), badge: days(html).map(day).map(x => x.tag).find(t => /^Match /.test(t)),
      athead: scope(card(html, 'match')), start: R.cardStartMs(M) }));`;
  const out = {};
  for (const tz of ['Asia/Shanghai', 'UTC']) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', child], { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    out[tz] = JSON.parse(r.stdout.trim().split('\n').pop());
  }
  assert.equal(out['Asia/Shanghai'].header, 'Chengdu · Quarter-finals · 16:00');
  assert.equal(out['UTC'].header, 'Chengdu · Quarter-finals · 08:00');
  for (const tz of ['Asia/Shanghai', 'UTC']) {
    assert.equal(out[tz].badge, 'Match 16:00', tz);
    assert.match(out[tz].athead, /^Sun Sep 27 · 16:00(?: · |$)/, tz);
    assert.equal(out[tz].start, Date.parse('2026-09-27T08:00:00Z'), tz);
  }
  const hm = s => s.slice(-5), at = (hhmm, offH) => Date.parse('2026-09-27T' + hhmm + ':00Z') - offH * 3600e3;
  assert.equal(at(hm(out['UTC'].header), 0), at(hm(out['UTC'].badge), 8));
  assert.equal(at(hm(out['Asia/Shanghai'].header), 8), at(hm(out['Asia/Shanghai'].badge), 8));
});

// Mutation: build the badge from m.time as a wall clock, or format it in the viewer's zone.
test('the MATCH badge is the header\'s instant in venue time, for viewers in other zones', () => {
  for (const [viewerTz, headerTime] of [['UTC', '08:00'], ['Asia/Shanghai', '16:00'], ['America/New_York', '04:00']]) {
    const R = build({ viewerTz });
    assert.equal(R.aContextLine(M, 'Quarter-finals'), 'Chengdu · Quarter-finals · ' + headerTime, viewerTz);
    assert.equal(badge(R.buildWeatherSection(M, ENTRY, file(() => ({})), NOW)), 'Match 16:00', viewerTz);
    assert.equal(R.cardStartMs(M), Date.parse('2026-09-27T08:00:00Z'));
  }
  assert.equal(build({ viewerTz: 'UTC' }).aContextLine(Object.assign({}, M, { date: '2026-10-26' }), 'R1'), 'Chengdu · R1 · 09:00');
});

// Founder Q21 (2026-09-30): the heat flag is the file's words ("Heat — high") at the EXISTING feels-like severities.
// Mutation: WX_COPY.flag.heat back to "Feels like {v}°".
test('Q21: the heat flag reads "Heat — high" at watch and at concern, at the WX_CONFIG cut-offs', () => {
  const T = build().WX_COPY.flag.heat, cut = build().WX_CONFIG.thresholds.feels;
  assert.deepEqual([cut.watch, cut.concern], [30, 35], 'no threshold change (D8 still open)');
  assert.deepEqual(T, { a: 'Heat — high', r: 'Heat — high' });
  const at = feels => dayOf(render(file((d, h) => d === '2026-09-28' && h === 14 ? { feels } : {})), '2026-09-28');
  assert.equal(day(at(31)).reason, 'Heat — high');
  assert.equal(day(at(36)).reason, 'Heat — high');
  assert.equal(day(at(29)).reason, 'No concern', 'below the watch cut-off no flag');
  assert.ok(!/Feels like \d/.test(at(31) + at(36)), 'never the old "Feels like {v}°" flag');
});

// Mutation: widen WX_CONFIG.window to 0–23 (or drop the window filter in wxModel).
test('an hourly value outside 10:00–23:00 does not flag the day card', () => {
  assert.equal(day(dayOf(render(file((d, h) => d === '2026-09-28' && h === 3 ? { gusts: 60, rainChance: 95, feels: 40 } : {})), '2026-09-28')).reason, 'No concern');
  assert.equal(day(dayOf(render(file((d, h) => d === '2026-09-28' && h === 12 ? { gusts: 60 } : {})), '2026-09-28')).reason, 'Gusts 60 km/h', 'control: inside the window flags');
});

// Mutation: hard-code a cut-off in wxSev instead of reading WX_CONFIG.thresholds.
test('thresholds come from config: changing one flips severity in the render', () => {
  const f = file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: 20 } : {});
  assert.equal(leads(render(f)).length, 0, 'gusts 20 < placeholder watch 25');
  const R = build({ over: { WX_CONFIG: `{ thresholds: { gusts: { watch: 15, concern: 18 }, feels: { watch: 30, concern: 35 }, rain: { watch: 30, concern: 60 } },
    window: { fromHour: 10, toHour: 23 }, staleHours: { amber: 6, unavailable: 24 }, stripDays: 7, lowConfFromOffset: 3 }` } });
  const L = leads(R.buildWeatherSection(M, ENTRY, f, NOW));
  assert.equal(L.length, 1); assert.equal(L[0].name, 'Wind'); assert.equal(L[0].stat, 'Concern');
});

// Dropped: the no-time verdict sentence ("Match time not set — no hourly forecast yet.") — the 2026-11-23 design replaces
// the verdict line with the head chip; the TBC badge / head / dashes rule below still holds.
test('missing match time → badge "MATCH · TBC", header "… · time TBC", dashed tiles', () => {
  const html = render(file(() => ({})), {}, Object.assign({}, M, { time: null }));
  assert.equal(badge(html), 'Match time TBC');
  assert.match(mscope(html), /^Sun Sep 27 · time TBC(?: · |$)/);
  assert.ok(matchBoxes(html).filter(b => b.name !== 'Court speed').every(b => b.fig === '—'));
});

test('court speed missing → pace tile "—", blank status, no effect text, no empty number in copy', () => {
  const html = render(file(() => ({})), {}, Object.assign({}, M, { courtSpeed: null }));
  const p = pace(html);
  assert.equal(p.fig, '—'); assert.equal(p.stat, '');
  // owner 2026-12-06 (Weather tab tidy-up): a box with no effect sentence draws no effect line and no rule under its figure
  assert.equal(p.effect, null); assert.ok(!/border-top/.test(p.html), 'no rule under the figure');
  assert.match(fac(html, 'Wind').html, /<span style="flex:1; padding-top:14px; border-top:1px solid [^;]+;[^"]*">[^<]+<\/span><\/div>$/, 'control: a box with an effect sentence keeps its rule');
  assert.ok(!/\(\)|usual  |speed is  /.test(textOf(html)));
});

test('the test-only ?wxForce=unavailable param forces the unavailable state; nothing else does', () => {
  const f = file(() => ({}));
  assert.ok(banner(build({ search: '?wxForce=unavailable' }).buildWeatherSection(M, ENTRY, f, NOW)));
  assert.ok(!banner(build({ search: '?wxForce=1' }).buildWeatherSection(M, ENTRY, f, NOW)));
});

// Mutation: a <script src> to the pixel fixture/harness in the dashboard, or a cp of tools/ into _site.
test('the test-only pixel fixture never ships: not referenced by the dashboard, not in the deploy allowlist', async () => {
  const { readFileSync } = await import('node:fs');
  const root = new URL('./', import.meta.url);
  const page = readFileSync(new URL('bsp-consult-dashboard.html', root), 'utf8');
  for (const s of ['ten304-weather-fixture', 'ten304-weather-harness', 'ma2-weather-vm', '__wxDiff', '__wxCol']) assert.ok(!page.includes(s), s);
  const yml = readFileSync(new URL('.github/workflows/pipeline.yml', root), 'utf8');
  const assemble = yml.slice(yml.indexOf('name: Assemble site'));
  const copies = assemble.split('\n').filter(l => /^\s*(cp|rsync)\s/.test(l));
  assert.ok(copies.length > 10, 'the assemble step was found');
  assert.ok(!copies.some(l => /tools|ten304-weather-f/.test(l)), copies.filter(l => /tools/.test(l)).join('\n'));
  assert.ok(copies.some(l => /cp weather-index\.json _site\//.test(l)), 'weather-index.json copied');
  assert.ok(copies.some(l => /cp -r weather _site\//.test(l)), 'weather/ copied');
});

// Mutation: the shared delay changed (250 → 0), the focusin listener dropped, or a second tooltip component. TEN-303's REAL
// initAOddsTips / aOddsTipShow (sliced from the page) run with a fake DOM and clock.
test('the ONE shared tooltip: 250 ms delay, hover and keyboard focus, no second component', () => {
  assert.ok(!/data-sftip|\bsfTip|SF_TIP/.test(HTML + V2), 'no second tooltip component on the page');
  const a = { 'data-aotip': '<b>Max gusts 40 km/h</b>', tabindex: '0' };
  for (const type of ['focusin', 'mouseover']) {
    const T = buildTips(); T.api.initAOddsTips();
    const el = T.mkEl(a);
    T.fire(type, el);
    assert.equal(T.tip(), null, type + ': nothing before the delay');
    assert.deepEqual(T.delays, [250], type + ': the shared 250 ms delay');
    T.tick(249); assert.equal(T.tip(), null);
    T.tick(1); assert.equal(T.tip(), a['data-aotip'], type + ': the body shows after 250 ms');
    T.fire(type === 'focusin' ? 'focusout' : 'mouseout', el); assert.equal(T.tip(), null, 'hidden on leave / blur');
  }
});

// Founder Q22 (modal-weather.md "Each day card keeps its hover tooltip: the shared tooltip, data-aotip"): every day card and
// the "+N" flag count are keyboard-focusable shared-tooltip targets; the day's hover lists its Max values, window and source.
// Mutations: the day card's tooltip dropped; "+N" back on a native title.
test('Weather day cards and "+N" use the ONE shared tooltip (data-aotip + tabindex), listing the day\'s Max values', () => {
  const html = render(file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: 40, feels: 36 } : {})), D = days(html);
  assert.equal(D.length, 7);
  const more = D.find(d => />\+1</.test(d));
  assert.ok(more, 'two flags at the match hour → "+1"');
  for (const d of D) {
    assert.match(d, /^<div [^>]*data-aotip="[^"]{20,}"[^>]* tabindex="0"/, 'every day card carries a shared-tooltip body (Q22) and is focusable');
    // owner 2026-12-06 ("Weather → Tournament week: the day hover box"): date, the hours line under it, six figures (words
    // left, figures in mono right), one bottom line "source · fetched …"
    const tip = txt(/data-aotip="([^"]*)"/.exec(d)[1]), lines = [...tip.matchAll(/<div[^>]*>([^<]+)<\/div>/g)].map(x => x[1]);
    assert.match(lines[0], /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Sep|Oct) \d+$/, 'the date heads the hover');
    assert.equal(lines[1], '10:00–23:00 venue time', 'the hours line under the date');
    assert.match(lines[lines.length - 1], /^Open-Meteo · fetched Sep 27, 10:00$/, 'window and source on the hover');
    const rows = [...tip.matchAll(/<span style="font-size:12px; color:var\(--ma2-grey\); white-space:nowrap;">([^<]*)<\/span><span style="font-family:'IBM Plex Mono',monospace; font-size:12px; font-weight:600; text-align:right; white-space:nowrap; color:([^;]+);">([^<]*)<\/span>/g)].map(x => x.slice(1));
    assert.deepEqual(rows.map(r => r[0]), ['Max gusts', 'Avg wind', 'Feels-like max', 'Avg humidity', 'Rain chance max', 'Rain total'], 'its hover lists the day\'s Max values');
    const isMatchDay = d.includes('data-date="2026-09-27"');
    assert.deepEqual(rows.map(r => r[2]), isMatchDay ? ['40 km/h', '8 km/h', '36°', '55%', '5%', '0.0 mm'] : ['14 km/h', '8 km/h', '22°', '55%', '5%', '0.0 mm']);
    // a Concern-level figure is red (gusts 40 >= 35, feels 36 >= 35); every other figure is text colour
    assert.deepEqual(rows.map(r => r[1]), isMatchDay ? ['var(--ma2-red)', 'var(--ma2-text)', 'var(--ma2-red)', 'var(--ma2-text)', 'var(--ma2-text)', 'var(--ma2-text)'] : Array(6).fill('var(--ma2-text)'));
  }
  // the status line: the dot, the words and the "+n" chip in ONE centred text flow
  assert.match(more, /text-align:center;"><span style="display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:5px;[^"]*"><\/span>[^<]+<span tabindex="0" data-aotip="[^"]*" style="display:inline-block; margin-left:5px;[^"]*">\+1<\/span><\/span><\/div>/, 'dot, words and "+1" in one flow');
  assert.ok(!/<span title="[^"]*"[^>]*>\+1</.test(more), '"+N" on the shared tooltip, not a native title');
  assert.match(more, /<span tabindex="0" data-aotip="[^"]*Heat — high[^"]*"[^>]*>\+1</, '"+N" names the other flag on the shared tooltip');
});

// ── review fold-in (TEN-304 Wave B) ─────────────────────────────────────────────────────────────────
// Mutation: build-weather.js keeps Open-Meteo's fixed-offset labels as instants, or the page buckets hours in UTC.
test('DST: a Sydney match after the 4 Oct 2026 change reads the RIGHT hour (real toFile → page renderer)', () => {
  const time = []; for (let h = 0; h < 6 * 24; h++) time.push(`2026-10-0${3 + Math.floor(h / 24)}T${String(h % 24).padStart(2, '0')}:00`);
  const base = (v) => time.map(() => v);
  const gusts = base(12), feels = base(20);
  gusts[time.indexOf('2026-10-05T15:00')] = 41;     // label 15:00 (+10) = 05:00Z = 16:00 AEDT, the match hour
  feels[time.indexOf('2026-10-05T09:00')] = 33;     // label 09:00 (+10) = 23:00Z 4 Oct = 10:00 AEDT 5 Oct: IN the window
  feels[time.indexOf('2026-10-06T09:00')] = 34;     // 10:00 AEDT 6 Oct: in 6 Oct's window
  const f = BW.toFile('Sydney', -33.9, 151.2, { timezone: 'Australia/Sydney', utc_offset_seconds: 36000,
    hourly: { time, temperature_2m: base(18), relative_humidity_2m: base(50), apparent_temperature: feels, precipitation_probability: base(5),
      precipitation: base(0), wind_speed_10m: base(8), wind_gusts_10m: gusts },
    daily: { time: ['2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'], weather_code: base(3).slice(0, 6),
      temperature_2m_max: base(22).slice(0, 6), temperature_2m_min: base(14).slice(0, 6) } }, '2026-10-05T00:00:00Z');
  const m = { tour: 'ATP Sydney', date: '2026-10-05', time: '07:00', surface: 'Hard' }, E = { key: 'Sydney', indoor: false, file: 'weather/sydney.json' }, now = Date.parse('2026-10-05T01:00:00Z');
  const html = build({ viewerTz: 'UTC' }).buildWeatherSection(m, E, f, now);
  assert.equal(badge(html), 'Match 16:00');
  const L = leads(html);
  assert.equal(L.length, 1, 'the 41 km/h gust at the true match hour leads');
  assert.equal(L[0].name, 'Wind'); assert.equal(L[0].fig, '41');
  assert.equal(day(dayOf(html, '2026-10-05')).reason, 'Gusts 41 km/h');
  // the match-day card prints the match-hour figures (feels 20° at 16:00 → no heat flag); the opened day carries the
  // window max, so the 10:00 AEDT 33° proves the DST bucketing there, and 6 Oct's card too.
  const o5 = openDay(f, '2026-10-05', { viewerTz: 'UTC' }, m, E, now);
  assert.equal(dayBox(o5, 'Heat').fig, '33°', '10:00 AEDT is inside the playing window');
  assert.equal(day(dayOf(html, '2026-10-06')).reason, 'Heat — high', '10:00 AEDT 6 Oct is inside that day\'s window');
});
// Mutation: wxFileDue never says due for a cached file; the matches reload no longer marks the index stale.
test('session cache: a venue file ≥ 3 h old is fetched again on open; a matches reload re-reads the index and the open tab', async () => {
  const H = 3600e3, T0 = Date.parse('2026-09-27T04:00:00Z');
  const M = Object.assign({}, M0, { time: '20:00' });   // 18:00Z: still upcoming at every clock below
  let fileAt = T0 - 2 * H, tours = { 'ATP Chengdu': ENTRY };
  const server = url => url === 'weather-index.json' ? { v: 1, tours } : url === 'weather/chengdu.json' ? file(() => ({}), { fetchedAt: new Date(fileAt).toISOString() }) : null;
  const C = buildCache({ server });
  C.clock.now = T0; C.api.setMatch(M);
  await C.api.openWeatherTab();
  assert.deepEqual(C.calls, ['./weather-index.json', './weather/chengdu.json']);
  C.clock.now = T0 + 0.5 * H; await C.api.openWeatherTab();
  assert.equal(C.calls.length, 2, 'a 2.5 h old copy is not refetched');
  fileAt = T0 + 0.9 * H;                                          // the pipeline published a fresh one
  C.clock.now = T0 + 1.1 * H; await C.api.openWeatherTab();       // cached copy now 3.1 h old
  assert.deepEqual(C.calls.slice(2), ['./weather/chengdu.json']);
  assert.equal(C.renders.pop().fetchedAt, new Date(fileAt).toISOString(), 'the fresh file is rendered');
  // a refetch that fails keeps the last good copy
  const C2 = buildCache({ server: (u, now) => (now > T0 + H && u !== 'weather-index.json') ? null : server(u) });
  C2.clock.now = T0; C2.api.setMatch(M); await C2.api.openWeatherTab();
  C2.clock.now = T0 + 5 * H; await C2.api.openWeatherTab();
  assert.equal(C2.calls.length, 3); assert.ok(C2.renders.pop().fetchedAt, 'last good copy kept, never blank');
  C2.clock.now = T0 + 5 * H + 60e3; await C2.api.openWeatherTab();
  assert.equal(C2.calls.length, 3, 'no refetch storm: at most once per refetchGapMin');
  // matches reload: the index is re-read; an OPEN Weather tab re-renders; a new tournament appears
  const M2 = Object.assign({}, M, { tour: 'ATP Hangzhou' });
  C.api.setMatch(M2); await C.api.openWeatherTab();
  assert.equal(C.renders.pop().entry, null, 'not in the index yet');
  tours = Object.assign({}, tours, { 'ATP Hangzhou': { key: 'Hangzhou', indoor: true, file: null } });
  C.dom.tabActive = true; C.dom.modalOpen = true;
  const n = C.calls.length; C.api.wxOnMatchesReload(); await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(C.calls.slice(n), ['./weather-index.json']);
  assert.deepEqual(C.renders.pop().entry, { key: 'Hangzhou', indoor: true, file: null });
});

// Mutation: printAnalysisReport prints without waiting for the Weather load.
test('Download report waits for the Weather section before printing (tab never opened)', async () => {
  let done; const wx = new Promise(r => { done = r; });
  const R = buildReport({ openWeatherTab: () => wx });
  const p = R.print();
  await new Promise(r => setTimeout(r, 0));
  assert.ok(!R.log.some(x => x.startsWith('print')), 'not printed while the Weather files load');
  done(); await p;
  assert.deepEqual(R.log.filter(x => x !== 'cap:8000'), ['add:printing', 'print:']);
});

// Mutation: drop the print fallback (a Weather load that never lands prints "Loading forecast…").
test('Download report never prints "Loading forecast…": an unloaded Weather section prints real dashes', async () => {
  const R0 = build({});
  const el = { innerHTML: '<div>' + R0.WX_COPY.loading + '</div>' };
  const R = buildReport({ openWeatherTab: () => Promise.resolve(), wx: { el, ready: false, m: M },
    buildWeatherSection: (m, e, f, now, a) => R0.buildWeatherSection(m, e, f, NOW, a) });
  await R.print();
  const printed = R.log.find(x => x.startsWith('print:'));
  assert.ok(!printed.includes(R0.WX_COPY.loading), 'no loading line in the report');
  assert.ok(banner(printed.slice(6)), 'the unavailable state');
  assert.ok(days(printed.slice(6)).map(day).every(d => d.hi === '—'), 'dashes, never a guess');
});

// Mutation: the pace shift reads an UNAVAILABLE rain as calm (the old `on('rain') ? … : on('heat') ? 'quicker'`).
test('pace: "PLAYS QUICKER" needs heat hot AND rain calm — an UNAVAILABLE rain gives no status and no copy', () => {
  const noRain = pace(render(file((d, h) => d === '2026-09-27' && h === 16 ? { feels: 32, rainChance: null } : {})));
  assert.equal(noRain.stat, ''); assert.equal(noRain.effect, null);   // owner 2026-12-06: no effect sentence = no effect line
  assert.ok(!/border-top/.test(noRain.html), 'and no rule under the figure');
  assert.equal(noRain.fig, '1.17', 'the court speed itself still shows');
  assert.equal(pace(render(file((d, h) => d === '2026-09-27' && h === 16 ? { feels: 32, rainChance: 5 } : {}))).stat, 'Plays quicker');   // control
});

// Mutation: drop `|| uncovered` (a match day the file does not reach renders a dashed strip with an "ok" line).
test('a match day outside the forecast file → the unavailable state, with the real last-update time', () => {
  const html = render(file(() => ({})), {}, Object.assign({}, M, { date: '2026-10-20' }));
  assert.ok(banner(html));
  assert.match(mscope(html), / · Forecast unavailable · last successful update Sep 27, 10:00 · Open-Meteo$/);
  assert.equal(chip(html), 'Forecast unavailable');
  assert.ok(!banner(render(file(() => ({})))), 'control: an in-range match is available');
});

// ── founder rulings, 27 Sep 06:54Z ──────────────────────────────────────────────────────────────────
const PAST = Object.assign({}, M, { id: 'past-12166157' });                  // 08:00Z = 16:00 Chengdu
const LATER = Date.parse('2026-09-27T12:00:00Z');
const archOf = (fetchedAt, hour) => BW.updateArchive(null, makeFile({ from: '2026-09-25', fetchedAt, hour }),
  [{ key: '12166157', startMs: Date.parse('2026-09-27T08:00:00Z') }], LATER);
// Mutation: a started match reads the CURRENT file (archived = false), or the archived label is dropped.
test('completed match: the archived pre-start forecast shows, labelled "forecast, not observed"; none → unavailable', () => {
  const arch = archOf('2026-09-27T04:00:00Z', (d, h) => d === '2026-09-27' && h === 16 ? { gusts: 38 } : {});
  const R = build({});
  const html = R.buildWeatherSection(PAST, ENTRY, null, LATER, arch);
  assert.ok(!banner(html));
  assert.match(mscope(html), /^Sun Sep 27 · 16:00 · forecast, not observed · Archived forecast · fetched Sep 27, 12:00 · Open-Meteo$/);
  assert.equal(chip(html), 'Wind is the main factor'); assert.equal(leads(html)[0].fig, '38');
  const i = days(html).findIndex(d => d.includes('data-date="2026-09-27"'));
  assert.match(card(build({ sel: i }).buildWeatherSection(PAST, ENTRY, null, LATER, arch), 'day'), /forecast, not observed/, 'the opened archived day is labelled');
  for (const [f, a] of [[null, null], [file(() => ({ gusts: 38 })), null], [file(() => ({ gusts: 38 })), { v: 1, days: {}, matches: {} }]]) {
    const h = R.buildWeatherSection(PAST, ENTRY, f, LATER, a);
    assert.ok(banner(h));
    assert.equal(chip(h), 'Forecast unavailable');
    assert.ok(!matchBoxes(h).some(b => /38/.test(b.fig || '')), 'never the current forecast for a past date');
    assert.ok(!mscope(h).includes('not observed'), 'no archived label when nothing archived is shown');
  }
});

// modal-weather.md "A completed match shows OUR archived pre-start forecast": each archived day card's hover says when ITS
// forecast was fetched (wxStamp(d.fetchedMs)) and labels the values as archived. Mutation: the match row's fetch time on every day.
test('completed match: each archived day card says when ITS forecast was fetched', () => {
  const f = t => makeFile({ from: '2026-09-25', fetchedAt: t });
  const mk = [{ key: '12166157', startMs: Date.parse('2026-09-27T08:00:00Z') }];
  const arch = BW.updateArchive(BW.updateArchive(null, f('2026-09-27T01:00:00Z'), mk, LATER), f('2026-09-27T04:00:00Z'), mk, LATER);
  const html = build({}).buildWeatherSection(PAST, ENTRY, null, LATER, arch);
  assert.match(mscope(html), /Archived forecast · fetched Sep 27, 12:00 · Open-Meteo$/);
  assert.ok(dayOf(html, '2026-09-27').includes('Sep 27, 09:00'), 'the 27th: fetched 01:00Z (before its window)');
  assert.ok(dayOf(html, '2026-09-28').includes('Sep 27, 12:00'), 'the 28th: the later pre-window fetch');
  // owner 2026-12-06: the label opens the hover's one bottom line — "Archived forecast, not observed · source · fetched …"
  const hov = date => txt(/data-aotip="([^"]*)"/.exec(dayOf(html, date))[1]);
  assert.ok(hov('2026-09-27').endsWith('>Archived forecast, not observed · Open-Meteo · fetched Sep 27, 09:00</div></div>'), 'the day hover labels the archive');
  assert.ok(hov('2026-09-28').endsWith('>Archived forecast, not observed · Open-Meteo · fetched Sep 27, 12:00</div></div>'), 'each day: its own fetch time in that line');
});

// modal-weather.md "Partial read wording: 'No weather concern in the values we have. Missing: {factor list}.'" — the head chip
// prints vm.verdict on a partial read. Mutation: the list loses an unavailable factor / gains an available one.
test('partial read: "No weather concern in the values we have. Missing: rain."', () => {
  const html = render(file((d, h) => d === '2026-09-27' && h === 16 ? { rainChance: null } : {}));
  assert.equal(chip(html), 'No weather concern in the values we have. Missing: rain.');
  const h2 = render(file((d, h) => d === '2026-09-27' && h === 16 ? { rainChance: null, gusts: null } : {}));
  assert.equal(chip(h2), 'No weather concern in the values we have. Missing: wind, rain.');
});

// Mutation: the zone ignores the index entry's tz (falls back to the viewer's zone with no forecast file).
test('no forecast file: venue time still comes from the venue list (index tz); the viewer-zone note is only a fallback', () => {
  const withTz = render(null, { viewerTz: 'UTC' }, M, Object.assign({}, ENTRY, { tz: 'Asia/Shanghai' }));
  assert.match(scope(card(withTz, 'week')), / · Times shown in venue local time$/);
  assert.equal(badge(withTz), 'Match 16:00');
  const noTz = render(null, { viewerTz: 'UTC' }, M, ENTRY);
  assert.match(scope(card(noTz, 'week')), / · Times shown in your time zone$/);
  assert.equal(badge(noTz), 'Match 08:00');
});

// Mutation: wxFirstSlot always true (no note) or always false (the first match gets it too).
test('"may start later" note on every match that is not first on court that day', () => {
  const first = M, second = Object.assign({}, M, { time: '13:00' }), other = Object.assign({}, M, { tour: 'ATP Beijing', time: '06:00' });
  const board = [first, second, other], L = 'Scheduled time — later matches often start later.';
  const has = m => mscope(build({ board }).buildWeatherSection(m, ENTRY, file(() => ({})), NOW)).endsWith(' · ' + L);
  assert.ok(has(second));
  assert.ok(!has(first), 'the first match of the day at that tournament has no note');
  assert.ok(!has(Object.assign({}, M, { time: '10:00' })), 'a tie with the first slot is first on court');
});
// Mutation: the shared TEN-303 tooltip's Esc layer closes nothing (registered in initAOddsTips, run by esc-nav.js).
test('Escape closes the shared tooltip (open or pending)', () => {
  const T = buildTips(); T.api.initAOddsTips();
  const el = T.mkEl({ 'data-aotip': '<b>x</b>', tabindex: '0' });
  T.fire('mouseover', el); T.tick(250); assert.equal(T.tip(), '<b>x</b>');
  T.key('Escape'); assert.equal(T.tip(), null, 'open tooltip closed');
  const el2 = T.mkEl({ 'data-aotip': '<b>y</b>' });
  T.fire('focusin', el2); T.key('Escape'); T.tick(300); assert.equal(T.tip(), null, 'pending tooltip cancelled');
  T.fire('focusin', T.mkEl({ 'data-aotip': '<b>z</b>' })); T.key('Enter'); T.tick(250); assert.ok(T.tip(), 'other keys do nothing');
});

// TEN-335. Mutations: the tooltip's Esc layer ranked at or below the pop-up, or never taking the press — one Esc would
// close the tooltip AND the Odds pop-up under it (ma-pop, z 78), losing the layered dismissal; or taking it while the
// tooltip is only pending / in a hidden modal (an Esc meant for the page is swallowed). Since the ESC brief (2026-10-21)
// every layer goes through esc-nav.js, which acts on ONE layer per press and stops the event only when it acts.
test('Escape with a tooltip up is consumed by the tooltip (ranked above the pop-up, stopped); with none it passes on', () => {
  const T = buildTips(); T.api.initAOddsTips();
  assert.deepEqual(T.keyCapture(), [], 'no keydown listener of its own: Esc is the one handler in esc-nav.js');
  assert.ok(T.layer('ao-tip') && T.layer('ao-tip').z > 78, 'the tooltip layer ranks above the pop-up frame (ma-pop, z 78)');
  T.fire('mouseover', T.mkEl({ 'data-aotip': '<b>x</b>' })); T.tick(250);
  assert.equal(T.key('Escape').stopped, true, 'an open tooltip stops the Esc');
  assert.equal(T.tip(), null, 'and closes');
  assert.equal(T.key('Escape').stopped, false, 'no tooltip: the next Esc reaches the pop-up');
  T.fire('mouseover', T.mkEl({ 'data-aotip': '<b>p</b>' }));   // pending (250 ms not up): hidden, never swallowed
  assert.equal(T.key('Escape').stopped, false, 'a pending tooltip does not take the Esc'); T.tick(300); assert.equal(T.tip(), null);
  T.fire('mouseover', T.mkEl({ 'data-aotip': '<b>h</b>' })); T.tick(250); T.tipEl().rects = 0;   // shown, but its modal closed
  assert.equal(T.key('Escape').stopped, false, 'a tooltip in a closed (hidden) modal does not take the Esc');
});

// ── colours: tokens only (TEN-376), on the 2026-11-23 design's --ma2-* tokens (tokens.css). The TEN-376 WX_C role map is
// dropped: the rebuilt tab does not read WX_C (only the loading line does). Severity: CONCERN red (founder 2026-11-27, "use red"), the rest the R4 grey ladder —
// (CONCERN was --ma2-text), WATCH --ma2-soft, calm --ma2-grey, never red, never amber (founder R4, U3) — and the MATCH tag is neutral
// (founder Q1: no blue). Mutations: CONCERN on the red, WATCH on amber, the match tag blue, a literal colour.
const WX_SRC = (() => { const a = V2.indexOf('  // WEATHER (LOCKED'), b = V2.indexOf('root.maWeatherV2 = maWeatherV2;'); assert.ok(a > 0 && b > a, 'Weather block found'); return V2.slice(a, b); })();
test('Weather colours are tokens (no literal) resolving in tokens.css; the severity ladder is grey; the MATCH tag neutral; borders 1px', () => {
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(WX_SRC), 'no literal colour in the Weather renderer');
  for (const t of new Set(WX_SRC.match(/--ma2-[\w-]+/g))) assert.ok(/^#|^RGBA/.test(resolveToken(`var(${t})`)), t + ' resolves (Night)');
  assert.match(WX_SRC, /const WX_SEV = \{ r: \['Concern', 'var\(--ma2-red\)'\], a: \['Watch', 'var\(--ma2-soft\)'\], n: \['No concern', 'var\(--ma2-grey\)'\], u: \['Unavailable', 'var\(--ma2-quiet\)'\] \};/, 'Concern red (founder 2026-11-27), the rest the R4 grey ladder');
  const flagged = render(file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: 40, feels: 36, rainChance: 70 } : {}));
  assert.ok(!/--ma2-(green|blue)|--amber|--neg|--pos|--bar\b|--link/.test(flagged), 'no other meaning colour or blue on the tab');
  assert.match(flagged, /--ma2-red/, 'a Concern-level factor is red (founder 2026-11-27)');
  assert.doesNotMatch(render(file(() => ({}))), /--ma2-red/, 'no red without a Concern');
  const md = dayOf(flagged, '2026-09-27');
  assert.match(md, /color:var\(--ma2-text\); min-height:15px; white-space:nowrap;">Match 16:00</, 'MATCH tag neutral white');
  assert.ok(!/border:(?!1px)[\d.]+px/.test(flagged), 'every border 1px');
});
// Mutation: a literal put back into WX_C (the engine would re-tone it; a DESIGN_ZONES entry would be needed again).
test('the 12a engine has nothing to map in WX_C (no design-verbatim zone left); a literal put back would be re-toned', async () => {
  const src = readFileSync(new URL('./tools/theme-12a/recolour.mjs', import.meta.url), 'utf8');
  assert.match(src, /\nconst DESIGN_ZONES = \{\};/);
  const R = await import('./tools/theme-12a/recolour.mjs');
  const out = r => typeof r === 'string' ? r : (r.out != null ? r.out : r.src);
  const wx = s => s.slice(s.indexOf('\nconst WX_C = {'), s.indexOf('\n};', s.indexOf('\nconst WX_C = {')));
  assert.equal(wx(out(R.recolourFile('bsp-consult-dashboard.html', HTML))), wx(HTML));
  const mut = HTML.replace("  text: 'var(--text)',              // primary", "  text: '#E7E9EE',              // primary");
  assert.notEqual(mut, HTML, 'mutant anchor');
  assert.notEqual(wx(out(R.recolourFile('bsp-consult-dashboard.html', mut))), wx(mut), 'control: a literal in WX_C is re-toned');
});

// ── the api-tennis 02:00Z placeholder (founder ruling 27 Sep) ──
// Mutation: apiStartMs returns cardStartMs unchanged (the placeholder read as a real 02:00Z start).
test('api-tennis 02:00Z placeholder = no time: "MATCH · TBC", "time TBC", no header time — CEST and CET; a real 02:05Z is a time', () => {
  const E = Object.assign({}, ENTRY, { tz: 'Asia/Shanghai' });
  const R = build({ viewerTz: 'UTC' });
  const view = m => { const h = R.buildWeatherSection(m, E, null, NOW); return { badge: badge(h), head: mscope(h), header: R.aContextLine(m, 'Quarter-finals') }; };
  const cest = view(Object.assign({}, M, { time: '04:00' }));
  assert.equal(cest.badge, 'Match time TBC'); assert.match(cest.head, /^Sun Sep 27 · time TBC · /); assert.equal(cest.header, 'Chengdu · Quarter-finals');
  assert.equal(view(Object.assign({}, M, { date: '2026-10-26', time: '03:00' })).badge, 'Match time TBC');
  const real = view(Object.assign({}, M, { time: '04:05' }));
  assert.equal(real.badge, 'Match 10:05'); assert.match(real.header, / · 02:05$/);
  assert.equal(view(Object.assign({}, M, { date: '2026-10-26', time: '04:00' })).badge, 'Match 11:00');
  assert.equal(view(Object.assign({}, M, { time: '04:00', startTs: '2026-09-27T02:00:00Z' })).badge, 'Match 10:00');
  assert.ok(Number.isNaN(BW.defaultStartMs({ date: '2026-09-27', time: '04:00' })));
  assert.equal(BW.defaultStartMs({ date: '2026-09-27', time: '04:05' }), Date.parse('2026-09-27T02:05:00Z'));
});

// TEN-380 review item 1 (founder 2026-10-04): no THRESHOLDS chip, no STATE row. The 2026-11-23 design opens the tab on
// "At match time" (the unavailable note above it when the forecast is missing). Mutation: the chip row back.
test('no STATE switcher and no THRESHOLDS chip ship; the tab opens on its first card', () => {
  const html = render(file(() => ({})));
  assert.ok(!/wx-chiprow|wx-tbd|THRESHOLDS/.test(html), 'no internal note in the product');
  assert.match(html, /^<div class="wx-tab"[^>]*><div data-wxcard="match"/, 'At match time comes first');
  for (const s of ['a · Calm week', 'b · One problem day', 'c · Match day red', 'd · Indoor', 'e · Unavailable', '>STATE<']) assert.ok(!html.includes(s), s);
});

// Mutation: write the pace copy's apostrophe as ’ (U+2019) — the file (DF wxFor) and the spec §5 write ASCII '.
test('pace copy quotes the file verbatim: "Today\'s heat should make it play quicker than that." (ASCII apostrophe)', () => {
  assert.equal(pace(render(file((d, h) => d === '2026-09-27' && h === 16 ? { feels: 32, rainChance: 5 } : {}))).effect,
    "Base court speed is 1.17 (Fast). Today's heat should make it play quicker than that.");
});

// TEN-380 (README §9): a 6–24 h old forecast keeps its ruled staleness line. Mutation: the stale line dropped.
test('a 6–24 h old forecast keeps its staleness line', () => {
  assert.match(mscope(render(file(() => ({}), { fetchedAt: '2026-09-26T20:00:00Z' }))), / · Forecast updated 8h ago · Open-Meteo$/);
});

// TEN-380 (README §9): no legend row and no "Forecast updated" stamp on a fresh forecast (only unavailable, archived and
// 6–24 h stale keep a freshness line). Dropped (superseded by the 2026-11-23 design, notes.md Weather): the TEN-380
// lead-box / tile / FROM TOURNAMENT styling asserts. Mutation: the fresh stamp printed on every forecast.
test('TEN-380: no legend row, no "Forecast updated" stamp on a fresh forecast', () => {
  const html = render(file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: 40, wind: 22 } : {}));
  assert.ok(!/legend/.test(JSON.stringify(build({}).WX_COPY || {})), 'the legend copy is deleted, not hidden');
  assert.ok(!/Days 4\+ ahead/.test(textOf(html)), 'no legend');
  assert.ok(!/Forecast updated/.test(textOf(html)), 'no fresh stamp on a 2 h old forecast');
});

// founder 2026-11-28 "keep the dots": the design's status dots replace TEN-380 review item 2 ("no dots")
// maWeatherV2 draws an 8px round dot in the head chip (chipDot), on every day card's status line and in the opened day's
// chip, in the severity's colour (Concern red since 2026-11-27, else the grey ladder).
test('status dots as the 2026-11-23 design draws them: red for a Concern (founder 2026-11-27), else the grey ladder (never amber / green / blue)', () => {
  const LADDER = new Set(['var(--ma2-red)', 'var(--ma2-soft)', 'var(--ma2-grey)', 'var(--ma2-quiet)']);   // Concern red (founder 2026-11-27)
  let n = 0;
  for (const h of [render(file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: 40, wind: 22 } : {})), render(file(() => ({})))])
    // owner 2026-12-06: a day card's dot sits inside the status words (margin-right:5px); the head chip's dot is unchanged
    for (const m of h.matchAll(/width:8px; height:8px; border-radius:50%;(?: margin-right:5px;)? background:([^;"]+);/g)) { n++; assert.ok(LADDER.has(m[1].trim()), 'dot colour ' + m[1]); }
  assert.equal(n, 2 * (1 + 7), 'the design draws the dots: the head chip and each of the seven day cards, in both renders');
  const watch = render(file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: 28, wind: 15 } : {}));
  assert.doesNotMatch(watch, /border-radius:50%;(?: margin-right:5px;)? background:var\(--ma2-red\)/, 'red only for a Concern: a Watch dot stays grey');
  assert.match(dayOf(watch, '2026-09-27'), /border-radius:50%; margin-right:5px; background:var\(--ma2-soft\);/, 'the Watch day\'s own dot is the grey ladder\'s');
});

// TEN-380 review item 3 + founder review 2 (2026-10-04): the court pace never says "usual"; calm rain and heat → "PLAYS AT
// BASE" + the base-speed sentence, in the lead layout (wind leads) and the calm layout alike. Mutations: "usual" back, the
// base label or sentence dropped, the calm layout printing no label.
test('review 2: calm conditions → "PLAYS AT BASE" + "Base court speed is 1.17 (Fast)…" in both layouts; never "usual"', () => {
  const windy = render(file((d, h) => d === '2026-09-27' && h === 16 ? { gusts: 40, wind: 22 } : {}));
  const calm = render(file(() => ({})));
  for (const [name, h] of [['lead layout', windy], ['calm layout', calm]]) {
    const p = pace(h);
    assert.ok(p, name + ': pace tile');
    assert.equal(p.stat, 'Plays at base', name);
    assert.match(p.effect, /^Base court speed is 1\.17 \(Fast\)\. Today's conditions should not change it\./, name);
    assert.ok(!/usual/i.test(textOf(p.html)), name + ': no "usual"');
    assert.equal(p.fig, '1.17');
  }
  assert.match(pace(windy).effect, /Wind adds variance on top\.$/, 'wind on → the variance clause');
});

// Founder review 2 item 3: the match-day card prints the MATCH-HOUR figure, the same as the lead box — never the day's max
// (57 at 13:00 vs 40 at the 16:00 match hour); the opened day keeps the window max; another day keeps its window max.
// Mutation: the match day keeps the max.
test('review 2: the match-day tile = the match-hour figure (= Main factor); other days keep the window max', () => {
  const f = file((d, h) => d === '2026-09-27' ? (h === 13 ? { gusts: 57 } : h === 16 ? { gusts: 40 } : {}) : d === '2026-09-28' && h === 13 ? { gusts: 57 } : {});
  const html = render(f);
  assert.equal(chip(html), 'Wind is the main factor'); assert.equal(leads(html)[0].fig, '40');
  assert.equal(day(dayOf(html, '2026-09-27')).reason, 'Gusts 40 km/h', 'match day = match hour');
  assert.equal(dayBox(openDay(f, '2026-09-27'), 'Wind').fig, '57', 'the opened match day lists the day max');
  assert.equal(day(dayOf(html, '2026-09-28')).reason, 'Gusts 57 km/h', 'another day = its window max');
});

// Founder review 2 next-round item: "LOW CONFIDENCE" stays on one line and never spills into the next card. The 2026-11-23
// design gave every day card a 116px floor; owner 2026-12-06: an 84px floor with the week in one row; the label is nowrap at every width;
// the old ≥1400px media-query pair (.wx-lowconf) is superseded with the old strip. Mutation: the label wraps / the floor goes.
test('review 2: LOW CONFIDENCE is one line inside a card that always holds it', () => {
  const html = render(file(() => ({})));
  const low = days(html).filter(d => day(d).tag === 'Low confidence');
  assert.ok(low.length >= 1, 'days 3+ ahead carry the label');
  for (const d of low) assert.match(d, /min-height:15px; white-space:nowrap;">Low confidence</);
  // owner 2026-12-06 (Weather tab tidy-up): every day of the week in ONE row, all cards the same size (a seventh of the
  // row less the six 6px gaps), while a card keeps 84px; narrower than that the row wraps
  assert.equal(days(html).length, 7);
  assert.match(card(html, 'week'), /<div style="display:grid; grid-template-columns:repeat\(auto-fit, minmax\(max\(84px, calc\(\(100% - 36px\) \/ 7 - 0\.5px\)\), 1fr\)\); gap:6px;">/, 'the day card floor');
});
