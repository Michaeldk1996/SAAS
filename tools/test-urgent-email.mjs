#!/usr/bin/env node
// tools/urgent-email.mjs against a fake Microsoft sign-in + Graph server. Each check names its mutant.
import http from 'node:http';
import fs from 'node:fs';
import { sendUrgent } from './urgent-email.mjs';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } };

const seen = [];
let mailStatus = 202;
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => { b += d; });
  req.on('end', () => {
    seen.push({ url: req.url, auth: req.headers.authorization || '', body: b });
    if (req.url.endsWith('/oauth2/v2.0/token')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"access_token":"T0K"}'); return; }
    res.writeHead(mailStatus); res.end();
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const env = { MS_TENANT_ID: 'tenant-1', MS_CLIENT_ID: 'cid', MS_CLIENT_SECRET: 'sec', ALERT_EMAIL_FROM: 'alerts@example.com',
  ALERT_EMAIL_TO: 'owner@example.com', MS_LOGIN_URL: base, MS_GRAPH_URL: base };
try {
  const r = await sendUrgent('URGENT — Stennisfy dashboard is broken', 'line 1\nline 2', env);
  const tokenReq = seen.find((s) => s.url === '/tenant-1/oauth2/v2.0/token');
  const mailReq = seen.find((s) => s.url === '/v1.0/users/alerts%40example.com/sendMail');
  ok(r.ok && tokenReq && /grant_type=client_credentials/.test(tokenReq.body) && /scope=https%3A%2F%2Fgraph\.microsoft\.com%2F\.default/.test(tokenReq.body),
    'signs in app-only (client credentials) for Graph');
  const m = mailReq && JSON.parse(mailReq.body).message;
  ok(mailReq && mailReq.auth === 'Bearer T0K' && m.subject === 'URGENT — Stennisfy dashboard is broken' && m.body.content === 'line 1\nline 2'
    && m.toRecipients[0].emailAddress.address === 'owner@example.com' && m.importance === 'high', 'sends ONE mail from the alert mailbox to the owner, high importance');
  seen.length = 0;
  const off = await sendUrgent('x', 'y', { ...env, MS_CLIENT_SECRET: '' });
  ok(!off.ok && /not configured.*MS_CLIENT_SECRET/.test(off.why) && seen.length === 0, 'a missing secret sends nothing and says which — MUTANT: calling Graph without a secret');
  mailStatus = 403;
  const no = await sendUrgent('x', 'y', env);
  ok(!no.ok && no.why === 'HTTP 403', 'a refused send (no Mail.Send right) is reported, never counted as sent');
  const src = fs.readFileSync(new URL('./urgent-email.mjs', import.meta.url), 'utf8');
  ok(!/console\.log\([^)]*(MS_CLIENT_SECRET|access_token|tok\b)/.test(src), 'never logs the secret or the token');
} finally { srv.closeAllConnections(); srv.close(); }
console.log(`\ntest-urgent-email: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
