// News ticker — facts from the articles we already read (founder 2026-12-09: "a surgery, a coach change, a schedule
// change, written as one checked line"). The readers that open every relevant article (outlet-reader.mjs: the allowed
// outlets and atptour.com) hand each article's paragraphs here, next to the withdrawal reasons. A row is kept only when
// ONE sentence states the fact plainly about ONE of our players named before the verb: no quote, no "could / might /
// reportedly / plans to", no other player named between him and the verb. The row holds our own short line, never the
// article's text. Rules: .claude/rules/news-ticker.md "Facts from articles".
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BODY = '(?:knee|ankle|wrist|shoulder|back|lower back|hip|elbow|foot|abdomen|hamstring|calf|thigh|groin|arm|leg|neck|toe|heel|achilles|hand|finger|meniscus|cartilage|tendon)';
const SIDE = '(?:(?:left|right|lower|upper)\\s+)?';
const NAME = "([A-Z][\\p{L}'’-]+(?:\\s+(?:de|del|van|von|da|di|le|la|[A-Z][\\p{L}'’-]+)){0,3})";
const EVENT = "((?:the\\s+)?[A-Z][\\p{L}'’.-]+(?:\\s+(?:de|of|[A-Z0-9][\\p{L}0-9'’.-]*)){0,4})";
const SPECULATIVE = /\b(could|might|may|would|reportedly|rumou?r|rumou?red|expected to|likely|hop(?:e|es|ing) to|plans? to|planning to|considering|set to|aims? to|not|n't|never|denied|if)\b/i;
// founder 2026-12-10 ("widen it"): the reports said "has undergone a \"minor\" operation", "undergoes knee surgery", "on his
// troublesome right knee" — every wording of one fact, the same checks after it
const OP_VERB = '(underwent|has undergone|has had|had|undergoes|is undergoing|will undergo|is to undergo|will have)';
const OP_MOD = '(?:["“”]?(?:successful|minor|arthroscopic|keyhole|small)["“”]?\\s+)*';
const OP_NOUN = '(?:surgery|operation|procedure)';
const OP_ADJ = '(?:troublesome|bothersome|injured|ailing|painful|problematic|sore)';
// [kind, regex, (match) -> our line]
const RULES = [
  ['surgery', new RegExp(`\\b${OP_VERB}\\s+${OP_MOD}(?:an?\\s+)?${OP_MOD}${OP_NOUN}\\s+on\\s+(?:his|the)\\s+(?:${OP_ADJ}\\s+)?(${SIDE}${BODY})\\b`, 'iu'),
    (m) => `${/will|is to/i.test(m[1]) ? 'will have' : 'had'} surgery on his ${m[2].toLowerCase()}`],
  ['surgery', new RegExp(`\\b${OP_VERB}\\s+${OP_MOD}(?:an?\\s+)?${OP_MOD}(${SIDE}${BODY})\\s+${OP_NOUN}\\b`, 'iu'),
    (m) => `${/will|is to/i.test(m[1]) ? 'will have' : 'had'} surgery on his ${m[2].toLowerCase()}`],
  ['coach', new RegExp(`\\b(?:has\\s+)?(?:split|parted ways|separated|ended (?:his|their) (?:partnership|collaboration))\\s+(?:from|with)\\s+(?:his\\s+)?(?:long-?time\\s+|former\\s+)?coach\\s+${NAME}`, 'u'),
    (m) => `split with his coach ${m[1]}`],
  ['coach', new RegExp(`\\b(?:has\\s+)?(?:hired|appointed|added|brought in|named)\\s+${NAME}\\s+(?:as|to be)\\s+(?:his\\s+)?(?:new\\s+)?(?:head\\s+)?coach\\b`, 'u'),
    (m) => `has a new coach, ${m[1]}`],
  ['coach', new RegExp(`\\b(?:has\\s+)?(?:teamed up|joined forces|linked up)\\s+with\\s+(?:new\\s+)?coach\\s+${NAME}`, 'u'),
    (m) => `has a new coach, ${m[1]}`],
  ['schedule', new RegExp(`\\bwill\\s+(?:make his season debut|start his season|open his season|begin his season|start (?:the|his) (?:new )?year)\\s+(?:at|in)\\s+${EVENT}`, 'u'),
    (m) => `will start his season at ${m[1].replace(/^the\s+/i, '')}`],
  ['schedule', new RegExp(`\\b(?:has\\s+)?(?:withdrawn from|pulled out of|will (?:skip|miss))\\s+${EVENT}`, 'u'),
    (m) => `will miss ${m[1].replace(/^the\s+/i, '')}`],
];
// players: [{ key, surname }] (the readers' list) -> rows { id, playerKey, kind, fact, sourceName, sourceUrl, published }
export function factsFromParagraphs({ pars, players, url, sourceName, published }) {
  const out = new Map();
  for (const par of pars || []) for (const s of String(par).split(/(?<=[.!?])\s+(?=[A-Z“"])/)) {
    // a quote is the player's words, not a stated fact; one word in quote marks ('a "minor" operation') is the writer's
    const qm = (s.match(/[“”"]/g) || []).length;
    if (qm % 2 || /[“"][^”"]*\s[^”"]*[”"]/.test(s)) continue;
    // history, not news: "who had knee surgery in 2023", "last year", "two years ago"
    const yr = String(published || '').slice(0, 4);
    if (/\b(last (?:year|season)|previously|in the past|years? ago|months ago|back in|earlier in his career|former)\b/i.test(s)
      || (s.match(/\b(?:19|20)\d{2}\b/g) || []).some((y) => y !== yr)) continue;
    for (const [kind, re, line] of RULES) {
      const m = re.exec(s); if (!m) continue;
      const before = s.slice(0, m.index);
      if (SPECULATIVE.test(before.split(/[,;]/).pop() + ' ' + m[0])) continue;
      const f = fold(before).replace(/-/g, ' ');
      const named = players.filter((p) => p.surname && new RegExp(`\\b${esc(fold(p.surname).replace(/-/g, ' '))}\\b`).test(f));
      if (named.length !== 1) continue;                          // exactly one of our players is the subject
      // the event / coach caught must not be another of our players ("split with coach Ferrer" is fine, "will miss Sinner" is not)
      const tail = fold(m[m.length - 1] || '');
      if (players.some((p) => p.surname && String(p.key) !== String(named[0].key) && fold(p.surname) === tail.split(/\s+/).pop() && kind === 'schedule')) continue;
      const fact = line(m).replace(/[.,;:]+$/, ''), k = String(named[0].key), id = `${url}|${k}|${kind}`;
      if (!out.has(id)) out.set(id, { id, playerKey: k, name: named[0].surname, kind, fact, sourceName, sourceUrl: url, published: published || null });
      break;
    }
  }
  return [...out.values()];
}
export const FACTS_FILE = 'news-quotes/article-facts.json';
// -> ticker items: one per player per fact (the first article that stated it), with the date it was first published
const CAT = { surgery: 'Injuries', coach: 'Tour News', schedule: 'Tour News' };
export function articleFactItems({ rows, nameOf = () => null, season }) {
  const by = new Map();
  for (const r of rows || []) {
    const at = r.published || r.readAt; if (!at || (season && String(at).slice(0, 4) !== String(season))) continue;
    const id = `artfact-${r.playerKey}-${fold(r.fact).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    const prev = by.get(id);
    if (prev && String(prev.timestamp) <= String(at)) { prev.sources = (prev.sources || 1) + 1; continue; }
    const name = r.name || nameOf(r.playerKey); if (!name) continue;   // the surname the reader matched (api-tennis scrambles some full names)
    by.set(id, { id, type: 'status', category: CAT[r.kind] || 'Tour News', kind: r.kind, playerId: String(r.playerKey), player: name,
      timestamp: at, timestampKind: 'published (first article)', text: `${name} ${r.fact}.`, sources: prev ? (prev.sources || 1) + 1 : 1,
      basis: 'stated in the press (one sentence, read by our article reader)', sourceName: r.sourceName || null, sourceUrl: r.sourceUrl || null,
      language: 'en', translated: false });
  }
  return [...by.values()].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}
