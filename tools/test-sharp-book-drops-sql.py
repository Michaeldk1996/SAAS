#!/usr/bin/env python3
"""Book drops (tools/sharp-book-drops.sql) on a REAL throwaway Postgres — rules: .claude/rules/sharp-drops.md "Book drops"

Reuses the stubs of test-sharp-drops-sql.py (pg_net, Vault, Kibl tables) and test-ten287-books-sql.py (the odds-api.io
recorder + the REAL ten287_bot.load_ticks / scan / load_ticks_live), applies drops-scope.sql, sharp-drops.sql and
sharp-book-drops.sql twice (idempotent), and checks, with Superbet / Napoleon through the real scan:
  a member gets the drop at HIS bookmaker and HIS size only: a 6% Superbet drop reaches the 5% member, not the 8% member,
  not the Napoleon-only member, not the member with alerts off, not the unlinked member, not the paused member;
  a level he unticked is skipped; a second tick sends nothing again (one message per drop);
  a small drop sent to the 5% member does not hide the later bigger drop from the 8% member (cooldown per size);
  a member who lowers his size gets the drop on the next tick, once; a book nobody ticked is never loaded;
  beta_only keeps non-admins out; live off records 'not sent: live off' and posts nothing;
  nothing is written with mode 'live' (the Dropping Odds page and the shared chat never see these rows);
  the message names the book, the players, both prices and the drop, and carries no advice;
  Bet105 / Polymarket / Kalshi are dispatched with each bot's real scan signature (stub bots + a text check on the real files);
  the member upsert writes the four settings; each member's prices follow his odds format (fractional, American, decimal). CONTROL: with the size filter removed the 8% member gets the 6% drop.
No Postgres binaries on this machine -> SKIP out loud (never a pass); CI runners carry them."""
import os, sys, re, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _pinarch_pg import PG
HERE = os.path.dirname(os.path.abspath(__file__))
def src(f): return open(os.path.join(HERE, f)).read()
pg = PG()
if not pg.available():
    print(f'SKIP  test-sharp-book-drops-sql: {pg.why} — NOT A PASS (the code gate runs it)'); sys.exit(0)
q = pg.q
passed = failed = 0
def check(name, ok, detail=''):
    global passed, failed
    if ok: passed += 1; print('  PASS ', name)
    else: failed += 1; print('  FAIL ', name, '\n       ', str(detail)[-600:])
def stub(f): return re.search(r'\nSTUB = """(.*?)"""', src(f), re.S).group(1)
cut = src('ten299-live-cut.sql')
def fn(text, name):
    a = text.index(f'create or replace function {name}('); b = text.index('\n;\n', a)
    return text[a:b + 3]

# the three bots this suite does not run for real: same signatures as the real files, each scan writes one 'members' row
OTHER = """
alter table ten280_bot.alerts add column run_id text, add column threshold numeric, add column ref_price numeric,
  add column cur_price numeric, add column pct_10m numeric;
create table ten280_bot.config (min_dropped_to_price numeric); insert into ten280_bot.config values (1.2);
create table ten280_bot.tick_cache_state (id int primary key, seeded boolean); insert into ten280_bot.tick_cache_state values (1, true);
create table public.calls (fn text, arg text);
create function ten280_bot.load_ticks_live(p_from timestamptz, p_to timestamptz, p_window interval) returns integer
  language plpgsql as $$ begin insert into public.calls values ('load280', p_window::text); return 0; end $$;
create function ten280_bot.scan(p_from timestamptz, p_to timestamptz, p_threshold numeric, p_mode text, p_run text,
  p_window interval default '10 min', p_floor numeric default null, p_cooldown interval default '30 min') returns integer
  language plpgsql as $$ begin
    insert into public.calls values ('scan280', concat_ws('|', p_threshold, p_mode, p_run, p_window, p_floor));
    if not exists (select 1 from ten280_bot.alerts where run_id = p_run and threshold = p_threshold) then
      insert into ten280_bot.alerts (mode, run_id, threshold, fixture_id, tier, player_a, player_b, side_player, eval_at, ref_price, cur_price, pct_10m)
      values (p_mode, p_run, p_threshold, 900, 'ITF Men', 'Aa', 'Bb', 'Aa', p_to, 2.00, 1.80, 10);
    end if; return 1; end $$;
create schema poly_bot; create schema kalshi_bot;
create table poly_bot.config (min_depth numeric default 50); insert into poly_bot.config default values;
create table kalshi_bot.config (min_depth numeric default 100); insert into kalshi_bot.config default values;
create table poly_bot.alerts (id bigserial primary key, mode text, run_id text, book text, threshold numeric, event_id bigint, tier text,
  player_a text, player_b text, side_player text, eval_at timestamptz, ref_price numeric, cur_price numeric, pct_10m numeric);
create table kalshi_bot.alerts (like poly_bot.alerts including all);
create function poly_bot.load_ticks(p_book text, p_from timestamptz, p_to timestamptz) returns integer
  language plpgsql as $$ begin insert into public.calls values ('loadpoly', p_book);
    drop table if exists pg_temp.tpoly; create temp table tpoly (event_id bigint, side text, price numeric, depth numeric, at timestamptz, known_at timestamptz);
    return 0; end $$;
create function poly_bot.scan(p_book text, p_from timestamptz, p_to timestamptz, p_threshold numeric, p_mode text, p_run text,
  p_window interval, p_cooldown interval, p_min_depth numeric) returns integer language plpgsql as $$ begin
    insert into public.calls values ('scanpoly', concat_ws('|', p_threshold, p_mode, p_run, p_window, p_cooldown, p_min_depth)); return 0; end $$;
create function kalshi_bot.load_ticks(p_from timestamptz, p_to timestamptz) returns integer
  language plpgsql as $$ begin insert into public.calls values ('loadkalshi', ''); return 0; end $$;
create function kalshi_bot.scan(p_from timestamptz, p_to timestamptz, p_threshold numeric, p_mode text, p_run text,
  p_window interval, p_cooldown interval, p_min_depth numeric) returns integer language plpgsql as $$ begin
    insert into public.calls values ('scankalshi', concat_ws('|', p_threshold, p_mode, p_run, p_window, p_cooldown, p_min_depth));
    insert into kalshi_bot.alerts (mode, run_id, book, threshold, event_id, tier, player_a, player_b, side_player, eval_at, ref_price, cur_price, pct_10m)
    values (p_mode, p_run, 'Kalshi', p_threshold, 1, 'ATP', 'Kk', 'Ll', 'Kk', p_to, 3.00, 2.70, 10); return 1; end $$;
"""

def member(uid, books, size=5, tiers=('ATP', 'Challenger', 'ITF'), on=True, admin=True, chat=None, paused=False, fmt=None):
    row = {'uid': uid, 'name': uid, 'admin': admin, 'enabled': False, 'linkCode': 'SFY-' + (uid.upper() + 'AAAAAA')[:6],
           'dropEnabled': on, 'dropBooks': list(books), 'bookDropMin': size, 'dropTiers': list(tiers)}
    if fmt: row['oddsFormat'] = fmt
    q("select public.sharp_members_upsert($j$" + json.dumps([row]) + "$j$::jsonb)", 'service_role')
    if chat: q(f"update sharp_bot.members set chat_id = {chat}, tg_paused = {str(paused).lower()} where uid = '{uid}'")
def event(eid, home, away, tier='ATP'):
    q(f"insert into ten287_rec.events values ({eid}, '{home}', '{away}', now() + interval '3 hours', 'pending', 'X', '{tier}')")
def drop(eid, book, before, after, at=1):
    q(f"insert into ten287_rec.ticks (book, event_id, back_home, back_away, book_updated_at, seen_at, event_status) values "
      f"('{book}', {eid}, {before}, 1.80, now() - interval '15 minutes', now() - interval '15 minutes', 'pending'), "
      f"('{book}', {eid}, {after}, 1.80, now() - interval '{at} minutes', now() - interval '{at} minutes', 'pending')")
def tick():
    rc, out = q("select sharp_bot.deliver_book_drops()"); return out.strip().splitlines()[0] if out.strip() else out
def got(where='true'):
    rc, out = q(f"select coalesce(string_agg(d.uid || ':' || d.book || ':' || a.event_id, ',' order by d.uid, d.book, a.event_id), '') "
                f"from sharp_bot.book_deliveries d join ten287_bot.alerts a on a.id = d.alert_id and a.book = d.book where {where}")
    return out

try:
    pg.roles()
    rc, out = q(stub('test-sharp-drops-sql.py')); check('stubs of the Sharp drops suite', rc == 0, out)
    q("drop schema ten287_bot cascade; drop schema ten287_rec cascade")
    rc, out = q(stub('test-ten287-books-sql.py')); check('stubs of the odds-api.io bot suite', rc == 0, out)
    for f in ('ten287_bot.load_ticks', 'ten287_bot.scan'):
        rc, out = q(fn(cut, f)); check(f'the real {f} applies', rc == 0, out)
    rc, err = pg.file(os.path.join(HERE, 'ten287-books.sql')); check('the real ten287-books.sql applies (load_ticks_live, render)', rc == 0, err)
    rc, out = q(OTHER); check('stub Bet105 / Polymarket / Kalshi bots', rc == 0, out)
    rc, err = pg.file(os.path.join(HERE, 'drops-scope.sql')); check('drops-scope.sql applies', rc == 0, err)
    for i in (1, 2):
        rc, err = pg.file(os.path.join(HERE, 'sharp-drops.sql')); check(f'sharp-drops.sql applies (pass {i})', rc == 0, err)
        rc, err = pg.file(os.path.join(HERE, 'sharp-book-drops.sql')); check(f'sharp-book-drops.sql applies (pass {i})', rc == 0, err)
    check('the file schedules nothing', 'cron.schedule' not in src('sharp-book-drops.sql'))

    q("update sharp_bot.config set live = true, beta_only = false")
    member('five', ['Superbet'], 5, chat=101); member('eight', ['Superbet'], 8, chat=102)
    member('napo', ['Napoleon Sports BE'], 5, chat=103); member('off', ['Superbet'], 5, on=False, chat=104)
    member('nolink', ['Superbet'], 5); member('paused', ['Superbet'], 5, chat=106, paused=True)
    member('atponly', ['Superbet'], 5, tiers=['ATP'], chat=107)
    rc, out = q("select drop_enabled::text || '|' || array_to_string(drop_books, ',') || '|' || book_drop_min || '|' || array_to_string(drop_tiers, ',') "
                "|| '|' || chat_id from sharp_bot.members where uid = 'atponly'")
    check('the member upsert writes the four settings and keeps the chat', out == 'true|Superbet|5|ATP|107', out)
    member('atponly', ['Superbet'], 99, tiers=['ATP'])
    rc, out = q("select book_drop_min from sharp_bot.members where uid = 'atponly'"); check('a size above 50 is stored as 50', out == '50', out)
    member('atponly', ['Superbet'], 5, tiers=['ATP'])

    event(1, 'Halys, Quentin', 'Fery, Arthur'); drop(1, 'Superbet', 2.50, 2.35)            # −6.0%
    event(2, 'Tien, Learner', 'Opelka, Reilly', 'Challenger'); drop(2, 'Superbet', 3.00, 2.82)   # −6.0%, Challenger
    # Both members are linked and enabled. The deadline alone must suppress delivery.
    member('ended', ['Superbet'], admin=False, chat=990)
    rc, result = q("""select public.sharp_members_upsert('[{"uid":"ended","accessUntil":"2020-01-01T00:00:00Z","dropEnabled":true,"dropBooks":["Superbet"],"dropTiers":["ATP"]}]'::jsonb)""", 'service_role')
    check('expired member still linked and enabled before dispatch', rc == 0 and q("select count(*) from sharp_bot.members where uid = 'ended' and access_until < now() and drop_enabled and chat_id = 990")[1] == '1', result)
    n = tick()
    check('no delivery after expiry before a sync', 'ended:' not in got() and q("select count(*) from net.sent where body->>'chat_id' = '990'")[1] == '0')
    q("delete from sharp_bot.members where uid = 'ended'")
    check('a 6% Superbet drop: the 5% member gets both matches, the ATP-only member the ATP one; nobody else',
          got() == 'atponly:Superbet:1,five:Superbet:1,five:Superbet:2' and n == '3', (n, got()))
    rc, out = q("select count(*) from net.sent where url like '%sendMessage%'"); check('three messages posted to Telegram', out == '3', out)
    rc, msg = q("select message from sharp_bot.book_deliveries where uid = 'five' order by id limit 1")
    check('the message: book, players, both prices, the drop, the start; no advice',
          msg.startswith('📉 SUPERBET DROP') and 'Halys, Quentin vs Fery, Arthur · ATP' in msg and '2.50 → 2.35 (−6.0% in 10 min)' in msg
          and 'Starts in 2 h 5' in msg and not re.search(r'bet at|close|profit|value', msg, re.I), msg)
    rc, msg = q("select sharp_bot.render_book_drop('Bet105', 'ATP', 'A', 'B', null, 2.00, 1.80, 10.0, now(), now())")
    check('a Bet105 drop reads as Pinnacle at the drops page price (Bet105 / 0.9956), same %',
          msg.startswith('📉 PINNACLE DROP') and '2.01 → 1.81 (−10.0% in 10 min)' in msg and 'BET105' not in msg, msg)
    rc, out = q("select count(*) from ten287_bot.alerts where mode = 'live'")
    check("nothing is written as a live alert (the page and the shared chat never see it)", out == '0', out)
    rc, out = q("select count(*) from public.calls where fn like '%280' or fn like '%poly' or fn like '%kalshi'")
    check('a book nobody ticked is never loaded or scanned', out == '0', out)
    n = tick(); check('a second tick sends nothing again', n == '0' and got().count(':') == 6, (n, got()))

    # CONTROL: without the size filter the 8% member would get the 6% drop
    body = src('sharp-book-drops.sql'); a = body.index('create or replace function sharp_bot.deliver_book_drops'); b = body.index('\n-- read-back', a)
    q(body[a:b].replace(' and x.book_drop_min = a.threshold', '')); tick()
    check('CONTROL: size filter removed → the 8% member gets the 6% drop', 'eight:Superbet:1' in got(), got())
    q(body[a:b])

    drop(1, 'Superbet', 2.35, 2.10)        # 15 min ago 2.50 / 2.35 → now 2.10: −10.6% against the price 10 minutes earlier
    q("update ten287_rec.ticks set seen_at = now() - interval '11 minutes', book_updated_at = now() - interval '11 minutes' "
      "where event_id = 1 and back_home = 2.35")
    q("delete from ten287_rec.ticks where event_id = 1 and back_home = 2.50")
    tick()
    rc, out = q("select count(*) from sharp_bot.book_deliveries d join ten287_bot.alerts a on a.id = d.alert_id "
                "where d.uid = 'eight' and a.threshold = 8 and a.event_id = 1")
    check('the bigger drop reaches the 8% member although the 5% cooldown is running', out == '1', got())
    rc, out = q("select count(*) from sharp_bot.book_deliveries d join ten287_bot.alerts a on a.id = d.alert_id where d.uid = 'five' and a.event_id = 1")
    check('the 5% member is not messaged twice inside 30 minutes', out == '1', out)

    member('napo', ['Napoleon Sports BE'], 5); q("update sharp_bot.members set chat_id = 103 where uid = 'napo'")
    event(3, 'Ruud, Casper', 'Paul, Tommy'); drop(3, 'Napoleon Sports BE', 2.00, 1.92)     # −4%
    tick(); check('a 4% drop does not reach a 5% member', 'napo' not in got(), got())
    member('napo', ['Napoleon Sports BE'], 3.5); tick(); tick()
    check('he lowers his size to 3.5: he gets it on the next tick, once', got("d.uid = 'napo'") == 'napo:Napoleon Sports BE:3', got("d.uid = 'napo'"))

    q("update sharp_bot.config set beta_only = true"); member('five', ['Superbet'], 5, admin=False)
    event(4, 'Zverev, Alexander', 'Fritz, Taylor'); drop(4, 'Superbet', 2.00, 1.80); tick()
    check('beta_only: a non-admin gets nothing, an admin does', 'five:Superbet:4' not in got() and 'atponly:Superbet:4' in got(), got())
    q("update sharp_bot.config set beta_only = false, live = false")
    rc, before = q("select count(*) from net.sent"); tick(); rc, after = q("select count(*) from net.sent")
    rc, out = q("select status from sharp_bot.book_deliveries d join ten287_bot.alerts a on a.id = d.alert_id where d.uid = 'five' and a.event_id = 4")
    check("live off: recorded 'not sent: live off', nothing posted", out == 'not sent: live off' and before == after, (out, before, after))
    rc, out = q("delete from sharp_bot.book_deliveries"); check('a delivery cannot be deleted', rc != 0, out)

    # the other three bots: called with the member's size, mode 'backtest', run 'members', each bot's own floor / depth
    q("update sharp_bot.config set live = true")
    member('multi', ['Bet105', 'Polymarket', 'Kalshi'], 7.5, chat=110); tick()
    rc, out = q("select coalesce(string_agg(fn || '=' || arg, ';' order by fn), '') from public.calls")
    check('Bet105, Polymarket and Kalshi are scanned at his size with their own floor / depth',
          out == 'load280=00:10:00;loadkalshi=;loadpoly=Polymarket;scan280=7.5|backtest|members|00:10:00|1.2;'
                 'scankalshi=7.5|backtest|members|00:10:00|00:30:00|100;scanpoly=7.5|backtest|members|00:10:00|00:30:00|50', out)
    # Polymarket hold (owner 2026-12-09): a flicker never stands 5 minutes, a real drop does
    rc, out = q("""select poly_bot.load_ticks('Polymarket', now(), now());
      insert into pg_temp.tpoly (event_id, side, price, at, known_at) select 9, 'home', p, now() - m * interval '1 minute', now() - m * interval '1 minute'
        from (values (2.44, 60), (1.04, 59.75), (2.44, 59.5), (2.70, 9), (2.44, 8.75), (2.70, 8.5), (2.44, 8.25), (2.20, 8), (2.05, 2)) v(p, m);
      select sharp_bot.poly_hold(now());
      select string_agg(price::text, ',' order by at) from pg_temp.tpoly""")
    check('Polymarket: the stray 1.04 and the 15-second flickers are taken out, the 2.20 that stood stays, the 2.05 two minutes old waits',
          out.splitlines()[2] == '2.44,2.20', out)
    rc, out = q("select coalesce(string_agg(book || ':' || status, ',' order by book), '') from sharp_bot.book_deliveries where uid = 'multi'")
    check('their drops reach him (Bet105 ITF Men counts as his ITF level)', out == 'Bet105:queued,Kalshi:queued', out)
    q("update ten280_bot.tick_cache_state set seeded = false; delete from public.calls"); tick()
    rc, out = q("select count(*) from public.calls where fn like '%280'"); check('Bet105 is not scanned until its price table is seeded', out == '0', out)
    for f, sig in (('ten299-live-cut.sql', 'function ten280_bot.scan(p_from timestamp with time zone, p_to timestamp with time zone, p_threshold numeric, p_mode text, p_run text, p_window interval DEFAULT'),
                   ('ten299-live-cut.sql', 'function ten280_bot.load_ticks_live(p_from timestamp with time zone, p_to timestamp with time zone, p_window interval)'),
                   ('poly-drop-bot.sql', 'function poly_bot.load_ticks(p_book text, p_from timestamptz, p_to timestamptz)'),
                   ('kalshi-drop-bot.sql', 'function kalshi_bot.load_ticks(p_from timestamptz, p_to timestamptz)')):
        check(f'the real {sig.split("(")[0][9:]} still has the signature called here', sig in src(f))
    for f, name in (('poly-drop-bot.sql', 'poly_bot.scan(p_book text, p_from timestamptz, p_to timestamptz, p_threshold numeric,'),
                    ('kalshi-drop-bot.sql', 'kalshi_bot.scan(p_from timestamptz, p_to timestamptz, p_threshold numeric, p_mode text, p_run text,')):
        t = src(f); a = t.index('create or replace function ' + name); head = re.sub(r'\s+', ' ', t[a:t.index(')', t.index('p_min_depth', a))])
        check(f'the real {name.split("(")[0]} still ends window, cooldown, depth', bool(re.search(r"p_mode text, p_run text, p_window interval[^,]*, p_cooldown interval[^,]*, p_min_depth numeric", head)), head)

    # Odds format (owner 2026-12-09): each member reads the prices in his own Account format, like his dashboard.
    q("update sharp_bot.config set live = true, beta_only = false")
    member('frac', ['Superbet'], 5, chat=120, fmt='fractional'); member('amer', ['Superbet'], 5, chat=121, fmt='american')
    member('bogus', ['Superbet'], 5, chat=122, fmt='hex')
    rc, out = q("select string_agg(uid || '=' || odds_format, ',' order by uid) from sharp_bot.members where uid in ('frac', 'amer', 'bogus', 'five')")
    check('the member upsert stores his odds format; anything else is decimal', out == 'amer=american,bogus=decimal,five=decimal,frac=fractional', out)
    event(91, 'Medvedev, Daniil', 'Rune, Holger'); drop(91, 'Superbet', 2.50, 2.35); tick()
    def msg_of(uid):
        rc, m = q(f"select d.message from sharp_bot.book_deliveries d join ten287_bot.alerts a on a.id = d.alert_id and a.book = d.book "
                  f"where d.uid = '{uid}' and a.event_id = 91"); return m
    check('fractional member: 6/4 → 27/20', '6/4 → 27/20 (−6.0% in 10 min)' in msg_of('frac'), msg_of('frac'))
    check('American member: +150 → +135', '+150 → +135 (−6.0% in 10 min)' in msg_of('amer'), msg_of('amer'))
    check('decimal member (and an unknown format): 2.50 → 2.35, unchanged',
          '2.50 → 2.35 (−6.0% in 10 min)' in msg_of('five') and '2.50 → 2.35' in msg_of('bogus'), (msg_of('five'), msg_of('bogus')))
    rc, out = q("select sharp_bot.render_book_drop('Superbet', 'ATP', 'A', 'B', 'A', 1.70, 1.60, 5.9, now(), now())")
    check('render_book_drop without a format is decimal (one function, no ambiguous call)', '1.70 → 1.60' in out, out)
finally:
    pg.close()
print(f'\n{passed} passed, {failed} failed')
sys.exit(1 if failed else 0)
