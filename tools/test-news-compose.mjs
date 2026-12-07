#!/usr/bin/env node
// News ticker — the full match report written from the fact sheet (tools/news-ticker/compose.mjs).
// The fixture is a real match frozen from the live site (Stockholm 2026 SF, Fritz d. Musetti). The model is replaced by
// a writer function, so the tests measure OUR part: what goes on the fact sheet, and what the check lets through.
// Every "refuses" test is a mutant of a text that passes: the check must turn red on exactly that change.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { styleEarned, occasionLines, factSheet, checkComposed, composeReport, assemble, setStory, tiebreakScores, pathLines, physicalParagraph, matchQuotes, roundCode, milestoneLines, COMPOSE_VERSION } from './news-ticker/compose.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FX = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/fixtures/news-compose/stockholm-sf.json'), 'utf8'));
let pass = 0, failed = 0;
const ok = async (name, fn) => { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message || e).split('\n').join('\n       ')); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || 'not equal'}\n got  ${JSON.stringify(a)}\n want ${JSON.stringify(b)}`); };
const yes = (c, m) => { if (!c) throw new Error(m || 'expected true'); };

const M = FX.cards.find((c) => c.id === 'past-12179838'), w = 'p1', l = 'p2';
const rc = (c) => roundCode(String(c.tournamentRound).split(' - ').pop().trim().toLowerCase().replace('1/8-finals', 'round of 16'));
const QUOTES = matchQuotes(M, '12179838', FX.quotes);
const SHEET = factSheet({ m: M, w, l, rep: null, shard: FX.pbp, round: 'semi-finals', card: FX.card, quotes: QUOTES, path: pathLines(M, w, FX.cards, rc, false) });
const SUR = new Set(['sinner', 'alcaraz', 'fritz', 'musetti', 'tirante']);
const GOOD = `Fritz beat Musetti 6–4, 6–2 in the SF to reach the final. For me, it was a very convincing win in straight sets.

The first set was decided by one break. Fritz broke for 2–1 and that was enough to take it. The second set was a different Fritz: he broke for 2–1 and again for 4–1 and made only 1 unforced error in the whole set. He explained it himself: "I just lost to Lorenzo in a final not too long ago, so I knew I had to change a lot of things and play a certain type of way. I executed what I wanted to do really well."

Fritz won it with his serve. He ended with a 9.4 serve quality and Musetti could do almost nothing on return.

All in all, a very dominant performance from Fritz. Next is Tirante in the final, who has dropped 1 set this week.`;
const check = (t) => checkComposed(t, SHEET, { surnames: SUR });
const refuses2 = (t, sh, re) => { const c = checkComposed(t, sh, { surnames: SUR }); yes(!c.ok, 'the text passed'); yes(c.failures.some((f) => re.test(f)), `no failure matching ${re}: ${c.failures.join(' | ')}`); };
const refuses = (t, re) => { const c = check(t); yes(!c.ok, 'the text passed'); yes(c.failures.some((f) => re.test(f)), `no failure matching ${re}: ${c.failures.join(' | ')}`); };

console.log('fact sheet');
await ok('the sheet carries the result, the breaks in playing order, both box scores, the shot numbers, the conditions and the next opponent; no per-set numbers, no week recap, no head to head', () => {
  const t = SHEET.text;
  for (const s of ['Fritz beat Musetti 6–4, 6–2 in the SF.', 'First set: Fritz won it 6–4.', 'Fritz broke for 2–1.', 'Fritz broke for 2–1 (he needed 2 break points in that game).', 'Fritz broke for 4–1.',
    'Fritz: serve quality 9.4, 41% unreturned serves, return quality 7.3', 'Next for Fritz: Tirante in the final.',
    'Fritz: 13 forehand winners, 6 backhand winners.', 'Musetti: 7 forehand winners, 2 backhand winners.']) yes(t.includes(s), `missing: ${s}`);
  yes(!/Performance rating of Musetti/.test(t), 'only the winner\'s rating, and only when it stands out (9.0 or more)');
  // founder 2026-11-15: a dominance ratio may be used when it really stands out (2.10 here)
  yes(/## SUMMARY FIGURES THAT STAND OUT[^\n]*\nDominance ratio: Fritz 2\.10, Musetti 0\.48[^\n]*\nPerformance rating of Fritz: 9\.4 out of 10/.test(t), 'a standout dominance ratio and performance rating are on the sheet');
  // founder 2026-11-15: "use it once in a while": asked for in about half of the reports that have one
  { const n = [...Array(40).keys()].filter((i) => /use the (performance rating|dominance ratio) from the SUMMARY FIGURES/.test(factSheet({ m: { ...M, id: 'past-d' + i }, w, l, rep: null, card: FX.card }).text)).length; yes(n >= 10 && n <= 30, `asked for in ${n} of 40`); }
  // founder 2026-11-15: what was not good in the winner's match is said
  { const bad = factSheet({ m: { ...M, matchStats: { p1: { ...M.matchStats.p1, 'Points:Unforced errors': 54, 'Points:Winners': 47, 'Service:Double Faults': 11 }, p2: M.matchStats.p2 } }, w, l, rep: null }).text;
    yes(/## NOT GOOD IN THE WINNER'S MATCH[^\n]*\nFritz made 54 unforced errors against 47 winners\.\nFritz made 11 double faults\./.test(bad), bad.split('## BOX')[0].slice(-300)); yes(!/NOT GOOD IN THE WINNER/.test(t), 'a clean match has no such section'); }
  yes(!/SUMMARY FIGURES/.test(factSheet({ m: { ...M, matchStats: { p1: { ...M.matchStats.p1, 'Points:Return Points Won': 38, 'Points:Service Points Won': 66 }, p2: M.matchStats.p2 } }, w, l, rep: null }).text), 'an ordinary one is not');
  // founder 2026-11-15: never a figure per set, no recap of the week, head to head only in a big rivalry
  // round 8b (A2): his earlier rounds this week are on the sheet as box-score facts; no other week recap
  yes(!/in the (first|second) set: \d+ aces/.test(t) && !/this week/.test(t.replace(/^.* this week: beat .*$/gm, '').replace(/^.*has dropped \d+ sets? this week.*$/gm, '')) && !/[Hh]ead.to.head|first meeting/.test(t), 'per-set numbers, a week recap or a head to head is on the sheet');
  yes(/## CONDITIONS\n/.test(t), 'every sheet says what the conditions are');
  yes(/(best shot of Fritz|Fritz did most of his damage with the forehand|forehand of Fritz made the difference|winners of Fritz came from the forehand|forehand was the big weapon of Fritz)/.test(t), 'the forehand of Fritz is named (13 to 6), in one of the wordings');
  yes(!/(of|with the) Musetti|Musetti (did|missed|played)|backhand of|errors of Fritz|all or nothing/.test(t.split('## SHOT NUMBERS')[1].split('##')[0].replace(/^Musetti: .*$/gm, '')), 'no best shot under 10 winners, no weak side under 12 errors');
  eq(check(GOOD.replace('and that was enough to take it', 'and his forehand did the damage with 13 forehand winners')).failures, [], 'the forehand may be named when the sheet names it');
});
await ok('a run of games is told inside its set, never across two sets; the style is on the sheet only when the numbers of the match show it', () => {
  // founder 2026-11-15: "talk about the set, he won 5 games in a row to win 6–1"
  yes(SHEET.text.includes('Fritz won 5 games in a row in this set.'), SHEET.text.split('## WHAT')[0]);
  yes(!/games in a row from|\d games in a row in the match/.test(SHEET.text), 'no run counted across sets');
  // founder 2026-11-15: "don't always give the archetype, just do it once it's needed and the stats really show it"
  const st = (o) => ({ 'Service:1st serve points won': 70, 'Service:Aces': 5, 'Points:Winners': 20, 'Points:Unforced errors': 25, 'Points:Return Points Won': 38, ...o });
  // "really confirmed": two things in the numbers, not one
  yes(styleEarned('big server', st({ 'Service:1st serve points won': 85, 'Service:Aces': 12 }), st({})) && !styleEarned('big server', st({ 'Service:1st serve points won': 85 }), st({})) && !styleEarned('big server', st({}), st({})), 'big server: a high first-serve figure AND aces');
  yes(styleEarned('attacking baseliner', st({ 'Points:Winners': 40 }), st({})) && !styleEarned('attacking baseliner', st({ 'Points:Winners': 28 }), st({})), 'attacking baseliner: only with clearly more winners than errors');
  yes(styleEarned('counterpuncher', st({ 'Points:Unforced errors': 12, 'Points:Return Points Won': 42 }), st({ 'Points:Unforced errors': 30 })) && !styleEarned('counterpuncher', st({ 'Points:Unforced errors': 76, 'Points:Return Points Won': 45 }), st({ 'Points:Unforced errors': 69 })), 'counterpuncher: never with more errors than the opponent');
  const withStyle = (ms, id) => factSheet({ m: { ...M, id, matchStats: ms }, w, l, rep: null, shard: FX.pbp, round: 'semi-finals', styles: { p1: 'big server + complete baseliner', p2: 'all court elite' } }).text;
  const big = { p1: st({ 'Service:1st serve points won': 85, 'Service:Aces': 12, 'Points:Winners': 30 }), p2: st({}) };
  const named = [...Array(40).keys()].map((i) => withStyle(big, 'past-s' + i)).filter((t) => /Playing style of Fritz: big server \+ complete baseliner/.test(t));
  // named in a part of the reports that earn it: only when the ending of that report is built on it
  yes(named.length >= 2 && named.length <= 25, `the style is on ${named.length} of 40 sheets that earn it`);
  yes(named.every((t) => /build it on his style of play/.test(t)) && !/Playing style of Musetti/.test(named.join(' ')), 'only with an ending built on it, never the loser\'s');
  yes([...Array(20).keys()].every((i) => !/Playing style|style of play/.test(withStyle({ p1: st({}), p2: st({}) }, 'past-n' + i))), 'an ordinary day: no style on the sheet and no ending built on it');
  yes(SHEET.text.includes('The next opponent: ') && SHEET.text.includes('The quote is introduced through '), 'the next-opponent clause and the quote lead-in vary too');
});
await ok('context and variety (founder 2026-11-15): where the match stands after each set, the match time only when it is the story, R4, a shape per report', () => {
  yes(SHEET.text.includes('  After this set: Fritz leads by a set.') && SHEET.text.includes('  After this set: Fritz wins the match.'), SHEET.text.split('## WHAT')[0]);
  const sheet = (o) => factSheet({ m: M, w, l, rep: null, shard: FX.pbp, round: 'semi-finals', quotes: QUOTES, ...o });
  yes(!/Match time/.test(sheet({ duration: 95 }).text), 'an ordinary 1h35 is not told');
  yes(/Match time: 63 minutes \(63 minutes; it is part of the story/.test(sheet({ duration: 63 }).text) && /Match time: 3 hours 05/.test(sheet({ duration: 185 }).text), 'a very short or a very long match is');
  yes(!/Match time/.test(sheet({}).text) && !/\[time\]/.test(sheet({}).text), 'no time on file: no line, and no opening shape that needs one');
  yes(!sheet({}).long && !/LONG REPORT/.test(sheet({}).text), 'straight sets: the normal length');
  const five = { ...M, finalScore: { ...M.finalScore, sets: [{ p1: 6, p2: 7 }, { p1: 6, p2: 1 }, { p1: 6, p2: 3 }, { p1: 1, p2: 6 }, { p1: 7, p2: 6 }], display: '6-7(5), 6-1, 6-3, 1-6, 7-6(7)' } };
  const f5 = factSheet({ m: five, w, l, rep: null, round: 'round of 16', bestOf: 5 });
  yes(f5.long && /LONG REPORT/.test(f5.text) && f5.text.includes('in R4.'), f5.text.slice(0, 300));
  yes(/in the round of 16\./.test(factSheet({ m: M, w, l, rep: null, round: 'round of 16' }).text), 'R4 is a Grand Slam word only');
  // the shape changes from match to match and never asks for a fact the sheet lacks
  const shapes = new Set(); for (let i = 0; i < 30; i++) { const t = factSheet({ m: { ...M, id: 'past-' + i }, w, l, rep: null, shard: FX.pbp, round: 'semi-finals' }).text.split('## SHAPE OF THIS REPORT')[1].split('##')[0]; shapes.add(t); yes(!/WHAT IT MEANS|style of play|doubt that stays|own words/.test(t), 'a shape that needs a missing fact: ' + t); }
  yes(shapes.size >= 10, `only ${shapes.size} different shapes in 30 matches`);
  yes(/What it means|WHAT IT MEANS/.test([...Array(40).keys()].map((i) => factSheet({ m: { ...M, id: 'past-m' + i }, w, l, rep: null, round: 'semi-finals', milestones: ['Fritz reaches his first tour-level final in our records.'] }).text.split('## SHAPE')[1]).join(' ')), 'a milestone on the sheet is offered as an opening or an ending');
});
await ok('a point log with one set that does not add up: that set gets its score only, the sets that add up are still told', () => {
  const bad = JSON.parse(JSON.stringify(FX.pbp)); bad.sets[0].games.pop();
  const t = setStory(bad, M);
  eq(t[0], 'First set: Fritz won it 6–4.'); eq(t[1], '  After this set: Fritz leads by a set.'); yes(t[2].startsWith('Second set:'), 'nothing is told about the broken set but its score and where the match stands');
  yes(t.some((x) => x.includes('Fritz broke for 4–1')), 'the complete set keeps its story');
  eq(setStory({ ...bad, sets: bad.sets.slice(0, 1) }, M), [], 'a log with the wrong number of sets gives nothing');
  yes(setStory(FX.pbp, M).length >= 5);
});
await ok('set points and serving for a set come from the point scores (synthetic set: the server is broken at 5–3 after 3 set points)', () => {
  const g = (n, server, winner, score, pts) => ({ g: n, server, winner, score, points: pts.map((s, i) => ({ n: i + 1, s })) });
  const hold = ['15 - 0', '30 - 0', '40 - 0'], holdB = ['0 - 15', '0 - 30', '0 - 40'];
  const games = [g(1, 'p1', 'p1', '1 - 0', hold), g(2, 'p2', 'p2', '1 - 1', holdB), g(3, 'p1', 'p1', '2 - 1', hold), g(4, 'p2', 'p2', '2 - 2', holdB), g(5, 'p1', 'p1', '3 - 2', hold), g(6, 'p2', 'p1', '4 - 2', ['15 - 0', '30 - 0', '40 - 0']),
    g(7, 'p1', 'p1', '5 - 2', hold), g(8, 'p2', 'p2', '5 - 3', holdB), g(9, 'p1', 'p2', '5 - 4', ['15 - 0', '30 - 0', '40 - 0', '40 - 15', '40 - 30', '40 - 40', '40 - A']), g(10, 'p2', 'p2', '5 - 5', holdB),
    g(11, 'p1', 'p1', '6 - 5', hold), g(12, 'p2', 'p1', '7 - 5', ['15 - 0', '30 - 0', '40 - 0'])];
  const m = { p1: 'A. Alpha', p2: 'B. Beta', finalScore: { display: '7-5', sets: [{ p1: 7, p2: 5 }], winner: 'p1' } };
  const s = setStory({ sets: [{ games }] }, m).join('\n');
  yes(s.includes('Beta saved 3 set points with Alpha leading 5–3 (Alpha serving).'), s);
  yes(s.includes('Beta broke back (Alpha was serving for the set).'), s);
  yes(s.includes('Alpha broke for 7–5 (that game won him the set).'), s);
  // founder 2026-11-15: a point saved in a game he then lost anyway is not told
  const lost = games.slice(0, 11).concat(g(12, 'p2', 'p1', '7 - 5', ['15 - 0', '30 - 0', '40 - 0', '40 - 15', '40 - 30', '40 - 40', 'A - 40']));
  const told = setStory({ sets: [{ games: lost }] }, m).join('\n');
  yes(!/leading 6–5/.test(told) && told.includes('Beta saved 3 set points with Alpha leading 5–3'), told);
});
await ok('tiebreak scores are read from the final score, from the set winner\'s side', () => eq(tiebreakScores({ display: '7-6(2), 6-7(7), 7-5', sets: [{ p1: 7, p2: 6 }, { p1: 6, p2: 7 }, { p1: 7, p2: 5 }] }), ['7–2', '9–7', null]));
await ok('quotes: only this match, only its two players, the longest version of a quote once', () => {
  yes(QUOTES.length >= 1 && QUOTES.every((q) => q.speaker === 'Fritz'));
  yes(!QUOTES.some((q) => q.text === 'I just lost to Lorenzo in a final not too long ago,'), 'the short copy of a longer quote is dropped');
  eq(matchQuotes(M, '999', FX.quotes), []);
});

console.log('the check');
await ok('a report with only sheet facts passes', () => { const c = check(GOOD); eq(c.failures, []); });
await ok('a possessive is the same name ("Musetti\'s second serve")', () => eq(check(GOOD.replace('Musetti could do almost nothing on return', "Musetti's return did almost nothing")).failures, []));
await ok('refuses a number that is not on the sheet', () => refuses(GOOD.replace('9.4 serve quality', '9.6 serve quality'), /number "9\.6"/));
await ok('refuses a score that is not on the sheet (the same score from the other side passes)', () => { refuses(GOOD.replace('again for 4–1', 'again for 5–1'), /score "5-1"/); eq(check(GOOD.replace('again for 4–1', 'again to lead 4–1 with Musetti at 1–4')).failures, []); });
await ok('refuses a count written as a word when the sheet does not have it (a count the sheet has may be a word)', () => {
  const tiny = { text: 'Alpha beat Beta 6–4 in R1.\nAlpha: 3 aces.', quotes: [], winner: 'Alpha', loser: 'Beta' };
  const f = (t) => checkComposed(t, tiny).failures.filter((x) => /is not on the sheet/.test(x));
  eq(f('Alpha beat Beta. He hit three aces.'), []);
  eq(f('Alpha beat Beta. He hit nine aces.').length, 1);
  eq(f('Alpha beat Beta. He saved two break points.').length, 1);
  eq(check(GOOD.replace('only 1 unforced error', 'only one unforced error')).failures, []);
});
await ok('a possessive name passes with or without the s, a stranger possessive does not', () => { const f = (t) => check(t).failures.filter((x) => /not on the sheet/.test(x)); eq(f(GOOD.replace('Next is Tirante', 'Next is Tirante, and Tirante\' serve')), []); refuses(GOOD.replace('Next is Tirante', 'Next is Tirante, not Sinner\' serve'), /"Sinner\'"/); });
await ok('refuses a player who is not on the sheet, inside a sentence and at its start', () => { refuses(GOOD.replace('Next is Tirante', 'Next is Sinner'), /"Sinner"/); refuses(GOOD.replace('Next is Tirante in the final', 'Alcaraz is waiting for him now. Next is Tirante in the final'), /"Alcaraz"/); });
await ok('a sentence that starts after a closing quotation mark is a sentence start, not an unknown name (measured 2026-11-15: "Nobody" cost a paid retry)', () => {
  const tiny = { text: 'Alpha beat Beta 6–4 in R1.', quotes: [], winner: 'Alpha', loser: 'Beta' };
  const f = (t) => checkComposed(t, tiny).failures.filter((x) => /is not on the sheet/.test(x));
  eq(f('Alpha beat Beta. He said it was "a hard day." Nobody broke after that.'), []);
  eq(f('Alpha beat Beta. He said it was "a hard day." Then Gamma arrived.').length, 1);
});
await ok('refuses a quotation that is not word for word, one cut mid-sentence, and one without its speaker', () => {
  refuses(GOOD.replace('play a certain type of way.', 'play differently.'), /not on the sheet word for word/);
  refuses(GOOD.replace(' so I knew I had to change a lot of things and play a certain type of way. I executed what I wanted to do really well."', ' so I knew I had to change"'), /cut in the middle/);
  refuses(GOOD.replace('He explained it himself: "I just lost to Lorenzo in a final not too long ago, so I knew I had to change a lot of things and play a certain type of way. I executed what I wanted to do really well."', '').replace('Musetti could do almost nothing on return.', 'Musetti could do almost nothing on return.\n\nHe explained it himself: "I executed what I wanted to do really well."'), /speaker/);
});
await ok('refuses a shot, the body or a title that no line of the sheet carries — a quote does not count', () => {
  refuses(GOOD.replace('and that was enough to take it', 'and he hit a great volley to take it'), /"volley"/);
  refuses(GOOD.replace('The second set was a different Fritz:', 'Musetti looked tired in the second set and it was a different Fritz:'), /"tired"/);
  refuses(GOOD.replace('Next is Tirante', 'It would be his first title of the year for sure. Next is Tirante'), /"title"|"year"/);
  // "the trophy" passes only on a sheet that carries the title (the ATP Finals final was refused twice for it)
  refuses(GOOD.replace('Next is Tirante', 'He wants the trophy. Next is Tirante'), /"trophy"/);
  const withTitle = { ...SHEET, text: SHEET.text + '\nIn our records this is tour-level title number 12 for Fritz.' };
  yes(!checkComposed(GOOD.replace('Next is Tirante', 'He wants the trophy. Next is Tirante'), withTitle, { surnames: SUR }).failures.some((f) => /trophy/.test(f)), 'the trophy on a sheet with the title');
  // founder 2026-11-30: never refused for being long; a near-empty text still is
  yes(!check(GOOD + '\n\n' + Array(60).fill('Fritz served well again.').join(' ')).failures.some((f) => /words/.test(f)), 'a long report passes the length check');
  refuses('Fritz beat Musetti 6–4, 6–2 in the SF.\n\nFritz served well.\n\nNext is Tirante.', /words \(at least/);
  // the next opponent on the sheet must be named (2026-11-26: the Paris reports sometimes dropped him)
  eq(SHEET.next, 'Tirante');
  refuses(GOOD.replace('Next is Tirante in the final, who has dropped 1 set this week.', 'Now for the final.'), /the next opponent \(Tirante\) is not named/);
  yes(!check(GOOD).failures.some((f) => /next opponent/.test(f)), 'named: no failure');
  yes(!checkComposed(GOOD.replace('Next is Tirante in the final, who has dropped 1 set this week.', 'Now for the final.'), { ...SHEET, isFinal: true }, { surnames: SUR }).failures.some((f) => /next opponent/.test(f)), 'a final has no next opponent');
});
await ok('a comma before "but" or "and" is kept (founder round 8b, C27: punctuation as in his models, which keep it)', () => {
  eq(check(GOOD.replace('and that was enough to take it', ', but that was enough to take it').replace(' , but', ', but')).failures, []);
});
await ok('a wing with most of the winners AND most of the errors is "all or nothing" / "high risk and high reward", and the wording changes from match to match', () => {
  const card = JSON.parse(JSON.stringify(FX.card)); card.p1.fhWinners = 20; card.p1.bhWinners = 8; card.p1.fhUnforced = 18; card.p1.bhUnforced = 9;
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const t = factSheet({ m: { ...M, id: 'past-' + i }, w, l, rep: null, card, quotes: [] }).text;
    const line = t.split('\n').find((x) => /all or nothing on the forehand of Fritz|Fritz played high risk and high reward on the forehand/.test(x));
    yes(line, 'the all-or-nothing line'); yes(!/best shot of Fritz|damage with/.test(t), 'not also a plain best-shot line'); seen.add(line.slice(0, 20));
  }
  yes(seen.size === 2, 'both wordings appear across matches');
  const plain = new Set();
  for (let i = 0; i < 30; i++) plain.add(factSheet({ m: { ...M, id: 'past-' + i }, w, l, rep: null, card: FX.card, quotes: [] }).text.split('\n').find((x) => /forehand/.test(x) && /Fritz/.test(x) && !/^Fritz: /.test(x)));
  yes(plain.size >= 4, `the best-shot line has several wordings (${plain.size})`);
});
await ok('the first sentence gives the score; no chain of very short sentences; few stat numbers (founder 2026-11-14)', () => {
  // founder round 7 (2026-12-07): the opening tells the story; the score need not be in the first sentence, the formula is refused
  eq(check(GOOD.replace('Fritz beat Musetti 6–4, 6–2 in the SF to reach the final.', 'Fritz was in control from the first game to the last against Musetti.')).failures, []);
  refuses(GOOD.replace('Fritz beat Musetti 6–4, 6–2 in the SF to reach the final.', 'Fritz beat Musetti in straight sets in the first round to reach the final.'), /banned: the formula opening/);
  // founder 2026-11-15: "you can also say beat him in 5 sets, important to alternate sentences"
  eq(check(GOOD.replace('Fritz beat Musetti 6–4, 6–2 in the SF to reach the final.', 'Fritz beat Musetti in straight sets in the SF to reach the final.')).failures, []);
  refuses(GOOD.replace('Fritz won it with his serve.', 'Fritz served well. Musetti did not. That was it.'), /very short sentences in a row/);
  refuses(GOOD.replace('He ended with a 9.4 serve quality', 'He had 71% of first serves in, won 81% and 77% behind first and second serve, had 41% unreturned serves and a 9.4 serve quality'), /percentages and quality figures/);
});
await ok('the way on is one line: the next opponent, or the title; nobody\'s week is told again', () => {
  const t = pathLines(FX.cards.find((c) => c.id === 'past-12179750'), 'p2', FX.cards, rc, false);
  // founder round 7 (2026-12-07): from the second round on, the next opponent's week in round order (only what he had won before this match)
  // round 8b (B1): his week runs up to his next match, so it ends with the same round as this one (the SF), with its box-score facts (A3)
  eq(t.slice(0, 3), ['Next for Tirante: Fritz in the final.', 'The week of Fritz so far, in round order: beat Norrie in straight sets (the round of 16), then walkover from Rune, no match played (the QF), then beat Musetti in straight sets (the SF). Introduce him by his LATEST result, never with scores.',
    'Fritz in his latest match (the SF): beat Musetti in straight sets, dominance ratio 2.10, 71% of first serves in, 81% of first-serve points won. Build the angle for the next match from this and Tirante\'s own numbers (founder: "Marozsan faced 12 break points; Medvedev returns too well to let him off with that many").']);
  eq(pathLines(FX.cards.find((c) => c.id === 'past-12179750'), 'p2', FX.cards, rc, true), ['This was the final: Tirante wins the title.']);
});
await ok('physical facts: where in the set, the pattern across rounds, the follow-up of a flagged player, never a reason; no paragraph is added by code', () => {
  const T = FX.cards.find((c) => c.id === 'past-12179750');
  const row = (g) => [{ calledAt: '2026-11-13T14:10:19+00:00', player: 'Thiago Agustin Tirante', playerSide: 1, games: g, retired: false }];
  const one = physicalParagraph(T, row([[7, 1], [5, 2]]), { winner: 'p2' });
  eq(one.sentences, [], 'the writer tells it in one sentence: nothing is added by code');
  yes(one.facts[0].startsWith('Tirante called the physio early in the second set.') && one.facts[0].includes('Never write anything about the reason') && one.facts[0].includes('the doubt before his next match'), one.facts[0]);
  const two = physicalParagraph(T, row([[7, 1], [5, 2]]), { winner: 'p2', earlier: { p2: [{ rows: [] }, { rows: row([[7, 2], [6, 3]]) }] } });
  yes(two.facts[0].startsWith('Tirante called the physio early in the second set, his second medical timeout in two matches.') && two.facts[0].includes('Nothing confirms a physical problem'), two.facts[0]);
  // founder 2026-11-15: "never write the reason is not known"
  for (const f of [...one.facts, ...two.facts]) yes(!/not known|do not know/i.test(f), f);
  const said = physicalParagraph(T, row([[7, 1], [5, 2]]), { winner: 'p2', seen: 'Tirante was struggling with his back and needed treatment in the second set.' });
  yes(!said.facts[0].includes('Nothing confirms'));
  yes(physicalParagraph(T, row([[7, 1], [5, 2]]), { seen: 'Tabilo needed treatment on his back.' }).facts[0].includes('Nothing confirms'), 'what was seen about the OTHER player confirms nothing');
  yes(!physicalParagraph(T, row([[7, 1], [5, 2]]), { winner: 'p2', earlier: { p2: [{ rows: row([[7, 2], [6, 3]]) }, { rows: [] }] } }).facts[0].includes('in two matches'), 'a match without a timeout in between ends the pattern');
  eq(physicalParagraph(T, [], {}).facts, []);
  yes(/late in the first set/.test(physicalParagraph(T, row([[5], [6]]), {}).facts[0]) && /in the middle of the first set/.test(physicalParagraph(T, row([[3], [2]]), {}).facts[0]));
  // the follow-up (founder 2026-11-15): flagged in his previous match here, no timeout now -> one fact saying exactly that
  const f = physicalParagraph(T, [], { winner: 'p2', earlier: { p2: [{ rows: row([[7, 2], [6, 3]]), round: 'the QF' }] } }).facts;
  eq(f.length, 1); yes(f[0].startsWith('Tirante called the physio (a medical timeout) in his previous match here (the QF) and did not call for one in this match.'), f[0]);
  eq(physicalParagraph(T, [], { earlier: { p2: [{ rows: row([[7, 2], [6, 3]]) }, { rows: [] }] } }).facts, [], 'only his PREVIOUS match counts');
});
await ok('how he felt may set up his own quotation; without a quotation it still needs a sheet line', () => {
  eq(check(GOOD.replace('He explained it himself:', 'He was angry at himself and said why:')).failures, []);
  const noQuote = GOOD.replace(/ He explained it himself: "[^"]*"/, ' He was angry at himself.');
  yes(noQuote !== GOOD); refuses(noQuote, /"angry"/);
});
await ok('founder corrections 2026-11-17: the verdict follows the numbers, the occasion is on the sheet, break points are told from where they were saved, a quote may stop at its own ellipsis', () => {
  // a clean dominant win (straight sets, DR 2.10, rating 9.4): called that, with its numbers; never "not perfect"
  const t = factSheet({ m: M, w, l, rep: null, shard: FX.pbp, round: 'semi-finals', card: FX.card }).text;
  yes(/## VERDICT FROM THE NUMBERS\nA clean, dominant win\. [^\n]*a 9\.4 performance rating, a dominance ratio of 2\.10, just 12 unforced errors\./.test(t), t.split('## VERDICT')[1] || 'no verdict');
  yes(!/It was not perfect|what he still has to do better/.test(t), 'no reservation is offered when no number shows a weakness');
  const messy = factSheet({ m: { ...M, matchStats: { p1: { ...M.matchStats.p1, 'Points:Unforced errors': 54, 'Points:Winners': 47 }, p2: M.matchStats.p2 } }, w, l, rep: null }).text;
  yes(!/VERDICT FROM THE NUMBERS/.test(messy) && /NOT GOOD IN THE WINNER/.test(messy), 'a weak point: no "dominant", the weak point is said');
  const ok2 = factSheet({ m: { ...M, matchStats: { p1: { ...M.matchStats.p1, 'Points:Return Points Won': 38, 'Points:Service Points Won': 66 }, p2: M.matchStats.p2 } }, w, l, rep: null }).text;
  yes(/No number shows a weakness in the match of Fritz\. Do not write "it was not perfect"/.test(ok2), 'an ordinary win without a weakness: no "but" either');
  // the occasion: at home, first appearance at a big event, the defending champion
  const mm = { ...M, tour: 'ATP Finals - Turin', venue: { city: 'Turin', country: 'IT' } }, row = (y, round, won) => ({ eventKey: y === 2026 ? 99 : y, tournament: 'Finals - Turin', year: String(y), round, won });
  const occ = occasionLines({ m: mm, w, l, eventKey: 99, countryOf: (k) => (String(k) === String(M.p2Key) ? 'Italy' : 'USA'), hist: { p1: [row(2025, 'Final', true), row(2026, '', true)], p2: [row(2026, '', false)] } });
  eq(occ, ['Fritz is the defending champion here.', 'Musetti was playing at home (Turin is in his own country).', 'It was the first appearance of Musetti at this event in our records.']);
  eq(occasionLines({ m: mm, w, l, eventKey: 99, hist: { p1: [], p2: [] } }), [], 'no profile country and no history: nothing is claimed');
  eq(occasionLines({ m: M, w, l, eventKey: 99, countryOf: () => 'Sweden', hist: { p1: [{ eventKey: 99, tournament: 'Stockholm', year: '2026' }], p2: [] } }).filter((x) => /first appearance/.test(x)), [], 'a debut is told only at a Grand Slam or the Finals');
  // where the break points were saved from
  const g = (n, server, winner, score, pts) => ({ g: n, server, winner, score, points: pts.map((x, i) => ({ n: i + 1, s: x })) });
  const hold = ['15 - 0', '30 - 0', '40 - 0'], holdB = ['0 - 15', '0 - 30', '0 - 40'];
  const games = [g(1, 'p1', 'p1', '1 - 0', hold), g(2, 'p2', 'p2', '1 - 1', ['15 - 0', '30 - 0', '40 - 0', '40 - 15', '40 - 30', '40 - 40', '40 - A']), g(3, 'p1', 'p1', '2 - 1', hold), g(4, 'p2', 'p2', '2 - 2', holdB), g(5, 'p1', 'p1', '3 - 2', hold), g(6, 'p2', 'p2', '3 - 3', holdB), g(7, 'p1', 'p1', '4 - 3', hold), g(8, 'p2', 'p1', '5 - 3', ['15 - 0', '30 - 0', '40 - 0']), g(9, 'p1', 'p1', '6 - 3', hold)];
  const story = setStory({ sets: [{ games }] }, { p1: 'A. Alpha', p2: 'B. Beta', finalScore: { display: '6-3', sets: [{ p1: 6, p2: 3 }], winner: 'p1' } }).join('\n');
  yes(story.includes('Beta saved 3 break points from 0–40 and held for 1–1.'), story);
  // a quote may stop where it has its own ellipsis, and two parts of one quote may be used apart
  const q2 = [{ id: 'q1', speaker: 'Fritz', topic: null, text: 'The knee is fine, I am taking care of it … Today I felt like everything was working for me' }];
  const sh = factSheet({ m: M, w, l, rep: null, shard: FX.pbp, round: 'semi-finals', card: FX.card, quotes: q2, path: pathLines(M, w, FX.cards, rc, false) });
  const two = GOOD.replace(/He explained it himself: "[^"]*"/, 'Fritz afterwards: "Today I felt like everything was working for me"').replace('\n\nAll in all,', '\n\nOn his knee, Fritz said: "The knee is fine, I am taking care of it"\n\nAll in all,');
  eq(checkComposed(two, sh, { surnames: SUR }).failures, [], 'two parts of one quote, the first stopping at the ellipsis, and "knee" from his own words');
  // round 8: "the knee is fine" is no concern, so it never earns the follow-up line
  yes(checkComposed(two + ' Something to follow up for the next match.', sh, { surnames: SUR }).failures.some((f) => /no real physical concern/.test(f)), 'a follow-up with no concern is refused');
  yes(checkComposed(two.replace('I am taking care of it"', 'I am taking care"'), sh, { surnames: SUR }).failures.some((f) => /cut in the middle|word for word/.test(f)), 'a cut inside a sentence is still refused');
  yes(checkComposed(GOOD.replace('All in all, a', 'His knee looked sore. All in all, a'), SHEET, { surnames: SUR }).failures.some((f) => /"knee"/.test(f)), 'the body in our own words still needs a sheet line');
});
await ok('our read of the match (founder 2026-11-17): how the points compare with the score, serves that did not come back, holds to love, the second serve, the rallies — from our own numbers only', () => {
  const read = (t) => (t.split('## OUR READ OF THE MATCH')[1] || '').split('##')[0];
  const base = read(SHEET.text.replace('', '')), withCard = read(factSheet({ m: M, w, l, rep: null, shard: FX.pbp, round: 'semi-finals', card: FX.card }).text);
  yes(!withCard.includes('held to love') && withCard.includes('Fritz did not face a single break point.') && withCard.includes('Fritz won more points than Musetti in the short rallies and in the long ones.'), withCard);
  void base;
  // two 6–4 sets with a dominance ratio of 2.10: the points were more one-sided than the score
  const tight = { ...M, finalScore: { ...M.finalScore, display: '6-4, 6-4', sets: [{ p1: 6, p2: 4 }, { p1: 6, p2: 4 }] } };
  yes(/more one-sided than the score: Fritz won 60% of all points \(dominance ratio 2\.10\)\. You may say the score flattered Musetti\./.test(read(factSheet({ m: tight, w, l, rep: null }).text)), read(factSheet({ m: tight, w, l, rep: null }).text));
  yes(!/more one-sided/.test(read(factSheet({ m: M, w, l, rep: null }).text)), 'a 6–4, 6–2 score already says it');
  // founder 2026-12-05: no return figure here (it depends on both players), no praise for the loser's saved break points;
  // a loser broken on every chance is far from clutch; a high unreturned figure stays
  const ms = JSON.parse(JSON.stringify(M.matchStats)); ms.p1.raw['Return:2nd return points won'] = { won: 12, total: 12 }; ms.p2.raw['Service:Break Points Saved'] = { won: 5, total: 7 }; ms.p1.raw['Return:Break Points Converted'] = { won: 3, total: 3 };
  const r2 = read(factSheet({ m: { ...M, matchStats: ms }, w, l, rep: null, card: { p1: { ...FX.card.p1, unreturnedPct: 54 }, p2: FX.card.p2 } }).text);
  yes(!/against the second serve/.test(r2) && r2.includes('54% of the serves of Fritz did not come back.') && !/kept the score close/.test(r2) && r2.includes('Musetti was broken on every break point he faced (3 of 3): far from clutch'), r2);
  yes(!/did not come back/.test(withCard), '41% unreturned is not a standout');
});
await ok('the ATP Finals group stage (founder 2026-11-18): the sheet says which group match it was, and the next group match is never a semi-final', () => {
  const card = (id, date, p1, p2, k1, k2, winner) => ({ id, date, time: '14:00', p1, p2, p1Key: k1, p2Key: k2, tour: 'ATP Finals - Turin', tournamentRound: '', finalScore: winner ? { winner, sets: [{ p1: 6, p2: 2 }, { p1: 7, p2: 6 }] } : null });
  const all = [card('past-1', '2026-11-15', 'A. Zverev', 'R. Jodar', 1, 2, 'p1'), card('past-2', '2026-11-17', 'A. Zverev', 'B. Shelton', 1, 3, 'p1'), card('upcoming-3', '2026-11-19', 'A. Zverev', 'A. Fils', 1, 4, null)];
  const grc = () => roundCode('group stage');
  const t = pathLines(all[1], 'p1', all, grc, false);
  yes(t[0].startsWith('This was a GROUP match, not a knockout match: the second of the 3 group matches of Zverev. He has won 2 of 2.'), t[0]);
  yes(t[1] === 'Next for Zverev: Fils, in another GROUP match. It is not a semi-final, whatever else the sheet says about reaching the semi-finals.', t[1]);
  yes(pathLines(all[0], 'p1', all, grc, false)[0].includes('the first of the 3 group matches'), 'the first group match');
  // a knockout card keeps the plain wording
  { const k = pathLines(M, w, FX.cards, rc, false); eq(k.slice(0, 2), ['Next for Fritz: Tirante in the final.', 'The week of Tirante so far, in round order: beat Tabilo in straight sets (the SF). Introduce him by his LATEST result, never with scores.']); }
  yes(factSheet({ m: all[1], w: 'p1', l: 'p2', rep: null, round: 'group stage', path: t }).text.includes('Zverev beat Shelton 6–2, 7–6 in the group stage.'), 'the result line names the group stage');
});
await ok('refuses first person, a named source, an initial, a question, markdown and a missing "All in all"', () => {
  refuses(GOOD.replace('The second set was a different Fritz:', 'We think the second set was a different Fritz:'), /"we" \/ "our"/);
  eq(check(GOOD.replace('The second set was a different Fritz:', 'I think the second set was a different Fritz:')).failures, [], 'round 8b: the first person singular is the founder\'s voice');
  refuses(GOOD.replace('He ended with', 'According to the data he ended with'), /names a source/);
  refuses(GOOD.replace('Fritz beat Musetti', 'Fritz beat L. Musetti'), /initial/);
  refuses(GOOD.replace('Fritz won it with his serve.', 'Did Fritz win it with his serve?'), /question mark/);
  refuses(GOOD.replace('The first set was', '**The first set** was'), /markdown/);
  // founder 2026-11-15: the ending is not always "All in all"
  eq(check(GOOD.replace('All in all, a', 'In the end, a')).failures, []);
});

console.log('the writer loop');
await ok('a text that fails is sent back once with the reasons; a second failure is "failed-check" and nothing is published', async () => {
  const calls = [];
  const r1 = await composeReport(SHEET, { surnames: SUR, writer: async (s, f) => { calls.push(f); return { status: 'ok', text: f ? GOOD : GOOD.replace('9.4', '9.6') }; } });
  eq([r1.status, r1.tries, calls.length], ['ok', 2, 2]); yes(calls[1].some((x) => /9\.6/.test(x)), 'the reasons are sent back');
  const r2 = await composeReport(SHEET, { surnames: SUR, writer: async () => ({ status: 'ok', text: GOOD.replace('9.4', '9.6') }) });
  eq([r2.status, r2.tries, r2.text], ['failed-check', 2, undefined]);
  eq((await composeReport(SHEET, { apiKey: null })).status, 'no-key');
  // founder 2026-12-02: Grand Slam reports by Fable 5.2, every other by the default model
  { const seen = []; const fetchFn = async (u, o) => { seen.push(JSON.parse(o.body).model); return { ok: true, json: async () => ({ content: [{ type: 'text', text: GOOD }], usage: { input_tokens: 1, output_tokens: 1 } }) }; };
    await composeReport({ ...SHEET, slam: true }, { apiKey: 'k', fetchFn, surnames: SUR }); await composeReport(SHEET, { apiKey: 'k', fetchFn, surnames: SUR });
    eq([seen[0], seen[seen.length - 1]], ['claude-opus-5-5', 'claude-opus-5-5'], 'founder 2026-12-07: Opus 5.5 for every report, Grand Slams included');
    eq(factSheet({ m: { ...M, tour: 'ATP US Open' }, w, l, rep: null, shard: FX.pbp, round: 'semi-finals', card: FX.card, quotes: QUOTES, path: [] }).slam, true);
    eq(SHEET.slam, false, 'an ATP Finals card is not a Slam'); }
});
await ok('the writer\'s comma before "but" reaches the report unchanged (round 8b)', async () => {
  const r = await composeReport(SHEET, { surnames: SUR, writer: async () => ({ status: 'ok', text: GOOD.replace('and that was enough to take it', ', but that was enough to take it').replace(' , but', ', but') }) });
  eq([r.status, r.tries], ['ok', 1]); yes(/, but that was enough/.test(r.text));
});
await ok('assemble: the physical paragraph goes before the verdict, the closing lines last', () => {
  eq(assemble('A.\n\nB.\n\nAll in all, C.', ['Physically, it is something to follow.', 'X took a medical timeout.'], ['R1', 'R2']), 'A.\n\nB.\n\nPhysically, it is something to follow. X took a medical timeout.\n\nAll in all, C.\n\nR1\n\nR2');
});

console.log('the builder');
const mk = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-'));
  fs.writeFileSync(path.join(d, 'matches.json'), JSON.stringify(Object.fromEntries(FX.cards.map((c, i) => [i, c]))));
  fs.mkdirSync(path.join(d, 'pbp')); fs.writeFileSync(path.join(d, 'pbp', '12179838.json'), JSON.stringify(FX.pbp));
  fs.mkdirSync(path.join(d, 'news-quotes'));
  fs.writeFileSync(path.join(d, 'news-quotes', '1681-2026.json'), JSON.stringify({ items: FX.quotes }));
  fs.writeFileSync(path.join(d, 'news-quotes', 'match-cards.json'), JSON.stringify({ byMatch: { 12179838: FX.card } }));
  fs.writeFileSync(path.join(d, 'player-index.json'), JSON.stringify({ players: [{ name: 'Jannik Sinner' }] }));
  return d;
};
// the writer of the test: GOOD for the fixture match (or BAD when told), an unusable text for every other match
const run = (d, now, mode, max = '6') => JSON.parse(execFileSync('node', ['-e', `import(${JSON.stringify(path.join(ROOT, 'tools/news-ticker/build-news-ticker.mjs'))}).then(async (m) => {
  const fs = require('node:fs'); let calls = 0;
  const writer = async (sheet) => { calls++; const mine = sheet.text.includes('Fritz beat Musetti'); return { status: 'ok', model: 'test', text: mine ? (${JSON.stringify(mode)} === 'bad' ? ${JSON.stringify(GOOD.replace('9.4', '9.6'))} : (sheet.quotes.length ? ${JSON.stringify(GOOD)} : ${JSON.stringify(GOOD.replace(/ He explained it himself: "[^"]*"/, ''))})) : 'x' }; };
  const s = await m.build({ nowIso: ${JSON.stringify(now)}, times: null, apiKey: null, writer: ${JSON.stringify(mode)} === 'off' ? null : writer });
  console.log(JSON.stringify({ calls, composed: s.composed || 0, failed: s.composeFailed || 0, reportsComposed: s.reportsComposed || 0, revised: s.revised, added: s.added }));
})`, '--', '--dir', d], { cwd: d, encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: '', NEWS_COMPOSE_MAX_CALLS: max } }).trim().split('\n').pop());
const item = (d, ek) => JSON.parse(fs.readFileSync(path.join(d, 'news-ticker', '1681-2026.json'), 'utf8')).items.find((x) => x.id === 'report-' + ek);

await ok('a report that passes the check is published: the written text, then the closing lines; it is written once', () => {
  const d = mk(), a = run(d, '2026-11-13T19:00:00.000Z', 'good'), it = item(d, '12179838');
  yes(it.text.startsWith('Fritz beat Musetti 6–4, 6–2 in the SF to reach the final.'), it.text.slice(0, 80));
  yes(/\n\nFritz: performance rating 9\.4 \| W: 26 \/ UE: 12 \| DR: 2\.10\n\nMusetti: performance rating 7\.8/.test(it.text), 'closing lines last');
  eq([it.composed.status, it.composed.version, it.composed.runs], ['ok', COMPOSE_VERSION, 1]);
  const b = run(d, '2026-11-13T19:10:00.000Z', 'good');
  eq([b.calls, b.revised, b.added], [0, 0, 0], 'same facts: no second call, nothing revised');
  yes(a.calls >= 2);
});
await ok('a report that fails the check shows the result line only, and the same facts are not sent again', () => {
  const d = mk(); run(d, '2026-11-13T19:00:00.000Z', 'bad');
  const it = item(d, '12179838');
  yes(it.text.startsWith('Fritz beat Musetti'), it.text.slice(0, 80)); yes(!it.text.includes('9.6'));
  eq(it.composed.status, 'failed-check'); yes(it.composed.failures.some((f) => /9\.6/.test(f)));
  eq(run(d, '2026-11-13T19:10:00.000Z', 'bad').calls, 0);
  const off = mk(); run(off, '2026-11-13T19:00:00.000Z', 'off');
  // founder 2026-11-26: a report that could not be written is the result line only, never the list of percentages
  eq(it.text.split('\n\n')[0], 'Fritz beat Musetti 6-4, 6-2 in the semi-finals.', 'the result line alone');
  yes(!/%|serve quality/.test(it.text.split('\n\n')[0]) && it.text.split('\n\n').slice(1).every((p) => /^(Fritz|Musetti): /.test(p)), 'no stat sentence, only the closing lines the page hides');
  yes(/unreturned serves/.test(item(off, '12179838').text), 'control: with the writer off altogether the template report is unchanged');
});
await ok('a report is written ONCE: a later quote never writes it again (founder 2026-11-15)', () => {
  const d = mk(); run(d, '2026-11-13T19:00:00.000Z', 'good');
  const q = { ...FX.quotes[0], id: 'quote-new', text: 'This is a new sentence he said about the match afterwards, long enough to count.' };
  fs.writeFileSync(path.join(d, 'news-quotes', '1681-2026.json'), JSON.stringify({ items: FX.quotes.concat(q) }));
  eq(run(d, '2026-11-13T20:00:00.000Z', 'good').calls, 0, 'a new quote one hour later: no call');
  eq(item(d, '12179838').composed.runs, 1);
});
await ok('before the report is written the item is the result line and the closing lines, with no paid call; at 75 minutes it is written', () => {
  const d = mk();
  const start = Date.parse(`${M.date}T${M.time}:00+01:00`);   // the card's Berlin start (CET in November)
  const early = run(d, new Date(start + 20 * 60000).toISOString(), 'good');
  const it = item(d, '12179838');
  if (it) { yes(!it.composed, 'no report yet'); yes(it.text.split('\n\n').length <= 3 && /performance rating/.test(it.text), it.text); }
  const mineEarly = early.calls;
  const later = run(d, new Date(start + 76 * 60000).toISOString(), 'good');
  yes(later.calls >= 1 && item(d, '12179838').composed && item(d, '12179838').composed.runs === 1, `written at 76 minutes (calls ${mineEarly} then ${later.calls})`);
});
await ok('a report waits for the player\'s words: no quote on file = not written before 300 minutes; written without one, it is written again ONCE when a quote arrives (founder 2026-11-17)', () => {
  const d = mk(), qf = path.join(d, 'news-quotes', '1681-2026.json'), start = Date.parse(`${M.date}T${M.time}:00+01:00`), at = (min) => new Date(start + min * 60000).toISOString();
  fs.writeFileSync(qf, JSON.stringify({ items: FX.quotes.filter((q) => String(q.eventKey) !== '12179838') }));
  run(d, at(120), 'good');
  yes(!item(d, '12179838').composed, 'two hours after the start and no quote: still the result line');
  run(d, at(120 + 300), 'good');
  const first = item(d, '12179838');
  yes(first.composed && first.composed.runs === 1 && !/"/.test(first.composed.body), 'after 300 minutes it is written without a quote');
  eq(run(d, at(120 + 330), 'good').calls, 0, 'nothing new: not written again');
  fs.writeFileSync(qf, JSON.stringify({ items: FX.quotes }));
  run(d, at(120 + 360), 'good');
  const second = item(d, '12179838');
  yes(second.composed.runs === 2 && /"/.test(second.composed.body), 'the quote arrived: written again, now with it');
  fs.writeFileSync(qf, JSON.stringify({ items: FX.quotes.concat({ ...FX.quotes[0], id: 'quote-late', text: 'One more sentence he said about this match a little later, long enough to count.' }) }));
  run(d, at(120 + 420), 'good');
  eq(item(d, '12179838').composed.runs, 2, 'a report that has its quote is never written again');
});
await ok('a report of the older version is written again once while its match is recent, and keeps its published text when it is not', () => {
  const d = mk(); run(d, '2026-11-13T19:00:00.000Z', 'good');
  const f = path.join(d, 'news-ticker', '1681-2026.json'), age = (v, txt) => { const j = JSON.parse(fs.readFileSync(f, 'utf8')); for (const x of j.items) if (x.composed) { x.composed.version = v; if (txt && x.id === 'report-12179838') { x.text = txt; x.baseText = txt; x.composed.body = txt; x.sourceHash = 'old'; } } fs.writeFileSync(f, JSON.stringify(j)); };
  age(COMPOSE_VERSION - 1, 'OLD TEXT as published');
  yes(run(d, '2026-11-14T19:00:00.000Z', 'good').calls >= 1, 'one day later: written again under the new version');
  eq(item(d, '12179838').composed.version, COMPOSE_VERSION); yes(item(d, '12179838').text.startsWith('Fritz beat Musetti'));
  age(COMPOSE_VERSION - 1, 'OLD TEXT as published');
  // a week later the older-version report keeps its text; only reports that were NEVER written (the model was not reachable) are still written
  const late = run(d, '2026-11-20T19:00:00.000Z', 'good').calls;
  yes(late > 0 && late <= 4, 'a report that never got its written version is written within two weeks, at most 4 a run');
  eq(item(d, '12179838').text, 'OLD TEXT as published', 'and the published text of the older version stays');
  age(COMPOSE_VERSION - 1, 'OLD TEXT as published');
  eq(run(d, '2026-12-05T19:00:00.000Z', 'good').calls, 0, 'after two weeks nothing is written any more');
});
await ok('a run writes at most NEWS_COMPOSE_MAX_CALLS reports and keeps 2 of them for fresh matches (the rest wait for the next run)', () => {
  const d = mk();
  eq(run(d, '2026-11-13T19:00:00.000Z', 'good', '1').calls, 1, 'three finished matches, one slot');
  const e = mk();   // five days later every match is old: with 2 slots, both are kept for fresh matches
  eq(run(e, '2026-11-18T19:00:00.000Z', 'good', '2').calls, 0);
});

// ---- match notes (founder 2026-11-26) ----
console.log('\nmatch notes');
await ok('a note is kept only when its words were heard, names one of the two players and carries no number of its own', async () => {
  const { notesCheck, notesFromCommentary } = await import('./news-ticker/ttv-interviews.mjs');
  const T = 'and that is a huge forehand down the line from Alcaraz at four all in the second set. Tiafoe calls for the physio, some strapping on that left thigh.';
  const good = { player: 'Alcaraz', heading: 'forehand', tone: 'good', note: 'Alcaraz hurt him with the forehand down the line.', set: 2, games: '4-4', heard: 'huge forehand down the line from Alcaraz' };
  const r = notesCheck([good, { ...good, heard: 'he looked very nervous out there' }, { ...good, note: 'Alcaraz hit 12 aces in the set.' }, { ...good, player: 'Medvedev' }, { ...good, heading: 'luck' }, { ...good, note: 'The commentators liked his forehand a lot.' }], T, ['Alcaraz', 'Tiafoe']);
  eq(r.notes.length, 1); eq(r.notes[0].games, '4-4');
  eq(r.dropped.map((d) => d.why.split(';')[0]), ['not heard in the transcript', 'number 12 not in the transcript', 'player', 'heading', 'wording']);
  // tightened rules: the player it is filed under, no score, the body as an event with a name
  const T2 = T + ' and that is the first set to Alcaraz six two. He does not look right physically out there today.';
  const h1 = 'huge forehand down the line from Alcaraz', why = (n) => (notesCheck([{ ...good, heard: h1, ...n }], T2, ['Alcaraz', 'Tiafoe']).dropped[0] || { why: 'KEPT' }).why;
  eq(why({ player: 'Tiafoe', note: 'Alcaraz hurt him with the forehand again.' }).split('; ')[0], 'does not start with the player it is filed under');
  eq(why({ heading: 'turning point', note: 'Alcaraz won the opening set in a one-sided display.' }), 'a score or a result, which we already hold');
  eq(why({ heading: 'body', tone: 'bad', note: 'Alcaraz looked physically below his best today.' }), 'the body: an event with his name only, never a judgement');
  eq(why({ player: 'both', heading: 'body', note: 'Both players needed a medical time out.' }), '"both" is for the conditions only');
  eq(why({ player: 'Tiafoe', heading: 'body', tone: 'bad', note: 'Tiafoe had his left thigh strapped by the physio.', heard: 'some strapping on that left thigh' }), 'KEPT');
  eq(why({ player: 'Tiafoe', heading: 'body', tone: 'bad', note: 'Tiafoe vomited more than once during the match.', heard: 'some strapping on that left thigh' }), 'KEPT', 'vomiting is a body event (US Open 2026)');
  { const { keepBodyEvent } = await import('./news-ticker/ttv-interviews.mjs');
    eq(keepBodyEvent('Djokovic vomited several times during the match and struggled to move.'), 'Djokovic vomited several times during the match.');
    const r2 = notesCheck([{ ...good, player: 'Tiafoe', heading: 'body', tone: 'bad', note: 'Tiafoe vomited several times and struggled to move.', heard: 'some strapping on that left thigh' }], T, ['Alcaraz', 'Tiafoe']);
    eq(r2.notes.map((x) => x.note), ['Tiafoe vomited several times.'], 'the event is kept, the judgement cut (Navone d. Djokovic, Opus run 2026-12-02)'); }
  eq(why({ heading: 'net', note: 'Alcaraz produced a delicate touch shot on a big point.' }), 'one shot or one point: noise');
  eq(why({ heading: 'serve', note: 'Alcaraz opened with a strong service game and kept that level.' }), 'KEPT', 'a service game is not one shot');
  eq(why({ heading: 'highlight', note: 'Alcaraz broke with a forehand winner down the line.' }), 'KEPT', 'a highlight at a key moment');
  eq(why({ heading: 'highlight', note: 'Alcaraz got his first break of the match with a forehand pass.' }), 'KEPT', 'the first break is a key moment (Alcaraz d. Faria)');
  { const T3 = 'Tiafoe took an off-court medical timeout after falling behind 0-3 in the third set';
    eq(notesCheck([{ player: 'Tiafoe', heading: 'body', tone: 'bad', note: 'Tiafoe took a medical timeout after falling behind 0-3 in the third set.', heard: T3 }], T3, ['Alcaraz', 'Tiafoe']).notes.length, 1, 'a body event keeps its moment'); }
  eq(why({ player: 'Tiafoe', heading: 'body', tone: 'neutral', note: 'Tiafoe played with strapping on his thigh after an injury layoff.', heard: 'some strapping on that left thigh' }), 'KEPT', 'injury is a fact');
  eq(why({ heading: 'highlight', note: 'Alcaraz hit a lovely forehand winner down the line.' }), 'a highlight is a point at a key moment (a break, a set point, a match point)');
  // weak spots of the Paris round (2026-11-26): a body judgement under another heading; an unclear "he" given to the wrong player
  eq(why({ heading: 'movement', tone: 'bad', note: 'Alcaraz did not move with his usual spring.' }), 'a judgement on his body under another heading');
  eq(why({ heading: 'serve', tone: 'bad', note: 'Alcaraz looked tired on serve late in the set.' }), 'a judgement on his body under another heading');
  eq(why({ heading: 'forehand', tone: 'bad', note: 'Alcaraz struggled with his forehand timing.' }), 'KEPT', 'struggling with a shot is not the body');
  eq(why({ player: 'Tiafoe', heading: 'serve', note: 'Tiafoe served big in the second set.', heard: 'huge forehand down the line from Alcaraz' }), 'the words it rests on name the other player');
  eq(why({ player: 'Tiafoe', heading: 'body', tone: 'bad', note: 'Tiafoe had his left thigh strapped by the physio.', heard: 'Tiafoe calls for the physio, some strapping' }), 'KEPT', 'his own name in the words');
  // false positives measured on Paris 2026: a shot that hurt the opponent; a note that names the other player it is about
  eq(why({ heading: 'backhand', note: 'Alcaraz hurt Tiafoe again and again with his backhand.' }), 'KEPT', 'hurting the opponent is a shot');
  eq(why({ heading: 'tactics', note: 'Alcaraz used the drop shot to drag Tiafoe forward.', heard: 'Tiafoe calls for the physio, some strapping' }), 'KEPT', 'the note names the other player it is about');
  const reply = async () => ({ ok: true, json: async () => ({ content: [{ type: 'text', text: JSON.stringify({ notes: [good] }) }], usage: { input_tokens: 10, output_tokens: 5 } }) });
  const n = await notesFromCommentary(T, ['Alcaraz', 'Tiafoe'], 'k', reply);
  eq([n.status, n.notes.length, n.usage.input], ['ok', 1, 10]);
  eq((await notesFromCommentary(T, ['Alcaraz', 'Tiafoe'], '')).status, 'no-key');
});
await ok('on the sheet: the moment only when our own records back it, a note our numbers contradict is dropped, a pattern needs two earlier matches', async () => {
  const { notesForSheet, noteVerdict, noteMoment } = await import('./news-ticker/compose.mjs');
  const m = { p1: 'C. Alcaraz', p2: 'F. Tiafoe', finalScore: { winner: 'p1', sets: [{ p1: 6, p2: 2 }, { p1: 6, p2: 4 }] },
    matchStats: { p1: { 'Service:1st serve points won': 82, 'Service:1st serve percentage': 70, 'Points:Return Points Won': 44 }, p2: { 'Service:1st serve points won': 60, 'Service:1st serve percentage': 50, 'Points:Return Points Won': 25 } } };
  const shard = { sets: [{ games: [] }, { games: [{ score: '4 - 4' }] }] };
  eq(noteMoment({ set: 2, games: '4-4' }, m, shard), 'at 4–4 in the second set');
  eq(noteMoment({ set: 2, games: '5-5' }, m, shard), 'in the second set', 'a score our point log never reached is not printed');
  eq(noteMoment({ set: 2, games: '5-3' }, m, shard), 'in the second set', 'an uneven score does not say who led');
  eq(noteMoment({ set: 3 }, m, shard), '', 'a set the match did not have');
  eq(noteVerdict({ heading: 'serve', tone: 'good' }, m.matchStats.p1, null), 'the numbers agree');
  eq(noteVerdict({ heading: 'serve', tone: 'good' }, m.matchStats.p2, null), 'contradicted');
  eq(noteVerdict({ heading: 'return', tone: 'bad' }, m.matchStats.p1, null), 'contradicted');
  eq(noteVerdict({ heading: 'forehand', tone: 'good' }, {}, { fhWinners: 14, fhUnforced: 6 }), 'the numbers agree');
  eq(noteVerdict({ heading: 'nerves', tone: 'bad' }, m.matchStats.p1, null), 'not checked');
  const notes = [{ player: 'Alcaraz', heading: 'serve', tone: 'good', note: 'Alcaraz served very well.', set: 2, games: '4-4' }, { player: 'Tiafoe', heading: 'serve', tone: 'good', note: 'Tiafoe served well.' }, { player: 'Tiafoe', heading: 'body', tone: 'bad', note: 'Tiafoe had his thigh strapped.' }];
  const old = (opp) => ({ opponent: opp, round: 'the group stage', notes: [{ player: 'Alcaraz', heading: 'serve', tone: 'good', note: 'His serve was strong.' }, { player: opp, heading: 'body', tone: 'bad', note: 'not about him' }] });
  const r = notesForSheet({ m, w: 'p1', l: 'p2', notes, shard, earlier: [old('Medvedev'), old('Cobolli')] });
  eq(r.seen, ['Alcaraz · serve · at 4–4 in the second set: Alcaraz served very well. [our numbers agree]', 'Tiafoe · body: Tiafoe had his thigh strapped.']);
  eq(r.dropped.length, 1);
  eq(r.earlier, ['Against Medvedev (the group stage): serve — His serve was strong.', 'Against Cobolli (the group stage): serve — His serve was strong.', 'Pattern: the serve of Alcaraz was a strength in this match and in 2 of his earlier matches here.']);
  yes(!notesForSheet({ m, w: 'p1', l: 'p2', notes, shard, earlier: [old('Medvedev')] }).earlier.some((x) => /^Pattern/.test(x)), 'one earlier match is not a pattern');
  // a set the loser won: all his good notes of that set reach the sheet, marked; the winner's lapse there is a remark
  const m3 = { ...m, finalScore: { winner: 'p1', sets: [{ p1: 3, p2: 6 }, { p1: 6, p2: 3 }, { p1: 7, p2: 6 }] }, matchStats: {} };
  const n3 = [{ player: 'Tiafoe', heading: 'forehand', tone: 'good', note: 'Tiafoe struck his forehand hard.', set: 1 }, { player: 'Tiafoe', heading: 'tactics', tone: 'good', note: 'Tiafoe kept the ball deep.', set: 1 },
    { player: 'Tiafoe', heading: 'serve', tone: 'good', note: 'Tiafoe served big.', set: 1 }, { player: 'Alcaraz', heading: 'net', tone: 'bad', note: 'Alcaraz missed easy volleys when he was broken.', set: 1 },
    { player: 'Tiafoe', heading: 'nerves', tone: 'bad', note: 'Tiafoe got tight.', set: 3 }, { player: 'Tiafoe', heading: 'movement', tone: 'bad', note: 'Tiafoe slowed down.', set: 3 }, { player: 'Tiafoe', heading: 'return', tone: 'bad', note: 'Tiafoe missed returns.', set: 3 }];
  const s3 = notesForSheet({ m: m3, w: 'p1', l: 'p2', notes: n3 }).seen;
  eq(s3.filter((x) => /\[why Tiafoe won the first set\]$/.test(x)).length, 3, 'every good note of the set he won');
  yes(s3.some((x) => /^Alcaraz · net · in the first set: .*\[a remark on the set Alcaraz lost, never "the reason" he lost it\]$/.test(x)));
  eq(s3.filter((x) => /^Tiafoe/.test(x)).length, 5, 'and at most two other notes about the loser');
  // founder 2026-12-02: a highlight (one point at a key moment, with its detail) only for the winner, at most one, only when little else
  const hlW = { player: 'Alcaraz', heading: 'highlight', tone: 'good', note: 'Alcaraz broke in the seventh game with a 95 mph forehand winner.' };
  const hlL = { player: 'Tiafoe', heading: 'highlight', tone: 'good', note: 'Tiafoe saved a set point with an overhead winner.' };
  const few = notesForSheet({ m, w: 'p1', l: 'p2', notes: [hlW, hlL, notes[0]] });
  yes(few.seen.some((x) => /highlight: Alcaraz broke/.test(x)), 'the winner highlight reaches a sheet with little else');
  eq(few.highlightMust, '95', 'its detail must be told');
  eq(notesForSheet({ m, w: 'p1', l: 'p2', notes: [{ ...hlW, note: 'Alcaraz got his first break of the match with a forehand pass.' }, notes[0]] }).highlightMust, 'forehand pass', 'the shot itself, not a lone wing');
  yes(!few.seen.some((x) => /overhead/.test(x)) && few.dropped.some((d) => /loser/.test(d.why)), 'the loser highlight is noise');
  const many = [1, 2, 3, 4].map((i) => ({ player: 'Alcaraz', heading: 'tactics', tone: 'good', note: `Alcaraz kept the pressure on in stretch ${i}.` }));
  yes(notesForSheet({ m, w: 'p1', l: 'p2', notes: [hlW, ...many] }).seen.some((x) => /highlight: Alcaraz broke/.test(x)), 'how he broke is always told, even when the match has more to tell');
  const mp = { player: 'Alcaraz', heading: 'highlight', tone: 'good', note: 'Alcaraz won match point by chasing down a drop volley.' };
  yes(!notesForSheet({ m, w: 'p1', l: 'p2', notes: [mp, ...many] }).seen.some((x) => /highlight/.test(x)), 'a match-point highlight only when the match has little else');
  yes(notesForSheet({ m, w: 'p1', l: 'p2', notes: [mp, notes[0]] }).seen.some((x) => /highlight: Alcaraz won match point/.test(x)), 'and told when it does');
  // founder 2026-12-04: rain / a closed roof / a stoppage always reaches the sheet and must be told
  const rain = { player: 'both', heading: 'conditions', tone: 'neutral', note: 'Rain arrived just under an hour in and the roof was closed for the rest of the match.' };
  const crowded = Array.from({ length: 12 }, (_, i) => ({ player: 'Alcaraz', heading: 'tactics', tone: 'good', note: `Alcaraz pressed in stretch ${i}.` }));
  const rs = notesForSheet({ m, w: 'p1', l: 'p2', notes: [...crowded, rain] });
  yes(rs.seen.some((x) => /roof was closed.*must be in the report/.test(x)) && rs.interruptionMust, 'reaches a full sheet, marked must-tell');
  const crowd = { player: 'both', heading: 'conditions', tone: 'neutral', note: 'A lively crowd filled the stadium.' };
  yes(!notesForSheet({ m, w: 'p1', l: 'p2', notes: [crowd, notes[0]] }).interruptionMust, 'other conditions stay optional');
  yes(checkComposed(GOOD, { ...SHEET, interruptionMust: true }, { surnames: SUR }).failures.some((f) => /roof \/ stoppage on the sheet is not told/.test(f)), 'left out: refused');
  yes(!checkComposed(GOOD.replace('All in all,', 'Rain closed the roof after the second set. All in all,'), { ...SHEET, interruptionMust: true }, { surnames: SUR }).failures.some((f) => /stoppage/.test(f)), 'told: passes');
});

await ok('physical (founder 2026-12-02): a body event seen in the match is told, with his own words, and the report must tell it', async () => {
  const { physicalParagraph } = await import('./news-ticker/compose.mjs');
  const m = { p1: 'M. Navone', p2: 'N. Djokovic', p1Key: 949, p2Key: 1905 };
  const q = [{ playerId: '1905', topic: 'On his physical condition', text: 'Yeah, the back just gave up in the end and shoulder, and I could not close it out.' }];
  const ph = physicalParagraph(m, [], { winner: 'p1', quotes: q, bodyNotes: [{ player: 'Djokovic', heading: 'body', note: 'Djokovic vomited more than once during the match.' }] });
  yes(ph.facts.some((f) => /Seen in the match: Djokovic vomited/.test(f) && /his own words/.test(f)), ph.facts.join(' | '));
  eq(ph.must, ['vomited']);
  const sh = { ...SHEET, physicalMust: ['vomited'] };
  yes(checkComposed(GOOD, sh, { surnames: SUR }).failures.some((f) => /physical news is not told/.test(f)), 'not told: refused');
  yes(!checkComposed(GOOD.replace('All in all,', 'Physically, it is something to follow: Fritz vomited twice. All in all,'), sh, { surnames: SUR }).failures.some((f) => /physical news/.test(f)), 'told: passes');
  yes(checkComposed(GOOD, { ...SHEET, highlightMust: '95' }, { surnames: SUR }).failures.some((f) => /highlight on the sheet is not told/.test(f)), 'a highlight left out is refused');
  // founder 2026-12-05: the ratio may be told when the sheet gives it; a sheet without it still refuses it
  { const noDr = { ...SHEET, text: SHEET.text.replace(/[^\n]*dominance ratio[^\n]*\n?/gi, '') };
    yes(checkComposed(GOOD.replace('All in all,', 'He finished with a dominance ratio of 1.63. All in all,'), noDr, { surnames: SUR }).failures.some((f) => /dominance ratio" in the text but not on the sheet/.test(f)), 'not on the sheet: refused');
    yes(!checkComposed(GOOD.replace('All in all,', 'He finished with a dominance ratio of 2.10. All in all,'), SHEET, { surnames: SUR }).failures.some((f) => /dominance ratio" in the text/.test(f)), 'on the sheet: allowed'); }
  // 2026-12-03: "fast court" is the sheet's "plays fast" said another way; with no such line it stays refused
  const fastSheet = { ...SHEET, lines: [...(SHEET.lines || []), 'The court in Brisbane plays fast (our court-speed reading).'], text: SHEET.text + '\nThe court in Brisbane plays fast (our court-speed reading).' };
  const fastText = GOOD.replace('All in all,', 'It suited him on a fast court. All in all,');
  yes(!checkComposed(fastText, fastSheet, { surnames: SUR }).failures.some((f) => /fast court/.test(f)), 'plays fast on the sheet: passes');
  yes(checkComposed(fastText, SHEET, { surnames: SUR }).failures.some((f) => /fast court/.test(f)), 'nothing on the sheet: refused');
  eq(physicalParagraph(m, [], { bodyNotes: [] }).facts, [], 'nothing seen, nothing told');
});

await ok('a team event final is not a title (Medvedev Brisbane 2026: 22nd, never 23rd)', () => {
  const m = { p1: 'D. Medvedev', p2: 'B. Nakashima', tour: 'ATP Brisbane', date: '2026-01-11' };
  const fin = (d, t) => ({ level: 'atp', round: 'Final', won: true, date: d, tournament: t, eventKey: d });
  const hist = [fin('2021-02-02', 'ATP Cup'), fin('2021-09-12', 'US Open'), fin('2025-10-19', 'Almaty')];
  const line = milestoneLines({ m, w: 'p1', l: 'p2', round: 'Final', histW: hist, histL: [{}], eventKey: 'x' }).find((x) => /title number/.test(x));
  yes(/title number 3 /.test(line || ''), line);
});

await ok('coaching 2026-12-05: the next opponent with their record, a player at home in Hong Kong, a comeback and a possessive kept as notes, a close dominance ratio, the second serve only when it matters', async () => {
  const card = (id, date, p1, p2, k1, k2, winner) => ({ id, date, time: '14:00', p1, p2, p1Key: k1, p2Key: k2, tour: 'ATP Hong Kong', tournamentRound: '', finalScore: winner ? { winner, sets: [{ p1: 6, p2: 2 }, { p1: 6, p2: 3 }] } : null });
  const all = [card('past-1', '2026-01-06', 'Y. Wu', 'F. Marozsan', 1, 2, 'p1'), card('upcoming-2', '2026-01-08', 'A. Rublev', 'Y. Wu', 3, 1, null)];
  const hist = [{ level: 'atp', date: '2024-03-01', oppKey: '3', won: false, round: '1/16-finals', year: '2024' }, { level: 'atp', date: '2025-05-01', oppKey: '3', won: true, round: 'Final', year: '2025', tournament: 'ATP Rome' }, { level: 'atp', date: '2025-06-01', oppKey: '3', won: true, round: 'Qualifying', year: '2025' }, { level: 'chitf', date: '2023-01-01', oppKey: '3', won: true }];
  const t = pathLines(all[0], 'p1', all, () => 'R16', false, hist);
  yes(t.some((x) => x.startsWith('Wu against Rublev on the tour before this week: 1 win, 1 loss; their last meeting: Rome 2025, won by Wu.')), t.join(' | '));
  yes(pathLines(all[0], 'p1', all, () => 'R16', false, [{ level: 'atp', date: '2025-01-01', oppKey: '9', won: true }]).some((x) => /never met/.test(x)), 'no meeting');
  eq(pathLines(all[0], 'p1', all, () => 'R16', false).length, 1, 'no history read: nothing said');
  const home = occasionLines({ m: { p1: 'C. Wong', p2: 'M. Navone', p1Key: 5, p2Key: 6, venue: { city: 'Hong Kong', country: 'HK' }, tour: 'ATP Hong Kong' }, w: 'p1', l: 'p2', countryOf: (k) => (k === 5 ? 'Hong Kong' : 'Argentina') });
  yes(home.some((x) => /Wong was playing at home/.test(x)), home.join(' | '));
  const { notesCheck } = await import('./news-ticker/ttv-interviews.mjs');
  const tr = 'shang is back after foot surgery that kept him out for many months last season and muller found a couple of big returns early to put pressure on kecmanovic serve';
  const r = notesCheck([{ player: 'Shang', heading: 'body', tone: 'neutral', note: 'Shang was back after foot surgery that kept him out for many months last season.', heard: 'shang is back after foot surgery that kept him out' },
    { player: 'Muller', heading: 'return', tone: 'good', note: "Muller found a couple of big returns early to put pressure on Kecmanovic's serve.", heard: 'found a couple of big returns early to put pressure on kecmanovic serve' }], tr, ['Shang', 'Comesana', 'Muller', 'Kecmanovic']);
  eq(r.dropped, [], 'both kept'); eq(r.notes[0].heading, 'comeback', 'the comeback under its own heading');
  const read = (t0) => (t0.split('## OUR READ OF THE MATCH')[1] || '').split('##')[0];
  const ms = JSON.parse(JSON.stringify(M.matchStats)); ms.p1['Points:Return Points Won'] = 36; ms.p1['Points:Service Points Won'] = 66; ms.p2['Points:Return Points Won'] = 34; ms.p2['Points:Service Points Won'] = 64;
  const close = read(factSheet({ m: { ...M, matchStats: ms }, w, l, rep: null }).text);
  yes(/The points were close: dominance ratio Fritz/.test(close) && /Never call the gap clear/.test(close), close);
  const weak = (fin) => { const m2 = JSON.parse(JSON.stringify(M.matchStats)); m2.p1['Service:2nd serve points won'] = 36; m2.p1['Service:1st serve percentage'] = fin; return factSheet({ m: { ...M, matchStats: m2 }, w, l, rep: null }).text; };
  yes(/Something to follow for Fritz: he won only 36%/.test(weak(55)), 'a low first serve in: the second serve matters');
  yes(!/Something to follow for Fritz/.test(weak(70)), 'a high first serve in: few second serves, nothing to say');
});

await ok('coaching round 3 (2026-12-05): no return figure, errors with no rate, a close ratio must be told, a retirement kept and must be told, the speed index', async () => {
  const sh = factSheet({ m: M, w, l, rep: null, shard: FX.pbp, round: 'semi-finals', card: FX.card });
  yes(!/against the (first|second) serve/.test(sh.text), 'no return figure on the sheet');
  const ms = JSON.parse(JSON.stringify(M.matchStats)); ms.p2['Points:Unforced errors'] = 37; ms.p2['Points:Winners'] = 20; ms.p1.raw = { ...(ms.p1.raw || {}), 'Points:Total Points Won': { won: 80, total: 144 } };
  const t2 = factSheet({ m: { ...M, matchStats: ms }, w, l, rep: null }).text;
  yes(/Musetti made 37 unforced errors in 144 points played: error-prone/.test(t2) && !/one every/.test(t2), t2.split('## OUR READ')[1]);
  const close = JSON.parse(JSON.stringify(M.matchStats)); close.p1['Points:Return Points Won'] = 36; close.p1['Points:Service Points Won'] = 66;
  const cs = factSheet({ m: { ...M, matchStats: close }, w, l, rep: null });
  eq(cs.drMust, (36 / 34).toFixed(2), 'the close ratio is a must');
  yes(checkComposed(GOOD, cs, { surnames: SUR }).failures.some((f) => /close dominance ratio/.test(f)), 'refused without it');
  const ret = factSheet({ m: M, w, l, rep: null, notes: [{ player: 'Musetti', heading: 'retirement', tone: 'bad', note: 'Musetti had to retire from the match with an ankle issue.' }] });
  yes(ret.retirementMust && /\[key information: the retirement and its reason must be in the report\]/.test(ret.text), ret.text.split('## SEEN')[1]);
  yes(checkComposed(GOOD, ret, { surnames: SUR }).failures.some((f) => /retirement/.test(f)), 'refused without the retirement');
  const sp = factSheet({ m: { ...M, venue: { city: 'Brisbane', indoor: false }, courtSpeed: { category: 'Fast', speed: 73, abstractSpeedYear: 2026, as2026: 1.15, as2025: 1.23 } }, w, l, rep: null }).text;
  yes(/Abstract court speed: 1\.15; the court plays slower than last year here/.test(sp) && !/out of 100/.test(sp.split('## CONDITIONS')[1].split('\n## ')[0].replace(/never a speed index or "out of 100"/, '')), sp.split('## CONDITIONS')[1]);
});
await ok('coaching round 4 (2026-12-05): never-broken only with the serve, no speed index, no "most recently", no "So", no "in that set", one average, break points once, no wide match point, retirement score', async () => {
  const bad = (t, re) => { const r = checkComposed(t, SHEET, { surnames: SUR }); yes(r.failures.some((f) => re.test(f)), re + ' not caught: ' + JSON.stringify(r.failures)); };
  const okNo = (t, re) => { const r = checkComposed(t, SHEET, { surnames: SUR }); yes(!r.failures.some((f) => re.test(f)), re + ' wrongly caught'); };
  bad(GOOD.replace('All in all,', 'He was never broken. All in all,'), /never broken/);
  okNo(GOOD.replace('All in all,', 'He served particularly well and was never broken. All in all,'), /never broken/);
  bad(GOOD.replace('All in all,', 'The court has a speed index of 73 out of 100. All in all,'), /speed index/);
  bad(GOOD.replace('All in all,', 'They met most recently in Rome. All in all,'), /most recently/);
  bad(GOOD.replace('All in all,', 'So he is through. All in all,'), /opens with "So"/);
  bad(GOOD.replace('All in all,', 'He served well in that set. All in all,'), /in that set/);
  bad(GOOD.replace('All in all,', 'He beat his average and his average again. All in all,'), /average compared more than once/);
  bad(GOOD.replace('All in all,', 'He saved 5 of the 6 he faced (5/6). All in all,'), /told twice/);
  okNo(GOOD.replace('All in all,', 'He saved 5 of the 6 he faced. All in all,'), /told twice/);
  bad(GOOD.replace('All in all,', 'His opponent saved a match point at 5–1. All in all,'), /wide score/);
  okNo(GOOD.replace('All in all,', 'His opponent saved a match point at 5–4. All in all,'), /wide score/);
  { const t = GOOD.replace('All in all,', 'It is his 22nd career title. All in all,');
    yes(checkComposed(t, SHEET, { surnames: SUR }).failures.some((f) => /"career"/.test(f)), 'career with no title count on the sheet passed');
    const ts = { ...SHEET, text: SHEET.text + '\nIn our records this is tour-level title number 22 for him.', lines: [...(SHEET.lines || []), 'In our records this is tour-level title number 22 for him.'] };
    yes(!checkComposed(t, ts, { surnames: SUR }).failures.some((f) => /"career"/.test(f)), 'career refused although the sheet counts the title'); }
  bad(GOOD.replace('All in all,', 'Medvedev broke back but Michelsen still led 2–1. All in all,'), /still led/);
  const rs = { ...SHEET, retiredAt: '2–0' };
  yes(checkComposed(GOOD, rs, { surnames: SUR }).failures.some((f) => /score at the retirement/.test(f)), 'retirement score not required');
  yes(!checkComposed(GOOD.replace('All in all,', 'He retired with the winner leading 2-0. All in all,'), rs, { surnames: SUR }).failures.some((f) => /score at the retirement/.test(f)), 'retirement score wrongly refused');
});
await ok('coaching round 5 (2026-12-06): a semi-final win carries its final number, first final here and first final since', async () => {
  const m = { p1: 'D. Medvedev', p2: 'A. Michelsen', tour: 'ATP Brisbane', date: '2026-01-10' };
  const h = [{ level: 'atp', round: 'Final', tournament: 'ATP Paris', year: 2024, date: '2024-11-03', won: false }, { level: 'atp', round: 'Final', tournament: 'ATP Rome', year: 2023, date: '2023-05-21', won: true }];
  const out = milestoneLines({ m, w: 'p1', l: 'p2', round: 'Semi-finals', histW: h, histL: [] }).join(' | ');
  yes(/final number 3 for Medvedev/.test(out) && /first final at this tournament/.test(out) && /first final since Paris 2024/.test(out), out);
  const out2 = milestoneLines({ m, w: 'p1', l: 'p2', round: 'Semi-finals', histW: [{ ...h[0], tournament: 'ATP Brisbane', date: '2025-11-03' }], histL: [] }).join(' | ');
  yes(!/first final at this tournament/.test(out2) && !/since/.test(out2), out2);
});
await ok('coaching round 6 (2026-12-06): the notes step keeps whole-match judgements, set-long judgements, break moments, serve-outs, own words about the body and numbers said in words', async () => {
  const { notesCheck } = await import('./news-ticker/ttv-interviews.mjs');
  const T = 'kokkinakis grimacing there after that serve but still serving at two hundred kilometres an hour opelka with three forehand passes in that game and he breaks borges moved so well in the first set making him play the extra shot tabilo just looks smooth throughout every part of his game working paul handles the big man really well across the match mensik says today was very tough physically after the quarter final this morning mensik serving for the match at six five leaning on the second serve and baez breaks back';
  const P = ['Kokkinakis', 'Opelka', 'Borges', 'Tabilo', 'Paul', 'Mensik', 'Baez'];
  const n = (player, heading, note, heard) => ({ player, heading, tone: 'neutral', note, heard, set: null, games: null });
  const r = notesCheck([
    n('Kokkinakis', 'serve', 'Kokkinakis was grimacing after serving but still served at around 200 km/h.', 'kokkinakis grimacing there after that serve'),
    n('Opelka', 'turning point', 'Opelka hit three forehand passes in the game where he broke.', 'opelka with three forehand passes in that game'),
    n('Borges', 'movement', 'Borges moved well and made his opponent play an extra shot in the first set.', 'borges moved so well in the first set'),
    n('Tabilo', 'highlight', 'Tabilo looked smooth throughout, with every part of his game working.', 'tabilo just looks smooth throughout every part'),
    n('Mensik', 'body', 'Mensik said the day was very tough physically after his quarter-final that morning.', 'mensik says today was very tough physically'),
    n('Mensik', 'turning point', 'Mensik failed to serve out the match at 6-5, leaning on second serves.', 'mensik serving for the match at six five'),
  ], T, P);
  yes(!r.dropped.length, JSON.stringify(r.dropped));
  const hd = Object.fromEntries(r.notes.map((x) => [x.note.slice(0, 12), x.heading]));
  yes(hd['Kokkinakis w'] === 'body' && hd['Tabilo looke'] === 'overall', JSON.stringify(hd));
  { const r3 = notesCheck([n('Kokkinakis', 'body', 'Kokkinakis was grimacing after serving but still served at around 200 km/h.', 'grimacing after he s serving he s still capable')], 'even though there s a lot of grimacing after he s serving he s still capable of getting up to kind of 200ks on serve', P); yes(!r3.dropped.length, JSON.stringify(r3.dropped)); }
  // still refused: a single point with no moment, a number nobody said
  const r2 = notesCheck([n('Opelka', 'forehand', 'Opelka hit a great forehand pass.', 'opelka with three forehand passes in that game'), n('Paul', 'serve', 'Paul served at 230 km/h.', 'paul handles the big man really well')], T, P);
  yes(r2.dropped.length === 2, JSON.stringify(r2));
});

await ok('coaching round 7 (2026-12-07, Australian Open R1): banned formulas, one stat paragraph, "(!!!)" only after the figure the sheet names, errors per point, the winner\'s physical follow-up, the record lines, three loser notes when the story depends on him', async () => {
  const C = await import('./news-ticker/compose.mjs');
  // the banned formulas, each a mutant of the passing text
  for (const [add, re] of [['He broke for 2–1 to lead by a set.', /to lead by a set/], ['His serve was the base of it all.', /base of it all/], ['He was quite dominant.', /quite dominant/],
    ['He was quite clutch.', /quite clutch/], ['He was at his best when it mattered most.', /mattered most/], ['So it went to the tiebreak.', /so it went to/]])
    refuses(GOOD.replace('All in all,', add + ' All in all,'), re);
  refuses(GOOD.replace('Fritz beat Musetti 6–4, 6–2 in the SF to reach the final.', 'Fritz beat Musetti 6–4, 6–2 in the first round to reach the round of 64.'), /round of 64/);
  refuses(GOOD.replace('All in all,', 'He needed two break points but finally broke. He needed two break points again. All in all,'), /needed X break points" more than once/);
  refuses(GOOD.replace('He ended with a 9.4 serve quality', 'He landed 71% of his first serves, won 81% of those points and 77% behind his second, with a 9.4 serve quality'), /percentages and quality figures/);
  // "(!!!)": refused with no figure on the sheet; required right after the figure the sheet names
  refuses(GOOD.replace('9.4 serve quality', '9.4 serve quality (!!!)'), /no figure far above/);
  const ex = { ...SHEET, exclaim: '9.4' };
  refuses2(GOOD, ex, /not written right after 9\.4/);
  eq(checkComposed(GOOD.replace('9.4 serve quality', '9.4 serve quality (!!!)'), ex, { surnames: SUR }).failures, []);
  // a reservation when no number shows a weakness (Thompson: "it was not perfect" with a 1.53 dominance ratio)
  yes(SHEET.noReservation, 'a clean match');
  refuses(GOOD.replace('All in all,', 'It was not perfect. All in all,'), /not perfect/);
  // the sheet names the most impressive figure: a first-serve figure 9+ points above his average, or 20+ aces; never the second serve
  const rep = (fields) => ({ sentences: ['x'], fields: { standouts: fields } });
  const exOf = (fields) => factSheet({ m: M, w, l, rep: rep(fields) }).exclaim;
  eq(exOf([{ player: 'winner', metric: 'firstWon', value: 88, baseline: 72 }]), null, 'round 8b: a first serve 15+ points above his level is "far above his usual level", no (!!!)');
  // round 8b: (!!!) for a dominance ratio of 4.00+ (Djokovic's 5.33) or 40+ aces, read from the box score
  const msX = (o) => { const c = JSON.parse(JSON.stringify(M.matchStats)); Object.assign(c[w], o); return factSheet({ m: { ...M, matchStats: c }, w, l, rep: null }).exclaim; };
  eq(msX({ 'Points:Return Points Won': 53.3, 'Points:Service Points Won': 90 }), '5.33', 'a 5.33 dominance ratio');
  eq(msX({ 'Points:Return Points Won': 30, 'Points:Service Points Won': 90 }), null, 'a 3.00 dominance ratio is not (!!!)');
  eq(msX({ 'Service:Aces': 41 }), '41 aces', '41 aces');
  eq(exOf([{ player: 'winner', metric: 'firstWon', value: 88, baseline: 78 }]), null, 'round 8: 10 points above is no longer (!!!)');
  eq(exOf([{ player: 'winner', metric: 'firstWon', value: 80, baseline: 74 }]), null, '6 points above his average is not (!!!)');
  eq(exOf([{ player: 'winner', metric: 'secondWon', value: 71, baseline: 51 }]), null, 'the second serve never takes (!!!) (Thompson)');

  eq(exOf([{ player: 'winner', metric: 'aces', value: 21 }]), null, 'round 8: 21 aces is no longer (!!!)');
  eq(exOf([{ player: 'loser', metric: 'firstWon', value: 90, baseline: 70 }]), null, 'never the loser');
  { const c = JSON.parse(JSON.stringify(M.matchStats)); c[w]['Service:Aces'] = 41; yes(/Write "\(!!!\)" right after it/.test(factSheet({ m: { ...M, matchStats: c }, w, l, rep: null }).text)); }
  // unforced errors: news only above 0.22 a point; in a long match a lower count is refused
  const ms3 = JSON.parse(JSON.stringify(M.matchStats)); ms3.p1['Points:Unforced errors'] = 43; ms3.p1['Points:Winners'] = 35; ms3.p2['Points:Unforced errors'] = 67; ms3.p1.raw = { ...(ms3.p1.raw || {}), 'Points:Total Points Won': { won: 140, total: 266 } };
  const long = { ...M, matchStats: ms3, finalScore: { ...M.finalScore, sets: [{ p1: 5, p2: 7 }, { p1: 6, p2: 3 }, { p1: 6, p2: 4 }, { p1: 7, p2: 6 }] } };
  const sl = factSheet({ m: long, w, l, rep: null, bestOf: 5 });
  eq(sl.ueQuiet, [43], '43 errors in 266 points over four sets says nothing; 67 does');
  yes(/Musetti made 67 unforced errors in 266 points played: error-prone/.test(sl.text) && !/Fritz made 43 unforced errors in/.test(sl.text), sl.text.split('## OUR READ')[1]);
  yes(checkComposed(GOOD.replace('All in all,', 'He made 43 unforced errors. All in all,'), { ...SHEET, ueQuiet: [43] }, { surnames: SUR }).failures.some((f) => /under 0\.22 a point/.test(f)), 'refused in a long match');
  eq(factSheet({ m: { ...long, finalScore: M.finalScore }, w, l, rep: null }).ueQuiet, [], 'a short match: no refusal (the founder named Zhang\'s 38 at 0.21)');
  // the winner's physical issue ends on the follow-up line; a retirement gets none
  const body = C.notesForSheet({ m: M, w, l, notes: [{ player: 'Fritz', heading: 'body', tone: 'bad', note: 'Fritz said he felt some pain in his stomach in the last set.' }] });
  yes(body.followMust && /ends exactly "Something to follow up for the next round\."/.test(body.seen[0]), JSON.stringify(body));
  refuses2(GOOD, { ...SHEET, followMust: true }, /Something to follow up for the next round/);
  eq(checkComposed(GOOD.replace('All in all,', 'Fritz felt some pain late on. Something to follow up for the next round.\n\nAll in all,'), { ...SHEET, followMust: true }, { surnames: SUR }).failures.filter((f) => /follow up/.test(f)), []);
  refuses2(GOOD.replace('All in all,', 'Something to follow for Musetti. All in all,'), { ...SHEET, retiredAt: '2–0' }, /follow-up line after a retirement/);
  yes(!C.notesForSheet({ m: M, w, l, notes: [{ player: 'Fritz', heading: 'body', tone: 'good', note: 'Fritz said he had worked hard on his fitness.' }] }).followMust, 'a good body note is no follow-up');
  // three loser notes when he retired or his body is the story; two otherwise
  const ln = (i, h = 'serve') => ({ player: 'Musetti', heading: h, tone: 'bad', note: `Musetti note ${i} about his game.` });
  eq(C.notesForSheet({ m: M, w, l, notes: [1, 2, 3, 4].map((i) => ln(i)) }).seen.length, 2);
  eq(C.notesForSheet({ m: { ...M, retired: true }, w, l, notes: [1, 2, 3, 4].map((i) => ln(i)) }).seen.length, 3);
  eq(C.notesForSheet({ m: M, w, l, notes: [ln(1, 'body'), ln(2), ln(3), ln(4)] }).seen.length, 3);
  // the record lines: few tour-level matches; a clearly weaker record at this Grand Slam; nothing dated after the match
  const AO = { ...M, tour: 'Australian Open', date: '2026-01-18' }, row = (t, won, date = '2025-06-01', extra = {}) => ({ level: 'atp', tournament: t, won, date, round: '1/32-finals', ...extra });
  // round 8b (B8): the tour-level count is news under 10 (Fery's 6); 16 is not, and at a Grand Slam the Slam count speaks instead
  eq(C.recordLines({ m: AO, w, l, histW: [...Array(16)].map((_, i) => row('ATP Rio', i % 2 === 0)), histL: [] }), ['Fritz had played no Grand Slam main-draw matches before this one in our records (0 won): little experience at this level; tie it to the verdict ("a big win for a player with little Grand Slam experience").']);
  const few = [...Array(6)].map((_, i) => row('ATP Rio', i % 2 === 0)).concat([row('ATP Rio', true, '2026-05-01'), row('Australian Open', true, '2026-01-14', { round: 'Qualifying' })]);
  eq(C.recordLines({ m: AO, w, l, histW: few, histL: [] }), ['Fritz had played 6 tour-level main-draw matches (team events not counted) before this one in our records (an inexperienced winner: say it near the top).']);
  const ruud = [...Array(8)].map((_, i) => row('Australian Open', i < 4)).concat([...Array(20)].map((_, i) => row('French Open', i < 14)), [...Array(60)].map(() => row('ATP Halle', true)));
  const rl = C.recordLines({ m: AO, w, l, histW: ruud, histL: [] });
  eq(rl.filter((x) => !x.startsWith("MOMENTUM")), ["Fritz's record at the Australian Open before this match: 4–4, a weaker record than at the other Grand Slams (14–6 together). Use it only when it explains something in this match, in a full sentence of its own, never in the opening and never as an add-on (\"despite his weaker record ...\")."]);
  eq(C.recordLines({ m: AO, w, l, histW: [...Array(8)].map((_, i) => row('Australian Open', i < 5)).concat([...Array(20)].map((_, i) => row('French Open', i < 12)), [...Array(60)].map(() => row('ATP Halle', true))), histL: [] }).filter((x) => !x.startsWith("MOMENTUM")), [], '62% here against 60% elsewhere is no story');
  eq(C.recordLines({ m: { ...M, tour: 'ATP Stockholm' }, w, l, histW: ruud, histL: [] }), [], 'not a Grand Slam: no Slam line');
  // the notes step reads press reports and press conferences; the probe can be given the averages from before the event
  yes(/press-conference answers/.test(fs.readFileSync(path.join(ROOT, 'tools/news-ticker/ttv-interviews.mjs'), 'utf8')));
  yes(/arg\('ratings', null\)/.test(fs.readFileSync(path.join(ROOT, 'tools/news-ticker/compose-probe.mjs'), 'utf8')));
  yes(/\[l\]: null \};   \/\/ founder round 7/.test(fs.readFileSync(path.join(ROOT, 'tools/news-ticker/build-news-ticker.mjs'), 'utf8')), 'the loser is never compared with his average');
  yes(factSheet({ m: AO, w, l, rep: null }).text.includes('Event: Australian Open.'), 'the event is on the sheet ("his final Australian Open" was refused without it)');
  // the founder's own corrected reports are the models
  yes(C.SYSTEM.includes('Cerundolo got better with every set against Dzumhur') && !C.SYSTEM.includes('His first serve was the base of it all'), 'models');
});

await ok('coaching round 8 (2026-12-07): the one H2H join, a follow-up only for a real concern, "clean" / serve praise / "clutch" only on the numbers, the phrase quotas, the scoreboard, the stat paragraph, aces and double faults, quotes that stand alone', async () => {
  const C = await import('./news-ticker/compose.mjs');
  // the head-to-head: never a surname (Zverev's history counted Gilles Muller as Alexandre Muller)
  const m0 = { ...M, date: '2026-01-19' }, nxt = { id: 'n1', date: '2026-01-21', time: '10:00', p1: M.p1, p2: 'A. Muller', p1Key: M.p1Key, p2Key: 374, tournamentRound: 'ATP X - 1/32-finals' };
  const hist = [{ level: 'atp', date: '2018-04-16', tournament: 'Monte Carlo Masters', won: true, opponent: 'G. Muller', oppKey: '' }, { level: 'atp', date: '2025-05-21', tournament: 'Hamburg', won: false, opponent: 'A. Muller', oppKey: '374' }];
  const pl = (mo) => C.pathLines(m0, w, [m0, nxt], () => 'R2', false, hist, mo).join(' ');
  yes(/1 win|0 wins, 1 loss/.test(pl(null)) && /0 wins, 1 loss/.test(pl(null)), 'by key only: the Gilles Muller row is not a meeting: ' + pl(null));
  yes(/2 wins, 1 loss/.test(pl(() => [{ level: 'atp', date: '2024-08-28', won: true, tournament: 'ATP US Open' }, { level: 'atp', date: '2025-04-14', won: true, tournament: 'Munich' }, { level: 'atp', date: '2025-05-21', won: false, tournament: 'Hamburg' }])), 'the one join decides when given');
  // the follow-up line only for a real concern
  const fs1 = (note, tone = 'bad') => C.notesForSheet({ m: M, w, l, notes: [{ player: 'Fritz', heading: 'body', tone, note }] });
  yes(fs1('Fritz said he felt some pain in his stomach in the last set.').followMust, 'pain is a concern');
  for (const n of ['Fritz said it felt good tonight.', 'Fritz said he did not cramp this time.', 'Fritz said the fifth set came down to physical and mental.']) yes(!fs1(n).followMust && /NO follow-up line/.test(fs1(n).seen[0]), n);
  refuses(GOOD.replace('All in all,', 'He said it felt good. Something to follow up for the next round.\n\nAll in all,'), /no real physical concern/);
  // clean, serve praise, clutch: only on the numbers
  refuses2(GOOD.replace('All in all,', 'A very clean performance. All in all,'), { ...SHEET, cleanOk: false }, /"clean"/);
  yes(checkComposed(GOOD.replace('All in all,', 'A very clean performance. All in all,'), { ...SHEET, cleanOk: true }, { surnames: SUR }).failures.every((f) => !/"clean"/.test(f)));
  refuses2(GOOD.replace('All in all,', 'Fritz served very well. All in all,'), { ...SHEET, serveGood: false }, /praise for a serve/);
  refuses2(GOOD.replace('All in all,', 'He was clutch. All in all,'), { ...SHEET, clutchOk: false }, /built on playing better/);
  yes(SHEET.clutchOk === false && /won this by playing better throughout/.test(SHEET.text), 'a 2.10 dominance ratio: not a clutch story');
  const ms4 = JSON.parse(JSON.stringify(M.matchStats)); ms4.p1['Service:1st serve points won'] = 70; ms4.p1['Service:Aces'] = 6;
  yes(factSheet({ m: { ...M, matchStats: ms4 }, w, l, rep: null }).serveGood === false && SHEET.serveGood === true, '70% of first-serve points and 6 aces is no praise; the fixture\'s numbers are');
  // the phrase quotas: once in 10 reports, never two in a row; the writer is told which are taken
  const rec = ['Zverev is into the second round after beating X.'];
  refuses2(GOOD.replace('Fritz beat Musetti 6–4, 6–2 in the SF to reach the final.', 'Fritz is into the second round after beating Musetti 6–4, 6–2.'), { ...SHEET, recent: rec }, /used in one of the last 9 reports/);
  yes(checkComposed(GOOD.replace('Fritz beat Musetti 6–4, 6–2 in the SF to reach the final.', 'Fritz is into the second round after beating Musetti 6–4, 6–2.'), { ...SHEET, recent: [...rec, ...Array(9).fill('x')] }, { surnames: SUR }).failures.every((f) => !/last 9/.test(f)), 'ten reports later it is free again');
  yes(/NOT available here: "is into the second round \/ round of 32 after beating"/.test(C.userMessage({ ...SHEET, recent: rec })), C.userMessage({ ...SHEET, recent: rec }).slice(-300));
  const qr = C.quotaReport(['A is into the second round.', 'x', 'B is into the second round.', ...Array(9).fill('y'), 'C is into the second round.']);
  eq(qr.counts['"is into the second round / round of 32 after beating"'], 3); eq(qr.breaches.length, 1, JSON.stringify(qr));
  // banned outright and sentences that do not make sense
  for (const [add, re] of [['Fritz knows the stakes: "I just played well"', /X knows/], ['Despite his weaker record here, he won.', /Grand Slam record/], ['Musetti was quite error-prone.', /quite error-prone/],
    ['He lost a set with no break in the tiebreak.', /no break in the tiebreak/], ['He came back from one set all.', /one set all/], ['Fritz gave Musetti the first set.', /gave X the first set/],
    ['Watch the double faults.', /without its number/], ['He hit 9 aces.', /9 aces/], ['He made 6 double faults.', /6 double faults/], ['He made no double faults.', /no double faults/]])
    yes(check(GOOD.replace('All in all,', add + ' All in all,')).failures.some((f) => re.test(f)), add + ' -> ' + check(GOOD.replace('All in all,', add + ' All in all,')).failures.join(' | '));
  refuses2(GOOD.replace('All in all,', 'He needed three sets to get past him. All in all,'), { ...SHEET, straightWin: true }, /needed three sets/);
  // the scoreboard and the stat paragraph
  refuses(GOOD.replace('The first set was decided by one break.', 'He held for 1–0, 2–1, 3–2 and 4–3, broke for 5–3 and led 5–4 and 5–1.'), /a scoreboard/);
  refuses(GOOD.replace('He ended with a 9.4 serve quality', 'He hit 18 aces, landed 71% of his first serves, won 81% of those points and had a 9.4 serve quality'), /numbers in one paragraph/);
  // a quote that answers an unseen question
  const sq = { ...SHEET, quotes: [{ id: 'z', speaker: 'Fritz', text: 'Yeah, I think that you\'re right. I served well today.' }] };
  yes(checkComposed(GOOD.replace(/He explained it himself: "[^"]*"/, 'Afterwards, Fritz said: "Yeah, I think that you\'re right."'), sq, { surnames: SUR }).failures.some((f) => /answers a question/.test(f)));
  // the loser's past injury never; little Grand Slam experience; the record lines' new floor
  yes(!C.notesForSheet({ m: M, w, l, notes: [{ player: 'Musetti', heading: 'comeback', tone: 'neutral', note: 'Musetti is back after a plantar fascia injury that kept him out for months.' }] }).seen.length);
  const AO = { ...M, tour: 'Australian Open', date: '2026-01-18' }, row = (tn, won) => ({ level: 'atp', tournament: tn, won, date: '2025-06-01', round: '1/32-finals' });
  const kop = [...Array(37)].map((_, i) => row('ATP Rio', i % 2 === 0)).concat([row('Australian Open', false), row('Wimbledon', true)]);
  eq(C.recordLines({ m: AO, w, l, histW: kop, histL: [] }), ['Fritz had played only 2 Grand Slam main-draw matches before this one in our records (1 won): little experience at this level; tie it to the verdict ("a big win for a player with little Grand Slam experience").'], '39 tour-level matches is not news; 2 at the Slams is');
  eq(C.recordLines({ m: AO, w, l, histW: [...Array(20)].map((_, i) => row('ATP Rio', true)).slice(0, 6).concat([...Array(17)].map(() => row('Davis Cup', true))), histL: [] }).join(' ').includes('Fritz had played 6 tour-level main-draw matches (team events not counted)'), true, 'Davis Cup rubbers are not counted (Vacherot)');
  // the models: no comma before but/and, no (!!!)
  // round 8b: the models are the founder's 16 second-round reports, as he wrote them (commas kept), with no stats lines
  const mods = C.SYSTEM.slice(C.SYSTEM.indexOf('Sixteen Australian Open second-round reports'));
  yes(C.SYSTEM.includes('Sixteen Australian Open second-round reports') && mods.includes('Cerundolo got better with every set against Dzumhur') && mods.includes('Tiafoe beat Comesana') && !/: W: \d+ \/ UE:|\[box score\]/.test(mods), 'the 16 models, no stats lines');
});




await ok('coaching round 8b (2026-12-07, his 16 second-round models): an opinion of his own, the form verdict on two clean wins, the head to head from the winner, the next opponent\'s same-round result, his earlier rounds set against this one, momentum', async () => {
  const C = await import('./news-ticker/compose.mjs');
  const G = GOOD.replace('For me, it was a very convincing win in straight sets.', 'It was a very convincing win in straight sets.');
  refuses(G, /no opinion of your own/);
  eq(check(G.replace('Fritz won it with his serve.', 'What made the difference was his serve.')).failures, [], 'an opinion need not say "I"');
  refuses(GOOD.replace('All in all, a very dominant performance from Fritz.', 'Fritz looks in really good shape and will be difficult to beat this week.'), /form verdict without two clean wins/);
  eq(checkComposed(GOOD.replace('All in all, a very dominant performance from Fritz.', 'Fritz looks in really good shape and will be difficult to beat this week.'), { ...SHEET, formOk: true }, { surnames: SUR }).failures, []);
  refuses(GOOD.replace('who has dropped 1 set this week', 'who has lost all 4 of their meetings'), /can be misread/);
  refuses(GOOD.replace('The first set was decided by one break.', 'The first set was decided by one break, and the difference between the two players was clear.'), /filler/);
  refuses(GOOD.replace('Next is Tirante in the final, who has dropped 1 set this week.', 'Up next: Tirante.'), /next opponent with no view/);
  refuses(GOOD.replace('Next is Tirante in the final, who has dropped 1 set this week.', 'Tirante is next.'), /next opponent with no view/);
  yes(!check(GOOD.replace('Next is Tirante in the final, who has dropped 1 set this week.', 'Tirante is next. He has dropped 1 set this week.')).failures.some((f) => /no view/.test(f)), 'a view after "X is next." passes');
  // B1: no start times (a Grand Slam's past cards): the next opponent's same-day second-round win is in his week, up to his NEXT match
  const cd = (id, date, a, b, ka, kb, sets, st) => ({ id, date, time: null, p1: a, p2: b, p1Key: ka, p2Key: kb, tour: 'ATP Australian Open', finalScore: sets ? { winner: 'p1', sets } : null, matchStats: st || null });
  const box = (rw, sw, bpT, bpW, fin, fw) => ({ 'Points:Return Points Won': rw, 'Points:Service Points Won': sw, 'Service:1st serve percentage': fin, 'Service:1st serve points won': fw, raw: { 'Service:Break Points Saved': { won: bpW, total: bpT } } });
  const s3 = [{ p1: 6, p2: 3 }, { p1: 6, p2: 4 }, { p1: 6, p2: 2 }], s4 = [{ p1: 6, p2: 3 }, { p1: 4, p2: 6 }, { p1: 6, p2: 3 }, { p1: 6, p2: 4 }];
  const all = [cd('past-1', '2026-01-18', 'F. Marozsan', 'A. Rinderknech', 1, 9, s3, { p1: box(45, 75, 0, 0, 70, 80) }), cd('past-2', '2026-01-18', 'D. Medvedev', 'J. De Jong', 2, 8, s4, { p1: box(40, 66, 5, 3, 60, 70) }),
    cd('past-3', '2026-01-21', 'F. Marozsan', 'K. Majchrzak', 1, 7, s3, { p1: box(38, 70, 12, 8, 71, 63) }), cd('past-4', '2026-01-21', 'D. Medvedev', 'Q. Halys', 2, 6, s4, { p1: box(42, 64, 13, 11, 62, 72) }),
    cd('upcoming-5', '2026-01-23', 'D. Medvedev', 'F. Marozsan', 2, 1, null)];
  const pl = pathLines(all[2], 'p1', all, (c) => (c.id.endsWith('1') || c.id.endsWith('2') ? 'R1' : 'R2'), false);
  yes(pl.some((x) => /The week of Medvedev so far, in round order: beat De Jong in 4 sets .*then beat Halys in 4 sets /.test(x)), pl.join('\n'));
  yes(pl.some((x) => /^Medvedev in his latest match \(R2\): beat Halys in four sets \(lost one\), dominance ratio 1\.17, faced 13 break points and saved 11/.test(x)), pl.join('\n'));
  // A2: his earlier round set against this one (no break point faced in R1, 12 here) and no form verdict after a 1.27
  yes(pl.some((x) => x === 'Marozsan in R1 this week: beat Rinderknech in straight sets, dominance ratio 1.80, faced no break point, 70% of first serves in, 80% of first-serve points won.'), pl.join('\n'));
  yes(pl.some((x) => /HIS WEEK, a contrast or a link .*first-serve points won: 80% in R1, 63% here; break points faced: 0 in R1, 12 here/.test(x)), pl.join('\n'));
  yes(!pl.some((x) => /^FORM VERDICT ALLOWED/.test(x)), 'no form verdict after a 1.27 dominance ratio');
  const all2 = all.map((c) => (c.id === 'past-3' ? { ...c, matchStats: { p1: box(48, 78, 1, 1, 70, 80) } } : c));
  yes(pathLines(all2[2], 'p1', all2, () => 'R2', false).some((x) => /^FORM VERDICT ALLOWED: Marozsan/.test(x)), 'two clean wins in a row: the verdict is allowed');
  // B9 momentum: a title earlier this season, from his own rows; nothing for a quiet start
  const AO = { ...M, tour: 'ATP Australian Open', date: '2026-01-20' }, r = (d, rd, won, tn = 'Brisbane') => ({ level: 'atp', tournament: tn, won, date: d, round: rd });
  eq(C.momentumLine(AO, 'Fritz', [r('2026-01-11', 'Final', true), r('2026-01-10', 'Semi-finals', true), r('2025-11-01', '1/16-finals', false, 'Paris')]), 'MOMENTUM (our records): before this event Fritz won the title in Brisbane and reached the semi-finals in Brisbane (2–0 this season). Say it when it explains his form.');
  eq(C.momentumLine(AO, 'Fritz', [r('2026-01-11', '1/16-finals', false)]), null);
});
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
