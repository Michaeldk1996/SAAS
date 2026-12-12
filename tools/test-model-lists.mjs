// Stennisfy Model → Lists (owner 2026-12-12): the pick rule, read from the page's own source.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../bsp-consult-dashboard.html', import.meta.url), 'utf8');
const src = html.slice(html.indexOf('const EDGE_LIST = '), html.indexOf("let edgeView = 'match';"));
const { edgeListPick, EDGE_LIST } = new Function(src + '; return { edgeListPick, EDGE_LIST };')();
const E = (fairP1, mkP1, flags = [], sharp = true) => ({ ok: true, stage3: { fair: { p1: { prob: fairP1 }, p2: { prob: 1 - fairP1 } }, flags,
  sharp: sharp ? { source: 'Pncl', price: { p1: 1.3, p2: 3.6 }, vigFreeProb: { p1: mkP1, p2: 1 - mkP1 } } : null } });
const M = (id, p1 = 'A. One', p2 = 'B. Two', tour = 'ATP Brisbane') => ({ id, p1, p2, tour });
const flag = (side, edge) => ({ type: 'Sharp Value', side, price: 2.4, book: 'Pncl', edge });

test('confidence: shown model chance 70%+ AND sharp market 70%+, highest first', () => {
  const L = edgeListPick([{ m: M('a'), e: E(0.72, 0.71) }, { m: M('b'), e: E(0.80, 0.69) }, { m: M('c'), e: E(0.69, 0.80) }, { m: M('d'), e: E(0.15, 0.2) }, { m: M('e'), e: E(0.70, 0.70) }]);
  assert.deepEqual(L.conf.map((r) => [r.m.id, r.s]), [['d', 'p2'], ['a', 'p1'], ['e', 'p1']]);
  assert.deepEqual([EDGE_LIST.model, EDGE_LIST.market, EDGE_LIST.strong], [0.70, 0.70, 0.05]);
});
test('value: only the run\'s own Sharp Value flag; Strong from 5 pts; favourite by the market; biggest first', () => {
  const L = edgeListPick([{ m: M('a'), e: E(0.45, 0.40, [flag('p1', 0.05)]) }, { m: M('b'), e: E(0.60, 0.56, [flag('p1', 0.04), { type: 'Soft Book Value', side: 'p2', edge: 0.2 }]) },
    { m: M('c'), e: E(0.60, 0.40) }]);
  assert.deepEqual(L.val.map((r) => [r.m.id, r.s, r.strong, r.fav]), [['a', 'p1', true, false], ['b', 'p1', false, true]]);
});
test('left off both lists: no sharp price, no model run, doubles, team events', () => {
  const L = edgeListPick([{ m: M('a'), e: E(0.9, 0.9, [flag('p1', 0.1)], false) }, { m: M('b'), e: null }, { m: M('c'), e: { ok: false } },
    { m: M('d', 'A. One/C. Three', 'B. Two/D. Four'), e: E(0.9, 0.9, [flag('p1', 0.1)]) }, { m: M('e', 'A. One', 'B. Two', 'Davis Cup'), e: E(0.9, 0.9, [flag('p1', 0.1)]) }]);
  assert.deepEqual([L.conf.length, L.val.length], [0, 0]);
});
