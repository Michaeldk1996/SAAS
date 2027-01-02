# Player Profile page: founder rulings

Applies to the Player Profile page: the TEN-206 renderer (`player-profile-v2.js`, mounted from
`bsp-consult-dashboard.html`), the only player profile since the legacy renderer was retired (2026-10-21).
Restored from CLAUDE.md before 011e3e20 (2026-09-21 trim); TEN-312 N13, founder-approved 2026-09-28.
Newer rulings that also bind the profile: `modal-analysis.md` "Walkovers and retirements" (the TEN-8
"W/O received = win" rule is superseded on the profile too) and "Overview career spine"; `modal-market-edge.md`
(player-profile Market edge basis).

## Profile v2 — founder rulings 2026-11-09 (handoff `design_handoff_player_profile_v2`)
The 2026-11-09 handoff (`Player Profile.dc.html`, `Player Stat Boxes LOCKED 2026-11-09.dc.html`) is the spec for the profile.
Where a ruling below reverses an older one in this file, the older one is superseded (named in brackets).
- **Hand / backhand** ("R / 2HBH") in the identity line, from api-tennis or Tennis Explorer; none on record = a dash.
- **Calendar swings / event country:** 14 swing codes (founder 2026-11-20 added **NA WINTER**, North American winter: the US /
  Mexico hard courts of January–March — Dallas, Delray Beach, Acapulco, Memphis, New York, San Jose, Los Cabos — indoors or out;
  never Middle East, Euro indoor or Sunshine). Sunshine = Indian Wells + Miami in any month; Middle East = Doha / Dubai
  January–March; a late-December opener counts as January; an indoor event in Asia is the Asian swing. **Test:**
  `test-pp2-reconcile.js` "North American winter swing". **South Africa & India** (`zain`, founder 2026-11-21): Johannesburg and Pune in February are a swing of their own, never Middle East.
- **Court speed (profile):** ATP only for now. Band per EDITION on Tennis Abstract's abstract speed, gap = speed − 1.00
  (the tour average): Fast > +0.08 · Medium −0.08…+0.08 · Slow < −0.08; order Fast · Medium · Slow
  [supersedes Q5's Slow ≤ 43 / Medium ≤ 68 on the profile; N4 still binds every other surface].
- **Davis Cup** is one event, one edition per year (founder 2026-11-10, below); no venue — no source we read carries it.
- **Opponent level** (Market edge / Calendar filters, Level & round "Opponent rank") = the opponent's Elo rank.
- **Tour averages** per band and per row come from our own ratings / Database files, never hard-coded.
- **Levels:** ATP 500 and ATP 250 are separate rows, linked by the tournament catalog's level.
- **Derived lines field rates** are built for every filter the tab offers (`derived-field.json`).
- **Watchlist:** the star in the header is real — stored per member (signed in: the account; signed out: this browser).
- **Calendar record = Calendar only** (founder 2026-11-26: Streaks removed — tab, page switch, run timeline, ladders and
  their code; supersedes the 2026-11-09 "Streaks tab is back"). The 2026 tab and the fixed five-band Swing row stay gone.
- **Sign colour by sign only, as the export draws it:** no ±3 / noise dead zones and no one-green-one-red rule on the
  profile [supersedes "vs Field dims within sampling noise" and "One green, one red per table"]; grey only at a rounded 0
  or no sample.
- **Money is always units (u), never % of bankroll** — the one point where the export is NOT followed.
- **Favourite = the shorter closing price of the two in that match** (underdog = the longer); a favourite is offered the
  minus handicaps and +1 / +1.5 [supersedes "favourite = price < 2.00" on the profile and "Bettable side only"].
- **Level filter:** All · ATP · Challenger · ITF — ATP main draw and ATP qualifying are one ATP [supersedes Task E's split
  on the profile].
- **Small samples: no mark.** No "small sample · n=X" and no "under 5" tag; under the floor of 5 a row is grey, rates and
  bars are dashes, sorted to the foot [supersedes fx3 D11 on the profile].
- **Match sheet bars from the profile:** player A `#5b9bff`, player B `#e7e9ee`, by player, as the export draws them
  [supersedes the leader / trailer bar rule for a sheet opened from the profile only].
- **Ratings:** the house Serve / Return SUM stays (`house-ratings.js`), never a score out of 100.
- **Renames / removals:** Draw record → "Level & round"; Market edge's "No price" card goes (its count moves to the (?)
  note). **The Career record's Tier control stays, as the design draws it** (founder 2026-11-10, "follow the design";
  reverses the 2026-11-09 removal): All · ATP · Challenger & ITF after Window, on the Record tab only.
- **Colours follow the export:** blue Applied chips and the export's surface hues are allowed on the profile (named
  tokens in `tokens.css`, never raw hex in code).

- **How the 2026-11-09 rulings are applied (implementation, each a test):**
  - **Calendar swings** come from the match's own month, surface, court and the catalog's event country
    (`calSwingOf`, `pp2EventCountry`): AO Jan → AUS, Dubai Feb → M·EAST, Rio Feb clay → GOLDEN, Rotterdam Feb indoor →
    E·INDOOR, Indian Wells → SUNSHINE, Madrid → EU CLAY, Wimbledon → GRASS, Hamburg Jul → S·CLAY, Cincinnati → NA HARD,
    Shanghai → ASIA, Paris Nov indoor → EU INDOOR, Davis / Laver / United / ATP Cup, Hopman, Olympics → TEAM (muted, out
    of every yield). **Test:** `test-pp2-reconcile.js` "the swing rule places the tour's own events".
  - **Opponent level** (Market edge, Calendar) = `pp2OppEloRank`: the opponent's rank in the weekly Elo snapshot strictly
    before the match day, at most 7 days old, on `fhEloAt`'s namesake guards; no snapshot in that week → in no level but
    All, the count stated in the Calendar's (?). The history loads only when one of the two boxes opens (`pp2EloNeed`).
  - **Level & round** reads the per-match file (`splits-matches/<key>.json`, the Draw record drill's rows). **By round
    reads Round 1 · Round 2 · Round 3 · Round 4 · Quarter-finals · Semi-finals · Finals** (founder 2026-11-10, "Best is
    Round 1, Round 2 etc"): rounds before the QF are numbered from the DRAW's first round (a seed's bye is his Round 1),
    which is a Grand Slam's R128, a 96-draw Masters' R128 (Indian Wells, Miami; Madrid, Rome, Shanghai from 2023), any
    other Masters' R64 and every other event's R32 — or earlier where his own matches at that event reached an earlier
    round (`splRoundKeyer`). **Test:** does a 28-draw ATP 250 seed's first match (R16) read Round 2? It must. ATP 500 / 250 by the catalog
    (`pp2EventCategory`); an ATP Finals row only when he played it. **Test:** `tools/test-draw-record-drill.js` (+ 20 mutants).
  - **The Players page watchlist** is a "Watchlist · N" strip above the search, in the Favourites strip's pattern (the
    export draws no list). **Test:** `tools/test-pp2-watchlist.js`.
  - **Tiles: every tile reads the export's words** (founder 2026-11-10, "Now use the new words!"; supersedes Q1/Q2's
    backing-units headline, the "best split" line and the 2026-10-30 "N of M on Bet365" count on the tiles only):
    Record per tournament "14–4 Cincinnati" / "78% · best event · career" (the event with the best win rate at 10+
    matches); Level & round "40.7% vs Top 10" / "61–89 · best: Grand Slams 77.1% · tiebreaks 248–161" (career-splits,
    career scope; levels Grand Slams · Masters 1000 · ATP 500 & 250, 10+ matches); Match-up "81% vs AB" / "Attacking
    Baseliner · his best archetype · 132–30 · career"; Market edge "2.60% yield" / "flat stake · +6.6pp vs tour · fav
    0.3% / dog 12.6%" (the tour clause only once the baseline loads); Live trading "88.4% set 1 → match" / "61–8 after
    set 1 · 4–10 from a set down · hold 88.3%" (10+ matches after winning set 1; hold = the heatmap's all-sets figure,
    left out when not held). The fx3 D10 overall fallbacks, the pending / not-built states and the paused-splits suffix
    (ruling 1, 2026-10-20) stay.
  - **Davis Cup is one event, one edition per year** (founder 2026-11-10, "just re-group the Davis Cup"): every tie of
    a season is one group, "Davis Cup 2023" + its record (no furthest round), matches newest first. No venue: no store
    we read carries it. **Test:** does any year appear twice in the Davis Cup row's editions? It must not.

- **Founder 2026-11-10 fixes (each one a test in `tools/test-pp2-reconcile.js` unless named):**
  - **Career record opens on Career** (Window), Record tab, every time it opens; Ratings reads the same Window.
  - **Every record opens a box, never a dropdown or a side panel:** a Career surface row, a Record-by-season cell (year,
    total, surface, Career row) and a Calendar grid cell open the export's drill box (`drillBoxHtml`: 72% scrim, 820px
    card on `--edge-16`, title "<scope> · W–L · N matches", sub "… grouped by tournament · click a match for its stats",
    the match list under calc(100vh − 230px), the note + "H / A = closing price on him / the opponent"). The Calendar box
    keeps a P&L column (flat 1u; a void retirement reads "void"). Esc, × and a scrim click close it.
  - **A (?) after every drawer's subtitle** (`MODAL_INFO`, the export's pageInfo text), plus the DNA panel's (cr3). Text
    the export gets wrong against a standing ruling is corrected, never shipped: the rating is the house sum (never "out of
    100"); "tour" is the players we hold (never "the ATP field"); backing is Pinnacle else Bet365. Market edge's scope line
    carries its real priced count.
  - **Ratings:** the paragraph under the tiles is removed (its data facts — matches in the window, Elo has no window, an
    estimated or missing axis — sit in the DNA (?)); the DNA draws two continuous lines: tour a solid `--text-label` 1.25
    line, the player a 2px `--bar` line over the export's top-down fill (34% → 6%) with ringed vertex dots; no dash.
  - **Colours = the export as drawn, inside the profile only:** `tokens.css` names the export's values apart from the
    foundation (`--pp-x-*`: card #0E1019, inner #0C0E16, selected #131623, text-soft #DDE0EA, label #A3AABE (one palette, founder 2026-11-28; were #C6CCDB / #8B96B5), pos #3DD68C,
    neg #E0616F, link #5B9BFF — the foundation tokens themselves are untouched, `test-ten286-layout.mjs` locks them); the
    profile mount carries `.pp2-x` and its own `PP2_PALETTE_CSS` maps them onto its surfaces (night only). Removing that
    one mapping returns the profile to the foundation palette. Drawer icons are `--link`. Tile strips sit on `--inner`.
  - **Record per tournament detail = the export's panel:** `--inner` on `--edge-16`, the sticky head (Date · Opponent · Rd ·
    Sets · Set scores · H · A) on `--inner` with a 10% rule, group rows 11/5 padding, match rows 6px.
  - **Court speed:** band tiles and the selected band's four tiles centre their values (founder; the export draws them
    left-aligned).
  - **Side-by-side pass (founder 2026-11-10, "pixel-perfect"), each item read off the export's markup:** the header's state
    strip is centred in the row (LOCKED 2026-11-07 :94) with 6% cell rules; the page ends on the export's foot (a 6% rule,
    "Stennisfy" mono 11); Davis Cup's surface reads "Mixed" when its ties span surfaces; Court speed: the pills read "All",
    the head shows the band's speed range left and "All N matches · … · ±Xu" right, the list "Set scores" with comma
    scores and "DD.MM." dates, the top line ends on the total units; Match-up's line prints the win rate; Market edge's tabs
    are 10/11px padded and the return carries "Return · flat 1u stake"; the DNA figure sits 9px outside its vertex (inside it
    above 85%, so it never covers an axis name) and no tile carries a "↓ better" mark; Level & round's Sets & games bolds
    Sets and Service bolds Holds and Breaks, and "Over 3.5 sets" is a Results row only; the Calendar's By swing carries the export's "i" (how the swing figures are counted).

- **No legacy fallback (founder, 2026-10-21).** The TEN-206 renderer is the only player profile: the legacy
  full-page view (`buildPlayerProfileHtml`, `ppCareerYears`) and its `?pp2=0` / `stennisfy.flags.pp2` switch are
  retired. A profile that cannot paint — the module did not load, or its mount refused or threw — shows
  "Couldn't load this profile" and a Retry (a missing module is fetched again first), nothing else.
  **Points at Risk is retired with it** (TEN-172/173: the tile, its breakdown drawer and the profile's
  `points-at-risk.json` loader lived only in the legacy view); no profile shows a Points at Risk figure.
  **Test:** force a failed mount — the view holds only that message and Retry, no digit, and a lazy repaint
  leaves it (`tools/test-pp-load-error.mjs`).
- **A profile shows only the player asked for (market-edge-box, founder 2026-10-29).** Opening B from A's profile swaps
  the view to a neutral "Loading profile…" shell at once (no name, no figure) while B's profile file and first-paint data
  load (`pp2ShowLoadingIfOther`, from `psOpenProfile`, `showPlayerProfile` and `showPlayerProfileV2`); a repaint never
  redraws a mounted profile that is not the one asked for (`PlayerProfileV2.currentKey`); a player whose lazy
  `profiles/{key}.json` is not loaded yet is fetched, never a silent no-op with A still up. **Test:**
  `tools/test-market-edge-box.mjs` "A then B" (mutants `no-shell`, `repaint-any-key`). Measured on live data, 6 pairs × 50
  samples: 6 of 300 showed A after B was asked for before, 0 of 300 after.
  **From another page, no list flash (founder 2026-10-30):** every open from another page (`psOpenProfile`, a match card,
  the Match analysis header) goes through `sfGoToProfile`: the Players switch lands straight on B's loading shell; a plain
  click on the Players tab still lands on the list. **Test:** same file, "from another page" (mutant `list-flash`).
- **Player Profile — export parity (founder ruling 2026-08-01).** The Player Profile page
  (`buildPlayerProfileHtml`) drops three intentional enrichments the export lacks. **(1) No "Surface record"
  rail card** — the Layer #4A career + rolling-52-week per-surface card is removed; the left rail carries
  only the **Surface performance** bars. **(2) Recent form is a flat, most-recent-first list** — one row per
  match, labelled inline with its tournament, **not** grouped under per-tournament headers (tournament
  grouping stays only in the modal Form tab). **(3) The header archetype line is a single archetype label**
  (e.g. `All-Court Elite`, or a composed `A / B`) with **no appended "· <surface> Specialist" tag**, coloured
  **primary text** — never brand blue (Blue rule). These are the **fourth** export-has-not / product-had
  divergence resolved toward the export, alongside Extra-stats, the Summary view and the H2H trend.
  *Colour value (TEN-376 foundation):* primary text is `--text`; every colour is a `tokens.css` token.
  *Scope note:* this ruling named `buildPlayerProfileHtml`, retired 2026-10-21. Whether the three parity points
  bind the TEN-206 renderer has not been re-ruled.
  **Test:** the profile rail has no "Surface record" card; Recent form shows no tournament group headers;
  the archetype line is one label in primary text, not blue and with no Specialist suffix.
- **Recent form counts the Form list** (founder TEN-383, 2026-10-04): Laver Cup and exhibitions are never a Recent form
  row — the ribbon (rate, strip, chips) and the full ledger, in both renderers; Davis Cup and United Cup stay; records keep
  every match. Rule and test: `modal-form-h2h.md` "A Laver Cup match never becomes a Form row".
- **Recent form reads the career record's matches, every one priced where any source has a price (founder 2026-11-16,
  "still fix this, all players need a price"; for the profile this supersedes `pipeline-records.md` option A's "the
  record's Tennis-Explorer-only rows" exclusion).** The ribbon, the full ledger and the header's run read the api-tennis
  rows plus the rows only Tennis Explorer lists (`career-record/<key>.json` `add`; walkovers and unconfirmed rows out),
  cut like recentForm: this season + down to the 18th form row (`formMatches`). A row the Market edge shard does not
  price takes the site's one price join (`window.pp2DrawJoin` → `H2HPage.priceJoin`: Pinnacle closing, else Bet365; for
  the lower levels the master's snapshots), so a Challenger / ITF row prints the price every other surface prints. Test:
  does a lower-league player with matches on Tennis Explorer show 18 form rows? (Snoussi 15 → 18, Matthysen 17 → 18, 8
  of 18 priced each, 16 Nov.) `tools/test-pp-form-te.js` (control: without the record file, the feed rows alone).
  Tennis-Explorer-only matches are priced from their own Tennis Explorer page (te-pre21-import, 17 Nov: 604 added); about
  1,100 TE pages list no bookmaker, so those rows stay a dash with their reason. No recurring TE run (founder 2026-11-17:
  new matches come through our own feeds with Pinnacle closes).

- **Per-event Backing = the ONE price join across the site (founder ruling 2026-10-08, TEN-402 card 01102d24;
  supersedes Q8's "the Match analysis Tournament tab's rows" and the 2026-10-07 "keep the tab join").** Record per
  tournament → each event's Backing column, the "Backing him here" tile (units, and "+Y.Ypt vs market" from 5 priced),
  the box-3 headline and every edition row's H / A are ONE model (`trProfileModel`, read by `trProfileBacking` and
  `trProfilePriceOf`): the event's main-draw rows (walkovers and qualifying out) resolved to career-history and priced on
  the **Database join** — `database-yield.json` rows plus the retirements behind its flag (`DatabaseTab.priceRows()`),
  Pinnacle closing, else Bet365 closing, per match, through the Head to Head page's `h2hPriceJoin` — flat 1u, **a
  retirement settled on Pinnacle rules** (founder 2026-10-22). Never the closes shard (`match-closes/`), never the market-edge
  shard's attribution or price. A row the join lacks (no career-history row, no archive row) is `—`; an exact price tie is priced at the tie since the
  founder ruling of 2026-10-16 (`tieRows`, `database.md` "Price join").
  The Head to Head page's Tournament card reads the same model, so both print the identical figure (Alcaraz, US Open
  +7.1u / 32 priced on 8 Oct 2026). The Match analysis Tournament tab (`trModelFor`) prices on the same join since the
  founder ruling of 2026-10-09 (card 7bc622d5; `modal-analysis.md` "Tournament tab → Prices"): for an event whose match
  lists agree, its Backing equals this column (Alcaraz, US Open +7.1u / 32 on all three surfaces, 9 Oct 2026). Apply: on a profile event, sum flat 1u over the detail
  rows that show an H price; it must equal the tile and the column. **Test:** `test-ten332-tournament.mjs` "ruling
  2026-10-08" (Database prices ≠ closes ≠ market shard; the flagged retirement in; the Database-rows-only control;
  pending / failed words), `tools/test-ten332-mutants.js` (TEN-402 mutants).
- **The Database join loads AFTER the profile shows (founder ruling 2026-10-09, TEN-402 card 7bc622d5; supersedes the
  2026-10-08 click-time load).** `database-yield.json` + `database-yield-players.json` (~410 KB gz) are requested by
  exactly two profile triggers, never by the profile open or by a render: (1) the first idle moment after the profile's
  first paint (`pp2MountNow` → `pp2DbJoinAfterPaint`: two animation frames, then `requestIdleCallback`, timeout 1 s) —
  chosen because the Record per tournament tile is on screen by default and must fill without a click; (2) opening
  Record per tournament or one of its events (the module calls `window.pp2DbJoinNeed`), so a click before idle, or after
  a failed load, asks at once. Reading the model (`trProfileModel`) never starts the fetch: not asked yet = pending.
  Until the join lands every Backing figure — the box tile, the column, the "Backing him here" tile and each edition
  row's H / A — is a **neutral loading state** (a blank box, `data-pp2-pending="backing"`; the tile keeps "loading
  prices"), never `0`, never `—` and never a closes / market-shard price. A failed load prints `—` ("prices
  unavailable", `BACKING_FAIL_TXT`) in the column, the "Backing him here" tile **and the Record per tournament box**
  (R3 fix 2: the box never falls back to another metric such as "82% · all events · 305–68" — that W–L fallback is the
  answer only when the join answered and no event clears ten priced); the next open (profile or Record per tournament)
  retries, and a retry that lands paints the Backing figure. **One fetch per session**: `sfDbJoinLoad` keeps its
  promise and the Database tab's `loadBase` / `loadNames` keep theirs, so the profile, the Head to Head page
  (`h2hEnsureDb`, which keeps no state of its own — R3 fix 1) and the Database page share the same rows.
  **Apply (the rule is the load ORDER, not a speed figure):** open a profile on a cold tab with the network panel open —
  (a) no `database-yield*.json` request starts before the profile header and boxes are painted (the two files are
  requested after first paint); (b) the Record per tournament tile then fills (Alcaraz: +7.1u US Open · 32 priced);
  (c) opening Head to Head or Database afterwards requests neither file again (one fetch each per session). First-paint
  time is NOT the test: measured 9 Oct 2026 (Alcaraz, cold cache) the medians moved ~643 → ~360 ms at 20 Mbps with large
  run-to-run variance, and 176 → 174 ms unthrottled — within noise; an independent re-measurement found no gain beyond
  it. Only the order is proven. **Test:** `test-ten402-r2l.mjs` (the real loaders and module: no request before paint /
  until asked, pending ≠ 0 ≠ "—", one fetch per session, failed → retry, the box on a failed join, the H2H page on the
  shared state), `tools/test-ten402-r2l-mutants.js`.
- **One event, one identity in the join (founder 2026-10-14, Pinnacle archive item 6).** Record per tournament meets its
  career-history rows through `trSameEvent`, which also accepts two names with one `tournament-identity.js` identity:
  "Canada Masters" = the career row's "Montreal" / "Toronto" (the season filter beside it ties each row to that year's
  edition, so the year decides the host), "Queen's Club" = "London". The substring test alone left 186 + 62 rows unjoined
  (measured 14 Oct). The Match analysis Tournament tab uses the same function. **Test:** `tools/test-trsameevent-identity.js`
  (the pre-fix test as control; London Olympics stays apart).
- **Fresh profile data (F1, founder ruling 2026-10-14).** A board player's fresh build is written to the profile cache
  every run (`bsp-pipeline.js` `buildPlayerProfiles` pass 1), so a player who leaves the board serves his last board build —
  never an older copy the 14-day TTL would reuse. A cached profile built on or before the day of a later board match of that
  player (a `captured-closes-pinnacle.json` row with his key) is stale and rebuilt (`profileCacheStaleByBoard`). Why:
  Musetti's cache was built 6 Oct, he played Zhou on 9 Oct and left the board; his career-history and recentForm ended on
  3 Sep until the TTL ran out (23 rows on 14 Oct). **Test:** `tools/test-f1-profile-cache.js`.
- **Set scores from career-history (F2, founder ruling 2026-10-14).** Record per tournament's Set scores column reads the
  career-history row the join meets for every edition row, all years (`tournJoin`); recentForm (this season + the last 10)
  still overrides with the same data where it holds the match. A row the join cannot meet stays a dash. **Test:**
  `tools/test-f2-set-scores.js` (Musetti Shanghai 2023–2026; control: career rows without sets → dashes).
- **"After the archive" on a dateless row (F4, founder ruling 2026-10-14).** A row with no date takes the reason from its
  edition (`trPxAfterOfEdition`: that season's dates in tournament-profiles.json, else its latest edition moved to the year;
  a later year needs no dates). An edition starting on or before the archive's last day, or one with no dated edition, gets
  no reason — never a guess. **Test:** `tools/test-f4-after-archive.js`.
- **Live-edition rows (R3 fix 3).** A Record per tournament row dated after the Database archive's last match
  (`database-yield.json` `meta.dateRange[1]`, 13 Sep 2026 on 9 Oct; e.g. Alcaraz Tokyo 2026) has no closing price on
  record yet: its H / A print `—` and the whole cell carries the Match analysis Tournament tab's hover, "After the
  Database archive's last match (13 Sep 2026): no closing price on record yet" — ONE string (`trPxAfterTitle`), read
  through `window.trPxAfterOf(date)`; never copied. **Test:** `test-ten402-r2l.mjs` "R3 fix 3".

- **One match sheet: the step-3 stats sheet (founder TEN-384, 2026-10-05).** Ribbon chips, ribbon and ledger strip cells,
  ledger rows (incl. their W/L square) and every drill row with a sheet hook open the Match analysis stats sheet
  (`fhOpenSheet`, tabs Match · Key stats · Set N · Point by point, opening on Key stats) through the host bridge
  `pp2OpenMatchSheet`; names go over as "I. Surname", prices as the row's own H / A. The TEN-206 §8.1 profile sheet
  (`renderSheet`) is retired. Tones (Q3): avatar, rank badge, Key-insight icon tiles and the open ledger row = `--selected`;
  avatar and badge carry an `--edge-16` hairline, the badge a 3px `--page` ring. Ledger filters (surface and price) sit on
  the Darker track (Q4). **Tests:** `tools/test-pp2-reconcile.js` "every ledger row that advertises a click",
  `tools/test-match-panel.js` "the hand-off gives the step-3 sheet", `test-ten330-form.mjs` TEN-383 profile test.
- **Record modals (founder TEN-384 rulings, 2026-10-05; builder rec).**
  - *Q1 Calendar record* tabs are **Calendar (default) · 2026**; the Streaks tab (tiles, run timeline, "What follows a
    run") is removed with its code.
  - *2026 tab* (founder second card, 2026-10-05): three white tiles — Win–loss ("2026 season"), Win rate ("N matches",
    whole %), Best result (short event label via the host's `FH_TCODE`, else our name; support "round · month") — over
    the career spine cut to `CAL_SEASON`, every match counted (the Form rule's exhibition cut is ribbon/ledger only).
    Best result = deepest round (a won final = title), ties → bigger event → earlier; month = the event's first match.
    Then "Month by month · 2026": one row per month played (13.5/700 name + grey event note · W–L · rate · ›, 11×10,
    `--edge-6` hairline, scrolls at 420px); rate ≥ 10 full white 700, 5–9 12.5/400 grey + "small sample · n=X", < 5 a
    dash. A row opens that month on the ledger grid (`ledgerRowHtml`; open row `--selected`, panel `--card` +
    `--edge-6`); its rows open the step-3 sheet. No grid row, priced strip or Swing row on this tab.
  - *Calendar tiles* (founder correction): Career yield (white, "N priced matches") · Best month · Worst month (white
    month name; only the pp under it is green/red; n ≥ 10 priced gate) · Seasons on record ("N matches · S seasons").
    No Best / Worst stretch tiles.
  - *Market edge box* support line quotes the modal's All-tile tour figure (the Database aggregate, from
    `tour-baselines.json`). It draws complete on first paint (see Q8). No baseline yet (or the file failed) = the tour
    clause is left out, never "tour —" (fx2). Never the shard's `tour.all`.
  - *Q2 Swing row* = band colours on the bar only: 4px, r2, 75% opacity, `--viz-hard / --viz-clay / --viz-grass /
    --viz-indoor`, night and day; the surface name sits centred under the bar in caps `--text-label`.
  - *Q5 Court speed* = 3 bands (Slow ≤ 43 · Medium ≤ 68 · Fast) as three tiles side by side, slowest to fastest; a
    band that opens its matches is a clickable tile (7 / 16 / 24), a sub-minimum band a stat box (`--edge-6`); chips on
    the Darker track; figures mono, labels Hanken caps, no surface colours.
  - *Q4.6* Record per tournament goes up to 1440px; its helper, list footnote and in-detail explainer are removed (the
    stored-record disagreement line stays — a data disclosure).
  **Test:** `tools/test-pp2-reconcile.js` "TEN-384 Q1", "2026 tab ·", "Calendar tiles ·", "Market edge box = All tile", "Court speed: chips on the Darker track…", §5.3 items 2–3 / 6–7.
- **A listed walkover row opens no match sheet in the Versus playing styles drill (founder 2026-10-31).** Walkovers are
  listed there (2026-10-22) but no ball was played, so the row carries no `data-pp2="sheet"` hook; every played row does.
  **Test:** `tools/test-pp2-reconcile.js` item 31 (hooks = counted rows × 9) and 31b (a walkover row has no hook; control:
  T. Griekspoor, Big Server + First Strike, 34 rows + 2 walkovers → 324 hooks without the rule). The Draw record drill keeps
  its own ruling (every row opens the sheet) until ruled otherwise.
- **TEN-384 step-4 rulings, Group C (founder card, 2026-10-05).**
  - **Q6 · no Back/Fade and no surface controls.** The heatmap pop-up renders Hold | Break only (`HB_SHOW_SURF = false`). Market edge Match winner is the backing side over all surfaces (`MKT_SHOW_FILTERS = false`). The state paths behind both stay wired.
  - **Q7 · Draw record Opponent stops at vs Top 10.** There is no vs Top 50 row, dash or note: the career-splits files hold no Top-50 split. *Early rounds* is a render-only By round row. It is recomposed from the Round of 16/32/64/128 **counts**. Its Service rates print "—" because the store keeps those as rates, without their counts.
  - **Q8 · Market edge tour baselines = the Database Tour aggregates** (checked: they are real computed data, from `database-yield.json`). As favourite = Favourites All, As underdog = Underdogs All, All = both sides pooled. The arithmetic is the Database's own.
    - **Baselines file (founder ruling, 2026-10-05).** `tour-baselines.json` (~1 KB, ≤ 10 KB) is written by `build-database-yield.js` in the same run as `database-yield.json` (drop-in job; published by `pipeline.yml`, in the assert list). The host loads it WITH the profile data (`loadTourBaselines` inside `loadPlayerProfiles` / `ensurePlayerProfile`) and bridges it as `window.tourBaselines`. **The Market edge box never loads `database-yield.json`**; the module names no such URL. *TEN-402:* the per-event Backing's one join is read by the HOST through `DatabaseTab.priceRows()` (`sfDbJoinLoad`, once per session, shared with the Database and Head to Head pages: ~215 KB + ~196 KB gz) — accepted by the founder (2026-10-09, card 7bc622d5) on condition it loads only after the profile shows; see "The Database join loads AFTER the profile shows" above.
    - **First paint is complete:** `showPlayerProfileV2` waits for the player's market-edge shard (cached after the first open, capped at `PP2_FIRST_PAINT_WAIT_MS`) before it mounts, so the Market edge box never paints "no priced matches on record" / "tour —" and then fills.
      - **fx2 · every other per-profile load starts at CLICK time** (`pp2StartLoads`), in parallel with the shard, not after the wait.
      - **fx2 · past the cap, loading claims nothing:** the host marks the shard in flight (`window.marketEdgePending[key]`), and the box paints a neutral pending figure + support line (same boxes, `&nbsp;`, `data-pp2-pending`) until it lands, then paints once; the Market edge modal says "Loading the priced matches." A settled empty shard still says "no priced matches on record".
      - **fx2 · every leave path cancels the deferred mount** (`pp2CancelPendingMount`: Back / `showPlayerList`, every sidebar page switch, a legacy profile open); the timer mounts only if its sequence is current AND the Players page is active (`pp2MountStillWanted`).
    - **Price join (founder ruling TEN-384, 2026-10-07, option "me"):** the file and the Database use ONE join — each row priced Pinnacle closing when both Pinnacle prices are valid, else Bet365 closing (`build-market-edge.js` `pickBook`), every season. `tour-baselines.json` is `basis: 'market-edge'`, `equalsDatabaseTour: true`, computed from the same rows as `database-yield.json` (the `--baseline-basis` flag is gone). Today: All −4.37% · Favourite −1.78% · Underdog −6.96% over 40,972 matches (Pinnacle 38,830 / Bet365 2,142). Rule text: `odds-archive.md` "Price join".
    - **Test:** `test-pp2-reconcile.js` "Q8" (file = Database `agg`/`bands` over `database-yield.json`, size, never requests, publish wiring).
  - **Heatmap cell colour = the gap to the pair's all-sets rate** (founder TEN-417, 2026-10-10, SUPERSEDES U3's ≥ ±3): **neutral within ±3 inclusive, green from +4 pts, red from −4**, the same rule as Live. The gap is taken on the printed integers, and the tooltip word follows the same band ("at global · −3 pts vs this bucket's global 83%"; "above global" from +4, "below global" from −4), so colour, word and printed figure never disagree. **Test:** `test-holdbreak-engine.js` "TEN-417: −3 / +3 … −4 / +4". Cells with n 5–9 get an 8%/16% wash; n ≥ 10 get 16%/36%. The all-sets cell is never tinted. **Test:** `test-holdbreak-engine.js` 1c, `test-heatmap-shape.js`.
  - **Market edge on every level (founder 2026-11-01, Task E; replaces the 18 and 23 Oct rulings that kept Market edge on the
    main draw).** ONE level filter on both tabs — All · ATP main draw · ATP qualifying · Challenger (main draw + qualifying)
    · ITF — replacing Derived lines' All / ATP / Challenger & ITF, beside the window, format, surface and speed filters. A
    match's level: its feed tier, its qualifying mark (the masterClass test), and inside Challenger & ITF the event's own ITF
    name (M15 / M25 … / ITF / Futures). **Records only below the ATP main draw** (founder 2026-11-01: "Records only, no ROI":
    those prices are mostly snapshots): Match winner's default is ATP main draw, its view unchanged to the byte; every other
    level shows All · As favourite · As underdog · No price (summing to All, each with its W–L) and "K of N priced on Bet365",
    never a yield, ROI or unit. "No price · N · X% of total" sits beside the role cards on both tabs. Team events never enter
    ROI or a favourite / underdog figure. **Test:** `tools/test-market-edge-levels.js` (the main-draw view equals the module
    before Task E once the three additions are removed; MUTANT: Challenger rows filed as ITF → red),
    `tools/test-derived-lines-drill.js` S (the five levels), `tools/test-derived-field.js` (the field per level).
  - **Derived lines: "Vs avg pp" is withdrawn; Field and vs Field replace it (founder rulings 2026-10-23).** Vs avg compared a line with the player's own other lines (an easy line read as an edge): not computed, not shown. **Field (tier)** = the same line, same Window · Tier · format · card · Surface · Court speed, pooled over every player-side in the database (`derived-field.json`, built each pipeline run by `tools/build-derived-field.js` from the page's own `lineCoverage` — same exclusions, retirements, void rule); **vs Field** = player rate − field rate, pp. The header reads **"Field"**, with the muted note "Field = tracked players under the same filters" under the table (never "tour"). **A match that is not ATP main draw takes its favourite / underdog from the site's one price join** (founder 2026-10-31, "join for lower levels"; replaces 2026-10-23's "Challenger & ITF has no favourite / underdog"): ATP qualifying, Challenger and ITF rows priced by the join (`window.pp2CareerClose`: Pinnacle, then Bet365, then a dash — the price the career record shows) carry `joinRole` and count on every card and tier; an ATP main-draw row keeps the Market edge basis only (no join role); a row is qualifying, never ATP main draw, when it carries `qualifying`, a "qualif…" round or Tennis Explorer's "Q-" round (Q-R16, Q-1R, Q-QF; 2026-10-31, `masterClass`). Market edge itself stays ATP main draw (no cents, P&L or yield from the join). Lower-level prices are snapshots, so the cards read "priced under 2.00" / "priced 2.00 or longer", never "closed". **Test:** `test-derived-lines-drill.js` J (+ two mutants); without a join price the cards hold no match (C). The Field is built without the join, so a lower-level favourite / underdog Field cell is a dash. **vs Field dims within sampling noise (founder ruling 2026-10-23):** dimmed when |gap| ≤ 2 × √(f(1 − f)/n), f = the Field rate, n = the player's covered + not covered (voids and retirements out), on the unrounded gap; a gap beyond it keeps full ink. Altmaier L24 · ATP · underdog · +1.5 sets −6.0pp on 55 dims; Alcaraz Career +3.5 +16.5pp on 359 does not. **Test:** `test-derived-field.js` N + mutant. A field of n < 10 dims like the player's. **vs Field by sign (founder 2026-11-20, replaces 2026-10-24's one green / one red and the noise dimming of its ink):** every vs Field value above the field is `--pos`, below it `--neg`; grey only at a rounded 0.0pp, a dash with no field figure. The noise flag stays as data (`data-lc-noise`) and no longer greys the ink. Applied to vs Field only: the Rate, the Field and the bar never take green / red. `lcBestWorst`. **Test:** `test-derived-field.js` K + three mutants (the old one-green rule, the old noise dead zone, a coloured Rate). No file (404, a failed build) = a dash. **Test:** `test-derived-field.js` F (one player's field = his own tallies, every cell), R, [neg]; `test-derived-lines-drill.js` A.
  - **Derived lines population, ±3.5 / ±3, filters, drill (founder briefs 2026-10-21 / 22).**
    - **Population = the Career record's counted rows** (`drillScope`), every tier and year; never cut for want of a price. **Test:** record = Bo3 + Bo5 + every match out, by reason (+ undated) — `test-derived-lines-drill.js` P.
    - **Out of every line, every filter (rulings 2026-10-22):** NextGen (by name, or every set first-to-4); a best-of-3 decided by a **match tiebreak** stored as a set (`lineFormatOf`: decider won on 10+ — by 3+ always, by exactly 2 unless a Slam / Davis Cup / Olympics advantage set; or a 1-0 decider). A decider won on 9 (9-7) is a real advantage set and counts. Walkovers (no score), level set counts and other short sets also out, each counted in the note. **Test:** X (no NextGen / match-tiebreak match in any line or tab).
    - **Retirements are shown, never counted.** Never in a record, rate or Vs avg; listed on every line's **Retired** tab ("Retired — not counted", never "void"). No retired count on the family label (founder 2026-10-23). Roster-wide 3.3% of counted matches are retirements (10,007 of 305,424, 2026-10-23); none walkover-flagged. A retirement's table: Bo5 for a Slam main draw, a Davis Cup tie through 2018, or 3 sets already won; else Bo3 (`lineRetiredFormat`). No margin is read off an unfinished match (dash). **Test:** D (tabs = n + retired; a retired match in a record fails), [neg] mutant.
    - **Bettable side only (founder ruling 2026-10-23).** As favourite: the − games and set handicaps; As underdog: the + ones; All matches: every line. Total games and Match shape in every card. A hidden line leaves the table (and its Vs avg baseline), never dashed. **Test:** B.
    - **Thin samples are shown dimmed (2026-10-23).** Below n = 10 (threshold unchanged) the rate, bar and Vs avg are real values in `--text-label` with the bar at 0.4 opacity; no "n < 5" / "small sample" text anywhere; zero matches is a dash. The Vs avg mean still takes rows of n ≥ 5 only. **Test:** N.
    - **Surface filter (2026-10-23):** All / Hard / Indoors / Clay / Grass, the Career record's own per-match cell (`drillScope` `cell`, `seasonCellOf`); a row with no surface (or an unresolved court in an Indoors-split season) counts under All only. Second control row, under Window / Tier / format, fixed widths. Vs avg follows it (the filtered table's mean). **Test:** U (the five buckets partition All, every line and result).
    - **Court speed filter (founder 2026-10-23):** All / Slow / Medium / Fast / Unrated, beside Surface, fixed widths. The band is exactly the Court speed record's `speedBandForRow(speedRowOf(r))` (no cut-off in this module, none inferred from surface or event); a venue with no rating is **Unrated**, under every tier (ATP rows 88–100% banded, Challenger & ITF 2–8%, 2026-10-23). The record has no speed cell, so under a speed filter the note's record figure is the filtered list's own count. **Test:** Z (the four buckets partition All, every line and result) + mutant.
    - **Games handicap (Bo3 only) order:** −4.5, −3.5, −3, −2.5, +2.5, +3, +3.5, +4.5. Bo5 keeps its own ±3.5 / ±6.5 and gets no ±3. **±3 is a whole line:** margin exactly 3 = **void** (the ±3 push, nothing else); record W–V–L; rate = W ÷ (W + L). **Test:** +3.5 W = +3 W + +3 V.
    - **Window** Last 52 weeks / Last 24 months / Career (default Career; 52 weeks = the record's 364-day cutoff; 24 months = same day two years back) and **Tier** All / ATP / Challenger & ITF (the record's assignment: a season with no tier split counts under All only, stated in the note) re-cut every figure, Vs avg and the drill. **Test:** ATP + CH = All on a TE record.
    - **Nothing moves on a filter or card click.** Fixed "Coverage by line" title; every control button reserves its 700-weight width (`mkSeg(…, steady)`); each coverage card's subtitle shares its cell with a hidden widest-case copy, so a "—" card is as tall as a full one. **Test:** S (structure, npm test); `tools/probe-derived-lines-layout.js` (Chrome, by hand: title, controls, cards and table top identical across 54 states at 1000 / 760 / 560 / 400 / 340 px; 4af952d4c fails at 400).
    - **Drill:** every line opens its matches in the career drill panel (`drillPanelHtml`); tabs Covered / Not covered / Void (±3 only) / Retired, opening on the first that holds a match (an empty tab the reader picks says "No matches"), each with its count, adding to the line's matches + its retirements. **The LINE badge is the row's only colour** (Covered `--pos`, Not covered `--neg`, Void and Retired grey, LOST SERVE badge form); the match result is neutral text ("W 2-0", no square), the margin neutral and signed. Header = "record · N matches[ · R retired, not counted]", the same on every tab. No provisional source label on a line drill row (the field stays). At a narrow width the drill scrolls sideways inside its panel (opponent and set-score columns keep a floor), never overlapping. **Test:** D, O, V, [neg] mutants.
- **TEN-384 fix round 1 (founder "Not ready", 2026-10-05), items 7–13.**
  - **8 · A tile headline only from a split of n ≥ 10.** Matchup = the first row of the modal's rate-sorted list with n ≥ 10 (`bestMatchup`). Live trading = "from a set down" at n ≥ 10, else the Situational row of n ≥ 10 with the largest gap to its tour figure (`liveTileFallback`).
    **fx3 (founder D10, 2026-10-07): no split qualifies → the tile shows the OVERALL figure, never a dash** (a dash only when the overall population is under 5 or there is no data): Matchup = the rate over every labelled archetype ("all archetypes · none at 10+ matches · W–L"); Live trading = his record over every match with set-by-set scores ("all matches with set scores · rate"); Draw record = his rate across these splits, the modal's own baseline ("all splits · none at 10+ matches | no split above it · W–L"); Court speed = the rate over every speed-rated match ("all rated courts · no band above it | none at 10+ matches · W–L", fx4); Record per tournament = fx4: the rate and W–L over every event ("all events · W–L"), the fx3 summed Backing ("all events · W–L · N priced") held behind `TOURN_TILE_SUMMED_UNITS` (off: founder ruling 2026-10-07, see below). Draw record and Court speed keep their positive-gap pick (Q1 / §8.3): a band or split below his own rate is never headlined as "best".
  - **9 · One small-sample mark: "small sample · n=X", never an asterisk** (`smallSampleText` / `smallSampleHtml`, mono 10px `--text-label`). The Calendar tile's pp line reads "small sample · n=X" at 5–9. The test reads every rendered modal for any star glyph.
    **fx3 (founder D11, 2026-10-07): the mark sits UNDER the rate, in every table** (`rateOverMark`: the rate, then the mark right-aligned beneath it — the 2026 tab's month-row form): Record per tournament (fx2 had it after the event name), Career record's surface table (Career and Last 52), Draw record, Live trading's Situational rows (it left the label slot, which keeps only "n < 5") and Derived lines. A row that carries the mark lets its cells sit on the first line and gives the mark the second. **No "small sample" footnote line** (the Career record note's "Clay small sample · n=X" is gone; hover titles stay).
  - **10 · Two initials stay together:** "J. M. Cerundolo" → "Cerundolo J. M." (`surnameFirst` / `initialsOf`) on the ribbon and the ledger ONLY. **fx3 (founder D12):** every other surface keeps "I. Surname" with every initial: "J. M. Cerundolo" — the Career and Calendar drills, Court speed, Matchup, Market edge and the step-3 sheet hand-off (`initialSurname`, which also turns a surname-first "Cerundolo J. M." round whole and keeps "J. J. Wolf"'s second initial).
  - **11 · Swing row = the tour's calendar: five FIXED bands (fx6 item 5, founder r2, 2026-10-07).** HARD Jan–Mar · CLAY Apr–May · GRASS Jun–Jul · HARD Aug–Sep · INDOORS Oct–Nov; December carries no band. The same for every player; the rows are not read (`calSurfaceSpans`, `CAL_SWING_BANDS`). This REPLACES the per-month court / surface vote (fix 11, the fx2 tie order) and the fx4 Oct–Nov any-indoor rule, which painted seven segments for Alcaraz with Clay over February. Same visuals: 4px bars, r2, 75% opacity, band colour (`--viz-*`), caps `--text-label` label under each bar; the two Hard bands stay two bars with their own labels. While the market-edge shard loads the row stays blank and paints once (fx4). **Test:** `test-pp2-reconcile.js` "fix 11 · fx6", `tools/test-ten384-fx6.js` item 5, `tools/test-ten384-fx4.js` item 1.
  - **12 · "London" / "ATP London" = "Queen's Club"** in `tournament-identity.js` (one grass ATP 500); the builders merge the two rows. fx2: also "Hertogenbosch" = "'s-Hertogenbosch" and "NextGen Finals" / "Next Gen Finals - Milan" = "Next Gen Finals". The SERVED shards predate the aliases, so the page folds them at read time (`TournamentIdentity.mergeHistory`, in `loadTourHistShard` and `tournHistOf`): same-identity rows merge, a season held twice counts once (the larger edition, never summed). `tournament-identity.js` is a page script now (published by `pipeline.yml`).
  - **7 · Career splits = one file per player, NO rank cap (TEN-391, founder 2026-10-07; supersedes "ships with the rank cap / 250 400").** `tools/build-career-splits.js` writes `career-splits/<profileKey>.json` (one player's object) + `career-splits-tour.json` (build metadata, `coverage.missing` = the reason each profile has no file, `pooled` slim rows for the legacy profile's tour-wide readers only). It builds EVERY profile a reader can open (deployed `player-profiles.json` + every `player-index.json` `hasProfile` key) with no rank cap; `RANK_MAX` defaults to `Infinity` and `refresh-career-splits.sh` passes no cap. Name join = full name first, then TA ranking / full men's list by initial + surname; a namesake or a page shared with another key is accepted only on a positive identity check (ATP id, age vs DOB, country); rows dated before DOB + 14 are dropped and a page mostly made of them is rejected. **Loading:** nothing fetches career splits up front; the page fetches ONE player's file when his profile (or the H2H page) shows him (`loadCareerSplitsFor`; the v2 first paint waits for it). **"Splits not built for this player yet"** (Draw record tile, Draw record modal, Key insights; `splitsNotBuilt`, `SPLITS_NOT_BUILT`) appears ONLY when his file answered 404 (`careerSplits[key] === null`); while in flight or after a failed fetch the three are pending (no words, same height). The ten-match wording only when splits exist and none reaches 10. The old single `career-splits.json` is retired — do not reintroduce it or a cap. **Test:** `tools/test-ten391-splits-shards.js`, `test-pp2-reconcile.js` "fix 7" (fails if a cap returns) and "fx3 item 7".
    **fx6 item 8 (founder r2):** the Draw tile's figure SLOT is empty (a non-breaking space, not "—"; `blankFigure`), the support line stays, height unchanged (min 132). Tile and modal print the same words with NO trailing period in either. **fx6 item 7:** the Career record subtitle is exactly "Record by surface and season, and his ratings against the field" (Ratings tab landed; supersedes the Q4 "indoors" re-add and the "since <year>" label). **Test:** `tools/test-ten384-fx6.js` items 7, 8.
  - **Undated counts are signed (fx2):** `undatedFor` / `calResidual` no longer clamp at 0; a negative count is a reconciliation failure the figures-agree gate catches; the page prints the note only when > 0.
  - **fx3 · Calendar footnote / Backing tile wording (founder B8):** "closing price: Pinnacle, else Bet365". Calendar yields, Court speed units, Matchup Backing and Market edge all read the market-edge shard's join (Pinnacle, else Bet365) through `calSpine`; Record per tournament Backing is the Database join (`trProfileBacking` → `trProfileModel`; founder ruling 2026-10-08, see "Per-event Backing" above).
  - **fx3 · same-event alias:** "Melbourne (Great Ocean Road Open)" = "Great Ocean Road Open" (2021; listed twice with the same matches).
  - **fx4 · same-event aliases + the Olympics:** "Melbourne" = "Melbourne (Summer Set)" (2022 only; bare "Melbourne" occurs in no other season), "Melbourne (Murray River Open)" = "Murray River Open" (2021). **The Olympics are ONE identity, "Olympic Games"** ("Olympic Games", "Beijing / London / Rio / Tokyo / Paris Olympics"), one Record per tournament row across years. api-tennis files the Tokyo Games as season 2020; `EDITION_YEAR` re-years them to 2021 so they fold with the archive's "Tokyo Olympics" 2021. **Surface per edition comes from `EDITION_SURFACE`** (2008 hard · 2012 grass · 2016 hard · 2021 hard · 2024 clay), never the feed's single label (career-history writes "grass" on every "Olympic Games" row); a row spanning years takes the existing multi-surface rule (the surface holding most of its matches, ties to the newest). "London Olympics" stays apart from Queen's Club. **Test:** `tools/test-tournament-identity.js` "fx4", `tools/test-ten384-fx4.js` item 3.
- **Draw record drill-in (founder 2026-10-13).** Every Results row of the Draw record (Level · Format · By round ·
  Opponent) is clickable — pointer, whole-row hover (`.pp2-drow`), a chevron in a 12px track (the name column gave up the
  20px; the panel width is unchanged) — and opens its matches INSIDE the modal: back arrow + "Draw record › {row}", the
  row's own W–L and Win % big, a summary strip "W–L · win % · P&L ±x.xxu over N of M priced matches" (never a P&L total
  without its priced count; blank while prices load, "— · prices unavailable" on a failed join), All / Wins / Losses chips
  with counts, then the match-up record table (`mlRowHtml`, shared with Versus playing styles: square · Date · Opponent ·
  Event · Rd · Score · Price · Opp · P&L), newest first, 100 a page. Esc and the back arrow return to the summary with
  Career / Last 52 kept; the list follows the toggle. Sets & Games and Service stay summary-only.
  - **Rows** = `splits-matches/{key}.json`, the per-match file `tools/build-career-splits.js` writes in the same run and
    from the same Tennis Abstract rows as the figures, filtered by the builder's own predicates (`DRAW_PRED`); fetched when
    a row is first opened (`pp2DrawNeed`), never at profile open. **No figure changes.** A list that disagreed with its row
    would say so in one line, never trimmed or padded (measured 13 Oct 2026: 545 players, every row, 0 disagree).
  - **Definitions (from the builder):** vs Top 10 = the opponent's rank AT THE MATCH (matchmx); Early rounds = R16 + R32 +
    R64 + R128 (no RR / BR); Other Tours = the source's level A (ATP 250 / 500, plus Laver Cup, United Cup, ATP Cup, the
    Olympics and the 2023 Tour Finals the source codes A).
  - **Prices (founder: "confirm")** = the site's ONE join: the Database archive, Pinnacle closing, else Bet365 closing, per
    match (`H2HPage.priceJoin` via `window.pp2DrawJoin`, with his career-history), a retirement settled on Pinnacle rules
    (`RET_SETTLE_NOTE` in the footnote; founder 2026-10-22). P&L = 1u flat on him at his price. Missing price = "—", never 0.
  - **Walkovers** are listed as walkover rows with no price and no P&L, and are in no W–L — the Draw record
    included (founder 2026-10-22 closes the open question: a walkover is never a win or a loss).
  - **Date** = the tournament's month (the source dates every match at its event start; founder: "yes").
  - **Every played row opens the step-3 stats sheet (founder: required); a listed walkover row opens none** (founder
    2026-11-01, as the playing-style drill since 2026-10-31; `tools/test-draw-record-drill.js` C7b): on the career-history match the join met for it
    (`careerMatch`, event key → the full sheet), else on the row's own date, score and event (the sheet's "Match stats not
    available" state). A loss's score is turned to his side ("6-3 6-4" on a loss reads "3-6 4-6").
  - **An opponent links to his profile** only when the joined match carries his key and the standings say a profile exists
    (`pp2HasProfile`); otherwise plain text.
  **Test:** `tools/test-draw-record-drill.js` (every player in the committed store reconciles, the pinned Zverev fixture,
  the drill, the sheet payloads, the host bridge through the real `h2hPriceJoin`) + `tools/test-draw-record-drill-mutants.js`
  (22 mutants, profile v2 2026-11-09: the Level & round cards and drill boxes; the old r2 footnote test is retired with its layout).
- **TEN-384 fx4 (independent review, 2026-10-07).**
  - **Header rank = the Players card's rank:** live standings (`player-index.json`, the host's `playerIndex`, read by ONE function `pp2LiveRankOf`, bridged as `window.pp2LiveRank`), else the frozen `profile.rank` (`headerRank`). The landing repaints an open profile when the standings land. **Test:** `tools/test-ten384-fx4.js` item 2.
  - **Loading claims nothing, on every surface that reads the market-edge shard** (`shardPending`): Calendar Career yield / Best / Worst tiles, the findings strip, Vs-others bars, Swing row, n / Yield / Vs others rows, the By-month head count, the footnote's priced sentences and the cell drill's prices; Court speed units and H / A; Matchup Backing (list, Career, summary, drill); the ledger's unpriced H / A cells. Each keeps its box with `&nbsp;` and paints once. Record per tournament's tile is pending while the page's Backing join (`trProfileBacking`: career-history + the Database join rows) has not answered (`tournBackingPending`). Key insights read no shard figure. **Test:** `tools/test-ten384-fx4.js` item 4.
  - **Record per tournament tile fallback (founder ruling 2026-10-07):** per-event Backing is on the Database join (2026-10-08, above), which can differ from the Market edge rows (captured closes first, R8), so the tile never sums units: no event clears ten priced → the rate and W–L over every event ("all events · W–L"), never a summed-units figure. Per-event Backing unchanged. `TOURN_TILE_SUMMED_UNITS = true` restores the fx3 summed fallback. **Test:** `tools/test-ten384-fx4.js` item 5.
  - **Minor:** Court speed fallback names the true reason ("none at 10+ matches" when no band reaches ten, else "no band above it"); hyphenated initials ("J-L. Struff" → "Struff J-L." on the ledger / ribbon) and `mkOppName` = `initialSurname` ("J.J. Wolf" → "J. J. Wolf"); Career hero 5–9: the mark sits under the rate; Database "1 match" (`dbMatchWord`).
  - **13 · An event is named by one rule everywhere** (`eventName(m, p)`): the per-player vote onto Record per tournament's name, else `calEventClean` (no "ATP " prefix).
  - **TEN-402 r3 (founder 2026-10-09, "one tournament name per event, site-wide") — Record per tournament prints the site's ONE event name**, superseding item 10's "{city} {tier}" ("Cincinnati Masters 1000", "Beijing ATP 500", "Tour Finals", "Canada Masters"): `tournDisplayName(name)` = the page's `window.sfEventName(name)` (Cincinnati Open, China Open, Monte-Carlo Masters, Italian Open, Canadian Open, ATP Finals, Roland Garros; an ATP 250 keeps its city; off the page the module's own map is the fallback). **The tier is the row's meta, never part of the name** (`tournLevelMeta(level)`: "Masters 1000" / "ATP 500" / "ATP 250" beside the name, 11.5 / 500 `--text-label`; none on a Slam, the ATP Finals or a row with no level). The detail header ("Cincinnati Open 2024"), the career caps and the box's "best event" ("ATP Finals · best event · 13–11 · 24 priced") read the same name. **"Cup" is the ATP Cup** (2020–2022 editions, 3 Jan 2020 / 2 Feb 2021 / 2 Jan 2022; Zverev 3–6): the feed's "ATP Cup" loses its "ATP " to the name cleaner — it prints "ATP Cup". Search matches the printed name, the data name and the tier ("masters 1000"). **Display only:** `t.name` stays the key (`data-t`, `state.tournOpen`, every join); the pinned order's last tie-break (display name ASC) now reads the new name, so two rows tied on matches and last year can swap (Zverev: Italian Open now above Madrid Open — 37 played each, same last year; ATP Finals above Hamburg Open, Canadian Open above China Open). Every W–L, Backing and priced n is unchanged (measured 9 Oct, Zverev 63 rows / Alcaraz 42). **Apply:** every row's words = `sfEventName(t.name)`, no tier inside a name, the tier beside it. **Test:** `test-ten402-r2n.mjs` r3.2 (+ PP2 mutants in `tools/test-ten402-r2n-mutants.js`), `tools/test-pp2-reconcile.js` "TEN-402 r3".
  **Test:** `tools/test-pp2-reconcile.js` "fix 7"–"fix 13", `tools/test-tournament-identity.js` "fix item 12", `tools/test-match-panel.js` box 8, `tools/test-ten384-fx2.js` (items 2, 3, 5, 6).
  **Figures-agree gate (fx2):** `tools/test-ten384-figures-agree.js` runs on the PINNED fixture `tools/fixtures/ten384-figures/player-2840.json` (one real player's complete record, module clock pinned to its `asOf`; refresh only deliberately with `extract.js` beside it) and on the deployed stores for Alcaraz / Thompson, which SKIP out loud without `career-history/`. The roster-wide sweeps are `tools/probe-ten384-figures-roster.js` — run by hand, NOT in `npm test`.
- **TEN-384 fx7 (independent review of the r2 list, 2026-10-07).**
  - **fx8 (lead, 2026-10-07) · THE LAST 52 WINDOW FOLLOWS THE SEASON TABLE; the season table is NOT touched.** (fx7 had done the reverse — re-split 980 of 1,893 top-120 season-table rows on a per-match classifier, e.g. Shelton 2022 Indoors 24–2 → "—" — and was reverted: every season-table cell equals 439b8605.) The table's Indoors column stays careerByYear's split (API-Tennis tournament court type, `bsp-pipeline.js` `buildAllTierYearly`; `gridCells` / `tierGridCells`). The dated rows carry no tournament key, so `seasonCourts(p)` classifies each one so its SEASON reproduces the table: **(a) a season with no indoor split** (careerByYear `indoor` null, Indoors "—", e.g. FAA 2025) splits nothing — every row counts under its surface, whatever the archive says; **(b) a season with the split**, in order: (1) the odds archive's per-match Indoor / Outdoor (calSpine `court`); (2) the same event's archive court that season; (3) a known event, `COURT_KNOWN_INDOOR` = **Laver Cup, ATP Finals ("Finals - Turin", "Tour Finals"), Next Gen Finals**, `COURT_KNOWN_OUTDOOR` = **the four Slams, United Cup, ATP Cup**; (4) the table itself, per season × tier (careerByYear `.atp` / `.chitf` each carry their own indoor record) × surface: an indoor record of 0–0 makes every row of the group Outdoor and one equal to the group's whole record makes every row Indoor (both override 1–3); otherwise the leftover indoor W–L is matched against the still court-less events (`seasonCourtForce`): an event in EVERY whole-event set that sums to it is Indoor, in none Outdoor, in some → unknown, counted under its surface. **The agreement test (sweep C):** for every season S and tier, the season's dated rows run through the classifier list the table's Indoors exactly and Hard / Clay / Grass differ from the table only by S's undated matches; the window opens mid-season, so its S rows are a SUBSET of S's classified rows (window S-cell ≤ table S-cell per column) — a partial season cannot equal a full one. Residuals are seasons where the leftover W–L is matched by several event sets (mostly Challenger seasons, never in the archive) — fixed for good only by the pipeline writing a court type onto each career-history match. **Test:** `tools/test-ten384-fx7.js` item 1 (fixture: an ambiguous Laver Cup + United Cup season, a no-split season, a season-table-unchanged check); roster form = `tools/probe-ten384-figures-roster.js` sweep C (top-120, probe only).
  - **Match shape: a per-set list LONGER than a decided result** ("1 - 2" with 4-6 6-3 4-6 1-0, Sinner Monte Carlo 2024 SF) takes the result's shape; the list is trimmed to its leading sets that make up the result (`lineSetCount` `trim`, read by `lineGames`), else the result's count stands with no games. Only a genuinely level count is "excluded because the set score on file is level". **Test:** `tools/test-ten384-fx7.js` item 2.
  - **"Splits not built for this player yet" carries no period anywhere** (Key insights empty state, Draw tile, Draw modal). **Test:** `tools/test-ten384-fx7.js` item 3, `test-pp2-reconcile.js` "fx3 item 7".
- **Every Career record cell opens the matches behind its number (founder, TEN-442, 2026-10-17).** A season cell, the
  Career row and the surface rows list the dated career-history rows (`calSpine`) of their scope — never recentForm or
  tournament-history editions — placed by ONE classifier, `seasonCellOf(row, court, carved)`, which the Last 52 window
  also counts and lists with (`last52SurfOf`). `carved` = the drilled season × tier row carries an Indoors split; then a
  row whose court did not resolve (`COURT_UNKNOWN`) is listed under neither Indoors nor its surface. **The test:** open
  any cell — the list holds exactly the cell's W–L and the note reads "All N matches"; where the store cannot back the
  count, the list shows what it holds and the note reads "N counted · M found in results · K missing" plus each reason
  it can count ("… have no court type on record yet", "… in scope carry no surface"). **r2 (founder 2026-10-17):** the
  part of a gap that falls in pre-window seasons (careerByYear `allTier: false`, before currentYear − 5) reads "P not in
  database · Challenger/ITF results before 2021 not in database" — the count never claims those P are Challenger
  matches (Zverev 2016–20 run short with no Challenger play), the clause states what the database lacks; a Total lists
  its unresolved-court rows and names them ("· K have no court type on record yet") — such a row vanishes nowhere; the
  Career footnote reads "N Davis Cup matches with no surface — listed under the year total" when the dated store holds
  exactly the footnote's N and every one is a Davis Cup tie ("N matches with no surface — listed under the year total"
  when not all are; the old wording when the store does not hold exactly N); N is the player's own. Indoors stays as
  shipped (tournament-level court type) pending the founder's ruling. A list longer than its cell reads
  "M found in results against N counted · the two sources disagree"; while the career-history shard is unanswered it
  reads "match list loading" and lists nothing. Never padded, never a blank panel. Each group row states surface ("No
  surface" where none), "Indoor" where the court resolved Indoor, and the tier (the joined level, else the Tier
  control's scope word). The cell figures themselves are untouched (careerByYear). **Test:**
  `tools/test-ten442-season-drills.js` (fixtures → `buildAllTierYearly` / `playerMatchHistory` / the shard writer →
  the painted modal; six mutations must go red). Roster form: `tools/probe-ten442-season-drills.js` (report only — it
  measures data convergence, not wiring).

## Profile v3 (founder handoff 2026-11-12, `design_handoff_player_profile_v3`, CHANGES_2026-11-11_to_12)
Supersedes the v2 items it names; everything else stays v2. Reference: `Player Profile.dc.html` + `Player Stat Boxes.dc.html`.
- **Drawer pages = ONE sliding switch in the header** (B1), left of ✕: track `--inner` + 6% ring r11 pad 3, cells 116×34
  13px (600 grey / 700 white), thumb `--selected` + 14% ring r8 sliding 240ms. Career record Record · Ratings · Market edge Match winner · Derived lines · Level & round Results · Sets & games · Service.
  **Test:** no underlined tab row and no Level & round view toggle in any drawer body (`pageSwitchHtml`).
- **Filters = a band of pills** (B2, `bandBox` / `bandPill`): pill 6×13 r8 11.5px, off 600 grey on an 8% ring, on 700
  white on `--selected` + 16%; groups split by a 1×18 10% divider; no caps labels, no tracks. Joined band (r12 top, the
  card below loses its top edge): Career record (Record `--card` r16, Ratings `--inner` + 8%), Match-up record, Market
  edge (Applied chips inside). Standalone (r12, mb16): Calendar record (`--card`), Record per tournament, Court speed,
  Level & round (its Window pills moved into the band). The reference's 1.25px rings are drawn 1px (foundation).
- **Tiles (A2): one subline, no chips.** Court speed "33–13 · best surface: clay 283–198"; Level & round "W–L · vs tour —
  · best: L R%" (no tour vs-Top-10 figure exists → dash; no tiebreaks); Market edge headline = the role yield furthest
  from zero ("−3.5% as underdog"), subline "overall X% yield · +Ypp vs tour · fav Z%" (no baselines file yet → the tour
  clause left out, TEN-384 fx2 item 3); Live trading "36–5 after set 1 · 8–19 from a set down · +Ypp vs tour" (the
  Situational "Won set 1 → won match" row against its tour column), no hold rate.
- **Identity line (A3, option 1c):** style badge (`--selected`, 12% inset ring, r6, 12.5/700) then white 14/600 items split
  by 1×12 14% hairlines; Elo Plex Mono 700. **Next match (A4):** the prices join the "vs opponent" line (three lines).
- **Ratings (C3).** ATP average = mean over players with ≥ 10 ATP **main-draw** matches in the window
  (`dna-apitennis-ratings.json` `sample.mdMatches`, the feed's own `event_qualification`; qualifying, Challenger, ITF and
  an unknown flag do not count). No counts in the file → no ATP group: every average / Δ / scale is a dash ("not built
  yet"), never the old rated pool. Radar: lowest ATP player at the centre, highest at the edge; the ATP average one solid
  `--text-soft` 1.5px line above the fill; corner labels "304 · ATP best 331"; no vertex chips. Every Δ = the shown figure
  minus the shown average (both rounded first); a zero gap is a grey "0". Serve boxes = the Serve rating's own six terms (ATP
  leaderboard rule, founder 2026-11-15, replacing 2026-11-13's per service game): first serve in, first / second serve
  points won, service games won, aces and double faults **per match** (`acesPerMatch` / `dfPerMatch`, 1 dp), so the six
  boxes add up to the rating. **Under pressure = the ATP leaderboard rule** (founder 2026-11-15): BP converted % + BP
  saved % + tiebreaks won % + deciding sets won %, all from the same box-score window as Serve and Return
  (`dna-apitennis-ratings.js` `underPressureAtp`, its percentile against the ATP group's own values); its four boxes add
  up to it and its BP converted equals Return's. A file without the node shows the TEN-328 figure (surface-ratings).
  **Roster (founder 2026-11-15, "full roster"):** `dna-apitennis-ratings.js` rates every player the site serves a profile
  for (`player-index.json` `hasProfile`, 741), named as his profile (the eager file, else `profiles/<key>.json`), never
  only the board's eager profiles (264 in ATP Finals week stopped the build 14–15 Nov). A shard that will not load stops
  the build; the 300-player guard applies to the full roster. **Test:** `tools/test-dna-percentiles.js` "full roster".
  *Known:* the Match analysis radar, Head to Head and the Database board still read the TEN-328 Under pressure — one
  builder there, not yet ruled to move.
  **Test:** `test-ratings-rulings.js` RULING 1 (boxes sum to the rating), `test-pp4-page.js` "Ratings ·"; a rate on fewer than 5 of its own count is a dash. Ratings opens on Last 52 weeks
  unless the window was picked in the drawer. **Test:** `tools/test-dna-percentiles.js` (v3 checks + the no-counts control).
- **Calendar (D1–D3):** band Window · Surface read by both pages; Filters at its right end (Calendar only, popover
  right). Tiles: name 16/700 · Win rate | Yield (sign) · one grey line; Swing view Best surface · Best swing · Worst swing ·
  Swing opener, Month view Best surface · Best month · Worst month · Round 1 record; never ".500". One aligned table:
  Swing view `128px repeat(12) 72px` shared by the grid and By swing (By swing drops its Surface / Swing rows), Month view
  `56px …`; the two scroll together; season totals behind one continuous 6% hairline; both indoor swings code EU INDOOR
  (hover names which). Cut-offs `CAL_MIN` 5 / `CAL_THIN` 10 (thin: bar 30%, "thin" tag, grey count and Vs others).
- **Clean-ups:** the match sheet's Dominance ratio card = `--inner` + 5% ring (the section bands' token); no
  "provisional · api-tennis" text on any match row (the flag stays on the data). The "Surface not known" column STAYS:
  the feasibility check found 97 matches with no surface (35 of 350 profiles, 12 Nov 2026), and the brief says stop.

## Profile v4 (handoff `design_handoff_player_profile_v4`, founder brief 2026-11-14)
Supersedes the v3 values it restates. Reference = `Player Stat Boxes.dc.html` / `Player Profile.dc.html` inline styles at
1440px; CHANGES 13–14 > 11–12. **Test:** `tools/test-pp4-page.js` (+ `test-pp4-speed/-styles/-market.js`).
- **Cut-offs in ONE place** (`PP4`, top of `player-profile-v2.js`, founder's placeholders until he sets them): Calendar `CAL_MIN` 5 · `CAL_THIN` 10 · Court speed `SPEED_FLOOR` 5 · `ALT_CUT_M` 500 · `ALT_FAST_M` 350 ·
  Level & round `SPL_MINB` 15 · heatmap `HB_MIN` 10 · MTO window 12 months · Derived lines dot `LC_FIELD_DOT_PP` 1.
  **Test:** a drawer that reads a literal cut-off instead of `PP4` is wrong.
- **§0.1 bars are neutral (`--pp-x-bar-neutral` #4A5470) unless the member clicked that item, then blue (`pp4Bar`).** Never
  tinted by value. Exceptions: Price sensitivity bars (signed) and Derived lines chips (cover rate).
- **§0.6 no internal status on the profile** (supersedes ruling 1 of 2026-10-20 here): no "Data paused · updated …"; a stale
  Mac feed is the founder's alert (`tools/check-feed-freshness.mjs`).
- **§1 MTO badge** = `mto-matches.json` joined to HIS career history by api-tennis event key; within that match the caller
  must end with his surname and the feed's opponent with that row's opponent (else no row). Set + game score from his
  side; never a body part, reason or source. No time-out in the window → no badge.
- **Tour figures follow the design** (founder 2026-11-14, replaces "real or a dash"): Court speed Vs tour = the band's win
  rate − the tour average 50% (true by construction: every match has one winner and one loser), a dash with Price role or
  Opponent archetype on; Level & round Tour average = the tracked-player pool of `career-splits-tour.json` where it holds
  the category, else 50% (the reference); Market edge = `tour-baselines.json` (whole tour since 2010, the band box's foot
  line says so). The hold / break / aces placeholders are never printed.
- **Money is units on every drawer** (founder 2026-11-14 "use units", replaces v4 §0.5 yield %): Court speed, Match-up,
  Market edge (strip, chart, band box), Level & round and Record per tournament print units (`+3.25u`); a yield % rides
  only as a sub-line. Price sensitivity keeps its locked yield columns. **Test:** a drawer headline money figure in % is wrong.
- **A (?) popover is never cut off:** a drawer clips its content (as drawn) except while one of its (?) popovers is open.
- **The row that opened the match box is raised** (`--selected`) while the box is open (Court speed).
- **Follow the design** (founder 2026-11-14, replaces the kept divergences): Record by season shows "Surface not known"
  only for a player who has a match on no surface in the shown tier (else the reference's five columns); a Match-up thin
  row carries the reference's "under 5" tag and its hollow dot sits at its own rate; a Record per tournament search that
  matches nothing leaves the list card empty; the Live trading situation / heatmap boxes sit where the reference puts them in
  their drawer (110px in). Record per tournament's tiebreak box keeps "7–6(11)" (only the loser's points are stored).
- **Level & round tour figures = the same row's pool** (founder 2026-11-15, "fix the statistics that are a dash"): every row,
  every view (win %, sets / games / tiebreaks, hold / break / aces / DF) and the Sets / Service boxes read
  `career-splits-tour.json` `rows` — Σ counts over every tracked player's `splits-matches` rows, through the drawer's own row
  rules (`splTourRowsOf` → `splGroupsDef` + `splStats`), built by `tools/build-splits-tour-rows.js` in the splits refresh.
  A row the pool holds no match for (Challenger: the Tennis Abstract splits carry none) stays a dash. **Test:**
  `tools/test-pp4-page.js` "Level & round tour rows".
- **The ribbon's 18 matches** (data review 2026-11-15): the served-profile pass caps recentForm with the build's own rule
  (`capRecentFormMatches`); the old "season + last 10 rows" cut (130 of 741 ribbons short) is gone, and a profile it cut
  rebuilds once (`profileCacheStaleByForm`).
- **A voided retirement says so** (data review 2026-11-15): in Record per tournament a priced retirement the Backing leaves out
  reads "void" (first set not completed) or "no units" (no set scores) beside its score, with the reason on hover.
- **Market edge page box = the drawer's figures** (data review 2026-11-14): its yields are the drawer's own (units ÷ priced over
  the career rows, never the shard's 1-dp `yield` printed to 2 dp) and a role leads the headline only on 10+ priced
  matches (else the overall yield). **Test:** `test-pp2-reconcile.js` "market box headline and the modal quote the same yield".
- **Event names in the match lists** (founder 2026-11-14): a Tennis-Data sponsor name prints the site's one event name
  through the Database page's sponsor → city map (`sfSponsorCity`; a season-split name and Astana stay as written).
- **Audit fixes (founder 2026-11-15).** Each a test in `tools/test-pp4-page.js` unless named.
  - **Calendar total = Career record total:** the Calendar counts the record's counted rows
    (`countedSpine`: Tennis Explorer's edition year, its TE-only rows in, the rows it leaves out out), never the feed
    rows (Fritz 796 = 796, was 618).
  - **Favourite = the shorter closing price, on every Market edge figure:** 1.95 v 1.96 favourite, 1.96 v 1.95 underdog;
    an exact tie is neither. Price sensitivity groups by that role; a favourite at 2.10 v 2.20 is in the favourite group's
    2.00–2.49 row, and a row opens only that role's matches (`test-pp4-market.js`).
  - **ATP Finals = the ATP Finals:** the Next Gen Finals (Tennis Abstract level F) read as ATP 250 in Level & round;
    Record per tournament keeps the Finals' round robins (api-tennis sends them with no round; `RR`), Fritz 6–6
    (`tools/test-tournament-history-editions.js`).
  - **One match, one edition:** an archive edition that starts 24–31 December is the next season's (Brisbane 31 Dec 2018
    = 2019), and an archive copy of a match the adjacent season's api-tennis edition holds is left out; the pipeline logs
    every match still listed under two adjacent editions (`career-backfill.js` `crossEditionDuplicates`;
    `tools/test-tournament-history-editions.js`).
  - **A team event's tie with no round is a match (2026-11-16, tournament-history v10):** api-tennis sends every Davis
    Cup tie with an empty round; Record per tournament keeps it as `RR`, as it keeps the Finals' round robins. Test: is
    any profiled player with a tour-level Davis Cup match left with no Record per tournament? (58 of 741 were.) An archive
    Davis Cup rubber (named per tie) that the api-tennis tie holds — same season, result, opponent — is listed once
    (`tools/test-tournament-history-editions.js` A + C).

## Profile v5 (handoff `design_handoff_player_profile_v5/`, 2026-11-19) — round 1 (founder 2026-11-19)
- **Calendar · Best / Worst swing and month = win rate.** Ranked on the win rate (not the yield gap); ties go to the
  larger sample. The `PP4.CAL_PICK_MIN` (20) floor applies on **Career only** (founder 2026-11-26); and a tile is never a
  dash while the selection holds a match: the floor steps down (Career 20 → 5 → 1; Last 52 weeks 5 → 1) until a swing
  qualifies, under any Filter too. Best surface steps 5 → 1. **Test:** `tools/test-pp5-r1.js` cal, `tools/test-pp6.js`
  tiles (control: the 20-match floor on Last 52 weeks dashes Best swing).
- **Court speed record = the v5 layout (CHANGES §3):** filter card (Window · Surface switches, Filters right), one card,
  three rows that open in place (Fast open by default, a click on the open row shuts all three). The open row's tiles are
  **On the price · As favourite (W–L, % won, n) · As underdog (same) · Deciding sets** — no Vs tour (founder).
  Favourite = the shorter closing price; a tie is neither (2026-11-15 ruling kept; the export counts a tie as underdog).
- **Court speed bands read against the SURFACE's average, not the tour's 1.00** (founder: "clay all slow, grass all
  fast; Eastbourne should be slower than Stuttgart"). Average = the mean Tennis Abstract reading of that surface's ATP
  venues (`COURT_CONDITIONS` + `TOURNAMENT_CATALOG` surface; the season's own readings when `PP4.SPEED_YEAR_MIN` venues
  have one, else today's); a venue's own catalog surface beats a row with no court flag. Fast > +`PP4.SPEED_BAND_GAP`
  (0.08), slow < −0.08. Measured 19 Nov: clay 0.74, grass 1.07, outdoor hard 1.07, indoor 1.16; Eastbourne −0.30,
  Stuttgart +0.33. The "speed" figure on rows and editions is that gap. **Test:** `tools/test-pp4-speed.js` 5.
- **Court speed is ATP only (founder 2026-11-20, replaces the 2026-11-19 Level filter):** no Level filter; Challenger and
  ITF matches are left out (counted in the note), never banded off an ATP venue in their city; no own speed is measured
  for them. **Test:** `tools/test-pp4-speed.js` 2 (no Level group) and 4.
- **Match-up record:** Window = Last 52 weeks · Last 24 months · Career. A dot turns blue on hover by CSS (thin dots
  too); gridlines, the average label, group dividers and brackets never catch the pointer. **Test:** `tools/test-pp5-r1.js` sty.
- **Round 2 (2026-11-20, v5 CHANGES §0, §4, §6, §7, §8, §12):**
  - **Shared pieces:** every drawer's pill band is the one well switch (`bandPills` / `v5Seg` / `winSeg`), no divider
    between two switches; filter bands are radius-16 cards padded 22/24; every Filters button, popover and Applied chip is
    the v5 one (lifted, never blue). Resting bars are 55% blue (`--pp-x-bar-neutral`), hover is `#171B28`
    (`--pp-x-tile-hover`, `--pp-x-hover`). **Test:** `tools/test-pp4-page.js` (tokens), `tools/test-pp4-market.js`.
  - **Match-up record:** one card (dot chart over table), Best / Toughest as blue dots with a lifted badge and a word chip on
    the row (no summary tiles), the scope in the "?" as a lifted chip; a second page **Playing styles** = the tour grid from
    the Playing Styles page's own model (`psStylesModel`), embedded. Money stays in units (founder 2026-11-14 "use units";
    the export prints a yield % here). **Test:** `tools/test-pp4-styles.js`, `tools/test-pp2-reconcile.js`.
  - **Playing Styles left the rail** (v5 §12): 13 rail items; the page still exists and opens from player links.
    **Test:** `test-ten242-rulings.mjs` 1.1, `test-ten286-layout.mjs` C.
  - **Record per tournament:** "Tournaments" filter card (Level, Surface, search well), rows with the event's logo
    (`tournament-logos/index.json` by the Tournaments registry key; the mono code when no file), a row opens the
    **history box** (fixed overlay: 60px logo tile, name 24/800, record chip, five tiles, the editions).
  - **Market edge:** its own filter card (Window, Surface, Filters right), role strip labels 13/700 sentence case (picked =
    lifted + blue underline), "Cumulative return" 18/800; **Price sensitivity rows = the Database band row** (odds over band
    name, a yield line from the centre 14% + min(|y| / 30, 1) × 32% with a lifted chip). **Test:** `tools/test-pp4-market.js`.
- **Round 3 (2026-11-20, v5 CHANGES §0.9, §1 Ratings, §2, §5, §9, §10, §11.2):**
  - **Row box** (Level & round, Match-up, Price sensitivity, Derived lines): four centred v5 tiles (sentence-case label,
    figure 20 mono, signed figures green / red), then the match list. **Level & round** = the v5 head card, section cards
    and the scope in the "?" chip.
  - **Calendar record:** separate tiles; one grid for Swing and Month (`128px`, n columns, `72px`); a cell's tint grows with
    its W–L margin; Month view columns are the twelve month codes (JAN … DEC), no Surface row; heads 18/800.
  - **Career record · Ratings:** DNA panel and the Serve / Return / Under pressure groups are section cards (no well);
    group titles stay centred caps; DNA head 18/800 + "Centre is the lowest ATP player, the edge the highest".
  - **Derived lines:** head "Cover rate by line" 18/800 + 13 grey meta, family titles 14/700, row labels 11.5/600 sentence
    case; the right panel has no wash (26 mono rate, 4px bar, 13/700 facts, lifted button). The vs Field colouring keeps the
    founder's one-green-one-red rule (2026-10-24), not §0.7's "every signed figure".
  - **Live trading:** v5 filter card (well switches, Filters button / popover / chips lifted); three tiles auto-fit 240
    with a blue ›; Record by situation 18/800, group chevrons blue, rows 13.5/600. **Vs his norm and Vs tour are both 13
    mono 700, green / red by sign on every row, small samples included** (v5 §0.7; was 12/400 grey under 10). Grey only at
    an exact zero.
- **Round 4 (2026-11-20, v5 CHANGES §1 Record tab, §11.1, §11.3, §11.4):**
  - **Career record · Record:** head = "Career" / "Last 52 weeks" 18/800 over "tier · n matches" (13 grey), record 26
    mono + win rate 14 grey; surface rows `84px minmax(60px,1fr) 70px 62px 72px 8px`, 54 high, 4px bar, blue ›;
    "Record by season" 18/800 over "tier · wins and losses · click a figure for its matches"; cells pad 14, hover only.
  - **Career history box** (a surface row or season cell): four tiles — Win rate (the cell's W–L) · Units backing him ·
    As favourite · As underdog — off the listed rows' own closing prices. Units are the figure (founder 2026-11-14), the
    yield over the priced matches sits under it ("4 priced matches · yield −15.0%", founder 2026-11-20 "choose what's best"); a price tie is neither role (2026-11-15); a retirement settles on Pinnacle rules (void before set one
    ends, no units without set scores); walkovers and rows not counted are out. **Test:** `tools/test-pp5-r1.js` drill.
  - **Boxes:** backdrop `--pp-x-backdrop` on the history and Live trading boxes; every "?" popover is the v5 one (width
    400, 12% ring, 14/16/16).

## Profile v6 (founder 2026-11-26, export `Stennisfy dashboard rebuild (19) 2`) — each item is a test in `tools/test-pp6.js`
- **Players page cards:** the price badge shows only when the player has a price; no "— no price" pill
  (`test-ten384-landing.mjs`).
- **Every clickable box has a hover outline:** the Recent form W/L squares (70% ink ring, so it reads on green / red) and
  the ledger rows (16% ring), as the other clickable tiles. **Test:** `tools/test-pp6.js` hover (+ control).
- **Calendar record → By swing:** the bars are his **win rate** in the swing minus his win rate in every other swing
  (months: every other month), team events out — never the yield gap (Alcaraz's Australian swing, 87%, is green). A bar
  shows from `CAL_MIN` (5) matches; the scale is the largest bar drawn, so no bar leaves its 96px plot (the Last 52 weeks
  bug: the scale came from the 20-match picks while every 5-priced swing drew). A swing he never played in the selection
  has no column, in the grid and in By swing. A calendar record opens centred on the screen. The swing calendar stays
  ours (North American winter, South Africa & India …), not the export's older list. **Test:** `tools/test-pp6.js` bars /
  cols / drill (controls: the old scale overflows; `tools/test-pp5-r1.js` reads only the shown columns).
- **Record per tournament opens on ATP** (`state.tourLevel` default). **Test:** `tools/test-pp6.js` tourn.
- **Court speed record:** a venue at `PP4.ALT_FAST_M` (350 m) or higher is **Fast**, whatever its reading — a rule on
  the court sheet's altitude, never a list (today: Almaty 800, Kitzbühel 762, Madrid 650, Munich 520, Santiago 520,
  Gstaad 1050, Marrakech 457, Córdoba 390, Geneva 375). The Altitude filter keeps its 500 m cut. No Opponent archetype
  filter. **Test:** `tools/test-pp4-speed.js` 9 (+ control: the reading-only band is not Fast there), 2.
- **Market edge bands: the fav / dog edge is 1.95** — Near coin-flip 1.71 – 1.94, Slight underdog 1.95 – 2.49, on the
  ONE ladder (`market-edge-core.js` → shard builder, tour baselines, profile, Match analysis, Database); measured and
  ruled in `modal-market-edge.md` "Bands". **Test:** `tools/test-price-bands.js`, `test-ten310-market-edge.mjs`.
- **Derived lines results box tiles = Cover rate · Last 20 · Expected cover rate · Reliability** (export final lock):
  Expected cover rate = the field's cover rate on that line (the Field figure, `lcFieldOf`), sub "the field on this line",
  tail = his rate minus it in pp, green / red; "too few matches to compare" under the floor; no field cell → a dash. The
  Average games / sets margin tile is gone. **Test:** `tools/test-pp6.js` lines (+ control).
- **Live trading · Last 52 weeks:** the point-by-point rows of Record by situation (Break of serve, Serving for the set,
  "Lost set 1, first break in set 2") and the Hold / break heatmap fill on Last 52 weeks as well as Last 24 months
  (All surfaces, no filter; the heatmap also Clay / Grass). Cause of the dashes (Kecmanovic, 26 Nov): `situational.json`
  and `holdbreak.json` held 24 months only, so the drawer dashed every other window by design. Now `build-situational.js`
  writes a `w52` node per player and `tour52` beside `tour`, and `build-holdbreak.js` writes `holdbreak-52w.json` (same
  shape and roster, the last 364 days; `holdbreak.json`, which Live reads, is unchanged), fetched only when the drawer
  asks for that window. Both come from the daily styles job (`playing-styles.yml`). A file built before (no `w52`) dashes
  Last 52 weeks with the reason. **Test:** `tools/test-pp6.js` sit, `tools/test-pp6-builders.js` (control: the
  pre-ruling builder writes no `w52`).


## Profile final export parity (founder lock 2026-11-26, `design_handoff_player_profile_final_2026-11-26`) — each item is a test in `tools/test-pp7.js`
- **Level & round:** drawer 1300px, content min-width 1170. Every value column has the same width per view (Results
  4 × 81px, Sets & games 6 × 70px, Service 6 × 68px); every head AND value is centred, values mono 12.5. Short heads with
  the full name on hover: W–L · Win % · vs avg · vs tour; TB won · TB / m · Games · Sets · vs avg · vs tour; Aces · DF ·
  Hold · Break · vs avg · vs tour (Hanken 11.5/600, "vs tour" white 700). Cards paired by length: Results By round |
  Extra stats, Level | Opponent rank; Sets & games and Service By round | Level, Opponent rank | Extra stats; both cards of
  a row stretch to one height, rows `flex:1 0 42px`. Tiles pad 14/16/13, name 14, figure 24, arrows grey.
- **Match-up record:** head = the title only (no record, win rate or "backing him"). Filter bar = the site toolbar (pad
  12/14, margin-bottom 12): Window (Last 52 weeks · Career) then Surface; pills 12.5 pad 5/11, the picked one on a 16%
  edge. Table grid `minmax(290px,2.6fr) minmax(48px,1fr) 56px 60px 56px 76px 68px 8px`; heads Hanken 11.5/600 not caps;
  rows 50px; W–L `--pp-x-text-soft`; Win % 13.5/700; the Best / Toughest badge sits in the name's own line, 8px after
  it, never pushed right. Our Backing column (units, founder 2026-11-14) stays where the export prints "Yield".
- **Playing styles tab:** cards 12 apart; grid card pad 22/24/12, label column 176px, rows 54px, row name 13/700 (wraps —
  our classifier names run longer than the export's; never cut), column names 11/600, legend 11.5/600; archetype cards
  pad 18/24, hover edge 16%, chevron grey; opened panel pad 18, gap 32, rows 38px, list head Hanken 11.5/600 not caps,
  win % `--pp-x-text-soft`, average edge mono 24.
- **Live trading · Record by situation:** head and rows share ONE grid `190px minmax(0,1fr) repeat(4,88px)`, gap 16;
  heads Group · Situation (left) · Record · Rate · vs his norm · vs tour (centred), Hanken 11.5/600 between two 6%
  hairlines, a hover title each; rows 50px, situation 13/600, record mono 12.5 soft, rate mono 13.5/700, caret grey.
- **Live trading · spot box tiles = Record · Rate · Favourite · underdog · Vs tour** (no "Vs his norm" tile; the table
  column stays). Favourite · underdog = the spot rate as favourite · as underdog (shorter / longer closing price, the
  match's own pair through `ltRoleOf`; an exact tie or an unpriced match is in neither), "74% · 58%", a dash under 5;
  sub = the two records. A point-by-point row keeps no match list: "— · —" with "no match list for this row".
- **Every results list** (Career drill, Calendar box, Court speed band, Record per tournament detail, Recent form ledger,
  the 2026 month ledger, Level & round / archetype boxes): the two closing-price heads = a 20px avatar with HIS
  initials (`--pp-x-lifted`, 16% edge, 8.5 white; `hdTxt`) and "Opp" — never H / A / Home / Away / Price. A tournament
  header carries ONE lifted chip "Speed +0.13" (`evSpeedChip`: the edition's speed minus its surface's average, the
  Court speed figure `spdEditionGap`; signed, 2 decimals, true minus; none → "Speed —") directly after its text; no
  altitude. A walkover = the "WO" chip (`woChipHtml`, mono 10/700, r5, 14% ring) directly right of the opponent's name,
  never under the date and never in the Sets column. The drill foot reads "last two columns = closing price on him /
  the opponent".
- **Career drill (surface results box):** 820px, 16% edge, r14. The As favourite / As underdog tiles filter the list
  (`state.drillRole` {key, role}; walkovers and rows not counted out, empty tournaments drop, an exact tie in neither);
  the picked tile = 28% edge + 4% wash; tile figures stay on the full list; the foot says "N matches as favourite · click
  the tile again for all matches"; a second click shows all.
- **Calendar record:** no Country filter (five groups). Toolbar = pad 10/12, r12, loose pills 12px pad 6/13 r8 on an 8%
  edge (16% picked), a divider between Window and Surface; the Filters button the small 6/11 pill. A swing / month cell
  opens a centred 680px box: title 18/800 + grey 12 scope line + lifted X; four tiles Record · Win rate · Yield (dash under
  5 priced) · Profit at 1u flat (list box `--pp-x-inner` + 6% edge r11); the list head Opponent · Rd · Score · Sets · his
  avatar · Opp. · P&L (Hanken 11.5/600 on a band between 6% hairlines); one list box (r12) per tournament, earliest first,
  name · grey record · surface · Speed chip · P&L at the right; rows carry the Sets pill (green / red on a 5% wash).
- **Ratings tiles:** list box (`--pp-x-inner` + 6% edge, r11, pad 14/8/13, hover 16%); value mono 21 + gap mono 12.5 on
  one line; label 12/600 `--pp-x-text-soft`, one line (ellipsis last resort); ATP average line one line. DNA rows pad 11.
  Career record band: pad 20/24, loose pills 11.5 pad 6/13 r8 gap 8, a divider before the tier pills.
- **Toolbars:** Court speed and Record per tournament bars pad 12/14 (tournament 12/14/12/18), margin-bottom 12, tracks
  of 12.5 pills pad 5/11, Filters / search 34px (search 210px, 12.5); Court speed Filters menu 400px, two columns.
  Record per tournament: "N tournaments · W–L" in grey mono after the "?"; heads Hanken 11.5/600 not caps; rows 54px,
  name 14, surface and W–L soft, chevron grey; empty = "No tournaments match these filters" + "Back to ATP · all
  surfaces" (resets level, surface and search). Court speed band heads Hanken 11.5/600 not caps.
- **Market edge and Derived lines (review 2026-11-27, Michael "do it!"):** "Cumulative return" and its sub line ("All
  matches · N matches") share one baseline, gap 12. Derived lines: the role strip labels are Hanken 13/700 sentence
  case ("All matches", white when picked), the record and "matches" mono 12, the sub line Hanken 11.5; the "Cover rate by
  line" meta is "N matches · R retired, not counted" only — the scope (format · window · surface · speed · N matches) is
  the lifted chip inside its "?"; a line results box prints the event with its year ("Halle 2026") and lets the
  Reliability tail wrap, never cut. **Kept over the export (rulings):** money in units, never a yield % (founder
  2026-11-14: tiles, chart axis, band P&L); an exact price tie is neither favourite nor underdog (2026-11-15); the ten
  price bands with the fav / dog edge at 1.95 (`modal-market-edge.md` Bands; the export draws eight at 2.00); the band
  box's closing-price heads are the avatar + Opp (the README site rule, over the file's "Price"); the band foot names our
  tour population (every priced ATP main-tour match since 2010). **Test:** `tools/test-pp7.js` derived / market.
- **Narrow widths (README "known and not fixed in the design"; Michael 2026-11-28: fix them now, ahead of the
  desktop-first rule):** the header's text column shrinks (`flex:1 1 300px; min-width:0`) and the name wraps
  (`overflow-wrap:anywhere`), so a long name or archetype never runs under the stat cells ("Current run · since …");
  when the column would fall under 300px the cells drop to the next line. The archetype badge truncates with an
  ellipsis as a last resort. The recent-form chip row scrolls sideways (thin scrollbar) and keeps its right-edge fade as
  the "more" hint — never a dead clip. **Test:** measured 960–1440 with "B. Van De Zandschulp" + "Big Server + Complete
  Baseliner": the text column always ends before the cells or the cells wrap; `tools/test-pp7.js` narrow (+ controls),
  `tools/test-pixel-pass.js` item 6.
- **Level & round "?" (kept over the export):** the scope chip keeps "Career · W–L · rate · N matches" — the Q1 ruling
  (the baseline is printed so the gap is reproducible, locked by `tools/test-pp2-reconcile.js` Q1/Q2); the export's
  "… by round, level and opponent · click a row for its matches" is not used.

## Drawer usability rulings (founder 2026-11-28) — these post-date the export and win over it
- **The drawer head stays in view.** Title, page switch and Close are `position:sticky` at the top of the scrolling scrim
  (`data-pp2-mhead`; the card clips with `overflow:clip`, never a scroll container). All eight drawers share it. The card
  is `role="dialog" aria-modal="true"` with the drawer title as its label.
- **Career record figures turn `--link` under the pointer** on top of the hover fill. Keyboard support (Tab / Enter, focus ring) was built on 28 Nov and removed on 29 Nov 2026 at the founder's request: do not add it back.
- **"Surface not known" is no column.** The seasons that have such a match are listed in one line under Record by
  season ("Surface not known, counted in Total only: 2026 1–0"), each figure still opening its matches. The line is
  absent for a player with none. Every season still sums to its total with that line (TEN-449 kept).
- **One record format:** the en dash everywhere in the drawer (`recordText`), the season table included (was `70/19`).
- **"Career" once.** The surface section is titled "Record by surface" with the period in its sub-line
  ("All time · All tiers · 985 matches" / "Last 52 weeks · …"); the period pill reads "All time" (was "Career").


- **Match lists mark a result with a W / L letter (founder 2026-12-16, the site rule in CLAUDE.md; SUPERSEDES every
  "8px square" / "W/L square" line in this file).** One builder, `resMark`: a green W or a red L in the 8px track the
  square used (no column moved), in the ledger, the career drill, the tournament history box, the float boxes (court
  speed, styles, calendar), the split lists, the MTO box and the Live trading list (its legend reads "W won the match
  L lost the match"). A walkover keeps its letter, an unconfirmed row has none. The Derived lines drill keeps its LINE
  badge (a line, not a result). The tiebreak list takes the letter too ("Won this tiebreak" = W; founder 2026-12-16). **Test:** `tools/test-pp2-reconcile.js` "the W/L
  marker is … the letter" (and no square in the match list).
- **Founder rulings 2026-12-10 (profile polish).**
  - **Event names in Recent form, the ledger and every drill group:** a tour-level match prints the site's one event name
    (`sfEventName`: ATP Finals, Vienna Open, Shanghai Masters); a Challenger / ITF row keeps its own (a Challenger in
    Rome is never "Italian Open"). Supersedes h2h.md's "not yet renamed: the profile's per-match event labels".
    A blank round at the ATP Finals / Next Gen Finals reads **RR** (the Head to Head rule); Davis Cup stays a dash.
    A ledger group with no surface leaves the segment out ("Davis Cup - World Group · 1–0"). **Test:**
    `tools/test-pp-ledger-names.js`.
  - **A (?) message opened by hover closes when the pointer leaves** the icon and the message (180 ms), or the profile;
    one opened by a click stays until closed. **Test:** hover the icon, move away: no message is left on screen.
  - **Drill box (the box behind a Career record figure):** each tile's support line is ONE line. The list note (shown /
    walkovers / what the two price columns are) is never loose text under the list: it sits behind a (?) beside the
    subtitle. Set counts read "2–0".
  - **Drill tiles carry the needed win rate:** Win rate, As favourite and As underdog read "W–L · needs X%". Needs = the
    mean of 1 / his closing price over the tile's priced rows (the average win chance the prices implied). *Not* the
    Market edge band rule (n ÷ Σ price), which holds inside one band only: across mixed prices it read 58.4% for Zverev
    on hard against 69.1% won and −10.8u. The tile's hover states the priced count and his rate on those matches.
    **Test:** `tools/test-pp5-r1.js` (needs 59.5% over prices 1.50, 2.40, 1.90, 1.30).
  - **A tournament named in a profile box opens its Tournaments page** (the Record per tournament link: `tournLinkHtml`,
    `data-pp2="tourn-page"`, white, underline on hover): the Recent form ledger groups, every drill box's groups, and the
    event cell / header of the Level & round, Match-up, Market edge, Court speed and Calendar match lists. Only a
    tour-level event the Tournaments registry holds links; a Challenger / ITF event, Davis Cup and any name the registry
    lacks stay plain text. Clicking the name never opens the match sheet. **Test:** click a linked name: the
    Tournaments page opens on that event (`tourxState.tsSel` = its registry key).
  - **Profile box hover (founder 2026-12-10): the lift, box by box.** The founder picked the **lift** over the gliding
    light, and the boxes move to it one at a time on his word. **Career record = lift** (`CAREER_HOVER = 'lift'`): a
    hairline white ring fades in tight round the number (Record by season figures, year labels, the Career row) or round
    the row (Record by surface) and it rises 1px; it presses down on click. No fill, no blue, no light. The box behind a
    figure follows it: its two clickable tiles (As favourite / As underdog) and every match row that opens the match
    stats lift the same way (each row is one subgrid wrapper, `.pp2-dlrow`, so the columns keep the head's). **Every other
    box keeps the gliding white light for now** (`GLIDE_SEL`: one faint `--text` 7% light that slides to the hovered row,
    tile or Calendar cell) until he moves it. Neither hover fills a row's own background. **Test:** hover "20–4" in
    Career record: a ring about 16px wider than the number, `translateY(-1px)`, and no glide element lit.
  - **Career record filter band (founder 2026-12-10, filter polish).** The window pills read **Last 52 weeks · Career**
    ("All time" is retired: every other box, the box behind a figure and the Record by surface sub-line say "Career");
    pills are 12px like the other boxes' filters; the band is 14px top and bottom, 24px from the left so the pills start
    on the content's edge (supersedes the export careerBand's 11.5px pills and 20/24 band). An idle pill lifts 1px with
    a brighter edge on hover and presses on click. The tile on the profile keeps "all-time" in its support line.
    **Test:** `tools/test-pp7.js` "career band".
  - **Ratings tab stat names (founder 2026-12-10, Ratings polish).** One spelling per stat: the Serve tiles read
    "1st serve in · 1st serve points won · 2nd serve points won", as the Return tiles and the site's metric names do
    (the export's "First / Second" on Serve only is retired); "Tiebreaks won"; the Raw rating table is sentence case
    ("Under pressure", "Dominance ratio", "Elo rating"), the radar prints the same names in caps. **Test:** the tab's
    text holds no "First serve", "Second serve", "Tie breaks" or "Under Pressure".
  - **Ratings tab, "Double faults per match" (founder 2026-12-10: "Keep green").** Its difference to the ATP average is
    coloured by whether it is BETTER, not by its sign: fewer double faults than average is green with a minus ("−0.5"),
    more is red with a plus. The one place on the profile where a green figure carries a minus; every other difference
    keeps green = plus, red = minus. **Test:** the tile is `lower: true` in `DNA_TILES.serve`; do not "fix" its colour.
  - **Calendar record: every tile opens its matches (founder 2026-12-10).** The four tiles above the grid (Best surface ·
    Best / Worst swing by win rate · Swing opener; in Month view Best / Worst month · Round 1 record) are clickable when
    they hold a match and open the swing / month match box (`calDrawerV2`, key `tile|<i>`) on exactly the matches the
    tile's figure is made of, every season, newest edition first, one list per edition ("Roland Garros 2026"). Title =
    "tile name · pick" ("Best surface · Clay"); the box's Record, Win rate, Yield and priced count equal the tile's.
    Walkovers are not listed in a tile's box (they are in the season cell's). The match box is 740px with the score
    track wider than the opponent's (a five-set score was cut at 680). The Swing opener / Round 1 line reads "rest of
    the swing: 71% · +3.3% yield" (no "win rate": it was cut). **Hover = the lift** (founder 2026-12-10, chosen after trying light and lift side by side): tiles and season cells rise 1px inside a 24% ring, the match rows of the opened box inside a 16% ring; the gliding light is off inside this box (`.pp2-callift`).
    **Test:** `tools/test-pp6.js` "every calendar tile with matches opens its own matches" (box record = tile record;
    an unknown tile key opens nothing).
  - **Calendar match box tiles (founder 2026-12-10; replaces Record · Win rate · Yield · Profit).** Four tiles:
    **Win rate** (one decimal) over "W–L · N matches"; **Profit at 1u flat** over "yield ±x% · N priced" (under 5
    priced: "N priced · yield needs 5", profit a dash at 0); **As favourite** and **As underdog**: his win rate in that
    role over "W–L · needs X%" (needs = mean of 1 / his closing price, as the Career box; role = the row's own closing
    prices, a tie is neither; priced rows only; none = "No priced matches", not clickable). A role tile is clickable:
    the list shows only those matches, the tile is marked on, the line under the title says "N matches as favourite ·
    click the tile again for all matches"; the four tiles keep the whole selection. A role picked in one box never
    filters another (`state.calRole.key`). **Test:** `tools/test-pp6.js` "As favourite / As underdog are clickable".
  - **Record per tournament history box (founder 2026-12-10, polish).** Every tile's line under the figure is ONE line
    (never wrapped): "82% · main draw", "77% · 4 majors", "27 of 53 went over", "66/122 · here −3.2pp" (this major's
    over-3.5 rate minus the other majors'), "+8.2pt vs market", "N priced · needs 5". An edition with no speed reading
    carries no Speed chip (was "Speed —"). The loose foot line is gone: "N matches, grouped by edition, newest first.
    Click a match for its stats." and the price-column legend sit behind the "?" after "Grand Slam · Clay · Career";
    only the stored-record disagreement line stays visible (a data disclosure). Tile padding stays the design's 13/12.
    **Test:** `tools/test-pp2-reconcile.js` §5.3 item 15 + "the list note is not behind the ?".
  - **Profile hover = the lift, everywhere (founder 2026-12-10: "lift it everywhere on the website, since we want
    uniformity"; supersedes "the lift, box by box" and the gliding light).** Every clickable row, tile and cell of the
    profile rises 1px inside a thin ring and presses on click: rows a 16% ring (radius 10, their hairline gives way),
    tiles and cells a 24% ring on their own corners. One rule (`liftCss`, `LIFT_ROWS` / `LIFT_TILES`); the gliding
    light is off (`PROFILE_HOVER = 'lift'`; `'light'` restores it). No hover fill anywhere. The other pages of the
    site move to the same lift page by page. **Test:** `tools/test-pp2-reconcile.js` "the profile is not on the lift hover".
  - **Record per tournament: every edition shows its court speed (founder 2026-12-10).** In the history box, each
    edition header ("Roland Garros 2026 · Won · 7–0") carries the Speed chip for THAT edition: the venue's reading for
    the edition's year against that year's surface average, signed, two decimals (the Court speed record's own figure,
    `spdEditionGap`; Roland Garros 2026 +0.14, 2025 −0.05). The lookup is by the tournament and the edition's year —
    never by a match row, which carries no event name (that lookup found no venue and every chip read a dash). An
    event with no rated venue (Davis Cup, Laver Cup, United Cup, ATP Cup, the Olympics, a discontinued event) carries
    no chip, never "Speed —". **Test:** on a rated event every edition header holds a `data-evsp` chip; the 2026 chip
    equals the Calendar box's chip for the same event and year.
  - **Record per tournament history box, non-Slam tiles (founder 2026-12-10; replaces W–L record · Best result · Sets
    won · Last played · Backing him here).** Five tiles: **W–L record** (the record over "72% · best W 2025": his rate
    and the best result with its year; no best result on record = the rate alone) · **Sets won** · **As favourite** ·
    **As underdog** · **Backing him here**. Last played / "N editions listed" is removed. A role tile = his win rate
    in that role (one decimal) over "W–L · needs X%" (needs = mean of 1 / his closing price, as the Career box). Role =
    the row's own closing prices on the one Database join; a tie is neither; a walkover and a void / unreadable
    retirement are out. No priced match = a dash over "no priced matches"; prices loading / failed follow the Backing
    tile's words. The Slam tiles are unchanged. **Test:** `tools/test-pp2-reconcile.js` §5.3 item 15.
  - **As favourite / As underdog: one rule everywhere (founder 2026-12-10: "that should be the rule everywhere").**
    Wherever a box shows As favourite and As underdog tiles above a match list, each tile is his win rate in that role
    (one decimal) over "W–L · needs X%" (needs = mean of 1 / his closing price), and it is clickable: the list shows only
    his matches in that role, the tile is marked on, a second click brings every match back; the other tiles keep the
    whole selection. A role picked in one box never filters another. Applied in: the Career record's box behind a
    figure (`drill-role`), the Calendar match box (`cal-role`), the Record per tournament history box, non-Slam
    (`tourn-role`), and the Court speed band (`spd-listrole`). Already a role switch of their own (unchanged): Market
    edge role cards, Derived lines cards, the Database, Match analysis → Market edge. A role with no priced match is a
    dash and not clickable. **Test:** `tools/test-pp6.js` (Calendar), `tools/test-pp5-r1.js` (Career).
    **A clickable role tile shows the site's `›` in its top-right corner** (founder 2026-12-10; grey, turned down and
    white while its filter is on; out of the flow, so the tile's size and one-line text do not change); a dash tile shows
    none. **Test:** every `.pp2-drillrole` / `.pp2-calrole` tile's `::after` content is `›`, and a role tile without
    that class has no `data-pp2`.
    **Court speed band box: Deciding sets is a filter tile too** (founder 2026-12-10, "Deciding sets also!"): clicking it
    lists only the matches that went the distance (the tile's own W–L), same `›`, on state and second-click-clears as the
    role tiles (`spd-listrole`, `data-v="dec"`); no deciders = a dash, not clickable. **Test:** with the tile on, every
    listed match is a 3-setter (5 at a Slam) and the count equals the tile's W + L.
    **Versus playing styles archetype box follows the same rule** (founder 2026-12-10: "Split Favourite · underdog into
    two clickable tiles too … just one sentence under the value so we have uniformity"; supersedes v4 §7's four tiles
    with tail lines): five tiles — Win rate · Backing him · As favourite · As underdog · Deciding sets — each with ONE
    line under its figure and no tail; As favourite / As underdog are the win rate over "W–L · needs X%"; those two and
    Deciding sets filter the list (`fb-role`, `data-v` fav / dog / dec, held on `state.fb.role`, gone when the box
    closes); an empty set is a dash, not clickable. **Test:** `tools/test-pp4-styles.js` (five labels, no tile has a
    tail), `tools/test-pp2-reconcile.js`; with a tile on, the list length equals that tile's W + L.
  - **Match-up record → Record tab polish (founder 2026-12-10).** A dot at the top of the chart carries its label
    UNDER it (above, "1–0" on a 100% dot ran into the card's title) — only a label that would really leave the chart's
    top; a Best / Toughest chip stays ABOVE its dot and never sits on the average line; in every Window × Surface combination no chart
    label touches another label, a dot or the title, and nothing is cut off. With a filter tile on, the archetype box
    prints the note line of every other filter box ("7 matches as underdog · click the tile again for all matches").
An archetype he has not faced in the window is left out of the table (founder 2026-12-10: "Yes, hide them"; the
    Level & round rule), kept only when the whole table would be empty. **Test:** Last 52 weeks · Grass lists only
    archetypes with at least one match.
    The title band stays the title only (final 2026-11-26). **Test:** `tools/test-pp4-styles.js` (note line); by eye /
    script: the ten Last 52 weeks · Career × surface states have no overlapping chart text.
  - **Match-up record: every "?" carries the key information only (founder 2026-12-10: "takes the whole page").**
    Record tab: one sentence, the scope chip ("Career · N matches · by the opponent's playing style"), the coverage
    line and five lines (Dot · Under 5 · vs his avg · Backing him · Click). Playing styles tab: the first sentence of
    the grid note and at most four lines (Large figure · Small figure · Dash · Small sample); the colours are the
    legend's. **Test:** neither box is taller than the chart / grid behind it at 1512.
  - **Match-up record → Playing styles tab polish (founder 2026-12-10).** The drawer's own "?" (it describes the
    Record tab) is not drawn on this tab — the grid card's "?" is the only one. The open card's average edge follows
    the grid's band: green above +2, red below −2, white within. "Eight archetypes" carries "Click a style for its
    match-ups and players".
**A card opens THE box** (founder 2026-12-10, "Ok do it"; the drop-down under the card is gone): the shared
    float box (`FB_BUILD.psarch`) — tiles His record against it (the Record tab's own figure for this player, in its
    window) · Average edge · Best match-up · Worst match-up; one note line; the list Against · bar from the even line ·
    Matches · Win % · Edge best to worst, rows are NOT links (founder: "why do you make other archetypes clickable"); then the example players by Elo
    ("they need to be better", same day). Best / Worst are the list's own best and worst, small-sample styles
    INCLUDED (founder 2026-12-10: "Include them!"; no note line). The four lines on each card follow the same rule: the list's two best
    and two worst, small-sample styles included ("Yes, include them"). **The eight archetype descriptions are plain
    sentences with no dash** (founder 2026-12-10: "make sure the text is humanized"; `PS_ARCHETYPES` in the
    dashboard — this replaces the reference's texts). **Test:** no " — " in any text of the tab. **Test:** `tools/test-pp7.js` "a card opens the box" (control: the drop-down back).
    Each card row is ONE line ("Strong against  SLB  bar  +16": the word in a fixed 92px track, then the code), so
    the eight cards are the same height and no taller than their text. The grid's hover box says "2 points under an
    even split", never "−2 points under".
  - **Market edge: one hover shape (founder 2026-12-10: "rounded or square but not both").** The All matches · As
    favourite · As underdog tiles (Match winner and Derived lines) lift with a ROUNDED ring (radius 10), as the
    odds-band rows under them; no square ring anywhere in the box. **Test:** hover an unpicked role tile: its ring has
    round corners.
  - **Backing him = % of bankroll, with the yield under it; never units (founder 2026-12-10: "use % instead of U",
    "should have been 0.13%", "show both"; replaces "money in units", 2026-11-14).** One scale: a flat 1% of bankroll
    per match, so a win at 1.13 is +0.13%, a loss −1.00%, and a tile's figure is the sum of its rows (the old units
    number with a % sign). The yield (profit per bet) sits in the line under the figure wherever a tile has one:
    "+4.38%" over "+2.6% yield · +3.7pp vs tour". Where there is room for one figure only (a table column, the
    tournament Backing column) it is the % of bankroll. On: the Market edge role tiles ("yield +2.7% · tour −3.96%"
    under the figure), the odds-band box and its match list, Level & round, Court speed, Match-up record, Record per
    tournament, the Calendar tournament box ("Backing him", was "Profit at 1u flat"). Wording says "flat 1% stake" or
    "flat stake", never "1u". **The Market edge chart is "Running yield"** (founder: "Running yield %"): his yield
    after each match, axis and total in %; with 40 or more matches the line starts at the 20th (`MK_RUN_FROM`).
    **Test:** no "+N.Nu" in any profile box; the rows of a box sum to its Backing him tile
    (`tools/test-draw-record-drill.js` C2, `tools/test-pp4-market.js`, `tools/test-pp4-page.js`).
  - **Market edge → Derived lines polish (founder 2026-12-10).** The "?" is five lines (Colour · Dot · Push · Retired ·
    Click a line); it never prints "under undefined matches" (the floor is written as 5). A role tile with no match
    reads "none in this filter", never "0% of 4". The heat chips, the panel and the thin-sample dimming are unchanged.
  - **Market edge, the app's list for the website (founder 2026-12-10, from the app's HANDOVER.md).**
    (1) The Cover rate card's sub-line never repeats the match count: the filters in force, then "N retired, not
    counted". (2) Surfaces read Hard · Clay · Grass · Indoors on both tabs. (3) The Derived lines subtitle is "Cover
    rate on each line". (4) Line box tiles: **Cover rate · Expected cover rate ·
    Last 20 · Reliability** — the first two are a pair: his rate ("459–253 · +10.7pp vs expected") and the field's rate
    on the same line ("the field on this line"). No "Among his lines" tile (founder: "it's noise"). (5) The line box and the odds-band box carry a **Filters button**: the page's groups
    (line: Window · Surface · Court speed · Level · His price · Opponent style, no Format; band: Window · Surface ·
    Format · Court speed · Opponent style · Opponent level; Window = Career · Last 24 months · Last 52 weeks, founder
    2026-12-10: "add last 52 weeks, last 24 months and career there too"), pre-set to the page's filters, changing ONLY the box (`state.fb.f`); the count
    beside a choice is this line's / band's matches; a filter that leaves none says "No match in this band with these
    filters"; Reset returns to all. **Test:** pick a filter in the box, close it: the page's tiles and filters are as
    before. `tools/test-pp6.js` (the tile, the button), `tools/test-pp7.js` (the meta line).
    *Not followed:* the panel beside the chips keeps its family caption ("Total games" over "Over 20"): on the website
    it sits beside all three families, not under one.
  - **Every Filters menu carries the window (founder 2026-12-10: "Yes, add it").** The page menus of Market edge
    (Match winner, Derived lines: Career · Last 24 months · Last 52 weeks), Court speed and Calendar (Career · Last 52
    weeks) open with a "Window" group first; it is the same setting as the window buttons beside the menu, so picking
    one moves the other, and each choice shows the matches it leaves. The two pop-up menus carry it too (above).
    **Test:** pick Last 52 weeks in the menu: the buttons read Last 52 weeks; pick Career: they read Career.
  - **Live trading polish (founder 2026-12-10).** Its Filters button opens the site's ONE Filters menu (rows with a
    tick and a count, "Reset filters"), no longer its own chip popover with Clear all / Done; groups Window (Career ·
    Last 24 months · Last 52 weeks, the same setting as the buttons; it never lights "Filters · n", since this page
    always has a window) · Price role · Format · Level · Opponent style. The surface reads "Indoors". The "?" of Record
    by situation is four lines. **Test:** `tools/test-situational-render.js` "Filters".
  - **Live trading situation box (founder 2026-12-10).** Tiles: Rate (the rate over "w of n": Record and Rate are one
    tile) · Vs tour · As favourite · As underdog. Every Record by situation row that holds a record is a button that
    opens this box; a dashed row is not. Each row is its own tile (`--card` + 1px `--edge-7`, radius 10, a chevron at
    its end, columns unmoved); hover changes the edge to `--edge-16` only, never the background. The box's tiles are the
    other boxes' tiles (sentence-case label, 20px figure, `--pp-x-edge-9` ring, radius 11). On a row that keeps a match list, each role tile is a button that
    shows only those matches, with a line under the tiles saying so; clicking it again shows all. A point-by-point row
    keeps no list, so its role tiles are not clickable; with no role split it shows Rate and Vs tour only.
    **Test:** `tools/test-pp7.js` "spot box tiles", `tools/test-situational-roles.js`.
  - **Hold / break heatmap box polish (founder 2026-12-10).** Head = the other boxes': title ("Holds of serve by game" /
    "Breaks of serve by game", following the Hold | Break switch) over ONE grey line (window · surface · matches ·
    games; no caps line above the title, no second sentence). Tiles = the other boxes' tiles: Service games held /
    Return games broken · Best game · Weakest game. Legend: "4+ points above the same game across all sets" · "4+
    points below" · "Under 10 games: count only". The hover on the grey line prints the count with its thousands
    separator and dates as "18 Dec 2024". The colour rule is unchanged (TEN-417).
    *Grid (founder 2026-12-11):* the grid stays as built (every cell boxed, rate over "w of n", no gap printed in the
    cell); only its edges are lighter (plain 4%, coloured 26%). A redraw with outline-free cells and the gap in the cell
    was rejected the same day: do not bring it back.
  - **Main page polish (founder 2026-12-11).** Every box's support line fits ONE row at 1512 wide. Live trading reads
    "66–8 up a set · 4–11 down a set · +6.1pp vs tour · 2026" (was "after set 1" / "from a set down" / "2026 season").
    Market edge's line opens by naming the figure: "yield · overall 2.65% · +6.6pp vs tour · fav 1.0%". The header's meta
    line leaves the playing hand out when unknown (a bare dash with no label says nothing).
    **Test:** `tools/test-match-panel.js` box 8, `tools/test-pp2-reconcile.js` "market box headline", "fix 8".
  - **Odds-band box (founder 2026-12-10).** Tiles in this order: Win rate · Market expected · Backing him · Losses.
    Losses carries "expected N.N" (matches × (1 − implied)) so it compares as Win rate does with Market expected.
  - **An opponent's playing style is read from the styles file as loaded NOW** (2026-12-10): the name → style table is
    rebuilt when `window.playingStyles` changes; built once before the file landed it left every opponent unlabelled
    (Match-up record all 0–0) for the session. **Test:** open a profile before `playing-styles.json` answers, then the
    Match-up record after it has: the archetype rows carry matches.
  - **Court speed record hovers (founder 2026-12-10: "rounded and not squared … as how it is in record by
    tournament"; "use the tile instead of the white background color when you go on a match").** A Fast / Medium / Slow
    row hovers as a tournament row does: radius 10, 16% ring, 1px up (`LIFT_ROWS`). A match row of the band box takes
    the same lift — a rounded 16% ring 8px outside its text, 1px up, its hairline hidden — and NO hover fill. With a
    filter tile on, one grey line under the tiles says which and how to clear it ("61 matches as underdog · click the
    tile again for all matches"), as the tournament history box. **Test:** `.pp2-spdhead` is in `LIFT_ROWS`, not
    `LIFT_TILES`; no `.pp2-spdrow:hover` rule sets a background; the note line exists iff a filter tile is on.
  - **Level & round follows the app's list (founder 2026-12-10, "Level & round: what the app changed, for the
    website").** No figure on the page changes.
    - *The "?":* seven lines only — Round · Rank · Vs his avg · Vs tour · Highlights · Backing · Source — under the
      heading "Level & round"; no opening sentence, no scope chip, no Group / Win % / Tiebreaks / Hold / Break / Window
      lines. Backing reads in units (the site's stake), not the app's 1%. The best-split note stays (Q1: the tile and
      the box agree). It stays the site's popover; the app's "opens in place" is not copied.
    - *Highlights:* "Best level" / "Worst level" (picked by the gap vs tour, so never "by win rate"); each box opens
      its row's matches. "Worst level" keeps its name even when its gap is above the tour (founder
      2026-12-10: "Keep Worst level"); it is not renamed "Smallest edge" as on Sets & games.
    - *The match box behind a row (Results):* its own Last 52 weeks · Career switch in the head (`fb-win`; opens on the
      page's window, never changes the page, clears the role filter); four tiles, one line each: Win rate · Backing him
      ("±x.x% yield · N priced") · As favourite · As underdog (the one rule: win rate over "W–L · needs X%", filters,
      note line). A match is on a side only with both closing prices, not a walkover, and the bet standing. No Tour
      average, no Last 10 here, no Over 3.5 sets tile. List columns: Date · Opponent · Event · Rd · Score · his price ·
      Opp · Sets ("3–1", white); no per-match P&L.
    - *Sets & games:* "Tiebreaks won" with "17–6 · 0.43 played per match" (highlight box and row-box tile).
    - *Tiebreak record box:* the same window switch; columns end Set · TB ("7–6(4)", white) — no Won / Lost word (the
      square says it); every tile one line ("26–18 · 44 played").
    - *Tiebreaks won is a filter (founder 2026-12-10):* in the Tiebreak record box the tile lists the tiebreaks he WON
      (a second click = all; the same state as the All · Won · Lost pills). In a row's Sets & games box the tile lists
      that row's tiebreaks, one line per tiebreak, with the pills: the W / L square is the TIEBREAK's result, so the
      opponent column says who he won it against and who he lost it to. **Test:** `test-draw-record-drill.js` C11
      (won filter = green squares only; the row box lists W + L tiebreaks, green squares = tiebreaks won).
    - *One line under every value (founder 2026-12-10: "Yes cut them, one line under every value"):* no tile of a
      row's box carries a second line, on Results, Sets & games and Service alike. Match shape reads
      "75–10 straight · 25–14 deciding". **Test:** C11 — no tile of the box has a `tail` on any of the three pages.
    - *Foot:* "18+. Bet responsibly." under the tables.
    - *Polish pass (founder 2026-12-10: "clean, refine and polish … results, sets & games and service"):* (1) no
      highlight box line is cut off at 1512 (its bottom line is mono 10.5); (2) a box's meta line never repeats the
      window — the switch says it once; (3) on the Service page a row's box lists serve figures per match: Aces · DF ·
      Held ("11/11") · Broke ("1/11"), a dash where the file holds no serve counts; (4) the foot line has 6 / 10px of
      air. **Test:** C5 (no window word in the meta), C11 (Service columns; a Held figure for every match with counts).
  - **A match row of every drill box lifts, never fills (founder 2026-12-10, the Court speed ruling applied to the
    shared box).** In the shared float box (Level & round rows, Tiebreak record, Versus playing styles, Market edge
    bands) a clickable match row rises 1px inside a rounded 16% ring 8px outside its text; a walkover row does nothing.
    **Test:** no `.pp2-fbrow` hover rule sets a background; the row's columns start at the same x as the head's.
    **Its list head is the Court speed band box's head** (founder 2026-12-10: "just implement what you've implemented
    in court speed record the header there"): caps 10.5 / 700, padding 10 / 9, NO underline of its own (so no stub of
    line left of "Date" over the empty result column); each row carries ONE unbroken hairline on the row itself, never a
    border per cell broken at the column gaps. **Test:** a head cell's bottom border is 0; a row's top border is 1px
    and its cells' is 0.
    **Test:** `tools/test-draw-record-drill.js` C2, C3, C6, C11, F1, F3, F6–F8 (+ `-mutants`, 22 caught).
  - **Market edge boxes follow the other boxes (founder 2026-12-10: "clean, refine and polish Market edge").** The two
    pages (Match winner, Derived lines) are unchanged. The box behind a price band and the box behind a derived line
    carry centred tiles with ONE line under each figure (supersedes the caps tiles with tail lines, export lock
    2026-11-26, for these two boxes). Band box: Win rate ("215–30 · −1.4pp vs tour") · **Backing him** (was "On the
    price"; "−1.9% yield · −1.0pp vs tour") · Market expected ("−1.5pp actual vs implied") · Losses ("shortest 1.07 ·
    M. Jaziri"); without a tour figure the line ends in the match / priced count. Line box: Cover rate ("459–253 ·
    +10.7pp vs the field") · Last 20 ("16–4 · +15.5pp vs his rate") · Expected cover rate ("the field on this line") ·
    Reliability ("reliable · longest miss streak 5"). A rounded zero gap prints "+0.0pp", never "−0.0pp". Rows and
    list head are the shared box's (lift hover, Court speed head). **Test:** `tools/test-pp6.js` (line box: four
    labels, no tile has a tail).
  - **The Filters menu, every box (founder 2026-12-10: "refine polish and clean the filter … when they open").** In an
    open Filters menu every option row keeps a 10px slot for the tick, shown or not, so (1) the counts of a column
    sit on one right edge and (2) the tick never leaves its row; no option row is wider than its column (Market edge
    and Derived lines menus are 580px; the Opponent level "all" option reads "All ranks"); an option lifts on hover
    (1px up, 16% ring), no hover fill — the selected option keeps its `--selected` ground. **Test:** in each open
    menu (Market edge, Court speed, Calendar) no row's scrollWidth exceeds its clientWidth and each column has one
    count right edge.
    **A group heading starts exactly above its options' text** (founder 2026-12-10: the headings "look a bit more to
    the left as the values under"). **Test:** in every open menu, the left edge of the heading text equals the left
    edge of its first option's label (0px).
  - **The price-column avatar sits level with the list headings (founder 2026-12-10).** In every match-list head the
    20px initials avatar is centred on the heading text (Date · Opponent · Sets · Opp); every sticky list head carries
    3px top padding so its top is never cut. **Test:** the avatar's centre is within 0.5px of the "Opp" text's centre,
    and its top is not above its scroller's top.
  - **Court speed record: a band opens in a box (founder 2026-12-10, "a box that opens"; supersedes the in-page
    accordion).** Clicking Fast / Medium / Slow opens that band's matches in a box on top, the tournament history's
    shell (820 wide, title "Fast courts", the record pill, "72% · 220 matches · speed −0.15 to +0.60", a "?" holding the
    count note, an X): the four tiles, then the list scrolling under them. The three rows stay rows (no open state, no
    turned chevron). Every tile is ONE line under its figure: "ROI +4% · 303 priced", "61% won · 111–36 straight sets". The X, Esc and a click outside close it; a click inside never does. One band at a time; all
    closed by default; a thin band never opens. **Test:** `tools/test-pp4-speed.js` 6–7.

- **Thin profiles — three join fixes (founder 2027-01-02, "players below rank ~130 are missing … ratings and styles").**
  Hold/break (`harvest-holdbreak.js`, `build-holdbreak.js`) takes its roster and ranks from the deployed
  `player-index.json` (players with a profile), never the committed July `player-profiles.json` (15 of the top 200 were
  never harvested); the ruled roster rule (rank ≤ 400 or ≥ 150 service games) is unchanged. The profile's archetype
  (`archetypeFor`) falls back to the host's one style lookup (`ppStyleFor`) on an exact-name miss. The page's Elo lookup
  (`psEloFor`) meets Y. Bu and D. Dedura through two hand-checked aliases. **Test:** `test-ten408-styles.mjs` "Elo
  aliases". Not changed (ruled gates): surface ratings and DNA need 11 tour matches; style labels are the board's list.
