#!/usr/bin/env python3
"""Member sync trigger (tools/sharp-sync-pinger.sql) on a REAL throwaway Postgres — rules: .claude/rules/sharp-drops.md
"Member sync trigger". Applies sharp-drops.sql and the pinger (twice: idempotent) on the Sharp drops suite's stubs and checks:
one call = one POST to sharp-drops.yml's dispatches with ref main and mode sync, the Vault token as Bearer, logged with
its request id; no token = nothing sent, logged 'skipped'; the report counts GitHub's answers; the file schedules nothing.
No Postgres binaries on this machine -> SKIP out loud (never a pass); CI runners carry them."""
import os, sys, re, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _pinarch_pg import PG
HERE = os.path.dirname(os.path.abspath(__file__))
SQL = os.path.join(HERE, 'sharp-sync-pinger.sql')

pg = PG()
if not pg.available():
    print(f'SKIP  test-sharp-sync-pinger-sql: {pg.why} — NOT A PASS (the code gate runs it)'); sys.exit(0)
q = pg.q
passed = failed = 0
def check(name, ok, detail=''):
    global passed, failed
    if ok: passed += 1; print('  PASS ', name)
    else: failed += 1; print('  FAIL ', name, '\n       ', str(detail)[-600:])
def one(sql): return q(sql)[1].strip()
stub = re.search(r'\nSTUB = """(.*?)"""', open(os.path.join(HERE, 'test-sharp-drops-sql.py')).read(), re.S).group(1)

try:
    pg.roles()
    rc, out = q(stub); check('stubs of the Sharp drops suite', rc == 0, out)
    rc, err = pg.file(os.path.join(HERE, 'sharp-drops.sql')); check('sharp-drops.sql applies', rc == 0, err)
    for i in (1, 2):
        rc, err = pg.file(SQL); check(f'sharp-sync-pinger.sql applies (pass {i})', rc == 0, err)
    check('the file schedules nothing', 'cron.schedule' not in open(SQL).read())

    out = one("select sharp_bot.dispatch_sync()")
    check('no token: nothing sent, logged as skipped', out.startswith('skipped') and one("select count(*) from net.sent") == '0'
          and one("select note from sharp_bot.sync_dispatch_log") == 'skipped: no vault secret', out)

    q("insert into vault.decrypted_secrets values ('gh_postmatch_dispatch_pat', ' PAT123 ')")
    out = one("select sharp_bot.dispatch_sync()")
    p = json.loads(one("select row_to_json(s) from net.sent s order by id desc limit 1"))
    check('one POST to sharp-drops.yml dispatches, ref main, mode sync',
          p['url'] == 'https://api.github.com/repos/Michaeldk1996/SAAS/actions/workflows/sharp-drops.yml/dispatches'
          and p['body'] == {'ref': 'main', 'inputs': {'mode': 'sync'}}, p)
    check('logged with its request id', one(f"select count(*) from sharp_bot.sync_dispatch_log where request_id = {p['id']}") == '1', out)
    rc, src = 0, open(SQL).read()
    check('the token is sent trimmed as Bearer', "'Bearer ' || pat" in src and 'btrim(decrypted_secret)' in src)

    q(f"insert into net._http_response (id, status_code) values ({p['id']}, 204)")
    one("select sharp_bot.dispatch_sync()")
    rep = json.loads(one("select sharp_bot.sync_dispatch_report()"))
    check('report: accepted, waiting and skipped counted', rep == {'204': 1, 'no answer yet': 1, 'skipped: no vault secret': 1}, rep)
    q("update sharp_bot.sync_dispatch_log set sent_at = now() - interval '8 days' where request_id is null")
    one("select sharp_bot.dispatch_sync()")
    check('rows older than 7 days are pruned', one("select count(*) from sharp_bot.sync_dispatch_log where request_id is null") == '0')

    # /start with a code the sync has not copied yet (owner 2026-12-09): an answer at once, and the sync is fetched now
    DISPATCH = "url like '%/sharp-drops.yml/dispatches'"
    q("update sharp_bot.sync_dispatch_log set sent_at = now() - interval '1 minute'")
    def poll(update_id, chat, text):
        rid = 9000 + update_id
        q(f"insert into sharp_bot.tg_requests (id) values ({rid})")
        q(f"""insert into net._http_response (id, status_code, content) values ({rid}, 200, $b${json.dumps({'ok': True, 'result': [
              {'update_id': update_id, 'message': {'chat': {'id': chat, 'type': 'private'}, 'text': text}}]})}$b$)""")
        return one("select sharp_bot.tg_poll()")
    before = int(one(f"select count(*) from net.sent where {DISPATCH}"))
    poll(1, 701, '/start SFY-NEW234')
    reply = one("select body->>'text' from net.sent where body->>'chat_id' = '701' order by id desc limit 1")
    check('an unknown code gets an answer at once: linking now, about a minute', reply.startswith('Got it. Linking your Stennisfy account now'), reply)
    check('…and the sync is dispatched right away', int(one(f"select count(*) from net.sent where {DISPATCH}")) == before + 1)
    poll(2, 702, '/start SFY-TWO234')
    check('a second unknown code within 20 s does not dispatch again', int(one(f"select count(*) from net.sent where {DISPATCH}")) == before + 1)

    # the Linked message says what is on (MTO alerts start on, ATP only) and where to add Challenger
    def linked(uid, chat, tours, on=True):
        q("select public.sharp_members_upsert($j$" + json.dumps([{'uid': uid, 'name': uid, 'admin': False, 'mtoEnabled': on, 'mtoTours': tours}]) + "$j$::jsonb)", 'service_role')
        q(f"select sharp_bot.link_chat({chat}, '{uid}')")
        return one(f"select body->>'text' from net.sent where body->>'chat_id' = '{chat}' order by id desc limit 1")
    t = linked('atp', 801, ['ATP'])
    check('Linked, ATP only: says ATP is on and how to add Challenger', t.startswith('Linked. MTO alerts are on for ATP.') and 'Challenger' in t and 'Account settings' in t, t)
    t = linked('both', 802, ['ATP', 'Challenger'])
    check('Linked, both: says ATP and Challenger', t.startswith('Linked. MTO alerts are on for ATP and Challenger.'), t)
    t = linked('off', 803, ['ATP'], on=False)
    check('Linked, MTO off: the general message', t.startswith('Linked. You will get the Stennisfy alerts you switched on'), t)
finally:
    pg.close()
print(f'\ntest-sharp-sync-pinger-sql: {passed} passed, {failed} failed')
sys.exit(1 if failed else 0)
