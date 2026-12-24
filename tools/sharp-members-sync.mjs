// Sharp drop alerts — member sync (rules: .claude/rules/sharp-drops.md).
// Firestore users/{uid}.sharpDrops (written by the member on the Sharp drops page) → sharp_bot.members through
// public.sharp_members_upsert (service role), then the Telegram link state back to users/{uid}.sharpDrops.telegram.
// Beta (founder 2026-11-14): while SHARP_BETA is not '0', ONLY admin uids (admin-config.js ADMIN_UIDS) are written.
// Needs GOOGLE_APPLICATION_CREDENTIALS (Firebase Admin), SUPABASE_URL, SUPABASE_SECRET_KEY. Exit 0 on success, 1 on error.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Core = require('../sharp-drops-core.js');

export function adminUids(src) {
  const m = /ADMIN_UIDS\s*:\s*\[([\s\S]*?)\]/.exec(src || '');
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
}
// One Firestore user → the RPC row, or null (no settings, no link code, or not allowed in the beta).
// Sharp+ = plan 'pro' (or the hand-set code 9) with access not ended: the same rule as auth.js effectivePlan.
function sharpPlus(data, now) {
  if (!({ pro: 1, 9: 1 })[String(data.plan)]) return false;
  const v = data.accessUntil, until = v && typeof v.toMillis === 'function' ? v.toMillis() : (v ? +new Date(v) : null);
  return !(until && until <= now);
}
// blocked (owner 2026-12-24): the founder's block list (Firestore admin/alertBlocks, admin page) switches every alert kind off
export function rowFor(uid, data, admins, beta, now = Date.now(), blocked = false) {
  const sd = data && data.sharpDrops;
  if (!sd || typeof sd !== 'object') return null;
  const admin = admins.includes(uid);
  if (beta && !admin) return null;
  const may = !blocked && (admin || sharpPlus(data, now));
  const s = Core.normalize(sd.settings || sd);
  const da = Core.normalizeDropAlerts(sd.dropAlerts);   // book drops (owner 2026-12-07): Sharp+ and admins only
  const ma = Core.normalizeMtoAlerts(sd.mtoAlerts);     // MTO alerts (owner 2026-12-07): Sharp+ and admins only
  const code = typeof sd.linkCode === 'string' && /^SFY-[A-Z0-9]{6}$/.test(sd.linkCode) ? sd.linkCode : null;
  // every alert type is Sharp+ (or admin) only: opening the beta (owner 2026-12-07) must not reach Sharp or free accounts
  return { uid, name: (data.displayName || data.name || '').slice(0, 60), admin, enabled: s.enabled && may, linkCode: code,
           levels: s.levels, dropMin: s.dropMin, dropMax: s.dropMax, priceMin: s.priceMin, priceMax: s.priceMax,
           windowMin: s.windowMin, stepsOnly: s.stepsOnly, books: s.books, dailyCap: s.dailyCap,
           dropEnabled: da.enabled && may, dropBooks: da.books, bookDropMin: da.minDrop, dropTiers: da.tiers,
           mtoEnabled: ma.enabled && may, mtoTours: ma.tours,
           oddsFormat: ['fractional', 'american'].includes(data.oddsFormat) ? data.oddsFormat : 'decimal',   // owner 2026-12-09: the Telegram prices follow it
           quietFrom: s.quietFrom, quietTo: s.quietTo, tz: typeof sd.tz === 'string' ? sd.tz.slice(0, 64) : 'Europe/Brussels' };
}

// tracker rows for the admin page: the bot's counts + who the member is; flagged = 2+ Telegram accounts in 30 days
export function trackerRows(members, users, blocks) {
  const by = new Map(users);
  return (members || []).map((m) => { const u = by.get(m.uid) || {};
    return { ...m, name: (u.displayName || u.name || '').slice(0, 60), email: u.email || '', plan: String(u.plan || 'free'),
             blocked: !!(blocks || {})[m.uid], flagged: m.accounts30 > 1 }; })
    .sort((a, b) => (b.flagged - a.flagged) || (b.accounts30 - a.accounts30) || (b.sent7 - a.sent7));
}

async function main() {
  const beta = process.env.SHARP_BETA !== '0';
  const admins = adminUids(fs.readFileSync(new URL('../admin-config.js', import.meta.url), 'utf8'));
  const admin = require('firebase-admin');
  admin.initializeApp({ credential: admin.credential.applicationDefault(), projectId: process.env.FIREBASE_PROJECT || 'tennis-edge-75cd9' });
  const db = admin.firestore();
  const snap = await db.collection('users').where('sharpDrops.v', '==', 1).get();
  const rows = [];
  // the block list: admin/alertBlocks { uids: { <uid>: { at } } }, written only by the founder on the admin page
  const blocks = ((await db.collection('admin').doc('alertBlocks').get()).data() || {}).uids || {};
  snap.forEach((d) => { const r = rowFor(d.id, d.data(), admins, beta, Date.now(), !!blocks[d.id]); if (r) rows.push(r); });
  const url = process.env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/sharp_members_upsert';
  const key = process.env.SUPABASE_SECRET_KEY;
  const res = await fetch(url, { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
                                 body: JSON.stringify({ p_rows: rows }), signal: AbortSignal.timeout(30000) });
  if (!res.ok) { console.log(`::error::sharp-members-sync: upsert HTTP ${res.status}`); return 1; }
  const out = await res.json();
  let back = 0;
  for (const m of out.members || []) {
    const ref = db.collection('users').doc(m.uid);
    const cur = (snap.docs.find((d) => d.id === m.uid)?.data()?.sharpDrops?.telegram) || {};
    const next = { linked: !!m.linked, paused: !!m.paused, linkedAt: m.linkedAt || null };
    if (cur.linked !== next.linked || cur.paused !== next.paused || (cur.linkedAt || null) !== next.linkedAt) {
      await ref.set({ sharpDrops: { telegram: next } }, { merge: true }); back++;
    }
    // MTO alerts have their own bot (@StennisfyMTOBot, owner 2026-12-09): its link state goes to sharpDrops.telegramMto
    const curM = (snap.docs.find((d) => d.id === m.uid)?.data()?.sharpDrops?.telegramMto) || {};
    const nextM = { linked: !!m.mtoLinked, paused: !!m.mtoPaused, linkedAt: m.mtoLinkedAt || null };
    if (curM.linked !== nextM.linked || curM.paused !== nextM.paused || (curM.linkedAt || null) !== nextM.linkedAt) {
      await ref.set({ sharpDrops: { telegramMto: nextM } }, { merge: true }); back++;
    }
  }
  // the member's page says so when the founder blocked his alerts (display only: the block itself is the list above)
  for (const d of snap.docs) {
    const was = !!(d.data().sharpDrops || {}).blocked, is = !!blocks[d.id];
    if (was !== is) { await d.ref.set({ sharpDrops: { blocked: is } }, { merge: true }); back++; }
  }
  // the admin tracker (owner 2026-12-24): who uses the bots, read by the founder only (admin/alertTracker)
  const tr = await fetch(url.replace('sharp_members_upsert', 'sharp_tracker'), { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(30000) });
  if (tr.ok) await db.collection('admin').doc('alertTracker').set({ at: new Date().toISOString(), members: trackerRows(await tr.json(), snap.docs.map((d) => [d.id, d.data()]), blocks) });
  else console.log(`::warning::sharp-members-sync: tracker HTTP ${tr.status} (not installed yet?)`);
  console.log(`sharp-members-sync: ${snap.size} with settings, ${rows.length} written (beta ${beta ? 'on: admins only' : 'off'}), ${back} link states written back`);
  return 0;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  main().then((c) => process.exit(c), (e) => { console.log('::error::sharp-members-sync: ' + (e && e.message || e)); process.exit(1); });
}
