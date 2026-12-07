#!/usr/bin/env node
// Read-only measurement: write the full report (compose.mjs) for every finished match of the live news ticker in a
// scratch folder and print each text with its fact-check result. Publishes nothing. Needs ANTHROPIC_API_KEY.
// Usage: node tools/news-ticker/compose-probe.mjs [--base URL] [--only 1681]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', 'https://app.stennisfy.com').replace(/\/$/, ''), only = arg('only', null);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-probe-'));
const get = async (p) => { const r = await fetch(`${BASE}/${p}`, { signal: AbortSignal.timeout(90000) }); if (!r.ok) return null; const f = path.join(dir, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); return f; };
for (const f of ['matches.json', 'draw-matches.json', 'mto-matches.json', 'surface-ratings.json', 'player-index.json', 'tournament-progression.json', 'news-ticker.json', 'playing-styles.json']) await get(f);
// --ratings <file>: the averages as they stood before the event (a past event's report must not read later matches)
if (arg('ratings', null)) fs.copyFileSync(arg('ratings'), path.join(dir, 'surface-ratings.json'));
const ix = JSON.parse(fs.readFileSync(path.join(dir, 'news-ticker.json'), 'utf8'));
for (const t of ix.tournaments || []) await get(t.file);
// --seed <file> ({eventKey: {text}}): reports written in an earlier probe run count as round-8 reports for the phrase quotas
if (arg('seed', null)) { const seed = JSON.parse(fs.readFileSync(arg('seed'), 'utf8'));
  for (const t of ix.tournaments || []) { const f = path.join(dir, t.file), j = JSON.parse(fs.readFileSync(f, 'utf8')); let n = 0;
    for (const x of j.items || []) if (x.type === 'report' && seed[String(x.eventKey)]) { x.composed = { ...(x.composed || {}), rules: 8, body: seed[String(x.eventKey)].text, ...(seed[String(x.eventKey)].at ? { at: seed[String(x.eventKey)].at } : {}) }; n++; }
    if (n) { fs.writeFileSync(f, JSON.stringify(j)); console.log(`seed: ${n} reports in ${t.file}`); } } }
const cards = [...Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'matches.json'), 'utf8'))), ...Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'draw-matches.json'), 'utf8')).matches || {}).map((x) => x.match)]
  .filter((m) => m && m.tourBadge === 'ATP' && (!only || String(m.tournamentKey) === only));
// --cards <file>: board cards rebuilt read-only for matches that left the board and the draw store (a JSON array in the
// board's own card shape); they join the scratch board so the builder writes their reports. Nothing is published.
const extra = arg('cards', null) ? JSON.parse(fs.readFileSync(arg('cards'), 'utf8')) : [];
for (const m of extra) if (!cards.some((c) => c.id === m.id)) cards.push(m);
if (only || extra.length) { const raw = JSON.parse(fs.readFileSync(path.join(dir, 'matches.json'), 'utf8')), b = Array.isArray(raw) ? raw : Object.values(raw); fs.writeFileSync(path.join(dir, 'matches.json'), JSON.stringify([...b.filter((m) => m && (!only || String(m.tournamentKey) === only)), ...extra])); }
const keys = new Set(), eks = new Set();
for (const m of cards) { eks.add(String(m.id).split('-').slice(1).join('-')); keys.add(m.p1Key); keys.add(m.p2Key); }
for (const e of eks) await get(`pbp/${e}.json`);
for (const k of keys) if (k != null) await get(`career-history/${k}.json`);
fs.cpSync(path.join(ROOT, 'news-quotes'), path.join(dir, 'news-quotes'), { recursive: true });
if (fs.existsSync(path.join(ROOT, 'data'))) fs.cpSync(path.join(ROOT, 'data'), path.join(dir, 'data'), { recursive: true });
// --notes <file>: a measurement of the match notes (founder 2026-11-26). The file holds highlights transcripts
// ({results:[{eventKey, transcript}]}); each becomes notes in the scratch commentary.json, then only those matches are
// written. The report each match shows on the site today is printed beside the new one.
const notesFile = arg('notes', null), before = new Map();
if (notesFile) {
  const { notesFromCommentary } = await import('./ttv-interviews.mjs');
  const { surnameOf } = await import('./humanise.mjs');
  const cf = path.join(dir, 'news-quotes', 'commentary.json'), cj = JSON.parse(fs.readFileSync(cf, 'utf8'));
  const eksN = [];
  // several transcript files (comma-separated); --compose <eventKeys> writes only those reports (the other matches still give their notes, for the memory across matches)
  const writeOnly = arg('compose', null) ? arg('compose', '').split(',') : null;
  for (const r of notesFile.split(',').flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')).results || [])) {
    const m = cards.find((c) => String(c.id).split('-').slice(1).join('-') === String(r.eventKey));
    if (!m || !r.transcript) { console.log(`NOTES ${r.eventKey}: no card or no transcript`); continue; }
    const n = await notesFromCommentary(r.transcript, [surnameOf(m.p1), surnameOf(m.p2)]);
    console.log(`\nNOTES ${r.eventKey} ${m.p1} v ${m.p2}: ${n.status}, ${n.notes.length} kept, ${(n.dropped || []).length} dropped, usage ${JSON.stringify(n.usage || null)}`);
    for (const x of n.notes) console.log(`  + ${x.player} · ${x.heading} · ${x.tone}${x.set ? ` · set ${x.set}${x.games ? ' ' + x.games : ''}` : ''}: ${x.note}`);
    for (const x of n.dropped || []) console.log(`  - dropped (${x.why}): ${x.note}`);
    if (n.status === 'ok' && n.notes.length) { cj.byMatch[r.eventKey] = { ...(cj.byMatch[r.eventKey] || { at: new Date().toISOString() }), notes: n.notes }; eksN.push(String(r.eventKey)); }
  }
  fs.writeFileSync(cf, JSON.stringify(cj));
  for (const t of ix.tournaments || []) for (const x of JSON.parse(fs.readFileSync(path.join(dir, t.file), 'utf8')).items || []) if (x.type === 'report' && (eksN.includes(String(x.eventKey)) || (writeOnly && writeOnly.includes(String(x.eventKey)))) && (!writeOnly || writeOnly.includes(String(x.eventKey)))) before.set(x.id, x.text);
  // --compose writes every listed match, notes or none (AO R2: 9 matches without notes were silently skipped)
  process.env.NEWS_COMPOSE_ONLY = writeOnly ? writeOnly.join(',') : eksN.join(',');
}
process.argv.push('--dir', dir);
const { build } = await import('./build-news-ticker.mjs');
const s = await build({ nowIso: new Date().toISOString(), times: null });
for (const f of fs.readdirSync(path.join(dir, 'news-ticker'))) {
  for (const x of JSON.parse(fs.readFileSync(path.join(dir, 'news-ticker', f), 'utf8')).items || []) {
    // a match written in this run is printed whether or not the site already had a report for it (Paris 2026: 5 paid reports were written and not printed)
    if (x.type !== 'report' || !x.composed || (notesFile && !before.has(x.id) && !String(process.env.NEWS_COMPOSE_ONLY || '').split(',').includes(String(x.eventKey)))) continue;
    console.log(`\n######## ${x.id} ${x.player} d. ${x.opponent} (${x.round}) — ${x.composed.status}, ${x.composed.tries} tr${x.composed.tries === 1 ? 'y' : 'ies'}${x.composed.failures ? ' — ' + x.composed.failures.join(' | ') : ''}`);
    if (before.has(x.id)) console.log(`---- ON THE SITE TODAY ----\n${before.get(x.id)}\n---- WITH THE NOTES ----`);
    console.log(x.text);
    if (x.composed.rejected) console.log(`REJECTED ${x.id}\n${x.composed.rejected}\nEND-REJECTED`);
    if (x.composed.retryWhy) console.log(`RETRYWHY ${x.id} ${JSON.stringify(x.composed.retryWhy)}`);
    if (x.composed.usage) console.log(`USAGE ${x.id} ${JSON.stringify(x.composed.usage)} words ${String(x.composed.body || '').split(/\s+/).length}`);
  }
}
console.log('\nCOMPOSE-PROBE ' + JSON.stringify({ composed: s.composed || 0, failed: s.composeFailed || 0, failures: s.composeFailures || [], reports: s.reports, errors: s.voice.errors, lastError: s.voice.lastError, tokens: s.voice.tokens, reportErrors: s.reportErrors }));
