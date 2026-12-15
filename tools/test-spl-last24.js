#!/usr/bin/env node
// Level & round "Last 24 months" (founder 2026-12-15): per player, 52 weeks ⊆ 24 months ⊆ career, and the 24-month
// window is two years back from HIS latest match (the same anchoring as Last 52 weeks).
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const { loadModule } = require('./build-splits-tour-rows.js');
const I = loadModule(path.join(__dirname, '..'));
const md = path.join(__dirname, '..', 'splits-matches');
const files = fs.existsSync(md) ? fs.readdirSync(md).filter(f => /^\d+\.json$/.test(f)) : [];
if (!files.length) { console.log('SKIP: splits-matches/ absent'); process.exit(0); }
let checked = 0, between = 0;
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(md, f), 'utf8'));
  if (!d || !Array.isArray(d.matches) || !d.matches.length) continue;
  const o = I.splTourRowsOf(d), c = o.career['All matches'].n, y2 = o.last24['All matches'].n, w = o.last52['All matches'].n;
  assert(w <= y2 && y2 <= c, `${f}: 52w ${w} <= 24m ${y2} <= career ${c}`);
  const last = d.matches.reduce((a, m) => String(m.d) > a ? String(m.d) : a, '');
  const cut = (Number(last.slice(0, 4)) - 2) + last.slice(4);
  const want = I.splTourRowsOf({ matches: d.matches.filter(m => String(m.d) >= cut), cutoff52: d.cutoff52 }).career['All matches'].n;
  assert.strictEqual(y2, want, `${f}: 24m count follows his latest match minus two years`);
  if (w < y2 && y2 < c) between++;
  checked++;
}
assert(between > 0, 'no player where the 24-month window differs from both others: the check would be vacuous');
console.log(`PASS ${checked} players (${between} with 52w < 24m < career)`);
