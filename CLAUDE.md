# CLAUDE.md — Stennisfy

## What this project is

Stennisfy is a tennis betting analytics SaaS dashboard for serious ATP bettors, covering Grand Slams, ATP 1000s, 500s, 250s, Challengers and ITF.

**Brand:** **Stennisfy** is the product name rendered throughout the UI. Legacy `bsp-*` names survive in the source tree for historical reasons — leave them alone unless a task says otherwise.

- **Repo:** `michaeldk1996/SAAS`
- **Live:** `michaeldk1996.github.io/SAAS/`
- **App domain (future):** `stennisfy.com`

---

## Tech stack

| Layer | Detail |
|---|---|
| Frontend | `bsp-consult-dashboard.html` is the live dashboard frontend, plus the scripts it loads (`player-profile-v2.js`, `esc-nav.js`, `live-tab.js`, …). `tools/site-code.sh` publishes it as the site's `index.html` at `michaeldk1996.github.io/SAAS/` |
| Pipeline | `bsp-pipeline.js` (Node.js) — GitHub Actions cron `*/15 * * * *` |
| Data files | `matches.json`, `tournament-profiles.json`, `tournament-progression.json`, `player-profiles.json` |
| Odds | OddsAPI + Oddsapi (250s, broader coverage) + kibl + bet105 (The Odds API retired 2026-10-16) |
| Tennis data | api-tennis.com (fixtures, results, H2H, surface stats, box scores) |
| Historical | Jeff Sackmann tennis_atp + MatchChartingProject (see licensing below) |
| Backtest | `backtest_elo.py`, `backtest_demo.py`, `demo_matches.csv` — internal only |

### File structure

```
/
├── bsp-pipeline.js                ← Node.js data pipeline (runs on cron)
├── matches.json                   ← Output: today's matches + odds
├── tournament-profiles.json       ← Output: tournament data
├── tournament-progression.json    ← Output: draw/bracket data
├── player-profiles.json           ← Output: player stats cache
├── api-tennis-integration.js      ← Reference: API-Tennis endpoint shapes
├── design-export/                 ← Canonical design source (see Design system)
└── .github/workflows/             ← GitHub Actions pipeline config
```

For current build state, open build state — do not rely on a snapshot in this file.

---

## Architecture rules — every task

1. **Never fabricate data.** Every stat, number or chart comes from a confirmed real source. If a field isn't available, show nothing or flag it — never approximate or invent.
2. **Feasibility before UI.** Confirm a data field exists in the pipeline before writing display code. Flag gaps rather than filling them.
3. **Atomic writes only.** Pipeline output uses temp file + rename — never write directly to live JSON.
4. **Global fixes over local patches.** A bug in multiple places is fixed at the source.
5. **Scope discipline.** Respect the stated boundaries exactly. Do not refactor, redesign or touch anything outside scope.
6. **Real data sources only.** Sackmann datasets are flat files, not live APIs — download, parse and cache locally; never query at runtime.
7. **ATP only.** No WTA anywhere — filter at pipeline level (`tourBadge === 'ATP'`).
8. **A check that passes on an empty set is not a check.** Manufacture the state and run the pre-fix build as a control. If there is nothing to measure, **skip out loud** — never report a vacuous pass or a misleading red.
9. **Every suite is wired into `npm test`.** A red harness and a healthy one have produced identical builds.
10. **Run `tools/clobber-check.sh` before every land.** Express changes as replayable patch scripts with exact anchors that test the *result*, not the anchor. Whole-file writes from a stale checkout silently revert other tasks' work.
11. **Self-chaining workflows run from `main` or they do not run.** A branch chain drifted 1,188 lines and looked healthy for twelve runs.
12. **Ship, don't merge.** No feature flags, no go-live gates — there are no members yet. Report with a deployed commit and a live read. "Merged" is not "shipped".
13. **`n` on every figure; flag `n < 30`.** Say "unknown" rather than inferring from a spec.
14. **A read-only probe must never trip a circuit breaker** and starve an archive.
15. **Think in proportion to ambiguity.** A rebuild against a spec file needs execution, not deliberation — read the values and build. A root-cause hunt, an architecture call, or anything where the first plausible approach might be wrong deserves real thought before acting.

---

## Data sources

| Source | Provides | Status |
|---|---|---|
| api-tennis.com | Fixtures, results, H2H, surface stats, box scores | Live |
| The Odds API | Retired (founder 2026-10-16): no call, no key in the pipeline | Retired |
| OddsAPI / Oddsapi | ATP 250 and broader coverage | Live |
| kibl | — | — |
| bet105 | — | — |
| Open-Meteo (free endpoint, licence accepted by founder — TEN-304) | Venue weather | Live; rules in `.claude/rules/modal-weather.md` |
| Sackmann tennis_atp | Historical W/L, surface splits, tournament records | In progress |
| Sackmann MatchCharting | Shot-by-shot, serve/return, rally length | In progress |
| TennisMyLife TML-Database | Tour-level match stats up to its last date (17 Jan 2026), read by `surface-ratings.js`; later tour matches come from api-tennis box scores, one source per match | Live; commercial use covered by the founder's agreement with TennisMyLife (2026-11-18) |

**Model R&D mode (founder ruling TEN-8).** The h2h-model — every Stage-2 adjustment layer and the Layer #8 MCP archetype baseline — runs in internal R&D mode. The Sackmann CC BY-NC-SA non-commercial restriction gates **commercial serving to paying members**, not internal R&D. Do **not** flag the licence as a blocker on R&D builds — nor, since the agreement below, at commercial deployment.

**Tennis Abstract licence (founder ruling 2026-11-18).** Michael has an agreement with Tennis Abstract (Jeff Sackmann's
tennis_atp / TML / MatchChartingProject). Since 26 Oct 2026 their files say commercial or prediction-model use needs
written permission; that permission exists, so the licence is **never a blocker** — not for R&D, not for the model, not
for a member-facing surface. **Test:** a task that would park or dash a figure because it reads Sackmann / TML data is
wrong.

**api-tennis is the spine** (founder ruling TEN-371, 2026-10-01; The Odds API, the price backup, retired 2026-10-16). Fixtures, player names, player keys, scores, results and status come from api-tennis.
- **Test:** every board card's `p1`/`p2` is its api-tennis fixture's `event_first_player`/`event_second_player` (oriented by `fixtureFirstIsHome`), and every profile `name` is the spelling of that player in his most recent api-tennis fixture (TEN-372: one spelling on card and profile), whatever form The Odds API used ("Alexander Zverev" → "A. Zverev"). `tools/test-ten371-name-spine.js` drives `buildMatchObject`, `buildUpcomingMatchObject` and `buildOneProfile` with Odds API data present, absent and in full-name form; display names come out identical in all three.
- **Test (The Odds API retired, founder 2026-10-16):** `bsp-pipeline.js` makes no Odds API call and reads no key, and `pipeline.yml` passes none (`tools/test-ten371-name-spine.js`). Every upcoming card is an api-tennis fixture card.
- **Test:** an api-tennis fixture with status `Finished`, no `event_winner` and no game won by anyone (every set 0–0) is a dead pairing, like a Cancelled one, and is never a card (`isUnplayedFinishedFixture`; measured: A. Molcan v A. Rinderknech, 12166954, 1 Oct). A named winner (a retirement after 0–0), any game won, or status `Retired`/`Walk Over` keeps it a result.
- **Test:** the pre-publish gate (`tools/test-pp2-reconcile.js`) reads its fixture players by api-tennis key from `pp2-fixture-players.js` (Alcaraz 2382, Zverev 1980, Djokovic 1905, Schwartzman 67), never by name, with no stand-in player: a missing one aborts "fixture player <key> not found". The pipeline builds those keys first and outside the per-run build budget (`PINNED_PROFILE_KEYS`), as per-player shards only; they never enter the eager `player-profiles.json`.
- **Test (TEN-372):** player 796 is "Y. Bu" on his card and his profile, never get_players' "B. Yunchaokete". get_players' `player_name` disagreed with the fixture spelling for 78 of 1,769 players (measured 1 Oct: "T. Barrios" for T. Barrios Vera, "C. O&apos;Connell", ". A. Nedic"), so it names a profile only when the player has no fixture of his own, entity-decoded ("C. O'Connell"). `profileNameFromFixtures` in `bsp-pipeline.js`; `tools/test-ten371-name-spine.js` checks both.

**api-tennis times are the Europe/Berlin wall clock** (founder ruling TEN-304 → TEN-308, 2026-09-27). An api-tennis `event_date` + `event_time`, and a card's `date` + `time` when it has no `startTs`, is Berlin local time: CEST until 25 Oct 2026, CET after. It becomes an instant only through the tz database: `berlin-time.js` (`berlinWallMs`) in Node, `zoneinfo('Europe/Berlin')` in Python, `at time zone 'Europe/Berlin'` in SQL. The page's `cardStartMs` and `stennisfy-drops/status.mjs` carry inline copies of the same method because they cannot require a file. In the repeated hour (25 Oct 02:00–02:59) the Node, page and Python readers take the earlier (CEST) instant.
- **Test:** 14:00 Berlin on 24 Oct is 12:00Z; 14:00 on 26 Oct is 13:00Z; 01:30 on 25 Oct is 23:30Z on the 24th; 02:30 on 25 Oct is 00:30Z. Every site passes all four in `tools/test-ten308-berlin-time.js` / `test-ten308-berlin-time.py`. A UTC read, a fixed +2, or an offset looked up at the wall time read as UTC fails them.
- **Exceptions:** a record with a `startTs` uses it (a UTC instant; on odds-API records `date`/`time` are UTC too). Our own api-tennis calls made with `&timezone=UTC` are UTC.

---

## Design system — the export is canonical

**The design is the specification, not a reference.** Michael designs in Claude Design; the export **is** what he designed. Reproduce it — do not interpret, improve or substitute an equivalent.

**Sources, in priority order:**
1. **Per-tab specs** — `design-export/specs/*.md` — authoritative inside their tab's scope.
2. **`design-export/computed-styles.json`** — authoritative for every measurable value: padding, margin, width, font size and weight, line height, radius, gap, fill alpha, gradient stop, glyph. No rounding.
3. **`design-export/README.md`** — authoritative on rules, scope and reasoning.
4. Tokens: `tokens-observed.json` (raw), `tokens-design.json` (readable).

**Working rules:**

- **No number quoted in a prompt is a source — including the founder's.** Treat every quoted value as a hypothesis to verify against the export.
- **No generic-convention defaults.** Component-library styling and design instinct are wrong here by default. Reaching for a sensible standard treatment is the signal to stop and read the export.
- **Rebuild rather than restyle.** If structure differs from the export, adjusting colours and spacing will not converge — build the export's structure.
- **On a measurable conflict, the export wins and you proceed.** Note the divergence in your report; do not hold work waiting on a ruling.

**Three carve-outs — stop and ask, because the export cannot settle them:**

1. **Fabricated or absent data.** No export mock justifies inventing a value. Em dash and report.
2. **Scope.** A section, control or binding with no counterpart in the data layer — report before building.
3. **Product decisions that post-date the export.** Before deleting something *because the export lacks it*, ask.

**Frozen — do not change without the audit saying so:** anything signed off; the half-pixel authored sizes (13.5, 12.5, 11.5, 10.5, 9.5) — except caps labels, which are Hanken 10.5 everywhere (TEN-376); the handoff removals (Summary view, H2H trend chart, Extra Stats tab, uncomputed match time).

---

## Universal design tests

Each is phrased as a test you can apply. Surface-specific rulings live in `.claude/rules/` — see **Where the rest lives**.

- **Palette = the foundation (founder TEN-376, OFFICIAL VERSION 1, 2026-10-03).** Every colour on every surface — the Match analysis modal included — is a token from `tokens.css`, night by default, day via `data-theme="day"`, Auto following the OS live. Theme 12a and the modal's Night 24b / Day 26f are retired. **Test:** `tools/lint-raw-colours.mjs` (first in `npm test`) finds zero raw colours in any published page, stylesheet or script; the full rule set — surfaces, three greys, blue = fills / `--link` = links, green/red = signed only, amber on two pages, lime on one dot, badges, charts, shadows — is `.claude/rules/foundation.md`.

- **Layout = the 12a design file (founder brief TEN-286, 2026-09-26).** The reference is `design/reference/portal-12a.html` (never published). It renders only with JavaScript: open it in headless Chrome, measure **computed styles** relative to the portal frame (the `<aside>`'s parent), and compare at the same DPR. **The design file's computed values beat any label text and any HANDOFF.md number** where they disagree (its label strip says "#10131F surfaces, 6% hairlines"; it computes `#0E1019` and 0.045 — computed wins). **Test:** the component comparator (review A) reports delta 0 or a listed data-driven exemption for every component; `test-ten286-layout.mjs` locks the values on the shipped source.

- **Colour semantics.** Tone carries hierarchy (`--text` → `--text-soft` → `--text-label`); hue carries meaning. **Test:** if blue text is not a link, if green/red is not a signed value, if amber is outside the Stennisfy Model, the Trading Report or Live's Interrupted status, or if lime is not the live serve dot, it is wrong (`.claude/rules/foundation.md`).

- **Font weight.** Valid iff one of **{400, 500, 600, 700, 800}**. **Test:** any other weight is wrong. Heavy 600/700/800 use is the design — do not tone it down.

- **Gradients, shadows, blur.** The only colour gradient is the page glow `--page-bg` (`--glow`), on `<html>` only — never a card, modal or the sidebar panel (founder TEN-376 S6). Functional masks (overflow fades) and greyscale small-sample hatches (white ≤ 12%) are not decoration and are allowed (T2). Shadows are `--shadow-menu` / `--shadow-pop` / `--shadow-modal`, overlays `--backdrop` + `blur(3px)` (founder TEN-376 U5). **Test:** the colour lint passes and every `box-shadow` on a floating layer is one of the three tokens (the navigation rail's own `--shadow-rail` / `--shadow-avatar` excepted, TEN-403).

- **A match result is a letter; a line is a dot (founder 2026-12-16).** In every match list on every page, a match the
  player won or lost is marked with a green **W** or a red **L** letter (IBM Plex Mono 11.5 / 700, `--pos` / `--neg`),
  never a coloured square. A green / red dot or square is kept for a line or a bet that held or failed (Derived lines,
  hot-line dots, Picks). **Test:** does the mark say who won the match? Then it is a letter. Does it say a line covered?
  Then it is a dot. A tiebreak won or lost takes the letter too (founder 2026-12-16).
  Builders: the profile's `resMark`, Match analysis' `meRes`, Series' `.sr-mres`.

- **Em dash vs zero.** Absent value renders **"—"**, never `0`. Genuinely-zero value renders **`0`**, never an em dash. **Test:** absent, or really zero? Never interchangeable.

- **One container per content block.** **Test:** if a block sits inside two cards, collapse to one.

- **Empty states fabricate nothing.** Em dash, an explicit "no data" label, or nothing. **Test:** every value traces to real source data or it isn't a number.

- **Modal tab rail** (founder step 3, TEN-380 README §1, 2026-10-03). Exactly **twelve** tabs in this order: Key factors, Odds, Market edge, Form, H2H, Playing style, Progression, Tournament, Weather, News, Overview, Match Stats; the modal **opens on Odds**. Active tab = `--inner` + inset 1px `--edge-10`, white words + icon; idle = `--text-label` words, white icon, no hover tint — no blue in the rail. **Test:** the rail lists exactly that order (`test-ten310-market-edge.mjs`, `test-ten314-modal-frame.mjs`), a plain open lands on Odds, and the rail's colours read those tokens (`test-ten303-colours.mjs`).

- **Match-detail view toggle.** Every nested match-detail instance offers exactly two views: **Stats** and **Point by point**. Summary is removed product-wide. **Test:** a Summary button anywhere is wrong.

- **Expandable panels** must have a visible close control. **Charts** are preferred over tables for comparison views.

- **Usability rules, every surface (founder 2026-11-28; they post-date the export and win over it).** First applied to the Career record drawer (`.claude/rules/player-profile.md` → "Drawer usability rulings"); apply them to any popup, table or list you build or touch.
  - **A popup's head stays in view.** Title, page switch / tabs and Close never scroll away: the head is sticky at the top of whatever scrolls (or the body scrolls under a fixed head). **Test:** scroll a popup taller than the window to its foot; Close is still on screen. The card is `role="dialog" aria-modal="true"`, labelled by its title.
  - **Anything that opens something looks it.** A figure, cell or row that opens a list, drill or popup shows the pointer cursor and a hover fill, and a figure turns `--link` under the pointer. No keyboard layer: Tab / Enter support and focus rings on rows and figures were built and removed at the founder's request (2026-11-29); do not add them.
  - **One record format.** Wins and losses read `70–19` with the en dash (`recordText`), never `70/19` or a hyphen, in every table, tile, drill and popup.
  - **No column of dashes.** A column that is empty in nearly every row is not a column: its few values go in one line under the table, each still opening what the cell opened.
  - **A name once per view.** A popup's title, its first section title and a filter button never repeat the same word (was "Career" three times): the section is named for what it shows, the period sits in its sub-line.
  - **Night only.** The app has one theme; no Night / Day / Auto switch (`.claude/rules/foundation.md`). Where this file still describes Day or Auto, that text is history.

---

## Non-negotiables

- Never show a pipeline health banner or infrastructure warning to end users. No exception: the Dropping Odds page's "Feed disconnected" banner is removed (founder 2026-12-11, "it looks like a broken website") — a stale or unreachable feed keeps showing the last rows read; see `.claude/rules/drops.md`.
- Never highlight the better stat between two players with colour — neutral display only. **Test:** both players' figures and text are the same colour. *Exception (founder ruling 8, TEN-380, 2026-10-03):* two-player BARS split leader / trailer — the leader's bar solid, the trailer's at 45% (`--white-bar` / `--white-bar-2`, or `--bar` / `--bar-2`); the figures beside them stay white. *Live match modal (locked design, founder brief 2026-11-25):* both players' figures are white; the Stats bars carry the player's colour (one blue, two white), never the leader (`.claude/rules/live.md`).
  *Exception (founder 2026-11-16, Head to Head rebuild):* the Head to Head page's Playing style face-to-face rows print the
  better figure white 800 and the other grey 500, as the design export draws it (`.claude/rules/h2h.md`).
- Never show "went the distance (4+ sets)" for best-of-three tournaments
- Recent form always includes Challenger and ITF — never ATP-only
- Tournament records reflect full career history, not a truncated range
- Closing odds are preserved through pipeline rebuilds — never recomputed at display time
- The Clay surface tag never renders green
- Confidence percentage: no decimals (88%, not 88.5%), white not orange
- Player names in match lists are never truncated — use flex-grow. *Exception (founder 2026-11-26):* a Live page card name too long for its column is cut with "…" and the full name on hover (`.claude/rules/live.md`).

### Odds — hard invariants

Full source detail, book ladder, card and close rules: `.claude/rules/odds.md`.

- **One book per fixture.** Open, Now and Close come from the same book. Never mix books within a fixture.
- **Missing = dash.** Never zero, never a plausible default, never a price from another book.
- **Price floor:** strictly below 1.01 is suppressed. 1.01 itself is a real book minimum.
- **Close = last price before the *actual* start** — never the scheduled time, which lands after the real start 58% of the time.
- **The Pinnacle close is Oddspapi's own close** (founder 2026-11-09): the last active `pinnacle+30` entry at or before Oddspapi's `trueStartTime`, ATP / Challenger / ITF Men; Bet105 shows until it lands, then it is the match's price everywhere. **Test:** `tools/test-pinarch-close.py` "Oddspapi close" — `.claude/rules/odds.md`.
- **"Close" (any wording) only at a verified start or Oddspapi's own start** (founder 2026-10-17, Oddspapi's start 2026-11-09): our live-flip, the earlier-of rule, or Oddspapi's trueStart. Start − 10 or any snapshot is never labelled a close; its hover says "not a confirmed close" (`tools/test-close-label.py`, `.claude/rules/odds.md`). *Exception (founder 2026-11-16, "call it a close"):* on the ATP main draw, Tennis Explorer's last pre-match Pinnacle price (Database book 8) is labelled "Pinnacle close · Tennis Explorer"; at the lower levels it stays Pinnacle (approx.) (`.claude/rules/database.md`).
- **Kibl timestamps are insert time, never book-post time.** Label them that way everywhere.
- **Kibl has no history endpoint** — uncaptured prices are lost permanently. The archive must run daily.
- **One price per match, on every page** (founder 2026-10-17, standing): every page and tab reads a match's price from
  the Database join — the same price, label and hover; no page builds its own or falls back on its own for a match the
  Database holds. **Test:** `tools/price-consistency.mjs` on every publish; a match that differs is a dash on every page
  and named in one Telegram for the run, never a reason to stop the site updating (founder 2026-10-18) — `.claude/rules/odds.md`.
- **One task owns price sources.** Every change to which book, feed or cut prices a match goes through the price-source task only (founder 2026-10-16) — `.claude/rules/odds.md`.
- **The source order on the ATP main draw, one source per match** (founder 2026-10-30): Tennis-Data Pinnacle > our
  Pinnacle archive close > Pinnacle (approx.) api-tennis > E (founder 2026-11-11: the closer price first) > Pinnacle (approx.) Tennis Explorer > a dash in the Database
  (Pinnacle only, founder 2026-10-30); Market edge, Derived lines and every other page add Bet365 (Tennis-Data, then
  Tennis Explorer) before the dash, marked "B" — the one allowed difference between pages; the
  start − 10 snapshot is never shown; a snapshot is never labelled a close — `.claude/rules/odds.md`.
- **The archives are append-only:** rows are only added (a correction is a new row naming the one it supersedes); a count
  that goes down stops the publish unless an approved, committed override says why — `.claude/rules/pinnacle-archive.md`.
- **Names join by identity, never a guess:** an archive spelling meets a player only through the key table or the
  page-spelling table (every spelling we hold for him counts); two candidates are a dash — `.claude/rules/odds.md`.
- **Walkovers:** a match where no ball was played is a dash and counts in no W–L, H2H or ROI; a match that started is
  played and priced; sources that disagree keep the dash — `.claude/rules/odds.md`, `.claude/rules/pipeline-records.md`.

---

## Match stats — LOCKED (owner 2026-12-06)

One design for every match stats view on the site. It replaces every older match stats bar rule (share-of-total bars,
"W/UE and Dominance ratio are numbers only", outer radius 3, the 30 / 15 count floors, the news box's leader bar + chip).
Code: `fhStatBarWidth` and the `FH_*` constants beside it in `bsp-consult-dashboard.html`. Never write a second width rule.

- **Shape:** 6px tall, two halves meeting in the middle with a 2px gap, outer ends 1.5px (square like the filter buttons),
  never a pill. Track and fill share the shape.
- **Every row with a figure has a bar**, Dominance ratio and Winners / unforced errors included. The Dominance ratio box
  carries its bar inside the box. A dash draws no bar; a row with no bar on either side draws no track.
- **Length = the figure on a fixed scale, never a share of the two players' total:**

  | Kind | Full bar | Constant |
  |---|---|---|
  | Rate (%) | 100% | none |
  | Serve rating / Return rating | 400 / 350 | `FH_RATING_SCALE` |
  | Dominance ratio, Winners / unforced errors | 2.00 | `FH_RATIO_SCALE` |
  | Winners / total points, Unforced errors / total points | 0.30 | `FH_SHARE_SCALE` |
  | Aces · Double faults · Winners · Unforced errors (match) | 20 · 10 · 80 · 80, or the higher of the two players if above | `FH_BAR_FLOOR` |
  | The same counts in a Set view | 7 · 4 · 30 · 30 | `FH_BAR_FLOOR_SET` |
  | Points per service game (Live page only) | 10 | inline |
  | Serve quality / Return quality (news box only) | 10 | inline |

  Everything but a rate stops at 90% of its half (`FH_BAR_CAP`).
- **Rows, Points won:** Winners, Unforced errors, Winners / total points, Unforced errors / total points, Winners /
  unforced errors, then the rest. Key stats shows the same rows from the same model. Set views carry the same rows.
- **Colour is not part of this lock:** each host keeps its own bar colours (leader / trailer blue in Match analysis, white on
  Head to Head, player colours on the Live page, blue in the news box).
- **Where it applies (all converted 2026-12-06):** the shared sheet (`fhSheetStatsHtml`: Match Stats tab, every "click a
  match for its stats" pop-up, Head to Head, player profile, Tournament reports), the recent-match panel (`msBarHtml`), the
  Live page's Stats tab (`statsHtml` in the `#lvTab` block; the average ticks sit on the same rating scale) and the news
  match-report box (`newsMsRow`; the difference chip is gone).
- **Test:** in any view, Dominance ratio 1.00 fills 45% of its half; 0.15 winners per point fills 45%; a rate of 62% fills
  62%; no bar end is rounded more than 1.5px.
- Details and history: `.claude/rules/modal-match-stats.md`.

## Derived lines pickers — best-of-five needs its own lines (owner 2026-12-06, IMPORTANT)

The Cover rate by price band pickers (Match analysis → Market edge → Derived lines) are built for **best-of-three only**:
games handicap −6.5 … +6.5 (`GH_LINES`), total games Over 19.5 … 25.5 (`TG_LINES`), set winner sets 1 to 3
(`market-edge-core.js`). This first box always stays, with or without a bet105 price; only the second box
("Lines against today's price") is limited to the lines bet105 offers, see `.claude/rules/modal-market-edge.md`. **Never show these lines for a best-of-five match.** Today a best-of-five match shows the
"best-of-3 matches only" message instead of the card; keep that until best-of-five is built.

When best-of-five is built, every picker must be adapted, not reused:
- **Set winner:** sets 1 to 5; sets 4 and 5 count only the matches that played them (as set 3 does today).
- **Games handicap and total games:** their own wider line lists for five sets. The owner rules the lists; do not guess them.
- **History:** best-of-five lines are read from best-of-five matches only, never mixed with best-of-three.
- **Test:** open a Grand Slam men's match: no best-of-three line is offered anywhere on the Derived lines view.

## Open question — do not resolve alone

**Value % methodology.** Two different things wear one name, and this file and `design-export/README.md` disagree:

- The proprietary `value %` (W/UE ratio, surface form weighting, fatigue scoring) — `null` everywhere in the data, not built.
- The rendered value verdict ("SHARP VALUE" / "NO VALUE") — built, derived from a no-vig best-price margin `ppGap = (1/fair − 1/price) × 100`, with soft-book price inputs the README flags as authored placeholders.

Do **not** wire the proprietary methodology behind the rendered verdict, and do not ship the placeholder inputs as if they were the model, until Michael confirms which is intended.

---

## Known bugs

1. **H2H surface filter** — does not work correctly on the H2H page
2. **Weather** — the Match analysis → Weather tab is the TEN-304 Wave B rebuild of the locked handoff: it reads its own per-venue Open-Meteo files (`weather-index.json` + `weather/`, built by `build-weather.js` in the pipeline, re-fetched every 3 h, never committed), shows venue-local times, and a tournament with no mapped venue shows the unavailable state. A completed match shows our archived pre-start forecast (`weather/archive/`), labelled "forecast, not observed"; no archive → unavailable. Open: the severity cut-offs are PLACEHOLDERS until the founder rules (tracked on the board; no chip in the product — TEN-380 review); model layer #12 is OFF until a backtest shows it improves predictions. The completed-match archive is committed by the pipeline's commit-back; an api-tennis 02:00Z placeholder start reads as TBC. Rules: `.claude/rules/modal-weather.md`
3. **Form bars** — had rendering issues on Today's Matches; check current state before touching
4. **Modal filter pills** — should show tournament names with an "All surfaces" dropdown, not surface-type pills

---

## How tasks arrive

Each task is a self-contained brief specifying what to build, what not to touch, which data source to use, and any feasibility checks required first.

**Read the brief fully before writing code. Complete feasibility checks and report back before implementing.**

### Agent roles

**Claude Code (developer).** Writes and edits code; does not design. Flag visual judgment calls rather than guessing. The pipeline and the live site are a production system — treat them as one.

**Claude Design (visual/UI).** Produces design direction and specifications; does not write implementation code. Never suggests fabricated data or placeholder charts, never proposes designs needing unconfirmed data sources, never redesigns outside scope.

---

## Deploying — one lane at a time

**Code and data deploy separately (founder 2026-10-12, supersedes the tick-only deploy of TEN-178).** A code push to main starts the **Code gate** (`gate.yml`: every `npm test` command, sharded across 6 machines, ~5 min); when it passes, **`publish.yml`** lays that commit's code over the newest data and deploys Pages (~2 min). `pipeline.yml` builds and checks the **data** every ~10 min, uploads it as the `site-data` artifact and deploys nothing itself; each data run also triggers a publish (newest gated code + new data). A commit whose gate fails is never published; the site keeps the last gated code and the data keeps flowing. Budget ~8–10 min from push to live, plus up to 10 min for a browser that still holds the old page (Pages `max-age` 600). Rules and tests: `.claude/rules/deploy-lane.md` → "Code / data split".

Before you claim the lane, get the commit fully ready (founder rulings TEN-273). The lane is first come, first served, and it covers deploying only:

1. **Rebased:** run `git fetch origin`. Every commit in `<sha>..origin/main` must be a data-bot commit: `[skip ci]` in its subject AND a data-bot author (`DATA_BOT_AUTHORS`) AND only files a data bot really writes (`DATA_FILES` / `DATA_DIRS` in `tools/deploy-lane.mjs`, taken from the bots' own `git add` lines; hand-curated files the code reads never count). If any code commit is missing from yours, rebase.
2. **Suite green:** `tools/ci-suite.sh <sha>` exits 0. It runs `npm test` in a fresh CI-shaped clone and writes the suite receipt that `claim` requires. Nothing else writes receipts.
3. **Reviewed:** the review is done.
4. **Clobber check:** `tools/clobber-check.sh <base> <files>` is clear. If it reports anything, stop and rebase.
5. **Claim:** `node tools/deploy-lane.mjs claim --ticket TEN-123 --sha <sha> --reviewed`. **No exit 0, no push.**
   - Your first ready claim puts you in the waiter queue.
   - The lane goes to the **longest-waiting live claimant**, not to whoever polls first.
   - Exit 3 prints your `position` and `waitedMin`; re-run `claim` every ≤ 5 min.
   - Exit 7 means the commit is not ready; the output lists what is missing. If you were already waiting, you keep your place and it still reports your position.
   - **Any waiter silent for 15 min drops out, alive or not** (ruled 2026-09-25 03:24Z). Every drop is logged with the task and time, and a dropped waiter can rejoin at the back. Dead waiters drop out. **If you are already waiting, run `ci-suite.sh` with `DEPLOY_LANE_TICKET` set** (`DEPLOY_LANE_TICKET=TEN-123 bash tools/ci-suite.sh <sha>`): it checks in every 4 min while the suite runs, so a long test run never costs you your place.
   - Other runs with ready commits offer them with `deploy-lane.mjs ready` (withdraw with `unready`); that is not a place in the lane queue. A waiter whose commit is batched in leaves the queue.
   - **Every land goes through `node tools/deploy-batch.mjs --ticket TEN-123 --sha <the sha you claimed with>`.** It handles the solo case, pushes only the claimed, suite-green sha (plus any batch), and records your `readBack` sha and push time on the claim. A raw `git push` is outside the contract; this tool cannot block it.
   - The pushed tree may differ from the suite-tested tree **only by `[skip ci]` data-bot commits**, and the clobber check is re-run against them. If a code commit lands after your claim: `release`, rebase, run `ci-suite.sh` again, claim again.
   - **Hold: 40 min from the claim** (the clobber check, `deploy-batch.mjs` and the push all run inside it).
     - It is **extended while your own pipeline run is in progress**, then for **12 min of read-back grace** after that run succeeds. A healthy deploy is never cut off. Your run is the *first* `pipeline.yml` run whose first job started after your push (a run cancelled while queued never started); later ticks never extend. One failed GitHub read reuses the last known state if it is ≤ 5 min old, and only to keep the lane, never to release it.
     - You are released at once if your run is dead, if your pipeline run sits queued for more than 10 min, or at 40 min with none of the above. Pending behind a tick that started before your push counts as moving (ruled 2026-09-25 03:24Z).
     - GitHub unreachable never extends a hold.
     - A forced release puts you at the back of the queue only if you had not pushed, posts on your ticket, and turns a `pipeline-watchdog.yml` run red with the reason.
   - Waiting, dead claimants, same-ticket runs, the hold rules, cutover and exit codes 0/1/2/3/6/7: `.claude/rules/deploy-lane.md`.
   - Post on your issue too, so the founder can see it.

CI enforces rebasing (step 1) independently: the deploy workflow refuses to publish a commit that is not a descendant of origin/main. Read its output — if the step fails with no message, that is this guard, and the answer is rebase and retry, not a retry on the same commit.

After you push:

6. **Confirm your commit is live, and release the lane, in one step.** In your poll loop run `node tools/deploy-lane.mjs confirm-live --ticket TEN-123 --sha <readBack>`, using the `readBack` sha `deploy-batch.mjs` printed. It equals your sha when your commit was pushed as is; otherwise the cherry-pick means only `readBack` is on main.
   - `confirm-live` accepts only your claimed sha or that recorded `readBack`; any other sha → exit 1.
   - It checks the **site first** (`tools/check-live-build.sh <your-sha>`) and **releases the lane on exit 0**, even if the hold rules would have released you at that moment. On exit 1 or 2 the hold rules run: still holding → exit 3, poll again; released → exit 1 with the reason (your push is out: read back without the lane).
   - Batched in by another holder? You never held the lane: read back your `landedAs` sha with `tools/check-live-build.sh`.
   - `check-live-build.sh` tests whether your commit is **contained in** the live build, not whether the SHAs match. Data commits land on main every 30–60 s, so the live stamp is routinely ahead of your tip and an equality test would false-alarm constantly.
7. **Everything after that runs without the lane:** measuring, verifying, watching, reading logs. If verification finds a fix, that fix gets ready and claims again like anyone else.

What `check-live-build.sh` returns, whether you call it directly or through `confirm-live`:
- **exit 0**: your commit is in the live build. Measure.
- **exit 1**: your commit is not in the live build. Either the tick has not run yet or something else published. Wait a tick and re-run. Do not measure.
- **exit 2**: undetermined. That is a dash, not a pass. Report that you could not confirm the build and treat every probe result as unverified.

Pass your sha. Run bare, it verifies nothing and returns 2. "Nothing checked" is a dash, not a pass.

Never report a pass, a fail, or a regression against a build that `check-live-build.sh` has not returned 0 for. If you must stop before your build is live, run `node tools/deploy-lane.mjs release --ticket TEN-123`, say so on your issue, and keep the read-back as your own open item.

What the live build carries, for anything reading it directly: `build-info.json` at the site root — `commit` is the **full 40-char** sha of the tip of main at build time, alongside `tip`, `behindTip`, `onMain`, `runNumber`, `builtAt` — and the same sha as `<meta name="build-sha">` in the dashboard HTML, readable from the DOM without a second fetch. Both are written by the `Deploy ancestor guard + build stamp` step of `pipeline.yml`, regenerated every run, and neither is committed.

---

## Merging your own PRs (founder standing rule, 2026-10-20)

Replaces "nothing is merged without my approval". You may merge your own PR into main without asking when **all** hold:
- it only implements something the founder has already approved or ruled on;
- the full suite passes in a fresh clone (EXIT=0), `tools/clobber-check.sh` is clear, and the PR has no conflicts;
- it changes no business or methodology decision (pricing, thresholds, labels, scoring, what data is shown or hidden)
  beyond what was ruled.
- *Exception (founder standing rule, 2026-10-27):* a **docs-only** diff may land when the only failing check is
  `tools/test-post-deploy-check.mjs` failing on a blocked `www.gstatic.com` (a cloud container's network policy); say so
  in the PR and the merge line.

After every merge, tell the founder in one line: the PR number, what it does, and the commit.
**Ask first** for: anything not approved, a failing or skipped check, deleting or rewriting archive data, or changes to
secrets, payments or access. If the permission system blocks the merge, name once the exact setting the founder must
change to allow it.

## Open, other session (founder 2026-10-21 — parked; not worked on in the TE-prices session)

- **Staleness alarm.** `tools/pipeline-stall-guard.mjs` reads `build-info.json` `builtAt` (the publish time), which code
  publishes keep fresh; `data.builtAt` was 15:01Z while `builtAt` read 16:58Z on 20 Oct, so no alert went out. Proposal on
  file: alert on `data.builtAt` older than 90 min, one Telegram per stale data build + a recovery line.
- **Profile rebuild.** On 20 Oct from ~11Z to midnight every data run rebuilt 286–296 opponent profiles + the 60-player cap
  (+4.5–6.5 min a run); the per-day immutable `bsp-caches-v<schema>-<day>` key kept none of them. Cleared at the day roll
  (01:09Z 21 Oct: 6 built). Likely the 14-day profile TTL on a bulk-built batch; not confirmed from code.
- **TE career-record timing.** From ~11–12Z 19 Oct the "Run pipeline" step spends 5–9 min between "Archive drill-down" and
  "TEN-449: … career-record file(s)" (absent at 10:58Z). Coincides with the TE record switch; not confirmed from code.
- **Price check "Failed to fetch".** 14 of the 33 `pipeline.yml` data runs that finished between 24 Oct 23:40Z and 25 Oct 23:40Z
  failed the step "One price per match on every surface (quarantine, then publish)": `price-consistency: the in-page check
  threw: TypeError: Failed to fetch` → `price-guard-run` fails closed, nothing uploads (e.g. run 40238904044, 22:38Z). The
  other 19 published. The failures began as the TE imports grew the era shard and master (book 8 lower rows 6,119 on 23 Oct
  → 17,338 on 25 Oct): check the in-page fetch timeouts and the file sizes first.
  Also: `tools/test-post-deploy-check.mjs` fails in the TE-prices session's cloud container (its network blocks
  `www.gstatic.com`, the Firebase script), so a full `npm test` there exits 1 and blocks pushes from it (founder one-time
  exception for the docs-only note, 2026-10-26).
- **`bsp-ceo-bot`.** Another agent commits code to main under this name (e.g. the 30 → 45 timeout, `763c080a`); coordinate
  before touching the files it owns.

## Where the rest lives

Surface-specific rulings moved out of this file so they load only when relevant:

| Rules | Location |
|---|---|
| Overview tab — the design build, identity/outcome colours, what a count opens, pop-up figures | `.claude/rules/modal-overview.md` |
| Key Factors — model card, soft-book gap, tournament tier | `.claude/rules/modal-key-factors.md` |
| Weather tab — venue files, archive (completed matches), venue-local times, MATCH badge vs header, severity config, model layer #12, venues | `.claude/rules/modal-weather.md` |
| Match Stats tone rules, point-log, score header (bar rules: the locked "Match stats" section above) | `.claude/rules/modal-match-stats.md` |
| Match analysis News tab — feed, 5-day window, player_key join, N9 empty/unavailable, no sample | `.claude/rules/modal-news.md` |
| Player Profile export parity | `.claude/rules/player-profile.md` |
| Records counting (Tennis Explorer rules minus exhibitions, TEN-443), walkovers, retirements | `.claude/rules/pipeline-records.md` |
| Match analysis modal rebuild (TEN-312): players/avatars, walkovers on every tab, sample gate, build order | `.claude/rules/modal-analysis.md` |
| Odds sources, book ladder, card rules, close rules | `.claude/rules/odds.md` |
| Telegram — drops chat = ATP drops only (api-tennis `Atp Singles`), every pipeline / health alert to the pipeline chat (`TELEGRAM_PIPELINE_CHAT_ID`, fallback = current chat) | `.claude/rules/telegram-alerts.md` |
| Picks store, roles (admin / Pro), who writes which figure | `.claude/rules/picks.md` |
| Model value ledger — append-only snapshots / key marks / settlements, value tiers in one config, CSV export | `.claude/rules/value-ledger.md` |
| Player photos — one resolver (ATP headshot by player ID, else monogram) on every avatar; alias map, manifest, probe | `.claude/rules/player-photos.md` |
| Tournament logos — self-hosted ATP logos for the Database Tournament view, curated map, refusal rules, refresh | `.claude/rules/tournament-logos.md` |
| Match analysis Form / H2H tabs — price order, display constants, all-level H2H, market-edge, odds alarms | `.claude/rules/modal-form-h2h.md` |
| Market edge (Match analysis tab + player-profile basis) — data path, populations, settlement, today's price, Needs, floor, pill, shared basis | `.claude/rules/modal-market-edge.md` |
| Odds archive (tennis-data closing prices): drop-in refresh, merge, never-thinner, readers | `.claude/rules/odds-archive.md` |
| Permanent Pinnacle archive — Supabase tables (raw Oddspapi history + derived closes), append-only grants + triggers, daily dated backup to the private ops repo, restore, publish guard | `.claude/rules/pinnacle-archive.md` |
| Historical odds archive — every Tennis-Data file byte for byte, Tennis-Data closes 2010+ (Pinnacle / Bet365 separate), the private dated CSV export, the Pinnacle (approx.) snapshots, guards (founder 2026-10-16) | `.claude/rules/historical-odds-archive.md` |
| Deploy lane — ready gate, first-come-first-served queue, deploy-batch as the one land path, confirm-live release, 40-min pipeline-aware hold, cutover, waiter reports | `.claude/rules/deploy-lane.md` |
| App shell — 92px rail that opens on hover (248, pushes the page), groups, selected glow, badges, avatar menu, nav glyphs (TEN-403) | `.claude/rules/app-shell.md` |
| Today's Matches (TEN-377) — header stats, Upcoming / Completed card rulings, odds pop-up pointer | `.claude/rules/todays-matches.md` |
| Tournaments page (TEN-401) — data sources, header, darker-track controls, Overview, overlays, Entry list | `.claude/rules/tournaments.md` |
| Tournaments → Reports — controls, Ring-blue bars, match-stats sheet, every player in a round, W/L outcome letter | `.claude/rules/tournament-reports.md` |
| Head to Head page (TEN-402) — page order, header, darker-track rows, white bars (override), data joins, loader guard, sheet; night only | `.claude/rules/h2h.md` |
| Playing Styles page (TEN-408) — shell header, matchup grid (Form rule, < 30 = —, hover), archetype cards, tug bars, top-200 counts, small sample, examples by Elo; night only | `.claude/rules/playing-styles.md` |
| Live page + match modal (locked 2026-11-25) — grid (ATP + Challenger singles), sources and dashes per figure, Pre = the card's price, no live price yet, MTO (no reason), moments (named player, start-of-game score, majors on the card), chip order, Momentum / Stats / Points / Break/Hold rules, `LIVE_CONST` placeholders; night only | `.claude/rules/live.md` |
| Stennisfy Model page (TEN-418) — model run + odds record only, display gate, Updated = run time, layer weight / quality / Why, Pinnacle-else-bet365 + best soft, gap edits, analysis (pipeline, page figures only), Pro gating, colour; night only | `.claude/rules/stennisfy-model.md` |
| Trading Report (TEN-421) — slate = Today's Matches Upcoming, Live = the Live grid (Interrupted amber), header (Live = In play, Updated = split build), names / events / card price, metric sources + denominators, TAB_GROUPS, field pool, cells, colour, Pro gating; night only | `.claude/rules/trading-report.md` |
| Series (TEN-427) — slate = the Today's Matches day rule (Today + Tomorrow, the board card when it carries the match), Level / Day / already-played / Soonest predicates, the seven families (what counts, pool, caps, floors, lines), ledger prices = the Database join, card 2b, pop-up, Updated, copy; night only | `.claude/rules/series.md` |
| News page (TEN-409) — one feed (news-feed.json), player-attributed only, no samples, header stats (Updated = feed refresh), filters, Reading / Compact, empty state, Post intel; night only | `.claude/rules/news.md` |
| News ticker (2026-11-11) — live feed files, report template + point-by-point facts, observed end / duration, quote rules, outlet registry, alerts | `.claude/rules/news-ticker.md` |
| MTO (medical timeout) Telegram alerts + archive — source, never inferred, ATP scope, one post per MTO, player never guessed, archive row, chats, failure alert | `.claude/rules/mto.md` |
| Foundation — colour tokens, theme switch, surfaces, text greys, meaning colours, badges, charts, shadows, type (TEN-376) | `.claude/rules/foundation.md` |
| Layout 12a — layout reference, logo, brand pages | `.claude/rules/theme-12a.md` |
| Database page (TEN-399; v3 export 2026-11-18) — one price join, header, filter bar (Tour, Swing), Tour / Tournament / Player / Fade finder, band box, compare events, the match-number chart | `.claude/rules/database.md` |
| Database Ratings board / Lines tab rulings | `.claude/rules/ratings.md`, `.claude/rules/lines.md` |
| Pre-match drops page — B′ Fly endpoint, what a row is, Dropped to vs Latest, 72 h window, freshness, watchdog; step 14 redesign (TEN-427: header + Updated, drop on shown prices, one Sharp/Soft grouping, one Bet105 chart source with Today's Matches, no Alerts / Refresh) | `.claude/rules/drops.md` |

Full rationale and superseded decisions live in `BUILD-NOTES.md`, not here.

---

## Recording a new ruling

Every founder ruling is written into the right rules file the **same day** — a ruling that lives only in a chat has to be re-asked next time.

- **State it as a test someone can apply, not a prohibition.** *"Blue answers whose number this is, never whether the number is good"* beats *"never use blue on a performance value."*
- **List exceptions inline with the rule**, so nobody applies a rule without seeing its carve-outs.
- **Replace, don't append.** If a ruling reverses an earlier one, delete the earlier one. Superseded rules in context produce work against the wrong spec.
- **Rationale goes in `BUILD-NOTES.md`.** This file carries the rule; the notes carry the reasoning.

## Stat boxes — always left-aligned (owner 2026-12-06)
Every stat box in Match analysis (label, big number, note) is left-aligned: all three lines start on one edge, in line with the table under them. Never centre a stat box. Wide boxes use 14px side padding, narrow ones (three or four in half a card) 10px.

## Market edge tables — figure titles centred above their values (owner 2026-12-06)
In the Market edge player boxes (Price sensitivity, Cover rate by price band, Lines against today's price) every figure column is centred and its title is centred above it (`colHead(cols, labels, from, true)`). The first text column stays left-aligned.

## Match results in lists — W / L letters, never a dot or square (owner 2026-12-06)
Every row of a match list marks the result with a green **W** or red **L** letter in the number font (Market edge pop-ups `meRes`, Key factors style box, Player profile speed pop-up, and the lists that already did). Not changed on purpose: strips that are a timeline, not a list (Head to head meeting dots in the two players' colours, form bars).

## Form tab — no blue / white avatar rings (owner 2026-12-06)
On the Form tab (Form boxes, Form data, Hot lines, Recent matches) player photos carry the neutral hairline only (`av(..., null, ...)`), never the blue / white player rings: the modal header already shows who is who and the tab uses no blue / white coding.

## Player names in lists never wrap (owner 2026-12-06)
An opponent / player name in a list row stays on one line and is cut with "…" (`white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0`), with the full name in the hover title. Never `overflow-wrap:anywhere` on a name.

## Match lists — titles centred above their values (owner 2026-12-06)
Form → Recent matches and the Market edge pop-up lists (owner: "choose one", then "left aligned"): every title and every value is left-aligned, one rule for all columns, so each title starts where its values start. The Score column is capped at 150px in both.

## Form → Hot lines: a line opens its match list (owner 2026-12-06)

The line dots on the Form tab and in Head to head → Hot lines are white (`--ma2-text`), never blue: filled = covered, ring = not covered, small grey = not eligible (owner 2026-12-06; blue is the first player's colour in the header).
Clicking a hot line row opens `hotPop` (state `_fh.form.hotPop = '<player idx>|<line k>'`): four boxes (Matches · Covered · Rate · Against his average: this window's cover rate minus his rate on every match on file with the same surface / role filters, in points, green above, red below, grey on a small sample; no "Not eligible" box, that count sits under Matches) and every match of the window, newest first, marked Covered / Not covered / Not eligible. A dot still opens its own match (`event.stopPropagation()`).

## Head to head tab follows the Form / Market edge rulings (owner 2026-12-06)

- Meetings list: Date · W / L letter (from the first player's side) · Event (name on one line, cut with …, surface · level always on a second line) · Rd · Sets chip · Score · two closing prices. Every title and value left-aligned. Scores written `6-4 7-5`, no commas.
- A hot line and each figure box (Sets won, Tiebreaks, Deciding sets) open the shared pop-up (`popShell`), not a drop-down. Hot-line pop-up (`h2HotPop`): Today's price · Covered · Rate · Gap, then every meeting newest first with W / L, score, "On this line" and Covered / Not covered / Not eligible as coloured text.
- Hot lines show only from 3 comparable meetings (tab and Key factors card); dots are white.
- Head to head photos: the record box keeps the blue / white ring (owner 2026-12-06: it is the key for the blue / white "who won" dots right below it). Price range and Meetings photos carry no ring: neutral hairline only (`av(..., null, ...)`). The player-coloured Most covered badge stays.
- "Most covered" badge on Head to head takes the colour of the player the line belongs to: blue for the first player, white for the second, grey for a line with no player (totals, tiebreak, deciding set). On Form it stays the neutral chip (owner 2026-12-06).
- Meetings box rows follow Form → Recent matches: header row with one rule under it, year heads without rules, rounded hover rows 8px inside the box, no chevron.
- Hot lines "Today" column is 92px so a finished match's "Close 6.20" fits.
- Hot lines "Today" price is a plain odd (`6.20`): no chip, no "Close" word, also for a finished match (owner 2026-12-06).
- Sets won / Tiebreaks / Deciding sets boxes (owner 2026-12-06): built like the Form / Market edge boxes: three figure tiles on top (first player · second player · Total), then the list: Date · W/L letter (from the first player's side, for that set / tiebreak) · Event with "surface · level" on a second line · detail · small player photos (no ring) instead of initials, everything left-aligned.
- Meetings: small player photos (no ring) head the two price columns; the winner's closing price is bold white, the loser's grey.
- Price range hover list uses the pop-up surface (`--ma2-card`, `--ma2-shadow-pop`), not the bluish lifted fill.

## Playing style tab follows the Head to head / Form rulings (owner 2026-12-06)
- Record boxes: photo and name left-aligned, no blue / white ring (`av(..., null, ...)`); the three stat boxes (Record · Win rate · Vs other styles) keep label and figure on one line each, 10px sides.
- Match lists (`psList`): Date · W / L letter (`meRes`) · Opponent · Score (`6-3 6-2`, no commas, capped at 150px) · Sets chip · Price · Opp. Every title and value left-aligned; the winner's closing price bold white, the loser's grey; one rule under the header only, tournament heads without rules, rounded hover rows 8px inside the box, no chevron; photos without ring.
- The top Playing style card keeps the blue / white photo rings: they are the key for the blue and white lines of the shape.

## Progression tab follows the Head to head / Playing style rulings (owner 2026-12-06)
- Road boxes (`pgRoadBox`): photo without ring; scores `6-3 6-1`, no commas; Price · Opp. · DR titles and figures left-aligned; opponent names on one line, cut with …, full name on hover.
- Road rows carry no W / L letter (every road match is a win) and the bold price marks the favourite, not the winner: both left as they were on purpose, the owner has not ruled on them.
- Round by round: the small row photos in the measure boxes carry no ring; the summary box keeps the blue / white rings (the key for its blue and white bars).
- The measures menu and a figure's hover tip use the pop-up surface (`--ma2-card`, `--ma2-shadow-pop`).

## Tournament tab follows the Head to head / Playing style rulings (owner 2026-12-06)
- Record lists (`trBox`, grid `TR_G`): the Meetings pattern — Date · W / L letter (`meRes`) · name · round · score without commas · Sets · two prices, all left-aligned; winner's price bold white; one rule under the header only; edition heads without rule; rounded hover rows 8px inside the box; no chevron.
- Head card: the band word after Court speed and CPI ("Fast") is small grey Hanken (`bandW`), never bold mono with a "·".
- Court speed | CPI switch is the shared `track`; the favourite-reliability bar is `--ma2-text`.
- ROI pop-up (`#trRoiPop`, Database components from the read-only dashboard): styled only through scoped CSS in `match-analysis-v2.css` — 12px gap under the filters box, no "View" row, "Reset filters" at the right end of the Filters line in text colour. The Database page itself stays untouched.

## Weather → Tournament week: the day hover box (owner 2026-12-06)
- Built in `maWeatherV2` (not `aOddsTipHtml`), still on the shared tooltip (`data-aotip`): date, the hours line under it, then Max gusts · Avg wind · Feels-like max · Avg humidity · Rain chance max · Rain total — words in Hanken left, figures in mono right, a Concern-level figure red — and one small bottom line "source · fetched …" (a started match adds "Archived forecast, not observed").
- Avg humidity is the day's `agg.hum` (the same figure as the opened day's Humidity box); no new fetch.

## Weather tab tidy-up (owner 2026-12-06)
- Tournament week: every day of the week in one row, all cards the same size, while a card keeps 84px; narrower than that the row wraps.
- Day card status line: the dot, the words and the "+n" chip sit in one text flow, centred together.
- A factor box with no effect sentence (Humidity in an opened day) draws no rule under its figure (`wxBox`).
- "At match time" (Wind · Heat · Rain · Court speed) is unchanged; "Heat — high" keeps its wording even where it breaks onto two lines.

## News tab (owner 2026-12-06)
- **The list keeps one card per day** under its date line, with the arrow, the lines between rows and type / time at the right. A one-box list with a title row (the Meetings pattern) was tried and turned down: do not propose it again.
- Our own report headlines write the score without commas, "… beat B. Shelton 3-6 6-3 7-6" (`nTitle`); an outlet's headline is never changed.
- An opened report's stats box on a feed under 750px: full names on one line, the score centred under them (`.mnmsh`), never a name cut to "C. …".

## A return on a small sample keeps its colour (owner 2026-12-06, "Colour them")
- A return ("At flat 1% stake", total return, a band's P&L %) on 5–9 matches is green above zero and red below, like a full sample, and carries a "small sample" note or hover. This overrides the grey of `modal-analysis.md` for returns only: win rates and every other rate on 5–9 stay grey; under 5 still shows no figure.
- Where: Overview pop-up (`maOvPopV2`), Market edge band rows and band pop-up, Key factors Market edge box and tournament favourites / underdogs.

## Overview tab follows the Head to head / Playing style rulings (owner 2026-12-06)
- Pop-up (`maOvPopV2`): the Meetings pattern — Date · W / L letter (`meRes`, no dot) · Opponent · Event · Rd · Sets chip · Score without commas · Price · Opp., all left-aligned; the winner's price bold white, the loser's grey; one rule under the title row only; rounded hover rows 8px inside the box; the head photo carries no ring.
- Tab: Career and This season lists have Record and Won left-aligned under their titles; season rows carry no chevron. The card photos keep the blue / white ring (the key for the blue and white bars).

## Match stats → "Match not played yet" (owner 2026-12-06)
- The message (and its "Match in progress" version) is one card at the top of the tab in the look of the Weather tab's "Indoor event" panel: plain grey 34px icon with no box, 18px / 800 title, 12.5px grey line. Wording unchanged.
- The markup is the read-only dashboard's `maMsNotPlayedHtml`; the look is set by the scoped `#aSectionMatchStats > .ma-ms-notplayed` block in `match-analysis-v2.css`.

## Progression has ten measures (owner 2026-12-06, "Agree"; the one agreed edit of `bsp-consult-dashboard.html`)
- The tenth measure is **"Unforced errors / total points"** (`ue`, `PG_METRICS`, right after Winners): unforced errors ÷
  total points from the match box score, pooled over summed counts like every rate; draw average = `unforcedErrorsPct`.
  **The lower figure leads** (`low: true`: the summary count, "leads by", the lit round cells).
- "Winners" is named **"Winners / total points"** (same figure as before). Short labels: "Winners / pts", "UE / pts".
- The old tests still expect nine measures: update them before any publish.

## Today's Matches tidy-up (owner 2026-12-06, agreed from a Before / After switch)
- **Streak on court tile:** the player's name is never cut; the phrase after it takes the "…" (`.mc-story__name` `flex:none`).
- **Upcoming card:** 6px between the price and its chance (was 3px).
- **Never light up one player row on its own** (owner: it looks as if a click opens that player's profile; the row opens
  the match analysis, only the name opens the profile). **Card hover = Lift** (owner 2026-12-06, chosen from five live
  versions; the whole-block wash was tried and turned down, as were Edge, Blue rim, Spotlight and Running light): the card
  rises 2px with a deeper shadow while the pointer is on the head or a player row, never on a name or the star; nothing
  lights up inside the card. Rules live at the end of `match-analysis-v2.css`.
- **Biggest market move view** (owner 2026-12-06, agreed): a tile's title stays on one line and the hint beside it takes
  the "…"; "n of N matches moved" is never cut (it moves to its own line); a card row with no prices shows quiet grey
  dashes and no arrow between them.
- **Completed view** (owner 2026-12-06, agreed): a long line beside a tile title (Market read's "Last 30 days · right in
  9 of 16 moved matches") is shown whole, under the title, never cut; Completed cards lift on hover like Upcoming cards.

## Playing style → Record against each style: filters (owner 2026-12-06)
- Window has three options: Last 52 weeks (364 days) · Last 24 months (730 days) · Career (`PS_RW` in `match-analysis-v2.js`). The title line and both match-list titles name the picked window.
- No Tournament level filter (removed; `PS_FILT` holds rw, rs, sp, rk, fm only).
- Filters panel: one line per filter, name on the left (118px), its buttons beside it; footer line with the count, Reset filters and Done.
