# Trading Report (founder step 13, TEN-421, 2026-10-10)

Applies to `trading-report.js` (rendered into `#tradingGrid`), its `[data-page="trading"]` CSS block in
`bsp-consult-dashboard.html`, and the splits it reads (`build-trading-splits.js` + `trading-sequence-metrics.js`).
Reference = `OFFICIAL VERSION 1.html` → Trading Report, night, 1512px; design file `Trading Report.dc.html` (its raw
hexes are legacy, read through the legacy map). Night only. Header = the shared 35b `.sfh` (`app-shell.md`). The
brief's (override) items beat the reference. **Test:** `test-ten421-trading.mjs` executes the shipped page on the
shipped `live-tab.js` and the dashboard's own Today's Matches / name / price / time helpers, fed a frozen live board
(`tools/fixtures/ten421-trading.json`, 10 Oct 2026 07:38Z, one Interrupted match, frozen clock);
`tools/test-ten421-mutants.js` (47 mutants, 0 may survive); `tools/test-trading-colour-directions.js` keeps the
TEN-151 / TEN-192 rulings that still stand.

## Slate and status
- **Pre-match = Today's Matches → Upcoming for the day** (Today or Tomorrow): `matchDayBucket(m)` (by date, member's
  calendar day of the start instant since 2026-10-30 — not the frozen `m.day`; the board's next-day preview under Today is not part of the Trading Report's Today), finished out (`isFinishedMatch`: a match leaves on the first matches.json
  with its final score), sorted on `m.time` — exactly `getFiltered()` with no filters. A match the Live feed shows
  underway is a Live row, not a pre-match row, even before matches.json flags it. **Test:** "Data 2" (rows = the
  board's list in its order; a match flips when the feed shows it; a stale `m.day` does not move it).
- **Live = the Live page's grid:** `live_snapshot.board`, ATP singles underway (`LiveTab.isAtpSingles` /
  `isUnderway`), ordered by start (fixture date + time). Its card = today's unfinished match of the pair, else the most recent. **Interrupted** (`LiveFeed.isInterrupted`) counts as live and reads an amber
  `INT` pill (the 52px column has no room for the word; the row's title says "Interrupted"). Live is disabled on
  Tomorrow. A decided match leaves on the next snapshot (30 s poll).
- **Header:** title "Trading Report"; the sentence "… for the live read." with the reference's "Rows flip to LIVE as
  play starts." as the grey `.sfh__tail`. **Today / Tomorrow** = the day's **pre-match matches** (Today's Matches → Upcoming minus what the Live
  feed already shows in play — founder R2: Today and Live both count matches and never overlap, as in the reference's
  todayPre count). **Live** = In play =
  underway minus interrupted (the rail badge's and the Live header's count; 0 on Tomorrow). **No Window figure** (owner 2026-12-17: the 52 weeks · 24 months switch under it says it).
  **Updated** = `build-info.json` `builtAt` (the deploy run that rebuilt the split files — the generator runs on every
  run) as HH:MM in `stennisfy.tz` (else the browser zone), `—` when the splits index did not load. Never the clock. The index and shards are not committed: a run whose
  generator fails publishes none, so the page gets a 404 and Updated reads `—` — a fresh `builtAt` never sits over
  stale splits. Every fetch has a 15 s ceiling; a failed index is fetched again on the next poll, a failed shard after 2 min.

## Rows
- **Names** = `newsPlayerName(key, feed name)` (the Player Profile / H2H / Live name). **Country** = the index meta
  country through `SfCountryIoc` (3 letters, `—` unknown). **Event** = `sfEventName(raw)` only ("Shanghai Masters"; founder R1: no
  feed round words on line 2, the reference shows tag + event). **Rank** = the card's, else the
  index meta rank. Names wrap rather than truncate (player column 250, not the reference's 180); the ranked view's "v Opponent" wraps too. Only the event line clips.
- **Avatars (founder 2026-10-22, deliberately overrides TEN-421's "no photos"):** the player's photo by player ID (`playerPhotoImg(row.key)`, `player-photos.md`) over the initials (`fhIni`), `--inner`, 1px `--edge-10`, white 700, 32px. No ID or no photo = the initials alone. **Test:** `test-ten421-trading.mjs` Data 4 (mutant: photo gone).
- **Time** = `cardFmtStart` (the card's time, member zone); a live row takes its card's time when the match has today's card (founder R3), else the fixture's Berlin date + time read the same way. Note: the deployed matches.json leaves out matches while they are in play (they return with their final score), so an in-play match usually has no card — no price ("—") and the feed's time.
- **Price** = the player's Today's Matches card: `_mcNowPair(m)` (the card's Now and book ladder), 2 dp, book named as
  the card names it (`MC_BOOK_NAMES` → "Bet105", else `mxBookLabel`: "Pinnacle", "Bet365"). **The column = the card face, exactly (founder R3):** no Now pair → `—`, including a match that has started and whose book has gone quiet (the card face prints `—` there too; its "last price before the off" lives only in the move view). A live row's card = today's unfinished card of the pair, else a card matches.json flags live — never another day's meeting. A live fixture without such a card → `—`. On 10 Oct 2026 every card was Bet105 (odds-card-state: 815 of 815 rows). **Book casing = the site house style**
  (TEN-384: "Pinnacle", "Bet105"; **owner 2026-12-01: "Bet365" with a capital everywhere a member reads it**, which replaces the lowercase "bet365" of TEN-384 and founder card bafab40e. Data keys stay `bet365`.)
- **Tag** = the tier the figures read (picked per surface, see Splits): TOUR (ATP main tour, qualifying included) or CHAL (Challenger, qualifying
  included) — one tag; tiers are never blended.

## Splits — source, count, denominator (all from api-tennis `get_fixtures`, one call per roster player)
Matches counted: `event_type_type` "Atp Singles" → tour, "Challenger Men Singles" → chal (qualifying included, no
event-name filter); status Finished / Retired / Walk Over, with at least one usable box-score row (so walkovers never
count; retirements do, a retirement win is a win). Window: 24 months (same date two years back) or 52 weeks (364
days, its own `tiers52w` buckets, never derived from the 24-month figures), both ending on the build date. Bucket =
the player's tier with more matches **on this match's surface** in the window (the all-surfaces count breaks a tie) ×
**the surface of this match** (never the all-surfaces
bucket); a surfaceless live row takes its surface from the fixture's tournament, else dashes. **n** = matches in that
bucket. "Box score" = `statistics` match period; "pbp" = `pointbypoint` games with tiebreak games and the 7–6
tiebreak summary game dropped; "sets" = `scores`.

| Key | Label | Counts | Out of | Source |
|---|---|---|---|---|
| sh | Holds serve | service games held | service games played | box score |
| spw | Service points won | points won on serve | points served | box score |
| rpw | Return points won | points won on return | return points played | box score |
| bps | Break points saved | break points saved | break points faced | box score |
| bpw | Break points won | break points converted | break-point chances | box score |
| oph | Opponent holds (inverted) | opponent's service games held | opponent's service games | box score |
| htws | Holds to win the set | service games held at 5–0…5–4 or 6–5 up | those service games | pbp |
| htss | Holds to stay in the set | service games held at 0–5…4–5 or 5–6 down | those service games | pbp |
| bofs | Breaks in first return game | matches where the player broke the opponent's first service game | matches with pbp | pbp |
| bfsg | Broken in first service game (inverted) | matches where the player was broken in their own first service game | matches with pbp | pbp |
| gfb | Gets the first break | matches where the player made the match's first break | matches with ≥ 1 break | pbp |
| babb | Loses the break lead (inverted) | sets where the player broke and was broken back later in the set | sets where the player broke | pbp |
| bbk | Broken straight back (inverted) | the player's breaks followed by losing their next service game | breaks with another service game in the set | pbp |
| bbkb | Breaks again | sets where the player broke again after being broken back | sets where the player broke and was broken back | pbp |
| ls1ws2 | Wins set 2 (after losing set 1) | won set 2 | lost set 1, set 2 decided | sets |
| ls1fb | Wins the match (after losing set 1) | won the match | lost set 1, match has a winner | sets |
| ls1b1s2 | Breaks first in set 2 (after losing set 1) | the player made set 2's first break | **every** match with set 1 lost and set 2 played (decided, in the pbp log) | sets + pbp |
| ls1o1s2 | Broken first in set 2 (after losing set 1, inverted) | the opponent made set 2's first break | the same matches | sets + pbp |
| ws1w2 | Wins set 2 (after winning set 1) | won set 2 | won set 1, set 2 decided | sets |
| ws1wm | Wins the match (after winning set 1) | won the match | won set 1, match has a winner | sets |
| ws1b1s2 | Breaks first in set 2 (after winning set 1) | the player made set 2's first break | **every** match with set 1 won and set 2 played (decided, in the pbp log) — founder card bafab40e | sets + pbp |
| wfs | Wins set 1 | won set 1 | set 1 decided | sets |
| ws2 | Won set 2 | won set 2 | set 2 decided | sets |

The design file's BOFS and BFSG read alike; ours differ (BOFS = the player broke the opponent's first service game). Its BABB
("broken straight after breaking") is our bbk; our babb (a break lead lost anywhere later in the set) is labelled
"Break lead lost". Its BBKB ("broke straight back") is not computed; our bbkb is labelled "Re-broke". Its GFB is per
set; ours is per match. Its HTWS is per set; ours per service game served for the set. `ls1bf` and `bfs2aws1` (broke first, over set-2s with a break only) are computed but in no tab. **Founder R1:** Broke /
Broken 1st S2 share one denominator — every lost-set-1 match with set 2 played — so a set 2 with no break counts in
neither and they never add to 100 by construction (Tien, hard: 13/33 · 18/33). No other tab holds a complementary
pair. **Test:** each tooltip is one sentence and no two are alike (`test-trading-colour-directions.js`); "Splits"
checks both columns against the generator's keys, one denominator, and rows where they do not add to 100.

## Tabs, columns, cells
- **Six tabs, named after the moment of the match** (owner 2026-12-17 "Yes, build it"; REPLACES the design file's
  seven bet-named tabs Key Stats · Lay Set Winner · Scalping · Lay Break Up · Set Trading 2–0 · Lay Serve Set/Match ·
  Lay Set & Break, where one stat sat in up to three tabs). `COLUMN_SETS` / `TAB_ORDER`:
  - **Overview:** On serve (Holds serve, Service points won, Break points saved) · On return (Return points won, Break
    points won, Opponent holds).
  - **Match start:** First games of the match (Broken in first service game, Breaks in first return game) · Who
    strikes first (Gets the first break, Wins set 1).
  - **Closing a set:** Serving at the end of a set (Holds to win the set, Holds to stay in the set) · Break points
    (Break points saved, Break points won) · Tiebreak (Wins the tiebreak = `tbw`, tiebreaks won out of tiebreaks
    played, every decided 7-6 set; owner 2026-12-17, the Live page's stat). **The column and its group are drawn only
    once one player of the day carries `tbw` in his stats file** (`WAITS_ON_DATA`): no column of dashes while the
    published files predate the builder. **Test:** "Closing a set: the Tiebreak column appears…".
  - **After a break:** After he breaks (Broken straight back, Loses the break lead) · After being broken back (Breaks
    again).
  - **A set up:** After winning set 1 (Wins set 2, Wins the match, Breaks first in set 2).
  - **A set down:** After losing set 1 (Wins set 2, Wins the match = `ls1fb`, new on the page, Breaks first in set 2,
    Broken first in set 2).
  **Test:** each stat has one tab; only Break points saved and Break points won sit in two (Overview and Closing a
  set). `ws2` (Won set 2, all matches) is in no tab. **No column is highlighted** (`HIGHLIGHT` is empty for every tab:
  the wash marked a bet's key stat). **The stat names are the Live page's** ("Holds to win the set", never "Held to
  win set"), shortened only where the group head says the rest. One grid:
  `52px minmax(250px,1fr) 56px 70px 8px repeat(var(--tr-n, 7), minmax(0,190px))` (owner 2026-12-17: a stat column is 190px at most, so a three-column tab is not stretched; the player column takes the spare width).
- **Biggest gaps** (owner 2026-12-17, the seventh tab, `GAPS_TAB`): one card per match, and in it the three stats
  (`GAPS_PER_MATCH`) where the two players' printed figures differ most, over every stat of the six tabs, biggest
  first. Both players need **20 or more in the count** (`GAPS_MIN_COUNT`, owner 2026-12-17 "raise it to 20": 31% from 5 of 16 led a card) and 10 or more matches; otherwise the card says "Not enough matches
  on this surface to compare these two". Each row: his figure and count · the stat with its group and "N points apart"
  · the other figure and count. **Neutral:** no badge and no colour says who is better (the site rule for two players
  side by side). Surface, Tournament, the window and the search apply; column filters and sorting do not.
  **Test:** `test-ten421-trading.mjs` "Biggest gaps…".
- **Playbooks** (owner 2026-12-17: the bet names back as shortcuts): a menu button at the end of the tab row with six
  entries — Lay the set winner · Scalping · Lay the break up · Set trading 2–0 · Lay the serve · Lay a set and a break
  (`PLAYBOOKS`, the design file's column sets with today's stat names; "Wins set 2" over all matches lives only here).
  Picking one shows its columns, names the button after it and lights no tab; picking a tab returns the button to
  "Playbooks". **A name shown twice in one view takes its condition** (`FULL_LABELS`: "Wins set 2, all matches", "Wins
  set 2 after winning set 1", "Wins set 2 after losing set 1", "Breaks first in set 2 after winning / losing set 1"); a
  name shown once stays short, the group head says the rest. **Test:** "Playbooks…".
- **Overview polish** (owner 2026-12-17): header sentence "What every player in today’s ATP singles usually does,
  situation by situation." + tail "Rows move to In play as play starts."; header stats **Today · In play · Updated**
  (the switch's word, never "Live"). **An upcoming match carries no pill** (PRE is gone: every row of the view would
  say it); LIVE and INT stay. The two unnamed columns have plain heads, **Player** and **Price**, with no arrow and a
  default cursor (they do nothing). **Figures line up down a column:** the badge hangs beside the figure
  (`.tr-fig .tr-badge` absolute), it never pushes it. **Test:** `test-ten421-trading.mjs` "Overview polish…", "Header…".
- **Tab by tab pass** (owner 2026-12-17 "Yes let's go"): (1) `ls1o1s2` reads **"Opponent breaks first in set 2"**, never
  "Broken first in set 2" (it sat beside "Breaks first in set 2"). (2) **Column hovers** (`METRIC_TIPS`) are one short
  plain sentence, 110 characters at most, about "he", with no data-source words ("point-by-point", "box score", "set
  scores", "the player"); "lower is better" stays where it applies. (3) **No "small n" wording:** a count of 5 to 9
  shows the small grey % over "won/total"; the "?" box says "A small grey figure has under 10 in its count and gets no
  badge." (4) **A one-digit figure sits under the two-digit ones** (`.tr-fig .tr-pct` min-width 3ch, right-aligned).
  **Test:** `test-ten421-trading.mjs` "Overview polish…" (second half).
- **Stats surface** (owner 2026-12-17 "Yes, build it but only for 24 months"): a switch "Stats on: Match surface · All
  · Hard · Clay · Grass" beside the window switch, **drawn on 24 months only**. Match surface (the default) = each
  player's own match surface, as before. A pick reads that bucket for every player (`statSurfOf`; All = the shard's
  blended `all` bucket, read only through this pick); the tier tag, Matches, every figure, the field and the badges
  follow. Switching to 52 weeks removes the switch and puts it back on Match surface (52 weeks is too thin per surface:
  on the 4 Nov slate the median player had 13 clay and 6 grass matches). The row filter beside it reads "Matches on any
  surface / Matches on hard …" so the two are not confused. **Test:** `test-ten421-trading.mjs` "Stats surface…".
- **Filters** (owner 2026-12-17): the first switch reads **Upcoming · In play** (the other pages' words; was
  Pre-match · Live). **A filter with one choice is not drawn:** the Surface menu shows only when the day has two or
  more surfaces, the Tournament menu only with two or more events (or while a pick is on). Today · Tomorrow, 52 weeks ·
  24 months and the search stay. **Test:** `test-ten421-trading.mjs` "Columns: six tabs…" and "Data 3: a filter with
  one choice is not drawn…"; mutants in `tools/test-ten421-mutants.js`.
- Cells (keep as built): `—` absent or total 0; total < 5 "won/total" small grey; < 10 % small grey + "won/total ·
  small n"; ≥ 10 % 15/700 **white, with a badge** (below). **Tier (founder R1, the site ±3 rule as on the Live / Profile
heatmap):** gap = the cell's printed % − the column's printed field % (both rounded); |gap| ≤ 3 = within, ≥ 4 better /
worse, flipped on inverted metrics; the badge, the filter-menu counts and the filter all read that one gap. **Badges,
not coloured figures** (owner 2026-12-17, one look with the Live page; REPLACES green / amber / red figures): the figure
is white; within 3 points = no badge; beyond = a badge beside the figure with the gap as it reads ("+8", "−6", true
minus, not flipped), green when better and red when worse, **outlined from 4 points, filled from 10** (`STRONG_PTS`).
A green badge can carry a minus (Opponent holds 72% v field 78% = green "−6"). No amber on a figure. Filter menu words:
Better than the field · Within 3 points · Worse than the field. The
**field average = pooled won / pooled total over every player on the selected day, pre-match AND live** (founder R2:
  after Surface and Tournament; before Upcoming / In play, search and column filters; same window), so a player's colour
  does not change when his match flips to LIVE. Player n < 10 dims to grey **and is untiered** (founder R2: the filter-menu counts equal the cell colours, column by column — counted over the rows on screen after the search box, before the column filters). A cell under 10 is untiered and never
  passes an active filter. The footnote says all of this in one paragraph; no placeholder wording.
- Behaviour (keep as built): column click = best first → worst first → match pairs; tab switch resets the sort;
  filters held per tab per column; Escape / document click close menus; day switch resets Surface and sort; search =
  case-insensitive substring before sorting. The Tournament drop-down lists the slate's events (canonical names)
  after "All tournaments" and filters the rows (and the field).

- **Owner 2026-12-01 (design pass in chat, each approved from a Before / After picture; newer than the lines above they
  touch):**
  - The match-count head reads **"Matches"** (was "n") and its column is **70px** (was 36): one grid
    `52px minmax(250px,1fr) 56px 70px 8px repeat(var(--tr-n, 7), minmax(0,190px))` (owner 2026-12-17: a stat column is 190px at most, so a three-column tab is not stretched; the player column takes the spare width).
  - **The explanation is a "?" at the right end of the control bar** (`.tr-q`, `data-a="help"`, state `S.help`): a click
    opens "How to read this" (`.tr-qbox`, 380px, one sentence per line); a document click or Escape closes it, and the page
    never repaints while it is open. **There is no paragraph under the rows any more** (`.tr-foot` is gone; replaces "The
    footnote says all of this in one paragraph"). The words are the old footnote's, unchanged, plus one line: "TOUR or
    CHAL beside the ranking says which matches the figures come from: ATP tour matches or Challenger matches, qualifying
    included."
  - **A player with no country code shows nothing in front of his name** (was a grey dash).
  **Test:** `test-ten421-trading.mjs` "Data 1 + copy" (the box's sentences, no `.tr-foot`) and the row check (no `tr-cc`
  span without a code); `tools/test-trading-colour-directions.js` (the 70px grid).

## Display (night)
- Cards (control bar, table head, rows, empty state) = `--card` + `--top-light`, no outline, radius 16. Dividers:
  `--edge-6` between matches, white 3% between the two players of a match.
- Segmented controls (Upcoming / In play, Today / Tomorrow, 52 weeks / 24 months — the reference's order, 24 months the
  default — the seven tabs) = darker track
  (`--inner`, padding 3, radius 10; selected `--selected` + 1px `--edge-16`, white 700; idle grey 600; disabled grey
  at 45%, no edge). Drop-downs = site filter menu (`--card` + `--edge-10`, radius 10, padding 4, `--shadow-menu`,
  rows 12.5 with `--inner` hover, selected `--selected` + white ✓, max-height 252), small chevron; Surface is text only.
  Search = `--inner`, no edge, radius 9, `--edge-16` on focus, no ring.
- Head (owner 2026-12-17: **normal case**, no capitals rule): group names Hanken 12/700 soft over a 6% rule; column labels Hanken 11.5/600 grey, the sorted label + arrow
  white; "field N%" mono 10 grey centred; funnel white when its filter is on; no column is highlighted (owner 2026-12-17).
- Status pill (override): LIVE = mono 9/700 caps white on `--selected`; no pill on an upcoming match; INT = amber on
  `--inner`; radius 5, no edge. Tour tag = `--inner`, radius 4, mono 8.5/700 caps grey, no edge.
- **Colour:** figures white; badges green / red (the filter dots the same, the middle dot grey); odds, n,
  names, time white; sub-lines grey; "Clear" = `--link`, underline on hover; names white, underline on hover (they
  open the profile). No blue fills, rings or outlines; no surface colours; amber only on INT. **Test:**
  "Colour".

## Pro gating
Trading Report is Pro-locked in the rail (`sfPlanLocks`), but navigation is not gated (`app-shell.md`): a Free user who
opens it from the rail or a link sees the full page. The reference shows no Free teaser, so there is none.
