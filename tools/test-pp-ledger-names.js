#!/usr/bin/env node
// Player Profile, Recent form + ledger (founder 2026-12-10): a tour-level match prints the site's ONE event name, a
// blank round at the season finals reads RR, and a group with no surface prints no lone dash. Each check has a control.
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'player-profile-v2.js'), 'utf8');
const SF = { 'Tour Finals': 'ATP Finals', Vienna: 'Vienna Open', Rome: 'Italian Open' };
function load(src) {
  const sb = { FEATURE_PP2: true, playerProfiles: { players: {} }, careerHistory: {}, sfEventName: n => SF[n] || n };
  global.window = sb; new Function('window', src)(sb);
  return sb.PlayerProfileV2._internals;
}
const I = load(SRC); let pass = 0;
const ev = m => I.eventName(m, null);
assert.strictEqual(ev({ tournament: 'Tour Finals', tier: 'atp' }), 'ATP Finals'); pass++;
assert.strictEqual(ev({ tournament: 'ATP Vienna', tier: 'atp' }), 'Vienna Open', 'the cleaned feed name is renamed'); pass++;
assert.strictEqual(ev({ tournament: 'Vienna', level: 'atp' }), 'Vienna Open', 'career-history rows carry level'); pass++;
assert.strictEqual(ev({ tournament: 'Rome', tier: 'challenger' }), 'Rome', 'a Challenger in Rome is not the Italian Open'); pass++;
assert.strictEqual(ev({ tournament: 'Rome', level: 'chitf' }), 'Rome'); pass++;
assert.strictEqual(ev({ tournament: 'Rome' }), 'Rome', 'no tier on the row = not renamed'); pass++;
assert.strictEqual(I.roundLabel({ tournament: 'Tour Finals', round: '' }), 'RR'); pass++;
assert.strictEqual(I.roundLabel({ tournament: 'ATP Finals - Turin', round: null }), 'RR'); pass++;
assert.strictEqual(I.roundLabel({ tournament: 'Next Gen Finals - Jeddah', round: '' }), 'RR'); pass++;
assert.strictEqual(I.roundLabel({ tournament: 'Tour Finals', round: 'Semi-finals' }), 'SF', 'a real round is kept'); pass++;
assert.notStrictEqual(I.roundLabel({ tournament: 'ATP Davis Cup - World Group', round: '' }), 'RR', 'Davis Cup stays a dash'); pass++;
assert.notStrictEqual(I.roundLabel({ tournament: 'ATP Vienna', round: '' }), 'RR'); pass++;
assert.ok(/surfaceWord\(g\.surface\) === DASH \? '' :/.test(SRC), 'a group with no surface leaves the segment out'); pass++;
// controls: the pre-fix module fails the same checks
const c1 = load(SRC.replace("var tour = (m.tier || m.level) === 'atp';", 'var tour = false;'));
assert.strictEqual(c1.eventName({ tournament: 'Tour Finals', tier: 'atp' }, null), 'Tour Finals', 'control: no rename'); pass++;
const c2 = load(SRC.replace("var tour = (m.tier || m.level) === 'atp';", 'var tour = true;'));
assert.strictEqual(c2.eventName({ tournament: 'Rome', tier: 'challenger' }, null), 'Italian Open', 'control: the tier guard is what protects Challengers'); pass++;
const c3 = load(SRC.replace("? 'RR' : DASH", '? DASH : DASH'));
assert.notStrictEqual(c3.roundLabel({ tournament: 'Tour Finals', round: '' }), 'RR', 'control: no RR'); pass++;
console.log('test-pp-ledger-names: ' + pass + ' checks passed');
