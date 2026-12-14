# Stennisfy Model page (TEN-418, step 12)

Reference: `OFFICIAL VERSION 1.html` → Stennisfy Model (`Stennisfy Model.dc.html`; its raw hexes are legacy, read through
`tokens.json → legacyColourMap`). Night only. **Rebuilt 2026-11-16 on `design_handoff_stennisfy_model/` (founder brief: pixel for pixel, identical colours,
every figure from the live model): its `reference/Stennisfy Model.dc.html` is the look and layout; "Look" below.** The page
has the reference's own head (title, one line, "?"), not the shared `.sfh`. The page owns no
navigation: no sidebar, no sub-tabs, no "Back to dashboard" (the shell rail is the only navigation). Tests:
`test-ten418-model.mjs` (runs the shipped renderer on a real frozen row) and `tools/test-ten418-mutants.js`.
Founder rulings: TEN-418 card 7a80b6fe, R1 review and R2 review 73f754f9 (2026-10-10).

## Data — every figure is the model run or the odds record
- **Test:** no "sample data" anywhere on the page; a section with nothing to source is hidden, never a disclaimer.
- **Model:** `model-output.json`, built every pipeline run by `buildModelOutput` (`bsp-pipeline.js` → `h2h-model`).
  Model base = `stage1.baseP1/P2` (Elo raw 0.3 · surface Elo 0.4 · 50/50 0.3, blended 50/50 with the Pinnacle anchor
  `pinnacleOpen` when one is confirmed). **The Pinnacle line is api-tennis's Pinnacle quote** (founder brief 2026-10-30):
  `bookOpens.Pncl` (first sighting) and `bookNow.Pncl` (the pipeline's latest read), each with its `seenAt`, both legs or
  nothing (`h2h-model/price.js` `apiTennisPinnacle`); never `oddsMovement.books.Pinnacle` (Oddspapi plain pinnacle, not
  written since 2 Sep), never the bestOdds "Pinnacle best on both sides" path, never another book — no quote = State 3.
  The frozen opening (`pinnacleOpen`, written once, never recomputed) takes the first sighting and its time. The
  Market context head prints "Pinnacle (api-tennis) · read HH:MM" (`bookNow.Pncl.seenAt`, age on hover). Stale gate:
  `EDGE_PIN_STALE_MIN` = **120** (founder 2026-11-01): a read more than 120 min old dashes the model price with "Pinnacle
  quote stale (Xh)" (120 exactly still prices; measured 30 Oct: the live build carries a read ~56 min old the moment it
  publishes); the bet105 row stays live beside it. **No Pinnacle quote (owner 2026-12-12, "Do 1 and 2"; replaces the
  1 Nov 2026 "never the bet105 line as anchor" ruling for the base only):** the base anchors 50/50 on Bet105's first
  pre-match chart price, else Bet365's first sighting (`bookOpens.bet365`), = state 1 (`marketAnchorBooks.bet105Chart` /
  `firstSeen`); no book at all = state 3, Elo-only. **A run that is not state 2 carries no value flag and no verdict**
  (`value.flagsNeedPinnacle`; `stage3.noPinnacle.flagsDropped`; both sides read "No Pinnacle line yet"); the scope line
  reads "base anchored on Bet105's first price, no Pinnacle line yet". State 2, the sharp reference and Sharp Value stay
  the api-tennis Pinnacle quote only. Measured: the first price at Bet365 first seen lost 9.2% on 294 bets; on 479 early
  prices a 50/50 blend scored 0.6349 v 0.6541; on the last run before the start (110 matches, replay) no difference
  (0.6256 v 0.6268). **Layer log:** `build-admin-log.js` stores `modelLast` {state, book, base, adjusted, layers
  [[id, shift]]} per match, refreshed each run (`tools/test-admin-log-layers.mjs`). **Test:**
  `tools/test-model-anchor-pncl.js` (+ mutants: bet105 standing in, no h2h-model file reading it),
  `test-ten418-model.mjs` "anchor label" / "stale gate" (120 / 121 min; the bet105 row live, no model price). Layers = `stage2.adjustments`, summed into `totalDeltaP1`; adjusted fair =
  `stage3.fair`.
- **14 layers, one number everywhere.** **Test:** the header sentence ("Fair prices from 14 weighted layers…"), Layers
  active "N/14", "N of 14 active", the strip (14 segments) and the table (14 rows) agree on every match. A layer the
  engine hides or can't read is an inactive row with its reason — the format split on a best-of-three reads `—` / `—`,
  Favours "Gated", Why "Best of 3: this layer applies to best-of-five only". No placeholder rows for layers the engine
  lacks (Round performance, H2H trend, Tournament surface speed). The engine's "Subjective input" is named "Match context"
  (founder 2026-11-19): the model's own read of our match reports and quotes (`h2h-model/context.js`), a
  `manual-inputs.json` note winning over it; `subjective.context.mode` = 'on' (founder 2026-11-21, "Switch on for now": the
  read moves the price, capped at scale × 10pp = 3pp; 'shadow' = shown, never priced). **Test:** `tools/test-model-layers-1119.js`. No Round pill when the feed sends no round.
- **The model sections are never hidden (founder 2026-11-18, replacing the 0–30 h state-2 display gate of 2026-07-25,
  the 120-min stale-Pinnacle dash of 2026-11-01 and the in-play line).** Every match with a model run shows Market
  context, Value layers, Fair price & value and Biggest movers from that run. Market context's scope line adds a plain
  note instead: "Elo-only base, no Pinnacle line yet" (state ≠ 2), "Pinnacle read Xh Ym ago" (read older than
  `EDGE_PIN_STALE_MIN` = 120), "pre-match price, the match has started". Only a match with no model run at all keeps the
  header + book rows + "No model price for this match yet." **Test:** `test-ten418-model.mjs` "never hidden".
- **Best of 5 = the best-of-3 price converted by sets** (founder 2026-11-26, "Add the set conversion"): the engine
  prices in best-of-3 terms; on a best-of-5 match (a Grand Slam main draw; Slam qualifying is best of 3) the per-set
  probability s solves p3 = s²(3 − 2s) and the price is p5 = s³(10 − 15s + 6s²) (85% → 90.2%, 76.5% → 81.7%). Order:
  a best-of-5 market anchor is first turned into its best-of-3 equivalent; blend, layers, rank-tier ceiling and
  calibration (T 1.3) run in best-of-3 terms; then the conversion. So the best-of-5 ceiling is the converted best-of-3
  one (0.85 → 0.902, 0.90 → 0.948). Base, Elo-only, adjusted and fair are shown converted; `stage2.formatConversion`
  keeps the best-of-3 figures and the per-set probability. The format layer (#13) stays. ONE switch
  `config.formatConversion.enabled`. Backtest (point-in-time Elo, Slam main draw 2011–2025, n 6,954): log-loss 0.5274
  as best of 3 → 0.5200 converted. **Test:** `h2h-model/test-h2h.js` "Best-of-5 set conversion",
  `tools/test-format-conversion-mutants.js` (7 mutants), `h2h-model/backtest-format.js`.
- **Rail rows:** round · day time; with no round in the feed (ATP Finals groups) the day and time only, never a dash.
- **No stat header and no Updated on this page** (founder 2026-11-16: "follow the design"); the rail head carries the
  match count, the Value layers pill the active-layer count. Times read `stennisfy.tz`,
  else the browser zone.
- **Weight** = the layer's cap `maxMagnitude` → Highest ≥ 0.06 · High ≥ 0.035 · Medium-high ≥ 0.025 · Medium ≥ 0.016 ·
  Low. **Quality** = Good (applied, confidence high / med; or inputs in for both but too close to move — Favours "Even",
  Shift 0.0pp) · Medium (applied at low confidence, gated, not this format) · Poor (no input for this match). **Favours** = a player · Even · Gated · No data, never another word (R2). Rows by weight, Highest →
  Low, then by |shift|. **Test:** the label, the Favours word, the Why and the Data quality sentence tell one story.
- **Player columns** = the two players' real figures in the layer's unit, read from the engine's sentence (44% / 63%,
  29 / 74, 258.0 / 303.5, 0.89 / 1.05, 4.0 / 8.0 load units, −22.0pp / −8.0pp = top-50 win rate minus overall win rate (founder R3:
  the unit shows in the columns too; A / B columns are 60px so it fits); H2H wins); signed figures take a true minus (−), the sign inside the figure's mono span; `—` when the sentence has
  none. The signal bar stays normalised.
- **Why** = this match's figures in plain words, from one template per engine sentence (`edgeWhyText`); no engine
  shorthand ("career+52wk", "Nₑₓ", "rel-to-archetype"). Style matchup reads the Playing Styles pair cell (`psCellFor`, the
  grid's own cell, same figure as its tooltip): "X v Y: N matches, under 30", or "On the Playing Styles grid, Xs win N% of
  M matches against Ys. The model doesn't read playing styles yet, so this layer doesn't move the price." (founder R3
  copy). **The model reads that cell since founder 2026-11-19** (`styleMatchup.readLabels`: the step-9 label, n ≥ 30,
  same style = no edge; backtest out-of-sample log-loss 0.62399 → 0.62278 on 14,668 matches): an applied row's Why drops
  the "doesn't read" sentence. **Cap (founder 2026-11-20, "too much weight")**: 5pp, 3pp once the favoured player is at
  80%+ on the base (cap sweep: 80%+ favourites score best at 0.01–0.03, n 1,173); a personal record-v-style version was
  tested and made predictions worse, so it is not built. **Odds market movement reads Bet105** (founder 2026-11-20,
  `oddsMovement.lead = 'Bet105'`: the Kibl chart line, the other chart books as the steam check). Staged, not live: the
  court speed record layer #18 (`courtSpeedRecord.gated`; no gain in the backtest).
- **Prediction market rows (founder 2026-11-20, handoff CHANGELOG_2026-11-20):** Market context Prediction open / now and
  a Fair price row, from `market_live_current` (Kalshi, else Polymarket — owner 2026-12-12), the ask as decimal odds; open = the first read
  we recorded (`first`, set once by `market_live_push`); a typed field never changes the verdict. **Test:**
  `tools/test-model-layers-1119.js`, `tools/test-market-live-sql.py`. Two-player figures name
  each player ("L. Darderi −8.3pp over 21 matches, S. Tsitsipas −1.7pp over 228"), never "A vs B" unnamed; a court
  figure under the engine's 10-match floor (`qualityForm.surfaceFloorM`) reads "under 10 top-50 matches there (not counted)",
  never the engine's placeholder +0.0pp. Soft scan also skips exchange-named keys (Matchbook, Smarkets, Betdaq). **Data quality** = one
  fixed sentence per state and cause, never naming a different state than its label. **Test:** no ticket number
  ("TEN-…") anywhere in the page's text (founder R3).
- **Market context / Fair price books (owner 2026-12-12 — replaces the api-tennis books on this page).** Six rows:
  Soft open · Soft now · Sharp open · Sharp now · Prediction open · Prediction now. **Soft** = Bet365, Superbet only
  when Bet365 has no price (`EDGE_SOFT_SERIES`). **Sharp** = named "Pinnacle": the `Pinnacle +30s` series, else
  `Bet105` ÷ `EDGE_B105_K` (`EDGE_SHARP_SERIES`); Bet365 never stands in. **Prediction** = Kalshi, Polymarket only when
  Kalshi has no price (`edgePredOf`). While the shard holds no sharp line, Sharp reads the Bet105 recorder's own rows (`price_history`, once a minute: `edgeEnsureB105Hist`, owner 2026-12-12), so it shows as soon as we catch it. Source for Soft and Sharp: the match's lazy odds shard (`odds/{eventKey}.json` →
  `chart.books`, written every 15 min by `build-chart-books.py`; asked for once per match, again after 5 min,
  `edgeEnsureShard`): first point = open with its time, last point = now. Open and now always come from the one book;
  both legs or nothing. A row with no price reads **"Not open yet"** — no dash, no edge, never another book's price.
  1xBet, Betano, Betfair Sportsbook, Marathon and every other api-tennis book are not on this page. Fair price & value
  uses the same three books (Soft · Pinnacle · Prediction market fields, opening on the book's latest price). **Why:**
  api-tennis first sees a match 9–17 h after Bet365 / Superbet open (measured 10–11 Dec 2026). **Not changed:** the
  model (`Pncl` anchor, `bestPrices`, the Soft book value flag) and the match card's Key factors panel, which still use
  the api-tennis record below. **Test:** `tools/test-market-context-books.mjs`, the "market context" / "fair price"
  checks in `test-ten418-model.mjs`, the `books:` mutants in `tools/test-ten418-mutants.js`.
- **Prices (model + Key factors panel)** = the match's api-tennis odds record (`bookOpens` first sighting + `seenAt`, `bookNow`). Sharp tile =
  Pinnacle (`Pncl`), else Bet365 when Pinnacle has no current price. Best soft = the highest current price per player
  across every other book on the record (the foot names them; Betfair Sportsbook and SBOBET are soft per the
  `odds.md` `AODDS_BOOKS` groups; kept by the founder, card 283aa920), never Pinnacle, never the sharp tile's book, **never
  an exchange** (a key containing "exchange" is skipped — founder R2: an exchange feed, if added, stays out of best soft).
  Names: "Pinnacle", "Bet365" (the Database / H2H join's spelling), api-tennis "Betfair" = "Betfair Sportsbook" (R2;
  Database and News show no Betfair book), other books `mxBookLabel`. Note line: Pinnacle margin now, soft margins at open — the
  same quotes as the Soft open rows.
- **Pinnacle tile open → now** = Pinnacle's own first recorded price → its current price, move = `mxMovePct` on the 2 dp
  prices. It is not the Today's Matches pop-up pair (that is the card's book, Bet105 by the card ladder in `odds.md`).
  The model's frozen anchor (`pinnacleOpen`) is never shown as a third price.
- **bet105 (margin removed)** (founder brief 2026-10-31; label founder 2026-11-01, was "Pinnacle line (from Bet105)"):
  Bet105's live stream pair with its fixed cut removed —
  **Bet105 = Pinnacle × 0.9956** (`EDGE_B105_K`; measured 6–31 Oct on 3,489 stable moments / 268 matches, IQR
  0.9945–0.9963, every price band and day; Bet105's no-vig line = Pinnacle's, median 0.00pp). A Market context row
  "bet105 (margin removed)" (derived price or no-vig %, the Kibl time of the older side, edge = base − its no-vig)
  and a Fair price line per player (gap = adjusted fair % as printed − its no-vig %). Both legs or nothing, pre-match only,
  suspended = none; stream not live (`pairFor().live`: heartbeat < 180 s and joined) = dashes + "— stale" with the last
  pair on hover. Repainted in place on `kiblnow:change` (the page is never re-rendered for it); the shown match joins the
  stream's Realtime scope through `window.kiblExtraKeys`. **Display on this page only:** never written, never a close,
  never in a price join, never labelled a Pinnacle price; the model and its anchor are untouched. Hover (row and Fair
  price line): the 0.9956 derivation, "It tracks Pinnacle closely.", "Kibl recorded bet105's last change at HH:MM:SS (Kibl insert time, not
  bet105's own time)" (the newer side; Kibl publishes no book-post time) — hover only, never on the row, "Not a Pinnacle price."
  **Disagreement:** `EDGE_B105_DISAGREE_PP` = **1.5** (founder 2026-11-01): when the live line's no-vig and the api-tennis
  Pinnacle quote's differ by more than 1.5pp, a small neutral ⚠ mark sits after the label on the row and the Fair price
  line, and the hover adds "bet105 and Pinnacle (api-tennis) disagree by X.Xpp (over 1.5pp)". The price stays; nothing
  is hidden, suspended or blanked; the model is not affected. A stale stream or no Pinnacle quote is never compared.
  **Test:** `test-ten418-model.mjs` "Bet105 line" incl. "disagreement over 1.5pp" (+ mutants), `test-ten270-now-stream.mjs` "kiblExtraKeys" / "kiblnow:change".
- **Gap** = the adjusted fair % as printed (1 dp) − 100 / odd, in pp. An edited odd re-computes its own gap in place;
  empty, ≤ 1.00 or not a number reads `—`, never NaN.
- **Names:** players `newsPlayerName(key, feed)` (the profile string, as Player Profile prints it — today "B. Van De
  Zandschulp"; founder card bef6d3c2, 2026-10-10: this page keeps the shared string, and lower-case particles land
  site-wide under TEN-410 — never a page-only rule. Test: the rail string = Player Profile's `pp2-name` for the same key; a long pair wraps, never truncates); events
  `sfEventName`; styles the step-9 labels; "Elo" in both the header and the analysis. Rail = `getFiltered()`.
- **An empty rail always says why** (founder brief 2026-10-30, "Model page empty"): the rail follows the Today's Matches
  view, so when that view is empty (Completed, another day, a search, a chip) while the board holds upcoming matches, the
  body reads "This page follows the Today's Matches view, which has no matches (<view>). N upcoming matches are on the
  board. Model last run <d Mon · HH:MM>." with **Show all upcoming matches** (`edgeShowAllUpcoming`: the same
  `getFiltered` under Upcoming · All days, no search / chips / surface; Today's Matches' own state is put back; a rail
  visit returns to following the board). No board yet = "Loading the match board…"; a failed board load or no upcoming
  match says so, with the model run time. **Test:** `test-ten418-model.mjs` "empty view" / "empty board".

- **Ceiling and calibration (founder 2026-11-27, "Do it!").** The rank-tier ceiling stays (both top 50: 85%; one: 90%)
  and so does calibration (T 1.3), but **a price the ceiling capped is not calibrated again** (`calibration.skipCapped`)
  and **its underdog carries no value flag or verdict** (`value.noCappedUnderdogFlag`; the page's `edgeVerdicts` drops the
  prediction-market verdict too). The Fair price card adds a "Capped at N%" pill. Backtest, 693 settled matches 23 Jul –
  26 Nov: capped favourites won ~88% (n 30); log-loss on them 0.3989 → 0.3922, overall 0.6333 → 0.6330; favourites the
  model put at 80%+ won 81.1% (raw 85.2%, as priced 79.4%, Pinnacle 80.4%, n 111). Measured case: A. Fery v A. Zverev
  (Davis Cup, 26 Nov) was 4.80 / 1.26 with a Soft book value on Fery at 11.00; now 6.67 / 1.18, no flag. **Test:**
  `h2h-model/test-h2h.js` "capped" (+ switches-off control), `tools/test-model-layers-1119.js` (capped underdog).
- **Under pressure (layer #15)** reads `surface-ratings.json` (the site's one rating) by api-tennis key; a player under the
  board's inclusion gate is read from its `underPressureExtra` list (career tour + discounted Challenger sample, indexed
  against the pool). Founder 2026-11-26 / 27. **Test:** `h2h-model/test-h2h.js` "under pressure",
  `tools/test-surface-ratings-up-extra.js`.

## Stennisfy Analysis
- **Switch:** `h2h-model/config.js` `summary.enabled`; the pipeline writes it into `model-output.json` as `analysisOn`.
  **OFF (founder 2026-10-10). Test:** with `analysisOn` not true the page draws no Analysis section for anyone and the
  pipeline makes no Claude call. Turning it on is a founder ruling.
- When on: generated pipeline-side (`summary.js`, Claude), facts = only the page's figures (the page's price / layer
  rules are copied verbatim into summary.js; the test fails on drift), five paragraphs Players · Matchup · Tournament ·
  Keys · Verdict. Cached per match, key = match id + the shown fair odds: re-written only when a model run changes the
  fair price, never on a price move; a key that failed is not retried until the fair price changes; only state-2 matches
  (the ones the page prices) get one. Click-to-generate needs a server endpoint — TEN-420. Pro sees the cached text + "Generated HH:MM" + "↻ Regenerate"; with none cached, the
  empty state + Generate; a failed generate keeps the empty state with "Couldn't generate the analysis. Try again." Free
  sees the Players paragraph and the shared Upgrade button only (no Regenerate, no stamp, nothing when none is cached).

## Lists (owner 2026-12-12, "Agree" on a Before / After picture: a Match / Lists switch in the page head)
- **Switch** `#edgeViewSw` (`.sm-sw`, the Market context switch's look) in the head card: **Match** = the page as it was;
  **Lists** hides the rail (`.sm-cols.lists`) and draws two full-width cards. A row click opens that match in Match.
- **Confidence** = the shown fair chance ≥ 70% **and** the run's sharp no-vig chance ≥ 70% (`EDGE_LIST`), highest first;
  Best price = the higher of the sharp price and the page's Best soft. In the 12 Dec 2026 replay these are, one for one,
  the "unsoftened 75%" picks: 132 picks, 81.1% won, average price 1.22 (about break-even: a list of likely winners).
- **Value** = the run's own Sharp Value flag (`stage3.flags`, never recomputed, so a row always agrees with the match's
  verdict pill), biggest first; **Strong** from 8 pts; Role = favourite / underdog by the sharp price. Replay at the 5-pt
  threshold (owner 2026-12-13, was 3 pts: the 164 picks at 3–5 pts returned nothing and the close did not move): 156 picks,
  the sharp price moved 0.85 pts toward them by the start.
- **Off both lists:** no sharp price in the run (no flag at that stage), no model run, a started or finished match,
  doubles, team events (Davis Cup, Next Gen, Laver Cup, United Cup). No value flag against a soft book.
- The two track-record lines are fixed text from that replay (`EDGE_LIST_REC`); change them only with a new measurement.
  The view ends with "18+ · Bet responsibly · Past results do not promise future results."
- **Test:** `tools/test-model-lists.mjs` (the pick rule, read from the page's source).

## Pro gating
- Free = the rail's own lock (`.is-locked`, set by `sfPlanLocks`); the page adds no rail code. Free sees the whole page,
  the layer breakdown included (founder card 283aa920: not gated for now), with no Upgrade button (removed by the client in the 2026-11-16 handoff). Generate = the avatar menu's
  `.sf-upgrade`.

## Look (handoff design_handoff_stennisfy_model, 2026-11-16)
- **Colours = the export's own values as `--sm-*` tokens** (`tokens.css`; white / black alphas = `color-mix` of
  `--sm-white` / `--sm-black` at the export's %). Player one = blue ring (`--sm-blue`), player two = white; names white,
  underline on hover; links and chevrons `--sm-blue`; green / red only on signed figures and verdict pills; amber only on
  the medium-quality strip segment, dot and pill. **Test:** `test-ten418-model.mjs` "look".
- **Colour pass 2026-11-18** (`design_handoff_stennisfy_model/CHANGES_2026-11-18.md`): the page paints no ground of
  its own (the shell's `--page-bg` = the Today's Matches background shows); the page title, sub line and "?" sit in a
  header card (`--sm-card`, 1.25px 6% edge, r12, 18/26; title 24/800, sub 13px muted); every inner box, its caps strip and
  the opened layer panel are ONE colour (`--sm-card`) with a 9% edge; pills `--sm-pill` (#121521) + 8% edge at 5px 12px;
  the "Show all 14 layers" row `--sm-pill` + 9%; `--sm-inner` (#0C0E16) is for wells only (dropdown, switch track, 8% edge);
  no wash on the "now" rows (white 700 text only); a real 0.0pp takes the neutral 5% pill, a dash none. **Test:**
  `test-ten418-model.mjs` "look" (+ mutants `colours 11-18: …`).
- **Owner 2026-12-01 (design pass in chat, approved from a Before / After picture; newer than the hover-only "?"):** every
  "?" on the page (`.sm-q`, five of them) opens a click box "How to read this" (`.sm-qbox`, 380px, `--sm-card`, one
  sentence per line) with the words of its hover text, unchanged; the hover text is taken off as the pointer arrives; a
  click anywhere or a scroll closes it. One delegated handler just before `let edgeCurrentId`, so `smQ(tip)` is unchanged.
- **Owner 2026-12-01 (approved from a Before / After picture):** in the layer breakdown the two figure columns are 66px
  (were 46): grid `minmax(14px,1fr) 62px 66px minmax(92px,240px) 66px 62px minmax(14px,1fr)`, so a long figure
  ("−22.0pp") never runs into the shift pill beside it.
- **Owner 2026-12-01 ("Agree, build it", from a mock-up picture; newer than every "pp" this file names for the page):** the
  page prints percentage points as **" pts"** ("+1.3 pts", "0.0 pts", "−22.0 pts over 21 top-50 matches", "under 0.05 pts"),
  as Tournaments does; the engine's own sentences still carry "pp" and are parsed as before. The pill columns are 76px
  (Market context and the layer breakdown were 62, Fair price 60) so the longer word keeps its side room. The page rules
  copied into `h2h-model/summary.js` (`edgeFigures`, `edgeWhyText`, `edgeQfCourt`) were mirrored; the analysis stays off.
  **Test:** `test-ten418-model.mjs` (every figure assertion reads " pts").
- **Sections:** page head · matches rail (244, one tournament dropdown, no search / day switch / Reset) · Match header
  (48 avatars, Tournament · Surface · Round · Format pills, Match card › = the Match analysis modal, Head to Head › =
  `sfGoToH2H` + `?a=&b=` + sessionStorage `stn_h2h_pair`) · Market context (six rows: Soft open · Soft now · Sharp
  open · Sharp now · Prediction open · Prediction now) · Value layers (strip, legend, toggle, face-to-face breakdown) · Fair
  price & value (Soft · Pinnacle · Prediction market fields, Bet105 read-only with its odds movement pop-up) · Biggest movers. No
  Stennisfy Analysis section while `analysisOn` is off; no Upgrade to Pro.
- **Quality on this page:** the live rule (Good / Medium / Poor) except a layer switched off by a model rule or not
  played in this format, which reads **Not applicable** (grey). A shift under `EDGE_LEVEL_PP` (0.05pp) is level: no pill,
  sub line "· level".
- **Pinnacle is a sharp book, never soft (founder 2026-11-16).** The model's soft reference (`h2h-model/price.js`
  `bestPrices`, behind the Soft Book Value flag) takes the best current price per side across every book on `bookNow`
  except Pinnacle (`config.value.sharpBooks`) and exchanges, as the page's Best soft does. **Test:** `h2h-model/test-h2h.js`
  "Stage 3 soft reference".
- **Verdict pills = the model's own flags** (`stage3.flags`, never recomputed) **plus the prediction market** (founder
  2026-11-21, "Also prediction markets!"): Prediction market value = adjusted fair probability − the prediction market's
  no-vig probability (`edgePredOf`, Kalshi else Polymarket, live) ≥ 5pp (`EDGE_PRED_EDGE` = `value.sharpEdge`); order
  Sharp value → Prediction market value → Soft book value decides WHICH book gives the value. **One badge family (owner
  2026-12-12, as in the phone app):** the flagged side reads **Value** (green), or **Strong value** (filled green) when
  that book's gap is 8.0 points or more as printed (`EDGE_STRONG_TENTHS`); the other side reads No value (grey). The words
  Sharp value / Prediction market value / Soft book value / Market side are no longer printed. No flag on either side =
  No value, red on the side with the larger engine edge,
  grey on the other (the prediction edge counts in that comparison). A typed odd moves only its own gap. **Test:**
  `tools/test-model-layers-1119.js` "value verdict".
- **Biggest movers share** = the three largest shifts over the summed shifts of every layer that moved (absolute values).
- **Base, net adjustment and adjusted fair are shown as computed, with no step line between them** (founder 2026-11-16:
  "follow the design export"). They do not add up because the model applies the rank-tier ceiling and the stage-3
  calibration after the net (h2h-model/model.js).
- **Bet105 odds movement pop-up:** the Today's Matches data path (`PriceHistoryBox.fetchHistory` → `sideRows` →
  `changesOnly`, cut at the start) on margin-removed prices (÷ `EDGE_B105_K`); 312px, below the odd or above it within
  400px of the bottom, 160 ms leave delay. Today's Matches' own pop-up is untouched.
- **Value layers order (owner 2026-12-12):** Not applicable layers (switched off, best of 3, and **H2H record when the two never met**: `edgeNeverMet`, sub line "Not applicable · never met") sit at the end of the list and of the strip; just before them come the layers with no data for this match (`edgeLayerTier`: data 0, no data 1, Not applicable 2); inside each group by weight, then shift. Display only: a never-met H2H moved nothing before either. **Test:** `test-ten418-model.mjs` "H2H is Not applicable when the two never met", + 2 mutants.
- **Fair price & value: three rows, each on the price of now (owner 2026-12-12).** Soft (Bet365, else Superbet), Pinnacle, Prediction market (Kalshi, else Polymarket). The single Pinnacle row is read only: the live Bet105 stream ÷ 0.9956 when it is live (gap against its no-vig), else the latest recorded sharp price from `edgeSharpLine` (gap = fair % − 100 ÷ odd); a stream change repaints it in place, the one-minute tick re-reads the rest. The old typed Pinnacle field and the second Pinnacle row are gone. **Test:** `test-ten418-model.mjs` "Bet105 row" + "fair price: one Soft row", + 2 mutants.
- **Polish (owner 2026-12-12):** from 1200px wide, Market context, Value layers and Fair price & value share one column grid (`@media (min-width:1200px)`), ratings never wrap, and the Adjusted fair percentages sit on one line like Model base. Narrower widths keep each table's own grid. **Test:** `test-ten418-model.mjs` "polish 2026-12-12".
- **Clean-up (owner 2026-12-12, Agree):** Market context has no summary line under its rows (it repeated them). In Fair price & value a book with no price shows empty cells, like Market context; a typed field that is emptied still reads —. **Test:** `test-ten418-model.mjs` market context six rows + "a book with no price", + 1 mutant.
- **The page never says how the model is made (owner 2026-12-12, "it's a secret").** No "Elo-only base, no Pinnacle line yet" on Market context's scope line, no "blended 50/50 with Pinnacle", no "anchors to Pinnacle", no "no Elo rating" in any text or tooltip; the stale note reads "Sharp price read … ago". **Test:** `test-ten418-model.mjs` "never hidden" + "anchor read time", + 1 mutant.
- **Back from the Model (owner 2026-12-12).** Match card (`edgeOpenCard`) and Head to Head (`edgeGoH2H`) opened from the Model push one browser step (`edgeHistPush`) and, for Head to Head, the app trail (`SfNav.push('h2h')`). Back (`popstate` → `edgeOnPop`) closes the card, else follows the trail, else passes the step through. Everywhere else the app still pushes no history. **Test:** `tools/test-model-back.mjs`.
- **Layer dropdown (owner 2026-12-12):** a Not applicable layer shows one chip, "Not applicable" (no weight chip, no second copy); the open layer row carries a soft background so row and panel read as one block. **Test:** `test-ten418-model.mjs` "inactive and not-applicable rows".
