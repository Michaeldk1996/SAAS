// Re-measures DB2_LN_PXT in bsp-consult-dashboard.html: how often players at each closing match price covered each line
// (owner 2026-12-12: a line is compared with players at the same price, not with the tour field). Runs the PAGE'S OWN
// tally (DatabaseTab.lnPxTally) in headless Chrome over the Lines roster, and
// rewrites the one constant line. Run by hand, then commit the page.
// Usage: CHROME_BIN=<chrome> node tools/build-lines-price-table.mjs --base http://localhost:8850/
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://localhost:8850/').replace(/\/?$/, '/'), MIN = 30;
const PAGE = new URL('../bsp-consult-dashboard.html', import.meta.url);
const ch = spawn(process.env.CHROME_BIN || 'google-chrome', ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--disable-gpu',
  '--no-sandbox', `--user-data-dir=${join(mkdtempSync(join(tmpdir(), 'lpt-')), 'u')}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const die = (m) => { try { ch.kill('SIGKILL'); } catch (e) { /* gone */ } console.error('build-lines-price-table FAILED: ' + m); process.exit(1); };
ch.on('error', e => die('Chrome did not start (' + e.message + ')'));
const port = await new Promise((res, rej) => { let s = ''; const t = setTimeout(() => rej(new Error('no DevTools port')), 30000);
  ch.stderr.on('data', d => { s += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)\//.exec(s); if (m) { clearTimeout(t); res(+m[1]); } }); }).catch(e => die(e.message));
const tg = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(tg.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
let id = 0; const wait = new Map();
const send = (method, params = {}) => new Promise(r => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
  // a signed-out visit is sent to auth.html: this read-only run stays on the page
  else if (m.method === 'Fetch.requestPaused') send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'Aborted' }); });
const E = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result.result.value; };
await send('Page.enable'); await send('Runtime.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*auth.html*', resourceType: 'Document' }, { urlPattern: '*verify.html*', resourceType: 'Document' }] });
await send('Page.navigate', { url: BASE + 'bsp-consult-dashboard.html' });
const t0 = Date.now();
while (!(await E(`!!(window.DatabaseTab && window.DatabaseTab.lnPxTally && window.H2HPage && window.H2HPage.priceJoin && typeof sfDbJoinLoad === 'function')`).catch(() => false))) {
  if (Date.now() - t0 > 120000) die('the page never exposed DatabaseTab.lnPxTally');
  await new Promise(r => setTimeout(r, 500));
}
const res = await E(`(async () => {
  const J = u => fetch(u).then(r => r.json());
  const [ratings, profiles, retired] = await Promise.all([J('./surface-ratings.json'), J('./player-profiles.json'), J('./retired-players.json')]);
  const byName = {}; for (const k of Object.keys(profiles.players)) { const p = profiles.players[k]; if (p && p.name != null && !(p.name in byName)) byName[p.name] = String(k); }
  const out0 = new Set(retired.retired.map(r => r && r.name).filter(Boolean));
  const roster = ratings.players.filter(p => !out0.has(p.name) && (byName[p.name] || p.key != null)).map(p => [p.name, byName[p.name] || String(p.key)]);   // the page's own rule (lnKeyForName)
  await sfDbJoinLoad();
  const acc = {}, failed = []; let players = 0;
  for (const [nm, k] of roster) {
    const ms = await loadCareerHistory(k).catch(() => null);
    if (!Array.isArray(ms) || !ms.length || !DatabaseTab.lnPxTally(nm, ms, acc)) { failed.push(nm); continue; }
    players++;
  }
  const out = {}, n = {};
  for (const f of ['bo3', 'bo5']) { const A = acc[f]; n[f] = 0;
    out[f] = { labels: A.labels, t: Array.from({ length: 20 }, (_, b) => { const row = A.t[b]; if (!row) return null;
      n[f] += Math.max(...row.filter(Boolean).map(c => c[1]));
      return A.labels.map((_, i) => { const c = row[i]; return c && c[1] >= ${MIN} ? Math.round(c[0] / c[1] * 1000) : -1; }); }) }; }
  return { out, players, failed, n };
})()`).catch(e => die(e.message));
try { ch.kill('SIGKILL'); } catch (e) { /* gone */ }
// a player whose matches did not load shifts every figure: fail, as the field builders do
if (res.failed.length) die(res.failed.length + ' roster player(s) not tallied: ' + res.failed.slice(0, 5).join('; '));
const html = readFileSync(PAGE, 'utf8'), re = /^  var DB2_LN_PXT=.*$/m;
if (!re.test(html)) die('the DB2_LN_PXT line was not found in the page');
writeFileSync(PAGE, html.replace(re, () => '  var DB2_LN_PXT=' + JSON.stringify(res.out) + ';'));
console.log(`lines-price-table: ${res.players} players · ${res.n.bo3} best-of-3 and ${res.n.bo5} best-of-5 priced matches -> DB2_LN_PXT`);
process.exit(0);
