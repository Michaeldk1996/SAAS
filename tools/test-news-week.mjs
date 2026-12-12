// News ticker — the tournament week from our own box scores (founder 2026-12-09): Conditions + facts of the week.
// Each check names the mutation it catches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weekMatches, poolOf, comparisonFor, conditionsText, conditionsItems, factItems, atEvent, eventWord,
  CONDITIONS_MIN_MATCHES, FACTS_MIN_MATCHES } from './news-ticker/week-items.mjs';

// one complete box score: service games held/total, 1st serve won/in, aces, return games won/total, bp saved/faced
const side = ({ sg = [10, 10], fs = [30, 40], aces = 5, rg = [2, 10], bp = null }) => {
  const r = { 'Games:Service games won': { won: sg[0], total: sg[1] }, 'Service:1st serve points won': { won: fs[0], total: fs[1] },
    'Games:Return games won': { won: rg[0], total: rg[1] }, 'Service:2nd serve points won': { won: 10, total: 20 }, 'Return:1st return points won': { won: 10, total: 40 },
    'Return:2nd return points won': { won: 8, total: 20 }, 'Points:Total Points Won': { won: 60, total: 120 }, 'Points:Service Points Won': { won: 40, total: 60 },
    'Points:Return Points Won': { won: 20, total: 60 } };
  if (bp) r['Service:Break Points Saved'] = { won: bp[0], total: bp[1] };
  return { 'Service:Aces': aces, 'Service:Double Faults': 2, 'Service:1st serve percentage': 66, 'Service:1st serve points won': 75, 'Service:2nd serve points won': 50,
    'Return:1st return points won': 25, 'Return:2nd return points won': 40, 'Points:Winners': 20, 'Points:Unforced errors': 15, 'Points:Total Points Won': 50,
    'Points:Service Points Won': 66, 'Points:Return Points Won': 33, 'Games:Service games won': 100 * sg[0] / sg[1], 'Games:Return games won': 20, raw: r };
};
let n = 0;
const M = (o = {}) => { n++; return { id: 'past-' + n, date: o.date || '2026-11-10', finishedAt: (o.date || '2026-11-10') + 'T15:00:00Z', tourBadge: 'ATP', tournamentKey: '1681',
  p1: o.p1 || 'A. Zverev', p2: o.p2 || ('B. Rival' + n), p1Key: o.k1 || 1980, p2Key: o.k2 || (5000 + n), qualifying: !!o.q, retired: !!o.ret, walkover: false,
  tournamentRound: o.round || 'ATP Stockholm - 1/16-finals', finalScore: { winner: 'p1', sets: o.sets || [{ p1: 6, p2: 4 }, { p1: 7, p2: 6 }] },
  matchStats: o.ms || { p1: side(o.a || {}), p2: { ...side(o.b || {}), 'Points:Winners': 18 } } }; };

test('population: main draw, finished, complete box score; qualifying, a retirement and a thin box score are out', () => {
  const thin = M(); delete thin.matchStats.p1['Points:Winners']; delete thin.matchStats.p1['Return:1st return points won'];
  const ms = weekMatches([M(), M({ q: true }), M({ round: 'Stockholm - Qualification' }), M({ ret: true }), thin]);
  assert.equal(ms.length, 1, 'mutation: a qualifying match, a retirement or a thin box score counted');
});

test('pool: holds, 1st serve, aces both players, tiebreak sets from the set scores', () => {
  const t = poolOf([M({ a: { sg: [10, 10], fs: [30, 40], aces: 7 }, b: { sg: [8, 10], fs: [20, 40], aces: 3 } })]);
  assert.deepEqual([t.held, t.games, t.fsWon, t.fsIn, t.aces, t.tbSets, t.sets], [18, 20, 50, 80, 10, 1, 2]);
});

const HP = { baseline: { indoorHard: { metrics: { hold: { value: 0.81, n: 999 }, firstServeWon: { value: 0.73, n: 999 }, acesPerMatch: { value: 13.4, n: 999 }, tiebreaksPerSet: { value: 0.21, n: 999 } } } },
  events: { 1681: { baseline: 'indoorHard', past: { metrics: { hold: { value: 0.80, n: 300 }, firstServeWon: { value: 0.72, n: 300 }, acesPerMatch: { value: 11.7, n: 300 }, tiebreaksPerSet: { value: 0.20, n: 300 } } } } } };

test('Conditions text: this week, then earlier editions and the tour, labelled once; a verdict only at 3+ points', () => {
  const cmp = comparisonFor('1681', '2026-11-09', HP, null);
  const t = { matches: 21, held: 83, games: 100, fsWon: 74, fsIn: 100, aces: 294, tbSets: 11, sets: 48 };
  assert.equal(conditionsText('Stockholm', t, cmp), 'Stockholm after 21 matches: service games held 83% (earlier editions 80%, ATP indoor hard 81%), first-serve points won 74% (72%, 73%), 14.0 aces a match (11.7, 13.4), 11 of 48 sets to a tiebreak (20%, 21%). Holding serve has been easier than in earlier editions.');
  assert.ok(!/easier|harder/.test(conditionsText('Stockholm', { ...t, held: 82 }, cmp)), 'mutation: a verdict under 3 points');
  assert.match(conditionsText('Stockholm', { ...t, held: 76 }, cmp), /harder than in earlier editions\.$/);
  // no comparison at all: the figures alone, nothing invented
  assert.equal(conditionsText('Paris', t, comparisonFor('9999', '2026-11-01', HP, null)), 'Paris after 21 matches: service games held 83%, first-serve points won 74%, 14.0 aces a match, 11 of 48 sets to a tiebreak.');
});

test('Conditions: the event-hold archive stands in only when it ends before this edition began', () => {
  const EH = { events: { 580: { to: '2026-01-31', matches: 100, held: 800, games: 1000, fsWon: 700, fsPlayed: 1000, fsMatches: 100 } } };
  assert.equal(comparisonFor('580', '2027-01-18', null, EH).past.hold, 0.8);
  assert.equal(comparisonFor('580', '2026-01-20', null, EH).past, null, 'mutation: an archive that holds this very edition used as "earlier editions"');
});

test('Conditions items: one a day, from the minimum number of matches, cumulative', () => {
  const days = ['2026-11-09', '2026-11-09', '2026-11-09', '2026-11-10', '2026-11-10', '2026-11-10', '2026-11-11'];
  const items = conditionsItems({ key: '1681', season: '2026', name: 'Stockholm', matches: days.map((d) => M({ date: d })), howItPlays: HP, eventHold: null });
  assert.equal(CONDITIONS_MIN_MATCHES, 6);
  assert.deepEqual(items.map((x) => x.id), ['conditions-1681-2026-11-10', 'conditions-1681-2026-11-11'], 'mutation: an item from fewer matches');
  assert.match(items[1].text, /^Stockholm after 7 matches/);
  assert.equal(items[0].type, 'conditions'); assert.equal(items[0].player, undefined, 'about the event, no player');
});

test('Facts: not yet broken, the aces leader — each against THIS field, never his own average', () => {
  const ms = [];
  for (let i = 0; i < FACTS_MIN_MATCHES; i++) ms.push(M({ p2: 'B. Rival', k2: 7000, a: { sg: [10, 10], aces: 15, rg: [4, 10] }, b: { sg: [7, 10], aces: 3, rg: [0, 10] } }));
  const f = factItems({ key: '1681', season: '2026', name: 'Stockholm', matches: ms });
  const t = (k) => (f.find((x) => x.id.includes(`-${k}-1980`)) || {}).text;
  assert.equal(t('unbroken'), 'Zverev has held all 80 of his service games in Stockholm, the only player in the field not yet broken (the field holds 85%).');
  assert.ok(!f.some((x) => /-return-/.test(x.id)), 'founder 2026-12-09: no returning fact (facts are about holding serve)');
  assert.match(t('aces'), /^Zverev leads the field in Stockholm with 120 aces in 8 matches; next is Rival with 24\.$/);
  assert.ok(f.every((x) => !/average this season|52 weeks|his own/.test(x.text)), 'mutation: a comparison with his own season');
  assert.deepEqual(factItems({ key: '1681', season: '2026', name: 'Stockholm', matches: ms.slice(0, FACTS_MIN_MATCHES - 1) }), [], 'mutation: facts from a field too small');
  // two players not broken: "one of two"
  ms.push(M({ p1: 'C. Alcaraz', k1: 2382, a: { sg: [16, 16] } }), M({ p1: 'C. Alcaraz', k1: 2382, a: { sg: [16, 16] } }));
  assert.match(factItems({ key: '1681', season: '2026', name: 'Stockholm', matches: ms }).find((x) => x.id.includes('unbroken-2382')).text, /one of two players not yet broken/);
  // he then loses without being broken: out of the draw, no longer "not yet broken" (mutation: an eliminated player kept)
  ms.push(M({ p2: 'C. Alcaraz', k2: 2382, a: { sg: [10, 10] }, b: { sg: [16, 16] } }));
  const g = factItems({ key: '1681', season: '2026', name: 'Stockholm', matches: ms });
  assert.ok(!g.some((x) => x.id.includes('unbroken-2382')));
  assert.match(g.find((x) => x.id.includes('unbroken-1980')).text, /the only player in the field not yet broken/);
});

test('Facts: a close race is no fact (the leader must stand out)', () => {
  const ms = [];
  for (let i = 0; i < FACTS_MIN_MATCHES; i++) ms.push(M({ p2: 'B. Rival', k2: 7000, a: { sg: [9, 10], aces: 10, rg: [1, 10] }, b: { sg: [9, 10], aces: 9, rg: [1, 10] } }));
  assert.deepEqual(factItems({ key: '1681', season: '2026', name: 'Stockholm', matches: ms }).map((x) => x.id), [], 'mutation: no margin over the next player / the field');
});

test('event wording', () => {
  assert.equal(eventWord('Finals'), 'ATP Finals'); assert.equal(atEvent('Finals'), 'at the ATP Finals');
  assert.equal(atEvent('Australian Open'), 'at the Australian Open'); assert.equal(atEvent('Stockholm'), 'in Stockholm');
});

// ---- the injury tracker ----
import { injurySigns, injuryItems, INJURY_GAP_DAYS } from './news-ticker/injury-tracker.mjs';
const WD = (key, name, at, reason, city) => ({ id: `wd-2026-${city}-${key}`, type: 'status', category: 'Withdrawals', playerId: key, player: name, city, tournament: city + ' Open', timestamp: at, ...(reason ? { reason, reasonBasis: 'official ATP draw sheet' } : {}) });
const Q = (key, name, at, topic, id) => ({ id, type: 'quote', category: 'Injuries', playerId: key, player: name, tournament: 'Finals - Turin', timestamp: at, topic, text: 'x' });

test('injury tracker: one story per player from every sign we hold, in time order, dated by the latest', () => {
  const items = [WD('100', 'Tsitsipas', '2026-10-25T10:00:00Z', 'right shoulder', 'Basel'), WD('100', 'Tsitsipas', '2026-11-03T10:00:00Z', 'right shoulder', 'Paris'),
    { id: 'status-ret-9', type: 'status', category: 'Withdrawals', playerId: '100', player: 'S. Tsitsipas', opponent: 'A. Fils', tournament: 'Paris', timestamp: '2026-11-05T12:00:00Z', text: 'S. Tsitsipas retired against A. Fils at 6–4 2–1 in the main draw second round.' }];
  const mto = { matches: { 77: [{ player: 'Stefanos Tsitsipas', p1: 'Stefanos Tsitsipas', p2: 'Arthur Fils', calledAt: '2026-11-05T11:00:00Z', games: [[4, 1], [6, 2]] }] } };
  const cardOf = (k) => (k === '77' ? { p1: 'S. Tsitsipas', p2: 'A. Fils', p1Key: 100, p2Key: 200, tour: 'ATP Paris' } : null);
  const out = injuryItems(injurySigns({ items, mto, cardOf }));
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'injury-100-2026-10-25');
  assert.equal(out[0].timestamp, '2026-11-05T12:00:00Z', 'dated by the latest sign');
  assert.equal(out[0].text, 'Injury watch, Tsitsipas: 4 signs in 2 weeks. 25 Oct, Basel: withdrew (right shoulder). 3 Nov, Paris: withdrew (right shoulder). 5 Nov, Paris: medical timeout at 1–2 in set 2 against Fils. 5 Nov, Paris: retired against Fils at 6–4 2–1.');
});

test('injury tracker: one sign is no story; signs far apart are two stories; no reason is said so, never guessed', () => {
  assert.deepEqual(injuryItems(injurySigns({ items: [WD('1', 'Ruud', '2026-05-01T10:00:00Z', null, 'Rome')] })), [], 'mutation: a story from one sign');
  const far = injuryItems(injurySigns({ items: [WD('1', 'Ruud', '2026-03-01T10:00:00Z', null, 'Miami'), WD('1', 'Ruud', '2026-03-10T10:00:00Z', null, 'Rome'),
    WD('1', 'Ruud', '2026-07-01T10:00:00Z', null, 'Gstaad'), WD('1', 'Ruud', '2026-07-08T10:00:00Z', null, 'Kitz')] }));
  assert.equal(INJURY_GAP_DAYS, 45);
  assert.deepEqual(far.map((x) => x.id).sort(), ['injury-1-2026-03-01', 'injury-1-2026-07-01'], 'mutation: two stories run together');
  assert.match(far[0].text, /withdrew \(no reason given\)/);
});

test('injury tracker: an injury quote about someone else is no sign; quotes of one week are one sign; a walkover the sheet lists is the withdrawal', () => {
  const items = [Q('5', 'C. Alcaraz', '2026-11-18T10:00:00Z', 'On the taping on his right knee', 'q1'), Q('5', 'C. Alcaraz', '2026-11-18T12:00:00Z', 'On his hamstring problem', 'q2'),
    Q('5', 'C. Alcaraz', '2026-11-19T12:00:00Z', "On Sinner's decision to have knee surgery", 'q3'), Q('5', 'C. Alcaraz', '2026-11-20T12:00:00Z', 'On a rival\'s injury', 'q4'),
    Q('5', 'C. Alcaraz', '2026-11-21T12:00:00Z', 'On ending the season as world No. 1', 'q5'), Q('5', 'C. Alcaraz', '2026-11-22T12:00:00Z', 'On his recovery from the hamstring problem', 'q6'),
    WD('7', 'Rune', '2026-11-12T08:00:00Z', 'hamstring', 'Stockholm'), { id: 'status-wo-3', type: 'status', category: 'Withdrawals', playerId: '7', player: 'H. Rune', tournament: 'Stockholm', timestamp: '2026-11-12T10:00:00Z', text: 'x' },
    WD('7', 'Rune', '2026-11-20T08:00:00Z', null, 'Turin')];
  const out = injuryItems(injurySigns({ items }));
  // a week of injury quotes is ONE sign (review 9 Dec): talk alone in one week never makes an injury watch
  assert.ok(!out.some((x) => x.playerId === '5'), 'mutation: quotes of one week counted as several signs');
  const r = out.find((x) => x.playerId === '7').text;
  const a = injuryItems(injurySigns({ items: [...items, Q('5', 'C. Alcaraz', '2026-12-05T12:00:00Z', 'On his knee', 'q7')] })).find((x) => x.playerId === '5').text;
  assert.equal(a, 'Injury watch, Alcaraz: 2 signs in 2 weeks. 18 Nov, Turin: spoke about it on 2 days (18–22 Nov), first about the taping on his right knee. 5 Dec, Turin: spoke about his knee.');
  assert.ok(!/Sinner|rival|No\. 1/.test(a), 'mutation: a quote about another player, or with no body word, kept');
  assert.ok(!/walkover/.test(r) && /withdrew \(hamstring\)/.test(r), 'mutation: the walkover told beside the withdrawal');
});

import { holdsItem, HOLDS_MAX_PLAYERS } from './news-ticker/week-items.mjs';
test('holds table: the players still in, their service games held / played, best first, beside the field', () => {
  // 8 first-round matches, then 4 quarter-finals: 4 players left
  const ms = [];
  for (let i = 0; i < 8; i++) ms.push(M({ p1: `A. Win${i}`, k1: 100 + i, p2: `B. Out${i}`, k2: 200 + i, date: '2026-11-10', a: { sg: [10, 10 + (i % 3)] }, b: { sg: [6, 10] } }));
  for (let i = 0; i < 4; i++) ms.push(M({ p1: `A. Win${2 * i}`, k1: 100 + 2 * i, p2: `A. Win${2 * i + 1}`, k2: 101 + 2 * i, date: '2026-11-11', a: { sg: [9, 9] }, b: { sg: [7, 9] } }));
  const f = factItems({ key: '1681', season: '2026', name: 'Stockholm', matches: ms }), h = f.find((x) => x.id.startsWith('holds-'));
  assert.equal(h.id, 'holds-1681-2026-11-11');
  assert.equal(h.text, 'Service holds in Stockholm so far, the players still in: Win0 19/19, Win6 19/19, Win4 19/20, Win2 19/21 (the field 80%).');
  assert.equal(h.players.length, 4);
  assert.equal(HOLDS_MAX_PLAYERS, 8);
  // more than 8 left: no table (mutation: the cap removed)
  const nine = [...ms.slice(0, 8), M({ p1: 'A. Win8', k1: 108, p2: 'B. Out8', k2: 208, date: '2026-11-10' })];
  assert.ok(!factItems({ key: '1681', season: '2026', name: 'Stockholm', matches: nine }).some((x) => x.id.startsWith('holds-')));
  // a player still in whose match has no full box score: no table (mutation: a short count shown as a full one)
  const thin = M({ p1: 'A. Win0', k1: 100, p2: 'C. X', k2: 999, date: '2026-11-11', ret: true });
  assert.ok(!factItems({ key: '1681', season: '2026', name: 'Stockholm', matches: [...ms, thin] }).some((x) => x.id.startsWith('holds-')));
});

// ---- Conditions: the venue and the day's weather ----
import { placeText } from './news-ticker/week-items.mjs';
test('Conditions place line: indoors + altitude; outdoors + the day\'s forecast; nothing invented when unknown', () => {
  assert.equal(placeText({ indoor: true, altitude: 240 }), ' Indoors, 240 m above sea level.');
  assert.equal(placeText({ indoor: false, altitude: 15 }, { hi: 31.4, wind: 23.6 }), ' Outdoors, 15 m above sea level; 31°C at the hottest and wind up to 24 km/h that day (forecast).');
  assert.equal(placeText({ indoor: false, altitude: null }, null), ' Outdoors.');
  assert.equal(placeText(null), '', 'mutation: a venue line with no venue data');
  const items = conditionsItems({ key: '1681', season: '2026', name: 'Stockholm', matches: Array.from({ length: 6 }, () => M()), howItPlays: HP, eventHold: null, place: { indoor: true, altitude: 20 } });
  assert.match(items[0].text, /Indoors, 20 m above sea level\.$/);
});

// ---- Returning ----
import { returningItems, seasonDays, RETURN_MIN_DAYS } from './news-ticker/returning.mjs';
const H = (rows) => () => rows;
const card = (o) => ({ id: 'past-55', date: o.date, p1: o.p1 || 'N. Kyrgios', p2: 'M. Kovacevic', p1Key: 11, p2Key: 22, tournamentRound: 'ATP Brisbane - 1/16-finals' });
const RET = (o) => returningItems({ cards: [card(o)], name: 'Brisbane', key: '1', season: '2027', history: (k) => (String(k) === '11' ? o.hist : []), signs: o.signs || [],
  roundOf: () => 'round of 32', ek: (m) => m.id.slice(5), nowIso: '2027-01-02T00:00:00Z' });
test('Returning: the first match after 6+ weeks of the season away, with the last injury sign we hold', () => {
  const out = RET({ date: '2027-01-04', hist: [{ date: '2026-03-21', tournament: 'Miami', won: false }, { date: '2026-03-01', tournament: 'Indian Wells' }],
    signs: [{ key: '11', at: '2026-04-02T10:00:00Z', event: 'Monte Carlo', reason: 'wrist', text: 'withdrew (wrist)' }] });
  assert.equal(out.length, 1);
  assert.equal(out[0].text, 'Back from a wrist injury after 9 months: Kyrgios plays his first match since Miami on 21 Mar 2026, against Kovacevic in the round of 32 in Brisbane. Last on file from his time away: 2 Apr, Monte Carlo, withdrew (wrist).');
  assert.equal(out[0].id, 'return-11-55');
});
test('Returning: the off-season is not an absence; a walkover is not a played match; no history = no claim', () => {
  assert.equal(RETURN_MIN_DAYS, 42);
  assert.equal(seasonDays('2026-11-03', '2027-01-04'), 24, 'Paris to Brisbane: 3 weeks of season, the rest is off-season');
  assert.deepEqual(RET({ date: '2027-01-04', hist: [{ date: '2026-11-03', tournament: 'Metz' }] }), [], 'mutation: the off-season counted as time away');
  assert.equal(RET({ date: '2026-06-20', hist: [{ date: '2026-06-10', tournament: 'Stuttgart', walkover: true }, { date: '2026-04-20', tournament: 'Madrid' }] }).length, 1, 'mutation: a walkover counted as a match');
  assert.deepEqual(RET({ date: '2027-01-04', hist: [] }), [], 'mutation: a debut called a comeback');
  assert.match(RET({ date: '2026-06-20', hist: [{ date: '2026-04-20', tournament: 'Madrid' }] })[0].text, /^Back after \d+ weeks: .* in [A-Za-z ]+\.$/);
  assert.ok(!/injur/i.test(RET({ date: '2026-06-20', hist: [{ date: '2026-04-20', tournament: 'Madrid' }] })[0].text), 'mutation: an injury claim with no sign on file');
});

import { comebackFrom } from './news-ticker/returning.mjs';
test('Returning headline: from an injury only when a source named a body part or an illness', () => {
  assert.equal(comebackFrom('Low back'), 'from a low back injury');
  assert.equal(comebackFrom('right shoulder'), 'from a right shoulder injury');
  assert.equal(comebackFrom('knee injury'), 'from a knee injury');
  assert.equal(comebackFrom('Illness'), 'from illness');
  assert.equal(comebackFrom('fatigue'), null, 'mutation: fatigue called an injury');
  assert.equal(comebackFrom('personal reasons'), null);
  assert.equal(comebackFrom(null), null);
  const o = RET({ date: '2026-06-20', hist: [{ date: '2026-04-20', tournament: 'Madrid' }], signs: [{ key: '11', at: '2026-05-01T10:00:00Z', event: 'Rome', reason: 'fatigue', text: 'withdrew (fatigue)' }] })[0];
  assert.match(o.text, /^Back after 8 weeks: .* Last on file from his time away: 1 May, Rome, withdrew \(fatigue\)\.$/);
});

import { TOUR_GAP_DAYS, TOUR_GAP_DAYS_PLAYING, LITTLE_MATCHES } from './news-ticker/returning.mjs';
test('Returning: 6+ months off the ATP Tour while playing lower down is told as such, with what he played meanwhile', () => {
  assert.equal(TOUR_GAP_DAYS, 183); assert.equal(TOUR_GAP_DAYS_PLAYING, 274); assert.equal(LITTLE_MATCHES, 5);
  const hist = [{ date: '2026-12-10', tournament: 'Maia', level: 'chitf', won: true }, { date: '2026-12-11', tournament: 'Maia', level: 'chitf', won: false },
    { date: '2026-09-20', tournament: 'Lisbon', level: 'chitf', won: true }, { date: '2026-05-01', tournament: 'Madrid', level: 'atp', round: 'ATP Madrid - Qualification', won: true },
    { date: '2026-04-10', tournament: 'Monte Carlo', level: 'atp', won: false }];
  const o = RET({ date: '2027-01-04', hist });
  assert.equal(o.length, 1);
  assert.equal(o[0].id, 'tourback-11-55');
  assert.equal(o[0].text, 'Back on the ATP Tour after 8 months: Kyrgios plays his first tour-level match since Monte Carlo on 10 Apr 2026, against Kovacevic in the round of 32 in Brisbane. Since then he has played 4 matches at Challenger, ITF or qualifying level (3–1).');
  assert.ok(!/injur/.test(o[0].text), 'mutation: a tour absence called an injury');
  // under 6 months off the tour: nothing (mutation: the threshold dropped)
  assert.deepEqual(RET({ date: '2026-09-01', hist: hist.filter((r) => r.date < '2026-09-01').concat([{ date: '2026-08-25', tournament: 'Como', level: 'chitf' }]) }), []);
  // a long absence of every match that is ALSO a long time off the tour says both, once
  const both = RET({ date: '2027-03-01', hist: [{ date: '2026-07-01', tournament: 'Braunschweig', level: 'chitf' }, { date: '2026-03-01', tournament: 'Indian Wells', level: 'atp' }] })[0];
  assert.match(both.text, /^Back after \d+ months: Kyrgios plays his first match since Braunschweig on 1 Jul 2026, .* It is also his first tour-level match since Indian Wells on 1 Mar 2026\.$/);
});

test('off the tour: 9 months when he kept playing lower down, 6 months when he played very little', () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ date: `2026-1${i % 2}-0${i + 1}`, tournament: 'Ch', level: 'chitf', won: true }));
  const tour = { date: '2026-04-10', tournament: 'Monte Carlo', level: 'atp' };
  // 7 months, 6 lower matches: not yet (mutation: 6 months for a player who kept playing)
  assert.deepEqual(RET({ date: '2026-11-15', hist: [...many, tour] }).filter((x) => x.id.startsWith('tourback')), []);
  // 9 months, 6 lower matches: told
  assert.equal(RET({ date: '2027-01-12', hist: [...many, tour] }).filter((x) => x.id.startsWith('tourback')).length, 1);
  // 7 months, 2 lower matches (very little): told at 6 months
  assert.equal(RET({ date: '2026-11-15', hist: [many[0], many[1], tour] }).filter((x) => x.id.startsWith('tourback')).length, 1);
});

import { equipmentText } from './news-ticker/week-items.mjs';
test('Conditions: ball and court only for the edition year an official source confirms', () => {
  const T = JSON.parse(readFileSync(new URL('./news-ticker/event-equipment.json', import.meta.url), 'utf8'));
  assert.equal(equipmentText('Auckland', '2026', T), ' Dunlop Australian Open balls, GreenSet courts.');
  assert.equal(equipmentText('Brisbane', '2026', T), ' Dunlop Australian Open balls, GreenSet courts.');
  assert.equal(equipmentText('Brisbane', '2025', T), '', 'mutation: a 2026 fact told for 2025');
  assert.equal(equipmentText('Australian Open', '2026', T), ' Dunlop balls, GreenSet courts.');
  assert.equal(equipmentText('Hong Kong', '2026', T), '');
  assert.equal(equipmentText('Auckland', '2027', T), '', 'mutation: a 2026 fact carried to 2027');
  for (const r of Object.values(T.events)) for (const x of [r.ball, r.court].filter(Boolean)) assert.match(x.url, /^https:\/\//, 'every fact names its source');
});

test('injury tracker: two timeouts in one match are one sign', () => {
  const mto = { matches: { 77: [{ calledAt: '2026-11-11T10:00:00Z', player: 'Casper Ruud', p1: 'Casper Ruud', p2: 'Alexander Shevchenko', games: [[5], [6]] },
    { calledAt: '2026-11-11T10:40:00Z', player: 'Casper Ruud', p1: 'Casper Ruud', p2: 'Alexander Shevchenko', games: [[7, 0], [6, 0]] }] } };
  const s = injurySigns({ items: [], mto, players: [{ key: '9', name: 'Casper Ruud' }] });
  assert.equal(s.length, 1, 'mutation: one sign per timeout');
  assert.equal(s[0].text, 'two medical timeouts against Shevchenko (5–6 in set 1, 0–0 in set 2)');
});
