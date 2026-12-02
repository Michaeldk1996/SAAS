// Grand Slam match articles -> match notes + quotes, read in the cloud ATP reader (founder 2026-12-02: "carry on with the cloud
// step"; ATP agreed in a meeting). Grand Slams have no Tennis TV commentary, so ATP's match report / reaction piece is the
// commentary: notes in our own words (notesFromCommentary, the Tennis TV method) and the players' quotes (word for word).
// NOTHING of the article's text is stored: the notes are written at read time, every note is checked against the text, then the
// text is dropped. Called by atp-reader.mjs with its open-page fetch; stops on ATP's human check (never clicked).
import { htmlToParagraphs } from './quote-sources.mjs';
import { candidatesFromOutletArticle, technicalBlock, surnameOf } from './outlet-reader.mjs';
import { foldText } from './news-core.mjs';
import { SLAM_EVENTS, isMatchArticle } from './atp-slam-reader.mjs';

export const SLAM_MAX_ARTICLES = 8, SLAM_MAX_TRIES = 3, SLAM_PACE_MS = 3000;
const EVENT_BY_NAME = [[/australian open/i, 'australian-open-580'], [/roland garros|french open/i, 'roland-garros-520'], [/wimbledon/i, 'wimbledon-540'], [/us open/i, 'us-open-560']];
// the Grand Slams on the board (active main-draw cards) -> [{ event, season, cards }]
export function slamsOnBoard(active) {
  const out = [];
  for (const t of active || []) {
    const e = EVENT_BY_NAME.find(([re]) => re.test(t.name)); if (!e) continue;
    const cards = t.cards.filter((m) => !m.qualifying && m.finalScore && m.finalScore.winner);
    out.push({ event: e[1], season: t.season, cards });
  }
  return out;
}
// the ATP list page -> this season's match-article URLs
export function listedArticles(html, season) {
  const slugs = new Set();
  for (const m of String(html || '').matchAll(/href="(?:https:\/\/www\.atptour\.com)?\/en\/news\/([a-z0-9-]+)"/gi)) if (isMatchArticle(m[1], season)) slugs.add(m[1]);
  return [...slugs].map((s) => `https://www.atptour.com/en/news/${s}`);
}
// the article's own text (the byline to "READ MORE NEWS" when ATP's page has them, else every paragraph). Held in memory only.
export function articleText(html) {
  const pars = htmlToParagraphs(html), a = pars.findIndex((p) => /^By [A-Z]/.test(p)), b = pars.findIndex((p) => /^READ MORE NEWS/i.test(p));
  return (a >= 0 ? pars.slice(a + 1, b > a ? b : undefined) : b > 0 ? pars.slice(0, b) : pars).join('\n');
}
// the one finished card the article is about: both surnames in the slug, the title or the article's opening; exactly one card
export function cardFor(url, text, cards) {
  const hay = ' ' + foldText(decodeURIComponent(url).replace(/[-_/]+/g, ' ') + ' ' + String(text).slice(0, 1500)).toLowerCase() + ' ';
  const has = (name) => { const s = surnameOf(name).toLowerCase(); return s.length >= 3 && hay.includes(' ' + s); };
  const hit = cards.filter((m) => has(m.p1) && has(m.p2));
  return hit.length === 1 ? hit[0] : null;
}
// one run: read the new match articles of each Slam on the board. -> { notesAdded, quotes, stats }
export async function slamPass({ active, players, cache, commentary, fetchFn, notesFn, nowIso, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), max = SLAM_MAX_ARTICLES }) {
  const stats = { slams: 0, listed: 0, read: 0, matched: 0, notes: 0, unmatched: 0, failed: 0, blocked: null };
  const quotes = [];
  for (const s of slamsOnBoard(active)) {
    stats.slams++;
    const list = await fetchFn(`https://www.atptour.com/en/news/news-filter-results/${s.event}`), lh = await list.text();
    if (technicalBlock(list.status, lh)) { stats.blocked = technicalBlock(list.status, lh); break; }
    const urls = listedArticles(lh, s.season); stats.listed += urls.length;
    for (const url of urls) {
      const prev = cache[url];
      if (prev && (prev.slam || (prev.slamTries || 0) >= SLAM_MAX_TRIES)) continue;
      if (stats.read >= max) break;
      await sleep(SLAM_PACE_MS);
      const r = await fetchFn(url), html = await r.text(); stats.read++;
      const c = cache[url] = { ...(prev || {}), at: (prev && prev.at) || nowIso, http: r.status, slamTries: ((prev && prev.slamTries) || 0) + 1 };
      if (technicalBlock(r.status, html)) { stats.blocked = technicalBlock(r.status, html); c.note = 'blocked'; return { quotes, stats }; }
      const text = articleText(html), m = cardFor(url, text, s.cards);
      // its quotes, whatever the match (a reaction piece quotes the players too)
      const got = candidatesFromOutletArticle({ url, html, outlet: 'ATP Tour', language: 'en', players });
      for (const q of got.candidates) { q.mentions = [SLAM_EVENTS[s.event].toLowerCase()]; quotes.push(q); }
      if (!m) { stats.unmatched++; c.note = 'no single finished match named'; continue; }   // not finished on the board yet: asked again, at most SLAM_MAX_TRIES
      const ek = String(m.id).split('-').slice(1).join('-'), have = commentary.byMatch[ek];
      if (have && !have.atp) { c.slam = 'the match has commentary already'; continue; }
      stats.matched++;
      const n = await notesFn(text, [surnameOf(m.p1), surnameOf(m.p2)]);
      if (n.status !== 'ok') { stats.failed++; c.note = 'notes: ' + n.status; continue; }   // retried next run, at most SLAM_MAX_TRIES
      // a second article on the same match adds its notes; the sources are listed, never their text
      // `heard` (the article's own words a note rests on) is checked at read time and never stored: no ATP wording leaves the run
      const fresh = n.notes.map(({ heard, ...x }) => x);
      const notes = ((have && have.notes) || []).concat(fresh.filter((x) => !((have && have.notes) || []).some((y) => y.note === x.note)));
      commentary.byMatch[ek] = { notes, sourceName: 'ATP match article', sourceUrls: [...new Set([...((have && have.sourceUrls) || []), url])], published: got.published || null, at: nowIso, atp: true };
      stats.notes += n.notes.length; c.slam = 'notes'; c.ek = ek;
    }
    if (stats.read >= max) break;
  }
  return { quotes, stats };
}
