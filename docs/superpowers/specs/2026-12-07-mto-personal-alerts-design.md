# MTO personal alerts — design (owner 2026-12-07, agreed)

## What a member notices
- Account page, Sharp+ only: an **MTO alerts** card under Dropping odds alerts. It has an on/off switch and a
  **Levels** menu with **ATP** and **Challenger**. It starts on (owner 2026-12-09), with ATP ticked.
- When it is on, their own bot, @StennisfyMTOBot (owner 2026-12-09; same `/start SFY-…` code as Dropping odds alerts, linked separately) sends the
  member each medical timeout for the levels they ticked. The layout is the same as the MTO channel post.
- The "Join the channel" row is gone. The channel access bot (mtoInvite / mtoTelegramHook / mtoAccessSync) is removed.
- The MTO channel stays the owner's own feed and now also gets men's Challenger singles.

## Scope (owner: "atp and challenger, only for men")
- ATP main draw + qualifying singles: the api-tennis fixture `Atp Singles` (unchanged).
- Men's Challenger singles: the feed says tour `challenger`, singles, **and** the one matching api-tennis fixture is
  `Challenger Men Singles`. WTA 125 (also tour `challenger` in the feed), all ITF, doubles, a null tour: never archived.
- `mto.archive.tour` = 'ATP' | 'Challenger' (older rows: NULL = ATP).

## Delivery (tools/sharp-mto.sql, schema sharp_bot)
- Members: `mto_enabled` (= setting on AND (admin OR Sharp+), from the member sync), `mto_tours text[]` (default {ATP}).
- `sharp_bot.deliver_mto(p_now)` (pg_cron every 10 s): every archive row with scope 'post', not a duplicate, called in
  the last 10 minutes (the channel's own `post_max_age`) → every member with `mto_enabled`, a linked chat, not paused,
  `(admin or not beta_only)`, and the row's tour in `mto_tours`. Text = `mto.render(row)`, HTML parse mode.
- One row per (archive id, member) in `sharp_bot.mto_deliveries`, append-only; statuses as book drops:
  queued | not sent: live off | not sent: no bot token. Nothing leaves while `sharp_bot.config.live` is false.
- Beta stays admins only until the owner opens it.

## Weekly report
- Header says "ATP + men's Challenger singles"; one line "ATP n · Challenger n" over the same denominator.

## Not in this change
- ITF and women's events. Per-player or per-tournament filters. A second Telegram account per member.
