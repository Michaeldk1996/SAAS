# Sharp drop alerts (founder 2026-11-14)

Applies to `tools/sharp-drops.sql` (schema `sharp_bot`), `tools/sharp-members-sync.mjs`, `.github/workflows/sharp-drops.yml`
and the Sharp drops page. Research behind every number: `vigshift-backtest-*-report.md` (repo root, not committed) and
`~/Stennisfy/vigshift-backtest/` on the Mac. Grading rule: `feedback-oddspapi-close-for-backtests` (memory).

## Founder rulings (2026-11-14) — each is a test
- **Personal bot DMs.** One Telegram bot; a member links it once and receives only the alerts that match HIS settings.
  **Test:** an alert reaches a member's chat only when every one of his filters passes; a member with no linked chat
  gets nothing; no alert is posted to a shared channel.
- **Opened 2026-12-07 (owner: all three alert types, Sharp+ members).** The sync writes every member (`SHARP_BETA=0`);
  every alert type is Sharp+ or admin only in `rowFor`. `sharp-drops.yml` mode `open` / `close` sets `config.beta_only`.
- **Beta (before 2026-12-07): the founder only.** Until the founder opens it, only admin accounts (the `isBspAdmin` allow-list) are synced
  and receive alerts, and only they see the page. **Test:** the member sync writes no non-admin row; `deliver()` sends
  to no row with `admin = false` while `config.beta_only` is true.
- **Default rule = favourite under 1.80, drop 2–3% within 5 minutes**, levels ATP, ATP qualifying, Challenger,
  Challenger qualifying (the one rule that held on unseen months). **Test:** a new member's settings equal exactly that.
- **Look = the site tokens now, Claude Design later.** No raw colours (`lint-raw-colours.mjs`).

## Engine
- **Trigger = Bet105** (Kibl: poller archive `kibl_line_observations` + stream `kibl_now_history`, the Bet105 drop bot's
  own loader), all three levels (Kibl leagues 19 ATP, 537 Challenger, 962 ITF Men). odds-api.io carries no Pinnacle;
  Pinnacle (Oddspapi pinnacle+30) is 30 s late and pulled after the match, so it grades, it does not trigger.
- **A drop** = one player's Bet105 price (2 dp) at least `base_drop` % (2) below its own price `lookback_min` (5)
  minutes earlier, both sides quoted, overround ≤ 20%, a single api-tennis fixture joined (drops_scope join), the
  fixture not started (no live-flip row, start in the future), at most `max_window_min` (180) before the start. One
  alert row per drop, `cooldown_min` (5) per player per match. **Test:** a 1.9% drop, a drop measured over 6 minutes, a
  drop after the start and a second drop inside the cooldown record nothing.
- **"Bet at"** = the dropped player's no-vig fair price on the Bet105 pair at the alert. Never shown as a close.
- **Books at the alert:** Bet105 (the trigger's own price) and Kalshi (best ask + size, after the 0.07·p·(1−p) fee,
  ATP series only). A book with no price is left out of the message, never shown as zero.
- **Delivery:** a member gets at most one alert per player per match (the first drop that passes his filters), his
  daily cap and quiet hours (his time zone) apply, and nothing is sent while `config.live` is false.

## Grading — append-only
- Alerts and deliveries are only ever added; a grade is its own row (`sharp_bot.grades`, one per alert).
- **Close = the Oddspapi Pinnacle close** (`pinnacle_archive_close`, current non-superseded row of the event), no-vig;
  none → the grade says so, never another book. **Result** = api-tennis winner; walkover / cancelled → void; a
  retirement → "no units" until the Pinnacle first-set rule is wired (never guessed).
- **Edge vs close** = bet_at × closing no-vig probability − 1; P&L 1 u at the Bet105 price at the alert and at bet_at.

## Telegram
- **One tap (owner 2026-12-07):** the Account cards' "Open in Telegram" opens @StennisfyBot with `/start <code>`. A code
  the bot does not know yet (new, not synced) waits in `sharp_bot.pending_links` and is linked on the poll after the
  sync brings it (kept 24 h). **Tests:** `test-sharp-drops-sql.py` "one tap".
- Bot token: Vault `sharp_telegram_bot_token`, else the drop bots' `ten287_telegram_bot_token` (beta). Linking: the
  member sends `/start <code>` (the code from his page); `/stop` pauses, `/start` again resumes. Updates are read with
  `getUpdates` through pg_net — nothing else may consume that bot's updates (no webhook).

- **Odds format (owner 2026-12-09):** every price in a Telegram message (Sharp drops and Book drops) is in the member's
  Account odds format (`users/{uid}.oddsFormat` → `sharp_bot.members.odds_format` via the sync; anything else = decimal).
  `sharp_bot.px(price, format)` prints exactly what auth.js `formatOdds` prints on his dashboard. **Tests:**
  `test-sharp-odds-format-sql.py` (every price, against auth.js), `test-sharp-book-drops-sql.py` (fractional / American member).

## Book drops (owner 2026-12-07) — `tools/sharp-book-drops.sql`, card in `account.html`
A member's own bookmakers and drop size, sent to the same Telegram link. Separate from the Sharp drops above: no
"bet at", no grading, no record page.
- **Who:** Sharp+ (`plan` pro / 9, access not expired) and admins; the member sync decides it (`dropEnabled`). While
  `config.beta_only` is true: admins only. **Test:** plan edge → false; expired pro → false (`test-sharp-drops-core.mjs`).
- **Where he sets it:** Account settings → "Dropping odds alerts" (`users/{uid}.sharpDrops.dropAlerts`, cleaned by
  `SharpDropsCore.normalizeDropAlerts`). Saving it never erases the Sharp drops settings, and the reverse.
- **Books:** Bet105, Superbet, Napoleon Sports BE, Polymarket, Kalshi. **No Pinnacle** (its history arrives about
  15 minutes late). **Test:** an unknown book is dropped from the settings.
- **Drop size:** his own, 1–50% in steps of 0.5, default 5. Window 10 minutes, fixed. Levels: ATP, Challenger, ITF; only ATP on by default (owner 2026-12-10).
- **Detection = each book's own bot** (its loader with the live cut, its scan, its price floor / depth), called at
  the member's size with mode `backtest`, run `members`: the 5% bots, the shared drop chat and the Dropping Odds page
  (mode `live`) never see these rows. One scan per size, so a small drop sent to one member never hides a later bigger
  one from a member with a larger size. A book nobody ticked is not loaded. **Tests:** `test-sharp-book-drops-sql.py`.
- **Delivery:** one message per drop per member (30-minute cooldown per player per match per size, the bots' own);
  nothing is sent while `config.live` is false (`not sent: live off`). The message states the book, the players, both
  prices and the drop; no close, no advice.
- **Not built:** daily cap and quiet hours for these messages.

## MTO alerts (owner 2026-12-07) — `tools/sharp-mto.sql`, card in `account.html`
Each medical timeout the MTO bot files (`mto.md`), sent to the member's own Telegram link. Replaces the MTO channel
invite (functions/telegramAccess.js, removed the same day): one alerts bot, each member picks what he gets.
- **Who:** Sharp+ and admins, decided by the member sync (`mtoEnabled`); `config.beta_only` = admins only.
- **Where he sets it:** Account settings → "MTO alerts" (`users/{uid}.sharpDrops.mtoAlerts`, cleaned by
  `SharpDropsCore.normalizeMtoAlerts`): on/off (starts **on**, owner 2026-12-09: "they paid for it"; off only when the member switches it off) and tours **ATP** / **Challenger** (starts ATP). Men's
  singles only: no ITF, no women (owner: "atp and challenger, only for men").
- **What is sent:** every `mto.archive` row with scope `post`, not a duplicate, called less than
  `mto_rec.config.post_max_age` ago, whose `tour` (NULL = ATP) he ticked. Text = `mto.render`, the channel's own post,
  HTML. One message per timeout per member (`sharp_bot.mto_deliveries`, append-only); nothing while `config.live` is
  false. pg_cron `sharp-bot-mto` every 10 s. **Tests:** `test-sharp-mto-sql.py` (+ `--mutants`).

## Member sync trigger (owner 2026-12-09) — `tools/sharp-sync-pinger.sql`
GitHub's `schedule:` on `sharp-drops.yml` (`*/10`) fired about every 12 hours, so a member's `/start SFY-…` waited
hours for "Linked." (Chama's test account, 2026-12-08). pg_cron `sharp-bot-sync` (`*/5 * * * *`) calls
`sharp_bot.dispatch_sync()`, which dispatches `sharp-drops.yml` with `mode=sync` using the Vault secret
`gh_postmatch_dispatch_pat` (the odds post-match pinger's token; that pinger's alarm reports a dead token). No token =
logged `skipped`, nothing sent. The GitHub schedule stays as a fallback. Read-back: `sync_dispatches` (GitHub's answers,
204 = accepted). **At once on /start** (owner 2026-12-09): a code the sync has not copied yet gets "Got it. Linking your
Stennisfy account now; … about a minute" and `sharp_bot.dispatch_sync_soon()` (skipped if a dispatch went out in the
last 20 s); "Linked." then says which MTO levels are on and where to add Challenger. Five `sharp-bo%` jobs active after install. **Tests:** `test-sharp-sync-pinger-sql.py`.

## Two bots (owner 2026-12-09: "mto's come in mto's, and dropping odds in drop odds")
- **@StennisfyBot** ("Stennisfy Dropping Odds"): Dropping odds alerts and Sharp drops. `sharp_bot.tg_poll`, `link_chat`,
  `members.chat_id` / `tg_paused`, token Vault `sharp_telegram_bot_token` → `ten287_telegram_bot_token`.
- **@StennisfyMTOBot** ("Stennisfy MTO"): MTO alerts only (`tools/sharp-mto.sql`). Token Vault `sharp_mto_bot_token`
  (repo secret `SHARP_MTO_BOT_TOKEN`, stored by the install), **no fallback**: no key = `not sent: no bot token`.
  Its own getUpdates (`mto_tg_poll`, `config.mto_tg_offset`), one-tap links (`mto_pending_links`), `/stop` `/start`
  (`members.mto_chat_id` / `mto_paused` / `mto_linked_at`). pg_cron `sharp-bot-mto` runs `sharp_bot.mto_tick()`
  (deliver, then poll) every 10 s. One link code per member for both bots. Link state back to Firestore
  `sharpDrops.telegramMto` (the sync); the Account MTO card opens `t.me/StennisfyMTOBot?start=<code>`.
  **Tests:** `test-sharp-mto-sql.py` (+ `--mutants`).

## Tracker, block, one-time codes (owner 2026-12-24)
- **A link code works once per bot.** `sharp_bot.links` holds one row per link (uid, bot `drops` | `mto`, chat, code).
  **Test:** a `/start <code>` whose code has a row for that bot never links another chat ("That code was already
  used…"); the chat it linked may send it again (resumed, no new row); a member makes a new one with **New code** on
  the Account card (`sharpDrops.linkCode`). Members linked before the table existed are seeded, so their codes are used.
  `tools/test-sharp-mto-sql.py`, `tools/test-sharp-drops-sql.py` (mutants in the first).
- **The tracker** = `public.sharp_tracker()` (service role only, no chat id in it): per member the link state per bot,
  messages queued in 7 days (all three kinds), links in 30 days and **Telegram accounts in 30 days** (distinct chats of
  his links plus his two current chats). The member sync writes it to Firestore `admin/alertTracker` each run; the
  admin page's "Alert members" tab reads it. **Flagged = 2 or more Telegram accounts.** **Test:** `tools/test-alert-tracker.mjs`.
- **The block** = Firestore `admin/alertBlocks` `{ uids: { <uid>: { at } } }`, written only by the founder on that tab
  (a member cannot write `admin/`). The sync reads it: a blocked member's row is written with every alert kind off
  (`rowFor(…, blocked)`), so it takes effect at the next sync (5 minutes), and his Account cards say "Alerts switched
  off" (`sharpDrops.blocked`, display only). It never changes the plan. **Test:** `tools/test-sharp-drops-core.mjs` "block".
