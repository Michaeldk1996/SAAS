#!/usr/bin/env node
// Urgent email (owner 2026-12-15, alert cut-down): ONLY for the two things that cannot wait — the live dashboard is
// broken (job-fail-alert.mjs, the post-deploy check's first red run) and the site data is more than 2 hours old
// (tools/data-alarms.sql dispatches .github/workflows/urgent-email.yml). Everything else stays on Telegram.
// Sent through Microsoft Graph with an app-only (client credentials) Mail.Send app, from ALERT_EMAIL_FROM to
// ALERT_EMAIL_TO. Not configured (any secret missing) = nothing sent, a ::warning:: in the log; never a failed job.
// Env: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, ALERT_EMAIL_FROM, ALERT_EMAIL_TO;
//      MS_LOGIN_URL / MS_GRAPH_URL point the test at a fake server (tools/test-urgent-email.mjs).
import { fileURLToPath } from 'node:url';

const NEED = ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'ALERT_EMAIL_FROM', 'ALERT_EMAIL_TO'];

export async function sendUrgent(subject, text, env = process.env) {
  const missing = NEED.filter((k) => !String(env[k] || '').trim());
  if (missing.length) return { ok: false, why: `not configured (missing ${missing.join(', ')})` };
  const login = (env.MS_LOGIN_URL || 'https://login.microsoftonline.com').replace(/\/$/, '');
  const graph = (env.MS_GRAPH_URL || 'https://graph.microsoft.com').replace(/\/$/, '');
  try {
    const t = await fetch(`${login}/${encodeURIComponent(env.MS_TENANT_ID)}/oauth2/v2.0/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.MS_CLIENT_ID, client_secret: env.MS_CLIENT_SECRET,
        scope: 'https://graph.microsoft.com/.default' }) });
    if (!t.ok) return { ok: false, why: `sign-in HTTP ${t.status}` };
    const { access_token: tok } = await t.json();
    const r = await fetch(`${graph}/v1.0/users/${encodeURIComponent(env.ALERT_EMAIL_FROM)}/sendMail`, {
      method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ saveToSentItems: true, message: { subject: String(subject).slice(0, 200), importance: 'high',
        body: { contentType: 'Text', content: String(text).slice(0, 20000) },
        toRecipients: String(env.ALERT_EMAIL_TO).split(',').map((a) => ({ emailAddress: { address: a.trim() } })) } }) });
    return { ok: r.status === 202, why: `HTTP ${r.status}` };
  } catch (e) { return { ok: false, why: e.name }; }       // never echo a URL or token
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [subject, text] = process.argv.slice(2);
  if (!subject) { console.log('usage: urgent-email.mjs <subject> <text>'); process.exit(2); }
  const r = await sendUrgent(subject, text || subject);
  console.log(r.ok ? `urgent email sent (${r.why})` : `::warning title=Urgent email NOT sent::${r.why}`);
  console.log(`${subject}\n${text || ''}`);
  process.exit(0);
}
