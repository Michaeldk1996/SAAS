// =================================================================
// CAREER HISTORY BACKFILL (archive editions API-Tennis is missing)
// -----------------------------------------------------------------
// API-Tennis's get_fixtures feed only returns fixtures back to ~2021, so a
// player's per-tournament career record (built in bsp-pipeline.js's
// fetchPlayerCareerHistory) is truncated — e.g. Djokovic's Wimbledon shows
// 2021+ only, missing his 2005-2020 runs and titles (and, it turns out, most of
// 2021 as well). This module backfills the
// missing archive editions from the open TML-Database (Tennismylife) ATP match
// archive, which uses the same schema Jeff Sackmann's tennis_atp pioneered and
// covers 1968-present. Canonical Sackmann repo (JeffSackmann/tennis_atp) is the
// origin of this format; TML is used here because it mirrors the same columns
// and is reliably reachable.
//
// It merges TML editions into each profile's existing
// tournamentHistory, letting existing API editions win on any overlapping year,
// then recomputes won/lost/titles/bestResult/bestYears/firstYear/lastYear from
// the combined edition set using the same rules as the API builder. Nothing is
// fabricated: only completed matches with a real winner and round are counted,
// and a player is only backfilled when reconciled to a TML identity with high
// confidence (last name + first initial, disambiguated so e.g. Alexander Zverev
// is never conflated with Mischa Zverev).
//
// Source: Tennismylife/TML-Database (CC BY-NC-SA, same schema as Sackmann).
// =================================================================
const fs = require('fs');
const path = require('path');
const { canonicalTournament, editionYear } = require('./tournament-identity');

const TML_BASE = 'https://raw.githubusercontent.com/Tennismylife/TML-Database/master/';
const TML_CACHE_DIR = path.join(__dirname, 'tml-cache');
// TML fills any edition API-Tennis is MISSING. Because mergePlayer lets the API
// edition win on ANY year an event already has (per-event, per-year), raising
// this cap can only backfill genuine holes — it never double-counts or
// overwrites good API data. The old fixed 2020 cap assumed "API covers 2021+",
// but API-Tennis's get_fixtures feed actually omits almost all of 2021 (verified
// 2026-08-04: every top player's 2021 Masters editions were absent — e.g.
// Zverev's 2021 Madrid title, Tsitsipas's 2021 Monte Carlo title, ~4-5 wins per
// player per spring Masters), leaving a whole season unrecoverable. Cap at the
// current year so 2021+ holes get filled too. No current ATP player debuted
// before 2000, so that is a safe download floor.
const BACKFILL_FLOOR_YEAR = 2000;
const BACKFILL_UP_TO_YEAR = new Date().getFullYear();

// Round depth + labels — must match bsp-pipeline.js so merged editions rank and
// label identically to the API-built ones.
const ROUND_RANK = { F: 7, SF: 6, QF: 5, R16: 4, R32: 3, R64: 2, R128: 1, R256: 0 };
const ROUND_FULL = {
  F: 'Final', SF: 'Semi-final', QF: 'Quarter-final',
  R16: 'Round of 16', R32: 'Round of 32', R64: 'Round of 64',
  R128: 'Round of 128', R256: 'Round of 256',
};
const rank = (r) => (ROUND_RANK[r] != null ? ROUND_RANK[r] : -1);

// TML tournament names that differ from the API's canonical name for the same
// event, so editions merge into the existing history entry instead of forming a
// duplicate row. Keyed by lowercased TML name -> API display name.
const TOURNAMENT_ALIASES = {
  'roland garros': 'French Open',
};

function normalizeTournamentName(name) {
  return String(name || '').replace(/^(ATP|WTA|ITF|Challenger)\s+/i, '').trim();
}

// ─── TEN-244 · alternate-format events, keyed on TML's own tourney_id ────────
// TML's tourney_id is "<season>-<event id>"; the event id is stable across
// editions while tourney_name is not. Map: event id -> exclusion reason.
//
//   7696 = the NextGen Finals. 122 rows across eight editions 2017-2025, and
//          the ONLY id in the 78,091-row archive that ever carries a NextGen
//          name (verified both directions 2026-09-20). Best-of-five SHORT sets
//          — first to four games, tiebreak at 3-3 — so the games do not compare
//          with anything else in the archive. Founder ruling: exclude, count,
//          keep visible; never type it Bo3 or Bo5.
//
// This is a LIST, not a pattern, because the only defensible version of this
// rule is one a reader can audit line by line. If another short-format event
// appears it gets a measured line here, not a heuristic.
const ARCHIVE_ALT_FORMAT_TOURNEY_IDS = { 7696: 'nextgen' };

function altFormatForTourneyId(tourneyId) {
  const raw = String(tourneyId == null ? '' : tourneyId).trim();
  // "2017-7696" -> "7696"; a bare id is accepted too. Anything else types as
  // normal — an unreadable id must not silently exclude a match.
  const m = /^(?:\d{4}-)?(\d+)$/.exec(raw);
  if (!m) return null;
  return ARCHIVE_ALT_FORMAT_TOURNEY_IDS[Number(m[1])] || null;
}

function deaccent(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// "N. Djokovic" or "Novak Djokovic" -> "djokovic|n" (last name + first initial).
// This is the reconciliation key between API profile names (initial form) and
// TML names (full form). Returns null if a key can't be formed.
function nameKey(name) {
  const s = deaccent(name).toLowerCase().replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const parts = s.split(' ');
  if (parts.length < 2) return null;
  const initial = parts[0].charAt(0);
  const last = parts.slice(1).join(' ').trim();
  if (!initial || !last) return null;
  return `${last}|${initial}`;
}

// Full TML name -> API-style "F. Lastname" display, so backfilled opponents read
// the same as API-built ones ("Y. Wu").
function toInitialLast(full) {
  const s = String(full || '').trim();
  if (!s) return '';
  const parts = s.split(/\s+/);
  if (parts.length < 2) return s;
  return `${parts[0].charAt(0)}. ${parts.slice(1).join(' ')}`;
}

// TML score is the match winner's game score ("6-3 7-5 6-3", may end RET/W/O).
// Returns [winnerSets, loserSets] or null when nothing countable (walkover).
function setCounts(score) {
  if (!score) return null;
  let w = 0, l = 0;
  for (const tok of String(score).trim().split(/\s+/)) {
    const m = tok.match(/^(\d+)-(\d+)/);
    if (!m) continue;
    const a = +m[1], b = +m[2];
    if (a > b) w++; else if (b > a) l++;
  }
  return (w === 0 && l === 0) ? null : [w, l];
}

// The per-set games that setCounts() throws away. Parsed into the same
// {p, o, ...} shape the profile renderer already consumes for api-tennis rows
// (formSetsFromFixture), oriented to the match WINNER — callers flip it for the
// loser's row. The CSVs are already on disk (ensureTmlCsv), so this is a field,
// not a fetch.
//
// Tiebreak points arrive parenthesised and name only the side that LOST the
// breaker ("7-6(4)" = the loser of it took 4). That single number is carried as
// `tbLo` and is NEVER expanded into both sides' points: the winner's total is
// not on the record, and deriving it from the rules of tennis would put a number
// on the page the source never said.
function parseSetScores(score) {
  if (!score) return null;
  const sets = [];
  for (const tok of String(score).trim().split(/\s+/)) {
    const m = tok.match(/^(\d+)-(\d+)(?:\((\d+)\))?$/);
    if (!m) continue;                  // RET / W/O / DEF / unparsable token
    const p = +m[1], o = +m[2];
    if (p === 0 && o === 0) continue;  // 0-0 pseudo-set, same rule as the API path
    const set = { p, o };
    if (m[3] !== undefined) set.tbLo = +m[3];
    sets.push(set);
  }
  return sets.length ? sets : null;
}

// Winner-oriented set list -> the loser's point of view. `tbLo` is the
// loser-of-the-breaker's score by convention, so it reads the same from either
// side and crosses over unchanged.
function flipSetScores(sets) {
  if (!sets) return null;
  return sets.map((s) => (s.tbLo !== undefined ? { p: s.o, o: s.p, tbLo: s.tbLo } : { p: s.o, o: s.p }));
}

// Render as the API's edition score format: "opponentSets - playerSets".
function scoreDisplay(score, playerWon) {
  const sc = setCounts(score);
  if (!sc) return '';
  const [ws, ls] = sc;
  const playerSets = playerWon ? ws : ls;
  const oppSets = playerWon ? ls : ws;
  return `${oppSets} - ${playerSets}`;
}

async function ensureTmlCsv(year) {
  const file = path.join(TML_CACHE_DIR, `${year}.csv`);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  const res = await fetch(`${TML_BASE}${year}.csv`, { headers: { 'User-Agent': 'bsp-consult' } });
  if (!res.ok) return null;
  const text = await res.text();
  if (!text || text.length < 50) return null;
  if (!fs.existsSync(TML_CACHE_DIR)) fs.mkdirSync(TML_CACHE_DIR, { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

// TML CSVs have no quoted fields, so a plain split is safe. Maps each row to an
// object keyed by the header names.
function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  if (!lines.length) return [];
  const header = lines[0].split(',');
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(',');
    const row = {};
    for (let c = 0; c < header.length; c++) row[header[c]] = cells[c];
    rows.push(row);
  }
  return rows;
}

// Downloads the pre-2021 year files and indexes every match by TML player id.
//   byId:     Map(tmlId -> [ { tourney, year, round, oppName, score, won } ])
//   identity: Map(tmlId -> { key: nameKey, names: Map(name->count), iocs: Set })
function tmlSurface(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('clay')) return 'clay';
  if (s.includes('grass')) return 'grass';
  if (s.includes('hard')) return 'hard';
  if (s.includes('carpet')) return 'carpet';   // TEN-437 D4 (founder 2026-10-16): carpet is a real surface — the tour played on it until 2009
  return null; // blank: unknown surface (the row still ships; a surface stat shows a dash for it)
}
function tmlDate(raw) {
  const d = String(raw || '').trim();
  return /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null;
}
function flipSets(s) {
  return (typeof s === 'string' && s.includes('-')) ? s.split('-').map((x) => x.trim()).reverse().join(' - ') : s;
}
// `opts.csvByYear` is a TEST-ONLY source: { 2018: "<csv text>" }. It exists
// because `tml-cache/` is gitignored and `ensureTmlCsv` DOWNLOADS a missing
// year, so any test driving the real path would be network-dependent — and
// `npm test` is the fail-closed pre-deploy gate that already froze the site for
// 19 hours once. With it set, only the named years are walked and nothing is
// fetched. Absent, the function behaves exactly as before.
async function buildTmlIndex(log, opts = {}) {
  const byId = new Map();
  const identity = new Map();
  let filesLoaded = 0, rowCount = 0;
  const stub = opts.csvByYear || null;

  for (let y = BACKFILL_FLOOR_YEAR; y <= BACKFILL_UP_TO_YEAR; y++) {
    let file, text;
    if (stub) {
      if (!(y in stub)) continue;
      text = stub[y];
    } else {
      try { file = await ensureTmlCsv(y); } catch (e) { file = null; }
      if (!file) continue;
      text = fs.readFileSync(file, 'utf8');
    }
    filesLoaded++;
    const rows = parseCsv(text);
    for (const r of rows) {
      const tourney = normalizeTournamentName(r.tourney_name);
      const year = parseInt(String(r.tourney_date || '').slice(0, 4), 10);
      const round = String(r.round || '').trim().toUpperCase();
      if (!tourney || !year || !round) continue;
      if (year > BACKFILL_UP_TO_YEAR) continue;
      const wId = r.winner_id, lId = r.loser_id;
      if (!wId || !lId) continue;
      rowCount++;

      // surface/date/display-name carried for the Overview year-table drill-down.
      const meta = { surface: tmlSurface(r.surface), date: tmlDate(r.tourney_date), tournamentName: r.tourney_name,
        // TEN-313: TML's own court type ('I'/'O'; blank = unknown), so a 2021 hole-fill row can
        // rebuild careerByYear's indoor split instead of silently counting as outdoor.
        indoor: r.indoor === 'I' ? true : (r.indoor === 'O' ? false : null) };
      // TEN-89 Part 2: the raw TML score marks retirements ("... RET"); setCounts
      // drops the token, so capture it here for the over-3.5 exclusion downstream.
      const ret = /\bRET\b|Retired/i.test(String(r.score || ''));
      // TEN-244: the other two ways a match ends early. `ret` has covered
      // retirements since TEN-89; these two had no flag at all.
      //   W/O  - 413 of 78,091 archive matches (0.53%). They survived only
      //          because a walkover's set count is "0 - 0", which no format
      //          accepts. That is arithmetic accident, not design: the next
      //          parser or format change breaks it with nothing failing.
      //   DEF  - 16 of 78,091 (0.02%), and 6 of those 16 carried a partial
      //          scoreline that reached a legal set count and passed as
      //          COMPLETE (e.g. "3-6 7-5 6-0 5-2 DEF", "6-1 3-0 DEF").
      // setCounts() strips every one of these tokens, so the flag is the only
      // place the information can survive to the row.
      const walkover = /W\/?O\b|WALKOVER/i.test(String(r.score || ''));
      const defaulted = /\bDEF\b|DEFAULT/i.test(String(r.score || ''));
      // TEN-244: the FORMAT, read rather than inferred. TML publishes `best_of`
      // on every row (measured: 78,091/78,091 populated, values only 3 or 5).
      // Inferring it from the tournament name instead cost 4,454 missed Bo5
      // rows (5.70% of the archive) - overwhelmingly Davis Cup, which was Bo5
      // until 2018 - and turned 4,231 COMPLETED matches into false exclusions.
      const bestOf = /^[35]$/.test(String(r.best_of || '').trim()) ? Number(r.best_of) : null;
      // TEN-244 (founder ruling 2026-09-20): NextGen Finals leave the
      // format-typed population entirely — best-of-five SHORT sets (first to
      // four, tiebreak at 3-3) put every games-based figure on a different
      // scale, so the row is excluded with its OWN reason rather than typed.
      //
      // Keyed on TML's tourney_id, whose suffix is stable at 7696 across all
      // eight editions (2017-2025) while the NAME is not: measured 2026-09-20
      // this one event appears as 'Next Gen Finals', 'Next Gen ATP Finals' AND
      // 'NextGen Finals', and its tourney_level flips A/F between 2017 and 2018.
      // A substring match on "next gen" would additionally swallow the
      // 2005-2008 Adelaide ATP 250, whose sponsor name was "Next Generation
      // Hardcourts" and which was played best-of-THREE.
      //
      // TML's own best_of column cannot be trusted here and is the second
      // reason this is an exclusion rather than a re-typing: it reports 5 for
      // seven editions and 3 for 2021, for a format that never changed.
      const altFormat = altFormatForTourneyId(r.tourney_id);
      // The same string also carries the per-set games. Parsed once here, in the
      // winner's orientation, and flipped for the loser's row — without this the
      // archive half of career-history can only ever show a set COUNT, which caps
      // per-set coverage at the fixture window (~50% of a veteran's career).
      const wSets = parseSetScores(r.score);
      // Winner's row entry.
      pushMatch(byId, wId, { tourney, ...meta, year, round, oppName: toInitialLast(r.loser_name), oppId: lId, score: scoreDisplay(r.score, true), won: true, ret, walkover, defaulted, bestOf, altFormat, sets: wSets });
      trackIdentity(identity, wId, r.winner_name, r.winner_ioc, year);
      // Loser's row entry.
      pushMatch(byId, lId, { tourney, ...meta, year, round, oppName: toInitialLast(r.winner_name), oppId: wId, score: scoreDisplay(r.score, false), won: false, ret, walkover, defaulted, bestOf, altFormat, sets: flipSetScores(wSets) });
      trackIdentity(identity, lId, r.loser_name, r.loser_ioc, year);
    }
  }
  if (log) log(`  TML index: ${filesLoaded} year files, ${rowCount} matches, ${byId.size} players.`);
  return { byId, identity };
}

function pushMatch(byId, id, m) {
  let arr = byId.get(id);
  if (!arr) { arr = []; byId.set(id, arr); }
  arr.push(m);
}

function trackIdentity(identity, id, name, ioc, year) {
  let idn = identity.get(id);
  if (!idn) { idn = { key: nameKey(name), names: new Map(), iocs: new Set(), maxYear: 0, minYear: 9999 }; identity.set(id, idn); }
  idn.names.set(name, (idn.names.get(name) || 0) + 1);
  if (ioc) idn.iocs.add(String(ioc).toUpperCase());
  const y = Number(year);
  if (Number.isFinite(y) && y > 0) {
    if (y > idn.maxYear) idn.maxYear = y;
    if (y < idn.minYear) idn.minYear = y;
  }
}

// API `country` is a full English name; TML carries 3-letter IOC codes. This maps
// one to the other so a surname+initial collision can be narrowed by nationality.
// Best-effort secondary filter only — the active-era tiebreak resolves the cases
// (Ruud father/son, etc.) where nationality is shared.
const COUNTRY_TO_IOC = {
  'argentina': 'ARG', 'australia': 'AUS', 'austria': 'AUT', 'belgium': 'BEL',
  'benin': 'BEN', 'bolivia': 'BOL', 'bosnia and herzegovina': 'BIH', 'brazil': 'BRA',
  'bulgaria': 'BUL', 'canada': 'CAN', 'chile': 'CHI', 'china': 'CHN', 'colombia': 'COL',
  'croatia': 'CRO', 'cyprus': 'CYP', 'czech republic': 'CZE', 'czechia': 'CZE',
  'denmark': 'DEN', 'ecuador': 'ECU', 'estonia': 'EST', 'finland': 'FIN', 'france': 'FRA',
  'georgia': 'GEO', 'germany': 'GER', 'greece': 'GRE', 'hong kong': 'HKG', 'hungary': 'HUN',
  'india': 'IND', 'israel': 'ISR', 'italy': 'ITA', 'japan': 'JPN', 'jordan': 'JOR',
  'kazakhstan': 'KAZ', 'lebanon': 'LBN', 'lithuania': 'LTU', 'luxembourg': 'LUX',
  'mexico': 'MEX', 'moldova': 'MDA', 'monaco': 'MON', 'morocco': 'MAR', 'netherlands': 'NED',
  'new zealand': 'NZL', 'north macedonia': 'MKD', 'norway': 'NOR', 'pakistan': 'PAK',
  'paraguay': 'PAR', 'peru': 'PER', 'poland': 'POL', 'portugal': 'POR', 'qatar': 'QAT',
  'romania': 'ROU', 'serbia': 'SRB', 'slovakia': 'SVK', 'slovenia': 'SLO',
  'south africa': 'RSA', 'south korea': 'KOR', 'spain': 'ESP', 'sweden': 'SWE',
  'switzerland': 'SUI', 'taiwan': 'TPE', 'chinese taipei': 'TPE', 'tunisia': 'TUN',
  'turkey': 'TUR', 'turkiye': 'TUR', 'usa': 'USA', 'united states': 'USA', 'ukraine': 'UKR',
  'united arab emirates': 'UAE', 'united kingdom': 'GBR', 'great britain': 'GBR',
  'uzbekistan': 'UZB', 'venezuela': 'VEN', 'russia': 'RUS', 'belarus': 'BLR',
  'latvia': 'LAT', 'dominican republic': 'DOM', 'egypt': 'EGY', 'thailand': 'THA',
};

// Canonical surname signature: first-name initial + hyphen-folded, order-insensitive
// surname token SET. Only the FIRST whitespace token is the given name (its first
// char is the initial); every later token is a surname token, with hyphens folded
// to spaces so API's single-token "Carreno-Busta" == TML's "Carreno Busta". The
// first token is left intact (never hyphen-split), so a compound GIVEN name like
// "Jan-Lennard Struff" keeps surname {struff} rather than corrupting to
// {lennard,struff} — the regression the naive fold would cause.
function surnameSig(name) {
  const s = deaccent(name).toLowerCase().replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const parts = s.split(' ');
  if (parts.length < 2) return null;
  const initial = parts[0].charAt(0);
  const toks = parts.slice(1).join(' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean);
  if (!initial || !toks.length) return null;
  const set = new Set(toks);
  return { initial, set, canon: `${initial}|${[...set].sort().join(' ')}` };
}

function isSubset(a, b) { for (const t of a) if (!b.has(t)) return false; return true; }

// FULL name-token signature — every token, given name included, hyphen-folded,
// order-insensitive.
//
// surnameSig() above assumes token 0 is the given name. api-tennis does not
// honour that: it writes multi-part names SURNAME-FIRST. We hold
// "Elahi Galan Daniel"; TML holds "Daniel Elahi Galan". surnameSig() reads those
// as initial 'e' / {galan,daniel} and initial 'd' / {elahi,galan} — different
// initial AND different set, so no tier matched, no backfill ran, and the
// player kept every hole the TML merge exists to fill. 153 of 587 shards were in
// that state. As a full token set both names are {daniel, elahi, galan} and the
// same person matches himself.
//
// Set EQUALITY only, never subset: the whole point is that neither side's token
// ORDER can be trusted, and once order is gone a subset test has no direction
// left to constrain it ("Silva" would swallow "Reis Da Silva"). Collisions go
// through the same disambiguate() as every other tier — IOC, then active era
// with the >=4yr guard — and an ambiguous case is dropped, never guessed.
function fullNameSig(name) {
  const s = deaccent(name).toLowerCase()
    .replace(/[.]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const toks = s.split(' ').filter(Boolean);
  if (toks.length < 2) return null;
  // A one-character token is an INITIAL ("Galan D."), not a name part, and a set
  // holding one can never equal a spelled-out name's set. Refuse, and let the
  // surname tiers — which understand initials — handle those names instead.
  if (toks.some((t) => t.length < 2)) return null;
  const set = new Set(toks);
  if (set.size < 2) return null;
  return { set, canon: [...set].sort().join(' ') };
}

// ── MULTI-INITIAL NAMES ─────────────────────────────────────────────────────
// The single largest unmatched class on the DEPLOYED store, and it is not the
// one the July file suggested. Live, the pipeline publishes names in
// initial-last form, so a player with two given names arrives as "D. E. Galan"
// — and surnameSig() reads only token 0 as the given name, which makes the
// SECOND initial a surname token: initial 'd', surname {e, galan}. TML holds
// "Daniel Elahi Galan" -> initial 'd', surname {elahi, galan}. The sets differ
// by that stray "e" and nothing matches, so the whole TML backfill skips him.
//
// apiInitialSig() parses the leading run of one-character tokens as the given
// names' INITIALS and the rest as the surname; tmlInitialCanons() offers, for a
// spelled-out TML name, one canon per place the given/surname boundary could
// fall. A match needs the initial SEQUENCE to agree in order AND the surname
// token set to agree exactly — so "D. E. Galan" meets "Daniel Elahi Galan" at
// k=2 and meets nothing else. Order-insensitive within the surname, strict
// everywhere else, and collisions still go through disambiguate().
//
// Only 2+ initials are handled here; one initial is already tier 1's job and
// re-admitting it would loosen a tier that is currently exact.
function apiInitialSig(name) {
  const s = deaccent(name).toLowerCase().replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const parts = s.split(' ').filter(Boolean);
  const initials = [];
  let i = 0;
  while (i < parts.length - 1 && parts[i].length === 1) { initials.push(parts[i]); i++; }
  if (initials.length < 2) return null;
  const toks = parts.slice(i).join(' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean);
  if (!toks.length) return null;
  // Any surviving one-char token means the name is not "initials then surname"
  // and this parse does not describe it. Refuse rather than match on a guess.
  if (toks.some((t) => t.length < 2)) return null;
  const set = new Set(toks);
  return { initials, set, canon: `${initials.join('')}|${[...set].sort().join(' ')}` };
}

function tmlInitialCanons(name) {
  const s = deaccent(name).toLowerCase().replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const parts = s.split(' ').filter(Boolean);
  if (parts.length < 3) return [];               // needs >=2 given + >=1 surname
  if (parts.some((t) => t.length < 2)) return []; // already-abbreviated TML name: no split to infer
  const out = [];
  for (let k = 2; k < parts.length; k++) {
    const initials = parts.slice(0, k).map((t) => t.charAt(0));
    const toks = parts.slice(k).join(' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean);
    if (!toks.length) continue;
    out.push(`${initials.join('')}|${[...new Set(toks)].sort().join(' ')}`);
  }
  return out;
}

// Legacy (surname|initial, raw) matcher — retained only so the before/after audit
// can measure exactly what the upgrade changes. Not used by the pipeline.
function reconcileLegacy(profiles, identity, countryToIoc, log) {
  const byNameKey = new Map();
  for (const [id, idn] of identity) {
    if (!idn.key) continue;
    let arr = byNameKey.get(idn.key);
    if (!arr) { arr = []; byNameKey.set(idn.key, arr); }
    arr.push(id);
  }
  const c2i = countryToIoc || {};
  const apiToTml = new Map();
  for (const [apiKey, p] of Object.entries(profiles)) {
    const k = nameKey(p.name);
    if (!k) continue;
    const cands = byNameKey.get(k);
    if (!cands || !cands.length) continue;
    if (cands.length === 1) { apiToTml.set(apiKey, cands[0]); continue; }
    const ioc = c2i[String(p.country || '').toLowerCase()];
    const narrowed = ioc ? cands.filter((id) => identity.get(id).iocs.has(ioc)) : [];
    if (narrowed.length === 1) apiToTml.set(apiKey, narrowed[0]);
  }
  return apiToTml;
}

// Maps API profile key -> TML player id. Three tiers, each strictly safer than the
// last: (1) exact canonical surname-set match; (2) API-truncation subset match
// (apiSet ⊂ tmlSet, same initial — the direction is fixed because API drops
// trailing surname parts, never the reverse, which is what mis-joined
// "Silva" ⊂ "Reis Da Silva"); (3) collisions resolved by IOC then active-era
// (our API players are current, so the latest-extending TML identity wins) with a
// >=4yr separation guard so two genuinely co-active people are never merged. A
// still-ambiguous case is dropped, never guessed.
function reconcile(profiles, identity, countryToIoc, log, atpIds = loadAtpIds()) {
  const c2i = (countryToIoc && Object.keys(countryToIoc).length) ? countryToIoc : COUNTRY_TO_IOC;
  const idSig = new Map();     // tmlId -> { initial, set, canon, maxYear, iocs }
  const byCanon = new Map();   // canon -> [tmlId]
  const byFull = new Map();    // full-token-set canon -> Set<tmlId>
  const byInit = new Map();    // "initials|surname set" canon -> Set<tmlId>
  for (const [id, idn] of identity) {
    let best = null, bestN = -1;
    for (const [nm, n] of idn.names) if (n > bestN) { best = nm; bestN = n; }
    const sig = surnameSig(best);
    if (!sig) continue;
    idSig.set(id, { ...sig, maxYear: idn.maxYear || 0, iocs: idn.iocs });
    let arr = byCanon.get(sig.canon); if (!arr) { arr = []; byCanon.set(sig.canon, arr); }
    arr.push(id);
    // Tier 2 index. Every SPELLING this identity was seen under is indexed, not
    // just the most frequent one — a feed that reorders name parts is exactly the
    // case this tier serves, and TML's own archive is not internally consistent
    // about the order either. Duplicate ids under one canon are folded below.
    for (const nm of idn.names.keys()) {
      const f = fullNameSig(nm);
      if (!f) continue;
      let fa = byFull.get(f.canon); if (!fa) { fa = new Set(); byFull.set(f.canon, fa); }
      fa.add(id);
      for (const c of tmlInitialCanons(nm)) {
        let ia = byInit.get(c); if (!ia) { ia = new Set(); byInit.set(c, ia); }
        ia.add(id);
      }
    }
  }

  function disambiguate(p, cands) {
    if (cands.length === 1) return cands[0];
    let pool = cands;
    const ioc = c2i[String(p.country || '').toLowerCase()];
    if (ioc) {
      const narrowed = cands.filter((id) => idSig.get(id).iocs.has(ioc));
      if (narrowed.length === 1) return narrowed[0];
      if (narrowed.length) pool = narrowed;
      // Country is known but NO candidate carries it: the API player is almost
      // certainly a third person absent from TML (e.g. Venezuelan "A. Hernandez"
      // vs Mexico's Alex Hernandez). Refuse rather than let the era tiebreak
      // graft someone else's matches on. Never applies to a unique-canon match
      // (returned above), so it cannot regress an existing match.
      else return null;
    }
    let top = null, second = null;
    for (const id of pool) {
      const my = idSig.get(id).maxYear;
      if (top === null || my > idSig.get(top).maxYear) { second = top; top = id; }
      else if (second === null || my > idSig.get(second).maxYear) second = id;
    }
    if (top !== null && (second === null || idSig.get(top).maxYear - idSig.get(second).maxYear >= 4)) return top;
    return null;
  }

  const apiToTml = new Map();
  let matched = 0, viaSubset = 0, viaFull = 0, viaInit = 0, viaDisambig = 0, collided = 0, unmatched = 0;
  for (const [apiKey, p] of Object.entries(profiles)) {
    const sig = surnameSig(p.name);
    if (!sig) { unmatched++; continue; }
    let cands = byCanon.get(sig.canon);
    let usedSubset = false, usedFull = false, usedInit = false;
    // TIER 2 — full name-token set. Runs only where tier 1 found nothing, so it
    // can never override or weaken an existing match; it is purely additive.
    if (!cands || !cands.length) {
      const f = fullNameSig(p.name);
      const hit = f && byFull.get(f.canon);
      if (hit && hit.size) { cands = [...hit]; usedFull = true; }
    }
    // TIER 2b — multi-initial ("D. E. Galan"). Also strictly additive.
    if (!cands || !cands.length) {
      const a = apiInitialSig(p.name);
      const hit = a && byInit.get(a.canon);
      if (hit && hit.size) { cands = [...hit]; usedInit = true; }
    }
    if (!cands || !cands.length) {
      const sub = [];
      for (const [id, r] of idSig) {
        if (r.initial !== sig.initial) continue;
        if (r.set.size <= sig.set.size) continue;      // TML must be strictly longer
        if (isSubset(sig.set, r.set)) sub.push(id);
      }
      if (sub.length) { cands = sub; usedSubset = true; }
    }
    if (!cands || !cands.length) { unmatched++; continue; }
    const wasMulti = cands.length > 1;
    const pick = disambiguate(p, cands);
    if (pick === null || pick === undefined) { collided++; continue; }
    apiToTml.set(apiKey, pick);
    matched++;
    if (usedFull) viaFull++; else if (usedInit) viaInit++; else if (usedSubset) viaSubset++; else if (wasMulti) viaDisambig++;
  }
  if (log) log(`  Reconciled ${matched} players to TML (+${viaFull} full-token-set, +${viaInit} multi-initial, +${viaSubset} subset, +${viaDisambig} disambiguated; collisions ${collided}, unmatched ${unmatched}).`);
  // owner 2026-12-16 (S. Johnson): the player's ATP id in player-atp-aliases.json outranks the name match. A name match to
  // another id is someone else (key 2851, born ~2003, was given Steve Johnson's J386 archive 2010-21): he moves to his own
  // id when the archive holds it, else gets no archive rows. Every reconcile() caller gets this.
  const ids = atpIds || {};
  for (const [apiKey, tmlId] of [...apiToTml]) {
    const own = ids[String(apiKey)];
    if (!own || String(own).toUpperCase() === String(tmlId).toUpperCase()) continue;
    const ownId = [...identity.keys()].find((id) => String(id).toUpperCase() === String(own).toUpperCase());
    if (ownId !== undefined) apiToTml.set(apiKey, ownId); else apiToTml.delete(apiKey);
    if (log) log(`  Archive identity: ${apiKey} name-matched ${tmlId}, ATP id ${own}: ${ownId !== undefined ? 'moved to ' + ownId : 'no archive rows'}.`);
  }
  return apiToTml;
}
let _atpIds;
function loadAtpIds() {
  if (_atpIds === undefined) { try { _atpIds = JSON.parse(fs.readFileSync(path.join(__dirname, 'player-atp-aliases.json'), 'utf8')); } catch (e) { _atpIds = {}; } }
  return _atpIds;
}

// Per-player ATP match list from the Sackmann archive for [minYear, maxYear],
// shaped for the Overview year-table drill-down (surface, date, opponent, score).
// Reuses the same TML index + reconciliation as the tournament-history backfill.
// Returns { apiKey: [ {year, surface, level:'atp', date, tournament, round,
// opponent, result, won} ] } — only players reconciled to a TML identity.
async function buildArchiveHistories(profiles, minYear, maxYear, opts = {}) {
  const log = opts.log || (() => {});
  const countryToIoc = opts.countryToIoc || {};
  // `opts.index` lets a test drive the ROW EMITTER below over a controlled
  // index instead of the 78,091-row cache. Without it the archive half's wiring
  // is only reachable through a network-dependent path, which means in practice
  // it is not tested at all — and a clean-context review proved exactly that:
  // two one-line deletions silently dropped every archive-half `altFormat` tag
  // while the suite stayed green.
  const index = opts.index || await buildTmlIndex(log);
  const apiToTml = reconcile(profiles, index.identity, countryToIoc, log);
  // TEN-437 D3: the player's own TML/ATP id, for the shard writer (shard `id`), so a one-sided H2H row is credited only on
  // an id match, never on a name.
  if (opts.idsOut instanceof Map) for (const [apiKey, tmlId] of apiToTml) opts.idsOut.set(String(apiKey), String(tmlId));
  const out = {};
  for (const [apiKey, tmlId] of apiToTml) {
    const ms = index.byId.get(tmlId) || [];
    const list = [];
    for (const m of ms) {
      if (m.year < minYear || m.year > maxYear) continue;
      // TEN-437 D4 (founder 2026-10-16): a carpet or blank-surface match is still a match — ATP counts it in every H2H.
      // It used to be skipped here ("drill-down is surface-scoped"), which dropped every carpet-era indoor event
      // (Paris, Basel, Lyon … to 2009) and blank-surface zonal Davis Cup ties from career history and so from the H2H.
      list.push({
        year: String(m.year), surface: m.surface, level: 'atp', date: m.date,
        tournament: m.tournamentName || m.tourney, round: m.round,
        // scoreDisplay renders opponentSets - playerSets; the live drill-down uses
        // playerSets - oppSets, so flip to keep both consistent.
        opponent: m.oppName, result: flipSets(m.score), won: m.won,
        // TEN-437 D3: the opponent's TML/ATP id — the identity a one-sided H2H row is credited on (h2h-core).
        ...(m.oppId ? { oppId: String(m.oppId) } : {}),
        // Per-set games, already subject-oriented by buildTmlIndex. Omitted
        // rather than emitted empty when the scoreline held none (walkovers),
        // so the renderer falls back to the set count instead of drawing a
        // blank line that looks like a data loss.
        ...(m.sets ? { sets: m.sets } : {}),
        // TEN-244: carry the retirement marker onto the ROW. `ret` has been
        // parsed from the raw TML score since TEN-89 and used downstream, but it
        // was never written here — so every archive-half career row reached the
        // store with no `retired` flag at all. That matters now: the Lines tab
        // must exclude unfinished matches from both sides of a rate, and on this
        // half there was nothing on the row to exclude them BY.
        ...(m.ret ? { retired: true } : {}),
        // TEN-244: W/O gets a real flag rather than relying on its 0-0 set
        // count, and DEF gets one at all - it had none, and 6 of 16 defaults
        // reached a legal set count and read as finished.
        ...(m.walkover ? { walkover: true } : {}),
        ...(m.defaulted ? { defaulted: true } : {}),
        // The format, carried from TML's own column so the completeness
        // predicate reads it instead of guessing from the tournament name.
        ...(m.bestOf ? { bestOf: m.bestOf } : {}),
        // TEN-244: the named exclusion reason for a match played on a DIFFERENT
        // scoring scale. Kept distinct from `retired`/`walkover`/`defaulted` on
        // purpose — those say the match stopped, this says the match finished
        // but its games do not compare. `bestOf` is deliberately left on the row
        // as the source published it: we decline to USE it here, we do not
        // delete what TML said.
        ...(m.altFormat ? { altFormat: m.altFormat } : {}),
        // TEN-313: build-time carrier only — writeCareerHistoryShards reads it for the 2021
        // indoor split and deletes it before the shard is written (no shard schema change).
        ...(m.indoor === true ? { _indoor: true } : {}),
      });
    }
    if (list.length) {
      list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      out[apiKey] = list;
    }
  }
  if (log) log(`  Archive drill-down: ${Object.keys(out).length} players with ${minYear}-${maxYear} matches.`);
  return out;
}

// Recompute a tournament record from a {year -> matches[]} map, mirroring
// fetchPlayerCareerHistory's aggregate rules exactly.
function finalizeTournament(name, byYear) {
  const years = Object.keys(byYear).map(Number).sort((a, b) => b - a);
  let titles = 0, bestScore = -1, bestResult = '', bestYears = [];
  let won = 0, lost = 0, firstYear = Infinity, lastYear = -Infinity;
  const editions = years.map((y) => {
    const ms = byYear[y].slice().sort((a, b) => rank(a.round) - rank(b.round));
    // Founder ruling 2026-09-19: a WD is a walkover GIVEN — not a win, not a
    // loss, OUT of the denominator entirely. A binary `else lost++` counted it
    // as a loss, which is why this function disagreed with the very aggregate
    // its own comment above claims to mirror: fetchPlayerCareerHistory has
    // always had `else if (!walkoverGiven) t.lost++` (bsp-pipeline.js), and
    // this ran AFTER it and overwrote the compliant header with a wrong one.
    // Measured on the deployed store before the fix: 105 tournament rows carry
    // a WD and 105 of 105 counted it as a loss — zero compliant.
    // TEN-313 (N2, 2026-09-28): a walkover RECEIVED is not a win either — its row stays
    // (it still advances him, and a final walkover is still a title) but never counts.
    for (const m of ms) { if (m.walkover) continue; if (m.res === 'W') won++; else if (m.res === 'L') lost++; }
    if (y < firstYear) firstYear = y;
    if (y > lastYear) lastYear = y;
    const deepest = ms.reduce((best, m) => (rank(m.round) > rank(best.round) ? m : best), ms[0]);
    const finishWon = deepest.res === 'W' && deepest.round === 'F';
    if (finishWon) titles++;
    const finish = finishWon ? 'Won' : (ROUND_FULL[deepest.round] || deepest.round);
    const finishScore = finishWon ? 8 : rank(deepest.round);
    if (finishScore > bestScore) { bestScore = finishScore; bestResult = finish; bestYears = [y]; }
    else if (finishScore === bestScore) { bestYears.push(y); }
    return {
      year: y, finish, finishWon,
      matches: ms.map((m) => ({ res: m.res, round: m.round, opp: m.opp, oppKey: m.oppKey, score: m.score, ...(m.ret ? { ret: true } : {}), ...(m.walkover ? { walkover: true } : {}) })),
    };
  });
  return { name, won, lost, firstYear, lastYear, titles, bestResult, bestYears, editions };
}

// Merges one player's pre-2021 TML matches into their existing history array.
// Existing (API) editions win on any shared year; TML only fills missing years.
const DAVIS_CUP = /davis\s*cup/i;
function mergePlayer(history, tmlMatches) {
  // Group on canonical tournament identity, not display name, so an API "Toronto"
  // row and a TML "Canada Masters" row land in the same record. Existing (API)
  // editions win on any shared year; TML only fills missing <=2020 years. This
  // also consolidates any already-fragmented API rows (e.g. a stale cache that
  // still holds separate Montreal/Toronto rows) into one identity.
  const groups = new Map(); // id -> { display, byYear:{year->matches[]}, apiYears:Set }
  function group(id, display, fromApi) {
    let g = groups.get(id);
    if (!g) { g = { display, byYear: {}, apiYears: new Set() }; groups.set(id, g); }
    if (fromApi) g.display = display; // prefer the API label for the row
    return g;
  }

  // TEN-384 fx5 item 5 · the SAME re-year mergeHistory (tournament-identity.js) applies at read time: an
  // identity with an EDITION_YEAR rule files each edition under the year it was PLAYED. api-tennis files the
  // Tokyo Games as season 2020, the archive as "Tokyo Olympics" 2021; without the re-year the API 2020 edition
  // and the TML 2021 edition were two seasons of one row (8–4, editions [2021, 2020]) — the Games counted twice.
  const playedYear = (name, year) => Number(editionYear(name, year));
  // Two existing rows holding one played season (a stale cache with both spellings) keep the LARGER edition
  // (more matches played, then more rows), as mergeHistory does — never the two summed.
  const edSize = ms => ({ played: ms.filter(m => !m.walkover).length, rows: ms.length });

  // Existing (API) editions first.
  for (const t of (Array.isArray(history) ? history : [])) {
    const { id, display } = canonicalTournament(t.name);
    const g = group(id, display, true);
    for (const ed of (t.editions || [])) {
      const y = playedYear(t.name, ed.year);
      g.apiYears.add(y);
      const ms = (ed.matches || []).slice();
      if (!(y in g.byYear)) { g.byYear[y] = ms; continue; }
      const a = edSize(g.byYear[y]), b = edSize(ms);
      if (b.played > a.played || (b.played === a.played && b.rows > a.rows)) g.byYear[y] = ms;
    }
  }

  // TML matches, grouped by canonical id then year.
  const tml = new Map(); // id -> { display, byYear:{year->matches[]} }
  for (const m0 of tmlMatches) {
    // Founder 2026-11-15 ("this problem can not be happening again"): TML dates an event at its START, so an edition
    // that starts in late December (Brisbane 31 Dec 2018, Hong Kong, United Cup) carried the old year while api-tennis
    // files it under its season — one match listed under two editions. The edition year is the season it belongs to.
    const m = tmlEditionYear(m0) !== m0.year ? Object.assign({}, m0, { year: tmlEditionYear(m0) }) : m0;
    if (m.year > BACKFILL_UP_TO_YEAR) continue;
    const { id, display } = canonicalTournament(m.tourney);
    let e = tml.get(id);
    if (!e) { e = { display, byYear: {} }; tml.set(id, e); }
    // TEN-89 Bug B: scoreDisplay() renders "oppSets - playerSets", but the
    // profile-editions renderer prints the stored score verbatim next to a
    // res-derived "def./lost to", so it needs player-first "playerSets - oppSets"
    // (exactly what the API builder stores). The two OTHER scoreDisplay consumers
    // (buildArchiveHistories via flipSets, embedded matches via swapScore) already
    // compensate; this profile-editions path did not, so every pre-2021 edition
    // printed its score reversed. Flip it here, at the single uncompensated site.
    (e.byYear[m.year] = e.byYear[m.year] || []).push({ res: m.won ? 'W' : (m.walkover ? 'WD' : 'L'), round: m.round, opp: m.oppName, oppKey: '', score: flipSets(m.score), _d: m0.date || null, ...(m.ret ? { ret: true } : {}), ...(m.walkover ? { walkover: true } : {}) });   // TEN-313: a TML walkover carries its flag ('WD' when given), so no W-L counter counts it
  }

  let addedEditions = 0, droppedDuplicates = 0;
  // 2026-11-16: the archive names each Davis Cup tie on its own ("Davis Cup QLS R1: GER vs BRA"), api-tennis files the same
  // rubber under its group ("Davis Cup - World Group"), so no identity joins them. Now that api-tennis's round-less ties are
  // kept (tournament-history v10), an archive Davis Cup row the API side holds — same season, same result, an opponent name
  // token in common — is that row, never a second one (the API copy wins, as on every shared year).
  const apiDavis = [];
  for (const t of (Array.isArray(history) ? history : [])) {
    if (!DAVIS_CUP.test(String(t.name || ''))) continue;
    for (const ed of (t.editions || [])) for (const m of (ed.matches || [])) {
      if (!m.walkover) apiDavis.push({ y: playedYear(t.name, ed.year), res: m.res, toks: new Set(holeNameTokens(m.opp)) });
    }
  }
  const heldDavis = (display, y, m) => DAVIS_CUP.test(display) && !m.walkover && apiDavis.some((o) => o.y === y
    && o.res === m.res && holeNameTokens(m.opp).some((t) => o.toks.has(t)));
  for (const [id, e] of tml) {
    const g = group(id, e.display, false);
    for (const [yStr, ms0] of Object.entries(e.byYear)) {
      const y = playedYear(e.display, yStr);   // fx5 item 5: the played year, as the API side
      if (g.apiYears.has(y) || (y in g.byYear)) continue; // existing/API year wins
      // The guard (founder 2026-11-15): an archive match already held by the API edition of the season before or after
      // — same result, round, score and opponent — is that edition's match, never a second one.
      const ms = ms0.filter((m) => !sameMatchInAdjacentEdition(g.byYear, y, m) && !heldDavis(e.display, y, m));
      droppedDuplicates += ms0.length - ms.length;
      if (!ms.length) continue;
      g.byYear[y] = ms;
      addedEditions++;
    }
  }

  const hist = [];
  // a group whose archive rows were all dropped (2026-11-16 Davis Cup guard) has no edition: no row
  for (const g of groups.values()) if (Object.keys(g.byYear).length) hist.push(finalizeTournament(g.display, g.byYear));
  hist.sort((a, b) => (b.won + b.lost) - (a.won + a.lost));
  return { history: hist, addedEditions, droppedDuplicates };
}
// The season a TML edition belongs to: its start date's year, except an edition starting 24–31 December (the next
// season's opening week: Brisbane, Hong Kong, United Cup, Hopman Cup), which is next year's — the api-tennis season and
// Tennis Explorer's edition year (pipeline-records.md "Season = TE's edition year").
function tmlEditionYear(m) {
  const y = Number(m && m.year);
  return /^\d{4}-12-(2[4-9]|3[01])$/.test(String((m && m.date) || '')) ? y + 1 : y;
}
function sameMatchInAdjacentEdition(byYear, y, m) {
  // only an edition that starts 24–31 December can sit under two seasons; any other repeat meeting is a real match
  if (!/^\d{4}-12-(2[4-9]|3[01])$/.test(String(m._d || ''))) return false;
  const mine = new Set(holeNameTokens(m.opp));
  if (!mine.size) return false;
  return [y - 1, y + 1].some((yy) => (byYear[yy] || []).some((o) => o.res === m.res && o.round === m.round &&
    String(o.score || '').replace(/\s+/g, '') === String(m.score || '').replace(/\s+/g, '') &&
    holeNameTokens(o.opp).some((t) => mine.has(t))));
}
// Every match listed under two editions of one tournament (adjacent seasons, same result, round, score and opponent):
// the pipeline guard and the tests read this; a merged history must return none.
function crossEditionDuplicates(history) {
  const out = [];
  for (const t of (Array.isArray(history) ? history : [])) {
    const by = {};
    for (const ed of (t.editions || [])) by[Number(ed.year)] = ed.matches || [];
    for (const [yStr, ms] of Object.entries(by)) {
      const y = Number(yStr);
      for (const m of ms) {
        if (m.walkover) continue;
        const mine = new Set(holeNameTokens(m.opp));
        const o = (by[y + 1] || []).find((x) => !x.walkover && x.res === m.res && x.round === m.round &&
          String(x.score || '').replace(/\s+/g, '') === String(m.score || '').replace(/\s+/g, '') &&
          holeNameTokens(x.opp).some((z) => mine.has(z)) && (!m.oppKey || !x.oppKey));
        if (o) out.push({ tournament: t.name, years: [y, y + 1], opp: m.opp, res: m.res, round: m.round });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// MATCHES.JSON EMBEDDED HISTORY BACKFILL
// ---------------------------------------------------------------------------
// The dashboard's Today's Matches page renders match.p1TournamentHistory /
// match.p2TournamentHistory — a SEPARATE per-match structure the pipeline builds
// via fetchPlayerTournamentMatches (API-only, so also pre-2021 truncated, e.g.
// Zverev showing 14-4 at Wimbledon). It uses a different shape than the profile
// editions: API round labels ("1/8-finals"), self-first scores ("playerSets -
// oppSets"), roundReached labels, and long-match stats. This backfill fills the
// missing <=2020 editions into that shape so every dashboard surface agrees.

// TML round code -> API-Tennis round label (as produced by roundLabel() in
// bsp-pipeline.js). In a 128 draw R128 is the "1/64-finals", R16 the
// "1/8-finals", etc.
const TML_TO_API_ROUND = {
  F: 'Final', SF: 'Semi-finals', QF: 'Quarter-finals',
  R16: '1/8-finals', R32: '1/16-finals', R64: '1/32-finals',
  R128: '1/64-finals', R256: '1/128-finals', RR: 'Round Robin', BR: 'Bronze medal match',
};

// Profile editions store "oppSets - playerSets"; the matches embedded shape uses
// self-first "playerSets - oppSets". Swap the two halves.
function swapScore(s) {
  const p = String(s || '').split(' - ');
  return p.length === 2 ? `${p[1]} - ${p[0]}` : (s || '');
}

// Total sets in an edition score "a - b" (for long-match stats). null if unparsable.
function totalSets(result) {
  const p = String(result || '').split('-').map((x) => parseInt(x.trim(), 10));
  return (p.length === 2 && !p.some(Number.isNaN)) ? p[0] + p[1] : null;
}

// Recompute history-level aggregates from the merged real editions — mirrors
// buildTournamentHistory() in bsp-pipeline.js. No gap-year rows (TEN-320, founder N6):
// a year with no match is not an edition the player entered.
function finalizeEmbedded(realYears) {
  let longMatches = 0, scoredMatches = 0;
  for (const y of realYears) {
    for (const mm of y.matches) {
      const ts = totalSets(mm.result);
      if (ts != null) { scoredMatches++; if (ts > 3.5) longMatches++; }
    }
  }
  const years = realYears.slice();
  years.sort((a, b) => parseInt(b.year, 10) - parseInt(a.year, 10));
  return {
    editionsPlayed: years.length,
    totalWon: years.reduce((s, y) => s + y.won, 0),
    totalLost: years.reduce((s, y) => s + y.lost, 0),
    longMatches,
    longMatchesPlayed: scoredMatches,
    longMatchPct: scoredMatches > 0 ? Math.round((longMatches / scoredMatches) * 100) : 0,
    years,
  };
}

// Merge one player's pre-2021 TML matches (already filtered to a single
// tournament) into their existing embedded history. Existing/API years always
// win; TML only adds missing <=2020 years. Backfilled matches carry no exact
// calendar day (TML records only the tournament date), so date is left blank
// ("—" in the UI) rather than inventing a per-match date.
function buildEmbeddedHistory(existing, tmlMs) {
  const realYears = [];
  const present = new Set();
  if (existing && Array.isArray(existing.years)) {
    for (const y of existing.years) {
      if (y.withdrew) continue; // a pre-TEN-320 synthesised gap row: never an edition entered
      realYears.push(y);
      present.add(parseInt(y.year, 10));
    }
  }
  const tmlByYear = {};
  for (const m of tmlMs) {
    if (m.year > BACKFILL_UP_TO_YEAR) continue;
    (tmlByYear[m.year] = tmlByYear[m.year] || []).push(m);
  }
  let added = 0;
  for (const [yStr, ms] of Object.entries(tmlByYear)) {
    const y = parseInt(yStr, 10);
    if (present.has(y)) continue; // existing/API year wins
    const sorted = ms.slice().sort((a, b) => rank(b.round) - rank(a.round));
    // TEN-313 (N2, founder 2026-09-28): a walkover, given or received, is not a match
    // played — out of the W-L and the match count, exactly as buildTournamentHistory does for
    // the API years. Founder 2026-10-22 (N6 reversed): it is listed (`walkover: true`) and an
    // edition of only walkovers is kept, with the round reached.
    const emMatches = sorted.map((m) => ({
      date: '', opponent: m.oppName, round: TML_TO_API_ROUND[m.round] || m.round,
      won: !!m.won, result: m.walkover ? null : swapScore(m.score), ...(m.walkover ? { walkover: true } : {}),
    }));
    let won = 0, lost = 0;
    for (const mm of emMatches) { if (mm.walkover) continue; if (mm.won) won++; else lost++; }
    realYears.push({ year: String(y), matchCount: emMatches.filter((mm) => !mm.walkover).length, won, lost,
      roundReached: TML_TO_API_ROUND[sorted[0].round] || sorted[0].round, matches: emMatches });
    present.add(y);
    added++;
  }
  if (added === 0) return { history: existing, added: 0 };
  return { history: finalizeEmbedded(realYears), added };
}

// Public entry point. Patches match.p1TournamentHistory / p2TournamentHistory in
// place across a matches array. Reconciles each match side by its API player key
// (via profiles), so it only backfills players confidently mapped to a TML
// identity. Idempotent + network-tolerant like backfillProfilesHistory.
async function backfillMatchesTournamentHistory(matches, profiles, opts = {}) {
  const log = opts.log || (() => {});
  const countryToIoc = opts.countryToIoc || {};
  let index;
  try {
    index = await buildTmlIndex(log);
  } catch (e) {
    log(`  Matches backfill skipped — TML index failed: ${e.message}`);
    return { patched: 0, addedEditions: 0 };
  }
  if (!index.byId.size) { log('  Matches backfill skipped — no TML data available.'); return { patched: 0, addedEditions: 0 }; }

  const apiToTml = reconcile(profiles, index.identity, countryToIoc, log);

  // Lazily group each reconciled player's TML matches by canonical tournament.
  const cache = new Map(); // tmlId -> Map(tourLc -> matches[])
  function tmlForPlayerTour(tmlId, tourLc) {
    let byTour = cache.get(tmlId);
    if (!byTour) {
      byTour = new Map();
      for (const m of (index.byId.get(tmlId) || [])) {
        const disp = canonicalTournament(m.tourney).id;
        let arr = byTour.get(disp); if (!arr) { arr = []; byTour.set(disp, arr); }
        arr.push(m);
      }
      cache.set(tmlId, byTour);
    }
    return byTour.get(tourLc) || [];
  }

  let patched = 0, addedEditions = 0;
  for (const m of (matches || [])) {
    const tourLc = canonicalTournament(m.tour).id;
    for (const side of ['p1', 'p2']) {
      const tmlId = apiToTml.get(String(m[side + 'Key']));
      if (!tmlId) continue;
      const tmlMs = tmlForPlayerTour(tmlId, tourLc);
      if (!tmlMs.length) continue;
      const { history, added } = buildEmbeddedHistory(m[side + 'TournamentHistory'], tmlMs);
      if (added > 0) { m[side + 'TournamentHistory'] = history; patched++; addedEditions += added; }
    }
  }
  log(`  Matches backfill: patched ${patched} match-sides with ${addedEditions} pre-2021 editions.`);
  return { patched, addedEditions };
}

// Public entry point. Enriches profiles[key].tournamentHistory in place with
// pre-2021 editions. Safe to call every run: idempotent (TML supplies only
// <=2020, API-only years are never overwritten) and network-tolerant (a TML
// outage just skips the backfill). Returns a small summary.
async function backfillProfilesHistory(profiles, opts = {}) {
  const log = opts.log || (() => {});
  const countryToIoc = opts.countryToIoc || {};
  let index;
  try {
    index = await buildTmlIndex(log);
  } catch (e) {
    log(`  Backfill skipped — TML index failed: ${e.message}`);
    return { backfilled: 0, addedEditions: 0 };
  }
  if (!index.byId.size) { log('  Backfill skipped — no TML data available.'); return { backfilled: 0, addedEditions: 0 }; }

  const apiToTml = reconcile(profiles, index.identity, countryToIoc, log);

  let backfilled = 0, addedEditions = 0, dropped = 0, suspect = 0;
  for (const [apiKey, tmlId] of apiToTml) {
    const matches = index.byId.get(tmlId);
    if (!matches || !matches.length) continue;
    const { history, addedEditions: added, droppedDuplicates } = mergePlayer(profiles[apiKey].tournamentHistory, matches);
    dropped += droppedDuplicates || 0;
    if (added > 0) {
      profiles[apiKey].tournamentHistory = history;
      backfilled++;
      addedEditions += added;
    }
    const dup = crossEditionDuplicates(profiles[apiKey].tournamentHistory);
    if (dup.length) { suspect += dup.length; dup.slice(0, 3).forEach((d) => log(`::warning::tournament history ${apiKey}: ${d.opp} ${d.res} ${d.round} listed under ${d.tournament} ${d.years.join(' and ')}`)); }
  }
  log(`  Backfill: enriched ${backfilled} players with ${addedEditions} pre-2021 editions; ${dropped} archive match(es) already in the ` +
    `adjacent season's edition left out; ${suspect} match(es) still listed under two adjacent editions.`);
  return { backfilled, addedEditions, droppedDuplicates: dropped, crossEditionSuspects: suspect };
}

// TEN-310 (founder ruling 2026-09-27, "Backfill career-history (2021 hole) and keep both joins").
// api-tennis's get_fixtures omits most of 2021 and the TML archive half of career-history stopped at
// currentYear-6 (2020), so 2021 was covered by neither source: Sinner's Feb–Jun 2021 (Miami final,
// Barcelona SF, Roland Garros R16…) was simply absent. For the years in FIXTURE_HOLE_YEARS, TML rows
// fill the hole — but only where the feed half has NOTHING for that match. Two guards, both required,
// because the two sources name the same thing differently ("Great Ocean Road Open" vs "Melbourne (Great
// Ocean Road Open)", "Queen's Club" vs "London", "Carreno Busta" vs "Carreno-Busta", "Y. Lu" vs "Y.H. Lu"):
//   1. EDITION absent: no feed row of that year in the same canonical tournament dated within the TML
//      event's window (its Monday −2 … +16 days: a Slam or a 12-day Masters ends by +15) — a same-name event in another month (an ATP Lyon in
//      May, a Challenger "Lyon" in June) does not block it.
//   2. MATCH absent: no feed row in that window with the same result against an opponent sharing a
//      surname token of 2+ letters ("Lu" counts), name particles (de, van, del …) ignored. Set scores are
//      NOT used: 6-2 6-2 is too common (an Antwerp 6-2 6-2 once hid a genuine Indian Wells match).
// Either guard firing drops the TML row. The direction is deliberate: a genuine match lost to a guard
// is an undercount, a duplicate kept would be a fabricated match. Measured on the deployed store
// (2026-09-28): 3,797 TML 2021 rows offered, ~1,670 kept across 157 players (the index meta's
// `holeFill` carries the per-run count).
const FIXTURE_HOLE_YEARS = [2021];
const HOLE_NAME_PARTICLES = new Set(['de', 'da', 'di', 'du', 'do', 'le', 'la', 'el', 'al', 'st', 'van', 'von', 'der', 'den', 'del', 'dos', 'das', 'des', 'ter']);
function holeNameTokens(n) {
  return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter((t) => t.length >= 2 && !HOLE_NAME_PARTICLES.has(t));
}
function fillFixtureHole(fixtureRows, tmlRows, year) {
  const Y = String(year);
  const day = (d) => { const t = Date.parse(String(d || '').slice(0, 10) + 'T00:00:00Z'); return Number.isFinite(t) ? t / 864e5 : null; };
  const feed = (fixtureRows || []).filter((r) => r && String(r.year) === Y)
    .map((r) => ({ r, id: canonicalTournament(r.tournament).id, toks: holeNameTokens(r.opponent), d: day(r.date) }));
  return (tmlRows || []).filter((t) => {
    if (!t || String(t.year) !== Y) return false;
    const d0 = day(t.date);
    if (d0 == null) return false;
    const inWin = feed.filter((f) => f.d != null && f.d >= d0 - 2 && f.d <= d0 + 16);
    const id = canonicalTournament(t.tournament).id;
    if (inWin.some((f) => f.id === id)) return false;                                   // guard 1
    const mine = new Set(holeNameTokens(t.opponent));
    return !inWin.some((f) => !!f.r.won === !!t.won && f.toks.some((z) => mine.has(z)));  // guard 2
  });
}

module.exports = {
  mergePlayer,
  tmlEditionYear,
  crossEditionDuplicates,
  backfillProfilesHistory,
  backfillMatchesTournamentHistory,
  buildArchiveHistories,
  FIXTURE_HOLE_YEARS,
  fillFixtureHole,
  // exported for testing
  altFormatForTourneyId,
  ARCHIVE_ALT_FORMAT_TOURNEY_IDS,
  _internal: { buildTmlIndex, reconcile, reconcileLegacy, surnameSig, fullNameSig, apiInitialSig, tmlInitialCanons, mergePlayer, finalizeTournament, buildEmbeddedHistory, nameKey, scoreDisplay, swapScore, setCounts, parseSetScores, flipSetScores, toInitialLast, altFormatForTourneyId },
};
