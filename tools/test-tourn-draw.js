#!/usr/bin/env node
// Record per tournament · All / Main draw / Qualifying (founder 2026-12-15): the open box's record, editions and Backing
// follow the picked part; All is the event as listed; walkovers stay out of the W–L.
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'player-profile-v2.js'), 'utf8');
const asked = [];
const W = { FEATURE_PP2: true, playerProfiles: { players: [] }, careerHistory: {},
  trProfileBacking: (k, n, t, dw) => { asked.push(dw); return { n: dw === 'q' ? 2 : 7, units: dw === 'q' ? 0.5 : 1, unitsTxt: 'x', vmTxt: null, small: true, nb: 0 }; } };
const prev = global.window; global.window = W;
try { new Function('window', src)(W); } finally { if (prev === undefined) delete global.window; else global.window = prev; }
const I = W.PlayerProfileV2._internals;

const m = (res, q, wo) => ({ res, won: res === 'W', qualifying: !!q, walkover: !!wo });
const t = { name: 'Miami', editions: [
  { year: 2026, finish: 'Quarter-final', won: 6, lost: 1, matches: [m('L'), m('W'), m('W'), m('W'), m('W'), m('W', 1), m('W', 1)] },
  { year: 2024, finish: 'Round of 64', won: 1, lost: 1, matches: [m('L'), m('W')] },
  { year: 2023, finish: 'Qualifying', won: 0, lost: 1, matches: [m('L', 1), m('W', 1, 1)] }] };
const p = { key: '1', name: 'X' };

assert(I.tournHasQ(t), 'an event with qualifying rows offers the switch');
assert(!I.tournHasQ({ editions: [{ matches: [m('W')] }] }), 'no qualifying row, no switch');
assert.strictEqual(I.tournDrawView(p, t, 'all'), t, 'All is the event as listed');

const md = I.tournDrawView(p, t, 'main');
assert.deepStrictEqual([md.won, md.lost, md.n], [5, 2, 7], 'main draw: 5–2 over 7 played');
assert.deepStrictEqual(md.editions.map(e => e.year), [2026, 2024], 'an edition with no main-draw match drops out');
assert.strictEqual(md.editions[0].finish, 'Quarter-final');
assert.strictEqual(md.pinN, 7, 'Backing over the main-draw rows');

const q = I.tournDrawView(p, t, 'q');
assert.deepStrictEqual([q.won, q.lost, q.n], [2, 1, 3], 'qualifying: 2–1, the walkover listed but not counted');
assert.deepStrictEqual(q.editions.map(e => [e.year, e.finish, e.won, e.lost]), [[2026, 'Qualifying', 2, 0], [2023, 'Qualifying', 0, 1]]);
assert.strictEqual(q.pinPl, 0.5, 'Backing over the qualifying rows');
assert.deepStrictEqual(asked, ['main', 'q'], 'the page is asked for the picked part only');
assert.strictEqual(t.editions[0].matches.length, 7, 'the listed event keeps every row');
console.log('tourn-draw: PASS');
