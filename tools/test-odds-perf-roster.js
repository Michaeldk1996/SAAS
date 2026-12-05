// The market-performance roster survives an empty board (off-season, 3 Dec 2026): players with a shard stay in.
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { rosterProfiles } = require('../build-odds-performance.js');
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'oddsperf-'));
const pp = path.join(d, 'pp.json'); const out = path.join(d, 'shards'); fs.mkdirSync(out);
fs.writeFileSync(path.join(out, '7.json'), JSON.stringify({ name: 'A. Shard' }));
fs.writeFileSync(path.join(out, 'bad.json'), '{');
fs.writeFileSync(path.join(out, '8.json'), '{');
fs.writeFileSync(pp, JSON.stringify({ players: {} }));
assert.deepStrictEqual(Object.keys(rosterProfiles(pp, out)), ['7'], 'empty board keeps the shard players');
fs.writeFileSync(pp, JSON.stringify({ players: { 7: { name: 'A. Board', rank: '3' }, 9: { name: 'B. Board' } } }));
const r = rosterProfiles(pp, out);
assert.strictEqual(r[7].name, 'A. Board', 'the board profile wins over the shard');
assert.deepStrictEqual(Object.keys(r).sort(), ['7', '9']);
fs.rmSync(d, { recursive: true, force: true });
console.log('test-odds-perf-roster: ok');
