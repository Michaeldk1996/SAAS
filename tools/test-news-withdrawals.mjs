// Tournament withdrawals (founder 2026-12-07): the draw sheet's reasons + @EntryLists' fast posts -> one item per
// player per event. Rules: .claude/rules/news-ticker.md "Withdrawals".
import assert from 'node:assert/strict';
import { parseEntryListsPost, parseSheetWithdrawal, withdrawalItems, resolveName, reasonOfSentence, reasonsFromParagraphs, pressReasonFor, mergeReasons } from './news-ticker/withdrawals.mjs';
import { mergePosts } from './news-ticker/entry-lists-x.mjs';

let n = 0; const ok = (name, f) => { f(); n++; console.log('  ok  ' + name); };

const players = [
  { key: '1906', name: 'Stefanos Tsitsipas', rank: 30 }, { key: '1872', name: 'Petros Tsitsipas', rank: 600 },
  { key: '1104', name: 'Francisco Cerundolo', rank: 20 }, { key: '388', name: 'Manuel Cerundolo Juan', rank: 60 },
  { key: '1001', name: 'Alexander Bublik', rank: 15 }, { key: '1002', name: 'Alejandro Davidovich Fokina', rank: 18 },
  { key: '1003', name: 'Aleksandar Kovacevic', rank: 80 }, { key: '1004', name: 'Kamil Majchrzak', rank: 50 },
  { key: '1005', name: 'Adam Majchrzak', rank: 900 }, { key: '1006', name: 'Ben Shelton', rank: 4 },
];
const sheet = { article: '2026 Swiss Indoors', city: 'Basel', startDate: '2026-10-26', contentChangedAt: '2026-10-27T00:10:30Z',
  main: { withdrawals: ['A. Bublik (knee)', 'A. Davidovich Fokina (illness)', 'S. Tsitsipas (right shoulder)'] } };
const posts = [
  { id: '3', at: '2026-10-25T17:33:00Z', text: 'Basel update:\nIN: Kovacevic (LL, will play against Shelton), Altmaier (LL, will play against JM Cerundolo)' },
  { id: '2', at: '2026-10-25T16:43:28Z', text: 'Basel update:\nOUT: Tsitsipas\nIN: Lucky Loser' },
  { id: '1', at: '2026-10-24T16:00:07Z', text: 'Basel update:\nOUT: Bublik\nIN: Kovacevic (LL, will play against Shelton)' },
  { id: '0', at: '2026-10-18T10:36:25Z', text: 'Brussels update:\nOUT: Majchrzak\nIN: Lucky Loser' },
];

ok('an @EntryLists post is read: event, out, in (lucky loser, opponent)', () => {
  const p = parseEntryListsPost('Paris update:\nOUT: Tsitsipas, Davidovich Fokina\nIN: Vallejo (LL, will play against Tien), Borges (LL, will play against Kouame)');
  assert.equal(p.event, 'Paris'); assert.deepEqual(p.out, ['Tsitsipas', 'Davidovich Fokina']);
  assert.deepEqual(p.in.map((x) => [x.name, x.ll, x.vs]), [['Vallejo', true, 'Tien'], ['Borges', true, 'Kouame']]);
  assert.deepEqual(parseEntryListsPost('Basel update:\nOUT: Bublik\nIN: Lucky Loser').in, []);
  assert.equal(parseEntryListsPost('Great week in Basel!'), null);
});
ok('a draw-sheet withdrawal gives its reason; none = null', () => {
  assert.deepEqual(parseSheetWithdrawal('H. Rune (Muscle spasm)'), { name: 'H. Rune', reason: 'muscle spasm' });
  assert.deepEqual(parseSheetWithdrawal('A. Blockx'), { name: 'A. Blockx', reason: null });
});
ok('names resolve by identity: initials split brothers, a top-200 namesake wins, a scrambled name still matches', () => {
  assert.equal(resolveName('F. Cerundolo', players).key, '1104');
  assert.equal(resolveName('JM Cerundolo', players).key, '388');
  assert.equal(resolveName('Tsitsipas', players).key, '1906');
  assert.equal(resolveName('Majchrzak', players).key, '1004');
  assert.equal(resolveName('Cerundolo', players), null);           // two ranked brothers, no initial: never a guess
  assert.equal(resolveName('Nobody', players), null);
});
const items = withdrawalItems({ sheets: [sheet], posts, players, season: '2026' });
const by = (re) => items.filter((x) => re.test(x.text));
ok('one item per player per event: the sheet and the post merge, the sheet gives the reason', () => {
  assert.equal(by(/^Bublik/).length, 1); const b = by(/^Bublik/)[0];
  assert.equal(b.text, 'Bublik withdrew from Swiss Indoors. Reason given: knee. Kovacevic takes his place as a lucky loser.');
  assert.equal(b.official, true); assert.equal(b.playerId, '1001'); assert.equal(b.category, 'Withdrawals');
});
ok('the first sighting is the time: the post (24 Oct) before the sheet (27 Oct)', () => {
  assert.equal(by(/^Bublik/)[0].timestamp, '2026-10-24T16:00:07Z');
  assert.equal(by(/^Davidovich/)[0].timestamp, '2026-10-27T00:10:30Z');
});
ok('no reason anywhere = "No reason given.", marked reported', () => {
  const m = by(/^Majchrzak/)[0];
  assert.equal(m.text, 'Majchrzak withdrew from Brussels. No reason given.'); assert.equal(m.official, false);
});
ok('a replacement only when one player out pairs with one named player in', () => {
  assert.ok(!/takes his place/.test(by(/^Tsitsipas/)[0].text));   // "IN: Lucky Loser" names nobody
});
ok('an older stored first sighting is kept', () => {
  const id = by(/^Davidovich/)[0].id;
  const again = withdrawalItems({ sheets: [sheet], posts, players, season: '2026', existing: new Map([[id, { timestamp: '2026-10-20T08:00:00Z' }]]) });
  assert.equal(again.find((x) => x.id === id).timestamp, '2026-10-20T08:00:00Z');
});
ok('another season is not mixed in', () => {
  assert.equal(withdrawalItems({ sheets: [], posts, players, season: '2025' }).length, 0);
});
ok('stored posts: new ones added once, newest first', () => {
  const m = mergePosts([{ id: '5', at: '2026-11-01T00:00:00Z' }], [{ id: '7', at: '2026-11-02T00:00:00Z' }, { id: '5', at: '2026-11-01T00:00:00Z' }], '2026-12-07T00:00:00Z');
  assert.deepEqual(m.map((x) => x.id), ['7', '5']);
});
// MUTANT control: without the draw sheet the same players carry no reason (the reason really comes from the sheet)
ok('control: posts alone never invent a reason', () => {
  assert.ok(withdrawalItems({ sheets: [], posts, players, season: '2026' }).every((x) => x.reason === null && /No reason given/.test(x.text)));
});

// ── reasons from ATP articles and the press (founder 2026-12-08) ──
const fp = [{ key: '1001', surname: 'bublik' }, { key: '1004', surname: 'majchrzak' }, { key: '1906', surname: 'tsitsipas' }, { key: '2001', surname: 'auger aliassime' }, { key: '2002', surname: 'fonseca' }];
const rr = (t) => reasonsFromParagraphs({ pars: [t], players: fp, url: 'https://x/a', sourceName: 'Outlet', published: '2026-10-18T12:00:00Z' }).map((r) => r.playerKey + ':' + r.reason);
ok('an article sentence gives a player\'s withdrawal reason, word for word', () => {
  assert.deepEqual(rr('Felix Auger-Aliassime withdrew from the Swiss Indoors on Monday with a left knee injury.'), ['2001:left knee injury']);
  assert.deepEqual(rr('Majchrzak has pulled out of Brussels due to illness.'), ['1004:illness']);
  assert.deepEqual(rr('Fonseca withdrew citing an abdominal strain.'), ['2002:abdominal strain']);
});
ok('no reason without a withdrawal and a reason in ONE sentence, one player named', () => {
  assert.deepEqual(rr('Bublik withdrew from the doubles due to a knee injury.'), []);          // doubles
  assert.deepEqual(rr('Majchrzak withdrew from Brussels. He has had a knee injury all year.'), []);   // reason in another sentence
  assert.deepEqual(rr('Majchrzak beat Bublik with a knee injury bothering him.'), []);          // no withdrawal
  assert.deepEqual(rr('Majchrzak withdrew from Brussels, a week after Bublik retired with a knee injury.'), []);   // two players
  assert.deepEqual(rr('Tsitsipas could withdraw due to a back problem.'), []);                   // not a withdrawal yet
  assert.equal(reasonOfSentence('withdrew from Basel on Monday.'), null);
});
ok('real article shapes (8 Dec 2026 sample): subject before the verb, opponent after "against", "forced him to withdraw"', () => {
  const pl = [{ key: 'r', surname: 'rune' }, { key: 'f', surname: 'fritz' }, { key: 'd', surname: 'draper' }, { key: 'a', surname: 'auger aliassime' }, { key: 't', surname: 'tsitsipas' }];
  const g = (t) => reasonsFromParagraphs({ pars: [t], players: pl, url: 'u' }).map((r) => r.playerKey + ':' + r.reason);
  assert.deepEqual(g('Holger Rune withdrew minutes before his Stockholm Open quarter-final against Taylor Fritz on Thursday, citing a minor hamstring injury picked up the day before.'), ['r:minor hamstring injury']);
  assert.deepEqual(g('Jack Draper has withdrawn from Wimbledon before his first-round match against Taylor Fritz, citing a recurrence of the arm injury that has plagued his season.'), ['d:arm injury']);
  assert.deepEqual(g('Félix Auger-Aliassime will finish the 2026 season outside the ATP top 10 after a knee injury forced him to withdraw from the tournaments in Brussels and Basel.'), ['a:knee injury']);
  assert.deepEqual(g('The 13th seed pulled out with a back problem, and Tsitsipas with a right shoulder injury.'), []);   // never the 13th seed's reason for Tsitsipas
});
ok('the press reason fills a "No reason given" item; the sheet\'s own reason always wins', () => {
  const reasons = [{ id: 'a', playerKey: '1004', reason: 'illness', sourceName: 'Outlet', sourceUrl: 'https://x/a', published: '2026-10-18T12:00:00Z', mentions: [] },
    { id: 'b', playerKey: '1001', reason: 'back injury', sourceName: 'Outlet', sourceUrl: 'https://x/b', published: '2026-10-25T12:00:00Z', mentions: [] }];
  const it = withdrawalItems({ sheets: [sheet], posts, players, season: '2026', reasons });
  const m = it.find((x) => /^Majchrzak/.test(x.text)), b = it.find((x) => /^Bublik/.test(x.text));
  assert.equal(m.text, 'Majchrzak withdrew from Brussels. Reason reported: illness.'); assert.equal(m.reasonBasis, 'reported in the press'); assert.equal(m.reason, 'illness');
  assert.ok(/Reason given: knee\./.test(b.text) && b.reasonBasis === 'official ATP draw sheet');   // the sheet wins over the press
});
ok('a press reason is joined by player and time; two events in the window need the event named', () => {
  const r = [{ id: 'x', playerKey: '7', reason: 'flu', published: '2026-11-01T00:00:00Z', mentions: ['paris'] }];
  const a = { id: 'a', playerId: '7', tournament: 'Rolex Paris Masters', city: 'Paris', timestamp: '2026-11-02T00:00:00Z' };
  const b = { id: 'b', playerId: '7', tournament: 'Swiss Indoors', city: 'Basel', timestamp: '2026-10-27T00:00:00Z' };
  assert.equal(pressReasonFor(a, r, [a, b]).reason, 'flu'); assert.equal(pressReasonFor(b, r, [a, b]), null);
  assert.equal(pressReasonFor({ ...a, timestamp: '2026-12-01T00:00:00Z' }, r, [a]), null);   // too far apart
  assert.equal(pressReasonFor({ ...a, playerId: '8' }, r, [a]), null);                        // another player
});
ok('stored reasons: added once, old ones dropped', () => {
  const m1 = mergeReasons(null, [{ id: 'x', published: '2026-11-01T00:00:00Z' }], '2026-12-08T00:00:00Z');
  const m2 = mergeReasons(m1, [{ id: 'x', published: '2026-11-01T00:00:00Z', reason: 'changed' }, { id: 'old', published: '2024-01-01T00:00:00Z' }], '2026-12-08T00:00:00Z');
  assert.deepEqual(m2.rows.map((r) => r.id), ['x']); assert.equal(m2.rows[0].reason, undefined);
});
console.log(`news withdrawals: ${n} checks passed`);

// ---- the medical timeouts of the day (mto-day.mjs)
import { mtoDayItems, scoreFrom, surname } from './news-ticker/mto-day.mjs';
ok('MTO score is told from the caller\'s side', () => {
  assert.equal(scoreFrom([[6, 2], [2, 1]], true), '2–1 in set 2'); assert.equal(scoreFrom([[6, 2], [2, 1]], false), '1–2 in set 2');
  assert.equal(surname('A. Davidovich Fokina'), 'Davidovich Fokina'); assert.equal(surname('Thiago Agustin Tirante'), 'Tirante'); assert.equal(surname('Botic van de Zandschulp'), 'van de Zandschulp');
});
const mto = { matches: {
  '11': [{ calledAt: '2026-11-11T17:53:00Z', player: 'Casper Ruud', p1: 'Alexander Shevchenko', p2: 'Casper Ruud', games: [[6], [5]], durationSeconds: 53 },
         { calledAt: '2026-11-11T18:08:00Z', player: 'Casper Ruud', p1: 'Alexander Shevchenko', p2: 'Casper Ruud', games: [[6, 0], [7, 0]], durationSeconds: 249 }],
  '12': [{ calledAt: '2026-11-11T15:33:00Z', player: 'Borna Gojo', p1: 'Ugo Humbert', p2: 'Borna Gojo', games: [[5], [2]], durationSeconds: 120 }],
  '13': [{ calledAt: '2026-11-29T15:24:00Z', player: null, p1: 'Rafael Jodar', p2: 'Lorenzo Musetti', games: [[5], [6]] }] } };
const cards = { '11': { id: 'past-11', p1: 'A. Shevchenko', p2: 'C. Ruud', p1Key: '7', p2Key: '430', tour: 'ATP Stockholm' } };
const days = mtoDayItems({ mto, players: [{ key: '377', name: 'Borna Gojo', rank: 90 }], cardOf: (k) => cards[k] || null });
ok('one item per day: who took it and the score in the set, in call order', () => {
  assert.equal(days.length, 1);
  assert.equal(days[0].text, 'Medical timeouts on 11 Nov: Gojo, 2–5 in set 1; Ruud, 5–6 in set 1; Ruud, 0–0 in set 2.');
  assert.deepEqual(days[0].players.map((p) => p.key), ['377', '430']); assert.equal(days[0].category, 'Injuries');
});
ok('a call nobody was named for is not told (never guessed)', () => { assert.ok(!days.some((x) => /29 Nov|Jodar/.test(x.text))); });

// ---- the tournament page card (tournaments-overview.js)
import fs from 'node:fs'; import vm from 'node:vm';
const ctx = { window: {}, console, document: undefined }; ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync(new URL('../tournaments-overview.js', import.meta.url), 'utf8'), ctx);
const OV = ctx.window.TTOverview._internals;
ok('Overview: this event\'s latest edition, reason or "No reason given", the replacement', () => {
  OV.state.wd = items.concat([{ id: 'x', tournament: 'Swiss Indoors', city: 'Basel', player: 'Old', timestamp: '2025-10-20T00:00:00Z', text: 'x' }]);
  const h = OV.wdCardHtml({ name: 'Basel' });
  assert.match(h, /data-tt-wd="3"/); assert.match(h, /Knee/); assert.match(h, /Kovacevic takes his place/); assert.ok(!/Old/.test(h));
  assert.match(OV.wdCardHtml({ name: 'Brussels' }), /No reason given/);
  assert.match(OV.wdCardHtml({ name: 'Wimbledon' }), /data-tt-wd="0"/);
  OV.state.wd = null; assert.match(OV.wdCardHtml({ name: 'Basel' }), /data-tt-wd="pending"/);   // loading: no dash, no claim
});
// founder 2026-12-09: the doubles sheet's notes (never the api-tennis feed), the reason "for one of the two"
import { injurySigns } from './news-ticker/injury-tracker.mjs';
import { returningItems } from './news-ticker/returning.mjs';
ok('doubles: the official sheet\'s pairs with the reason for one of the two; no reason is said so; both players get a sign', () => {
  const ps = [...players, { key: '2001', name: 'Marcelo Melo', rank: 900 }, { key: '1980', name: 'Alexander Zverev', rank: 3 }, { key: '2002', name: 'Tomas Martin Etcheverry', rank: 40 }];
  const dsheet = { article: '2026 Rolex Paris Masters', city: 'Paris', contentChangedAt: '2026-10-31T09:00:00Z',
    doubles: { status: 'posted', withdrawals: [{ a: 'Melo', b: 'Zverev', reason: 'Neck' }, { a: 'Bublik', b: 'Shelton', reason: null }], retirementsWO: [{ a: 'Cerundolo', b: 'Etcheverry', reason: 'Low back' }] } };
  const it = withdrawalItems({ sheets: [dsheet], posts: [], players: ps, season: '2026' });
  const t = (re) => (it.find((x) => re.test(x.text)) || {}).text;
  assert.equal(t(/^Melo/), 'Melo and Zverev withdrew from the Rolex Paris Masters doubles. Reason given: neck (for one of the two).');
  assert.equal(t(/^Bublik/), 'Bublik and Shelton withdrew from the Rolex Paris Masters doubles. No reason given.');
  assert.match(t(/Etcheverry/), /retired or gave a walkover in the Rolex Paris Masters doubles\. Reason given: low back \(for one of the two\)\./);
  const melo = it.find((x) => /^Melo/.test(x.text));
  assert.deepEqual(melo.players.map((p) => p.key), ['2001', '1980']);
  const signs = injurySigns({ items: it });
  const z = signs.filter((x) => x.key === '1980');
  assert.equal(z.length, 1); assert.equal(z[0].text, 'withdrew from the doubles with Melo (neck, for one of the two)');
  assert.equal(z[0].reason, undefined, 'mutation: a pair\'s reason used as HIS injury');
  // the Returning headline never claims his injury from a pair's note
  const r = returningItems({ cards: [{ id: 'past-1', date: '2027-03-01', p1: 'A. Zverev', p2: 'X. Y', p1Key: 1980, p2Key: 9 }], name: 'Doha', key: '1', season: '2027',
    history: (k) => (String(k) === '1980' ? [{ date: '2026-10-28', tournament: 'Paris' }] : []), signs, roundOf: () => '', ek: (m) => m.id.slice(5), nowIso: 'x' })[0];
  assert.match(r.text, /^Back after \d+ weeks:/);
});
console.log(`news withdrawals + MTO day: ${n} checks passed`);
