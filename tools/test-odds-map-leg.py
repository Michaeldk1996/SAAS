#!/usr/bin/env python3
"""The Oddspapi fixture map keeps itself current (founder 2026-12-11).

The 27 Oct switch-off of the billed bet365 NOW leg also stopped odds-fixture-map.json's only
writer (refresh-odds.py fixture_map()), so the free 15-min Pinnacle sweep skipped every new
board match for six weeks. These checks fail if the map step goes off again with the bet365
call, if the bet365 call comes back, or if the map step spends past the daily budget gate.
"""
import importlib.util, json, os, re, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAILED = []


def check(name, ok):
    print(('ok   ' if ok else 'FAIL ') + name)
    if not ok:
        FAILED.append(name)


# --- 1. the loop: the metered block runs, and only as --map-only ----------------------
loop = open(os.path.join(ROOT, 'odds-capture-loop.sh')).read()
calls = re.findall(r'python3 refresh-odds\.py[^\n]*', loop)
check('the loop runs refresh-odds.py', bool(calls))
check('every refresh-odds.py call is --map-only (bet365 NOW leg stays off, 27 Oct)',
      bool(calls) and all('--map-only' in c for c in calls))
block = loop[:loop.find('python3 refresh-odds.py')]
last_if = block.rfind('\n  if ')
check('the map step is not switched off (no `if false` guarding it)',
      last_if >= 0 and 'if false' not in block[last_if:])
check('the map step still goes through the 55-min spend guard',
      'metered-spend-guard.py' in block[last_if:])


# --- 2. the script: --map-only maps, never calls the odds endpoint --------------------
spec = importlib.util.spec_from_file_location('ro', os.path.join(ROOT, 'refresh-odds.py'))
ro = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ro)


def run(allow, mutate=None):
    tmp = tempfile.mkdtemp()
    matches = [{'id': 'upcoming-999', 'date': '2026-12-11', 'time': '14:00',
                'p1': 'M. Landaluce', 'p2': 'D. Blanch'}]
    mp, fp, sp = (os.path.join(tmp, n) for n in ('matches.json', 'map.json', 'marker.json'))
    json.dump(matches, open(mp, 'w'))
    paths = []

    def api_get(path, params, key):
        paths.append(path)
        if path == '/v4/fixtures':
            return [{'fixtureId': 'id-1', 'tournamentId': 7, 'startTime': '2026-12-11T13:00:00Z',
                     'participant1Name': 'Landaluce, Martin', 'participant2Name': 'Blanch, Darwin'}], None
        return [], None

    saved = {k: getattr(ro, k) for k in ('read_key', 'api_get', 'MATCHES', 'FIXTURE_MAP_FILE',
                                         'SPEND_MARKER_FILE', 'MAP_ONLY', '_budget_allows')}
    alerts = ro.bsp_alerts.active_subscription
    aq = ro.bsp_alerts.alert_quota
    try:
        ro.read_key = lambda: 'stub'
        ro.api_get = api_get
        ro.MATCHES, ro.FIXTURE_MAP_FILE, ro.SPEND_MARKER_FILE = mp, fp, sp
        ro.MAP_ONLY = True
        ro._budget_allows = lambda units=1: allow
        ro.bsp_alerts.active_subscription = lambda key: {'request_count': 100}
        ro.bsp_alerts.alert_quota = lambda *a, **k: None
        if mutate:
            mutate(ro)
        ro.main()
    finally:
        for k, v in saved.items():
            setattr(ro, k, v)
        ro.bsp_alerts.active_subscription = alerts
        ro.bsp_alerts.alert_quota = aq
    by_key = (json.load(open(fp)) if os.path.exists(fp) else {}).get('byKey', {})
    return paths, by_key, json.load(open(mp))


paths, by_key, after = run(allow=True)
check('--map-only spends exactly one /v4/fixtures call', paths == ['/v4/fixtures'])
check('--map-only never calls /v4/odds-by-tournaments', '/v4/odds-by-tournaments' not in paths)
check('the new board match lands in the map with its fixtureId',
      (by_key.get('999') or {}).get('fixtureId') == 'id-1')
check('--map-only leaves matches.json untouched', 'odds' not in after[0] and 'bet365Now' not in after[0])

paths, by_key, _ = run(allow=False)
check('budget gate says no -> no billable call', paths == [])

# Mutation control: with the map-only exit removed the same run reaches the bet365 call.
paths, _, _ = run(allow=True, mutate=lambda m: setattr(m, 'MAP_ONLY', False))
check('control: without --map-only the bet365 odds call would be made',
      '/v4/odds-by-tournaments' in paths)

if FAILED:
    print(f'{len(FAILED)} check(s) failed')
    sys.exit(1)
print('all map-leg checks passed')
