# Dropping odds alerts in Telegram, per member — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Sharp+ member ticks bookmakers and a drop size in Account settings and gets a private Telegram message when a ticked bookmaker's price drops that much within 10 minutes.

**Architecture:** Settings live beside the Sharp drops settings in `users/{uid}.sharpDrops.dropAlerts`, cleaned by one function in `sharp-drops-core.js`. The existing member sync carries them to `sharp_bot.members`. A new SQL file adds `sharp_bot.deliver_book_drops()`: per book that at least one member ticked, it calls the book's own tick loader (pre-match only, live cut applied), computes each side's latest price against the price 10 minutes earlier, and messages each matching member through the existing `sharp_bot.tg_send`.

**Tech Stack:** plain browser JS (no build), Node test scripts (`tools/test-*.mjs`), Postgres + pg_cron + pg_net on Supabase, Python SQL tests on a throwaway Postgres (`tools/_pinarch_pg.py`).

**Spec:** `docs/superpowers/specs/2026-12-07-dropping-odds-telegram-alerts-design.md`

## Global Constraints
- Books offered: `Bet105`, `Superbet`, `Napoleon Sports BE`, `Polymarket`, `Kalshi`. No Pinnacle.
- Drop size: default 5, allowed 1 to 50 in steps of 0.5. Window: 10 minutes, fixed.
- Access: tier `pro` (Sharp+) or admin. While `sharp_bot.config.beta_only` is true: admins only.
- `sharp_bot.config.live = false` sends nothing and records `not sent: live off`.
- One message per member per book per player per match every 30 minutes.
- The existing 5% drop bots, their alert tables, the shared drop chat, the Dropping Odds page and the Sharp drops beta do not change.
- Messages: no close, no "bet at", no profit wording; a missing figure is left out.
- No raw colours in page code (`tools/lint-raw-colours.mjs`). Never the owner's full name anywhere.
- Nothing is installed in the database or published without the owner's go.

## Review Focus
- A member lowers their size while a drop is in progress: they get it on the next tick, once.
- A small drop already messaged to member A must not stop member B (higher size) getting the later bigger drop.
- A book nobody ticked is not loaded at all (database load).
- The Sharp page saving its settings must not erase `dropAlerts`, and the Account card must not erase `settings`.
- A plan that expires: the next sync writes `drop_enabled = false` for that member.

---

### Task 1: Settings shape
**Files:** Modify `sharp-drops-core.js`, `auth.js:563-568`; Test `tools/test-sharp-drops-core.mjs`.
**Produces:** `SharpDropsCore.DROP_BOOKS` (the five names, in the order above), `SharpDropsCore.DROP_TIERS = ['ATP','Challenger','ITF']`, `SharpDropsCore.DROP_DEFAULTS = { enabled:false, books:[], minDrop:5, tiers:[all three] }`, `SharpDropsCore.normalizeDropAlerts(doc) -> { enabled, books, minDrop, tiers }` (never throws; unknown book/tier dropped; minDrop clamped 1..50 and rounded to 0.5; empty tiers -> all three; enabled only when `doc.enabled === true`).
- [ ] Tests first: defaults; `{minDrop:0.2}` -> 1; `{minDrop:3.3}` -> 3.5; `{minDrop:'x'}` -> 5; `{books:['Pinnacle','Bet105']}` -> `['Bet105']`; `{tiers:[]}` -> all three; `null` and `'x'` do not throw.
- [ ] Implement; run `node tools/test-sharp-drops-core.mjs` (all PASS).
- [ ] `auth.js`: `updates.sharpDrops` carries `dropAlerts = normalizeDropAlerts(patch.sharpDrops.dropAlerts || cached.sharpDrops.dropAlerts)` and keeps the cached `settings` when the patch has none. Test in the core suite by regex on the two lines, as the suite already does for SQL.
- [ ] Commit.

### Task 2: Member sync
**Files:** Modify `tools/sharp-members-sync.mjs`; Test `tools/test-sharp-drops-core.mjs` (it already imports `rowFor`).
**Consumes:** Task 1. **Produces:** `rowFor()` rows gain `dropEnabled` (boolean: dropAlerts.enabled and (admin or Sharp+ with unexpired access)), `dropBooks` (text[]), `dropMin` renamed in the row as `bookDropMin` (number), `dropTiers` (text[]). Sharp+ = `({pro:1, 9:1})[String(data.plan)]` and (`accessUntil` empty or in the future), the same rule as `auth.js effectivePlan`.
- [ ] Tests first: a Sharp+ user with dropAlerts enabled -> `dropEnabled true`; plan `edge` -> false; plan `pro` with `accessUntil` yesterday -> false; admin with no plan -> true; in beta a non-admin still returns no row.
- [ ] Implement, run, commit.

### Task 3: Delivery SQL
**Files:** Create `tools/sharp-book-drops.sql`; Modify `tools/sharp-drops.sql` (`sharp_members_upsert` reads the four new keys); Test: create `tools/test-sharp-book-drops-sql.py` on the pattern of `tools/test-sharp-drops-sql.py`, wired wherever that one is wired.
**Produces:**
- `alter table sharp_bot.members add column if not exists drop_enabled boolean not null default false, drop_books text[] not null default '{}', book_drop_min numeric not null default 5, drop_tiers text[] not null default '{ATP,Challenger,ITF}'`.
- `sharp_bot.book_deliveries (id, book, match_key text, side_key text, uid, chat_id, pct numeric, ref_price, cur_price, cur_at, status, message, net_request_id, created_at)`, append-only like `sharp_bot.deliveries`.
- `sharp_bot.book_moves(p_book text, p_now timestamptz, p_floor numeric) returns table (match_key, side_key, player, opponent, tier, start_at, ref_price, ref_at, cur_price, cur_at, pct)`: calls the book's loader (`ten280_bot.load_ticks_live`, `ten287_bot.load_ticks_live`, `poly_bot.load_ticks`, `kalshi_bot.load_ticks`) and applies the bot scan's own current/reference query with `p_window = 10 minutes`, `pct >= p_floor`; ATP scope through `drops_scope.verdict`.
- `sharp_bot.render_book_drop(...) returns text`.
- `sharp_bot.deliver_book_drops(p_now timestamptz default now()) returns integer`: for each book with at least one eligible member, `p_floor` = the smallest `book_drop_min` among them; then per move and member the filters and the 30-minute per-member cooldown; `tg_send` only when `config.live`.
- No cron in the file; the schedule (`sharp-book-drops`, every 30 s) is a separate workflow step, as in `sharp-drops.yml`.
- [ ] Tests first (the spec's list), each with a control. Run needs Postgres binaries on the machine (else the suite prints SKIP, which is not a pass).
- [ ] Implement, run, commit.

### Task 4: Account settings card
**Files:** Modify `account.html`; add `<script src="sharp-drops-core.js">` there; Test: create `tools/test-account-drop-alerts.mjs` on the pattern of `tools/test-sharp-drops-page.mjs`, wired into `npm test`.
**Consumes:** Task 1. Card title "Dropping odds alerts", placed after Notifications; rows: Telegram (link code `/start SFY-XXXXXX`, linked state), on/off, Bookmakers, "Drop size … % or more", Levels. Not Sharp+ and not admin: the card shows "Part of Sharp+" and no controls.
- [ ] Tests first: Sharp+ sees five bookmaker checkboxes and a size field holding 5; typing 3 and saving calls `updateProfile` with `dropAlerts.minDrop === 3`; a Sharp user sees no inputs.
- [ ] Implement, run, lint colours, screenshot desktop (1440) for the owner, commit.

### Task 5: Rules and rollout notes
**Files:** Modify `.claude/rules/sharp-drops.md` (a "Book drops" section: the owner's decisions of 7 Dec 2026, each with its test); Modify `.github/workflows/sharp-drops.yml` (install the new file, schedule and unschedule the new job, read-back).
- [ ] Full `tools/ci-suite.sh`; then stop and ask the owner for the go to install with live off.
