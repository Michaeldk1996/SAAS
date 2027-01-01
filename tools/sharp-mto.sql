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

-- MTO alerts have their own bot, @StennisfyMTOBot (owner 2026-12-09: "mto's come in mto's, and dropping odds in drop
-- odds"). Its token: Vault sharp_mto_bot_token (repo secret SHARP_MTO_BOT_TOKEN, stored by the workflow). NO fallback to
-- the Dropping odds bot: with no token nothing is sent ('not sent: no bot token').
create or replace function sharp_bot.mto_token() returns text
language sql stable as $$
  select btrim(decrypted_secret) from vault.decrypted_secrets where name = 'sharp_mto_bot_token' and btrim(decrypted_secret) <> '' limit 1
$$;

-- the channel's layout is HTML (bold labels), sent through the MTO bot
create or replace function sharp_bot.tg_send_html(p_chat bigint, p_text text) returns bigint
language plpgsql as $$
declare tok text := sharp_bot.mto_token();
begin
  if tok is null or p_chat is null then return null; end if;
  return net.http_post(
    url     := 'https://api.telegram.org/bot' || tok || '/sendMessage',
    body    := jsonb_build_object('chat_id', p_chat, 'text', p_text, 'parse_mode', 'HTML', 'disable_web_page_preview', true),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 10000);
end $$;

-- The MTO bot's own updates and one-tap links (the same link code as the Dropping odds bot: one code per member)
alter table sharp_bot.config add column if not exists mto_tg_offset bigint not null default 0;
create table if not exists sharp_bot.mto_tg_requests (
    id            bigint primary key,               -- pg_net request id of a getUpdates call to the MTO bot
    fired_at      timestamptz not null default now(),
    processed_at  timestamptz,
    note          text
);
alter table sharp_bot.mto_tg_requests enable row level security;
create table if not exists sharp_bot.mto_pending_links (
    chat_id  bigint primary key,
    code     text not null,
    at       timestamptz not null default now()
);
alter table sharp_bot.mto_pending_links enable row level security;
-- members linked to the MTO bot before the link history existed (sharp_bot.links, tools/sharp-drops.sql)
insert into sharp_bot.links (uid, bot, chat_id, link_code, at)
select m.uid, 'mto', m.mto_chat_id, m.link_code, coalesce(m.mto_linked_at, now()) from sharp_bot.members m
 where m.mto_chat_id is not null and not exists (select 1 from sharp_bot.links l where l.uid = m.uid and l.bot = 'mto');

-- link one private chat of the MTO bot to one member; the message says which levels are on and where to add Challenger
create or replace function sharp_bot.mto_link_chat(p_chat bigint, p_uid text) returns void
language plpgsql as $$
declare m sharp_bot.members;
begin
  update sharp_bot.members set mto_chat_id = null where mto_chat_id = p_chat and uid <> p_uid;
  update sharp_bot.members set mto_chat_id = p_chat, mto_linked_at = now(), mto_paused = false where uid = p_uid
  returning * into m;
  delete from sharp_bot.mto_pending_links where chat_id = p_chat;
  insert into sharp_bot.links (uid, bot, chat_id, link_code) values (p_uid, 'mto', p_chat, m.link_code);
  perform sharp_bot.tg_send_html(p_chat, case
    when not m.mto_enabled then
      'Linked. MTO alerts are switched off: switch them on in Account settings on app.stennisfy.com, MTO alerts. Send /stop to pause.'
    when not ('Challenger' = any(m.mto_tours)) then
      'Linked. MTO alerts are on for ATP. You can also get them for Challenger: open Account settings on app.stennisfy.com, MTO alerts, Levels. Send /stop to pause.'
    else 'Linked. MTO alerts are on for ' || array_to_string(m.mto_tours, ' and ') || '. Change the levels in Account settings on app.stennisfy.com. Send /stop to pause.' end);
  insert into sharp_bot.events (kind, detail) values ('mto linked', jsonb_build_object('uid', p_uid));
end $$;

-- the MTO bot's getUpdates: link /start <code>, pause /stop, resume /start (as sharp_bot.tg_poll for the Dropping odds bot)
create or replace function sharp_bot.mto_tg_poll() returns integer
language plpgsql as $$
declare cfg sharp_bot.config; r record; u jsonb; txt text; chat bigint; code text; mx bigint; n integer := 0; m sharp_bot.members; tok text;
begin
  for r in select q.id, h.status_code, h.content from sharp_bot.mto_tg_requests q join net._http_response h on h.id = q.id
            where q.processed_at is null order by q.id loop
    mx := null;
    if r.status_code = 200 then
      for u in select * from jsonb_array_elements(coalesce((r.content::jsonb) -> 'result', '[]'::jsonb)) loop
        mx := greatest(coalesce(mx, 0), (u ->> 'update_id')::bigint);
        txt  := btrim(coalesce(u -> 'message' ->> 'text', ''));
        chat := (u -> 'message' -> 'chat' ->> 'id')::bigint;
        continue when chat is null or (u -> 'message' -> 'chat' ->> 'type') is distinct from 'private';
        if txt ~* '^/stop' then
          update sharp_bot.members set mto_paused = true where mto_chat_id = chat;
          perform sharp_bot.tg_send_html(chat, 'MTO alerts paused. Send /start to resume.');
        elsif txt ~* '^/start\s*$' then
          update sharp_bot.members set mto_paused = false where mto_chat_id = chat;
          perform sharp_bot.tg_send_html(chat, case when found then 'MTO alerts resumed.'
            else 'To link this chat, open Account settings on app.stennisfy.com and tap Open in Telegram on the MTO alerts card.' end);
        else
          code := upper(btrim(regexp_replace(txt, '^/start\s+', '', 'i')));
          select * into m from sharp_bot.members where link_code = code;
          if exists (select 1 from sharp_bot.links l where l.link_code = code and l.bot = 'mto') then
            -- one-time codes (as the Dropping odds bot): a used code never links another chat
            if m.uid is not null and m.mto_chat_id = chat then
              update sharp_bot.members set mto_paused = false where uid = m.uid;
              perform sharp_bot.tg_send_html(chat, 'This chat is already linked. MTO alerts are on.');
            else
              perform sharp_bot.tg_send_html(chat, 'That code was already used. Open Account settings on app.stennisfy.com and tap New code on the MTO alerts card.');
              insert into sharp_bot.events (kind, detail) values ('used code', jsonb_build_object('uid', m.uid, 'chat', chat, 'bot', 'mto'));
            end if;
          elsif m.uid is not null then
            perform sharp_bot.mto_link_chat(chat, m.uid);
            n := n + 1;
          elsif txt ~* '^/start' and code ~ '^SFY-[A-Z0-9]{3,12}$' then
            delete from sharp_bot.mto_pending_links where chat_id = chat;   -- the latest code wins (no upsert: archive guard)
            insert into sharp_bot.mto_pending_links (chat_id, code) values (chat, code);
            perform sharp_bot.tg_send_html(chat, 'Got it. Linking your Stennisfy account now; you will get a message here in about a minute.');
            if to_regprocedure('sharp_bot.dispatch_sync_soon()') is not null then execute 'select sharp_bot.dispatch_sync_soon()'; end if;
          elsif txt ~* '^/start' then
            perform sharp_bot.tg_send_html(chat, 'That code is not known. Open Account settings on app.stennisfy.com and tap Open in Telegram on the MTO alerts card again.');
          end if;
        end if;
      end loop;
    end if;
    update sharp_bot.mto_tg_requests set processed_at = now(),
           note = case when r.status_code is distinct from 200 then 'HTTP ' || coalesce(r.status_code::text, '?') end
     where id = r.id;
    if mx is not null then update sharp_bot.config set mto_tg_offset = mx + 1; end if;
  end loop;
  for r in select p.chat_id, x.uid from sharp_bot.mto_pending_links p join sharp_bot.members x on x.link_code = p.code
            where p.at > now() - interval '24 hours'
              and not exists (select 1 from sharp_bot.links l where l.link_code = p.code and l.bot = 'mto') loop
    perform sharp_bot.mto_link_chat(r.chat_id, r.uid);
    n := n + 1;
  end loop;
  delete from sharp_bot.mto_pending_links where at <= now() - interval '24 hours';
  update sharp_bot.mto_tg_requests set processed_at = now(), note = 'no response'
   where processed_at is null and fired_at < now() - interval '2 minutes';
  delete from sharp_bot.mto_tg_requests where fired_at < now() - interval '2 days';
  if not exists (select 1 from sharp_bot.mto_tg_requests where processed_at is null) then
    tok := sharp_bot.mto_token();
    if tok is not null then
      select * into cfg from sharp_bot.config;
      insert into sharp_bot.mto_tg_requests (id)
      values (net.http_get(url := 'https://api.telegram.org/bot' || tok || '/getUpdates?timeout=0&allowed_updates=%5B%22message%22%5D&offset=' || cfg.mto_tg_offset,
                           timeout_milliseconds := 10000));
    end if;
  end if;
  return n;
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
              where x.mto_enabled and x.mto_chat_id is not null and not x.mto_paused and (x.admin or not cfg.beta_only)
                and coalesce(a.tour, 'ATP') = any(x.mto_tours)
                and not exists (select 1 from sharp_bot.mto_deliveries d where d.archive_id = a.id and d.uid = x.uid) loop
      msg := coalesce(msg, mto.render(a));
      continue when m.access_until <= greatest(p_now, clock_timestamp());
      rid := case when cfg.live then sharp_bot.tg_send_html(m.mto_chat_id, msg) end;
      insert into sharp_bot.mto_deliveries (archive_id, uid, chat_id, status, message, net_request_id)
      values (a.id, m.uid, m.mto_chat_id,
              case when not cfg.live then 'not sent: live off' when rid is null then 'not sent: no bot token' else 'queued' end,
              msg, rid);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

-- pg_cron 'sharp-bot-mto' every 10 s: send the new timeouts, then read the MTO bot's messages
create or replace function sharp_bot.mto_tick() returns jsonb
language plpgsql as $$
declare n_d integer; n_l integer;
begin
  n_d := sharp_bot.deliver_mto(now());
  begin n_l := sharp_bot.mto_tg_poll(); exception when others then n_l := -1; end;
  return jsonb_build_object('deliveries', n_d, 'linked', n_l);
end $$;

-- read-back for the workflow: counts only, no member data
create or replace function sharp_bot.mto_report(p_hours integer default 24) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'members', (select count(*) from sharp_bot.members where mto_enabled),
    'linked',  (select count(*) from sharp_bot.members where mto_enabled and mto_chat_id is not null and not mto_paused),
    'deliveries', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) from (
        select status, count(*) c from sharp_bot.mto_deliveries
         where created_at > now() - make_interval(hours => p_hours) group by 1) t))
$$;

-- The admin tracker (owner 2026-12-24): one row per member with alert settings — link state per bot, messages sent in
-- 7 days (all three alert kinds) and how many different Telegram accounts the member's links used in 30 days (current
-- chats included). One person has one Telegram account, so 2+ is the sharing signal. service_role only: the member
-- sync writes it to Firestore admin/alertTracker, which only the founder reads (firestore.rules). No chat id leaves.
create or replace function public.sharp_tracker() returns jsonb
language plpgsql stable security definer set search_path = public, sharp_bot as $$
declare bk jsonb := '{}'::jsonb;
begin
  -- book drops are their own file (tools/sharp-book-drops.sql): counted when installed
  if to_regclass('sharp_bot.book_deliveries') is not null then
    execute $q$select coalesce(jsonb_object_agg(uid, n), '{}'::jsonb) from (select uid, count(*) n from sharp_bot.book_deliveries
                where status = 'queued' and created_at > now() - interval '7 days' group by uid) x$q$ into bk;
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'uid', m.uid, 'linked', m.chat_id is not null, 'paused', m.tg_paused, 'linkedAt', m.linked_at,
    'mtoLinked', m.mto_chat_id is not null, 'mtoPaused', m.mto_paused, 'mtoLinkedAt', m.mto_linked_at,
    'sent7', (select count(*) from sharp_bot.deliveries d where d.uid = m.uid and d.status = 'queued' and d.created_at > now() - interval '7 days')
           + (select count(*) from sharp_bot.mto_deliveries d where d.uid = m.uid and d.status = 'queued' and d.created_at > now() - interval '7 days')
           + coalesce((bk ->> m.uid)::int, 0),
    'links30', (select count(*) from sharp_bot.links l where l.uid = m.uid and l.at > now() - interval '30 days'),
    'accounts30', (select count(distinct t.c) from (
        select l.chat_id c from sharp_bot.links l where l.uid = m.uid and l.at > now() - interval '30 days'
        union select m.chat_id union select m.mto_chat_id) t where t.c is not null))), '[]'::jsonb)
    from sharp_bot.members m);
end $$;
revoke all on function public.sharp_tracker() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.sharp_tracker() from anon, authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.sharp_tracker() to service_role'; end if;
end $$;
