// TEN-421 · Trading Report — founder step 13 (2026-10-10), night. A redesign of the TEN-192 page on the step-1
// tokens and the shared components; the architecture, the splits layer and the behaviour are kept.
// Rules: .claude/rules/trading-report.md (sources, counting rules and denominators of every metric, the slate,
// status, prices, names, Updated, the field pool, Pro gating, colour). Reference = OFFICIAL VERSION 1.html → Trading
// Report; design file Trading Report.dc.html (TAB_GROUPS / HIGHLIGHT); the brief wins where it says (override).
//
// SOURCES (all read-only; nothing on this page is generated or seeded):
//   • slate     ← matches.json, filtered and ordered exactly as Today's Matches → Upcoming (matchDayBucket,
//                 isFinishedMatch, the m.time sort), Today or Tomorrow. A match the Live feed shows in play moves to
//                 the Live view (it is not a pre-match row any more).
//   • live      ← the Live page's feed: live_snapshot.board, ATP singles underway (window.LiveTab / LiveFeed
//                 predicates). Interrupted = LiveFeed.isInterrupted; it counts as live (amber pill). Header Live =
//                 In play = underway minus interrupted, the same count as the rail badge and the Live header.
//   • splits    ← trading-splits-index.json + trading-splits/{player_key}.json (build-trading-splits.js, rebuilt
//                 every deploy run): the player's primary tier (tour | chal), the surface of THIS match, the chosen
//                 window (24 months = tiers, 52 weeks = tiers52w, its own cut — never derived from the 24-month tree).
//   • names     ← newsPlayerName (Player Profile / H2H / Live name); events ← sfEventName (canonical event table);
//                 country ← the index meta country through window.SfCountryIoc (unknown → —).
//   • prices    ← the Today's Matches card: _mcNowPair (the card's Now and its book), book name as the card prints it.
//   • Updated   ← build-info.json builtAt (the run that rebuilt the split files), member zone (stennisfy.tz).
//
// Kept TEN-192 rulings: tier colour = the column's field average ±3 pts (pooled over the view, before search and
// column filters); the dim follows the player's own n, tier membership the cell's own denominator; a surfaceless live
// row resolves slate → fixture tournament → dash, never the blended bucket.
//
// Guard: window.FEATURE_TRADING_REPORT must be truthy.

// Country full name → IOC 3-letter code (ESP, ITA, MON, NED), shared by the Trading report's mono country line and the
// Head to Head page's country tags (TEN-402 r1 fix 4). It sits OUTSIDE the report's feature-flag guard so the H2H page
// has it with the report off. Covers every country on the player-profile roster plus the wider tennis set; an unmapped
// name (e.g. "World", a neutral athlete) has no code — callers print the em dash, never a guess.
window.SfCountryIoc = (function () {
  var NAME2IOC = {
    'Argentina':'ARG','Australia':'AUS','Austria':'AUT','Belarus':'BLR','Belgium':'BEL',
    'Bolivia':'BOL','Bosnia and Herzegovina':'BIH','Brazil':'BRA','Bulgaria':'BUL',
    'Canada':'CAN','Chile':'CHI','China':'CHN','Chinese Taipei':'TPE','Colombia':'COL',
    'Croatia':'CRO','Cyprus':'CYP','Czechia':'CZE','Czech Republic':'CZE','Denmark':'DEN',
    'Dominican Republic':'DOM','Ecuador':'ECU','Egypt':'EGY','Estonia':'EST','Finland':'FIN',
    'France':'FRA','Georgia':'GEO','Germany':'GER','Great Britain':'GBR','United Kingdom':'GBR',
    'Greece':'GRE','Hong Kong':'HKG','Hungary':'HUN','Iceland':'ISL','India':'IND','Indonesia':'INA',
    'Iran':'IRI','Ireland':'IRL','Israel':'ISR','Italy':'ITA','Japan':'JPN','Jordan':'JOR',
    'Kazakhstan':'KAZ','Korea':'KOR','South Korea':'KOR','Kosovo':'KOS','Kuwait':'KUW',
    'Latvia':'LAT','Lebanon':'LBN','Lithuania':'LTU','Luxembourg':'LUX','Mexico':'MEX',
    'Moldova':'MDA','Monaco':'MON','Montenegro':'MNE','Morocco':'MAR','Netherlands':'NED',
    'New Zealand':'NZL','North Macedonia':'MKD','Norway':'NOR','Paraguay':'PAR','Peru':'PER',
    'Philippines':'PHI','Poland':'POL','Portugal':'POR','Qatar':'QAT','Romania':'ROU',
    'Russia':'RUS','Saudi Arabia':'KSA','Serbia':'SRB','Slovakia':'SVK','Slovenia':'SLO',
    'South Africa':'RSA','Spain':'ESP','Sweden':'SWE','Switzerland':'SUI','Taiwan':'TPE',
    'Thailand':'THA','Tunisia':'TUN','Turkey':'TUR','Türkiye':'TUR','Ukraine':'UKR',
    'United States':'USA','USA':'USA','Uruguay':'URU','Uzbekistan':'UZB','Venezuela':'VEN',
    'Zimbabwe':'ZIM',
    // TEN-402 r1: the remaining countries on the player-profile roster (Head to Head country tags)
    'Barbados':'BAR','El Salvador':'ESA','Namibia':'NAM','Pakistan':'PAK','United Arab Emirates':'UAE',
  };
  return { NAME2IOC: NAME2IOC, of: function (country) { return (country && NAME2IOC[country]) || null; } };
})();


(function () {
  'use strict';

  if (!window.FEATURE_TRADING_REPORT) return;

  var LT = window.LiveTab;
  var LF = window.LiveFeed;
  var HAS_GATE = LT && typeof LT.isUnderway === 'function' && typeof LT.isAtpSingles === 'function';
  if (!HAS_GATE) console.warn('[trading-report] window.LiveTab gate unavailable — Live view falls back to the feed live flag');

  var SB_URL = (window.SUPABASE_URL || '').replace(/\/$/, '');
  var SB_KEY = window.SUPABASE_ANON_KEY || '';
  var HAS_SB = SB_URL && SB_URL.indexOf('__') !== 0 && SB_KEY && SB_KEY.indexOf('__') !== 0;
  if (!HAS_SB) console.warn('[trading-report] SUPABASE creds not configured — Live view falls back to the feed live flag');

  // ─── config ─────────────────────────────────────────────────────────────────
  var POLL_INTERVAL_MS   = 30000;
  var STALE_THRESHOLD_MS = 60000;
  var SNAPSHOT_ENDPOINT  = SB_URL + '/rest/v1/live_snapshot?select=board,updated_at&limit=1';
  var INDEX_URL          = './trading-splits-index.json';
  var SHARD_BASE         = './trading-splits/';
  var MATCHES_URL        = './matches.json';
  var BUILD_INFO_URL     = './build-info.json';
  // The pipeline's tournament_key → surface lookup, the exact map build-trading-splits.js buckets the shards by. Read
  // only so an in-play fixture ABSENT from matches.json still knows its own surface (TEN-192 gate a0d8fcbe).
  var SURFACES_URL       = './tournament-surfaces.json';
  var SURFACES_MAX_TRIES = 3;
  var SHARD_CONCURRENCY  = 6;

  // Field tiers — the page's only colours (with Interrupted): green above, amber within 3 pts, red below.
  var GREEN = 'var(--pos)', RED = 'var(--neg)', DIM = 'var(--text-label)', DASH = 'var(--text-label)';
  // owner 2026-12-17: figures are white and a badge carries the tone (one look with the Live page); no amber on a figure.
  var TIER_COLOR = { above: GREEN, within: DIM, below: RED };
  var STRONG_PTS = 10;     // a gap of 10 points or more is a filled badge; 4 to 9 an outlined one
  var SURF_LABEL = { hard: 'Hard', clay: 'Clay', grass: 'Grass' };
  var MIN_TIER_DEN = 10;   // a cell is untiered below this denominator
  var TIER_PTS     = 3;    // ±3 percentage points around the field average

  // Column-head labels (caps on the page). The design file's labels where our metric means the same thing; our own
  // words where it does not (founder step 13, Data 7: babb, bbkb, bofs differ from the file — see the rules file).
  // Owner 2026-12-17 ("Yes, build it"): the Live page's words for the same stats, shortened where the group head says the rest.
  var METRIC_LABELS = {
    sh: 'Holds serve', spw: 'Service points won', rpw: 'Return points won', bps: 'Break points saved', bpw: 'Break points won',
    oph: 'Opponent holds',
    htws: 'Holds to win the set', htss: 'Holds to stay in the set', bofs: 'Breaks in first return game', bfsg: 'Broken in first service game',
    babb: 'Loses the break lead', bbk: 'Broken straight back', bbkb: 'Breaks again', gfb: 'Gets the first break',
    ls1fb: 'Wins the match', ls1bf: 'Breaks first in set 2', ls1b1s2: 'Breaks first in set 2', ls1o1s2: 'Opponent breaks first in set 2', bfs2aws1: 'Breaks first in set 2', ws1b1s2: 'Breaks first in set 2',
    wfs: 'Wins set 1', ws2: 'Wins set 2', tbw: 'Wins the tiebreak', ws1w2: 'Wins set 2', ls1ws2: 'Wins set 2', ws1wm: 'Wins the match',
  };
  // One plain sentence per metric, saying what the code counts and over what (founder step 13, Data 7).
  // "Box score" = api-tennis get_fixtures statistics (match period); "point-by-point" = its pointbypoint games,
  // tiebreak games left out; set results come from its set scores.
  // owner 2026-12-17 (tab by tab polish): one short plain sentence each, no data-source words.
  var METRIC_TIPS = {
    sh:  'How often he holds his service games.',
    spw: 'Points he wins on his own serve.',
    rpw: 'Points he wins on the opponent’s serve.',
    bps: 'Break points against him that he saves.',
    bpw: 'Break points he gets that he converts.',
    oph: 'How often his opponents hold serve against him; lower is better.',
    htws: 'How often he holds when serving for the set, for example at 5–4 or 6–5 up.',
    htss: 'How often he holds when serving to stay in the set, for example at 4–5 or 5–6 down.',
    bofs: 'Matches where he breaks the opponent’s first service game.',
    bfsg: 'Matches where he loses his own first service game; lower is better.',
    babb: 'Sets where he breaks and is broken back later in the set, out of sets where he breaks; lower is better.',
    bbk:  'Breaks he gives straight back in his very next service game; lower is better.',
    bbkb: 'Sets where he breaks again after being broken back.',
    gfb:  'Matches where he makes the first break, out of matches with a break.',
    ls1fb: 'Matches he wins after losing set 1.',
    ls1bf: 'After losing set 1, matches where he makes the first break of set 2, out of those with a break in set 2.',
    ls1b1s2: 'After losing set 1, matches where he makes the first break of set 2; a set 2 with no break counts for nobody.',
    ls1o1s2: 'After losing set 1, matches where the opponent makes the first break of set 2; lower is better.',
    bfs2aws1: 'After winning set 1, matches where he makes the first break of set 2, out of those with a break in set 2.',
    ws1b1s2: 'After winning set 1, matches where he makes the first break of set 2.',
    wfs:  'Matches where he wins the first set.',
    ws2:  'Matches where he wins the second set.',
    ws1w2: 'Matches where he wins set 2 after winning set 1.',
    ls1ws2: 'Matches where he wins set 2 after losing set 1.',
    ws1wm: 'Matches he wins after winning set 1; retirements count.',
    tbw: 'Tiebreaks he wins, out of the tiebreaks he plays.',
  };
  // The seven tabs, their column groups and highlighted columns, as in Trading Report.dc.html (TAB_GROUPS,
  // HIGHLIGHT), translated to our metric keys. 'LOST SET 1 FB' (broke first in set 2) = ls1b1s2, 'LOST SET 1 BF'
  // (broken first in set 2) = ls1o1s2 — both over every lost-set-1 match with set 2 played (founder R1), so they do not
  // add to 100 (a set 2 with no break counts in neither).
  // owner 2026-12-17: when one view shows the same name twice (a Playbook with "Wins set 2" in three groups), each of
  // those columns takes its full name, so the head reads without the group line above it.
  var FULL_LABELS = { ws2: 'Wins set 2, all matches', ws1w2: 'Wins set 2 after winning set 1', ls1ws2: 'Wins set 2 after losing set 1',
    ws1b1s2: 'Breaks first in set 2 after winning set 1', ls1b1s2: 'Breaks first in set 2 after losing set 1' };
  function headLabel(mk, codes) {
    var l = METRIC_LABELS[mk] || mk;
    var twice = codes.filter(function (c) { return (METRIC_LABELS[c] || c) === l; }).length > 1;
    return (twice && FULL_LABELS[mk]) || l;
  }
  var GROUP_LABELS = {
    lost: 'After losing set 1', won: 'After winning set 1', serve: 'On serve', ret: 'On return',
    press: 'Serving at the end of a set', first: 'First games of the match', open: 'Who strikes first', bp: 'Break points',
    afterBrk: 'After he breaks', afterBrkn: 'After being broken back', all: 'All matches', pstart: 'Match start', tb: 'Tiebreak',
  };
  // Owner 2026-12-17: six tabs named after the moment of the match, each stat in one place (break points sit in two).
  var COLUMN_SETS = {
    key:     { label: 'Overview',      groups: [['serve', ['sh', 'spw', 'bps']], ['ret', ['rpw', 'bpw', 'oph']]] },
    start:   { label: 'Match start',   groups: [['first', ['bfsg', 'bofs']], ['open', ['gfb', 'wfs']]] },
    closing: { label: 'Closing a set', groups: [['press', ['htws', 'htss']], ['bp', ['bps', 'bpw']], ['tb', ['tbw']]] },   // tbw: owner 2026-12-17
    brk:     { label: 'After a break', groups: [['afterBrk', ['bbk', 'babb']], ['afterBrkn', ['bbkb']]] },
    ahead:   { label: 'A set up',      groups: [['won', ['ws1w2', 'ws1wm', 'ws1b1s2']]] },
    behind:  { label: 'A set down',    groups: [['lost', ['ls1ws2', 'ls1fb', 'ls1b1s2', 'ls1o1s2']]] },
  };
  // owner 2026-12-17: the bet names are back as shortcuts ("Playbooks" menu): each one is a column set of its own.
  var PLAYBOOKS = {
    laysetwinner: { label: 'Lay the set winner',    groups: [['lost', ['ls1ws2', 'ls1b1s2', 'ls1o1s2']], ['won', ['ws1w2', 'ws1wm', 'ws1b1s2']], ['all', ['bpw']]] },
    scalping:     { label: 'Scalping',              groups: [['serve', ['sh', 'spw', 'bps']], ['press', ['htws', 'htss']]] },
    laybreakup:   { label: 'Lay the break up',      groups: [['afterBrk', ['babb', 'bbk']], ['afterBrkn', ['bbkb']], ['pstart', ['gfb', 'bfsg']]] },
    settrading20: { label: 'Set trading 2\u20130',   groups: [['all', ['wfs', 'ws2', 'gfb']], ['won', ['ws1w2']], ['lost', ['ls1ws2']]] },
    layserve:     { label: 'Lay the serve',         groups: [['press', ['htws', 'htss']], ['pstart', ['bofs']], ['bp', ['bps', 'bpw']]] },
    laysetbreak:  { label: 'Lay a set and a break', groups: [['lost', ['ls1o1s2', 'ls1ws2']], ['won', ['ws1w2']], ['afterBrk', ['babb', 'bbk']], ['afterBrkn', ['bbkb']]] }
  };
  var PLAYBOOK_ORDER = ['laysetwinner', 'scalping', 'laybreakup', 'settrading20', 'layserve', 'laysetbreak'];
  PLAYBOOK_ORDER.forEach(function (id) { COLUMN_SETS[id] = PLAYBOOKS[id]; });
  var TAB_ORDER = ['key', 'start', 'closing', 'brk', 'ahead', 'behind'];
  // "Biggest gaps": per match, the three stats where the two players differ most. Not a column set.
  var WAITS_ON_DATA = { tbw: 1 };
  var GAPS_TAB = 'gaps', GAPS_PER_MATCH = 3, GAPS_MIN_COUNT = 20;   // owner 2026-12-17 "raise it to 20": a thin count must not lead a card
  var ALL_CODES = [];
  TAB_ORDER.forEach(function (id) { COLUMN_SETS[id].groups.forEach(function (g) { g[1].forEach(function (mk) { if (ALL_CODES.indexOf(mk) === -1) ALL_CODES.push(mk); }); }); });
  function tabMetrics(id) {
    return (COLUMN_SETS[id] || COLUMN_SETS.key).groups.reduce(function (a, g) { return a.concat(g[1]); }, []);
  }

  var HIGHLIGHT = { key: [], start: [], closing: [], brk: [], ahead: [], behind: [] };

  // Metrics where LOWER is better, so the tier flips (TEN-151 list + the design file's 'LOST SET 1 BF').
  var INVERTED = { oph: 1, bfsg: 1, babb: 1, bbk: 1, ls1o1s2: 1 };
  function isInv(mk) { return !!INVERTED[mk]; }

  var NAME2IOC = window.SfCountryIoc.NAME2IOC;
  function iocOf(country) { return (country && NAME2IOC[country]) || null; }

  // ─── state ──────────────────────────────────────────────────────────────────
  var _active = false, _timer = null, _ticking = false;
  var _underway = null, _liveFixtures = null, _updatedAt = null, _interrupted = null;
  var _matches = null, _index = null, _indexOk = false, _builtAt = null, _shards = {}, _shardFailAt = {};
  var SHARD_RETRY_MS = 120000;   // a failed shard is fetched again after 2 min (a dash until then)
  var _tsurf = null, _tsurfTries = 0;   // tournament_key → 'hard'|'clay'|'grass'; null until loaded
  var _loaded = false, _loading = false, _loadSig = null;
  var _bootstrapped = false, _matchesAt = 0, _matchesDirty = false, _lastUnderwaySig = null;

  var S = {
    tab: 'key',
    live: 'today',        // 'today' (pre-match slate) | 'live' (in-play slate)
    day: 'today',         // 'today' | 'tomorrow'
    surf: 'all',          // 'all' | 'hard' | 'clay' | 'grass' — a ROW FILTER, not a bucket picker
    tour: '',             // '' = all tournaments; else a canonical event name
    win: '24m',           // '24m' | '52w'
    ssurf: 'match',       // which surface the STATS read: 'match' (each player's own match) | 'all' | 'hard' | 'clay' | 'grass'; 24 months only
    q: '',
    sort: 'time',         // 'time' | 'matches' | metric code
    dir: -1,              // -1 = best first, +1 = worst first
    filters: {},          // { [tab]: { [code]: hiddenTiers[] } }
    surfOpen: false, tourOpen: false, pbOpen: false, menu: null, help: false,
  };

  function slateSig() { return S.live + '|' + S.day; }
  var MATCHES_REFRESH_MS = 150000;

  // ─── DOM / util ─────────────────────────────────────────────────────────────
  function grid() { return document.getElementById('tradingGrid'); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pairKey(a, b) {
    var x = Number(a), y = Number(b);
    return (x <= y ? x + ':' + y : y + ':' + x);
  }
  function fmtOdds(v) {
    var n = Number(v);
    if (typeof mxOddsTxt === 'function') return mxOddsTxt(n) || '—';
    return isFinite(n) && n > 0 ? n.toFixed(2) : '—';
  }
  // HH:MM in the member's zone (Account settings → stennisfy.tz), else the browser zone.
  function fmtZoneClock(ms) {
    if (ms == null || !isFinite(ms)) return '—';
    var tz = (typeof newsTz === 'function' && newsTz()) || undefined;
    var f = function (z) {
      return new Intl.DateTimeFormat('en-GB', { timeZone: z, hour: '2-digit', minute: '2-digit', hour12: false })
        .format(new Date(ms)).replace(/^24/, '00');
    };
    try { return f(tz); } catch (e) { return f(undefined); }
  }
  // A card's start time, as Today's Matches prints it (cardFmtStart: member zone; api-tennis times are Berlin).
  function startClockOf(m) {
    if (typeof cardFmtStart === 'function') { try { var t = cardFmtStart(m, false); if (t) return t; } catch (e) {} }
    return '—';
  }
  function playerInitials(name) {
    if (typeof fhIni === 'function') return fhIni(name);
    var w = String(name || '').replace(/\./g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return '?';
    if (w.length === 1) return w[0].slice(0, 2).toUpperCase();
    return (w[0][0] + w[w.length - 1][0]).toUpperCase();
  }
  // The shared display-name formatter: the Player Profile / H2H / Match analysis / News / Live name of the key, else
  // the feed's api-tennis spelling.
  function displayName(key, fallback) {
    if (typeof newsPlayerName === 'function') return newsPlayerName(key, fallback) || '—';
    return fallback || '—';
  }
  function eventLabel(raw) {
    if (!raw) return '';
    return (typeof sfEventName === 'function') ? (sfEventName(raw) || String(raw)) : String(raw);
  }
  // Every read has a 15 s ceiling, so one hung shard cannot hold the page's loading state forever.
  var FETCH_TIMEOUT_MS = 15000;
  function getJSON(url, opts) {
    opts = opts || { cache: 'no-cache' };
    var ctl = (typeof AbortController === 'function') ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, FETCH_TIMEOUT_MS) : null;
    if (ctl) opts.signal = ctl.signal;
    return fetch(url, opts).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  // ─── live snapshot → the Live page's grid (the ONE gate, reused) ────────────
  function fetchUnderway() {
    if (!HAS_SB || !HAS_GATE) return Promise.resolve(null);
    return fetch(SNAPSHOT_ENDPOINT, {
      headers: { apikey: SB_KEY, authorization: 'Bearer ' + SB_KEY, accept: 'application/json' },
      cache: 'no-store',
    }).then(function (res) {
      if (!res.ok) throw new Error('snapshot ' + res.status);
      return res.json();
    }).then(function (rows) {
      var row = Array.isArray(rows) ? rows[0] : rows;
      if (!row) return { set: null, fixtures: null, updated_at: null };
      var b = (row.board && Array.isArray(row.board.matches)) ? row.board.matches
              : (Array.isArray(row.board) ? row.board : []);
      var fixtures = b.filter(LT.isAtpSingles).filter(LT.isUnderway);
      var set = {};
      fixtures.forEach(function (f) { set[pairKey(f.first_player_key, f.second_player_key)] = 1; });
      return { set: set, fixtures: fixtures, updated_at: row.updated_at };
    });
  }
  function isInterruptedFix(f) {
    if (LF && typeof LF.isInterrupted === 'function') return !!LF.isInterrupted(f);
    return /interrupt|suspend/i.test(String((f && f.event_status) || ''));
  }
  // Header Live = In play: underway minus interrupted — the rail badge's and the Live header's count.
  function inPlayCount() {
    if (!Array.isArray(_liveFixtures)) return null;
    return _liveFixtures.filter(function (f) { return !isInterruptedFix(f); }).length;
  }

  // ─── the slate: Today's Matches → Upcoming, same set, same order ────────────
  function tmBucket(m) { return (typeof matchDayBucket === 'function') ? matchDayBucket(m) : m.day; }
  function tmFinished(m) { return (typeof isFinishedMatch === 'function') ? isFinishedMatch(m) : (!m.live && !!m.finalScore); }
  // getFiltered() with no filters set: the day bucket (matchDayBucket drops an in-play match to 'past'), finished
  // matches out (isFinishedMatch — a match leaves on the first matches.json with its final score), sorted on m.time.
  function tmSlate(day) {
    var arr = Array.isArray(_matches) ? _matches : [];
    return arr.filter(function (m) { return m && tmBucket(m) === day && !tmFinished(m); })
      .sort(function (a, b) {
        // by the start instant, as the Matches board (founder 2026-10-30: a local day spans two feed dates)
        var ta = (typeof cardStartMs === 'function') ? cardStartMs(a) : NaN, tb = (typeof cardStartMs === 'function') ? cardStartMs(b) : NaN;
        if (isFinite(ta) && isFinite(tb) && ta !== tb) return ta - tb;
        return String(a.time || '').localeCompare(String(b.time || ''));
      });
  }
  function isMatchLive(m) {
    if (_underway) return !!(m.p1Key && m.p2Key && _underway[pairKey(m.p1Key, m.p2Key)]);
    return !!m.live;
  }

  // The price + book of the player's Today's Matches card: the card's Now pair (_mcNowPair — its book ladder), the
  // book name as the card prints it. A started match whose book stopped quoting falls back to that book's close.
  function cardBookName(book, pair) {
    if (!book) return '';
    var key = String(book).toLowerCase();
    var names = (typeof MC_BOOK_NAMES !== 'undefined') ? MC_BOOK_NAMES : {};
    return (pair && pair.bookName) || names[key] || (typeof mxBookLabel === 'function' ? mxBookLabel(book) : book);
  }
  // The price the player's Today's Matches card shows (founder R3: the column = the card face, exactly). The card face
  // prints its Now pair (_mcNowPair) and "—" without one — including a match that has started and whose book has gone
  // quiet — so this column does the same. Book named as the card names it. Nothing else, never invented.
  function oddsFor(m, which) {
    var who = which === 1 ? 'p1' : 'p2';
    var pair = null;
    try { if (typeof _mcNowPair === 'function') pair = _mcNowPair(m); } catch (e) { pair = null; }
    if (pair && pair[who] != null && Number(pair[who]) > 0) {
      return { price: Number(pair[who]), book: cardBookName(pair.book, pair), kind: 'now' };
    }
    return null;
  }

  function playerRow(m, which, live) {
    var isFirst = which === 1;
    var key = String((isFirst ? m.p1Key : m.p2Key) || '');
    var meta = (_index && _index.meta && _index.meta[key]) || null;
    var rank = isFirst ? m.p1Rank : m.p2Rank;
    if (rank == null && meta && meta.rank != null) rank = meta.rank;
    var oppKey = String((isFirst ? m.p2Key : m.p1Key) || '');
    var ev = eventLabel(m.tour);
    return {
      id: String(m.id || ''),
      matchId: String(m.id || pairKey(m.p1Key, m.p2Key)),
      which: which,
      key: key,
      name: displayName(key, isFirst ? m.p1 : m.p2),
      oppName: displayName(oppKey, isFirst ? m.p2 : m.p1),
      rank: (rank == null ? null : rank),
      country: (meta && meta.country) || null,
      tour: ev,
      tournamentKey: ev,
      event: ev,
      surface: String(m.surface || '').toLowerCase(),
      startClock: startClockOf(m),
      live: live,
      interrupted: false,
      odds: oddsFor(m, which),
    };
  }

  // Pre-match = Today's Matches' Upcoming list for the day, minus any match the Live feed already shows in play
  // (a match flips to LIVE when Live shows it; it is then a Live-view row).
  function slateRows(day) {
    day = day || S.day;
    var out = [];
    tmSlate(day).forEach(function (m) {
      if (day === 'today' && isMatchLive(m)) return;
      out.push(playerRow(m, 1, false));
      out.push(playerRow(m, 2, false));
    });
    return out;
  }

  // The pair's card for a live fixture: today's unfinished card, else a card matches.json flags live — never another
  // day's meeting of the same two players (founder R3 review: it would lend its time and price).
  function slateMatchByKeys(a, b) {
    var arr = Array.isArray(_matches) ? _matches : [];
    var want = pairKey(a, b), flagged = null;
    for (var i = 0; i < arr.length; i++) {
      var m = arr[i];
      if (!(m && m.p1Key && m.p2Key && pairKey(m.p1Key, m.p2Key) === want)) continue;
      if (tmBucket(m) === 'today' && !tmFinished(m)) return m;
      if (m.live && !flagged) flagged = m;
    }
    return flagged;
  }

  // TEN-192 ruling 7. The fixture's own tournament, via the tournament_key → surface map the shard generator buckets
  // by. Only hard / clay / grass are accepted; anything else returns '' and the row dashes. Never a blend. Fetched
  // only when some in-play fixture lacks a usable slate surface.
  function needsSurfaceMap() {
    if (!Array.isArray(_liveFixtures)) return false;
    for (var i = 0; i < _liveFixtures.length; i++) {
      var f = _liveFixtures[i];
      if (!f || !f.first_player_key || !f.second_player_key) continue;
      var m = slateMatchByKeys(f.first_player_key, f.second_player_key);
      var s = m ? String(m.surface || '').toLowerCase() : '';
      if (s !== 'hard' && s !== 'clay' && s !== 'grass') return true;
    }
    return false;
  }
  function surfaceFromTournament(tournamentKey) {
    if (!_tsurf || tournamentKey == null || tournamentKey === '') return '';
    var s = String(_tsurf[String(tournamentKey)] || '').toLowerCase();
    return (s === 'hard' || s === 'clay' || s === 'grass') ? s : '';
  }

  function liveFixtureRow(f, which) {
    var isFirst = which === 1;
    var key = String((isFirst ? f.first_player_key : f.second_player_key) || '');
    var oppKey = String((isFirst ? f.second_player_key : f.first_player_key) || '');
    var meta = (_index && _index.meta && _index.meta[key]) || null;
    var abbr = isFirst ? f.event_first_player : f.event_second_player;
    var oppAbbr = isFirst ? f.event_second_player : f.event_first_player;
    var slate = slateMatchByKeys(f.first_player_key, f.second_player_key);
    var odds = null;
    if (slate) {
      var which2 = (String(slate.p1Key) === key) ? 1 : 2;
      odds = oddsFor(slate, which2);
    }
    // slate surface → the fixture's own tournament → dash. (Ruling 7.)
    var surf = slate ? String(slate.surface || '').toLowerCase() : '';
    if (surf !== 'hard' && surf !== 'clay' && surf !== 'grass') surf = surfaceFromTournament(f.tournament_key);
    var ev = eventLabel(f.tournament_name);
    var rank = slate ? (String(slate.p1Key) === key ? slate.p1Rank : slate.p2Rank) : null;
    if (rank == null && meta && meta.rank != null) rank = meta.rank;
    return {
      id: String(f.event_key || ''),
      matchId: String(f.event_key || pairKey(f.first_player_key, f.second_player_key)),
      which: which,
      key: key,
      name: displayName(key, abbr),
      oppName: displayName(oppKey, oppAbbr),
      rank: (rank == null ? null : rank),
      country: (meta && meta.country) || null,
      tour: ev,
      tournamentKey: ev,
      event: ev,
      surface: surf,
      // the card's own start time when the match has a card (founder R3), else the feed's scheduled time
      startClock: slate ? startClockOf(slate) : startClockOf({ date: f.event_date, time: f.event_time }),
      live: true,
      interrupted: isInterruptedFix(f),
      odds: odds,
    };
  }

  // Live = the Live page's grid: every ATP singles match the feed shows underway, Interrupted included.
  function liveRows() {
    if (!Array.isArray(_liveFixtures)) return [];
    var fx = _liveFixtures.slice().sort(function (a, b) {
      return (String(a.event_date || '') + ' ' + String(a.event_time || '')).localeCompare(String(b.event_date || '') + ' ' + String(b.event_time || ''));
    });
    var out = [];
    for (var i = 0; i < fx.length; i++) {
      var f = fx[i];
      if (!f || !f.first_player_key || !f.second_player_key) continue;
      out.push(liveFixtureRow(f, 1));
      out.push(liveFixtureRow(f, 2));
    }
    return out;
  }

  // ─── shard reads ────────────────────────────────────────────────────────────
  // `tiers` = 24 months, `tiers52w` = the 52-week (364-day) bucket the generator cuts as its OWN window. A shard
  // without tiers52w dashes on 52 weeks; it is NEVER back-filled from the 24-month tree.
  function activeTree(shard) {
    if (!shard) return null;
    return S.win === '52w' ? (shard.tiers52w || null) : (shard.tiers || null);
  }
  // The tier the player plays most ON THIS SURFACE in the window (tour = ATP main tour incl. qualifying, chal =
  // Challenger incl. qualifying; the all-surfaces count only breaks a tie); the figures are read from that tier only —
  // tiers are never blended. Picking on the surface keeps n = the player's matches on this surface (founder step 13
  // Data 7): a mostly-Challenger player with 20 tour hard matches reads those 20, not 2 Challenger ones.
  // owner 2026-12-17: a stats-surface switch, on 24 months only (52 weeks is too thin per surface: the median player
  // has 13 clay and 6 grass matches). 'match' = the surface of his own match, as before.
  var STAT_SURFS = [['match', 'Match surface'], ['all', 'All'], ['hard', 'Hard'], ['clay', 'Clay'], ['grass', 'Grass']];
  function statSurfPicked() { return S.win === '24m' && S.ssurf !== 'match'; }
  function statSurfOf(row) { return statSurfPicked() ? S.ssurf : row.surface; }
  function tiersOf(shard, surf) {
    var t = activeTree(shard);
    if (!t) return { primary: null, secondary: null };
    var m = function (tier, s) { return (t[tier] && t[tier][s] && t[tier][s].m) || 0; };
    var tourS = surf ? m('tour', surf) : 0, chalS = surf ? m('chal', surf) : 0;
    if (tourS !== chalS) return tourS > chalS ? { primary: 'tour', secondary: chalS ? 'chal' : null } : { primary: 'chal', secondary: tourS ? 'tour' : null };
    var tourM = (t.tour && t.tour.all && t.tour.all.m) || 0;
    var chalM = (t.chal && t.chal.all && t.chal.all.m) || 0;
    if (!tourM && !chalM) return { primary: null, secondary: null };
    if (tourM >= chalM) return { primary: 'tour', secondary: chalM ? 'chal' : null };
    return { primary: 'chal', secondary: tourM ? 'tour' : null };
  }
  // The bucket is always the surface of THIS player's own match — including under "All surfaces".
  function bucketFor(row) {
    var shard = _shards[row.key];
    var t = activeTree(shard);
    var surf = statSurfOf(row), picked = statSurfPicked();
    var tierKey = tiersOf(shard, surf).primary;
    if (!t || !tierKey || !t[tierKey]) return null;
    // the blended bucket is read only when the member picked "All" on the stats-surface switch
    if (surf !== 'hard' && surf !== 'clay' && surf !== 'grass' && !(picked && surf === 'all')) return null;
    return t[tierKey][surf] || null;
  }
  function cellOf(row, mk) {
    var b = bucketFor(row);
    if (!b) return null;
    var v = b[mk];
    return (v && v.length === 2) ? v : null;
  }
  function nOf(row) {
    var b = bucketFor(row);
    return b ? (b.m || 0) : null;
  }

  // ─── the view model ─────────────────────────────────────────────────────────
  // pool = the view's rows (Pre-match or Live, the day) after Surface and Tournament; searched = pool after the search
  //        box (the menu counts read it, so they equal the colours of the cells on screen); list = searched after the
  //        column tier filters — what renders. The FIELD is pooled over the whole day (fieldPool), not the view.
  function computeView() {
    var rows = (S.live === 'live' && S.day === 'today') ? liveRows() : slateRows();
    // Founder R2: the field is the whole day's slate — pre-match and live together — so a player's colour does not
    // change when his match flips to LIVE. The drop-downs list the same day's surfaces and events.
    var dayRows = (S.day === 'today') ? slateRows('today').concat(liveRows()) : slateRows(S.day);

    var surfaces = [];
    dayRows.forEach(function (r) {
      if (r.surface && SURF_LABEL[r.surface] && surfaces.indexOf(r.surface) === -1) surfaces.push(r.surface);
    });
    var surfSel = (S.surf === 'all' || surfaces.indexOf(S.surf) !== -1) ? S.surf : 'all';

    var tours = [];
    dayRows.forEach(function (r) {
      if (r.tournamentKey && tours.indexOf(r.tournamentKey) === -1) tours.push(r.tournamentKey);
    });
    var tourSel = (!S.tour || tours.indexOf(S.tour) !== -1) ? S.tour : '';

    var pool = rows.filter(function (r) {
      if (surfSel !== 'all' && r.surface !== surfSel) return false;
      if (tourSel && r.tournamentKey !== tourSel) return false;
      return true;
    });

    // fieldPool = the day's rows after Surface and Tournament; before Pre-match / Live, search and column filters.
    var fieldPool = dayRows.filter(function (r) {
      if (surfSel !== 'all' && r.surface !== surfSel) return false;
      if (tourSel && r.tournamentKey !== tourSel) return false;
      return true;
    });

    var codes = S.tab === GAPS_TAB ? ALL_CODES : tabMetrics(S.tab);
    // owner 2026-12-17: a stat that waits on the data (WAITS_ON_DATA: the tiebreak stat, new in the builder) is not drawn
    // until one player of the day carries it in his stats file. No column of dashes.
    codes = codes.filter(function (mk) { return !WAITS_ON_DATA[mk] || dayRows.some(function (r) { return !!cellOf(r, mk); }); });

    // Field average: a POOLED ratio — sum the numerators and the denominators across the field pool, then divide.
    var fieldAvg = {};
    codes.forEach(function (mk) {
      var won = 0, tot = 0;
      fieldPool.forEach(function (r) {
        var c = cellOf(r, mk);
        if (c) { won += c[0]; tot += c[1]; }
      });
      fieldAvg[mk] = tot ? (won / tot) : null;
    });

    // Tier of one cell: null when the cell is absent or its denominator is under 10 (untiered — and an untiered
    // cell never passes an active filter on that column). Founder R1: the gap is taken from the PRINTED figures —
    // the cell's rounded % minus the column's rounded field % — and |gap| <= 3 is amber, 4 or more green / red
    // (flipped on inverted metrics), the site ±3 rule (Live / Profile heatmap). Colour, menu counts and the filter
    // all read this one gap.
    // Founder R2: a player under 10 matches is greyed, so he is untiered too — the menu counts equal the cell colours.
    function tierOf(row, mk) {
      var c = cellOf(row, mk);
      if (!c || c[1] < MIN_TIER_DEN) return null;
      var pn = nOf(row);
      if (pn != null && pn < MIN_TIER_DEN) return null;
      var fa = fieldAvg[mk];
      if (fa == null) return null;
      var gap = Math.round((c[0] / c[1]) * 100) - Math.round(fa * 100);
      if (isInv(mk)) gap = -gap;
      return gap > TIER_PTS ? 'above' : (gap < -TIER_PTS ? 'below' : 'within');
    }

    // The badge's number: his printed % minus the column's printed field %, as it reads (not flipped).
    function gapOf(row, mk) {
      var c = cellOf(row, mk), fa = fieldAvg[mk];
      if (!c || !(c[1] > 0) || fa == null) return null;
      return Math.round((c[0] / c[1]) * 100) - Math.round(fa * 100);
    }

    var tabFilters = S.filters[S.tab] || {};
    var filterActive = Object.keys(tabFilters).length > 0;

    var q = (S.q || '').trim().toLowerCase();
    var searched = pool.filter(function (r) {
      return !q || (r.name || '').toLowerCase().indexOf(q) !== -1;
    });
    var list = searched;
    if (filterActive) {
      list = list.filter(function (r) {
        return Object.keys(tabFilters).every(function (mk) {
          var t = tierOf(r, mk);
          return t !== null && tabFilters[mk].indexOf(t) === -1;
        });
      });
    }

    var isSorted = (S.sort === 'matches') || (codes.indexOf(S.sort) !== -1);
    if (isSorted) {
      var key = S.sort, dir = S.dir;
      var flip = (key !== 'matches' && isInv(key)) ? -1 : 1;
      // A row with no figure sorts LAST in both directions.
      list = list.slice().sort(function (a, b) {
        var va = (key === 'matches') ? nOf(a) : rateOf(a, key);
        var vb = (key === 'matches') ? nOf(b) : rateOf(b, key);
        var ma = (va == null), mb = (vb == null);
        if (ma && mb) return 0;
        if (ma) return 1;
        if (mb) return -1;
        if (va === vb) return 0;
        return (va < vb ? -1 : 1) * dir * (key === 'matches' ? 1 : flip);
      });
    }
    function rateOf(row, mk) {
      var c = cellOf(row, mk);
      return (c && c[1] > 0) ? (c[0] / c[1]) : null;
    }

    return {
      rows: rows, pool: pool, searched: searched, list: list, codes: codes,
      fieldAvg: fieldAvg, tierOf: tierOf, gapOf: gapOf,
      surfaces: surfaces, surfSel: surfSel, tours: tours, tourSel: tourSel,
      tabFilters: tabFilters, filterActive: filterActive, isSorted: isSorted,
      // A row whose surface waits on the lazily fetched map is not absent yet — it shows the loading dot.
      surfacePending: (!_tsurf && _tsurfTries < SURFACES_MAX_TRIES && needsSurfaceMap()),
    };
  }
  function rowPending(row, V) {
    if (row.key && !(row.key in _shards)) return true;
    return !row.surface && !!V.surfacePending;
  }

  // ─── cells (keep as built) ──────────────────────────────────────────────────
  // absent / total 0 → —; total < 5 → "won/total" small grey, no %; total < 10 → % small grey + "won/total · small n";
  // total ≥ 10 → % 15/700 white + "won/total", and a badge with his gap to the field when it is beyond 3 points:
  // green good, red bad (flipped where lower is better), filled from 10 points, outlined from 4. Player n < 10 dims
  // the figure to grey and shows no badge.
  function cellHtml(row, mk, V, band) {
    var cls = 'tr-cell' + (band ? ' tr-bandb' : '');
    if (rowPending(row, V)) {
      return '<span class="' + cls + '"><span class="tr-pct" style="color:' + DASH + '">·</span></span>';
    }
    var c = cellOf(row, mk);
    if (!c || !(c[1] > 0)) {
      return '<span class="' + cls + '"><span class="tr-pct" style="color:' + DASH + '">—</span></span>';
    }
    var won = c[0], tot = c[1];
    if (tot < 5) {
      return '<span class="' + cls + '"><span class="tr-pct sm" style="color:' + DIM + '">' + won + '/' + tot + '</span></span>';
    }
    var pct = Math.round((won / tot) * 100);
    if (tot < MIN_TIER_DEN) {
      return '<span class="' + cls + '">' +
               '<span class="tr-pct sm" style="color:' + DIM + '">' + pct + '%</span>' +
               '<span class="tr-sub" style="color:' + DASH + '">' + won + '/' + tot + '</span>' +
             '</span>';
    }
    var n = nOf(row);
    var thin = (n != null && n < MIN_TIER_DEN);
    return '<span class="' + cls + '">' +
             '<span class="tr-fig"><span class="tr-pct" style="color:' + (thin ? DIM : 'var(--text)') + '">' + pct + '%</span>' + badgeHtml(row, mk, V) + '</span>' +
             '<span class="tr-sub" style="color:' + DIM + '">' + won + '/' + tot + '</span>' +
           '</span>';
  }

  function badgeHtml(row, mk, V) {
    var t = V.tierOf(row, mk), gap = V.gapOf(row, mk);
    if (!t || t === 'within' || gap == null) return '';
    var strong = Math.abs(gap) >= STRONG_PTS;
    var word = (t === 'above' ? 'Better' : 'Worse') + ' than the field by ' + Math.abs(gap) + ' point' + (Math.abs(gap) === 1 ? '' : 's');
    return '<span class="tr-badge ' + (t === 'above' ? 'pos' : 'neg') + (strong ? ' strong' : '') + '" data-tier="' + t + '" title="' + word + '">' +
             (gap > 0 ? '+' : '\u2212') + Math.abs(gap) + '</span>';
  }

  // ─── player identity cell ───────────────────────────────────────────────────
  // The player's photo over the initials (founder 2026-10-22, deliberately overriding TEN-421's "no photos"): the
  // row's player ID -> the dashboard's one resolver (playerPhotoImg); no ID or no photo = the initials alone.
  function avatarHtml(row) {
    var ph = (row.key && typeof playerPhotoImg === 'function') ? playerPhotoImg(String(row.key), row.name) : '';   // eslint-disable-line no-undef
    return '<span class="tr-ava">' + esc(playerInitials(row.name)) + ph + '</span>';
  }
  // The tag says which matches the figures read: TOUR = ATP main tour (qualifying included), CHAL = Challenger
  // (qualifying included). One tag — the tier the row reads; the other tier is never blended in.
  function tagsHtml(row) {
    var tk = tiersOf(_shards[row.key], statSurfOf(row));
    if (!tk.primary) return '';
    return '<span class="tr-tag">' + (tk.primary === 'tour' ? 'TOUR' : 'CHAL') + '</span>';
  }
  function hasProfile(key) {
    try { return !!(key && (typeof ppSlim === 'function' ? ppSlim(key) : (typeof playerProfiles !== 'undefined' && playerProfiles && playerProfiles[String(key)]))); }   // eslint-disable-line no-undef
    catch (e) { return false; }
  }

  function playerHtml(row, trailing, vs) {
    var cc = iocOf(row.country);   // owner 2026-12-01: no code = nothing in front of the name (was a dash)
    var rank = (row.rank != null) ? ('#' + row.rank) : '—';
    var lk = hasProfile(row.key);
    return '<span class="tr-pl">' + avatarHtml(row) +
             '<span class="tr-pbody">' +
               '<span class="tr-pl1">' +
                 (cc ? '<span class="tr-cc tr-caps">' + esc(cc) + '</span>' : '') +
                 '<span class="tr-name' + (lk ? ' lk" data-a="profile" data-v="' + esc(row.key) : '') + '">' + esc(row.name) + '</span>' +
               '</span>' +
               '<span class="tr-pl2">' +
                 '<span class="tr-rank">' + esc(rank) + '</span>' +
                 tagsHtml(row) +
                 '<span class="tr-ev' + (vs ? ' vs' : '') + '">' + esc(trailing) + '</span>' +
               '</span>' +
             '</span>' +
           '</span>';
  }

  function oddsHtml(row) {
    var o = row.odds;
    if (!o) {
      return '<span class="tr-odds"><span class="tr-price" style="color:' + DASH + '">—</span></span>';
    }
    var tip = 'Card price, ' + (o.book || '');
    return '<span class="tr-odds" title="' + esc(tip) + '">' +
             '<span class="tr-price">' + esc(fmtOdds(o.price)) + '</span>' +
             '<span class="tr-book">' + esc(o.book || '') + '</span>' +
           '</span>';
  }

  function nHtml(row, V) {
    if (rowPending(row, V)) return '<span class="tr-n" style="color:' + DASH + '">·</span>';
    var n = nOf(row);
    return '<span class="tr-n">' + (n == null ? '<span style="color:' + DASH + '">—</span>' : n) + '</span>';
  }

  // ─── header (the shared 35b .sfh) ───────────────────────────────────────────
  function headerCardHtml() {
    // These describe the BOARD, not the view (Live = In play, 0 on Tomorrow; Updated = the split files' build).
    // Founder R2: Today and Live both count MATCHES, and they don't overlap: Today = the pre-match matches of the day
    // (Today's Matches → Upcoming minus what the Live feed already shows in play), Live = In play.
    var slateCount = slateRows(S.day).length / 2;
    var live = S.day === 'tomorrow' ? 0 : inPlayCount();
    var updated = (_indexOk && _builtAt != null) ? fmtZoneClock(_builtAt) : '—';
    function pair(label, value, color, mod) {
      return '<div class="sfh__stat"><span class="sfh__l">' + esc(label) + '</span>' +
             '<span class="sfh__v' + (value === '—' ? ' sfh__v--none' : mod ? ' sfh__v--' + mod : '') + '"' + (color ? ' style="color:' + color + '"' : '') + '>' + esc(value) + '</span></div>';
    }
    return '<div class="sfh tr-hdr">' +
             '<div class="sfh__text">' +
               '<h1 class="sfh__title">Trading Report</h1>' +
               '<p class="sfh__sub">What every player in today’s ATP singles usually does, situation by situation. <span class="sfh__tail">Rows move to In play as play starts.</span></p>' +
             '</div>' +
             '<div class="sfh__stats">' +
               pair(S.day === 'tomorrow' ? 'Tomorrow' : 'Today', String(slateCount), null) +
               pair('In play', live == null ? '—' : String(live), S.day === 'tomorrow' ? DASH : null) +
               pair('Updated', updated, null, 'soft') +
             '</div>' +
           '</div>';
  }

  // ─── control bar ────────────────────────────────────────────────────────────
  var CHEV = '<svg class="tr-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"></path></svg>';

  function segHtml(action, opts, current, disabledVal, extraCls) {
    var items = opts.map(function (o) {
      var dis = (disabledVal && o[0] === disabledVal);
      var cls = 'tr-segi' + (dis ? ' dis' : (o[0] === current ? ' on' : ''));
      return '<span class="' + cls + '"' + (dis ? ' aria-disabled="true"' : ' data-a="' + action + '" data-v="' + esc(o[0]) + '"') + '>' + esc(o[1]) + '</span>';
    }).join('');
    return '<span class="tr-track' + (extraCls ? ' ' + extraCls : '') + '">' + items + '</span>';
  }

  function dropdownHtml(action, label, open, opts) {
    var menu = '';
    if (open) {
      menu = '<span class="tr-menu" data-stop="1">' + opts.map(function (o) {
        return '<span class="tr-opt' + (o.sel ? ' sel' : '') + '" data-a="' + action + '" data-v="' + esc(o.value) + '">' +
                 '<span>' + esc(o.label) + '</span>' +
                 (o.sel ? '<span class="tr-tick">✓</span>' : '') +
               '</span>';
      }).join('') + '</span>';
    }
    return '<span class="tr-dd">' +
             '<span class="tr-dd-trig' + (open ? ' open' : '') + '" data-a="' + action + 'toggle">' +
               '<span>' + esc(label) + '</span>' + CHEV +
             '</span>' + menu +
           '</span>';
  }

  // owner 2026-12-01: the page's explanation sits behind a "?" at the top (a click box, one sentence per line) instead of
  // a paragraph under the last row; the words are the old footnote's plus what the TOUR / CHAL tag means.
  function helpHtml() {
    var windowWord = S.win === '52w' ? '52 weeks' : '24 months';
    var lines = [
      'Splits cover the trailing ' + windowWord + (statSurfPicked() ? (S.ssurf === 'all' ? ' on all surfaces together.' : ' on ' + S.ssurf + ' courts, for every player.') : ' on the surface of each player’s match.'),
      'A badge beside a figure is his gap to the field average of the column. No badge means within 3 points.',
      'Green is good and red is bad, whatever the sign. A filled badge is a gap of 10 points or more.',
      'A small grey figure has under 10 in its count and gets no badge.',
      'The field is every player on the selected day, upcoming and in play (after Surface and Tournament, before Upcoming / In play, search and column filters), pooled over the same window.',
      'TOUR or CHAL beside the ranking says which matches the figures come from: ATP tour matches or Challenger matches, qualifying included.',
      'Click a column to rank the slate on it. Biggest gaps shows, per match, the three stats where the two players differ most.'
    ];
    return '<span class="tr-qwrap"><span class="tr-q" data-a="help">?</span>' +
             '<div class="tr-qbox" data-stop' + (S.help ? '' : ' hidden') + '><h4>How to read this</h4>' +
               lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div></span>';
  }

  function controlBarHtml(V) {
    var surfOpts = [{ value: 'all', label: 'Matches on any surface', sel: V.surfSel === 'all' }]
      .concat(V.surfaces.map(function (s) { return { value: s, label: SURF_LABEL[s] || s, sel: V.surfSel === s }; }));
    var tourOpts = [{ value: '', label: 'All tournaments', sel: !V.tourSel }]
      .concat(V.tours.map(function (t) { return { value: t, label: t, sel: V.tourSel === t }; }));

    var top = '<div class="tr-ctl-top">' +
      segHtml('view', [['today', 'Upcoming'], ['live', 'In play']], S.live, S.day === 'tomorrow' ? 'live' : null) +
      segHtml('day', [['today', 'Today'], ['tomorrow', 'Tomorrow']], S.day, null) +
      (surfOpts.length > 2 || V.surfSel !== 'all' ? dropdownHtml('surf', V.surfSel === 'all' ? 'Matches on any surface' : 'Matches on ' + (SURF_LABEL[V.surfSel] || V.surfSel).toLowerCase(), S.surfOpen, surfOpts) : '') +
      (tourOpts.length > 2 || V.tourSel ? dropdownHtml('tour', V.tourSel || 'All tournaments', S.tourOpen, tourOpts) : '') +
      segHtml('win', [['52w', '52 weeks'], ['24m', '24 months']], S.win, null) +   // reference order; 24 months stays the default
      (S.win === '24m' ? '<span class="tr-lab tr-sslab">Stats on</span>' + segHtml('ssurf', STAT_SURFS, S.ssurf, null, 'tr-ssurf') : '') +
      '<label class="tr-search">' +
        '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" style="flex:none" aria-hidden="true"><circle cx="9" cy="9" r="6" stroke="var(--text-label)" stroke-width="1.7"></circle><path d="m14 14 3 3" stroke="var(--text-label)" stroke-width="1.7" stroke-linecap="round"></path></svg>' +
        '<input id="trSearch" type="text" placeholder="Search player" value="' + esc(S.q) + '">' +
      '</label>' +
      helpHtml() +
    '</div>';

    var tabs = '<div class="tr-ctl-tabs">' +
      segHtml('tab', TAB_ORDER.map(function (id) { return [id, COLUMN_SETS[id].label]; }).concat([[GAPS_TAB, 'Biggest gaps']]), S.tab, null, 'tr-tabs') +
      dropdownHtml('pb', PLAYBOOKS[S.tab] ? PLAYBOOKS[S.tab].label : 'Playbooks', S.pbOpen,
        PLAYBOOK_ORDER.map(function (id) { return { value: id, label: PLAYBOOKS[id].label, sel: S.tab === id }; })) +
    '</div>';

    return '<div class="tr-ctl">' + top + tabs + '</div>';
  }

  // ─── table head ─────────────────────────────────────────────────────────────
  function arrowFor(key) {
    if (S.sort !== key) return '⇅';
    return S.dir === -1 ? '↓' : '↑';
  }

  function headHtml(V) {
    var bands = '<span></span><span></span><span></span><span></span><span></span>' +
      (COLUMN_SETS[S.tab] || COLUMN_SETS.key).groups.map(function (g) {
        var span = g[1].filter(function (mk) { return V.codes.indexOf(mk) !== -1; }).length;
        if (!span) return '';   // a group whose only stat waits on the data
        return '<span class="tr-band" style="grid-column:span ' + span + '"><span class="tr-bandl">' + esc(GROUP_LABELS[g[0]] || '') + '</span><span class="tr-band-rule"></span></span>';
      }).join('');

    // plain heads over the two unnamed columns (not clickable: no arrow, default cursor)
    var plain = function (label, cls) { return '<span class="tr-hcell tr-hplain ' + cls + '"><span class="tr-hlab">' + label + '</span><span class="tr-hrule"></span><span class="tr-hfoot"></span></span>'; };
    var cells = '<span></span>' + plain('Player', 'l') + plain('Price', 'r');
    cells += '<span class="tr-hcell tr-hn' + (S.sort === 'matches' ? ' on' : '') + '" data-a="sort" data-v="matches">' +
               '<span class="tr-hlab">Matches <span class="tr-arrow">' + arrowFor('matches') + '</span></span>' +
               '<span class="tr-hrule"></span>' +
               '<span class="tr-hfoot"></span>' +
             '</span>';
    cells += '<span></span>';

    var HL = HIGHLIGHT[S.tab] || [];
    V.codes.forEach(function (mk) {
      var band = HL.indexOf(mk) !== -1;
      var hidden = (V.tabFilters[mk] || []);
      var open = (S.menu === mk);
      var sorted = (S.sort === mk);
      var funnelColor = hidden.length ? 'var(--text)' : 'var(--text-label)';
      var fa = V.fieldAvg[mk];
      var field = (fa == null) ? '—' : (Math.round(fa * 100) + '%');

      var menu = '';
      if (open) {
        var counts = { above: 0, within: 0, below: 0 };
        V.searched.forEach(function (r) { var t = V.tierOf(r, mk); if (t) counts[t]++; });
        menu = '<span class="tr-menu tr-fmenu" data-stop="1">' +
          [['above', 'Better than the field'], ['within', 'Within 3 points'], ['below', 'Worse than the field']].map(function (t) {
            var on = hidden.indexOf(t[0]) === -1;
            return '<span class="tr-mrow' + (on ? '' : ' off') + '" data-a="tier" data-v="' + mk + '|' + t[0] + '">' +
                     '<span class="tr-box">' + (on ? '✓' : '') + '</span>' +
                     '<span class="tr-dot6" style="background:' + TIER_COLOR[t[0]] + '"></span>' +
                     '<span class="tr-mlabel">' + t[1] + '</span>' +
                     '<span class="tr-mcount">' + counts[t[0]] + '</span>' +
                   '</span>';
          }).join('') + '</span>';
      }

      cells += '<span class="tr-hcell' + (sorted ? ' on' : '') + (band ? ' tr-bandh' : '') + (open ? ' notip' : '') +
               '" data-a="sort" data-v="' + mk + '">' +
                 '<span class="tr-hlab">' + esc(headLabel(mk, V.codes)) + '</span>' +
                 '<span class="tr-hrule"></span>' +
                 '<span class="tr-hfoot"><span></span><span class="tr-hfield">field ' + field + '</span>' +
                   '<span class="tr-hact"><span class="tr-arrow">' + arrowFor(mk) + '</span>' +
                   '<svg class="tr-funnel" data-a="funnel" data-v="' + mk + '" width="12" height="12" viewBox="0 0 14 14">' +
                     '<path d="M1.6 2.4h10.8L8.2 7.2V12L5.8 10.5V7.2z" fill="' + funnelColor + '"></path></svg></span>' +
                 '</span>' +
                 menu +
                 '<span class="tr-tip">' + esc(METRIC_TIPS[mk] || '') + '</span>' +
               '</span>';
    });
    return '<div class="tr-head"><div class="tr-hgrid">' + bands + '</div><div class="tr-hgrid">' + cells + '</div></div>';
  }

  // ─── rows ───────────────────────────────────────────────────────────────────
  function pillHtml(row) {
    if (row.interrupted) return '<span class="tr-pill int">INT</span>';
    // owner 2026-12-17 (polish): no pill on an upcoming match — every row of the Upcoming view would carry the same word
    return row.live ? '<span class="tr-pill live">LIVE</span>' : '';
  }

  function rowHtml(row, V, opts) {
    var HL = HIGHLIGHT[S.tab] || [];
    var cells = '';
    if (opts.mode === 'paired') {
      cells += '<span class="tr-c1">' +
                 (opts.first ? '<span class="tr-time">' + esc(row.startClock || '—') + '</span>' + pillHtml(row) : '') +
               '</span>';
    } else {
      cells += '<span class="tr-rankno">' + opts.rankNo + '</span>';
    }
    var trailing = (opts.mode === 'paired') ? row.event : (row.oppName && row.oppName !== '—' ? 'v ' + row.oppName : '');
    cells += playerHtml(row, trailing, opts.mode !== 'paired');
    cells += oddsHtml(row);
    cells += nHtml(row, V);
    cells += '<span></span>';
    V.codes.forEach(function (mk) { cells += cellHtml(row, mk, V, HL.indexOf(mk) !== -1); });
    return '<div class="tr-row ' + opts.rule + '"' + (row.interrupted && opts.first ? ' title="Interrupted"' : '') + '>' + cells + '</div>';
  }

  function rowsHtml(V) {
    if (!V.list.length) {
      // Two empty states: no matches on the slate at all (nothing to clear), or filters that leave nobody.
      if (!V.rows.length) {
        var msg = (S.live === 'live')
          ? 'No ATP singles in play right now.'
          : (S.day === 'tomorrow' ? 'No ATP singles scheduled tomorrow yet.' : 'No ATP singles left to play today.');
        return '<div class="tr-rows"><div class="tr-empty2"><span class="tr-emsg">' + msg + '</span></div></div>';
      }
      return '<div class="tr-rows"><div class="tr-empty2">' +
               '<span class="tr-emsg">No players match these filters.</span>' +
               '<span class="tr-lab tr-link" data-a="clearall">Clear</span>' +
             '</div></div>';
    }
    var out = '';
    if (V.isSorted) {
      out = V.list.map(function (r, i) {
        return rowHtml(r, V, { mode: 'sorted', rankNo: String(i + 1), rule: i === 0 ? '' : 'sep-flat' });
      }).join('');
    } else {
      // Paired mode walks the POOL in slate order and keeps the rows that survived the filters; a surviving single
      // player becomes the "first" row of his match and carries the time and status pill.
      var seen = {}, n = 0;
      out = V.pool.filter(function (r) { return V.list.indexOf(r) !== -1; }).map(function (r) {
        var first = !seen[r.matchId];
        seen[r.matchId] = 1;
        var rule = (n === 0) ? '' : (first ? 'sep-match' : 'sep-pair');
        n++;
        return rowHtml(r, V, { mode: 'paired', first: first, rule: rule });
      }).join('');
    }
    return '<div class="tr-rows">' + out + '</div>';
  }

  // ─── Biggest gaps (owner 2026-12-17) ────────────────────────────────────────
  // Per match, the three stats where the two players' printed figures differ most. Both need 20 or more in the count
  // (GAPS_MIN_COUNT) and 10 or more matches. Neutral: no colour says who is better (the site rule for two players side by side).
  function gapsOfMatch(a, b) {
    var out = [];
    ALL_CODES.forEach(function (mk) {
      var ca = cellOf(a, mk), cb = cellOf(b, mk);
      if (!ca || !cb || ca[1] < GAPS_MIN_COUNT || cb[1] < GAPS_MIN_COUNT) return;
      var pa = Math.round(ca[0] / ca[1] * 100), pb = Math.round(cb[0] / cb[1] * 100);
      out.push({ mk: mk, a: ca, b: cb, pa: pa, pb: pb, gap: Math.abs(pa - pb) });
    });
    out.sort(function (x, y) { return y.gap - x.gap || ALL_CODES.indexOf(x.mk) - ALL_CODES.indexOf(y.mk); });
    return out.slice(0, GAPS_PER_MATCH);
  }
  function groupOf(mk) {
    for (var i = 0; i < TAB_ORDER.length; i++) {
      var gs = COLUMN_SETS[TAB_ORDER[i]].groups;
      for (var j = 0; j < gs.length; j++) if (gs[j][1].indexOf(mk) !== -1) return GROUP_LABELS[gs[j][0]] || '';
    }
    return '';
  }
  function gapsHtml(V) {
    var byMatch = {}, order = [];
    V.pool.forEach(function (r) { if (!byMatch[r.matchId]) { byMatch[r.matchId] = []; order.push(r.matchId); } byMatch[r.matchId].push(r); });
    var q = (S.q || '').trim().toLowerCase();
    var cards = order.map(function (id) {
      var pr = byMatch[id];
      if (pr.length !== 2) return '';
      if (q && !pr.some(function (r) { return (r.name || '').toLowerCase().indexOf(q) !== -1; })) return '';
      var a = pr[0], b = pr[1];
      var pending = rowPending(a, V) || rowPending(b, V);
      var thin = [a, b].some(function (r) { var n = nOf(r); return n == null || n < MIN_TIER_DEN; });
      var gaps = (pending || thin) ? [] : gapsOfMatch(a, b);
      var side = function (g, k, right) {
        var c = g[k], p = k === 'a' ? g.pa : g.pb;
        return '<span class="tr-gside' + (right ? ' r' : '') + '"><span class="tr-pct" style="color:var(--text)">' + p + '%</span>' +
               '<span class="tr-sub" style="color:' + DIM + '">' + c[0] + '/' + c[1] + '</span></span>';
      };
      var body = gaps.length ? gaps.map(function (g) {
        return '<div class="tr-grow" data-gap="' + g.mk + '" title="' + esc(METRIC_TIPS[g.mk] || '') + '">' + side(g, 'a') +
                 '<span class="tr-gmid"><span class="tr-glab">' + esc(METRIC_LABELS[g.mk] || g.mk) + '</span>' +
                 '<span class="tr-gsub">' + esc(groupOf(g.mk)) + ' · ' + g.gap + ' point' + (g.gap === 1 ? '' : 's') + ' apart</span></span>' +
               side(g, 'b', true) + '</div>';
      }).join('') : '<div class="tr-gnone">' + (pending ? 'Loading…' : 'Not enough matches ' + (statSurfPicked() && S.ssurf === 'all' ? '' : 'on this surface ') + 'to compare these two') + '</div>';
      return '<div class="tr-gcard" data-gmatch="' + esc(id) + '">' +
               '<div class="tr-ghead">' + playerHtml(a, a.event, false) +
                 '<span class="tr-gwhen"><span class="tr-time">' + esc(a.startClock || '—') + '</span>' + pillHtml(a) + '</span>' +
                 playerHtml(b, b.event, false) + '</div>' + body + '</div>';
    }).join('');
    if (!cards) {
      return '<div class="tr-rows"><div class="tr-empty2"><span class="tr-emsg">' + (V.rows.length ? 'No players match these filters.' : 'No ATP singles here right now.') + '</span></div></div>';
    }
    return '<div class="tr-gaps">' + cards + '</div>';
  }

  // ─── render ─────────────────────────────────────────────────────────────────
  function render() {
    if (!_bootstrapped) return;
    var g = grid();
    if (!g) return;

    // Keep the search caret across the innerHTML rebuild (the 30 s poll re-renders).
    var focusSearch = false, selStart = 0, selEnd = 0;
    var ae = document.activeElement;
    if (ae && ae.id === 'trSearch') { focusSearch = true; selStart = ae.selectionStart; selEnd = ae.selectionEnd; }

    var V = computeView();

    var notice = '';
    var gapsView = S.tab === GAPS_TAB;
    if (V.filterActive && !gapsView) {
      notice = '<div class="tr-fnotice">' +
                 '<span class="tr-lab">Filtered · ' + V.list.length + ' of ' + V.pool.length + ' players</span>' +
                 '<span class="tr-lab tr-link" data-a="clear">Clear</span>' +
               '</div>';
    }

    g.innerHTML = '<div class="tr-page" style="--tr-n:' + (gapsView ? 1 : V.codes.length) + '">' +
      headerCardHtml() +
      controlBarHtml(V) +
      '<div><div class="tr-body">' + (gapsView ? gapsHtml(V) : notice + headHtml(V) + rowsHtml(V)) + '</div></div>' +
    '</div>';

    if (focusSearch) {
      var el = document.getElementById('trSearch');
      if (el) { el.focus(); try { el.setSelectionRange(selStart, selEnd); } catch (e) {} }
    }
  }

  // ─── progressive stat load ──────────────────────────────────────────────────
  function ensureStatics() {
    var jobs = [];
    if (!_indexOk) jobs.push(getJSON(INDEX_URL).then(function (j) { _index = j; _indexOk = true; }).catch(function (e) {
      console.warn('[trading-report] index load failed:', e.message); _index = _index || { meta: {} };
    }));
    // Updated = the build that rebuilt the split files (build-trading-splits.js runs on every deploy run).
    if (_builtAt == null) jobs.push(getJSON(BUILD_INFO_URL).then(function (j) {
      var t = j && Date.parse(j.builtAt || '');
      _builtAt = isFinite(t) ? t : null;
    }).catch(function () { /* no build stamp → Updated stays — */ }));
    // Ruling 7's lookup: fetched only when an in-play fixture needs it, left null on failure (an empty `surfaces`
    // counts as a failure); tick() re-arms it while tries remain.
    if (!_tsurf && _tsurfTries < SURFACES_MAX_TRIES && needsSurfaceMap()) {
      _tsurfTries++;
      jobs.push(getJSON(SURFACES_URL).then(function (j) {
        var m = j && j.surfaces;
        _tsurf = (m && Object.keys(m).length) ? m : null;
        if (!_tsurf) console.warn('[trading-report] tournament surface map is empty — live rows without a slate surface will dash');
      }).catch(function (e) {
        console.warn('[trading-report] tournament surface map load failed:', e.message);
      }));
    }
    return Promise.all(jobs);
  }

  function allKeys() {
    var keys = {};
    ['today', 'tomorrow'].forEach(function (d) {
      slateRows(d).forEach(function (r) { if (r.key) keys[r.key] = 1; });
    });
    liveRows().forEach(function (r) { if (r.key) keys[r.key] = 1; });
    return keys;
  }

  function needsRetry(k) {
    return _shards[k] === null && _shardFailAt[k] != null && Date.now() - _shardFailAt[k] > SHARD_RETRY_MS;
  }
  function loadStats() {
    if (_loading) return;
    _loading = true;
    _loadSig = slateSig();
    render();
    ensureStatics().then(function () {
      var toFetch = Object.keys(allKeys()).filter(function (k) { return !(k in _shards) || needsRetry(k); });
      render();
      if (!toFetch.length) return;

      var idx = 0, active = 0, done = 0, lastPaint = 0;
      return new Promise(function (resolve) {
        function pump() {
          while (active < SHARD_CONCURRENCY && idx < toFetch.length) {
            var k = toFetch[idx++];
            active++;
            (function (k) {
              getJSON(SHARD_BASE + k + '.json')
                .then(function (j) { _shards[k] = j; })
                .catch(function () { _shards[k] = null; _shardFailAt[k] = Date.now(); })   // absent → dashed row, never guessed
                .then(function () {
                  active--; done++;
                  if (done - lastPaint >= SHARD_CONCURRENCY || done === toFetch.length) { lastPaint = done; render(); }
                  if (done === toFetch.length) resolve(); else pump();
                });
            })(k);
          }
        }
        pump();
      });
    }).then(function () {
      _loaded = true; _loading = false;
      var missing = Object.keys(allKeys()).some(function (k) { return !(k in _shards); }) ||
        (!_tsurf && _tsurfTries < SURFACES_MAX_TRIES && needsSurfaceMap());   // a snapshot that landed mid-load still gets its surfaces
      if (slateSig() !== _loadSig || missing) loadStats(); else render();
    }).catch(function (e) {
      console.warn('[trading-report] load failed:', e.message);
      _loading = false; _loaded = true;
      if (slateSig() !== _loadSig) loadStats(); else render();
    });
  }

  // ─── slate acquisition (matches.json — the board's own global when present) ─
  function globalMatches() {
    try {
      if (typeof matches !== 'undefined' && Array.isArray(matches) && matches.length) return matches;  // eslint-disable-line no-undef
    } catch (e) { /* `matches` not in scope */ }
    return null;
  }
  function ensureMatches() {
    if (Array.isArray(_matches)) return Promise.resolve();
    var g = globalMatches();
    if (g) { _matches = g; _matchesAt = Date.now(); return Promise.resolve(); }
    return getJSON(MATCHES_URL).then(function (j) {
      _matches = Array.isArray(j) ? j : (j && Array.isArray(j.matches) ? j.matches : []);
      _matchesAt = Date.now();
    }).catch(function (e) {
      console.warn('[trading-report] matches load failed:', e.message); _matches = [];
    });
  }
  function refreshMatches() {
    var g = globalMatches();
    if (g) { if (g !== _matches) { _matches = g; _matchesDirty = true; _matchesAt = Date.now(); } return Promise.resolve(); }
    if (Date.now() - _matchesAt < MATCHES_REFRESH_MS) return Promise.resolve();
    return getJSON(MATCHES_URL).then(function (j) {
      _matches = Array.isArray(j) ? j : (j && Array.isArray(j.matches) ? j.matches : _matches);
      _matchesAt = Date.now(); _matchesDirty = true;
    }).catch(function () { /* keep the prior slate; a fetch blip must not blank the board */ });
  }

  // ─── snapshot polling ───────────────────────────────────────────────────────
  function staleness() {
    if (_updatedAt == null) return { isStale: false, ageMs: 0 };
    var age = Date.now() - _updatedAt;
    return { isStale: age > STALE_THRESHOLD_MS, ageMs: age };
  }
  function tick() {
    if (_ticking) return;
    _ticking = true;
    Promise.all([
      fetchUnderway().then(function (snap) {
        if (snap) {
          _underway = snap.set;
          _liveFixtures = snap.fixtures;
          _updatedAt = snap.updated_at ? Date.parse(snap.updated_at) : Date.now();
        }
      }).catch(function (err) { console.warn('[trading-report] snapshot fetch failed:', err.message); }),
      refreshMatches(),
    ]).then(function () {
      _ticking = false;
      var sig = _liveFixtures ? _liveFixtures.map(function (f) { return pairKey(f.first_player_key, f.second_player_key) + (isInterruptedFix(f) ? 'i' : ''); }).sort().join(',') : '∅';
      // Never repaint while a menu is open — it would close under the trader's hand.
      var menuOpen = S.menu || S.surfOpen || S.tourOpen || S.help;
      if (!menuOpen && (sig !== _lastUnderwaySig || _matchesDirty || staleness().isStale)) {
        _lastUnderwaySig = sig; _matchesDirty = false; render();
      }
      if (!_loading && _loaded) {
        var need = false;
        Object.keys(allKeys()).forEach(function (k) { if (!(k in _shards) || needsRetry(k)) need = true; });
        if (!_indexOk) need = true;
        // Re-arm the surface-map fetch while tries remain and a live fixture still needs it.
        if (!_tsurf && _tsurfTries < SURFACES_MAX_TRIES && needsSurfaceMap()) need = true;
        if (need) loadStats();
      }
      if (_active && !document.hidden) _timer = setTimeout(tick, POLL_INTERVAL_MS);
    });
  }
  function startPolling() { clearTimeout(_timer); tick(); }

  // ─── interactions (keep as built) ───────────────────────────────────────────
  function onSlateChange() {
    render();
    if (!_loading) loadStats();
  }

  function toggleTier(code, tier) {
    var all = {};
    Object.keys(S.filters).forEach(function (k) { all[k] = S.filters[k]; });
    var tab = {};
    Object.keys(all[S.tab] || {}).forEach(function (k) { tab[k] = (all[S.tab][k] || []).slice(); });
    var cur = (tab[code] || []).slice();
    var i = cur.indexOf(tier);
    if (i === -1) cur.push(tier); else cur.splice(i, 1);
    if (cur.length) tab[code] = cur; else delete tab[code];
    if (Object.keys(tab).length) all[S.tab] = tab; else delete all[S.tab];
    S.filters = all;
  }

  // Sort cycle: unsorted → best first (dir -1) → worst first (dir +1) → back to match pairs. "Best" respects inversion.
  function cycleSort(key) {
    if (S.sort !== key) { S.sort = key; S.dir = -1; }
    else if (S.dir === -1) { S.dir = 1; }
    else { S.sort = 'time'; S.dir = -1; }
  }

  function bootstrap() {
    if (_bootstrapped) return;
    var g = grid();
    if (!g) return;
    _bootstrapped = true;

    g.addEventListener('click', function (e) {
      var t = e.target;
      // The funnel opens that column's tier filter and must NOT also sort it.
      var funnel = t.closest && t.closest('[data-a="funnel"]');
      if (funnel) {
        e.stopPropagation();
        var fk = funnel.getAttribute('data-v');
        S.menu = (S.menu === fk) ? null : fk;
        S.surfOpen = false; S.tourOpen = false;
        render();
        return;
      }
      // A click inside an open menu must not reach the document closer nor the header cell under it.
      var inMenu = t.closest && t.closest('[data-stop]');
      if (inMenu) {
        e.stopPropagation();
        if (!(t.closest && t.closest('[data-a="tier"],[data-a="surf"],[data-a="tour"],[data-a="pb"]'))) return;
      }
      var act = t.closest && t.closest('[data-a]');
      if (!act) return;
      var a = act.getAttribute('data-a'), v = act.getAttribute('data-v');

      if (a === 'profile') { e.stopPropagation(); if (typeof openPlayerProfileFromMatch === 'function') openPlayerProfileFromMatch(v); return; }
      if (a === 'view')  { if (v !== S.live) { S.live = v; S.sort = 'time'; S.dir = -1; onSlateChange(); } return; }
      if (a === 'day')   {
        if (v !== S.day) {
          // Switching day resets Surface to All surfaces and the sort, and drops back to Pre-match.
          S.day = v; S.live = 'today'; S.surf = 'all'; S.sort = 'time'; S.dir = -1;
          onSlateChange();
        }
        return;
      }
      if (a === 'win')   { if (v !== S.win) { S.win = v; if (v !== '24m') S.ssurf = 'match'; render(); } return; }
      if (a === 'ssurf') { if (v !== S.ssurf) { S.ssurf = v; render(); } return; }
      if (a === 'tab' || a === 'pb') { S.pbOpen = false; if ((COLUMN_SETS[v] || v === GAPS_TAB) && v !== S.tab) { S.tab = v; S.sort = 'time'; S.dir = -1; } render(); return; }
      if (a === 'pbtoggle') { e.stopPropagation(); S.pbOpen = !S.pbOpen; S.surfOpen = false; S.tourOpen = false; S.menu = null; S.help = false; render(); return; }
      if (a === 'help') { e.stopPropagation(); S.help = !S.help; S.surfOpen = false; S.tourOpen = false; S.menu = null; render(); return; }
      if (a === 'surftoggle') { e.stopPropagation(); S.surfOpen = !S.surfOpen; S.tourOpen = false; S.menu = null; render(); return; }
      if (a === 'tourtoggle') { e.stopPropagation(); S.tourOpen = !S.tourOpen; S.surfOpen = false; S.menu = null; render(); return; }
      if (a === 'surf')  { S.surf = v; S.surfOpen = false; render(); return; }
      if (a === 'tour')  { S.tour = v; S.tourOpen = false; render(); return; }
      if (a === 'tier')  {
        e.stopPropagation();
        var parts = v.split('|');
        toggleTier(parts[0], parts[1]);
        render();
        return;
      }
      if (a === 'clear') { delete S.filters[S.tab]; S.menu = null; render(); return; }
      // The empty state's Clear also clears the search and the Surface / Tournament narrowing that emptied it.
      if (a === 'clearall') { delete S.filters[S.tab]; S.q = ''; S.surf = 'all'; S.tour = ''; S.menu = null; render(); return; }
      if (a === 'sort')  { cycleSort(v); render(); return; }
    });

    g.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'trSearch') { S.q = e.target.value; render(); }
    });

    // Escape (esc-nav.js) and a document click close any open menu.
    (window.sfEscLayers = window.sfEscLayers || []).push({ id: 'trading-menu', z: 90,
      isOpen: function () { return !!(_active && (S.menu || S.surfOpen || S.tourOpen || S.pbOpen || S.help)); },
      close: function () { S.menu = null; S.surfOpen = false; S.tourOpen = false; S.pbOpen = false; S.help = false; render(); } });
    document.addEventListener('click', function () {
      if (!_active) return;
      if (S.menu || S.surfOpen || S.tourOpen || S.pbOpen || S.help) { S.menu = null; S.surfOpen = false; S.tourOpen = false; S.pbOpen = false; S.help = false; render(); }
    });
  }

  function activate() {
    bootstrap();
    ensureMatches().then(function () {
      render();
      startPolling();
      loadStats();
    });
  }

  function setActive(isActive) {
    if (isActive && !_active) { _active = true; activate(); }
    else if (!isActive && _active) { _active = false; clearTimeout(_timer); }
  }

  document.addEventListener('visibilitychange', function () {
    if (!_active) return;
    if (document.hidden) clearTimeout(_timer);
    else startPolling();
  });

  (function revealNavTab() {
    var show = function () {
      var btn = document.getElementById('tradingTabBtn');
      if (btn) btn.style.display = '';
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
    else show();
  })();

  window.TradingReport = { setActive: setActive };
})();
