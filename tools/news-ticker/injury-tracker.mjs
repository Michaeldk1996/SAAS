// News ticker — the injury tracker (founder 2026-12-09, after the TennisForm comparison: follow a player's physical
// story over weeks, not one item at a time). Per player, every sign we already hold, in time order:
//   · a medical timeout (mto-matches.json, the call and the score in the set; the body part is never guessed),
//   · a withdrawal (the draw sheet / @EntryLists items, with the reason when a source gave one),
//   · a walkover given and a retirement (api-tennis fixture status),
//   · an injury quote (the quote job's "Injuries" tag, with its topic label).
// Signs no more than INJURY_GAP_DAYS apart are one story; a story of INJURY_MIN_SIGNS or more is one News item
// ("Injury watch"), revised as new signs arrive and dated by the latest one, so it rises to the top again.
// Nothing is added: every line is an item or a call already on file. Thresholds are ours, not ruled.
import { mtoCalls, surname } from './mto-day.mjs';
import { resolveName } from './withdrawals.mjs';

export const QUOTE_WEEK_DAYS = 7;
export const INJURY_GAP_DAYS = 45;    // two signs further apart than this are two stories
export const INJURY_MIN_SIGNS = 2;    // one sign is already its own News item

const day = (iso) => String(iso || '').slice(0, 10);
const dmy = (iso) => new Date(day(iso) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const daysBetween = (a, b) => Math.abs(Date.parse(day(a)) - Date.parse(day(b))) / 864e5;
// "Finals - Turin" -> "Turin", "Davis Cup - World Group" -> "Davis Cup", the tour-wide file ("Tour") -> no event
export const cleanEvent = (t) => { const n = String(t || '').replace(/^ATP\s+/i, '').trim(); if (/^(tour|atp tour)$/i.test(n)) return ''; const m = /^(.+?)\s+-\s+(.+)$/.exec(n); return m ? (/^finals$/i.test(m[1]) ? m[2] : m[1]) : n; };
// an injury quote counts only when its label is about HIS body: a body word, and no other player, rival or fellow
export const BODY = /\b(injur|knee|ankle|hamstring|wrist|back|shoulder|thigh|calf|hip|elbow|abdominal|adductor|groin|foot|leg|arm|neck|surgery|pain|illness|sick|cramp|physio|treatment|recover|fitness|body|blister|strain|tear|muscle|tendon)/i;
export const OTHER = /\b(rival|fellow|another|other player|opponent's|his friend|teammate)\b|\b[A-Z][a-z]+'s\b/;

// the signs, from the built ticker items and the MTO archive
export function injurySigns({ items = [], mto = null, cardOf = () => null, players = [] }) {
  const out = [];
  for (const x of items) {
    if (!x || x.playerId == null) continue;
    const key = String(x.playerId), name = x.player;
    if (x.type === 'status' && /^wd-d-/.test(String(x.id))) {
      // a doubles note: a sign for each of the two, the reason "for one of the two" (never used as HIS injury)
      for (const [k, n, partner] of [[x.playerId, x.player, x.partner], [x.partnerId, x.partner, x.player]]) {
        if (k == null) continue;
        out.push({ key: String(k), name: n, at: x.timestamp, kind: 'doubles', event: cleanEvent(x.city || x.tournament),
          text: `${x.kind === 'retired-or-wo' ? 'retired or gave a walkover in the doubles' : 'withdrew from the doubles'} with ${partner}${x.reason ? ` (${x.reason}, for one of the two)` : ''}`, ref: `${x.id}-${k}` });
      }
      continue;
    }
    if (x.type === 'status' && /^wd-/.test(String(x.id))) {
      out.push({ key, name, at: x.timestamp, kind: 'withdrawal', reason: x.reason ? String(x.reason).toLowerCase() : null, event: cleanEvent(x.city || x.tournament), text: `withdrew${x.reason ? ` (${String(x.reason).toLowerCase()}${x.reasonBasis === 'reported in the press' ? ', reported' : ''})` : ' (no reason given)'}`, ref: x.id });
    } else if (x.type === 'status' && /^status-wo-/.test(String(x.id))) {
      out.push({ key, name, at: x.timestamp, kind: 'walkover', reason: x.reason ? String(x.reason).toLowerCase() : null, event: cleanEvent(x.tournament), text: `gave a walkover${x.reason ? ` (${String(x.reason).toLowerCase()})` : ''}`, ref: x.id });
    } else if (x.type === 'status' && /^status-ret-/.test(String(x.id))) {
      const sc = /\bat ([0-9–\- ,()]+?)\s+in the/.exec(String(x.text));
      out.push({ key, name, at: x.timestamp, kind: 'retirement', event: cleanEvent(x.tournament), text: `retired against ${x.opponent ? String(x.opponent).split(' ').pop() : 'his opponent'}${sc ? ' at ' + sc[1].trim() : ''}`, ref: x.id });
    } else if (x.type === 'instagram' && x.topic === 'injury') {
      // his own Instagram post about an injury (founder 2026-12-09): the first sentence of it, in English
      const first = String(x.text || '').split(/(?<=[.!?])\s/)[0].slice(0, 140).replace(/[.!?]+$/, '');
      out.push({ key, name, at: x.timestamp, kind: 'instagram', event: null, text: `wrote on Instagram: "${first}"`, ref: x.id });
    } else if (x.type === 'quote' && /injur/i.test(String(x.category)) && x.topic && BODY.test(x.topic) && !OTHER.test(x.topic)) {
      out.push({ key, name, at: x.timestamp, kind: 'quote', event: cleanEvent(x.tournament), topic: String(x.topic).replace(/^On /, 'on '), ref: x.id });
    }
  }
  // his timeouts in ONE match are one sign (review 9 Dec: Ruud's two against Shevchenko read as two signs)
  const byMatch = new Map();
  for (const c of mtoCalls({ mto, cardOf })) {
    const key = c.key || (resolveName(c.full, players) || {}).key; if (!key) continue;
    const k = String(key) + '|' + c.ek; if (!byMatch.has(k)) byMatch.set(k, { key: String(key), c, calls: [] }); byMatch.get(k).calls.push(c);
  }
  for (const { key, c, calls } of byMatch.values()) {
    calls.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const at = calls.map((x) => x.score).filter(Boolean);
    out.push({ key, name: c.player, at: calls[0].at, kind: 'mto', event: c.event,
      text: calls.length === 1 ? `medical timeout${c.score ? ' at ' + c.score : ''}${c.opp ? ' against ' + c.opp : ''}`
        : `${calls.length === 2 ? 'two' : calls.length} medical timeouts${c.opp ? ' against ' + c.opp : ''}${at.length ? ' (' + at.join(', ') + ')' : ''}`, ref: calls.map((x) => `mto-${x.ek}-${x.at}`).join('+') });
  }
  // several injury quotes of one player on one day are one sign ("spoke about it in 3 quotes, first on …")
  // …and so are his injury quotes of the next QUOTE_WEEK_DAYS days (review 9 Dec: Shapovalov's one Davis Cup withdrawal,
  // talked about on 12, 13 and 17 Nov, read as three signs): "spoke about it on 3 days (12–17 Nov), first about …"
  const q = [];
  for (const s of out.filter((x) => x.kind === 'quote').sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    const g = q.find((l) => l[0].key === s.key && Date.parse(s.at) - Date.parse(l[0].at) <= QUOTE_WEEK_DAYS * 864e5);
    if (g) g.push(s); else q.push([s]);
  }
  const span = (l) => { const a = dmy(l[0].at), b = dmy(l[l.length - 1].at); return a === b ? a : a.split(' ')[1] === b.split(' ')[1] ? `${a.split(' ')[0]}–${b}` : `${a} – ${b}`; };
  const quoteSigns = q.map((l) => { const days = new Set(l.map((x) => day(x.at))).size, first = l[0].topic.replace(/^on /, 'about ');
    return { ...l[0], text: l.length === 1 ? `spoke ${first}` : days === 1 ? `${l.length} quotes, first ${first}` : `spoke about it on ${days} days (${span(l)}), first ${first}`, ref: l.map((x) => x.ref).join('+') }; });
  const rest = out.filter((x) => x.kind !== 'quote').concat(quoteSigns);
  // a walkover the draw sheet also lists as a withdrawal is one sign: the withdrawal (it carries the reason)
  return rest.filter((s) => !(s.kind === 'walkover' && rest.some((w) => w.kind === 'withdrawal' && w.key === s.key && daysBetween(w.at, s.at) <= 2)))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)) || a.ref.localeCompare(b.ref));
}

// -> items: one per player story of INJURY_MIN_SIGNS or more
export function injuryItems(signs) {
  const by = new Map();
  for (const s of signs) { if (!by.has(s.key)) by.set(s.key, []); by.get(s.key).push(s); }
  const out = [];
  for (const [key, list] of by) {
    let story = [];
    const flush = () => {
      if (story.length >= INJURY_MIN_SIGNS) {
        const first = story[0], last = story[story.length - 1], name = /^[A-Z][a-z]?\.|^[A-Z]{1,2}\s/.test(String(last.name)) ? surname(last.name) : String(last.name);   // "A. Davidovich Fokina" -> "Davidovich Fokina"; a surname stays whole
        const weeks = Math.max(1, Math.round(daysBetween(first.at, last.at) / 7));
        const lines = story.map((s) => `${dmy(s.at)}${s.event ? ', ' + s.event : ''}: ${s.text}.`);
        out.push({ id: `injury-${key}-${day(first.at)}`, type: 'status', category: 'Injuries', player: name, playerId: key, players: [{ key, name }],
          timestamp: last.at, timestampKind: 'observed (latest sign)', signs: story.map((s) => s.ref),
          head: `Injury watch, ${name}: ${story.length} signs in ${weeks === 1 ? 'a week' : weeks + ' weeks'}`, lines,
          text: `Injury watch, ${name}: ${story.length} signs in ${weeks === 1 ? 'a week' : weeks + ' weeks'}. ${lines.join(' ')}`,
          basis: 'our own items: MTO archive, withdrawals, fixture status, injury quotes', sourceName: 'Stennisfy', language: 'en', translated: false });
      }
      story = [];
    };
    for (const s of list) { if (story.length && daysBetween(story[story.length - 1].at, s.at) > INJURY_GAP_DAYS) flush(); story.push(s); }
    flush();
  }
  return out.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}
