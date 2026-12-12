// News ticker — @EntryLists on X, read automatically (founder 2026-12-07: "use the entrylist update account").
// Run by .github/workflows/entrylists.yml every 15 minutes. Reads ONLY the posts newer than the last one seen (X bills
// per post read: measured 60 posts from 22 Apr to 9 Nov 2026, about $0.05 a month) and appends them, raw, to
// news-quotes/entrylists.json. The news ticker build (withdrawals.mjs) turns them into withdrawal items.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const X_USER = '816019548545699840';   // @EntryLists (cached: a user lookup is billed)
export const MAX_POSTS = 100;                  // one page per run, never more
export const KEEP_DAYS = 400;                  // a season and a bit

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const wr = (f, o) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(o, null, 1) + '\n'); fs.renameSync(t, f); };

// new posts on top of the stored ones, one per id, newest first, older than KEEP_DAYS dropped
export function mergePosts(stored, fresh, nowIso) {
  const by = new Map((stored || []).map((p) => [p.id, p]));
  for (const p of fresh || []) if (p && p.id && !by.has(p.id)) by.set(p.id, p);
  const cut = Date.parse(nowIso) - KEEP_DAYS * 86400000;
  return [...by.values()].filter((p) => Date.parse(p.at) >= cut).sort((a, b) => (BigInt(a.id) > BigInt(b.id) ? -1 : 1));
}

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
  const nowIso = arg('now', new Date().toISOString()), DIR = path.resolve(arg('dir', ROOT));
  const stateFile = path.join(DIR, 'news-quotes/entrylists-state.json'), outFile = path.join(DIR, 'news-quotes/entrylists.json');
  const state = rd(stateFile, null), tok = process.env.X_BEARER_TOKEN;
  if (!state || !state.lastSeenId) { console.error('entrylists: no lastSeenId in the state file — refusing to read the whole timeline'); process.exit(1); }
  if (!tok) { console.error('entrylists: X_BEARER_TOKEN is not set'); process.exit(1); }
  const p = new URLSearchParams({ max_results: String(MAX_POSTS), since_id: state.lastSeenId, 'tweet.fields': 'created_at', exclude: 'retweets,replies' });
  const r = await fetch(`https://api.x.com/2/users/${X_USER}/tweets?${p}`, { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error(`entrylists: X API ${r.status} ${JSON.stringify(j).slice(0, 200)}`); process.exit(1); }
  const posts = (j.data || []).map((t) => ({ id: t.id, at: String(t.created_at).replace(/\.000Z$/, 'Z'), text: t.text }));
  if (posts.length) {   // an empty poll writes nothing, so it commits nothing
    state.postsRead = (state.postsRead || 0) + posts.length; state.updatedAt = nowIso;
    state.lastSeenId = posts.map((x) => x.id).sort((a, b) => (BigInt(a) > BigInt(b) ? -1 : 1))[0];
    const store = rd(outFile, { account: 'EntryLists', posts: [] });
    store.posts = mergePosts(store.posts, posts, nowIso);
    wr(outFile, store); wr(stateFile, state);
  }
  console.log(`entrylists: ${posts.length} new post(s)`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
