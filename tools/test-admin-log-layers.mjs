// Layer logging (owner 2026-12-12): build-admin-log.js stores, per match and refreshed each run, the run's base stage
// and what each applied layer added (row.modelLast), so every layer can be scored on results later.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const entry = (adj, layers) => ({ ok: true, match: { date: '2026-12-12', p1: 'A. One', p2: 'B. Two' },
  stage1: { baseP1: 0.6, baseState: { state: 1, anchorBook: 'Bet105' } },
  stage2: { adjustedP1: adj, adjustments: layers }, stage3: { fair: { p1: { prob: adj }, p2: { prob: 1 - adj } } } });

test('each run stores the base stage and every applied layer shift; the latest run wins', () => {
  const d = mkdtempSync(join(tmpdir(), 'adminlog-'));
  copyFileSync(join(ROOT, 'build-admin-log.js'), join(d, 'build-admin-log.js'));
  writeFileSync(join(d, 'matches.json'), JSON.stringify([{ id: 'upcoming-1', p1: 'A. One', p2: 'B. Two', date: '2026-12-12' }]));
  const run = e => { writeFileSync(join(d, 'model-output.json'), JSON.stringify({ matches: { 'upcoming-1': e } }));
    execFileSync(process.execPath, [join(d, 'build-admin-log.js')], { stdio: 'pipe' });
    return Object.values(JSON.parse(readFileSync(join(d, 'admin-log.json'), 'utf8')).flags)[0]; };
  const a = run(entry(0.62, [{ id: 4, applied: true, deltaP1: 0.02 }, { id: 5, applied: false, deltaP1: 0.01 }, { id: 7, applied: true, deltaP1: 0 }]));
  assert.deepEqual(a.modelLast, { state: 1, book: 'Bet105', base: 0.6, adjusted: 0.62, layers: [[4, 0.02]] });
  const b = run(entry(0.59, [{ id: 9, applied: true, deltaP1: -0.01234 }]));
  assert.deepEqual(b.modelLast.layers, [[9, -0.0123]]);
  assert.equal(b.modelFairEntry, 0.62, 'the first price stays frozen');
});
