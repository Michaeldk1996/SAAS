#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// TEN-396 — pipeline stall guard. Founder ruling (TEN-384 comment, 7 Oct 12:37Z):
//   "Alert when a pipeline run has sat in the waiting state for more than 1 hour.
//    After 2 hours, auto-cancel it, re-run once and post a comment. Never cancel a
//    run that is actually executing."
//
// The incident: pipeline.yml run 37518167732 (6 Oct 19:20Z) sat in GitHub status
// `waiting` on the `github-pages` environment for ~16.5 h. It held the single
// `bsp-pipeline` concurrency group, so all 106 later ticks ended `cancelled` while
// pending and the site froze. Cancelling it freed the group.
//
// What this does, per pass (driven by .github/workflows/pipeline-stall-guard.yml):
//   1. list pipeline.yml runs in status `waiting` (only that status: `queued` /
//      `pending` runs sit behind the group and start by themselves once the waiting
//      run is gone; `in_progress` is executing and is never a candidate);
//   2. for each, read its jobs. A run with any job `in_progress` (or any step
//      `in_progress`) is EXECUTING and is never touched. A run with no job in
//      `waiting` is not measurable and is left alone (logged);
//   3. waiting since = the latest started_at of its `waiting` jobs (GitHub stamps it
//      when the job reaches the environment gate — 19:27:28Z in the incident, the
//      second the previous run freed the group), never earlier than run_started_at.
//      Taking the LATEST makes the age a lower bound, so the guard can be late but
//      never early;
//   4. waiting > ALERT_AFTER_MIN (60)  → one alert (Telegram + log-issue comment);
//      waiting > CANCEL_AFTER_MIN (120) → re-check the run is still `waiting` and
//      not executing, post the comment (markers = state) FIRST, cancel it, then
//      dispatch ONE fresh pipeline.yml run on main, alert.
//      - "Re-run once" is per stall EPISODE (ends at a successful pipeline run): if
//        the re-run itself stalls, it is cancelled with NO second re-run and a
//        "needs a human" alert (rerunAllowed()).
//      - If the comment (state) cannot be written, the run is still cancelled but
//        nothing is dispatched, the pass is red and Telegram says so.
//
// LOG + STATE (founder ruling on the log, 7 Oct): "GitHub issue log + Telegram, but
// the log goes on a PRIVATE repo … Keep the comment text to run id + state +
// timestamp, nothing about data sources or counts."
//   - The log issue lives in STALL_GUARD_LOG_REPO (default Michaeldk1996/stennisfy-ops,
//     private), read/written with LOG_TOKEN (the WORKFLOW_PAT secret — GITHUB_TOKEN
//     cannot write cross-repo). It is NEVER written on the public repo.
//   - Each comment is one line `run <id> · <state> · <UTC timestamp>` plus hidden
//     markers <!-- pipeline-stall-guard:alerted|cancelled|redispatched:<runId> -->,
//     so the log IS the dedupe state. Telegram carries the same line.
//   - Log repo unreadable/unwritable (no token, 403, 404, network) = state
//     unreadable: NO action on any run, pass red, Telegram "can't reach its private
//     log — needs a human".
//   - stdout (the public repo's Actions log) carries run id + action only.
//   - LOG_TOKEN expiry: GitHub returns `github-authentication-token-expiration` on
//     every call made with a PAT that expires. Under TOKEN_WARN_DAYS (7) the guard
//     Telegrams a renew warning once per UTC day (marker tokenwarn:<yyyymmdd>).
//
// Env: GH_TOKEN (SAAS: actions:write — list/cancel/dispatch), GITHUB_REPOSITORY,
//      LOG_TOKEN + STALL_GUARD_LOG_REPO (+ optional STALL_GUARD_ISSUE number),
//      TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID (founder chat; TEN-280/294/347),
//      STALL_GUARD_HEALTH=1 (also check the log + token when nothing is waiting —
//      set on schedule/dispatch passes, so a broken log is caught a few times a
//      day, not every 10 min), STALL_GUARD_DRY_RUN=1 (read everything, write
//      nothing, print the token's scopes/expiry headers — the ship check),
//      GITHUB_API_URL / TELEGRAM_API_URL (the test points them at a fake server).
// Test: test-ten396-stall-guard.mjs (spawns THIS file against a fake GitHub API).
//
// PUBLISH + SITE (founder 2026-10-13: "it's not the first time this happens, we need to fix it!"). The code/data
// split (12 Oct) moved the Pages deploy out of pipeline.yml into publish.yml, and this guard kept watching only
// pipeline.yml: publish run 38253661020 sat `waiting` on the github-pages environment from 12 Oct 13:09Z to
// 13 Oct 06:39Z (17.5 h), every later publish ended `cancelled` behind it, and nothing reached the site. Two
// additions, each a test in test-ten396-stall-guard.mjs:
//   5. a publish.yml run `waiting` > PUBLISH_CANCEL_AFTER_MIN (20) is cancelled and ONE fresh publish dispatched
//      (state first, same rules as above: executing runs never touched, one re-dispatch per run). A publish run
//      writes nothing until its deploy step runs, and the next publish takes the newest code and data, so a
//      cancel loses nothing — which is why it does not wait the pipeline's 2 h.
//   6. SITE_URL set: the deployed build-info.json is read every pass; `builtAt` older than SITE_STALE_AFTER_MIN
//      (40; publishes land every ~10 min) → ONE Telegram per stale build (marker stale:<builtAt ms>), whatever
//      the cause. A build-info that cannot be read or carries no builtAt is reported the same way (once per
//      UTC hour, marker siteunread:<yyyymmddhh>). Owner 2026-12-15 (alert cut-down): LOG ONLY — no Telegram and
//      no red pass. The data_age row of tools/data-alarms.sql is the one "site is old" alarm; this pass went red
//      1,272 times in 4 weeks for an old site that nothing here could fix, one GitHub email each.
// ─────────────────────────────────────────────────────────────────────────────

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ALERT_AFTER_MIN = 60;
export const CANCEL_AFTER_MIN = 120;
export const PIPELINE_WORKFLOW = 'pipeline.yml';
export const LOG_ISSUE_TITLE = 'Pipeline stall guard log (TEN-396)';
export const DEFAULT_LOG_REPO = 'Michaeldk1996/stennisfy-ops';
export const TOKEN_WARN_DAYS = 7;
export const PUBLISH_WORKFLOW = 'publish.yml';
export const PUBLISH_CANCEL_AFTER_MIN = 20;
export const SITE_STALE_AFTER_MIN = 40;
const MARK = 'pipeline-stall-guard';
const MIN = 60000;

export const marker = (kind, runId) => `<!-- ${MARK}:${kind}:${runId} -->`;

// Markers already posted, from the log issue's comment bodies.
export function readMarkers(comments) {
  // redispatchedAt: when each re-run was recorded (comment created_at) — the
  // episode rule compares these with the last successful pipeline run.
  const seen = { alerted: new Set(), cancelled: new Set(), redispatched: new Set(), tokenwarn: new Set(), redispatchedAt: [],
    pubcancelled: new Set(), stale: new Set(), siteunread: new Set() };
  const re = new RegExp(`<!-- ${MARK}:(alerted|cancelled|redispatched|tokenwarn|pubcancelled|stale|siteunread):(\\d+) -->`, 'g');
  for (const c of comments || []) {
    let m;
    while ((m = re.exec(String(c.body || '')))) {
      seen[m[1]].add(m[2]);
      if (m[1] === 'redispatched') seen.redispatchedAt.push(Date.parse(c.created_at));
    }
  }
  return seen;
}

// Is any part of this run executing? A run is executing if its own status says so
// or any job/step is in_progress. Unknown job shapes count as executing (safe side).
export function isExecuting(run, jobs) {
  if (run.status === 'in_progress') return true;
  for (const j of jobs || []) {
    if (j.status === 'in_progress') return true;
    if ((j.steps || []).some((s) => s.status === 'in_progress')) return true;
  }
  return false;
}

// Minutes the run has been waiting, or null when it cannot be measured.
export function waitingMinutes(run, jobs, now) {
  const waiting = (jobs || []).filter((j) => j.status === 'waiting');
  if (!waiting.length) return null;
  let since = Date.parse(run.run_started_at || run.created_at);
  for (const j of waiting) {
    const t = Date.parse(j.started_at || j.created_at);
    if (!Number.isFinite(t)) return null;
    if (!Number.isFinite(since) || t > since) since = t;
  }
  if (!Number.isFinite(since)) return null;
  return (now - since) / MIN;
}

// "Re-run once" is per stall EPISODE, not per run id: the re-run gets a new id and
// can stall too. An episode ends when a pipeline run completes successfully, so a
// re-run is allowed only if no re-run was recorded after the last success (or the
// last success is unknown → treat the episode as open: never a second re-run on
// a guess). A recorded re-run with an unparseable time also counts as open.
export function rerunAllowed(markers, lastSuccessAt) {
  if (!Number.isFinite(lastSuccessAt)) return markers.redispatchedAt.length === 0;
  return !markers.redispatchedAt.some((t) => !Number.isFinite(t) || t > lastSuccessAt);
}

// Pure decision for one run. Returns { action, mins, reason }.
//   action: 'none' | 'alert' | 'cancel' | 'recancel'
export function decide({ run, jobs, now, markers }) {
  const id = String(run.id);
  if (run.status !== 'waiting') return { action: 'none', reason: `status ${run.status}` };
  if (isExecuting(run, jobs)) return { action: 'none', reason: 'a job is executing — never cancelled' };
  const mins = waitingMinutes(run, jobs, now);
  if (mins == null) return { action: 'none', reason: 'no job in waiting — age not measurable' };
  if (mins > CANCEL_AFTER_MIN) {
    if (markers.cancelled.has(id)) return { action: 'recancel', mins, reason: 'already cancelled once, still waiting' };
    return { action: 'cancel', mins, reason: `waiting ${mins.toFixed(1)} min > ${CANCEL_AFTER_MIN}` };
  }
  if (mins > ALERT_AFTER_MIN) {
    if (markers.alerted.has(id)) return { action: 'none', mins, reason: 'already alerted' };
    return { action: 'alert', mins, reason: `waiting ${mins.toFixed(1)} min > ${ALERT_AFTER_MIN}` };
  }
  return { action: 'none', mins, reason: `waiting ${mins.toFixed(1)} min ≤ ${ALERT_AFTER_MIN}` };
}

// Publish runs (addition 5). Returns { action: 'none' | 'cancel' | 'recancel', mins, reason }.
export function decidePublish({ run, jobs, now, markers }) {
  const id = String(run.id);
  if (run.status !== 'waiting') return { action: 'none', reason: `status ${run.status}` };
  if (isExecuting(run, jobs)) return { action: 'none', reason: 'a job is executing — never cancelled' };
  const mins = waitingMinutes(run, jobs, now);
  if (mins == null) return { action: 'none', reason: 'no job in waiting — age not measurable' };
  if (mins <= PUBLISH_CANCEL_AFTER_MIN) return { action: 'none', mins, reason: `waiting ${mins.toFixed(1)} min ≤ ${PUBLISH_CANCEL_AFTER_MIN}` };
  if (markers.pubcancelled.has(id)) return { action: 'recancel', mins, reason: 'already cancelled once, still waiting' };
  return { action: 'cancel', mins, reason: `waiting ${mins.toFixed(1)} min > ${PUBLISH_CANCEL_AFTER_MIN}` };
}

// The live site (addition 6): { state: 'fresh' | 'stale' | 'unread', builtAt, mins }.
export function siteState(info, now) {
  const t = info && Date.parse(info.builtAt);
  if (!Number.isFinite(t)) return { state: 'unread' };
  const mins = (now - t) / MIN;
  return { state: mins > SITE_STALE_AFTER_MIN ? 'stale' : 'fresh', builtAt: t, mins };
}

// The ONLY text the guard writes, to the log and to Telegram alike.
export const STATES = ['waiting>60', 'cancelled + re-dispatched', 'cancelled, needs a human', 'needs a human'];
const utc = (t = Date.now()) => new Date(t).toISOString().replace(/:\d\d\.\d{3}Z$/, 'Z');
export const logLine = (runId, state, t) => `run ${runId} · ${state} · ${utc(t)}`;

// ── I/O ──────────────────────────────────────────────────────────────────────

function client({ base, repo, token }) {
  base = (base || 'https://api.github.com').replace(/\/$/, '');
  return async function gh(method, path, body) {
    if (!token) return { status: 0, json: null, headers: new Headers() };
    try {
      const r = await fetch(`${base}/repos/${repo}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: body == null ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      const text = await r.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
      return { status: r.status, json, headers: r.headers };
    } catch {
      return { status: 0, json: null, headers: new Headers() };   // network: same as unreachable
    }
  };
}

async function telegram(env, text) {
  const tok = env.TELEGRAM_BOT_TOKEN, chat = env.TELEGRAM_CHAT_ID;
  if (!tok || !chat) return { ok: false, why: 'not configured' };
  const base = (env.TELEGRAM_API_URL || 'https://api.telegram.org').replace(/\/$/, '');
  try {
    const r = await fetch(`${base}/bot${tok}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(20000),
    });
    return { ok: r.status >= 200 && r.status < 300, why: `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, why: e.name };   // never echo the URL: it carries the bot token
  }
}

class LogUnreachable extends Error {}

// Open the private log: find (or create) the issue, read every comment. Any
// failure → LogUnreachable. Also returns the LOG_TOKEN's expiry/scopes headers.
async function openLog(lg, env) {
  let tokenHeaders = null;
  const call = async (method, path, body, want) => {
    const r = await lg(method, path, body);
    if (!tokenHeaders && r.status) tokenHeaders = r.headers;
    if (r.status !== want) throw new LogUnreachable(`HTTP ${r.status}`);
    return r.json;
  };
  let issue = env.STALL_GUARD_ISSUE ? Number(env.STALL_GUARD_ISSUE) : null;
  if (issue == null) {
    for (let page = 1; page <= 10 && issue == null; page++) {
      const list = await call('GET', `/issues?state=all&per_page=100&page=${page}`, null, 200);
      if (!Array.isArray(list)) throw new LogUnreachable('bad issue list');
      const hit = list.find((i) => !i.pull_request && i.title === LOG_ISSUE_TITLE);
      if (hit) issue = hit.number;
      else if (list.length < 100) break;
    }
  }
  if (issue == null && env.STALL_GUARD_DRY_RUN !== '1') {
    const c = await call('POST', '/issues', { title: LOG_ISSUE_TITLE,
      body: 'Written by the SAAS pipeline stall guard (TEN-396). Hidden markers in these comments are its dedupe state: do not edit or delete them.' }, 201);
    issue = c.number;
  }
  const comments = [];
  if (issue != null) {
    for (let page = 1; page <= 20; page++) {
      const c = await call('GET', `/issues/${issue}/comments?per_page=100&page=${page}`, null, 200);
      if (!Array.isArray(c)) throw new LogUnreachable('bad comment list');
      comments.push(...c);
      if (c.length < 100) break;
    }
  }
  return { issue, markers: readMarkers(comments), tokenHeaders };
}

export async function runGuard(env = process.env, log = console.log) {
  const repo = env.GITHUB_REPOSITORY || 'michaeldk1996/SAAS';
  const gh = client({ base: env.GITHUB_API_URL, repo, token: env.GH_TOKEN || env.GITHUB_TOKEN });
  const logRepo = env.STALL_GUARD_LOG_REPO || DEFAULT_LOG_REPO;
  const lg = client({ base: env.GITHUB_API_URL, repo: logRepo, token: env.LOG_TOKEN });
  const dry = env.STALL_GUARD_DRY_RUN === '1';
  const health = env.STALL_GUARD_HEALTH === '1' || dry;
  const now = Date.now();
  let red = false;
  const notify = async (text) => {
    if (dry) return;
    const tg = await telegram(env, `Stennisfy pipeline: ${text}`);
    if (!tg.ok) { red = true; log(`::error::Telegram not delivered (${tg.why})`); }
  };

  if (logRepo.toLowerCase() === repo.toLowerCase()) throw new Error('STALL_GUARD_LOG_REPO must not be the public repo');

  const lr = await gh('GET', `/actions/workflows/${PIPELINE_WORKFLOW}/runs?status=waiting&per_page=50`);
  if (lr.status !== 200) throw new Error(`listing waiting runs: HTTP ${lr.status}`);
  const runs = (lr.json && lr.json.workflow_runs) || [];
  log(`${runs.length} run(s) waiting`);
  const pr = await gh('GET', `/actions/workflows/${PUBLISH_WORKFLOW}/runs?status=waiting&per_page=50`);
  if (pr.status !== 200) throw new Error(`listing waiting publish runs: HTTP ${pr.status}`);
  const pubRuns = (pr.json && pr.json.workflow_runs) || [];
  log(`${pubRuns.length} publish run(s) waiting`);
  // The live site's own stamp (addition 6). Only when SITE_URL is set (the workflow sets it).
  let site = null;
  if (env.SITE_URL) {
    let info = null;
    try {
      const r = await fetch(`${env.SITE_URL.replace(/\/$/, '')}/build-info.json?cb=${now}`, { signal: AbortSignal.timeout(20000) });
      if (r.ok) info = await r.json();
    } catch { /* unreadable */ }
    site = siteState(info, now);
    log(`site: ${site.state}${site.mins != null ? ` (built ${site.mins.toFixed(0)} min ago)` : ''}`);
  }
  const siteNeedsLog = site && site.state !== 'fresh';
  if (!runs.length && !pubRuns.length && !siteNeedsLog && !health) return { red, actions: [] };

  // State BEFORE any decision; unreachable log → no action at all.
  let state;
  try {
    state = await openLog(lg, env);
  } catch (e) {
    if (!(e instanceof LogUnreachable)) throw e;
    log('::error::private log unreachable — no action taken');
    await notify(`stall guard can't reach its private log — needs a human · ${utc(now)}`);
    return { red: true, actions: [] };
  }
  const { issue, markers, tokenHeaders } = state;
  const post = async (body) => (dry ? { status: 201 } : lg('POST', `/issues/${issue}/comments`, { body }));

  // LOG_TOKEN expiry (header present only for an expiring PAT).
  const expRaw = tokenHeaders && tokenHeaders.get('github-authentication-token-expiration');
  const expAt = expRaw ? Date.parse(expRaw) : NaN;
  if (dry) {
    log(`log repo readable; issue ${issue == null ? 'absent (would be created)' : 'found'}`);
    log(`LOG_TOKEN scopes: ${(tokenHeaders && tokenHeaders.get('x-oauth-scopes')) ?? '(none reported — fine-grained token?)'}`);
    log(`LOG_TOKEN expires: ${expRaw || '(no expiration header)'}`);
  }
  if (Number.isFinite(expAt) && expAt - now < TOKEN_WARN_DAYS * 86400000) {
    const day = utc(now).slice(0, 10).replace(/-/g, '');
    if (!markers.tokenwarn.has(day) && !dry) {
      const cr = await post(`token · expires ${utc(expAt)} · ${utc(now)}\n\n${marker('tokenwarn', day)}`);
      if (cr.status === 201) markers.tokenwarn.add(day);
      await notify(`WORKFLOW_PAT expires ${utc(expAt)} — renew it (the stall guard's log and the pg_cron pinger use it) · ${utc(now)}`);
      red = true;
    }
  }

  const actions = [];
  for (const run of runs) {
    const jr = await gh('GET', `/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (jr.status !== 200) { log(`::warning::run ${run.id}: jobs unreadable — left alone`); continue; }
    const jobs = (jr.json && jr.json.jobs) || [];
    const d = decide({ run, jobs, now, markers });
    log(`run ${run.id}: ${d.action}`);
    actions.push({ runId: run.id, ...d });
    if (d.action === 'none' || dry) continue;

    if (d.action === 'alert') {
      const line = logLine(run.id, 'waiting>60');
      await notify(line);
      const cr = await post(`${line}\n\n${marker('alerted', run.id)}`);
      if (cr.status !== 201) { red = true; log(`::error::run ${run.id}: log comment not posted`); }
      continue;
    }

    // cancel / recancel: re-read the run and its jobs right before acting.
    const fresh = await gh('GET', `/actions/runs/${run.id}`);
    const fj = await gh('GET', `/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (fresh.status !== 200 || fj.status !== 200) { red = true; log(`::error::run ${run.id}: re-read failed — not cancelled`); continue; }
    const recheck = decide({ run: fresh.json, jobs: (fj.json && fj.json.jobs) || [], now: Date.now(), markers });
    if (recheck.action !== d.action) { log(`run ${run.id}: changed before acting — not cancelled`); continue; }

    if (d.action === 'recancel') {
      // Cancelled once already and still waiting: cancel again, never a second re-run.
      await gh('POST', `/actions/runs/${run.id}/cancel`);
      red = true;
      log(`::error::run ${run.id}: still waiting after an earlier cancel — cancel re-sent, no second re-run`);
      continue;
    }

    // Episode rule: has this stall already had its one re-run?
    const ls = await gh('GET', `/actions/workflows/${PIPELINE_WORKFLOW}/runs?status=success&per_page=1`);
    const lastOk = ls.status === 200 && ls.json && ls.json.workflow_runs && ls.json.workflow_runs[0];
    const mayRerun = rerunAllowed(markers, lastOk ? Date.parse(lastOk.updated_at) : NaN);

    // State FIRST: markers (incl. the re-run intent) are written before cancel and
    // dispatch. If they cannot be written, no dispatch — otherwise a cancel that
    // does not take would re-dispatch every pass.
    const marks = [marker('alerted', run.id), marker('cancelled', run.id)];
    if (mayRerun) marks.push(marker('redispatched', run.id));
    const planned = mayRerun ? 'cancelled + re-dispatched' : 'cancelled, needs a human';
    const cr = await post(`${logLine(run.id, planned)}\n\n${marks.join('\n')}`);
    const stateOk = cr.status === 201;
    if (!stateOk) { red = true; log(`::error::run ${run.id}: log comment not posted — no re-run without recorded state`); }
    markers.cancelled.add(String(run.id));
    if (stateOk && mayRerun) { markers.redispatched.add(String(run.id)); markers.redispatchedAt.push(Date.now()); }

    const cx = await gh('POST', `/actions/runs/${run.id}/cancel`);
    if (cx.status !== 202) {
      red = true;
      log(`::error::run ${run.id}: cancel refused`);
      if (stateOk) await post(logLine(run.id, 'needs a human'));
      await notify(logLine(run.id, 'needs a human'));
      continue;
    }

    let state2;
    if (!stateOk) {
      state2 = 'cancelled, needs a human';
    } else if (!mayRerun) {
      red = true;
      state2 = 'cancelled, needs a human';
      log(`::error::run ${run.id}: stalled again in one episode — cancelled, no second re-run`);
    } else {
      const dr = await gh('POST', `/actions/workflows/${PIPELINE_WORKFLOW}/dispatches`, { ref: 'main' });
      if (dr.status === 204) state2 = 'cancelled + re-dispatched';
      else { red = true; state2 = 'cancelled, needs a human'; log(`::error::run ${run.id}: re-run dispatch failed`); await post(logLine(run.id, state2)); }
    }
    await notify(logLine(run.id, state2));
  }

  // ── 5 · publish runs stuck `waiting` ──────────────────────────────────────
  for (const run of pubRuns) {
    const jr = await gh('GET', `/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (jr.status !== 200) { log(`::warning::publish run ${run.id}: jobs unreadable — left alone`); continue; }
    const d = decidePublish({ run, jobs: (jr.json && jr.json.jobs) || [], now, markers });
    log(`publish run ${run.id}: ${d.action}`);
    actions.push({ runId: run.id, workflow: PUBLISH_WORKFLOW, ...d });
    if (d.action === 'none' || dry) continue;
    const fresh = await gh('GET', `/actions/runs/${run.id}`);
    const fj = await gh('GET', `/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (fresh.status !== 200 || fj.status !== 200) { red = true; log(`::error::publish run ${run.id}: re-read failed — not cancelled`); continue; }
    const recheck = decidePublish({ run: fresh.json, jobs: (fj.json && fj.json.jobs) || [], now: Date.now(), markers });
    if (recheck.action !== d.action) { log(`publish run ${run.id}: changed before acting — not cancelled`); continue; }
    if (d.action === 'recancel') {
      await gh('POST', `/actions/runs/${run.id}/cancel`);
      red = true;
      log(`::error::publish run ${run.id}: still waiting after an earlier cancel — cancel re-sent, no second re-dispatch`);
      continue;
    }
    // State FIRST: the marker is written before the cancel and the dispatch, so a cancel that does not take
    // is never re-dispatched on the next pass.
    const cr = await post(`${logLine(`publish ${run.id}`, 'cancelled + re-dispatched')}\n\n${marker('pubcancelled', run.id)}`);
    const stateOk = cr.status === 201;
    if (!stateOk) { red = true; log(`::error::publish run ${run.id}: log comment not posted — no re-dispatch without recorded state`); }
    markers.pubcancelled.add(String(run.id));
    const cx = await gh('POST', `/actions/runs/${run.id}/cancel`);
    if (cx.status !== 202) {
      red = true; log(`::error::publish run ${run.id}: cancel refused`);
      await notify(logLine(`publish ${run.id}`, 'needs a human'));
      continue;
    }
    let st = 'cancelled, needs a human';
    if (stateOk) {
      const dr = await gh('POST', `/actions/workflows/${PUBLISH_WORKFLOW}/dispatches`, { ref: 'main' });
      if (dr.status === 204) st = 'cancelled + re-dispatched';
      else { red = true; log(`::error::publish run ${run.id}: re-dispatch failed`); }
    }
    await notify(logLine(`publish ${run.id}`, st));
  }

  // ── 6 · the live site is stale (whatever the cause) ───────────────────────
  if (siteNeedsLog && !dry) {
    if (site.state === 'stale') {
      const id = String(site.builtAt);
      if (!markers.stale.has(id)) {
        const line = `site stale · last published ${utc(site.builtAt)} (${Math.round(site.mins)} min ago) · ${utc(now)}`;
        const cr = await post(`${line}\n\n${marker('stale', id)}`);
        if (cr.status === 201) markers.stale.add(id);
        log(line);
      }
    } else {
      const hour = utc(now).slice(0, 13).replace(/[-T]/g, '');
      if (!markers.siteunread.has(hour)) {
        const line = `site build-info.json unreadable · ${utc(now)}`;
        const cr = await post(`${line}\n\n${marker('siteunread', hour)}`);
        if (cr.status === 201) markers.siteunread.add(hour);
        log(line);
      }
    }
  }
  return { red, actions };
}

async function main() {
  try {
    const { red } = await runGuard();
    process.exit(red ? 1 : 0);
  } catch (e) {
    console.log(`::error::pipeline stall guard could not complete a pass, so it took no further action: ${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
