#!/usr/bin/env python3
"""TEN-225 Part 3 — publish odds_card_state to the static site.

WHY THIS FILE EXISTS
--------------------
`odds_card_state` is a Postgres table with RLS on and zero policies. The product
is a static GitHub-Pages app. There is no read path between the two and there is
not going to be one: giving a browser a key that can read this table is a bigger
change than any surface here justifies, and an anon policy on an odds table held
under a partner grant is not a thing to add as a side effect of wiring a column.

So the page reads a FILE. This job is the only writer of that file. It runs in
Actions (where the service key lives), projects the selected rows into the
smallest shape three surfaces can render, and commits it.

WHAT IT PUBLISHES, AND WHAT IT REFUSES TO
-----------------------------------------
Published: `is_selected` match-winner rows only. `is_selected` is set by the
selection pass and defaults FALSE, so a row no pass has judged publishes
nothing. That is the safe direction — the alternative is a page rendering a
book the selection pass would have rejected.

Keyed by `match_key` (day + both surname keys, sorted) because that is the only
identifier the three feeds share. The board does not know an oddspapi fixture id
or a Kibl fixture id and never will.

Sides are keyed by SURNAME KEY, not by '1'/'2'. The board's p1/p2 ordering is
api-tennis's, the row's side ordering is the pricing feed's, and those are not
the same ordering — a published '1'/'2' would make every render a bet on two
feeds agreeing about who is listed first. A surname key cannot be swapped.

FOUNDER RULES ENCODED HERE (2026-09-18), not left to the renderer:
  * One book per fixture, all three values from that book, no mixing. Enforced
    by dropping a match whose selected rows disagree about the book, and
    counting it — not by picking one.
  * "One-sided reliable close = dash on both sides." Enforced here, so a
    renderer cannot forget it and no surface can show a half-close.
  * Missing is a dash, never zero. Absent keys in the JSON; the renderer dashes.
  * Book name and Open timestamp travel WITH the price, in the same object, so
    a surface cannot render one without the other.

Reads SUPABASE_URL / SUPABASE_SECRET_KEY. Stdlib only. Secrets never printed.
"""
import argparse
import collections
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'odds-card-state.json')
MATCHES = os.path.join(HERE, 'matches.json')

sys.path.insert(0, HERE)
from ten225_switch import at_off
from ten225_names import match_key as mk_of, name_key  # noqa: E402

MARKET = 'match winner'
# Days either side of the board's own date span that still get published. See
# board_window() for why this is not zero and why it is much wider than the gap
# it has to cover.
WINDOW_MARGIN_DAYS = 7
PAGE = 1000                 # PostgREST caps a page here; asking for more truncates
READ_RETRIES = 3            # a page that times out (5xx) is asked again, then fails loudly
MIN_N = 30                  # standing rule: flag anything below this


# ------------------------------------------------------------------ plumbing
def creds():
    url = (os.environ.get('SUPABASE_URL') or '').rstrip('/')
    key = os.environ.get('SUPABASE_SECRET_KEY') or ''
    if not url or not key:
        print('::error::SUPABASE_URL / SUPABASE_SECRET_KEY are not both set. '
              'This script runs in Actions, where those secrets live.')
        sys.exit(1)
    return url, key


def fetch_all(url, key, table, cols, extra='', sleep=time.sleep, opener=None):
    """Read a table, paged.

    PostgREST caps a page at 1,000 rows however many you ask for, so the page
    size is pinned AT the cap and the walk stops only on a SHORT page. A
    previous rebuild on this codebase was silently truncated by trusting one
    unpaged read; asking for more than 1,000 makes `len(rows) < PAGE` true on
    the first full page and stops the walk at 1,000, which is the same bug
    wearing a bigger number.

    A page that answers 5xx (57014 statement timeout, 544 connection timeout)
    is asked again from the same offset, up to READ_RETRIES, then the run fails
    — never a short read. A 4xx fails at once. Run 40978817609 (30 Oct) lost
    its publish to one 57014 on this read after the card write had landed.
    """
    opener = opener or urllib.request.urlopen
    out, offset = [], 0
    while True:
        q = f'/rest/v1/{table}?select={urllib.parse.quote(cols)}{extra}' \
            f'&limit={PAGE}&offset={offset}'
        for attempt in range(1, READ_RETRIES + 1):
            req = urllib.request.Request(
                url + q, method='GET',
                headers={'Authorization': f'Bearer {key}', 'apikey': key})
            try:
                with opener(req, timeout=300) as r:
                    body = r.read()
                    READ_STATS['gets'] += 1
                    READ_STATS['bytes'] += len(body)
                    READ_STATS[f'gets_{table}'] += 1
                    rows = json.loads(body.decode('utf-8'))
                break
            except urllib.error.HTTPError as e:
                msg = e.read()[:300].decode('utf-8', 'replace')
                if e.code < 500 or attempt == READ_RETRIES:
                    print(f'::error::{table} read failed ({e.code}): {msg}')
                    sys.exit(1)
                print(f'{table}: page at offset {offset} failed ({e.code}: {msg[:120]}); '
                      f'retry {attempt}/{READ_RETRIES - 1}')
                sleep(10 * attempt)
        out.extend(rows)
        if len(rows) < PAGE:
            return out
        offset += PAGE


def _f(v):
    """A number as a float, or None. Never 0.0 as a stand-in for ABSENT.

    PostgREST serialises `numeric` as a STRING. float('') raises and
    float(None) raises, so both are caught here rather than at the call site —
    a numeric that arrived as '' has to dash, not crash the publish.

    A genuine 0 is PRESERVED here, because this also coerces `open_limit`, where
    a zero stake limit is a real fact about a market and not a missing value.
    Prices go through _px() below, which is stricter for a measured reason.
    """
    if v is None or v == '':
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _px(v):
    """A PRICE as a float, or None. A zero or negative price is ABSENT.

    ── MEASURED, AND IT WAS LIVE ───────────────────────────────────────────────
    Deployed odds-card-state.json, generatedAt 2026-09-18T05:17:40Z: two
    published side-rows carried `now: 0` — 2026-09-18|kwon|suresh, both sides,
    book sports411 — on a fixture that was on THAT DAY'S BOARD.

    Downstream every reader tests `!= null`, and `0 != null` is true. So the zero
    rendered as the price 0.00 on the card face, handed the FAV chip to the other
    player off a 0/0 line, and scored a fabricated -100% move that takes the top
    of the Biggest-market-move sort and headlines its tile. A feed zero means
    "this market is not priced", which is a dash — the standing rule, verbatim.

    Split from _f() rather than tightening it: _f also coerces `open_limit`,
    where 0 is a real limit and not an absence, and one function cannot hold both
    rules. Decimal odds are strictly greater than 1, so `> 0` is a floor far
    below anything real and cannot reject a genuine price.

    The renderer carries its own guard (`_ocsSanePx` in the dashboard) because
    fixing the publisher does not un-ship a file already deployed with zeros in
    it, and because a guard at one end is a guard someone forgets at the other.
    """
    f = _f(v)
    return f if (f is not None and f > 0) else None


# -------------------------------------------------------------------- shaping
# Egress (TEN-270, founder 2026-09-24T10:16Z): what this run pulled from
# Supabase, printed in the report so before/after is measured, not estimated.
READ_STATS = collections.Counter()
ID_CHUNK = 150          # fixture ids per `in.(…)` GET — keeps the URL well under limits
CARD_COLS = ('fixture_id,id_space,book,market,side,line,match_key,book_rank,'
             'is_selected,ts_kind,open_price,open_ts,open_limit,open_observed_at,'
             'now_price,now_ts,now_observed_at,'
             'close_price,close_ts,close_within_60,start_ts,start_ts_source,start_reject_reason,'
             'source,label')


def read_inputs(url, key, window, fetch=None):
    """The three reads build() needs, filtered ON THE SERVER to what it can use.

    WHY (TEN-270 egress, measured 2026-09-24): this job pages the WHOLE of
    odds_card_state (34,737 rows, 35 GETs) and oddspapi_fixtures (~50 GETs)
    every ~5 min, to publish ~1,230 matches — 28,928 of the 34,737 rows were
    then discarded as outside the board window or unselected. build() keeps
    only `is_selected` match-winner rows whose match_key date is inside the
    board window, and looks fixtures up only for the rows it keeps, so the
    same filters applied by PostgREST give build() the identical input rows
    (pinned by test-ten225-publish-reads.py) at a fraction of the bytes.

    An empty board (window None) reads everything, as before: a window
    computed from no data would be a guess.
    """
    fetch = fetch or fetch_all
    lo, hi = window
    extra = f'&market=eq.{urllib.parse.quote(MARKET)}&is_selected=eq.true'
    if lo and hi:
        hi_next = (datetime.fromisoformat(hi) + timedelta(days=1)).date().isoformat()
        # match_key is 'YYYY-MM-DD|a|b', so a text range on it is a date range.
        extra += f'&match_key=gte.{lo}&match_key=lt.{hi_next}'
    # A stable order: offset paging over a table the sweep may be writing needs one.
    extra += '&order=match_key.asc,fixture_id.asc,book.asc,side.asc,line.asc'
    rows = fetch(url, key, 'odds_card_state', CARD_COLS, extra=extra)

    def by_ids(table, cols, space):
        ids = sorted({str(r.get('fixture_id')) for r in rows
                      if r.get('id_space') == space and r.get('fixture_id') is not None})
        out = {}
        for i in range(0, len(ids), ID_CHUNK):
            chunk = ','.join(ids[i:i + ID_CHUNK])
            for r in fetch(url, key, table, cols, extra=f'&fixture_id=in.({chunk})'):
                out[str(r['fixture_id'])] = r
        return out

    oddspapi_fx = by_ids('oddspapi_fixtures',
                         'fixture_id,player1,player2,category_name,tournament_name', 'oddspapi')
    kibl_fx = by_ids('kibl_fixtures', 'fixture_id,player1_name,player2_name,league_id', 'kibl')
    return rows, oddspapi_fx, kibl_fx


def side_names(row, oddspapi_fx, kibl_fx, board_fx):
    """This row's fixture -> (player1_name, player2_name), or (None, None).

    Side '1' is the fixture's FIRST-named player and side '2' the second, in
    every one of the three id spaces — for kibl that is the adjudicated result
    of the side-mapping gate (lower fixture_participant_id = first-named), which
    passed 19/10/0 before this file was allowed to read it.
    """
    fid, space = str(row.get('fixture_id') or ''), row.get('id_space')
    if space == 'oddspapi':
        fx = oddspapi_fx.get(fid) or {}
        return fx.get('player1'), fx.get('player2')
    if space == 'kibl':
        fx = kibl_fx.get(fid) or {}
        return fx.get('player1_name'), fx.get('player2_name')
    if space == 'api-tennis':
        fx = board_fx.get(fid) or {}
        return fx.get('p1'), fx.get('p2')
    return None, None


def build(rows, oddspapi_fx, kibl_fx, board_fx, window=(None, None)):
    """Selected odds_card_state rows -> the published by-key map.

    Pure: every input is a plain dict, so the harness can drive it without a
    network or a database. Returns (by_key, stats).
    """
    st = collections.Counter()
    grouped = collections.defaultdict(list)
    lo, hi = window

    for r in rows:
        if r.get('market') != MARKET:
            st['skip_not_match_winner'] += 1
            continue
        if not r.get('is_selected'):
            st['skip_not_selected'] += 1
            continue
        mkey = r.get('match_key')
        if not mkey:
            # Unpairable. This is the dash the standing rules ask for: a row we
            # cannot key is a row we cannot put on the right card.
            st['skip_no_match_key'] += 1
            continue
        # Outside the renderable window (see board_window). Counted, never
        # silently dropped: "12,768 archived matches withheld" is a fact the
        # report has to state, because it is the difference between "we have no
        # price" and "we have a price no surface can reach".
        if lo and not (lo <= mkey[:10] <= hi):
            st['skip_outside_board_window'] += 1
            continue
        grouped[mkey].append(r)

    by_key = {}
    for mkey, rs in sorted(grouped.items()):
        books = {r.get('book') for r in rs}
        if len(books) > 1:
            # "One book per fixture, all three values from that book, no
            # mixing." Two books under one key means the selection pass and
            # this projection disagree about identity; publishing either would
            # be a guess. Drop the match and say so.
            st['drop_mixed_book'] += 1
            continue
        sources = {r.get('source') for r in rs}
        if len(sources) > 1:
            st['drop_mixed_source'] += 1
            continue

        sides = {}
        bad = False
        for r in rs:
            p1, p2 = side_names(r, oddspapi_fx, kibl_fx, board_fx)
            who = p1 if str(r.get('side')) == '1' else p2 if str(r.get('side')) == '2' else None
            nk = name_key(who) if who else None
            if not nk:
                # We hold a price but cannot say whose it is. Never guess a side.
                st['drop_unresolved_side'] += 1
                bad = True
                break
            if nk in sides:
                st['drop_duplicate_side'] += 1
                bad = True
                break
            sides[nk] = {
                'open': _px(r.get('open_price')), 'openTs': r.get('open_ts'),
                'openLimit': _f(r.get('open_limit')),
                'now': _px(r.get('now_price')), 'nowTs': r.get('now_ts'),
                'close': _px(r.get('close_price')), 'closeTs': r.get('close_ts'),
            }
            # TEN-253 ruling 2 — "Store a flag on every Close: within 60 minutes,
            # yes or no." Travels WITH the close so no surface can compute a
            # number from a close without seeing it. Emitted only beside a close;
            # a close with no stored flag predates the flag and passed the old
            # 60-minute rule, which is the only way a close was ever stored then.
            if sides[nk]['close'] is not None:
                sides[nk]['closeW60'] = r.get('close_within_60') is not False
            # ── BOTH CLOCKS (founder ruling 2026-09-18 09:33Z, items 1 + 3) ──
            # `openTs`/`nowTs` are the PRICE's clock; these two are OURS. The
            # page needs both: one answers "how stale is the line", the other
            # "how stale is our copy", and the hover now prints them side by
            # side. Emitted ONLY when present — an absent key is the dash, and
            # a NULL written as a key would make every row look like it carried
            # a clock it does not have. This also keeps the payload off the 602
            # oddspapi rows that genuinely have no observation clock.
            for k, col in (('openObs', 'open_observed_at'),
                           ('nowObs', 'now_observed_at')):
                if r.get(col):
                    sides[nk][k] = r[col]
        if bad or not sides:
            continue

        # The two surname keys the match_key itself declares. A published side
        # that is not one of them would land on nobody's card, or worse, on
        # somebody else's.
        declared = set(mkey.split('|')[1:])
        if set(sides) != declared:
            st['drop_side_key_mismatch'] += 1
            continue

        # FOUNDER RULE (2026-09-18, 1b): "One-sided reliable close = dash on
        # both sides." A close on one player without the other's is not half a
        # market, it is an unusable one — the delta, the upset test and the
        # implied split all need the pair. Enforced HERE so no renderer can
        # forget it, and counted so the report can say how often it bites.
        if any(s['close'] is None for s in sides.values()) \
           and any(s['close'] is not None for s in sides.values()):
            for s in sides.values():
                s['close'] = None
                s['closeTs'] = None
                s.pop('closeW60', None)
            st['close_voided_one_sided'] += 1

        r0 = rs[0]
        entry = {
            'book': r0.get('book'),
            'source': r0.get('source'),
            'tsKind': r0.get('ts_kind'),
            'startTsSource': r0.get('start_ts_source'),
            'sides': sides,
        }
        # WHOSE clock closeTs is. On Kibl it is OUR last sighting capped at the
        # start (TEN-253 Fix 1), not Kibl's insert time, so it must not borrow
        # the row's 'vendor-insert' label.
        if any(s['close'] is not None for s in sides.values()):
            entry['closeTsKind'] = 'sighting' if r0.get('source') == 'kibl' else r0.get('ts_kind')
        # The actual start the close was cut at, so the hover can say "last
        # seen X min before start" from the same instant the rule used.
        if r0.get('start_ts') and any(s['close'] is not None for s in sides.values()):
            entry['startTs'] = r0['start_ts']
        if r0.get('label'):
            entry['label'] = r0['label']
        by_key[mkey] = entry

        st['matches'] += 1
        if all(s['open'] is not None for s in sides.values()):
            st['with_open_both'] += 1
        if all(s['now'] is not None for s in sides.values()):
            st['with_now_both'] += 1
        if all(s['close'] is not None for s in sides.values()):
            st['with_close_both'] += 1
            st['with_close_both_within60' if all(s.get('closeW60') for s in sides.values())
               else 'with_close_both_older'] += 1
        st[f'src_{r0.get("source")}'] += 1
        st[f'book_{r0.get("book")}'] += 1

    return by_key, st


REAL_CLOSE_MAX_LAG_S = 300     # founder ruling 2026-11-01: a real close is seen within 300 s before the verified start
RECHECK_DAYS = 3               # founder ruling 2026-11-01: a match's start / close is re-checked for 3 days, then final


def _epoch(v):
    try:
        return datetime.fromisoformat(str(v).replace('Z', '+00:00')).timestamp()
    except (TypeError, ValueError):
        return None


def real_close(entry):
    """True when an entry carries a REAL close (founder ruling 2026-11-01): both sides priced, a verified start, and each
    side's close sighting within REAL_CLOSE_MAX_LAG_S before it."""
    if not entry or not entry.get('startTs') or entry.get('startTsSource') in (None, 'none'):
        return False
    st = _epoch(entry['startTs'])
    sides = list((entry.get('sides') or {}).values())
    if st is None or len(sides) != 2:
        return False
    for s in sides:
        ct = _epoch(s.get('closeTs'))
        if s.get('close') is None or ct is None or not (0 <= st - ct <= REAL_CLOSE_MAX_LAG_S):
            return False
    return True


CLOSE_KEYS = ('close', 'closeTs', 'closeW60')
ENTRY_CLOSE_KEYS = ('startTs', 'startTsSource', 'closeTsKind')


def _take_close(dst, src):
    for k in ENTRY_CLOSE_KEYS:
        if k in src:
            dst[k] = src[k]
        else:
            dst.pop(k, None)
    for nk, sv in (src.get('sides') or {}).items():
        if nk in (dst.get('sides') or {}):
            for k in CLOSE_KEYS:
                if k in sv:
                    dst['sides'][nk][k] = sv[k]
                else:
                    dst['sides'][nk].pop(k, None)


def check_switches(current, previous, flips):
    """Guard legacy projections too: a stale switch can have a perfect zero lag
    against itself. Only invalidate it with a unique independent play clock.
    Preserve Open and Now. A corrected build can then replace a frozen close.
    """
    times = collections.defaultdict(list)
    for row in flips:
        k = mk_of(row.get('event_date'), row.get('first_player'), row.get('second_player'))
        if k:
            times[k].append(_epoch(row.get('play_seen_at')))
    counts = collections.Counter()
    for source, entries in [('current', current), ('previous', previous)]:
        for k, entry in list(entries.items()):
            if entry.get('startTsSource') != 'bet105-switch' or not entry.get('startTs'):
                continue
            candidates = times.get(k)
            if not candidates:
                day = datetime.fromisoformat(k[:10])
                candidates = [ts for shift in (-1, 1)
                              for ts in times.get((day + timedelta(days=shift)).date().isoformat() + k[10:], ())]
            if len(candidates) != 1 or candidates[0] is None:
                counts['switch_unverified'] += 1
                continue
            if at_off(_epoch(entry['startTs']), candidates[0]):
                continue
            counts['invalid_switch_' + source] += 1
            if source == 'previous':
                # Do not let either real_close or the three-day freeze restore it.
                del entries[k]
            else:
                for field in ENTRY_CLOSE_KEYS:
                    entry.pop(field, None)
                entry['startTsSource'] = 'none'
                for side in entry['sides'].values():
                    side['close'] = side['closeTs'] = None
                    side.pop('closeW60', None)
    return counts


def read_switch_flips(url, key, current, previous):
    days = [k[:10] for doc in (current, previous) for k, entry in doc.items()
            if entry.get('startTsSource') == 'bet105-switch' and entry.get('startTs')]
    if not days:
        return []
    lo = datetime.fromisoformat(min(days)).date() - timedelta(days=1)
    hi = datetime.fromisoformat(max(days)).date() + timedelta(days=1)
    return fetch_all(url, key, 'live_flip_log_current', 'event_date,first_player,second_player,play_seen_at',
                     extra=f'&event_date=gte.{lo}&event_date=lte.{hi}&order=event_key.asc')


def carry_over(by_key, prev_by_key, today, window=(None, None), recheck_days=RECHECK_DAYS):
    """Post-match re-verification guard (founder ruling 2026-11-01), applied to the projection before it is published.

    Every run re-derives every close in the window from the archive (the start re-checked against our live flip and
    Oddspapi's recorded start; never the scheduled time), so a close the start check could not make yesterday can be
    recovered today. Two limits:
      * a REAL close already published is never overwritten — not changed, not dashed, not dropped;
      * a match dated more than `recheck_days` before `today` (YYYY-MM-DD) is final: its close fields stay exactly as
        last published (a dash stays a dash).
    Returns counters."""
    st = collections.Counter()
    cutoff = (datetime.strptime(today, '%Y-%m-%d') - timedelta(days=recheck_days)).strftime('%Y-%m-%d')
    for k, prev in (prev_by_key or {}).items():
        day = k.split('|', 1)[0]
        if window[0] and day < window[0]:
            continue
        cur = by_key.get(k)
        if real_close(prev):
            if cur is None:
                by_key[k] = json.loads(json.dumps(prev)); st['real_close_kept_entry_missing'] += 1
            elif not real_close(cur) or any((cur['sides'].get(n) or {}).get('close') != (sv or {}).get('close')
                                            for n, sv in prev['sides'].items()):
                _take_close(cur, prev); st['real_close_kept'] += 1
            continue
        if day < cutoff and cur is not None:
            before = json.dumps({x: cur.get(x) for x in ENTRY_CLOSE_KEYS} | {n: {x: v.get(x) for x in CLOSE_KEYS} for n, v in cur['sides'].items()}, sort_keys=True)
            _take_close(cur, prev)
            after = json.dumps({x: cur.get(x) for x in ENTRY_CLOSE_KEYS} | {n: {x: v.get(x) for x in CLOSE_KEYS} for n, v in cur['sides'].items()}, sort_keys=True)
            if before != after:
                st['final_after_recheck_window'] += 1
    for k, cur in by_key.items():
        day = k.split('|', 1)[0]
        prev = (prev_by_key or {}).get(k)
        if day >= cutoff and real_close(cur) and not real_close(prev):
            st['real_close_new_or_recovered'] += 1
    return st


def board_window(matches, margin_days=WINDOW_MARGIN_DAYS):
    """The day range the board can actually render, widened by a margin.

    WHY THIS EXISTS, MEASURED. The first real run published all 12,843 archived
    matches: a 4,950,429-byte file, fetched on every page load and again on
    every 3-minute refresh, to answer questions about 75 matches. matches.json
    is a ~3-day rolling window, so 12,768 of those entries could not reach a
    card however long you looked — the page has no fixture to hang them on.
    Publishing them is pure payload, and payload is this app's known bottleneck.

    So the file is cut to the board's own span plus a margin. The margin is not
    cosmetic: matches.json and this file are written by different jobs minutes
    apart, and a board that rolls onto a new day between the two must not find
    its Opens missing. It is deliberately much wider than that gap.

    Returns (lo, hi) as 'YYYY-MM-DD', or (None, None) when the board is empty —
    in which case nothing is withheld, because a window computed from no data
    would be a guess.
    """
    days = sorted({(m.get('date') or '')[:10] for m in matches or [] if m.get('date')})
    if not days:
        return None, None
    lo = (datetime.fromisoformat(days[0]) - timedelta(days=margin_days)).date().isoformat()
    hi = (datetime.fromisoformat(days[-1]) + timedelta(days=margin_days)).date().isoformat()
    return lo, hi


def board_index(matches):
    """matches.json -> {event key: the match}, for the api-tennis side names."""
    out = {}
    for m in matches or []:
        mid = str(m.get('id') or '')
        if mid:
            out[mid] = m
    return out


def board_coverage(matches, by_key):
    """How many of OUR board's matches this file actually fills.

    The number that matters and the one that is easiest not to print. The
    archive can hold thousands of rows and still touch nothing a member sees:
    Kibl prices Challengers, our priced board is Davis Cup and ATP, and the two
    barely intersect. So coverage is measured against the board, per state.
    """
    st = collections.Counter()
    for m in matches or []:
        k = mk_of(m.get('date') or '', m.get('p1'), m.get('p2'))
        bucket = 'completed' if m.get('finalScore') else 'upcoming'
        st[f'board_{bucket}'] += 1
        if not k:
            st[f'board_{bucket}_unkeyable'] += 1
            continue
        e = by_key.get(k)
        if not e:
            st[f'board_{bucket}_uncovered'] += 1
            continue
        st[f'board_{bucket}_covered'] += 1
        sides = e['sides'].values()
        if all(s['open'] is not None for s in sides):
            st[f'board_{bucket}_open'] += 1
        if all(s['now'] is not None for s in sides):
            st[f'board_{bucket}_now'] += 1
        if all(s['close'] is not None for s in sides):
            st[f'board_{bucket}_close'] += 1
    return st


# ----------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=OUT)
    args = ap.parse_args()

    url, key = creds()
    matches = []
    if os.path.exists(MATCHES):
        with open(MATCHES) as fh:
            matches = json.load(fh)
    board_fx = board_index(matches)
    window = board_window(matches)
    rows, oddspapi_fx, kibl_fx = read_inputs(url, key, window)

    by_key, st = build(rows, oddspapi_fx, kibl_fx, board_fx, window)
    # founder ruling 2026-11-01: re-verification keeps a real close and makes a match final after RECHECK_DAYS
    prev = {}
    if os.path.exists(args.out):
        try:
            with open(args.out) as fh:
                prev = json.load(fh).get('byKey') or {}
        except (OSError, ValueError) as e:
            print(f'::error::the previous {os.path.basename(args.out)} could not be read ({e}) — no real close can be guarded this run; not publishing')
            return 1
    import zoneinfo
    today = datetime.now(zoneinfo.ZoneInfo('Europe/Berlin')).strftime('%Y-%m-%d')   # the board's own date
    st.update(check_switches(by_key, prev, read_switch_flips(url, key, by_key, prev)))
    cst = carry_over(by_key, prev, today, window)
    for k2, v2 in cst.items():
        st['reverify_' + k2] = v2
    cov = board_coverage(matches, by_key)

    doc = {
        'generatedAt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'market': MARKET,
        # The window is published WITH the data so a reader can tell "no price"
        # from "outside the file's range" without reading this script.
        'windowFrom': window[0], 'windowTo': window[1],
        'matches': len(by_key),
        'byKey': by_key,
    }
    with open(args.out, 'w') as fh:
        json.dump(doc, fh, separators=(',', ':'), sort_keys=True)
        fh.write('\n')

    size = os.path.getsize(args.out)
    print(f'## TEN-225 Part 3 — published {os.path.basename(args.out)}')
    print(f'rows read       {len(rows)}  (server-filtered: selected, match winner, in window)')
    print(f'supabase reads  {READ_STATS["gets"]} GETs, {READ_STATS["bytes"]:,} bytes  '
          + ' '.join(f'{k[5:]}={v}' for k, v in sorted(READ_STATS.items()) if k.startswith('gets_')))
    print(f'window          {window[0]} .. {window[1]}  '
          f'(board span +/- {WINDOW_MARGIN_DAYS}d)')
    print(f'matches written {len(by_key)}   ({size:,} bytes)')
    if size > 1_000_000:
        print(f'::warning::odds-card-state.json is {size:,} bytes — this file is '
              'fetched on every page load and every refresh; payload is this '
              "app's known bottleneck")
    print('')
    print('projection')
    for k in sorted(st):
        print(f'  {k:<28} {st[k]}')
    print('')
    print('board coverage (what a member actually sees)')
    for k in sorted(cov):
        print(f'  {k:<28} {cov[k]}')
    for bucket in ('upcoming', 'completed'):
        n = cov[f'board_{bucket}']
        if 0 < n < MIN_N:
            print(f'::warning::board_{bucket} n={n} is below {MIN_N} '
                  '(standing rule: flag n < 30)')
    if not by_key:
        # Not an error: an empty archive projection is a real answer and the
        # file still has to exist so the page's fetch does not 404. But it must
        # never pass silently as "wired".
        print('::warning::published 0 matches — every surface will dash')
    return 0


if __name__ == '__main__':
    sys.exit(main())
