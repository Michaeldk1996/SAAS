// Alert tracker + one-time link codes (owner 2026-12-24; rules: .claude/rules/sharp-drops.md "Tracker, block, one-time codes").
// The admin tab's renderer is sliced out of admin.html and run; the account page's wiring is read off its source.
// The bot side (used codes, link history, public.sharp_tracker) is tools/test-sharp-mto-sql.py / test-sharp-drops-sql.py.
import fs from 'node:fs';
const ROOT = new URL('..', import.meta.url);
const admin = fs.readFileSync(new URL('admin.html', ROOT), 'utf8'), acct = fs.readFileSync(new URL('account.html', ROOT), 'utf8');
let passed = 0, failed = 0;
const check = (n, ok, d) => { ok ? passed++ : failed++; console.log(ok ? '  PASS ' : '  FAIL ', n, ok ? '' : '\n        ' + String(d).slice(0, 400)); };
const slice = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('anchor: ' + from); return src.slice(a, b); };
const html = new Function(slice(admin, 'const esc = ', '\n') + slice(admin, 'const fmtTs = ', '\n')
  + slice(admin, 'function alertMembersHtml', '\n</script>').replace(/\n\}\n[\s\S]*$/, '\n}\n') + 'return alertMembersHtml;')();
const doc = { at: '2026-12-24T10:00:00Z', members: [
  { uid: 'u1', name: 'Share <b>', email: 's@x.test', plan: 'pro', linked: true, mtoLinked: true, mtoPaused: true, linkedAt: '2026-12-01T00:00:00Z', sent7: 40, links30: 5, accounts30: 3, flagged: true },
  { uid: 'u2', name: 'Fine', email: 'f@x.test', plan: 'pro', linked: true, sent7: 12, links30: 1, accounts30: 1, flagged: false },
  { uid: 'u3', name: 'New', email: 'n@x.test', plan: 'pro', sent7: 0, links30: 0, accounts30: 0, flagged: false }] };
const h = html(doc, { u2: { at: 'x' } });
check('summary counts: members, linked per bot, blocked, flagged', h.includes('3 with alert settings · 2 linked to Dropping odds · 1 linked to MTO · 1 blocked · 1 flagged'), h.slice(0, 400));
check('a member on 2+ Telegram accounts is marked', /<span class="pill bad">3 · shared\?<\/span>/.test(h) && (h.match(/shared\?/g) || []).length === 1, h);
check('the block list decides the button: blocked → Unblock, the rest → Block', /data-block="u2" data-on="1"[^>]*>Unblock</.test(h) && /data-block="u1" data-on="0"[^>]*>Block</.test(h), h);
check('names are escaped', h.includes('Share &lt;b&gt;') && !h.includes('Share <b>'), h);
check('a real zero is 0, a missing date a dash', />0<\/td><td class="num">0<\/td><td class="num">0<\/td>/.test(h) && h.includes('<td>—</td>'), h);
check('no tracker yet: says so, no table', html(null, {}).includes('no tracker yet') && !html(null, {}).includes('<table'));
check('the tab is wired: listed, drawn at boot, block list written with merge', admin.includes("['tab6','6 · Alert members']") && admin.includes('renderAlertMembers();\n}')
  && /doc\('alertBlocks'\)\.set\(\{ uids: \{ \[uid\]:[^\n]*\{ merge:true \}/.test(admin));
check('account page: New code replaces the code for a linked member, on both cards', acct.includes('id="dropNew">New code') && acct.includes('id="mtoNew">New code')
  && acct.includes("linkCode: DC.newCode(), tz: dropZone() } })\n      .then(function(u){ user = u; render(); })"));
check('account page: a blocked member sees it on both cards, before any control', (acct.match(/if\(sdBlocked\)\{ \$\('(drop|mto)Body'\)\.innerHTML = blockedRow\(\); return; \}/g) || []).length === 2);
console.log(`test-alert-tracker: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
