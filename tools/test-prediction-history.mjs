// tools/prediction-history.mjs — the open / close rules on fixed venue answers (founder 2026-12-12).
import test from 'node:test';
import assert from 'node:assert/strict';
import { realOpen, closeAt, polyRows, kalshiRows } from './prediction-history.mjs';

const T = 1796940300;                       // the first 5-min point of atp-batalla-meza-2026-12-11 (measured 12 Dec 2026)
const P = (ps, step = 300, res = 300) => ps.map((p, i) => ({ t: T + i * step, p, res }));
const REAL = [0.49, 0.5, 0.5, 0.685, 0.705, 0.7, 0.71, 0.715, 0.65, 0.69, 0.69];

test('realOpen: the 0.50 placeholder is skipped for the first price that holds after it (the measured market)', () => {
  assert.deepEqual(realOpen(P(REAL)), { t: T + 900, p: 0.685, res: 300, seedSkipped: true });
});
test('realOpen: a match that really is 50/50 keeps 0.50; a market that opens off 0.50 takes its first held price', () => {
  assert.deepEqual(realOpen(P([0.5, 0.5, 0.505, 0.51, 0.5])), { t: T, p: 0.5, res: 300, seedSkipped: false });
  assert.deepEqual(realOpen(P([0.31, 0.3, 0.3])), { t: T, p: 0.31, res: 300, seedSkipped: false });
});
test('realOpen: one stray print is not an open; a move more than an hour after the placeholder is a move, not the open', () => {
  assert.equal(realOpen(P([0.96, 0.4, 0.7])), null);
  assert.deepEqual(realOpen(P([0.96, 0.62, 0.63, 0.62])).p, 0.62);
  assert.equal(realOpen(P([0.5, 0.5, 0.5, 0.7, 0.7, 0.7], 1800)).p, 0.5);
});
test('closeAt: the last point at or before the start; never a later one; never a stale one', () => {
  const pts = P(REAL);
  assert.deepEqual(closeAt(pts, T + 1500 + 10), { t: T + 1500, p: 0.7, res: 300 });
  assert.equal(closeAt(pts, T - 1), null);
  assert.equal(closeAt(pts, T + 3000 + 1801), null, 'older than 30 min is not a close');
  assert.deepEqual(closeAt(P([0.4], 0, 43200), T + 40000), { t: T, p: 0.4, res: 43200 }, 'a coarse point is kept WITH its width, for the reader to filter');
});
test('CONTROL: without the placeholder rule the open would be the placeholder', () => {
  assert.equal(realOpen(P(REAL.slice(0, 3))).p, 0.49);
});

const board = [{ id: 'k1', p1: 'O. Roca Batalla', p2: 'A. Guillen Meza', date: '2026-12-11' }];
const startOf = () => Date.parse('2026-12-11T17:30:00Z'), START = Date.parse('2026-12-11T17:30:00Z') / 1000;
const actualOf = () => START * 1000, NOW = Date.parse('2026-12-12T08:00:00Z');
test('polyRows (fixed answers): joined card → real open, close before the start, traded money, the other side = 1 − p', async () => {
  const urls = [];
  const get = async (u) => {
    urls.push(u);
    if (u.includes('/events?')) return [{ slug: 'atp-batalla-meza-2026-12-11', title: 'Rio: Oriol Roca Batalla vs Alvaro Guillen Meza', volume: 51829, startDate: '2026-12-10T22:05:18Z', closed: true,
      markets: [{ question: 'Rio: Oriol Roca Batalla vs Alvaro Guillen Meza', outcomes: '["Oriol Roca Batalla", "Alvaro Guillen Meza"]', clobTokenIds: '["11","22"]',
        gameStartTime: '2026-12-11 17:30:00+00', createdAt: '2026-12-10T22:05:05Z', volumeNum: 51546, conditionId: '0xc' }] }];
    if (u.includes('/v2/trades')) return { data: [{ outcome: 'Oriol Roca Batalla', side: 'BUY', size: 100, price: 0.7, timestamp: START - 60 },
      { outcome: 'Alvaro Guillen Meza', side: 'BUY', size: 10, price: 0.3, timestamp: START - 60 },
      { outcome: 'Oriol Roca Batalla', side: 'BUY', size: 999, price: 0.9, timestamp: START + 60 }], pagination: { has_more: false } };
    return { data: [...P(REAL), { t: START - 600, p: 0.665, res: 300 }, { t: START + 300, p: 0.9, res: 300 }].map((x) => ({ timestamp: x.t, price: x.p, resolution_seconds: x.res })), pagination: { has_more: false } };
  };
  const { rows } = await polyRows(board, startOf, Date.parse('2026-11-01T00:00:00Z'), get, actualOf, NOW);
  const lists = urls.filter((u) => u.includes('closed=true'));
  assert.ok(lists.length > 1 && lists.every((u) => /start_date_min=\d{4}-\d\d-\d\dT00:00:00Z&start_date_max=/.test(u)) && rows.length === 1, 'listed week by week, the same match never twice');
  assert.equal(rows[0].startSource, 'actual');
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.deepEqual([r.event_key, r.venue, r.ref, r.traded], ['k1', 'polymarket', 'atp-batalla-meza-2026-12-11', 51546]);
  assert.deepEqual(r.open, { at: new Date((T + 900) * 1000).toISOString(), 'Oriol Roca Batalla': 0.685, 'Alvaro Guillen Meza': 0.315, res: 300, seedSkipped: true });
  assert.deepEqual([r.close['Oriol Roca Batalla'], r.close.at], [0.665, new Date((START - 600) * 1000).toISOString()]);
  assert.deepEqual(r.tradedByPlayer, { 'Oriol Roca Batalla': 70, 'Alvaro Guillen Meza': 3 }, 'per player, the in-play trade left out');
  assert.ok(urls.filter((u) => u.includes('prices-history')).every((u) => u.includes(`end=${START + 1}`)), 'nothing past the start is asked for');
});
test('kalshiRows (fixed answers): a wide or one-sided hour is not a price; the 1-min candle before the start is the close', async () => {
  const C = (end, bid, ask) => ({ end_period_ts: end, yes_bid: { close_dollars: String(bid) }, yes_ask: { close_dollars: String(ask) } });
  const get = async (u) => {
    if (u.includes('/markets?')) return u.includes('status=settled') ? { markets: [
      { event_ticker: 'EV', ticker: 'EV-BAT', yes_sub_title: 'Oriol Roca Batalla', occurrence_datetime: '2026-12-11T17:30:00Z', open_time: '2026-12-10T20:00:00Z', volume_fp: '100' },
      { event_ticker: 'EV', ticker: 'EV-MEZ', yes_sub_title: 'Alvaro Guillen Meza', occurrence_datetime: '2026-12-11T17:30:00Z', open_time: '2026-12-10T20:00:00Z', volume_fp: '50' }] } : { markets: [] };
    if (u.includes('period_interval=60')) return { candlesticks: [C(START - 18000, 0.04, 0.96), C(START - 14400, 0.66, 0.70), C(START - 10800, 0.67, 0.69), C(START - 7200, 0.68, 0.70)] };
    return { candlesticks: [C(START - 60, 0.66, 0.67)] };
  };
  const { rows } = await kalshiRows(board, startOf, Date.parse('2026-11-01T00:00:00Z'), get, actualOf);
  const sched = (await kalshiRows(board, startOf, Date.parse('2026-11-01T00:00:00Z'), get)).rows[0];
  assert.deepEqual([sched.startSource, sched.close, !!sched.open], ['scheduled', null, true], 'no actual start: an open, never a close');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].open['Oriol Roca Batalla'], rows[0].open.res, rows[0].traded], [0.68, 3600, 150]);
  assert.deepEqual([rows[0].close['Oriol Roca Batalla'], rows[0].close.res], [0.665, 60]);
});
