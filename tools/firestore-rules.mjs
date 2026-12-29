#!/usr/bin/env node
// firestore.rules through the Firebase Rules REST API (no firebase.json, no firebase-tools), with the repo's
// FIREBASE_SERVICE_ACCOUNT (GOOGLE_APPLICATION_CREDENTIALS). Three modes:
//   diff    read the LIVE released ruleset and print it against the repo's firestore.rules (read-only)
//   test    evaluate the repo's rules on Google's servers against the Picks test cases below (projects:test — changes
//           nothing live: no ruleset is created, no release moves). Exit 1 on any case that does not hold.
//   deploy  create a ruleset from the repo's file and point the cloud.firestore release at it. Run only on the founder's
//           go-ahead (it replaces the live rules); `test` runs first and a red test blocks the deploy.
// usage: node tools/firestore-rules.mjs diff|test|deploy
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = process.env.FIREBASE_PROJECT || 'tennis-edge-75cd9';
const API = 'https://firebaserules.googleapis.com/v1';
const SOURCE = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const ADMIN = 'dqniZkontSPLBwseOTBzmfCBUQG3', MEMBER = 'member-uid-test', PRO = 'pro-uid-test';
const SHARP = 'sharp-uid-test', SHARP_MANUAL = 'sharp-manual-uid-test', EXPIRED = 'expired-uid-test';
const CODE9 = 'code9-uid-test', CODE9TXT = 'code9txt-uid-test', CODE1 = 'code1-uid-test';
const DOC = p => `/databases/(default)/documents/${p}`;

async function token() {
  const { GoogleAuth } = require('google-auth-library');
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/firebase', 'https://www.googleapis.com/auth/cloud-platform'] });
  const c = await auth.getClient(); const t = await c.getAccessToken(); return t.token || t;
}
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${url.replace(API, '')} → HTTP ${r.status} ${JSON.stringify(j).slice(0, 600)}`);
  return j;
}
const files = () => ({ files: [{ name: 'firestore.rules', content: SOURCE }] });

// the plan of a user, as the rules' get() of users/{uid} returns it
const planMock = (uid, plan, extra) => ({ function: 'get', args: [{ exactValue: DOC(`users/${uid}`) }], result: { value: { data: Object.assign({ plan }, extra || {}) } } });
// Synthetic identities for both named plans and the legacy storage codes.
const mocks = [planMock(MEMBER, 'free'), planMock('syndicate','syndicate'),
  planMock('legacy-bsp','pro',{planSource:'bsp'}), planMock('bsp-platinum','platinum',{planSource:'bsp'}),
  planMock('named-sharp','sharp'), planMock('code-eight',8), planMock('bsp-invalid','syndicate',{planSource:'bsp'}),
  planMock('whop-unbounded','syndicate',{planSource:'whop'}), planMock(PRO, 'pro'), planMock(ADMIN, 'free'),
  planMock(SHARP, 'edge', { accessUntil: '2027-02-25T00:00:00Z' }), planMock(SHARP_MANUAL, 'edge'),
  planMock(EXPIRED, 'pro', { accessUntil: '2026-10-01T00:00:00Z' }),
  planMock(CODE9, 9), planMock(CODE9TXT, '9'), planMock(CODE1, 1)];   // plan codes set by hand: 1 free, 8 Sharp, 9 Sharp+
const auth = uid => ({ uid, token: { email: uid + '@example.test' } });
const NOW = '2026-10-28T10:00:00Z';
const pick = o => Object.assign({ kind: 'match', date: '2026-10-28', status: 'posted', posted_price: 2.1, stake: 1, note: 'n', created_by: ADMIN }, o || {});
function req(uid, method, p, data, existing) {
  const c = { request: { auth: uid ? auth(uid) : null, path: DOC(p), method, time: NOW }, functionMocks: mocks };
  if (data) c.request.resource = { data };
  if (existing) c.resource = { data: existing };
  return c;
}
const CASES = [
  ...['board','player_358'].flatMap(file =>
    [null,'named-sharp','legacy-bsp','bsp-platinum','syndicate','bsp-invalid',EXPIRED,ADMIN].map(uid =>
      [String(uid)+' private model '+file, uid==='syndicate'||uid===ADMIN?'ALLOW':'DENY',
        req(uid,'get','syndicateModel/'+file,null,{parts:1})])),
  ['Syndicate cannot write model output','DENY',req('syndicate','create','syndicateModel/board',{parts:1})],
  ['Syndicate cannot list all model output','DENY',req('syndicate','list','syndicateModel')],
  ...['posted','live','won','lost','void'].flatMap(status =>
    ['syndicate','legacy-bsp','bsp-platinum','named-sharp','code-eight','bsp-invalid','whop-unbounded'].map(uid =>
      [uid+' reads '+status,uid==='syndicate'?'ALLOW':'DENY',req(uid,'get','picks/p1',null,pick({status}))])),
  ['cannot change billing source','DENY',req(MEMBER,'update',`users/${MEMBER}`,{plan:'pro',planSource:'direct'},{plan:'pro',planSource:'bsp'})],
  ['cannot self-grant via private sources','DENY',req(MEMBER,'create',`subscriptionSources/${MEMBER}`,{sources:{direct:{plan:'syndicate'}}})],
  // Bet Tracker: private per member (the 10-minute window needs stored server times, which this API takes no literal for:
  // it is NOT covered here and wants one live try after the rules are published)
  ['a member reads their own bankroll', 'ALLOW', req(MEMBER, 'get', `users/${MEMBER}/tracker_banks/b1`, null, { id: 'b1', name: 'Bankroll 1' })],
  ['a member reads their own bet', 'ALLOW', req(MEMBER, 'get', `users/${MEMBER}/tracker_bets/1`, null, { id: 1, bank: 'b1' })],
  ['another member cannot read a bankroll', 'DENY', req(PRO, 'get', `users/${MEMBER}/tracker_banks/b1`, null, { id: 'b1', name: 'Bankroll 1' })],
  ['another member cannot read a bet', 'DENY', req(PRO, 'get', `users/${MEMBER}/tracker_bets/1`, null, { id: 1, bank: 'b1' })],
  ['the admin cannot read a member\'s bet', 'DENY', req(ADMIN, 'get', `users/${MEMBER}/tracker_bets/1`, null, { id: 1, bank: 'b1' })],
  ['another member cannot write a bankroll', 'DENY', req(PRO, 'create', `users/${MEMBER}/tracker_banks/b2`, { id: 'b2', name: 'x' })],
  ['signed out reads no bet', 'DENY', req(null, 'get', `users/${MEMBER}/tracker_bets/1`, null, { id: 1, bank: 'b1' })],
  ['a bet whose createdTs is not the server time is refused', 'DENY', req(MEMBER, 'create', `users/${MEMBER}/tracker_bets/2`, { id: 2, bank: 'b1', res: null, resTs: null, createdTs: 'yesterday' })],
  ['a free member cannot read a private settled pick', 'DENY', req(MEMBER, 'get', 'picks/s1', null, pick({ status: 'won' }))],
  ['a member cannot read an open pick', 'DENY', req(MEMBER, 'get', 'picks/p1', null, pick())],
  ['a Pro member reads an open pick', 'ALLOW', req(PRO, 'get', 'picks/p1', null, pick({ status: 'live' }))],
  ['a Sharp member cannot read an open pick', 'DENY', req(SHARP, 'get', 'picks/p1', null, pick())],
  ['manual Sharp cannot read an open pick', 'DENY', req(SHARP_MANUAL, 'get', 'picks/p1', null, pick())],
  ['an expired Sharp+ member cannot read an open pick', 'DENY', req(EXPIRED, 'get', 'picks/p1', null, pick())],
  ['plan code 9 (number) reads an open pick', 'ALLOW', req(CODE9, 'get', 'picks/p1', null, pick())],
  ['plan code "9" (text) reads an open pick', 'ALLOW', req(CODE9TXT, 'get', 'picks/p1', null, pick())],
  ['plan code 1 (free) cannot read an open pick', 'DENY', req(CODE1, 'get', 'picks/p1', null, pick())],
  ['a member cannot extend their own access', 'DENY', req(SHARP, 'update', `users/${SHARP}`, { plan: 'edge', accessUntil: '2030-01-01T00:00:00Z' }, { plan: 'edge' })],
  ['a Pro member cannot read a draft', 'DENY', req(PRO, 'get', 'picks/d1', null, pick({ status: 'draft' }))],
  ['the admin reads a draft', 'ALLOW', req(ADMIN, 'get', 'picks/d1', null, pick({ status: 'draft' }))],
  ['signed out reads nothing', 'DENY', req(null, 'get', 'picks/s1', null, pick({ status: 'won' }))],
  ['a member reads a teaser', 'ALLOW', req(MEMBER, 'get', 'picks_public/p1', null, { status: 'posted', stake: 1 })],
  ['the admin posts a draft', 'ALLOW', req(ADMIN, 'create', 'picks/n1', pick({ status: 'draft' }))],
  ['a Pro member cannot post', 'DENY', req(PRO, 'create', 'picks/n1', pick({ status: 'draft', created_by: PRO }))],
  ['the admin cannot write a computed field', 'DENY', req(ADMIN, 'create', 'picks/n1', pick({ status: 'draft', clv: 0.05 }))],
  ['a stake of 12 is refused', 'DENY', req(ADMIN, 'create', 'picks/n1', pick({ status: 'draft', stake: 12 }))],
  // founder 2026-10-30 (research and development): the admin edits, voids and deletes at any time; nobody else does
  ['the admin deletes a pick', 'ALLOW', req(ADMIN, 'delete', 'picks/s1', null, pick({ status: 'won' }))],
  ['a Pro member cannot delete a pick', 'DENY', req(PRO, 'delete', 'picks/s1', null, pick({ status: 'won' }))],
  ['the admin deletes a teaser', 'ALLOW', req(ADMIN, 'delete', 'picks_public/s1', null, { status: 'won', stake: 1 })],
  ['a member cannot delete a teaser', 'DENY', req(MEMBER, 'delete', 'picks_public/s1', null, { status: 'won', stake: 1 })],
  ['the admin edits a settled pick\'s note a day later', 'ALLOW', req(ADMIN, 'update', 'picks/s1', pick({ status: 'won', posted_at: '2026-10-27T10:00:00Z', note: 'x'.repeat(5000), edited_at: NOW }), pick({ status: 'won', posted_at: '2026-10-27T10:00:00Z' }))],
  ['the admin cannot edit a computed field', 'DENY', req(ADMIN, 'update', 'picks/s1', pick({ status: 'won', posted_at: '2026-10-27T10:00:00Z', clv: 0.3, edited_at: NOW }), pick({ status: 'won', posted_at: '2026-10-27T10:00:00Z' }))],
  ['the admin voids a pick a day later', 'ALLOW', req(ADMIN, 'update', 'picks/s1', pick({ status: 'void', void_reason: 'r', posted_at: '2026-10-27T10:00:00Z', edited_at: NOW }), pick({ status: 'posted', posted_at: '2026-10-27T10:00:00Z' }))],
  // owner 2026-12-05: won / lost by hand, only for a bet no feed settles (an outright, a typed match)
  ['the admin marks an outright won', 'ALLOW', req(ADMIN, 'update', 'picks/s1', pick({ kind: 'outright', match_id: null, status: 'won', date: '2026-11-16', edited_at: NOW }), pick({ kind: 'outright', match_id: null }))],
  ['the admin marks a typed match lost', 'ALLOW', req(ADMIN, 'update', 'picks/s1', pick({ match_id: null, status: 'lost', edited_at: NOW }), pick({ match_id: null }))],
  ['the admin cannot mark a board match winner won by hand', 'DENY', req(ADMIN, 'update', 'picks/s1', pick({ match_id: 999001, market: 'Match winner', status: 'won', edited_at: NOW }), pick({ match_id: 999001, market: 'Match winner' }))],
  ['the admin marks a typed market on a board match won', 'ALLOW', req(ADMIN, 'update', 'picks/s1', pick({ match_id: 999001, market: 'Other', status: 'won', edited_at: NOW }), pick({ match_id: 999001, market: 'Other' }))],
  ['a hand-set result cannot carry a price change', 'DENY', req(ADMIN, 'update', 'picks/s1', pick({ kind: 'outright', match_id: null, status: 'won', posted_price: 9, edited_at: NOW }), pick({ kind: 'outright', match_id: null }))],
  ['a Pro member cannot mark a result', 'DENY', req(PRO, 'update', 'picks/s1', pick({ kind: 'outright', match_id: null, status: 'won', edited_at: NOW }), pick({ kind: 'outright', match_id: null }))],
  ['a Pro member cannot edit a pick', 'DENY', req(PRO, 'update', 'picks/s1', pick({ note: 'y', posted_at: '2026-10-27T10:00:00Z', edited_at: NOW }), pick({ posted_at: '2026-10-27T10:00:00Z' }))],
  ['a member cannot write a teaser', 'DENY', req(MEMBER, 'create', 'picks_public/n1', { status: 'posted', stake: 1 })],
  ['a member cannot make themselves Pro', 'DENY', req(MEMBER, 'update', `users/${MEMBER}`, { plan: 'pro', fullName: 'x' }, { plan: 'free', fullName: 'x' })],
  ['a member still updates their own profile', 'ALLOW', req(MEMBER, 'update', `users/${MEMBER}`, { plan: 'free', fullName: 'y' }, { plan: 'free', fullName: 'x' })],
  ['sign-up creates a free profile', 'ALLOW', req(MEMBER, 'create', `users/${MEMBER}`, { plan: 'free', fullName: 'x' })],
  ['sign-up cannot create a Pro profile', 'DENY', req(MEMBER, 'create', `users/${MEMBER}`, { plan: 'pro', fullName: 'x' })],
  // unchanged from the live rules
  ['the admin writes the admin ledger', 'ALLOW', req(ADMIN, 'update', 'admin/log', { payload: 1 }, { payload: 0 })],
  ['a member cannot read the admin ledger', 'DENY', req(MEMBER, 'get', 'admin/log', null, { payload: 0 })],
  ['a member reads an intel note', 'ALLOW', req(MEMBER, 'get', 'intel_notes/n1', null, { text: 'x' })],
  ['a member cannot write an intel note', 'DENY', req(MEMBER, 'create', 'intel_notes/n2', { text: 'x' })],
  ['a member reads a News edit', 'ALLOW', req(MEMBER, 'get', 'news_edits/e1', null, { itemId: 't1', title: 'x' })],
  ['a member cannot write a News edit', 'DENY', req(MEMBER, 'create', 'news_edits/e2', { itemId: 't1', title: 'x' })],
  ['the admin writes a News edit', 'ALLOW', req(ADMIN, 'create', 'news_edits/e3', { itemId: 't1', title: 'x' })],
  ['a member creates an affiliate click with their uid', 'ALLOW', req(MEMBER, 'create', 'affiliate_clicks/c1', { uid: MEMBER })],
];

async function test() {
  const body = { source: files(), testSuite: { testCases: CASES.map(([, expectation, c]) => Object.assign({ expectation }, c)) } };
  const r = await call('POST', `${API}/projects/${PROJECT}:test`, body);
  const res = r.testResults || [];
  let bad = 0;
  CASES.forEach(([name, want], i) => {
    const t = res[i] || {}, ok = t.state === 'SUCCESS';
    if (!ok) bad++;
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name} (${want})${ok ? '' : ' — ' + JSON.stringify(t).slice(0, 400)}`);
  });
  (r.issues || []).forEach(x => console.log('  issue: ' + JSON.stringify(x).slice(0, 300)));
  console.log(`firestore-rules test: ${CASES.length - bad}/${CASES.length} hold on Google's evaluator`);
  return bad ? 1 : 0;
}
async function live() {
  const rel = await call('GET', `${API}/projects/${PROJECT}/releases/cloud.firestore`);
  const rs = await call('GET', `${API}/${rel.rulesetName}`);
  const f = (rs.source && rs.source.files || [])[0] || {};
  return { name: rel.rulesetName, updated: rel.updateTime, content: f.content || '' };
}
async function diff() {
  const L = await live();
  console.log(`live release: ${L.name} (updated ${L.updated})`);
  if (L.content.trim() === SOURCE.trim()) { console.log('live rules = repo firestore.rules'); return 0; }
  const a = L.content.split('\n'), b = SOURCE.split('\n');
  console.log('--- live\n+++ repo');
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) { if (a[i] != null) console.log(`-${i + 1}: ${a[i]}`); if (b[i] != null) console.log(`+${i + 1}: ${b[i]}`); }
  return 0;
}
async function deploy() {
  if (await test()) { console.error('firestore-rules deploy: the test is red — nothing deployed'); return 1; }
  const before = await live();
  console.log(`replacing live ruleset ${before.name} (updated ${before.updated}); its source is printed for the record:\n${before.content}`);
  const rs = await call('POST', `${API}/projects/${PROJECT}/rulesets`, { source: files() });
  await call('PATCH', `${API}/projects/${PROJECT}/releases/cloud.firestore`, { release: { name: `projects/${PROJECT}/releases/cloud.firestore`, rulesetName: rs.name } });
  const after = await live();
  const ok = after.content.trim() === SOURCE.trim();
  console.log(`deployed ${rs.name}; live now = repo: ${ok}`);
  return ok ? 0 : 1;
}
const mode = process.argv[2];
const run = { diff, test, deploy }[mode];
if (!run) { console.error('usage: node tools/firestore-rules.mjs diff|test|deploy'); process.exit(2); }
run().then(c => process.exit(c), e => { console.error('firestore-rules: ' + e.message); process.exit(1); });
