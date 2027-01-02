// =================================================================
// TENNIS ABSTRACT ELO FETCHER
// -----------------------------------------------------------------
// Downloads the ATP Elo ratings report from tennisabstract.com (which
// refreshes weekly, on Mondays), parses the rating table, and writes a
// local elo-ratings.json keyed by name so the dashboard can show each
// player's live Elo WITHOUT hitting tennisabstract at runtime (per the
// project rule: download + parse + cache locally, never query live).
//
// Run this once a week (Monday) to refresh. Output is atomic (temp+rename).
// =================================================================
const fs = require('fs');
const path = require('path');

const provider = require('./tools/ta-weekly.cjs');
const OUT = path.join(__dirname, 'elo-ratings.json');

// Shared with the dashboard's lookup — keep the two in sync.
// Normalizes to lowercase ascii, initials/hyphens/apostrophes flattened to spaces.
function eloNorm(name) {
  return String(name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')   // deaccent
    .toLowerCase()
    .replace(/&nbsp;/g, ' ')
    .replace(/['’]/g, '')                                 // drop apostrophes (O'Connell)
    .replace(/[.\-]/g, ' ')                                   // initials / hyphens -> space
    .replace(/\s+/g, ' ').trim();
}
// Key on LAST surname token + first initial — robust to two-word first names
// ("Soon Woo Kwon"), compound first initials ("J-L. Struff") and compound
// surnames ("Davidovich Fokina" -> fokina|a on both sides).
function eloKey(name) {
  const p = eloNorm(name).split(' ').filter(Boolean);
  if (p.length < 2) return null;
  return p[p.length - 1] + '|' + p[0][0];
}
function lastToken(name) {
  const p = eloNorm(name).split(' ').filter(Boolean);
  return p.length < 2 ? null : p[p.length - 1];
}

// Founder 2026-10-30 (Rune v Vacherot): a player Tennis Abstract has dropped from its report (it drops a player with
// no match in 12 months, so a returning player is missing until the next report lists him) keeps his LAST full
// record here, under `lastKnown`, with the date of the report it came from — the Matches card's Elo rows read it,
// labelled stale with that date. Nothing else reads it. Rules: a key the new report holds (or holds twice) leaves
// lastKnown at once, so a current rating always wins; a key the previous report held twice is never carried (we
// cannot say whose it was); an entry from a report more than LAST_KNOWN_MAX_DAYS old is dropped.
const LAST_KNOWN_MAX_DAYS = 730;
function carryLastKnown(prev, out, nowMs) {
  const keep = {};
  const add = (k, v) => { keep[k] = v; };
  const prevLk = (prev && prev.lastKnown) || {};
  for (const k of Object.keys(prevLk)) add(k, prevLk[k]);
  const prevAmb = new Set((prev && prev.ambiguous) || []);
  const prevElo = (prev && prev.elo) || {};
  for (const k of Object.keys(prevElo)) {
    if (prevAmb.has(k)) continue;
    add(k, Object.assign({}, prevElo[k], {
      name: (prev.names && prev.names[k]) || null,
      report: prev.taLastUpdate || null,                          // TA's printed "Last update"
      fetched: prev.generatedAt ? String(prev.generatedAt).slice(0, 10) : null,   // the day we read it
    }));
  }
  const curAmb = new Set(out.ambiguous || []);
  const res = {};
  for (const k of Object.keys(keep).sort()) {
    if ((out.elo && out.elo[k]) || curAmb.has(k)) continue;      // back in the report → the current rating wins
    const d = Date.parse(keep[k].report || keep[k].fetched || '');
    if (!Number.isFinite(d) || (nowMs - d) / 864e5 > LAST_KNOWN_MAX_DAYS) continue;
    res[k] = keep[k];
  }
  return res;
}

async function main() {
  const {date:taLastUpdate, rows:records} = await provider.report();
  const ratings = {};                 // "lastToken|firstInitial" -> overall elo (back-compat)
  const elo = {};                     // "lastToken|firstInitial" -> {all,hard,clay,grass}: {rating,rank}
  const tokCount = {};                // lastToken -> count (for unique fallback)
  const keyCount = {};                // TEN-263: "lastToken|firstInitial" -> players sharing it
  const recordsByKey = new Map();
  const taIds = {};                   // Stable player.cgi IDs from the same row as each Elo.
  const names = {};                   // TEN-263: key -> the report's full name (who the key is)
  const tokElo = {};                  // lastToken -> overall elo (last seen)
  const tokSurface = {};              // lastToken -> surface record (last seen)
  let rows = 0;
  const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? Math.round(n) : null; };
  for (const m of records) {
    const name = m[2].replace(/&nbsp;/g, ' ').trim();
    const overall = parseFloat(m[4]);
    if (!Number.isFinite(overall)) continue;
    rows++;
    const rank = rows;                 // overall Elo rank = position in the sorted report
    // Peak Elo is the OVERALL peak — the page carries no per-surface peak, so
    // this belongs beside the record, not inside `all`/`hard`/`clay`/`grass`.
    // Putting it in `all` would invite a reader to pair it with a surface rating
    // by symmetry, and that comparison is not defined.
    //
    // `peakMonth` is stored VERBATIM as the page prints it ("2026-05"). It is a
    // month, not a date: widening it to a day would invent precision the source
    // never published. A row with no peak gets `peak: null` — a dash, never 0
    // and never carried forward from a previous week's scrape.
    const peakRating = m[11] ? num(m[11]) : null;
    const rec = {
      all:   { rating: Math.round(overall), rank },
      hard:  { rating: num(m[6]), rank: num(m[5]) },
      clay:  { rating: num(m[8]), rank: num(m[7]) },
      grass: { rating: num(m[10]), rank: num(m[9]) },
      peak:  peakRating == null ? null : { rating: peakRating, month: m[12] || null },
    };
    const k = eloKey(name);
    if (k) {
      if (!recordsByKey.has(k)) recordsByKey.set(k,[]);
      recordsByKey.get(k).push({taId:m[1],name,ratings:rec});
    }
    if (k) { taIds[k] = m[1]; ratings[k] = Math.round(overall); elo[k] = rec; names[k] = name; keyCount[k] = (keyCount[k] || 0) + 1; }
    const t = lastToken(name);
    if (t) { tokCount[t] = (tokCount[t] || 0) + 1; tokElo[t] = Math.round(overall); tokSurface[t] = rec; }
  }
  // last-token-only fallbacks, ONLY for tokens unique in the report (avoids Cerundolo x2 collisions)
  const bySurname = {}, bySurnameElo = {};
  for (const t in tokCount) if (tokCount[t] === 1) { bySurname[t] = tokElo[t]; bySurnameElo[t] = tokSurface[t]; }

  // TEN-263 (founder 2026-09-24): TA's own printed "Last update: YYYY-MM-DD". elo-history.json stores it
  // beside our asOf (the fetch day) and uses it to tell a new report from an unchanged one. Absent = null.
  console.log(`  Tennis Abstract "Last update": ${taLastUpdate || 'not printed'}.`);
  const withPeak = Object.values(elo).filter(r => r.peak).length;
  console.log(`Parsed ${rows} Elo rows -> ${Object.keys(ratings).length} keyed (overall + surface), ${Object.keys(bySurname).length} unique-token fallbacks.`);
  // Stated every run with its denominator, because a peak column that silently
  // thins is exactly the failure a single blended number would hide.
  console.log(`  peak Elo present on ${withPeak}/${Object.keys(elo).length} keyed players.`);

  const out = {
    generatedAt: new Date().toISOString(),
    source: provider.first,
    taLastUpdate,
    refresh: 'weekly (Mondays), retried daily until the report moves',
    count: rows,
    ratings,       // back-compat: "lastToken|firstInitial" -> overall Elo (integer)
    bySurname,     // back-compat: unique last-token -> overall Elo
    // TEN-243 (founder 2026-09-21): `peak` is {rating, month} or null, and it is
    // the OVERALL peak — the source publishes no per-surface peak.
    //
    // NO vs-peak IS STORED. The delta is current minus peak, and "current" is
    // the open question: the Ratings board's Elo column follows the surface
    // pill, so a stored delta would have to pick a surface and bake that choice
    // into the store. The two source numbers live here; whoever renders it
    // decides which current it subtracts from, and says so on screen.
    elo,           // "lastToken|firstInitial" -> {all,hard,clay,grass,peak}
    // TEN-263 (2026-09-24): keys two report players share (e.g. Darwin / Dali Blanch = blanch|d).
    // ratings/elo keep only the last one, so a reader must NOT attribute these keys to anyone.
    ambiguous: Object.keys(keyCount).filter(k => keyCount[k] > 1).sort(),
    // TEN-263 (2026-09-24): the report's full name per key, so a join by name can check WHO it is.
    names,
    taIds,
    collisions: Object.fromEntries([...recordsByKey].filter(([,group])=>group.length>1)),
    bySurnameElo,  // fallback: unique last-token -> {all,hard,clay,grass,peak}
  };
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { prev = null; }
  if (prev && (taLastUpdate < prev.taLastUpdate || rows < 0.8*prev.count)) throw Error('Weekly report regressed');
  out.lastKnown = carryLastKnown(prev, out, Date.now());
  console.log(`  lastKnown: ${Object.keys(out.lastKnown).length} players dropped from the report keep their last record.`);
  const tmp = OUT + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2));
  fs.renameSync(tmp, OUT);
  console.log(`Wrote elo-ratings.json (${rows} players).`);
}

if (require.main === module) main();
module.exports = { eloKey, eloNorm, carryLastKnown, LAST_KNOWN_MAX_DAYS };
