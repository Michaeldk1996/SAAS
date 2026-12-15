#!/usr/bin/env node
'use strict';
// Breaks come from the games row, not from break points faced − saved (15 Dec 2026).
// api-tennis leaves out the "Break Points Saved" row in ~18% of 2026 ATP player-matches; the
// old sum then counted those service games as never broken (Moutet's return games won 16.3%
// against the ATP's 23.2%). Run: node tools/test-breaks-from-games.js
const assert = require('assert');
const path = require('path');
const { buildContribs } = require(path.join(__dirname, '..', 'surface-ratings-chall-apitennis.js'));
const styles = require(path.join(__dirname, '..', 'styles-apitennis-supplement.js'));

function stats(pk, svGms, svWon, bp) {
  const r = (type, name, o) => Object.assign({ player_key: pk, stat_period: 'match', stat_type: type, stat_name: String(name).toUpperCase() }, o);   // upper case: the reader must case-fold
  const rows = [
    r('Points', 'Service Points Won', { stat_total: '70' }),
    r('Service', '1st Serve Points Won', { stat_total: '45', stat_won: '30' }),
    r('Service', '2nd Serve Points Won', { stat_won: '12' }),
    r('Games', 'Service Games Won', { stat_total: String(svGms), stat_won: String(svWon) }),
  ];
  if (bp) rows.push(r('Service', 'Break Points Saved', { stat_total: String(bp[0]), stat_won: String(bp[1]) }));
  return rows;
}
// Player 1 held 10 of 11; player 2 held 7 of 11 and the feed sent no break-point row for him.
const f = {
  event_date: '2026-04-08', event_status: 'Finished', tournament_key: '100', first_player_key: 1, second_player_key: 2,
  event_final_result: '2 - 0', scores: [{ score_first: '6', score_second: '3' }, { score_first: '6', score_second: '4' }],
  statistics: stats(1, 11, 10, [3, 2]).concat(stats(2, 11, 7, null)),
};
const [c] = buildContribs([f], 1, new Map([['100', 'hard']]));
assert.strictEqual(c.broken, 1, 'own breaks from the games row');
assert.strictEqual(c.oBroken, 4, 'breaks made are read from the games row even with no break-point row');
assert.strictEqual(c.oBpFaced, null, 'break points converted still skips the match');

const [c2] = buildContribs([f], 2, new Map([['100', 'hard']]));
assert.strictEqual(c2.broken, 4, 'times broken without a break-point row');

// No games row "won" figure -> breaks unknown -> null (the bucket then leaves those games out).
const g = JSON.parse(JSON.stringify(f));
g.statistics.forEach(s => { if (s.stat_type === 'Games') delete s.stat_won; });
assert.strictEqual(buildContribs([g], 1, new Map())[0].oBroken, null);

// Styles supplement reads the same row.
const sb = styles.serveBlock(stats(2, 11, 7, null).map(s => Object.assign(s, { stat_name: String(s.stat_name).toLowerCase() })), 2);
assert.strictEqual(sb.broken, 4, 'styles: times broken from the games row');
console.log('ok — breaks from the games row');
