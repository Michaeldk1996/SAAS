#!/usr/bin/env node
/*
 * build-tournament-market.js  (TEN-8 — Tournaments Overview §4/§5)
 * ---------------------------------------------------------------------------
 * Per-tournament market performance, computed from settled results-and-prices.
 *
 * Source: database-yield.json — the Database page's own rows (build-database-yield.js
 * from odds-archive/*.csv: Pinnacle closing, else Bet365 closing, per match; 2010+;
 * walkovers, exact ties and >1.15-overround markets excluded). Grouped BY TOURNAMENT here.
 * See the founder ruling in main().
 *
 * Retirements (founder ruling 2026-10-25, round 2 item 1.3 — settlement.js, two rules, never re-derived here):
 *   - the ROI figures (roiFav / roiDog, and their n) read the Database's FIGURE rows: `rows` + the retRows
 *     Settlement.settleBet lets stand (Pinnacle rules: after the first set was completed) — the same rows the Database
 *     panel shows, so card = panel still holds;
 *   - Favourite reliability (favRel, its n = nRel) reads `rows` + every retRow Settlement.matchWinner gives a winner
 *     (the official ATP result: every retirement counts; walkovers never reach the store).
 *
 * For every completed match we take the favourite = the shorter closing price:
 *   - ROI backing favourites  flat 1u on the favourite every match, at its
 *                             closing price. yield = mean((won?price:0) - 1).
 *   - ROI backing underdogs   flat 1u on the underdog, same maths.
 *   - Favourite reliability   share of matches the favourite won.
 * The tour baseline is the same three figures pooled over EVERY archive match,
 * so the dashboard's interpretation lines compare against a real tour-wide
 * number, never an authored one.
 *
 * Tournaments below minMatches (or ones we cannot join to an archive name with
 * confidence — Canada alternates Montreal/Toronto under one sponsor string, the
 * ATP Finals venue moves) are omitted, so the dashboard em-dashes them.
 *
 * Emits tournament-market.json. No network calls; safe to run in CI.
 */
const fs = require('fs');
const path = require('path');
const Settlement = require('./settlement.js');   // founder 2026-10-25: the two retirement rules, one module

const ROOT = __dirname;
const OUT = path.join(ROOT, 'tournament-market.json');
const MIN_MATCHES = 20;   // owner 2026-12-13 (was 30): a first edition (27 matches in a 28-player draw) shows its figures; the page marks < 30 "small sample"

// Dashboard tournament name -> every archive `tournament` string it has shipped
// under (sponsor names change season to season). Only high-confidence joins are
// listed; anything not here em-dashes. Montreal/Toronto and Turin (ATP Finals)
// share archive strings with other venues, so those strings are pooled by a ROW FILTER (ROW_SPLIT).
// FOUNDER RULING TEN-401 (2026-10-08, card c572b773 "canada = split by year"): the Canadian Masters alternates
// cities and the archive names it by sponsor, the ATP Finals moved London → Turin in 2021. Men's Canada: Toronto in
// even years / Montreal in odd years to 2019, swapped from 2021 (2021 Toronto … 2025 Toronto, 2026 Montreal — matches
// player-profiles.json). Not held (2020 cancelled) simply has no rows.
// Review fix (TEN-401): the archive files Hamburg's July clay editions 2021–24 under "European Open", Antwerp's
// October name — so "European Open" splits by SURFACE + MONTH (founder TEN-401 follow-up): clay in July = Hamburg,
// hard in October = Antwerp (Antwerp is indoor hard; the archive's surface field reads 'Hard').
// ROW_SPLIT[event][archive string] = { year?: y => bool, surface?: 'Hard' | 'Clay' | 'Grass', month?: m => bool }. A filtered string never
// counts unfiltered; the event emits archiveFilter (pooled years + surfaces per string) so the panel can lock the same rows.
const CANADA = { montreal: y => (y <= 2019 ? y % 2 === 1 : y % 2 === 0), toronto: y => (y <= 2019 ? y % 2 === 0 : y % 2 === 1) };
const ROW_SPLIT = {
  'Montreal': { 'Rogers Masters': { year: CANADA.montreal }, 'Canadian Open': { year: CANADA.montreal } },
  'Toronto': { 'Rogers Masters': { year: CANADA.toronto }, 'Canadian Open': { year: CANADA.toronto } },
  'Turin': { 'Masters Cup': { year: y => y >= 2021 } },
  'Hamburg': { 'European Open': { surface: 'Clay', month: m => m === 7 } },
  'Antwerp': { 'European Open': { surface: 'Hard', month: m => m === 10, year: y => y <= 2024 } },
  // Round 2 item 1.1 (founder 2026-10-25): the European Open moved Antwerp → Brussels in 2025 and Tennis-Data kept the
  // name. Brussels takes the name for its OWN rows (2025+) — a name/price join, NOT a lineage merge: no Antwerp year
  // feeds Brussels, and Brussels' rows no longer count for Antwerp.
  'Brussels': { 'European Open': { surface: 'Hard', month: m => m === 10, year: y => y >= 2025 } },
};
const ALIAS = {
  'Montreal': ['Rogers Masters', 'Canadian Open'],
  'Toronto': ['Rogers Masters', 'Canadian Open'],
  'Turin': ['Masters Cup'],
  'Australian Open': ['Australian Open'],
  'French Open': ['French Open'], 'Roland Garros': ['French Open'],
  'Wimbledon': ['Wimbledon'],
  'US Open': ['US Open'],
  'Indian Wells': ['BNP Paribas Open', 'Pacific Life Open'],
  'Miami': ['Sony Ericsson Open', 'Miami Open', 'NASDAQ-100 Open'],
  'Monte Carlo': ['Monte Carlo Masters'],
  'Madrid': ['Mutua Madrid Open', 'Madrid Masters', 'Mutua Madrileña Madrid Open'],
  'Rome': ["Internazionali BNL d'Italia", 'Telecom Italia Masters Roma', "Campionati Internazional d'Italia"],
  'Cincinnati': ['Western & Southern Financial Group Masters'],
  'Shanghai': ['Shanghai Masters'],
  'Paris': ['BNP Paribas Masters'],
  'Dubai': ['Dubai Tennis Championships', 'Dubai Championships', "Dubai Duty Free Men's Open"],
  'Doha': ['Qatar Exxon Mobil Open'],
  'Rotterdam': ['ABN AMRO World Tennis Tournament'],
  'Acapulco': ['Abierto Mexicano', 'Abierto Mexicano Mifel'],
  'Barcelona': ['Barcelona Open', 'Open Banco Sabadell', 'Open Sabadell Atlántico 2008', 'Open Seat Godo'],
  'Halle': ['Gerry Weber Open', 'Halle Open'],
  'London': ["Queen's Club Championships", 'AEGON Championships', 'Stella Artois'],
  'Washington': ['Citi Open', 'Legg Mason Classic'],
  'Winston-Salem': ['Winston-Salem Open at Wake Forest University'],
  'Vienna': ['Erste Bank Open', 'BA-CA Tennis Trophy', 'CA Tennis Trophy', 'Vienna Open'],
  'Basel': ['Swiss Indoors', 'Davidoff Swiss Indoors'],
  'Beijing': ['China Open'],
  'Tokyo': ['Rakuten Japan Open Tennis Championships', 'Japan Open', 'AIG Japan Open Tennis Championships', 'Japan Open Tennis Championships'],
  'Hamburg': ['Hamburg TMS', 'German Open Tennis Championships', 'German Tennis Championships', 'International German Open', 'Hamburg Open', 'bet-at-home Open', 'European Open'],
  'Stuttgart': ['Mercedes Cup', 'Mercedes-Benz Cup', 'Stuttgart Open'],
  'Estoril': ['Estoril Open', 'Millennium Estoril Open', 'Millenium Estoril Open', 'Portugal Open'],
  'Marseille': ['Open 13'],
  'Montpellier': ['Open Sud de France'],
  'Metz': ['Open de Moselle'],
  'Stockholm': ['Stockholm Open', 'Nordic Open'],   // BNP Paribas Nordic Open = Stockholm 2023–25 (same venue)
  'Gstaad': ['Suisse Open Gstaad', 'Allianz Suisse Open', 'Crédit Agricole Suisse Open Gstaad'],
  'Munich': ['BMW Open'],
  'Bastad': ['SkiStar Swedish Open', 'Catella Swedish Open', 'Nordea Open', 'Swedish Open', 'Synsam Swedish Open'],
  'Marrakech': ['Grand Prix Hassan II'],
  'Houston': ["U.S. Men's Clay Court Championships", "U.S.Men's Clay Court Championships"],
  'Newport': ['Hall of Fame Championships'],
  'Eastbourne': ['AEGON International', 'Eastbourne International'],
  'Hertogenbosch': ['Ricoh Open', 'Ordina Open', 'Topshelf Open', 'Unicef Open', 'Rosmalen Grass Court Championships'],
  'Auckland': ['Heineken Open', 'ASB Classic'],
  'Brisbane': ['Brisbane International'],
  'Chengdu': ['Chengdu Open'],
  'Geneva': ['Geneva Open'],
  'Cordoba': ['Cordoba Open'],
  'Rio de Janeiro': ['Rio Open'],
  'Buenos Aires': ['Argentina Open', 'Copa Claro', 'Copa Telmex', 'Movistar Open'],
  'Santiago': ['Chile Open', 'VTR Open', 'Royal Guard Open Chile', 'Bellsouth Open'],
  'Umag': ['Croatia Open', 'Studena Croatia Open', 'ATP Vegeta Croatia Open', 'Konzum Croatia Open'],
  'Kitzbuhel': ['Generali Open', 'Austrian Open'],
  'Delray Beach': ['Delray Beach Open', 'International Championships'],
  'Adelaide': ['Adelaide International', 'Adelaide International 1', 'Adelaide International 2'],
  'Bucharest': ['Open Romania', 'BRD Nastase Tiriac Trophy', 'Tiriac Open'],
  'Lyon': ['Lyon Open', 'Open de Nice Côte d’Azur'],
  'Antwerp': ['European Open'],
  'Brussels': ['European Open'],   // its own 2025+ rows only (ROW_SPLIT)
  'Lyon (France)': ['Lyon (France)'],   // Lyon October 2026, a new event: its own Database rows, no Tennis-Data past
  'Dallas': ['Dallas Open'],
  'Los Cabos': ['Los Cabos Open'],
  'Almaty': ['Almaty Open'],
  'Mallorca': ['Mallorca Championships'],
  'Hong Kong': ['Hong Kong Tennis Open'],
  'Hangzhou': ['Hangzhou Open'],
};

// TEN-401 Data 1: the old archive path (parseCsv + contrib/agg over tennis-data avgw/avgl, the cross-book average
// price) is deleted. It had been dead since the 2026-09-20 ruling below and was a second, drifting definition of
// "ROI backing favourites". The ONE definition is aggRows() over database-yield.json rows — Pinnacle closing, else
// Bet365 closing, per match (database-yield meta.priceRule) — so a card equals the Database → Tournament All row.

function main() {
  // FOUNDER RULING 2026-09-20 — "so card and panel agree".
  //
  // The ROI cards link straight into the Database panel for the same event.
  // They used to be two different measurements of it, and on Hamburg they
  // disagreed IN SIGN: card -10.5%, panel +0.71%, one click apart.
  //
  // Two causes, both measured from the CSVs:
  //   1. the WINDOW  - this builder read every season from 2004; the panel's
  //                    store starts at 2010 (founder ruling 2026-09-04: the
  //                    2004-08 game is "a materially different sport").
  //                    Worth 2.4pp of Hamburg's 11.2pp gap.
  //   2. the PRICE   - this builder averaged across books on Completed rows;
  //                    the panel reads Pinnacle (Bet365 from 2026), includes
  //                    Retired, and drops exact ties and >1.15-overround
  //                    markets. Worth the other 8.8pp.
  //
  // Aligning the window alone left the sign flip intact. Rather than duplicate
  // the panel's four exclusion rules here - duplicated rules drift, and this
  // whole defect IS two copies drifting - the cards are now computed FROM THE
  // PANEL'S OWN ROWS. Same store, same prices, same exclusions. The card and
  // the panel now agree by construction rather than by coincidence, and I do
  // not have to keep two rule sets in step by hand.
  const YIELD = path.join(ROOT, 'database-yield.json');
  if (!fs.existsSync(YIELD)) {
    throw new Error(`${YIELD} is missing - the ROI cards are derived from it, and inventing a population is what these rulings exist to stop.`);
  }
  const Y = JSON.parse(fs.readFileSync(YIELD, 'utf8'));
  const meta = Y.meta || {};
  const names = meta.tournaments;
  if (!Array.isArray(Y.rows) || !Y.rows.length) throw new Error('database-yield.json carries no rows.');
  if (!Array.isArray(names) || !names.length) throw new Error('database-yield.json carries no meta.tournaments.');
  // Each store row tagged with the two settlement verdicts (settlement.js): bet = in the ROI figures, win = in favRel.
  // A Database row is a played result (Completed, or a non-result its sources show played out) — in both. A retRow
  // carries its comment and first set; a store without them cannot be settled, so it fails rather than guess.
  const ret = Y.retRows || [], retC = Y.retComment, retF = Y.retFs;
  if (ret.length && (!Array.isArray(retC) || !Array.isArray(retF) || retC.length !== ret.length || retF.length !== ret.length)) {
    throw new Error('database-yield.json retRows carry no retComment / retFs (or out of step) - settlement.js cannot settle them.');
  }
  const rows = Y.rows.map(r => ({ r, bet: true, win: true })).concat(ret.map((r, i) => ({ r,
    bet: Settlement.betCounts({ comment: retC[i], fs: retF[i] }),
    win: Settlement.matchWinner({ comment: retC[i], winnerSide: r[7] ? 'fav' : 'dog' }) != null })))
    .filter(x => x.bet || x.win);

  // row = [date, level, surface, round, tournamentIdx, favPrice, dogPrice, favWon, book]
  const R_SURF = 2, R_TOURN = 4, R_FAV = 5, R_DOG = 6, R_WON = 7;

  const idxOf = new Map();
  names.forEach((n, i) => idxOf.set(n, i));

  const byIdx = new Map();          // tournamentIdx -> tagged rows
  for (const x of rows) {
    const t = x.r[R_TOURN];
    if (!byIdx.has(t)) byIdx.set(t, []);
    byIdx.get(t).push(x);
  }

  const baseline = aggRows(rows);

  const tournaments = {};
  const unresolved = {};
  for (const [name, arcs] of Object.entries(ALIAS)) {
    const hit = [], miss = [];
    let pool = [];
    const split = ROW_SPLIT[name] || {};
    const filter = {};
    for (const a of arcs) {
      const ix = idxOf.get(a);
      if (ix === undefined) { miss.push(a); continue; }
      const rs = byIdx.get(ix);
      if (!rs || !rs.length) { miss.push(a); continue; }
      const rule = split[a];
      const surfIx = rule && rule.surface ? (meta.surfaces || []).indexOf(rule.surface) : null;
      if (rule && rule.surface && surfIx < 0) throw new Error(`ROW_SPLIT surface ${rule.surface} is not in database-yield.json meta.surfaces`);
      const kept = rule ? rs.filter(({ r }) => (!rule.year || rule.year(Math.floor(r[0] / 10000))) && (!rule.month || rule.month(Math.floor(r[0] / 100) % 100)) && (surfIx == null || r[R_SURF] === surfIx)) : rs;
      if (!kept.length) { miss.push(a); continue; }
      if (rule) filter[a] = Object.assign({ years: [...new Set(kept.map(({ r }) => Math.floor(r[0] / 10000)))].sort((p, q) => p - q), surfaces: [...new Set(kept.map(({ r }) => r[R_SURF]))].sort() },
        rule.month ? { months: [...new Set(kept.map(({ r }) => Math.floor(r[0] / 100) % 100))].sort((p, q) => p - q) } : {});
      hit.push(a);
      pool = pool.concat(kept);
    }
    if (miss.length) unresolved[name] = miss;
    const a = aggRows(pool);
    if (a && a.n >= MIN_MATCHES) {
      // Emit the archive strings this figure was ACTUALLY pooled from. The
      // Tournaments page hands these to the Database panel, so the panel's
      // population is the card's population - the same rows, not a re-derivation.
      // A split string also emits the rows it pooled (years + surface indices): the panel locks to them (card = panel).
      const extra = Object.keys(filter).length ? { archiveFilter: filter } : {};
      tournaments[name] = Object.assign({}, a, { archiveNames: hit }, extra);
    }
  }

  const out = {
    version: 1,
    builtAt: new Date().toISOString(),
    source: 'database-yield.json — the same rows the Database panel renders',
    priceBasis: `${(meta.books || []).join(' / ') || 'unknown'}; favourite = shorter price. Inherited from database-yield.json, not recomputed.`,
    windowStart: meta.windowStart || null,
    dateRange: meta.dateRange || null,
    note: 'Flat 1u yields and favourite win rate per tournament, computed from database-yield.json so that an ROI card and the Database panel it links to cover exactly the same matches. Baseline pooled over every row in that store.',
    settlement: 'settlement.js: roiFav / roiDog over n = the Database figure rows (completed matches + retirements whose bet stands on Pinnacle rules: first set completed); favRel over nRel = completed matches + every retirement on the official ATP result (matchWinner). Walkovers never.',
    minMatches: MIN_MATCHES,
    baseline,
    tournaments,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 0) + '\n');

  const nUnres = Object.keys(unresolved).length;
  console.log(`tournament-market.json: from database-yield.json (${meta.windowStart || '?'}+, ${(meta.books || []).join('/')}), ${Y.rows.length} rows + ${ret.length} retRows (settlement.js: ${rows.filter(x => x.bet).length} in the ROI figures, ${rows.filter(x => x.win).length} in favRel).`);
  console.log(`tournament-market.json: ${Object.keys(tournaments).length} tournaments with a real figure (>=${MIN_MATCHES} matches); baseline roiFav=${baseline.roiFav}% roiDog=${baseline.roiDog}% over ${baseline.n} matches, favRel=${baseline.favRel}% over ${baseline.nRel}.`);
  if (nUnres) {
    // NOT fatal: every unresolved alias measured so far is a pre-2010 sponsor
    // name the window legitimately excludes. Loud, because the day one is NOT
    // pre-window it means an event is silently under-reporting.
    console.log(`tournament-market.json: ${nUnres} event(s) name archive strings the yield store does not hold (expected for pre-window sponsor names):`);
    for (const [k, v] of Object.entries(unresolved)) console.log(`    ${k}: ${v.join(' | ')}`);
  }
}

// Flat-stake aggregation over database-yield rows. One definition, used for the
// baseline and every event, so a per-event figure and the tour figure can never
// be computed two different ways. Each row arrives tagged by settlement.js (main()): the ROI figures and their n read the
// rows whose bet stands (settleBet), favRel and nRel the rows with a match winner (matchWinner).
function aggRows(rs) {
  let n = 0, nRel = 0, sf = 0, sd = 0, fw = 0;
  for (const { r, bet, win } of rs) {
    const won = !!r[7];
    if (bet) { n += 1; sf += (won ? r[5] : 0) - 1; sd += (won ? 0 : r[6]) - 1; }
    if (win) { nRel += 1; if (won) fw += 1; }
  }
  if (!n) return null;
  return { n, roiFav: +(sf / n * 100).toFixed(1), roiDog: +(sd / n * 100).toFixed(1), favRel: nRel ? Math.round(fw / nRel * 100) : null, nRel };
}

// Round 2 item 2.2: the favourites-by-round builder reuses this lineage (ALIAS + ROW_SPLIT) — one name join.
if (require.main === module) main();
module.exports = { ALIAS, ROW_SPLIT };
