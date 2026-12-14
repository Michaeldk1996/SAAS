# Market context Soft / Sharp / Prediction rows — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Edge model page's Market context and Fair price blocks show Bet365 (else Superbet), Pinnacle and Kalshi (else Polymarket) with their real first and latest prices.

**Architecture:** The page already lazy-loads `odds/{eventKey}.json`, whose `chart.books` holds change-only series for `Bet365 (odds-api.io)`, `Superbet`, `Bet105` and `Pinnacle +30s`. Three small readers turn a series into `{open, now}` and replace `edgeSharp` / `edgeBestSoft` in the two blocks. No pipeline or database change unless Task 1 finds a join fault.

**Tech Stack:** one HTML file with inline JS (`bsp-consult-dashboard.html`), Node test scripts (`node:assert`, `vm`), Python capture step (`build-chart-books.py`).

**Spec:** `docs/superpowers/specs/2026-12-12-market-context-soft-sharp-design.md`

## Global Constraints

- Work in `~/SAAS-market-context` (branch `market-context-soft-sharp`). Nothing is pushed or published without the owner's go.
- Never fabricate: a row with no real price reads `Not open yet`; no price from another book stands in.
- The model is untouched: `h2h-model/*`, `e.stage1/2/3`, `bestPrices`, the api-tennis `Pncl` anchor and `edgeVerdicts`' use of `st3.sharp` / `st3.soft`.
- Book names on screen: `Bet365`, `Superbet`, `Pinnacle`, `Kalshi`, `Polymarket`. No source suffix ("(odds-api.io)", "+30s").
- Soft order: Bet365, then Superbet. Prediction order: Kalshi, then Polymarket. Open and now always come from the same book.
- Sharp source: `Pinnacle +30s`, else `Bet105` ÷ `EDGE_B105_K` (0.9956). Both legs from one source.
- A price below 1.01 is not a price (existing `edgeQuote` rule).
- Repo rules: every new suite is wired into `npm test`; run `tools/clobber-check.sh` before landing; update `.claude/rules/stennisfy-model.md` in the same change.
- Never the owner's full name anywhere, commit messages included.

## Review Focus

1. A series with one leg only (p1 priced, p2 empty) → no quote, row reads `Not open yet` (Task 2 test).
2. Bet365 appears later than Superbet → both soft rows switch to Bet365; the open is Bet365's first price, not Superbet's (Task 2 test).
3. The odds file has not loaded yet or 404s (new match) → rows read `Not open yet`, page does not throw, and re-renders once when the file lands (Task 3 test).
4. A typed price in a Fair price field still folds into "Soft now" / "Prediction now" of the book in use (Task 4 test).
5. Finished or in-play match → open/now are the last pre-match points only; the series is already cut at the start by the capture step, so no extra cut is added (Task 2 test asserts no point after `capturedAt` logic is invented).

---

### Task 1: Why the semi-finals have no Bet365 / Superbet line

**Files:**
- Read: `build-chart-books.py`, `chart_series.py`, `chart-books-rpc.sql`, the `odds-now.yml` run log of 12 Dec
- Modify (only if the cause is ours): `build-chart-books.py` or `chart_series.py`; Test: `test-ten295-chart-books.py`

- [ ] **Step 1:** `gh run view <odds-now run of 12 Dec 00:15Z> --log | grep "odds-api.io:"` — read the joined / no-card / unkeyable counts after 23:26Z on 11 Dec, and whether event keys 12186216 / 12186217 ever join.
- [ ] **Step 2:** Check the live `odds/12186217.json` and `odds-index.json`. If the match joined later on its own, record the delay in the plan's notes and stop: nothing to fix (late vendor listing or the 15-min cadence).
- [ ] **Step 3:** If it never joined, reproduce with `chart_series.join_key` on the card names ("M. Landaluce" v "R. Sakamoto", "J. Kumstat" v "Dar. Blanch") and the vendor names from the earlier matches' lines ("Martin Landaluce", "Rei Sakamoto", "Darwin Blanch"). Write the failing case into `test-ten295-chart-books.py`, fix at the join, run `python3 test-ten295-chart-books.py` → PASS.
- [ ] **Step 4:** Commit (`fix(odds): …` or a note-only commit in the plan if nothing was wrong).

### Task 2: Series readers

**Files:**
- Modify: `bsp-consult-dashboard.html` (beside `edgeSharp`, ~line 12248)
- Create: `tools/test-market-context-books.mjs` (harness copied from `test-ten418-model.mjs`: extract the functions from the HTML and run them in `vm`)
- Modify: `package.json` (`test` script: append `&& node tools/test-market-context-books.mjs`)

**Interfaces — Produces:**
- `edgeSeriesQuote(shard, label) -> { open: {p1,p2,seenAt}, now: {p1,p2,seenAt} } | null` — reads `shard.chart.books[label].p1/.p2` (arrays of `[iso, price]`); open = first point ≥ 1.01 of each leg, `seenAt` = the later of the two first times; now = last point of each leg, `seenAt` = the later of the two last times; either leg empty → null.
- `edgeShardOf(m) -> shard | null` — `_oddsShards[eventKeyOfMatch(m)] || null`.
- `edgeSoftBook(m) -> { key, name, open, now } | null` — first hit of `[['Bet365 (odds-api.io)','Bet365'], ['Superbet','Superbet']]`.
- `edgeSharpLine(m) -> { name: 'Pinnacle', source, open, now } | null` — `'Pinnacle +30s'` as is, else `'Bet105'` with every price ÷ `EDGE_B105_K`.

- [ ] **Step 1: Failing tests** in `tools/test-market-context-books.mjs`:

```js
const S = (p1, p2) => ({ p1, p2 });
const shard = books => ({ chart: { books } });
// Bet365 over Superbet, opener is Bet365's own first price
let m = withShard(shard({ 'Superbet': S([['2026-12-10T22:29:53Z',1.47]], [['2026-12-10T22:29:53Z',2.55]]),
  'Bet365 (odds-api.io)': S([['2026-12-10T23:27:10Z',1.44],['2026-12-11T06:53:53Z',1.36]], [['2026-12-10T23:27:10Z',2.62],['2026-12-11T06:53:53Z',3]]) }));
assert.deepEqual(pick(edgeSoftBook(m)), { name: 'Bet365', open: [1.44, 2.62, '2026-12-10T23:27:10Z'], now: [1.36, 3] });
// Superbet only
assert.equal(edgeSoftBook(withShard(shard({ 'Superbet': S([['t',1.47]], [['t',2.55]]) }))).name, 'Superbet');
// neither / no shard / one leg only
assert.equal(edgeSoftBook(withShard(shard({}))), null);
assert.equal(edgeSoftBook(withShard(null)), null);
assert.equal(edgeSoftBook(withShard(shard({ 'Bet365 (odds-api.io)': S([['t',1.44]], []) }))), null);
// api-tennis soft books are never picked
assert.equal(edgeSoftBook(withShard(shard({ '1xBet': S([['t',1.68]], [['t',2.18]]), 'Betano': S([['t',1.67]], [['t',2.22]]) }))), null);
// Sharp: Pinnacle +30s first, else Bet105 / 0.9956
assert.equal(edgeSharpLine(withShard(shard({ 'Pinnacle +30s': S([['t',1.5]], [['t',2.7]]), 'Bet105': S([['t',1.4]], [['t',2.9]]) }))).open.p1, 1.5);
const b = edgeSharpLine(withShard(shard({ 'Bet105': S([['t',1.9912]], [['t',1.9912]]) })));
assert.equal(b.name, 'Pinnacle'); assert.equal(b.source, 'Bet105'); assert.ok(Math.abs(b.open.p1 - 2) < 1e-9);
assert.equal(edgeSharpLine(withShard(shard({}))), null);
```

- [ ] **Step 2:** `node tools/test-market-context-books.mjs` → FAIL (`edgeSoftBook is not defined`).
- [ ] **Step 3:** Implement the four functions.
- [ ] **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 3: Market context rows

**Files:**
- Modify: `bsp-consult-dashboard.html` — `edgeMarketHtml` (~12754), `edgeSoftNow` (~12719), `edgePredOf` (~12728), `renderEdgeModel`
- Test: `tools/test-market-context-books.mjs`; update the Market context assertions in `test-ten418-model.mjs`

**Interfaces — Consumes:** Task 2's four functions. **Produces:** `edgePredOf` venue order `[['kalshi','Kalshi'], ['polymarket','Polymarket']]`; `edgeSoftNow(m, s)` folds a typed `soft:<s>` price into `edgeSoftBook(m).now`.

- [ ] **Step 1: Failing tests** (render `edgeMarketHtml` with a stub model `e`):
  - row labels, in order: `Soft open`, `Soft now`, `Sharp open`, `Sharp now`, `Prediction open`, `Prediction now`;
  - soft sub-lines: open = `Bet365 · <time of the first price> · margin X%`; now = `<p1> ±N pts since open · margin X%`;
  - sharp sub-lines: `Pinnacle · <time> · margin X%`;
  - with both `ek|kalshi` and `ek|polymarket` in `mktLive.byEvent` the sub-line names `Kalshi`; with Polymarket only, `Polymarket`;
  - no shard → the four soft/sharp rows contain `Not open yet`, both price cells and both edge cells of those rows are empty, and the HTML contains none of `1xBet`, `Betano`, `Betfair`, `Marathon`, `Bet365 open`;
  - foot line: `Soft book Bet365 · opened <time> · sharp Pinnacle · prediction market Kalshi`; with no soft book: `Soft book not open yet`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Rewrite the row building on `edgeSoftBook` / `edgeSharpLine` (one quote per row, both sides from it); a null quote renders the label with sub-line `Not open yet` and empty cells. Remove `edgeBestSoft`, `edgeSoftBooks`, `edgeSharp`, `EDGE_SHARP` once Task 4 no longer uses them. Help text: name the soft book in use and "open = the book's first recorded price".
- [ ] **Step 4:** In `renderEdgeModel(id)`: when `edgeShardOf(m)` is undefined for the shown match, call `loadOddsShard(eventKeyOfMatch(m))` once per event key and re-render if `edgeCurrentId === id` when it resolves. Test: a stub `loadOddsShard` is called exactly once across two renders.
- [ ] **Step 5:** Run both suites → PASS. Commit.

### Task 4: Fair price & value rows

**Files:**
- Modify: `bsp-consult-dashboard.html` — `edgeFairHtml` (~12952)
- Test: `tools/test-market-context-books.mjs`; update `test-ten418-model.mjs`, `test-ten341-key-factors.mjs` where they assert `Best soft`

- [ ] **Step 1: Failing tests:** the first row's label is `Soft` with sub-line `<book> · open a · b` (or `Not open yet`), its fields default to `edgeSoftBook(m).now`; the second row is `Pinnacle` with `edgeSharpLine(m).now` and `open a · b`; the third row names Kalshi before Polymarket; a typed `soft:p1` value changes the Soft now cell in `edgeMarketHtml`; no `Best soft` text; the live Bet105 "Pinnacle" row (fourth) is unchanged.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; update the help sentence ("The Soft, Pinnacle and Prediction market odds are fields…"). **Step 4:** Run → PASS.
- [ ] **Step 5:** `npm test` → all green. Commit.

### Task 5: Rules, real-data check, screenshots

**Files:**
- Modify: `.claude/rules/stennisfy-model.md` (the Prices bullet ~l.84–91, the Prediction rows bullet ~l.75, the page-order bullet ~l.183–185)

- [ ] **Step 1:** Rewrite those three bullets to the spec's rules, each with its **Test:** pointer to `tools/test-market-context-books.mjs`.
- [ ] **Step 2:** Serve the worktree locally against live data (the repo's own preview script) and open a match with all sources and one with no Pinnacle / Bet105 price. Check each printed open against the odds file's first point by hand (Landaluce v Cina: Bet365 open 1.44 / 2.62).
- [ ] **Step 3:** Screenshot Before (live) and After (local) at 1440 px for both matches; show them to the owner with where to look.
- [ ] **Step 4:** `tools/clobber-check.sh` → clean. Commit. Stop and wait for the owner's go before any push.

## Notes for the owner's review

- The page's own "Prediction market value" verdict reads the same prediction price as the rows, so it follows Kalshi when Kalshi lists the match.
- Soft and Sharp prices come from the odds file, refreshed every 15 minutes, so "now" can be up to 15 minutes old. The existing live Pinnacle row in Fair price stays as it is.
