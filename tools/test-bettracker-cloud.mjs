#!/usr/bin/env node
// bettracker-cloud.js against a fake Firestore (no network): the browser's bets go up the first time, the account's copy
// wins afterwards, another member's browser copy never goes up, a save sends one write with the server times the rules
// read, and a refused save reloads the account's copy. The rules themselves are NOT evaluated here (tools/firestore-rules.mjs).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const storeApi = createRequire(import.meta.url)(path.join(ROOT, 'bettracker-store.js'));
const SRC = fs.readFileSync(path.join(ROOT, 'bettracker-cloud.js'), 'utf8');
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const TS = { serverTime: true };
const tick = () => new Promise(r => setTimeout(r, 0));
const bet = (id, extra) => Object.assign({ id, date: '2026-10-28', tour: 'Vienna', level: '500', surface: 'Indoor hard', market: 'Match winner', line: null, book: 'bet105',
  odds: 2.1, close: null, stake: 1, res: null, timing: 'pre', type: 'Single', legs: 1, text: 'A to win', bank: 'b1', tilt: false }, extra);

// one fake account database shared by every "browser" of a run: { 'users/UID/tracker_bets': Map(id → data) }
function fakeDb(data, log, refuse) {
  const col = p => ({
    doc: id => ({
      set: (d, o) => { log.push(['set', p, id, d]); if (refuse.on) return Promise.reject({ code: 'permission-denied' });
        const m = data[p] || (data[p] = new Map()); m.set(id, o && o.merge ? Object.assign({}, m.get(id), d) : d); return Promise.resolve(); },
      delete: () => { log.push(['delete', p, id]); (data[p] || new Map()).delete(id); return Promise.resolve(); },
      collection: name => col(p + '/' + id + '/' + name)
    }),
    get: () => Promise.resolve({ docs: [...(data[p] || new Map()).values()].map(d => ({ data: () => Object.assign({}, d) })) })
  });
  const firestore = () => ({ collection: col }); firestore.FieldValue = { serverTimestamp: () => TS };
  return { firestore };
}
async function browser(data, uid, local, ls, log, refuse) {
  const store = storeApi.create({ local, session: mem() }), reloads = [];
  const window = { BetTrackerStore: store, firebase: fakeDb(data, log, refuse), Stennisfy: { currentUser: () => ({ uid }), whenAuthReady: () => Promise.resolve() }, TrackerPage: { reload: () => reloads.push(1) } };
  vm.runInNewContext(SRC, { window, firebase: window.firebase, Stennisfy: window.Stennisfy, localStorage: ls, console: { warn() {} }, Promise, JSON, Object, String });
  await tick(); await tick();
  return { store, reloads };
}

const fails = [], ok = (n, c) => { if (!c) fails.push(n); };
const data = {}, log = [], refuse = { on: false };
const BETS = 'users/u1/tracker_bets', BANKS = 'users/u1/tracker_banks';

// 1 · a browser that already holds bets, an empty account: they go up, each with the server times
const l1 = mem(), ls1 = mem(), pre = storeApi.create({ local: l1, session: mem() });
pre.listBanks(); pre.saveBet(bet(1)); pre.saveBet(bet(2, { res: 'won' }));
const a = await browser(data, 'u1', l1, ls1, log, refuse);
ok('first time: both bets and the bankroll go up', data[BETS] && data[BETS].size === 2 && data[BANKS].size === 1);
ok('first time: createdTs is the server time; resTs only on a settled bet', data[BETS].get('1').createdTs === TS && data[BETS].get('1').resTs === null && data[BETS].get('2').resTs === TS);
ok('first time: the page is told to reload', a.reloads.length === 1);

// 2 · a save sends one write; a result sends resTs
log.length = 0; a.store.saveBet(bet(3)); await tick();
ok('a new bet is one write', log.length === 1 && log[0][0] === 'set' && log[0][2] === '3' && log[0][3].createdTs === TS);
log.length = 0; a.store.saveBet(bet(3, { res: 'lost' })); await tick();
ok('a result is one write and carries resTs, not createdTs', log.length === 1 && log[0][3].resTs === TS && !('createdTs' in log[0][3]));
log.length = 0; a.store.deleteBet(3); await tick();
ok('a delete is one delete', log.length === 1 && log[0][0] === 'delete' && log[0][2] === '3');

// 3 · a second browser of the same member, empty: the account's copy comes down, nothing goes up
log.length = 0;
const b = await browser(data, 'u1', mem(), mem(), log, refuse);
ok('second browser: the account bets come down', b.store.listBets(null).map(x => x.id).join() === '1,2');
ok('second browser: no server time leaks into a bet', !('createdTs' in b.store.listBets(null)[0]));
ok('second browser: nothing new is created in the account', !log.some(x => x[0] === 'set' && x[3].createdTs === TS));

// 4 · another member on the first browser (its copy belongs to u1): nothing of u1 goes into u2's account
log.length = 0;
const c = await browser(data, 'u2', l1, ls1, log, refuse);
ok('another member: u1\'s bets are not uploaded', !data['users/u2/tracker_bets'] || data['users/u2/tracker_bets'].size === 0);
ok('another member: the browser copy is replaced, u1\'s bets are gone from it', c.store.listBets(null).length === 0);

// 5 · the account refuses a save (10 minutes over): the account's copy comes back
const d = await browser(data, 'u1', mem(), mem(), log, refuse);
refuse.on = true; d.store.saveBet(bet(1, { odds: 9 })); await tick(); refuse.on = false; await tick(); await tick();
ok('a refused save: the browser shows the account\'s bet again', d.store.listBets(null).find(x => x.id === 1).odds === 2.1 && d.reloads.length === 2);

for (const f of fails) console.log('  FAIL ', f);
console.log(fails.length ? `bettracker-cloud: ${fails.length} failure(s)` : 'bettracker-cloud: all checks pass');
process.exit(fails.length ? 1 : 0);
