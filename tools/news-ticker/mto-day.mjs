// News ticker — the medical timeouts of the day (founder 2026-12-07: "a daily update of the medical time out of the
// day in our news"). From mto-matches.json (the MTO archive, tools/build-mto-matches.mjs; its source is private and
// never named): one item per UTC day that had a named call, every call of that day in it, in call order: who took it and the score
// in the set at the call ("Gojo, 2–5 in set 1"), nothing else.
// A call the archive could not name (the source's unnamed twin of a named call, or a call it never named) is not told:
// who called it is the news, and it is never guessed.
import { resolveName } from './withdrawals.mjs';

// "A. Davidovich Fokina" (the board card) -> "Davidovich Fokina"; a full name with no card: the last word, with its particle
const PARTICLE = /^(van|von|de|del|della|da|di|du|le|la|dos|das)$/i;
export function surname(name) {
  const w = String(name || '').trim().split(/\s+/);
  if (w.length > 1 && /\.$/.test(w[0])) return w.filter((x) => !/^[A-Z]\.?$|^[A-Z]\.[A-Z]\.?$|^[A-Z]{2}\.$/.test(x.replace(/-/g, ''))).join(' ');
  let i = w.length - 1; while (i > 1 && PARTICLE.test(w[i - 1])) i--;
  return w.slice(i).join(' ');
}
const dur = (s) => { const n = Number(s); if (!Number.isFinite(n) || n <= 0) return ''; const m = Math.floor(n / 60), r = Math.round(n % 60); return m ? `${m} min${r ? ' ' + r + ' s' : ''}` : `${r} s`; };
// games: [[p1 set games…], [p2 set games…]] -> "2–1 in set 2": the set in play at the call, from the caller's side
export function scoreFrom(games, callerIsP1) {
  const a = (games && games[0]) || [], b = (games && games[1]) || [];
  const sets = a.map((g, i) => [g, b[i]]).filter(([x, y]) => Number.isFinite(+x) && Number.isFinite(+y));
  if (!sets.length) return '';
  const [x, y] = sets[sets.length - 1];
  return `${callerIsP1 ? x + '–' + y : y + '–' + x} in set ${sets.length}`;
}

// -> items ; mto = mto-matches.json, players = player-index players, cardOf(ek) -> the board / draw-store card or null
// (the card gives the names as the site prints them, both keys and the event)
export function mtoDayItems({ mto, players = [], cardOf = () => null }) {
  const days = new Map();
  for (const c of mtoCalls({ mto, cardOf })) { const day = String(c.at).slice(0, 10); if (!days.has(day)) days.set(day, []); days.get(day).push(c); }
  return dayItems(days, players);
}
// every named call, with the names as the site prints them (shared with the injury tracker)
export function mtoCalls({ mto, cardOf = () => null }) {
  const calls = [];
  for (const [ek, rows] of Object.entries((mto && mto.matches) || {})) {
    for (const r of rows || []) {
      if (!r || !r.player || !r.calledAt) continue;
      const p1 = r.player === r.p1, opp = p1 ? r.p2 : r.p1;
      if (!p1 && r.player !== r.p2) continue;
      const card = cardOf(ek);
      // the card's own side for each archive name (same last word); no card = the archive's full names
      const side = (full) => card ? ['p1', 'p2'].find((k) => surname(card[k]).split(' ').pop().toLowerCase() === String(full).trim().split(/\s+/).pop().toLowerCase()) : null;
      const ks = side(r.player), ko = side(opp);
      calls.push({ ek, at: r.calledAt, player: ks ? surname(card[ks]) : surname(r.player), key: ks && card[ks + 'Key'] != null ? String(card[ks + 'Key']) : null, full: r.player,
        opp: ko ? surname(card[ko]) : surname(opp), score: scoreFrom(r.games, p1), dur: dur(r.durationSeconds), event: card && card.tour ? String(card.tour).replace(/^ATP\s+/i, '') : null });
    }
  }
  return calls;
}
function dayItems(days, players) {
  const out = [];
  for (const [day, calls] of days) {
    calls.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const keyed = [];
    for (const c of calls) { const k = c.key || (resolveName(c.full, players) || {}).key; if (k && !keyed.some((x) => x.key === k)) keyed.push({ key: k, name: c.player }); }
    const date = new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    // founder 2026-12-07 ("much more simple"): who took it and the score in the set at the call, nothing else
    const parts = calls.map((c) => `${c.player}${c.score ? ', ' + c.score : ''}`);
    out.push({ id: `mto-day-${day}`, type: 'status', category: 'Injuries', timestamp: calls[calls.length - 1].at, timestampKind: 'observed (last call of the day)',
      player: keyed[0] ? keyed[0].name : calls[0].player, playerId: keyed[0] ? keyed[0].key : null, players: keyed,
      text: `Medical timeouts on ${date}: ${parts.join('; ')}.`, basis: 'MTO archive (live calls)', sourceName: 'Stennisfy MTO archive', sourceUrl: 'mto-matches.json',
      language: 'en', translated: false });
  }
  return out.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}
