# Telegram — what each chat carries (founder task "telegram-bot-scope", 2026-10-30)

## Drops chat ("Stennisfy Data Alerts") = ATP drops only
- **Test:** a live drop alert is posted only when its api-tennis fixture's `event_type_type` is `Atp Singles` — ATP main
  draw, and ATP qualifying (same type, `event_qualification` `"True"`; e.g. 12171713, Almaty 2026, round "ATP Almaty -
  Semi-finals", qualifying). Davis Cup singles carry the same type and post. Challenger (`Challenger Men Singles`) and ITF
  (`Itf Men Singles`) drops are recorded and stay on the Drops page; their `delivery` reads `held: not ATP (…)` and they
  are never sent. Never the tournament name, never the vendor's own tier.
- **How** (`tools/drops-scope.sql`, installed by `drops-scope.yml` mode `install`, rolled back by mode `rollback`): a
  BEFORE INSERT trigger on `ten280_bot.alerts` (Bet105) and `ten287_bot.alerts` (Superbet). The bots post only
  `delivery = 'unsent'` rows and their functions are unchanged, so a bot re-install keeps the scope. The fixture list is
  `drops_scope.fixture`: api-tennis `get_fixtures`, UTC, yesterday .. +4 days, written every pipeline run
  (`tools/drops-scope-fixtures.mjs`).
- **Join** = the Drops page's (`stennisfy-drops/status.mjs`): both surnames (accents, hyphens, Jr/Sr/II/III/IV ignored),
  initials agree, either order, start within 24 h of the vendor's (none: 12 h before to 4 days after the alert), exactly
  one event key. No fixture, two fixtures or a failed check = held, never posted. A row held for want of a fixture is
  re-checked each minute for 30 min and posted if its fixture arrives as ATP; after 30 min it stays held.
- Every verdict is in `drops_scope.verdict_log` (the field that decided, with the event key). **Test:**
  `tools/test-drops-scope-sql.py` (control: without the trigger a Challenger drop would post).

## Pipeline chat = every pipeline / health alert
- **Test:** every workflow that hands a chat id to an alert reads `secrets.TELEGRAM_PIPELINE_CHAT_ID || secrets.<its old
  chat>` (`TELEGRAM_CHAT_ID`, or `TELEGRAM_OPS_CHAT_ID` for the odds loop) — card job, line-summary, live-flip, data
  staleness, stall guard, post-deploy check, pipeline (archive gate, price alerts, fail alert, market-edge), TE import,
  Kibl sweep, odds loop, drops watchdog install, and the TE store's refresh templates. The pg_cron senders
  (`oddspapi-postmatch-pinger.sql`, `ten216-collector-watchdog.sql`) read Vault `pipeline_telegram_chat_id` first, copied
  from the repo secret by `ten270-stream-now.yml` action `schema` only when it exists.
- **Until the secret exists every alert keeps its current chat — never dropped.** **Test:** `tools/test-telegram-routing.mjs`
  (controls: the old chat alone, and the pipeline chat with no fallback, are both caught).

## Pipeline bot (owner 2026-12-09)
- Every message to the pipeline chat is sent by its own bot, "Stennisfy Pipeline" (repo secret `PIPELINE_TELEGRAM_BOT_TOKEN`,
  Vault `pipeline_telegram_bot_token`), never the Dropping odds bot. Rule: **pipeline chat -> pipeline bot key if set, else the
  old key** (`TELEGRAM_BOT_TOKEN` / Vault `ten287_telegram_bot_token`); an alert still falling back to its old chat keeps the old key.
- Workflows: `TELEGRAM_BOT_TOKEN: ${{ (secrets.TELEGRAM_PIPELINE_CHAT_ID && secrets.PIPELINE_TELEGRAM_BOT_TOKEN) || secrets.TELEGRAM_BOT_TOKEN }}`
  beside every pipeline-chat route (also the values copied into Vault `data_alarms_*`, `stale_watch_*`, `ten294_*`). pg_cron senders
  (`oddspapi-postmatch-pinger.sql`, `ten216-collector-watchdog.sql`) read Vault `pipeline_telegram_bot_token` only when the
  pipeline chat is used; `ten270-stream-now.yml` action `schema` stores it only when the repo secret is set.
  Other chats (drops, arbitrage, MTO) keep their keys. **Test:** `tools/test-telegram-routing.mjs`.

## MTO chat = medical timeouts only (founder brief 2026-11-11)
- The drops chat stays drops-only: a medical-timeout post goes to its own chat (Vault `mto_telegram_chat_id`) and nowhere else; the
  MTO bot's failure alert goes to the pipeline chat. Rules and test: `.claude/rules/mto.md`.

## Alert cut-down (owner 2026-12-15) = only what needs a person
- **Instant Telegram, pipeline chat — five kinds only:** (1) site data more than 60 min old — the `data_age` row of
  `tools/data-alarms.sql`, ONE message per streak with a second line `Why: …` (failing / cancelled / stuck in the queue /
  not started / pipeline fine but publish not reaching the site, from the newest `pipeline.yml` runs read off GitHub);
  (2) the live dashboard is BROKEN — the post-deploy check's first red run, through `job-fail-alert.yml`;
  (3) live odds stopped — `card_state`, `live_poller`, `kibl_stream` rows; (4) a job failed — `job-fail-alert.yml`, at the
  SECOND bad run in a row, then one RECOVERED line; (5) a database job switched off — `cron_jobs` row.
- **Never a second message for the same thing.** No stall-guard "site stale" Telegram (and no red pass for it), no
  `fail-alert` job in `pipeline.yml`, no staleness alert workflow, no watchdog red for an old site or a lane release, no
  separate card-job / line-summary / live-flip alert workflows, no Telegram from the post-deploy check itself.
- **Info is never a message** (owner 2026-12-15: "I just need messages if there are problems"). A step with
  `ALERT_TO_DIGEST: '1'` (`tools/price-alert-send.mjs`) or an info line prints a `::warning title=Info only (no message)::`
  annotation in its run log and sends nothing. The 07:00 health check (`tools/daily-digest.mjs`) sends ONLY when something
  is late (the late lines + one count of the on-time ones); a quiet day sends nothing.
- **Email only when urgent** (`tools/urgent-email.mjs`, Microsoft Graph app-only Mail.Send): the dashboard is broken, or
  the site data is more than 2 h old (`data_alarms.urgent` dispatches `urgent-email.yml` once per streak). Nothing is
  sent until the `MS_TENANT_ID`, `MS_ALERT_CLIENT_ID`, `MS_ALERT_CLIENT_SECRET`, `ALERT_EMAIL_FROM`, `ALERT_EMAIL_TO`
  secrets exist.
- **Tests:** `tools/test-job-fail-alert.mjs`, `tools/test-data-alarms-sql.py` (reason + urgent), `tools/test-daily-digest.mjs`,
  `tools/test-urgent-email.mjs`, `test-ten396-stall-guard.mjs`, `tools/test-ten273-lane-alert.js`, `tools/test-post-deploy-check.mjs`.
