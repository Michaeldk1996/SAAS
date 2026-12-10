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
// a long time off the TOUR (founder 2026-12-09): no ATP main-draw match for about 9 months when he kept playing lower
// down (Challenger, ITF, qualifying), about 6 months when he played very little (LITTLE_MATCHES or fewer) or not at all
// (calendar days, off-season included)
export const TOUR_GAP_DAYS = 183;            // played very little meanwhile
export const TOUR_GAP_DAYS_PLAYING = 274;    // kept playing lower down
export const LITTLE_MATCHES = 5;
export const tourGapFor = (lowerMatches) => (lowerMatches <= LITTLE_MATCHES ? TOUR_GAP_DAYS : TOUR_GAP_DAYS_PLAYING);
// "9 weeks" up to 25 weeks, then "7 months"
export const span = (d) => (d < 182 ? `${Math.floor(d / 7)} weeks` : `${Math.floor(d / 30.44)} months`);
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
      const newest = (rows) => rows.reduce((x, y) => (String(y.date) > String(x.date) ? y : x));
      const last = newest(hist), gap = seasonDays(last.date, m.date);
      // his last TOUR match (an ATP main-draw match; qualifying, Challenger and ITF are not the tour) — founder
      // 2026-12-09: "a very long time he didn't play an ATP match, like more than 6 months … just mention it"
      const tourRows = hist.filter((r) => r.level === 'atp' && !/qualif/i.test(String(r.round || '')));
      const lastTour = tourRows.length ? newest(tourRows) : null, tourDays = lastTour ? days(lastTour.date, m.date) : null;
      const lowerN = lastTour ? hist.filter((r) => String(r.date) > String(lastTour.date)).length : 0;
      const longOffTour = lastTour && tourDays >= tourGapFor(lowerN);
      const offTour = longOffTour && String(lastTour.date) < String(last.date);   // he played lower down meanwhile
      if (gap < RETURN_MIN_DAYS && !offTour) continue;
      const who = surname(m[s]), opp = surname(m[s === 'p1' ? 'p2' : 'p1']), round = roundOf(m);
      const yr = (d) => (String(d).slice(0, 4) !== String(m.date).slice(0, 4) ? ' ' + String(d).slice(0, 4) : '');
      const since = (r) => `${cleanEvent(r.tournament) ? cleanEvent(r.tournament) + ' on ' : ''}${dmy(r.date)}${yr(r.date)}`;
      const vs = `against ${opp}${round ? ' in the ' + round : ''} ${atEvent(name)}`;
      const base = { type: 'status', category: 'Returning', tournament: name, tournamentKey: String(key), season, eventKey: String(ek(m)),
        player: who, playerId: String(pk), opponent: opp, opponentId: m[(s === 'p1' ? 'p2' : 'p1') + 'Key'] != null ? String(m[(s === 'p1' ? 'p2' : 'p1') + 'Key']) : null,
        timestampKind: 'first seen on the board', sourceName: 'Stennisfy', language: 'en', translated: false };
      if (gap >= RETURN_MIN_DAYS) {
        const away = signs.filter((x) => String(x.key) === String(pk) && String(x.at).slice(0, 10) >= String(last.date) && String(x.at).slice(0, 10) <= String(m.date).slice(0, 10));
        const from = away.filter((x) => comebackFrom(x.reason)).sort((a2, b2) => String(b2.at).localeCompare(String(a2.at)))[0];
        const sign = [...away].sort((a2, b2) => String(b2.at).localeCompare(String(a2.at)))[0];
        const tourToo = longOffTour && lastTour !== last ? ` It is also his first tour-level match since ${since(lastTour)}.` : '';
        const id = `return-${pk}-${ek(m)}`;
        out.push({ ...base, id, timestamp: prevTs(id) || nowIso,
          text: `Back${from ? ' ' + comebackFrom(from.reason) : ''} after ${span(days(last.date, m.date))}: ${who} plays his first match since ${since(last)}, ${vs}.${tourToo}`
            // founder 2026-12-10: say nothing when we hold no sign; "no injury on file" reads as "no injury", which we cannot know
            + (sign ? ` Last on file from his time away: ${dmy(sign.at)}${sign.event ? ', ' + sign.event : ''}, ${sign.text}.` : ''),
          lastMatch: { date: last.date, tournament: last.tournament || null, level: last.level || null }, absenceDays: days(last.date, m.date), seasonDaysAway: gap,
          basis: 'career history (his last played match) and the injury watch signs' });
      } else {
        // he kept playing, but not on the tour: told with what he played meanwhile (career history, Challenger / ITF /
        // qualifying), never as an injury
        const lower = hist.filter((r) => String(r.date) > String(lastTour.date));
        const w = lower.filter((r) => r.won === true).length, l = lower.filter((r) => r.won === false).length;
        const id = `tourback-${pk}-${ek(m)}`;
        out.push({ ...base, id, timestamp: prevTs(id) || nowIso,
          text: `Back on the ATP Tour after ${span(tourDays)}: ${who} plays his first tour-level match since ${since(lastTour)}, ${vs}. Since then he has played ${lower.length} ${lower.length === 1 ? 'match' : 'matches'} at Challenger, ITF or qualifying level (${w}–${l}).`,
          lastTourMatch: { date: lastTour.date, tournament: lastTour.tournament || null }, tourAbsenceDays: tourDays, lowerSince: { matches: lower.length, won: w, lost: l },
          basis: 'career history (his last tour-level match and his matches since)' });
      }
    }
  }
  return out;
}
