// owner 2026-12-17: "Wins the tiebreak" (tbw) = tiebreaks won, out of tiebreaks played, from the set scores.
// A 7-6 set is one tiebreak; 7-5, 6-4 and an undecided 6-6 are none. Mutant: counting every decided set must fail.
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const FILE = path.join(__dirname, '..', 'trading-sequence-metrics.js');
const load = src => { const m = { exports: {} }; vm.runInNewContext(src, { module: m, exports: m.exports, require, console }); return m.exports; };
const fx = sets => ({ first_player_key: 1, second_player_key: 2, event_winner: 'First Player', event_status: 'Finished',
  scores: sets.map((s, i) => ({ score_set: String(i + 1), score_first: String(s[0]), score_second: String(s[1]) })), pointbypoint: [] });
const run = (src) => {
  const { sequenceMetrics, SEQ_KEYS } = load(src);
  assert.ok(SEQ_KEYS.includes('tbw'), 'tbw is a shipped key, so the builder writes it into every bucket, the cuts, tails and field');
  const m = fx([['7.7', '6.5'], ['6.4', '7.7'], ['7', '5'], ['6', '4']]);        // api-tennis: "7.7"/"6.5" = 7-6 with tiebreak points
  assert.deepStrictEqual(Array.from(sequenceMetrics(m, 1).tbw), [1, 2], 'player one: won one of two tiebreaks');
  assert.deepStrictEqual(Array.from(sequenceMetrics(m, 2).tbw), [1, 2], 'player two: the mirror');
  assert.strictEqual(sequenceMetrics(fx([['6', '4'], ['7', '5']]), 1).tbw, undefined, 'no tiebreak played: no entry, never 0 of 0');
  assert.strictEqual(sequenceMetrics(fx([['6', '6']]), 1).tbw, undefined, 'an undecided 6-6 is not a tiebreak played');
};
const SRC = fs.readFileSync(FILE, 'utf8');
run(SRC);
const MUT = SRC.replace("Math.max(s.mine, s.theirs) !== 7 || Math.min(s.mine, s.theirs) !== 6", "false");
assert.notStrictEqual(MUT, SRC, 'mutant anchor');
assert.throws(() => run(MUT), 'counting every decided set as a tiebreak must fail this test');
console.log('ok — tbw: 7-6 sets only, mirrored, absent without a tiebreak; mutant caught');
