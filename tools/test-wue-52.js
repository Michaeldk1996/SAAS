// build-wue-52.js: the 52-week window, the "not tracked" rule, one match once, surface buckets.
'use strict';
const assert = require('assert'); const { build } = require('../build-wue-52.js');
const side = (w, ue, tp) => ({ 'Points:Winners': w, 'Points:Unforced errors': ue, raw: { 'Points:Total Points Won': { total: tp } } });
const m = (d, tk, a, b) => ({ d, tk, p1Key: 1, p2Key: 2, matchStats: { p1: a, p2: b } });
const E = [
  ['a', m('2026-06-01', 10, side(20, 10, 100), side(5, 15, 100))],
  ['a', m('2026-06-01', 10, side(20, 10, 100), side(5, 15, 100))],        // the same event key twice counts once
  ['b', m('2026-07-01', 11, side(10, 10, 50), side(0, 0, 50))],           // 0 and 0 = not tracked for that side
  ['c', m('2025-12-16', 10, side(99, 99, 99), side(99, 99, 99))],         // one day before the window
  ['d', m('2026-08-01', 99, side(1, 1, 10), { 'Points:Winners': 3 })],    // no surface on file; side 2 incomplete
];
const out = build(E, { 10: 'hard', 11: 'clay' }, '2026-12-16');
assert.equal(out.from, '2025-12-17'); assert.equal(out.matches, 3);
assert.deepEqual(out.players[1], { All: { w: 31, ue: 21, tp: 160, n: 3 }, Hard: { w: 20, ue: 10, tp: 100, n: 1 }, Clay: { w: 10, ue: 10, tp: 50, n: 1 } });
assert.deepEqual(out.players[2], { All: { w: 5, ue: 15, tp: 100, n: 1 }, Hard: { w: 5, ue: 15, tp: 100, n: 1 } });
console.log('test-wue-52: 5 checks passed');
