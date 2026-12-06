/* bettracker-cloud.js — the Bet Tracker in the member's account (founder 2026-12-05).
 * The page keeps working on bettracker-store.js (this browser); this file keeps that copy and the account in step:
 *   users/{uid}/tracker_banks/{bankId}   one bankroll
 *   users/{uid}/tracker_bets/{betId}     one bet (+ createdTs / resTs, server times the rules read)
 * Private by firestore.rules: only the member's own uid reads or writes them. The same rules hold the 10-minute rule
 * (a bet may change for 10 minutes after logging, a result for 10 minutes after it was set; the admin at any time), so
 * the lock is real and not only this browser's.
 * On sign-in the account's copy replaces the browser's. The very first time (account empty, browser copy not another
 * member's) the browser's bets go up instead. A refused or failed save reloads the account's copy.
 * Not signed in, no Firebase, or the rules not published yet (read refused): nothing happens and the page stays local.
 * shortcut: two devices writing the same bet at once: the last save wins; add a merge if members report lost edits.
 */
(function () {
  'use strict';
  var store = window.BetTrackerStore; if (!store || !store.exportDoc) return;
  var OWNER = 'stennisfy.bettracker.owner', uid = null, last = null, busy = false;

  function fs() { return window.firebase && firebase.firestore ? firebase.firestore() : null; }
  function col(name) { return fs().collection('users').doc(uid).collection(name); }
  function plain(o) { var d = {}; Object.keys(o).forEach(function (k) { if (o[k] !== undefined) d[k] = o[k]; }); return d; }
  function snap(doc) {
    var m = { banks: {}, bets: {} };
    doc.banks.forEach(function (b) { m.banks[b.id] = JSON.stringify(b); });
    doc.bets.forEach(function (b) { m.bets[b.id] = JSON.stringify(b); });
    return m;
  }
  function owner(v) { try { if (v) localStorage.setItem(OWNER, v); return localStorage.getItem(OWNER); } catch (e) { return null; } }

  // Send what changed in the browser's copy since the last send.
  function sync() {
    if (!uid || !last || busy) return;
    var doc = store.exportDoc(), now = snap(doc), TS = firebase.firestore.FieldValue.serverTimestamp, ops = [];
    doc.banks.forEach(function (b) { if (last.banks[b.id] !== now.banks[b.id]) ops.push(col('tracker_banks').doc(String(b.id)).set(plain(b))); });
    Object.keys(last.banks).forEach(function (id) { if (!(id in now.banks)) ops.push(col('tracker_banks').doc(id).delete()); });
    doc.bets.forEach(function (b) {
      var was = last.bets[b.id]; if (was === now.bets[b.id]) return;
      var d = plain(b), prev = was ? JSON.parse(was) : null, ref = col('tracker_bets').doc(String(b.id));
      if (!prev) { d.createdTs = TS(); d.resTs = b.res ? TS() : null; ops.push(ref.set(d)); }
      else { if (prev.res !== b.res) d.resTs = TS(); ops.push(ref.set(d, { merge: true })); }
    });
    Object.keys(last.bets).forEach(function (id) { if (!(id in now.bets)) ops.push(col('tracker_bets').doc(id).delete()); });
    last = now;
    if (ops.length) Promise.all(ops).catch(function (e) { console.warn('[bet tracker] the account refused a save; reloading the account copy', e && e.code); pull(); });
  }

  // Read the account's copy into the browser.
  function pull() {
    if (!uid || !fs()) return Promise.resolve();
    busy = true;
    return Promise.all([col('tracker_banks').get(), col('tracker_bets').get()]).then(function (r) {
      var banks = r[0].docs.map(function (d) { return d.data(); });
      var bets = r[1].docs.map(function (d) { var x = d.data(); delete x.createdTs; delete x.resTs; return x; });
      var local = store.exportDoc(), own = owner();
      if (!banks.length && !bets.length && (!own || own === uid) && (local.bets.length || local.banks.length)) last = { banks: {}, bets: {} };   // first time: the browser's bets go up
      else { store.replaceDoc({ banks: banks, bets: bets }); last = snap(store.exportDoc()); }
      owner(uid); busy = false; sync();
      if (window.TrackerPage && window.TrackerPage.reload) window.TrackerPage.reload();
    }).catch(function (e) { busy = false; last = null; console.warn('[bet tracker] the account copy could not be read; this browser only', e && e.code); });
  }

  // every store call that can write is followed by a send
  ['listBanks', 'listBets', 'saveBank', 'deleteBank', 'saveBet', 'lockBet', 'unlockBet', 'deleteBet', 'importBets', 'removeImport'].forEach(function (name) {
    var f = store[name]; if (typeof f !== 'function') return;
    store[name] = function () { var out = f.apply(store, arguments); sync(); return out; };
  });

  function start() {
    var u = window.Stennisfy && Stennisfy.currentUser ? Stennisfy.currentUser() : null;
    if (!u || !u.uid || !fs()) return;
    uid = u.uid; pull();
  }
  if (window.Stennisfy && Stennisfy.whenAuthReady) Stennisfy.whenAuthReady().then(start);

  window.BetTrackerCloud = { _sync: sync, _pull: pull, _start: start };
})();
