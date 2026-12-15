-- Data alarms (architecture program stage 1, 2026-11-01). One pg_cron watch, every 5 min, outside GitHub.
--
-- Each alarm row sends ONE Telegram per streak (when it goes bad) and ONE recovery line (when it is good again),
-- to the pipeline-alerts chat. A message counts as delivered only on a 2xx from api.telegram.org; an unconfirmed
-- alert or recovery is sent again on the next tick (pg_net can lose a message to a TLS timeout, measured on TEN-280).
--
-- Rows (thresholds in data_alarms.config, set by the program brief, 1 Nov 2026):
--   data_age      the live build-info.json data.builtAt is more than 60 min old when read
--   card_state    card prices (the newer of card_state_doc and odds-card-state.json) more than 15 min old, 2 ticks in a row
--   live_poller   live_snapshot has not been written for 10 min while an ATP singles card is scheduled today
--                 (Europe/Berlin day, an unfinished card on the live matches.json)
--   kibl_stream   the kibl-stream worker heartbeat (kibl_now_price, card_key '__stream__') is silent for 10 min
--   close_cover   once a day: fewer than 90% of yesterday's Completed cards carry a REAL close (founder 2026-11-01:
--                 both sides, a verified start, each sighting within 300 s before it); lines for the approximate tier and
--                 the closes recovered by re-verification, never merged into the count
--                 (close-coverage.json, built by tools/close-coverage.mjs in the pipeline from the page's own
--                 _mcCardCloseOf); the daily message gives "X of Y" and every dash's reason
--   cron_jobs     a job in data_alarms.expected_jobs is missing from cron.job or inactive (a breaker unscheduled it)
-- A source that cannot be read twice in a row is itself a bad state ("cannot read ..."), never a silent ok.
-- Owner 2026-12-15 (alert cut-down): the data_age ALARM is the ONE "site is old" message and says WHY on a second line,
-- from the newest pipeline.yml runs read off GitHub every tick (source gh_pipeline, data_alarms.pipeline_reason): failing,
-- cancelled, stuck in the queue, not started, or the pipeline works and the publish does not. Close coverage is no
-- longer sent: its daily line is kept here (delivery 'digest') and the 07:00 daily digest prints it.
-- URGENT EMAIL: once a data_age streak is 60 min old (the data is then more than 2 h old) the watch dispatches
-- .github/workflows/urgent-email.yml ONCE per streak (kind 'urgent'; a dispatch not answered 2xx is tried again next tick).
--
-- Manufactured stale states (rule: every alarm row proven to fire): data_alarms.force holds a fake observation for
-- one row until a time; while it is set the row judges the fake value and its messages start "[TEST] ".
-- Own Vault names (data_alarms_telegram_*); own advisory lock; idempotent; installs NOTHING scheduled.
create schema if not exists data_alarms;
revoke all on schema data_alarms from public, anon, authenticated;

create table if not exists data_alarms.config (
    name        text primary key,
    threshold   interval,           -- age limit (null for the rows judged by a count)
    min_pct     numeric,            -- close_cover only
    enabled     boolean not null default true,
    what        text not null
);
alter table data_alarms.config add column if not exists confirm_ticks integer not null default 1;   -- bad this many ticks in a row before the alert
alter table data_alarms.config add column if not exists recover_below interval;                     -- once bad, good again only below this (null = threshold)
insert into data_alarms.config (name, threshold, min_pct, what) values
  ('data_age',    interval '60 minutes', null, 'published site data (build-info.json data.builtAt)'),
  ('card_state',  interval '15 minutes', null, 'card prices (the newer of card_state_doc and odds-card-state.json)'),
  ('live_poller', interval '10 minutes', null, 'live poller (live_snapshot.updated_at) while ATP singles are scheduled'),
  ('kibl_stream', interval '10 minutes', null, 'kibl-stream worker heartbeat'),
  ('close_cover', null,                  90,   'yesterday''s Completed cards with a card-book close'),
  ('cron_jobs',   null,                  null, 'scheduled database jobs present and active')
on conflict (name) do nothing;
-- Before stage 3 card prices reached the site 40–60 min after they were built (GitHub runners + the data publish), so
-- the age sat near the 60-min line on a healthy day: 2 bad ticks in a row before the alert, and good again only below
-- 45 min (it flapped ALARM / RECOVERED five times on 1 Nov). Kept for an install that predates the next statement.
update data_alarms.config set confirm_ticks = 2, recover_below = interval '45 minutes'
 where name = 'card_state' and confirm_ticks = 1 and recover_below is null;
-- Stage 3 (2026-11-03): the always-on card worker writes card_state_doc every 12–14 min (measured), so the limit drops
-- to 15 min. Two ticks in a row stay: one slow cycle (age 15–19 min on a single tick) is not an alarm; no new doc for
-- 20 min is. Once alerted it is good again below 12 min (a fresh doc), so it cannot flap on a 14-min-old one.
update data_alarms.config set threshold = interval '15 minutes', recover_below = interval '12 minutes'
 where name = 'card_state' and recover_below = interval '45 minutes';
update data_alarms.config set what = 'card prices (the newer of card_state_doc and odds-card-state.json)'
 where name = 'card_state' and what like 'card prices file%';

create table if not exists data_alarms.sources (
    name  text primary key,
    url   text not null
);
insert into data_alarms.sources (name, url) values
  ('build_info', 'https://app.stennisfy.com/build-info.json'),
  ('card_state', 'https://app.stennisfy.com/odds-card-state.json'),
  ('matches',    'https://app.stennisfy.com/matches.json'),
  ('coverage',   'https://app.stennisfy.com/close-coverage.json'),
  ('gh_pipeline', 'https://api.github.com/repos/Michaeldk1996/SAAS/actions/workflows/pipeline.yml/runs?branch=main&per_page=8')
on conflict (name) do nothing;
-- domain move (2026-11-24): rows installed with the old Pages address move to the new one; any other value stays.
update data_alarms.sources set url = replace(url, 'https://michaeldk1996.github.io/SAAS', 'https://app.stennisfy.com')
 where url like 'https://michaeldk1996.github.io/SAAS/%';

create table if not exists data_alarms.expected_jobs (jobname text primary key);
insert into data_alarms.expected_jobs (jobname) values
  ('live-poller-10s'), ('ten141-pipeline-ping'), ('ten280-bet105-drop-bot'), ('ten287-recorder'),
  ('ten287-recorder-sweep'), ('ten287-superbet-drop-bot'), ('ten294_drops_watchdog'), ('ten347_publish_watch'),
  ('drops-scope-recheck'), ('ten270-oddspapi-postmatch-ping'), ('ten270-oddspapi-postmatch-check'),
  ('ten216-collector-watchdog'), ('ten232-kibl-sweep-ping')
on conflict (jobname) do nothing;

-- one row per GET; only the fields the rows need are kept (the response itself is deleted once read)
create table if not exists data_alarms.fetches (
    id           bigint primary key,           -- the pg_net request id
    source       text not null,
    fired_at     timestamptz not null default now(),
    processed_at timestamptz,
    status_code  integer,
    ok           boolean,                      -- read and parsed
    stamp        timestamptz,                  -- build_info: data.builtAt · card_state: generatedAt · coverage: generatedAt
    n            integer,                      -- matches: unfinished cards dated today (Berlin)
    body         jsonb,                        -- coverage only: the small report itself
    error        text
);
create index if not exists data_alarms_fetches_src_idx on data_alarms.fetches (source, fired_at desc);

create table if not exists data_alarms.state (
    name         text primary key,
    bad          boolean not null default false,  -- the streak is open (an alert was decided)
    since        timestamptz,
    detail       text,
    owe          text,                            -- 'alert' | 'recovery' not yet confirmed delivered
    owe_text     text,
    checked_at   timestamptz,
    last_detail  text,
    test         boolean not null default false   -- the open streak was manufactured (data_alarms.force)
);
alter table data_alarms.state add column if not exists test boolean not null default false;
alter table data_alarms.state add column if not exists strikes integer not null default 0;   -- bad ticks in a row, not yet alerted

create table if not exists data_alarms.force (
    name   text primary key,
    until  timestamptz not null,
    fake   jsonb not null                       -- {"age_min": n} · {"n": n} · {"x": .., "y": .., "day": ..} · {"missing": [..]}
);

create table if not exists data_alarms.messages (
    id             bigserial primary key,
    alarm          text not null,
    kind           text not null,               -- alert | recovery | daily | selftest
    text           text not null,
    net_request_id bigint,
    delivery       text not null default 'queued', -- queued | sent | failed: ...
    created_at     timestamptz not null default now()
);

create table if not exists data_alarms.heartbeat (
    id boolean primary key default true check (id),
    last_tick timestamptz
);
insert into data_alarms.heartbeat (id) values (true) on conflict (id) do nothing;

create or replace function data_alarms.try_jsonb(p text) returns jsonb
language plpgsql immutable as $$
begin
  if p is null or left(ltrim(p), 1) not in ('{', '[') then return null; end if;
  return p::jsonb;
exception when others then
  return null;
end $$;

create or replace function data_alarms.try_ts(p text) returns timestamptz
language plpgsql immutable as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}T' then return null; end if;
  return p::timestamptz;
exception when others then
  return null;
end $$;

create or replace function data_alarms.utc(t timestamptz) returns text
language sql immutable as $$ select to_char(t at time zone 'UTC', 'DD Mon HH24:MI') || 'Z' $$;

create or replace function data_alarms.mins(i interval) returns integer
language sql immutable as $$ select greatest(0, floor(extract(epoch from i) / 60))::int $$;   -- a clock a few seconds ahead never reads -1

create or replace function data_alarms.skey(p_name text) returns text
language sql stable as $$ select decrypted_secret from vault.decrypted_secrets where name = p_name limit 1 $$;

create or replace function data_alarms.send(p_alarm text, p_kind text, p_text text) returns bigint
language plpgsql as $$
declare tok text := data_alarms.skey('data_alarms_telegram_bot_token');
        chat text := data_alarms.skey('data_alarms_telegram_chat_id');
        rid bigint;
begin
  if tok is null or chat is null then
    insert into data_alarms.messages (alarm, kind, text, delivery) values (p_alarm, p_kind, p_text, 'failed: no vault secret');
    return null;
  end if;
  select net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage',
                       body := jsonb_build_object('chat_id', chat, 'text', left(p_text, 4000), 'disable_web_page_preview', true),
                       headers := '{"Content-Type": "application/json"}'::jsonb,
                       timeout_milliseconds := 10000) into rid;
  insert into data_alarms.messages (alarm, kind, text, net_request_id) values (p_alarm, p_kind, p_text, rid);
  return rid;
end $$;

-- a message kept for the 07:00 daily digest, never sent (owner 2026-12-15)
create or replace function data_alarms.keep(p_alarm text, p_kind text, p_text text) returns void
language sql as $$ insert into data_alarms.messages (alarm, kind, text, delivery) values (p_alarm, p_kind, p_text, 'digest') $$;

-- the urgent email: dispatch urgent-email.yml on main with the dispatch PAT (Vault gh_postmatch_dispatch_pat)
create or replace function data_alarms.urgent(p_alarm text, p_subject text, p_text text) returns bigint
language plpgsql as $$
declare pat text := btrim(data_alarms.skey('gh_postmatch_dispatch_pat')); rid bigint;
begin
  if pat is null or pat = '' then
    insert into data_alarms.messages (alarm, kind, text, delivery) values (p_alarm, 'urgent', p_subject, 'failed: no vault secret');
    return null;
  end if;
  select net.http_post(url := 'https://api.github.com/repos/Michaeldk1996/SAAS/actions/workflows/urgent-email.yml/dispatches',
                       body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('subject', left(p_subject, 200), 'text', left(p_text, 3000))),
                       headers := jsonb_build_object('Authorization', 'Bearer ' || pat, 'Accept', 'application/vnd.github+json',
                                                     'User-Agent', 'stennisfy-data-alarms', 'Content-Type', 'application/json'),
                       timeout_milliseconds := 10000) into rid;
  insert into data_alarms.messages (alarm, kind, text, net_request_id) values (p_alarm, 'urgent', p_subject, rid);
  return rid;
end $$;

-- the newest processed fetch of a source, and whether the last two both failed
create or replace function data_alarms.last_fetch(p_source text, out f data_alarms.fetches, out unread boolean)
language plpgsql stable as $$
declare n_bad integer;
begin
  select * into f from data_alarms.fetches where source = p_source and processed_at is not null and ok
   order by fired_at desc limit 1;
  select count(*) filter (where not ok) into n_bad
    from (select ok from data_alarms.fetches where source = p_source and processed_at is not null
           order by fired_at desc limit 2) x;
  unread := n_bad >= 2;
end $$;

-- WHY the site data is old, from the newest pipeline.yml runs on main (gh_pipeline, newest first). One line.
create or replace function data_alarms.pipeline_reason(p_now timestamptz) returns text
language plpgsql as $$
declare lf record; runs jsonb; r jsonb; done jsonb := '[]'::jsonb; n int := 0; first_c text; newest_start timestamptz;
begin
  select * into lf from data_alarms.last_fetch('gh_pipeline');
  if (lf.f).id is null or lf.unread then return 'Why: unknown (the pipeline runs on GitHub could not be read)'; end if;
  runs := coalesce((lf.f).body, '[]'::jsonb);
  if jsonb_typeof(runs) <> 'array' or jsonb_array_length(runs) = 0 then return 'Why: unknown (GitHub lists no pipeline run)'; end if;
  select max(data_alarms.try_ts(x->>'t')) into newest_start from jsonb_array_elements(runs) x;
  for r in select x from jsonb_array_elements(runs) x loop
    if r->>'s' in ('queued', 'waiting', 'pending', 'requested') and data_alarms.try_ts(r->>'t') < p_now - interval '60 minutes' then
      return format('Why: a pipeline run has been stuck in the queue since %s · %s', data_alarms.utc(data_alarms.try_ts(r->>'t')), r->>'u');
    end if;
    if r->>'s' = 'completed' and coalesce(r->>'c', '') not in ('skipped', 'neutral') then done := done || jsonb_build_array(r); end if;
  end loop;
  if newest_start is null or newest_start < p_now - interval '45 minutes' then
    return format('Why: GitHub has not started a pipeline run since %s', coalesce(data_alarms.utc(newest_start), 'the runs it lists'));
  end if;
  if jsonb_array_length(done) = 0 then return 'Why: no pipeline run has finished yet (runs are in progress)'; end if;
  first_c := done->0->>'c';
  for r in select x from jsonb_array_elements(done) x loop
    exit when (r->>'c' = 'cancelled') <> (first_c = 'cancelled') or (r->>'c' = 'success') <> (first_c = 'success');
    n := n + 1;
  end loop;
  if first_c = 'success' then
    return format('Why: the pipeline works (last success %s) but the data is not reaching the site: the publish step', data_alarms.utc(data_alarms.try_ts(done->0->>'t')));
  elsif first_c = 'cancelled' then
    return format('Why: the pipeline runs are being CANCELLED (last %s in a row) · %s', n, done->0->>'u');
  end if;
  return format('Why: the data pipeline is FAILING (last %s run(s) failed) · %s', n, done->0->>'u');
end $$;

-- THE RULES. Each returns (bad, detail); null bad = nothing to judge yet. Pure in the forced value.
create or replace function data_alarms.judge(p_name text, p_now timestamptz, out bad boolean, out detail text, out forced boolean)
language plpgsql as $$
declare cfg data_alarms.config; fz data_alarms.force; lf record; age interval; ts timestamptz; n integer; v text;
        x integer; y integer; day text; missing text[]; lim interval;
begin
  select * into cfg from data_alarms.config where name = p_name;
  -- an open streak recovers only below recover_below (hysteresis); otherwise the threshold
  lim := case when coalesce((select st0.bad from data_alarms.state st0 where st0.name = p_name), false)
              then coalesce(cfg.recover_below, cfg.threshold) else cfg.threshold end;
  select * into fz from data_alarms.force where name = p_name and until > p_now;
  forced := fz.name is not null;
  if p_name in ('data_age', 'card_state') then
    if forced then age := make_interval(mins => (fz.fake->>'age_min')::int);
    else
      select * into lf from data_alarms.last_fetch(case p_name when 'data_age' then 'build_info' else 'card_state' end);
      -- stage 3 (2026-11-03): the page shows the NEWER of public.card_state_doc (the always-on worker) and the file
      if p_name = 'card_state' and to_regclass('public.card_state_doc') is not null then
        execute 'select generated_at from public.card_state_doc where id = 1' into ts;
      end if;
      if ts is not null and (lf.unread or (lf.f).id is null or ts > (lf.f).stamp) then
        age := p_now - ts;
      else
        if lf.unread then bad := true; detail := format('%s cannot be read (two checks in a row)', cfg.what); return; end if;
        if (lf.f).id is null then return; end if;
        age := (lf.f).fired_at - (lf.f).stamp;
      end if;
    end if;
    bad := age > lim;
    detail := format('%s: %s min old (alarm above %s)', cfg.what, data_alarms.mins(age), data_alarms.mins(cfg.threshold));
  elsif p_name = 'live_poller' then
    if forced then age := make_interval(mins => (fz.fake->>'age_min')::int); n := coalesce((fz.fake->>'n')::int, 1);
    else
      select max(updated_at) into ts from public.live_snapshot;
      age := p_now - ts;
      select * into lf from data_alarms.last_fetch('matches');
      n := (lf.f).n;
      if n is null and lf.unread then bad := true; detail := 'matches.json cannot be read (two checks in a row): cannot tell whether ATP singles are scheduled'; return; end if;
    end if;
    if age is null then bad := true; detail := 'live_snapshot holds no row'; return; end if;
    if coalesce(n, 0) = 0 then
      bad := false; detail := format('live poller last wrote %s min ago; no unfinished ATP singles card dated today', data_alarms.mins(age));
      return;
    end if;
    bad := age > lim;
    detail := format('live poller last wrote %s min ago (alarm above %s; %s unfinished ATP singles card(s) today)',
                     data_alarms.mins(age), data_alarms.mins(cfg.threshold), n);
  elsif p_name = 'kibl_stream' then
    if forced then age := make_interval(mins => (fz.fake->>'age_min')::int);
    else
      select max(written_at) into ts from public.kibl_now_price where card_key = '__stream__';
      age := p_now - ts;
    end if;
    if age is null then bad := true; detail := 'kibl-stream has never written a heartbeat'; return; end if;
    bad := age > lim;
    detail := format('kibl-stream heartbeat %s min old (alarm above %s)', data_alarms.mins(age), data_alarms.mins(cfg.threshold));
  elsif p_name = 'cron_jobs' then
    if forced then missing := array(select jsonb_array_elements_text(fz.fake->'missing'));
    else
      missing := array(select e.jobname from data_alarms.expected_jobs e
                        where not exists (select 1 from cron.job j where j.jobname = e.jobname and j.active)
                        order by 1);
    end if;
    bad := coalesce(array_length(missing, 1), 0) > 0;
    detail := case when bad then 'not scheduled or inactive: ' || array_to_string(missing, ', ')
                   else (select count(*) from data_alarms.expected_jobs) || ' expected jobs scheduled and active' end;
  else
    bad := null; detail := 'judged by the daily coverage report';
  end if;
end $$;

-- close coverage: once a day, from the newest readable close-coverage.json for yesterday (Europe/Berlin)
create or replace function data_alarms.coverage(p_now timestamptz) returns text
language plpgsql as $$
declare cfg data_alarms.config; fz data_alarms.force; lf record; b jsonb; st data_alarms.state; yday text; x int; y int;
        pct numeric; is_bad boolean; head text; body text := ''; d jsonb; k int := 0; reasons text; pre text := '';
begin
  select * into cfg from data_alarms.config where name = 'close_cover';
  yday := to_char((p_now at time zone 'Europe/Berlin')::date - 1, 'YYYY-MM-DD');
  -- once a day, from 10:00 Berlin (the board's own clock: yesterday = the Berlin day before; the morning publish has run).
  -- A day already reported is not reported again. (Was UTC: at 23:00Z the Berlin date had turned, so the watch asked for
  -- a day the pipeline had not reported yet and sent "no report" — 1 Nov 23:00Z.)
  if extract(hour from p_now at time zone 'Europe/Berlin') < 10 then return 'before 10:00 Berlin'; end if;
  select * into fz from data_alarms.force where name = 'close_cover' and until > p_now;
  -- a [TEST] report never stands in for the real one, and the real one is sent once a day
  if fz.name is null and exists (select 1 from data_alarms.messages where alarm = 'close_cover' and kind = 'daily'
               and text like '%' || yday || '%' and text not like '%[TEST]%' and text not like '%: no report%'
               and delivery in ('sent', 'queued', 'digest')) then return 'reported'; end if;
  if fz.name is not null and exists (select 1 from data_alarms.messages where alarm = 'close_cover' and kind = 'daily'
               and text like '%[TEST]%' and created_at > now() - interval '30 minutes' and delivery in ('sent', 'queued', 'digest')) then return 'test reported'; end if;
  if fz.name is not null then b := fz.fake; pre := '[TEST] ';
  else
    select * into lf from data_alarms.last_fetch('coverage');
    b := (lf.f).body;
    if b is null or b->>'day' is distinct from yday then
      if extract(hour from p_now at time zone 'Europe/Berlin') < 14 then return 'waiting for ' || yday; end if;
      -- "no report" only once the file has actually been READ since 14:00 Berlin and was missing or for another day —
      -- never on a tick that has not read it yet (the first tick after an install, or a test's first tick, read nothing)
      if not exists (select 1 from data_alarms.fetches where source = 'coverage' and processed_at is not null
                       and fired_at >= (date_trunc('day', p_now at time zone 'Europe/Berlin') + interval '14 hours') at time zone 'Europe/Berlin') then
        return 'waiting for a read of close-coverage.json';
      end if;
      -- said once a day; a real report that turns up later still goes out
      if exists (select 1 from data_alarms.messages where alarm = 'close_cover' and kind = 'daily' and text like '%' || yday || ': no report%'
                   and delivery in ('sent', 'queued', 'digest')) then return 'no report already said for ' || yday; end if;
      b := jsonb_build_object('day', yday, 'unread', true);
    end if;
  end if;
  if b ? 'unread' then
    is_bad := true;
    head := format('%sClose coverage %s: no report (close-coverage.json for that day could not be read by 14:00 Berlin).', pre, yday);
  else
    x := (b->>'x')::int; y := (b->>'y')::int;
    pct := case when y > 0 then round(100.0 * x / y, 1) end;
    is_bad := y > 0 and pct < cfg.min_pct;
    head := format('%sClose coverage %s: %s of %s Completed cards carry a REAL close (%s%%; alarm below %s%%).',
                   pre, yday, x, y, coalesce(pct::text, '—'), cfg.min_pct)
            || format(E'\napproximate: %s', case when b->'approx' is null or jsonb_typeof(b->'approx') = 'null' then '— (tier not built yet)'
                                                 else (b->'approx'->>'x') || ' of ' || y end)
            || format(E'\nrecovered by re-verification: %s', coalesce(b->>'recovered', '—'))
            || case when b ? 'buckets' then E'\ndashes: ' || coalesce((select string_agg(key || ' ' || value, ' · ' order by value::int desc)
                                                                  from jsonb_each_text(b->'buckets')), 'none') else '' end
            || coalesce((select string_agg(format(E'\n%s: %s of %s real, %s recovered since its first report', e->>'day', e->>'x', e->>'y', coalesce(e->>'recovered', '—')), '')
                           from jsonb_array_elements(coalesce(b->'earlier', '[]'::jsonb)) e), '');
    for d in select * from jsonb_array_elements(coalesce(b->'dashes', '[]'::jsonb)) loop
      k := k + 1;
      exit when k > 40;
      body := body || E'\n· ' || coalesce(d->>'match', '?') || ' — ' || coalesce('[' || (d->>'bucket') || '] ', '') || coalesce(d->>'reason', 'no reason given');
    end loop;
    if k > 40 then body := body || format(E'\n… and %s more (close-coverage.json)', jsonb_array_length(b->'dashes') - 40); end if;
  end if;
  select * into st from data_alarms.state where name = 'close_cover';
  if fz.name is not null then        -- a manufactured report: the message only; the real streak is untouched
    perform data_alarms.keep('close_cover', 'daily', case when is_bad then 'ALARM — ' else '' end || head || body || E'\n' || data_alarms.utc(p_now) || ' (pg_cron)');
    return 'test reported ' || yday;
  end if;
  if is_bad and not coalesce(st.bad, false) then head := 'ALARM — ' || head;
  elsif not is_bad and coalesce(st.bad, false) then head := 'RECOVERED — ' || head; end if;
  insert into data_alarms.state (name, bad, since, detail, checked_at, last_detail)
       values ('close_cover', is_bad, case when is_bad then p_now end, head, p_now, head)
  on conflict (name) do update set bad = excluded.bad,
         since = case when excluded.bad and not data_alarms.state.bad then p_now when excluded.bad then data_alarms.state.since end,
         detail = excluded.detail, checked_at = p_now, last_detail = excluded.last_detail;
  perform data_alarms.keep('close_cover', 'daily', head || body || E'\n' || data_alarms.utc(p_now) || ' (pg_cron)');
  return 'reported ' || yday;
end $$;

-- the streak rule for one row: one alert when it goes bad, one recovery when it is good again; an owed message
-- (not yet confirmed delivered) is sent again until a 2xx is seen
create or replace function data_alarms.step(p_name text, p_now timestamptz) returns text
language plpgsql as $$
declare j record; st data_alarms.state; pre text; txt text;
begin
  select * into j from data_alarms.judge(p_name, p_now);
  insert into data_alarms.state (name) values (p_name) on conflict (name) do nothing;
  select * into st from data_alarms.state where name = p_name for update;
  update data_alarms.state set checked_at = p_now, last_detail = j.detail where name = p_name;
  if j.bad is null then return p_name || ': nothing to judge'; end if;
  pre := case when j.forced then '[TEST] ' else '' end;
  if not j.bad then
    update data_alarms.state set strikes = 0 where name = p_name;
  elsif not st.bad then
    update data_alarms.state set strikes = strikes + 1 where name = p_name;
    if st.strikes + 1 < coalesce((select confirm_ticks from data_alarms.config where name = p_name), 1) then
      return p_name || ': bad, not yet confirmed (' || (st.strikes + 1) || ' tick) ' || j.detail;
    end if;
  end if;
  if j.bad and not st.bad then
    txt := pre || 'ALARM — ' || j.detail
           || case when p_name = 'data_age' then E'\n' || data_alarms.pipeline_reason(p_now) else '' end
           || E'\n' || data_alarms.utc(p_now) || ' (pg_cron)';
    update data_alarms.state set bad = true, since = p_now, detail = j.detail, owe = 'alert', owe_text = txt, test = j.forced, strikes = 0 where name = p_name;
  elsif not j.bad and st.bad then
    txt := case when st.test or j.forced then '[TEST] ' else '' end || 'RECOVERED — ' || j.detail || format(' (bad since %s, %s min)', data_alarms.utc(st.since), data_alarms.mins(p_now - st.since))
           || E'\n' || data_alarms.utc(p_now) || ' (pg_cron)';
    update data_alarms.state set bad = false, since = null, detail = j.detail, owe = 'recovery', owe_text = txt, test = false where name = p_name;
  end if;
  select * into st from data_alarms.state where name = p_name;
  if st.owe is not null and not exists (select 1 from data_alarms.messages where alarm = p_name and delivery = 'queued') then
    perform data_alarms.send(p_name, st.owe, st.owe_text);
  end if;
  -- the urgent email (owner 2026-12-15): the data more than 2 h old = a data_age streak 60 min old; once per streak
  if p_name = 'data_age' and st.bad and not coalesce(st.test, false) and st.since <= p_now - interval '60 minutes'
     and not exists (select 1 from data_alarms.messages where alarm = 'data_age' and kind = 'urgent' and created_at >= st.since
                       and (delivery in ('sent', 'queued'))) then
    perform data_alarms.urgent('data_age', format('URGENT — Stennisfy site data is %s min old', data_alarms.mins(p_now - st.since) + 60),
      j.detail || E'\n' || data_alarms.pipeline_reason(p_now) || E'\n\nThe site has shown old data for over 2 hours. Telegram has the details.');
  end if;
  return p_name || ': ' || case when st.bad then 'BAD ' else 'ok ' end || j.detail;
end $$;

create or replace function data_alarms.tick() returns text
language plpgsql as $$
declare srcrow data_alarms.sources; rid bigint; acc text := ''; res text; nm text;
        today text := to_char((now() at time zone 'Europe/Berlin')::date, 'YYYY-MM-DD');
begin
  if not pg_try_advisory_xact_lock(20261101) then return 'locked'; end if;
  update data_alarms.heartbeat set last_tick = now();

  -- 1. ingest the previous tick's GETs, keep only what the rows need, then drop our responses
  update data_alarms.fetches f
     set processed_at = now(), status_code = r.status_code,
         ok = (r.status_code = 200 and data_alarms.try_jsonb(r.content) is not null),
         stamp = case f.source
                   when 'build_info' then data_alarms.try_ts(data_alarms.try_jsonb(r.content)->'data'->>'builtAt')
                   when 'card_state' then data_alarms.try_ts(data_alarms.try_jsonb(r.content)->>'generatedAt')
                   when 'coverage'   then data_alarms.try_ts(data_alarms.try_jsonb(r.content)->>'generatedAt') end,
         n = case when f.source = 'matches' and r.status_code = 200 then
               (select count(*) from jsonb_array_elements(case when jsonb_typeof(data_alarms.try_jsonb(r.content)) = 'array'
                                                               then data_alarms.try_jsonb(r.content) else '[]'::jsonb end) m
                 where m->>'date' = today and coalesce(m->>'finalScore', '') in ('', 'null')
                   and m->>'id' like 'upcoming-%') end,
         body = case when f.source = 'coverage' then data_alarms.try_jsonb(r.content)
                     when f.source = 'gh_pipeline' then (select coalesce(jsonb_agg(jsonb_build_object('s', x->>'status', 'c', x->>'conclusion',
                                                               't', x->>'created_at', 'u', x->>'html_url') order by x->>'created_at' desc), '[]'::jsonb)
                                                          from jsonb_array_elements(data_alarms.try_jsonb(r.content)->'workflow_runs') x) end,
         error = case when r.status_code is null then coalesce(r.error_msg, 'no response')
                      when r.status_code <> 200 then 'HTTP ' || r.status_code
                      when data_alarms.try_jsonb(r.content) is null then 'not valid JSON' end
    from net._http_response r
   where f.processed_at is null and r.id = f.id;
  -- a JSON that lacks the field the row needs is unreadable for that row
  update data_alarms.fetches set ok = false, error = coalesce(error, 'no timestamp field')
   where processed_at > now() - interval '1 minute' and ok and source in ('build_info', 'card_state') and stamp is null;
  update data_alarms.fetches set processed_at = now(), ok = false, error = 'no response'
   where processed_at is null and fired_at < now() - interval '4 minutes';
  -- (a role that may not delete pg_net's responses keeps them; pg_net expires them itself — never a failed tick)
  begin
    delete from net._http_response r using data_alarms.fetches f where r.id = f.id and f.processed_at is not null;
  exception when insufficient_privilege then null;
  end;
  -- message delivery: confirmed only on a 2xx; a confirmed alert / recovery clears what the row owes
  update data_alarms.messages m
     set delivery = case when r.status_code between 200 and 299 then 'sent'
                         else 'failed: ' || coalesce('HTTP ' || r.status_code, r.error_msg, 'no response') end
    from net._http_response r
   where m.delivery = 'queued' and r.id = m.net_request_id;
  update data_alarms.messages set delivery = 'failed: no response'
   where delivery = 'queued' and created_at < now() - interval '4 minutes';
  update data_alarms.state s set owe = null, owe_text = null
   where s.owe is not null and exists (select 1 from data_alarms.messages m
                                        where m.alarm = s.name and m.kind = s.owe and m.text = s.owe_text and m.delivery = 'sent');
  begin
    delete from net._http_response r using data_alarms.messages m where r.id = m.net_request_id and m.delivery <> 'queued';
  exception when insufficient_privilege then null;
  end;

  -- 2. judge every enabled row
  for nm in select name from data_alarms.config where enabled and name <> 'close_cover' order by name loop
    res := data_alarms.step(nm, now());
    acc := acc || res || E'\n';
  end loop;
  if (select enabled from data_alarms.config where name = 'close_cover') then
    acc := acc || 'close_cover: ' || data_alarms.coverage(now()) || E'\n';
  end if;

  -- 3. the next GETs (cache-busted)
  for srcrow in select * from data_alarms.sources loop
    select net.http_get(url := srcrow.url || case when srcrow.url like '%?%' then '&' else '?' end || 'cb=' || floor(extract(epoch from now()) * 1000)::bigint,
                        headers := case when srcrow.name = 'gh_pipeline' and data_alarms.skey('gh_postmatch_dispatch_pat') is not null
                                        then jsonb_build_object('Authorization', 'Bearer ' || btrim(data_alarms.skey('gh_postmatch_dispatch_pat')),
                                                                'Accept', 'application/vnd.github+json', 'User-Agent', 'stennisfy-data-alarms')
                                        else jsonb_build_object('Accept', 'application/vnd.github+json', 'User-Agent', 'stennisfy-data-alarms') end,
                        timeout_milliseconds := 60000) into rid;
    insert into data_alarms.fetches (id, source) values (rid, srcrow.name);
  end loop;
  delete from data_alarms.fetches where fired_at < now() - interval '3 days';
  delete from data_alarms.messages where created_at < now() - interval '60 days';
  delete from data_alarms.force where until < now() - interval '1 day';
  return acc;
end $$;

revoke all on all functions in schema data_alarms from public, anon, authenticated;
revoke all on all tables in schema data_alarms from public, anon, authenticated;
