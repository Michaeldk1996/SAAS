# MTO (medical timeout) alerts + archive (founder brief 2026-11-11)

Applies to `tools/mto-bot.sql` (schemas `mto_rec` + `mto`), `tools/mto-levels.mjs` / `.sql`, `.github/workflows/mto-bot.yml`.
**Test:** `tools/test-mto-bot-sql.py` (a real throwaway Postgres fed the REAL payloads captured 11 Nov 2026 in
`tools/fixtures/mto/`; `--mutants`: each rule removed must turn it red).

## Source
- **Live Tennis API** (livetennisapi.com, PRO tier, key = repo secret `LIVETENNISAPI_KEY` → Vault `livetennisapi_key`):
  `GET /events?type=medical_timeout_start,medical_timeout_end`. No feed we already paid for states an MTO (api-tennis REST
  and websocket, Kibl, Oddspapi, Polymarket's sports socket: checked 11 Nov, no medical field).
- Measured 11 Nov on the four ATP MTOs of 7–9 Nov the Physio-Tennis channel posted (Paris SF, Stockholm ×3): 4 of 4
  present, right player, score and server, each recorded 3–5 s after the scorer's instant. Since 12 Sep: 165 ATP singles
  medical-timeout rows, 136 naming the player. Its misses and false alarms are not measured.
- **Never inferred.** **Test:** only a row of type `medical_timeout_start` whose `basis` is `observed` becomes an MTO. The
  feed's `pause_*` rows (its own inference from point clocks), a bare `stoppage_*`, a `trainer_called` and our own
  Interrupted status never do, and the detector never asks for them.

## What is posted and stored
- **Scope = ATP main draw + ATP qualifying singles, the drop bots' rule** (`telegram-alerts.md`): the feed says `tour` atp,
  not doubles, AND `drops_scope.verdict` finds exactly one api-tennis fixture of type `Atp Singles`. **Plus men's
  Challenger singles (owner 2026-12-07):** feed `tour` challenger or atp, AND exactly one fixture of type `Challenger Men
  Singles` (the feed's `challenger` also holds WTA 125: its fixture `Challenger Women Singles` turns it away). No ITF, no
  women, no doubles: dropped at once, not posted, not archived. A row with no api-tennis fixture is held (re-checked for
  30 min). `mto.archive.tour` = 'ATP' | 'Challenger' (NULL = before 7 Dec = ATP). The site export stays ATP only;
  Challenger rows go to the MTO chat and to members' personal alerts (`tools/sharp-mto.sql`, `sharp-drops.md`).
- **One post per MTO.** **Test:** the feed's event id is unique in `mto.archive`; a second row for the same match, player
  and score within 15 min is `duplicate` and never posted, and so is an unnamed row after a named one at the same match and
  score within 15 min (founder 2026-12-02: the source sends both for one timeout); a later MTO in the same match (another score) is a new post.
- **The player is the source's or nobody.** **Test:** a row without `player` is posted with "Player  Not stated" (the score
  then reads from the first-listed player) and stored with `player` NULL. Never guessed.
- **The post = the founder's layout (2026-12-02; replaces 2026-11-12's one line per player and the 🩺 MEDICAL tag).** Line 1
  "🚨 LIVE · MTO · {player}" (no name when the source gives none), so a phone notification says it alone. Then bold-labelled
  lines: **Player** name + his flag · **Match** "{caller's surname} v {opponent's surname}" (surname = every word after the
  first name) · **Event** level, tournament, host flag, then Qualifying and the round as the site prints it ("ATP 250
  Stockholm 🇸🇪, R16") · **Score** from the caller's side, games per set "7–6, 0–0", his points in brackets once a point is
  played in the game ("(30–15)"), then "· {server's surname} serving" · **Time** "18:08 UTC ⏱". Flags and the ⏱ sit after
  the text. **No source is named in any post** (the source is private). **Test:** the Montes v Sonego post equals the
  layout line for line; Fearnley (listed second) reads "2–6, 3–2"; the post holds no "Source" and no "Live Tennis"; a score
  the source did not send is a dash.
- **A send Telegram did not answer is tried again** (founder 2026-11-12; Ruud's 17:53Z MTO on 11 Nov was archived and
  never posted: its one send timed out in the TLS handshake). **Test:** no answer, a 429 or a 5xx → sent again on the
  next tick (a send is given 5 s, so about every 10 s), at most 10 sends, only while the call is under 2 min old
  (`mto_rec.config.resend_max_age`, founder 2026-11-12); an HTTP 4xx is `failed` at once. A post still `failed` after that
  is a watch problem: one alert in the pipeline chat naming the match.
- **Late = archived, not posted.** An MTO first seen more than 10 min after the call (`mto_rec.config.post_max_age`) is
  stored with `delivery` "not sent: seen N min after the call".
- **The archive row** (`mto.archive`, one per MTO, kept for good): our api-tennis match id (`event_key`), tournament, level,
  round, qualifying, surface, the call's UTC instant, who called it, the opponent, sets / games / points and the server at
  the call, the source; then its end and duration, and after the match the final result, winner, outcome and `retired`.
  Level = the site's own tournament table (`tools/mto-levels.sql`, generated from `TOURNAMENT_CATALOG`; `--check` in
  `npm test`), else the feed's tier, else none. A missing value is NULL, never a default.
- **Site:** `public.mto_export()` (service role) = every in-scope MTO keyed by api-tennis match id; a match with none is
  absent. `tools/build-mto-matches.mjs` writes it every pipeline run as the site file **`mto-matches.json`**
  (`{generatedAt, count, matchCount, matches: {eventKey: [...]}}`: who called it, the score and server at the call, its
  end and duration, the final result, `retired`); `matches.json` is not touched, and **no source is named** in it. A
  failed read writes nothing (never an empty file). **Test:** `tools/test-mto-matches.mjs` (the three real MTOs of 11
  Nov). Not drawn on any page yet: the display is on the handoff list (founder ruling 2).

## Telegram
- **The MTO chat only** (repo secret `TELEGRAM_MTO_CHAT_ID` → Vault `mto_telegram_chat_id`), through the drop bot's token
  and its `sendMessage` call. **Test:** no MTO post and no failure alert ever carries the drops chat's id. With no MTO
  chat in Vault a row reads `unsent: no vault secret`.
- **Failure alert → the pipeline chat** (Vault `pipeline_telegram_chat_id`), from `mto.watch_tick()` every minute, **only
  while an ATP singles match is in play on our own live board**: no key, no successful read for 3 min, or the source's
  own data clock more than 5 min old. One message per incident, repeated every 3 h, then RECOVERED.
- **Weekly report → the pipeline chat** (founder 2026-11-12), Monday 08:00 UTC (`mto-weekly`, `mto.weekly_send()`; on
  demand: `mto-bot.yml` mode `weekly`): the medical timeouts detected in the last 7 days (in scope, duplicates out) and,
  over that count, how many were posted (first try / after a resend), **failed to send**, seen too late, held; the
  median call → post delay with its n; every one not posted named with its reason. At most one a week. **Test:** every
  count shares one denominator; an empty week prints 0 and no median.

## Running it
- `mto-bot.yml` (main only): `install` (test → apply → Vault → pg_cron `mto-detector` every 10 s + `mto-watch` every
  minute → startup message → read-back), `report`, `rollback` (unschedules; the archive stays).
- Cadence: a read every tick while ATP or men's Challenger singles is live on our board, else one a minute (the PRO tier
  allows 10,000 a day; every 10 s all day = 8,640, so watch `mto.report` request counts after 7 Dec).
