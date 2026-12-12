// News ticker — Tennis TV on-court interviews, automatic (founder 2026-11-12: "Publish automatically").
// Two steps around the Fly worker (interviews-worker/), run by .github/workflows/interviews.yml every 5 minutes:
//   list    Tennis TV's own dated clip feed -> the new singles interview clips of players on our board -> clips.json
//   ingest  the worker's transcripts -> the player's answers, each with a topic -> news-quotes/inbox-ttv.json
// RULES (.claude/rules/news-ticker.md): answers only, never the interviewer's questions; every published word is in the
// transcript, in order (the model may choose spans and punctuate, nothing else); a clip whose player is not exactly one
// player on our board is skipped; an answer that fails the check is dropped and counted, never repaired.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const HL_FEED = 'https://api.tennistv.com/content/atpmedia/VIDEO/EN?tagNames=video-type:match-highlights&pageSize=30';
export const MAX_HIGHLIGHTS = 3;   // per run: a highlights clip plays for ten minutes
export const COMMENTARY_VERSION = 2;   // bump: a clip whose summary an older, stricter check rejected is read again once
export const FEED = 'https://api.tennistv.com/content/atpmedia/VIDEO/EN?tagNames=video-type:interviews&pageSize=30';
export const CLIP_DAYS = 3;        // a clip older than this is never picked up
export const MAX_CLIPS = 8;        // per run
export const MAX_TRIES = 3;        // a clip that failed this often is left alone
export const INBOX_DAYS = 14;
export const MAX_ANSWERS = 6;
export const MIN_WORDS = 5;
const API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = process.env.NEWS_INTERVIEW_MODEL || process.env.NEWS_TRANSLATE_MODEL || 'claude-opus-5-5';

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s) => fold(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// "Stockholm 2026 QF Thiago Agustin Tirante Interview" -> { tournament, year, round, player }
export function parseTitle(title) {
  const m = /^(.+?)\s+(20\d\d)\s+(R\d|QF|SF|F|Final|RR)\s+(.+?)\s+interview\s*$/i.exec(String(title || '').trim());
  return m ? { tournament: m[1].trim(), year: m[2], round: m[3].toUpperCase(), player: m[4].trim() } : null;
}

// The clip's player on our board: the cards of the tournament the title names, a player whose surname ends the title's
// name (and whose initial fits when the title carries a first name). Exactly one, else null.
export function resolveClip(clip, cards) {
  const t = parseTitle(clip.title);
  if (!t) return null;
  const tour = fold(t.tournament), field = new Map();
  for (const m of cards || []) {
    if (!fold(m.tour).includes(tour)) continue;
    for (const s of ['p1', 'p2']) if (m[s + 'Key'] != null && m[s]) field.set(String(m[s + 'Key']), m[s]);
  }
  const want = words(t.player).split(' ');
  const hits = [];
  for (const [key, name] of field) {
    const w = words(name).split(' ').filter((x) => x.length > 1);      // "T. A. Tirante" -> ["tirante"]
    const init = words(name)[0];
    if (!w.length || w.join(' ') !== want.slice(-w.length).join(' ')) continue;
    if (want.length > w.length && want[0][0] !== init) continue;       // a first name in the title must fit the initial
    hits.push({ key, name });
  }
  return hits.length === 1 ? { ...t, speakerKey: hits[0].key, speaker: hits[0].name } : null;
}

// New clips to record: singles interviews of the last CLIP_DAYS days, not done, not out of tries, resolvable.
export function pickClips(feed, state, cards, nowIso) {
  const out = [], skipped = { old: 0, done: 0, doubles: 0, noPlayer: 0, tries: 0 };
  const now = Date.parse(nowIso);
  for (const c of (feed && feed.content) || []) {
    const tags = (c.tags || []).map((x) => x.label);
    if (!tags.includes('video-type:interviews')) continue;
    if (!tags.includes('match-type:singles')) { skipped.doubles++; continue; }
    const ts = Date.parse(c.date);
    if (!Number.isFinite(ts) || now - ts > CLIP_DAYS * 86400000) { skipped.old++; continue; }
    const st = (state.clips || {})[String(c.id)];
    if (st && st.status === 'done') { skipped.done++; continue; }
    if (st && (st.tries || 0) >= MAX_TRIES) { skipped.tries++; continue; }
    const who = resolveClip(c, cards);
    if (!who) { skipped.noPlayer++; continue; }
    out.push({ id: String(c.id), url: `https://www.tennistv.com/videos/${c.id}/${c.titleUrlSegment}`, slug: who.speaker, round: who.round,
      title: c.title, date: new Date(ts).toISOString(), speakerKey: who.speakerKey, tournament: who.tournament });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return { clips: out.slice(0, MAX_CLIPS), skipped };
}

// "Stockholm 2026 QF Musetti Humbert Highlights" -> the finished match of those two players on our board (exactly one).
export function resolveHighlights(clip, cards) {
  // a singles final carries no names ("Stockholm 2026 Final Highlights"): the one finished main-draw final of that event
  const f = /^(.+?)\s+(20\d\d)\s+Final\s+highlights\s*$/i.exec(String(clip.title || '').trim());
  if (f) {
    const hits = (cards || []).filter((c) => fold(c.tour).includes(fold(f[1])) && c.finalScore && c.finalScore.winner && !c.walkover && !c.qualifying && !/\//.test(String(c.p1)) && /-\s*final\s*$/i.test(String(c.tournamentRound || '')));
    if (hits.length !== 1) return null;
    return { eventKey: String(hits[0].id).split('-').slice(1).join('-'), p1: hits[0].p1, p2: hits[0].p2, tournament: f[1].trim(), round: 'FINAL' };
  }
  const m = /^(.+?)\s+(20\d\d)\s+(R\d|QF|SF|F|Final|RR)\s+(.+?)\s+highlights\s*$/i.exec(String(clip.title || '').trim());
  if (!m) return null;
  const tour = fold(m[1]), names = words(m[4]);
  const hits = (cards || []).filter((c) => fold(c.tour).includes(tour) && c.finalScore && c.finalScore.winner && !c.walkover
    && ['p1', 'p2'].every((k) => { const sur = words(c[k]).split(' ').filter((x) => x.length > 1).join(' '); return sur && (' ' + names + ' ').includes(' ' + sur + ' '); }));
  if (hits.length !== 1) return null;
  const c = hits[0];
  return { eventKey: String(c.id).split('-').slice(1).join('-'), p1: c.p1, p2: c.p2, tournament: m[1].trim(), round: m[3].toUpperCase() };
}
export function pickHighlights(feed, state, cards, nowIso) {
  const out = [], now = Date.parse(nowIso);
  for (const c of (feed && feed.content) || []) {
    const tags = (c.tags || []).map((x) => x.label);
    if (!tags.includes('video-type:match-highlights') || !tags.includes('match-type:singles')) continue;
    const ts = Date.parse(c.date);
    if (!Number.isFinite(ts) || now - ts > CLIP_DAYS * 86400000) continue;
    const st = (state.clips || {})['hl' + c.id];
    const again = st && st.status === 'done' && st.commentary === 'failed-check' && (st.commentaryVersion || 1) < COMMENTARY_VERSION;
    if (st && !again && (st.status === 'done' || (st.tries || 0) >= MAX_TRIES)) continue;
    const who = resolveHighlights(c, cards);
    if (!who) continue;
    out.push({ id: 'hl' + c.id, kind: 'highlights', url: `https://www.tennistv.com/videos/${c.id}/${c.titleUrlSegment}`, slug: `${who.p1} v ${who.p2} highlights`, round: who.round,
      title: c.title, date: new Date(ts).toISOString(), eventKey: who.eventKey, p1: who.p1, p2: who.p2, tournament: who.tournament });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out.slice(0, MAX_HIGHLIGHTS);
}

// What the commentators said, in two or three plain sentences. OURS, a summary, never a quotation. The check: every
// number in it is in the transcript, and every capitalised name is in the transcript or is one of the two players.
// The check (founder 2026-11-14: "don't make it so strict and check all the info you receive, from there on we decide
// how strict we will become"). Refused only: a quotation, a named source or first person, or a text that is too short
// or too long. A number or a name the transcript does not carry is no longer a refusal: it is listed in `notes`, kept
// beside the summary, so we can read what was heard and decide the rule from real output.
export const COMMENTARY_MAX_CHARS = 900;
export function commentaryCheck(text, transcript, players) {
  const t = String(text || '').trim(), notes = [];
  if (t.length < 40) return { ok: false, why: 'too short', notes };
  if (t.length > COMMENTARY_MAX_CHARS) return { ok: false, why: 'too long', notes };
  if (/["“”]/.test(t)) return { ok: false, why: 'a quotation', notes };
  if (/commentat|commentary|broadcast|highlights|\b(I|we|me|my|our)\b/i.test(t)) return { ok: false, why: 'names a source or uses first person', notes };
  const hay = fold(transcript), allowed = fold((players || []).join(' '));
  for (const n of t.match(/\d+(?:[.,]\d+)?/g) || []) if (!hay.includes(n)) notes.push(`number ${n} was not heard in the transcript`);
  const re = /(^|[.!?]\s+)?(\p{Lu}[\p{L}'’-]+)/gu;
  let m;
  while ((m = re.exec(t))) {
    if (m[1] !== undefined || m.index === 0) continue;                 // a sentence opener is not a name
    const w = fold(m[2]).replace(/['’]s$/, '');
    if (!hay.includes(w) && !allowed.includes(w)) notes.push(`name ${m[2]} was not heard in the transcript`);
  }
  return { ok: true, why: null, notes: [...new Set(notes)] };
}
export const commentaryOk = (text, transcript, players) => commentaryCheck(text, transcript, players).ok;
const HL_SYSTEM = `You are given a rough transcript of TV commentary over the highlights of one tennis match (it jumps between points and has mis-heard words). Write what happened in the match in three to six plain sentences for a match report, as plain observations of the match: how each player played, which shot worked or did not (forehand, backhand, serve, return, net), the turning points, how each player looked physically, and the conditions if they were mentioned.
Rules:
- Only what the commentators actually said: how each player played, turning points, physical problems, reasons they gave. Nothing from your own knowledge.
- Simple words everybody understands, no idioms, no quotation marks, no hype. Refer to the players by surname only.
- Never mention the commentators, the commentary, the broadcast or the highlights, and never write "I" or "we": state each point as a fact of the match ("Ruud struggled behind his second serve.").
- Use a number or a name only if it is clearly in the transcript. If a word looks mis-heard, leave that part out.
- If the transcript carries nothing worth reporting, reply with exactly: NONE`;
export async function summariseCommentary(transcript, players, apiKey = process.env.ANTHROPIC_API_KEY, fetchFn = fetch) {
  if (!apiKey) return { status: 'no-key', text: null };
  const body = { model: MODEL, max_tokens: 900, output_config: { effort: 'low' }, system: HL_SYSTEM,
    messages: [{ role: 'user', content: `Players: ${players.join(' v ')}\n\nCommentary transcript:\n${String(transcript).slice(0, 12000)}` }] };
  let res;
  try { res = await fetchFn(API_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) }); }
  catch (e) { return { status: 'api-error', text: null, detail: String(e).slice(0, 200) }; }
  if (!res.ok) return { status: 'api-error', text: null, detail: `HTTP ${res.status}` };
  const data = await res.json();
  const block = (data.content || []).find((b) => b.type === 'text');
  const out = (block ? String(block.text).trim() : '').replace(/,(\s+(?:but|and)\b)/g, '$1');   // no comma before "but" / "and" (founder 2026-11-14)
  if (out === 'NONE') return { status: 'nothing', text: null };
  const ck = commentaryCheck(out, transcript, players.flatMap((p) => String(p).split(/\s+/)));
  return ck.ok ? { status: 'ok', text: out, model: MODEL, notes: ck.notes } : { status: 'failed-check', text: null, why: ck.why, rejected: out.slice(0, COMMENTARY_MAX_CHARS) };
}

// ---- Match notes (founder 2026-11-26: "keep more of what was said") ----
// The same transcript, kept as notes per player under fixed headings instead of three to six sentences: what the
// commentators saw, in our own words, each with the moment it was said about (a set, a game score they called) and the
// words it was heard in. A note is kept only when those words are in the transcript, so nothing is invented.
export const NOTE_HEADINGS = ['serve', 'return', 'forehand', 'backhand', 'net', 'movement', 'body', 'nerves', 'tactics', 'turning point', 'conditions', 'highlight', 'overall'];
// founder 2026-12-06 (Adelaide/Auckland review): a judgement over a whole set or the whole match is never "one point" ("Tabilo looked
// smooth throughout", "Borges moved well in the first set"); the player's own words about his body are his to tell ("very tough
// physically"); a break or a serve-out told with HOW it happened is a moment, not a bare score
export const NOTE_SPAN = /\b(throughout|across the (?:whole )?match|all match|the whole (?:match|set)|from the start|in the (?:first|second|third|fourth|fifth|opening|deciding) set|during the (?:first|second|third|opening|deciding) set|every part|consistently|all (?:day|night))\b/i;
export const NOTE_OWN_WORDS = /\b(said|says|described|admitted|explained|told|added|felt that)\b/i;
const NUM_WORDS = (n) => { const o = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'], t = ['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
  const w = (x) => x < 20 ? o[x] : x < 100 ? t[Math.floor(x / 10)] + (x % 10 ? ' ' + o[x % 10] : '') : o[Math.floor(x / 100)] + ' hundred' + (x % 100 ? ' ' + w(x % 100) : '');
  return Number.isInteger(n) && n >= 0 && n < 1000 ? w(n) : null; };
export const NOTES_MAX = 14, NOTE_HEARD_MIN_WORDS = 4;
// founder 2026-11-26, on "Alcaraz produced a delicate touch shot on a big point": "this is just noise"
export const NOTE_ONE_POINT = /\b(?:a|an|one) (?:\w+ ){0,2}(?:shot|volley|lob|pass|passing shot|retrieval|get|winner|drop shot|return)\b/i;
export const NOTE_KEY_MOMENT = /\b(break(?:ing)? point|to break|broke|(?:the|first|a|his|an early|a late) break|break of the match|set point|match point|championship point|to serve out|tie-?break)\b/i;   // "first break" added 2026-12-02 (Alcaraz d. Faria)
export const NOTE_BODY_EVENT = /\b(grimac\w*|winc\w*|clutch(?:ed|ing) (?:his|at)|physio|trainer|doctor|medical time ?out|strapp\w*|tap(?:e|ed|ing)\b|treatment|fell|fall|slipp\w*|cramp\w*|ice|pills?|stretch\w*|vomit\w*|threw up|throwing up|sick on court)/i;   // vomiting added 2026-12-02 (Navone d. Djokovic, US Open 2026)
export const NOTE_BODY_JUDGEMENT = /\b(looked|seemed|appeared|doubts?|below his best|not 100|struggl\w*|hamper\w*|bother\w*|fit\b|fitness|freely|fresh|tired)/i;   // "injury" is a fact, not a judgement ("strapping after a wrist injury", US Open 2026)
// a judgement on his body under ANOTHER heading ("Alcaraz did not move with his usual spring" under movement): every note,
// whatever its heading. Narrower than the body list, so "struggled with his forehand" stays a forehand note. "His usual
// spring" is read as a body judgement until the founder rules on it (open since 2026-11-26).
// founder 2026-12-05 (Shang, Hong Kong 2026: "back after foot surgery that kept him out for months" was dropped): a return
// from surgery, an injury or a long absence is context for the report, kept under its own heading, never a body judgement
export const NOTE_COMEBACK = /\b(back|return\w*|comeback)\b[^.]*\b(surgery|operation|injur\w*|absence|months)\b/i;
// a retirement or a withdrawal, with its reason when one is given, is KEY information (founder 2026-12-05 round 3: "Lehecka had
// to retire from the match with an ankle issue" was dropped by the body rule and the other-player rule)
export const NOTE_RETIREMENT = /\b(retir\w*|withdr\w*|could not (?:continue|go on)|forced to stop|pulled out)\b/i;
export const NOTE_BODY_ANY = /\b(injur\w*|fitness|fit\b|not 100|hamper\w*|tired\w*|fatigu\w*|pain\w*|sore|limp\w*|discomfort|cramp\w*|leggy|heavy legs|usual spring|sluggish|physical(?:ly)? (?:struggl\w*|issues?|problems?|below|off))/i;
const NOTES_SYSTEM = `You are given a rough transcript of TV commentary over the highlights of one tennis match (it jumps between points and has mis-heard words) and the two players' surnames. Turn it into notes for a match report.

Reply with JSON only: {"notes":[{"player":"<one of the two surnames, or both>","heading":"<one of: ${NOTE_HEADINGS.join(', ')}>","tone":"good|bad|neutral","note":"<one plain sentence in your own simple words>","set":<1-5 or null>,"games":"<the game score the commentators called at that moment, like 4-4, or null>","heard":"<5 to 15 consecutive words copied exactly from the transcript that this note rests on>"}]}

Rules:
- At most ${NOTES_MAX} notes, the most telling first. One idea per note. Skip anything that says nothing (a nice point, a round of applause).
- What matters: how each player served and returned, which shot did the damage or broke down, how he moved, anything about his body (physio, strapping, cramping, a fall), nerves on the big points, what he changed tactically, the turning points, the court and the conditions.
- Every note is about ONE player and starts with his surname; the heading is HIS shot or quality. A return that came back off a big serve is the returner's note under "return", not the server's. Break points saved belong under "nerves", not "serve". Use "both" only for the conditions.
- Never a note that only tells a score or a result (who won a set, who won the match, a title): those are already known. A turning point says WHAT changed, not the score.
- The body: only what happened and was said plainly, the physio or the doctor coming out, strapping or tape, a fall, cramp, vomiting, treatment, a medical timeout, and for whom. Never leave one of these out: it is key information. Never a judgement on how he looked or whether he is fit, and no medical timeout without the player's name.
- "tone" is good or bad FOR THAT PLAYER; neutral when it is neither.
- The highlights run in the order of the match. When the commentators announce the end of a set (they give its score, or say he takes the set), everything said before that belongs to that set: give "set" on every note you can place this way. "games" only when they clearly call that game score near those words.
- Never a note about one single shot or one point (a delicate touch, a great get, a fine volley): that is noise. A note describes how he played over a stretch of the match, or a moment that changed a set.
- Heading "overall": a judgement on how a player played over the whole match ("Tabilo looked smooth throughout, with every part of his game working", "Paul handled the tall big server very well across the match"). Keep these: they are the conclusion of the report.
- A judgement over a whole set is about that set, not one point ("Borges moved well and made his opponent play the extra shot in the first set"): give its set.
- What a player says about his own body or fitness in the interview is his own words and is kept ("Mensik said the day was very tough physically after finishing his quarter-final that morning", "Baez said he was happy to be healthy again after injuries"); so is what the commentators SEE (a grimace after serving, a fall, treatment).
- One exception, heading "highlight": a single point at a key moment (a break, a set point, a match point) when the transcript gives a concrete detail of it (the shot, its speed). Say the moment and the detail ("Alcaraz broke in the seventh game with a 95 mph forehand winner").
- When a remark says only "he", it is a note only if the sentence before or after names the player. If you would have to guess between the two, leave it out: a remark given to the wrong player is worse than no remark.
- Keep every remark on how a player played in a set he won: his serve, his forehand, his depth, his returns. Those explain the set.
- The note is your own sentence: plain words, past tense, surnames only, no quotation, no "the commentator said", no "I" or "we", no number that is not in the transcript.
- "heard" must be copied character for character from the transcript. If you cannot copy such words, leave the note out.
- The text may instead be press reports and the players' own press-conference answers (a Grand Slam). Then what a player says about the match is a note in your words with "said" ("Thompson said his team told him to go to the net and he knew he had to"), under its heading: tactics, nerves, a turning point, his body, the conditions ("Norrie said the court was very quick and the low sun made the second set hard": player "both", heading conditions). Keep the facts the reports give about the match: a count ("Wawrinka converted only three of his 18 break points"), the crowd ("about 5000 fans at Kia Arena were behind Wawrinka"), a player cramping and when. Founder 2026-12-07: this material was too often left out.
- If the transcript carries nothing worth reporting, reply {"notes":[]}`;
const foldWords = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// -> { notes: the notes that pass, dropped: [{ note, why }] }
// players = the two SURNAMES as the reports write them ("De Minaur")
// "Djokovic vomited several times and struggled to move" -> "Djokovic vomited several times."
export function keepBodyEvent(note) {
  const parts = String(note).replace(/[.!]+$/, '').split(/\s*(?:,|;|\band\b|\bbut\b|\bwhile\b)\s*/).filter(Boolean);
  const keep = parts.filter((c) => !NOTE_BODY_JUDGEMENT.test(c) && !NOTE_BODY_ANY.test(c));
  if (!keep.some((c) => NOTE_BODY_EVENT.test(c))) return note;
  return keep.join(' and ').replace(/^\w/, (x) => x.toUpperCase()) + '.';
}
export function notesCheck(notes, transcript, players) {
  const hay = ' ' + foldWords(transcript) + ' ', sur = (players || []).map((p) => String(p).trim()), okPlayer = new Set(sur.map((x) => x.toLowerCase()).concat('both'));
  const kept = [], dropped = [];
  for (const n of Array.isArray(notes) ? notes.slice(0, NOTES_MAX * 2) : []) {
    let note = String((n && n.note) || '').trim();
    const heard = foldWords(n && n.heard), why = [];
    // founder 2026-12-02: a body EVENT is key information and is never lost because a judgement rides with it ("Djokovic vomited
    // several times and struggled to move"): the judgement clause is cut and the event kept
    if (NOTE_BODY_EVENT.test(note) && (NOTE_BODY_JUDGEMENT.test(note) || NOTE_BODY_ANY.test(note))) note = keepBodyEvent(note);
    if (!okPlayer.has(String((n && n.player) || '').toLowerCase())) why.push('player');
    if (!NOTE_HEADINGS.includes(String((n && n.heading) || '').toLowerCase())) why.push('heading');
    if (note.length < 15 || note.length > 220 || /["“”?]|\b(commentator|commentators|commentary|highlights|broadcast|I|we|our)\b/.test(note)) why.push('wording');
    const who = String((n && n.player) || '').toLowerCase(), comeback = NOTE_COMEBACK.test(note), retire = !comeback && NOTE_RETIREMENT.test(note), head0 = String((n && n.heading) || '').toLowerCase();
    const head = comeback ? 'comeback' : retire ? 'retirement' : (head0 !== 'body' && NOTE_BODY_EVENT.test(note)) ? 'body' : (head0 === 'highlight' && NOTE_SPAN.test(note) && !NOTE_KEY_MOMENT.test(note)) ? 'overall' : head0;
    // tightened after the first measurement (founder 2026-11-26): about the player it is filed under, never a score, the body as events only
    if (who !== 'both' && !why.length && !note.toLowerCase().startsWith(who)) why.push('does not start with the player it is filed under');
    if (who === 'both' && head !== 'conditions') why.push('"both" is for the conditions only');
    // a note that is ONLY a result is dropped; one that says how he played and ends "as he took the opening set" is kept
    // a body event keeps its moment ("a medical timeout after falling behind 0-3 in the third set", US Open 2026)
    if ((head !== 'body' && /\b[0-7]\s?[-–]\s?[0-7]\b/.test(note) && !/\b(serve out|serving for|to serve for)\b/i.test(note)) || /^\S+(?: \S+)? (won|took|wins|lost) the (match|title|final|opening set|first set|second set|third set|deciding set)\b/i.test(note)) why.push('a score or a result, which we already hold');
    // founder 2026-12-02: a single point is noise, except a HIGHLIGHT: a point at a key moment (a break, a set point, a match
    // point) told with a concrete detail (the shot, its speed). Whether it reaches the report is decided on the sheet.
    if (NOTE_ONE_POINT.test(note) && head !== 'highlight' && !NOTE_SPAN.test(note) && !NOTE_KEY_MOMENT.test(note)) why.push('one shot or one point: noise');
    if (head === 'highlight' && !NOTE_KEY_MOMENT.test(note)) why.push('a highlight is a point at a key moment (a break, a set point, a match point)');
    if (head === 'body' && !NOTE_OWN_WORDS.test(note) && (!NOTE_BODY_EVENT.test(note) || NOTE_BODY_JUDGEMENT.test(note))) why.push('the body: an event with his name only, never a judgement');
    if (head !== 'body' && head !== 'comeback' && head !== 'retirement' && !NOTE_OWN_WORDS.test(note) && NOTE_BODY_ANY.test(note)) why.push('a judgement on his body under another heading');
    // an unclear "he" given to the wrong player: the words it rests on name only the OTHER player, and the note does not
    // name him either ("Alcaraz used the drop shot to drag Fritz forward" rests on words naming Fritz and is kept)
    { const own = foldWords(who).split(' '), oth = sur.filter((x) => x.toLowerCase() !== who).flatMap((x) => foldWords(x).split(' ')), hw = ' ' + heard + ' ';
      if (head !== 'retirement' && who !== 'both' && !/\b(handled|dealt with|coped with|neutrali[sz]ed|read|against)\b/i.test(note) && oth.length && oth.some((x) => hw.includes(' ' + x + ' ')) && !own.some((x) => hw.includes(' ' + x + ' ')) && !oth.some((x) => (' ' + foldWords(note) + ' ').includes(' ' + x + ' '))) why.push('the words it rests on name the other player'); }
    if (heard.split(' ').length < NOTE_HEARD_MIN_WORDS || !hay.includes(' ' + heard + ' ')) why.push('not heard in the transcript');
    // a unit glued on ("200Ks") still says 200 (Kokkinakis d. Korda, Adelaide 2026)
    for (const d of note.match(/\d+(?:[.,]\d+)?/g) || []) if (!new RegExp(`(?:^| )${d.replace('.', '\\.')}(?= |[a-z])`).test(hay) && !(NUM_WORDS(Number(d)) && hay.includes(' ' + NUM_WORDS(Number(d)) + ' '))) { why.push(`number ${d} not in the transcript`); break; }
    // a possessive is the same name (founder 2026-12-05: "Kecmanovic's" was refused although Kecmanovic is a player of the match)
    for (const w0 of note.match(/\b\p{Lu}[\p{L}'-]{2,}/gu) || []) { const w = w0.replace(/'s?$/, ''); if (!sur.some((x) => foldWords(x).split(' ').includes(foldWords(w))) && note.indexOf(w0) > 0 && !hay.includes(' ' + foldWords(w) + ' ')) { why.push(`name ${w0} not in the transcript`); break; } }
    if (why.length) { dropped.push({ note, why: why.join('; ') }); continue; }
    if (kept.length >= NOTES_MAX) break;
    const set = Number.isInteger(n.set) && n.set >= 1 && n.set <= 5 ? n.set : null, g = /^(\d)\s*[-–]\s*(\d)$/.exec(String(n.games || ''));
    kept.push({ player: sur.find((x) => x.toLowerCase() === String(n.player).toLowerCase()) || 'both', heading: head, tone: ['good', 'bad'].includes(n.tone) ? n.tone : 'neutral', note,
      ...(set ? { set } : {}), ...(set && g ? { games: `${g[1]}-${g[2]}` } : {}), heard: String(n.heard).trim() });
  }
  return { notes: kept, dropped };
}
export async function notesFromCommentary(transcript, players, apiKey = process.env.ANTHROPIC_API_KEY, fetchFn = fetch) {
  if (!apiKey) return { status: 'no-key', notes: [] };
  const body = { model: MODEL, max_tokens: 4000, output_config: { effort: 'low' }, system: NOTES_SYSTEM,
    messages: [{ role: 'user', content: `Players: ${players.join(' v ')}\n\nCommentary transcript:\n${String(transcript).slice(0, 14000)}` }] };
  let res;
  try { res = await fetchFn(API_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) }); }
  catch (e) { return { status: 'api-error', notes: [], detail: String(e).slice(0, 200) }; }
  if (!res.ok) return { status: 'api-error', notes: [], detail: `HTTP ${res.status}` };
  const data = await res.json(), t = ((data.content || []).find((b) => b.type === 'text') || {}).text || '';
  const usage = data.usage ? { input: data.usage.input_tokens || 0, output: data.usage.output_tokens || 0 } : null;
  let raw = null; try { raw = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).notes; } catch (e) { raw = null; }
  if (!Array.isArray(raw)) return { status: 'failed-check', notes: [], why: 'not JSON', usage };
  const ck = notesCheck(raw, transcript, players);
  return { status: 'ok', notes: ck.notes, dropped: ck.dropped, model: MODEL, usage };
}

// Mis-hearings the transcriber makes on tennis words. Applied to the transcript before anything reads it; listed here
// and nowhere else. A word that is not on this list is never changed.
export const CORRECTIONS = [[/\btoo many arrows\b/gi, 'too many errors'], [/\bmaking arrows\b/gi, 'making errors'], [/\btie ?wreck\b/gi, 'tiebreak'],
  [/\bcent(?:er|re) good\b/gi, 'centre court'], [/\bDavid'?s Cup\b/g, 'Davis Cup'], [/\bbrake point/gi, 'break point']];
export const correct = (t) => CORRECTIONS.reduce((s, [re, to]) => s.replace(re, to), String(t || ''));

// One answer from the model -> the published text, or null. Every span's words are in the transcript, in order; no
// question; long enough; a topic of the form "On …".
export function checkAnswer(a, transcript) {
  if (!a || typeof a.topic !== 'string' || !Array.isArray(a.spans) || !a.spans.length || a.spans.length > 3) return null;
  const topic = a.topic.trim().replace(/[:.]+$/, '');
  if (!/^On [A-Za-z0-9' ,-]{2,58}$/.test(topic)) return null;
  const hay = ' ' + words(transcript) + ' ';
  let at = 0, n = 0;
  for (const sp of a.spans) {
    if (typeof sp !== 'string' || /\?/.test(sp)) return null;
    const w = words(sp);
    const i = hay.indexOf(' ' + w + ' ', at);
    if (!w || i < 0) return null;
    at = i + w.length; n += w.split(' ').length;
  }
  if (n < MIN_WORDS) return null;
  return { topic, text: a.spans.map((s) => s.trim()).join(' … ') };
}

const SYSTEM = `You are given the transcript of a short on-court TV interview with a tennis player after his match. It has no speaker labels: an interviewer asks questions and the player answers.
Return ONLY a JSON array (no prose) of the player's answers worth quoting, at most ${MAX_ANSWERS}, in the order spoken:
[{"topic":"On the first set","spans":["..."]}]
Rules:
- "spans" are stretches of the PLAYER's words copied from the transcript word for word, in order. You may add punctuation and capital letters. You may not add, remove, replace or reorder any word. Use two or three spans in one answer only to skip words in between.
- Never include the interviewer's words. Never include a question.
- Skip anything that is unclear, garbled or looks mis-heard (a name that makes no sense, a sentence that does not parse). When unsure, leave it out.
- Skip greetings, thanks and small talk with no content.
- "topic" starts with "On " and says what the answer is about in a few plain words ("On the first set", "On his serve", "On his physical condition", "On playing Fritz next").
If nothing is worth quoting, return [].`;

export async function splitInterview(transcript, player, apiKey = process.env.ANTHROPIC_API_KEY, fetchFn = fetch) {
  if (!apiKey) return { status: 'no-key', answers: [] };
  const body = { model: MODEL, max_tokens: 3000, output_config: { effort: 'low' }, system: SYSTEM,
    messages: [{ role: 'user', content: `Player: ${player}\n\nTranscript:\n${transcript}` }] };
  let res;
  try { res = await fetchFn(API_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) }); }
  catch (e) { return { status: 'api-error', answers: [], detail: String(e).slice(0, 200) }; }
  if (!res.ok) { const t = res.text ? await res.text().catch(() => '') : ''; return { status: 'api-error', answers: [], detail: `HTTP ${res.status} ${String(t).slice(0, 200)}` }; }
  const data = await res.json();
  const block = (data.content || []).find((b) => b.type === 'text');
  let arr;
  try { arr = JSON.parse(String(block ? block.text : '').replace(/^```(?:json)?|```$/gm, '').trim()); } catch (e) { return { status: 'bad-json', answers: [] }; }
  if (!Array.isArray(arr)) return { status: 'bad-json', answers: [] };
  const answers = [], seen = new Set();
  let dropped = 0;
  for (const a of arr.slice(0, MAX_ANSWERS)) {
    const ok = checkAnswer(a, transcript);
    if (!ok || seen.has(ok.text)) { dropped++; continue; }
    seen.add(ok.text); answers.push(ok);
  }
  return { status: 'ok', answers, dropped, model: MODEL };
}

export function rowsFor(clip, answers, nowIso) {
  return answers.map((a, i) => ({ id: `ttv|${clip.id}|${i + 1}`, speakerKey: String(clip.speakerKey), text: a.text, topic: a.topic, sourceUrl: clip.url,
    timestamp: clip.date, timestampKind: 'observed (Tennis TV published the clip then)', day: clip.date.slice(0, 10), mentions: [fold(clip.tournament)],
    verbatim: "transcribed from the clip's audio by the interviews worker; the player's answers only, every word checked against the transcript", readAt: nowIso }));
}
export function mergeInbox(prev, rows, nowIso) {
  const by = new Map(((prev && prev.candidates) || []).map((x) => [x.id, x]));
  for (const r of rows) if (!by.has(r.id)) by.set(r.id, r);
  const cut = Date.parse(nowIso) - INBOX_DAYS * 86400000;
  return { updatedAt: nowIso, candidates: [...by.values()].filter((x) => !(Date.parse(x.readAt) < cut)) };
}

// The worker prints one JSON line between two markers; the Fly log stream puts a prefix in front of every line.
export function parseWorkerLog(log) {
  const lines = String(log || '').replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/);
  const a = lines.findIndex((l) => l.includes('===RESULTS_JSON_START===')), b = lines.findIndex((l) => l.includes('===RESULTS_JSON_END==='));
  if (a < 0 || b <= a) return null;
  for (const l of lines.slice(a + 1, b)) { const i = l.indexOf('{"model"'); if (i >= 0) { try { return JSON.parse(l.slice(i)); } catch (e) { return null; } } }
  return null;
}

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const wr = (f, o) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(o, null, 1) + '\n'); fs.renameSync(t, f); };

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
  const mode = process.argv[2], nowIso = arg('now', new Date().toISOString());
  const DIR = path.resolve(arg('dir', ROOT)), BASE = arg('base', 'https://app.stennisfy.com').replace(/\/$/, '');
  const stateFile = path.join(DIR, 'news-quotes/ttv-state.json'), inboxFile = path.join(DIR, 'news-quotes/inbox-ttv.json');
  const state = rd(stateFile, { clips: {} });
  if (mode === 'list') {
    const feed = await (await fetch(FEED, { headers: { 'user-agent': 'Mozilla/5.0 (stennisfy news ticker)' } })).json();
    let cards = await (await fetch(BASE + '/matches.json')).json(); cards = Array.isArray(cards) ? cards : cards.matches || [];
    const r = pickClips(feed, state, cards, nowIso);
    let hl = [];
    try { hl = pickHighlights(await (await fetch(HL_FEED, { headers: { 'user-agent': 'Mozilla/5.0 (stennisfy news ticker)' } })).json(), state, cards, nowIso); }
    catch (e) { console.log('ttv highlights: the feed could not be read (' + String(e.message || e).slice(0, 80) + ')'); }
    fs.writeFileSync(arg('out', '/tmp/clips.json'), JSON.stringify(r.clips.concat(hl)));
    console.log(`ttv interviews: ${r.clips.length} new clip(s) · skipped ${JSON.stringify(r.skipped)} · ${hl.length} highlights clip(s) for commentary`);
    r.clips.forEach((c) => console.log(`  ${c.id} ${c.title} -> ${c.slug} (${c.speakerKey})`));
    hl.forEach((c) => console.log(`  ${c.id} ${c.title} -> match ${c.eventKey}`));
    return;
  }
  if (mode === 'ingest') {
    const clips = rd(arg('clips', '/tmp/clips.json'), []);
    const res = parseWorkerLog(fs.readFileSync(arg('log', '/tmp/logs.txt'), 'utf8'));
    const byUrl = new Map(((res && res.results) || []).map((x) => [x.url, x]));
    let rows = [], done = 0, failed = 0, dropped = 0, commented = 0;
    const commentaryFile = path.join(DIR, 'news-quotes/commentary.json');
    const commentary = rd(commentaryFile, { byMatch: {} });
    for (const c of clips) {
      const st = state.clips[c.id] || (state.clips[c.id] = { tries: 0 });
      st.tries = (st.tries || 0) + 1; st.at = nowIso; st.title = c.title;
      const r = byUrl.get(c.url);
      if (!r || !r.ok || !r.transcript) { st.status = 'failed'; st.error = r ? r.error : 'no result from the worker'; failed++; continue; }
      if (c.kind === 'highlights') {
        const cm = await summariseCommentary(correct(r.transcript), [c.p1, c.p2]);
        if (cm.status === 'no-key' || cm.status === 'api-error') { st.status = 'failed'; st.error = 'commentary: ' + cm.status + (cm.detail ? ' ' + cm.detail : ''); failed++; continue; }
        if (cm.status === 'ok') { commentary.byMatch[c.eventKey] = { text: cm.text, sourceUrl: c.url, sourceName: 'Tennis TV highlights commentary', clipPublishedAt: c.date, at: nowIso, ...(cm.notes && cm.notes.length ? { notHeard: cm.notes } : {}) }; commented++; }
        st.status = 'done'; st.commentary = cm.status; st.commentaryVersion = COMMENTARY_VERSION; if (cm.status === 'failed-check') { st.commentaryWhy = cm.why; st.commentaryRejected = cm.rejected; } else { delete st.commentaryWhy; delete st.commentaryRejected; } delete st.error; done++;
        continue;
      }
      const sp = await splitInterview(correct(r.transcript), c.slug);
      if (sp.status !== 'ok') { st.status = 'failed'; st.error = 'split: ' + sp.status + (sp.detail ? ' ' + sp.detail : ''); failed++; continue; }
      rows = rows.concat(rowsFor(c, sp.answers, nowIso)); dropped += sp.dropped || 0;
      st.status = 'done'; st.answers = sp.answers.length; delete st.error; done++;
    }
    const cut = Date.parse(nowIso) - 30 * 86400000;
    for (const k of Object.keys(state.clips)) if (Date.parse(state.clips[k].at) < cut) delete state.clips[k];
    for (const k of Object.keys(commentary.byMatch)) if (Date.parse(commentary.byMatch[k].at) < cut) delete commentary.byMatch[k];
    if (commented) { commentary.updatedAt = nowIso; wr(commentaryFile, commentary); }
    wr(inboxFile, mergeInbox(rd(inboxFile, null), rows, nowIso)); wr(stateFile, state);
    console.log(`ttv interviews: ${done} clip(s) done, ${failed} failed, ${rows.length} answer(s) added, ${dropped} answer(s) dropped by the word check, ${commented} commentary summar${commented === 1 ? 'y' : 'ies'}`);
    if (failed) for (const c of clips) if (state.clips[c.id].status === 'failed') console.log(`  FAILED ${c.id} ${c.title}: ${state.clips[c.id].error} (try ${state.clips[c.id].tries} of ${MAX_TRIES})`);
    return;
  }
  console.error('usage: ttv-interviews.mjs list|ingest'); process.exit(2);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
