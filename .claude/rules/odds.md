# Odds — sources, ladder, cards, close

Applies to any task touching odds ingestion, pricing or odds display.
Hard invariants that apply everywhere are in the root `CLAUDE.md`.

---

## Sources

**Kibl — Bet105 (`feed_source_id` 171). PRIMARY.**
> **Shown as "Pinnacle" (owner 2026-12-07: "just call it Pinnacle").** Members never read "Bet105" on Today's Matches (card price, book
> line, pop-up, Market Signal row), the Odds tab chart row, the Model page row or Dropping Odds. Every Bet105 price a
> member reads there is Bet105 / 0.9956 (`PIN_LIVE_K`; Bet105 = Pinnacle × 0.9956, 3,489 moments 6–31 Oct), applied where
> the page reads the card state, the Live page's in-play price (`livePriceOf`), the Tournaments draw's finished card (`_ocsOf`), the Kibl stream (`_streamNowOver`), the chart shard (`pinLiveChart`) and the
> price history (price-history-box.js) — display only, stored rows keep Bet105's own price. The real Pinnacle feed (Oddspapi) wins wherever it has a
> price; Bet105 is one Pinnacle row, never a second. The Market Signal close tick is the stored Pinnacle close only. Picks, Bet tracker and Sharp Drops: label only (owner 2026-12-07) — they say
> Pinnacle but keep Bet105's own price, book value and P/L (bets are really placed there); Bet tracker shows a stored `bet105` as Pinnacle.
Free, no quota. Sharp book, affiliate partner. Match winner only so far.
**No history endpoint** — uncaptured prices are lost permanently, so the archive must run daily.
Every timestamp is **Kibl insert time, never book-post time** — label it that way everywhere.

> **Sports411 (id 43) is a different book** (sports411.ag, a Bookmaker EU clone), no longer entitled. Its rows keep the sports411 label and are frozen history — never relabelled as Bet105.

**Oddspapi — pinnacle+30 only (founder 2026-09-26, TEN-287 card 89e3671d; bet365 and plain pinnacle 403).**
5,000 requests/month, hard. Metered leg runs every 30 min. The subscription (`/v4/account`) carries `pinnacle+30` and nothing else: `bookmakers=bet365` → 403 "Restricted bookmakers: bet365", `pinnacle` → 403, `pinnacle+30` → 200 (measured 2026-09-26). One book per call — a batch with any non-entitled book 403s in full.
Tests (`test-ten295-chart-books.py`):
- `refresh-odds-history.py` `BOOKS == ('pinnacle+30',)`; both legs (the 3-hourly `main()` and the 15-min `--first-appearance`) write it ONLY to `m.oddsMovement.chart.books['Pinnacle +30s']`, never to `m.oddsMovement.books` (the model's field; "Pinnacle" there is the model's anchor key), and never touch `books`, `capturedAt`, `startTime` or `fixtureId`.
- The bet365-only paths (open-monitor, firstSeenAt OPEN pin, the legacy `books` write) run only while `'bet365'` is in `BOOKS`.
- The bet365 series already in `m.oddsMovement.books` is frozen history (last tick 25 Sep 22:34Z). It is kept and shown as "bet365 (Oddspapi, capture ended 26 Sep)".
- **The fixture map keeps itself current; the bet365 NOW call stays off** (founder 2026-12-11; timing of an existing source, not a new one — the price-source task's kind of change). `odds-capture-loop.sh` runs `refresh-odds.py --map-only` on its 30-min leg behind the 55-min spend guard: `fixture_map()` alone, one `/v4/fixtures` unit only when a board match is unmapped or its miss is over 1 h old, asked of the shared 150/day gate (`oddspapi_budget.py`, job `odds-now-map`) first; never `/v4/odds-by-tournaments`. Why: the 27 Oct switch-off of the bet365 leg also stopped the map's only writer, so the free 15-min sweep skipped every new match (map frozen 27 Oct – 11 Dec). Cost measured on the map's own audit (Oct 2026): ~9 units/day (171 billed runs of 400 over 18.6 days), ceiling ~26/day. **Test:** a new board match reaches `odds-fixture-map.json` within one 30-min leg and its Pinnacle +30s series within the next 15-min sweep; `tools/test-odds-map-leg.py` fails if the map step is switched off with the bet365 call, if a `refresh-odds.py` call without `--map-only` returns, or if the map step spends when the budget gate says no.
- **Dropping Odds opens on Pinnacle's own first price** (founder 2026-12-11, "fix everything" — a price-source change, ruled): the live page re-asks a card's shard until it carries Pinnacle +30s, and the past-days archive reads Pinnacle's captured series (`capture_tick`) before the Bet105 / 0.9956 stand-in, one source per line. **Test:** for a new ATP match whose Pinnacle +30s series we hold, is the Dropping Odds opener (open tab and archive) that series' first tick, at its own time? It must be — `.claude/rules/drops.md`.
- Still on bet365 and out of this rule until their own issue lands: `refresh-odds.py` (card `bet365Now`), `archive-bet365-history.py`, `archive-oddspapi-raw.py` and the post-match archive below — every bet365 call there now 403s.

**The bet365 post-match archive** (TEN-270, founder 2026-09-24/25: "Find a way to archive it straight after the game"; "Separate 15-min job … the live price loop always wins the key"). `archive-oddspapi-raw.py postmatch`, workflow `oddspapi-postmatch.yml`. Tests in `test-oddspapi-postmatch.py`; mutants reproducible with `python3 tools/mutate-ten270-postmatch.py`:
- **Target** = a board card with a result (`past-` id AND a `finalScore`), an oddspapi `fixtureId` in `odds-fixture-map.json`, no object in the bucket, and at least 30 min since this job first saw the result. It is pulled once and saved only when both sides' last match-winner tick is `active=False`; otherwise it is deferred (at most 8 runs, then left to the daily run).
- **Completeness check** (founder 2026-09-25: "30 min, and measure completeness on the first 20 pulls against a +24 h re-pull held outside the archive"). The wait stays 30 min. The first 20 fixtures the job saves get ONE re-pull ≥ 24 h after their pull, stored at `_meta/verify/{fixtureId}.json.gz` — the canonical object is never touched — through the same key gate and 429 rule. `_meta/verify/report.json` holds, per fixture and side: bet365 match-winner ticks pre-start / in-play (split at the card's `startTs`; dash when unknown), first and last tick time, whether every early tick is in the late copy, and ticks only in the late copy (pre-start / in-play). After 20, no more re-pulls. Read it with `oddspapi-postmatch.yml` mode=verify-report (read-only).
- **The daily raw archive yields the key too** (founder 2026-09-25: "Make it yield to the price loop the same way the post-match job does"). Before every `/v4/historical-odds` call `archive` needs `loop_idle()` and, also the :05–:14 window: `DAILY_YIELD_MODE=window`, ruled by the founder 2026-09-25 (`gate`, which drops the window, is available but not in use); when the key isn't ours it WAITS (polling every 20 s) inside its time budget and never exits for it. On a 429 it pauses 60 s and tries the same fixture again (up to 3 times), and the run continues. `keyWaitSeconds` and `http429` are in its heartbeat. Ordering, never-re-pull and the held check are unchanged. Test: section 12.
- **Same path as the daily raw archive** (`object_path()`), uploaded without overwrite; the daily `held_objects()` then skips it. A fixture the bucket holds — in ANY month folder — is never pulled again by either job. If the upload finds a copy already there, that held copy is the record and its ticks are the ones loaded.
- **Trigger: the pg_cron dispatcher only** (founder 2026-09-25: "install the dispatcher and remove the GitHub schedule"). `oddspapi-postmatch-pinger.sql` dispatches `oddspapi-postmatch.yml` at :07/:22/:37/:52 with the Vault secret `gh_postmatch_dispatch_pat` (stored by the founder; the `schema` action of `ten270-stream-now.yml` writes it only when the `POSTMATCH_DISPATCH_PAT` repo secret exists and never deletes or overwrites it otherwise). The workflow has **no** `schedule:`. Any install failure is a WARNING, never a failed schema apply. Test: section 8e / 13 of `test-oddspapi-postmatch.py`.
- **A failed dispatch is a visible alert, never a silent skip** (founder 2026-09-25T00:53Z). A checker job (:12/:27/:42/:57) reads `net._http_response` for the dispatcher's own recorded request ids and alerts on: a non-2xx dispatch in the last 45 min (401/403 = token expired or invalid), no 2xx dispatch in 45 min (once 45 min of history exists), or a pg_net timeout/error/no response after 10 min — at most once per condition per 6 h, plus a `RECOVERED` message. It sends to **the pipeline chat** (Vault `pipeline_telegram_chat_id`, copied by the schema action from the repo secret `TELEGRAM_PIPELINE_CHAT_ID` only when it exists; founder 2026-10-30, `.claude/rules/telegram-alerts.md`), **else the Superbet drop-bot chat** it used before (Vault `ten287_telegram_bot_token` / `ten287_telegram_chat_id`, stored by the TEN-287 bot install; the bot token is always `ten287_telegram_bot_token`). The schema action never writes a `ten287_*` secret. A send is `queued` until the next check resolves it from pg_net (`sent` on 2xx; `failed: HTTP n`, `failed: timeout/error`, `failed: no response` after 10 min). Without the Telegram secrets the alert is recorded as `unsent` and RAISE WARNING'd. `ten270-stream-now.yml` action=verify prints every alert not `sent` in 7 days and exits 1, and also exits 1 unless both cron jobs (`ten270-oddspapi-postmatch-ping`, `ten270-oddspapi-postmatch-check`) exist and are active, or when the alert log is unreadable. Hosts: `api.github.com` and `api.telegram.org` only. Test: section 13.
- **The loop wins the key** — except the Pinnacle archive's post-start / backlog pull (founder 2026-10-14: its own slot, below and in `pinnacle-archive.md`). An oddspapi call starts only (a) inside :05–:14 of a quarter hour with 30 s to spare, and (b) when `loop_idle()` says the odds loop is not using the key: busy if an `odds-now.yml` run is queued/pending/waiting/requested with none iterating, if one completed under 2 min ago, if the iterating run is ≥ 314 min old (its last iteration and the post-step `/v4/account` read), or if its `chore(odds): capture tick` commit is not on main since both the quarter hour and that run's start. Checked before every call; anything unreadable or malformed counts as busy.
- **429:** the first 429 stops the run with exit 0, no retry; the next run resumes. Every 429 is counted in the log and in `_meta/postmatch-last-run.json`.
- **404:** recorded in `_meta/postmatch-state.json`; after 3 runs with a 404 the fixture is not asked for again. Only a not-found reads as "no state yet": any other failure reading that object stops the run without writing.
- **Zero billable calls:** only `/v4/historical-odds` and `/v4/account`; `free_get()` raises on any other path, and the meter is read before and after the pulls.
- **Ticks:** bet365 cards only, into `bet365_mw_ticks` (RLS on, no policy, anon/authenticated revoked) in CARD orientation (`p1`/`p2` via the map's `orient`, checked against the card's names — a mismatch loads nothing), one row per change of price or active flag. Held bet365 cards the daily run archived are projected from the bucket with no oddspapi call.

**api-tennis — Ultra, 2M requests/day. Fallback books + stored close + 9 chart lines (Wave 2, below).**
No timestamps on any price. Refreshes at least every 30 min (vendor-confirmed; measured 26 Sep 03:55–09:13Z: prices moved in batches every ~30 min, 13 of our 64 five-minute polls saw any change). 17 books claimed, 8 usually absent.
Their stored "last odds before start" **is** a usable Close: bet365 agrees with our trusted close to 0.06pp on ATP (n=199) and 0.08pp on Challenger (n=205); every other book sits 0.80–1.48pp away.
Wired as a **dash-filler only** — bet365 only, ATP and Challenger, never overriding an ageable close, labelled no-timestamp/no-lag-check. WTA and team events excluded. It never fills the **completed** Close slot (the card book only, TEN-377); it survives in `_mcCloseOf`, the underway "last price before the off" fallback.

**Tennis-Data.co.uk** — Pinnacle closes, ATP main tour, pre-2026.

**odds-api.io — Superbet + Betfair Exchange, shown to members** (founder 2026-09-26, TEN-287 card 89e3671d: "show them to members now"; the ToS §9 written-consent risk is accepted by the founder). Our recorder `ten287_rec` (pg_cron, 30 s) holds them; the vendor has no history for Betfair Exchange, so that book is **self-recorded, forward only (from 26 Sep 2026)**. The book list is `ten287_rec.config.books` — a slot swap needs no code change. **Since 1 Nov 2026 the account's two slots are Superbet + Polymarket** (Polymarket = `AODDS_BOOKS` group `prediction`, labelled "PREDICTION MARKET" after Sharp and Soft on the Odds tab and the drops box — founder 2026-11-01) (founder: Betfair Exchange removed); the recorder records exactly those (`poly-drops.yml` install). Betfair Exchange's recorded series stop at 1 Nov 03:37Z and are kept as history; a match with no Betfair line does not list the book.

---

## The odds-movement chart (Odds tab) — TEN-295, founder 2026-09-26

- **Chart-only field.** Every chart line is `m.oddsMovement.chart = {books: {label: {p1, p2}}, meta: {label: {source, group, clock, checkedAt}}}`. Test: after a writer runs, `m.oddsMovement.books` holds exactly what it held before, and the model's price for a fixed fixture is byte-identical (`test-ten295-chart-books.py`).
- **Books, labels, groups, clocks** (writers: `refresh-odds-history.py`, `build-chart-books.py` every 15 min in `odds-capture-loop.sh`):

  | Label | Group | Source | Clock |
  |---|---|---|---|
  | Pinnacle +30s | Sharp | Oddspapi `/v4/historical-odds` (stored label; shown on the page as "Pinnacle +30s (Oddspapi)") | book tick |
  | Bet105 | Sharp | Kibl `chart_bet105_history(card_key)` — for EVERY board card: its selected Bet105 fixture, else its only Bet105 fixture (two or more → none), never one the orientation guard dashed; same rows and naming as the price-history box, pre-match only | Kibl insert |
  | Superbet | Soft | odds-api.io via `chart_book_series()` | vendor updatedAt |
  | Betfair Exchange (recorded by us) | Sharp | odds-api.io, back price, polled by us every 30 s | recorded by us |
  | any other `config.books` entry | Soft | odds-api.io | vendor updatedAt, labelled "<book> (odds-api.io)" |
  | Pinnacle (api-tennis) | Sharp | api-tennis `Pncl`, via `chart_apitennis_series()` (Wave 2) | seen by us every 5 min |
  | Betano, 1xBet, BetVictor, Betfair Sportsbook (api-tennis), Marathon, bet365 (api-tennis), Sbobet, William Hill | Soft | api-tennis `Betano`, `1xBet`, `BetVictor` (alias `Victor Chandler`), `Betfair`, `Marathon`, `bet365`, `Sbo`, `WilliamHill` (Wave 2) | seen by us every 5 min |
  | bet365 (Oddspapi, capture ended 26 Sep) | Soft | legacy `m.oddsMovement.books.bet365` | book tick; checkedAt = `capturedAt` |
  | any other legacy `books` key (e.g. `Pinnacle`) | by name | legacy, always shown as "<key> (Oddspapi)" | book tick |

- **Coverage (founder 2026-09-26, TEN-295: "compare all bookmakers side by side … fix it for every match"). Test: every configured book is attempted for every board card.** Found on Damm v Hurkacz: Oddspapi and odds-api.io both list "Damm Jr, Martin", and the join keyed on "jr" (27 Oddspapi mapping misses since 24 Sep). The chart JOINS use `chart_series.join_key` = `name_key` after stripping a generational suffix (Jr, Sr, II, III, IV), in the Oddspapi fixture join (`refresh-odds-history.orient`, also used by the fixture mapper) and the odds-api.io join. `ten225_names.name_key` itself — the card-state key the page mirrors — is unchanged. The recorder RPC returns singles of ANY league (a doubles pair "A / B" is excluded); the tier filter dropped the Laver Cup exhibition.
- **odds-api.io join to a card:** both surnames (`chart_series.join_key`), either orientation, card date ±1 day of the vendor start, unique on both sides (two board entries with one event key are one card). Ambiguous or none → skipped and counted in the log. p1/p2 follow the card. Pre-match only: a tick counts while the vendor says `pending` and before the event's first non-`pending` sighting on any book. A pair with a side below 1.01 or an overround over 20% is a suspended market and gives no point.
- **checkedAt** is never later than the source's own read: odds-api.io = the recorder's last HTTP 200 poll of that book; Bet105 = the Kibl poller's last OK sweep; Pinnacle +30s = the run's successful read. Capped at the event's first live sighting and at the line's start cut. It only moves forward.
- **Start cut (review 2026-09-26):** every chart line ends at the card's ACTUAL start — `odds-card-state` `startTs` — else the source's scheduled start (Oddspapi fixture `startTime`, odds-api.io `start_at`). Exception: **Bet105** has no scheduled fallback — it is cut at `startTs` only, exactly like the price-history box it mirrors. No point after it is ever written, held points included (`chart_series.card_start` / `put_chart(cut_at=)`). Test: a Pinnacle +30s tick, or an odds-api.io tick before the vendor's live flip, after the start is not in the chart. On a late start the scheduled fallback can drop real pre-start points — a missing point, never an in-play one.
- **Completed cards:** the 3-hourly Oddspapi leg captures a completed card only when it holds no movement at all (a card with the frozen bet365 series is not re-targeted, so no new fail-loud exits). The free 15-min sweep instead checks every completed, mapped board card ONCE for Pinnacle +30s (after the upcoming work, inside the same wall clock), cut at its start. A completed Bet105 card is read until one read lands at or after its start, then never again.
- **Verdicts (a checked book with no line):** written as `meta` without `books` — never a zero, never another book's price. **"Not priced" is claimed only when the source was checked AND matched this card** (review 2026-09-26: a failed join must never read "not priced" — Damm Jr v Hurkacz would have). Pinnacle +30s: a 404 on the joined fixture → not priced; the fixture mapper's miss → note "no Oddspapi fixture matched" (our join's verdict; re-checked once the mapper finds the fixture). odds-api.io books: every configured book on every card — joined event without that book → not priced; no recorded event joined → note "no recorded event matched"; a card dated before the recorder began (2026-09-26) → note "not recorded — our recording began 26 Sep". No successful check time → the page says "not checked yet". Bet105: a matched Kibl fixture with no pre-match rows → not priced; no Kibl Bet105 fixture resolved for the card and no stream rows → note "no Bet105 fixture matched", or "2+ Bet105 fixtures matched — ambiguous" when two or more unselected candidates exist. The pipeline ships a verdict-only chart in the shard.
- **api-tennis books — Wave 2 (founder 2026-09-26: TEN-295 comment d5bf3dda, cards 78ec4dd2 + 31e4beef; staged, installed only after the founder approves the 27 Sep 04:15Z reliability report).** Tests in `test-ten295-chart-books.py` section 7:
  - **Which books:** all 9 above, match winner (`Home/Away`) only; any other book api-tennis returns is not charted. **Joined by event key** (`match_key` = the card id's api-tennis event key), never by name. Home → the card's p1, Away → p2 (the pipeline builds both from the same feed).
  - **Stored labels carry their source** so no two chart keys collide: "Pinnacle +30s" (shown in tooltips as "Pinnacle +30s"; `AODDS_ALIAS` maps it to "Pinnacle +30s (Oddspapi)", and the drops page and older shards keep the stored key), "Pinnacle (api-tennis)", "Betfair Exchange (recorded by us)" vs "Betfair Sportsbook (api-tennis)", "bet365 (api-tennis)" vs the legacy "bet365 (Oddspapi, capture ended 26 Sep)"; any other legacy Oddspapi key → "<key> (Oddspapi)". The Odds TAB shows the plain bookmaker name only (TEN-303, below).
  - **Our clock, "first seen" honesty:** a point is the first poll at which WE saw that pair, never when the book posted it. `meta.firstSeen` = the line's first point; the source line reads "api-tennis · seen by us every 5 min · first seen <day time>". **Nothing before 26 Sep 03:55Z** (`APITENNIS_SINCE`): the collector chain was down 22 Sep 12:42Z → 26 Sep 03:45Z. A card before that reads "not recorded — our recording began 26 Sep".
  - **Gaps are recorded** (measured 26 Sep: 134 pre-match removals that came back, on 34 matches, median 50 min, max 5 h). A `removed` row on either side, or a pair failing the price guards (a suspended market), opens a gap `[from, to)` in `meta.gaps`; it closes at the next poll with a quoted pair that passes the guards. A gap still open (`to` = null) = the book is not in api-tennis's feed now (we cannot tell whether the book pulled it or the feed dropped it — measured 26 Sep: Betano left the feed 3 times in 4.5 h on Zverev v De Minaur): the row reads "not in feed since HH:MM", no Now, never best. Any interval of > 15 min between two OK heartbeats (collector down) is a gap for every line already open. The gaps are data, not drawing: they set the "not in feed since" status and block no-vig pairing, but the Odds tab's charts draw ONE step line straight through them (founder 2026-09-27, TEN-303 1a — see the Odds tab Lines rule; the old overlay chart that broke at gaps is gone); the Key Factors mini-chart never picks a book with a gap. A book out of its feed now is not counted in "X of 13 books priced".
  - **Pre-match only:** cut at the card's start (`startTs`, else the scheduled `date`+`time` read in api-tennis's **account zone, Europe/Berlin, DST-aware** — the same rule as the page's `cardStartMs()`; read as UTC the cut lands ~2 h into the match, a fixed +02:00 is 1 h off after the 25 Oct change) and at the event's first `event_live` row from ANY book.
  - **Collector (`tools/ten216-supabase-collector.mjs`):** a poll's quote state is committed only after its change rows landed (a failed insert is re-sent by the next poll, never lost); a 409 retries its chunk row by row. A run in which no poll succeeded, or whose last 3 polls failed, exits **4 — red**, and still hands off (only 2 and 3 end the chain).
  - **Outage alert** (founder 2026-09-26, comment 5dafce2b item 4; `ten216-collector-watchdog.sql`, pg_cron `ten216-collector-watchdog` every 10 min). Test: when neither a change row nor an OK heartbeat has landed for > 60 min (> 120 min until the first OK heartbeat exists — change rows alone go quiet for up to ~60 min), in season (off-season = 1–26 Dec UTC), one Telegram alert goes out, repeated every 3 h while open, then RECOVERED. Channel: the pipeline chat once Vault holds `pipeline_telegram_chat_id`, else the Superbet drop-bot chat (Vault `ten287_telegram_*`) — founder 2026-10-30, `.claude/rules/telegram-alerts.md`. Every send lands in `ten216_watch_log` with its channel and is resolved against pg_net (`sent` / `failed: …`); no secret → `unsent` + WARNING. The install is not wrapped in an error-swallowing handler.
  - **checkedAt** = the collector's last OK poll (`ten216_test_polls` heartbeat, one row per poll, written only after that poll's change rows landed; before the heartbeat exists, the latest change row — a true lower bound), capped at the cut.
  - **Verdicts:** event has rows but not this book → "not priced for this match"; no row at all for an event inside the collector window (today..+2 days) → "api-tennis lists no odds for this match"; beyond the window → "not checked yet".
- **The Odds tab — TEN-303 (founder brief 2026-09-27; locked Claude Design handoff 15, `Odds Tab - Spec.md`).** `buildOddsSection` / `aOddsRowsOf` in `bsp-consult-dashboard.html`; tests `test-ten303-odds-tab.mjs` (executes the renderer) + `tools/test-ten303-mutants.js` (each test must fail on its mutant).
  - **One row per bookmaker, plain name.** Test: no row name carries a source ("(Oddspapi)", "(api-tennis)", "+30s"); rows, groups and source order are the one config `AODDS_BOOKS` — Sharp: Pinnacle (Pinnacle +30s, else Pinnacle (api-tennis)), Betfair Exchange (SHARP — final, founder 2026-09-27 comment fdf4bb3f), Bet105; Soft: bet365 (bet365 (api-tennis), else the legacy Oddspapi capture), Betfair (= Betfair Sportsbook), Betano, BetVictor, 1xBet, Marathon, Sbobet, William Hill, Superbet, Napoleon Sports BE (its odds-api.io line, "Napoleon Sports BE (odds-api.io)"; founder 2026-11-05). Group assignments are the founder's call — moving a book is an edit to that object. A source no row maps joins the row whose name it starts with ("Pinnacle (Oddspapi)" → Pinnacle, as its last fallback); any other gets its own row under its label (never dropped).
  - **Never splice sources.** Test: every tick of a row (open, now, move, pop-up) comes from ONE source — the first in its list with a pre-match price for this match; the other one, if it has data, is the tooltip's ALSO line.
  - **Pairing.** Each source stores one change-only series per player; a tick pairs the side that moved with the other side's last price **from the same source** at or before it. No pair before both sides posted or inside a gap → that tick has no margin and no no-vig price (never the last one reused). Margin = 1/a + 1/b − 1 on the latest pair, 1 decimal, **on the book's own prices (Pinnacle's 3 decimals), never the 2-decimal prices the row prints** (founder TEN-383, 2026-10-04: 1.423 / 3.06 reads 3.0%, though the printed 1.42 / 3.06 give 3.1% — it is the margin the book actually charges). Test: `test-ten303-odds-tab.mjs` §6.3, Pinnacle 2.35 / 1.657 → "2.9" (the printed 2.35 / 1.66 would read 2.8). No-vig price = 1 / ((1/p) / Σ(1/p)); both players sum to 100% on every paired tick.
  - **Stale** = an open gap (not in its feed now), or — on an upcoming match — `checkedAt` older than 60 min. Test: NOW and MOVE read "—" in `label`, the margin line reads "no recent data", the row is never green and is in neither n nor N of STEAM; the row still opens the pop-up. A completed/started match is never stale by the 60-min rule. Order inside a group: live, then stale, then no-data (config order within each).
  - **Before the lazy shard lands** the table shows "Loading bookmaker odds…" — no verdict rows, no reduced view.
  - **No line = the book is not listed** (founder TEN-380 review, 2026-10-04 — replaces the dash row with its verdict: a book with no odds for this match is hidden like an unrecorded market, ruling 15; its SHARP / SOFT label goes with it). A card with no line at all keeps the reduced view above one line "No bookmaker has odds for this match yet." The verdicts stay in the shard (writer's note, "not priced for this match", "not checked yet") for the pop-up and the logs. Test: `test-ten303-odds-tab.mjs` "no line: the book is not listed".
  - **Best price** = highest displayed NOW per player among live books (ties all count). It is **neutral** — white bold mono like every price, no green, no outline (founder R4/R6.1, TEN-376); only the clicked Per-book row is marked (`--inner` + `--edge-10`). PRE-MATCH tag = FAV-badge treatment. Movement chart: line only, no area fill.
  - **TEN-380 table (founder's locked reference, 2026-10-03).** ONE flat panel (`--card` + 1px `--edge-6`, radius 14); header option A: per player one block over his two columns, the name centred on a `--line` hairline exactly as wide as "Open → Now" + "Move". Rows: "open → now" (open mono 11 grey, now 14/700) and **Move** = (now − open) / open on the DISPLAYED prices (the column a member reads, as STEAM), 1 decimal, "▲ x.x%" `--pos` / "▼ x.x%" `--neg`; a genuine zero reads "0.0%" grey; no open or no now → "—". No per-row sparkline. SHARP / SOFT caps `--text-label` 800, no rule. Row hover white 3%, no edge. A legend line "Open → now per book, move in percent. Click a book for its odds movement." (never the reference's "lifted price" clause — nothing is lifted). Header = one row: PER-BOOK MOVEMENT caps, a rule, the STEAM chip, meta "Match Winner · N books · as quoted|no-vig" (N = books quoting now). Tests: `test-ten303-odds-tab.mjs` "TEN-380 table" + §6.2 (Move values) + Q10.
  - **STEAM** shows only when at least `AODDS_STEAM.minBooks` **and** `minShareOfN` × N books moved the same way on one player (largest count wins). **A book counts toward n only if its move |now − open| / open ≥ `AODDS_STEAM.minMovePct`; below it the book still counts toward N.** **Shipped values (founder pick 2026-09-27, TEN-303 question card, from the 9-cell grid): X = 5%, 3 books, no share-of-N floor.** The move is measured on the **displayed** prices (2 dp, 3 dp below 1.10), not the raw feed prices (founder pick, same card), so the chip always agrees with the OPEN/NOW a user reads on the row. Tests: 5 live books each 1.40 → 1.45 (+3.6%) show no STEAM at the shipped config; 1.40 → 1.48 shows "5 of 5 books drifted"; three books at +5.7% and two below show "3 of 5"; 1.40 → 1.4695 (raw +4.96%, displayed 1.47 = +5.0%) counts. At X = 3%, 5 books each 1.40 → 1.41 show no STEAM (ruling fdf4bb3f). N = live books with an open and a now; stale books are in neither n nor N. Read on the **as-quoted** prices in both price modes (stripping the margin can flip one book's direction, not the market's). Text "{n} of {N} books {shortened|drifted} on {player}" — in the chip's shared tooltip (`data-aotip`), never printed beside it (TEN-380). Not clickable (`cursor:default`). Changing X or the threshold is the founder's call; re-measure with the real renderer (`tools/ten303-odds-harness.mjs`), never a re-coded rule.
  - **Markets (TEN-380 / founder Q10, 2026-10-03):** the reference's tile shape — name + book count, per side a caps label (surname initials; Over / Under, Yes / No, 2-0 / 2-1 for those markets), the price and its move. **Only `recorded: true` markets render a tile; unrecorded markets are HIDDEN** (config order kept in `AODDS_MARKET_TILES`; a market turns on there). Test: §6.4 Q10 in `test-ten303-odds-tab.mjs` (only Match Winner renders; selecting a hidden market changes nothing). **The Match Winner tile = the CARD's one book** (`_ocsOf`; its Now — the Kibl stream where newer, `_streamNowOver` — and Now − that same book's Open, true minus, 0.00 grey; a finished match shows the book's Close; a leg below 1.01 or no card row → "—"), never the table's best price. Test: Q10 in `test-ten303-odds-tab.mjs`.
  - **Lines:** `AODDS_LINE_SHAPE` = `step` (default; step-after, holds until the book re-posts) or `monotone` (monotone cubic). Never the spec's Catmull-Rom. Test: no drawn point leaves [series min, series max]. **A chart draws exactly the stored prices** (founder 2026-09-27, TEN-303 comment 2b0ef96f, 1a): every vertex is a price we caught, at display precision (`aOddsFmt`, the NOW column's rounding; change-only after rounding); between two caught prices the line holds flat (step-after, the shipped `AODDS_LINE_SHAPE`) — ONE line, no break at a feed gap, nothing interpolated or smoothed (the `monotone` option is a founder-only switch, off); it runs from the source's first tick to its last check (`checkedAt`, capped at the start), never past it. Gaps still drive the stale status and the no-vig pairing, never the drawing. **A book out of its feed holds its last caught price flat to the last check** (founder card 9e0ac649, 2026-09-27: "keep") — it does not stop at the "not in feed since" time. Test: a row with an open gap draws its line to `checkedAt`. Tests: a series with a 3-hour no-change span and a 2-hour feed gap draws one M and one flat H; every plotted y is a stored price at display precision (mutants: interpolate, break, raw price). The pop-up x axis is real time (5 labels evenly spaced in time); y steps [0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5].
  - **Pop-up** line 2 = "Odds movement · Decimal odds · as quoted|no-vig · since {first tick}"; HIGHEST / LOWEST from the real series (earliest on a tie); the % change is **the row's own Move** (`aOddsMovePct`: open → now on the displayed prices, 1 dp; a 0.0 reads "0.0%" grey, unsigned) — a row reading 0.0% can never pop up +0.1% (founder TEN-380 review 2, 2026-10-04; test "review 2: the pop-up Move % = its row's Move %"); a stale book shows its last price and "last seen {time}" instead of a % change (true minus on a negative change); one book tab per row with a line, table order. TEN-380: sheet `--card` + `--edge-10`, ✕ on `--line`; player panels `--card` + `--edge-6`, no square; Opening / Highest / Lowest tiles `--inner`, no edge, every value `--text`; the bookmaker row is a darker track; a day strip under each chart (one segment per member-time-zone day, named by the day at its middle, a < 2% sliver merged). **Chart (founder Q2, 2026-10-03):** player A's line `--bar`, B's `--white-bar` (blue → white = the multi-series order); dotted horizontal guides only (`--viz-guide`, dash 2 6); no area fill, no vertical day lines; the step line stays. Test: "Q2: odds pop-up chart" in `test-ten303-odds-tab.mjs`.
  - **Tooltip** (the only tooltip on the tab; no native `title`): one delegated element (`#aoddsTip`, z 70, 250 ms, hover + keyboard focus; since 2026-09-29 it IS the modal's one tooltip component, class `elotip-pop ma-tip-float` — the design's `.elotip-pop` look, `modal-analysis.md` DoD item 8) on the book cell, the pop-up book name, the pop-up tabs, the OPEN header and the disabled tiles. Lines: SOURCE, CHECKED (only where the clock states a cadence), FIRST SEEN, LAST PRICE, STATUS (Live `positive` / Not in feed since · No recent data `negative`), MARGIN, ALSO. A missing field is skipped, never guessed. ALSO reads `<feed> · <status>` — the other source by its feed name, e.g. "api-tennis · not in feed since 02:46" (founder 1c), in the same label/value styling.
  - **The Market / No-vig hints use this shared tooltip (`data-aotip`), never a native `title`** (founder Q23, 2026-09-30: odds.md wins over the old `modal-analysis.md` native-title example, which is deleted). **The footnote keeps "Hover a book for its source."** (founder Q24, 2026-09-30). Test: `test-ten303-odds-tab.mjs` "Q23" (mutation: a native title on a hint) and the footnote text check.
  - **Times** use the member time zone (`newsTz()`, browser local when unset), stamp "26 Sep, 17:52".
  - **Colours** = foundation tokens (TEN-376, `.claude/rules/foundation.md`): every `AODDS_C` value is a token of its role — text/lines/surfaces by README §1–§4, the BOOKS tag text white, the STEAM chip `--selected` + `--edge-16` with white caps (founder U2.5), best price `--pos`, scrim `--backdrop`, pop-up shadow `--shadow-pop`, tooltip `--shadow-menu`; edges 1px. **Players (D4):** both neutral — both names `--text` (TEN-380, as the reference and the modal header); the pop-up chart lines A `--bar`, B `--white-bar` (founder Q2). Test: `test-ten303-colours.mjs` checks each role's token.
  - **Missing price = `AODDS_DASH` (U+2014, the design's DASH), defined once** — NOW, NET, margin, pop-up header, stat boxes, opening & closing strip. Test: no value dash literal in the tab's functions; a stale row's NOW/MOVE are U+2014 (mutant: U+2013).

---

## Book names

Vendor-confirmed abbreviations: `Sbo` = SBOBET, `Pncl` = Pinnacle, `Victor Chandler` = BetVictor.
Expand at **display only**; identity tests use `canon()`, never the display name.

**Always normalise before comparing across sources.** A literal match once reported WilliamHill (244 fixtures) and Pncl as absent books.

---

## Book ladder — TWO ladders, and which one decides the card

**1. The card ladder (`odds_card_state.book_rank`) decides which book a card shows.** It is set in the database, not the page:

> **Bet105 / Kibl (rank 1) > bet365 via Oddspapi (rank 2) > bet365 via api-tennis (rank 3) > other api-tennis books (rank 4)**

Rank 2 is `source = 'oddspapi'`, whatever book its `oddspapi_line_summary` row carries. Oddspapi is **Pinnacle +30 only** since 26 Sep 2026 (bet365 403s), so new rank-2 rows are `pinnacle+30`; bet365 rows there are frozen history (last tick 25 Sep).

Bet105 is the **top** of this ladder. Test: for any fixture `odds-card-state.json` covers, the book it names is the one the card shows.

**2. The `matches.json` ladder** orders api-tennis books only, and only where the card state does not cover a fixture:

> bet365 > Superbet > Betano > Unibet > William Hill > Betfair > 1xBet > Pinnacle

SBOBET, Marathon and BetVictor rank **below every unlisted book** — SBOBET carries the widest margin measured (11.61%) and must never win a card on coverage alone. bwin is out. (Bet105 and Sports411 never appear on this ladder; they are not api-tennis books.)

---

## Card rules

- **One book per card for Open, Now and Close** (founder TEN-377, 2026-10-03, card 0b990217 — replaces TEN-295's "the completed Close is Pinnacle's"). *Exception (founder 2026-11-09):* once Oddspapi's own Pinnacle close is held for a finished match, the whole card switches to Pinnacle (Open and Close both Pinnacle's, still one book) — `todays-matches.md`. Open, Now and the completed Close come from the card's one book; the hover names that book on each. Test: every selected row of a match names one book (the publisher drops a match whose rows disagree, and counts it). The completed Close is `_mcCardCloseOf`: the card state's close for the card book, else the TEN-124 `closingOdds` only when it names the same book as the Open — never another book, never the api-tennis J close; a missing leg is a grey "—" and the Move stays empty. The Move % is measured on every row with both legs (vendor-pinned open excepted, TEN-198). Pinnacle's close shows only as the odds pop-up's "Pinnacle close" line and the Match analysis Odds tab's Closing row. Test: `test-ten253-close-display.mjs`, `test-ten225-j-close.mjs`.
- **The whole-card book switch** (TEN-253, founder 2026-09-23) — `switch_tier()` in `ten225-kibl-card-state.py`. Books are tried in card-ladder order; the first book at the best tier wins **all three slots**:
  - **Completed:** (1) the highest-priority book with a **within-60 Close** on both sides, else (2) the highest-priority book with an **older last-seen Close** on both sides, else (3) the highest-priority book with anything, Close dashed.
  - **Upcoming:** (1) the highest-priority book with a current, non-suspended Now on both sides, else (2) the highest-priority book with anything, Now dashed. An Open is not part of the test. A Now is **suspended** when either leg is below 1.01 (incl. Kibl's 0.000 marker) or the pair's overround is over 20% — the same test the page applies, so a suspended Now switches the card instead of dashing it (the Baez case).
  - Priority is the order complete books are tried in, never a reason to dash. A dash means no book could fill that slot.
- **The card carries no status line; the price-history box carries book, time and history** (TEN-270, founder 2026-09-24T10:16Z — supersedes "every pre-match Now shows its book and its time on the card face" and the one-line native tooltip). Tests:
  - **No `.mc-nowsrc` line on any match card.** (Card grid alignment: `.claude/rules/todays-matches.md`.)
  - **Hover (or tap on touch) opens the "Odds movement" pop-up** (`price-history-box.js`): the price on an Upcoming card; the **Open or Close** on a Completed card (founder TEN-377 Q2). The hovered price takes `--inner`. 312px wide, right edge 6px past the price; 8px below it, or 8px above when less than 420px remains under it; stays open while the pointer is on the price or the pop-up, closes 140 ms after leaving both; tap outside closes it. No native `title` on card prices (`mcTitleAttr` writes `data-pt`). Test: `placeAt` + `PRICE_SEL` in `test-ten270-price-history-box.mjs`.
  - **Pop-up, top to bottom (TEN-377 README §6.1, design 1a; founder Q2/Q3 2026-10-03):** "Odds movement" caps + the card's book · open → now (Completed: open → the book's close) in mono, change % = the page's `mxMovePct` (1 dp, true minus, `±0.0%` at zero; on an Upcoming card only when the card's `_mcOpenNowPair` exists, so the pop-up never shows a % the card's Move column dashes — TEN-403), "N moves" (= ledger rows; omitted while loading or after a failed read) · Completed only: `Pinnacle close 1.84` on one mono line (TEN-295; dash when none) · note line (founder TEN-403 R1 nit, 2026-10-09, replaces TEN-377 rev2 item 2's `Updated 13:22 · Bet105 · from 02 Oct`): none on Upcoming or on a Completed card with a recent close — the head names the book, the foot the opening time; only a Completed card whose close is older than 60 min carries one grey 11px line `Close seen 2 h 22 min before start · Bet105` (TEN-253 disclosure) (age = the actual start minus the close's card-state sighting `closeTs`); no cadence wording · **ledger** newest first, max 236px, scrolls: `DD.MM. HH:MM` in the page display zone (`newsTz`), bold price at 2 dp (a row whose displayed price repeats the row before is not listed), move vs the previous listed price signed to 3 dp (`+0.014`, `−0.002`, `±0.000`) `--pos` / `--neg`; the top row has the `--wash-5` wash — on a Completed card the ledger ends at the card's Close (`closeTs`), so its top row IS the close on the card and in the header (stream ticks recorded after that sighting are not listed); gap rows `No data from – to` in grey, no move, no wash · **Opening** pinned at the foot (the card's existing Open, first sighting wins); its time is the card state's `openTs`, else `openingOdds.seenAt`, else a dash. "now" is the card face's price — one figure with the card, the tile and the sort (founder TEN-403 R1 item 1, 2026-10-09); a later recorded tick shows only as the ledger's top row; no card price → the newest tick. No status dot (S3). Empty / failed states are centred grey text: `No price history yet`, `Price history unavailable`, `No price change recorded`, `No price history for this book`. A first history row at the Open's price is not a move and is not listed, whatever its time.
  - **Sources, per book and state** (founder 2026-09-24T23:09Z for bet365). Test: `PriceHistoryBox.cardData(m).source` in `test-ten270-price-history-box.mjs`.
    - **Bet105:** the `price_history(card_key)` RPC (poller archive + stream, deduped on side + Kibl time + price). Loaded on open, one card, cached for 60 s.
    - **bet365 upcoming** (no result, not live, and before `cardStartMs(m)`): `m.oddsMovement` as stored in the lazy odds shard `odds/{eventKey}.json`, every distinct price the 15-min capture sees at bet365's own tick times. The box reads the shard itself, cached for 60 s (not the page's session memo). A shard that can't be read says `Price history unavailable`; no shard or no series says `No price history yet`, never `No price change recorded`. An underway bet365 card (past its start, no result) is not upcoming: the shard isn't cut at the off.
    - **bet365 completed:** the post-match archive — the `bet365_history(card_key)` RPC over `bet365_mw_ticks`. It never falls back to the shard. Tests in `test-ten270-price-history-box.mjs`: a completed bet365 card has source `archive` (never `shard`); an underway bet365 card reads neither; not archived (`stored` 0) or the database selects another book, or the card key is not fed by exactly one oddspapi fixture (`fixtures` ≠ 1) → `No price history for this book`; archived but no start → `Start time unknown — history not shown`; a failed read → `Price history unavailable`, never an empty history. A suspended tick (`active` false) or a price below 1.01 is never a row.
    - **bet365 archive rows end at the start in the database too:** `bet365_history` returns rows only when the card's selected book is bet365, exactly one oddspapi fixture feeds the card key, and `odds_card_state.start_ts` is known — and then only rows at or before it. Test: `schema_faults()` in `test-oddspapi-postmatch.py`.
    - Any other book: `No price history for this book`.
    - Everywhere: same-price re-inserts are not changes. Never interpolated; a missing value is a dash.
    - **History ends at the card's start** (`odds-card-state` `startTs`, the clock the Close is judged against): no row after it, and a gap is cut at it. A vendor row inserted after the off without a live flag never shows above the Close. A card with no `startTs` (no live start recorded) is not cut; it never falls back to the scheduled time, which would drop real rows before a late start.
- **The card-state key's date is the CARD's date** (TEN-270, founder 2026-09-24T10:16Z). `odds_card_state.match_key` = `DATE|a|b` where DATE is the board card's `date` (api-tennis, UTC+2) — never a vendor start time (Kibl's `scheduled_start` is UTC and sometimes a provisional listing hours away; oddspapi's start likewise). Both writers re-key with `ten225_names.rekey_rows_to_board()` before their upsert: exactly one board card with the same surname pair within ±2 days → its key; none → the vendor key stays (re-keyed once the card appears); two or more → kept and counted `rekey_ambiguous`, never guessed. Test: for every board card, the page's `ocsKeyOf(card)` finds its `odds-card-state.json` entry (`test-ten270-date-key.py`). The archive (`kibl_fixtures.match_key`, `kibl_line_observations`) keeps the vendor's own key.
- **UPCOMING and UNDERWAY:** Open + Now. **COMPLETED:** Open + Close. A Close column never appears on an unfinished match.
- **Decimals: every price at 2 dp, open included** (founder TEN-403 R1, 2026-10-09 — replaces the TEN-225 rule "3 below
  1.10 where the third is non-zero"): `mxOddsTxt` and the odds pop-up's `fmtPrice` print `toFixed(2)` — `1.092` reads
  `1.09`. The pop-up's tick deltas stay at 3 dp; model-derived numbers are not touched. Test:
  `test-ten225-price-format-and-filter.mjs`, `test-ten270-price-history-box.mjs` (1.092 → 1.09), `test-ten403-matches.mjs`.
  (The Match analysis Odds tab's `aOddsFmt` still prints 3 below 1.10 — not covered by this ruling.)
- **Header** (ruling A; TEN-403 R2 2026-10-09 withdrew R1's `Live · updated`): the live column shows the OLDEST price on
  the board (`Live · oldest odds` / `odds from … or older` / `loaded`); the sentence tail ends at the zone — `todays-matches.md`.
- **Biggest market move re-orders, never filters** (TEN-403, replaces TEN-225 item 5): biggest shortening-side drop first (CHANGES_2026-11-11 B4), `—` (no measurable same-book pair) last, every card kept — `.claude/rules/todays-matches.md` → Move view.
- **No scoreline row on an upcoming card** unless the feed actually said something (live score, suspension, Retired/Walkover). No UNDERWAY chip, no INTERRUPTED chip — they break card symmetry and duplicate the score line.

- **Kibl stream → live Now** (TEN-270, founder 2026-09-24). Tests:
  - **Join (ruling 1):** a stream fixture joins a card when both players match (either order) and it is the ONLY such Kibl fixture within ±24 h of the card's start. A player matches (name ruling, founder 2026-09-24) when the card's FULL surname is the tail of Kibl's name — compound surnames whole: 'C. Ugo Carabelli' never matches 'Carlos Carabelli', 'P. Carreno Busta' never matches 'Pedro Busta' — and the card's first initial matches ANY of Kibl's given names ('D. Vallejo' = 'Adolfo Daniel Vallejo'). No initial or no given name is not a conflict. Code: `card_join.same_player()`. Two or more → neither, logged with names. Clock time is never a match condition — Kibl lists some matches at the day's first session, hours before the slot. Routing-key league is a cross-check only. Code: `kibl-stream/card_join.py` `pick()`.
  - **Pre-match only:** `betting_type_id` 1, `is_live` false, market 1, segment 1. In-play rows and 0.000 suspension markers never become a Now or a history point.
  - **Closing point:** the worker stops a card when our board marks it live or finished — not at its scheduled time.
  - **One book still:** the stream replaces a card's Now only when the card's SELECTED book is the stream's book, and only when its Kibl time is newer than the poller's. It passes the same suspended-pair test as every other Now. Test: a bet365-selected card never shows a Bet105 stream Now.
  - **Browser access:** the page reads `kibl_now_card` (prices) and the heartbeat row of `kibl_now_price`, with the publishable key, SELECT-only; `kibl_now_history` is not readable from the browser. Verify with `ten270-stream-now.yml` action `verify`.
  - **Realtime cost (founder 2026-09-24T08:58Z).** Tests, each in `test-ten270-now-stream.mjs` / `kibl-stream/test-now-worker.py`:
    - **One message per change:** only `kibl_now_card` (one row per card, both sides, each side with its own Kibl time) is subscribed to by the page; `kibl_now_price` stays published only until the `unpublish-price` action (after old-client tabs reload), then leaves the publication. The worker holds a card row `COALESCE_S` (1.5 s) after the first side moves so both sides ride in one row.
    - **Hidden tab = no subscription:** on `visibilitychange` to hidden the channel is left, the socket closed and the backstop stopped; back to visible, the table is re-read and the channel re-joined.
    - **"● live" means this page is receiving:** fresh heartbeat, broker connected, writes landing, tab visible AND the Realtime join acknowledged. A paused, refused or unjoined page shows the price with its real time, never "● live".
    - **Scope = pre-match cards ON SCREEN (founder 2026-09-24T10:16Z):** read from LAYOUT at each check (`getBoundingClientRect`, viewport ±150 px) — never from remembered observer state, because `renderMatches()` replaces every card element (the first viewport build, 3d6c5793, looped on exactly that and was reverted). Scroll, resize and list mutations trigger a check. A change after member input (wheel/touch/key/click) re-joins at once; a data-driven one is spread over 0–5 s. A repaint with the same cards on screen never leaves or re-joins; no re-scope while a join awaits confirmation; `● live` is judged on the keys actually joined. No card on screen → the channel is left (the socket stays open with heartbeats).

---

## Price guards

- **Missing = dash.** Never zero, never a plausible default, never a price from another book.
- **An upcoming match shows the card's pair on every page** (founder 2027-01-02): the Players card chip, the modal header
  and the H2H tab's Today all read `_mcNowPair` (price and book), never `m.bestOdds`. **Test:** `test-ten384-landing.mjs`
  (the chip ignores a different `bestOdds`), `test-ten263.mjs`.
- **Suspended market:** overround > 20% suppresses and falls through the ladder. Dash only if every book is suspended.
- **Price floor:** strictly below **1.01** is suppressed. 1.01 itself is a real book minimum (1xBet, and a bet365 open). Marathon's 1.00 is a placeholder. bet365's 1.001–1.008 are genuine but extreme.
- **A 0% move requires two real observations.** A single sighting rendered twice is not a flat market.

---

## Archive identity (Tennis-Data names) — founder 2026-10-22, containment
Tennis-Data names a player only "Surname I.". One gate (`td-identity.js`) decides every join, for market edge, match
closes, odds performance and started-evidence.
- **Test:** a name that more than one real player ever fit (our store, or `ambiguous-archive-names.json.gz` built from
  Tennis Abstract by `tools/build-ambiguous-archive-names.js`) takes a row only when the key's OWN career-history shard
  holds that match: a played row within 3 days, against that opponent. Tennis Abstract can veto: when its match that
  week against that opponent was a namesake's with a spelled-out, different first name, the row is refused. An
  abbreviated name ("A. Hernandez") is never vetoed. A wrong number is worse than a missing one: anything unverified is
  a dash.
- **Test:** each shard publishes `identityHidden` (unique rows dashed); the profile's Market edge line and the Market
  edge tab say "N rows hidden: identity unverified". **Test:** `tools/test-td-identity.js` (fixtures, the real closes
  builder, a mutant with the rule off).

## Close rules

**Close = last price before the *actual* start.**

### The Pinnacle close is Oddspapi's own close (founder ruling 2026-11-09; replaces the 2026-11-03 "Bet105 first" reference close)
- **The close of a match is Pinnacle's close as Oddspapi records it:** the last ACTIVE `pinnacle+30` match-winner entry
  (both sides, ≥ 1.01) at or before Oddspapi's own `trueStartTime`, from `/v4/historical-odds` (Oddspapi: "we keep the
  full Pinnacle tennis history, so the closing price is the last entry before the match start"; founder: "just trust
  Oddspapi's closing odds"). The trueStart passes only the sanity gate of `resolve_start` (an end before the start, a
  match over 6 h, or no end and a start over 6 h before the schedule is broken data, not a start); it is never moved
  earlier to our live flag or later to a schedule. ATP, Challenger and ITF Men (an ITF close travels `lower-closes` as
  book 3, like Challenger); back to 13 Apr 2026 (Oddspapi keeps ~185 days).
- **One row per match when api-tennis labels a main draw "Qualification"** (Lyon (France) 2026): an archive close of such a
  match reaches the Database twice — the archive feed's main-draw row and the lower-level `atp-q` row — and the join would
  dash both. The `atp-nt` rule applies to `atp-q` too: a Database row of the same match wins, the copy is dropped and counted
  (`build-database-yield.js` `lower.qHasTd`). **Test:** `tools/test-lower-master.js` "atp-q" (+ mutant).
- **Until it lands, Bet105:** before, during and right after the match the card shows its Bet105 price (Today's Matches
  card ladder, unchanged). Once the Oddspapi close is held, it is the match's price on every page, and the Completed
  card switches whole to Pinnacle (`todays-matches.md`).
- **Why this cut** (measured 9 Nov 2026 on the archive, 1,053 matches 17 Sep – 9 Nov with both cuts): Oddspapi's start lands
  a median 5.3 min after our last not-live poll (ATP ~9, Challenger ~5; p98 19 min) — inside the warm-up, which is
  pre-match (2026-11-03) — so our live-flip cut is a few minutes EARLY. The prices are identical on 37%; where they differ
  the median no-vig gap is 0.86pp (p90 3.8pp, 33 over 5pp). On the 13 Apr – 16 Sep ATP "E" rows (cut 71 min before
  Oddspapi's start) the Oddspapi close differs on 96%, median 0.75pp.
- **Code:** `tools/pinarch.py` `ODDSPAPI_CLOSE_SOURCE` / `ODDSPAPI_CUT_SOURCES` (every start source whose cut IS the
  trueStart: the new source, `oddspapi trueStart (no live-flip held)`, the earlier-of and the false-start re-cut),
  `is_oddspapi_close` (also a live-flip close whose stored price at the trueStart is its own price), `oddspapi_cut`,
  `close_targets`. In `current_closes` it ranks first (Oddspapi close > live-flip close > captured > fill). The post-start
  pull and `derive` cut every started match at Oddspapi's start, a match without one yet keeps its live-flip close until
  it lands; `derive-oddspapi` (pinnacle-archive.yml) re-cuts the history. Oddspapi's fixtures list is asked again every
  2 h while a fixture that started 10 min – 48 h ago has no trueStart (`missing_true_start`). The export carries the
  first pre-start pair as `open` (the card's Pinnacle Open). **Test:** `tools/test-pinarch-close.py` "Oddspapi close" /
  "pull" / "derive-oddspapi" / "discovery", `tools/test-close-label.py`, `tools/test-archive-fill-probe.py` (mutant: the
  start-alone hold-back back).
- **Replaced by this ruling:** the 2026-10-16 hold-back of a close cut at Oddspapi's start alone; the 2026-11-03 "Bet105
  first, Pinnacle second" reference close and its per-book switch cut (not built); the played-start rule's 300 s condition
  and the verified-start requirement as gates on the Pinnacle close (both stay for the live-flip close, the fallback).

### Pinnacle closing source by period, and the 2026 order (founder rulings 2026-10-14)
- **Up to 13 Jan 2026:** the Tennis-Data Pinnacle column (`odds-archive/{yyyy}.csv` `psw`/`psl`, the historical archive,
  unchanged; its Pinnacle column stops on 13 Jan 2026, `database-yield.json` `meta.pinnacleLastPriced`).
- **From 13 Jan 2026 on:** the Oddspapi Pinnacle archive — `/v4/historical-odds`, `bookmakers=pinnacle+30` — never another
  Pinnacle feed in its place.
- **Order for a 2026 match** (each slot only when the one above has no two-sided close; never two books or two sources in
  one match): (1) our live Oddspapi capture, labelled **"captured"**, shown first; (2) the Oddspapi Pinnacle archive pulled
  after the start, labelled **"from Pinnacle history"** — it REPLACES the captured price (a new archive row whose
  `supersedes` names the captured one; the captured row stays in the archive); (3) Tennis-Data 2026 Bet365 — a fallback
  only where no Pinnacle close exists. **Measured (back-fill, 15 Oct):** Oddspapi's `/v4/historical-odds` reaches back ~185 days — on
  15 Oct the 11–12 Apr fixtures already 404'd and 13 Apr answered — so 13 Jan – 12 Apr 2026 has no Oddspapi history (the
  R8 Bet365 fallback prices those rows) and **13–30 Apr IS held** (the back-fill's `pinnacle+30` payloads). **Exception (founder rulings 2026-10-16 and 2026-10-17 item 2): on the Database join, an ATP main-draw match of 13 Jan – 16 Sep
  2026 with no Pinnacle close is priced on "Pinnacle (approx.)", a SNAPSHOT, never a close, in this order: (1) 13 Apr – 16 Sep
  only, the Oddspapi Pinnacle archive at Oddspapi's start − 10 min (the last active `pinnacle+30` entry per side at or before
  `trueStartTime` − 10 min, the trueStart through the `resolve_start` gate; stored with its source, cut time and gap to the
  start; hover "Pinnacle (approx.) · Pinnacle history, taken 10 minutes before the recorded start, not a confirmed close");
  (2) api-tennis's stored `Pncl` price where the archive has no pre-cut pair (13 Jan – 12 Apr always: no archive exists;
  hover unchanged, "Pinnacle snapshot from api-tennis, no timestamp, not a confirmed close"); (3) Tennis Explorer's Pinnacle
  (book 8, below); (4) Bet365; (5) a dash (`historical-odds-archive.md`, `database.md`).**
- **Price sources by page and level (founder ruling 2026-10-30, replacing every earlier price-source ruling where they differ).**
  - **ATP main draw, Database:** Pinnacle prices only, in this order — Tennis-Data Pinnacle → our archive close → E (the
    early-cut fill) → api-tennis Pinnacle → Tennis Explorer Pinnacle → a dash. No Bet365 of any kind: no Tennis-Data
    Bet365 row and no Tennis Explorer Bet365 row is a Database row, figure, ROI, tour baseline or Tournaments ROI / favourite
    figure. **Test:** does a Database row (`database-yield.json` rows / retRows / tieRows) carry book 1 or 10 on an ATP
    main-draw match from 2010? It must not (`tools/test-te-b365.js`, `tools/test-b365-window.mjs`).
  - **ATP main draw, Market edge and Derived lines (and every other page that reads the price join):** the same Pinnacle
    order, then Bet365 — Tennis-Data's, then Tennis Explorer's — then a dash, marked "B". These Bet365 rows ride the era
    shard behind flag `b` (`database-yield-x.json`, `meta.counts.mainDrawBet365`; the Database's `meta.bet365OutOfDatabase`
    counts them by year and book): in the master and the join, never a Database figure. A start − 10 dash with a Bet365
    price is "B" here too (the start − 10 snapshot itself stays unshown).
  - **ATP qualifying, Challenger and Challenger qualifying, every page:** Pinnacle first (our close, start − 10, api-tennis
    Pinnacle, Tennis Explorer Pinnacle), then Bet365 (our captured Bet365, api-tennis Bet365, Tennis Explorer Bet365), then a
    dash; Bet365 marked "B" / "Bet365 (approx.)" as built. These levels stay out of the Database figures (flag `l`).
  - **The one allowed difference between pages:** an ATP main-draw match with no Pinnacle price is a dash in the Database and
    "B" in Market edge / Derived lines. `tools/me-db-report.mjs` counts exactly that case as "allowed" (a flag-`b` era row
    Market edge prices at the same Bet365 price and book) and still flags every other difference.
  - **Market edge shows its Bet365 share:** "N of M on Bet365" beside the priced count — the profile's Market edge box,
    the Match analysis Market edge tab's Price sensitivity header.
  - **Tennis Explorer · Bet365** (book 10, src `teb`, every hover exactly "Bet365 (approx.) · Tennis Explorer, last
    pre-match price, not a confirmed close", `FH_B365_TE_HOVER`): Bet365's last listed pre-match price on the Tennis
    Explorer pages we already saved (`stennisfy-ops` `tools/te-b365-extract.mjs`, no request; a page whose sha256 differs
    from the batch's is skipped), last before the dash at every level; the in-play rule runs wherever the page shows a change
    time (about one row in three), a cell that never moved is kept. Measured 30 Oct: median no-vig gap 1.38pp to TE
    Pinnacle on 1,399 pages showing both (api-tennis Bet365 1.47pp from a real close).
  - **Test:** `tools/test-te-b365.js` (Database Pinnacle-only, flag `b`, TE Bet365 last; MUTANT: Bet365 back in the
    Database → red), `tools/test-b365-window.mjs`, `tools/test-approx-pinnacle.mjs`, `tools/test-early-cut-marker.mjs`,
    `tools/test-me-db-report.mjs` (the allowed case; MUTANT: not told apart → red), `tools/test-tdarch.py` "TE Bet365",
    `tools/test-close-label.py`, `tools/test-historical-archive-sql.py`.
  - **Tennis Explorer Pinnacle on the ATP main draw** (book 8, "Pinnacle (approx.) · Tennis Explorer, last pre-match price,
    not a confirmed close", never a close): after api-tennis Pinnacle; the one Pinnacle source that prices a start − 10 dash.
    E stays before api-tennis, as the build applies it (both travel the td-feed override, read before any snapshot). From the
    Mac's TE batches `atp-md-id` / `atp-md-days` (level `atp-md`, keyed by the Tennis-Data row) through `tdarch.py te-import`
    (joined to the ONE api-tennis fixture for its event key and start; the in-play rule applies; no fixture = no start = not
    stored) and `approx-feed` (`pinnacle-approx.csv`). 2009 is not targeted yet. **Test:** `tools/test-approx-pinnacle.mjs`
    "TE on the ATP main draw", `tools/test-tdarch.py` "atp-md".
  - **api-tennis Pinnacle (`Pncl`) is never a close** (founder brief 2026-10-14 item 2: it has no timestamps; measured 2
    decimals) — a cross-check only.
- **The archive close = the last ACTIVE `pinnacle+30` match-winner entry at or before the EARLIER of our live-flip
  start and Oddspapi's `trueStartTime`** (founder ruling 2026-10-14, after the start-time check: api-tennis flagged a match
  live after its real start on 131 of 644 closes, median 143 s, and an entry fell between the two on 53). Our live-flip =
  `live_flip_log.last_not_live_seen_at` (the last poll where the match was not live). The trueStart first passes the ruled
  sanity gate (`ten225-load-line-summary.py` `resolve_start`, gate only: end before start, a match over 6 h, or no end and
  a start over 6 h before the schedule → rejected, the reason kept in `detail.startCheck.trueStartReject`); it can only
  move the cut EARLIER, never later. Both sides required, never a scheduled time, never an in-play entry. Every close
  stores its source, label, timestamp (`close_ts`, the later side), start (`start_ts`) and which signal set it
  (`start_source`: `live-flip (last poll not live)` | `oddspapi trueStart (earlier than our live-flip)`), and the gap to
  the start; `detail.startCheck` keeps the live-flip, the trueStart and the close at it. A close the new cut changes is a
  NEW correction row superseding the old one (the archive is append-only). Code: `tools/pinarch.py` `effective_cut`,
  `close_at`, `archive_close_row`; rules and jobs: `.claude/rules/pinnacle-archive.md`.
  **Test:** `tools/test-pinarch-close.py` (the earlier cut wins; a later trueStart never moves it; the gate's rejects; the
  in-play control; the correction row).
- **A close cut at Oddspapi's `trueStartTime` alone IS a close** (founder ruling 2026-11-09, replacing the 2026-10-16 hold-back):
  it is Oddspapi's own close (section above). The `derive-held` rows of 13–30 Apr (`start_source` `oddspapi trueStart (no
  live-flip held)`) export as closes. **Test:** `tools/test-pinarch-close.py` "Oddspapi close".
- **The 13 Apr – 16 Sep ATP main-draw fill (founder rulings 2026-10-25, round 2 item 1.4).** Measure first: over every
  `live_flip_log` match with a gated Oddspapi `trueStartTime` (17 Sep on), d = trueStart − the flip's LOWER edge
  (`last_not_live_seen_at`), flips with `gap_seconds` ≤ 300 only (both edges and every gap reported beside). **Per tier,
  never pooled:** ATP singles and Challenger each get their own rule from their own matches. **Test:** a tier's n < 50 →
  no fill. trueStart later in ≤ 2% of the tier's matches AND never by > 2 min → cut at trueStart (`closeCut`
  `trueStart`); else cut at trueStart − X min, X = ceil(the tier's nearest-rank p98 of the later matches' d, in minutes)
  (`closeCut` `trueStart-buffer`, `bufferMin` X, `detail.tier`; measured 25 Oct: ATP X 71 on n 490, Challenger X 12 on n
  1,320). The fill population is Tennis-Data ATP main draw, so only the ATP X is used; Challenger's is reported. Close =
  last active pinnacle+30 pair ≥ 1.01 at or before the cut, both sides; stale (more than 60 min before the CUT) → a dash.
  Rows: `start_source` `oddspapi trueStart (fill rule 2026-10-25)` + `detail.closeCut` (+ `bufferMin`, `cutTs`, `tier`) —
  that pair, and only that pair, exempts a row from the start-alone hold-back (`pinarch.fill_cut`); a `derive-held` row
  stays held back. Only events with NO held close row are filled (append-only; nothing superseded).
  **Superseded where Oddspapi's own close is held** (founder 2026-11-09): `derive-oddspapi` adds it for every held payload
  and it outranks the fill row; the "E" mark remains only where no Oddspapi close can be cut.
  **api-tennis's Pinnacle before E** (founder 2026-11-11, replacing 2026-10-30 ruling 1 "E stays before api-tennis"): where a
  match has both, api-tennis's stored Pinnacle prices it — measured closer to a real close (median 0.08pp) than the E cut
  (0.75pp from Oddspapi's close). `build-database-yield.js` `meta.approx.apiOverE` counts them. **Test:**
  `tools/test-approx-pinnacle.mjs` "founder 2026-11-11".
  **Re-cuttable:** in `current_closes` a fill row ranks below every true close — an archive close at a verified start or a
  captured close beats it whatever their ids; a Tennis-Data Pinnacle close is never replaced (td-feed, the Database build).
  **Marked like "B":** a buffer-cut fill price is NOT a close. Export row `closeCut` / `bufferMin` → td-feed label
  `early cut X` → Database / master book **9** (never a Pinnacle close in any figure: its own book count) with
  `meta.earlyCut` → the page reads it as Pinnacle (approx.) `A` + src `early` and draws **"E"** wherever "B" is drawn,
  tooltip exactly `Pinnacle price ≥X min before scheduled start; true close unavailable` (X from the build; without it the
  same words with no number). Written only by `archive-fill-probe.yml` with `write=true` and the plan's digest. **Test:**
  `tools/test-archive-fill-probe.py`, `tools/test-early-cut-marker.mjs` (+ `-mutants`).
- **Our captured closes of 12 Jul – 16 Sep are held back — never shown as a close** (founder ruling 2026-10-17 item 1). The
  420 `captured` rows dated on or before 16 Sep were cut at Oddspapi's start alone (the plain-Pinnacle series was read every
  3 h from `/v4/historical-odds`; 298 of 408 closing prices first appeared after the start), the method held back for
  April. They stay in the archive as their own source with a note on how they were made (`pinarch.py` `HELD_BACK_RULES`,
  rule `captured-before-live-flip`), never deleted; the export, the closes shards' fallback (`build-match-closes.js`
  `CAPTURED_HELD_TO`) and every reader skip them. Those matches are priced as Pinnacle (approx.) (above), else Bet365.
  **Test:** `tools/test-pinarch-close.py` "captured hold-back" (20 Jul and 16 Sep held, 17 Sep kept, control).
- **"Close" is reserved for a price cut at a VERIFIED start or at Oddspapi's own start** (founder ruling 2026-10-17 item 3;
  Oddspapi's start added 2026-11-09): our live-flip (`live_flip_log`), the earlier-of rule from 17 Sep, or Oddspapi's
  `trueStartTime` (`ODDSPAPI_CUT_SOURCES`). Every other derived price — start − 10, api-tennis's `Pncl`, any snapshot —
  is never labelled a close in any wording ("close", "closing", "Close"), and its hover says "not a confirmed close".
  Tennis-Data's own closing columns and the board card's Close (the card book's last price before the actual start,
  `_mcCardCloseOf`) are outside this rule's scope until the founder rules on them. **Our captured Bet365 price** (the closes
  shard's `cap`, cut at Oddspapi's trueStart alone) keeps its price and every hover on it reads exactly "Bet365 (approx.) ·
  not a confirmed close" (founder ruling 2026-10-18; `FH_B365_APPROX_HOVER`, through `fhSrcTitle`, the H2H titles, the
  B365 tag, the sheet meta, the Overview pop-up and the Head to Head page). **Test:** `tools/test-close-label.py`
  (every exported close carries a verified start; a start-alone / pre-17-Sep captured / snapshot row is never exported;
  every snapshot hover and label in the code says "not a confirmed close" and never "close ·"; controls).
  *Exception (founder 2026-11-16, "call it a close"):* on the ATP main draw a Tennis Explorer Pinnacle price (its last change
  passed the in-play rule) IS labelled a close: "Pinnacle close · Tennis Explorer, last pre-match price" (the join's P / `tec`,
  Market edge `pinnacle-te`). Lower-level Tennis Explorer prices keep "Pinnacle (approx.)". **Test:**
  `tools/test-approx-pinnacle.mjs` "TE close" (mutants: the main-draw branch dropped, the lower-level flag ignored).
- **Our captured Pinnacle closes are cut at the card state's start, the 3 Nov cut included** (founder 2026-11-08,
  price-source task, "fix it", option B). `build-captured-pinnacle.js` takes the card-state start when its source is
  `oddspapi`, `api-tennis-live`, `bet105-switch` (Bet105's switch to in-play) or `first-point` (the first point we saw),
  the earlier of it and the gated Oddspapi trueStart; `none` is no start. A captured close at `api-tennis-live`,
  `bet105-switch` or `first-point` is a verified start and exports as "captured" (`pinarch.py` `CAPTURED_VERIFIED_SOURCES`,
  `build-match-closes.js` `CAPTURED_VERIFIED`); trueStart alone stays held back. Why: from 4 Nov the card state named only
  the two new sources and every capture was dropped as noStart (0 of 37 kept on 7 Nov). Measured 4–8 Nov, 34 ATP matches:
  0 captured ticks after play was seen; prices equal the live-flip cut on 5 of 5. **Test:** does every `start_ts_source` the
  card-state schema allows sit in the builder's `CARD_START_SOURCES` or `CARD_START_REJECTED`, with both readers agreeing?
  It must (`tools/test-captured-start-sources.js`, CONTROL: the pre-fix lists); a captured close falling 2+ days behind the
  newest finished ATP match turns the daily digest red (`tools/test-daily-digest.mjs`).
- **A captured close cut at Oddspapi's start, before our verified start, counts only when it checks out** (founder 2026-11-08:
  "check if they are accurate … if they are good closing prices count them, if they are wrong don't"). It is re-labelled at
  the verified card-state start (`earlierCut` names the old cut) and exports as "captured" only when all three hold:
  (1) the same last tick on both sides at the verified start, (2) our capture saw that price at most 60 min before it (the
  within-60 rule, aged from the sighting), (3) where the card state holds Bet105's close, the two no-vig lines are within
  1.5pp (`EDGE_B105_DISAGREE_PP`). Otherwise it stays labelled `oddspapi` and held back. A re-labelled row is a new archive
  row (its own dedupe key) superseding the held one; prices never change. Back-fill: `captured-pinnacle-earlier-cut-backfill.json`
  (28 Oct – 8 Nov: 87 held, 52 checkable, 22 passed; 4–8 Nov: 8 of 20). **Test:** `tools/test-captured-pinnacle.js`
  "earlier cut", `tools/test-pinarch-close.py` "earlier cut".
- **Every change to a price source goes through ONE task only** (founder ruling 2026-10-16, round 3 item 2): the
  price-source task (the founder's 2026-10-16 Tennis-Data / Pinnacle brief and its rounds). A price source = which book,
  feed or cut prices a match, or the order between them, on any surface (the Database join, the closes shards, Form /
  H2H / Market edge, the private export). No other task adds, removes, re-orders or re-cuts one; a task that needs a
  change reports it to the founder for this task. **Apply:** a diff that touches `FH_BOOK_ORDER`, `pickBook`,
  `build-database-yield.js` book selection, `pinarch.py` cut / export / td-feed rules or `tdarch.py approx-*` is this
  task's, or it does not land.
  **On record for this task (founder 2026-11-01):** the Stennisfy Model's anchor is api-tennis Pinnacle (`Pncl`,
  `0912a97b0`); the "bet105 (margin removed)" line on the Model page is display-only (`5c807fd22`) and never the
  model's anchor or a fallback for it (`tools/test-model-anchor-pncl.js`).
- **One price per match, on every page — a standing rule** (founder ruling 2026-10-17, item 1). A match shows the SAME
  price, source and hover wherever it appears: Database, Head to Head, Player Profile, Series, the Match analysis Tournament
  tab, and the Form, H2H, Market edge, Overview and Progression tabs. The one source is the Database join
  (`DatabaseTab.priceRows()` through `H2HPage.priceJoin`; its ATP main-draw order is the 2026-10-30 one above, one source
  per match, `database.md` "Price join"). The five closes-shard tabs take
  it through `sfDbPxRows` (`fhFormPlayer`, `fhMeetings`, `meRowFromCareer`) and wait for it to load (`sfDbPxLoad`); the
  Market edge builder (`build-market-edge.js`) reads ONLY the master file (below). No page builds its own price for a
  match the Database holds.
- **One master, one build (founder ruling 2026-10-17, "one source of truth for every match and every price").** The
  protected archive (Tennis-Data originals, the Pinnacle archive, the snapshots) feeds ONE build step,
  `build-database-yield.js`, which writes the Database files plus `database-yield-x.json` (the era shard: every priced
  match before 2010 and the team events — Davis Cup, Laver Cup, United Cup, ATP Cup, Hopman — fed from our archive by
  `pinarch.py td-feed` kind `team`) and `database-yield-master.json` (every priced match, one row each, winner first, with
  its book code and set). The join (`DatabaseTab.priceRows()`) reads the era shard beside the two Database files on a COPY
  of the dictionaries, so team and pre-2010 matches are priced on every join surface while every Database figure, ROI and
  `tour-baselines.json` stays byte-identical (team events stay out of them, as before). Market edge reads the master and
  never the Tennis-Data CSVs or a capture of its own; team events stay out of it; no master = no build (no fallback).
  Neither file is committed. A missing era shard on the site = those matches read a dash (a 404 is "no rows"), never
  another price. **Test:** `tools/test-market-edge-basis.js` (master price and book, team out, the no-master control),
  `test-ten402-b.mjs` "the era shard", `tools/test-pinarch-tdfeed.py` (team kind). Measured on the live inputs 17 Oct
  (probe r13): Database files byte-identical before / after; Market edge 44,365 of 44,368 sides unchanged, 0 prices
  changed, 3 dropped (the Database's overround void), 195 added (October 2026, after Tennis-Data's last day); 56 team
  matches priced, all "from Pinnacle history"; 16,495 pre-2010 matches (13,696 Tennis-Data Pinnacle, 2,799 Bet365).
- **Lag (same ruling):** the publish fails when Market edge's index does not name the master as its source or its latest
  match is not the Database's (`tools/price-consistency.mjs`, before the site-data upload; a committed floor shipped
  after a failed build fails it). **Test:** `tools/test-price-consistency.mjs` part 6 (one day behind; no source).
  **Test:** `tools/price-consistency.mjs` (pipeline.yml, before the site-data upload): over every 2026
  ATP main-draw career match and a 1-in-10 player sample of every year, the page's own functions — the Database join, the
  tab row, the Form tab, the H2H tab (1-in-20 sample), the Market edge shard row — give one `price | other price | hover`
  per match; a difference is quarantined (below), never a reason to stop the publish. **Every Market edge row, report only** (founder 2026-10-28): after the guard,
  `tools/me-db-report.mjs` compares every priced row of every `market-edge/{key}.json` on the site that will publish with
  its Database row (rows, retRows, tieRows, the era shard: same day, opponent spelling, result → both prices and the book)
  and writes the count with its denominator to the step summary; a difference is a `::warning::`, never a red run, and no
  threshold changes. **Test:** `tools/test-me-db-report.mjs` (a stale shard named; book and other price compared; SKIPPED
  on no priced row; mutants). Unit locks: `test-ten332-tournament.mjs` "founder ruling
  2026-10-17 (item 1)", `tools/test-market-edge-basis.js`.
- **One match problem never stops the site from updating** (founder ruling 2026-10-18; replaces "a difference fails the
  publish"). When a page would price a match the master does not hold — or prices it differently — the run still
  publishes, and that one match is a **dash on every page**, Market edge included, so every page still agrees:
  `tools/price-guard-run.mjs` writes it to `price-quarantine.json` (the Database row, the Market edge row, the page that
  tripped, the likely cause), re-runs `build-market-edge.js` with `PRICE_QUARANTINE` (its master row leaves every shard;
  a player left with no row still gets a rewritten shard), publishes `_site/price-quarantine.json` (the join prices no
  quarantined row: `dbPriceJoinRows` → `qz`, `h2hPriceJoin`; a 404 = none, any other failure fails the join), and checks
  the site again as it will publish. ONE Telegram per run lists every affected match in plain words — "Gaubas v Miguel,
  Rio 2026: Market edge priced it, the master didn't. Likely cause: name spelling ('Miguel L.' in the Database vs
  'G. Miguel')." — sent after the upload by `tools/price-alert-send.mjs` (an unsent message is an `::error::`, never a red
  run); a match a page still prices after the dash is named NOT CLEARED. The quarantine is rebuilt every run, so a match
  that joins cleanly comes back by itself — no manual step. Only a check that could not run (no player, Market edge
  lagging the master, a page function that threw) still fails the run; **the archive gate is the one data gate that stops
  a publish.** **Test:** `tools/test-price-quarantine.mjs` (one unmatched match: the run publishes, it is dashed on every
  page, one alert is sent; a different Market edge price: dashed by its Database row; MUTANT: Market edge still pricing the
  dashed match → red; a check that cannot run still fails).
- **No other price path for anything the master holds** (founder rulings 2026-10-17, round 2 items 3 and 5). For an ATP
  main-draw match (team events and pre-2010 included) every surface reads the Database join and nothing else: a match the
  join does not hold is a dash (no closes-shard, no Bet365 archive, no captured price stands in); while the join loads the
  cell is blank and repaints, a failed load is a dash (`sfDbPxApply`, `sfMasterClass`; Market edge rows `meRowFromCareer`;
  the profile `masterClass`). The Head to Head page's captured-Pinnacle step (`h2hCapPinnacle`) is removed. The Playing style
  meeting rows and the Match Stats header prices read the join. The legacy profile odds card shows the master price, never an
  average of books. A master-class match a surface prices while the join does not hold it ("own price path") is
  quarantined — a dash on every page — and named in the run's alert (founder ruling 2026-10-18, below). No level keeps an own path any more (founder ruling 2026-10-18, item 3 — below). **Test:** `tools/test-price-consistency.mjs`
  control 3, `test-ten332-tournament.mjs` test 22 (dash, blank while loading, Challenger control), `test-ten437-h2h.mjs`
  "no captured step", `test-ten334-overview.mjs`.
- **A match that started is played and priced; only a true walkover is a dash** (founder ruling 2026-10-17, odds master
  close-out item 1). A match counts as played and shows its price once play began — retired, defaulted, or marked
  "Awarded" / "Disqualified" / any other non-result after the first ball. Only a match where no ball was played (a true
  walkover) stays a dash. Sources: both players' career-history rows (a set score with a game won = started; a listed walkover row is never
  read — rule below), our archive's close (cut only at a verified live start = api-tennis showed it in play), and
  Tennis-Data's own comment ("Walkover" claims no ball). **A career row speaks only for its OWN match** (founder ruling 2026-10-18, walkover join fix): a feed row (eventKey) within ±1 day of Tennis-Data's date; an archive row (dated at its event's start) never after the match and with no round that contradicts Tennis-Data's (`sameMatch`). Measured: only the 4 walkovers that had paired a neighbouring real meeting (Federer v Kyrgios IW 2017, Rublev v Fucsovics Doha 2021, Rublev v Monfils Madrid 2025, Wawrinka v Pospisil AO 2014) move disagree → walkover; every other verdict and every price is unchanged. **Where the sources disagree, the match is flagged and keeps the
  dash** — never picked. `tools/started-evidence.js` (verdict, run in `pipeline.yml` after the career-history store is
  written) → `build-database-yield.js` (`startedOf`, `meta.started`); the td-feed passes an api-tennis "Awarded" with an
  archive close through as its comment (`FEED_RESULT_STATUSES`). A started non-result is priced BEHIND the retired flag
  (settled on the official result, like a retirement), so no Database figure, ROI or baseline moves. **A non-result the
  sources show PLAYED OUT is a normal played match** (founder ruling 2026-10-18: the US Open 2019 final, Nadal d.
  Medvedev, labelled "Sched"): every career row that speaks shows no retirement, default or walkover and the winner reached
  the sets the format needs (best-of from Tennis-Data's row) → verdict `completed` → a Database row like any Completed
  match, counted in every Database figure (`meta.started.completed`, `completedRows`); one row played out and the other a
  retirement stays `started` (behind the flag); our live-flip says only that it started. **Test:**
  `tools/test-started-priced.js` (a started "Awarded" priced, a true walkover a dash, disagreeing sources a dash, a
  played-out "Sched" a Database row; two mutants — the started rule removed, a played-out match kept behind the flag —
  go red).
- **A listed career walkover row is never Database evidence** (founder ruling 2026-10-23; replaces the 22 Oct hold).
  Career-history lists every flagged walkover (`walkover: true`, pipeline-records.md "Walkovers") so the match lists can
  show it; `tools/started-evidence.js` skips those rows when it decides whether a Tennis-Data match started. A true
  walkover still reaches the Database as a dash through Tennis-Data's own "Walkover" comment. No archive-gate override
  is pending or wanted. **Test:** does a career walkover row change any started-evidence verdict? It must not —
  `tools/test-started-priced.js` (Dee v Gee: a played row and a walkover row → `started`, the walkover row unread).
- **The archive gate: nothing empty or partial publishes** (founder ruling 2026-10-17, close-out item 3). The archive
  export, the snapshot export, the Database feed, the evidence step and the Database build are fail-closed in
  `pipeline.yml` (no `|| true`, no fallback to a partial Database); after them `tools/archive-gate.mjs` fails the run when
  any archive count is missing or empty, or below the last good run's (the published `database-yield-master-meta.json`:
  master rows, export events, feed rows, snapshot rows, era-shard rows; a 404 = the first publish, said out loud; any other
  read failure fails). A failed run uploads nothing, so the site keeps the last good master and pre-2010 file, and the
  "Alert — the Pinnacle archive gate failed" step sends a Telegram. **A legitimate drop (a dedupe, a junior removal) is an
  approved, logged override** (founder ruling 2026-10-18): `node tools/archive-gate.mjs accept --key masterRows --expect N
  --reason "…"` writes an entry to `archive-gate-accept.json` (key, expected count, reason, who, when, a check over them),
  committed with the change that causes the drop. The gate takes it only when its check matches (a hand edit is refused),
  the file is tracked in git (a file put on the runner is refused) and the count is at or above the expected one; every
  override used is logged (the run log, the step summary, `database-yield-master-meta.json` `overrides`); once the lower
  count is published the entry says it is no longer needed. **Test:** `tools/test-archive-gate.mjs` (archive unreachable →
  fail; fewer rows than the last good master → fail; an approved override passes and is logged; a hand-edited or
  uncommitted override, or a drop below it, fails; CONTROL: the same drop with no override fails; the wiring).
- **Per-source counts beside the total (founder ruling 2026-10-24 — RULED, NOT YET BUILT).** The archive gate compares
  totals, so one source's drop can hide behind another's growth (23 Oct: captured-Bet365 rows −10 behind ~1,800 new Tennis
  Explorer rows). Each run will compare, per source, against the last good run: resolved captured-Bet365 fixtures and the
  rows each book prices. **A source that feeds a Database figure** (master rows outside flag `l`: Pinnacle closes, the
  Tennis-Data archive, the Database feed) **stops the publish** like the archive gate today. **A source read by the price
  join only** (flag `l`: captured Bet365, api-tennis snapshots, Tennis Explorer approx., Oddspapi start − 10) **alerts
  only** (Telegram, the run publishes), naming the source and the drop. **Test (when built):** does a drop in a price-join
  source change whether the run publishes? It must not — it must send one alert naming that source; a drop in a
  Database-figure source must fail the run.
- **Team events, priced (founder 2026-11-01: "just in terms of pricing for market edge etc.").** Every Davis Cup, Olympics,
  ATP Cup, United Cup, Laver Cup, Hopman Cup and Next Gen Finals match in the career-record store is a Tennis Explorer
  target by TE match ID (stennisfy-ops `te-targets-team.mjs`, batches `team-NN` in `te-odds-pre2021/`; from 2021 only the
  ones the site shows unpriced); `te-pre21-import` stores it at level `atp-x` under the pre-2021 rules (TE page start, the
  player's own te-history result, never over a match the archive already prices). Downstream it is a team row (flag `t`):
  priced on every surface (Market edge's match lists, Form, H2H …), never in ROI, a favourite / underdog figure, a
  Database figure or a tour baseline. **Test:** `tools/test-tdarch.py` "team events".
- **ATP main-draw matches Tennis-Data does not hold (`atp-nt`, founder 2026-11-01, Task A "TE never-tried").** A completed
  ATP main-draw match with an api-tennis fixture and no Tennis-Data row (late October 2026 after Tennis-Data's last day, and
  the odd 2021–2025 match Tennis-Data left out) is a Tennis Explorer target keyed on the api-tennis event key, both players
  by api-tennis key (`te-targets/atp-nt.json`, batch `atp-nt-01`); `te-import` stores its price at level `atp-nt` under the
  same in-play rule, and the build puts it in the era shard as an ATP main-draw row — no `t` / `l` flag, so the price join
  and Market edge read it; a Bet365 price behind `b` ("B"); never a Database figure (the Database stays Pinnacle only on
  Tennis-Data's rows). A Tennis-Data row of the same match (day ±1, both names as Tennis-Data spells them) wins: the
  `atp-nt` row is dropped and counted (`lower.ntHasTd`). **Test:** `tools/test-lower-master.js` "atp-nt" (MUTANT: no
  Tennis-Data guard → the match twice → red), `tools/test-tdarch.py` "atp-nt".
  **A Tennis-Data row with NO price does not win** (founder 2026-11-08, "add them if it's also on tennis explorer"): the
  Database keeps its dash and the `atp-nt` row is the match's only price — kept behind its usual flags (`b` Bet365, `v` other
  book, never ROI), counted `lower.ntFillsTdDash`. **Test:** `tools/test-lower-master.js` "unpriced Tennis-Data row" (MUTANT:
  any Tennis-Data row wins → the only price dropped → red; the Database files byte-identical).
- **The lower levels in the master** (founder ruling 2026-10-18, item 3: "every completed match in a player's record must show a price wherever a real source exists"; order measured and window widened by the founder brief 2026-10-19, items 2–3). ATP qualifying (Slams, Masters and every ATP event), Challenger main draw and qualifying, and ITF are master rows, one source per match (by event key), in the MEASURED order — on 1,177 lower-level matches with a real close (17 Sep – 19 Oct 2026) api-tennis's Pinnacle snapshot was 0.08pp (median no-vig gap) from it, 366 of 789 exact; api-tennis Bet365 1.47pp (802 priced); SportsAPI365 Pinnacle 1.02pp on 22 (not wired: licence unconfirmed); SportsAPI365 Marathonbet 3.75pp (361): **from 17 Sep** our close at a verified start (book 3 / 4, `tools/pinarch.py lower-closes` from the export); **13 Apr – 16 Sep** the Oddspapi archive at start − 10 (5) → api-tennis's Pinnacle snapshot (2) → our captured Bet365 (6, "Bet365 (approx.) · not a confirmed close") → api-tennis's Bet365 snapshot (7, "Bet365 (approx.) · Bet365 snapshot from api-tennis, no timestamp, not a confirmed close") → a dash; **1 Jan 2021 – 12 Apr 2026** api-tennis Pinnacle (2) → captured Bet365 (6) → api-tennis Bet365 (7) → a dash (api-tennis keeps prices back to 2022-23; 2021 holds almost none). **Tennis Explorer's Pinnacle (approx.)** (book 8; founder 2026-10-20, after the calibration batch passed: median no-vig gap 0.10pp on 988 verified closes; `tools/tdarch.py` `TE_FEED_ON` on) goes after api-tennis's Pinnacle snapshot for ATP qualifying, Challenger, Challenger qualifying and the ATP events Tennis-Data does not carry — our close at a verified start > start − 10 > api-tennis Pinnacle > **Tennis Explorer Pinnacle (approx.)** > captured Bet365 > api-tennis Bet365 > Tennis Explorer Bet365 (approx.; founder 2026-10-30) > a dash. ITF from Tennis Explorer too (founder 2026-11-03, "sample first, then run": the 30-match sample joined 30, 21 on Pinnacle, 5 Bet365, 3 another book): the same order, a snapshot, never a close; the in-play rule reads api-tennis's scheduled start (ITF has no verified start). **In-play rule:** a Tennis Explorer price whose last change came after the start is never stored — the start is our verified start (our close's start, else our live-flip) where we have one, otherwise api-tennis's scheduled start; the dropped count is reported per batch (`te-import` report). Exception (founder 2026-11-09): with only the scheduled start to check against, a lower-level price is checked against a later start on Tennis Explorer's own match page (`historical-odds-archive.md`). **Pre-2021, no api-tennis fixture (founder ruling 2026-10-31, "Pre-2021 on screen"):** a TE price for a match with no api-tennis fixture (2016–2020 ATP qualifying and Challenger, `te-odds-pre2021/`) may be stored, checked against the start time on TE's own match page (Prague → UTC; the page's sha256 must equal the batch's); with neither time, it is not stored and is counted. The result is the player's own te-history row for that TE match (both players' rows must agree; a walkover is never stored); the row is keyed by the negative TE match ID and never stored over a match the archive already prices (same two keys, ±1 day). ATP main draw is out of this ruling. **Test:** `tools/test-tdarch.py` "pre-2021" (control: a start from a different page stores nothing). **Test:** `tools/test-tdarch.py` (order, in-play rule, control), `tools/test-lower-master.js` (order; MUTANT: TE above api-tennis Pinnacle → red). **The ATP events Tennis-Data does not carry** (Davis Cup, United Cup, ATP Cup, Laver Cup, Hopman Cup, the Olympics, the Next Gen Finals, the Asian Games: level `atp-x`, tdarch's own) take the same snapshot order (start − 10, api-tennis Pinnacle, api-tennis Bet365) behind the team flag `t` (founder brief 2026-10-19 item 1: "price them where any source has a price"); from 17 Sep their archive close travels the td-feed `team` path as before. **Any bookmaker for team events (founder 2026-11-07: "For database ROI etc only Pinnacle, now for Davis Cup we can use other books since it's not in the ROI data and also we just use it to add prices in our database").** A team-event match (flag `t`: Davis Cup and the other `atp-x` events above) with no Pinnacle price takes Bet365 or another bookmaker's price (Tennis Explorer Bet365, Tennis Explorer's other book, api-tennis's other book, margin removed), last in the order, each hover naming its book; a close or a Pinnacle price always wins. **Test:** does a team-event price from a non-Pinnacle book reach any Database figure, ROI, tour baseline or Market edge? It must not (flag `t` keeps it join-only); and does a Database / ROI row ever take a non-Pinnacle book outside the Bet365 interim? It must not. Exchanges (Betfair) stay out (`te-other-extract.mjs`). **Test:** `tools/test-lower-master.js` (book 7 last, atp-x behind `t`), `tools/test-tdarch.py` (atp-x, the Bet365 tier, the rank), `tools/test-historical-archive-sql.py` (its source and label). Snapshots come from `tools/tdarch.py lower-import` (`historical-archive.yml` mode `lower-import`, append-only into the snapshot table, each row naming its level, round and both api-tennis keys; the fixture itself is the join), handed on by `approx-feed` (`pinnacle-approx-lower.csv`); the Bet365 captures come from `bet365-history/` and are joined to their match on the player's own career-history row against that opponent's key (identity, never a name). `build-database-yield.js` puts them in the era shard behind flag `l` (+ `r` / `e`): read by the price join only, never a Database figure, ROI, tour baseline, Market edge or odds-performance row. Every surface prices every played match from the join (`sfMasterClass` = every non-walkover row; N8 superseded); a dash where the join holds none. ITF has no verified start (our live poller watches ATP / Challenger); since the founder ruling of 2026-11-09 an ITF Men match whose Oddspapi history we hold takes Oddspapi's own close (book 3, through `lower-closes`; it outranks every snapshot), else its price is a snapshot, never a close; after 16 Sep (founder 2026-11-03, "find all the possible odds", settling the pending ruling) api-tennis's Pinnacle, then Bet365, snapshot prices such a match ONLY where no other source does: it ranks after every close, start − 10, Tennis Explorer and Pinnacle-before-the-start price there (`LOWER_LATE_AFTER`; `lowerRankOf`), so it never displaces one. **Test:** `tools/test-tdarch.py` / `tools/test-lower-master.js` "after 16 Sep". The publish guard (`tools/price-consistency.mjs`) checks every level (`byLevel`). The back-fill pulls Oddspapi ITF Men history too (`pinnacle-archive.md`). **Test:** `tools/test-lower-master.js` (order, one source, flag, Database byte-identical; MUTANT: order reversed → red), `tools/test-tdarch.py` (lower levels), `test-ten402-b.mjs` "item 3" (the join prices each source), `test-ten332-tournament.mjs` (a Challenger row the join lacks is a dash).
- **Every dash carries its reason; coverage is reported every run** (founder ruling 2026-10-18, item 5). An unpriced played match's hover says why (`sfNoPriceReason`, `SF_NOPRICE`): walkover · not a result · no bookmaker priced it · one side only · no source found yet (the last = the master holds nothing for it). Every data run, the publish guard writes `_site/price-coverage.json` (`tools/price-consistency.mjs --coverage-out`: every played match of every player with a career-history shard, per level × year and per 2026 month, priced by source or its reason, the 20 players with most unpriced) and `tools/price-coverage-alert.mjs` sends ONE Telegram when a level's priced count drops against the published report, or when a "no source found yet" dash the published report did not already list (so a known case is sent once, never every run) has a master row that fits it (same pair, −1…+16 days) and does not contradict it. A fitting row whose ROUND contradicts (a qualifying or Challenger row beside the pair's ATP main-draw row) is another match the join refuses on purpose: counted as `roundDisagree` and listed, never an alert (the first run, 18 Oct, flagged 77 such cases as misses). Never holds a publish back. **Test:** `tools/test-price-coverage-alert.mjs`, `tools/test-price-consistency.mjs` check 5 (CONTROL: the pre-fix detector counts the round disagreement as a miss → red).
- **A Tennis-Data name joins ONE player active on that date, never before his career began** (founder ruling 2026-10-18, the Martín mix-up). Every Tennis-Data name join (`build-market-edge.js`, `build-odds-performance.js`, `build-match-closes.js`, `tools/started-evidence.js`) passes its answer through ONE gate, `td-identity.js` over the career-history store: a row dated more than 30 days before the key's first match is a dash; a row whose name also fits ANOTHER player active within 30 days of it (his own shard, or a Tennis Abstract identity; a name he carries in at least a quarter of his rows) is a dash; Tennis-Data's longer abbreviation ("Zhang Zh.", "Blanch Dar.") never fits a rival known by the bare initial; the hand-checked key table (`ARCHIVE_NAME_ALIASES`) skips the rival check (identity, not a guess). One person under two keys is recognised from the data only (a shared Tennis Abstract id; an opponent-only key whose every match is a match of one shard key); an api-tennis key seen only as an opponent is never a rival. No store = the gate is skipped out loud. Measured 18 Oct on the live store: closes-shard rows 43,769 → 43,518; only key 1056 A. Martín (255 → 6: 238 rows before his 2021 career — Alberto Martín 2004–10, Andrej Martin 2010–20 — and 17 of 2021 while Andrej was active) and 389 C. H. Tseng (−2, 2018–19: his shard starts 2021) change. **Test:** `tools/test-td-identity.js` (the three Martíns, the real closes builder: no key holds a row before his career; MUTANT: the gate removed → red).
- **Archive names and round tolerance (same rulings, items 1–2):** the join meets the archive's spelling through
  `ARCHIVE_NAME_ALIASES` (key) and `ARCHIVE_PAGE_SPELLINGS` (the page's own spelling where no key exists:
  "Dolgopolov O." = A. Dolgopolov, "Zhang Ze" = Z. Zhang, Moroni, Statham, Madaras, Aragone, Monteiro, Wu Tung-Lin,
  Hernandez-Fernandez), in `build-odds-performance.js`. An aliased name carries **every spelling we hold for its key** — the profile's (its newest fixture,
  TEN-372) and the table's (`ARCHIVE_ALIAS_NAMES`, as opponents' older rows spell him) — and each one meets a row: on 17 Oct
  67442's new profile "L. A. Miguel" unjoined Gaubas's Rio row "G. Miguel" and the publish guard failed every run from 18:20Z.
  **Test:** `test-ten402-b.mjs` "archive name table" (both spellings price; control: the profile spelling alone misses).
  **Keyless spellings (founder ruling 2026-10-18, "spellings: approved"):** an opponent the archive spells another way and
  who carries no key ("Del Potro J.M." = the career rows' "J. Martin del Potro", "Wang Y.T." = "J. Wang", "Stepanek M." =
  "R. Stepanek") is listed in `ARCHIVE_PAGE_SPELLINGS` with the career rows' own spelling; Market edge's career join
  (`meRowFromCareer`) reads the same table through the join's `aliases`, still exactly one row in the window, same result.
  A name in both tables keeps every spelling. Measured on the live site 18 Oct: Market edge rows with no career match
  599 → 361 of 43,979 (0 new misses); the join +5 priced, 0 lost, 0 changed. The 361 left are not spellings (a career
  history that lacks the match, or two meetings at one event). **Test:** `tools/test-me-alias-join.mjs` (control, mutant). A career match the join left unpriced takes a Database row whose
  date, both players and event agree but whose round differs **only when it is the single candidate on both sides**
  (`rdTol`); two candidates stay a dash. **Test:** `test-ten402-b.mjs` "round tolerance" + "archive name table".
- **One number on every page:** the closes live in the permanent Pinnacle archive (Supabase `pinnacle_archive_close`).
  Every pipeline run exports the current close per match (`pinnacle-closes.json`, an archive close over a captured one)
  and `build-match-closes.js` builds the closing-prices shards from it (fallback: the committed
  `captured-closes-pinnacle.json`, named in the shard stats); the shard's `pinLabel` column carries the label to the
  page ("Pinnacle close · from Pinnacle history" / "· captured"). The Database archive is fed from the same export:
  `tools/pinarch.py td-feed` writes `pinnacle-archive-td.csv` and `build-database-yield.js` (every pipeline run) prices a
  Tennis-Data 2026 row with no Pinnacle pair on our close and adds the ATP main-draw matches after the Tennis-Data file's
  last day from an archive close with its api-tennis result (`meta.archiveFeed` counts both; `odds-archive.md`
  "Price join"). **Test:** `tools/test-pinarch-tdfeed.py`.
- **ATP main draw is priced on Pinnacle closing odds** (founder ruling 2026-10-15). Bet365 is an accepted fallback for
  Challenger, qualifying and ITF only; on ATP main draw a Bet365 close is an interim dash-filler while no Pinnacle close
  exists, never the long-term answer, and 13 Jan – 30 Apr 2026 on Bet365 is not accepted for ATP main draw (the search for
  a Pinnacle source for that window is open; report 2026-10-15). **Apply:** every ATP main-draw period priced on Bet365 or
  nothing is listed in the coverage report (per month, per event) until a Pinnacle close replaces it.
- **TML** (Tennis Abstract match files) is used for match, date and score checks only — it carries no odds.

**The board close = Pinnacle's closing price** (founder 2026-09-27, TEN-295 comment 054dc038 item 1; `bsp-pipeline.js` `pinnacleCloseOf` → `m.pinClose`; page `_mcPinClose*`). Source **Pinnacle +30s (Oddspapi)**, else **Pinnacle (api-tennis)** — both legs from ONE source, read from the chart series (`oddsMovement.chart.books`, stored keys `Pinnacle +30s` / `Pinnacle (api-tennis)`); per leg the last real price (≥ 1.01) **strictly before** the start. Start = the card state's actual `startTs`; only where none exists, the **earliest** scheduled start (`m.startTs`, the Oddspapi fixture start, the card's Europe/Berlin clock — schedules disagree when an order of play moves, and a later cut can take an in-play price). Neither source with a pre-start pair → **dash**. Never another book, never an estimate. Finished cards only; a run without the series carries the prior `pinClose`. The model never reads it (`runModel` byte-identical with and without, 54 of 54 cards, 27 Sep). Tests: Harris v Kovacevic (actual 10:31:59Z) → Pinnacle +30s 1.534 / 2.65 (10:10:08Z), never the 10:32:14Z tick, never Bet105's 1.526 / 2.64; Oddspapi missing a leg → the api-tennis pair; neither → null. Since TEN-377 it feeds no card figure (the card book's close does); its own age is judged from our **last confirmed sighting** (`seenAt`, below), else each leg's **last price change**
(the series records changes only), against `ageRefTs` — the actual start, else the **latest** schedule (cut at the earliest, aged to the latest: Wong v Vallejo, schedules 11:30Z / 13:40Z, is 144 min old, never "14 min"); exact to the millisecond. A prior `pinClose` is carried when a run has no series or no pre-start pair, only while both legs are still before that run's cut. **Staleness beyond that is the founder's pending call** (27 Sep: 18 of 37 actual-start closes' older leg last moved > 30 min before the start, 14 > 60; all 9 scheduled-start closes > 30 min to the latest schedule, 5 > 60).

**A Pinnacle close is stamped at our last confirmed sighting** (founder ruling 2026-10-28, close-rule corrections item
2). The 15-minute capture (`refresh-odds-history.py`) reads the fixture's full Oddspapi `pinnacle+30` history on every
pass and records the read as the chart meta `checkedAt`; a read that shows no newer tick confirms the price still stood
then. So a close's clock = the latest read **at or after its later leg's tick and strictly before the start** (a read
after the start is never a sighting — it would put every close at the start), else the tick. Close age = start − that
clock; the within-60 test reads it. The tick itself (`at`, `p1At` / `p2At`, `last_pre_start_tick_ts`) is kept unchanged.
- **Where:** `build-captured-pinnacle.js` writes `seenAt` on each captured row (from every `matches.json` snapshot;
  a one-time back-fill of the rows already held, `captured-pinnacle-seen-backfill.json`, measured over the full history);
  the board close (`pinCloseSeenAt` → `m.pinClose.seenAt`; page `mxPinCloseAgeMs`) takes this run's read, the prior pin
  or the captured row of the same event **and prices**; the line summary stamps a Pinnacle match-winner close
  (`close_ts` = the sighting) when both sides' last pre-start ticks are the sighted pair (`match_winner_sighting`, joined
  through `odds-fixture-map.json`), and the card state inherits it. The 30-day Market read ages from `seenAt`.
- **The Pinnacle archive is not touched:** its captured-close dedupe key is the tick and the prices, so `seenAt` adds no
  row and no correction.
- **Exception — Pinnacle closes off the board keep the tick clock.** **Why:** our capture reads only the board's cards, so
  a Pinnacle card-book close of a match the board never carried has no read of ours to confirm it; stamping it at the
  start, or anywhere after its tick, would claim a sighting that never happened. It stays aged from its last tick (and
  dashed for numbers when that is over 60 min).
- **Test:** `tools/test-captured-pinnacle.js` (−12 min read stamps a 90-min-old tick; a +3 min read never; the 30-day line
  counts it), `test-ten295-odds-chart.mjs` (`pinCloseSeenAt`), `test-ten225-load-line-summary.py` (stamp, bet365 not,
  other prices not, fingerprint), `test-step15-matches.mjs` (page age); each with a control that restores the tick clock
  or accepts a post-start read. Measured 13–26 Oct: captured closes within 60 min 74 → 112 of 140; board closes 64 → 87
  of 104; none lost.

**"Moved" is measured on the shortening side only** (founder ruling 2026-10-28, close-rule corrections item 3; refines
the 2026-10-27 2% minimum): a match moved open → close when the side whose price fell (the larger fall when both did)
fell by **2% or more** on the printed two-decimal prices (`mxMovePct`). A drift on the other side never qualifies a
match, however large. One rule on the Market read day tile (`mxMarketRead` → `mxJourneyOf`), the 30-day line
(`build-captured-pinnacle.js` `shorteningSide`) and the *Market got it wrong* sort (`mxWrongSortKey`). **Test:**
Griekspoor v Lehecka shape 3.36 / 1.366 → 3.49 / 1.355 (p1 +3.9%, p2 −0.8%) is not moved; −2.0% exactly is
(`test-step15-matches.mjs`, `tools/test-captured-pinnacle.js`; the larger-side rule fails both). Measured 13–26 Oct:
30-day basis moved 66 → 56 of 74; *Market got it wrong* 84 → 71 of 108; none gain.

**`matches.json`'s bet365 close** (`m.closingOdds`, `bsp-pipeline.js` `closeCutMs`; TEN-124 / TEN-179; founder 2026-09-26 card f8b311c9) is cut at, most proven first: the card state's ACTUAL start (`odds-card-state.json` `startTs`, keyed by the card-state key — the pipeline's `ocsMatchKey` is the page's, character for character), `m.startTs`, the joined Oddspapi fixture's UTC start, the in-play onset − 1 ms; else a dash. A carried close later than the cut, or from another book, is re-derived (self-heals). When the cut IS the card state's actual start, a carried close is also re-derived when the series re-read at that cut gives a different close (`keepCarriedClose`; founder 2026-09-27, TEN-295 comment 054dc038 item 2); on a fallback cut (no card-state start that run) a pre-cut carried close stands, because a later tick before a scheduled cut can be in-play. A re-read with no close never erases a proven one. Tests: Harris v Kovacevic (actual start 10:31:59Z, schedule 10:35Z) closes at the last bet365 prices before 10:31:59Z — 1.47 / 2.62 — never the 10:32:14Z in-play 1.50; Shang v Mannarino (actual 08:47:59Z) closes 1.44 / 2.75 (08:45:19Z), never the 1.37 / 3.00 carried from the 08:45:00Z scheduled cut; Sun v Safiullin (actual 10:06:06Z) 4.50 / 1.20 (10:05:33Z), never 4.50 / 1.17. It is no longer the completed card's Close (that is the Pinnacle board close above); it survives as the underway "last price before the off" fallback where no card-state row exists, and in `trading-report.js`.

Start-time ladder — **the earlier of the two clocks** (founder ruling 2026-10-28, close-rule corrections item 1;
replaces "Oddspapi first, the live flip only when they disagree by more than 5 min"):
1. Oddspapi `trueStartTime` (after the gate below) and our live-flip lower bound (last poll where the match was not yet
   live) both held → **the earlier one**, whatever the gap between them (the start-conflict flag still marks > 5 min);
2. only one held → that one;
3. neither → dash. A Kibl `scheduled_start` is a listing, never a start, and is never used.
`resolve_start` (`ten225-load-line-summary.py`) is the one rule — the line summary and the card-state builder read it,
so every Bet105 and Pinnacle close is cut there; the captured Pinnacle closes (`build-captured-pinnacle.js`
`actualStart`) apply the same earlier-of. **Test:** a flip 3 min (or 1 s) before trueStart is the cut; a flip after it
leaves trueStart (`test-ten225-load-line-summary.py`, `test-ten225-kibl-card-state.py`; the pre-ruling rule fails both).
Measured 13–26 Oct: 274 of 2,836 card-state match × book starts move earlier (median 3.3 min, max 9.1); 6 of 18 Bet105
stream closes change price, each to a tick recorded before the new start (Cerundolo v Navone 20 Oct: 2.22 / 1.709 at
09:35:53.8Z, flip 09:36:04.9Z — the old 2.31 / 1.667 was ticked at 09:36:20.9Z, after it).
- **Exception — ITF keeps its corroboration rule** (founder ruling 2026-09-17T10:45Z item 3, kept 2026-10-28):
  an in-scope ITF fixture's cut must agree with the live flip — trueStart missing or more than 5 min from the flip → the
  flip, **even when the flip is later**; no flip → dash. **Why:** ITF has no `trueEndTime`, so the 6-hour gate runs only
  its weak limb there and an ITF trueStart is the least trustworthy clock we hold; the flip is an OBSERVATION that the
  match was not live, so every tick at or before it is pre-start by construction. Earlier-of would let an unchecked ITF
  trueStart win. No ITF match is on the board (13–26 Oct: 0 affected). **Test:** `test-ten225-load-line-summary.py`
  "ITF: flip 20 min LATER than trueStart -> the FLIP is the cutoff".

**A live flag is a start only once play is seen** (founder ruling 2026-10-26, played-start-recorder). A close is a price from before the first ball: an early close is acceptable, a late one never is. **Test:** a `live_flip_log` row exists only after the board showed play (`match_played()`, the same rule as the line-price worker's `played()`: a game score, a set score above 0-0, a point, or finished). When play is seen within **T = 300 s** of the flag, the lower bound is the poll before the flag, never the play-seen time. When it is seen later, or is **already on the board at the first sighting**, the row has **no lower bound**, so no close is cut (dash; founder 2026-10-27: the poll before only proves the match was not listed live, not that no ball had been struck). A flag that leaves the live board before play is dropped. Every row carries `play_seen_at`, the measurement T is set from. **T stays 300 s** (founder 2026-11-05, after the Paris 2026 measurement: 9 of 36 singles flips kept at 5 min, play seen a median ~11 min after the flag): an unpriced match this leaves is priced from the snapshot order or is a dash, never by a wider T. Harness: `test-live-flip-played.sql` (named mutants).

**Pinnacle (approx.) before the start — no match is a dash because the recorder missed it** (founder 2026-11-01, Task B: "the
300 s rule stays for 'real close'. Where no start is verified, use the last pre-match Pinnacle price before the scheduled
start, labelled approximate."). **Test:** every played ATP main-draw, ATP qualifying and Challenger (+ qualifying) singles
match from 17 Sep 2026 (the verified-start era; Challenger and qualifying after 16 Sep with no archive close were dashes) with a held `pinnacle+30` payload gets a snapshot (source `oddspapi Pinnacle (before start)`, label
"Pinnacle (approx.)", book 11, hover "Pinnacle (approx.) · Pinnacle history, last pre-match price before the start, not a
confirmed close"): the last ACTIVE entry per side at or before the EARLIEST of api-tennis's scheduled start, Oddspapi's gated
trueStart and our first live sighting (`tools/tdarch.py sched-import`, every 3 h in `te-import-scheduled.yml`). The row names
which time set its cut (`start_source`); it is never a close and never counted as one; it ONLY FILLS A DASH: every other source
outranks it (lower feed and Database: close > start − 10 > api-tennis Pinnacle > Tennis Explorer > Bet365 > before start; the
brief: "don't touch any row that already has a price"). The scheduled time is used
here ONLY as an upper bound on the cut (an exception to the 2026-10-26 "rejects or stops only" rule, by this ruling); a price
after the cut is never read. ITF is out. The Pinnacle back-fill (`pinarch.py backfill`) pulls every started fixture with no
payload up to 3 h ago, not only those before 17 Sep: the post-start pull covers only flips with a verified start (27 Oct –
1 Nov: 65 of 202 ATP / Challenger flips), and the recorder missed 24 Oct 06:47Z – 26 Oct 09:37Z altogether (0abf713ac).
**Test:** `tools/test-tdarch.py` "before start", `tools/test-lower-master.js` "before start", `tools/test-approx-pinnacle.mjs`
"before start", `tools/test-historical-archive-sql.py` (the source's times rule).

**Another bookmaker, margin removed — after Pinnacle and Bet365, before the dash** (founder 2026-11-03: "use those books but
can you devig them?"; "fixed order, out of ROI"). A played match whose Tennis Explorer page lists neither Pinnacle nor
Bet365 takes ONE other book: the first the page lists in the fixed order `TE_OTHER_ORDER` (Interwetten > Betway > bwin >
1xBet > Ladbrokes > William Hill > Betsson > Betsafe > bet-at-home > BetVictor > 10Bet > Unibet), its last pre-match price per
side with the margin removed (p = 1 / ((1/q) / Σ 1/q), both sides from that one book), labelled "approx., margin removed"
with the book named in the hover. One book per match, never an average and never two books. It only fills a dash: every
Pinnacle and Bet365 source and Pinnacle before the start outrank it. **Never in Market edge yield or ROI** (flag `v`, skipped
like the lower levels and team events): a margin-free price is higher than any price that could be bet, so a yield on it
reads too good. Exchanges are never chosen (Betfair on Tennis Explorer is out of the order). The in-play rule applies as
for Tennis Explorer Pinnacle. **Test:** is a match with any Pinnacle or Bet365 price priced on another book? It must not be.
Do its two sides come from one book and sum to 100% implied? They must.
**api-tennis's other books too** (founder 2026-11-03, "find all the possible odds"): where api-tennis holds neither a Pinnacle
nor a Bet365 pair, the first of `API_OTHER_ORDER` (1xBet > Marathon > Betano > BetVictor > William Hill > …, tools/tdarch.py)
with both sides, margin removed — source `api-tennis · other book`, the same label, codes 40+ in the Database build, flag `v`;
its hover names the book and says "api-tennis snapshot, no timestamp". It ranks after Tennis Explorer's other book.

**Never the scheduled time** — it lands after the real start 58% of the time (p95 11 min), and matches often start *early* (median 11 min, one case 14 hours).

Reject `trueStartTime` when `end − start > 6h` or `end < start`.

**Bet105 close from the stream, and a suspension at the off** (founder rulings 2026-10-27 and 2026-11-02). The Bet105 close
is the Kibl stream's last price change before the verified start (`kibl_now_history`; the sweep only for a card the stream does
not carry); a push feed sends nothing while a price stands, so the last change is the price at the off unless the worker lost
history (a `kibl_now_gaps` row with lost_history, which stamps the close at the gap's start). **A Bet105 0.000 suspension after
the last price** is no close (a dash) — **except within 300 s before the verified start** (2026-11-02, "Yes, keep it"): that is
the book closing at the off, so the last price is the close, sighted AT the suspension (31 Oct: Medvedev v Alcaraz 61 s,
Lehecka v Struff 149 s, Zverev v De Minaur 218 s). **Test:** `test-ten225-kibl-card-state.py` "SUSPENSION AT THE OFF" (120 s
kept and stamped at the suspension; 360 s and 600 s dashed; mutant: the rule removed dashes the 120 s case).

**Bet105 switch validation (2027-01-02).** Across all tournaments, a suspension can set the close clock only
from 0 through 300 seconds before observed play. An earlier suspension cannot verify its own timestamp. Use the
first observed point as the upper bound and apply the existing suspension and resumption rules. No play evidence
means use the independent start ladder. Check legacy switches against unique play records before preserving a
published close. The mobile Upcoming fallback remains a pre-match quote and never becomes a verified close.

**Kibl Close = the last price SEEN before the actual start** (TEN-253 Fix 1, founder 2026-09-23). A row competes only if it is a real price (≥ 1.01), was **inserted before the start**, and **Kibl marks it `is_current`**. The winner is the one with the latest `min(last_seen_at, start)`, ties to the later insert; `close_ts` is that capped clock — **our** sweep clock, not Kibl's insert time, so it is published with `closeTsKind: 'sighting'` and never labelled vendor-insert. Test: a price still listed at the off closes at lag 0; a price never re-seen closes at its own sighting time.
- **Never a superseded row.** Kibl keeps superseded prices listed — the opener for the life of the fixture, and superseded non-openers after replacement (10 of 22 re-seen after a later row replaced them, run `35827198225`). Such a row caps to a perfect-looking lag 0 and would put an earlier price in the Close column. Exception: an opener that is **still** current (opened, never moved) competes normally.
- `inserted_on` is never the Close clock (it is Kibl's first-saved time). It survives only as the control arm `close_of_inserted_on()`.

**Oddspapi Close** = the line summary's close (reliable by construction, flag TRUE), else the book's last tick when `last_tick_is_prestart` is true against a resolved start (flag FALSE, even if that tick is within 60 min — the summary nulled it for a reason, e.g. the 21-day decay limb).
- ⚠️ **Known gap:** when the summary nulled the close AND the series carries any tick after the start, no older close is shown although a pre-start price existed — the summary stores the last pre-start tick's time but not its price.

**Within-60 flag** (`close_within_60`, founder ruling 2, 2026-09-23): TRUE when `close_lag ≤ 60 min` **and**, for a live-flip start, flip gap `≤ 300 s`. The 21-day archive-age limb does **not** apply to Kibl — it has no history, so every Kibl close is captured live.
- **Display (founder TEN-377, 2026-10-03: ruling 2 binds stats only):** every close is shown. On the **Completed card face** an older close is white mono 15/700 with its Move, like any other — no muted style, badge or dot; its hover reads `"[book] · [price] · last seen Xh Ym before the start"`, and the odds pop-up's note line reads `Close seen 2 h 22 min before start · Bet105` when it is older than 60 min. The underway Now-slot fallback keeps its muted older close and `"[book] · last seen X min before start"`.
- **Numbers:** CLV, ROI, upsets, the header Upsets count and the close-based sorts (closing favourite, upset, market got it wrong) read **only** within-60 card-book closes (`_mcCardCloseDerivedOf`). Test: an older close changes none of those figures; one older leg disqualifies the pair. **Exception — the Move (founder TEN-403, comment 414de0fe, 2026-10-09):** the Completed card's Move, the Completed Biggest market move tile (`mxCompletedBiggestMove`) and the "Biggest move" sort (`moveScore`) rank EVERY close the cards show (`_mcCardCloseOf`, any age) on the printed move (`mxMovePct`) — one figure from one set, so the tile always names the largest **drop** a card prints (CHANGES_2026-11-11 B4: the shortening side only; a drift never ranks), with that card's player. Test: `test-ten403-matches.mjs` (tile = largest printed card Move, older close included; mutant: a within-60-only tile), `test-ten253-close-display.mjs`.

One-sided close = dash on both sides.

---

## Line prices (bet105, Kibl)

- **Source and path (founder 2026-10-25):** the live Kibl worker on Fly (`kibl-stream/line_engine.py`) writes `line_prices_current` / `line_price_ticks`. The page reads the current table by REST with the publishable key (`line-prices.js`). Never a repo shard, never an Actions job. **Test:** no line price is committed to the repo, and the browser can SELECT current only.
- **Guards before write:** the four guards run on a fixture's whole ladder before any row is written.
- **Stale (founder 2026-10-25):** a price is current only while the worker's last heartbeat is **≤ 180 s** old (`STALE_MIN = 3`, the same rule the match-winner Now uses), the worker reports line writes on and landing, and the broker is connected. Past that, the face dashes `— stale` and the last price moves to the hover. **Test:** at 181 s it dashes, judged in milliseconds, not on the rounded minute label.
- **Age on screen:** every priced cell shows minutes since that heartbeat ("0m ago").
- **Where (founder 2026-10-26):** a line price belongs to a match. It shows only in the match card — the H2H tab's Hot lines, the Key factors H2H card, and Market edge → Derived lines (both players). Never on the player profile, never on the standalone Head-to-head page. **Test:** `test-line-prices.mjs` 7.
- **Completed / started match (founder 2026-10-26):** the line's **close** — the last guarded pre-match price, captured once by the worker when it sees the first in-play row with the fixture's full ladder held (`close_src = 'live-flip'`) — labelled "Close", never an age. A pair dashed at the start, a start learnt at a join or a restart, or no close on record = a dash. **Test:** `kibl-stream/test-line-engine.py` 12, `test-line-prices.mjs` 9.
- **Before the worker's closes (open, report only):** completed matches before the live-flip capture show a dash. Whether to show the Pinnacle line close (`oddspapi_line_summary`) labelled with its book is the founder's call.

---

## Known open issues

- **api-tennis coverage collapse**, two events, ruled not our fault: 12 Sep books 13 → 9 with Superbet and Unibet to zero; 16 Sep broad fall, bet365 191 → 4 priced fixtures. SBOBET is the only book rising. Question to api-tennis drafted.
- **Davis Cup:** no book prices most rubbers (bet365 0 of 32 on api-tennis, 6.7% historically on oddspapi). Those dashes are a tier fact, not a defect.
- **Deploy leg** is ~26 min median, tick-only — now the binding term on freshness.
