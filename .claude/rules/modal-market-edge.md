# Market edge — Match analysis tab and the player-profile basis (founder brief TEN-310, 2026-09-27)

Applies to the TEN-310 block in `bsp-consult-dashboard.html` (`me*` functions, `buildMarketEdgeSection`),
`market-edge-core.js` (`MarketEdgeCore`), and the player-profile Market edge's basis (`build-market-edge.js`,
`player-profile-v2.js` §5.8). Design: `Market Edge Tab.dc.html` + `Market Edge Tab - Paperclip.md`
(handoff 16). Tests: `test-ten310-market-edge.mjs` (fixtures: `tools/fixtures/ten310/`, snapshots of the deployed shards).

## Data
- **Source (ruling B, founder 2026-09-28 — one row source, tab = profile for every player).**
  - **Match winner view (bands, profit chart, band pop-up)** = the player-profile Market edge's own rows,
    `market-edge/{key}.json` `matches` with `inBasis` (`meWinnerRows`). Each row borrows set scores, eventKey and the
    display name/round from the one career-history row that joined the same Tennis-Data row (`tdKey`); a row with no
    such career row is joined by opponent surname + result in the event window (exactly one candidate), else it shows a
    dash there; the row still opens the match stats sheet (header wired, stats dashed where absent — TEN-312 sheet rule). A 404 shard = the profile has no Market edge and dashes it → the tab dashes that
    player too (state `none`), never "0 priced"; a failed fetch = failed.
    **Test:** `test-ten310-market-edge.mjs` "ruling B" — every band's W–L and 1u, the legend n and end = the profile
    shard's bands and headline; control: the career rows do not match.
  - **Derived lines (card + pop-up)** = `career-history/{key}.json` (ATP tour level only) joined to
    `match-closes/{key}.json` through the Form/H2H picker (`fhCloseFor` → `fhPickBook`): career-history is the only
    store with set scores.
  - All three shards are lazy, per player, rebuilt by the pipeline, loaded **only when the tab opens**. **Test:** the
    block's only own fetch is `market-edge/{key}.json` in `meLoadProfileShard`; it never reads `player-profiles.json`.
- **Today's price = the modal header's price** (`aHeaderOdds`, which also fills the header pills). No header price
  (completed / live / suspended, or no odds) → no TODAY band and the Derived lines card reads "Derived lines need
  today's price."; Match winner still renders.
- **Bands = the ten (founder 2026-11-14, replacing the eight of 2026-09-18)**, half-open in thousandths: [1.01,1.21)
  [1.21,1.36) [1.36,1.51) [1.51,1.71) [1.71,1.95) | [1.95,2.50) [2.50,3.00) [3.00,4.00) [4.00,6.00) [6.00,∞). Names (profile):
  Heavy favourite · Clear favourite · Favourite · Slight favourite · Near coin-flip | Slight underdog · Underdog · Big
  underdog · Long underdog · Longshot. One ladder in `market-edge-core.js` `BANDS`, mirrored by `build-market-edge.js`
  (shard ids), `build-database-yield.js` (`tour-baselines.json` `bands8`, each entry with its lo / hi) and the profile's
  `MK_BANDS`; the profile takes a band's tour figure only from the baselines entry with the SAME edges, never by index
  (`mkTourBand`). Why these edges (measured on 82,162 priced sides 2010–2026, stable in both 2010–17 and 2018–26):
  favourites beat their no-vig price up to 1.50 and lose to it from 1.51; underdogs are fair to 2.99 and lose to it from
  3.00, worse at 4.00 and 6.00; the other cuts keep ~10% of matches in each band. **The fav / dog edge is 1.95** (founder
  2026-11-26, replacing 2.00: on 82,574 priced sides a 1.95 cut leaves 45 across the line — 33 favourites at 1.95+, 12
  underdogs under 1.95 — against 888 underdogs under 2.00 at the old cut): Near coin-flip 1.71 – 1.94, Slight underdog
  1.95 – 2.49; a price alone reads favourite under 1.95 (`isFavPrice`). Shard band ids keep their old names
  (`f171_199`, `d200_249`). **Test:** 1.205 → 1.01 – 1.20, 1.505 → 1.36 – 1.50, 1.51 → 1.51 – 1.70, 1.949 → 1.71 – 1.94,
  1.95 → 1.95 – 2.49, 3.00 → 3.00 – 3.99 (`test-ten310-market-edge.mjs`, `tools/test-price-bands.js`).

## Sheet and footnote (TEN-312, founder 2026-09-28)
- **Every pop-up row opens the match stats sheet** — the "stats on file" click condition (`meSheetOk`) is dropped; where no stats exist the sheet shows the wired header and "Match stats not available for this match".
- **The profit chart footnote describes the shared date axis** (both players on one real-date axis; a later career starts further right), not the design's per-player index axis (M5). **Test:** the footnote text does not say each line spans the player's own matches.

## TEN-312 rebuild (TEN-336, 2026-09-29)
- **Built from `Match Analysis Progression v1.dc.html`** (meFor DF L3359, template L1516–1598 + L1801–1880). The file's
  live variants are fixed in its code: palette PALS `a` ("One colour"), layout `a`, band pop-up `cur`, line pop-up `a`.
- **Shared helpers only (DoD item 8).** The pop-up match tables are `maMatchRowsHtml` rows in its pop-up table variant
  (`cols` + `grid` + `labels`, cells from `MA_ROW_CELLS`); every row opens the shared sheet (`meOpenRow` → `fhOpenSheet`).
  The pill's book split and each row's price source are `maTipHtml` tooltips. `meRowsHtml` / `meTableHead` /
  `meCommonCells` / `mePillTip` are deleted. **Test:** `test-ten336-market-edge.mjs` "DoD 8" (+ the helper's default rows
  are byte-identical to before the variant existed).
- **Colours = foundation tokens** (`ME_C`, TEN-376; the white-bar exception of README §6 for band / line win-rate bars and the Profit-at-1u lines); cards 1px `--edge-6`,
  column heads on the 0.09 rule, no pane padding (M12); the open band takes the today wash (DF L3443).
- **Undrawn states:** loading (G12), no history (G13), Derived lines without a price or outside best-of-3 (G14) — TEN-312
  `design-gaps`; each carries `// DESIGN GAP Gn`.
- A best-of the history records beats the Slam-name guess **both ways**: the retirement is re-read under it (a 2–0 win
  recorded best-of-3 at a Slam-named event is complete). **Test:** `test-ten336-market-edge.mjs` "data".
- Pixel harness (manual): `tools/ten336-me-capture.mjs <out> --theme source` → `tools/ten312-pixel-diff.py` +
  `tools/ten336-card-diff.py` (per card) + `tools/ten330-form-structure.py` (text leaves).

## TEN-380 rebuild (founder's locked reference `OFFICIAL VERSION 1.html`, 2026-10-03) — each item is a test in `test-ten336-market-edge.mjs` "TEN-380"
- **Price sensitivity:** per player a header "today **X** · N priced" (X = the header price, N = his priced matches) on a
  `--line` rule; columns Price · Won · needs · Won · **Edge** · 1u stake (Needs and W–L columns gone — the W–L is the band
  pop-up's Record). One 7px bar per band: `--white-bar` fill = Won through the D2 gate, a 2px `--viz-tick` tick = Needs
  (any n > 0; decisions §1 — no tab override re-points `--viz-tick`). Edge = (Won − Needs) in pp, 1 dp, written "x.x pts" (owner 2026-12-01, `modal-analysis.md` item 8), signed colours,
  through the same gate as Won. **The 1u stake follows the same gate** (founder TEN-380 review item 6, 2026-10-04): Won,
  Edge and 1u dash together under n = 5, grey at 5–9 — never a stake beside two dashes (`test-ten310-market-edge.mjs` §6 /
  §4). **Today's band (founder Q2, 2026-10-03) = a neutral `--wash-5` row wash, no ring, no blue**
  (the open band takes the same wash); the caps word TODAY stays. **Bars (founder Q3, ruling 8):** per band the player with
  the higher (gated) rate is solid `--white-bar`, the other `--white-bar-2` (45%); a tie or a rival with no rate leads;
  figures and text stay white for both. Tests: "Q3" + "band rows" in `test-ten336-market-edge.mjs`.
- **Profit at 1u flat:** lead `--white-bar` 2.4px, other `--white-bar-2` 2px (legend swatches and end dots match); Y / X
  labels and the BREAK EVEN chip `--text-label`; dotted horizontal guides only — no vertical ticks, no loss wash, no area
  (founder Q2). Cards keep R5: top-light, no outline (founder Q4).
- **Card titles** caps 800 `--text-label`.
- **Derived lines view = two cards:** first **Cover rate by price band** — a segment of five lines (Wins match · Wins set 1
  · ∓3.5 games · Over 22.5 games · Tiebreak in match; each player's own line of that kind), per player "<line> · all
  matches X%"; per band of his career Bo3 rows (the Derived lines population) a white bar = the covered share (D2 gate),
  "c/n", a `--viz-tick` tick = the same line over all his Bo3 rows; today's band the neutral `--wash-5` wash (Q2); the bars split leader / trailer per band (Q3); an empty
  band at 45% and inert; a band click opens the band pop-up (that band's priced matches). Then **Derived lines at today's
  price**: per player "in band **X** · n=N" on a `--line` rule; "In band" head `--link`; row rule `--line`; the two most
  covered In band cells `--wash-4`, no edge (night + day).
- **Band pop-up:** four tiles with sub-lines — Record / "n priced", Won / "needs x%", Edge / "won − needs", At 1u flat /
  "yield ±x%"; tiles `--card` + `--edge-6`, value Plex 16/700; TODAY'S BAND chip `--inner` + `--edge-10`, radius 6.
- **Line pop-up:** the All / In today's band segment + "Click a match for its stats" on one row; then Matches ("all priced" /
  "priced in band"), Covered ("n not covered"), Rate ("this line" / "all matches x%"), **Vs all** = in-band rate − all rate
  in pp (In today's band only, else "—"; `--inner`, no edge).
- **Both pop-ups:** sheet 1px `--edge-10`; ✕ 1px `--line`, `--text-label`.

## Default view (TEN-312 D3, founder 2026-09-28)
- The tab opens on **Match winner** (`meView` default `winner`), not Derived lines. **Test:** a fresh modal's Market edge tab renders the Price sensitivity card first.

## Match format (R7, founder 2026-09-28)
- **Derived lines only on a standard best-of-3 match.** Otherwise the Derived lines card body reads "Derived lines
  cover best-of-3 matches only." (the no-price state's style); the view is never switched; Match winner is unchanged.
- **How the format is read** (`MarketEdgeCore.matchFormat`): the board's match has no format field, so it comes from
  matches.json `tour` (api-tennis `tournament_name`), `tournamentRound` and `tourBadge`. No tournament name or not
  badged ATP → unknown → no lines. Laver / Davis / United / ATP / Hopman Cup, NextGen and UTS → no lines. A Grand Slam
  main draw → best-of-5 → no lines; a Slam round naming qualifying → best-of-3. A Slam match with **no round** → unknown
  → no lines (the feed sends Slam qualifying with `tournamentRound` null, so it can't be told from main draw). Any other
  ATP event → best-of-3.
  **Test:** `test-ten310-market-edge.mjs` R7 (Slam R1, Laver Cup, NextGen, ATP 250, unknown, Slam qualifying, Slam with
  null round, "Roland-Garros", Davis Cup, United Cup). The format gate outranks the price gate.

## Populations
- **Source (founder ruling 2026-10-17, "one source of truth"):** the player-profile shards are built from the ONE master
  `database-yield-master.json` (`odds.md` "One master, one build") — the Database's own price, book and source per match,
  team events out — never the Tennis-Data CSVs or the closes shards. Where the book order below still names Tennis-Data
  and captures, it describes how the master's Database row was priced. **Test:** `tools/test-market-edge-basis.js`.
- **Match winner (bands + profit chart):** the profile's priced rows (ruling B), Bo5 included: Tennis-Data
  "Completed" and "Retired" matches (retirement ruling A, 2026-09-28), each priced in `FH_BOOK_ORDER` (some from our
  captures). Walkovers never. **Test:** `tools/test-ten325-retirements.js` (the real builder over a synthetic archive).
- **Derived lines (card + pop-up):** career-history rows priced through the Form/H2H picker, not walkovers, not
  retired (feed flag or Tennis-Data), restricted to completed best-of-3 with every set a
  standard finished set: no Bo5, no NextGen / team events (Laver, Davis, United, ATP, Hopman Cup), no match-tiebreak
  decider (a set above 7 games or below 6), no short set list. Tiebreak = a 7-6 / 6-7 set.
  **Test:** on one row set, Σ band W − "Wins match" All = the wins among priced rows outside Bo3 (a documented
  difference, not equality); under ruling B the lines' denominator = the career Bo3 count (ruling B test).
- **Profit chart:** cumulative 1u P&L in date order on one date axis shared by both players (a later career starts
  further right); six labels at even fractions of the real date range (years on Career, months on Last 52 weeks).
  The footnote says so, not the design's "each line spans that player's own matches" (TEN-322).
  **Test:** `test-ten310-market-edge.mjs` "TEN-322" — no per-player span claim, names the shared date axis.

## Rulings (founder, 2026-09-27, TEN-310 question card) — each one is a test
- **Needs = n / Σ price** (= 100 / mean closing price in the band; the flat-stake break-even), shown at any n > 0.
  Not 100 / band midpoint. `ME_NEEDS` in `market-edge-core.js`. **Test:** a band of prices 1.10, 1.30 shows
  2 / 2.40 = 83%.
- **Thin-sample floor = 5** (`ME_THIN_FLOOR`), both tables and both pop-ups: n < 5 → Won, Edge, Yield and line % read
  "—"; W–L (the pop-up Record) and 1u stay (1u is a sum). **n 5–9 → greyed + "small sample" note** via `tourxSampleGate` (TEN-312 D2, 2026-09-28). n = 0 → not clickable, Won "—", 1u "—". **Test:** a 1–0 band prints "—".
- **Pill = "CLOSING ODDS"**, hover = Pinnacle / Bet365 split + latest match date in scope. "SAMPLE DATA" never
  renders. **Test:** `test-ten310-market-edge.mjs` finds no "sample data" in the tab or its pop-ups.
- **Today's price = the modal header's price** (`aHeaderOdds`, best across books), not the Form/H2H
  Pinnacle-else-Bet365 current price. Exception inline: the Form/H2H tabs keep their own today rule.
- **Retirements settle at the listed price** (TEN-312 retirement ruling A, founder 2026-09-28; supersedes "Retirements
  are not settled"): an in-match retirement is a priced match — a win at the winner's close, a loss at the retiree's —
  in the Match winner view (bands, Won, Yield, 1u, legend n, profit chart), the band pop-up, the player-profile Market
  edge and the Tournament Backing figure. The builder (`build-market-edge.js`) keeps "Retired" Tennis-Data rows.
  Derived lines keep their own set-score rule: a retired match's unfinished set is never a completed set, so it stays out
  of the games/sets lines. Walkovers never count. **Test:** a fixture with one retired win at 1.50 adds +0.50u and 1 to
  the band's n; Sinner's career priced n rises from the pre-ruling 414 (measured 427 under ruling A on 2026-09-28).
  Settled on the ATP result, not any book's rule; both Match winner footnotes (band card, profit chart) and the profile
  Market edge line print `MarketEdgeCore.RET_SETTLE_NOTE` (`modal-analysis.md` "Retirements in price figures").
- **One basis for both Market edge surfaces** — the player-profile Market edge (`build-market-edge.js`,
  `market-edge/{key}.json`) uses this tab's rules, through `market-edge-core.js`: Pinnacle close, else Bet365
  close in the tab's order (R8 + card ruling, 2026-09-28: **our captured Pinnacle → Tennis-Data Pinnacle** →
  Tennis-Data Bet365 → our captured Bet365, the page's `FH_BOOK_ORDER = ['Pcap','Ptd','Btd','Bcap']`, also the
  Form/H2H order; captures from `match-closes/{key}.json`, so `build-market-edge.js`
  runs after `build-match-closes.js`; test `tools/test-ten310-price-order.js`); favourite = price < 1.95 (no "level" role; 2.00 until 2026-11-26); the half-open band ladder; the same cents P&L; the tour
  baseline on the same basis. This supersedes R1 (2026-09-17, "Pinnacle closing only"). **Test:**
  `tools/test-market-edge-basis.js` (11 controls) and the pipeline's market-edge assert
  (`priceBasis === "Pinnacle closing, else Bet365 closing"`, Bet365 sides in the tour baseline).
  **Rows:** one row source since ruling B (2026-09-28, see Data): the tab's Match winner reads the profile's rows.
  career-history (the Derived lines' rows) has its 2021 hole (api-tennis
  omits most of 2021; the TML half stopped at 2020) filled from TML by `fillFixtureHole`
  (`career-backfill.js`, `FIXTURE_HOLE_YEARS = [2021]`): a TML row is added only if the feed half has neither
  its edition nor the match (same result, an opponent sharing a surname token, within the event's −2…+16 days).
  **Test:** `tools/test-ten310-hole-fill.js` — the same match under another event name or a hyphenated
  surname is never added; the index meta publishes `holeFill` (offered / kept / players).
- **Derived lines: the bet105 line price is a visible "Today" column** (founder 2026-11-27, "add a visible column"): Line ·
  Today · In band against all · All · In band · Diff; the cell = the H2H hot lines' Today chip (`h2LinePx`: the price, or
  "Close x.xx" after the start, its age under it, the source in its hover); no price = a grey dash. **Test:**
  `test-line-prices.mjs` 7.
