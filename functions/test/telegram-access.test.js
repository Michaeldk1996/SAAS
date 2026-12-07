// node functions/test/telegram-access.test.js  (no deps; stubs firebase so telegramAccess.js loads)
const assert = require('assert');
const Module = require('module');
const load = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'firebase-admin') return { initializeApp() {}, firestore: () => ({}) };
  if (req === 'firebase-functions/v2/https') return { onRequest: (o, f) => f };
  if (req === 'firebase-functions/v1') return { region: () => ({ firestore: { document: () => ({ onWrite: (f) => f }) } }) };
  if (req === 'firebase-functions/params') return { defineString: () => ({ value: () => '' }) };
  if (req === 'firebase-functions/logger') return { info() {}, warn() {}, error() {} };
  return load.call(this, req, ...rest);
};
const { isSharpPlus, inviteFor, handleJoinRequest, syncAccess } = require('../telegramAccess.js');
const now = Date.parse('2026-12-07T00:00:00Z');
const CHAT = '-1001';

// Sharp+ only: paid 'pro' or the hand code 9, not run out. Sharp ('edge', 8) and free are out.
assert.strictEqual(isSharpPlus({ plan: 'pro', accessUntil: { toMillis: () => now + 1 } }, now), true);
assert.strictEqual(isSharpPlus({ plan: 9 }, now), true);
assert.strictEqual(isSharpPlus({ plan: 'pro', accessUntil: { toMillis: () => now - 1 } }, now), false);
for (const plan of ['edge', 8, 'free', 1, undefined]) assert.strictEqual(isSharpPlus({ plan }, now), false);
assert.strictEqual(isSharpPlus(null, now), false);

function world(users, links = {}) {
  const calls = [];
  return {
    calls, links,
    io: {
      chatId: CHAT,
      tg: async (method, body) => { calls.push([method, body.user_id || body.name]); return { invite_link: 'https://t.me/+x' }; },
      getUser: async (uid) => users[uid] || null,
      getLink: async (uid) => links[uid] || null,
      setLink: async (uid, userId) => { links[uid] = { userId }; },
      delLink: async (uid) => { delete links[uid]; },
    },
  };
}
const jr = (uid, tgId, chat = CHAT) => ({ chat: { id: Number(chat) }, from: { id: tgId }, invite_link: { name: uid } });

(async () => {
  const users = { plus: { plan: 'pro' }, sharp: { plan: 'edge' } };

  // Invite: Sharp+ gets a join-request link named after the uid; Sharp gets none and Telegram is never called.
  let w = world(users);
  assert.deepStrictEqual(await inviteFor(w.io, 'plus', now), { status: 200, url: 'https://t.me/+x' });
  assert.deepStrictEqual(w.calls, [['createChatInviteLink', 'plus']]);
  w = world(users);
  assert.strictEqual((await inviteFor(w.io, 'sharp', now)).status, 403);
  assert.deepStrictEqual(w.calls, []);

  // Join: Sharp+ is let in and remembered.
  w = world(users);
  assert.strictEqual(await handleJoinRequest(w.io, jr('plus', 111), now), 'approved');
  assert.deepStrictEqual([w.calls, w.links], [[['approveChatJoinRequest', 111]], { plus: { userId: 111 } }]);
  // A second Telegram account on the same member's link (a forwarded invite) replaces the first: one seat.
  assert.strictEqual(await handleJoinRequest(w.io, jr('plus', 222), now), 'approved');
  assert.deepStrictEqual(w.calls.slice(1), [['banChatMember', 111], ['unbanChatMember', 111], ['approveChatJoinRequest', 222]]);
  assert.deepStrictEqual(w.links, { plus: { userId: 222 } });
  // A member who dropped to Sharp after taking the link is declined; a link that is not ours or another chat is left alone.
  w = world(users);
  assert.strictEqual(await handleJoinRequest(w.io, jr('sharp', 333), now), 'declined');
  assert.strictEqual(await handleJoinRequest(w.io, jr('owner invite', 444), now), 'ignored');
  assert.strictEqual(await handleJoinRequest(w.io, jr('plus', 555, '-1002'), now), 'ignored');
  assert.deepStrictEqual([w.calls, w.links], [[['declineChatJoinRequest', 333]], {}]);

  // Sync: still Sharp+ -> kept; no longer Sharp+ (free, Sharp, run out, account deleted) -> removed and forgotten.
  w = world(users, { plus: { userId: 111 } });
  assert.strictEqual(await syncAccess(w.io, 'plus', { plan: 'pro' }, now), 'kept');
  assert.deepStrictEqual(w.calls, []);
  for (const after of [{ plan: 'free' }, { plan: 'edge' }, { plan: 'pro', accessUntil: { toMillis: () => now - 1 } }, null]) {
    w = world(users, { plus: { userId: 111 } });
    assert.strictEqual(await syncAccess(w.io, 'plus', after, now), 'removed');
    assert.deepStrictEqual([w.calls, w.links], [[['banChatMember', 111], ['unbanChatMember', 111]], {}]);
  }
  // Never joined: nothing to remove, Telegram is not called.
  w = world(users);
  assert.strictEqual(await syncAccess(w.io, 'plus', { plan: 'free' }, now), 'not linked');
  assert.deepStrictEqual(w.calls, []);

  console.log('telegram-access.test.js: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
