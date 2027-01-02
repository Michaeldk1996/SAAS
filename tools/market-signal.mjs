// Published with each board, from the gated checkout. Only public inputs go into this
// projection. The members' model and live prediction markets have separate readers.
import fs from 'node:fs';
import { productRules, boardEngine } from './product-rules.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eloKey } from './build-elo-key-conflicts.mjs';
import { cardKey, nameKey } from './value-backtest.mjs';
import { pinnacleFromBet105 } from '../stennisfy-drops/archive.mjs';
import { berlinWallMs } from '../berlin-time.js';

export const policy = {
  bookmakerOrder: ['Bet365', 'Superbet'],
  maxEloAgeDays: null, // breaks in publication do not expire a player's last pre-match rating
  eloScale: 400,
};

const DAY = 86400000;
const iso = v => String(v ?? '').slice(0, 10);
function day(value) {
  const d = iso(value), n = Date.parse(d + 'T00:00:00Z');
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === d ? n / DAY : NaN;
}
const valid = n => Number.isFinite(n) && n > 0;
const ambiguous = (report, key) => report?.ambiguous?.includes(key);
function fromReport(report, key, slot, current) {
  const overall = report.ratings[key];
  if (!valid(overall)) return null;
  if (slot === 'all') return overall;
  if (report.surface?.[slot]) return report.surface[slot][key];
  // Early archives lack surfaces. Never use a later edition to fill one.
  if (report.taLastUpdate && report.taLastUpdate === current?.taLastUpdate) return current.elo?.[key]?.[slot]?.rating;
}

function ratings(m, { current, history, conflicts }, rules) {
  const done = !!m.finalScore, date = day(m.date);
  const eligible = n => n < date && (rules.maxEloAgeDays == null || date - n <= rules.maxEloAgeDays);
  const reports = done ? (history?.snapshots ?? []).filter(r => r?.ratings && eligible(day(r.asOf))
    && (!r.taLastUpdate || day(r.taLastUpdate) < date)).sort((a, b) => day(b.asOf) - day(a.asOf)) : [];
  function one(name, slot) {
    const key = eloKey(name);
    if (!key || conflicts?.[key] || /^[a-z]{2,}\.\s/i.test(String(name).trim())) return null;
    const surname = key.split('|')[0], last = current?.lastKnown?.[key];
    const record = (rating, when) => valid(rating) ? { rating, date: iso(when) || null } : null;
    if (!done) {
      if (ambiguous(current, key)) return null;
      const live = current?.elo?.[key] ?? current?.bySurnameElo?.[surname];
      return record(live?.[slot]?.rating, current?.taLastUpdate) ?? record(last?.[slot]?.rating, last?.report ?? last?.fetched);
    }
    if (!conflicts) return null;
    const lastDate = last?.report ?? last?.fetched;
    const carry = eligible(day(lastDate)) ? record(last?.[slot]?.rating, lastDate) : null;
    let exact = false;
    for (const r of reports) {
      if (ambiguous(r, key)) return null;
      if (carry && day(lastDate) > day(r.asOf)) return carry;
      if (r.ratings[key] == null) continue;
      exact = true;
      const hit = record(fromReport(r, key, slot, current), r.asOf);
      if (hit) return hit;
    }
    if (carry || exact || !reports.length) return carry;
    // A unique surname in the latest eligible report is a last resort only.
    const r = reports[0], hits = Object.keys(r.ratings).filter(k => k.split('|')[0] === surname);
    if (hits.length !== 1 || conflicts[hits[0]] || ambiguous(r, hits[0])) return null;
    return record(fromReport(r, hits[0], slot, current), r.asOf);
  }
  function estimate(slot) {
    if (!slot) return null;
    const a = one(m.p1, slot), b = one(m.p2, slot);
    if (!a || !b) return null;
    const pct = 100 / (1 + 10 ** ((b.rating - a.rating) / rules.eloScale));
    return pct > 0 && pct < 100 ? { pct, dates: [a.date, b.date] } : null;
  }
  const overall = estimate('all'), surface = estimate(String(m.surface || '').toLowerCase());
  const dates = [overall, surface].flatMap(r => r?.dates ?? []).map(day).filter(Number.isFinite);
  return { overall, surface, ageDays: done && dates.length ? date - Math.min(...dates) : null };
}

function cardFor(m, cards) {
  const k = cardKey(m.date, m.p1, m.p2);
  if (!k || !cards) return null;
  let c = cards[k];
  if (!c && Number.isFinite(day(m.date))) {
    const near = [-1, 1].map(d => cards[iso(new Date((day(m.date) + d) * DAY).toISOString()) + k.slice(10)]).filter(Boolean);
    if (near.length === 1) c = near[0];
  }
  const a = c?.sides?.[nameKey(m.p1)], b = c?.sides?.[nameKey(m.p2)];
  return a && b ? { a, b, book: String(c.book).toLowerCase(), startTs: c.startTs } : null;
}

function cutoff(m, card) {
  for (const t of [card?.startTs, m.pinClose?.startTs, m.startTs]) {
    const ms = Date.parse(t || '');
    if (Number.isFinite(ms)) return ms;
  }
  const ms = berlinWallMs(m.date, m.time);
  return ms % DAY === 2 * 3600000 ? NaN : ms; // api-tennis's unknown-time placeholder
}

function pair(p1, p2) {
  if (![p1, p2].every(v => Number.isFinite(v) && v >= 1.01) || 1 / p1 + 1 / p2 > 1.20) return null;
  return { p1, p2, pct: 100 * (1 / p1) / (1 / p1 + 1 / p2) };
}
function point(series, done, cut) {
  let selected;
  for (const pt of Array.isArray(series) ? series : []) {
    if (!Array.isArray(pt) || !Number.isFinite(pt[1]) || pt[1] < 1.01) continue;
    const t = Date.parse(pt[0]);
    if (!Number.isFinite(t) || t > cut) continue;
    if (!selected || (done ? t >= selected.t : t < selected.t)) selected = { t, value: pt[1] };
  }
  return selected?.value;
}

export function marketSignal(m, inputs, rules = policy) {
  const done = !!m.finalScore, stage = done ? 'close' : 'open';
  const card = cardFor(m, inputs.cards), cut = cutoff(m, card);
  const read = quote => pair(quote?.p1, quote?.p2);
  const fromCard = name => card?.book === name ? pair(card.a[stage], card.b[stage]) : null;
  function chart(name) {
    // Only the Bet105 series is guaranteed pre-match without a verified start.
    if (done && !Number.isFinite(cut) && name !== 'Bet105') return null;
    for (const data of [inputs.chart, m.oddsMovement?.chart]) {
      const line = data?.books?.[name];
      if (!line) continue;
      const p = pair(point(line.p1, done, cut), point(line.p2, done, cut));
      if (p) return p;
    }
    return null;
  }
  const real = done ? read(m.pinClose) : read(m.pinnacleOpen) ?? fromCard('pinnacle+30') ?? chart('Pinnacle +30s');
  const proxy = !real && (fromCard('bet105') ?? chart('Bet105'));
  const pin = real ?? (proxy ? pair(pinnacleFromBet105(proxy.p1), pinnacleFromBet105(proxy.p2)) : null);
  const pinnacle = pin && { label: 'Pinnacle', ...pin, source: real ? 'Pinnacle ' + stage : 'Pinnacle equivalent · adjusted pre-match price' };
  let book = null;
  for (const label of rules.bookmakerOrder) {
    const key = label.toLowerCase();
    const stored = (q, fallback) => String(q?.book ?? q?.bookmaker ?? fallback).toLowerCase() === key ? read(q) : null;
    // seenAt on apiTennisClose is retrieval time, not the time of the quote.
    const saved = done ? stored(m.apiTennisClose, 'bet365') ?? stored(m.closingOdds)
      : stored(m.bookOpens?.[key], key) ?? stored(m.bookOpens?.[label], key) ?? stored(m.openingOdds);
    const quote = saved ?? fromCard(key) ?? chart(key === 'bet365' ? 'Bet365 (odds-api.io)' : label);
    if (quote) {
      book = { label, ...quote, source: label + ' · ' + (saved ? 'stored ' + stage : done ? 'pre-match price' : 'first recorded price') };
      break;
    }
  }
  return { v: 1, stage, pinnacle, book, tick: done ? real?.pct ?? null : pin?.pct ?? null, elo: ratings(m, inputs, rules) };
}

export function publishSignals(site, rules = policy) {
  const load = file => {
    const src = path.join(site, file);
    return fs.existsSync(src) ? JSON.parse(fs.readFileSync(src, 'utf8')) : null;
  };
  const matches = load('matches.json');
  if (!Array.isArray(matches)) throw new Error('Expected a match array');
  const inputs = {
    current: load('elo-ratings.json'), history: load('elo-history.json'),
    conflicts: load('elo-key-conflicts.json')?.conflicts, cards: load('odds-card-state.json')?.byKey,
  };
  const config = productRules();
  const facts = boardEngine(matches,inputs.cards,config);
  let count = 0;
  for (const m of matches) {
    if (!m?.p1 || !m.p2) continue;
    const key = String(m.id ?? '').replace(/^[^-]+-/, '');
    const odds = /^(?:\d+|[a-f0-9]{32})$/i.test(key) ? load('odds/' + key + '.json') : null;
    const chart = String(odds?.eventKey ?? key) === key ? odds?.chart : null;
    m.marketSignal = marketSignal(m, { ...inputs, chart }, rules);
    m.matchFacts = facts(m,chart);
    count++;
  }
  const configPath = path.join(site,'product-rules.json');
  fs.writeFileSync(configPath+'.tmp', JSON.stringify(config));
  fs.renameSync(configPath+'.tmp',configPath);
  // Inline the exact tier table for the web boot path. No extra request at login.
  const auth = path.join(site, 'auth.js');
  if (fs.existsSync(auth)) {
    const src = fs.readFileSync(auth,'utf8');
    const {ranks, access, requiresDeadline,service} = config;
    const js = src.replace('/* PUBLISHED_ACCESS */ null', JSON.stringify({ranks, access, requiresDeadline,service}));
    fs.writeFileSync(auth+'.tmp',js);
    fs.renameSync(auth+'.tmp',auth);
  }
  if (!count) return;
  const target = path.join(site, 'matches.json');
  fs.writeFileSync(target + '.tmp', JSON.stringify(matches));
  fs.renameSync(target + '.tmp', target);
  console.log('Market Signal v1 published for ' + count + ' matches');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) publishSignals(process.argv[2]);
