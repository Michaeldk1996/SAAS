# Dropping odds alerts in Telegram, per member — design (7 Dec 2026, revision 3)

Status: waiting for the owner's approval. Nothing built.

## Intent
A member picks the bookmakers they use and the size of drop they care about in Account settings, and receives,
in a private Telegram chat, a message each time the odds drop that much at one of those bookmakers. Why:
members bet at different bookmakers, so one shared feed is mostly noise for each of them.

## Owner's decisions (7 Dec 2026)
- One bot for everyone, private messages, own settings per member; set up in Account settings on the website.
- Access: Sharp+ for now (there are no paying members yet).
- Pinnacle is left out (owner, after hearing its alerts would be up to 15 minutes late).
- The member chooses the drop size freely; the default is 5%.

## What exists today (origin/main, read 7 Dec 2026)
- Drop records per book, live, feeding the Dropping Odds page: `ten280_bot.alerts` (Bet105),
  `ten287_bot.alerts` (Superbet, Napoleon Sports BE, any odds-api.io book in `ten287_bot.config.books`),
  `poly_bot.alerts` (Polymarket, ATP only), `kalshi_bot.alerts` (Kalshi). Fixed rule: at least 5% below the
  price 10 minutes earlier, 30-minute cooldown per match per book, match winner, pre-match men's singles.
  `ten287_bot.scan()` already takes the threshold, window and cooldown as arguments.
- A personal Telegram bot (`sharp_bot`, tools/sharp-drops.sql): link code `SFY-XXXXXX` sent as `/start <code>`,
  `tg_poll`, `tg_send`, `members`, `config.live`, `config.beta_only`, member sync
  (tools/sharp-members-sync.mjs, Firestore `users/{uid}.sharpDrops` -> `sharp_bot.members`). Admins only today.
  Its own Bet105 rule (2% in 5 minutes, graded) stays as it is.
- Plans (auth.js `effectivePlan`): `tier` `edge` = Sharp, `pro` = Sharp+. Every gate so far treats both the
  same, so this is the first Sharp+-only feature.
- Pinnacle +30 s (Oddspapi): no drop record exists. Before a match its price history reaches us through the
  free history sweep that runs every 15 minutes (odds-now.yml); the billed call is hourly (5,000 a month).
- Account settings page (account.html): cards for profile, plan, preferences, notifications.

## Approaches
1. Deliver the existing 5% drop records personally. Smallest, but a member cannot go below 5% and Pinnacle
   is missing. **Ruled out by the owner's decisions.**
2. **Per-member drop check on the books' own price history (picked).** Every 30 s, for each book, compute each
   player's current pre-match price against the price 10 minutes earlier, using that book's existing loader
   and its existing scope and live-cut rules; a member is messaged when the drop reaches their own size.
   The 5% records, the shared drop chat and the Dropping Odds page stay untouched.
3. A separate bot per member. Rejected: cost, support, no access control.

## Design (approach 2)

- **Settings** in `users/{uid}.sharpDrops.dropAlerts`: `{ enabled, books[], minDrop, tiers[] (ATP,
  Challenger, ITF) }`, cleaned by one `normalizeDropAlerts()` in sharp-drops-core.js (page, sync and tests
  share it). Default: enabled false, no books, minDrop 5, all tiers. minDrop is a number the member types,
  from 1 to 50 in steps of 0.5.
- **Account settings card** "Dropping odds alerts": Telegram link code and link state (reuse the Sharp page's
  markup and `linkCode`), on/off switch, bookmaker checkboxes, drop size field, levels. Site tokens only.
  Shown to Sharp+ and admins; other members see the card with an upgrade line and no controls.
- **Sync**: sharp-members-sync.mjs writes the dropAlerts fields and the tier to new columns on
  `sharp_bot.members`; a row is written only for Sharp+ (and admins).
- **Delivery**: `sharp_bot.deliver_book_drops()` on pg_cron every 30 s. For each book it loads the ticks with
  the book's own loader, takes each side's latest pre-match price and the price 10 minutes earlier, and for
  each member with a linked, unpaused chat, dropAlerts enabled, the book ticked, the level ticked and
  drop >= minDrop: sends one message through `sharp_bot.tg_send` and appends a row to
  `sharp_bot.book_deliveries`. One message per member per book per player per match every 30 minutes (the
  cooldown is per member, so a small drop never hides a later bigger one from someone with a higher size).
  `config.live = false` records "not sent: live off" and sends nothing. `beta_only` is respected as today.
- **Message**: book, match, level, player, price before -> price now, drop %, time to start. No close, no
  "bet at", no profit wording. A missing figure is left out, never shown as zero.

### Pinnacle
Left out by the owner's decision. Five books: Bet105, Superbet, Napoleon Sports BE, Polymarket, Kalshi.

## Calls made by the builder (not the owner's words)
- Smallest drop size 1%: prices have two decimals, so below that a one-tick move (1.85 -> 1.84 is 0.5%)
  would message constantly.
- The window stays 10 minutes for every book and every member.
- No daily cap and no quiet hours in version 1; `/stop` in the bot pauses.
- Favourite bookmakers (existing preference) is left alone; the alert list is its own list.
- Default drop size 5% over 10 minutes, the Dropping Odds page's rule (OddsHub's starter guide suggests 3% over
  3 minutes on Pinnacle; measured here 4-5 Nov: about 174 Superbet 5% drops on 397 matches in 16 hours).
- Desktop first; phone size after the owner confirms desktop.

## Non-goals
Changes to the Sharp drops beta or its grading, to the existing 5% drop bots or the shared drop chat, a
shared channel, bookmakers without a price feed (Bet365, Betfair), member-added bookmakers.

## Tests
- SQL (extend tools/test-sharp-drops-sql.py): Superbet ticked gets the Superbet drop and not the Bet105 one;
  minDrop 3 gets a 3.2% drop that leaves no 5% record; minDrop 10 skips a 7% drop and still gets the 12% drop
  five minutes later; unlinked, paused or not Sharp+ gets nothing; live off sends nothing; the next tick sends
  no duplicate; a started match sends nothing.
- Core: normalizeDropAlerts cases in tools/test-sharp-drops-core.mjs. Page: the card saves and reloads, and a
  Sharp member sees no controls.

## Rollout
Fresh worktree from origin/main (`~/SAAS-in-app` is far behind and has another chat's edits). Install with
live off, compare the "not sent" rows with the Dropping Odds page, then the owner's go for admins, then a
second go to open to Sharp+. Publishing the app and installing SQL each need the owner's go.
