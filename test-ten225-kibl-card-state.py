#!/usr/bin/env python3
"""TEN-225 / TEN-232 — offline harness for the Kibl card path.

No network, no Supabase, no Kibl. Runs as a fail-closed gate BEFORE the filler
touches the instance.

WHAT IS LOCKED HERE — five things, each of which reaches a rendered price if it
is wrong:

  1. THE OPEN RULE. Only a row Kibl itself flagged `is_opener` can be an Open.
     Our earliest sighting is not the book's opener, and the whole point of the
     Kibl source is that its opener is a real one.
  2. THE CLOSE CUTOFF. Strictly before the resolved start, and the resolved start
     is never Kibl's scheduled_start. This is the in-play-price-as-close trap.
  3. THE 21-DAY LIMB IS INAPPLICABLE HERE, and the replacement is the LAG limb,
     not "no test". The failure this guards is the opposite of the usual one:
     transplanting judge_close() would mark every correct close unreliable and
     report zero coverage on a green run.
  4. THE BOOK-PRIORITY SELECTION. Lowest rank wins, per match_key — never per
     fixture_id, which the three sources do not share.
  5. NAME-KEY DRIFT. ten225_names.name_key must agree with the live
     line-summary loader's name_key over the corpus that found the original bug.

MUTATION CONTROL — 8 run, 8 CAUGHT, control green before and after. Re-run
after editing any of the three files, with `python3 -B`:

  a. open_of() accepts any row, not just is_opener          RED (open rule)
  b. close_of() uses <= instead of <                        RED (in-play close)
  d. judge_close_live() drops the lag test                  RED (stale close)
  e. select_winners() keys on fixture_id, not match_key     RED (no demotion)
  f. select_winners() selects rows with no match_key        RED (unjoinable row)
  g. side_label() maps side_id 2 -> '1'                     RED (orientation)
  h. name_key() takes the longest token, not the last       RED (matcher drift)
  i. split_kibl_fixture_name() accepts doubles              RED (wrong card)
  j. BOOK moves to bet105 while the id stays 43             RED (mislabel)
  k. the entitlement tie-break ignores BOOK                 RED (coin toss)

A harness that has never been shown to fail proves nothing, which is why the
list is the record of an actual run and not a plan.
"""
import os
import sys
import types
import re

HERE = os.path.dirname(os.path.abspath(__file__))
# STALE-BYTECODE GUARD — macOS caches .pyc outside the repo keyed on
# (mtime, size); a same-size restore inside one second serves the MUTANT's
# bytecode and the harness reports a FALSE PASS.
sys.dont_write_bytecode = True

K = types.ModuleType('K')
K.__file__ = os.path.join(HERE, 'ten225-kibl-card-state.py')
sys.argv = ['K']
exec(compile(open(K.__file__).read(), K.__file__, 'exec'), K.__dict__)

import ten225_names as N  # noqa: E402

FAILED = []


def check(name, cond, detail=''):
    if cond:
        print(f'  ok   {name}')
    else:
        print(f'  FAIL {name} {detail}')
        FAILED.append(name)


def obs(price, inserted_on, opener=False, observed_at='2026-09-18T00:00:00Z',
        **kw):
    d = {'price_decimal': price, 'inserted_on': inserted_on,
         'is_opener': opener, 'observed_at': observed_at,
         'market_type_id': 1, 'segment_id': 1, 'betting_type_id': 1,
         'is_live': False, 'side_id': 2, 'fixture_participant_id': 1,
         'max_limit': 0.0,
         # TEN-253: only a row Kibl marks CURRENT can be a Close, so the
         # ordinary fixture is current; the superseded cases say so explicitly.
         'is_current': True}
    d.update(kw)
    return d


T = '2026-09-18T%02d:%02d:00Z'


# --------------------------------------------------------------- market filter
print('is_match_winner — the three ids, not one')
check('moneyline / full game / prematch passes', K.is_match_winner(obs(2.0, T % (1, 0))))
check('a SET-segment moneyline is rejected (pricing a set winner as the match '
      'winner renders as a perfectly plausible number)',
      not K.is_match_winner(obs(2.0, T % (1, 0), segment_id=5)))
check('a spread is rejected', not K.is_match_winner(obs(2.0, T % (1, 0), market_type_id=2)))
check('a live row is rejected even at betting_type 1',
      not K.is_match_winner(obs(2.0, T % (1, 0), is_live=True)))
check('live fluid (betting_type 3, the id the swagger gets wrong) is rejected',
      not K.is_match_winner(obs(2.0, T % (1, 0), betting_type_id=3)))


# ------------------------------------------------------------------- the Open
print('\nopen_of — only the book\'s own opener')
o = [obs(2.5, T % (9, 0)), obs(2.2, T % (8, 0), opener=True), obs(2.4, T % (10, 0))]
p, ts, why, seen = K.open_of(o)
check('the is_opener row wins, whatever we saw first', p == 2.2, p)
check('...stamped with ITS inserted_on', ts == T % (8, 0), ts)
check('...and no reason', why is None)
# FOUNDER RULING 2026-09-18 09:33Z item 3 — the Open now carries OUR sweep clock
# in its own return value, so a downstream 0% rests on two observations rather
# than on two fields of one row.
check('...and OUR observation clock, separately from the price\'s own',
      seen == '2026-09-18T00:00:00Z', seen)
p2, _, _, seen2 = K.open_of([obs(2.2, T % (8, 0), opener=True, observed_at='2026-09-18T09:00:00Z'),
                             obs(2.2, T % (8, 0), opener=True, observed_at='2026-09-18T07:00:00Z')])
check('the EARLIEST sweep that saw the opener wins — a re-served opener must '
      'not drift its own first-seen forward', seen2 == '2026-09-18T07:00:00Z', seen2)
p3, _, _, seen3 = K.open_of([obs(2.2, T % (8, 0), opener=True, observed_at=None)])
check('no sweep clock on the row -> None, never the price\'s clock borrowed',
      p3 == 2.2 and seen3 is None, seen3)

p, ts, why, _ = K.open_of([obs(2.5, T % (9, 0)), obs(2.4, T % (10, 0))])
check('NO opener row -> no Open. Our earliest sighting is not the book\'s '
      'opener and stamping it "Open" would be the approximation the standing '
      'rules forbid', p is None and ts is None)
check('...with the reason carried', why == 'no_opener_row', why)

p, _, why, _ = K.open_of([obs(2.2, T % (8, 0), opener=True),
                          obs(2.9, T % (8, 0), opener=True)])
check('two openers at ONE instant disagreeing on price drops on ambiguity',
      p is None and why == 'ambiguous_opener', why)

p, _, _, _ = K.open_of([obs(2.2, T % (8, 0), opener=True),
                        obs(2.9, T % (9, 0), opener=True)])
check('two openers at different instants -> the EARLIER (first sighting wins '
      'forever)', p == 2.2, p)

p, _, why, _ = K.open_of([obs(2.2, None, opener=True)])
check('an opener with no timestamp is not an Open — a price without its time is '
      'unrenderable and the schema CHECK would reject it anyway',
      p is None and why == 'no_opener_row', why)


# -------------------------------------------------------------------- the Now
print('\nnewest_of — freshest by VENDOR time, not by our sweep')
n = K.newest_of([obs(2.5, T % (9, 0), observed_at=T % (23, 0)),
                 obs(2.1, T % (11, 0), observed_at=T % (12, 0))])
check('the newer inserted_on wins even though we saw the other one later — '
      'ordering on observed_at would make a re-sighting look like a new price',
      n['price_decimal'] == 2.1, n['price_decimal'])
check('no usable row -> None', K.newest_of([obs(None, T % (9, 0))]) is None)
check('a row with no inserted_on is not the newest',
      K.newest_of([obs(2.5, T % (9, 0)), obs(9.9, None)])['price_decimal'] == 2.5)

print('\nthe Now rule is the SHARED one, not a second copy')
check('qualifies_as_now comes from the oddspapi filler',
      K.qualifies_as_now is not None)
NOWT = 1789000000.0
check('a started fixture has no Now', K.qualifies_as_now(NOWT - 100, NOWT - 100, NOWT)[0] is False)
check('an upcoming fixture does', K.qualifies_as_now(None, NOWT + 3600, NOWT)[0] is True)


# ------------------------------------------------------------------ the Close
print('\nreal_price / the 0.000 suspension marker (founder item 1, 2026-09-21)')
check('0.000 is not a price', K.real_price(obs(0.0, T % (9, 0))) is None)
check('1.000 is not a price either — it returns the stake',
      K.real_price(obs(1.0, T % (9, 0))) is None)
check('1.01 IS a price — the founder ruled the floor at "< 1.01", so 1.01 '
      'itself is kept', K.real_price(obs(1.01, T % (9, 0))) == 1.01)
check('2.50 is a price', K.real_price(obs(2.5, T % (9, 0))) == 2.5)
check('a missing price is not a price', K.real_price(obs(None, T % (9, 0))) is None)
# PostgREST hands numerics back as STRINGS. A `> 0` test against a str raises on
# some drivers and silently passes on others; parsing is the only version that
# behaves the same either way.
check('a string price parses rather than raising',
      K.real_price(obs('2.50', T % (9, 0))) == 2.5)
check('an unparseable price is not a price',
      K.real_price(obs('suspended', T % (9, 0))) is None)
check('the selector floor IS the ruled render floor, so the two cannot '
      'disagree about what a price is', K.MIN_REAL_PRICE == 1.01)

# THE MEASURED SHAPE: 44 of 135 bet105 closes are 0.000, in pairs, stamped
# seconds-to-minutes before the off. A real price sits earlier in the series.
_start = K.epoch(T % (15, 0))
_susp = [obs(2.10, T % (13, 0)), obs(2.15, T % (14, 30)), obs(0.0, T % (14, 59))]
_c = K.close_of(_susp, _start)
check('the Close is the last REAL price, not the suspension marker',
      _c is not None and float(_c['price_decimal']) == 2.15,
      f'got {_c and _c.get("price_decimal")}')
check('...and it is the LAST real one, not the first',
      K.epoch(_c['inserted_on']) == K.epoch(T % (14, 30)))
check('...and the skip is counted, so the recovery is measurable',
      K.SUPPRESSED['close'] >= 1)

# CONTROL: the pre-fix selector, reconstructed here, on the same input. Without
# this, "the Close is 2.15" would also pass on a build that never had the
# defect — and this defect shipped, so the control is the evidence.
_pre_fix = [o for o in _susp
            if o.get('price_decimal') is not None
            and K.epoch(o.get('inserted_on')) is not None
            and K.epoch(o['inserted_on']) < _start]
_pre_fix.sort(key=lambda o: K.epoch(o['inserted_on']))
check('CONTROL: the pre-fix selector picks the 0.000 marker on this same input',
      float(_pre_fix[-1]['price_decimal']) == 0.0)
# ...and the SHIPPED control arm, not my reconstruction of it. close_of_prefix
# is what the run compares against live every time, so if it ever stops
# reproducing the defect the recovery number silently becomes zero and reads as
# "nothing to recover" rather than "the control broke".
_ctl = K.close_of_prefix(_susp, _start)
check('the shipped control arm reproduces the defect',
      _ctl is not None and float(_ctl['price_decimal']) == 0.0)
check('...and it disagrees with the real selector on this input, which is the '
      'only thing that makes the recovery count non-vacuous',
      K.epoch(_ctl['inserted_on']) != K.epoch(_c['inserted_on']))
check('...while agreeing on a clean series, so it is not simply broken',
      K.epoch(K.close_of_prefix([obs(2.10, T % (13, 0)), obs(2.15, T % (14, 30))], _start)['inserted_on'])
      == K.epoch(K.close_of([obs(2.10, T % (13, 0)), obs(2.15, T % (14, 30))], _start)['inserted_on']))

check('a series that is ALL suspension markers still dashes — this fills no '
      'cell it cannot justify',
      K.close_of([obs(0.0, T % (14, 0)), obs(0.0, T % (14, 59))], _start) is None)

# The opener half of the same defect.
_op_susp = K.open_of([obs(0.0, T % (8, 0), opener=True)])
check('an opener that is a suspension marker does not become the Open',
      _op_susp[0] is None)
check('...and it is NOT reported as "no opener row" — a market that opened '
      'suspended is a different fact from one that never opened',
      _op_susp[2] == 'opener_not_a_real_price')
check('a real opener still opens', K.open_of([obs(2.2, T % (8, 0), opener=True)])[0] == 2.2)

print('\nclose_of — strictly before the RESOLVED start')
start = K.epoch(T % (12, 0))
lst = [obs(2.5, T % (9, 0)), obs(2.3, T % (11, 30)), obs(1.9, T % (12, 30))]
c = K.close_of(lst, start)
check('the last pre-start price wins', c['price_decimal'] == 2.3, c['price_decimal'])
check('the in-play price at 12:30 is excluded by start time',
      c['inserted_on'] == T % (11, 30))

check('a price inserted AT the start instant is NOT pre-start (strict <)',
      K.close_of([obs(2.3, T % (12, 0))], start) is None)
check('NO start -> NO close. Kibl publishes only a scheduled time and the '
      'standing rule forbids the schedule as a cutoff',
      K.close_of(lst, None) is None)
check('every price after the start -> no close',
      K.close_of([obs(1.9, T % (13, 0))], start) is None)


print('\njudge_close_live — the LAG limb applies, the 21-day DECAY limb does not')
r, lag = K.judge_close_live(start, K.epoch(T % (11, 30)))
check('a close 30 min before the start is reliable', r is True, (r, lag))
check('...and the lag is reported', abs(lag - 30.0) < 1e-6, lag)
r, lag = K.judge_close_live(start, K.epoch(T % (10, 0)))
check('a close 120 min before the start is NOT (ruled lag limit is 60)',
      r is False and abs(lag - 120.0) < 1e-6, (r, lag))
r, _ = K.judge_close_live(start, K.epoch(T % (11, 0)))
check('exactly 60 min is reliable (the boundary is <=, in absolute units)', r is True)
check('the constant is the loader\'s own, not a local copy',
      K.RELIABLE_LAG_MIN == 60.0, K.RELIABLE_LAG_MIN)

# THE ASSERTION THAT IS THE WHOLE POINT OF THIS FUNCTION EXISTING. A close
# captured BEFORE its start is the normal, best case for a live-swept feed, and
# judge_close()'s decay limb scores exactly that case as unreliable.
r, _ = K.judge_close_live(start, K.epoch(T % (11, 30)), 'oddspapi', None)
check('a close CAPTURED BEFORE the start stays reliable — transplanting the '
      '21-day decay limb would have made every correct Kibl close unreliable '
      'and reported zero coverage on a green run', r is True)
old_r, _ = K.L.judge_close(start, K.epoch(T % (11, 30)),
                           K.epoch(T % (10, 0)))  # archived before the start
check('...and the oddspapi rule really does reject it, so this is a real '
      'difference and not a paraphrase', old_r is False)

# Founder ruling 2026-09-18 item 2: *"Document the exemption in the code so
# nobody reinstates it."* The behaviour is locked above; this locks the REASON
# staying attached to it, because the next person to read judge_close_live()
# without it will see an inconsistency and "fix" it.
import inspect as _i  # noqa: E402
_jcl = _i.getsource(K.judge_close_live)
check('the decay exemption is recorded in the code as a RULING, not as an '
      'open question — a note saying "not ruled here" invites reinstatement',
      'DO NOT REINSTATE' in _jcl and 'Founder ruling 2026-09-18 item 2' in _jcl)
check('...and it says the exemption is source-specific, so nobody harmonises '
      'the two judges', 'does not generalise' in _jcl)
check('the oddspapi judge KEEPS its 21-day window — the exemption must not have '
      'leaked across', 'DECAY_DAYS' in _i.getsource(K.L.judge_close)
      or '21' in _i.getsource(K.L.judge_close))

r, _ = K.judge_close_live(start, K.epoch(T % (11, 30)), 'api-tennis-live', None)
check('a live-flip start with an UNKNOWN gap is not a pass', r is False)
r, _ = K.judge_close_live(start, K.epoch(T % (11, 30)), 'api-tennis-live', 301.0)
check('a live-flip gap of 301 s fails (ruled max 300)', r is False)
r, _ = K.judge_close_live(start, K.epoch(T % (11, 30)), 'api-tennis-live', 299.0)
check('a live-flip gap of 299 s passes', r is True)
r, _ = K.judge_close_live(None, K.epoch(T % (11, 30)))
check('no start -> not reliable', r is False)


# ------------------------------------------------------------------ the sides
print('\nside_labels_for — side_id is 2/3 on this feed, and 1 never appears')


def sobs(sid, fpid, **kw):
    return dict(obs(2.0, T % (9, 0), side_id=sid,
                    fixture_participant_id=fpid), **kw)


# The real shape, from run 35295326133: census {2: 3617, 3: 3620}, every one of
# 1,795 fixtures is '2+3', and the ids run consecutively.
REAL = [sobs(2, 1029618), sobs(3, 1029619)]
check('the old one-argument side_label is GONE — it mapped side_id 1, which '
      'does not exist on this feed, and dropped side 3, which is a player',
      not hasattr(K, 'side_label'))
check('side_id 2 and 3 become our sides 1 and 2',
      K.side_labels_for(REAL) == {2: '1', 3: '2'}, K.side_labels_for(REAL))
check('the ORDER comes from fixture_participant_id, not from the side_id '
      'number — so a fixture that ever arrives 3-then-2 still orients by the '
      'participant',
      K.side_labels_for([sobs(2, 1029619), sobs(3, 1029618)]) == {3: '1', 2: '2'})
check('a one-sided fixture is undecidable, not half-rendered — this is the '
      'defect that made Open read 100% of one side',
      K.side_labels_for([sobs(2, 1029618)]) == {})
check('three sides on one fixture is undecidable',
      K.side_labels_for([sobs(2, 1), sobs(3, 2), sobs(4, 3)]) == {})
check('a side_id pinning TWO participants is undecidable rather than resolved '
      'by majority — a majority here renders a real price on a side we cannot '
      'name', K.side_labels_for([sobs(2, 1), sobs(2, 9), sobs(3, 2)]) == {})
check('a missing fixture_participant_id cannot orient',
      K.side_labels_for([sobs(2, None), sobs(3, None)]) == {})
check('a missing side_id cannot orient',
      K.side_labels_for([sobs(None, 1), sobs(3, 2)]) == {})
check('legacy 1+2 fixtures, if the feed ever sends them, still orient by '
      'participant order rather than being rejected for not being 2+3',
      K.side_labels_for([sobs(1, 500), sobs(2, 501)]) == {1: '1', 2: '2'})

# ⚠️ A COLUMN THE LOGIC READS MUST BE IN THE SELECT LIST. Run 35295569715
# omitted fixture_participant_id from the observations query, so every one of
# the 25 priced fixtures came back with it NULL, side_labels_for() called them
# all undecidable, and the run produced 0 card rows. It failed in the SAFE
# direction — a dash, not a wrong price — but nothing connected the empty
# coverage to the missing column.
#
# Asserted on the CONSTANT, never on getsource(main): the first version of this
# check read the source text and matched the word inside the very comment that
# explains why the column matters, so it passed with the column removed. A
# mutation control is the only reason that was caught.
_cols = set(K.OBS_COLUMNS.split(','))
for _c in ('side_id', 'fixture_participant_id', 'price_decimal', 'inserted_on',
           'observed_at', 'is_opener'):
    check(f'the observations select list requests {_c}, which the rules read',
          _c in _cols, sorted(_cols))


def krow(mkey, side, price):
    return {'match_key': mkey, 'side': side, 'open_price': price,
            'market': 'match winner', 'line': None, 'book_rank': 1,
            'now_price': None, 'close_price': None, 'is_selected': False,
            'source': 'kibl'}


# The comparison itself is locked in test-ten225-orientation.py (33 checks, 6
# mutation controls), because it is pure. What is locked HERE is the wiring: the
# card path must actually CONSULT it and must actually DASH on a disagreement.
check('the old slot-to-slot control is GONE, not merely unused — two copies of '
      'an orientation rule is how one of them drifts into shipping',
      not hasattr(K, 'orientation_agreement'))

ORI_FX = [{'fixture_id': 7, 'player1_name': 'Alexander Zverev',
           'player2_name': 'Carlos Alcaraz', 'name': '7 Alexander Zverev vs Carlos Alcaraz',
           'scheduled_start': '2026-09-18T12:00:00.000Z'}]
# oddspapi names the SAME match in the OPPOSITE order — the case that made the
# slot comparison wrong. Its p1 is Alcaraz; Kibl's side 1 is Zverev.
ORI_IDX = {'2026-09-18|alcaraz|zverev': {
    'player1': 'Alcaraz, Carlos', 'player2': 'Zverev, Alexander',
    'sides': {'1': {'open_price': 1.40}, '2': {'open_price': 3.00}}}}
BOARD = [{'id': 'm1', 'date': '2026-09-18', 'p1': 'C. Alcaraz', 'p2': 'A. Zverev',
          'odds': {'p1': 1.45, 'p2': 2.80, 'bookmaker': 'Betano'}}]


def ori(k_side1, k_side2, board=BOARD, idx=ORI_IDX):
    rows = [dict(krow('2026-09-18|alcaraz|zverev', '1', k_side1), fixture_id='7'),
            dict(krow('2026-09-18|alcaraz|zverev', '2', k_side2), fixture_id='7')]
    rep, dashed = K.run_orientation(rows, ORI_FX, idx, board)
    return rows, rep, dashed


# Kibl side 1 = Zverev. Alcaraz is the favourite on both independent sources, so
# a CORRECT mapping prices side 2 (Alcaraz) shorter.
rows_ok, agree, dash_ok = ori(3.00, 1.40)
check('a correct mapping agrees with BOTH independent sources, across two feeds '
      'that name the match in opposite orders',
      agree['n'] == 1 and agree['agree'] == 1 and agree['passes'], agree)
check('...and nothing is dashed', dash_ok == set())
check('the upcoming-fixture arm is live: the BOARD is counted as an independent '
      'source, not just oddspapi',
      'api-tennis:odds' in agree['bySource'], agree['bySource'])

rows_flip, flip, dash_flip = ori(1.40, 3.00)
check('a REVERSED convention is caught', flip['n'] == 1 and flip['disagree'] == 1
      and not flip['passes'], flip)
check('...and the guard DASHES it rather than displaying it (founder ruling '
      '2026-09-18 item 1)', dash_flip == {'2026-09-18|alcaraz|zverev'})
K.apply_orientation_guard(rows_flip, dash_flip, __import__('collections').Counter())
check('every price on a dashed row is None — not just Open',
      all(r['open_price'] is None and r['now_price'] is None
          and r['close_price'] is None for r in rows_flip), rows_flip)
check('...and the row is LABELLED so the dash is auditable rather than silent',
      all(r['label'] == 'orientation-disagreement' for r in rows_flip))
check('a dashed row is then not selectable, so it steps aside for bet365 '
      'instead of hiding it behind a rank-1 blank',
      K.select_winners(rows_flip)[1]['empty_row'] == 2)

even = ori(1.98, 1.96, board=[dict(BOARD[0],
                                   odds={'p1': 1.97, 'p2': 1.97})],
           idx={'2026-09-18|alcaraz|zverev': dict(
               ORI_IDX['2026-09-18|alcaraz|zverev'],
               sides={'1': {'open_price': 1.97}, '2': {'open_price': 1.97}})})[1]
check('a near-even match carries no orientation signal and is skipped, not '
      'counted as 50%', even['n'] == 0 and even['uncheckedTotal'] == 1, even)
check('n below 30 is flagged (standing rule)', agree['belowMinN'] is True)
check('an unreadable board does not fail OPEN — it must cost the cross-check '
      'its arm, never ship an unverified price quietly',
      K.run_orientation([dict(krow("2026-09-18|alcaraz|zverev", '1', 3.0),
                              fixture_id='7'),
                         dict(krow("2026-09-18|alcaraz|zverev", '2', 1.4),
                              fixture_id='7')],
                        ORI_FX, {}, [])[0]['passes'] is False)


# ------------------------------------------------------- book-priority selection
print('\nselect_winners — one book per match, lowest rank wins')


def srow(mkey, rank, source, side='1', fixture='f', price=2.0,
         book=None, now=None, close=None, start=None):
    # TEN-225 ruling 4a — selection moved to the FIXTURE grain, so a row now has
    # to name its book: two rows of one rank are only "the same book" if they say
    # so. `book` defaults off the source so every existing case keeps its meaning.
    return {'match_key': mkey, 'book_rank': rank, 'source': source,
            'book': book if book is not None else source,
            'market': 'match winner', 'side': side, 'line': None,
            'fixture_id': fixture, 'open_price': price, 'now_price': now,
            'close_price': close, 'start_ts': start, 'is_selected': False}


rows = [srow('d|a|b', 2, 'oddspapi', fixture='op1'),
        srow('d|a|b', 1, 'kibl', fixture='kb1'),
        srow('d|a|b', 3, 'api-tennis', fixture='at1')]
rows, st = K.select_winners(rows)
sel = [r for r in rows if r['is_selected']]
check('exactly one row is selected', len(sel) == 1, len(sel))
check('...and it is the kibl one — a higher-priority book that appears later '
      'takes over all three values', sel[0]['source'] == 'kibl', sel[0]['source'])
check('the other two are demoted, across DIFFERENT fixture_ids — selection on '
      'fixture_id could never have seen them as one match',
      st['demoted'] == 2, dict(st))

rows, st = K.select_winners([srow('d|a|b', 2, 'oddspapi'),
                            srow('d|a|b', 3, 'api-tennis')])
sel = [r for r in rows if r['is_selected']]
check('with no kibl row, bet365 wins', len(sel) == 1 and sel[0]['source'] == 'oddspapi')

rows, st = K.select_winners([srow(None, 1, 'kibl')])
check('a row with NO match_key is never selected: it cannot be shown to be a '
      'duplicate and cannot be joined to a board match',
      not any(r['is_selected'] for r in rows) and st['no_match_key'] == 1)

empty = srow('d|a|b', 1, 'kibl', price=None)
rows, st = K.select_winners([empty, srow('d|a|b', 2, 'oddspapi')])
sel = [r for r in rows if r['is_selected']]
check('an EMPTY rank-1 row does not hide a populated rank-2 one — this is how a '
      'priority change makes a working card go blank',
      len(sel) == 1 and sel[0]['source'] == 'oddspapi', [r['source'] for r in sel])

rows, st = K.select_winners([srow('d|a|b', 1, 'kibl', fixture='k1'),
                             srow('d|a|b', 1, 'kibl', fixture='k2')])
check('two rows of ONE book on one side drop on ambiguity rather than coin-toss '
      '(at the fixture grain this is a SIDE tie, not a rank tie — same drop, '
      'accurate name)',
      not any(r['is_selected'] for r in rows) and st['side_tie_dropped'] == 1,
      dict(st))

rows, st = K.select_winners([srow('d|a|b', 1, 'kibl', book='kiblA'),
                             srow('d|a|b', 1, 'kibl', book='kiblB')])
check('two DIFFERENT books at one rank on one fixture drop on ambiguity',
      not any(r['is_selected'] for r in rows) and st['rank_tie_dropped'] == 1,
      dict(st))

# ── THE ENTITLEMENT SWAP, 2026-09-19T14:07Z ─────────────────────────────────
# Kibl replaced Sports411 (43) with Bet105 (171). odds_card_state therefore
# holds legacy `sports411` rows AND new `bet105` rows, both written at
# BOOK_RANK 1 — so a fixture quoted by both across the swap is a rank-1 tie.
# Without the tie-break the check directly above would fire on it and the card
# would go to a DASH: a price today, nothing tomorrow, for a reason that has
# nothing to do with the market.
rows, st = K.select_winners([srow('d|a|b', K.BOOK_RANK, 'kibl', book='sports411'),
                             srow('d|a|b', K.BOOK_RANK, 'kibl', book=K.BOOK)])
sel = [r for r in rows if r['is_selected']]
check('a legacy-book row and an entitled-book row at one rank do NOT drop — '
      'the swap is a fact, not a coin toss',
      len(sel) == 1 and st.get('rank_tie_dropped', 0) == 0, dict(st))
check('...and the ENTITLED book is the one selected; the legacy row is demoted, '
      'never relabelled',
      sel and sel[0]['book'] == K.BOOK, [r['book'] for r in sel])
check('...and the resolution is COUNTED, so the day it fires is a number in the '
      'summary rather than silence',
      st.get('kibl_entitlement_tie_resolved', 0) == 1, dict(st))

# CONTROL. Same shape, neither book entitled -> it must still drop. Without
# this, a tie-break that simply picked the first row would pass every check
# above.
_c_rows, _c_st = K.select_winners([srow('d|a|b', K.BOOK_RANK, 'kibl', book='kiblA'),
                                   srow('d|a|b', K.BOOK_RANK, 'kibl', book='kiblB')])
check('CONTROL: two books at one rank with NEITHER entitled still drop',
      not any(r['is_selected'] for r in _c_rows)
      and _c_st['rank_tie_dropped'] == 1, dict(_c_st))

# CONTROL. A rank that is not the Kibl slot must never be narrowed this way —
# the tie-break is a statement about ONE source's book changing, not a licence
# to break ties anywhere.
_d_rows, _d_st = K.select_winners([srow('d|a|b', 2, 'oddspapi', book=K.BOOK),
                                   srow('d|a|b', 2, 'oddspapi', book='other')])
check('CONTROL: the tie-break does not reach a rank other than BOOK_RANK',
      not any(r['is_selected'] for r in _d_rows)
      and _d_st['rank_tie_dropped'] == 1, dict(_d_st))

rows, _ = K.select_winners([srow('d|a|b', 1, 'kibl', side='1'),
                            srow('d|a|b', 1, 'kibl', side='2')])
check('both SIDES of one match are selected together — the fixture is the unit, '
      'so one book supplies both legs or neither',
      sum(1 for r in rows if r['is_selected']) == 2)

# ---------------------------------------- TEN-225 ruling 4a: the takeover
print('\nselect_winners — ruling 4a, completeness takeover')

# The founder's case, in rows: the rank-2 book has an Open and no Now; a rank-3
# book has both. The fixture must switch ENTIRELY to the rank-3 book.
takeover = [srow('d|a|b', 2, 'oddspapi', side='1', book='bet365', price=1.44),
            srow('d|a|b', 2, 'oddspapi', side='2', book='bet365', price=2.62),
            srow('d|a|b', 3, 'feed', side='1', book='Sbo', price=1.40, now=1.40),
            srow('d|a|b', 3, 'feed', side='2', book='Sbo', price=2.61, now=2.61)]
rows, st = K.select_winners(takeover)
sel = [r for r in rows if r['is_selected']]
check('a book with Open AND Now takes over from a higher-priority book with '
      'Open only', len(sel) == 2 and {r['book'] for r in sel} == {'Sbo'},
      [(r['book'], r['side']) for r in sel])
check('...it is counted, so the rule cannot fire silently',
      st['takeover_on_completeness'] == 1, dict(st))
check('...and the fixture switches ENTIRELY — no bet365 row survives beside it',
      not any(r['is_selected'] for r in rows if r['book'] == 'bet365'))

# Rank still wins when completeness is equal: the tier is a tie-break, not a
# replacement for the founder's book priority.
both = [srow('d|a|b', 2, 'oddspapi', side='1', book='bet365', price=1.44, now=1.45),
        srow('d|a|b', 2, 'oddspapi', side='2', book='bet365', price=2.62, now=2.60),
        srow('d|a|b', 3, 'feed', side='1', book='Sbo', price=1.40, now=1.40),
        srow('d|a|b', 3, 'feed', side='2', book='Sbo', price=2.61, now=2.61)]
rows, st = K.select_winners(both)
sel = [r for r in rows if r['is_selected']]
check('with BOTH books complete, the lower book_rank still wins — completeness '
      'breaks ties, it does not outrank the founder priority',
      {r['book'] for r in sel} == {'bet365'} and not st['takeover_on_completeness'],
      [(r['book'], r['side']) for r in sel])

# Half a Now is not a Now: a book quoting one leg must not trigger a takeover,
# because the publisher would dash the fixture on the missing side anyway.
half = [srow('d|a|b', 2, 'oddspapi', side='1', book='bet365', price=1.44),
        srow('d|a|b', 2, 'oddspapi', side='2', book='bet365', price=2.62),
        srow('d|a|b', 3, 'feed', side='1', book='Sbo', price=1.40, now=1.40),
        srow('d|a|b', 3, 'feed', side='2', book='Sbo', price=2.61)]
rows, st = K.select_winners(half)
sel = [r for r in rows if r['is_selected']]
check('a book with a Now on ONE side only does NOT take over',
      {r['book'] for r in sel} == {'bet365'}, [(r['book'], r['side']) for r in sel])

# After the off a Now is CORRECTLY absent, so the tier must switch off — or every
# settled fixture would demote its bet365 open+close in favour of any book still
# carrying a stale in-play price.
started_ts = '2020-01-01T00:00:00+00:00'
started = [srow('d|a|b', 2, 'oddspapi', side='1', book='bet365', price=1.44,
                close=1.50, start=started_ts),
           srow('d|a|b', 2, 'oddspapi', side='2', book='bet365', price=2.62,
                close=2.50, start=started_ts),
           srow('d|a|b', 3, 'feed', side='1', book='Sbo', price=1.40, now=1.40,
                start=started_ts),
           srow('d|a|b', 3, 'feed', side='2', book='Sbo', price=2.61, now=2.61,
                start=started_ts)]
rows, st = K.select_winners(started)
sel = [r for r in rows if r['is_selected']]
check('on a fixture that has STARTED the completeness tier is off — a stale '
      'in-play Now must never demote a real Open+Close',
      {r['book'] for r in sel} == {'bet365'}, [(r['book'], r['side']) for r in sel])

check('a fixture with NO start on file reads as not-started (the state every '
      'Kibl row is in, and where the takeover has to work)',
      K.fixture_has_started([{'start_ts': None}]) is False)
check('...and a resolved PAST start reads as started',
      K.fixture_has_started([{'start_ts': started_ts}]) is True)
check('...and a resolved FUTURE start reads as not started',
      K.fixture_has_started([{'start_ts': '2099-01-01T00:00:00+00:00'}]) is False)


# ------------------------------------------------------------- names & pairing
print('\nten225_names — the shared key, and the drift guard')
check('Zverev across the two orderings',
      N.name_key('Zverev, Alexander') == N.name_key('A. Zverev') == 'zverev')
check('multi-part surname reorder survives',
      N.name_key('Van de Zandschulp, Botic')
      == N.name_key('B. Van De Zandschulp') == 'zandschulp')
check('accents are stripped before comparison',
      N.name_key('Muller, Alexandre') == N.name_key('A. Müller') == 'muller')

# ── TEN-225 ruling D (founder 2026-09-18) ──────────────────────────────────
print('\nruling D — hyphenated and apostrophe surnames')
check('all THREE feed spellings of a hyphenated surname reach ONE key '
      '(before the fix: felix / None / None — three answers, zero pairs)',
      N.name_key('Auger-Aliassime, Felix')
      == N.name_key('F. Auger-Aliassime')
      == N.name_key('Felix Auger-Aliassime') == 'aliassime')
check('the full-name form used to key on the GIVEN name — that is the defect '
      'that could MIS-pair, not merely fail to pair',
      N.name_key('Felix Auger-Aliassime') != 'felix')
check('the apostrophe class fails for the same reason and is fixed with it',
      N.name_key("O'Connell, Christopher")
      == N.name_key("C. O'Connell") == 'connell')
check('a curly apostrophe and a unicode dash behave as their ASCII spellings',
      N.name_key("C. O’Connell") == 'connell'
      and N.name_key('F. Auger‑Aliassime') == 'aliassime')
check('accents still strip THROUGH the fold',
      N.name_key('A. Ramos-Viñolas')
      == N.name_key('Ramos-Vinolas, Albert') == 'vinolas')

print('\nruling D — the given-name initials guard')
check('the initial is read the same way out of all three orderings',
      N.given_initial('Auger-Aliassime, Felix')
      == N.given_initial('F. Auger-Aliassime')
      == N.given_initial('Felix Auger-Aliassime') == 'f')
check('MEASURED COLLISION: two real O\'Connells share the key "connell" and '
      'their initials conflict -> drop, not pair',
      N.name_key("Benjamin O'Connell") == N.name_key("Christopher O'Connell")
      and N.initials_conflict("Benjamin O'Connell", "O'Connell, Christopher"))
check('one player written three ways is NEVER a conflict with himself',
      not N.initials_conflict('Felix Auger-Aliassime', 'Auger-Aliassime, Felix')
      and not N.initials_conflict('F. Auger-Aliassime', 'Felix Auger-Aliassime'))
check('one-sided silence is not disagreement — a surname-only feed must still '
      'pair, or every single-token name drops',
      N.given_initial('Nadal') is None
      and not N.initials_conflict('Nadal', 'R. Nadal'))
check('CONTROL: the guard can actually fire AND actually stay silent, so a '
      'constant-False (or constant-True) implementation fails here',
      N.initials_conflict('A. Zverev', 'Zverev, Mischa')
      and not N.initials_conflict('A. Zverev', 'Zverev, Alexander'))

CORPUS = ['Zverev, Alexander', 'A. Zverev', 'Van de Zandschulp, Botic',
          'B. Van De Zandschulp', 'A. Müller', 'Muller, Alexandre',
          'Soonwoo Kwon', 'Dhakshineswar Suresh', 'T. Al Azmeh', '', None,
          'X', 'de Minaur, Alex', 'A. de Minaur',
          # ruling D traps — the drift assertion below must cover them too, or
          # the fix could land in one copy of the matcher and not the other.
          'Auger-Aliassime, Felix', 'F. Auger-Aliassime', 'Felix Auger-Aliassime',
          "O'Connell, Christopher", "C. O’Connell", 'A. Ramos-Viñolas',
          'F. Auger‑Aliassime', 'Štruff, Jan-Lennard', 'J. Struff']
check('ten225_names.name_key agrees with the LIVE line-summary loader over the '
      'corpus that found the original bug — two copies of one rule is how a '
      'matcher drifts',
      all(N.name_key(x) == K.L.name_key(x) for x in CORPUS),
      [(x, N.name_key(x), K.L.name_key(x)) for x in CORPUS
       if N.name_key(x) != K.L.name_key(x)])

print('\nsplit_kibl_fixture_name')
check('rotation number stripped, both players returned',
      N.split_kibl_fixture_name('6112 Dhakshineswar Suresh vs Soonwoo Kwon')
      == ('Dhakshineswar Suresh', 'Soonwoo Kwon'))
check('a DOUBLES fixture returns (None, None) — pairing one on a singles match '
      'would put one pair\'s price on another match\'s card',
      N.split_kibl_fixture_name('101 A Smith/B Jones vs C Lee/D Park')
      == (None, None))
check('no separator -> (None, None)', N.split_kibl_fixture_name('Some Event') == (None, None))
check('two separators -> (None, None), we cannot tell which divides',
      N.split_kibl_fixture_name('A vs B vs C') == (None, None))
check('empty / None safe', N.split_kibl_fixture_name(None) == (None, None))
check('a name containing digits survives',
      N.split_kibl_fixture_name('Player 2000 vs Other One')[0] == 'Player 2000')

print('\nmatch_key')
check('order-independent', N.match_key('2026-09-18', 'A. Zverev', 'C. Alcaraz')
      == N.match_key('2026-09-18', 'C. Alcaraz', 'A. Zverev'))
check('carries the day', N.match_key('2026-09-18T10:00:00Z', 'A. Zverev', 'C. Alcaraz')
      == '2026-09-18|alcaraz|zverev')
check('two players keying to ONE surname -> None, not a half key',
      N.match_key('2026-09-18', 'A. Zverev', 'M. Zverev') is None)
check('a missing name -> None', N.match_key('2026-09-18', 'A. Zverev', '') is None)
check('a missing day -> None', N.match_key('', 'A. Zverev', 'C. Alcaraz') is None)

print('\nfind_start — the ladder is never re-derived here')
idx = {'2026-09-18|alcaraz|zverev': {'start_ts': 1.0, 'start_ts_source': 'oddspapi',
                                     'start_reject_reason': None, 'sides': {}}}
fx = {'scheduled_start': '2026-09-18T10:00:00Z', 'player1_name': 'Carlos Alcaraz',
      'player2_name': 'Alexander Zverev'}
rec, why = K.find_start(fx, idx)
check('a paired fixture gets the RESOLVED oddspapi start', rec is not None and why is None)
near_midnight = dict(fx, scheduled_start='2026-09-19T00:10:00Z')
rec2, _ = K.find_start(near_midnight, idx)
check('a fixture just after UTC midnight still pairs to the previous day',
      rec2 is not None)
rec3, why3 = K.find_start(dict(fx, player2_name='Nobody Here'), idx)
check('an unpaired fixture returns no start and says why',
      rec3 is None and why3 == 'no_start_anywhere', why3)


# ------------------------------------------- LADDER I(b): the live-flip start
# Founder, 2026-09-18 04:36Z: "Where no pair exists, use the live-flip lower
# bound from live_flip_log — this is the flip_gap_seconds fix."
print('\nindex_live_flips / find_start — the I(b) fallback')


def flip(day, p1, p2, lower='2026-09-18T12:00:00Z', gap=40, **kw):
    d = {'event_key': f'{p1}-{p2}', 'event_date': day, 'first_player': p1,
         'second_player': p2, 'last_not_live_seen_at': lower,
         'first_live_seen_at': '2026-09-18T12:00:40Z', 'gap_seconds': gap}
    d.update(kw)
    return d


fidx, fst = K.index_live_flips([flip('2026-09-18', 'Nobody Here', 'Carlos Alcaraz')])
check('a flip row indexes under the match key', len(fidx) == 1, dict(fst))
rec5, why5 = K.find_start(dict(fx, player2_name='Nobody Here'), idx, fidx,
                          use_flip=True)
check('with no oddspapi pair the LIVE FLIP supplies the start',
      rec5 is not None and rec5['start_ts_source'] == 'api-tennis-live', why5)
check('...cut at last_not_live_seen_at, the LOWER bound — first_live_seen_at is '
      'an upper bound and would let an in-play tick into the Close slot',
      rec5['start_ts'] == K.epoch('2026-09-18T12:00:00Z'), rec5['start_ts'])
check('...carrying gap_seconds, so judge_close_live can apply the <=300s limb',
      rec5['flip_gap_seconds'] == 40)

rec6, why6 = K.find_start(dict(fx, player2_name='Nobody Here'), idx, fidx)
check('GATED OFF by default: the branch runs, counts, and supplies nothing — '
      'the founder gets the number before anything renders',
      rec6 is None and why6 == 'flip_available_not_enabled', why6)

# CONTROL: the oddspapi pair still wins where it exists, so I(b) is a fallback
# and not a second opinion that could disagree with I(a).
rec7, why7 = K.find_start(fx, idx, fidx, use_flip=True)
check('CONTROL: an oddspapi pair still wins — I(b) is a fallback, not a vote',
      rec7 is not None and rec7['start_ts_source'] != 'api-tennis-live', rec7)

amb, ast_ = K.index_live_flips([flip('2026-09-18', 'Nobody Here', 'Carlos Alcaraz'),
                                flip('2026-09-18', 'Someone Here', 'C Alcaraz')])
check('two flips reaching ONE match key drop BOTH — a guessed start is worse '
      'than no close', len(amb) == 0 and ast_['flip_ambiguous'] == 1, dict(ast_))

nob, nst = K.index_live_flips([flip('2026-09-18', 'Nobody Here', 'Carlos Alcaraz',
                                    lower=None)])
check('a flip with no lower bound is a sighting, not a bound — counted, not used',
      len(nob) == 0 and nst['flip_no_lower_bound'] == 1, dict(nst))
rec4, why4 = K.find_start({'scheduled_start': '2026-09-18T10:00:00Z',
                           'player1_name': 'A/B', 'player2_name': None}, idx)
check('an unkeyable fixture is named as such', rec4 is None and why4 == 'unpairable_name')


# ------------------------------------- LADDER I(a'): the fixture-index trueStart
# Founder, 2026-10-27 ("False 0-0 starts"): an Oddspapi trueStart rung from the
# committed fixture index, ahead of the live flip (odds.md ladder order), through
# the line summary's own resolve_start().
print("\nindex_true_starts / find_start — the I(a') rung")
B = {'scheduled_start': '2026-10-26T12:30:00Z', 'player1_name': 'Matteo Berrettini',
     'player2_name': 'Tomas Martin Etcheverry'}
ixm = {'idB': {'cat': 'ATP', 'trueStart': '2026-10-26T12:35:29.147Z', 'trueEnd': '2026-10-26T14:06:22.131Z',
               'startSched': '2026-10-26T12:30:00.000Z', 'p1': 'Berrettini, Matteo', 'p2': 'Etcheverry, Tomas Martin'}}
tix, tst = K.index_true_starts(ixm)
check('an index fixture with a trueStart indexes under the match key', len(tix) == 1, dict(tst))
rb, wb = K.find_start(B, {}, {}, use_flip=True, true_index=tix)
check('Berrettini shape: no pair, the false flip superseded (absent) -> the index '
      'trueStart is the start, not a dash',
      rb is not None and rb['start_ts'] == K.epoch('2026-10-26T12:35:29.147Z')
      and rb['start_ts_source'] == 'oddspapi' and rb.get('rung') == 'fixture-index', (rb, wb))
rb0, wb0 = K.find_start(B, {}, {}, use_flip=True)
check('CONTROL (rung absent = the pre-fix build): the same card has no start',
      rb0 is None and wb0 == 'no_start_anywhere', wb0)
bflip, _ = K.index_live_flips([flip('2026-10-26', 'Matteo Berrettini', 'Tomas Martin Etcheverry',
                                    lower='2026-10-26T12:34:50Z', gap=10)])
rbf, _ = K.find_start(B, {}, bflip, use_flip=True, true_index=tix)
# Founder ruling 2026-10-28 (close-rule corrections item 1): earlier-of inside
# 5 min too. The flip 39 s before trueStart is the cut; the pre-ruling build kept
# the trueStart.
check('earlier-of: a flip 39 s before the index trueStart is the cut',
      rbf['start_ts_source'] == 'api-tennis-live' and rbf['start_ts'] == K.epoch('2026-10-26T12:34:50Z'), rbf)
lflip, _ = K.index_live_flips([flip('2026-10-26', 'Matteo Berrettini', 'Tomas Martin Etcheverry',
                                    lower='2026-10-26T12:37:00Z', gap=10)])
rbl, _ = K.find_start(B, {}, lflip, use_flip=True, true_index=tix)
check('earlier-of: a flip after the index trueStart leaves the trueStart',
      rbl['start_ts_source'] == 'oddspapi' and rbl['start_ts'] == K.epoch('2026-10-26T12:35:29.147Z'), rbl)
eflip, _ = K.index_live_flips([flip('2026-10-26', 'Matteo Berrettini', 'Tomas Martin Etcheverry',
                                    lower='2026-10-26T12:20:00Z', gap=10)])
rbe, _ = K.find_start(B, {}, eflip, use_flip=True, true_index=tix)
check("resolve_start's earlier-of rule: a flip > 5 min earlier wins (one ladder, not two)",
      rbe['start_ts_source'] == 'api-tennis-live' and rbe['start_ts'] == K.epoch('2026-10-26T12:20:00Z')
      and rbe['flip_gap_seconds'] == 10, rbe)
rbx, _ = K.find_start(B, {}, eflip, use_flip=False, true_index=tix)
check('with the flip gated off, the index start stands alone', rbx['start_ts_source'] == 'oddspapi', rbx)
bad, _ = K.index_true_starts({'idB': dict(ixm['idB'], trueEnd='2026-10-26T19:40:00Z')})
rgb, wgb = K.find_start(B, {}, bflip, use_flip=True, true_index=bad)
check('a trueStart the 6 h gate rejects falls to the flip, never to itself',
      rgb['start_ts_source'] == 'api-tennis-live', rgb)
rgn, wgn = K.find_start(B, {}, {}, use_flip=True, true_index=bad)
check('...and with no flip either, no start (dash), never the scheduled time', rgn is None, (rgn, wgn))
dflip, _ = K.index_live_flips([flip('2026-10-25', 'Matteo Berrettini', 'Tomas Martin Etcheverry',
                                    lower='2026-10-25T18:00:00Z', gap=10)])
rdf, _ = K.find_start(B, {}, dflip, use_flip=True, true_index=tix)
check('a flip on a NEIGHBOURING day still reaches the earlier-of rule (the 21 h later trueStart never out-votes it)',
      rdf['start_ts_source'] == 'api-tennis-live' and rdf['start_ts'] == K.epoch('2026-10-25T18:00:00Z'), rdf)
pidx = {'2026-10-26|berrettini|etcheverry': {'start_ts': 9.0, 'start_ts_source': 'oddspapi',
                                            'start_reject_reason': None, 'sides': {}, 'player1': 'Berrettini, Matteo',
                                            'player2': 'Etcheverry, Tomas Martin'}}
rpp, _ = K.find_start(B, pidx, {}, use_flip=True, true_index=tix)
check('CONTROL: an oddspapi pair still wins over the index rung', rpp['start_ts'] == 9.0 and not rpp.get('rung'), rpp)
amb2, ast2 = K.index_true_starts(dict(ixm, idB2=dict(ixm['idB'], trueStart='2026-10-26T15:00:00Z')))
check('two index fixtures on one match key drop BOTH', len(amb2) == 0 and ast2['index_ambiguous'] == 1, dict(ast2))
nts, nst2 = K.index_true_starts({'idB': dict(ixm['idB'], trueStart=None)})
check('an index fixture with no trueStart offers nothing', len(nts) == 0 and nst2['index_no_true_start'] == 1, dict(nst2))
ric, wic = K.find_start(dict(B, player1_name='Lorenzo Berrettini'), {}, {}, use_flip=True, true_index=tix)
check('ruling D on the rung: surname matches, initials conflict -> the index offers nothing', ric is None and wic == 'no_start_anywhere', wic)
lflip, _ = K.index_live_flips([flip('2026-10-26', 'Lorenzo Berrettini', 'Tomas Martin Etcheverry', lower='2026-10-26T12:20:00Z', gap=10)])
ric2, _ = K.find_start(dict(B, player1_name='Lorenzo Berrettini'), {}, lflip, use_flip=True, true_index=tix)
check('...and a conflicting index fixture never blocks a flip that matches the card',
      ric2 is not None and ric2['start_ts_source'] == 'api-tennis-live' and not ric2.get('rung'), ric2)
xflip, _ = K.index_live_flips([flip('2026-10-26', 'Lorenzo Berrettini', 'Tomas Martin Etcheverry', lower='2026-10-26T12:20:00Z', gap=10)])
rxf, _ = K.find_start(B, {}, xflip, use_flip=True, true_index=tix)
check('ruling D for the flip inside the rung: a flip whose initials conflict never displaces the trueStart',
      rxf['start_ts_source'] == 'oddspapi' and rxf['start_ts'] == K.epoch('2026-10-26T12:35:29.147Z'), rxf)
_li, _lst, _lerr = K.load_true_starts(os.path.join(os.path.dirname(os.path.abspath(K.__file__)), 'no-such-index.json.gz'))
check('a missing index is a warning, not a crash: the rung is empty', _li == {} and _lerr, _lerr)
_ri, _rst, _rerr = K.load_true_starts()
check('the committed index loads and indexes match keys', _rerr is None and len(_ri) > 0, (_rerr, dict(_rst)))
_src = open(os.path.join(os.path.dirname(os.path.abspath(K.__file__)), 'ten225-kibl-card-state.py')).read()
check('main() hands the index to build_rows (a rung never wired is a rung that is not there)',
      'load_true_starts()' in _src and 'stream, gaps, true_index, inplay_index)' in _src)


# ------------------------------------------------------- end-to-end build shape
print('\nbuild_rows — the assembled row')
fixtures = [{'fixture_id': 726877, 'scheduled_start': '2026-09-18T12:00:00Z',
             'player1_name': 'Carlos Alcaraz', 'player2_name': 'Alexander Zverev',
             'match_key': '2026-09-18|alcaraz|zverev', 'league_id': 19}]
# The REAL wire shape: side_id 2 and 3, ordered by fixture_participant_id.
# Written as the feed actually sends it, not as the schema once assumed, so the
# end-to-end test exercises the path today's data takes.
observations = {726877: [
    obs(1.50, T % (6, 0), opener=True, side_id=2, fixture_participant_id=1029618),
    obs(1.45, T % (11, 30), side_id=2, fixture_participant_id=1029618),
    obs(1.20, T % (12, 30), side_id=2, fixture_participant_id=1029618),  # in-play
    obs(2.60, T % (6, 0), opener=True, side_id=3, fixture_participant_id=1029619),
    obs(2.75, T % (11, 30), side_id=3, fixture_participant_id=1029619),
]}
index = {'2026-09-18|alcaraz|zverev': {
    'fixture_id': 'op1', 'start_ts': K.epoch(T % (12, 0)),
    'start_ts_source': 'oddspapi', 'start_reject_reason': None,
    'flip_gap_seconds': None, 'sides': {}}}
built, bst, _us, _sh = K.build_rows(fixtures, observations, index, K.epoch(T % (13, 0)))
check('two rows, one per side', len(built) == 2, len(built))
r1 = [r for r in built if r['side'] == '1'][0]
check('Open is the opener price', r1['open_price'] == 1.50, r1['open_price'])
check('Open ts is the opener\'s inserted_on', r1['open_ts'] == T % (6, 0))
check('Close is the last PRE-start price, not the 12:30 in-play one',
      r1['close_price'] == 1.45, r1['close_price'])
check('Now is withheld on a started fixture', r1['now_price'] is None)
check('ts_kind says vendor-insert — founder: "Every Kibl timestamp is '
      'vendor-insert time, not book-post time. Label it that way in the data."',
      r1['ts_kind'] == 'vendor-insert')
# Was 'sports411' until 2026-09-20. Kibl SWAPPED the book on our credential
# (43 Sports411 -> 171 Bet105, 2026-09-19T14:07Z) and the founder promoted
# Bet105 to the card path once it passed its own side-mapping gate.
check('book is the book we are actually served NOW — Bet105, not the '
      'Sports411 it replaced', r1['book'] == 'bet105', r1['book'])
check('book_rank is 1 (kibl is PRIMARY as of 2026-09-18)', r1['book_rank'] == 1)
check('a filler never selects its own row', r1['is_selected'] is False)
check('the stake limit is NULL, not the feed\'s 0.0 "not provided"',
      r1['open_limit'] is None)
check('start provenance is carried', r1['start_ts_source'] == 'oddspapi')

# An UPCOMING fixture: Now lives, Close dashes.
up = [{'fixture_id': 9, 'scheduled_start': '2026-09-19T12:00:00Z',
       'player1_name': 'Carlos Alcaraz', 'player2_name': 'Alexander Zverev',
       'match_key': '2026-09-19|alcaraz|zverev', 'league_id': 19}]
ub, _, _us2, _sh2 = K.build_rows(
    up, {9: [obs(1.50, T % (6, 0), opener=True, side_id=2,
                 fixture_participant_id=1),
             obs(1.44, T % (9, 0), side_id=2, fixture_participant_id=1),
             obs(2.60, T % (6, 0), opener=True, side_id=3,
                 fixture_participant_id=2)]},
    {}, K.epoch(T % (7, 0)))
check('an upcoming fixture gets a Now', ub[0]['now_price'] == 1.44, ub[0]['now_price'])
check('...stamped with the vendor time', ub[0]['now_ts'] == T % (9, 0))
check('...and NO Close, because it has no resolved start',
      ub[0]['close_price'] is None and ub[0]['close_ts'] is None)
check('...and its Open survives regardless', ub[0]['open_price'] == 1.50)

# ================================================ TEN-253 Fix 1 + Fix 2 (2026-09-23)
# Founder brief 06:23Z: ship Fix 1 guarded — widened to is_current=true by
# ruling 1 (MEASURED, run 35827198225: 10 of 22 superseded non-openers are still
# re-seen after replacement) — show older closes flagged, switch whole cards.
print('\nTEN-253 Fix 1 — the Close is the last price SEEN before the off')
S0 = K.epoch(T % (12, 0))


def cur(price, ins, seen, **kw):
    return obs(price, ins, last_seen_at=seen, **kw)


# 1 · still listed at the off -> capped to the start, lag 0
_s = [cur(2.20, T % (6, 0), T % (12, 30))]
_c = K.close_of(_s, S0)
check('a current price still listed at the off IS the close',
      _c is not None and _c['price_decimal'] == 2.20, _c)
check('...stamped the START itself (lag 0), never a post-off sighting',
      K.close_time(_c, S0) == S0, K.close_time(_c, S0))
check('CONTROL: the inserted_on rule times the same price 6 h back',
      K.epoch(K.close_of_inserted_on(_s, S0)['inserted_on']) == K.epoch(T % (6, 0)))

# 2 · the opener trap — the superseded opener straddles the off
_op = cur(1.90, T % (6, 0), T % (12, 30), opener=True, is_current=False)
_real = cur(2.40, T % (9, 0), T % (11, 20))
_c = K.close_of([_op, _real], S0)
check('a SUPERSEDED OPENER re-seen past the off is never the close',
      _c is not None and _c['price_decimal'] == 2.40, _c)
check('...the real last price is timed honestly: 40 min before the off',
      round((S0 - K.close_time(_c, S0)) / 60, 1) == 40.0)

# 3 · ruling 1 — a superseded NON-opener straddling the off
_hist = cur(2.10, T % (7, 0), T % (12, 30), is_current=False)
_c = K.close_of([_hist, _real], S0)
check('RULING 1: a superseded NON-opener re-seen past the off is never the close',
      _c is not None and _c['price_decimal'] == 2.40, _c)
check('an opener that is STILL current competes (opened and never moved)',
      K.close_of([cur(3.0, T % (6, 0), T % (12, 30), opener=True)], S0)['price_decimal'] == 3.0)
check('a series of ONLY superseded rows dashes rather than show a wrong close',
      K.close_of([_op, _hist], S0) is None)
check('a price first written AFTER the off never competes, however it was seen',
      K.close_of([cur(2.0, T % (12, 5), T % (12, 40))], S0) is None)

# 4 · the display rule — an older close is STORED, flagged not-within-60
_fx = [{'fixture_id': 77, 'scheduled_start': '2026-09-18T12:00:00Z',
        'player1_name': 'Carlos Alcaraz', 'player2_name': 'Alexander Zverev',
        'match_key': '2026-09-18|alcaraz|zverev', 'league_id': 19}]
_old_obs = {77: [cur(1.50, T % (6, 0), T % (9, 0), opener=True, side_id=2, fixture_participant_id=1),
                 cur(2.60, T % (6, 0), T % (9, 0), opener=True, side_id=3, fixture_participant_id=2)]}
_new_obs = {77: [cur(1.50, T % (6, 0), T % (12, 30), opener=True, side_id=2, fixture_participant_id=1),
                 cur(2.60, T % (6, 0), T % (12, 30), opener=True, side_id=3, fixture_participant_id=2)]}
_ix = {'2026-09-18|alcaraz|zverev': {'fixture_id': 'op1', 'start_ts': S0,
       'start_ts_source': 'oddspapi', 'start_reject_reason': None,
       'flip_gap_seconds': None, 'sides': {}}}
_b, _bst, _, _ = K.build_rows(_fx, _old_obs, _ix, K.epoch(T % (13, 0)))
check('a close last seen 3 h before the off is STORED (ruling 2: show it)',
      all(r['close_price'] is not None for r in _b), [r['close_price'] for r in _b])
check('...flagged close_within_60 = FALSE, so no number is computed from it',
      all(r['close_within_60'] is False for r in _b), [r['close_within_60'] for r in _b])
_b, _bst, _, _ = K.build_rows(_fx, _new_obs, _ix, K.epoch(T % (13, 0)))
check('a close still listed at the off is flagged within-60 TRUE',
      all(r['close_within_60'] is True for r in _b), [r['close_within_60'] for r in _b])
check('...and counted as RECOVERED against the inserted_on control (6 h back)',
      _bst['close_within60_RECOVERED_by_last_seen'] == 2, dict(_bst))
_b, _, _, _ = K.build_rows(_fx, {77: []}, _ix, K.epoch(T % (13, 0)))
check('no close -> close_within_60 is NULL, never a False standing in for absent',
      all(r.get('close_within_60') is None for r in _b))

print('\nStale closes (founder 2026-10-27) — the bet105 close is cut from the stream')
# Board 13–26 Oct: the sweep last saw a price a median 161 min before the start; the stream changed 13 min out.
_E = K.epoch
_st = {('2026-09-18|alcaraz|zverev', 'alcaraz'): [(_E(T % (8, 0)), 1.55), (_E(T % (11, 47)), 1.48)],
       ('2026-09-18|alcaraz|zverev', 'zverev'): [(_E(T % (8, 0)), 2.50), (_E(T % (11, 47)), 2.70)]}
def _sb(gaps=(), obs_=None, stream=_st):
    return K.build_rows(_fx, obs_ or _old_obs, _ix, _E(T % (13, 0)), stream=stream, gaps=gaps)
_b, _bst, _, _ = _sb()
check('STREAM: the last change before the start is the close (1.48 / 2.70, not the sweep\'s 1.50 / 2.60)',
      sorted(r['close_price'] for r in _b) == [1.48, 2.70], [r['close_price'] for r in _b])
check('STREAM: no worker gap -> held to the off: stamped the start, within-60 TRUE (the sweep alone said FALSE above)',
      all(r['close_within_60'] is True and r['close_ts'] == K.iso(S0) for r in _b), [(r['close_ts'], r['close_within_60']) for r in _b])
check('...counted as the stream basis on both sides', _bst['close_basis_stream'] == 2, dict(_bst))
# WORKER GAP = a kibl_now_gaps row with lost_history TRUE (> the 120 s queue TTL) between the last change and the start.
_restart = [(_E(T % (11, 52)), _E(T % (11, 52)) + 47, False)]
_b, _, _, _ = _sb(_restart)
check('GAP RULE: a 47 s restart that lost nothing (lost_history FALSE) is NOT a gap — still held to the off',
      all(r['close_within_60'] is True and r['close_ts'] == K.iso(S0) for r in _b))
_b, _, _, _ = _sb([(_E(T % (11, 50)), _E(T % (11, 58)), True)])
check('GAP RULE: a lost-history gap from 11:50 stamps the close 11:50 (lag 10 min, within 60)',
      all(r['close_ts'] == K.iso(_E(T % (11, 50))) and r['close_within_60'] is True for r in _b), [r['close_ts'] for r in _b])
_early = {k: [(_E(T % (10, 0)), v[0][1])] for k, v in _st.items()}   # last change 10:00
_b, _, _, _ = _sb([(_E(T % (10, 30)), _E(T % (11, 58)), True)], stream=_early)
check('GAP RULE: last change 10:00, lost-history gap from 10:30 -> lag 90 min -> within-60 FALSE (shown, never in a figure)',
      all(r['close_within_60'] is False and r['close_price'] is not None for r in _b))
check('GAP RULE: a gap that closed BEFORE the last change does not count',
      K.stream_close([(_E(T % (11, 47)), 1.48)], S0, [(_E(T % (9, 0)), _E(T % (10, 0)), True)])[1] == S0)
# SUSPENSION: Bet105's 0.000 marker after the last price and MORE than 300 s before the start -> no close (a dash),
# never the pre-suspension price. (Founder 2026-11-02: within 300 s of the start it is the book closing at the off — below.)
_susp = {77: _old_obs[77] + [cur(0.0, T % (11, 50), T % (11, 51), side_id=2, fixture_participant_id=1),
                             cur(0.0, T % (11, 50), T % (11, 51), side_id=3, fixture_participant_id=2)]}
_b, _bst, _, _ = _sb(obs_=_susp)
check('SUSPENSION: a 0.000 marker after the last price -> no close, NULL flag (Altmaier v Cerundolo 26 Oct)',
      all(r['close_price'] is None and r['close_within_60'] is None for r in _b), [r['close_price'] for r in _b])
check('...counted', _bst['close_dash_suspended_after_last_price'] == 2, dict(_bst))
_b, _bst, _, _ = _sb(obs_=_susp, stream={})
check('SUSPENSION on the sweep fallback too: the pre-suspension 1.50 is not a close',
      all(r['close_price'] is None for r in _b), [r['close_price'] for r in _b])
# SUSPENSION AT THE OFF (founder 2026-11-02, "Yes, keep it"): a marker 2 min before the verified start (Medvedev v Alcaraz,
# 31 Oct: last stream price 14:04:48, suspended 14:08:24, start 14:09:25) keeps the last price, sighted at the suspension.
_off = {77: _old_obs[77] + [cur(0.0, T % (11, 58), T % (11, 59), side_id=2, fixture_participant_id=1),
                            cur(0.0, T % (11, 58), T % (11, 59), side_id=3, fixture_participant_id=2)]}
_b, _bst, _, _ = _sb(obs_=_off)
check('SUSPENSION AT THE OFF: a marker 120 s before the start keeps the last stream price as the close',
      all(r['close_price'] is not None for r in _b), [r['close_price'] for r in _b])
check('...sighted AT the suspension (11:58), never the start: the 300 s real-close judge reads the true lag',
      all(r['close_ts'] == K.iso(_E(T % (11, 58))) and r['close_within_60'] is True for r in _b), [r['close_ts'] for r in _b])
check('...counted as kept at the off, not dashed', _bst['close_kept_suspended_at_off'] == 2 and _bst['close_dash_suspended_after_last_price'] == 0, dict(_bst))
_edge = {77: _old_obs[77] + [cur(0.0, T % (11, 54), T % (11, 55), side_id=2, fixture_participant_id=1),
                             cur(0.0, T % (11, 54), T % (11, 55), side_id=3, fixture_participant_id=2)]}
_b, _bst, _, _ = _sb(obs_=_edge)
check('SUSPENSION 360 s before the start -> still a dash (outside the 300 s window)',
      all(r['close_price'] is None for r in _b) and _bst['close_dash_suspended_after_last_price'] == 2, dict(_bst))
_ksrc = open(K.__file__).read()
_anchor = "if _sus is not None and start_ts - _sus <= SUSPEND_AT_OFF_S:"
_KM = types.ModuleType('KM'); _KM.__file__ = K.__file__
exec(compile(_ksrc.replace(_anchor, "if False:"), K.__file__, 'exec'), _KM.__dict__)
_bm, _, _, _ = _KM.build_rows(_fx, _off, _ix, _E(T % (13, 0)), stream=_st, gaps=())
check('MUTANT control: without the at-the-off rule the 120 s case is dashed again (the check above bites)',
      _anchor in _ksrc and all(r['close_price'] is None for r in _bm), [r['close_price'] for r in _bm])
# FALLBACK: a card the stream does not carry keeps the sweep cut, unchanged.
_b, _bst, _, _ = _sb(stream={('2026-09-18|other|card', 'other'): [(_E(T % (11, 47)), 1.48)]})
check('FALLBACK: no stream row on this card -> the sweep close (1.50 / 2.60, flagged FALSE as before)',
      sorted(r['close_price'] for r in _b) == [1.50, 2.60] and all(r['close_within_60'] is False for r in _b)
      and _bst['close_basis_sweep_fallback'] == 2, ([r['close_price'] for r in _b], dict(_bst)))
check('STREAM: a change AFTER the start never competes', K.stream_close([(_E(T % (12, 5)), 1.3)], S0, []) is None)

print('\nTEN-253 Fix 2 — the whole-card switch')


def sw(book, rank, side, open_=None, now=None, close=None, w60=None, start=None):
    r = srow('d|a|b', rank, 'kibl' if rank == 1 else 'oddspapi', side=side,
             book=book, price=open_, now=now, close=close, start=start)
    r['close_within_60'] = w60 if close is not None else None
    return r


def picked(rows):
    return {r['book'] for r in rows if r['is_selected']}


PAST, FUT = '2020-01-01T00:00:00+00:00', None
# BAEZ — upcoming, the top book's Now is the 0.000 suspension marker.
baez = [sw('bet105', 1, '1', 2.20, 0.0), sw('bet105', 1, '2', 1.714, 0.0),
        sw('bet365', 2, '1', 2.10, 2.20), sw('bet365', 2, '2', 1.72, 1.63)]
rows, st = K.select_winners(baez)
check('BAEZ: a suspended Now switches the WHOLE card to the next book with a Now',
      picked(rows) == {'bet365'}, picked(rows))
check('...counted FROM -> TO', st.get('switch_upcoming:bet105->bet365') == 1, dict(st))
# a >20% overround pair is suspension too, not a price
wide = [sw('bet105', 1, '1', 2.2, 1.05), sw('bet105', 1, '2', 1.7, 1.05),
        sw('bet365', 2, '1', 2.1, 2.2), sw('bet365', 2, '2', 1.7, 1.63)]
check('a 1.05/1.05 Now (90% overround) is suspended, so the card switches',
      picked(K.select_winners(wide)[0]) == {'bet365'})
# DE MINAUR — completed, the top book has no close; bet365 has a within-60 one.
dm = [sw('bet105', 1, '1', 1.256, start=PAST), sw('bet105', 1, '2', 4.11, start=PAST),
      sw('bet365', 2, '1', 1.25, close=1.20, w60=True, start=PAST),
      sw('bet365', 2, '2', 4.0, close=4.5, w60=True, start=PAST)]
rows, st = K.select_winners(dm)
check('DE MINAUR: no close on the top book -> the whole card moves to bet365',
      picked(rows) == {'bet365'}, picked(rows))
check('...counted as a completed-card switch',
      st.get('switch_completed:bet105->bet365') == 1, dict(st))
# a within-60 close beats an OLDER close on a higher-priority book
older = [sw('bet105', 1, '1', 1.3, close=1.28, w60=False, start=PAST),
         sw('bet105', 1, '2', 3.6, close=3.7, w60=False, start=PAST),
         sw('bet365', 2, '1', 1.3, close=1.25, w60=True, start=PAST),
         sw('bet365', 2, '2', 3.6, close=3.9, w60=True, start=PAST)]
check('a within-60 close on bet365 beats an OLDER close on bet105 (tier 1 of 3)',
      picked(K.select_winners(older)[0]) == {'bet365'})
# ...but an older close is kept over NO close — priority is not a reason to dash
older_only = older[:2] + [sw('bet365', 2, '1', 1.3, start=PAST), sw('bet365', 2, '2', 3.6, start=PAST)]
check('an OLDER close on bet105 beats NO close anywhere else (tier 2 of 3)',
      picked(K.select_winners(older_only)[0]) == {'bet105'})
both60 = [dict(r, close_within_60=True) for r in older]
check('with within-60 closes on BOTH books, priority decides: bet105',
      picked(K.select_winners(both60)[0]) == {'bet105'})
# The upcoming tier is the founder's words literally: a current Now, Open not
# part of the test. Bet105 with a real Now and NO real Open keeps the card.
lit = [sw('bet105', 1, '1', None, 2.30), sw('bet105', 1, '2', None, 1.67),
       sw('bet365', 2, '1', 2.10, 2.20), sw('bet365', 2, '2', 1.72, 1.63)]
check('upcoming: the top book with a current Now keeps the card even without an Open',
      picked(K.select_winners(lit)[0]) == {'bet105'})
# ZERO MIXING — every selected row of every case above names ONE book
_cases = [baez, wide, dm, older, older_only, both60, lit]
check('zero mixing: every switch case selects exactly ONE book, both sides',
      all(len(picked(K.select_winners([dict(r) for r in c])[0])) == 1
          and sum(r['is_selected'] for r in K.select_winners([dict(r) for r in c])[0]) == 2
          for c in _cases))

# ── IN-FILE MUTATION CONTROLS. Each reverts ONE change in a copy of the module
# and re-runs the case that proves it. A control that cannot go red proves
# nothing, so each also asserts its anchor still exists.
_SRC = open(K.__file__).read()


def _mutant(old, new):
    assert old in _SRC, f'mutation anchor vanished: {old!r}'
    M = types.ModuleType('M')
    M.__file__ = K.__file__
    exec(compile(_SRC.replace(old, new), K.__file__, 'exec'), M.__dict__)
    return M


_M1 = _mutant("    t = seen_at(obs)\n    return None if t is None else min(t, start_ts)",
              "    t = epoch(obs.get('inserted_on'))\n    return None if t is None else min(t, start_ts)")
_b1, _, _, _ = _M1.build_rows(_fx, _new_obs, _ix, K.epoch(T % (13, 0)))
check('MUTATION revert Fix 1 (time the close on inserted_on): the straddler goes '
      'to NOT within-60 — this suite catches it',
      all(r['close_within_60'] is False for r in _b1), [r['close_within_60'] for r in _b1])
_M2 = _mutant("cur = [o for o in pre if o.get('is_current') and seen_at(o) is not None]",
              "cur = [o for o in pre if seen_at(o) is not None]")
check('MUTATION revert the guard: the superseded OPENER is taken as the close',
      _M2.close_of([_op, _real], S0)['price_decimal'] == 1.90)
_M3 = _mutant("    if started:\n        return 3 if cov['close60']",
              "    return 1\n    if started:\n        return 3 if cov['close60']")
check('MUTATION revert the switch: BAEZ stays on the suspended book',
      picked(_M3.select_winners([dict(r) for r in baez])[0]) == {'bet105'})
check('MUTATION revert the switch: DE MINAUR stays on the close-less book',
      picked(_M3.select_winners([dict(r) for r in dm])[0]) == {'bet105'})


# ------------------------------------------------------------- sweep cadence
print('\nshould_sweep — founder ruling: 15 min baseline, 5 min from T-60')
A = types.ModuleType('A')
A.__file__ = os.path.join(HERE, 'archive-kibl.py')
sys.argv = ['A']
exec(compile(open(A.__file__).read(), A.__file__, 'exec'), A.__dict__)

check('14 min into the baseline: skip', A.should_sweep(14.0, None)[0] is False)
check('15 min into the baseline: sweep', A.should_sweep(15.0, None)[0] is True)
check('...and it says which floor applied', A.should_sweep(15.0, None)[1] == 'baseline')
# REWRITTEN 2026-09-21, founder item 1. T-30 is the DENSE band now; both of
# these pinned the 5-minute near-start floor that used to apply there.
check('6 min out with a fixture 30 min from starting: sweep, DENSE tier',
      A.should_sweep(6.0, 30.0) == (True, 'dense'))
check('4 min out with a fixture 30 min from starting: now sweeps',
      A.should_sweep(4.0, 30.0) == (True, 'dense'))
check('1 min out in the dense band still skips — the floor is a floor',
      A.should_sweep(1.0, 30.0)[0] is False)
# WIDENED 2026-09-19, founder item 4(a): "widen the dense window". The two
# boundary assertions below were written against T-60 and are rewritten to the
# window in force rather than deleted, because their JOB — pinning where the
# boundary is, from both sides — is unchanged. They read the shipped constant
# rather than a literal 180, so a future widening cannot pass by moving the
# number this file was supposed to be guarding.
W = A.NEAR_START_WINDOW_MIN
check('the dense window is the WIDENED 180 min, not the original 60 — the '
      'measured start delay on the 17 lag failures is NEGATIVE (median -11 min, '
      'min -860), so a T-60 window can open after the match has begun',
      W == 180.0, W)
check('a fixture just OUTSIDE the window is not near-start, so the baseline applies',
      A.should_sweep(6.0, W + 1.0)[0] is False)
check('a fixture exactly at the window edge IS near-start (absolute boundary)',
      A.should_sweep(6.0, W)[0] is True)
check('...and the OLD 60-min edge is now comfortably inside it — the control '
      'for the widening, which would read identically if nothing had changed',
      A.should_sweep(6.0, 120.0) == (True, 'near-start'))
check('NO previous sweep -> sweep. For a feed whose prices cannot be '
      're-fetched, a redundant sweep costs one call and a skipped one costs a '
      'price nobody has', A.should_sweep(None, None) == (True, 'no-previous-sweep'))
# ⚠️ REVERSED 2026-09-21, and deliberately. This assertion pinned the OLD
# behaviour in as many words: a fixture past its scheduled start dropped out of
# the near-start band and fell back to the 15-minute baseline. The founder's
# item 1 says "from T-30 TO THE LIVE FLIP", and the flip lands on either side of
# the schedule — MEASURED median -11.0 min, min -860.0 (n=17, n<30). A fixture
# that has passed its scheduled time and not yet flipped is the single most
# valuable one to be sweeping, because the price we are chasing is the last one
# before the market goes down.
check('a fixture 10 min past its scheduled start is DENSE, not baseline',
      A.should_sweep(6.0, -10.0) == (True, 'dense'))
# should_sweep only names the tier when it SWEEPS; a skip returns the reason
# string. The tier itself is sweep_floor's answer, so ask the function that
# owns it rather than string-matching a message.
check('...and it stops being dense once it is well past the flip',
      A.sweep_floor(-(A.DENSE_POST_START_MIN + 0.1))[1] == 'baseline')

print('\nsweep_floor — the three tiers, and the shadowing trap')
check('T-30 exactly is dense', A.sweep_floor(30.0) == (A.DENSE_MIN, 'dense'))
check('a minute wider is near-start', A.sweep_floor(31.0)[1] == 'near-start')
check('the post-start edge is dense',
      A.sweep_floor(-A.DENSE_POST_START_MIN)[1] == 'dense')
check('past that edge is baseline',
      A.sweep_floor(-A.DENSE_POST_START_MIN - 0.1)[1] == 'baseline')
check('an unknown next start is baseline', A.sweep_floor(None)[1] == 'baseline')
# THE TRAP THIS GUARDS. The dense band [-30, +30] sits ENTIRELY INSIDE the
# near-start band [0, 180]. Test near-start first and dense is unreachable —
# the constants would all be present, the tier function would look right, and
# every sweep near the off would quietly run at the 5-minute floor. A test that
# only asserted the constants exist would pass against that.
check('dense is not shadowed by the wider band it sits inside',
      A.sweep_floor(10.0)[1] == 'dense'
      and A.sweep_floor(10.0)[0] < A.NEAR_START_MIN)
check('the tiers are strictly ordered', A.DENSE_MIN < A.NEAR_START_MIN < A.BASELINE_MIN)

print('\ndense_loop — driven on an injected clock, not a real 90s wait')


class _FakeClock:
    def __init__(self):
        self.t = 0.0
        self.slept = []

    def time(self):
        return self.t

    def sleep(self, s):
        self.slept.append(s)
        self.t += s


_calls = {'windows': 0, 'counts': 0}
_orig_run_window, _orig_count = A.run_window, A.dense_fixture_count


def _fake_run_window(*a, **kw):
    _calls['windows'] += 1
    return 0


def _count_always(_url, _key, _now):
    _calls['counts'] += 1
    return 3


A.run_window = _fake_run_window
A.dense_fixture_count = _count_always
_clk = _FakeClock()
_passes, _why = A.dense_loop(None, 'u', 'k', 1, budget_s=180.0,
                             sleeper=_clk.sleep, clock=_clk.time)
# 3, not 2: passes land at t=0, 90 and 180, and the loop stops when another
# full cadence would overrun the budget. Counted by driving the loop, because
# an off-by-one here is the difference between covering the band and leaving a
# 90-second hole in it.
check('a 180s budget at a 90s cadence runs 3 passes and stops',
      (_passes, _calls['windows']) == (3, 3), f'got {_passes} / {_calls["windows"]}')
check('...and it slept the ruled 1-2 minutes between them',
      _clk.slept == [A.DENSE_MIN * 60.0] * 2, f'slept {_clk.slept}')
check('...and it says why it stopped rather than returning a bare number',
      'budget' in _why)
# The loop must never sleep a cadence it has no budget left to use: that is 90
# seconds of a 5-minute dispatch spent holding the runner open for nothing.
check('the last pass does not sleep before returning',
      len(_clk.slept) == _passes - 1)

_calls['windows'] = 0
A.dense_fixture_count = lambda _u, _k, _n: 0
_p2, _why2 = A.dense_loop(None, 'u', 'k', 1, budget_s=180.0,
                          sleeper=_FakeClock().sleep, clock=_FakeClock().time)
check('an empty dense band sweeps nothing and says so',
      (_p2, _calls['windows']) == (0, 0) and 'no fixture' in _why2)

# FAIL-OPEN CONTROL. An unreadable count is not an empty band. Treating None as
# 0 would silently stand the dense loop down for the whole window every time
# Supabase hiccuped, on a feed whose prices cannot be re-fetched — and it would
# look identical in the log to a quiet calendar.
_calls['windows'] = 0
A.dense_fixture_count = lambda _u, _k, _n: None
_clk3 = _FakeClock()
_p3, _ = A.dense_loop(None, 'u', 'k', 1, budget_s=180.0,
                      sleeper=_clk3.sleep, clock=_clk3.time)
check('an UNREADABLE count keeps sweeping — None is not zero', _p3 == 3)

A.run_window, A.dense_fixture_count = _orig_run_window, _orig_count

print('\nfixture_row / upsert_fixtures — first_seen_at is never rewritten')
fr = A.fixture_row({'fixture_id': 1, 'league_id': 19, 'sport_id': 5,
                    'start_time': '2026-09-18T05:00:00.000Z',
                    'name': '6112 Dhakshineswar Suresh vs Soonwoo Kwon'},
                   '2026-09-18T00:00:00Z', 'sw1')
check('players parsed off the one-string name',
      (fr['player1_name'], fr['player2_name'])
      == ('Dhakshineswar Suresh', 'Soonwoo Kwon'))
check('match_key built from the scheduled DAY and both surnames',
      fr['match_key'] == '2026-09-18|kwon|suresh', fr['match_key'])
check('kibl start_time is stored as scheduled_start — the name is the guard '
      'against a future reader using it as a Close cutoff',
      fr['scheduled_start'] == '2026-09-18T05:00:00.000Z'
      and 'start_time' not in fr)
check('a doubles fixture is STORED with NULL players, not dropped — the name '
      'normaliser report has to count what it could not pair',
      A.fixture_row({'fixture_id': 2, 'name': 'A/B vs C/D',
                     'start_time': '2026-09-18T05:00:00.000Z'},
                    '2026-09-18T00:00:00Z', 'sw1')['match_key'] is None)
check('no fixture_id -> no row', A.fixture_row({'name': 'A vs B'}, 'x', 'y') is None)
import inspect as _inspect  # noqa: E402
_moves = _inspect.getsource(A.upsert_fixtures)
check('first_seen_at is NOT in the refresh column list — sending it would reset '
      'the denominator of the opening-time measurement on every sweep',
      "'first_seen_at'" not in _moves.split('MOVES =')[1].split(')')[0])
check('...and last_seen_at IS', '"last_seen_at"' in _moves.split('MOVES =')[1].split(')')[0])
# Postgres runs NOT NULL / CHECK against the PROPOSED insert tuple before it
# resolves ON CONFLICT, so a column deliberately left OUT of an upsert payload
# must have a default or every row 400s — even when every row is an update.
# Measured on run 35292346974. Asserted against the DDL, not remembered.
_ddl = open(os.path.join(HERE, 'ten232-kibl-schema.sql')).read()
check('kibl_fixtures.first_seen_at has a DEFAULT — without it the refresh pass '
      'that omits it fails 23502 on every row and the fixture never updates, '
      'on a green sweep',
      'first_seen_at     timestamptz not null default now()' in _ddl)
check('...and the idempotent ALTER carries it too, for the table that already '
      'exists', 'alter column first_seen_at set default now()' in _ddl)

print()
print('WHY UNPAIRED — three different fixes hide behind one count')
# `no_independent_price: 23` is the number that stalled the ship gate, and it
# reads identically whether our matcher is dropping the pairing, the board
# carries the match and prices nothing, or Kibl covers a match we do not carry.
# Those need a code fix, an odds feed, and nothing at all respectively.
_up_matches = [
    # (a) on the board AND priced -> it paired, so it must appear in no bucket
    {'date': '2026-09-18', 'p1': 'S. Kwon', 'p2': 'D. Suresh',
     'odds': {'p1': 1.5, 'p2': 2.37}},
    # (b) on the board, no price at all -> board_unpriced
    {'date': '2026-09-18', 'p1': 'J. Sinner', 'p2': 'C. Alcaraz'},
    # (c) Rune is on the board that day, but against someone else
    {'date': '2026-09-18', 'p1': 'H. Rune', 'p2': 'F. Cerundolo',
     'odds': {'p1': 1.3, 'p2': 3.5}},
]
_up_kibl = {
    '2026-09-18|kwon|suresh': {'fixture_id': 1, 'p1': 'D. Suresh', 'p2': 'S. Kwon'},
    '2026-09-18|alcaraz|sinner': {'fixture_id': 2, 'p1': 'J. Sinner',
                                  'p2': 'C. Alcaraz'},
    '2026-09-18|medvedev|rune': {'fixture_id': 3, 'p1': 'H. Rune',
                                 'p2': 'D. Medvedev'},
    '2026-09-18|fritz|paul': {'fixture_id': 4, 'p1': 'T. Paul', 'p2': 'T. Fritz'},
}
_b = K.why_unpaired(_up_kibl, {'2026-09-18|kwon|suresh': {'src': {}}}, _up_matches)
check('a fixture that DID pair appears in no bucket',
      all('kwon' not in r['match_key'] for v in _b.values() for r in v), _b)
check('the board carries the match and prices nothing -> board_unpriced, which '
      'is an odds gap and not a matcher fault',
      [r['fixture_id'] for r in _b.get('board_unpriced', [])] == [2], _b)
check('one surname on the board that day -> the MATCHER is the suspect',
      [r['fixture_id'] for r in _b.get('surname_on_board', [])] == [3], _b)
check('neither surname on the board -> we simply do not carry it',
      [r['fixture_id'] for r in _b.get('not_on_board', [])] == [4], _b)
check('the buckets partition the unpaired set exactly once — a fixture counted '
      'twice would inflate whichever diagnosis is read first',
      sum(len(v) for v in _b.values()) == 3, _b)
check('an unreadable board does NOT read as a matcher fault',
      len(K.why_unpaired(_up_kibl, {}, [])['not_on_board']) == 4
      and 'surname_on_board' not in K.why_unpaired(_up_kibl, {}, []))

# ---------------------------------------------------------------------------
# ITEM 7 — only a book whose side mapping has passed may reach a card.
#
# Founder directive 2026-09-18T22:01Z: "No Bet105 price reaches a card until 5
# passes." Nothing else in this repo can hold that line. archive-kibl.py reads
# /reference/sportsbooks every sweep and sends EVERY entitled feed_source_id, so
# a newly activated book lands in kibl_line_observations with no deploy. Before
# this guard the filler read that table WITHOUT feed_source_id and stamped the
# constant BOOK on every row it projected -- a second book would have reached a
# card labelled `sports411`, breaking item 7 and item 2 in one write, silently,
# on a green run.
#
# These assertions are deliberately NOT a substring search over the whole file.
# Mutation (j) on an earlier round passed against this module's own explanatory
# COMMENT while the column was actually missing, so every check below reads code
# with comments stripped, or reads the value itself.
print('\nITEM 7 - the unverified-book guard')

_SRC_LINES = open(K.__file__).read().splitlines()
_CODE = '\n'.join(
    ln.split('#', 1)[0] for ln in _SRC_LINES if not ln.lstrip().startswith('#'))

check('VERIFIED_FEED_SOURCE_ID is 171 - Bet105, the ONLY book '
      '/reference/sportsbooks returns (measured 2026-09-20T23:18Z, run '
      '35544209624; it REPLACED Sports411/43, which is gone). Promoted only '
      'after its own gate passed 114/84/0 on run 35545303855.',
      getattr(K, 'VERIFIED_FEED_SOURCE_ID', None) == 171,
      getattr(K, 'VERIFIED_FEED_SOURCE_ID', '<missing>'))

check('the id and the LABEL moved together — an id pointing at Bet105 while '
      'BOOK still said sports411 would stamp every Bet105 price with the name '
      'of a book it did not come from, which is the exact breach this '
      'constant was installed to prevent',
      (getattr(K, 'VERIFIED_FEED_SOURCE_ID', None) == 171)
      == (getattr(K, 'BOOK', None) == 'bet105'),
      f"id={getattr(K, 'VERIFIED_FEED_SOURCE_ID', None)} "
      f"book={getattr(K, 'BOOK', None)}")

check('the constant is an int - "43" as a string builds an eq. filter that '
      'still matches, so the type is not cosmetic when it is later compared '
      'against the integer PostgREST returns',
      isinstance(getattr(K, 'VERIFIED_FEED_SOURCE_ID', None), int))

check('OBS_COLUMNS SELECTS feed_source_id - a filter is a promise about the '
      'query, reading the column back is a check on the answer',
      'feed_source_id' in getattr(K, 'OBS_COLUMNS', ''),
      getattr(K, 'OBS_COLUMNS', '<missing>'))

check('the observation read is FILTERED on feed_source_id (asserted against '
      'code with comments stripped, because a comment once satisfied this)',
      'feed_source_id=eq.' in _CODE)

check('the filter is bound to the constant, not to a literal 43 - a hard-coded '
      'id would not move when the constant is raised after a gate passes',
      'feed_source_id=eq.{VERIFIED_FEED_SOURCE_ID}' in _CODE)

check('rows from another book are still COUNTED, not merely dropped: the day a '
      'book is activated must be a number in the summary and not silence',
      'feed_source_id=neq.' in _CODE)

check('the guard names item 7 where a future reader will be standing',
      any('ITEM 7' in ln.upper() for ln in _SRC_LINES))

# ───────────── last_seen_at — founder ruling 2026-09-18 item A ─────────────
# "Kibl last_seen_at — add it, bumped every sweep, first-write-wins kept on
# everything else." The defect it fixes: observation_key() hashes inserted_on +
# price + flags and NOT observed_at, under an ignore-duplicates insert, so a
# sweep that re-sees an unchanged price wrote NO row and the clock never moved —
# a 191.7-minute median and a 1,026.8-minute p95 on a feed that publishes every
# 2.5-5 minutes.
print('\nlast_seen_at — the only column a second sighting may move')

_row = {'fixture_id': 7, 'side_id': 2, 'price_decimal': '1.91',
        'inserted_on': '2026-09-19T01:00:00Z', 'is_current': True,
        'feed_source_id': 171, 'market_type_id': 1, 'segment_id': 1,
        'betting_type_id': 1, 'fixture_participant_id': 11}
_sum = A.to_summary(_row, '2026-09-19T01:05:00Z', 19, 'sw1', '{}')
check('a BRAND-NEW row carries last_seen_at, and it equals observed_at — the '
      'two clocks coincide on a first sighting and diverge from the next sweep',
      _sum.get('last_seen_at') == _sum.get('observed_at') == '2026-09-19T01:05:00Z',
      _sum.get('last_seen_at'))

check('the refresh payload moves last_seen_at and NOTHING that would break '
      'first-write-wins — no observed_at, no price, no inserted_on',
      set(A.OBS_REFRESH_COLS) == {'row_key', 'fixture_id', 'state', 'last_seen_at'},
      str(sorted(A.OBS_REFRESH_COLS)))
for _forbidden in ('observed_at', 'price_decimal', 'inserted_on', 'is_opener', 'sweep_id'):
    check(f'...specifically, {_forbidden} is NOT in it — a merge pass overwrites '
          f'every column it is sent, and that one is unrefetchable',
          _forbidden not in A.OBS_REFRESH_COLS)

# The two-pass insert, over a stubbed transport. This is the behaviour, not the
# constant: a payload that never leaves the process would satisfy every
# assertion above and advance no clock at all.
_calls = []
def _fake_sb(method, path, url, key, body=None, headers=None, timeout=None):
    _calls.append({'method': method, 'path': path, 'body': body,
                   'prefer': (headers or {}).get('Prefer', '')})
    return ([] if 'ignore-duplicates' in (headers or {}).get('Prefer', '') else None), None
_real_sb = A.sb_request
A.sb_request = _fake_sb
_n, _f = A.insert_rows('u', 'k', [dict(_sum, row_key='nk_a', state='current')])
A.sb_request = _real_sb
check('insert_rows makes TWO statements, not one', len(_calls) == 2, str(len(_calls)))
check('pass 1 is ignore-duplicates, so an existing observation is untouched',
      'ignore-duplicates' in _calls[0]['prefer'])
check('pass 2 is merge-duplicates, so an existing row IS updated',
      len(_calls) > 1 and 'merge-duplicates' in _calls[1]['prefer'])
check('pass 2 carries ONLY the refresh columns',
      len(_calls) > 1 and set(_calls[1]['body'][0]) <= set(A.OBS_REFRESH_COLS),
      str(sorted(_calls[1]['body'][0])) if len(_calls) > 1 else '-')
check('pass 2 actually carries a last_seen_at value',
      len(_calls) > 1 and _calls[1]['body'][0].get('last_seen_at') == '2026-09-19T01:05:00Z')

# A silent pass-2 failure is the exact defect the ruling exists to remove, so it
# must be counted, not logged past.
_calls2 = []
def _fail_pass2(method, path, url, key, body=None, headers=None, timeout=None):
    pref = (headers or {}).get('Prefer', '')
    _calls2.append(pref)
    if 'merge-duplicates' in pref:
        return None, (400, '23502 null value in column "observed_at"')
    return [], None
A.sb_request = _fail_pass2
_n2, _f2 = A.insert_rows('u', 'k', [dict(_sum, row_key='nk_b', state='current')])
A.sb_request = _real_sb
check('a FAILED last_seen_at refresh is counted as a failure — the clock not '
      'advancing on a green sweep is the whole defect',
      _f2 == 1, f'failed={_f2}')

check('the projection reads last_seen_at for the NOW clock',
      "newest.get('last_seen_at')" in _CODE)
check('...and falls back to observed_at for rows written before the migration, '
      'where observed_at IS the last time we saw them',
      "or newest.get('observed_at')" in _CODE)
# BEHAVIOURAL, not a string search: the first draft of this assertion sliced the
# source around a marker and went red against correct code, because the new
# OBS_COLUMNS comment mentions last_seen_at in the sliced region. It was
# measuring the comment, not the rule. This drives the real function instead.
_openers = [
    {'is_opener': True, 'price_decimal': '2.10', 'inserted_on': '2026-09-19T00:00:00Z',
     'observed_at': '2026-09-19T00:02:00Z', 'last_seen_at': '2026-09-19T09:00:00Z'},
    {'is_opener': True, 'price_decimal': '2.10', 'inserted_on': '2026-09-19T00:00:00Z',
     'observed_at': '2026-09-19T00:30:00Z', 'last_seen_at': '2026-09-19T09:00:00Z'},
]
_op = K.open_of(_openers)
check('the OPEN clock is the FIRST sighting and does NOT move to last_seen_at — '
      'a re-served opener must not drift its own "when did we first see it"',
      _op[3] == '2026-09-19T00:02:00Z', str(_op[3]))

_SCHEMA = open(os.path.join(HERE, 'ten232-kibl-schema.sql')).read()
check('the column is added NULLABLE and backfilled from observed_at — a '
      '"not null default now()" would stamp every historical row with the '
      "migration's own clock and fabricate the freshness it measures",
      'add column if not exists last_seen_at timestamptz;' in _SCHEMA
      and 'set last_seen_at = observed_at' in _SCHEMA)
check('observed_at gains a DEFAULT, without which the partial merge pass 400s '
      'on 23502 for every row even though every row is an update',
      'alter column observed_at set default now()' in _SCHEMA)

# ─────────── the write-back crash of run 35413651657, as a standing check ───
# Every measurement in that run printed — the ship gate, the limb check, item 9,
# item 4 — and then main() died at `dict(st)` with "TypeError: 'float' object is
# not iterable", because a measurement block I had added rebound `st`, the
# accumulator, to a float. The numbers were sound and the PERSISTENCE never
# happened, on a run that looked complete until its last line.
#
# ⚠️ WHAT THIS CHECK IS, HONESTLY. It is NARROW: it asserts that main()'s own
# accumulator name is bound exactly once. I tried two general rules first —
# "a name assigned a Counter is never rebound" and "a name bound by tuple-unpack
# is never bound another way" — and neither is fit to ship. The first does not
# even catch this defect (main()'s `st` comes out of build_rows() by unpacking,
# so no Counter literal is assigned to it in main at all) and would have passed
# on the broken file. The second catches it but fires on NINE clean sites in
# this one module, and a gate that cries wolf nine times trains its reader to
# skip it. So: a narrow assertion that is true, rather than a general one that
# is either vacuous or noise.
print('\naccumulator shadowing — the run-35413651657 class')
import ast as _ast


def _bind_count(code, func, name):
    """How many times `name` is BOUND inside `func`, not counting nested defs."""
    tree = _ast.parse(code)
    fn = next((n for n in _ast.walk(tree)
               if isinstance(n, _ast.FunctionDef) and n.name == func), None)
    if fn is None:
        return None
    nodes, stack = [], list(fn.body)
    while stack:
        n = stack.pop()
        nodes.append(n)
        # Do not cross into a nested def: `_tally`'s own locals are its own.
        if isinstance(n, (_ast.FunctionDef, _ast.AsyncFunctionDef, _ast.Lambda)):
            continue
        stack.extend(_ast.iter_child_nodes(n))
    seen = 0
    for n in nodes:
        tgts = []
        if isinstance(n, _ast.Assign):
            tgts = list(n.targets)
        elif isinstance(n, _ast.For):
            tgts = [n.target]
        for t in tgts:
            names = ([t] if isinstance(t, _ast.Name)
                     else [e for e in getattr(t, 'elts', []) if isinstance(e, _ast.Name)])
            seen += sum(1 for x in names if x.id == name)
    return seen

check("main()'s accumulator `st` is bound exactly once — it is built by "
      "build_rows() and read at the end as dict(st), so any rebinding between "
      "the two kills the write-back after every measurement has printed",
      _bind_count(_CODE, 'main', 'st') == 1, str(_bind_count(_CODE, 'main', 'st')))

# CONTROL: restore the exact line that broke run 35413651657 and re-run the same
# function. Without this, "bound once" is also what a checker that had stopped
# parsing returns.
_mut = _CODE.replace(
    "            _start_ts, sch = r.get('start_ts'), epoch(r.get('scheduled'))",
    "            st, sch = r.get('start_ts'), epoch(r.get('scheduled'))")
check('the mutation anchor still exists — otherwise the control is vacuous',
      _mut != _CODE)
check('CONTROL: restoring that line takes the count to 2, so the check fires',
      _bind_count(_mut, 'main', 'st') == 2, str(_bind_count(_mut, 'main', 'st')))

# ---------------------------------------------------------------------------
# fix-all 2026-11-01: fetch_all pages by key, never by deep OFFSET. The fake server
# times out (57014) on any OFFSET past 3,000 rows — what Postgres did on
# oddspapi_fixtures / oddspapi_line_summary from 31 Oct 13:46Z — and once on a keyset page.
# ---------------------------------------------------------------------------
def _ks_table():
    rows = []
    for f in range(1, 1601):                       # 1,600 fixtures, 1–4 rows each, split across pages
        for side in range(1 + f % 4):
            rows.append({'fixture_id': f'id{f:06d}', 'side': side})
    return rows
_KS = _ks_table()
def _ks_server(fail_once=True):
    state = {'failed': not fail_once, 'calls': 0}
    def call(method, path, url, key):
        state['calls'] += 1
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)
        rows = sorted(_KS, key=lambda r: (r['fixture_id'], r['side']))
        lim = int(q['limit'][0]); off = int(q.get('offset', ['0'])[0])
        if off > 3000:
            return None, (500, '{"code":"57014","message":"canceling statement due to statement timeout"}')
        if 'fixture_id' in q:
            lo = q['fixture_id'][0].split('.', 1)[1]
            rows = [r for r in rows if r['fixture_id'] >= lo]
            if not state['failed']:
                state['failed'] = True
                return None, (500, '{"code":"57014"}')
        return json.dumps(rows[off:off + lim]).encode(), None
    return call, state
import urllib.parse, json
_call, _st = _ks_server()
_rows, _err = K.fetch_all('u', 'k', 'oddspapi_line_summary', 'fixture_id,side', '&market=eq.x',
                          order='fixture_id.asc,side.asc', _sb=_call, sleep=lambda s: None)
check('fetch_all keyset: every row read exactly once, in order, past the deep-offset timeout',
      _err is None and _rows == sorted(_KS, key=lambda r: (r['fixture_id'], r['side'])),
      f'err={_err} got={len(_rows)} of {len(_KS)}')
check('fetch_all keyset: a page that timed out once was asked again (not a failed run)', _st['failed'])
check('fetch_all keyset: a page never cuts a fixture in half (no duplicate, no gap)',
      len({(r['fixture_id'], r['side']) for r in _rows}) == len(_KS))
_call2, _ = _ks_server(fail_once=False)
_o_rows, _o_err = K._fetch_all_offset('u', 'k', 'oddspapi_line_summary', 'fixture_id,side', '', 'fixture_id.asc,side.asc',
                                      _call2, lambda s: None)
check('CONTROL: the old OFFSET read fails on the same server (57014 past row 3,000)', _o_err is not None and len(_o_rows) <= 4000)
# A table whose order column is not selected (or one key fills a page) still reads in full by OFFSET.
_small = [{'side': i} for i in range(1500)]
def _plain(method, path, url, key):
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)
    off = int(q.get('offset', ['0'])[0]); return json.dumps(_small[off:off + int(q['limit'][0])]).encode(), None
_p_rows, _p_err = K.fetch_all('u', 'k', 'kibl_now_gaps', 'side', order='id.asc', _sb=_plain, sleep=lambda s: None)
check('fetch_all: no key column in the rows → falls back to OFFSET and still reads all 1,500', _p_err is None and _p_rows == _small)

print()
print('\nThe in-play close (founder 2026-11-03): the cut is Bet105\'s own switch, capped at the first point we saw played')
_KEY = '2026-09-18|alcaraz|zverev'
def _ipobs(sus_at):
    return {77: [cur(1.50, T % (6, 0), T % (11, 50), opener=True, side_id=2, fixture_participant_id=1),
                 cur(2.60, T % (6, 0), T % (11, 50), opener=True, side_id=3, fixture_participant_id=2),
                 obs(0.0, sus_at, side_id=2, fixture_participant_id=1, last_seen_at=sus_at),
                 obs(0.0, sus_at, side_id=3, fixture_participant_id=2, last_seen_at=sus_at)]}
_ipst = {(_KEY, 'alcaraz'): [(_E(T % (11, 0)), 1.45), (_E(T % (11, 56)), 1.40)],
         (_KEY, 'zverev'): [(_E(T % (11, 0)), 2.80), (_E(T % (11, 56)), 3.00)]}
_ipx = {_KEY: {'flag': _E(T % (11, 50)), 'play': _E(T % (12, 1)), 'player1': 'Carlos Alcaraz', 'player2': 'Alexander Zverev'}}
def _ip(obs_, stream_, ipx=_ipx, mod=K):
    return mod.build_rows(_fx, obs_, _ix, _E(T % (13, 0)), stream=stream_, inplay_index=ipx)
_b, _bst, _, _ = _ip(_ipobs(T % (11, 57)), _ipst)
check('SWITCH: the last stream price before Bet105\'s 0.000 at 11:57 is the close (1.40 / 3.00), cut AT the switch',
      sorted(r['close_price'] for r in _b) == [1.40, 3.00] and all(r['start_ts'] == K.iso(_E(T % (11, 57))) and r['start_ts_source'] == K.INPLAY_SRC_SWITCH for r in _b),
      [(r['close_price'], r['start_ts'], r['start_ts_source']) for r in _b])
check('...counted as cut at the switch', _bst['close_cut_bet105-switch'] == 1, dict(_bst))
# A suspension outside the existing five-minute window cannot certify its own close.
for seconds, allowed in [(300, True), (301, False), (104000, False)]:
    play = _ipx[_KEY]['play']
    switch = play - seconds
    ticks = [{'price_decimal': 2.23, 'inserted_on': K.iso(switch - 100)},
             {'price_decimal': 0, 'inserted_on': K.iso(switch)}]
    cut = K.inplay_cut(ticks, [], _ipx[_KEY])
    check(f'suspension {seconds}s before play', cut == ((switch, K.INPLAY_SRC_SWITCH) if allowed else (play, K.INPLAY_SRC_POINT)), cut)
check('a flag without a point does not validate an old suspension',
      K.inplay_cut(ticks, [], {'flag': play, 'play': None})[0] is None)
_early, _, _, _ = _ip(_ipobs(T % (11, 54)), {k: v[:1] for k, v in _ipst.items()})
check('a stale marker with no resumption leaves both prices blank, even on the stream',
      len(_early) == 2 and all(r['start_ts_source'] == K.INPLAY_SRC_POINT and r['close_price'] is None for r in _early), _early)
_late = {k: v + [(_E(T % (12, 3)), (1.30 if k[1] == 'alcaraz' else 3.60))] for k, v in _ipst.items()}
_b, _bst, _, _ = _ip(_ipobs(T % (12, 10)), _late)
check('FIRST POINT: Bet105 suspends only at 12:10, after the first point (12:01) — cut at the first point, and the 12:03 '
      'price (in play) is never the close',
      sorted(r['close_price'] for r in _b) == [1.40, 3.00] and all(r['start_ts_source'] == K.INPLAY_SRC_POINT and r['start_ts'] == K.iso(_E(T % (12, 1))) for r in _b),
      [(r['close_price'], r['start_ts'], r['start_ts_source']) for r in _b])
_up = _ip(_ipobs(T % (11, 57)), _ipst, ipx={})[0]
_old = K.build_rows(_fx, _ipobs(T % (11, 57)), _ix, _E(T % (13, 0)), stream=_ipst)[0]
check('NOT LIVE: a match our poller never saw go live keeps the ladder (a pause is never a switch) — rows equal the old build',
      [(r['close_price'], r['start_ts']) for r in _up] == [(r['close_price'], r['start_ts']) for r in _old],
      ([(r['close_price'], r['start_ts']) for r in _up], [(r['close_price'], r['start_ts']) for r in _old]))
_resumed = {77: _ipobs(T % (11, 40))[77] + [cur(1.42, T % (11, 45), T % (11, 50), side_id=2, fixture_participant_id=1)]}
_b, _, _, _ = _ip(_resumed, _ipst)
check('a mid-day pause the market came back from is not the switch (the switch is AFTER the last real price): cut at the first point',
      all(r['start_ts_source'] == K.INPLAY_SRC_POINT for r in _b), [r['start_ts_source'] for r in _b])
_src = open(K.__file__).read()
_M = types.ModuleType('M'); _M.__file__ = K.__file__
exec(compile(_src.replace("if at_off(switch, play):", "if switch is not None:"), K.__file__, 'exec'), _M.__dict__)
_b, _, _, _ = _ip(_ipobs(T % (12, 10)), _late, mod=_M)
check('MUTANT caught: without the first-point cap the in-play 12:03 price becomes the close',
      sorted(r['close_price'] for r in _b) != [1.40, 3.00], [r['close_price'] for r in _b])
_schema = open(os.path.join(os.path.dirname(os.path.abspath(K.__file__)), 'ten225-card-state-schema.sql')).read()
_cks = re.findall(r"odds_card_state_start_src_ck\s+CHECK \(start_ts_source IN \(([^)]*)\)\)", _schema)
check('every start source the builder writes is allowed by odds_card_state_start_src_ck (4 Nov: the in-play sources '
      'were not, and every row of the build was rejected)',
      _cks and all(all(f"'{x}'" in ck for x in ('oddspapi', 'api-tennis-live', K.INPLAY_SRC_SWITCH, K.INPLAY_SRC_POINT, 'none')) for ck in _cks)
      and len(_cks) >= 2, _cks)
check('main() reads play_seen_at and hands the in-play index to build_rows',
      "first_player,second_player,play_seen_at" in _src and 'inplay_index = index_inplay(flip_rows)' in _src)

if FAILED:
    print(f'{len(FAILED)} FAILED: {FAILED}')
    sys.exit(1)
print('all checks passed')

# ---------------------------------------------------------------------------
# MUTATION CONTROL RESULT — filled in by the run that ships this file. A harness
# that has never been shown to fail is a harness that proves nothing.
# ---------------------------------------------------------------------------
