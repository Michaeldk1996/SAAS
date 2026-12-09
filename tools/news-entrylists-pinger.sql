-- @EntryLists trigger (founder 2026-12-09) — rules: .claude/rules/news-ticker.md "Withdrawals".
-- GitHub's `schedule:` on entrylists.yml ('8-59/15') ran twice in a day (2026-12-08), so a withdrawal reached News 6–11 h
-- late. pg_cron is minute-accurate: every 15 minutes this dispatches entrylists.yml. The GitHub schedule stays as a fallback.
-- Token: the Vault secret gh_postmatch_dispatch_pat (the one oddspapi-postmatch-pinger.sql and sharp-sync-pinger.sql use).
-- Missing token: logged, nothing sent. Installs NOTHING scheduled: the cron job is the workflow's install step.
-- Additive and idempotent.
create schema if not exists news_bot;
revoke all on schema news_bot from public, anon, authenticated;

create table if not exists news_bot.dispatch_log (
    id          bigserial primary key,
    request_id  bigint,                      -- net.http_post id; null = not sent
    sent_at     timestamptz not null default now(),
    note        text
);
create index if not exists news_dispatch_sent_idx on news_bot.dispatch_log (sent_at);
alter table news_bot.dispatch_log enable row level security;

create or replace function news_bot.dispatch_entrylists() returns text
language plpgsql security definer set search_path = news_bot, pg_temp as $$
declare pat text; req bigint;
begin
  delete from news_bot.dispatch_log where sent_at < now() - interval '7 days';
  select btrim(decrypted_secret) into pat from vault.decrypted_secrets where name = 'gh_postmatch_dispatch_pat' limit 1;
  if pat is null or pat = '' then
    insert into news_bot.dispatch_log (request_id, note) values (null, 'skipped: no vault secret');
    return 'skipped: no vault secret';
  end if;
  req := net.http_post(
    url     := 'https://api.github.com/repos/Michaeldk1996/SAAS/actions/workflows/entrylists.yml/dispatches',
    body    := '{"ref":"main"}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || pat, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'supabase-pg-cron-entrylists', 'Content-Type', 'application/json'),
    timeout_milliseconds := 10000);
  insert into news_bot.dispatch_log (request_id) values (req);
  return 'dispatched: net request ' || req;
end $$;
revoke all on function news_bot.dispatch_entrylists() from public;

-- read-back: the last 24 h of dispatches by GitHub's answer (204 = accepted)
create or replace function news_bot.dispatch_report() returns jsonb
language sql stable as $$
  select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
    select coalesce(case when l.request_id is null then l.note end, r.status_code::text, 'no answer yet') k, count(*) c
      from news_bot.dispatch_log l left join net._http_response r on r.id = l.request_id
     where l.sent_at > now() - interval '24 hours' group by 1) t
$$;
