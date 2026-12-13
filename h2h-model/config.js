'use strict';

/**
 * config.js — Central tuning file for the H2H betting model.
 *
 * IMPORTANT (per CLAUDE.md rule: "Do not invent or approximate the value
 * methodology — ask Michael"): every weight/magnitude in this file is a
 * CALIBRATION PLACEHOLDER. They are deliberately centralised, named, and
 * documented here so Michael can tune them against backtests. They are NOT
 * a hidden secret-sauce claim — they are honest starting values that make
 * the plumbing testable end-to-end.
 *
 * Units:
 *  - All `maxMagnitude` values are in *probability points* (0.05 = 5%).
 *    Each adjustment produces a signed signal in [-1, +1] (from p1's point
 *    of view) and contributes `signal * maxMagnitude` to p1's probability.
 *  - Stage-1 blend weights are fractions that sum to 1.0.
 */

// TEN-345 (founder 2026-09-28, TEN-314 comment 70fb039e: "The edge model re-fit is approved. Take it
// live."). ONE switch for BOTH value layers #9 Serve and #10 Return: 'house' = house-ratings.js formulas
// + the re-fit return divisor (16.9); 'legacy' = the formulas and ÷15 the model shipped with, kept in the
// code. Rollback is this one line set back to 'legacy', in one commit.
const EDGE_RATING_FORMULA = 'house';

module.exports = {
  // ---- Stage 1: base probability blend --------------------------------
  // baseP1 = w.raw*eloRaw + w.surface*eloSurface + w.blend*elo5050
  //   eloRaw     : overall ELO win prob
  //   eloSurface : surface-specific ELO win prob
  //   elo5050    : 50/50 blend of raw+surface (stabiliser)
  eloBlend: {
    raw: 0.30,
    surface: 0.40,
    blend: 0.30,
  },

  // ELO divisor in the logistic (standard chess/tennis ELO = 400)
  eloDivisor: 400,

  // ---- Stage 1 (Model v2.0 STEP 2): three-state market-anchored base ----
  // Replaces the Elo-only base with a market-anchored blend. elo.js stays
  // PURE (it exposes the component win-probs); model.js selects the state and
  // does the blend using these tables. Each state's weights sum to 1.0.
  // Inputs (all P(p1 wins)):
  //   blendedElo = elo5050  (50% overall + 50% surface ratings — a stabiliser)
  //   surfaceElo = surface-specific ELO standalone
  //   market     = vig-free implied prob of the state's anchor book
  // State selection (model.js): State 2 if a Pinnacle line exists (frozen
  // opening preferred), else State 1 if any alternative book has a clean
  // pre-match line, else State 3 (Elo-only).
  baseState: {
    // state 1 = the first-book anchor (owner 2026-12-12): on 479 early prices 50/50 beat 60/40, log-loss 0.6349 v 0.6377
    state1: { blendedElo: 0.25, surfaceElo: 0.25, market: 0.50 },
    state2: { blendedElo: 0.25, surfaceElo: 0.25, market: 0.50 }, // Pinnacle confirmed
    state3: { blendedElo: 0.50, surfaceElo: 0.50, market: 0.00 }, // Elo-only
    flags: {
      1: '⚠️ Temporary base — first book price as anchor, awaiting Pinnacle line. No value flag at this stage.',
      2: '✅ Full blended base active — Pinnacle anchor confirmed',
      3: '⚠️ Elo-only base — no market anchor available. Treat with caution.',
    },
  },
  // Book anchoring. Pinnacle is the State-2 (primary) anchor; State 1 uses the
  // first available NON-Pinnacle book in `alternatives`, left to right. The
  // strings are the EXACT oddsMovement.books keys written by
  // refresh-odds-history.py's BOOK_LABELS (note 'bet365' is lowercase and
  // 'William Hill' has a space — a wrong case would silently disable State 1).
  // Founder decision 2026-07-24: amended to books we actually capture
  // (Sbobet/Betfair are NOT captured; add later if the provider supplies them).
  marketAnchorBooks: {
    pinnacle: 'Pinnacle',
    alternatives: ['bet365', 'William Hill', '1xBet', 'Betano', 'Betsson'],
    // Owner 2026-12-12 (replaces the 1 Nov 2026 "never the Bet105 line" ruling for the BASE only): with no Pinnacle
    // quote the base anchors on Bet105's first pre-match chart price (its no-vig line tracks Pinnacle's, median 0.00pp),
    // else on the first sighting of these api-tennis books (bookOpens). Before: Elo-only, the model's weakest stage
    // (first price at Bet365 first seen: -9.2% on 294 bets). The sharp reference and Sharp Value stay Pinnacle only.
    bet105Chart: 'Bet105',
    firstSeen: [['bet365', 'Bet365']],
  },

  // ---- Stage 2 dampening by base state (Model v2.0 STEP 3) ----
  // Statistical layers the market already prices are dampened to avoid
  // double-counting the market signal. Multiplier applied to each layer's
  // final deltaP1 BEFORE it enters the adjustment sum, keyed by layer id then
  // base state (1/2/3). Layers not listed here run at full magnitude in every
  // state. State 3 (no market) is always ×1.0 — nothing to double-count.
  layerDampening: {
    4:  { 1: 0.70, 2: 0.50, 3: 1.0 },   // #4  surface record
    5:  { 1: 0.70, 2: 0.50, 3: 1.0 },   // #5  recent form
    7:  { 1: 0.70, 2: 0.50, 3: 1.0 },   // #7  quality form
    9:  { 1: 0.70, 2: 0.50, 3: 1.0 },   // #9  serve strength
    10: { 1: 0.70, 2: 0.50, 3: 1.0 },   // #10 return / pressure
  },

  // ---- Stage 2: adjustment magnitudes (probability points) ------------
  // Ordered by the brief's weight hierarchy (highest influence first).
  // `gated: true` means the data source is not reliable/available yet
  // (see feasibility report) — the adjustment is stubbed and contributes 0
  // until Michael supplies the missing input.
  adjustments: {
    // 1. Style matchup — archetype vs archetype (matchup-matrix.json)
    //    readLabels (founder 2026-11-19): read the step-9 archetype_label, the matrix's key (the file has no `primary`
    //    since step 9, so the layer never applied); minN = the Playing Styles page's 30. LIVE by founder ruling 2026-11-19
    //    ("Yes, switch it on", on model-layers-1119-report.md: out-of-sample log-loss 0.62399 → 0.62278, n 14,668).
    //    Rollback = readLabels false, one commit.
    //    Cap (founder 2026-11-20: "too much weight… make it lower"): 5pp, and 3pp once the player the style favours is
    //    already at strongFavAt or more on the base. Backtest (calibrate.js cap sweep, test 2021–2025): favourites at 80%+
    //    (n 1,173) score best at 0.01–0.03 (0.03 beats 0.10 by 2.4 ± 1.2 ×10⁻³ log-loss); overall the grid cell still
    //    helps, but the harness has no Pinnacle anchor and the live base is half Pinnacle, which already prices part of
    //    a style edge, so the general cap is halved from 10pp. Rollback = maxMagnitude 0.10, strongFavCap null.
    styleMatchup:   { id: 1,  maxMagnitude: 0.05, gated: false, readLabels: true, minN: 30, strongFavCap: 0.03, strongFavAt: 0.80 },
    // 2. Subjective input — Michael's manual read (passthrough, default 0)
    //    context (founder 2026-11-19): the model's own read of our match reports and quotes (h2h-model/context.js),
    //    used when the match has no manual-inputs.json row. mode 'off' | 'shadow' (read and shown, never moves the
    //    price) | 'on'. scale caps an automatic read at scale × maxMagnitude (0.3 × 10pp = 3pp). Go-live switch = mode.
    subjective:     { id: 2,  maxMagnitude: 0.10, gated: false,
                      context: { mode: 'on', scale: 0.3, model: 'claude-sonnet-5-5', windowDays: 45, perPlayer: 8,
                                 briefMaxChars: 24000 } },
    // 3. H2H record — dominance-weighted head-to-head (v2.0 redesign 2026-07).
    //    Per-meeting surface & recency filters MULTIPLY, set-score dominance
    //    scores each meeting, and a three-tier sample system scales the signal.
    //    maxMagnitude pinned to 0.025 (2.5pp) per the v2.0 spec — explicitly
    //    raised from the 1.5pp redesign draft; supersedes the prior 0.03
    //    Sackmann-fit placeholder (that fit saw only career W-L balance, not the
    //    surface/recency/dominance texture this layer now uses). All the knobs
    //    below are centralised here so Michael can tune without touching code.
    h2h:            { id: 3,  maxMagnitude: 0.025, gated: false,
                      // surface filter: same surface as the match vs different/unknown
                      surfaceWeight: { same: 1.0, diff: 0.25 },
                      // recency filter (years since the meeting): <=recentY, <=midY, older
                      recencyYears:  { recent: 2, mid: 4 },
                      recencyWeight: { recent: 1.0, mid: 0.6, old: 0.2 },
                      // three-tier sample system on the FILTERED (weighted) meeting count
                      tier1MinN: 8,     // N_eff >= 8  => full signal
                      tier2MinN: 3,     // 3 <= N_eff < 8 => 45% magnitude
                      tierMult: { t1: 1.0, t2: 0.45, t3: 0.10 },  // t3 (N_eff<3) near-zero
                      // set-score dominance: straight-sets win (1.0) vs Bo5 win-in-four
                      // 3-1 (0.8) vs any other completed win — 2-1 / 3-2 (0.6). Signed by
                      // who won, so a straight-sets loss is a stronger negative than a
                      // 1-3 loss, which is stronger than a 2-3 loss.
                      dominance: { straight: 1.0, oneDropped: 0.8, competitive: 0.6, unknown: 0.7 } },
    // 4. Surface record — career win% on the match surface
    surface:        { id: 4,  maxMagnitude: 0.05, gated: false },
    // 5. Recent form — v2.0 redesign (TEN-8, 2026-07-25). Two blended signals:
    //    Signal A (60%) = short momentum, last 3-5 matches recency-weighted.
    //    Signal B (40%) = recent-form QUALITY, last 10 matches / last 8 weeks
    //    (whichever larger), opposition-quality weighted. A surface discount
    //    (same surface x1.0, different x0.30) is applied to BOTH signals before
    //    calculating. 14+ days without a competitive match cancels a player's
    //    signal (neutral 0). Magnitude 2.5pp per the v2.0 spec.
    recentForm:     { id: 5,  maxMagnitude: 0.025, gated: false,
                      signalAWeight: 0.60,   // short momentum
                      signalBWeight: 0.40,   // recent form quality
                      // Signal A recency multipliers, most-recent first (3-5 matches).
                      recencyWeights: [1.0, 0.85, 0.70, 0.55, 0.40],
                      signalBWindow: 10,     // last-10 matches...
                      signalBWeeks: 8,       // ...or last-8 weeks, whichever larger
                      signalBMinMatches: 5,  // <5 in window => Signal B = 0, run A only
                      surfaceSameMult: 1.0,  // surface discount: same surface as today
                      surfaceDiffMult: 0.30, //                   different surface
                      inactivityDays: 14,    // 14+ days no competitive match => neutral 0
                      flagDiffThreshold: 0.4, // flag when |form differential| exceeds this
                      // Opposition-quality multipliers for Signal B, by opponent
                      // rank (current-rank proxy via rankOf; unrankable opponent =
                      // Challenger/ITF-level opposition).
                      qualityWeights: { top10: 2.0, top50: 1.5, top100: 1.0, beyond100: 0.6, challengerITF: 0.4 } },
    // 6. [REMOVED in Model v2.0] Round / stage performance — deleted per the
    //    Stennisfy v2.0 rebuild (Step 1). Layer id 6 is retired; the id is not
    //    reused so historical output remains comparable.
    // 7. Quality-adjusted CAREER form (v2.0 rebuild) — pure career signal, no
    //    overlap with recent-form (#5). Reads the career-splits `q7` block
    //    (opponent rank AT MATCH TIME, recency-bucketed).
    //    Signal A (60%): each player's career win% vs top-50 opponents MINUS
    //      their overall career win% (does he raise or fold vs elite?); layer =
    //      difference of the two players' deviations.
    //    Signal B (40%): each player's top-50 win% ON THIS SURFACE minus their
    //      overall top-50 win% (surface-specific quality ceiling); layer =
    //      difference of the two players' deviations.
    //    Recency weights are applied to the win-rate numerator/denominator;
    //    each signal is independently sample-damped by its own top-50 match
    //    count (A: career top-50; B: surface top-50, M>=surfaceFloorM to fire).
    qualityForm:    { id: 7,  maxMagnitude: 0.03, gated: false,
                      weightA: 0.6, weightB: 0.4,
                      recencyWeights: [1.0, 0.7, 0.4], // eras: <=2yr / 2-4yr / 4yr+
                      // sample-size dampening on each signal's magnitude, by that
                      // signal's top-50 match count. Below the smallest tier the
                      // signal is zeroed (near-zero + flagged) per spec.
                      dampTiers: [[50, 1.0], [25, 0.7], [10, 0.4]],
                      surfaceFloorM: 10,   // min surface top-50 matches for Signal B
                      // maps a combined damped deviation-difference to [-1,1];
                      // a 0.30 (30pp) net gap reaches the full 3pp cap.
                      signalScale: 0.30 },
    // 8. W/UE ratio — archetype-relative W/UE over-performance (profile.wue ×
    //    MCP archetype baseline). Fires per-match whenever BOTH players carry an
    //    aggregated W/UE (api-tennis primary, @ATP_Entry OCR fallback); self-hides
    //    otherwise. No manual input, no level whitelist — data presence gates it.
    winnerUE:       { id: 8,  maxMagnitude: 0.02, gated: false },
    // 9. Serve strength — momentum-weighted 4-tier blend (this-tournament >
    //    last-3-on-surface > season-on-surface > career-on-surface).
    //    Deliberate 0.035 override (2026-07): the Sackmann/backtest fit trims
    //    serve to ~0.02 because it can only see diluted career serve; it cannot
    //    reconstruct the live tier-1/tier-2 tournament-specific serve the model
    //    now uses. The live signal is sharper (recent, surface- and event-
    //    specific), so we override the fitted magnitude back up. See serve() in
    //    adjustments.js and the note in calibrate.js.
    // 9. Serve strength — DYNAMIC magnitude (Layer #9 reprice, 2026-07-25).
    //    effMag = surface base scale x altitude multiplier, then hard-capped at
    //    `maxMagnitude` (the ceiling). Base scale by court-speed tier:
    //    Fast(grass) 4pp / Medium(hard) 2.5pp / Slow(clay) 2pp. Altitude
    //    amplifies serve (thinner air => faster ball, cheaper holds):
    //      >=1500m x2.00, 800-1499m x1.60, 300-799m x1.25, <300m x1.00
    //    read from the VERIFIED altitudeMeters table below (never a guess).
    //    Per founder decision 2026-07-25 (Option C): the altitude multiplier
    //    applies as designed, but the FINAL post-altitude magnitude is clamped
    //    to maxMagnitude so e.g. Fast x2.0 (=8pp) can never dominate the model.
    //    Thin surface samples (<surfaceMinM career matches on the match surface)
    //    fall back to the player's universal (all-surface, format-bucket) serve
    //    rating at a `universalPenalty` reliability factor. `maxMagnitude` is the
    //    5pp ceiling used by the over-cap check.
    serve:          { id: 9,  maxMagnitude: 0.05, gated: false,
                      // TEN-327 (founder 2026-09-28): 'house' switches the serve rating to
                      // house-ratings.js (aces/DFs per match, missing → no rating). LIVE from
                      // TEN-345 — set by the single EDGE_RATING_FORMULA switch at the top of this file.
                      ratingFormula: EDGE_RATING_FORMULA,
                      baseScalePP: { Fast: 0.04, Medium: 0.025, Slow: 0.02 },
                      altitudeTiers: [
                        { minM: 1500, mult: 2.00 },
                        { minM: 800,  mult: 1.60 },
                        { minM: 300,  mult: 1.25 },
                        { minM: 0,    mult: 1.00 },
                      ],
                      surfaceMinM: 10, universalPenalty: 0.70,
                      // In-tournament serve tier (TEN-29). This event's completed
                      // earlier rounds re-price the serve rating as the TOP tier
                      // above last-52-weeks and career. Self-hides at R1 (a player
                      // has no earlier rounds in the event yet). Source is
                      // tournament-progression.json (api-tennis per-round
                      // 1st-in / 1st-won / 2nd-won %), already produced for the
                      // Progression tab and already in ctx — no new feed call.
                      // Upgraded 2026-07-26 (founder): a single event's stat sheets
                      // DO carry hold%/ace%/df% — confirmed live on the api-tennis
                      // per-match sheet (Games/Service games won is a native
                      // won/total; Aces / Double Faults are counts over Points/
                      // Service Points Won). So all SIX serve components now re-price
                      // in-tournament (the mirror of the Layer #10 return tier),
                      // not just 1st-in/1st-won/2nd-won. The original three keep
                      // their combined deviation; the three added components are
                      // each event-aggregate-vs-season-baseline, per-component
                      // min-sample-gated (hold on service games, ace/df on service
                      // points — the fabrication guard) then clamped to
                      // perComponentCap. The combined nudge clamps to maxDeltaPP
                      // rating points so one hot/cold round can't dominate; signal &
                      // magnitude clamps downstream are unchanged (5pp ceiling holds).
                      // When progression carries none of the new counts (pre-harvest
                      // snapshot) the tier reduces EXACTLY to the prior 3-comp nudge.
                      inTournament: { weight: 0.5, minRounds: 1, maxDeltaPP: 20,
                                      perComponentCap: 4,
                                      minSample: { hold: 8, ace: 40, df: 40 } } },
    // 10. Return / pressure — career return-points-won% + break% (+ break-point
    //    conversion% WHERE the splits row carries it; dormant today because
    //    career-splits.json has no BP-conversion field, and the only live source
    //    is the current match's own stats = target leakage, so it is excluded by
    //    design). Repriced 2026-07-25 (founder) as the INVERSE of serve #9:
    //    return matters MORE on slow courts and LESS at altitude (thin air aids
    //    the server, blunts the returner). Dynamic per-match magnitude =
    //    surface base scale x altitude multiplier, hard-clamped to maxMagnitude.
    //      base:     Slow/clay 3.0pp, Medium/hard 1.75pp, Fast/grass 1.5pp
    //      altitude: >=1500m x0.70, 800-1499m x0.82, 300-799m x0.90, <300m x1.00
    //    maxMagnitude (0.03) is the 3pp post-altitude ceiling / over-cap check.
    returnPressure: { id: 10, maxMagnitude: 0.03, gated: false,
                      // TEN-327 (founder 2026-09-28): 'house' switches the return rating to the
                      // house 4-part (1st/2nd return won + return games won + BP converted), and
                      // the signal divisor to its re-fit (method + calibration on TEN-327).
                      // LIVE from TEN-345 — set by the single EDGE_RATING_FORMULA switch (top of file).
                      ratingFormula: EDGE_RATING_FORMULA,
                      // house 16.9 = 15 × SD(house gap 18.7) / SD(legacy gap 16.6) over 139 pairings
                      // of the 30 days to 2026-09-28 (tools/ten327-refit-report.js): keeps the layer's
                      // signal distribution (clamped at ±1: 35.3% legacy, 36.0% house).
                      signalDivisor: { legacy: 15, house: 16.9 },
                      baseScalePP: { Fast: 0.015, Medium: 0.0175, Slow: 0.03 },
                      altitudeTiers: [
                        { minM: 1500, mult: 0.70 },
                        { minM: 800,  mult: 0.82 },
                        { minM: 300,  mult: 0.90 },
                        { minM: 0,    mult: 1.00 },
                      ],
                      // In-tournament RETURN tier (TEN-8 layer #10 top tier — the
                      // return analog of the serve tier, TEN-29). This event's
                      // completed earlier rounds re-price the return rating as the
                      // TOP tier above last-52-weeks and career; self-hides at R1.
                      // Source is tournament-progression.json, already in ctx — no
                      // new feed call. Each round now carries the player's OWN raw
                      // return counts (bsp-pipeline extractProgressionMetrics), so
                      // the tier is a genuine 4-COMPONENT rating, each an event
                      // aggregate vs the same-scope season baseline:
                      //   1. 1st-serve return points won %  (baseline ret1WonPct)
                      //   2. 2nd-serve return points won %  (baseline ret2WonPct)
                      //   3. break % = return games won %   (baseline brkPct)
                      //   4. break-point conversion %       (baseline bpConvPct)
                      // The per-component min-sample IS the fabrication guard: a
                      // component only fires once its denominator SUMMED across this
                      // event's rounds clears its floor (ret1 20 return pts, ret2 15,
                      // break 8 return games, bpConv 5 BP chances) AND its season
                      // baseline exists; otherwise that component self-hides — a rate
                      // is never computed from too few (or zero) chances. Each used
                      // component contributes clamp(weight × Δ, ±perComponentCap), and
                      // the summed nudge is clamped to maxDeltaPP rating points so no
                      // single component (or hot round) can dominate. The signal (/15)
                      // and magnitude clamps downstream are unchanged, so the 3pp
                      // ceiling still holds. maxDeltaPP:4 is the same over-cap guard
                      // the validator checks.
                      // weight/perComponentCap tuned 2026-07-26 against the live
                      // Estoril+Kitzbuhel board: the four return components are highly
                      // correlated (a hot returner is up on all of them at once), so a
                      // 0.5 weight × 2pp per-component cap summed the four into the ±4
                      // total cap on 59% of fired sides — the blend collapsed to "±4"
                      // and lost its granularity. weight 0.2 / perComponentCap 1.25
                      // keeps the same ±4 over-cap guard but pins only ~10% of sides
                      // (median |nudge| ≈ 2.5pt), so the 4-component signal actually
                      // varies. maxDeltaPP unchanged; zero over-cap still guaranteed.
                      inTournament: { weight: 0.2, minRounds: 1, maxDeltaPP: 4, perComponentCap: 1.25,
                                      minSample: { ret1: 20, ret2: 15, break: 8, bpConv: 5 } } },
    // 11. Fatigue — recent workload + turnaround (TEN-8 reduced-scope build,
    //     founder spec 2026-07-25). Each player's fatigue "units" over a rolling
    //     10-day window = sets played (time-on-court proxy; no minutes feed
    //     exists) multiplied by four per-player load factors, then the
    //     player-gap maps to a probability-point band. Dropped inputs (minutes,
    //     weight, fitness) are NOT available and are honestly omitted.
    //       • surfaceMult    — physical toll of TODAY's court (clay grinds legs,
    //                          grass is gentle): the whole layer gap is scaled by
    //                          the current match surface.
    //       • shortTurnaround — 4+ matches in the window with at least one
    //                          back-to-back (<36h ≈ consecutive calendar days,
    //                          the finest granularity the date-only feed allows).
    //       • surfaceChange   — >=1 surface switch inside the window (adaptation
    //                          cost), today's surface included in the set.
    //       • travel          — an intercontinental move (>=7h UTC-offset gap)
    //                          from the player's previous window tournament to
    //                          today's, read from the VERIFIED tournamentUtcOffset
    //                          table below; SELF-HIDES (x1.0) when either venue is
    //                          unmapped — never a guessed location.
    //       • ageRecovery     — older players recover slower (integer age from
    //                          player-profiles). NOTE: the founder gave no age
    //                          curve, so these are honest CALIBRATION PLACEHOLDERS
    //                          flagged for his review, like every other weight here.
    //     Unit-gap -> pp bands (founder Option-C recalibration 2026-07-25,
    //     "widen-A"): <3u => 0, 3-6u => 1.0pp, 6-15u => 1.5pp, >=15u => 2.5pp
    //     (the maxMagnitude ceiling). The cap was moved from >=7u to >=15u and the
    //     clay/turnaround multipliers were trimmed (1.40 -> 1.25 / 1.20) so a
    //     clay-heavy board resolves mild/moderate/severe instead of saturating.
    //     Because the pp is chosen by band and never exceeds maxMagnitude, the
    //     layer is over-cap-proof by construction.
    fatigue:        { id: 11, maxMagnitude: 0.025, gated: false,
                      windowDays: 10,
                      // Recalibration TEN-8 2026-07-25 (founder Option C): reduced
                      // clay + turnaround multipliers so a clay-heavy board no longer
                      // saturates the cap, paired with the "widen-A" bands below.
                      surfaceMult: { Clay: 1.25, Hard: 1.00, Grass: 0.75 },
                      shortTurnaround: { minMatches: 4, restDaysThresh: 1, mult: 1.20 },
                      surfaceChangeMult: 1.20,
                      travelMult: 1.25,
                      travelTzGapH: 7,      // intercontinental = UTC-offset gap >= 7h
                      // older = slower recovery. PLACEHOLDER curve (founder to tune).
                      ageRecovery: [[33, 1.15], [30, 1.08], [0, 1.00]],
                      // net (surface-scaled) unit-gap -> pp. Ordered high-first.
                      // "widen-A" recalibration: 2.5pp cap now requires a >=15u gap
                      // (was 7u) so the ceiling is reserved for genuinely severe
                      // differentials; 1.5pp at >=6u, 1.0pp at >=3u give a real
                      // mild/moderate/severe spread instead of everything at the cap.
                      unitBands: [[15, 0.025], [6, 0.015], [3, 0.010]] },
    // 12. Weather / conditions — heat & wind vs style
    //     OFF (founder ruling TEN-304, 2026-09-27) until BOTH are in: the weather
    //     hour read at the real start (Europe/Berlin wall clock, not UTC) AND an
    //     indoor check. weather() honours this flag — flipping it is the switch.
    weather:        { id: 12, maxMagnitude: 0.03, gated: true },
    // 13. Format split — Bo5 ONLY (TEN-8 reduced-scope build, founder spec
    //     2026-07-25). Bo3 outputs zero. Per player: career Bo5 win% minus a
    //     career Bo3 baseline, sample-damped by Bo5 match count; the layer signal
    //     is the DIFFERENCE of the two players' damped over-performance (so both
    //     good / both bad nearly cancels, and the Slams-only field confound
    //     cancels in the head-to-head). Dampening tiers by Bo5 M: <10 hidden,
    //     10-19 x0.40, 20-29 x0.70, 30+ full. signalScale = net damped
    //     over-performance gap (pp) that reaches the full 2.5pp cap. maxMagnitude
    //     2.5pp. Elo-expected baseline is not built (no per-match opponent Elo in
    //     career-splits) — Bo3 career win% is the honest stand-in; see formatSplit()
    //     in adjustments.js for the flagged limits.
    formatSplit:    { id: 13, maxMagnitude: 0.025, gated: false,
                      minM: 10,
                      dampTiers: [[30, 1.00], [20, 0.70], [10, 0.40]],
                      signalScale: 25 },
    // 14. [REMOVED in Model v2.0] Court speed / altitude — deleted per the
    //    Stennisfy v2.0 rebuild (Step 1). Layer id 14 is retired (id not reused).
    //    The court-speed DATA field (m.courtSpeed) and its dashboard environment
    //    display are unaffected — only the model adjustment layer is gone. The
    //    altitudeMeters table below is retained for the future #9/#10 redesign.
    // 15. Under pressure — surface-ratings.json career index (founder 2026-11-26; was clutch-rating.json).
    //     Model v2.0 Phase-0: flat 3pp cap (was 2pp), no surface/altitude
    //     modifier. clutchIndex is a 0-100 pool-percentile, so `divisor` = 94
    //     (the widest REAL spread ~94) makes that extreme land at exactly the
    //     full 3pp cap; smaller gaps scale below it. Old /40 saturated any 40-pt
    //     gap to full. (Founder spec: div 94 so the max real gap reaches 3pp.)
    clutch:         { id: 15, maxMagnitude: 0.03, gated: false, divisor: 94 },
    // 16/17. Odds market movement — opening vs current (lowest influence).
    //     (H2H trend removed 2026-07 per review: redundant with H2H record #3.)
    //     Model v2.0 Phase-0 #17 upgrade: the raw Pinnacle vig-free shift is now
    //     sharpened by four honest filters before it contributes. Magnitude cap
    //     raised 0.015 -> 0.03 (3pp) per founder spec 2026-07-23: the sharpened
    //     signal earns the same 3pp headroom as clutch #15. The four filters below
    //     still gate WHEN it fires; the cap only bounds HOW FAR a confirmed move
    //     can push the price:
    //       (1) move-size threshold — a vig-free move under `minMove` is book
    //           noise and contributes 0 (dead-zone); above it, scaled to
    //           saturate at `fullMove`.
    //       (2) timing weight — a move that lands LATE (within `lateWindowHours`
    //           of the scheduled start) is sharper than early opening drift;
    //           an all-early move is discounted to `timingFloor`.
    //       (3) steam detection — cross-book agreement: when >= `steamMinBooks`
    //           books move the same direction it's steam (full weight); a lone
    //           Pinnacle move is discounted to `steamLoneMult`, partial to
    //           `steamMidMult`.
    //       (4) ATP-level gate — the layer is gated (contributes 0) below ATP
    //           main-tour level, where the market is too thin to trust.
    //     A missing pre-match line is surfaced as an explicit no-line flag
    //     (res.noLine) rather than a fake 0-move.
    //     DATA-BLOCKED: reverse-line-move (price moves opposite the public
    //     betting %) is NOT built — it needs public-betting/ticket %, which no
    //     feed we license carries. It is left as an honest gap, not faked.
    oddsMovement:   { id: 17, maxMagnitude: 0.03, gated: false,
                      minMove: 0.015,        // vig-free dead-zone (1.5pp)
                      fullMove: 0.08,        // vig-free move that saturates raw signal (8pp)
                      timingFloor: 0.6,      // weight when the whole move is at the open
                      lateWindowHours: 12,   // "late" = within this many hours of start
                      steamMinBooks: 3,      // books that must agree to confirm steam
                      steamLoneMult: 0.5,    // discount when only Pinnacle moved
                      steamMidMult: 0.8,     // discount for partial cross-book agreement
                      // Lead book (founder 2026-11-19): 'Bet105' = its chart line (Kibl stream); null = the legacy
                      // Pinnacle series (oddsMovement.books.Pinnacle, empty since the Oddspapi bet365 capture ended). Go-live switch.
                      // LIVE by founder ruling 2026-11-20 ("it's still not working… we have bet105 so base yourself on that").
                      lead: 'Bet105',
                      reverseLineMove: { available: false,
                        reason: 'needs public-betting/ticket %; no licensed feed carries it' } },
    // 18. Court speed record (founder 2026-11-19): last-52-week win rate at this event's court speed band minus the
    //     player's overall rate, shrunk by n / (n + shrinkK); 0 under minN band matches; (term1 − term2) / scale = signal.
    //     `gated` = the go-live switch (staged until the founder approves the backtest).
    courtSpeedRecord: { id: 18, maxMagnitude: 0.025, gated: true, minN: 5, shrinkK: 15, scale: 0.20 },
  },

  // Final clamp on adjusted probability so no single match is called a lock.
  // probFloor/probCeil are the *baseline* clamp; probCeilBothTop50 /
  // probCeilOneTop50 are the rank-tier ceilings applied on top (see model.js).
  probFloor: 0.05,
  probCeil: 0.98,
  // ---- Rank-tier probability ceiling (Model v2.0 Phase-0) ----
  // Stacked adjustment layers can push a win-prob high enough to manufacture
  // false market value. Cap the FAVOURITE (either side) by how strong the two
  // players' current ranks are. rankTierCutoff = the "top-N" boundary.
  //   both players in top-N        -> probCeilBothTop50 (elite vs elite is
  //                                    rarely a >85% lock)
  //   exactly one outside top-N    -> probCeilOneTop50
  //   both outside top-N           -> no tier cap; baseline probCeil applies
  rankTierCutoff: 50,
  probCeilBothTop50: 0.85,
  probCeilOneTop50: 0.90,

  // ---- Combined live-signal cap (Model v2.0 Phase-0) ----
  // Layers #8 (W/UE), #9 (serve) and #12 (weather) are "live reads": their
  // magnitudes sum to 8.5pp, so stacked they could move the price more than the
  // evidentiary weight of one strong in-match signal warrants. Their COMBINED
  // deltaP1 is clipped to +/- liveSignalCap BEFORE it enters the model; the
  // other 11 layers are untouched. Clip (not per-layer rescale) because only the
  // summed contribution feeds the price. Layers keyed by retained id, so this
  // stays correct regardless of display order.
  liveSignalCap: 0.07,
  liveSignalCapLayerIds: [8, 9, 12],

  // ---- Stage 3 calibration (Michael 2026-11-02: "Soften (T 1.3)") ------
  // The model's fair probability is too extreme: favourites rated too high, underdogs too low (backtest of the frozen
  // pre-match prices 23 Jul – 1 Nov: model 62% → won 58%, 77% → 72%, 21% → 25%). Temperature scaling pulls it toward
  // 50%: fairP1 = sigmoid(logit(adjustedP1) / temperature). T fitted on Jul–Sep (608 matches, log-loss), tested on
  // Oct–Nov (189 matches never used in the fit): log-loss 0.6442 → 0.6398. ONE switch. LIVE by founder ruling on the
  // go-live report (2026-11-02: "Yes let's go!"; report: last 30 days log-loss 0.6467 → 0.6417, 87 of 386 Sharp Value
  // flags changed); rollback = enabled false, one commit.
  calibration: {
    enabled: true,
    temperature: 1.3,
    // Founder 2026-11-27: a price the rank-tier ceiling capped is not calibrated again (model.js). Backtest, 693 settled
    // matches 23 Jul – 26 Nov: the 30 capped ones won ~88%; log-loss on them 0.3989 -> 0.3922, overall 0.6333 -> 0.6330.
    skipCapped: true,
  },

  // ---- Best of 3 -> best of 5 conversion (founder 2026-11-26: "Add the set conversion") ----
  // The engine prices a best-of-3 probability p3; on a best-of-5 match it becomes p5 through one per-set probability
  // s (sets independent): p3 = s²(3 − 2s), p5 = s³(10 − 15s + 6s²) (85% -> 90.2%, 76.5% -> 81.6%). A best-of-5 market
  // anchor is turned into its best-of-3 equivalent before the blend; ceiling and calibration run in best-of-3 terms;
  // the converted figure is the price (model.js). ONE switch; rollback = enabled false, one commit.
  formatConversion: {
    enabled: true,
  },

  // ---- Stage 3: value detection --------------------------------------
  value: {
    // Edge = fairProb - marketImplied (vig-removed). Flag thresholds:
    // Owner 2026-12-13: 3 → 5 pts. Replay 19 Jul-21 Nov 2026: the 164 picks at 3-5 pts returned +0.2% (±21.2) and
    // Pinnacle's close did not move toward them (+0.02 pts); from 5 pts it moved +0.85 pts (±0.48, 146 picks).
    sharpEdge: 0.05,   // >= 5% edge vs Pinnacle (vig-removed) => Sharp Value
    softEdge: 0.05,    // >= 5% edge vs best soft book price   => Soft Book Value
    // Books treated as "sharp" for the fair-market reference
    sharpBooks: ['Pinnacle', 'Pncl'],
    // Founder 2026-11-27: on a match the rank-tier ceiling capped, the underdog gets no value flag (model.js) — his chance
    // there is the ceiling's leftover, not a measurement (A. Fery 4.80 v A. Zverev 1.26, 26 Nov, flagged at 11.00).
    noCappedUnderdogFlag: true,
    // Owner 2026-12-12: a run with no Pinnacle anchor (state 1 or 3) carries no value flag at all.
    flagsNeedPinnacle: true,
  },

  // ---- Stage 4: AI match summary (Claude) ----------------------------
  // Optional layer. It NEVER runs inside runModel() (that stays pure/sync).
  // summary.js reads these + ANTHROPIC_API_KEY from the environment and
  // no-ops cleanly when the key or SDK is absent (R&D-safe: the engine runs
  // with or without it). No key is ever hard-coded here.
  summary: {
    enabled: false,              // OFF — founder TEN-418 card 7a80b6fe (2026-10-10): analysis off for now; no Claude calls
    model: 'claude-opus-4-6',    // default per platform guidance
    maxTokens: 1600,             // TEN-418: five paragraphs (~350 words) plus adaptive thinking; 700 cut them short
    thinking: 'adaptive',        // 'adaptive' | 'off' — adaptive for nuanced reads
    // How many of the strongest applied adjustments to hand the model.
    topAdjustments: 6,
    // Env var names (documented so Michael can see exactly what is read).
    apiKeyEnv: 'ANTHROPIC_API_KEY',
  },

  // ---- Misc ----------------------------------------------------------
  // Tours played best-of-5 (Grand Slams). Everything else Bo3.
  bestOf5Tours: ['Australian Open', 'Roland Garros', 'French Open', 'Wimbledon', 'US Open'],

  // Venue altitude reference (metres above sea level) — factual geographic
  // data. The court-speed/altitude adjustment layer that consumed this was
  // removed in Model v2.0 (Step 1); this table is retained for the planned
  // #9/#10 surface-speed × altitude redesign. Keyed by a substring of the
  // tournament name (case-insensitive). Used two ways: (a) if matches.json has
  // no courtSpeed.altitude for the current match, look it up here; (b) to score
  // a player's historical win-rate at high-altitude events (>350 m) from their
  // recent-form tournament names. Extend this list as Michael confirms venues —
  // only add real, verifiable altitudes here (never a guess).
  altitudeMeters: {
    'quito': 2850,
    'bogota': 2640,
    'gstaad': 1050,
    'kitzbuhel': 762,
    'kitzbühel': 762,
    'sao paulo': 760,
    'madrid': 667,
    'santiago': 570,
    'munich': 520,
    'marrakech': 466,
    'cordoba': 425,
  },
  // Altitude threshold (metres) at/above which a venue is treated as "altitude"
  // and the altitude-affinity dimension of the court-speed layer activates.
  altitudeThresholdM: 350,

  // Tournament UTC offset (standard/non-DST hours from UTC) — factual geographic
  // data, used ONLY by the Fatigue layer (#11) to detect an intercontinental
  // travel leg (>= travelTzGapH hours between a player's previous window
  // tournament and today's). Keyed by a case-insensitive substring of the
  // tournament name (the `tour` field on matches.json and the `tournament` field
  // on recentForm), same lookup style as altitudeMeters. DST is ignored on
  // purpose: the intercontinental threshold (7h) is far coarser than any +/-1h
  // seasonal shift, so a standard offset is sufficient and never fabricated.
  // A tournament NOT in this table self-hides the travel factor (x1.0) — the
  // layer degrades honestly rather than guessing a location. Extend as Michael
  // confirms venues (only real, verifiable offsets).
  tournamentUtcOffset: {
    // --- Europe (UK/Portugal 0; most of the continent +1; east +2) ---
    'wimbledon': 0, 'london': 0, 'queen': 0, 'eastbourne': 0, 'nottingham': 0,
    'birmingham': 0, 'ilkley': 0, 'surbiton': 0, 'estoril': 0, 'oeiras': 0,
    'lisbon': 0, 'dublin': 0,
    'french open': 1, 'roland garros': 1, 'paris': 1, 'metz': 1, 'lille': 1,
    'pau': 1, 'montpellier': 1, 'marseille': 1, 'lyon': 1, 'nice': 1, 'bordeaux': 1,
    'madrid': 1, 'barcelona': 1, 'valencia': 1, 'murcia': 1, 'marbella': 1,
    'mallorca': 1, 'marrakech': 1, 'casablanca': 1,
    'rome': 1, 'monte carlo': 1, 'monte-carlo': 1, 'turin': 1, 'monza': 1,
    'milan': 1, 'florence': 1, 'parma': 1, 'cagliari': 1, 'napoli': 1, 'sardinia': 1,
    'hamburg': 1, 'munich': 1, 'halle': 1, 'stuttgart': 1, 'cologne': 1,
    'dusseldorf': 1, 'kitzbuhel': 1, 'kitzbühel': 1, 'vienna': 1, 'gstaad': 1,
    'geneva': 1, 'basel': 1, 'st. polten': 1, 'st. pölten': 1,
    'rotterdam': 1, "'s-hertogenbosch": 1, 'antwerp': 1, 'brussels': 1,
    'bastad': 1, 'båstad': 1, 'stockholm': 1, 'copenhagen': 1, 'oslo': 1,
    'belgrade': 1, 'zagreb': 1, 'umag': 1,
    'bucharest': 2, 'sofia': 2, 'brasov': 2, 'iasi': 2, 'cluj': 2, 'athens': 2,
    // --- Middle East / West Asia ---
    'tel aviv': 2, 'doha': 3, 'manama': 3, 'riyadh': 3, 'dubai': 4, 'abu dhabi': 4,
    'astana': 5, 'almaty': 5, 'nur-sultan': 5,
    // --- South Asia / SE Asia / East Asia ---
    'chennai': 5.5, 'pune': 5.5, 'new delhi': 5.5, 'bangkok': 7, 'jakarta': 7,
    'singapore': 8, 'kuala lumpur': 8, 'beijing': 8, 'shanghai': 8, 'chengdu': 8,
    'zhuhai': 8, 'shenzhen': 8, 'hangzhou': 8, 'hong kong': 8, 'taipei': 8,
    'tokyo': 9, 'osaka': 9, 'seoul': 9,
    // --- Oceania ---
    'perth': 8, 'adelaide': 10.5, 'brisbane': 10, 'australian open': 11,
    'melbourne': 11, 'sydney': 11, 'canberra': 11, 'hobart': 11, 'auckland': 13,
    // --- North America (US Eastern -5 winter / -4 summer; here summer baseline
    //     for the July-September hard swing) ---
    'us open': -4, 'new york': -4, 'flushing': -4, 'washington': -4, 'newport': -4,
    'atlanta': -4, 'cincinnati': -4, 'winston': -5, 'chicago': -5, 'dallas': -5,
    'houston': -5, 'delray beach': -5, 'indian wells': -7, 'san diego': -7,
    'los cabos': -7, 'acapulco': -6, 'montreal': -4, 'toronto': -4,
    // --- Latin America ---
    'buenos aires': -3, 'cordoba': -3, 'córdoba': -3, 'rio de janeiro': -3,
    'sao paulo': -3, 'são paulo': -3, 'montevideo': -3, 'santiago': -4,
    'quito': -5, 'bogota': -5, 'bogotá': -5, 'lima': -5, 'cali': -5,
  },

  // Recent-form window sizes
  recentFormN: 5,       // last-5 for the form signal
  fatigueWindowDays: 14, // rolling load window

  // Market reference: matches.json `time` is VENUE-LOCAL. To find the
  // pre-match (closing) Pinnacle line we only trust ticks at/before the
  // scheduled start. This buffer (hours) is subtracted from the start parsed
  // as UTC to absorb the local->UTC offset for European venues (+1/+2), so we
  // never pick up in-play ticks. Tune if non-European tours are added.
  marketCutoffBufferHours: 3,
  // Backstop: reject a "current" tick whose vig-free prob has moved more than
  // this from the opening — a pre-match line essentially never moves this far,
  // so such a jump means the tick is in-play.
  maxPreMatchMove: 0.35,
};
