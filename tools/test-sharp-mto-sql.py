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
    ('a paused member is sent to', "x.chat_id is not null and not x.tg_paused", "x.chat_id is not null"),
    ('sent twice', "and not exists (select 1 from sharp_bot.mto_deliveries d where d.archive_id = a.id and d.uid = x.uid)", ''),
    ('sent while live is off', "rid := case when cfg.live then sharp_bot.tg_send_html(m.chat_id, msg) end;", "rid := sharp_bot.tg_send_html(m.chat_id, msg);"),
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
    if chat: q(f"update sharp_bot.members set chat_id = {chat}, tg_paused = {str(paused).lower()} where uid = '{uid}'")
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

    q("update sharp_bot.config set live = true, beta_only = false")
    member('atp', ['ATP'], chat=101); member('ch', ['Challenger'], chat=102); member('both', ['ATP', 'Challenger'], chat=103)
    member('off', ['ATP', 'Challenger'], on=False, chat=104); member('nolink', ['ATP', 'Challenger'])
    member('paused', ['ATP', 'Challenger'], chat=105, paused=True)
    check('the upsert writes both settings', one("select mto_enabled || ':' || array_to_string(mto_tours, '+') from sharp_bot.members where uid = 'both'") == 'true:ATP+Challenger')
    check('a member with no tours sent gets ATP (the default)', (q("select public.sharp_members_upsert($j$[{\"uid\":\"dflt\",\"mtoEnabled\":true}]$j$::jsonb)", 'service_role'), one("select array_to_string(mto_tours, '+') from sharp_bot.members where uid = 'dflt'"))[1] == 'ATP')

    a1 = mto('ATP'); c1 = mto('Challenger'); old = mto(None)
    n = tick()
    check('ATP to the ATP and both members, Challenger to the Challenger and both members; a row with no tour counts as ATP',
          got() == f'atp:{a1},atp:{old},both:{a1},both:{c1},both:{old},ch:{c1}', got())
    check('…never to a member with alerts off, unlinked or paused', all(u not in got() for u in ('off:', 'nolink:', 'paused:')), got())
    check('the tick says how many', n == '6', n)
    p = json.loads(one("select row_to_json(s) from net.sent s order by id desc limit 1"))
    check('sent through the alerts bot as HTML, to the member\'s chat', p['url'].endswith('/botTESTTOKEN/sendMessage')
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
    rc, out = q("select sharp_bot.mto_report(24)"); rep = json.loads(out) if rc == 0 else {}
    check('report: members, linked, deliveries by status', rep.get('members') == 6 and rep.get('linked') == 3 and rep['deliveries'].get('not sent: live off') == 3, out)
finally:
    pg.close()
print(f'\ntest-sharp-mto-sql: {passed} passed, {failed} failed')
sys.exit(1 if failed else 0)
