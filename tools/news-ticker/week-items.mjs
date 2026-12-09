// News ticker — the tournament week, told from our own box scores (founder 2026-12-09, after the TennisForm comparison):
//   1. CONDITIONS: one item a day per ATP edition, how the court is playing so far this week against the event's earlier
//      editions and the tour (how-it-plays.json, else event-hold.json for the hold rate only).
//   2. FACTS OF THE WEEK: short items comparing a player with the rest of THIS field ("held all 31 of his service games,
//      the only player not yet broken"): not yet broken, the service holds of the players still in, the aces leader — never against his own season average (founder: "more about players in the
//      tournament compared to them").
// Population: the edition's finished ATP main-draw singles matches with the full api-tennis box score (the report rule,
// statsCoverage >= REPORT_STATS_MIN), no retirement, no walkover. Every figure is a count we hold; nothing is estimated.
// Thresholds are ours (not ruled by the founder): CONDITIONS_MIN_MATCHES, FACTS_MIN_MATCHES and the FACT_* constants.
import { statsCoverage, REPORT_STATS_MIN } from './news-core.mjs';
import { surname } from './mto-day.mjs';

export const CONDITIONS_MIN_MATCHES = 6;   // a running read needs at least this many complete box scores
export const FACTS_MIN_MATCHES = 8;        // the field is too small for "the best in the field" below this
export const FACT_MIN_SERVICE_GAMES = 15;  // "held all N" / "saved all N" only from this much serving
export const FACT_ACES_MIN = 20;
export const FACT_ACES_RATIO = 1.4;        // the leader has 1.4 times the aces of the next player
export const VERDICT_PTS = 3;              // "holding serve has been easier / harder than in earlier years"

const raw = (ms, side, k) => { const r = ms && ms[side] && ms[side].raw && ms[side].raw[k]; return r && Number.isFinite(+r.won) && Number.isFinite(+r.total) ? { won: +r.won, total: +r.total } : null; };
const val = (ms, side, k) => { const v = ms && ms[side] && ms[side][k]; return Number.isFinite(+v) && v !== null && v !== '' ? +v : null; };
const pct = (n, d) => (d > 0 ? Math.round((100 * n) / d) : null);
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const one = (x) => (Math.round(x * 10) / 10).toFixed(1);
const dayOf = (m) => String(m.date || '').slice(0, 10);
// the event as a sentence names it: "Finals" (api-tennis "ATP Finals" stripped) -> "ATP Finals"; "at the Australian Open", "in Turin"
export const eventWord = (name) => (/^finals$/i.test(String(name).trim()) ? 'ATP Finals' : String(name).trim());
export const atEvent = (name) => { const n = eventWord(name); return /\b(Open|Finals|Cup|Masters|Championships|Games|Classic|International)\b/.test(n) ? `at the ${n}` : `in ${n}`; };

// a match enters the week when it is a finished main-draw singles match with a complete box score
export function weekMatches(cards) {
  return (cards || []).filter((m) => m && m.finalScore && m.finalScore.winner && !m.retired && !m.walkover && m.qualifying !== true
    && !/qualif/i.test(String(m.tournamentRound || '')) && m.matchStats && statsCoverage(m.matchStats) >= REPORT_STATS_MIN
    && ['p1', 'p2'].every((s) => raw(m.matchStats, s, 'Games:Service games won') && raw(m.matchStats, s, 'Service:1st serve points won') && val(m.matchStats, s, 'Service:Aces') != null));
}

// the running numbers of a set of matches (both players pooled)
export function poolOf(ms) {
  const t = { matches: ms.length, held: 0, games: 0, fsWon: 0, fsIn: 0, aces: 0, tbSets: 0, sets: 0 };
  for (const m of ms) {
    for (const s of ['p1', 'p2']) {
      const sg = raw(m.matchStats, s, 'Games:Service games won'), fs = raw(m.matchStats, s, 'Service:1st serve points won');
      t.held += sg.won; t.games += sg.total; t.fsWon += fs.won; t.fsIn += fs.total; t.aces += val(m.matchStats, s, 'Service:Aces');
    }
    for (const st of m.finalScore.sets || []) {
      const a = +st.p1, b = +st.p2; if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      t.sets++; if ((a === 7 && b === 6) || (a === 6 && b === 7)) t.tbSets++;
    }
  }
  return t;
}

// the comparison for one event: { past: {hold, fsWon, aces, tb} | null, tour: {...} | null, tourName }
export function comparisonFor(key, firstDay, howItPlays, eventHold) {
  const ev = howItPlays && howItPlays.events && howItPlays.events[key];
  const m = (sl, k) => (sl && sl.metrics && sl.metrics[k] && sl.metrics[k].value != null && sl.metrics[k].n >= 15 ? sl.metrics[k].value : null);
  const slice = (sl) => (sl ? { hold: m(sl, 'hold'), fsWon: m(sl, 'firstServeWon'), aces: m(sl, 'acesPerMatch'), tb: m(sl, 'tiebreaksPerSet') } : null);
  let past = ev ? slice(ev.past) : null;
  if (past && Object.values(past).every((x) => x == null)) past = null;
  // no how-it-plays row (a Slam, clay, grass): the event hold archive, only when it ends before this edition began
  if (!past && eventHold && eventHold.events && eventHold.events[key]) {
    const e = eventHold.events[key];
    if (e.to && String(e.to) < String(firstDay) && e.matches >= 15 && e.games > 0)
      past = { hold: e.held / e.games, fsWon: e.fsPlayed > 0 && e.fsMatches >= 15 ? e.fsWon / e.fsPlayed : null, aces: null, tb: null };
  }
  const base = ev && ev.baseline && howItPlays.baseline ? slice(howItPlays.baseline[ev.baseline]) : null;
  const tourName = ev && ev.baseline === 'indoorHard' ? 'ATP indoor hard' : ev && ev.baseline === 'outdoorHard' ? 'ATP outdoor hard' : null;
  return { past, tour: base && tourName ? base : null, tourName };
}

// "(earlier editions 84%, ATP indoor hard 80%)" the first time; after that the bare figures in the same order when both
// exist ("(72%, 73%)"), else the one we hold with its label
function vs(cmp, k, fmt, first) {
  const p = cmp.past && cmp.past[k] != null ? fmt(cmp.past[k]) : null, t = cmp.tour && cmp.tour[k] != null ? fmt(cmp.tour[k]) : null;
  if (p && t) return first ? ` (earlier editions ${p}, ${cmp.tourName} ${t})` : ` (${p}, ${t})`;
  if (p) return ` (earlier editions ${p})`;
  if (t) return ` (${cmp.tourName} ${t})`;
  return '';
}

// one sentence of figures, then a verdict only when holding serve is clearly easier or harder than the reference
export function conditionsText(name, t, cmp) {
  const P = (x) => `${Math.round(100 * x)}%`, A = (x) => one(x);
  const both = (k) => cmp.past && cmp.past[k] != null && cmp.tour && cmp.tour[k] != null;
  const firstBoth = ['hold', 'fsWon', 'aces', 'tb'].find(both);
  const f = [`service games held ${pct(t.held, t.games)}%${vs(cmp, 'hold', P, firstBoth === 'hold')}`,
    `first-serve points won ${pct(t.fsWon, t.fsIn)}%${vs(cmp, 'fsWon', P, firstBoth === 'fsWon')}`,
    `${one(t.aces / t.matches)} aces a match${vs(cmp, 'aces', A, firstBoth === 'aces')}`];
  if (t.sets) f.push(`${t.tbSets} of ${t.sets} sets to a tiebreak${vs(cmp, 'tb', P, firstBoth === 'tb')}`);
  let text = `${name} after ${t.matches} matches: ${f.join(', ')}.`;
  const ref = cmp.past && cmp.past.hold != null ? { v: cmp.past.hold, w: 'than in earlier editions' } : cmp.tour && cmp.tour.hold != null ? { v: cmp.tour.hold, w: `than on ${cmp.tourName}` } : null;
  if (ref) { const d = pct(t.held, t.games) - Math.round(100 * ref.v);   // on the printed figures
    if (d >= VERDICT_PTS) text += ` Holding serve has been easier ${ref.w}.`; else if (d <= -VERDICT_PTS) text += ` Holding serve has been harder ${ref.w}.`; }
  return text;
}

// one Conditions item per day of the edition that had a match, each over the matches up to that day
// "Indoors, 240 m above sea level." / "Outdoors, 15 m above sea level; 31°C at the hottest and wind up to 24 km/h that day
// (forecast)." — the venue from the card (court-conditions altitude, venue indoor flag), the day from our Open-Meteo files.
export function placeText(place, w) {
  if (!place || (place.indoor == null && place.altitude == null)) return '';
  const alt = Number.isFinite(+place.altitude) && place.altitude !== null ? `${Math.round(+place.altitude)} m above sea level` : null;
  if (place.indoor === true) return ` Indoors${alt ? ', ' + alt : ''}.`;
  const base = `${place.indoor === false ? 'Outdoors' : ''}${place.indoor === false && alt ? ', ' : ''}${alt || ''}`;
  const wx = w && Number.isFinite(w.hi) && Number.isFinite(w.wind) ? `; ${Math.round(w.hi)}°C at the hottest and wind up to ${Math.round(w.wind)} km/h that day (forecast)` : '';
  return base ? ` ${base.charAt(0).toUpperCase() + base.slice(1)}${wx}.` : '';
}

// the match ball and the court (founder 2026-12-09), from tools/news-ticker/event-equipment.json: printed only for the
// edition year an official source confirms (a 2020 court supplier is never told for 2026) -> " Dunlop Australian Open balls,
// GreenSet courts." / " Dunlop balls." / ''
export function equipmentText(name, season, table) {
  const n = String(name || '').toLowerCase(), ev = Object.entries((table && table.events) || {}).find(([k]) => n.includes(k.toLowerCase()));
  if (!ev) return '';
  const ok = (x) => x && String(x.year) === String(season), b = ok(ev[1].ball) ? ev[1].ball : null, c = ok(ev[1].court) ? ev[1].court : null;
  const parts = [b ? `${b.brand}${b.model ? ' ' + b.model : ''} balls` : null, c ? `${c.brand} courts` : null].filter(Boolean);
  return parts.length ? ` ${parts.join(', ')}.` : '';
}

export function conditionsItems({ key, season, name, matches, howItPlays, eventHold, place = null, weatherOf = () => null, equipment = null }) {
  const ms = weekMatches(matches).sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
  if (!ms.length) return [];
  const cmp = comparisonFor(String(key), dayOf(ms[0]), howItPlays, eventHold);
  const out = [];
  for (const day of [...new Set(ms.map(dayOf))]) {
    const upTo = ms.filter((m) => dayOf(m) <= day);
    if (upTo.length < CONDITIONS_MIN_MATCHES) continue;
    const last = upTo.filter((m) => dayOf(m) === day).map((m) => m.finishedAt).filter(Boolean).sort().pop() || `${day}T23:00:00Z`;
    out.push({ id: `conditions-${key}-${day}`, type: 'conditions', category: 'Conditions', tournament: name, tournamentKey: String(key), season,
      timestamp: last, timestampKind: 'observed (last match of the day)', text: conditionsText(eventWord(name), poolOf(upTo), cmp) + placeText(place, place && place.indoor === false ? weatherOf(day) : null) + equipmentText(name, season, equipment),
      basis: 'our box scores this week; how-it-plays.json / event-hold.json for earlier editions and the tour', sourceName: 'Stennisfy', language: 'en', translated: false });
  }
  return out;
}

// per player over the week: service games, return games, break points, aces, matches
export function playerWeek(ms) {
  const P = new Map();
  for (const m of ms) for (const s of ['p1', 'p2']) {
    const k = m[s + 'Key']; if (k == null) continue;
    const p = P.get(String(k)) || { key: String(k), name: surname(m[s]), matches: 0, held: 0, sg: 0, rw: 0, rg: 0, bpSaved: 0, bpFaced: 0, aces: 0, last: '' };
    const sg = raw(m.matchStats, s, 'Games:Service games won'), rg = raw(m.matchStats, s, 'Games:Return games won'), bp = raw(m.matchStats, s, 'Service:Break Points Saved');
    p.matches++; p.held += sg.won; p.sg += sg.total; p.aces += val(m.matchStats, s, 'Service:Aces');
    if (rg) { p.rw += rg.won; p.rg += rg.total; }
    // no break-point row = none faced (the feed omits it then), but only when he held every service game
    if (bp) { p.bpSaved += bp.won; p.bpFaced += bp.total; } else if (sg.won !== sg.total) p.bpUnknown = true;
    if (String(m.finishedAt || '') > p.last) p.last = String(m.finishedAt || '');
    P.set(String(k), p);
  }
  return [...P.values()];
}

// The holds table: every player still in the draw (no loss yet; at a round-robin Finals, every player of the field with
// 2+ matches), his service games held / played this week, best first, beside the field's rate. Posted from
// HOLDS_MAX_PLAYERS (8) left down to 2, one item a day. Skipped when one of them has a match whose box score we lack
// (a retirement, a thin box score): his count would be short, and a short count is never shown as a full one.
export const HOLDS_MAX_PLAYERS = 8;
export function holdsItem({ key, season, name, all, ms, pl, t }) {
  const done = (all || []).filter((m) => m && m.finalScore && m.finalScore.winner && m.qualifying !== true && !/qualif/i.test(String(m.tournamentRound || '')));
  const rr = /finals/i.test(String(name));
  const lost = new Set(done.map((m) => String(m[(m.finalScore.winner === 'p1' ? 'p2' : 'p1') + 'Key'])));
  // a round-robin Finals: the whole field during the groups; from the semi-finals, the players of the knockout still in
  const ko = rr ? done.filter((m) => /semi|final$/i.test(String(m.tournamentRound || '').trim()) && !/^atp finals$/i.test(String(m.tournamentRound || '').trim())) : [];
  const koIn = new Set(ko.flatMap((m) => [String(m.p1Key), String(m.p2Key)]));
  const inIt = pl.filter((p) => (rr && !ko.length ? p.matches >= 2 : (!rr || koIn.has(p.key)) && !lost.has(p.key)));
  if (inIt.length < 2 || inIt.length > HOLDS_MAX_PLAYERS) return null;
  const counted = new Set(ms.map((m) => m.id));
  if (done.some((m) => !m.walkover && !counted.has(m.id) && inIt.some((p) => [String(m.p1Key), String(m.p2Key)].includes(p.key)))) return null;
  const rows = [...inIt].sort((a, b) => b.held / b.sg - a.held / a.sg || b.sg - a.sg);
  const day = ms.map(dayOf).sort().pop();
  const at = ms.map((m) => m.finishedAt).filter(Boolean).sort().pop() || `${day}T23:00:00Z`;
  return { id: `holds-${key}-${day}`, type: 'fact', category: 'Facts of the week', tournament: name, tournamentKey: String(key), season,
    timestamp: at, timestampKind: 'observed (last match of the day)', player: rows[0].name, playerId: rows[0].key, players: rows.map((p) => ({ key: p.key, name: p.name })),
    text: `Service holds ${atEvent(name)} so far, ${rr ? 'the field' : 'the players still in'}: ${rows.map((p) => `${p.name} ${p.held}/${p.sg}`).join(', ')} (the field ${pct(t.held, t.games)}%).`,
    basis: 'our box scores this week', sourceName: 'Stennisfy', language: 'en', translated: false };
}

// the facts: each a comparison with the rest of this field
export function factItems({ key, season, name, matches }) {
  const ms = weekMatches(matches);
  if (ms.length < FACTS_MIN_MATCHES) return [];
  const pl = playerWeek(ms), t = poolOf(ms);
  const at = ms.map((m) => m.finishedAt).filter(Boolean).sort().pop() || `${ms.map(dayOf).sort().pop()}T23:00:00Z`;
  const item = (kind, p, text) => ({ id: `fact-${key}-${season}-${kind}-${p.key}`, type: 'fact', category: 'Facts of the week', tournament: name, tournamentKey: String(key), season,
    timestamp: p.last || at, timestampKind: 'observed (his last match)', player: p.name, playerId: p.key, players: [{ key: p.key, name: p.name }],
    text, basis: 'our box scores this week, compared with the field', sourceName: 'Stennisfy', language: 'en', translated: false });
  const out = [], fieldHold = pct(t.held, t.games);
  // 1. not yet broken
  // only a player still in the draw: one who lost without being broken is no longer "not yet broken" (replay 9 Dec: Paul,
  // out in Brisbane, read "one of four players not yet broken" for three more days)
  const out0 = new Set((matches || []).filter((m) => m && m.finalScore && m.finalScore.winner && !m.walkover).map((m) => String(m[(m.finalScore.winner === 'p1' ? 'p2' : 'p1') + 'Key'])));
  const unbroken = pl.filter((p) => p.sg >= FACT_MIN_SERVICE_GAMES && p.held === p.sg && !out0.has(p.key));
  for (const p of unbroken) {
    const others = unbroken.length - 1;
    const who = others === 0 ? "the only player in the field not yet broken" : `one of ${NUM[unbroken.length] || unbroken.length} players not yet broken`;
    out.push(item('unbroken', p, `${p.name} has held all ${p.sg} of his service games ${atEvent(name)}, ${who} (the field holds ${fieldHold}%).`));
  }
  // 2. the service holds of the players still in (founder 2026-12-09: "more about holding … as TennisForm does")
  const h = holdsItem({ key, season, name, all: matches, ms, pl, t });
  if (h) out.push(h);
  // 3. the aces leader, clearly
  const ac = [...pl].sort((a, b) => b.aces - a.aces);
  if (ac.length >= 2 && ac[0].aces >= FACT_ACES_MIN && ac[0].aces >= FACT_ACES_RATIO * ac[1].aces)
    out.push(item('aces', ac[0], `${ac[0].name} leads the field ${atEvent(name)} with ${ac[0].aces} aces in ${ac[0].matches} matches; next is ${ac[1].name} with ${ac[1].aces}.`));
  return out;
}
