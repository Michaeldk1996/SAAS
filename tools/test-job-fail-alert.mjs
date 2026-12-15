#!/usr/bin/env node
// Task C (founder 2026-11-01): the instant job-failure alert's decisions, and its watch list. Each check names its mutant.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { outcome, decide, started } from './job-fail-alert.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } };
const R = (o) => ({ id: 1, name: 'BSP score + odds refresh', status: 'completed', conclusion: 'failure', head_branch: 'main', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:03:00Z', html_url: 'u', ...o });
const JOB_RAN = [{ started_at: 'x', steps: [{ status: 'completed' }] }], JOB_QUEUED = [{ started_at: null, steps: [] }];

// owner 2026-12-15 (alert cut-down): a streak is reported at its SECOND bad run in a row
ok(decide(R(), 'bad', 'ok').action === 'skip', 'a first failure after a success sends nothing — MUTANT: the old one-failure rule');
ok(decide(R(), 'bad', null).action === 'skip', 'a first failure with no earlier decisive run sends nothing');
{ const d = decide(R(), 'bad', 'bad', 'ok');
  ok(d.action === 'send' && /FAILED twice in a row/.test(d.text), 'the second bad run in a row alerts (FAILED twice in a row)'); }
ok(decide(R(), 'bad', 'bad', null).action === 'send', 'two bad runs and nothing earlier on record: alerts');
ok(decide(R(), 'bad', 'bad', 'bad').action === 'skip', 'a third bad run inside a reported streak is not re-sent (one per streak)');
ok(decide(R({ conclusion: 'success' }), 'ok', 'bad', 'ok').action === 'skip', 'a one-off failure that ended sends no RECOVERED (it was never reported)');
ok(decide(R({ conclusion: 'success' }), 'ok', 'bad', 'bad').action === 'send', 'a success after a reported streak (2+ bad) sends RECOVERED');
{ const PD = (o) => R({ name: 'Post-deploy check', ...o });
  const d = decide(PD(), 'bad', 'ok');
  ok(d.action === 'send' && /live dashboard is BROKEN/.test(d.text) && !/twice/.test(d.text), 'the post-deploy check alerts on its FIRST failure, in plain words (members see a broken page)');
  ok(decide(PD(), 'bad', 'bad', 'ok').action === 'skip', 'the post-deploy check: once per streak (it sent 112 for one outage)');
  ok(decide(PD({ conclusion: 'success' }), 'ok', 'bad', 'ok').action === 'send', 'the post-deploy check: RECOVERED after a one-run streak (it was reported)'); }
ok(outcome(R({ conclusion: 'cancelled' }), JOB_QUEUED, null) === null && decide(R({ conclusion: 'cancelled' }), null, 'ok').action === 'skip',
  'a run cancelled while queued (superseded by a newer tick) is skipped — MUTANT: alerting it would message every 10 min');
ok(outcome(R({ conclusion: 'cancelled' }), JOB_RAN, null) === 'bad' && /CANCELLED/.test(decide(R({ conclusion: 'cancelled' }), 'bad', 'bad', 'ok').text), 'a run cancelled mid-run alerts (CANCELLED)');
ok(outcome(R({ conclusion: 'timed_out' }), null, null) === 'bad' && /TIMED OUT/.test(decide(R({ conclusion: 'timed_out' }), 'bad', 'bad', 'ok').text), 'a timed-out run alerts');
const P = (o) => R({ name: 'BSP data pipeline', conclusion: 'success', ...o });
ok(outcome(P(), null, [{ name: 'other' }]) === 'nothing' && /published NOTHING/.test(decide(P(), 'nothing', 'nothing', 'ok').text), 'a data run that uploaded no site-data published nothing: alert');
ok(outcome(P(), null, [{ name: 'site-data' }]) === 'ok', 'a data run that uploaded site-data is a success');
ok(outcome(R({ name: 'Alert dry run', conclusion: 'success' }), null, []) === 'nothing', 'the alert dry run is watched like the data pipeline (no data artifact = nothing)');
ok(outcome(R({ name: 'Alert dry run', conclusion: 'success' }), null, [{ name: 'alert-dry-data' }]) === 'ok', 'the dry run succeeds on its own artifact');
ok(outcome(R({ name: 'Alert dry run', conclusion: 'success' }), null, [{ name: 'site-data' }]) === 'nothing', 'site-data does not count for the dry run');
{ const wf = fs.readFileSync(new URL('../.github/workflows/alert-dry-run.yml', import.meta.url), 'utf8');
  ok(!/name:\s*site-data\b/.test(wf) && /name:\s*alert-dry-data\b/.test(wf), 'the dry run never uploads an artifact named site-data (publish.yml would publish it as the site data)'); }
ok(outcome(R({ conclusion: 'success' }), null, null) === 'ok' && /RECOVERED/.test(decide(R({ conclusion: 'success' }), 'ok', 'bad', 'bad').text), 'RECOVERED reads RECOVERED');
ok(decide(R({ conclusion: 'success' }), 'ok', 'ok').action === 'skip', 'a success after a success sends nothing');
ok(decide(R({ head_branch: 'probe/x' }), 'bad', 'bad', 'ok').action === 'skip', 'a branch run never alerts (probes)');
ok(started(JOB_RAN) && !started(JOB_QUEUED) && !started([]), 'started(): a job with a completed step started; a queued one did not');
// the watch list = every scheduled workflow + publish + the pg_cron-dispatched ones + the dry run
const wfDir = path.join(ROOT, '.github', 'workflows');
const watched = fs.readFileSync(path.join(wfDir, 'job-fail-alert.yml'), 'utf8').match(/^      - '([^']+)'$/gm).map((l) => l.replace(/^      - '|'$/g, ''));
// owner 2026-12-15: covered elsewhere — the data pipeline by the data_age alarm (tools/data-alarms.sql), with the reason
const NOT_WATCHED = new Set(['BSP data pipeline']);
const missing = [];
for (const f of fs.readdirSync(wfDir).filter((x) => x.endsWith('.yml'))) {
  const s = fs.readFileSync(path.join(wfDir, f), 'utf8');
  if (!/^  schedule:/m.test(s)) continue;
  const n = (s.match(/^name:\s*(.+)$/m) || [])[1];
  if (!watched.includes(String(n).trim()) && !NOT_WATCHED.has(String(n).trim())) missing.push(f);
}
ok(missing.length === 0, `every scheduled workflow is on the watch list (missing: ${missing.join(', ') || 'none'})`);
ok(['Publish site', 'BSP oddspapi post-match archive', 'TEN-232 kibl archive', 'Alert dry run', 'Post-deploy check', 'TEN-225 line summary', 'TEN-225 live-flip recorder'].every((n) => watched.includes(n)), 'publish, the pg_cron-dispatched jobs, the dry run, the post-deploy check, the line summary and the live-flip recorder are watched');
ok(!watched.includes('BSP data pipeline'), 'the data pipeline is not watched here (no second message beside the data_age alarm)');
ok(/TELEGRAM_CHAT_ID: \$\{\{ secrets\.TELEGRAM_PIPELINE_CHAT_ID \|\| secrets\.TELEGRAM_CHAT_ID \}\}/.test(fs.readFileSync(path.join(wfDir, 'job-fail-alert.yml'), 'utf8')), 'it sends to the pipeline-alerts chat only (never Data Alerts)');
console.log(`\ntest-job-fail-alert: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
