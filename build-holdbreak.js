// Break/Hold heatmap rollup shard  (TEN-107)
// =============================================================================
// FOUNDER RULING 2026-09-01 (comment 0f9961ce): window = 24 MONTHS, axis =
// BUCKETED. Ship it. This file encodes that ruling; do not silently change the
// window or un-bucket the axis without a new ruling.
//
// WHAT THIS IS
//   A pre-computed nightly rollup shard (like career-splits.json) — ZERO live
//   API calls. It reads the keyed historical point-by-point we already harvest
//   in apitennis-styles-cache/{playerKey}-{year}.json and rolls up, per player
//   and pooled across the tour:
//     - SERVE  panel: hold%  by (surface x set x service-game bucket)
//     - RETURN panel: break% by (surface x set x service-game bucket)
//   hold  = the server won their own service game (serve_winner === player_served)
//   break = the returner won it (serve_winner !== player_served)
//
// WHY THIS SOURCE (measured, see board doc holdbreak-heatmap-spec)
//   The historical pbp is the ONLY source carrying game position. Box scores and
//   Tennis-Abstract splits are match/set aggregates — they cannot build this.
//   Each cache row carries per game: set_number, number_game (game index in the
//   set), player_served, serve_winner/serve_lost, and per point break_point.
//
// AXIS = BUCKETED, by the SERVER'S service-game ORDINAL within the set (NOT the
//   raw game number, which alternates server and can't answer "does THIS player
//   hold up late in the set"):
//     early = 1st-2nd service game, mid = 3rd-4th, late = 5th+.
//
// WINDOW = 24 months. The cache the operator harvests is current-season-heavy,
//   so live coverage will start shallow and DEEPEN toward 24M as the history
//   backfill accumulates. meta.coverage reports what actually went in.
//
// SAMPLE FLOOR: this shard emits {pct,n} on EVERY cell and never drops data;
//   meta.sampleFloor is the RECOMMENDED display floor (grey cells below it).
//   Keeping n on the wire lets the UI (and any re-floor ruling) adjust without a
//   regen. Sample floor is a standing rule on every axis.
// =============================================================================

const fs = require('fs');
const path = require('path');

// TEN-107: hold/break reads its OWN cache dir, populated by harvest-holdbreak.js
// (own roster, rank<=400, NO TML exclusion, rolling 24M). Decoupled from the
// archetype style cache (apitennis-styles-cache) so widening this window can
// never perturb classify-styles.js. build-holdbreak still applies the 24M clip.
const CACHE_DIR = process.env.HOLDBREAK_CACHE_DIR || path.join(__dirname, 'apitennis-holdbreak-cache');
const OUT_PATH = process.env.HOLDBREAK_OUT || path.join(__dirname, 'holdbreak.json');
// founder 2026-11-26: the profile's heatmap also reads Last 52 weeks — a sibling shard, same shape, same roster, the
// last 364 days of the same cache (holdbreak.json itself, which the Live page reads, is unchanged).
const OUT_PATH_52W = process.env.HOLDBREAK_OUT_52W || path.join(__dirname, 'holdbreak-52w.json');
const WINDOW_MONTHS = 24;
const SAMPLE_FLOOR = 20;              // recommended display DESATURATION threshold; data keeps n
const FINAL_STATUSES = new Set(['Finished', 'Retired', 'Walk Over']);
// TEN-107 GRID RULING (founder 2026-09-02): axis = SIX single-ordinal rows, the
// server's service-game ORDINAL within the set, one row each for ordinals 1..6,
// with ordinal 7+ FOLDED into row 6 (7+ is 2.03% of games, essentially all
// ordinal 7 — a dedicated row would be near-empty). This replaces the old 3-way
// early/mid/late bucketing. Storage is single-ordinal so the frontend can label
// each row by its game-number range (ord1=Game 1-2, ord2=Game 3-4, ... ord6=Game
// 11-12+) and sum sets for the GLOBAL column, both exact.
const BUCKETS = ['1', '2', '3', '4', '5', '6'];
const ORDINAL_CAP = 6;               // ordinal >= 6 folds into row '6'
// Roster rule (founder 2026-09-02, Option B): a player appears in the shard iff
// numeric key ∧ (rank <= RANK_MAX  OR  >= MIN_SERVICE_GAMES service games in the
// 24M window). Rank is read from the frozen player-profiles.json (July data — the
// rank clause can't yet drop fallen players like Schwartzman; that's TEN-135, not
// a reason to mis-encode the rule). Service games are the tiebreak-FIXED count.
const RANK_MAX = 400;
const MIN_SERVICE_GAMES = 150;
const PROFILES_PATH = path.join(__dirname, 'player-profiles.json');
// TEN-107 PHASE 2 (founder ruling 2026-09-02): split sets to S1..S5 (was '4+')
// so the DataEdge panel can show one column per set of a best-of-five match. A
// set number >=5 folds into '5' (ATP is best-of-five; a 6th set can't occur in
// singles). GLOBAL (across-sets) is derived in the frontend by summing S1..S5.
const SETS = ['1', '2', '3', '4', '5'];
const SURFACES = ['all', 'hard', 'clay', 'grass'];

// Anchor "now" from the newest event_date in the cache rather than the wall
// clock, so a re-run on a frozen cache is deterministic and the window can't
// drift past the data. (Also keeps the generator pure for review re-runs.)
function windowStartFrom(maxDateISO) {
  const d = new Date(maxDateISO + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - WINDOW_MONTHS);
  return d.toISOString().slice(0, 10);
}

// Roster rank source: player-profiles.json (frozen July data — see roster ruling).
// key -> numeric rank. Missing/non-numeric rank => not rank-qualified (the player
// can still qualify on the >=150 service-game clause).
let RANK_MAP = new Map();
try {
  const pp = JSON.parse(fs.readFileSync(PROFILES_PATH, 'utf8'));
  const players = pp.players || pp;
  for (const k in players) {
    const r = players[k] && players[k].rank;
    const n = r == null ? NaN : Number(r);
    if (Number.isFinite(n) && n > 0) RANK_MAP.set(String(k), n);
  }
} catch (_) { /* no profiles -> rank clause simply never fires; >=150 clause still applies */ }
// Founder 2027-01-02 (thin profiles): live ranks (deployed player-index.json) replace the July 2026 fossil's where the
// index can be read — 15 of the top 200 were missing from the shard on the old ranks. Unreadable -> the ranks above.
if (!process.env.HB_COMMITTED_ROSTER) {
  try {
    const idx = require('./tools/deployed-store.js').fetchJson('player-index.json', { maxAgeMs: 0 });
    const rows = ((idx && idx.players) || []).filter(p => p && p.hasProfile && p.key != null);
    if (rows.length >= 300) { RANK_MAP = new Map(); for (const p of rows) { const n = Number(p.rank); if (Number.isFinite(n) && n > 0) RANK_MAP.set(String(p.key), n); } }
  } catch (e) { console.warn('build-holdbreak: deployed player-index.json unreadable, using the committed ranks: ' + e.message); }
}

// Total tiebreak-fixed service games a player served in-window = sum of n over the
// SERVE 'all' surface across every set and ordinal row. Used by the roster rule.
function serviceGamesOf(serveGrid) {
  let n = 0;
  const all = serveGrid.all || {};
  for (const s of SETS) for (const b of BUCKETS) n += (all[s] && all[s][b] && all[s][b].n) || 0;
  return n;
}

let SURFACE_MAP = new Map();
try {
  const raw = require('./tournament-surfaces.json');
  const sf = raw.surfaces || raw;
  for (const k in sf) if (sf[k]) SURFACE_MAP.set(String(k), String(sf[k]).toLowerCase());
} catch (_) { /* fall back to name */ }

function surfaceOf(tournamentKey, tournamentName) {
  const byKey = tournamentKey != null && SURFACE_MAP.get(String(tournamentKey));
  if (byKey) return byKey;
  const s = String(tournamentName || '').toLowerCase();
  return s.includes('clay') ? 'clay' : s.includes('grass') ? 'grass' : s.includes('hard') ? 'hard' : 'other';
}

function setKey(setNumberRaw) {
  const raw = String(setNumberRaw);
  // TEN-107 (founder authorised 2026-09-02): a tiebreak is ONE game in which BOTH
  // players serve, alternating a point or two at a time. api-tennis emits it as
  // "Set N TieBreak" with a SEPARATE row per mini-serve. Stripping non-digits
  // folded those rows into numeric Set N, so each tiebreak was mis-counted as ~6-8
  // service games — ~18.6% of the shard, concentrated in the late bucket (6-6),
  // which read servers as leaky exactly where a bettor checks hold-under-pressure.
  // Skip any tiebreak-labelled row outright; returning null makes the caller's
  // `if (!sKey) continue;` drop it.
  if (/tie/i.test(raw)) return null;
  const n = parseInt(raw.replace(/[^0-9]/g, ''), 10);
  if (!n) return null;
  return n >= 5 ? '5' : String(n);
}

function bucketFor(serviceOrdinal) {
  // Single-ordinal row keyed on the server's service-game ordinal within the set;
  // ordinal 7+ folds into the last row ('6'). See ORDINAL_CAP / roster ruling above.
  if (!(serviceOrdinal >= 1)) return null;
  return String(Math.min(serviceOrdinal, ORDINAL_CAP));
}

// Empty {surface:{set:{bucket:{won,n,bpSaved,bpFaced}}}} grid.
function emptyGrid() {
  const g = {};
  for (const su of SURFACES) {
    g[su] = {};
    for (const s of SETS) {
      g[su][s] = {};
      for (const b of BUCKETS) g[su][s][b] = { won: 0, n: 0, bpSaved: 0, bpFaced: 0 };
    }
  }
  return g;
}

// Accumulate one service game into a grid from the SERVER's viewpoint.
// held=true means the server won it. For the SERVE grid that's a hold; for the
// RETURN grid the same event is passed with held inverted (a return break).
function addCell(grid, surface, sKey, bucket, held, bpSaved, bpFaced) {
  for (const su of ['all', surface === 'other' ? null : surface]) {
    if (!su || !grid[su]) continue;
    const c = grid[su][sKey] && grid[su][sKey][bucket];
    if (!c) continue;
    c.n += 1;
    if (held) c.won += 1;
    c.bpFaced += bpFaced;
    c.bpSaved += bpSaved;
  }
}

// Founder 2026-11-26: sets 1–3 pool best-of-three and best-of-five matches; the Live page never mixes them. Each player
// also gets `fmt[bo][serve|return][surface][set][bucket] = [won, n]` for sets 1–3 (sets 4–5 are best-of-five only),
// non-zero cells only. The best-of rule is the Live page's own (live-moments.js bestOf). `serve` / `return` unchanged.
const { bestOf } = require('./live-moments.js');
const FMT_SETS = new Set(['1', '2', '3']);
function addFmt(p, bo, metric, surface, sKey, bucket, won) {
  if (!FMT_SETS.has(sKey)) return;
  for (const su of ['all', surface === 'other' ? null : surface]) {
    if (!su) continue;
    const f = ((((p.fmt[bo] = p.fmt[bo] || {})[metric] = p.fmt[bo][metric] || {})[su] = p.fmt[bo][metric][su] || {})[sKey] = p.fmt[bo][metric][su][sKey] || {});
    const c = f[bucket] = f[bucket] || [0, 0];
    c[1] += 1; if (won) c[0] += 1;
  }
}

function finalize(grid, mode) {
  // mode 'serve' -> report hold% (won/n); 'return' -> break% (won/n) where for
  // return grids `won` already counts breaks. Emit pct rounded, keep n.
  const out = {};
  for (const su of SURFACES) {
    out[su] = {};
    for (const s of SETS) {
      out[su][s] = {};
      for (const b of BUCKETS) {
        const c = grid[su][s][b];
        // won = holds (serve grid) or breaks (return grid). Emitting the raw
        // numerator lets the panel render the honest fraction `won/n` (e.g.
        // 24/33) with no approximation, and lets the frontend build the GLOBAL
        // column by summing won & n across sets — both exact, not pct-averaged.
        const cell = { pct: c.n ? Math.round((c.won / c.n) * 1000) / 10 : null, n: c.n, won: c.won };
        if (mode === 'serve' && c.bpFaced) {
          cell.bpSavedPct = Math.round((c.bpSaved / c.bpFaced) * 1000) / 10;
          cell.bpFaced = c.bpFaced;
        }
        out[su][s][b] = cell;
      }
    }
  }
  return out;
}

function writeAtomic(p, body) { const tmp = p + '.tmp'; fs.writeFileSync(tmp, body); fs.renameSync(tmp, p); }
function daysBefore(iso, days) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - days); return d.toISOString().slice(0, 10); }

// opts.weeks: a W-week window (the 52-week sibling) instead of WINDOW_MONTHS; opts.roster: the keys it may hold.
function main(opts) {
  opts = opts || {};
  const outPath = opts.out || OUT_PATH;
  if (!fs.existsSync(CACHE_DIR)) {
    console.error(`build-holdbreak: ${CACHE_DIR} missing — skipping (no shard written).`);
    return;
  }
  const files = fs.readdirSync(CACHE_DIR).filter(f => f.endsWith('.json'));

  // First pass: find the newest date so the 24M window is anchored to the data.
  let maxDate = '0000-00-00';
  const rowsByEk = new Map();       // dedup: a match appears under both players
  for (const f of files) {
    let rows;
    try { rows = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, f), 'utf8')); } catch (_) { continue; }
    if (!Array.isArray(rows)) continue;
    for (const r of rows) {
      const ek = r && r.event_key != null ? String(r.event_key) : null;
      if (!ek || rowsByEk.has(ek)) continue;
      rowsByEk.set(ek, r);
      if (r.event_date && r.event_date > maxDate) maxDate = r.event_date;
    }
  }
  if (maxDate === '0000-00-00') { console.error('build-holdbreak: cache empty; no shard.'); return; }
  const windowStart = opts.weeks ? daysBefore(maxDate, opts.weeks * 7) : windowStartFrom(maxDate);

  const pooledServe = emptyGrid();
  const pooledReturn = emptyGrid();
  const players = new Map();   // key -> {name, serve, return, eks:Set}

  const stats = { matches: 0, serviceGames: 0, minDate: '9999', maxDate: '0000', skippedNoWindow: 0, skippedNonSingles: 0 };

  function playerBucket(key, name) {
    let p = players.get(key);
    if (!p) { p = { name, serve: emptyGrid(), return: emptyGrid(), fmt: {}, eks: new Set() }; players.set(key, p); }
    else if (name && !p.name) p.name = name;
    return p;
  }

  for (const [ek, r] of rowsByEk) {
    if (!/singles/i.test(r.event_type_type || '') || /doubles/i.test(r.event_type_type || '')) { stats.skippedNonSingles++; continue; }
    if (!FINAL_STATUSES.has(r.event_status)) continue;
    if (!r.event_date || r.event_date < windowStart) { stats.skippedNoWindow++; continue; }
    const pbp = r.pointbypoint;
    if (!Array.isArray(pbp) || !pbp.length) continue;

    const surface = surfaceOf(r.tournament_key, r.tournament_name);
    const bo = String(bestOf(r));
    const p1Key = r.first_player_key != null ? String(r.first_player_key) : null;
    const p2Key = r.second_player_key != null ? String(r.second_player_key) : null;
    const p1 = playerBucket(p1Key, r.event_first_player);
    const p2 = playerBucket(p2Key, r.event_second_player);

    // Count the server's Nth service game WITHIN each set (ordinal), in game order.
    const svcOrdinal = { 'First Player': {}, 'Second Player': {} };  // side -> {setKey: count}
    // pbp is already in game order per set; iterate as-is but sort defensively.
    const games = pbp.slice().sort((a, b) => {
      const sa = setKey(a.set_number), sb = setKey(b.set_number);
      if (sa !== sb) return (parseInt(sa) || 9) - (parseInt(sb) || 9);
      return (parseInt(a.number_game) || 0) - (parseInt(b.number_game) || 0);
    });

    let usedGame = false;
    for (const g of games) {
      const sKey = setKey(g.set_number);
      if (!sKey) continue;
      const server = g.player_served;                 // "First Player" | "Second Player"
      const winner = g.serve_winner;                  // who won the game
      if (server !== 'First Player' && server !== 'Second Player') continue;
      if (winner !== 'First Player' && winner !== 'Second Player') continue;
      const held = winner === server;                 // server won -> hold

      svcOrdinal[server][sKey] = (svcOrdinal[server][sKey] || 0) + 1;
      const ordinal = svcOrdinal[server][sKey];
      const bucket = bucketFor(ordinal);

      // break points the server FACED / SAVED this game (break_point flag names
      // the player who HAS the break point = the returner).
      let bpFaced = 0;
      const returnerName = server === 'First Player' ? 'Second Pla' : 'First Play';
      for (const pt of (g.points || [])) {
        if (pt.break_point && String(pt.break_point).startsWith(returnerName.slice(0, 6))) bpFaced += 1;
      }
      // A service game can be broken AT MOST ONCE, on exactly one converted break
      // point (the game-ending one); every earlier break point in that game was
      // necessarily saved (the game continued). So saved = all faced if the
      // server held, else faced-1. (The earlier `held ? faced : 0` zeroed out
      // every save in a broken game and understated the save rate ~26pp.)
      const bpSaved = bpFaced ? (held ? bpFaced : bpFaced - 1) : 0;

      const serverP = server === 'First Player' ? p1 : p2;
      const returnerP = server === 'First Player' ? p2 : p1;

      // SERVE grid (server viewpoint): hold?
      addCell(pooledServe, surface, sKey, bucket, held, bpSaved, bpFaced);
      addCell(serverP.serve, surface, sKey, bucket, held, bpSaved, bpFaced);
      // RETURN grid (returner viewpoint): break? (= !held)
      addCell(pooledReturn, surface, sKey, bucket, !held, 0, 0);
      addCell(returnerP.return, surface, sKey, bucket, !held, 0, 0);
      addFmt(serverP, bo, 'serve', surface, sKey, bucket, held);
      addFmt(returnerP, bo, 'return', surface, sKey, bucket, !held);

      serverP.eks.add(ek); returnerP.eks.add(ek);
      stats.serviceGames += 1;
      usedGame = true;
    }
    if (usedGame) {
      stats.matches += 1;
      if (r.event_date < stats.minDate) stats.minDate = r.event_date;
      if (r.event_date > stats.maxDate) stats.maxDate = r.event_date;
    }
  }

  // Roster rule (Option B): numeric key ∧ (rank <= RANK_MAX OR service games >= 150).
  // Track in/out for the founder report. `svcGames` counts tiebreak-FIXED games.
  const playersOut = {};
  const rosterIn = [];
  const rosterOut = [];
  for (const [key, p] of players) {
    if (!key) continue;
    const svcGames = serviceGamesOf(p.serve);
    const rank = RANK_MAP.has(key) ? RANK_MAP.get(key) : null;
    const numeric = /^\d+$/.test(key);
    const rankQual = rank != null && rank <= RANK_MAX;
    const sampleQual = svcGames >= MIN_SERVICE_GAMES;
    const qualifies = numeric && (opts.roster ? opts.roster.has(key) : (rankQual || sampleQual));
    const rec = { key, name: p.name || null, rank, svcGames, matches: p.eks.size, rankQual, sampleQual };
    if (!qualifies) { rosterOut.push(rec); continue; }
    rosterIn.push(rec);
    playersOut[key] = {
      name: p.name || null,
      matches: p.eks.size,
      rank,
      svcGames,
      serve: finalize(p.serve, 'serve'),
      return: finalize(p.return, 'return'),
      fmt: p.fmt,
    };
  }
  rosterIn.sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999) || b.svcGames - a.svcGames);
  rosterOut.sort((a, b) => b.svcGames - a.svcGames);

  const shard = {
    meta: {
      feature: 'holdbreak-heatmap',
      ruling: 'TEN-107 2026-09-01: window=24M, axis=bucketed',
      windowMonths: opts.weeks ? null : WINDOW_MONTHS,
      windowWeeks: opts.weeks || null,
      windowStart,
      anchorDate: maxDate,
      sampleFloor: SAMPLE_FLOOR,
      buckets: BUCKETS,
      axis: 'service-game ordinal within set (single-ordinal; ordinal 7+ folds into row 6)',
      bucketDef: {
        '1': "server's 1st service game (Game 1-2)",
        '2': '2nd service game (Game 3-4)',
        '3': '3rd service game (Game 5-6)',
        '4': '4th service game (Game 7-8)',
        '5': '5th service game (Game 9-10)',
        '6': '6th+ service game (Game 11-12+, ordinal 7+ folded in)',
      },
      sets: SETS,
      surfaces: SURFACES,
      fmt: 'players[k].fmt[3|5][serve|return][surface][set 1-3][bucket] = [won, n]; best-of = live-moments.js bestOf (founder 2026-11-26)',
      rosterRule: opts.roster ? `the ${WINDOW_MONTHS}M shard's roster` : `numeric key AND (rank<=${RANK_MAX} OR serviceGames>=${MIN_SERVICE_GAMES}) in ${WINDOW_MONTHS}M window`,
      coverage: { matches: stats.matches, serviceGames: stats.serviceGames, from: stats.minDate, to: stats.maxDate },
      players: Object.keys(playersOut).length,
    },
    pooled: { serve: finalize(pooledServe, 'serve'), return: finalize(pooledReturn, 'return') },
    players: playersOut,
  };

  writeAtomic(outPath, JSON.stringify(shard));
  // Roster in/out report (founder evidence; not served — dev artifact next to shard).
  if (!opts.weeks) try {
    fs.writeFileSync(path.join(path.dirname(outPath), 'holdbreak-roster-report.json'), JSON.stringify({
      rule: shard.meta.rosterRule,
      rankMax: RANK_MAX, minServiceGames: MIN_SERVICE_GAMES,
      inCount: rosterIn.length, outCount: rosterOut.length,
      in: rosterIn, out: rosterOut,
    }, null, 1));
  } catch (_) {}
  console.log(`build-holdbreak: wrote ${outPath}`);
  console.log(`  window=${opts.weeks ? opts.weeks + 'W' : WINDOW_MONTHS + 'M'} start=${windowStart} anchor=${maxDate}`);
  console.log(`  matches=${stats.matches} serviceGames=${stats.serviceGames} coverage=${stats.minDate}..${stats.maxDate}`);
  console.log(`  roster: ${rosterIn.length} in / ${rosterOut.length} out (rule: ${shard.meta.rosterRule})`);
  return shard;
}

if (require.main === module) {
  const s24 = main();
  if (s24) main({ weeks: 52, out: OUT_PATH_52W, roster: new Set(Object.keys(s24.players)) });
}
module.exports = { main, daysBefore, OUT_PATH_52W, bucketFor, setKey, surfaceOf, windowStartFrom };
