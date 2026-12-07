// Tournament withdrawals (founder 2026-12-07): the draw sheet's reasons + @EntryLists' fast posts -> one item per
// player per event. Rules: .claude/rules/news-ticker.md "Withdrawals".
import assert from 'node:assert/strict';
import { parseEntryListsPost, parseSheetWithdrawal, withdrawalItems, resolveName } from './news-ticker/withdrawals.mjs';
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
console.log(`news withdrawals: ${n} checks passed`);
