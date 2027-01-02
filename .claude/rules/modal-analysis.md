# Match analysis modal — TEN-312 rebuild rulings (founder, 2026-09-28)

Applies to the whole Match analysis modal (`openAnalysisModal` and every tab builder in
`bsp-consult-dashboard.html`) as it is rebuilt against `design_handoff_match_analysis_v1`
(`Match Analysis Progression v1.dc.html`), plus the pipeline records and player-profile figures it shares.
Phase 0 evidence: TEN-312 documents `phase0-report`, `phase0-a` … `phase0-f`. Tab-specific rulings stay in
`modal-form-h2h.md`, `modal-market-edge.md`, `modal-weather.md`, `modal-overview.md`,
`modal-key-factors.md`, `modal-match-stats.md`, `modal-news.md`, `modal-progression.md`, `modal-playing-style.md` and `odds.md`; where one of those conflicts with this file,
this file wins.

## Build order (founder 2026-09-28, TEN-312 comments 8574fb97 + 940d7634)
- **Priority: finish all 12 tabs** (TEN-330 … TEN-341), built, matched to the design file, wired to real data and live.
  Everything else is secondary.
- **Phase 1** = frame + one token file + per-tab lazy fetch + one merged match stats sheet with real stats + shared
  components + fixture harness / pixel diff (TEN-314).
- **Tabs wait only on their data prerequisite, never on queue order** (founder 2026-09-29, TEN-312 c288de06 +
  bbe5c072): Tournament (starts at once; Roland Garros court speed dashed until TEN-321 lands), Overview (TEN-324),
  Market edge (TEN-325), Match Stats (TEN-318), Progression (TEN-327a), Playing style (TEN-328), then Key factors
  (`v.o` only) after Playing style. **Test:** no tab ticket's `blockedBy` holds another tab ticket, except Key factors
  ← Playing style.
- **In parallel, as soon as Phase 1 lands:** News, Odds and Weather. They have no data prerequisite beyond Phase 1.
- The Edge model re-fit (TEN-345, split from TEN-327) was approved by the founder (2026-09-28, TEN-314 70fb039e)
  and ships on its own ticket; it **blocks no tab**.

## Definition of done — per tab (every item required)
1. Every element in the design file for that tab is built. Nothing is skipped silently.
2. Fixture pixel diff against the design file rendered in Chromium at 1296 px: diff % per state and per pop-up, diff images
   attached, **zero structural differences**.
3. Real data wired. Dashes plus a note where data is missing. The §5 gate applies to every rate.
4. The review switchers and SAMPLE chips are gone, and no seeded data is in the bundle.
5. Deployed and verified on the live URL with a **real match**, not the demo.
6. Night and Day screenshots from the deployed site posted to the founder.
7. A list of every parked element and design gap, each with its reason.
8. **One sheet, one shell, one tooltip** (2026-11-23 rebuild, `design_handoff_match_analysis_2026-11-23`; replaces the
   2026-09-29 "rows through `maMatchRowsHtml`, pop-ups through `maPopFrame`" — each tab now draws the design's own rows):
   every match row, dot and cell opens the ONE match stats sheet (`fhOpenSheet` / `maRowOnclick`); every opened box uses
   the ONE shell `popShell` (`match-analysis-v2.js`: `ma-pop-overlay` + `ma-pop-x`, so Esc closes the topmost box through
   the `ma-pop` layer, never the whole modal); no tab-local renderer is left in `bsp-consult-dashboard.html` (the tab
   builders are one-line delegates to `match-analysis-v2.js`). The "?" help is the native `title`, as the design draws it
   (STEP1 report item 8); the positioned shared tooltip (`data-aotip`, `initAOddsTips`) stays where a rule names it: the
   Odds Market / No-vig hints (founder Q23), the Weather day cards (Q22) and the H2H "+N" style hints.
   **Test:** a grep finds no tab-local row renderer in the dashboard; every row's onclick opens the sheet; Esc on an
   opened box leaves the modal open.
   **Owner 2026-12-01 (design pass in chat, approved from Before / After pictures: "I agree on all"; newer than the
   native-`title` line above and than every "pp" / "pt" wording in the modal rules):**
   (1) every "?" (`help()`, class `ma2-q`) opens the click box "How to read this", one sentence per line — the page's
   one handler and box (`.sm-q, .ma2-q` → `.sm-qbox`, z-index 110 so it sits above the modal; it opens rightwards from
   the mark); the `title` stays as the text source and is taken off on hover; a click anywhere or a scroll closes it.
   (2) a member reads " pts", never "pp" or "pt": Edge (Market edge row, band tiles, Key factors tile — there "pts"
   sits small beside the figure on one line), "Against all", the Model box gaps and net adjustment, "x.x pts vs tour
   avg" / "x.x pts tour", the Tournament Backing tile "+Y.Y pts vs market"; the Market edge Edge column is 68px.
   (3) nothing cut off: a Key factors hot-line label and the Tournament tiles' sub-line wrap instead of ending in "…";
   the Recent form Hot lines block sits under the stats (not pushed to the bottom) so both players' lists start level.
   (4) the opponent's price column is headed "Opp." everywhere in the modal (never "Opp"); the Key factors Odds box
   writes the book "Bet365" also for the match's own stored price; the Key factors DNA row's native hover breaks its
   lines (never a literal "<br>" or "&gt;").
   **Test:** the `helps()` readers in `test-ten310` / `test-ten336` find the help only with `class="ma2-q"`; the "pts"
   pins in `test-ten314-gate`, `test-ten332`, `test-ten336`, `test-ten341`. Not changed: the profile's own wording
   (`player-profile-v2.js`, "+Y.Ypt vs market").

- **Undrawn states** (TEN-312 `design-gaps`) never block a tab: use the nearest existing pattern in the design file, mark
  the code `// DESIGN GAP Gn`, and list it in the tab report. Never invent a new visual pattern. The TEN-312
  `design-gaps` document goes to Claude Design (founder 2026-09-29): one row per gap with where it is, what's missing,
  the interim and a deployed-site screenshot, kept current; when a drawing comes back, the interim is swapped for it.
- **No silent stalls** (founder 2026-09-29, TEN-312 bbe5c072 §3): every 2 hours every open TEN-312 child ticket is
  checked (routine "TEN-312 stall sweep"); one that is `in_progress` or `todo` with no run in the last 2 hours is
  **restarted**, not just reported (founder 2026-09-29, 5dd79b7e). Only a ticket with a scheduled monitor, a review
  path or a founder park (TEN-315, the site-wide theme, until the review pack is reviewed) is flagged instead.
  Internal only, no new outbound channel.
- **Estimate discipline:** the accepted estimate is all 12 live 29 Sep 20:00–23:00Z. A slip of more than 2 hours gets
  one line on TEN-312 with the cause and the new time.
- **TEN-312 is done** when all 12 tabs are live and pass all 8 DoD items, TEN-349, TEN-350 and TEN-352 are closed, and the
  single review pack is posted on TEN-312.
- **An element that needs a founder ruling** is parked alone, as a dash with a note. The rest of the tab ships. A tab
  never waits whole on one decision, and nobody stops mid-queue for the founder: every open question is collected into
  **one card at the end** (founder 2026-09-29).
- **Batching:** when the lane is the bottleneck, compatible tab commits land together in one lane cycle.
- **Review pack when all 12 are live** (founder 2026-09-29): (1) the status table `tab · ticket · live commit ·
  pixel-diff % · parked items · design gaps`; (2) Night/Day screenshots of every tab and pop-up from the deployed site;
  (3) the single card of open questions.
- **Reporting:** every tab update leads with one row
  `tab · ticket · status (queued/building/diff/wiring/live) · pixel-diff % · parked items · blocker`.
- **Core-data changes wait on the pre-publish reconcile gate (TEN-329, landed `9394f7db`).**

## Palette (D1)
- **The modal is coloured like every other surface: from `tokens.css`** (founder TEN-376, 2026-10-03 — the modal's own
  Night 24b / Day 26f file `match-analysis-tokens.css`, its `--ma-*` tokens and the U1–U24 mappings are retired). It
  follows the one site theme (`data-theme` on `<html>`, `theme.js`); `maSetTheme` / `maApplyTheme` delegate to it.
  All rules — surfaces, three greys, blue = fills, green/red = signed only, neutral surfaces, 1px edges — are
  `.claude/rules/foundation.md`. **Test:** `tools/lint-raw-colours.mjs` finds no raw colour in the modal's builders,
  and switching the theme re-colours every open modal surface without a reload.
- **No figure without a count** (founder, same comment). **The event hold rate** (founder Q9, 2026-09-30) = service
  games held ÷ service games played at this event, from **our own box scores over every edition on file**
  (`event-hold.json`, built by `build-event-hold.js` from `boxscore-archive/` in every pipeline run), n = service games,
  both players, **main draw only** (defect brief 2026-10-24 item 5, replacing "qualifying included"): the feed's own
  qualifying flag decides (`q` on the entry, else `boxscore-qualifying.json`; team events and the Finals carry none and
  count). A card reads its event by `m.tournamentKey` (item 4) and falls back to the cleaned name only without one, so a
  city's other event (clay Lyon 2024 for indoor-hard Lyon 2026) is never read. The Tournament tab (header meta cell) and Key
  factors' Tournament card print the same cell (`trHoldHtml`); its tooltip always states n. It replaces the
  court-conditions sheet's count-less `COURT_CONDITIONS.serviceHold`, which no modal surface prints. No box score for
  the event → "—" with the reason. **Test:** `test-ten341-key-factors.mjs` "Q9" (Key factors = the Tournament tab,
  n in the tooltip; mutations: Key factors back on the count-less dash, the window cut to recent seasons) and
  `tools/test-ten368-event-hold.js` (the builder).

## Players and avatars (D4, D5)
- **Both players are neutral on every tab, Odds included** (TEN-380, measured on OFFICIAL VERSION 1): both names, both
  header prices and both players' key figures are white (`--text`); a series that must tell the two apart uses the
  chart rule (lead / second), never the link blue. **Test:** no player name, sparkline, chart line or pop-up square takes
  the link blue, and the header's player-B name and price read `--text` (`test-ten303-colours.mjs`).
- **Avatars = ATP photos from `player-atp-aliases.json`, monogram fallback**, in the header and the match stats
  sheet, **inside the design's ring and size geometry** (header 40px, sheet 56px, ring as designed).
  **Test:** a player with an alias renders an `<img>` from the one resolver (`playerPhotoUrl`) at the design's size and ring; one
  without renders the monogram in the same ring.

## Opening tab (founder step 3, TEN-380 README §1, 2026-10-03; replaces Q26 "always opens on Key factors")
- **The modal always opens on Odds**, as the reference does. There is no last-used-tab memory. An explicit link to a
  tab (`openAnalysisModal(id, tab)`) still opens that tab. **Test:** `test-ten314-modal-frame.mjs` "TEN-380" (open,
  switch to Key factors, reopen: Odds; an explicit tab still opens; mutations in `tools/test-ten341-mutants.js`: the
  last-used tab restored, the default back on Key factors).

## Header and footer (founder 2026-09-28, TEN-314 card answered in TEN-312 comment c1883bb0)
- **Not-completed, not-live match:** the design's centred matchup strip (avatars, names, price pills).
- **Live / suspended match:** keep the **sets-won pills and the live bar** (the design draws no live state; logged as a
  design gap on TEN-312 document `design-gaps`). Don't invent new design for it.
- **Completed match** (founder TEN-380 review item 5, 2026-10-04; replaces 2026-09-28 "nothing in the header centre"): the
  matchup strip stays (avatars, names), its pills the **card book's close** (`_mcCardCloseOf`, the same one book as the card;
  a missing close is "—", never another book); still **no sets score** beside the subtitle — the result lives on Match Stats.
- **Prices on every surface are the card's one book** (founder TEN-380 review item 4, ruling 15): the header (= Market edge's
  "today"), Key factors' Odds box and the Odds Match Winner tile all print the match card's pair — `_mcNowPair` (the card
  state's book, its stream tick when newer) and that book's own Open — never `m.bestOdds` or another book. **Test:**
  `test-ten310-market-edge.mjs` (header = card pair, never bestOdds), `test-ten303-odds-tab.mjs` "review item 4" (KF box =
  tile).
- **Round names are ours** (review item 5): the subtitle and the match stats sheet read `maRoundName` — 1/16-finals → R32,
  1/8-finals → R16, 1/4 → Quarter-finals, 1/2 → Semi-finals; anything else as the feed writes it. **Test:**
  `test-ten314-sheet.mjs` "review item 5".
- **A qualifying match is named as qualifying everywhere** (founder 2027-01-02): the feed calls qualifying rounds
  "Semi-finals" / "Final", so the modal subtitle and the match stats sheet (`maRoundOf`), the Tournament tab's Round cell
  (`trRoundWords`), Progression (`pgModel`: no main-draw road) and Live (`roundOf`, the feed's own flag) print the board
  card's label (`mxRoundLabel`: Q1 / Q2 / Qualifying). **Test:** is a feed round word shown on a qualifying match? Then it
  is wrong — `tools/test-board-qualifying.js` (four mutants).
- **No footer line.** "All stats are updated live…" is removed (it isn't true and isn't in the design). If a real data
  timestamp exists for the open match, show "Updated X min ago"; otherwise show nothing. **Test:** the modal contains no
  "All stats are updated live" text.

## Download report (D7)
- **Removed** (founder 2026-11-23, design README: the rail has no Download report). `printAnalysisReport` is no longer
  reachable from the box. **Test:** the side list has no "Download report" item.

## Sample-size gate (D2) — one gate, `tourxSampleGate`
- **Counts always show** ("5 of 7", "3 of 3", W–L). **Percentages / rates** go through `tourxSampleGate` (dash)
  and nothing else: n ≥ 10 full · n 5–9 greyed + "small sample" note · n < 5 no % (W–L or count only) ·
  n = 0 "—". **Test:** a fixture with n = 0, 3, 7, 12 renders "—", count only, greyed + note, full — on every tab.
- **Hot lines** need ≥ 3 eligible matches (`FH_HOT_MIN_ELIGIBLE`) to **appear**; the % beside a line follows the
  gate (a "3 of 3" line shows no %).
- The Market edge floor (`ME_THIN_FLOOR = 5`) and Form `THIN = 5` keep their n < 5 behaviour and **gain the 5–9
  grey tier** through the same gate.
- **Never render `0%`, `0.0%` or `NaN%` at n = 0** (design sites: Tournament W–L tile, Overview career/surface/
  season %, sheet `pct` helper, Playing style personal record). **Test:** n = 0 renders "—".
- **Small-sample chip:** shown for every n 1–9 per the gate, not only `n === 2` (design L4346 and dash
  `fhH2hRecCard` both wrong). **Test:** n = 1, 3, 9 show it; n = 10 doesn't.
- **Exceptions to the gate (founder 2026-09-29, TEN-312 card):**
  - **H2H record tug bar** is drawn at any n ≥ 1, as the design draws it (a 2–1 record fills 67/33). The numbers
    beside it still follow the gate. **Test:** a 2–1 H2H renders the bar at 67/33 and no %.
  - **Market edge "Needs"** is not gated: it is derived from prices, not a sample rate.
  - **Archetype-matrix %** is not gated here (its own upstream floor applies). The **event hold rate** is not
    gated, but its tooltip always shows its n (service games) — no figure without a count (founder 2026-09-28,
    TEN-314 70fb039e; the rate itself: Palette, "No figure without a count", founder Q9). **Test:** the hold rate's
    tooltip states n; an event with no box score shows "—", never a %.
  - In narrow table cells the 5–9 "small sample" note is a hover note plus a footnote, not inline text.

## Match stats sheet — every tab
- **Every match row, dot and cell opens the one sheet**, on every tab, Market edge included (its "stats on file"
  click condition is dropped). The header (meta, score, set chips, closing odds) is always wired from match data;
  where stats don't exist (pre-2024, ITF, events without W/UE) the stat sections show "—" plus "Match stats not
  available for this match" (10.5px, faint). **Test:** a pre-2024 row opens a sheet with a wired header and the note.
- **Date format** in the sheet is exactly the design file's (founder 2026-09-29). DF mkSheet L4856 prints its source's
  date: a Form row `DD.MM` (P1 "Washington · Hard · R16 · 18.07"); every other list `DD.MM.YY` (Tournament L2609,
  Overview L3140, Market edge L3411, H2H L4481, Progression L4043, Playing style L3639); the Match Stats tab's inline
  copy the long date ("Jul 20, 2026", DF L4881). **Test:** `test-ten314-sheet.mjs`.
- **Sheet scopes in the pixel diff:** Match, Set N and Point-by-point are each diffed against the design file, fed
  through **our real stats model**, not only the demo numbers. Required before TEN-338 Match Stats is done.
- **Design exception — Key stats bars:** the bars keep the 2026-09-24 rule (`modal-form-h2h.md` "Bars — one rule",
  `fhStatBarWidth`), not the design's share-of-total. Deliberate; the pixel diff reports it as ruled, not structural.
- **Design exception — point order (Q5, founder 2026-09-29, TEN-312 bbe5c072):** the point log follows the **header's
  player order**, as Flashscore does (the 2026-09-24 ruling kept); the serve ball marks the server. The file writes each
  point server first; we don't. **Test:** on a game player B serves, the running score reads A's points first.
- **Design follows the data (founder 2026-09-29):** where the design file contradicts its own numbers, our counts win and
  each case is a logged design exception, not a divergence: (1) 1st serve % drawn 58.8% against its 38/65 = 58.5%;
  (2) its pressure-points figure, which matches none of its counts; (3) LOST SERVE tags that disagree with its own running
  score in 11 of 20 games. **Test:** every sheet % equals its own count ratio; LOST SERVE appears exactly on games the
  server lost.

## Metrics with no formula before TEN-312 (D6)
- **Per-tournament "+Y.Y pts vs market"** (worded "pts" in the modal, owner 2026-12-01; the figure is unchanged) = the player-scope rule (`build-market-edge.js` `summarise`: actual win %
  − mean de-vigged implied %) applied to that player's rows at the event, **n ≥ 5**, prices from the **one Database
  join** (`trModelOf`, `bsp-consult-dashboard.html` — the rows the Backing tile sums: Pinnacle closing, else Bet365
  closing, per match, the source-by-period rule in `odds.md` "Pinnacle closing source by period"; founder F6,
  2026-10-14, supersedes "prices in the R8 book order (`FH_BOOK_ORDER`)", which the 2026-10-08/09 join rulings had
  already retired on this tab and the profile). n < 5 → "—". **Test:** a fixture event with 5 priced rows reproduces
  `summarise`.
- **Surface Elo:** there is no 52-week or career Surface Elo (`ratings.md`). The DNA radar's Surface Elo axis
  shows the **current** surface Elo on both views, labelled "current". **Test:** switching the DNA window does not
  change the Elo axis value.
- **DNA windows: Last 52 weeks · Career** (founder 2026-11-27; Career = surface-ratings `career`, as the H2H page — `modal-playing-style.md`).
- **DNA percentiles are true percentiles** (rank within the stated population), not the p2–p98 linear rescale;
  a tooltip states the population and n. **Test:** exactly one player per axis/scope/surface sits at the top
  rank, and the tooltip's n equals the population size.

## Defaults and scope (N1, N5, N7, N8, N9, N10)
- **N1:** H2H opens on **All** surfaces; Form opens on **today's surface**.
- **N5:** Tournament **Backing** prices each match Pinnacle closing, else Bet365 closing — on the ONE Database join
  since the founder rulings of 2026-10-08 (profile, Head to Head) and 2026-10-09 (this tab); see "Tournament tab → Prices"
  below. The closes shard (`match-closes/`) and its R8 picker no longer price anything on this tab.
- **N6:** Tournament / profile edition lists show **only editions the player actually entered**. No edition header is
  synthesised from a gap year (the old `withdrew` fill in `bsp-pipeline.js` minted "Withdrawal" for editions never
  held). **Test:** a player with editions 2019 and 2022 shows no 2020/2021 header. *Reversed in part (founder
  2026-10-22):* an edition he entered and left by a walkover given IS listed, with its walkover row and the round
  reached (Griekspoor, Vienna 2025 = QF) — see "Walkovers and retirements — every tab".
- **N7:** Tournament W–L is **main draw only** — qualifying rows are filtered out.
- **N8 (superseded by founder ruling 2026-10-18, item 3):** Challenger, qualifying and ITF rows take the master join's price like
  every other match (`odds.md` "The lower levels in the master"); a dash only where the join holds none.
- **N9:** News empty state = the file's copy: "No recent news for {A} or {B}." + "View all news →".
  `SAMPLE_NEWS` and the sample fallback are deleted, never hidden.
- **N10:** the Key factors "Dimension edge" card and the radar use the **5-axis DNA** data, because we hold that data
  ourselves (our own api-tennis box scores). The licence is not a blocker: the Tennis Abstract agreement covers the
  MCP / Sackmann data (founder 2026-11-18, `CLAUDE.md` "Tennis Abstract licence"). **Test:** the modal never fetches
  `style-radar.json`.

## Tournament tab (TEN-332, built 2026-09-29)
- **Structure = the design file** (DF L216–331, `tournamentFor` / `tourRecFor`): header card (tile, name, location, surface
  as neutral text, four meta cells), the "Show court speed & market" toggle opening the **inline** panel (speed gauge,
  seven-season trend, two ROI cards, favourite reliability), the ROI cards opening the **Database page embedded**
  (`DatabaseTab.mount`, reused as built, mounted on `<body>` so the modal's `.modal button` rule cannot restyle it), and
  "Record at X": per player five tiles + the shared rows (`maMatchRowsHtml`), one group per edition
  ("X YYYY" + result · W–L), every row a registered sheet row (`fhOpenSheet`).
- **The event is printed by its ONE name** (TEN-402 r3, founder 2026-10-09 "one tournament name per event, site-wide";
  `h2h.md` "One tournament name"): `trName(m)` = `sfEventName` of the feed name — the header title and tile letter,
  "Record at X", the edition headers "X YYYY", the empty line, the hold-rate tip and the ROI overlay title / chip; Key
  factors' Tournament card title and record tip; the modal subtitle (`aContextLine`, "Shanghai Masters · R64 · 12:00");
  Progression's header and lines; Weather's "Court speed · X" line. An ATP 250 keeps its city ("Chengdu"). The location
  line stays the venue ("Shanghai, CN"). `trClean(m)` stays the DATA name: the hold-rate lookup, the catalog match, the
  career-history join names, `trKeyOf`. **Apply:** on a Shanghai match every event word on every tab reads "Shanghai
  Masters" except the location / weather city, and the tiles, rows and prices equal the same tab before the rename.
  **Test:** `test-ten402-r2n.mjs` r3.1, `test-ten332-tournament.mjs` (Washington Open), `test-ten341-key-factors.mjs`
  (Swiss Indoors), `test-ten304-weather-tab.mjs` (Chengdu).
- **Display (founder step 3, TEN-380, measured on OFFICIAL VERSION 1):** header card `--card` + `--edge-6`; the surface is a
  chip ("Hard court", `--selected` + `--line`); meta values in IBM Plex Mono, the current cell (Round) on `--inner`; the
  "Show court speed & market" toggle is plain text with white words; ROI values are `--text` (a value's colour never follows
  its gap to the tour average — the "−3.7% drawn green" bug); favourite reliability = `--bar` on `--track`; record rows on the
  shared README §5 grid with a "Score" head. No tooltip may widen the column (the Backing tooltip opens leftwards).
  Charts (founder TEN-380 Q2, 2026-10-03): the court-speed bar is flat `--white-bar` with a white knob (README §11; no
  gradient, no blue); the seven-season trend is a line only on dotted horizontal guides (`--viz-guide`, dash 2 6), no area
  fill, no vertical ticks. **Test:** `test-ten332-tournament.mjs` "TEN-380" + the Q2 mutants in `tools/test-ten332-mutants.js`.
- **Data:** editions = `m.p?TournamentHistory` (pipeline; main draw only, N7; walkover rows listed, never counted, 2026-10-22;
  only editions entered, N6). Set scores from `career-history/{key}.json` joined by event key, else season + opponent + result (exactly one row).
  Prices: the one Database join (see "Prices" below). Header / panel from `m.venue`, `m.courtSpeed`
  (N4 label = `courtSpeed.category`, never re-banded in the tab) and `tournament-market.json`.
- **Backing** = flat 1u over the rows the Database join prices; a retirement settles on Pinnacle rules (2026-10-22,
  the note from `MarketEdgeCore.RET_SETTLE_NOTE` in the tile's tooltip). **"vs market"** (D6) = win rate − mean de-vigged implied rate,
  n ≥ 5 priced, 5–9 greyed. Units show at any priced n.
- **Result label** per edition: "Won" (won the final) · the round lost in the feed's words ("Quarter-final", "Round of 16")
  · "In progress" (this event, this year, last match a win; DESIGN GAP G17) · "<round> · w/o" (reached unplayed).
- **Not drawn:** the reading paragraph (DF L231) is dropped (founder Q11, 2026-09-30): no node, no heading and no
  reserved space until the founder sends copy; synthesised "Withdrawal" headers (N6). **Test:** `test-ten332-tournament.mjs`
  "Q11" (no paragraph node; the header card ends at its meta grid).
- **Hold rate:** a fifth header meta cell (DESIGN GAP G43: the file draws no hold rate on this tab), the event hold
  rate of Palette "No figure without a count" (founder Q9).
- **Court-speed trend** (defect brief 2026-10-24 item 6, replacing "2020–2026 as drawn"): the axis is exactly the seasons
  the court-conditions sheet can hold, `TR_SPEED_YEARS` = 2023–2025, with its header span built from that array. A season the
  sheet leaves empty is a dash; a hole breaks the line; the delta states the real span. **Test:** is there an axis slot that
  can never carry a value? Then it is wrong. Divergence: the design file draws 2020–2026 over placeholder values. Roland Garros speed and altitude dash with the
  TEN-321 note until its key lands.
- **Prices — ONE join with the player profile and Head to Head (founder ruling 2026-10-09, TEN-402 card 7bc622d5,
  "same join"; supersedes the 2026-10-08 "this tab keeps its own R8 closes join").** Every price the tab shows — each
  row's H / A and its B mark, the "Closing odds · Pinnacle, Bet365 where missing (N)" line, the Backing tile's units,
  "N priced" and "vs market" — comes from the Database join: `database-yield.json` rows plus the retirements behind its
  flag (`DatabaseTab.priceRows()`), Pinnacle closing, else Bet365 closing, per match, through `H2HPage.priceJoin`
  (`trModelFor` → `trModelOf` with `trDbJoinPx`, the function the profile's `trProfileModel` passes), a retirement
  settled on Pinnacle rules (2026-10-22). Never the closes shard: the tab does not fetch `match-closes/` and `trRowOf` sets
  no price. A row joined to career-history meets the join on that career row's date (`r.chDate`; a pre-2021 row is dated
  at the tournament start), exactly as the profile hands it on.
  - **Population stays the tab's own** (by design): the pipeline history of this event (`m.p?TournamentHistory`, main
    draw, walkover rows listed but never counted, the current edition included). Where it lists the same matches as the profile's
    `tournament-history/{key}.json` entry, the tab's Backing = Player Profile → Record per tournament = the Head to Head
    Tournament tile for that player and event (measured 9 Oct 2026: Alcaraz, US Open +7.1u / 32 priced on all three;
    Zverev, US Open −2.2u / 45; Zverev, Shanghai +0.6u / 20). Where the two lists differ, the counts differ by those
    rows only (Shelton, US Open: the pipeline lists two 2021 rows the profile does not; both "—", units equal).
  - **After the archive's last match** (`meta.dateRange[1]`, 13 Sep 2026 at the ruling) a match has no price: "—" with
    the hover "After the Database archive's last match (13 Sep 2026): no closing price on record yet", and the Backing
    tooltip counts them ("N after its last match … not priced yet"). No closes fallback for the live edition (founder
    card 7bc622d5, "recent": no profile-only fallback). TEN-406 adds the captured closes after that date to the archive,
    same rule — the tab then prices them with no change here.
  - **Loading:** the rows paint as soon as career-history answers; until the Database rows answer the Backing tile reads
    "— loading prices" and the price cells are empty (hover "Loading prices"), never 0 or "—"; a failed load reads
    "prices unavailable". One load per session, shared with the profile and Head to Head (`sfDbJoinLoad`).
  - Apply: on the tab, sum flat 1u (win = H − 1, loss = −1) over the rows that show an H price; it equals the Backing
    tile, and for an event whose lists agree, the profile's "Backing him here" and the Head to Head Tournament tile.
  **Test:** `test-ten332-tournament.mjs` "ruling 2026-10-08" (the tab = the profile, row for row, on one model), "TEN-402
  r2" (live edition, one session load, start-dated career row), `tools/test-ten332-mutants.js` (TEN-402 r2 mutants).

## Retirements in price figures — Pinnacle rules (founder 2026-10-22; replaces TEN-312 option A, 2026-09-28)
- **Every priced retirement settles on Pinnacle's retirement rule, whichever book supplied the price** (Pinnacle,
  bet365, a snapshot close), on every surface that counts it: Form (flat 1u, v market, medians), H2H (price range and
  ledgers), Market edge (tab and profile), Tournament Backing and "vs market", and the profile ledger. One treatment for
  the same match on every surface. **Test:** the same retired match contributes the same P&L on Form, Market edge and
  Backing.
  - **First set completed → the bet stands** and settles on the result: a win at the winner's price, a loss at the
    retiree's.
  - **First set not completed → void.** Prices are shown; the units cell reads `void`; the row is in no units sum, no
    yield and no priced count. A retirement during the first-set tiebreak (stored 6–6) is not completed.
  - **No stored set scores → no units**, and the row is listed by name in the build report; never guessed.
  - **Test for "first set completed"** (on the row's stored per-set games, `sets[0]`, never the scheduled format): the
    first set reads 6–0 … 6–4, 7–5 or 7–6. Anything else (≤ 5 games for the leader, 6–5, 6–6) is not completed; no
    `sets`, an empty list or a non-numeric game count is missing. `MarketEdgeCore.firstSetState` is the one predicate.
  - W–L is unchanged: a retirement is a match, a loss for the retiree (N2).
- **Every surface that counts retirements in profit prints "Retirements settle on Pinnacle rules for all rows."** as
  a footnote or tooltip: Market edge (tab band card + profit chart, player-profile Market edge and ledger), Form (flat
  1u / v market), H2H (Price range), Tournament Backing (modal tile and the profile per-event Backing column). The words
  come from one constant, `MarketEdgeCore.RET_SETTLE_NOTE` (`market-edge-core.js`); no surface spells them out.
  **Test:** `tools/test-ten325-retirements.js` (exact text, one source, H2H + profile sites) and
  `test-ten310-market-edge.mjs` "TEN-325" (both Market edge footnotes, rendered).
- The Database tab itself still voids every retirement (2026-09-20, `database.md`): its rows, tour baselines and
  tournament market never read one.

## Court-speed label — one scheme site-wide (N4, founder 2026-09-28)
- The label is the **pipeline 3-band on the 0–100 index**: `courtSpeedCategory` (`bsp-pipeline.js`) — ≤ 43 Slow,
  ≤ 68 Medium, else Fast. The player-profile quintile bands (`SPEED_BANDS`, grass forced Very fast) and the design's
  raw-AS cut-offs (< 0.90 / < 1.15) are retired. Evidence: document `n4-court-speed` (64 venues).
  **Test:** for every venue, the modal Tournament card, Key factors, Weather pace tile, Tournament Report and player
  profile print the same label.

## One formula per stat name (founder 2026-09-28)
- **Serve rating** = 1st-in % + 1st-won % + 2nd-won % + service-games-held % + aces − double faults (per match: the
  counts; per season: per-match averages). **Return rating** = 1st-return-won % + 2nd-return-won % + return-games-won %
  + BP-converted %. These are the house formulas (`fhSheetModel`, dash) and apply on **every** surface, including the
  Tournament Report (`tourxDerivedMetrics`, today 4-term serve), the Live tab (today 3-term return, aces/DF as % of
  service points, a 10-point warm-up floor and missing-as-0 — a missing component now shows "—") and the **Edge model**
  value layers, whose return divisor is **re-fitted** to the new scale (report the re-fit before it goes live).
  **Test:** one shared helper computes each rating; a grep finds no second implementation.
  - **Built (TEN-327):** the helper is `house-ratings.js` (dashboard `<script src>`, required by `h2h-model`);
    `tools/test-ten327-house-ratings.js` locks every surface on the doc's three box scores.
  - **Edge model — house formula LIVE (founder approved 2026-09-28, TEN-314 70fb039e; TEN-345 `cd809633`):**
    `h2h-model/config.js` `EDGE_RATING_FORMULA = 'house'` is the **one switch** layers #9 and #10 read (re-fit
    return divisor 16.9). The legacy formulas stay in the code; rollback = that line back to `'legacy'`, one commit.
    A before-switch copy of the board's fair prices and picks is kept; after deploy, 3 matches' live fair prices must
    equal the re-fit report; after 7 days live, report picks, hit rate and ROI (each with n) beside what legacy would
    have produced on the same matches. **Test:** `test-ten327-house-ratings.js` fails if the switch is rolled back
    or a layer stops reading it. The **deployed** `career-splits/<key>.json` files must carry `acesPM` / `dfPM` (the house serve
    abstains without them).
- **Under pressure** has **one builder**: the `surface-ratings.js` formula with its floors (50 BP faced, 50 BP chances,
  6 tiebreaks, 5 deciders; 3-of-4 → mean × 4; Challenger fold-in × 0.9), used by **every display** — the Edge Ratings
  table, Database boards, H2H rating row and all three style radars (DNA). The DNA builder's floor-less version and any
  display of `clutch-rating.js` are retired for display. **Test:** Medvedev Clay last-52 reads the same value on the
  Ratings board and the Playing style radar. **The model reads it too** (founder 2026-11-26): layer #15 Under pressure
  takes `surface-ratings.json` `underPressure.index`, career scope, match surface else All, joined by api-tennis key
  (`h2h-model/data.js` `underPressureRow`) — never `clutch-rating.json` (183 players; A. Fery had none). **Test:**
  `h2h-model/test-h2h.js` "under pressure".
- Evidence: document `formula-unification` (every place that changes, before/after on 3 players).

## Design-file bugs not to port
- Market edge band `bandOf` returns −1 above 15 in the design (DF L3422) and crashes; the live band ladder is
  open-ended above 6.00 and stays so. **Test:** a 21.00 price lands in the 6.00+ band.

## Walkovers and retirements — every tab (founder 2026-10-22; N2 counting kept, N6 reversed)
- **A walkover is neither a win nor a loss, for either player, on every tab** (ATP rule; Tennis Explorer's balance
  agrees: Griekspoor 2025 lists the Vienna QF walkover and counts 33/25 played rows). A walkover received is not a
  win, a walkover given is not a loss. It never enters a W–L, a set count, a rate, a hot line, a stat-based metric
  (serve/return, games, archetype matrix, playing-style win rates, court-speed bands) or a price population.
- **A walkover is a visible row in every match list and tournament result** (N6 reversed, founder 2026-10-22). Display,
  after Flashscore: `WO` under the date; both players listed as on any other row; `–` in the set scores; the result
  marker on both sides, L for the player who withdrew and W for the player who advanced, in the same marker style as
  other rows; in our tables the round in RD, `–` in H and A, no units. A tournament result shows the round reached
  through a walkover exit (Griekspoor, Vienna 2025 = QF).
- **Only an explicitly flagged walkover is one** (founder 2026-10-22): api-tennis `event_status === 'Walk Over'` or a
  Sackmann/TML score `W/O`. Never an empty score — Tennis Explorer's empty-score inference is not a source (it read
  Ultimate Tennis Showdown quarters and Gasquet d. Verdasco, Buenos Aires 2004, as walkovers).
- **A Tennis Explorer empty-score row** is resolved against api-tennis and Sackmann (main draw, qual_chall, futures):
  played → counted (with the source's score); walkover → a walkover row; neither, or the sources disagree →
  **unconfirmed**: the row is shown with the score `–`, no result marker, no units, and it is in no W–L count and no
  stat-based metric. Exhibitions stay out under TEN-449 whatever their score.
- **An in-match retirement is a match** for W–L: a win for the opponent, a loss for the retiree, marked "ret." after its
  actual set scores; its unfinished set is excluded from set tallies, deciding sets and games/sets lines (H2H rule e).
  In **price** figures it settles on Pinnacle rules ("Retirements in price figures" above).
- **H2H is unchanged:** its population stays ATP-official, walkovers excluded from the record.
- **Test:** a fixture player with one W/O given, one W/O received, one unconfirmed row and one retirement shows W–L
  that counts only the retirement, on Form, H2H, Overview, Tournament and every profile record; every match list
  renders the W/O and unconfirmed rows; a pre-first-set retirement carries `void`, a post-first-set one units.

## Overview career spine (N3)
- The Overview reads `careerByYear` (the player-profile spine), not `matches.json p?Yearly`.
- `bsp-pipeline.js` keeps every tier/surface split reconciled: for every year row `atp + chitf = total`
  (the 2021 hole-fill rebuilds the tier and indoor fields too), and a pre-2021 row is never labelled "ATP" unless
  it holds tour-level matches only. Value changes in `player-profiles.json` and `matches.json` are approved;
  the roster-wide before/after delta (with denominators) is reported before deploy. **Test:** over the deployed
  `player-profiles.json`, 0 rows where atp + chitf ≠ total; 0 pre-2021 rows labelled ATP with more matches than
  tour-level rows held.

## Gates for this build
- **Every tab** goes: build → fixture pixel diff against the design file in Chromium (diff % per screen) → real data →
  dashes where data is missing → deploy → verify on the deployed URL → Night/Day screenshots to the founder.
- **Rebuilt data is tested before it is published:** the reconcile checks (`tools/test-pp2-reconcile.js` and friends)
  run against the **freshly built** store inside the pipeline, before the commit-back / publish step, and fail closed
  (TEN-329). **Test:** reverting a data fix that the reconciler catches stops the pipeline before the push, not after.
  **It runs on every rebuild** (founder 2026-09-30, TEN-312 6c9a9e55, TEN-351): speed-ups may parallelise, cache or
  de-duplicate its work, but never skip it, run it less often than every rebuild, or move it after publishing.
  **Test:** every `pipeline.yml` run that publishes has the gate step before the publish step, with a pass result.
- **A walkover is never counted in W–L**: an assertion in the reconciler fails if one is (TEN-320).
- **Edge model re-fits are staged, never flipped without the founder**: a layer change ships with a report of fair
  odds, picks changed (n of N) and accuracy before/after on the last 30 days of completed matches (TEN-327), and goes
  live only on the founder's explicit approval (as TEN-345 did), behind one rollback switch.

## Data protection
- **The store is one line per match** (founder 2026-11-01, Task D, "Invalid string length"): `point-by-point-cache.json` is
  written and read by `pbp-cache-io.js` — a header line, then one `[eventKey, entry]` JSON line per match — never as one
  string (at 71,035 logs on 31 Oct the single JSON.stringify passed V8's max string length and both writers failed every run
  from 04:10Z). The reader still takes the older single-object file. **Test:** `tools/test-pbp-cache-io.js` (the writer's
  largest string is one match; CONTROL: the old writer's is the whole store).
- **`point-by-point-cache.json` is irreplaceable:** api-tennis no longer returns tiebreak point rows for past
  matches. A from-scratch rebuild must not drop stored tiebreak points. **Test:** a rebuild over a cache holding
  tiebreak points fails if any stored tiebreak point row disappears.
- **The point-by-point archive keeps growing, weekly** (founder 2026-12-11). `boxscore-archive/` (one gzipped file per
  tier-week, ATP 265 + Challenger 281, TEN-323) is the permanent store of every finished match's point log; the Actions
  cache is not. `boxscore-archive.yml` (Mon + Wed) runs `tools/tier-page-sweep.js`: every settled whole week without a
  file is fetched and committed; an existing file is never rewritten; a week still missing after the run fails it (Telegram
  via `job-fail-alert.yml`); an empty week is re-asked for 21 days before it is stored as `{}`. The tiebreak floor stays the
  protected copy of tiebreak rows. **Test:** `tools/test-ten323-tier-sweep.js` 11–13 (grace, missing list, the real tool
  on a fake feed: a failed page exits 1, a recent empty week is not written).
- **`dna-apitennis-ratings.json` is rebuilt on a schedule from the current roster** (no absolute paths, never the
  committed July `player-profiles.json`). Playing style does not ship before this lands.
