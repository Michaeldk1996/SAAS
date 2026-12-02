// Grand Slam pass of the cloud ATP reader (tools/news-ticker/atp-slam-pass.mjs): ATP match articles -> notes + quotes,
// no article text kept, stops on ATP's check, never overwrites Tennis TV commentary.
import assert from 'node:assert/strict';
import { slamPass, listedArticles, articleText, cardFor, slamsOnBoard, SLAM_MAX_TRIES } from './news-ticker/atp-slam-pass.mjs';

const pad = '<p>' + 'filler words about tennis '.repeat(40) + '</p>';
const SECRET = 'Alcaraz ripped a forehand passing shot down the line to break for 5-3';
const art = (body) => `<html><body><article><h1>Title</h1><p>By Staff Writer</p>${body}<p>READ MORE NEWS</p></article>${pad}</body></html>`;
const ARTICLES = {
  'https://www.atptour.com/en/news/alcaraz-shelton-us-open-2026-qf': art(`<p>Carlos Alcaraz beat Ben Shelton in New York.</p><p>${SECRET}.</p><p>"I felt great today on the court and I think I played my best match of the tournament so far," Alcaraz said.</p>`),
  'https://www.atptour.com/en/news/sinner-reaction-us-open-2026': art('<p>Jannik Sinner was happy after the win.</p>'),
  'https://www.atptour.com/en/news/fritz-ruud-us-open-2026': art('<p>Taylor Fritz beat Casper Ruud.</p>'),
};
const LIST = `<html>${pad}${Object.keys(ARTICLES).map((u) => `<a href="${u.replace('https://www.atptour.com', '')}">x</a>`).join('')}<a href="/en/news/us-open-2026-schedule">s</a><a href="/en/news/alcaraz-us-open-2025-final">old</a></html>`;
const card = (id, p1, p2, extra = {}) => ({ id, p1, p2, tourBadge: 'ATP', tour: 'US Open', date: '2026-09-02', finalScore: { winner: 'p1' }, ...extra });
const cards = [card('past-1', 'C. Alcaraz', 'B. Shelton'), card('past-2', 'J. Sinner', 'A. Zverev'), card('past-3', 'T. Fritz', 'C. Ruud'), card('upcoming-4', 'N. Djokovic', 'C. Ruud', { finalScore: null })];
const active = [{ name: 'US Open', season: '2026', cards, active: true }, { name: 'Shanghai Masters', season: '2026', cards: [card('past-9', 'A. B', 'C. D')], active: true }];
const players = [{ key: '1', name: 'C. Alcaraz', surname: 'alcaraz', initial: 'c' }, { key: '2', name: 'B. Shelton', surname: 'shelton', initial: 'b' }];
const res = (status, body) => ({ status, text: async () => body });
const fetchOk = async (u) => (/news-filter-results\/us-open-560$/.test(u) ? res(200, LIST) : ARTICLES[u] ? res(200, ARTICLES[u]) : res(404, ''));
const notesOk = async (text, ps) => ({ status: 'ok', notes: [{ player: ps[0], heading: 'highlight', note: `${ps[0]} broke with a passing shot`, heard: 'ripped a forehand passing shot' }] });
const run = (o = {}) => { const cache = o.cache || {}, commentary = o.commentary || { byMatch: {} };
  return slamPass({ active, players, cache, commentary, fetchFn: o.fetchFn || fetchOk, notesFn: o.notesFn || notesOk, nowIso: '2026-09-03T10:00:00Z', sleep: async () => {} }).then((r) => ({ ...r, cache, commentary })); };
let n = 0; const ok = (name) => { n++; console.log('ok', name); };

// pure parts
assert.deepEqual(slamsOnBoard(active).map((s) => [s.event, s.season, s.cards.length]), [['us-open-560', '2026', 3]]); ok('only the Slam on the board, finished main-draw cards');
assert.deepEqual(listedArticles(LIST, '2026').length, 3); ok('list: this season\'s match articles only (schedule and 2025 out)');
assert.ok(articleText(ARTICLES['https://www.atptour.com/en/news/alcaraz-shelton-us-open-2026-qf']).startsWith('Carlos Alcaraz beat')); ok('text: from after the byline');
assert.ok(!/filler|READ MORE/.test(articleText(ARTICLES['https://www.atptour.com/en/news/fritz-ruud-us-open-2026']))); ok('text: stops at READ MORE NEWS');
assert.equal(cardFor('https://www.atptour.com/en/news/sinner-reaction-us-open-2026', 'Jannik Sinner was happy', cards.slice(0, 3)), null); ok('one surname is not a match');
assert.equal(cardFor('x/ruud', 'Fritz and Djokovic ... Ruud', cards.slice(0, 3)).id, 'past-3'); ok('both surnames, one card');
assert.equal(cardFor('x/ruud', 'Fritz and Djokovic ... Ruud', cards), null); ok('two cards fit: none');

// a run
{ const r = await run();
  assert.deepEqual(Object.keys(r.commentary.byMatch).sort(), ['1', '3']); ok('notes for the two matched articles, keyed by event');
  assert.equal(r.commentary.byMatch['1'].sourceName, 'ATP match article'); assert.equal(r.commentary.byMatch['1'].atp, true); ok('labelled as ATP');
  assert.ok(!JSON.stringify([r.commentary, r.cache]).includes('ripped a forehand passing shot down the line'), 'article text stored'); ok('no article text is kept (notes + cache)');
  assert.ok(Object.values(r.commentary.byMatch).every((e) => e.notes.every((x) => !('heard' in x)))); ok('the words a note rests on are not stored');
  assert.ok(r.quotes.some((q) => q.speakerKey === '1' && /felt great today/.test(q.text))); ok('quotes found');
  assert.equal(r.cache['https://www.atptour.com/en/news/sinner-reaction-us-open-2026'].slam, undefined); ok('an unmatched article is asked again');
  const again = await run({ cache: r.cache, commentary: r.commentary }); assert.equal(again.stats.matched, 0); ok('a matched article is never read again'); }
// stops on ATP's check
{ let calls = 0; const r = await run({ fetchFn: async (u) => { calls++; return /filter/.test(u) ? res(200, LIST) : res(200, '<html><title>Just a moment...</title></html>' + pad); } });
  assert.ok(r.stats.blocked); assert.equal(calls, 2); ok('the first human-check page stops the pass'); }
{ const r = await run({ fetchFn: async () => res(403, '') }); assert.ok(r.stats.blocked); assert.equal(r.stats.read, 0); ok('a blocked list reads nothing'); }
// Tennis TV commentary is never replaced
{ const r = await run({ commentary: { byMatch: { 1: { text: 'TV', sourceName: 'Tennis TV highlights commentary' } } } });
  assert.equal(r.commentary.byMatch['1'].text, 'TV'); ok('Tennis TV commentary kept'); }
// a failed notes call is retried, at most SLAM_MAX_TRIES
{ const cache = {}; for (let i = 0; i < SLAM_MAX_TRIES + 1; i++) await run({ cache, notesFn: async () => ({ status: 'api-error', notes: [] }) });
  assert.equal(cache['https://www.atptour.com/en/news/alcaraz-shelton-us-open-2026-qf'].slamTries, SLAM_MAX_TRIES); ok('failed notes retried, capped'); }
// a second article on the same match adds notes
{ const commentary = { byMatch: {} }, cache = {}; await run({ commentary, cache });
  const r = await run({ commentary, cache, notesFn: async () => ({ status: 'ok', notes: [{ player: 'Alcaraz', heading: 'serve', note: 'Alcaraz served well' }] }) });
  assert.equal(r.stats.matched, 0); ok('(cached articles skipped)');
  const c2 = { byMatch: { 1: { notes: [{ note: 'a' }], atp: true, sourceUrls: ['u0'] } } }; const r2 = await run({ commentary: c2 });
  assert.equal(r2.commentary.byMatch['1'].notes.length, 2); assert.deepEqual(r2.commentary.byMatch['1'].sourceUrls.length, 2); ok('a second article adds its notes'); }
console.log(`atp slam pass: ${n} checks passed`);
