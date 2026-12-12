#!/usr/bin/env node
// Prediction-market OPEN and CLOSE per finished ATP match, rebuilt from the venues' own history (founder 2026-12-12:
// "we really need accurate prices of opening and close, but the real opening, and keep the liquidity").
// Read-only: public Polymarket / Kalshi APIs (no key), writes one JSON file. Nothing on the site reads it.
//
//   open   the first price that HOLDS (three points in a row within 3 cents). A new Polymarket market sits on a
//          0.49–0.50 placeholder for some minutes before the real price arrives (measured 12 Dec 2026: 0.49, 0.50, 0.50,
//          then 0.685); when the first held price is that placeholder and another held price more than 5 cents away
//          appears within the hour, the open is that second one.
//   close  the last price at or before the ACTUAL start (captured-closes-pinnacle.json `trueStart`), never the venue's
//          scheduled one: on the first live run (12 Dec 2026, Kalshi) matches began a median 112 min before the scheduled
//          time for the 24 closes that read 95%+, and 171 min before it for the 88 with no close at all.
//          A match with no actual start gets an open (cut at the scheduled start) and NO close.
//   res    each price's own bucket width in seconds. The venues thin old history (Polymarket: 5-min for 60 days,
//          30-min for 90, then 3 h / 12 h), so a reader must filter on it; a 12-hour "close" is not a close.
//   money  Polymarket: the match-winner market's total traded, dollars (includes in-play); Kalshi: contracts traded.
//          tradedByPlayer: dollars traded on each player up to the start, from every trade (the recorder's rule,
//          market-live-backfill.mjs); null when the trade history could not be read whole.
//          Resting liquidity at the start is not in either venue's history; only the live recorder can keep it.
// The other player's price is 1 − this one (a mid, not a quote to bet at).
// Args: --days N (default 60) --board admin-log.json --starts captured-closes-pinnacle.json --out prediction-history.json
import fs from 'node:fs';
import { polyMatches, joinBoard, cardStartMs, ATP_SERIES } from './polymarket-volume.mjs';
import { kalshiMatches, KALSHI, SERIES } from './kalshi-volume.mjs';
import { polyHistory, kalshiPoint, getJson, rebuild, LOOKBACK_S } from './market-live-backfill.mjs';

const GAMMA = 'https://gamma-api.polymarket.com';
export const HOLD = 0.03, SEED = 0.015, JUMP = 0.05, SEED_WAIT_S = 3600, MAX_SPREAD = 0.10, RANGE_S = 14 * 86400;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const iso = (s) => new Date(s * 1000).toISOString();

export function realOpen(pts) {
  const ok = (pts || []).filter((x) => x && Number.isFinite(x.t) && x.p > 0 && x.p < 1).sort((a, b) => a.t - b.t);
  const holds = (i) => i + 2 < ok.length && Math.abs(ok[i + 1].p - ok[i].p) <= HOLD && Math.abs(ok[i + 2].p - ok[i].p) <= HOLD;
  const first = ok.findIndex((_, i) => holds(i));
  if (first < 0) return null;
  let pick = first;
  if (Math.abs(ok[first].p - 0.5) <= SEED) {
    const j = ok.findIndex((x, i) => i > first && x.t - ok[first].t <= SEED_WAIT_S && Math.abs(x.p - ok[first].p) > JUMP && holds(i));
    if (j >= 0) pick = j;
  }
  return { t: ok[pick].t, p: ok[pick].p, res: ok[pick].res ?? null, seedSkipped: pick !== first };
}
// The last point at or before the start, no older than 30 min or its own bucket width, whichever is longer
export function closeAt(pts, startS) {
  const ok = (pts || []).filter((x) => x && Number.isFinite(x.t) && x.t <= startS && x.p > 0 && x.p < 1).sort((a, b) => a.t - b.t);
  const x = ok[ok.length - 1];
  return x && startS - x.t <= Math.max(LOOKBACK_S, x.res || 0) ? { t: x.t, p: x.p, res: x.res ?? null } : null;
}
const side = (o, a, b) => (o ? { at: iso(o.t), [a]: r4(o.p), [b]: r4(1 - o.p), res: o.res, ...(o.seedSkipped ? { seedSkipped: true } : {}) } : null);

const flowOf = async (row, startS, get) => {
  try { const f = (await rebuild({ venue: row.venue, ref: row.ref, started_at: iso(startS) }, get)).flow; return f ? f.byName : null; } catch { return null; }
};

// The start to cut at: the actual one when we have it, else the venue's scheduled one (then there is no close)
const cut = (ek, schedS, actualOf) => { const a = Math.floor(actualOf(ek) / 1000); return Number.isFinite(a) ? { startS: a, actual: true } : { startS: schedS, actual: false }; };

export async function polyRows(board, startOf, cutoffMs, get = getJson, actualOf = () => NaN, nowMs = Date.now()) {
  // One week of listing dates per request run: Gamma answers HTTP 422 past offset 2000 (12 Dec 2026)
  const seen = new Map(), day = (ms) => new Date(ms).toISOString().slice(0, 10) + 'T00:00:00Z';
  for (let from = cutoffMs - 7 * 86400e3; from < nowMs; from += 7 * 86400e3) {
    for (let off = 0; off <= 2000; off += 100) {
      const page = await get(`${GAMMA}/events?series_id=${ATP_SERIES}&closed=true&limit=100&offset=${off}&order=startDate&ascending=false&start_date_min=${day(from)}&start_date_max=${day(from + 8 * 86400e3)}`);
      if (!Array.isArray(page)) throw new Error('closed events: not a list');
      for (const e of page) seen.set(e.slug, e);
      if (page.length < 100) break;
    }
  }
  const events = [...seen.values()];
  const bySlug = new Map(events.map((e) => [e.slug, e]));
  const { byEvent, ambiguous } = joinBoard(board, polyMatches(events), startOf);
  const rows = [];
  for (const [ek, j] of Object.entries(byEvent)) {
    const e = bySlug.get(j.slug), mk = e.markets.find((m) => String(m.question || '') === String(e.title || ''));
    const row = { event_key: ek, venue: 'polymarket', ref: j.slug, traded: j.volumeMl, tradedAllMarkets: j.volume };
    try {
      const [a, b] = JSON.parse(mk.outcomes), [tok] = JSON.parse(mk.clobTokenIds);
      const { startS, actual } = cut(ek, Math.floor((Date.parse(mk.gameStartTime || '') || Date.parse(e.startTime || '')) / 1000), actualOf);
      if (!Number.isFinite(startS)) throw new Error('no scheduled start');
      const from = Math.max(Math.floor(Date.parse(mk.createdAt || e.createdAt || '') / 1000) || 0, startS - RANGE_S);
      const pts = await polyHistory(tok, from, startS, get);
      Object.assign(row, { start: iso(startS), startSource: actual ? 'actual' : 'scheduled', open: side(realOpen(pts), a, b), close: actual ? side(closeAt(pts, startS), a, b) : null, points: pts.length });
      row.tradedByPlayer = await flowOf(row, startS, get);
    } catch (err) { row.why = String(err.message || err).slice(0, 120); }
    rows.push(row);
  }
  return { rows, ambiguous, listed: events.length };
}

export async function kalshiRows(board, startOf, cutoffMs, get = getJson, actualOf = () => NaN) {
  const markets = [];
  for (const st of ['settled', 'closed']) {
    let cursor = '';
    for (let i = 0; i < 50; i++) {
      const pg = await get(`${KALSHI}/markets?series_ticker=${SERIES}&limit=1000&status=${st}&min_close_ts=${Math.floor(cutoffMs / 1000)}${cursor ? '&cursor=' + cursor : ''}`);
      markets.push(...(pg.markets || []));
      cursor = pg.cursor || '';
      if (!cursor || !(pg.markets || []).length) break;
    }
  }
  const byTicker = new Map(markets.map((m) => [m.ticker, m]));
  const ms = kalshiMatches(markets);
  const bySlug = new Map(ms.map((m) => [m.slug, m]));
  const { byEvent, ambiguous } = joinBoard(board, ms, startOf);
  const rows = [];
  for (const [ek, j] of Object.entries(byEvent)) {
    const m = bySlug.get(j.slug), tk = m.tickers[0], [a, b] = [m.a, m.b];
    const row = { event_key: ek, venue: 'kalshi', ref: j.slug, traded: m.volume };
    try {
      const { startS, actual } = cut(ek, Math.floor(m.startMs / 1000), actualOf);
      if (!Number.isFinite(startS)) throw new Error('no scheduled start');
      const from = Math.max(Math.floor(Date.parse(byTicker.get(tk).open_time || '') / 1000) || 0, startS - RANGE_S);
      const hour = await get(`${KALSHI}/series/${SERIES}/markets/${tk}/candlesticks?start_ts=${from}&end_ts=${startS}&period_interval=60`);
      const pts = (hour.candlesticks || []).map((c) => {
        const bid = Number(c.yes_bid && c.yes_bid.close_dollars), ask = Number(c.yes_ask && c.yes_ask.close_dollars);
        return bid > 0 && ask < 1 && ask - bid >= 0 && ask - bid <= MAX_SPREAD ? { t: c.end_period_ts, p: r4((bid + ask) / 2), res: 3600 } : null;   // a one-sided or wide book is not a price
      }).filter(Boolean);
      let fine = null;
      try { fine = kalshiPoint((await get(`${KALSHI}/series/${SERIES}/markets/${tk}/candlesticks?start_ts=${startS - LOOKBACK_S}&end_ts=${startS}&period_interval=1`)).candlesticks, startS); } catch { fine = null; }
      const close = fine && fine.ask - fine.bid <= MAX_SPREAD ? { t: fine.t, p: fine.mid, res: 60 } : closeAt(pts, startS);
      Object.assign(row, { start: iso(startS), startSource: actual ? 'actual' : 'scheduled', open: side(realOpen(pts), a, b), close: actual ? side(close, a, b) : null, points: pts.length });
      row.tradedByPlayer = await flowOf(row, startS, get);
    } catch (err) { row.why = String(err.message || err).slice(0, 120); }
    rows.push(row);
  }
  return { rows, ambiguous, listed: ms.length };
}

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const days = Number(arg('--days', '60')), boardPath = arg('--board', 'admin-log.json'), outPath = arg('--out', 'prediction-history.json');
  const { berlinWallMs } = await import(new URL('../berlin-time.js', import.meta.url)).then((m) => m.default || m);
  const cutoffMs = Date.now() - days * 86400e3, cutDay = new Date(cutoffMs).toISOString().slice(0, 10);
  const flags = Object.values(JSON.parse(fs.readFileSync(boardPath, 'utf8')).flags || {});
  const board = flags.filter((f) => f && f.key && f.p1 && f.p2 && String(f.date) >= cutDay).map((f) => ({ id: String(f.key), p1: f.p1, p2: f.p2, date: f.date }));
  const startOf = (m) => cardStartMs(m, berlinWallMs);
  const starts = new Map();
  try { for (const r of JSON.parse(fs.readFileSync(arg('--starts', 'captured-closes-pinnacle.json'), 'utf8')).rows || []) if (r && r.trueStart) starts.set(String(r.eventKey), Date.parse(r.trueStart)); } catch { /* no file: every row is 'scheduled', no closes */ }
  const actualOf = (ek) => (starts.has(String(ek)) ? starts.get(String(ek)) : NaN);
  const out = { generatedAt: new Date().toISOString(), days, cards: board.length, venues: {}, rows: [] };
  for (const [name, fn] of [['polymarket', polyRows], ['kalshi', kalshiRows]]) {
    try {
      const v = await fn(board, startOf, cutoffMs, getJson, actualOf);
      out.rows.push(...v.rows);
      const has = (k, max) => v.rows.filter((r) => r[k] && (max == null || (r[k].res != null && r[k].res <= max))).length;
      out.venues[name] = { listed: v.listed, joined: v.rows.length, ambiguous: v.ambiguous, failed: v.rows.filter((r) => r.why).length, actualStart: v.rows.filter((r) => r.startSource === 'actual').length,
        open: has('open'), close: has('close'), closeWithin5Min: has('close', 300), closeWithin30Min: has('close', 1800) };
    } catch (e) { out.venues[name] = { error: String(e.message || e).slice(0, 200) }; console.log(`::warning::${name}: ${out.venues[name].error}`); }
    console.log(name, JSON.stringify(out.venues[name]));
  }
  fs.writeFileSync(outPath, JSON.stringify(out));
  if (Object.values(out.venues).every((v) => v.error)) process.exit(1);
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
