// Market context books (owner 2026-12-12): the Model page's Soft / Sharp rows read the match's lazy odds shard
// (odds/{eventKey}.json → chart.books), never the api-tennis bookOpens / bookNow record.
//   Soft  = Bet365 (odds-api.io); Superbet only when Bet365 has no price. Open and now from the same book.
//   Sharp = "Pinnacle": the Pinnacle +30s series, else Bet105 ÷ EDGE_B105_K. Both legs from one source.
// The SHIPPED functions run for real (cut out of bsp-consult-dashboard.html). Rules: .claude/rules/stennisfy-model.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const PH = createRequire(import.meta.url)('../price-history-box.js');

const HERE = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(HERE, '..', 'bsp-consult-dashboard.html'), 'utf8');
function fn(name) {
  const at = html.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, 'function ' + name + ' is in the dashboard');
  let depth = 0, i = html.indexOf('{', at);
  for (; i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) break; }
  return html.slice(at + 1, i + 1);
}
const K = html.match(/\nconst EDGE_B105_K = [0-9.]+;/);
assert.ok(K, 'EDGE_B105_K');
const SOFT = html.match(/\nconst EDGE_SOFT_SERIES = [^\n]+;/), SHARP = html.match(/\nconst EDGE_SHARP_SERIES = [^\n]+;/);
assert.ok(SOFT && SHARP, 'EDGE_SOFT_SERIES / EDGE_SHARP_SERIES');
const ctx = { ocsNameKey: n => String(n || '').split(' ').pop().toLowerCase(), _oddsShards: {}, eventKeyOfMatch: m => String(m.id).slice(String(m.id).indexOf('-') + 1) };
vm.createContext(ctx);
vm.runInContext(['const edgeShardLast = {};', 'const edgeB105Hist = {};', fn('edgeB105HistShard'), K[0], SOFT[0], SHARP[0], fn('edgeSeriesQuote'), fn('edgeShardOf'), fn('edgeSoftBook'), fn('edgeSharpLine')].join('\n')
  + '\nthis.API = { reset: () => { for (const k in edgeShardLast) delete edgeShardLast[k]; for (const k in edgeB105Hist) delete edgeB105Hist[k]; }, edgeB105Hist, edgeB105HistShard, edgeSeriesQuote, edgeShardOf, edgeSoftBook, edgeSharpLine };', ctx);
const { edgeSoftBook, edgeSharpLine, edgeShardOf } = ctx.API;

let n = 0;
const ok = (name, f) => { f(); n++; console.log('ok - ' + name); };
const S = (p1, p2) => ({ p1, p2 });
const M = { id: 'upcoming-77' };
const withShard = books => { ctx.API.reset(); ctx._oddsShards['77'] = books === null ? null : (books === undefined ? undefined : { chart: { books } }); if (books === undefined) delete ctx._oddsShards['77']; return M; };
const flat = q => q && [q.p1, q.p2, q.seenAt];

ok('Bet365 over Superbet: the open is Bet365’s own first price, although Superbet opened an hour earlier', () => {
  const b = edgeSoftBook(withShard({
    'Superbet': S([['2026-12-10T22:29:53.884Z', 1.47], ['2026-12-10T22:31:52.719Z', 1.45]], [['2026-12-10T22:29:53.884Z', 2.55], ['2026-12-10T22:31:52.719Z', 2.6]]),
    'Bet365 (odds-api.io)': S([['2026-12-10T23:27:10.377Z', 1.44], ['2026-12-11T06:53:53.524Z', 1.36]], [['2026-12-10T23:27:10.377Z', 2.62], ['2026-12-11T06:53:53.524Z', 3]]),
  }));
  assert.equal(b.name, 'Bet365');
  assert.deepEqual(flat(b.open), [1.44, 2.62, '2026-12-10T23:27:10.377Z']);
  assert.deepEqual(flat(b.now), [1.36, 3, '2026-12-11T06:53:53.524Z']);
});
ok('Superbet only when Bet365 has no price', () => {
  const b = edgeSoftBook(withShard({ 'Superbet': S([['2026-12-10T22:29:53.884Z', 1.47]], [['2026-12-10T22:29:53.884Z', 2.55]]) }));
  assert.equal(b.name, 'Superbet');
  assert.deepEqual(flat(b.open), [1.47, 2.55, '2026-12-10T22:29:53.884Z']);
  assert.deepEqual(flat(b.now), flat(b.open), 'one point: now = open');
});
ok('no soft book: an empty chart, a shard that is null, a shard not loaded yet', () => {
  assert.equal(edgeSoftBook(withShard({})), null);
  assert.equal(edgeSoftBook(withShard(null)), null);
  assert.equal(edgeSoftBook(withShard(undefined)), null);
  assert.equal(edgeShardOf(M), null);
  assert.equal(edgeSoftBook(null), null);
});
ok('one leg only is no quote, and Bet365 with one leg falls to Superbet', () => {
  assert.equal(edgeSoftBook(withShard({ 'Bet365 (odds-api.io)': S([['2026-12-10T23:27:10.377Z', 1.44]], []) })), null);
  const b = edgeSoftBook(withShard({ 'Bet365 (odds-api.io)': S([['2026-12-10T23:27:10.377Z', 1.44]], []), 'Superbet': S([['2026-12-10T22:29:53.884Z', 1.47]], [['2026-12-10T22:29:53.884Z', 2.55]]) }));
  assert.equal(b.name, 'Superbet');
});
ok('a price below 1.01 is not a price', () => {
  assert.equal(edgeSoftBook(withShard({ 'Superbet': S([['2026-12-10T22:29:53.884Z', 1]], [['2026-12-10T22:29:53.884Z', 2.55]]) })), null);
});
ok('the api-tennis soft books are never the soft book', () => {
  assert.equal(edgeSoftBook(withShard({ '1xBet': S([['2026-12-11T23:26:11Z', 1.68]], [['2026-12-11T23:26:11Z', 2.18]]), 'Betano': S([['2026-12-11T23:26:11Z', 1.67]], [['2026-12-11T23:26:11Z', 2.22]]),
    'Betfair Sportsbook (api-tennis)': S([['2026-12-11T23:26:11Z', 1.67]], [['2026-12-11T23:26:11Z', 2.25]]), 'bet365 (api-tennis)': S([['2026-12-11T23:26:11Z', 1.66]], [['2026-12-11T23:26:11Z', 2.1]]) })), null);
});
ok('legs that changed at different times: the open stamp is the later first point, the now stamp the later last point', () => {
  const b = edgeSoftBook(withShard({ 'Bet365 (odds-api.io)': S([['2026-12-10T23:27:10.000Z', 1.44]], [['2026-12-10T23:27:12.000Z', 2.62], ['2026-12-11T06:00:00.000Z', 2.7]]) }));
  assert.deepEqual(flat(b.open), [1.44, 2.62, '2026-12-10T23:27:12.000Z']);
  assert.deepEqual(flat(b.now), [1.44, 2.7, '2026-12-11T06:00:00.000Z']);
});
ok('Sharp is named Pinnacle: the Pinnacle +30s series first', () => {
  const s = edgeSharpLine(withShard({ 'Pinnacle +30s': S([['2026-12-10T23:00:00Z', 1.5], ['2026-12-11T01:00:00Z', 1.48]], [['2026-12-10T23:00:00Z', 2.7], ['2026-12-11T01:00:00Z', 2.76]]),
    'Bet105': S([['2026-12-10T22:00:00Z', 1.4]], [['2026-12-10T22:00:00Z', 2.9]]) }));
  assert.equal(s.name, 'Pinnacle'); assert.equal(s.source, 'Pinnacle +30s');
  assert.deepEqual(flat(s.open), [1.5, 2.7, '2026-12-10T23:00:00Z']);
  assert.deepEqual(flat(s.now), [1.48, 2.76, '2026-12-11T01:00:00Z']);
});
ok('Sharp falls to Bet105 with its fixed cut removed (÷ 0.9956), never to Bet365', () => {
  const s = edgeSharpLine(withShard({ 'Bet105': S([['2026-12-10T22:00:00Z', 1.9912]], [['2026-12-10T22:00:00Z', 1.9912]]),
    'Bet365 (odds-api.io)': S([['2026-12-10T23:27:10.377Z', 1.44]], [['2026-12-10T23:27:10.377Z', 2.62]]) }));
  assert.equal(s.name, 'Pinnacle'); assert.equal(s.source, 'Bet105');
  assert.ok(Math.abs(s.open.p1 - 2) < 1e-9 && Math.abs(s.now.p2 - 2) < 1e-9);
  assert.equal(edgeSharpLine(withShard({ 'Bet365 (odds-api.io)': S([['2026-12-10T23:27:10.377Z', 1.44]], [['2026-12-10T23:27:10.377Z', 2.62]]) })), null);
  assert.equal(edgeSharpLine(withShard({})), null);
});
ok('the shard cache is not altered by a read', () => {
  const books = { 'Bet105': S([['2026-12-10T22:00:00Z', 1.9912]], [['2026-12-10T22:00:00Z', 1.9912]]) };
  edgeSharpLine(withShard(books));
  assert.equal(books.Bet105.p1[0][1], 1.9912);
});
// Owner 2026-12-12: "make sure the price of Pinnacle (Bet105 without the margin) will be there once we catch it" —
// the 15-minute file can be an hour behind, so the page reads the recorder's own rows while the file has no sharp line.
const PAYLOAD = { stream: [{ side: 'landaluce', at: '2026-12-12T05:00:00Z', price: 1.9912 }, { side: 'sakamoto', at: '2026-12-12T05:00:01Z', price: 1.9912 },
  { side: 'landaluce', at: '2026-12-12T06:00:00Z', price: 1.5 }, { side: 'sakamoto', at: '2026-12-12T06:00:00Z', price: 2.6 },
  { side: 'landaluce', at: '2026-12-12T09:00:00Z', price: 1.2 }], poller: [], fixtures: [] };
const MM = { id: 'upcoming-77', p1: 'M. Landaluce', p2: 'R. Sakamoto' };
ok('the recorder rows fill Sharp when the file has no sharp line: first rows = open, last = now, cut removed, nothing after the start', () => {
  withShard({});
  ctx.API.edgeB105Hist[MM.id] = { at: 0, shard: ctx.API.edgeB105HistShard(PAYLOAD, MM, PH, Date.parse('2026-12-12T08:00:00Z')) };
  const s = edgeSharpLine(MM);
  assert.equal(s.name, 'Pinnacle');
  assert.ok(Math.abs(s.open.p1 - 2) < 1e-9 && Math.abs(s.open.p2 - 2) < 1e-9);
  assert.equal(s.open.seenAt, '2026-12-12T05:00:01.000Z');
  assert.ok(Math.abs(s.now.p1 - 1.5 / 0.9956) < 1e-9 && Math.abs(s.now.p2 - 2.6 / 0.9956) < 1e-9, 'the 09:00 row is after the start');
});
ok('the file’s own sharp line wins over the recorder rows; one side only is no line', () => {
  withShard({ 'Pinnacle +30s': S([['2026-12-10T23:00:00Z', 1.5]], [['2026-12-10T23:00:00Z', 2.7]]) });
  ctx.API.edgeB105Hist[MM.id] = { at: 0, shard: ctx.API.edgeB105HistShard(PAYLOAD, MM, PH, NaN) };
  assert.equal(edgeSharpLine(MM).source, 'Pinnacle +30s');
  withShard({});
  ctx.API.edgeB105Hist[MM.id] = { at: 0, shard: ctx.API.edgeB105HistShard({ stream: PAYLOAD.stream.filter(r => r.side === 'landaluce') }, MM, PH, NaN) };
  assert.equal(edgeSharpLine(MM), null);
});
// Owner 2026-12-12: "make it refresh by itself while I'm on the page" — once a minute, only while the Model page is the
// one on screen, the browser tab is visible and no pop-up is open.
ok('the Model page repaints itself each minute, only when it is on screen with no pop-up open', () => {
  assert.match(html, /setInterval\(edgeAutoTick, 60e3\)/);
  const run = (over) => {
    const st = Object.assign({ page: true, hidden: false, pop: false, id: 'upcoming-77' }, over), calls = [];
    const c = { edgeCurrentId: st.id, renderEdgeModel: id => calls.push(id),
      document: { hidden: st.hidden, querySelector: q => q.includes('data-page="edge"') ? (st.page ? {} : null) : (st.pop ? {} : null) } };
    vm.createContext(c); vm.runInContext(fn('edgeAutoTick') + '\nedgeAutoTick();', c);
    return calls;
  };
  assert.deepEqual(run({}), ['upcoming-77']);
  assert.deepEqual(run({ page: false }), [], 'another page is on screen');
  assert.deepEqual(run({ hidden: true }), [], 'the browser tab is in the background');
  assert.deepEqual(run({ pop: true }), [], 'a pop-up is open');
  assert.deepEqual(run({ id: null }), [], 'no match chosen');
});
assert.equal(n, 13);
console.log(`market-context books: ${n} checks passed`);
