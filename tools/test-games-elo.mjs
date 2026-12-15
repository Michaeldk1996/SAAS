// Elo (games won): the pure builder behind elo-games.json (tools/build-games-elo.mjs).
import assert from 'node:assert/strict';
import { buildGamesElo, eloKey, archiveResult } from './build-games-elo.mjs';

assert.equal(eloKey('Félix Auger-Aliassime'), 'aliassime|f');
assert.equal(eloKey('A. de Minaur'), eloKey('Alex de Minaur'));

// 25 matches each so both pass the 20-match floor; A always beats B, C always beats D, same count, same dates.
const rows = [];
for (let i = 0; i < 25; i++) {
  const date = `2026-03-${String(i + 1).padStart(2, '0')}`;
  rows.push({ date, w: 'Adam Wide', l: 'Ben Wide', gw: 12, gl: 2, surface: 'hard' });     // 6-1 6-1
  rows.push({ date, w: 'Carl Close', l: 'Dan Close', gw: 14, gl: 12, surface: 'clay' });  // 7-6 7-6
}
const r = buildGamesElo(rows, null);
assert.equal(r.through, '2026-03-25');
assert.equal(r.count, 4);
const gap = (a, b) => r.elo[a].all.rating - r.elo[b].all.rating;
assert.ok(gap('wide|a', 'wide|b') > gap('close|c', 'close|d') + 20, 'a wide games margin moves the rating more than a narrow one');
assert.equal(r.elo['wide|a'].all.rank, 1);
assert.ok(r.elo['wide|a'].hard && !r.elo['wide|a'].clay, 'a surface figure needs 10 matches on that surface');
assert.ok(!r.bySurnameElo.wide && !r.bySurnameElo.close, 'a shared surname is never a fallback');

// under 20 matches, or under 10 in the last 52 weeks: not listed
const thin = buildGamesElo([...rows, { date: '2026-03-25', w: 'Eli New', l: 'Adam Wide', gw: 12, gl: 4, surface: 'hard' },
  ...Array.from({ length: 25 }, (_, i) => ({ date: `2024-01-${String(i + 1).padStart(2, '0')}`, w: 'Finn Gone', l: 'Gus Gone', gw: 12, gl: 6, surface: 'hard' }))], null);
assert.ok(!thin.elo['new|e'] && !thin.elo['gone|f'] && thin.elo['wide|a']);

// our own archive: a set's score is its last game's running score; an unfinished match is no result
const set = (a, b) => ({ games: [{ score: '1 - 0' }, { score: a + ' - ' + b }] });
assert.deepEqual(archiveResult({ tn: 'ATP Rome', sets: [set(4, 6), set(6, 3), set(6, 7)] }), { p1won: false, pairs: [[6, 4], [3, 6], [7, 6]] });
assert.equal(archiveResult({ tn: 'ATP Rome', sets: [set(6, 4), set(2, 1)] }), null, 'retired in the second set');
assert.equal(archiveResult({ tn: 'Wimbledon', sets: [set(6, 4), set(6, 4)] }), null, 'two sets do not win a Grand Slam match');
assert.ok(archiveResult({ tn: 'Wimbledon', q: true, sets: [set(6, 4), set(6, 4)] }), 'its qualifying is best of three');

// a break of 90+ days costs 50 points at the first match back (100 after a year); a short gap costs nothing
{
  const mk = back => [...Array.from({ length: 25 }, (_, i) => ({ date: `2025-03-${String(i + 1).padStart(2, '0')}`, w: 'Hal Away', l: 'Ian Stay', gw: 12, gl: 6 })),
    ...Array.from({ length: 10 }, (_, i) => ({ date: new Date(Date.parse(back) + i * 86400000).toISOString().slice(0, 10), w: 'Hal Away', l: 'Kim Other', gw: 12, gl: 6 }))];
  const at = back => buildGamesElo(mk(back), null).elo['away|h'].all.rating;
  const near = at('2025-04-20'), half = at('2025-09-20'), year = at('2026-06-20');
  // ten wins after the return win part of it back, so the gaps are smaller than 50 / 100
  assert.ok(near - half >= 10 && near - half <= 50, 'a 6-month break: ' + (near - half));
  assert.ok(near - year > near - half && near - year <= 100, 'a year out costs more: ' + (near - year));
  // away right now: the cost shows before the comeback (the last match of the pool is someone else's, 5 months on)
  const idle = [...mk('2025-04-20'), ...Array.from({ length: 25 }, (_, i) => ({ date: `2025-09-${String(i + 1).padStart(2, '0')}`, w: 'Ned Busy', l: 'Oto Busy', gw: 12, gl: 6 }))];
  assert.equal(near - buildGamesElo(idle, null).elo['away|h'].all.rating, 50, 'out for 5 months, not back yet');
  assert.equal(buildGamesElo(mk('2025-04-20').map(m => ({ ...m, date: m.date.replace('2025', '2023') })), null).elo['away|h'].all.rating,
    buildGamesElo(mk('2025-09-20').map(m => ({ ...m, date: m.date.replace('2025', '2023') })), null).elo['away|h'].all.rating, 'no deduction before June 2024');
}

// retirements-by-score never reach the builder; a match under 12 games (unfinished) is dropped here
assert.equal(buildGamesElo([{ date: '2026-01-01', w: 'A B', l: 'C D', gw: 3, gl: 0 }], null).count, 0);

// put on the weekly list's scale: same mean over the shared players
const cur = { elo: Object.fromEntries(Object.keys(r.elo).map((k, i) => [k, { all: { rating: 2000 - i * 100 } }])) };
const few = buildGamesElo(rows, cur);                       // under 30 shared players: left on its own scale
assert.equal(few.elo['wide|a'].all.rating, r.elo['wide|a'].all.rating);
const many = [], curMany = { elo: {} };
for (let p = 0; p < 40; p++) for (let i = 0; i < 25; i++) many.push({ date: `2026-02-${String(i + 1).padStart(2, '0')}`, w: `P${p} Win${p}`, l: `Q${p} Lose${p}`, gw: 12, gl: 2 + (p % 5) });
const base = buildGamesElo(many, null);
Object.keys(base.elo).forEach((k, i) => { curMany.elo[k] = { all: { rating: 1900 + i, rank: i + 1 } }; });
const scaled = buildGamesElo(many, curMany), vals = Object.values(scaled.elo).map(x => x.all.rating);
const mean = vals.reduce((t, v) => t + v, 0) / vals.length, want = Object.values(curMany.elo).reduce((t, v) => t + v.all.rating, 0) / vals.length;
assert.ok(Math.abs(mean - want) < 1, 'rescaled to the weekly list’s mean');
console.log('test-games-elo: ok');

// The page: the switch picks the store ratEloRec reads; the default is the weekly list.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../bsp-consult-dashboard.html', import.meta.url), 'utf8');
const grab = name => { const a = html.indexOf('\n  function ' + name + '('); let d = 0, i = html.indexOf('{', a); for (; i < html.length; i++) { if (html[i] === '{') d++; else if (html[i] === '}' && --d === 0) break; } return html.slice(a, i + 1); };
const box = { ELO: { elo: { 'sinner|j': { all: { rating: 2296 } } } }, ELOG: { elo: { 'sinner|j': { all: { rating: 2327 } } } }, state: { ratElo: 'ta' } };
vm.createContext(box); vm.runInContext(grab('ratEloKey') + grab('ratLastTok') + grab('ratEloRec') + '\nthis.rec = ratEloRec;', box);
assert.equal(box.rec('J. Sinner').all.rating, 2296);
box.state.ratElo = 'games'; assert.equal(box.rec('J. Sinner').all.rating, 2327);
box.ELOG = null; assert.equal(box.rec('J. Sinner'), null, 'no file = a dash, never the weekly figure under the wrong label');
assert.ok(html.includes("[['ta','Elo'],['games','Elo (games won)']]") && html.includes("ratElo:'ta'"), 'the switch, weekly list first');
console.log('test-games-elo: page ok');

// Elo mix (owner 15 Dec 2026): the weekly list is the base; a match after it moves both players the same day
{
  const { buildEloMix } = await import('./build-games-elo.mjs');
  const cur = { taLastUpdate: '2026-12-07', names: {}, bySurnameElo: { top: {} },
    elo: { 'top|a': { all: { rating: 2000, rank: 1 }, hard: { rating: 1950, rank: 1 } }, 'low|b': { all: { rating: 1800, rank: 2 }, hard: { rating: 1800, rank: 2 } },
      'idle|c': { all: { rating: 1900, rank: 3 } } } };
  const before = [{ date: '2026-12-01', w: 'Bo Low', l: 'Al Top', gw: 12, gl: 6, surface: 'hard' }];   // before the list: already in it
  const after = [{ date: '2026-12-09', w: 'Bo Low', l: 'Al Top', gw: 12, gl: 6, surface: 'hard' },
    { date: '2026-12-10', w: 'Zed Unlisted', l: 'Al Top', gw: 12, gl: 6, surface: 'hard' }];     // no base: nobody moves
  const m0 = buildEloMix(before, cur);
  assert.equal(m0.moved, 0); assert.equal(m0.elo['top|a'].all.rating, 2000, 'a match the list already holds is not counted again');
  const m = buildEloMix([...before, ...after], cur);
  assert.equal(m.moved, 1); assert.equal(m.through, '2026-12-09');
  const up = m.elo['low|b'].all.rating - 1800, down = 2000 - m.elo['top|a'].all.rating;
  assert.ok(up > 20 && down > 20, `an upset moves both (${up}, ${down})`);
  assert.ok(m.elo['low|b'].hard.rating > 1800 && m.elo['top|a'].hard.rating < 1950, 'the surface figure moves on its surface');
  assert.equal(m.elo['idle|c'].all.rating, 1900, 'a player with no match keeps the list rating');
  const byRank = Object.values(m.elo).sort((x, y) => x.all.rank - y.all.rank).map(r => r.all.rating);
  assert.deepEqual(byRank, [...byRank].sort((x, y) => y - x), 'ranks are recomputed from the moved ratings');
  assert.equal(buildEloMix(after, { elo: {} }), null, 'no list date: no mix');
}
console.log('test-games-elo (mix): ok');
