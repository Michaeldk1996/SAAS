"""The draw calendar = every tools/draws/calendar-<season>.json on file, one list, each event tagged with its season.

Dates pick the events, never a file name: on 26 Dec 2026 Brisbane 2027 (calendar-2027.json) is already in its window.
The 2026 default path read calendar-2026.json into January 2027: draws.json sat empty and every run was green.
"""
import datetime, glob, json, os

HERE = os.path.dirname(os.path.abspath(__file__))


def load(path=None):
    rows, seasons = [], []
    for f in ([path] if path else sorted(glob.glob(os.path.join(HERE, "calendar-*.json")))):
        c = json.load(open(f))
        seasons.append(c["season"])
        rows += [{**t, "season": c["season"]} for t in c["tournaments"]]
    return {"seasons": seasons, "tournaments": rows}


def season_needed(today):
    """The season whose calendar must be on file today: a draw window opens 9 days before an event starts."""
    return (today + datetime.timedelta(days=9)).year
