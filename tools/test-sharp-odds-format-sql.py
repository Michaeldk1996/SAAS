#!/usr/bin/env python3
"""Telegram prices in the member's odds format (owner 2026-12-09) on a REAL throwaway Postgres.

sharp_bot.px(price, format) (tools/sharp-drops.sql) must print exactly what the member's dashboard prints
(auth.js Stennisfy.formatOdds): every price 1.001-1.099 and 1.10-30.00, fractional and American, plus decimal and an
unknown format unchanged. The Sharp drops message passes the member's format to every price. CONTROL: a ladder with
11/8 removed gives 2.37 another fraction, so the comparison can fail.
No Postgres binaries on this machine -> SKIP out loud (never a pass); CI runners carry them."""
import os, sys, re, json, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _pinarch_pg import PG
HERE = os.path.dirname(os.path.abspath(__file__))
SQL = open(os.path.join(HERE, 'sharp-drops.sql')).read()
passed = failed = 0
def check(name, ok, detail=''):
    global passed, failed
    if ok: passed += 1; print('  PASS ', name)
    else: failed += 1; print('  FAIL ', name, '\n       ', str(detail)[-600:])
def fn(name):
    a = SQL.index(f'create or replace function {name}'); b = SQL.index('$$;', SQL.index('$$', SQL.index(' as $$', a) + 4) - 1)
    return SQL[a:b + 3]

render = fn('sharp_bot.render(')
check('the Sharp drops message prints every price in the member\'s format',
      render.count('sharp_bot.px(') == 5 and render.count(', m.odds_format)') == 5, render)

prices = [round(1 + i / 1000, 3) for i in range(1, 100)] + [round(1.10 + i / 100, 2) for i in range(0, 2891)]
js = r"""
const fs = require('fs'), vm = require('vm');
const win = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { createElement: () => ({}), head: { appendChild() {} } } };
win.window = win; try { vm.runInNewContext(fs.readFileSync(process.argv[1], 'utf8'), Object.assign(win, { Intl, Promise, setTimeout, console })); } catch (e) {}
const P = JSON.parse(process.argv[2]); console.log(JSON.stringify(P.map(p => [win.Stennisfy.formatOdds(p, 'fractional'), win.Stennisfy.formatOdds(p, 'american')])));
"""
want = json.loads(subprocess.run(['node', '-e', js, os.path.join(HERE, '..', 'auth.js'), json.dumps(prices)],
                                 capture_output=True, text=True, check=True).stdout)

pg = PG()
if not pg.available():
    print(f'SKIP  test-sharp-odds-format-sql: {pg.why} — NOT A PASS (the code gate runs it)'); sys.exit(0)
q = pg.q
try:
    rc, out = q('create schema sharp_bot;\n' + fn('sharp_bot.px(p numeric) ') + '\n' + fn('sharp_bot.px(p numeric, p_fmt text)'))
    check('the two px functions apply', rc == 0, out)
    def sql_all(src_extra=''):
        arr = 'array[' + ','.join(str(p) for p in prices) + ']::numeric[]'
        rc, out = q(f"select string_agg(sharp_bot.px(p, 'fractional') || '|' || sharp_bot.px(p, 'american'), ';' order by i) "
                    f"from unnest({arr}) with ordinality u(p, i)")
        return [x.split('|') for x in out.strip().split(';')]
    got = sql_all()
    bad = [(p, g, w) for p, g, w in zip(prices, got, want) if g != w]
    check(f'fractional and American match the dashboard on all {len(prices)} prices', not bad and len(got) == len(prices), bad[:8])
    rc, out = q("select sharp_bot.px(1.7, 'decimal') || ' ' || sharp_bot.px(1.7, 'hex') || ' ' || sharp_bot.px(1.7, null) || ' ' || "
                "coalesce(sharp_bot.px(null, 'fractional'), 'null')")
    check('decimal, an unknown format and no format print 1.70; no price stays empty', out == '1.70 1.70 1.70 null', out)
    rc, out = q("select sharp_bot.px(2.0, 'fractional') || ' ' || sharp_bot.px(1.70, 'american') || ' ' || sharp_bot.px(2.37, 'fractional')")
    check('Evs, a true minus (−143), a bookmaker price (11/8)', out == 'Evs −143 11/8', out)
    q(fn('sharp_bot.px(p numeric, p_fmt text)').replace(",11/8,", ","))
    rc, out = q("select sharp_bot.px(2.37, 'fractional')")
    check('CONTROL: without 11/8 on the ladder 2.37 is no longer 11/8', out != '11/8', out)
finally:
    pg.close()
print(f'\n{passed} passed, {failed} failed')
sys.exit(1 if failed else 0)
