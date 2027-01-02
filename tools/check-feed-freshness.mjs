#!/usr/bin/env node
// The hosted career-splits job and the site's Data paused indicator share the same age limit.
// Usage: node tools/check-feed-freshness.mjs [--now ISO] [--root DIR]
import fs from 'node:fs';
import path from 'node:path';
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const ROOT = arg('--root') || process.cwd();
const NOW = arg('--now') ? new Date(arg('--now')) : new Date();
export const PAUSE_DAYS = 2;   // = SF_FEED_PAUSE_DAYS on the page: a daily build, one missed run + margin
export function careerSplitsAge(tour, now) {
  const f = tour && tour.fetchedAt;
  if (!f || !/^\d{8}$/.test(String(f))) return null;
  const at = Date.UTC(+String(f).slice(0, 4), +String(f).slice(4, 6) - 1, +String(f).slice(6, 8));
  const asOf = new Date(at).toISOString().slice(0, 10);
  if (asOf.replace(/-/g, '') !== String(f) || at > now.getTime()) return null;
  return { asOf, ageDays: Math.floor((now.getTime() - at) / 86400000) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const file = path.join(ROOT, 'career-splits-tour.json');
  if (!fs.existsSync(file)) { console.log('::error title=Feed freshness::career-splits-tour.json missing'); process.exit(1); }
  const a = careerSplitsAge(JSON.parse(fs.readFileSync(file, 'utf8')), NOW);
  if (!a) { console.log('::error title=Feed freshness::career-splits-tour.json has a missing, invalid or future build date (fetchedAt)'); process.exit(1); }
  console.log(`career-splits: last built ${a.asOf} (${a.ageDays} day(s) ago; paused at >= ${PAUSE_DAYS})`);
  if (a.ageDays >= PAUSE_DAYS) {
    console.log(`::error title=Feed freshness::career-splits stopped updating — last built ${a.asOf}, ${a.ageDays} days ago. Check the BSP career-splits refresh workflow and its provider response.`);
    process.exit(1);
  }
  console.log('ok: career-splits is current');
}
