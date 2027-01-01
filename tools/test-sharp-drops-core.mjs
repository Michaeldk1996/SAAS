// Sharp drop alerts — the shared settings logic (sharp-drops-core.js) and the member sync's row rule
// (tools/sharp-members-sync.mjs). Rules: .claude/rules/sharp-drops.md. Each check names the mistake it catches.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Core = require('../sharp-drops-core.js');
const { rowFor, adminUids, trackerRows } = await import('./sharp-members-sync.mjs');
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log('  PASS ', name); } else { fail++; console.log('  FAIL ', name, detail); } };

// founder 2026-11-14: the default rule
const d = Core.normalize({});
check('default = favourite < 1.80, drop 2–3%, ATP + Challenger incl. qualifying, 3 h, any shape',
  JSON.stringify([d.levels, d.dropMin, d.dropMax, d.priceMin, d.priceMax, d.windowMin, d.stepsOnly]) ===
  JSON.stringify([['ATP', 'ATP Q', 'CH', 'CH Q'], 2, 3, 1.01, 1.8, 180, false]), JSON.stringify(d));
check('default books = the two the engine quotes today (Bet105, Kalshi)', JSON.stringify(d.books) === '["Bet105","Kalshi"]', d.books);
check('unknown level / book dropped, never stored', JSON.stringify(Core.normalize({ levels: ['ATP', 'WTA'], books: ['Bet105', 'Foo'] }).levels) === '["ATP"]'
  && JSON.stringify(Core.normalize({ books: ['Bet105', 'Foo'] }).books) === '["Bet105"]');
check('a drop under the engine floor (2%) is raised to 2', Core.normalize({ dropMin: 0.5 }).dropMin === 2);
check('an explicit "no maximum" stays null', Core.normalize({ dropMax: null, priceMax: null }).dropMax === null
  && Core.normalize({ priceMax: null }).priceMax === null);
check('a max at or below the min becomes no maximum', Core.normalize({ dropMin: 4, dropMax: 3 }).dropMax === null);
check('window must be one of 30/60/120/180', Core.normalize({ windowMin: 45 }).windowMin === 180 && Core.normalize({ windowMin: 60 }).windowMin === 60);
check('quiet hours must be HH:MM', Core.normalize({ quietFrom: '25:00', quietTo: '07:30' }).quietFrom === '' && Core.normalize({ quietTo: '07:30' }).quietTo === '07:30');
check('garbage never throws', (() => { try { Core.normalize('x'); Core.normalize(null); return true; } catch { return false; } })());

// passes() = the SQL filter (sharp_bot.passes): same boundaries
const a = { level: 'ATP', drop: 2.35, price: 1.66, mins: 92, steps: 1 };
check('the Halys alert passes the default', Core.passes(a, d));
check('drop band upper edge is exclusive (3.00 not in 2–3)', !Core.passes({ ...a, drop: 3 }, d) && Core.passes({ ...a, drop: 2.99 }, d));
check('price band upper edge is exclusive (1.80 not under 1.80)', !Core.passes({ ...a, price: 1.8 }, d));
check('a level outside the member’s list fails', !Core.passes({ ...a, level: 'ITF' }, d));
check('2+ steps only drops a single jump', !Core.passes(a, { ...d, stepsOnly: true }) && Core.passes({ ...a, steps: 2 }, { ...d, stepsOnly: true }));
check('window: 92 min fails a 60-min window', !Core.passes(a, { ...d, windowMin: 60 }));
const sql = fs.readFileSync(new URL('./sharp-drops.sql', import.meta.url), 'utf8');
check('the SQL filter uses the same exclusive upper edges', /a\.drop_pct < m\.drop_max/.test(sql) && /a\.price < m\.price_max/.test(sql)
  && /a\.drop_pct >= m\.drop_min/.test(sql) && /a\.price >= m\.price_min/.test(sql));
check('the SQL defaults equal the core defaults', /levels\s+text\[\]\s+not null default '\{ATP,ATP Q,CH,CH Q\}'/.test(sql)
  && /drop_max\s+numeric\s+default 3/.test(sql) && /price_max\s+numeric\s+default 1\.80/.test(sql));

// codes
const c = Core.newCode();
check('link code shape SFY- + 6, no 0/O/1/I', /^SFY-[A-HJ-NP-Z2-9]{6}$/.test(c), c);

// member sync: the beta rule
const admins = adminUids(fs.readFileSync(new URL('../admin-config.js', import.meta.url), 'utf8'));
check('admin uids read from admin-config.js', admins.length >= 1 && admins.includes('dqniZkontSPLBwseOTBzmfCBUQG3'), admins);
const doc = { displayName: 'X', sharpDrops: { v: 1, linkCode: 'SFY-ABC234', settings: { levels: ['ATP'] }, tz: 'UTC' } };
check('beta: a non-admin is never written', rowFor('someone', doc, admins, true) === null);
check('beta: the admin is written, settings normalized', rowFor(admins[0], doc, admins, true)?.levels?.join() === 'ATP');
{ // the founder's block (owner 2026-12-24): every alert kind off, even for a paying member; the row is still written
  const paid = { ...doc, plan: 'pro', sharpDrops: { ...doc.sharpDrops, dropAlerts: { enabled: true, books: ['Pinnacle'] }, mtoAlerts: { enabled: true, tours: ['ATP'] } } };
  const on = rowFor('someone', paid, admins, false), off = rowFor('someone', paid, admins, false, Date.now(), true);
  check('block: a paying member has his alerts on without it (control)', on && on.dropEnabled === true && on.mtoEnabled === true, on);
  check('block: every alert kind is off, the row and its link code stay', off && off.enabled === false && off.dropEnabled === false && off.mtoEnabled === false && off.linkCode === on.linkCode, off);
  const t = trackerRows([{ uid: 'a', accounts30: 1, sent7: 9 }, { uid: 'b', accounts30: 3, sent7: 1 }], [['b', { name: 'B', email: 'b@x.test', plan: 'pro' }]], { b: { at: 'x' } });
  check('tracker: flagged (2+ Telegram accounts) first, with who it is and the block', t[0].uid === 'b' && t[0].flagged && t[0].blocked && t[0].email === 'b@x.test' && t[1].flagged === false && t[1].plan === 'free', t);
}
check('beta off: a member is written', rowFor('someone', doc, admins, false)?.uid === 'someone');
// owner 2026-12-09: the member's Account odds format reaches the Telegram prices; anything else is decimal
check('sync: the Account odds format is written', rowFor(admins[0], { ...doc, oddsFormat: 'fractional' }, admins, true)?.oddsFormat === 'fractional'
  && rowFor(admins[0], { ...doc, oddsFormat: 'american' }, admins, true)?.oddsFormat === 'american');
check('sync: no or an unknown odds format is decimal', rowFor(admins[0], doc, admins, true)?.oddsFormat === 'decimal'
  && rowFor(admins[0], { ...doc, oddsFormat: 'hex' }, admins, true)?.oddsFormat === 'decimal');
check('a malformed link code is not sent', rowFor(admins[0], { sharpDrops: { v: 1, linkCode: 'hello' } }, admins, true).linkCode === null);
check('no sharpDrops → nothing', rowFor(admins[0], { displayName: 'X' }, admins, true) === null);
// CONTROL: the beta rule is what keeps the non-admin out
check('CONTROL: the same non-admin with beta off is written', rowFor('someone', doc, admins, false) !== null);

// ── Book drops (owner 2026-12-07): bookmakers + drop size per member, all paid plans ──
const da = Core.normalizeDropAlerts({});
check('book drops default = off, Pinnacle (Bet105), 5%, all three levels (owner 2026-12-09)',
  JSON.stringify(da) === JSON.stringify({ enabled: false, books: ['Bet105'], minDrop: 5, tiers: ['ATP'] }), JSON.stringify(da));
check('the sharp book and the prediction markets, no soft book (owner 2026-12-09: we sell sharp moves)',
  JSON.stringify(Core.DROP_BOOKS) === '["Bet105","Polymarket","Kalshi"]' && Core.DROP_BOOK_LABEL.Bet105 === 'Pinnacle');
check('a saved soft book (Superbet, Napoleon) is dropped; nothing left = Pinnacle',
  JSON.stringify(Core.normalizeDropAlerts({ books: ['Superbet', 'Napoleon Sports BE'] }).books) === '["Bet105"]'
  && JSON.stringify(Core.normalizeDropAlerts({ books: ['Superbet', 'Polymarket'] }).books) === '["Polymarket"]');
check('a size under 1% is raised to 1, over 50 lowered to 50', Core.normalizeDropAlerts({ minDrop: 0.2 }).minDrop === 1 && Core.normalizeDropAlerts({ minDrop: 80 }).minDrop === 50);
check('a size is rounded to the nearest 0.5', Core.normalizeDropAlerts({ minDrop: 3.3 }).minDrop === 3.5 && Core.normalizeDropAlerts({ minDrop: 2 }).minDrop === 2);
check('a size that is not a number takes the default 5', Core.normalizeDropAlerts({ minDrop: 'x' }).minDrop === 5 && Core.normalizeDropAlerts({ minDrop: null }).minDrop === 5);
check('an unknown book (Pinnacle) is dropped, never stored', JSON.stringify(Core.normalizeDropAlerts({ books: ['Pinnacle', 'Bet105', 'Bet105'] }).books) === '["Bet105"]');
check('no level ticked = ATP only (owner 2026-12-10); an unknown level dropped', JSON.stringify(Core.normalizeDropAlerts({ tiers: [] }).tiers) === '["ATP"]'
  && JSON.stringify(Core.normalizeDropAlerts({ tiers: ['ATP', 'WTA'] }).tiers) === '["ATP"]');
check('on only when enabled is exactly true', Core.normalizeDropAlerts({ enabled: 'yes' }).enabled === false && Core.normalizeDropAlerts({ enabled: true }).enabled === true);
check('book drops: garbage never throws', (() => { try { Core.normalizeDropAlerts('x'); Core.normalizeDropAlerts(null); return true; } catch { return false; } })());
const authSrc = fs.readFileSync(new URL('../auth.js', import.meta.url), 'utf8');
// Exercise the actual account write with an in-memory compat SDK.
const {runInNewContext} = await import('node:vm');
const profile = {sharpDrops:{settings:{enabled:true}, dropAlerts:{enabled:true}, mtoAlerts:{enabled:true}}};
let written;
const user = {uid:'fixture'};
const auth = {currentUser:user, setPersistence:async()=>{}, onAuthStateChanged:cb=>cb(user)};
const ref = {get:async()=>({exists:true,data:()=>profile}),set:async(patch, opts)=>{ written={patch,opts}; }};
const window = {
  document:{createElement:()=>({}),head:{appendChild:s=>s.onload()}},
  SharpDropsCore:Core, __stennisfyFirebaseApp:true,
  firebase:{
    auth:Object.assign(()=>auth,{Auth:{Persistence:{LOCAL:'local'}}}),
    firestore:Object.assign(()=>({collection:()=>({doc:()=>ref})}),{FieldValue:{serverTimestamp:()=>1}})
  }
};
runInNewContext(authSrc, {window, setTimeout, clearTimeout});
await window.Stennisfy.whenAuthReady();
await window.Stennisfy.updateProfile({sharpDrops:{dropAlerts:{minDrop:3.3}}});
const drops = written.patch.sharpDrops;
check('drop size is normalized without overwriting other switches or settings',
  written.opts.merge && drops.dropAlerts.minDrop===3.5 && !('enabled' in drops.dropAlerts)
  && !('settings' in drops) && !('mtoAlerts' in drops));

// member sync: who gets book drops
const NOW_MS = Date.UTC(2026, 11, 7);
const bd = (extra) => ({ displayName: 'X', ...extra, sharpDrops: { v: 1, linkCode: 'SFY-ABC234', tz: 'UTC',
  dropAlerts: { enabled: true, books: ['Polymarket'], minDrop: 3, tiers: ['ATP'] } } });
const rSP = rowFor('someone', bd({ plan: 'pro' }), admins, false, NOW_MS);
check('Sharp+ with book drops on is written with his books, size and levels',
  rSP.dropEnabled === true && rSP.dropBooks.join() === 'Polymarket' && rSP.bookDropMin === 3 && rSP.dropTiers.join() === 'ATP', JSON.stringify(rSP));
check('plan code 9 (set by hand) is Sharp+ too', rowFor('someone', bd({ plan: 9 }), admins, false, NOW_MS).dropEnabled === true);
check('Sharp includes book drops', rowFor('someone', bd({ plan: 'edge' }), admins, false, NOW_MS).dropEnabled === true);
check('a free member does not get book drops', rowFor('someone', bd({}), admins, false, NOW_MS).dropEnabled === false);
check('Sharp+ whose access ended yesterday does not get book drops',
  rowFor('someone', bd({ plan: 'pro', accessUntil: new Date(NOW_MS - 864e5).toISOString() }), admins, false, NOW_MS).dropEnabled === false);
check('Sharp+ whose access ends tomorrow (Firestore timestamp shape) gets them',
  rowFor('someone', bd({ plan: 'pro', accessUntil: { toMillis: () => NOW_MS + 864e5 } }), admins, false, NOW_MS).dropEnabled === true);
check('an admin gets book drops without a plan', rowFor(admins[0], bd({}), admins, true, NOW_MS).dropEnabled === true);
check('beta: a Sharp+ non-admin is still not written', rowFor('someone', bd({ plan: 'pro' }), admins, true, NOW_MS) === null);

// Sharp drops are included with each paid plan
const sdDoc = (extra) => ({ displayName: 'X', ...extra, sharpDrops: { v: 1, linkCode: 'SFY-ABC234', settings: { enabled: true } } });
check('Sharp drops: all paid plans and admin are on, free is off',
  rowFor('someone', sdDoc({ plan: 'pro' }), admins, false, NOW_MS).enabled === true && rowFor('someone', sdDoc({ plan: 'edge' }), admins, false, NOW_MS).enabled === true
  && rowFor('someone', sdDoc({}), admins, false, NOW_MS).enabled === false && rowFor(admins[0], sdDoc({}), admins, true, NOW_MS).enabled === true);

// MTO alerts (owner 2026-12-07)
const mo = Core.normalizeMtoAlerts({});
check('MTO alerts start on, ATP only (owner 2026-12-09: they paid for it)', mo.enabled === true && mo.tours.join() === 'ATP', JSON.stringify(mo));
check('MTO: an unknown tour (ITF, WTA) is dropped; none left = ATP', Core.normalizeMtoAlerts({ tours: ['ITF', 'WTA'] }).tours.join() === 'ATP'
  && Core.normalizeMtoAlerts({ tours: ['Challenger', 'Challenger', 'ITF'] }).tours.join() === 'Challenger');
check('MTO: off only when switched off (enabled false); garbage never throws', Core.normalizeMtoAlerts({ enabled: false }).enabled === false
  && Core.normalizeMtoAlerts({ enabled: 'yes' }).enabled === true && Core.normalizeMtoAlerts({ enabled: true }).enabled === true && (() => { try { Core.normalizeMtoAlerts('x'); Core.normalizeMtoAlerts(null); return true; } catch { return false; } })());
const mt = (extra, ma) => ({ displayName: 'X', ...extra, sharpDrops: { v: 1, linkCode: 'SFY-ABC234', mtoAlerts: ma } });
const mSP = rowFor('someone', mt({ plan: 'pro' }, { enabled: true, tours: ['Challenger'] }), admins, false, NOW_MS);
check('Sharp+ with MTO alerts on is written with his tours', mSP.mtoEnabled === true && mSP.mtoTours.join() === 'Challenger', JSON.stringify(mSP));
check('Sharp includes MTO alerts, an expired member loses them', rowFor('someone', mt({ plan: 'edge' }, { enabled: true }), admins, false, NOW_MS).mtoEnabled === true
  && rowFor('someone', mt({ plan: 'pro', accessUntil: new Date(NOW_MS - 1).toISOString() }, { enabled: true }), admins, false, NOW_MS).mtoEnabled === false);
check('an admin gets MTO alerts without a plan; switched off = off', rowFor(admins[0], mt({}, { enabled: true }), admins, true, NOW_MS).mtoEnabled === true
  && rowFor(admins[0], mt({}, { enabled: false }), admins, true, NOW_MS).mtoEnabled === false);
await window.Stennisfy.updateProfile({sharpDrops:{mtoAlerts:{tours:['ATP','ITF']}}});
const medical = written.patch.sharpDrops;
check('medical tours are normalized without overwriting the other alert fields',
  written.opts.merge && medical.mtoAlerts.tours.join()==='ATP' && !('enabled' in medical.mtoAlerts)
  && !('dropAlerts' in medical) && !('settings' in medical));
check('book drops switched off by the member stay off', rowFor('someone', { plan: 'pro', sharpDrops: { v: 1, dropAlerts: { enabled: false, books: ['Superbet'] } } }, admins, false, NOW_MS).dropEnabled === false);
// CONTROL: the plan is what decides (same document, plan changed)
check('CONTROL: Sharp and legacy Sharp+ both qualify',
  rowFor('someone', bd({ plan: 'edge' }), admins, false, NOW_MS).dropEnabled === true && rowFor('someone', bd({ plan: 'pro' }), admins, false, NOW_MS).dropEnabled === true);

// Account settings card (owner 2026-12-07): wiring, no browser
const acct = fs.readFileSync(new URL('../account.html', import.meta.url), 'utf8');
check('account.html loads the core before auth.js (auth.js cleans the save with it)',
  acct.indexOf('<script src="sharp-drops-core.js"></script>') > 0 && acct.indexOf('<script src="sharp-drops-core.js"></script>') < acct.search(/<script src="auth\.js(?:\?v=[a-zA-Z0-9_-]+)?"><\/script>/));
check('account loads payment review after auth.js',
  acct.search(/<script src="\.\/member-change\.js(?:\?v=[a-zA-Z0-9_-]+)?"><\/script>/) > acct.search(/<script src="auth\.js(?:\?v=[a-zA-Z0-9_-]+)?"><\/script>/));
check('the card sits after Notifications and is drawn at boot', acct.indexOf('id="notifList"') < acct.indexOf('id="dropCard"') && /renderNotif\(\);\s*renderDrop\(\);/.test(acct));
check('the card is for all paid tiers and admins', acct.includes("['edge','platinum'].includes(user.tier)") && /user\.tier === 'pro' \|\| \(cfg\.ADMIN_UIDS \|\| \[\]\)\.indexOf\(user\.uid\) >= 0/.test(acct));
check('the card lists the core’s books and levels, never its own list', /DC\.DROP_BOOKS/.test(acct) && /DC\.DROP_TIERS/.test(acct));
check('the card names the books through the core (Bet105 reads Pinnacle)', /DC\.DROP_BOOKS, st\.books, DC\.DROP_BOOK_LABEL\)/.test(acct));

console.log(`test-sharp-drops-core: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
