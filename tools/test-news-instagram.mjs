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
