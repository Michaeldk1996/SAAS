// Winners / unforced errors: each player's own last-52-week average, by surface (owner 2026-12-17).
// Read by the Live page's Stats compare (Winners / total points, Unforced errors / total points, Ratio W/UE).
//
// SOURCE: the committed box-score archive (boxscore-archive/, every ATP and Challenger singles match since 2024-03),
// whole-match counts `matchStats.p?['Points:Winners' | 'Points:Unforced errors']` and the points played
// `raw['Points:Total Points Won'].total`. Surface = tournament-surfaces.json by the entry's tournament key.
//
// RULES (the maintained wue-store.json's, so the two agree)
//   · window = the 364 days ending on the build day (WUE_TODAY overrides, for tests);
//   · a side counts only with winners, unforced errors and points played all on file;
//   · winners 0 AND unforced 0 = not tracked for that match (dropped, never a zero);
//   · one event key counts once; a match with no surface on file counts under All only.
// Output: wue-52.json (published by pipeline.yml, never committed): sums, never rates, so the reader shows its n.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const DIR = path.join(__dirname, 'boxscore-archive'), OUT = path.join(__dirname, 'wue-52.json');
const WORD = { hard: 'Hard', clay: 'Clay', grass: 'Grass' };

function build(entries, surfaces, today) {
  const to = today, from = new Date(Date.parse(today + 'T00:00:00Z') - 364 * 864e5).toISOString().slice(0, 10);
  const players = {}, seen = new Set(); let matches = 0;
  for (const [ek, e] of entries) {
    if (seen.has(ek) || !e || !e.matchStats || !e.d || e.d < from || e.d > to) continue;
    seen.add(ek); let used = false;
    for (const sd of ['p1', 'p2']) {
      const s = e.matchStats[sd], key = e[sd + 'Key']; if (!s || key == null) continue;
      const w = s['Points:Winners'], ue = s['Points:Unforced errors'], tp = s.raw && s.raw['Points:Total Points Won'] && s.raw['Points:Total Points Won'].total;
      if (typeof w !== 'number' || typeof ue !== 'number' || !(tp > 0) || (w === 0 && ue === 0)) continue;
      const p = players[key] = players[key] || {};
      for (const b of ['All', WORD[surfaces[e.tk]]].filter(Boolean)) { const n = p[b] = p[b] || { w: 0, ue: 0, tp: 0, n: 0 }; n.w += w; n.ue += ue; n.tp += tp; n.n++; }
      used = true;
    }
    if (used) matches++;
  }
  return { from, to, matches, players };
}

if (require.main === module) {
  const entries = [];
  for (const f of fs.readdirSync(DIR).filter(f => f.endsWith('.json.gz')).sort()) Object.entries(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))))).forEach(x => entries.push(x));
  const surfaces = JSON.parse(fs.readFileSync(path.join(__dirname, 'tournament-surfaces.json'), 'utf8')).surfaces || {};
  const out = build(entries, surfaces, process.env.WUE_TODAY || new Date().toISOString().slice(0, 10));
  if (!Object.keys(out.players).length) { console.error('build-wue-52: no player in the window, nothing written'); process.exit(1); }
  const tmp = OUT + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(Object.assign({ generatedAt: new Date().toISOString() }, out))); fs.renameSync(tmp, OUT);
  const ps = Object.values(out.players);
  console.log(`wue-52.json: ${out.from}..${out.to}, ${out.matches} matches, ${ps.length} players, ${ps.filter(p => p.All.n >= 10).length} with 10+ matches`);
}
module.exports = { build };
