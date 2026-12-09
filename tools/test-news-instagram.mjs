// Instagram (founder 2026-12-09): handles by identity, the official API reader. Each check names the mutation it catches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinHandles } from './news-ticker/instagram-handles.mjs';
import { dueHandles, postsFromAnswer, mergePosts, PER_RUN } from './news-ticker/instagram-reader.mjs';

const B = (item, atp, ig) => ({ item: { value: item }, atp: { value: atp }, ig: { value: ig } });
test('handles: joined by ATP id; two handles or a shared handle is dropped, never guessed', () => {
  const o = joinHandles({ 1: 'S0AG', 2: 'A0E2', 3: 'X1', 4: 'Y1', 5: 'Z1' },
    [B('Q1', 'S0AG', 'JannikSin'), B('Q2', 'a0e2', '@carlitosalcarazz'), B('Q3', 'X1', 'one'), B('Q3', 'X1', 'two'), B('Q4', 'Y1', 'same'), B('Q5', 'Z1', 'same')]);
  assert.deepEqual(Object.fromEntries(Object.entries(o.players).map(([k, v]) => [k, v.handle])), { 1: 'janniksin', 2: 'carlitosalcarazz' });
  assert.deepEqual(o.dropped.map((d) => d.key + ':' + d.reason).sort(), ['3:two handles on one player', '4:handle shared by two players', '5:handle shared by two players']);
});
test('reader: oldest read first, a not-readable account waits a week, at most PER_RUN a run', () => {
  const players = Object.fromEntries(Array.from({ length: 62 }, (_, i) => [String(i), { key: String(i), handle: 'h' + String(i).padStart(2, '0') }]));
  const now = Date.parse('2026-12-09T12:00:00Z');
  const st = { h00: { at: '2026-12-09T11:00:00Z' }, h01: { at: '2026-12-05T00:00:00Z', notReadable: true }, h02: { at: '2026-11-20T00:00:00Z', notReadable: true } };
  const due = dueHandles(players, st, now).map((p) => p.handle);
  assert.equal(due.length, PER_RUN);
  assert.ok(!due.includes('h01'), 'mutation: a not-readable account asked again within the week');
  assert.ok(due.includes('h02') && !due.includes('h00'), 'mutation: the account read an hour ago before the ones never read');
});
test('reader: posts from the answer; a personal account or another account is not read; posts kept 30 days', () => {
  const p = { key: '1', handle: 'janniksin' };
  const ok = postsFromAnswer(p, { business_discovery: { username: 'JannikSin', media: { data: [{ id: '9', caption: 'Back to work', timestamp: '2026-12-08T10:00:00+0000', permalink: 'https://www.instagram.com/p/x/', media_type: 'IMAGE' }, { id: '10' }] } } }, 200);
  assert.deepEqual(ok.posts.map((x) => [x.id, x.key, x.caption]), [['9', '1', 'Back to work']]);
  assert.ok(postsFromAnswer(p, { error: { code: 110, message: 'Invalid user id' } }, 400).notReadable);
  assert.ok(postsFromAnswer(p, { business_discovery: { username: 'someoneelse', media: { data: [] } } }, 200).notReadable, 'mutation: another account\'s posts kept');
  const now = Date.parse('2026-12-09T12:00:00Z');
  const m = mergePosts({ old: { id: 'old', timestamp: '2026-10-01T00:00:00Z' } }, ok.posts, now);
  assert.deepEqual(Object.keys(m), ['9']);
});

// founder 2026-12-09 ("Perfect! Build it!"): what goes on News — checks on real captions of the 9 Dec test read
import { wordFilter, shown, instagramItems, TOPICS } from './news-ticker/instagram-items.mjs';
import { sortPosts } from './news-ticker/instagram-reader.mjs';
test('word filter: the obvious no\'s; a paid tag never blocks an injury or schedule post', () => {
  assert.deepEqual(wordFilter('🔇'), { drop: 'no words' });
  assert.deepEqual(wordFilter('1+1=4'), { drop: 'no words' });
  assert.deepEqual(wordFilter('Vacation mode: 🔛 🐬🏝️☀️ conrad_maldives'), { drop: 'holiday' });
  assert.deepEqual(wordFilter('#AD Every breath counts👃 Optimizing my breathing and increasing nasal airflow with my_alary as I prepare'), { drop: 'paid post' });
  assert.deepEqual(wordFilter('Excited to be joining the Florida Flamingos this December! Grab your tickets at wtt.com/tickets'), { drop: 'exhibition' });
  // Fucsovics, 2 Dec: tagged #reklám but about his injury -> the model decides (mutation: a paid tag drops it)
  assert.deepEqual(wordFilter('#reklám | Az idei szezonom rövidebbre sikeredett: azon dolgozom, hogy visszatérjek, és magam mögött hagyjam a sérülésemet.'), { ask: true });
  assert.deepEqual(wordFilter('Pre-season in Mallorca 🇪🇸 Great to be back! rafanadalacademy'), { ask: true });
});
test('sorting: the filter first, the model for the rest, at most N calls a run, a failed call asked again', async () => {
  const posts = { a: { id: 'a', timestamp: '2026-12-08', caption: '🔇' }, b: { id: 'b', timestamp: '2026-12-07', caption: 'Back on tour really soon, can not wait' },
    c: { id: 'c', timestamp: '2026-12-06', caption: 'This defeat hurts a lot, but we will come back stronger' }, d: { id: 'd', timestamp: '2026-12-05', caption: 'Thanks to everyone for the support this week' } };
  let calls = 0;
  const fake = async (cap) => { calls++; if (/support/.test(cap)) return { error: 'HTTP 529' }; return { keep: true, topic: /tour/.test(cap) ? 'comeback' : 'reaction', english: cap, model: 'm' }; };
  const c = await sortPosts(posts, fake, 2);
  assert.equal(calls, 2, 'mutation: more model calls than the cap');
  assert.equal(posts.a.verdict.reason, 'no words');
  assert.equal(posts.b.verdict.topic, 'comeback'); assert.equal(posts.d.verdict, undefined, 'mutation: a failed call stored as a verdict');
  assert.deepEqual(c, { filtered: 1, asked: 2, kept: 2, failed: 0 });
  await sortPosts(posts, fake, 5); assert.equal(posts.d.verdict, undefined); assert.equal(posts.b.verdict.topic, 'comeback', 'a sorted post is never asked again');
});
test('items: a kept post on News in his words, translated; a number not in the caption or a wild length is never shown', () => {
  const alcaraz = { id: '1', key: '2382', timestamp: '2026-11-30T19:11:00+0000', permalink: 'https://www.instagram.com/p/DgYICDBiAUR/', caption: 'Esta derrota duele mucho, pero volveremos con más fuerza a representar los colores y la bandera de España! 🇪🇸  📸 Getty',
    verdict: { keep: true, topic: 'reaction', english: 'This defeat hurts a lot, but we will come back stronger to represent the colours and the flag of Spain!' } };
  const fucs = { id: '2', key: '1', timestamp: '2026-12-02T19:17:00+0000', permalink: 'https://www.instagram.com/p/DgdSSJRCDux/', caption: '#reklám | Az idei szezonom rövidebbre sikeredett, mint ahogyan azt terveztem: azon dolgozom, hogy visszatérjek.',
    verdict: { keep: true, topic: 'injury', english: 'My season turned out shorter than I planned: I am working to come back.' } };
  const it = instagramItems({ posts: { 1: alcaraz, 2: fucs }, nameOf: (k) => ({ 2382: 'Alcaraz', 1: 'Fucsovics' })[k] });
  assert.deepEqual(it.map((x) => [x.id, x.category, x.translated, x.sourceName]), [['ig-2', 'Injuries', true, 'Instagram'], ['ig-1', 'Tour News', true, 'Instagram']]);
  assert.equal(it[1].text, alcaraz.verdict.english); assert.equal(it[1].sourceUrl, alcaraz.permalink);
  assert.ok(!shown({ ...alcaraz, verdict: { ...alcaraz.verdict, english: 'This defeat at 2026 hurts.' } }), 'mutation: a number the caption never had');
  assert.ok(!shown({ ...alcaraz, verdict: { ...alcaraz.verdict, keep: false } }));
  // Cazaux, 6 Dec: a short English under a caption full of sponsor names is shown (mutation: a minimum length)
  assert.ok(shown({ caption: 'Back on tour really soon atptour ⏳⚒️ lacoste babolat extia_conseil supersparrow_official', verdict: { keep: true, topic: 'comeback', english: 'Back on tour really soon.' } }));
  assert.ok(!shown({ caption: 'Back soon', verdict: { keep: true, topic: 'comeback', english: 'I will be back on tour at the Australian Open after my long knee rehabilitation, my coach said today.' } }), 'mutation: an English far longer than the caption');
  assert.ok(!shown({ ...alcaraz, verdict: { ...alcaraz.verdict, topic: 'holiday' } }));
  assert.ok(TOPICS.every((t) => !/holiday|sponsor|exhibition/.test(t)));
});

import { tokenWarning, TOKEN_WARN_DAYS } from './news-ticker/instagram-reader.mjs';
test('token reminder: on Telegram from 14 days before the end, once a day; an invalid token at once', () => {
  const now = Date.parse('2027-01-20T08:00:00Z');
  assert.equal(TOKEN_WARN_DAYS, 14);
  assert.equal(tokenWarning({ valid: true, expiresAt: '2027-02-07T10:00:00.000Z' }, Date.parse('2027-01-20T08:00:00Z'), null), null, '18 days ahead: quiet');
  assert.match(tokenWarning({ valid: true, expiresAt: '2027-02-07T10:00:00.000Z' }, Date.parse('2027-01-25T08:00:00Z'), null), /expires on 2027-02-07 \(in 13 days\)/);
  assert.equal(tokenWarning({ valid: true, expiresAt: '2027-02-07T10:00:00.000Z' }, Date.parse('2027-01-25T20:00:00Z'), '2027-01-25'), null, 'mutation: warned twice a day');
  assert.match(tokenWarning({ valid: false }, now, null), /invalid or expired/);
  assert.equal(tokenWarning({ valid: true, expiresAt: null }, now, null), null, 'a token that never expires');
});

import { withAtp } from './news-ticker/instagram-handles.mjs';
import { readFileSync as rf } from 'node:fs';
test('handles: the ATP record wins over Wikidata; one handle is never two players; the committed table is checked', () => {
  const wd = { players: { 1: { key: '1', atp: 'Y268', handle: 'mikaelymer' }, 2: { key: '2', atp: 'X1', handle: 'onlywiki' } }, dropped: [] };
  const o = withAtp(wd, { players: { 1: { atp: 'Y268', handle: 'ymerjr', source: 'atptour.com player record' }, 3: { atp: 'Z1', handle: 'onlywiki', source: 'atptour.com player record' } } });
  assert.equal(o.players[1].handle, 'ymerjr', 'mutation: Wikidata over the ATP record');
  assert.ok(!o.players[2] && !o.players[3], 'mutation: a handle kept on two players');
  assert.ok(!withAtp(wd, { players: {}, removed: { 1: { reason: 'retired' } } }).players[1], 'mutation: a removed player still followed');
  const t = JSON.parse(rf(new URL('../news-quotes/instagram-atp.json', import.meta.url), 'utf8'));
  const rows = Object.values(t.players);
  assert.ok(rows.length >= 200, 'the table holds the checked players');
  // founder 2026-12-09: ten retired players removed (Monfils, Bautista Agut, Lestienne, Schwartzman, Kukushkin, Gombos, Goffin, Eubanks, Evans, Huesler)
  assert.equal(Object.keys(t.removed || {}).length, 10);
  const built = JSON.parse(rf(new URL('../news-quotes/instagram-handles.json', import.meta.url), 'utf8')).players;
  assert.ok(Object.keys(t.removed).every((k) => !built[k]), 'mutation: a removed player in the built handle list');
  assert.ok(rows.every((r) => /^[a-z0-9._]{1,30}$/.test(r.handle) && /^\d{4}-\d{2}-\d{2}$/.test(r.birth) && /^[A-Z]{3}$/.test(r.nat)), 'every row: a handle, a birth date and a nationality');
  assert.equal(new Set(rows.map((r) => r.handle)).size, rows.length, 'no handle on two players');
  assert.ok(rows.every((r) => ['atptour.com player record', 'Wikidata P2003'].includes(r.source) || /^founder-approved \(proof: .+\)$/.test(r.source)), 'every handle names its source (a founder-approved one its proof)');
});
