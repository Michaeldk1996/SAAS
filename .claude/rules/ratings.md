# Ratings board — Database v3 (export 2026-11-18; v2 founder 2026-11-16, "follow the design")

Applies to the Database tab's Ratings view (`renderRatings`, `db2RatOverview`, `db2RatBoard`, `db2RatCompare` in
`bsp-consult-dashboard.html`). Design = `design_handoff_database_v2/reference/Database.dc.html` L254-403. **Test:**
`test-database-v2.mjs` "ratings".

## The board and the compare card (founder 2026-11-16)
- **One period at a time: Last 52 weeks first and the default, then Career** (replaces TEN-262 #1's Career-first control
  and the compare panel's Last 52 + Career + Δ columns). **Elo = this week's rating on both periods** (founder 2026-11-19,
  "rating that are every week updated, we have those ratings, they should be there"; replaces TEN-262 ruling 1 and the
  2026-11-17 dash): the weekly Elo list is a current rating, so Last 52 weeks and Career print the same figure, the Elo
  board lists its rows on both. **Test:** `test-ten262.mjs` "eloDash" (mutant: the Last 52 gate back).
- **Elo switch: Elo · Elo (games won)** (owner 13 Dec 2026), on the board head of Overview and Elo, right of the board
  pills, same pill look. "Elo" (default) is the weekly Tennis Abstract list. "Elo (games won)" is our own rating
  (`elo-games.json`, `tools/build-games-elo.mjs`, built in the daily styles refresh from TML to early 2024, then our own `boxscore-archive/` — every ATP and
  Challenger match from 1 Mar 2024 — then the season results cache):
  each update is scaled by the winner's share of games, shown on the weekly list's scale. Listed = 20 matches in all
  and 10 in the last 52 weeks. The games share is divided by its average (0.625), so an ordinary win moves the rating
  like a normal Elo. A break of 90+ days costs 50 points, 100 after a year (half the measured size: at full size the rating predicted
  worse, at half the same as with none), charged once: while the player is away, and
  from the first match back (sized on our own
  history; from June 2024 only). Both owner 13 Dec 2026, after Draper and Dimitrov sat far too high. The line under the board title
  reads "Elo (games won), results to <date>"; the "?" says Challenger matches count from March 2024 only. A missing file = dashes. The switch
  moves the board and the compare card only; no other page and **not the model** reads this rating. Tested 13 Dec 2026 on
  6,517 matches: it predicts no better than the weekly Elo; kept as a view, retest end of January 2027.
  **Test:** `tools/test-games-elo.mjs`.
- **Boards: Overview · Elo · Serve · Return · Under pressure** — the Mental Edge board, its view pills, the 200-point
  ranking minimum and its count line are gone with it (the design has none).
- The board lists the whole gated field while players are compared. **Locked design 2026-11-26** (replaces the 2026-11-18
  Field median strip and the white 700 sorted column): heads Hanken 11.5/600 grey, never caps, two lines bottom-aligned on a
  6% hairline — label + sort mark (dim "↕" `--db2-dim`, white "↓" / "↑" on the sorted head, a second click flips) over a
  lifted chip with that column's field median (`--db2-layer` + 10% edge, r6, mono 11.5/500); "Field median" under Player,
  the median n chip under n; **no Field median row, no bold column**: every figure mono 13/500 `--db2-ink`, centred under
  its head (meaning colours stay); places 1-3 white 700. Overview grid `28px 28px minmax(160px,2.4fr) 40px
  repeat(3,minmax(80px,1fr)) minmax(112px,1.2fr)`, min 684px, its four sortable heads 11px left pad; rows 52px on a 6%
  hairline, hover `--db2-hover`, 30px avatars, names 14/700, rank mono 12.5. **Test:** `test-database-v2.mjs`
  "ratingsLocked" (+ mutants). The "+" in the first track picks a player (blue + 3px halo,
  rotates to × in .22s; hover edge 45% white; "Four players maximum"); **a picked row is lifted grey** (`--db2-layer` + 14%
  inset ring), never a blue wash. The compare card carries **no remove buttons in its heads** (the filter chips and the
  row button remove; "Clear all" stays); the pair's difference chip is the band chip (`--db2-layer` + 14% ring, radius 9,
  mono 11/700).
- Compare card above the board: exactly two players = face to face (tally "a – b ratings ahead", one row per rating, a
  4px line leaning to the better player with the difference on a chip, "Level" on a tie); one, three or four = columns,
  the row's best white 800, every other cell its gap in red ("−n"). Rows, always seven: Elo · Elo · hard · Elo · clay ·
  Elo · grass · Serve rating · Return rating · Under pressure.
- The design's own colours (`--db2-*`); the ruled footnote words live in the board's "?" hover.
- **Owner 2026-12-01 (approved from a Before / After picture; newer than the locked grid's 40px "n" column):** the match-count
  head reads **"Matches"** (was "n") on all five boards and its column is **60px** (Overview grid `28px 28px
  minmax(160px,2.4fr) 60px repeat(3,minmax(80px,1fr)) minmax(112px,1.2fr)`, min 704px; the other boards' grid likewise).
  The "?" text says "Matches is the number of matches behind the serve rating." **Test:** `test-database-v2.mjs`
  "ratingsLocked" pins the 60px grid.
- **Owner 2026-12-12 ("refine, polish and clean the ratings ui"; the locked layout is kept):** the store's rank 9999 means
  "no ranking" and is read as none when the list loads (no "#9999" chip on the board, the compare card or the search
  list); the board's scope line is "259 players · Last 52 weeks · all surfaces" (the constant "· all players" is gone).
  **A board lists 50 players, then "Show 50 more players"** (owner "Agree", same day; the page was ~14,000px tall): the
  button is the line box's `.db3-more`, shows the rest when fewer than 50 are left, and a board switch starts at 50
  again. The sort, the places and the Field median chips still run over the whole gated field.
  **Test:** `tools/test-db-season-labels.mjs`.

## ATP matches only, calendar 52 weeks, breaks from games (owner 15 Dec 2026)
- **Boards list players with 10+ ATP matches at the slice; Challenger matches do not count** ("we can't have Kicker the
  same way as Sinner": N. Kicker, 2 ATP + 59 Challenger matches, sat 5th on Return). `ratAtpOk` gates every board, the
  Overview and the Mental Edge extras. Supersedes "tour plus Challenger" in `ratPool`. **Test:** `test-ten262.mjs` "atpOnly".
- **Last 52 weeks = the 364 days before the build** (`LAST52_CUTOFF` in `surface-ratings.js`), as on the ATP site. It was
  counted back from each player's own last match, so Andrej Martin (no ATP match this year) still had 17 "last 52 weeks" matches.
- **Breaks come from the games row** ("Service games won": total − won), not from break points faced − saved. api-tennis
  leaves out the "Break Points Saved" row in ~18% of 2026 ATP player-matches, and those games counted as held: Moutet's
  return games won read 16.3% against the ATP's 23.2%, every hold % read ~2.5 points high. **Test:**
  `tools/test-breaks-from-games.js`.

## Vs pk as the export draws it (founder 2026-11-16, "follow export"; replaces the 2026-09-23 no-colour ruling)
- **Test:** on the Elo board every `Vs pk` cell (current overall Elo − peak) is signed mono 13px, weight 500 like every figure (locked design 2026-11-26; was 700), muted
  (`--db2-muted`) at −60 or better and red (`--db2-red`) below (`DB2_VSPK_RED = -60`); a red cell keeps its red when its
  column is sorted. `test-database-v2.mjs` "constants" (mutant: uncoloured). The 23 Sep measurement (173 of 216 rows below
  −60 on real peaks) stands as context: most of the board reads red.

## Fewer than 10 matches hides the WHOLE player (founder ruling, 2026-09-23)

**The rule.** On every Ratings leaderboard, a player who does not clear
`RAT_GATE` (10) matches at the current slice is **excluded from the board
entirely** — no row, no greyed figure, no partial cell.

**The test someone can apply.** Give `ratBoardPool` a player whose slice carries 9
matches and assert the returned pool does not contain them; the rendered grid must
paint no row for that name. Locked by `test-ten254-rulings-3-4.mjs`.

**This SUPERSEDES the bundle.** STENNISFY-DESIGN-INSTRUCTIONS §5 "Data rules —
non-negotiable" specifies a **per-cell** treatment with a middle band:

> | n | Show |
> | ≥ 10 | percentage at full size, `--text` |
> | 5–9 | percentage greyed `--text-label`, smaller, with a "small sample" note |
> | < 5 | no percentage — W–L only, plus "too few matches for a rate" |
> | 0 | an em dash `—` and "no matches on record" |

**On the Ratings board the 5–9 band is overturned and must NOT be built.** A
player under 10 is hidden, not greyed. §5's table still governs other surfaces —
this ruling is scoped to the Ratings board.

**Related, and still in force:** founder gate `94aed7f5` (2026-09-20) answered
`keep_10` and **declined** gating the board on the store's own `reliable` flag.
`RAT_GATE` stays 10 and `ratBoardPool` must not consult `reliable`. Locked by
`tools/test-ratings-rulings.js`. The accepted cost is that thin-sample players
reach the top of the Mental Edge board; the per-row pressure-point count is what
discloses it.

---

## Retired players leave the board (founder ruling TEN-254 #4, built TEN-260)

**The rule.** Every name in `retired-players.json` → `retired[]` is absent from every
Ratings board (Overview, all five leaderboards, the compare picker and panel), and every
count and denominator on the tab drops with it. `_candidates_for_review` is NOT read.
Lines excludes them from its FIELD too (TEN-262 #6, see `lines.md`). Profiles, H2H and the
Lines player picker still show the player.

**Adding a player** is one entry in `retired[]`, `name` exactly as in
`surface-ratings.json`, with its source. `retiredOn` is null unless a final-match date is
confirmed. 11 entries as of TEN-262 (2026-09-23): the four TEN-254 ones plus Monfils,
Wawrinka, Lestienne, Balleret, Bautista-Agut, Carreno-Busta and Basilashvili, each
"founder-confirmed 2026-09-23". N. Kyrgios stays ACTIVE (injured, not retired).

**The test.** Paint any board with the file loaded: no retired name appears, and the
Overview count is exactly (unfiltered count − retired players who were in it). If the
file fails to load, the board says (in `--text-soft`; amber is Model + Trading Report only, TEN-376) "Retired players could not be
excluded just now, so this board may include them." — never a silent fallback to the full roster.
**Footnote copy (founder TEN-399 fix 4 + R2 item 2, 2026-10-08):** under the Overview table, after the caps slice label,
exactly three short lines: "n is the serve-stat match count." · "Elo is a weekly snapshot from an external list: Last 52 is a
dash, Career is today’s rating." · "Retired players are excluded." No file name, no list of names, no "N of M stored
players". The card subtitle is two lines with no discount factor ("Elo comes from an external weekly list. Serve, return
and under-pressure are built from our ATP match archive, with Challenger matches added for players thin at tour level.
Higher is better in every column."). The compare panel's Career figures are `--text`, weight 400 (R2 item 3); Δ is
sign-coloured. Locked by `test-ten399-fixes.mjs` (ratingsCopy, careerWhite). Locked by `test-ten260-ratings.mjs`; the list itself (every name on the store, every entry sourced, the seven
TEN-262 names present, Kyrgios absent) by `test-ten262.mjs`.

- Team events out (owner 15 Dec 2026): Davis Cup, United Cup, ATP Cup, Laver Cup and Hopman Cup are not counted in Serve / Return / Under pressure, in TML rows (level 'D' or by name) and the api-tennis fill alike (`isTeamEvent` in surface-ratings-tour-apitennis.js). This follows the ATP's own stats: Lehecka's 2026 ATP figures (748 service games) leave out his 5 Davis Cup matches, which his ATP win-loss does count. With qualifying and team events out, our 2026 service and return game counts equal the ATP's exactly for Sinner, Lehecka, Hijikata, Bellucci, Moutet and Cilic.
- **Return rating is 3 parts (owner 15 Dec 2026):** 1st serve return points won % + 2nd serve return points won % + return games won %. Break points converted is out of it everywhere (house-ratings.js, surface-ratings.js, dna-apitennis-ratings.js); it is still emitted as `bpConvPct` and shown in Under pressure.
- **Board minimum = the ATP's (owner 15 Dec 2026, "use the same rules as the ATP"):** on All surfaces a board lists a player only with `RAT_ATP_MIN` (24) ATP matches, the fewest anyone on the ATP's own Serve/Return lists has. A single surface keeps `RAT_GATE` (10). The ATP's exact rule is unpublished.
- **Deciding set = last set at level sets (owner 15 Dec 2026):** 1-1 in best-of-3, 2-2 in best-of-5. A best-of-5 won 3-0 has 3 sets but is not a deciding set (it was counted as one in the api-tennis fill, which put Sinner's Under pressure 37 points above the ATP's).
- **Elo on Database → Ratings = the mix (owner 15 Dec 2026):** Tennis Abstract's weekly list, moved after every match since (`elo-mix.json`, `buildEloMix` in tools/build-games-elo.mjs, built in the daily playing-styles job). The board falls back to `elo-ratings.json` when the mix is missing or built on an older list. The match model still reads `elo-ratings.json`.
