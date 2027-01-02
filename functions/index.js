/**
 * Tennis Edge — Whop → Firebase membership sync (webhook backend)
 * TEN-8 · Whop integration Steps 2 & 3
 *
 * The Tennis Edge site is a STATIC GitHub Pages app with client-side Firebase.
 * A webhook needs a server, so this is the smallest server that does the job:
 * one HTTPS Cloud Function on the SAME Firebase project (tennis-edge-75cd9).
 *
 * It receives Whop webhooks, verifies them with the Whop webhook secret
 * (Standard Webhooks HMAC-SHA256), matches the member to a Firebase user by
 * email, and writes the `plan` field on users/{uid} — the exact field the
 * dashboard gating (Step 4) reads.
 *
 * Config (set before deploy, see functions/DEPLOY.md):
 *   WHOP_WEBHOOK_SECRET  the whsec_ value of the Whop webhook
 *   WHOP_API_KEY         required read-only key for
 *                        memberships and member emails
 *
 * users/{uid} gets: plan (edge, platinum, syndicate, legacy pro or free), accessUntil
 * (end of the paid 3-month or 1-year period + 3 days grace), billing
 * ('quarterly' | 'yearly'), whopMembershipId, whopStatus, paymentIssue.
 */

const crypto = require('crypto');
const { onRequest } = require('firebase-functions/v2/https');
const { defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();
const access = require('./bspAccess');
const whopCatalog=require('./whopCatalog');
const sandbox=require('./whopSandbox').settings(process.env);
function whopScope() {
  if(sandbox) return sandbox;
  const ids=whopCatalog.productionIds;
  const override=process.env.STENNISFY_WHOP_V3_IDS;
  if(override) {
    const live=JSON.parse(override);
    // Previously pinned standard prices may omit the new founding price.
    for(const key of ['sharpFounding90','sharpFounding365'])if(!Object.hasOwn(live,key))live[key]=ids[key];
    whopCatalog.checkIds(live);
    if(Object.keys(ids).some(k=>ids[k]!==live[k])) throw Error('Unexpected Whop environment');
  }
  return {ids,products:whopCatalog.products,account:whopCatalog.account};
}
const { onSchedule } = require('firebase-functions/v2/scheduler');

// WHOP_WEBHOOK_SECRET is delivered as a deploy-time env param (written to
// functions/.env by the deploy workflow from the GitHub Actions secret of the
// same name), matching how the plan IDs below are supplied. It is never
// committed to git. This avoids a Secret Manager / Service Usage IAM grant on
// the CI deploy service account; harden to defineSecret() once that SA has
// roles/secretmanager.admin + roles/serviceusage.serviceUsageConsumer.
const WHOP_WEBHOOK_SECRET = defineString('WHOP_WEBHOOK_SECRET');
// Required Whop API key (permissions: member:basic:read, member:email:read,
// plan:basic:read). With it, every event re-reads the membership from Whop, so
// the stored access always matches Whop's current state and the buyer's email
// is found even when the webhook payload leaves it out.
const WHOP_API_KEY = defineString('WHOP_API_KEY', { default: '' });
// Optional Kit API key (the email tool, same account as BSP Consult). With it, the Kit tag "Stennisfy member"
// follows the paid state, so the checkout reminder automation in Kit skips buyers. Without it, Kit is left alone.
// The setting is named STENNISFY_KIT_API_KEY because Firebase reserves names that start with KIT_.
const KIT_API_KEY = defineString('STENNISFY_KIT_API_KEY', { default: '' });
const KIT_TAG_MEMBER = 26520084; // Kit tag "Stennisfy member"

// Verified Whop product IDs. Prices and intervals are independent of the feature set.
const PRODUCT_TIER = Object.freeze({
  prod_yREkGisM3eFbI: 'edge',
  prod_qQRjZExf6kCed: 'pro', // legacy Sharp+
  prod_51C1SrI9EKzIi: 'syndicate',
});
const TIER_FREE = 'free';
// Whop statuses that still give access (past_due = renewal retrying).
const ACCESS_STATUSES = new Set(['active', 'trialing', 'past_due', 'canceling']);
// Days of access kept after the paid period ends, so a renewal that lands a
// few hours late never locks a paying member out.
const GRACE_DAYS = 3;
const DAY_MS = 86400000;

// ---------------------------------------------------------------------------
// Standard Webhooks signature verification (https://www.standardwebhooks.com)
// Whop sends: webhook-id, webhook-timestamp, webhook-signature ("v1,<b64hmac>")
// signed content = `${id}.${timestamp}.${rawBody}`
// ---------------------------------------------------------------------------
// Whop retries keep the original timestamp, so allow retries for 3 days; a replay is harmless because every
// event re-reads the membership's current state.
const WEBHOOK_TOLERANCE_SECONDS = 3 * 24 * 3600;

function verifyWhopSignature(rawBody, headers, secret) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signatureHeader = headers['webhook-signature'];
  if (!id || !timestamp || !signatureHeader) {
    return { ok: false, reason: 'missing signature headers' };
  }

  // Reject stale/future timestamps (replay protection).
  const now = Math.floor(Date.now() / 1000);
  const ts = parseInt(timestamp, 10);
  if (!/^\d+$/.test(timestamp) || !Number.isFinite(ts) || Math.abs(now - ts) > WEBHOOK_TOLERANCE_SECONDS) {
    return { ok: false, reason: 'timestamp outside tolerance' };
  }

  // Whop's ws_ secret is the literal HMAC key (docs.whop.com/developer/guides/webhooks); a generic Standard
  // Webhooks whsec_ secret is base64.
  const secretBytes = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8');
  const signedContent = `${id}.${timestamp}.${rawBody}`;
  const expected = crypto
    .createHmac('sha256', secretBytes)
    .update(signedContent)
    .digest('base64');

  // Header may carry multiple space-separated "v1,<sig>" entries.
  const passed = signatureHeader.split(' ').some((part) => {
    if(!part.startsWith('v1,'))return false;
    const sig = part.slice(3);
    if (!sig) return false;
    try {
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch (_) {
      return false;
    }
  });

  return passed ? { ok: true } : { ok: false, reason: 'signature mismatch' };
}

// ---------------------------------------------------------------------------
// Payload helpers: Whop has two webhook formats (v1: { type, data } without the
// email; legacy: { action, data } with data.user.email), so read defensively.
// ---------------------------------------------------------------------------
function pick(obj, paths) {
  for (const path of paths) {
    let cur = obj;
    let ok = true;
    for (const key of path.split('.')) {
      if (cur && typeof cur === 'object' && key in cur) cur = cur[key];
      else { ok = false; break; }
    }
    if (ok && cur != null && cur !== '') return cur;
  }
  return null;
}

async function whopGet(path) {
  const key = (sandbox ? process.env.WHOP_SANDBOX_API_KEY : WHOP_API_KEY.value() || '').trim();
  if (!key) return null;
  const base = sandbox?.base || 'https://api.whop.com/api/v1';
  if(!/^(memberships|members)\/[a-zA-Z0-9_]+$/.test(path)) throw Error('Invalid Whop resource');
  const r = await fetch(`${base}/${path}`, { redirect:'error', signal:AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${key}`, 'Api-Version-Date':'2026-12-23' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Whop API ${path} -> ${r.status}`);
  return r.json();
}

// Kit: adds the member tag while access is paid and takes it off when it ends. Creating the subscriber first is how
// Kit finds them by email; someone who unsubscribed stays unsubscribed. Same calls as the BSP site's kitSync.js.
async function kitRequest(key, method, path, body) {
  const r = await fetch(`https://api.kit.com/v4${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Kit-Api-Key': key },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 404 && method === 'DELETE') return null; // the tag was not on the subscriber
  if (!r.ok) throw new Error(`Kit ${method} ${path} -> ${r.status}`);
  return r.status === 204 ? null : r.json();
}

async function syncKitMember(email, active) {
  const key = (KIT_API_KEY.value() || '').trim();
  if (!key) return 'skipped';
  const data = await kitRequest(key, 'POST', '/subscribers', { email_address: email });
  if (active) await kitRequest(key, 'POST', `/tags/${KIT_TAG_MEMBER}/subscribers`, { email_address: email });
  else if (data && data.subscriber) await kitRequest(key, 'DELETE', `/tags/${KIT_TAG_MEMBER}/subscribers/${data.subscriber.id}`);
  return active ? 'tagged' : 'untagged';
}

// ISO string, unix seconds or unix ms -> Date (or null).
function toDate(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : (/^\d+$/.test(String(v)) ? Number(v) : NaN);
  const d = Number.isFinite(n) ? new Date(n < 1e12 ? n * 1000 : n) : new Date(v);
  return isNaN(d) ? null : d;
}

// The membership an event is about: membership events carry it as `data`,
// payment events as `data.membership` (object) or `data.membership_id`.
function membershipFromEvent(data) {
  if (typeof data.id === 'string' && data.id.startsWith('mem_')) return data;
  const m = data.membership;
  if (m && typeof m === 'object') return m;
  const id = typeof m === 'string' ? m : data.membership_id;
  return id ? { id } : null;
}

// Pure: what users/{uid} should say for this membership. Exported for the test.
function accessFor(m, now = Date.now()) {
  const productId = pick(m, ['product_id', 'product.id', 'access_pass_id', 'access_pass.id', 'product']);
  const tier = typeof productId==='string' && Object.hasOwn(PRODUCT_TIER,productId) ? PRODUCT_TIER[productId] : null;
  if (!tier) return { tier: null };
  const status = String(pick(m, ['status']) || '').toLowerCase();
  const valid = status ? ACCESS_STATUSES.has(status) : m.valid === true;
  const days = Number(pick(m, ['billing_period_days', 'plan.billing_period', 'billing_period'])) || null;
  let end = toDate(pick(m, ['current_period_end', 'renewal_period_end', 'expires_at']));
  // No end date in the payload: require a real start so replay cannot extend access.
  const start=toDate(pick(m, ['current_period_start','renewal_period_start']));
  if (!end && start && Number.isInteger(days) && days>0) end = new Date(start.getTime()+days*DAY_MS);
  const accessUntil = end ? new Date(end.getTime() + GRACE_DAYS * DAY_MS) : null;
  const active = valid && !!accessUntil && accessUntil.getTime() > now;
  const billing = !days ? null : days >= 300 ? 'yearly' : days >= 80 ? 'quarterly' : `${days}d`;
  return { tier, active, accessUntil, billing, status };
}

async function emailFor(m, data) {
  const inline = pick(m, ['user.email', 'email', 'member.email']) || pick(data, ['user.email', 'email', 'member.email', 'customer.email']);
  if (inline) return String(inline).trim().toLowerCase();
  const memberId = pick(m, ['member_id', 'member.id']) || pick(data, ['member_id', 'member.id']);
  if (!memberId) return null;
  const member = await whopGet(`members/${memberId}`);
  const e = member && pick(member, ['email', 'user.email']);
  return e ? String(e).trim().toLowerCase() : null;
}

// The buyer may pay before they ever sign in: create the Auth user so the
// email-code sign-in (auth.stennisfy.com) finds this same uid later.
async function uidForEmail(email) {
  try {
    return (await admin.auth().getUserByEmail(email)).uid;
  } catch (e) {
    if (!e || e.code !== 'auth/user-not-found') throw e;
  }
  try {
    return (await admin.auth().createUser({ email })).uid;
  } catch (e) {
    if (e && e.code === 'auth/email-already-exists') return (await admin.auth().getUserByEmail(email)).uid;
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Event routing: every membership/payment event re-derives access from the
// membership (fresh from the Whop API), so order and
// duplicates don't matter.
// ---------------------------------------------------------------------------
async function handleEvent(action, data) {
  if (!/^(membership|payment)[._]/.test(action || '')) return { status: 'ignored', reason: `unhandled action ${action}` };
  let m = membershipFromEvent(data);
  if (!m) return { status: 'ignored', reason: 'no membership in event' };
  const scope=whopScope();
  if(!/^mem_[a-zA-Z0-9]+$/.test(m.id)) return {status:'ignored',reason:'invalid membership reference'};
  const fresh=await whopGet('memberships/'+m.id);
  if(!fresh || fresh.id!==m.id) throw Error('Whop membership lookup required');
  const change=fresh.latest_variant_change;
  if(change && change.variant_id===fresh.variant_id && ['pending','refund_processing','refund_failed'].includes(change.status))
    return {status:'deferred',reason:'awaiting confirmed proration'};
  const offer=whopCatalog.match(fresh,scope.ids,scope);
  const bound=(await db.collection('whopBindings').doc(m.id).get()).get('uid');
  if(offer) {
    m={...fresh,billing_period_days:offer.days,product_id:whopCatalog.products[offer.product]};
  } else {
    // Older paid subscriptions continue only on their original verified owner.
    if(sandbox || !whopCatalog.legacy(fresh)) return {status:'review',reason:'unrecognised Whop variant or product'};
    m=fresh;
  }
  const a = accessFor(m);
  if (!a.tier) return { status: 'ignored', reason: 'product not mapped to a tier' };
  if (!m.id || !/^[a-zA-Z0-9_-]{1,128}$/.test(m.id) || (!a.accessUntil && (m.valid===true || ACCESS_STATUSES.has(a.status)))) return { status:'deferred', reason:'missing membership or paid term' };
  const email = await emailFor(m,{}) || (bound && !a.active ? (await admin.auth().getUser(bound)).email : null);
  if (!email) throw Error('Whop member email unavailable');
  if(!a.active && !['canceled','cancelled','expired','completed','banned'].includes(a.status) && !a.accessUntil)
    return {status:'review',reason:'unconfirmed membership state'};
  if(!bound && !offer) {
    const owner=await admin.auth().getUserByEmail(email).catch(e=>{if(e.code!=='auth/user-not-found')throw e;});
    if(!owner || (await db.collection('users').doc(owner.uid).get()).get('whopMembershipId')!==m.id)
      return {status:'review',reason:'unlinked retired plan'};
  }
  if(!bound && a.status==='past_due') return {status:'review',reason:'unpaid first term'};
  if(bound && a.active){
    const owner=await admin.auth().getUser(bound);
    if(owner.disabled || owner.email?.trim().toLowerCase()!==email)
      return {status:'review',reason:'Whop identity changed'};
  }
  if(!bound && !a.active)return {status:'ignored',reason:'no grant for expired membership'};
  const uid = bound || await uidForEmail(email);

  const del = admin.firestore.FieldValue.delete();
  const effective = await access.sync(db,admin,uid,{
    kind:'whop', membershipId:m.id, cancelAtPeriodEnd:m.cancel_at_period_end===true||a.status==='canceling',
    variant:offer ? scope.ids[whopCatalog.offerKey(offer)] : null, updatedAt:toDate(m.updated_at)?.getTime() || null, active:a.active, plan:a.tier, end:a.accessUntil?.getTime() ?? null, billing:a.billing,
  },{
    whopMembershipId:m.id, whopStatus:a.status || del,
    paymentIssue:a.status==='past_due' ? true : del,
  });
  if(effective.status==='stale')return {status:'ignored',reason:'a newer membership update already applied'};
  if(effective.status==='review') return {status:'review',reason:'membership linked to a different account'};
  // Kit comes last and can never undo the access just saved: a Kit problem is logged, the event still succeeds.
  const kit = sandbox ? 'disabled' : await syncKitMember(email, effective.status === 'active').catch((e) => { logger.error('Kit member tag failed', { error: e.message }); return 'failed'; });
  return { status: 'ok', uid, plan: effective.plan, accessUntil: a.active && a.accessUntil ? a.accessUntil.toISOString() : null, kit };
}


exports.accessFor = accessFor;
exports.syncKitMember = syncKitMember;
exports.verifyWhopSignature = verifyWhopSignature;

exports.whopWebhook = onRequest(
  { region: 'us-central1', cors: false },
  async (req, res) => {
    if (req.method !== 'POST') { res.status(405).send('Method Not Allowed'); return; }

    const secret = (sandbox ? process.env.WHOP_SANDBOX_WEBHOOK_SECRET : WHOP_WEBHOOK_SECRET.value() || '').trim();
    if (!secret) { logger.error('WHOP_WEBHOOK_SECRET not configured'); res.status(500).send('not configured'); return; }

    // req.rawBody is the exact bytes Whop signed — do NOT use the parsed body.
    if(!Buffer.isBuffer(req.rawBody)) return res.status(400).send('raw body required');
    const rawBody = req.rawBody.toString('utf8');
    const check = verifyWhopSignature(rawBody, req.headers, secret);
    if (!check.ok) {
      logger.warn('Rejected unverified Whop webhook', { reason: check.reason });
      res.status(401).send('invalid signature');
      return;
    }

    let event;
    try { event = JSON.parse(rawBody); } catch (_) { res.status(400).send('bad json'); return; }

    // Whop wraps events as { action, data } (v2) or { event, data } (v5).
    const action = event.action || event.event || event.type;
    const data = event.data || event;

    try {
      const result = await handleEvent(action, data);
      if(result.status==='deferred') throw Error('Awaiting provider membership data');
      logger.info('Whop webhook handled', { action, status:result.status, reason:result.reason||null });
      res.status(200).json(result);
    } catch (e) {
      logger.error('Whop webhook handler error', { action, error: e.message });
      // 500 so Whop retries — the handler is idempotent (set-by-email).
      res.status(500).send('handler error');
    }
  }
);


// IAM only permits the BSP billing function's identity. No public lookup by email.
exports.bspMembership = onRequest({
  region:'us-central1', invoker:['bspconsult-bcd6e@appspot.gserviceaccount.com'], cors:false,
}, async (req,res)=>{
  if (req.method!=='POST') return res.sendStatus(405);
  try {
    res.set('Cache-Control','no-store');
    const action=req.body?.action;
    const checking = ['session','verification','mobileCheck','mobileSession'].includes(action);
    if (action!==undefined && !checking && action!=='revoke') return res.sendStatus(400);
    const handler=checking ? access.session : action==='revoke' ? access.revoke : access.accept;
    const result=await handler(db,admin,req.body);
    return res.status(['active','revoked','stale'].includes(result.status)?200:409).json(result);
  } catch {
    logger.error('BSP membership delivery failed');
    return res.sendStatus(503);
  }
});

// Only overlapping plans need a fallback when the stronger, shorter term expires.
exports.refreshOverlappingPlans = onSchedule('every 5 minutes', async ()=>{
  const due=await db.collection('subscriptionSources').where('revisit','>',0)
    .where('revisit','<=', Date.now()).limit(200).get();
  for(const doc of due.docs) await access.sync(db,admin,doc.id,{kind:'refresh'});
});

// Kept separate from the read-only webhook key. No client-supplied price or ID.
const changes=require('./changeApi');
const changeSecrets=['STENNISFY_WHOP_CHANGE_KEY'];
function changeService(){
  const scope=whopScope();
  const key=sandbox?process.env.WHOP_SANDBOX_API_KEY:process.env.STENNISFY_WHOP_CHANGE_KEY;
  if(!key)return null;
  return changes.service({db,scope,api:changes.client(scope,key),
    onDelay:info=>logger.warn('Whop upgrade pending for five minutes',info),
    sync:async(id,uid)=>{
      const result=await handleEvent('membership.updated',{id});
      if(result.status!=='ok'||result.uid!==uid)throw Error('Membership confirmation pending');
    }});
}
exports.changeMembership=onRequest({
  region:'us-central1',cors:['https://app.stennisfy.com'],timeoutSeconds:120,secrets:changeSecrets
},changes.handler(admin,changeService));
exports.reconcileMembershipChanges=onSchedule({schedule:'every 1 minutes',secrets:changeSecrets},async()=>{
  const svc=changeService();
  if(svc)await svc.retry();
});
