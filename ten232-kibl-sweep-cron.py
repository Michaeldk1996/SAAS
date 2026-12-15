#!/usr/bin/env python3
"""TEN-232 Part 1 — install / inspect / remove the Kibl sweep pinger.

WHAT THIS IS FOR. The archive workflow's `schedule:` trigger does not deliver on
this repo: MEASURED 2026-09-18 05:05Z, zero firings in 5h34m against ~66 due,
while seven OTHER workflows each got one schedule run in the same window. Kibl
serves no history, so an undelivered firing is a price that no longer exists.
This installs the mechanism TEN-141 measured at ~100% on this same project: a
Supabase pg_cron job that dispatches the workflow from always-on infrastructure.

WHAT IT DOES NOT DO. It does not decide the cadence. The dispatch carries
cadence_gate=true and should_sweep() applies the founder's 15-minute baseline /
5-minute-from-T-60 ruling; the pinger only sets how often that rule can be
applied. It also never touches TEN-141: its own job name, its own vault secret,
and an explicit post-install control that the pipeline's job and secret are
still there — because the failure that would matter most here is silently
taking the site's freshness ping down while fixing the archive's.

Secrets are read from the environment and never printed. The PAT is passed to
Postgres inside a vault.create_secret() call and is redacted from every echo.
"""

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

JOB = "ten232-kibl-sweep-ping"
SECRET_NAME = "gh_kibl_dispatch_pat"          # ours; NOT ten141's gh_workflow_pat
FOREIGN_JOB = "ten141-pipeline-ping"          # must survive everything we do
FOREIGN_SECRET = "gh_workflow_pat"            # ditto
REPO = "Michaeldk1996/SAAS"
WF = "ten232-kibl-archive.yml"
SCHEDULE = "*/5 * * * *"
# Architecture program stage 1 (2026-11-01): a breaker never unschedules a job permanently — it backs the pinger off to
# this cadence and alerts; the next green run puts it back on SCHEDULE (and says so).
BACKOFF = "*/30 * * * *"
MGMT = "https://api.supabase.com"


def die(msg):
    print(f"::error::{msg}")
    sys.exit(1)


def sql_lit(s):
    return "'" + s.replace("'", "''") + "'"


def project_ref(url):
    m = re.search(r"https?://([a-z0-9]+)\.supabase\.co", url)
    if not m:
        die("could not parse the project ref from SUPABASE_URL")
    return m.group(1)


# card-job-lock: the breaker's unschedule died on 27 Oct 19:02Z with "HTTP 544
# Connection terminated due to connection timeout" — the Management API could
# not get a connection while the schema apply was still holding the database.
# A gateway or connection failure says nothing about the SQL, so it is retried.
RETRY_HTTP = (500, 502, 503, 504, 520, 522, 524, 544)
BACKOFF_S = (10, 30, 60)


def run_sql(ref, token, query, what, soft=False, attempts=1, sleep=time.sleep):
    """soft=True: a failure is reported and returns None instead of exiting.

    Used only for the diagnostic reads (pg_cron keeps run history in a table
    whose presence depends on the extension version). A diagnostic that cannot
    run must not fail an install that succeeded — but it must say so out loud
    rather than print an empty section that reads like "nothing wrong".

    attempts>1 retries a gateway / connection failure (RETRY_HTTP, or no
    response at all); an SQL error is answered at once.
    """
    req = urllib.request.Request(
        f"{MGMT}/v1/projects/{ref}/database/query",
        data=json.dumps({"query": query}).encode(),
        headers={"Authorization": f"Bearer {token}",
                 "Content-Type": "application/json",
                 "User-Agent": "ten232-kibl-sweep-cron/1.0"},
        method="POST",
    )
    for i in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read().decode() or "[]")
        except urllib.error.HTTPError as e:
            msg = f"{what}: HTTP {e.code} {e.read().decode()[:400]}"
            retry = e.code in RETRY_HTTP
        except Exception as e:                                # noqa: BLE001
            msg = f"{what}: {e}"
            retry = True
        if retry and i < attempts:
            wait = BACKOFF_S[min(i - 1, len(BACKOFF_S) - 1)]
            print(f"{msg} — attempt {i}/{attempts}, retrying in {wait}s")
            sleep(wait)
            continue
        if soft:
            print(f"::warning::{msg}")
            return None
        die(msg)


def trip_breaker(ref, token, sleep=time.sleep):
    """Back the pinger off to BACKOFF and prove it. Returns the line to print and alert.

    Never an unschedule (architecture program stage 1, 2026-11-01): an unscheduled pinger left the card state on GitHub's
    throttled schedule for days with no alert (27 Sep, 5 Oct, 30 Oct). Alters by jobid from cron.job, by its own name
    only, and reads the schedule back: an absent job is said out loud (the data alarms' cron_jobs row alerts on it too).
    """
    run_sql(ref, token, f"""
      select j.jobname, cron.alter_job(j.jobid, schedule := {sql_lit(BACKOFF)}) is null as altered
        from cron.job j where j.jobname = {sql_lit(JOB)};
    """, "breaker backoff", attempts=4, sleep=sleep)
    back = run_sql(ref, token, f"""
      select schedule, active from cron.job where jobname = {sql_lit(JOB)};
    """, "breaker read-back", attempts=4, sleep=sleep)
    if not back:
        return (f"circuit breaker: `{JOB}` is not in cron.job (unscheduled earlier) — nothing to back off. "
                f"Reinstall with ten232-kibl-sweep-cron.yml action=install.")
    if back[0].get("schedule") != BACKOFF:
        die(f"breaker: `{JOB}` read back schedule {back[0].get('schedule')!r}, not the backoff {BACKOFF!r}")
    return (f"circuit breaker TRIPPED — `{JOB}` backed off to `{BACKOFF}` after {BREAKER_N} consecutive failing "
            f"runs (read back). It returns to `{SCHEDULE}` after the next green run.")


def restore_cadence(ref, token, sleep=time.sleep):
    """After a green run: a backed-off pinger goes back to SCHEDULE. Returns the line to alert, or None (nothing to do)."""
    back = run_sql(ref, token, f"""
      select schedule from cron.job where jobname = {sql_lit(JOB)};
    """, "cadence read", attempts=4, sleep=sleep)
    if not back or back[0].get("schedule") == SCHEDULE:
        return None
    run_sql(ref, token, f"""
      select cron.alter_job(j.jobid, schedule := {sql_lit(SCHEDULE)}) is null as altered
        from cron.job j where j.jobname = {sql_lit(JOB)};
    """, "cadence restore", attempts=4, sleep=sleep)
    again = run_sql(ref, token, f"""
      select schedule from cron.job where jobname = {sql_lit(JOB)};
    """, "cadence read-back", attempts=4, sleep=sleep)
    if not again or again[0].get("schedule") != SCHEDULE:
        die(f"restore: `{JOB}` read back {again!r}, not {SCHEDULE!r}")
    return f"RECOVERED — `{JOB}` back on `{SCHEDULE}` after a green archive run (was backed off to `{back[0].get('schedule')}`)."


def telegram(text):
    # owner 2026-12-15 (alert cut-down): ALERT_TO_DIGEST=1 keeps the line in the run log instead of sending it
    if os.environ.get("ALERT_TO_DIGEST") == "1":
        print("::warning title=Info only (no message)::" + text.replace("Stennisfy: ", "", 1).replace("%", "%25").replace("\n", " · ")[:900])
        return True
    """One message to the pipeline-alerts chat. A send that fails is an ::error:: — never silent."""
    tok = (os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()
    chat = (os.environ.get("TELEGRAM_CHAT_ID") or "").strip()
    if not tok or not chat:
        print("::error::breaker alert NOT sent: TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID missing")
        return False
    req = urllib.request.Request(f"https://api.telegram.org/bot{tok}/sendMessage", method="POST",
                                 data=json.dumps({"chat_id": chat, "text": text}).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            ok = 200 <= r.status < 300
    except Exception as e:                      # noqa: BLE001 — reported
        print(f"::error::breaker alert NOT sent: {type(e).__name__}")
        return False
    print("breaker alert sent" if ok else "::error::breaker alert NOT sent (non-2xx)")
    return ok


def rest_get(url, key, path):
    req = urllib.request.Request(
        url.rstrip("/") + path,
        headers={"apikey": key, "Authorization": f"Bearer {key}",
                 "User-Agent": "ten232-kibl-sweep-cron/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "[]"), None
    except Exception as e:                                    # noqa: BLE001
        return None, str(e)


def sweep_gap(url, key):
    """Minutes since the last sweep actually recorded a window — the gap alert.

    Reads the sweeps table rather than the GitHub run list on purpose: a run
    that started, skipped on the cadence gate and exited green is not a capture,
    and a green run list is exactly how a dead archive would look healthy.
    """
    if not url or not key:
        return None
    rows, err = rest_get(
        url, key,
        "/rest/v1/kibl_sweeps?select=started_at,sweep_id&order=started_at.desc&limit=1")
    if err or not rows:
        return None
    import datetime as dt
    try:
        ts = dt.datetime.fromisoformat(str(rows[0]["started_at"]).replace("Z", "+00:00"))
    except Exception:                                         # noqa: BLE001
        return None
    now = dt.datetime.now(dt.timezone.utc)
    return (now - ts).total_seconds() / 60.0, rows[0].get("sweep_id")


BREAKER_N = 3


def recent_conclusions(token, limit=30):
    """The last completed archive runs, newest first, as (id, conclusion).

    Only COMPLETED runs count. An in-progress run has conclusion null, and
    treating null as a failure would trip the breaker on the run that is asking
    the question — itself.
    """
    req = urllib.request.Request(
        f"https://api.github.com/repos/{REPO}/actions/workflows/{WF}"
        f"/runs?per_page={limit}&status=completed",
        headers={"Authorization": f"Bearer {token}",
                 "Accept": "application/vnd.github+json",
                 "User-Agent": "ten232-breaker/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        runs = json.loads(r.read().decode()).get("workflow_runs", [])
    return [(x["id"], x["conclusion"], x["created_at"]) for x in runs]


def run_started(token, run_id):
    """Did this run start any work? True / False, or None when unreadable.

    Pinger task (founder 2026-10-29): a run GitHub cancelled while it was still
    queued — the concurrency group keeps one pending run and cancels the older
    one, routine on a 5-minute pinger with ~10-minute runs — never ran. It is
    not one of the "3 consecutive non-zero runs". A run counts as started when
    any job has a step that started. (run_started_at is no evidence: GitHub
    stamps it on runs cancelled while queued too.)
    """
    req = urllib.request.Request(
        f"https://api.github.com/repos/{REPO}/actions/runs/{run_id}/jobs?per_page=20",
        headers={"Authorization": f"Bearer {token}",
                 "Accept": "application/vnd.github+json",
                 "User-Agent": "ten232-breaker/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            jobs = json.loads(r.read().decode()).get("jobs", [])
    except Exception:                                         # noqa: BLE001
        return None
    return any(st.get("started_at") for j in jobs for st in (j.get("steps") or []))


def breaker_should_trip():
    gh = (os.environ.get("GITHUB_TOKEN") or "").strip()
    if not gh:
        return False, "breaker: no GITHUB_TOKEN — cannot read the run list, not tripping"
    try:
        runs = recent_conclusions(gh)
    except Exception as e:                                    # noqa: BLE001
        # Fails SAFE, in the direction that keeps capturing: an unreadable run
        # list is not evidence of three failures.
        return False, f"breaker: could not read the run list ({e}); not tripping"
    # The run asking the question is still in progress, so it is not in the
    # completed list — but this step only executes on failure(), so it IS a
    # failure and it counts as one of the three. Without this the breaker would
    # need a FOURTH failing run to trip, which is not the rule as written.
    me = (os.environ.get("GITHUB_RUN_ID") or "").strip()
    runs = [r for r in runs if str(r[0]) != me]
    # Only runs that ran are judged: a cancelled run is checked for whether it
    # started; one cancelled while queued (or unreadable) is passed over, and
    # said so. "skipped" never ran either.
    judged, passed = [], []
    for r in runs:
        if r[1] == "skipped":
            passed.append(f"  - skipped {r[2]} (run {r[0]}): never ran, not judged")
            continue
        if r[1] == "cancelled":
            st = run_started(gh, r[0])
            if st is not True:
                why = "cancelled while queued" if st is False else "cancelled, jobs unreadable"
                passed.append(f"  - {why} {r[2]} (run {r[0]}): not judged")
                continue
        judged.append(r)
        if len(judged) >= BREAKER_N - 1:
            break
    runs = judged
    window = [("this run", "failure", "in progress")] + runs[:BREAKER_N - 1]
    if len(window) < BREAKER_N:
        return False, (f"breaker: only {len(window)} runs to judge "
                       f"(need {BREAKER_N}); not tripping"
                       + "".join("\n" + x for x in passed))
    lines = "\n".join([f"  - {c} {t} (run {i})" for i, c, t in window] + passed)
    bad = [c for _, c, _ in window if c != "success"]
    return (len(bad) == BREAKER_N,
            f"breaker: last {BREAKER_N} runs —\n{lines}")


def main():
    url = (os.environ.get("SUPABASE_URL") or "").strip()
    token = (os.environ.get("SUPABASE_ACCESS_TOKEN") or "").strip()
    # Trailing-newline trim on every secret read: the BetsAPI token failed on
    # exactly that, and a PAT with a newline dispatches nothing and says 401.
    pat = (os.environ.get("WORKFLOW_PAT") or "").strip()
    srk = (os.environ.get("SUPABASE_SECRET_KEY") or "").strip()
    action = (os.environ.get("ACTION") or "status").strip()
    if not url or not token:
        die("SUPABASE_URL / SUPABASE_ACCESS_TOKEN missing")
    ref = project_ref(url)
    print(f"project ref `{ref}`, action `{action}`, job `{JOB}`\n")

    body = json.dumps({"ref": "main",
                       "inputs": {"mode": "sweep", "cadence_gate": "true"}})

    if action == "breaker":
        # Standing rule: a self-dispatching job stops itself after 3 consecutive
        # non-zero runs. A pinger fires from Supabase and cannot see a run
        # outcome, so the ARCHIVE reports its own failures here. Read from the
        # GitHub run list rather than from a counter we keep, because a counter
        # in a table only survives if the run that increments it got far enough
        # to write — which a hard failure is exactly what does not.
        tripped, why = breaker_should_trip()
        print(why)
        if not tripped:
            print("breaker: not tripped; the pinger stays scheduled.")
            return 0
        line = trip_breaker(ref, token)
        print("::error::" + line)
        telegram("Stennisfy: Kibl sweep pinger — " + line + " Card prices refresh every 30 min until then.")
        # Exit non-zero: a tripped breaker is an outage, and a green run here
        # would be the fail-open this repo has been bitten by before.
        sys.exit(1)

    if action == "restore":
        line = restore_cadence(ref, token)
        if line:
            print(line)
            telegram("Stennisfy: Kibl sweep pinger — " + line)
        else:
            print(f"restore: `{JOB}` already on `{SCHEDULE}` (or not installed) — nothing to do.")
        return 0

    if action == "install":
        if not pat:
            die("WORKFLOW_PAT is empty — cannot install the pinger")
        query = f"""
        create extension if not exists pg_cron;
        create extension if not exists pg_net;
        delete from vault.secrets where name = {sql_lit(SECRET_NAME)};
        select vault.create_secret({sql_lit(pat)}, {sql_lit(SECRET_NAME)},
                                   'TEN-232 Kibl sweep dispatch PAT');
        do $$ begin perform cron.unschedule({sql_lit(JOB)});
              exception when others then null; end $$;
        select cron.schedule(
          {sql_lit(JOB)},
          {sql_lit(SCHEDULE)},
          $job$
            select net.http_post(
              url := 'https://api.github.com/repos/{REPO}/actions/workflows/{WF}/dispatches',
              headers := jsonb_build_object(
                'Authorization', 'Bearer ' || (select decrypted_secret
                                                 from vault.decrypted_secrets
                                                where name = '{SECRET_NAME}'),
                'Accept', 'application/vnd.github+json',
                'User-Agent', 'supabase-pg-cron-ten232',
                'Content-Type', 'application/json'),
              body := '{body}'::jsonb
            );
          $job$
        );
        """
        run_sql(ref, token, query, "install")
        print("installed.")

    elif action == "uninstall":
        run_sql(ref, token, f"""
        do $$ begin perform cron.unschedule({sql_lit(JOB)});
              exception when others then null; end $$;
        delete from vault.secrets where name = {sql_lit(SECRET_NAME)};
        """, "uninstall")
        print("uninstalled.")

    elif action != "status":
        die(f"unknown action {action!r}")

    # ---- the same read-back for every action, so install and uninstall both
    # ---- have to show their work rather than assert it.
    jobs = run_sql(ref, token, f"""
      select jobname, schedule, active from cron.job
       where jobname in ({sql_lit(JOB)}, {sql_lit(FOREIGN_JOB)}) order by jobname;
    """, "job read-back")
    print("## pg_cron jobs")
    for j in jobs:
        print(f"- `{j['jobname']}` `{j['schedule']}` active={j['active']}")
    names = {j["jobname"] for j in jobs}
    if action == "install" and JOB not in names:
        die("install reported success but the job is not in cron.job")
    if action == "uninstall" and JOB in names:
        die("uninstall reported success but the job is still in cron.job")

    # The DO-NOT-TOUCH control. Asserted after every action, including
    # uninstall, because collateral damage to the pipeline's ping would be
    # invisible here and would show up hours later as a stale site.
    sec = run_sql(ref, token, f"""
      select name from vault.secrets
       where name in ({sql_lit(SECRET_NAME)}, {sql_lit(FOREIGN_SECRET)}) order by name;
    """, "vault read-back")
    have = {s["name"] for s in sec}
    print(f"\nTEN-141 still intact: job={FOREIGN_JOB in names}, "
          f"secret={FOREIGN_SECRET in have}")
    if FOREIGN_JOB not in names or FOREIGN_SECRET not in have:
        die("TEN-141's pipeline ping or its secret is missing — collateral damage")

    # Delivery evidence: what the job's own HTTP posts came back with. 204 is a
    # GitHub dispatch accepted; anything else is a pinger that looks scheduled
    # and delivers nothing.
    runs = run_sql(ref, token, f"""
      select status, return_message, start_time
        from cron.job_run_details d
        join cron.job j on j.jobid = d.jobid
       where j.jobname = {sql_lit(JOB)}
       order by start_time desc limit 5;
    """, "job run details", soft=True)
    print("\n## last pinger firings")
    if runs is None:
        print("- — (cron.job_run_details unreadable; see the warning above)")
        runs = []
    elif not runs:
        print("- none yet (the job fires on the next 5-minute boundary)")
    for r in runs:
        print(f"- {r['start_time']} {r['status']} {str(r.get('return_message') or '')[:80]}")

    resp = run_sql(ref, token, """
      select status_code, left(coalesce(content,''), 120) as body, error_msg, created
        from net._http_response order by created desc limit 5;
    """, "http responses")
    print("\n## last pg_net responses (all jobs on this project)")
    for r in resp:
        print(f"- {r['created']} status={r['status_code']} "
              f"err={str(r.get('error_msg') or '')[:60]} {str(r.get('body') or '')[:60]}")

    gap = sweep_gap(url, srk)
    print("\n## archive freshness")
    if gap is None:
        print("- minutes since the last recorded sweep: — (sweeps table unreadable here)")
    else:
        mins, sid = gap
        print(f"- last recorded sweep `{sid}`, {mins:.0f} min ago")
        if mins > 60:
            print(f"::warning::the Kibl archive has not captured a window in {mins:.0f} min")
    return 0


if __name__ == "__main__":
    sys.exit(main())
