#!/usr/bin/env node
// tools/news-ticker/atp-slam-reader.mjs: which ATP pages it reads, the body it keeps, and the stop on ATP's human check.
const assert = require('assert');
(async () => {
  const m = await import('./news-ticker/atp-slam-reader.mjs');
  let n = 0; const ok = (c, msg) => { assert.ok(c, msg); n++; };
  // match reports and reaction pieces of the season are read; everything else on the event's list is not
  for (const s of ['djokovic-navone-us-open-2026-r1', 'alcaraz-faria-us-open-2026-wednesday', 'djokovic-us-open-2026-r1-reaction', 'zverev-shelton-us-open-2026-final-report']) ok(m.isMatchArticle(s, '2026'), s);
  for (const s of ['us-open-2026-schedule', 'us-open-2026-doubles-final', 'story-of-the-2026-season', 'djokovic-us-open-2026-r1-upset-shocking-facts', 'us-open-2026-qualifying-final', 'zverev-shelton-us-open-2026-final-preview', 'kudla-tiafoe-us-open-2026-feature', 'alcaraz-us-open-2025-final-reaction']) ok(!m.isMatchArticle(s, '2026'), 'not read: ' + s);
  // ATP's human check stops the run: every wording it uses
  for (const t of ['Just a moment...', 'Attention Required! | Cloudflare', 'Performing security verification']) ok(m.isChallenge(t), t);
  ok(!m.isChallenge('Navone stuns physically ailing Djokovic at US Open | ATP Tour | Tennis'), 'an article title is not a check');
  // the body is the text between the byline and "READ MORE NEWS"; a page without them gives none
  ok(m.articleBody('LATEST\nNews\nTitle\nBy ATP Staff\n\nNavone stunned Djokovic.\n\nREAD MORE NEWS\nView All') === 'Navone stunned Djokovic.', 'body');
  ok(m.articleBody('Story of the 2026 Season\nno byline here') === null, 'no body without a byline');
  ok(m.SLAM_EVENTS['us-open-560'] === 'US Open' && Object.keys(m.SLAM_EVENTS).length === 4, 'the four Slams only');
  console.log(`test-atp-slam-reader: ${n} passed`);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
