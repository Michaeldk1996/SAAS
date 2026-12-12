#!/usr/bin/env node
/**
 * News ticker — the quote collector. Runs on its own schedule (.github/workflows/news-quotes.yml, every 30 minutes) and
 * does work only while an ATP tournament has a match in play or finished today (UTC).
 *
 *   reads   the deployed board (matches.json, player-index.json), data/news-outlets.json (only status "allowed" is ever
 *           fetched), each allowed source's pages (robots.txt honoured, one request per page);
 *   writes  news-quotes/<tournamentKey>-<season>.json (permanent, merged by item id), news-quotes/state.json,
 *           news-quotes/run-log.json (the last 400 runs: counts per check, sources, translation tokens).
 * The pipeline's build-news-ticker.mjs folds those items into the feed on its next run.
 *
 * Per quote: verbatim check on the ORIGINAL-language text -> exactly one player of that tournament's field ->
 * translation (pipeline key) with its checks -> English-first -> same quote from two outlets is one item.
 * Failing items are dropped and counted, never repaired.
 *
 * Alerts (Telegram, pipeline chat): a model call failing on credit or key (first failure of a streak); no item for
 * 24 hours while a tournament is on. The workflow itself alerts when this script fails.
 *
 * Usage: node tools/news-ticker/collect-quotes.mjs [--base <site url>] [--dir .] [--now ISO] [--force]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { verbatimIn, resolvePlayer, foldText } from './news-core.mjs';
import { collectQuotes, addContext } from './quote-sources.mjs';
import { readOutlet, surnameOf, initialOf, OTHER_SPORT_PATH } from './outlet-reader.mjs';
import { slamPressCandidates, slamTitle } from './slam-press.mjs';
import { translateQuote, topicQuote } from './translate.mjs';
import { mergeItems, dedupeQuotes, sameQuote, tourKeep } from './ticker-core.mjs';
import { buildDigests, decodeEntities } from './quote-digest.mjs';
import { sendTelegram } from '../price-alert-send.mjs';
import { mergeReasons, REASONS_FILE } from './withdrawals.mjs';
import { FACTS_FILE } from './article-facts.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const flag = (k) => process.argv.includes('--' + k);
export const SILENT_HOURS = 24;
export const SETTING_REREADS = 4;
const RETRY_MAX = 6;   // re-reads of one article while the translation call is failing
export const MIN_GAP_MIN = 25;
export const TOPIC_BACKFILL = 12;   // held quotes labelled per tournament per run
export const tooSoon = (lastMs, nowIso) => Number.isFinite(lastMs) && Date.parse(nowIso) - lastMs >= 0 && Date.parse(nowIso) - lastMs < MIN_GAP_MIN * 60000;

const COUNTRY_ALIAS = { 'United States': 'USA', US: 'USA', 'Great Britain': 'United Kingdom', UK: 'United Kingdom', Czechia: 'Czech Republic' };
const canonCountry = (c) => COUNTRY_ALIAS[c] || c;

// The tournaments worth a run: an ATP singles card dated today (UTC: scheduled, in play or finished), or one that
// finished yesterday (late finishes are written up the next morning).
export function activeTournaments(board, nowIso) {
  const today = nowIso.slice(0, 10), yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10), out = new Map();
  for (const m of Object.values(board || {})) {
    if (!m || m.tourBadge !== 'ATP' || m.tournamentKey == null || /\//.test(String(m.p1) + String(m.p2))) continue;
    const season = String(m.date || '').slice(0, 4), id = `${m.tournamentKey}|${season}`;
    if (!out.has(id)) out.set(id, { key: String(m.tournamentKey), season, name: String(m.tour || '').replace(/^ATP\s+/i, '').trim(), cards: [], active: false });
    const t = out.get(id); t.cards.push(m);
    // the published board leaves a match out while it is in play, so "in play" = it has a card dated today
    if (m.live || m.liveStatus || m.date === today || (m.finalScore && m.finalScore.winner && m.date === yesterday)) t.active = true;
  }
  return [...out.values()];
}

// Registry -> the tournament's own site (ATP daily reports are read there; ATP itself stays on the permission route).
export function siteConfig(registry, t) {
  const ts = (registry.tournamentSites || []).find((x) => String(x.tournamentKey) === t.key && x.status === 'allowed' && x.enabled !== false);
  return ts ? { name: ts.name, ownName: ts.ownName, origin: ts.origin, list: ts.list, feed: ts.feed, article: new RegExp(ts.articlePattern, 'g'), hostCountry: ts.hostCountry, press: [] } : null;
}
// The outlets to read for a tournament: allowed and switched on, for the host country, the home countries of the
// players in the draw, and the international group.
export function outletsFor(registry, countries, hostCountry) {
  const want = new Set([...(countries || []), hostCountry, 'INT'].filter(Boolean).map(canonCountry));
  return (registry.outlets || []).filter((o) => o.status === 'allowed' && o.enabled !== false && (want.has(canonCountry(o.country)) || o.iso2 === 'INT'));
}
// Outlets switched off in the registry: their items are hidden on the next run (collector and feed build).
export const switchedOff = (registry) => new Set([...(registry.outlets || []), ...(registry.tournamentSites || []).flatMap((x) => [{ ...x, outlet: x.name }, { ...x, outlet: x.ownName }])].filter((o) => o.enabled === false).map((o) => o.outlet));

const quoteId = (playerId, originalText) => 'quote-' + crypto.createHash('sha1').update(String(playerId) + '|' + foldText(originalText).toLowerCase()).digest('hex').slice(0, 14);

// Tags (founder 2026-11-12): a quote about an injury is "Injuries"; one tied to a finished match stays "Quotes"; any
// other is "Interviews". Read on the published English text and the original-language text.
const INJURY = /\b(injur\w*|surgery|operat(?:ion|ed)|knee|wrist|shoulder|ankle|elbow|abdominal|muscle|torn|rehab\w*|pain|physio\w*|mri|fracture\w*|sprain\w*|strain\w*|skad\w*|lesi[oó]n\w*|lesionad\w*|bless(?:ure|é)\w*|infortun\w*|verletz\w*|les[aã]o|kontuzj\w*|zran\w*)\b/i;
export const quoteCategory = (item) => INJURY.test(`${item.text || ''} ${item.originalText || ''}`) ? 'Injuries' : (item.eventKey ? 'Quotes' : 'Interviews');
// The tour-wide field: every ranked ATP player down to TOUR_MAX_RANK (player-index.json = this week's standings).
export const TOUR_MAX_RANK = 200, TOUR_KEY = 'tour', TOUR_NAME = 'ATP Tour', TOUR_DAYS = 3;
export function tourPlayers(index) {
  return ((index && index.players) || []).filter((p) => p && p.key != null && p.name && Number.isFinite(+p.rank) && +p.rank >= 1 && +p.rank <= TOUR_MAX_RANK)
    .map((p) => {   // "I. Surname" from the standings' full name: the last word, with a particle before it kept ("A. De Minaur").
      // A double surname the press writes in full ("Carreno Busta") is then missed, never misattributed; a player on a
      // tournament board is matched on his card's own name instead.
      // A three-word standings name is either a double surname ("Davidovich Fokina") or api-tennis's scrambled order
      // ("Josef Schwaerzler Joel" = Joel Josef Schwaerzler): both last words are kept, so a scrambled name is never matched
      // on a given name (measured 18 Nov: "J. Joel" took a hockey player's quote).
      const w = String(p.name).trim().split(/\s+/);
      const sur = w.length > 2 ? w.slice(-2).join(' ') : w[w.length - 1];
      return { key: String(p.key), name: w.length > 1 ? `${w[0][0]}. ${sur}` : p.name };
    });
}
// Where a tour-wide candidate belongs: a tournament whose field holds the speaker AND whose name the article mentions
// (published inside that edition), else the tour-wide file (published in the last TOUR_DAYS days), else nowhere.
// The names a tournament goes by (measured 2026-11-18: api-tennis calls the ATP Finals "Finals - Turin", Tennis TV and
// the press say "Turin" or "ATP Finals", so every on-court interview of the week was filed without its match).
const GENERIC = new Set(['finals', 'open', 'masters', 'cup', 'atp', 'international', 'championships']);
export function eventAliases(name) {
  const f = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(), full = f(name), out = new Set([full]);
  for (const part of full.split(/\s+-\s+/)) if (part.length >= 4 && !GENERIC.has(part)) out.add(part);
  if (/\bfinals\b/.test(full) && !/next gen|davis/.test(full)) { out.add('atp finals'); out.add('nitto atp finals'); }
  return [...out];
}
// An article from another sport's section is never a tennis quote (measured 18 Nov: an NHL and two FIFA articles).
// A tour-wide QUOTE a tournament file also holds leaves the tour file. Never a digest: a player's tour card and his
// tournament card of the same day share one digest id, so the tour file's digest was thrown away on every read and written
// again on every run (5 cards, 48 runs a day: about 240 paid calls a day on 19-21 Nov 2026).
export const tourDuplicate = (key, x, { movedIds, inTournaments, toTournaments }) => key === TOUR_KEY
  && ((x.type !== 'digest' && (movedIds.has(x.id) || inTournaments.has(x.id) || toTournaments.has(x.id))) || notTennis(x.sourceUrl) || notHisWords(x.sourceUrl));
export const notTennis = (url) => OTHER_SPORT_PATH.test(String(url || ''));
// Held quotes that turned out to be somebody else's (hand-reviewed, a reason per entry); new ones are refused where the
// article is read (outlet-reader.mjs otherBearer).
export const HELD_EXCLUDE = [[/leon-smith|\/cvze7d03880ko/, 'Leon Smith, the Davis Cup captain, is not K. Smith (LTA, tennisnet, Sky Sports and the BBC article cvze7d03880ko, 20-24 Nov 2026)']];
export const notHisWords = (url) => HELD_EXCLUDE.some(([re]) => re.test(String(url || '')));
// The aliases of the tournaments a URL names in its own slug ("…/zverev-wins-to-reach-atp-finals-last-four").
export function urlMentions(url, tournaments) {
  let u = String(url || ''); try { u = decodeURIComponent(u); } catch (e) { /* keep the raw URL */ }
  const hay = ' ' + u.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  return [...new Set(tournaments.flatMap((t) => [t.folded, ...(t.aliases || [])]).filter((a) => a && hay.includes(' ' + a.replace(/[^a-z0-9]+/g, ' ').trim() + ' ')))];
}
// A quote held in the tour-wide file whose own URL names a tournament now on, said by a player of its field inside the
// edition, belongs to that tournament (filed tour-wide before the event aliases existed): it is moved, never copied.
export function rehomeTourItems(items, tournaments, tourKeys, nowIso) {
  const moved = [];
  for (const x of items || []) {
    if (x.type !== 'quote') continue;
    const c = { speakerKey: x.playerId, mentions: urlMentions(x.sourceUrl, tournaments), timestamp: x.timestamp, timestampKind: x.timestampKind };
    const to = routeCandidate(c, tournaments, tourKeys, nowIso);
    if (to && to !== TOUR_KEY) moved.push({ item: x, to });
  }
  return moved;
}
export function routeCandidate(c, tournaments, tourKeys, nowIso) {
  const ts = Date.parse(c.timestamp);
  // what the article names, and what its own URL names (measured 19 Nov: ATP inbox rows stored before the aliases came
  // back to the tour file on every run while their URL read ".../cobolli-tiafoe-nitto-atp-finals-...")
  const mentions = [...(c.mentions || []), ...urlMentions(c.sourceUrl, tournaments)];
  for (const t of tournaments) if (t.fieldKeys.has(String(c.speakerKey)) && mentions.some((mn) => mn === t.folded || (t.aliases || []).includes(mn)) && !(Number.isFinite(ts) && ts < t.since)) return t.key;
  if (tourKeys.has(String(c.speakerKey)) && /^observed/.test(String(c.timestampKind || '')) && !(Number.isFinite(ts) && ts < Date.parse(nowIso) - TOUR_DAYS * 86400000)) return TOUR_KEY;
  return null;
}

// One tournament: candidates -> checked, translated, de-duplicated items. translate is injectable for the tests.
export async function processTournament({ t, got, translate = translateQuote, known = [], topicOf = topicQuote }) {
  const entrants = new Map();
  t.cards.forEach((m) => { if (m.p1Key != null) entrants.set(String(m.p1Key), m.p1); if (m.p2Key != null) entrants.set(String(m.p2Key), m.p2); });
  const c = { candidates: 0, droppedNotVerbatim: 0, droppedNoPlayer: 0, droppedAmbiguous: 0, notTranslatedNoKey: 0, notTranslatedApiError: 0,
    droppedTranslationCheck: 0, droppedEnglishExists: 0, mergedSameQuote: 0, alreadyHeld: 0, items: 0, tokens: { input: 0, output: 0 }, modelError: null, retryUrls: [] };
  const ok = [];
  for (const q of got.candidates) {
    c.candidates++;
    // an ATP-reader candidate was checked word for word on the page where it was read (the Mac); its page text is never stored
    if (!q.preVerified && !(q.spans || [q.text]).every((sp) => verbatimIn(sp, q.sourceText))) { c.droppedNotVerbatim++; continue; }
    const who = q.speakerKey && entrants.has(String(q.speakerKey)) ? { status: 'one', key: String(q.speakerKey) } : resolvePlayer(q.speaker, entrants);
    if (who.status !== 'one') { c[who.status === 'several' ? 'droppedAmbiguous' : 'droppedNoPlayer']++; continue; }
    const opp = q.opponent ? resolvePlayer(q.opponent, entrants) : null;
    ok.push({ q, key: who.key, opp: opp && opp.status === 'one' ? opp.key : null });
  }
  ok.sort((a, b) => (a.q.language === 'en' ? 0 : 1) - (b.q.language === 'en' ? 0 : 1) || String(a.q.timestamp || '').localeCompare(String(b.q.timestamp || '')));
  const heldById = new Map(known.map((x) => [x.id, x]));
  const out = [];
  for (const { q, key, opp } of ok) {
    const id = quoteId(key, q.text);
    let text = q.text, original = null, translated = false, model = null;
    if (q.language !== 'en') {
      const held = heldById.get(id) || q.heldItem;
      if (held) { c.alreadyHeld++; text = held.text; original = held.originalText; translated = true; model = held.translationModel; }   // never translate the same quote twice
      else {
        const tr = await translate(q.text, q.language);
        if (tr.usage) { c.tokens.input += tr.usage.input; c.tokens.output += tr.usage.output; }
        if (tr.status === 'no-key') { c.notTranslatedNoKey++; c.retryUrls.push(q.sourceUrl); continue; }
        if (tr.status === 'api-error') { c.notTranslatedApiError++; c.retryUrls.push(q.sourceUrl); c.modelError = c.modelError || { http: tr.http || null, detail: String(tr.detail || '').slice(0, 200) }; continue; }
        if (tr.status !== 'ok') { c.droppedTranslationCheck++; continue; }
        original = q.text; text = tr.text; translated = true; model = tr.model;
      }
      if (out.some((e) => e.language === 'en' && sameQuote(e, { playerId: key, text }))) { c.droppedEnglishExists++; continue; }
    }
    // what the quote is about, for a reader who has not seen the article: asked once per quote (a held item keeps its label)
    // and where he said it (founder 2026-11-26), asked with the article text only: a held quote gets it when its article is read again
    const heldQ = heldById.get(id) || q.heldItem || {};
    let topic = q.topic || heldQ.topic || null, setting = heldQ.setting || null, settingTried = !!heldQ.settingTried;
    const at = q.sourceText ? q.sourceText.indexOf((q.spans || [q.text])[0]) : -1;
    if (!topic || (!setting && !settingTried && !q.interview && at >= 0)) {
      const tp = await topicOf(q.text, at >= 0 ? `${q.sourceText.slice(0, 500)}\n…\n${q.sourceText.slice(Math.max(0, at - 700), at + q.text.length + 300)}` : '');
      if (tp.usage) { c.tokens.input += tp.usage.input; c.tokens.output += tp.usage.output; }
      if (tp.status === 'ok') {
        if (!topic) { topic = tp.topic; c.topicsAdded = (c.topicsAdded || 0) + 1; }
        if (at >= 0) { if (tp.setting && !String(tp.setting).toLowerCase().includes(String(q.sourceName || '\u0000').toLowerCase())) setting = tp.setting; else settingTried = true; }
      }
    }
    out.push({ id, type: 'quote', playerId: key, opponentId: opp, player: entrants.get(key), opponent: opp ? entrants.get(opp) : null,
      tournament: t.name, tournamentKey: t.key, season: t.season, round: null, timestamp: q.timestamp, timestampKind: q.timestampKind,
      category: 'Quotes', context: q.context || null, eventKey: q.matchId ? String(q.matchId).split('-').slice(1).join('-') : null, won: q.matchId ? !!q.won : null,
      text: decodeEntities(text), originalText: original == null ? null : decodeEntities(original), language: q.language, translated, translationModel: model,
      sourceName: q.sourceName, sourceUrl: q.sourceUrl, verbatimCheck: 'passed', verbatimCheckedOn: q.checkedOn || (q.preVerified ? 'the fetched ATP page, by the ATP reader' : 'the original-language text of the fetched page'),
      ...(q.interview ? { interview: q.interview } : {}), ...(topic ? { topic: String(topic).slice(0, 60) } : {}), ...(setting ? { setting } : settingTried ? { settingTried: true } : {}) });
  }
  const deduped = dedupeQuotes(out);
  deduped.forEach((x) => { x.category = quoteCategory(x); });
  c.mergedSameQuote = out.length - deduped.length; c.items = deduped.length;
  return { items: deduped, counts: c };
}

// -> the alert texts due now (and the state they leave). Pure.
export function dueAlerts(state, { nowIso, anyActive, itemsHeldOrNew, modelError }) {
  const s = { ...state }, alerts = [], now = Date.parse(nowIso);
  if (modelError) {
    if (!s.modelFailingSince) { s.modelFailingSince = nowIso; alerts.push(`News ticker: the translation model call failed (${modelError.http ? 'HTTP ' + modelError.http + ' ' : ''}${modelError.detail}). Non-English quotes are held back until it works again.`); }
  } else if (s.modelFailingSince && itemsHeldOrNew.translatedOk) { delete s.modelFailingSince; }
  if (itemsHeldOrNew.newItems > 0) s.lastItemAt = nowIso;
  if (anyActive) {
    if (!s.activeSince) s.activeSince = nowIso;
    const ref = Date.parse(s.lastItemAt || s.activeSince);
    const quiet = (now - Math.max(ref, Date.parse(s.activeSince))) / 3600000;
    const last = s.silentAlertAt ? (now - Date.parse(s.silentAlertAt)) / 3600000 : Infinity;
    if (quiet >= SILENT_HOURS && last >= SILENT_HOURS) { s.silentAlertAt = nowIso; alerts.push(`News ticker: the quote collector has found no new quote for ${Math.floor(quiet)} hours while an ATP tournament is on.`); }
  } else { delete s.activeSince; delete s.silentAlertAt; }
  return { state: s, alerts };
}

async function main() {
  if (flag('test-alerts')) {
    for (const text of ['TEST — News ticker alert 2 of 3: the quote job failing, or no new quote for 24 hours during a tournament week. (Triggered by hand; nothing is wrong.)',
      'TEST — News ticker alert 3 of 3: a model call failing on credit or key. (Triggered by hand; nothing is wrong.)']) { const r = await sendTelegram(text); console.log('test alert: ' + (r.ok ? 'sent' : 'NOT sent ' + r.why)); }
    return;
  }
  const BASE = arg('base', 'https://app.stennisfy.com').replace(/\/$/, '');
  const DIR = path.resolve(arg('dir', ROOT)), nowIso = arg('now', new Date().toISOString());
  const rd = (p) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, p), 'utf8')); } catch (e) { return null; } };
  const wr = (p, o) => { const f = path.join(DIR, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 1) + '\n'); fs.renameSync(f + '.tmp', f); };
  const getJson = async (p) => { for (let i = 0; i < 3; i++) { try { const r = await fetch(`${BASE}/${p}`, { signal: AbortSignal.timeout(60000) }); if (r.ok) return await r.json(); } catch (e) { /* retry */ } await new Promise((r) => setTimeout(r, 2000)); } throw new Error(`${p} could not be read from the site`); };

  const registry = rd('data/news-outlets.json');
  if (!registry) throw new Error('data/news-outlets.json is missing');
  // Polite rate (ruling limit c): never two collections inside 25 minutes, whatever started this run.
  const lastRun = Date.parse(((rd('news-quotes/state.json') || {}).lastRunAt) || '');
  if (!flag('force') && tooSoon(lastRun, nowIso)) { console.log(`quote collector: skipped — the last collection was ${Math.round((Date.parse(nowIso) - lastRun) / 60000)} min ago (minimum ${MIN_GAP_MIN})`); return; }
  const board = await getJson('matches.json');
  const index = await getJson('player-index.json');
  const countryOf = new Map(((index && index.players) || []).map((p) => [String(p.key), p.country]));
  const all = activeTournaments(board, nowIso), active = all.filter((t) => t.active || flag('force'));
  const run = { at: nowIso, activeTournaments: active.map((t) => t.name), tournaments: [], newItems: 0, tokens: { input: 0, output: 0 } };
  let modelError = null, translatedOk = false;
  // article pages are fetched once: the URLs already read (kept 45 days)
  const fetched = rd('news-quotes/fetched.json') || {}, sectionMemo = new Map(), fetchedBefore = JSON.stringify(fetched);
  // ---- one pass over every allowed outlet, for every tournament field and the tour-wide field ----
  const foldName = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const tour = tourPlayers(index), tourKeys = new Set(tour.map((p) => p.key));
  const mk = (pairs) => [...new Map(pairs).entries()].map(([key, name]) => ({ key, name, surname: surnameOf(name), initial: initialOf(name) })).filter((p) => p.surname.length >= 3);
  const prep = active.map((t) => {
    const first = Math.min(...t.cards.map((m) => Date.parse(m.date + 'T00:00:00Z')).filter(Number.isFinite));
    return { t, key: t.key, folded: foldName(t.name), aliases: eventAliases(t.name), since: first - 3 * 86400000, fieldKeys: new Set(t.cards.flatMap((m) => [String(m.p1Key), String(m.p2Key)])),
      main: t.cards.filter((m) => m.finalScore && m.finalScore.winner), site: siteConfig(registry, t), extra: [] };
  });
  const everyone = mk([...tour.map((p) => [p.key, p.name]), ...active.flatMap((t) => t.cards.flatMap((m) => [[String(m.p1Key), m.p1], [String(m.p2Key), m.p2]]))]);
  const outlets = (registry.outlets || []).filter((o) => o.status === 'allowed' && o.enabled !== false);
  const tourCandidates = [], outletStats = [], wdReasons = [], artFacts = [];
  let oi = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (oi < outlets.length) {
      const o = outlets[oi++];
      const r = await readOutlet({ outlet: o, players: everyone, tournamentNames: prep.flatMap((x) => [x.t.name, ...x.aliases.filter((a) => a !== x.folded)]), cache: fetched, nowIso, since: Date.parse(nowIso) - 21 * 86400000, sectionMemo });
      for (const c of r.candidates) {
        c.speaker = (everyone.find((p) => p.key === c.speakerKey) || {}).name;
        const to = routeCandidate(c, prep, tourKeys, nowIso), hit = prep.find((x) => x.key === to);
        if (hit) { addContext(c, hit.main); hit.extra.push(c); } else if (to === TOUR_KEY) tourCandidates.push(c);
      }
      for (const w of r.withdrawals || []) wdReasons.push(w);
      for (const x of r.facts || []) artFacts.push(x);
      outletStats.push(r.stats);
    }
  }));
  // withdrawal reasons the press states (withdrawals.mjs): one file, read by the ticker build
  if (wdReasons.length) wr(REASONS_FILE, mergeReasons(rd(REASONS_FILE), wdReasons, nowIso));
  // surgery / coach / schedule facts the press states (article-facts.mjs, founder 2026-12-09): same merge, own file
  if (artFacts.length) wr(FACTS_FILE, mergeReasons(rd(FACTS_FILE), artFacts, nowIso));
  // Two inboxes of quotes that were checked where they were read: the ATP reader's (tools/news-ticker/atp-reader.mjs, on
  // the Mac: atptour.com only opens in a real browser) and the interviews worker's (interviews-worker/, Tennis TV's
  // on-court interviews: the player's answers as transcribed from the clip's audio, one row per answer with its topic).
  const readInbox = (file, host) => ((rd(file) || {}).candidates || []).filter((c) => c && c.id && c.text && c.speakerKey != null && host.test(String(c.sourceUrl)));
  const inbox = readInbox('news-quotes/inbox-atp.json', /^https:\/\/www\.atptour\.com\//);
  const ttvInbox = readInbox('news-quotes/inbox-ttv.json', /^https:\/\/www\.tennistv\.com\/videos\//)
    .map((c) => ({ ...c, interview: 'on-court', sourceName: 'On-court interview', language: 'en', checkedOn: "the clip's audio, transcribed by the interviews worker" }));
  let inboxUsed = 0, ttvUsed = 0;
  for (const row of inbox.concat(ttvInbox)) {
    const c = { ...row, preVerified: true, speaker: (everyone.find((p) => p.key === String(row.speakerKey)) || {}).name };
    const to = routeCandidate(c, prep, tourKeys, nowIso), hit = prep.find((x) => x.key === to);
    const used = () => { if (c.interview) ttvUsed++; else inboxUsed++; };
    if (hit) { addContext(c, hit.main); hit.extra.push(c); used(); } else if (to === TOUR_KEY) { tourCandidates.push(c); used(); }
  }
  // Grand Slam press conferences (founder 2026-11-15): the Slams are not on Tennis TV, so the players' own words come
  // from the official transcripts (slam-press.mjs). A finished main-draw match of the last 3 days whose two players are
  // not both held yet is looked up; a transcript is read once (the fetched list). A failed read never stops the run.
  let pressAdded = 0, pressMatches = 0;
  const fullNameOf = (key) => { const p = ((index && index.players) || []).find((x) => String(x.key) === String(key)); return p ? p.name : null; };
  for (const x of prep) {
    if (!slamTitle(x.t.name)) continue;
    const heldPress = new Set((((rd(`news-quotes/${x.key}-${x.t.season}.json`) || {}).items) || []).filter((q) => q.interview === 'press').map((q) => `${q.eventKey}|${q.playerId}`));
    for (const m of x.main) {
      const mk2 = String(m.id).split('-').slice(1).join('-'), age = Date.parse(nowIso) - Date.parse(m.date + 'T00:00:00Z');
      if (m.qualifying || m.walkover || !(age >= 0 && age < 3 * 86400000) || ['p1', 'p2'].every((k) => heldPress.has(`${mk2}|${m[k + 'Key']}`))) continue;
      pressMatches++;
      try {
        for (const c of await slamPressCandidates({ tournament: x.t.name, match: m, fullName: fullNameOf, surnameOf, cache: fetched, log: (t) => console.log(t) })) { x.extra.push(c); pressAdded++; }
      } catch (e) { console.log(`::warning::press conferences: ${m.id} not read (${e && e.message})`); }
    }
  }
  run.press = { matchesLookedUp: pressMatches, answers: pressAdded };
  run.ttvInbox = { held: ttvInbox.length, routed: ttvUsed };
  run.atpInbox = { held: inbox.length, routed: inboxUsed };
  const off = switchedOff(registry);
  run.outlets = { read: outletStats.length, withCandidates: outletStats.filter((x) => x.candidates).length, blocked: outletStats.filter((x) => x.blocked).map((x) => `${x.outlet}: ${x.blocked}`), articlesFetched: outletStats.reduce((n, x) => n + x.fetched, 0), paywalled: outletStats.reduce((n, x) => n + x.paywalled, 0), unnamed: outletStats.reduce((n, x) => n + x.unnamed, 0), byOutlet: outletStats.filter((x) => x.candidates || x.fetched).map((x) => ({ outlet: x.outlet, country: x.country, language: x.language, fetched: x.fetched, candidates: x.candidates })) };
  const season = nowIso.slice(0, 4);
  // held tour-wide quotes that belong to a tournament now on: back through that tournament's job, as candidates already checked
  const tourFile = `news-quotes/${TOUR_KEY}-${season}.json`, movedIds = new Set();
  for (const { item: x, to } of rehomeTourItems(((rd(tourFile) || {}).items) || [], prep, tourKeys, nowIso)) {
    const hit = prep.find((p) => p.key === to), c = { id: x.id, speakerKey: String(x.playerId), text: x.originalText || x.text, spans: [x.originalText || x.text],
      language: x.language || 'en', timestamp: x.timestamp, timestampKind: x.timestampKind, day: String(x.timestamp || '').slice(0, 10) || null,
      sourceName: x.sourceName, sourceUrl: x.sourceUrl, checkedOn: x.verbatimCheckedOn, topic: x.topic || null, preVerified: true, heldItem: x,
      ...(x.interview ? { interview: x.interview } : {}) };
    c.speaker = (everyone.find((p) => p.key === c.speakerKey) || {}).name || x.player;
    addContext(c, hit.main); hit.extra.push(c); movedIds.add(x.id);
  }
  run.rehomed = movedIds.size;
  const inTournaments = new Set(prep.flatMap((x) => (((rd(`news-quotes/${x.key}-${x.t.season}.json`) || {}).items) || []).map((q) => q.id)));
  const toTournaments = new Set();   // ids a tournament job of THIS run holds: the tour file never repeats them
  const jobs = prep.map((x) => ({ t: x.t, main: x.main, site: x.site, extra: x.extra }));
  jobs.push({ t: { key: TOUR_KEY, season, name: TOUR_NAME, cards: tour.map((p) => ({ p1Key: p.key, p1: p.name })) }, main: [], site: null, extra: tourCandidates });
  for (const { t, main, site, extra } of jobs) {
    const got = site ? await collectQuotes({ tournament: t.name, main, since: prep.find((x) => x.t === t).since, site }) : { sources: [], candidates: [] };
    got.candidates.push(...extra);
    const file = `news-quotes/${t.key}-${t.season}.json`, held = rd(file);
    const heldItems = ((held && held.items) || []).filter((x) => !off.has(x.sourceName)
      && !tourDuplicate(t.key, x, { movedIds, inTournaments, toTournaments }));
    const res = await processTournament({ t, got, known: heldItems });
    if (res.counts.modelError) modelError = res.counts.modelError;
    // a quote the model could not translate is not lost: its article is read again on a later run (at most RETRY_MAX times)
    for (const u of new Set(res.counts.retryUrls)) { const e = fetched[u]; if (e) { e.tries = (e.tries || 0) + 1; if (e.tries <= RETRY_MAX) e.retranslate = true; } }
    res.counts.retryUrls = res.counts.retryUrls.length;
    if (res.items.some((x) => x.translated)) translatedOk = true;
    // tour-wide: dated articles only, at most two quotes a player per article (ticker-core tourKeep), counted over what is held too
    const tourWide = t.key === TOUR_KEY, heldDigests = heldItems.filter((x) => x.type === 'digest'), heldQuotes = heldItems.filter((x) => x.type !== 'digest');
    const baseItems = tourWide ? tourKeep(heldQuotes) : heldQuotes;
    const keepIds = tourWide ? new Set(tourKeep([...baseItems, ...res.items.filter((r) => !baseItems.some((h) => h.id === r.id))]).map((x) => x.id)) : null;
    const merged = mergeItems(baseItems, tourWide ? res.items.filter((r) => keepIds.has(r.id) && !toTournaments.has(r.id)) : res.items, nowIso);
    if (!tourWide) merged.items.forEach((x) => toTournaments.add(x.id));
    // quotes held from before the labels existed (their articles are not read again): label a few each run, from the quote alone
    let labelled = 0;
    for (const x of merged.items) {
      if (labelled >= TOPIC_BACKFILL) break;
      if (x.type !== 'quote' || x.topic || x.topicTried) continue;
      const tp = await topicQuote(x.text, '');
      if (tp.status === 'no-key' || tp.status === 'api-error') break;
      if (tp.usage) { run.tokens.input += tp.usage.input; run.tokens.output += tp.usage.output; }
      if (tp.status === 'ok') x.topic = tp.topic; else x.topicTried = true;
      labelled++;
    }
    // a press quote of the last 3 days that does not say where it was said: its article is read once more (next run), so
    // the label can be written from the article text. Only while the model answers, at most SETTING_REREADS articles a run.
    if (!modelError && run.tokens.input > 0) {
      for (const x of merged.items) {
        const e = fetched[x.sourceUrl];
        if (run.settingRereads >= SETTING_REREADS) break;
        if (x.type !== 'quote' || x.setting || x.settingTried || x.context || x.interview || !e || e.settingAsked || e.retranslate || !(Date.parse(nowIso) - Date.parse(x.timestamp) < 3 * 86400000)) continue;
        e.settingAsked = true; e.retranslate = true; run.settingRereads = (run.settingRereads || 0) + 1;
      }
    }
    // the digest of each card (one player, one match): rebuilt only when its quotes changed (quote-digest.mjs)
    const dg = await buildDigests(merged.items, { held: heldDigests, nowIso });
    run.tokens.input += dg.usage.input; run.tokens.output += dg.usage.output;
    const digestsChanged = JSON.stringify(dg.digests) !== JSON.stringify(heldDigests);
    merged.items = merged.items.concat(dg.digests);
    if (digestsChanged || labelled || merged.added || merged.revised || (tourWide && merged.items.length !== heldItems.length) || (held && heldItems.length !== (held.items || []).length) || (!held && merged.items.length)) wr(file, { tournament: t.name, tournamentKey: t.key, season: t.season, updatedAt: nowIso, items: merged.items });
    run.newItems += merged.added; run.tokens.input += res.counts.tokens.input; run.tokens.output += res.counts.tokens.output;
    const finished = main.filter((m) => !m.walkover), quoted = new Set(merged.items.filter((x) => x.won && x.eventKey).map((x) => x.eventKey));
    run.tournaments.push({ name: t.name, key: t.key, sources: got.sources.map((s) => ({ name: s.name, articles: s.articles, candidates: s.candidates, robotsStatus: s.robotsStatus, skippedByRobots: s.skippedByRobots, unnamed: s.unnamedSpeakerParagraphs })),
      fromOutlets: extra.length, counts: res.counts, digests: dg.counts, added: merged.added, held: merged.items.length, byCategory: merged.items.reduce((a, x) => (a[x.category] = (a[x.category] || 0) + 1, a), {}),
      finishedMatches: finished.length, matchesWithWinnerQuote: finished.filter((m) => quoted.has(String(m.id).split('-').slice(1).join('-'))).length });
  }
  for (const [u, v] of Object.entries(fetched)) if (Date.parse(nowIso) - Date.parse(v.at) > 45 * 86400000) delete fetched[u];
  if (JSON.stringify(fetched) !== fetchedBefore) wr('news-quotes/fetched.json', fetched);
  const { state, alerts } = dueAlerts(rd('news-quotes/state.json') || {}, { nowIso, anyActive: all.some((t) => t.active), itemsHeldOrNew: { newItems: run.newItems, translatedOk }, modelError });
  for (const text of alerts) { const r = await sendTelegram(text); console.log(`alert: ${r.ok ? 'sent' : 'NOT sent (' + r.why + ')'} — ${text}`); if (!r.ok) console.log('::error title=News ticker alert not sent::' + text); }
  run.alerts = alerts;
  state.lastRunAt = nowIso;   // the tour-wide pass reads outlets on every run
  if (JSON.stringify(state) !== JSON.stringify(rd('news-quotes/state.json') || {})) wr('news-quotes/state.json', state);
  const log = rd('news-quotes/run-log.json') || { runs: [] };
  { log.runs.push(run); log.runs = log.runs.slice(-400); wr('news-quotes/run-log.json', log); }
  console.log(JSON.stringify(run, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error('quote collector: ' + (e && e.stack || e)); process.exit(1); });
