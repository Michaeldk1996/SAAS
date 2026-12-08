-- Member sync trigger (owner 2026-12-09: "yes fix it") — rules: .claude/rules/sharp-drops.md "Member sync trigger".
-- GitHub's `schedule:` on sharp-drops.yml ('*/10') fired about every 12 hours (2026-12-07/08), so a member's
-- /start SFY-… waited hours for "Linked.". pg_cron is minute-accurate here: every 5 minutes this dispatches
-- sharp-drops.yml with mode=sync. The GitHub schedule stays as a fallback.
-- Token: the Vault secret gh_postmatch_dispatch_pat (fine-grained, SAAS only, Actions r/w; stored by the founder for
-- oddspapi-postmatch-pinger.sql, whose alarm also reports when that token dies). Missing token: logged, nothing sent.
-- Installs NOTHING scheduled: the cron job is the workflow's install step. Additive and idempotent.

create table if not exists sharp_bot.sync_dispatch_log (
    id          bigserial primary key,
    request_id  bigint,                      -- net.http_post id; null = not sent
    sent_at     timestamptz not null default now(),
    note        text
);
create index if not exists sharp_sync_dispatch_sent_idx on sharp_bot.sync_dispatch_log (sent_at);
alter table sharp_bot.sync_dispatch_log enable row level security;

create or replace function sharp_bot.dispatch_sync() returns text
language plpgsql security definer set search_path = sharp_bot, pg_temp as $$
declare pat text; req bigint;
begin
  delete from sharp_bot.sync_dispatch_log where sent_at < now() - interval '7 days';
  select btrim(decrypted_secret) into pat from vault.decrypted_secrets where name = 'gh_postmatch_dispatch_pat' limit 1;
  if pat is null or pat = '' then
    insert into sharp_bot.sync_dispatch_log (request_id, note) values (null, 'skipped: no vault secret');
    return 'skipped: no vault secret';
  end if;
  req := net.http_post(
    url     := 'https://api.github.com/repos/Michaeldk1996/SAAS/actions/workflows/sharp-drops.yml/dispatches',
    body    := '{"ref":"main","inputs":{"mode":"sync"}}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || pat, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'supabase-pg-cron-sharp-sync', 'Content-Type', 'application/json'),
    timeout_milliseconds := 10000);
  insert into sharp_bot.sync_dispatch_log (request_id) values (req);
  return 'dispatched: net request ' || req;
end $$;
revoke all on function sharp_bot.dispatch_sync() from public;

-- /start with a code the sync has not copied yet (sharp_bot.tg_poll): fetch it now. Skipped when a dispatch went out in
-- the last 20 s: that run reads Firestore after the member's code was saved, and GitHub queues one more run behind it.
create or replace function sharp_bot.dispatch_sync_soon() returns text
language plpgsql security definer set search_path = sharp_bot, pg_temp as $$
begin
  if exists (select 1 from sharp_bot.sync_dispatch_log where request_id is not null and sent_at > now() - interval '20 seconds') then
    return 'skipped: dispatched in the last 20 s';
  end if;
  return sharp_bot.dispatch_sync();
end $$;
revoke all on function sharp_bot.dispatch_sync_soon() from public;

-- read-back: the last 24 h of dispatches by GitHub's answer (204 = accepted)
create or replace function sharp_bot.sync_dispatch_report() returns jsonb
language sql stable as $$
  select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
    select coalesce(case when l.request_id is null then l.note end, r.status_code::text, 'no answer yet') k, count(*) c
      from sharp_bot.sync_dispatch_log l left join net._http_response r on r.id = l.request_id
     where l.sent_at > now() - interval '24 hours' group by 1) t
$$;
