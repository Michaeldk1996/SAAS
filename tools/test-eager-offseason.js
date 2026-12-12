// Off-season (empty board) the eager profile set falls back to every built profile; with a board it is unchanged.
const assert = require('assert');
const { eagerSplit } = require('../bsp-pipeline.js');
const profiles = { 1: { name: 'A' }, 2: { name: 'B' }, 3: { name: 'C' }, 4: { name: 'D' } };
const log = console.log; console.log = () => {};
// with a board: exactly the board's keys
assert.deepStrictEqual(Object.keys(eagerSplit(profiles, new Set(['3', '4']), 2)), ['3', '4']);
// empty board: every built profile, never empty when profiles exist
assert.deepStrictEqual(Object.keys(eagerSplit(profiles, new Set(), 0)), ['1', '2', '3', '4']);
// control: the pre-fix split (board keys only) is empty off-season
assert.deepStrictEqual(Object.keys(profiles).filter((k) => new Set().has(k)), []);
console.log = log;
console.log('test-eager-offseason: 3 checks pass');
