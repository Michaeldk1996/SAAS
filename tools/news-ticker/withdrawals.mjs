// News ticker — tournament withdrawals (founder 2026-12-07: "we need fast info about the withdrawals").
// Two sources, both measured 7 Dec 2026:
//   1. The official ATP draw sheet's "Withdrawals" block (draws.json / draws-archive.json, tools/draws): every player who
//      withdrew after the entry deadline, WITH the reason ("A. Bublik (knee)", "H. Rune (Muscle spasm)"). Official.
//   2. @EntryLists on X (news-quotes/entrylists.json, tools/news-ticker/entry-lists-x.mjs): fast, unofficial, no reason:
//      "Basel update:\nOUT: Bublik\nIN: Lucky Loser" / "IN: Kovacevic (LL, will play against Shelton)".
// One item per player per event. The reason only ever comes from a source that gives it; none = "No reason given."
// Dropping off an entry list is NOT a withdrawal (founder 2026-12-07) and is never read here.

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const slug = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// "Basel update:\nOUT: Tsitsipas, Davidovich Fokina\nIN: Vallejo (LL, will play against Tien), Lucky Loser"
// -> { event, out: ['Tsitsipas', 'Davidovich Fokina'], in: [{ name, ll, vs }] } ; anything else -> null
export function parseEntryListsPost(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const m = /^(.+?) update:$/i.exec(lines[0] || '');
  if (!m) return null;
  const field = (k) => { const l = lines.find((x) => x.toUpperCase().startsWith(k + ':')); return l ? l.slice(k.length + 1).trim() : ''; };
  // split on commas outside brackets
  const items = (s) => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };
  const out = items(field('OUT'));
  const inn = items(field('IN')).filter((x) => !/^lucky loser$/i.test(x)).map((x) => {
    const p = /^(.+?)\s*\((.*)\)$/.exec(x);
    const name = (p ? p[1] : x).trim(), note = p ? p[2] : '';
    const vs = /will play against ([^),]+?)(?:\)|$)/.exec(note + ')');
    return { name, ll: /\bLL\b/.test(note), se: /\bSE\b/.test(note), vs: vs ? vs[1].trim() : null };
  });
  if (!out.length && !inn.length) return null;
  return { event: m[1].trim(), out, in: inn };
}

// "A. Bublik (knee)" -> { name: 'A. Bublik', reason: 'knee' } ; "Tsitsipas" -> { name, reason: null }
export function parseSheetWithdrawal(s) {
  const p = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(String(s || '').trim());
  if (!p) return { name: String(s || '').trim(), reason: null };
  const r = p[2].trim();
  return { name: p[1].trim(), reason: /^(n\/?a|-|none|\?)$/i.test(r) ? null : r.toLowerCase() };
}

// "2026 Swiss Indoors" -> "Swiss Indoors" ; the event as the sheet names it, never its venue ("Nanterre")
export const sheetEventName = (t) => String((t && (t.article || t.city)) || '').replace(/^\d{4}\s+/, '').trim();
// a sheet event and an @EntryLists event are one event when either name holds the other's city / name words
function sameEvent(sheet, name) {
  const n = fold(name), a = fold(sheetEventName(sheet)), c = fold(sheet && sheet.city);
  return !!n && (n === c || n === a || a.includes(n) || (n.includes(c) && c.length > 3) || (n === 'paris' && /paris/.test(a)));
}

const words = (s) => fold(s).replace(/[.']/g, ' ').split(/[\s-]+/).filter(Boolean);
// "JM Cerundolo" / "A. Bublik" / "Davidovich Fokina" / "Wu Yibing" -> the one ranked player it names, by the surname's
// words (api-tennis sometimes scrambles the order: "Manuel Cerundolo Juan"), the initials when given, and — between
// namesakes — the one ranked in the top RANK_TIE (a tour withdrawal is a tour player); anything else stays unresolved.
export const RANK_TIE = 200;
export function resolveName(raw, players) {
  const t = String(raw || '').trim().split(/\s+/), ini = [];
  while (t.length > 1 && /^[A-Z]{1,3}\.?$|^[A-Z]\.[A-Z]\.?$/.test(t[0].replace(/-/g, ''))) ini.push(...t.shift().replace(/[.-]/g, '').toLowerCase());
  const sur = words(t.join(' '));
  if (!sur.length) return null;
  const same = players.filter((p) => { const w = words(p.name); return sur.every((x) => w.includes(x)); });
  let c = same.filter((p) => { const w = words(p.name); return !ini.length || ini.every((i) => w.some((x) => !sur.includes(x) && x[0] === i)); });
  if (c.length > 1) c = c.filter((p) => Number(p.rank) > 0 && Number(p.rank) <= RANK_TIE);
  if (c.length !== 1) return null;
  // the text names him by surname, as every report does; the page prints the profile spelling of the key beside it
  // (brothers keep the initials their source gave: "F. Cerundolo", "JM Cerundolo")
  const brothers = same.filter((p) => Number(p.rank) > 0 && Number(p.rank) <= RANK_TIE).length > 1;
  return { key: String(c[0].key), name: (brothers && ini.length ? String(raw).trim() : t.join(' ')) };
}

// -> items (type 'status', category 'Withdrawals') ; existing: Map(id -> stored item), so a first sighting keeps its time
export function withdrawalItems({ sheets = [], posts = [], players = [], season, existing = new Map(), reasons = [] }) {
  const ps = players.filter((p) => p && p.key && p.name);
  const surname = (raw) => String(raw || '').trim().split(/\s+/).filter((w, i, a) => !(i < a.length - 1 && /^[A-Z]{1,3}\.?$|^[A-Z]\.[A-Z]\.?$/.test(w.replace(/-/g, '')))).join(' ');
  const who = (raw) => resolveName(raw, ps) || { key: null, name: surname(raw) };
  const by = new Map();   // event slug + player -> record
  const rec = (event, raw) => {
    const p = who(raw), id = `wd-${season}-${slug(event)}-${p.key || slug(raw)}`;
    if (!by.has(id)) by.set(id, { id, event, city: null, player: p.name, playerId: p.key, reason: null, firstAt: null, sheet: false, post: null, replacement: null });
    return by.get(id);
  };
  const seen = (r, at) => { if (at && (!r.firstAt || at < r.firstAt)) r.firstAt = at; };
  for (const t of sheets) {
    const ev = sheetEventName(t), at = t.contentChangedAt || null;
    for (const s of ((t.main && t.main.withdrawals) || [])) {
      const w = parseSheetWithdrawal(s), r = rec(ev, w.name);
      r.city = r.city || t.city || null;
      r.sheet = true; if (w.reason) r.reason = w.reason; seen(r, at);
    }
  }
  for (const x of posts) {
    const p = parseEntryListsPost(x.text);
    if (!p || String(x.at || '').slice(0, 4) !== String(season)) continue;
    const sheet = sheets.find((t) => sameEvent(t, p.event)), ev = sheet ? sheetEventName(sheet) : p.event;
    const named = p.in.filter((i) => i.name);
    p.out.forEach((o) => {
      const r = rec(ev, o); seen(r, x.at); r.city = p.event;   // the post names the event by its city ("Paris", not the sheet's venue "Nanterre")
      r.post = r.post || `https://x.com/EntryLists/status/${x.id}`;
      // a replacement is told only when the post pairs exactly one player out with exactly one named player in
      if (p.out.length === 1 && named.length === 1 && !r.replacement) r.replacement = { ...who(named[0].name), ll: named[0].ll, se: named[0].se };
    });
  }
  const out = [];
  // the press reason fills the gap only where the draw sheet gives none (the sheet's own word is official and wins)
  const stub = [...by.values()].map((r) => ({ id: r.id, playerId: r.playerId, tournament: r.event, city: r.city, timestamp: (existing.get(r.id) || {}).timestamp || r.firstAt }));
  for (const r of by.values()) if (!r.reason && r.playerId) { const st = stub.find((x) => x.id === r.id); const pr = st.timestamp && pressReasonFor(st, reasons, stub); if (pr) r.press = pr; }
  for (const r of by.values()) {
    const old = existing.get(r.id);
    const at = (old && old.timestamp && (!r.firstAt || old.timestamp < r.firstAt)) ? old.timestamp : r.firstAt;
    const repl = r.replacement ? ` ${r.replacement.name} takes his place${r.replacement.ll ? ' as a lucky loser' : r.replacement.se ? ' as a special exempt' : ''}.` : '';
    out.push({ id: r.id, type: 'status', playerId: r.playerId, player: r.player, tournament: r.event, city: r.city, timestamp: at, timestampKind: 'observed (first sighting)',
      category: 'Withdrawals', text: `${r.player} withdrew from ${r.event}. ${r.reason ? 'Reason given: ' + r.reason + '.' : r.press ? 'Reason reported: ' + r.press.reason + '.' : 'No reason given.'}${repl}`,
      reason: r.reason || (r.press ? r.press.reason : null), ...(r.press ? { reasonBasis: 'reported in the press', reasonSource: r.press.sourceName, reasonUrl: r.press.sourceUrl } : r.reason ? { reasonBasis: 'official ATP draw sheet' } : {}), ...(r.replacement ? { replacement: r.replacement.name, replacementId: r.replacement.key } : {}),
      basis: r.sheet ? 'official ATP draw sheet' : 'reported (unofficial account, not yet on the official draw sheet)', official: r.sheet,
      sourceName: r.sheet ? 'ATP draw sheet' : 'X @EntryLists', sourceUrl: r.post || 'draws.json', language: 'en', translated: false });
  }
  // the doubles (founder 2026-12-09): the official doubles sheet's Withdrawals and Retirements/W.O. notes, a pair with
  // the sheet's reason; the sheet does not say which of the two it belongs to, so the text says so. Never the feed.
  for (const t of sheets) {
    const d = t.doubles || {}, ev = sheetEventName(t), at = t.contentChangedAt || null;
    for (const [list, verb] of [[d.withdrawals || [], 'withdrew from'], [d.retirementsWO || [], 'retired or gave a walkover in']]) {
      for (const pr of list) {
        if (!pr || !pr.a || !pr.b) continue;
        const A = who(pr.a), B = who(pr.b), id = `wd-d-${season}-${slug(ev)}-${A.key || slug(pr.a)}-${B.key || slug(pr.b)}`;
        const old = existing.get(id), ts = (old && old.timestamp && (!at || old.timestamp < at)) ? old.timestamp : at;
        if (!ts) continue;
        const reason = pr.reason ? String(pr.reason).toLowerCase() : null;
        out.push({ id, type: 'status', doubles: true, playerId: A.key, player: A.name, partnerId: B.key, partner: B.name,
          players: [{ key: A.key, name: A.name }, { key: B.key, name: B.name }].filter((x) => x.key), tournament: ev, city: t.city || null,
          timestamp: ts, timestampKind: 'observed (first sighting on the sheet)', category: 'Withdrawals',
          text: `${A.name} and ${B.name} ${verb} the ${ev} doubles. ${reason ? `Reason given: ${reason} (for one of the two).` : 'No reason given.'}`,
          reason, reasonBasis: reason ? 'official ATP doubles draw sheet' : null, kind: verb.startsWith('retired') ? 'retired-or-wo' : 'withdrawal',
          basis: 'official ATP doubles draw sheet', official: true, sourceName: 'ATP draw sheet', sourceUrl: 'draws.json', language: 'en', translated: false });
      }
    }
  }
  return out.filter((x) => x.timestamp).sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}

// ── Reasons from ATP articles and the press (founder 2026-12-08: "withdrawal reasons from ATP articles and the press") ──
// The readers that already open every relevant article (atp-reader.mjs in a real Chrome, collect-quotes.mjs for the
// allowed outlets, both through readOutlet) hand each article's paragraphs here. A row is kept only when ONE sentence
// says one of our players withdrew / pulled out AND names a medical or personal reason; the row holds the short reason
// phrase as the article words it, never article text. A reason is never inferred from a sentence without both.
const WD_VERB = /\b(withdr[ae]w|withdrawn|withdraws|withdrawing|withdrawal|pulled out|pulls out|pulling out|pull out of|forced out|ruled out|has been ruled out|scratched)\b/i;
const WD_NOT = /\b(doubles|not (?:to )?withdraw|won't withdraw|no plans to|would have|could|might|may (?:have to )?withdraw|considered|considering|despite|denied)\b/i;
const BODY = '(?:knee|ankle|wrist|shoulder|back|lower back|hip|elbow|foot|abdominal|abdomen|stomach|hamstring|calf|thigh|quad|groin|arm|leg|neck|toe|heel|oblique|adductor|rib|chest|hand|finger|achilles)';
const COND = '(?:injury|injuries|illness|strain|tear|issue|issues|problem|problems|niggle|soreness|pain|discomfort|sprain|infection|virus|fatigue|blister|surgery|inflammation|tendinitis|tendonitis|cramps?|fever|flu)';
const LEAD = '(?:due to|because of|citing|owing to|with|after (?:suffering|sustaining|picking up)|nursing|struggling with|following)';
const MODS = '(?:left|right|lower|upper|minor|recurring|persistent|continuous|ongoing|nagging|lingering|slight|small)';
const REASON_RES = [
  new RegExp(`${LEAD}\\s+(?:an?\\s+recurrence\\s+of\\s+)?(?:an?|his|the)?\\s*((?:${MODS}\\s+)*(?:${BODY}\\s+)?(?:[a-z]+\\s+)?${COND})\\b`, 'i'),
  new RegExp(`${LEAD}\\s+(?:an?|his|the)?\\s*((?:(?:left|right|lower|upper)\\s+)*${BODY})\\b`, 'i'),
  /\b(personal reasons|family reasons|personal matters|a family matter)\b/i,
];
const clean = (x) => x.replace(/\s+/g, ' ').trim().toLowerCase().replace(/^(?:an?|his|the)\s+/, '');
export function reasonOfSentence(s, withIndex = false) {
  for (const re of REASON_RES) { const m = re.exec(s); if (m) return withIndex ? { reason: clean(m[1]), index: m.index } : clean(m[1]); }
  return null;
}
// "after a knee injury forced him to withdraw": the reason before the verb, tied to it by "forced"
const FORCED = new RegExp(`(?:an?|his)\\s+((?:${MODS}\\s+)*(?:${BODY}\\s+)?(?:[a-z]+\\s+)?${COND})\\s+(?:has\\s+|had\\s+)?forced\\s+\\S+\\s+(?:to\\s+withdraw|to\\s+pull\\s+out|out)\\b`, 'i');
// paragraphs of one article -> [{ playerKey, reason, sentence-free }]. players: [{ key, surname }] (folded surnames).
export function reasonsFromParagraphs({ pars, players, url, sourceName, published, mentions = [] }) {
  const out = new Map();
  for (const par of pars || []) for (const s of String(par).split(/(?<=[.!?])\s+(?=[A-Z“"])/)) {
    if (!WD_VERB.test(s) || WD_NOT.test(s)) continue;
    const fm = FORCED.exec(s), at = fm ? fm.index : s.search(WD_VERB);
    const ro = fm ? { reason: clean(fm[1]), index: 0 } : reasonOfSentence(s.slice(at), true);   // the reason follows the verb ("withdrew … with a knee injury")
    if (!ro) continue;
    const reason = ro.reason, between = fold(s.slice(at, at + ro.index)).replace(/[-]/g, ' ');
    // an opponent named after "against" / "to" / "over" … owns no clause; any other player named there does
    if (players.some((p) => p.surname && new RegExp(`(?<!\\b(?:against|versus|vs|facing|face|to|over|beat|beating|with)(?:\\s+(?:top|seed|seeded|no|world|\\w+'s|the|\\d+|taylor|[a-z]+))?\\s+)\\b${p.surname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(between))) continue;   // "… a week after Bublik retired with a knee injury": his, not the subject's
    // the player is the subject: named before the verb (or before "a knee injury forced him"), alone there; a name after it
    // can own another clause ("The 13th seed pulled out with a back problem, and Tsitsipas with …")
    const f = fold(s.slice(0, at)).replace(/[-]/g, ' ');
    const named = players.filter((p) => p.surname && new RegExp(`\\b${p.surname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(f));
    if (named.length !== 1) continue;
    const k = String(named[0].key), prev = out.get(k);
    // one row per player per article: the most specific reason it states ("knee injury" over "injury")
    if (!prev || reason.split(' ').length > prev.reason.split(' ').length) out.set(k, { id: `${url}|${k}`, playerKey: k, reason, sourceName, sourceUrl: url, published: published || null, mentions });
  }
  return [...out.values()];
}
export const REASONS_FILE = 'news-quotes/withdrawal-reasons.json', REASONS_KEEP_DAYS = 400;
export function mergeReasons(prev, rows, nowIso) {
  const by = new Map((((prev && prev.rows) || [])).map((r) => [r.id, r]));
  for (const r of rows || []) if (!by.has(r.id)) by.set(r.id, { ...r, readAt: nowIso });
  const cut = Date.parse(nowIso) - REASONS_KEEP_DAYS * 86400000;
  return { updatedAt: nowIso, rows: [...by.values()].filter((r) => !(Date.parse(r.published || r.readAt) < cut)) };
}
export const REASON_WINDOW_DAYS = 10;
// the press reason for one withdrawal item: same player, published within REASON_WINDOW_DAYS of the item; when the player
// has two items in that window, only an article naming this event counts. Earliest article wins.
export function pressReasonFor(item, rows, items) {
  const t = Date.parse(item.timestamp), near = (x, d) => Math.abs(Date.parse(x) - d) <= REASON_WINDOW_DAYS * 86400000;
  const cand = (rows || []).filter((r) => r.playerKey === String(item.playerId) && near(r.published || r.readAt, t));
  if (!cand.length) return null;
  const rivals = (items || []).filter((x) => x.id !== item.id && x.playerId === item.playerId && near(x.timestamp, t));
  const ev = [fold(item.tournament), fold(item.city)].filter((x) => x && x.length > 3);
  const ok = rivals.length ? cand.filter((r) => (r.mentions || []).some((m) => ev.some((e) => m.includes(e) || e.includes(m)))) : cand;
  return ok.sort((a, b) => String(a.published || a.readAt).localeCompare(String(b.published || b.readAt)))[0] || null;
}
