#!/usr/bin/env node
// Elo (games won) — owner 13 Dec 2026: a second rating for Database → Ratings, behind a switch next to the weekly
// Tennis Abstract Elo. Same Elo, but every update is scaled by the winner's share of the games played (Weighted Elo,
// Angelini et al. 2022): a 6-1 6-2 win moves both ratings more than a 7-6 7-6 win.
// The model does NOT read this file. Tested 13 Dec 2026 on 6,517 matches: it predicts no better than the weekly Elo;
// the owner keeps it as a view and retests at the end of January 2027.
//
// Pool, in this order, each later source skipping a match an earlier one already has (same pair within 16 days):
//   1. tml-cache/<year>.csv — tour level, 2000 → (the TML mirror stops mid-January of the live season)
//   2. boxscore-archive/ — OUR OWN game-by-game archive, every finished ATP (265) and Challenger (281) match from
//      1 Mar 2024 (owner 13 Dec 2026: "we have all this data"). It carries no status, so a match counts only when its
//      set scores read as finished (checked against the 2026 results archive: 1,716 of 1,719 winners agree, 0 of 40
//      retirements pass, 88 of 1,807 finished matches are lost to a broken score).
//   3. tml-cache/apitennis-<season>.json — the days after the archive's last weekly file.
// Retirements and walkovers are skipped. Challenger results exist from March 2024 only; the page says so.
// shortcut: players are keyed surname|initial, a key idle for 3+ years starts again as a new player; upgrade to real
// player ids if two active players ever share a key.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import identities from './elo-identities.cjs';
import { join, dirname } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SURFS = ['hard', 'clay', 'grass'];
const NOT_A_RECORD = /laver cup|hopman cup|ultimate tennis showdown|\buts\b|six kings|exhibition|kooyong|mubadala|next gen/i;
// The winner's share of games averages 0.625, so the raw share would make every rating move 37% slower than a normal
// Elo (owner 13 Dec 2026: Dimitrov still 38th after an 11-19 season). Divided by the average, an ordinary win moves
// the rating like a normal Elo, a wide win more, a narrow win less.
const MEAN_SHARE = 0.625;
// A long break costs rating (owner 13 Dec 2026: Draper still top 15 after months out). Sized on our own history,
// tour players' first five matches back, 2000-2025: 95 points short after 90-180 days (1,049 matches), 111 after
// 180-365 (483), 206 after a year or more (122). Applied once, at the first match back, and only from June 2024:
// before that the pool has no Challenger results, so a gap there may be a spell on the Challenger tour.
// Half of the measured size (owner 13 Dec 2026, "Agree" to a lighter cost): at full size the rating predicted worse
// (0.6255 against 0.6234 with no cost, 5,396 tour matches 2025-2026); at half it predicts the same (0.6235).
const BREAK_DAYS = 90, BREAK_COST = 50, LONG_BREAK_DAYS = 365, LONG_BREAK_COST = 100, BREAK_FROM = '2024-06-01';
const MIN_MATCHES = 20, ACTIVE_DAYS = 365, MIN_RECENT = 10,   // listed = 20 matches in all and 10 in the last 52 weeks
  IDLE_RESET_DAYS = 3 * 365, DEDUP_DAYS = 16;

export function eloKey(name) {
  const p = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '')
    .replace(/[.\-]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return p.length < 2 ? null : p[p.length - 1] + '|' + p[0][0];
}
const day = iso => Date.parse(iso + 'T00:00:00Z') / 86400000;

// rows: [{ date:'YYYY-MM-DD', w, l (names), gw, gl (games won by winner / loser), surface }], any order.
// current: elo-ratings.json (optional) — the result is put on its scale (same mean and spread over shared players).
// opt (tests and the January retest only): { weighted:false } = plain Elo, { meanShare:1 } = raw games share,
// { breaks:false } = no break cost, { watch(m, W, L) } = called before each match is counted (walk-forward checks).
export function buildGamesElo(rows, current, opt = {}) {
  const o = { weighted: true, meanShare: MEAN_SHARE, breaks: true, watch: null, ...opt };
  const P = new Map();
  const get = (k, d) => {
    let p = P.get(k);
    if (!p || d - p.last > IDLE_RESET_DAYS) { p = { r: { all: 1500 }, n: { all: 0 }, peak: 1500, peakMonth: null, last: d, name: null, days: [] }; P.set(k, p); }
    return p;
  };
  const sorted = rows.filter(m => m.date && m.gw + m.gl >= 12).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq || 0) - (b.seq || 0)));
  let through = null;
  for (const m of sorted) {
    const kw = eloKey(m.w), kl = eloKey(m.l);
    if (!kw || !kl || kw === kl) continue;
    const d = day(m.date), W = get(kw, d), L = get(kl, d);
    if (o.breaks && m.date >= BREAK_FROM) for (const p of [W, L]) {
      const cost = !p.n.all || d - p.last < BREAK_DAYS ? 0 : d - p.last < LONG_BREAK_DAYS ? BREAK_COST : LONG_BREAK_COST;
      if (cost) for (const s of Object.keys(p.r)) p.r[s] -= cost;
    }
    if (o.watch) o.watch(m, W, L);
    const share = o.weighted ? m.gw / (m.gw + m.gl) / o.meanShare : 1;
    for (const s of ['all', SURFS.includes(m.surface) ? m.surface : null]) {
      if (!s) continue;
      const rw = W.r[s] ?? 1500, rl = L.r[s] ?? 1500, nw = W.n[s] || 0, nl = L.n[s] || 0;
      const miss = (1 - 1 / (1 + 10 ** ((rl - rw) / 400))) * share;
      W.r[s] = rw + 250 / (nw + 5) ** 0.4 * miss; L.r[s] = rl - 250 / (nl + 5) ** 0.4 * miss;
      W.n[s] = nw + 1; L.n[s] = nl + 1;
    }
    W.last = L.last = d; W.name = m.w; L.name = m.l; through = m.date; W.days.push(d); L.days.push(d);
    for (const p of [W, L]) if (p.n.all >= MIN_MATCHES && p.r.all > p.peak) { p.peak = p.r.all; p.peakMonth = m.date.slice(0, 7); }
  }
  if (!through) return { through: null, count: 0, elo: {}, bySurnameElo: {}, names: {} };
  // A player who is away right now carries the break cost already (owner 13 Dec 2026: Korda 20th, out since March).
  // Every build starts from zero, so the first match back charges it once, not twice.
  const end = day(through);
  if (o.breaks && through >= BREAK_FROM) for (const p of P.values()) {
    const cost = end - p.last < BREAK_DAYS ? 0 : end - p.last < LONG_BREAK_DAYS ? BREAK_COST : LONG_BREAK_COST;
    if (cost) for (const s of Object.keys(p.r)) p.r[s] -= cost;
  }
  const live = [...P].filter(([, p]) => p.n.all >= MIN_MATCHES && p.days.filter(d => day(through) - d <= ACTIVE_DAYS).length >= MIN_RECENT);
  // a surface figure = half overall, half that surface alone (the weekly list blends the same way); 10+ matches there
  const raw = (p, s) => (s === 'all' ? p.r.all : (p.n[s] || 0) >= 10 ? (p.r.all + p.r[s]) / 2 : null);
  const cur = (current && current.elo) || {};
  const scale = {};
  for (const s of ['all', ...SURFS]) {
    // fitted on the weekly list's top 150 only: the long tail of Challenger players would stretch the top
    const pairs = live.filter(([k]) => cur[k] && cur[k].all && cur[k].all.rank <= 150).map(([k, p]) => [raw(p, s), cur[k][s] && cur[k][s].rating]).filter(x => x[0] != null && typeof x[1] === 'number');
    const mean = a => a.reduce((t, v) => t + v, 0) / a.length, sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
    const a = pairs.map(x => x[0]), b = pairs.map(x => x[1]);
    scale[s] = pairs.length >= 30 && sd(a) > 0 ? { m0: mean(a), m1: mean(b), k: sd(b) / sd(a) } : { m0: 0, m1: 0, k: 1 };
  }
  const put = (v, s) => (v == null ? null : Math.round(scale[s].m1 + (v - scale[s].m0) * scale[s].k));
  const elo = {}, names = {};
  for (const [k, p] of live) {
    const rec = { peak: { rating: put(p.peak, 'all'), month: p.peakMonth } };
    for (const s of ['all', ...SURFS]) { const v = put(raw(p, s), s); if (v != null) rec[s] = { rating: v }; }
    elo[k] = rec; names[k] = p.name;
  }
  for (const s of ['all', ...SURFS]) Object.values(elo).filter(r => r[s]).sort((a, b) => b[s].rating - a[s].rating).forEach((r, i) => { r[s].rank = i + 1; });
  const bySurname = {}, seen = {};
  for (const k of Object.keys(elo)) { const t = k.split('|')[0]; seen[t] = (seen[t] || 0) + 1; bySurname[t] = elo[k]; }
  for (const t of Object.keys(seen)) if (seen[t] > 1) delete bySurname[t];   // a shared surname never hands over another player's rating
  return { through, count: live.length, elo, bySurnameElo: bySurname, names };
}

// Elo mix (owner 15 Dec 2026, "use the mix on the Database board"): Tennis Abstract's weekly list is the base, and
// every match played since that list (tour and Challenger) moves it the same day with the same Elo step,
// K = 250 / (n + 5)^0.4, n = the player's match count in our pool. A surface figure moves by half the overall step and
// half its own step (the weekly list's surface figure is half overall, half that surface). A player the list does not
// carry has no base and is not moved. Tested 15 Dec 2026 on 5,924 tour matches 2025-2026: winners picked 65.1% against
// the weekly list's 65.2%, log loss 0.624 against 0.628. Board only: the model still reads elo-ratings.json.
export function buildEloMix(rows, current) {
  const base = (current && current.elo) || {}, from = current && current.taLastUpdate;
  if (!from) return null;
  const R = new Map(), n = new Map();
  const rec = k => R.get(k) || (base[k] && R.set(k, Object.fromEntries(['all', ...SURFS].map(s => [s, base[k][s] ? base[k][s].rating : null]))).get(k));
  const exp = d => 1 / (1 + 10 ** (-d / 400)), K = c => 250 / ((c || 0) + 5) ** 0.4;
  let through = null, moved = 0;
  buildGamesElo(rows, null, { weighted: false, breaks: false, watch(m, W, L) {
    if (m.date < from) return;
    const a = rec(eloKey(m.w)), b = rec(eloKey(m.l));
    if (!a || !b || a.all == null || b.all == null) return;
    const step = (ra, rb, ka, kb) => [K(ka) * (1 - exp(ra - rb)), K(kb) * (1 - exp(ra - rb))];
    const [sw, sl] = step(a.all, b.all, W.n.all, L.n.all);
    const s = SURFS.includes(m.surface) ? m.surface : null;
    if (s && a[s] != null && b[s] != null) {
      const [tw, tl] = step(a[s], b[s], W.n[s], L.n[s]);
      a[s] += (sw + tw) / 2; b[s] -= (sl + tl) / 2;
    }
    a.all += sw; b.all -= sl; through = m.date; moved++;
  } });
  const elo = {};
  for (const [k, v] of Object.entries(base)) {
    const r = R.get(k), rec2 = {};
    for (const s of ['all', ...SURFS]) if (v[s]) rec2[s] = { rating: Math.round(r ? r[s] : v[s].rating) };
    if (v.peak) rec2.peak = { ...v.peak, rating: Math.max(v.peak.rating, rec2.all ? rec2.all.rating : 0) };
    elo[k] = rec2;
  }
  for (const s of ['all', ...SURFS]) Object.values(elo).filter(r => r[s]).sort((x, y) => y[s].rating - x[s].rating).forEach((r, i) => { r[s].rank = i + 1; });
  const bySurnameElo = {};
  for (const t of Object.keys(current.bySurnameElo || {})) { const ks = Object.keys(elo).filter(k => k.split('|')[0] === t); if (ks.length === 1) bySurnameElo[t] = elo[ks[0]]; }
  return { taLastUpdate: from, through: through || from, moved, count: Object.keys(elo).length, elo, bySurnameElo, names: current.names || {} };
}

function csvRows(text) {
  const out = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
function gamesOf(pairs) {   // [[winnerGames, loserGames], ...] → totals, or null when a set is unreadable
  let gw = 0, gl = 0;
  for (const [a, b] of pairs) { const x = parseInt(a, 10), y = parseInt(b, 10); if (!Number.isFinite(x) || !Number.isFinite(y)) return null; gw += x; gl += y; }
  return { gw, gl };
}

// One archive match → { p1won, pairs: [[winnerGames, loserGames], ...] } or null (unfinished / unreadable).
// Each set's score is the last game's running score; the games list itself can miss the final game.
const SLAM = /australian open|roland garros|french open|wimbledon|us open/i;
export function archiveResult(e) {
  const sc = [];
  for (const s of e.sets || []) {
    const g = s.games || [], m = g.length && /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(g[g.length - 1].score || '');
    if (!m || m[1] === m[2]) return null;
    sc.push([+m[1], +m[2]]);
  }
  if (!sc.length) return null;
  const w1 = sc.filter(x => x[0] > x[1]).length, w2 = sc.length - w1, last = sc[sc.length - 1];
  const need = SLAM.test(e.tn || '') && !e.q ? 3 : 2;
  if (Math.max(w1, w2) < need || Math.max(...last) < 6 || (w1 > w2) !== (last[0] > last[1])) return null;   // the winner takes the last set
  return { p1won: w1 > w2, pairs: sc.map(x => (w1 > w2 ? x : [x[1], x[0]])) };
}

export function readPool() {
  const dir = join(ROOT, 'tml-cache'), rows = [];
  const tmlPairs = new Map();   // every pair already in the pool, with its dates
  const seenNear = (pk, d) => (tmlPairs.get(pk) || []).some(t => Math.abs(t - d) <= DEDUP_DAYS);
  const note = (pk, d) => (tmlPairs.get(pk) || tmlPairs.set(pk, []).get(pk)).push(d);
  const tmlFiles = existsSync(dir) ? readdirSync(dir) : [];
  for (const f of tmlFiles.filter(f => /^\d{4}\.csv$/.test(f)).sort()) {
    const all = csvRows(readFileSync(join(dir, f), 'utf8')), h = all[0] || [], ix = n => h.indexOf(n);
    const [iD, iN, iW, iL, iS, iSf, iT] = ['tourney_date', 'match_num', 'winner_name', 'loser_name', 'score', 'surface', 'tourney_name'].map(ix);
    for (const r of all.slice(1)) {
      const score = r[iS] || '', d = r[iD] || '';
      if (d.length !== 8 || !r[iW] || !r[iL] || /W\/O|RET|DEF|ABN|ABD|Walkover/i.test(score) || NOT_A_RECORD.test(r[iT] || '')) continue;
      const g = gamesOf(score.split(/\s+/).filter(Boolean).map(s => (s.match(/^(\d+)-(\d+)/) || []).slice(1)));
      if (!g) continue;
      const date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
      rows.push({ tier: 'tour', date, seq: Number(r[iN]) || 0, w: r[iW], l: r[iL], ...g, surface: String(r[iSf] || '').toLowerCase() });
      const pk = [eloKey(r[iW]), eloKey(r[iL])].sort().join('~'); (tmlPairs.get(pk) || tmlPairs.set(pk, []).get(pk)).push(day(date));
    }
  }
  const surfFile = join(ROOT, 'tournament-surfaces.json');
  const surf = existsSync(surfFile) ? (JSON.parse(readFileSync(surfFile, 'utf8')).surfaces || {}) : {};
  const arch = join(ROOT, 'boxscore-archive'), fresh = [], ids = new Set();
  for (const f of (existsSync(arch) ? readdirSync(arch) : []).filter(f => /^(265|281)-\d{4}-\d\d-\d\d\.json\.gz$/.test(f)).sort()) {
    for (const [id, e] of Object.entries(JSON.parse(gunzipSync(readFileSync(join(arch, f))).toString('utf8')))) {
      if (ids.has(id)) continue; ids.add(id);
      if (!e.p1 || !e.p2 || !e.d || NOT_A_RECORD.test(e.tn || '')) continue;
      const res = archiveResult(e), g = res && gamesOf(res.pairs), d = day(e.d), pk = [eloKey(e.p1), eloKey(e.p2)].sort().join('~');
      if (!g || seenNear(pk, d)) continue;
      rows.push({ tier: f.startsWith('265') ? 'tour' : 'chall', id, p1won: res.p1won, date: e.d, seq: 5e5, w: res.p1won ? e.p1 : e.p2, l: res.p1won ? e.p2 : e.p1, ...g, surface: surf[String(e.tk)] || null });
      fresh.push([pk, d]);
    }
  }
  for (const [pk, d] of fresh) note(pk, d);   // noted after the loop: two real meetings inside 16 days both count
  for (const f of tmlFiles.filter(f => /^apitennis-\d{4}\.json$/.test(f)).sort()) {
    for (const r of JSON.parse(readFileSync(join(dir, f), 'utf8')).fixtures || []) {
      if (r.status !== 'Finished' || !r.winner || !r.date || !r.p1 || !r.p2 || NOT_A_RECORD.test(r.tournament || '')) continue;
      const d = day(r.date), pk = [eloKey(r.p1), eloKey(r.p2)].sort().join('~');
      if (seenNear(pk, d)) continue;   // TML or our archive already has this match
      const g = gamesOf((r.sets || []).map(s => (r.winner === '1' ? [s[0], s[1]] : [s[1], s[0]]).map(v => String(v).split('.')[0])));
      if (!g) continue;
      rows.push({ tier: 'tour', date: r.date, seq: 1e6, w: r.winner === '1' ? r.p1 : r.p2, l: r.winner === '1' ? r.p2 : r.p1, ...g, surface: surf[String(r.tournament_key)] || null });
    }
  }
  return rows;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const rows = readPool(), curFile = join(ROOT, 'elo-ratings.json');
  const res = buildGamesElo(rows, existsSync(curFile) ? JSON.parse(readFileSync(curFile, 'utf8')) : null);
  // never replace a good file with a thin one (a missing results cache)
  if (res.count < 150) { console.error(`build-games-elo: only ${res.count} rated players from ${rows.length} matches; keeping the last file.`); process.exit(1); }
  writeFileSync(join(ROOT, 'elo-games.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), through: res.through, challengersFrom: '2024-03-01',
    method: 'Elo where each update is scaled by the winner’s share of games won; tour-level matches since 2000, Challenger matches since March 2024; shown on the weekly Elo list’s scale',
    count: res.count, elo: res.elo, bySurnameElo: res.bySurnameElo, names: res.names,
  }));
  console.log(`build-games-elo: ${res.count} players from ${rows.length} matches, through ${res.through}.`);
  const weekly = existsSync(curFile) ? JSON.parse(readFileSync(curFile, 'utf8')) : null;
  const mix = buildEloMix(rows, weekly);
  if (mix) {
    const profiles = identities.readProfiles(join(ROOT, 'splits-matches'));
    mix.ambiguous = weekly.ambiguous || [];
    mix.playerKeys = identities.playerKeys(weekly, profiles);
    console.log('Elo player IDs:', Object.keys(mix.playerKeys).length, 'matched.');
    if (!Object.keys(mix.playerKeys).length && profiles.length) throw Error('Empty Elo player ID index');
    writeFileSync(join(ROOT, 'elo-mix.json'), JSON.stringify({ generatedAt: new Date().toISOString(),
      method: 'Tennis Abstract’s weekly Elo, moved after every match played since that list (same Elo step); updated daily', ...mix }));
    console.log(`build-games-elo: Elo mix on the ${mix.taLastUpdate} list, ${mix.moved} matches since, through ${mix.through}.`);
  }
}
