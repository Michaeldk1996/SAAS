#!/usr/bin/env python3
"""Draw source (founder brief 2026-10-20, C12–C17) — parser, identity, builder, staleness, calendar.

Pinned inputs: six real official sheets (protennislive, fetched 2026-10-20) in tools/fixtures/draws/:
  9410 Almaty mds+qs · 7485 Brussels mds+qs (slot 17 "VAN DE ZANDSCHULP… NED", withdrawn seed 4) ·
  496 Lyon mds ("WC2" = wildcard + seed 2, entry "NG") · 5014 Shanghai mds (128, two halves).
Run: python3 tools/test-draws.py
"""
import copy, importlib.util, json, os, re, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
FX = os.path.join(HERE, "fixtures", "draws")
sys.path.insert(0, os.path.join(ROOT, "tools", "draws"))
P = 0
F = 0


def check(label, cond, detail=""):
    global P, F
    if cond:
        P += 1; print(f"  ok   {label}")
    else:
        F += 1; print(f"  FAIL {label}" + (f"\n       {detail}" if detail else ""))


print("Draw source — parser, identity, builder, staleness, calendar")
try:
    import fitz  # noqa: F401
except ImportError:
    print("FAIL: pymupdf is not installed — the draw parser cannot run (gate.yml installs pymupdf==1.26.5)")
    sys.exit(1)
import draw_parser as DP  # noqa: E402

spec = importlib.util.spec_from_file_location("build_draws", os.path.join(ROOT, "tools", "draws", "build-draws.py"))
B = importlib.util.module_from_spec(spec); spec.loader.exec_module(B)
pdf = lambda n: open(os.path.join(FX, n), "rb").read()

# ── C13/C14 · parser ──
al = DP.parse_sheet(pdf("9410-mds.pdf"))
S = al["slots"]
check("Almaty main: 32 of 32 slots, positions 1..32", al["size"] == 32 and [s["pos"] for s in S] == list(range(1, 33)))
check("Almaty: byes at slots 2, 10, 23, 31", [s["pos"] for s in S if s["bye"]] == [2, 10, 23, 31], [s["pos"] for s in S if s["bye"]])
check("Almaty: 8 seeds, Medvedev [1] slot 1, Darderi [2] slot 32", sum(s["seed"] is not None for s in S) == 8
      and S[0]["seed"] == 1 and S[0]["name"].startswith("MEDVEDEV") and S[31]["seed"] == 2 and S[31]["name"].startswith("DARDERI"))
check("Almaty: 4 Q + 3 WC", sum(s["entry"] == "Q" for s in S) == 4 and sum(s["entry"] == "WC" for s in S) == 3)
check("Almaty: truncated seeds completed from the sheet's own Seeded Players table",
      S[7]["name"] == "ETCHEVERRY, Tomas Martin" and S[7]["nameSource"] == "seeded-table" and S[16]["name"] == "TIRANTE, Thiago Agustin")
check("Almaty: no country is invented for neutral athletes (4 blank: Medvedev, Safiullin, Khachanov, Rublev)",
      sorted(s["name"].split(",")[0] for s in S if not s["bye"] and not s["ioc"]) == ["KHACHANOV", "MEDVEDEV", "RUBLEV", "SAFIULLIN"])
br = DP.parse_sheet(pdf("7485-mds.pdf"))
s17 = br["slots"][16]
check("Brussels main: 32 of 32 (the old parser dropped slot 17)", br["size"] == 32 and len(br["slots"]) == 32)
check("Brussels slot 17 = VAN DE ZANDSCHULP, Botic [7] NED", s17["seed"] == 7 and s17["name"] == "VAN DE ZANDSCHULP, Botic" and s17["ioc"] == "NED", s17)
check("Brussels: withdrawn seed 4 (Blockx) is on the seeded table, in no slot, marked inDraw=false",
      [x["seed"] for x in br["seeded"] if not x["inDraw"]] == [4])
check("Brussels: 3 lucky losers", sum(s["entry"] == "LL" for s in br["slots"]) == 3)
check("Brussels: an unseeded truncated name stays truncated + flagged (Cerundolo, slot 26)",
      br["slots"][25]["nameTruncated"] and br["slots"][25]["name"].endswith("…"))
ly = DP.parse_sheet(pdf("496-mds.pdf"))
check("Lyon: 'WC2' = wildcard AND seed 2 (Fritz, slot 32)", ly["slots"][31]["entry"] == "WC" and ly["slots"][31]["seed"] == 2 and ly["slots"][31]["name"].startswith("FRITZ"))
check("Lyon: entry code NG (Balshaw, slot 20)", ly["slots"][19]["entry"] == "NG")
sh = DP.parse_sheet(pdf("5014-mds.pdf"))
check("Shanghai: two-half 1000 sheet → 128 of 128 slots, 32 byes, 32 seeds",
      sh["size"] == 128 and sh["halves"] and sum(s["bye"] for s in sh["slots"]) == 32 and sum(s["seed"] is not None for s in sh["slots"]) == 32)
check("Shanghai: glued '27 BLOCKX' → seed 27; '126 Q' → slot 126 qualifier", sh["slots"][7]["seed"] == 27 and sh["slots"][125]["entry"] == "Q")
q = DP.parse_sheet(pdf("9410-qs.pdf"))
check("Almaty qualifying: 16 of 16, kind=qualifying", q["kind"] == "qualifying" and q["size"] == 16 and len(q["slots"]) == 16)
# Paris 2026 qualifying is 28 players: 7 sections of 4, two rounds, 7 qualifiers. A real sheet, not a short one — it
# failed every draws run from 31 Oct ("draw size 28 is not a power of two") and froze the Paris main draw too.
pq = DP.parse_sheet(pdf("352-qs.pdf"))
check("Paris qualifying: 28 of 28 (7 sections of 4), kind=qualifying, Baez [1] slot 1, Kopriva [11] slot 28",
      pq["kind"] == "qualifying" and pq["size"] == 28 and [s["pos"] for s in pq["slots"]] == list(range(1, 29))
      and pq["slots"][0]["name"].startswith("BAEZ") and pq["slots"][27]["seed"] == 11, pq["size"])
_orig_slots = DP.parse_slots
DP.parse_slots = lambda page: [s for s in _orig_slots(page) if s["pos"] != 28]
try:
    DP.parse_sheet(pdf("352-qs.pdf")); q27 = None
except DP.DrawParseError as e:
    q27 = str(e)
DP.parse_slots = _orig_slots
check("Paris qualifying with slot 28 lost (27 slots, not whole sections) → DrawParseError", q27 is not None, q27)

# C14 · a short sheet must fail, never publish 31 of 32
orig = DP.parse_slots
def drop17(page):
    return [s for s in orig(page) if s["pos"] != 17]
DP.parse_slots = drop17
try:
    DP.parse_sheet(pdf("7485-mds.pdf")); short = None
except DP.DrawParseError as e:
    short = str(e)
DP.parse_slots = orig
check("C14: 31 of 32 parsed → DrawParseError naming the missing slot", short is not None and "31 of 32" in short and "[17]" in short, short)
def noseed(page):
    out = orig(page)
    for s in out:
        if s["seed"] == 3: s["seed"] = None
    return out
DP.parse_slots = noseed
try:
    DP.parse_sheet(pdf("9410-mds.pdf")); err = None
except DP.DrawParseError as e:
    err = str(e)
DP.parse_slots = orig
check("a seed in no slot and not withdrawn → DrawParseError", err is not None and "seed 3" in err, err)

# ── identity ──
roster = {"players": [
    {"key": "2831", "name": "Jan-Lennard Struff", "country": "Germany"},
    {"key": "388", "name": "Manuel Cerundolo Juan", "country": "Argentina"},
    {"key": "1104", "name": "Francisco Cerundolo", "country": "Argentina"},
    {"key": "2972", "name": "Botic Van De Zandschulp", "country": "Netherlands"},
    {"key": "566", "name": "Alexander Shevchenko", "country": "Kazakhstan"},
    {"key": "9001", "name": "Alex Smith", "country": "USA"}, {"key": "9002", "name": "Alex Smith", "country": "United Kingdom"}]}
ix = B.build_roster_index(roster)
check("hyphenated given name: STRUFF, Jan-Lennard → 2831", B.resolve_key(ix, "STRUFF, Jan-Lennard", "GER") == ("2831", "surname+given"))
check("truncated given name as a prefix: CERUNDOLO, Juan Ma… → 388 (not Francisco)", B.resolve_key(ix, "CERUNDOLO, Juan Ma…", "ARG")[0] == "388")
check("fully truncated given name: a UNIQUE surname only", B.resolve_key(ix, "VAN DE ZANDSCHULP, …", "NED") == ("2972", "surname-only"))
check("approved alias: SHEVCHENKO, Aleksandr + KAZ → 566 (keyMatch 'alias')", B.resolve_key(ix, "SHEVCHENKO, Aleksandr", "KAZ") == ("566", "alias"))
check("the alias is exact: the same name with another country is NOT bridged → None", B.resolve_key(ix, "SHEVCHENKO, Aleksandr", "RUS")[0] is None)
check("a spelling variant without an approved alias is still not bridged (Aleksandrov ≠ Alexandrov) → None",
      B.resolve_key(B.build_roster_index({"players": [{"key": "1", "name": "Ivan Alexandrov", "country": "X"}]}), "ALEKSANDROV, Ivan", None)[0] is None)
check("comma-less cut surname: 'GUEYMARD WAYENBUR…' → the unique Gueymard Wayenburg", B.resolve_key(B.build_roster_index({"players": [
    {"key": "77", "name": "Sascha Gueymard Wayenburg", "country": "France"}, {"key": "78", "name": "Ugo Gueymard", "country": "France"}]}),
    "GUEYMARD WAYENBUR…", None) == ("77", "surname-prefix"))
check("two same-name players: country breaks the tie, else None",
      B.resolve_key(ix, "SMITH, Alex", "GBR")[0] == "9002" and B.resolve_key(ix, "SMITH, Alex", None)[0] is None)

# ── C12/C16 · builder: atomic, content-only writes, contentChangedAt carried ──
tmp = tempfile.mkdtemp()
pdfs = os.path.join(tmp, "pdfs"); os.makedirs(pdfs)
for n in ("9410-mds.pdf", "9410-qs.pdf", "7485-mds.pdf", "7485-qs.pdf", "496-mds.pdf"):
    shutil.copy(os.path.join(FX, n), pdfs)
cal = os.path.join(ROOT, "tools", "draws", "calendar-2026.json")
rost = os.path.join(tmp, "roster.json")
json.dump({"players": [{"key": "1093", "name": "Daniil Medvedev", "country": None}]}, open(rost, "w"))
out = os.path.join(tmp, "draws.json")
run = lambda *extra: subprocess.run([sys.executable, os.path.join(ROOT, "tools", "draws", "build-draws.py"), "--roster", rost,
                                     "--calendar", cal, "--pdf-dir", pdfs, "--today", "2026-10-20", "--out", out,
                                     "--archive", os.path.join(tmp, "draws-archive.json"), *extra],   # never the repo's own archive
                                   
                                    capture_output=True, text=True)
r1 = run()
d1 = json.load(open(out)) if os.path.exists(out) else {}
check("builder: Almaty/Brussels/Lyon in window, 3 main draws posted, exit 0", r1.returncode == 0 and "3 main draw(s) posted" in r1.stdout, r1.stdout + r1.stderr)
check("draws.json carries no run timestamp (an unchanged draw can never make a commit)", "generatedAt" not in d1 and "builtAt" not in d1)
a1 = open(out, "rb").read(); m1 = os.stat(out).st_mtime_ns
r2 = run()
check("second run, same sheets → 'unchanged (not written)', bytes + mtime identical",
      "unchanged (not written)" in r2.stdout and open(out, "rb").read() == a1 and os.stat(out).st_mtime_ns == m1, r2.stdout)
check("Lyon qualifying sheet absent → status no_such_id, not an empty draw", d1["tournaments"]["496"]["qualifying"] == {"status": "no_such_id"})
check("player key resolved only where the roster has the player (Medvedev 1093; others null)",
      d1["tournaments"]["9410"]["main"]["slots"][0]["playerKey"] == "1093"
      and all(s["playerKey"] is None for s in d1["tournaments"]["9410"]["main"]["slots"][1:] if not s["bye"]))
changed_at = d1["tournaments"]["9410"]["contentChangedAt"]
shutil.copy(os.path.join(FX, "7485-mds.pdf"), os.path.join(pdfs, "9410-mds.pdf"))    # a different draw under Almaty's id
r3 = run()
d3 = json.load(open(out))
check("a content change rewrites + moves contentChangedAt for THAT event only",
      d3["tournaments"]["9410"]["contentHash"] != d1["tournaments"]["9410"]["contentHash"]
      and d3["tournaments"]["7485"]["contentChangedAt"] == d1["tournaments"]["7485"]["contentChangedAt"], r3.stdout)
open(os.path.join(pdfs, "7485-mds.pdf"), "wb").write(pdf("7485-mds.pdf")[:60000])      # a corrupt sheet
r4 = run()
d4 = json.load(open(out))
check("a sheet that will not parse → exit 1, and the previous good Brussels draw is kept",
      r4.returncode == 1 and d4["tournaments"]["7485"]["contentHash"] == d3["tournaments"]["7485"]["contentHash"], r4.stdout + r4.stderr)

# ── C16/C17 · staleness ──
spec2 = importlib.util.spec_from_file_location("check_draws", os.path.join(ROOT, "tools", "draws", "check-draws.py"))
C = importlib.util.module_from_spec(spec2); spec2.loader.exec_module(C)
calj = json.load(open(cal))
now = C.iso("2026-10-20T14:00:00Z")
board = [{"id": "past-1", "tour": "ATP Almaty", "date": "2026-10-20", "finalScore": {"display": "6-4 6-4"}, "finishedAt": "2026-10-20T10:00:00Z"},
         {"id": "upcoming-2", "tour": "ATP Lyon", "date": "2026-10-21"}]
good = copy.deepcopy(d3)
good["tournaments"]["496"]["contentChangedAt"] = good["tournaments"]["9410"]["contentChangedAt"] = "2026-10-20T11:00:00Z"
act, fails, _ = C.run(board, good, calj, now)
check("clean state: Almaty + Lyon active, 0 failures", sorted(act) == ["Almaty", "Lyon"] and fails == [], fails)
act, fails, _ = C.run(board, {"tournaments": {}}, calj, now)
check("F2 + F4: a started board tournament with no posted draw, and zero draws", any(f.startswith("F2 Almaty") for f in fails) and any(f.startswith("F4") for f in fails), fails)
stale = copy.deepcopy(good); stale["tournaments"]["9410"]["contentChangedAt"] = "2026-10-18T00:00:00Z"
check("F3: unchanged > 24 h while a match completed after the change", any(f.startswith("F3 Almaty") for f in C.run(board, stale, calj, now)[1]))
stale_quiet = copy.deepcopy(stale)
check("…but NOT when no match completed after it (a quiet draw is not stale)",
      not any(f.startswith("F3") for f in C.run([b for b in board if b["id"] != "past-1"], stale_quiet, calj, now)[1]))
check("F5: fetcher silent > 6 h in an active week (host asleep / job disabled)",
      any(f.startswith("F5") for f in C.run(board, good, calj, now, C.iso("2026-10-18T09:00:00Z"))[1]))
nolyon = copy.deepcopy(calj); nolyon["tournaments"] = [t for t in nolyon["tournaments"] if t["atpId"] != 496]
check("F1: a board tournament this week with no ATP id", any(f.startswith("F1 Lyon") for f in C.run(board, good, nolyon, now)[1]))
# 15 Nov 2026: the ATP Finals ("Finals - Turin", left out of the calendar on purpose) failed F1 every run of its week, and a
# failed check skips the commit step, so draws.json froze. A round robin / team event has no knockout sheet: not checked.
finals = [{"id": "past-8", "tour": "ATP Finals - Turin", "date": "2026-11-14", "finalScore": {"display": "6-4 6-4"}}]
ff = C.run(finals, good, calj, C.iso("2026-11-14T20:00:00Z"))
check("the ATP Finals (no draw sheet, not in the calendar) never fail F1", not any(f.startswith("F1") for f in ff[1]), ff)
saved = C.NO_DRAW_SHEET; C.NO_DRAW_SHEET = re.compile(r"$^")
check("CONTROL: without the exemption the Finals fail F1 (the 8–15 Nov freeze)", any(f.startswith("F1 Finals") for f in C.run(finals, good, calj, C.iso("2026-11-14T20:00:00Z"))[1]))
C.NO_DRAW_SHEET = saved
paris = [{"id": "past-9", "tour": "ATP Paris", "date": "2026-11-03", "finalScore": {"display": "6-4 6-4"}, "finishedAt": "2026-11-03T12:00:00Z"}]
pf = C.run(paris, {"tournaments": {}}, calj, C.iso("2026-11-03T14:00:00Z"))
check("board 'ATP Paris' finds the calendar's 2026 Rolex Paris Masters (city Nanterre) — F2, not a false F1",
      pf[0] == ["Paris"] and any(f.startswith("F2 Paris (352)") for f in pf[1]) and not any(f.startswith("F1") for f in pf[1]), pf)
act, fails, _ = C.run([], good, calj, now)
check("quiet week: nothing active → no failures (the CLI prints SKIP)", act == [] and fails == [])

# ── C15 · calendar ──
ids = {t["atpId"]: t for t in calj["tournaments"]}
check("calendar: Lyon = 496 (header-verified), Almaty 9410, Brussels 7485, Shanghai 5014 verified",
      all(ids.get(i, {}).get("verified") for i in (496, 9410, 7485, 5014)) and ids[496]["city"] == "Lyon", {i: ids.get(i) for i in (496,)})
check("calendar: Vienna 337 + Basel 328 from Wikidata P3456, unverified until a sheet prints the header",
      ids.get(337, {}).get("idSource", "").startswith("wikidata-P3456") and ids.get(328, {}).get("idSource", "").startswith("wikidata-P3456")
      and not ids[337]["verified"] and not ids[328]["verified"] and ids[337]["city"] == "Vienna" and ids[328]["city"] == "Basel")
check("calendar: no id is ever guessed — events without one are listed, not filled",
      "2026 Libéma Open" in calj["articlesWithoutId"] and not any("Libéma" in (t["article"] or "") for t in calj["tournaments"]))
check("calendar: Stockholm 429 from Wikidata P3456, header-verified 15 Nov (it had no id, so F1 failed every run from 8 Nov)",
      ids.get(429, {}).get("idSource", "") == "wikidata-P3456 (Q299745)" and ids[429]["verified"] and ids[429]["city"] == "Stockholm"
      and "2026 Stockholm Open" not in calj["articlesWithoutId"])
check("calendar: non-empty (>= 40 events with an id)", len(calj["tournaments"]) >= 40, len(calj["tournaments"]))

# ── founder rulings 2026-10-20: draws.json published as data only, then the W/UE quarters + BYE rows APPROVED (ruling
#    7). So exactly ONE shipped reader: wue-sheet.js. The draw view is not approved yet — any other reader is a failure.
shipped = [f for f in subprocess.run(["git", "ls-files", "-z", "*.html", "*.js"], cwd=ROOT, capture_output=True, text=True).stdout.split("\0") if f]
readers = [f for f in shipped if not f.startswith(("tools/", "test", ".github/", ".")) and os.path.isfile(os.path.join(ROOT, f))
           and "draws.json" in open(os.path.join(ROOT, f), encoding="utf-8", errors="ignore").read()]
#    Founder 2026-10-31 (publish-and-qualifying): the pipeline reads it to mark the Today's Matches qualifying cards
#    (board-qualifying.js, called from bsp-pipeline.js) — the feed's qualifying flag is missing on Paris 2026.
#    Founder 2026-11-15 (Tournaments tab rebuild): the Draw tab's module tournaments-draw.js reads it too.
check("draws.json's shipped readers are exactly wue-sheet.js (W/UE quarters, ruling 7), the Entry list tab (ruling 1), the Draw view (ruling 2, 20 Oct; tournaments-draw.js since 15 Nov) + the board's qualifying marker (31 Oct)",
      sorted(readers) == ["board-qualifying.js", "bsp-consult-dashboard.html", "bsp-pipeline.js", "draw-view.js", "tournaments-draw.js", "wue-sheet.js"], readers)

# ── draws.yml cadence clock (fixed 2026-10-20): the last run that FETCHED, never a skipped run ──
# ── finished draws → the archive (founder 2026-11-15: "afterwards they go in the archive … not possible that they are
# back at round 1") ──
import datetime as _dt
def _ev(city, end, posted=True, **kw):
    return {"city": city, "startDate": "2026-10-19", "endDate": end, "main": {"status": "posted" if posted else "not_posted"}, **kw}
FIN = {"feedName": "Brussels", "rounds": ["R1", "F"], "matches": [{"roundCode": "R1", "winner": 1}, {"roundCode": "F", "winner": 2}], "qualifying": [], "players": {"x": 1}, "scheduled": []}
out_ = {"tournaments": {"7485": _ev("Brussels", "2026-10-25"), "9410": _ev("Almaty", "2026-10-25"), "1": _ev("Old", "2026-10-01", posted=False),
                         "352": _ev("Nanterre", "2026-11-08", feedCity="Paris")}}
arch_ = {"tournaments": {}}
prog_ = {"tournaments": {}, "drawResults": {"Brussels": FIN, "Almaty": {**FIN, "matches": [{"roundCode": "R1", "winner": 1}]}}}
moved, held = B.archive_and_prune(out_, arch_, prog_, _dt.date(2026, 11, 15), "2026-11-15T10:00:00Z")
check("archive: a finished draw past the 14 days moves to the archive WITH its final results (sheet + matches)",
      moved == ["7485"] and arch_["tournaments"]["7485"]["results"]["matches"] == FIN["matches"] and arch_["tournaments"]["7485"]["main"]["status"] == "posted"
      and arch_["tournaments"]["7485"]["results"].get("players") == FIN["players"] and "scheduled" not in arch_["tournaments"]["7485"]["results"] and "7485" not in out_["tournaments"], (moved, held))
# owner 2026-12-13: a draw archived without box scores gets them back from the stored box scores (by match key)
_side = lambda a: {"Service:Aces": a, "Service:1st serve points won": 70, "Service:2nd serve points won": 50,
                   "raw": {"Games:Service games won": {"won": 9, "total": 10}, "Service:Break Points Saved": {"won": 2, "total": 3}}}
_arch = {"tournaments": {"1": {"results": {"matches": [
    {"eventKey": "m1", "p1": {"playerKey": "10"}, "p2": {"playerKey": "20"}},
    {"eventKey": "m2", "p1": {"playerKey": "30"}, "p2": {"playerKey": "10"}},
    {"eventKey": "m3", "p1": {"playerKey": "40"}, "p2": {"playerKey": "50"}}]}},
    "2": {"results": {"matches": [{"eventKey": "m1", "p1": {"playerKey": "10"}, "p2": {"playerKey": "20"}}], "players": [{"playerKey": "kept"}]}}}}
_box = {"m1": {"p1Key": 10, "p2Key": 20, "matchStats": {"p1": _side(8), "p2": _side(2)}},
        "m2": {"p1Key": 10, "p2Key": 30, "matchStats": {"p1": _side(4), "p2": _side(1)}}}   # sides the other way round
_n = B.backfill_players(_arch, lambda: _box)
_pl = {p["playerKey"]: p["rounds"] for p in _arch["tournaments"]["1"]["results"]["players"]}
check("archive backfill: box scores by match key, each side to its own player, counts kept as won/total, no figure invented",
      _n == ["1"] and [r["metrics"]["aces"] for r in _pl["10"]] == [8, 4] and _pl["30"][0]["metrics"]["aces"] == 1
      and _pl["20"][0]["metrics"]["svHold"] == {"won": 9, "total": 10} and _pl["20"][0]["metrics"]["bpConv"] is None
      and _pl["20"][0]["metrics"]["firstServeWonPct"] == 70 and "40" not in _pl
      and _arch["tournaments"]["2"]["results"]["players"] == [{"playerKey": "kept"}], (_n, _pl))
check("archive backfill: a second run does nothing (and does not load the box scores again)",
      B.backfill_players(_arch, lambda: 1 / 0) == [])
check("archive: results without a final are NOT archived and the draw is NOT pruned (never shown back at round 1)",
      held == ["9410"] and "9410" in out_["tournaments"] and "9410" not in arch_["tournaments"])
check("archive: a never-posted draw is just dropped; a draw inside its 14 days stays in draws.json",
      "1" not in out_["tournaments"] and "1" not in arch_["tournaments"] and "352" in out_["tournaments"])
check("archive: a partial build is not complete", B.results_for({"drawResults": {"Brussels": {**FIN, "partial": {"failedRanges": [1]}}}}, _ev("Brussels", "x")) is None)
check("archive: this week's `tournaments` entry counts too, joined by feed city",
      B.results_for({"tournaments": {"Paris": FIN}}, _ev("Nanterre", "x", feedCity="Paris")) is not None)
arch_["tournaments"]["7485"]["results"]["matches"] = ["kept"]
out2 = {"tournaments": {"7485": _ev("Brussels", "2026-10-25")}}
B.archive_and_prune(out2, arch_, prog_, _dt.date(2026, 11, 15), "2026-11-16T10:00:00Z")
check("archive: written once, never replaced (a later run with the event back in draws.json leaves the archived copy)",
      arch_["tournaments"]["7485"]["results"]["matches"] == ["kept"] and "7485" not in out2["tournaments"])
o3 = {"tournaments": {"7485": _ev("Brussels", "2026-10-25")}}; a3 = {"tournaments": {}}
B.archive_and_prune(o3, a3, None, _dt.date(2026, 11, 15), "x")
check("archive: progression unreadable → nothing archived, nothing pruned", "7485" in o3["tournaments"] and not a3["tournaments"])
wf = open(os.path.join(ROOT, ".github", "workflows", "draws.yml")).read()
check("draws.yml: passes the deployed progression, commits draws-archive.json, and commits even when the staleness check is red",
      "--progression progression.json" in wf and "git add draws.json draws-archive.json" in wf and "always() && steps.gate.outputs.go == '1' && steps.build.outcome == 'success'" in wf)
check("pipeline.yml publishes draws-archive.json", "cp draws-archive.json _site/" in open(os.path.join(ROOT, ".github", "workflows", "pipeline.yml")).read())
check("alias: the sheet's cut 'SHEVCHENKO, Aleksa…' (KAZ) is the approved 566, as 'Aleksandr' is; another IOC is not",
      B.resolve_key([], "SHEVCHENKO, Aleksa…", "KAZ")[0] == "566" and B.resolve_key([], "SHEVCHENKO, Aleksa…", "UKR")[0] is None)
_stk = {"atpId": 429, "startDate": "2026-11-08", "endDate": "2026-11-14"}
check("backfill: an event that ended 2 days ago and was never fetched is fetched (Stockholm, id added late)",
      not B.active(_stk, _dt.date(2026, 11, 16)) and B.backfill(_stk, _dt.date(2026, 11, 16), {"tournaments": {}}))
check("backfill: not once its main draw is held as posted, nor past 14 days, nor before it starts",
      not B.backfill(_stk, _dt.date(2026, 11, 16), {"tournaments": {"429": {"main": {"status": "posted"}}}})
      and not B.backfill(_stk, _dt.date(2026, 11, 29), {"tournaments": {}})
      and not B.backfill(_stk, _dt.date(2026, 11, 7), {"tournaments": {}}))
check("backfill: a never-posted fetch keeps being retried inside the window",
      B.backfill(_stk, _dt.date(2026, 11, 20), {"tournaments": {"429": {"main": {"status": "absent"}}}}))
spec3 = importlib.util.spec_from_file_location("lfr", os.path.join(ROOT, "tools", "draws", "last-fetch-run.py"))
LFR = importlib.util.module_from_spec(spec3); spec3.loader.exec_module(LFR)
runs = [{"id": 9, "run_started_at": "T3"}, {"id": 3, "run_started_at": "T2"}, {"id": 2, "run_started_at": "T1"}, {"id": 1, "run_started_at": "T0"}]
st = {9: "skipped", 3: "skipped", 2: "skipped", 1: "success"}
jobs = lambda r: [{"steps": [{"name": "Cadence gate", "conclusion": "success"}, {"name": "Build draws.json (fail-closed parser)", "conclusion": st[r["id"]]}]}]
check("cadence clock: three skipped runs after a fetch → the FETCH's start time (skips never reset it)", LFR.last_fetch(runs, jobs) == "T0")
check("cadence clock: the current run is excluded", LFR.last_fetch([{"id": 1, "run_started_at": "T0"}], jobs, exclude=1) == "")
check("cadence clock: no fetching run on record → '' (the gate then goes)", LFR.last_fetch(runs[:3], jobs) == "")

# the doubles sheet's notes (founder 2026-12-09): pairs with the sheet's reason, from the official sheet only
import draw_parser as _dp
_txt = "Withdrawals\nErler / Medvedev (Illness)\nMelo / Zverev (Neck)\nArends / Bergs ()\nRetirements/W.O.\nCerundolo / Etcheverry (Low back)\nH. Heliovaara\nH. Patten\n"
check("doubles notes: Withdrawals pairs with their reason; an empty () is no reason",
      _dp._pairs_after(_txt, "Withdrawals") == [{"a": "Erler", "b": "Medvedev", "reason": "Illness"}, {"a": "Melo", "b": "Zverev", "reason": "Neck"}, {"a": "Arends", "b": "Bergs", "reason": None}])
check("doubles notes: Retirements/W.O. pairs; the draw's player lines end the block",
      _dp._pairs_after(_txt, "Retirements/W.O.") == [{"a": "Cerundolo", "b": "Etcheverry", "reason": "Low back"}])
check("doubles notes: an empty block (Basel: Withdrawals followed straight by Retirements/W.O.) is no pair",
      _dp._pairs_after("Withdrawals\nRetirements/W.O.\nK. Krawietz\n", "Withdrawals") == [])

# ── the season rolls over (2 Jan 2027: both scripts defaulted to calendar-2026.json, draws.json sat at
#    `season 2026, tournaments {}` with Brisbane on the board, and every run was green) ──
import season_calendar as SC
allcal = SC.load()
check("calendar: every season file is read — 2026 and 2027 on file, each event tagged with its season",
      {2026, 2027} <= set(allcal["seasons"]) and all(t["season"] == int(t["article"][:4]) for t in allcal["tournaments"] if t["article"][:4].isdigit()))
check("calendar: the season needed is the one a draw window can open in (start − 9 days): 22 Dec 2026 → 2026, 23 Dec → 2027",
      SC.season_needed(_dt.date(2026, 12, 22)) == 2026 and SC.season_needed(_dt.date(2026, 12, 23)) == 2027)
c27 = {t["atpId"]: t for t in json.load(open(os.path.join(ROOT, "tools", "draws", "calendar-2027.json")))["tournaments"]}
check("calendar-2027: Brisbane 339 (3–10 Jan 2027) and Hong Kong 336 (4–10 Jan 2027), ids from the articles' atptour links",
      c27.get(339, {}).get("startDate") == "2027-01-03" and c27.get(336, {}).get("startDate") == "2027-01-04"
      and all(c27[i]["idSource"] == "wikipedia-atptour-link" and not c27[i]["verified"] for i in (339, 336)), c27.get(339))
pd27 = os.path.join(tmp, "pdfs27"); os.makedirs(pd27)
shutil.copy(os.path.join(FX, "9410-mds.pdf"), os.path.join(pd27, "339-mds.pdf"))      # any real sheet, under Brisbane's id
out27 = os.path.join(tmp, "draws27.json")
run27 = lambda *extra: subprocess.run([sys.executable, os.path.join(ROOT, "tools", "draws", "build-draws.py"), "--roster", rost, "--pdf-dir", pd27,
                                       "--today", "2026-12-26", "--out", out27, "--archive", os.path.join(tmp, "arch27.json"), *extra], capture_output=True, text=True)
r27 = run27()
d27 = json.load(open(out27)) if os.path.exists(out27) else {"tournaments": {}}
check("builder, no --calendar, 26 Dec 2026: Brisbane 2027 is already in its window, posted, season 2027",
      r27.returncode == 0 and d27.get("season") == 2027 and (d27["tournaments"].get("339") or {}).get("startDate") == "2027-01-03"
      and d27["tournaments"]["339"]["main"]["status"] == "posted", r27.stdout + r27.stderr)
check("builder: the feed name from our tier map — Brisbane, not the infobox suburb (Tennyson joins no board match, no result)",
      (d27["tournaments"].get("339") or {}).get("city") == "Tennyson" and d27["tournaments"]["339"].get("feedCity") == "Brisbane", d27["tournaments"].get("339", {}).get("feedCity"))
os.remove(out27)
r26 = run27("--calendar", cal)
check("CONTROL: the same day on the 2026 calendar alone reads 0 events — and now says so (a warning naming the missing season)",
      "0 event(s) in window" in r26.stdout and "::warning title=draws::no tools/draws/calendar-2027.json" in r26.stdout, r26.stdout)
bris = [{"id": "upcoming-5", "tour": "ATP Brisbane", "date": "2027-01-03"}, {"id": "upcoming-6", "tour": "ATP United Cup", "date": "2027-01-02"}]
jan2 = C.iso("2027-01-02T08:00:00Z")
only26 = SC.load(cal)
f26 = C.run(bris, {"tournaments": {}}, only26, jan2)
check("staleness, the state of 2 Jan 2027 (2026 calendar, empty draws.json, Brisbane on the board): F0 + F1, never a green SKIP",
      any(f.startswith("F0 no calendar file for season 2027") for f in f26[1]) and any(f.startswith("F1 Brisbane") for f in f26[1]), f26)
f27 = C.run(bris, {"tournaments": {}}, allcal, jan2)
check("…with the 2027 calendar: Brisbane is active (no F0, no F1; an empty draws.json is F4, as before)",
      f27[0] == ["Brisbane"] and [f[:2] for f in f27[1]] == ["F4"], f27)
f27b = C.run([{**bris[0], "id": "past-5", "finalScore": {"display": "6-4 6-4"}}], {"tournaments": {}}, allcal, C.iso("2027-01-03T08:00:00Z"))
check("…and once a main-draw match has been played with no draw posted: F2 + F4", any(f.startswith("F2 Brisbane (339)") for f in f27b[1]) and any(f.startswith("F4") for f in f27b[1]), f27b)
done = [{"id": "past-7", "tour": "ATP Almaty", "date": "2026-10-25", "finalScore": {"display": "6-4 6-4"}}]
check("a finished event still on the board after its week is not an F1 (only a match still to be played is)",
      not any(f.startswith("F1") for f in C.run(done, good, calj, C.iso("2026-10-27T08:00:00Z"))[1]))
# the same ATP id a season later never collides with the archived draw (Stockholm 429: 2026 archived, 2027 to come)
a5 = {"tournaments": {"429": {**_ev("Stockholm", "2026-11-14"), "startDate": "2026-11-08", "results": {"matches": ["2026"]}}}}
o5 = {"tournaments": {"429": {**_ev("Stockholm", "2027-11-13"), "startDate": "2027-11-07"}}}
m5, _h5 = B.archive_and_prune(o5, a5, {"drawResults": {"Stockholm": FIN}}, _dt.date(2027, 12, 1), "x")
check("archive: next season's draw of the same ATP id is archived under its own key; the 2026 draw is untouched",
      m5 == ["429-2027"] and a5["tournaments"]["429"]["results"]["matches"] == ["2026"]
      and a5["tournaments"]["429-2027"]["startDate"] == "2027-11-07" and "429" not in o5["tournaments"], (m5, list(a5["tournaments"])))
# build-calendar.mjs (pure parts; no network)
_held = os.path.join(tmp, "held-cal.json")
json.dump({"tournaments": [{"atpId": 352, "city": "Nanterre", "feedCity": "Paris", "startDate": "2026-11-02"}, {"atpId": 9, "city": "Gone"}]}, open(_held, "w"))
_js = ("import { parseDates, mergeHeld } from " + json.dumps("file://" + os.path.join(ROOT, "tools", "draws", "build-calendar.mjs")) + ";"
       "console.log(JSON.stringify({ men: parseDates('4–10 January (women)  11–16 January (men)', '2027'), plain: parseDates('3–10 January', '2027'),"
       " merged: mergeHeld([{ atpId: 352, city: 'Nanterre', startDate: null }, { atpId: 1, city: 'New' }], " + json.dumps(_held) + ") }))")
_r = subprocess.run(["node", "--input-type=module", "-e", _js], capture_output=True, text=True)
_j = json.loads(_r.stdout) if _r.returncode == 0 and _r.stdout.strip() else {}
check("calendar builder: a combined event printing both weeks takes the men's (2027 ASB Classic: 11–16 January)",
      _j.get("men") == {"start": "2027-01-11", "end": "2027-01-16"} and _j.get("plain") == {"start": "2027-01-03", "end": "2027-01-10"}, _r.stdout + _r.stderr)
_mg = {r["atpId"]: r for r in _j.get("merged", [])}
check("calendar builder: a rebuild never thins the file — a row it did not read stays, a hand-added feedCity stays, dates on file stay",
      set(_mg) == {352, 1, 9} and _mg[352].get("feedCity") == "Paris" and _mg[352].get("startDate") == "2026-11-02", _mg)
_bc = open(os.path.join(ROOT, "tools", "draws", "build-calendar.mjs")).read()
check("calendar builder: no fixed season — the default follows the date, and the id tables are keyed without a year",
      "|| '2026'" not in _bc and "'2026 Stockholm Open'" not in _bc and "'Stockholm Open': 'Q299745'" in _bc and "bare(title)" in _bc)

print(f"\n{P} passed, {F} failed")
sys.exit(1 if F else 0)
