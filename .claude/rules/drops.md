# Pre-match drops page and its endpoint (TEN-294)

Founder rulings of 2026-09-26: path B′ (TEN-293 doc `refresh-speed`), the design approval, and the
answers on card 37612d3d (TEN-294 doc `design`). Suite: `test-ten294-drops.mjs`.

- **The page's data comes from the separate `stennisfy-drops` Fly app.**
  **Test:** every host the drops page fetches data from is `stennisfy-drops.fly.dev`, which is not `*.github.io`, not `kibl-stream`, and not Supabase.
  `kibl-stream/fly.toml` has no `[http_service]` and no `[[services]]` block.
  *Exception:* none. A faster path for Challenger/ITF is the Kibl "Now" worker (point 8), not a second endpoint.

- **A row is an alert the live Telegram drop bot already wrote.**
  **Test:** every row id resolves to one `ten280_bot.alerts` (Bet105) or `ten287_bot.alerts` (Superbet) row with `mode = 'live'`.
  Nothing on the page re-detects a drop. The drop rules are therefore the bots' rules: ≥5% against the price 10 min earlier, no floor, a 30-min cooldown per match (per book), ML pre-match men's singles.
  *A new book* joins when its bot writes an `alerts` table of the same shape, as one more branch in `drops_api.snapshot()`.
  **An odds-api.io book joins by config** (founder 2026-11-05, Napoleon Sports BE): `ten287_bot` scans every book in
  `ten287_bot.config.books` (`tools/ten287-books.sql`; the book must also be in `ten287_rec.config.books`), one alert per
  book (the cooldown is per book, so Superbet and Napoleon dropping together are two alerts), each headed with its book
  ("🟢 NAPOLEON SPORTS BE DROP"); the feed and the page read `a.book`, so its rows appear with no page change.
  **Test:** `tools/test-ten287-books-sql.py` (control: the single-book tick never alerts Napoleon). Measured 4 Nov 12:45Z –
  5 Nov 05:00Z on 397 matches both books price: 174 Superbet / 173 Napoleon 5% drops, 140 within 10 min of each other
  (median Napoleon 30 s later, 90 within 60 s — our polls are 30 s apart); same price at the same moment 33%, Napoleon
  lower 42%, higher 25%.

- **"Dropped to" and "Latest" are two fields, each with its own clock.**
  "Dropped to" is the alert's price. "Latest" is the side's latest *pre-match* price, read with the bot loader's own filters and side mapping (per alert, on indexes; calling the loader itself full-scans the Kibl tables).
  **Test:** a row's "Latest" is never labelled as, or substituted for, "Dropped to", and a missing value renders "—".
  **"Now" on a started or finished row = that book's own last recorded snapshot before the start** (founder card 939259c6, 2026-10-11), never the Today's Matches card's Close and never an alert price. **Test:** for a cut row, "now" equals the last Bet105 / Superbet tick recorded before `liveAt` (else the scheduled start). ⚠️ Known gap: the endpoint reads Bet105 from sweep rows + the stream's *current* price only, never `kibl_now_history`, so on a cut row it falls back to the last alert price (Hurkacz 2.50 vs the true 2.49; Carabelli 7.63 vs 7.33) — fix tracked separately (TEN-429).

- **Match status is api-tennis's, never a vendor's `pending`** (founder comment bef04c62 + card 518c56f0, 2026-09-26; supersedes the "Started" badge). Evidence: TEN-297 doc `status-feasibility` (Superbet: 21 of 27 alerts with a live time fired after the match went live).
  **Test:** every row carries `status` ∈ `not_started | in_play | finished | unknown`, from:
  - **`liveAt`** = our 10-second live poller's first live sighting (`live_flip_log`), joined on both players — the surname (accents, hyphens and a Jr/II suffix ignored) and a shared given-name initial whenever both names carry given names ("Adolfo Daniel Vallejo" = "D. Vallejo") — a start within 24 h, and exactly one candidate; a row refused on initials gets the match through its group;
  - **in play** = on the current live board (`live_snapshot`), or went live and api-tennis `get_fixtures` by `event_key` is not terminal;
  - **finished** = api-tennis `event_status` is `Finished`, `Retired` or `Walk Over` (the status word wins over `event_live`);
  - **not started** = no live sighting and the start has not passed, or api-tennis shows it not started; **unknown** = no single api-tennis fixture, or Cancelled/Postponed (labelled, never passed off as a status).
  - **One match, one status:** rows of the same two players with starts within 24 h share the best-evidenced status (a live sighting beats a schedule), so one match never reads two ways.
  - api-tennis is asked in UTC (`timezone=UTC`; its default zone moves with daylight saving); by-day lists (the start's day, plus a neighbour within 6 h of midnight) are fetched one day per call in the background; a fixture joined from a list is re-asked by `event_key` until terminal; empty or failed answers are cached 10 min.
  - Repeat alerts of one selection × book share its latest pre-cut price.
- **The list is upcoming matches only** (TEN-427 r2, founder comment 20de43fe, 2026-10-11; supersedes card 518c56f0 Q1's three views Upcoming · In play · Completed — the reference has no Matches control). A row leaves the list at its scheduled start — the Today's Matches card's start when matched (`cardStartMs`), else the vendor's — or earlier when the feed marks it live (`liveAt`, `in_play`, `finished`, or a `cutAt`). A row with no start is not listed. There is no Matches control, no In play / Completed count and no "Status unknown" badge: an `unknown` row whose start is still ahead is just an upcoming row. **Test:** `test-drops-v2.mjs` "selections" (a started match is not listed).
- **A row's prices stop at the live start** (Q2 = a; endpoint). **Test:** every price the endpoint serves for a started or finished row was recorded before `liveAt`. With no `liveAt`, the feed stops at the scheduled time once it has passed: api-tennis's when a fixture is joined (the vendor's only when earlier by ≤ 3 h), else the vendor's; this includes **unknown** rows. That is the scheduled time's only permitted use (founder ruling 2026-10-26): conservative only — reject a price or stop collecting / showing; it never creates a start, cuts a close or labels a start. A row with no recorded price before the cut is not served. No in-play price is ever a pre-match figure; nothing is invented after the cut. (The page lists no cut row since the r2 ruling; the cut still bounds every chart.)
- **The endpoint holds 72 h** (Q4 = b): alerts and their lines from the last 72 h.
- **The 🔵 POLYMARKET DROP bot** (founder 2026-11-01; `tools/poly-drop-bot.sql`, schema `poly_bot`, pg_cron `poly-drop-bot` every 30 s,
  installed by `poly-drops.yml`). Same rules as Bet105 / Superbet: ≥ 5% vs the price 10 min earlier, 30-min cooldown per match, ML,
  pre-match men's singles, ATP only (the `drops_scope` trigger), cut at the live start (`drops_live.cuts_287`). Reads the shared
  odds-api.io recorder (`ten287_rec`, book `Polymarket`); posts to the drop chat (the Superbet bot's Vault names). Polymarket only:
  - **Liquidity** = odds-api.io `depthHome` / `depthAway` = **dollars** at the best back price (measured 1 Nov: Halys 348 = 589.78
    shares × $0.59 on Polymarket's own book). **An alert needs ≥ `poly_bot.config.min_depth` ($100, founder lean, one row; NULL =
    none) before AND after the drop**; a missing depth is not enough.
  - **Traded on match** = Polymarket's Gamma API event `volume` (every market on the match), written by the pipeline
    (`tools/polymarket-volume.mjs` → `poly_bot.volume`); joined on both surnames + initials and a start within 36 h, exactly one
    candidate, else "—".
  - **Match-winner liquidity** = Polymarket's `liquidity` for the match-winner market only (its whole order book, every price,
    both sides; founder 2026-11-01 "just that market"), same join, "—" without one.
  - Not on the Dropping Odds rows (`drops_api` reads the Bet105 / Superbet alerts only); the price box shows Polymarket's line
    because it lists every recorder book, under its own group **"Prediction market"** (founder 2026-11-01; `bookCls` →
    `prediction`, after Sharp and Soft), never Sharp or Soft. On the cards' Market Signal it is named "Polymarket".
  **Test:** `tools/test-poly-drop-bot-sql.py` (real throwaway Postgres; CONTROL: no minimum → the $50 drop alerts).
- **The 🟣 KALSHI DROP bot** (founder 2026-11-01; `tools/kalshi-drop-bot.sql`, schemas `kalshi_rec` + `kalshi_bot`, pg_cron
  `kalshi-recorder` + `kalshi-drop-bot` every 30 s, installed by `kalshi-drops.yml`). Source: Kalshi's **public** API (no key):
  series `KXATPMATCH` (ATP match winner, main draw + qualifying; one market per player). Same rules as the Polymarket bot:
  ≥ 5% drop of the decimal price **1 ÷ yes_ask** vs 10 min earlier, 30-min cooldown per match, ≥ `kalshi_bot.config.min_depth`
  ($100) at the price before AND after (dollars = contracts offered × price), ATP only (`drops_scope`). **Live cut** = the earlier
  of our live-flip sighting (exactly one, both surnames + initials) and the matched api-tennis fixture's scheduled start
  (`kalshi_bot.match_fx`) — the schedule only ever stops a feed early. **Kalshi's own occurrence / expiration times are listing
  placeholders, never a start** (measured 1 Nov 2026: every 2-Nov Paris match read 1 Nov 13:00Z); the fixture start is used for
  the cut, the ATP scope and the arbitrage join. Traded = both markets' contracts (live, $1 each); match-winner liquidity = the whole book of both
  markets (Σ price × contracts, every resting bid) from `tools/kalshi-volume.mjs`. Telegram: the drop chat. Not on the Odds tab
  or the Dropping Odds page (Kalshi is not an odds-api.io recorder book). **Test:** `tools/test-kalshi-drop-bot-sql.py`.
- **Arbitrage + divergence engine** (founder 2026-11-01; `tools/arb-engine.sql`, schema `arb`, pg_cron `arb-engine` every 30 s,
  installed by `arb-engine.yml`). **Fair price = Pinnacle's, read as Bet105 with the margin removed** (founder): p = (1/a)/(1/a+1/b).
  Sources, each joined to ONE api-tennis `Atp Singles` fixture (`drops_scope.fixture`, both surnames + initials, start within
  24 h, exactly one both ways): Bet105 (`kibl_now_card`, live while the worker heartbeat <= 180 s), the soft books in `arb.config.soft_books`
  (Superbet + Napoleon Sports BE, founder 2026-11-05; a book outside the list is never read) and Polymarket (`ten287_rec`, live
  while that book answered within 3 min), Kalshi (`kalshi_rec`, same). The api-tennis bookmaker collector
  (`ten216_test_odds_changes`) last wrote on 30 Sep 2026 and is not a source. **Fees**: Kalshi taker 0.07·q·(1−q) (series
  fee_type quadratic_with_maker_fees, multiplier 1); Polymarket taker rate·q·(1−q) (Polymarket's docs: fee = C × feeRate × p × (1 − p); Sports
  0.05, makers free); books none; both in `arb.config`. **DIVERGENCE** = a source's after-fee price >= `div_min` (5%)
  above fair; **ARB** = back each player at a different source with locked-in profit >= `arb_min` (1%) after fees, best pair
  per match, stakes by 1/e. A prediction-market leg needs >= `min_liq` ($100) at the price. **Retirement mismatch is
  flagged, never excluded** (founder): a prediction market (pays the player who advances once a ball is played) against a
  bookmaker. Telegram ⚖️ ARB / 📐 DIVERGENCE to the arbitrage chat, one per match + kind + source(s) per 30 min. No page: the Dropping Odds
  → Arbitrage view (`arb-page.js`) was retired by the founder on 2026-11-23; `arb_now()` stays for the engine and alerts.
  **Test:** `tools/test-arb-engine-sql.py`.
  **No alert on a withdrawn match, any kind** (founder 2026-11-03: four ⚖️ ARB of +26% on Davidovich Fokina v Kouame after
  the withdrawal, off a frozen Polymarket book): the fixture spine carries api-tennis's `event_status` / `event_winner`
  (`drops-scope-fixtures.mjs`, every pipeline run) and `arb.fixture_closed` (walkover, retired, cancelled, postponed,
  abandoned, finished, awarded, default, withdrawn, suspended, interrupted, or any winner) takes the match out of prices,
  divergences and arbs; the live alert also needs the board's own status open. A pre-match arb above `arb_max` (10%) is a
  settlement artefact and is never offered. Kalshi's price time = when we saw it (its `updated_time` read 15:00 for a 09:38
  price). **Test:** `tools/test-arb-engine-sql.py` ("walkover", "arb_max").
  **The page reads the stored result** (`arb.snap`, written by every tick) while it is ≤ 10 min old (founder 2026-11-03),
  recomputed only after that. **A failed Telegram send is re-sent once** while ≤ 15 min old, any kind (`arb.alerts.retries`).
- **Our Polymarket recorder** (founder 2026-11-04: free the odds-api.io slot for Napoleon Sports BE). `tools/poly-recorder.sql`
  + the live worker: every ATP / Challenger Polymarket match on the public CLOB websocket → `public.poly_rec_push` every 15 s
  → `ten287_rec.events` / `ticks` in the odds-api.io recorder's shape (back = 1 / best ask, depth = shares × ask in dollars,
  event = 900 000 000 000 + the Polymarket id, tier from the one api-tennis fixture both players join, one `requests` row
  per push as the engine's liveness test). A tick on a price change, a ≥ 20 % move in the dollars at it, or every 5 min.
  Label `polyrec.config.book`: 'Polymarket CLOB' during the parallel run (`arb-engine.yml` mode `poly-compare`), then
  `poly-switch` makes it 'Polymarket' and drops it from `ten287_rec.config.books` in one transaction. **Test:**
  `tools/test-poly-recorder-sql.py`, `recRows` in `tools/test-live-arb-recorder.mjs`.
- **Live arbitrage with bookmakers** (founder 2026-11-08: "implement the live arbitrage for bet105 and the prediction markets,
  then napoleongames with bet105 and prediction markets"). The live worker also reads the odds-api.io WebSocket (secret
  `ODDS_API_IO_KEY`; the account's selected books = Bet105 + Napoleon Sports BE, match winner, tennis). ATP singles events from
  `GET /events` (league `ATP - …`, never Doubles / Challenger / WTA / UTR) join a Kalshi / Polymarket match by both names,
  either way round, starts within 36 h, exactly one each way; a new match is seeded once from `/odds/multi`, then the stream
  keeps it. A `deleted` / `no_markets` message removes that price at once; a 1.00 placeholder or a book over 101% is no price;
  a closed socket clears every price, then reconnects (2 s doubling to 30 s, `lastSeq`) and reseeds. Every direction with a
  bookmaker leg is checked after fees (Bet105 × Kalshi / Polymarket, Napoleon × Kalshi / Polymarket, Bet105 × Napoleon);
  Kalshi × Polymarket keeps its own path. A bookmaker publishes no stake limit: it never caps the size, the $100-to-lock-in
  rule applies only to a gap with a prediction-market leg, and a bookmaker-only gap posts with its split. Every live row
  carries `legs[]` (venue, price, after-fee, stake, share, clock, link); ⚡ prints a 🔗 per leg and a retirement warning when a
  bookmaker is in it; the page reads the same legs. **Test:** `tools/test-live-arb-recorder.mjs` (feed, join, directions),
  `tools/test-arb-engine-sql.py` (bookmaker gaps post, cooldown, message, arb_now).
- **Live arbitrage, Kalshi × Polymarket** (founder 2026-11-02, "Let's go!"; ATP tour only). `tools/live-arb-recorder.mjs`,
  run by `live-arb.yml` (main only, 350-min runs, an hourly start keeps one queued so the next starts as the current ends):
  Polymarket's public CLOB websocket (every book change) + Kalshi's public `KXATPMATCH` list every 2 s (YES ask + size; the
  opponent's NO ask as the other way in, never sized). Only the current Polymarket socket reacts to a close (a replaced one is ignored); a dropped feed
  clears its books, so no gap is ever read off a dead feed; a match whose two Polymarket asks sum under 0.98 is not read
  (an inconsistent book). **Kalshi's websocket** (founder 2026-11-03): with the repo secrets `KALSHI_API_KEY_ID` +
  `KALSHI_PRIVATE_KEY` the worker reads Kalshi's `orderbook_delta` feed (RSA-PSS signed headers) — YES ask = 1 − best NO bid,
  NO ask = 1 − best YES bid, each sized — and polls the list only every 30 s for new matches; without them, or while the
  feed is down, the 2-s polling stands. **Thresholds ruled** (founder 2026-11-03, "Yes"): 1% after fees, $100 to lock in,
  10 min per match + direction. **Only when there is time to place both bets** (founder 2026-11-03): the worker reads the live
  score board (`live_snapshot`, the Live page's 10-s feed; ≤ 30 s old, the pair joined to exactly one ATP singles fixture by
  both names) and an alert needs the game at 0–0 — `set` (a new set, the set break), `changeover` (odd games played: players
  sit) or `game` (even: a new game, the serve changes) — never a point under way, a tiebreak (6–6), a stale or unmatched
  board, or a board status that is not "Set N". **Test:** `boardPhase` in `tools/test-live-arb-recorder.mjs`. **Stakes in dollars** (founder 2026-11-04): ⚡ shows the stake per leg (contracts × each leg's
  cost with its fee), the total, the payout (contracts × $1, whoever wins) and the profit; ⚖️ shows the same at the largest
  total the prediction-market leg's book takes at its price (`arb.max_total`: liq × price / eff over its share), or per $1,000
  when both legs are bookmakers (limits unknown). Tiebreak sets read "7–6(5)" (`setText`). **Euros** (founder 2026-11-04): every amount reads
  "€… ($…)" at the ECB reference rate (`arb.fx`, api.frankfurter.app via pg_net from `arb.tick()`, at most every 6 h); a rate
  older than 4 days is not used and the amount stays in dollars. **Chats** (founder 2026-11-05, replacing 2026-11-04's split): ⚡ LIVE
  ARB, ⚖️ ARB and 📐 DIVERGENCE all go to the arbitrage group "Arbritage Bot" (Vault `arb_telegram_chat_id`); the drop bot
  posts them; no arbitrage chat stored → the drop chat (`arb.send(text, kind)`). A pair joins on both names, exactly one candidate each way; Kalshi
  Challengers (`KXATPCHALLENGERMATCH`) are never read. Gap = back one player on each market for < $1 after both taker fees
  (the engine's 0.07·q(1−q) / 0.05·p(1−p)). Every 5 s the positive gaps + a heartbeat go to `public.arb_live_push`
  (service role). **Test:** a gap posts ⚡ LIVE ARB (arbitrage chat, the engine's `arb.send`) only when edge ≥ `config.live_min`
  (1%), ≥ `min_liq` ($100) to lock in, the match has started (Polymarket `live` or its start passed; before the start the
  30-s engine covers it) and the Kalshi event is `KXATPMATCH-`, once per match + direction per `live_cooldown` (10 min).
  `arb_now()` carries `live` only while the last push is ≤ `live_hb_max` (90 s) old; otherwise the page draws no live
  section (no feed-status text). Bet105's in-play prices come from the Kibl stream (rule below). **Test:** `tools/test-live-arb-recorder.mjs`, `tools/test-arb-engine-sql.py`
  ("LIVE").
- **No Bet105 leg while the Kibl stream is behind** (founder 2026-11-12, "Pause and fix", after both 11 Nov live signals
  were false: the Fly worker read Kibl up to ~2 min late). Bet105's in-play prices come only from the Fly worker
  (`kibl-stream/now_worker.py` → `kibl_live_ml`), which writes off its consume loop and keeps one stream-position row there
  (`fixture_id` 0, `fixture_participant_id` 0: `kibl_inserted_on` = the newest Kibl time read, `received_at` = when the worker
  read it), written at least every second after the price history. **Test:** a gap with a Bet105 leg is refused twice
  unless that row is ≤ 5 s old and `received_at − kibl_inserted_on` ≤ 5 s — in the recorder (`kiblStreamCheck`:
  no in-play Bet105 price at all) and in `arb_live_push` (`arb.config.live_stream_lag` 5 s, `live_fresh` 5 s);
  `tools/test-live-arb-recorder.mjs` ("Kibl in-play: only while the stream worker is current"), `tools/test-arb-engine-sql.py` (four refusals + control),
  `kibl-stream/test-live-ml.py` (position row, no database call in the loop). Pause switch: `arb.config.live_min` 1000
  (normal 1). Measured after the deploy (12 Nov 02:27–04:00Z): position lag 0.02–1.0 s, history ≤ 1.1 s a minute.
- **NoVig: not built** (founder 2026-11-01 "try NoVig as possible"): its prices and book need a signed key from a NoVig account
  (`docs.novig.com`, Ed25519 / P-256); the only keyless route lists market types (ATP: MONEY, SPREAD, TOTAL). Two ways in: a
  NoVig account key, or NoVig as an odds-api.io slot (odds-api.io lists "NoVig", active).
- **The Telegram drop bots stop at the live start too** (TEN-299, founder comment 8585095a, 2026-09-27; installed from `tools/ten299-live-cut.sql` by the drops workflow).
  **Test:** each bot's `load_ticks` removes every tick at or after its match's cut, and each bot's `scan` evaluates nothing at or after the cut. So no alert fires on a started or finished match, and every drop is measured against a pre-match price. A backtest of the last 24 h holds 0 alerts at or after a cut (`ten299_after_cut`).
  The cut is the live sighting, joined as the endpoint joins; when ambiguous, the vendor's scheduled start. A match with no sighting is not cut (the vendor start is not a live signal).
  ⚠️ The bots' branches (`ten280-probe`, `ten287-probe`) still carry the pre-TEN-299 `load_ticks`/`scan`: a re-install from them reverts this until the drops workflow runs again.

- **One database read per cadence, fanned out from memory.**
  **Test:** any number of requests on any route triggers zero database reads.
  Reads run every 30 s (the bots' tick), aligned to 3 s after the Bet105 bot's run: never less than 10 s apart and never more than 33 s.

- **Stale data is never presented as current.**
  **Test:** `generatedAt` advances only on a successful read. The page shows it only as the header's **Updated** stat (HH:MM, data time, never the fetch time). Past 5 min — or when the endpoint cannot be reached — the page shows the v2 banner (below) and dims the rows; Updated keeps the last read's HH:MM in `stennisfy.tz`.
  Before the first good read, `/drops.json` answers 503, never an empty list.
  *Exception to CLAUDE.md's "no infrastructure warning" non-negotiable* (founder, card 79e9db02 Q3, 2026-09-26; wording = the v2 export, founder brief 2026-11-23): this one banner, worded exactly as the export draws it — red dot, "Feed disconnected", "Showing prices as of HH:MM. New moves appear once the feed reconnects.", Reconnect (a refetch). Nothing else on the page names a feed, bot or service. Source-by-source health lives in `/status.json` and the watchdog.

- **The read is bounded on the database, not only in the app** (founder 2026-10-30, after the 29–30 Oct overload).
  **Test:** role `drops_reader` carries `statement_timeout = '20s'`, below the app's 25 s `query_timeout`, so the server stops a slow read before the app abandons it. The app's own startup option did not bound the reads: they ran 17–19 min each, five at a time, the last stretch blocked writing to a dead socket, which no timeout cancels. `drops_api.lines` does each pass once: materialized fixture/event keys, `lastSeen` in one grouped pass, no per-book or per-selection re-scans. Output stayed md5-identical at 24/48/72 h; measured 7.5 s → 0.8 s. `ten294-drops.yml` dispatched = SQL only, never a Fly deploy (`test-ten294-drops.mjs` "overload 2026-10-30").
- **The database link is verified TLS or nothing.** The Fly app verifies the pooler against the bundled Supabase Root 2021 CA and refuses to start without it.
  **Test:** the connection URL carries no `ssl*` parameter (in node-postgres one overrides the CA silently). Failures are public only as a code, never the driver's text.

- **A stall reaches the founder by Telegram**, in the same chat as the drop alerts. The watchdog runs outside the Fly app, in pg_cron.
  **Test:** it alerts when the endpoint is unreachable 3 times in a row, when data is more than 5 min old, or when any source is past its limit. An alert counts as delivered only once confirmed *sent*.

- **Access is open while the product is in search and development** (founder, card 37612d3d).
  CORS allows exactly `https://michaeldk1996.github.io`. CORS is not access control.
  *Revisit before members:* the gate would verify the Firebase ID token on the Fly app, which needs no database read.

## The Dropping Odds page — final design on the v2 model (handoff `design_handoff_dropping_odds_final_2026-11-27`, LOCKED; founder rulings 2026-11-23 and 2026-11-28)

Supersedes every earlier page ruling (TEN-294 export, the TEN-301 price-move box, TEN-427 step 14, the 23 Nov v2 layout).
Source = `site/Dropping Odds v2.dc.html` of the final handoff (template + `renderVals`); the file wins over its README and
README over the decisions file. **The desktop page and the price history box are the file's own markup**: its template is
compiled into `drops-page.js` (`dcDesk`, `dcDrawer`, generated by `dc/compile.mjs` — every literal colour mapped to a
token, `--do2-*` / `--do3-*` in `tokens.css`; hover styles to generated classes) and filled by its logic ported onto the
real feed (`pageVals`, `drawerVals`). The phone is the file's isMob block compiled the same way (`dcMob`, founder 2026-11-29). Page
files `drops-page.js`, `drops-page.css`. Suite `test-drops-v2.mjs` (a frozen slice of the real feed,
`tools/fixtures/drops-v2.json`) + `tools/test-drops-v2-mutants.js` (0 may survive).

- **One card per selection (a player to win a match), built from the endpoint's `lines`.** A line is one match side with
  each book's change-only series for that side and the opponent; a side with its own line takes it, else its opponent
  line's `other`. Match meta (tier, start, status) = the match's newest alert row. **Test:** one card per selection; both
  sides of a match; nothing at or after the live start; upcoming only (the r2 rule above).
- **The roster = books the page has a source for**: Sharp Pinnacle (Oddspapi `pinnacle+30`, from a board-matched card's
  TEN-295 chart shard — ATP only; never spliced) and Bet105 (Kibl); Soft Superbet and bet365 (odds-api.io; owner 2026-12-09:
  bet365 took Napoleon Sports BE's slot, the feed's "Bet365" reads as bet365);
  Prediction markets Polymarket and Kalshi (founder 2026-11-28: "link it" — our own recorders; a market the endpoint does
  not carry for a selection reads "No line"). More books join as sources arrive (founder 2026-11-28). A book not seen for
  24 h is not quoting. **Test:** the roster is exactly those six; the design's other books never ship.
- **Every figure is computed at render from the two prices printed beside it** (the file's `rd` / `calc`, on 2 dp prices,
  half away from zero): drop % = (first − now) / first, implied = 100 / price, pts = implied now − implied first. The first
  price is the first one Stennisfy recorded, never claimed as the opening line: the subtitle reads "Prices that have
  shortened since we first recorded them." (founder 2026-11-28, over the file's "since they opened"). **Sharp = Pinnacle;
  where Pinnacle has no line, Pinnacle** (owner 2026-12-07, replaces the 2026-11-23 "Bet105 without its margin"):
  Pinnacle = every Bet105 price / 0.9956 (Bet105 = Pinnacle × 0.9956, the Model page's factor), keeping Pinnacle's
  own margin, never de-vigged. **Members never read "Bet105"**: the roster row, the sharp label ("Sharp · Pinnacle"),
  the legend and the chart note all say Pinnacle; it is not offered as the compared line while it is the sharp one. Soft = the average of the soft books with two
  prices; prediction markets are never soft or sharp, only their own line, row and the best price. **Test:** the README's
  2.12 → 1.46 = 31.1%, +21.3 pts; own 2.10 / other 1.80 → 2.1667; never the soft figure in the sharp slot.
- **An open tab finds Pinnacle's opener without a reload** (founder 2026-12-11): while a card's shard carries no Pinnacle
  line, the page asks for it again every 15 min (`PIN_RECHECK_MS`, `forgetOddsShard` in the dashboard), and a card that has
  its line is never asked again. **Test:** an open tab whose card gains a Pinnacle +30s series reads Pinnacle's first tick
  as its opener within 15 min, with no reload (`test-drops-v2.mjs` "founder 2026-12-11"; red on the pre-fix page).
- **Meaningful only and the Sharp move chip** (the file's `isMean`): the sharp reading — Pinnacle, or Bet105 without its
  margin (founder 2026-11-28) — moved 5 pts implied or more ("Strong sharp move"), or 2 pts or more with at least half of
  the soft books following ("Sharp move"). The chip's title names the source. **Test:** both thresholds, the soft-follow
  condition, a Bet105 no-margin move counts.
- **Sorting** (founder 2026-11-27, the soft-drop fix): Biggest sharp drop = every sharp reading first by its drop, the
  rest by their soft drop; **Biggest soft drop = the soft reading only: drops largest first, then no move, then rises
  (smallest first), then no soft reading** — a missing reading never ranks above a rise; Drops in = Drop % or Pts implied
  (switching resets the sort to the drop); Latest move; Starting soonest. Min drop reads the soft reading under the soft
  sort, else either. **Test:** the soft order on the frozen feed (fails on the pre-fix build), the soft filter.
- **Missing is a dash plus its reason** ("No sharp line", "No line", "One price", "No move"), never a zero.
- **Owner 2026-12-01 (design pass in chat, approved from Before / After pictures):** (1) the "?" box says what the page
  does: "Sharp is Pinnacle, which tends to move first." (owner 2026-12-07)
  and Meaningful only "Keeps a selection when the sharp line has moved it by …" (was "Sharp is Pinnacle" / "when Pinnacle
  has moved it", older than the 23 / 28 Nov rulings); (2) a last block "Drops and the list": "Drops at the top counts the
  selections whose sharp price has fallen, or the soft price when you sort by the biggest soft drop. The list can hold
  more: selections that moved only on the other reading."; (3) a card's timing rows carry no "Opened · biggest move"
  caption (their two column labels say it); the archive table's head keeps its own. **Test:** `test-drops-v2.mjs` "cards".
- **Header** = the file's card: Drops · Biggest (in pts under Drops in = Pts implied) · Updated = the read's
  `generatedAt` HH:MM in `stennisfy.tz`, "—" before the first good read. No count line under the tabs (README §3).
- **Prediction markets in the lines** (founder 2026-11-28, "link it"): `drops_api.lines()` (`tools/ten294-drops-lines.sql`)
  joins our Polymarket CLOB recorder's events (`ten287_rec` events from 9e11, label `polyrec.config.book`, kept out of the
  odds-api.io match lookup so they never make a match ambiguous) and Kalshi's per-player markets (`kalshi_rec`: price = 1 /
  yes ask, open markets only) to each selection, exactly one candidate each, pre-match. Installed with
  `ten294-drops.yml` steps=lines: the install and a `snapshot(72)` timing check in one transaction, rolled back past 10 s.
  **Test:** `test-ten294-drops.mjs` "prediction markets in the pop-up lines".
- **"Biggest moves of the past days" (the archive)** (founder 2026-11-28, design `Dropping Odds Archive.dc.html`): one
  record per selection the drop bots flagged (a selection in `lines(72)`) once its api-tennis match is decided (Finished or
  Retired with a winner; a walkover never). `drops_archive.collect()` (pg_cron `drops-archive-collect`, :07 / :37) stores its
  recorded series cut before the verified start (`live_flip_log_current`), insert-only, 90 days (`tools/drops-archive.sql`);
  the endpoint's `/archive.json` computes the figures (`stennisfy-drops/archive.mjs`) and adds each match's set score from
  api-tennis. **Sharp = Pinnacle's own Oddspapi series where we captured one, else Bet105 / 0.9956** (founder 2026-12-11,
  "fix everything", replacing owner 2026-12-07's Bet105-only archive): `drops_archive.read()` adds each record's
  `Pinnacle +30s` ticks from our capture (`capture_tick`, the side by the card's names in `capture_card`, cut before the
  verified start; read at read time, so older records get it too), and `archive.mjs` reads the whole sharp line from it
  when it holds two prices or more — one source, never spliced with Bet105. **Test:** is the archive's sharp opener, for a
  match whose Pinnacle +30s series we hold, Pinnacle's own first tick at its own time? It must be (`tools/test-drops-archive.mjs`
  "founder 2026-12-11", `tools/test-drops-archive-sql.py` "read(): Alpha = card p2"). Named Pinnacle wherever the file says Pinnacle. **A close only at a verified start**: without one the Closed cell is a
  dash and the drop reads to the last recorded price. A rise is not a move (only drops are listed). Yield = 1u at the price
  right after the biggest sharp move, shown from 5 moves. Opened from the header link; back and Escape return.
  **Test:** `tools/test-drops-archive.mjs` (the reader; Bet105 no-margin = the page's rule point for point), `tools/test-drops-archive-sql.py`
  (real Postgres: cut, insert-only, decided only, one fixture, 90 days, reader-only), `test-drops-v2.mjs` "archive".
- **Price history box:** three tiles (Sharp, Soft, Best price now) with their Opening rows (price · day time recorded), the
  chart, the bookmaker tables (Sharp · Soft · Prediction markets: Opened · Now · Drop). **The chart draws straight lines
  between recorded prices** (founder 2026-11-28, replacing TEN-301's step line): last 24 h, a price recorded before the
  window enters at the left edge on the line to the next recorded price, the last price runs on to now; two dots per line
  (first recorded — only when inside the window — and now); legend pills hide / show a line without rescaling; the hover
  readout (desktop) flips left past 60%; the axis never under 1.00. Escape closes an open menu first, then the box;
  "Match analysis" opens the board card's Match analysis and is absent without one (and on the phone).
  **Owner 2026-12-09:** the compared line defaults to **bet365** whenever it quotes (it follows the sharp money most;
  Superbet stays pickable); every line starts with an **opening box** ("Opening <first recorded price> · <day time>",
  at the line's first dot, or at the left edge for a line carried in from before the window; boxes step apart). A
  **prediction market's line is drawn through a 5-minute time-weighted median** centred on each reading (its price is
  1 / best ask every 15 s, which flickers in thin markets); its opening box reads the smoothed first price; the legend,
  tables and recorder keep every real price. **Test:** `test-drops-v2.mjs` "box", "prediction market line".
- **Colour:** the file's colours through tokens; red only on drop figures, the meter and the struck first price; blue
  only on links and a sharp line without a brand; amber only on a prediction market line without a brand. **Brand
  colours (owner 2026-12-09):** a book with a logo on file draws its line, end dot, legend dot, table dot and opening box
  (logo + border + price) in its own brand tokens: Pinnacle `--do2-brand-pin` (orange), bet365 `--do2-brand-b365` green
  with `--do2-brand-b365-ink` yellow price, Polymarket `--do2-brand-poly` blue with `--do2-brand-poly-ink`; logos in
  `assets/books/`. Other books keep the defaults (white compared line, amber prediction market).
- **Feed disconnected** (> 5 min since `generatedAt`, or unreachable): the file's banner — red dot, "Feed disconnected",
  "Showing prices as of HH:MM. New moves appear once the feed reconnects.", Reconnect (the CLAUDE.md exception).
- **Retired:** the Drops / Arbitrage view (founder 2026-11-23).
- **Phone (under 820px, founder 2026-11-29):** the file's isMob block, compiled (`dcMob`): title, disconnected card
  ("Prices updated N min ago"), search, Filters / Sort, explainer, market chips, cards, the Filters sheet (prediction
  markets and Drops in included; "Show N selections"); the box is the file's bottom sheet. The page scrolls, not the
  column, so the market chip row shows (the file's fixed-height column collapses it to 0 px). The card's subtitle says
  "first recorded" (never "opened"). Not built: the file's mobile top bar / bottom nav (the site shell), the
  ILLUSTRATIVE chip, the green "LIVE · updated" line, the placeholder-books footnote. **Test:** `test-drops-v2.mjs`
  "phone" + its mutants.
- **No placeholder ever ships:** no demo player, price, book or time from the file; no `randomuser.me`.
- **Every book logo the page names is published** (founder 2026-12-11: bet365 and Polymarket drew as broken images on the
  live site; the files were in the repo but in no publish list). **Test:** every `assets/books/*` path in `drops-page.js`
  is in `tools/site-code.sh`, `tools/publish-site.mjs` and both `pipeline.yml` lists (assemble + check) —
  `test-drops-v2.mjs`.
- **Opening filters (founder 2026-12-11).**
  - **Tier opens on ATP.** With no upcoming ATP selection it opens on every tier. The automatic choice ends the moment
    the member picks a tier; Reset filters brings it back. **Test:** `test-drops-v2.mjs` "opens on ATP".
  - **Window = the span the drop is measured over** (replaces "12h / 24h / 48h filter on the alert's `detectedAt`", which
    hid almost nothing: every upcoming row had moved inside the window). 12h = each book's price 12 hours ago against
    its price now; a book first recorded inside the window keeps its own first price; "Since open" = the rows as
    recorded. A row whose prices did not move inside the window still leaves the list. The card, its figures and the row
    box all read the same windowed prices (`winSels`). **Test:** "Window = the span the drop is measured over".
  - **"Dropped at" has three choices: All · Sharp books · Soft books** (was five: Sharp and soft / Sharp only / Soft only /
    No sharp line). Sharp = the sharp line dropped; Soft = at least one soft book dropped; a selection where both dropped
    is in both. The toggle beside it reads "Strong moves only" (was "Meaningful only"; same rule). **Test:** "Dropped at".
- **No "Feed disconnected" banner, ever (founder 2026-12-11; REPLACES every banner rule above, and the CLAUDE.md
  exception: "it looks like a broken website").** A stale or unreachable feed keeps showing the last rows read, undimmed,
  and the page keeps asking in the background. Honesty is carried by the **Updated** stat, which still shows the real
  time of the last good read, never the clock. Before the first good read the list is the loading state. Stalls still
  reach the founder by Telegram (the watchdog). **Test:** `test-drops-v2.mjs` "no Feed disconnected banner" (stale: rows
  stay, no banner words; unreachable: no banner words).
- **A soft-book drop is red, like a sharp drop** (founder 2026-12-11: in white it read as a different kind of figure): the
  card's Soft books figure, the box's Soft tile and the archive's soft side. A price that went UP is green (`--do3-green`), sharp or soft (founder 2026-12-11, the site's
  signed-value rule: down red, up green); "No move" stays soft white. **Test:** `test-drops-v2.mjs` (the soft cell's colour on a drop).
- **"Biggest move" never calls a rise "no real move"** (founder 2026-12-11: Basile's soft books rose 26% and the card
  read "no real move"). The column shows the largest single DROP; a reading that went up says "price went up, no drop",
  a flat one "no real move", one price "one price so far", none "no line".


## Markets (founder 2026-12-11, "implement all markets")
- **Markets = the six we record at Bet105:** Match winner · Set 1 winner · Set handicap · Deciding set · Total games · Games handicap; "All markets" = their sum. The five line markets come from `line_prices_current` (the feed's `lineMarkets`: Bet105, upcoming matches only), joined to a listed Match winner selection by BOTH players' keys. **Sharp only** (Bet105 ÷ 0.9956, as Match winner): no soft book records them, so the soft side reads "No soft line". Deciding set = total sets 2.5 only (best-of-three).
- **The service's login reads the line-price table, read only** (founder 2026-12-12, "Yes, grant read"). **Test:** `drops_reader` holds exactly one table privilege, SELECT on `public.line_prices_current` (granted in `tools/ten294-drops-api.sql`, so a re-install keeps it); the table has row-level security, so drops_reader also has exactly one read rule, `line_prices_current_drops_read` (SELECT, `using (true)`; founder 2026-12-12, "Yes, allow it"); the install's required step `line_grant` goes red on any other table privilege or any other drops_reader rule on that table, and without the grant `/drops.json` serves `lineMarkets: []` while upcoming Bet105 rows exist (`test-ten294-drops.mjs` "founder 2026-12-12").
- **Total games and Games handicap read the fair line, never one line's price** (the book moves the line, not the price). Fair line = where the side is 50/50 once the margin is removed (power method per rung, straight line between rungs; `ladderOf` / `fairX`). Opening ladder = the rungs first priced within 45 min of the market's first price; a ladder needs two rungs. The card prints "fair line 22.0 → 23.0 games"; its drop = the side's no-margin price now AT THE OPENING fair line against 2.00 (`fairMove`), so every filter, sort and colour works unchanged. No fair line (one rung, or the opening line more than 1.5 games outside today's ladder) = no card, never a guess.
- **Test:** `test-drops-v2.mjs` "fair line" and "line markets" (a ladder shifted one game reads as a drop on the Over and a rise on the Under; a started match and an unjoined player give nothing).

## Filters are one kind of control (founder 2026-12-11)
- **Test:** every filter is the Bookmaker menu's control — a grey name, its white value, a chevron — in the search row, in this order: Tier · Window · Min drop · Dropped at · Bookmaker. Dropped at = All · Sharp books · Soft books · Prediction markets (Polymarket or Kalshi shortened on the 2 dp prices; a selection can be in several). No row of loose words where a filter's name looks like an option. "Strong moves only" sits inside Min drop. Sort is one menu on the tabs row (Biggest sharp drop · Biggest soft drop · Latest move · Starting soonest), with "Show drops in" (Drop % · Pts implied) inside it. A single-choice pick closes its menu; a changed filter shows × to clear. `test-drops-v2.mjs` "filters are one kind of control".

## Odds-movement box (founder 2026-12-12)
- **A market that is not a real two-sided price yet is not an opening price.** Leading points of a book's series are dropped while the pair's overround (this side + the other side's price at that time) is above 20% — odds.md's suspended-market guard (`trimJunk`). Polymarket "opening" 1.05 on both sides (M. Jones v Purcell, 11 Dec) is left out; the series starts at its first real pair. Nothing after that point is touched. **Test:** `test-drops-v2.mjs` "not a real two-sided price".
- **The three top boxes share one structure:** caps title, the headline figure, a hairline, then label / value rows. Third box title "Best price now" (one quoting book: "Price now").
- **A "?" in the box header** opens six plain-word notes: Drop %, Pts, No-vig price, Sharp and soft books, Opening, Prediction markets (`HELP_ITEMS`).
- **Box polish (founder 2026-12-12).** The Sharp, Soft and Best-price boxes are one surface and one edge: none looks clickable (none is). In the Bookmakers table a price that rose is `--do3-green`, a drop red, no move grey; a prediction market with no market for the match is not listed (Kalshi on a Challenger), a bookmaker with no line still reads "No line". The chart's opening label prints the table's Opened price. **Test:** `test-drops-v2.mjs` "odds-movement box polish".
- **Page polish (founder 2026-12-12).** Header stats (Drops · Biggest drop · Updated): each value is left-aligned straight under its own title, columns at least 58px. Every small title on the page — header stats, card columns (Sharp, Soft books, Opened, Biggest move, Best price now) and the box's three top boxes — is one style: Hanken 10.5 / 700 / 0.10em caps, grey. **Test:** `test-drops-v2.mjs` "page polish".
- **Bet105 in the odds-movement box (founder 2026-12-12; second ruling the same day replaces "own row + own line, Pinnacle hidden").** Pinnacle stays the sharp line in the price history, as the cards read it (its own Oddspapi line, else Bet105 ÷ 0.9956). Bet105 is added beside it with its real prices: its own row in the Sharp table and its own **dotted** light-grey line (`--do2-grey`, 1.8px, dots 0.5 4.5), with its own legend pill. It is never the compared book. Logos: `assets/books/bet105.png` (200×64, drawn 50×16 so it is never cropped) and `assets/books/kalshi.png` (96×96), both from the founder's own files (2026-12-12), in all four publish lists like every book logo. **Test:** `test-drops-v2.mjs` "Pinnacle stays the sharp line; Bet105 … dotted".
- **Box without Bet105 (owner 2026-12-13, replaces the 12 Dec "Bet105 its own row and dashed line"):** the selection box shows no
  Bet105 anywhere: no row, no line, no pill, no hover row. Chart = Pinnacle, the compared book (bet365 by default), the prediction
  market. Pinnacle is still read as Bet105 / 0.9956 when no own Pinnacle line exists. **Test:** `test-drops-v2.mjs`.
- **Archive polish (owner 2026-12-13).** The Result column is 160px so a five-set Next Gen score keeps the row arrow in line with the others. The feed's "Next Gen Finals - Jeddah" prints as the event's name (`SF_EVENT_ALIAS`, test `test-ten402-r1x.mjs`). Local preview: `dev-server.js` passes `/__drops/*` on to the drops service (it only answers the live origin).
- **Archive frame (owner 2026-12-13).** The archive uses the Dropping Odds page frame (max-width 1360px, left-aligned, padding 30px 40px 70px 24px), never centred. **Test:** `tools/test-drops-archive.mjs`.
- **Archive close and chart (owner 2026-12-13, replaces "no verified start = a dash").** Closed = the verified close, else the last price recorded up to the scheduled start (`archClose`; prices the record already holds, nothing new stored); a price recorded after the scheduled start is never a close. The box says which ("at match start" / "last price before the scheduled start"). The chart runs to the start and each line holds its last price to the chart's end (`archLineTo`); the Opened label hides when the move sits at the left edge, the move chip flips right there. **Test:** `tools/test-drops-archive.mjs`, `test-drops-v2.mjs` + mutant.
- **Archive chart badges (owner 2026-12-13).** Each line carries an Opening badge (price and time, the live box's badge) and a Close badge (`archClose`, at the scheduled start); two badges at one end never overlap. **Test:** `test-drops-v2.mjs`.
- **Archive hover pop-up (owner 2026-12-13).** A hover pop-up never outlives the hover: any pointer move off a hover spot closes it (the repaint on open can lose the spot's mouseout). Near the chart's left or right edge the pop-up opens toward the middle, never over the box edge. **Test:** `test-drops-v2.mjs`.
- **Archive tiles are buttons (owner 2026-12-13).** Biggest move = the list biggest first (second click: by day); Won after the move = winners only (`A.focus` 'won', the tiles keep the full list's figures); Yield = one list of every bet, newest first, each row's result in units at the price after the biggest move, the total in the head (`A.focus` 'yield'); Moves logged puts the list back. The active tile has the brighter edge. **Test:** `test-drops-v2.mjs`.
- **Wrong first price (owner 2026-12-14).** A book's first price corrected by more than half (under half or over double) within 15 minutes is a posting mistake (Bet105 swapped the two players: 5.36 -> 1.15 in nine minutes): `dropBadOpener` in `stennisfy-drops/archive.mjs` starts the line at the corrected price, for Pinnacle's own series, Bet105 and each soft book. Only the first price, once. On the 90 days of 13 Dec it changed 12 of 1,195 sharp rows, no soft row. Goes live with the drops service (push to `ten294-drops`), not with the website. The live Dropping Odds page does not apply it. **Test:** `tools/test-drops-archive.mjs`.
- **Wrong first price, on the page too (owner 2026-12-14).** `archFix` in `drops-page.js` applies the same rule to every archive row as it is loaded (opening price, drop, points and biggest step read again from the line without the first point; one price left = no reading), so a swapped opener never shows as a drop, also for rows the service summarised earlier. The move column is 292px (was 262px: a long "24.66 → 9.51 −61.4%" ran into Closed). **Test:** `test-drops-v2.mjs`.
- **Archive filters Result and Move size (owner 2026-12-14).** Result (All results / Won / Lost) is the tiles' `A.focus` 'won' / 'lost': it filters the list, the tiles keep the full figures. Move size (Any size / Sharp moves 2+ pts / Strong moves 5+ pts; on soft books "2+ pts" / "5+ pts") is `A.min` and replaces the single "Strong moves only" button: it filters the list AND the tiles, so the yield tile reads for sharp moves only. **Test:** `test-drops-v2.mjs`.
- **Archive Books: All / Sharp / Soft; no Opening odds filter (owner 2026-12-14).** Books = All (`A.side` 'all') lists a selection once, on the book group where it dropped more (`rk` / `rd`); the row's points line names the group ("· sharp" / "· soft"), the head reads "Drop", the sharp badges stay on sharp-book rows only. The page still opens on Sharp. The Opening odds chip, its menu, its bands and its Esc layer are deleted. **Test:** `test-drops-v2.mjs`.
- **Archive Move and Result filters, final form (owner 2026-12-14, replaces the Move size line above).** Move = All moves / Sharp moves / Strong sharp moves: the two badges, exclusive, read on the SHARP book on every Books view (`A.kind`: sharp = 2 to under 5 pts, strong = 5+). No "size" or "pts" wording. Each option and each row badge says what it means in its hover title. Result (`A.focus` won / lost) and Move both filter the list AND the tiles. **Test:** `test-drops-v2.mjs`.
- **Archive: no By day / Biggest first buttons (owner 2026-12-14).** The Biggest move tile orders the list biggest first (second click: by day); the Order track is deleted. **Test:** `test-drops-v2.mjs`.
- **The archive stays when the feed is down (owner 2026-12-14).** Every good `/archive.json` answer is kept in the browser (`localStorage` key `stennisfy.drops.archive`, about 2 MB). On opening, that copy is drawn at once and the live one replaces it when it answers; with the feed silent the copy stays and the count line ends "saved copy of <time>, the live feed is not answering". No copy and no feed = the plain "could not be loaded" line. A browser that refuses storage still shows the live archive. Limit: a visitor who never opened the archive in this browser has no copy. **Test:** `test-drops-v2.mjs`.
- **Archive box "Results after the move" (owner 2026-12-14, was "Won after the move").** It reads "45% won" with "110 won · 134 lost" under it, for the moves the filters keep (Sharp / Strong sharp moves come from the Move filter). A click puts every result back (`A.focus` null); it no longer narrows the list to the winners, that is the Result filter's job. **Test:** `test-drops-v2.mjs`.
- **Archive results box named after the Move filter; Odds filter (owner 2026-12-14).** The third box reads "Results after all moves" / "a sharp move" / "a strong sharp move". Odds (`A.band`): All odds / Under 1.70 / 1.70 – 2.20 / Above 2.20, on the price right after the biggest move (the price the yield backs at; no step recorded = the last price), both ends of the middle band in. It filters the list and the tiles. This is not the old Opening odds chip (opening price, removed the same day). **Test:** `test-drops-v2.mjs`.
- **Archive: no Result filter; every box opens its own view (owner 2026-12-14, replaces the Result lines above).** Moves logged = by day; Biggest move = biggest first; the results box = the same moves in a Won and a Lost group, biggest first (`A.focus` 'res'); Yield = every bet with its result in units. A click on any box works from any other view (it sets both `focus` and `view`), one box is lit at a time, a second click on the lit box returns to by day. **Test:** `test-drops-v2.mjs`.
- **Archive filter bar stays on one line; yield box named after the Move filter; a ? note (owner 2026-12-14).** The bar (`data-afilters`) never wraps (it scrolls sideways when the window is too narrow) and every option has one font weight, so picking one does not change the bar's width. Short labels: 7d / 30d / 90d, Sharp / Strong sharp, 1.70–2.20, Over 2.20. The fourth box reads "Yield backing after all moves / a sharp move / a strong sharp move". The ? at the right end of the bar says what a Sharp move and a Strong sharp move are (`A.tip` 'help'). **Test:** `test-drops-v2.mjs`.
- **Archive speaks in %, never in points; the box uses the Dropping Odds book colours (owner 2026-12-14).** Rows, box, hovers and the ? say "chance +2.6%" / "raised the win chance by 2% to 5%" (the thresholds are unchanged: 2 and 5 points of implied chance). The box's lines, badges and legend take `BRAND` (now module level, shared with the live chart): Pinnacle orange with its logo on the Opening badge; a soft book without a brand entry (Superbet: no logo file) keeps the live default line colour. The chart's left label is "First price <time>" = the chart's own start (the earliest opening of the two lines), no longer the sharp book's opening. **Test:** `test-drops-v2.mjs`.
- **Archive box chart starts a little before the first price (owner 2026-12-14).** The time axis begins 4% of the span before the earliest opening, so no line starts on the axis and looks cut off from an earlier start. **Test:** `test-drops-v2.mjs`.
- **Archive box chart badges never sit on a line (owner 2026-12-14, polish).** Close badges sit in a 92px gutter right of the plot at their line's end height (kept 11% apart); Opening badges sit above their line's start, above the line's early climb when it rises right after opening, with a small ring on the start itself; the Biggest move chip left the plot and is the label under the axis ("Biggest move −20.3% · Sun 21:24", the hover spot). The scale has 26% head and 16% foot room. **Test:** `test-drops-v2.mjs`.
- **Superbet logo; logos head the two book boxes of the archive box (owner 2026-12-14).** `assets/books/superbet.png` (copied from the phone app project) is in `BRAND`, so the live chart's Opening badge shows it too; Superbet keeps the default line colour (its red is our colour for a loss). The two boxes under the archive chart show the book's logo in place of the little line (a book without a logo keeps the line). A new logo file must be added to all four ship lists: `tools/site-code.sh`, `tools/publish-site.mjs`, and two places in `pipeline.yml`. **Test:** `test-drops-v2.mjs`.
