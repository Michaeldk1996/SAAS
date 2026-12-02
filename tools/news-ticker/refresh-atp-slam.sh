#!/bin/bash
# =============================================================================
# ATP Grand Slam articles — Mac job (founder 2026-12-02; reader: tools/news-ticker/atp-slam-reader.mjs)
#
# launchd runs this every 30 minutes. It does something only while a Grand Slam is on: the site's own board
# (matches.json) has a Grand Slam main-draw match dated today or yesterday. Then it reads that event's new ATP match
# articles in a small Chrome window and pushes them, with a status file, to the PRIVATE ops repo
# (stennisfy-ops: atp-slam/<season>-<event>/). The site's pipeline reads them from there; it also alerts by Telegram
# when the status says ATP showed its human check, or when no run has reported for 3 hours during a Slam.
# Never in this public repo. Logs: ~/.bsp-atp-slam/ (run.log, last-run.json).
# =============================================================================
set -uo pipefail
BASE="$HOME/.bsp-atp-slam"; mkdir -p "$BASE"
exec >> "$BASE/run.log" 2>&1
cd "$(dirname "$0")/../.."
NOW=$(date -u +%FT%TZ); echo "=== $NOW"
EVENT=$(node -e '
  const today = new Date(), d = (n) => new Date(today.getTime() - n * 864e5).toISOString().slice(0, 10);
  const SLUG = [[/australian open/i, "australian-open-580"], [/roland garros|french open/i, "roland-garros-520"], [/wimbledon/i, "wimbledon-540"], [/us open/i, "us-open-560"]];
  fetch("https://app.stennisfy.com/matches.json", { signal: AbortSignal.timeout(60000) }).then((r) => r.json()).then((b) => {
    const cards = (Array.isArray(b) ? b : Object.values(b)).filter((m) => m && m.tourBadge === "ATP" && !m.qualifying && [d(0), d(1), d(2)].includes(String(m.date)));
    for (const [re, slug] of SLUG) if (cards.some((m) => re.test(String(m.tour || "")))) { console.log(slug); return; }
  }).catch(() => {});')
if [ -z "$EVENT" ]; then echo "no Grand Slam on the board: nothing to do"; exit 0; fi
SEASON=$(date -u +%Y)
OPS="$BASE/ops"
[ -d "$OPS/.git" ] || git clone --quiet https://github.com/Michaeldk1996/stennisfy-ops.git "$OPS"
git -C "$OPS" pull --quiet --rebase || { echo "ops pull failed"; exit 1; }
OUT="$OPS/atp-slam/$SEASON-$EVENT"
node tools/news-ticker/atp-slam-reader.mjs --event "$EVENT" --season "$SEASON" --out "$OUT" --max 40
CODE=$?
STATUS=ok; [ $CODE -eq 3 ] && STATUS=human-check; [ $CODE -ne 0 ] && [ $CODE -ne 3 ] && STATUS="error-$CODE"
printf '{"event":"%s","season":"%s","lastRunAt":"%s","status":"%s"}\n' "$EVENT" "$SEASON" "$NOW" "$STATUS" > "$OPS/atp-slam/status.json"
cp "$OPS/atp-slam/status.json" "$BASE/last-run.json"
cd "$OPS" && git add atp-slam && { git diff --cached --quiet || git -c user.name=bsp-bot -c user.email=bsp-bot@users.noreply.github.com commit --quiet -m "atp-slam: $EVENT $SEASON ($STATUS)"; }
for i in 1 2 3; do git push --quiet && break; git pull --quiet --rebase; done
echo "END status=$STATUS"
[ "$STATUS" = ok ]
