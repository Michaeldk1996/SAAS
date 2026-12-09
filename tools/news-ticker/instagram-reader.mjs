// Players' own Instagram posts through Meta's official API (founder 2026-12-09). The Instagram Graph API's Business
// Discovery reads a public Business / Creator account's recent posts through OUR professional account:
//   GET /{IG_USER_ID}?fields=business_discovery.username(<handle>){username,media.limit(N){id,caption,timestamp,permalink,media_type}}
// Secrets: IG_ACCESS_TOKEN (a long-lived token of the founder's Meta app) and IG_USER_ID (our Instagram professional
// account id). Without them the run says so and writes nothing — never a pass. Meta allows ~200 calls an hour per user:
// each run reads at most PER_RUN handles, the ones read longest ago first. A personal (non-professional) account cannot
// be read by the API: it is marked and asked again after a week. Posts kept POST_KEEP_DAYS. Writes news-quotes/instagram.json.
// Rules: .claude/rules/news-ticker.md "Instagram".
import fs from 'node:fs';

export const PER_RUN = 60, MEDIA_PER_ACCOUNT = 8, POST_KEEP_DAYS = 30, NOT_READABLE_RETRY_DAYS = 7, GRAPH = 'https://graph.facebook.com/v21.0';
// which handles to read now: never read, then read longest ago; a not-readable one only after its retry delay
export function dueHandles(players, state, nowMs, n = PER_RUN) {
  return Object.values(players || {}).filter((p) => { const s = (state || {})[p.handle]; return !(s && s.notReadable && nowMs - Date.parse(s.at) < NOT_READABLE_RETRY_DAYS * 864e5); })
    .sort((a, b) => String(((state || {})[a.handle] || {}).at || '').localeCompare(String(((state || {})[b.handle] || {}).at || '')) || a.handle.localeCompare(b.handle)).slice(0, n);
}
// one Graph answer -> { posts, notReadable, error }
export function postsFromAnswer(player, body, status) {
  const err = body && body.error;
  if (status !== 200 || err) {
    // 110 / "Invalid user id" / "Cannot find User": a personal account or a wrong handle — the API cannot read it
    const nr = err && (err.code === 110 || /cannot be found|invalid user id|not a business|cannot find user/i.test(String(err.error_user_msg || err.message || '')));
    return { posts: [], notReadable: !!nr, error: err ? `${err.code || status}: ${String(err.message || '').slice(0, 120)}` : `HTTP ${status}` };
  }
  const bd = body && body.business_discovery, media = (bd && bd.media && bd.media.data) || [];
  if (!bd || String(bd.username || '').toLowerCase() !== player.handle) return { posts: [], notReadable: true, error: 'answer for another account' };
  return { posts: media.filter((m) => m && m.id && m.timestamp && m.permalink).map((m) => ({ id: String(m.id), key: player.key, handle: player.handle,
    timestamp: m.timestamp, permalink: m.permalink, mediaType: m.media_type || null, caption: m.caption || '' })) };
}
export function mergePosts(prev, fresh, nowMs) {
  const by = new Map(Object.entries(prev || {}));
  for (const p of fresh) if (!by.has(p.id)) by.set(p.id, { ...p, readAt: new Date(nowMs).toISOString() });
  return Object.fromEntries([...by].filter(([, p]) => nowMs - Date.parse(p.timestamp) <= POST_KEEP_DAYS * 864e5));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const token = process.env.IG_ACCESS_TOKEN, me = process.env.IG_USER_ID;
  if (!token || !me) { console.log('instagram: SKIP — IG_ACCESS_TOKEN / IG_USER_ID not set (the founder\'s Meta app is not connected yet). Nothing read, NOT a pass.'); process.exit(0); }
  const players = (JSON.parse(fs.readFileSync('news-quotes/instagram-handles.json', 'utf8')).players) || {};
  const file = 'news-quotes/instagram.json', old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { posts: {}, state: {} };
  const now = Date.now(), state = { ...(old.state || {}) }, fresh = [];
  let read = 0, failed = 0, notReadable = 0, limited = false;
  for (const p of dueHandles(players, state, now)) {
    const url = `${GRAPH}/${me}?fields=${encodeURIComponent(`business_discovery.username(${p.handle}){username,media.limit(${MEDIA_PER_ACCOUNT}){id,caption,timestamp,permalink,media_type}}`)}&access_token=${encodeURIComponent(token)}`;
    let status = 0, body = null;
    try { const r = await fetch(url); status = r.status; body = await r.json().catch(() => null); } catch (e) { status = 0; }
    const err = body && body.error;
    if (err && (err.code === 4 || err.code === 17 || err.code === 32 || err.code === 613)) { limited = true; console.log('instagram: rate limit reached, stopping this run'); break; }
    if (err && (err.code === 190 || err.code === 102)) { console.error('::error::instagram: the access token is invalid or expired — renew IG_ACCESS_TOKEN'); process.exit(1); }
    const got = postsFromAnswer(p, body, status);
    state[p.handle] = { at: new Date(now).toISOString(), ...(got.notReadable ? { notReadable: true } : {}), ...(got.error ? { error: got.error } : {}) };
    if (got.error) { got.notReadable ? notReadable++ : failed++; } else { read++; fresh.push(...got.posts); }
  }
  const posts = mergePosts(old.posts, fresh, now), tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ updatedAt: new Date(now).toISOString(), posts, state }, null, 1)); fs.renameSync(tmp, file);
  console.log(`instagram: ${read} accounts read, ${notReadable} not readable by the API, ${failed} failed${limited ? ', rate limited' : ''}; ${Object.keys(posts).length} posts held`);
}
