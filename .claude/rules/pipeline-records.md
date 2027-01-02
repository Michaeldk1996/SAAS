# Pipeline — win/loss records: counting, walkovers, retirements

Applies to every W/L record built from the api-tennis archive in `bsp-pipeline.js` (`buildAllTierYearly`,
`playerMatchHistory`, `seasonSurfaceByTier`, `seasonRowFromFixtures`, `courtSpeedRecordFromFixtures`,
`recentFormFromFixtures`, `fetchPlayerCareerHistory`) and the surfaces that render them.
Restored from CLAUDE.md before 011e3e20 (2026-09-21 trim); TEN-312 N13, founder-approved 2026-09-28.
Where this file conflicts with `modal-analysis.md` (TEN-312, 2026-09-28), that file wins.

- **Records match Tennis Explorer, minus exhibitions (founder ruling TEN-443, 2026-10-17, gate `91feaca9`;
  replaces "Records must match Flashscore", 2026-08-04).** The reference for every win/loss record is the
  player's Tennis Explorer (TE) page, table "Player's record W/L – singles" (Summary · Clay · Hard · Indoors ·
  Grass · Not set), all seasons, pre-2021 included. TE's counting rules, read off its pages (TEN-443 doc
  `report` §2), apply with ONE change: exhibitions and club matches are not counted.
  - **Counted:** every decided professional singles match at ATP, Challenger and ITF level, **any round
    including qualifying**; Davis Cup, ATP Cup, United Cup, Laver Cup, Hopman Cup (Laver and Hopman in the ATP
    tier, as TE's table counts them — founder TEN-449, 2026-10-19), Olympics; retirements (rule below); and two
    classes of TE "Other" event, by exact TE event name (`te-join.js` `OTHER_COUNTED`, founder TEN-449,
    2026-10-19): the **multi-sport games** (Pan American, African, World University, Mediterranean,
    Commonwealth) and the **wildcard and pre-qualifying play-offs** (Rome pre-qualification, AO Wildcard Playoff,
    AO WC Playoff Asia-Pacific), in the Challenger/ITF tier. No `event_qualification`/main-draw gate in any
    archive-record builder.
  - **Not counted:** walkovers (rule below); an exhibition Tennis Explorer files under a tour category, named in
    `te-join.js` `TE_EXHIBITION_EVENTS` (the Miami Invitational, 9 Dec 2025 — data review 2026-11-14); **junior events** (api-tennis `event_type_type` "Boys Singles" /
    "Girls Singles", `isCountedSinglesFixture` — decide on the event type, never the name: of the 1,464
    junior rows at a Slam, 943 carry a plain Slam name, and 31 more are "Pardubicka juniorka"; TEN-444);
    **women's events** ("Itf Women Singles", "Challenger Women Singles", "Wta Singles") that a name collision
    files under a men's key — again by event type: "ITF W15 Monastir … Men" is "Itf Men Singles" and counts
    (TEN-446, 2026-10-17);
    **exhibitions and club matches**, identified by the EVENT (TE's own exhibition/club events and api-tennis
    "Exhibition …" types), never a name substring: UTR Pro Tennis Series, Boodles, the Hurlingham Club
    exhibition (not ITF "M25 Hurlingham", which counts), Adria Tour, Ultimate Tennis Showdown, Diriyah, Six
    Kings, Bundesliga/interclub, national championships and national tours (German Championships, Israel
    National Tennis Tour, National Tennis Tour Switzerland);
    **TE "Other" pro series and invitationals** (UK Pro Series, European Pro Tennis Series, East Coast Pro
    Series and the rest — mostly 2020 lockdown events; founder TEN-449, 2026-10-19); and **any TE "Other"
    event not named in `OTHER_COUNTED`**, until the founder rules on it. A TE "Other" row that pairs with an
    api-tennis or archive row counts (the official source proves the event).
  - **Season = TE's edition year:** a tie played in late December of an event whose edition is the next
    year (United Cup, ATP Cup, Hopman Cup) counts in the next season.
  - **Indoors = TE's court class** for the event; Hard is outdoor hard.
  - **Every season, pre-2021 included, equals the match count TE lists — up or down** (founder TEN-449,
    2026-10-19; replaces "a pre-2021 figure may rise to the match count"). Up: the provider aggregate
    undercounts Challenger-era players (N. Borges 2019 counted 3, 21 on record). Down: a pre-2021 season where
    the aggregate held more than TE lists. Every moved cell is reported to the founder, old → new, before it goes
    live (TEN-449 doc `moved-cells`).
  - **One match = one row when TE lists a match twice (founder rulings 2026-10-23, `te-join.js` `applyTeHistory`).** A TE-only
    row is dropped and counted (`teDuplicatesDropped`) when (a) a row TE already paired with ours has its day and opponent
    and neither or both are qualifying rounds (Arevalo v Romero, Davis Cup 2008-04-11), or (b) a MATCH-DATED row of ours
    (api-tennis, not a week-dated archive row) has its day, opponent and result — TE files ITF main-draw matches as
    Q-R16 (8 roster-wide) and listed a Davis Cup rubber twice (Al Janahi v Elyasi 2022-08-12). Our main-draw row stands and
    is counted, with the round disagreement on it. A qualifying and a main-draw match against the same opponent in one
    week stay two matches (Stakhovsky, Marseille 2019; Arguello, Buenos Aires 2013). **Test:** `test-ten443-te-ingest.js`
    "one match = one row, TE side" (both cases fail without the guard).
  - **For a player joined to TE on his date of birth, the record counts the rows TE listed up to its last update, then
    our api-tennis rows, permanently** (founder 2027-01-02: "Tennis explorer doesn't exist anymore ... we need to fill
    that gap"; replaces the provisional counting of 2026-10-19 and its 14-day cap). **Test:** with `PROVISIONAL` on, an
    api-tennis row TE does not list counts iff it is dated on or after his store record's `readAt` day (Berlin calendar
    day, never later than `TE_LAST_UPDATE` = 15 Dec 2026, TE's last complete refresh; `te-join.js` `isProvisional`), it is
    not a junior, women's-event, walkover, exhibition, national championship or pro-series row, and — if dated on the read
    day itself — the store has no unpaired TE row for him within ±3 days, whatever its result; an exact duplicate (same
    day, opponent, result) counts once. There is no age limit: a 2 Jan 2027 row counts, in season 2027, and stays counted.
    Every other row of ours TE does not list (one dated before the read day, an excluded one, any row of a store record
    with no `readAt`, every row with `PROVISIONAL` off) stays in his season drill, marked "not in Tennis Explorer, not
    counted", and is in no cell. Everything TE listed stays exactly as it is. The record file flags such a row with the
    read day under the old field name `provisional` (`career-record/<key>.json` only, never a shared row); no page text
    says a match is waiting for Tennis Explorer. A re-read of TE's frozen pages must never un-count a match: a `readAt`
    later than `TE_LAST_UPDATE` is read as that day. *Open (founder):* such a row's season is its match date's year; TE's
    edition-year rule (a late-December tie of a next-year event counts in the next season) applied only to rows TE listed.
    *Exception:* a player joined without a DOB (only Z. Svajda, below; `te-join.js` `NO_DOB_EXCEPTION`, by key and TE page)
    keeps counting our rows TE lacks (never flagged). The eight near-miss DOB joins (below, `NEAR_MISS_DOB`)
    are DOB-joined players: TE's rows count, plus ours after TE's last update. A store record without a DOB, or with a DOB that is
    not a valid yyyymmdd date, for any other key stops the run.
  - **"Surface not known" column** (founder TEN-449, 2026-10-19, option C of the `set-repair-notset` report;
    replaces Option A of TEN-442): the Record-by-season table carries a sixth column = the season's Total less
    Clay, Hard, Indoors and Grass as shown, so every season (and Career) sums to its total; its drill lists the
    season's rows with no clay, hard or grass surface outside Indoors (TE "Not set", mostly Davis Cup; an outdoor
    carpet row too). No existing cell moves; a row with a surface of ours that TE leaves "Not set" keeps ours. **Team-event surfaces are researched, not left blank (founder 2026-11-08, "find the surface of all these matches"):** a
    Davis Cup row with no surface, outside Indoors, takes its tie's surface from `team-event-surfaces.json` (Wikipedia's tie
    box first, indoor from its "(i)" mark or the season table; else Tennis Abstract's TML row) — `te-join.js`
    `fillTeamSurfaces`, on the record's own rows only. It only fills: a surface we hold is never replaced, an indoor row is
    never moved, indoor / outdoor is set only where the source states it (otherwise the row counts under its surface, like
    any row with no court type). Where the two sources disagree the row stays blank unless a third source settles it (AUT v
    FIN and CYP v THA 2025: press reports confirm Wikipedia's clay). **Test:** does any filled row replace a surface, move an
    indoor row, or carry an indoor flag no source stated? It must not — `tools/test-team-surfaces.js`.
    **Extended (founder 2026-11-13, "find these surfaces out"):** (a) the same table fills a FEED fixture whose tournament
    carries no surface (`bsp-pipeline.js` `fixtureSurface` / `fixtureTeamCourt`, either player's side; a tournament surface
    always wins), so players with no Tennis Explorer record get it too; (b) a CARPET row with no court class takes the
    table's (indoor → Indoors), and where the table's source (Wikipedia, first in its order) names another surface it wins
    (BUL v CYP 2011, CZE v SUI 2007: hard indoors, Sackmann says carpet); (c) sources beyond Wikipedia / Tennis Abstract are
    named in the file (Sackmann's pinned copy, FISU, a cited press report). Measured 13 Nov on the 97 rows left: 81 resolved;
    16 have no source that states a surface — the "Int. crossklinik Tennis Open Basel" (16–19 Jul 2020, a Swiss national
    prize-money event api-tennis files as "Basel Open", 10 rows) and the 2023 World University Games men's singles (Chengdu,
    6 rows) — so the column stays. **Test:** a carpet row with a stated court class leaves "Surface not known"; one without
    stays; a feed fixture with a tournament surface keeps it — `tools/test-team-surfaces.js`.
    **Extended (founder 2026-11-14, "find these surfaces, do some research and fix it"):** (a) an event name that ends in
    its court ("Buenos Aires 3 (Argentina), Clay", "Baton Rouge (Usa), Hard (Indoor)") fills a blank surface and court class
    (`nameSurface`, before the table; a map surface still wins); (b) the last 312 rows with no surface (Davis Cup zone
    round-robins and ties 2017, 2021–26; seven ITF weeks) are in the table from Wikipedia tie boxes, zone summaries and ITF
    season pages, indoor only where stated; (c) a cached profile built before `SURFACE_FILL_AT` that still holds a match on no
    surface is rebuilt (`profileCacheStaleBySurface`, within the per-run budget — no schema bump). The profile shows the
    column only for a player who still has such a match (`player-profile.md` "Follow the design"). **Test:**
    `tools/test-surface-fill.js` (the name rule, a map surface wins, a full profile is not rebuilt, no rebuild loop).
  - **The career record is its own population, in its own file (payload B, founder TEN-449, 2026-10-19).** The TE
    merge never changes the career-history files H2H, Lines, the model and every other reader take — not a byte.
    The record is an overlay on them (`te-join.js` `recordLayer`) in `career-record/<key>.json` (+
    `career-record-index.json`), fetched by the player profile only, which settles a player's store only when both
    files have answered: the season table's drills, the Last 52 window, and the undated-match notes, which compare
    the season table with the record's counted rows. The Calendar tile still paints the feed rows and names the
    record's Tennis-Explorer-only rows it does not paint.
  - **Form and Tournament show the record's corrections on their own matches** (founder, 2026-10-21, option A — payload B
    stands). The Match analysis Form tab and Tournament tab (and Key factors' Form and "Record here") keep the feed's
    matches, and each one they show reads as the career record counts it: its **result**, and on Form its **surface**.
    A match is the record's when it is the same career-history row — by index (the tab's career join or Form's career
    fallback), else by event key — **and** the feed's result agrees with that row (a disagreeing row is the feed's
    name-order scramble: no correction). Not applied: season and indoor (neither tab shows them per match; Tournament
    groups by the event's own edition); the record's Tennis-Explorer-only rows (no box score or prices behind them); the
    record's left-out rows (they stay shown). A corrected result moves its edition's W–L. A side whose record has not
    answered: Form shows the feed rows and retries on the next open; the Tournament tab marks the side failed.
    **Test:** a match whose result or surface the record corrects never shows the feed's value on Form or Tournament,
    and the files H2H, Lines and the model read are unchanged (`test-ten332-tournament.mjs` "option A", mutants in
    `tools/test-ten332-mutants.js`).
  - **Three switches, each rolled back alone:** `TE_INGEST` (the record), `SET_REPAIR` (the dropped sets) and
    `PROVISIONAL` (counting our rows after TE's last update, above; acts only inside the TE merge, off = none of them counts; must stay on — founder 2027-01-02) are the
    repository variables `vars.TE_INGEST` / `vars.SET_REPAIR` / `vars.PROVISIONAL` (`.github/workflows/pipeline.yml`,
    passed through `env:`); the first two read
    from the private store repo `michaeldk1996/stennisfy-te-store` (`te-history/`, `set-repairs.json`), never from
    this public repo, and a run with a switch on and its input missing stops. A run with `TE_INGEST` off publishes
    no `career-record` file.
  - **Record by season's hover** (founder TEN-449, 2026-10-19), only on a player whose record is TE's: "Counted as
    Tennis Explorer counts, minus exhibitions, club matches, national championships and pro series." Until the
    weekly TE refresh first runs (`career-record-index.json` `meta.refreshedAt` null) it adds "Tennis Explorer data
    as of <asOf>" — the UTC date of the stalest current-season page in the store (17 Oct for the first store: 226 of 623
    players' pages were read on 17 Oct, 397 on 18 Oct); `tools/te-refresh.mjs` sets `refreshedAt` only when every part of one week's weekly run has completed (not on a re-read
    slice or one part alone), and the clause goes by itself. When N > 0 api-tennis rows count after TE's last update it adds "Includes N
    matches from api-tennis, played since Tennis Explorer's last update (<d Mon>)." (founder 2027-01-02). H2H
    (ATP rules) and Form keep their own notes.
  - *Exceptions:* the Match analysis **Tournament tab** W–L stays **main draw only** (TEN-312 N7,
    2026-09-28). Provider-aggregate stats (career/surface win %) and Tennis-Abstract career splits are separate
    sources, not forced to this rule.
  - *Source (founder's call against TE's terms §2.2/§2.10/§2.11, risk reported; reworded founder TEN-449,
    2026-10-19):* TE pages for the career record are read only by `tools/te-scrape.mjs` (this Mac, one-off backfills) and
    `tools/te-refresh.mjs` (the private `stennisfy-te-store` repo's Actions, weekly and daily re-read). Never from the
    public SAAS repo, its CI or the nightly pipeline. The refresh runs the tools from SAAS `main` (founder decision A,
    TEN-449, 2026-10-19).
    **One Tennis Explorer stream per machine, each polite** (founder TEN-449, 2026-10-20): every TE reader (these two,
    and the odds agent's `te-odds-batch.mjs`) reads one request at a time, ≥ 8 s apart, stops on any block (non-200 or
    challenge page) and sends a Telegram alert. Overlap between the Mac and GitHub Actions is accepted. **Test:** on
    the Mac, before a TE read, `pgrep -fl 'node .*te-(scrape|odds-batch|refresh)\.mjs'` lists no other reader.
    *Holds now (2026-10-20):* only the store refresh alerts on Telegram; `te-scrape.mjs` and `te-odds-batch.mjs` stop
    on a block but do not alert yet. A
    player is joined to a TE page only on his date of birth (age ± 1 where no DOB is on record), never on a name alone.
    *Named exception (founder TEN-449, 2026-10-19):* Z. Svajda (key 2986, pinned to TE `svajda`: the key on any
    other page is refused) is joined with no DOB on TE, on 320 of 320 of our rows pairing with 0 result disagreements. It does not extend to any other player.
    *Named exception (founder TEN-449, 2026-10-19, report `bucket-d`):* eight players are joined on a near-miss DOB,
    each to one TE page with TE's DOB as the store records it (`te-join.js` `NEAR_MISS_DOB`), counted as DOB-joined
    players (TE's rows count, plus provisional rows, as for every DOB-joined player). Paired / our rows as measured for the report on 19 Oct 2026 (live files, build
    `ce98253e7`), 0 result disagreements each: 702 Z. Tkemaladze `tkemaladze`
    (TE 4 Jun 2000, ours 6 Apr: swapped) 216/217 — the one unpaired row, Lo Chien 27 Oct 2022, counts once as TE's
    copy; 12972 F. Rocha `rocha-a46b1` (TE 4 Oct 1999, ours 10 Apr: swapped) 172/172; 19461 E. Munoz `munoz-1a9fc`
    (TE 2005 only; both search pages read, no other E. Munoz) 32/32; 52682 F. Balshaw `balshaw` (TE 5 Jun 2006, ours
    15 Jun) 131/131 (a later live file adds his 19 Oct Lyon qualifying match, played after TE's page was read: 131/132
    until the TE refresh lists it; with `PROVISIONAL` on it counts provisionally meanwhile); 54221 G. Bennaton `bennaton` (TE 2005 only) 7/7; 70760 M. Ceban `ceban` (TE 2009 only) 18/34, the
    16 unpaired all junior Slam rows, which stay out; 78231 G. Al-Sulaiti `al-sulaiti-a86c2` (TE 2007 only) 5/5;
    78628 I. Snoussi `snoussi` (TE 2007 only) 15/15. It does not extend to any other player.
    **Test:** `tools/test-ten443-te-ingest.js` "Bucket D": each of the eight joins and counts only TE's rows, plus
    provisional ones with `PROVISIONAL` on ("Bucket D · provisional"). Refused,
    and the run stops: in the pipeline (`applyTeHistory`), a store record for any other key with no DOB or a DOB that
    is not a valid yyyymmdd date (year-only, short, `00000000`, month 13, 31 Feb), and a named key on another page or
    DOB; in the store build (`te-build-history.mjs`, exit 1 and nothing written), additionally any cache join whose TE
    DOB is not OUR DOB for the key (the scraper's `roster*.json` + `identity-verified.json`; a swapped or near DOB on
    an unnamed key), a key with no DOB of ours, and a near-miss or founder-exception join for an unnamed key. The
    pipeline holds no DOB of ours, so the equality is checked at build time only. Ceban's 16 junior rows stay out;
    Tkemaladze's Lo Chien match counts once.
  **Test — holds now:** no junior, women's-event, walkover or exhibition row is in any count (`tools/test-ten444-juniors.js`,
  `tools/test-ten446-womens.js`);
  ATP Stuttgart (June) is grass (`tools/test-ten445-stuttgart.js`); nothing in `.github/` or the pipeline
  requests tennisexplorer.com, and no workflow, action or script under this repo's `.github/` runs
  `te-scrape.mjs` or `te-refresh.mjs` (`tools/test-te-refresh.mjs`, "TEN-449 source rule", with a control).
  **Test — golden check (founder 2026-10-19), every CI run and every pipeline run:** turning the record on moves
  no H2H pair, Lines input or model output. CI: `tools/test-ten443-te-ingest.js` "GOLDEN" checks (the shared file
  byte-identical on and off; the h2h-core join, the Lines rows and `runModel` output identical; a mutant merge
  that touches a shared row is caught, a provisional-flag one included; with `PROVISIONAL` on as well). Pipeline: `writeCareerHistoryShards` stops the run if the merge changes
  a byte of any player's shared rows. Measured 2026-10-19 on the real store: 724 of 724 shards byte-identical,
  H2H 0 of 38,662 pairs moved; the record rebuilt from `matches` + its overlay equals `careerByYear` for every
  TE-joined player (623 of 623).
  **Test — the target TEN-443 step 2 is building to (fails until it lands; builders still bucket by
  `event_date` year and count pre-2021 from the provider aggregate):** for any player the site serves a profile
  for (`player-index.json` `hasProfile`: 725 on 2026-10-18, not only the eager `player-profiles.json` set —
  founder ruling 2026-10-17, gate d6814167) who is joined to TE on his DOB, every
  Record-by-season cell (Total and each surface, every season and Career) equals TE's same cell minus the
  rows not counted above (exhibitions, club matches, national championships and tours, pro series and
  invitationals, unnamed "Other" events, walkovers); a 29–31 Dec United Cup tie counts in the next season.
  *Convergence:* a builder change reaches a player's cells and shard on his next profile rebuild (14-day
  TTL, `OPPONENT_PROFILE_MAX_AGE_MS`), not on deploy; re-measure after the TTL, not before.

- **One qualifying rule (founder 2026-10-30, "one shared isQualifying() using the h2h-core.js rule everywhere").** A
  row whose round is a bracket word (Quarter-finals / Semi-finals / Final / Qualifying…) is qualifying when it is dated
  strictly before the first certified main-draw round ("1/N-finals") of its edition, or when the edition holds none; a
  "1/N-finals" row never is; round-robin and team events keep their rounds. ONE function, `H2HCore.qualifyingByMainDraw`
  (h2h-core.js), on one player's rows (the pipeline) or both players' (`resolveQualifying`, H2H). Applied in
  `playerMatchHistory` (career-history rows, after the first-loss net), at shard write to every cached row
  (`applyQualifyingRule`, the edition = same tournament and level, −16…+5 days, so an edition across 1 January stays one;
  count in `career-history-index.json` `meta.qualifyingRule`), in `fetchPlayerCareerHistory` (Record per tournament, cache
  v8) and in `fetchPlayerTournamentMatches` (the Match analysis Tournament tab, main draw only). Labels only: a qualifying
  row stays counted (TE rules). **Why:** api-tennis filed 2021–23 qualifying brackets under the main-draw key with its own
  words and no `event_qualification` flag; the first-loss net only re-tagged qualifying WINS. Measured 30 Oct on the 733
  deployed career histories: 520 ATP rows (518 in 2021–23) and 1,841 Challenger / ITF rows moved to qualifying, none the
  other way; 0 of the ATP ones matched a Tennis-Data main-draw match; 514 showed in Record per tournament as SF 347 / F 149
  / QF 17 / R32 1 (Ofner, Wimbledon 2021 read "Final" for a qualifying final). **Test:** `tools/test-qualifying-rule.js`
  (the real builders; the 57 H2H golden pairs unmoved; mutants `no-career-pass`, `no-editions-rule`, `no-shard-pass`).
  **The price import too** (`tools/tdarch.py` `mark_rule_qualifying`, ATP only): an unflagged ATP word round before either
  player's first "1/N-finals" round of the edition is `atp-q`, so the daily lower-level import offers it for a price (before,
  the flag filed it as ATP main draw — Tennis-Data's, which lists no qualifying — and none was ever priced). A Challenger
  qualifying match the flag missed was already a lower-level target, so its price does not depend on the label; stored
  archive rows keep theirs (append-only). **Test:** `tools/test-tdarch.py` "qualifying rule".
- **Walkovers (founder 2026-10-22; counting from TEN-312 N2 kept, display N6 reversed): a walkover is neither a win nor
  a loss, for either player, on every surface, the player profile included — and it IS a row.** Canonical text:
  `modal-analysis.md` "Walkovers and retirements — every tab". The career-history files carry every explicitly flagged
  walkover (`walkover: true`, `incomplete: true`): api-tennis `event_status === 'Walk Over'` and archive `W/O` rows.
  Every builder and reader keeps them out of every count on the flag (`r.walkover`), never on the score. A tournament
  history edition left by a walkover given is listed with the round reached. **Test:** a `Walk Over` fixture adds 0 to
  won and 0 to lost for both players on every record surface, and its row is in the player's career-history file.
  A listed walkover row is never Database evidence (odds.md, founder 2026-10-23).
- **Explicit flags only; Tennis Explorer empty scores are resolved (founder 2026-10-22).** TE's `wo` (an empty score)
  is never a walkover by itself. `te-join.js` resolves each such row against our own rows (api-tennis status, TML
  `W/O`) and the pinned Sackmann copy in the store (`sackmann/`, main + qual_chall + futures, checksummed): played →
  counted; walkover → a walkover row; unresolved or disagreeing → `unconfirmed: true`, listed with score `–`, counted
  nowhere. A paired row of ours with an explicit result keeps it (Gasquet d. Verdasco, Buenos Aires 2004, counts).
- **Targets follow our counting (founder 2026-10-22).** Tennis Explorer is the reference for which matches exist, not
  for what TEN-449 excludes. Griekspoor (22 Oct 2026): career 444–286, 2025 32–24, 2025 indoors 5–4.

- **Retirements count as matches (founder ruling 2026-08-04, restated TEN-312 N2 2026-09-28).** An
  **in-match `Retired`** (he quit mid-match) is still a **loss** for the retiree and a win for the opponent,
  marked "ret."; its unfinished set is excluded from set tallies, deciding sets and games/sets lines (H2H
  rule e, `modal-form-h2h.md`). In **price** figures a retirement settles on Pinnacle rules (founder 2026-10-22; `modal-analysis.md` "Retirements in price figures").
  **Test:** a `Retired` loss still adds 1 to lost; a `Walk Over` fixture adds 0 to won and 0 to lost for
  both players, on every record surface.
