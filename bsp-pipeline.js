/**
 * BSP Consult — Data Pipeline (Odds + API-Tennis)
 * -----------------------------------------------------------------
 * Combines two real, tested sources:
 *   - API-Tennis.com: real fixtures with player keys, H2H history,
 *     and career/surface stats (trial key confirmed working)
 *
 * WHAT'S REAL vs WHAT'S STILL MISSING
 * ------------------------------------
 * REAL now: odds, best-price, vig-removed implied probability, H2H
 *   record (via API-Tennis get_H2H), each player's singles surface
 *   win rate (via get_players, singles-only, confirmed bug-fixed),
 *   current ATP/WTA singles rank, tournament round.
 * STILL MISSING: playing-style classification (nobody sells this —
 *   it's your own methodology to build on top of the stats above),
 *   weather (separate, unresearched API), and `value` (needs your
 *   own model probability compared against the market — left null,
 *   never faked).
 *
 * SETUP
 * -----
 * 1. Node 18+ (built-in fetch)
 * 2. npm install dotenv
 * 3. .env file:
 *      API_TENNIS_KEY=your_api_tennis_key
 * 4. node bsp-pipeline.js
 */

require('dotenv').config();
const fs = require('fs');
const { backfillProfilesHistory, backfillMatchesTournamentHistory, buildArchiveHistories, FIXTURE_HOLE_YEARS, fillFixtureHole } = require('./career-backfill');
const { canonicalTournament } = require('./tournament-identity');
const { berlinWallMs } = require('./berlin-time');
// Layer #8 W/UE source resolver: api-tennis primary, @ATP_Entry OCR fallback,
// never mixed within a match (see atp-entry-fallback.js).
const { attachWue, lookupWue } = require('./atp-entry-fallback');
// TEN-263 follow-up (founder 2026-09-24): an untracked Winners / Unforced errors
// row arrives as a literal "0" for both players; it is read as NOT SENT (null),
// never as a real 0. One rule, shared with build-point-by-point.js and
// tools/match-stats-store.js — see match-stat-placeholders.js.
const { sanitizeFixture: sanitizeFixtureStats, parseCount, sanitizeMatchStatsStore } = require('./match-stat-placeholders');
// Founder 2026-10-23: api-tennis re-imported ITF events with `event_winner: null` on matches still "Finished"; every
// reader skips a winnerless fixture, so they left career-history. The winner is read back from the vendor's own score —
// only a complete, unambiguous one (fixture-winner.js) — at the one place every fetched fixture passes, so every reader
// (records, form, H2H, draws) sees the same fixture.
const { fillWinnerFromScore } = require('./fixture-winner');
// Founder 2026-10-31 (publish-and-qualifying): qualifying fixtures are carded and labelled (board-qualifying.js)
const BoardQualifying = require('./board-qualifying.js');
let _boardQualIndex = null;
// draws.json (the ATP sheets, committed by the draws bot) joined to api-tennis keys through the ATP tier map. A missing
// or unreadable file leaves only the feed flag deciding — logged, never fatal (the board still cards the fixture).
function boardQualIndex() {
  if (_boardQualIndex) return _boardQualIndex;
  try {
    const draws = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'draws.json'), 'utf8'));
    const tier = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'tools', 'points-at-risk', 'atp-tier-map-v1.json'), 'utf8'));
    _boardQualIndex = BoardQualifying.buildIndex(draws, tier);
  } catch (e) {
    console.warn(`board qualifying: draws.json / tier map unreadable (${e.message}) — the feed flag alone marks qualifying`);
    _boardQualIndex = {};
  }
  return _boardQualIndex;
}
const sanitizeFixture = (fx) => (fx ? fillWinnerFromScore(sanitizeFixtureStats(fx)) : fx);
const sanitizeFixtures = (list) => { if (Array.isArray(list)) for (const fx of list) sanitizeFixture(fx); return list; };
// TEN-371: the pre-publish gate reads these players by key with no stand-in, so
// their profiles are always built: first, and outside the per-run build budget.
const PINNED_PROFILE_KEYS = new Set(Object.values(require('./pp2-fixture-players')));

// Atomic JSON write: write to a temp file in the same directory, then rename
// over the target. rename(2) is atomic on the same filesystem, so a reader
// (e.g. the dashboard's 3-minute refresh) always sees either the old complete
// file or the new complete file — never a half-written one. This eliminates the
// intermittent "Unexpected end of JSON / Expected ',' or '}'" parse errors the
// dashboard hit when it fetched matches.json mid-write.
function writeJsonAtomic(file, data, compact) {
  const tmp = `${file}.tmp-${process.pid}`;
  // `compact` (no indentation) for large machine-consumed files served to the
  // browser (e.g. player-profiles.json) — pretty-printing them is ~2.4x wasted
  // bytes over the wire. Human-diffed/committed files (matches.json) stay pretty.
  fs.writeFileSync(tmp, compact ? JSON.stringify(data) : JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

const API_TENNIS_KEY = process.env.API_TENNIS_KEY;
const API_TENNIS_BASE = 'https://api.api-tennis.com/tennis/';

// =================================================================
// The Odds API — RETIRED (founder ruling 2026-10-16: "retire it. Remove the backup call and its key from the
// pipeline"). It was a price backup only (TEN-371) and its credits ran out; every card is built from an api-tennis
// fixture. buildMatchObject (an Odds API event + its fixture) stays exported for the TEN-371 name-spine test only.
// =================================================================

function impliedProbability(decimalOdds) {
  return decimalOdds ? 1 / decimalOdds : null;
}

function removeVig(p1Implied, p2Implied) {
  const total = p1Implied + p2Implied;
  return { p1Fair: p1Implied / total, p2Fair: p2Implied / total };
}

function bestOdds(event) {
  let bestP1 = { price: 0, bookmaker: null };
  let bestP2 = { price: 0, bookmaker: null };
  for (const bm of event.bookmakers || []) {
    const h2h = bm.markets?.find(m => m.key === 'h2h');
    if (!h2h) continue;
    const p1Outcome = h2h.outcomes.find(o => normalizeName(o.name) === normalizeName(event.home_team));
    const p2Outcome = h2h.outcomes.find(o => normalizeName(o.name) === normalizeName(event.away_team));
    if (p1Outcome && p1Outcome.price > bestP1.price) bestP1 = { price: p1Outcome.price, bookmaker: bm.title };
    if (p2Outcome && p2Outcome.price > bestP2.price) bestP2 = { price: p2Outcome.price, bookmaker: bm.title };
  }
  return { bestP1, bestP2 };
}

function pinnacleOrFirst(event) {
  return event.bookmakers?.find(b => b.key === 'pinnacle') || event.bookmakers?.[0];
}

function normalizeName(name) {
  return (name || '').toLowerCase().replace(/[^a-z]/g, '');
}

// Last-name matching between Odds API ("Alex de Minaur") and
// API-Tennis ("A. De Minaur") formats — CONFIRMED working against
// real data from both APIs for the same real match.
function lastName(name) {
  return (name || '').trim().split(/\s+/).pop().toLowerCase();
}

// Cross-feed surname key for matching an Odds-API event to its API-Tennis
// fixture. The two feeds disagree on three things that break a naive last-token
// compare and leave the card with no player key (so no recent form / H2H /
// stats): generational suffixes ("Martin Damm Jr." vs "M. Damm"), compound
// surnames punctuated differently ("Carreno Busta" vs "Carreno-Busta"), and
// accents. Normalise all three, drop the suffix, and take the final surname
// token — the pair still has to match on BOTH players (see findApiTennisFixture),
// so collapsing to one token keeps collision risk as low as the old lastName().
const NAME_SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);
function normSurname(name) {
  const toks = (name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // strip accents
    .toLowerCase()
    .replace(/[.\-]/g, ' ')                            // hyphen/dot -> space
    .trim().split(/\s+/)
    .filter(t => t && !NAME_SUFFIXES.has(t));
  return toks[toks.length - 1] || '';
}

function surfaceFromEvent(event) {
  const s = (event.sport_title || '').toLowerCase();
  if (s.includes('wimbledon')) return 'grass';
  if (s.includes('roland garros') || s.includes('french open')) return 'clay';
  return 'hard';
}

// TEN-308: computeDay's input for an api-tennis fixture. event_date + event_time is the Berlin
// wall clock, so the instant goes through berlinWallMs — read as UTC, `m.day` flipped to 'past'
// 2 h late and a 00:00–01:59 Berlin start landed on the next UTC day. No usable time → the bare
// date, as before.
function apiTennisCommence(date, time) {
  const ms = berlinWallMs(date, time);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : date;
}

function computeDay(commenceTime) {
  const matchDate = new Date(commenceTime);
  const now = new Date();
  const dayMs = 86400000;
  const dateStr = d => d.toISOString().split('T')[0];
  const matchDay = dateStr(matchDate);

  const threeDaysAgo = dateStr(new Date(now.getTime() - 3 * dayMs));
  const twoDaysAgo = dateStr(new Date(now.getTime() - 2 * dayMs));
  const yesterday = dateStr(new Date(now.getTime() - dayMs));
  const today = dateStr(now);
  const tomorrow = dateStr(new Date(now.getTime() + dayMs));
  const dayAfterTomorrow = dateStr(new Date(now.getTime() + 2 * dayMs));

  if (matchDay === threeDaysAgo) return 'daymin3';
  if (matchDay === twoDaysAgo) return 'daymin2';
  if (matchDay === yesterday) return 'yesterday';
  if (matchDay === today) return matchDate < now ? 'past' : 'today';
  if (matchDay === tomorrow) return 'tomorrow';
  if (matchDay === dayAfterTomorrow) return 'day2';
  if (matchDate < now) return 'past'; // older than 3 days ago
  return 'later'; // further out than day2 — visible only under "All days"
}

// =================================================================
// API-TENNIS.COM — fixtures (for player keys), H2H, career stats
// All three endpoints below CONFIRMED working against real trial-key data.
// =================================================================
async function fetchApiTennisFixtures(dateStartStr, dateStopStr) {
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=${dateStartStr}&date_stop=${dateStopStr}&event_type_key=265`; // 265 = Atp Singles
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return [];
  return sanitizeFixtures(Array.isArray(data.result) ? data.result : []);
}

// get_H2H is confirmed live to sometimes OMIT real completed matches that
// DO exist in the underlying fixtures database — e.g. the 2022 Wimbledon QF
// and 2023 Wimbledon SF between Sinner/Djokovic, and separately the 2019
// Basel and 2021 Wimbledon meetings between Fritz/Zverev, are all absent
// from get_H2H's response but present via get_fixtures?player_key=<key>,
// fully scored with a real winner. This backfills those gaps: get_fixtures
// accepts a player_key param that returns one player's full match list
// across a date range in a single request (confirmed live: 185 real Sinner
// matches for 2021-2023, 425 real Fritz matches for 2015-2026, each in one
// call), so we scope it to firstPlayerKey and filter locally for matches
// against secondPlayerKey — one extra request per H2H lookup, not a
// monthly ATP-wide scan. TEN-263: this backfill still asks for ATP singles only
// (event_type_key=265); a Challenger / ITF meeting get_H2H omits is NOT backfilled.
//
// Date range: intentionally NOT limited to PROFILE_YEARS_BACK (that window
// is specific to the tournament-profile builder's own reliability cutoff).
// Confirmed live that get_fixtures has real, correctly-classified matches
// older than that window (2019 Basel), so the backfill queries as far back
// as 2000 — before any active player's pro career — to avoid silently
// missing older real meetings for any pair the pipeline processes.
async function fetchH2HSupplement(firstPlayerKey, secondPlayerKey) {
  const start = '2000-01-01';
  const stop = new Date().toISOString().split('T')[0];
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=${start}&date_stop=${stop}&event_type_key=265&player_key=${firstPlayerKey}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return [];
  return sanitizeFixtures(Array.isArray(data.result) ? data.result : []).filter(f =>
    (String(f.first_player_key) === String(secondPlayerKey) || String(f.second_player_key) === String(secondPlayerKey)) &&
    (f.event_winner === 'First Player' || f.event_winner === 'Second Player')
    // Qualifying-round meetings ARE counted here (Flashscore rule, TEN-8
    // 2026-08-04 founder ruling: "add all the head to head meetings"). A
    // qualifying meeting is a real head-to-head result — e.g. the 2026
    // Montreal qualifying final Popyrin d. Kokkinakis — so it must show, in
    // line with the same all-qualifying rule already applied to Recent Form
    // and every archive-record surface. No event_qualification gate here;
    // exhibitions are still excluded downstream by the
    // event_type_type === 'Atp Singles' check in fetchH2H.
  );
}

// TEN-263 (founder ruling 2026-09-24): H2H covers all of men's singles — ATP,
// Challenger and ITF — not the ATP tour only. Exhibitions (and every other
// event type: doubles, juniors, UTR, women's) stay out. One set, so the meeting
// list, the record and the model's H2H layer all read the same population.
const H2H_EVENT_TYPES = new Set(['Atp Singles', 'Challenger Men Singles', 'Itf Men Singles']);
// Team events and exhibitions count in a head-to-head exactly as the ATP counts
// them in its official win-loss record (founder ruling 2026-09-25, TEN-273: "do as
// the ATP"): Davis Cup, ATP Cup, United Cup, Laver Cup, the Olympics and the Next
// Gen Finals count; Hopman Cup (an ITF-sanctioned mixed event) and exhibitions (UTS,
// Six Kings Slam, …) do not. api-tennis tags Hopman Cup "Atp Singles", so the
// event-type filter alone keeps it — this name test removes it. The dashboard's
// TEN-437 (founder 2026-10-16, correction "ATP rules apply to head-to-head only"): the H2H population's list IS
// h2h-core.js ATP_RECORD_NOT_COUNTED — read, never copied (also the Asian Games and Davis Cup Group III/IV, absent from
// ATP's H2H). Only H2H reads it.
const H2H_NOT_ATP_RECORD = require('./h2h-core.js').ATP_RECORD_NOT_COUNTED;
// The single qualifying rule (founder 2026-10-30): every builder that decides "is this row qualifying?" asks h2h-core.
const H2H_QUAL_RULE = require('./h2h-core.js').qualifyingByMainDraw;
// Form keeps its OWN list, never the H2H one (founder TEN-380 + TEN-383 2026-10-04; kept by the 2026-10-16 correction):
// Laver Cup, Hopman Cup and exhibitions out; Challengers / ITF / qualifying (TEN-8, 2026-08-03), the Asian Games and
// Davis Cup Group III/IV stay in. The card's Recent form %, the Form tab, Key factors' Recent form, the profile ribbon and
// the matchup matrix count the same matches: the same list as FH_FORM_NOT_ATP_RECORD, player-profile-v2.js and
// tools/build-matchup-matrix.js (test-ten437-h2h.mjs "Form keeps its own list" pins all four).
const FORM_EVENTS_NOT_COUNTED = /hopman cup|ultimate tennis showdown|\buts\b|six kings|exhibition|kooyong classic|mubadala world tennis/i;
const FORM_NOT_ATP_RECORD = new RegExp('laver cup|' + FORM_EVENTS_NOT_COUNTED.source, 'i');
function h2hCountsInAtpRecord(m) {
  return !H2H_NOT_ATP_RECORD.test(String((m && (m.tournament_name || m.tournament)) || ''));
}
// Level of one meeting, carried on every h2h.matches row so every surface that
// shows the record can say what it is built on (a 3-1 on ITF meetings must not
// read as an ATP record).
function h2hLevelOf(eventType) {
  return eventType === 'Challenger Men Singles' ? 'CH' : eventType === 'Itf Men Singles' ? 'ITF' : 'ATP';
}
// TEN-263 (founder ruling 2026-09-24): who won a meeting is decided by PLAYER KEY,
// never by surname. "Z. Zhang" is both Zhizhen (590) and Ze Zhang; a surname rule
// orients their meetings by coin-flip. Every get_H2H / get_fixtures row carries
// first_player_key / second_player_key. true = p1 was the fixture's first player,
// false = second, null = the row doesn't carry p1 at all (not one of p1's meetings,
// so it can't be oriented and is not counted).
function h2hP1WasFirst(m, p1Key) {
  const k = String(p1Key);
  if (String(m.first_player_key) === k) return true;
  if (String(m.second_player_key) === k) return false;
  return null;
}
// TEN-263 (founder ruling 2026-09-24): a match never counts in its own H2H record.
// get_H2H lists a finished board match among the pair's meetings, so the card,
// the model's H2H layer and the H2H page all counted today's result as history.
function h2hExcludeOwn(rows, ownEventKey) {
  if (ownEventKey == null || ownEventKey === '') return rows || [];
  return (rows || []).filter(m => String(m.event_key) !== String(ownEventKey));
}
// Final pass over the whole board before matches.json is written (the model reads
// that file): the same rule for any match whose h2h was built before the rule
// existed or carried over. Returns the number of rows removed.
function stripOwnFixtureFromH2H(matches) {
  let removed = 0;
  for (const m of matches || []) {
    const h = m && m.h2h;
    if (!h || !Array.isArray(h.matches)) continue;
    const own = String(eventKeyOf(m));
    const kept = h.matches.filter(r => !(r && r.eventKey != null && String(r.eventKey) === own));
    if (kept.length === h.matches.length) continue;
    removed += h.matches.length - kept.length;
    h.matches = kept;
    h.p1Wins = kept.filter(r => r.p1Won).length;
    h.p2Wins = kept.length - h.p1Wins;
    h.record = `${h.p1Wins}-${h.p2Wins}`;
  }
  return removed;
}

async function fetchH2H(firstPlayerKey, secondPlayerKey) {
  const url = `${API_TENNIS_BASE}?method=get_H2H&APIkey=${API_TENNIS_KEY}&first_player_key=${firstPlayerKey}&second_player_key=${secondPlayerKey}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return null;
  // get_H2H returns `result` as an object { H2H, firstPlayerResults, ... }, but
  // can hand back a non-object (or omit it) on a no-data/error response; treat
  // anything that isn't a plain object as empty so the accesses below can't throw.
  const result = (data.result && typeof data.result === 'object' && !Array.isArray(data.result))
    ? data.result : {};
  // Exclude pure exhibitions (e.g. Six Kings Slam, tagged "Exhibition Men" by
  // this API) — confirmed live these are NOT part of official head-to-head
  // records. Laver Cup / United Cup matches are tagged "Atp Singles" and DO
  // count, so they're kept. TEN-263: Challenger and ITF singles count too
  // (H2H_EVENT_TYPES); measured on the 2026-09-24 board, get_H2H returned 24 ATP,
  // 5 Challenger and 1 ITF meeting across 27 pairs.
  // TEN-313 (N2): a walkover is not a meeting — it never enters the H2H record.
  const officialH2H = (Array.isArray(result.H2H) ? result.H2H : []).filter(m => H2H_EVENT_TYPES.has(m.event_type_type)).filter(h2hCountsInAtpRecord).filter(m => !isWalkover(m));

  // Backfill matches get_H2H omitted but the fixtures database actually has,
  // deduped by event_key so nothing already present gets double-counted.
  const seenKeys = new Set(officialH2H.map(m => m.event_key));
  const supplement = await fetchH2HSupplement(firstPlayerKey, secondPlayerKey);
  for (const m of supplement) {
    if (!seenKeys.has(m.event_key) && m.event_type_type === 'Atp Singles' && h2hCountsInAtpRecord(m) && !isWalkover(m)) {
      officialH2H.push(m);
      seenKeys.add(m.event_key);
    }
  }

  return {
    headToHead: officialH2H,
    p1RecentResults: result.firstPlayerResults,
    p2RecentResults: result.secondPlayerResults,
  };
}

function summarizeH2H(h2hMatches, p1Key) {
  let p1Wins = 0, p2Wins = 0;
  for (const m of h2hMatches || []) {
    const p1WasFirst = h2hP1WasFirst(m, p1Key);
    if (p1WasFirst === null) continue;
    const winnerIsFirst = m.event_winner === 'First Player';
    const p1Won = p1WasFirst ? winnerIsFirst : !winnerIsFirst;
    if (p1Won) p1Wins++; else p2Wins++;
  }
  return { p1Wins, p2Wins, record: `${p1Wins}-${p2Wins}` };
}

// Full past-meeting list from get_H2H's raw H2H array — same player-key
// orientation as summarizeH2H() above (h2hP1WasFirst), so a match's winner here can
// never disagree with the overall record. get_H2H doesn't return a surface
// field directly (confirmed live) — surface is derived from tournament_key
// via the same surfaceMap already used elsewhere in the pipeline (e.g.
// seasonRowFromFixtures), not a new lookup.
function buildH2HMatchList(h2hMatches, p1Key, surfaceMap) {
  return (h2hMatches || [])
    .filter(m => h2hP1WasFirst(m, p1Key) !== null)
    .map(m => {
      const p1WasFirst = h2hP1WasFirst(m, p1Key);
      const winnerIsFirst = m.event_winner === 'First Player';
      const p1Won = p1WasFirst ? winnerIsFirst : !winnerIsFirst;
      // event_final_result is always "player1 sets - player2 sets" in RAW
      // fixture order, NOT self-first — same reordering already applied in
      // recentFormFromFixtures/loadTournamentProfiles for the same raw quirk.
      let result = m.event_final_result;
      if (!p1WasFirst && result && result.includes('-')) {
        const parts = result.split('-').map(s => s.trim());
        if (parts.length === 2) result = `${parts[1]} - ${parts[0]}`;
      }
      return {
        date: m.event_date,
        tournament: m.tournament_name,
        round: m.tournament_round || null,
        surface: fixtureSurface(m, surfaceMap) || null,
        p1Won,
        result,
        // A qualifying-round meeting now COUNTS in the H2H (TEN-8 Flashscore
        // ruling) but its raw round string (e.g. "Montreal - Final") reads
        // like a main-draw final, so flag it and let the row mark it 'Q' —
        // same treatment Recent Form already gives qualifying matches.
        qualifying: m.event_qualification === 'True',
        // The row's identity, and the only way it can reach its own
        // setstats/{ek}.json and pbp/{ek}.json shards — without it an H2H row is
        // text with nothing to join to.
        eventKey: m.event_key,
        // TEN-263: 'ATP' | 'CH' | 'ITF' (h2hLevelOf). Every reader that shows the
        // record shows the level mix off this field.
        level: h2hLevelOf(m.event_type_type),
      };
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

// Year-by-year record at THIS specific tournament, for ONE player.
//
// Deliberately NOT sourced from loadTournamentProfiles()'s allEditionMatches
// — that whole-tour month-by-month scan is capped at PROFILE_YEARS_BACK
// because it has to see every player's matches per edition to work out the
// champion/draw size. A single player's OWN record doesn't need that: same
// player_key + wide-date-range pattern already proven for the H2H backfill
// (fetchH2HSupplement) returns one player's entire fixture history in a
// single call regardless of how far back it goes (confirmed live: 425 real
// Fritz fixtures spanning 2015-2026 in one call) — no cost reason to cap
// this the way the whole-tour scan has to be. CONFIRMED GAP: qualifying-round
// matches are excluded (`event_qualification === 'True'`), so a separate
// qualifying-round record can't be derived from this data.
function roundLabel(round) {
  if (!round) return null;
  const parts = round.split(' - ');
  return parts.length > 1 ? parts[parts.length - 1].trim() : round.trim();
}
async function fetchPlayerTournamentMatches(playerKey, hintKey) {
  const stop = new Date().toISOString().split('T')[0];
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=2000-01-01&date_stop=${stop}&event_type_key=265&player_key=${playerKey}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return [];
  const fx = sanitizeFixtures(Array.isArray(data.result) ? data.result : []);
  // The single qualifying rule (founder 2026-10-30): main draw only (N7) = not flagged AND not a word round before his
  // first "1/N-finals" round of that edition (h2h-core qualifyingByMainDraw); round-robin / team events keep theirs.
  const edRows = new Map();
  const edKey = f => `${f.tournament_key}|${f.tournament_season || String(f.event_date || '').slice(0, 4)}`;
  for (const f of fx) if (f.tournament_round) { if (!edRows.has(edKey(f))) edRows.set(edKey(f), []); edRows.get(edKey(f)).push({ date: f.event_date, round: f.tournament_round }); }
  const ruleQual = f => !ROUND_ROBIN_NAMES.test(f.tournament_name || '') && H2H_QUAL_RULE({ date: f.event_date, round: f.tournament_round }, edRows.get(edKey(f)));
  return fx
    .filter(f =>
      f.tournament_name && f.tournament_name.includes(hintKey) &&
      f.tournament_round && f.event_qualification !== 'True' && !ruleQual(f) &&
      (f.event_winner === 'First Player' || f.event_winner === 'Second Player')
    )
    // TEN-313: carry the walkover verdict trimFixture drops, so buildTournamentHistory can
    // keep a walkover out of the W-L (N2: a walkover is not a match played).
    .map(f => (f.event_status === 'Walk Over' ? { ...trimFixture(f), walkover: true } : trimFixture(f)));
}
function buildTournamentHistory(matches, playerKey) {
  if (!matches || matches.length === 0) return null;
  const bySeason = {};
  // TEN-313 (N2, founder ruling 2026-09-28, "as the ATP rules and the ATP website do"): a
  // walkover — given or received — is neither a win nor a loss: it leaves the W-L and the
  // edition's match count. The round it sits in still counts as reached (roundReached).
  // Founder 2026-10-22 (N6 reversed): it IS listed — a `walkover: true` row in the edition's
  // match list — and an edition he left by a walkover given is an edition, with the round
  // reached (Griekspoor, Vienna 2025 = QF). Still no gap-year fill (TEN-320). An in-match
  // retirement is a match.
  const woGiven = {}; // season -> walkover fixtures (either side)
  for (const m of matches) {
    const season = m.season || m.date.slice(0, 4);
    if (m.walkover) {
      (woGiven[season] = woGiven[season] || []).push(m);
      continue;
    }
    if (!bySeason[season]) bySeason[season] = [];
    bySeason[season].push(m);
  }
  const years = [];
  let longMatches = 0; // matches that went over 3.5 total sets (4 or 5)
  let scoredMatches = 0; // matches where the set score could actually be parsed
  for (const [season, seasonMatches] of Object.entries(bySeason)) {
    let won = 0, lost = 0;
    for (const m of seasonMatches) {
      const isP1 = String(m.p1Key) === String(playerKey);
      const didWin = (m.winner === 'First Player' && isP1) || (m.winner === 'Second Player' && !isP1);
      if (didWin) won++; else lost++;
    }
    const latest = seasonMatches.concat(woGiven[season] || []).reduce((a, b) => (b.date > a.date ? b : a));
    const woRows = (woGiven[season] || []).map((m) => {
      const isP1 = String(m.p1Key) === String(playerKey);
      const won2 = (m.winner === 'First Player' && isP1) || (m.winner === 'Second Player' && !isP1);
      return { date: m.date, opponent: isP1 ? m.p2 : m.p1, round: roundLabel(m.round), won: won2, result: null, walkover: true, eventKey: m.eventKey || null };
    });
    // Per-match detail (opponent, round, self-first score, win/loss) for this
    // edition — same self-first score reordering already used in
    // buildH2HMatchList (event_final_result is always "player1 sets -
    // player2 sets" in raw fixture order, not self-first).
    const matchList = seasonMatches
      .map(m => {
        const isP1 = String(m.p1Key) === String(playerKey);
        const opponent = isP1 ? m.p2 : m.p1;
        const won2 = (m.winner === 'First Player' && isP1) || (m.winner === 'Second Player' && !isP1);
        let result = m.result;
        if (!isP1 && result && result.includes('-')) {
          const parts = result.split('-').map(s => s.trim());
          if (parts.length === 2) result = `${parts[1]} - ${parts[0]}`;
        }
        // "Over 3.5 sets" = the match went 4 or 5 sets (i.e. wasn't decided
        // in straight sets) — parsed straight from the same self-first
        // result string, no separate API field needed.
        if (result && result.includes('-')) {
          const nums = result.split('-').map(s => parseInt(s.trim(), 10));
          if (nums.length === 2 && !nums.some(Number.isNaN)) {
            scoredMatches++;
            if (nums[0] + nums[1] > 3.5) longMatches++;
          }
        }
        return { date: m.date, opponent, round: roundLabel(m.round), won: won2, result, eventKey: m.eventKey || null };
      })
      .concat(woRows)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    years.push({ year: season, matchCount: seasonMatches.length, won, lost, roundReached: roundLabel(latest.round), matches: matchList });
  }
  // An edition whose only matches were walkovers, given or received (founder 2026-10-22): an edition he entered,
  // 0-0, the round reached, its walkover rows listed.
  for (const season of Object.keys(woGiven)) {
    if (bySeason[season]) continue;
    const latest = woGiven[season].reduce((a, b) => (b.date > a.date ? b : a));
    const matchList = woGiven[season].map((m) => {
      const isP1 = String(m.p1Key) === String(playerKey);
      const won2 = (m.winner === 'First Player' && isP1) || (m.winner === 'Second Player' && !isP1);
      return { date: m.date, opponent: isP1 ? m.p2 : m.p1, round: roundLabel(m.round), won: won2, result: null, walkover: true, eventKey: m.eventKey || null };
    }).sort((a, b) => new Date(b.date) - new Date(a.date));
    const givenOnly = matchList.every((x) => !x.won);
    years.push({ year: season, matchCount: 0, won: 0, lost: 0, roundReached: roundLabel(latest.round), matches: matchList,
      ...(givenOnly ? { woGivenOnly: true } : {}) });
  }
  if (years.length === 0) return null;

  // TEN-320 (founder N6, 2026-09-28): list ONLY editions the player actually entered.
  // A gap year between the first and last edition used to be filled with a synthesised
  // 0-0 "Withdrawal" row — including editions never held (Tokyo 2020/2021, Laver Cup
  // 2020). A year with no fixture is not an edition entered, so it gets no row.
  years.sort((a, b) => parseInt(b.year, 10) - parseInt(a.year, 10));
  return {
    editionsPlayed: years.filter((y) => !y.woGivenOnly).length,
    totalWon: years.reduce((s, y) => s + y.won, 0),
    totalLost: years.reduce((s, y) => s + y.lost, 0),
    longMatches,
    longMatchesPlayed: scoredMatches,
    longMatchPct: scoredMatches > 0 ? Math.round((longMatches / scoredMatches) * 100) : 0,
    years,
  };
}

// Recent form: filters get_H2H's recentResults field (reuses the H2H call —
// no extra request needed) down to real main-tour matches, resolves self vs.
// opponent by player KEY (not name/position — confirmed live that position
// varies entry to entry), normalizes the score to self-first order, and
// derives the surface from the same TOURNAMENT_VENUE_HINTS lookup already
// used for tournament profiles. The win % and the returned match list are
// computed from the exact same filtered array, so they can never visually
// contradict each other in the UI.
//
// CONFIRMED live against the real API: get_H2H returns at most 10 entries
// per player (not 20 — that's a competitor's own model window, not a real
// limit of this data source), and raw entries mix in Exhibition/Challenger/
// ITF/qualifying matches alongside real ATP Singles results — filtered out
// below to keep "recent form" meaning real tour-level form.
async function fetchPlayerStats(playerKey) {
  const url = `${API_TENNIS_BASE}?method=get_players&APIkey=${API_TENNIS_KEY}&player_key=${playerKey}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return null;
  return data.result?.[0] || null;
}

// CONFIRMED FIX: `stats` mixes singles/doubles/mixed_doubles together,
// and some seasons have "" instead of a number — both handled here.
function surfaceWinRate(playerStats, surface) {
  const wonKey = `${surface}_won`;
  const lostKey = `${surface}_lost`;
  let won = 0, lost = 0;
  for (const season of playerStats?.stats || []) {
    if (season.type !== 'singles') continue;
    won += parseInt(season[wonKey], 10) || 0;
    lost += parseInt(season[lostKey], 10) || 0;
  }
  const total = won + lost;
  return total > 0 ? Math.round((won / total) * 1000) / 10 : null;
}

// TEN-131/133 note: currentSinglesRank returns the latest season-stat `rank`
// from get_players, which lagged the live ATP list (474/480 wrong). It is no
// longer used to emit a player's current rank — that now comes from live
// get_standings via loadAtpStandings()/atpRankByKey below. Kept only for
// reference; do NOT reintroduce it as a rank source.
function currentSinglesRank(playerStats) {
  const singlesSeasons = (playerStats?.stats || [])
    .filter(s => s.type === 'singles' && s.season && s.rank)
    .sort((a, b) => parseInt(b.season, 10) - parseInt(a.season, 10));
  return singlesSeasons[0]?.rank || null;
}

// TEN-133 (founder ruling 2026-09-02): the app's current ATP singles rank is the
// live get_standings `place`, joined to our profiles/matches by api-tennis
// player_key. This replaces the buggy season-stat rank (currentSinglesRank) at
// every emission site. Fail-CLOSED: the live standings list is ~2,296 rows; a
// partial return in the 500-1,500 range would pass a naive check while silently
// dashing hundreds of ranks, so if the fetch yields fewer than MIN_STANDINGS_ROWS
// ranked players we throw and the whole run writes nothing — leaving yesterday's
// data live, which is the safe failure. Unmatched players -> null (dash).
const MIN_STANDINGS_ROWS = 1800;
let atpRankByKey = new Map();
// TEN-206: the same get_standings response also carries `player` and `country`,
// which this loader used to read and throw away. Search coverage was welded to
// the profile payload — the dropdown filtered player-profiles.json, so a player
// was findable only if his full profile had been published, and on a 4-match
// board that collapsed to 31 names ("Alexander Zverev" -> "No player found").
// Keeping the two discarded columns decouples them at zero extra API cost.
// key -> { key, name, rank, country }, ranked order preserved from the feed.
let atpStandingRows = [];
async function loadAtpStandings() {
  const url = `${API_TENNIS_BASE}?method=get_standings&APIkey=${API_TENNIS_KEY}&event_type=ATP`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`get_standings HTTP ${res.status} — failing closed, run writes nothing.`);
  const data = await res.json();
  const rows = Array.isArray(data.result) ? data.result : [];
  const map = new Map();
  const standingRows = [];
  for (const r of rows) {
    if (r && r.player_key != null) {
      // Dash (null), never 0: a blank/non-numeric place must not coerce to rank 0
      // (Number("") === 0). Only a genuine positive integer place is a rank.
      const place = Number(r.place);
      const rank = (Number.isFinite(place) && place >= 1) ? place : null;
      map.set(String(r.player_key), rank);
      if (r.player) {
        // ranking points (Points to defend: rank if out first round); a blank / non-numeric figure is null, never 0
        const pts = r.points == null || r.points === '' ? NaN : Number(String(r.points).replace(/[^\d.]/g, ''));
        standingRows.push({ key: String(r.player_key), name: String(r.player), rank, country: r.country || null, points: Number.isFinite(pts) ? pts : null });
      }
    }
  }
  if (map.size < MIN_STANDINGS_ROWS) {
    throw new Error(`get_standings returned ${map.size} ranked players (< ${MIN_STANDINGS_ROWS}) — failing closed: run writes nothing, yesterday's data stays live.`);
  }
  standingRows.sort((a, b) => {
    const ra = a.rank == null ? Infinity : a.rank;
    const rb = b.rank == null ? Infinity : b.rank;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
  atpStandingRows = standingRows;
  return map;
}

// Year-by-year singles record, most recent season first. Same singles-only
// filter as surfaceWinRate(), but unlike that function this one does NOT
// coalesce "" to 0 — a blank surface value means the player didn't play
// that surface that year, which is a different fact than 0 wins/0 losses,
// so it's preserved as `null` and the UI shows "—" instead of a false 0/0.
function wonLostOrNull(season, wonKey, lostKey) {
  const wonRaw = season[wonKey];
  const lostRaw = season[lostKey];
  const hasData = wonRaw !== '' && wonRaw !== undefined && wonRaw !== null
    && lostRaw !== '' && lostRaw !== undefined && lostRaw !== null;
  if (!hasData) return null;
  return { won: parseInt(wonRaw, 10) || 0, lost: parseInt(lostRaw, 10) || 0 };
}

// Earliest season shown in the year-by-year table. Capped so every player's
// column covers the same range (some players have 20+ years of data, others
// far less — an uncapped table would be long and uneven side by side).
const YEARLY_BREAKDOWN_MIN_SEASON = 2015;

// CONFIRMED GAP: get_players' per-season `stats` aggregate lags for the
// current year — sometimes missing entirely (Djokovic has no 2026 row at
// all), sometimes present but incomplete (Auger-Aliassime shows 1/1 for
// 2026 despite having played far more real matches, per get_fixtures).
// The current season is therefore excluded here and computed separately,
// live, from real match results (see seasonRowFromFixtures below) — every
// other season still comes from this aggregate, which is stable/complete.
function yearlyBreakdown(playerStats) {
  const currentYear = new Date().getFullYear();
  return (playerStats?.stats || [])
    .filter(s => s.type === 'singles' && s.season
      && parseInt(s.season, 10) >= YEARLY_BREAKDOWN_MIN_SEASON
      && parseInt(s.season, 10) !== currentYear)
    .map(season => ({
      year: season.season,
      clay: wonLostOrNull(season, 'clay_won', 'clay_lost'),
      hard: wonLostOrNull(season, 'hard_won', 'hard_lost'),
      grass: wonLostOrNull(season, 'grass_won', 'grass_lost'),
      // Total is API-Tennis's own season total (matches_won/matches_lost),
      // not a sum of the 3 tracked surfaces — some seasons include carpet
      // or other surfaces not broken out individually above.
      total: wonLostOrNull(season, 'matches_won', 'matches_lost'),
    }))
    .sort((a, b) => parseInt(b.year, 10) - parseInt(a.year, 10));
}

// A walkover is NOT a match played (founder ruling 2026-09-28, TEN-312 N2: "as the
// ATP rules and the ATP website do"; supersedes TEN-8's "W/O received = win"). It is
// neither a win nor a loss for EITHER player, so every W-L record surface skips it —
// given or received. An in-match 'Retired' stays a match (a loss for the retiree),
// so we key on event_status, never on the empty scoreline (a retirement the provider
// stored with no partial score would else be misread as a walkover).
const isWalkover = (f) => f.event_status === 'Walk Over';
// TEN-437 founder ruling 2026-10-14 (card edd72529): a default counts in a player's record as ATP counts it. api-tennis
// marks a default "Awarded" (21 of 178,061 men's singles fixtures 2021–2026: 6 ATP, 4 Challenger, 11 ITF — Fils v
// M. Ymer Lyon 2023, Bublik v Rublev Dubai 2024 SF, Djokovic v Medvedev Beijing 2026 SF …). Every W–L history builder
// below takes these statuses (one list, so they stay in lockstep); the row carries `defaulted: true`, the field the TML
// archive rows already use. Stats builders (hold/break, situational, series, trading splits) are not history and keep
// their own lists.
const RECORD_STATUSES = ['Finished', 'Retired', 'Walk Over', 'Awarded'];
const isAwarded = (f) => f.event_status === 'Awarded';

// Year-by-year record across ALL tiers (ATP + Challenger + ITF), tallied from the
// broad recent-form fixtures (which span currentYear-5..now). Seasons older than
// that window fall back to the provider's ATP-only aggregates (yearlyBreakdown),
// flagged allTier:false so the UI can mark them. Newest-first; fully-empty years
// dropped; a surface cell is null when the player had no match on it that year
// (mirrors the provider-aggregate shape so the table renders identically).
// `courtMap` (tournament_key -> 'indoor'|'outdoor') is OPTIONAL and additive.
// When present each tier gains an `indoor` breakdown ALONGSIDE the existing
// clay/hard/grass buckets, which keep counting indoor matches exactly as they
// do today — nothing that reads those fields changes. The Record-by-season grid
// carves the Indoors column out at render time (hard_outdoor = hard - indoor.hard),
// which is the only arrangement where the columns still sum to Total.
//
// Only the fixtures-era rows can carry it. Pre-window rows come from
// yearlyBreakdown(playerStats) — the provider's ATP season aggregate, which has
// clay/hard/grass and no court type at all — so they carry `indoor: null` and
// the column dashes there rather than silently reading as zero indoor matches.
// TEN-444 (founder ruling TEN-443, 2026-10-17, .claude/rules/pipeline-records.md): a record counts professional
// singles only. api-tennis files junior Slam matches as "Boys Singles" / "Girls Singles"; the old /singles/ test let
// them through and tierOf() then filed them as 'chitf' (1,464 career-history rows, 65 profiled players, measured
// 2026-10-17). Decided on the EVENT TYPE, never the tournament name: 943 of those rows carry a plain Slam name and
// 31 more are "Pardubicka juniorka" (TEN-443 review count).
// Exhibitions ("Exhibition Men") and team-type events ("Teams Men") already fail the /singles/ test.
// TEN-446 (founder ruling 2026-10-17, comment b5b5ef00): women's events out too — "Itf Women Singles",
// "Challenger Women Singles", "Wta Singles". A name collision put 56 "Itf Women Singles" rows on men's keys (8 on
// 3 profiled players); 12 "ITF W15 Monastir … Men" rows are men's matches ("Itf Men Singles") and stay counted, so
// again the EVENT TYPE decides, never the tournament name.
function isCountedSinglesFixture(f) {
  const t = String((f && f.event_type_type) || '');
  return /singles/i.test(t) && !/doubles/i.test(t) && !/\b(?:boys|girls|women|wta)\b/i.test(t);
}

function buildAllTierYearly(fixtures, playerKey, playerStats, currentYear, surfaceMap, courtMap) {
  // Defaulted from the cache rather than threaded through every caller: this has
  // eight call sites across three match builders, and a new required parameter
  // on all of them is more surface area than the feature is worth. Passing one
  // explicitly (the tests do) still wins.
  if (courtMap === undefined) courtMap = defaultCourtMap();
  const cutoff = currentYear - 5;
  const isSingles = isCountedSinglesFixture;   // TEN-444: juniors out, by event type
  const tierOf = f => /atp/i.test(f.event_type_type || '') ? 'atp' : 'chitf';
  const blank = () => ({ won: 0, lost: 0 });
  const blankTier = () => ({
    total: blank(), clay: blank(), hard: blank(), grass: blank(),
    indoor: { total: blank(), clay: blank(), hard: blank(), grass: blank() },
  });
  const byYear = {}; // year -> { atp: {...}, chitf: {...} }
  for (const f of (fixtures || [])) {
    if (!isSingles(f)) continue;
    if (!RECORD_STATUSES.includes(f.event_status)) continue;
    // Qualifying rounds ARE counted (founder ruling 2026-08-04, TEN-8): the record
    // must match Flashscore, which counts every professional match — main draw AND
    // qualifying. The old `!== 'False'` gate dropped qualifying (and null-flagged)
    // rows, making our record a strict subset of the public one. No qualification
    // filter now — decided singles at any level/round count.
    if (!f.event_winner) continue;
    const isFirst = String(f.first_player_key) === String(playerKey);
    const isSecond = String(f.second_player_key) === String(playerKey);
    if (!isFirst && !isSecond) continue;
    const year = String(f.event_date || '').slice(0, 4);
    if (!/^\d{4}$/.test(year) || parseInt(year, 10) < cutoff) continue;
    const won = (f.event_winner === 'First Player' && isFirst) || (f.event_winner === 'Second Player' && isSecond);
    if (isWalkover(f)) continue; // a walkover is not a match played (TEN-313)
    if (!byYear[year]) byYear[year] = { atp: blankTier(), chitf: blankTier() };
    const bucket = byYear[year][tierOf(f)];
    bucket.total[won ? 'won' : 'lost']++;
    const surface = fixtureSurface(f, surfaceMap);
    if (surface && bucket[surface]) bucket[surface][won ? 'won' : 'lost']++;
    // Additive: the surface buckets above are left counting indoor matches, so
    // no existing consumer moves. Indoor is recorded a second time, per surface,
    // purely so the grid can subtract it.
    if ((courtMap && courtMap.get(String(f.tournament_key)) === 'indoor') || (typeof fixtureTeamIndoor === 'function' && fixtureTeamIndoor(f, surfaceMap))) {
      bucket.indoor.total[won ? 'won' : 'lost']++;
      if (surface && bucket.indoor[surface]) bucket.indoor[surface][won ? 'won' : 'lost']++;
    }
  }
  const nn = b => (b.won + b.lost > 0 ? b : null);
  const sum = (a, b) => ((a || b) ? { won: (a ? a.won : 0) + (b ? b.won : 0), lost: (a ? a.lost : 0) + (b ? b.lost : 0) } : null);
  const indoorObj = (i) => {
    const o = { total: nn(i.total), clay: nn(i.clay), hard: nn(i.hard), grass: nn(i.grass) };
    return o.total ? o : null;      // a year with no indoor match carries no key
  };
  const sumIndoor = (a, b) => {
    if (!a && !b) return null;
    return {
      total: sum(a && a.total, b && b.total), clay: sum(a && a.clay, b && b.clay),
      hard: sum(a && a.hard, b && b.hard), grass: sum(a && a.grass, b && b.grass),
    };
  };
  const tierObj = t => ({
    total: nn(t.total), clay: nn(t.clay), hard: nn(t.hard), grass: nn(t.grass),
    indoor: indoorObj(t.indoor),
  });
  const hasAny = t => t.total || t.clay || t.hard || t.grass;
  // 2021+ rows carry per-tier (atp / chitf) splits AND a combined all-tier view
  // (total/clay/hard/grass) so the default "All" render is unchanged.
  const allTierRows = Object.entries(byYear).map(([year, tiers]) => {
    const atp = tierObj(tiers.atp), chitf = tierObj(tiers.chitf);
    return {
      year, allTier: true,
      total: sum(atp.total, chitf.total), clay: sum(atp.clay, chitf.clay), hard: sum(atp.hard, chitf.hard), grass: sum(atp.grass, chitf.grass),
      indoor: sumIndoor(atp.indoor, chitf.indoor),
      atp: hasAny(atp) ? atp : null, chitf: hasAny(chitf) ? chitf : null,
    };
  });
  // Pre-window rows: the provider's season aggregates. `indoor: null` is load-bearing
  // — it is the difference between "this player played no indoor matches in 2018" and
  // "2018 predates any court-type source", and the grid must dash the second rather
  // than print 0-0.
  // TEN-313 (N3, founder ruling 2026-09-28): the aggregate is ALL-TIER, not ATP — it
  // exceeded the tour-level rows held on 1,325 of 1,415 deployed pre-window rows
  // (Giustino 2015-20: 344 vs 4) — so it carries NO tier split: `atp` and `chitf` are
  // null. A pre-window row gains an `atp` split only when reconcileYearRows adopts its
  // tour-level career-history rows, i.e. when every match it counts is tour-level.
  const preRows = yearlyBreakdown(playerStats)
    .filter(r => parseInt(r.year, 10) < cutoff)
    .map(r => ({
      year: r.year, allTier: false,
      total: r.total, clay: r.clay, hard: r.hard, grass: r.grass, indoor: null,
      atp: null, chitf: null,
    }));
  return [...allTierRows, ...preRows]
    .filter(r => r.total || r.clay || r.hard || r.grass)
    .sort((a, b) => parseInt(b.year, 10) - parseInt(a.year, 10));
}

// Flat all-tier match list (currentYear-5..now) for the Overview year-table
// drill-down: click a year+surface number -> see those matches (tournament,
// date, opponent, score). Powers the lazily-loaded player-histories.json side
// file. Newest-first. Rows are the row-level twin of buildAllTierYearly's counts
// over the same fixtures — the two MUST stay tallyable against each other, which
// is why an unknown-surface row is kept rather than dropped (see below).
// No matchStats — kept lean so the side file stays small.
// `courtMap` defaults exactly as buildAllTierYearly's does, so a row's `indoor` and the table's Indoors read one map.
function playerMatchHistory(fixtures, playerKey, currentYear, surfaceMap, courtMap) {
  if (courtMap === undefined) courtMap = defaultCourtMap();
  const cutoff = currentYear - 5;
  const isSingles = isCountedSinglesFixture;   // TEN-444: juniors out, by event type
  const out = [];
  for (const f of (fixtures || [])) {
    if (!isSingles(f)) continue;
    if (!RECORD_STATUSES.includes(f.event_status)) continue;
    // Include qualifying rounds — must stay in lockstep with buildAllTierYearly
    // (this is its row-level twin; the two are tallied against each other) and
    // match Flashscore. See the ruling note there.
    if (!f.event_winner) continue;
    const isFirst = String(f.first_player_key) === String(playerKey);
    const isSecond = String(f.second_player_key) === String(playerKey);
    if (!isFirst && !isSecond) continue;
    const year = String(f.event_date || '').slice(0, 4);
    if (!/^\d{4}$/.test(year) || parseInt(year, 10) < cutoff) continue;
    // Surface may be unknown (a tournament missing from get_tournaments, or a
    // carpet/other event). Such a row is KEPT with surface:null: buildAllTierYearly
    // counts it in the year's Total, so dropping it here would make the row list
    // shorter than the Total the user clicked — the exact mismatch this pair of
    // builders exists to avoid. The surface-scoped drills filter it out anyway.
    const rawSurface = fixtureSurface(f, surfaceMap);
    const surface = ['clay', 'hard', 'grass'].includes(rawSurface) ? rawSurface : null;
    const won = (f.event_winner === 'First Player' && isFirst) || (f.event_winner === 'Second Player' && isSecond);
    // A walkover is a ROW, never a match (founder 2026-10-22, reversing N6's "no row"): it ships flagged `walkover`
    // (the writer stamps it `incomplete`) and every tally skips it on the flag — tallyCareerYears here, the page's
    // spine readers there — so this list stays 1:1 tallyable against buildAllTierYearly's counts, which skip it too.
    const opponent = isFirst ? f.event_second_player : f.event_first_player;
    let result = f.event_final_result;
    if (isSecond && result && result.includes('-')) {
      const p = result.split('-').map(s => s.trim());
      if (p.length === 2) result = `${p[1]} - ${p[0]}`;
    }
    let round = f.tournament_round || '';
    if (round.includes(' - ')) round = round.split(' - ').pop().trim();
    const level = /atp/i.test(f.event_type_type || '') ? 'atp' : 'chitf';
    // eventKey is the row's identity: without it a drill-down row is a string of
    // text with nothing to join to, so the per-match shards (setstats/{ek}.json,
    // pbp/{ek}.json) are unreachable from here no matter how many exist. The
    // "kept lean" note above predates sharding — the cost is ~13 bytes on a row
    // in a lazily-loaded side file, against the alternative of fuzzy-matching a
    // date, a tournament name and an abbreviated opponent back to a fixture.
    // A retirement or a walkover leaves a score that contradicts the W/L badge:
    // the score column is sets-won-at-the-moment-play-stopped, so the player who
    // is ahead (or level, or on 0-0) can still be the loser, and a walkover has
    // no score at all. Carrying the feed's own verdict lets the drill-down say
    // `ret.`/`w/o` instead of rendering what reads as a wrong result.
    const retired = f.event_status === 'Retired';
    const walkover = f.event_status === 'Walk Over';
    const defaulted = isAwarded(f);   // TEN-437: a default ("Awarded") counts, flagged as the archive flags it
    // TEN-89 (Record-by-season panel; founder rulings, interaction 0c006daf,
    // 2026-08-28). The season drill (showOverviewMatches) reads this row's `round`
    // RAW, so a qualifying match served under the main-draw key — api-tennis merges
    // the qualifying draw under the same tournament_key and labels it with the
    // qualifying bracket's own "Final"/"Semi-finals" — reads as a main-draw round.
    // Classify qualifying with the SAME discriminator the editions path
    // (fetchPlayerCareerHistory) uses, so the two panels agree everywhere a record
    // is shown (the whole point of this ticket):
    //   (1) event_qualification === 'True' — PRIMARY, reliable at ATP 250/500 where
    //       the main draw is also best-of-three, so set-count can't discriminate
    //       (this is what catches the Choinski Dubai/Doha/Rotterdam 2026 case);
    //   (2) Slam set-count net — a completed Grand-Slam MAIN draw is best-of-five,
    //       so a winner who took <3 sets (and it isn't a ret/walkover) is a
    //       best-of-three qualifying match mislabelled with a main-draw round;
    //   (3) a structural first-loss net (post-pass below, after edition grouping),
    //       guarded by a '1/N-finals' hard main-draw certifier against the ~3.5%
    //       contradiction residual.
    // Founder ruling: LABEL ONLY. Qualifying rows stay COUNTED in the season W-L
    // totals (Flashscore rule 2026-08-04) — `won` and row presence are untouched,
    // so buildAllTierYearly's tallies and this list's row counts still reconcile;
    // only the displayed round string becomes the universal "Qualifying".
    const { id: _tid, display: _cname } = canonicalTournament(f.tournament_name);
    const _short = careerRoundShort(f.tournament_round);
    const _frac = /1\/\d+\s*-?\s*finals?/i.test(f.tournament_round || ''); // main-draw certifier
    let _qual = f.event_qualification === 'True';
    // TEN-157: never let the best-of-three set-count net override an unambiguous
    // main-draw round. A genuine Slam main-draw round carries a "1/N-finals"
    // label (_frac); a leaked qualifying row carries the qualifying bracket's own
    // word label (QF/SF/Final), so gating on !_frac cannot regress the TEN-89
    // net. Without this, a transient/non-final feed snapshot — winner already
    // declared while event_final_result still lags at e.g. "2 - 1" — mis-stamps
    // a real R64/R32 as 'Q' and freezes it in the 7-day history cache (Blockx
    // def. Trungelliti, US Open '26 R64, cached mid-match as 'Q').
    if (!_qual && !_frac && _cname && GRAND_SLAM_NAMES.has(_cname) && !retired && !walkover && !defaulted) {   // TEN-437: a default stops early too
      const sc = String(result).split('-').map(s => parseInt(s.trim(), 10));
      const winnerSets = (sc.length === 2 && sc.every(Number.isFinite)) ? Math.max(sc[0], sc[1]) : NaN;
      if (Number.isFinite(winnerSets) && winnerSets < 3) _qual = true;
    }
    // Edition key uses tournament_season (NOT the display `year`, which is the
    // event_date calendar year): a late-December edition carries the NEXT season's
    // number (e.g. Brisbane played 2024-12-30 is season 2025), so keying on the
    // calendar year would merge it with THIS January's edition of the same event
    // and corrupt the first-loss anchor below. Mirrors fetchPlayerCareerHistory,
    // which keys editions on tournament_season for exactly this reason.
    const _season = String(f.tournament_season || year);
    // TEN-89 re-key (founder ruling 2026-08-28): the first-loss net below groups
    // editions on the feed's tournament_key, NOT the canonical display id. A
    // tournament's qualifying and main draw share a tournament_key, while two
    // same-city events of different tiers (a Rome Challenger vs the Rome Masters,
    // both canonicalising to "Rome") carry DISTINCT keys. Keying the net on the
    // canonical id merged them into one edition bucket, so the net read the
    // Masters main-draw loss as the Challenger's first loss and stripped the
    // Challenger's genuine deep-round wins to "Qualifying" — real results deleted.
    // Challenger tier is invisible to fetchPlayerCareerHistory (event_type_key=265,
    // ATP-only) but present in this all-tier path, which is why only this path saw
    // it. tournament_key is verified stable across seasons, so pairing it with
    // _season still separates editions correctly.
    const _tkey = f.tournament_key != null ? String(f.tournament_key) : `name:${_tid}`;
    // TEN-244: carry the PER-SET GAMES the feed already gave us. `result` is a
    // set COUNT ("2 - 1"); `f.scores` is the games in each set, and until now
    // this push kept the former and dropped the latter on every fixtures-half
    // row — which is why per-set games sat at 7.9% on that half (99.5% on the
    // archive half) and at 0.5% across the last 52 weeks. Nothing new is
    // fetched: these fields are already in responses we already pay for.
    //
    // Reuses formSetsFromFixture rather than parsing here, deliberately: it is
    // already the player-oriented parser, it already decodes api-tennis's
    // "<games>.<tiebreakPoints>" encoding into pTb/oTb, and it already drops
    // the 0-0 pseudo-set the feed emits for a walkover or the unplayed
    // remainder of a retirement. A second parser would be a second set of bugs.
    const sets = formSetsFromFixture(f, isFirst);
    // TEN-244 (founder ruling 2026-09-20): a match played on a DIFFERENT scoring
    // scale carries its own named reason and leaves the format-typed population.
    // It is NOT `retired`/`walkover`/`defaulted` — those are truncations of a
    // normal match; this is a complete match on another ladder — and it is not a
    // silent drop either: the row still ships, flagged, and the count is
    // published in career-history-index.json's `meta.exclusions`.
    // Keyed on the feed's tournament_key, which survives the rename and the
    // move from Milan to Jeddah; see NEXTGEN_TOURNAMENT_KEY for the evidence.
    const altFormat = String(f.tournament_key) === NEXTGEN_TOURNAMENT_KEY ? 'nextgen' : null;
    // TEN-395: the row's court, by the SAME join and the same map buildAllTierYearly counts the season table's
    // Indoors with (tournament_key -> courts, never the name), so the Last 52 window can place each match where the
    // table counts it. `indoor: false` = not in the table's Indoors (an outdoor court, or a key the map lacks — the
    // table counts that under its surface too). Absent when the map is empty (a cache that predates court capture):
    // the table then carries no indoor split either.
    const indoor = courtMap && courtMap.size ? (courtMap.get(String(f.tournament_key)) === 'indoor' || (typeof fixtureTeamIndoor === 'function' && fixtureTeamIndoor(f, surfaceMap))) : null;
    // TEN-437 D3: the opponent's api-tennis key — the identity a one-sided H2H row is credited on (h2h-core), carried
    // from the fixture itself. Rows of a profile cached before this line carry none until it rebuilds (14-day TTL).
    const oppKey = isFirst ? f.second_player_key : f.first_player_key;
    out.push({ year, surface, level, date: f.event_date, tournament: f.tournament_name, round, opponent, ...(oppKey != null && oppKey !== '' ? { oppKey: String(oppKey) } : {}), result, won, eventKey: f.event_key, src: 'fixtures',
      _tid, _tkey, _cname, _season, _frac, _qual, _short: _qual ? 'Q' : _short, _rank: _qual ? -1 : (ROUND_RANK[_short] != null ? ROUND_RANK[_short] : -1),
      ...(indoor !== null ? { indoor } : {}),
      ...(sets ? { sets } : {}),
      ...(altFormat ? { altFormat } : {}),
      ...(retired ? { retired: true } : {}), ...(walkover ? { walkover: true } : {}), ...(defaulted ? { defaulted: true } : {}) });
  }
  // (3) Structural first-loss net — edition-grouped, mirrors the editions path.
  // A player is eliminated at their first main-draw LOSS, so any WIN at a deeper
  // round belongs to the qualifying ladder served under the same key. Round-robin
  // / team events are exempt (a win after a group-stage or bronze loss is legit);
  // '1/N-finals' rows are certified main draw and never retagged by this net.
  const _byEd = new Map();
  for (const r of out) {
    const k = `${r._tkey}|${r._season}`;
    if (!_byEd.has(k)) _byEd.set(k, []);
    _byEd.get(k).push(r);
  }
  for (const [, ms] of _byEd) {
    const isRoundRobin = ROUND_ROBIN_NAMES.test(ms[0]._cname || '') || ms.some(m => m._short === 'RR');
    if (isRoundRobin) continue;
    const sorted = ms.slice().sort((a, b) => a._rank - b._rank); // shallow → deep
    let firstLossRank = Infinity;
    for (const m of sorted) { if (!m.won && m._short !== 'Q') { firstLossRank = m._rank; break; } }
    if (firstLossRank === Infinity) continue;
    for (const m of sorted) {
      if (m.won && m._short !== 'Q' && !m._frac && m._rank > firstLossRank) { m._qual = true; m._short = 'Q'; m._rank = -1; }
    }
  }
  // (4) The single qualifying rule (founder 2026-10-30; h2h-core qualifyingByMainDraw, the date test H2H applies): a
  // word-round row dated before this edition's first "1/N-finals" round — or in an edition with none — is qualifying.
  // It catches what the first-loss net cannot: a qualifier who LOST in the qualifying semi-final or final has no main-draw
  // loss to anchor on (2021–23: 518 ATP + 1,841 Challenger / ITF rows read as main-draw SF / F / QF). Round-robin and team
  // events keep their rounds.
  for (const [, ms] of _byEd) {
    if (ROUND_ROBIN_NAMES.test(ms[0]._cname || '') || ms.some(m => m._short === 'RR')) continue;
    for (const m of ms) if (!m._qual && H2H_QUAL_RULE(m, ms)) { m._qual = true; m._short = 'Q'; m._rank = -1; }
  }
  // Apply the founder's universal label, then drop the scratch fields so the
  // shipped shard row shape is unchanged apart from the corrected `round`.
  for (const r of out) {
    if (r._qual) r.round = 'Qualifying';
    delete r._tid; delete r._tkey; delete r._cname; delete r._season; delete r._frac; delete r._qual; delete r._short; delete r._rank;
  }
  out.sort((a, b) => new Date(b.date) - new Date(a.date));
  return out;
}

// =================================================================
// TOURNAMENT SURFACE LOOKUP + LIVE CURRENT-SEASON COMPUTATION
// get_tournaments returns a `tournament_sourface` field per tournament_key,
// which get_fixtures results reference — this lets us tally the current
// season's real win/loss record per surface directly from match results,
// instead of relying on get_players' lagging aggregate. Cached locally
// since the tournament list (~10k entries) is large and rarely changes.
// =================================================================
const TOURNAMENT_SURFACE_CACHE_PATH = 'tournament-surfaces.json';
const TOURNAMENT_SURFACE_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function normalizeSurface(raw) {
  const s = (raw || '').toLowerCase();
  if (s.includes('clay')) return 'clay';
  if (s.includes('grass')) return 'grass';
  if (s.includes('hard')) return 'hard';
  return null; // covers "", null, and non-surface values like "- Qualification"
}

// A few tournaments carry the wrong surface in API-Tennis's metadata. Verified
// against the real draws and corrected here so surface tallies/records are right.
// Keyed by exact lowercase name, optionally scoped by tour (event_type_type).
const SURFACE_CORRECTIONS = [
  // Mallorca Championships (ATP 250, the week before Wimbledon) is GRASS; the
  // API reports it as clay on the ATP singles/doubles entries.
  { name: 'mallorca', tour: 'atp', surface: 'grass' },
  // TEN-445 (founder approval TEN-443 gate 91feaca9, 2026-10-17): the ATP Stuttgart event (key 2068, June, the Boss
  // Open) is GRASS; api-tennis lists it as clay — the WTA Stuttgart (key 1977) is the clay one and stays clay. 399
  // career-history rows 2021–26 sat under Clay while the archive half has the same event as grass (88 rows, 2015–19).
  // Measured: the only event of 81 comparable in both halves whose surface disagreed.
  { name: 'stuttgart', tour: 'atp', surface: 'grass' },
];
// TEN-437 S2 (founder 2026-10-16): api-tennis gives a tournament ONE surface per key, and the Olympic Games reuse one key
// across editions, so every Olympic match read as grass (London 2012's surface). The surface is per edition, by year —
// Tokyo 2021 hard, Paris 2024 clay — and this map is the source for every Olympic row, whatever its name spelling.
const OLYMPIC_SURFACE_BY_YEAR = { 2000: 'hard', 2004: 'hard', 2008: 'hard', 2012: 'grass', 2016: 'hard', 2021: 'hard', 2024: 'clay', 2028: 'hard' };
// The single qualifying rule on one player's career-history rows (founder 2026-10-30; h2h-core qualifyingByMainDraw). The
// edition is resolveQualifying's own window — the same tournament and level, −16…+5 days — so an edition across
// 1 January stays one; round-robin / team events and archive (TML) rows keep their rounds. Labels only, as the
// first-loss net: the row stays counted, its round becomes "Qualifying". Returns how many rows it relabelled.
function applyQualifyingRule(rows) {
  const byEv = new Map();
  for (const r of rows || []) {
    if (!r || r.src === 'archive' || !r.round || ROUND_ROBIN_NAMES.test(String(r.tournament || ''))) continue;
    const k = `${r.level}|${r.tournament}`;
    if (!byEv.has(k)) byEv.set(k, []);
    byEv.get(k).push(r);
  }
  const day = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null; };
  let n = 0;
  for (const [, ev] of byEv) {
    for (const r of ev) {
      if (/^qualif/i.test(String(r.round))) continue;
      const d0 = day(r.date); if (d0 == null) continue;
      const win = ev.filter(e => { const d = day(e.date); return d != null && d - d0 >= -16 && d - d0 <= 5; });
      if (H2H_QUAL_RULE(r, win)) { r.round = 'Qualifying'; n++; }
    }
  }
  return n;
}
function olympicSurface(name, date) {
  if (!/olympic/i.test(String(name || ''))) return null;
  return OLYMPIC_SURFACE_BY_YEAR[String(date || '').slice(0, 4)] || null;
}
// The surface of one fixture: the per-key map, except an Olympic edition (above).
function fixtureSurface(f, surfaceMap) {
  return olympicSurface(f && f.tournament_name, f && f.event_date) || surfaceMap.get(String(f.tournament_key))
    || (typeof nameSurface === 'function' ? (nameSurface(f && f.tournament_name) || [])[0] : null)
    || (typeof fixtureTeamCourt === 'function' ? (fixtureTeamCourt(f) || [])[0] : null) || null;   // typeof: tests slice this function alone
}
// Founder 2026-11-14 ("find these surfaces and fix it"): api-tennis names many ITF / Challenger events with their court
// at the end — "Buenos Aires 3 (Argentina), Clay", "Baton Rouge (Usa), Hard (Indoor)" — while get_tournaments leaves
// the key's surface blank. That suffix is the feed's own statement of the court, so it fills a blank surface (never
// replaces a map surface). Returns [surface, indoor 1 | 0] or null; carpet is not a surface here (null).
function nameSurface(name) {
  const m = /,\s*(Clay|Hard|Grass)\s*(\(\s*Indoor\s*\))?\s*$/i.exec(String(name || ''));
  return m ? [m[1].toLowerCase(), m[2] ? 1 : 0] : null;
}
// Founder 2026-11-08 / 2026-11-13 ("find these surfaces out"): a fixture whose tournament carries no surface (a Davis Cup
// tie — one api-tennis key for every tie — or an ITF / Challenger event get_tournaments leaves blank) takes the researched
// surface and court class of THAT match from team-event-surfaces.json (key = player key | date | ourSurname(opponent),
// either player's side). It only fills: a tournament surface, when there is one, always wins.
function fixtureTeamCourt(f) {
  const T = teamEventSurfaces(); const rows = T && T.rows;
  if (!rows || !f || !f.event_date) return null;
  const sur = (n) => require('./te-join.js').ourSurname(n);
  const v = rows[`${f.first_player_key}|${f.event_date}|${sur(f.event_second_player)}`]
    || rows[`${f.second_player_key}|${f.event_date}|${sur(f.event_first_player)}`];
  return v && v[0] ? v : null;
}
const fixtureTeamIndoor = (f, surfaceMap) => !(surfaceMap && surfaceMap.get(String(f.tournament_key)))
  && !olympicSurface(f && f.tournament_name, f && f.event_date)
  && ((nameSurface(f && f.tournament_name) || fixtureTeamCourt(f) || [])[1] === 1);
function correctTournamentSurface(t) {
  const name = String(t.tournament_name || '').trim().toLowerCase();
  const type = String(t.event_type_type || '').toLowerCase();
  for (const c of SURFACE_CORRECTIONS) {
    if (name === c.name && (!c.tour || type.startsWith(c.tour))) return c.surface;
  }
  return normalizeSurface(t.tournament_sourface);
}

async function fetchAllTournaments() {
  const url = `${API_TENNIS_BASE}?method=get_tournaments&APIkey=${API_TENNIS_KEY}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return [];
  return Array.isArray(data.result) ? data.result : [];
}

// COURT TYPE. API-Tennis spells indoor events as "Hard (Indoor)" / "Clay
// (Indoor)" / "Grass (Indoor)" in `tournament_sourface` — measured over a full
// get_tournaments census: 635 + 43 + 2 of 10,280 tournaments. normalizeSurface()
// above matches on the substring, so "Hard (Indoor)" has always collapsed to
// "hard" and the court type was being discarded HERE, not missing upstream.
//
// Captured as a SEPARATE map rather than folded into the surface value: nine
// files read tournament-surfaces.json expecting clay|hard|grass|null, and a
// fourth value would change surface tallies across Series, hold/break,
// classify-styles and trading-splits. `surfaces` stays byte-identical; `courts`
// is a new sibling key those readers never look at.
function isIndoorTournament(t) {
  return /\(\s*indoor\s*\)/i.test(String(t.tournament_sourface || ''));
}

async function loadTournamentSurfaceMap() {
  if (fs.existsSync(TOURNAMENT_SURFACE_CACHE_PATH)) {
    const cache = JSON.parse(fs.readFileSync(TOURNAMENT_SURFACE_CACHE_PATH, 'utf8'));
    // A cache written before court capture existed is refreshed even while it is
    // otherwise fresh — otherwise `courts` would not appear for up to 30 days.
    if (Date.now() - new Date(cache.fetchedAt).getTime() < TOURNAMENT_SURFACE_CACHE_MAX_AGE_MS
        && cache.courts) {
      return new Map(Object.entries(cache.surfaces));
    }
  }
  console.log('Refreshing tournament surface lookup from API-Tennis...');
  const tournaments = await fetchAllTournaments();
  const surfaces = {};
  const courts = {};
  for (const t of tournaments) {
    surfaces[t.tournament_key] = correctTournamentSurface(t);
    courts[t.tournament_key] = isIndoorTournament(t) ? 'indoor' : 'outdoor';
  }
  fs.writeFileSync(TOURNAMENT_SURFACE_CACHE_PATH, JSON.stringify({ fetchedAt: new Date().toISOString(), surfaces, courts }, null, 2));
  return new Map(Object.entries(surfaces));
}

// Read-only companion to the map above. Returns an EMPTY map when the cache
// predates court capture, so callers degrade to "no court type on record" (a
// dash) rather than throwing or, worse, reporting every match as outdoor.
function loadTournamentCourtMap() {
  try {
    const cache = JSON.parse(fs.readFileSync(TOURNAMENT_SURFACE_CACHE_PATH, 'utf8'));
    return new Map(Object.entries(cache.courts || {}));
  } catch (e) {
    return new Map();
  }
}
// Memoized so a 428-player run reads the cache once, not once per player.
let _courtMapMemo = null;
function defaultCourtMap() {
  if (!_courtMapMemo) _courtMapMemo = loadTournamentCourtMap();
  return _courtMapMemo;
}

async function fetchPlayerFixturesForYear(playerKey, year) {
  const todayStr = new Date().toISOString().split('T')[0];
  const dateStop = year === new Date().getFullYear() ? todayStr : `${year}-12-31`;
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=${year}-01-01&date_stop=${dateStop}&player_key=${playerKey}&event_type_key=265`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return [];
  // API returns success with no `result` field for a player who has no
  // fixtures in the range (confirmed live for a player's prior-year window).
  // Callers spread this directly, so always hand back an array.
  return sanitizeFixtures(Array.isArray(data.result) ? data.result : []);
}

// Current-season per-surface record split by tier (ATP vs Challenger & ITF),
// retaining every contributing match so the Overview record can be expanded on
// click. Singles, decided matches (main draw AND qualifying, per the Flashscore
// ruling) in the given season only — mirrors
// seasonRowFromFixtures but keeps the match list and separates tiers via
// event_type_type. Fed the same all-tier fixtures already fetched for recent
// form (fetchRecentSinglesFixtures — memoized, so no extra API calls), filtered
// to `year`. Each surface bucket: { won, lost, matches:[{opponent, result,
// tournament, date, won}] }.
function seasonSurfaceByTier(fixtures, playerKey, year, surfaceMap) {
  const isSingles = isCountedSinglesFixture;   // TEN-444: juniors out, by event type
  const tierOf = f => /atp/i.test(f.event_type_type || '') ? 'atp' : 'chitf';
  const blank = () => ({ clay: { won: 0, lost: 0, matches: [] }, hard: { won: 0, lost: 0, matches: [] }, grass: { won: 0, lost: 0, matches: [] } });
  const out = { atp: blank(), chitf: blank() };
  for (const f of (fixtures || [])) {
    if (!isSingles(f)) continue;
    if (String(f.event_date || '').slice(0, 4) !== String(year)) continue;
    if (!RECORD_STATUSES.includes(f.event_status)) continue;
    // Include qualifying rounds so the current-season surface record matches
    // Flashscore (founder ruling 2026-08-04, TEN-8). See buildAllTierYearly.
    if (!f.event_winner) continue;
    const isFirst = String(f.first_player_key) === String(playerKey);
    const isSecond = String(f.second_player_key) === String(playerKey);
    if (!isFirst && !isSecond) continue;
    const surface = fixtureSurface(f, surfaceMap);
    if (!surface || !['clay', 'hard', 'grass'].includes(surface)) continue;
    const won = (f.event_winner === 'First Player' && isFirst) || (f.event_winner === 'Second Player' && isSecond);
    if (isWalkover(f)) continue; // a walkover is not a match played (TEN-313)
    const opponent = isFirst ? f.event_second_player : f.event_first_player;
    let result = f.event_final_result;
    if (isSecond && result && result.includes('-')) {
      const parts = result.split('-').map(s => s.trim());
      if (parts.length === 2) result = `${parts[1]} - ${parts[0]}`;
    }
    const bucket = out[tierOf(f)][surface];
    bucket[won ? 'won' : 'lost']++;
    bucket.matches.push({ opponent, result, tournament: f.tournament_name, date: f.event_date, won });
  }
  for (const tier of ['atp', 'chitf']) {
    for (const s of ['clay', 'hard', 'grass']) {
      out[tier][s].matches.sort((a, b) => new Date(b.date) - new Date(a.date));
    }
  }
  return out;
}

// Recent-form fixtures — deliberately BROADER than the ATP-only aggregates
// above. "Recent form" is meant to reflect a player's actual last-N completed
// singles matches across ALL tours (ATP + Challenger + ITF), because lower-
// ranked players play mostly Challenger/ITF events that event_type_key=265
// would hide entirely (leaving them with 0 recent matches). So we drop the
// type filter and pull a wide multi-year window in ONE get_fixtures call, then
// filter to singles client-side (recentFormFromFixtures). Used ONLY for
// recentForm — every other stat on the profile stays strictly ATP-tour-level.
// Memoized per run: the same player often appears in more than one match AND
// also gets a full profile built, and finished fixtures don't change mid-run,
// so each player's wide fixtures window is fetched from the API at most once.
const _recentSinglesFixturesCache = new Map();
async function fetchRecentSinglesFixtures(playerKey) {
  const cacheKey = String(playerKey);
  if (_recentSinglesFixturesCache.has(cacheKey)) return _recentSinglesFixturesCache.get(cacheKey);
  const stop = new Date().toISOString().split('T')[0];
  const start = `${new Date().getFullYear() - 5}-01-01`; // 5-yr window: plenty for a last-10 even for inactive players
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=${start}&date_stop=${stop}&player_key=${playerKey}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return []; // transient failure: don't cache, so a later call can retry
  const result = sanitizeFixtures(Array.isArray(data.result) ? data.result : []);
  _recentSinglesFixturesCache.set(cacheKey, result);
  return result;
}

// Builds one season's { total, clay, hard, grass } row straight from real,
// decided match results — ground truth, not an aggregate that can lag.
function seasonRowFromFixtures(fixtures, playerKey, year, surfaceMap) {
  const tally = {
    total: { won: 0, lost: 0 },
    clay: { won: 0, lost: 0 },
    hard: { won: 0, lost: 0 },
    grass: { won: 0, lost: 0 },
  };
  let decidedCount = 0;
  for (const f of fixtures) {
    if (!RECORD_STATUSES.includes(f.event_status)) continue;
    if (!f.event_winner) continue;
    const isFirst = String(f.first_player_key) === String(playerKey);
    const isSecond = String(f.second_player_key) === String(playerKey);
    if (!isFirst && !isSecond) continue;
    const won = (f.event_winner === 'First Player' && isFirst) || (f.event_winner === 'Second Player' && isSecond);
    if (isWalkover(f)) continue; // a walkover is not a match played (TEN-313)
    decidedCount++;
    tally.total[won ? 'won' : 'lost']++;
    const surface = fixtureSurface(f, surfaceMap);
    if (surface) tally[surface][won ? 'won' : 'lost']++;
  }
  if (decidedCount === 0) return null;
  const nullIfEmpty = b => (b.won + b.lost > 0 ? b : null);
  return {
    year: String(year),
    total: tally.total,
    clay: nullIfEmpty(tally.clay),
    hard: nullIfEmpty(tally.hard),
    grass: nullIfEmpty(tally.grass),
  };
}

// =================================================================
// EXTRA STATS — real per-match serve/return/point stats, straight from
// get_fixtures' inline `statistics` array (confirmed live this session:
// aces, double faults, serve %, break points saved/converted, winners,
// unforced errors, etc. — no extra per-match API call needed).
//
// SCOPE, confirmed honestly rather than fabricated:
// - "Last 52 weeks" and "This surface" are both built for real below,
//   using each player's current + previous calendar year of fixtures
//   (already fetched for the Overview tab's season row — reused here,
//   plus one extra fetch for the prior year to guarantee full 52-week
//   coverage even early in a calendar year).
// - A genuine full-"Career" aggregate is NOT built: for a veteran like
//   Djokovic (pro since 2003) that would mean ~20 more years of
//   get_fixtures calls per player, on every pipeline run, which isn't
//   practical here. "This surface" is explicitly scoped to the last two
//   seasons on file, not implied to be a career figure.
// - "Opponent style" filtering is NOT built: it depends on the playing-
//   style classification system, which is explicitly out of scope
//   (needs Michael's own methodology).
// =================================================================
// Matched case-insensitively (like MATCH_STAT_DEFS below) — the feed changed
// its casing at the 2025/2026 boundary ('1st Serve Points Won' -> '1st serve
// points won'), and a 52-week window spans both. `name` here stays the
// canonical casing: it builds the output key, so it must not follow the feed.
const EXTRA_STAT_DEFS = [
  { type: 'Service', name: 'Aces', kind: 'count' },
  { type: 'Service', name: 'Double Faults', kind: 'count' },
  { type: 'Service', name: '1st Serve Points Won', kind: 'pct' },
  { type: 'Service', name: '2nd Serve Points Won', kind: 'pct' },
  { type: 'Service', name: 'Break Points Saved', kind: 'pct' },
  { type: 'Return', name: 'Break Points Converted', kind: 'pct' },
  { type: 'Points', name: 'Winners', kind: 'count' },
  { type: 'Points', name: 'Unforced Errors', kind: 'count' },
  { type: 'Points', name: 'Service Points Won', kind: 'pct' },
  { type: 'Points', name: 'Return Points Won', kind: 'pct' },
  // Confirmed live: the feed carries 'Points'/'Total Points Won' with real
  // stat_won/stat_total per match, so this is the provider's own number —
  // never derived from the service/return percentages.
  { type: 'Points', name: 'Total Points Won', kind: 'pct' },
];

// Minimum sample a percentage needs before it is presented as a rate.
// Break Points Converted is the only stat here with a genuinely small
// denominator: a player faces a handful of break points in a match, so one
// converted chance reads "100%" and sits beside Alcaraz's honest 44% (verified
// live: 15 of 357 players read exactly 0% or 100%, e.g. A. Ritschard 100%).
// Every other percentage is drawn from dozens of points per match and cannot
// be distorted this way. The number is arithmetically true, so it is not
// dropped — it is held back from being read as a rate, and the sample is shown
// instead. Mirrored in the dashboard's PP_MIN_SAMPLE.
const MIN_STAT_SAMPLE = {
  'Return:Break Points Converted': 5,
};

// Aggregates real per-match `statistics` entries for one player across a
// set of fixtures. Percentage stats (kind: 'pct') are weighted by summing
// each match's real stat_won/stat_total (not averaging pre-rounded
// percentages, which would skew toward short matches). Count stats
// (kind: 'count') are reported as an average over the matches that actually
// carry THAT stat — the feed's coverage is per-stat, not per-match (Aces are
// on 100% of match sheets, Winners/Unforced Errors only ~66%, and the gap is
// concentrated at ATP 250s), so a single shared denominator divided by
// matches the numerator never saw and read up to 75% low for 250-level
// players while the headline names looked correct.
function aggregateStatsFromFixtures(fixtures, playerKey) {
  const totals = {};
  let matchCount = 0;
  for (const f of fixtures) {
    if (!Array.isArray(f.statistics) || f.statistics.length === 0) continue;
    const isFirst = String(f.first_player_key) === String(playerKey);
    const isSecond = String(f.second_player_key) === String(playerKey);
    if (!isFirst && !isSecond) continue;
    // One entry per stat per MATCH, not per row. A stat must contribute at
    // most once to its own denominator, and the feed cannot be trusted to
    // emit it once: verified live on Burruchaga (Costa do Sauipe 2025-10-23
    // and 2025-10-25), where `statistics` carries the real match block AND a
    // trailing fragment block for both players — a second full set of
    // match-period rows totalling 6 points against the real 99. Summing every
    // row read those fragments as extra tennis (Total Points Won became 60/105
    // instead of 58/99), and counting every row would inflate the denominator
    // past the number of matches played. First block wins: it is the real
    // match, the fragment trails it.
    const seen = new Map();
    for (const stat of f.statistics) {
      // Match-level rows only. The feed emits the same stat names again under
      // stat_period 'set1', 'set2', ... and the per-set counts reconcile exactly
      // to the match total, so counting every row doubled every count stat
      // (verified live: aces match:16 + set1:4 + set2:6 + set3:6 = 32).
      if (stat.stat_period !== 'match') continue;
      if (String(stat.player_key) !== String(playerKey)) continue;
      const def = EXTRA_STAT_DEFS.find(d =>
        d.type === stat.stat_type &&
        d.name.toLowerCase() === String(stat.stat_name).toLowerCase());
      if (!def) continue;
      const key = `${def.type}:${def.name}`;
      if (seen.has(key)) continue;
      seen.set(key, stat);
    }
    if (seen.size > 0) matchCount++;
    for (const [key, stat] of seen) {
      const def = EXTRA_STAT_DEFS.find(d => `${d.type}:${d.name}` === key);
      // `n` = matches carrying THIS stat. It is the only correct denominator
      // for a count average; `matchCount` above stays the "matches on file"
      // sample size shown to the user and is deliberately not used to divide.
      if (!totals[key]) totals[key] = { won: 0, total: 0, sum: 0, n: 0, kind: def.kind };
      if (def.kind === 'pct') {
        const won = Number(stat.stat_won);
        const total = Number(stat.stat_total);
        if (!Number.isFinite(won) || !Number.isFinite(total)) continue;
        // The feed does emit impossible rows: verified live on M. H. Rehberg,
        // Geneva 2026-05-17, Break Points Saved "2/0" — 2 saved out of 0
        // faced. One such row poisons the whole window (that player read 300%
        // Break Points Saved on the live site, because won=3 summed against
        // total=1). A row claiming more won than were played is corrupt, not
        // an extreme performance, so drop it rather than let it skew a real
        // average — the remaining matches still produce an honest number.
        if (won < 0 || total < 0 || won > total) continue;
        totals[key].won += won;
        totals[key].total += total;
        totals[key].n++;
      } else {
        const value = parseCount(stat.stat_value);   // null = not sent: not in sum, not in n
        if (value == null) continue;
        totals[key].sum += value;
        totals[key].n++;
      }
    }
  }
  if (matchCount === 0) return null;
  const stats = {};
  for (const [key, v] of Object.entries(totals)) {
    if (v.kind === 'pct') {
      const pct = v.total > 0 ? Math.round((v.won / v.total) * 1000) / 10 : null;
      // Corrupt rows are already dropped above, so this cannot currently fire.
      // It stays as the last line of defence: nothing else in the codebase
      // validates a percentage before it reaches a card, and an impossible
      // number should never render. Null flags it as "no data" rather than
      // clamping to a plausible-looking 100%.
      stats[key] = (pct !== null && (pct < 0 || pct > 100)) ? null : pct;
    } else {
      stats[key] = v.n > 0 ? Math.round((v.sum / v.n) * 10) / 10 : null;
    }
  }
  // Sample size behind each number, so a card can tell an honest 44% off 55
  // break points from a "100%" off one. For a percentage that is the attempts
  // actually played (break points faced); for a count average it is the number
  // of matches carrying that stat. Never inferred from matchCount — the feed's
  // coverage is per-stat, so a stat's own denominator is the only true sample.
  const samples = {};
  for (const [key, v] of Object.entries(totals)) {
    samples[key] = v.kind === 'pct' ? v.total : v.n;
  }
  return { matchCount, stats, samples };
}

// Buckets a player's real last-52-weeks fixtures by court-speed category
// (via the same COURT_CONDITIONS name-matching used for match.courtSpeed)
// and tallies win/loss at the given category — zero new API calls, reuses
// fixtures already fetched for buildExtraStats. Returns null (not a
// fabricated 0%) if the player has no decided matches in that category.
function courtSpeedRecordFromFixtures(fixtures, playerKey, category) {
  if (!category) return null;
  let wins = 0, losses = 0;
  for (const f of fixtures) {
    if (!RECORD_STATUSES.includes(f.event_status) || !f.event_winner) continue;
    const isFirst = String(f.first_player_key) === String(playerKey);
    const isSecond = String(f.second_player_key) === String(playerKey);
    if (!isFirst && !isSecond) continue;
    if (category !== '*') {  // '*' = every decided match, the baseline the model's court speed record layer compares with
      const cc = courtConditionsFor(f.tournament_name);
      if (!cc || courtSpeedCategory(cc.speed) !== category) continue;
    }
    const won = isFirst ? f.event_winner === 'First Player' : f.event_winner === 'Second Player';
    if (isWalkover(f)) continue; // a walkover is not a match played (TEN-313)
    if (won) wins++; else losses++;
  }
  const sampleSize = wins + losses;
  if (sampleSize === 0) return null;
  return { wins, losses, sampleSize, pct: Math.round((wins / sampleSize) * 1000) / 10 };
}

async function buildExtraStats(p1Key, p2Key, surface, surfaceMap, p1CurrentYearFixtures, p2CurrentYearFixtures, courtSpeedCategoryForMatch) {
  const currentYear = new Date().getFullYear();
  const [p1PrevYearFixtures, p2PrevYearFixtures] = await Promise.all([
    fetchPlayerFixturesForYear(p1Key, currentYear - 1),
    fetchPlayerFixturesForYear(p2Key, currentYear - 1),
  ]);
  const p1Fixtures = [...p1CurrentYearFixtures, ...p1PrevYearFixtures];
  const p2Fixtures = [...p2CurrentYearFixtures, ...p2PrevYearFixtures];

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 371); // 53 weeks, safely covers a full 52-week window
  const inLast52Weeks = f => new Date(f.event_date) >= cutoff;
  const onThisSurface = f => fixtureSurface(f, surfaceMap) === surface;

  return {
    last52Weeks: {
      p1: aggregateStatsFromFixtures(p1Fixtures.filter(inLast52Weeks), p1Key),
      p2: aggregateStatsFromFixtures(p2Fixtures.filter(inLast52Weeks), p2Key),
    },
    surface: {
      p1: aggregateStatsFromFixtures(p1Fixtures.filter(onThisSurface), p1Key),
      p2: aggregateStatsFromFixtures(p2Fixtures.filter(onThisSurface), p2Key),
    },
    surfaceLabel: surface,
    courtSpeedRecord: courtSpeedCategoryForMatch ? {
      p1: courtSpeedRecordFromFixtures(p1Fixtures.filter(inLast52Weeks), p1Key, courtSpeedCategoryForMatch),
      p2: courtSpeedRecordFromFixtures(p2Fixtures.filter(inLast52Weeks), p2Key, courtSpeedCategoryForMatch),
      p1All: courtSpeedRecordFromFixtures(p1Fixtures.filter(inLast52Weeks), p1Key, '*'),
      p2All: courtSpeedRecordFromFixtures(p2Fixtures.filter(inLast52Weeks), p2Key, '*'),
      category: courtSpeedCategoryForMatch,
    } : null,
  };
}

// =================================================================
// OPEN-METEO — free weather API, no key required. Verified live:
// returns real hourly forecast for the match's venue/time (sane
// temperature/wind/humidity for the current forecast window).
// LIMITATION: the default forecast endpoint only covers ~today
// forward (no historical/past data), so match.weather comes back
// null for any match more than a few hours in the past — this is
// why "record by temperature/wind" (needs weather at *past* matches)
// isn't built from this endpoint; see the dashboard's weather-splits
// note for why that data isn't available at all right now.
// LICENSE NOTE: free tier is for non-commercial use; underlying data
// is CC BY 4.0 (commercial-friendly with attribution). Check their
// commercial API tier before high-volume production use.
//
// VENUE COVERAGE — API-Tennis's tournament_name is basically a city
// name for almost every ATP event (checked live via get_tournaments:
// 198 "Atp Singles" entries, e.g. "Miami", "Rome", "Cincinnati", not
// just "Wimbledon"). So instead of hand-typing lat/lon per venue, we
// keep a curated city+country hint per known tour-level tournament
// (Slams, ATP 1000s, ATP Finals, 500s, and the ATP 250s we could
// confidently confirm are current/active) and resolve exact
// coordinates automatically via Open-Meteo's free geocoding API,
// cached to disk. Plain city-name geocoding is ambiguous on its own
// (e.g. "Wimbledon" alone resolves to a 213-person town in North
// Dakota before London) — verified live — so every hint carries a
// country code to disambiguate correctly.
// Deliberately EXCLUDED: team events / rotating-venue events (Davis
// Cup, ATP Cup, United Cup, Olympics, Asian Games, Laver Cup) and
// defunct ones (Hopman Cup, Grand Slam Cup) — there's no single fixed
// venue to assign, so guessing one would mean fabricating a location.
// Also excluded: older/historical tournament_name entries in the API
// dump I couldn't confidently confirm are still on the current tour
// (e.g. many of the smaller legacy stops) — left unmapped rather than
// guessed. This is best-effort coverage of the recognizable ATP tour
// calendar, not a claim of 100% completeness; unmapped tournaments
// safely fall back to "weather not available" rather than a guess.
// =================================================================
// `category`, `indoor`, and `surface` are curated static reference facts (not
// pulled from any API — API-Tennis has no category/venue-type field at all,
// confirmed by checking every field on every endpoint live; surface duplicates
// tournament-surfaces.json's per-tournament-key data here as a per-name fact so
// the dashboard's static tournament catalog can be built without an extra
// key lookup). These are fixed, public, verifiable facts about the tour
// calendar (they don't change season to season), same spirit as the city/
// country hints above — not a proprietary metric or a guess.
// `indoor: true` is only set for events I can confirm with confidence; every
// other hard-court event defaults to outdoor, and all clay/grass events are
// always outdoor.
const TOURNAMENT_VENUE_HINTS = {
  // Grand Slams
  'Australian Open': { city: 'Melbourne', country: 'AU', category: 'Grand Slam', indoor: false, surface: 'hard' },
  'French Open': { city: 'Paris', country: 'FR', category: 'Grand Slam', indoor: false, surface: 'clay' },
  'Roland Garros': { city: 'Paris', country: 'FR', category: 'Grand Slam', indoor: false, surface: 'clay' },
  'Wimbledon': { city: 'Wimbledon', country: 'GB', category: 'Grand Slam', indoor: false, surface: 'grass' },
  'US Open': { city: 'New York', country: 'US', category: 'Grand Slam', indoor: false, surface: 'hard' },
  // ATP 1000
  'Indian Wells': { city: 'Indian Wells', country: 'US', category: 'ATP 1000', indoor: false, surface: 'hard' },
  'Miami': { city: 'Miami', country: 'US', category: 'ATP 1000', indoor: false, surface: 'hard' },
  'Monte Carlo': { city: 'Monaco', country: 'MC', category: 'ATP 1000', indoor: false, surface: 'clay' }, // "Monte Carlo" isn't in Open-Meteo's geocoding db; "Monaco" resolves correctly
  'Madrid': { city: 'Madrid', country: 'ES', category: 'ATP 1000', indoor: false, surface: 'clay' },
  'Rome': { city: 'Rome', country: 'IT', category: 'ATP 1000', indoor: false, surface: 'clay' },
  'Montreal': { city: 'Montreal', country: 'CA', category: 'ATP 1000', indoor: false, surface: 'hard' },
  'Toronto': { city: 'Toronto', country: 'CA', category: 'ATP 1000', indoor: false, surface: 'hard' },
  'Cincinnati': { city: 'Cincinnati', country: 'US', category: 'ATP 1000', indoor: false, surface: 'hard' },
  'Shanghai': { city: 'Shanghai', country: 'CN', category: 'ATP 1000', indoor: false, surface: 'hard' },
  'Paris': { city: 'Paris', country: 'FR', category: 'ATP 1000', indoor: true, surface: 'hard' }, // Paris Masters (indoor, distinct tournament_key from French Open)
  // ATP Finals
  'Turin': { city: 'Turin', country: 'IT', category: 'ATP Finals', indoor: true, surface: 'hard' },
  // ATP 500
  'Rotterdam': { city: 'Rotterdam', country: 'NL', category: 'ATP 500', indoor: true, surface: 'hard' },
  'Dubai': { city: 'Dubai', country: 'AE', category: 'ATP 500', indoor: false, surface: 'hard' },
  'Acapulco': { city: 'Acapulco', country: 'MX', category: 'ATP 500', indoor: false, surface: 'hard' },
  'Rio de Janeiro': { city: 'Rio de Janeiro', country: 'BR', category: 'ATP 500', indoor: false, surface: 'clay' },
  'Barcelona': { city: 'Barcelona', country: 'ES', category: 'ATP 500', indoor: false, surface: 'clay' },
  'Halle': { city: 'Halle', country: 'DE', category: 'ATP 500', indoor: false, surface: 'grass' },
  'London': { city: 'London', country: 'GB', category: 'ATP 500', indoor: false, surface: 'grass' }, // Queen's Club
  'Hamburg': { city: 'Hamburg', country: 'DE', category: 'ATP 500', indoor: false, surface: 'clay' },
  'Washington': { city: 'Washington', country: 'US', category: 'ATP 500', indoor: false, surface: 'hard' },
  'Beijing': { city: 'Beijing', country: 'CN', category: 'ATP 500', indoor: false, surface: 'hard' },
  'Tokyo': { city: 'Tokyo', country: 'JP', category: 'ATP 500', indoor: false, surface: 'hard' },
  'Vienna': { city: 'Vienna', country: 'AT', category: 'ATP 500', indoor: true, surface: 'hard' },
  'Basel': { city: 'Basel', country: 'CH', category: 'ATP 500', indoor: true, surface: 'hard' },
  // ATP 250 (confirmed current/active on the tour calendar)
  'Auckland': { city: 'Auckland', country: 'NZ', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Adelaide': { city: 'Adelaide', country: 'AU', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Brisbane': { city: 'Brisbane', country: 'AU', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Sydney': { city: 'Sydney', country: 'AU', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Hong Kong': { city: 'Hong Kong', country: 'HK', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Chengdu': { city: 'Chengdu', country: 'CN', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Zhuhai': { city: 'Zhuhai', country: 'CN', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Hangzhou': { city: 'Hangzhou', country: 'CN', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Pune': { city: 'Pune', country: 'IN', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Doha': { city: 'Doha', country: 'QA', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Marseille': { city: 'Marseille', country: 'FR', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Delray Beach': { city: 'Delray Beach', country: 'US', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Dallas': { city: 'Dallas', country: 'US', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Montpellier': { city: 'Montpellier', country: 'FR', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Cordoba': { city: 'Cordoba', country: 'AR', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Buenos Aires': { city: 'Buenos Aires', country: 'AR', category: 'ATP 250', indoor: false, surface: 'clay' },
  // Outdoor clay by founder ruling (TEN-304, 2026-09-27) — odds-archive's tennis-data `court` column
  // says "Indoor" for 2023–26; that column is not our flag and does not override this one.
  'Santiago': { city: 'Santiago', country: 'CL', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Los Cabos': { city: 'Los Cabos', country: 'MX', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Marrakech': { city: 'Marrakesh', country: 'MA', category: 'ATP 250', indoor: false, surface: 'clay' }, // Open-Meteo's geocoding db uses the "Marrakesh" spelling
  'Munich': { city: 'Munich', country: 'DE', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Bucharest': { city: 'Bucharest', country: 'RO', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Estoril': { city: 'Estoril', country: 'PT', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Geneva': { city: 'Geneva', country: 'CH', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Lyon': { city: 'Lyon', country: 'FR', category: 'ATP 250', indoor: false, surface: 'clay' },
  // Round 2 item 1.1 (founder 2026-10-25): Lyon October 2026 is a NEW event — api-tennis key 14763 "Lyon (France)",
  // surface "Hard (Indoor)" — with no lineage to the clay Lyon above (May, to 2025). Its own key, so no clay edition,
  // palmares or court reading feeds it (venueHintKeyFor takes the longest key a name contains).
  'Lyon (France)': { city: 'Lyon', country: 'FR', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Gstaad': { city: 'Gstaad', country: 'CH', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Bastad': { city: 'Bastad', country: 'SE', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Newport': { city: 'Newport', country: 'US', category: 'ATP 250', indoor: false, surface: 'grass' },
  'Umag': { city: 'Umag', country: 'HR', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Kitzbuhel': { city: 'Kitzbuhel', country: 'AT', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Winston-Salem': { city: 'Winston-Salem', country: 'US', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Tel Aviv': { city: 'Tel Aviv', country: 'IL', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Almaty': { city: 'Almaty', country: 'KZ', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Astana': { city: 'Astana', country: 'KZ', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Antwerp': { city: 'Antwerp', country: 'BE', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Stockholm': { city: 'Stockholm', country: 'SE', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Metz': { city: 'Metz', country: 'FR', category: 'ATP 250', indoor: true, surface: 'hard' },
  'Belgrade': { city: 'Belgrade', country: 'RS', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Eastbourne': { city: 'Eastbourne', country: 'GB', category: 'ATP 250', indoor: false, surface: 'grass' },
  'Hertogenbosch': { city: 'Hertogenbosch', country: 'NL', category: 'ATP 250', indoor: false, surface: 'grass' },
  'Mallorca': { city: 'Mallorca', country: 'ES', category: 'ATP 250', indoor: false, surface: 'grass' },
  'Stuttgart': { city: 'Stuttgart', country: 'DE', category: 'ATP 250', indoor: false, surface: 'grass' },
  'Ho Chi Minh City': { city: 'Ho Chi Minh City', country: 'VN', category: 'ATP 250', indoor: false, surface: 'hard' },
  'Houston': { city: 'Houston', country: 'US', category: 'ATP 250', indoor: false, surface: 'clay' },
  'Jeddah': { city: 'Jeddah', country: 'SA', category: 'Next Gen Finals', indoor: true, surface: 'hard' },
  // TEN-304: European Open, moved from Antwerp to Brussels Expo in 2025 (2025 edition: "Hard (indoor)");
  // 2026 edition Oct 19–25 is on entry_lists_advance.json as "Brussels", ATP 250, Hard.
  'Brussels': { city: 'Brussels', country: 'BE', category: 'ATP 250', indoor: true, surface: 'hard' },
};

// Real court-conditions data, self-compiled by the user in a Google Sheet
// ("OFFICIAL 2026 COURT CONDITIONS MODEL", tab "COURT CONDITIONS GENERAL",
// docs.google.com/spreadsheets/d/1WT9HNK7vSTbznrNBEiBz58-i44CdLj9IGOSCjyArIBQ),
// fetched 2026-07-08. Supersedes the earlier 57-entry dataset — this sheet
// has real per-tournament ALTITUDE, 3-year Abstract Speed history (AS
// 2023/2024/2025), 1ST SERVE POINTS WON %, SERVICE HOLD %, and CPI (official
// Court Pace Index, mostly Masters 1000/Slams/Finals only) columns. Matched
// by tournament name against the keys above: 64/65 real matches (1 sheet
// row, "Atlanta Open", isn't a current ATP-tour venue and was dropped, not
// guessed) — includes real, separate rows for both Toronto and Montreal this
// time (previously only Montreal had data).
//   speed: 0-100 index — NOT a sheet column this time (the sheet has no
//     direct 0-100 field). Derived by min-max normalizing each tournament's
//     most-recent-available AS value (2025→2024→2023 fallback) across all 64
//     real values (min 0.41 "Bucharest"→0, max 1.42 "Hangzhou"→100). A
//     disclosed transformation of real data, not a fabricated number.
//   altitude: meters, real.
//   abstractSpeed/abstractSpeedYear: the most-recent-available AS value and
//     which year it's actually from (so a 2023 fallback is never mislabeled
//     as current).
//   as2023/as2024/as2025: real per-year AS values (null = real gap in the
//     sheet), for the 3-year trend chart — never plot a fake value for a gap.
//   firstServeWon/serviceHold: real %s.
//   cpi/cpiYear: real official Court Pace Index and which year it's from
//     (null = not published for this venue, true for most non-Masters/Slam
//     events). 2025→2024→2023 fallback, same as abstractSpeed.
// To refresh: re-pull the sheet's "COURT CONDITIONS GENERAL" tab CSV and
// re-run the matching/derivation scripts that produced this table.
const COURT_CONDITIONS = {
  'Hangzhou': { speed: 93, altitude: 42, abstractSpeed: 1.35, abstractSpeedYear: 2026, as2024: 1.38, as2025: 1.42, as2026: 1.35, firstServeWon: 74, serviceHold: 80, cpi: null, cpiYear: null },
  'Stuttgart': { speed: 87, altitude: 245, abstractSpeed: 1.29, abstractSpeedYear: 2026, as2000: 1.09, as2001: 1.06, as2002: 0.83, as2003: 1.02, as2004: 0.97, as2005: 0.75, as2006: 0.73, as2007: 0.99, as2008: 0.99, as2009: 0.91, as2010: 0.94, as2011: 1, as2012: 0.94, as2013: 0.92, as2014: 0.89, as2015: 1.32, as2016: 1.39, as2017: 1.27, as2018: 1.42, as2019: 1.23, as2021: 1.19, as2022: 1.21, as2023: 1.45, as2024: 1.36, as2025: 1.4, as2026: 1.29, firstServeWon: 76, serviceHold: 86, cpi: null, cpiYear: null },
  'Basel': { speed: 80, altitude: 260, abstractSpeed: 1.22, abstractSpeedYear: 2026, as2000: 1.16, as2001: 1.29, as2002: 1.13, as2003: 1.21, as2004: 1.3, as2005: 1.25, as2006: 1.28, as2007: 1.44, as2008: 1.23, as2009: 1.44, as2010: 1.14, as2011: 1.15, as2012: 1.21, as2013: 1.08, as2014: 1.2, as2015: 1.02, as2016: 1.14, as2017: 0.77, as2018: 1.05, as2019: 1.13, as2022: 1.15, as2023: 1.11, as2024: 1.43, as2025: 1.4, as2026: 1.22, firstServeWon: 75, serviceHold: 82, cpi: null, cpiYear: null },
  'Turin': { speed: 94, altitude: 240, abstractSpeed: 1.36, abstractSpeedYear: 2025, as2000: 0.89, as2001: 1, as2002: 0.96, as2003: 0.94, as2004: 1.2, as2005: 0.81, as2006: 1.28, as2007: 0.88, as2008: 1.02, as2009: 1.18, as2010: 1.15, as2011: 1, as2012: 0.91, as2013: 1.18, as2014: 0.89, as2015: 0.96, as2016: 1.11, as2017: 0.75, as2018: 1.15, as2019: 1.3, as2020: 1.14, as2021: 1.51, as2022: 1.5, as2023: 1.76, as2024: 1.41, as2025: 1.36, firstServeWon: 77, serviceHold: 87, cpi: 38.9, cpiYear: 2025 },
  'London': { speed: 61, altitude: 24, abstractSpeed: 1.03, abstractSpeedYear: 2026, as2000: 1.05, as2001: 1.28, as2002: 0.99, as2003: 0.9, as2004: 1.09, as2005: 1.01, as2006: 1.25, as2007: 1.3, as2008: 1.25, as2009: 1.15, as2010: 1.25, as2011: 1.26, as2012: 1.11, as2013: 1.19, as2014: 1.26, as2015: 1.27, as2016: 1.19, as2017: 1.2, as2018: 1.28, as2019: 1.07, as2021: 1.23, as2022: 1.2, as2023: 1.1, as2024: 1.34, as2025: 1.35, as2026: 1.03, firstServeWon: 74, serviceHold: 82, cpi: null, cpiYear: null },
  'Metz': { speed: 93, altitude: 209, abstractSpeed: 1.35, abstractSpeedYear: 2025, as2003: 1.38, as2004: 1.17, as2005: 1.51, as2006: 1.17, as2007: 1.34, as2008: 1.23, as2009: 1.3, as2010: 1.25, as2011: 1.06, as2012: 1.12, as2013: 0.87, as2014: 1.37, as2015: 1.28, as2016: 1.38, as2017: 1.34, as2018: 1.53, as2019: 1.2, as2021: 1.19, as2022: 1, as2023: 1.08, as2024: 1.34, as2025: 1.35, firstServeWon: 72, serviceHold: 81, cpi: null, cpiYear: null },
  'Antwerp': { speed: 92, altitude: 8, abstractSpeed: 1.34, abstractSpeedYear: 2025, as2016: 0.96, as2017: 1.07, as2018: 1.26, as2019: 1.19, as2020: 1.1, as2021: 1.27, as2022: 1.2, as2023: 1.25, as2024: 1.33, as2025: 1.34, firstServeWon: 74, serviceHold: 83, cpi: null, cpiYear: null },
  'Halle': { speed: 77, altitude: 90, abstractSpeed: 1.19, abstractSpeedYear: 2026, as2000: 1.24, as2001: 1.32, as2002: 0.98, as2003: 0.98, as2004: 1.19, as2005: 1.25, as2006: 1.26, as2007: 1.29, as2008: 1.15, as2009: 1.09, as2010: 1.22, as2011: 1.44, as2012: 1.18, as2013: 1.26, as2014: 1.31, as2015: 1.13, as2016: 1.16, as2017: 1.19, as2018: 1.16, as2019: 1.23, as2021: 1.22, as2022: 1.11, as2023: 1.28, as2024: 1.23, as2025: 1.27, as2026: 1.19, firstServeWon: 75, serviceHold: 86, cpi: null, cpiYear: null },
  'Vienna': { speed: 67, altitude: 190, abstractSpeed: 1.09, abstractSpeedYear: 2026, as2000: 1.04, as2001: 0.85, as2002: 1.1, as2003: 0.97, as2004: 1.16, as2005: 0.93, as2006: 1.06, as2007: 1, as2008: 1.08, as2009: 1.2, as2010: 1.28, as2011: 1.24, as2012: 1, as2013: 1.18, as2014: 1.26, as2015: 1.39, as2016: 1.02, as2017: 0.98, as2018: 1.18, as2019: 1.15, as2020: 1.29, as2021: 1.22, as2022: 1.2, as2023: 1.16, as2024: 1.24, as2025: 1.23, as2026: 1.09, firstServeWon: 73, serviceHold: 83, cpi: null, cpiYear: null },
  'Brisbane': { speed: 73, altitude: 32, abstractSpeed: 1.15, abstractSpeedYear: 2026, as2009: 0.89, as2010: 1.11, as2011: 1.21, as2012: 1.2, as2013: 1.41, as2014: 1.23, as2015: 1.2, as2016: 1.08, as2017: 0.99, as2018: 1.33, as2019: 1.26, as2024: 1.26, as2025: 1.23, as2026: 1.15, firstServeWon: 75, serviceHold: 85, cpi: null, cpiYear: null },
  'Almaty': { speed: 70, altitude: 800, abstractSpeed: 1.12, abstractSpeedYear: 2026, as2024: 1.16, as2025: 1.22, as2026: 1.12, firstServeWon: 74, serviceHold: 84, cpi: null, cpiYear: null },
  'Dallas': { speed: 100, altitude: 150, abstractSpeed: 1.45, abstractSpeedYear: 2026, as2022: 1.2, as2023: 1.29, as2024: 1.19, as2025: 1.21, as2026: 1.45, firstServeWon: 75, serviceHold: 85, cpi: null, cpiYear: null },
  'Cincinnati': { speed: 69, altitude: 226, abstractSpeed: 1.11, abstractSpeedYear: 2026, as2000: 1.24, as2001: 1.22, as2002: 1.12, as2003: 1.28, as2004: 1.44, as2005: 1.31, as2006: 1.26, as2007: 1.18, as2008: 1.25, as2009: 1.2, as2010: 1.15, as2011: 1.11, as2012: 1.18, as2013: 1.18, as2014: 1.17, as2015: 1.05, as2016: 1.2, as2017: 1.23, as2018: 1, as2019: 1.04, as2020: 1.13, as2021: 1.29, as2022: 1.16, as2023: 0.8, as2024: 1.19, as2025: 1.2, as2026: 1.11, firstServeWon: 72, serviceHold: 80, cpi: 43, cpiYear: 2025 },
  'Miami': { speed: 76, altitude: 5, abstractSpeed: 1.18, abstractSpeedYear: 2026, as2000: 0.89, as2001: 0.85, as2002: 0.99, as2003: 0.99, as2004: 0.92, as2005: 1.07, as2006: 0.98, as2007: 0.93, as2008: 1.09, as2009: 0.95, as2010: 0.94, as2011: 1.04, as2012: 0.91, as2013: 0.91, as2014: 1.04, as2015: 0.86, as2016: 1.01, as2017: 0.84, as2018: 0.79, as2019: 0.85, as2021: 0.95, as2022: 0.96, as2023: 1.24, as2024: 1.16, as2025: 1.18, as2026: 1.18, firstServeWon: 72, serviceHold: 80, cpi: 40.7, cpiYear: 2025 },
  'Tokyo': { speed: 51, altitude: 40, abstractSpeed: 0.93, abstractSpeedYear: 2026, as2000: 1.07, as2001: 1.38, as2002: 1.36, as2003: 1.15, as2004: 1.39, as2005: 1.1, as2006: 1.32, as2007: 1.4, as2008: 1.41, as2009: 1.42, as2010: 1.38, as2011: 1.1, as2012: 1.21, as2013: 1.36, as2014: 1.06, as2015: 1, as2016: 1.13, as2017: 1.18, as2018: 1.37, as2019: 1.08, as2022: 1.03, as2023: 1.12, as2024: 1.17, as2025: 1.18, as2026: 0.93, firstServeWon: 71, serviceHold: 79, cpi: null, cpiYear: null },
  'Washington': { speed: 72, altitude: 90, abstractSpeed: 1.14, abstractSpeedYear: 2026, as2000: 0.99, as2001: 1.15, as2002: 1.16, as2003: 1.26, as2004: 1.15, as2005: 1.36, as2006: 1.17, as2007: 1.32, as2008: 1.15, as2009: 1.02, as2010: 0.97, as2011: 1.05, as2012: 1.5, as2013: 1.18, as2014: 1.25, as2015: 1.12, as2016: 1.26, as2017: 1.12, as2018: 0.98, as2019: 1.11, as2021: 1.08, as2022: 0.99, as2023: 1, as2024: 1.17, as2025: 1.18, as2026: 1.14, firstServeWon: 72, serviceHold: 79, cpi: null, cpiYear: null },
  'Chengdu': { speed: 100, altitude: 250, abstractSpeed: 1.43, abstractSpeedYear: 2026, as2016: 1.27, as2017: 1.17, as2018: 1.08, as2019: 1.56, as2023: 1, as2024: 1.17, as2025: 1.17, as2026: 1.43, firstServeWon: 72, serviceHold: 78, cpi: null, cpiYear: null },
  'Adelaide': { speed: 59, altitude: 0, abstractSpeed: 1.01, abstractSpeedYear: 2026, as2000: 0.89, as2001: 0.96, as2002: 0.8, as2003: 0.89, as2004: 0.99, as2005: 0.82, as2006: 1, as2007: 1.01, as2008: 1.13, as2020: 1.27, as2024: 1.1, as2025: 1.15, as2026: 1.01, firstServeWon: 73, serviceHold: 83, cpi: null, cpiYear: null },
  'Cordoba': { speed: 73, altitude: 390, abstractSpeed: 1.15, abstractSpeedYear: 2023, as2019: 0.94, as2020: 1.29, as2021: 0.97, as2022: 1.1, as2023: 1.15, firstServeWon: 70, serviceHold: 75, cpi: null, cpiYear: null },
  'Wimbledon': { speed: 69, altitude: 24, abstractSpeed: 1.11, abstractSpeedYear: 2026, as2000: 1.19, as2001: 1.2, as2002: 1.14, as2003: 1.1, as2004: 1.15, as2005: 1.25, as2006: 1.24, as2007: 1.12, as2008: 1.15, as2009: 1.3, as2010: 1.36, as2011: 1.26, as2012: 1.27, as2013: 1.29, as2014: 1.35, as2015: 1.2, as2016: 1.05, as2017: 1.03, as2018: 1.15, as2019: 0.99, as2021: 1.07, as2022: 1.03, as2023: 1.1, as2024: 1.08, as2025: 1.11, as2026: 1.11, firstServeWon: 72, serviceHold: 81, cpi: 37, cpiYear: 2025 },
  'Delray Beach': { speed: 86, altitude: 5, abstractSpeed: 1.28, abstractSpeedYear: 2026, as2000: 0.93, as2001: 0.95, as2002: 0.93, as2003: 1.12, as2004: 1.05, as2005: 1.05, as2006: 1.05, as2007: 1.27, as2008: 0.9, as2009: 0.83, as2010: 1.09, as2011: 1.17, as2012: 1.04, as2013: 0.86, as2014: 0.93, as2015: 0.88, as2016: 0.93, as2017: 0.97, as2018: 0.98, as2019: 1.1, as2020: 0.92, as2021: 1.05, as2022: 0.72, as2023: 1.12, as2024: 1.09, as2025: 1.11, as2026: 1.28, firstServeWon: 71, serviceHold: 78, cpi: null, cpiYear: null },
  'Winston-Salem': { speed: 62, altitude: 241, abstractSpeed: 1.04, abstractSpeedYear: 2026, as2011: 1.19, as2012: 1.2, as2013: 1.14, as2014: 1.1, as2015: 1.33, as2016: 1.06, as2017: 1.08, as2018: 1.03, as2019: 1.15, as2021: 1.33, as2022: 1.05, as2023: 1.15, as2024: 1.09, as2025: 1.1, as2026: 1.04, firstServeWon: 72, serviceHold: 77, cpi: null, cpiYear: null },
  'Montpellier': { speed: 100, altitude: 27, abstractSpeed: 1.5, abstractSpeedYear: 2026, as2010: 1.36, as2012: 1.56, as2013: 1.09, as2014: 1.29, as2015: 1.29, as2016: 1.14, as2017: 1.12, as2018: 1.14, as2019: 1.17, as2020: 1.46, as2021: 1.32, as2022: 1.36, as2023: 1.02, as2024: 1.08, as2025: 1.1, as2026: 1.5, firstServeWon: 71, serviceHold: 79, cpi: null, cpiYear: null },
  'Marseille': { speed: 67, altitude: 50, abstractSpeed: 1.09, abstractSpeedYear: 2025, as2000: 1.09, as2001: 1.21, as2002: 1.6, as2003: 1.28, as2004: 1.42, as2005: 1.04, as2006: 1.34, as2007: 1.16, as2008: 1.42, as2009: 1.47, as2010: 1.25, as2011: 1.35, as2012: 1.57, as2013: 1.36, as2014: 1.26, as2015: 1.28, as2016: 1.41, as2017: 1.34, as2018: 1.23, as2019: 1.29, as2020: 1.36, as2021: 1.23, as2022: 1.26, as2023: 1.12, as2024: 1.04, as2025: 1.09, firstServeWon: 73, serviceHold: 81, cpi: null, cpiYear: null },
  'Shanghai': { speed: 86, altitude: 4, abstractSpeed: 1.28, abstractSpeedYear: 2026, as2000: 0.86, as2001: 1.04, as2003: 1.24, as2004: 1.34, as2009: 1.05, as2010: 0.99, as2011: 1.07, as2012: 1.13, as2013: 1.34, as2014: 1.34, as2015: 1.05, as2016: 1.11, as2017: 1.55, as2018: 1.19, as2019: 1.24, as2023: 1.07, as2024: 1.08, as2025: 1.08, as2026: 1.28, firstServeWon: 71, serviceHold: 80, cpi: 32.8, cpiYear: 2025 },
  'Doha': { speed: 49, altitude: 16, abstractSpeed: 0.9, abstractSpeedYear: 2026, as2000: 0.85, as2001: 1.07, as2002: 1.19, as2003: 0.97, as2004: 0.98, as2005: 0.79, as2006: 0.81, as2007: 0.62, as2008: 0.91, as2009: 0.84, as2010: 0.92, as2011: 1.54, as2012: 0.96, as2013: 0.81, as2014: 0.83, as2015: 1.06, as2016: 1.17, as2017: 1.02, as2018: 0.88, as2019: 1.1, as2020: 0.97, as2021: 1.05, as2022: 1, as2023: 1.06, as2024: 1.07, as2025: 1.08, as2026: 0.9, firstServeWon: 69, serviceHold: 78, cpi: null, cpiYear: null },
  'Mallorca': { speed: 78, altitude: 60, abstractSpeed: 1.2, abstractSpeedYear: 2026, as2000: 0.96, as2001: 0.79, as2002: 0.9, as2021: 1.35, as2022: 1.32, as2023: 1.12, as2024: 1.05, as2025: 1.06, as2026: 1.2, firstServeWon: 75, serviceHold: 85, cpi: null, cpiYear: null },
  'Australian Open': { speed: 71, altitude: 14, abstractSpeed: 1.13, abstractSpeedYear: 2026, as2000: 1.1, as2001: 1.01, as2002: 0.89, as2003: 0.92, as2004: 0.98, as2005: 0.98, as2006: 0.96, as2007: 1.14, as2008: 1.04, as2009: 1.01, as2010: 1, as2011: 1.14, as2012: 0.89, as2013: 1.1, as2014: 1.12, as2015: 1.19, as2016: 1.26, as2017: 1.15, as2018: 1.16, as2019: 1.26, as2020: 1.17, as2021: 1.16, as2022: 1.15, as2023: 1.03, as2024: 1.06, as2025: 1.06, as2026: 1.13, firstServeWon: 71, serviceHold: 79, cpi: null, cpiYear: null },
  'Beijing': { speed: 64, altitude: 50, abstractSpeed: 1.06, abstractSpeedYear: 2026, as2004: 1.23, as2005: 1.24, as2006: 1.15, as2007: 0.74, as2008: 1.12, as2009: 1.01, as2010: 1.07, as2011: 0.99, as2012: 1.09, as2013: 0.93, as2014: 0.81, as2015: 1.05, as2016: 1.03, as2017: 0.92, as2018: 1.04, as2019: 1.11, as2023: 0.93, as2024: 1.05, as2025: 1.06, as2026: 1.06, firstServeWon: 70, serviceHold: 76, cpi: null, cpiYear: null },
  'Dubai': { speed: 89, altitude: 16, abstractSpeed: 1.31, abstractSpeedYear: 2026, as2000: 0.65, as2001: 0.82, as2002: 0.97, as2003: 0.9, as2004: 0.83, as2005: 1.09, as2006: 1.11, as2007: 1.14, as2008: 1.06, as2009: 1.17, as2010: 1.22, as2011: 1.09, as2012: 1.17, as2013: 0.96, as2014: 0.81, as2015: 0.93, as2016: 0.88, as2017: 0.91, as2018: 1.06, as2019: 1.02, as2020: 0.88, as2021: 1.33, as2022: 1.28, as2023: 1.15, as2024: 1, as2025: 1.03, as2026: 1.31, firstServeWon: 73, serviceHold: 82, cpi: null, cpiYear: null },
  'Hong Kong': { speed: 67, altitude: 47, abstractSpeed: 1.09, abstractSpeedYear: 2026, as2000: 1.03, as2001: 1.42, as2002: 1.14, as2024: 1.3, as2025: 1.02, as2026: 1.09, firstServeWon: 72, serviceHold: 80, cpi: null, cpiYear: null },
  'Montreal': { speed: 46, altitude: 30, abstractSpeed: 0.87, abstractSpeedYear: 2026, as2001: 0.97, as2003: 1.08, as2005: 1.16, as2007: 1.12, as2009: 1.13, as2011: 1.01, as2013: 0.98, as2015: 1.08, as2017: 0.98, as2019: 1.03, as2022: 1.01, as2024: 1.01, as2026: 0.87, firstServeWon: 72, serviceHold: 79, cpi: 37.8, cpiYear: 2025 },
  'Los Cabos': { speed: 14, altitude: 20, abstractSpeed: 0.55, abstractSpeedYear: 2026, as2016: 0.86, as2017: 1.28, as2018: 0.84, as2019: 0.85, as2021: 1.17, as2022: 0.86, as2023: 0.92, as2024: 0.98, as2025: 1.02, as2026: 0.55, firstServeWon: 70, serviceHold: 77, cpi: null, cpiYear: null },
  'Toronto': { speed: 60, altitude: 30, abstractSpeed: 1.02, abstractSpeedYear: 2025, as2000: 1.23, as2002: 1.33, as2004: 1.08, as2006: 0.87, as2008: 0.89, as2010: 1.05, as2012: 1.02, as2014: 1, as2016: 1.16, as2018: 1.2, as2021: 1.26, as2023: 1.07, as2025: 1.02, firstServeWon: 72, serviceHold: 79, cpi: 44.6, cpiYear: 2025 },
  'Gstaad': { speed: 49, altitude: 1050, abstractSpeed: 0.9, abstractSpeedYear: 2026, as2000: 1.01, as2001: 1.15, as2002: 1.19, as2003: 1.37, as2004: 1.01, as2005: 0.9, as2006: 1.07, as2007: 1.12, as2008: 1.17, as2009: 0.94, as2010: 0.8, as2011: 1.01, as2012: 0.83, as2013: 1.27, as2014: 0.77, as2015: 0.84, as2016: 1.05, as2017: 0.92, as2018: 1.2, as2019: 0.88, as2021: 1.12, as2022: 1.03, as2023: 0.78, as2024: 1.05, as2025: 1, as2026: 0.9, firstServeWon: 71, serviceHold: 79, cpi: null, cpiYear: null },
  'US Open': { speed: 55, altitude: 10, abstractSpeed: 0.97, abstractSpeedYear: 2026, as2000: 1.17, as2001: 1.2, as2002: 1, as2003: 1.03, as2004: 1.13, as2005: 1.11, as2006: 1.12, as2007: 1.15, as2008: 1.09, as2009: 0.98, as2010: 1.11, as2011: 0.95, as2012: 1.07, as2013: 1.03, as2014: 1.1, as2015: 1.1, as2016: 0.9, as2017: 0.97, as2018: 1, as2019: 0.96, as2020: 1.05, as2021: 1.27, as2022: 1.06, as2023: 1.01, as2024: 0.98, as2025: 0.98, as2026: 0.97, firstServeWon: 72, serviceHold: 78, cpi: 42.8, cpiYear: 2024 },
  'Hertogenbosch': { speed: 54, altitude: 6, abstractSpeed: 0.96, abstractSpeedYear: 2026, as2000: 1.01, as2001: 0.84, as2002: 0.85, as2003: 0.82, as2004: 1.04, as2005: 1.37, as2006: 1.19, as2007: 1.4, as2008: 1.15, as2009: 1.34, as2010: 1.09, as2011: 1.07, as2012: 1.15, as2013: 1.09, as2014: 1.05, as2015: 1.06, as2016: 1.08, as2017: 0.89, as2018: 1.02, as2019: 0.97, as2022: 0.9, as2023: 1.22, as2024: 0.98, as2025: 0.97, as2026: 0.96, firstServeWon: 73, serviceHold: 83, cpi: null, cpiYear: null },
  'Paris': { speed: 100, altitude: 35, abstractSpeed: 1.44, abstractSpeedYear: 2026, as2000: 1.2, as2001: 1.36, as2002: 1.32, as2003: 1.36, as2004: 1.09, as2005: 1.49, as2006: 1.28, as2007: 1.09, as2008: 1.22, as2009: 1.41, as2010: 1.44, as2011: 1, as2012: 1.17, as2013: 1.18, as2014: 1.03, as2015: 1.03, as2016: 1.19, as2017: 1.04, as2018: 1.08, as2019: 1.19, as2020: 1.31, as2021: 1.14, as2022: 1.14, as2023: 1.1, as2024: 0.99, as2025: 0.97, as2026: 1.44, firstServeWon: 74, serviceHold: 81, cpi: 35.1, cpiYear: 2025 },
  'Auckland': { speed: 72, altitude: 39, abstractSpeed: 1.14, abstractSpeedYear: 2026, as2000: 1.01, as2001: 1.06, as2002: 1.12, as2003: 1.07, as2004: 0.97, as2005: 0.9, as2006: 0.95, as2007: 0.83, as2008: 0.89, as2009: 1.01, as2010: 0.97, as2011: 1.07, as2012: 1.01, as2013: 1.08, as2014: 1.01, as2015: 1.21, as2016: 1.16, as2017: 1.11, as2018: 1.14, as2019: 1.06, as2020: 1.15, as2023: 1.15, as2024: 0.93, as2025: 0.93, as2026: 1.14, firstServeWon: 72, serviceHold: 80, cpi: null, cpiYear: null },
  'Stockholm': { speed: 76, altitude: 28, abstractSpeed: 1.18, abstractSpeedYear: 2026, as2000: 1.07, as2001: 1.38, as2002: 1.12, as2003: 1.35, as2004: 1.08, as2005: 1.04, as2006: 0.94, as2007: 0.96, as2008: 1.35, as2009: 1.05, as2010: 1.05, as2011: 0.98, as2012: 1.26, as2013: 0.99, as2014: 1.15, as2015: 1.13, as2016: 0.77, as2017: 1.06, as2018: 1.03, as2019: 1.06, as2021: 1.05, as2022: 0.91, as2023: 0.95, as2024: 0.89, as2025: 0.93, as2026: 1.18, firstServeWon: 70, serviceHold: 77, cpi: null, cpiYear: null },
  'Rio de Janeiro': { speed: 53, altitude: 40, abstractSpeed: 0.95, abstractSpeedYear: 2026, as2014: 0.77, as2015: 0.8, as2016: 0.8, as2017: 0.68, as2018: 0.73, as2019: 0.62, as2020: 0.79, as2022: 0.81, as2023: 0.87, as2024: 0.91, as2025: 0.91, as2026: 0.95, firstServeWon: 65, serviceHold: 71, cpi: null, cpiYear: null },
  'Buenos Aires': { speed: 13, altitude: 25, abstractSpeed: 0.54, abstractSpeedYear: 2026, as2001: 0.98, as2002: 0.94, as2003: 0.73, as2004: 0.7, as2005: 0.81, as2006: 0.7, as2007: 0.74, as2008: 0.67, as2009: 0.73, as2010: 0.69, as2011: 0.84, as2012: 0.74, as2013: 0.62, as2014: 0.64, as2015: 0.78, as2016: 0.87, as2017: 0.88, as2018: 0.67, as2019: 0.52, as2020: 0.93, as2021: 0.77, as2022: 0.61, as2023: 0.7, as2024: 0.86, as2025: 0.89, as2026: 0.54, firstServeWon: 65, serviceHold: 71, cpi: null, cpiYear: null },
  'Bastad': { speed: 32, altitude: 14, abstractSpeed: 0.73, abstractSpeedYear: 2026, as2000: 0.71, as2001: 0.65, as2002: 0.95, as2003: 0.81, as2004: 0.7, as2005: 0.57, as2006: 0.57, as2007: 0.69, as2008: 0.78, as2009: 0.68, as2010: 0.82, as2011: 0.63, as2012: 0.64, as2013: 0.61, as2014: 1.07, as2015: 0.64, as2016: 0.66, as2017: 0.88, as2018: 0.73, as2019: 0.8, as2021: 0.7, as2022: 0.74, as2023: 0.86, as2024: 0.85, as2025: 0.84, as2026: 0.73, firstServeWon: 67, serviceHold: 73, cpi: null, cpiYear: null },
  'Umag': { speed: 28, altitude: 1, abstractSpeed: 0.69, abstractSpeedYear: 2026, as2000: 0.64, as2001: 0.81, as2002: 0.66, as2003: 0.86, as2004: 0.6, as2005: 0.5, as2006: 0.79, as2007: 0.66, as2008: 0.51, as2009: 0.76, as2010: 0.5, as2011: 0.61, as2012: 0.6, as2013: 0.88, as2014: 0.76, as2015: 0.67, as2016: 0.75, as2017: 0.62, as2018: 0.79, as2019: 0.65, as2021: 0.6, as2022: 0.63, as2023: 0.67, as2024: 0.79, as2025: 0.82, as2026: 0.69, firstServeWon: 67, serviceHold: 72, cpi: null, cpiYear: null },
  'Acapulco': { speed: 69, altitude: 30, abstractSpeed: 1.11, abstractSpeedYear: 2026, as2001: 1.2, as2002: 1.61, as2003: 1.18, as2004: 1.16, as2005: 1.25, as2006: 1.05, as2007: 1.05, as2008: 0.99, as2009: 0.92, as2010: 0.79, as2011: 0.78, as2012: 1, as2013: 0.75, as2014: 0.98, as2015: 0.67, as2016: 0.83, as2017: 0.92, as2018: 1.05, as2019: 0.86, as2020: 0.98, as2021: 0.71, as2022: 0.92, as2023: 0.68, as2024: 0.81, as2025: 0.81, as2026: 1.11, firstServeWon: 70, serviceHold: 75, cpi: null, cpiYear: null },
  'Kitzbuhel': { speed: 35, altitude: 762, abstractSpeed: 0.76, abstractSpeedYear: 2026, as2000: 1.16, as2001: 0.77, as2002: 0.75, as2003: 0.89, as2004: 0.79, as2005: 0.84, as2006: 1.17, as2007: 0.82, as2008: 0.8, as2009: 1.01, as2011: 0.93, as2012: 0.65, as2013: 0.84, as2014: 0.81, as2015: 0.85, as2016: 0.98, as2017: 1.02, as2018: 0.84, as2019: 0.76, as2020: 0.85, as2021: 0.78, as2022: 1.17, as2023: 0.95, as2024: 0.8, as2025: 0.81, as2026: 0.76, firstServeWon: 70, serviceHold: 77, cpi: null, cpiYear: null },
  'Madrid': { speed: 45, altitude: 650, abstractSpeed: 0.86, abstractSpeedYear: 2026, as2002: 1.17, as2004: 1.36, as2005: 1.17, as2006: 1.32, as2007: 1.07, as2008: 1.18, as2009: 0.75, as2010: 0.75, as2011: 0.87, as2012: 1.19, as2013: 0.87, as2014: 0.94, as2015: 0.85, as2016: 0.87, as2017: 0.9, as2018: 0.84, as2019: 0.71, as2021: 0.82, as2022: 0.97, as2023: 0.92, as2024: 0.77, as2025: 0.8, as2026: 0.86, firstServeWon: 71, serviceHold: 81, cpi: 26.1, cpiYear: 2025 },
  'Marrakech': { speed: 50, altitude: 457, abstractSpeed: 0.92, abstractSpeedYear: 2026, as2016: 0.93, as2017: 0.77, as2018: 0.63, as2019: 0.96, as2022: 0.72, as2023: 0.59, as2024: 0.77, as2025: 0.8, as2026: 0.92, firstServeWon: 67, serviceHold: 72, cpi: null, cpiYear: null },
  'Rotterdam': { speed: 47, altitude: 2, abstractSpeed: 0.88, abstractSpeedYear: 2026, as2000: 1.25, as2001: 1.2, as2002: 1.44, as2003: 1.4, as2004: 1.14, as2005: 1.42, as2006: 1.22, as2007: 1.4, as2008: 1.03, as2009: 1.29, as2010: 0.95, as2011: 1.26, as2012: 0.84, as2013: 1.19, as2014: 1.08, as2015: 1.19, as2016: 1.07, as2017: 1.09, as2018: 1.14, as2019: 0.9, as2020: 1.33, as2021: 0.94, as2022: 0.99, as2023: 0.96, as2024: 0.77, as2025: 0.78, as2026: 0.88, firstServeWon: 71, serviceHold: 79, cpi: null, cpiYear: null },
  'Eastbourne': { speed: 75, altitude: 15, abstractSpeed: 1.17, abstractSpeedYear: 2026, as2009: 1.09, as2010: 1.14, as2011: 1.05, as2012: 0.96, as2013: 1.11, as2014: 1.29, as2017: 1, as2018: 0.94, as2019: 0.99, as2021: 0.98, as2022: 1, as2023: 1.1, as2024: 0.75, as2025: 0.77, as2026: 1.17, firstServeWon: 71, serviceHold: 80, cpi: null, cpiYear: null },
  'Houston': { speed: 25, altitude: 24, abstractSpeed: 0.66, abstractSpeedYear: 2026, as2001: 0.94, as2002: 0.96, as2003: 0.78, as2004: 0.69, as2005: 0.93, as2006: 0.6, as2007: 0.72, as2008: 0.63, as2009: 0.75, as2010: 0.73, as2011: 0.66, as2012: 0.71, as2013: 0.65, as2014: 0.7, as2015: 0.76, as2016: 0.86, as2017: 0.95, as2018: 0.78, as2019: 0.73, as2022: 0.73, as2023: 0.93, as2024: 0.76, as2025: 0.76, as2026: 0.66, firstServeWon: 70, serviceHold: 79, cpi: null, cpiYear: null },
  'Indian Wells': { speed: 71, altitude: 27, abstractSpeed: 1.13, abstractSpeedYear: 2026, as2000: 1.01, as2001: 1.01, as2002: 0.84, as2003: 0.91, as2004: 1.05, as2005: 0.96, as2006: 0.76, as2007: 1.06, as2008: 0.81, as2009: 0.95, as2010: 0.97, as2011: 0.94, as2012: 0.89, as2013: 0.82, as2014: 0.9, as2015: 0.99, as2016: 0.81, as2017: 1.03, as2018: 0.86, as2019: 0.76, as2021: 0.71, as2022: 0.85, as2023: 0.89, as2024: 0.72, as2025: 0.74, as2026: 1.13, firstServeWon: 71, serviceHold: 77, cpi: 30.9, cpiYear: 2025 },
  'Geneva': { speed: 22, altitude: 375, abstractSpeed: 0.63, abstractSpeedYear: 2026, as2015: 0.78, as2016: 0.78, as2017: 0.85, as2018: 1.03, as2019: 0.8, as2021: 0.75, as2022: 0.88, as2023: 0.88, as2024: 0.7, as2025: 0.72, as2026: 0.63, firstServeWon: 71, serviceHold: 78, cpi: null, cpiYear: null },
  'Santiago': { speed: 40, altitude: 520, abstractSpeed: 0.81, abstractSpeedYear: 2026, as2000: 1.01, as2010: 0.92, as2011: 1.04, as2012: 0.65, as2013: 1.12, as2020: 0.77, as2021: 1.29, as2022: 0.74, as2023: 0.88, as2024: 0.68, as2025: 0.7, as2026: 0.81, firstServeWon: 69, serviceHold: 76, cpi: null, cpiYear: null },
  'Lyon': { speed: 29, altitude: 230, abstractSpeed: 0.7, abstractSpeedYear: 2023, as2000: 1.1, as2001: 1.15, as2002: 1.37, as2003: 1.02, as2004: 1.36, as2005: 1.51, as2006: 1.38, as2007: 1.66, as2008: 1.42, as2009: 1.3, as2017: 0.86, as2018: 0.92, as2019: 0.9, as2021: 0.89, as2022: 0.81, as2023: 0.7, firstServeWon: 68, serviceHold: 75, cpi: null, cpiYear: null },
  'Estoril': { speed: 14, altitude: 49, abstractSpeed: 0.55, abstractSpeedYear: 2026, as2000: 0.49, as2001: 0.65, as2002: 0.7, as2003: 0.59, as2004: 0.7, as2005: 0.57, as2006: 0.72, as2007: 0.49, as2008: 0.52, as2009: 0.67, as2010: 0.51, as2011: 0.67, as2012: 0.75, as2013: 0.66, as2014: 0.62, as2015: 0.63, as2016: 0.76, as2017: 0.53, as2018: 0.53, as2019: 0.58, as2021: 0.65, as2022: 0.74, as2023: 0.7, as2026: 0.55, firstServeWon: 67, serviceHold: 74, cpi: null, cpiYear: null },
  'Roland Garros': { speed: 43, altitude: 35, abstractSpeed: 0.84, abstractSpeedYear: 2026, as2000: 0.76, as2001: 0.77, as2002: 0.69, as2003: 0.73, as2004: 0.67, as2005: 0.73, as2006: 0.69, as2007: 0.71, as2008: 0.75, as2009: 0.83, as2010: 0.82, as2011: 0.83, as2012: 0.8, as2013: 0.76, as2014: 0.71, as2015: 0.72, as2016: 0.77, as2017: 0.76, as2018: 0.74, as2019: 0.7, as2020: 0.58, as2021: 0.77, as2022: 0.68, as2023: 0.62, as2024: 0.68, as2025: 0.68, as2026: 0.84, firstServeWon: 69, serviceHold: 74, cpi: null, cpiYear: null },
  'Munich': { speed: 29, altitude: 520, abstractSpeed: 0.7, abstractSpeedYear: 2026, as2000: 0.94, as2001: 0.9, as2002: 0.69, as2003: 0.74, as2004: 0.85, as2005: 0.83, as2006: 0.88, as2007: 0.86, as2008: 0.87, as2009: 0.69, as2010: 0.76, as2011: 0.86, as2012: 0.95, as2013: 0.99, as2014: 0.87, as2015: 1.01, as2016: 0.71, as2017: 1.01, as2018: 0.73, as2019: 0.67, as2021: 0.75, as2022: 0.64, as2023: 0.63, as2024: 0.64, as2025: 0.65, as2026: 0.7, firstServeWon: 68, serviceHold: 75, cpi: null, cpiYear: null },
  'Newport': { speed: 21, altitude: 5, abstractSpeed: 0.62, abstractSpeedYear: 2023, as2000: 1.09, as2001: 0.47, as2002: 1.17, as2003: 1.58, as2004: 0.87, as2005: 0.76, as2006: 1.06, as2007: 0.71, as2008: 0.72, as2009: 1.27, as2010: 1.42, as2011: 1.07, as2012: 1.33, as2013: 0.92, as2014: 1.23, as2015: 1.26, as2016: 1.1, as2017: 0.76, as2018: 0.84, as2019: 1.26, as2021: 1.25, as2022: 0.89, as2023: 0.62, firstServeWon: 71, serviceHold: 78, cpi: null, cpiYear: null },
  'Rome': { speed: 25, altitude: 21, abstractSpeed: 0.66, abstractSpeedYear: 2026, as2000: 0.96, as2001: 0.59, as2002: 0.67, as2003: 0.85, as2004: 0.73, as2005: 0.64, as2006: 0.57, as2007: 0.7, as2008: 0.65, as2009: 0.59, as2010: 0.78, as2011: 0.67, as2012: 0.62, as2013: 0.81, as2014: 0.74, as2015: 0.94, as2016: 0.77, as2017: 0.85, as2018: 0.71, as2019: 0.68, as2020: 0.76, as2021: 0.72, as2022: 0.7, as2023: 0.69, as2024: 0.59, as2025: 0.61, as2026: 0.66, firstServeWon: 69, serviceHold: 77, cpi: 28.9, cpiYear: 2025 },
  'Barcelona': { speed: 14, altitude: 65, abstractSpeed: 0.55, abstractSpeedYear: 2026, as2000: 0.85, as2001: 0.75, as2002: 0.82, as2003: 0.8, as2004: 0.79, as2005: 0.8, as2006: 0.83, as2007: 0.77, as2008: 0.73, as2009: 0.84, as2010: 0.72, as2011: 0.63, as2012: 0.88, as2013: 0.72, as2014: 0.72, as2015: 0.7, as2016: 0.65, as2017: 0.56, as2018: 0.56, as2019: 0.59, as2021: 0.63, as2022: 0.72, as2023: 0.51, as2024: 0.56, as2025: 0.59, as2026: 0.55, firstServeWon: 65, serviceHold: 70, cpi: null, cpiYear: null },
  'Hamburg': { speed: 11, altitude: 23, abstractSpeed: 0.52, abstractSpeedYear: 2026, as2000: 0.84, as2001: 0.58, as2002: 0.68, as2003: 0.65, as2004: 0.64, as2005: 0.55, as2006: 0.56, as2007: 0.57, as2008: 0.66, as2009: 0.73, as2010: 0.93, as2011: 0.81, as2012: 0.71, as2013: 0.76, as2014: 0.79, as2015: 0.62, as2016: 0.59, as2017: 1.02, as2018: 0.68, as2019: 0.74, as2020: 0.52, as2021: 0.74, as2022: 0.7, as2023: 0.8, as2024: 0.56, as2025: 0.58, as2026: 0.52, firstServeWon: 69, serviceHold: 76, cpi: null, cpiYear: null },
  'Monte Carlo': { speed: 16, altitude: 25, abstractSpeed: 0.57, abstractSpeedYear: 2026, as2000: 0.76, as2001: 0.63, as2002: 0.66, as2003: 0.58, as2004: 0.52, as2005: 0.55, as2006: 0.56, as2007: 0.53, as2008: 0.53, as2009: 0.54, as2010: 0.62, as2011: 0.61, as2012: 0.69, as2013: 0.64, as2014: 0.64, as2015: 0.63, as2016: 0.7, as2017: 0.5, as2018: 0.57, as2019: 0.5, as2021: 0.54, as2022: 0.61, as2023: 0.61, as2024: 0.55, as2025: 0.56, as2026: 0.57, firstServeWon: 67, serviceHold: 72, cpi: 29, cpiYear: 2025 },
  'Bucharest': { speed: 13, altitude: 75, abstractSpeed: 0.54, abstractSpeedYear: 2026, as2000: 0.87, as2001: 0.7, as2002: 1.01, as2003: 0.79, as2004: 0.73, as2005: 0.65, as2006: 0.6, as2007: 0.54, as2008: 0.79, as2009: 0.86, as2010: 0.55, as2011: 0.73, as2012: 0.59, as2013: 0.69, as2014: 0.51, as2015: 0.59, as2016: 0.76, as2024: 0.44, as2025: 0.41, as2026: 0.54, firstServeWon: 67, serviceHold: 72, cpi: null, cpiYear: null },
};

// Speed category buckets aren't an externally sourced label — they're real
// terciles of the 64 derived speed values (p33≈43, p66=68), disclosed here
// as a derived split rather than presented as sourced data. Recomputed for
// this new dataset (previous thresholds were 47/67, based on the old
// 58-tournament speed set).
function courtSpeedCategory(speed) {
  if (speed == null) return null;
  return speed <= 43 ? 'Slow' : speed <= 68 ? 'Medium' : 'Fast';
}

// Matches a raw tournament_name (verbose API string, e.g. "Halle Terra
// Wortmann Open") to a COURT_CONDITIONS key, reusing the exact substring
// pattern already used for TOURNAMENT_VENUE_HINTS lookups elsewhere.
function courtConditionsFor(tournamentName) {
  if (!tournamentName) return null;
  const key = Object.keys(COURT_CONDITIONS).find(k => tournamentName.includes(k))
    || COURT_CONDITIONS_ALIASES[Object.keys(COURT_CONDITIONS_ALIASES).find(k => tournamentName.includes(k))];
  return key ? { key, ...COURT_CONDITIONS[key] } : null;
}

// TEN-321: the two tables name one event differently. api-tennis (and so the hint key)
// calls it "French Open"; the court-conditions sheet row is "Roland Garros". Without
// this, every French Open card had no court speed, altitude or hold rate. Scanned
// 2026-09-28: the only hint key whose event HAS a sheet row under another name. It must
// never fall through to 'Paris' — that row is Bercy, indoor hard 0.97.
const COURT_CONDITIONS_ALIASES = { 'French Open': 'Roland Garros' };

// The venue-hint key a tournament name contains — the LONGEST one, so a specific key wins over a city it contains
// ("Lyon (France) - Qualification" is the October event, never the clay 'Lyon'). Round 2 item 1.1.
function venueHintKeyFor(name, keys) {
  const n = String(name || '');
  return (keys || Object.keys(TOURNAMENT_VENUE_HINTS)).filter(k => n.includes(k)).sort((a, b) => b.length - a.length)[0];
}

// The one hint → venue + court-speed join, shared by every match build path.
// Defect brief 2026-10-24 item 4: a hint names a CITY, and one city can host two events on different surfaces — Lyon
// was a clay 250 to 2024 and is an indoor-hard 250 from 2026. When the match's OWN feed surface (fixtureSurface: the
// tournament's api-tennis surface, never a 'hard' default) is known and differs from the hint's, the court reading
// belongs to the other event, so there is no court speed (a dash). An unknown surface keeps the hint's reading.
function venueAndCourtSpeedFor(name, feedSurface) {
  const hintKey = venueHintKeyFor(name);
  const hint = hintKey ? TOURNAMENT_VENUE_HINTS[hintKey] : null;
  const otherEvent = !!(hint && hint.surface && feedSurface && String(feedSurface).toLowerCase() !== hint.surface);
  const courtConditions = hintKey && !otherEvent ? COURT_CONDITIONS[COURT_CONDITIONS_ALIASES[hintKey] || hintKey] : null;
  return {
    hintKey,
    venue: hint ? { city: hint.city, country: hint.country, category: hint.category, indoor: hint.indoor } : null,
    courtSpeed: courtConditions ? { ...courtConditions, category: courtSpeedCategory(courtConditions.speed) } : null,
  };
}

async function geocodeCity(city, countryCode) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&countryCode=${countryCode}`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (!data.results || data.results.length === 0) return null;
    const best = [...data.results].sort((a, b) => (b.population || 0) - (a.population || 0))[0];
    // tz (IANA) = the venue's zone for the Weather tab's venue-local times (TEN-304); kept on refresh.
    return best.timezone ? { lat: best.latitude, lon: best.longitude, tz: best.timezone } : { lat: best.latitude, lon: best.longitude };
  } catch (err) {
    console.error(`Geocoding failed for ${city}, ${countryCode}:`, err);
    return null;
  }
}

const TOURNAMENT_VENUE_CACHE_PATH = 'tournament-venues.json';
const TOURNAMENT_VENUE_CACHE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000; // venues rarely move

async function loadTournamentVenueMap() {
  if (fs.existsSync(TOURNAMENT_VENUE_CACHE_PATH)) {
    const cache = JSON.parse(fs.readFileSync(TOURNAMENT_VENUE_CACHE_PATH, 'utf8'));
    if (Date.now() - new Date(cache.fetchedAt).getTime() < TOURNAMENT_VENUE_CACHE_MAX_AGE_MS) {
      return cache.venues;
    }
  }
  console.log('Refreshing tournament venue coordinates via Open-Meteo geocoding...');
  const venues = {};
  const geocodeCache = new Map(); // avoid duplicate lookups for the same city+country
  for (const [key, hint] of Object.entries(TOURNAMENT_VENUE_HINTS)) {
    const cacheKey = `${hint.city}|${hint.country}`;
    if (!geocodeCache.has(cacheKey)) {
      geocodeCache.set(cacheKey, await geocodeCity(hint.city, hint.country));
      await new Promise(r => setTimeout(r, 120)); // be polite to the free geocoding API
    }
    const coords = geocodeCache.get(cacheKey);
    if (coords) venues[key] = coords;
  }
  fs.writeFileSync(TOURNAMENT_VENUE_CACHE_PATH, JSON.stringify({ fetchedAt: new Date().toISOString(), venues }, null, 2));
  return venues;
}

// =================================================================
// TOURNAMENT PROFILES — draw size, defending champion, palmarès, and
// full match lists per tournament, reconstructed from real historical
// get_fixtures data (never invented). Confirmed live before building
// this: Wimbledon 2021 final (Djokovic d. Berrettini), 2022 final
// (Djokovic d. Kyrgios), 2025 final (Sinner d. Alcaraz), Halle 2024
// final (Sinner d. Hurkacz) — all match real-world results.
//
// COVERAGE LIMITATION (verified live): API-Tennis's fixture history has
// real gaps before ~2021 — several months/years from 2016-2020 return
// ZERO fixtures for the entire ATP tour, not just one event. So we only
// look back PROFILE_YEARS_BACK seasons and label stats as "on record
// since <year>", never as an unverifiable all-time figure.
//
// APPROACH: rather than guess each of the 73 tournaments' exact
// calendar week (high risk of a bad guess silently under-reporting),
// we fetch the ENTIRE ATP season month by month for each of the last
// PROFILE_YEARS_BACK years and split results locally by tournament
// name. Worst case on this approach is slower, never wrong — each
// match's own tournament_name + tournament_season fields say
// definitively which edition it belongs to, regardless of which
// month we happened to fetch it in.
// =================================================================
const TOURNAMENT_PROFILE_CACHE_PATH = 'tournament-profiles.json';
const TOURNAMENT_PROFILE_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const PROFILE_YEARS_BACK = 6; // covers 2021 (earliest reliable season) through the current year

function isFinalRound(round) {
  if (!round) return false;
  const r = round.toLowerCase().trim();
  return r.endsWith('final') && !r.includes('semi') && !r.includes('quarter');
}

// Real ATP main draws only ever use these public, fixed sizes. Used to clean
// up small amounts of raw-data noise (see snapToCanonicalDrawSize below) —
// never to guess a size we have no match evidence for.
const CANONICAL_DRAW_SIZES = [128, 96, 64, 56, 48, 32, 28, 16, 8];
function snapToCanonicalDrawSize(raw) {
  if (raw <= 0) return null;
  for (const size of CANONICAL_DRAW_SIZES) {
    if (raw >= size && raw <= size + 6) return size;
  }
  return raw; // doesn't fit any canonical size within a small margin — return raw rather than guess
}

async function fetchAtpFixturesForMonth(year, month) {
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const stop = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=${start}&date_stop=${stop}&event_type_key=265`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    return sanitizeFixtures(Array.isArray(data.result) ? data.result : []);
  } catch (err) {
    console.error(`get_fixtures failed for ${year}-${month}:`, err);
    return [];
  }
}

// Trim a raw fixture down to only what a tournament profile needs — the
// raw object also carries a heavy statistics/pointbypoint payload we
// never use here, and keeping it would bloat the cache file.
function trimFixture(f) {
  return {
    date: f.event_date,
    p1: f.event_first_player,
    p1Key: f.first_player_key,
    p2: f.event_second_player,
    p2Key: f.second_player_key,
    winner: f.event_winner,
    result: f.event_final_result,
    round: f.tournament_round,
    season: f.tournament_season,
    // The row's identity. Without it a tournament-history row is a string of
    // text with nothing to join its setstats/{ek}.json and pbp/{ek}.json
    // shards from, which is what kept the Tournament tab's match rows from
    // expanding (Task 11).
    eventKey: f.event_key,
  };
}

async function loadTournamentProfiles() {
  if (fs.existsSync(TOURNAMENT_PROFILE_CACHE_PATH)) {
    const cache = JSON.parse(fs.readFileSync(TOURNAMENT_PROFILE_CACHE_PATH, 'utf8'));
    if (Date.now() - new Date(cache.fetchedAt).getTime() < TOURNAMENT_PROFILE_CACHE_MAX_AGE_MS) {
      return cache;
    }
  }
  const currentYear = new Date().getFullYear();
  const years = [];
  for (let y = currentYear; y > currentYear - PROFILE_YEARS_BACK; y--) years.push(y);
  console.log(`Rebuilding tournament profiles for seasons ${years[years.length - 1]}-${years[0]} (this takes a while — ${years.length * 12} monthly requests)...`);

  const hintKeys = Object.keys(TOURNAMENT_VENUE_HINTS);
  const matchesByTournament = {};
  hintKeys.forEach(k => { matchesByTournament[k] = {}; });

  for (const year of years) {
    for (let month = 1; month <= 12; month++) {
      const fixtures = await fetchAtpFixturesForMonth(year, month);
      for (const f of fixtures) {
        if (!f.tournament_round || f.event_qualification === 'True') continue;
        const key = f.tournament_name ? venueHintKeyFor(f.tournament_name, hintKeys) : undefined;
        if (!key) continue;
        const season = f.tournament_season || String(year);
        if (!matchesByTournament[key][season]) matchesByTournament[key][season] = [];
        matchesByTournament[key][season].push(trimFixture(f));
      }
      await new Promise(r => setTimeout(r, 150)); // be polite to the API
    }
    console.log(`  ...season ${year} done`);
  }

  // Resolve champion nationality once per unique player, cached inline
  // for this run (get_players has no bulk-lookup, so this is one call
  // per distinct champion, not per match).
  const countryCache = {};
  async function countryFor(playerKey) {
    if (!playerKey) return null;
    if (countryCache[playerKey] !== undefined) return countryCache[playerKey];
    try {
      const url = `${API_TENNIS_BASE}?method=get_players&APIkey=${API_TENNIS_KEY}&player_key=${playerKey}`;
      const res = await fetch(url);
      const data = await res.json();
      const country = data.result?.[0]?.player_country || null;
      countryCache[playerKey] = country;
      await new Promise(r => setTimeout(r, 100));
      return country;
    } catch {
      countryCache[playerKey] = null;
      return null;
    }
  }

  const profiles = {};
  for (const [key, seasons] of Object.entries(matchesByTournament)) {
    const seasonYears = Object.keys(seasons).sort((a, b) => b - a); // newest first
    if (seasonYears.length === 0) { profiles[key] = null; continue; }

    const editions = [];
    for (const season of seasonYears) {
      // Drop unplayed/walkover-replaced fixture ghosts (no winner recorded
      // means the match never actually happened — confirmed real artifact,
      // e.g. Halle 2026 has a "B. Shelton vs N. Kyrgios" row with winner:null
      // sitting alongside the real "B. Shelton vs L. Sonego" replacement
      // match on the same day).
      const played = seasons[season].filter(m => m.winner === 'First Player' || m.winner === 'Second Player');

      // Pick the Final-round match with the LATEST date, not just the first
      // one found. Confirmed real bug otherwise: API-Tennis sometimes
      // mislabels qualifying-round matches with the exact same round-name
      // string as a main-draw round (e.g. Wimbledon 2021 has 16 qualifying
      // "Final Round" matches dated 2021-06-24, sharing the literal round
      // label "Wimbledon - Final" with the real final played 2021-07-11 —
      // picking the first match in API order would return the wrong champion).
      const finalCandidates = played.filter(m => isFinalRound(m.round));
      const final = finalCandidates.length
        ? finalCandidates.reduce((a, b) => (b.date > a.date ? b : a))
        : null;

      // Anchor on the real final's date and drop anything more than 15 days
      // earlier — comfortably covers the longest real ATP main draw (a
      // 128-draw Slam runs ~13 days from Round 1 to Final, confirmed against
      // real Wimbledon 2021 dates) while excluding the qualifying rounds
      // that the same round-label bug above also contaminates earlier
      // rounds with (confirmed: Wimbledon 2021 Quarterfinal/Semifinal
      // buckets were similarly inflated by mislabeled qualifying matches).
      const clean = final
        ? played.filter(m => {
            const days = (new Date(final.date) - new Date(m.date)) / 86400000;
            return days >= 0 && days <= 15;
          })
        : played;

      let champion = null;
      if (final) {
        const winnerName = final.winner === 'First Player' ? final.p1 : final.p2;
        const winnerKey = final.winner === 'First Player' ? final.p1Key : final.p2Key;
        // event_final_result is always "player1 sets - player2 sets", NOT
        // winner-first — confirmed real bug otherwise: when the winner was
        // "Second Player", the raw string (e.g. "0 - 2") reads as if the
        // champion lost. Reorder to winner-first so the stored result always
        // reflects the champion's own score.
        let result = final.result;
        if (final.winner === 'Second Player' && result && result.includes('-')) {
          const parts = result.split('-').map(s => s.trim());
          if (parts.length === 2) result = `${parts[1]} - ${parts[0]}`;
        }
        champion = { name: winnerName, country: await countryFor(winnerKey), result };
      }
      // Draw size = count of distinct players who appear in the clean match
      // set, snapped to the nearest canonical ATP draw size. NOT round-match-
      // count*2 — confirmed real bug: ATP 1000 draws (Miami, Monte Carlo,
      // etc.) give the top ~1/3 of seeds a bye straight to the second round,
      // so the "first round" bucket only contains the non-bye players and
      // undercounts (e.g. Miami's real 96-draw has only 32 "Round of 64"
      // matches because 32 seeds sit out that round — round-count*2 wrongly
      // computed 64). Distinct-player count isn't affected by byes (bye
      // players still show up once they play their first real match) and
      // stays correct for walkover ghosts too (a player whose only fixture
      // was an unplayed/cancelled match never entered `clean` to begin with).
      const distinctPlayers = new Set();
      clean.forEach(m => { distinctPlayers.add(m.p1); distinctPlayers.add(m.p2); });
      const drawSize = snapToCanonicalDrawSize(distinctPlayers.size);
      editions.push({ season, champion, drawSize, matchCount: clean.length, matches: clean });
    }

    const totalMatches = editions.reduce((sum, e) => sum + e.matchCount, 0);
    const currentYearEdition = editions.find(e => e.season === String(currentYear));
    const mostRecentCompleted = editions.find(e => e.champion);
    profiles[key] = {
      editionsOnRecord: editions.length,
      totalMatchesOnRecord: totalMatches,
      mostRecentDrawSize: mostRecentCompleted?.drawSize || editions[0]?.drawSize || null,
      defendingChampion: mostRecentCompleted?.champion || null,
      palmares: editions.filter(e => e.champion).slice(0, 3).map(e => ({ season: e.season, champion: e.champion })),
      currentEditionMatches: currentYearEdition ? currentYearEdition.matches : null,
      allEditionMatches: editions.map(e => ({ season: e.season, matches: e.matches })),
    };
  }

  const output = {
    fetchedAt: new Date().toISOString(),
    sinceYear: years[years.length - 1],
    profiles,
  };
  writeJsonAtomic(TOURNAMENT_PROFILE_CACHE_PATH, output);
  console.log('Tournament profiles rebuilt.');
  return output;
}

// Builds the Mon–Sun forecast week that the match falls in, from the SAME
// Open-Meteo response (daily block + hourly humidity), so it costs no extra
// API call. Every value is a real forecast number; days that fall outside
// Open-Meteo's window are marked { available:false } rather than invented.
function buildForecastWeek(daily, hourly, matchDateStr) {
  if (!daily || !daily.time) return null;
  const mon = new Date(matchDateStr + 'T00:00:00Z');
  mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7)); // back to Monday
  const ymd = d => d.toISOString().slice(0, 10);
  const week = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(mon); day.setUTCDate(mon.getUTCDate() + i);
    const ds = ymd(day);
    const di = daily.time.indexOf(ds);
    if (di === -1) { week.push({ date: ds, available: false }); continue; }
    let hSum = 0, hN = 0; // daily-mean humidity from the hourly series
    if (hourly && hourly.time) {
      for (let h = 0; h < hourly.time.length; h++) {
        if (hourly.time[h].slice(0, 10) === ds && hourly.relative_humidity_2m[h] != null) {
          hSum += hourly.relative_humidity_2m[h]; hN++;
        }
      }
    }
    const hi = daily.temperature_2m_max[di], lo = daily.temperature_2m_min[di], wd = daily.windspeed_10m_max[di];
    week.push({
      date: ds,
      dow: day.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
      label: day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      code: daily.weathercode[di],
      hi: hi != null ? Math.round(hi) : null,
      lo: lo != null ? Math.round(lo) : null,
      rain: daily.precipitation_probability_max[di],
      wind: wd != null ? Math.round(wd) : null,
      humidity: hN ? Math.round(hSum / hN) : null,
      isMatch: ds === matchDateStr,
      available: true,
    });
  }
  const sun = new Date(mon); sun.setUTCDate(mon.getUTCDate() + 6);
  const weekRange = mon.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    + ' \u2013 ' + sun.toLocaleDateString('en-US', { day: 'numeric', timeZone: 'UTC' })
    + ', ' + sun.getUTCFullYear();
  return { weekRange, days: week };
}

// Task 3: completed matches now show the REAL weather on the day they were
// played, not a "forecast not available" fallback. The /v1/forecast endpoint
// only spans today ±7 days, so for anything older we pull the actual conditions
// from Open-Meteo's historical archive (ERA5, same hourly/daily schema). The
// returned object carries `historical` so the dashboard can label it "Weather
// on match day" instead of "Forecast". A future match with no forecast still
// returns null (genuine no-data) — we only reach the archive for past matches.
async function fetchMatchWeather(tournamentName, matchDateTimeISO, venueMap) {
  const key = venueHintKeyFor(tournamentName, Object.keys(venueMap));
  if (!key) return null;
  const { lat, lon } = venueMap[key];

  const matchTime = new Date(matchDateTimeISO);
  const matchHour = matchTime.toISOString().slice(0, 13) + ':00';
  const matchDateStr = matchTime.toISOString().slice(0, 10);
  const isPast = matchTime.getTime() < Date.now();

  // Build the weather payload from an Open-Meteo response. Both /v1/forecast and
  // the archive endpoint expose the same hourly/daily arrays, so this is shared.
  const buildPayload = (data, historical) => {
    if (!data || !data.hourly || !data.hourly.time) return null;
    const hourIndex = data.hourly.time.indexOf(matchHour);
    if (hourIndex === -1) return null;
    const forecast = buildForecastWeek(data.daily, data.hourly, matchDateStr);
    return {
      temperature: data.hourly.temperature_2m[hourIndex],
      windSpeed: data.hourly.windspeed_10m[hourIndex],
      humidity: data.hourly.relative_humidity_2m[hourIndex],
      source: 'Open-Meteo',
      historical,
      weekRange: forecast ? forecast.weekRange : null,
      week: forecast ? forecast.days : null,
    };
  };

  // 1) Forecast endpoint — covers today ±7 days. `past_days` returns real
  //    measured values for recent past days, so a match played this week is
  //    still real data; `historical` is keyed off whether the match is past,
  //    not off which endpoint answered.
  const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
    + `&hourly=temperature_2m,windspeed_10m,relative_humidity_2m`
    + `&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,windspeed_10m_max`
    + `&past_days=7&forecast_days=7&timezone=UTC`;
  try {
    const data = await (await fetch(forecastUrl)).json();
    const payload = buildPayload(data, isPast);
    if (payload) return payload;
  } catch (err) {
    console.error('Weather forecast fetch failed:', err);
  }

  // 2) Match sits outside the forecast window. If it already happened, pull the
  //    real conditions on the day from the historical archive. A future match
  //    with no forecast stays null rather than inventing data.
  if (!isPast) return null;
  const mon = new Date(matchDateStr + 'T00:00:00Z');
  mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7)); // back to Monday
  const sun = new Date(mon); sun.setUTCDate(mon.getUTCDate() + 6);
  const ymd = d => d.toISOString().slice(0, 10);
  // The ERA5 archive only serves dates up to today; a match played earlier this
  // week has a Sunday-of-week end_date in the future, which returns HTTP 400 and
  // wipes the whole fetch. Clamp end_date to today so the request always
  // succeeds — the match day itself is always in range, so the hourly lookup
  // still resolves; later days of the week simply render "—".
  const todayYmd = new Date().toISOString().slice(0, 10);
  const endYmd = ymd(sun) > todayYmd ? todayYmd : ymd(sun);
  const archiveUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}`
    + `&hourly=temperature_2m,windspeed_10m,relative_humidity_2m`
    + `&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,windspeed_10m_max`
    + `&start_date=${ymd(mon)}&end_date=${endYmd}&timezone=UTC`;
  try {
    const data = await (await fetch(archiveUrl)).json();
    // The archive has no precipitation_probability_max (a forecast-only field);
    // expose a null array so buildForecastWeek renders "—" for rain, not a crash.
    if (data && data.daily && !data.daily.precipitation_probability_max) {
      const n = (data.daily.time || []).length;
      data.daily.precipitation_probability_max = new Array(n).fill(null);
    }
    return buildPayload(data, true);
  } catch (err) {
    console.error('Weather archive fetch failed:', err);
    return null;
  }
}

// =================================================================
// MERGE — match an Odds API event to its API-Tennis fixture by last name
// =================================================================
function findApiTennisFixture(oddsEvent, apiTennisFixtures) {
  const p1Last = normSurname(oddsEvent.home_team);
  const p2Last = normSurname(oddsEvent.away_team);
  return apiTennisFixtures.find(f =>
    (normSurname(f.event_first_player) === p1Last && normSurname(f.event_second_player) === p2Last) ||
    (normSurname(f.event_first_player) === p2Last && normSurname(f.event_second_player) === p1Last)
  );
}

// Which fixture player is the odds event's home_team (p1)? TEN-263 follow-up: The
// Odds API event carries names only (home_team / away_team, no participant ids), so
// there is no key to join on. Different surnames decide it as before. When BOTH
// fixture players share a surname (Zhizhen Zhang v Ze Zhang) the surname says nothing,
// so the given names decide: a given name matches when one is a prefix of the other
// ("Z" ~ "Zhizhen", "Zh" ~ "Zhizhen", "Ze" !~ "Zhizhen"). Exactly one orientation must
// fit; otherwise null — the caller then attaches no player keys rather than guess.
// Returns true (fixture first = p1), false (fixture second = p1) or null.
function givenNameOf(name) {
  const toks = (name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.\-]/g, ' ')
    .trim().split(/\s+/)
    .filter(t => t && !NAME_SUFFIXES.has(t));
  return toks.length >= 2 ? toks[0] : '';
}
function fixtureFirstIsHome(fixture, oddsEvent) {
  const f1 = normSurname(fixture.event_first_player), f2 = normSurname(fixture.event_second_player);
  const h = normSurname(oddsEvent.home_team), a = normSurname(oddsEvent.away_team);
  if (f1 !== f2) return f1 === h;
  const fits = (fx, od) => { const g1 = givenNameOf(fx), g2 = givenNameOf(od); return !!(g1 && g2 && (g1.startsWith(g2) || g2.startsWith(g1))); };
  const straight = fits(fixture.event_first_player, oddsEvent.home_team) && fits(fixture.event_second_player, oddsEvent.away_team);
  const crossed = fits(fixture.event_first_player, oddsEvent.away_team) && fits(fixture.event_second_player, oddsEvent.home_team);
  if (straight === crossed) return null;
  return straight;
}

// PLACEHOLDER — your real W/UE + first serve + surface form + fatigue
// model goes here. Returns null deliberately until it's built, so
// `value` is never faked.
function computeModelProbability() {
  return null;
}

async function buildMatchObject(oddsEvent, apiTennisFixtures, surfaceMap, venueMap) {
  const surface = surfaceFromEvent(oddsEvent);
  const tour = oddsEvent.sport_key.includes('atp') ? 'ATP' : 'WTA';

  const bookmaker = pinnacleOrFirst(oddsEvent);
  const h2hMarket = bookmaker?.markets?.find(m => m.key === 'h2h')?.outcomes;
  const p1Odds = h2hMarket?.find(o => normalizeName(o.name) === normalizeName(oddsEvent.home_team))?.price;
  const p2Odds = h2hMarket?.find(o => normalizeName(o.name) === normalizeName(oddsEvent.away_team))?.price;

  let value = null;
  const modelProb = computeModelProbability();
  if (modelProb !== null && p1Odds && p2Odds) {
    const { p1Fair } = removeVig(impliedProbability(p1Odds), impliedProbability(p2Odds));
    value = Math.round((modelProb - p1Fair) * 1000) / 10;
  }

  const { bestP1, bestP2 } = bestOdds(oddsEvent);

  const match = {
    id: oddsEvent.id,
    day: computeDay(oddsEvent.commence_time),
    date: new Date(oddsEvent.commence_time).toISOString().slice(0, 10),
    time: new Date(oddsEvent.commence_time).toISOString().slice(11, 16),
    // Full ISO start instant for the dashboard's State-2 display gate — one
    // unambiguous UTC instant instead of reconstructing date + "T" + time.
    startTs: new Date(oddsEvent.commence_time).toISOString(),
    // TEN-371: display names are api-tennis's, set below once the fixture and its
    // orientation are known. home_team/away_team only find the price match.
    p1: null,
    p2: null,
    tour: oddsEvent.sport_title,
    tourBadge: tour,
    surface,
    style: 'TBD', // still nobody's API — your own methodology, still to build
    value,
    odds: { p1: p1Odds, p2: p2Odds, bookmaker: bookmaker?.title },
    bestOdds: { p1: bestP1, p2: bestP2 },
    // New: enriched from API-Tennis if a matching fixture was found
    tournamentRound: null,
    // founder ruling 2026-10-18 (phase 2): api-tennis's own qualifying flag, carried so every capture of this card's
    // prices records it (null = no fixture matched)
    qualifying: null,
    p1Key: null,
    p2Key: null,
    h2h: null,
    p1SurfaceWinRate: null,
    p2SurfaceWinRate: null,
    p1Rank: null,
    p2Rank: null,
    p1RecentForm: null,
    p2RecentForm: null,
    p1RecentFormMatches: null,
    p2RecentFormMatches: null,
    p1SeasonSurface: null,
    p2SeasonSurface: null,
    p1Yearly: null,
    p2Yearly: null,
    p1TournamentHistory: null,
    p2TournamentHistory: null,
    extraStats: null,
    matchStats: null,
    setStats: null,
    venue: null,
    courtSpeed: null,
    weather: null, // from Open-Meteo, independent of API-Tennis fixture match
    live: false,
    liveStatus: null,
    liveScore: null,
    liveGameScore: null,
    liveServer: null,
    p1PhotoUrl: null,
    p2PhotoUrl: null,
  };

  // TEN-371 (founder ruling 2026-10-01): api-tennis is the spine — every card's
  // players, names and keys come from an api-tennis fixture. An Odds API event
  // with no fixture, or one whose orientation can't be decided, is NOT carded:
  // the caller logs it by name and leaves it out. Its Odds API names are never
  // stored as display names.
  const fixture = findApiTennisFixture(oddsEvent, apiTennisFixtures);
  if (!fixture) return { skipped: 'no-fixture', oddsEvent };
  const p1IsFixtureFirst = fixtureFirstIsHome(fixture, oddsEvent);
  if (p1IsFixtureFirst === null) {
    console.warn(`p1/p2 undecidable for ${oddsEvent.home_team} v ${oddsEvent.away_team} (fixture ${fixture.event_key}: ${fixture.event_first_player} v ${fixture.event_second_player}) — not carded`);
    return { skipped: 'undecidable', oddsEvent };
  }
  match.p1 = p1IsFixtureFirst ? fixture.event_first_player : fixture.event_second_player;
  match.p2 = p1IsFixtureFirst ? fixture.event_second_player : fixture.event_first_player;

  // Resolve the venue-lookup name for weather / venue facts / court conditions.
  // The odds feed's `sport_title` is the EVENT name (e.g. "ATP Canadian Open"),
  // which for city-agnostic event names contains no venue key and resolves to
  // nothing — so weather, venue and court-speed all came back null for those.
  // The matched API-Tennis fixture's `tournament_round` carries the actual HOST
  // CITY ("ATP Montreal - 1/64-finals") — the same real feed signal the
  // fixture-only build paths already key `tour` off — and tracks the year-by-
  // year Montreal/Toronto (National Bank Open) alternation with no hardcoded
  // alias. Prefer it; fall back to sport_title when the round string is empty.
  const venueName = (fixture.tournament_round
    ? fixture.tournament_round.split(' - ')[0].trim()
    : null) || oddsEvent.sport_title;

  // Weather doesn't depend on the API-Tennis fixture match, only on venue + time
  match.weather = await fetchMatchWeather(venueName, oddsEvent.commence_time, venueMap);

  // Curated static reference facts (city/country/category/indoor) — same source
  // of truth as TOURNAMENT_VENUE_HINTS used for weather above, not a new lookup.
  // Court-conditions data reuses the same hintKey lookup (through the TEN-321
  // alias) — real data from the user's court-conditions sheet, not re-derived.
  const { hintKey, venue, courtSpeed } = venueAndCourtSpeedFor(venueName, (surfaceMap ? fixtureSurface(fixture, surfaceMap) : null));
  match.venue = venue;
  match.courtSpeed = courtSpeed;
  // Defect brief 2026-10-24 item 4: the event's own api-tennis key, so a page reads the event (event-hold.json events[key])
  // and never another event that shares its city name (Lyon clay 2024 vs Lyon indoor hard 2026).
  match.tournamentKey = fixture.tournament_key != null ? String(fixture.tournament_key) : null;

  match.tournamentRound = fixture.tournament_round;
  match.qualifying = fixture.event_qualification === 'True';

  // CORRECTNESS FIX: findApiTennisFixture() matches by last name in EITHER
  // player order (see its OR clause), so fixture.event_first_player is NOT
  // guaranteed to be match.p1 (oddsEvent.home_team) — it can legitimately be
  // match.p2 instead. Every field below used to assume fixture-first == p1
  // unconditionally, which would silently swap p1/p2 data (H2H, form, rank,
  // surface win rate, live score/server) for any real match where API-Tennis
  // happened to list the players in the opposite order from the odds feed.
  // Established once above (fixtureFirstIsHome: surname, then given name when both
  // players share a surname), and used consistently below instead of assuming order.
  // Undecidable (Z. Zhang v Z. Zhang) -> not carded (above): never a guess.
  const p1Key = p1IsFixtureFirst ? fixture.first_player_key : fixture.second_player_key;
  const p2Key = p1IsFixtureFirst ? fixture.second_player_key : fixture.first_player_key;
  match.p1Key = p1Key;
  match.p2Key = p2Key;

  // Real headshot URLs from the API-Tennis fixture (confirmed live this session:
  // event_first_player_logo / event_second_player_logo). Reuses p1IsFixtureFirst
  // for the same reason the live-state fields below do — the fixture's player
  // order isn't guaranteed to match p1/p2 (oddsEvent.home_team/away_team).
  match.p1PhotoUrl = p1IsFixtureFirst ? fixture.event_first_player_logo : fixture.event_second_player_logo;
  match.p2PhotoUrl = p1IsFixtureFirst ? fixture.event_second_player_logo : fixture.event_first_player_logo;

  // Live state — real fields from the API-Tennis fixture, confirmed live this session
  // against an actual in-progress match (event_live: "1", event_status: "Set 1").
  // Guard A (TEN-107, founder ruling 2026-09-03): a terminal status beats a lagging
  // event_live flag. api-tennis can return a decided match ('Finished'/'Retired'/
  // 'Walk Over') while event_live still reads '1' for a poll or two; never render
  // that as live, or the card strands on the board as a phantom LIVE match.
  match.live = fixture.event_live === '1'
    && !RECORD_STATUSES.includes(fixture.event_status);   // TEN-437: a default ("Awarded") is decided too
  match.liveStatus = match.live ? fixture.event_status : null;
  match.liveScore = match.live && Array.isArray(fixture.scores)
    ? fixture.scores.map(s => ({
        set: Number(s.score_set),
        p1: Number(p1IsFixtureFirst ? s.score_first : s.score_second),
        p2: Number(p1IsFixtureFirst ? s.score_second : s.score_first),
      }))
    : null;
  match.liveGameScore = match.live ? (fixture.event_game_result || null) : null;
  match.liveServer = match.live
    ? (fixture.event_serve === (p1IsFixtureFirst ? 'First Player' : 'Second Player') ? 'p1'
      : fixture.event_serve === (p1IsFixtureFirst ? 'Second Player' : 'First Player') ? 'p2' : null)
    : null;

  const h2hData = await fetchH2H(p1Key, p2Key);
  if (h2hData) {
    const h2hRows = h2hExcludeOwn(h2hData.headToHead, fixture.event_key);
    match.h2h = summarizeH2H(h2hRows, p1Key);
    match.h2h.matches = buildH2HMatchList(h2hRows, p1Key, surfaceMap);
  }
  // Recent form is a per-player stat (each player's own last-N results) and is
  // wholly independent of the odds feed and of H2H. It must populate whenever we
  // have player keys — even when the two have never met or the H2H call errored.
  // It used to live inside the `if (h2hData)` block above, so any card whose H2H
  // fetch came back empty rendered blank form bars despite carrying valid keys.
  const [p1Form, p2Form] = await Promise.all([
    buildRecentFormForMatch(p1Key, surfaceMap),
    buildRecentFormForMatch(p2Key, surfaceMap),
  ]);
  match.p1RecentForm = p1Form.pct;
  match.p2RecentForm = p2Form.pct;
  match.p1RecentFormMatches = p1Form.matches;
  match.p2RecentFormMatches = p2Form.matches;
  match.p1RecentFormWalkovers = p1Form.walkovers;
  match.p2RecentFormWalkovers = p2Form.walkovers;

  const [p1Stats, p2Stats] = await Promise.all([
    fetchPlayerStats(p1Key),
    fetchPlayerStats(p2Key),
  ]);
  match.p1SurfaceWinRate = surfaceWinRate(p1Stats, surface);
  match.p2SurfaceWinRate = surfaceWinRate(p2Stats, surface);
  match.p1Rank = atpRankByKey.get(String(p1Key)) ?? null; // TEN-133: live get_standings place
  match.p2Rank = atpRankByKey.get(String(p2Key)) ?? null; // TEN-133: live get_standings place

  const currentYear = new Date().getFullYear();
  const [p1CurrentFixtures, p2CurrentFixtures] = await Promise.all([
    fetchPlayerFixturesForYear(p1Key, currentYear),
    fetchPlayerFixturesForYear(p2Key, currentYear),
  ]);
  // All-tier fixtures (ATP + Challenger + ITF, ~5 seasons) — memoized, so one
  // fetch per player is shared by the yearly table AND the season-surface block
  // below (no extra API calls). p1CurrentFixtures stays fetched above for the
  // extra-stats reuse further down.
  const p1AllTierFix = await fetchRecentSinglesFixtures(p1Key);
  const p2AllTierFix = await fetchRecentSinglesFixtures(p2Key);

  // Year-by-year record: all-tier (ATP + Challenger + ITF) for the seasons the
  // fetch covers (currentYear-5..now); ATP-only provider aggregates (flagged)
  // for earlier seasons where no all-tier match data exists.
  match.p1Yearly = buildAllTierYearly(p1AllTierFix, p1Key, p1Stats, currentYear, surfaceMap);
  match.p2Yearly = buildAllTierYearly(p2AllTierFix, p2Key, p2Stats, currentYear, surfaceMap);

  // All-tier current-season surface record (ATP vs Challenger&ITF) with each
  // surface's match list, for the Overview season-surface tier filter + click
  // drill-down. Same memoized fetch, filtered to the current season.
  match.p1SeasonSurface = seasonSurfaceByTier(p1AllTierFix, p1Key, currentYear, surfaceMap);
  match.p2SeasonSurface = seasonSurfaceByTier(p2AllTierFix, p2Key, currentYear, surfaceMap);

  // Real per-match serve/return/point stats — reuses p1CurrentFixtures/
  // p2CurrentFixtures already fetched above for the season row, plus one
  // extra fetch for the prior year (inside buildExtraStats) to guarantee
  // full 52-week coverage.
  match.extraStats = await buildExtraStats(p1Key, p2Key, surface, surfaceMap, p1CurrentFixtures, p2CurrentFixtures, match.courtSpeed ? match.courtSpeed.category : null);

  // Year-by-year record at this specific tournament — one dedicated
  // per-player query each (see fetchPlayerTournamentMatches), covering each
  // player's full career at this tournament, not capped at PROFILE_YEARS_BACK.
  if (hintKey) {
    const [p1TournMatches, p2TournMatches] = await Promise.all([
      fetchPlayerTournamentMatches(p1Key, hintKey),
      fetchPlayerTournamentMatches(p2Key, hintKey),
    ]);
    match.p1TournamentHistory = buildTournamentHistory(p1TournMatches, p1Key);
    match.p2TournamentHistory = buildTournamentHistory(p2TournMatches, p2Key);
  }

  return match;
}

// =================================================================
// PAST MATCHES (Yesterday / 2-days-ago day-tabs) — a completed fixture has
// no betting-odds event (markets close once a match starts/finishes), so
// these matches are built directly from an API-Tennis fixture instead of
// from an oddsEvent. No player-order reordering is needed here (unlike
// buildMatchObject above): p1/p2 are simply the fixture's own first/second
// player, since there's no separate odds-feed order to reconcile against.
// =================================================================

// Parses one set's raw score pair into game counts + a display string.
// API-Tennis encodes a set that went to a tiebreak as "<games>.<tiebreakPoints>"
// per side, e.g. score_first:"6.4", score_second:"7.7" means the set was won
// 7-6 with the tiebreak itself going 7-4 — NOT a decimal game count. Confirmed
// against a real fixture this session (De Minaur 5-7, 6-7(4), 3-6 Cobolli).
// Returns null (never a guessed/partial value) if either side isn't parseable.
function formatSetScore(scoreFirst, scoreSecond) {
  if (scoreFirst == null || scoreSecond == null) return null;
  const [gF, tbF] = String(scoreFirst).split('.');
  const [gS, tbS] = String(scoreSecond).split('.');
  const p1 = Number(gF);
  const p2 = Number(gS);
  if (!Number.isFinite(p1) || !Number.isFinite(p2)) return null;
  let tb = '';
  if (tbF !== undefined || tbS !== undefined) {
    const loserTb = p1 < p2 ? tbF : tbS;
    if (loserTb !== undefined) tb = `(${loserTb})`;
  }
  return { p1, p2, display: `${p1}-${p2}${tb}` };
}

// Builds the final-score summary for a finished fixture from its real
// `scores` array. Returns null (shown as "pending" client-side, never
// blank/guessed) if the fixture has no usable scores data.
// A match the API has stopped mid-play: play is suspended (rain, bad light,
// curfew) but no result exists yet. The feed marks these `event_status:
// "Interrupted"` with `event_live: 0` — NOT live (nothing is being played right
// now) and NOT finished (no event_winner). They still carry the full
// `statistics` block up to the moment play stopped, so the box score is real —
// it's simply frozen until play resumes. Deliberately kept OUT of the
// Finished/Retired/Walk Over lists used by the career-record aggregates: an
// undecided match must never count toward a win/loss record.
const INTERRUPTED_STATUSES = ['Interrupted', 'Suspended'];
const isInterruptedFixture = f => INTERRUPTED_STATUSES.includes(f.event_status);
// TEN-270 C (founder 2026-09-24): a withdrawal or lucky-loser swap does NOT edit
// the fixture — api-tennis marks the old pairing `event_status: 'Cancelled'` and
// publishes the replacement under a NEW event_key. The upcoming filter below
// never read that status, so the dead pairing stayed on the board. MEASURED
// 25 Aug–24 Sep: 56 of 344 ATP main-draw singles events were Cancelled, and 55
// of them were still carded, scoreless, after their scheduled start (sampled
// matches.json every ≥2 h; e.g. N. Borges vs C. Ugo Carabelli, Chengdu, while
// F. Cina vs C. Ugo Carabelli was the match actually played). A Cancelled
// fixture is never a match that will be played, so it is never a card.
const isCancelledFixture = f => f.event_status === 'Cancelled';
// TEN-371: the same dead pairing, labelled 'Finished' instead of 'Cancelled'.
// Measured 2026-10-01: A. Molcan v A. Rinderknech (event 12166954) is 'Finished'
// with no winner, one set scored 0-0 and no statistics, while A. Molcan v
// T. Machac (12167607, 6-3 6-2) is the match actually played in that slot. Its
// finalScore would render "0-0". No winner and not one game won by anyone = no
// ball was struck, so like a Cancelled fixture it is never a card. Any game won,
// or a named winner (a retirement after 0-0), keeps it a real result.
// TEN-437: a default ("Awarded") with no winner and no game is not a result either.
const isUnplayedFinishedFixture = f => (f.event_status === 'Finished' || isAwarded(f))
  && f.event_winner !== 'First Player' && f.event_winner !== 'Second Player'
  && (!Array.isArray(f.scores) || f.scores.every(s => Number(s.score_first) === 0 && Number(s.score_second) === 0));

function buildFinalScore(fixture) {
  if (!Array.isArray(fixture.scores) || fixture.scores.length === 0) return null;
  const sorted = [...fixture.scores].sort((a, b) => Number(a.score_set) - Number(b.score_set));
  const sets = sorted.map(s => formatSetScore(s.score_first, s.score_second));
  if (sets.some(s => s === null)) return null;
  const p1Sets = sets.filter(s => s.p1 > s.p2).length;
  const p2Sets = sets.filter(s => s.p2 > s.p1).length;
  const winner = fixture.event_winner === 'First Player' ? 'p1'
    : fixture.event_winner === 'Second Player' ? 'p2' : null;
  return {
    display: sets.map(s => s.display).join(', '),
    sets: sets.map(s => ({ p1: s.p1, p2: s.p2 })),
    p1Sets,
    p2Sets,
    winner,
  };
}

// Real per-match box-score stats (distinct from EXTRA_STAT_DEFS above, which
// aggregates across many matches for a season-level view). These come from
// the same fixture's own `statistics` array, filtered to stat_period==='match'
// (the API also returns per-set rows under the same stat names, which must be
// excluded here to avoid mixing set-level and match-level numbers). Matched
// case-insensitively since the API's stat_name casing is inconsistent
// (confirmed live: '1st serve percentage' lowercase vs 'Break Points Saved'
// capitalized).
const MATCH_STAT_DEFS = [
  { type: 'Service', name: 'Aces', kind: 'count' },
  { type: 'Service', name: 'Double Faults', kind: 'count' },
  { type: 'Service', name: '1st serve percentage', kind: 'pctDirect' },
  { type: 'Service', name: '1st serve points won', kind: 'pct' },
  { type: 'Service', name: '2nd serve points won', kind: 'pct' },
  { type: 'Service', name: 'Break Points Saved', kind: 'pct' },
  { type: 'Return', name: '1st return points won', kind: 'pct' },
  { type: 'Return', name: '2nd return points won', kind: 'pct' },
  { type: 'Return', name: 'Break Points Converted', kind: 'pct' },
  { type: 'Points', name: 'Winners', kind: 'count' },
  { type: 'Points', name: 'Unforced errors', kind: 'count' },
  { type: 'Points', name: 'Total Points Won', kind: 'pct' },
  // Added for the modal Match Stats derived stats (TEN-8, 2026-08-08): the two
  // aggregate points splits back the new "Points Won" section rows and the
  // Dominance Ratio headline (return-points-won ratio); the two Games rows are
  // the hold%/return-games% components of the Serve/Return Rating sums. All four
  // are native won/total in the feed (verified live at ATP + Challenger, 100%
  // present) so they carry a real fraction, not a derived percentage.
  { type: 'Points', name: 'Service Points Won', kind: 'pct' },
  { type: 'Points', name: 'Return Points Won', kind: 'pct' },
  { type: 'Games', name: 'Service games won', kind: 'pct' },
  { type: 'Games', name: 'Return games won', kind: 'pct' },
  // Net points won (TEN-8, 2026-08-09, founder request). Native won/total pair
  // the feed carries at match AND per-set for ~65% of finished singles — clumped
  // by event (same advanced tier as Winners/Unforced Errors), so it rides the
  // identical sparse-coverage rule: real fraction (e.g. 15/18 → 83%) when the
  // tournament reports it, dash '—' when it doesn't (MSHEET_ALWAYS_SHOW). Was
  // parsed then dropped before this line was added.
  { type: 'Points', name: 'Net points won', kind: 'pct' },
];

// Shared by buildMatchStatsFromFixture() and buildTournamentProgression() —
// finds one player's raw stat row for a given stat_type/stat_name within an
// already stat_period==='match'-filtered list, matched case-insensitively
// (API casing is inconsistent — confirmed live).
function findMatchStat(matchStats, playerKey, type, name) {
  return matchStats.find(s =>
    String(s.player_key) === String(playerKey) &&
    s.stat_type === type &&
    String(s.stat_name).toLowerCase() === name.toLowerCase()
  );
}

// Extracts both players' box scores out of an already period-filtered list of
// raw `statistics` rows. Period-agnostic on purpose: the match sheet and each
// per-set sheet are the identical shape built from identical stat defs, so
// they share one extractor rather than two drifting copies.
function extractStatPairFromRows(rows, p1Key, p2Key) {
  const extractFor = playerKey => {
    const out = {};
    // Raw won/total counts behind the ratio-based (`pct`) stats, kept so the
    // UI can show the real fraction (e.g. Break Points Saved "(1/1) 100%")
    // instead of only the derived percentage. Only populated when the API
    // actually returns both stat_won and stat_total for that stat.
    const raw = {};
    for (const def of MATCH_STAT_DEFS) {
      const stat = findMatchStat(rows, playerKey, def.type, def.name);
      if (!stat) continue;
      const key = `${def.type}:${def.name}`;
      if (def.kind === 'pct') {
        out[key] = stat.stat_total > 0 ? Math.round((stat.stat_won / stat.stat_total) * 1000) / 10 : null;
        const won = parseInt(stat.stat_won, 10);
        const total = parseInt(stat.stat_total, 10);
        if (Number.isFinite(won) && Number.isFinite(total) && total > 0) {
          raw[key] = { won, total };
        }
      } else if (def.kind === 'pctDirect') {
        const n = parseFloat(stat.stat_value);
        out[key] = Number.isFinite(n) ? n : null;
      } else {
        // null when not sent — an empty / non-integer value, or the feed's
        // untracked-W/UE placeholder (nulled by sanitizeFixture). Never `|| 0`.
        out[key] = parseCount(stat.stat_value);
      }
    }
    if (Object.keys(raw).length > 0) out.raw = raw;
    return out;
  };

  const p1 = extractFor(p1Key);
  const p2 = extractFor(p2Key);
  if (Object.keys(p1).length === 0 && Object.keys(p2).length === 0) return null;
  return { p1, p2 };
}

function buildMatchStatsFromFixture(fixture, p1Key, p2Key) {
  if (!Array.isArray(fixture.statistics) || fixture.statistics.length === 0) return null;
  sanitizeFixture(fixture);   // idempotent; callers outside this file hand in raw fixtures
  const matchStats = fixture.statistics.filter(s => s.stat_period === 'match');
  if (matchStats.length === 0) return null;
  return extractStatPairFromRows(matchStats, p1Key, p2Key);
}

// Per-set box scores, from the same fixture's `statistics` array — the rows the
// match sheet deliberately drops. Confirmed live against api-tennis: alongside
// stat_period 'match' the feed emits 'set1', 'set2', ... carrying the same
// stat names (and the same stat_won/stat_total behind the ratio stats), and
// the per-set counts reconcile exactly to the match totals (verified on real
// fixtures: aces 4+3+4=11; winners 18+11=29). Two real gaps, flagged rather
// than filled: 'Points:Last 10 balls' is match-only (it has no per-set
// meaning), and a set still in progress is simply absent until the feed
// publishes it.
//
// Returns { '1': {p1,p2}, '2': {p1,p2}, ... } keyed by set number, or null when
// the feed carries no per-set rows for this match (older/lower-tier fixtures) —
// null is the signal for the UI to hide the set selector rather than invent one.
function buildSetStatsFromFixture(fixture, p1Key, p2Key) {
  if (!Array.isArray(fixture.statistics) || fixture.statistics.length === 0) return null;
  sanitizeFixture(fixture);   // idempotent; per-set placeholders are nulled per stat_period
  const bySet = new Map();
  for (const s of fixture.statistics) {
    const m = /^set\s*(\d+)$/i.exec(String(s.stat_period || '').trim());
    if (!m) continue;
    const setNo = parseInt(m[1], 10);
    if (!Number.isFinite(setNo) || setNo < 1) continue;
    if (!bySet.has(setNo)) bySet.set(setNo, []);
    bySet.get(setNo).push(s);
  }
  if (bySet.size === 0) return null;
  const out = {};
  for (const setNo of [...bySet.keys()].sort((a, b) => a - b)) {
    const pair = extractStatPairFromRows(bySet.get(setNo), p1Key, p2Key);
    if (pair) out[String(setNo)] = pair;
  }
  return Object.keys(out).length > 0 ? out : null;
}

// =================================================================
// HISTORICAL MATCH STATS — real per-match box scores for the Form-tab
// recent-form matches (not just the small set of top-level tracked
// matches). Finished matches never change, so this cache has no TTL:
// once an eventKey is fetched (success or genuine provider miss), it's
// never re-fetched.
// =================================================================
const HISTORICAL_STATS_CACHE_PATH = 'historical-match-stats.json';

function loadHistoricalStatsCache() {
  if (fs.existsSync(HISTORICAL_STATS_CACHE_PATH)) {
    const store = JSON.parse(fs.readFileSync(HISTORICAL_STATS_CACHE_PATH, 'utf8'));
    // Entries cached before the placeholder rule carry the feed's untracked-W/UE
    // 0s. The cache never refetches a finished match, so correct them here; the
    // write-back below then persists the nulls (and freeze() carries them to the
    // committed floor on its next daily refresh).
    const fixed = sanitizeMatchStatsStore(store);
    if (fixed) console.log(`historical-match-stats: ${fixed} stored sheet(s) carried the untracked W/UE placeholder (all four 0) — now null.`);
    return store;
  }
  return {};
}

async function fetchFixtureByMatchKey(matchKey) {
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&match_key=${matchKey}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!data.success) return null;
  return sanitizeFixture(data.result?.[0] || null);
}

// =================================================================
// PLAYER TOURNAMENT PROGRESSION — round-by-round stat trend for players
// in the currently active tournament(s), plus a per-round field-average
// benchmark computed across every finished match in the draw. Distinct
// from both MATCH_STAT_DEFS (one match's box score) and EXTRA_STAT_DEFS
// (season-level aggregate): this tracks ONE tournament edition's real
// per-round numbers, consumed by the Match Analysis modal's Progression
// tab for the two players in whichever match is being analyzed.
// =================================================================
const PROGRESSION_WINDOW_DAYS = 15; // longest real ATP main draw runs ~13 days (Slam R1->F), confirmed elsewhere in this file

function isFinalRoundLabel(round) { return isFinalRound(round); }

// Labels a chronologically-sorted list of distinct round strings as
// R1, R2, R3... / QF / SF / F, without assuming a fixed draw size. Walks
// from the end so it works whether this tournament ever has 5 rounds
// (ATP 250, 32-draw) or 7 rounds (Slam, 128-draw).
// The feed reports tournament_round as null or '' for team events (Davis Cup,
// BJK Cup), UTS exhibitions and some ITF draws, so never call a string method
// on it directly.
function roundText(round) { return typeof round === 'string' ? round.toLowerCase() : ''; }

function labelRounds(sortedRoundStrings) {
  const labels = new Array(sortedRoundStrings.length);
  let i = sortedRoundStrings.length - 1;
  if (i >= 0 && isFinalRoundLabel(sortedRoundStrings[i])) { labels[i] = 'F'; i--; }
  if (i >= 0 && roundText(sortedRoundStrings[i]).includes('semi')) { labels[i] = 'SF'; i--; }
  if (i >= 0 && roundText(sortedRoundStrings[i]).includes('quarter')) { labels[i] = 'QF'; i--; }
  let n = 1;
  for (let j = 0; j <= i; j++) {
    const rr = /^Round robin (\d+)$/.exec(String(sortedRoundStrings[j]));
    labels[j] = rr ? 'RR' + rr[1] : `R${n++}`;
  }
  return labels;
}

const PROGRESSION_METRIC_DEFS = [
  { key: 'firstServePct', type: 'Service', name: '1st serve percentage', kind: 'pctDirect' },
  { key: 'firstServeWonPct', type: 'Service', name: '1st serve points won', kind: 'pct' },
  { key: 'secondServeWonPct', type: 'Service', name: '2nd serve points won', kind: 'pct' },
  { key: 'winners', type: 'Points', name: 'Winners', kind: 'count' },
  { key: 'unforcedErrors', type: 'Points', name: 'Unforced errors', kind: 'count' },
  { key: 'totalPointsWonPct', type: 'Points', name: 'Total Points Won', kind: 'pct' },
];

const PROGRESSION_DERIVED_METRIC_KEYS = [
  'firstServePct', 'firstServeWonPct', 'secondServeWonPct',
  'winnersPct', 'unforcedErrorsPct', 'winnersUnforcedRatio',
  'totalPointsWonPct',
];

// Extracts the 6 derived progression metrics for one player from one
// match's already stat_period==='match'-filtered statistics list. Shared
// by the per-player round loop and the per-round field-average aggregator
// below so both use exactly the same derivation logic.
// Ruling 3 (founder 2026-10-20): the ONE place the per-player W/UE sheet counts are read. The Reports tab's metrics
// (extractProgressionMetrics → winnersPct / unforcedErrorsPct / winnersUnforcedRatio) and the W/UE export rows
// (progressionSheetMatches → winners / unforcedErrors / totalPoints) both derive from this, so they cannot drift.
// W/UE source rule (Layer #8, never mixed): api-tennis when it sends BOTH; else the reviewed @ATP_Entry OCR corpus;
// else null. totalPoints = total points PLAYED (Total Points Won's total). Raw counts only — callers derive rates.
function extractSheetCounts(matchStats, playerKey, fallbackCtx) {
  const won = (st) => { const n = parseInt(st && st.stat_won, 10); return Number.isFinite(n) ? n : null; };
  const tot = (st) => { const n = parseInt(st && st.stat_total, 10); return Number.isFinite(n) && n > 0 ? n : null; };
  const pair = (st) => (won(st) != null && tot(st) != null) ? { won: won(st), total: tot(st) } : null;
  const out = { winners: null, unforcedErrors: null, wueSource: null, totalPoints: null, servicePoints: null, returnPoints: null };
  if (!matchStats) return out;
  const w = parseCount((findMatchStat(matchStats, playerKey, 'Points', 'Winners') || {}).stat_value);
  const ue = parseCount((findMatchStat(matchStats, playerKey, 'Points', 'Unforced errors') || {}).stat_value);
  if (w != null && ue != null) { out.winners = w; out.unforcedErrors = ue; out.wueSource = 'api-tennis'; }
  else if (fallbackCtx) {
    const fb = lookupWue(fallbackCtx.tour, fallbackCtx.playerName, fallbackCtx.opponentName);
    if (fb) { out.winners = fb.winners; out.unforcedErrors = fb.unforcedErrors; out.wueSource = 'ATP_Entry_OCR'; }
  }
  out.totalPoints = tot(findMatchStat(matchStats, playerKey, 'Points', 'Total Points Won'));
  out.servicePoints = pair(findMatchStat(matchStats, playerKey, 'Points', 'Service Points Won'));
  out.returnPoints = pair(findMatchStat(matchStats, playerKey, 'Points', 'Return Points Won'));
  return out;
}

function extractProgressionMetrics(matchStats, playerKey, fallbackCtx) {
  const metrics = {};
  for (const def of PROGRESSION_METRIC_DEFS) {
    const stat = findMatchStat(matchStats, playerKey, def.type, def.name);
    if (!stat) { metrics[def.key] = null; continue; }
    if (def.kind === 'pct') {
      metrics[def.key] = stat.stat_total > 0 ? Math.round((stat.stat_won / stat.stat_total) * 1000) / 10 : null;
    } else if (def.kind === 'pctDirect') {
      const n = parseFloat(stat.stat_value);
      metrics[def.key] = Number.isFinite(n) ? n : null;
    } else {
      // null when not sent, so the OCR fallback below can engage (a placeholder 0
      // used to set wueSource 'api-tennis' and block it).
      metrics[def.key] = parseCount(stat.stat_value);
    }
  }

  // Layer #8 W/UE source priority for the Tournament Reports charts. The round
  // comparison + player progression views read winners/UE straight from the raw
  // api-tennis stat sheet, which carries NO Winners/Unforced Errors for the
  // ~20% ATP-250 gap (Estoril, Kitzbühel) — leaving those bars and their
  // field-average line empty. When (and only when) api-tennis has neither value
  // for this player, fall back to the reviewed @ATP_Entry OCR corpus, honouring
  // the same strict priority + never-mix rule as attachWue(). Flagged wueSource.
  // Ruling 3: winners / UE / source come from the ONE extraction (extractSheetCounts) the export rows read too.
  const counts = extractSheetCounts(matchStats, playerKey, fallbackCtx);
  metrics.winners = counts.winners;
  metrics.unforcedErrors = counts.unforcedErrors;
  const wueSource = counts.wueSource;

  // winnersPct / unforcedErrorsPct need total points played as the denominator.
  // That row (Total Points Won) is on every stat sheet even for fixtures missing
  // W/UE, so it is available for OCR-sourced matches too. It is a point count,
  // not a W/UE stat, so pairing it with OCR winners/UE does not mix W/UE sources.
  const totalPointsPlayed = metrics.winners != null && metrics.unforcedErrors != null ? counts.totalPoints : null;
  // Raw serve counts for the Layer #9 in-tournament serve tier's three
  // now-observable components (hold% / ace% / df%). Confirmed live on the
  // api-tennis per-match sheet: `Games:Service games won` carries a real
  // won/total pair (the serve mirror of `Games:Return games won`), and
  // `Points:Service Points Won` gives the service-point denominator that
  // turns the raw Aces / Double Faults counts into rates. We store raw
  // {won,total} / counts (not derived pcts) so the model can sum denominators
  // across the event's rounds and enforce its own min-sample — never presenting
  // a small-denominator rate as fact.
  //
  // rawWonTotal is shared with the Layer #10 in-tournament return tier, which sums
  // the return-side counts across rounds the same way — raw {won,total} rather than
  // a derived pct so the model can add denominators and enforce its own min-sample.
  const rawWonTotal = (type, name) => {
    const s = findMatchStat(matchStats, playerKey, type, name);
    if (!s) return null;
    const won = parseInt(s.stat_won, 10);
    const total = parseInt(s.stat_total, 10);
    return (Number.isFinite(won) && Number.isFinite(total) && total > 0) ? { won, total } : null;
  };
  const rawCount = (type, name) => {
    const s = findMatchStat(matchStats, playerKey, type, name);
    if (!s) return null;
    const v = parseInt(s.stat_value, 10);
    return Number.isFinite(v) ? v : null;
  };
  const svPtsRow = rawWonTotal('Points', 'Service Points Won');   // service points played = its total
  return {
    firstServePct: metrics.firstServePct,
    firstServeWonPct: metrics.firstServeWonPct,
    secondServeWonPct: metrics.secondServeWonPct,
    winnersPct: totalPointsPlayed ? Math.round((metrics.winners / totalPointsPlayed) * 1000) / 10 : null,
    unforcedErrorsPct: totalPointsPlayed ? Math.round((metrics.unforcedErrors / totalPointsPlayed) * 1000) / 10 : null,
    winnersUnforcedRatio: (metrics.unforcedErrors != null && metrics.unforcedErrors > 0 && metrics.winners != null)
      ? Math.round((metrics.winners / metrics.unforcedErrors) * 100) / 100
      : null,
    // Share of all points played that the player won — already derived from the
    // feed's own won/total, so it needs no winners/UE data (which this feed is
    // routinely missing) and is populated for every match that has a stat sheet.
    totalPointsWonPct: metrics.totalPointsWonPct,
    // Serve-side raw counts (kept so the Layer #9 in-tournament serve tier can sum
    // denominators across rounds and enforce min-sample — never a small-denominator
    // rate as fact). svHold is a native won/total; aces/dfs are counts denominated
    // by svPts (service points played) exactly as the season aPct/dfPct baselines are.
    svHold: rawWonTotal('Games', 'Service games won'),   // Games / Service games won (hold%)
    aces: rawCount('Service', 'Aces'),                   // Service / Aces (count)
    dfs: rawCount('Service', 'Double Faults'),           // Service / Double Faults (count)
    svPts: svPtsRow ? svPtsRow.total : null,             // Points / Service Points Won -> service points played (ace%/df% denominator)
    // return-side raw counts (kept so the Layer #10 return tier can sum denominators
    // across rounds and enforce min-sample — never present a small-denominator rate as fact)
    ret1: rawWonTotal('Return', '1st return points won'),      // Return / 1st return points won
    ret2: rawWonTotal('Return', '2nd return points won'),      // Return / 2nd return points won
    retGames: rawWonTotal('Games', 'Return games won'),        // Games  / Return games won (break%)
    bpConv: rawWonTotal('Return', 'Break Points Converted'),   // Return / Break Points Converted (BP conv%)
    bpSaved: rawWonTotal('Service', 'Break Points Saved'),     // Service / Break Points Saved (founder 2026-11-20: the Draw player box)
    // Provenance of the winners/UE-derived metrics: 'api-tennis', 'ATP_Entry_OCR',
    // or null (neither source had W/UE — those three metrics stay null).
    wueSource,
  };
}

function average(nums) {
  const real = nums.filter(n => n != null && Number.isFinite(n));
  if (real.length === 0) return null;
  return Math.round((real.reduce((a, b) => a + b, 0) / real.length) * 100) / 100;
}

// The bulk get_fixtures endpoint hard-caps any single query at a 7-day date
// range — an over-wide range returns the error STRING "Maximum date range for
// odds is 7 days." as `result` (not an array). PROGRESSION_WINDOW_DAYS is
// deliberately wider (a ~2-week main draw), so fetch the window in <=7-day
// chunks and merge, deduped by event_key. Memoized per (start,stop) so the
// several per-tournament progression builds in one run share one set of calls.
// Returns null only if EVERY chunk failed (so the caller can bail); an empty
// array means "queried fine, no fixtures".
const _progressionFixturesCache = new Map();
const PROGRESSION_CHUNK_RETRY_MS = process.env.PROGRESSION_CHUNK_RETRY_MS ? JSON.parse(process.env.PROGRESSION_CHUNK_RETRY_MS) : [0, 5000, 15000];   // first try + two retries per failed 7-day chunk (env override: tests)
// Founder ruling 2026-10-21 (A4). The first progression chunk failed "fetch failed (cause: EPIPE write EPIPE)" in every
// run once the cause was logged: it is the first api-tennis request after ~9 min of synchronous work (career-history
// shards), and fetch hands it a pooled keep-alive socket the far end has already closed. The retry recovered every time;
// this removes the dependence on it — the progression requests go out on a NEW connection pool (a fresh undici Agent,
// the same class as Node's global dispatcher; Node ships undici but does not export it). If the global dispatcher is not
// reachable the requests fall back to plain fetch, and the retry still covers them.
function freshDispatcher() {
  const G = globalThis[Symbol.for('undici.globalDispatcher.1')];
  try { return G && typeof G.constructor === 'function' ? new G.constructor() : undefined; } catch (e) { return undefined; }
}
async function fetchProgressionFixtures(windowStart, today) {
  const dateStr = d => d.toISOString().split('T')[0];
  const cacheKey = `${dateStr(windowStart)}|${dateStr(today)}`;
  if (_progressionFixturesCache.has(cacheKey)) return _progressionFixturesCache.get(cacheKey);
  const CHUNK_MS = 7 * 86400000; // API hard limit: 7-day max range per call
  const byKey = new Map();
  let anySuccess = false;
  // Founder ruling 2026-10-20 (item 5): a chunk that fails must never be published as if the window were complete —
  // on 20 Oct the 05..12 Oct chunk "fetch failed" and Shanghai published 15 of its 95 matches as a full draw. Each
  // chunk is retried twice (5 s, 15 s); a chunk that still fails is recorded on the result as `failedRanges`, and
  // buildTournamentProgression marks every tournament built from that fetch `partial` (shown on screen).
  const failedRanges = [];
  const fresh = freshDispatcher();
  console.log(`Progression fixtures: ${fresh ? 'fresh connection pool' : 'shared connection pool (no fresh dispatcher available)'}`);
  for (let s = new Date(windowStart); s < today; s = new Date(s.getTime() + CHUNK_MS + 86400000)) {
    const e = new Date(Math.min(s.getTime() + CHUNK_MS, today.getTime()));
    const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=${dateStr(s)}&date_stop=${dateStr(e)}&event_type_key=265`;
    let ok = false, why = null;
    for (const waitMs of PROGRESSION_CHUNK_RETRY_MS) {
      if (waitMs) await new Promise(r => setTimeout(r, waitMs));
      try {
        const res = await fetch(url, fresh ? { dispatcher: fresh } : undefined);
        const data = await res.json();
        if (Array.isArray(data.result)) {
          sanitizeFixtures(data.result);
          anySuccess = true; ok = true;
          for (const f of data.result) if (f && f.event_key != null) byKey.set(f.event_key, f);
          break;
        }
        why = 'returned non-array: ' + JSON.stringify(data.result).slice(0, 80);
        console.error(`Progression fixtures ${dateStr(s)}..${dateStr(e)} returned non-array:`, JSON.stringify(data.result).slice(0, 80));
      } catch (err) {
        // undici reports every network-level failure as the bare "fetch failed"; the real error (ECONNRESET,
        // UND_ERR_SOCKET "other side closed", ETIMEDOUT, …) is on err.cause. 65 straight runs logged only the
        // bare message (19–20 Oct) and the identical request succeeds off the runner, so print the cause.
        const c = err.cause;
        why = 'failed: ' + err.message + (c ? ` (cause: ${[c.code, c.message].filter(Boolean).join(' ')})` : '');
        console.error(`Progression fixtures ${dateStr(s)}..${dateStr(e)} ${why}`);
      }
    }
    if (!ok) failedRanges.push({ from: dateStr(s), to: dateStr(e), reason: why });
  }
  if (fresh) fresh.close().catch(() => {});
  const merged = anySuccess ? [...byKey.values()] : null;
  if (merged) merged.failedRanges = failedRanges;
  _progressionFixturesCache.set(cacheKey, merged);
  return merged;
}

// City-vs-brand tournament aliases. The api-tennis feed labels events by their
// HOST CITY (`tournament_name` = "Montreal" / "Toronto"), while the odds feed —
// and therefore our canonical, merged board — labels them by the sponsor /
// championship BRAND ("ATP Canadian Open"). One shared source of truth, consumed
// BOTH by the match-merge canon pass (city -> canonical, below) and the
// tournament-progression join (canonical -> the feed city names to match
// fixtures on, and the display key to store the report under). Without this the
// progression fetch substring-matches "Canadian Open" against a feed that only
// ever says "Montreal", finds nothing, and the event silently has no report even
// while its matches are finishing. Extend when a new city-vs-brand pair appears.
const TOUR_CITY_TO_CANONICAL = {
  'Montreal': 'ATP Canadian Open',
  'Toronto': 'ATP Canadian Open', // National Bank Open alternates cities year to year
};
// Feed city name(s) for a canonical brand tour ([] for ordinary events, whose
// feed name already equals their bare tour name).
const tourFeedCities = (canonicalTour) =>
  Object.keys(TOUR_CITY_TO_CANONICAL).filter(city => TOUR_CITY_TO_CANONICAL[city] === canonicalTour);

// TEN-130. api-tennis serves a Grand Slam's QUALIFYING draw under the SAME
// tournament_key as the main draw, labels it with the qualifying bracket's own
// "Semi-finals"/"Final"/"Quarter-finals" — reads as a main-draw round — and
// (unlike ATP 250/500 qualifying) leaves event_qualification === 'False', so the
// primary flag filter misses it entirely. Those best-of-three rows then sort
// BEFORE the main draw by date and steal the report's leading round slots: the
// US Open's real Round of 128 ("1/64-finals") gets pushed off R128 onto R32,
// and eliminated qualifiers (e.g. Blanch) surface as phantom R128 "winners".
// Reuse the exact Slam set-count discriminator the career path (fetchAllTier* /
// deriveSlamBoxes, TEN-89) already trusts: a completed Slam MAIN draw is
// best-of-five, so a decided winner who took <3 sets — and it isn't a
// retirement/walkover — is a best-of-three qualifying match mislabelled with a
// main-draw round. '1/N-finals' rounds are the feed's own unambiguous main-draw
// certifier and are never treated as qualifying here.
function isSlamQualifyingLeak(f) {
  const { display: cname } = canonicalTournament(f.tournament_name);
  if (!cname || !GRAND_SLAM_NAMES.has(cname)) return false;
  if (/1\/\d+\s*-?\s*finals?/i.test(f.tournament_round || '')) return false; // certified main draw
  if (f.event_status === 'Retired' || f.event_status === 'Walk Over' || isAwarded(f)) return false;
  const sc = String(f.event_final_result || '').split('-').map(s => parseInt(s.trim(), 10));
  const winnerSets = (sc.length === 2 && sc.every(Number.isFinite)) ? Math.max(sc[0], sc[1]) : NaN;
  return Number.isFinite(winnerSets) && winnerSets < 3;
}

// W/UE tournament sheet (founder brief 2026-10-20) — one row per completed main-draw
// fixture, in order of play, carrying the RAW per-player counts the sheet needs:
// winners, unforced errors, total points played, and the service/return points
// won/total pairs the Dominance Ratio is computed from. Raw counts, never derived
// pcts, so the client computes W/P, UE/P, W/UE and DR from the published numbers.
// Additive to the progression entry: unlike `players[].rounds` it keeps a completed
// fixture with NO stat sheet (its stats publish as null → the sheet's dash), and it
// stamps the feed's Retired / Walk Over status so those rows are flagged. W/UE
// follow extractProgressionMetrics' source rule exactly (api-tennis, else the
// reviewed @ATP_Entry OCR corpus, never mixed) and carry the same wueSource.
// The feed's own round text → the round's name ("ATP Almaty - 1/16-finals" → R32). 1/N-finals is the round with 2N
// players. Anything else (round-robin, unknown text) → null: shown as a dash, never guessed from position or date.
function feedRoundCode(round) {
  const r = String(round || '').toLowerCase();
  const m = r.match(/1\/(\d+)-finals?/);
  if (m) return `R${Number(m[1]) * 2}`;
  if (/semi[-\s]?finals?/.test(r)) return 'SF';
  if (/quarter[-\s]?finals?/.test(r)) return 'QF';
  if (/(^|[^a-z])final$/.test(r.trim()) || /- final$/.test(r.trim())) return 'F';
  return null;
}

// Per-set games [[p1, p2], …] from the feed's own `scores` (null when it sent none). Never derived from the result line.
function feedSetScores(f) {
  if (!Array.isArray(f && f.scores) || !f.scores.length) return null;
  const sets = [...f.scores].sort((a, b) => Number(a.score_set) - Number(b.score_set))
    .map(x => [parseInt(x.score_first, 10), parseInt(x.score_second, 10)]);
  return sets.every(([a, b]) => Number.isFinite(a) && Number.isFinite(b)) ? sets : null;
}

// Draw view: a fixture's two sides as {name, playerKey}, plus where/when it stands — for the qualifying results and the
// day's scheduled matches the bracket shows. Placement on the bracket is by the players' own draw slots, client-side.
function drawFixtureRow(f) {
  return {
    eventKey: f.event_key != null ? String(f.event_key) : null,
    roundText: f.tournament_round || null,
    date: f.event_date || null, time: f.event_time || null,
    status: f.event_status === 'Retired' ? 'retired' : f.event_status === 'Walk Over' ? 'walkover'
      : (f.event_winner === 'First Player' || f.event_winner === 'Second Player') ? 'finished' : f.event_live === '1' ? 'live' : 'scheduled',
    winner: f.event_winner === 'First Player' ? 1 : f.event_winner === 'Second Player' ? 2 : null,
    p1: { name: f.event_first_player || null, playerKey: f.first_player_key != null ? String(f.first_player_key) : null },
    p2: { name: f.event_second_player || null, playerKey: f.second_player_key != null ? String(f.second_player_key) : null },
    score: feedSetScores(f),
  };
}

function progressionSheetMatches(played, roundLabelByName) {
  // Ruling 3: the same extraction the Reports metrics read (extractSheetCounts) — one derivation, no drift.
  const side = (f, matchStats, key, name, oppName) => ({ name, playerKey: key != null ? String(key) : null,
    ...extractSheetCounts(matchStats, key, { tour: f.tournament_name, playerName: name, opponentName: oppName }) });
  return [...played]
    .sort((a, b) => {
      const ka = `${a.event_date || ''} ${a.event_time || ''}`, kb = `${b.event_date || ''} ${b.event_time || ''}`;
      if (ka !== kb) return ka < kb ? -1 : 1;
      return Number(a.event_key) - Number(b.event_key);
    })
    .map(f => {
      const ms = Array.isArray(f.statistics) ? f.statistics.filter(s => s.stat_period === 'match') : [];
      const stats = ms.length ? ms : null;
      return {
        eventKey: f.event_key != null ? String(f.event_key) : null,
        round: roundLabelByName[f.tournament_round] || f.tournament_round,
        // Ruling 6 (founder 2026-10-20): the ACTUAL round, read from the feed's own round text — never from position.
        roundCode: feedRoundCode(f.tournament_round),
        hasStats: !!stats,
        // Draw view (founder ruling 2026-10-20 item 2): the set score as the feed sent it, p1/p2 games per set.
        score: feedSetScores(f),
        date: f.event_date || null,
        time: f.event_time || null,
        status: f.event_status === 'Retired' ? 'retired' : f.event_status === 'Walk Over' ? 'walkover' : 'finished',
        winner: f.event_winner === 'First Player' ? 1 : 2,
        p1: side(f, stats, f.first_player_key, f.event_first_player, f.event_second_player),
        p2: side(f, stats, f.second_player_key, f.event_second_player, f.event_first_player),
      };
    });
}

// Draw events still listed in draws.json whose event has left the board (founder 2026-11-15: "even the completed draws
// are back to the first round"). The progression used to be built only for events on matches.json (~4 days), so a
// finished event's draw lost every result while build-draws.py kept the draw for 14 days after its end. Each one is
// rebuilt every run from its own week (qualifying from start − 9 days, as build-draws.py fetches it, to end + 1 day),
// from the same fixtures fetch. No age limit here: draws.json decides. build-draws.py moves an event to
// draws-archive.json (with these results) only once they are complete, so an event stays listed — and rebuilt —
// until its results are archived. Pure; `today` a Date.
function drawResultEvents(draws, activeTourNames, today) {
  const day = 86400000, iso = d => d.toISOString().slice(0, 10);
  const onBoard = new Set();
  for (const t of activeTourNames || []) {
    onBoard.add(String(t).replace(/^ATP\s+/, '').trim());
    for (const c of tourFeedCities(t)) onBoard.add(c);
  }
  const out = [];
  for (const t of Object.values((draws && draws.tournaments) || {})) {
    if (!t || !t.startDate || !t.endDate || !t.main || t.main.status !== 'posted') continue;
    const city = t.feedCity || t.city;
    if (!city || onBoard.has(city)) continue;
    const start = new Date(t.startDate + 'T00:00:00Z'), end = new Date(t.endDate + 'T00:00:00Z');
    if (start.getTime() > today.getTime()) continue;   // not started: nothing to show
    const to = new Date(Math.min(end.getTime() + day, today.getTime()));
    out.push({ city, tourName: 'ATP ' + city, from: iso(new Date(start.getTime() - 9 * day)), to: iso(to) });
  }
  return out.sort((a, b) => a.city.localeCompare(b.city));
}

// The season finals (ATP Finals, Next Gen Finals) send their group matches with NO tournament_round (seen 17–20 Nov
// 2026: every Turin group match round-less), so the progression dropped the whole event. Each group match is the n-th
// group match of BOTH its players (a group plays one match per player per matchday), so it is labelled "Round robin n"
// from the players' own earlier group matches — a real ordinal, never a guessed knockout round. In place, on round-less
// finished or scheduled fixtures of a "Finals" event only.
function labelRoundRobin(fixtures, matchNames) {
  const rr = fixtures.filter(f => f.tournament_name && /finals/i.test(f.tournament_name)
    && matchNames.some(nm => f.tournament_name.includes(nm))
    && !(typeof f.tournament_round === 'string' && f.tournament_round.trim()) && f.first_player_key && f.second_player_key)
    .sort((a, b) => String(a.event_date || '').localeCompare(String(b.event_date || '')));   // a group plays one match per player per day
  const seen = {};
  for (const f of rr) {
    const n = Math.max(seen[f.first_player_key] || 0, seen[f.second_player_key] || 0) + 1;
    seen[f.first_player_key] = seen[f.second_player_key] = n;
    f.tournament_round = 'Round robin ' + n;
  }
  return rr.length;
}

const ARCHIVE_RESULT_DAYS = 35;

// The season finals window (Turin to 2030): 8–30 November of the current season, from the 8th until the year ends,
// unless the event is on the board this run (then `tournaments` carries it). Null otherwise.
function seasonFinalsEvent(activeTourNames, today) {
  const y = today.getUTCFullYear(), from = `${y}-11-08`, iso = today.toISOString().slice(0, 10);
  if (iso < from) return null;
  if ((activeTourNames || []).some(t => /Finals\s*-\s*Turin/i.test(String(t)))) return null;
  return { city: 'Turin', tourName: 'ATP Finals - Turin', from, to: iso < `${y}-11-30` ? iso : `${y}-11-30` };
}

// win (optional): { from, to } ISO days — build from this window only (a draw event that left the board); fetchFrom
// (optional Date): the start of the ONE shared fetch, so every event of a run reads the same fixtures call.
async function buildTournamentProgression(tourName, win, fetchFrom) {
  const bareName = tourName.replace(/^ATP\s+/, '').trim();
  // Names to match the feed's `tournament_name` against: for a sponsor-brand
  // event the feed uses the host city (Montreal/Toronto), never the brand; for
  // every other event the bare tour name already equals the feed name.
  const feedCities = tourFeedCities(tourName);
  const matchNames = feedCities.length ? feedCities : [bareName];
  const today = new Date();
  const isoDay = d => d.toISOString().slice(0, 10);
  const windowStart = new Date(today.getTime() - PROGRESSION_WINDOW_DAYS * 86400000);
  const from = win && win.from ? win.from : isoDay(windowStart), to = win && win.to ? win.to : isoDay(today);
  const fetchStart = fetchFrom && fetchFrom < windowStart ? fetchFrom : windowStart;

  const fetched = await fetchProgressionFixtures(fetchStart, today);
  if (!fetched) return null;
  // Same rows as before for an event on the board (its 15-day window); a wider shared fetch is cut back to this window,
  // and a failed chunk marks this event partial only when it overlaps the window.
  // Only when the fetch reaches past this event's window (a finished draw, or the shared wider fetch); otherwise the
  // fetch IS the window and the rows are passed through untouched, exactly as before.
  const narrow = !!win || fetchStart < windowStart;
  const fixtures = narrow ? fetched.filter(f => !f.event_date || (f.event_date >= from && f.event_date <= to)) : fetched;
  if (narrow && fetched.failedRanges) fixtures.failedRanges = fetched.failedRanges.filter(r => r.to >= from && r.from <= to);

  labelRoundRobin(fixtures, matchNames);
  const played = fixtures.filter(f =>
    f.tournament_name && matchNames.some(nm => f.tournament_name.includes(nm)) &&
    // A round-less fixture cannot sit anywhere on the ladder; keeping it would
    // add a phantom leading round and shift every real label by one.
    typeof f.tournament_round === 'string' && f.tournament_round.trim() !== '' &&
    f.event_qualification !== 'True' &&
    // Slam qualifying the 'True' flag misses (TEN-130) — see isSlamQualifyingLeak.
    !isSlamQualifyingLeak(f) &&
    (f.event_winner === 'First Player' || f.event_winner === 'Second Player')
  );
  if (played.length === 0) return null;

  const roundOrder = [...new Set(played.map(f => f.tournament_round))]
    .map(round => ({ round, minDate: played.filter(f => f.tournament_round === round).reduce((min, f) => f.event_date < min ? f.event_date : min, '9999-99-99') }))
    .sort((a, b) => a.minDate < b.minDate ? -1 : a.minDate > b.minDate ? 1 : 0)
    .map(r => r.round);
  const roundLabels = labelRounds(roundOrder);
  const roundLabelByName = {};
  roundOrder.forEach((round, i) => { roundLabelByName[round] = roundLabels[i]; });

  // Group each player's matches by player_key, tracking whether they've lost.
  const byPlayer = {}; // playerKey -> { name, matches: [...], eliminated: bool }
  for (const f of played) {
    const p1Key = f.first_player_key, p2Key = f.second_player_key;
    const p1Won = f.event_winner === 'First Player';
    for (const [key, name, won] of [[p1Key, f.event_first_player, p1Won], [p2Key, f.event_second_player, !p1Won]]) {
      if (!byPlayer[key]) byPlayer[key] = { name, matches: [], eliminated: false };
      byPlayer[key].matches.push({ fixture: f, won, opponent: key === p1Key ? f.event_second_player : f.event_first_player });
      if (!won && !/^Round robin /.test(String(f.tournament_round))) byPlayer[key].eliminated = true;
    }
  }

  const players = [];
  for (const [playerKey, info] of Object.entries(byPlayer)) {
    // Include eliminated players too — the Match Analysis modal's Progression
    // tab needs both match participants even if one already lost.
    const sortedMatches = [...info.matches].sort((a, b) => a.fixture.event_date < b.fixture.event_date ? -1 : 1);
    const rounds = [];
    for (const { fixture, opponent } of sortedMatches) {
      if (!Array.isArray(fixture.statistics) || fixture.statistics.length === 0) continue;
      const matchStats = fixture.statistics.filter(s => s.stat_period === 'match');
      if (matchStats.length === 0) continue;
      const metrics = extractProgressionMetrics(matchStats, playerKey, {
        tour: fixture.tournament_name, playerName: info.name, opponentName: opponent,
      });
      rounds.push({
        round: roundLabelByName[fixture.tournament_round] || fixture.tournament_round,
        opponent,
        resultDisplay: fixture.event_final_result || null,
        metrics,
      });
    }
    if (rounds.length > 0) players.push({ name: info.name, playerKey, eliminated: info.eliminated, rounds });
  }
  if (players.length === 0) return null;

  // Field average: for every round, average the 6 derived metrics across
  // BOTH players of every finished fixture at that round (real full-draw
  // aggregate — `played` already contains every finished match, not just
  // still-alive players, so no extra fetching is needed).
  const fieldAverageMetrics = {};
  for (const key of PROGRESSION_DERIVED_METRIC_KEYS) fieldAverageMetrics[key] = [];
  const fieldSampleSize = [];
  for (const round of roundOrder) {
    const roundFixtures = played.filter(f => f.tournament_round === round);
    const perMetricValues = {};
    for (const key of PROGRESSION_DERIVED_METRIC_KEYS) perMetricValues[key] = [];
    let sampleCount = 0;
    for (const f of roundFixtures) {
      if (!Array.isArray(f.statistics) || f.statistics.length === 0) continue;
      const matchStats = f.statistics.filter(s => s.stat_period === 'match');
      if (matchStats.length === 0) continue;
      for (const key of [f.first_player_key, f.second_player_key]) {
        const isFirst = key === f.first_player_key;
        const m = extractProgressionMetrics(matchStats, key, {
          tour: f.tournament_name,
          playerName: isFirst ? f.event_first_player : f.event_second_player,
          opponentName: isFirst ? f.event_second_player : f.event_first_player,
        });
        for (const metricKey of PROGRESSION_DERIVED_METRIC_KEYS) perMetricValues[metricKey].push(m[metricKey]);
        sampleCount++;
      }
    }
    for (const key of PROGRESSION_DERIVED_METRIC_KEYS) fieldAverageMetrics[key].push(average(perMetricValues[key]));
    fieldSampleSize.push(sampleCount);
  }

  // The feed name the matched fixtures actually carry (e.g. "Montreal") — this is
  // the host-city string the dashboard's Tournaments catalog gates the report on,
  // so the caller stores brand-aliased events under it instead of the brand name.
  const feedNameCounts = {};
  for (const f of played) feedNameCounts[f.tournament_name] = (feedNameCounts[f.tournament_name] || 0) + 1;
  const feedName = Object.keys(feedNameCounts).sort((a, b) => feedNameCounts[b] - feedNameCounts[a])[0] || bareName;

  // the event's api-tennis tournament key (the most common one on its matches): how-it-plays keys a finished draw by it
  // once its board cards have expired (draw-matches.json keeps 16 days; Basel / Vienna lost their stats after that)
  const tkCounts = {};
  for (const f of played) if (f.tournament_key != null) tkCounts[f.tournament_key] = (tkCounts[f.tournament_key] || 0) + 1;
  const tournamentKey = Object.keys(tkCounts).sort((a, b) => tkCounts[b] - tkCounts[a])[0] || null;
  const out = {
    feedName,
    tournamentKey,
    rounds: roundLabels,
    players,
    fieldAverage: { rounds: roundLabels, metrics: fieldAverageMetrics, sampleSize: fieldSampleSize },
    matches: progressionSheetMatches(played, roundLabelByName),
    // Draw view (item 2): this event's qualifying results and today's not-yet-finished fixtures (both draws), from the
    // SAME fetch. Additive — nothing above changes.
    qualifying: fixtures.filter(f => f.tournament_name && matchNames.some(nm => f.tournament_name.includes(nm))
      && f.event_qualification === 'True' && (f.event_winner === 'First Player' || f.event_winner === 'Second Player')).map(drawFixtureRow),
    scheduled: fixtures.filter(f => f.tournament_name && matchNames.some(nm => f.tournament_name.includes(nm))
      && !(f.event_winner === 'First Player' || f.event_winner === 'Second Player') && !isCancelledFixture(f)
      && f.first_player_key && f.second_player_key).map(drawFixtureRow),
  };
  // Item 5: a fetch with a failed chunk is published as PARTIAL, never as complete. Which tournament the missing days
  // belonged to cannot be known from the data that did arrive, so every tournament built from that fetch is marked.
  if (fixtures.failedRanges && fixtures.failedRanges.length) out.partial = { failedRanges: fixtures.failedRanges };
  return out;
}

// Task 4: api-tennis' get_odds carries real per-book Home/Away prices for BOTH
// finished matches (prices survive after the match ends, unlike the-odds-api
// which drops completed events) and upcoming ones — so completed cards can show
// odds like upcoming cards, and upcoming cards keep odds even when the-odds-api
// has no active tennis market. Home = event_first_player (= match.p1), Away =
// event_second_player (= match.p2). We pick a reference bookmaker for the
// headline `odds` and the highest price per side for `bestOdds`, mirroring the
// odds-event shape so the dashboard renders them identically.
// ─────────────────── TEN-225 item I(1) — BULK-BY-DATE get_odds ──────────────
// Founder 2026-09-19: "Poll get_odds bulk-by-date on a fixed cadence, detect
// when a price has actually changed, and publish the change."
//
// WHAT THIS REPLACES. get_odds was called once PER MATCH (`match_key=`). On a
// board of ~84 fixtures that is 84 HTTP calls every pipeline run, for data the
// vendor hands over for a whole day in ONE call. MEASURED 2026-09-19:
// `date_start=date_stop=<today>` returned 113 fixtures with every book in 6.9 s
// and 599 KB. So the bulk shape is ~28x fewer calls for strictly more data.
//
// WHY THAT MATTERS BEYOND TIDINESS: it is what makes a tighter cadence free. At
// one call per match, raising the cadence multiplies 84 calls; at one call per
// date it multiplies 3.
//
// CADENCE, and why not faster. api-tennis refresh their books "at least every
// 30 minutes" (vendor-confirmed). Polling faster than their refresh cannot
// surface a price they have not taken, so the useful floor is set by THEIR
// clock, not ours. At a 15-minute poll the worst case is their 30-minute
// refresh plus our 15-minute gap; halving our gap again to 7 minutes buys ~7
// minutes on a path whose DEPLOY leg alone costs ~26 minutes median. That is
// why this rides the existing ~10-15 min pipeline tick rather than getting a
// faster schedule of its own: below ~15 minutes the publish path, not the feed,
// is the binding constraint.
//
// CACHED PER RUN, keyed by date. Every fixture on a given day is answered from
// one payload, so two fixtures on the same date cannot disagree about what the
// feed said at that instant — which is also what makes one `seenAt` honest for
// all of them.
const _atOddsByDate = new Map();

async function fetchApiTennisOddsForDate(dateStr) {
  if (_atOddsByDate.has(dateStr)) return _atOddsByDate.get(dateStr);
  let entry;
  try {
    const url = `${API_TENNIS_BASE}?method=get_odds&APIkey=${API_TENNIS_KEY}`
              + `&date_start=${dateStr}&date_stop=${dateStr}`;
    // Taken BEFORE the await — ruling N. When we asked, not when it landed.
    const fetchedAt = new Date().toISOString();
    const data = await (await fetch(url)).json();
    entry = { result: (data && data.result) || null, fetchedAt, error: null };
  } catch (e) {
    // A failed day is recorded as an ERROR, never as an empty result. An empty
    // result would read as "no book priced anything that day" and would quietly
    // dash a whole date — the false-zero this issue has paid for repeatedly.
    // The caller falls back to the per-match call on this, so a bad bulk day
    // costs calls, never prices.
    entry = { result: null, fetchedAt: null, error: e.message };
    console.error('bulk get_odds failed for', dateStr, '-', e.message);
  }
  _atOddsByDate.set(dateStr, entry);
  return entry;
}

async function fetchApiTennisMatchOdds(eventKey, eventDate) {
  try {
    // Bulk when we know the fixture's date, per-match otherwise. The per-match
    // fallback is KEPT rather than removed: a caller with no date must still get
    // its odds, and silently returning null there would drop prices off real
    // cards to save a request.
    if (eventDate) {
      const bulk = await fetchApiTennisOddsForDate(String(eventDate).slice(0, 10));
      if (bulk.result) {
        // A date that returned successfully but does not carry this fixture is a
        // real "no odds", not a reason to spend a second call.
        return _shapeApiTennisOdds(bulk.result[String(eventKey)], bulk.fetchedAt, eventKey);
      }
    }
    const url = `${API_TENNIS_BASE}?method=get_odds&APIkey=${API_TENNIS_KEY}&match_key=${eventKey}`;
    // TEN-225 ruling N (founder 2026-09-18T22:58Z, re-approved 23:50Z): stamp the
    // api-tennis book payload with OUR fetch instant.
    //
    // WHY IT IS LOAD-BEARING, not bookkeeping. api-tennis carries NO timestamp on
    // any price — vendor-confirmed 2026-09-18 ("no timestamps on any price"). So a
    // price taken from this payload reaches a card with no clock at all, and under
    // ruling B's any-book ladder that is now MOST of the board. Ruling A asks the
    // header to report the OLDEST price shown; without this stamp the header can
    // only bound the dated minority and would read optimistically — the exact
    // defect class ruling A exists to close.
    //
    // Taken BEFORE the await, so it is when we asked, not when the response
    // happened to land. A slow response must not make the price look fresher
    // than it is; erring earlier can only overstate age, never understate it.
    const fetchedAt = new Date().toISOString();
    const data = await (await fetch(url)).json();
    return _shapeApiTennisOdds(data && data.result && data.result[eventKey],
                               fetchedAt, eventKey);
  } catch (e) {
    console.error('Finished-match odds fetch failed for', eventKey, '-', e.message);
    return null;
  }
}

// The ONE shaping rule, shared by the bulk and per-match paths. Extracted rather
// than duplicated: two copies of "what counts as a usable pair" is exactly how
// the bulk path would quietly start accepting something the per-match path
// rejects, and every guard below (both-legs, >0, same-book) is load-bearing.
function _shapeApiTennisOdds(entry, fetchedAt, eventKey) {
    const ha = entry && entry['Home/Away'];
    if (!ha || !ha.Home || !ha.Away) return null;
    const books = Object.keys(ha.Home).filter(b => ha.Away[b] != null);
    if (!books.length) return null;
    const prefer = ['bet365', 'Pncl', 'Betfair', 'Unibet', 'WilliamHill', 'Marathon'];
    const ref = prefer.find(b => books.includes(b)) || books[0];
    const p1 = parseFloat(ha.Home[ref]);
    const p2 = parseFloat(ha.Away[ref]);
    if (!(p1 > 0) || !(p2 > 0)) return null;
    // bestOdds mirrors the upcoming-match shape: { price, bookmaker } per side,
    // the single highest price on offer across the books (best value for a bettor).
    const bestSide = side => {
      let bestBook = null, bestPrice = 0;
      for (const b of books) { const v = parseFloat(ha[side][b]); if (v > bestPrice) { bestPrice = v; bestBook = b; } }
      return bestBook ? { price: bestPrice, bookmaker: bestBook } : null;
    };
    // TEN-198 (founder ruling 2026-09-13) — the api-tennis bet365 OPEN fallback.
    // `ref` above COLLAPSES the book list to one headline line, which is why a bet365
    // price this feed was carrying could sit on the wire every 15 minutes and never be
    // kept: on the fixture that opened this issue (Zverev-Shelton) bet365 appeared in
    // 1 of 34 polls, so the collapsed line read 'Pncl' on every run but one. Return the
    // raw bet365 pair ALONGSIDE the collapsed line so the OPEN block can pin it
    // write-once. api-tennis carries no timestamp of its own, so the only instant we
    // can honestly attach is OUR observation — the same first-sighting anchor the
    // 2026-09-11 ruling already uses. Named exactly as the feed names it, matched
    // case-insensitively because the key casing is the vendor's to change.
    const b365 = books.find(b => String(b).toLowerCase() === 'bet365');
    let bet365 = null;
    if (b365) {
      const b1 = parseFloat(ha.Home[b365]), b2 = parseFloat(ha.Away[b365]);
      // Both legs or nothing — one side from bet365 and one from elsewhere would be
      // exactly the cross-book artefact TEN-124 removed.
      if (b1 > 0 && b2 > 0) bet365 = { p1: b1, p2: b2, seenAt: new Date().toISOString() };
    }
    // ───────────────────────────── TEN-225 ruling 4a (founder, 2026-09-18) ──
    // "A fixture whose current book has an Open but no Now, while another book
    //  has both, switches ENTIRELY to that book, using ITS OWN FIRST TICK as
    //  Open. Skatov/Samrej is the live example (Open from bet365-via-api-tennis,
    //  Sbo prices it 1.40/2.61)."
    //
    // THE TAKEOVER CANNOT FIRE TODAY, AND THE REASON IS THIS FUNCTION. Measured
    // on the deployed board 2026-09-18: `odds_card_state` holds exactly three
    // sources — Kibl/sports411 (rank 1), bet365 via oddspapi (rank 2), bet365
    // via api-tennis (rank 3). Sbo is not in it and never has been. get_odds
    // hands this function the FULL per-book map and it collapses that to one
    // headline (`ref`), one best-price-PER-SIDE merge (`bestOdds`) and bet365.
    // Every other book's pair is dropped on the floor here — so no first
    // sighting of Sbo has ever been recorded anywhere, and "its own first tick"
    // does not exist for the selection pass to switch to.
    //
    // The raw pairs are therefore returned: every book quoting BOTH sides, named
    // exactly as the vendor names it. BOTH LEGS OR NOTHING per book — one side
    // from Sbo beside one from elsewhere is the cross-book artefact TEN-124
    // removed, and it is also precisely why `bestOdds` (a per-side merge) can
    // never serve as a book's Open.
    //
    // This is a CAPTURE, not a display change; nothing renders it yet. It has to
    // start regardless of when the rest lands, because a first sighting not
    // taken is not recoverable — the api-tennis odds payload carries no history.
    const allBooks = {};
    for (const bk of books) {
      const v1 = parseFloat(ha.Home[bk]), v2 = parseFloat(ha.Away[bk]);
      if (v1 > 0 && v2 > 0) allBooks[bk] = { p1: v1, p2: v2 };
    }
    return {
      // `seenAt` is OUR observation instant, never the book's — api-tennis
      // publishes no book clock. Named `seenAt` to match the pin convention
      // already used by m.bookOpens, so a reader cannot mistake it for an `at`.
      odds: { p1, p2, bookmaker: ref, seenAt: fetchedAt },
      bestOdds: { p1: bestSide('Home'), p2: bestSide('Away'), seenAt: fetchedAt },
      bet365,
      allBooks,
      seenAt: fetchedAt,
    };
}

// The card's tournament label. With a round, api-tennis's own "ATP <Name> - <Round>"
// segment; without one (team events), the feed name — which for team events already
// carries the tour ("ATP Laver Cup", "ATP Davis Cup - World Group II"), so it is
// prefixed only when it does not (TEN-273: the subheader read "ATP ATP Laver Cup").
function tourLabelOf(fixture) {
  if (fixture.tournament_round) return fixture.tournament_round.split(' - ')[0].trim();
  // A6 (founder brief 2026-10-20): api-tennis files a whole event under one name that can carry a vendor suffix —
  // Lyon 2026 is "Lyon (France) - Qualification" (key 14763) for its MAIN draw too. Its rounds say "ATP Lyon - …", so
  // a fixture whose round is still null (a freshly created next-round fixture) fell back to the raw name and split the
  // event ("ATP Lyon (France) - Qualification" → a duplicate Reports tournament). Strip that suffix + "(Country)".
  const name = String(fixture.tournament_name || '').trim().replace(/\s+-\s+Qualification$/i, '').replace(/\s*\([^()]*\)$/, '');
  return /^ATP\s/i.test(name) ? name : `ATP ${name}`;
}

async function buildPastMatchObject(fixture, surfaceMap, venueMap) {
  const surface = fixtureSurface(fixture, surfaceMap) || 'hard';
  // Task 6: the same builder also handles suspended matches. Everything about
  // them is identical to a completed match (real stats, real per-set score, real
  // odds) EXCEPT that there's no result — so the score goes on `partialScore`
  // and `finalScore` stays null. That split is load-bearing: `finalScore` is what
  // every "this match is decided" code path keys off (winner tick, Past tab,
  // point-by-point, career records), and none of those may fire without a result.
  const interrupted = isInterruptedFixture(fixture);
  // Same real, already-provided-by-the-API string format used by h2hRoundLabel()
  // client-side ("ATP <Name> - <Round>") — take the tournament-name segment.
  const tour = tourLabelOf(fixture);

  const p1Key = fixture.first_player_key;
  const p2Key = fixture.second_player_key;

  const match = {
    id: `past-${fixture.event_key}`,
    day: computeDay(fixture.event_date),
    date: fixture.event_date,
    time: fixture.event_time || null,
    p1: fixture.event_first_player,
    p2: fixture.event_second_player,
    p1PhotoUrl: fixture.event_first_player_logo || null,
    p2PhotoUrl: fixture.event_second_player_logo || null,
    tour,
    tourBadge: 'ATP', // event_type_key=265 = ATP Singles only, same filter used everywhere else
    surface,
    style: 'TBD',
    value: null,
    // Default null; populated below from api-tennis get_odds (Task 4 — finished
    // matches keep their pre-match markets, so completed cards show odds too).
    odds: { p1: null, p2: null, bookmaker: null },
    bestOdds: { p1: null, p2: null },
    tournamentRound: fixture.tournament_round,
    qualifying: fixture.event_qualification === 'True',   // founder ruling 2026-10-18 (phase 2): carried to every capture
    // the board's own qualifying label (founder 2026-10-31): the flag, or the ATP sheet (board-qualifying.js); the round
    // only where the bracket depth is known, else null (the card reads "Qualifying"). `qualifying` above stays the raw
    // feed flag the captures carry.
    ...boardQualFields(fixture),
    p1Key,
    p2Key,
    h2h: null,
    p1SurfaceWinRate: null,
    p2SurfaceWinRate: null,
    p1Rank: null,
    p2Rank: null,
    p1RecentForm: null,
    p2RecentForm: null,
    p1RecentFormMatches: null,
    p2RecentFormMatches: null,
    p1SeasonSurface: null,
    p2SeasonSurface: null,
    p1Yearly: null,
    p2Yearly: null,
    p1TournamentHistory: null,
    p2TournamentHistory: null,
    extraStats: null,
    venue: null,
    courtSpeed: null,
    // Default null; populated below via fetchMatchWeather, which falls back to
    // Open-Meteo's historical archive (ERA5) for past match dates outside the
    // forecast window (Task 3 — completed matches show the real weather on the
    // day they were played, flagged `historical`).
    weather: null,
    live: false,
    liveStatus: interrupted ? fixture.event_status : null,
    liveScore: null,
    liveGameScore: null,
    liveServer: null,
    interrupted,
    // Score at the moment play stopped, same shape/format as finalScore (so the
    // card and modal render it identically) but with winner forced null — the
    // feed leaves event_winner unset for a suspended match and we never infer one.
    partialScore: interrupted ? (sc => sc && { ...sc, winner: null })(buildFinalScore(fixture)) : null,
    finalScore: interrupted ? null : buildFinalScore(fixture),
    // Terminal-but-not-normally-scored markers, stamped from the feed's
    // event_status so the render side (which otherwise can't see event_status)
    // can show a truthful "Retired"/"Walkover" chip. A retirement carries a
    // partial finalScore, but the founder's call (TEN-8) is to drop the
    // now-valueless partial games and show only the chip. A walkover has no
    // scoreline at all, so this flag is what keeps it from rendering "Underway".
    retired: fixture.event_status === 'Retired',
    walkover: fixture.event_status === 'Walk Over',
    // TEN-437 (founder 2026-10-14, card e8999545): a default — api-tennis "Awarded" — is decided; the card says so.
    ...(isAwarded(fixture) ? { defaulted: true } : {}),
    matchStats: buildMatchStatsFromFixture(fixture, p1Key, p2Key),
    setStats: buildSetStatsFromFixture(fixture, p1Key, p2Key),
  };

  // Layer #8 Winners/Unforced-Errors: resolve the per-match source with the
  // founder's strict priority (api-tennis primary; @ATP_Entry OCR fallback for
  // the ATP-250 gap; never mixed), flagging `matchStats.wueSource` + each
  // player's `wue.source`. No-op for matches with no stat sheet.
  attachWue(match.matchStats, match.tour, match.p1, match.p2);

  const { hintKey, venue, courtSpeed } = venueAndCourtSpeedFor(fixture.tournament_name, (surfaceMap ? fixtureSurface(fixture, surfaceMap) : null));
  match.venue = venue;
  match.courtSpeed = courtSpeed;
  // Defect brief 2026-10-24 item 4: the event's own api-tennis key, so a page reads the event (event-hold.json events[key])
  // and never another event that shares its city name (Lyon clay 2024 vs Lyon indoor hard 2026).
  match.tournamentKey = fixture.tournament_key != null ? String(fixture.tournament_key) : null;

  // Task 3 — real weather on the day the match was played (historical archive
  // fallback lives inside fetchMatchWeather). Task 4 — pre-match odds recovered
  // from api-tennis get_odds so completed cards show odds like upcoming ones.
  // TEN-304: the hour is looked up at the real start instant — event_time is the Europe/Berlin
  // wall clock (DST-aware), never UTC. No time → no weather (never a guessed noon).
  const pastMatchDateTime = weatherStartIso(fixture.event_date, fixture.event_time);
  const [pastWeather, pastOdds] = await Promise.all([
    venueMap && pastMatchDateTime ? fetchMatchWeather(tour, pastMatchDateTime, venueMap) : Promise.resolve(null),
    // event_date engages the BULK path: every fixture on this date is answered
    // from one cached payload instead of one call each.
    fetchApiTennisMatchOdds(fixture.event_key, fixture.event_date),
  ]);
  match.weather = pastWeather;
  if (pastOdds) {
    match.odds = pastOdds.odds;
    match.bestOdds = pastOdds.bestOdds;
    // TEN-198 — transient carrier for the OPEN block below; stripped before write.
    if (pastOdds.bet365) match.apiTennisBet365 = pastOdds.bet365;
    // TEN-225 ruling 4a — transient carrier for the per-book first sighting; stripped
    // before write, exactly like apiTennisBet365. pinBookOpens() is PRE-MATCH ONLY, so
    // on this (completed) path the carrier is rejected there rather than filtered here:
    // one guard, in one place, for the same reason the vendor open has one.
    if (pastOdds.allBooks) match.apiTennisBooks = pastOdds.allBooks;
  }

  const h2hData = await fetchH2H(p1Key, p2Key);
  if (h2hData) {
    const h2hRows = h2hExcludeOwn(h2hData.headToHead, fixture.event_key);
    match.h2h = summarizeH2H(h2hRows, p1Key);
    match.h2h.matches = buildH2HMatchList(h2hRows, p1Key, surfaceMap);
  }
  // Recent form is a per-player stat (each player's own last-N results) and is
  // wholly independent of the odds feed and of H2H. It must populate whenever we
  // have player keys — even when the two have never met or the H2H call errored.
  // It used to live inside the `if (h2hData)` block above, so any card whose H2H
  // fetch came back empty rendered blank form bars despite carrying valid keys.
  const [p1Form, p2Form] = await Promise.all([
    buildRecentFormForMatch(p1Key, surfaceMap),
    buildRecentFormForMatch(p2Key, surfaceMap),
  ]);
  match.p1RecentForm = p1Form.pct;
  match.p2RecentForm = p2Form.pct;
  match.p1RecentFormMatches = p1Form.matches;
  match.p2RecentFormMatches = p2Form.matches;
  match.p1RecentFormWalkovers = p1Form.walkovers;
  match.p2RecentFormWalkovers = p2Form.walkovers;

  const [p1Stats, p2Stats] = await Promise.all([
    fetchPlayerStats(p1Key),
    fetchPlayerStats(p2Key),
  ]);
  match.p1SurfaceWinRate = surfaceWinRate(p1Stats, surface);
  match.p2SurfaceWinRate = surfaceWinRate(p2Stats, surface);
  match.p1Rank = atpRankByKey.get(String(p1Key)) ?? null; // TEN-133: live get_standings place
  match.p2Rank = atpRankByKey.get(String(p2Key)) ?? null; // TEN-133: live get_standings place

  const currentYear = new Date().getFullYear();
  const [p1CurrentFixtures, p2CurrentFixtures] = await Promise.all([
    fetchPlayerFixturesForYear(p1Key, currentYear),
    fetchPlayerFixturesForYear(p2Key, currentYear),
  ]);
  // All-tier fixtures (ATP + Challenger + ITF, ~5 seasons) — memoized, so one
  // fetch per player is shared by the yearly table AND the season-surface block
  // below (no extra API calls). p1CurrentFixtures stays fetched above for the
  // extra-stats reuse further down.
  const p1AllTierFix = await fetchRecentSinglesFixtures(p1Key);
  const p2AllTierFix = await fetchRecentSinglesFixtures(p2Key);

  // Year-by-year record: all-tier (ATP + Challenger + ITF) for the seasons the
  // fetch covers (currentYear-5..now); ATP-only provider aggregates (flagged)
  // for earlier seasons where no all-tier match data exists.
  match.p1Yearly = buildAllTierYearly(p1AllTierFix, p1Key, p1Stats, currentYear, surfaceMap);
  match.p2Yearly = buildAllTierYearly(p2AllTierFix, p2Key, p2Stats, currentYear, surfaceMap);

  // All-tier current-season surface record (ATP vs Challenger&ITF) with each
  // surface's match list, for the Overview season-surface tier filter + click
  // drill-down. Same memoized fetch, filtered to the current season.
  match.p1SeasonSurface = seasonSurfaceByTier(p1AllTierFix, p1Key, currentYear, surfaceMap);
  match.p2SeasonSurface = seasonSurfaceByTier(p2AllTierFix, p2Key, currentYear, surfaceMap);

  match.extraStats = await buildExtraStats(p1Key, p2Key, surface, surfaceMap, p1CurrentFixtures, p2CurrentFixtures, match.courtSpeed ? match.courtSpeed.category : null);

  if (hintKey) {
    const [p1TournMatches, p2TournMatches] = await Promise.all([
      fetchPlayerTournamentMatches(p1Key, hintKey),
      fetchPlayerTournamentMatches(p2Key, hintKey),
    ]);
    match.p1TournamentHistory = buildTournamentHistory(p1TournMatches, p1Key);
    match.p2TournamentHistory = buildTournamentHistory(p2TournMatches, p2Key);
  }

  return match;
}

// =================================================================
// UPCOMING fixture-only matches — scheduled matches that exist in
// API-Tennis get_fixtures but have NO betting-odds event yet (a bookmaker
// hasn't opened markets). Since The Odds API was retired (founder 2026-10-16)
// every upcoming card is built here. This forward-looking sibling of
// buildPastMatchObject() surfaces them the moment they're in the fixtures
// feed (odds stay null → the UI renders them "coming soon", same as any
// odds-driven match with no markets yet, see buildMatchObject). No
// finalScore/matchStats since the match hasn't been played.
// =================================================================
// B8 (founder brief 2026-10-20): since The Odds API was retired (2026-10-16) the fixture path is the ONLY card
// builder, and it skipped every in-play fixture (`event_live === '1'`) — so a match vanished from matches.json
// for as long as it was being played (measured 20 Oct 13:4xZ: 3 of 3 live ATP main-draw matches absent, 0 of 45
// cards live). The old odds-driven builder was what carded live matches; this restores that, on the fixture.
// Stateless half of the upcoming filter: a fixture that may be carded as not-yet-decided (scheduled OR in play).
function boardQualFields(fixture) {
  const q = BoardQualifying.classify(fixture, boardQualIndex());
  return { boardQualifying: q.qualifying, qualifyingRound: q.round, qualifyingBasis: q.basis };
}
function isCardableFixture(f) {
  if (RECORD_STATUSES.includes(f.event_status)) return false;   // TEN-437: "Awarded" is decided, never upcoming
  if (isCancelledFixture(f)) return false;
  // An interrupted match is built by the completed-match builder (partial score + stats), never here.
  if (isInterruptedFixture(f)) return false;
  // Founder 2026-10-31: qualifying is SHOWN, never hidden — the `event_qualification === 'True'` skip is removed.
  if (f.event_winner === 'First Player' || f.event_winner === 'Second Player') return false;
  // A not-yet-assigned player (TBD / awaiting-qualifier slot) has no key, so no enrichment can run.
  if (!f.first_player_key || !f.second_player_key) return false;
  return true;
}
// Live state for a fixture-built card (p1 = the fixture's first player). Guard A (TEN-107, founder 2026-09-03), as in
// buildMatchObject: a terminal status beats a lagging event_live flag, so a decided match never strands as LIVE.
// Ruling 4 (founder 2026-10-20): the in-play gap (B8) must never return silently. From the SAME fixture fetch the
// cards were built from: which ATP main-draw singles api-tennis reports in play, and how many live cards the board got.
// Not ok = api-tennis shows ≥1 match in play and the board has 0 live cards (tools/check-live-cards.mjs fails the run).
function liveCardCheck(fixtures, matches) {
  // Founder 2026-11-01: qualifying is carded (2026-10-31), so a qualifier in play counts here too.
  const apiLive = (fixtures || []).filter(f => f.event_live === '1' && !RECORD_STATUSES.includes(f.event_status)
    && !isCancelledFixture(f) && !isInterruptedFixture(f))
    .map(f => ({ eventKey: String(f.event_key), players: `${f.event_first_player} v ${f.event_second_player}`, status: f.event_status, tournament: f.tournament_name }));
  const cardsLive = (matches || []).filter(m => m.live).length;
  return { apiLive, apiLiveCount: apiLive.length, cardsLive, ok: !(apiLive.length > 0 && cardsLive === 0) };
}

function fixtureLiveState(fixture) {
  const live = fixture.event_live === '1' && !RECORD_STATUSES.includes(fixture.event_status);
  return {
    live,
    liveStatus: live ? fixture.event_status : null,
    liveScore: live && Array.isArray(fixture.scores)
      ? fixture.scores.map(sc => ({ set: Number(sc.score_set), p1: Number(sc.score_first), p2: Number(sc.score_second) }))
      : null,
    liveGameScore: live ? (fixture.event_game_result || null) : null,
    liveServer: live ? (fixture.event_serve === 'First Player' ? 'p1' : fixture.event_serve === 'Second Player' ? 'p2' : null) : null,
  };
}

async function buildUpcomingMatchObject(fixture, surfaceMap, venueMap) {
  const surface = fixtureSurface(fixture, surfaceMap) || 'hard';
  const tour = tourLabelOf(fixture);

  const p1Key = fixture.first_player_key;
  const p2Key = fixture.second_player_key;

  // Combine event_date + event_time so computeDay() gets a real datetime.
  // Passing date-only would land a not-yet-played match at 00:00, which
  // computeDay classifies as 'past' (matchDate < now) for today's fixtures.
  const commence = apiTennisCommence(fixture.event_date, fixture.event_time);

  const match = {
    id: `upcoming-${fixture.event_key}`,
    day: computeDay(commence),
    date: fixture.event_date,
    time: fixture.event_time || null,
    p1: fixture.event_first_player,
    p2: fixture.event_second_player,
    tour,
    tourBadge: 'ATP', // event_type_key=265 = ATP Singles only
    surface,
    style: 'TBD',
    value: null,
    // No betting markets exist yet for this fixture — same null shape a
    // no-market odds event produces, which the UI already handles.
    odds: { p1: null, p2: null, bookmaker: null },
    bestOdds: { p1: null, p2: null },
    tournamentRound: fixture.tournament_round,
    qualifying: fixture.event_qualification === 'True',   // founder ruling 2026-10-18 (phase 2): carried to every capture
    // the board's own qualifying label (founder 2026-10-31): the flag, or the ATP sheet (board-qualifying.js); the round
    // only where the bracket depth is known, else null (the card reads "Qualifying"). `qualifying` above stays the raw
    // feed flag the captures carry.
    ...boardQualFields(fixture),
    p1Key,
    p2Key,
    h2h: null,
    p1SurfaceWinRate: null,
    p2SurfaceWinRate: null,
    p1Rank: null,
    p2Rank: null,
    p1RecentForm: null,
    p2RecentForm: null,
    p1RecentFormMatches: null,
    p2RecentFormMatches: null,
    p1SeasonSurface: null,
    p2SeasonSurface: null,
    p1Yearly: null,
    p2Yearly: null,
    p1TournamentHistory: null,
    p2TournamentHistory: null,
    extraStats: null,
    matchStats: null,
    setStats: null,
    venue: null,
    courtSpeed: null,
    weather: null,
    ...fixtureLiveState(fixture),   // B8: an in-play fixture is carded live, not dropped
    p1PhotoUrl: fixture.event_first_player_logo || null,
    p2PhotoUrl: fixture.event_second_player_logo || null,
  };

  // Weather is forward-looking here (unlike past matches), so it's fetched.
  // TEN-304: `commence` is a zoneless Berlin wall clock — look the weather up at the real instant.
  const weatherStart = weatherStartIso(fixture.event_date, fixture.event_time);
  match.weather = weatherStart ? await fetchMatchWeather(tour, weatherStart, venueMap) : null;

  // Odds from api-tennis get_odds — a fixture-only card has no the-odds-api
  // event, but api-tennis usually already carries a pre-match Home/Away market.
  // Keeps odds visible even when the-odds-api has no active tennis sport.
  const upOdds = await fetchApiTennisMatchOdds(fixture.event_key, fixture.event_date);
  if (upOdds) {
    match.odds = upOdds.odds;
    match.bestOdds = upOdds.bestOdds;
    // TEN-198 — transient carrier for the OPEN block below; stripped before write.
    if (upOdds.bet365) match.apiTennisBet365 = upOdds.bet365;
    // TEN-225 ruling 4a — transient carrier for the per-book first sighting.
    if (upOdds.allBooks) match.apiTennisBooks = upOdds.allBooks;
  }

  const { hintKey, venue, courtSpeed } = venueAndCourtSpeedFor(fixture.tournament_name, (surfaceMap ? fixtureSurface(fixture, surfaceMap) : null));
  match.venue = venue;
  match.courtSpeed = courtSpeed;
  // Defect brief 2026-10-24 item 4: the event's own api-tennis key, so a page reads the event (event-hold.json events[key])
  // and never another event that shares its city name (Lyon clay 2024 vs Lyon indoor hard 2026).
  match.tournamentKey = fixture.tournament_key != null ? String(fixture.tournament_key) : null;

  const h2hData = await fetchH2H(p1Key, p2Key);
  if (h2hData) {
    const h2hRows = h2hExcludeOwn(h2hData.headToHead, fixture.event_key);
    match.h2h = summarizeH2H(h2hRows, p1Key);
    match.h2h.matches = buildH2HMatchList(h2hRows, p1Key, surfaceMap);
  }
  // Recent form is a per-player stat (each player's own last-N results) and is
  // wholly independent of the odds feed and of H2H. It must populate whenever we
  // have player keys — even when the two have never met or the H2H call errored.
  // It used to live inside the `if (h2hData)` block above, so any card whose H2H
  // fetch came back empty rendered blank form bars despite carrying valid keys.
  const [p1Form, p2Form] = await Promise.all([
    buildRecentFormForMatch(p1Key, surfaceMap),
    buildRecentFormForMatch(p2Key, surfaceMap),
  ]);
  match.p1RecentForm = p1Form.pct;
  match.p2RecentForm = p2Form.pct;
  match.p1RecentFormMatches = p1Form.matches;
  match.p2RecentFormMatches = p2Form.matches;
  match.p1RecentFormWalkovers = p1Form.walkovers;
  match.p2RecentFormWalkovers = p2Form.walkovers;

  const [p1Stats, p2Stats] = await Promise.all([
    fetchPlayerStats(p1Key),
    fetchPlayerStats(p2Key),
  ]);
  match.p1SurfaceWinRate = surfaceWinRate(p1Stats, surface);
  match.p2SurfaceWinRate = surfaceWinRate(p2Stats, surface);
  match.p1Rank = atpRankByKey.get(String(p1Key)) ?? null; // TEN-133: live get_standings place
  match.p2Rank = atpRankByKey.get(String(p2Key)) ?? null; // TEN-133: live get_standings place

  const currentYear = new Date().getFullYear();
  const [p1CurrentFixtures, p2CurrentFixtures] = await Promise.all([
    fetchPlayerFixturesForYear(p1Key, currentYear),
    fetchPlayerFixturesForYear(p2Key, currentYear),
  ]);
  // All-tier fixtures (ATP + Challenger + ITF, ~5 seasons) — memoized, so one
  // fetch per player is shared by the yearly table AND the season-surface block
  // below (no extra API calls). p1CurrentFixtures stays fetched above for the
  // extra-stats reuse further down.
  const p1AllTierFix = await fetchRecentSinglesFixtures(p1Key);
  const p2AllTierFix = await fetchRecentSinglesFixtures(p2Key);

  // Year-by-year record: all-tier (ATP + Challenger + ITF) for the seasons the
  // fetch covers (currentYear-5..now); ATP-only provider aggregates (flagged)
  // for earlier seasons where no all-tier match data exists.
  match.p1Yearly = buildAllTierYearly(p1AllTierFix, p1Key, p1Stats, currentYear, surfaceMap);
  match.p2Yearly = buildAllTierYearly(p2AllTierFix, p2Key, p2Stats, currentYear, surfaceMap);

  // All-tier current-season surface record (ATP vs Challenger&ITF) with each
  // surface's match list, for the Overview season-surface tier filter + click
  // drill-down. Same memoized fetch, filtered to the current season.
  match.p1SeasonSurface = seasonSurfaceByTier(p1AllTierFix, p1Key, currentYear, surfaceMap);
  match.p2SeasonSurface = seasonSurfaceByTier(p2AllTierFix, p2Key, currentYear, surfaceMap);

  match.extraStats = await buildExtraStats(p1Key, p2Key, surface, surfaceMap, p1CurrentFixtures, p2CurrentFixtures, match.courtSpeed ? match.courtSpeed.category : null);

  if (hintKey) {
    const [p1TournMatches, p2TournMatches] = await Promise.all([
      fetchPlayerTournamentMatches(p1Key, hintKey),
      fetchPlayerTournamentMatches(p2Key, hintKey),
    ]);
    match.p1TournamentHistory = buildTournamentHistory(p1TournMatches, p1Key);
    match.p2TournamentHistory = buildTournamentHistory(p2TournMatches, p2Key);
  }

  return match;
}

// =================================================================
// PLAYER PROFILES — a player-shaped (not match-shaped) view of the same
// real data already fetched for matches.json, built for the dedicated
// Player Profile page. Built once per pipeline run, for every player who
// appears in at least one match in this run's matches.json — same scope
// the rest of the app already uses (there is no standalone full-ATP-tour
// player roster endpoint at this API tier, confirmed).
//
// SCOPE, confirmed honestly rather than fabricated:
// - Ranking points, handedness/plays, and turned-pro year have no real
//   data source at this API tier (get_standings is schema-documented but
//   returns empty; no other endpoint carries these) — omitted entirely,
//   never guessed.
// - Player DNA has six axes to match the reference design's shape, but
//   only Serve/Return/Baseline/Clutch are backed by real per-match stats.
//   Net play and Movement have no real data source for the full tour at
//   this tier (confirmed against API-Tennis, Sportradar, Matchstat.com,
//   and open charted datasets) — both are always null here and rendered
//   client-side as an explicit "N/A" state, never a fabricated number.
// =================================================================
const DNA_AXES = ['serve', 'return', 'baseline', 'clutch']; // movement/netPlay excluded — no real values to average
const RAW_STAT_KEYS = [
  'Service:Aces', 'Service:Double Faults', 'Service:1st Serve Points Won',
  'Service:2nd Serve Points Won', 'Service:Break Points Saved',
  'Return:Break Points Converted', 'Points:Winners', 'Points:Unforced Errors',
  'Points:Service Points Won', 'Points:Return Points Won',
  // Mirrors EXTRA_STAT_DEFS — a key missing here still renders on the profile
  // card, just with no "Tour avg" next to it, unlike every neighbouring row.
  'Points:Total Points Won',
];

function clampPct(x) {
  return Math.max(0, Math.min(100, x));
}

// Fixed linear-bound normalization: maps a real stat value from [lo, hi]
// onto a 0-100 scale, clamped at the edges. Returns null (not 0) when the
// underlying stat itself is unavailable — never a fabricated score.
function scale(v, lo, hi) {
  if (v === null || v === undefined) return null;
  return clampPct(((v - lo) / (hi - lo)) * 100);
}

// Averages whichever of the given [value, lo, hi] triples have real
// (non-null) data; returns null only if every input is unavailable.
function blendScale(parts) {
  const scaled = parts.map(([v, lo, hi]) => scale(v, lo, hi)).filter(v => v !== null);
  if (scaled.length === 0) return null;
  return Math.round(scaled.reduce((a, b) => a + b, 0) / scaled.length);
}

function meanOf(values) {
  const nums = values.filter(v => v !== null && v !== undefined && !Number.isNaN(v));
  if (nums.length === 0) return null;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
}

// Maps real per-match aggregate stats (aggregateStatsFromFixtures output)
// to the reference design's 0-100 "Player DNA" percentile axes. Bounds are
// fixed, hand-set from realistic ATP tour ranges — consistent with the
// reference design's own disclaimer that these are "BSP model estimates":
// every input is a real, fetched stat, only the 0-100 scaling is modeled.
//   Serve   = blend of 1st-serve-won% [55-85], 2nd-serve-won% [35-60], aces/match [2-18]
//   Return  = blend of return-points-won% [25-45], break-points-converted% [25-55]
//   Baseline = blend of winners/match [10-35] and inverted unforced-errors/match [10-35]
//   Clutch  = blend of break-points-saved% [50-75], break-points-converted% [25-55]
//   Movement / Net play = always null (no real data source, rendered as N/A)
function computeDnaScores(aggStats) {
  const s = aggStats?.stats || null;
  if (!s) return { serve: null, return: null, baseline: null, movement: null, netPlay: null, clutch: null };

  const winnersScore = scale(s['Points:Winners'], 10, 35);
  const ueScore = scale(s['Points:Unforced Errors'], 10, 35);
  const baselineParts = [winnersScore, ueScore === null ? null : 100 - ueScore].filter(v => v !== null);
  const baseline = baselineParts.length
    ? Math.round(baselineParts.reduce((a, b) => a + b, 0) / baselineParts.length)
    : null;

  return {
    serve: blendScale([
      [s['Service:1st Serve Points Won'], 55, 85],
      [s['Service:2nd Serve Points Won'], 35, 60],
      [s['Service:Aces'], 2, 18],
    ]),
    return: blendScale([
      [s['Points:Return Points Won'], 25, 45],
      [s['Return:Break Points Converted'], 25, 55],
    ]),
    baseline,
    movement: null,
    netPlay: null,
    clutch: blendScale([
      [s['Service:Break Points Saved'], 50, 75],
      [s['Return:Break Points Converted'], 25, 55],
    ]),
  };
}

// Career (all-seasons) singles record for one surface — same singles-only,
// blank-vs-zero handling as surfaceWinRate(), but also exposes raw won/lost
// counts for the surface-performance cards' "267-62" style display.
function surfaceRecord(playerStats, surface) {
  const wonKey = `${surface}_won`;
  const lostKey = `${surface}_lost`;
  let won = 0, lost = 0;
  for (const season of playerStats?.stats || []) {
    if (season.type !== 'singles') continue;
    won += parseInt(season[wonKey], 10) || 0;
    lost += parseInt(season[lostKey], 10) || 0;
  }
  const total = won + lost;
  return { won, lost, winRate: total > 0 ? Math.round((won / total) * 1000) / 10 : null };
}

// Recent-form list for a single player, built from their own real fixtures
// across every tour tier (ATP + Challenger + ITF, see fetchRecentSinglesFixtures).
// This is the SINGLE source of truth for recent form everywhere: player
// profiles call it directly, and every match's Form tab reaches it through
// buildRecentFormForMatch(). get_H2H isn't used here because a standalone
// profile has no natural "opponent" to pair against; the wide fetch carries no
// event_type_key, so tour-tier scoping and the decided-match / qualifying-round
// filters are all applied client-side below.
// Per-set games for a recent-form row, oriented to the tracked player (`p`)
// rather than to the fixture's first player, so both Form columns read left to
// right as "my games vs theirs" regardless of which slot the player occupied.
// event_final_result only carries SETS won ("2 - 1"), so the set-by-set line the
// Form tab draws has to come from the fixture's own `scores` array — which the
// wide recent-form fetch already returns, so this costs no extra API call.
// Tiebreaks arrive encoded as "<games>.<tiebreakPoints>" (see formatSetScore);
// both sides' tiebreak points are kept here, since the Form tab superscripts
// each player's own. Returns null (never a partial line) when a fixture has no
// usable scores — walkovers have none at all.
function formSetsFromFixture(fixture, isFirst) {
  if (!Array.isArray(fixture.scores) || fixture.scores.length === 0) return null;
  const sorted = [...fixture.scores].sort((a, b) => Number(a.score_set) - Number(b.score_set));
  const sets = sorted.map(s => {
    const mine = isFirst ? s.score_first : s.score_second;
    const theirs = isFirst ? s.score_second : s.score_first;
    const [pG, pTb] = String(mine ?? '').split('.');
    const [oG, oTb] = String(theirs ?? '').split('.');
    // TEN-244: reject a MISSING games number instead of letting it become 0.
    // `Number('')` is 0 and `Number.isFinite(0)` is true, so a one-sided null or
    // an absent key used to survive this guard and ship a fabricated 6-0. That
    // was tolerable while these sets only drew the Form tab; it is not now that
    // they are a games total the Lines tab computes a rate from. The standing
    // rule is that a missing figure is a dash, never a zero.
    if (!/^\d+$/.test(String(pG ?? '').trim()) || !/^\d+$/.test(String(oG ?? '').trim())) return null;
    const p = Number(pG), o = Number(oG);
    if (!Number.isFinite(p) || !Number.isFinite(o)) return null;
    const set = { p, o };
    if (pTb !== undefined) set.pTb = Number(pTb);
    if (oTb !== undefined) set.oTb = Number(oTb);
    return set;
  });
  if (sets.some(s => s === null)) return null;
  // A 0-0 "set" is never a real set — it's what the feed carries for a match
  // that was never played (a walkover reports one 0-0 set and no final result)
  // or for the unplayed remainder of a retirement. Dropping them stops the Form
  // tab drawing a 0-0 scoreline for a match nobody hit a ball in; a walkover is
  // then left with no set list at all and shows only its w/o marker.
  const played = sets.filter(s => !(s.p === 0 && s.o === 0));
  return played.length ? played : null;
}

function recentFormFromFixtures(fixtures, playerKey, surfaceMap) {
  // Singles across every tour tier (Atp/Challenger/Itf "... Singles"), never
  // doubles. The wide recent-form fetch carries no event_type_key, so this is
  // where tour-tier scoping happens. Decided matches only.
  //
  // Qualifying-round matches ARE included here and count toward the form % —
  // founder ruling 2026-08-03 (TEN-8, "include_and_count"): a player who comes
  // THROUGH qualifying (e.g. Popyrin beating Kokkinakis to reach Montreal) was
  // otherwise left showing only his older main-draw form, which reads as stale.
  // Each row is tagged `qualifying` so the Form tab can mark it 'Q'. As of the
  // 2026-08-04 ruling, the archive-record surfaces (Record-by-season table, its
  // drill-down rows, current-season surface record) ALSO include qualifying so
  // they match Flashscore; provider-aggregate stats (career/surface win %) and
  // Tennis-Abstract career splits stay on their own sources and are unaffected.
  const isSingles = isCountedSinglesFixture;   // TEN-444: juniors out, by event type
  // TEN-313 (N2, founder ruling 2026-09-28, "as the ATP rules and the ATP website do"): a
  // walkover — given or received — is not a match played, so it never becomes a form row.
  // A given one was reaching the Form tab's W-L as a loss (Alcaraz's last 10 carried
  // Barcelona 2026), a received one as a win, and the card's form % with them. Same
  // fingerprint as every other record builder (isWalkover); a retirement is a match and stays.
  // Founder 2026-10-22: a walkover is still LISTED — in `walkovers`, its own array, never in `matches` (every form
  // count, the card's %, Key factors and the model's fatigue/inactivity read `matches`). The Form list merges it back.
  const decided = (fixtures || [])
    .filter(f => isSingles(f) && RECORD_STATUSES.includes(f.event_status))
    .filter(f => f.event_winner === 'First Player' || f.event_winner === 'Second Player')   // TEN-437 review: no winner = no form row (as every other history builder)
    .slice()
    .sort((a, b) => new Date(b.event_date) - new Date(a.event_date));
  const clean = decided.filter(f => !isWalkover(f));
  const toRow = f => {
    const isFirst = String(f.first_player_key) === String(playerKey);
    const opponent = isFirst ? f.event_second_player : f.event_first_player;
    const opponentKey = isFirst ? f.second_player_key : f.first_player_key;
    const won = isFirst ? f.event_winner === 'First Player' : f.event_winner === 'Second Player';
    let result = f.event_final_result;
    if (!isFirst && result && result.includes('-')) {
      const parts = result.split('-').map(s => s.trim());
      if (parts.length === 2) result = `${parts[1]} - ${parts[0]}`;
    }
    return {
      opponent, opponentKey,
      date: f.event_date,
      tournament: f.tournament_name,
      round: f.tournament_round,
      surface: fixtureSurface(f, surfaceMap) || null,
      result, won,
      sets: formSetsFromFixture(f, isFirst),
      retired: f.event_status === 'Retired',
      walkover: f.event_status === 'Walk Over',
      ...(isAwarded(f) ? { defaulted: true } : {}),   // TEN-437: a default is a played match, never read as a w/o
      qualifying: f.event_qualification === 'True',
      // Tour tier for the recent-form name restyle (TEN-104). event_type_type is
      // the only reliable tier source (the tournament name alone can't tell an
      // ATP 250 from a same-city Challenger). ITF events name their grade in the
      // tournament name ("M15 Cancun") rather than the tour type, so fall back to
      // the M/W-grade prefix; anything else at non-ATP tier is a Challenger.
      tier: /atp/i.test(f.event_type_type || '') ? 'atp'
        : (/^\s*[MW]\d{2}\b/.test(f.tournament_name || '') ? 'itf' : 'challenger'),
      eventKey: f.event_key,
    };
  };
  const matches = clean.map(toRow);
  const walkovers = decided.filter(isWalkover).map(toRow);

  const pct = matches.length ? Math.round((matches.filter(m => m.won).length / matches.length) * 1000) / 10 : null;
  return { pct, matches, walkovers };
}
// The walkovers a capped `matches` list spans: on or after its oldest row (all of them when the list is empty, which
// only happens for a player with no played match in the window).
function walkoversWithin(walkovers, matches) {
  const oldest = (matches || []).reduce((d, m) => (!d || String(m.date) < d ? String(m.date) : d), '');
  return (walkovers || []).filter(w => !oldest || String(w.date) >= oldest);
}

// Per-match recent form for the Match Analysis modal. Uses the SAME broad
// all-tier source as the profile's recentForm (ATP + Challenger + ITF, see
// fetchRecentSinglesFixtures) so lower-ranked players who play mostly
// Challenger/ITF still get real recent form — this is the single source of
// truth for recent form across the whole dashboard.
//
// Two DIFFERENT windows, and the split is load-bearing:
//
//  * RECENT_FORM_PCT_WINDOW — what "form" MEANS. The form score, the hero
//    W–L and the pills are all "how is he playing right now", so they stay on
//    the last 10 and must not drift when the row cap moves. This is the number
//    on the match card (m.p1RecentForm), so changing it changes the product.
//  * RECENT_FORM_ROW_CAP — how many rows the Form tab can LIST. Rows are cheap
//    (246 B each) and cost no API call: fetchRecentSinglesFixtures already
//    pulls a 5-year window per player in one memoized call and we were throwing
//    all but 10 of it away. The real cost of a row is the box score attached to
//    it below (1,230 B + one fetch), which is why that enrichment carries its
//    own per-run budget rather than scaling silently with this number.
//
// Env-tunable so the cap can be raised without a code change once we've seen a
// few runs' API volume at the new value. 5 years of history is ~200 rows per
// player; going straight there would queue ~9.6k one-time box-score fetches.
const RECENT_FORM_PCT_WINDOW = 10;
const RECENT_FORM_ROW_CAP = Number(process.env.RECENT_FORM_ROW_CAP || 40);
async function buildRecentFormForMatch(playerKey, surfaceMap) {
  const full = recentFormFromFixtures(await fetchRecentSinglesFixtures(playerKey), playerKey, surfaceMap);
  const matches = full.matches.slice(0, RECENT_FORM_ROW_CAP);
  return { pct: recentFormPct(full.matches), matches, walkovers: walkoversWithin(full.walkovers, matches) };
}
// The card's Recent form %: the last RECENT_FORM_PCT_WINDOW matches that count toward
// form (FORM_NOT_ATP_RECORD out, the next match slides in), newest first. The rows
// themselves keep every match — the Form tab applies the same rule when it reads them.
function recentFormPct(rows) {
  const scored = (rows || []).filter(m => !FORM_NOT_ATP_RECORD.test(String(m.tournament || ''))).slice(0, RECENT_FORM_PCT_WINDOW);
  return scored.length ? Math.round((scored.filter(m => m.won).length / scored.length) * 1000) / 10 : null;
}
// TEN-391 (founder 2026-10-07): the Player Profile ribbon is the last 18 matches under the Form rule for EVERY
// player. The stored profile list used to be the current season + the last 10 RAW rows, so a player with five 2026
// matches (J. Thompson) drew a 10-chip ribbon while his fixtures held hundreds; 85 of 479 published profiles held
// fewer than 18 Form rows. The list now keeps the current season + every row (newest first) down to the 18th that
// counts toward form: a row outside ATP's W–L (an exhibition, …) inside that span is kept (records read it) but does not count,
// so the ribbon, its chips and the ledger (player-profile-v2.js inForm) always have 18 Form rows to draw when the
// player has played them. `matches` is recentFormFromFixtures' list, newest first, walkovers already out.
const PROFILE_FORM_WINDOW = 18;
function capRecentFormMatches(matches, currentYear) {
  let formRows = 0;
  return (matches || []).filter((m) => {
    if (formRows >= PROFILE_FORM_WINDOW && String(m.date || '').slice(0, 4) !== String(currentYear)) return false;
    if (!FORM_NOT_ATP_RECORD.test(String(m.tournament || ''))) formRows++;
    return true;
  });
}

// Lift every match's recent-form rows into one shard per player and blank the
// fields on the match objects, so matches.json ships the scalar form pct and
// nothing else. Called immediately before matches.json is written — by then the
// rows carry their attached box scores, which is the whole point of the shard.
//
// The rows for a given player are identical across that player's cards (same
// player key, same memoized fixture window), so the first card to carry them
// wins and the rest are dropped as duplicates.
const FORM_SHARD_DIR = 'form';
const FORM_INDEX_PATH = 'form-index.json';
function extractFormShards(matches) {
  const byPlayer = new Map();
  for (const m of matches) {
    for (const [field, keyField, woField] of [['p1RecentFormMatches', 'p1Key', 'p1RecentFormWalkovers'], ['p2RecentFormMatches', 'p2Key', 'p2RecentFormWalkovers']]) {
      const rows = m[field];
      const key = m[keyField];
      if (rows && rows.length && key != null && !byPlayer.has(String(key))) {
        byPlayer.set(String(key), { rows, walkovers: m[woField] || [] });
      }
      m[field] = null;   // out of the critical path — the modal fetches the shard
      delete m[woField];
    }
  }

  fs.mkdirSync(FORM_SHARD_DIR, { recursive: true });
  const index = [];
  let bytes = 0;
  for (const [key, { rows, walkovers }] of byPlayer) {
    const file = `${FORM_SHARD_DIR}/${key}.json`;
    // `walkovers`: listed in the Form tab, never one of its matches (founder 2026-10-22). Emitted only when non-empty.
    writeJsonAtomic(file, { key, matches: rows, ...(walkovers.length ? { walkovers } : {}) }, true);
    bytes += fs.statSync(file).size;
    index.push(key);
  }
  // Which players have form rows at all. The modal needs this BEFORE it renders,
  // and a 404 per formless player is not an answer it can render against — so
  // availability ships as data, not as a failed request (same reasoning as
  // pbp-index.json).
  writeJsonAtomic(FORM_INDEX_PATH, index, true);
  const rowCount = [...byPlayer.values()].reduce((n, r) => n + r.rows.length, 0);
  console.log(`Wrote ${index.length} recent-form shard(s) to ${FORM_SHARD_DIR}/ (${rowCount} rows, ${(bytes / 1024).toFixed(0)} KB total, lazy — off the matches.json critical path).`);
}

// =================================================================
// CAREER-RECORD DRILL-DOWN SHARDS
// -----------------------------------------------------------------
// One lazy shard per player holding every match behind the Player Profile's
// Career-record table, so clicking any cell lists exactly the matches that cell
// counts. Two spans, joined here because no single source covers a career:
//
//   currentYear-5 .. now : all-tier fixtures (ATP + Challenger + ITF), the same
//                          rows buildAllTierYearly tallies into careerByYear.
//                          Count == row count, by construction.
//   2021 (TEN-310)       : TML rows fill the fixture feed's 2021 hole where the feed has neither
//                          the edition nor the match (fillFixtureHole, career-backfill.js).
//   .. currentYear-6     : the TML archive (buildArchiveHistories). API-Tennis's
//                          fixture feed is effectively empty before ~2021 —
//                          measured on Rublev, 2019 returns 8 fixtures against a
//                          provider season of 81 matches, and 2017/2018 return
//                          none at all — which is why every pre-window cell used
//                          to open on "no individual match records on file".
//
// The archive is ATP TOUR-LEVEL ONLY, while the pre-window counts in the table
// are the provider's all-tier season totals. Those two genuinely differ (Rublev
// 2017: 39 tour matches on file against a 78-match season) and no available
// source closes the gap, so the shard reports `atpOnly` per year and the UI says
// so in words rather than letting a short list silently contradict the number.
//
// Sharded, not one file: full career for every profiled player is ~10 MB, and
// this is opened by one player at a time. Same convention as the form/pbp/odds
// shards — derived, rebuilt every run, published to _site by pipeline.yml.
const CAREER_HISTORY_SHARD_DIR = 'career-history';
const CAREER_HISTORY_INDEX_PATH = 'career-history-index.json';
const CAREER_HISTORY_SCHEMA_VERSION = 1;
// TEN-449 payload B: the career record's own rows, one lazy file per Tennis-Explorer-joined player, and the index of
// who has one (so a player without a record costs no request, and a failed fetch is never read as "no record").
const CAREER_RECORD_SHARD_DIR = 'career-record';
const CAREER_RECORD_INDEX_PATH = 'career-record-index.json';

// TEN-244 — THE COMPLETENESS PREDICATE, derived from the SCORE, never from the
// flags alone.
//
// This is the highest-risk item on the Database Lines tab. A line ("did this
// player cover -4.5 games?") is a RATE, so an abandoned match counted as a miss
// deflates numerator and denominator together and nothing on screen reveals it.
// A match nobody finished is not a line that failed to land; it cannot answer
// the question and has to leave the sample.
//
// WHY NOT THE FLAGS. In a 5,870-row ATP sample, 115 rows are not a finished
// 2-or-3-set win and 21 carry NEITHER `retired` NOR `walkover` — e.g. AO 2019
// R128 "1 - 1" won=true, Wimbledon 2016 R16 "0 - 1" won=false.
//
// WHY THE FORMAT MATTERS, and this is the part a first version of this function
// got wrong: "winner reaches 2, loser below" cannot see that a BEST-OF-FIVE
// stopped early. `"7-6 6-4 RET"` at a Slam is a set count of "2 - 0", which is a
// perfectly ordinary COMPLETED best-of-three — so a format-blind rule passes it.
// Measured over the 78,090-match TML archive: 1,391 of 2,362 retirements (58.9%)
// read as complete that way, and 306 of 697 Bo5 retirements specifically. Bo3
// arithmetic protects itself; Bo5 does not. So the caller must say which ladder
// the match was played on, and at ATP level that is "is it a Grand Slam".
//
// Unparseable counts as incomplete ON PURPOSE: the standing rule is that missing
// data is a dash, and a score we cannot read is not a score we may assume
// finished.
// The Slam-name format inference for a career-history row that carries no
// format of its own: a Grand-Slam MAIN-DRAW row is Bo5. Keyed on the canonical
// display name (canonicalTournament folds "ATP US Open", "Roland Garros", …),
// the same key every other GRAND_SLAM_NAMES test in this file uses.
function careerRowIsBo5Slam(r) {
  return GRAND_SLAM_NAMES.has(canonicalTournament(r && r.tournament).display)
    && !/qualif/i.test(String((r && r.round) || ''));
}

function careerRowIsComplete(result, isBestOfFive) {
  const raw = String(result == null ? '' : result).trim();
  // A trailing marker ("2 - 1 ret.", "2 - 1 RET") is not a score we can call
  // finished; parseInt would happily ignore it.
  if (/[a-zA-Z]/.test(raw)) return false;
  const parts = raw.split('-').map(x => x.trim());
  if (parts.length !== 2) return false;
  // Reject anything that is not a bare non-negative integer — `parseInt` alone
  // turns "2.0" into 2 and would read a decimal as a set count.
  if (!parts.every(x => /^\d+$/.test(x))) return false;
  const a = Number(parts[0]), b = Number(parts[1]);
  const won = Math.max(a, b), lost = Math.min(a, b);
  const need = isBestOfFive ? 3 : 2;
  return won === need && lost < need;
}

// TEN-313 — per-year tallies of one player's career-history rows, the input of
// reconcileYearRows. Split by the row's own `level` (fixtures half: event_type_type;
// archive half: always 'atp', TML being tour-level only), so a tier split rebuilt
// from it sums to the year total by construction. `holeIndoor` counts only the 2021
// hole-fill rows TML marks indoor: the fixtures half's indoor split is already on the
// pristine year row (buildAllTierYearly, courts map), and pre-window rows stay
// `indoor: null` as before.
function tallyCareerYears(rows) {
  const blank = () => ({ won: 0, lost: 0 });
  const blankSplit = () => ({ total: blank(), clay: blank(), hard: blank(), grass: blank() });
  const byYear = {};
  for (const r of (rows || [])) {
    const y = String(r.year || '');
    if (!/^\d{4}$/.test(y)) continue;
    if (r.walkover) continue;   // a walkover is a row, never a match played (N2; founder 2026-10-22)
    if (!byYear[y]) {
      byYear[y] = { rows: 0, holeRows: 0, atpOnly: true, ...blankSplit(),
        tiers: { atp: blankSplit(), chitf: blankSplit() }, holeIndoor: { atp: blankSplit(), chitf: blankSplit() } };
    }
    const b = byYear[y];
    const wl = r.won ? 'won' : 'lost';
    const tier = r.level === 'atp' ? 'atp' : 'chitf';
    b.rows++;
    if (r.holeFill) b.holeRows++;
    if (r.src !== 'archive') b.atpOnly = false;
    b.total[wl]++;
    b.tiers[tier].total[wl]++;
    if (b[r.surface]) { b[r.surface][wl]++; b.tiers[tier][r.surface][wl]++; }
    if (r.holeFill && r._indoor) {
      b.holeIndoor[tier].total[wl]++;
      if (b.holeIndoor[tier][r.surface]) b.holeIndoor[tier][r.surface][wl]++;
    }
  }
  return byYear;
}

// TEN-313 (N3, founder ruling 2026-09-28) — make every year row reconcile. Applied to
// the profile's careerByYear AND to a match's p1Yearly/p2Yearly (the modal's copy), so
// the two can never disagree again (they did for 39 of 63 board players). Input rows are
// PRISTINE buildAllTierYearly output — the profile cache is written before this runs —
// which is why the fixtures-half indoor split can be read off the row and added to.
//
//  * A row ADOPTS its career-history tally when it is pre-window (provider aggregate)
//    or a hole year topped up from TML, and the rows are not short of its count (the
//    TEN-310 rule, unchanged). Adoption now rebuilds the tier split from the same rows,
//    not just total/clay/hard/grass — the 2021 fill used to leave atp/chitf/indoor on the
//    feed's undercount (158 of 340 players: atp + chitf != total; Sinner 427-111 vs 403-99).
//  * A pre-window row that does NOT adopt is the provider's all-tier aggregate: no tier
//    split (`atp: null, chitf: null`). Enforced here as well as in buildAllTierYearly so a
//    profile cached by older code is corrected on the next run, not after its TTL.
// Returns the rows it adopted (the writer stamps `atpOnly: false` on those).
function reconcileYearRows(yearRows, byYear) {
  const size = c => (c ? (c.won || 0) + (c.lost || 0) : 0);
  const cell = c => (size(c) ? { won: c.won, lost: c.lost } : null);
  const addCell = (a, b) => cell({ won: (a ? a.won : 0) + (b ? b.won : 0), lost: (a ? a.lost : 0) + (b ? b.lost : 0) });
  const addIndoor = (a, b) => {
    const o = { total: addCell(a && a.total, b && b.total), clay: addCell(a && a.clay, b && b.clay),
      hard: addCell(a && a.hard, b && b.hard), grass: addCell(a && a.grass, b && b.grass) };
    return o.total ? o : null;
  };
  const adopted = new Set();
  for (const row of (yearRows || [])) {
    if (!row) continue;
    const y = (byYear || {})[String(row.year || '')];
    if (y && (row.allTier === false || y.holeRows > 0) && y.rows >= size(row.total)) {
      const preWindow = row.allTier === false;
      const tierOf = (t) => {
        const s = y.tiers[t];
        const indoor = preWindow ? null : addIndoor(row[t] && row[t].indoor, y.holeIndoor[t]);
        const o = { total: cell(s.total), clay: cell(s.clay), hard: cell(s.hard), grass: cell(s.grass), indoor };
        return (o.total || o.clay || o.hard || o.grass) ? o : null;
      };
      const atp = tierOf('atp'), chitf = tierOf('chitf');
      row.total = cell(y.total);
      row.clay = cell(y.clay);
      row.hard = cell(y.hard);
      row.grass = cell(y.grass);
      row.atp = atp;
      row.chitf = chitf;
      if (!preWindow) row.indoor = addIndoor(atp && atp.indoor, chitf && chitf.indoor);
      adopted.add(row);
    } else if (row.allTier === false) {
      row.atp = null;
      row.chitf = null;
    }
  }
  return adopted;
}

// TEN-313 (N3): re-apply reconcileYearRows to every match side's p1Yearly/p2Yearly from the
// per-year tallies writeCareerHistoryShards published (opts.yearTallies). A side with no
// shard gets `{}`, which still clears a pre-window aggregate's tier split. Returns the
// number of sides patched — the caller re-writes matches.json when it is > 0.
function reconcileMatchesYearly(matches, yearTallies, teYearly) {
  let n = 0;
  for (const m of (matches || [])) {
    for (const side of ['p1', 'p2']) {
      if (!Array.isArray(m[side + 'Yearly'])) continue;
      // TEN-443: a TE-merged player — the modal carries the profile's own rebuilt table, never a second count
      const te = teYearly && teYearly.get(String(m[side + 'Key']));
      if (te) { m[side + 'Yearly'] = JSON.parse(JSON.stringify(te)); n++; continue; }
      reconcileYearRows(m[side + 'Yearly'], yearTallies.get(String(m[side + 'Key'])) || {});
      n++;
    }
  }
  return n;
}

// TEN-313 — take a tally of rows OUT of fixture-window year rows (the inverse of what
// buildAllTierYearly counted), tier and surface splits included, so atp + chitf = total
// still holds. Used only for walkover rows a pre-rule cached profile still counts. A career
// row carries no court type, so the indoor split of a year that lost a walkover cannot be
// corrected — it is DASHED (null) until the profile rebuilds, never left able to exceed
// its surface (review: Giustino 2022 would read an outdoor hard of "-1–3"). Pre-window
// rows are provider aggregates and are not touched.
function subtractYearTally(yearRows, byYear) {
  const less = (c, t) => {
    if (!c) return null;
    const o = { won: c.won - (t ? t.won : 0), lost: c.lost - (t ? t.lost : 0) };
    return (o.won > 0 || o.lost > 0) ? { won: Math.max(0, o.won), lost: Math.max(0, o.lost) } : null;
  };
  const lessSplit = (sp, t) => {
    if (!sp) return null;
    const o = { ...sp, total: less(sp.total, t.total), clay: less(sp.clay, t.clay), hard: less(sp.hard, t.hard), grass: less(sp.grass, t.grass) };
    return (o.total || o.clay || o.hard || o.grass) ? o : null;
  };
  for (const row of (yearRows || [])) {
    const y = row && row.allTier !== false ? (byYear || {})[String(row.year || '')] : null;
    if (!y) continue;
    row.total = less(row.total, y.total);
    row.clay = less(row.clay, y.clay);
    row.hard = less(row.hard, y.hard);
    row.grass = less(row.grass, y.grass);
    row.atp = lessSplit(row.atp, y.tiers.atp);
    row.chitf = lessSplit(row.chitf, y.tiers.chitf);
    row.indoor = null;
    if (row.atp) row.atp.indoor = null;
    if (row.chitf) row.chitf.indoor = null;
  }
}

// TEN-443 step 2 · Tennis Explorer store (written only by tools/te-build-history.mjs; guarded by tools/te-history-guard.mjs)
const TeJoin = require('./te-join.js');
// Founder 2026-11-08: the researched surfaces of team-event matches the feed and TE leave blank (te-join fillTeamSurfaces).
// Committed, hand-researched data; a missing or unreadable file fills nothing (the column stays as it was) and says so.
let _teamEventSurfaces;
function teamEventSurfaces() {
  if (_teamEventSurfaces !== undefined) return _teamEventSurfaces;
  try { _teamEventSurfaces = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'team-event-surfaces.json'), 'utf8')); }
  catch (e) { console.warn(`team-event-surfaces.json unreadable (${e.message}) — no team-event surfaces filled`); _teamEventSurfaces = null; }
  return _teamEventSurfaces;
}
// TEN-449: TE_STORE_DIR — where the private store repo is checked out (.github/workflows/pipeline.yml: .te-store); the
// pipeline reads te-history/, its index and set-repairs.json there and never copies them into this checkout
const TE_STORE_DIR = process.env.TE_STORE_DIR || '.';
const TE_HISTORY_DIR = require('path').join(TE_STORE_DIR, 'te-history');
const TE_HISTORY_INDEX = require('path').join(TE_STORE_DIR, 'te-history-index.json');
const TE_INGEST = process.env.TE_INGEST === '1';   // founder approval of the moved-cell report flips this default
// Founder 2026-10-22 (ruling 6): TE empty-score rows are resolved against the store's pinned Sackmann copy
// (`sackmann/`, verified against SHA256SUMS; te-resolve.js). Loaded once, only with TE_INGEST on; a missing or changed
// copy stops the run rather than count on an unverified source.
const TeResolve = require('./te-resolve.js');
let _teResolver = null;
function teResolverFor(teRec) {
  if (!_teResolver) {
    const idx = TeResolve.loadSackmann(require('path').join(TE_STORE_DIR, 'sackmann'));
    console.log(`TE ruling 6: Sackmann copy verified — ${idx.rows} match rows indexed for empty-score resolution`);
    _teResolver = TeResolve.makeResolver(idx);
  }
  return _teResolver(teRec);
}
// TEN-443 · the sets api-tennis drops (a set in which one player won no games): set-repairs.json, written only by
// tools/build-set-repairs.mjs, repairs a row where Tennis Explorer AND Sackmann agree and flags the rest. Behind
// SET_REPAIR: off until the founder approves the moved-figures report (ruling b5b5ef00 item 1).
const SetRepairs = require('./set-repairs.js');
const SET_REPAIRS_FILE = require('path').join(TE_STORE_DIR, 'set-repairs.json');
const SET_REPAIR = process.env.SET_REPAIR === '1';
// TEN-449 provisional counting (founder 2026-10-19, amends ruling 2A): a DOB-joined player's api-tennis row dated on or after
// his TE read day (te-history readAt) counts in the record, flagged, until TE lists it. Its own switch (vars.PROVISIONAL);
// off = exactly the record without it. Only acts inside the TE merge, so it does nothing with TE_INGEST off.
const PROVISIONAL = process.env.PROVISIONAL === '1';
let _teIndex = null;
function readTeHistory(key) {
  const f = `${TE_HISTORY_DIR}/${key}.json`;
  if (!_teIndex) _teIndex = JSON.parse(fs.readFileSync(TE_HISTORY_INDEX, 'utf8'));
  if (!fs.existsSync(f)) {
    // a player the index lists must have his file: a missing one is a clobbered store, not "no TE data"
    if (_teIndex.players && _teIndex.players[key]) throw new Error(`${f} is listed in ${TE_HISTORY_INDEX} but missing — refusing to publish`);
    return null;
  }
  return JSON.parse(fs.readFileSync(f, 'utf8'));   // a corrupt store file throws: the run stops rather than drop TE rows
}
async function writeCareerHistoryShards(profiles, opts = {}) {
  const log = opts.log || (() => {});
  // `opts.currentYear`: tests drive both regimes (2021 a hole year, and 2021 an ordinary archive year).
  const currentYear = opts.currentYear || new Date().getFullYear();
  const archiveMaxYear = currentYear - 6;   // the fixture window starts at currentYear-5

  // Pre-window rows from the TML archive, keyed by API player key. Network- and
  // reconciliation-tolerant: a player who cannot be matched to a TML identity
  // simply gets no pre-window rows (never a guessed one).
  // TEN-310: the archive is also read for the fixture-window years api-tennis leaves empty
  // (FIXTURE_HOLE_YEARS); those rows go through fillFixtureHole below, never straight in.
  const holeYears = FIXTURE_HOLE_YEARS.filter((y) => y > archiveMaxYear);
  const archiveReadMax = Math.max(archiveMaxYear, ...holeYears);
  let archive = {};
  // TEN-437 D3: api key -> the player's own TML/ATP id (written as the shard's `id`): the identity a one-sided H2H row is
  // credited against. A test passes it with its archive; a player with no TML identity ships no id (never a guessed one).
  const tmlIds = opts.tmlIds instanceof Map ? opts.tmlIds : new Map();
  try {
    // `opts.archive` lets a test drive this writer over a controlled archive instead of the network.
    archive = opts.archive || await buildArchiveHistories(profiles, 2000, archiveReadMax, { log, idsOut: tmlIds }) || {};
  } catch (e) {
    log(`  Career archive unavailable (${e.message}) — shards will cover the fixture window only.`);
  }

  fs.mkdirSync(CAREER_HISTORY_SHARD_DIR, { recursive: true });
  // TEN-449: the record files are rebuilt whole every run, so a run with TE_INGEST off (a rollback) publishes none
  fs.rmSync(CAREER_RECORD_SHARD_DIR, { recursive: true, force: true });
  fs.rmSync(CAREER_RECORD_INDEX_PATH, { force: true });
  if (TE_INGEST) fs.mkdirSync(CAREER_RECORD_SHARD_DIR, { recursive: true });
  const recordIndex = {};
  let recordBytes = 0;
  // `n` is the length of the `matches` the overlay indexes; the page drops an overlay whose `n` disagrees
  const writeRecordFile = (key, rows, teMerge) => {
    const f = `${CAREER_RECORD_SHARD_DIR}/${key}.json`;
    writeJsonAtomic(f, { v: 1, key, n: rows.length, record: TeJoin.recordLayer(rows, teMerge) }, true);
    recordIndex[key] = (teMerge.rows || []).length || 1;   // truthy: the page reads a listed key as "has a record"
    recordBytes += fs.statSync(f).size;
  };
  const index = {};
  let bytes = 0, rowTotal = 0, archived = 0, incompleteTotal = 0, setsRows = 0;
  // Per-half, because the whole point of TEN-244 is the FIXTURES half. A single
  // blended percentage can read healthy while that half stays where it was —
  // the archive half alone was already 99.5%.
  const halfRows = { archive: 0, fixtures: 0 }, halfSets = { archive: 0, fixtures: 0 };
  // Rows with no readable format. The founder asked for this count explicitly:
  // a row that cannot be typed must not disappear into a silent fallback.
  let untypedTotal = 0;
  // TEN-244 round 3: rows excluded for FORMAT rather than for stopping early,
  // and the per-reason tallies that get published in the index's meta.
  let altFormatTotal = 0, altSets = 0;
  const altHalf = { archive: 0, fixtures: 0 };
  const reasons = { retired: 0, walkover: 0, defaulted: 0, altFormat: {} };
  // TEN-310: hole-year TML rows kept / offered, per year, published in the index meta.
  const holeFill = {};
  // TEN-443: Tennis Explorer ingest totals, published in the index meta (players merged, rows added, conflicts by kind)
  const teTotals = { players: 0, conflicts: {} };
  _teIndex = null;
  // With SET_REPAIR on, a missing or corrupt repair file stops the run rather than publish the short lists again.
  const setRepairs = SET_REPAIR ? JSON.parse(fs.readFileSync(SET_REPAIRS_FILE, 'utf8')) : null;
  const setRepairTotals = { repaired: 0, flagged: 0, stale: 0 };
  const qualRuleTotals = { relabelled: 0 };   // the single qualifying rule's relabels this write (founder 2026-10-30)
  if (TE_INGEST && !fs.existsSync(TE_HISTORY_INDEX)) throw new Error(`TE_INGEST is on but ${TE_HISTORY_INDEX} is missing — refusing to publish career records without the Tennis Explorer store`);

  for (const [key, p] of Object.entries(profiles)) {
    if (!p) continue;
    // Founder 2026-10-22: both halves carry their explicitly flagged walkovers (api-tennis 'Walk Over', TML 'W/O') as
    // rows. No tally counts one (tallyCareerYears, buildAllTierYearly skip the flag), so nothing is subtracted: every
    // profile cached before this (PROFILE_SCHEMA_VERSION 16) is rebuilt rather than patched here.
    const fixtureRows = Array.isArray(p.careerMatches) ? p.careerMatches : [];
    const tmlAll = archive[key] || [];
    const archiveRows = tmlAll.filter(r => Number(r.year) <= archiveMaxYear).map(r => ({ ...r, src: 'archive' }));
    // TEN-310: the 2021 hole, filled only where the feed half has neither the edition nor the match — from played rows
    // only, and only against the feed's played rows (a feed walkover proves no edition was played).
    const fixturePlayed = fixtureRows.filter(r => !(r && r.walkover));
    for (const y of holeYears) {
      const offered = tmlAll.filter(r => Number(r.year) === y && !r.walkover);
      const kept = fillFixtureHole(fixturePlayed, offered, y);
      holeFill[y] = holeFill[y] || { offered: 0, kept: 0, players: 0 };
      holeFill[y].offered += offered.length; holeFill[y].kept += kept.length; if (kept.length) holeFill[y].players++;
      for (const r of kept) archiveRows.push({ ...r, src: 'archive', holeFill: true });
    }
    const rows = [...fixtureRows, ...archiveRows]
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    // TEN-437 S2: an Olympic row carries its edition's surface (Tokyo 2021 hard, Paris 2024 clay), also on rows a cached
    // profile built before the correction — the map is the one fixtureSurface() reads. Before the year tally,
    // so the tally counts it on its edition's surface too (review 2026-10-16).
    for (const r of rows) { const os = olympicSurface(r.tournament, r.date); if (os) r.surface = os; }
    // The single qualifying rule (founder 2026-10-30), also on rows a cached profile built before it (14-day TTL): a
    // feed word-round row before this edition's first "1/N-finals" round reads "Qualifying" (applyQualifyingRule).
    qualRuleTotals.relabelled += applyQualifyingRule(rows);
    if (setRepairs) { const d = SetRepairs.applySetRepairs(rows, key, setRepairs); for (const k of Object.keys(setRepairTotals)) setRepairTotals[k] += d[k]; }
    // TEN-443 step 2: merge the player's Tennis Explorer rows (te-history/<key>.json) — one match = one row, TE's
    // counting rules minus exhibitions, TE's court class and edition-year season, every disagreement kept on the row —
    // and rebuild his season table from the merged rows, so cells and lists stay one set (TEN-442). Behind TE_INGEST:
    // off until the founder approves the moved-cell report. With it on, a missing store stops the run (fail-closed).
    // TEN-449 (founder 2026-10-19): the career record is its own population — `rows` (H2H, Lines, the model and every
    // other reader) stay byte-for-byte what they are with TE_INGEST off. The merge returns the record's own rows; the
    // season table is rebuilt from them below, and the record ships as an overlay on `matches` in its own file.
    let teMerge = null;
    if (TE_INGEST) {
      const teRec = readTeHistory(key);
      if (teRec) {
        // TEN-449 golden guard (founder 2026-10-19), on every run with the switch on: the merge may not touch a byte of
        // the shared rows — H2H, Lines and the model read them, and none of them may move. A merge that did stops the run.
        const feedBefore = JSON.stringify(rows);
        const m = teMerge = TeJoin.applyTeHistory(rows, teRec, { provisional: PROVISIONAL, resolveEmpty: teResolverFor(teRec), key, teamSurfaces: teamEventSurfaces() });
        if (JSON.stringify(rows) !== feedBefore) throw new Error(`TEN-449: the Tennis Explorer merge changed ${key}'s shared career-history rows — H2H, Lines and the model would move; refusing to publish`);
        teTotals.players++;
        for (const [k, v] of Object.entries(m.diag)) if (typeof v === 'number') teTotals[k] = (teTotals[k] || 0) + v;
        for (const [k, v] of Object.entries(m.diag.conflicts)) teTotals.conflicts[k] = (teTotals.conflicts[k] || 0) + v;
      }
    }
    // careerMatches is a build-time carrier only; it must not ship inside
    // player-profiles.json, which is on the critical path.
    delete p.careerMatches;

    // Per-year row counts, so the table can decide whether a cell is drillable
    // and how to caption it WITHOUT fetching the shard first.
    const byYear = tallyCareerYears(rows);
    // TEN-313: the caller re-applies the same reconcile to matches.json p1Yearly/p2Yearly.
    if (opts.yearTallies) opts.yearTallies.set(String(key), byYear);
    // Pre-window years count from the provider's season aggregate while their
    // rows come from the tour-level archive, so the two can differ either way.
    // When the archive is not SHORT of the aggregate it is the better source —
    // it names every match it counts — so the cell adopts its tally and
    // becomes exact. (Djokovic 2015 read 88 against 89 nameable matches.)
    // When the archive IS short the aggregate stays: it is the truer count of
    // a season that included Challenger/ITF play the archive doesn't carry
    // (Rublev 2017, 39 tour matches in a 78-match season), and the drill-down
    // says so in words.
    // TEN-310: a hole year (2021) whose rows were topped up from TML adopts the row tally the same way
    // — the feed's aggregate is the undercount the fill exists to correct, and the rows name every match.
    // TEN-313: reconcileYearRows does the adopting, tier split included — run even for a
    // player with no rows, so his pre-window aggregate still loses its false ATP split.
    const adopted = reconcileYearRows(p.careerByYear, byYear);
    // TEN-449: a TE-merged player's table is rebuilt from the record's rows (indoor split included) after the feed rows'
    // own passes below; the match modal's p1Yearly/p2Yearly get this same table (opts.teYearly).
    if (teMerge) {
      p.careerByYear = TeJoin.careerByYearFromRows(teMerge.rows);
      if (opts.teYearly) opts.teYearly.set(String(key), p.careerByYear);
    }
    // A player with no feed rows ships no career-history file, switch on or off (so the shared store is identical);
    // a TE-joined one still gets his record file, all of it Tennis Explorer's own rows.
    if (!rows.length) { if (teMerge) writeRecordFile(key, rows, teMerge); continue; }
    for (const row of (teMerge ? [] : (p.careerByYear || []))) {
      const y = byYear[String(row.year || '')];
      row.rows = y ? y.rows : 0;
      row.atpOnly = adopted.has(row) ? false : (y ? y.atpOnly : false);   // adopted: number and rows describe the same set
    }
    // TEN-442: a 2021 hole-fill row ships the court flag the fixtures half carries (TEN-395), set from the same
    // `_indoor` tallyCareerYears just counted into the season row's Indoors — so the Record-by-season drill can
    // place it. Dropping it left 32 deployed 2021 cells listing one or two short.
    // Only where the season row adopted the rows (reconcileYearRows): a year left on the feed's count never counted
    // its hole rows at all, so none of them may claim its Indoors.
    const adoptedYears = new Set([...adopted].map(row => String(row.year)));
    for (const r of rows) {
      // TEN-449: the feed rows of a TE-merged player take this same path; the record's court is in its overlay
      if (r.holeFill) r.indoor = adoptedYears.has(String(r.year)) && !!r._indoor;
      delete r._indoor;   // TEN-313 build-time carrier, never shipped
    }

    // TEN-244: stamp completeness on EVERY row, both halves, in one place - a
    // predicate applied on only one source half is a predicate a reader cannot
    // trust. Emitted as the negative (`incomplete: true`) so the common case
    // costs no bytes, matching how `retired`/`walkover` are carried.
    let shardIncomplete = 0, shardAltFormat = 0;
    for (const r of rows) {
      // TEN-244 (founder ruling 2026-09-20): an alternate-FORMAT row leaves the
      // format-typed population before anything is inferred about it. It is not
      // typed, it is not scored for completeness, and it is not counted as
      // "untyped" — untyped means "we could not read the format", this means
      // "the format does not belong on this ladder". The row still ships with
      // its reason on it (`altFormat: 'nextgen'`), so a reader can tell a format
      // exclusion from a truncation without reading this file.
      //
      // CONSUMER CONTRACT, and the Lines tab is the reader this exists for:
      // a games-based rate must drop a row when `incomplete` OR `altFormat` is
      // set. `incomplete` is deliberately NOT stamped here — a NextGen match is
      // a FINISHED match, and claiming otherwise in the store would be exactly
      // the plausible-default this project forbids.
      if (r.altFormat) { shardAltFormat++; continue; }
      // TEN-244: READ the format, do not guess it. `bestOf` is carried from
      // TML's own column on the archive half (populated 78,091/78,091). Only
      // when the row genuinely has no format is the Slam-name inference used,
      // and that case is COUNTED rather than passed over in silence - see
      // untypedTotal below.
      const bo = (r.bestOf === 3 || r.bestOf === 5) ? r.bestOf : null;
      let isBo5;
      if (bo !== null) {
        isBo5 = bo === 5;
      } else {
        // The fixtures half carries no format field of any kind (measured: 55
        // fields on a match, none of them format). Excluding every such row
        // would drop the entire 2021+ window, which is the window this ticket
        // exists to light up - so the Slam-name inference stands there, but it
        // is NOT silent: the rows are counted and reported every build.
        // The measured error of this inference inside that era was 60 of 14,805
        // TML rows 2021-2026 (0.405%), EVERY ONE of them a NextGen Finals match.
        // Those rows no longer reach this branch — they are excluded above — so
        // the inference's remaining known error inside the fixture window is
        // 0 of 14,730. (The exclusion removes all 75 NextGen matches in that
        // window, not just the 60 that DISAGREED: the other 15 are the 2021
        // edition, which TML types best_of=3 so the inference happened to
        // agree. Same wrong scale, so they leave too.)
        // Qualifying is Bo3 even at a Slam, and the round test keeps it so.
        // TEN-265: matched on the CANONICAL name, never the raw feed string. The
        // fixtures half carries both vocabularies ("US Open" and "ATP US Open",
        // "ATP French Open", …), and a raw-string test typed every "ATP …" Slam
        // main-draw row Bo3 — which then read a finished 3-1 as "not a legal
        // Bo3 score" and stamped it `incomplete`. Measured on the live store
        // 2026-09-23: 1,639 finished Bo5 rows excluded that way, 0 the other way.
        isBo5 = careerRowIsBo5Slam(r);
        untypedTotal++;
      }
      // The flags are an ADDITIONAL exclusion, never the basis. The score
      // catches rows carrying no flag at all; the flags catch what arithmetic
      // cannot - a Bo3 retirement that still reached a legal 2-0, a walkover
      // whose 0-0 would otherwise depend on an accident, and a default whose
      // partial scoreline reached a legal count. Any one firing drops the row.
      if (r.retired || r.walkover || r.defaulted || !careerRowIsComplete(r.result, isBo5)) {
        r.incomplete = true; shardIncomplete++;
      }
    }
    incompleteTotal += shardIncomplete;
    altFormatTotal += shardAltFormat;

    writeJsonAtomic(`${CAREER_HISTORY_SHARD_DIR}/${key}.json`, {
      // `incomplete` is the shard's own excluded count, so a consumer can state
      // what it dropped without walking every row to find out. `altFormat` is
      // the SECOND exclusion a games-based rate has to apply, kept separate so
      // a reader can never mistake a format exclusion for a truncation. Emitted
      // only when non-zero: the overwhelming majority of shards hold none, and
      // a zero on every one of ~700 files is bytes that say nothing.
      v: CAREER_HISTORY_SCHEMA_VERSION, key, matches: rows, incomplete: shardIncomplete,
      ...(shardAltFormat ? { altFormat: shardAltFormat } : {}),
      // TEN-437 D3 (reported 2026-10-16, additive): the player's own TML/ATP id. h2h-core credits a one-sided archive row
      // only when its `oppId` equals the other player's `id` — never on a name.
      ...(tmlIds.get(String(key)) ? { id: tmlIds.get(String(key)) } : {}),
    }, true);
    bytes += fs.statSync(`${CAREER_HISTORY_SHARD_DIR}/${key}.json`).size;
    // TEN-449 payload B (founder 2026-10-19): the career record's overlay on `matches` (te-join.js recordLayer) is its
    // own lazy file, fetched by the player profile only — the shared match file above is byte-for-byte what it is with
    // TE_INGEST off. `n` is the length of the `matches` it indexes; the page drops an overlay whose `n` disagrees.
    if (teMerge) writeRecordFile(key, rows, teMerge);
    index[key] = rows.length;
    rowTotal += rows.length;
    for (const r of rows) {
      const half = r.src === 'archive' ? 'archive' : 'fixtures';
      halfRows[half]++;
      const hasSets = Array.isArray(r.sets) && r.sets.length;
      if (hasSets) { setsRows++; halfSets[half]++; }
      // Per-reason tallies for meta.exclusions below. These count the REASON on
      // the row, not the effect: a row can carry more than one, so they do not
      // sum to `incomplete` and are not presented as if they did.
      if (r.retired) reasons.retired++;
      if (r.walkover) reasons.walkover++;
      if (r.defaulted) reasons.defaulted++;
      if (r.altFormat) {
        reasons.altFormat[r.altFormat] = (reasons.altFormat[r.altFormat] || 0) + 1;
        altHalf[half]++;
        // Excluded rows that nonetheless CARRY games. Without this the published
        // per-set-games block cannot be corrected: a reader who subtracts
        // `exclusions.altFormat` from the numerator over-subtracts by every
        // excluded row that had no `sets` (measured on the live store: 235
        // excluded, only 135 of them with games — a 100-row error).
        if (hasSets) altSets++;
      }
    }
    if (archiveRows.length) archived++;
  }

  // TEN-244 (founder ruling 2026-09-20): the counts are published IN THE STORE,
  // not only in a build log nobody reads after the run. Every figure carries the
  // population it was computed over — `rows` is the denominator for all of them.
  //
  // `byReason` and the effect counts are separate on purpose, and there are TWO
  // ways they fail to add up rather than one — both stated here so nobody has to
  // discover them from a number that looks reconcilable:
  //   1. A reason can CO-OCCUR (a retirement whose score is also unreadable), so
  //      the reasons do not sum to `incomplete`.
  //   2. A reason can sit ENTIRELY OUTSIDE `incomplete`. An `altFormat` row
  //      leaves the population before the completeness stamp, so a NextGen
  //      retirement is counted under `byReason.retired` and is NOT in
  //      `incomplete` (measured on the live store: 4 retired + 2 walkover).
  //      The row still carries its own flag, so nothing is hidden — but the
  //      arithmetic is not a partition and must not be read as one.
  writeJsonAtomic(CAREER_HISTORY_INDEX_PATH, {
    v: CAREER_HISTORY_SCHEMA_VERSION,
    meta: {
      generatedAt: new Date().toISOString(),
      population: { players: Object.keys(index).length, rows: rowTotal, fixturesHalf: halfRows.fixtures, archiveHalf: halfRows.archive },
      // TEN-443: Tennis Explorer ingest — null while TE_INGEST is off
      te: TE_INGEST ? teTotals : null,
      // TEN-443: dropped-set repairs — null while SET_REPAIR is off
      setRepairs: SET_REPAIR ? { ...setRepairTotals, builtAt: setRepairs.builtAt || null } : null,
      qualifyingRule: { relabelled: qualRuleTotals.relabelled },
      exclusions: {
        // What a games-based rate must drop, and why.
        incomplete: incompleteTotal,      // did not finish, for its format
        altFormat: altFormatTotal,        // finished, but on another scoring scale
        // Per half, because the fixtures-half tag rides `careerMatches` inside
        // the profile cache and therefore arrives on the 14-day TTL churn,
        // while the archive half is rebuilt from TML every run. A reader who
        // can see BOTH halves can tell a converged count from a converging one;
        // a single total cannot, and would quietly understate for two weeks.
        altFormatByHalf: { fixtures: altHalf.fixtures, archive: altHalf.archive },
        byReason: { retired: reasons.retired, walkover: reasons.walkover, defaulted: reasons.defaulted, altFormat: { ...reasons.altFormat } },
      },
      // Rows the format could not be READ for and which fell back to the
      // Slam-name inference. Distinct from `altFormat`, which is a row we
      // decline to type at all.
      untypedByName: untypedTotal,
      // TEN-310: TML rows added for the fixture-window years api-tennis leaves empty, per year:
      // offered (TML rows for that year), kept (added — neither edition nor match in the feed half).
      holeFill,
      // `rows` is over the WHOLE population (population.rows). `excluded` is how
      // much of that numerator sits on altFormat rows, and `typed`/`typedOf` are
      // the games-COMPARABLE figures. Published explicitly because the two are
      // not derivable from each other: subtracting `exclusions.altFormat` from
      // `rows` is wrong by every excluded row that carried no games.
      perSetGames: {
        rows: setsRows, fixturesHalf: halfSets.fixtures, archiveHalf: halfSets.archive,
        excluded: altSets,
        typed: setsRows - altSets, typedOf: rowTotal - altFormatTotal,
      },
    },
    players: index,
  }, true);
  // TEN-449 payload B: who has a career-record file, and how fresh Tennis Explorer's rows are. `asOf` is the store's
  // own date; `refreshedAt` is null until the weekly refresh first runs — the page's freshness note reads it.
  if (TE_INGEST) {
    const teIdx = _teIndex || JSON.parse(fs.readFileSync(TE_HISTORY_INDEX, 'utf8'));
    writeJsonAtomic(CAREER_RECORD_INDEX_PATH, {
      v: 1,
      meta: { players: Object.keys(recordIndex).length, bytes: recordBytes, asOf: teIdx.asOf || null, refreshedAt: teIdx.refreshedAt || null },
      players: recordIndex,
    }, true);
    log(`  TEN-449: ${Object.keys(recordIndex).length} career-record file(s) to ${CAREER_RECORD_SHARD_DIR}/ (${(recordBytes / 1024 / 1024).toFixed(1)} MB), Tennis Explorer as of ${teIdx.asOf || '—'}.`);
  }
  const setsPct = rowTotal ? ((setsRows / rowTotal) * 100).toFixed(1) : '0.0';
  log(`Wrote ${Object.keys(index).length} career-history shard(s) to ${CAREER_HISTORY_SHARD_DIR}/ `
    + `(${rowTotal} rows, ${(bytes / 1024 / 1024).toFixed(1)} MB total, ${archived} with pre-${archiveMaxYear + 1} archive rows).`);
  // TEN-244: state both figures in the build log. Per-set-games coverage is the
  // number this change exists to move (35.1% before it); the incomplete count is
  // what the Lines tab must exclude from every rate it prints.
  const pct = (n, d) => (d ? ((n / d) * 100).toFixed(1) : '0.0');
  log(`  per-set games on ${setsRows}/${rowTotal} rows (${setsPct}%) — `
    + `fixtures half ${halfSets.fixtures}/${halfRows.fixtures} (${pct(halfSets.fixtures, halfRows.fixtures)}%), `
    + `archive half ${halfSets.archive}/${halfRows.archive} (${pct(halfSets.archive, halfRows.archive)}%).`);
  for (const [y, h] of Object.entries(holeFill)) log(`  TEN-310 hole fill ${y}: ${h.kept} of ${h.offered} TML row(s) added for ${h.players} player(s); the rest matched a feed edition or match (a few genuine ones are dropped by design).`);
  log(`  ${incompleteTotal} row(s) flagged incomplete (unfinished for the format, or flagged retired/walkover/defaulted).`);
  log(`  ${untypedTotal} row(s) carried no readable best_of and were typed by the Slam-name inference instead.`);
  log(`  ${altFormatTotal} row(s) excluded from the format-typed population for FORMAT, not truncation `
    + `(${Object.entries(reasons.altFormat).map(([k, v]) => `${k}: ${v}`).join(', ') || 'none'}; `
    + `fixtures ${altHalf.fixtures}, archive ${altHalf.archive}) — of ${rowTotal} rows.`);
  // The games-COMPARABLE coverage, which is the number the Lines tab will use.
  // Stated next to the all-rows figure above rather than instead of it: they are
  // different populations and printing only one invites the wrong correction.
  log(`  per-set games on the TYPED population: ${setsRows - altSets}/${rowTotal - altFormatTotal} `
    + `(${pct(setsRows - altSets, rowTotal - altFormatTotal)}%) — ${altSets} of the ${altFormatTotal} excluded row(s) carried games.`);
  return index;
}

// =================================================================
// TOURNAMENT-HISTORY SHARDS  (TEN-207)
// -----------------------------------------------------------------
// tournamentHistory is HALF of player-profiles.json — measured 2026-09-16 at
// 5.67 MB of 11.24 MB across 428 players (50.4%), and 133 KB of Djokovic's
// 166 KB. player-profiles.json is on the eager path: the matches board blocks
// on it before a single profile is opened, so every visitor pays for 428
// players' whole-career records to look at today's card.
//
// So it moves to one lazy shard per player, fetched when a profile is opened.
// Measured effect on the eager payload: 1359 KB -> 658 KB gzipped (-51.6%);
// a shard costs a median of 1 KB and at worst 12 KB gzipped on open.
//
// Two rules this block must not break:
//   1. NON-MUTATING. The published profile is a shallow clone with the field
//      omitted; `profiles` itself keeps tournamentHistory so the in-process
//      steps that run AFTER the write (career-backfill's match backfill) still
//      see it. writeCareerHistoryShards can `delete` its carrier because
//      careerMatches has no later reader; this field does.
//   2. NO PRUNING of stale shards. Shards are gitignored, rebuilt every run, and
//      cost ~1 KB each; accumulating them is the cheap side.
//   3. The WIDE roster, not the eager one. This block originally took
//      `playerProfiles.players` — today's board — which published 30 shards on a
//      measured day against 2,361 searchable players. Search reaches every one of
//      them and profiles/<key>.json serves every one of them, so Record per
//      tournament was empty for everybody off the board, Zverev included: his
//      tournament-history/1980.json 404'd live while profiles/1980.json returned
//      200. It now takes the same `allProfiles` that writePlayerShardsAndIndex()
//      and writeCareerHistoryShards() take, so the three shard families cover one
//      roster and cannot drift apart again.
const TOURNAMENT_HISTORY_SHARD_DIR = 'tournament-history';
const TOURNAMENT_HISTORY_INDEX_PATH = 'tournament-history-index.json';
const TOURNAMENT_HISTORY_SHARD_SCHEMA_VERSION = 1;

// The index is what the client renders the header count and the empty state
// against BEFORE the shard lands. Without it "Record by tournament" would read
// "0 on record" and then flash the real number, and the honest "isn't on record
// for this player yet" copy would show for every player mid-fetch — telling the
// user we have no data when we simply have not fetched it yet.
function writeTournamentHistoryShards(profiles, opts = {}) {
  const log = opts.log || (() => {});
  fs.mkdirSync(TOURNAMENT_HISTORY_SHARD_DIR, { recursive: true });
  const index = {};
  let bytes = 0, tourTotal = 0, matchTotal = 0;

  for (const [key, p] of Object.entries(profiles)) {
    const hist = (p && Array.isArray(p.tournamentHistory)) ? p.tournamentHistory : [];
    if (!hist.length) continue;
    const file = `${TOURNAMENT_HISTORY_SHARD_DIR}/${key}.json`;
    writeJsonAtomic(file, {
      v: TOURNAMENT_HISTORY_SHARD_SCHEMA_VERSION, key, tournamentHistory: hist,
    }, true);
    bytes += fs.statSync(file).size;
    // `m` (total match rows) is not used by the card today. It is what tells a
    // later reader whether a shard is worth fetching at all, and it is free here.
    let m = 0;
    for (const t of hist) for (const ed of (t.editions || [])) m += (ed.matches || []).length;
    index[key] = { n: hist.length, m };
    tourTotal += hist.length;
    matchTotal += m;
  }

  writeJsonAtomic(TOURNAMENT_HISTORY_INDEX_PATH,
    { v: TOURNAMENT_HISTORY_SHARD_SCHEMA_VERSION, builtAt: new Date().toISOString(), players: index }, true);
  log(`Wrote ${Object.keys(index).length} tournament-history shard(s) to ${TOURNAMENT_HISTORY_SHARD_DIR}/ `
    + `(${tourTotal} tournaments, ${matchTotal} match rows, ${(bytes / 1024 / 1024).toFixed(1)} MB total, `
    + `lazy — off the player-profiles.json critical path).`);
  return index;
}

// The published view of the profile store: every field except tournamentHistory,
// which now ships as shards. Shallow clone per player — the arrays underneath are
// shared, so this costs a few hundred small objects, not a copy of the data.
function profilesWithoutTournamentHistory(playerProfiles) {
  const out = {};
  for (const [key, p] of Object.entries(playerProfiles.players || {})) {
    if (!p) { out[key] = p; continue; }
    const lite = { ...p };
    delete lite.tournamentHistory;
    out[key] = lite;
  }
  // `_`-prefixed keys are IN-PROCESS CARRIERS, never published. This used to be
  // one explicit `delete playerProfiles._allProfiles` at the call site, which
  // worked for exactly the carrier someone remembered — the spread below happily
  // serialises any new one. Enforcing the convention here closes the class
  // instead of the instance. Locked by tools/test-profile-roster-floor.js.
  const top = {};
  for (const [k, v] of Object.entries({ ...playerProfiles, players: out })) {
    if (!k.startsWith('_')) top[k] = v;
  }
  return top;
}

// Per-book odds timelines move OUT of matches.json into one lazy shard per match.
//
// Measured on the first full capture after the refresher was fixed: 44 fixtures
// carried 34,598 real price points, which is +1.13 MB compact on a 1.87 MB
// board — a 60% page-load regression for data that is read only when someone
// opens one match's Odds tab. The scalar the card needs (m.odds/m.bestOdds) and
// the pinned m.openingOdds/m.closingOdds stay inline; they are a few bytes.
//
// Keyed by EVENT KEY, not m.id: the id carries an `upcoming-`/`past-` prefix
// that flips the moment a match finishes, and the whole point of this data is
// to survive that transition (closing odds are derived after it). Same
// derivation build-point-by-point.js uses — split m.id on the first '-'.
const ODDS_SHARD_DIR = 'odds';
const ODDS_INDEX_PATH = 'odds-index.json';
// The pre-first-ball cutoff for a finished card's CLOSE, most proven first (TEN-124 / TEN-179;
// TEN-295 founder 2026-09-26 card f8b311c9 put the card state's ACTUAL start first):
//   card-state startTs > m.startTs > the joined Oddspapi fixture's UTC start > in-play onset − 1 ms.
// onsetFn is lazy: the cadence proxy is only computed when nothing proven exists.
function closeCutMs(m, ocsStartMs, onsetFn) {
  if (Number.isFinite(ocsStartMs)) return ocsStartMs;
  if (typeof m.startTs === 'string' && m.startTs && Number.isFinite(Date.parse(m.startTs))) return Date.parse(m.startTs);
  const fixtureStart = m.oddsMovement && m.oddsMovement.startTime;
  if (typeof fixtureStart === 'string' && fixtureStart && Number.isFinite(Date.parse(fixtureStart))) return Date.parse(fixtureStart);
  const o = onsetFn ? onsetFn() : NaN;
  return Number.isFinite(o) ? o - 1 : NaN;
}
// Keep a close carried from an earlier run? Only when it is a pre-cut quote from `book` AND the
// series, re-read at today's cut, does not yield a DIFFERENT close (TEN-295, founder 2026-09-27
// comment 054dc038 item 2). A carried close derived under an earlier cut (the scheduled start)
// is still "before the start", so a before-the-cut test alone froze it: Shang v Mannarino kept
// bet365 1.37 / 3.00 (08:17:46Z) although bet365 moved to 1.44 / 2.75 at 08:45:19Z, before the
// 08:47:59Z actual start; Sun v Safiullin kept 4.50 / 1.17 against 4.50 / 1.20 at 10:05:33Z.
// `derived` is { p1, p2, at } off the same series, or null when the series yields no close
// (then a valid carried close stands — a thinner re-read never erases a proven close).
// `cutIsActual`: the cut IS the card state's actual start. Only then may a later pre-cut tick
// replace a carried close — on a fallback cut (scheduled start, onset) the later tick can be
// in-play (Harris v Kovacevic without its card-state row: the 10:35Z schedule would re-read the
// 10:32:14Z in-play 1.50 over the proven 1.47), so a pre-cut carried close is kept as before.
function keepCarriedClose(prior, derived, cutMs, book, cutIsActual) {
  if (!prior || prior.bookmaker !== book || !Number.isFinite(cutMs)) return false;
  const at = Date.parse(prior.at);
  if (!Number.isFinite(at) || at > cutMs) return false;
  if (!derived || !cutIsActual) return true;
  return derived.p1 === prior.p1 && derived.p2 === prior.p2 && derived.at === prior.at;
}

// TEN-295 (founder 2026-09-27, comment 054dc038 item 1; card f09c2fd5 "close_slot_two_books"):
// THE BOARD CLOSE IS PINNACLE'S CLOSING PRICE. Source Pinnacle +30s (Oddspapi), else Pinnacle
// (api-tennis) — both legs from ONE source; per leg the last real price (>= 1.01) strictly
// before the start. Start = the card state's ACTUAL start, else the scheduled start (never the
// in-play onset). Neither source with a pre-start tick on both legs -> null (the page dashes).
// Never another book, never an estimate. Read from the chart-only series
// (m.oddsMovement.chart.books, stored keys) — the edge model never reads m.pinClose.
const PIN_CLOSE_SOURCES = [['Pinnacle +30s', 'Pinnacle +30s (Oddspapi)'],
                           ['Pinnacle (api-tennis)', 'Pinnacle (api-tennis)']];
function pinnacleCloseOf(m, startMs, startBasis, ageRefMs) {
  if (!Number.isFinite(startMs)) return null;
  const books = (m && m.oddsMovement && m.oddsMovement.chart && m.oddsMovement.chart.books) || {};
  const leg = arr => {
    let best = null, bestT = -Infinity;
    for (const pt of arr || []) {
      const t = Date.parse(pt && pt[0]), px = pt && Number(pt[1]);
      if (Number.isFinite(t) && t < startMs && px >= 1.01 && t >= bestT) { best = pt; bestT = t; }
    }
    return best;
  };
  for (const [key, source] of PIN_CLOSE_SOURCES) {
    const s = books[key];
    if (!s) continue;
    const a = leg(s.p1), b = leg(s.p2);
    if (a && b) return { p1: Number(a[1]), p2: Number(b[1]), p1At: a[0], p2At: b[0], source,
                         startTs: new Date(startMs).toISOString(), startBasis,
                         // the instant a leg's AGE is measured to (within-60): the actual start, else
                         // the LATEST schedule — the earliest cuts safely, but aging to it would call
                         // a close fresh that is hours old when the order of play moved (review
                         // 2026-09-27: Wong v Vallejo 11:30Z vs 13:40Z, 14 min vs ~144 min).
                         ageRefTs: new Date(Number.isFinite(ageRefMs) ? Math.max(ageRefMs, startMs) : startMs).toISOString() };
  }
  return null;
}
// Founder ruling 2026-10-28 (close-rule corrections item 2): a Pinnacle close is stamped at our last CONFIRMED
// SIGHTING — a 15-minute capture read (chart meta checkedAt) at or after both legs' last tick and strictly before the
// start; the age is measured from it, not from the book's last tick. Candidates: this run's checkedAt, the prior run's
// pin (same prices), and the captured-closes row of the same event and prices (build-captured-pinnacle.js reads every
// matches.json snapshot, so it holds the pre-start reads a finished card's latest snapshot no longer shows).
// Returns an ISO string or null (null = the ticks are the clock).
function pinCloseSeenAt(pc, startMs, cands) {
  if (!pc || !Number.isFinite(startMs)) return null;
  const tick = Math.max(Date.parse(pc.p1At), Date.parse(pc.p2At));
  if (!Number.isFinite(tick)) return null;
  let best = null;
  for (const c of cands || []) {
    if (!c || c.ts == null) continue;
    if (c.p1 != null && (c.p1 !== pc.p1 || c.p2 !== pc.p2)) continue;
    const t = Date.parse(c.ts);
    if (Number.isFinite(t) && t >= tick && t < startMs && (best == null || t > best)) best = t;
  }
  return best == null ? null : new Date(best).toISOString();
}
function capturedSeenByEvent(file = 'captured-closes-pinnacle.json') {
  const by = new Map();
  try {
    for (const r of (JSON.parse(fs.readFileSync(file, 'utf8')).rows || [])) if (r && r.seenAt) by.set(String(r.eventKey), r);
  } catch (e) { /* absent -> this run's reads and the prior pin only */ }
  return by;
}
// The card's scheduled wall clock is the api-tennis account zone, Europe/Berlin (DST-aware):
// berlinWallMs (berlin-time.js, TEN-308) — the page's cardStartMs and build-chart-books.py's
// _scheduled_start read it the same way.
// TEN-304: the instant fetchMatchWeather looks the forecast hour up at — the api-tennis Berlin
// wall clock converted through the tz database (CEST +2 / CET +1 after 25 Oct), as a UTC ISO
// string; null when the fixture has no usable time, so no weather is read at a guessed hour.
function weatherStartIso(date, time) {
  const ms = berlinWallMs(date, time);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
// The start the Pinnacle close is cut at: the card state's actual start, else the EARLIEST
// scheduled one (m.startTs, the Oddspapi fixture's UTC start, the card's Berlin wall clock).
// Schedules disagree when an order of play moves (27 Sep, Cerundolo v Zhou: Oddspapi 08:30Z,
// card 12:45Z); a too-late cut can take an in-play price, a too-early one only an older real
// pre-start price — so the earliest wins.
function pinCloseStart(m, ocsStartMs) {
  if (Number.isFinite(ocsStartMs)) return { ms: ocsStartMs, basis: 'actual', ageRefMs: ocsStartMs };
  const c = [m && m.startTs, m && m.oddsMovement && m.oddsMovement.startTime]
    .map(v => (typeof v === 'string' && v ? Date.parse(v) : NaN))
    // TEN-308: date/time is the Berlin wall clock only on a record without startTs; on an
    // odds-API record it is UTC and read as Berlin would land 1–2 h early and win the min.
    .concat(m && m.startTs ? [] : [berlinWallMs(m && m.date, m && m.time)])
    .filter(Number.isFinite);
  return c.length ? { ms: Math.min(...c), basis: 'scheduled', ageRefMs: Math.max(...c) }
                  : { ms: NaN, basis: null, ageRefMs: NaN };
}
// A pin carried from an earlier run stands only while both legs are still before today's cut —
// a start learned later (the actual one) can put a carried close in-play.
function pinCloseStillPreStart(pc, startMs) {
  if (!pc || !Number.isFinite(startMs)) return !!pc;
  const a = Date.parse(pc.p1At), b = Date.parse(pc.p2At);
  return Number.isFinite(a) && Number.isFinite(b) && a < startMs && b < startMs;
}

// TEN-295: the card-state key, CHARACTER FOR CHARACTER the dashboard's (and ten225_names.py's) —
// test-ten295-odds-chart.mjs fails if this copy and bsp-consult-dashboard.html's ever differ.
function ocsNfd(s){
  return String(s || '').normalize('NFD')
    // Unicode combining marks (category Mn), which is what Python's
    // `unicodedata.category(c) != 'Mn'` filter drops.
    .replace(/\p{Mn}/gu, '')
    .toLowerCase().replace(/,/g, ' ').replace(/\./g, ' ')
    // U+002D, then the dash range U+2010..U+2015, then the apostrophes.
    .replace(/[-‐-―'‘’ʼ]/g, ' ')
    .split(/\s+/).filter(Boolean).join(' ');
}
function ocsNameKey(name){
  const raw = String(name || '');
  const s = ocsNfd(raw.includes(',') ? raw.split(',')[0] : raw);
  // Last alphabetic token of length > 1 — NOT the longest, which fails every
  // full-name-vs-initial pair ('Zverev, Alexander' has 'alexander' as its
  // longest token and 'A. Zverev' has 'zverev').
  const toks = s.split(' ').filter(t => t.length > 1 && /^\p{L}+$/u.test(t));
  return toks.length ? toks[toks.length - 1] : null;
}
function ocsMatchKey(day, p1, p2){
  const k1 = ocsNameKey(p1), k2 = ocsNameKey(p2);
  // Never a partial key, and never a key for two players who reduce to one
  // surname — that key could not tell the sides apart, and the standing rule is
  // to drop on ambiguity rather than guess.
  if (!day || !k1 || !k2 || k1 === k2) return null;
  return `${String(day).slice(0, 10)}|${[k1, k2].sort().join('|')}`;
}

function eventKeyOf(m) {
  // Two id shapes on the board: prefixed fixture ids ("upcoming-12149520" /
  // "past-12149488" — the event key follows the first hyphen) and a bare 32-hex
  // odds-feed hash on the live/marquee cards (no hyphen; the whole id IS the
  // key). split('-').slice(1) blanked the hash ids, so extractOddsShards wrote
  // NO shard for the marquee matches and their Odds tab silently found nothing.
  // indexOf keeps both shapes addressable and matches the reader
  // (bsp-consult-dashboard.html eventKeyOfMatch) and fetch-market-size.js.
  const id = String(m && m.id != null ? m.id : '');
  const i = id.indexOf('-');
  return i >= 0 ? id.slice(i + 1) : id;
}
function extractOddsShards(matches, now = Date.now()) {
  fs.mkdirSync(ODDS_SHARD_DIR, { recursive: true });
  // Chart-only exports can omit the fixture clock when no legacy book was
  // refreshed. Read the existing Oddspapi join once. Never infer a kickoff
  // from the board's wall clock, or treat a mapping as a price check.
  let fixtures = {};
  try {
    const map = JSON.parse(fs.readFileSync('odds-fixture-map.json', 'utf8'));
    if (map?.schema === 'odds-fixture-map/1' && map.byKey && typeof map.byKey === 'object'
        && !Array.isArray(map.byKey)) fixtures = map.byKey;
  } catch (err) {
    if (err.code !== 'ENOENT') console.log('Skipping invalid odds fixture map.');
  }
  const eventCounts = new Map(), fixtureCounts = new Map();
  for (const row of matches) {
    const key = eventKeyOf(row);
    eventCounts.set(key, (eventCounts.get(key) || 0) + 1);
  }
  for (const row of Object.values(fixtures)) {
    const id = row?.fixtureId;
    if (id) fixtureCounts.set(id, (fixtureCounts.get(id) || 0) + 1);
  }
  const boardDay = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  function utcTime(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/.test(value)) return NaN;
    const ms = Date.parse(value);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19) ? ms : NaN;
  }
  function mappedStart(m, ek, om) {
    if (!/^\d+$/.test(ek) || m.id !== 'upcoming-' + ek || eventCounts.get(ek) !== 1
        || m.live !== false || m.liveScore || m.liveStatus || m.liveGameScore || m.liveServer
        || m.finalScore || m.finishedAt || m.retired || m.walkover || m.interrupted
        || m.startTs != null || m.startTime != null || om.startTime != null) return;
    const rec = fixtures[ek];
    // The map records p1 and p2 in board order even for a reversed book.
    if (!rec || typeof rec.fixtureId !== 'string' || !rec.fixtureId.trim()
        || fixtureCounts.get(rec.fixtureId) !== 1 || !['same', 'swap'].includes(rec.orient)
        || (om.fixtureId != null && om.fixtureId !== rec.fixtureId)
        || !m.p1 || !m.p2 || m.p1 === m.p2 || rec.p1 !== m.p1 || rec.p2 !== m.p2) return;
    const age = now - utcTime(rec.mappedAt);
    const start = utcTime(rec.startTime);
    // Same 36-hour hit lifetime as refresh-odds.py. Reject rescheduled dates.
    if (age >= 0 && age < 36 * 3600000 && start > now && boardDay.format(start) === m.date) return rec.startTime;
  }
  let recovered = 0, missing = 0;
  const index = [];
  const bestPoints = new Map();
  let bytes = 0, points = 0;
  for (const m of matches) {
    const om = m.oddsMovement;
    const books = (om && om.books) || {};
    // TEN-295 (founder 2026-09-26): the chart-only multi-source series
    // (Pinnacle +30s, Bet105, the odds-api.io books) ride in the shard beside the
    // legacy `books`, never inside it — `books` is what the edge model reads.
    // A chart with only verdicts (meta, no lines) still ships: the page shows each
    // checked book as "not priced for this match" instead of "not checked yet".
    const chart = om && om.chart && ((om.chart.books && Object.keys(om.chart.books).length)
      || (om.chart.meta && Object.keys(om.chart.meta).length)) ? om.chart : null;
    const ek = eventKeyOf(m);
    // Strip unconditionally, shard only what is real and addressable. A match
    // with no event key would be unreachable from the client anyway, so leaving
    // its timeline inline would be pure weight.
    m.oddsMovement = null;
    if (!ek || (!Object.keys(books).length && !chart)) continue;
    // Two board entries can share an event key while a fixture is resolving (the
    // feed re-dates it, so the same match briefly exists as both upcoming- and
    // past-). Last-write-wins would let the thinner series clobber the richer
    // one, so keep whichever has more real points and index the key once.
    const nPoints = [...Object.values(books), ...Object.values((chart && chart.books) || {})]
      .reduce((n, b) => n + ((b.p1 || []).length + (b.p2 || []).length), 0);
    if (bestPoints.has(ek)) {
      if (nPoints <= bestPoints.get(ek)) continue;
      bytes -= fs.statSync(`${ODDS_SHARD_DIR}/${ek}.json`).size;   // this rewrite replaces it
      points -= bestPoints.get(ek);
    } else {
      index.push(ek);
    }
    bestPoints.set(ek, nPoints);
    const file = `${ODDS_SHARD_DIR}/${ek}.json`;
    const shard = { eventKey: ek, market: om.market || 'Match Winner', capturedAt: om.capturedAt || null, books };
    if (chart) shard.chart = { books: chart.books || {}, meta: chart.meta || {} };
    // TEN-295 (founder 2026-09-26: "cards switch to started at the real start time"): the joined
    // Oddspapi fixture's own UTC start rides along, so the Odds tab can cut a card that has no
    // card-state start at a real instant rather than the account-zone schedule. Additive only.
    if (om && typeof om.startTime === 'string' && om.startTime) shard.startTime = om.startTime;
    else if (chart && m.live === false && !m.startTs && m.id === 'upcoming-' + ek) {
      const start = mappedStart(m, ek, om);
      if (start) {
        shard.startTime = start;
        recovered++;
      } else missing++;
    }
    writeJsonAtomic(file, shard, true);
    bytes += fs.statSync(file).size;
    points += nPoints;
  }
  // Availability ships as data, not as a failed request: the Odds tab must know
  // BEFORE it renders whether to show the movement chart or the reduced view,
  // and a 404 is not something it can render against (same reasoning as
  // form-index.json / pbp-index.json).
  writeJsonAtomic(ODDS_INDEX_PATH, index, true);
  if (recovered || missing) console.log(`Upcoming chart start times: ${recovered} recovered from fixture map, ${missing} unresolved.`);
  console.log(`Wrote ${index.length} odds-movement shard(s) to ${ODDS_SHARD_DIR}/ (${points} price points, ${(bytes / 1024).toFixed(0)} KB total, lazy — off the matches.json critical path).`);
}

// API-Tennis player_bday is "DD.MM.YYYY" (confirmed live).
function computeAgeFromBday(bday) {
  if (!bday || typeof bday !== 'string') return null;
  const parts = bday.split('.');
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts.map(p => parseInt(p, 10));
  if (!dd || !mm || !yyyy) return null;
  const birth = new Date(yyyy, mm - 1, dd);
  if (Number.isNaN(birth.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const hadBirthdayThisYear = (now.getMonth() > birth.getMonth())
    || (now.getMonth() === birth.getMonth() && now.getDate() >= birth.getDate());
  if (!hadBirthdayThisYear) age--;
  return age;
}

function titlesForYear(playerStats, year) {
  const season = (playerStats?.stats || []).find(s => s.type === 'singles' && s.season === String(year));
  return season ? (parseInt(season.titles, 10) || 0) : 0;
}

function titlesCareer(playerStats) {
  return (playerStats?.stats || [])
    .filter(s => s.type === 'singles')
    .reduce((sum, s) => sum + (parseInt(s.titles, 10) || 0), 0);
}

// Real mean across every player built in this run's player-profiles.json —
// not a hardcoded constant. Used for every player's "vs tour avg" sublabels
// and the radar's dashed baseline polygon. Movement/Net play excluded (no
// values to average).
function computeTourAverage(profiles) {
  const all = Object.values(profiles);
  const dna = {};
  for (const axis of DNA_AXES) dna[axis] = meanOf(all.map(p => p.dna.All[axis]));
  dna.movement = null;
  dna.netPlay = null;

  const stats = {};
  for (const key of RAW_STAT_KEYS) {
    // A player below the minimum sample cannot help define the benchmark he is
    // about to be measured against: a 100%-off-one-break-point player would
    // drag the tour average up and make every honest converter look worse than
    // he is. Same rule as the card, applied one level earlier.
    const min = MIN_STAT_SAMPLE[key];
    const eligible = min
      ? all.filter(p => (p.samplesAll ? p.samplesAll[key] : 0) >= min)
      : all;
    stats[key] = meanOf(eligible.map(p => (p.statsAll ? p.statsAll[key] : null)));
  }

  return { dna, stats };
}

const DNA_AXIS_LABELS = { serve: 'Serve', return: 'Return', baseline: 'Baseline play', clutch: 'Clutch performance' };

// Narrative bullets, following the same honest-threshold pattern already
// used by abstractSpeedInsight()/trendInsight()/buildProgressionAiSummary():
// each bullet is independently gated on a real signal clearing a real
// threshold, and is omitted (never invented) when it doesn't qualify.
function buildPlayerInsights(profile, tourAverage) {
  const insights = [];

  let bestAxis = null, bestGap = 0;
  for (const axis of DNA_AXES) {
    const val = profile.dna.All[axis];
    const avg = tourAverage.dna[axis];
    if (val === null || avg === null) continue;
    const gap = val - avg;
    if (gap > bestGap) { bestGap = gap; bestAxis = axis; }
  }
  if (bestAxis && bestGap >= 8) {
    const label = DNA_AXIS_LABELS[bestAxis];
    insights.push({
      title: `${label} is a standout strength`,
      text: `${profile.name}'s ${label.toLowerCase()} score (${profile.dna.All[bestAxis]}) is ${Math.round(bestGap)} points above the tour average.`,
      accent: 'blue',
    });
  }

  let bestSurface = null, bestWinRate = -1;
  for (const surface of ['Grass', 'Hard', 'Clay']) {
    const rec = profile.surfaces[surface]?.record;
    if (!rec || rec.winRate === null || (rec.won + rec.lost) < 5) continue;
    if (rec.winRate > bestWinRate) { bestWinRate = rec.winRate; bestSurface = surface; }
  }
  if (bestSurface) {
    const rec = profile.surfaces[bestSurface].record;
    insights.push({
      title: `${bestSurface} is the strongest surface`,
      text: `${profile.name} wins ${rec.winRate}% of matches on ${bestSurface.toLowerCase()} (${rec.won}-${rec.lost} career).`,
      accent: 'green',
    });
  }

  const form = profile.recentForm;
  if (form && form.matches.length >= 3) {
    const last = form.matches.slice(0, 9);
    const wins = last.filter(m => m.won).length;
    const ratio = wins / last.length;
    if (ratio >= 0.6) {
      insights.push({ title: 'In strong recent form', text: `${wins}-${last.length - wins} across the last ${last.length} tour matches (${form.pct}% recent win rate).`, accent: 'gold' });
    } else if (ratio <= 0.4) {
      insights.push({ title: 'Struggling for recent form', text: `${wins}-${last.length - wins} across the last ${last.length} tour matches (${form.pct}% recent win rate).`, accent: 'gold' });
    } else {
      // Overall form is even (40-60%). Rather than a vague "mixed form" label,
      // surface the actionable read: which surface has he been sharpest on in
      // this run? Real per-match surface data, no fabrication.
      const bySurf = {};
      last.forEach(m => {
        const s = (m.surface || '').toLowerCase();
        if (!['clay', 'hard', 'grass'].includes(s)) return;
        (bySurf[s] = bySurf[s] || { won: 0, lost: 0 })[m.won ? 'won' : 'lost']++;
      });
      const ranked = Object.entries(bySurf)
        .filter(([, r]) => (r.won + r.lost) >= 2)
        .sort((a, b) => (b[1].won / (b[1].won + b[1].lost)) - (a[1].won / (a[1].won + a[1].lost)));
      if (ranked.length) {
        const [s, r] = ranked[0];
        const label = s[0].toUpperCase() + s.slice(1);
        insights.push({ title: `Sharpest on ${label} recently`, text: `${r.won}-${r.lost} on ${s} in his last ${last.length} matches — his most productive surface in an otherwise even run (${form.pct}% overall).`, accent: 'gold' });
      } else {
        insights.push({ title: 'Evenly-matched recent run', text: `${wins}-${last.length - wins} across the last ${last.length} tour matches (${form.pct}% win rate) — no clear hot or cold streak.`, accent: 'gold' });
      }
    }
  }

  return insights.slice(0, 3);
}

// Orchestrates the full per-player build for every unique player appearing
// in this run's matches[], then computes a real tour average across the
// resulting set. Players with no real fetchPlayerStats() result are
// skipped entirely — no fabricated profile is ever created.
// Builds ONE player's profile object from real API-Tennis data (the same
// fields the profile page reads), plus the set of opponents discovered in that
// player's own fixtures. Returns { profile:null } when get_players yields
// nothing — an honest skip, never a fabricated profile. `insights` is left
// empty here and filled by the caller once the tour average is known.
// Rolling window (most-recent fixtures carrying W/UE) behind model layer #8's
// archetype-relative signal. Match-count based, not calendar (recent form beats
// a stale calendar window). Most players have FAR fewer W/UE matches than this
// cap because api-tennis only carries Winners/Unforced on Slams (+ the reviewed
// @ATP_Entry OCR corpus), so it is an upper bound, not a target.
const WUE_ROLLING_MATCHES = 20;
const WUE_MIN_MATCHES = 3; // below this the aggregate is too noisy to serve

// Aggregate one player's Winner/Unforced-error profile across their recent
// fixtures, for model layer #8 (winnerUE). api-tennis per-match W/UE is PRIMARY;
// the reviewed @ATP_Entry OCR corpus is the FALLBACK, resolved per fixture and
// NEVER mixed within a single fixture (identical rule to attachWue /
// extractProgressionMetrics). Total Points Won — a point count on every stat
// sheet, present even when W/UE is absent — is the pooled rate denominator, so
// pairing it with OCR-sourced W/UE does not mix W/UE sources. Pools raw counts
// (not a mean of per-match ratios) so a long match weighs proportionally.
// Returns { winnersRate, unforcedRate, ratio, matches, source } | null.
function aggregatePlayerWue(fixtures, playerKey, playerName) {
  if (!Array.isArray(fixtures)) return null;
  const sorted = [...fixtures].sort((a, b) =>
    String(b.event_date || '').localeCompare(String(a.event_date || '')));
  let sumW = 0, sumUE = 0, sumTP = 0, n = 0;
  const sources = new Set();
  for (const f of sorted) {
    if (n >= WUE_ROLLING_MATCHES) break;
    if (!Array.isArray(f.statistics) || f.statistics.length === 0) continue;
    const matchStats = f.statistics.filter(s => s.stat_period === 'match');
    if (matchStats.length === 0) continue;

    // api-tennis PRIMARY: this fixture's own Winners + Unforced errors rows.
    // On ATP-250s those rows are absent (0% coverage) → source stays null → OCR.
    const wStat = findMatchStat(matchStats, playerKey, 'Points', 'Winners');
    const ueStat = findMatchStat(matchStats, playerKey, 'Points', 'Unforced errors');
    let winners = null, unforced = null, source = null;
    // Both counts must be SENT. A null value (not sent, or the untracked
    // placeholder nulled by sanitizeFixture) is absent, not 0 — it falls through
    // to the OCR fallback exactly like a missing row, and never enters n or the
    // pooled sums.
    const wN = wStat ? parseCount(wStat.stat_value) : null;
    const ueN = ueStat ? parseCount(ueStat.stat_value) : null;
    if (wN != null && ueN != null) {
      winners = wN;
      unforced = ueN;
      source = 'api-tennis';
    } else {
      // @ATP_Entry OCR FALLBACK — only when api-tennis carries neither value.
      const isP1 = String(f.first_player_key) === String(playerKey);
      const oppName = isP1 ? f.event_second_player : f.event_first_player;
      const fb = lookupWue(f.tournament_name, playerName, oppName);
      if (fb && Number.isFinite(fb.winners) && Number.isFinite(fb.unforcedErrors)) {
        winners = fb.winners; unforced = fb.unforcedErrors; source = 'ATP_Entry_OCR';
      }
    }
    if (source == null) continue;

    const tpStat = findMatchStat(matchStats, playerKey, 'Points', 'Total Points Won');
    const totalPts = tpStat && tpStat.stat_total > 0 ? parseInt(tpStat.stat_total, 10) : null;
    if (!totalPts) continue; // keep pooled rates coherent

    sumW += winners; sumUE += unforced; sumTP += totalPts; n++;
    sources.add(source);
  }
  if (n < WUE_MIN_MATCHES || sumUE <= 0 || sumTP <= 0) return null;
  const source = sources.size === 1 ? [...sources][0] : 'mixed';
  return {
    winnersRate: Math.round((sumW / sumTP) * 10000) / 10000,
    unforcedRate: Math.round((sumUE / sumTP) * 10000) / 10000,
    ratio: Math.round((sumW / sumUE) * 1000) / 1000,
    matches: n,
    source,
  };
}

// TEN-372 (founder, 2026-10-01: "one spelling on his card and his profile").
// A card's name is the fixture's event_first/second_player; get_players'
// player_name is a second, worse form of the same player — measured 1 Oct, it
// disagreed with the fixture form for 78 of 1,769 players ("B. Yunchaokete" for
// Y. Bu, "T. Barrios" for T. Barrios Vera, "C. O&apos;Connell", ". A. Nedic",
// "T. BERARD"). So the profile takes his name from his most recent fixture —
// the spelling his card carries, even right after api-tennis renames him.
// Null when he has no fixtures.
function profileNameFromFixtures(fixtures, key) {
  const k = String(key);
  let best = null, bestDate = '';
  for (const f of fixtures || []) {
    const nm = String(f.first_player_key) === k ? f.event_first_player
      : String(f.second_player_key) === k ? f.event_second_player : null;
    const t = String(nm || '').trim();
    const d = String(f.event_date || '') + ' ' + String(f.event_time || '');
    if (t && (best === null || d > bestDate)) { best = t; bestDate = d; }
  }
  return best;
}

// get_players escapes apostrophes ("C. O&apos;Connell"); the fallback name must not.
function decodeHtmlEntities(s) {
  return s.replace(/&apos;|&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

async function buildOneProfile(key, name, surfaceMap) {
  const currentYear = new Date().getFullYear();
  const playerStats = await fetchPlayerStats(key);
  if (!playerStats) return { profile: null, opponents: [] };

  const [currentFixtures, prevFixtures] = await Promise.all([
    fetchPlayerFixturesForYear(key, currentYear),
    fetchPlayerFixturesForYear(key, currentYear - 1),
  ]);
  const allFixtures = [...currentFixtures, ...prevFixtures];

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 371); // 53 weeks, safely covers a full 52-week window
  const last52WeeksFixtures = allFixtures.filter(f => new Date(f.event_date) >= cutoff);

  const aggBySurface = { All: aggregateStatsFromFixtures(last52WeeksFixtures, key) };
  for (const surface of ['grass', 'hard', 'clay']) {
    const label = surface[0].toUpperCase() + surface.slice(1);
    const onSurface = allFixtures.filter(f => fixtureSurface(f, surfaceMap) === surface);
    aggBySurface[label] = aggregateStatsFromFixtures(onSurface, key);
  }

  const dna = {};
  for (const label of ['All', 'Grass', 'Hard', 'Clay']) dna[label] = computeDnaScores(aggBySurface[label]);

  const currentRow = seasonRowFromFixtures(currentFixtures, key, currentYear, surfaceMap);
  const currentYearRecord = currentRow?.total || { won: 0, lost: 0 };
  const currentYearWinRate = (currentYearRecord.won + currentYearRecord.lost) > 0
    ? Math.round((currentYearRecord.won / (currentYearRecord.won + currentYearRecord.lost)) * 1000) / 10
    : null;

  const surfaces = {};
  for (const surface of ['grass', 'hard', 'clay']) {
    const label = surface[0].toUpperCase() + surface.slice(1);
    surfaces[label] = { record: surfaceRecord(playerStats, surface), agg: aggBySurface[label] };
  }

  const seasonTrend = [currentRow, ...yearlyBreakdown(playerStats)]
    .filter(Boolean)
    .filter(row => parseInt(row.year, 10) >= currentYear - 5)
    .sort((a, b) => parseInt(a.year, 10) - parseInt(b.year, 10))
    .map(row => ({
      year: row.year,
      winRate: (row.total.won + row.total.lost) > 0
        ? Math.round((row.total.won / (row.total.won + row.total.lost)) * 1000) / 10
        : null,
    }));

  // The broad all-tier fixture list (currentYear-5..now) that backs BOTH the
  // Career-record counts and the Career-record drill-down rows. Memoized, and
  // already fetched below for recentForm — this is not an extra call.
  const allTierFixtures = await fetchRecentSinglesFixtures(key);

  // Full-career year-by-year W-L (per surface + total) for the Player Profile
  // "Career record" table. recentForm.matches is capped below to current-year +
  // last-10, so the table CANNOT be derived from it (that collapses every
  // player's career to the current season) — it reads this field instead.
  //
  // These counts are tallied by buildAllTierYearly from `allTierFixtures`, the
  // SAME fixtures playerMatchHistory turns into careerMatches below. That is the
  // whole point: for every year in the fixture window, the number in the table
  // equals the number of rows the drill-down lists, by construction. It used to
  // be `[currentRow, ...yearlyBreakdown(playerStats)]` — the provider's own
  // season aggregate — which is a different population from the rows and so
  // disagreed with the list in both directions (Rublev 2025 clay: 8-6 in the
  // table against 16 rows on file).
  //
  // Pre-window years (< currentYear-5) still fall back to the provider aggregate
  // inside buildAllTierYearly, flagged allTier:false; their rows come from the
  // TML archive and are attached after the fact — see attachCareerHistory().
  const careerByYear = buildAllTierYearly(allTierFixtures, key, playerStats, currentYear, surfaceMap);

  // Row-level twin of careerByYear over the same fixtures. Stripped out of the
  // published profile and written to its own per-player shard (see writeCareerHistoryShards).
  const careerMatches = playerMatchHistory(allTierFixtures, key, currentYear, surfaceMap);

  // The Player Profile page reads current-season matches (season tiles + the
  // expandable "all results this season" list) and the ribbon's last 18 Form rows
  // from recentForm — never older history. So the stored list is capped to the
  // current season + the last 18 Form-rule rows (capRecentFormMatches) instead of
  // the full ~5-year all-tier window, the single biggest driver of
  // player-profiles.json size. matches.json's Form tab uses its own field, untouched.
  const _recentForm = recentFormFromFixtures(allTierFixtures, key, surfaceMap);
  const recentFormCapped = {
    ..._recentForm,
    matches: capRecentFormMatches(_recentForm.matches, currentYear),
  };

  const profile = {
    key,
    // TEN-372: the profile name is the player's own name in his api-tennis
    // fixtures — the exact string his card shows — never the seeded name.
    name: profileNameFromFixtures([...allFixtures, ...allTierFixtures], key)
      || decodeHtmlEntities(String(playerStats.player_name || '').trim()) || name,
    country: playerStats.player_country || null,
    age: computeAgeFromBday(playerStats.player_bday),
    rank: atpRankByKey.get(String(key)) ?? null, // TEN-133: live get_standings place, joined by player_key
    titlesThisYear: titlesForYear(playerStats, currentYear),
    titlesCareer: titlesCareer(playerStats),
    kpis: {
      All: { record: currentYearRecord, winRate: currentYearWinRate },
      Grass: { record: surfaces.Grass.record, winRate: surfaces.Grass.record.winRate },
      Hard: { record: surfaces.Hard.record, winRate: surfaces.Hard.record.winRate },
      Clay: { record: surfaces.Clay.record, winRate: surfaces.Clay.record.winRate },
    },
    dna,
    statsAll: aggBySurface.All?.stats || null,
    samplesAll: aggBySurface.All?.samples || null,
    // Model layer #8 (winnerUE) input: archetype-relative W/UE aggregate over the
    // player's recent W/UE-carrying fixtures. null for the ~all-250 population
    // that has no api-tennis W/UE and no OCR card → layer #8 self-hides for them.
    wue: aggregatePlayerWue(allTierFixtures, key, name),
    surfaces,
    // Recent form uses its own broad all-tier fetch (see fetchRecentSinglesFixtures),
    // NOT the ATP-only allFixtures used for the season/DNA/surface aggregates above.
    // Capped above to current-year + last-10 (all the profile UI reads).
    recentForm: recentFormCapped,
    seasonTrend,
    careerByYear,
    careerMatches,
    insights: [], // filled in by the caller, once tourAverage is known
  };

  // Opponents this player has actually faced (1st-degree only, no recursion),
  // taken straight from the fixtures we already fetched — keyed by their real
  // player_key, named from the fixture. Used to widen the searchable pool.
  const opponents = [];
  for (const f of allFixtures) {
    const isFirst = String(f.first_player_key) === String(key);
    const oppKey = isFirst ? f.second_player_key : f.first_player_key;
    const oppName = isFirst ? f.event_second_player : f.event_first_player;
    if (oppKey && oppName) opponents.push([String(oppKey), oppName]);
  }

  return { profile, opponents };
}

// Opponent-profile cache. Seed players (today's matches) are always rebuilt
// fresh; their 1st-degree opponents — a much larger, slow-changing pool — are
// profiled once and reused for OPPONENT_PROFILE_MAX_AGE_MS. Because a built
// opponent is cached (and not rebuilt until it expires), its build cost is a
// one-time cost, NOT a per-run cost — so the per-run cap is set high enough to
// backfill the whole current opponent set in a single run. That way every
// player a seed player has faced becomes searchable right away instead of
// trickling in over several runs; the cap now only guards against a
// pathologically large opponent set appearing at once.
const PLAYER_PROFILE_CACHE_PATH = 'player-profiles-cache.json';
const OPPONENT_PROFILE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_OPPONENT_BUILDS_PER_RUN = 400;

// ---------------------------------------------------------------------------
// THE PUBLISH FLOOR (TEN-243, founder-ruled 2026-09-21 — shape (c))
//
// Before this, the profile publish step was `cp profiles/*.json _site/profiles/
// 2>/dev/null || true`: no gate at all. A run that wrote 12 shards of 708, or
// zero, published them and reported success. That is TEN-219's failure mode.
//
// Two levels, because one cannot cover both cases:
//
//   BACKSTOP  an absolute minimum. Catches the catastrophic collapse without
//             reference to any prior state, so it still binds when the prior
//             state is itself missing or wrong.
//   RATIO     0.9 of the roster we last published. Catches the partial
//             truncation a fixed number goes blind to once the roster grows.
//
// DERIVED, NOT A LITERAL 300. The backstop is only safe BECAUSE the cap above
// is 400: the worst legitimate run is the first after a schema bump, which
// writes seed + MAX_OPPONENT_BUILDS_PER_RUN and nothing else. Write 300 as a
// literal and someone lowering the cap to 200 leaves a floor that blocks every
// post-bump run afterwards, for a reason nothing in the file explains.
const PROFILE_ROSTER_BACKSTOP = Math.floor(MAX_OPPONENT_BUILDS_PER_RUN * 0.75); // 300
const PROFILE_ROSTER_RATIO = 0.9;

// THE EXEMPTION. A schema bump deliberately writes far below the ratio: every
// cached profile is at the old version, and pass 2 OMITS a wrong-schema profile
// rather than serving a half-empty ghost of it. Measured on the v14 -> v15 bump:
// 560 of 708 = 79%, a run working exactly as designed that any ratio worth
// having would have blocked.
//
// So the ratio is suspended when the run saw wrong-schema cache entries. The
// signal is the same object as the condition it exempts: non-zero exactly while
// the cache predates the code, zero on the run where convergence completes.
// Nothing to set, nothing to expire, no flag to leave on.
//
// THE CORRUPTED-CACHE CASE IS THE BACKSTOP'S JOB — deliberate, not missed. A
// cache that decompresses with a junk `v` reads as entirely wrong-schema and
// opens this exemption with no bump having happened. Accepted: the backstop does
// not move, so such a run still cannot publish a collapsed roster. The exemption
// relaxes the ratio only, never the backstop.
//
// Pure and exported, so both directions can be driven from a test without a
// pipeline run: one control that FIRES when the cache is intact and the count
// collapses, one that stays SILENT through a legitimate convergence.
// The reference roster the ratio is measured against. Named and exported
// because CHOOSING THE STORE is the part that goes wrong: the first cut of this
// read `player-profiles.json`, which is the EAGER subset (428 entries against
// 561 deployed with a profile on 2026-09-21) — two different populations either
// side of one comparison, and a ratio ~25% too lenient with nothing saying so.
function lastPublishedRosterCount(root) {
  const file = (root ? root + '/' : '') + 'player-profiles-cache.json.gz';
  try {
    const gz = JSON.parse(require('zlib').gunzipSync(fs.readFileSync(file)).toString('utf8'));
    return Object.keys(gz.players || {}).length;
  } catch {
    // Absent or unreadable -> no ratio, backstop only. Never a guessed default.
    return 0;
  }
}

function profileRosterFloorVerdict({ written, lastPublished, wrongSchemaRejections }) {
  const exempt = wrongSchemaRejections > 0;
  if (written < PROFILE_ROSTER_BACKSTOP) {
    return {
      ok: false, reason: 'backstop', exempt,
      detail: `wrote ${written} profile(s), below the absolute backstop of ${PROFILE_ROSTER_BACKSTOP} `
        + `(= floor(MAX_OPPONENT_BUILDS_PER_RUN ${MAX_OPPONENT_BUILDS_PER_RUN} x 0.75)). The backstop binds `
        + `regardless of wrong-schema rejections (${wrongSchemaRejections}).`,
    };
  }
  // No reference roster means no ratio to apply — a first run, or a clone with
  // no prior store. Say so rather than inventing a denominator.
  if (!(lastPublished > 0)) {
    return { ok: true, reason: 'backstop-only', exempt, detail: 'no prior roster to compare against' };
  }
  if (exempt) {
    return {
      ok: true, reason: 'ratio-suspended', exempt: true,
      detail: `${wrongSchemaRejections} cache entr(ies) rejected as wrong-schema, so the store is mid-convergence `
        + `by definition and the ratio is suspended. Backstop ${PROFILE_ROSTER_BACKSTOP} still binding.`,
    };
  }
  const need = Math.floor(lastPublished * PROFILE_ROSTER_RATIO);
  if (written < need) {
    return {
      ok: false, reason: 'ratio', exempt: false,
      detail: `wrote ${written} profile(s), below ${PROFILE_ROSTER_RATIO} x ${lastPublished} last published (= ${need}), `
        + `and NO cache entry was rejected as wrong-schema — so this is not a schema convergence, it is a truncated run.`,
    };
  }
  return { ok: true, reason: 'pass', exempt: false, detail: `${written} >= ${need} (${PROFILE_ROSTER_RATIO} x ${lastPublished})` };
}

// TEN-206: how deep into the live ATP ranking the per-player shard roster goes.
// Players already in the profile cache are kept regardless of rank, so this only
// governs how many NEW ranked players get pulled in. 400 covers everyone a
// member realistically searches while bounding the initial fill to ~2 runs at
// the shared build cap above; the full 2,342-row standings list stays findable
// through player-index.json either way.
const MAX_SHARD_RANK = 400;
// How much profile-building the shard pass may do in ONE run. This is a HARD
// safety bound, not a tuning knob: pipeline.yml sets timeout-minutes: 30, and
// the July 2026 run that built 400 profiles took 1,814s — 30.2 minutes. It
// survived only because it ran under launchd. Reaching that cap inside Actions
// kills the job, and a killed job writes NOTHING, so the whole board goes stale
// — a far worse regression than the search gap this fixes. 60 builds is ~300 API
// calls, a few minutes, and the pool still drains in a handful of runs.
const MAX_SHARD_BUILDS_PER_RUN = 60;
// Belt to that braces: latency, not count, is what actually burns the clock, so
// the pass also stops on wall time regardless of how many it managed.
const SHARD_BUILD_BUDGET_MS = 6 * 60 * 1000;

// What the profile cache should hold after a shard rebuild attempt (TEN-206).
// Pure so it can be tested without the network; the rule it encodes is a
// data-loss guard, not a formatting choice.
//
// The shard roster is seeded FROM this cache, so writing `null` over a profile
// we already hold drops that player out of shardPool on every later run. Anyone
// outside the MAX_SHARD_RANK window has no other route back in — one transient
// API failure would evict him permanently. So a failed rebuild keeps the old
// profile and just restamps the clock; only a player we hold nothing for is
// negative-cached.
function nextShardCacheEntry(cached, profile, nowIso) {
  if (profile) return { builtAt: nowIso, v: PROFILE_SCHEMA_VERSION, profile };
  if (cached && cached.profile) return { ...cached, builtAt: nowIso };
  return { builtAt: nowIso, v: PROFILE_SCHEMA_VERSION, profile: null };
}

// Bump whenever a change alters the CONTENT of a built profile (a stat formula,
// a new/removed field, a cap). The TTL above only answers "is this data old?" —
// it cannot answer "was this built by the current code?", so without this a
// cached opponent keeps serving numbers from the old formula for up to 14 days
// while seed players (rebuilt every run) show the new ones. That split is what
// hid the doubled ace counts: fixing the aggregator moved today's players and
// left ~370 cached profiles wrong, with nothing to signal why.
// v2 = match-level-only stat aggregation (count stats were doubled before).
// v3 = case-insensitive stat-name matching (1st/2nd Serve Points Won and
//      Unforced Errors silently dropped every 2026 match before).
// v4 = per-stat denominator for count averages (Winners/Unforced Errors were
//      divided by every match on file, not just the ~66% that carry them) plus
//      rejection of impossible feed rows (won > total).
// v5 = per-stat sample sizes (samplesAll) persisted alongside the numbers, so a
//      percentage off a handful of attempts can be held back instead of read as
//      a rate. Load-bearing: computeTourAverage now filters on samplesAll, and a
//      cached v4 profile has none — it would silently drop out of the benchmark.
// v6 = careerByYear (full-career year-by-year W-L) plus the surface-specific
//      recent-form insight. Both are built in buildOneProfile, so a cached v5
//      opponent carries neither: its Career-record table falls back to the
//      recentForm path (capped to the current season → collapses to one row,
//      the "no data" report) and it keeps the old vague "Mixed recent form".
//      Seed players rebuild every run so they were already correct; without
//      this bump the other ~370 stayed wrong for up to 14 days.
// v7 = careerByYear re-sourced from the all-tier FIXTURES (buildAllTierYearly)
//      instead of the provider's season aggregate, plus careerMatches — the
//      row-level twin over the same fixtures. A v6 profile has counts from one
//      population and rows from another, which is exactly the table-vs-list
//      disagreement this version removes; and it has no careerMatches at all, so
//      its Career-record drill-down would fall back to the current season only.
//      Seed players rebuild every run; without this bump the other ~370 keep the
//      mismatched pair for up to 14 days.
// v8 = adds profile.wue (aggregated Winner/UE ratio for model layer #8). Without
//      this bump, cached v7 profiles carry no wue field, so layer #8 self-hides
//      for every non-seed player until the cache ages out — the same ~370-player
//      strand this version counter exists to prevent.
// v10 = record-by-tournament set scores flipped to player-first orientation
//       (fetchPlayerCareerHistory) — forces rebuild so the fix + post-22-Jul
//       editions (Canada, Cincinnati, ...) reach all cached opponents.
// v12 = playerMatchHistory (the careerMatches feeding the Record-by-season drill
//       shard) now classifies qualifying rows and relabels them "Qualifying"
//       (TEN-89, interaction 0c006daf). careerMatches lives inside the cached
//       profile, so without this bump the ~370 cached opponents keep the raw
//       "Final"/"Semi-finals" qualifying labels until the cache ages out.
// v13 = the qualifying re-label net (v12) now groups editions on the feed's
//       tournament_key, not the canonical display id, so a same-city Challenger
//       and Masters (both "Rome") no longer merge into one edition bucket and the
//       first-loss net can no longer strip the Challenger's genuine deep-round
//       wins to "Qualifying" (TEN-89 re-key, founder ruling 2026-08-28). Bumped
//       so the ~370 cached opponent profiles rebuild with the corrected labels
//       instead of serving the stripped careerMatches until they age out.
// v15 = TEN-244. FORCES THE PROFILE-CACHE REBUILD so the per-set `sets`,
//       `incomplete` and `altFormat` fields reach every cached opponent at once
//       instead of over the 14-day TTL. Founder-authorised 2026-09-21.
// v16 = walkover rows (founder 2026-10-22): careerMatches now carries every flagged walkover and recentForm a
//       `walkovers` list; a cached profile built before this has neither. Founder-ordered rebuild ("bump the profile
//       cache version so no stored profile keeps the stripped rows") — the cost note below applies unchanged.
const PROFILE_SCHEMA_VERSION = 16;

// ─── WHY v15 EXISTS, AND WHAT IT COSTS — read this before bumping again ──────
//
// This was held from 2026-09-20 to 2026-09-21 on a measured risk, and the thing
// that released it was NOT a change in the risk. It was the founder telling me
// the dashboard carries no members yet: every argument for waiting was about
// protecting a member from a wrong number, and there is no member to protect.
// The data-integrity rule is untouched — dashes stay dashes, counts stay
// visible — only the timing caution moved.
//
// THE RISK IS STILL REAL, so it is written here rather than deleted:
//   - Pass 2 has a 400-build count cap and NO wall-clock guard, and this file's
//     own note at MAX_OPPONENT_BUILDS_PER_RUN records 400 builds taking 1,814 s
//     = 30.2 min against pipeline.yml's `timeout-minutes: 30`. A killed job
//     writes NOTHING. The first post-bump run is precisely the run that has to
//     rebuild the whole pool, so it is the run most likely to be killed.
//   - Pass 2b is capped at MAX_SHARD_BUILDS_PER_RUN (60) plus a 6-minute
//     budget, so convergence is ~6 runs, not the two a count-only reading
//     suggests.
//   - A player not reached in a run is OMITTED, and writePlayerShardsAndIndex
//     unlinks `profiles/` before rewriting from the surviving set — so the
//     published roster shrinks for that run, and the deploy gate only asserts
//     n > 0, so it ships silently. That is TEN-219's failure mode, and it is
//     STILL OPEN: the inadequate floor is reported to the founder separately
//     and is his call, not something this bump fixed.
//
// So if you are reading this because the roster dropped: that is the known
// cost, it was accepted knowingly on a members-free dashboard, and the next
// run refills it. Do not bump this again on a dashboard that has members
// without re-reading all three bullets above.

// Full-career tournament history. Each player's entire ATP-singles history is
// fetched in ONE get_fixtures call (date_start=2000-01-01) and reduced to a
// per-tournament career record. Cached in its own file with a 7-day TTL so the
// large opponent pool backfills over a few runs (up to
// MAX_TOURNAMENT_HISTORY_FETCHES_PER_RUN new/stale players per run) instead of
// one huge burst.
// TEN-169: the 7-day TTL must NOT apply to SEED players (anyone in today's
// fixtures). An active player's career record changes match-to-match, and the
// five Grand-Slam boxes are derived from this same history — so a seed player
// served from a mid-tournament cache freezes both. This dropped Tien's US Open
// '26 R32 win over Mensik (2026-09-06) and froze his slam boxes at the R64
// state for up to 7 days. See historyCacheFresh(): seed players are always
// refetched; opponents keep the TTL + per-run cap.
const TOURNAMENT_HISTORY_CACHE_PATH = 'player-tournament-history.json';
const TOURNAMENT_HISTORY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (opponent pool)
const MAX_TOURNAMENT_HISTORY_FETCHES_PER_RUN = 250;
// TEN-169: SEED players (in today's fixtures) are actively playing — their career
// record, and the five Grand-Slam boxes derived from it, change match-to-match. A
// 7-day TTL froze them mid-tournament (Tien's US Open '26 R32 win over Mensik
// never appeared). They get a short TTL instead so a completed match surfaces on
// the record card within the hour, while the pipeline (every 15 min) still reuses
// the cache most runs rather than refetching every player's full career each time.
const SEED_TOURNAMENT_HISTORY_MAX_AGE_MS = 60 * 60 * 1000; // 1 hour (active players)
// TEN-169: is a player's cached career history safe to serve as-is this run?
// Seed players use the short 1-hour TTL; the opponent pool keeps the 7-day TTL.
// Either way a wrong/absent schema version or missing timestamp forces a refetch.
// Pure + exported so the seed-freshness invariant is regression-locked
// (tools/test-history-freshness.js) and can't silently revert.
function historyCacheFresh(cached, now, isSeed) {
  if (!(cached && cached.builtAt && cached.v === TOURNAMENT_HISTORY_SCHEMA_VERSION)) return false;
  const ttl = isSeed ? SEED_TOURNAMENT_HISTORY_MAX_AGE_MS : TOURNAMENT_HISTORY_MAX_AGE_MS;
  return (now - new Date(cached.builtAt).getTime()) < ttl;
}
// Bump when the record-by-tournament derivation changes so cached history is
// invalidated instead of waiting out the 7-day TTL. v2: pre-match walkover a
// player GAVE no longer counts as a loss (founder ruling 2026-08-04, TEN-8).
// v3 (TEN-89): Slam qualifying rows the event_qualification flag misses are
// reclassified to 'Q'; retirement/walkover flags carried per match. Bumping the
// version busts the 7-day history cache so every player rebuilds with the fix.
// v4 (TEN-89, 2026-08-28): the qualifying tagger was WIN-ONLY, so qualifying
// LOSSES (0-2, 1-2) kept main-draw round codes and leaked into every Slam box.
// The widened tagger lives inside fetchPlayerCareerHistory (cached under this
// version), and deriveSlamBoxes reads that cached history — so without this bump
// the v3-cached histories keep the leaked QF/SF-coded losses and the boxes stay
// wrong for up to 7 days. Bumping to 4 forces every player to re-tag.
// v5 (TEN-157): the Slam set-count net no longer overrides a "1/N-finals"
// main-draw round to 'Q'. A profile cached DURING a Slam match — when the feed
// had already declared a winner but event_final_result still lagged at a <3-set
// score (e.g. "2 - 1") — froze a real main-draw round as 'Q' for up to 7 days
// (Blockx def. Trungelliti, US Open '26 R64). Bumping to 5 busts every cached
// history so the corrected labels rebuild against the now-settled feed instead
// of serving the stale 'Q' until it ages out.
// v6 (TEN-157/TEN-158, 2026-09-06): fetchPlayerCareerHistory now (a) skips
// NON-FINAL fixtures so a live in-play snapshot can never freeze a transient
// label into the career history (the root cause the v5 point patch left open —
// v5 only stopped the Q, not the frozen "2 - 1" score / missing later rounds),
// and (b) guards the structural first-loss net with the '1/N-finals' main-draw
// certifier, parity with the set-count net (v5) and the record-by-season twin.
// Bumping to 6 busts every cached history so the corrected rows rebuild.
// v7 (founder 2026-10-22): walkover rows listed in each edition, walkover-only editions kept with the round reached.
// v8 (founder 2026-10-30): the single qualifying rule (h2h-core qualifyingByMainDraw) — a word-round fixture before his
// first "1/N-finals" round of the edition is 'Q' (Ofner, Wimbledon 2021 read "Final" for a qualifying final). Busts the cache.
// v9 (founder 2026-11-15): a season-ending Finals' group-stage match with no round is kept as 'RR' (Fritz's Turin 2022 and
// 2024 round robins were missing). Busts the cache so every history rebuilds with them.
// v10 (2026-11-16): a team-event tie with no round (api-tennis sends every Davis Cup World Group / Group I-IV rubber with an
// empty round) is kept as 'RR' like the Finals group stage — 58 profiled players had no Record per tournament at all
// (their only tour-level matches are Davis Cup ties) and Zverev lost his 2025-26 ties. Busts the cache.
const TOURNAMENT_HISTORY_SCHEMA_VERSION = 10;

// Round depth ranking (higher = deeper run). Used to derive each player's best
// result at a tournament. Covers both the word forms ("Quarter-finals") and the
// fraction forms ("1/4-finals") the API returns across seasons.
const ROUND_RANK = {
  F: 7, SF: 6, QF: 5, R16: 4, R32: 3, R64: 2, R128: 1, R256: 0,
};
// Grand-Slam canonical display names (best-of-five main draws). Used to
// reclassify api-tennis's mislabelled Slam qualifying rows (TEN-89 Bug A):
// the feed serves the qualifying draw under the SAME tournament_key as the
// main draw, tags it with the qualifying bracket's own "QF/SF/Final" and leaves
// event_qualification=null, so the qualifying "Final" win would otherwise stamp
// a false main-draw title. canonicalTournament folds Roland Garros into
// "French Open"; the extra alias is defensive.
const GRAND_SLAM_NAMES = new Set(['Australian Open', 'French Open', 'Roland Garros', 'Wimbledon', 'US Open']);
// ─── TEN-244 · NextGen Finals are a DIFFERENT format, not a shorter one ──────
// Founder ruling 2026-09-20: the NextGen Finals play best-of-five SHORT sets —
// first to four games, tiebreak at 3-3. The set COUNT therefore reads as an
// ordinary Bo5 while every GAMES-based figure sits on a different scale from
// the rest of the archive. Typing them Bo5 would be right on the set count and
// wrong on everything underneath it, so they leave the format-typed population
// entirely: excluded, counted, and visible (`altFormat: 'nextgen'` on the row).
//
// MATCHED ON TOURNAMENT IDENTITY, NEVER ON THE SCORELINE. A games heuristic
// ("nobody reached 6") also catches legitimate blowouts, and a name match is
// worse than it looks — measured 2026-09-20 there are FOUR live name strings
// for this one event in the fixtures feed and THREE more in the TML archive:
//   fixtures: 'Next Gen Finals - Milan' (2021, 2022)
//             'ATP Next Gen Finals - Milan' (2022, on three Cancelled rows)
//             'ATP Next Gen Finals - Jeddah' (2023, 2024)
//             'Next Gen Finals - Jeddah' (2025)
//   TML     : 'Next Gen Finals' · 'Next Gen ATP Finals' · 'NextGen Finals'
// and a substring match on "next gen" additionally catches "Next Generation
// Hardcourts" — the 2005-2008 Adelaide ATP 250, a best-of-THREE event that
// merely carried that sponsor name.
//
// The stable handle is the feed's own tournament_key. Verified 2026-09-20:
// key 2793 is carried by 75/75 NextGen fixtures across all five editions and
// both host cities, and it is a SINGLE entry in a 10,287-tournament
// get_tournaments catalog, so nothing else can wear it. Milan's other events
// are distinct keys (3683 ATP singles, 2505 Challenger).
//
// CORROBORATED IN-REPO, not only by a live read: tools/points-at-risk/
// atp-tier-map-v1.json already carries `events.Jeddah = {tier:"NextGenFinals",
// confirmed:true, tournament_keys:[2793], source_url:".../next-gen-atp-finals/
// 7696/overview"}`. Note the ATP's own event id in that URL is 7696 — the same
// number as the TML tourney_id suffix below, so the two handles cross-check
// against each other and against a founder-confirmed map. That map's
// confirmed_seasons are 2025-2026 only, so it corroborates Jeddah; the Milan
// editions rest on the live get_fixtures read recorded above.
//
// If either handle ever needs changing, change BOTH and say so — they are two
// copies of one fact, and this comment is the only thing binding them.
//
// The archive half keys on TML's own tourney_id suffix instead — see
// career-backfill.js, ARCHIVE_ALT_FORMAT_TOURNEY_IDS.
const NEXTGEN_TOURNAMENT_KEY = '2793';
// TEN-89 tour-wide (interaction 358dd5c0): round-robin / team events legitimately
// contain a WIN after a (group-stage or bronze-match) LOSS, so the qualifying-merge
// structural net below must NOT fire on them. Hand-checked against live data (56
// single-elim events fixed, 0 legit round-robin edition touched). This name test
// is only needed for events that carry no `RR` round code — the Olympics
// (bronze-medal match) and the year-end Finals under their short label; every real
// team cup in the data already carries `RR` rounds and is caught structurally
// below. So the team cups are matched by SPECIFIC name, deliberately NOT a bare
// `\bcup\b` — a broad "cup" would wrongly exempt a single-elimination event merely
// named "… Cup" (e.g. the Kremlin Cup, an ATP 250 through 2021) and hide its
// qualifying merges. `\bfinals\b` catches the ATP Finals as just "Finals"/"Tour
// Finals" (never a city); `masters cup` is the pre-2009 year-end event.
const ROUND_ROBIN_NAMES = /davis cup|atp cup|united cup|world team|world cup|billie jean|laver|hopman|tour finals|atp finals|nitto|next ?gen|olympic|\bfinals\b|masters cup/i;
// Full-word labels for a finish/round code (used for edition finish badges and
// the tournament-level "best result").
const ROUND_FULL = {
  F: 'Final', SF: 'Semi-final', QF: 'Quarter-final',
  R16: 'Round of 16', R32: 'Round of 32', R64: 'Round of 64',
  R128: 'Round of 128', R256: 'Round of 256',
};
function careerRoundShort(round) {
  if (!round) return '';
  let r = String(round);
  if (r.includes(' - ')) r = r.split(' - ').pop();
  r = r.trim();
  const frac = r.match(/1\/(\d+)/);
  if (frac) {
    const map = { '2': 'SF', '4': 'QF', '8': 'R16', '16': 'R32', '32': 'R64', '64': 'R128', '128': 'R256' };
    return map[frac[1]] || r;
  }
  if (/semi[-\s]?final/i.test(r)) return 'SF';
  if (/quarter[-\s]?final/i.test(r)) return 'QF';
  const ro = r.match(/round of (\d+)/i);
  if (ro) {
    const m = { '16': 'R16', '32': 'R32', '64': 'R64', '128': 'R128', '256': 'R256' };
    return m[ro[1]] || ('R' + ro[1]);
  }
  if (/final/i.test(r)) return 'F';
  return r;
}
function normalizeTournamentName(name) {
  return String(name || '').replace(/^(ATP|WTA|ITF|Challenger)\s+/i, '').trim();
}

// Fetches a player's entire ATP-singles career in one get_fixtures call and
// reduces it to a per-tournament career record with a round-by-round path for
// every edition (who he beat / lost to, with scores). Returns an array sorted
// by total matches desc, or null if the API gave nothing. No fabrication: only
// completed matches with a real winner and round are counted. Each entry:
//   { name, won, lost, firstYear, lastYear, titles, bestResult, bestYears[],
//     editions: [ { year, finish, finishWon,
//       matches: [ { res:'W'|'L', round, opp, oppKey, score } ] } ] }  // newest first
// The season-ending Finals (ATP Finals in any spelling, Next Gen Finals) — never a team event's finals.
const TOUR_FINALS_RR = /^(?!.*\b(davis|cup|billie|laver|hopman|olympic)).*(\b(atp\s+|tour\s+|nitto\s+)?finals\b|next\s?gen)/i;
async function fetchPlayerCareerHistory(playerKey) {
  const stop = new Date().toISOString().split('T')[0];
  const url = `${API_TENNIS_BASE}?method=get_fixtures&APIkey=${API_TENNIS_KEY}&date_start=2000-01-01&date_stop=${stop}&event_type_key=265&player_key=${playerKey}`;
  let data;
  try {
    const res = await fetch(url);
    data = await res.json();
  } catch (e) { return null; }
  if (!data || !data.success || !Array.isArray(data.result)) return null;
  sanitizeFixtures(data.result);

  // The single qualifying rule (founder 2026-10-30): his own fixtures of each edition (tournament_key + season), so a
  // word-round fixture before his first "1/N-finals" round there reads 'Q' (h2h-core qualifyingByMainDraw).
  const edRows = new Map();
  for (const f of data.result) {
    if (!f.tournament_round) continue;
    const ek = `${f.tournament_key}|${f.tournament_season || String(f.event_date || '').slice(0, 4)}`;
    if (!edRows.has(ek)) edRows.set(ek, []);
    edRows.get(ek).push({ date: f.event_date, round: f.tournament_round });
  }
  const byTournament = {};
  for (const f of data.result) {
    // Founder 2026-11-15 ("fix the ATP Finals record"): api-tennis sends a season-ending Finals' group-stage matches
    // with an EMPTY round (Fritz, Turin 2022 and 2024: Nadal, Ruud, Auger-Aliassime / Medvedev, Sinner, de Minaur), so
    // the round test below dropped every one and the edition read SF / F only. A round-robin Finals match with no round
    // is its round robin ('RR', exempt from the qualifying nets like every RR row). Team events are out of this rule.
    // 2026-11-16: the same for a team event's tie (Davis Cup, United Cup, ...: ROUND_ROBIN_NAMES) — its round is the tie.
    const rrFinals = !f.tournament_round && f.tournament_name
      && (TOUR_FINALS_RR.test(f.tournament_name) || ROUND_ROBIN_NAMES.test(f.tournament_name));
    if (!f.tournament_name || (!f.tournament_round && !rrFinals)) continue;
    // TEN-157/TEN-158 ROOT FIX: never derive a durable career-history row from a
    // NON-FINAL match. A live/in-play snapshot can carry a declared winner while
    // event_final_result still lags (e.g. "2 - 1" mid-3rd-set), which froze a real
    // main-draw R64 as 'Q' in the 7-day history cache (Blockx def. Trungelliti,
    // US Open '26). Only terminal statuses are real results. Mirrors the exact
    // filter its row-level twin playerMatchHistory already applies. Measured
    // 2026-09-06 across the feed's whole reach (2019+): every completed match
    // carries a terminal status, so this drops zero legitimate rows — the only
    // non-terminal rows are Cancelled and live in-play, neither a real result.
    if (!RECORD_STATUSES.includes(f.event_status)) continue;
    // Count qualifying-round matches too, so the per-tournament record matches
    // Flashscore and stays in lockstep with the Record-by-season table
    // (founder ruling 2026-08-04: same rules as Flashscore everywhere we show a
    // record). Qualifying rows are tagged 'Q' below and rank -1, so they add
    // to the W/L totals without ever inflating bestResult / titles.
    const isQualifying = f.event_qualification === 'True';
    if (f.event_winner !== 'First Player' && f.event_winner !== 'Second Player') continue;
    const isP1 = String(f.first_player_key) === String(playerKey);
    if (!isP1 && String(f.second_player_key) !== String(playerKey)) continue;
    const didWin = (f.event_winner === 'First Player' && isP1)
      || (f.event_winner === 'Second Player' && !isP1);
    // Key on canonical identity, not the raw display string, so city-named
    // editions of one event (Montreal/Toronto = Canadian Open, every Masters
    // 1000 = its bare city) resolve to a single record.
    const { id: tid, display: name } = canonicalTournament(f.tournament_name);
    if (!name) continue;
    const year = parseInt(f.tournament_season || (f.event_date || '').slice(0, 4), 10);
    if (!year) continue;
    let code = isQualifying ? 'Q' : rrFinals ? 'RR' : careerRoundShort(f.tournament_round);
    if (code !== 'Q' && !ROUND_ROBIN_NAMES.test(name)
        && H2H_QUAL_RULE({ date: f.event_date, round: f.tournament_round }, edRows.get(`${f.tournament_key}|${f.tournament_season || String(f.event_date || '').slice(0, 4)}`))) code = 'Q';
    const opp = (isP1 ? f.event_second_player : f.event_first_player) || '';
    const oppKey = isP1 ? f.second_player_key : f.first_player_key;
    // event_final_result is raw fixture order ("player1 sets - player2 sets"),
    // not self-first. When the profiled player is the second player, flip the
    // two set counts so the score reads player-first (mirrors buildH2HMatchList).
    let score = f.event_final_result || '';
    if (!isP1 && score.includes('-')) {
      const parts = score.split('-').map(s => s.trim());
      if (parts.length === 2) score = `${parts[1]} - ${parts[0]}`;
    }
    // TEN-89 Bug A: recover the Slam qualifying rows the event_qualification flag
    // misses. A completed Grand-Slam MAIN-DRAW match is best-of-five, so the
    // winner always takes 3 sets — the max set count is 3. Any completed match
    // served under the main-draw key whose winner took FEWER than 3 sets can only
    // be a best-of-three qualifying match, whether the profiled player WON it
    // (2-0, 2-1) or LOST it (0-2, 1-2). Reclassify it to 'Q' (rank -1) so it still
    // counts in W/L but never inflates titles/best-result.
    //
    // NOTE (2026-08-28, founder Bonzi US Open '21 card): the original test was
    // WIN-ONLY (`didWin && …`), so it retagged the qualifying WINS but left the
    // qualifying LOSSES (0-2, 1-2) reading as main-draw QF/SF/F. Those leaked into
    // every box — promoting a false best-result (a qualifying SF read as a real
    // one), inflating the record, and dragging the over-3.5 sample down with a
    // best-of-three "under 3.5" match. Dropping `didWin` and testing the winner's
    // set count (max of the two, orientation-safe) catches wins AND losses.
    // Retirements/walkovers are excluded: a main-draw match that stopped early can
    // legitimately show <3 winner sets and must stay main draw.
    const _isRet = f.event_status === 'Retired' || isAwarded(f);   // TEN-437: a default also stops early
    const _isWo = f.event_status === 'Walk Over';
    // TEN-157: a genuine main-draw round carries a "1/N-finals" label; a leaked
    // qualifying row carries the qualifying bracket's word label (QF/SF/Final).
    // Never let the best-of-three set-count heuristic override an unambiguous
    // main-draw round — a transient/non-final feed snapshot (winner declared,
    // event_final_result still lagging at e.g. "2 - 1") would otherwise mis-stamp
    // a real R64/R32 as 'Q' and freeze it in the 7-day history cache (Blockx def.
    // Trungelliti, US Open '26 R64, cached mid-match as 'Q'). Word-labeled
    // qualifying finals have no "1/N-finals" label, so this cannot regress TEN-89.
    const _isFracRound = /1\/\d+\s*-?\s*finals?/i.test(f.tournament_round || '');
    if (code !== 'Q' && !_isFracRound && GRAND_SLAM_NAMES.has(name) && !_isRet && !_isWo) {
      // Winner sets = max of the two, so this holds whichever way the score
      // string is ordered (defence-in-depth against any orientation regression).
      const sc = String(score).split('-').map((s) => parseInt(s.trim(), 10));
      const winnerSets = (sc.length === 2 && sc.every(Number.isFinite)) ? Math.max(sc[0], sc[1]) : NaN;
      if (Number.isFinite(winnerSets) && winnerSets < 3) code = 'Q';
    }

    // A pre-match walkover the player GAVE is not a loss (founder ruling
    // 2026-08-04). Keep the row so the edition still shows he REACHED that round
    // (its _rank drives the finish badge, e.g. Djokovic Paris '11 stays
    // "Quarter-final") and tag it 'WD' so the panel renders it neutrally, but
    // never count it in lost. _won stays false so it can never become a title.
    // TEN-313 (N2, 2026-09-28): a walkover RECEIVED is not a win either. Its row
    // stays 'W' with `walkover: true` — it still advances him a round and a final
    // walkover is still a title, as on the ATP site — but it never counts in won.
    // Every reader that recounts an edition skips `walkover` rows the same way.
    const walkoverGiven = _isWo && !didWin;
    let t = byTournament[tid];
    if (!t) {
      t = byTournament[tid] = {
        name, won: 0, lost: 0, firstYear: year, lastYear: year, _byEdition: {},
      };
    }
    if (!_isWo) { if (didWin) t.won++; else t.lost++; }
    if (year < t.firstYear) t.firstYear = year;
    if (year > t.lastYear) t.lastYear = year;
    if (!t._byEdition[year]) t._byEdition[year] = [];
    t._byEdition[year].push({
      res: didWin ? 'W' : (walkoverGiven ? 'WD' : 'L'), round: code, opp,
      oppKey: oppKey != null ? String(oppKey) : '', score,
      _rank: ROUND_RANK[code] != null ? ROUND_RANK[code] : -1, _won: didWin,
      // TEN-157: main-draw certifier carried onto the row so the structural
      // first-loss net below can never retag a genuine '1/N-finals' round to 'Q'
      // (scratch field; stripped by the output projection, mirrors the twin).
      _frac: _isFracRound,
      // TEN-89 Part 2: carry event_status so the "over 3.5 sets" box can exclude
      // retirements and walkovers, which distort the rate. Both are dropped from
      // the pipeline elsewhere; kept here for the profile editions only.
      ...(_isRet ? { ret: true } : {}),
      ...(_isWo ? { walkover: true } : {}),
    });
  }

  const list = Object.values(byTournament);
  if (!list.length) return null;

  for (const t of list) {
    const years = Object.keys(t._byEdition).map(Number).sort((a, b) => b - a);
    let titles = 0;
    let bestScore = -1, bestResult = '', bestYears = [];
    t.editions = years.map((y) => {
      // Order a year's matches earliest round → latest (final last).
      const ms = t._byEdition[y].slice().sort((a, b) => a._rank - b._rank);
      // TEN-89 Bug A (structural safety net). The per-match set-count test above
      // retags best-of-3 qualifying WINS, but a Slam qualifying final can carry a
      // 3-set score (e.g. Wimbledon 2021), which set-count misses. A player is
      // eliminated at their first main-draw LOSS, so any WIN at a round DEEPER
      // than that loss belongs to the earlier qualifying ladder served under the
      // same key. Retag those to 'Q'. Result/round based, so orientation-safe.
      //
      // TEN-89 tour-wide (interaction 358dd5c0, founder answered "yes"): this net
      // now runs for EVERY single-elimination event, not only Slams — the same
      // qualifying-merge shows up across ATP 250/500/1000 (feed serves qualifying
      // under the main-draw key). The set-count test above stays Slam-only (it
      // assumes best-of-five), but the structural net is format-agnostic. Only
      // round-robin / team events must be exempt, since a win after a group-stage
      // or bronze loss is legitimate there. Two-gate detection: an explicit name
      // allowlist (Olympics/year-end Finals carry no RR round) OR any edition that
      // contains an `RR` round code (catches an RR-format edition served under a
      // plain city name, e.g. Adelaide 2007). isSlam is a subset of !isRoundRobin.
      const isRoundRobin = ROUND_ROBIN_NAMES.test(t.name) || ms.some((m) => m.round === 'RR');
      if (!isRoundRobin) {
        let firstLossRank = Infinity;
        // Exclude 'Q' rows: a qualifying loss ranks -1 and would otherwise sort
        // first and retag every main-draw win. (ms is shallow→deep.)
        for (const m of ms) { if (m.res === 'L' && m.round !== 'Q') { firstLossRank = m._rank; break; } }
        if (firstLossRank !== Infinity) {
          for (const m of ms) {
            // TEN-157: never retag a certified main-draw round ('1/N-finals',
            // _frac) to 'Q' — parity with the set-count net above and the
            // record-by-season twin (founder ruling: no heuristic overrides an
            // authoritative main-draw signal).
            if (m._won && m.round !== 'Q' && !m._frac && m._rank > firstLossRank) { m.round = 'Q'; m._rank = -1; }
          }
        }
      }
      // The deepest-round match is where the player exited (or the final won).
      const deepest = ms.reduce((best, m) => (m._rank > best._rank ? m : best), ms[0]);
      const finishWon = deepest._won && deepest.round === 'F';
      if (finishWon) titles++;
      const finish = finishWon ? 'Won' : (ROUND_FULL[deepest.round] || deepest.round);
      // finishScore ranks a title (Won final) above a lost final.
      const finishScore = finishWon ? 8 : deepest._rank;
      if (finishScore > bestScore) { bestScore = finishScore; bestResult = finish; bestYears = [y]; }
      else if (finishScore === bestScore) { bestYears.push(y); }
      return {
        year: y, finish, finishWon,
        matches: ms.map((m) => ({
          res: m.res, round: m.round, opp: m.opp, oppKey: m.oppKey, score: m.score,
          ...(m.ret ? { ret: true } : {}),
          ...(m.walkover ? { walkover: true } : {}),
        })),
      };
    });
    t.titles = titles;
    t.bestResult = bestResult;
    t.bestYears = bestYears; // newest-first (years array already desc)
    delete t._byEdition;
  }

  list.sort((a, b) => (b.won + b.lost) - (a.won + a.lost));
  return list;
}

// TEN-89 Part 2 — the two Grand-Slam profile boxes (founder rulings 2026-08-27,
// interaction f7ebc630, accepted). Derived from the FINAL merged editions
// (API + TML backfill), so both figures cover the whole career.
//
//   profile.gsCareer = { won, lost }   W-L across all four majors, MAIN DRAW only
//     (qualifying rows — 'Q' from the Bug-A reclassification, or a raw 'Q1'/'Q2'/
//     'Q3' from an archive edition — are dropped), INCLUDING retirements and
//     walkover-received wins. This matches the official record: a retirement is a
//     real result and the tour counts a walkover received as a win. Only a
//     walkover the player GAVE ('WD', neither win nor loss) is left out.
//     Basis label on the page: "all four majors · main draw · incl. retirements".
//
//   t.over35 = { count, sample }   on each Grand-Slam tournament — how often this
//     player's matches at THIS major run past 3.5 sets (i.e. 4 or 5 sets in a
//     best-of-five main draw). MAIN DRAW only (qualifying is best-of-three, can't
//     be pooled) and COMPLETED matches only: retirements AND walkovers are
//     excluded because a match that stopped early tells you nothing about how long
//     it would have gone. Basis label: "main draw · completed matches only ·
//     retirements & walkovers excluded".
//
// A qualifying-round code. 'QF' (quarter-final) deliberately does NOT match.
const isQualifyingRound = (r) => r === 'Q' || /^Q\d+$/.test(String(r || ''));
// Total sets in an edition score "a - b" (set counts, player-first). Orientation
// is irrelevant to the sum, so this is regression-safe against any score flip.
function totalSetsOfScore(score) {
  const parts = String(score || '').split('-').map((s) => parseInt(s.trim(), 10));
  if (parts.length !== 2 || !parts.every(Number.isFinite)) return null;
  return parts[0] + parts[1];
}
// TEN-313 (N2, founder ruling 2026-09-28): a tournament record's W-L is recounted from
// its own edition rows every run, skipping walkovers either way — a walkover is not a
// match played. Runs over every profile, cached ones included, so a history cached
// under the old "W/O received = win" rule (7-day TTL) is corrected on this run instead
// of when it expires. Measured before the change: header == this recount (old rule) on
// 12,434 of 12,434 deployed tournaments, so the recount changes only walkover rows.
// Returns the number of tournament records whose W-L moved.
function recountTournamentRecords(profile) {
  const hist = Array.isArray(profile && profile.tournamentHistory) ? profile.tournamentHistory : [];
  let moved = 0;
  for (const t of hist) {
    if (!t || !Array.isArray(t.editions)) continue;
    let won = 0, lost = 0;
    for (const ed of t.editions) {
      for (const m of (ed.matches || [])) {
        if (m.walkover) continue;
        if (m.res === 'W') won++; else if (m.res === 'L') lost++;
      }
    }
    if (won !== t.won || lost !== t.lost) moved++;
    t.won = won; t.lost = lost;
  }
  return moved;
}

// Attaches gsCareer to the profile and over35 to each Grand-Slam tournament.
// Returns true if the player has any Grand-Slam main-draw history.
function deriveSlamBoxes(profile) {
  const hist = Array.isArray(profile && profile.tournamentHistory) ? profile.tournamentHistory : [];
  let gsWon = 0, gsLost = 0, gsO35Count = 0, gsO35Sample = 0, anySlam = false;
  for (const t of hist) {
    if (!GRAND_SLAM_NAMES.has(t.name)) continue;
    let count = 0, sample = 0, mdWon = 0, mdLost = 0;
    for (const ed of (t.editions || [])) {
      for (const m of (ed.matches || [])) {
        if (isQualifyingRound(m.round)) continue;      // main draw only
        // Main-draw W-L at THIS major. Founder ruling 2026-08-28: the whole Grand-
        // Slam card is main-draw-only, so the record tile drops qualifying too —
        // this is what makes all five boxes share one denominator (Bonzi US Open:
        // 5-3 = 8 main-draw matches = the over-3.5 sample of 8). Retirements count
        // (a real result); a walkover GIVEN ('WD') is neither W nor L.
        if (m.walkover) continue;                      // TEN-313: a walkover is not a match played
        if (m.res === 'W') { mdWon++; gsWon++; anySlam = true; }
        else if (m.res === 'L') { mdLost++; gsLost++; anySlam = true; }
        // Over-3.5: completed matches only.
        if (m.ret || m.walkover || m.res === 'WD') continue;
        const sets = totalSetsOfScore(m.score);
        if (sets == null) continue;                    // unscored → length unknown
        sample++;
        if (sets >= 4) count++;
      }
    }
    t.over35 = { count, sample };
    t.mainDraw = { won: mdWon, lost: mdLost };
    gsO35Count += count;
    gsO35Sample += sample;
  }
  if (anySlam) {
    profile.gsCareer = { won: gsWon, lost: gsLost };
    // All-majors over-3.5 aggregate (founder item 4, 2026-08-28): the same
    // completed-main-draw sample pooled across the four Slams, shown beside the
    // this-event figure so a member can compare "long at THIS major" vs "long at
    // Slams generally". Same basis as the per-event box.
    profile.gsOver35 = { count: gsO35Count, sample: gsO35Sample };
  }
  return anySlam;
}

// Orchestrates the full per-player build. Seed = every unique player in this
// run's matches[] (built fresh). Then every 1st-degree opponent of those seed
// players is added to the searchable pool via a TTL cache, so player search can
// reach players well beyond today's fixtures. The tour average is computed over
// the seed set only, preserving its meaning as "the current field's average".
// Players with no real fetchPlayerStats() result are skipped — never fabricated.
// F1 — the latest board-match date per player key, from the committed captured Pinnacle closes (every row is a
// board card, keyed by api-tennis player keys). A missing or unreadable file gives an empty map: no entry is
// then judged stale by this rule, and the 14-day TTL still applies (the rule can only ADD rebuilds).
function boardMatchDatesByPlayer(file = 'captured-closes-pinnacle.json') {
  const out = new Map();
  let rows = [];
  try { rows = (JSON.parse(fs.readFileSync(file, 'utf8')).rows) || []; } catch (e) { return out; }
  for (const r of rows) {
    if (!r || !r.date) continue;
    for (const k of [r.p1Key, r.p2Key]) {
      if (k == null) continue;
      const key = String(k), d = String(r.date).slice(0, 10);
      if (!out.has(key) || out.get(key) < d) out.set(key, d);
    }
  }
  return out;
}
// A cached profile built on or before the day of a later board match cannot hold that match: stale. A match
// on the build day is stale too unless the build came after the match day ended (a same-day build may predate
// the result). Pure, exported, locked by tools/test-f1-profile-cache.js.
function profileCacheStaleByBoard(cached, lastBoardDate) {
  if (!cached || !cached.builtAt || !lastBoardDate) return false;
  const built = String(cached.builtAt).slice(0, 10);
  return built <= String(lastBoardDate).slice(0, 10);
}

// Founder 2026-11-14 ("find these surfaces and fix it"): the surfaces filled on 2026-11-14 (event names that carry their
// court, and the researched rows added to team-event-surfaces.json) reach a cached profile only when it rebuilds. A profile
// built before SURFACE_FILL_AT that still holds a season with matches on no surface is stale, so only those players
// (119 of 741 on 14 Nov) rebuild, within the normal per-run budget — no schema bump, no full-cache rebuild. Once rebuilt
// (builtAt after the date) it is never re-flagged. Pure, exported, locked by tools/test-surface-fill.js.
const SURFACE_FILL_AT = '2026-11-14T12:00:00Z';
function profileHasUnknownSurface(profile) {
  return !!(profile && (profile.careerByYear || []).some(function (y) {
    if (!y || !y.total) return false;
    const n = (r) => (r ? (r.won || 0) + (r.lost || 0) : 0);
    return n(y.total) > n(y.clay) + n(y.hard) + n(y.grass);
  }));
}
// Data review 2026-11-14: the served-profile pass cut recentForm to "season + last 10 rows" (fixed above), and wrote the cut
// into the cache. A cached profile built before FORM_FIX_AT whose list holds fewer than PROFILE_FORM_WINDOW Form rows while
// his record holds more played matches is rebuilt once (the fixture fetch restores the rows). Pure; tools/test-surface-fill.js.
const FORM_FIX_AT = '2026-11-15T06:00:00Z';
function profileCacheStaleByForm(cached) {
  if (!cached || !cached.builtAt || !cached.profile || new Date(cached.builtAt).getTime() >= Date.parse(FORM_FIX_AT)) return false;
  const p = cached.profile, ms = (p.recentForm && p.recentForm.matches) || [];
  const form = ms.reduce((n, row) => n + (FORM_NOT_ATP_RECORD.test(String(row.tournament || '')) ? 0 : 1), 0);
  if (form >= PROFILE_FORM_WINDOW) return false;
  const played = (p.careerByYear || []).reduce((n, y) => n + (y && y.total ? (y.total.won || 0) + (y.total.lost || 0) : 0), 0);
  return played > form;
}
function profileCacheStaleBySurface(cached) {
  if (!cached || !cached.builtAt || !cached.profile) return false;
  return new Date(cached.builtAt).getTime() < Date.parse(SURFACE_FILL_AT) && profileHasUnknownSurface(cached.profile);
}

async function buildPlayerProfiles(matches, surfaceMap) {
  const seedPlayers = new Map(); // key -> name (today's fixtures)
  for (const m of matches) {
    if (m.p1Key && m.p1) seedPlayers.set(String(m.p1Key), m.p1);
    if (m.p2Key && m.p2) seedPlayers.set(String(m.p2Key), m.p2);
  }

  let cachedPlayers = {}; // key -> { builtAt, profile|null }
  try {
    const cache = JSON.parse(fs.readFileSync(PLAYER_PROFILE_CACHE_PATH, 'utf8'));
    cachedPlayers = cache.players || {};
  } catch (e) { /* first run — no cache yet */ }

  const profiles = {};
  const opponentPool = new Map(); // key -> name (discovered, non-seed)

  // F1 (founder ruling 2026-10-14): a board player's fresh build is written back to the cache, so a player
  // who leaves the board keeps serving his LAST board build — never the older copy the 14-day TTL would
  // reuse (Musetti, cache built 6 Oct, played 9 Oct, read 3 Sep as his last match until the TTL ran out).
  // And a cached entry built before a board match of that player (a captured close dated after builtAt)
  // is stale whatever its age: it cannot hold that match.
  const lastBoardDate = boardMatchDatesByPlayer();
  const staleByBoard = (key, cached) => profileCacheStaleByBoard(cached, lastBoardDate.get(String(key)))
    || profileCacheStaleBySurface(cached) || profileCacheStaleByForm(cached);

  // Pass 1 — seed players, always fresh. Collect their opponents along the way.
  for (const [key, name] of seedPlayers) {
    const { profile, opponents } = await buildOneProfile(key, name, surfaceMap);
    if (profile) {
      profiles[key] = profile;
      cachedPlayers[key] = { builtAt: new Date().toISOString(), v: PROFILE_SCHEMA_VERSION, profile };
    }
    for (const [oppKey, oppName] of opponents) {
      if (!seedPlayers.has(oppKey) && !opponentPool.has(oppKey)) opponentPool.set(oppKey, oppName);
    }
  }

  // Pass 2 — opponents, TTL-cached and throttled. Fresh cache entries are
  // reused as-is (including negatively-cached nulls); stale/missing ones are
  // rebuilt up to MAX_OPPONENT_BUILDS_PER_RUN, and any not reached this run
  // fall back to their stale cached profile so they stay searchable meanwhile.
  const now = Date.now();
  let built = 0, reused = 0, skippedNull = 0;
  // The publish floor's exemption signal. Counts cache entries this run found at
  // a schema version other than the current one — which is precisely "the cache
  // predates the code", i.e. a convergence is in progress. Counted here rather
  // than derived later because this loop is the only place that sees it, and it
  // is PUBLISHED (build log + player-index.json meta) because an exemption
  // nobody can audit is a silent bypass.
  let wrongSchemaRejections = 0;
  for (const [key, name] of opponentPool) {
    const cached = cachedPlayers[key];
    if (cached && cached.v !== PROFILE_SCHEMA_VERSION) wrongSchemaRejections++;
    const fresh = cached && cached.builtAt
      && cached.v === PROFILE_SCHEMA_VERSION
      && (now - new Date(cached.builtAt).getTime() < OPPONENT_PROFILE_MAX_AGE_MS)
      && !staleByBoard(key, cached);
    // TEN-371: a gate fixture player's cached null (one failed build) is never
    // "fresh" — retried every run rather than withheld for the 14-day TTL.
    if (fresh && !(PINNED_PROFILE_KEYS.has(String(key)) && !cached.profile)) {
      if (cached.profile) { profiles[key] = cached.profile; reused++; } else skippedNull++;
      continue;
    }
    if (built >= MAX_OPPONENT_BUILDS_PER_RUN && !PINNED_PROFILE_KEYS.has(String(key))) {
      // Stale-but-current-schema falls back so the player stays searchable while
      // he waits his turn. A WRONG-SCHEMA profile must NOT: it predates fields
      // the page now reads, so it renders as a half-empty "ghost" that looks
      // like a data defect rather than a player awaiting rebuild. Omit and let a
      // later run publish him for real.
      if (cached && cached.profile && cached.v === PROFILE_SCHEMA_VERSION) { profiles[key] = cached.profile; reused++; }
      continue;
    }
    const { profile } = await buildOneProfile(key, name, surfaceMap);
    cachedPlayers[key] = { builtAt: new Date().toISOString(), v: PROFILE_SCHEMA_VERSION, profile: profile || null };
    built++;
    if (profile) profiles[key] = profile; else skippedNull++;
  }

  // Pass 2b — the SHARD roster (TEN-206). Passes 1 and 2 define the EAGER file:
  // today's field plus their 1st-degree opponents. That roster tracks board size
  // (31 on a 4-match Davis Cup day) and is why player search couldn't find
  // Alexander Zverev. It cannot simply be widened: measured 2026-09-17, the full
  // 467-player roster is 2.79 MB gzipped eagerly, and stripping tournamentHistory
  // (TEN-207) only brings that to 2.16 MB — both far past budget for a file every
  // page load blocks on.
  //
  // So widen the roster WITHOUT widening the eager file. Everyone below is built
  // and enriched exactly like an opponent, then written as a per-player shard
  // (~6 KB gzipped) that the profile page fetches on click. The eager file keeps
  // precisely the keys it has today — eagerKeys, captured here, is what the split
  // at write time keys off — so no existing page changes weight or behaviour.
  //
  // Budget: `built` is SHARED with pass 2, so the per-run API cost is unchanged.
  // The pool drains best-ranked-first over successive runs and then just ticks
  // over on the 14-day TTL.
  const eagerKeys = new Set([...seedPlayers.keys(), ...opponentPool.keys()]);
  const shardPool = new Map(); // key -> name
  for (const [key, entry] of Object.entries(cachedPlayers)) {
    const nm = entry && entry.profile && entry.profile.name;
    if (nm && !eagerKeys.has(key)) shardPool.set(String(key), nm);
  }
  for (const row of atpStandingRows) {
    if (row.rank == null || row.rank > MAX_SHARD_RANK) continue;
    if (eagerKeys.has(row.key) || shardPool.has(row.key)) continue;
    shardPool.set(row.key, row.name);
  }
  // TEN-371: a gate fixture player is always in the shard pool (even unranked,
  // even with no cache entry); buildOneProfile names him from get_players.
  for (const key of PINNED_PROFILE_KEYS) {
    if (!eagerKeys.has(key) && !shardPool.has(key)) shardPool.set(key, '');
  }
  // Best-ranked first: a member searches the top of the tour, so that is the
  // half of the pool that must converge first. Gate fixture players go first of all.
  const shardOrder = [...shardPool.entries()].sort((a, b) => {
    const pa = PINNED_PROFILE_KEYS.has(a[0]) ? 0 : 1; const pb = PINNED_PROFILE_KEYS.has(b[0]) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    const ra = atpRankByKey.get(a[0]); const rb = atpRankByKey.get(b[0]);
    return (ra == null ? Infinity : ra) - (rb == null ? Infinity : rb);
  });
  let shardBuilt = 0, shardReused = 0, shardPending = 0, shardDeferred = 0;
  const shardStart = Date.now();
  for (const [key, name] of shardOrder) {
    const cached = cachedPlayers[key];
    // The floor's exemption signal counts here too (2026-10-22): after a schema bump the opponent pass converges first,
    // and the stale entries left are all shard-pool players. Counted only in pass 2, a run met 127 of them (deferred or
    // rebuilt), reported "wrong-schema 0", lost the ratio exemption mid-convergence and failed every run on 544 of 731,
    // and a failed run saves no cache, so it could never converge.
    if (cached && cached.v !== PROFILE_SCHEMA_VERSION) wrongSchemaRejections++;
    const fresh = cached && cached.builtAt
      && cached.v === PROFILE_SCHEMA_VERSION
      && (now - new Date(cached.builtAt).getTime() < OPPONENT_PROFILE_MAX_AGE_MS)
      && !staleByBoard(key, cached);
    if (fresh && !(PINNED_PROFILE_KEYS.has(key) && !cached.profile)) {
      if (cached.profile) { profiles[key] = cached.profile; shardReused++; }
      continue;
    }
    const outOfBudget = !PINNED_PROFILE_KEYS.has(key) && (shardBuilt >= MAX_SHARD_BUILDS_PER_RUN
      || built >= MAX_OPPONENT_BUILDS_PER_RUN
      || (Date.now() - shardStart) > SHARD_BUILD_BUDGET_MS);
    if (outOfBudget) {
      if (cached && cached.profile && cached.v === PROFILE_SCHEMA_VERSION) { profiles[key] = cached.profile; shardReused++; }
      else { shardPending++; shardDeferred++; }   // findable now, profile next run
      continue;
    }
    const { profile } = await buildOneProfile(key, name, surfaceMap);
    const entry = nextShardCacheEntry(cached, profile, new Date().toISOString());
    cachedPlayers[key] = entry;
    built++; shardBuilt++;
    if (profile) profiles[key] = profile;
    else if (entry.profile && entry.v === PROFILE_SCHEMA_VERSION) { profiles[key] = entry.profile; shardReused++; }
    else if (!entry.profile) shardPending++;
  }
  // Never silently truncate: say how many players this run deliberately left
  // without a profile, so "pending" is visible in the log rather than read as
  // full coverage.
  console.log(`Shard roster: pool ${shardPool.size} `
    + `[built ${shardBuilt}, reused ${shardReused}, pending ${shardPending}] `
    + `(rank cap ${MAX_SHARD_RANK}, build cap ${MAX_SHARD_BUILDS_PER_RUN}/run, `
    + `${((Date.now() - shardStart) / 1000).toFixed(0)}s spent`
    + `${shardDeferred ? `, ${shardDeferred} deferred to a later run` : ''}).`);

  // Cap EVERY served profile's recentForm with the SAME rule buildOneProfile uses (capRecentFormMatches: the current
  // season + every row down to the 18th Form row, TEN-391). Data review 2026-11-14: this pass still applied the pre-TEN-391
  // "current season + last 10 rows" cut, so it undid TEN-391 on every profile — 130 of 741 ribbons drew fewer than 18
  // (Draper 15) and the cut was written back into the cache. A profile it cut rebuilds once (profileCacheStaleByForm).
  // Idempotent; mutates the shared cached objects so the cache shrinks too.
  const _capYear = new Date().getFullYear();
  for (const key of Object.keys(profiles)) {
    const rf = profiles[key] && profiles[key].recentForm;
    if (rf && Array.isArray(rf.matches) && rf.matches.length) rf.matches = capRecentFormMatches(rf.matches, _capYear);
  }

  // Full-career tournament history — attach to every profile so the player
  // profile page can answer "what's his record at <tournament>?" over his whole
  // career (not just the 2-season recentForm window). One get_fixtures call per
  // player, shared across runs via a 7-day-TTL cache; throttled so the pool
  // backfills over a few runs rather than one big burst. Stale/unreached players
  // keep their previously-cached history so they stay answerable meanwhile.
  let historyCache = {}; // key -> { builtAt, history|null }
  try {
    const hc = JSON.parse(fs.readFileSync(TOURNAMENT_HISTORY_CACHE_PATH, 'utf8'));
    historyCache = hc.players || {};
  } catch (e) { /* first run — no history cache yet */ }

  let histFetched = 0, histReused = 0, histEmpty = 0, histSeedRefreshed = 0;
  for (const key of Object.keys(profiles)) {
    const cached = historyCache[key];
    // TEN-169: seed players (today's field) use a short 1-hour TTL (not 7 days) so
    // an active player's newest result — and the Grand-Slam boxes derived from it —
    // surface within the hour instead of being frozen mid-tournament.
    const isSeed = seedPlayers.has(key);
    if (historyCacheFresh(cached, now, isSeed)) {
      if (cached.history) { profiles[key].tournamentHistory = cached.history; histReused++; }
      else histEmpty++;
      continue;
    }
    // The per-run fetch cap throttles the large opponent backfill only; the seed
    // set is small (today's field) and must never be deferred to a later run.
    if (!isSeed && histFetched >= MAX_TOURNAMENT_HISTORY_FETCHES_PER_RUN) {
      if (cached && cached.history) { profiles[key].tournamentHistory = cached.history; histReused++; }
      continue;
    }
    const history = await fetchPlayerCareerHistory(key);
    if (isSeed) histSeedRefreshed++; else histFetched++;
    if (history) {
      historyCache[key] = { builtAt: new Date().toISOString(), v: TOURNAMENT_HISTORY_SCHEMA_VERSION, history };
      profiles[key].tournamentHistory = history;
    } else if (cached && cached.history) {
      // TEN-169: a transient get_fixtures failure returns null. Do NOT overwrite a
      // good prior history with null — that would blank the record card to the
      // empty "not on record yet" state. Keep the last good cache (and its older
      // builtAt, so the short seed TTL retries it next run). This matters more now
      // that seeds refetch hourly: a single API hiccup must not erase a record.
      profiles[key].tournamentHistory = cached.history;
      histReused++;
    } else {
      // Genuinely nothing, now or before — negative-cache so we don't refetch a
      // player the feed has no history for on every run.
      historyCache[key] = { builtAt: new Date().toISOString(), v: TOURNAMENT_HISTORY_SCHEMA_VERSION, history: null };
      histEmpty++;
    }
  }

  fs.writeFileSync(TOURNAMENT_HISTORY_CACHE_PATH,
    JSON.stringify({ fetchedAt: new Date().toISOString(), players: historyCache }, null, 2));
  console.log(`Tournament history: seed-refreshed ${histSeedRefreshed}, fetched ${histFetched}, reused ${histReused}, `
    + `no-data ${histEmpty} → ${Object.keys(profiles).filter(k => profiles[k].tournamentHistory).length} players with career history.`);

  // Backfill pre-2021 editions the API-Tennis feed can't reach (its fixture
  // history stops ~2021), so per-tournament career records span each player's
  // whole career. Merges the open TML-Database archive (same schema as Jeff
  // Sackmann's tennis_atp) into tournamentHistory in place — API years always
  // win, TML only fills missing pre-2021 years. Idempotent and network-tolerant
  // (a TML outage just logs and skips, leaving the 2021+ records intact).
  console.log('Backfilling pre-2021 career history from TML-Database archive...');
  await backfillProfilesHistory(profiles, { log: (m) => console.log(m) });

  // TEN-89 Part 2: derive the two Grand-Slam profile boxes. Runs HERE — after the
  // TML backfill — so both figures span the player's whole career (API 2021+ plus
  // the pre-2021 majors TML fills in), not just the feed-reachable years. Pure
  // derivation from the final merged editions, so it needs no cache/schema bump.
  let recounted = 0;
  for (const key of Object.keys(profiles)) recounted += recountTournamentRecords(profiles[key]);
  console.log(`Tournament records: ${recounted} W-L header(s) recounted without walkovers (TEN-313).`);
  let gsBoxed = 0;
  for (const key of Object.keys(profiles)) if (deriveSlamBoxes(profiles[key])) gsBoxed++;
  console.log(`Grand-Slam profile boxes: gsCareer + per-major over-3.5 derived for ${gsBoxed} player(s).`);

  // Tour average over the seed set only (falls back to the whole pool if, on
  // some odd run, no seed profile built), so existing "vs tour avg" insights
  // for the current field don't shift as the opponent pool grows.
  const seedProfiles = {};
  for (const key of seedPlayers.keys()) if (profiles[key]) seedProfiles[key] = profiles[key];
  const tourAverage = computeTourAverage(
    Object.keys(seedProfiles).length ? seedProfiles : profiles);

  for (const key of Object.keys(profiles)) {
    profiles[key].insights = buildPlayerInsights(profiles[key], tourAverage);
  }

  // Atomic (founder ruling 2026-10-21, A2): the cache file is saved to the Actions cache by its own step now — a
  // half-written file must never be what a later run restores.
  writeJsonAtomic(PLAYER_PROFILE_CACHE_PATH, { fetchedAt: new Date().toISOString(), players: cachedPlayers });
  // tools/cache-save-decision.mjs reads this to decide whether the run's caches are worth saving
  writeJsonAtomic('profile-build-stats.json', { builtAt: new Date().toISOString(), opponentsBuilt: built, reused, noStats: skippedNull, wrongSchema: wrongSchemaRejections,
    historiesFetched: histFetched });   // 2026-11-16: the cache-save rule counts refetched tournament histories too
  console.log(`Player profiles: ${Object.keys(seedProfiles).length} seed, `
    + `opponents [built ${built}, reused ${reused}, no-stats ${skippedNull}, `
    + `wrong-schema ${wrongSchemaRejections}] `
    + `→ ${Object.keys(profiles).length} searchable.`);

  // Split (TEN-206). `profiles` now holds the wide roster; the EAGER file must
  // keep only the keys it had before this change, or every page load pays for
  // the widening. Shards carry the rest.
  const eagerProfiles = eagerSplit(profiles, eagerKeys, seedPlayers.size);

  return {
    fetchedAt: new Date().toISOString(),
    players: eagerProfiles,
    tourAverage,
    // Not serialised into player-profiles.json — consumed by runPipeline() to
    // write the shards and the search index. Stripped at the write site.
    _allProfiles: profiles,
    // The publish floor's exemption signal, travelling the same `_`-prefixed
    // route for the same reason: it is needed by the write site, not by the page.
    _wrongSchemaRejections: wrongSchemaRejections,
  };
}

// The eager set = today's board players + their opponents. Off-season the board is empty (3 Dec 2026: every data
// run wrote 0 eager profiles and 0 roster players, the market-performance step refused to publish and the site froze),
// so with no board player it falls back to every built profile (the wide roster the shards carry).
function eagerSplit(profiles, eagerKeys, seedCount) {
  const keys = seedCount ? eagerKeys : new Set(Object.keys(profiles));
  const out = {};
  for (const key of Object.keys(profiles)) if (keys.has(key)) out[key] = profiles[key];
  if (!seedCount) console.log(`Off-season: no board players — eager set = all ${Object.keys(out).length} built profile(s).`);
  return out;
}

// Per-player profile shards + the searchable index (TEN-206).
//
// Finding a player and loading his profile were one problem; these are the two
// halves, split. `player-index.json` is every ranked ATP player plus everyone we
// hold a profile for — name, rank, country, and hasProfile — which is all the
// dropdown renders (measured: 2,342 rows, ~34 KB gzipped). `profiles/<key>.json`
// is one player's full profile, fetched only when he is actually opened.
//
// hasProfile is the honest third state. Without it "we have no such player" and
// "we know him, his profile isn't built yet" both render as "No player found".
// `opts.enforceFloor: false` is a TEST-ONLY injection point, the same shape as
// `_setStandingRowsForTest` above it. tools/test-player-search-index.js drives
// this function with 2-profile fixtures to test INDEX SHAPE, and the publish
// floor is not what that suite is about; the floor has its own 22-check suite.
// Production passes nothing and therefore gets the floor, and
// tools/test-profile-roster-floor.js asserts the production call site does not
// carry an override - so this cannot become the flag someone leaves on.
// Stage 6 (2026-11-07) · the per-player profile shards, written as one atomic set:
// every file goes into `${dir}.tmp-<pid>/`, then `${dir}` is renamed aside and the new
// folder renamed into place (two renames, no window with a half-written set). A
// failure before the swap removes the temp folder and leaves the old set untouched.
function writeProfileShardsAtomic(dir, allProfiles, tourAverage) {
  const tmp = `${dir}.tmp-${process.pid}`, old = `${dir}.old-${process.pid}`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  let written = 0;
  try {
    for (const [key, profile] of Object.entries(allProfiles)) {
      if (!profile) continue;
      // tourAverage travels with each shard: the page's "vs tour" comparisons need it.
      fs.writeFileSync(`${tmp}/${key}.json`, JSON.stringify({ key, profile, tourAverage }));
      written++;
    }
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
  const had = fs.existsSync(dir);
  if (had) fs.renameSync(dir, old);
  fs.renameSync(tmp, dir);
  if (had) fs.rmSync(old, { recursive: true, force: true });
  return written;
}

// Stage 6 (2026-11-07) · profile-roster.json — the slim roster the page reads instead of
// fetching player-profiles.json up front. EXACTLY the eager key set (the same players the
// page's roster-wide readers, clickability and namesake counts see today), and only the
// fields those readers use, copied verbatim (never re-derived), plus the file's
// tourAverage / radarCalibration. The full profile is the per-player shard.
function profileRoster(store) {
  const players = {};
  for (const [k, p] of Object.entries((store && store.players) || {})) {
    if (!p) continue;
    const m0 = p.recentForm && Array.isArray(p.recentForm.matches) ? p.recentForm.matches[0] : null;
    players[k] = { key: p.key, name: p.name, rank: p.rank, country: p.country, age: p.age,
      lastTournament: m0 ? m0.tournament : null };
  }
  const out = { fetchedAt: store && store.fetchedAt, tourAverage: store && store.tourAverage, players };
  if (store && store.radarCalibration) out.radarCalibration = store.radarCalibration;
  // Stage 6: the Player Profile's three roster-wide pools (tour from-a-set-down, Situational set rows, proven draw
  // sizes), computed by the page module's own functions over the whole store. Fail-closed: without them every
  // profile's tour comparison would shrink to the players a visitor has opened.
  out.pools = require('./profile-pools.js').profilePools(store);
  return out;
}

function writePlayerShardsAndIndex(allProfiles, tourAverage, wrongSchemaRejections = 0, opts = {}) {
  const dir = 'profiles';

  // ---- THE PUBLISH FLOOR, CHECKED BEFORE ANYTHING IS DESTROYED ----
  // Deliberately above the unlink below. The old ordering would have deleted
  // every shard on disk and THEN discovered the run was truncated, leaving
  // `profiles/` holding only the bad set even though the job failed. Decide
  // first; the previous run's shards survive a rejected run untouched.
  const rosterCount = Object.values(allProfiles).filter(Boolean).length;
  // THE REFERENCE ROSTER — the committed profile-cache floor.
  //
  // It has to be the WIDE roster, and the obvious store is the wrong one.
  // `player-profiles.json` is the EAGER subset: measured 2026-09-21 it held 428
  // entries against 561 deployed with a profile, so a ratio against it is
  // silently ~25% too lenient — two different populations either side of one
  // comparison. `profiles/` is neither committed nor in the Actions cache path
  // list, and `player-index.json` is gitignored, so neither survives a run.
  //
  // The committed `.gz` does: it is in git (a cold CI clone gets a real floor
  // rather than none), it is refreshed at most once a UTC day so it cannot move
  // underneath the run measuring against it, and it holds the same wide
  // population `allProfiles` is drawn from. No network fetch inside a
  // fail-closed path, where one CDN blip would otherwise block every publish.
  const lastPublished = lastPublishedRosterCount();
  const verdict = profileRosterFloorVerdict({ written: rosterCount, lastPublished, wrongSchemaRejections });
  console.log(`Profile roster floor: ${verdict.ok ? 'PASS' : 'FAIL'} [${verdict.reason}] — ${verdict.detail}`);
  if (!verdict.ok && opts.enforceFloor !== false) {
    throw new Error(`player-index: profile roster floor FAILED [${verdict.reason}] — ${verdict.detail} `
      + `Failing closed: shards and index are not rewritten, yesterday's profiles stay live.`);
  }

  // Rewrite from scratch each run so a player who leaves the roster stops being
  // served a profile that no longer refreshes. Stage 6 (2026-11-07): ATOMIC — every
  // shard is written into a fresh sibling folder, then the folder is swapped in with
  // renames, so a run that dies mid-write leaves the previous complete set in place.
  const written = writeProfileShardsAtomic(dir, allProfiles, tourAverage);

  const byKey = new Map();
  for (const row of atpStandingRows) {
    byKey.set(row.key, { key: row.key, name: row.name, rank: row.rank, country: row.country, points: row.points ?? null, hasProfile: false });
  }
  // A retired or unranked player keeps his profile but loses his standings row —
  // union him in (rank null -> dash) so nobody who HAS a profile is unsearchable.
  for (const [key, profile] of Object.entries(allProfiles)) {
    if (!profile || !profile.name) continue;
    const existing = byKey.get(String(key));
    if (existing) { existing.hasProfile = true; continue; }
    byKey.set(String(key), { key: String(key), name: profile.name, rank: null, country: profile.country || null, hasProfile: true });
  }

  // Fail-closed, same contract as loadAtpStandings(): a short standings return
  // would silently shrink the searchable roster, which is the exact failure this
  // is fixing. Floor applies to the standings contribution alone, so a large
  // profile roster cannot mask a truncated fetch.
  if (atpStandingRows.length < MIN_STANDINGS_ROWS) {
    throw new Error(`player-index: standings contributed ${atpStandingRows.length} rows (< ${MIN_STANDINGS_ROWS}) `
      + `— failing closed, index not rewritten.`);
  }

  const players = [...byKey.values()].sort((a, b) => {
    const ra = a.rank == null ? Infinity : a.rank;
    const rb = b.rank == null ? Infinity : b.rank;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
  writeJsonAtomic('player-index.json',
    {
      fetchedAt: new Date().toISOString(),
      source: 'api-tennis get_standings (ATP)',
      // PUBLISHED, not just logged. A floor whose exemption is invisible is a
      // silent bypass — nobody reading the store could tell why a run writing
      // 79% of the roster was let through. Same reason `meta.exclusions` exists
      // on career-history-index.json. Additive: every consumer reads `.players`.
      meta: {
        roster: {
          written: rosterCount,
          lastPublished,
          backstop: PROFILE_ROSTER_BACKSTOP,
          ratio: PROFILE_ROSTER_RATIO,
          wrongSchemaRejections,
          ratioSuspended: wrongSchemaRejections > 0,
          verdict: verdict.reason,
        },
      },
      players,
    }, true);

  const withProfile = players.filter(p => p.hasProfile).length;
  console.log(`Player index: ${players.length} searchable (${withProfile} with a profile), ${written} shard(s) written.`);
}

// =================================================================
// MAIN
// =================================================================
async function runPipeline() {
  const today = new Date().toISOString().split('T')[0];
  // Fixture-fetch horizon (unchanged when The Odds API was retired, 2026-10-16). 5 days keeps the
  // near-term board fully hydrated; api-tennis is on a paid/unmetered plan so the
  // few extra ATP-singles fixtures per day cost nothing.
  const rangeEnd = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];

  console.log(`Fetching API-Tennis fixtures (${today} to ${rangeEnd}) for player keys / H2H / stats...`);
  const apiTennisFixtures = await fetchApiTennisFixtures(today, rangeEnd);
  console.log(`Found ${apiTennisFixtures.length} API-Tennis ATP singles fixtures.`);

  // TEN-133: load live ATP standings up front (fail-closed < 1,800). Done BEFORE
  // any match/profile is built or any file is written, so a short/failed
  // standings return aborts the run with nothing written and yesterday's data
  // intact. Populates the module-level atpRankByKey consumed at every rank site.
  console.log('Fetching live ATP standings (get_standings) for current rank...');
  atpRankByKey = await loadAtpStandings();
  console.log(`ATP standings loaded: ${atpRankByKey.size} ranked players (fail-closed threshold ${MIN_STANDINGS_ROWS}).`);

  const surfaceMap = await loadTournamentSurfaceMap();
  const venueMap = await loadTournamentVenueMap();

  // Draw size / champion / palmarès per tournament edition — not used for a
  // player's own tournament record (that's fetched per-player directly in
  // buildMatchObject via fetchPlayerTournamentMatches), kept for its own
  // sake as future reference data.
  console.log('Loading tournament profiles (draw size / champion / palmarès — cached for 30 days)...');
  const tournamentProfiles = await loadTournamentProfiles();
  const profileCount = Object.values(tournamentProfiles.profiles).filter(Boolean).length;
  console.log(`Tournament profiles ready: ${profileCount}/${Object.keys(tournamentProfiles.profiles).length} tournaments have historical data on record.`);

  // The Odds API is retired (founder 2026-10-16): no odds-driven cards; every upcoming card is a fixture card below.
  const matches = [];

  // Fixture-driven upcoming matches: scheduled fixtures in the today→+2-day
  // window (apiTennisFixtures, already fetched above) that have NO odds event
  // yet — so buildMatchObject never created them. Surfaces them anyway (e.g. a
  // freshly-drawn final before bookmakers open markets). Deduped against the
  // odds-driven matches by the same last-name pairing findApiTennisFixture uses,
  // and among themselves by event_key. Only genuinely still-scheduled fixtures
  // (not Finished/Retired/Walk Over/live, not qualifying) are included; day-tab
  // placement is left to computeDay (anything past the day-after lands under
  // 'later' → visible only via "All days").
  const pairKey = (a, b) => [lastName(a), lastName(b)].sort().join('|');
  const oddsMatchKeys = new Set(matches.map(m => pairKey(m.p1, m.p2)));
  const seenUpcomingKeys = new Set();
  const upcomingFixtures = apiTennisFixtures.filter(f => {
    if (!isCardableFixture(f)) return false;   // B8: scheduled OR in play (in-play was dropped since 2026-10-16)
    if (isCancelledFixture(f)) return false;   // (also inside isCardableFixture; kept here for the TEN-270 C guard)
    if (oddsMatchKeys.has(pairKey(f.event_first_player, f.event_second_player))) return false;
    const key = String(f.event_key);
    if (seenUpcomingKeys.has(key)) return false;
    seenUpcomingKeys.add(key);
    return true;
  });
  console.log(`Found ${upcomingFixtures.length} scheduled fixture(s) with no odds event yet — adding them from the fixtures feed.`);
  for (const fixture of upcomingFixtures) {
    matches.push(await buildUpcomingMatchObject(fixture, surfaceMap, venueMap));
  }

  // Completed matches for the Today / Yesterday / 2-days-ago / 3-days-ago tabs:
  // a 4-day trailing window (today + 3 prior) that INCLUDES today, so a match
  // that finishes today gets its real score + box-score stats on the very next
  // run instead of waiting until it rolls into "yesterday". The 3-day-back floor
  // matches the Results rail's retention window (founder ruling 2026-08-08:
  // "3 day maximum after today, so 4 days"). Sourced directly from get_fixtures
  // since finished matches have no betting-odds event to build from. Same
  // 'Finished'/'Retired'/'Walk Over' filter already used elsewhere
  // (courtSpeedRecordFromFixtures, seasonRowFromFixtures) for a genuinely
  // decided match. Qualifying matches are carded too (founder 2026-10-31).
  const dayMs = 86400000;
  const dateStr = d => d.toISOString().split('T')[0];
  const threeDaysAgo = dateStr(new Date(Date.now() - 3 * dayMs));
  console.log(`Fetching finished fixtures (${threeDaysAgo} to ${today}, incl. today) for completed-match scores/stats...`);
  const pastFixtures = await fetchApiTennisFixtures(threeDaysAgo, today);
  // Founder 2026-10-31: a finished qualifying match is a Completed card too (labelled Q1 / Q2 / Qualifying), as it was
  // an Upcoming one — the `event_qualification` skip is removed here as on the Upcoming builder.
  const unplayed = pastFixtures.filter(f => isUnplayedFinishedFixture(f));
  for (const f of unplayed) {
    console.log(`  not carded (Finished, no winner, no game won): ${f.event_first_player} v ${f.event_second_player} · event ${f.event_key} · ${f.event_date}`);
  }
  const finishedPastFixtures = pastFixtures.filter(f =>
    (RECORD_STATUSES.includes(f.event_status) || isInterruptedFixture(f))
    && !isUnplayedFinishedFixture(f)
  );
  const interruptedCount = finishedPastFixtures.filter(isInterruptedFixture).length;
  console.log(`Found ${finishedPastFixtures.length} played matches in the 4-day trailing window (incl. today)`
    + ` — ${interruptedCount} of them interrupted/suspended (partial score + stats, no result).`);
  for (const fixture of finishedPastFixtures) {
    const pastMatch = await buildPastMatchObject(fixture, surfaceMap, venueMap);
    // A match that finished TODAY may already be present as a scoreless
    // odds-driven or fixture-only card (built above before the result landed).
    // Drop that placeholder so there's exactly one card for the matchup — the
    // scored one. Only ever removes entries that carry no finalScore, so real
    // past results (which never share this matchup+window) are left untouched.
    const key = pairKey(pastMatch.p1, pastMatch.p2);
    for (let i = matches.length - 1; i >= 0; i--) {
      // `!finalScore` alone would also match an interrupted card (which
      // deliberately has none) and delete the very card just built for it, so
      // suspended matches are explicitly exempt from placeholder cleanup.
      if (!matches[i].finalScore && !matches[i].interrupted && pairKey(matches[i].p1, matches[i].p2) === key) {
        matches.splice(i, 1);
      }
    }
    matches.push(pastMatch);
  }

  // -----------------------------------------------------------------
  // TOURNAMENT-LABEL CANONICALISATION + CROSS-LABEL DEDUP
  //
  // The board is assembled from two providers that name the SAME event
  // differently: The Odds API drives the priced cards (e.g. "ATP Canadian
  // Open", full player names) and API-Tennis fills fixture-only / completed
  // cards (e.g. "ATP Montreal", abbreviated "P. Carreno-Busta"). When the two
  // disagree on the tournament string the event splits into two filter chips
  // on the Matches page, and a match present in both feeds survives as TWO
  // cards because the surname-pair dedup above is defeated by initial / accent
  // / hyphen / "Jr." formatting differences ("Busta" != "Carreno-Busta").
  //
  // This one pass, run once the match list is fully assembled, (1) maps every
  // match.tour through canonicalTour so split labels collapse to one, and
  // (2) removes cross-label duplicate matchups with a formatting-tolerant
  // surname match, keeping the richest card. Everything downstream (profiles,
  // progression, shards, model) then sees one unified, deduped board.
  // -----------------------------------------------------------------
  {
    // Curated aliases a string rule can't derive (city name vs. sponsor /
    // championship name). Matched case-insensitively. Derived from the shared
    // TOUR_CITY_TO_CANONICAL map (defined near buildTournamentProgression) so the
    // merge canon and the progression join can never drift apart. Extend the
    // shared map when a new city-vs-brand pair appears (e.g. Rome / Italian Open).
    const TOUR_ALIASES = Object.fromEntries(
      Object.entries(TOUR_CITY_TO_CANONICAL).map(([city, canon]) => [`atp ${city.toLowerCase()}`, canon])
    );
    const presentLower = new Set(matches.map(m => String(m.tour || '').trim().toLowerCase()));
    const canonicalTour = (name) => {
      const raw = String(name || '').trim();
      if (!raw) return raw;
      const alias = TOUR_ALIASES[raw.toLowerCase()];
      if (alias) return alias;
      // General rule: "<X> Open" and "<X>" are the same event. Collapse to the
      // bare form ONLY when the bare form is actually present on this board, so
      // genuine Open-named events with no bare twin (US Open, Australian Open)
      // are never mangled.
      const m = /^(.*?)\s+open$/i.exec(raw);
      if (m) {
        const base = m[1].trim();
        if (base && presentLower.has(base.toLowerCase())) return base;
      }
      return raw;
    };
    const SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);
    const surnameOf = (name) => {
      const toks = String(name || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '') // strip accents
        .toLowerCase()
        .replace(/[.\-']/g, ' ')                           // hyphens/dots/apostrophes -> space
        .split(/\s+/)
        .filter(t => t.length > 1 && !SUFFIX.has(t));      // drop initials + Jr/Sr/…
      return toks.length ? toks[toks.length - 1] : String(name || '').trim().toLowerCase();
    };
    const canonPairKey = (a, b) => [surnameOf(a), surnameOf(b)].sort().join('|');

    const mergedLabels = {};
    for (const m of matches) {
      const canon = canonicalTour(m.tour);
      if (canon !== m.tour) { mergedLabels[m.tour] = canon; m.tour = canon; }
    }
    // Keep the richest card in a dup group: finalScore > the-odds-api (hashed
    // id) > fixture-only ("upcoming-"/"past-" id).
    const richness = m => (m.finalScore ? 100 : 0)
      + (/^(upcoming|past)-/.test(String(m.id)) ? 0 : 10)
      + (m.odds && m.odds.p1 ? 1 : 0);
    const keptByKey = new Map(); // "<canonTour>::<pair>" -> index kept so far
    const dropIdx = new Set();
    let droppedCount = 0;
    matches.forEach((m, i) => {
      const k = String(m.tour) + '::' + canonPairKey(m.p1, m.p2);
      if (!keptByKey.has(k)) { keptByKey.set(k, i); return; }
      const j = keptByKey.get(k);
      const keepExisting = richness(matches[j]) >= richness(m);
      const loser = keepExisting ? i : j;
      if (!keepExisting) keptByKey.set(k, i);
      dropIdx.add(loser);
      droppedCount++;
    });
    // Splice from the back so earlier indices stay valid.
    [...dropIdx].sort((a, b) => b - a).forEach(i => matches.splice(i, 1));
    const mergeNote = Object.keys(mergedLabels).length
      ? ` — merged labels ${JSON.stringify(mergedLabels)}` : '';
    console.log(`Canonicalised tournament labels + removed ${droppedCount} cross-label duplicate card(s)${mergeNote}.`);
  }

  // -----------------------------------------------------------------
  // FINAL DUPLICATE GUARD — numeric player-key pair (TEN-107, founder
  // ruling 2026-09-03).
  //
  // The two dedup passes above key on the tournament label + a SURNAME
  // pair. That pairing is defeated whenever the two providers render the
  // same match differently — a tournament string canonicalTour can't
  // collapse ("US Open" vs an un-aliased twin), or names that surnameOf
  // can't reconcile (initials-only, unusual multi-part surnames). That is
  // exactly how a match survived on the board as TWO cards: one The-Odds-API
  // priced card stranded live under its UTC commence-day, and one api-tennis
  // completed twin under the account-tz event-day. The player KEYS, by
  // contrast, are the same numeric api-tennis ids on BOTH feeds, so this
  // final pass keyed on the unordered {p1Key,p2Key} pair catches the twins
  // the surname passes miss. Guarded to cards whose dates are within 2 days
  // of each other so a genuine later-round rematch is never collapsed — two
  // distinct ATP singles matches cannot share a player pair within 2 days
  // (a player faces one opponent per day and can't meet the same opponent
  // again inside a week), so this only ever removes true duplicates.
  // Implemented as the exported pure `dedupeByPlayerKeyPair` so the regression
  // test (test_dedup_guard.js) can drive it directly on real board data.
  {
    const removed = dedupeByPlayerKeyPair(matches);
    console.log(`Player-key duplicate guard removed ${removed} same-pair duplicate card(s).`);
  }

  // -----------------------------------------------------------------
  // HISTORICAL MATCH STATS for Form-tab recent-form matches — real
  // per-match box scores fetched via get_fixtures?match_key=<eventKey>,
  // reusing the same parser (buildMatchStatsFromFixture) already used
  // for the small set of top-level tracked past matches. Deduped across
  // every player's recent-form list (many matches repeat), cached
  // indefinitely in HISTORICAL_STATS_CACHE_PATH since finished matches
  // never change — only uncached eventKeys are actually fetched here.
  // -----------------------------------------------------------------
  const uniqueEventKeys = new Set();
  const formRowDate = new Map();   // event key -> match date, drives the fetch order below
  for (const m of matches) {
    for (const entry of [...(m.p1RecentFormMatches || []), ...(m.p2RecentFormMatches || [])]) {
      if (!entry.eventKey) continue;
      const ek = String(entry.eventKey);
      uniqueEventKeys.add(ek);
      // The same match sits in both players' lists; the date is identical, so
      // first writer wins and a row without one simply sorts last.
      if (entry.date && !formRowDate.has(ek)) formRowDate.set(ek, String(entry.date));
    }
  }
  const historicalStatsCache = loadHistoricalStatsCache();
  // Budgeted, newest-first, on a permanent cache. This loop used to fetch every
  // uncached row in one run, which was fine at a 10-row cap (~426 keys, nearly
  // all long cached) and is not at a higher one: the cap is the multiplier on
  // this number, so an uncapped loop would turn a cap raise into thousands of
  // serial 150ms-paced fetches in a single run and blow the pipeline's runtime.
  // Deferred keys are simply absent from the cache and retried next run, and a
  // row whose box score hasn't landed yet renders without its stat panel rather
  // than not at all — so coverage converges over a few runs instead of the site
  // waiting for all of it. Same total API cost, spread out.
  // Newest first because that is the order the Form tab lists rows in: the
  // months a visitor actually looks at should fill in first (the set-stats
  // backfill in build-point-by-point.js learned this the hard way — ascending
  // key order left June/July at 0% while March sat at 100%).
  const MAX_HISTORICAL_STATS_FETCHES = Number(process.env.FORM_STATS_MAX_FETCHES || 250);
  const allUncached = [...uniqueEventKeys]
    .filter(k => !(k in historicalStatsCache))
    .sort((a, b) => (formRowDate.get(b) || '').localeCompare(formRowDate.get(a) || ''));
  const uncachedEventKeys = allUncached.slice(0, MAX_HISTORICAL_STATS_FETCHES);
  const deferredStats = allUncached.length - uncachedEventKeys.length;
  console.log(`Fetching real stats for ${uncachedEventKeys.length} uncached historical match(es) (${uniqueEventKeys.size - allUncached.length} already cached)...`);
  for (const eventKey of uncachedEventKeys) {
    const fixture = await fetchFixtureByMatchKey(eventKey);
    await new Promise(r => setTimeout(r, 150));
    if (fixture && fixture.first_player_key && fixture.second_player_key) {
      const matchStats = buildMatchStatsFromFixture(fixture, fixture.first_player_key, fixture.second_player_key);
      historicalStatsCache[eventKey] = matchStats
        ? { p1Key: fixture.first_player_key, p2Key: fixture.second_player_key, matchStats }
        : { matchStats: null };
    } else {
      historicalStatsCache[eventKey] = { matchStats: null };
    }
  }
  fs.writeFileSync(HISTORICAL_STATS_CACHE_PATH, JSON.stringify(historicalStatsCache, null, 2));

  let historicalStatsAttached = 0;
  for (const m of matches) {
    for (const [entries, ownKey] of [[m.p1RecentFormMatches, m.p1Key], [m.p2RecentFormMatches, m.p2Key]]) {
      if (!entries) continue;
      for (const entry of entries) {
        const cached = entry.eventKey ? historicalStatsCache[String(entry.eventKey)] : null;
        if (!cached || !cached.matchStats) continue;
        const isOwnFirst = String(cached.p1Key) === String(ownKey);
        entry.matchStats = isOwnFirst
          ? { own: cached.matchStats.p1, opp: cached.matchStats.p2 }
          : { own: cached.matchStats.p2, opp: cached.matchStats.p1 };
        historicalStatsAttached++;
      }
    }
  }
  const historicalStatsSuccessCount = [...uniqueEventKeys].filter(k => historicalStatsCache[k]?.matchStats).length;
  console.log(`${historicalStatsSuccessCount}/${uniqueEventKeys.size} unique historical matches got real stats from API-Tennis (rest not available from provider). Attached to ${historicalStatsAttached} Form-tab row(s).`);
  if (deferredStats) {
    // Say it out loud rather than letting partial coverage read as complete.
    console.log(`${deferredStats} Form-tab row(s) deferred — hit the ${MAX_HISTORICAL_STATS_FETCHES}-fetch/run cap; they resolve on later runs (cache is permanent).`);
  }

  // Preserve odds/bestOdds/oddsMovement patched in by the refreshers between
  // pipeline runs. The pipeline's own odds source (The Odds API) has no ATP 250
  // coverage (Bastad/Gstaad/Umag); refresh-scores.py and refresh-odds.py write
  // odds/bestOdds straight into matches.json, and refresh-odds-history.py writes
  // the per-book opening->now oddsMovement timeline. None of these are produced
  // by a full rebuild, so carry the prior values forward for any match this run
  // produced none for.
  const hasOdds = m => m && m.odds && m.odds.p1 && m.odds.p2;
  // TEN-295: a match whose only series is the chart-only field counts too, or a
  // rebuild would drop its Pinnacle +30s / Bet105 / odds-api.io lines.
  const hasMovement = m => m && m.oddsMovement && (
    (m.oddsMovement.books && Object.keys(m.oddsMovement.books).length > 0)
    || (m.oddsMovement.chart && ((m.oddsMovement.chart.books
        && Object.keys(m.oddsMovement.chart.books).length > 0)
        || (m.oddsMovement.chart.meta && Object.keys(m.oddsMovement.chart.meta).length > 0))));
  try {
    const prior = JSON.parse(fs.readFileSync('matches.json', 'utf8'));
    const priorIndex = new Map();
    for (const pm of prior) {
      if (!hasOdds(pm) && !hasMovement(pm)) continue;
      priorIndex.set(`id:${pm.id}`, pm);
      priorIndex.set(`np:${pm.date}|${normalizeName(pm.p1)}|${normalizeName(pm.p2)}`, pm);
    }
    let preserved = 0, preservedMv = 0;
    for (const m of matches) {
      const pm = priorIndex.get(`id:${m.id}`)
        || priorIndex.get(`np:${m.date}|${normalizeName(m.p1)}|${normalizeName(m.p2)}`);
      if (!pm) continue;
      if (!hasOdds(m) && hasOdds(pm)) {
        m.odds = pm.odds;
        m.bestOdds = pm.bestOdds;
        preserved++;
      }
      if (!hasMovement(m) && hasMovement(pm)) {
        m.oddsMovement = pm.oddsMovement;
        preservedMv++;
      }
    }
    if (preserved) console.log(`Preserved odds on ${preserved} match(es) from the previous matches.json (refresher-patched, no rebuild coverage).`);
    if (preservedMv) console.log(`Preserved odds-movement history on ${preservedMv} match(es) from the previous matches.json.`);
  } catch (e) {
    // No prior matches.json (first run) — nothing to preserve.
  }

  // First-observed-finished timestamp. The tennis API gives no real match end
  // time, so the first run that sees a match as finished stamps finishedAt=now
  // (accurate to the ~15-min run cadence); later runs carry the original value
  // forward. The dashboard's "Past" filter drops a match 24h after finishedAt.
  const priorFinishedAt = new Map();
  try {
    const priorFa = JSON.parse(fs.readFileSync('matches.json', 'utf8'));
    for (const pm of priorFa) {
      if (!pm.finishedAt) continue;
      priorFinishedAt.set(`id:${pm.id}`, pm.finishedAt);
      priorFinishedAt.set(`np:${pm.date}|${normalizeName(pm.p1)}|${normalizeName(pm.p2)}`, pm.finishedAt);
    }
  } catch (e) {
    // No prior matches.json (first run) — every finished match is newly seen.
  }
  const nowIso = new Date().toISOString();
  for (const m of matches) {
    if (!m.finalScore) continue;
    m.finishedAt = priorFinishedAt.get(`id:${m.id}`)
      || priorFinishedAt.get(`np:${m.date}|${normalizeName(m.p1)}|${normalizeName(m.p2)}`)
      || nowIso;
  }

  // Opening / closing odds, derived from the real opening->now timeline the
  // odds-history refresher stored in m.oddsMovement — then PINNED into
  // matches.json and carried forward verbatim on every later rebuild.
  //
  // Persistence rule (CLAUDE.md non-negotiable: "closing odds must be preserved
  // through pipeline rebuilds — never recomputed at display time"): each value
  // is derived exactly ONCE and then frozen. On subsequent runs a match that
  // already carries an openingOdds/closingOdds inherits it unchanged rather than
  // being re-derived.
  //
  // Upcoming vs completed separation (display spec):
  //   openingOdds — first captured snapshot (reference book). Set for BOTH
  //                 upcoming and completed matches.
  //   closingOdds — last snapshot at/before match start. Set ONLY once a match
  //                 is completed (has a finalScore); an upcoming match NEVER
  //                 carries a closingOdds, so its Odds tab shows opening + the
  //                 movement-to-now trajectory only. closingOdds is stamped on
  //                 the first rebuild after the match finishes, then frozen.
  //
  // Reference book = whichever one already headlines m.odds (if it has a
  // timeline), else the book with the most captured points.
  const priorOdds = new Map();
  try {
    const priorO = JSON.parse(fs.readFileSync('matches.json', 'utf8'));
    for (const pm of priorO) {
      // TEN-225 ruling 4a — bookOpens joins the carry-forward set. Without it in this
      // filter a fixture whose ONLY pinned odds fact is a per-book first sighting would
      // be skipped here, the carry would miss it, and the next run's pin would re-stamp
      // `seenAt` — turning a write-once first sighting into a value that silently
      // refreshes every 15 minutes. That is the failure mode write-once exists to stop.
      // TEN-225 item I(1) — bookNow joins the same filter for the same reason,
      // pointed the other way: a fixture whose only odds fact is an api-tennis
      // current price would be skipped, the carry would miss it, and every sweep
      // would look like a CHANGE because there was nothing to compare against.
      // The `since` clock would then equal `seenAt` forever and the change
      // detector would be a no-op that still reported changes.
      if (!pm.openingOdds && !pm.closingOdds && !pm.bet365Now && !pm.bookOpens
          && !pm.pinClose && !pm.bookNow) continue;
      const rec = { openingOdds: pm.openingOdds || null, closingOdds: pm.closingOdds || null,
                    pinClose: pm.pinClose || null,   // TEN-295: the Pinnacle board close
                    bookOpens: pm.bookOpens || null,
                    bookNow: pm.bookNow || null,
                    apiTennisClose: pm.apiTennisClose || null,
                    // TEN-179 item 1 — the last bet365 NOW we hold. Unlike open/close this
                    // is NOT frozen: it is re-derived whenever this run has a bet365 stream.
                    // It is carried forward only so a run where the 3-hourly capture has not
                    // landed yet keeps showing the last REAL bet365 quote (with its own `at`)
                    // instead of flickering to a dash every 15 minutes.
                    bet365Now: pm.bet365Now || null };
      priorOdds.set(`id:${pm.id}`, rec);
      priorOdds.set(`np:${pm.date}|${normalizeName(pm.p1)}|${normalizeName(pm.p2)}`, rec);
    }
  } catch (e) {
    // No prior matches.json (first run) — nothing pinned to carry forward.
  }

  // True match-start instant (UTC) for the closing cutoff. Prefer the real epoch
  // in m.startTs (present only when an Odds API event was merged). For the
  // api-tennis-only `past-<eventKey>` matches — which is every match that carries
  // a closing — startTs is ABSENT and m.time is the api-tennis account-timezone
  // wall clock (~UTC+2 in this data), NOT UTC. Parsing it as UTC (the old code)
  // put the cutoff ~2h late, so the entire in-play tick stream sat "before start"
  // and the last in-play price was pinned as the close (TEN-8: an in-play blow-out
  // like 2.00 -> 29.00 stamped as the closing line). When startTs is missing we
  // instead read the in-play ONSET off the reference book's own tick cadence:
  // pre-match quotes are minutes/hours apart, in-play quotes arrive every few
  // seconds, so the first instant where >= ONSET_K of that book's quotes land
  // inside an ONSET_W window is the match starting. Erring early keeps the cut
  // inside the pre-match window (safe) — it can never select an in-play price.
  const ONSET_K = 6, ONSET_W = 180000; // 6 quotes within 3 min == in play
  const inPlayOnset = (series) => {
    const t = [...(series.p1 || []), ...(series.p2 || [])]
      .map(p => Date.parse(p[0])).sort((a, b) => a - b);
    for (let i = 0; i + ONSET_K - 1 < t.length; i++) {
      if (t[i + ONSET_K - 1] - t[i] <= ONSET_W) return t[i];
    }
    return null;
  };
  const lastAtOrBefore = (arr, cut) => {
    let chosen = null;
    for (const pt of arr) { if (Date.parse(pt[0]) <= cut) chosen = pt; }
    return chosen;
  };
  // TEN-124 (founder ruling 2026-09-02): the earlier "recover the last tick when
  // onset is unconfirmable" branch was REMOVED. It leaned on a tick-cadence proxy
  // for "all pre-play", but a slow-polling reference book (bet365: 8 quotes/3 days)
  // never trips the in-play cadence, so an in-play tick 66 min after the first
  // ball (Blanch v Fritz: bet365 19.00 @17:46, first ball 16:40) passed the guard
  // and was pinned as the "close". The founder ruled: require a PROVEN
  // pre-first-ball reference (a real startTs, or an in-play onset detected off the
  // tick burst) — dash otherwise. No cadence-proxy recovery. See the close block.

  // TEN-179 item 1 — "OPEN = the first Bet365 price we captured, or the archive's opening
  // price, whichever is GENUINELY earliest" (founder ruling 2026-09-10).
  //
  // The archive (bet365-history/YYYY-MM.json, built by archive-bet365-history.py) stores the
  // same /v4/historical-odds series this pipeline's oddsMovement comes from, reduced to
  // open + close + 22 interior points, keyed by the oddspapi fixtureId and timestamped in
  // EPOCH SECONDS. Because both come off the same endpoint, the two first points are usually
  // the same instant — the archive can only be earlier when the live capture first reached a
  // fixture AFTER its market opened (e.g. across the Sep 2-10 quota outage), which is exactly
  // the case worth recovering. Loaded once, fail-soft: an unreadable or absent archive leaves
  // the live capture as the only source, i.e. the pre-TEN-179 behaviour.
  const archiveOpens = new Map();   // fixtureId -> { p1, p2, atMs }
  try {
    const adir = 'bet365-history';
    if (fs.existsSync(adir)) {
      for (const fn of fs.readdirSync(adir)) {
        if (!/^\d{4}-\d{2}\.json$/.test(fn)) continue;
        const shard = JSON.parse(fs.readFileSync(`${adir}/${fn}`, 'utf8'));
        for (const [fid, e] of Object.entries(shard.fixtures || {})) {
          const a = (e.s1 || [])[0], b = (e.s2 || [])[0];
          if (!a || !b) continue;                        // both legs or nothing
          archiveOpens.set(fid, { p1: a[1], p2: b[1], atMs: Math.min(a[0], b[0]) * 1000 });
        }
      }
    }
  } catch (e) {
    console.log(`  bet365 archive unreadable (${e.message}) — opens fall back to the live capture only.`);
  }

  // TEN-295 (founder 2026-09-26, card f8b311c9: "make the pipeline close prefer the card-state
  // actual start"): odds-card-state.json `startTs` — the clock the card's own Close is judged
  // against — keyed by the card-state key. Fail-soft: absent or unreadable leaves the old order.
  const ocsStartByKey = new Map();
  try {
    if (fs.existsSync('odds-card-state.json')) {
      const ocs = JSON.parse(fs.readFileSync('odds-card-state.json', 'utf8'));
      for (const [k, e] of Object.entries((ocs && ocs.byKey) || {})) {
        const t = e && typeof e.startTs === 'string' ? Date.parse(e.startTs) : NaN;
        if (Number.isFinite(t)) ocsStartByKey.set(k, t);
      }
    }
  } catch (e) {
    console.log(`  odds-card-state.json unreadable (${e.message}) — closes cut on startTs / fixture start / onset.`);
  }

  // TEN-179 / founder ruling 2026-09-11 — the first-sighting anchor for OPEN.
  // odds-open-monitor.json is written by open_monitor() in refresh-odds-history.py and
  // carries, per oddspapi fixtureId, `firstSeenAt`: the instant WE first held a bet365
  // price for that fixture. It is stamped with setdefault() on first write and never
  // rewritten, which is what makes it a prospective measurement rather than something
  // re-derived (and therefore reshapeable) at pin time. Fail-soft: an absent or unreadable
  // store leaves every open on the pre-ruling series[0] path, counted as openNoSighting.
  const firstSeenByFixture = new Map();
  try {
    if (fs.existsSync('odds-open-monitor.json')) {
      const mon = JSON.parse(fs.readFileSync('odds-open-monitor.json', 'utf8'));
      for (const [fid, rec] of Object.entries((mon && mon.fixtures) || {})) {
        if (rec && typeof rec.firstSeenAt === 'string' && Number.isFinite(Date.parse(rec.firstSeenAt))) {
          firstSeenByFixture.set(fid, rec.firstSeenAt);
        }
      }
    }
  } catch (e) {
    console.log(`  odds-open-monitor.json unreadable (${e.message}) — opens fall back to series[0].`);
  }

  let openDerived = 0, openPreserved = 0, closeDerived = 0, closePreserved = 0,
      closeHealed = 0, closeDashed = 0, crossBookDropped = 0, openFromArchive = 0,
      nowPinned = 0, nowCarried = 0, nowFromLive = 0,
      openFromSighting = 0, openSightingNoQuote = 0, openNoSighting = 0,
      openLabelledLegacy = 0, openFromVendor = 0, vendorSightingHeld = 0;
  // TEN-198 — FOUNDER RULING 2026-09-13 (gate 05ded3ab): the api-tennis bet365 OPEN
  // fallback. Three decisions, all his:
  //   capture   = WRITE-ONCE — "keep the first bet365 sighting whenever it appears,
  //               never overwrite". Measured 11/11 fixtures vs 5/11 for a build-time
  //               read; the build-time version would have missed the fixture that
  //               opened this issue. Write-once falls out of the existing carry-forward
  //               (a match that already carries an openingOdds never reaches a derive
  //               branch), so it is write-once BY CONSTRUCTION, not by a flag.
  //   placement = INTO m.openingOdds with a vendor tag (he chose this over a sibling
  //               field, overruling my recommendation). The consequence he accepted:
  //               every existing consumer of openingOdds picks the value up
  //               automatically, so the "OPEN anchor only — never NOW, never drift,
  //               never closing-line value" scope has to be enforced at each consumer
  //               by checking `vendor`. Those guards live in bsp-consult-dashboard.html
  //               (_openPinIsVendor / _openAnchorOf); do not remove one without the
  //               others.
  //   labelling = option A — the existing meta strip reads "bet365 via api-tennis".
  //
  // NOT the same thing as a cross-book fallback: this is the SAME book (bet365) via a
  // SECOND VENDOR, which is why it needs no new source ruling and does not reintroduce
  // the TEN-124 cross-book artefact.
  //
  // What we can and cannot honestly claim about it (measured 2026-09-13, 636 pre-match
  // leg-observations across 9 fixtures): 98.7% of api-tennis bet365 observations are the
  // SAME bet365 price, TRUNCATED to 2dp (1.667 -> 1.66; zero counter-examples matched
  // rounding instead) and often stale — median 5.2h, p90 10.7h, max 14.6h behind
  // oddspapi's stream. So the VALUE is a price bet365 genuinely showed, and the only
  // instant we can evidence is when WE saw it. Hence: no `at` (we do not know when
  // bet365 posted it), `seenAt` only, and its own `src`. Truncation also means this
  // price is never BETTER than oddspapi's and up to 0.01 worse — a small, systematic,
  // always-downward shade, which is the measured argument for keeping it out of CLV.
  const VENDOR_SRC = 'vendor-sighting';
  let vendorPostMatchRejected = 0;
  const pinVendorOpen = (m) => {
    if (m.openingOdds) return false;                 // write-once: never overwrite
    // PRE-MATCH ONLY. Caught in clean-context review, and it is the whole ballgame:
    // api-tennis keeps serving a fixture's Home/Away market AFTER the match ends, and
    // buildPastMatchObject() calls fetchApiTennisMatchOdds() for completed fixtures —
    // so without this guard a settled match with no oddspapi series would pin a
    // POST-MATCH price and publish it under the word "Opening". Write-once would then
    // make that permanent. m.bet365Now is already guarded the same way, for the same
    // reason. The honest path for a completed fixture is the one write-once already
    // gives us: the open is captured while the match is UPCOMING and carried forward
    // into the settled card by priorOdds. A completed fixture we never saw in time has
    // no open, and dashes — founder standing rule, missing data is a dash.
    if (m.finalScore) { if (m.apiTennisBet365) vendorPostMatchRejected++; return false; }
    const v = m.apiTennisBet365;
    if (!v || !(v.p1 > 0) || !(v.p2 > 0)) return false;
    if (typeof v.seenAt !== 'string' || !Number.isFinite(Date.parse(v.seenAt))) return false;
    m.openingOdds = { p1: v.p1, p2: v.p2, bookmaker: 'bet365',
                      seenAt: v.seenAt, src: VENDOR_SRC, vendor: 'api-tennis' };
    openFromVendor++;
    return true;
  };
  // ──────────────────────────────── TEN-225 ruling 4a (founder, 2026-09-18) ──
  // The per-book first sighting: "using ITS OWN first tick as Open".
  //
  // Every rule here is deliberately the SAME rule pinVendorOpen above already
  // obeys, because they answer one question for a different book list, and two
  // divergent copies of "what counts as an opening price" is how an opening
  // price stops meaning one thing:
  //   * WRITE-ONCE PER BOOK. A book already in m.bookOpens is never rewritten —
  //     "first sighting wins forever" (TEN-216 ruling, restated by the founder
  //     on this issue). A quote that vanishes and returns is a change, not a new
  //     open, so a book that drops out and comes back keeps its first price.
  //   * PRE-MATCH ONLY. api-tennis keeps serving a fixture's Home/Away market
  //     after the match ends, and buildPastMatchObject() calls get_odds for
  //     completed fixtures — so without this guard a settled match would pin a
  //     POST-MATCH price under the word "Opening", permanently, because
  //     write-once. That exact defect was caught in clean-context review on the
  //     vendor pin above; it is the same defect here and gets the same guard.
  //   * SEEN-BY-US ONLY. api-tennis carries no tick time, so the only instant we
  //     can evidence is our own observation. `seenAt`, never `at` — the same
  //     distinction the vendor pin draws, for the same measured reason.
  //   * BOTH LEGS. Enforced upstream in fetchApiTennisMatchOdds and restated
  //     here, so a future caller cannot bypass it.
  //
  // NOTHING RENDERS THIS YET. It exists so the takeover the founder asked for
  // HAS a first tick to switch to when the selection pass goes looking for one.
  // Reported as a capture, not dressed up as a live behaviour change.
  let bookOpensPinned = 0, bookOpensPostMatchRejected = 0;
  const pinBookOpens = (m) => {
    const raw = m.apiTennisBooks;
    if (!raw) return;
    if (m.finalScore) { bookOpensPostMatchRejected++; return; }
    const seenAt = new Date().toISOString();
    const out = m.bookOpens || {};
    for (const bk of Object.keys(raw)) {
      const v = raw[bk];
      if (!bk || out[bk]) continue;                    // write-once, per book
      if (!(v && v.p1 > 0 && v.p2 > 0)) continue;      // both legs or nothing
      // {p1, p2, seenAt} ONLY. `src`/`vendor` are constant for every entry this
      // function can ever write — it is the sole writer and api-tennis is its sole
      // source — so storing them per book per match is 45 bytes of the same two
      // strings repeated. MEASURED: at ~9 books on 75 matches that is 81 KB raw on
      // a 2.75 MB matches.json, which is the payload budget this app has spent two
      // issues moving data OUT of. The provenance is not lost: the loader stamps
      // source='api-tennis', ts_kind='sighting' and label='last seen' from the
      // field's definition, exactly as it already does for the bet365 fallback.
      out[bk] = { p1: v.p1, p2: v.p2, seenAt };
      bookOpensPinned++;
    }
    if (Object.keys(out).length) m.bookOpens = out;
  };

  // ───────── TEN-225 item I(1) — CHANGE DETECTION ON THE api-tennis NOW ──────
  // Founder 2026-09-19: "Only publish on an actual change; an unchanged sweep
  // must not advance anything except the observation clock."
  //
  // TWO CLOCKS, and the whole point is that they move independently:
  //   seenAt  ADVANCES every sweep. It answers "how fresh is this reading" and
  //           is what ruling A's header bound reads. An unchanged sweep is still
  //           a real observation, so this must move — that is the "except" in
  //           the founder's sentence.
  //   since   DOES NOT advance while the price is unchanged. It answers "how
  //           long has the book been at this number", which is the question
  //           `at` answers for oddspapi and which api-tennis cannot answer for
  //           itself (vendor-confirmed: no timestamps on any price).
  //
  // `since` is OURS, derived from consecutive observations, and is labelled as a
  // first-seen rather than a book-post instant everywhere it surfaces. It is a
  // LOWER bound on how long the price has stood: the book may have moved to this
  // number before we first saw it. Erring that way can only overstate how
  // recently it moved, never understate it — the same direction ruling N's
  // fetch-instant stamp errs in, and for the same reason.
  // ───────────────── TEN-225 item 4 — J, WIRED AND SCOPED ─────────────────
  // api-tennis, verbatim (2026-09-18): they "store and display the LATEST ODDS
  // RECEIVED BEFORE THE MATCH STARTS". On a FINISHED fixture that is, by their
  // own definition, a Close — which is why it is captured here and not through
  // trackBookNow, whose `if (m.finalScore) return` guard is correct and stays.
  // Two different claims about the same number: before the off it is a Now and
  // must be withheld after it; after the off it is the last pre-match price.
  //
  // MEASURED before wiring (n=120 Challenger fixtures, both books present):
  // bet365's api-tennis price sits 0.43 implied-probability points from our
  // pinned bet365 close, median |Δ price| 0.017, 12.5% identical to the tick.
  // Every OTHER book sits at 1.7-1.9pp, which is ordinary cross-book spread —
  // the gap between those two numbers is the evidence that this really is the
  // same book's closing quote and not a coincidence.
  //
  // ⚠️ WHAT IS RECORDED WITH IT, because the founder asked for it in the DATA
  // and not only in the tooltip: `noTimestamp` and `noLagCheck`. The feed
  // carries no clock, so the <=60-min lag limb every other Close must pass
  // cannot be applied to this one at all. A consumer that forgets that would be
  // treating an unaged price as an aged one.
  //
  // bet365 ONLY. "Do NOT use Betano/1xBet as a 'bet365 close' on Davis Cup —
  // different books." They are not written here under any name; if they are to
  // fill a dash later it is as a labelled fallback under their own book, which
  // is a separate ruling.
  let atCloseWritten = 0;
  const pinApiTennisClose = (m) => {
    if (!m.finalScore) return;                 // a Close needs a finished match
    const raw = m.apiTennisBooks;
    if (!raw) return;
    const bk = Object.keys(raw).find(k => String(k).toLowerCase() === 'bet365');
    if (!bk) return;
    const v = raw[bk];
    if (!(v && v.p1 > 0 && v.p2 > 0)) return;  // both legs or nothing
    m.apiTennisClose = {
      p1: v.p1, p2: v.p2, book: 'bet365', src: 'api-tennis',
      // Stated in the row, not inferred by the reader.
      noTimestamp: true, noLagCheck: true,
      seenAt: new Date().toISOString(),        // when WE read it, never the cut
    };
    atCloseWritten++;
  };
  let bookNowChanged = 0, bookNowHeld = 0;
  const trackBookNow = (m, carried) => {
    const raw = m.apiTennisBooks;
    if (!raw) return;
    // A settled fixture's current price is a post-match quote, not a Now. Same
    // guard pinBookOpens applies, for the same reason.
    if (m.finalScore) return;
    const seenAt = new Date().toISOString();
    const prev = (carried && carried.bookNow) || {};
    const out = {};
    for (const bk of Object.keys(raw)) {
      const v = raw[bk];
      if (!(v && v.p1 > 0 && v.p2 > 0)) continue;     // both legs or nothing
      const was = prev[bk];
      // Compared on the PRICE PAIR only. Comparing the whole object would make
      // every sweep a "change", because seenAt is in it — the bug that would
      // turn this guard into a no-op while still looking implemented.
      const unchanged = was && was.p1 === v.p1 && was.p2 === v.p2;
      out[bk] = {
        p1: v.p1, p2: v.p2,
        seenAt,                                        // advances always
        since: unchanged ? was.since : seenAt,         // holds while unchanged
      };
      if (unchanged) bookNowHeld++; else bookNowChanged++;
    }
    if (Object.keys(out).length) m.bookNow = out;
  };
  for (const m of matches) {
    const carried = priorOdds.get(`id:${m.id}`)
      || priorOdds.get(`np:${m.date}|${normalizeName(m.p1)}|${normalizeName(m.p2)}`);
    // Carry the opening forward verbatim (first tick, never affected by in-play).
    // The closing is handled in the derivation block below with a pre-start
    // validity check, so an in-play close pinned by an earlier pipeline version
    // is not blindly resurrected here.
    if (carried && carried.openingOdds) { m.openingOdds = carried.openingOdds; openPreserved++; }
    // TEN-225 ruling 4a — carry the per-book first sightings forward, then pin any book
    // seen for the FIRST time on this run. Order matters and is the whole guarantee:
    // carry first, so pinBookOpens sees the existing keys and its write-once test
    // (`if (out[bk]) continue`) has something to be true about. Pinned here rather than
    // inside the oddsMovement branches below because a book's first sighting has nothing
    // to do with whether oddspapi has a bet365 series for the fixture — both `continue`
    // paths down there would skip it, which is the bug TEN-198 had to be patched for on
    // the vendor open.
    if (carried && carried.bookOpens) m.bookOpens = carried.bookOpens;
    pinBookOpens(m);
    // Order matters: trackBookNow needs the PREVIOUS run's bookNow to tell an
    // unchanged price from a new one, so it is handed `carried` directly rather
    // than reading m.bookNow (which this run has not written yet).
    trackBookNow(m, carried);
    pinApiTennisClose(m);
    // Guarded on !finalScore: a match with no oddsMovement at all `continue`s below before
    // reaching the delete, so an unguarded carry-forward would leave a stale live price
    // pinned to a settled card forever.
    if (!m.finalScore && carried && carried.bet365Now && !m.bet365Now) {
      m.bet365Now = carried.bet365Now; nowCarried++;
    }

    const books = m.oddsMovement && m.oddsMovement.books;
    if (!books || !Object.keys(books).length) {
      // TEN-198 exit path 1 of 2 — NO oddspapi movement data at all. This is the path
      // Zverev-Shelton took: oddspapi 404s the fixture on /v4/historical-odds, so it
      // never gets an oddsMovement block and `continue` dropped it before any open
      // could be pinned. Both exit paths need the fallback or it silently misses the
      // fixtures it was built for.
      pinVendorOpen(m);
      continue;
    }
    const preferred = m.odds && m.odds.bookmaker;
    const mostPopRef = Object.keys(books).reduce((best, n) => {
      const len = (books[n].p1 || []).length + (books[n].p2 || []).length;
      const bl = best ? (books[best].p1 || []).length + (books[best].p2 || []).length : -1;
      return len > bl ? n : best;
    }, null);
    // TEN-124 (founder ruling 2026-09-02, comment): ALWAYS base the open→close
    // journey on bet365 — the most trustable soft book. Both legs pin to bet365
    // whenever it is present (it is for 50/50 completed cards with movement data),
    // which is a single-book journey by construction. bet365 slow-polls pre-match,
    // so a completed match whose bet365 stream never proves a pre-first-ball
    // reference (no in-play onset burst off bet365's own cadence) DASHES — we never
    // substitute another book (founder standing rule: a missing close is a dash).
    // If bet365 is entirely absent for a completed match, dash the whole journey
    // rather than show a cross-book artefact.
    //
    // TEN-179 item 1 (founder ruling 2026-09-10) EXTENDS that to upcoming matches: "NOW
    // pinned to Bet365. Both legs from Bet365, no cross-book fallback." The old
    // non-completed fallback to the headline / most-populated book is therefore REMOVED —
    // an upcoming match with no bet365 stream now has no OPEN and dashes, exactly as a
    // completed one does. In practice this is already unreachable for fresh data
    // (refresh-odds-history.py has captured bet365 ONLY since ecd6ed9), but a matches.json
    // entry pinned by an older multi-book run could still take it, and that is precisely
    // the cross-book artefact the ruling removes. `preferred`/`mostPopRef` survive only in
    // the diagnostic log below.
    const BET365 = 'bet365';
    const hasBet365 = books[BET365] && (books[BET365].p1 || []).length && (books[BET365].p2 || []).length;
    const ref = hasBet365 ? BET365 : null;
    if (!ref && !m.finalScore && (preferred || mostPopRef)) crossBookDropped++;
    const s = ref && books[ref];
    const p1 = (s && s.p1) || [];
    const p2 = (s && s.p2) || [];
    if (!p1.length || !p2.length) {
      // No usable bet365 stream: dash the whole journey rather than leave a cross-book
      // carried opening standing next to a dashed close (completed) or a dashed NOW
      // (upcoming — TEN-179 item 1 extends the rule to both views).
      //
      // TEN-198 — a VENDOR pin is exempt. The reason this branch nulls is that the
      // carried open would be from ANOTHER BOOK; a vendor pin is bet365, reached
      // through api-tennis instead of oddspapi, so keeping it is the single-book rule
      // holding rather than being broken. Nulling it here would also make the fallback
      // self-defeating: these fixtures are precisely the ones with no oddspapi stream.
      if (m.openingOdds && m.openingOdds.vendor) { vendorSightingHeld++; continue; }
      if (m.openingOdds) { m.openingOdds = null; openPreserved--; }
      // TEN-198 exit path 2 of 2 — the explicit dash branch: oddspapi returned SOME
      // book for this fixture but no usable bet365 legs.
      pinVendorOpen(m);
      continue;
    }

    // Drop a carried opening pinned in a DIFFERENT book so the opening is re-derived from
    // the same (bet365) stream as the close/NOW. TEN-179 item 1: no longer completed-only.
    // TEN-198: a vendor pin names bookmaker 'bet365' and so is never caught here — which
    // is correct, it is the same book. Spelled out because `vendor` and `bookmaker` are
    // different questions and conflating them would silently drop every fallback pin.
    if (m.openingOdds && m.openingOdds.bookmaker !== ref) { m.openingOdds = null; openPreserved--; }

    const afid = m.oddsMovement && m.oddsMovement.fixtureId;

    // openingOdds — FOUNDER RULING 2026-09-11 (gate a0a2446b), TEN-179:
    //
    //   "OPEN is the last price Bet365 was actually showing when we first looked —
    //    never series[0], never an ingestion instant."
    //
    // series[0] is the earliest point of whatever history oddspapi hands back, which is
    // oddspapi's own INGESTION instant, not bet365's market open. The proof is one line:
    // two unrelated US Open fixtures (Zverev, Tiafoe — different tournaments' worth of
    // start times apart) both "opened" at 2026-09-10T13:41:00.351Z and .855Z — 504 ms
    // apart. bet365 did not open two markets in the same half-second; that is one
    // ingestion batch. Generalises the 91.8% (214/233) finding on TEN-179.
    //
    // The honest pin is therefore the last quote at or before `firstSeenAt` — the instant
    // WE first held a price for this fixture, stamped prospectively and frozen by
    // open_monitor() in refresh-odds-history.py. That is a price bet365 was genuinely
    // showing at a moment we can evidence, rather than a timestamp manufactured by the
    // data provider's batch job.
    //
    // FORWARD-ONLY (founder, same ruling): "the already-published opens stay as they are
    // — I'm not retroactively changing numbers we can't verify either way." That falls
    // out of the carry-forward above: a match that already carries an openingOdds never
    // reaches this branch. Only a fixture pinned for the FIRST time after this ships gets
    // the new anchor, which is exactly the ruled scope.
    //
    // Fallback is explicit, counted and reported, never silent: no firstSeenAt (a fixture
    // whose series predates the open-monitor) or no quote at or before it leaves the old
    // series[0] behaviour in place. It is not made to look like a sighting-anchored pin.
    if (!m.openingOdds) {
      const fsMs = afid && firstSeenByFixture.has(afid)
        ? Date.parse(firstSeenByFixture.get(afid)) : NaN;
      // FOUNDER RULING 2026-09-11, REVERSING the 2026-09-10 gate, deliberately:
      // "If the only open we have is oddspapi's ingestion point, publish it rather
      // than showing nothing... Where both are available, prefer the honest pin."
      // So the fallback is no longer an unlabelled series[0] — it is an explicitly
      // named 'ingestion' pin. The VALUE is unchanged either way; what changes is
      // that the card can now say which of the two it is, which is the other half
      // of the ruling ("report which of the two each published open came from").
      //
      // src === null previously meant BOTH "ingestion point" and "field simply not
      // set", which is exactly the ambiguity that makes a split unreportable off
      // the published board. Every open pinned from here on names its source.
      let o1 = p1[0], o2 = p2[0], src = 'ingestion';
      if (Number.isFinite(fsMs)) {
        const h1 = lastAtOrBefore(p1, fsMs), h2 = lastAtOrBefore(p2, fsMs);
        if (h1 && h2) { o1 = h1; o2 = h2; src = 'first-sighting'; openFromSighting++; }
        else openSightingNoQuote++;       // sighting known but series starts after it
      } else {
        openNoSighting++;                 // pre-monitor fixture: series[0], as before
      }
      m.openingOdds = { p1: o1[1], p2: o2[1], bookmaker: ref, at: o1[0], src };
      if (src === 'first-sighting') {
        // Keep the evidence on the record next to the number it justifies, so the
        // lag between bet365 posting and our first look stays auditable off the
        // published board alone.
        m.openingOdds.seenAt = new Date(fsMs).toISOString();
      }
      openDerived++;
    }

    // TEN-179 item 1 — archive vs live capture, whichever open is GENUINELY earliest.
    // Same book (bet365), same endpoint, so this is a strictly-earlier-timestamp swap and
    // never a cross-book or derived value. Only replaces when the archive's first point
    // predates the pinned one; ties and later points leave the pin untouched.
    //
    // GATED by the 2026-09-11 ruling: the archive stores the same /v4/historical-odds
    // series reduced to open + close + 22 interior points, so its first point is ALSO an
    // oddspapi ingestion instant. Letting it overwrite a sighting-anchored pin would
    // reintroduce, through the back door, precisely the value the ruling forbids. A
    // fixture with no first-sighting anchor is untouched — that path is the earlier
    // 2026-09-10 "genuinely earliest" ruling and stays live for pre-monitor fixtures.
    //
    // TEN-198: a VENDOR pin is also off-limits to the swap, for the same reason the
    // honest pin is — the archive's first point is an oddspapi ingestion instant, while
    // the vendor pin is a bet365 price we can evidence we saw. Letting the archive win
    // would replace a sighting with an ingestion point, i.e. the exact inversion the
    // 2026-09-11 ruling forbids, and would move a number that has already been
    // published (forward-only). The `at` guard below happens to catch it too — a vendor
    // pin carries no `at` — but that is incidental, and an explicit test is what an
    // explicit rule deserves.
    const arc = afid ? archiveOpens.get(afid) : null;
    if (arc && m.openingOdds && m.openingOdds.src !== 'first-sighting' && !m.openingOdds.vendor
        && Number.isFinite(Date.parse(m.openingOdds.at))
        && arc.atMs < Date.parse(m.openingOdds.at)) {
      m.openingOdds = { p1: arc.p1, p2: arc.p2, bookmaker: BET365,
                        at: new Date(arc.atMs).toISOString(), src: 'archive' };
      openFromArchive++;
    }

    // TEN-179 item 1 — m.bet365Now: the NOW leg of the Upcoming card, pinned to bet365 off
    // the SAME stream as the open so open → now is one book and one series. Upcoming only:
    // a completed card shows open → CLOSE and must never pick up a post-start price. The
    // point is taken at-or-before `now`, so an in-play tick from a match already underway
    // can never be selected either. Re-derived every run (it is a live price, not a pin);
    // the carry-forward above only covers runs where no fresh stream arrived.
    if (!m.finalScore) {
      const nowMs = Date.now();
      const n1 = lastAtOrBefore(p1, nowMs), n2 = lastAtOrBefore(p2, nowMs);
      // TEN-179 cadence (a), founder ruling 2026-09-10: the metered hourly refresher
      // (refresh-odds.py via odds-now.yml) writes m.bet365Now with src 'live' and an
      // observedAt. This series is captured 3-hourly, so re-deriving unconditionally
      // would overwrite an hourly read with a staler one and the approved cadence
      // would never reach the card.
      //
      // The test is observedAt vs oddsMovement.capturedAt — "when did we last LOOK
      // at bet365" on both sides. It deliberately does NOT compare the two `at`
      // values: `at` is when bet365 last MOVED the price, so a price that has sat
      // unchanged for 20h carries a 20h-old `at` while being perfectly current, and
      // ranking on that would pick the stale read every time. Both sources are
      // bet365 and both carry bet365's own change instant (measured identical on
      // three live fixtures, 2026-09-10), so this only ever chooses the more
      // recently observed of two reads of the same book — never a cross-book swap.
      const liveObs = (m.bet365Now && m.bet365Now.src === 'live')
        ? Date.parse(m.bet365Now.observedAt || '') : NaN;
      const seriesObs = Date.parse((m.oddsMovement && m.oddsMovement.capturedAt) || '');
      const keepLive = Number.isFinite(liveObs)
        && (!Number.isFinite(seriesObs) || liveObs > seriesObs);
      if (keepLive) {
        nowFromLive++;
      } else if (n1 && n2) {
        m.bet365Now = { p1: n1[1], p2: n2[1], bookmaker: BET365,
                        at: (Date.parse(n1[0]) >= Date.parse(n2[0])) ? n1[0] : n2[0] };
        // TEN-179 stale-NOW monitor (founder ruling 2026-09-11: measure staleness on the
        // PUBLISHED board, at 120 minutes). Sharding strips oddsMovement before the board
        // ships, so `capturedAt` — the only record of when we last LOOKED at bet365 on
        // this path — does not survive to the published artefact. The live path already
        // carries its own observedAt; stamping the series path too means both NOW paths
        // expose a capture clock and the monitor never has to fall back to `at`, which is
        // when bet365 last MOVED the price and would read a quiet market as a dead
        // pipeline. src distinguishes the two without changing the keepLive test below
        // (which requires src === 'live').
        const capAt = m.oddsMovement && m.oddsMovement.capturedAt;
        if (typeof capAt === 'string' && Number.isFinite(Date.parse(capAt))) {
          m.bet365Now.observedAt = capAt;
        }
        m.bet365Now.src = 'series';
        nowPinned++;
      }
    } else if (m.bet365Now) {
      delete m.bet365Now;   // completed cards render open → close; drop the stale live leg
    }

    // closingOdds: last real quote at/before the match start — completed matches
    // only. A close pinned by an earlier run is kept ONLY if it is a genuine
    // pre-start quote; an in-play price (close.at after the start we now compute)
    // is discarded and re-derived, so old corrupt pins self-heal. If no reliable
    // start is found, or no quote exists before it, the close is left UNSET so it
    // dashes at display rather than showing an in-play price (data-honesty rule:
    // never approximate — dash where the pre-match close is missing).
    if (m.finalScore) {
      // Preference order for the pre-first-ball cutoff, most proven first:
      //   0. odds-card-state `startTs` — the ACTUAL start (TEN-295, founder 2026-09-26 card
      //      f8b311c9). The scheduled starts below run late when a match goes on early:
      //      Harris v Kovacevic began 10:31:59Z against a 10:35Z schedule, and its close was
      //      pinned at 10:32:14Z — an in-play price.
      //   1. m.startTs           — real epoch, present only on Odds-API merges.
      //   2. oddsMovement.startTime — the joined oddspapi fixture's own UTC start
      //      (TEN-179). Also a real scheduled instant, and present on exactly the
      //      `past-<eventKey>` matches where startTs is absent — i.e. every match
      //      that carries a closing.
      //   3. inPlayOnset(s)      — cadence proxy, last resort.
      //
      // Why 2 was added: the cadence proxy is not reliably pre-first-ball.
      // Measured over the 8 settled matches on 2026-09-10, onset fired 8/8 but
      // landed AFTER the true start on 2 of them (+4.4 and +3.4 min), and on both
      // the "close" it selected was an in-play price — Zverev-Darderi pinned
      // 1.062/10.00 against a true pre-match 1.10/7.00. That is the exact TEN-124
      // failure the founder ruled out, reached by a different route. A real
      // scheduled start removes the inference entirely.
      const ocsStartMs = ocsStartByKey.get(ocsMatchKey(m.date, m.p1, m.p2));
      const startMs = closeCutMs(m, ocsStartMs, () => inPlayOnset(s));
      const prior = carried && carried.closingOdds;
      // Preserve a prior close only if it is a genuine pre-start quote from bet365 (the book
      // we now pin both legs to) AND the series re-read at this cut gives the same close
      // (keepCarriedClose) — otherwise it is re-derived from `ref`, so a close pinned
      // cross-book, in-play, or under an earlier cut is corrected rather than frozen
      // (TEN-124 bet365 single-book journey; TEN-295 item 2).
      const c1 = Number.isFinite(startMs) ? lastAtOrBefore(p1, startMs) : null;
      const c2 = Number.isFinite(startMs) ? lastAtOrBefore(p2, startMs) : null;
      const derivedClose = (c1 && c2) ? { p1: c1[1], p2: c2[1], bookmaker: ref, at: c1[0] } : null;
      if (keepCarriedClose(prior, derivedClose, startMs, ref, Number.isFinite(ocsStartMs))) {
        m.closingOdds = prior; closePreserved++;
      } else if (derivedClose) {
        m.closingOdds = derivedClose;
        if (prior) closeHealed++; else closeDerived++;     // prior present == corrupt/cross-book/early pin replaced
      } else { closeDashed++; }                             // no pre-start quote, or no PROVEN pre-first-ball reference -> dash (TEN-124 tighten)
    }
  }
  // TEN-198 — the raw api-tennis sighting is a CARRIER into the block above, not a
  // published field. Strip it before matches.json is written: persisting it would put a
  // second, unlabelled bet365 price on the board next to the pinned one, and the whole
  // point of the vendor tag is that there is exactly one open and it says where it came
  // from. The evidence that justifies the number survives on the pin itself (`seenAt`).
  for (const m of matches) { if ('apiTennisBet365' in m) delete m.apiTennisBet365; }
  // TEN-225 ruling 4a — same strip, same reason: the raw per-book map is a build-time
  // carrier, not payload. m.bookOpens (the write-once pin derived from it) IS payload
  // and stays. Leaving the carrier in would add every book's current price to
  // matches.json on every run, which is the payload budget this app moves data OUT of.
  for (const m of matches) { if ('apiTennisBooks' in m) delete m.apiTennisBooks; }
  // Report the anchor mix out loud. The founder asked for "how many fixtures actually
  // change in the first week", and this line is where that number is read off: every
  // openFromSighting is a fixture whose OPEN is now a price bet365 was provably showing
  // when we looked, rather than an oddspapi ingestion instant.
  console.log(`OPEN anchor (founder ruling 2026-09-11, forward-only) — ${openFromSighting} pinned to the last bet365 quote at/before our first sighting / ${openNoSighting} fell back to series[0] (no firstSeenAt: fixture predates the open-monitor) / ${openSightingNoQuote} had a first sighting but no quote at/before it. Preserved opens are untouched by this rule.`);
  // THE SPLIT the founder asked for, counted over what is actually about to be
  // published rather than over this run's decisions — a preserved open is published
  // too, and counting only the freshly-derived ones would understate the ingestion
  // share to near zero on a quiet board. Read off m.openingOdds.src, which every
  // published open now carries.
  {
    const mix = { 'first-sighting': 0, ingestion: 0, archive: 0, [VENDOR_SRC]: 0 };
    let tot = 0;
    for (const m of matches) {
      if (!m.openingOdds || (m.openingOdds.p1 == null && m.openingOdds.p2 == null)) continue;
      tot++;
      let s = m.openingOdds.src;
      // TEN-198: VENDOR_SRC must be in this accepted set. It is not decoration — the
      // branch below REWRITES any unrecognised src to 'ingestion', so omitting it would
      // relabel every api-tennis pin as an oddspapi ingestion point on the very next
      // run, and the vendor tag the founder ruled for would be a lie one rebuild later.
      if (s !== 'first-sighting' && s !== 'ingestion' && s !== 'archive' && s !== VENDOR_SRC) {
        // LABEL ONLY, never a value change (founder: "the already-published opens stay
        // as they are"). An open pinned before the 2026-09-11 ruling carries no `src`,
        // because every pre-ruling pin was series[0] — the oddspapi ingestion point —
        // and the archive path has stamped 'archive' since it shipped. An absent `src`
        // is therefore PROVABLY the ingestion point, and naming it states a fact about
        // a number that does not move. Done here rather than on the carry-forward path
        // because THIS loop is where "published" is defined: it catches an open that
        // reached the board without a priorOdds hit as well as one that was carried.
        // Spread, not mutate: one priorOdds record is shared by two map keys.
        m.openingOdds = { ...m.openingOdds, src: 'ingestion' };
        s = 'ingestion';
        openLabelledLegacy++;
      }
      mix[s]++;
    }
    const pct = n => tot ? `${(100 * n / tot).toFixed(1)}%` : 'n/a';
    console.log(`OPEN provenance split (founder ruling 2026-09-11 item 1) over ${tot} published open(s) — `
      + `${mix['first-sighting']} (${pct(mix['first-sighting'])}) honest pin: a bet365 price we can evidence we saw / `
      + `${mix.ingestion} (${pct(mix.ingestion)}) oddspapi ingestion point / `
      + `${mix.archive} (${pct(mix.archive)}) archive ingestion point (earlier than ours) / `
      + `${mix[VENDOR_SRC]} (${pct(mix[VENDOR_SRC])}) bet365 via api-tennis (TEN-198 fallback: no oddspapi series for the fixture). `
      + `${openLabelledLegacy} pre-ruling open(s) were labelled 'ingestion' this run (label only — no value changed).`);
    // TEN-198 — the fallback's own line. Counted separately from the split above so a run
    // where oddspapi is healthy reads "0 pinned" rather than being silently absent, and a
    // run where it is not shows exactly how many cards the second vendor rescued. Kept
    // inside this block so tools/test-open-provenance.js, which slices the source from
    // `let openDerived` to this block's closing brace, actually runs it.
    console.log(`OPEN fallback (founder ruling 2026-09-13, TEN-198) — ${openFromVendor} open(s) pinned to bet365 via api-tennis`
      + ` (write-once, OPEN anchor only: excluded from drift, the open→close journey, the movement sorts and CLV);`
      + ` ${vendorSightingHeld} carried vendor pin(s) held against a bet365-less oddspapi stream;`
      + ` ${vendorPostMatchRejected} post-match sighting(s) REJECTED (a settled fixture's live api-tennis price is not an open).`);
  }
  // TEN-295 item 1 — m.pinClose, the Pinnacle board close (pinnacleCloseOf), on every FINISHED
  // card. Re-derived whenever this run holds the chart series; a run without them (or a re-read
  // with no pre-start pair) carries the prior pin while it is still before the cut — never
  // invents one.
  {
    const pcSrc = { 'Pinnacle +30s (Oddspapi)': 0, 'Pinnacle (api-tennis)': 0 };
    let pcDash = 0, pcCarried = 0, pcActual = 0, pcSeen = 0;
    const capSeen = capturedSeenByEvent();
    for (const m of matches) {
      if (!m.finalScore) { if ('pinClose' in m) delete m.pinClose; continue; }
      const carried = priorOdds.get(`id:${m.id}`)
        || priorOdds.get(`np:${m.date}|${normalizeName(m.p1)}|${normalizeName(m.p2)}`);
      const prior = carried && carried.pinClose;
      const st = pinCloseStart(m, ocsStartByKey.get(ocsMatchKey(m.date, m.p1, m.p2)));
      const hasChart = !!(m.oddsMovement && m.oddsMovement.chart && m.oddsMovement.chart.books);
      let pc = hasChart ? pinnacleCloseOf(m, st.ms, st.basis, st.ageRefMs) : null;
      // No chart this run, or a re-read with no pre-start pair: a proven prior pin stands — never
      // erased by a thinner read — but only while it is still before today's cut.
      if (!pc && pinCloseStillPreStart(prior, st.ms)) { pc = prior; pcCarried++; }
      if (pc) {
        const meta = m.oddsMovement && m.oddsMovement.chart && m.oddsMovement.chart.meta;
        const ck = meta && meta['Pinnacle +30s'] && meta['Pinnacle +30s'].checkedAt;
        const cap = capSeen.get(String(m.id || '').replace(/^[a-z]+-/, ''));
        const seen = pinCloseSeenAt(pc, st.ms, [
          pc.source === 'Pinnacle +30s (Oddspapi)' ? { ts: ck } : null,
          prior && { ts: prior.seenAt, p1: prior.p1, p2: prior.p2 },
          cap && { ts: cap.seenAt, p1: cap.p1, p2: cap.p2 },
          pc.seenAt ? { ts: pc.seenAt } : null]);
        if (seen) { pc = Object.assign({}, pc, { seenAt: seen }); pcSeen++; } else if (pc.seenAt) { pc = Object.assign({}, pc); delete pc.seenAt; }
      }
      if (pc) { m.pinClose = pc; pcSrc[pc.source] = (pcSrc[pc.source] || 0) + 1; if (pc.startBasis === 'actual') pcActual++; }
      else { delete m.pinClose; pcDash++; }
    }
    const fin = matches.filter(m => m.finalScore).length;
    console.log(`Pinnacle board close (TEN-295) over ${fin} finished card(s): `
      + Object.entries(pcSrc).map(([k, v]) => `${v} ${k}`).join(' / ')
      + ` / ${pcDash} dash (${pcCarried} carried from the prior run; ${pcActual} cut at the card-state actual start; ${pcSeen} stamped at our last sighting).`);
  }
  console.log(`Odds snapshots — opening: ${openDerived} derived / ${openPreserved} preserved / ${openFromArchive} re-pinned earlier from the bet365 archive; closing (completed only): ${closeDerived} derived / ${closePreserved} preserved / ${closeHealed} healed (cross-book/in-play/superseded pin replaced) / ${closeDashed} dashed (no proven pre-first-ball reference).`);
  console.log(`bet365 NOW (upcoming only, TEN-179 item 1) — ${nowFromLive} kept from the hourly metered read / ${nowPinned} derived from the 3-hourly series / ${nowCarried} carried forward; ${crossBookDropped} upcoming match(es) dropped a cross-book open rather than fall back to another book.`);
  // TEN-225 ruling 4a — the per-book first sighting. Printed with its counters so the
  // Actions log shows the capture growing (or not) rather than leaving it to be inferred
  // from the payload; a silent capture is indistinguishable from a broken one.
  {
    // TEN-225 item I(1) — the change detector's own numbers, so "only publish on
    // an actual change" is a measured claim rather than a described intention.
    // A run where held is 0 and changed is large means the carry-forward is
    // broken, not that the market is busy.
    const nowBooks = matches.filter(m => m.bookNow && Object.keys(m.bookNow).length);
    console.log(`api-tennis NOW (TEN-225 item I) — ${bookNowChanged} price(s) CHANGED,`
      + ` ${bookNowHeld} unchanged (observation clock advanced, \`since\` held);`
      + ` ${nowBooks.length} fixture(s) carry a current per-book price.`
      + ` Bulk get_odds: ${_atOddsByDate.size} date payload(s) this run`
      + ` (${[..._atOddsByDate.values()].filter(e => e.error).length} failed).`);
    const withBooks = matches.filter(m => m.bookOpens && Object.keys(m.bookOpens).length);
    const distinct = new Set();
    withBooks.forEach(m => Object.keys(m.bookOpens).forEach(b => distinct.add(b)));
    console.log(`Per-book OPEN sightings (TEN-225 ruling 4a) — ${bookOpensPinned} new pin(s) this run;`
      + ` ${withBooks.length} of ${matches.length} match(es) now carry one;`
      + ` ${distinct.size} distinct book(s): ${[...distinct].sort().join(', ') || 'none'};`
      + ` ${bookOpensPostMatchRejected} post-match payload(s) REJECTED (a settled fixture's live price is not an open).`
      + ` Write-once per book; capture only — no surface renders these yet.`);
  }

  // ---- Frozen Pinnacle opening line + base-state switch log ----
  // (Model v2.0 STEP 2; founder decision 2026-07-24.) The base-probability
  // model's State-2 anchor is the FIRST captured Pinnacle two-way line, frozen
  // so the anchor never drifts as tick history changes on later runs. Same
  // derive-once/pin/carry-forward rule as openingOdds above: derive from the
  // sane opening tick, write { p1, p2, ts, vfP1 } ONCE, inherit verbatim after,
  // and log the alt-book(State 1)/Elo(State 3) -> Pinnacle(State 2) switch the
  // first time a match freezes. Runs while m.oddsMovement is still attached
  // (before the odds shard strip below) and before matches.json is written, so
  // the frozen field persists. CLAUDE.md persistence rule: never recomputed.
  const { pinnacleSeries: pinSeriesFor, bookSeries: bookSeriesFor, vigFree: vigFreeFor } =
    require('./h2h-model/price');
  const altAnchorBooks = require('./h2h-model/config').marketAnchorBooks.alternatives;
  const priorPinOpen = new Map();
  // Frozen value snapshot (model fair + edge-vs-Pinnacle at first State-2 entry)
  // is carried forward with the SAME rule, from the same prior matches.json.
  const priorValueSnap = new Map();
  try {
    const priorP = JSON.parse(fs.readFileSync('matches.json', 'utf8'));
    for (const pm of priorP) {
      if (pm.pinnacleOpen) {
        priorPinOpen.set(`id:${pm.id}`, pm.pinnacleOpen);
        priorPinOpen.set(`np:${pm.date}|${normalizeName(pm.p1)}|${normalizeName(pm.p2)}`, pm.pinnacleOpen);
      }
      if (pm.valueSnapshot) {
        priorValueSnap.set(`id:${pm.id}`, pm.valueSnapshot);
        priorValueSnap.set(`np:${pm.date}|${normalizeName(pm.p1)}|${normalizeName(pm.p2)}`, pm.valueSnapshot);
      }
    }
  } catch (e) { /* first run — nothing pinned to carry forward */ }

  const pinSwitchEvents = [];
  let pinFrozen = 0, pinPreserved = 0;
  for (const m of matches) {
    const carried = priorPinOpen.get(`id:${m.id}`)
      || priorPinOpen.get(`np:${m.date}|${normalizeName(m.p1)}|${normalizeName(m.p2)}`);
    if (carried) { m.pinnacleOpen = carried; pinPreserved++; continue; } // never recompute
    const s = pinSeriesFor(m);
    if (!s || !s.opening) continue;
    const vf = vigFreeFor(s.opening.p1, s.opening.p2);
    if (!vf) continue;
    const ts = s.opening.ts || null;   // api-tennis Pinnacle first sighting (bookOpens.Pncl.seenAt)
    m.pinnacleOpen = { p1: s.opening.p1, p2: s.opening.p2, ts, vfP1: Math.round(vf.p1 * 1e4) / 1e4 };
    pinFrozen++;
    // Switch event: what was this match anchored on before Pinnacle appeared?
    let altAnchor = null;
    for (const b of altAnchorBooks) {
      const bs = bookSeriesFor(m, b);
      if (bs && bs.opening && bs.opening.vfP1 != null) {
        altAnchor = { book: b, vfP1: Math.round(bs.opening.vfP1 * 1e4) / 1e4 };
        break;
      }
    }
    pinSwitchEvents.push({
      id: m.id, date: m.date, p1: m.p1, p2: m.p2,
      from: altAnchor ? { state: 1, book: altAnchor.book, vfP1: altAnchor.vfP1 } : { state: 3 },
      to: { state: 2, book: 'Pinnacle', vfP1: m.pinnacleOpen.vfP1, ts },
      switchedAt: nowIso,
    });
  }
  if (pinFrozen || pinPreserved) {
    console.log(`Pinnacle opening line — ${pinFrozen} newly frozen, ${pinPreserved} preserved (never recomputed).`);
  }
  if (pinSwitchEvents.length) {
    let priorSwitches = [];
    try { priorSwitches = JSON.parse(fs.readFileSync('pinnacle-switch-log.json', 'utf8')); } catch (e) { /* none yet */ }
    const merged = priorSwitches.concat(pinSwitchEvents);
    writeJsonAtomic('pinnacle-switch-log.json', merged);
    console.log(`Logged ${pinSwitchEvents.length} base-state switch event(s) -> pinnacle-switch-log.json (${merged.length} total).`);
  }

  // Recent-form rows move OUT of matches.json into one lazy shard per player.
  //
  // Measured on the live file before this change: the two row arrays were
  // 975 KB — 27.7% of a 3.5 MB matches.json — and NOTHING on the page-load path
  // read a single one of them. Every reader (the Form tab, Recent Results) sits
  // behind openAnalysisModal, and the match card needs only the scalar
  // m.p1RecentForm pct, which stays right here. So a visitor was downloading a
  // quarter of the critical path to render nothing, on every visit.
  //
  // Sharded per PLAYER, not per match: a player appears on ~1.5 cards, and the
  // same rows were serialised once per card. Per-player means each row ships
  // once, and opening a second match with a shared player is a cache hit.
  // Same shape/convention as the pbp + setstats shards: derived output, rebuilt
  // every run from data already in hand, gitignored, published to _site.
  extractFormShards(matches);
  // Must run AFTER the opening/closing derivation above — that block reads the
  // timelines this one strips out.
  //
  // extractOddsShards nulls each m.oddsMovement (it moves to a lazy shard), but
  // the Tennis Edge Model runs LAST (buildModelOutput, below) and reads
  // m.oddsMovement.books.Pinnacle to price the "sharp" (Pinnacle) reference in
  // the Fair-price panel. Stripping first starved the model: it derived
  // sharp=null on the whole board, so every card read "Pinnacle — not quoted"
  // even when a clean Pinnacle series had been captured (it just lived only in
  // the shard by then). Snapshot the movement here so we can re-attach it to the
  // in-memory matches for the model without putting it back into matches.json.
  const oddsMovementForModel = new Map(matches.map(m => [m.id, m.oddsMovement]));
  extractOddsShards(matches);

  // TEN-263: a match never counts in its own H2H (cards, model, H2H page).
  const ownH2HRemoved = stripOwnFixtureFromH2H(matches);
  console.log(`H2H: removed ${ownH2HRemoved} own-fixture row(s) from the board's H2H records.`);
  writeJsonAtomic('matches.json', matches);
  console.log(`Wrote ${matches.length} matches to matches.json`);
  {
    const lc = liveCardCheck(apiTennisFixtures, matches);
    writeJsonAtomic('live-check.json', { checkedAt: new Date().toISOString(), ...lc });
    console.log(`Live-card check: api-tennis shows ${lc.apiLiveCount} main-draw match(es) in play; matches.json has ${lc.cardsLive} live card(s) → ${lc.ok ? 'ok' : 'GAP'}`);
  }
  const enriched = matches.filter(m => m.h2h !== null).length;
  console.log(`${enriched}/${matches.length} matches got real H2H/stats data (rest had no API-Tennis fixture match).`);

  console.log('Building player profiles for every player in this run...');
  const playerProfiles = await buildPlayerProfiles(matches, surfaceMap);

  // Career-record drill-down rows, for EVERY profiled player and their whole
  // career — not the 48 on today's board over 5 seasons, which is what
  // player-histories.json used to carry. Must run BEFORE player-profiles.json is
  // written: it strips the build-time careerMatches carrier off each profile and
  // stamps per-year row counts onto careerByYear.
  console.log('Building career-record drill-down shards...');
  // TEN-206: run over the WIDE roster, not just the eager one. This strips the
  // careerMatches carrier and stamps careerByYear row counts, so a shard player
  // who skipped it would ship the heavy carrier and render without its counts.
  const allProfiles = playerProfiles._allProfiles || playerProfiles.players;
  const careerYearTallies = new Map(), teYearly = new Map();
  await writeCareerHistoryShards(allProfiles, { log: (m) => console.log(m), yearTallies: careerYearTallies, teYearly });
  // TEN-313 (N3): the modal's Overview copy (p1Yearly/p2Yearly, same buildAllTierYearly
  // output) gets the same reconcile the profile's careerByYear just got, from the same
  // career-history rows — it lacked the 2021 fill, so 39 of 63 board players read
  // differently in the modal than on their profile. A side with no shard still has its
  // pre-window tier split cleared. matches.json is re-written below.
  const yearlySidesPatched = reconcileMatchesYearly(matches, careerYearTallies, teYearly);
  console.log(`Reconciled p1Yearly/p2Yearly against career-history on ${yearlySidesPatched} match-side(s).`);

  // Per-player shards + search index — after the strip above, so a shard carries
  // exactly the shape the eager file's profiles have.
  writePlayerShardsAndIndex(allProfiles, playerProfiles.tourAverage, playerProfiles._wrongSchemaRejections || 0);

  // TEN-207: tournamentHistory ships as lazy per-player shards, not inside the
  // eager profile store. Must run BEFORE the write (it is the source of the
  // shards) and the write must publish the LITE view. Non-mutating on purpose —
  // backfillMatchesTournamentHistory below still reads playerProfiles.players.
  //
  // `allProfiles`, not `playerProfiles.players`: the same wide roster the profile
  // shards and the search index already use. See rule 3 on the block above.
  console.log('Building tournament-history shards...');
  writeTournamentHistoryShards(allProfiles, { log: (m) => console.log(m) });

  // `_allProfiles` / `_wrongSchemaRejections` are carriers, stripped by
  // profilesWithoutTournamentHistory() along with any other `_` key. The
  // explicit delete that used to sit here only covered the one carrier it named.
  writeJsonAtomic('player-profiles.json', profilesWithoutTournamentHistory(playerProfiles), true);
  console.log(`Wrote player-profiles.json (${Object.keys(playerProfiles.players).length} eager player profile(s), tournamentHistory sharded).`);
  // Stage 6: the slim roster the page loads instead of the eager file (same key set).
  writeJsonAtomic('profile-roster.json', profileRoster(playerProfiles), true);
  console.log(`Wrote profile-roster.json (${Object.keys(playerProfiles.players).length} roster player(s)).`);

  // Backfill the per-match embedded tournament histories (p1/p2TournamentHistory)
  // with the same pre-2021 archive used for the profiles, so the Today's Matches
  // detail agrees with the profile page (e.g. Zverev's full Wimbledon record, not
  // just the API's 2021+ slice). Reconciles by API player key via the profiles
  // just built. Idempotent + network-tolerant, then re-writes matches.json.
  console.log('Backfilling pre-2021 tournament history into match cards...');
  const matchBf = await backfillMatchesTournamentHistory(matches, playerProfiles.players, { log: (m) => console.log(m) });
  if (matchBf.patched > 0 || yearlySidesPatched > 0) {
    writeJsonAtomic('matches.json', matches);
    console.log(`Re-wrote matches.json with backfilled tournament history (${matchBf.patched} match-sides, ${matchBf.addedEditions} editions) and reconciled yearly rows (${yearlySidesPatched} match-sides).`);
  }

  // Player Tournament Progression — round-by-round real stats for still-alive
  // players in whichever tournament(s) actually have matches this run (one
  // extra get_fixtures call per active tournament, full draw with statistics).
  const activeTournamentNames = [...new Set(matches.map(m => m.tour).filter(Boolean))];
  console.log(`Building tournament progression for ${activeTournamentNames.length} active tournament(s): ${activeTournamentNames.join(', ')}`);
  const progressionTournaments = {};
  // Draw events off the board (see drawResultEvents): one shared fetch reaches back to the earliest of their weeks.
  let drawEvents = [];
  try { drawEvents = drawResultEvents(JSON.parse(fs.readFileSync('draws.json', 'utf8')), activeTournamentNames, new Date()); }
  catch (e) { console.log(`Draw results: draws.json not read (${e.message}) — finished draws get no results this run`); }
  // The ATP Finals has no draw sheet (tools/draws skips it), so it never reached drawResults and its Reports vanished the
  // day it left the board. Its results are kept for the rest of the season like any finished draw (founder 2026-11-20).
  // Archived draws of the last ARCHIVE_RESULT_DAYS keep their results too (founder 2026-11-20: "where are all the statistics
  // of Stockholm and Paris and other archived tournaments?" — the Draw tab's Archive and Reports read them).
  try {
    const arc = drawResultEvents(JSON.parse(fs.readFileSync('draws-archive.json', 'utf8')), activeTournamentNames, new Date());
    const cut = new Date(Date.now() - ARCHIVE_RESULT_DAYS * 86400000).toISOString().slice(0, 10);
    for (const e of arc) if (e.to >= cut && !drawEvents.some(d => d.city === e.city)) drawEvents.push(e);
  } catch (e) { console.log(`Draw results: draws-archive.json not read (${e.message})`); }
  const fin = seasonFinalsEvent(activeTournamentNames, new Date());
  if (fin) drawEvents.push(fin);
  const progFetchFrom = drawEvents.length ? new Date(drawEvents.map(d => d.from).sort()[0] + 'T00:00:00Z') : null;
  for (const tourName of activeTournamentNames) {
    const progression = await buildTournamentProgression(tourName, null, progFetchFrom);
    if (!progression) continue;
    // Keyed by the name the client's Tournaments catalog gates the report on. For
    // an ordinary event that's the bare tournament name (stripping "ATP "), e.g.
    // "Wimbledon" not "ATP Wimbledon" — the key showTournamentProfile(key)
    // receives client-side. For a sponsor-brand event (Canadian Open) the catalog
    // and the feed both key by HOST CITY, so store under the resolved feed city
    // ("Montreal") — otherwise a "Canadian Open" key would never light up the
    // "Montreal" tile and the report would stay invisible all tournament.
    const bare = tourName.replace(/^ATP\s+/, '').trim();
    const key = tourFeedCities(tourName).length ? progression.feedName : bare;
    progressionTournaments[key] = progression;
  }
  // Kept apart from `tournaments` (Reports, the Progression tab's draw average and the board readers stay on this week's
  // events): only the Draw tab and its W/UE sheet read `drawResults`.
  const drawResults = {};
  for (const d of drawEvents) {
    const progression = await buildTournamentProgression(d.tourName, { from: d.from, to: d.to }, progFetchFrom);
    if (progression) drawResults[d.city] = progression;
  }
  if (drawEvents.length) console.log(`Draw results for events off the board: ${Object.keys(drawResults).join(', ') || 'none'} (of ${drawEvents.map(d => d.city).join(', ')})`);
  writeJsonAtomic('tournament-progression.json', {
    fetchedAt: new Date().toISOString(),
    tournaments: progressionTournaments,
    drawResults,
  });
  console.log(`Wrote tournament-progression.json (${Object.keys(progressionTournaments).length}/${activeTournamentNames.length} tournaments had enough finished rounds for a progression chart).`);

  // Rank-at-time sidecar (Step 2a): rebuild rank-at-time.json from the TML
  // archive the career backfill above just refreshed into tml-cache/, so the
  // model's quality-adjusted-form layer sees each recent-form opponent's rank
  // AS OF the match date (not today's rank). Best-effort: a failure leaves the
  // committed sidecar in place, and a missing sidecar makes rankOf() fall back
  // to current rank — i.e. exactly the pre-2a behaviour. Never blocks the model.
  try {
    require('child_process').execSync('node build-rank-at-time.js', { stdio: 'inherit' });
  } catch (e) {
    console.warn(`  rank-at-time rebuild skipped (${e.message}) — using committed sidecar / current-rank fallback.`);
  }

  // Tennis Edge Model — precompute the H2H engine output + pre-baked AI summary
  // for every match, for the static dashboard to fetch. MUST run last: the
  // engine reads the fresh matches.json / player-profiles.json /
  // tournament-progression.json this run just wrote (its loaders cache on first
  // read, and nothing has required the engine before now).
  console.log('Running the Tennis Edge Model engine over every match...');
  // Re-attach the pre-strip odds movement so the model can price the Pinnacle
  // (sharp) reference. Safe here: matches.json was already written (above, and
  // again by the tournament-history backfill) WITHOUT oddsMovement, and nothing
  // re-serialises matches after this point — so this in-memory re-attach feeds
  // the model without leaking the timelines back onto the page-load critical
  // path. Without it the Fair-price panel reads "Pinnacle — not quoted" boardwide.
  for (const m of matches) {
    if (!m.oddsMovement) {
      const saved = oddsMovementForModel.get(m.id);
      if (saved) m.oddsMovement = saved;
    }
  }
  const modelOut = await buildModelOutput(matches);

  // ---- Frozen value snapshot (Model v2.0; admin dashboard ROI/CLV source) ----
  // Same freeze-once / carry-forward rule as pinnacleOpen: the FIRST time a
  // match is State-2 confirmed (baseState.state === 2 — anchored on the frozen
  // Pinnacle line), snapshot the model's fair probabilities + edge-vs-Pinnacle
  // and NEVER recompute, so the admin value-flag history + flat-1u ROI measure
  // against the read the member saw AT ENTRY, not a later drifted one. Keyed by
  // id AND np(date|p1|p2) because m.id flips upcoming-*->past-* when a match
  // finishes. Persisted by patching the CLEAN on-disk matches.json (written
  // pre-model, oddsMovement already sharded off) — the in-memory `matches` have
  // oddsMovement RE-ATTACHED for the engine and must NOT be re-serialised here.
  if (modelOut) {
    const round4 = (x) => (x == null ? null : Math.round(x * 1e4) / 1e4);
    const freshSnaps = new Map();
    let vsFrozen = 0, vsCarried = 0;
    for (const m of matches) {
      const carried = priorValueSnap.get(`id:${m.id}`)
        || priorValueSnap.get(`np:${m.date}|${normalizeName(m.p1)}|${normalizeName(m.p2)}`);
      if (carried) { freshSnaps.set(m.id, carried); vsCarried++; continue; } // never recompute
      const r = modelOut[m.id];
      if (!r || !r.ok || !r.stage1 || !r.stage3) continue;
      const bs = r.stage1.baseState;
      if (!bs || bs.state !== 2) continue;                 // freeze only on State-2 confirmed
      const fair = r.stage3.fair, sharp = r.stage3.sharp;
      if (!fair || !fair.p1 || fair.p1.prob == null) continue;
      freshSnaps.set(m.id, {
        fairP1: round4(fair.p1.prob),
        fairP2: round4(fair.p2 && fair.p2.prob != null ? fair.p2.prob : 1 - fair.p1.prob),
        edgeVsPinnacleP1: sharp && sharp.edge ? round4(sharp.edge.p1) : null,
        edgeVsPinnacleP2: sharp && sharp.edge ? round4(sharp.edge.p2) : null,
        ts: nowIso,
      });
      vsFrozen++;
    }
    if (freshSnaps.size) {
      try {
        const disk = JSON.parse(fs.readFileSync('matches.json', 'utf8'));
        for (const dm of disk) {
          const vs = freshSnaps.get(dm.id);
          if (vs) dm.valueSnapshot = vs;
        }
        writeJsonAtomic('matches.json', disk);
        console.log(`valueSnapshot — ${vsFrozen} newly frozen, ${vsCarried} carried (never recomputed); patched into matches.json.`);
      } catch (e) {
        console.warn(`valueSnapshot persist skipped: ${e.message}`);
      }
    }
  }

  // Draw matches store (founder 2026-10-21 round 3): LAST, after matches.json is final (the valueSnapshot patch above).
  writeDrawMatchesStore(progressionTournaments, modelOut);
}

// ---- Draw matches store (founder 2026-10-21 round 3: "Yes" — keep finished draw matches openable all week) ----------
// The board (matches.json) keeps a finished match for 4 days (founder 2026-08-08, Results rail), so a draw card's Match
// Analysis would disappear mid-tournament. draw-matches.json keeps, per finished MAIN-DRAW match of this run's
// progression, the board row exactly as matches.json published it plus its model entry (model-output.json drops a match
// with the board; the Key factors card reads it). While the match is on the board the entry is refreshed every run; once
// it leaves, the last copy is kept unchanged. An entry leaves the store DRAW_MATCHES_KEEP_DAYS after its match date
// (a Slam fortnight fits). Two prior sources, merged — its own Actions cache (saved every run, pipeline.yml "draw
// matches store") and the last published copy — newest savedAt per match wins. Nothing here calls an API.
const DRAW_MATCHES_PATH = process.env.DRAW_MATCHES_PATH || 'draw-matches.json';
const DRAW_MATCHES_PUBLISHED_PATH = 'draw-matches.published.json';
const DRAW_MATCHES_KEEP_DAYS = 16;
function buildDrawMatchesStore({ files, board, model, progression, nowIso }) {
  const prior = new Map();
  for (const f of files || []) {
    for (const [id, e] of Object.entries((f && f.matches) || {})) {
      if (!e || !e.match || !e.savedAt) continue;
      const p = prior.get(id);
      if (!p || Date.parse(e.savedAt) > Date.parse(p.savedAt)) prior.set(id, e);
    }
  }
  const byId = new Map((board || []).filter(r => r && r.id && r.finalScore).map(r => [r.id, r]));
  const out = {};
  let fresh = 0, kept = 0;
  for (const [tour, t] of Object.entries(progression || {})) {
    for (const m of (t && t.matches) || []) {
      if (!(m.winner === 1 || m.winner === 2) || m.eventKey == null) continue;
      const id = `past-${m.eventKey}`, row = byId.get(id), p = prior.get(id);
      if (row) {
        const md = model && model[id];
        out[id] = { id, eventKey: String(m.eventKey), tour, date: row.date || null, savedAt: nowIso, match: row,
          model: md || (p && p.model) || null };
        fresh++;
      } else if (p) { out[id] = p; kept++; }
    }
  }
  // a match no longer in this run's progression (its tournament ended, or this run's fetch missed it) keeps its entry
  // until it ages out — never dropped because one run did not see it
  const keepFrom = Date.parse(nowIso) - DRAW_MATCHES_KEEP_DAYS * 86400e3;
  let aged = 0;
  for (const [id, e] of prior) {
    if (out[id]) continue;
    const d = Date.parse((e.date || '') + 'T00:00:00Z');
    if (Number.isFinite(d) && d >= keepFrom) { out[id] = e; kept++; } else aged++;
  }
  return { store: { v: 1, savedAt: nowIso, keepDays: DRAW_MATCHES_KEEP_DAYS, matches: out }, fresh, kept, aged };
}
function writeDrawMatchesStore(progression, modelOut) {
  const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
  const files = [read(DRAW_MATCHES_PATH), read(DRAW_MATCHES_PUBLISHED_PATH)];
  try {
    const board = read('matches.json') || [];
    const { store, fresh, kept, aged } = buildDrawMatchesStore({ files, board, model: modelOut || {},
      progression, nowIso: new Date().toISOString() });
    writeJsonAtomic(DRAW_MATCHES_PATH, store, true);
    console.log(`Wrote ${DRAW_MATCHES_PATH} — ${Object.keys(store.matches).length} finished draw match(es): ${fresh} from this run's board, ${kept} kept from earlier runs, ${aged} aged out (> ${DRAW_MATCHES_KEEP_DAYS} days). Prior sources: cache ${files[0] ? 'yes' : 'no'}, published ${files[1] ? 'yes' : 'no'}.`);
  } catch (e) {
    // never publish an empty store over a good one: carry the newest prior copy forward unchanged
    const keep = files.filter(Boolean).sort((a, b) => Date.parse(b.savedAt || 0) - Date.parse(a.savedAt || 0))[0];
    writeJsonAtomic(DRAW_MATCHES_PATH, keep || { v: 1, savedAt: null, keepDays: DRAW_MATCHES_KEEP_DAYS, matches: {} }, true);
    console.warn(`${DRAW_MATCHES_PATH} not rebuilt (${e.message}) — ${keep ? 'the previous copy is published unchanged' : 'no previous copy: an empty store is published'}.`);
  }
}

// ---- Tennis Edge Model: per-match model output + pre-baked AI summary ------
// The dashboard is a static site (GitHub Pages, no backend), so the Node H2H
// engine cannot run in the browser. We precompute runModel() for every match
// here and write model-output.json for the dashboard to fetch. Stage-4 AI
// summaries (summary.js) are baked in too, using ANTHROPIC_API_KEY from the
// pipeline environment — the key NEVER reaches the client. Each summary is
// cached by a SHA-1 of its model facts, so an API call is spent only when a
// match's numbers actually change (this pipeline runs every 15 min).
const MODEL_OUTPUT_PATH = 'model-output.json';
const MODEL_OUTPUT_PUBLISHED_PATH = process.env.MODEL_OUTPUT_PUBLISHED_PATH || 'model-output.published.json';
// TEN-437: a match has started once it is finished, live, or interrupted with a partial score (the feed's own flags) — or
// once it is a finished-list row (past-<ek>) at all: a walkover or a finished fixture whose score did not format has no
// finalScore, and must never be computed with its result known (review 20 Oct).
function modelMatchStarted(m) {
  return !!(m && (m.finalScore || m.live || (Array.isArray(m.liveScore) && m.liveScore.length) || (m.interrupted && m.partialScore)
    || /^past-/.test(String(m.id || ''))));
}
// TEN-437 (founder 2026-10-20): the run-to-run store of pre-match predictions, keyed by EVENT KEY — the row id flips
// upcoming-<ek> → past-<ek> when a match finishes, and a live match is on neither list. It has its own Actions cache,
// saved every run (pipeline.yml "model pre-match store"), so a match that leaves the board keeps its entry. An entry not
// seen on the board for MODEL_PREMATCH_KEEP_H hours leaves the store.
const MODEL_PREMATCH_PATH = process.env.MODEL_PREMATCH_PATH || 'model-prematch.json';
const MODEL_PREMATCH_KEEP_H = 72;
function modelEventKey(id) { const s = String(id == null ? '' : id); const i = s.indexOf('-'); return i >= 0 ? s.slice(i + 1) : s; }
// Every pre-match and frozen entry on record, by event key: the store, then the files (the last published copy, this
// run's restored cache). A file's entry is pre-match when it says so or — written before the flag existed — when it sits
// under an upcoming- id (computed while the match was still upcoming); a past- entry without the flag never is. Per event
// key the frozen entry with the EARLIEST frozenAt wins (it never changes once written); else the pre-match entry with
// the LATEST computedAt (the last prediction before the start). An entry with no time is not used.
function modelPreMatchCandidates({ store, files }) {
  const c = new Map();
  const add = (ek, kind, entry, at, lastSeen) => {
    if (!ek || !entry || !at) return;
    const x = c.get(ek) || {};
    if (kind === 'frozen') { if (!x.frozen || at < x.frozen.at) x.frozen = { entry, at, lastSeen: lastSeen || at }; }
    else if (kind === 'pre') { if (!x.pre || at > x.pre.at) x.pre = { entry, at, lastSeen: lastSeen || at }; }
    c.set(ek, x);
  };
  for (const [ek, e] of Object.entries((store && store.entries) || {})) if (e) add(String(ek), e.kind, e.entry, e.at, e.lastSeen);
  for (const f of files || []) {
    if (!f || !f.matches) continue;
    for (const [id, e] of Object.entries(f.matches)) {
      if (!e) continue;
      if (e.frozen === true) add(modelEventKey(id), 'frozen', e, e.frozenAt || f.generatedAt, null);
      else if (e.preMatch === true || (e.preMatch === undefined && /^upcoming-/.test(id))) add(modelEventKey(id), 'pre', e, e.computedAt || f.generatedAt, null);
    }
  }
  return c;
}

// TEN-437 founder ruling 2026-10-14 (card edd72529, "move the model to the full ATP-rule list, keep today's age bands and
// tiers"; measured first on the 26-match board: median shift 0pp, max 0.23pp, no value flag flipped). The model's H2H
// layer reads the SAME meeting list every screen shows — H2HCore.joinMeetings over both players' career-history shards
// (written above, this run) — handed to it as h2h.matches in the row shape buildH2HMatchList writes. matches.json keeps
// its own m.h2h (the api-tennis list); only the model's input copy changes. No store on disk (a broken run) → the
// api-tennis list, said loudly, never an empty H2H. readShard / names are injectable for the test.
function modelH2hMatches(m, { readShard, readId, names, nameByKey }) {
  const H2HCore = require('./h2h-core.js');
  const nk = H2HCore.nameCounts(names || []);
  const ek = m => { const id = String((m && m.id) || ''); const i = id.indexOf('-'); return i >= 0 ? id.slice(i + 1) : id; };
  // the match itself never counts in its own model input; every other meeting does, this week's finished board matches
  // included (founder ruling 2026-10-16, replacing 2026-09-24's every-finished-board-match exclusion)
  const own = [ek(m)].filter(Boolean);
  // The profile's name by key, as the screens' sfH2hSide passes it (TEN-437 review): one name rule for every reader.
  const full = (k, n) => (nameByKey && k != null && nameByKey[String(k)]) || n;
  // key + id (TEN-437 D3): a one-sided row is credited on the opponent's api key / TML id, never on a name
  const side = (k, n) => ({ full: full(k, n), short: n, key: k != null ? String(k) : null, id: (readId && readId(k)) || null });
  const rows = H2HCore.played(H2HCore.joinMeetings(side(m.p1Key, m.p1), side(m.p2Key, m.p2),
    readShard(m.p1Key) || [], readShard(m.p2Key) || [], nk, own));
  return rows.map(x => ({ date: x.date, tournament: x.tournament, round: x.round || null, surface: x.surface || null, p1Won: !!x.won,
    result: x.result, qualifying: false, eventKey: x.eventKey != null ? x.eventKey : null, level: 'ATP' }));
}
function modelH2hInputs(matches) {
  if (!fs.existsSync('career-history')) { console.warn('::warning::TEN-437: career-history/ is missing — the model keeps the api-tennis H2H list this run'); return null; }
  let names = [], nameByKey = {};
  try {
    const players = JSON.parse(fs.readFileSync('player-profiles.json', 'utf8')).players || {};
    names = Object.values(players).map(p => p && p.name).filter(Boolean);
    Object.keys(players).forEach(k => { if (players[k] && players[k].name) nameByKey[k] = players[k].name; });
  } catch (e) { /* no roster: every name counts as unique */ }
  const cache = {};
  const shard = k => { const s = String(k == null ? '' : k); if (!s) return null; if (!(s in cache)) { try { cache[s] = JSON.parse(fs.readFileSync(`career-history/${s}.json`, 'utf8')); } catch (e) { cache[s] = null; } } return cache[s]; };
  const readShard = k => { const d = shard(k); return d ? (d.matches || []) : null; };
  const readId = k => { const d = shard(k); return (d && d.id) || null; };   // TEN-437 D3: the shard's own TML/ATP id
  return { readShard, readId, names, nameByKey };
}

async function buildModelOutput(matches) {
  let runModel, generateSummary, buildFacts;
  try {
    ({ runModel } = require('./h2h-model/model'));
    ({ generateSummary, buildFacts } = require('./h2h-model/summary'));
  } catch (e) {
    // R&D-safe: a missing/broken engine must never take the whole pipeline down.
    console.warn(`Skipping model-output.json — H2H engine not loadable: ${e.message}`);
    return;
  }
  const crypto = require('crypto');

  // Prior output, so a summary whose facts are unchanged is reused rather than
  // regenerated — bounds Anthropic spend on the 15-min cron.
  let prior = {}, priorGen = null;
  try {
    const p = JSON.parse(fs.readFileSync(MODEL_OUTPUT_PATH, 'utf8'));
    prior = (p && p.matches) || {};
    priorGen = (p && p.generatedAt) || null;
  } catch (_) { /* first run — no cache yet */ }

  const haveKey = Boolean(process.env.ANTHROPIC_API_KEY);
  if (!haveKey) {
    console.warn('  ANTHROPIC_API_KEY not set — engine output still written, AI summaries skipped (cached ones reused).');
  }

  // TEN-437 (founder 2026-10-16 follow-up; 2026-10-20: "the model makes its prediction once, before the match. Once the
  // match starts, that number never changes"). A match that has not started is computed and stamped (preMatch: true,
  // computedAt). A started match is NEVER computed: it gets its frozen entry (frozen: true, frozenAt; the first time, the
  // latest pre-match entry on record), an ok:false one included — no prediction before the start is a dash after it.
  // With nothing on record it reads "no pre-match prediction on record" (not stored, so a copy that arrives late still
  // fills it). A match with a frozen entry stays frozen even if the feed shows it upcoming again. Found by event key in
  // the store, the last published copy (MODEL_OUTPUT_PUBLISHED_PATH) and this run's restored cache.
  const readJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
  const nowIso = new Date().toISOString();
  const cand = modelPreMatchCandidates({ store: readJ(MODEL_PREMATCH_PATH),
    files: [readJ(MODEL_OUTPUT_PUBLISHED_PATH), { generatedAt: priorGen, matches: prior }] });
  const out = {};
  const ctxMod = require('./h2h-model/context');
  const ctxCfg = require('./h2h-model/config').adjustments.subjective.context || { mode: 'off' };
  const ctxItems = ctxCfg.mode !== 'off' ? ctxMod.tickerItems() : [];
  let ctxCalls = 0, ctxCached = 0;
  let ran = 0, failed = 0, sumNew = 0, sumCached = 0, sumSkipped = 0, frozenNew = 0, frozenKept = 0, startedNoPre = 0;
  const h2hIn = modelH2hInputs(matches);   // TEN-437: the model's H2H = the screens' H2H

  // an event key started on ANY board row is started on all of them (a stale upcoming- row beside its past- row)
  const startedEks = new Set(matches.filter(modelMatchStarted).map(m => modelEventKey(m.id)));
  for (const m of matches) {
    const ek = modelEventKey(m.id), c = cand.get(ek);
    if (c && c.frozen) { out[m.id] = c.frozen.entry; frozenKept++; continue; }
    if (startedEks.has(ek)) {
      if (c && c.pre) { out[m.id] = Object.assign({}, c.pre.entry, { frozen: true, frozenAt: nowIso }); frozenNew++; }
      else { out[m.id] = { ok: false, reason: 'no pre-match prediction on record', preMatch: false }; startedNoPre++; }
      continue;
    }
    let result, ctxRead = null;
    try {
      // Layer #2's automatic read of our match reports (founder 2026-11-19): one Claude call only when a new report or
      // quote changes the inputs; the cached read is reused otherwise (a failed read waits for new inputs too).
      if (ctxCfg.mode !== 'off') {
        const inp = ctxMod.contextInputs(m, { items: ctxItems });
        const was = prior[m.id] && prior[m.id].contextRead;
        if (inp && was && was.hash === inp.hash) { ctxRead = was; ctxCached++; }
        else if (inp && process.env.ANTHROPIC_API_KEY) { ctxRead = Object.assign(await ctxMod.readContext(inp), { at: nowIso }); ctxCalls++; }
        else ctxRead = null;
      }
      const mm = h2hIn && m.p1Key != null && m.p2Key != null
        ? Object.assign({}, m, { h2h: Object.assign({}, m.h2h || {}, { matches: modelH2hMatches(m, h2hIn) }) }) : m;
      result = runModel(mm, { contextRead: ctxRead });
    } catch (e) {
      failed++;
      out[m.id] = { ok: false, reason: `engine error: ${e.message}`, preMatch: true, computedAt: nowIso };
      continue;
    }
    if (!result.ok) {
      // Missing ELO/etc — store the reason + which sources were missing so the
      // UI can show an honest "not enough data" state (never a fabricated read).
      failed++;
      out[m.id] = { ok: false, reason: result.reason || 'model could not run',
        players: result.players || null, preMatch: true, computedAt: nowIso };
      continue;
    }
    ran++;

    // Faithful, compact copy of the engine result. Every field is exactly what
    // runModel() produced — nothing is invented or reshaped.
    const entry = {
      ok: true,
      match: result.match,
      players: result.players,
      stage1: result.stage1,
      stage2: result.stage2,
      stage3: result.stage3,
      generatedAt: result.meta && result.meta.generatedAt,
      preMatch: true,
      computedAt: nowIso,
      summary: null,
      contextRead: ctxRead || null,
    };

    // ---- Stage 4: pre-baked AI summary, hash-cached ----
    const facts = buildFacts(result, m);   // TEN-418: the page's figures, prices included
    // TEN-418 R1 fix 13: cached per match until a model run changes the shown fair price (no re-run on a price move).
    const fr = (result.stage3 && result.stage3.fair) || {};
    const factsHash = crypto.createHash('sha1').update(JSON.stringify([m.id, fr.p1 && fr.p1.odds, fr.p2 && fr.p2.odds])).digest('hex');
    const priorSum = prior[m.id] && prior[m.id].summary;
    const shown = result.stage1 && result.stage1.baseState && result.stage1.baseState.state === 2;
    if (priorSum && priorSum.ok && priorSum.factsHash === factsHash) {
      entry.summary = priorSum;            // numbers unchanged → reuse cached text
      sumCached++;
    } else if (priorSum && !priorSum.ok && priorSum.factsHash === factsHash) {
      // TEN-418 review: a key that failed is not retried every run (the 10 Oct loop made 67 failed calls); it waits for a
      // new fair price. The page offers Generate again on its own.
      entry.summary = priorSum;
      sumSkipped++;
    } else if (!shown) {
      // TEN-418: only matches the page prices (state 2) get an analysis; an Elo-only run never reaches the page.
      entry.summary = { ok: false, reason: 'no model price shown for this match (state ' + (result.stage1 && result.stage1.baseState && result.stage1.baseState.state) + ')', factsHash };
      sumSkipped++;
    } else if (haveKey) {
      const s = await generateSummary(result, { match: m });
      if (s.ok) {
        entry.summary = { ok: true, text: s.summary, model: s.model,
          factsHash, generatedAt: new Date().toISOString() };
        sumNew++;
      } else if (priorSum && priorSum.ok) {
        // TEN-418: a failed regeneration keeps the last good analysis (its stamp says when it was written) rather than
        // blanking the page's section; the failure is recorded beside it.
        entry.summary = Object.assign({}, priorSum, { lastError: s.reason });
        sumSkipped++;
      } else {
        entry.summary = { ok: false, reason: s.reason, factsHash };
        sumSkipped++;
      }
    } else {
      entry.summary = { ok: false, reason: 'no ANTHROPIC_API_KEY at pipeline time', factsHash };
      sumSkipped++;
    }
    out[m.id] = entry;
  }

  writeJsonAtomic(MODEL_OUTPUT_PATH, {
    generatedAt: new Date().toISOString(),
    // TEN-418: the page shows the Stennisfy Analysis only when this is true — the ONE switch is h2h-model/config.js.
    analysisOn: !!require('./h2h-model/config').summary.enabled,
    count: Object.keys(out).length,
    matches: out,
  }, true);
  // The store: every entry on record still seen within MODEL_PREMATCH_KEEP_H hours, then this run's board on top (a
  // match with a frozen entry took the frozen path above, so a pre-match entry never replaces one).
  const keepFrom = Date.now() - MODEL_PREMATCH_KEEP_H * 3600e3, entries = {};
  for (const [ek, c] of cand) {
    const e = c.frozen ? Object.assign({ kind: 'frozen' }, c.frozen) : Object.assign({ kind: 'pre' }, c.pre);
    if (Date.parse(e.lastSeen || e.at) >= keepFrom) entries[ek] = e;
  }
  for (const m of matches) {
    const ek = modelEventKey(m.id), e = out[m.id], c = cand.get(ek);
    if (!ek || !e) continue;
    if (e.frozen) entries[ek] = { kind: 'frozen', at: e.frozenAt || (c && c.frozen && c.frozen.at), lastSeen: nowIso, entry: e };
    else if (e.preMatch === true) entries[ek] = { kind: 'pre', at: e.computedAt, lastSeen: nowIso, entry: e };
    if (entries[ek] && !entries[ek].at) delete entries[ek];
  }
  writeJsonAtomic(MODEL_PREMATCH_PATH, { v: 1, savedAt: nowIso, keepHours: MODEL_PREMATCH_KEEP_H, entries }, true);
  console.log(`Wrote model-output.json — engine ran on ${ran}/${matches.length} (${failed} could not run); started: ${frozenNew} newly frozen at their last pre-match prediction, ${frozenKept} kept frozen, ${startedNoPre} with no pre-match prediction on record (never computed after the start). Store: ${Object.keys(entries).length} event(s). Summaries: ${sumNew} new, ${sumCached} cached, ${sumSkipped} skipped. Context reads (mode ${ctxCfg.mode}): ${ctxCalls} new, ${ctxCached} cached.`);
  return out;
}

// FINAL DUPLICATE GUARD (TEN-107, founder ruling 2026-09-03) — collapse cards
// that share the same unordered numeric api-tennis player-key pair within a
// 2-day window, keeping the richest (finalScore > interrupted > live > has-odds
// > fixture-only). Player keys are identical across The-Odds-API and api-tennis,
// so this catches the twins the tour+surname passes miss (the stranded-live
// odds card vs. its completed api-tennis twin). Mutates `matches` in place and
// returns the number of cards removed. Two distinct ATP singles matches cannot
// share a player pair within 2 days, so only true duplicates are ever removed.
function dedupeByPlayerKeyPair(matches) {
  const dayMs = 86400000;
  const dateMs = (m) => {
    const d = m && m.date;
    if (!d) return null;
    const t = Date.parse(`${d}T00:00:00Z`);
    return Number.isNaN(t) ? null : t;
  };
  const richness = (m) => (m.finalScore ? 1000 : 0)
    + (m.interrupted ? 300 : 0)
    + (m.live ? 100 : 0)
    + (/^(upcoming|past)-/.test(String(m.id)) ? 0 : 10)
    + (m.odds && m.odds.p1 ? 1 : 0);
  const byPair = new Map(); // "<k1>~<k2>" -> [indices]
  matches.forEach((m, i) => {
    if (m.p1Key == null || m.p2Key == null) return;
    const k = [String(m.p1Key), String(m.p2Key)].sort().join('~');
    (byPair.get(k) || byPair.set(k, []).get(k)).push(i);
  });
  const dropIdx = new Set();
  for (const idxs of byPair.values()) {
    if (idxs.length < 2) continue;
    // Cluster by date proximity (<=2 days apart); collapse within a cluster only,
    // so a genuine rematch weeks later is left intact.
    const sorted = idxs.slice().sort((a, b) => (dateMs(matches[a]) ?? 0) - (dateMs(matches[b]) ?? 0));
    let cluster = [sorted[0]];
    const flush = () => {
      if (cluster.length < 2) return;
      let keep = cluster[0];
      for (const i of cluster) { if (richness(matches[i]) > richness(matches[keep])) keep = i; }
      for (const i of cluster) { if (i !== keep) dropIdx.add(i); }
    };
    for (let n = 1; n < sorted.length; n++) {
      const prev = dateMs(matches[sorted[n - 1]]);
      const cur = dateMs(matches[sorted[n]]);
      const near = prev != null && cur != null && Math.abs(cur - prev) <= 2 * dayMs;
      if (near) { cluster.push(sorted[n]); }
      else { flush(); cluster = [sorted[n]]; }
    }
    flush();
  }
  if (dropIdx.size) {
    [...dropIdx].sort((a, b) => b - a).forEach(i => matches.splice(i, 1));
  }
  return dropIdx.size;
}

if (require.main === module) {
  runPipeline().catch(err => {
    console.error('Pipeline failed:', err);
    process.exit(1);
  });
}

module.exports = { eagerSplit, seasonFinalsEvent, labelRoundRobin, labelRounds, drawResultEvents, profileRoster, writeProfileShardsAtomic, applyQualifyingRule, venueHintKeyFor, buildDrawMatchesStore, feedSetScores, drawFixtureRow, feedRoundCode, liveCardCheck, isCardableFixture, fixtureLiveState, olympicSurface, fixtureSurface, modelH2hMatches, modelH2hInputs, modelMatchStarted, modelEventKey, modelPreMatchCandidates, buildModelOutput, isUnplayedFinishedFixture, buildMatchObject, buildUpcomingMatchObject, buildOneProfile, profileNameFromFixtures, findApiTennisFixture, fixtureFirstIsHome, pinnacleOrFirst, normalizeName, venueAndCourtSpeedFor, courtConditionsFor, courtSpeedRecordFromFixtures, COURT_CONDITIONS, ocsMatchKey, ocsNameKey, fetchH2H, h2hCountsInAtpRecord, H2H_NOT_ATP_RECORD, FORM_NOT_ATP_RECORD, recentFormPct, capRecentFormMatches, PROFILE_FORM_WINDOW, tourLabelOf, aggregatePlayerWue, aggregateStatsFromFixtures, isCancelledFixture, profileRosterFloorVerdict, lastPublishedRosterCount, profilesWithoutTournamentHistory, PROFILE_ROSTER_BACKSTOP, PROFILE_ROSTER_RATIO, MAX_OPPONENT_BUILDS_PER_RUN, isIndoorTournament, loadTournamentCourtMap, fetchRecentSinglesFixtures, recentFormFromFixtures, progressionSheetMatches, buildTournamentProgression, extractProgressionMetrics, buildSetStatsFromFixture, buildMatchStatsFromFixture, extractFormShards, buildRecentFormForMatch,
  // The Career-record pair. Exported together on purpose: their whole contract
  // is that the counts one returns are tallyable from the rows the other
  // returns, and that is what ten8-career-verify.js asserts.
  buildAllTierYearly, playerMatchHistory, isCountedSinglesFixture, correctTournamentSurface, writeCareerHistoryShards, tallyCareerYears, reconcileYearRows, seasonRowFromFixtures, seasonSurfaceByTier, courtSpeedRecordFromFixtures, reconcileMatchesYearly, subtractYearTally, buildTournamentHistory, recountTournamentRecords, isWalkover, careerRowIsComplete, careerRowIsBo5Slam, formSetsFromFixture,
  // TEN-244: the NextGen exclusion key, exported so the suite asserts the SAME
  // constant the pipeline uses rather than a copy that can drift out of step.
  NEXTGEN_TOURNAMENT_KEY, CAREER_HISTORY_INDEX_PATH,
  writeTournamentHistoryShards, profilesWithoutTournamentHistory,
  TOURNAMENT_HISTORY_SHARD_DIR, TOURNAMENT_HISTORY_INDEX_PATH,
  fetchPlayerCareerHistory, boardMatchDatesByPlayer, profileCacheStaleByBoard, profileCacheStaleBySurface, profileCacheStaleByForm, FORM_FIX_AT, profileHasUnknownSurface, SURFACE_FILL_AT, nameSurface, deriveSlamBoxes, dedupeByPlayerKeyPair, historyCacheFresh,
  TOURNAMENT_HISTORY_SCHEMA_VERSION,
  // TEN-206 search/shard split. loadAtpStandings is exported alongside the two
  // writers because the index is built from the rows it keeps as a side effect —
  // the verifier has to prove those two agree, not just that each runs.
  loadAtpStandings, writePlayerShardsAndIndex, MAX_SHARD_RANK, nextShardCacheEntry,
  _standingRows: () => atpStandingRows,
  _setStandingRowsForTest: (rows) => { atpStandingRows = rows; },
  // TEN-304 — weather hour at the real (Berlin wall clock) start, venue map
  weatherStartIso, fetchMatchWeather, TOURNAMENT_VENUE_HINTS, computeDay, apiTennisCommence,
  // TEN-427 step 14 — tools/rebuild-series-outcomes.js judges Surface runs on the same refreshed map as CI
  loadTournamentSurfaceMap };
