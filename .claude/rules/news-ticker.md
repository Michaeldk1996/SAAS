# News ticker — live feed, quotes, alerts (founder briefs 2026-11-11)

Applies to `tools/news-ticker/`, `data/news-outlets.json`, `.github/workflows/news-quotes.yml`, the "Build news ticker"
steps of `pipeline.yml` and `supabase/migrations/20261111090000_live_match_end.sql`. No page reads the feed yet (the
ticker page comes through Claude Design). Tests: `tools/test-news-ticker.mjs`, `tools/test-news-ticker-live.mjs`,
`tools/test-live-match-end.py`.

## Scope
- **Match reports are ATP main draw only** (founder 2026-11-15: "we don't do match reports of qualifying matches"): a qualifying card writes no report and a stored qualifying report leaves the feed on the next build; status items (qualifier, lucky loser) and quotes are unchanged. **Test:** `tools/test-news-ticker-live.mjs` "reports are main draw only".
- **No report without the api-tennis box score** (founder 2026-11-26: "only if you have 95% of the stats of api tennis … this should be in the rules", after the Davis Cup reports, whose feed sends no winners or unforced errors). **Test:** `statsCoverage(m.matchStats)` — the share of the 14 `REPORT_STATS` both players carry (winners and unforced errors only when tracked; break points and net points are not counted, the feed omits them when there were none) — is at least `REPORT_STATS_MIN` 0.95, which with 14 stats means all of them; below it no report is written and a stored one leaves the feed (the one more case an item is removed). A card with no box score at all writes none and keeps a report it already has. The broadcast card does not count. **Test:** `tools/test-news-ticker-live.mjs` "no report without the api-tennis box score".
- **A report that could not be written is the result line only** (founder 2026-11-26: "even if it fails, it's still too many numbers"). **Test:** with the writer on and no written text (the model not reachable, or its text refused by the check) the item is the first sentence (who beat who, the score, the round) and the closing lines the page hides; never the template's percentages, the commentary block or a voice call. The template report is only what a build with no writer at all produces. `tools/test-news-compose.mjs` "a report that fails the check shows the result line only".
- **A report that never got its written version is written when the model answers again** (2026-11-26: the model account ran out of credit on 21–25 Nov and the ATP Finals final and a semi-final went out as the plain template), while its match is at most `COMPOSE_LATE_HOURS` (14 days) old; a report of an older version keeps the 72-hour rule below. **Test:** `tools/test-news-compose.mjs` "a report of the older version…".
- **The short report (founder feedback 2026-11-15, two rounds; replaces "150 to 200 words").** One version per match, 150 to 180 words with the quotes (asked of the writer; **a report is never refused for being long** — founder 2026-11-30: "better a too long than no report, no report could really mess with our reputation". **Test:** a report of any length over `WORDS_MIN` passes the length check; only one under `WORDS_MIN` outside quotations is refused). **Test, each one applied to a published report:** the opening sentence is who beat who, the score, the round and what it means, with no head to head (only in a big rivalry: both top 10 and 10+ meetings, as "who now leads the head-to-head 10–7"); each moment told carries its game score so the reader can place it in the set (founder 2026-12-05, replacing "no game by game" and "a game score at most twice": a break "at 2–2 to lead 3–2", break points saved "from 15–40 to hold for 3–3", a set "on serve until 4–4"; never "early", "late" or "the fifth game" without the score), one or two moments per set, never every game; ONE stat, inside a sentence that links it to the story, never as its own paragraph, never per set, nothing explained after it; every paragraph opens with a link to the one before; no chain of short sentences; the report is about the winner, the loser gets a line only for important information; the archetype is attached to him and the conditions ("like him … in these conditions"), never a general truth; no recap of anybody's week, the next opponent in one clause; the reason of a medical timeout is never mentioned, not even as unknown. The three reports the founder wrote (Stockholm 2026 final and semi-finals) are the models in the writer's instructions (`SYSTEM`). **Cost is recorded per match**: `composed.usage` (input, output tokens, calls) and `composed.retryWhy`.
- **Follow-up** (founder 2026-11-15): a player who took a medical timeout in his previous match here and none in this one gets a fact on the sheet ("did not call for one in this match"); the body part is named only when the sheet has it.
- **The archetype is not in every report** (founder 2026-11-15: "just do it once it's needed and the stats really show it"): the winner's style is on the fact sheet only when the numbers of that match show it (`styleEarned`: a big server on a big serving day, an attacking baseliner with clearly more winners than errors, a counterpuncher with clearly fewer errors than his opponent); with no line on the sheet the report names no style. **A run of games is told inside its set** ("he won 5 games in a row to take it 6–1", `RUN_IN_SET` 4), never counted across two sets. **Grand Slam main draw = best of five** (point log checked and told on that basis); `WHAT IT MEANS` carries title counts and first finals from our own records (built for the Slam test in `slam-probe.mjs`, not yet in the live build).
- **Grand Slam quotes = the official press-conference transcripts** (founder 2026-11-15, "build this now"; `slam-press.mjs`, ASAP Sports): the Slams are not on Tennis TV. **Test:** a transcript is used for a match only when its own header names both players; a quote is one answer of the player word for word, a long answer cut at the end of a sentence; no model call; each transcript is read once, requests 2 s apart; only for finished Slam main-draw matches of the last 3 days (the quotes job). **What it means** (`milestoneLines`, from career-history): the title count after a final, a first final, how often he has been this far at a Slam, each worded "in our records". **The opening** gives the score of every set or how many sets it took ("in five sets"), alternating. **A point log with one broken set** still tells the sets that add up; the broken set gets its score only.
- **Variety and context (founder brief 2026-11-15, third round).** **Test, on any two reports read one after the other:** they do not open, link their number paragraph or close the same way — the fact sheet carries a `SHAPE OF THIS REPORT` section picked per match from the founder's lists (opening form, number lead-in, ending opener and what the ending is built on), and never offers a shape that needs a fact the sheet lacks; "All in all" is one ending of six, no longer required. **Context:** events in the order they happened, the turning point step by step, where the match stands after each set (`standing`: "leads by two sets", "two sets all", "one set away from winning the match"), the quote set up before it and its consequence after it; no invented colour. **Match time** is on the sheet only when it is the story (a five-setter; best of three from `TIME_LONG_MIN` 165 minutes; any match of `TIME_SHORT_MIN` 70 or less) and only from our observed times, never estimated. **A number is praised only when it is far from his own average or clearly extreme.** **Length:** 150–180 words; a match that went the distance up to about 250 (`LONG REPORT`). **R4** = the round of 16 of a Grand Slam. A Slam milestone ("in a Grand Slam semi-final for the third time") is told only up to the third time. The five models in `SYSTEM` are the founder's own (Stockholm final and semi-final, the three Slam reports); "walked back to his chair" is left out of the model so the writer does not learn to add colour.
- **Corrections of the same day** (founder 2026-11-15): the archetype needs two signals in the match's numbers (`styleEarned`) AND is named only in a report whose ending is built on it (the style line leaves the sheet otherwise), never paraphrased ("his mix of a big serve and a complete game"). A set or match point saved in a game the player then lost is not told (`setStory`). A dominance ratio may be the report's number when it stands out (`DR_STANDS_OUT` 1.5: a `DOMINANCE RATIO` section on the sheet). The next-opponent clause and the quote lead-in are varied by the `SHAPE` section too.
- A final's highlights clip has no names in its title ("Stockholm 2026 Final Highlights"): it joins the one finished main-draw singles final of that event. **Test:** `tools/test-ttv-interviews.mjs`.
- ATP singles, every tournament on the board. **Test:** a doubles card, a non-ATP card and an
  unfinished card produce no item.

## Feed files
- `news-ticker/<tournamentKey>-<season>.json` holds every item of one tournament edition, permanently;
  `news-ticker.json` is the index (one line per tournament + the newest 40 items). The site never loads the history.
- **An item, once published, is never rewritten unless its source data changed.** **Test:** a second build on the same
  inputs writes no file; a changed input rewrites that item only, keeps `publishedAt`, stamps `revisedAt` + `revision`.
- An item whose match left the board is kept. Nothing is removed. **A published report keeps following the current
  report rules while its match data is on file** (founder 2026-11-13): a finished main-draw match off the board is
  rebuilt from the draw store's frozen board row (`draw-matches.json`, 16 days); a report with no data left
  (qualifying) only has its names turned into surnames. The store never adds a report, a status item or a tournament.
  **Test:** `tools/test-news-ticker-live.mjs` "a report whose match left the board…".
- Built inside every pipeline run from the files that run wrote; committed back (`bsp-bot`, `[skip ci]`).

## Match reports — written automatically as a full report, from the fact sheet only (founder 2026-11-14)

"The goal is to make it automatic": the published report reads like the founder's hand-written ones — what kind of match
it was, the match in playing order, the numbers that explain it, one or two quotes, "All in all," and the next opponent.
`tools/news-ticker/compose.mjs`; pipeline only (key from Actions secrets).
- **The fact sheet is the only source** (`factSheet`): the result, head to head, the breaks / break points / set and match
  points in playing order (`setStory`, only when the whole point log agrees with the final score), the box score per
  match and per set, the shot numbers (serve quality, unreturned serves, return quality, baseline and long-rally gaps, and — founder 2026-11-14 — forehand / backhand winners and unforced errors, with "the best shot" named from 10 winners and 1.5 times the other wing, "most of his errors" from 12 and 1.5 times; thresholds are ours, `BEST_SHOT_*`; the sheet line's wording rotates per match so reports do not repeat one sentence, and a wing with most of the winners AND most of the errors reads "all or nothing" / "high risk and high reward"), what was seen in the match, the winner's earlier rounds and
  the next opponent's (`pathLines`), and the two players' own quotes about this match (`matchQuotes`).
- **Published only when it passes the check** (`checkComposed`). **Test:** is every number, score, capitalised name and
  quotation of the text on the sheet? A quotation is word for word, whole sentences, with its speaker named in the words
  leading into it; a word about a shot, the body, nerves, a title, a season or the conditions (`RISKY`) needs a sheet line
  with that word (a quote does not count); no first person, no named source, no initial, no question, one "(!!!)" at
  most; no comma before "but" or "and" (founder 2026-11-14); the last paragraph starts "All in all,". One retry with the reasons; a second failure keeps the older report
  (template + voice, below) and the same facts are not sent again. The check cannot read meaning: it keeps anything NEW
  out of the text.
- **Written once** (founder 2026-11-15, "Good"): from `COMPOSE_WAIT_MIN` (45) minutes after the match when what was seen in the match is on file, else at `COMPOSE_WAIT_MAX_MIN` (75) with what there is; until then the item is the result line and the closing lines, and no paid call is made. **Test:** does a later quote or clip write a published report again? Never. Only a report whose write failed its check is tried once more (`MAX_COMPOSE_RUNS` 2, within `COMPOSE_FRESH_HOURS` 36). A report of an older `COMPOSE_VERSION` is written again once while its match is at most `COMPOSE_UPGRADE_HOURS` (72) old; older ones keep their published text. A run writes at most `NEWS_COMPOSE_MAX_CALLS` (6) reports.
- **A report waits for the player's words** (founder 2026-11-17: "it needs to have them, so it's not wrong to delay a match report"; measured on the four ATP Finals reports of 15–16 Nov: every quote arrived 110–230 minutes after the match, after the report had been written). **Test:** with no quote on file a report is not written before `COMPOSE_WAIT_QUOTE_MIN` (300) minutes after the match; with a quote the 45 / 75 minute rule above applies. A report that was written without any quotation is written again ONCE when a quote has arrived (within `COMPOSE_UPGRADE_HOURS`); a report that has its quote is never written again.
- **The ATP Finals group stage** (founder 2026-11-18: "it's still the third match of the group, you need to know that … these are faults we can't make"; the report of Zverev d. Shelton said "Now he gets Fils in the semi-final"). **Test:** a Finals card with no feed round is a group match (`groupStage`, round "group stage"); the fact sheet says which of his 3 group matches it was and how many he has won, and that the next group match is "not a semi-final" (`pathLines`); a report never calls a group match a round. **An event goes by every name people use** (`eventAliases`, measured the same day: api-tennis says "Finals - Turin", Tennis TV and the press say "Turin" / "ATP Finals", so every on-court interview of the week was filed in the tour-wide feed with no match and no report could quote it): a quote is routed to a tournament when its source names any alias, never on the bare words "finals", "open", "masters" or "cup".
- **Every quote is on the site once, with its tournament** (founder 2026-11-18: "make sure all reports are on the website, the quotes also … all automatic"; measured that day: 68 Turin press quotes and 12 on-court answers held in the tour-wide file, the 12 also in the Turin file, and 7 quotes from hockey / football articles). **Test:** a quote held tour-wide whose own URL names a tournament now on (`urlMentions`: its name or an `eventAliases` alias in the slug), said by a player of its field inside the edition, is moved to that tournament on the next quote run (`rehomeTourItems`), with its match where the day fits, and leaves the tour file; a quote held in a tournament file is never also in the tour file; a tour-wide article from another sport's section (`OTHER_SPORT_PATH`) or with no tennis word is never read; a three-word standings name keeps both last words (`tourPlayers`: api-tennis scrambles some, "Josef Schwaerzler Joel" read as "J. Joel" took an NHL player's quote), so such a player is missed, never misattributed. `tools/test-news-ticker-live.mjs`.
- **The quotes section: one block per subject, never twice** (founder 2026-11-18, after reading Alcaraz d. Medvedev: "5 or 6 blocks of text that reply on all the questions … take the longest and best version of one subject"; "remove our sources"; "just keep always the on court interviews"; "correct it"). The quote job edits each card (one player, one match; else one player, one day) of 2+ quotes into a digest (`quote-digest.mjs`, one model call, kept until the card's quotes change, a failed card not sent again): at most `DIGEST_MAX_BLOCKS` 6 blocks, each labelled "after his win over X" / "on the physical scare vs X", the fullest version of an answer, two versions of one answer one block, slips of a transcript or a translation and HTML codes corrected. **Test (`checkDigest`, a digest that fails is not published and the card shows its quotes as collected):** every block names the quotes it comes from and `DIGEST_WORDS_FROM_SOURCE` 85% of its words are in them (no fact added); no two blocks share more than 60% of their words; every on-court answer is used; no quotation marks inside. **The card shows no outlet and no "translated from" line**; the label keeps the names' capitals (`nameCase`). `&#039;`-style codes are decoded in every quote (`decodeEntities`). `tools/test-news-ticker-live.mjs` "digest", `test-ten409-news.mjs`.
- **The match report carries its stats-box rows** (founder design News v2, 2026-11-19, README §4): `ms = { a: winner, b:
  loser, sets: [[winner games, loser games]…], rows }`, `msRows` in `news-core.mjs`: the 11 rows in the design's order (News 2026-11-20 §4; no raw Winners / Unforced
  errors counts)
  ([label, winner, loser, format, lowWins?]) — ours (api-tennis box score: 1st serve in / won, 2nd serve won, winners,
  unforced errors, total points played, dominance ratio) where we hold the figure, else the verified broadcast card's
  (serve and return quality, unreturned serves, baseline points); Winners / point and Unforced / point divide by OUR total
  points played (never the card's under / over 9-shot sum); a figure either side lacks drops the row; values rounded to
  the figure they print. **Test:** `tools/test-news-ticker-live.mjs` "stats box rows"; the page's rules: `news.md`.
- **A stored report whose match left the board and the draw store** (e.g. the Finals group stage, which the draw store
  does not hold) gets its box from the published box score file `setstats/<ek>.json` (winner by player key, sets from its
  own score line; a broadcast card only when it reads the same way round). No key match or no file = no box.
  **Test:** "stats box for a stored report off the board".
- **Nothing leaves the archive** (founder 2026-11-18: "these reports, match reports, quotes etc should not disappear … needed for next years"): every item stays in its tournament file for good (above); the News page reads the last 8 days by default and every tournament file under its **All time** range. **Test:** a 40-day-old report shows under All time and not under Last 7 days.
- **Corrections of 2026-11-17 (founder, ATP Finals reports).** **Test, on a published report:** the verdict follows the numbers (`VERDICT FROM THE NUMBERS`: no reservation — "it was not perfect", a "but" — unless a number shows a weakness; a clean straight-sets win with a dominance ratio of `DOMINANT_DR` 1.8+ or a rating of `DOMINANT_PERF` 9.3+ is called that with performance rating, dominance ratio and unforced errors together); the highlights are input for the read of HOW he played, written in our own words, idea first and examples after; one idea per sentence, never three actions joined by "and"; the ending does not retell the match and never uses "did what he had to do", "the more dangerous / clutch / reliable of the two", "That was enough to win …"; a standout number is written as a number (never "his first serve worked very well"); in a set without a break the break points are told by when and from where they were saved (`setStory`: "from 0–40"), how only when the highlights say it; the occasion is linked in one sentence (`occasionLines`: a player at home, a first appearance at a Slam or the Finals, the defending champion). The founder's Alcaraz d. Tiafoe rewrite is the sixth model (a dominant straight-sets win). A quote may stop where it has its own "…", and two parts of one quote may be used apart (the match, and his body in its own line).
- **Our read of the match** (founder 2026-11-17, after the match notes he follows): the fact sheet carries `OUR READ OF THE MATCH`, our own arithmetic on our own numbers — the points against the score ("more one-sided than the score", from the dominance ratio and total points won, `READ_DR_ONE_SIDED` 1.6 / `READ_TP_ONE_SIDED` 56%), serves that did not come back (`READ_UNRETURNED` 45%), holds to love (3+), no break point faced, the short and the long rallies, the dominance ratio read for how clear the win was (`READ_DR_EVEN` 1.15: under it the points were close and the gap is never called clear; `READ_DR_DOMINANT` 1.4: "quite dominant"), and the loser broken on every break point he faced (2+) = far from clutch. Removed by the founder 2026-12-05: the points against the second serve (a return figure depends on both players) and the loser "kept in it" by saved break points ("he lost: 2 or 4 saved changes little"). **Test:** every line traces to our box score, point log or the stats card; nothing is taken from another site's report, whose text is never stored in this repo.
- **Match notes (founder 2026-11-26; live from 2026-12-02 for every report that has notes — today the Grand Slams, from ATP's match articles; Tennis TV still gives a summary).** Commentary is kept as notes per player (`notesFromCommentary` / `notesCheck`, `ttv-interviews.mjs`), checked against our numbers on the sheet (`notesForSheet`). **Test:** a note is left out when its words are not in the transcript, it says only a score, it is one shot or one point, it judges the body under any heading (`NOTE_BODY_ANY`; "his usual spring" counts as one until the founder rules), or the words it rests on name only the other player. A report must name the next opponent the sheet gives (`sheet.next`; not in a final), and is never refused for being long (founder 2026-11-30). **Founder 2026-12-02 (US Open review):** a body event seen in the match (vomiting, a medical timeout, treatment, strapping, cramp) is key information: it goes in the physical paragraph with the player's own words about his body when he spoke about it, and a report that leaves it out is refused (`sheet.physicalMust`). A note that carries a body event and a judgement keeps the event and loses only the judgement clause (`keepBodyEvent`: "Djokovic vomited several times and struggled to move" → "Djokovic vomited several times."). **Founder 2026-12-04:** rain, a roof closed or play stopped is key information too: a conditions note that says so (`NOTE_INTERRUPTION`) always reaches the sheet, marked must-tell, and a report that leaves it out is refused (`sheet.interruptionMust`). **Test:** does a report whose sheet carries "rain closed the roof" pass without a word on rain, the roof or the stoppage? It must not (Fable left it out on Shelton d. Griekspoor, US Open 2026). Other conditions notes (the crowd, the heat) stay optional. **Grand Slam reports are written by Fable 5.2** (founder 2026-12-02: fewer sources at the Slams; measured $0.16 a report against $0.10 for Opus 5.5), every other report by `REPORT_MODEL`. **Test:** `modelFor(sheet)` is `SLAM_REPORT_MODEL` exactly when the card's tour is a Grand Slam main draw (`sheet.slam`). A single point is noise, except a **highlight**: a point at a key moment (a break, a set point, a match point) told with its detail (the shot, its speed), the winner's only, at most two (`NOTE_HIGHLIGHTS_MAX`). **How he broke is always told** (founder 2026-12-02: "it's always interesting to hear how he first broke"); any other key point (a set point, a match point) only when the match gives little else to tell (`NOTE_HIGHLIGHT_IF_AT_MOST` 3 other notes). The loser's single points stay noise; "Alcaraz broke first" without a detail is not a highlight. `tools/test-news-compose.mjs` "match notes".
- **Physical** (`physicalParagraph`, founder 2026-11-15: "told, not listed"): code adds no paragraph; the facts go on the sheet and the writer tells them in ONE sentence before "All in all". A medical timeout is never proof of a problem (founder 2026-11-14): the fact says so unless he spoke about his body on court or what was seen says it about HIM. Told by where in the set it came, with the count across consecutive matches ("his second medical timeout in two matches").
- **Added by code, never by the model:** the closing line per player
  (`assemble`).
- **Test:** `tools/test-news-compose.mjs` (a real match frozen from the live site; every "refuses" check is a mutant of a
  passing text). Read-only measurement on live data: `tools/news-ticker/compose-probe.mjs`.

The sections below describe the older report (template + sentence-by-sentence voice). It is what a report falls back to
when the full report could not be written or did not pass its check.

## Founder coaching, Brisbane + Hong Kong 2026 Round of 32 review (2026-12-05) — each one is a test on a report
- **Where in the set.** Every break, every saved break point, every level stretch carries its game score (above). **Test:** no "early", "late", "soon after", "in the middle of the set" or "the Nth game" without a score from the sheet; the sheet gives "The set stayed on serve until X–Y" before the first break from the fourth game on.
- **Break points with their counts.** "saved all three (3/3)", "broken twice on 5 chances". **Test:** no "saved more break points than", "kept saving break points" or "broken twice" without the chances.
- **Serve, never a return figure.** The proof number is the winner's serve (it belongs to one player). The sheet carries no return figure at all (round 3: "we don't know if Norrie served badly or Kovacevic read it well"): he returned well only when what was seen or said says so, in words. The figure is named exactly: first serves in ≠ points won behind the first serve.
- **Second serve.** A low second-serve figure is a weakness only when he landed few first serves (under `WEAK_SECOND_IF_FIRST_IN_UNDER` 62%), said as "Something to follow for X: ...".
- **Dominance ratio.** Under 1.15 never "a clear gap" or "dominant"; from 1.4 "quite dominant", with the figure.
- **Occasion.** "The defending champion Muller beat ..."; a player at home is the local player (Hong Kong is a home country: `ISO`); a return from surgery, an injury or a long absence is context near the top (notes heading `comeback`, `NOTE_COMEBACK`; it was dropped as a body note before — Shang, back after foot surgery).
- **Next opponent.** With their tour-level record before this week from the winner's history (`pathLines` `histW`): "a player he has beaten twice in two meetings"; "never met" when the history holds none; nothing when no history is read.
- **Wording.** Name the player when the subject changes ("The start was not easy for him" is wrong); say what happened ("despite a poor second set, lost 0–6", never "lost it badly"); "was never broken"; no "Credit to him" (overused), no "the breaks went back and forth". The last paragraph is a verdict with information (a figure, the part of his game that carried him), never a retelling.
- **Notes.** A possessive is the same name ("Kecmanovic's" was refused as a name not in the transcript).
- **Press.** A preview (posted before the match started) never feeds a report.

## Founder coaching, Hong Kong 2026 Round of 16 review (2026-12-05, round 2) — each one is a test on a report
- **In game order.** The moments of a set are told in the order of the games, never a later score before an earlier one (Shang: "on serve until 4–3" then "held for 3–2"). The sheet puts "stayed on serve until" right before the first break. Every hold of the winner from 15–40 or 0–40 is told.
- **Who leads, one side only.** A score is given from the leader's side, never the same moment from both sides: when the player who held or broke is still behind, the sheet says "broke back, but Borges still led 4–3" / "held, so Michelsen still led only 3–2" with no "for 3–4" / "for 2–3" (round 3: "from 2–3 to 3–2 is too confusing").
- **Decided sets end.** A break back when the set is already decided (2+ games behind, the set lost) is marked on the sheet and never told (Rublev 4–0, Wu broke for 1–4).
- **Tiebreak sets.** A set with no break went to 6–6: "both held all the way to the tiebreak, a set dominated by the serve", then the tiebreak.
- **Best of three.** After the first set "to lead by a set", never "one set away from the match".
- **Break points only when they decided it** (a clutch performance), then with counts; otherwise left out.
- **Serve figures named exactly:** "87% of his first-serve points", "landed 65% of his first serves"; linked to the court speed when the serve decided it.
- **Close wins say it with the figure** in the last paragraph ("not the most dominant win, with a dominance ratio of 0.98").
- **Errors** when they are the story: "quite error-prone, with 37 unforced errors" (OUR READ from 30 errors, `ERRORS_RATE_MIN`). No rate: "one every 5 points" was removed in round 3.
- **Next opponent after one meeting:** where and when ("in Rome in 2023"); the sheet carries the last meeting's event and year.
- **Quotes say something about the match**; a compliment to the opponent or what it meant to play him (Wong's "Gabriel is such a great player", Collignon's "It was an honour for me to play against Grigor") is noise for the report and is left out, even when it is the only quote: those lines belong in the app's quotes section, which shows them as quote cards (founder 2026-12-05).
## Founder coaching, Brisbane 2026 Round of 16 review (2026-12-05, round 3) — each one is a test on a report
- **A close win tells its dominance ratio.** When OUR READ says the points were close (`READ_DR_EVEN`), the report must carry the figure; the check refuses it otherwise (`drMust`; Kovacevic, 0.87).
- **A retirement and its reason are key information.** A note that a player retired or withdrew (`NOTE_RETIREMENT`) is kept under its own heading whatever the body and other-player rules say, goes first on the sheet, and the check refuses a report without it (`retirementMust`; "Lehecka had to retire with an ankle issue" was dropped). The verdict of a retirement stays short and never credits the winner's serve or level as the reason.
- **The verdict names what decided it.** No break in the match: the tiebreaks decided it, not the break points (Majchrzak).
- **No invented reactions.** "Shrugged off", "bothered", "struggled" only when what was seen or said says so (Nakashima).
- **Shots with a judgement**, not "were both working".
- **Break points in brackets:** "(1/2)", "(3/3)".

- **Wording:** "The local player Wong beat ..." (never "he was playing at home in Hong Kong"); "particularly good at the net"; broken serving for the match and still winning = "mentally solid"; no "A win that says a lot", no "doing his damage".

## Founder coaching, Brisbane + Hong Kong 2026 quarter-final review (2026-12-05, round 4) — each one is a test on a report
Replaces round 3's "served very well and was never broken" opening and the 0–100 speed index.
- **"Never broken" is not news on its own:** only in one sentence with a strong serving performance ("served particularly well and was never broken"); never a bare tail to the opening. **Test:** a sentence with "never broken" and no serve word is refused.
- **The court:** the pace always in words (fast / quick / medium-pace / slow); a figure only when the court explains the match, and then the abstract speed ("an abstract court speed of 1.24"); never a speed index or "out of 100"; not in every report, varied wording. **Test:** "speed index" / "out of 100" refused; the sheet carries "Abstract court speed".
- **Head to head:** "who has beaten him 3 times, their last meeting in Chengdu in 2023", never "most recently". **Test:** "most recently" refused.
- **A retirement gives its score** ("Mmoh retired with Giron leading 6–1, 2–0"). **Test:** the last set's score must be in the report (`retiredAt`).
- **Serve figures with variety:** his average compared at most once a report, plain figures often enough ("he won 78% on his first serve and 82% behind his second"). **Test:** "average" twice is refused.
- **Like with like:** the loser's break points against the winner's, never against holds to love (Nakashima).
- **A set or match point saved at a wide score (3+ games apart) is noise.** **Test:** "saved a match point at 5–1" refused.
- **Wording:** "in the first set", never "in that set"; break points once, in words or in brackets, never both; "but finally broke"; no sentence opening with "So". **Test:** each refused.

## Founder coaching, Brisbane + Hong Kong 2026 semi-final and final review (2026-12-06, round 5) — each one is a test on a report
Replaces round 3's leader-side "still led" wording.
- **No "still led".** A break back needs no score ("Medvedev broke back straight away"); a hold under pressure while behind reads "serving behind at 3–2, Kovacevic saved a break point and held"; two similar moments in one sentence ("had to save a break point at 3–2 and again at 4–3, before Nakashima finally took the set 6–4"). **Test:** "still led" refused; the sheet never says it.
- **The opening carries key information** and no two reports open the same way: the sheet gives a semi-final winner his final number, his first final at the tournament and his first final since an event 6+ months back (`milestoneLines`). **Test:** the milestone test in `test-news-compose.mjs`.
- **Break points carry the verdict only when they were a clear gap** (OUR READ: the winner broke 2+ more times and lost serve at most once); then with his own figures ("quite clutch, saving 7 of his 8 and converting 4 of 8"), no need to compare. Similar on both sides → conclude on what was seen in the match.

## Founder coaching, Adelaide + Auckland 2026 review (2026-12-06, round 6) — the notes step kept too little
- **A whole-match judgement is the conclusion's material** ("Tabilo looked smooth throughout", "Paul handled the tall big server very well across the match"): heading `overall`, never dropped as a highlight or "one point"; the sheet tags it [the whole match: use it in the conclusion].
- **A set-long judgement is about the set** ("Borges moved well ... in the first set"), never "one point" (`NOTE_SPAN`).
- **A break told with how it happened** ("Opelka finally broke with three forehand passes") and **a failed serve-out** ("Mensik served for the match at 6–5, leaned on second serves, Baez broke back") are moments, never noise or a bare score.
- **The body:** what the commentators see (a grimace after serving) is a body event; what the player says about his own body ("very tough physically", "healthy again after injuries") is his own words (`NOTE_OWN_WORDS`) — both kept, told near the end as something to watch.
- **A number said in words** ("two hundred") matches its digits. **Test:** "coaching round 6" in `tools/test-news-compose.mjs` (each case kept; a lone point and an unsaid number still refused).

## Founder coaching, Australian Open 2026 first round (2026-12-07, round 7) — each one is a test on a report
Michael rewrote 14 R1 reports himself; six of them are the writer's models (`SYSTEM`), replacing the six older ones. Replaces round 1's "every moment carries its game score", round 2's "to lead by a set", round 3's count rule for errors, the opening rule "the score in the first sentence" (2026-11-14) and the career fallback of the average.
- **Do not narrate every break.** Only the 1–3 moments that changed the match carry a game score (a hold from 0–40, a break while serving for the set, a 7–0 tiebreak, a comeback); routine breaks are summarised; a set with no story gets one sentence. The turning point is named, in the opening when it is strong enough. **Test:** prompt only (the check cannot read which moment mattered).
- **The opening tells the story** (the occasion, the comeback, the turning point) and cannot be misread; the score need not be in the first sentence. **Test:** "in straight sets in the first round" and "in the first round to reach the round of 64" are refused; an opening with no score passes.
- **Banned formulas** (`BANNED_R7`): "to lead by a set / two sets", "was the base of it all", "quite dominant", "quite clutch", "at his best when it mattered most", "went to another tiebreak" / "so it went to"; "he needed X break points" more than once; "not perfect" when the sheet shows no weak number (`noReservation`). Endings rotate and mostly open on the verdict ("A clear win, with …"); "All in all" is one shape among eight. **Test:** each refused.
- **One stat paragraph, 2–3 numbers** (`STAT_NUMBERS_MAX` 3). The average is the player's **last 52 weeks** on the surface (15+ matches, `MIN_BASE_L52`), else on all surfaces over the last 52 weeks, else no comparison — never the career. Compared at most once ("average" or "his usual N%"). Second-serve points won only on a gap of 20+ points (`RULES` secondWon). **The loser is never compared with an average** (the builder passes him no baseline). **Test:** a second average, 4 percentages, a 14-point second-serve gap as news: each refused / absent.
- **"(!!!)"** once, right after the figure the sheet names (`exclaim`): a first serves in or first-serve points won figure `EXCLAIM_GAP` 9+ points above his last-52-week average, or `EXCLAIM_ACES` 20+ aces; never the second serve (Thompson), never the loser. **Test:** "(!!!)" with no such figure is refused; with one, it must sit right after it.
- **Unforced errors per point** (`ERRORS_PER_POINT_MIN` 0.22 = his errors ÷ all points of the match): "quite error-prone, with N unforced errors" only above it; in a long match (4+ sets of five, 3 of three) a count under it is refused (`ueQuiet`: Wawrinka 43 in 266 points). A short match keeps the count usable (Michael kept Zhang's 38 at 0.21 and Dimitrov's 38 at 0.21).
- **Conditions** ("fast court", "quick conditions") only when they add something or a player said it; the style line ("an attacking baseliner serving like this …") only when the sheet has it, not in every report. **Test:** prompt only.
- **The notes step reads press reports and press conferences** (a Grand Slam has no Tennis TV): a player's own words about tactics, the conditions or his body are notes; counts and the crowd from the reports are kept (Thompson's transcript gave 0 notes; Wawrinka's 3 of 18 and the 5,000 at Kia Arena were missed). The loser gets 3 notes when he retired or his body is the story (`NOTES_LOSER_MAX_STORY`), else 2.
- **Quotes:** the one that explains the turn of the match; cut to its relevant whole sentences, word for word; the loser's quote when it confirms what the winner did well.
- **Physical:** a winner's body issue (a `body` note, tone bad) is a short paragraph that must end "Something to follow up for the next round." (`followMust`); a loser who retired gets the facts and no follow-up line (refused); no doubt the sheet does not carry. **Test:** both refused.
- **A weak number** says against which kind of opponent it will cost him; a sentence about one player never continues with "He" for the other. **Test:** prompt only.
- **Next opponent:** in R1 the name and the record between them with varied wording ("a player he leads 5–1 in their meetings"); from R2 on his week in round order (`pathLines`: the matches he had won before this one ended, never a score).
- **From our own records** (`recordLines`, career-history rows dated before the match): a player with fewer than `TOUR_MATCHES_FEW` 50 tour-level main-draw matches gets the count (Spizzirri 16, Walton 48); a winner whose record at this Grand Slam is `SLAM_RECORD_GAP` 8+ points below his record at the other three (8+ matches here, 12+ there) gets one line (Ruud 57% in Melbourne against 66%). **Test:** `tools/test-news-compose.mjs` "coaching round 7" (each rule a mutant; six code mutants measured red).
- **A past event's averages come from before it:** `compose-probe.mjs --ratings <file>` replaces the published averages (which read later matches) with a file built from the TML match files of the 52 weeks before the event.

## Founder coaching round 8b, his 16 second-round models (2026-12-07) — each one is a test on a report
Source: his "Round 8 training" brief (Parts A–F; kept outside the repo). Replaces where they differ: round 8's "(!!!)" first-serve line, round 8's 25-match experience line, the 14 Nov comma rule (his models keep the comma: 22 before "but", 32 before "and") and the "no I / me / my" rule. `tools/test-news-compose.mjs` "coaching round 8b" (six code mutants measured red).
- **The writer is Opus 5.5 for every report, Grand Slams included** (founder 2026-12-07: "the quality doesn't really change much"; `SLAM_REPORT_MODEL`).
- **The models are his 16 second-round reports** (Part E), as he wrote them, without their stats lines; the round 7 models are gone. Length follows them: 160–230 words, LONG up to about 260.
- **The method (Part A) leads the instructions:** the story in one opening sentence; only the 2–3 moments that prove it; an opinion paragraph (why he won) proved by 2–3 numbers, a quote and the link with his earlier round; what it means for the week; the next opponent with his latest result and an angle. **Test:** a report with no opinion of its own is refused (`OPINION_RE`: "For me", "What I liked", "What made the difference", "The big improvement", "A good reaction" …; his Part E all pass). "We" / "our" stay refused.
- **The next opponent's week ends with the same round as this match (B1).** It runs up to his NEXT match: a card with no start time read as "99:99", so his same-day second-round win was never "before" (all 16 second-round reports gave his first-round result). The sheet adds his latest match from our box score (how he won, dominance ratio, break points faced and saved, first serves in, first-serve points won, aces from 15) as the angle (A3). **Test:** Marozsan's next opponent reads "beat Halys … (R2)", never only De Jong.
- **The winner's earlier rounds this week are on the sheet (A2),** same facts, plus the contrast with this match when a figure moved (first serves in or first-serve points won by 10+ points, break points faced by 5+, or no break point faced in either). **Test:** "break points faced: 0 in R1, 12 here".
- **Form verdict only after two clean wins in a row (C7):** straight sets and a dominance ratio of 1.50+ in both (`FORM VERDICT ALLOWED`), or for the next opponent his last two (`FORM:`). **Test:** "looks in really good shape" / "difficult to beat this week" with neither on the sheet is refused.
- **"(!!!)"** only for a dominance ratio of 4.00+ or 40+ aces (once or twice a Grand Slam); a first serve 15 points above his level is "far above his usual level".
- **Experience (B8):** tour-level matches only under 10 (Fery's 6 yes, Tirante's 24 no); at a Grand Slam otherwise the Slam main-draw count under 5. **Slam record (B10)** only for a top-20 winner. **Momentum (B9):** a title or semi-final earlier this season, or a 5+ match winning streak, from his own rows (`momentumLine`).
- **Errors per point (B7):** in a match of 4+ sets, a count of 50+ also comes as a rate ("around 0.25 unforced errors per point"). Holds to love are no longer on the sheet.
- **The head to head from the winner's side (B2):** "who has lost all 4 of their meetings" is refused.
- **The next opponent is never bare:** "Up next: X." / "X is next." is refused.
- **Refused as nonsense or filler:** "not the easiest performance / scoreline", "A hard-earned win this was not", "on a day when he had to lose a set before …", "after losing the first set … came back from a set down", "finished the match on X's serve", "the difference (or gap) between the two players was clear", "were less good"; banned: "Credit to him", "lost it badly", "back and forth".
- **His own phrases are rationed too** (once per 10 reports, never two in a row): "needed X break points but finally broke", "Now, the next one is a real test", "got better with every set", "looks more and more comfortable", "will be difficult to beat this week", "the trend inside the match is positive", "not his best day on serve", "is into the round of 32".
- **Data checked (B3, B5):** Baez's 64% average on hard is right (63.5%, 25 matches in the 52 weeks before the event). Averages come only from the last 52 weeks (round 7).

## Founder coaching, Australian Open 2026 first round, review of the round 7 rewrites (2026-12-07, round 8) — each one is a test on a report
Replaces round 7's "(!!!)" thresholds (9 points / 20 aces) and its 50-match experience line, and round 6's "own words about the body … as something to watch". `tools/test-news-compose.mjs` "coaching round 8" (seven code mutants measured red).
- **Head to head = the site's one join.** `pathLines` reads the record from `H2HCore.joinMeetings` over both players' histories (the builder's `meetingsOf`); without it, by player key only — never a surname. Zverev's history had counted Gilles Muller's 2017 and 2018 matches as meetings with Alexandre Muller, so the two reports of one pair disagreed (2–1 is right). **Test:** a row naming the surname with no key is no meeting; the join decides when given.
- **Data checked at the source:** Djokovic's 5 points lost on serve is right (52 of 57; the point log agrees: 13 service games). The three 39s: Quinn and Kopriva are real; Vacherot's held 17 Davis Cup rubbers, so the count is now tour-level main-draw matches **without team events**. The experience line starts under `TOUR_MATCHES_FEW` 25; a player with more but under `SLAM_MATCHES_FEW` 5 Grand Slam main-draw matches gets that line instead, tied to the verdict.
- **A stat referred to carries its number** ("watch the double faults" with no figure is refused). Aces from `ACES_TELL_MIN` 15, double faults from `DF_TELL_MIN` 10 (sheet `WEAK_DF_MIN` and `NOTABLE` follow); "no double faults" is never news.
- **"Something to follow up" only for a real concern** (`bodyConcern`: pain, cramps, a medical timeout, a physio, an injury, treatment; "felt good", "did not cramp", "physical and mental" are not). Refused with no concern on the sheet.
- **"Clean"** only with a dominance ratio of 1.80+, at most `CLEAN_UE_MAX` 20 unforced errors and `CLEAN_BP_FACED_MAX` 3 break points faced (`cleanOk`). **Serve praise** ("served very well", "very hard to beat", "his serve made the difference") only when the first-serve points won reach 78% or the aces 15, with at most 8 break points faced (`serveGood`). **"Clutch" / a report built on break points** only when the match was close (dominance ratio under 1.4, `clutchOk`): Halys at 2.07 won by playing better. A long match won at 1.4+ says it ("despite the five sets ...").
- **"(!!!)"** only for something exceptional across a Slam: 40+ aces, or a first-serve figure 15+ points above his average (`EXCLAIM_*`). Otherwise refused.
- **Phrase quotas** (`QUOTAS`, `QUOTA_WINDOW` 10): the key-moment label, "when his first serve went in, he was very hard to beat", "from there the match turned", "not the easiest …" (only after a match that pushed him), the style line, "needed N sets to get past", "is into the second round". A phrase used in any of the last 9 reports of the event (round-8 reports, in match order; `composed.rules` 8) is refused and the writer is told which are taken; `quotaReport(texts)` counts them over a batch and lists every breach.
- **Banned:** "X knows:" before a quote; the Grand Slam record in the opening or as "despite his weaker record"; "quite error-prone / dominant / clutch"; "needed three sets" for a straight-sets win; sentences that do not make sense ("with no break in the tiebreak", "came back from one set all", "gave X the first set", "what the night meant to him").
- **No scoreboard:** at most `MOMENT_SCORES_MAX` 6 game scores beyond the set and tiebreak scores, five sets included; two sets told in detail = two paragraphs. **One stat paragraph:** at most `STAT_PARA_MAX` 3 numbers in any paragraph (percentages, aces, double faults, winners, errors, holds to love; the dominance ratio not counted).
- **The winner is the subject of the stats;** a past injury of the loser never reaches the sheet. **A quote stands alone:** one that answers an unseen question ("you're right", "as you said") is refused. **No forced links** between two facts; **commas:** the 14 Nov rule stands (his corrected texts' commas were added in editing; the models carry none).

## Match reports — the template is the facts; the wording is Michael's voice, checked sentence by sentence (founder 2026-11-12)
- **The template report stays the source of truth** (`reportText`: one sentence per stored fact group). A model rewrites
  the sentences one for one in the founder's voice (`humanise.mjs`, pipeline only, key from Actions secrets); this
  replaces "template fill only, no model wording". Voice guide: Michael's PDF (never committed, never published).
- **Every rewritten sentence is checked against the template sentence it replaces** (`checkSentence`, a whitelist):
  every number, score, ordinal and "X of Y" is in that sentence with the same word after it, scores in the same order;
  only that sentence's players, in the same order; "He" only for the one player the sentence is about; every other word
  is the template sentence's own, a player's name, or `VOCAB` (neutral connecting words: no judgement, quantity or stat
  verb). So no "looked", "felt", rating or opinion can pass. **A sentence that fails keeps the template wording** (the
  card name as the surname). **Test:** `tools/test-news-ticker-live.mjs` "voice"
  (17 bad rewrites each refused for its reason; one failing sentence falls back alone).
- **Done once per report.** The item stores `templateText` + `voice {version, model, passed, total, failures}`; a later
  run reuses the stored rewrite while the template is unchanged. No key or a failed call = the template text, retried
  next run. `news-ticker-run.json` `voice` gives reports fully in voice X of Y and sentences passed.
- **Only what matters is printed (founder 2026-11-12).** The duration is always stored but printed only for a
  straight-sets win inside 60 minutes ("in just 58 minutes") or a match of 180+. "Broken when serving for the first
  set" names the set. A run of games is printed only with its turning point — from behind in the set ("from 3-5 down in
  the first set"), straight after being broken, the last 5+ games of the match — or at 7+. **Test:** "report: only what
  matters is printed".
- **What stood out, against the player's own baseline** (`standouts.mjs`; baseline = `surface-ratings.json`, his last 52
  weeks on the surface, else his career there, else last 52 on all surfaces, each from 30 matches; none = no
  comparison). A serve / return rate is news at 8 points from the baseline (10 on second serve / second-serve return),
  on enough points; counts are news by themselves (10+ aces, 5+ double faults, 30+ winners or errors, break points
  none faced / all or none saved from 3 / 8+ faced, 10 or fewer points lost on serve from 30+). Related figures share
  one sentence (serve, return, pressure, rally; at most 3 in the serve sentence); the baseline is named once per
  player, then "his usual N%". With nothing standing out the old stat line prints. The thresholds are the builder's
  defaults: the founder ruled "not tighter" (2026-11-12).
- **The loser gets one sentence: what went wrong** — at most his two worst numbers, nothing neutral or good; nothing
  bad enough = no sentence. **Test:** "standouts".
- **Opinion words are allowed (founder 2026-11-12), tied to a number:** each standout sentence carries a tone (good /
  bad / none) set by the code; a good-tone sentence may use strong, solid, clean, sharp, well, better, particularly
  (clutch only on break points); a bad-tone one shaky, poor, weak, error-prone, low, worse, struggled ("not clutch" on
  break points); no tone = no judgement word. **Test:** "voice: an opinion word passes only…".
- **Surnames only, also at first mention** (founder 2026-11-13; replaces "full name at first mention"): "Fritz beat
  Norrie", never "Taylor Fritz" or "T. Fritz" (`surnameOf`: "A. De Minaur" → "De Minaur", "J-L. Struff" → "Struff").
  A first name in a rewrite is not in the facts and fails the check; a report the voice step did not reach prints the
  template with surnames. **Test:** `tools/test-news-ticker-live.mjs` "voice" (a first-name rewrite refused).
- **A report is paragraphs** (blank line between): the match, what was seen, the physical paragraph, then one closing
  line per player. **Nothing in it names a source** (no "the card", "the commentators") and **nothing is from after
  the match**. Simple words, no idioms, never "I" or "we".
- **Closing line per player, winner first** (founder 2026-11-13): `Fritz: performance rating 8.8 | W: 31 / UE: 17 |
  DR: 1.40`. The rating is the broadcast card's; winners, unforced errors and the dominance ratio (return points won %
  ÷ (100 − service points won %)) are OURS (api-tennis). A missing part is left out; nothing to print = no line
  (`ratingLines`). **Test:** `tools/test-match-cards.mjs` "closing line per player".
- Every number is a stored field or a count of stored rows; a clause with nothing behind it is not written.
  **Test:** no box score and no point log → the first sentence alone; a null is never printed as 0.
- **Break points:** the box score's count, else the point-by-point count. "faced no break points" prints only from a
  usable point log that shows zero. **Test:** a walkover gets no report; a missing or empty log prints no break-point
  clause for a blank box score (`test-news-ticker-live.mjs` "a walkover gets a status item and NO report", "a missing
  or empty point log never prints").
- Point-by-point fact definitions are in `tools/news-ticker/pbp-facts.mjs` (header). **Longest run prints at 4 or more**
  (founder 2026-11-11), never when tied.
- Head-to-head reads "for the Nth time in M meetings" from the one H2H list (`h2h-core.js`); main draw only.

## Times
- **Timestamp = the observed match end; where none was observed, the scheduled start, labelled `scheduled`.**
- **Duration prints only when both ends were observed** by the live poller: start = `play_seen_at` with the live flag
  on an earlier tick; end = `live_match_end.decided_seen_at` with `last_undecided_seen_at` at most 120 s before it.
  Never estimated. **Test:** a match first seen already decided, or a gap around the end, has no duration.
- A run whose time read fails keeps the times an item already holds.

## Quotes
- **A quote is verbatim from its source or it is not published.** The check runs on the original-language text of the
  fetched page; a failing item is dropped and counted, never repaired.
- **Outlet ruling (Michael, 11 Nov 2026, risk accepted):** the collector may read any outlet page served publicly to a
  plain request, whatever its robots.txt or terms say. `data/news-outlets.json` keeps each outlet's clause and records
  "allowed by Michael's ruling, 11 Nov 2026". Limits, each a test in `test-news-ticker-live.mjs`:
  - **No bypassing a technical block:** 401 / 403 / 429, a CAPTCHA or bot-check page, a login or a paywall keeps the
    page out. One honest user agent; no proxy, no browser disguise, no headless browser.
  - **Only the quoted words, the speaker and the labelling context are kept.** Article text is never stored or
    published. Every item carries the outlet name and the article link.
  - **Polite rate:** one section request per outlet per run (every 30 minutes); an article page is fetched once
    (`news-quotes/fetched.json`), at most 6 new articles per outlet per run.
  - **Off switch:** `"enabled": false` on a registry entry stops collection and hides that outlet's items on the next
    run (the one case an item leaves the feed).
  - **ATP is allowed (founder 2026-11-12: "we can use them now, we have an agreement" — it covers both ATP's website
    articles and ATP video / press conferences).** This replaces "ATP stays on the permission route; YouTube audio and
    the Tennis TV stream stay out". Still in force: no bypassing a technical block (atptour.com answered 403 to a plain
    request; founder 2026-11-12: "we do work around technical blocks, find a solution" — so ATP, and only ATP, is read
    by `tools/news-ticker/atp-reader.mjs` through a normal (visible, never headless) Chrome window — since 2026-11-19 on the cloud quote job under Xvfb (`news-quotes.yml` step "Read ATP news", founder: "find a solution" so the Mac need not be on; measured: curl 403, the visible Chrome 200 and 6 articles read), no longer the Mac; registry
    status `browser`. It stores quoted words checked word for word on the page in `news-quotes/inbox-atp.json`, never
    article text; the collector takes those rows as checked, from atptour.com only. **Test:** "ATP reader"). Every other
    blocked outlet stays out. No login is ever entered,
    and a quote is word for word or not published (a transcription route needs the founder's ruling first).
    tennisformterminal.com stays out of every job: nothing is fetched by code or copied from it, and examples the founder
    pastes are read for format only. **Exception (founder 2026-12-09):** a one-off look in his own signed-in account, by
    hand, to compare products (ATP only); findings are written in our own words in his "How News works on Stennisfy"
    doc and no TennisForm text is stored anywhere. **Test:** no file in the repo, the feed or a writer prompt holds
    TennisForm text, and no job requests the site.
  - `tools/news-ticker/probe-outlets.mjs --write` re-reads every section and sets `allowed` / `blocked` (technical).
- Read for a tournament: its tournament site, the host country's outlets, the home countries' of the players in the
  draw, and the international group.
- **Speaker = exactly one player of that tournament's field, named directly at a said-word outside the quotation.** A
  capitalised word before the surname must start with the player's initial ("siger Aneke Rune" is not H. Rune); a
  possessive or "the coach of Rune" is nobody; two players at said-words is nobody; a language with no said-word list
  yields nothing. A quote that names nobody is skipped.
- Non-English quotes are translated in the pipeline only (key in Actions secrets), original kept, `translated: true`.
  Checks: same sentence count, every name and number present in the original. If the same quote exists in English, the
  English one is published only. Second-hand renderings (a Swedish print of English speech) are published, marked
  translated. The same quote from two outlets is one item (`alsoReportedBy`).
- ATP report text is published on Michael's word that ATP's written permission is being obtained (2026-11-11).
- No X API (founder 2026-11-11); X commentary will be manual in a later task.

## Tour-wide quotes: press interviews and injuries (founder 2026-11-12)
- **The collector reads every allowed outlet on every run, for every ranked ATP player** (this week's top 200,
  `player-index.json`, plus every player on a tournament board), tournament week or not. One pass; one section request
  per outlet per run as before. **Test:** an article that names no tournament still yields its quote (control: the
  tournament reader drops it) — `tools/test-news-ticker-live.mjs` "tour-wide".
- **Routing.** A quote goes to a tournament's file when its speaker is in that field AND the article names the event
  (published inside the edition); else to `news-quotes/tour-<season>.json` → `news-ticker/tour-<season>.json` ("ATP
  Tour") when the speaker is ranked and the article is at most 3 days old; else nowhere. Every quote rule above
  (verbatim on the original text, exactly one speaker, translation checks, one item per quote) applies unchanged.
- **Tags** (`quoteCategory`): a quote whose English or original text names an injury → `Injuries`; one tied to a finished
  match → `Quotes`; any other → `Interviews`. **Test:** "back" alone is not an injury; the original-language text counts.
- **A standings name becomes "I. Surname" on its last word** (a particle kept: "A. De Minaur"). A double surname the
  press writes in full is missed, never misattributed. A player on a board is matched on his card's name.
- **A quote the model could not translate is retried:** its article is read again on a later run, at most `RETRY_MAX`
  (6) times — the one exception to "an article page is fetched once". **Test:** "polite rate" (the re-read, once per failure).
- **Not built (founder 2026-11-12):** ASAP Sports transcripts are dropped. Instagram goes through Meta's official API
  only (Business Discovery), never the site.

## On the News page (founder 2026-11-12: "it needs to be there in news")
- Every ticker item shows on the News page with the articles: rules in `news.md` "Ticker items".

## Instagram (founder 2026-12-09: "Instagram only through Meta's official API")
- **Handles by identity:** `news-quotes/instagram-handles.json` (`tools/news-ticker/instagram-handles.mjs`, weekly in
  `news-quotes.yml`): Wikidata's Instagram username (P2003) on the item with the player's ATP id (P536), joined to our key
  through `player-atp-aliases.json`, never by name. Two handles on one player, or one handle on two players → dropped.
  Measured 9 Dec: 146 of 182 players with an ATP id.
- **The ATP's own player record wins** (founder 2026-12-09: "get the ATP IDs for the missing top 200"):
  `news-quotes/instagram-atp.json`, read in a real browser from atptour.com's player record (`SocialLinks` IG; the site
  refuses scripts; refresh with `tools/news-ticker/atp-instagram.browser.js`). A key meets its ATP id through
  `player-atp-aliases.json`, else a Wikidata item with the same surname, country and a birth year that fits the
  api-tennis age, else the ATP player search with the same checks — exactly one record, never a name alone. Each row
  keeps the record's birth date and nationality. Where the ATP lists no account, a Wikidata handle may stand
  (`source`). The two disagreed on 2 of 141 (Ymer, Svajda): the ATP's link is used. Measured 9 Dec: 209 players, 177 of
  the top 200, then 5 more the founder approved on proof (Samuel, Dietrich, Sakellaridis, Gentzsch, Brunold; source "founder-approved (proof: …)"): 182 of the top 200. Any other found later needs a proof and the founder's yes.
  **Removed by the founder** (`removed` in the same file, never followed whatever source names them): Monfils, Bautista
  Agut, Lestienne, Schwartzman, Kukushkin, Gombos, Goffin, Eubanks, Evans, Huesler — retired (2026-12-09). 204 followed.
  **Test:** `tools/test-news-instagram.mjs` "the ATP record wins".
- **Reading = Meta's Instagram Graph API only** (Business Discovery through our own professional account; secrets
  `IG_ACCESS_TOKEN`, `IG_USER_ID`). No scraping, no other route. Without the secrets the reader says SKIP and writes
  nothing. At most 60 accounts a run (Meta: ~200 calls an hour), longest-unread first; a personal account the API cannot
  read is asked again after a week; an expired token fails the step with "renew IG_ACCESS_TOKEN". Posts (caption,
  time, permalink) kept 30 days in `news-quotes/instagram.json`. Measured 9 Dec: 58 of 60 accounts read, 104 posts in
  25 days, about 1 in 6 about his tennis.
- **What goes on News** (founder 2026-12-09, `tools/news-ticker/instagram-items.mjs`): only a post where he says something
  about his tennis — an injury or his health, his schedule, a comeback or a break, a coach / team / racquet change, a real
  reaction to a result or his season, a ranking milestone. Never: holidays, travel, food, family, fashion, sponsor posts,
  exhibitions (World Team Tennis …), no words, a bare result ("We did it! 🏆"). A paid tag (#ad, #reklám …) does NOT
  block a post that states an injury or a schedule (Fucsovics, 2 Dec). A word filter drops the obvious no's; one model
  call per remaining new post (at most 40 a run, a failed call asked again) decides and gives the English; unclear = off;
  a rendering with a number the caption lacks, or out of proportion, is not shown. On News: "<name> on Instagram", his
  words, "View the post on Instagram" (an instagram.com link only; never the photo or video); an injury post is under
  Withdrawals & Injuries and is a sign in his injury watch ("wrote on Instagram: …"), the rest Tour News.
  **Test:** `tools/test-news-instagram.mjs`, `test-ten409-news.mjs` "Instagram".

## Facts from articles (founder 2026-12-09: "a surgery, a coach change, a schedule change, written as one checked line")
- The article readers that already find withdrawal reasons (`outlet-reader.mjs`: the allowed outlets and atptour.com) also
  run `factsFromParagraphs` (`tools/news-ticker/article-facts.mjs`) → `news-quotes/article-facts.json` → items
  `artfact-<player>-<fact>` in `news-ticker/article-facts-<season>.json`. A row needs ONE sentence that states the fact
  plainly about ONE of our players named before the verb: "had / will have surgery on his right knee", "split with his
  coach X", "has a new coach, X", "will start his season at X", "will miss X". Never kept: a quote, speculation (could,
  might, reportedly, plans to, set to, not …), history (a year other than the article's, "last year", "ago"), two
  subjects, a subject we cannot name. The item is our own line ("Ruud had surgery on his right knee."), dated by the
  first article that stated it, with that article as its source; surgery → Withdrawals & Injuries, the rest → Tour News.
  **Test:** `tools/test-news-article-facts.mjs`.

## Live injury signs (founder 2026-12-09: "medical timeouts and retirements on News within about a minute")
- While News is open the page calls `public.news_live_injuries()` (`tools/news-live.sql`, publishable key, read-only)
  every 60 s (`NEWS_LIVE_MS`): the named medical timeouts of the last 36 h (the MTO archive rows `mto_export()` publishes,
  no source column) and the ATP singles matches that ended "Retired" in the last 6 h (live_pbp's final summary). They
  become items with the data run's own ids and words: `mto-day-<day>` ("Medical timeouts on 9 Dec: Gojo, 2–5 in set 1;
  …") and `status-ret-<match>` ("Sinner retired against Alcaraz at 6-4, 2-1 in the main draw round of 16."); a
  retirement with no named winner is not told. The data run's own item wins once it lands, except today's timeouts,
  where the live item wins while it names more calls. The injury watch still follows the data run. Installed by
  `entrylists.yml` mode `install`. **Test:** `test-ten409-news.mjs` "Live injury signs" (the page's words = `mtoDayItems`
  on the real 11 Nov sample; mutations: other words, a live item over the data run's).

## Withdrawals (founder 2026-12-07: "we need fast info about the withdrawals")
- **@EntryLists is read every 15 minutes by the database scheduler** (founder 2026-12-09): GitHub's own schedule ran
  `entrylists.yml` twice on 8 Dec, so a withdrawal reached News 6–11 h late. pg_cron job `news-entrylists`
  (`3-59/15 * * * *`) calls `news_bot.dispatch_entrylists()` (`tools/news-entrylists-pinger.sql`, the Vault token
  `gh_postmatch_dispatch_pat`), which dispatches the workflow; installed by `entrylists.yml` mode `install`, read back by
  mode `report`, removed by `rollback`. The GitHub schedule stays as a fallback. **Test:**
  `tools/test-news-entrylists-pinger-sql.py` (one POST per call, no token = nothing sent, the file schedules nothing).
- **Dropping off an entry list is not a withdrawal** (founder 2026-12-07) and is never read as one.
- **Two sources, one item per player per event** (`tools/news-ticker/withdrawals.mjs`, run in the ticker build →
  `news-ticker/withdrawals-<season>.json`, category Withdrawals → "Withdrawals & Injuries" on the News page):
  1. **The official ATP draw sheet's Withdrawals block** (`draws.json` + `draws-archive.json`, tools/draws): every player
     who withdrew after the entry deadline, with the reason ("A. Bublik (knee)"). Marked `official`.
  2. **@EntryLists on X** (`tools/news-ticker/entry-lists-x.mjs`, `.github/workflows/entrylists.yml`, every 15 minutes,
     `X_BEARER_TOKEN`): fast, unofficial, no reason ("Basel update: OUT: Bublik IN: Lucky Loser"). Reads ONLY posts newer
     than the last one seen (`news-quotes/entrylists-state.json`); an empty poll writes and commits nothing. Measured
     7 Dec 2026: 60 posts from 22 Apr to 9 Nov 2026 (about $0.05 a month at $0.005 a post). Raw posts are kept in
     `news-quotes/entrylists.json` (400 days).
- **The reason only from a source that gives it**; none = "No reason given." **Test:** posts alone never carry a reason.
- **Reasons from ATP articles and the press** (founder 2026-12-08). The readers that already open every relevant article
  (`atp-reader.mjs`, atptour.com in a real Chrome; `collect-quotes.mjs`, the allowed outlets; both through `readOutlet`)
  keep a reason only when ONE sentence says one of our players withdrew / pulled out AND names a medical or personal
  reason after the verb ("withdrew … with a left knee injury", "due to illness", "citing an abdominal strain", "for
  personal reasons"), with exactly one of our players in that sentence; doubles, "could / may withdraw", "considering"
  and a reason in another sentence are never read. Stored: the reason phrase as the article words it, the player key,
  the URL and the publication time (`news-quotes/withdrawal-reasons.json`, 400 days), never article text. Joined to a
  withdrawal item by player key and time (within 10 days); when he has two withdrawals in that window, only an article
  naming the event counts. **The draw sheet's own reason always wins**; the press fills "No reason given" only, worded
  "Reason reported: illness." (`reasonBasis` "reported in the press"; no outlet is named on the page). A withdrawal no
  sheet or post holds is not created from an article. **Test:** `tools/test-news-withdrawals.mjs` (reasons).
- **Doubles, from the official doubles sheet only** (founder 2026-12-09: "it shouldn't come from the api-tennis feed"):
  the draw job also reads each event's `mdd.pdf` (best-effort, never failing the singles run) and keeps its two notes
  blocks — Withdrawals and Retirements/W.O. — as pairs with the sheet's reason (`draws.json` `doubles`). News: "Melo and
  Zverev withdrew from the Rolex Paris Masters doubles. Reason given: neck (for one of the two)."; "()" = "No reason
  given." The sheet does not say which of the two the reason belongs to, so neither player's injury watch or Returning
  headline treats it as HIS injury (his sign reads "withdrew from the doubles with Melo (neck, for one of the two)").
  Measured on the 2026 sheets: Paris 6 withdrawals + 3 retirements / walkovers, Basel and Vienna none. **Test:**
  `tools/test-draws.py` (the parser), `tools/test-news-withdrawals.mjs` "doubles".
- **Time = the first sighting** (the post, else the sheet version that first listed him); a stored earlier time is kept.
- **A replacement** ("Kovacevic takes his place as a lucky loser") only when one post pairs exactly one player out with
  exactly one named player in.
- **Names by identity:** the surname's words (a scrambled api-tennis name still matches), the initials when given, and
  between namesakes the one ranked in the top 200 (`RANK_TIE`); still two = unresolved, never a guess. The text names him
  by surname; brothers keep their source's initials ("F. Cerundolo", "JM Cerundolo").
- **Not read:** @Tennisform (TennisForm's own account; founder ruling, no TennisForm text).
- **Owner 2026-12-13: the Overview card below is not drawn for now** ("not needed for now"; the code stays).
- **On the tournament page** (Overview, a "Withdrawals" card under Conditions / What players say; no design drawn, the
  quotes card's tokens — DESIGN GAP): this event's latest edition on record (`city` or event name), newest first, each
  with the reason or "No reason given", the date and the replacement. Loading = no figure; none on record = a dash.
- **The medical timeouts of the day** (founder 2026-12-07; `tools/news-ticker/mto-day.mjs` → `news-ticker/mto-<season>.json`,
  category Injuries): one item per UTC day with a named call, every call in call order: who took it and the score in
  the set at the call, from his side, nothing else (founder 2026-12-07: "much more simple"): "Medical timeouts on 11 Nov:
  Gojo, 2–5 in set 1; Ruud, 5–6 in set 1; Ruud, 0–0 in set 2." Names from the board / draw-store card when it is held,
  else the archive's full name (last word, with its particle). A call nobody was named for is not told. The MTO source is never named.
- **Test:** `tools/test-news-withdrawals.mjs` (withdrawals, press reasons, the Overview card, the MTO day).

## The tournament week and the injury tracker (founder 2026-12-09, after the TennisForm comparison)
Built in the ticker build (`tools/news-ticker/week-items.mjs`, `tools/news-ticker/injury-tracker.mjs`). Population for
the week: the edition's finished ATP main-draw singles matches with the full api-tennis box score (the report rule), no
retirement, no walkover — the board first, then the draw store's frozen copies. Every threshold below is ours, not ruled.
- **Conditions, one item a day per edition** (`conditions-<key>-<day>`, from `CONDITIONS_MIN_MATCHES` 6 matches, over the
  matches up to that day): service games held, first-serve points won, aces a match and sets to a tiebreak, each beside
  the event's earlier editions and the ATP indoor / outdoor hard tour (`how-it-plays.json`); with no how-it-plays row
  (a Slam, clay, grass) the earlier editions' hold rate comes from `event-hold.json`, and only when that archive ends
  before this edition began. A verdict ("Holding serve has been easier than in earlier editions.") only at 3+ points on
  the printed figures. No player: the page shows the event as its head. **Test:** `tools/test-news-week.mjs`.
- **Facts of the week: about holding serve, a player against THIS field, never his own average** (founder 2026-12-09:
  "more about players in the tournament compared to them" and "more about holding and not really returning", the
  TennisForm way), from `FACTS_MIN_MATCHES` 8 matches: not yet broken (15+ service games, "the only player in the field
  not yet broken" / "one of two"), the aces leader (20+, 1.4 times the next), and **the holds table** (`holds-<key>-<day>`):
  every player still in the draw with his service games held / played, best first, beside the field's rate — from 8
  players left down to 2; at a round-robin Finals the whole field during the groups, then the knockout players still in.
  No table when one of those players has a match whose box score we lack (a short count is never shown as a full one).
  No returning fact. Other facts: one item per player per fact per edition (`fact-<key>-<season>-<kind>-<player>`),
  revised as the week runs. **Test:** `tools/test-news-week.mjs`.
- **The Conditions place line** (founder 2026-12-09, "Conditions extras: yes"): the venue from the card — indoors /
  outdoors (`venue.indoor`, else `weather-index.json`) and the court-conditions altitude (`courtSpeed.altitude`) — and,
  outdoors, that day's high and strongest wind from our own Open-Meteo files (`weather/<venue>.json`, else its archive),
  marked "(forecast)". Unknown = left out, never filled. Ball brand and court supplier: not built (no sourced table yet).
- **Review of 9 Dec (local replay of Stockholm, the ATP Finals, Brisbane and the real injury watch):** "not yet broken"
  is told only of a player still in the draw (one who lost unbroken is out); an injury watch counts his injury quotes of
  one week (`QUOTE_WEEK_DAYS` 7) as one sign ("spoke about it on 3 days (12–17 Nov), first about …") and his timeouts in
  one match as one sign ("two medical timeouts against Shevchenko (5–6 in set 1, 0–0 in set 2)"); talk alone within a
  week never makes an injury watch. Brisbane and Adelaide courts are confirmed GreenSet for 2026 (Tennis Australia orders
  of play). **Test:** `tools/test-news-week.mjs`.
- **Instagram token reminder:** each reader run checks the token (`debug_token`); from 14 days before its end, or when it
  is invalid, one Telegram a day to the pipeline chat ("expires on … renew IG_ACCESS_TOKEN"), also a `::warning::`.
  **Test:** `tools/test-news-instagram.mjs` "token reminder".
- **Ball and court on Conditions** (founder 2026-12-09): `tools/news-ticker/event-equipment.json`, one row per event with
  the match ball and the court brand, each with its source URL and the edition year an official source confirms (the
  tournament, Tennis Australia, the ATP / WTA notes or the maker). Printed after the place line only for that year (" Dunlop
  Australian Open balls, GreenSet courts."); an older year is never carried forward (Brisbane / Adelaide court: confirmed
  for 2020 only, so not told for 2026); an event with no source (Hong Kong) prints nothing. **Test:**
  `tools/test-news-week.mjs` "ball and court".
- **Returning names what he comes back from** (founder 2026-12-09: "like coming back from a back injury"): "Back from a
  low back injury after 11 weeks: …" only from a reason a source gave for HIM in his time away (a withdrawal or a
  walkover with a body part → "a … injury", an illness → "from illness"); fatigue, personal reasons or a doubles pair's
  note are never called his injury. **Test:** `tools/test-news-week.mjs` "Returning headline".
- **Back on the ATP Tour** (`tourback-<player>-<match>`, founder 2026-12-09: "a very long time he didn't play an ATP
  match, like more than 6 months … just mention it"; "do 9 months if they played Challenger etc, 6 months for players
  who didn't play at all or very little"): his first ATP main-draw match after `TOUR_GAP_DAYS_PLAYING` 274 calendar days
  without one when he played more than `LITTLE_MATCHES` 5 lower-level matches meanwhile, after `TOUR_GAP_DAYS` 183 when he
  played 5 or fewer (qualifying, Challenger and ITF are not the tour), told with
  those matches and their W–L ("Back on the ATP Tour after 9 months: Mmoh plays his first tour-level match since Houston
  on 1 Apr 2025, … Since then he has played 19 matches at Challenger, ITF or qualifying level (10–9)."), never as an
  injury. When he was also away from every match, the Returning item says both, once ("It is also his first tour-level
  match since …"). Spans read in weeks up to 25, then months. Measured on the 2026 events: Sweeny, Mmoh, Vavassori,
  Maestrelli, Gea, Kubler, Borg. **Test:** `tools/test-news-week.mjs` "6+ months off the ATP Tour".
- **Returning** (`return-<player>-<match>`, category Returning, founder 2026-12-09): a player's first match after
  `RETURN_MIN_DAYS` 42 days of the season without a played match (career history, any level; a walkover or an
  unconfirmed row is not played), as soon as the match is on the board. The off-season (24 Nov – 31 Dec) is not counted
  as time away (without it 48 of 58 Brisbane / Hong Kong 2026 matches flagged a player; with it 6). It ends with the last
  injury sign we hold from his time away; with none it says nothing about injury (founder 2026-12-10: never "No injury
  on file" — an injury we have not heard of is not no injury). **Test:** `tools/test-news-week.mjs`.
- **Injury watch** (`injury-<player>-<first day>` in `news-ticker/injuries-<season>.json`, category Injuries): every sign
  we hold for a player — a medical timeout (call and score, never a body part), a withdrawal (reason or "no reason
  given"), a walkover given (dropped when the draw sheet lists the withdrawal), a retirement, an injury quote whose label
  names a body word and no other player (several in one day = one sign) — in time order; signs no more than
  `INJURY_GAP_DAYS` 45 days apart are one story, a story of 2+ signs is one item, dated by its latest sign. Shown as a
  headline over one line per sign. Not yet on the Player Profile or the match card (no design drawn). **Test:**
  `tools/test-news-week.mjs` (tracker), `test-ten409-news.mjs` "Week items".

## Alerts — pipeline Telegram chat
- A day with finished ATP matches and 0 reports (one message per day).
- The quote job failing; no new quote for 24 hours while a tournament is on (one message per 24 hours).
- A model call failing on credit or key, on the first failure of a streak.

## Tennis TV on-court interviews (founder 2026-11-12)
- **Source:** Tennis TV's on-court interview clips, under the founder's agreement with ATP. `interviews-worker/` (a Fly machine, no Mac) signs in, plays each clip in a real browser, records the audio it plays and transcribes it. It records until the clip has finished playing; a clip that did not finish is not kept.
- **What is published:** the player's answers only, one inbox row per answer in `news-quotes/inbox-ttv.json` (tennistv.com clip URLs only), each with a topic ("On the first set"). The interviewer's questions are never published. Obvious mis-hearings of names and tennis words are corrected (founder: "fix obvious transcription mistakes"); an answer that is not clearly heard is left out, never guessed.
- **On the News page:** the answers join the player's one card for that match; each reads `On the first set: "…"` with the source "On-court interview" linking to the clip. **Test:** `tools/test-news-ticker-live.mjs` "on-court interview inbox".
- **Timing (measured on 12 Stockholm clips, 8–11 Nov 2026):** Tennis TV posts the clip 7–24 minutes after match point, median 9. 12 of 19 played matches had one.
- **Automatic (founder 2026-11-12: "Publish automatically").** `.github/workflows/interviews.yml`, every 5 minutes from main: `tools/news-ticker/ttv-interviews.mjs list` reads Tennis TV's dated clip feed and keeps new singles interviews (last 3 days) whose title names exactly one player of that tournament on our board; the Fly worker plays and transcribes them; `ingest` asks the model for the player's answers with topics and publishes an answer only when **every word is in the transcript, in order** (the model may pick spans and punctuate, nothing else; a question mark, a replaced word or a reordered span drops the answer). Mis-hearings are fixed only from the fixed list `CORRECTIONS`. Rows go to `news-quotes/inbox-ttv.json`, state to `news-quotes/ttv-state.json` (a clip is tried at most 3 times; a failure sends one Telegram). **Test:** `tools/test-ttv-interviews.mjs`.

## Reading a quote card (founder 2026-11-13)
- **Every press quote says where it was said** (founder 2026-11-26: "it's always important to mention where this interview has been taken and about what"). The label call returns a second line, the `setting` ("in his press conference before the Davis Cup Finals in Bologna"). **Test (`settingOk`):** it starts with a preposition, is short, and every capitalised word in it is in the article text it was written from; a setting that names the quote's outlet, or "unknown", is not used (`settingTried`, not asked again). It is asked only with the article text: a held quote of the last 3 days with no setting has its article read once more (`SETTING_REREADS` 4 articles a run, only while the model answers). Never for an on-court answer or a quote tied to a match (its context is the match). `tools/test-news-ticker-live.mjs` "a press quote gets a topic label…".
- **Somebody else with the player's surname is nobody** (founder 2026-11-26: Leon Smith, the Davis Cup captain, was published as K. Smith). **Test (`otherBearer`):** an article that gives the surname a given name not starting with the player's initial, and never one that does, yields no quote for him; a capitalised word at the start of a sentence is not a given name. Held quotes found wrong by hand are listed with their reason in `HELD_EXCLUDE` (collect-quotes.mjs) and leave the feed on the next quote run.
- **Every quote says what it is about.** A press quote carries a topic label ("On a possible ATP tournament in Copenhagen") written by the model from the quote and the article text around it, shown in front of the quotation marks. It is our label, never the player's words; the quote itself is untouched. Asked once per quote; a label that is not "On …" (≤ 60 characters) is not used. Quotes held from before are labelled 12 per tournament per run.
- **Order inside a card:** the on-court interview first, in the order of the match (the start and first set, moments in the match, the match as a whole, his game, his body, his season, the tournament, what is next: `newsTopicRank`), then what he told the press, oldest first. Never the longest quote first.
- **A withdrawal is named.** A quote dated on the day the speaker gave a walkover reads "after withdrawing before his match against X" (his opponent's: "after X withdrew before their match"), from our own fixture status. **Test:** `tools/test-news-ticker-live.mjs` "a press quote gets a topic label…" and "card order…".
- **The physical paragraph (founder 2026-11-13; replaces "one sentence at the end").** A match with a timeout in
  `mto-matches.json` (the MTO archive, built before the ticker in `pipeline.yml`) gets its own paragraph: "Physically,
  it is something to follow." + who called it and the score in the set ("Ruud took two medical timeouts: at 5–6 in the
  first set and at 0–0 in the second set.") + his own on-court words about his body, word for word, or "We do not know
  the reason." (the reason is not in our data and is never guessed) + what to follow: "Something to follow up for the
  next round." for the winner (not after a final), "Maybe something to follow up for the next tournaments of X." for
  the player who is out (`mtoSentences`, `MTO_BODY`). Added after the voice step, never rewritten. **Test:**
  `tools/test-news-ticker-live.mjs` "a medical timeout is named…".
- **From the broadcast card (founder 2026-11-13: "serve quality, unreturned serves, return quality, performance rating,
  and … high difference of over 9 shots won, and also from the baseline").** Printed only when it says something
  (`shotSentences`; thresholds are the builder's, not ruled): a serve quality from 8.5 or 35%+ unreturned serves; a
  return quality from 8.0 ("returned very well") or under 6.0 ("not his best return performance"); a baseline gap of
  10+ points; a long-rally (over 9 shots) gap of 6+. The loser gets one sentence at most. Wing winners / errors and net
  points are not printed. The card is verified against our score, serve figures and break points as before; its wing
  counts are also compared with our totals (W = aces + forehand + backhand winners, UE = forehand + backhand unforced +
  double faults) and the gap is stored — never a reason to drop a card. **Test:** `tools/test-match-cards.mjs`.
- **What was seen in the match (founder 2026-11-13; check loosened 2026-11-14: "don't make it so strict and check all
  the info you receive, from there on we decide how strict we will become").** The same job transcribes each finished
  match's 10-minute Tennis TV highlights (`video-type:match-highlights`, at most 3 per run) and a model writes three to
  six plain sentences of what happened (how each played, which shot worked, turning points, the body, conditions). It
  is our own observation. **Test:** refused only for a quotation, a named source, "I" / "we", or its length
  (`commentaryCheck`); a number or a name the transcript does not carry is KEPT and listed beside the summary
  (`notHeard` in `news-quotes/commentary.json`), and a refused summary is kept with its reason in the clip's state
  (`commentaryRejected`, `commentaryWhy`) so it can be read. A clip an older check refused is read again once
  (`COMMENTARY_VERSION`). "Nothing worth reporting" publishes nothing. The summary is a fact-sheet line of the full
  report (and its own paragraph in the fallback report). The strictness is to be re-ruled from this output.
  **Test:** `tools/test-ttv-interviews.mjs` "commentary…".
- **Grand Slam commentary = ATP's match articles, read in the cloud (founder 2026-12-02: ATP agreed in a meeting; "carry on with the cloud step").** The cloud ATP reader (`atp-reader.mjs`, `news-quotes.yml`, visible Chrome under Xvfb) runs a Grand Slam pass (`atp-slam-pass.mjs`) while a Slam's main draw is on the board: it opens the event's ATP news list, reads at most `SLAM_MAX_ARTICLES` new match articles a run, `SLAM_PACE_MS` apart, and for the ONE finished card both surnames name writes match notes (`notesFromCommentary`, the Tennis TV method) into `news-quotes/commentary.json` (`sourceName` "ATP match article", `atp: true`) and the players' quotes into the ATP inbox. **Test (`tools/test-atp-slam-pass.mjs`):** no article text is stored anywhere (notes and cache only); ATP's human check stops the pass at once and is never clicked; a match with Tennis TV commentary is never overwritten; an article that names no single finished match, or whose notes call failed, is asked again at most `SLAM_MAX_TRIES` times; a second article on the match adds its notes. The Mac job is dropped.
