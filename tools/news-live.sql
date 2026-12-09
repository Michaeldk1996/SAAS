-- News, live injury signs (founder 2026-12-09: "medical timeouts and retirements on News within about a minute") —
-- rules: .claude/rules/news-ticker.md "Live injury signs". The News page calls public.news_live_injuries() every 60 s
-- while it is open, instead of waiting ~40 min for the data run:
--   mto      the named medical timeouts of the last 36 h (the MTO archive, the same rows mto_export() publishes: ATP, posted,
--            no duplicate); only what the item needs — never the archive's source columns
--   retired  ATP singles matches that ended "Retired" in the last 6 h (live_pbp's final summary, the provider's own fixture)
-- Readable by the publishable key (anon); writes nothing. Additive and idempotent.
create or replace function public.news_live_injuries() returns jsonb
language sql stable security definer set search_path = pg_catalog, public as $$
  select jsonb_build_object(
    'at', now(),
    'mto', (select coalesce(jsonb_agg(jsonb_build_object('ek', a.event_key::text, 'calledAt', a.called_at, 'player', a.player,
                    'p1', a.p1, 'p2', a.p2, 'games', a.games) order by a.called_at, a.id), '[]'::jsonb)
              from mto.archive a
             where a.event_key is not null and a.scope = 'post' and a.dup_of is null and coalesce(a.tour, 'ATP') = 'ATP'
               and a.player is not null and a.called_at > now() - interval '36 hours'),
    'retired', (select coalesce(jsonb_agg(jsonb_build_object('ek', p.event_key, 'endedAt', p.ended_at, 'final', p.final)
                    order by p.ended_at), '[]'::jsonb)
              from public.live_pbp p
             where p.ended_at > now() - interval '6 hours' and p.final->>'event_status' = 'Retired'
               and coalesce(p.final->>'event_type_type', 'Atp Singles') = 'Atp Singles'))
$$;
revoke all on function public.news_live_injuries() from public;
grant execute on function public.news_live_injuries() to anon, authenticated, service_role;
