-- MTO alerts (owner 2026-12-07) — each medical timeout sent to the member's own Telegram, for the levels he ticked.
-- Rules: .claude/rules/sharp-drops.md ("MTO alerts") and .claude/rules/mto.md. Applied AFTER tools/sharp-drops.sql (its
-- members table, config and token) and tools/mto-bot.sql (mto.archive, mto.render). Additive and idempotent.
--
-- Nothing is detected here: the MTO bot files every in-scope timeout in mto.archive (ATP + men's Challenger singles,
-- tour 'ATP' | 'Challenger'). A row is sent when the MTO bot would post it to its own chat: scope 'post', not a duplicate,
-- called less than mto_rec.config.post_max_age ago. The text is the channel's own (mto.render).
--
-- Installs NOTHING scheduled and sends nothing by itself: the cron job is the workflow's 'schedule' step, and a
-- message leaves only while sharp_bot.config.live is true. sharp_bot.config.beta_only keeps it to admins.

create table if not exists sharp_bot.mto_deliveries (
    id              bigserial primary key,
    archive_id      bigint not null,                -- mto.archive.id
    uid             text   not null,
    chat_id         bigint,
    status          text   not null,                -- queued | not sent: live off | not sent: no bot token
    message         text,
    net_request_id  bigint,
    created_at      timestamptz not null default now(),
    unique (archive_id, uid)
);
create index if not exists sharp_mto_deliv_uid_idx on sharp_bot.mto_deliveries (uid, created_at);
alter table sharp_bot.mto_deliveries enable row level security;
drop trigger if exists sharp_mto_deliv_append on sharp_bot.mto_deliveries;
create trigger sharp_mto_deliv_append before delete on sharp_bot.mto_deliveries for each row execute function sharp_bot.no_change();

-- the channel's layout is HTML (bold labels): the same call as sharp_bot.tg_send, with parse_mode
create or replace function sharp_bot.tg_send_html(p_chat bigint, p_text text) returns bigint
language plpgsql as $$
declare tok text := sharp_bot.token();
begin
  if tok is null or p_chat is null then return null; end if;
  return net.http_post(
    url     := 'https://api.telegram.org/bot' || tok || '/sendMessage',
    body    := jsonb_build_object('chat_id', p_chat, 'text', p_text, 'parse_mode', 'HTML', 'disable_web_page_preview', true),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 10000);
end $$;

-- TICK (pg_cron every 10 s): every fresh in-scope timeout → every member it is for, once.
create or replace function sharp_bot.deliver_mto(p_now timestamptz default now()) returns integer
language plpgsql as $$
declare cfg sharp_bot.config; a mto.archive; m sharp_bot.members; n integer := 0; msg text; rid bigint;
        max_age interval := coalesce((select post_max_age from mto_rec.config), interval '10 minutes');
begin
  if not pg_try_advisory_xact_lock(288403) then return 0; end if;
  select * into cfg from sharp_bot.config;
  for a in select * from mto.archive x
            where x.scope = 'post' and x.dup_of is null
              and coalesce(x.called_at, x.seen_at) > p_now - max_age
            order by x.id loop
    msg := null;
    for m in select * from sharp_bot.members x
              where x.mto_enabled and x.chat_id is not null and not x.tg_paused and (x.admin or not cfg.beta_only)
                and coalesce(a.tour, 'ATP') = any(x.mto_tours)
                and not exists (select 1 from sharp_bot.mto_deliveries d where d.archive_id = a.id and d.uid = x.uid) loop
      msg := coalesce(msg, mto.render(a));
      rid := case when cfg.live then sharp_bot.tg_send_html(m.chat_id, msg) end;
      insert into sharp_bot.mto_deliveries (archive_id, uid, chat_id, status, message, net_request_id)
      values (a.id, m.uid, m.chat_id,
              case when not cfg.live then 'not sent: live off' when rid is null then 'not sent: no bot token' else 'queued' end,
              msg, rid);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

-- read-back for the workflow: counts only, no member data
create or replace function sharp_bot.mto_report(p_hours integer default 24) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'members', (select count(*) from sharp_bot.members where mto_enabled),
    'linked',  (select count(*) from sharp_bot.members where mto_enabled and chat_id is not null and not tg_paused),
    'deliveries', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) from (
        select status, count(*) c from sharp_bot.mto_deliveries
         where created_at > now() - make_interval(hours => p_hours) group by 1) t))
$$;
