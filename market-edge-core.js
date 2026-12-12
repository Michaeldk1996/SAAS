/*
 * market-edge-core.js — TEN-310. The compute behind the Match analysis → Market edge tab.
 *
 * One pure module, loaded by the dashboard (<script src>, window.MarketEdgeCore) and required by
 * Node (tests, tools/ten310-market-edge-counts.mjs). No DOM, no fetch, no Date.now: every input is
 * passed in, so the same rows give the same figures in the browser and in the suite.
 *
 * INPUT: normalised rows, one per match, from the player's own side. The page builds them from
 * career-history/{key}.json (dates, set scores, eventKey, RET/W/O flags) joined to
 * match-closes/{key}.json through the Form/H2H price picker (fhCloseFor → fhPickBook:
 * Pinnacle close, else Bet365 close, one book and one source per match). Fields read here:
 *   day (UTC day number), date, won, price, oppPrice, book ('P'|'B'|null), src,
 *   wo, ret, complete, bo (3|5), sets ([[own, opp, tb]…] finished sets only → `done`),
 *   pS, oS, tot, diff, tbN, alt (non-standard format reason or null), rr (round rank)
 *
 * RULED (founder, TEN-310 question card, 2026-09-27; .claude/rules/modal-market-edge.md):
 *   ME_THIN_FLOOR = 5          a rate (Won, Yield, line %) needs n >= 5, else "—"
 *   ME_NEEDS = 'sumPrice'      Needs = n / Σ price (exact flat-stake break-even)
 *   Both Market edge surfaces use these rules: the player-profile builder (build-market-edge.js) requires
 *   this file for bandOf / isFavPrice / plCents.
 */
(function (root) {
  'use strict';

  const ME_THIN_FLOOR = 5;
  const ME_NEEDS = 'sumPrice';

  // The ten bands (founder 2026-11-14, measured on 82,162 priced sides 2010–2026: favourites beat their no-vig price
  // up to 1.50 and lose to it from 1.51, underdogs are fair to 2.99 and lose to it from 3.00), half-open [lo, hi) in
  // thousandths, so no price can fall between two bands (1.205 is in 1.01 – 1.20; 1.21 is in 1.21 – 1.35).
  // Favourite = price < 2.00; 2.00 is underdog.
  // founder 2026-11-26: Near coin-flip ends at 1.94, Slight underdog starts at 1.95 (measured on 82,574 priced sides: 33 favourites at 1.95+ and 12 underdogs under 1.95 sit across the line, 45 in all, against 888 underdogs under 2.00 at the old cut).
  // `mid` is the design's midpoint (label ends averaged, 6.00 + = 7.5) — kept only for the
  // §4.2 comparison, never rendered.
  const BANDS = [
    { gk: 'fav', label: '1.01 – 1.20', lo: 1010, hi: 1210, mid: (1.01 + 1.20) / 2 },
    { gk: 'fav', label: '1.21 – 1.35', lo: 1210, hi: 1360, mid: (1.21 + 1.35) / 2 },
    { gk: 'fav', label: '1.36 – 1.50', lo: 1360, hi: 1510, mid: (1.36 + 1.50) / 2 },
    { gk: 'fav', label: '1.51 – 1.70', lo: 1510, hi: 1710, mid: (1.51 + 1.70) / 2 },
    { gk: 'fav', label: '1.71 – 1.94', lo: 1710, hi: 1950, mid: (1.71 + 1.94) / 2 },
    { gk: 'dog', label: '1.95 – 2.49', lo: 1950, hi: 2500, mid: (1.95 + 2.49) / 2 },
    { gk: 'dog', label: '2.50 – 2.99', lo: 2500, hi: 3000, mid: (2.50 + 2.99) / 2 },
    { gk: 'dog', label: '3.00 – 3.99', lo: 3000, hi: 4000, mid: (3.00 + 3.99) / 2 },
    { gk: 'dog', label: '4.00 – 5.99', lo: 4000, hi: 6000, mid: (4.00 + 5.99) / 2 },
    { gk: 'dog', label: '6.00 +', lo: 6000, hi: Infinity, mid: 7.5 },
  ];
  const milli = (p) => Math.round(Number(p) * 1000);
  /** Band index of a decimal price, or -1 (no price, or below the 1.01 floor). */
  function bandOf(price) {
    if (price == null || !(Number(price) >= 1.01)) return -1;
    const m = milli(price);
    for (let i = 0; i < BANDS.length; i++) if (m >= BANDS[i].lo && m < BANDS[i].hi) return i;
    return -1;
  }
  // founder 2026-11-26: the role a price alone implies follows the ladder's fav / dog edge (1.95: 99.96% of 1.95+ sides are
  // the underdog). Only a row with no opponent price is ever read this way.
  const isFavPrice = (price) => price != null && milli(price) < 1950;

  /** Founder ruling 2026-10-22 (ruling 4; replaces TEN-325's "settled on the official ATP result"): every priced
   *  retirement settles on Pinnacle's rule, whichever book supplied the price. Every surface that counts retirements in
   *  profit (Market edge, Form, H2H, Tournament Backing, the profile ledger) prints this one line. */
  const RET_SETTLE_NOTE = 'Retirements settle on Pinnacle rules for all rows.';

  /** Retirement settlement lives in settlement.js (founder ruling 2026-10-25, round 2 item 1.3: one module for the two
   *  rules — settleBet, Pinnacle rules; matchWinner, the official result). This file delegates; it never re-derives.
   *  firstSetState = Settlement.firstSetState. retSettlement keeps this file's contract: null (not a retirement — and a
   *  walkover, which every caller here has already left out as 'walkover'), else Settlement.settleBet: 'stands' (first set
   *  completed), 'void' (not completed) or 'no-sets' (no stored set scores: no units, never guessed). A precomputed `fs`
   *  ('c' / 'i' / 'm', the Market edge shard's own) wins over the row's sets. */
  const S = (typeof module !== 'undefined' && module.exports) ? require('./settlement.js') : root.Settlement;
  if (!S || typeof S.settleBet !== 'function') throw new Error('market-edge-core.js: settlement.js (window.Settlement) must load first');
  const firstSetState = S.firstSetState;
  function retSettlement(r) {
    if (!r || r.wo) return null;
    return S.settleBet(r);
  }

  /** Flat 1u P&L of one row in integer cents (a decimal price is exact in cents). */
  function plCents(r) { return r.won ? Math.round(Number(r.price) * 100) - 100 : -100; }

  // ---- populations -------------------------------------------------------------------------
  /** Match-winner population (band table + profit chart): a closing price, and the match was
   *  played to a result. Walkovers never. An in-match retirement IS settled at its listed close
   *  (TEN-312 retirement ruling A, founder 2026-09-28): a win at the winner's price, a loss at the
   *  retiree's — the same as the player-profile Market edge, which keeps Tennis-Data "Retired" rows.
   *  Bo5 counts. */
  function whyNotPriced(r) {
    if (r.wo) return 'walkover';
    if (r.price == null || r.oppPrice == null || !r.book) return 'unpriced';
    if (bandOf(r.price) < 0) return 'unpriced';
    // ruling 4: a retirement before the first set was completed is void; one with no stored set scores carries no units
    const rs = retSettlement(r);
    if (rs === 'void') return 'void';
    if (rs === 'no-sets') return 'retired, no set scores';
    return '';
  }
  const inWinner = (r) => whyNotPriced(r) === '';
  /** Derived-lines population: a priced match-winner row that is also a completed best-of-3
   *  with every set a standard, finished set. Reasons in the order they are counted. A retirement
   *  (feed flag or Tennis-Data) never enters: its unfinished set is not a completed set (ruling A
   *  keeps the set-score rule, H2H rule e). */
  function whyNotBo3(r) {
    const w = whyNotPriced(r);
    if (w) return w;
    if (r.retSettle) return 'retired';
    if (r.alt) return 'format';                   // NextGen short sets, team events (Laver Cup …)
    if (r.bo !== 3) return 'bo5';
    // the stored set list must be the whole match: as many finished sets as the result counts
    if (!r.setsOk || !r.complete) return 'set scores incomplete';
    // A real best-of-3 set never passes 7 games; a match-tiebreak decider (10-8, [1-0]) does not
    // look like a set at all. Either one = non-standard format.
    if (r.sets.some((x) => Math.max(x[0], x[1]) > 7 || Math.max(x[0], x[1]) < 6)) return 'format';
    return '';
  }
  const inBo3 = (r) => whyNotBo3(r) === '';

  // ---- scope -------------------------------------------------------------------------------
  /** Rows strictly before the reference day (the match's own day); Last 52 weeks = the 364 days
   *  before it. `day` is a UTC day number. */
  function inScope(r, scope, refDay) {
    if (r.day == null || !(r.day < refDay)) return false;
    if (scope === 'l24') return r.day >= l24Start(refDay);
    return scope === 'l52' ? r.day >= refDay - 364 : true;
  }
  /** Last 24 months = from the same calendar day two years back (the site's 24-month window, Player Profile). */
  function l24Start(refDay) {
    const d = new Date(refDay * 86400000); d.setUTCFullYear(d.getUTCFullYear() - 2);
    return Math.round(d.getTime() / 86400000);
  }

  // ---- aggregates --------------------------------------------------------------------------
  function summarise(rows, floor) {
    const f = floor == null ? ME_THIN_FLOOR : floor;
    let w = 0, cents = 0, priceMilli = 0;
    rows.forEach((r) => { if (r.won) w++; cents += plCents(r); priceMilli += milli(r.price); });
    const n = rows.length, rateOk = n > 0 && n >= f;
    return {
      n, w, l: n - w, plCents: cents, units: cents / 100,
      won: rateOk ? w / n : null,
      yield: rateOk ? cents / 100 / n : null,
      // Needs (provisional ME_NEEDS): the win rate at which flat 1u on these exact prices breaks
      // even — Σ over the band of (q · price − 1) = 0 ⇒ q = n / Σ price. Algebraically equal to
      // 1 / (mean price). Shown at any n > 0: it is a property of the prices, not of the results.
      needs: n ? n / (priceMilli / 1000) : null,
    };
  }
  /** The three Needs candidates of §4.2, per band: (a) 100 / design midpoint, (b) 100 / mean
   *  closing price, (c) n / Σ price. (b) and (c) are the same number by algebra. */
  function needsCandidates(rows, bi) {
    const n = rows.length, sum = rows.reduce((s, r) => s + milli(r.price), 0) / 1000;
    return { a: 1 / BANDS[bi].mid, b: n ? 1 / (sum / n) : null, c: n ? n / sum : null, n };
  }

  // Round rank, for matches that share a date (pre-2021 career rows carry the tournament's
  // start date on every round): earlier rounds first, so a cumulative line walks a draw in order.
  const RR = { Q: 0, R128: 1, R64: 2, R32: 3, R16: 4, RR: 4.5, QF: 5, SF: 6, BR: 6.5, F: 7 };
  const roundRank = (code) => (RR[code] != null ? RR[code] : 4.5);
  const byDate = (a, b) => (a.day - b.day) || (roundRank(a.round) - roundRank(b.round));

  /** Everything the tab shows for one player in one scope. `todayPrice` = the header's price or null.
   *  TEN-310 ruling B (founder, 2026-09-28): `winnerRows` = the player-profile Market edge's own rows
   *  (market-edge/{key}.json); when given, the Match winner population (bands, chart, band pop-up) is
   *  those rows, so the tab and the profile count the same matches. Derived lines keep `rows`
   *  (career-history: the only rows with set scores). Without `winnerRows` both come from `rows`. */
  function playerModel(rows, opts) {
    const o = opts || {};
    const floor = o.floor == null ? ME_THIN_FLOOR : o.floor;
    const scoped = rows.filter((r) => inScope(r, o.scope, o.refDay));
    const win = o.winnerRows ? o.winnerRows.filter((r) => inScope(r, o.scope, o.refDay)) : scoped;
    const priced = win.filter(inWinner).slice().sort(byDate);
    const bo3 = (o.winnerRows ? scoped.filter(inWinner).sort(byDate) : priced).filter(inBo3);
    const bandRows = BANDS.map(() => []);
    priced.forEach((r) => bandRows[bandOf(r.price)].push(r));
    const bands = bandRows.map((rs, i) => Object.assign({ i, rows: rs.slice().reverse() }, BANDS[i], summarise(rs, floor)));
    const tb = o.todayPrice != null ? bandOf(o.todayPrice) : -1;
    // cumulative profit, oldest → newest, integer cents. The line starts at break even on the day
    // of the first priced match (the design's cum = [0, …]), then one point per match.
    let cum = 0;
    const series = priced.length ? [{ day: priced[0].day, c: 0 }] : [];
    priced.forEach((r) => { cum += plCents(r); series.push({ day: r.day, c: cum }); });
    // counts for the report and the pill
    const why = {};                                // Match winner population: why each in-scope row is in or out
    win.forEach((r) => { const k = whyNotPriced(r) || 'priced'; why[k] = (why[k] || 0) + 1; });
    const whyBo3 = {};
    (o.winnerRows ? scoped.filter(inWinner) : priced).forEach((r) => { const k = whyNotBo3(r) || 'bo3'; whyBo3[k] = (whyBo3[k] || 0) + 1; });
    const book = { P: priced.filter((r) => r.book === 'P').length, B: priced.filter((r) => r.book === 'B').length, A: priced.filter((r) => r.book === 'A').length };
    const lines = o.todayPrice == null ? null : lineModel(bo3, tb, o.todayPrice, o.surname || '', floor);
    return {
      scoped: scoped.length, priced, bo3, bands, tb, series, why, whyBo3, book,
      units: cum / 100, lastDate: priced.length ? priced[priced.length - 1].date : null, lines,
    };
  }

  // ---- derived lines -----------------------------------------------------------------------
  /** Six lines, favourite set when today's price < 2.00, else the underdog set. Every rule reads
   *  finished sets only (`sets` of a Bo3-complete row are all finished). */
  function lineDefs(fav, surname) {
    const gd = (r) => r.sets.reduce((s, x) => s + x[0] - x[1], 0);
    const tg = (r) => r.sets.reduce((s, x) => s + x[0] + x[1], 0);
    const tb = (r) => r.sets.some((x) => Math.max(x[0], x[1]) === 7 && Math.min(x[0], x[1]) === 6);
    const s1 = (r) => r.sets[0][0] > r.sets[0][1];
    const sur = surname ? surname + ' ' : '';
    // Third element: the bet105 market each line IS, for its price in the match card (founder 2026-10-26; line-prices.js):
    // mk, the line from THIS player's side (who: 'self'), or a side for a total. Wins 2–0 = −1.5 sets, Wins a set = +1.5
    // sets. Tiebreak in match has no bet105 market (no price, a dash).
    const ml = { mk: 'ml', who: 'self', line: null }, ml1 = { mk: 'ml1', who: 'self', line: null }, o225 = { mk: 'tg', side: 'over', line: 22.5 };
    return fav
      ? [['Wins match', (r) => !!r.won, ml], ['Wins set 1', s1, ml1], ['Wins 2–0', (r) => !!r.won && r.sets.length === 2, { mk: 'sh', who: 'self', line: -1.5 }],
        [sur + '−3.5 games', (r) => gd(r) >= 4, { mk: 'gh', who: 'self', line: -3.5 }], ['Over 22.5 games', (r) => tg(r) > 22.5, o225], ['Tiebreak in match', tb, null]]
      : [['Wins match', (r) => !!r.won, ml], ['Wins set 1', s1, ml1], ['Wins a set', (r) => r.sets.some((x) => x[0] > x[1]), { mk: 'sh', who: 'self', line: 1.5 }],
        [sur + '+3.5 games', (r) => gd(r) >= -3, { mk: 'gh', who: 'self', line: 3.5 }], ['Over 22.5 games', (r) => tg(r) > 22.5, o225], ['Tiebreak in match', tb, null]];
  }
  // Any games handicap line, read from the set scores like the fixed ±3.5 above (owner 2026-12-06: the Cover rate card
  // lets the reader pick the line). Covered = his games + line > the opponent's games.
  const GH_LINES = [-6.5, -5.5, -4.5, -3.5, -2.5, -1.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5];
  const ghLabel = (line) => (line < 0 ? '\u2212' : '+') + Math.abs(line).toFixed(1) + ' games';
  const ghCovers = (line) => (r) => r.sets.reduce((s, x) => s + x[0] - x[1], 0) + line > 0;
  // Same for total games (owner 2026-12-06): Over <line>, from the set scores; 22.5 is the fixed line above.
  const TG_LINES = [19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5];
  const tgCovers = (line) => (r) => r.sets.reduce((s, x) => s + x[0] + x[1], 0) > line;
  // Same for the set winner (owner 2026-12-06): wins set 1, 2 or 3. Only matches that played that set count
  // (a third set exists in three-set matches only), so setPlayed is the denominator's filter.
  const setPlayed = (n) => (r) => r.sets.length >= n;
  const setCovers = (n) => (r) => r.sets.length >= n && r.sets[n - 1][0] > r.sets[n - 1][1];
  function lineModel(bo3, tb, todayPrice, surname, floor) {
    const inBand = tb >= 0 ? bo3.filter((r) => bandOf(r.price) === tb) : [];
    const defs = lineDefs(isFavPrice(todayPrice), surname);
    const rows = defs.map(([label, fn, px], li) => {
      const aC = bo3.filter(fn).length, bC = inBand.filter(fn).length;
      const aOk = bo3.length > 0 && bo3.length >= floor, bOk = inBand.length > 0 && inBand.length >= floor;
      return { li, label, fn, px: px || null, aC, aN: bo3.length, bC, bN: inBand.length,
        aPct: aOk ? Math.round(aC / bo3.length * 100) : null, bPct: bOk ? Math.round(bC / inBand.length * 100) : null };
    });
    // the two most covered lines in today's band (by in-band rate), ties keep line order
    const top = rows.filter((r) => r.bPct != null).slice().sort((u, v) => v.bPct - u.bPct).slice(0, 2);
    rows.forEach((r) => { r.top = top.indexOf(r) >= 0; r.diff = r.bPct != null && r.aPct != null ? r.bPct - r.aPct : null; });
    return { rows, inBand, all: bo3, tb, fav: isFavPrice(todayPrice) };
  }

  // ---- profit chart geometry (shared time axis) -------------------------------------------
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** x in [0, 1000] = the match DATE on one axis for both players; y from the design's range rule. */
  function chartModel(seriesA, seriesB, scope) {
    const all = seriesA.concat(seriesB);
    if (!all.length) return null;
    const d0 = Math.min.apply(null, all.map((p) => p.day)), d1 = Math.max.apply(null, all.map((p) => p.day));
    const span = Math.max(1, d1 - d0);
    const X = (day) => (day - d0) / span * 1000;
    const vals = all.map((p) => p.c / 100).concat([0]);
    let lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    const pad = (hi - lo) * 0.12 + 0.5; lo -= pad; hi += pad;
    const H = 200, Y = (v) => (hi - v) / (hi - lo) * H;
    const rng = hi - lo, stp = rng > 60 ? 20 : rng > 30 ? 10 : rng > 12 ? 5 : rng > 5 ? 2 : 1;
    const grid = [];
    for (let v = Math.ceil(lo / stp) * stp; v <= hi; v += stp) grid.push({ v, y: Y(v) });
    // Six labels at even fractions of the real date range. Career: the year at each position;
    // Last 52 weeks: the month. A label always names the date that sits under it.
    const ticks = [0, 1, 2, 3, 4, 5].map((i) => {
      const day = d0 + span * i / 5, dt = new Date(Math.round(day) * 86400000);
      const mon = scope === 'l52' || scope === 'l24';
      const label = scope === 'l52' ? MON[dt.getUTCMonth()] : scope === 'l24' ? MON[dt.getUTCMonth()] + ' ' + String(dt.getUTCFullYear()).slice(2) : String(dt.getUTCFullYear());
      return { f: i / 5, x: i / 5 * 1000, label, key: dt.getUTCFullYear() * 12 + (mon ? dt.getUTCMonth() : 0) };
    });
    // a short range would name the same year (or the same month of the same year) twice: repeats stay blank
    ticks.forEach((t, i) => { if (i && ticks.slice(0, i).some((u) => u.key === t.key)) t.label = ''; });
    const mk = (s) => s.length ? { pts: s.map((p) => [X(p.day), Y(p.c / 100)]), end: s[s.length - 1].c / 100, n: s.length } : null;
    return { d0, d1, lo, hi, H, zeroY: Y(0), grid, ticks, a: mk(seriesA), b: mk(seriesB) };
  }

  // ---- R7 (founder, 2026-09-28): derived lines only for a standard best-of-3 match ----------------
  // The board's match carries NO format field. The format is read from api-tennis's tournament name and
  // round as the board stores them (matches.json `tour` = get_fixtures `tournament_name`, e.g. "ATP US Open";
  // `tournamentRound` = "ATP US Open - 1/64-finals"; `tourBadge` = "ATP"). Rules, in order:
  //   no tournament name, or not badged ATP      → unknown   (never guessed: not best-of-3)
  //   Laver / Davis / United / ATP / Hopman Cup, NextGen → non-standard format (team events, short
  //                                                  sets, match-tiebreak deciders)
  //   a Grand Slam qualifying round              → best-of-3
  //   a Grand Slam match with no round           → unknown   (the feed sends qualifying rounds with
  //                                                  tournamentRound null, so main draw can't be told apart)
  //   a Grand Slam main-draw match               → best-of-5
  //   any other ATP tour event                   → best-of-3
  const FMT_SLAM = /\b(australian open|french open|roland[- ]garros|wimbledon|us open)\b/;
  const FMT_NONSTD = /laver cup|davis cup|united cup|atp cup|hopman cup|next ?gen|\buts\b|ultimate tennis showdown/;
  function matchFormat(m) {
    const norm = (x) => String(x == null ? '' : x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const tour = norm(m && m.tour), round = norm(m && m.tournamentRound);
    if (!tour || String((m && m.tourBadge) || '').toUpperCase() !== 'ATP') return { bo3: false, reason: 'unknown' };
    if (FMT_NONSTD.test(tour)) return { bo3: false, reason: 'non-standard' };
    if (FMT_SLAM.test(tour)) {
      if (/qualif/.test(round) || /qualif/.test(tour)) return { bo3: true, reason: 'slam-qualifying' };
      return round ? { bo3: false, reason: 'best-of-5' } : { bo3: false, reason: 'unknown' };
    }
    return { bo3: true, reason: 'atp-tour' };
  }

  const api = { matchFormat, RET_SETTLE_NOTE, firstSetState, retSettlement, ME_THIN_FLOOR, ME_NEEDS, BANDS, bandOf, isFavPrice, plCents, whyNotPriced, whyNotBo3, inWinner, inBo3,
    inScope, summarise, needsCandidates, roundRank, byDate, playerModel, lineDefs, lineModel, chartModel, GH_LINES, ghLabel, ghCovers, TG_LINES, tgCovers, setPlayed, setCovers };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MarketEdgeCore = api;
})(typeof window !== 'undefined' ? window : this);
