/**
 * MTO Telegram channel access for Sharp+ members (founder 2026-12-07).
 *
 *  mtoInvite       the Account page asks for a personal invite: Sharp+ only, a join-request link named after the uid
 *  mtoTelegramHook Telegram tells us someone asked to join: let in when the link's member is Sharp+, remember who
 *  mtoAccessSync   a member's document changed: no longer Sharp+ -> removed from the channel
 *
 * Its own bot (TELEGRAM_ACCESS_BOT_TOKEN), admin of the MTO channel with "Invite users via link" and "Ban users".
 * Never the drop bot that posts the alerts: its updates are read by the Sharp drops link (sharp-drops.md, no webhook).
 * Who joined is kept in mtoTelegram/{uid} ({ userId, at }), a collection no browser can read or write (firestore.rules
 * denies what it does not name), so a member cannot point the removal at someone else's Telegram account.
 */
const crypto = require('crypto');
const { onRequest } = require('firebase-functions/v2/https');
// 1st gen for the document trigger: a 2nd gen one needs Eventarc / Pub/Sub roles the deploy key may not grant
// (deploy run 47729568770, 2026-12-07: "failed to modify the IAM policy").
const functionsV1 = require('firebase-functions/v1');
const { defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');

const BOT_TOKEN = defineString('TELEGRAM_ACCESS_BOT_TOKEN', { default: '' });
const CHAT_ID = defineString('TELEGRAM_MTO_CHAT_ID', { default: '' });
const INVITE_TTL_SECONDS = 3600;
const APP_ORIGINS = ['https://app.stennisfy.com', 'http://localhost:8850'];

// The secret Telegram sends back with every update (set by the deploy workflow's setWebhook): sha256 of the token.
const hookSecret = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Pure. Sharp+ as auth.js effectivePlan reads it: plan 'pro' (or the hand code 9), access not run out.
function isSharpPlus(data, now = Date.now()) {
  if (!data || !['pro', '9'].includes(String(data.plan))) return false;
  const u = data.accessUntil;
  const until = !u ? null : typeof u.toMillis === 'function' ? u.toMillis() : new Date(u).getTime();
  return !(until && until <= now);
}

async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN.value().trim()}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) { const e = new Error(`Telegram ${method} -> ${r.status} ${j.description || ''}`); e.status = r.status; throw e; }
  return j.result;
}

const realIo = () => {
  const db = admin.firestore();
  return {
    tg,
    chatId: CHAT_ID.value().trim(),
    getUser: async (uid) => (await db.collection('users').doc(uid).get()).data() || null,
    getLink: async (uid) => (await db.collection('mtoTelegram').doc(uid).get()).data() || null,
    setLink: (uid, userId) => db.collection('mtoTelegram').doc(uid).set({ userId, at: admin.firestore.FieldValue.serverTimestamp() }),
    delLink: (uid) => db.collection('mtoTelegram').doc(uid).delete(),
  };
};

// Ban then unban = removed, and free to come back with a new invite after paying again.
async function remove(io, userId) {
  await io.tg('banChatMember', { chat_id: io.chatId, user_id: userId });
  await io.tg('unbanChatMember', { chat_id: io.chatId, user_id: userId, only_if_banned: true });
}

async function inviteFor(io, uid, now = Date.now()) {
  if (!isSharpPlus(await io.getUser(uid), now)) return { status: 403, error: 'Sharp+ only' };
  const link = await io.tg('createChatInviteLink', {
    chat_id: io.chatId, name: uid, creates_join_request: true, expire_date: Math.floor(now / 1000) + INVITE_TTL_SECONDS,
  });
  return { status: 200, url: link.invite_link };
}

// One Telegram account per member: a second account on the same member's link replaces the first.
async function handleJoinRequest(io, jr, now = Date.now()) {
  if (!jr || String(jr.chat && jr.chat.id) !== io.chatId) return 'ignored';
  const who = { chat_id: io.chatId, user_id: jr.from.id };
  const uid = jr.invite_link && jr.invite_link.name;
  // A link that is not one of ours (the owner's own invite) is left for the owner to answer.
  const user = uid && !/\//.test(uid) ? await io.getUser(uid) : null;
  if (!user) return 'ignored';
  if (!isSharpPlus(user, now)) { await io.tg('declineChatJoinRequest', who); return 'declined'; }
  const old = await io.getLink(uid);
  if (old && old.userId !== jr.from.id) await remove(io, old.userId);
  await io.setLink(uid, jr.from.id);
  await io.tg('approveChatJoinRequest', who);
  return 'approved';
}

async function syncAccess(io, uid, userData, now = Date.now()) {
  if (isSharpPlus(userData, now)) return 'kept';
  const link = await io.getLink(uid);
  if (!link) return 'not linked';
  await remove(io, link.userId);
  await io.delLink(uid);
  return 'removed';
}

exports.isSharpPlus = isSharpPlus;
exports.inviteFor = inviteFor;
exports.handleJoinRequest = handleJoinRequest;
exports.syncAccess = syncAccess;
exports.hookSecret = hookSecret;

exports.mtoInvite = onRequest({ region: 'us-central1', cors: APP_ORIGINS }, async (req, res) => {
  if (req.method !== 'POST') { res.status(405).send('Method Not Allowed'); return; }
  if (!BOT_TOKEN.value().trim() || !CHAT_ID.value().trim()) { res.status(500).json({ error: 'not configured' }); return; }
  let uid;
  try {
    uid = (await admin.auth().verifyIdToken(String(req.headers.authorization || '').replace(/^Bearer /, ''))).uid;
  } catch (_) { res.status(401).json({ error: 'sign in first' }); return; }
  try {
    const r = await inviteFor(realIo(), uid);
    res.status(r.status).json(r.url ? { url: r.url } : { error: r.error });
  } catch (e) {
    logger.error('mtoInvite failed', { uid, error: e.message });
    res.status(502).json({ error: 'Telegram did not answer, try again' });
  }
});

exports.mtoTelegramHook = onRequest({ region: 'us-central1', cors: false }, async (req, res) => {
  const token = BOT_TOKEN.value().trim();
  const sent = Buffer.from(String(req.headers['x-telegram-bot-api-secret-token'] || ''));
  const want = Buffer.from(token ? hookSecret(token) : '');
  if (!token || sent.length !== want.length || !crypto.timingSafeEqual(sent, want)) { res.status(401).send('no'); return; }
  try {
    const jr = req.body && req.body.chat_join_request;
    const result = jr ? await handleJoinRequest(realIo(), jr) : 'ignored';
    if (jr) logger.info('MTO join request', { result, uid: jr.invite_link && jr.invite_link.name });
    res.status(200).send(result);
  } catch (e) {
    logger.error('mtoTelegramHook failed', { error: e.message });
    // A request Telegram no longer knows (answered already, withdrawn) must not be retried for ever.
    res.status(e.status === 400 ? 200 : 500).send('error');
  }
});

exports.mtoAccessSync = functionsV1.region('us-central1').firestore.document('users/{uid}').onWrite(async (change, context) => {
  if (!BOT_TOKEN.value().trim() || !CHAT_ID.value().trim()) return;
  const after = change.after.exists ? change.after.data() : null;
  const result = await syncAccess(realIo(), context.params.uid, after);
  if (result === 'removed') logger.info('MTO channel: member removed', { uid: context.params.uid });
});
