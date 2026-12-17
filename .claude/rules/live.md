# Live page and match modal (founder brief 2026-11-25, locked design)

Applies to the Live page renderer — the last `<script>` block of `bsp-consult-dashboard.html` (`window.LivePage`, the
`#lvTab` / `#lvOverlay` CSS above it) — and its data layer `live-tab.js` (`window.LiveFeed`). Reference =
`design_handoff_live_final/Live.dc.html` (locked 2026-11-25; never published) + its `DECISIONS.md` (newest entry wins; the
HTML wins over both). Night only. Supersedes the TEN-417 build (10 Oct). **Test:** `test-live-page.mjs` runs the shipped
renderer on the shipped `live-tab.js` with real api-tennis rows and point logs (`tools/fixtures/ten417-live.json`); every
check also runs on a mutated copy and must go red. `tools/test-live-tab-feed.js` keeps the source guards.

## Data — every figure has a source, else a dash
- **Feed:** `live_snapshot` (live-poller, api-tennis `get_livescore`, every 10 s; Realtime push, 30 s poll fallback), read
  only while Live is the open page. Point log `live_pbp`, fetched for an open match (12 s cache).
- **Who is on the grid** (brief 2026-11-25): ATP and Challenger men's singles underway (`LiveFeed.isLiveTour`). Never ITF,
  WTA, doubles or juniors (Challenger kept, founder 2026-11-26). **Test:** `isLiveTour` keeps `Atp Singles` and
  `Challenger Men Singles`, drops the rest. The rail badge and the header In play count the same set.
- **Header = the shared page header** (`.sfh`, app-shell.md; founder 2026-11-26 "use what other pages have too", replacing
  the design's own summary row): "Live", one sentence, stats In play · Interrupted (white, owner 2026-12-17) · Events · Updated (=
  `live_snapshot.updated_at`, HH:MM:SS, `--text-soft`; a grey dash before the first snapshot). `test-ten403-header.mjs`.
- **Score / server / status / round:** the snapshot (`scores`, `event_game_result`, `event_serve`, `event_status`
  /interrupt|suspend/ = Interrupted, `tournament_round` words). Best-of: a Grand Slam main draw = 5, else 3. Surface:
  `tournament_key` → `tournament-surfaces.json`.
- **Pre price** = the Today's Matches card's price for the match: `odds-card-state` (`_ocsOf`), the card's one book, its
  close (last price before the real start), else its last pre-start Now; both sides or neither; the hover names the book and
  the time. **Test:** Pre = the card state's close, never its open.
- **Live price = Bet105 in-play, pushed** (founder 2026-11-26: "the one that updates the fastest and is in line with
  Bet105"). `kibl_live_ml` (latest row per player, the Kibl stream worker's) is SELECT-only for the browser and in
  `supabase_realtime`; `live_ml_state()` is the one read (on open and every `LP_READ_MS` 10 s): stream position, server
  clock, in-play fixtures with Kibl's names. Between reads each change is pushed, channel filtered to the grid's fixtures.
  A live match takes the ONE Kibl fixture whose two players both match by the stream join's name rule (`KiblJoin.same`
  = drops-page.js `kiblSame`), Kibl's start within 36 h of the match day; the lower participant id = Kibl's first-named
  player. **Test:** Bet105's price shows whatever the feed's delay behind Kibl and however long since a side moved
  (founder 2026-11-26: "better to show a price" — the live score runs behind too; this is not the arbitrage worker's 5 s
  rule). A market Bet105 has closed (Kibl market status other than open, or its 0.000 marker) reads **"Suspended"**, as
  on Bet105, in the card box and the header. Only a worker that has stopped writing (nothing processed for `LP_DEAD_MS`
  2 min) or no single matching fixture gives a dash, its hover saying why. Never the pre-match price shown as live.
  The moments' "before → after" stay a dash (the point log has no times to cut the price history at).
  `test-live-page.mjs` "in-play price"; `kibl-stream/test-live-ml.py` (no write grant, history never readable).
- **Medical timeout:** `mto-matches.json` (published every data run, ~10 min behind the detector). An open MTO = the
  "Medical timeout" chip (white, like every chip: owner 2026-12-17), the moment, the chart sign. **Never a body part or a reason:** the chip's hover is player + where.
  A rain delay has no source (the feed says only "Interrupted"): no chip, no moment.
- **Players' averages** (Stats compare, Unusual): `surface-ratings.json` last 52 weeks, on the match's surface or all
  surfaces, only from 10+ matches (else a dash). The compare label follows the real surface ("clay-court average"); with no
  surface known it opens on the 52-week average. **Test:** a clay match never reads "hard-court".
- **Winners / Unforced errors / W/UE:** the feed's counts; all 0 on both sides over 10+ points = not tracked → a dash (under
  10 points an all-zero sheet can be real). A pair with one side unknown draws no bar on either side.
- **No source → a dash:** Net points won, Pressure points won (serve / return), the 52-week points per service game.

## Values (founder 2026-11-26: agreed) — `LIVE_CONST`
`HB_MIN_GAMES` 30 · `U_GAP` 15 / `U_N` 20 · `DOM_WINDOW_GAMES` 4 · `DOM_START_GAMES` 4 · `HEAT_NEUTRAL` 3 ·
`LP_DEAD_MS` 2 min. `BP_SAVED_MAJOR` **2** lives in `live-moments.js` (shared with the poller). "Price moved, no break" is
dropped (founder 2026-11-26: not needed).

## Moments (card list, modal timeline, chart markers) — one source, the point log, one file (`live-moments.js`)
- One line per service game with a break point; the **named player did the thing** (the breaker, or the server who saved);
  the set / game score is the score **when that game started**. Labels: Broke serve · Broke, serving for set / match · Broke
  for the set · Saved a / two / three break points. Plus every medical timeout.
- **Card = major kinds only:** a break, 2+ break points saved in one game (founder 2026-11-26), a medical timeout. One
  saved break point never reaches the card. Latest 5, then "All moments in match view".
- **Every card lists its moments** (founder 2026-11-26, option B): the live poller runs `live-moments.js` (a byte-identical
  copy in `supabase/functions/live-poller/`) on each match's point log every tick and writes the major moments into the
  snapshot row (`stennisfy_moments`; an empty list when the log has none, so the card reads "No moments" before it is opened — founder 2026-11-28; no log = no field); the page decodes the full log with the same file once a match is opened. **Test:**
  the copies are identical; the feed's majors = the match view's majors on a real log; a card lists them with no log
  loaded. Majors only; the named side; the start-of-game score.

## Polish 2026-12-16 (owner)
- **Level filter, first in the bar:** All · ATP · Challenger, each with its count. **The page opens on ATP; with no ATP
  match in play it opens on All** (`lvlOf`), never an empty ATP list. A level the member picked stays. Every count is
  what clicking it shows: Level counts under the Show pick, Show counts under the Level pick. The header stats and the
  rail badge still count the whole board.
- **Rounds are the site's names** (`maRoundName`: R16, Quarter-finals, Semi-finals), never the feed's "1/8-finals", on
  the card and the match view.
- **The filtered-empty box** = a title ("No matches match these filters"), one grey line with the number in play in
  total, and Reset filters (`--link`), which returns Level, Show and search to their defaults.
- **A card's moment row ends on the player's name**: no lone dash in an empty price column.
- **Stats: a row with no figure on either side is not drawn** (second pass; SUPERSEDES "not tracked → a row of dashes"
  for Winners / Unforced errors, and removes the always-empty Net points and Pressure points rows). A row with one
  figure stays, the other side a dash. A section left with no row is not drawn (Service always keeps its head).
- **Match view header:** the in-play price is named ("Live 1.85 · Pre 1.72"), never a bare figure or dash.
- **Key moments:** a moment with no price read ends on its label, no lone dash.
- **Break/Hold:** the card is titled "Break/Hold heatmap", as its tab. A player with no game on record in the file gets
  one grey line ("No games on record for X in the last 24 months."), not a grid of dashes.
**Test:** `test-live-page.mjs` "Level: …", "Stats bars: …", "Break/Hold (polish 2026-12-16)".

## Moments: set points, match points, tiebreak won (owner 2026-12-16)
- **Three more moments, always major** (so they reach the card), worked out in `live-moments.js` like the others:
  - **"Saved N set points"**, named for the player who saved them: in a game (the server was one point from the set and
    lost the point; or the receiver's break point was his set point, which then reads "set point", never "break point")
    and in a tiebreak (a side at target − 1 or more and ahead lost the point; target 7, 10 in a Grand Slam's fifth set).
  - **"Saved N match points"**: the same, when that set would have won the match.
  - **"Won the tiebreak 9–7"**, named for the winner, score winner first, once the tiebreak is decided.
- A tiebreak moment sits at the set's 6–6. One saved break point in an ordinary game still never reaches the card.
- The "N breaks · N saves" line under each name still counts breaks and break points saved only.
- The live feed job runs the byte-identical copy (`supabase/functions/live-poller/live-moments.js`); cards show the new
  moments only once that job is redeployed, and the match view shows them at once.
**Test:** `test-live-page.mjs` "moments: set points …" (Zhou v Musetti's real log: three set points saved at 3–6, the
tiebreak 9–7, a match point saved at 0–6; six mutants).

## Status chip and sort
- Chip priority: Match point · Set point · Break point (named for the player with the point) · Medical timeout ·
  Break up (more breaks than the opponent in the current set). "Key moments first" sorts by that priority, then order of
  play (scheduled start, then feed order).

## Momentum
- Dominance = one player's share of return points won ÷ the other's, each over his last 4 return games. The line is
  drawn from player one's side (above Level = player one). **The printed figure is the player on top's, so it is
  never under 1.00** (owner 2026-12-17: "L. Musetti on top" read 0.82; it reads 1.23), in the box and in the chart's
  hover. **Test:** does the box name a player on top beside a figure under 1.00? Then it is wrong.
- Match scope starts
  after the first 4 completed games (hatched start + "i"); a picked set starts at Level at its first point, game ticks under
  it. Points lead = cumulative points from the first point. Tiebreak points count in Points lead only.

## Break/Hold
- `holdbreak.json`, last 24 months, all surfaces or the match's surface. A cell under 30 games = count only, no colour; no
  games = a dash; colour only beyond ±3 of the row's all-sets rate. **Best-of-3 and best-of-5 are never mixed:** the main
  grid pools both formats in sets 1–3, so `build-holdbreak.js` also writes `players[k].fmt[3|5]` (sets 1–3, by the
  match's best-of — `live-moments.js` `bestOf`; founder 2026-11-26) and the page reads only the match's own format there;
  a file without `fmt` keeps those cells a dash. Sets 4–5 are best-of-5 only. **Test:** `test-live-page.mjs` (a best-of-5
  match never shows best-of-3 games), `tools/test-holdbreak-format.js` (the builder, main grid unchanged, mutant).
- **Polish (owner 2026-12-17), each one is a test:**
  - **Only a coloured cell is framed and carries a gap line** ("4 below average", spelled out). A cell within ±3 of
    its row prints rate and count on a plain tone, no outline; a count-only cell and a dash have no box at all.
    **Test:** does a grey "1 above avg" line sit in a plain cell? Then it is wrong.
  - **The header figure is text, not a pill:** "Holds overall 87% 920 of 1063" / "Breaks overall …" (it is not
    clickable, so it does not look like a button).
  - **"You are here" figures are white.** No figure takes the player's blue (blue = fills and links).
  - **Where we are is the box's headline** (owner 2026-12-17: "it is important to know where we are"): centred, a small
    "You are here" with a dot (pulsing while live), then "Set 2, game 10" at 19 / 800 white, then "C. Alcaraz serving
    at 5–4". No chip. The three columns under it are centred too: label, figure, and one grey line under the figure.
    **Test:** is the position smaller than a player's name? Then it is wrong.
  - **"You are here" gives context in three short columns per player** (owner 2026-12-17: "tennis goes fast"):
    1. **Held today** "8 of 9" for the server (his own finished service games held in this match) / **Broke today**
       "1 of 9" for the returner (the server's finished service games he broke). Tiebreak games never count.
    2. **Holds here / Breaks here** "92% 58 of 63", and under it whether that is high for him: "2 above his usual 90%"
       = the gap to his own all-sets rate for this service game. The gap word is green / red only beyond ±3 (the
       cell's own rule), grey inside it. A count-only spot (under 30 games) prints "Held here 8 of 9" with no context.
    3. **Points per game** "5.3" over "8 games today" (his own service games; the label is short so it is never cut off).
    **Test:** `test-live-page.mjs` "Break/Hold now box…" (mutant: today counts the other player's games).
  - **Info box = four short lines:** what a cell is · green above his own average for that service game, red below ·
    plain within 3 points · under 30 games the count only, no games a dash.
  - **The key under the grids is always drawn** (Above his average · Below his average · Count only: under 30 games);
    the Dot / Ring part only when today has marks.
  - **Test:** `test-live-page.mjs` "Break/Hold: under 30 games…".

## Points
- The locked Match Stats point by point, reused (`fhPbpSetModel` + `fhSheetPbpHtmlMa2`), fed the live point log as received;
  its BP marks are read off the score and the server (founder 2026-11-27, `modal-match-stats.md`).

## Look
- **Long names** (founder 2026-11-26): a name too long for the card column is cut with "…" and the full name on hover,
  as the design draws it — the one exception to CLAUDE.md "never truncated", on the Live page only. Key-moment labels
  likewise (measured 25 Nov: all 29 cut at a 300 px card; accepted).
- Every value is the prototype's inline style, colours through `tokens.css` (`--ma2-*`, `--lv-*`). One avatar (photo by
  player key over the prototype's initials), one filter track, one "i", one hover box, one heatmap cell. Only the live
  status dot pulses. The match modal's scrim starts at `--sf-side` (foundation R6.5), so the sheet centres in the content
  area. At ≤ 900 px the site rail stacks above the page (app-shell), unlike the prototype's fixed side rail.
- Loading = skeleton cards in the card geometry; a stale feed = one line "Live feed not updating · last update HH:MM:SS"
  (both DESIGN GAPs, for review).

## Score and dominance by set on the card (owner 2026-12-16)
- **Where:** the top of a card's open moments box, above the moment rows. Head "Score and dominance by set" + one column
  per set in the score; the score row ("7–6", card order, white mono 700) with NO word in front of it (owner 2026-12-17: the head already says
  Score), then one row per player.
- **Dominance figure** = his return points won % ÷ the other player's, from the feed's per-set box score ("Return Points
  Won", period `setN`), 2 dp. The two figures of a set mirror each other. No per-set stats for a set = a dash; none for
  any set = no box.
- **Tone, never green / red:** the higher printed figure white 700, the other `--text-soft` 500. A set with under
  `DOM_SET_MIN` (20) points played is dimmed (grey, 60%) with its count on hover, and has no leader.
- **No sentence about who was on top** (owner 2026-12-16: removed, the table says it).
- **Moment rows:** a 1px hairline separates the moments of one set from the next set's.
- **A moment row on a card is clickable and opens that match's view** (pointer, the row's hover lift). The table and the
  lines above the rows are not clickable and have no hover. It lands on that moment: the match view's Key moments list opens in full with the clicked row lit and scrolled into
  view (`openModal(ek, key)`), until the reader hovers or clicks something else. **Test:** click a row → the match view
  opens with that row lit.
- **Key stats sit under a hairline, label left, figure right** (owner 2026-12-17: "now it is just text under the
  score"). A 1px rule closes the set table; under it one row per fact, in the table's own columns: the label grey on
  the left, the figure white mono 700 on the right with its grey words after it. No sentence, no "·" joins.
  **Test:** is a key stat printed as running text? Then it is wrong.
  - **The one unusual stat:** the first entry of the Stats tab's own Unusual list (`statsHtml(m, true)`: whole match,
    baseline = the match's surface, else 52 weeks; never the Stats tab's Compare / period pick): "{player} {stat}" |
    "{value} average {avg}". The full sentence is the row's hover. None on the list = no row.
  - **Time played** | "2h 14m": the feed's own refresh time minus the card state's VERIFIED start (`startTs`), never
    the scheduled time and never the clock; no verified start, or over 8 h (`PLAYED_MAX_MIN`) = no row.
  - **Medical timeouts** | "{N} {player} {count} and {player}" (the count after a name only when both players had one:
    "2 C. Ruud"); `mto-matches.json`. None = no row. No row at all = no hairline.
- **Test:** `test-live-page.mjs` "card: Dominance by set" (the real Zhou v Musetti counts: 7–6 / 3–6 / 6–6, 0.72 / 1.39,
  0.69 / 1.45, 0.90 / 1.11; no "was on top" sentence; a thin set dimmed; no per-set stats = no box; the unusual
  line and the body line on fixtures; five mutants).

## More moments (owner 2026-12-16) — each one is a test
All in `live-moments.js` (the page and the live feed job run the same file) except the timeout row, which is the page's.
- **Broke straight back:** a break in the game right after the other player's break, same set. Replaces "Broke serve" on
  that row.
- **Broke to stay in the set / match:** a break of a server who would have won the set (or the match) by holding.
- **Broke from 40–0 down / Held from 0–40:** read from the server's own score in that game. "Held from 0–40" replaces
  "Saved three break points"; a set-point wording still wins over it.
- **Label order on a break row:** Broke for the set · Broke, serving for set / match · Broke to stay in the set / match ·
  Broke from 40–0 down · Broke straight back · Broke serve. Every break row stays named for the player who broke, so
  the per-player break counts do not move.
- **Won N games in a row:** `RUN_MIN` = 4 or more finished games for one player, tiebreaks counted as a game, across
  sets. One row, placed and timed where the run began ("S2 1–3"), its count growing while the run lasts.
- **After the timeout:** the caller's next `MTO_AFTER_GAMES` (5) finished games, from the point log: "Lost 4 of the next
  5 games after the timeout", "Lost the next 5 games…", or the same with "Won". Under 4 games played since, an even
  split, or a timeout with no player = no row. It needs the point log, so a card shows it only once that match's log is
  loaded (the feed job holds no timeout record).
- All are major (they reach the card). **Test:** `test-live-page.mjs` "moments: broke straight back, …" (six mutants).
- **One timeout, one row:** a timeout record with no player at the same score as a record that names a player is the same
  timeout and is dropped (`mtoOf`); a no-player record on its own stays. **Test:** the same test (three records → two).

## Match view polish (owner 2026-12-16) — each one is a test
- **Averages are read from the page's own `surfaceRatings` binding** (`ratingsOf`): the page declares it with `let`, so it
  is never a window property. Reading `window.surfaceRatings` found nothing, and no gap to his average, no "Unusual"
  button and no tick was ever drawn on the real page. **Test:** `test-live-page.mjs` "averages: read from the page's own
  binding" (the test boots the variable with `let`, as the page; mutant: the window read).
- **A key moment with no number on the chart draws a small dot, never an empty ring** (set and match points saved, a
  tiebreak won, games in a row): the 16px ring is only for a numbered chart mark.
- **"Show all N" / "Show latest 6" carries a small arrow** (it opens and closes the list).
- **Break/Hold "You are here":** two tiles per player (Held here / Broken in this spot, Points per game today). The
  "52-week average" tile is removed: no source fills it, it was always a dash. Row labels read "1st service game", never
  "svc"; "Points per game today", never "Pts".
- **Normal case in the match view** (owner 2026-12-16: "Yes, normal case"): the box titles "Momentum" and "Key moments"
  are 15 / 700 white like "Break/Hold heatmap"; set heads in the moments list, the Stats section heads (Service, Return,
  Points won), every stat row label, "Dominance ratio", the Points tab head and the heatmap column heads ("Global",
  "Set 1") are normal case. Badges stay caps (LOST SERVE, BP). The shared match stats sheet on other pages is untouched:
  the Points head is switched on the Live page's own copy of the markup. **Test:** no `text-transform:uppercase` between
  `momentumHtml` and the end of the Live script.

## First page polish (owner 2026-12-16)
- **The card's unusual stat is one row, never wrapped:** "{player}: {stat} {value}, average {avg}"; the full sentence
  (count and gap) is its hover. Too long for the card = an ellipsis.
- **"All N moments in match view →" is a clickable row** (the moment rows' hover and pointer); it opens the match view.
  It appears only when the card lists fewer moments than the match has.

## Key moments rows open their game (owner 2026-12-16)
- **A row in the match view's Key moments list is clickable** (pointer + its hover background): it opens the Points tab
  on that moment's set with that game lit and scrolled into view (`mgo:<set index>:<games played before it>`, read from
  the row's own score). A tiebreak, a run and a timeout land on the game at their score; when the log holds fewer rows,
  the last one. The light stays until the reader changes set or tab. **Test:** a row with a hover background and no
  `data-act` is wrong.

## Points list shows the real sequence (owner 2026-12-16)
- The Points tab prints each game's scores through `LiveMoments.cleanPoints` — the key moments' own rule: every score
  must follow from the one before it (from 0:0, one point to either side); the feed's repeated tail is dropped. Only
  the feed's own rows are kept, nothing is added or reordered. Tiebreak rows are untouched.
- Measured on the saved logs: 28 of 53 games carried a repeated tail.
- **Test:** `test-live-page.mjs` "Points list" (every kept score reachable on every saved game; the page list uses it).

## Stats tab polish (owner 2026-12-17, replaces 2026-12-16) — each one is a test
- **Compare is off until asked for.** Opening a card shows the figures alone: "Compare: off", no gap line, no mark on
  the rating bars. **Test:** `openModal` sets `cmp: null` and a null pick draws no `data-mscmp` line.
- **One control turns it on:** the "Compare" menu in the Service head (the match's surface average, the 52-week
  average, Off).
- **The gap is said in words:** "12 below his average 68%", "20 above his average 56%", "At his average 74%". No arrow,
  no "v".
- **On, every gap is coloured:** above = `--pos` bold, below = `--neg` bold, "At" grey. No points threshold.
  **Test:** is a gap line grey while its number is not zero? Then it is wrong.
- **A thin count is dimmed, never hidden or greyed:** a figure with fewer than `U_N` (20) in its own count keeps its
  green or red at 55% opacity (a set's 7 of 9, 1 of 4 break points).
- **No loose note under the table.** The explanation sits in the info mark beside the Compare menu, drawn only while
  compare is on, five lines: "Under each figure: the gap to his own {average}." / "Green is above it, red is below." /
  "For unforced errors, above is red." / "Dimmed: fewer than 20 in the count." / "On the rating bars, the small mark is that average."
- **Which rows carry the gap** (owner 2026-12-17: "add ratings", winners and unforced errors on one year):
  - the nine percentage rows, in points ("12 below his average 68%");
  - **Serve rating and Return rating**, in rating points ("21 above his average 288"), from surface-ratings.json; dimmed
    under 20 service points (serve) or 20 return points (return);
  - **Winners / total points, Unforced errors / total points, Ratio W/UE**, to two decimals ("0.02 below his average
    0.18"), dimmed under 20 points played. Their average is `wue-52.json`: his own last 364 days, all surfaces or the
    match's surface, built every data run by `build-wue-52.js` from the box-score archive (winners 0 and unforced 0 in a
    match = not tracked, dropped). Under `AVG_MIN_MATCHES` (10) matches in the bucket = no gap line. No file = no line.
  - **More unforced errors than usual is red, fewer is green** (the one row where above is bad). The info box says so:
    "For unforced errors, above is red."
  - The Unusual list still reads the nine percentage rows only.
  **Test:** `test-live-page.mjs` "Stats compare: ratings and winners…" (mutant: unforced errors coloured like winners),
  `tools/test-wue-52.js` (window, not-tracked rule, one match once, surface buckets).
- **Unusual does not depend on the switch:** the Unusual button and the card's row read the match's surface average
  (else the 52-week average) with compare off, and the card never follows the Stats pick.
- **Unusual box rows** read "29 below" and "24% today, average 53%": each number says what it is.
- **Left as the site has them:** the section name "Points won" and the row "Ratio W/UE" are the match stats sheet's
  names everywhere.
- **Test:** `test-live-page.mjs` "Stats compare: off by default…" (mutant: grey gaps), "averages: read from the
  page's own binding", "time from the clock…" (mutant: the card follows the Stats pick).

## Points tab polish (owner 2026-12-17, replaces 2026-12-16 "newest first") — each one is a test
- **Opens on the set in play** (`openModal`: `pset` = the match's current set), never on set 1 of a match in set 3.
  A key moment row still opens its own set.
- **A key above the list says what the marks mean:** the serve ring "Serving", "BP break point", "SP set point",
  "MP match point". No abbreviation on the tab is left unexplained.
- **Every section head is normal case**, the tiebreak's too ("Tiebreak · Set 3").
- **Oldest game first** (owner 2026-12-17: "put the points by points just how it was before"): the games from 1–0 on,
  the tiebreak block at the end with its points in playing order, as the match stats sheet draws it on every other
  page. The model is never reversed. A key moment lands on its own game (`gs[S.pgo.g]`, the tiebreak head past the games).
- **Test:** `test-live-page.mjs` "Points tab: opens on the set in play…" (first game 1-0, last 6-6, tiebreak after
  the games, no "Newest game first", no `.reverse()` in `pointsHtml`).

## No amber on the Live page (owner 2026-12-17: "yes white there too") — each one is a test
- **Interrupted and Medical timeout are white everywhere on the page.** First page: the header's Interrupted count, a
  card's "Interrupted" status, the "Medical timeout" chip and moment row. Match view: the status in the head, the
  chart's "Interrupted" label and its hatched band, the timeline's medical timeout row. An interrupted match is told
  by the word and a still dot (a live dot pulses). This REPLACES every earlier "amber = Interrupted" line for this page.
- **Test:** does the Live script use `C.amber` anywhere? Then it is wrong (`test-live-page.mjs` "status chip…").

## Context: favourite behind, and the set-one record (owner 2026-12-17: "let's see what it gives") — each one is a test
- **"Favourite a set down" / "Favourite a break down" on a card** (`favDown`), white 12 / 700 after the round, left of the
  chip. Favourite = the shorter of the card's two PRE-MATCH prices (`m.pre`, the verified pre-start pair). A set down
  wins the label ("a set down", "two sets down"); otherwise a break down in the set in play is said **even when he is a
  set up** (owner 2026-12-17: "what if he is a break down but a set up"). Hover: "Pre-match favourite: C. Ruud at
  1.38". **No flag** when a pre-match price is missing, the prices are equal, or he trails on neither. No colour.
  **Test:** is the flag shown on a card whose Pre column holds a dash? Then it is wrong.
- **Situations: one menu button in the filter row, never a row of its own** (owner 2026-12-17: "I don't like how
  situations is above the filter, it kills the whole ui and takes place"; replaces the same day's chip row). The button
  reads "Situations" with a chevron, after Sort by; it opens a menu of the nine, each with its count (counted under
  the Level and Show picks) and a tick when on. Several can be on; the grid keeps a card when ANY picked one holds. An
  entry with no match is dimmed (40%) and not clickable. With picks on, the button is lifted and shows how many, and
  the menu ends in "Clear situations" (link colour). A click outside closes the menu. **Each entry is a fact, never a
  verdict:** none is named "Value" or "Opportunity". The nine (`SITS`), each a test:
  - **Favourite a set down:** the pre-match favourite trails on sets.
  - **Favourite a break down:** he is a break down in the set in play, whatever the sets say.
  - **Favourite slipping:** he has won a set, and has since lost the last finished set or is a break down now.
  - **Price and score disagree:** the shorter live price belongs to the player who is behind (on sets, or level on
    sets and a break down).
  - **Deciding set:** the last possible set is in play (set 3 of a best-of-3, set 5 of a best-of-5).
  - **Near a tiebreak** (owner: "close to a tiebreak, not just tiebreak"): the set is at 5–5 or later, tiebreak included.
  - **Serving for it** (owner: "at the start of the game, not at the last point"): the server wins the set or the
    match by holding this game (he has 5 or more games and leads), from the game's first point.
  - **Medical timeout:** a timeout is on record for this match.
  - **Unusual stat:** the Stats tab's Unusual list holds an entry for the whole match.
  Not built, waiting on a ruling: "Favourite drifted" (needs a threshold) and the two record chips (need every card's
  Trading Report file). **Test:** `test-live-page.mjs` "card: Favourite a set down…" (the chip list, Serving for it at
  0–0, Near a tiebreak from 5–5, the dimmed chip, any-of filtering; mutant: serving for it only at game point).
- **Test:** `test-live-page.mjs` "card: Favourite a set down…" (mutant: the leader flagged).

## Trading stats, live (owner 2026-12-17: "ok do it"; restructured the same day) — each one is a test
- **Source = the Trading Report's own files**, so both pages show one number: `trading-splits/{key}.json` (`tiers` =
  last 24 months, `tiers52w` = last 52 weeks, each its own counts), the player's tier with more matches, on the match's
  surface, or all surfaces when the match has none on file. Loaded when a match is opened, with
  `trading-splits-index.json`. No file for a player (not on today's Trading Report slate) = "No trading stats on file".
- **Every figure says what it counts:** "90 of 117 service games", "12 of 61 matches", "276 of 697 break points"
  (`TS[key][2]`). Never a bare "90 of 117".
- **Field = the average of the Trading Report's players**, beside every figure: `trading-splits-index.json` `field` /
  `field52w` (`build-trading-splits.js` `buildField`: won and total pooled over the same players the quarters rank,
  10 or more matches in the bucket). No field on file = a dash. The word on screen is "Field", never "ATP average":
  the population is the day's Trading Report slate, not the whole tour.
- **Tone = the field's quarters** (the index's `cuts` / `cuts52w`): green in the top quarter, red in the bottom
  quarter, white between; flipped where more is worse (Broken in his first service game, Broken straight back after
  breaking, Loses a break lead in the set). No cut on file = white. No amber.
- **In "Right now" the tone is a badge, never a coloured figure** (owner 2026-12-17, "Ok good" to the 10% rule): the
  figure is always white. A badge sits beside it only when BOTH hold: his rate is in the field's best or worst tenth
  for that stat (`trading-splits-index.json` `tails` / `tails52w` = the 10th / 90th percentile, `buildCuts(trees, 0.10,
  0.90)`, same players as the quarters), and the count is 20 or more (`LIVE_CONST.BADGE_N`; owner 2026-12-17 "Yes, 20", down from 30: the after-losing-set-1 stats rarely reach 30 matches in two years). The badge reads his gap to
  the field in whole points ("+16 vs field", true minus), green or red (red for a high rate where more is worse). No
  tenth line on file = no badge. A fixed point threshold is wrong here: the field's middle half is 4 points wide on
  service points won and 19 on re-breaks. The badge's colour says good or bad, its sign says above or below the field:
  "−11 vs field" is green on Broken in his first service game.
- **Two badge levels on the Trading tab** (owner 2026-12-17 "Yes, two levels": Shevchenko sat in the bottom quarter
  on 8 of 18 stats and showed nothing). Filled = best or worst tenth, as above. **Outlined** (transparent fill, 1px
  edge at 40% of the colour, same text) = top or bottom quarter (`cuts`) when the tenth does not hold; same floor of
  20 in the count. "Right now" draws the filled badge only. **Test:** an outlined badge never appears in the strip; a
  quarter hit inside the tenths is outlined on the tab; a tenth hit is filled.
- **Tiebreak stat** (owner 2026-12-17, same rule as the app): key `tbw`, "Wins the tiebreak", unit "tiebreaks", more is
  better = tiebreaks won out of tiebreaks played, every decided 7-6 set (`trading-sequence-metrics.js`; in every
  bucket of both trees and in the index's cuts, tails, edges and field). Trading tab: the last row of Sets, drawn only
  once a player's file carries it. `nowKeys`: from 6-5 or 5-6 in the set in play it sits after the game's stat and
  before the set's; at 6-6 it takes the game's place, also when play is interrupted; never before 6-5.
  **Test:** `test-live-page.mjs` "Right now strip…" (6-5, 5-6, 6-6, 5-5), `tools/test-trading-tiebreak.js`.
- **No break point line in "Right now"** (owner 2026-12-17; REPLACES "a break point on screen → Break points saved /
  Break points won"): a break point lasts one point, so the game's stat stays through it. The headline still reads
  "Break point for X".
- **The tab's filled badge is the best or worst 5%** (owner 2026-12-17: Alcaraz had a filled badge on 14 of 18 rows):
  `trading-splits-index.json` `edges` / `edges52w` (`buildCuts(trees, 0.05, 0.95)`). A tenth hit inside the 5% lines is
  outlined on the tab; "Right now" keeps the tenth. An index without `edges` falls back to the tenth. The tab's legend
  reads "Among the best 5% of players · best 25% · worst 25% · worst 5%". **Test:** "Right now strip + Trading tab…"
  (a 5% line at 35%: 30% broken straight back is outlined on the tab).
- **52 weeks is the window the match view opens on** (owner 2026-12-17), for the Trading tab AND "Right now": one
  switch (`S.tsWin`, reset to 52 weeks when a match opens), so the strip and the lit rows always show the same figures.
- **"Right now" has its own "?"** beside the words (`nowtip`): five lines — what it is, the window, Field, the badge
  rule, green / red and the floor of 20.
- **The filter bar carries no group words** (owner 2026-12-17: "Level", "Show", "Sort by" are gone; the options say
  it) and the search box may shrink to 170px, so the bar is one line at 1280 wide.
- **Under 10 in the count** = the count stays, the rate is a dash (strip) or the count alone (tab), dimmed, no colour.
- **"Right now"** in the match view, under the score and above the tabs, on every tab, on the window picked on the Trading tab:
  a headline that says the moment in words ("C. Alcaraz serving for the match", "Break point for L. Musetti",
  "No break yet in this set", `nowTitle`), then one panel per player (`--inner` + 1px edge): his name, the column heads
  Him and Field, and up to two rows: the stat that fits the game and the stat that fits the set (`nowKeys`), each
  with its count line under the label. The game's stat, first match wins: serving for the set (5 or more games and leading, from the game's first
  point) → Holds to win the set / Break points won · serving to stay in the set → Holds to stay in the set / Break
  points won · the first two games of the match → Broken in his first service game / Breaks in his first return game ·
  he leads by a break → Broken straight back after breaking (serving) or Loses a break lead in the set (returning) ·
  breaks level after a break each → Breaks again after being broken back · no break yet → Gets the first break ·
  otherwise Holds serve / Return points won. The set's stat (best-of-3 only): set 1 → Wins set 1; set 2 → Wins set 2
  after losing / winning set 1; set 3 → Wins the match after losing / winning set 1.
- **Tabs: Momentum · Stats · Points · Trading · Break/Hold.** The Trading tab (owner polish 2026-12-17), top to bottom:
  a head row with player A (avatar + name) left, the 52 weeks · 24 months switch and an info mark in the middle,
  player B right; then the 18 stats in four groups (On serve, On return, After a break, Sets). A row = his figure
  (44px, white), his count (98px), his badge · the label over one grey line "unit · field N%" · the mirror for player
  B, so figures, counts and badges line up down the tab. **One look with "Right now": no coloured figure; the same
  badge on the same rule** (best or worst tenth, 20 or more). The rows the strip is showing are lit and their grey
  line starts with "Now". Under 10 in the count = a dash for the rate, the count kept, dimmed. No explanatory sentence
  on the tab: it lives in the info box (six lines).
- **Test:** `test-live-page.mjs` "Right now strip + Trading tab…" (the moment table and headline, the count's unit,
  the field figure and its dash, tone, thin count, the lit row, 52 weeks reading its own counts; mutant: always the
  default stat).
- **The shown count appears only when a filter hides a match** ("2 of 3 shown", owner polish 2026-12-17): with every
  match on the grid it is empty, so the search box keeps its width. **Test:** `test-live-page.mjs` "card: Favourite a
  set down…" (the button closed and open, the count rule).
- **The Points key is an info box, not a line** (owner 2026-12-17: "should go into a ?"): a small "i" mark to the right
  of the set tabs; hover or click opens four lines (the serving ring, BP break point, SP set point, MP match point).
  Same mark and box as the other info boxes on the page. **Test:** `test-live-page.mjs` "Points tab: opens on the set
  in play…" (closed = no meaning printed, open = all four).
- **The Trading switch reads 52 weeks · 24 months** (owner 2026-12-17: "put 52 weeks before 24 months"); it still opens
  on 24 months, the Trading Report's default and the window "Right now" uses.
- **Every info mark on the Live page is a "?" in a circle** (owner 2026-12-17, asked three times; replaces the "i"):
  Momentum, the Dominance figure, the Stats compare, the Points key, the Trading tab, the waiting state. One look.
- **The Trading tab's "?" box is a legend of the badges** (owner 2026-12-17: "the significations in difference of
  badges colour"): four sample badges drawn exactly as on the tab, each with its meaning (filled green = best tenth of
  the field, outlined green = top quarter, outlined red = bottom quarter, filled red = worst tenth), then "Green is
  good, red is bad, whatever the sign." and the count floor. **Test:** `test-live-page.mjs` "Right now strip + Trading
  tab…" (the legend's four lines; six "?" marks and no "i").
- **Plain words for the ranking** (owner 2026-12-17: "what do you mean with top quarter and bottom quarter?"): nothing
  the reader sees says "quarter" or "tenth". The legend reads "Among the best 10% of players", "Among the best 25%",
  "Among the worst 25%", "Among the worst 10% of players"; a badge's hover reads "Among the worst 25% of players on
  this"; with no field on file the badge reads "Best 10%" / "Best 25%" / "Worst 25%" / "Worst 10%". **Test:** the
  open Trading tab holds neither word.
