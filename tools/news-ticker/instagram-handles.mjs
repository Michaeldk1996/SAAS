// Players' Instagram handles (founder 2026-12-09: "Instagram only through Meta's official API"). The handle comes from
// Wikidata's "Instagram username" (P2003) on the item that carries the player's ATP id (P536), joined to our player key by
// player-atp-aliases.json — an identity join, never a name. A handle two players share, or a player with two handles, is
// dropped (never guessed). Writes news-quotes/instagram-handles.json. Wikidata is CC0. Rules: .claude/rules/news-ticker.md
// "Instagram".
import fs from 'node:fs';

export function joinHandles(aliases, bindings) {
  const byAtp = new Map();
  for (const b of bindings || []) {
    const atp = String(b.atp && b.atp.value || '').toUpperCase(), ig = String(b.ig && b.ig.value || '').trim().replace(/^@/, '').toLowerCase();
    if (!atp || !/^[a-z0-9._]{1,30}$/.test(ig)) continue;
    if (!byAtp.has(atp)) byAtp.set(atp, { handles: new Set(), item: b.item && b.item.value });
    byAtp.get(atp).handles.add(ig);
  }
  const rows = [], dropped = [];
  for (const [key, code] of Object.entries(aliases || {})) {
    const w = byAtp.get(String(code).toUpperCase()); if (!w) continue;
    if (w.handles.size !== 1) { dropped.push({ key, atp: code, reason: 'two handles on one player' }); continue; }
    rows.push({ key: String(key), atp: String(code).toUpperCase(), handle: [...w.handles][0], wikidata: w.item || null });
  }
  const count = new Map(); rows.forEach((r) => count.set(r.handle, (count.get(r.handle) || 0) + 1));
  for (const r of rows.filter((x) => count.get(x.handle) > 1)) dropped.push({ key: r.key, atp: r.atp, reason: 'handle shared by two players' });
  return { players: Object.fromEntries(rows.filter((r) => count.get(r.handle) === 1).map((r) => [r.key, r])), dropped };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const aliases = JSON.parse(fs.readFileSync('player-atp-aliases.json', 'utf8'));
  const q = 'SELECT ?item ?atp ?ig WHERE { ?item wdt:P536 ?atp . ?item wdt:P2003 ?ig . }';
  const res = await fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'stennisfy-instagram-handles/1.0' } });
  if (!res.ok) { console.error('wikidata HTTP', res.status); process.exit(1); }
  const out = joinHandles(aliases, (await res.json()).results.bindings);
  const file = 'news-quotes/instagram-handles.json', tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ source: 'Wikidata P2003 on the ATP id (P536), joined by player-atp-aliases.json', builtAt: new Date().toISOString(), ...out }, null, 1));
  fs.renameSync(tmp, file);
  console.log(`instagram handles: ${Object.keys(out.players).length} players, ${out.dropped.length} dropped`);
}
