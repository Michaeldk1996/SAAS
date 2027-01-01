#!/usr/bin/env python3
"""MTO alerts (tools/sharp-mto.sql) on a REAL throwaway Postgres — rules: .claude/rules/sharp-drops.md "MTO alerts".

Applies the real drops-scope.sql, mto-bot.sql, sharp-drops.sql and sharp-mto.sql (twice: idempotent) on the Sharp drops
suite's stubs, files archive rows by hand and checks: a member gets the timeouts of the tours he ticked only (ATP, or
Challenger, or both; an old row with no tour counts as ATP); never a duplicate row, a held row or one older than the MTO
bot's own post limit; never a member with alerts off, unlinked or paused; one message per timeout per member (a second
tick sends nothing); beta_only keeps non-admins out; live off records 'not sent: live off' and posts nothing; the text is
the MTO channel's own, sent as HTML through the alerts bot; the member upsert writes both settings.
No Postgres binaries on this machine -> SKIP out loud (never a pass); CI runners carry them."""
import os, sys, re, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _pinarch_pg import PG
HERE = os.path.dirname(os.path.abspath(__file__))
SQL = os.environ.get('SHARP_MTO_SQL') or os.path.join(HERE, 'sharp-mto.sql')
def src(f): return open(os.path.join(HERE, f)).read()

MUTANTS = [
    ('the tour filter is gone', "and coalesce(a.tour, 'ATP') = any(x.mto_tours)", ''),
    ('a duplicate row is sent', "where x.scope = 'post' and x.dup_of is null", "where x.scope = 'post'"),
    ('an old timeout is sent', "and coalesce(x.called_at, x.seen_at) > p_now - max_age", ''),
    ('beta lets everyone in', "and (x.admin or not cfg.beta_only)", ''),
    ('a paused member is sent to', "x.mto_chat_id is not null and not x.mto_paused", "x.mto_chat_id is not null"),
    ('sent through the Dropping odds bot', "where name = 'sharp_mto_bot_token' and", "where name = 'ten287_telegram_bot_token' and"),
    ('sent twice', "and not exists (select 1 from sharp_bot.mto_deliveries d where d.archive_id = a.id and d.uid = x.uid)", ''),
    ('a used code links another chat', "if exists (select 1 from sharp_bot.links l where l.link_code = code and l.bot = 'mto') then", "if false then"),
    ('a link leaves no history row', "insert into sharp_bot.links (uid, bot, chat_id, link_code) values (p_uid, 'mto', p_chat, m.link_code);", ""),
    ('the tracker forgets the current chats', "union select m.chat_id union select m.mto_chat_id) t", ") t"),
    ('sent while live is off', "rid := case when cfg.live then sharp_bot.tg_send_html(m.mto_chat_id, msg) end;", "rid := sharp_bot.tg_send_html(m.mto_chat_id, msg);"),
]
if '--mutants' in sys.argv:
    import subprocess, tempfile
    if not __import__('_pinarch_pg')._bin(): print('SKIP  test-sharp-mto-sql --mutants: no Postgres binaries — NOT A PASS'); sys.exit(0)
    s, bad = open(SQL).read(), 0
    for name, old, new in MUTANTS:
        if s.count(old) != 1: print('  FAIL  mutant anchor not unique:', name); bad += 1; continue
        with tempfile.NamedTemporaryFile('w', suffix='.sql', delete=False) as f: f.write(s.replace(old, new))
        r = subprocess.run([sys.executable, os.path.abspath(__file__)], env=dict(os.environ, SHARP_MTO_SQL=f.name), capture_output=True, text=True)
        os.unlink(f.name)
        fails = [l.strip() for l in r.stdout.splitlines() if l.strip().startswith('FAIL')]
        if r.returncode == 0 or not fails: print('  FAIL  mutant SURVIVED:', name); bad += 1
        else: print(f'  PASS  mutant caught: {name}  ({len(fails)} red, e.g. {fails[0][:90]})')
    print(f'\ntest-sharp-mto-sql --mutants: {len(MUTANTS) - bad} caught, {bad} survived'); sys.exit(1 if bad else 0)

pg = PG()
if not pg.available():
    print(f'SKIP  test-sharp-mto-sql: {pg.why} — NOT A PASS (the code gate runs it)'); sys.exit(0)
q = pg.q
passed = failed = 0
def check(name, ok, detail=''):
    global passed, failed
    if ok: passed += 1; print('  PASS ', name)
    else: failed += 1; print('  FAIL ', name, '\n       ', str(detail)[-600:])
def one(sql): return q(sql)[1].strip()
def stub(f): return re.search(r'\nSTUB = """(.*?)"""', src(f), re.S).group(1)

def member(uid, tours=('ATP',), on=True, admin=True, chat=None, paused=False):
    row = {'uid': uid, 'name': uid, 'admin': admin, 'enabled': False, 'linkCode': 'SFY-' + (uid.upper() + 'AAAAAA')[:6],
           'mtoEnabled': on, 'mtoTours': list(tours)}
    q("select public.sharp_members_upsert($j$" + json.dumps([row]) + "$j$::jsonb)", 'service_role')
    if chat: q(f"update sharp_bot.members set mto_chat_id = {chat}, mto_paused = {str(paused).lower()} where uid = '{uid}'")
N = [0]
def mto(tour, mins_ago=1, scope='post', dup=None, p1='Casper Ruud', p2='Carlos Alcaraz'):
    N[0] += 1
    q("insert into mto.archive (source_event_id, source_match_id, p1, p2, player_side, player, opponent, called_at, scope, delivery, tour, dup_of, tournament, level, round) "
      f"values ({N[0]}, {N[0]}, '{p1}', '{p2}', 1, '{p1}', '{p2}', now() - interval '{mins_ago} minutes', '{scope}', 'sent', "
      f"{'null' if tour is None else repr(tour)}, {dup or 'null'}, 'Helsinki', null, 'Quarter-finals')")
    return int(one(f"select id from mto.archive where source_event_id = {N[0]}"))
def tick(): return one("select sharp_bot.deliver_mto()")
def got(): return one("select coalesce(string_agg(uid || ':' || archive_id, ',' order by uid, archive_id), '') from sharp_bot.mto_deliveries")

try:
    pg.roles()
    rc, out = q(stub('test-sharp-drops-sql.py')); check('stubs of the Sharp drops suite', rc == 0, out)
    rc, out = q("create table public.live_snapshot (id smallint primary key default 1, board jsonb not null default '{}', updated_at timestamptz not null default now())")
    rc, err = pg.file(os.path.join(HERE, 'drops-scope.sql')); check('drops-scope.sql applies', rc == 0, err)
    rc, err = pg.file(os.path.join(HERE, 'mto-bot.sql')); check('mto-bot.sql applies', rc == 0, err)
    for i in (1, 2):
        rc, err = pg.file(os.path.join(HERE, 'sharp-drops.sql')); check(f'sharp-drops.sql applies (pass {i})', rc == 0, err)
        rc, err = pg.file(SQL); check(f'sharp-mto.sql applies (pass {i})', rc == 0, err)
    check('the file schedules nothing', 'cron.schedule' not in open(SQL).read())
    q("select sharp_bot.deliver_mto()")   # no MTO bot key yet
    q("insert into vault.decrypted_secrets values ('sharp_mto_bot_token', 'MTOTOKEN')")

    q("update sharp_bot.config set live = true, beta_only = false")
    member('atp', ['ATP'], chat=101); member('ch', ['Challenger'], chat=102); member('both', ['ATP', 'Challenger'], chat=103)
    member('off', ['ATP', 'Challenger'], on=False, chat=104); member('nolink', ['ATP', 'Challenger'])
    member('paused', ['ATP', 'Challenger'], chat=105, paused=True)
    check('the upsert writes both settings', one("select mto_enabled || ':' || array_to_string(mto_tours, '+') from sharp_bot.members where uid = 'both'") == 'true:ATP+Challenger')
    check('a member with no tours sent gets ATP (the default)', (q("select public.sharp_members_upsert($j$[{\"uid\":\"dflt\",\"mtoEnabled\":true}]$j$::jsonb)", 'service_role'), one("select array_to_string(mto_tours, '+') from sharp_bot.members where uid = 'dflt'"))[1] == 'ATP')

    a1 = mto('ATP'); c1 = mto('Challenger'); old = mto(None)
    # Both members are linked and enabled. The deadline alone must suppress delivery.
    member('ended', ['ATP'], admin=False, chat=990)
    rc, result = q("""select public.sharp_members_upsert('[{"uid":"ended","accessUntil":"2020-01-01T00:00:00Z","mtoEnabled":true,"mtoTours":["ATP"]}]'::jsonb)""", 'service_role')
    check('expired member still linked and enabled before dispatch', rc == 0 and q("select count(*) from sharp_bot.members where uid = 'ended' and access_until < now() and mto_enabled and mto_chat_id = 990")[1] == '1', result)
    n = tick()
    check('no delivery after expiry before a sync', 'ended:' not in got() and q("select count(*) from net.sent where body->>'chat_id' = '990'")[1] == '0')
    q("delete from sharp_bot.members where uid = 'ended'")
    check('ATP to the ATP and both members, Challenger to the Challenger and both members; a row with no tour counts as ATP',
          got() == f'atp:{a1},atp:{old},both:{a1},both:{c1},both:{old},ch:{c1}', got())
    check('…never to a member with alerts off, unlinked or paused', all(u not in got() for u in ('off:', 'nolink:', 'paused:')), got())
    check('the tick says how many', n == '6', n)
    p = json.loads(one("select row_to_json(s) from net.sent s order by id desc limit 1"))
    check('sent through the MTO bot (never the Dropping odds bot) as HTML, to the member\'s MTO chat', p['url'].endswith('/botMTOTOKEN/sendMessage')
          and p['body']['parse_mode'] == 'HTML' and p['body']['chat_id'] in (101, 102, 103), p)
    msg = one(f"select message from sharp_bot.mto_deliveries where archive_id = {c1} limit 1")
    check('the text is the MTO channel\'s own post', msg == one(f"select mto.render(a) from mto.archive a where id = {c1}")
          and msg.startswith('🚨 <b>LIVE · MTO · Casper Ruud</b>'), msg)
    check('queued, with its request id', one("select count(*) from sharp_bot.mto_deliveries where status = 'queued' and net_request_id is not null") == '6')
    sent = one("select count(*) from net.sent"); tick()
    check('a second tick sends nothing again', one("select count(*) from net.sent") == sent and one("select count(*) from sharp_bot.mto_deliveries") == '6')

    d = mto('ATP', dup=a1); h = mto('ATP', scope='held: no api-tennis fixture'); late = mto('ATP', mins_ago=11)
    tick()
    check('a duplicate, a held row and one called 11 min ago are never sent', all(f':{x}' not in got() for x in (d, h, late)), got())
    q("update mto.archive set scope = 'post' where id = " + str(h)); tick()
    check('CONTROL: the held row released by the re-check is sent', f'atp:{h}' in got(), got())

    q("update sharp_bot.config set beta_only = true"); member('atp', ['ATP'], admin=False, chat=101)
    a2 = mto('ATP'); tick()
    check('beta_only: a non-admin gets nothing, an admin does', f'atp:{a2}' not in got() and f'both:{a2}' in got(), got())
    q("update sharp_bot.config set beta_only = false, live = false"); sent = one("select count(*) from net.sent")
    a3 = mto('ATP'); tick()
    check('live off: recorded as not sent, nothing posted', one(f"select string_agg(distinct status, ',') from sharp_bot.mto_deliveries where archive_id = {a3}") == 'not sent: live off'
          and one("select count(*) from net.sent") == sent)
    q("update sharp_bot.config set live = true")
    rc, out = q("delete from sharp_bot.mto_deliveries"); check('the log is append-only', rc != 0, out)
    # own bot (owner 2026-12-09): the Dropping odds chat never gets MTO alerts; no MTO key = nothing sent
    q("update sharp_bot.members set chat_id = 999 where uid = 'nolink'"); a4 = mto('ATP'); tick()
    check('a member linked only to the Dropping odds bot gets no MTO alert', f'nolink:{a4}' not in got(), got())
    q("delete from vault.decrypted_secrets where name = 'sharp_mto_bot_token'"); sent = one("select count(*) from net.sent")
    a5 = mto('ATP'); tick()
    check('no MTO bot key: recorded as not sent, nothing posted (no fallback to the Dropping odds bot)',
          one(f"select string_agg(distinct status, ',') from sharp_bot.mto_deliveries where archive_id = {a5}") == 'not sent: no bot token'
          and one("select count(*) from net.sent") == sent)
    q("insert into vault.decrypted_secrets values ('sharp_mto_bot_token', 'MTOTOKEN')")

    # the MTO bot's own link: /start <code>, /stop, /start, unknown code (sync fetched at once), the Linked message
    def poll(update_id, chat, text):
        rid = 7000 + update_id
        q(f"insert into sharp_bot.mto_tg_requests (id) values ({rid})")
        q(f"""insert into net._http_response (id, status_code, content) values ({rid}, 200, $b${json.dumps({'ok': True, 'result': [
              {'update_id': update_id, 'message': {'chat': {'id': chat, 'type': 'private'}, 'text': text}}]})}$b$)""")
        q("select sharp_bot.mto_tg_poll()")
        return one(f"select body->>'text' from net.sent where body->>'chat_id' = '{chat}' order by id desc limit 1")
    t = poll(1, 901, '/start SFY-NOLINK')
    check('/start <code> to the MTO bot links the MTO chat, not the Dropping odds chat',
          one("select mto_chat_id || ':' || chat_id from sharp_bot.members where uid = 'nolink'") == '901:999', t)
    check('Linked, ATP and Challenger ticked: says so', t.startswith('Linked. MTO alerts are on for ATP and Challenger.'), t)
    last = json.loads(one("select row_to_json(s) from net.sent s where url like '%/sendMessage' order by id desc limit 1"))
    check('…the reply comes from the MTO bot', last['url'].endswith('/botMTOTOKEN/sendMessage'), last)
    t = poll(2, 901, '/stop')
    check('/stop pauses MTO alerts only', t == 'MTO alerts paused. Send /start to resume.'
          and one("select mto_paused || ':' || tg_paused from sharp_bot.members where uid = 'nolink'") == 'true:false', t)
    t = poll(3, 901, '/start')
    check('/start resumes them', t == 'MTO alerts resumed.' and one("select mto_paused::text from sharp_bot.members where uid = 'nolink'") == 'false', t)
    member('atponly', ['ATP'])
    t = poll(4, 902, '/start SFY-ATPONL')
    check('Linked, ATP only: says ATP is on and how to add Challenger', t.startswith('Linked. MTO alerts are on for ATP.') and 'Challenger' in t, t)
    t = poll(5, 903, '/start SFY-ZZZ234')
    check('an unknown code: an answer at once, linked when the code arrives',
          t.startswith('Got it. Linking your Stennisfy account now') and one("select code from sharp_bot.mto_pending_links where chat_id = 903") == 'SFY-ZZZ234', t)
    q("select public.sharp_members_upsert($j$" + json.dumps([{'uid': 'late', 'linkCode': 'SFY-ZZZ234', 'mtoEnabled': True}]) + "$j$::jsonb)", 'service_role')
    q("select sharp_bot.mto_tg_poll()")
    check('…the code arrives: linked on the next poll, no second tap', one("select mto_chat_id from sharp_bot.members where uid = 'late'") == '903')
    out = json.loads(one("select public.sharp_members_upsert('[]'::jsonb)", ) if False else q("select public.sharp_members_upsert('[]'::jsonb)", 'service_role')[1])
    row = [m for m in out['members'] if m['uid'] == 'late'][0]
    check('the sync gets the MTO link state back', row['mtoLinked'] is True and row['mtoPaused'] is False and row['linked'] is False, row)

    # one-time codes + link history + the admin tracker (owner 2026-12-24)
    t = poll(6, 950, '/start SFY-NOLINK')
    check('a used code never links another chat: told to make a new code, the member keeps his chat',
          t.startswith('That code was already used.') and one("select mto_chat_id from sharp_bot.members where uid = 'nolink'") == '901', t)
    q("update sharp_bot.members set mto_paused = true where uid = 'nolink'")
    t = poll(7, 901, '/start SFY-NOLINK')
    check('the chat it linked may send it again: resumed, no second history row', t.startswith('This chat is already linked.')
          and one("select mto_paused::text || ':' || (select count(*) from sharp_bot.links where uid = 'nolink' and bot = 'mto') from sharp_bot.members where uid = 'nolink'") == 'false:1', t)
    q("select public.sharp_members_upsert($j$" + json.dumps([{'uid': 'late', 'linkCode': 'SFY-NEW777', 'mtoEnabled': True}]) + "$j$::jsonb)", 'service_role')
    t = poll(8, 950, '/start SFY-NEW777')
    check('a new code links the new chat once', t.startswith('Linked.') and one("select mto_chat_id from sharp_bot.members where uid = 'late'") == '950', t)
    t = poll(9, 903, '/start SFY-ZZZ234')
    check('the replaced code is dead too', t.startswith('That code was already used.') and one("select mto_chat_id from sharp_bot.members where uid = 'late'") == '950', t)
    rc, out = q("select public.sharp_tracker()", 'service_role'); trk = {m['uid']: m for m in (json.loads(out) if rc == 0 else [])}
    check('tracker: one row per member, link state, links and Telegram accounts in 30 days',
          len(trk) == int(one("select count(*) from sharp_bot.members")) and trk.get('late', {}).get('mtoLinked') is True
          and trk['late']['links30'] == 2 and trk['late']['accounts30'] == 2 and isinstance(trk['late']['sent7'], int), out[-400:])
    check('tracker: a member on two Telegram accounts (one per bot) reads 2', trk.get('nolink', {}).get('accounts30') == 2, trk.get('nolink'))
    check('tracker: no chat id leaves the database', 'chat' not in out.lower(), out[-200:])
    rc, out = q("select public.sharp_tracker()", 'anon'); check('tracker: anon is refused', rc != 0 or 'permission denied' in out, out)

    rc, out = q("select sharp_bot.mto_report(24)"); rep = json.loads(out) if rc == 0 else {}
    check('report: members, linked, deliveries by status', rep.get('members') == 8 and rep.get('linked') == 6 and rep['deliveries'].get('not sent: live off') == 3, out)
finally:
    pg.close()
print(f'\ntest-sharp-mto-sql: {passed} passed, {failed} failed')
sys.exit(1 if failed else 0)
