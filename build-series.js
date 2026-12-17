#!/usr/bin/env node
/**
 * build-series.js — TEN-168 Series page data layer.
 *
 * Current streaks for players scheduled TODAY / TOMORROW: consecutive wins or
 * losses (a) against a playing style, (b) on a surface, (c) straight across all
 * competitions, or (d) a derived first-set pattern line. Losing streaks are kept
 * too — they trade the other way. Shares the Trading Report's foundations
 * verbatim so a later merge is wiring, not a rewrite:
 *   - match source : fetchRecentSinglesFixtures (bsp-pipeline.js) — the SAME 5yr
 *                    get_fixtures window recent-form already pays for.
 *   - tier split   : tierOf() on event_type_type ("Atp Singles" => tour,
 *                    "Challenger Men Singles" => chal). Tiers are NEVER blended
 *                    into one streak; the row shows its tier.
 *   - score engine : trading-sequence-metrics.setsFromScores() for the first-set
 *                    line (#4).
 *   - surface map  : tournament-surfaces.json by tournament_key.
 *   - taxonomy     : playing-styles.json (Tour), name-joined to opponent names.
 *
 * FOUNDER RULES — TEN-168 gate, answered 2026-09-07 (quoted, not recalled):
 *   minLen  = 3                    (minimum streak length to display)
 *   maxAge  = 45 days on the streak's MOST-RECENT match, EXEMPT when that match
 *             was a Grand Slam ("45 days for all events but no age cap on Grand
 *             Slams").
 *   minPool = conditional types (style / surface / pattern) pool >= 8;
 *             all-competitions has NO extra floor (the run is its own pool).
 *   retire  = (SUPERSEDED by TEN-427, 2026-10-10: retirements COUNT, walkovers do not — see recordFor)
 *             was: SKIP — a Retired / Walk Over result does not count and does not
 *             break a streak: it is excluded from the sequence entirely.
 *   #1 vs-style scope = TOUR ONLY. Challenger is unavailable for this type
 *             (its taxonomy is a 2018-2024 archive that misses the live field).
 *
 * NON-NEGOTIABLES (founder): every streak carries (1) the POOL it was drawn from
 * and (2) the DATE + age of its most-recent match. A streak missing either is
 * not emitted. Missing data is an omission, never a zero.
 *
 * SCOPE: ATP + Challenger men's singles only. Writes series.json AND the outcomes
 * ledger series-outcomes.json (TEN-168 fix batch, founder 2026-09-07 item #3): for every
 * FINISHED slate match the engine evaluates whether each run AS IT STOOD AT THAT MATCH'S
 * START held its OWN condition in it (CONTINUED / BROKEN — not the result; TEN-427,
 * founder card 011f0d2d — judgeAtStart) and writes it to the ledger, keyed idempotently
 * by (eventKey|player|family). The ledger
 * accumulates across days (the pipeline commits it back, exactly like admin-log.json)
 * so a measured hit-rate per streak type builds up over weeks. A match whose condition
 * can't be evaluated (retired/walkover/no clean score) is recorded held=null and
 * EXCLUDED from the continued/broken counts — never guessed.
 * Touches none of the four core JSON files, the Trading Report, the ten141 cron,
 * the Live gate, or the entry-lists workstream.
 *
 * FAMILIES (founder 2026-09-07 item #5 — the Set-pattern family was two things and is
 * split): total · handicap · setout (SET OUTCOME: won/lost 1st set, won/lost 2nd set,
 * straight sets, went the distance, no set won) · setgames (SET GAMES LINE: first-set
 * over/under a games total) · all · surface · style. One card per family per player.
 */
'use strict';

const fs = require('fs');
const path = require('path');
try { require('dotenv').config({ quiet: true }); } catch (_) { /* optional */ }

const { fetchRecentSinglesFixtures } = require('./bsp-pipeline.js');
const { setsFromScores } = require('./trading-sequence-metrics.js');
const { berlinWallMs } = require('./berlin-time.js');

const ROOT = process.env.SERIES_ROOT || __dirname;
const SURFACES_FILE = path.join(ROOT, 'tournament-surfaces.json');
const PROFILES_FILE = path.join(ROOT, 'player-profiles.json');
const STYLES_FILE = path.join(ROOT, 'playing-styles.json');
const OUT_FILE = process.env.SERIES_OUT || path.join(ROOT, 'series.json');
// Outcomes ledger (fix #3): persists CONTINUED/BROKEN evaluations across days so the
// record accumulates (the pipeline commits it back, like admin-log.json). Idempotent
// by (eventKey|player|family) — re-running the same slate overwrites, never doubles.
const OUTCOMES_FILE = process.env.SERIES_OUTCOMES || path.join(ROOT, 'series-outcomes.json');
// TEN-427: the committed as-of-start rebuild, loaded only when OUTCOMES_FILE lacks the rule marker (see loadLedger)
const SEED_FILE = process.env.SERIES_OUTCOMES_SEED || path.join(ROOT, 'series-outcomes.rebuild.json');

const API_TENNIS_KEY = process.env.API_TENNIS_KEY;
const API_TENNIS_BASE = 'https://api.api-tennis.com/tennis/';

// ── founder-ruled thresholds (do not read these from memory — they are the
//    2026-09-07 gate answers, encoded here as the single source of truth) ──────
//
// ENGINE EMIT FLOOR vs VIEW FLOOR (founder 2026-09-07, v2 ruling):
//   "ALWAYS-ON LENGTH FLOOR: 5 ... Keep the min-length buttons on the page and
//    let them go below the floor. The floor sets the default view, not a ceiling."
// So the engine EMITS everything from length 3 up (MIN_LEN), and the front-end's
// min-length button defaults to the VIEW FLOOR of 5 (vs-style exempt at 3) but can
// be dropped below it. Emitting at 3 is what lets the buttons reveal shorter runs.
//
// Item 9 (founder 2026-09-12): the DEFAULT view floor moves 5 → 6. "A five-match win
// run is unremarkable and fills the page with cards that don't earn one. The 3+ and 4+
// options stay available." So only this default moves — the engine still EMITS from 3
// (MIN_LEN) and every min-length button, including 3+/4+/5+, still reaches below it.
// series.js carries the same 6 as its literal fallback; this constant is the source of
// truth the page adopts on load.
const MIN_LEN = 3;                 // engine emit floor (lowest a page button reaches)
const VIEW_FLOOR_DEFAULT = 6;      // default front-end floor for every type ...
const VIEW_FLOOR_STYLE = 3;        // ... except vs-style, which the founder set at 3
const MAX_AGE_DAYS = 45;
// Intra-streak max gap (TEN-168 fix #2, founder ruling 2026-09-07: option g75 =
// 75 days). MAX_AGE_DAYS only checks the streak's MOST-RECENT match; it cannot see
// a layoff buried inside the run. A gap longer than this between two consecutive
// matches of a run splits it into separate periods (an injury/off-season break is
// not momentum), so the run is CUT at that gap and only the recent portion counts.
// 75d (over the founder's 60d instinct) so the ~7-9 week ATP off-season does not by
// itself split otherwise-continuous runs.
const MAX_GAP_DAYS = 75;
const MIN_POOL_CONDITIONAL = 8;    // style / surface / pattern / all new line+pattern types
// History depth behind every streak AND behind item 5's reference sub-line. This
// MIRRORS bsp-pipeline.js:fetchRecentSinglesFixtures, which queries get_fixtures from
// `${new Date().getFullYear() - 5}-01-01` to today. It is not an independent knob: if
// that window ever moves, this must move with it or the card will name a window we
// did not actually search. Founder ruling `reference-label` (a): the sub-line NAMES
// this window ("longest since 2021") rather than calling it "career", because the
// pool is also tier-scoped and so is nobody's career.
const HISTORY_WINDOW_YEARS = 5;
// all-competitions: no extra pool floor (the run is its own pool).

// ── LINE SETS (founder 2026-09-07 "approved as proposed"; never blend best-of) ──
// bo3 total-games lines were approved verbatim. The bo5 total set and the
// first-set-total line were "finalise the exact numbers on a best-of-split
// distribution once you approve" — so they are computed FRESH from this run's own
// history (see picklines dump) and pinned here, never quoted from memory.
const TOTAL_LINES_BO3 = [21.5, 22.5, 23.5];
// bo5 total set — pinned from the 2026-09-07 best-of-split distribution (n=400,
// US-Open-era slate history): median 37, coin flip ≈ 36.5. This triple mirrors the
// bo3 spacing (over-rates 50.8% / 42.8% / 35.5%, vs bo3's 50% / 43% / 38%).
const TOTAL_LINES_BO5 = [36.5, 38.5, 40.5];
// Game-handicap lines (founder: "±1.5 / 3.5 / 5.5"), computed per best-of so a bo3
// margin and a bo5 margin are never blended into one run.
const HANDICAP_LINES = [1.5, 3.5, 5.5];
// First-set total line — the first set is structurally identical across best-of
// (6 games, tiebreak at 6-6), so this ONE line is format-invariant and is NOT
// best-of split. Pinned from the first-set distribution near the coin flip.
const FIRST_SET_LINE = 9.5;

// TEN-273 item 5: the per-player history windows are fetched through a bounded pool
// (was: one at a time + a fixed 150 ms sleep). Results land in slots and are
// PROCESSED serially in the original player order, so series.json, the outcomes
// ledger and the log lines are byte-identical to the serial build. Override with
// SERIES_CONCURRENCY (1 = the old serial fetch order).
const CONCURRENCY = Math.max(1, Math.floor(Number(process.env.SERIES_CONCURRENCY || 8)) || 8);
const MAX_PLAYERS = process.env.SERIES_MAX_PLAYERS ? Number(process.env.SERIES_MAX_PLAYERS) : Infinity;

// Reproducible "now" for backtests: SERIES_NOW=YYYY-MM-DD. Default = real today.
const NOW = process.env.SERIES_NOW ? new Date(process.env.SERIES_NOW + 'T00:00:00Z') : new Date();
const DAY_MS = 86400000;
function ymd(d) { return d.toISOString().slice(0, 10); }
const TODAY_STR = ymd(NOW);
const TOMORROW_STR = ymd(new Date(NOW.getTime() + DAY_MS));
// Slate fetch window: today .. today+2 (a 2-day tag window, +1 day of slack for
// the account-timezone offset the feed applies to event_date). Only rows tagged
// today/tomorrow are kept.
const SLATE_START = TODAY_STR;
const SLATE_STOP = ymd(new Date(NOW.getTime() + 2 * DAY_MS));

const FINAL_STATUSES = ['Finished', 'Retired', 'Walk Over'];
const SURFACES = ['hard', 'clay', 'grass'];

// Grand Slam detection for the age-cap exemption. The four Slams, by the feed's
// tournament_name. Slam events are Tour-tier only.
const SLAM_RE = /\b(australian open|french open|roland[\s-]?garros|wimbledon|us open)\b/i;
function isSlam(fx) { return SLAM_RE.test(String(fx.tournament_name || '')); }

// Best-of of an UPCOMING fixture (no scores yet, so it can't be read from sets —
// it is a property of the event). In the current men's game best-of-five is the
// Grand Slam MAIN DRAW only; every other tour event, all Challengers, and Slam
// QUALIFYING (event_qualification === "True", which is bo3) are best-of-three.
// This is what the FORMAT-RELEVANCE gate (founder 2026-09-07) compares a games-line
// streak's own best-of against: a bo3 total never renders on a bo5 match.
// ─── TEN-244 · a fixture played on a different GAMES scale (founder 2026-09-21) ──
// The NextGen Finals play best-of-five SHORT sets — first to four games, tiebreak
// at 3-3. Measured: across 522 NextGen sets on the published store the winning
// side reached exactly 4 games in 520 of them and 6 games in NONE.
//
// Keyed on api-tennis `tournament_key` 2793 — the SAME handle the career-history
// pipeline uses (bsp-pipeline.js NEXTGEN_TOURNAMENT_KEY). Verified 75/75 NextGen
// fixtures across all five editions and both host cities, and a single entry in a
// 10,287-tournament get_tournaments catalog. NEVER the name: this one event
// carries four live name strings in this very feed, and a substring match on
// "next gen" swallows the 2005-2008 Adelaide ATP 250, which was best-of-THREE.
//
// The ruling is NARROW. Such a fixture is still a match: it stays in the row set
// and keeps counting toward the match-result families (all / surface / style).
// What it must not do is type as a best-of or enter a games pool.
const ALT_FORMAT_TOURNAMENT_KEYS = new Set(['2793']);
function altFormatOf(fx) {
  return ALT_FORMAT_TOURNAMENT_KEYS.has(String(fx && fx.tournament_key)) ? 'nextgen' : null;
}

function upcomingBestOf(fx) {
  // An alternate-format fixture returns null rather than falling through to 3.
  // The format-relevance gate compares this against a streak's own best-of, so
  // returning 3 here would render a bo3 total-games run — built on sets to six —
  // against a match whose sets are to four. null renders neither.
  if (altFormatOf(fx)) return null;
  if (tierOf(fx) === 'tour' && isSlam(fx) && String(fx.event_qualification) !== 'True') return 5;
  return 3;
}

// Team events count toward NO streak (founder ruling 2026-11-06, series-v2 ruling 3: "same rule as the Database and ROI
// figures"). api-tennis files them as "Atp Singles"; the Database keeps the same events out of its figures (pinarch.py
// TEAM_EVENT: Davis / Laver / United / ATP / Hopman Cup), and the founder adds the Olympics. Dropped from history, the
// slate and the outcomes ledger alike — a team match is skipped, never a break in a run.
const TEAM_EVENT = /davis cup|laver cup|united cup|atp cup|hopman|olympic/i;
function isTeamEvent(fx) { return TEAM_EVENT.test(String((fx && fx.tournament_name) || '')); }

// Tier from event_type_type (get_fixtures carries no event_type_key). ATP = main draw AND qualifying (founder
// 2026-11-06: kept), team events out.
function tierOf(fx) {
  const t = String(fx.event_type_type || '');
  if (isTeamEvent(fx)) return null;
  if (t === 'Atp Singles') return 'tour';
  if (t === 'Challenger Men Singles') return 'chal';
  if (t === 'Itf Men Singles') return 'itf';   // owner 2026-12-16: ITF men's singles is a Series level (juniors, women, doubles never)
  return null;
}

function sideOf(fx, playerKey) {
  const pk = String(playerKey);
  if (String(fx.first_player_key) === pk) return 'first';
  if (String(fx.second_player_key) === pk) return 'second';
  return null;
}
// Did `me` win? null if the feed carries no clean winner (=> not countable).
function matchWinner(fx, me) {
  const w = fx.event_winner;
  if (w === 'First Player') return me === 'first';
  if (w === 'Second Player') return me === 'second';
  return null;
}

function loadJson(f) { return JSON.parse(fs.readFileSync(f, 'utf8')); }

function loadSurfaceMap() {
  const j = loadJson(SURFACES_FILE);
  return j.surfaces || {};
}

// name -> archetype label, Tour taxonomy only (vs-style is Tour-only per ruling).
// Names are in "C. Alcaraz" (initial. surname) format on BOTH sides — the feed's
// event_first/second_player and the taxonomy's `name` — so a normalized exact
// join is honest. No fuzzy guessing: an unmatched opponent is simply unclassified
// and is skipped from vs-style sequences (never counted, never breaks a run).
function normName(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}
function loadStyleMap() {
  const j = loadJson(STYLES_FILE);
  const list = Array.isArray(j.players) ? j.players : [];
  const m = new Map();
  for (const p of list) {
    if (!p || !p.name || !p.archetype_label) continue;
    m.set(normName(p.name), String(p.archetype_label));
  }
  return m;
}

// Identity map (name/rank/country) keyed by player_key, from the committed
// player-profiles.json — the same join the Trading Report uses. Only the row
// fields; the 44MB profile bodies never reach the client.
function loadMeta() {
  const j = loadJson(PROFILES_FILE);
  const players = j.players || {};
  const list = Array.isArray(players) ? players : Object.values(players);
  const meta = {};
  for (const p of list) {
    if (!p || p.key == null) continue;
    meta[String(p.key)] = {
      name: p.name != null ? String(p.name) : null,
      rank: (typeof p.rank === 'number') ? p.rank
        : (p.rank != null && Number.isFinite(Number(p.rank)) ? Number(p.rank) : null),
      country: p.country != null ? String(p.country) : null,
    };
  }
  return meta;
}

// TEN-204 2.1 · the RANK join, fixed.
//
// loadMeta() above is not broken — it keys player-profiles.json by the same api-tennis
// player_key the Series slate carries, and the join logic is right. The FILE is the
// problem: pipeline.yml REBUILDS player-profiles.json earlier in the same run, scoped to
// the main dashboard's ATP slate, and this build then reads that rebuilt file. Measured
// on the deployed artifact of 2026-09-15: 136 profiles, 135 with a rank, and **2 of the
// 95 Series players present**. The Series board is 100% Challenger; the profiles file is
// ATP main tour. The two sets barely intersect, so 20 of 20 cards painted a dash.
//
// get_standings is the ATP ranking table itself — 2,342 rows, keyed by `player_key`, the
// SAME key space. Measured against the live slate: 95 of 95 resolve. One extra call per
// build, no pacing concern, and it is the authoritative source for the number rather than
// a by-product of a profile fetch.
//
// PROFILES STILL WIN when they carry a rank. They are the source every other surface
// reads, so a Series card and a player page can never print different numbers for a player
// both of them know; standings only fill the hole. Every resolution is stamped with its
// origin in `rankSource` so the artifact says where each number came from.
async function loadStandings() {
  try {
    const rows = await apiGet(
      `${API_TENNIS_BASE}?method=get_standings&event_type=ATP&APIkey=${API_TENNIS_KEY}`);
    const m = {};
    for (const r of rows) {
      if (!r || r.player_key == null) continue;
      const place = Number(r.place);
      if (!Number.isFinite(place) || place <= 0) continue;   // never a 0, never a guess
      m[String(r.player_key)] = place;
    }
    console.error(`build-series: get_standings resolved ${Object.keys(m).length} ATP ranks.`);
    return m;
  } catch (e) {
    // A failed standings call must not fail the build — it degrades to the profiles-only
    // behaviour that shipped before this change, i.e. a dash. Never a stale or invented rank.
    console.error(`build-series: get_standings failed (${e.message}) — ranks fall back to player-profiles.json only.`);
    return {};
  }
}

async function apiGet(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (j && j.success === 0) throw new Error(`api error: ${JSON.stringify(j.result || j).slice(0, 120)}`);
  return Array.isArray(j.result) ? j.result : [];
}

// TEN-308: event_date is the Berlin calendar day; TODAY_STR is the UTC one. Tag by the UTC day
// of the real start (a 00:30 Berlin start is the previous UTC day); no usable time → as dated.
function slateDayOf(fx, today = TODAY_STR, tomorrow = TOMORROW_STR) {
  const startMs = berlinWallMs(String(fx.event_date || ''), String(fx.event_time || ''));
  const d = Number.isFinite(startMs) ? ymd(new Date(startMs)) : String(fx.event_date || '');
  // owner 2026-12-16: a fixture after tomorrow (the slate reads today + 2 days) stays on the slate as 'later'
  return d === today ? 'today' : d === tomorrow ? 'tomorrow' : d > tomorrow ? 'later' : null;
}

// ── slate: every ATP + Challenger singles fixture today/tomorrow. One get_fixtures
//    date-range call, NO event_type_key filter (that would drop Challenger). ─────
async function fetchSlate() {
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=${SLATE_START}&date_stop=${SLATE_STOP}`;
  const rows = await apiGet(url);
  const out = [];
  for (const fx of rows) {
    const tier = tierOf(fx);
    if (!tier) continue;                         // ATP/Challenger singles only
    const day = slateDayOf(fx);
    if (!day) continue;
    out.push({ fx, tier, day });
  }
  return out;
}

// Human-readable per-set score line, player POV, tiebreak-aware. Reads fx.scores
// directly (NOT setsFromScores, which truncates the tiebreak decimal that trading
// metrics don't need — we do). api-tennis encodes a tiebreak set as "7.7"/"6.5":
// the integer part is games (7 and 6), the STRING fractional part is the tiebreak
// points (7 and 5). Parse the fractional part from the string, not via Number, so a
// two-digit tiebreak like "6.10" reads 10 (a Number-based .10*10 would give 1). We
// render the set "7-6(5)" — the parenthetical is the loser's tiebreak points, the
// standard scoreboard convention. A plain set is "6-4". Blank/unplayed sets are
// skipped; when no set carries games the line is null (a dash, never a guess).
function scoreLineFor(fx, me) {
  const arr = Array.isArray(fx.scores) ? fx.scores : [];
  const cells = arr
    .filter(s => Number.isFinite(Number(s.score_set)) && Number(s.score_set) >= 1)
    .sort((a, b) => Number(a.score_set) - Number(b.score_set))
    .map(s => {
      const fs = String(s.score_first).trim(), ss = String(s.score_second).trim();
      const ai = Math.trunc(Number(fs)), bi = Math.trunc(Number(ss));
      if (!Number.isFinite(ai) || !Number.isFinite(bi)) return null;
      if (ai + bi === 0) return null;                       // blank/unplayed set
      const mineG = me === 'first' ? ai : bi;
      const theirsG = me === 'first' ? bi : ai;
      // tiebreak points live in the string fractional part; present on both sides
      // for a tiebreak set, absent for a plain set.
      const tb = str => { const d = str.split('.')[1]; return d != null && d !== '' ? parseInt(d, 10) : null; };
      const tbF = tb(fs), tbS = tb(ss);
      let cell = mineG + '-' + theirsG;
      if (Number.isFinite(tbF) && Number.isFinite(tbS)) cell += '(' + Math.min(tbF, tbS) + ')';
      return cell;
    })
    .filter(Boolean);
  return cells.length ? cells.join(' ') : null;
}

// One completed, countable, in-tier match reduced to a streak record. Returns
// null when the match is not countable (wrong tier, not Finished / Retired, no winner, or
// a Walk Over).
//
// TEN-427 (founder step 14, 2026-10-10) SUPERSEDES the TEN-168 "retire = SKIP" ruling: a match counts the way the ATP
// rule of steps 8 and 13 counts it — RETIREMENTS COUNT (the player the feed credits with the win wins it), WALKOVERS
// DO NOT. A Retired fixture counts only when it carries a played game (a score line); one stopped before a game is a
// walkover in all but name. A retirement's unfinished set keeps it out of every games line and set shape (cleanGames /
// setShapeOk below), so it enters the match-result families and the decided-set outcomes only.
function recordFor(fx, playerKey, tier, surfaceMap, styleMap, includeStyle) {
  if (tierOf(fx) !== tier) return null;
  if (fx.event_status !== 'Finished' && fx.event_status !== 'Retired') return null;   // Walk Over (and anything unfinished) => skip
  const me = sideOf(fx, playerKey);
  if (!me) return null;
  const won = matchWinner(fx, me);
  if (won == null) return null;                      // no clean winner => skip
  const d = String(fx.event_date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  if (d > TODAY_STR) return null;                    // never leak future fixtures

  const surf = surfaceMap[String(fx.tournament_key)] || null;
  const surface = SURFACES.includes(surf) ? surf : null;

  // ── score-derived match facts (all from scores[], tiebreak-aware) ────────────
  // First-set outcome. null when set 1 is undecided/blank (short formats,
  // walkovers) — then any set-1 line is undefined for this match and it is
  // excluded from that line's pool (a dash, never a guess).
  const sets = setsFromScores(fx, me);
  const s1 = sets[1];
  const altFormat = altFormatOf(fx);
  // The first-set OUTCOME is a set fact and survives an alternate format — winning
  // the opening set is the same event whatever the set is played to.
  const lostSet1 = (s1 && s1.decided) ? !s1.won : null;
  // The first-set TOTAL is a games count, so it does not. A first-to-four set
  // runs ~5-8 games where a normal one runs ~10-13; pooling the two is the same
  // category error as pooling the match totals. null => the match is excluded
  // from that line's pool, which is the existing contract for an unreadable set.
  const set1Total = (s1 && s1.decided && !altFormat) ? (s1.mine + s1.theirs) : null;
  const s2 = sets[2];
  const wonSet2 = (s2 && s2.decided) ? s2.won : null;

  // Walk the decided sets to recover best-of, straight/distance, and clean games.
  const setNums = Object.keys(sets).map(Number).sort((a, b) => a - b);
  let setsWonMe = 0, setsWonOpp = 0, gamesMe = 0, gamesOpp = 0;
  let decidedCount = 0, anyPlayedUndecided = false, superTb = false;
  for (const n of setNums) {
    const s = sets[n];
    if (s.played && !s.decided) anyPlayedUndecided = true;
    if (!s.decided) continue;
    decidedCount++;
    // A set where a side reached >=10 games is a match/super-tiebreak, not real
    // games — its "games" are not countable. Founder: super-tiebreak deciders dash
    // rather than being guessed.
    if (s.mine >= 10 || s.theirs >= 10) superTb = true;
    if (s.won) setsWonMe++; else setsWonOpp++;
    gamesMe += s.mine; gamesOpp += s.theirs;
  }
  // best-of from the winner's set count (only completed matches reach here, so the
  // winner has hit the format target): 2 sets => bo3, 3 sets => bo5.
  const winnerSets = won ? setsWonMe : setsWonOpp;
  const totalDecided = setsWonMe + setsWonOpp;
  let bestOf = null;
  // An alternate-format match is never typed. Without this a NextGen 3-1 reads
  // `winnerSets === 3` and types Bo5 off the SET COUNT, which is correct on sets
  // and wrong on everything underneath: ~22 games where a real Bo5 runs ~40. It
  // would then enter the bo5 total-games and handicap pools AND the bo5 line
  // calibration, moving the published line for every genuine Bo5 match.
  // `bestOf = null` is what keeps it out of all three — cleanGames, the
  // per-format pools, and the format-relevance gate all key off it.
  // A retirement is never complete: the winner's set count says nothing about the format (a Slam "6-3 6-2 ret" is a
  // best-of-5 with two sets played), so it carries no best-of and stays out of Total games, Handicap, every set
  // shape and the line calibration (series.md). It still counts for won / lost and for a set that was completed.
  const complete = fx.event_status !== 'Retired';
  if (altFormat || !complete) bestOf = null;
  else if (winnerSets === 2 && totalDecided <= 3) bestOf = 3;
  else if (winnerSets === 3 && totalDecided <= 5) bestOf = 5;

  // Clean games (for total-games & handicap): need a known best-of, no super-tb,
  // no played-but-undecided set, and a decided-set count valid for the format.
  const validCount = bestOf === 3 ? (decidedCount === 2 || decidedCount === 3)
    : bestOf === 5 ? (decidedCount >= 3 && decidedCount <= 5)
    : false;
  const cleanGames = bestOf != null && !superTb && !anyPlayedUndecided && validCount;
  const totalGames = cleanGames ? (gamesMe + gamesOpp) : null;
  const gameMargin = cleanGames ? (gamesMe - gamesOpp) : null;   // + = won by, − = lost by

  // Set-pattern facts (need a known best-of and no mid-match undecided set).
  const setShapeOk = bestOf != null && !anyPlayedUndecided;
  const loserSets = won ? setsWonOpp : setsWonMe;
  const straightResult = setShapeOk ? (loserSets === 0) : null;    // decisive (0-drop)
  const wentDistance = setShapeOk ? (decidedCount === bestOf) : null;
  const wonASet = setShapeOk ? (setsWonMe >= 1) : null;

  // Games score line for the detail panel (founder 2026-09-07: "the set scores as
  // played, e.g. 6-4 3-6 7-5, with tiebreak scores where they occurred"). Per-set
  // games from the player's POV — NOT event_final_result, which is only the set
  // tally ("3 - 2"). See scoreLineFor(): api-tennis encodes a tiebreak set as
  // "7.7"/"6.5" (integer = games, string decimal = tiebreak points) and we render
  // it "7-6(5)". Played sets in order; the whole line dashes (null) when scores[]
  // carries no games — never a guess.
  const scoreLine = scoreLineFor(fx, me);
  if (fx.event_status === 'Retired' && !scoreLine) return null;   // retired before a game: not a match played

  // Opponent name (always — the clickable detail panel needs it) and archetype
  // (Tour only; unmatched => null / unclassified).
  const oppName = me === 'first' ? fx.event_second_player : fx.event_first_player;
  let oppArch = null;
  if (includeStyle) {
    oppArch = styleMap.get(normName(oppName)) || null;
  }

  return {
    date: d,
    eventKey: String(fx.event_key || ''),
    // Which side of api-tennis' Home/Away pair this player is (Home is ALWAYS event_first_player).
    side: me === 'first' ? 'Home' : 'Away',
    won,
    // TEN-244: emitted ONLY when set, so the row discloses WHY its games fields
    // are null rather than leaving a reader to infer an ingest failure. A reader
    // can tell a format exclusion from missing data without reading this file.
    ...(altFormat ? { altFormat } : {}),
    surface,
    opponent: String(oppName || ''),
    score: scoreLine,   // per-set games line (player POV), dash when unavailable
    lostSet1,
    set1Total,
    wonSet2,
    bestOf,
    totalGames,
    gameMargin,
    straightResult,
    wentDistance,
    wonASet,
    complete,
    oppArch,
    isSlam: isSlam(fx),
    tournament: String(fx.tournament_name || ''),
  };
}

// Countable records for one player in one tier, ordered oldest -> newest, event
// deduped. Retirements/walkovers already excluded by recordFor (skip, no break).
function orderedRecords(fixtures, playerKey, tier, surfaceMap, styleMap, includeStyle) {
  const seen = new Set();
  const recs = [];
  for (const fx of fixtures) {
    const r = recordFor(fx, playerKey, tier, surfaceMap, styleMap, includeStyle);
    if (!r) continue;
    if (r.eventKey && seen.has(r.eventKey)) continue;
    if (r.eventKey) seen.add(r.eventKey);
    recs.push(r);
  }
  recs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (Number(a.eventKey) - Number(b.eventKey))));
  return recs;
}

// Tail win/loss run of a sub-sequence (already filtered + ordered). Returns the
// consecutive same-outcome run ending at the most-recent match.
function tailRun(seq) {
  if (!seq.length) return null;
  const last = seq[seq.length - 1];
  let count = 0;
  for (let i = seq.length - 1; i >= 0; i--) {
    if (seq[i].won === last.won) count++; else break;
  }
  // members = the run's own matches, oldest -> newest (drives the clickable detail).
  return { direction: last.won ? 'win' : 'loss', count, last, members: seq.slice(seq.length - count) };
}

// General state-run helper for the pattern/line types. stateFn(rec) returns a
// state string, or null to EXCLUDE the match from this pattern entirely (skipped
// like a retirement: it neither counts nor breaks the run, and is not in the pool).
// Returns the tail run of the most-recent state — but ONLY when that state is one
// the type wants to emit (emitStates). A run whose last match sits in a
// non-tradeable state (e.g. a competitive result under 'straight sets', or a games
// total inside a handicap band) is simply not a current streak.
function tailStateRun(seq, stateFn, emitStates) {
  const dom = [];
  for (const r of seq) { const s = stateFn(r); if (s != null) dom.push({ r, s }); }
  if (!dom.length) return null;
  const target = dom[dom.length - 1].s;
  if (emitStates && !emitStates.has(target)) return null;
  let count = 0;
  for (let i = dom.length - 1; i >= 0; i--) { if (dom[i].s === target) count++; else break; }
  return { state: target, count, pool: dom.length, last: dom[dom.length - 1].r, members: dom.slice(dom.length - count).map(x => x.r) };
}

// The instant the 45-day recency cap is measured at: null = the build (NOW); the as-of-start pass (TEN-427 round 2
// fix 1, asOfStartStreaks below) sets it to the next match's start for the length of one synchronous pass.
let RECENCY_AT_MS = null;
function ageDaysOf(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const at = RECENCY_AT_MS != null ? RECENCY_AT_MS : NOW.getTime();
  return Math.floor((at - d.getTime()) / DAY_MS);
}

// Apply the recency rule: age <= 45d, OR the most-recent match was a Grand Slam.
function recencyOk(last) {
  const age = ageDaysOf(last.date);
  return { ok: age <= MAX_AGE_DAYS || last.isSlam, age, slamExempt: last.isSlam && age > MAX_AGE_DAYS };
}

// Intra-streak gap cut (TEN-168 fix #2). members are oldest -> newest. Walk back
// from the most-recent match and cut at the first gap that exceeds MAX_GAP_DAYS:
// everything before that layoff belongs to a separate period and is dropped, so
// only the run since the last such gap survives. Returns the recent slice plus,
// when a cut happened, the offending gap and the pre-cut length (for transparency).
function cutOnGap(members) {
  if (!members || members.length < 2) return { members: members || [], cut: false, gapDays: null, fullLen: (members || []).length };
  let cutIdx = 0, gapDays = null;
  for (let i = members.length - 1; i >= 1; i--) {
    const g = Math.floor((new Date(members[i].date + 'T00:00:00Z') - new Date(members[i - 1].date + 'T00:00:00Z')) / DAY_MS);
    if (g > MAX_GAP_DAYS) { cutIdx = i; gapDays = g; break; }
  }
  return { members: members.slice(cutIdx), cut: cutIdx > 0, gapDays, fullLen: members.length };
}

function mkStreak(base, run, pool, poolFloor, minLen) {
  // Cut the run at any internal layoff > MAX_GAP_DAYS BEFORE the length gate, so a
  // run that only survives in a short recent tail is judged on that tail, not on the
  // full pre-layoff length. The pool (the denominator) is the eligible universe and
  // is NOT re-cut — "5 of 210" stays honest.
  const gc = cutOnGap(run.members || []);
  const members = gc.members;
  const count = members.length;
  const last = count ? members[count - 1] : run.last;
  if (count < (minLen != null ? minLen : MIN_LEN)) return null;
  if (poolFloor != null && pool < poolFloor) return null;
  const rec = recencyOk(last);
  if (!rec.ok) return null;
  // The run's own matches (oldest -> newest), for the clickable detail panel: the
  // actual games the streak is made of — date, opponent, tournament, surface, and
  // the score line that satisfied the condition.
  const matches = members.map(r => ({
    date: r.date,
    opponent: r.opponent || null,
    tournament: r.tournament || null,
    surface: r.surface || null,
    score: r.score || null,
    won: r.won,
    // The feed's event key (the page joins the board card by it) and the api-tennis Home/Away side. Prices are not
    // attached here: the page reads the site's one Database join (TEN-427).
    eventKey: r.eventKey || null,
    side: r.side || null,
  }));
  return Object.assign({
    count,
    pool,
    lastDate: last.date,
    ageDays: rec.age,
    slamExempt: rec.slamExempt,
    lastTournament: last.tournament,
    // present only when a layoff split the run; carries the offending gap and the
    // pre-cut length so the front-end can show the run was trimmed, not fabricated.
    gapCut: gc.cut ? { atGapDays: gc.gapDays, fullRunLength: gc.fullLen } : null,
    matches,
  }, base);
}

// ── config-driven streak types: new types slot in here without restructuring ──
// Each returns an array of streak objects for the given ordered records + tier.
const STREAK_TYPES = [
  {
    id: 'all',
    build(recs) {
      const run = tailRun(recs);
      if (!run) return [];
      // all-competitions: no extra pool floor. The pool is the FULL in-tier
      // countable history (recs.length), NOT the run length — a run's own length as
      // its pool is 100% by construction and tells a member nothing (founder
      // 2026-09-07). Reporting the true denominator ("5 of 210") is the honest fix;
      // suppressing the line would read as missing data.
      const s = mkStreak({ type: 'all', family: 'all', subtype: null, direction: run.direction }, run, recs.length, null);
      return s ? [s] : [];
    },
  },
  {
    id: 'surface',
    build(recs) {
      // Emits from MIN_LEN (3) up; the surface VIEW FLOOR of 5 is applied by the
      // front-end so the min-length buttons can reveal shorter surface runs.
      const out = [];
      for (const surf of SURFACES) {
        const seq = recs.filter(r => r.surface === surf);
        const run = tailRun(seq);
        if (!run) continue;
        const s = mkStreak({ type: 'surface', family: 'surface', subtype: surf, direction: run.direction }, run, seq.length, MIN_POOL_CONDITIONAL);
        if (s) out.push(s);
      }
      return out;
    },
  },
  {
    id: 'style',
    tourOnly: true,                              // Challenger unavailable (ruling)
    build(recs) {
      const out = [];
      const archs = new Set(recs.map(r => r.oppArch).filter(Boolean));
      for (const arch of archs) {
        const seq = recs.filter(r => r.oppArch === arch);
        const run = tailRun(seq);
        if (!run) continue;
        const s = mkStreak({ type: 'style', family: 'style', subtype: arch, direction: run.direction }, run, seq.length, MIN_POOL_CONDITIONAL);
        if (s) out.push(s);
      }
      return out;
    },
  },
  {
    id: 'pattern',
    build(recs) {
      // First-set OUTCOME (won/lost the opening set). EXACT, score-only. Pool =
      // matches with a decided set 1. Belongs to the SET OUTCOME family (fix #5): who
      // won a set, as opposed to how long a set was (SET GAMES LINE).
      const run = tailStateRun(
        recs, r => r.lostSet1 == null ? null : (r.lostSet1 ? 'lost1' : 'won1'), FIRSTSET_STATES);
      if (!run) return [];
      const lost = run.state === 'lost1';
      const subtype = lost ? 'lost-first-set' : 'won-first-set';
      const direction = lost ? 'loss' : 'win';   // slow starter vs fast starter
      const s = mkStreak({ type: 'pattern', family: 'setout', subtype, direction }, run, run.pool, MIN_POOL_CONDITIONAL);
      return s ? [s] : [];
    },
  },

  // ── v2 betting-line & score-pattern types (founder 2026-09-07: "build the lot").
  //    All match-agnostic (always relevant). Best-of is NEVER blended: total-games
  //    and handicap runs are computed per best-of; the set-shape patterns encode
  //    best-of in their own boolean, so a bo3 and a bo5 never share a run. ─────────
  {
    id: 'total',
    build(recs) {
      const out = [];
      for (const bo of [3, 5]) {
        const lines = bo === 3 ? TOTAL_LINES_BO3 : TOTAL_LINES_BO5;
        const boRecs = recs.filter(r => r.bestOf === bo && r.totalGames != null);
        for (const L of lines) {
          const run = tailStateRun(boRecs, r => (r.totalGames > L ? 'over' : 'under'), OVER_UNDER);
          if (!run) continue;
          const over = run.state === 'over';
          const s = mkStreak({
            type: 'total', family: 'total',
            subtype: (over ? 'over-' : 'under-') + L + '-bo' + bo,
            direction: over ? 'win' : 'loss', line: L, bestOf: bo, over,
          }, run, run.pool, MIN_POOL_CONDITIONAL);
          if (s) out.push(s);
        }
      }
      return out;
    },
  },
  {
    id: 'handicap',
    build(recs) {
      const out = [];
      for (const bo of [3, 5]) {
        const boRecs = recs.filter(r => r.bestOf === bo && r.gameMargin != null);
        for (const h of HANDICAP_LINES) {
          // covered −h: won by more than h games. lost +h: beaten by more than h.
          // The band in between is 'mid' (breaks a run, not tradeable at this line).
          const run = tailStateRun(boRecs,
            r => (r.gameMargin > h ? 'coverMinus' : (r.gameMargin < -h ? 'failPlus' : 'mid')),
            HANDICAP_STATES);
          if (!run) continue;
          const cover = run.state === 'coverMinus';
          const s = mkStreak({
            type: 'handicap', family: 'handicap',
            subtype: (cover ? 'cover-minus-' : 'lost-plus-') + h + '-bo' + bo,
            direction: cover ? 'win' : 'loss', line: h, bestOf: bo, cover,
          }, run, run.pool, MIN_POOL_CONDITIONAL);
          if (s) out.push(s);
        }
      }
      return out;
    },
  },
  {
    id: 'setpat',
    build(recs) {
      const out = [];
      // Each member declares its OWN family (fix #5): the set-OUTCOME events (who won a
      // set) go to 'setout'; the set-GAMES-LINE events (how long a set was) go to
      // 'setgames'. They no longer share one card slot.
      const push = (run, baseFn) => {
        if (!run) return;
        const s = mkStreak(Object.assign({}, baseFn(run)), run, run.pool, MIN_POOL_CONDITIONAL);
        if (s) out.push(s);
      };
      // won / lost the 2nd set — SET OUTCOME
      push(
        tailStateRun(recs, r => (r.wonSet2 == null ? null : (r.wonSet2 ? 'won2' : 'lost2')), WON2_STATES),
        run => run.state === 'won2'
          ? { type: 'setpat', family: 'setout', subtype: 'won-2nd-set', direction: 'win' }
          : { type: 'setpat', family: 'setout', subtype: 'lost-2nd-set', direction: 'loss' });
      // straight-sets win (0-drop) vs straight-sets loss (blown out). A competitive
      // (non-straight) decisive result breaks either run. SET OUTCOME.
      push(
        tailStateRun(recs, r => {
          if (r.straightResult == null) return null;
          if (!r.straightResult) return 'competitive';
          return r.won ? 'straightWin' : 'straightLoss';
        }, STRAIGHT_STATES),
        run => run.state === 'straightWin'
          ? { type: 'setpat', family: 'setout', subtype: 'straight-sets-win', direction: 'win' }
          : { type: 'setpat', family: 'setout', subtype: 'straight-sets-loss', direction: 'loss' });
      // went the distance (reached the deciding set). Only the affirmative side is a
      // signal — this is literally "went the distance". The negative ("decided
      // early") conflates a dominant win with a dominant loss into one run, so it is
      // not emitted (a 'short' match still breaks a distance run). Direction is
      // 'win' only as a display polarity — the card reads as a volatility angle, not a
      // result, so the front-end colours it NEUTRAL (fix #2). SET OUTCOME (set-shape).
      push(
        tailStateRun(recs, r => (r.wentDistance == null ? null : (r.wentDistance ? 'dist' : 'short')), DIST_STATES),
        () => ({ type: 'setpat', family: 'setout', subtype: 'went-the-distance', direction: 'win' }));
      // "won a set" — ONLY the negative side is a signal: consecutive matches
      // winning ZERO sets (a losing spiral). The affirmative side ("won ≥1 set") is
      // trivially satisfied by any match win and would dominate the card without
      // informing — reported to the founder as his to re-enable. SET OUTCOME.
      push(
        tailStateRun(recs, r => (r.wonASet == null ? null : (r.wonASet ? 'wonSet' : 'noSet')), NOSET_STATES),
        () => ({ type: 'setpat', family: 'setout', subtype: 'no-set-won', direction: 'loss' }));
      // first-set total over / under (format-invariant single line) — SET GAMES LINE.
      // Direction is a POLARITY only (over vs under); coloured NEUTRAL (fix #2).
      push(
        tailStateRun(recs.filter(r => r.set1Total != null),
          r => (r.set1Total > FIRST_SET_LINE ? 'over' : 'under'), OVER_UNDER),
        run => run.state === 'over'
          ? { type: 'setpat', family: 'setgames', subtype: 'first-set-over-' + FIRST_SET_LINE, direction: 'win', line: FIRST_SET_LINE, firstSet: true, over: true }
          : { type: 'setpat', family: 'setgames', subtype: 'first-set-under-' + FIRST_SET_LINE, direction: 'loss', line: FIRST_SET_LINE, firstSet: true, over: false });
      return out;
    },
  },
];

// emit-state sets for the pattern/line types (module-level, shared by the builders)
const OVER_UNDER = new Set(['over', 'under']);
const HANDICAP_STATES = new Set(['coverMinus', 'failPlus']);
const WON2_STATES = new Set(['won2', 'lost2']);
const STRAIGHT_STATES = new Set(['straightWin', 'straightLoss']);
const DIST_STATES = new Set(['dist']);   // only the affirmative "went the distance" side
const NOSET_STATES = new Set(['noSet']);
const FIRSTSET_STATES = new Set(['won1', 'lost1']);

// One card per player per FAMILY (founder 2026-09-07): a player shows at most one
// streak per family. Default selector is the LONGEST current run (ties → the sturdier,
// bigger pool).
//
// HANDICAP EXCEPTION (fix #4, founder 2026-09-07): "±3.5 is the primary handicap line.
// Longest isn't the right selector here." ±1.5 is the easiest line to cover, so it
// produced the longest runs and won the family every time (36/36 handicap cards live
// were ±1.5, zero at 3.5). So for the handicap family the representative is the TRADED
// line by priority 3.5 > 5.5 > 1.5 — NOT the longest run — and only within the chosen
// line is length the tie-break. ±1.5 / ±5.5 remain generated (available as the fallback
// when the player has no qualifying ±3.5 run), but never outrank ±3.5.
const HANDICAP_LINE_PRIORITY = { '3.5': 3, '5.5': 2, '1.5': 1 };
function handicapRank(st) { return HANDICAP_LINE_PRIORITY[String(st.line)] || 0; }
function collapseByFamily(streaks) {
  const best = new Map();
  for (const st of streaks) {
    const fam = st.family || st.type;
    const cur = best.get(fam);
    if (!cur) { best.set(fam, st); continue; }
    let take;
    if (fam === 'handicap') {
      const rc = handicapRank(st), rr = handicapRank(cur);
      take = rc > rr
        || (rc === rr && (st.count > cur.count
          || (st.count === cur.count && (st.pool || 0) > (cur.pool || 0))));
    } else {
      take = st.count > cur.count
        || (st.count === cur.count && (st.pool || 0) > (cur.pool || 0));
    }
    if (take) best.set(fam, st);
  }
  return [...best.values()];
}

// ── CONDITION EVALUATION (fix #3) ────────────────────────────────────────────
// Did the streak's OWN condition hold in the given played match? Returns
//   true  = CONTINUED (the condition was satisfied),
//   false = BROKEN    (the condition was not satisfied),
//   null  = EXCLUDED  (the match can't be evaluated for this condition — a
//           retirement/walkover with no clean score, a super-tiebreak decider, a
//           surface/format mismatch). NEVER guessed. `pr` is recordFor() of the
//           played fixture (null when the match itself isn't countable).
function setpatHeld(st, pr) {
  switch (st.subtype) {
    case 'won-2nd-set':        return pr.wonSet2 == null ? null : (pr.wonSet2 === true);
    case 'lost-2nd-set':       return pr.wonSet2 == null ? null : (pr.wonSet2 === false);
    case 'straight-sets-win':  return pr.straightResult == null ? null : (pr.straightResult === true && pr.won === true);
    case 'straight-sets-loss': return pr.straightResult == null ? null : (pr.straightResult === true && pr.won === false);
    case 'went-the-distance':  return pr.wentDistance == null ? null : (pr.wentDistance === true);
    case 'no-set-won':         return pr.wonASet == null ? null : (pr.wonASet === false);
    default:
      if (st.firstSet) {  // first-set games line
        if (pr.set1Total == null) return null;
        return st.over ? (pr.set1Total > st.line) : (pr.set1Total <= st.line);
      }
      return null;
  }
}
function conditionHeld(st, pr) {
  if (!pr) return null;   // played match not countable => excluded
  switch (st.type) {
    case 'all':
      return pr.won === (st.direction === 'win');
    case 'surface':
      if (pr.surface !== st.subtype) return null;
      return pr.won === (st.direction === 'win');
    case 'style':
      if (pr.oppArch == null || pr.oppArch !== st.subtype) return null;
      return pr.won === (st.direction === 'win');
    case 'pattern':  // first-set outcome
      if (pr.lostSet1 == null) return null;
      return st.subtype === 'lost-first-set' ? (pr.lostSet1 === true) : (pr.lostSet1 === false);
    case 'total':
      if (pr.bestOf !== st.bestOf || pr.totalGames == null) return null;
      return st.over ? (pr.totalGames > st.line) : (pr.totalGames <= st.line);
    case 'handicap':
      if (pr.bestOf !== st.bestOf || pr.gameMargin == null) return null;
      return st.cover ? (pr.gameMargin > st.line) : (pr.gameMargin < -st.line);
    case 'setpat':
      return setpatHeld(st, pr);
    default:
      return null;
  }
}

// ── RUN REFERENCE (item 5, founder 2026-09-12) ───────────────────────────────
// "A run length stated alone is the equivalent of a bare percentage — the reader
// can't tell whether six is remarkable for this player." So every card carries a
// sub-line beneath its title:  longest since 2021 9 · 4th time at 6+
//
//   longest      the longest run of THIS streak's own condition anywhere in the
//                history window
//   occurrences  how many distinct runs in that window reached the CURRENT run's
//                length — the "Nth time at N+" half
//
// The condition is NOT re-implemented here. conditionHeld() above is the founder-
// ruled definition already used to write CONTINUED/BROKEN into the outcomes ledger;
// feeding it every historical record gives the enumeration the exact same domain
// and the exact same state test that detection uses, so a reference can never
// describe a different rule from the run it sits under.
//
// SELF-CHECK, and it is load-bearing: the LAST run this enumeration produces must
// BE the streak the engine emitted — same length, same member dates. If it isn't,
// the reference would be describing some other run, so we return null and the card
// dashes. Never a guess, never a half sub-line.
//
// Founder ruling `reference-label` (a), 2026-09-12: the window is NAMED rather than
// called "career", because it is neither — it is HISTORY_WINDOW_YEARS calendar years
// AND tier-scoped (Lajovic shows 78 in-tier matches because only his Challenger
// matches are in his pool). Ruling `reference-lone` (a): a run that is the only one
// ever to reach its own length prints as-is — "longest 9 · 1st time at 9+".
function streakReference(st, recs) {
  if (!Array.isArray(recs) || !recs.length) return null;
  // 1 · every run of the condition, oldest→newest. A record the condition can't be
  // evaluated on (h === null) is outside the domain entirely — it neither extends a
  // run nor breaks one, exactly as the ledger treats it.
  const runs = [];
  let cur = [];
  let domain = 0;
  for (const r of recs) {
    const h = conditionHeld(st, r);
    if (h === null) continue;
    domain++;
    if (h) cur.push(r);
    else { if (cur.length) runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  // 2 · the same layoff cut mkStreak applies to the current run (fix #2), so a
  // historical run is judged by the rule the emitted one was judged by.
  const split = [];
  for (const run of runs) {
    let seg = [];
    for (const r of run) {
      if (seg.length) {
        const gap = Math.floor(
          (Date.parse(r.date + 'T00:00:00Z') - Date.parse(seg[seg.length - 1].date + 'T00:00:00Z')) / DAY_MS);
        if (!Number.isFinite(gap)) return null;   // unparseable date → no claim
        if (gap > MAX_GAP_DAYS) { split.push(seg); seg = []; }
      }
      seg.push(r);
    }
    if (seg.length) split.push(seg);
  }
  if (!split.length) return null;
  // 3 · self-check against the emitted streak.
  const last = split[split.length - 1];
  const emitted = Array.isArray(st.matches) ? st.matches : [];
  if (last.length !== st.count || emitted.length !== st.count) return null;
  for (let i = 0; i < last.length; i++) if (last[i].date !== emitted[i].date) return null;
  // TEN-204 2.4 · the window the card NAMES is now derived from the data, not the clock.
  //
  // rules.referenceWindow.sinceYear is `new Date().getFullYear() - 5` — it names the window
  // we QUERIED, which is not the window we have DATA for. Measured 2026-09-15: I. Simakin has
  // 3 in-tier records in 2021 against 96 in 2024, so "since 2021" described a record that
  // effectively starts in 2022. sinceYear below is the year of this player's EARLIEST in-tier
  // record, so the label can only name a year the enumeration actually saw.
  //
  // yearGaps is the safety rail the brief asks for ("never an understated 1st run"). A
  // calendar year inside the window with ZERO in-tier records means the enumeration could
  // have been broken by MISSING DATA rather than by a loss — which would shorten a run and
  // undercount occurrences. The front-end dashes the sub-line when this is non-empty rather
  // than publishing a reference it cannot stand behind.
  const years = recs.map(r => Number(String(r.date).slice(0, 4))).filter(Number.isFinite);
  const sinceYear = years.length ? Math.min(...years) : null;
  const lastYear = years.length ? Math.max(...years) : null;
  const seen = new Set(years);
  const yearGaps = [];
  if (sinceYear != null) for (let y = sinceYear; y <= lastYear; y++) if (!seen.has(y)) yearGaps.push(y);
  return {
    sinceYear,
    yearGaps,
    longest: split.reduce((m, r) => Math.max(m, r.length), 0),
    occurrences: split.filter(r => r.length >= st.count).length,
    runs: split.length,             // total runs of this condition in the window
    // Two DIFFERENT denominators, named apart because conflating them publishes a wrong
    // number: `historyMatches` is the whole in-tier window, `domain` is the subset the
    // condition can actually be evaluated on (a bo5 handicap or a grass streak sees a
    // small fraction of it). An earlier draft published the first under the name `pool`
    // with the second's meaning. Neither is rendered today.
    historyMatches: recs.length,
    domain,
  };
}

// Load the outcomes ledger (fix #3). Returns { rule, records:{} }.
// TEN-427 seed migration (founder card 011f0d2d): a ledger that does not carry the as-of-start marker (the old
// post-match file the pipeline kept committing until this landed — or a missing / unreadable one) is DISCARDED whole
// and the committed seed series-outcomes.rebuild.json (the from-scratch rebuild) is loaded instead; this build then
// merges its rows by key and writes series-outcomes.json with the marker, so the commit-back carries the migration.
// Once main's file carries the marker the seed is never read. All or nothing: a missing or invalid seed throws.
function loadLedger(file = OUTCOMES_FILE, seed = SEED_FILE) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { j = null; }
  if (j && j.rule === LEDGER_RULE && j.records && typeof j.records === 'object' && !Array.isArray(j.records)) return j;
  let s;
  try { s = JSON.parse(fs.readFileSync(seed, 'utf8')); } catch (e) { throw new Error('series outcomes: ' + file + ' is not an ' + LEDGER_RULE + ' ledger and the seed ' + seed + ' is unreadable (' + e.message + ')'); }
  if (!s || s.rule !== LEDGER_RULE || !s.records || typeof s.records !== 'object' || Array.isArray(s.records)) {
    throw new Error('series outcomes: the seed ' + seed + ' is not an ' + LEDGER_RULE + ' ledger');
  }
  return { rule: LEDGER_RULE, records: s.records };
}

function streaksFor(recs, tier) {
  const out = [];
  for (const t of STREAK_TYPES) {
    if (t.tourOnly && tier !== 'tour') continue;
    for (const s of t.build(recs)) out.push(s);
  }
  return out;
}

// ── RELEVANCE (founder ruling 2026-09-07) ────────────────────────────────────
// A streak renders ONLY if its condition bears on the upcoming match. A backward-
// looking run that doesn't apply to what the player plays next is noise either way
// — it is dropped here, never shown with a caveat.
//   all / pattern(first-set outcome) : match-agnostic → always relevant.
//   setpat (won 1st/2nd set, straight sets, went the distance, no set won,
//           first-set games total) : FORMAT-AGNOSTIC set-shape events — the same
//           event either way, so they carry across best-of (founder 2026-09-07).
//   total / handicap : FORMAT-LOCKED. A games-line run is built on one best-of and
//           only bears on the upcoming match when that match is the SAME format.
//           A bo3 total never renders on a bo5 match (the Zverev US-Open case),
//           and vice-versa. Upcoming best-of comes from upcomingBestOf(fx).
//   surface : only if the upcoming match is on that surface.
//   style   : only if the upcoming opponent is classified as that EXACT archetype.
//             Opponent unclassified (oppArch null) → the streak does not render.
function isRelevant(st, ctx) {
  switch (st.type) {
    case 'all':
    case 'pattern':
    case 'setpat':
      return true;         // match-agnostic
    case 'total':
    case 'handicap':
      // FORMAT-LOCKED: only when the upcoming match's best-of matches the streak's.
      return !!(ctx && ctx.bestOf != null && st.bestOf != null && ctx.bestOf === st.bestOf);
    case 'surface': {
      const up = (ctx && SURFACES.includes(ctx.surface)) ? ctx.surface : null;
      return up != null && st.subtype === up;
    }
    case 'style':
      return !!(ctx && ctx.opponentArch != null && st.subtype === ctx.opponentArch);
    default:
      return false;
  }
}

// ── AS OF THE NEXT MATCH'S START (TEN-427 round 2 fix 1, founder 2026-10-11) ─────────────────────────────────
// "With Show already-played on, the card must show the streak as it stood at the start of that match." series.json is
// rebuilt after a slate match is played, so the runs above already hold it: one it continued is a match too long, one
// it BROKE has vanished. For a slate match that has started or finished the player's runs are therefore computed a
// second time from his history cut strictly before that match — the fixture itself (event key) and everything that
// started at or after it go; a same-day fixture stays only when both carry a start time and its start is earlier —
// with every rule the live set uses (floors, pools, the 75-day break, families, relevance to that match, one card per
// family, the run reference) and the 45-day recency measured at the match's start. Emitted as players[].asOfStart.
function slateStartMs(ctx) { return berlinWallMs(String(ctx.date || ''), String(ctx.time || '')); }
function startedAtBuild(ctx, nowMs) {
  if (ctx.played) return true;
  const s = slateStartMs(ctx);
  return Number.isFinite(s) && s <= nowMs;
}
function beforeSlateStart(fx, ctx) {
  if (ctx.eventKey && String(fx.event_key || '') === String(ctx.eventKey)) return false;   // the match itself
  const d = String(fx.event_date || ''), day = String(ctx.date || '');
  if (d !== day) return d < day;
  const a = berlinWallMs(d, String(fx.event_time || '')), s = slateStartMs(ctx);
  return Number.isFinite(a) && Number.isFinite(s) && a < s;
}
// One slate fixture seen from one side: the context its relevance gate, as-of-start cut and ledger row read.
function slateCtx(fx, side, day, surfaceMap, styleMap) {
  const selfName = side === 'first' ? fx.event_first_player : fx.event_second_player;
  const oppName = side === 'first' ? fx.event_second_player : fx.event_first_player;
  const oppKey = String(side === 'first' ? fx.second_player_key : fx.first_player_key);
  const played = FINAL_STATUSES.includes(fx.event_status) || fx.event_winner != null;
  return {
    day,
    playerName: String(selfName || ''),
    date: String(fx.event_date || ''),
    time: String(fx.event_time || ''),
    tournament: String(fx.tournament_name || ''),
    surface: surfaceMap[String(fx.tournament_key)] || null,
    // Best-of of the upcoming match — drives the FORMAT-RELEVANCE gate for the
    // games-line streaks (total / handicap). Slam main draw = 5, else 3.
    bestOf: upcomingBestOf(fx),
    opponentName: String(oppName || ''),
    opponentKey: oppKey,
    // Upcoming opponent's archetype (Tour taxonomy, name-joined). Drives the
    // vs-style relevance gate and lets the card show WHY a vs-style run applies
    // ("vs Darderi · Attacking Baseliner"). null when unclassified.
    opponentArch: styleMap.get(normName(oppName)) || null,
    eventKey: String(fx.event_key || ''),
    played,
    result: played ? String(fx.event_final_result || '') : '',
  };
}

// ── OUTCOMES LEDGER = THE RUN AS IT STOOD AT THE START (TEN-427 step 14, founder card 011f0d2d, 11 Oct) ──────────
// "Each outcome should be judged against the run before the next match was played, so a run that match broke is
// recorded as broken. This is the same frozen-at-start rule the cards and pop-up already follow." The runs judged are
// asOfStartStreaks for that finished match (history cut strictly before it, every engine rule, relevance to that
// match, one per family); held = the run's own condition (conditionHeld) in that match: true = it extended the run,
// false = it broke it, null = not evaluable (walkover, set undecided, another surface / style / format).
// SUPERSEDES TEN-168 fix #3's post-match judging: series.json's runs already contain the match, so a run could only
// ever read "held" and a run the match broke was never written (7 Sep – 10 Oct: 3,915 held, 1 broken, 226 not evaluable).
// Keyed (eventKey|player|family), so a rebuild of the same match overwrites, never doubles. `won` / `opponent` let
// the flat-1u P&L be priced on the site's one Database join (series.md: win = price − 1, loss −1.00).
const LEDGER_RULE = 'as-of-start';
function judgeAtStart(fixtures, pk, tier, ctx, pr, surfaceMap, styleMap, name) {
  const out = {};
  const runs = asOfStartStreaks(fixtures, pk, tier, ctx, surfaceMap, styleMap) || [];
  for (const st of runs) {
    const fam = st.family || st.type;
    out[`${ctx.eventKey || 'nokey'}|${pk}|${fam}`] = {
      date: ctx.date || null, tier, type: st.type, family: fam,
      subtype: st.subtype || null, direction: st.direction,
      line: (st.line != null ? st.line : null), bestOf: (st.bestOf != null ? st.bestOf : null),
      held: conditionHeld(st, pr), streakCount: st.count, pool: st.pool,
      playedResult: ctx.result || null,
      player: name || ctx.playerName || null,
      opponent: ctx.opponentName || null,
      won: pr ? pr.won : null,
    };
  }
  return out;
}

function asOfStartStreaks(fixtures, pk, tier, ctx, surfaceMap, styleMap) {
  const s = slateStartMs(ctx);
  const atMs = Number.isFinite(s) ? s : Date.parse(String(ctx.date || '') + 'T00:00:00Z');
  if (!Number.isFinite(atMs)) return null;
  const recs = orderedRecords((fixtures || []).filter(fx => beforeSlateStart(fx, ctx)), pk, tier, surfaceMap, styleMap, tier === 'tour');
  if (!recs.length) return [];
  let relevant;
  const prev = RECENCY_AT_MS;
  RECENCY_AT_MS = atMs;
  try { relevant = streaksFor(recs, tier).filter(st => isRelevant(st, ctx)); } finally { RECENCY_AT_MS = prev; }
  const out = collapseByFamily(relevant);
  for (const st of out) st.reference = streakReference(st, recs);
  return out.sort((a, b) => b.count - a.count);
}

async function main() {
  if (!API_TENNIS_KEY) {
    console.error('build-series: API_TENNIS_KEY not set — cannot fetch the slate. Aborting (no partial write).');
    process.exit(0);
  }
  const surfaceMap = loadSurfaceMap();
  const styleMap = loadStyleMap();
  const meta = loadMeta();
  const standings = await loadStandings();   // TEN-204 2.1: the Challenger rank source
  const ledger = loadLedger();   // fix #3: accumulates CONTINUED/BROKEN across days
  const rankStats = { profiles: 0, standings: 0, none: 0 };

  const slate = await fetchSlate();
  if (!slate.length) {
    console.error('build-series: slate is empty for today/tomorrow — nothing to compute. Writing empty players list.');
  }

  // (player_key, tier) -> upcoming context. A player may appear in more than one
  // slate match; keep the soonest not-yet-played one (fall back to soonest played).
  const scheduled = new Map();
  const keyFor = (pk, tier) => `${pk}|${tier}`;
  // TEN-427 (founder card 011f0d2d): EVERY finished slate match of a player is judged for the outcomes ledger, not
  // only the one kept as his upcoming match below — a winner whose next round is already on the slate had his
  // finished match skipped (measured 7 Sep – 10 Oct: the ledger judged 1,849 of 3,440 player-matches).
  const playedSlate = new Map();            // (pk|tier) -> [{ ctx, pr }], one per finished slate fixture
  for (const { fx, tier, day } of slate) {
    for (const side of ['first', 'second']) {
      const pk = String(side === 'first' ? fx.first_player_key : fx.second_player_key);
      if (!pk || pk === 'null' || pk === 'undefined') continue;
      const ctx = slateCtx(fx, side, day, surfaceMap, styleMap);
      const played = ctx.played;
      const k = keyFor(pk, tier);
      if (played) {
        const list = playedSlate.get(k) || [];
        if (!list.some(x => x.ctx.eventKey === ctx.eventKey)) list.push({ ctx, pr: recordFor(fx, pk, tier, surfaceMap, styleMap, tier === 'tour') });
        playedSlate.set(k, list);
      }
      const prevEntry = scheduled.get(k);
      const prev = prevEntry && prevEntry.upcoming;
      // preference: not-played over played, then soonest date, then soonest time
      const rank = c => (c.played ? 1 : 0);
      const better = !prev
        || (rank(ctx) < rank(prev))
        || (rank(ctx) === rank(prev) && (ctx.date < prev.date || (ctx.date === prev.date && ctx.time < prev.time)));
      if (better) scheduled.set(k, { pk, tier, upcoming: ctx });
    }
  }

  // one fixture fetch per DISTINCT player (both tiers computed from it)
  const byPlayer = new Map();               // pk -> [tiers needed]
  for (const { pk, tier } of scheduled.values()) {
    if (!byPlayer.has(pk)) byPlayer.set(pk, new Set());
    byPlayer.get(pk).add(tier);
  }
  let players = [];
  let done = 0, failed = 0, playersWithStreak = 0, totalStreaks = 0;
  let refOk = 0, refDash = 0;   // item 5: streaks that carry a reference vs dash it
  let asOfStartCards = 0;       // round 2 fix 1: cards in the as-of-start sets
  // reporting accumulators (founder 2026-09-07 "report after building"): per-type
  // and per-subtype card counts, plus the default-view count (view floor applied,
  // already-played hidden). The view floor is per-type: vs-style 3, everything
  // else 5 (VIEW_FLOOR_*), quoted here — never from memory.
  const famCount = {}, subCount = {}, dirCount = { win: 0, loss: 0 };
  let defaultViewCards = 0;
  const viewFloorFor = (st) => (st.type === 'style' ? VIEW_FLOOR_STYLE : VIEW_FLOOR_DEFAULT);
  // line-distribution dump (SERIES_DUMP_LINES=1): so the bo5 total set and the
  // first-set line are finalised on THIS run's own history, not from memory.
  const dumpLines = process.env.SERIES_DUMP_LINES === '1';
  const rawSub = {};   // pre-collapse per-subtype production (what each pattern finds)
  const dist = { bo3: [], bo5: [], firstSet: [] };
  const distinct = [...byPlayer.keys()];
  const limit = Number.isFinite(MAX_PLAYERS) ? distinct.slice(0, MAX_PLAYERS) : distinct;

  // Slot-indexed pool: fetched[i] is ALWAYS limit[i]'s outcome, never completion order.
  const fetched = new Array(limit.length);
  let nextFetch = 0;
  async function fetchWorker() {
    while (nextFetch < limit.length) {
      const i = nextFetch++;
      try { fetched[i] = { fixtures: await fetchRecentSinglesFixtures(limit[i]) }; } catch (e) { fetched[i] = { failed: true, error: e }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, limit.length) }, fetchWorker));

  for (let li = 0; li < limit.length; li++) {
    const pk = limit[li];
    done++;
    if (fetched[li].failed) {
      failed++;
      console.error(`build-series: fixture window failed for ${pk}: ${fetched[li].error.message}`);
      continue;
    }
    const fixtures = fetched[li].fixtures;
    if (!Array.isArray(fixtures) || !fixtures.length) continue;

    for (const tier of byPlayer.get(pk)) {
      const includeStyle = tier === 'tour';
      // the outcomes ledger: every finished slate match judged on the runs as they stood at its start (judgeAtStart)
      // the ledger stays ATP / Challenger (ITF joined the page 2026-12-16; the committed ledger was not ruled to grow)
      for (const { ctx: pc, pr } of (tier === 'itf' ? [] : (playedSlate.get(keyFor(pk, tier)) || []))) {
        Object.assign(ledger.records, judgeAtStart(fixtures, pk, tier, pc, pr, surfaceMap, styleMap, (meta[pk] && meta[pk].name) || null));
      }
      const recs = orderedRecords(fixtures, pk, tier, surfaceMap, styleMap, includeStyle);
      if (!recs.length) continue;
      // distribution accumulation for line-finalisation (tour bo5 comes from Slams)
      if (dumpLines) {
        for (const r of recs) {
          if (r.totalGames != null && r.bestOf === 3) dist.bo3.push(r.totalGames);
          if (r.totalGames != null && r.bestOf === 5) dist.bo5.push(r.totalGames);
          if (r.set1Total != null) dist.firstSet.push(r.set1Total);
        }
      }
      const sched = scheduled.get(keyFor(pk, tier));
      const ctx = sched.upcoming;
      // Relevance gate, then one-card-per-family collapse (founder 2026-09-07):
      // keep only streaks whose condition bears on the upcoming match, then reduce
      // to the single longest current run per family so a player can't fill the
      // board with variations of the same idea.
      const relevant = streaksFor(recs, tier).filter(st => isRelevant(st, ctx));
      if (dumpLines) for (const st of relevant) { rawSub[st.subtype || st.type] = (rawSub[st.subtype || st.type] || 0) + 1; }
      const streaks = collapseByFamily(relevant);
      // fix 1 (round 2): the as-of-start set for a started / finished slate match (a player whose run that match broke
      // has no live streak left, so he ships on this set alone).
      const pre = startedAtBuild(ctx, Date.now()) ? asOfStartStreaks(fixtures, pk, tier, ctx, surfaceMap, styleMap) : null;
      if (pre) asOfStartCards += pre.length;
      if (!streaks.length && !(pre && pre.length)) continue;
      // item 5 (founder 2026-09-12): give every surfaced run its reference — the
      // longest run of its own condition in this player's history window, and how
      // many runs reached the current length. Computed only for the cards that
      // actually ship, off the history already in hand: no extra API call.
      for (const st of streaks) {
        st.reference = streakReference(st, recs);
        if (st.reference) refOk++; else refDash++;
      }
      const m = meta[pk] || {};
      // TEN-204 2.1 · profiles first, standings as the fill. `rankSource` records which
      // one answered so the artifact is auditable and a regression is visible as a
      // distribution shift rather than as a silent board of dashes.
      let rank = (m.rank != null ? m.rank : null);
      let rankSource = rank != null ? 'profiles' : null;
      if (rank == null && standings[pk] != null) { rank = standings[pk]; rankSource = 'standings'; }
      rankStats[rankSource || 'none']++;
      players.push({
        key: pk,
        tier,
        name: m.name || ctx.playerName || null,
        rank,
        rankSource,
        country: m.country || null,
        totalMatches: recs.length,          // in-tier countable pool behind streaks
        upcoming: ctx,
        streaks: streaks.sort((a, b) => b.count - a.count),
        ...(pre ? { asOfStart: pre } : {}),
      });
      playersWithStreak++;
      totalStreaks += streaks.length;
      // per-family / per-subtype counts + default-view count (view floor + not-played)
      for (const st of streaks) {
        const fam = st.family || st.type;
        famCount[fam] = (famCount[fam] || 0) + 1;
        subCount[st.subtype || st.type] = (subCount[st.subtype || st.type] || 0) + 1;
        dirCount[st.direction] = (dirCount[st.direction] || 0) + 1;
        if (!ctx.played && st.count >= viewFloorFor(st)) defaultViewCards++;
      }
    }
    if (done % 25 === 0) console.error(`build-series: ${done}/${limit.length} players scanned, ${totalStreaks} streaks so far`);
  }

  const topCount = p => (p.streaks[0] || (p.asOfStart || [])[0] || { count: 0 }).count;
  players.sort((a, b) => topCount(b) - topCount(a));

  // fix #3: accumulated hit-rate per family from the whole ledger (all days). Excluded
  // (held=null) rows are counted separately and kept OUT of the continued/broken rate.
  const ledgerRows = Object.values(ledger.records || {});
  const accum = {};
  for (const r of ledgerRows) {
    const fam = r.family || r.type || 'other';
    const a = accum[fam] || (accum[fam] = { continued: 0, broken: 0, excluded: 0 });
    if (r.held === true) a.continued++;
    else if (r.held === false) a.broken++;
    else a.excluded++;
  }
  for (const fam of Object.keys(accum)) {
    const a = accum[fam];
    const ev = a.continued + a.broken;
    a.evaluated = ev;
    a.heldPct = ev ? +(100 * a.continued / ev).toFixed(1) : null;
  }

  const generatedAt = new Date().toISOString();
  const doc = {
    generatedAt,
    now: TODAY_STR,
    source: 'api-tennis get_fixtures (slate) + fetchRecentSinglesFixtures (history)',
    scope: { tiers: { tour: 'Atp Singles', chal: 'Challenger Men Singles' }, styleTier: 'tour-only' },
    rules: {
      minLen: MIN_LEN,                        // engine emit floor
      viewFloorDefault: VIEW_FLOOR_DEFAULT,   // front-end default min-length (all types…)
      viewFloorStyle: VIEW_FLOOR_STYLE,       // …except vs-style
      surfaceMinLen: VIEW_FLOOR_DEFAULT,      // surface uses the default view floor now
      maxAgeDays: MAX_AGE_DAYS,
      slamAgeExempt: true,
      maxGapDays: MAX_GAP_DAYS,               // intra-streak layoff cut (fix #2)
      minPoolConditional: MIN_POOL_CONDITIONAL,
      allCompetitionsPoolFloor: null,
      allCompetitionsPool: 'full-in-tier-history',   // not the run length
      retirements: 'count (walkovers out) — TEN-427',
      styleScope: 'tour-only',
      neverBlendBestOf: true,
      lines: {
        totalBo3: TOTAL_LINES_BO3,
        totalBo5: TOTAL_LINES_BO5,
        handicap: HANDICAP_LINES,
        firstSet: FIRST_SET_LINE,
      },
      families: ['total', 'handicap', 'setout', 'setgames', 'all', 'surface', 'style'],
      familySplit: 'fix#5: the former "setpat" family is split into SET OUTCOME (setout: won/lost 1st/2nd set, straight sets, went the distance, no set won — plus the first-set outcome formerly its own "firstset") and SET GAMES LINE (setgames: first-set over/under a games total).',
      handicapSelector: 'fix#4: the handicap family representative is the traded line by priority 3.5 > 5.5 > 1.5 (NOT the longest run). 1.5/5.5 remain generated as fallback when the player has no qualifying 3.5 run.',
      // item 2 (founder ruling `handicap-line` (a), 2026-09-12): the FALLBACK no longer
      // renders. A handicap card ships only at -3.5; a player with no qualifying 3.5 run
      // shows no handicap card at all and on a thin day the family is empty. Enforced in
      // the FRONT-END (series.js) rather than here, exactly as item 1's dedup is, so the
      // 1.5/5.5 run stays in this artifact and reachable rather than being deleted from
      // the record. Measured 2026-09-12: -1.5 is cleared by 94.6% of won matches on the
      // board and by 79/79 straight-sets bo3 wins, which is why it says so little.
      //
      // DESCRIPTIVE, NOT A CONTROL. series.js owns this number as a literal and does not
      // read it back — deliberately: item 9 was silently reverted for a whole deploy
      // because the page ADOPTED viewFloorDefault from the artifact, so a stale or seed
      // artifact could quietly undo a founder ruling. This field exists so series.json
      // records the rule it was built under; tools/test-series-reference.js asserts the
      // two cannot drift apart. (Contrast referenceWindow.sinceYear, which the page DOES
      // read — that one is a fact about the data, not a display rule.)
      handicapDisplayLine: 3.5,
      onePerFamily: true,
      // item 5 (founder ruling `reference-label` (a), 2026-09-12). The front-end reads
      // sinceYear from HERE rather than from its own clock, so the label can never
      // name a window the artifact wasn't built from, and reads the same in every
      // timezone. scope is stated because the pool is tier-scoped as well as dated.
      referenceWindow: {
        // NOT from NOW. NOW honours SERIES_NOW (the backtest override) and
        // fetchRecentSinglesFixtures does not — so under SERIES_NOW=2023-06-01 the label
        // would read "longest since 2018" over data that still starts 2021. The year
        // must come from the same clock the QUERY used, or it names a window we did not
        // search. Not reachable from pipeline.yml, which never sets SERIES_NOW; fixed
        // here anyway because a label is a claim.
        // TEN-204 2.4: this field is now DESCRIPTIVE ONLY — it records the window the
        // build QUERIED. The card no longer reads it. Each streak carries its own
        // `reference.sinceYear`, the year of that player's earliest in-tier record, so the
        // printed year is derived from the data rather than from a clock. Kept here because
        // the query window is still a fact worth recording about the run.
        queriedSinceYear: new Date().getFullYear() - HISTORY_WINDOW_YEARS,
        sinceYear: new Date().getFullYear() - HISTORY_WINDOW_YEARS,
        perStreakSinceYear: 'reference.sinceYear — earliest in-tier record year for THAT player; reference.yearGaps lists calendar years inside the window with zero in-tier records (the card dashes when non-empty).',
        years: HISTORY_WINDOW_YEARS,
        scope: 'in-tier',
        note: 'per-streak reference.longest / reference.occurrences are enumerated over this window with the engine\'s own conditionHeld(); a streak whose enumeration does not reproduce the emitted run carries no reference and the card dashes.',
      },
      relevance: 'match-scoped: surface renders only on the same surface; vs-style only when the upcoming opponent is that archetype; total/handicap are FORMAT-LOCKED to the upcoming match best-of; all / first-set / set-patterns always',
      formatLocked: ['total', 'handicap'],
      formatAgnostic: ['all', 'pattern', 'setpat'],
      matchScoped: ['surface', 'style'],
      upcomingBestOf: 'grand-slam main draw = 5, else 3 (challenger & slam-qualifying = 3)',
      carriesMatches: true,   // each streak lists its run matches for the detail panel
      // TEN-427 round 2 fix 1. The page reads this key as "this build emits the as-of-start set" (else it trims).
      asOfStart: 'players[].asOfStart (present when the slate match had started or finished at build time) = the runs from the history strictly before that match, every rule above applied, 45-day recency measured at its start; Show already-played shows these in place of players[].streaks',
    },
    slate: { window: { from: SLATE_START, to: SLATE_STOP }, today: TODAY_STR, tomorrow: TOMORROW_STR },
    // fix #3: accumulated CONTINUED/BROKEN hit-rate per family across the whole ledger.
    // The front-end renders TODAY's slice from the played cards in view; this carries the
    // running record for our own read of which patterns hold up over weeks.
    outcomes: { accumulated: accum, ledgerSize: ledgerRows.length, ledgerUpdatedAt: generatedAt },
    // TEN-427 (founder step 14): ledger prices are the site's ONE price join, read on the page (series.js →
    // trDbJoinPx: database-yield.json via DatabaseTab.priceRows() → H2HPage.priceJoin, Pinnacle closing, else Bet365
    // closing). The api-tennis get_odds snapshot pass (TEN-204 Phase 3, one call per run date) is gone: nothing reads it.
    prices: 'page join: Database rows (Pinnacle closing, else Bet365 closing), see .claude/rules/series.md',
    meta,
    players,
  };

  const tmp = OUT_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(doc));
  fs.renameSync(tmp, OUT_FILE);

  // Persist the outcomes ledger (fix #3). Atomic tmp+rename, same as series.json. The
  // pipeline commits it back so it accumulates across days (see .github/workflows).
  // NB: the persisted file carries ONLY `records` — no run timestamp — so identical
  // accumulated records serialize to identical bytes. That keeps the pipeline's
  // only-if-changed guard honest: an idle slate (no newly-resolved match) produces no
  // diff and therefore no commit. The generated-at time lives in series.json instead.
  const ltmp = OUTCOMES_FILE + '.tmp';
  fs.writeFileSync(ltmp, JSON.stringify({ rule: LEDGER_RULE, records: ledger.records || {} }, null, 0));
  fs.renameSync(ltmp, OUTCOMES_FILE);

  console.error(JSON.stringify({
    slateRows: slate.length,
    distinctPlayers: distinct.length,
    scanned: done, failed,
    playersWithStreak,
    totalStreaks,                    // all emitted (collapsed) cards, any length
    defaultViewCards,                // cards visible on the default board (floor + not-played)
    // item 5: streaks carrying a reference sub-line vs streaks that will dash it.
    // refDash > 0 means the enumeration failed its self-check somewhere — worth a look,
    // never a fabricated number on the card.
    referenceOk: refOk, referenceDash: refDash,
    asOfStartCards,
    // TEN-204 2.1: where each card's rank came from. `none` is the only honest dash.
    // A run where `profiles + standings` collapses toward 0 is the regression this
    // ticket fixed coming back, and it is visible here rather than only on the board.
    rankResolved: rankStats,
    byFamily: famCount,
    byDirection: dirCount,
    bySubtype: subCount,
    outBytes: fs.statSync(OUT_FILE).size,
    out: path.basename(OUT_FILE),
    outcomesLedgerSize: ledgerRows.length,
    outcomesAccum: accum,
  }, null, 2));

  if (dumpLines) {
    const pct = (arr, p) => { if (!arr.length) return null; const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p / 100 * a.length))]; };
    const overRate = (arr, L) => arr.length ? +(100 * arr.filter(v => v > L).length / arr.length).toFixed(1) : null;
    const summ = (arr, cands) => ({ n: arr.length, p10: pct(arr, 10), p25: pct(arr, 25), median: pct(arr, 50), p75: pct(arr, 75), p90: pct(arr, 90), overRates: cands.map(L => [L, overRate(arr, L)]) });
    console.error('RAW pre-collapse per-subtype production:', JSON.stringify(rawSub));
    console.error('LINE DISTRIBUTIONS (fresh, this run):');
    console.error('  bo3 total:', JSON.stringify(summ(dist.bo3, [20.5, 21.5, 22.5, 23.5, 24.5])));
    console.error('  bo5 total:', JSON.stringify(summ(dist.bo5, [32.5, 33.5, 34.5, 35.5, 36.5, 37.5, 38.5, 39.5, 40.5])));
    console.error('  first set:', JSON.stringify(summ(dist.firstSet, [8.5, 9.5, 10.5])));
  }
}

// Run only when invoked directly (node build-series.js). When required by a test
// harness, export the pure functions instead of firing the network build.
if (require.main === module) {
  main().catch(e => { console.error('build-series: unexpected error —', e.stack || e.message); process.exit(1); });
} else {
  // recordFor / orderedRecords / cutOnGap / loadSurfaceMap / loadStyleMap are exported
  // for the offline probes (tools/probe-series-reference.mjs) so a measurement runs on
  // the ENGINE's own definitions rather than a second copy of them that can drift.
  module.exports = {
    conditionHeld, setpatHeld, collapseByFamily, handicapRank, STREAK_TYPES,
    upcomingBestOf, tierOf, isTeamEvent, recordFor, orderedRecords, cutOnGap, isRelevant,
    // TEN-244: exported so the suite asserts the SAME matcher the engine uses
    // rather than a copy of the key that can drift out of step with it.
    altFormatOf, ALT_FORMAT_TOURNAMENT_KEYS,
    loadSurfaceMap, loadStyleMap, MAX_GAP_DAYS, MIN_LEN, VIEW_FLOOR_DEFAULT,
    streakReference, HISTORY_WINDOW_YEARS,
    slateDayOf,
    asOfStartStreaks, beforeSlateStart, startedAtBuild, streaksFor,
    // TEN-427 outcomes ledger: the judge and the slate context, driven as-is by tools/rebuild-series-outcomes.js
    judgeAtStart, slateCtx, LEDGER_RULE, FINAL_STATUSES, loadMeta, apiGet, loadLedger,
  };
}
