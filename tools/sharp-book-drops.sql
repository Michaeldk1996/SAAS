-- Book drops (owner 2026-12-07) — a member's own bookmakers and drop size, sent to his Telegram.
-- Rules: .claude/rules/sharp-drops.md ("Book drops"). Applied AFTER tools/sharp-drops.sql (its members table, config,
-- tg_send and no_change are used here). Additive and idempotent.
--
-- No drop is detected here. Each book's own bot does it: its loader (pre-match prices only, cut at the live start) and
-- its scan (latest price against the price 10 minutes earlier, 30-minute cooldown per match), called with the member's
-- drop size instead of the bot's 5%. Those rows carry mode 'backtest' and run 'members', so the bots' live alerts, the
-- shared drop chat and the Dropping Odds page (all mode 'live') never see them, and each drop size keeps its own
-- cooldown: a small drop sent to one member never hides a later bigger one from a member with a larger size.
--
-- Installs NOTHING scheduled and sends nothing by itself: the cron job is the workflow's 'schedule' step, and a
-- message leaves only while sharp_bot.config.live is true. sharp_bot.config.beta_only keeps it to admins.

create table if not exists sharp_bot.book_deliveries (
    id              bigserial primary key,
    book            text   not null,
    alert_id        bigint not null,                -- the row in that book's alerts table (run 'members')
    uid             text   not null,
    chat_id         bigint,
    status          text   not null,                -- queued | not sent: live off | not sent: no bot token
    message         text,
    net_request_id  bigint,
    created_at      timestamptz not null default now(),
    unique (book, alert_id, uid)
);
create index if not exists sharp_book_deliv_uid_idx on sharp_bot.book_deliveries (uid, created_at);
alter table sharp_bot.book_deliveries enable row level security;
drop trigger if exists sharp_book_deliv_append on sharp_bot.book_deliveries;
create trigger sharp_book_deliv_append before delete on sharp_bot.book_deliveries for each row execute function sharp_bot.no_change();

-- the card's level names: the bots write 'ATP', 'Challenger', 'ITF Men'
create or replace function sharp_bot.book_tier(p text) returns text language sql immutable as $$
  select case when p ilike 'ITF%' then 'ITF' when p ilike 'Chall%' then 'Challenger' when p ilike 'ATP%' then 'ATP' else p end
$$;

-- One book, every drop size asked for it, through the book's own bot. A book whose bot is not installed scans nothing.
-- owner 2026-12-09: a prediction-market price counts only once it has stood 5 minutes. The best ask flickers every 15 s
-- in thin markets (a stray offer reads as a 10% "drop"); a price replaced within 5 minutes, or younger than 5 minutes
-- now, is taken out of the loaded ticks, so a member's alert comes 5–10 minutes after a drop that holds, never on a flicker.
create or replace function sharp_bot.poly_hold(p_now timestamptz) returns integer
language plpgsql as $$
declare n integer;
begin
  delete from pg_temp.tpoly t using (
    select ctid, at, lead(at) over (partition by event_id, side order by at, known_at) as next_at from pg_temp.tpoly) x
  where t.ctid = x.ctid and coalesce(x.next_at, p_now) < x.at + interval '5 minutes';
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function sharp_bot.book_scan(p_book text, p_sizes numeric[], p_now timestamptz default now()) returns integer
language plpgsql as $$
declare t numeric; n integer := 0; fl numeric; md numeric;
begin
  if p_sizes is null or cardinality(p_sizes) = 0 then return 0; end if;
  if p_book = 'Bet105' then
    if to_regnamespace('ten280_bot') is null then return 0; end if;
    -- as the bot's own tick: nothing until its price table is seeded (the direct read is too slow)
    if to_regclass('ten280_bot.tick_cache_state') is not null
       and not coalesce((select seeded from ten280_bot.tick_cache_state where id = 1), false) then return 0; end if;
    perform ten280_bot.load_ticks_live(p_now - interval '14 days', p_now, interval '10 minutes');
    select min_dropped_to_price into fl from ten280_bot.config;
    foreach t in array p_sizes loop
      n := n + ten280_bot.scan(p_now, p_now, t, 'backtest', 'members', interval '10 minutes', fl);
    end loop;
  elsif p_book in ('Superbet', 'Napoleon Sports BE') then
    if to_regnamespace('ten287_bot') is null then return 0; end if;
    perform ten287_bot.load_ticks_live(p_book, p_now - interval '14 days', p_now, interval '10 minutes');
    select min_dropped_to_price into fl from ten287_bot.config;
    foreach t in array p_sizes loop
      n := n + ten287_bot.scan(p_book, p_now, p_now, t, 'backtest', 'members', interval '10 minutes', fl);
    end loop;
  elsif p_book = 'Polymarket' then
    if to_regnamespace('poly_bot') is null then return 0; end if;
    select min_depth into md from poly_bot.config;
    perform poly_bot.load_ticks(p_book, p_now - interval '14 days', p_now);
    perform sharp_bot.poly_hold(p_now);
    foreach t in array p_sizes loop
      n := n + poly_bot.scan(p_book, p_now, p_now, t, 'backtest', 'members', interval '10 minutes', interval '30 minutes', md);
    end loop;
  elsif p_book = 'Kalshi' then
    if to_regnamespace('kalshi_bot') is null then return 0; end if;
    select min_depth into md from kalshi_bot.config;
    perform kalshi_bot.load_ticks(p_now - interval '14 days', p_now);
    foreach t in array p_sizes loop
      n := n + kalshi_bot.scan(p_now, p_now, t, 'backtest', 'members', interval '10 minutes', interval '30 minutes', md);
    end loop;
  end if;
  return n;
end $$;

-- The 'members' rows of every installed bot since p_since, in one shape.
create or replace function sharp_bot.book_alerts(p_since timestamptz)
returns table (book text, alert_id bigint, threshold numeric, tier text, player_a text, player_b text, side_player text,
               eval_at timestamptz, ref_price numeric, cur_price numeric, pct numeric, start_at timestamptz)
language plpgsql stable as $$
begin
  if to_regclass('ten280_bot.alerts') is not null then
    return query select 'Bet105'::text, a.id, a.threshold, a.tier, a.player_a, a.player_b, a.side_player, a.eval_at,
                        a.ref_price, a.cur_price, a.pct_10m, f.scheduled_start
      from ten280_bot.alerts a left join public.kibl_fixtures f on f.fixture_id = a.fixture_id
     where a.mode = 'backtest' and a.run_id = 'members' and a.eval_at > p_since;
  end if;
  if to_regclass('ten287_bot.alerts') is not null then
    return query select a.book, a.id, a.threshold, a.tier, a.player_a, a.player_b, a.side_player, a.eval_at,
                        a.ref_price, a.cur_price, a.pct_10m, e.start_at
      from ten287_bot.alerts a left join ten287_rec.events e on e.event_id = a.event_id
     where a.mode = 'backtest' and a.run_id = 'members' and a.eval_at > p_since;
  end if;
  if to_regclass('poly_bot.alerts') is not null then
    return query select a.book, a.id, a.threshold, a.tier, a.player_a, a.player_b, a.side_player, a.eval_at,
                        a.ref_price, a.cur_price, a.pct_10m, e.start_at
      from poly_bot.alerts a left join ten287_rec.events e on e.event_id = a.event_id
     where a.mode = 'backtest' and a.run_id = 'members' and a.eval_at > p_since;
  end if;
  if to_regclass('kalshi_bot.alerts') is not null then
    return query select a.book, a.id, a.threshold, a.tier, a.player_a, a.player_b, a.side_player, a.eval_at,
                        a.ref_price, a.cur_price, a.pct_10m, null::timestamptz
      from kalshi_bot.alerts a
     where a.mode = 'backtest' and a.run_id = 'members' and a.eval_at > p_since;
  end if;
end $$;

-- The message: what moved and by how much. No close, no "bet at", no advice; a figure we do not have is left out.
-- p_fmt (owner 2026-12-09): the member's odds format; the old 10-argument version is dropped so a call is never ambiguous.
drop function if exists sharp_bot.render_book_drop(text, text, text, text, text, numeric, numeric, numeric, timestamptz, timestamptz);
create or replace function sharp_bot.render_book_drop(p_book text, p_tier text, p_a text, p_b text, p_side text,
    p_ref numeric, p_cur numeric, p_pct numeric, p_start timestamptz, p_now timestamptz, p_fmt text default 'decimal') returns text
language sql stable as $$
  -- owner 2026-12-09: a Bet105 drop is sold as the Pinnacle move, at the drops page's price (Bet105 / 0.9956; the % is the same)
  select concat_ws(chr(10),
    '📉 ' || case when p_book = 'Bet105' then 'PINNACLE' else upper(p_book) end || ' DROP',
    concat_ws(' · ', nullif(concat_ws(' vs ', p_a, p_b), ''), sharp_bot.book_tier(p_tier)),
    coalesce(p_side, 'Match winner') || ' '
      || sharp_bot.px(case when p_book = 'Bet105' then p_ref / 0.9956 else p_ref end, p_fmt) || ' → '
      || sharp_bot.px(case when p_book = 'Bet105' then p_cur / 0.9956 else p_cur end, p_fmt)
      || ' (−' || to_char(p_pct, 'FM990.0') || '% in 10 min)',
    case when p_start > p_now then 'Starts in ' ||
      case when p_start - p_now >= interval '1 hour'
           then floor(extract(epoch from (p_start - p_now)) / 3600)::int || ' h ' else '' end
      || (floor(extract(epoch from (p_start - p_now)) / 60)::int % 60) || ' min' end)
$$;

-- TICK: scan each book a member asked for at the sizes asked for it, then send each new row to the members it is for.
create or replace function sharp_bot.deliver_book_drops(p_now timestamptz default now()) returns integer
language plpgsql as $$
declare cfg sharp_bot.config; bk record; a record; m sharp_bot.members; n integer := 0; msg text; rid bigint;
begin
  if not pg_try_advisory_xact_lock(288402) then return 0; end if;
  select * into cfg from sharp_bot.config;
  -- a book nobody ticked is never loaded
  for bk in select b as book, array_agg(distinct x.book_drop_min order by x.book_drop_min) as sizes
              from sharp_bot.members x cross join lateral unnest(x.drop_books) b
             where x.drop_enabled and x.chat_id is not null and not x.tg_paused and (x.admin or not cfg.beta_only)
             group by b loop
    begin
      perform sharp_bot.book_scan(bk.book, bk.sizes, p_now);
    exception when others then
      -- one book's bot failing must not stop the others; the next tick tries again
      raise warning 'book drops: % scan failed: %', bk.book, sqlerrm;
    end;
  end loop;
  for a in select * from sharp_bot.book_alerts(p_now - interval '15 minutes') order by eval_at, alert_id loop
    for m in select * from sharp_bot.members x
              where x.drop_enabled and x.chat_id is not null and not x.tg_paused and (x.admin or not cfg.beta_only)
                and a.book = any(x.drop_books) and x.book_drop_min = a.threshold
                and sharp_bot.book_tier(a.tier) = any(x.drop_tiers) loop
      continue when exists (select 1 from sharp_bot.book_deliveries d
                             where d.book = a.book and d.alert_id = a.alert_id and d.uid = m.uid);
      msg := sharp_bot.render_book_drop(a.book, a.tier, a.player_a, a.player_b, a.side_player, a.ref_price, a.cur_price,
                                        a.pct, a.start_at, p_now, m.odds_format);
      continue when m.access_until <= greatest(p_now, clock_timestamp());
      rid := case when cfg.live then sharp_bot.tg_send(m.chat_id, msg) end;
      insert into sharp_bot.book_deliveries (book, alert_id, uid, chat_id, status, message, net_request_id)
      values (a.book, a.alert_id, m.uid, m.chat_id,
              case when not cfg.live then 'not sent: live off' when rid is null then 'not sent: no bot token' else 'queued' end,
              msg, rid);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

-- read-back for the workflow: counts only, no member data
create or replace function sharp_bot.book_report(p_hours integer default 24) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'members', (select count(*) from sharp_bot.members where drop_enabled),
    'linked',  (select count(*) from sharp_bot.members where drop_enabled and chat_id is not null and not tg_paused),
    'deliveries', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) from (
        select book || ' · ' || status k, count(*) c from sharp_bot.book_deliveries
         where created_at > now() - make_interval(hours => p_hours) group by 1) t))
$$;
