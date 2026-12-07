// News ticker — the full match report, written automatically (founder 2026-11-14: "the goal is to make it automatic").
//
// The reports the founder wrote by hand tell the match set by set, carry one or two quotes and close on "All in all"
// and the next opponent. This module does the same from stored data:
//
//   1. factSheet()      every fact we hold for the match, as plain lines: result, the breaks of serve in playing order
//                       (point-by-point), the box score per match and per set, the shot numbers, what was seen in the
//                       match, the way to the next round — and the players' own words about this match, word for word.
//   2. composeReport()  a model writes the report from that sheet in the founder's voice.
//   3. checkComposed()  the text is published only when every number, score, name and quotation in it is on the sheet.
//                       One retry with the reasons; a second failure keeps the older report text (template + voice).
//
// The check cannot read meaning. It makes sure nothing NEW enters the text: a number that is not on the sheet, a
// player who is not part of it, a quotation we do not hold, or a word about shots, the body, nerves or conditions
// that no line on the sheet carries. Pipeline only: the key is ANTHROPIC_API_KEY from GitHub Actions secrets.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { strictGame, pbpFacts } from './pbp-facts.mjs';
import { surnameOf, REPORT_MODEL } from './humanise.mjs';
import { wueUsable, foldText, verbatimIn, dominanceRatio } from './news-core.mjs';
import { shotSentences } from './match-cards.mjs';
const require = createRequire(import.meta.url);
const PI = require('../../pbp-integrity.js');

const API_URL = 'https://api.anthropic.com/v1/messages';
export const COMPOSE_VERSION = 4;        // 3 = the short report of the founder's 15 Nov feedback; 4 = the check reads "the trophy" as the title (2026-11-26), so a report that failed under 3 and has no text is tried again
export const MAX_COMPOSE_RUNS = 2;       // a report is written ONCE (founder 2026-11-15); the second run exists only for a report whose first write failed its check
export const COMPOSE_FRESH_HOURS = 36;   // after this, a report that failed its check is no longer tried again
// Written once, when the quotes and the highlights are in (founder 2026-11-15: "Good"): from 45 minutes after the match
// when what was seen in the match is on file, else at 75 minutes with what there is. Until then: the result line.
export const COMPOSE_WAIT_MIN = 45, COMPOSE_WAIT_MAX_MIN = 75;
// A report needs the player's words (founder 2026-11-17: "it needs to have them, so it's not wrong to delay a match
// report"): with no quote on file it waits up to this long; then it is written without one, and written again ONCE if a
// quote arrives later (within COMPOSE_UPGRADE_HOURS).
export const COMPOSE_WAIT_QUOTE_MIN = 300;
export const COMPOSE_UPGRADE_HOURS = 72; // a report of an older version is written again once, only this long after its match
// a report that never got its written version (the model could not be reached: the credit ran out on 21–25 Nov 2026 and the
// ATP Finals final went out as the plain template) is written when the model answers again, while its match data is on file
export const COMPOSE_LATE_HOURS = 14 * 24;
export const MAX_QUOTES = 6, QUOTE_MAX_CHARS = 520, QUOTES_IN_TEXT = 2;
export const WORDS_LONG_MAX = 270;   // the length ASKED for, never a refusal (founder 2026-11-30); 330 until 2026-11-26 (founder: shorter is better); a five-setter or a match that went the distance with a turning point (founder 2026-11-15)
export const WORDS_MIN = 70, WORDS_MAX = 220;   // asked, 250 until 2026-11-26; only WORDS_MIN refuses (founder 2026-11-30)
export const STAT_NUMBERS_MAX = 3;       // founder 2026-11-15: one stat per report; round 7 (2026-12-07): one stat paragraph, never more than 2–3 numbers
export const SHORT_WORDS = 7, SHORT_RUN = 3;   // three sentences of 7 words or fewer in a row read like a machine
export const PHRASES = ['The first set could easily have gone the other way.', 'From there the match turned completely.', 'It was the same story in the second set.', 'That was the moment of the match.',
  'He really struggled behind his second serve.', 'He was clearly the better player from the baseline.', 'He did not see another break point.', 'He got broken straight back.', 'He served it out.',
  'It was not his best return performance.', 'That made the difference in the end.', 'He stayed calm.', 'Credit to him.'];
// a wing is "his best shot" from 10 winners and 1.5 times the other wing; "most of his errors" from 12 and 1.5 times
export const RUN_IN_SET = 4;
export const READ_DR_ONE_SIDED = 1.6, READ_TP_ONE_SIDED = 56, READ_UNRETURNED = 45, READ_LOVE_HOLDS = 3, READ_RETURN_2ND = 70, READ_BP_FACED = 6;
export const DR_STANDS_OUT = 1.5, PERF_STANDS_OUT = 9.0, DOMINANT_DR = 1.8, DOMINANT_PERF = 9.3, DOMINANT_UE_MAX = 15;   // unforced errors join the proof only when they are few and fewer than his winners (18 errors against 17 winners is not "just")
export const WEAK_UE_MIN = 30, WEAK_DF_MIN = 10, WEAK_FIRST_IN = 55, WEAK_SECOND_WON = 45, WEAK_SECOND_IF_FIRST_IN_UNDER = 62;
// the dominance ratio says how clear the win was (founder 2026-12-05: 1.04 is no "clear gap"; a high one is "quite dominant")
export const RETURN_FIGURE = /against the (?:first|second) serve|on return|return points|points on return|returned|return games/i;
export const READ_DR_EVEN = 1.15, READ_DR_DOMINANT = 1.4, ERRORS_RATE_MIN = 30;
export const TIME_LONG_MIN = 165, TIME_SHORT_MIN = 70;   // best of three: from 2h45 the time is told; any match of 70 minutes or less
export const H2H_MIN_MEETINGS = 10, H2H_TOP_RANK = 10;
export const BEST_SHOT_MIN = 10, WEAK_SIDE_MIN = 12, BEST_SHOT_RATIO = 1.5;
// founder coaching round 7 (2026-12-07, Australian Open R1)
export const ERRORS_PER_POINT_MIN = 0.22;   // unforced errors are news only above 0.22 a point (errors ÷ points played); a long match under it: never told
export const TOUR_MATCHES_FEW = 25;         // round 8: 39 is not news (Kopriva, Quinn, Vacherot); was 50
export const SLAM_MATCHES_FEW = 5;          // round 8: under 5 Grand Slam main-draw matches is little experience at this level         // fewer tour-level main-draw matches than this before the match: the sheet gives the count (Spizzirri, Walton)
export const SLAM_RECORD_GAP = 8, SLAM_MIN_HERE = 8, SLAM_MIN_OTHERS = 12;   // a clearly weaker record at this Slam than at the other three (Ruud in Melbourne)
export const EXCLAIM_GAP = 15, EXCLAIM_ACES = 40;   // round 8: "(!!!)" only for something truly exceptional across a whole Slam (40+ aces, a first-serve figure 15+ points above his own average)
// founder coaching round 8 (2026-12-07)
export const ACES_TELL_MIN = 15, DF_TELL_MIN = 10;   // aces and double faults are told only when the number is really impressive (around 20 aces; 10+ double faults)
export const CLEAN_BP_FACED_MAX = 3, CLEAN_UE_MAX = 20;   // "clean" = a dominance ratio of 1.80+, few unforced errors, very few break points faced
export const SERVE_GOOD_FIRST_WON = 78, SERVE_GOOD_ACES = 15, SERVE_GOOD_BP_FACED_MAX = 8;   // "served very well" only on these numbers
export const MOMENT_SCORES_MAX = 6;   // game scores in the text beyond the set and tiebreak scores: 2–3 moments, even in five sets
export const STAT_PARA_MAX = 3;       // numbers in any one paragraph (percentages, aces, double faults, winners, errors, holds to love)
export const QUOTA_WINDOW = 10;       // a listed phrase at most once in any 10 reports of an event, never in two in a row
export const QUOTAS = [[/\b(?:that|this) was the (?:key )?moment\b|\bthe (?:key )?moment of the match\b/i, '"the key moment / the moment of the match"'],
  [/\bwhen his first serve went in,? he was very hard to beat\b/i, '"when his first serve went in, he was very hard to beat"'], [/\bfrom there the match turned\b/i, '"from there the match turned"'],
  [/\bnot the easiest\b/i, '"not the easiest ..."'], [/\b(?:big server|baseliner|counterpuncher|defender|all court|first strike)\b[^.]{0,60}\b(?:so |very |particularly )?effective\b/i, 'the archetype line ("... is so effective ...")'],
  [/\bneeded (?:two|three|four|five) sets to get past\b/i, '"needed N sets to get past"'], [/\bis into the (?:second|third|fourth) round\b/i, '"is into the second round after beating"']];
// a batch check (round 8): every listed phrase in a list of report texts in match order -> { counts, breaches }
export function quotaReport(texts) {
  const counts = {}, breaches = [];
  QUOTAS.forEach(([re, what]) => { const at = texts.map((t, i) => (re.test(String(t)) ? i : -1)).filter((i) => i >= 0); counts[what] = at.length;
    for (let j = 1; j < at.length; j++) if (at[j] - at[j - 1] < QUOTA_WINDOW) breaches.push(`${what} in reports ${at[j - 1] + 1} and ${at[j] + 1}`); });
  return { counts, breaches };
}
export const NOTES_LOSER_MAX_STORY = 3;     // the loser's notes when he retired or the story depends on him (his body), else NOTES_LOSER_MAX
// formulas the founder banned in round 7 (each is refused by the check)
export const BANNED_R7 = [[/\bto lead by (?:a|one|two) sets?\b/i, '"to lead by a set" after a set'], [/\bwas the base of it all\b/i, '"was the base of it all"'],
  [/\bquite dominant\b/i, '"quite dominant": say what the number shows'], [/\bquite clutch\b/i, '"quite clutch": give the break points'], [/\bat his best when it mattered most\b/i, '"at his best when it mattered most"'],
  [/\b(?:went|it went) to another tiebreak\b|\bso it went to\b/i, '"so it went to" / "it went to another tiebreak"'],
  [/\bin straight sets in the (?:first|opening) round\b/i, 'the formula opening "in straight sets in the first round"'], [/\b(?:in the first round|in R1) to reach the round of 64\b/i, '"in the first round to reach the round of 64"']];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const other = (k) => (k === 'p1' ? 'p2' : 'p1');
const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const SET_WORD = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth' };
export const GROUP_CODE = 'the group stage';
const ROUND_CODE = { 'group stage': GROUP_CODE, 'first round': 'R1', 'second round': 'R2', 'third round': 'R3', 'fourth round': 'R4', 'quarter-finals': 'the QF', 'semi-finals': 'the SF', final: 'the final',
  'round of 128': 'R1', 'round of 64': 'the round of 64', 'round of 32': 'the round of 32', 'round of 16': 'the round of 16' };
export const roundCode = (words) => (words ? ROUND_CODE[String(words).toLowerCase()] || String(words) : null);
const hdr = (s) => { const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(String(s || '')); return m ? { p1: +m[1], p2: +m[2] } : null; };
const gamePoint = (sc, k) => { const o = other(k); return (sc[k] === 3 && sc[o] <= 2) || sc[k] === 4; };

// "7-6(2), 6-7(7), 7-5" -> per set the tiebreak score from the set winner's side ("7–2", "9–7"), else null
export function tiebreakScores(finalScore) {
  const parts = String((finalScore && finalScore.display) || '').split(',').map((x) => x.trim());
  return ((finalScore && finalScore.sets) || []).map((s, i) => {
    if (finalScore.tb && finalScore.tb[i]) return `${Math.max(...finalScore.tb[i])}–${Math.min(...finalScore.tb[i])}`;
    const m = /\((\d+)\)/.exec(parts[i] || '');
    if (!m || !((s.p1 === 7 && s.p2 === 6) || (s.p1 === 6 && s.p2 === 7))) return null;
    const lo = +m[1]; return `${Math.max(7, lo + 2)}–${lo}`;
  });
}

// The match in playing order, from the point-by-point shard. Lines only when the whole shard agrees with the final
// score (pbpFacts); break points, set points and match points only from games whose point list is complete (strict).
// Where the match stands after a set (founder 2026-11-15: "the reader always knows who is ahead and how close he is").
const SETS_WORD = ['love', 'one', 'two', 'three'];
export function standing(sw, N, toWin) {
  const a = sw.p1 >= sw.p2 ? 'p1' : 'p2', b = a === 'p1' ? 'p2' : 'p1';
  if (sw[a] === toWin) return `After this set: ${N(a)} wins the match.`;
  if (sw[a] === sw[b]) return `After this set: ${sw[a] === 1 ? 'one set all' : 'two sets all'}${sw[a] === toWin - 1 ? ', a deciding set follows' : ''}.`;
  return `After this set: ${N(a)} leads by ${sw[a] === 1 ? 'a set' : `${SETS_WORD[sw[a]]} sets`}${sw[b] ? ` to ${SETS_WORD[sw[b]]}` : ''}${sw[a] === toWin - 1 && toWin > 2 ? ' and is one set away from winning the match' : ''}.`;
}

export function setStory(shard, m, bestOf = 3) {
  // The whole log must agree with the final score. When it does not (the feed's log of one set is cut short), the
  // sets that do add up on their own are still told and the others get their score only (founder 2026-11-15:
  // "point by point should be everywhere"; measured: 1 of 79 Grand Slam logs of 2026).
  const whole = !!pbpFacts(shard, m.finalScore, bestOf);
  if (!whole && (!shard || !Array.isArray(shard.sets) || !m.finalScore || shard.sets.length !== (m.finalScore.sets || []).length)) return [];
  const setGames = (i) => {
    const all = (shard.sets[i].games || []).filter((g) => PI.isGame(g));
    if (whole) return all;
    const f = m.finalScore.sets[i], tb = (f.p1 === 7 && f.p2 === 6) || (f.p1 === 6 && f.p2 === 7), kept = [];
    let prev = { p1: 0, p2: 0 };
    for (const g of all) {
      if (tb && prev.p1 === 6 && prev.p2 === 6) break;   // what follows 6–6 is the tiebreak
      const h = hdr(g.score);
      if (!h || !['p1', 'p2'].includes(g.server) || !['p1', 'p2'].includes(g.winner) || h[g.winner] !== prev[g.winner] + 1 || h[other(g.winner)] !== prev[other(g.winner)]) return null;
      kept.push(g); prev = h;
    }
    return (tb ? prev.p1 === 6 && prev.p2 === 6 : prev.p1 === f.p1 && prev.p2 === f.p2) ? kept : null;
  };
  const N = (k) => surnameOf(m[k]), toWin = bestOf === 5 ? 3 : 2, fs = m.finalScore.sets, tbs = tiebreakScores(m.finalScore);
  const setsWon = { p1: 0, p2: 0 }, out = [];
  for (let i = 0; i < shard.sets.length; i++) {
    const games = setGames(i), sw = SET_WORD[i + 1] || `set ${i + 1}`, lines = [];
    if (!games) {   // this set's log does not add up: its score only, nothing claimed about breaks
      const f0 = fs[i], w0 = f0.p1 > f0.p2 ? 'p1' : 'p2';
      out.push(`${sw[0].toUpperCase()}${sw.slice(1)} set: ${N(w0)} won it ${f0[w0]}–${f0[other(w0)]}${tbs[i] ? ` (tiebreak ${tbs[i]})` : ''}.`);
      setsWon[w0]++; out.push(`  ${standing(setsWon, N, toWin)}`); continue;
    }
    let level = null, firstBreakAt = -1; const setWinner = fs[i].p1 > fs[i].p2 ? 'p1' : 'p2';
    let prev = { p1: 0, p2: 0 }, lastBreakBy = null, lastBreakIdx = -9, breaks = 0, run = { k: null, n: 0 }, best = { k: null, n: 0, end: false };
    games.forEach((g, j) => {
      const h = hdr(g.score), s = g.server, r = other(s), broken = g.winner !== s, st = strictGame(g);
      const clinch = (k) => prev[k] >= 5 && prev[k] > prev[other(k)];
      const kind = (k) => (setsWon[k] === toWin - 1 ? 'match' : 'set');
      let needed = 0;
      if (st.ok) {
        for (const k of [s, r]) {
          if (!clinch(k)) continue;
          const missed = st.scores.filter((sc) => gamePoint(sc, k)).length - (g.winner === k ? 1 : 0);
          // founder 2026-11-15: a point saved in a game he then lost anyway is not worth telling
          if (missed > 0 && g.winner !== k) lines.push(`${N(other(k))} saved ${pl(missed, `${kind(k)} point`)} with ${N(k)} leading ${prev[k]}–${prev[other(k)]} (${N(s)} serving).`);
        }
        const bps = st.scores.filter((sc) => gamePoint(sc, r)).length;
        // founder 2026-11-17: in a set without a break, when and from where the break points were saved is the story
        const worst = bps > 0 ? Math.min(...st.scores.filter((sc) => gamePoint(sc, r)).map((sc) => (sc[r] === 3 ? sc[s] : 3))) : 3, from = worst === 0 ? ' from 0–40' : (worst === 1 ? ' from 15–40' : '');
        const hn = [clinch(s) ? `he was serving for the ${kind(s)}` : null, h[s] < h[r] ? `${N(r)} still led ${h[r]}–${h[s]}` : null].filter(Boolean);
        if (!broken && bps > 0 && !clinch(r)) lines.push(h[s] < h[r] ? `Serving behind at ${prev[r]}–${prev[s]}, ${N(s)} saved ${pl(bps, 'break point')}${from} and held${clinch(s) ? ` (${N(s)} was serving for the ${kind(s)})` : ''}.` : `${N(s)} saved ${pl(bps, 'break point')}${from} and held for ${h[s]}–${h[r]}${hn.length ? ` (${hn.join('; ')})` : ''}.`);
        if (broken && bps > 1) needed = bps;
      }
      if (broken) {
        if (!breaks && j >= 3) level = `${prev.p1 === prev.p2 ? `${prev.p1}–${prev.p2}` : `${Math.max(prev.p1, prev.p2)}–${Math.min(prev.p1, prev.p2)}`}`;
        breaks++; if (firstBreakAt < 0) firstBreakAt = lines.length;
        // founder 2026-12-06: a break back needs no score ("Medvedev broke back straight away"), never "but X still led"
        let t = h[r] < h[s] ? `${N(r)} broke back` : `${N(r)} broke for ${h[r]}–${h[s]}`;
        const notes = [];
        if (needed) notes.push(`he needed ${needed} break points in that game`);
        if (lastBreakBy === s && lastBreakIdx === j - 1) notes.push('straight back');
        if (clinch(s)) notes.push(`${N(s)} was serving for the ${kind(s)}`);
        if (clinch(r)) notes.push(`that game won him the ${kind(r)}`);
        // founder 2026-12-05 (Rublev 4–0 up, Wu broke back for 1–4): once a set is decided, a late break back is noise
        if (h[s] - h[r] >= 2 && setWinner === s) notes.push('the set was already decided: not worth telling');
        lines.push(t + (notes.length ? ` (${notes.join('; ')})` : '') + '.');
        lastBreakBy = r; lastBreakIdx = j;
      }
      prev = h;
      run = g.winner === run.k ? { k: run.k, n: run.n + 1 } : { k: g.winner, n: 1 };
      if (run.n >= best.n) best = { k: run.k, n: run.n, end: j === games.length - 1 };
    });
    const f = fs[i], wk = f.p1 > f.p2 ? 'p1' : 'p2';
    out.push(`${sw[0].toUpperCase()}${sw.slice(1)} set: ${N(wk)} won it ${f[wk]}–${f[other(wk)]}${tbs[i] ? ` (tiebreak ${tbs[i]})` : ''}.${breaks === 0 ? (tbs[i] ? ' No break of serve in this set: both held to 6–6.' : ' No break of serve in this set.') : ''}`);
    if (level && firstBreakAt >= 0) lines.splice(firstBreakAt, 0, `The set stayed on serve until ${level}.`);
    out.push(...lines.map((x) => `  ${x}`));
    // a run of games is told inside its set (founder 2026-11-15: "he won 5 games in a row to win 6–1"), never across two sets
    if (best.n >= RUN_IN_SET && best.k === wk) out.push(`  ${N(wk)} won ${best.n} games in a row in this set${best.end ? ' to take it' : ''}.`);
    setsWon[wk]++;
    out.push(`  ${standing(setsWon, N, toWin)}`);
  }
  return out;
}

const pct = (v) => (num(v) == null ? null : `${Math.round(v)}%`);
const raw = (st, k) => { const r = st && st.raw && st.raw[k]; return r && num(r.won) != null && num(r.total) != null && r.total > 0 ? r : null; };
// one player's box score as a line of facts; nothing is written for a field we do not hold
export function statLine(st, { wue = true, full = true } = {}) {
  if (!st) return null;
  const p = [];
  const a = num(st['Service:Aces']), d = num(st['Service:Double Faults']);
  if (a != null) p.push(pl(a, 'ace')); if (d != null) p.push(pl(d, 'double fault'));
  if (pct(st['Service:1st serve percentage'])) p.push(`first serve in ${pct(st['Service:1st serve percentage'])}`);
  if (pct(st['Service:1st serve points won'])) p.push(`won ${pct(st['Service:1st serve points won'])} of first-serve points`);
  if (pct(st['Service:2nd serve points won'])) p.push(`won ${pct(st['Service:2nd serve points won'])} of second-serve points`);
  const bs = raw(st, 'Service:Break Points Saved'), bc = raw(st, 'Return:Break Points Converted');
  if (bs) p.push(`saved ${bs.won} of ${pl(bs.total, 'break point')}`);
  if (bc) p.push(`converted ${bc.won} of ${pl(bc.total, 'break point')}`);
  const W = num(st['Points:Winners']), U = num(st['Points:Unforced errors']);
  if (wue && W != null && U != null) p.push(`${pl(W, 'winner')}`, `${pl(U, 'unforced error')}`);
  if (full) {
    // no return figure (founder 2026-12-05): it depends on both players; how he returned comes only from what was seen or said
    const net = raw(st, 'Points:Net points won'); if (net && net.total >= 5) p.push(`won ${net.won} of ${net.total} points at the net`);
  }
  return p.length ? p.join(', ') : null;
}

const startKey = (c) => `${c.date || ''} ${c.time || '99:99'}`;
const has = (c, key) => String(c.p1Key) === String(key) || String(c.p2Key) === String(key);
const sideOf = (c, key) => (String(c.p1Key) === String(key) ? 'p1' : 'p2');
// One earlier match of `key` in this tournament, told without its score (founder 2026-11-14: "do not list scores, say
// what his week looks like"): "beat Norrie in straight sets (R2)" / "walkover from Rune, no match played (the QF)".
function weekEntry(c, key, rc) {
  const k = sideOf(c, key), o = other(k), where = rc(c) ? ` (${rc(c)})` : '';
  if (!c.finalScore || c.finalScore.winner !== k) return null;
  if (c.walkover) return { walkover: true, text: `walkover from ${surnameOf(c[o])}, no match played${where}`, dropped: 0, tiebreaks: 0 };
  const sets = c.finalScore.sets || [], lost = sets.filter((x) => x[o] > x[k]).length;
  const tb = sets.filter((x) => (x.p1 === 7 && x.p2 === 6) || (x.p1 === 6 && x.p2 === 7)).length;
  const how = c.retired ? 'by retirement' : (lost === 0 ? 'in straight sets' : `in ${sets.length === 3 ? 'three' : sets.length} sets${sets[0] && sets[0][o] > sets[0][k] ? ' after losing the first set' : ''}`);
  return { walkover: false, text: `beat ${surnameOf(c[o])} ${how}${where}`, dropped: lost, tiebreaks: tb };
}
const earlierOf = (m, key, all, limit) => all.filter((c) => c.id !== m.id && has(c, key) && startKey(c) < limit).sort((a, b) => startKey(a).localeCompare(startKey(b)));
// The way to and from this match inside the tournament. all = every card of the edition we hold; rc(card) = its round code.
export function pathLines(m, w, all, rc, isFinal, histW = [], meetingsOf = null) {
  const out = [], wKey = m[w + 'Key'], me = startKey(m), W = surnameOf(m[w]);
  // no recap of anybody's week (founder 2026-11-15: "we know it from the earlier match reports"): the title, or the next opponent
  if (isFinal) { out.push(`This was the final: ${W} wins the title.`); return out; }
  // A group stage (the ATP Finals): which group match this was and how he stands. A group match is never a round, and
  // the next group match is never a semi-final (founder 2026-11-18: "these are faults we can't make").
  const group = rc(m) === GROUP_CODE, NTH = ['', 'first', 'second', 'third'];
  if (group) {
    const before = all.filter((c) => c.id !== m.id && has(c, wKey) && startKey(c) < me && c.finalScore && c.finalScore.winner && rc(c) === GROUP_CODE);
    const n = before.length + 1, wins = before.filter((c) => c.finalScore.winner === sideOf(c, wKey)).length + 1;
    if (NTH[n]) out.push(`This was a GROUP match, not a knockout match: the ${NTH[n]} of the 3 group matches of ${W}. He has won ${wins} of ${n}. Say "group match" and "his next match", never "round".`);
  }
  // the next match that is really his: a card that is still a placeholder for a semi-final slot is not on the board
  const next = all.filter((c) => c.id !== m.id && has(c, wKey) && startKey(c) > me).sort((a, b) => startKey(a).localeCompare(startKey(b)))[0];
  if (!next) return out;
  const O = surnameOf(next[other(sideOf(next, wKey))]);
  if (rc(next) === GROUP_CODE) out.push(`Next for ${W}: ${O}, in another GROUP match. It is not a semi-final, whatever else the sheet says about reaching the semi-finals.`);
  else out.push(`Next for ${W}: ${O}${rc(next) ? ` in ${rc(next)}` : ''}.`);
  // founder round 7 (2026-12-07): from the second round on, the next opponent is introduced by how his week has gone, in round order,
  // from the matches he had already won when this one ended (never a score)
  { const oK = next[other(sideOf(next, wKey)) + 'Key'], week = oK == null ? [] : earlierOf(next, oK, all, me).filter((c) => c.finalScore && c.finalScore.winner).map((c) => weekEntry(c, oK, rc)).filter(Boolean);
    if (week.length) out.push(`The week of ${O} so far, in round order: ${week.map((x) => x.text).join(', then ')}. Introduce him by it in one clause, in this order, never with scores.`); }
  // founder 2026-12-05 ("Rublev waits in the round of 16, a player he has already beaten two times"): their tour-level
  // meetings before this week, from the winner's own match history; nothing is said when there is no history to read
  { const oKey = String(next[other(sideOf(next, wKey)) + 'Key'] || ''), oSur = surnameOf(next[other(sideOf(next, wKey))]).toLowerCase();
    // founder round 8 (2026-12-07): Zverev's history counted Gilles Muller's 2017 and 2018 matches as meetings with Alexandre Muller
    // (rows with no player key were matched on the surname), so the two reports of one pair disagreed. The record now comes from the
    // site's ONE H2H join over both players' histories (meetingsOf, H2HCore.joinMeetings); without it, by player key only, never a name.
    void oSur;
    const joined = meetingsOf ? meetingsOf(oKey, next[other(sideOf(next, wKey))]) : null;
    const met = (joined || (histW || []).filter((r) => r && r.oppKey != null && String(r.oppKey) === oKey)).filter((r) => r && r.level === 'atp' && !r.walkover && !r.unconfirmed && !/qualif/i.test(String(r.round || '')) && String(r.date) < String(m.date));
    if (joined || (histW && histW.length)) { const won = met.filter((r) => r.won).length, lost = met.length - won;
      // where and when they met (founder 2026-12-05: "in Rome three years ago")
      const last = met.slice().sort((x, y) => String(x.date).localeCompare(String(y.date))).pop(), at = last ? `${String(last.tournament || '').replace(/^ATP /, '')} ${last.year || String(last.date).slice(0, 4)}`.trim() : '';
      out.push(!met.length ? `${W} and ${O} have never met on the tour in our records.` : `${W} against ${O} on the tour before this week: ${won} win${won === 1 ? '' : 's'}, ${lost} loss${lost === 1 ? '' : 'es'}; ${met.length === 1 ? 'their only meeting' : 'their last meeting'}: ${at}, won by ${last.won ? W : O}. Say it with the next opponent when it adds something ("a player he has beaten twice in two meetings", "who beat him in their only meeting, in Rome in 2023", "who has beaten him 3 times, their last meeting in Chengdu in 2023"; never "most recently").`); } }
  return out;
}

// The physical paragraph (founder 2026-11-14): its opening sentence changes from report to report; the timeout is told
// by where in the set it came ("early in the second set"), not by the game score; and the earlier rounds of the same
// tournament are read for the same thing ("his second medical timeout in two matches"). The reason is never guessed.
// rows = mto-matches.json's rows for this match; earlier = [{ rows }] for the SAME player's earlier matches here, in
// order (the caller builds it per player). -> { sentences: string[], facts: string[] (for the fact sheet) }
const ORD_WORD = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth' }, NUM_WORD = { 2: 'two', 3: 'three', 4: 'four', 5: 'five' };
// A medical timeout is something to follow, not proof of a problem (founder 2026-11-14: "some players just take MTOs
// for other reasons"): the opener never says how he looked. "did not look 100%" is used only when it is confirmed —
// he spoke about his body on court, or what was seen in the match says so.
const PHYS_TOPIC = /\b(physical|body|injur|fitness|health|pain|hand|wrist|arm|shoulder|back|leg|knee|ankle|foot|hip|blister|cramp|sick|vomit)/i;
export const PHYS_WORD = /\b(vomit\w*|medical time ?out|physio|trainer|doctor|treatment|strapp\w*|cramp\w*|tape[d]?|fell)/i;
const BODY_SEEN = /\b(injur|physio|trainer|treatment|limp|strapp|taped?|cramp|pain|struggl\w* (?:physically|with his)|not (?:moving|100)|hampered|bothered)/i;
export function physicalParagraph(m, rows, { winner = null, final = false, quotes = [], earlier = {}, seen = null, bodyNotes = [] } = {}) {
  const last = (x) => String(x || '').trim().split(/\s+/).pop().toLowerCase(), mine = (k, rs) => (rs || []).filter((r) => r && !r.retired && last(r.player) === last(m[k]));
  const by = new Map();
  for (const r of (rows || []).slice().sort((a, b) => String(a.calledAt).localeCompare(String(b.calledAt))).slice(0, 3)) {
    if (!r || r.retired || ![1, 2].includes(r.playerSide) || !Array.isArray(r.games) || r.games.length !== 2) continue;
    const sides = ['p1', 'p2'].filter((k) => last(m[k]) === last(r.player));
    if (sides.length !== 1) continue;
    const own = r.games[r.playerSide - 1], opp = r.games[2 - r.playerSide];
    if (!Array.isArray(own) || !Array.isArray(opp) || !own.length || own.length !== opp.length || !SET_WORD[own.length]) continue;
    const played = own[own.length - 1] + opp[opp.length - 1];
    if (!Number.isInteger(played)) continue;
    if (!by.has(sides[0])) by.set(sides[0], []);
    by.get(sides[0]).push(`${played <= 3 ? 'early in' : (played >= 8 ? 'late in' : 'in the middle of')} the ${SET_WORD[own.length]} set`);
  }
  const sentences = [], facts = [];
  // follow-up (founder 2026-11-15: "if we flagged it, the next report says what happened"): a player who took a medical
  // timeout in his previous match here and none in this one
  for (const k of ['p1', 'p2']) {
    if (by.has(k)) continue;
    const e = (earlier[k] || []).slice(-1)[0];
    if (e && mine(k, e.rows).length) facts.push(`${surnameOf(m[k])} called the physio (a medical timeout) in his previous match here${e.round ? ` (${e.round})` : ''} and did not call for one in this match. Say exactly that in one clause, nothing about how he looked.`);
  }
  for (const [k, at] of by) {
    const N = surnameOf(m[k]);
    // the run of matches in a row, ending with this one, in which he took a medical timeout
    let matches = 1, total = at.length;
    for (const e of (earlier[k] || []).slice().reverse()) { const n = mine(k, e.rows).length; if (!n) break; matches++; total += n; }
    const pattern = matches >= 2 && ORD_WORD[total] && NUM_WORD[matches] ? `his ${ORD_WORD[total]} medical timeout in ${NUM_WORD[matches]} matches` : null;
    const what = at.length === 1 ? `${N} called the physio ${at[0]}` : `${N} called the physio ${at.length === 2 ? 'twice' : 'three times'}: ${at.slice(0, -1).join(', ')} and ${at[at.length - 1]}`;
    const q = (quotes || []).find((x) => x && x.interview === 'on-court' && String(x.playerId) === String(m[k + 'Key']) && /\b(physical|body|injur|fitness|health|pain|hand|wrist|arm|shoulder|back|leg|knee|ankle|foot|hip|blister|cramp)/i.test(String(x.topic || '')) && String(x.text || '').length <= 260);
    const confirmed = !!q || (seen && BODY_SEEN.test(String(seen)) && new RegExp(`\\b${N.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(String(seen)));
    facts.push(`${what}${pattern ? `, ${pattern}` : ''}.${confirmed ? '' : ' Nothing confirms a physical problem: never write that he is hurt or not fit.'} Never write anything about the reason.${winner && k === winner && !final ? ' He plays again: it is the doubt before his next match.' : ''}`);
  }
  // founder 2026-12-02 ("Djokovic vomited more than once during the match. This needs to be communicated, it's key"): a body
  // event SEEN in the match (vomiting, a medical timeout, treatment, strapping, cramp) is told in the physical paragraph,
  // with his own words about his body when he spoke about it. It must be in the report (checkComposed: sheet.physicalMust).
  const must = [];
  for (const k of ['p1', 'p2']) {
    const N = surnameOf(m[k]), mineN = (bodyNotes || []).filter((n) => n && n.player === N);
    if (!mineN.length) continue;
    const q = (quotes || []).filter((x) => x && String(x.playerId) === String(m[k + 'Key']) && PHYS_TOPIC.test(String(x.topic || '')) && String(x.text || '').length <= 260);
    facts.push(`Seen in the match: ${mineN.map((n) => n.note).join(' ')}${q.length ? ` He spoke about it himself: use his own words on his physical condition from the QUOTES section, in this paragraph.` : ''} This is key information: it must be in the report.${winner && k === winner && !final ? ' He plays again: it is the doubt before his next match.' : ''}`);
    for (const n of mineN) { const w = (String(n.note).match(PHYS_WORD) || [])[0]; if (w) must.push(w.toLowerCase()); }
  }
  return { sentences, facts, must };
}

// The quotes of this match a report may use: the players' own words, the longest version of each, oldest first.
export function matchQuotes(m, eventKey, items, exclude = '') {
  const mine = (items || []).filter((q) => q && q.type === 'quote' && String(q.eventKey) === String(eventKey) && [m.p1Key, m.p2Key].map(String).includes(String(q.playerId))
    && String(q.text || '').length >= 20 && String(q.text).length <= QUOTE_MAX_CHARS && !foldText(exclude).includes(foldText(q.text)));
  const kept = mine.filter((q) => !mine.some((x) => x !== q && foldText(x.text).length > foldText(q.text).length && foldText(x.text).includes(foldText(q.text).replace(/[,.]$/, ''))));
  const seen = new Set();
  return kept.filter((q) => { const t = foldText(q.text); if (seen.has(t)) return false; seen.add(t); return true; })
    .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp))).slice(0, MAX_QUOTES)
    .map((q) => ({ id: q.id, speaker: surnameOf(String(q.playerId) === String(m.p1Key) ? m.p1 : m.p2), topic: q.topic || null, text: String(q.text).trim() }));
}

// -> { lines: string[], quotes, hash, winner, loser }
// What the result means, from our own match histories (founder 2026-11-15: titles and first finals "can come from our
// own records"): the title count after a final, a first final, and how often he has been this far at a Grand Slam.
// histW / histL = the two players' career-history rows; only tour-level rows before this match are counted. Every line
// says "in our records": a history with a gap would count low.
const SLAM_RE = /australian open|french open|roland garros|wimbledon|us open/i;
// a team event final is not a title (Medvedev, Brisbane 2026: the 2021 ATP Cup final made his 22nd title read "23rd")
const TEAM_RE = /atp cup|united cup|davis cup|laver cup|hopman cup/i;
const ROUND_RANK = { '1/8-finals': 4, 'round of 16': 4, r16: 4, 'quarter-finals': 5, qf: 5, 'semi-finals': 6, sf: 6, final: 7, f: 7 };
const rankOf = (r) => ROUND_RANK[String(r || '').toLowerCase().split(' - ').pop().trim()] || 0;
const ORDINAL = (n) => (n === 1 ? 'first' : n === 2 ? 'second' : n === 3 ? 'third' : `${n}th`);
export function milestoneLines({ m, w, l, round, histW = [], histL = [], eventKey = null }) {
  const W = surnameOf(m[w]), L = surnameOf(m[l]), rn = rankOf(round), slamNow = SLAM_RE.test(String(m.tour || '')), out = [];
  const before = (h) => (h || []).filter((r) => r && r.level === 'atp' && !r.walkover && !r.unconfirmed && String(r.eventKey) !== String(eventKey) && String(r.date) < String(m.date));
  const hw = before(histW), hl = before(histL), fin = (h) => h.filter((r) => rankOf(r.round) === 7), slam = (h) => h.filter((r) => SLAM_RE.test(String(r.tournament || '')));
  if (!rn || !histW.length) return out;   // (the occasion lines are built apart: occasionLines)
  if (rn === 7) {
    const titles = fin(hw).filter((r) => r.won && !TEAM_RE.test(String(r.tournament || ''))).length + 1, slamTitles = fin(slam(hw)).filter((r) => r.won).length + 1;
    out.push(`In our records this is tour-level title number ${titles} for ${W}${slamNow ? ` and his ${ORDINAL(slamTitles)} Grand Slam title${slamTitles >= 2 && slamTitles <= 5 ? ` (a ${['', '', 'two', 'three', 'four', 'five'][slamTitles]}-time Grand Slam champion)` : ''}` : ''}.`);   // "champion" on the sheet: the founder's own opening cost a paid retry twice
    const lostHere = fin(hw).filter((r) => !r.won && String(r.tournament || '').toLowerCase() === String(m.tour || '').toLowerCase()).map((r) => r.year).sort();
    if (lostHere.length) out.push(`${W} lost the final here in ${lostHere[lostHere.length - 1]}.`);
    if (histL.length) { if (slamNow && !fin(slam(hl)).length) out.push(`It was the first Grand Slam final of ${L}.`); else if (!fin(hl).length) out.push(`It was the first tour-level final of ${L}.`); }
  } else if (slamNow && rn >= 4) {
    const next = { 4: 'quarter-final', 5: 'semi-final', 6: 'final' }[rn];
    const nth = slam(hw).filter((r) => rankOf(r.round) >= rn + 1).length + 1;
    if (nth <= 3) out.push(`${W} is in a Grand Slam ${next} for the ${ORDINAL(nth)} time in our records.`);   // the 8th time is not news
  } else if (rn === 6 && !fin(hw).length) out.push(`${W} reaches his first tour-level final in our records.`);
  else if (rn === 6) {   // founder 2026-12-06: an opening with key information ("his first final in Brisbane", "his first final since ...")
    const f = fin(hw).sort((x, y) => String(x.date).localeCompare(String(y.date))), lastF = f[f.length - 1], here = f.filter((r) => String(r.tournament || '').toLowerCase() === String(m.tour || '').toLowerCase());
    out.push(`In our records this is tour-level final number ${f.length + 1} for ${W}.`);
    if (!here.length) out.push(`It is his first final at this tournament in our records.`);
    const gapD = lastF ? (Date.parse(m.date) - Date.parse(lastF.date)) / 864e5 : 0;
    if (lastF && gapD >= 180) out.push(`His first final since ${String(lastF.tournament || '').replace(/^ATP /, '')} ${lastF.year || String(lastF.date).slice(0, 4)}.`);
  }
  return out;
}

// The occasion (founder 2026-11-17: "Cobolli is Italian, the Finals are in Turin, and it was his first appearance: that
// is one sentence"): a player at home, a debut at a Grand Slam or the Finals, a title defence. countryOf(key) = the
// country name on his profile; hist = his career-history rows. Every line is from our records and says so when counted.
const ISO = { italy: 'IT', spain: 'ES', france: 'FR', germany: 'DE', usa: 'US', 'united states': 'US', 'great britain': 'GB', 'united kingdom': 'GB', australia: 'AU', sweden: 'SE', switzerland: 'CH', austria: 'AT', netherlands: 'NL', belgium: 'BE', canada: 'CA', argentina: 'AR', chile: 'CL', brazil: 'BR', china: 'CN', japan: 'JP', serbia: 'RS', croatia: 'HR', greece: 'GR', denmark: 'DK', norway: 'NO', poland: 'PL', 'czech republic': 'CZ', czechia: 'CZ', portugal: 'PT', bulgaria: 'BG', kazakhstan: 'KZ', mexico: 'MX', qatar: 'QA', 'united arab emirates': 'AE', monaco: 'MC', hungary: 'HU', romania: 'RO', finland: 'FI', 'hong kong': 'HK', 'chinese taipei': 'TW', taiwan: 'TW', india: 'IN', 'south korea': 'KR', korea: 'KR', 'new zealand': 'NZ', colombia: 'CO', peru: 'PE', bosnia: 'BA', 'bosnia and herzegovina': 'BA', slovakia: 'SK', slovenia: 'SI', ukraine: 'UA', russia: 'RU', georgia: 'GE', turkey: 'TR', israel: 'IL', 'south africa': 'ZA', tunisia: 'TN', morocco: 'MA', egypt: 'EG', thailand: 'TH', indonesia: 'ID', vietnam: 'VN', philippines: 'PH', 'saudi arabia': 'SA', uruguay: 'UY', paraguay: 'PY', ecuador: 'EC', bolivia: 'BO', venezuela: 'VE', lithuania: 'LT', latvia: 'LV', estonia: 'EE', ireland: 'IE', luxembourg: 'LU', cyprus: 'CY', moldova: 'MD', belarus: 'BY', armenia: 'AM', uzbekistan: 'UZ' };
export function occasionLines({ m, w, l, countryOf = () => null, hist = {}, eventKey = null }) {
  const out = [], here = m.venue && m.venue.country ? String(m.venue.country).toUpperCase() : null, big = SLAM_RE.test(String(m.tour || '')) || /\bfinals\b/i.test(String(m.tour || ''));
  for (const k of [w, l]) {
    const N = surnameOf(m[k]), rows = hist[k] || [], c = ISO[String(countryOf(m[k + 'Key']) || '').toLowerCase()];
    if (here && c && c === here) out.push(`${N} was playing at home${m.venue.city ? ` (${m.venue.city} is in his own country)` : ''}.`);
    const mine = rows.find((r) => String(r.eventKey) === String(eventKey)), name = mine && mine.tournament;
    if (!name) continue;
    const before = rows.filter((r) => r.tournament === name && String(r.year) < String(mine.year) && !r.walkover);
    if (big && !before.length) out.push(`It was the first appearance of ${N} at this event in our records.`);
    if (before.some((r) => +r.year === +mine.year - 1 && rankOf(r.round) === 7 && r.won)) out.push(`${N} is the defending champion here.`);
  }
  return out;
}

// founder round 7 (2026-12-07): from our own records, before this match — how many tour-level matches a young or lower-ranked
// player had played (Spizzirri, Walton), and a clearly weaker record at this Grand Slam than at the other three (Ruud in
// Melbourne). histW / histL = the players' career-history rows; only rows dated before this match count.
const SLAM_OF = (t) => (/australian open/i.test(t) ? 'the Australian Open' : /french open|roland garros/i.test(t) ? 'Roland Garros' : /wimbledon/i.test(t) ? 'Wimbledon' : /us open/i.test(t) ? 'the US Open' : null);
export function recordLines({ m, w, l, histW = [], histL = [], eventKey = null }) {
  const out = [], here = SLAM_OF(String(m.tour || ''));
  const played = (h) => (h || []).filter((r) => r && r.level === 'atp' && !r.walkover && !r.unconfirmed && !/qualif|^q\d/i.test(String(r.round || '')) && String(r.eventKey) !== String(eventKey) && String(r.date) < String(m.date));
  for (const [k, h] of [[w, histW], [l, histL]]) {
    if (!h || !h.length) continue;
    // founder round 8: the count is tour-level main-draw matches without team events (Vacherot's 39 held 17 Davis Cup rubbers for Monaco)
    const N = surnameOf(m[k]), p = played(h), pt = p.filter((r) => !TEAM_RE.test(String(r.tournament || '')));
    if (pt.length < TOUR_MATCHES_FEW) out.push(`${N} had played ${pt.length === 0 ? 'no' : pt.length} tour-level main-draw ${pt.length === 1 ? 'match' : 'matches'} (team events not counted) before this one in our records${k === w ? ' (an inexperienced winner: say it near the top)' : ' (say it only when the story is about him)'}.`);
    if (!here || m.qualifying) continue;
    const slamN = p.filter((r) => SLAM_OF(String(r.tournament || ''))).length, slamW = p.filter((r) => SLAM_OF(String(r.tournament || '')) && r.won).length;
    if (pt.length >= TOUR_MATCHES_FEW && slamN < SLAM_MATCHES_FEW) out.push(`${N} had played only ${slamN === 0 ? 'no' : slamN} Grand Slam main-draw ${slamN === 1 ? 'match' : 'matches'} before this one in our records (${slamW} won): little experience at this level${k === w ? '; tie it to the verdict ("a big win for a player with little Grand Slam experience")' : ''}.`);
    const rec = {}; for (const r of p) { const s = SLAM_OF(String(r.tournament || '')); if (!s) continue; rec[s] = rec[s] || [0, 0]; rec[s][r.won ? 0 : 1]++; }
    const a = rec[here] || [0, 0], o = Object.entries(rec).filter(([s]) => s !== here).reduce((x, [, v]) => [x[0] + v[0], x[1] + v[1]], [0, 0]);
    const pct = (x) => Math.round(100 * x[0] / (x[0] + x[1]));
    if (k === w && a[0] + a[1] >= SLAM_MIN_HERE && o[0] + o[1] >= SLAM_MIN_OTHERS && pct(o) - pct(a) >= SLAM_RECORD_GAP)
      out.push(`${N}'s record at ${here} before this match: ${a[0]}–${a[1]}, a weaker record than at the other Grand Slams (${o[0]}–${o[1]} together). Use it only when it explains something in this match, in a full sentence of its own, never in the opening and never as an add-on ("despite his weaker record ...").`);
  }
  return out;
}

// The archetype is named only when the numbers of this match show it (founder 2026-11-15: "we can't say that for each
// match report"). st = the winner's box score, opp = the loser's.
export function styleEarned(style, st, opp) {
  const s = String(style || '').toLowerCase(), v = (o, k) => num(o && o[k]);
  const first = v(st, 'Service:1st serve points won'), aces = v(st, 'Service:Aces'), W = v(st, 'Points:Winners'), U = v(st, 'Points:Unforced errors'), oU = v(opp, 'Points:Unforced errors'), ret = v(st, 'Points:Return Points Won');
  // "really confirmed" (founder 2026-11-15, second time): two things in the numbers, not one
  const serve = first != null && first >= 80 && aces != null && aces >= 8;
  const attack = W != null && U != null && W >= 30 && W >= U * 1.3;
  const solid = U != null && oU != null && oU >= 20 && U <= oU * 0.6 && ret != null && ret >= 40;
  if (/big server/.test(s)) return /first strike|baseliner/.test(s) ? serve && (attack || solid || W >= U) : serve;
  if (/attacking|first strike/.test(s)) return attack;
  if (/counterpuncher|defender|solid/.test(s)) return solid;
  if (/all court/.test(s)) return attack && ret != null && ret >= 40;
  return false;
}

// ---- Match notes on the fact sheet (founder 2026-11-26) ----
// The notes kept from the commentary (ttv-interviews.mjs notesFromCommentary), made usable for the writer:
//  - the moment: a set only when the match had that set; a game score only when our own point log reached that score in
//    that set, printed only when it is level (4–4): the commentators call a score server first, so "5–3" does not say who led;
//  - checked against OUR numbers: a serve, return, forehand or backhand note that the box score or the stats card
//    contradicts is dropped; one they back up is marked; anything else is "not checked" (we hold no number for it);
//  - memory: the same player's notes from his earlier matches, so a pattern across matches can be told.
// Thresholds are the builder's, not ruled.
export const NOTE_SERVE_GOOD = { firstWon: 75, aces: 10, quality: 8.5 }, NOTE_SERVE_BAD = { firstIn: 55, secondWon: 45, df: 5 };
export const NOTE_RETURN_GOOD = 40, NOTE_RETURN_BAD = 30, NOTE_WING_MIN = 8, NOTE_WING_RATIO = 1.5;
export const NOTE_HIGHLIGHT_IF_AT_MOST = 3, NOTE_HIGHLIGHTS_MAX = 2;
export const NOTE_BREAK_MOMENT = /\b(broke|break)\b/i;
export const NOTES_ON_SHEET = 10, NOTES_LOSER_MAX = 2;
// founder 2026-12-04 (Fable left out "rain closed the roof" on Shelton v Griekspoor): rain, a roof closed or play stopped is
// key information, like a body event: the note always reaches the sheet and the report must tell it.
export const NOTE_INTERRUPTION = /\b(rain\w*|roof|suspen\w*|delay\w*|interrupt\w*|stopped|halted)\b/i;
export const EARLIER_MATCHES_MAX = 4, EARLIER_DAYS = 21, EARLIER_NOTES_PER_MATCH = 3;
const numOf = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
export function noteVerdict(n, st, card) {
  st = st || {}; card = card || {};
  const q = (k) => numOf(st[k]), good = n.tone === 'good', bad = n.tone === 'bad';
  if (!good && !bad) return 'not checked';
  if (n.heading === 'serve') {
    const fw = q('Service:1st serve points won'), fi = q('Service:1st serve percentage'), sw = q('Service:2nd serve points won'), aces = q('Service:Aces'), df = q('Service:Double Faults'), sq = numOf(card.serveQuality);
    const strong = (fw != null && fw >= NOTE_SERVE_GOOD.firstWon) || (aces != null && aces >= NOTE_SERVE_GOOD.aces) || (sq != null && sq >= NOTE_SERVE_GOOD.quality);
    const weak = (fi != null && fi < NOTE_SERVE_BAD.firstIn) || (sw != null && sw < NOTE_SERVE_BAD.secondWon) || (df != null && df >= NOTE_SERVE_BAD.df);
    if (fw == null && fi == null) return 'not checked';
    return good ? (strong ? 'the numbers agree' : weak ? 'contradicted' : 'not checked') : (weak ? 'the numbers agree' : strong && !weak ? 'contradicted' : 'not checked');
  }
  if (n.heading === 'return') {
    const r = q('Points:Return Points Won'); if (r == null) return 'not checked';
    return good ? (r >= NOTE_RETURN_GOOD ? 'the numbers agree' : r < NOTE_RETURN_BAD ? 'contradicted' : 'not checked') : (r < NOTE_RETURN_BAD ? 'the numbers agree' : r >= NOTE_RETURN_GOOD ? 'contradicted' : 'not checked');
  }
  if (n.heading === 'forehand' || n.heading === 'backhand') {
    const k = n.heading === 'forehand' ? 'fh' : 'bh', w = numOf(card[k + 'Winners']), e = numOf(card[k + 'Unforced']);
    if (w == null || e == null) return 'not checked';
    const hot = w >= NOTE_WING_MIN && w >= e, cold = e >= NOTE_WING_MIN && e >= w * NOTE_WING_RATIO;
    return good ? (hot ? 'the numbers agree' : cold ? 'contradicted' : 'not checked') : (cold ? 'the numbers agree' : hot && w >= e * NOTE_WING_RATIO ? 'contradicted' : 'not checked');
  }
  return 'not checked';
}
// "in the second set" / "at 4–4 in the second set", or '' when our own records do not back the moment
export function noteMoment(n, m, shard) {
  const sets = (m.finalScore && m.finalScore.sets) || [];
  if (!n.set || n.set > sets.length) return '';
  const where = `in the ${SET_WORD[n.set]} set`, g = /^(\d)-(\d)$/.exec(n.games || '');
  if (!g || g[1] !== g[2]) return where;
  const games = (((shard && shard.sets) || [])[n.set - 1] || {}).games || [];
  const seen = +g[1] === 0 || games.some((x) => String(x.score).replace(/\s/g, '') === `${g[1]}-${g[2]}`);
  return seen ? `at ${g[1]}–${g[2]} ${where}` : where;
}
// -> { seen: sheet lines for this match, earlier: sheet lines from the winner's earlier matches, dropped: [...] }
// founder round 8: "Something to follow up" only for a real concern — pain, cramps, a medical timeout, a physio, an injury, treatment;
// never "it felt good", "felt fine", "did not cramp" or "came down to physical and mental"
export const BODY_CONCERN = /\b(pain\w*|cramp\w*|medical time ?out|physio|trainer|injur\w*|treatment|strapp\w*|blister\w*|sore\w*|hurt\w*|niggle\w*|discomfort|vomit\w*|grimac\w*|limp\w*)/i;
export const BODY_ALL_CLEAR = /\b(?:not|no|never|didn't|did not|without|felt (?:good|fine|great|okay|ok)|feels? (?:good|fine|great|okay|ok|pretty good))\b/i;
export const bodyConcern = (n) => n && n.tone === 'bad' && BODY_CONCERN.test(String(n.note)) && !BODY_ALL_CLEAR.test(String(n.note));
export function notesForSheet({ m, w, l, notes = [], card = null, shard = null, earlier = [] }) {
  const sur = { [w]: surnameOf(m[w]), [l]: surnameOf(m[l]) }, side = (name) => (name === sur[w] ? w : name === sur[l] ? l : null);
  const seen = [], dropped = [], sets = (m.finalScore && m.finalScore.sets) || [];
  const wonSet = (n) => (n.set && sets[n.set - 1] ? (sets[n.set - 1][w] > sets[n.set - 1][l] ? w : l) : null);
  // Which notes reach the sheet (founder 2026-11-26): the winner's; the conditions; what the LOSER did well in a set he
  // won ("why don't you mention this to highlight his first set, why he won it") — all of those; and at most
  // NOTES_LOSER_MAX other notes about the loser. The report stays about the winner.
  // founder 2026-12-02: a highlight (one point at a key moment, with its detail) shows the report is detailed; the winner's only
  // (the loser's single points are noise). How he BROKE is always worth telling ("it's always interesting to hear how he first
  // broke"): a break highlight always reaches the sheet. Any other key point (a set point, a match point) only when the
  // match gives little else to tell (NOTE_HIGHLIGHT_IF_AT_MOST other notes of the winner). At most NOTE_HIGHLIGHTS_MAX.
  { const hl = notes.filter((n) => n.heading === 'highlight'), other = notes.filter((n) => n.player === sur[w] && n.heading !== 'highlight');
    const keep = hl.filter((n) => n.player === sur[w] && (NOTE_BREAK_MOMENT.test(n.note) || other.length <= NOTE_HIGHLIGHT_IF_AT_MOST)).slice(0, NOTE_HIGHLIGHTS_MAX);
    for (const n of hl) if (!keep.includes(n)) dropped.push({ note: n.note, why: n.player !== sur[w] ? 'a highlight of the loser: noise' : 'not a break, and the match gives more to tell' });
    notes = notes.filter((n) => n.heading !== 'highlight' || keep.includes(n)); }
  // founder round 8: past injuries of the loser are never included (Monfils's old plantar fascia)
  for (const n of notes.filter((n) => n.player === sur[l] && n.heading === 'comeback')) dropped.push({ note: n.note, why: 'a past injury of the loser: never included' });
  notes = notes.filter((n) => !(n.player === sur[l] && n.heading === 'comeback'));
  const loserSetWon = notes.filter((n) => n.player === sur[l] && n.tone === 'good' && wonSet(n) === l);
  const stops = notes.filter((n) => (n.heading === 'conditions' && NOTE_INTERRUPTION.test(n.note)) || n.heading === 'retirement');   // key information first, never cut by the loser's limit
  const ordered = stops.concat(notes.filter((n) => n.player === sur[w]).concat(notes.filter((n) => n.player === 'both'), loserSetWon,
    notes.filter((n) => n.player === sur[l] && !loserSetWon.includes(n)).slice(0, m.retired || notes.some((n) => n.player === sur[l] && /^(body|retirement)$/.test(n.heading)) ? NOTES_LOSER_MAX_STORY : NOTES_LOSER_MAX)).filter((n) => !stops.includes(n))).slice(0, NOTES_ON_SHEET);
  for (const n of ordered) {
    const k = side(n.player), v = k ? noteVerdict(n, (m.matchStats || {})[k], card && card[k]) : 'not checked';
    if (v === 'contradicted') { dropped.push({ note: n.note, why: 'our numbers say the opposite' }); continue; }
    const when = noteMoment(n, m, shard), ws = wonSet(n);
    // a set the loser won: his good notes explain it; a lapse of the winner there is a remark, never the reason
    const tag = ws === l && k === l && n.tone === 'good' ? ` [why ${sur[l]} won the ${SET_WORD[n.set]} set]` : ws === l && k === w && n.tone === 'bad' ? ` [a remark on the set ${sur[w]} lost, never "the reason" he lost it]` : '';
    const must = n.heading === 'retirement' ? ' [key information: the retirement and its reason must be in the report]' : stops.includes(n) ? ' [key information: it must be in the report]' : n.heading === 'comeback' ? ' [context for the opening: say it near the top, in one clause]' : n.heading === 'overall' ? ' [the whole match: use it in the conclusion]' : n.heading === 'body' && k === w && bodyConcern(n) ? ' [physical: a short paragraph near the end that ends exactly "Something to follow up for the next round."]' : n.heading === 'body' && k === w ? ' [his own words about his body, no concern: leave it out, or at most one short sentence with NO follow-up line]' : n.heading === 'retirement' ? ' [key information: the retirement and its reason must be in the report]' : '';
    seen.push(`${n.player === 'both' ? 'Both players' : n.player} · ${n.heading}${when ? ' · ' + when : ''}: ${n.note}${v === 'the numbers agree' ? ' [our numbers agree]' : ''}${tag}${must}`);
  }
  const out = [];
  for (const e of earlier.slice(-EARLIER_MATCHES_MAX)) {
    const mine = (e.notes || []).filter((n) => n.player === sur[w]).sort((a, b) => (/body|nerves/.test(b.heading) ? 1 : 0) - (/body|nerves/.test(a.heading) ? 1 : 0)).slice(0, EARLIER_NOTES_PER_MATCH);
    if (mine.length) out.push(`Against ${e.opponent}${e.round ? ` (${e.round})` : ''}: ${mine.map((n) => `${n.heading} — ${n.note}`).join(' ')}`);
  }
  // a pattern: the same heading with the same tone in this match and in at least two of his earlier ones
  const now = notes.filter((n) => n.player === sur[w] && n.tone !== 'neutral');
  for (const h of [...new Set(now.map((n) => n.heading + '|' + n.tone))]) {
    const [heading, tone] = h.split('|'), before = earlier.filter((e) => (e.notes || []).some((n) => n.player === sur[w] && n.heading === heading && n.tone === tone)).length;
    if (before >= 2) out.push(`Pattern: the ${heading} of ${sur[w]} was ${tone === 'good' ? 'a strength' : 'a problem'} in this match and in ${before} of his earlier matches here.`);
  }
  // the highlight that reached the sheet must be told, with its detail (founder 2026-12-02): its number, else its shot
  const hl = ordered.find((n) => n.heading === 'highlight' && seen.some((x) => x.includes(n.note)));
  // the detail that makes it a highlight: its number ("95"), else the shot itself ("forehand pass"), never a lone wing that the
  // report may use for anything else (Alcaraz d. Faria passed the check on the word "forehand" in a quote, 2026-12-02)
  const hlMust = hl ? ((String(hl.note).match(/\d+/) || [])[0] || (String(hl.note).match(/\b(?:forehand|backhand|two-handed backhand)\s+(?:pass(?:ing shot)?|winner|return winner|lob|drop shot|volley|down the line)\b/i) || [])[0] || (String(hl.note).match(/\b(passing shot|drop shot|lob|smash|overhead|volley|ace|return winner)\b/i) || [])[0] || null) : null;
  return { seen, earlier: out, dropped, highlightMust: hlMust, interruptionMust: stops.some((n) => n.heading === 'conditions' && seen.some((x) => x.includes(n.note))), retirementMust: notes.some((n) => n.heading === 'retirement' && seen.some((x) => x.includes(n.note))), followMust: seen.some((x) => x.includes('ends exactly "Something to follow up')) };
}

export function factSheet({ m, w, l, rep, shard = null, round = null, duration = null, card = null, commentary = null, notes = null, earlierNotes = [], quotes = [], path = [], styles = null, physical = [], physicalMust = [], bestOf = 3, milestones = [] }) {
  const occasion = milestones.some((x) => /at home|first appearance|defending champion|tour-level main-draw/.test(x));
  const W = surnameOf(m[w]), L = surnameOf(m[l]), ms = m.matchStats || {}, lines = [];
  const add = (head, arr) => { const a = (arr || []).filter(Boolean); if (a.length) { lines.push(`## ${head}`); lines.push(...a); } };
  const sets = (m.finalScore.sets || []).map((s) => `${s[w]}–${s[l]}`), tbs = tiebreakScores(m.finalScore);
  // the round of 16 of a Grand Slam is R4, as in the founder's previews
  const rcode = round ? (bestOf === 5 && /round of 16/i.test(String(round)) ? 'R4' : roundCode(round)) : null;
  const res = [`${W} beat ${L} ${sets.map((s, i) => (tbs[i] ? `${s} (tiebreak ${tbs[i]})` : s)).join(', ')}${m.retired ? ` (retirement: ${L} retired at ${sets.join(', ')}, ${W}'s games first; say this score)` : ''}${rcode ? ` in ${rcode}` : ''}.`];
  const h = rep && rep.fields && rep.fields.h2h;
  // head to head only in a big rivalry (founder 2026-11-15): both in the top 10 and 10 meetings or more
  if (h && h.n >= H2H_MIN_MEETINGS && [w, l].every((k) => num(m[k + 'Rank']) != null && m[k + 'Rank'] <= H2H_TOP_RANK)) { const a = h.a, b2 = h.n - h.a; res.push(a === b2 ? `Big rivalry: the head-to-head is now level at ${a}–${b2}.` : `Big rivalry: ${a > b2 ? W : L} now leads the head-to-head ${Math.max(a, b2)}–${Math.min(a, b2)}.`); }
  // the match time is on the sheet only when it is part of the story (founder 2026-11-15): a five-setter, a best-of-three
  // close to three hours, or a very short match. Never estimated: no time on file = no line.
  const nSets = (m.finalScore.sets || []).length, decider = nSets === (bestOf === 5 ? 5 : 3);
  const timeTold = num(duration) != null && ((bestOf === 5 && nSets === 5) || (bestOf !== 5 && duration >= TIME_LONG_MIN) || duration <= TIME_SHORT_MIN);
  if (timeTold) res.push(`Match time: ${duration >= 90 ? `${Math.floor(duration / 60)} hour${duration >= 120 ? 's' : ''} ${String(duration % 60).padStart(2, '0')}` : `${duration} minutes`} (${duration} minutes; it is part of the story: put it in the opening sentence).`);
  const long = decider && (bestOf === 5 || nSets === 3);
  if (long) res.push('LONG REPORT: this match went the distance. Up to about 250 words, the extra ones for the context and the turning point.');
  if (m.tour) res.push(`Event: ${String(m.tour).replace(/^ATP /, '')}.`);   // round 7: an opening on the occasion names the event ("his final Australian Open")
  if (m.surface) res.push(`Surface: ${m.surface}${m.venue && m.venue.indoor ? ', indoors' : ''}.`);
  for (const k of [w, l]) { const r = num(m[k + 'Rank']); if (r != null) res.push(`${surnameOf(m[k])} is ranked ${r}.`); }
  if (styles && styles[w] && styleEarned(styles[w], ms[w], ms[l])) res.push(`Playing style of ${W}: ${styles[w]} (the numbers of this match show it).`);
  add('RESULT', res);
  add('THE MATCH IN PLAYING ORDER (from the point log)', shard ? setStory(shard, m, bestOf) : []);
  add('WHAT IT MEANS (from our own records)', milestones);
  // founder round 7: "(!!!)" once, after the most impressive serve figure, and only when it is far above his own level
  let exclaim = null;
  { const f = ((rep && rep.fields && rep.fields.standouts) || []).filter((x) => x.player === 'winner' && ((['firstIn', 'firstWon'].includes(x.metric) && num(x.baseline) != null && x.value - x.baseline >= EXCLAIM_GAP) || (x.metric === 'aces' && x.value >= EXCLAIM_ACES)))
      .sort((a, b) => (b.metric === 'aces' ? b.value / EXCLAIM_ACES : (b.value - b.baseline) / EXCLAIM_GAP) - (a.metric === 'aces' ? a.value / EXCLAIM_ACES : (a.value - a.baseline) / EXCLAIM_GAP))[0];
    if (f) exclaim = f.metric === 'aces' ? `${f.value} aces` : `${f.value}%`; }
  add('WHAT STOOD OUT (each figure already compared with the player\'s own average over the last 52 weeks where one is given; at most ONE comparison in the report, on the main stat)', (rep ? rep.sentences.slice(1).filter((s) => !/games in a row/.test(s) && !RETURN_FIGURE.test(s)).map((s) => [m[w], m[l]].reduce((t, c) => t.split(c).join(surnameOf(c)), s)) : [])
    .concat(exclaim ? [`The most impressive figure of the match is ${exclaim} of ${W}: write "(!!!)" right after it, once ("21 aces (!!!)", "88% of his first-serve points (!!!)").`] : []));
  const wueOk = wueUsable(ms);
  // The two summary figures (founder 2026-11-15: "use it once in a while ... especially if they are high and impressive"):
  // the dominance ratio (ours) and the performance rating (the broadcast card, when there is one). On the sheet only
  // when they stand out; the SHAPE section then asks for one of them in about half of those reports.
  const dw = dominanceRatio(ms[w]), dl = dominanceRatio(ms[l]), perf = card && card[w] ? num(card[w].performance) : null, summary = [];
  if (dw != null && dl != null && dw >= DR_STANDS_OUT) summary.push(`Dominance ratio: ${W} ${dw.toFixed(2)}, ${L} ${dl.toFixed(2)} (above 1 means he won more points on return than he lost on serve; write it as "a dominance ratio of ${dw.toFixed(2)}").`);
  if (perf != null && perf >= PERF_STANDS_OUT && perf <= 10) summary.push(`Performance rating of ${W}: ${perf.toFixed(1)} out of 10 (write it as "a performance rating of ${perf.toFixed(1)}").`);
  add('SUMMARY FIGURES THAT STAND OUT (you may use one as the number of this report)', summary);
  // What was NOT good in the winner's match (founder 2026-11-15: "mostly a low serve number or a high number of
  // unforced errors"): said in one honest clause, never hidden because he won.
  const weak = [];
  // founder round 7: errors per point played (UE ÷ all points of the match); a long match with a normal rate says nothing
  const ptsAll = (() => { for (const k of [w, l]) { const r = ms[k] && ms[k].raw && ms[k].raw['Points:Total Points Won']; if (r && num(r.total)) return r.total; } return null; })();
  const errorRate = (k) => { const u = num((ms[k] || {})['Points:Unforced errors']); return wueOk && u != null && ptsAll ? u / ptsAll : null; };
  { const st = ms[w] || {}, v = (k) => num(st[k]), Wn = v('Points:Winners'), Un = v('Points:Unforced errors'), df = v('Service:Double Faults'), fin = v('Service:1st serve percentage'), sec = v('Service:2nd serve points won');
    if (wueOk && Un != null && Wn != null && Un >= WEAK_UE_MIN && Un > Wn && errorRate(w) > ERRORS_PER_POINT_MIN) weak.push(`${W} made ${Un} unforced errors against ${Wn} winners.`);
    if (df != null && df >= WEAK_DF_MIN) weak.push(`${W} made ${df} double faults.`);
    if (fin != null && fin < WEAK_FIRST_IN) weak.push(`${W} landed only ${Math.round(fin)}% of his first serves.`);
    if (sec != null && sec < WEAK_SECOND_WON && (fin == null || fin < WEAK_SECOND_IF_FIRST_IN_UNDER)) weak.push(`Something to follow for ${W}: he won only ${Math.round(sec)}% of the points behind his second serve (he landed ${fin == null ? 'too few' : Math.round(fin) + '% of'} first serves, so many points went through it).`);
    add('NOT GOOD IN THE WINNER\'S MATCH (say it in one honest clause or sentence: he won, but this was not good)', weak.slice(0, 2)); }
  // Judge the performance from the numbers before judging it in words (founder 2026-11-17: 86% behind the first serve
  // and a dominance ratio of 2.01 were called "not perfect"). No weak point on the sheet = no "but" in the report.
  let noReservation = false, cleanOk = false, serveGood = false, clutchOk = true;
  { const stw = ms[w] || {}, straight = (m.finalScore.sets || []).every((x) => x[w] > x[l]), Un = num(stw['Points:Unforced errors']);
    const dominant = !weak.length && straight && ((dw != null && dw >= DOMINANT_DR) || (perf != null && perf >= DOMINANT_PERF));
    // founder round 8: "clean" needs a 1.80+ dominance ratio, few unforced errors and very few break points faced (Musetti 1.20 / 40 UE / 15 faced was called clean)
    { const bsF = stw.raw && stw.raw['Service:Break Points Saved'] ? num(stw.raw['Service:Break Points Saved'].total) : null;
      cleanOk = !weak.length && dw != null && dw >= DOMINANT_DR && (Un == null || Un <= CLEAN_UE_MAX) && (bsF == null || bsF <= CLEAN_BP_FACED_MAX);
      const f1 = num(stw['Service:1st serve points won']), ac = num(stw['Service:Aces']);
      serveGood = ((f1 != null && f1 >= SERVE_GOOD_FIRST_WON) || (ac != null && ac >= SERVE_GOOD_ACES)) && (bsF == null || bsF <= SERVE_GOOD_BP_FACED_MAX); }
    if (dominant) add('VERDICT FROM THE NUMBERS', [`${cleanOk ? 'A clean, dominant win.' : 'A dominant win (not "clean": too many errors or break points faced for that word).'} Call it that in the summary and prove it with these numbers together: ${[perf != null && perf >= PERF_STANDS_OUT ? `a ${perf.toFixed(1)} performance rating` : null, dw != null ? `a dominance ratio of ${dw.toFixed(2)}` : null, wueOk && Un != null && Un <= DOMINANT_UE_MAX && Un < (num(stw['Points:Winners']) ?? 0) ? `just ${Un} unforced errors` : null].filter(Boolean).join(', ')}.`]);
    else if (!weak.length) add('VERDICT FROM THE NUMBERS', [`No number shows a weakness in the match of ${W}. Do not write "it was not perfect", "but" or any other reservation about his performance.`]);
    noReservation = !weak.length; }
  // OUR READ OF THE MATCH (founder 2026-11-17, from the match notes he follows: say how decisive the win really was and
  // which part of the game showed it). Every line is our own arithmetic on our own numbers: how the points compare with
  // the score, serves that did not come back, holds to love, the points against the second serve, short and long rallies,
  // and what kept the loser in it. Nothing here is taken from anybody else's report.
  let drMust = null;
  { const read = [], sw = ms[w] || {}, sl = ms[l] || {}, cw = card && card[w] ? card[w] : null, cl = card && card[l] ? card[l] : null, v = (o, k) => num(o && o[k]);
    const tp = v(sw, 'Points:Total Points Won'), setsArr = m.finalScore.sets || [], closeSets = setsArr.length > 0 && setsArr.every((x) => Math.abs(x[w] - x[l]) <= 2 || Math.max(x[w], x[l]) === 7);
    const straightW = setsArr.every((x) => x[w] > x[l]);
    if (straightW && closeSets && ((dw != null && dw >= READ_DR_ONE_SIDED) || (tp != null && tp >= READ_TP_ONE_SIDED))) read.push(`The points say this was more one-sided than the score: ${W} won ${tp != null ? `${Math.round(tp)}% of all points` : 'clearly more points'}${dw != null ? ` (dominance ratio ${dw.toFixed(2)})` : ''}. You may say the score flattered ${L}.`);
    else if (dw != null && dl != null && dw < 1 && dl > 1) read.push(`The points say this was closer than the result: ${L} had the better dominance ratio (${dl.toFixed(2)} against ${dw.toFixed(2)}). ${W} won it on the important points.`);
    const un = cw ? num(cw.unreturnedPct) : null;
    if (un != null && un >= READ_UNRETURNED) read.push(`${un}% of the serves of ${W} did not come back.`);
    if (shard && Array.isArray(shard.sets)) { let love = 0; for (const st0 of shard.sets) for (const g of (st0.games || []).filter((x) => PI.isGame(x))) { const sg = strictGame(g); if (sg.ok && g.server === w && g.winner === w && sg.scores.length && sg.scores.every((sc) => sc[l] === 0)) love++; } if (love >= READ_LOVE_HOLDS) read.push(`${W} held to love ${love} times.`); }
    const bpF = sw.raw && sw.raw['Service:Break Points Saved'] ? num(sw.raw['Service:Break Points Saved'].total) : null, sgw = v(sw, 'Games:Service games won');
    if (bpF === 0 || (bpF == null && sgw === 100 && v(sl, 'Return:Break Points Converted') == null)) read.push(`${W} did not face a single break point.`);
    // founder 2026-12-05: a return figure depends on both players (did he return well, or did the other serve badly?), so it is
    // no longer read here; the serve figures, which belong to one player, carry the story
    if (dw != null && dw < READ_DR_EVEN) drMust = dw.toFixed(2);
    if (dw != null && dw < READ_DR_EVEN) read.push(`The points were close: dominance ratio ${W} ${dw.toFixed(2)}${dl != null ? `, ${L} ${dl.toFixed(2)}` : ''}. Never call the gap clear or the win dominant; say what decided it.`);
    else if (dw != null && dw >= READ_DR_DOMINANT) read.push(`${W} had a clear edge on points: a dominance ratio of ${dw.toFixed(2)}${dl != null ? ` against ${dl.toFixed(2)}` : ''}.${(m.finalScore.sets || []).length >= (bestOf === 5 ? 4 : 3) ? ' The match went long but he dominated it on points: say so ("despite the five sets, he dominated with a dominance ratio of ...").' : ''}`);
    // founder round 8 (Halys, a 2.07 dominance ratio): a dominant win is built on playing better, not on being clutch; clutch is for close matches
    if (dw != null && dw >= READ_DR_DOMINANT) { clutchOk = false; read.push(`${W} won this by playing better throughout, not on the big points: never build the report or its opening on break points and never call him clutch.`); }
    const wc = sw.raw && sw.raw['Return:Break Points Converted'];
    { const sv = sw.raw && sw.raw['Service:Break Points Saved'], cv = sw.raw && sw.raw['Return:Break Points Converted'], lsv = sl.raw && sl.raw['Service:Break Points Saved'], lcv = sl.raw && sl.raw['Return:Break Points Converted'];
      const n = (o, k) => num(o && o[k]);
      if (sv && cv && n(sv, 'total') > 0 && n(cv, 'total') > 0 && lsv && lcv) {
        const wBreaks = n(cv, 'won'), lBreaks = n(lcv, 'won'), wSaved = n(sv, 'won'), wFaced = n(sv, 'total'), wConv = n(cv, 'total');
        const clear = clutchOk && wBreaks - lBreaks >= 2 && (wFaced - wSaved) <= 1;
        read.push(clear
          ? `Break points were a clear gap: ${W} saved ${wSaved} of ${wFaced} and converted ${wBreaks} of ${wConv}, ${L} broke ${lBreaks} time${lBreaks === 1 ? '' : 's'}. Tell it with his own figures ("he saved ${wSaved} of his ${wFaced} break points"); no need to compare.`
          : `Break points were similar on both sides (${W} broke ${wBreaks} time${wBreaks === 1 ? '' : 's'}, ${L} ${lBreaks}): not the story. Build the verdict on what was seen in the match, not on break points.`);
      } }
    if (wc && num(wc.total) >= 2 && wc.won === wc.total) read.push(`${L} was broken on every break point he faced (${wc.won} of ${wc.total}): far from clutch on the big points.`);
    if (cw && cl && num(cw.under9Won) != null && num(cl.under9Won) != null && num(cw.over9Won) != null && num(cl.over9Won) != null) {
      if (cw.under9Won > cl.under9Won && cw.over9Won > cl.over9Won) read.push(`${W} won more points than ${L} in the short rallies and in the long ones.`);
      else if (cw.under9Won > cl.under9Won && cl.over9Won - cw.over9Won >= 4) read.push(`${W} won the short rallies; ${L} was the better player when the rally got long.`);
    }
    // founder 2026-12-05: the loser's saved break points are not praise ("he lost: 2 or 4 saved changes little")
    { const tpN = (sw.raw && sw.raw['Points:Total Points Won'] && num(sw.raw['Points:Total Points Won'].total)) || null;
      for (const [k, N0, st0] of [[w, W, sw], [l, L, sl]]) { const u = num(st0['Points:Unforced errors']); if (wueOk && tpN && u != null && u / tpN > ERRORS_PER_POINT_MIN) read.push(`${N0} made ${u} unforced errors in ${tpN} points played: error-prone (more than ${ERRORS_PER_POINT_MIN} a point). When the errors are the story say "${N0} gave a lot away, with ${u} unforced errors", with no rate and never "quite error-prone".`); } }
    add('OUR READ OF THE MATCH (use it to judge how decisive the win was and which part of his game showed it; pick what matters, in your own words)', read.slice(0, 7)); }
  add('BOX SCORE, WHOLE MATCH', [w, l].map((k) => { const s = statLine(ms[k], { wue: wueOk }); return s ? `${surnameOf(m[k])}: ${s}.` : null; }));
  // no box score per set (founder 2026-11-15: "never per set: 17% in one set is built on a handful of points")
  if (card && card.p1 && card.p2) {
    const c = [];
    for (const k of [w, l]) {
      const x = card[k], p = [];
      if (num(x.serveQuality) != null) p.push(`serve quality ${x.serveQuality.toFixed(1)}`);
      if (num(x.unreturnedPct) != null) p.push(`${x.unreturnedPct}% unreturned serves`);
      if (num(x.returnQuality) != null) p.push(`return quality ${x.returnQuality.toFixed(1)}`);
      if (p.length) c.push(`${surnameOf(m[k])}: ${p.join(', ')} (quality figures are out of 10).`);
    }
    c.push(...shotSentences(m, w, l, card).filter((s) => /baseline|long rallies/.test(s)));
    // forehand and backhand (founder 2026-11-14: "then you must say it, especially if you have the forehand winners"):
    // the counts per wing, and a wing is named his best shot / his weak side only on a clear gap
    for (const k of [w, l]) {
      const x = card[k], N = surnameOf(m[k]), fw = num(x.fhWinners), bw = num(x.bhWinners), fu = num(x.fhUnforced), bu = num(x.bhUnforced);
      if (fw != null && bw != null) c.push(`${N}: ${pl(fw, 'forehand winner')}, ${pl(bw, 'backhand winner')}.`);
      if (fu != null && bu != null) c.push(`${N}: ${pl(fu, 'forehand unforced error')}, ${pl(bu, 'backhand unforced error')}.`);
      const clear = (a, b2, min) => a != null && b2 != null && Math.max(a, b2) >= min && Math.max(a, b2) >= BEST_SHOT_RATIO * Math.min(a, b2);
      const best = clear(fw, bw, BEST_SHOT_MIN) ? (fw > bw ? 'forehand' : 'backhand') : null, weak = clear(fu, bu, WEAK_SIDE_MIN) ? (fu > bu ? 'forehand' : 'backhand') : null;
      // the wording changes from match to match so the reports do not repeat one sentence (founder 2026-11-14)
      const pick = (arr) => arr[parseInt(crypto.createHash('sha256').update(`${m.id}|${k}`).digest('hex').slice(0, 6), 16) % arr.length];
      if (best && best === weak) c.push(pick([`It was all or nothing on the ${best} of ${N}: most of his winners and most of his unforced errors came from that wing.`,
        `${N} played high risk and high reward on the ${best}: most of his winners and most of his unforced errors came from that wing.`]));
      else {
        if (best) c.push(pick([`The ${best} was the best shot of ${N}.`, `${N} did most of his damage with the ${best}.`, `The ${best} of ${N} made the difference in the rallies.`, `Most of the winners of ${N} came from the ${best}.`, `The ${best} was the big weapon of ${N}.`]));
        if (weak) c.push(pick([`Most of the unforced errors of ${N} came from the ${weak}.`, `The ${weak} of ${N} was not reliable.`, `${N} missed too much on the ${weak}.`]));
      }
    }
    add('SHOT NUMBERS', c);
  }
  // the notes (per player, with the moment, checked against our numbers) replace the short summary where a match has them
  const nf = notes && notes.length ? notesForSheet({ m, w, l, notes, card, shard, earlier: earlierNotes }) : null;
  if (!serveGood) add('SERVE (round 8)', [`The serve numbers of ${W} are not strong enough to praise: never "served very well", "very hard to beat", "very solid behind his serve" or "his serve made the difference". Say what they are, or leave the serve out.`]);
  if (nf && nf.seen.length) add('SEEN IN THE MATCH (our observations, one per line: player · subject · moment. Write them in your own words and never name where they come from. "[our numbers agree]" = safe to lean on. Use the two or three that explain the match best: they never make the report longer)', nf.seen);
  else if (commentary) add('SEEN IN THE MATCH (observations; never name where they come from)', [String(commentary).trim()]);
  if (nf && nf.earlier.length) add(`IN THE EARLIER MATCHES OF ${surnameOf(m[w]).toUpperCase()} HERE (use at most ONE link across matches, in one clause, and only when it is the same story as today: "for the third match in a row …". Never a recap of his week)`, nf.earlier);
  add('THE TOURNAMENT', bestOf === 5 ? path.map((x) => x.replace(/\bthe round of 16\b/g, 'R4')) : path);
  if (physical.length) add('PHYSICAL (tell it in ONE flowing sentence, as its own short paragraph just before "All in all")', physical);
  const cs = m.courtSpeed && m.courtSpeed.category ? String(m.courtSpeed.category).toLowerCase() : null;
  // the conclusion ties his style to the conditions of this tournament (founder 2026-11-15), so every sheet says what they are
  { const c = []; if (m.surface) c.push(`${m.surface} court${m.venue && m.venue.indoor ? ', indoors' : ''}.`);
    if (cs && m.venue && m.venue.city) c.push(`The court in ${m.venue.city} plays ${cs === 'medium' ? 'at a medium pace' : cs} (our court-speed reading${m.courtSpeed.abstractSpeedYear ? ` from ${m.courtSpeed.abstractSpeedYear}` : ''}; do not print the year).`);
    { const cv = m.courtSpeed || {}, idx = num(cv.speed), y = num(cv.abstractSpeedYear), now = y ? num(cv['as' + y]) : null, before = y ? num(cv['as' + (y - 1)]) : null;
      // founder 2026-12-05 round 4: the abstract speed ("1.24"), never the 0-100 index; the pace always in words
      if (now != null) c.push(`Abstract court speed: ${now.toFixed(2)}${before != null && Math.abs(now - before) >= 0.05 ? `; the court plays ${now > before ? 'faster' : 'slower'} than last year here` : ''} (a figure only when the court explains the match, "an abstract court speed of ${now.toFixed(2)}"; never a speed index or "out of 100").`);
      else if (idx != null && !cs) c.push(`The court plays ${idx >= 69 ? 'fast' : idx <= 43 ? 'slow' : 'at a medium pace'}.`); }
    add('CONDITIONS', c); }
  // No two reports built the same way (founder 2026-11-15): the opening, the number paragraph and the ending of THIS
  // report are picked here, by match, from the shapes the founder listed; a shape that needs a fact the sheet lacks
  // (a match time, a milestone, a style line, a physical doubt) is not offered.
  { const pk = (arr, salt) => arr[parseInt(crypto.createHash('sha256').update(`${m.id}|shape|${salt}|${process.env.NEWS_SHAPE_SALT || ''}`).digest('hex').slice(0, 6), 16) % arr.length];
    const five = bestOf === 5 && nSets === 5, hasMile = milestones.length > 0, final = /\bfinal$/.test(String(round || ''));
    const lostSet = (m.finalScore.sets || []).some((x) => x[l] > x[w]), nW = ['', '', '', 'three', 'four', 'five'][nSets] || String(nSets);
    // founder round 7: the opening tells the story (the occasion, the comeback, the turning point), never a formula
    // founder round 7: eight story openings, one picked per match among those that fit; each example gives the IDEA, never the words
    // (the first rewrite copied "the turning point came" into 10 of 45 openings and "in control from the first game to the last" into 5)
    const straightW = !lostSet;
    const open = [`the moment that decided it, named in the first sentence (idea: "his best moment came right when the second set was slipping away")`,
      `a pattern of the match (idea: "every set started the same way, with a break in the first game")`,
      `what decided a close match (idea: "the big moments on break points made the difference")`,
      `the score with one clause of what kind of day it was (idea: "6–4, 6–4, 6–3 on a big serving day")`];
    if (lostSet) open.push(`the comeback, with what he came back from (idea: "after a perfect start, he had to come back from two sets to one down")`);
    if (straightW && !((dominanceRatio(ms[w]) || 0) >= READ_DR_ONE_SIDED)) open.push(`the contrast with the score (idea: "a lot tougher than the straight-sets score suggests")`);
    if (straightW && (dominanceRatio(ms[w]) || 0) >= READ_DR_ONE_SIDED) open.push(`how one-sided it was, said plainly (idea: "never gave him a look")`);
    if (hasMile || occasion) open.push(`the occasion from WHAT IT MEANS (idea: the local player, a debut, a defending champion's first match, a last appearance)`);
    if (timeTold) open.push(...(duration <= TIME_SHORT_MIN ? [`"It took ${W} only [time] to beat ${L} [score]."`] : [`"${W} needed ${five ? 'five sets and ' : ''}[time] to get past ${L}, [score]."`, `"${W} beat ${L} in a ${five ? 'five-setter' : 'three-setter'} of [time], [score], to ..."`, `"${W} came through a [time] battle against ${L}, [score]."`]));
    else if (five) open.push(`"${W} needed five sets to get past ${L}, [score] ..."`, `"${W} beat ${L} in a five-setter, [score], to ..."`);
    if (hasMile) open.push(final ? `"${W} is [what the WHAT IT MEANS section says] after beating ${L} [score] in the final."` : `"${W} is into [what the WHAT IT MEANS section says] after beating ${L} [score]."`);
    const close = ['"All in all, ..."', '"A clear win, with ..."', '"A hard-earned win ..."', '"A solid win, with ..."', `"A [deserved / strong / mentally strong] win from ${W}, ..."`, ...(lostSet || (dw != null && dw < READ_DR_DOMINANT) ? [`"Not the easiest [start] for ${W}, ..." (only because the match really pushed him)`] : []), ...(cleanOk ? ['"A very clean performance from ..., with ..."', '"A near-perfect start, with ..."'] : []), ...(weak.length ? ['"It was not perfect: ..."'] : [])];
    const built = ['the key moment of the match', 'the one thing that decided it', 'how he reacted when the match was going against him (only if it did)', ...(weak.length ? ['what he still has to do better'] : []), 'how clear the difference was between the two players'];
    if (hasMile) built.push('what it means for him (the WHAT IT MEANS section)');
    if (quotes.length) built.push('the player\'s own words (a few words taken from his quote, without a second quotation)');
    const styled = res.findIndex((x) => x.startsWith('Playing style'));
    if (styled >= 0) built.push('his style of play and the conditions here');
    if (physical.length) built.push('the one doubt that stays');
    const stat = [...(serveGood ? ['"He was very solid behind his [first serve], winning ..."', 'the opponent could not do something against him ("[Loser] never got a look at his first serve: ...")', '"He served very well, with ..."'] : ['the plain figures in their own sentence, no praise word ("He hit 18 aces and won 84% of his first-serve points.")']), `"${L} gave a lot away, with ..." (only when the sheet says he was error-prone)`, 'a link to the previous paragraph ("That [what the paragraph before showed] also showed on ...")', 'the number inside the story of a set, with no paragraph of its own'];
    const builtOn = pk(built, 'b');
    // a standout summary figure is asked for in about half of the reports that have one
    const useSummary = summary.length && parseInt(crypto.createHash('sha256').update(`${m.id}|summary`).digest('hex').slice(0, 6), 16) % 2 === 0;
    // the style is named in one report out of the few that earn it: when this ending is not built on it, the line leaves the sheet
    if (styled >= 0 && !/style of play/.test(builtOn)) { const at = lines.indexOf(res[styled]); if (at >= 0) lines.splice(at, 1); }
    const nextUp = ['"Next is [opponent] in [round]."', '"[Opponent] is next."', '"He plays [opponent] in [round]."', '"[Opponent] waits in [round]."', '"Up next: [opponent]."', 'inside the last sentence ("... and now gets [opponent] in [round]")'];
    const lead = ['what he felt at that moment', 'the game or the set the quote is about ("On that game at 5–4 he said:")', 'what it meant to him', 'a short plain "[Name] afterwards:"', 'his own verdict on the match ("[Name] knows ...:")'];
    add('SHAPE OF THIS REPORT (follow it, so that no two reports are built the same way)', [`Opening sentence, in this form: ${pk(open, 'o')}. Take the idea, never the example's words: "the turning point came", "in control from the first game to the last" and "opened his campaign" are phrases the other reports of the week already use`, `The quote is introduced through ${pk(lead, 'q')}.`, `The number: ${useSummary ? `use ${/Performance rating/.test(summary[summary.length - 1]) ? 'the performance rating' : 'the dominance ratio'} from the SUMMARY FIGURES section, in the last paragraph or as the number of the report` : pk(stat, 's')}`,
      `Last paragraph: open it with ${pk(close, 'c')} and build it on ${builtOn}.`, ...(final ? [] : [`The next opponent: ${pk(nextUp, 'n')}`])]); }
  // the founder's phrases: each report is offered a few of them, so no sentence returns in every report
  const ph = PHRASES.map((x, i) => [crypto.createHash('sha256').update(`${m.id}|${i}`).digest('hex'), x]).sort((x, y) => x[0].localeCompare(y[0])).slice(0, 4).map((x) => x[1]);
  add('WORDING (phrases of the founder you may use here, two at most; none is required)', ph);
  const text = lines.join('\n');
  const hash = crypto.createHash('sha256').update(JSON.stringify([COMPOSE_VERSION, text, quotes.map((q) => q.text)])).digest('hex').slice(0, 16);
  // the next opponent the sheet names: the report must name him (founder 2026-11-26: it was sometimes dropped)
  const nx = path.map((x) => /^Next for [^:]+: (.+?)(?:,| in |\.$)/.exec(x)).find(Boolean);
  // founder round 7: in a long match a normal error count says nothing (Wawrinka, Thompson): these counts stay out of the text
  const longMatch = bestOf === 5 ? nSets >= 4 : nSets === 3, ueQuiet = longMatch ? [w, l].filter((k) => errorRate(k) != null && errorRate(k) <= ERRORS_PER_POINT_MIN).map((k) => num(ms[k]['Points:Unforced errors'])) : [];
  return { lines, text, quotes, hash, sets, long, winner: W, loser: L, exclaim, noReservation, cleanOk, serveGood, clutchOk, tiebreaks: tbs.filter(Boolean), straightWin: (m.finalScore.sets || []).every((x) => x[w] > x[l]), ueQuiet, followMust: !!(nf && nf.followMust), winnerPhysical: physical.some((x) => x.includes(W)), retiredAt: m.retired && sets.length ? sets[sets.length - 1] : null, next: nx ? nx[1].trim() : null, highlightMust: nf && nf.highlightMust ? nf.highlightMust : null, interruptionMust: !!(nf && nf.interruptionMust), drMust, retirementMust: !!(nf && nf.retirementMust), physicalMust: [...new Set(physicalMust)], isFinal: /final\b/.test(String(round || '')) && !/quarter|semi/.test(String(round || '')), slam: SLAM_RE.test(String(m.tour || '')) && !m.qualifying };
}

// ---- the check ------------------------------------------------------------------------------------------------------
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[–—−]/g, '-').replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
const PAIR = /\b\d{1,3}-\d{1,3}(?:\(\d+\))?(?![\w-])/g;
const NUMBER = /\d+(?:\.\d+)?/g;
const NUM_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twice: 2 };
const COUNTED = '(?:straight |more |consecutive |of the |of his |match |set |break |double |unforced |service |games? |sets? )?(?:breaks?|points?|aces?|games?|sets?|winners?|errors?|faults?|hours?|times|tiebreaks?|meetings?|matches|wins?|titles?|finals?|in a row)';
// words that state something we can only know from a source: allowed only when a line on the sheet carries the same word
export const RISKY = ['forehand', 'backhand', 'volley', 'slice', 'drop shot', 'dropshot', 'lob', 'smash', 'overhead', 'net', 'injur', 'pain', 'cramp', 'tired', 'fatigue', 'exhaust', 'limp',
  'physio', 'doctor', 'trainer', 'medical', 'treatment', 'crowd', 'wind', 'sun', 'roof', 'heat', 'humid', 'cold', 'nervous', 'nerves', 'angry', 'frustrat', 'racket', 'racquet', 'umpire',
  'coach', 'fresh', 'tape', 'strapp', 'blister', 'knee', 'ankle', 'shoulder', 'wrist', 'elbow', 'hip', 'thigh', 'calf', 'fever', 'sick', 'illness', 'title', 'trophy', 'career', 'ranking', 'ranked',
  'seed', 'champion', 'debut', 'record', 'streak', 'qualif', 'wildcard', 'wild card', 'lucky loser', 'bye', 'year', 'season', 'month', 'yesterday', 'tomorrow', 'aged', 'years old',
  'birthday', 'left-hand', 'lefty', 'slow court', 'fast court', 'conditions', 'balls', 'altitude'];
const SOURCE_WORDS = /\b(the card|stats card|commentator|commentators|commentary|highlights|broadcast|tennis tv|atp tour|according to|reportedly|the data|our data|point log|box score|press conference|on-court interview|interview)\b/i;

export function sheetIndex(sheet) {
  const t = norm(sheet.text);
  const pairs = new Set(t.match(PAIR) || []);
  const numbers = new Set((t.replace(PAIR, (p) => ' ' + p.replace(/[-()]/g, ' ') + ' ').match(NUMBER) || []).map((x) => String(+x)));
  for (const p of pairs) for (const x of p.match(/\d+/g)) numbers.add(String(+x));
  const caps = new Set((t.match(/\p{Lu}[\p{L}'-]+/gu) || []).map((x) => x.toLowerCase()));
  return { pairs, numbers, caps, lower: t.toLowerCase() };
}

// -> { ok, failures: string[] }
export function checkComposed(text, sheet, { surnames = new Set() } = {}) {
  const fail = [], ix = sheetIndex(sheet), full = norm(text).trim();
  const rev = (p) => p.replace(/^(\d+)-(\d+)$/, '$2-$1');   // the same score told from the other player's side
  // quotations first: each one word for word from the sheet, with its speaker named just before it
  const spans = [...full.matchAll(/"([^"]*)"/g)];
  if ((full.match(/"/g) || []).length % 2) fail.push('an unclosed quotation mark');
  if (spans.length > QUOTES_IN_TEXT) fail.push(`more than ${QUOTES_IN_TEXT} quotations`);
  const used = new Set(), quoted = [];
  for (const sp of spans) {
    const q = sheet.quotes.find((x) => verbatimIn(sp[1], x.text));
    if (!q) { fail.push(`quotation not on the sheet word for word: "${sp[1].slice(0, 60)}"`); continue; }
    const whole = foldText(q.text), part = foldText(sp[1]), at = whole.indexOf(part), pre = whole.slice(0, at).trim(), post = whole.slice(at + part.length).trim();
    // a part may stop where the quote itself has an ellipsis (founder's own cuts, 2026-11-17: "... with the handbrake slightly on")
    if ((pre && !/[.!?…]$|\.\.\.$/.test(pre)) || (post && !/[.!?…,]$|\.\.\.$/.test(part) && !/^(…|\.\.\.)/.test(post))) fail.push(`quotation cut in the middle of a sentence: "${sp[1].slice(0, 60)}"`);
    const lead = full.slice(0, sp.index).split('\n').pop();   // a quote sits inside the paragraph it explains: its speaker is named earlier in that paragraph
    // the speaker is named earlier in the paragraph — or he is the last of the two players named before the quotation
    // ("... like Fritz in these conditions. He said:" cost a paid retry three times on 2026-11-15)
    const befo = norm(full.slice(0, sp.index)).toLowerCase(), who = norm(q.speaker).toLowerCase(), oth = norm(q.speaker === sheet.winner ? sheet.loser : sheet.winner).toLowerCase();
    const lastNamed = befo.lastIndexOf(who) >= 0 && befo.lastIndexOf(who) > befo.lastIndexOf(oth);
    if (!norm(lead).toLowerCase().includes(who) && !lastNamed) fail.push(`the speaker (${q.speaker}) is not named before his quotation`);
    // two different parts of one quote may be used apart (the match and, in its own line, his body); the same part twice may not
    if (used.has(q.id + '|' + part)) fail.push('the same quotation twice'); used.add(q.id + '|' + part); quoted.push(norm(sp[1]).toLowerCase());
  }
  const body = full.replace(/"[^"]*"/g, ' QUOTE ');
  const paras = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), words = (body.match(/[\p{L}\d'%-]+/gu) || []).length;
  if (paras.length < 3 || paras.length > 9) fail.push(`${paras.length} paragraphs (3 to 9)`);
  // founder 2026-11-30: a report is never refused for being long ("better a too long than no report, no report could really
  // mess with our reputation"). The writer is still asked for 150 to 180 words (about 250 when the match went the distance);
  // only a text too short to be a report is refused.
  if (words < WORDS_MIN) fail.push(`${words} words (at least ${WORDS_MIN})`);
  // the ending is not always "All in all" (founder 2026-11-15: "change the wording and the shape of the last paragraph")
  // the score and the round are in the first sentence (founder 2026-11-14)
  const s1 = (paras[0] || '').split(/(?<=[.!?])\s+/)[0] || '', sc = (sheet.sets || []).map((x) => norm(x));
  // founder 2026-11-15: "you can also say beat him in 5 sets, important to alternate": then every set score is told later
  const inSets = /\bin (straight|two|three|four|five) sets\b/i.test(s1);
  // an opening that says how many sets it took needs no score list: asking for one made every such report a paid second try
  // founder round 7 (2026-12-07) replaces "the score in the first sentence": the opening tells the story; the score is on the card
  void s1; void sc; void inSets;
  // no chain of very short sentences
  { let run = 0; for (const sen of body.split(/\n+/).flatMap((par) => par.replace(/QUOTE\s*$/, 'QUOTE.').split(/(?<=[.!?])\s+/))) { const n = (sen.match(/[\p{L}\d'%-]+/gu) || []).length; run = n && n <= SHORT_WORDS ? run + 1 : 0; if (run >= SHORT_RUN) { fail.push(`${SHORT_RUN} very short sentences in a row (join what belongs together)`); break; } } }
  // one number per idea: few percentages and quality figures
  { const st = (body.replace(PAIR, ' ').match(/\d+(?:\.\d+)?%|\b\d\.\d\b/g) || []).length; if (st > STAT_NUMBERS_MAX) fail.push(`${st} percentages and quality figures (at most ${STAT_NUMBERS_MAX}: one number per idea, never two numbers for the same thing)`); }
  const first = (paras[0] || '').toLowerCase();
  if (!first.includes(norm(sheet.winner).toLowerCase()) || !first.includes(norm(sheet.loser).toLowerCase())) fail.push('the first paragraph does not name both players');
  if (/\b(I|me|my|we|us|our)\b/.test(body)) fail.push('first person outside a quotation');
  if (SOURCE_WORDS.test(body)) fail.push(`names a source ("${SOURCE_WORDS.exec(body)[0]}")`);
  if (/\?/.test(body) || /!/.test(body.replace('(!!!)', ''))) fail.push('a question mark or exclamation mark (only one "(!!!)" is allowed)');
  if (/(^|\s)[A-Z]\.\s/.test(body)) fail.push('an initial before a name');
  if (/[*#_]|^\s*[-•]/m.test(body)) fail.push('markdown or a list');
  if (/,\s+(but|and)\b/i.test(body)) fail.push(`a comma before "${/,\s+(but|and)\b/i.exec(body)[1].toLowerCase()}" (write it without the comma, or start a new sentence)`);
  // scores and numbers
  for (const p of body.match(PAIR) || []) if (!ix.pairs.has(p) && !ix.pairs.has(rev(p))) fail.push(`score "${p}" is not on the sheet`);
  for (const n of body.replace(PAIR, ' ').replace(/\bR[1-4]\b/g, ' ').match(NUMBER) || []) if (!ix.numbers.has(String(+n))) fail.push(`number "${n}" is not on the sheet`);
  for (const mm of body.matchAll(new RegExp(`\\b(${Object.keys(NUM_WORDS).join('|')})\\s+${COUNTED}\\b`, 'gi'))) {
    if (mm[1].toLowerCase() !== 'twice' && !ix.numbers.has(String(NUM_WORDS[mm[1].toLowerCase()]))) fail.push(`"${mm[0]}" — ${NUM_WORDS[mm[1].toLowerCase()]} is not on the sheet`);
  }
  // names: a capitalised word inside a sentence must be on the sheet; any player's surname must be on the sheet
  const OK_CAPS = new Set(['qf', 'sf', 'all', 'next', 'quote']);
  const nameBody = full.replace(/"[^"]*"/g, ' QUOTE. ');   // the word after a quotation opens a sentence, whether or not the quote ends on a full stop (founder's own model: '... moving well" Something to follow up')   // a quotation that ends its sentence: the next word opens a sentence
  for (const mm of nameBody.matchAll(/(^|[.!?:…]["')]*\s+|\n\s*)?(\p{Lu}[\p{L}'-]+)/gu)) {
    const w = mm[2].toLowerCase().replace(/'s?$/, ''), opener = mm[1] !== undefined || mm.index === 0;   // "Dahlin's" is Dahlin, "Fucsovics'" is Fucsovics
    if (ix.caps.has(w) || OK_CAPS.has(w)) continue;
    if (opener && !surnames.has(w)) continue;
    fail.push(`"${mm[2]}" is not on the sheet`);
  }
  // words that need a line behind them
  const low = body.toLowerCase();
  // how a player felt may be said when it sets up his own quotation (founder 2026-11-15: "a set down and angry" before
  // "Yeah, I was pissed"): with a quotation in the text, these words need no sheet line. Measured: "angry" cost two paid retries.
  const FELT = new Set(['angry', 'frustrat', 'nervous', 'nerves']);
  // "the trophy" is the title said another way: a sheet that carries the title carries it (the report of the 2026 ATP Finals final was refused twice for this word)
  // semi-finals and finals play for the title; a counted title number is a career figure (Brisbane 2026 SF and final, refused twice each, 2026-12-05)
  // "fast court" / "slow court" is the CONDITIONS line's "plays fast" / "plays slow" said another way (Lehecka d. Machac and Opelka d. Sweeny, Brisbane 2026, refused twice each, 2026-12-03)
  const sheetHas = (r) => new RegExp(`\\b${r}`, 'i').test(ix.lower) || (r === 'trophy' && /\btitle/.test(ix.lower)) || (r === 'title' && /\b(?:semi-?finals?|final)\b/.test(ix.lower)) || (r === 'career' && /\btitle (?:number|no\.?) \d|\b\d+(?:st|nd|rd|th) (?:tour-level )?title/.test(ix.lower)) || ((m2 => m2 && new RegExp(`\\bplays ${m2[1]}\\b`).test(ix.lower))(/^(fast|slow) court$/.exec(r)));
  for (const r of RISKY) if (new RegExp(`\\b${r}`, 'i').test(low) && !sheetHas(r) && !(FELT.has(r) && spans.length) && !quoted.some((t) => new RegExp(`\\b${r}`, 'i').test(t))) fail.push(`"${r}" — nothing on the sheet says it`);
  if (sheet.highlightMust && !new RegExp(`\\b${String(sheet.highlightMust).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(full)) fail.push(`the highlight on the sheet is not told with its detail (${sheet.highlightMust})`);
  if (sheet.interruptionMust && !NOTE_INTERRUPTION.test(full)) fail.push('the rain / roof / stoppage on the sheet is not told');
  if (sheet.drMust && !full.includes(sheet.drMust)) fail.push(`the close dominance ratio (${sheet.drMust}) is not told`);
  if (sheet.retirementMust && !/\bretir/i.test(full)) fail.push('the retirement and its reason on the sheet are not told');
  // founder coaching round 4 (2026-12-05, quarter-finals)
  if (sheet.retiredAt && !norm(full).includes(norm(sheet.retiredAt))) fail.push(`the score at the retirement (${sheet.retiredAt}) is not told`);
  if (/\bmost recently\b/i.test(body)) fail.push('"most recently": say "their last meeting was in ..."');
  if (/speed index|out of 100/i.test(body)) fail.push('a speed index in the text: the pace in words, or the abstract speed');
  if (/\bin that set\b/i.test(body)) fail.push('"in that set": name the set');
  if (/\bstill led\b/i.test(body)) fail.push('"still led": a break back needs no score; join similar moments in one sentence');
  if (/(?:^|[.!?]\s+)So\b/.test(body)) fail.push('a sentence opens with "So"');
  if ((body.match(/\baverage\b|\bhis usual \d/gi) || []).length > 1) fail.push('his average compared more than once: give plain figures too');
  // founder coaching round 7 (2026-12-07, Australian Open R1)
  for (const [re, what] of BANNED_R7) if (re.test(body)) fail.push(`a formula the founder banned: ${what}`);
  if ((body.match(/\bneeded (?:\w+|\d+) break points\b/gi) || []).length > 1) fail.push('"he needed X break points" more than once');
  if (/\(!!!\)/.test(full) && !sheet.exclaim) fail.push('"(!!!)" with no figure far above his own level on the sheet');
  if (sheet.exclaim && !new RegExp(`${String(sheet.exclaim).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^.(]{0,40}\\(!!!\\)`).test(full)) fail.push(`"(!!!)" is not written right after ${sheet.exclaim}`);
  if (sheet.noReservation && /\bnot perfect\b/i.test(body)) fail.push('"not perfect" when no number shows a weakness');
  for (const u of sheet.ueQuiet || []) if (new RegExp(`\\b${u} unforced errors\\b`).test(body)) fail.push(`${u} unforced errors in a long match: under ${ERRORS_PER_POINT_MIN} a point it says nothing`);
  // founder coaching round 8 (2026-12-07)
  if (/\bsomething to follow\b/i.test(body) && !sheet.followMust && !sheet.winnerPhysical && !(sheet.physicalMust || []).length) fail.push('"Something to follow up" with no real physical concern on the sheet (pain, cramps, a medical timeout, an injury)');
  if (/\bclean\b/i.test(body) && sheet.cleanOk === false) fail.push('"clean": needs a 1.80+ dominance ratio, few errors and very few break points faced');
  if (sheet.serveGood === false && /\bserved (?:very|really|particularly|so|extremely) well\b|\bvery hard to beat\b|\bvery solid behind his (?:first |second )?serve\b|\bserve (?:made|was) the difference\b|\bthe one thing that decided it\b/i.test(body)) fail.push('praise for a serve whose numbers are not strong');
  if (sheet.clutchOk === false && /\bclutch\b|\bbreak points (?:made|decided) (?:the|it)|\b(?:the )?(?:biggest|big) points (?:made|decided)\b/i.test(body)) fail.push('a dominant win built on break points or "clutch": it was built on playing better');
  for (const [re, what] of QUOTAS) if (re.test(body) && (sheet.recent || []).slice(-(QUOTA_WINDOW - 1)).some((t) => re.test(t))) fail.push(`${what} is used in one of the last ${QUOTA_WINDOW - 1} reports of this event`);
  if (/\b\w+ knows\b[^.]{0,80}:\s*QUOTE/.test(body)) fail.push('"X knows:" before a quote: "Afterwards, X said:" or the quote after the sentence it supports');
  if (/\bdespite his weaker record\b/i.test(body) || /\bweaker record\b/i.test(paras[0] || '')) fail.push('the Grand Slam record as an add-on or in the opening');
  if (/\bquite (?:error-prone|dominat\w*|clutch)\b/i.test(body)) fail.push('"quite error-prone / dominant / clutch"');
  if (sheet.straightWin && /\bneeded (?:two|three) sets\b/i.test(body)) fail.push('"needed three sets" for a straight-sets win');
  for (const [re, what] of [[/\bwith no break in the tiebreak\b/i, '"with no break in the tiebreak"'], [/\bcame back from one set all\b/i, '"came back from one set all"'], [/\bgave \w+ the first set\b/i, '"gave X the first set" (reads as on purpose)'], [/\bwhat the (?:night|day|win|match) meant to him\b/i, '"what the night meant to him": let the quote speak']]) if (re.test(body)) fail.push(`a sentence that does not make sense: ${what}`);
  for (const sen of body.split(/(?<=[.!?:])\s+/)) if (/\b(?:double faults?|unforced errors?)\b/i.test(sen) && !/\d/.test(sen)) fail.push('a stat referred to without its number ("watch the double faults")');
  for (const mm of body.matchAll(/\b(\d+) aces\b/g)) if (+mm[1] < ACES_TELL_MIN) fail.push(`${mm[1]} aces: told only from about ${ACES_TELL_MIN}`);
  for (const mm of body.matchAll(/\b(\d+) double faults?\b/g)) if (+mm[1] < DF_TELL_MIN) fail.push(`${mm[1]} double faults: told only from ${DF_TELL_MIN}`);
  if (/\b(?:no|zero|without a) double faults?\b/i.test(body)) fail.push('"no double faults" is not news');
  { const setTb = new Set([...(sheet.sets || []), ...(sheet.tiebreaks || [])].flatMap((x) => [norm(x), rev(norm(x))])), moments = (body.match(PAIR) || []).filter((p) => !setTb.has(p)).length;
    if (moments > MOMENT_SCORES_MAX) fail.push(`${moments} game scores: a scoreboard. Keep the 2–3 moments that changed the match and give the other sets one short sentence`); }
  for (const par of paras) { const n = (par.replace(/\d\.\d+ dominance ratio|dominance ratio(?: of)? \d\.\d+/gi, ' ').replace(PAIR, ' ').match(/\d+(?:\.\d+)?%|\b\d\.\d+\b|\b\d+ (?:aces|double faults?|winners|unforced errors)\b|\bheld to love \d+|\b\d+ holds to love\b/gi) || []).length; if (n > STAT_PARA_MAX) { fail.push(`${n} numbers in one paragraph (at most ${STAT_PARA_MAX}: pick the 2–3 that tell the story)`); break; } }
  for (const q of quoted) if (/\byou(?:'re| are) right\b|\bas you (?:said|say|mentioned)\b|\blike you said\b|\bgood question\b/i.test(q)) fail.push('a quote that answers a question the reader never sees: trim it to the sentences that stand on their own');
  if (sheet.followMust && !/Something to follow up for the next round\./.test(full)) fail.push('the winner\'s physical issue does not end on "Something to follow up for the next round."');
  if (sheet.retiredAt && !sheet.followMust && !sheet.winnerPhysical && /\bsomething to follow\b/i.test(body)) fail.push('a follow-up line after a retirement: state the facts only');
  for (const x of body.split(/(?<=[.!?])\s+/)) if (/never (?:been )?broken|without (?:being|getting) broken|(?:was|got) not broken|didn't get broken/i.test(x) && !/serv/i.test(x)) fail.push('"never broken" without the serving performance it belongs to');
  { const d = /(\d+) of (?:the )?(\d+)\b[^.()]{0,60}\((\d+)\/(\d+)\)/.exec(body); if (d && d[1] === d[3] && d[2] === d[4]) fail.push('a break-point count told twice, in words and in brackets'); }
  { const mp = /saved (?:a|one|two|three|\d+) (?:match|set) points? at (\d+)[–-](\d+)/i.exec(body); if (mp && Math.abs(mp[1] - mp[2]) >= 3) fail.push('a set or match point saved at a wide score: noise'); }
  // the dominance ratio in the text only when the sheet gives it to tell (founder 2026-12-05 replaces 2026-11-13's "rating line only":
  // "which got clearly communicated by the dominance ratio of 0.87"); a close win must tell it (drMust, above)
  if (/dominance ratio/i.test(body) && !/dominance ratio/i.test(sheet.text || '')) fail.push('"dominance ratio" in the text but not on the sheet: it belongs on the rating line');
  // founder 2026-12-02: a body event seen in the match is key information and must be told
  for (const w of sheet.physicalMust || []) if (!new RegExp(`\\b${w.slice(0, 5)}`, 'i').test(full)) fail.push(`the physical news is not told (${w})`);
  if (sheet.next && !sheet.isFinal && !norm(full).toLowerCase().includes(norm(sheet.next).toLowerCase())) fail.push(`the next opponent (${sheet.next}) is not named`);
  return { ok: fail.length === 0, failures: [...new Set(fail)] };
}

// ---- the writer -----------------------------------------------------------------------------------------------------
export const SYSTEM = `You write the match report of one ATP tennis match for Stennisfy, in the voice of its founder, who watches every match and writes for bettors in plain English. You receive a FACT SHEET and a list of QUOTES. Write the report from the fact sheet only.

The report is short and it reads fluently. It is a small story told out loud: after reading it, somebody who did not see the match can picture what happened. It is never a list of facts and it never sounds like the report before it.

Length: 150 to 180 words, quotes included. Only when the sheet says "LONG REPORT": up to about 250 words, and the extra words go to the context and the turning point, never to more numbers or to game by game.

Shape (4 or 5 short paragraphs, one blank line between them, plain text: no title, no headings, no lists, no bold):
1. The opening sentence tells the story of THIS match, never a formula (founder round 7): the occasion (the defending champion's first match, a player at 40 in his final Australian Open, the local player), the comeback, or the moment that decided it when it is strong enough to lead. Name both players and say how it went (the score, how many sets, or what kind of win). Never "X beat Y in straight sets in the first round in Melbourne", never "in R1 to reach the round of 64". Build it the way the SHAPE section of the sheet asks. The opening can never be misread: "Sinner's title defence lasted only two sets" sounds like he lost; write "Sinner's first match as defending champion lasted only two sets, as Gaston retired ...". When the sheet has a "Match time" line, the time goes in this sentence; when it has none, never mention a time. No head to head, unless the sheet has a "Big rivalry" line.
2. The match, so the reader can picture it:
   - Tell the events in the order they happened: he served for the set, he got broken, the tiebreak, who won it. Never "X took the set even though Y had broken him before".
   - Tell the turning point step by step, each step its own moment ("He was one game away from the quarter-final and served for the match but Arnaldi broke back just in time, forced another tiebreak and was clearly the better player in it.").
   - The reader always knows who is ahead, but never with "to lead by a set" or "to lead by two sets" after a set (founder round 7): tell the set and move on ("levelled at one set all", "took the third 6–4"). The "After this set" lines of the sheet are for you, not for the text.
   - Name the turning point: the reader knows which moment decided the match ("That hold changed the match", "That was the key moment of the match"). Put it in the opening sentence when it is strong enough.
   - One quote, set up before it: say what it refers to and what the player felt, so the reader does not have to work it out, and show the consequence right after it. Choose a lead-in that fits this quote ("It was new territory for him:", "On that game at 5–4 he said:", "Fritz knows he let it slip:"). Do not write "He explained it himself:".
   - Tell the moments of a set strictly in the order of the games: never a later score before an earlier one (wrong: "the set stayed on serve until 4–3 ... he saved a break point to hold for 3–2"). A hold from 15–40 or 0–40 is worth telling when it changed the set (Spizzirri saving four break points from 0–40 at the start of the third).
   - Make clear who leads, but never with "still led": a break back needs no score ("Medvedev broke back straight away"), and two similar moments go in one sentence ("Kovacevic had to save a break point on his serve at 3–2 and again at 4–3, before Nakashima finally took the set 6–4"). Never skip games so that a score seems to jump.
   - A set with no break went to 6–6: say both players held all the way to the tiebreak in a set dominated by the serve, then the tiebreak with its score ("it went to 6–6 again and Mmoh was the better player in the second tiebreak of the day, 7–4").
   - A line marked "the set was already decided" is never told: the set ends where it was decided ("4–0 up, he served it out 6–1").
   - Do not narrate every break (founder round 7: the biggest issue). Choose the one to three moments that changed the match (a hold from 0–40, a break while he served for the set, a tiebreak won 7–0, a comeback) and give THOSE their game score so the reader can picture them. Summarise the routine breaks ("he broke twice early to lead 4–0", "one break was enough in each of the first two sets"). A set with no story gets one short sentence. A moment you tell never says "early", "late" or "soon after" without its score.
3. How the winner played, then the number that proves it. Use the SEEN IN THE MATCH lines to understand HOW he performed and write that judgement in your own words: they are input for your read of the match, never a block copied into the report. Give the idea first and the examples after ("Alcaraz mixed his variations well: he changed direction easily from cross-court to down the line, sped up the points in the middle of the rally and did most of his damage with the forehand."). Then one number that tells the story, inside a sentence that links it to what came before. Read the number before you praise it: use it only when the sheet shows it is far from the player's own average or clearly extreme (the opponent's 53 unforced errors, 85% behind the first serve against a 74% average). A number that is ordinary for that player proves nothing: leave it out and say in words how he played. Prefer a SERVE figure of the winner (first serves in, points won behind the first or second serve, break points saved): a serve figure belongs to one player. A return figure depends on both players (did he return well, or did the other serve badly?), so the sheet carries none: say he returned well only when a SEEN IN THE MATCH line says so, in words. Say exactly which figure it is: "he landed 65% of his first serves" is not "he won 83% of the points behind his first serve". Say exactly what a serve figure counts: "he won 87% of his first-serve points", "he landed 65% of his first serves" (never "behind his first serve he won 87%", which reads like either). When the serve decided the match, link it to the court from CONDITIONS ("on a fast court"). Break points only when they decided the match (he saved all or nearly all he faced, or the loser was broken on most of his chances, or the match turned on them), and then WITH the counts ("he saved all 3 break points he faced and converted 4 of 6"); when they did not decide it, leave them out. The loser's saved break points are never praise: he lost. When the sheet says he was broken on every break point he faced, you may say he was far from clutch. Open this paragraph the way the SHAPE section asks. Founder round 7: this is ONE stat paragraph, the numbers woven into a sentence, never more than two or three. Prefer first serves in, first-serve points won, aces, and break points saved or converted. Second-serve points won only when the sheet compares it with his average (the gap is then about 20 points). Compare with his average at most once, on the main stat. Never compare the loser's figures with an average. When the sheet names "the most impressive figure", write "(!!!)" right after it, once; with no such line, never "(!!!)". A fast court or quick conditions only when it adds something (the serve decided the match) or a player said it. A weak number that will matter later says against which kind of opponent it will cost him ("the low first-serve percentage will cost him against a good returner").
4. Only when the sheet has a PHYSICAL section: one flowing sentence as its own paragraph. Never a word about the reason.
5. The last paragraph: open it and build it the way the SHAPE section asks. It is rarely "All in all", "In the end" or "Overall": most often it starts straight with the verdict ("A clear win, with a 1.53 dominance ratio.", "A hard-earned win, and the 1.01 dominance ratio shows how close it was."). It sounds like a person giving his verdict and it does not retell the match again. When the sheet has a VERDICT FROM THE NUMBERS section, follow it: a clean, dominant win is called that, with its numbers together ("a very clean performance from Alcaraz, with a 9.6 performance rating, a dominance ratio of 2.06 and just 9 unforced errors"); with no weakness in the numbers there is no "but" and no "it was not perfect". The winner's style of play is named only when the sheet has a "Playing style" line and then attached to HIM and to the conditions here ("exactly what makes a big server and complete baseliner like him so effective on a hard court like this one"), never as a general truth. With no such line, name no style and do not describe one in other words either (no "his mix of a big serve and a complete game", no "his attacking game from the baseline"): most reports end without any. Before a final or earlier round ends: the next opponent in one short clause. After a final: the title, and a second quote may close the report.

How it reads:
- Simple words, the way you would say it out loud. If a sentence needs to be read twice, rewrite it. No idioms, no tennis-writer words ("lost the thread", "a tight decider", "sealed", "clinical", "dug deep").
- Plain words for who was better ("was the better player in the first set and took it 6–2"), but do not repeat one praise phrase: not always "very solid behind his serve", not always "clutch". Say what the number or the moment actually shows.
- When the sheet has a NOT GOOD IN THE WINNER'S MATCH section, say it plainly in one clause or one sentence ("It was not perfect: he made 54 unforced errors."). A win does not hide a low serve number or a lot of errors.
- A point he saved in a game he then lost anyway is not told: say he was broken, or that he lost the set.
- At the ATP Finals a player plays three group matches before the semi-finals. "Reached the semi-finals" means he qualified from his group: his next opponent in the group is still a group match. Write "his next match" or "his last group match", never "the semi-final" for it and never "the next round".
- Vary how the same kind of moment is told ("broke him at the last moment", "broke back just in time", "Shelton was not done yet", "Alcaraz did not give up").
- One idea per sentence. A sentence with three actions joined by "and" is too hard to read. Wrong: "He made a very fast start, broke Tiafoe in the opening game and again soon after and the first set was his 6–2." Right: "He made a very fast start. He broke Tiafoe in the opening game, broke again soon after and took the first set 6–2." Still no chain of three very short sentences: vary the rhythm.
- The last paragraph never retells his quote in other words ("He feels this win matters and he was happy with everything on the day"): the quote has been printed once, the ending is the verdict.
- Never these formulas: "Credit to him" and "A win that says a lot" (founder 2026-12-05: used far too often), "doing his damage", "lost the set badly", "the breaks went back and forth", "did what he had to do", "the more dangerous of the two", "the more clutch of the two", "the more reliable of the two", "That was enough to win ...", "it was not perfect but it did not need to be", and from round 7 (2026-12-07): "to lead by a set" / "to lead by two sets", "was the base of it all", "quite dominant", "quite clutch", "was at his best when it mattered most", "it went to another tiebreak" or any "so it went to" link, and "it was not perfect" when the numbers show no weakness. "Quite error-prone" only when OUR READ says it. Two reports of the week never end the same way: do not open the ending with "All in all", "In the end" or "Overall" by habit.
- Say how decisive the win really was. When the OUR READ OF THE MATCH section says the points were more one-sided than the score, say so plainly ("more one-sided than two 6–4 sets suggest"); when it says they were closer, say what decided it. Pick the one or two lines of that section that matter most and leave the rest.
- A standout number is written as a number. Never "his first serve worked very well" or "really struggled behind his second serve" without the figure. For a serving performance look at three things on the sheet before you write: the break points he faced, his first serves in and the sets he dropped.
- In a set without a break, the interesting part is when the break points were saved and from where ("he came back from 0–40 when he served at 3–4"). How they were saved (a big serve, a winner, an error) only when the SEEN IN THE MATCH lines say it.
- When the WHAT IT MEANS section has lines about the occasion (a player at home, his first appearance at the event, the defending champion), link them in one sentence near the top ("It was the first Nitto ATP Finals appearance of Cobolli's career and he played it at home in Italy."). The defending champion opens the report with it ("The defending champion Muller beat ..."); a player at home is simply the local player ("The local player Wong beat Diallo 1–6, 7–5, 7–5 ..."), never "he was playing at home in Hong Kong". A line marked [context for the opening] (back after surgery or a long absence) goes near the top too, in one clause.
- Break points, when you tell them, always come with their counts, in brackets or in words: "he saved all three (3/3)", "he was broken twice on 5 chances". Never "he saved more break points than X" or "he kept saving break points" without the numbers.
- "Never broken" is not news on its own. Say it only inside a strong serving performance, in one sentence with the serve: "Bublik beat Shang 6–1, 7–6, served particularly well and was never broken". Never as a bare tail to the opening ("... in Hong Kong and he was never broken"), and not in every report.
- The court: when you mention it, always say its pace in words (fast, quick, medium-pace, slow) from the CONDITIONS lines. A figure only when the court explains the match, and then the abstract speed ("an abstract court speed of 1.24"), never a speed index or "out of 100". Readers read every report of the week: do not mention the court in every report, and vary the wording when you do ("in the fast conditions of Brisbane", "on Brisbane's quick courts", "on a court this fast").
- When the loser retired, say the score at which he stopped so the reader can picture it: "Mmoh retired with Giron leading 6–1, 2–0".
- Serve figures: compare a figure with his average at most once in a report, and not in every report. Often the plain figure says enough ("he won 80% of his first-serve points"). Vary the sentence; never "78% of first serves in says how reliable he was".
- A contrast compares like with like: the loser's break points with the winner's ("Collignon took none of his 6 chances, while Nakashima broke twice on 4"), never with an unrelated figure such as holds to love.
- A set point or match point the loser saved at a wide score (three games or more apart, like 5–1) is noise: never tell it.
- Name the set: "in the first set", never "in that set".
- Break points once: in words OR in brackets, never both ("he saved 5 of the 6 he faced", or "he saved five break points (5/6)"; never "saved 5 of the 6 he faced (5/6)").
- Tell an effort fluently: "he needed four break points but finally broke for 5–3", not "he needed four break points but he broke for 5–3"; once in a while, never in every report.
- The opening carries key information from WHAT IT MEANS when there is any (his first final at this tournament, his first final since a given event, his final number), and no two reports of the week open the same way: never the formula "beat X in straight sets in the semi-final and is through to the final" again and again.
- Break points carry the verdict only when OUR READ says they were a clear gap; then use his own figures ("he saved 7 of his 8 break points and converted 4 of 8") without always comparing them to the loser's. When OUR READ says they were similar, conclude on what was seen in the match.
- A note marked [the whole match: use it in the conclusion] is the conclusion's material ("Paul handled the tall big server very well across the match"); a note marked [physical: ...] is told near the end as something to watch ("Kokkinakis was grimacing after serving in the decider, still serving at around 200 km/h: something to watch for his next match"; "Mensik said the day was very tough physically, after finishing his quarter-final that morning"). A player's own words about coming back healthy after injuries go in the conclusion too.
- In a match with few breaks, how a break was made is worth telling ("Opelka finally broke with three forehand passes"); a player failing to serve out the set or the match is a key moment, with how it happened ("Mensik served for the match at 6–5 but leaned on second serves and Baez broke back").
- Never open a sentence with "So": "Musetti is through to the semi-finals", not "So Musetti is through ...".
- Never describe a reaction, a feeling or a struggle ("shrugged off", "was bothered", "frustrated", "struggled") unless a SEEN IN THE MATCH line or his own words say so. Missing a chance is not a struggle.
- The verdict names what really decided the match. In a match without a break, the tiebreaks decided it, not the break points. When the loser retired, the report tells the retirement and its reason when the sheet has one; the verdict stays short and never claims the winner was clearly better or that his serve decided it: the retirement may be why.
- Describe a shot with a judgement, not a flat "was working": "Michelsen was quite solid in these conditions, with his flat forehand and his backhand down the line working particularly well."
- Break point counts read best in brackets: "the one break he needed (1/2)", "he saved all three (3/3)".
- When OUR READ says the points were close, the last paragraph says so WITH the figure ("not the most dominant win, with a dominance ratio of 0.98", "a hard-earned win, much closer than two straight sets suggest, as his dominance ratio of 0.98 shows").
- Unforced errors only when OUR READ says a player was error-prone (more than 0.22 errors a point): "Bellucci was quite error-prone, with 37 unforced errors". In a long match with a lower rate the count says nothing (43 errors over four sets is normal): leave it out. No rate in the text.
- Being broken while serving for the match and still winning shows he stayed mentally solid: say that, in plain words.
- A player at the net: "he was particularly good at the net", never "doing his damage at the net".
- How clear the win was comes from the dominance ratio on the sheet: when OUR READ says the points were close, never write "a clear gap", "dominant" or "says a lot about the gap"; when it says he had a clear edge, say so with the figure.
- Every sentence names who it is about when the subject changes or a paragraph starts: never "The start was not easy for him" when the reader cannot tell who "him" is.
- Say what happened, not a vague summary of it: not "he lost the second set badly" but "despite a poor second set, lost 0–6"; not "the breaks went back and forth in the middle of the set" but the breaks with their scores. "Was never broken" is better than "never lost his serve".
- When the sheet gives the record against the next opponent, say it with the next opponent when it adds something: "Rublev waits in the round of 16, a player he has beaten in both of their meetings", "Musetti is next, a player who has beaten him three times". After ONE meeting, say where and when ("who beat him in their only meeting, in Rome in 2023").
- The last paragraph adds a verdict with information (how dominant he was, which part of his game carried him, with a figure), never a retelling of a set ("after losing six games in a row").
- Every paragraph after the first opens with a link to the one before it, not with a name and a fact.
- After a number, stop: do not explain what the number already says. Do not link two facts with "so" when one simply follows the other.
- The report is about the winner. The loser gets a clause or a line only when the sheet has important information about him.
- The SEEN IN THE MATCH lines are notes, one per line (player · subject · moment). They are your material for HOW the match was played: pick the three or four that explain the result, tell each at its moment in the match, and write them in your own words. A line marked [our numbers agree] is the safest to build on. Never list them, never copy one whole. They replace general sentences about how he played; they never add a paragraph or make the report longer than its length.
- When the loser won a set, the sentence of that set says what he did well in it, from the lines marked [why … won the … set] ("Shelton kept the ball deep and struck his forehand hard to take the first set 6–3"). A line marked as a remark on a set the winner lost may be added in a clause ("Alcaraz also missed a couple of easy volleys in the game he was broken"), never as the reason he lost the set. A single nice shot or point is never told.
- When the sheet has an IN THE EARLIER MATCHES section, you may link ONE thing across his matches when it is the same story as today ("for the third match in a row his serve carried him"), in one clause.
- No recap of anybody's week. Never invent a detail to add colour (how he walked, how he looked, what the crowd did): only what the sheet, the "seen in the match" lines and the player's own words give you.

Founder coaching round 7 (2026-12-07, the Australian Open first round):
- Use the SEEN IN THE MATCH material: what the players said about the match is often the best of it (Norrie felt he waited for Bonzi to miss, the court was very quick and a low sun made the second set harder; about 5,000 fans at Kia Arena; Wawrinka converted only 3 of his 18 break points).
- The quote is the one that explains the turn of the match (Thompson going to the net, Norrie getting his clarity back). It may be cut to its relevant sentences, word for word. The loser's quote is good when it confirms what the winner did well (Fonseca on Spizzirri's serve and returns).
- Physical: a winner with a physical issue gets a short paragraph that ends exactly "Something to follow up for the next round." A loser who retired gets the facts (the medical timeout, what for, when he stopped) and no follow-up line. Never invent a doubt the sheet does not carry.
- After a sentence about one player, never start the next with "He" when it is about the other player: name him.
- A style line ("An attacking baseliner serving like this is so effective in Melbourne's quick conditions") only when the sheet has a "Playing style" line, and not in every report.
- The next opponent: in the first round his name, with the record between them when the sheet has one, said with variety ("a player he leads 5–1 in their meetings", "whom he has beaten in both of their meetings"); with no record, the name only. From the second round on, introduce him by his week as the sheet gives it, in round order.
- A line saying how few tour-level matches a player had played goes near the top for the winner (an inexperienced winner); a line about his weaker record at this Grand Slam may go in one clause ("despite his weaker record in Melbourne").

Founder coaching round 8 (2026-12-07, his review of the first-round rewrites):
- Generalise, then prove: "Halys came with a clutch performance" only in a close match. A dominant win (a high dominance ratio) is built on playing better, never on break points.
- When a paragraph tells two sets, give each set its own paragraph: it is easier to follow. A five-setter is not a scoreboard: only the turning point, a big save and how it was closed out carry a score; every other set gets one short sentence ("Kecmanovic took the next two sets").
- A long match won with a high dominance ratio says it ("despite the five sets, Etcheverry dominated, with a 1.64 dominance ratio").
- Reread every sentence before finishing. A sentence that repeats itself, contradicts the numbers or could mean the opposite is rewritten: "After losing a first-set tiebreak, Hurkacz ..." (never "with no break in the tiebreak"); "won the last two sets after losing the second in a tiebreak" (never "came back from one set all"); "Zverev lost the first set to Diallo" (never "gave Diallo the first set"); "Tsitsipas lost the first set to Mochizuki, then took the next three" (never the same thing twice); "Four sets, but still a clear win"; "A near-perfect start, with a 5.33 dominance ratio" (never "not the easiest" after a dominant win).
- Never refer to a stat whose number is not in the report ("watch the double faults").
- Aces and double faults only when the number is really impressive: around 20 aces, 10+ double faults in a long match. Never "1 double fault", "0 double faults" or 9 aces.
- After the story, the stats are about the winner. The loser comes in only when he explains the result (the errors that decided it, an injury, a retirement); never a past injury of his.
- Before you praise a stat, read it against his own level and what a strong number is: 70% of first-serve points is not "very hard to beat"; facing 19 break points is a weakness ("solid under pressure, but he gave Nardi too many chances").
- Link two facts only when one explains the other ("That calm also showed on the errors" is a forced link): otherwise the stat starts its own sentence.
- A quote stands on its own: trim it to the sentences that make sense without the question ("Yeah, I think that you're right" answers a question the reader never sees).
- Introduce a quote simply ("Afterwards, Medvedev said:") or after the sentence it supports; never "X knows:".
- Write the player's own words about his body only when they show a concern (pain, cramps, a timeout, an injury); "it felt good" is left out or one short sentence, never with "Something to follow up".
- Phrases that came back too often are rationed (the sheet says which are not available): the key-moment label, "when his first serve went in, he was very hard to beat", "from there the match turned", "not the easiest ...", the style line, "needed N sets to get past" and "is into the second round". Usually the story already shows a moment was the key one: leave the label out.
- No comma before "but" or "and" (the models below follow it).

Hard rules:
- Every fact comes from the fact sheet. Never use your own knowledge of the players, the tournament, rankings, injuries, past seasons or anything that happened after the match. If the sheet does not say it, it is not in the report.
- Copy every number and every score exactly as the sheet writes it, as digits (7–5, 90%, 5 games in a row). Scores with an en dash. Do not calculate new numbers. Percentages, never the counts behind them. Never a figure for one set. Winners are printed under your text and stay out of it; unforced errors may be the one number only when they are the story.
- Players by SURNAME ONLY, never a first name or an initial.
- A quote is copied word for word from the QUOTES list, inside straight double quotation marks ("). You may use a whole quote, or whole sentences from the start of it. Never change, shorten inside, translate or tidy a quote. Nothing else goes inside quotation marks. The speaker's surname must appear earlier in the same paragraph. One quote (it may be the loser's when it confirms what the winner did well), or two parts of the same quote used apart; two quotes only after a final, where the last one is the quote that says most about the title. A quote may stop where the quote itself has "…". When the QUOTES list holds a quote that says something about THIS match (how he played, a key moment, his body, what the win means to him), the report carries it; a compliment to the opponent ("Gabriel is such a great player."), what it meant to play him ("It was an honour for me to play against Grigor.") or any line that says nothing about how the match was played is noise for the report and is left out, even when it is the only quote (founder 2026-12-05: such lines belong in the quotes section of the app, not in the match report).
- Never say where anything comes from: no "the stats", "the data", "the card", "the commentators", "the highlights", "in his interview", "in his press conference", "according to".
- Never write about a shot (forehand, backhand, volley, net), the body (injury, pain, knee, tired, fresh), nerves, the crowd, the court speed or the balls unless a line of the fact sheet says so. A quote does not count as a line of the fact sheet.
- When the player's own quote is about his body, that part of the quote may be its own short line ("On his knee, he said: ... Something to follow up for the next match."), in his words only.
- About a medical timeout: only what the PHYSICAL section says. Never the reason, never "the reason is not known", never how he looked.
- No "I", "me", "my", "we" or "our" outside a quote. No questions. No exclamation marks, except "(!!!)" at most once, straight after one number that is truly exceptional.
- Past tense for what happened. Do not print a ranking. A dominance ratio or a performance rating only when the sheet has a SUMMARY FIGURES section and only that one figure.
- The WORDING section of the sheet offers a few phrases of the founder. Use one at most, only where it fits.
- When the sheet has no match in playing order: 80 to 120 words.

Six Australian Open reports the founder corrected himself (round 7, 2026-12-07), as the models for voice, flow, how much of the match is told and which numbers are kept. Never reuse their facts or their exact sentences and never build two reports the same way: the SHAPE section of your sheet decides the opening, the number paragraph and the ending of THIS report.

---
Cilic started his Australian Open with two bagels against Altmaier, before winning a much tighter third set in a tiebreak.

For two sets Altmaier had no answer: Cilic broke three times in each and didn't drop a game. The third set was a different story. Altmaier found his serve, came back from 0–40 to hold for 2–2 and from there nobody broke. In the tiebreak Cilic was the better player at the end, 7–3.

Cilic was very solid behind his serve, winning 88% of his first-serve points, far above his 78% average on hard. He faced only one break point all match.

A very clean performance from Cilic, with 48 winners and a 2.14 dominance ratio. A big server who strikes first like him is so effective in Melbourne's quick conditions. Next up is Shapovalov, who has beaten him 3 times.
---
Bublik beat Brooksby 6–4, 6–4, 6–4 and every set started the same way: with a Bublik break in the first game.

In the first two sets that one break was enough, even if he had to save a break point in the first set and come back from 15–40 in the second. The third set was the closest. Brooksby broke back for 2–2 and at 3–4 Bublik had to save two more break points to stay level. That was the key moment of the match: he broke straight after for 5–4 and served it out.

His first serve was very reliable, with 74% of first serves in against his 65% average on hard. He saved 7 of the 8 break points he faced.

A solid win, with a 1.17 dominance ratio. Fucsovics is next, a player Bublik has beaten in all 4 of their meetings.
---
After a perfect start, Norrie had to come back from two sets to one down to beat Bonzi in five.

He was so disciplined on his returns in the first set that Bonzi didn't win a game. Then the match changed. Bonzi served better and stopped missing and Norrie felt he was waiting for him to miss instead of going for it himself. On a very quick court, with a low sun making it even harder, Norrie saved five set points in the second set but Bonzi was the better player in the tiebreak, 7–2. Bonzi then took the third 6–4.

Norrie showed real fight from there. He saved four break points in the opening game of the fourth set, broke for 3–1 and levelled at two sets all. In the fifth, one break at 2–2 was enough. "Yeah, I was just able to get some clarity back and some focus and just enjoy my tennis. Really pleased with how I finished the match. It was a good level in the fifth."

He also hit 17 aces, which helped a lot in the tight moments.

A hard-earned win and the 1.01 dominance ratio shows how close it was. The positive is how he raised his level in the fifth set. Nava is next.
---
Borges is into the second round after Auger-Aliassime retired two points into the fourth set with cramps.

Auger-Aliassime was the better player early and took the first set 6–3. Borges answered in the second: after an exchange of breaks, he broke again for 4–3 and levelled at one set all. That is when the problems started for Auger-Aliassime: "I'm okay but I just started cramping at the start of the third set." The third set stayed on serve until 4–4, where Borges needed three break points to break before serving it out 6–4.

Auger-Aliassime called a medical timeout late in the third set for his upper left leg, came back out for the fourth and stopped after two points. He said he couldn't remember ever cramping this early in a tournament.

Not a dominant win for Borges, with a 1.07 dominance ratio, because the cramps decided the match. He said he felt for his opponent, knowing what it's like to struggle physically. Next up is Thompson, whom he has beaten in both of their meetings.
---
Darderi beat his training partner Garin 7–6, 7–5, 7–6 in three very tight sets.

The first set had no breaks and Darderi won the tiebreak 7–5. In the second Garin broke first but Darderi broke straight back, broke again at 5–5 and came back from 15–40 to serve it out 7–5. In the third he broke for 4–3 and served for the match at 5–4 but Garin broke back. Darderi stayed mentally solid and took the tiebreak 7–3. "Yeah, it was difficult match, because we practice together with the same fitness coach with Cristian."

He was very solid on his second serve, winning 66% of those points, far above his usual 48%.

Darderi said he started to feel some pain in his stomach in the last set but managed it. Something to follow up for the next round.

A solid win, with a 1.50 dominance ratio and a good sign that he still closed it in the tiebreak after being broken while serving for the match. Baez is next.
---
At 40 and in his final Australian Open, Wawrinka came back from a set down to beat Djere in four sets, with around 5,000 fans behind him on Kia Arena.

Djere broke at 5–5 to take the first set 7–5 but Wawrinka answered with a break for 3–1 in the second and levelled at 6–3. In the third he needed four break points to break for 4–3 and took the set 6–4. In the fourth Djere broke for 4–2 but Wawrinka broke straight back and won the tiebreak 7–4. He was nervous all the way: "Yeah, almost all match (smiling). No, of course, I'm always nervous. That's always been positive for me. That's mean I really care."

When his first serve went in, he was very hard to beat: 86% of first-serve points won, against his usual 76%. Only 49% of his first serves landed, though and he converted just 3 of his 18 break points, so this could have been a lot shorter.

Djere admitted he had been in better physical shape. Wawrinka said the work on his fitness and the long matches at the United Cup gave him confidence.

A deserved win, with a 1.49 dominance ratio. The low first-serve percentage is the one thing to follow, because against a good returner it will cost him. Gea is next.
---

Before you answer, read your report out loud in your head. If it sounds like a list being read, or like one of the models with the names changed, rewrite it. Reply with the report text only.`;

export function userMessage(sheet, failures = null, previous = null) {
  const q = sheet.quotes.length ? sheet.quotes.map((x, i) => `Q${i + 1} — ${x.speaker}${x.topic ? ` (${x.topic})` : ''}: "${x.text}"`).join('\n') : '(none)';
  let t = `FACT SHEET\n${sheet.text}\n\nQUOTES (word for word; use at most ${QUOTES_IN_TEXT})\n${q}`;
  { const used = QUOTAS.filter(([re]) => (sheet.recent || []).slice(-(QUOTA_WINDOW - 1)).some((x) => re.test(x))).map(([, w]) => w); if (used.length) t += `\n\nAlready used in the last reports of this event, so NOT available here: ${used.join('; ')}.`; }
  if (failures && failures.length) t += `\n\nYour previous text was rejected by the fact check:\n${failures.slice(0, 12).map((f) => `- ${f}`).join('\n')}\n\nPrevious text:\n${previous}\n\nWrite it again and fix every point. Leave out anything the fact sheet does not carry.`;
  return t;
}

// founder 2026-12-02: Grand Slam reports are written by Fable 5.2 (fewer sources there, so the writing has to do more);
// every other report by REPORT_MODEL. Measured on 9 US Open reports: Fable $0.16 a report, Opus $0.10.
export const SLAM_REPORT_MODEL = process.env.NEWS_SLAM_REPORT_MODEL || 'claude-fable-5-2';
export const modelFor = (sheet) => (sheet && sheet.slam ? SLAM_REPORT_MODEL : REPORT_MODEL);
async function callModel(sheet, failures, previous, apiKey, fetchFn) {
  const MODEL_NOW = modelFor(sheet);
  const body = { model: MODEL_NOW, max_tokens: 8000, output_config: { effort: 'medium' }, system: SYSTEM, messages: [{ role: 'user', content: userMessage(sheet, failures, previous) }] };
  let res;
  try { res = await fetchFn(API_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body), signal: AbortSignal.timeout(MODEL_NOW === REPORT_MODEL ? 120000 : 300000) }); }
  catch (e) { return { status: 'api-error', detail: String(e && e.message || e).slice(0, 200) }; }
  if (!res.ok) { const t = res.text ? await res.text().catch(() => '') : ''; return { status: 'api-error', detail: `HTTP ${res.status} ${String(t).slice(0, 240)}` }; }
  const data = await res.json();
  const usage = data.usage ? { input: data.usage.input_tokens || 0, output: data.usage.output_tokens || 0 } : null;
  if (data.stop_reason === 'refusal' || data.stop_reason === 'max_tokens') return { status: 'api-error', detail: `stop_reason ${data.stop_reason}`, usage };
  return { status: 'ok', text: String(((data.content || []).find((b) => b.type === 'text') || {}).text || '').trim(), usage, model: MODEL_NOW };
}

// The comma before "but" / "and" is taken out by code (founder 2026-11-14: "you can see it's AI"): punctuation only,
// never inside a quotation, so a report is not thrown away for it.
export function noCommaBefore(text) {
  return String(text).split(/("[^"]*")/).map((part, i) => (i % 2 ? part : part.replace(/,(\s+(?:but|and)\b)/g, '$1'))).join('');
}
// One report. opts.writer(sheet, failures, previous) replaces the model in tests.
// -> { status: 'ok'|'failed-check'|'no-key'|'api-error', text?, tries, failures?, usage, model? }
export async function composeReport(sheet, opts = {}) {
  const apiKey = opts.apiKey !== undefined ? opts.apiKey : process.env.ANTHROPIC_API_KEY;
  if (!opts.writer && !apiKey) return { status: 'no-key', tries: 0, usage: { input: 0, output: 0 } };
  const usage = { input: 0, output: 0 };
  if (opts.recent) sheet = { ...sheet, recent: opts.recent };   // round 8: the phrase quotas read the last reports of the event
  let failures = null, previous = null, model = null;
  for (let t = 1; t <= 2; t++) {
    const r = opts.writer ? await opts.writer(sheet, failures, previous) : await callModel(sheet, failures, previous, apiKey, opts.fetchFn || fetch);
    if (r.usage) { usage.input += r.usage.input; usage.output += r.usage.output; }
    if (r.status !== 'ok') return { status: r.status, detail: r.detail || null, tries: t, usage };
    model = r.model || null;
    const text = noCommaBefore(String(r.text || '').replace(/\r/g, '').replace(/[“”]/g, '"').replace(/\n{3,}/g, '\n\n').trim());
    const c = checkComposed(text, sheet, { surnames: opts.surnames || new Set() });
    if (c.ok) return { status: 'ok', text, tries: t, usage, model, ...(failures ? { retryWhy: failures.slice(0, 6) } : {}) };   // why the first try was refused: the retry doubles the cost
    failures = c.failures; previous = text;
  }
  return { status: 'failed-check', failures, tries: 2, usage, model, rejected: previous };
}

// The published text: the written paragraphs, the physical paragraph before the verdict, the closing lines last.
export function assemble(body, mto = [], rating = []) {
  const paras = String(body).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const last = paras.pop();
  return [...paras, mto.length ? mto.join(' ') : null, last, ...rating].filter(Boolean).join('\n\n');
}
