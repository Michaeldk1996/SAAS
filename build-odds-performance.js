#!/usr/bin/env node
/**
 * Build per-player market-performance shards from the committed odds archive.
 *
 * Reads odds-archive/*.csv (see mirror-odds-archive.py) plus player-profiles.json, and
 * writes odds-performance/{key}.json + odds-performance-index.json. Shards are lazy --
 * nothing here is loaded until a profile modal opens, so this adds no page-load cost.
 *
 * What the numbers mean, and what they deliberately do NOT claim:
 *
 *   The archive carries ONE price per bookmaker per match -- "the most recent before play
 *   starts". There is no opening price, so true closing line value (open->close movement)
 *   is not computable and nothing here is called CLV. What we can measure is how a player
 *   performed against what the closing market expected of him, which is what these fields
 *   describe.
 *
 *   expectedWinRate  de-vigged implied probability from the closing average price, averaged
 *                    over his matches. Two-way de-vig (power method, devig.js), which
 *                    strips the bookmaker margin so the baseline is a fair probability
 *                    rather than one that sums to ~105%.
 *   vsMarket         actualWinRate - expectedWinRate, in percentage points. Positive means
 *                    he won more often than the closing market priced him to.
 *   roi              flat 1-unit stake on this player every match at the average closing
 *                    price. roiBest uses the best price available across books instead.
 *   z / ci95         vsMarket carries real variance; a +4pp edge over 35 matches is noise.
 *                    The UI must not present a delta without its interval.
 *
 * Coverage is tour-level only -- the archive has no Challengers and no ITF -- so players
 * outside roughly the top 150 will not clear MIN_MATCHES. That is by design: we hide the
 * block rather than render a confident-looking number off a handful of matches.
 *
 * Usage: node build-odds-performance.js [--min 30] [--quiet]
 */

const fs = require('fs');
const path = require('path');
const Settlement = require('./settlement.js');   // founder 2026-10-25: the two retirement rules, one module

const ROOT = __dirname;
const ARCHIVE_DIR = path.join(ROOT, 'odds-archive');
// Founder ruling 2026-10-17 (ruling 5): the card reads the ONE master (build-database-yield.js, same run) — each match's
// own price, Pinnacle closing else Bet365 closing — never the average across books (avgw / avgl) or the best of them.
const MASTER_PATH = path.join(ROOT, 'database-yield-master.json');
const OUT_DIR = path.join(ROOT, 'odds-performance');
const INDEX_PATH = path.join(ROOT, 'odds-performance-index.json');
const PROFILES_PATH = path.join(ROOT, 'player-profiles.json');

/** Below this many priced matches the profile block is hidden entirely. */
const MIN_MATCHES = 30;

/** Bumping this invalidates consumers the same way PROFILE_SCHEMA_VERSION does. */
const ODDS_PERF_SCHEMA_VERSION = 5;

const SURFACES = ['Hard', 'Clay', 'Grass'];

/**
 * The "current form" window is his last N PRICED MATCHES, not a calendar window.
 *
 * A calendar window is the wrong shape for this feature: measured over the archive,
 * "last 24 months" is 50 matches for a busy top-20 player but 12 for someone who spent
 * a season injured -- so the same label means a solid read for one player and noise for
 * another, and 54 of 164 players fall under the sample gate entirely. A rolling
 * match count holds the SAMPLE fixed and lets the timespan vary, which is the honest
 * trade: every player's number carries the same reliability.
 *
 * N=40 is where the two curves cross. It keeps 154/164 players (a 24-month calendar
 * window keeps 110) at a median 95% interval of +/-14.3pp on vsMarket, and spans a
 * median 16.7 months -- recent enough to be about current form. N=25 would cover all
 * 164 but widens the interval to +/-18.1pp, which is too loose to call anyone hot or cold.
 */
const RECENT_MATCHES = 40;

/**
 * The source renamed its tiers twice over 22 seasons ("International" -> "ATP250",
 * "International Gold" -> "ATP500", "Masters" -> "Masters 1000"). Bucketing on the raw
 * string would split one player's Masters record across two labels and drop both below
 * the sample gate, so collapse to the modern names first.
 */
const LEVEL_ALIASES = {
  'Grand Slam': 'Grand Slam',
  'Masters Cup': 'Tour Finals',
  Masters: 'Masters 1000',
  'Masters 1000': 'Masters 1000',
  'International Gold': 'ATP 500',
  ATP500: 'ATP 500',
  International: 'ATP 250',
  ATP250: 'ATP 250',
};
const LEVEL_ORDER = ['Grand Slam', 'Tour Finals', 'Masters 1000', 'ATP 500', 'ATP 250'];

/** Opponent-strength bands. Rank is the opponent's ATP rank at the time of the match. */
const OPP_BANDS = [
  { id: 'top10', label: 'Top 10', test: (r) => r <= 10 },
  { id: 'r11_25', label: 'Rank 11-25', test: (r) => r <= 25 },
  { id: 'r26_50', label: 'Rank 26-50', test: (r) => r <= 50 },
  { id: 'r51_100', label: 'Rank 51-100', test: (r) => r <= 100 },
  { id: 'r100plus', label: 'Outside 100', test: () => true },
];

/**
 * Favourite-reliability bands, keyed on HIS OWN de-vigged price. "How often does he lose
 * a match he was priced to win" is only a meaningful question band by band: losing 1 in 3
 * as a 1.90 favourite is normal, losing 1 in 3 as a 1.20 favourite is a disaster. Each
 * band therefore carries what the market expected of it, not just what he did.
 */
const FAV_BANDS = [
  { id: 'heavy', label: 'Heavy favourite', sub: 'shorter than 1.30', test: (price) => price < 1.3 },
  { id: 'clear', label: 'Clear favourite', sub: '1.30 - 1.60', test: (price) => price < 1.6 },
  { id: 'slight', label: 'Slight favourite', sub: '1.60 - 2.00', test: (price) => price < 2.0 },
];

/**
 * Underdog reliability -- the mirror of the above, and the more valuable half. The
 * favourite-longshot bias means the market's error is concentrated in the dogs:
 * measured across the archive, 4.00+ shots win 14.6% against an implied 16.2%, while
 * the 1.90-2.50 band is actually fair (45.9% vs 43.6%). "Does he beat his price when
 * he is the one being written off" is therefore a different question band by band.
 *
 * Three bands, not the four the price ladder suggests: an underdog is by definition
 * priced above his opponent, so a sub-1.90 underdog needs the opponent above 1.90 too
 * -- that is a near-pick'em, and the median player has ZERO of them. A fourth band
 * would render as a permanently empty row.
 */
const DOG_BANDS = [
  { id: 'slightdog', label: 'Slight underdog', sub: '1.90 - 2.50', test: (price) => price < 2.5 },
  { id: 'cleardog', label: 'Clear underdog', sub: '2.50 - 4.00', test: (price) => price < 4.0 },
  { id: 'bigdog', label: 'Big underdog', sub: '4.00 and longer', test: () => true },
];

/**
 * Round stage replaces the indoor/outdoor and 3-vs-5-set splits. Those two answered a
 * question nobody asks of a betting page (a player's indoor record is a surface story,
 * already told above it), whereas "does he hold up once the draw gets hard" is a
 * pricing question. Collapsed to three stages because the source's round vocabulary
 * changes across seasons and per-round buckets are far too thin to survive the gate.
 */
const ROUND_STAGES = [
  { id: 'early', label: 'R1 - R2', test: (r) => /^(1st|2nd) Round$/.test(r) },
  { id: 'middle', label: 'R3 - Quarter-final', test: (r) => /^(3rd|4th) Round$/.test(r) || /Quarterfinal/i.test(r) },
  { id: 'late', label: 'Semi-final and final', test: (r) => /Semifinal|The Final|Final/i.test(r) },
];

/**
 * The exact round ladder, kept alongside the three collapsed stages above so the profile
 * can show every round a player actually has data for rather than three buckets.
 *
 * These are the source's OWN labels and they are tournament-relative, not draw positions:
 * "1st Round" is R128 at a Slam and R32 at a 250, and the archive carries no draw size to
 * tell them apart. So the ladder is R1..R4/QF/SF/F -- what the data actually says -- and
 * NOT R128/R64/R32/R16, which would be a fabricated absolute position for every non-Slam.
 */
const ROUND_EXACT = [
  { id: 'r1', label: 'R1', test: (r) => /^1st Round$/.test(r) },
  { id: 'r2', label: 'R2', test: (r) => /^2nd Round$/.test(r) },
  { id: 'r3', label: 'R3', test: (r) => /^3rd Round$/.test(r) },
  { id: 'r4', label: 'R4', test: (r) => /^4th Round$/.test(r) },
  { id: 'qf', label: 'QF', test: (r) => /Quarterfinal/i.test(r) },
  { id: 'sf', label: 'SF', test: (r) => /Semifinal/i.test(r) },
  { id: 'f', label: 'F', test: (r) => /^The Final$/.test(r) || /^Final$/i.test(r) },
  { id: 'rr', label: 'Round robin', test: (r) => /Round Robin/i.test(r) },
];
const ROUND_EXACT_ORDER = ROUND_EXACT.map((x) => x.id);
const OPP_BAND_ORDER = OPP_BANDS.map((x) => x.id);

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function readCsv(file) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n').filter((l) => l.length);
  const header = lines[0].split(',');
  return lines.slice(1).map((line) => {
    // The archive writer quotes any field containing a comma (tournament names do).
    const cells = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    const row = {};
    header.forEach((h, i) => { row[h] = cells[i] === undefined ? '' : cells[i]; });
    return row;
  });
}

// ---------------------------------------------------------------------------
// Name join
// ---------------------------------------------------------------------------

/**
 * Both sides are initial+surname, just mirrored: we store "D. Schwartzman", the archive
 * stores "Schwartzman D.". Collapse each to `surname|initials` with ALL initials kept --
 * keying on the first initial alone silently merges distinct players (Aragone J./J.C.,
 * Galan D./D.E., Lu Y./Y.H.), the same class of bug as the middle-name drop that lost
 * Vallejo from career-splits.
 */
function stripAccents(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function normToken(s) {
  return stripAccents(s).toLowerCase().replace(/[^a-z]/g, '');
}

function isInitialToken(tok) {
  // "D." / "J-L." / "Pe." / "Dar." -- an initial group is short and dot-terminated.
  return /\.$/.test(tok) && stripAccents(tok).replace(/[^A-Za-z]/g, '').length <= 3;
}

/** Our side: "D. Schwartzman", "J-L. Struff", "Wu Tung-Lin" (no initial at all). */
function keyFromOurName(name) {
  const toks = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!toks.length) return null;
  const initialToks = [];
  let i = 0;
  while (i < toks.length && isInitialToken(toks[i])) initialToks.push(toks[i++]);
  let surnameToks = toks.slice(i);
  let initials = initialToks.map((t) => normToken(t)).join('');
  if (!surnameToks.length) return null;
  if (!initials && surnameToks.length > 1) {
    // "Wu Tung-Lin": no dotted initial, so the trailing given name supplies them.
    initials = surnameToks.slice(1).map((t) => t.split(/[-\s]/).map((p) => normToken(p)[0] || '').join('')).join('');
    surnameToks = surnameToks.slice(0, 1);
  }
  // Surname words are joined WITHOUT a space (TEN-263 §2c): normToken already deletes a
  // hyphen or apostrophe inside a word, so "Bautista-Agut" / "O'Connell" collapse to one
  // token, and the archive's "Bautista Agut R." / "O Connell C." must collapse the same
  // way or the two never meet. Measured: fixes 3 names (1,053 sides), moves no other.
  return { surname: surnameToks.map(normToken).join(''), initials };
}

/** Archive side: "Schwartzman D.", "Alvarez Valdes L.C.", "Struff J.L." */
function keyFromArchiveName(name) {
  const toks = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!toks.length) return null;
  const initialToks = [];
  while (toks.length && isInitialToken(toks[toks.length - 1])) initialToks.unshift(toks.pop());
  if (!toks.length) return null;
  return {
    surname: toks.map(normToken).join(''),
    initials: initialToks.map((t) => normToken(t)).join(''),
  };
}

/**
 * TEN-263 §2c — archive names the key functions above cannot join, checked by hand
 * against the source's own dates and ranks (research: ten263-work/research2/C.md).
 * ALIASES: archive name → our player key (the key must be in the caller's roster, or
 * the name stays unresolved). BLOCK: names the generic join attaches to the WRONG
 * player — they resolve to nobody.
 */
const ARCHIVE_NAME_ALIASES = {
  'Ramos-Vinolas A.': '1090',        // A. Ramos (Albert Ramos-Vinolas); we truncate the compound
  'Bautista R.': '2734',             // R. Bautista-Agut, pre-2016 archive spelling
  'Mpetshi G.': '9222',              // G. Mpetshi Perricard, archive truncates the compound
  'Barrios M.': '396',               // T. Barrios Vera (Marcelo Tomas): truncated + initial differs
  'Barrios Vera M.T.': '396',
  'Herbert P.H': '1748',             // P. Herbert, archive dropped the trailing dot
  'Meligeni Rodrigues F': '357',     // F. Meligeni Alves, other compound segment, no dot
  'Dedura-Palomero D.': '55858',     // D. Dedura, we truncate the compound
  'Struff J.L.': '2831',             // J-L. Struff: the archive's hyphen-less initials (founder ruling 2026-10-17, item 4)
  'O Connell C.': '421',             // C. O'Connell: the archive drops the apostrophe (founder ruling 2026-10-17, item 4)
  'Miguel L.': '67442',              // G. Miguel (Luis Augusto "Guto" Miguel): known by a later given name (Rio 2026, the archive's only row)
  // founder ruling 2026-10-17 (ruling 1): the spellings that left 103 career matches unjoined, each checked row by row
  // against the archive (odds-archive/*.csv) and the players' own career rows; a key only where a career row carries it
  'Moroni G.M.': '413',              // M. Moroni (Gian Marco): Pune + Barcelona 2022
  'Moroni G.': '413',                // M. Moroni: Gstaad 2019 (Filippo Moroni, the other "F. Moroni", plays from 2021)
  'Statham J.': '4105',              // R. Statham (José Rubin Statham): Auckland 2009-19, 8 rows
  'Madaras D.': '1860',              // N. Madaras (Nicolae Dragos Madaras): Sofia 2022, Bastad 2023
  'Aragone JC': '2924',              // J. Aragone (JC Aragone): Antalya 2019
  'Aragone J.C.': '2924',            // J. Aragone: Delray Beach 2021
  'Monteiro J.': '1074',             // T. Monteiro: Winston-Salem 2019 (the archive's only "Monteiro J." row)
  'Wu T.L.': '1062',                 // Wu Tung-Lin: Winston-Salem 2021 … Indian Wells 2023, 6 rows
  // oddspapi (bet365-history) spellings — players known by a LATER given name; exact
  // strings, and no Tennis-Data name carries a comma, so they cannot collide.
  'Barrios Vera, Marcelo Tomas': '396', // T. Barrios Vera
  'Vallejo, Adolfo Daniel': '9217',     // D. Vallejo
  'Miguel, Luis Guto': '67442',         // G. Miguel
  // founder 2026-11-07 ("try to find prices for all matches"): Tennis Explorer's spellings of five players whose lower-level
  // prices sat unjoined (144 matches). Each checked against the api-tennis key Tennis Explorer's own rows carry for that
  // spelling (te-odds/*.json, 7 Nov): every row one key, except one 2023 Davis Cup tie (Denmark v Brazil) filed under a
  // second key of the same E. Moller.
  'Yunchaokete B.': '796',           // Y. Bu (Bu Yunchaokete): TE files him given name first, 45 rows, all key 796
  'Moeller E.': '39675',             // E. Moller (Elmer Moller): TE's "oe" spelling, 125 rows key 39675 (+1, above)
  'Barranco C.J.': '1877',           // J. Barranco Cosano (Javier Barranco Cosano): TE truncates the compound, 110 rows
  'Hsu Yu H.': '867',                // Y. H. Hsu (Hsu Yu-Hsiou): TE's other order, 71 rows, all key 867
  'Lee G.C.': '10845',               // G. Campana Lee (Gonzalo Campana Lee): TE keeps the last word only, 34 rows
};
// Our spelling of an aliased player who has no profile (the page's price join keys an alias by name, founder brief
// 2026-10-15 item 2): the api-tennis fixture spelling his matches carry. Profiles win where they exist.
const ARCHIVE_ALIAS_NAMES = {
  '67442': 'G. Miguel',
  '796': 'Y. Bu', '39675': 'E. Moller', '1877': 'J. Barranco Cosano', '867': 'Y. H. Hsu', '10845': 'G. Campana Lee',   // 2026-11-07
  '396': 'T. Barrios Vera',   // 2026-12-15 scan: the live build's alias table lacked "Barrios M." (48 of his and his opponents' rows unpriced)
};
// The page join's spelling for an archive name whose player has no api-tennis key on record (his matches are only ever
// an opponent's rows, with no key) or whose fixtures spell him two ways (founder ruling 2026-10-17, ruling 1). Read by
// build-database-yield.js's name table ahead of the keyed table above; the keyed builders never read it.
const ARCHIVE_PAGE_SPELLINGS = {
  'Dolgopolov O.': 'A. Dolgopolov',               // Oleksandr / "Alexandr" Dolgopolov: 412 archive rows, 78 career rows unjoined
  'Zhang Ze': 'Z. Zhang',                         // Ze Zhang (2015-18; the keyed builders keep him blocked from Zhizhen)
  'Zhang Ze.': 'Z. Zhang',                        // Ze Zhang (2019)
  'Hernandez-Fernandez J': 'J. Hernandez-Fernandez', // Lyon 2018: the archive dropped the dot
  'Statham J.': 'R. Statham',                     // the career rows of 2008-21 spell him "R. Statham" ("J. R. Statham" from 2021)
  // keyed above too; listed so the page join's spelling never depends on whether he is in the eager profile file
  'Moroni G.M.': 'M. Moroni', 'Moroni G.': 'M. Moroni', 'Madaras D.': 'N. Madaras', 'Aragone JC': 'J. Aragone',
  'Aragone J.C.': 'J. Aragone', 'Wu T.L.': 'Wu Tung-Lin',
  'Mukund S.': 'M. Sasikumar',                    // Sasikumar Mukund (founder 2026-11-11: Pune 2020 v T. Daniel, 1.40 / 3.18, unjoined)
  'Ali Mutawa J.M.': 'J. Al-Mutawa',              // Doha 2013 R1 v Safwat (founder brief 2026-10-19 item 1: the only ATP main-draw name miss)
  // founder ruling 2026-10-18 ("spellings: approved"): the archive names behind the Market edge rows that met no career
  // row (599 of 43,979, probe r27 on the live site, 18 Oct). Each value is the career rows' own spelling of that player,
  // read off the opponents' rows that the miss sat beside (same result, the event's dates); none carries a player key.
  'Del Potro J.M.': 'J. Martin del Potro',         // 119 of 121 misses
  'Londero J.I.': 'J. Ignacio Londero',            // 37 of 37
  'Chela J.I.': 'J. Ignacio Chela',                // 19 of 25
  'Ferrero J.C.': 'J. Carlos Ferrero',             // 19 of 22
  'Galan D.E.': 'D. Elahi Galan', 'Galan D.': 'D. Elahi Galan',   // 17 of 18, 2 of 2
  'Cerundolo J.M.': 'J. Manuel Cerundolo',         // 4 of 5
  'Varillas J.P.': 'J. Pablo Varillas', 'Varillas J. P.': 'J. Pablo Varillas',
  'Etcheverry T.': 'T. Martin Etcheverry',
  'Marin J.A.': 'J. Antonio Marin',
  'Zayid M.S.': 'M. Shannan Zayid', 'Zayed M. S.': 'M. Shanan Zayed',
  'Brzezicki J.P.': 'J. Pablo Brzezicki',
  'Hsu Y.': 'H. Hsu Yu',
  'Nam J.S.': 'S. Nam Ji',
  'Lopez-Jaen M.A.': 'M. Angel Lopez Jaen',
  'Sanchez De Luna J.': 'J. Antonio Sanchez-de Luna',
  'Tirante T.A.': 'T. Agustin Tirante',
  'Ramos A.': 'A. Ramos-Vinolas',
  'Bautista R.': 'R. Bautista Agut',
  'Meligeni Rodrigues F': 'F. Meligeni Alves',
  // the two pre-2010 same-day misses (founder 2026-10-18 item 5): Yeu-Tzuoo "Jimmy" Wang, 40 archive rows 2004-12, whom
  // the career rows call "J. Wang" (Gasquet, Roland Garros 2006 R128); "Stepanek M." = Radek Stepanek, the archive's only
  // 2 rows under that name, both Monte Carlo 2007 at rank 25 (Monfils R64, Ljubicic R32)
  'Wang Y.T.': 'J. Wang',
  'Stepanek M.': 'R. Stepanek',
};
const ARCHIVE_NAME_BLOCK = new Set([
  'Zhang Z.',    // Ze Zhang (2010-15, ranks 253-308) — would join Z. Zhang (Zhizhen, "Zhang Zh.")
  'Zhang Ze.',   // Ze Zhang (2019) — same
  'Daniel M.',   // Marcos Daniel (2010-11, rank ~88) — would join Daniel Milavsky
]);
/** { block: true } | { key } | null. Every archive resolver consults this first. */
function archiveOverride(archiveName) {
  const n = String(archiveName || '').trim();
  if (ARCHIVE_NAME_BLOCK.has(n)) return { block: true };
  if (Object.prototype.hasOwnProperty.call(ARCHIVE_NAME_ALIASES, n)) return { key: ARCHIVE_NAME_ALIASES[n] };
  return null;
}

const fullKey = (k) => (k ? `${k.surname}|${k.initials}` : null);

/**
 * When a profile name carries no dotted initial we cannot tell surname from given
 * name: "Wu Tung-Lin" is surname-first but "Juncheng Shang" is given-first, and the
 * heuristic in keyFromOurName has to pick one. That guess is what silently dropped
 * qualifying players (e.g. Shang: profile drifted "J. Shang" -> "Juncheng Shang", so
 * his key became "juncheng|s" and stopped matching the archive's "shang|j").
 *
 * The archive side is unambiguous -- it always writes "Surname Initials." -- so rather
 * than guess, we emit BOTH orderings for an un-dotted two-token name and let the
 * archive join on whichever surname is real. The extra key is registered on the
 * surname fallback index ONLY (never as the exact/primary key), and resolve()'s
 * single-candidate guard still blocks it from stealing a row from a real namesake.
 */
function ourCandidateKeys(name) {
  const primary = keyFromOurName(name);
  if (!primary) return [];
  const keys = [primary];
  const toks = String(name).trim().split(/\s+/).filter(Boolean);
  if (toks.length === 2 && !isInitialToken(toks[0]) && !isInitialToken(toks[1])) {
    // primary treated toks[0] as the surname; also try toks[1] as the surname.
    const alt = { surname: normToken(toks[1]), initials: normToken(toks[0])[0] || '' };
    if (alt.surname && alt.initials && (alt.surname !== primary.surname || alt.initials !== primary.initials)) {
      keys.push(alt);
    }
  }
  return keys;
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

const num = (v) => {
  const f = parseFloat(v);
  return Number.isFinite(f) ? f : null;
};

const round1 = (v) => (v === null ? null : Math.round(v * 10) / 10);

/** Two-way de-vig: strip the bookmaker margin so the two probabilities sum to 1 (power method, devig.js). */
const devig = require('./devig.js').fairChance;

// Founder ruling 2026-10-25 (round 2 item 1.3): two populations per bucket, decided by settlement.js. The win-rate
// figures (matches, wins, expected, vsMarket, ci95, z) count every match with an official winner (matchWinner: a
// retirement counts); the money figures (roi, roiBest, avgPrice, avgPriceBest) count the bets that stand (settleBet,
// Pinnacle rules: a retirement after the first set was completed). On a completed match both are the same row, so a
// bucket with no retirement is unchanged. `inWin` / `inBet` default to true (callers that pass neither are unchanged).
function emptyBucket() {
  return { matches: 0, wins: 0, expSum: 0, varSum: 0, bets: 0, profit: 0, profitBest: 0, priceSum: 0, priceBestSum: 0 };
}

function addToBucket(b, won, p, price, priceBest, inWin, inBet) {
  if (inWin !== false) {
    b.matches += 1;
    if (won) b.wins += 1;
    b.expSum += p;
    b.varSum += p * (1 - p);
  }
  if (inBet !== false) {
    b.bets += 1;
    b.profit += won ? price - 1 : -1;
    b.profitBest += won ? priceBest - 1 : -1;
    // Carried so the line-shopping block can quote a real price gap ("1.94 average vs 2.03
    // best") rather than only the ROI difference, which is unreadable without the prices.
    b.priceSum += price;
    b.priceBestSum += priceBest;
  }
}

function summarize(b, minMatches) {
  if (!b || b.matches < minMatches) return null;
  const n = b.matches, nb = b.bets;
  const actual = (b.wins / n) * 100;
  const expected = (b.expSum / n) * 100;
  const delta = actual - expected;
  // Standard error of the win-count under the market's own probabilities, in points.
  const se = (Math.sqrt(b.varSum) / n) * 100;
  return {
    matches: n,
    wins: b.wins,
    losses: n - b.wins,
    actualWinRate: round1(actual),
    expectedWinRate: round1(expected),
    vsMarket: round1(delta),
    // 95% interval on vsMarket. If it straddles zero the player is indistinguishable
    // from correctly priced, and the UI must say so rather than showing a bare number.
    ci95: [round1(delta - 1.96 * se), round1(delta + 1.96 * se)],
    z: se > 0 ? Math.round((delta / se) * 100) / 100 : null,
    // the money figures over the bets that stand (settlement.js settleBet); `bets` is their n
    bets: nb,
    roi: nb ? round1((b.profit / nb) * 100) : null,
    roiBest: nb ? round1((b.profitBest / nb) * 100) : null,
    avgPrice: nb ? Math.round((b.priceSum / nb) * 100) / 100 : null,
    avgPriceBest: nb ? Math.round((b.priceBestSum / nb) * 100) / 100 : null,
  };
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

/** The roster: player-profiles.json (the eager BOARD roster, empty off-season — the pipeline failed every run from
 *  3 Dec 2026 when the board emptied) plus every player who already has a shard, as build-market-edge.js does. */
function rosterProfiles(profilesPath, outDir) {
  const profiles = JSON.parse(fs.readFileSync(profilesPath, 'utf8')).players || {};
  if (fs.existsSync(outDir)) for (const f of fs.readdirSync(outDir)) {
    const m = /^(\d+)\.json$/.exec(f);
    if (!m || profiles[m[1]]) continue;
    try { const s = JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8')); if (s && s.name) profiles[m[1]] = { name: s.name }; } catch (e) { /* unreadable shard: rebuilt only if the board has him */ }
  }
  return profiles;
}

function main() {
  const args = process.argv.slice(2);
  const minIdx = args.indexOf('--min');
  const minMatches = minIdx >= 0 ? parseInt(args[minIdx + 1], 10) : MIN_MATCHES;
  const quiet = args.includes('--quiet');
  const log = (...a) => { if (!quiet) console.log(...a); };

  const profiles = rosterProfiles(PROFILES_PATH, OUT_DIR);

  // Our players, indexed by full key and by surname for the prefix fallback.
  const byFullKey = new Map();
  const bySurname = new Map();
  Object.entries(profiles).forEach(([key, p]) => {
    const cands = ourCandidateKeys(p.name);
    if (!cands.length) return;
    const primary = cands[0];
    const entry = { key, name: p.name, rank: parseInt(p.rank, 10) || null, k: primary };
    // Exact match keys on the primary interpretation only, so an ambiguous alternate
    // can never overwrite a real player's key.
    byFullKey.set(fullKey(primary), entry);
    // Every candidate (primary + any un-dotted alternate) joins the surname fallback,
    // each carrying its own key so resolve()'s initials guard sees the right initials.
    cands.forEach((ck) => {
      const e = ck === primary ? entry : { key, name: p.name, rank: entry.rank, k: ck };
      if (!bySurname.has(ck.surname)) bySurname.set(ck.surname, []);
      bySurname.get(ck.surname).push(e);
    });
  });

  // founder ruling 2026-10-18 (the Martín mix-up): one identity gate on every Tennis-Data name join (td-identity.js)
  const idGate = require('./td-identity.js').buildIdentityGate(ROOT, new Map(Object.entries(profiles).map(([k, p]) => [k, p && p.name])));
  log(idGate ? 'identity gate: career-history store loaded' : 'SKIP identity gate: no career-history store (names joined as before)');
  // Founder ruling 2026-10-25 (the step is fail-closed now): a CI run with no career-history store is not an error — the
  // names join as before, exactly as build-market-edge.js does — but it is said where it is seen (an Actions annotation).
  if (!idGate && process.env.GITHUB_ACTIONS) console.log('::warning title=odds-performance::no career-history store — the identity gate is off this run (names joined without it)');

  const master = JSON.parse(fs.readFileSync(MASTER_PATH, 'utf8'));
  const MC = {}; ((master.meta && master.meta.cols) || []).forEach((c, i) => { MC[c] = i; });
  if (MC.pw == null || !Array.isArray(master.rows)) throw new Error(`${MASTER_PATH}: not a master file`);

  const buckets = new Map(); // our player key -> { all, surface{}, role{}, season{} }
  const ambiguous = new Map();
  const stats = { rows: 0, priced: 0, incomplete: 0, impossible: 0, matchedSides: 0 };

  const byKey = new Map();
  byFullKey.forEach((e) => byKey.set(String(e.key), e));
  function resolve(archiveName) {
    const ov = archiveOverride(archiveName);
    if (ov) return ov.block ? null : (byKey.get(String(ov.key)) || null);
    const k = keyFromArchiveName(archiveName);
    if (!k) return null;
    const exact = byFullKey.get(fullKey(k));
    if (exact) return exact;
    // One side may record fewer initials than the other ("Struff J." vs "Struff J.L.").
    // Accept a prefix match only when exactly one of our players can possibly be meant --
    // otherwise we would be guessing between two real people.
    const candidates = (bySurname.get(k.surname) || []).filter((c) => {
      const a = c.k.initials;
      const b = k.initials;
      return a && b && (a.startsWith(b) || b.startsWith(a));
    });
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) ambiguous.set(archiveName, candidates.map((c) => c.name));
    return null;
  }

  function bucketsFor(playerKey) {
    if (!buckets.has(playerKey)) {
      buckets.set(playerKey, {
        all: emptyBucket(), surface: {}, role: {}, season: {},
        level: {}, oppRank: {}, favBand: {}, dogBand: {}, round: {},
        // The rolling window needs the tail of his career in date order, which is only
        // knowable once every season file has been read -- so keep the sides and slice
        // them after the pass rather than accumulating a bucket during it.
        sides: [],
      });
    }
    return buckets.get(playerKey);
  }

  // archiveLatest is still reported so the UI can say how stale the mirror is -- the
  // form window no longer depends on it, because it is a match count now, not a date.
  // archiveLatest = the master's latest match (team events are not this card's: they stay out, as in the Database)
  let archiveLatest = '';
  // founder 2026-11-11: the join-only ATP main-draw TE prices (flag j) are no performance row either
  const masterRows = master.rows.filter((m) => !/[tlj]/.test(String(m[MC.flags] || ''))).map((m) => ({
    date: m[MC.date], tournament: m[MC.tournament], series: m[MC.series], surface: m[MC.surface], round: m[MC.round],
    winner: m[MC.winner], loser: m[MC.loser], comment: m[MC.comment], set: m[MC.set], fs: MC.fs != null ? m[MC.fs] : '', wrank: MC.wrank != null ? m[MC.wrank] : '', lrank: MC.lrank != null ? m[MC.lrank] : '',
    // the match's ONE price pair (winner first): both the "average" and the "best" slots read it — no cross-book figure
    avgw: m[MC.pw], avgl: m[MC.pl], maxw: m[MC.pw], maxl: m[MC.pl] }));
  masterRows.forEach((r) => { if (r.date && r.date > archiveLatest) archiveLatest = r.date; });
  const bySeason = new Map();
  masterRows.forEach((r) => { const y = String(r.date).slice(0, 4); if (!bySeason.has(y)) bySeason.set(y, []); bySeason.get(y).push(r); });
  const seasons = [...bySeason.keys()].sort();

  seasons.forEach((season) => {
    bySeason.get(season).forEach((row) => {
      stats.rows += 1;
      // Founder ruling 2026-10-25 (round 2 item 1.3) — settlement.js, never re-derived here. A Database row (set 'db') is a
      // played result (Completed, or a non-result its sources show played out). Win-rate figures: matchWinner (a
      // retirement counts on the official result). Money figures and the per-match sides (P&L, curve, recent form):
      // settleBet (Pinnacle rules). The master carries each retirement's first set (fs, the shared lookup).
      const cm = row.set === 'db' ? 'Completed' : row.comment;
      const inWin = Settlement.matchWinner({ comment: cm, winnerSide: 'w' }) != null;
      const inBet = Settlement.betCounts({ comment: cm, fs: row.fs });
      if (!inWin && !inBet) { stats.incomplete += 1; return; }
      if (Settlement.kindOf(cm) === 'retired') { stats.retired = (stats.retired || 0) + 1; if (inBet) stats.retiredStands = (stats.retiredStands || 0) + 1; }

      const aw = num(row.avgw);
      const al = num(row.avgl);
      if (!aw || !al) return;
      stats.priced += 1;

      const pWin = devig(aw, al);
      const pLose = devig(al, aw);
      if (pWin === null || pLose === null) return;

      const bestW = num(row.maxw) || aw;
      const bestL = num(row.maxl) || al;

      // The source carries a handful of corrupt prices, and they are not harmless: one
      // row has Opelka beating Isner at 161.0 with a best price of 1.68, and that single
      // cell supplied +70 of his +74.4% career ROI -- the highest figure on the whole
      // feature was a typo. The tell is internal contradiction: the best price across
      // books can never be SHORTER than the average across the same books. 32 sides in
      // 55,545 fail it. Drop them rather than clamping, because when the two disagree
      // this badly there is no way to know which of the pair is the sound one.
      if (bestW < aw || bestL < al) { stats.impossible += 1; return; }

      const surface = SURFACES.includes(row.surface) ? row.surface : null;
      const level = LEVEL_ALIASES[row.series] || null;
      const stage = (ROUND_STAGES.find((x) => x.test(String(row.round || ''))) || {}).id || null;
      const roundExact = (ROUND_EXACT.find((x) => x.test(String(row.round || ''))) || {}).id || null;
      const wr = num(row.wrank);
      const lr = num(row.lrank);

      [
        { name: row.winner, won: true, p: pWin, price: aw, best: bestW, fav: aw < al, oppRank: lr, oppPrice: al, oppP: pLose },
        { name: row.loser, won: false, p: pLose, price: al, best: bestL, fav: al < aw, oppRank: wr, oppPrice: aw, oppP: pWin },
      ].forEach((side) => {
        const hit0 = resolve(side.name);
        const player = hit0 && idGate && !idGate.allow(hit0.key, side.name, row.date, side.name === row.winner ? row.loser : row.winner) ? null : hit0;
        if (!player) return;
        stats.matchedSides += 1;
        const b = bucketsFor(player.key);
        const add = (bucket) => addToBucket(bucket, side.won, side.p, side.price, side.best, inWin, inBet);
        const into = (group, k) => { if (k == null) return; group[k] = group[k] || emptyBucket(); add(group[k]); };
        add(b.all);
        into(b.surface, surface);
        into(b.role, side.fav ? 'favourite' : 'underdog');
        into(b.season, season);
        into(b.level, level);
        into(b.round, stage);
        // An opponent with no recorded rank is unranked/qualifier-era, not "outside 100" --
        // folding those in would flatter the weakest band, so they are dropped instead.
        into(b.oppRank, side.oppRank ? (OPP_BANDS.find((x) => x.test(side.oppRank)) || {}).id : null);
        // Reliability is only defined on the side of the market he was actually on.
        if (side.fav) into(b.favBand, (FAV_BANDS.find((x) => x.test(side.price)) || {}).id);
        else into(b.dogBand, (DOG_BANDS.find((x) => x.test(side.price)) || {}).id);
        // Carries round and level as well as the aggregate inputs: the profile lets the
        // reader pick their own match window, and every split shown has to be recomputable
        // inside it, so a side has to be self-describing rather than pre-bucketed.
        // Founder 2026-10-25: the sides are the BETS (settleBet) — the page sums their P&L and curve from them.
        if (inBet) b.sides.push({
          date: row.date, won: side.won, p: side.p, price: side.price, best: side.best,
          fav: side.fav, surface, round: roundExact, level,
          oppBand: side.oppRank ? (OPP_BANDS.find((x) => x.test(side.oppRank)) || {}).id : null,
          // Opponent's own de-vigged closing price + implied prob, from the SAME CSV row
          // (the pair is read together above). Fading = backing the opponent at THIS price;
          // it is not -1x the back figure, so it cannot be derived client-side without it.
          oppPrice: side.oppPrice, oppP: side.oppP,
        });
      });
    });
  });

  // Emit shards.
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const coverage = [];
  const index = {};
  let shipped = 0;

  buckets.forEach((b, playerKey) => {
    const profile = profiles[playerKey];
    const overall = summarize(b.all, minMatches);
    coverage.push({ key: playerKey, name: profile && profile.name, rank: parseInt(profile && profile.rank, 10) || null, matches: b.all.matches });
    if (!overall) return; // below the gate -- no shard, so the UI has nothing to render

    // Sub-splits need a sample too, but a smaller one; a surface with 8 matches is still
    // worth showing next to a 200-match overall, so long as its own interval is shown.
    const subMin = Math.max(10, Math.round(minMatches / 3));
    const bySurface = {};
    Object.entries(b.surface).forEach(([s, v]) => { const r = summarize(v, subMin); if (r) bySurface[s] = r; });
    const byRole = {};
    Object.entries(b.role).forEach(([r, v]) => { const s = summarize(v, subMin); if (s) byRole[r] = s; });
    const bySeason = {};
    Object.entries(b.season).forEach(([y, v]) => { const s = summarize(v, subMin); if (s) bySeason[y] = s; });

    // v2 splits. Each is gated on its own sample, so a player who has never played a
    // Tour Final simply has no Tour Finals row -- the UI renders what is there.
    const summarizeGroup = (group, order) => {
      const out = {};
      const keys = order ? order.filter((k) => group[k]) : Object.keys(group);
      keys.forEach((k) => { const s = summarize(group[k], subMin); if (s) out[k] = s; });
      return out;
    };
    const byLevel = summarizeGroup(b.level, LEVEL_ORDER);
    const byRound = summarizeGroup(b.round, ROUND_STAGES.map((x) => x.id));
    const byOppRank = summarizeGroup(b.oppRank, OPP_BANDS.map((x) => x.id));
    const favReliability = summarizeGroup(b.favBand, FAV_BANDS.map((x) => x.id));
    const dogReliability = summarizeGroup(b.dogBand, DOG_BANDS.map((x) => x.id));

    // Current form = his last RECENT_MATCHES priced matches. Sorted here because season
    // files are read in order but are not guaranteed to be sorted within a file.
    const ordered = b.sides.slice().sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
    const tail = ordered.slice(-RECENT_MATCHES);
    const recentBucket = emptyBucket();
    const recentSurface = {};
    const recentRole = {};
    tail.forEach((s) => {
      addToBucket(recentBucket, s.won, s.p, s.price, s.best);
      const push = (group, k) => {
        if (k == null) return;
        group[k] = group[k] || emptyBucket();
        addToBucket(group[k], s.won, s.p, s.price, s.best);
      };
      push(recentSurface, s.surface);
      push(recentRole, s.fav ? 'favourite' : 'underdog');
    });
    // Still gated: a player who only ever had 31 priced matches has a "last 40" that is
    // really his whole career, and labelling that "current form" would be a lie.
    const recent = tail.length >= RECENT_MATCHES ? summarize(recentBucket, subMin) : null;
    const recentBySurface = recent ? summarizeGroup(recentSurface, SURFACES) : {};
    const recentByRole = recent ? summarizeGroup(recentRole, ['underdog', 'favourite']) : {};
    const recentSpan = recent && tail.length ? { from: tail[0].date, to: tail[tail.length - 1].date } : null;

    // Per-match rows, chronological. The pre-aggregated blocks above stay as they are --
    // they still drive the career view and the index -- but a reader-defined window can
    // only be honoured by recomputing, so the raw sides ship too. Encoded as arrays
    // against the legends below rather than objects: on the widest player that is 24KB
    // instead of 71KB, and the shard is lazy-loaded per player either way.
    const sideSurfaces = SURFACES;
    const sideRow = (s) => [
      s.date,
      s.won ? 1 : 0,
      // 6dp, not 4: at 4dp the recomputed career aggregate drifts 0.1pt off the
      // pre-aggregated block on 6 of 164 players, and the two have to agree exactly --
      // the career view is the same number by either route.
      Math.round(s.p * 1e6) / 1e6,
      s.price,
      s.best,
      s.fav ? 1 : 0,
      sideSurfaces.indexOf(s.surface),
      s.round ? ROUND_EXACT_ORDER.indexOf(s.round) : -1,
      s.level ? LEVEL_ORDER.indexOf(s.level) : -1,
      s.oppBand ? OPP_BAND_ORDER.indexOf(s.oppBand) : -1,
      // Fade side: opponent implied prob (6dp, same basis as p) + opponent closing price.
      Math.round(s.oppP * 1e6) / 1e6,
      s.oppPrice,
    ];

    const shard = {
      version: ODDS_PERF_SCHEMA_VERSION,
      key: playerKey,
      name: profile && profile.name,
      source: 'tennis-data.co.uk closing prices, mirrored to odds-archive/',
      priceBasis: 'average closing price across books, de-vigged',
      note: 'No opening prices exist in this source, so this is performance against the closing market, not closing line value.',
      minMatches,
      overall,
      bySurface,
      byRole,
      bySeason,
      byLevel,
      byRound,
      byOppRank,
      favReliability,
      dogReliability,
      recent,
      recentBySurface,
      recentByRole,
      recentWindow: recent ? { matches: RECENT_MATCHES, from: recentSpan.from, to: recentSpan.to } : null,
      sidesLegend: {
        fields: ['date', 'won', 'p', 'price', 'best', 'fav', 'surface', 'round', 'level', 'oppBand', 'oppP', 'oppPrice'],
        surfaces: sideSurfaces,
        rounds: ROUND_EXACT.map((x) => ({ id: x.id, label: x.label })),
        levels: LEVEL_ORDER,
        oppBands: OPP_BANDS.map((x) => ({ id: x.id, label: x.label })),
      },
      sides: ordered.map(sideRow),
    };
    shard.identityHidden = idGate && idGate.hidden ? idGate.hidden(playerKey) : 0;   // rows dashed: identity unverified (gate rule 4)
    fs.writeFileSync(path.join(OUT_DIR, `${playerKey}.json`), JSON.stringify(shard));
    index[playerKey] = { matches: overall.matches, vsMarket: overall.vsMarket, roi: overall.roi };
    shipped += 1;
  });

  // A profile roster that yields no shard at all is a broken input (no master rows joined, an empty roster), never a real
  // answer: publishing an empty index would hide the block for every player. Fail loudly instead (fail-closed step).
  if (!shipped) throw new Error(`odds-performance: 0 shards written (${stats.rows} master rows, ${stats.matchedSides} player-sides joined, ` +
    `${Object.keys(profiles).length} profiled players) — refusing to publish an empty index`);
  fs.writeFileSync(INDEX_PATH, JSON.stringify({
    identityGate: idGate ? idGate.stats : null,
    version: ODDS_PERF_SCHEMA_VERSION,
    builtAt: new Date().toISOString(),
    minMatches,
    seasons: seasons.map((f) => f.slice(0, 4)),
    archiveLatest,
    recentWindow: { matches: RECENT_MATCHES },
    players: index,
  }));

  // Report -- coverage by rank band is the number that decides whether this feature is
  // worth showing at all, so it gets printed every run rather than hidden behind a flag.
  const bands = [[1, 50], [51, 100], [101, 150], [151, 250], [251, 9999]];
  const ranked = Object.entries(profiles).map(([key, p]) => ({
    key, rank: parseInt(p.rank, 10) || null, matches: (buckets.get(key) || { all: { matches: 0 } }).all.matches,
  })).filter((r) => r.rank);

  log(`\nParsed ${stats.rows} archive rows across ${seasons.length} seasons`);
  log(`  ${stats.retired || 0} retirements (settlement.js: all in the win rates, ${stats.retiredStands || 0} in the money figures), ${stats.incomplete} other non-results excluded, ${stats.impossible} dropped for best<avg price, ${stats.priced} priced, ${stats.matchedSides} player-sides joined`);
  log(`\nShards written: ${shipped} of ${Object.keys(profiles).length} profiled players (gate: >=${minMatches} priced matches)`);
  log('\nCoverage by rank band:');
  bands.forEach(([lo, hi]) => {
    const inBand = ranked.filter((r) => r.rank >= lo && r.rank <= hi);
    if (!inBand.length) return;
    const passing = inBand.filter((r) => r.matches >= minMatches).length;
    const med = inBand.map((r) => r.matches).sort((a, b) => a - b)[Math.floor(inBand.length / 2)];
    log(`  rank ${String(lo).padStart(3)}-${hi === 9999 ? '+  ' : String(hi).padStart(3)}: ${String(passing).padStart(3)}/${String(inBand.length).padEnd(3)} pass gate (${(100 * passing / inBand.length).toFixed(1)}%), median ${med} matches`);
  });
  if (ambiguous.size) {
    log(`\n${ambiguous.size} archive name(s) left unjoined as ambiguous (two of our players could be meant):`);
    Array.from(ambiguous.entries()).slice(0, 10).forEach(([n, c]) => log(`  ${n} -> ${c.join(' / ')}`));
  }
  return 0;
}

// readCsv/ourCandidateKeys/fullKey are exported so build-market-edge.js can join on the
// SAME name logic rather than a second copy of it. A duplicated joiner is exactly the
// drift that lost Vallejo and Shang from career-splits; one implementation, two callers.
module.exports = {
  rosterProfiles,
  keyFromOurName, keyFromArchiveName, devig, summarize,
  readCsv, ourCandidateKeys, fullKey, LEVEL_ALIASES, ARCHIVE_PAGE_SPELLINGS,
  archiveOverride, ARCHIVE_NAME_ALIASES, ARCHIVE_NAME_BLOCK, ARCHIVE_ALIAS_NAMES,
};

// Founder ruling 2026-10-25: run AFTER module.exports. td-identity.js (the identity gate main() loads) requires this module
// back for its name helpers; with main() above the exports, a script run handed it the half-built {} and every pipeline
// run since the gate landed died here ("ourCandidateKeys is not a function") — the step was best-effort, so the Profile
// market shards silently stayed at their 7 Aug floor. Exports first, then main: the cycle sees the finished module.
if (require.main === module) process.exit(main());
