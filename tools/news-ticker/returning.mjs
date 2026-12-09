// News ticker — "Returning" (founder 2026-12-09: "This is perfect, build it"). A player's first match after
// RETURN_MIN_DAYS or more without a played match, at any level (career history: ATP, Challenger, ITF; a walkover or an
// unconfirmed row is not a played match), told as soon as the match is on the board, with the last injury sign we hold
// from his time away (the injury watch's signs). No sign on file = said so, never guessed.
import { surname } from './mto-day.mjs';
import { atEvent } from './week-items.mjs';
import { cleanEvent } from './injury-tracker.mjs';

export const RETURN_MIN_DAYS = 42;   // 6 weeks of the season
// The off-season is not an absence: days from OFF_SEASON (24 Nov) to 31 Dec are not counted, so a player whose last
// match was in Paris and who starts again in Brisbane is not "back after 9 weeks". Measured on Brisbane and Hong Kong
// 2026: 48 of 58 matches flagged a player without it, 6 with it (Kyrgios, Paul, Tiafoe, Fucsovics, Shang, Wu).
export const OFF_SEASON = '11-24';
export function seasonDays(a, b) {
  let n = days(a, b);
  for (let y = +String(a).slice(0, 4); y <= +String(b).slice(0, 4); y++) {
    const s = Math.max(Date.parse(`${y}-${OFF_SEASON}`), Date.parse(String(a).slice(0, 10))), e = Math.min(Date.parse(`${y + 1}-01-01`), Date.parse(String(b).slice(0, 10)));
    if (e > s) n -= Math.round((e - s) / 864e5);
  }
  return n;
}
const dmy = (d) => new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function days(a, b) { return  Math.round((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 864e5); }
// the headline names what he comes back from (founder 2026-12-09: "like coming back from a back injury"), only from a
// reason a source gave: a body part -> "from a right shoulder injury", an illness -> "from illness"; anything else
// (fatigue, personal reasons) is not called an injury and stays in the closing line only
export const BODY_PART = /^(left |right |low |lower |upper )*(knee|ankle|back|shoulder|wrist|elbow|hip|foot|neck|calf|thigh|hamstring|abdominal|adductor|groin|leg|arm|hand|finger|toe|heel|achilles|quad|quadriceps|oblique|rib|chest|forearm|lower back)$/i;
export function comebackFrom(reason) {
  const r = String(reason || '').trim().toLowerCase().replace(/\s+injury$/, '');
  if (!r) return null;
  if (BODY_PART.test(r)) return `from a ${r} injury`;
  if (/^(illness|sickness|virus|flu|covid|stomach (bug|virus|illness))$/.test(r)) return 'from illness';
  return null;
}
const played = (r) => r && r.date && !r.walkover && !r.unconfirmed;

// -> items for every board card side whose previous played match is RETURN_MIN_DAYS or more before it
// cards: the edition's board cards (upcoming or finished); history(key) -> career-history matches; signs: injurySigns()
export function returningItems({ cards, name, key, season, history, signs = [], roundOf = () => '', ek, prevTs = () => null, nowIso }) {
  const out = [];
  for (const m of cards || []) {
    if (!m || !m.date || m.walkover) continue;
    for (const s of ['p1', 'p2']) {
      const pk = m[s + 'Key']; if (pk == null) continue;
      const hist = (history(pk) || []).filter(played).filter((r) => String(r.eventKey || '') !== String(ek(m)) && String(r.date) < String(m.date).slice(0, 10));
      if (!hist.length) continue;                              // no history = no claim about an absence
      const last = hist.reduce((a, b) => (String(b.date) > String(a.date) ? b : a));
      const gap = seasonDays(last.date, m.date); if (gap < RETURN_MIN_DAYS) continue;
      const who = surname(m[s]), opp = surname(m[s === 'p1' ? 'p2' : 'p1']);
      const away = signs.filter((x) => String(x.key) === String(pk) && String(x.at).slice(0, 10) >= String(last.date) && String(x.at).slice(0, 10) <= String(m.date).slice(0, 10));
      const from = away.filter((x) => comebackFrom(x.reason)).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
      const sign = signs.filter((x) => String(x.key) === String(pk) && String(x.at).slice(0, 10) >= String(last.date) && String(x.at).slice(0, 10) <= String(m.date).slice(0, 10))
        .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
      const weeks = Math.floor(days(last.date, m.date) / 7), round = roundOf(m);
      const id = `return-${pk}-${ek(m)}`;
      out.push({ id, type: 'status', category: 'Returning', tournament: name, tournamentKey: String(key), season, eventKey: String(ek(m)),
        player: who, playerId: String(pk), opponent: opp, opponentId: m[(s === 'p1' ? 'p2' : 'p1') + 'Key'] != null ? String(m[(s === 'p1' ? 'p2' : 'p1') + 'Key']) : null,
        timestamp: prevTs(id) || nowIso, timestampKind: 'first seen on the board',
        text: `Back${from ? ' ' + comebackFrom(from.reason) : ''} after ${weeks} weeks: ${who} plays his first match since ${cleanEvent(last.tournament) ? cleanEvent(last.tournament) + ' on ' : ''}${dmy(last.date)}, against ${opp}${round ? ' in the ' + round : ''} ${atEvent(name)}. `
          + (sign ? `Last on file from his time away: ${dmy(sign.at)}${sign.event ? ', ' + sign.event : ''}, ${sign.text}.` : 'No injury on file from his time away.'),
        lastMatch: { date: last.date, tournament: last.tournament || null, level: last.level || null }, absenceDays: days(last.date, m.date), seasonDaysAway: gap,
        basis: 'career history (his last played match) and the injury watch signs', sourceName: 'Stennisfy', language: 'en', translated: false });
    }
  }
  return out;
}
