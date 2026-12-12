// Facts from articles (founder 2026-12-09): one checked line from one sentence; each check names the mutation it catches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { factsFromParagraphs, articleFactItems } from './news-ticker/article-facts.mjs';

const players = [{ key: '1', surname: 'Ruud' }, { key: '2', surname: 'Sinner' }, { key: '3', surname: 'Draper' }, { key: '4', surname: 'Davidovich Fokina' }];
const f = (t, published = '2026-12-08T10:00:00Z') => factsFromParagraphs({ pars: [t], players, url: 'https://x/a', sourceName: 'Outlet', published }).map((r) => `${r.playerKey}:${r.kind}:${r.fact}`);

test('surgery, coach and schedule lines in our words', () => {
  assert.deepEqual(f('Casper Ruud underwent surgery on his right knee on Monday.'), ['1:surgery:had surgery on his right knee']);
  assert.deepEqual(f('Draper will undergo minor wrist surgery next week, his team said.'), ['3:surgery:will have surgery on his wrist']);
  assert.deepEqual(f('Sinner has split with his coach Darren Cahill after four seasons.'), ['2:coach:split with his coach Darren Cahill']);
  assert.deepEqual(f('Davidovich Fokina has hired Fernando Verdasco as his new coach.'), ['4:coach:has a new coach, Fernando Verdasco']);
  assert.deepEqual(f('Ruud will start his season at the United Cup in Perth.'), ['1:schedule:will start his season at United Cup']);
  assert.deepEqual(f('Draper has withdrawn from the Brisbane International.'), ['3:schedule:will miss Brisbane International']);
});
test('never a guess: speculation, quotes, history, two players, no player', () => {
  assert.deepEqual(f('Ruud could undergo surgery on his knee.'), [], 'mutation: "could" kept');
  // founder 2026-12-10, the Sinner reports (ESPN, Sky, Tennishead): every wording of the same fact
  assert.deepEqual(f('Jannik Sinner has undergone a "minor" operation on his bothersome right knee after it didn\'t respond well enough to other treatments.'), ['2:surgery:had surgery on his right knee']);
  assert.deepEqual(f('Jannik Sinner undergoes surgery on his right knee.'), ['2:surgery:had surgery on his right knee']);
  assert.deepEqual(f('Jannik Sinner undergoes successful knee surgery.'), ['2:surgery:had surgery on his knee']);
  assert.deepEqual(f('Sinner said "it was a minor operation on my knee".'), [], 'mutation: a quoted sentence kept');
  assert.deepEqual(f('Sinner reportedly split with his coach Darren Cahill.'), [], 'mutation: "reportedly" kept');
  assert.deepEqual(f('“I had surgery on my knee,” Ruud said.'), [], 'mutation: a quote kept');
  assert.deepEqual(f('Ruud, who had surgery on his knee in 2023, won today.'), [], 'mutation: an old surgery told as news');
  assert.deepEqual(f('Ruud had knee surgery last year.'), [], 'mutation: "last year" kept');
  assert.deepEqual(f('Ruud and Draper have withdrawn from the Brisbane International.'), [], 'mutation: two subjects');
  assert.deepEqual(f('The Norwegian underwent surgery on his right knee.'), [], 'mutation: a subject we cannot name');
  assert.deepEqual(f('Ruud did not split with his coach Pedro Clar.'), [], 'mutation: a negation kept');
});
test('items: one per player per fact, the first article, our words; another season left out', () => {
  const rows = [{ playerKey: '1', kind: 'surgery', fact: 'had surgery on his right knee', published: '2026-12-08T10:00:00Z', sourceName: 'A', sourceUrl: 'u1' },
    { playerKey: '1', kind: 'surgery', fact: 'had surgery on his right knee', published: '2026-12-07T09:00:00Z', sourceName: 'B', sourceUrl: 'u2' },
    { playerKey: '2', kind: 'coach', fact: 'split with his coach Darren Cahill', published: '2025-12-01T00:00:00Z' }];
  const it = articleFactItems({ rows, nameOf: (k) => ({ 1: 'Ruud', 2: 'Sinner' })[k], season: '2026' });
  assert.equal(it.length, 1);
  assert.equal(it[0].text, 'Ruud had surgery on his right knee.');
  assert.equal(it[0].timestamp, '2026-12-07T09:00:00Z'); assert.equal(it[0].sourceUrl, 'u2'); assert.equal(it[0].sources, 2);
  assert.equal(it[0].category, 'Injuries');
  assert.equal(articleFactItems({ rows, nameOf: () => null, season: '2026' }).length, 0, 'no name = not told');
});
