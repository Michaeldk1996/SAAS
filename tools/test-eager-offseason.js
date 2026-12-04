// Off-season (empty board) the eager profile set falls back to the profiled ATP top 200; with a board it is unchanged.
const assert = require('assert');
const { eagerSplit } = require('../bsp-pipeline.js');
const profiles = { 1: { name: 'A' }, 2: { name: 'B' }, 3: { name: 'C' }, 4: { name: 'D' } };
const standings = [{ key: '1', rank: 1 }, { key: '2', rank: 200 }, { key: '3', rank: 201 }, { key: '9', rank: 5 }];
const log = console.log; console.log = () => {};
// with a board: exactly the board's keys
assert.deepStrictEqual(Object.keys(eagerSplit(profiles, new Set(['3', '4']), 2, standings)), ['3', '4']);
// empty board: ranked <= 200 and profiled, never empty when such players exist
assert.deepStrictEqual(Object.keys(eagerSplit(profiles, new Set(), 0, standings)), ['1', '2']);
// control: the pre-fix split (board keys only) is empty off-season
assert.deepStrictEqual(Object.keys(profiles).filter((k) => new Set().has(k)), []);
console.log = log;
console.log('test-eager-offseason: 3 checks pass');
