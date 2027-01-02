// Ruling 1 (founder 2026-10-20): Mac jobs off the Mac before the token expires (25 Oct 02:15Z).
//   entry lists: draw half RETIRED for draws.json · advance half MOVED to Actions (ticktocktennis answers a runner)
//   playing-styles: MOVED to Actions · career-splits: CAN'T move (Tennis Abstract 403s runners) → a visible freshness
//   failure + "Data paused" on screen wherever its data appears.
// Run: node tools/test-mac-moves.js
'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path'); const vm = require('vm');
const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const check = (l, c, d) => { if (c) { pass++; console.log(`  ok   ${l}`); } else { fail++; console.log(`  FAIL ${l}${d ? `\n       ${d}` : ''}`); } };
console.log('Mac jobs moved / retired / paused');
const html = fs.readFileSync(path.join(ROOT, 'bsp-consult-dashboard.html'), 'utf8');
const fnSrc = (src, name) => { const i = src.indexOf(`function ${name}(`); if (i < 0) return null; let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); };

// ── the Mac halves log + exit 0 on the Mac (no fetch, no git), but still run in Actions ──
for (const [f, word] of [['refresh-entry-lists.sh', 'RETIRED'], ['refresh-entry-lists-advance.sh', 'MOVED'], ['refresh-playing-styles.sh', 'MOVED']]) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-'));
  const r = spawnSync('bash', [path.join(ROOT, 'tools', f)], { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8', timeout: 20000 });
  const logs = fs.existsSync(path.join(home, '.bsp-splits-cron')) ? fs.readdirSync(path.join(home, '.bsp-splits-cron')).map(x => fs.readFileSync(path.join(home, '.bsp-splits-cron', x), 'utf8')).join('') : '';
  check(`${f}: on the Mac → exit 0 + "${word}" logged, nothing else run`, r.status === 0 && logs.includes(word) && !/git|fetch|node /.test(r.stdout + r.stderr), `${r.status} ${logs} ${r.stderr}`);
  check(`${f}: in GitHub Actions the guard lets it run`, /if \[ "\$\{GITHUB_ACTIONS:-\}" != "true" \]; then/.test(fs.readFileSync(path.join(ROOT, 'tools', f), 'utf8')));
}

// ── the Entry list tab's draw regime reads draws.json through the adapter ──
const conv = new Function(fnSrc(html, 'drawsToEntryShard') + '\nreturn drawsToEntryShard;')();
const draws = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'wue-sheet', 'draws-2026-10-20.json'), 'utf8'));
const shard = conv(draws);
const by = c => shard.tournaments.find(t => t.city === c);
check('adapter: the 3 posted draws become draw-regime tournaments; Vienna/Basel (not posted) are left out', shard.tournaments.length === 3 && ['Almaty', 'Brussels', 'Lyon'].every(by));
const al = by('Almaty'), md = al.sections.find(s => s.title === 'Main Draw').players, qd = al.sections.find(s => s.title === 'Qualifying').players;
check('Almaty: week of Mon 19 Oct, 32 main-draw slots (4 Bye), 16 qualifying, status active', al.weekStart === '2026-10-19' && md.length === 32 && md.filter(p => p.status === 'BYE').length === 4 && qd.length === 16 && al.status === 'active');
check('statuses from the sheet only: entry code, else SEED, else DA (Medvedev SEED, Safiullin Q, Skatov WC)',
  md[0].status === 'SEED' && md[0].name.startsWith('MEDVEDEV') && md.find(p => p.name && p.name.startsWith('SAFIULLIN')).status === 'Q' && md.find(p => p.name && p.name.startsWith('SKATOV')).status === 'WC');
check('rank only where the sheet printed one (seeds); a missing country stays null (Medvedev)', md[0].rank === 6 && md[0].country === null && md[2].rank === null);
check('sourcePublished = when the draw content last changed (draws.json contentChangedAt)', al.sourcePublished === draws.tournaments['9410'].contentChangedAt);
check('the tab loads draws.json (adapter), not the retired entry_lists.json', html.includes("getJson('draws.json').then(drawsToEntryShard)") && !html.includes("getJson('entry_lists.json')"));
const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'pipeline.yml'), 'utf8');
check('the site no longer serves the retired entry_lists.json; it serves draws.json + the advance shard', !/^\s*cp entry_lists\.json _site/m.test(yml) && /cp draws\.json _site/.test(yml) && /cp entry_lists_advance\.json _site/.test(yml));

// ── "Data paused" — the page's rule (sfFeedPaused) ──
function paused(fetchedAt, nowIso) {
  const box = { careerSplitsTour: fetchedAt === undefined ? null : { fetchedAt }, window: {}, Date: class extends Date { constructor(...a) { super(...(a.length ? a : [nowIso])); } static now() { return new Date(nowIso).getTime(); } } };
  vm.createContext(box);
  vm.runInContext('const SF_FEED_PAUSE_DAYS = 2;\n' + fnSrc(html, 'sfFeedPaused') + '\nthis.r = sfFeedPaused("careerSplits");', box);
  return box.r;
}
check('built yesterday → not paused', paused('20261019', '2026-10-20T15:00:00Z').paused === false);
const p = paused('20261024', '2026-10-27T09:00:00Z');
check('a daily build 3 days old → paused, "Data paused · last updated 24 Oct 2026"', p.paused === true && p.text === 'Data paused · last updated 24 Oct 2026', JSON.stringify(p));
check('no build date → no claim (null), never a guessed state', paused(undefined, '2026-10-27T09:00:00Z') === null && paused('2026-10', '2026-10-27T09:00:00Z') === null);
const v2 = fs.readFileSync(path.join(ROOT, 'player-profile-v2.js'), 'utf8');
// Profile v4 §0.6 (handoff 2026-11-14): internal status never shows on the profile — the paused text left it.
check('Level & round tile: no paused text on the profile (v4 §0.6)', !/splitsPaused|sfFeedPaused|Data paused/.test(v2.replace(/\/\/[^\n]*/g, '')));
// Profile v2 (founder 2026-11-09): the drawer is "Level & round" with the export's subtitle; the paused suffix stays.
// Profile v4 §6: the subtitle is the v4 export's (Player Stat Boxes.dc.html:5729), still with no status suffix.
check('Level & round modal: the header subtitle carries no status suffix (v4 §0.6)', v2.includes(": 'Record by round, level, opponent and format';   // v4 export"));
check('legacy profile: Career + Last 52 weeks subtitles carry it', (html.match(/\$\{vsTier\}\$\{pausedNote\}/g) || []).length === 2);
check('the profile loads the tour file (the build date) with his splits', html.includes('loadCareerSplitsTour().then(t => { if (t) pp2RepaintIfOpen(k); });'));

// ── the visible failure for the feed that cannot move ──
const chk = (now) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'check-feed-freshness.mjs'), '--now', now, '--root', ROOT], { encoding: 'utf8' });
const tour = JSON.parse(fs.readFileSync(path.join(ROOT, 'career-splits-tour.json'), 'utf8'));
const at = Date.UTC(+tour.fetchedAt.slice(0, 4), +tour.fetchedAt.slice(4, 6) - 1, +tour.fetchedAt.slice(6, 8));
check('freshness check: green the day after a build', chk(new Date(at + 86400000 + 3600000).toISOString()).status === 0);
const red = chk(new Date(at + 3 * 86400000).toISOString());
check('freshness check: red (::error) 3 days after the last build', red.status === 1 && /::error title=Feed freshness::career-splits stopped updating/.test(red.stdout), red.stdout);

// ── the cloud workflows ──
const wf = n => fs.readFileSync(path.join(ROOT, '.github', 'workflows', n), 'utf8');
check('entry-lists-advance.yml: daily, commits on a content change only, red when the fetch failed', /cron: '0 23 \* \* \*'/.test(wf('entry-lists-advance.yml')) && /content-hash\.py entry_lists_advance\.json/.test(wf('entry-lists-advance.yml')) && /fetchStatus !== "ok"/.test(wf('entry-lists-advance.yml')));
check('playing-styles.yml: daily, API_TENNIS_KEY from secrets, runs the gated script', /cron: '30 22 \* \* \*'/.test(wf('playing-styles.yml')) && /secrets\.API_TENNIS_KEY/.test(wf('playing-styles.yml')) && /bash tools\/refresh-playing-styles\.sh/.test(wf('playing-styles.yml')));
check('feed-freshness.yml: scheduled, read-only, runs the check', /schedule:/.test(wf('feed-freshness.yml')) && /contents: read/.test(wf('feed-freshness.yml')) && /check-feed-freshness\.mjs/.test(wf('feed-freshness.yml')));
check('content hash ignores the advance shard\'s run stamps (generatedAt, fetchedAt)', /VOLATILE = \("generatedAt", "fetchedAt"\)/.test(fs.readFileSync(path.join(ROOT, 'tools', 'entry-lists', 'content-hash.py'), 'utf8')));
// first cloud run follow-ups (2026-10-20)
check('playing-styles in Actions: published → exit 0 BEFORE the Mac-only `git credential fill` dispatch (run 39461054433 went red there)',
  (() => { const t = fs.readFileSync(path.join(ROOT, 'tools', 'refresh-playing-styles.sh'), 'utf8'); const i = t.indexOf('if [ "${GITHUB_ACTIONS:-}" = "true" ]; then echo "published'), j = t.indexOf("TOKEN=$(printf"); return i > 0 && j > i; })());
const dy = wf('draws.yml');
check('draws.yml rides the pipeline (workflow_run) — schedules are throttled on this repo', /workflow_run:[^\n]*\n\s*workflows: \['BSP data pipeline'\]/.test(dy) && /cron: '17 \*\/2 \* \* \*'/.test(dy));
check('draws.yml cadence gate: measured from the last run that FETCHED (never a skipped run), >= 110 min (6600 s)', /-lt 6600/.test(dy) && /actions: read/.test(dy) && /tools\/draws\/last-fetch-run\.py/.test(dy) && !/runs\?status=success&per_page=1/.test(dy));
check('draws.yml: every step after the gate is conditional on it', (() => { const steps = dy.split('\n      - ').slice(3); return steps.length >= 5 && steps.every(x => /if: (always\(\) && )?steps\.gate\.outputs\.go == '1'/.test(x)); })());
check('draws.yml: the gate\'s sparse checkout has its own path (.gate) — a root sparse checkout left the full checkout without build-draws.py (19:40/19:45Z runs)',
  /path: \.gate, sparse-checkout: tools\/draws\/last-fetch-run\.py/.test(dy) && /python3 \.gate\/tools\/draws\/last-fetch-run\.py/.test(dy)
  && (() => { const full = dy.split('\n      - ').filter(x => /uses: actions\/checkout@v4/.test(x) && !/path: \.gate/.test(x)); return full.length === 1 && !/sparse-checkout/.test(full[0]); })());

// ── the advance source after ticktocktennis's redesign (lists frozen 23 Dec 2026 → 2 Jan 2027: "0 data blocks vs 0
//    week tabs" on eight runs in a row). The page now loads data-atp.js: `window.TTT_LISTS.atp = {…JSON…}`. Rows below
//    are real ones from the file as served on 2 Jan 2027. ──
const advSrc = fs.readFileSync(path.join(ROOT, 'tools', 'entry-lists', 'build-entry-lists-advance.mjs'), 'utf8');
const advRun = body => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { parseLists } from ${JSON.stringify('file://' + path.join(ROOT, 'tools', 'entry-lists', 'build-entry-lists-advance.mjs'))};
     try { console.log(JSON.stringify({ ok: parseLists(${JSON.stringify(body)}) })); } catch (e) { console.log(JSON.stringify({ err: e.message })); }`],
    { encoding: 'utf8', env: { ...process.env, ENTRY_LISTS_OUT: path.join(os.tmpdir(), 'never-written.json') } });
  try { return JSON.parse(r.stdout); } catch { return { crash: (r.stderr || r.stdout).slice(0, 300) }; }
};
const advData = weeks => 'window.TTT_LISTS = window.TTT_LISTS || {};\nwindow.TTT_LISTS.atp = ' + JSON.stringify({ tour: 'atp', updated: '2027-01-01T11:34:00-05:00', updatedText: 'Jan 1, 11:34 AM EST', weeks }) + ';\n';
const advWeek = { label: 'Jan 4', date: '2027-01-04', tiers: { gs: [], atp250: [{ name: 'Brisbane - Hardcourt', main: [[4, 'Ben Shelton', 'USA'], ['', 'Christian Harrison', 'USA']], wc: [], qual: [[88, 'Dino Prižmić', 'CRO', 'WC']], qnext: [] }] } };
const adv1 = advRun(advData([advWeek]));
check('advance source: the new data file parses — week Monday from its own date, the source\'s stamp in UTC',
  adv1.ok && adv1.ok.weeks.length === 1 && adv1.ok.weeks[0].weekStart === '2027-01-04' && adv1.ok.weeks[0].label === 'Jan 4'
  && adv1.ok.weeks[0].tiers.atp250[0].main.length === 2 && adv1.ok.pub.iso === '2027-01-01T16:34:00Z' && adv1.ok.pub.raw === 'Jan 1, 11:34 AM EST', JSON.stringify(adv1));
check('advance source: the old page (atpData.weekN literals, no TTT_LISTS) is "structure changed", never an empty list',
  /structure changed/.test((advRun('<script>atpData.week1 = {"atp250":[]};</script>') || {}).err || ''));
check('advance source: 0 weeks, a week without a date, and a tier bucket we do not know each stop the read (fail-closed)',
  /0 weeks/.test(advRun(advData([])).err || '') && /no date/.test(advRun(advData([{ label: 'Jan 4', tiers: {} }])).err || '')
  && /unknown tier bucket atp2000/.test(advRun(advData([{ ...advWeek, tiers: { atp2000: [] } }])).err || ''));
check('advance source: one GET of the data file, parsed as JSON — remote content is never eval\'d',
  /fetch\(DATA_URL/.test(advSrc) && /data-atp\.js/.test(advSrc) && !/Function\(/.test(advSrc) && !/fetch\(SOURCE_URL/.test(advSrc));
check('advance source: every write is temp file + rename (a killed run never leaves half a shard)',
  !/writeFileSync\(OUT_JSON/.test(advSrc) && /renameSync\(tmp, OUT_JSON\)/.test(advSrc));
check('draws.yml: the season calendar is refreshed before the build, and the run-time copy is dropped before the rebase',
  dy.indexOf('node tools/draws/build-calendar.mjs') > 0 && dy.indexOf('node tools/draws/build-calendar.mjs') < dy.indexOf('tools/draws/build-draws.py --roster')
  && /git checkout -q -- tools\/draws/.test(dy));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
