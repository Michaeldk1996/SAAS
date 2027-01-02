#!/usr/bin/env node
// tools/draws/build-calendar.mjs — the season calendar of ATP tournament IDs (founder brief 2026-10-20, C15).
//
// SOURCE: Wikipedia's "<season> ATP Tour" article → every "<season> <event>" article it links → the article's own
// atptour.com/en/tournaments/<slug>/<id> link (the ATP id is the protennislive posting folder: /posting/<season>/<id>/).
// Dates / location / category come from the article's TennisEventInfo infobox. Licence: Wikipedia text is CC BY-SA;
// we keep only facts (an id, a date range, a city) and cite the article per row.
// VERIFIED IDS: an id is `verified` only when an official protennislive sheet at that id printed this event's own
// header (name + city + dates). VERIFIED below carries that evidence. Everything else is `unverified` (Wikipedia-only).
// MISSING IDS are left out — never guessed. tools/draws/check-draws.py fails when a board tournament has no id.
//
// Run: node tools/draws/build-calendar.mjs [season]   (network: en.wikipedia.org API only, ~4 requests)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// default: the season a draw window can open in (a window opens 9 days before an event starts) — never a fixed year
const SEASON = process.argv[2] || String(new Date(Date.now() + 9 * 86400000).getUTCFullYear());
// Wikipedia asks bots for a contact: the owner sets it in CALENDAR_UA; the default names no one.
const UA = process.env.CALENDAR_UA || 'season-calendar-builder/1.0';
const API = 'https://en.wikipedia.org/w/api.php?';
const OUT = path.join(ROOT, 'tools', 'draws', `calendar-${SEASON}.json`);

// Header-verified on 2026-10-20 from the official sheet at protennislive.com/posting/2026/<id>/mds.pdf
// (header printed name · city · dates). Evidence is the sheet, not memory.
const VERIFIED = {
  9410: { header: 'Almaty Open · Almaty, Kazakhstan · 19 October — 25 October 2026' },
  7485: { header: 'BNP Paribas Fortis European Open · Brussels · 19 October — 25 October 2026' },
  496: { header: 'Grand Prix Auvergne-Rhone-Alpes · Lyon, France · 19 October — 25 October 2026' },
  5014: { header: 'Rolex Shanghai Masters · Shanghai · 7 October — 18 October 2026' },
  // Header-verified 2026-11-15 (protennislive.com/posting/2026/429/mds.pdf).
  429: { header: 'Bybit Stockholm Open · Stockholm, Sweden · 8 November — 14 November 2026' },
};
// Header-verified events whose Wikipedia article carries no atptour link (Shanghai, Lyon): the article is still the
// source of the dates; the id comes from the verified sheet.
const ID_BY_ARTICLE = {
  'Rolex Shanghai Masters': 5014,
  'Grand Prix Auvergne-Rhône-Alpes': 496,
};
// Events whose Wikipedia article carries no atptour link: the id is read LIVE from the tournament's Wikidata item,
// property P3456 "Association of Tennis Professionals tennis tournament ID" (formatter atptour.com/en/tournaments/-/$1).
// Added 2026-10-20 for next week (founder brief): both ids also answer protennislive's 2026 "not yet posted" placeholder
// (a bogus id answers 404), so the 2026 folder exists; `verified` flips only when a posted sheet prints the header.
const WIKIDATA_SERIES = {
  'Erste Bank Open': 'Q300007',   // Vienna
  'Swiss Indoors': 'Q299174',     // Basel
  'Stockholm Open': 'Q299745',    // Stockholm (P3456 = 429; added 2026-11-15: no id in the article, so the draw
                                       // check failed F1 every run from 8 Nov and draws.json stopped committing)
};
// Both tables above are keyed by the article title WITHOUT its season (an ATP id belongs to the tournament, not the
// year): keyed '2026 …' they matched nothing in the 2027 calendar.
const bare = (title) => title.replace(/^\d{4} /, '');
const NOT_EVENTS = /–|ATP Tour|ATP Challenger|WTA|Davis Cup|United Cup|Laver Cup|Next Gen|ATP Finals|in tennis|ITF|Billie Jean King|Masters 1000 tournaments/;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(params) {
  const res = await fetch(API + new URLSearchParams({ format: 'json', formatversion: '2', ...params }), { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`wikipedia HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(`wikipedia: ${j.error.info}`);
  await sleep(1200);
  return j;
}

const strip = (s) => String(s || '').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/\{\{[^}]*\}\}/g, '').replace(/<[^>]+>/g, '').trim();
function infobox(wt) {
  const get = (k) => { const m = wt.match(new RegExp(`\\|\\s*${k}\\s*=([^\\n|]*(?:\\|[^\\n=|]*)*)`, 'i')); return m ? strip(m[1].split('\n')[0]) : null; };
  return { date: get('date'), location: get('location'), category: get('category'), surface: get('surface') };
}
// "19–25 October" / "28 September – 4 October" / "13–19 January" → ISO start/end in SEASON
export function parseDates(s, season = SEASON) {
  if (!s) return null;
  let t = s.replace(/&ndash;|&nbsp;/g, (m) => (m === '&ndash;' ? '–' : ' ')).replace(/[−—]/g, '–').replace(/,\s*\d{4}/g, '').replace(/\s+/g, ' ').trim();
  // a combined event printing both weeks ("4–10 January (women) 11–16 January (men)", 2027 ASB Classic): the men's
  const men = t.match(/([^()]*)\(men\)/i);
  if (men) t = men[1].trim();
  const iso = (d, mi) => `${season}-${String(mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const mi = (w) => MONTHS.indexOf(String(w).toLowerCase());
  let m = t.match(/^(\d{1,2})\s*[–-]\s*(\d{1,2})\s+([A-Za-z]+)/);
  if (m && mi(m[3]) >= 0) return { start: iso(+m[1], mi(m[3])), end: iso(+m[2], mi(m[3])) };
  m = t.match(/^(\d{1,2})\s+([A-Za-z]+)\s*[–-]\s*(\d{1,2})\s+([A-Za-z]+)/);
  if (m && mi(m[2]) >= 0 && mi(m[4]) >= 0) return { start: iso(+m[1], mi(m[2])), end: iso(+m[3], mi(m[4])) };
  // US style: "March 17–29", "July 27–August 3"
  m = t.match(/^([A-Za-z]+)\s+(\d{1,2})\s*[–-]\s*(\d{1,2})$/);
  if (m && mi(m[1]) >= 0) return { start: iso(+m[2], mi(m[1])), end: iso(+m[3], mi(m[1])) };
  m = t.match(/^([A-Za-z]+)\s+(\d{1,2})\s*[–-]\s*([A-Za-z]+)\s+(\d{1,2})$/);
  if (m && mi(m[1]) >= 0 && mi(m[3]) >= 0) return { start: iso(+m[2], mi(m[1])), end: iso(+m[4], mi(m[3])) };
  return null;
}

// A rebuild never makes the calendar thinner: a row on file that this read did not return stays, a hand-added field
// (feedCity) stays, and dates on file stay when this read parsed none.
export function mergeHeld(rows, file = OUT) {
  let held = [];
  try { held = JSON.parse(fs.readFileSync(file, 'utf8')).tournaments || []; } catch { return rows; }
  for (const h of held) {
    const r = rows.find((x) => x.atpId === h.atpId);
    if (!r) { rows.push(h); continue; }
    for (const [k, v] of Object.entries(h)) if (r[k] == null && v != null) r[k] = v;
  }
  return rows;
}

async function main() {
  const tour = await api({ action: 'parse', page: `${SEASON}_ATP_Tour`, prop: 'links' });
  const titles = [...new Set(tour.parse.links.map((l) => l.title).filter((t) => t.startsWith(`${SEASON} `) && !NOT_EVENTS.test(t)))];
  const pages = {};
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const r = await api({ action: 'query', redirects: '1', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: batch.join('|') });
    for (const p of r.query.pages) pages[p.title] = { wt: p.revisions ? p.revisions[0].slots.main.content : '', ids: [] };
    let cont = {};
    do {
      const e = await api({ action: 'query', redirects: '1', prop: 'extlinks', ellimit: 'max', elprotocol: 'https', elquery: 'www.atptour.com/en/tournaments/', titles: batch.join('|'), ...cont });
      for (const p of e.query.pages) for (const l of p.extlinks || []) {
        const m = l.url.match(/tournaments\/([^/]+)\/(\d+)/);
        if (m && pages[p.title] && !pages[p.title].ids.includes(+m[2])) pages[p.title].ids.push(+m[2]);
      }
      cont = e.continue || null;
    } while (cont);
  }
  const wdIds = {};
  for (const [title, q] of Object.entries(WIKIDATA_SERIES)) {
    const r = await (await fetch('https://www.wikidata.org/w/api.php?' + new URLSearchParams({ action: 'wbgetentities', ids: q, props: 'claims', format: 'json' }), { headers: { 'User-Agent': UA } })).json();
    await sleep(1200);
    const vals = ((r.entities[q].claims || {}).P3456 || []).map((c) => c.mainsnak.datavalue && c.mainsnak.datavalue.value)
      .map((v) => Number(String(v).split('/').pop())).filter(Number.isFinite);
    const uniq = [...new Set(vals)];
    if (uniq.length === 1) wdIds[title] = { id: uniq[0], q };
  }
  const rows = [], noId = [], ambiguous = [];
  for (const [title, p] of Object.entries(pages)) {
    const box = infobox(p.wt);
    if (!/ATP|Masters|Grand Slam/i.test(box.category || '') && !/Open|Championships/.test(title)) continue;   // non-ATP pages
    let ids = p.ids;
    const wd = wdIds[bare(title)], pinned = ID_BY_ARTICLE[bare(title)];
    if (pinned) ids = [pinned];
    else if (!ids.length && wd) ids = [wd.id];
    if (ids.length === 0) { noId.push(title); continue; }
    if (ids.length > 1) { ambiguous.push(`${title}: ${ids.join(', ')}`); continue; }
    const dates = parseDates(box.date);
    const id = ids[0];
    rows.push({
      atpId: id, article: title, category: box.category || null, city: box.location ? box.location.split(',')[0].trim() : null,
      location: box.location || null, surface: box.surface || null,
      startDate: dates ? dates.start : null, endDate: dates ? dates.end : null,
      idSource: pinned ? 'protennislive-header' : wd && ids[0] === wd.id ? `wikidata-P3456 (${wd.q})` : 'wikipedia-atptour-link',
      // VERIFIED is evidence from 2026 sheets: another season's folder is unverified until its own sheet is read
      verified: SEASON === '2026' && !!VERIFIED[id], verifiedBy: SEASON === '2026' && VERIFIED[id] ? VERIFIED[id].header : null,
    });
  }
  mergeHeld(rows);
  if (!rows.length) throw new Error(`calendar-${SEASON}: 0 events with an id — nothing written`);   // never an empty calendar
  rows.sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)) || a.atpId - b.atpId);
  const out = {
    season: Number(SEASON), builtAt: new Date().toISOString(),
    source: `en.wikipedia.org "${SEASON} ATP Tour" + linked event articles (CC BY-SA, facts only); ids verified against protennislive sheet headers where marked`,
    challengers: 'out of scope (founder brief 2026-10-20) — protennislive Challenger ids do not follow ATP tour ids',
    tournaments: rows, articlesWithoutId: noId.sort(), ambiguous,
  };
  const tmp = OUT + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + '\n');
  fs.renameSync(tmp, OUT);
  console.log(`calendar-${SEASON}: ${rows.length} events with an id (${rows.filter((r) => r.verified).length} header-verified), `
    + `${noId.length} articles without an id, ${ambiguous.length} ambiguous, ${rows.filter((r) => !r.startDate).length} without parsable dates`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(e.message, e.cause || ""); process.exit(1); });
