# Lines tab — Database v3 (founder export 2026-11-18; v2 2026-11-16)

Applies to the Database tab's Lines view (`renderLines`, `db2Ln*`, `db3LineBox` in `bsp-consult-dashboard.html`), to
`build-lines-field.js` and to `tools/build-lines-price-table.mjs`. Design = `design_handoff_database_v3/` (CHANGES §8).
**Test:** `test-database-v2.mjs` "ladders", "push", "field"; `tools/test-db-season-labels.mjs` (price comparison, own line, switch).

## What the view is (founder 2026-11-16)
- **Ladders** (`LN_LADDERS`, a literal — `build-lines-field.js` slices it, so the field file follows it on the next data
  run): Bo3 game handicap ±1 … ±6.5, set handicap ±1.5, total games over / under 20 … 24.5; Bo5 game handicap ±2.5 … ±7.5,
  set handicap ±2.5, totals 34.5 / 37.5 / 40.5. Three families; Match shape is not one. Bo3 and Bo5 are counted apart.
- **Cover** = his share of matches that covered the line, worked out from set scores (`lnHit`). **A whole line that lands
  exactly on the number is a push: void** (founder 2026-11-16) — neither covered nor missed, out of the rate and the Record
  (covered–missed); the match list marks it "Void" (grey) and its head counts "· N void". Half lines cannot push. The field
  file is built from the same `lnHit` / `lnLine`, so its rates exclude pushes too. A rate needs LN_MIN_N (5) matches and is
  muted under 10 (DB2_LN_FULL).
- **Expected, not Field** (owner 2026-12-12: "a favourite like Zverev will always do better than the field"; replaces the
  field median and the side / band cuts file, whose builder and pipeline step are removed): each line is compared with
  **players at the same closing match price**. `DB2_LN_PXT[fmt].t[bucket][i]` = cover per mille of ladder line i over every
  rated player's priced matches (bucket = his no-margin win chance in steps of 5 points; -1 under 30 matches). Expected =
  the mean of that figure over his own priced matches (`db2LnExp`); Edge = Cover − Expected. A match with no closing price
  is in no Lines view. The table is a fixed measurement in the page (12 Dec 2026: 272 players, 85,086 Bo3 and 8,029 Bo5
  priced matches), re-measured by hand with `tools/build-lines-price-table.mjs`; it does not update in the data run.
- **Against his own line** (same day): the third head tile, his record against the main game line his price implies
  (`DB2_LN_OWN`, the median Bet105 main line per bucket, 5,751 lines, 24 Oct – 12 Dec 2026). An estimate and labelled so;
  best of 3 only.
- **Edge on his price only** (owner 2026-12-12, "Just keep edge on his price"; replaces the same day's "Bars show" switch):
  the bars, tiles and summaries show the edge; there is no Cover rate view and no `state.lnView`. The plain cover stays
  as the Cover column of each row. The one-player head's scope line reads "42 lines · Best of 3 · last 52 weeks" (no
  "Line coverage ·" in front, so it sits on one line at 1440px); a head tile's caption never breaks in two.
- **A player's matches are found by `lnKeyForName`**: the profile roster first, then the ratings list (`key`). The profile
  file holds only today's board players and their opponents, so Sinner showed dashes on 12 Dec 2026.
- **Comparison works on a small sample** (founder review 2026-11-18): Edge prints from 5 matches (muted 5–9), and the two
  answer tiles rank every line with an Edge, not only lines of 10+.
- **As favourite / As underdog and price bands** (founder 2026-11-16, replacing "The Side control is not built"): the
  player's shorter Pinnacle closing price on the Database's one price join (`H2HPage.priceJoin`, the Player Profile's) =
  favourite; an exact tie is neither (no opening price on record); a row the join does not price is in no side view.
- Opponent archetype = the eight locked classifier labels (`playing-styles.json`); Level = the tournament catalogue
  (Grand Slam only under Bo5; Masters 1000 / ATP 500 / ATP 250 only under Bo3). Never colour a cover rate green.
- **Layout (CHANGES §8):** stacked cards. Head card: 44px avatar (photo) + name 18/800 + grey rank over the scope line |
  the tiles "Most above / below his price" and "Against his own line" | "?". Per family a header card (name over "N lines · N matches" | the summary
  pill with a green / red dot), then two section cards "Minus lines" / "Plus lines" ("Over" / "Under"): head title over
  "N lines · Best of 3 · last 52 weeks" | the average edge 26px over "average edge on his price"; a row (60px) = the line 15px
  mono | the edge line with its "pts" chip (owner 2026-12-01: "+45.3 pts", never "pp"; `database.md`) | cover over "expected n%" | record | ›. **A line click opens the line box** (band box
  anatomy: avatar + name + the line pill; four tiles Cover rate · Expected at his price · Edge on his price · Compared on; "Matches on this
  line" with All · Covered · Missed, 12 then "Show 12 more matches"). Nothing opens inside the list. Two or three players
  (owner 2026-12-12, "3 is good!", picked from five live versions; replaces the flat table) = the one-player view's own
  parts: the head card "Line coverage" gets one tile per player (photo + name, "Above his price on n of N lines", his
  average edge); then one box per family, each player in his own column behind a hairline: cover over "expected n%",
  then the edge (heads Cover · Edge on his price). No bars, no best-edge mark. A cell opens the line box for that player.
  As favourite / As underdog the comparison lists only the lines that side can be bet on (`db2LnPlayable`: no +6.5 on a
  favourite; owner 2026-12-12), and the tiles and the head's line count follow. The one-player view does the same
  (owner "Agree", same day): a side left with no line draws no card (set handicap as favourite = Minus lines only), and a
  short side keeps its rows together at the top. A tile whose figures rest on fewer than DB2_LN_FULL matches adds "Small sample · n matches" (same day).
  Three player tiles that would be narrower than ~245px (1280px wide) go on their own row under the title, never two
  over one (flex-basis 750px; 750 keeps the "?" beside them at 1024px). The one-player head's three tiles do the same at 1024px (flex-basis 680px).

- **Owner 2026-12-01 (approved from a Before / After picture; newer than the "Line coverage" strip):** before a player is
  picked, the view shows the Player view's centred start box (`.db-prompt`): "Choose a player", one sentence, and "Or start
  with" the four best-ranked players of the ratings list (`RAT.players` by rank, never a hand-picked list; `db2QuickPl`,
  photo or initials, name as "A. Zverev"). A click picks him as the search would. The pills stay "Bo3 / Bo5": "Best of 3 /
  Best of 5" pushed the Filters button onto a second row at 1280px.

## The field file (TEN-260 Part B) — no longer shown on the page

**Owner 2026-12-12:** the page reads `lines-field.json` only for the window dates (`l52Cutoff`, `l24Cutoff`). The rest of
this section describes the file and its build, which still run.

`build-lines-field.js` writes `lines-field.json` every pipeline run: sorted rates per
format × surface × period × line over every roster player with **≥ 5 matches on that
line** (the page's own rate gate, `LN_MIN_N`). It SLICES the line functions out of the
dashboard — never re-implement them there. Field = median, Vs field = rate − median,
Ranking = 1 + rates strictly above / field size. Without the file those three columns
are dashes with a note; **Rate never waits for it.**

**Retired players are not in the field (founder ruling TEN-262 #6, 2026-09-23).** Every name
in `retired-players.json` → `retired[]` is dropped from the roster before the field is built,
so it leaves Field, Vs field, Ranking and every "N of M". The file records who was removed
(`source.retiredExcluded`). A missing or unreadable list **fails the build** — it is never
read as "nobody retired". A retired player can still be picked on Lines: his Rate and Vs
field show, his Ranking is a dash (he is not in the field) even when an active player has the
same rate (`lnFieldStats` checks the name against `source.retiredExcluded`). **Test:** build
the field from fixture shards with one retired player: no field array holds his rate, every
field size drops by one, and a retired subject with a rate equal to an active player's
paints Ranking "—" while the active player paints "1/3". Locked by `test-ten262.mjs`.

**Open, NOT ruled:** a field-size floor (field size runs 215 down to 5 after the TEN-262 retired exclusion, measured 2026-09-23). Until ruled, a
field under 10 carries a `field N` small-sample mark and every Ranking shows its
denominator — flagged, not hidden, not filled.
- **Answer tiles keep their place** (review 2026-11-16): with fewer than two lines that carry a field (any filter the
  field file does not cover — side, price band, style, level), both tiles show a grey dash and "No field to compare under
  these filters", not clickable; never a figure in place of the field.
