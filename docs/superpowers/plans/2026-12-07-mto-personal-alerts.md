# MTO personal alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Sharp+ members get medical timeouts (ATP and/or men's Challenger singles) in their own Telegram chat.

**Architecture:** The MTO bot (tools/mto-bot.sql) widens its scope to men's Challenger and tags each archive row with a
tour. A new tools/sharp-mto.sql sends each new archive row to matching members through the Sharp alerts bot, the same way
tools/sharp-book-drops.sql sends book drops. Settings live in Firestore `users/{uid}.sharpDrops.mtoAlerts`.

**Tech Stack:** Postgres (pg_cron, pg_net, Vault), plain JS (sharp-drops-core.js, account.html), Node member sync.

**Spec:** docs/superpowers/specs/2026-12-07-mto-personal-alerts-design.md

## Global Constraints
- Men only: `Atp Singles` and `Challenger Men Singles` fixtures. Never ITF, WTA 125, doubles.
- Sends nothing while `sharp_bot.config.live` is false; admins only while `beta_only` is true.
- Default setting: off, tours ['ATP']. Sharp+ or admin only.
- Never invent numbers; no source named in posts.

## Review Focus
- A WTA 125 match (feed tour 'challenger', fixture 'Challenger Women Singles') must never be archived.
- A member who ticked only Challenger must not get ATP rows (and old rows with tour NULL count as ATP).
- A re-tick of the cron (two runs) must not send twice: unique (archive_id, uid).
- A row seen more than 10 minutes after the call is never sent to members.
- A member who lost Sharp+ stops getting alerts at the next sync (mto_enabled false).

---

### Task 1: MTO bot scope → ATP + men's Challenger
**Files:** Modify tools/mto-bot.sql (ingest_match, process, file, recheck, level, atp_live, weekly_text, archive
column `tour`), tools/test-mto-bot-sql.py, .claude/rules/mto.md.
- [ ] Tests: men's Challenger MTO archived with tour 'Challenger'; WTA 125 fixture, ITF, doubles never archived;
      ATP row tour 'ATP'; `atp_live()` true for a live `Challenger Men Singles`; weekly shows "ATP 2 · Challenger 1".
- [ ] Mutants updated for the new anchors; all green; commit.

### Task 2: Settings + sync
**Files:** sharp-drops-core.js (`MTO_TOURS = ['ATP','Challenger']`, `normalizeMtoAlerts(doc) -> {enabled, tours}`),
tools/sharp-members-sync.mjs (row gains `mtoEnabled`, `mtoTours`), tools/sharp-drops.sql (columns + upsert),
tools/test-sharp-drops-core.mjs.
- [ ] Tests: defaults {enabled:false,tours:['ATP']}; unknown tours dropped; empty → ['ATP']; non-Sharp+ → mtoEnabled false.

### Task 3: Delivery
**Files:** Create tools/sharp-mto.sql (`sharp_bot.mto_deliveries`, `sharp_bot.tg_send_html(bigint,text)`,
`sharp_bot.deliver_mto(p_now timestamptz default now()) returns integer`, `sharp_bot.mto_report(p_hours)`),
tools/test-sharp-mto-sql.py, .github/workflows/sharp-drops.yml (apply after mto + schedule `sharp-mto` 10 s, rollback, 4 jobs).
- [ ] Tests: tour filter, beta gate, live off status, no double send, 10-minute cut, duplicate rows skipped.

### Task 4: Account card + channel access removed
**Files:** account.html (MTO alerts card, remove mtoCard/mtoJoin), functions/telegramAccess.js + test deleted,
functions/index.js, .github/workflows/deploy-functions.yml (delete the 3 functions, deleteWebhook on the access bot).
- [ ] Local screenshot before/after on port 8850.

### Task 5: ci-suite, owner's go, publish, install (mto-bot.yml install, sharp-drops.yml install, functions deploy), verify live.
