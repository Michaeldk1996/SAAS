#!/usr/bin/env node
// Grand Slam match articles from atptour.com, read on the founder's Mac (founder 2026-12-02: "ATP told me in the meeting
// it's fine; it's public, they just don't like bots"). Grand Slam reports have no Tennis TV commentary, so ATP's match
// report and reaction pieces are their source: notes in our own words + the players' quotes (never their text).
//
// HOW (like tools/photos/fetch-headshots.mjs): a visible Chrome window on the Mac, which ATP serves like any visitor.
// RULES (tools/test-atp-slam-reader.js):
//   - read only ATP's news list of the event (news-filter-results/<event>) and the match articles it links, this season;
//   - one page at a time, PACE_MS apart;
//   - if ATP shows its "verify you are human" page, STOP at once (exit 3) and say so: never click it, never retry past it;
//   - an article already stored is not read again; every write is atomic;
//   - the text is stored only in the private ops repo by the caller (refresh-atp-slam.sh), never in this repo.
// Usage: node tools/news-ticker/atp-slam-reader.mjs --event us-open-560 --season 2026 --out <dir> [--max 40]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SLAM_EVENTS = { 'australian-open-580': 'Australian Open', 'roland-garros-520': 'Roland Garros', 'wimbledon-540': 'Wimbledon', 'us-open-560': 'US Open' };
export const PACE_MS = 9000;
// a match report or a reaction piece; previews, schedules, doubles, juniors, features and the rest are not about one match
export const NOT_A_MATCH = /doubles|mixed|junior|boys|girls|qualif|exhibition|wild-?card|withdraw|entry-list|prize|schedule|draw|preview|resource|poll|celebrit|rain|cancelled|results|history|fantasy|no-1-club|race|record|surfaces|facts|five-|longform|breakthrough|media-day|takeaways|feature|anniversary|flashback|hair|inspiration|latest-finishes|beyond-the-numbers|journey|announce|chase|streak|coaches-corner|confusion|hall-of-fame|movie|matches-to-watch|scouting|all-you-need|story-of|racquets|live-race|celebrat/;
export const isMatchArticle = (slug, season) => new RegExp(`-${season}(?:-|$)`).test(slug) && !NOT_A_MATCH.test(slug);
export const isChallenge = (title) => /just a moment|attention required|verify you are human|security verification/i.test(String(title || ''));
// the article body: from the byline to "READ MORE NEWS"
export function articleBody(text) {
  const t = String(text || ''), a = t.indexOf('\nBy '), b = t.indexOf('READ MORE NEWS');
  if (a < 0 || b <= a) return null;
  return t.slice(t.indexOf('\n', a + 1) + 1, b).replace(/\n{3,}/g, '\n\n').trim();
}

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
async function main() {
  const event = arg('event'), season = String(arg('season', new Date().getUTCFullYear())), out = arg('out'), max = Number(arg('max', 60));
  if (!SLAM_EVENTS[event] || !out) { console.error('usage: --event <' + Object.keys(SLAM_EVENTS).join('|') + '> --season YYYY --out <dir>'); process.exit(2); }
  fs.mkdirSync(out, { recursive: true });
  const write = (f, s) => { fs.writeFileSync(f + '.tmp', s); fs.renameSync(f + '.tmp', f); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stennisfy-atp-slam-')), port = 9500 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=900,700', '--window-position=40,40', 'about:blank'], { stdio: 'ignore' });
  process.on('exit', () => { try { chrome.kill(); } catch {} try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} });
  let ws;
  for (let i = 0; i < 80 && !ws; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); ws = (l.find((t) => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} if (!ws) await sleep(250); }
  if (!ws) { console.error('atp-slam: Chrome did not start'); process.exit(2); }
  const sock = new WebSocket(ws); let mid = 0; const pend = new Map();
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((res) => { const id = ++mid; pend.set(id, res); sock.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result && r.result.result.value; };
  await send('Page.enable');
  // open a page and wait for it; ATP's own check page = stop (exit 3), never past it
  const open = async (url) => {
    await send('Page.navigate', { url });
    let title = '';
    for (let i = 0; i < 40; i++) { await sleep(500); title = await ev('document.readyState === "complete" ? document.title : ""').catch(() => ''); if (title) break; }
    if (isChallenge(title)) { console.error(`atp-slam: STOP — ATP shows its human check on ${url}. Nothing clicked; nothing more read this run.`); process.exit(3); }
    return title;
  };
  // 1. the event's news list, "Load More" until this season's start
  await open(`https://www.atptour.com/en/news/news-filter-results/${event}`);
  const links = async () => ev(`[...new Set([...document.querySelectorAll('a[href*="/en/news/"]')].map(a => a.getAttribute('href')))]`);
  for (let i = 0; i < 12; i++) {
    const have = await links();
    if (have.some((h) => new RegExp(`-${Number(season) - 1}(?:-|$)`).test(h))) break;
    const clicked = await ev(`(() => { const b = [...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Load More'); if (!b) return false; b.click(); return true; })()`);
    if (!clicked) break;
    await sleep(2500);
  }
  const slugs = [...new Set((await links()).map((h) => String(h).split('/en/news/').pop().replace(/[?#].*$/, '')))].filter((s) => isMatchArticle(s, season));
  const idxFile = path.join(out, 'index.json'), idx = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : { event, season, articles: {} };
  const todo = slugs.filter((s) => !idx.articles[s]).slice(0, max);
  console.log(`atp-slam: ${SLAM_EVENTS[event]} ${season}: ${slugs.length} match articles listed, ${todo.length} new`);
  // 2. each new article, one at a time
  for (const slug of todo) {
    await sleep(PACE_MS);
    const url = `https://www.atptour.com/en/news/${slug}`, title = await open(url);
    const page = await ev(`({ text: document.body.innerText, ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent).join('\\n') })`);
    const body = articleBody(page && page.text);
    if (!body) { idx.articles[slug] = { url, title, readAt: new Date().toISOString(), body: false }; continue; }
    const date = ((String(page.ld).match(/"datePublished"\s*:\s*"([^"]+)"/) || [])[1]) || null;
    write(path.join(out, slug + '.json'), JSON.stringify({ slug, url, title: String(title).replace(/\s*\|\s*ATP Tour.*$/, ''), datePublished: date, readAt: new Date().toISOString(), body }, null, 1));
    idx.articles[slug] = { url, title, readAt: new Date().toISOString(), body: true };
    write(idxFile, JSON.stringify(idx, null, 1));
    console.log(`atp-slam: read ${slug} (${body.split(/\s+/).length} words)`);
  }
  write(idxFile, JSON.stringify(idx, null, 1));
  process.exit(0);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
