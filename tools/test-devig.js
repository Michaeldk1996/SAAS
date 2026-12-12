// node tools/test-devig.js — the power-method devig reproduces OddsHub's published no-vig prices.
const assert = require('assert');
const { fairPair, fairChance } = require('../devig.js');

const close = (got, want, msg) => assert.ok(Math.abs(got - want) < 1e-4, `${msg}: got ${got}, want ${want}`);

// Gomez -5 / Cigarran +5, Pinnacle games handicap (OddsHub 2026-12-07)
let [a, b] = fairPair(2.03, 1.787);
close(1 / a, 2.1475562486915183, 'Gomez fair');
close(1 / b, 1.8714169794641728, 'Cigarran fair');
// Hiroshima ML / Akita ML, Pinnacle, a lopsided pair where the power and proportional methods differ a lot
[a, b] = fairPair(1.054, 7.98);
close(1 / a, 1.071097120665446, 'favourite fair');
close(1 / b, 15.065267209703052, 'longshot fair');
close(a + b, 1, 'chances sum to 1');
// an arb pair (under 100%) still sums to 1
[a, b] = fairPair(2.1, 2.1);
close(a, 0.5, 'even arb pair');
// bad input
assert.strictEqual(fairPair(null, 2), null);
assert.strictEqual(fairPair(1, 2), null);
assert.strictEqual(fairChance('2', 2), null);
close(fairChance(2.03, 1.787), 1 / 2.1475562486915183, 'fairChance');
console.log('devig: all checks pass');
