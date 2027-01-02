#!/usr/bin/env python3
"""Offline harness for ten225-publish-card-state.py.

No network, no database, no secrets. Every case below is a shape that has
already gone wrong somewhere on this issue, or a founder rule that would
otherwise live only in a renderer where it can be forgotten.

Run with -B. macOS caches bytecode OUTSIDE the repo, and a cached .pyc has
served stale code and reported a false pass on this codebase before.
"""
import json
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

P = types.ModuleType('P')
P.__file__ = os.path.join(HERE, 'ten225-publish-card-state.py')
_argv, sys.argv = sys.argv, ['P']
P_SRC = open(P.__file__).read()
exec(compile(P_SRC, P.__file__, 'exec'), P.__dict__)
sys.argv = _argv

from ten225_names import match_key as mk_of  # noqa: E402

FAILED = []


def check(name, cond, detail=''):
    if cond:
        print(f'  ok   {name}')
    else:
        print(f'  FAIL {name} {detail}')
        FAILED.append(name)


# The two fixture tables, in the shape PostgREST returns them (numeric as str).
ODDSPAPI_FX = {
    'id1': {'player1': 'Zverev, Alexander', 'player2': 'Van de Zandschulp, Botic'},
    'id2': {'player1': 'Sinner, Jannik', 'player2': 'Alcaraz, Carlos'},
    'id3': {'player1': 'Fearnley, Jacob', 'player2': 'Norrie, Cameron'},
}
KIBL_FX = {
    '900': {'player1_name': 'Dhakshineswar Suresh', 'player2_name': 'Soonwoo Kwon'},
}
BOARD_FX = {
    'at77': {'p1': 'B. Van De Zandschulp', 'p2': 'A. Zverev'},
}

DAY = '2026-09-17'


def row(**kw):
    r = {'market': 'match winner', 'is_selected': True, 'line': None,
         'id_space': 'oddspapi', 'book': 'bet365', 'source': 'oddspapi',
         'ts_kind': 'book-tick', 'start_ts_source': 'oddspapi', 'label': None,
         'open_price': None, 'open_ts': None, 'open_limit': None,
         'now_price': None, 'now_ts': None,
         'close_price': None, 'close_ts': None}
    r.update(kw)
    return r


def pair(fid, mkey, o1, o2, **kw):
    """Both sides of one fixture, side '1' = player1."""
    a = row(fixture_id=fid, match_key=mkey, side='1',
            open_price=o1, open_ts=f'{DAY}T09:00:00Z', **kw)
    b = row(fixture_id=fid, match_key=mkey, side='2',
            open_price=o2, open_ts=f'{DAY}T09:00:00Z', **kw)
    return [a, b]


print('TEN-225 publish — side identity')
K2 = mk_of(DAY, 'Sinner, Jannik', 'Alcaraz, Carlos')
by, st = P.build(pair('id2', K2, 1.80, 2.05), ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('one match published', len(by) == 1, by)
e = by.get(K2, {})
check("side '1' price lands on player1's surname key",
      e.get('sides', {}).get('sinner', {}).get('open') == 1.80, e)
check("side '2' price lands on player2's surname key",
      e.get('sides', {}).get('alcaraz', {}).get('open') == 2.05, e)

# THE MUTATION THAT MATTERS. If the publisher keyed sides by '1'/'2' instead of
# by surname, this test would pass identically — so it is driven the only way
# that can tell the two apart: swap the FEED's ordering and assert each price
# still follows its own player. A '1'/'2' publisher puts 1.80 on Alcaraz here.
SWAPPED = {'id2': {'player1': 'Alcaraz, Carlos', 'player2': 'Sinner, Jannik'}}
by2, _ = P.build(pair('id2', K2, 1.80, 2.05), SWAPPED, KIBL_FX, BOARD_FX)
s2 = by2.get(K2, {}).get('sides', {})
check('feed order swapped -> prices follow the player, not the slot',
      s2.get('alcaraz', {}).get('open') == 1.80
      and s2.get('sinner', {}).get('open') == 2.05, s2)

print('TEN-225 publish — cross-feed name orderings key to the same match')
# oddspapi writes surname-first, api-tennis writes initial-first, kibl writes a
# single glued string. All three must reach one key or the board never pairs.
KZ = mk_of(DAY, 'Zverev, Alexander', 'Van de Zandschulp, Botic')
check('api-tennis ordering produces the same match_key',
      mk_of(DAY, 'B. Van De Zandschulp', 'A. Zverev') == KZ, KZ)
by3, _ = P.build(pair('id1', KZ, 1.44, 2.80), ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('multi-part surname keys to its last token',
      set(by3.get(KZ, {}).get('sides', {})) == {'zverev', 'zandschulp'},
      by3.get(KZ))

print('TEN-225 publish — founder rule 1b: one-sided close dashes BOTH sides')
rs = pair('id3', mk_of(DAY, 'Fearnley, Jacob', 'Norrie, Cameron'), 1.90, 1.90)
rs[0]['close_price'], rs[0]['close_ts'] = 1.72, f'{DAY}T12:00:00Z'
by4, st4 = P.build(rs, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
sides4 = list(by4.values())[0]['sides'].values()
check('the recorded close is voided', all(s['close'] is None for s in sides4), list(sides4))
check('its timestamp is voided too',
      all(s['closeTs'] is None for s in sides4), list(sides4))
check('and the void is counted, not silent', st4['close_voided_one_sided'] == 1, st4)
check('the Open survives the void',
      all(s['open'] == 1.90 for s in sides4), list(sides4))

# The control. Without it "close is None" passes on a publisher that drops every
# close, and this harness would certify a surface that can never show one.
rs_both = pair('id3', mk_of(DAY, 'Fearnley, Jacob', 'Norrie, Cameron'), 1.90, 1.90)
for r, c in zip(rs_both, (1.72, 2.10)):
    r['close_price'], r['close_ts'] = c, f'{DAY}T12:00:00Z'
by5, st5 = P.build(rs_both, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
sides5 = list(by5.values())[0]['sides']
check('CONTROL: a two-sided close survives',
      sides5['fearnley']['close'] == 1.72 and sides5['norrie']['close'] == 2.10, sides5)
check('CONTROL: nothing was voided', st5['close_voided_one_sided'] == 0, st5)

print('TEN-225 publish — one book per fixture')
mixed = pair('id2', K2, 1.80, 2.05)
mixed[1] = dict(mixed[1], book='sports411', source='kibl')
by6, st6 = P.build(mixed, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('two books under one key publishes nothing', by6 == {}, by6)
check('and is counted as a drop', st6['drop_mixed_book'] == 1, st6)

print('TEN-225 publish — what must never reach the file')
unsel = [dict(r, is_selected=False) for r in pair('id2', K2, 1.80, 2.05)]
by7, st7 = P.build(unsel, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('is_selected=false rows are excluded', by7 == {}, by7)
check('and counted', st7['skip_not_selected'] == 2, st7)

nokey = [dict(r, match_key=None) for r in pair('id2', K2, 1.80, 2.05)]
by8, st8 = P.build(nokey, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('an unpairable row is excluded, never guessed', by8 == {}, by8)
check('and counted', st8['skip_no_match_key'] == 2, st8)

unknown = pair('id_not_in_any_table', K2, 1.80, 2.05)
by9, st9 = P.build(unknown, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('a price we cannot attribute to a player is dropped', by9 == {}, by9)
check('and counted', st9['drop_unresolved_side'] == 1, st9)

# A row whose fixture names disagree with its own match_key: publishing it would
# put a real price under a key no card will ever look up, or worse, under one
# that belongs to a different match.
wrongkey = pair('id2', mk_of(DAY, 'Fearnley, Jacob', 'Norrie, Cameron'), 1.80, 2.05)
by10, st10 = P.build(wrongkey, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('sides that contradict the match_key are dropped', by10 == {}, by10)
check('and counted', st10['drop_side_key_mismatch'] == 1, st10)

print('TEN-225 publish — missing is a dash, never zero')
check('_f(None) is None, not 0.0', P._f(None) is None)
check("_f('') is None, not 0.0", P._f('') is None)
check("_f of a PostgREST numeric string parses", P._f('1.80') == 1.80)
check('_f(0) stays 0 (a real zero limit is not absence)', P._f(0) == 0.0)
# Regression for a LIVE defect: the deployed file shipped `now: 0` on BOTH sides
# of a fixture on that day's board, and every downstream reader tests `!= null`.
# _px is the price-only coercion; _f stays loose because it also does open_limit.
check('_px(0) is None — a feed zero means "not priced", which is a dash',
      P._px(0) is None, P._px(0))
check("...and the string '0' too (PostgREST serialises numeric as a STRING)",
      P._px('0') is None, P._px('0'))
check('_px of a negative is rejected on the same ground', P._px(-1.5) is None)
check('_px leaves a real price alone', P._px('1.44') == 1.44)
check('_px(None) / _px("") stay absent', P._px(None) is None and P._px('') is None)
check('the three PRICE columns go through _px, and open_limit does NOT — one '
      'function cannot hold both rules',
      "_px(r.get('open_price'))" in P_SRC and "_px(r.get('now_price'))" in P_SRC
      and "_px(r.get('close_price'))" in P_SRC and "_f(r.get('open_limit'))" in P_SRC)

print('TEN-225 publish — kibl id space')
KK = mk_of(DAY, 'Dhakshineswar Suresh', 'Soonwoo Kwon')
kr = pair('900', KK, 2.40, 1.55, id_space='kibl', book='sports411',
          source='kibl', ts_kind='vendor-insert')
by11, _ = P.build(kr, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
ke = by11.get(KK, {})
check('a kibl fixture resolves its two sides',
      ke.get('sides', {}).get('suresh', {}).get('open') == 2.40
      and ke.get('sides', {}).get('kwon', {}).get('open') == 1.55, ke)
check('and carries its own book, not bet365', ke.get('book') == 'sports411', ke)
check('and is labelled vendor-insert time', ke.get('tsKind') == 'vendor-insert', ke)

print('TEN-225 publish — the api-tennis fallback carries its label')
at = pair('at77', mk_of(DAY, 'B. Van De Zandschulp', 'A. Zverev'), 2.80, 1.44,
          id_space='api-tennis', source='api-tennis', ts_kind='sighting',
          label='last seen', start_ts_source='none')
by12, _ = P.build(at, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
e12 = list(by12.values())[0]
check("the fallback publishes label 'last seen'", e12.get('label') == 'last seen', e12)
check('a non-fallback row publishes no label', 'label' not in e, e)

print('TEN-225 publish — board coverage counts the board, not the archive')
board = [
    {'id': 'at77', 'date': DAY, 'p1': 'A. Zverev', 'p2': 'B. Van De Zandschulp'},
    {'id': 'x1', 'date': DAY, 'p1': 'J. Sinner', 'p2': 'C. Alcaraz',
     'finalScore': {'winner': 'p1'}},
    {'id': 'x2', 'date': DAY, 'p1': 'N. Djokovic', 'p2': 'D. Medvedev'},
]
allby = {}
allby.update(by3)   # zverev / zandschulp, open both sides
allby.update(by5)   # fearnley / norrie — not on this board
allby.update(by)    # sinner / alcaraz, open both sides
cov = P.board_coverage(board, allby)
check('an upcoming board match is matched across name orderings',
      cov['board_upcoming_covered'] == 1, cov)
check('a completed board match is counted in its own bucket',
      cov['board_completed_covered'] == 1, cov)
check('an uncovered board match is counted, not ignored',
      cov['board_upcoming_uncovered'] == 1, cov)
check('an archive match that is not on the board adds no coverage',
      cov['board_upcoming_covered'] + cov['board_completed_covered'] == 2, cov)

print('TEN-225 publish — the renderable window')
# MEASURED on run 35300413547: publishing the whole archive produced a
# 4,950,429-byte file for a board of 75 matches, 12,768 of whose entries no
# surface could reach. The window is the fix; these lock it.
wb = [{'id': 'a', 'date': '2026-09-16', 'p1': 'x', 'p2': 'y'},
      {'id': 'b', 'date': '2026-09-19', 'p1': 'x', 'p2': 'y'}]
lo, hi = P.board_window(wb, margin_days=7)
check('the window spans the board plus the margin, both ends',
      (lo, hi) == ('2026-09-09', '2026-09-26'), (lo, hi))
check('an empty board yields no window rather than a guessed one',
      P.board_window([]) == (None, None), P.board_window([]))

inw = pair('id2', K2, 1.80, 2.05)                                   # 2026-09-17
old = pair('id3', mk_of('2024-01-04', 'Fearnley, Jacob', 'Norrie, Cameron'), 1.9, 1.9)
by13, st13 = P.build(inw + old, ODDSPAPI_FX, KIBL_FX, BOARD_FX,
                     window=('2026-09-10', '2026-09-24'))
check('a match inside the window is published', K2 in by13, list(by13))
check('a match outside it is not', len(by13) == 1, list(by13))
check('and the withholding is counted, not silent',
      st13['skip_outside_board_window'] == 2, st13)
by14, st14 = P.build(inw + old, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('CONTROL: with no window, both are published', len(by14) == 2, list(by14))
check('CONTROL: and nothing is withheld',
      st14['skip_outside_board_window'] == 0, st14)

# ── TEN-253 ruling 2: the within-60 flag travels WITH the close ──────────────
_w = pair('id2', K2, 1.80, 2.05)
for _r, _c in zip(_w, (1.70, 2.20)):
    _r.update(close_price=_c, close_ts='2026-09-17T11:00:00Z', start_ts='2026-09-17T11:30:00Z',
              close_within_60=False)
_bw, _sw = P.build(_w, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
_e = _bw.get(K2, {})
check('an OLDER close is published (shown), not dropped',
      _e.get('sides', {}).get('sinner', {}).get('close') == 1.70, _e)
check('...carrying closeW60 = false on every side',
      all(v.get('closeW60') is False for v in _e.get('sides', {}).values()), _e)
check('...and the start it was cut at, so the hover can state its age',
      _e.get('startTs') == '2026-09-17T11:30:00Z', _e)
check('...and it counts as an OLDER close in the stats', _sw['with_close_both_older'] == 1, _sw)
for _r in _w:
    _r['close_within_60'] = True
_bw2, _ = P.build(_w, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('a within-60 close publishes closeW60 = true',
      all(v.get('closeW60') is True for v in _bw2[K2]['sides'].values()))
_w[1].update(close_price=None, close_ts=None, close_within_60=None)
_bw3, _ = P.build(_w, ODDSPAPI_FX, KIBL_FX, BOARD_FX)
check('a one-sided close is voided on both sides, flag and all',
      all(v.get('close') is None and 'closeW60' not in v for v in _bw3[K2]['sides'].values()))

# founder ruling 2026-11-01: post-match re-verification — a real close is never overwritten; after 3 days a match is final
def _e(start, close_ts, close=1.9, src='api-tennis-live'):
    return {'book': 'bet105', 'source': 'kibl', 'startTsSource': src, 'startTs': start, 'closeTsKind': 'sighting',
            'sides': {'a': {'open': 1.8, 'close': close, 'closeTs': close_ts}, 'b': {'open': 2.0, 'close': 2.0 if close else None, 'closeTs': close_ts}}}
_none = lambda: {'book': 'bet105', 'source': 'kibl', 'startTsSource': 'none', 'sides': {'a': {'open': 1.8, 'close': None, 'closeTs': None}, 'b': {'open': 2.0, 'close': None, 'closeTs': None}}}
check('real_close: both sides seen 4 min before a verified start', P.real_close(_e('2026-10-31T14:09:21Z', '2026-10-31T14:05:21Z')))
check('real_close: a sighting 6 min before is not real (300 s)', not P.real_close(_e('2026-10-31T14:09:21Z', '2026-10-31T14:03:21Z')))
check('real_close: no verified start is not real', not P.real_close(_e('2026-10-31T14:09:21Z', '2026-10-31T14:08:21Z', src='none')))
prev = {'2026-10-31|a|b': _e('2026-10-31T14:09:21Z', '2026-10-31T14:06:00Z'), '2026-10-25|a|b': _none(), '2026-10-31|c|d': _none()}
cur = {'2026-10-31|a|b': _none(), '2026-10-25|a|b': _e('2026-10-25T10:00:00Z', '2026-10-25T09:58:00Z'), '2026-10-31|c|d': _e('2026-10-31T16:12:36Z', '2026-10-31T16:10:00Z')}
_st = P.carry_over(cur, prev, '2026-11-01', ('2026-10-20', '2026-11-08'))
check('a published real close is never dashed by a later run', P.real_close(cur['2026-10-31|a|b']) and cur['2026-10-31|a|b']['sides']['a']['close'] == 1.9, cur['2026-10-31|a|b'])
check('a match more than 3 days old is final: a close found now does not replace its dash', not P.real_close(cur['2026-10-25|a|b']) and cur['2026-10-25|a|b']['sides']['a']['close'] is None, cur['2026-10-25|a|b'])
check('within 3 days a dash is recovered (counted)', P.real_close(cur['2026-10-31|c|d']) and _st['real_close_new_or_recovered'] == 1, dict(_st))
cur2 = {}
P.carry_over(cur2, prev, '2026-11-01', ('2026-10-20', '2026-11-08'))
check('a real close whose entry left the build is restored whole', P.real_close(cur2.get('2026-10-31|a|b')))
cur3 = {'2026-10-31|a|b': _e('2026-10-31T14:09:21Z', '2026-10-31T14:07:00Z', close=1.7)}
P.carry_over(cur3, prev, '2026-11-01', ('2026-10-20', '2026-11-08'))
check('a different later close never overwrites a published real one', cur3['2026-10-31|a|b']['sides']['a']['close'] == 1.9)
_src = open(P.__file__).read()
check('main() guards the projection with carry_over before publishing, and refuses when the old file is unreadable',
      'cst = carry_over(by_key, prev, today, window)' in _src and 'no real close can be guarded this run; not publishing' in _src)

# Previously a bogus switch had zero lag against itself and was kept forever.
key = '2027-01-02|cobolli|rune'
flip = {'event_date': '2027-01-02', 'first_player': 'F. Cobolli', 'second_player': 'H. Rune',
        'play_seen_at': '2027-01-02T04:49:35Z'}
def switch_entry(at):
    e = _e(at, at, src='bet105-switch')
    e['sides'] = dict(zip(('cobolli', 'rune'), e['sides'].values()))
    return e

stale = switch_entry('2026-12-31T23:36:47Z')
ok = switch_entry('2027-01-02T04:44:35Z')
before = {key: stale}
after = {key: ok}
checked = P.check_switches(after, before, [flip])
P.carry_over(after, before, '2027-01-10')
check('stale switch cannot override a corrected close even after the freeze',
      checked['invalid_switch_previous'] == 1 and after[key] == ok and P.real_close(ok)
      and ok['startTs'] == '2027-01-02T04:44:35Z' and not before)
before = {key: stale}
after = {}
P.check_switches(after, before, [flip])
P.carry_over(after, before, '2027-01-02')
check('missing entry cannot resurrect stale close', not after)
after = {key: switch_entry('2027-01-02T04:44:34Z')}
P.check_switches(after, {}, [dict(flip, event_date='2027-01-01')])
check('301s on adjacent day: void stale current pair and timestamp but retain Open',
      all(s['close'] is None and s['closeTs'] is None and s['open'] for s in after[key]['sides'].values())
      and 'startTs' not in after[key])
before = {key: stale}
P.check_switches({}, before, [flip, flip])
check('ambiguous evidence does not rewrite history', key in before)
check('no extra read without switches', P.read_switch_flips('', '', {}, {}) == [])
check('new and carried clocks checked before the freeze',
      _src.index('st.update(check_switches(') < _src.index('cst = carry_over('))

print()
if FAILED:
    print(f'FAILED {len(FAILED)}: {", ".join(FAILED)}')
    sys.exit(1)
