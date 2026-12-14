# Market context: Soft / Sharp / Prediction rows (owner, 12 Dec 2026)

## Why

The card's "open" prices come from api-tennis first sightings. Measured on three Next Gen
matches (10–11 Dec): those sightings are 9–17 h later than the first Bet365 / Superbet price
our odds-api.io recorder holds (30 s polling), and the prices differ (Landaluce v Cina:
Bet365 opener 1.44 / 2.62 at 23:27Z; the card's "Bet365 open" 1.36 / 3.00 from 08:14Z).
The owner wants the card to show real openers from the faster sources.

## What the card shows (owner's rules)

Six rows, in this order:

| Row | Book | Price |
|---|---|---|
| Soft open | Bet365; Superbet only when Bet365 has no price | that book's first pre-match price + its time |
| Soft now | the same book | its latest pre-match price |
| Sharp open | named "Pinnacle" | Pinnacle's first price |
| Sharp now | named "Pinnacle" | Pinnacle's latest price |
| Prediction open | Kalshi; Polymarket only when Kalshi has no price | first recorded price |
| Prediction now | the same market | latest price |

- Once the preferred book (Bet365, Kalshi) has a price, both the open and the now row are
  that book's. Open and now never mix two books.
- A row with no price reads "Not open yet" (no dash, no edge figure).
- The line under the card names the soft book in use and its opening time, the sharp
  source and the prediction market in use.
- "Fair price & value" follows the same rule: one soft row, one Pinnacle row, one
  prediction market row.
- 1xBet, Betano, Betfair Sportsbook, Marathon and every other api-tennis soft book leave
  both blocks. Bet365 no longer stands in for Pinnacle.

## Non-goals

- The model is not touched: its Pinnacle anchor (api-tennis `Pncl`), the "Soft book value"
  flag (`bestPrices`) and the prediction market flag keep their current inputs. A flag may
  therefore name a price the card no longer shows; that is accepted for now (owner:
  "for now leave the model alone").
- No new feed, no new recorder, no database change unless the semi-final finding below
  needs one.
- Nothing is published without the owner's go.

## Approaches

1. **Read the per-match odds file (`odds/{eventKey}.json`) — chosen.** It already carries
   `chart.books['Bet365 (odds-api.io)']`, `['Superbet']`, `['Bet105']` and
   `['Pinnacle +30s']` as change-only series, refreshed every 15 min by
   `build-chart-books.py`. First point = open, last point = now. No pipeline work for the
   prices themselves.
2. Add first/now fields for both books to `matches.json`. Rejected: duplicates the odds
   file and grows the board file every visitor downloads.
3. Read the Dropping Odds endpoint. Rejected: it only carries matches that had an alert.

## Builder's calls (not the owner's)

- Sharp source order: "Pinnacle +30s" when the file has it, else Bet105 ÷ 0.9956
  (`EDGE_B105_K`), the stand-in rule the Dropping Odds page already uses. Both legs from
  one source.
- Prediction rows keep their current source (`market_live_current`); only the order
  flips to Kalshi first.
- Edge / gap columns keep their current formula (model % − the row's no-vig %).

## Open finding to settle first

Today's two semi-finals (event keys 12186216, 12186217) were on the board from 23:26Z on
11 Dec and still had no Bet365 / Superbet line at 00:15Z ("12 joined" in the capture log).
Find out whether odds-api.io listed them late or the card join missed them; fix it if the
cause is ours.

## Done looks like

- On a match with all sources: six rows as above, real opening times.
- On a match with no Pinnacle / Bet105 price: both Sharp rows read "Not open yet".
- Tests cover: Bet365 over Superbet, Superbet-only, neither; Kalshi over Polymarket;
  Pinnacle +30s over the Bet105 stand-in; no api-tennis soft book on the card.
- Before / After screenshots shown to the owner.
