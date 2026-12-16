// owner 2026-12-16: the Market edge roster covers every player the site serves a profile for (profiles/{key}.json),
// not only today's board + earlier shards — without it 387 of 747 profiles had no shard ("no priced matches on record").
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { rosterProfiles } = require('../build-market-edge.js');
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'me-roster-'));
fs.mkdirSync(path.join(d, 'profiles')); fs.mkdirSync(path.join(d, 'market-edge'));
fs.writeFileSync(path.join(d, 'player-profiles.json'), JSON.stringify({ players: { 7: { name: 'A. Board' } } }));
fs.writeFileSync(path.join(d, 'market-edge', '8.json'), JSON.stringify({ name: 'B. Shard' }));
fs.writeFileSync(path.join(d, 'profiles', '1756.json'), JSON.stringify({ key: '1756', profile: { name: 'N. Kicker' } }));
fs.writeFileSync(path.join(d, 'profiles', '2851.json'), JSON.stringify({ key: '2851', profile: { name: 'S. Johnson' } }));   // identity hold
fs.writeFileSync(path.join(d, 'profiles', '7.json'), JSON.stringify({ key: '7', profile: { name: 'A. Other' } }));
fs.writeFileSync(path.join(d, 'profiles', '9.json'), '{');
fs.writeFileSync(path.join(d, 'profiles', 'x.json'), JSON.stringify({ profile: { name: 'X' } }));
const r = rosterProfiles(d);
assert.deepStrictEqual(Object.keys(r).sort(), ['1756', '7', '8'], 'board + earlier shards + every served profile, less the identity hold (2851)');
assert.strictEqual(r[1756].name, 'N. Kicker', 'a profile-only player joins on his profile name');
assert.strictEqual(r[7].name, 'A. Board', 'the board profile wins');
fs.rmSync(path.join(d, 'profiles'), { recursive: true });
assert.deepStrictEqual(Object.keys(rosterProfiles(d)).sort(), ['7', '8'], 'no profiles/ folder: as before');
fs.rmSync(d, { recursive: true, force: true });
console.log('test-market-edge-roster: ok');
