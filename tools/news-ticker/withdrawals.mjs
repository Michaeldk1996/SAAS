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
export function withdrawalItems({ sheets = [], posts = [], players = [], season, existing = new Map() }) {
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
      const r = rec(ev, o); seen(r, x.at); r.city = p.event;   // the post names the event by its city ("Paris", not the sheet's venue "Nanterre") r.post = r.post || `https://x.com/EntryLists/status/${x.id}`;
      // a replacement is told only when the post pairs exactly one player out with exactly one named player in
      if (p.out.length === 1 && named.length === 1 && !r.replacement) r.replacement = { ...who(named[0].name), ll: named[0].ll, se: named[0].se };
    });
  }
  const out = [];
  for (const r of by.values()) {
    const old = existing.get(r.id);
    const at = (old && old.timestamp && (!r.firstAt || old.timestamp < r.firstAt)) ? old.timestamp : r.firstAt;
    const repl = r.replacement ? ` ${r.replacement.name} takes his place${r.replacement.ll ? ' as a lucky loser' : r.replacement.se ? ' as a special exempt' : ''}.` : '';
    out.push({ id: r.id, type: 'status', playerId: r.playerId, player: r.player, tournament: r.event, city: r.city, timestamp: at, timestampKind: 'observed (first sighting)',
      category: 'Withdrawals', text: `${r.player} withdrew from ${r.event}. ${r.reason ? 'Reason given: ' + r.reason + '.' : 'No reason given.'}${repl}`,
      reason: r.reason, ...(r.replacement ? { replacement: r.replacement.name, replacementId: r.replacement.key } : {}),
      basis: r.sheet ? 'official ATP draw sheet' : 'reported (unofficial account, not yet on the official draw sheet)', official: r.sheet,
      sourceName: r.sheet ? 'ATP draw sheet' : 'X @EntryLists', sourceUrl: r.post || 'draws.json', language: 'en', translated: false });
  }
  return out.filter((x) => x.timestamp).sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}
