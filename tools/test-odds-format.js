// Odds format (founder 2026-12-09): auth.js converts the member's chosen format; bookmaker fractions; true minus.
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'auth.js'), 'utf8');
function load(stored) {
  const store = { 'stennisfy.oddsFormat': stored };
  const win = { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem() {} },
    document: { createElement: () => ({}), head: { appendChild() {} } } };
  win.window = win;
  try { vm.runInNewContext(src, Object.assign(win, { Intl, Promise, setTimeout, console })); } catch (e) {}
  return win.Stennisfy;
}
const S = load(null);
const f = d => S.formatOdds(d, 'fractional'), a = d => S.formatOdds(d, 'american');
const want = { 1.70: '7/10', 1.91: '10/11', 2.37: '11/8', 1.44: '4/9', 2.62: '13/8', 1.62: '8/13', 1.83: '5/6',
  2.0: 'Evs', 2.5: '6/4', 3.1: '21/10', 1.75: '3/4', 1.06: '1/16', 34: '33/1', 1.01: '1/100',
  1.35: '7/20', 1.21: '21/100', 1.45: '9/20', 1.36: '4/11', 1.025: '1/40', 1.3456: '7/20' };
for (const [d, fr] of Object.entries(want)) assert.strictEqual(f(+d), fr, `${d} fractional`);
assert.strictEqual(a(1.70), '−143'); assert.strictEqual(a(2.5), '+150'); assert.strictEqual(a(2.0), '+100');
assert.strictEqual(S.formatOdds(1.7, 'decimal'), '1.70');
// No format given: the device copy decides (a signed-out read), decimal when nothing is stored.
assert.strictEqual(S.formatOdds(1.7), '1.70');
assert.strictEqual(load('american').formatOdds(1.7), '−143');
assert.strictEqual(load('bogus').oddsFormat(), 'decimal');
// oddsText: decimal keeps the surface's own text; other formats convert; a missing price keeps its dash.
assert.strictEqual(S.oddsText(1.234, '1.234'), '1.234');
assert.strictEqual(load('fractional').oddsText(1.7, '1.70'), '7/10');
assert.strictEqual(load('american').oddsText(null, '—'), '—');
// Exact (band edges): no rounding to a bookmaker price; standard prices that are exact stay standard.
assert.strictEqual(S.formatOdds(1.36, 'fractional', true), '9/25');
assert.strictEqual(S.formatOdds(1.36, 'fractional'), '4/11');
assert.strictEqual(S.formatOdds(1.50, 'fractional', true), '1/2');
assert.strictEqual(S.formatOdds(2.00, 'fractional', true), 'Evs');
for (let c = 101; c <= 3000; c++) {
  const d = c / 100, [n, m] = (S.formatOdds(d, 'fractional', true).replace('Evs', '1/1')).split('/').map(Number);
  assert.ok(Math.abs(1 + n / m - d) < 1e-9, `exact ${d} -> ${n}/${m}`);
}
// Converting must never move the price by more than half a cent.
for (let d = 1.01; d < 30; d += 0.01) {
  const [n, m] = (f(d) === 'Evs' ? '1/1' : f(d)).split('/').map(Number);
  const shown = d < 1.10 ? Math.round(d * 1000) / 1000 : Math.round(d * 100) / 100;
  assert.ok(Math.abs(1 + n / m - shown) < 0.0052, `${d.toFixed(2)} -> ${f(d)}`);
}
// Signed out (owner 2026-12-09: "always default on decimal"): the device copy is cleared and a page printed in another
// format is told to reprint (decimal); signed in, the device copy follows the account. Firebase is a stub here.
function authRun(stored, fbUser, profile) {
  const store = stored ? { 'stennisfy.oddsFormat': stored } : {}, events = [];
  const win = { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } },
    document: { createElement: () => ({}), head: { appendChild: s => setTimeout(() => s.onload && s.onload()) } },
    CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; }, dispatchEvent: e => events.push(e.type + ':' + e.detail) };
  const auth = { setPersistence: () => Promise.resolve(), onAuthStateChanged: cb => setTimeout(() => cb(fbUser)) };
  const fb = { initializeApp: () => ({}), auth: Object.assign(() => auth, { Auth: { Persistence: { LOCAL: 'local' } } }),
    firestore: () => ({ collection: () => ({ doc: () => ({ get: () => Promise.resolve({ exists: true, data: () => profile || {} }) }) }) }) };
  win.window = win; win.firebase = fb;
  try { vm.runInNewContext(src, Object.assign(win, { Intl, Promise, setTimeout, console })); } catch (e) {}
  return win.Stennisfy.whenAuthReady().then(() => new Promise(r => setTimeout(r, 20))).then(() => ({ stored: store['stennisfy.oddsFormat'] ?? null, events }));
}
(async () => {
  let r = await authRun('fractional', null);
  assert.deepStrictEqual(r, { stored: null, events: ['stennisfy:oddsformat:decimal'] }, 'signed out: device copy cleared, page reprints decimal');
  r = await authRun(null, null);
  assert.deepStrictEqual(r, { stored: null, events: [] }, 'signed out, nothing stored: decimal, no reprint');
  r = await authRun('fractional', { uid: 'u1', email: 'a@b.c', emailVerified: true, providerData: [] }, { oddsFormat: 'american' });
  assert.deepStrictEqual(r, { stored: 'american', events: ['stennisfy:oddsformat:american'] }, 'signed in: the account format wins');
  r = await authRun(null, { uid: 'u2', email: 'a@b.c', emailVerified: true, providerData: [] }, {});
  assert.deepStrictEqual(r, { stored: 'decimal', events: [] }, 'a new account with no format: decimal');
  console.log('test-odds-format: ok');
})().catch(e => { console.error(e); process.exit(1); });
