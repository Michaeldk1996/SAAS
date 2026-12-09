// Players' Instagram posts on News (founder 2026-12-09: "Perfect! Build it!"). Only a post where the player says something
// about his tennis: an injury or his health, his schedule, a comeback or a break, a coach / team / racquet change, a real
// reaction to a result or his season, ranking news. Never: holidays, travel, food, family, fashion, sponsor posts,
// exhibitions (World Team Tennis and the like), a post with no words, a repost, or a bare result ("We did it! 🏆").
// Founder rulings 2026-12-09: a paid tag does NOT block a post that states an injury or a schedule (Fucsovics, 2 Dec);
// exhibitions stay off; plain result posts stay off. Two passes: a strict word filter drops the obvious no's, then one
// model call per new post decides the rest and gives the English. Unclear = off. Rules: .claude/rules/news-ticker.md
// "Instagram".
const API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = process.env.NEWS_TRANSLATE_MODEL || 'claude-opus-5-5';

const PAID = /#(ad|ads|advert|anzeige|werbung|reklám|reklam|publicidad|publicité|pub|sponsored|sponsorizzato|patrocinado|spon)\b|\bpaid partnership\b/i;
const HEALTH_OR_PLAN = /\b(injur|surgery|operat|rehab|recover|lesi[oó]n|infortun|blessure|sérül|kontuz|uraz|back on (?:court|tour)|return|comeback|regres|ritorno|retour|visszatér|pre-?season|season (?:start|debut)|i(?:'| wi)ll (?:play|be) (?:in|at)|see you in|withdraw|pull(?:ed)? out|retire)/i;
const HOLIDAY = /\b(vacation|holiday|vacaciones|vacanze|vacances|island time|beach|mode avion|phone on dnd|trip of a lifetime)\b/i;
const EXHIBITION = /\b(world ?team ?tennis|worldteamtennis|wtt\.com|exhibition|exho|ultimate tennis showdown|six kings|tie break tens)\b/i;
// a caption with fewer than 3 words of letters is "no words" (emojis, "🇫🇷", "BTS", "1+1=4")
const words = (s) => (String(s || '').match(/\p{L}{2,}/gu) || []).length;

// -> { drop: reason } | { ask: true }  (ask = the model decides)
export function wordFilter(caption) {
  const c = String(caption || '');
  if (words(c) < 3) return { drop: 'no words' };
  if (EXHIBITION.test(c)) return { drop: 'exhibition' };
  if (PAID.test(c) && !HEALTH_OR_PLAN.test(c)) return { drop: 'paid post' };
  if (HOLIDAY.test(c) && !HEALTH_OR_PLAN.test(c)) return { drop: 'holiday' };
  return { ask: true };
}

export const TOPICS = ['injury', 'schedule', 'comeback', 'team', 'reaction', 'season', 'ranking'];
const SYSTEM = `You sort a professional tennis player's Instagram caption for a tennis news feed. Answer with JSON only:
{"keep": true|false, "topic": "injury"|"schedule"|"comeback"|"team"|"reaction"|"season"|"ranking"|"none", "english": "..."}
keep = true only when the caption itself says something about his tennis career that a tennis bettor or fan would want as news:
- injury: an injury, illness, surgery, rehab, his fitness or a forced stop
- schedule: a named event or place where he plays or prepares next, or an event he skips ("Pre-season in Mallorca",
  "Brussels, Paris and Stockholm to finish the season"); NOT "see you Saturday" / "next match Thursday" during an event
- comeback: returning to the tour or taking a break
- team: a coach, team, racquet or equipment change
- reaction: his real reaction to a result, with more than the result itself (how he feels, what went wrong, what next)
- season: a look back on his season with substance (not only "thank you")
- ranking: a ranking milestone he states
keep = false for: holidays, travel, food, family, friends, fashion, events, sponsors or products, charity, exhibitions or team-tennis leagues,
a bare result or celebration ("We did it!", "Match 1 ✔️", "Let's go!", "Vamos!"), a caption that only thanks people, motivational quotes,
anything unclear. A paid or sponsor tag does not make it false when the caption also states an injury or his schedule; then judge the rest.
english = the caption in English, translated sentence by sentence (the same caption when already English), with every name and number kept,
hashtags, @handles, sponsor or brand names, photo credits ("Photo: Getty", "📸 ATP") and emojis removed; "" when keep is false.`;

const strip = (c) => String(c || '').replace(/[#@][\p{L}\p{N}_.]+/gu, '').replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '').replace(/\s+/g, ' ').trim();

// one model call -> { keep, topic, english } | { error }
export async function classifyPost(caption, apiKey = process.env.ANTHROPIC_API_KEY, fetchFn = fetch) {
  if (!apiKey) return { error: 'no-key' };
  const body = { model: MODEL, max_tokens: 1500, output_config: { effort: 'low' }, system: SYSTEM, messages: [{ role: 'user', content: String(caption) }] };
  const res = await fetchFn(API_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) });
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const data = await res.json();
  if (data.stop_reason === 'refusal' || data.stop_reason === 'max_tokens') return { error: `stop_reason ${data.stop_reason}` };
  const t = String(((data.content || []).find((b) => b.type === 'text') || {}).text || '');
  let v; try { v = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch (e) { return { error: 'not JSON' }; }
  return { keep: v.keep === true, topic: TOPICS.includes(v.topic) ? v.topic : 'none', english: String(v.english || '').trim(), model: MODEL };
}

// the stored verdict -> shown or not (a kept post needs a known topic and English that is a faithful rendering)
export function shown(post) {
  const v = post && post.verdict;
  if (!v || !v.keep || !TOPICS.includes(v.topic) || !v.english) return false;
  // a faithful rendering: every number in the English is in the caption, and its length is in proportion (captions run
  // without full stops and name countries in their own language, so translate.mjs's sentence and name checks do not fit)
  const plain = strip(post.caption), en = String(v.english), nums = (x) => (String(x).match(/\d+(?:[.,]\d+)*/g) || []);
  if (nums(en).some((n) => !nums(plain).includes(n))) return false;
  // never longer than the caption allows (tags and sponsor names drop out, so a much shorter English is normal)
  return en.length <= 2.5 * Math.max(1, plain.length);
}

// posts (news-quotes/instagram.json) -> News items, one per kept post; names = key -> surname as the site prints it
export function instagramItems({ posts, nameOf = () => null }) {
  const out = [];
  for (const p of Object.values(posts || {})) {
    if (!shown(p)) continue;
    const name = nameOf(p.key); if (!name) continue;
    const en = p.verdict.english, translated = en.replace(/\s+/g, ' ').toLowerCase() !== strip(p.caption).toLowerCase();
    out.push({ id: `ig-${p.id}`, type: 'instagram', category: p.verdict.topic === 'injury' ? 'Injuries' : 'Tour News', topic: p.verdict.topic,
      playerId: String(p.key), player: name, timestamp: p.timestamp, timestampKind: 'posted (Instagram)',
      text: en, ...(translated ? { originalText: p.caption, translated: true } : { translated: false }),
      sourceName: 'Instagram', sourceUrl: p.permalink, basis: "the player's own Instagram post, read through Meta's official API", language: 'en' });
  }
  return out.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}
