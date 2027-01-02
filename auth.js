/*
 * Stennisfy — shared client-side session + preferences module (Firebase-backed).
 *
 * Plain <script>-includable (no ES modules/imports). Exposes a global `Stennisfy`.
 * This module replaces the earlier localStorage-only implementation with a real
 * Firebase Authentication + Cloud Firestore backend, while keeping the same
 * public `Stennisfy.*` surface so existing pages (auth.html, account.html, the
 * dashboard) keep working with only their async call-sites updated.
 *
 * The Firebase compat SDK is loaded on demand from Google's gstatic CDN, so
 * there is no new local JS file to add to the deploy pipeline and no extra
 * <script> tag is required on the pages — including auth.js is enough.
 *
 * Firestore user document: users/{uid}
 *   fullName, email, plan ('free'), oddsFormat ('decimal'),
 *   favouriteBookmakers [], favouriteMatches [] (TEN-403: starred match keys), watchPlayers [] (watched player keys), timezone,
 *   notifications { favouritePlayers, valuePicks, openingOdds, sharpMoney } (all false),
 *   createdAt (server timestamp)
 */
(function (global) {
  'use strict';

  /* ---------- Firebase project config (public web keys, not secrets) ---------- */
  var firebaseConfig = {
    apiKey: 'AIzaSyA9NYa0FY9gZHa7Cuwvxr-WtBWuSw-dCNs',
    authDomain: 'tennis-edge-75cd9.firebaseapp.com',
    projectId: 'tennis-edge-75cd9',
    storageBucket: 'tennis-edge-75cd9.firebasestorage.app',
    messagingSenderId: '740095842288',
    appId: '1:740095842288:web:b10f428e7c1e3e354c2f35',
    measurementId: 'G-L2RZQB615T'
  };

  var SDK_VERSION = '10.12.5';
  var SDK_BASE = 'https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/';

  // Legacy default. The timezone field used to store fixed-offset labels like
  // this; those are wrong half the year (DST) and are no longer written. Kept
  // only so the migration map below can recognise the old values on read.
  var DEFAULT_TZ = '(GMT+01:00) Amsterdam';
  var NOTIF_KEYS = ['favouritePlayers', 'valuePicks', 'openingOdds', 'sharpMoney'];

  // The seven fixed-offset labels the old dropdown wrote → their IANA identifiers.
  // Used for display only; we do NOT silently rewrite stored values (a stored
  // label is treated as "automatic" on read — see publicUser — because the field
  // was inert and its default was auto-assigned at signup).
  var LEGACY_TZ_MAP = {
    '(GMT+00:00) London':       'Europe/London',
    '(GMT+01:00) Amsterdam':    'Europe/Amsterdam',
    '(GMT+01:00) Paris':        'Europe/Paris',
    '(GMT+02:00) Athens':       'Europe/Athens',
    '(GMT-05:00) New York':     'America/New_York',
    '(GMT-08:00) Los Angeles':  'America/Los_Angeles',
    '(GMT+10:00) Sydney':       'Australia/Sydney'
  };
  // Canonical localStorage key the app reads to format times (newsTz() in the
  // dashboard reads exactly this). We keep it in sync with the resolved zone so
  // the setting actually takes effect app-wide. The two companion keys record
  // the auto/manual flag and the manual choice for pre-auth/logged-out resolves.
  var TZ_KEY = 'stennisfy.tz';
  var TZ_MODE_KEY = 'stennisfy.tz.mode';
  var TZ_MANUAL_KEY = 'stennisfy.tz.manual';
  // Device copy of the account's odds format, so pages print the right format before the account loads.
  var ODDS_KEY = 'stennisfy.oddsFormat';
  function isOddsFmt(f) { return f === 'decimal' || f === 'fractional' || f === 'american'; }
  function activeOddsFormat() {
    if (_cachedUser && isOddsFmt(_cachedUser.oddsFormat)) return _cachedUser.oddsFormat;
    try { var f = global.localStorage.getItem(ODDS_KEY); if (isOddsFmt(f)) return f; } catch (e) {}
    return 'decimal';
  }
  // One format per page view: the page prints in the format it loaded with (the device copy), so a screen never
  // mixes formats. Read once, at load.
  var _paintedOdds = activeOddsFormat();
  // Signed in: keep the device copy equal to the account. When the account says another format than the page
  // was printed in, 'stennisfy:oddsformat' tells the page (the dashboard reloads once). Only after a successful
  // save, so a browser that blocks storage can never loop.
  // Signed out (owner 2026-12-09: "always default on decimal"): the device copy is cleared, so a signed-out visitor
  // or the next account on this device never inherits the last member's format.
  function syncOddsFormat() {
    var f = _cachedUser ? activeOddsFormat() : 'decimal';
    try { if (_cachedUser) global.localStorage.setItem(ODDS_KEY, f); else global.localStorage.removeItem(ODDS_KEY); } catch (e) { return; }
    if (f !== _paintedOdds && typeof global.CustomEvent === 'function' && global.dispatchEvent) {
      try { global.dispatchEvent(new global.CustomEvent('stennisfy:oddsformat', { detail: f })); } catch (e) {}
    }
  }

  function defaultNotif() {
    return { favouritePlayers: false, valuePicks: false, openingOdds: false, sharpMoney: false };
  }

  // True iff `z` is an IANA identifier this runtime accepts (never for a
  // fixed-offset label — those start with "(GMT"). DST is handled by the id.
  function isValidIana(z) {
    if (!z || typeof z !== 'string' || z.charAt(0) === '(') return false;
    try { new Intl.DateTimeFormat('en-GB', { timeZone: z }); return true; }
    catch (e) { return false; }
  }
  // The device's current zone — what Flashscore follows. '' if unavailable.
  function detectDeviceTz() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; }
    catch (e) { return ''; }
  }
  // Live "GMT±HH:MM" for an IANA id, computed now so DST is always correct.
  // '' if the id is unusable.
  function tzOffsetLabel(zone) {
    if (!isValidIana(zone)) return '';
    try {
      // Computed against "now" so the offset reflects the zone's current DST state.
      var parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'longOffset' })
        .formatToParts(new Date());
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'timeZoneName') {
          return parts[i].value === 'GMT' ? 'GMT+00:00' : parts[i].value; // normalise bare "GMT" → "GMT+00:00"
        }
      }
    } catch (e) {}
    return '';
  }
  // The active zone + whether it's automatic or a manual override.
  // Order of precedence: signed-in manual override → per-device manual override
  // (localStorage, covers pre-auth) → device detection.
  function resolveTz() {
    var u = _cachedUser;
    if (u && u.timezoneMode === 'manual' && isValidIana(u.timezone)) {
      return { zone: u.timezone, mode: 'manual' };
    }
    if (u) return { zone: detectDeviceTz(), mode: 'auto' };
    try {
      var lm = global.localStorage.getItem(TZ_MANUAL_KEY);
      if (isValidIana(lm)) return { zone: lm, mode: 'manual' };
    } catch (e) {}
    return { zone: detectDeviceTz(), mode: 'auto' };
  }
  // Write the resolved zone into the canonical key so every render site that
  // reads it picks up the member's choice. Runs on module load (device default)
  // and again on every auth-state change (applies a signed-in manual override).
  // For an automatic member the written zone equals browser-local, so surfaces
  // that previously fell back to browser-local are unchanged.
  function syncActiveTimezone() {
    try {
      var r = resolveTz();
      var ls = global.localStorage;
      if (r.zone) ls.setItem(TZ_KEY, r.zone);
      ls.setItem(TZ_MODE_KEY, r.mode);
      if (r.mode === 'manual' && r.zone) ls.setItem(TZ_MANUAL_KEY, r.zone);
      else ls.removeItem(TZ_MANUAL_KEY);
    } catch (e) {}
  }

  /* ---------- module state ---------- */
  var _auth = null;
  var _db = null;
  var _cachedUser = null;      // publicUser or null
  var _authResolved = false;   // has onAuthStateChanged fired at least once?
  var _authCbs = [];           // subscribers to auth-state changes

  var _firstAuthResolve;
  var _firstAuth = new Promise(function (res) { _firstAuthResolve = res; });

  var _readyResolve, _readyReject;
  var _ready = new Promise(function (res, rej) { _readyResolve = res; _readyReject = rej; });

  /* ---------- SDK loading ---------- */
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = global.document.createElement('script');
      s.src = src;
      s.async = false; // preserve execution order
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('Failed to load ' + src)); };
      global.document.head.appendChild(s);
    });
  }

  function initFirebase() {
    return loadScript(SDK_BASE + 'firebase-app-compat.js')
      .then(function () {
        return Promise.all([
          loadScript(SDK_BASE + 'firebase-auth-compat.js'),
          loadScript(SDK_BASE + 'firebase-firestore-compat.js')
        ]);
      })
      .then(function () {
        var firebase = global.firebase;
        if (!global.__stennisfyFirebaseApp) {
          global.__stennisfyFirebaseApp = firebase.initializeApp(firebaseConfig);
        }
        _auth = firebase.auth();
        _db = firebase.firestore();
        return _auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function () {});
      })
      .then(function () {
        // Restore/observe the session. Fires once immediately with the persisted
        // user (or null) after the SDK finishes its async session restore — this
        // is why requireAuth() must await the first callback rather than reading
        // currentUser() synchronously on page load.
        var stopPlanWatch, stopKeyWatch;
        _auth.onAuthStateChanged(function (fbUser) {
          // Fetch the restricted keyring in parallel with the session profile.
          // Failed and anonymous reads leave no usable key. Never persist keys locally.
          if (stopKeyWatch) { stopKeyWatch(); stopKeyWatch = null; }
          modelKeys = fbUser && global.__sfEarly ? loadModelKeys() : null;
          if (stopPlanWatch) { stopPlanWatch(); stopPlanWatch = null; }
          var done = function (u) {
            _cachedUser = u;
            _authResolved = true;
            syncActiveTimezone(); // apply a signed-in manual override (or device default)
            syncOddsFormat();
            _firstAuthResolve(u);
            notifyAuth(u);
          };
          if (fbUser) {
            loadProfile(fbUser).then(function (profile) {
              if (!_auth.currentUser || _auth.currentUser.uid !== fbUser.uid) return;
              done(profile);
              // Keep already open dashboards current when the next run rotates its key.
              if (global.__sfEarly && global.sfBspTab && global.sfBspTab('edge')) {
                const perms = _db.collection('syndicateModel').doc('keys');
                if (typeof perms.onSnapshot === 'function') stopKeyWatch = perms.onSnapshot(function (snap) {
                  if (_auth.currentUser !== fbUser || snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) return;
                  modelKeys = Promise.resolve(snap.get('recent') || []);
                }, function () { if (_auth.currentUser === fbUser) modelKeys = null; });
              }
              // A purchase in a different tab changes the same Firebase user.
              // Rebuild the dashboard on a tier change so stale tools are removed.
              var ref = _db.collection('users').doc(fbUser.uid);
              if (typeof ref.onSnapshot === 'function') stopPlanWatch = ref.onSnapshot({includeMetadataChanges:true}, function (snap) {
                if (!_cachedUser || _cachedUser.uid !== fbUser.uid || snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) return;
                var next = publicUser(fbUser, snap.exists ? snap.data() : {});
                if (next.tier !== _cachedUser.tier) { global.location.reload(); return; }
                acceptProfile(next);
              }, function () { /* existing expiry timer still applies */ });
            }).catch(function () {
              // TEN-403: flag the empty fallback so nothing treats it as the stored profile (favourites would be overwritten)
              var pu = publicUser(fbUser, {}); pu.profileLoadFailed = true; done(pu);
            });
          } else {
            done(null);
          }
        });
        _readyResolve();
      })
      .catch(function (err) {
        _readyReject(err);
        // Resolve the first-auth gate so protected pages don't hang forever if
        // the SDK fails to load; they will treat the user as signed out.
        if (!_authResolved) { _authResolved = true; _firstAuthResolve(null); }
        throw err;
      });
  }

  var _initPromise = null;
  function ensureInit() {
    if (!_initPromise) _initPromise = initFirebase();
    return _initPromise.then(function () { return _ready; });
  }

  /* ---------- profile helpers ---------- */
  function loadProfile(fbUser) {
    return _db.collection('users').doc(fbUser.uid).get().then(function (snap) {
      var data = snap && snap.exists ? snap.data() : {};
      return publicUser(fbUser, data);
    });
  }

  // TEN-403: favourite match keys (the dashboard's eventKeyOfMatch) — non-empty strings up to 64
  // chars, no repeats, at most 500 kept (the newest), so a bad write can never bloat the doc.
  function cleanMatchKeys(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var k = list[i];
      if (typeof k === 'string' && k && k.length <= 64 && out.indexOf(k) < 0) out.push(k);
    }
    return out.length > 500 ? out.slice(out.length - 500) : out;
  }

  const publishedAccess = /* PUBLISHED_ACCESS */ null;
  global.sfAccess = publishedAccess;
  // Mirrored from functions/permissions.js for the static site. Parity tested.
  function planRank(plan, source) {
    if (typeof plan !== 'string' && typeof plan !== 'number') return 0;
    const value = String(plan);
    if (['sharp','edge','8'].includes(value)) return 1;
    if (value === 'platinum') return 2;
    if (['pro','9'].includes(value)) return source === 'bsp' ? 2 : 3;
    if (source !== 'bsp' && ['syndicate','10'].includes(value)) return 3;
    return 0;
  }
  function activeRank(data, now) {
    const source = data.planSource, raw = data.accessUntil;
    if(source==='free')return 0;
    if (raw == null) {
      if (source === 'bsp' || source === 'whop') return 0;
    } else {
      const end = typeof raw.toMillis === 'function' ? raw.toMillis() : +new Date(raw);
      if (!Number.isFinite(end) || end <= now) return 0;
    }
    return planRank(data.plan, source);
  }
  function effectivePlan(data) {
    let level = activeRank(data,Date.now());
    if (typeof publishedAccess !== 'undefined' && publishedAccess) {
      const source = String(data.planSource || 'standard');
      const table = Object.prototype.hasOwnProperty.call(publishedAccess.ranks, source)
        ? publishedAccess.ranks[source] : publishedAccess.ranks.standard;
      const raw = data.accessUntil;
      const expires = raw == null ? null : typeof raw.toMillis === 'function' ? raw.toMillis() : +new Date(raw);
      const valid = expires == null ? !publishedAccess.requiresDeadline.includes(source) : expires > Date.now();
      const rank = table[String(data.plan)];
      level = valid && Number.isInteger(rank) && (typeof data.plan==='string' || typeof data.plan==='number') ? rank : 0;
    }
    const tier = ['free','edge','platinum','pro'][level];
    const v = data.accessUntil;
    const until = !level || v == null ? null : (typeof v.toMillis === 'function' ? v.toMillis() : +new Date(v));
    return {plan:tier, tier:tier, until:until};
  }

  // a small picture kept on the account record: an image data URL, capped (the settings page crops it to 192px)
  var PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]{1,80000}$/;
  function publicUser(fbUser, data) {
    data = data || {};
    var paid = effectivePlan(data);
    var notif = Object.assign(defaultNotif(), data.notifications || {});
    // Timezone (Flashscore model): expose an IANA id + an explicit auto/manual
    // flag. A stored IANA id with mode 'manual' is a real override; anything
    // else (empty, or a legacy fixed-offset label) resolves to 'automatic' so
    // device detection applies. We never rewrite the stored value here.
    var tzRaw = data.timezone;
    var tzMode = (data.timezoneMode === 'manual' || data.timezoneMode === 'auto') ? data.timezoneMode : null;
    var tzId = isValidIana(tzRaw) ? tzRaw : '';
    if (!tzMode) tzMode = tzId ? 'manual' : 'auto';   // infer flag for docs written before it existed
    if (tzMode === 'manual' && !tzId) tzMode = 'auto'; // manual with no valid id is meaningless
    return {
      uid: fbUser.uid,
      name: data.fullName || fbUser.displayName || '',
      email: data.email || fbUser.email || '',
      photoURL: PHOTO_RE.test(data.photo || '') ? data.photo : '',   // account settings picture (founder 2026-12-24)
      emailVerified: !!fbUser.emailVerified,
      plan: paid.plan,
      planSource: data.planSource || null,
      tier: paid.tier,               // 'free' | 'edge' (Sharp) | 'platinum' | 'pro' (Syndicate)
      accessUntil: paid.until,       // ms, or null
      billing: data.billing || null, // 'quarterly' | 'yearly'
      oddsFormat: data.oddsFormat || 'decimal',
      timezone: tzMode === 'manual' ? tzId : '',
      timezoneMode: tzMode,
      favouriteBookmakers: Array.isArray(data.favouriteBookmakers) ? data.favouriteBookmakers : [],
      favouriteMatches: cleanMatchKeys(data.favouriteMatches),
      watchPlayers: cleanMatchKeys(data.watchPlayers),   // profile v2 (founder 2026-11-09): watched player keys
      // Sharp drop alerts (founder 2026-11-14): the member's settings, link code and the bot's link state (written by the sync)
      sharpDrops: data.sharpDrops && typeof data.sharpDrops === 'object' ? data.sharpDrops : null,
      notifications: notif,
      createdAt: data.createdAt || null
    };
  }

  // Keep account controls current without restarting dashboard auth handlers on each edit.
  function acceptProfile(next) {
    var prev = _cachedUser;
    if (!prev || prev.uid !== next.uid || _auth.currentUser?.uid !== next.uid) return;
    _cachedUser = next;
    if (prev.timezone !== next.timezone || prev.timezoneMode !== next.timezoneMode) syncActiveTimezone();
    if (prev.oddsFormat !== next.oddsFormat) syncOddsFormat();
    if (next.accessUntil !== prev.accessUntil || next.planSource !== prev.planSource || next.billing !== prev.billing) {
      notifyAuth(next);
    } else if (typeof global.CustomEvent === 'function' && global.dispatchEvent) {
      global.dispatchEvent(new global.CustomEvent('stennisfy:profile'));
    }
  }

  var paidExpiry;
  function notifyAuth(u) {
    if (paidExpiry) clearTimeout(paidExpiry);
    if (u && u.accessUntil) {
      const check = function () {
        if (!_cachedUser || _cachedUser.uid !== u.uid) return;
        const left = u.accessUntil - Date.now();
        if (left > 0) paidExpiry = setTimeout(check, Math.min(left,86400000));
        else global.location.reload();
      };
      paidExpiry = setTimeout(check, Math.max(1, Math.min(u.accessUntil - Date.now(),86400000)));
    }
    for (var i = 0; i < _authCbs.length; i++) {
      try { _authCbs[i](u); } catch (e) {}
    }
  }

  function normEmail(email) { return String(email || '').trim().toLowerCase(); }

  // 6-digit email codes: stennisfy-auth Worker at auth.stennisfy.com (source outside this repo).
  var CODE_API = 'https://auth.stennisfy.com/';
  var CODE_ERRORS = {
    bad_email: 'Please enter a valid email address.',
    too_many_requests: 'Too many codes sent. Wait 10 minutes and try again.',
    wrong_code: 'That code isn’t right. Check the email and try again.',
    too_many_tries: 'Too many wrong tries. Request a new code.',
    expired: 'That code has expired. Request a new code.'
  };
  function codeApi(path, body) {
    return global.fetch(CODE_API + path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok) return d;
        var err = new Error(CODE_ERRORS[d.error] || 'Something went wrong. Please try again.');
        err.code = d.error || 'server_error';
        throw err;
      });
    }, function () { throw new Error('No connection. Check your internet and try again.'); });
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
  }

  /* Map Firebase auth error codes to the friendly messages the UI expects.
   * auth.html highlights fields by matching /password/i and /account/i, so the
   * chosen wording matters. */
  function mapAuthError(err) {
    var code = (err && err.code) || '';
    var msg;
    switch (code) {
      case 'auth/email-already-in-use': msg = 'An account with that email already exists.'; break;
      case 'auth/invalid-email': msg = 'Please enter a valid email address.'; break;
      case 'auth/weak-password': msg = 'Password must be at least 8 characters.'; break;
      case 'auth/user-not-found': msg = 'No account found for that email.'; break;
      case 'auth/wrong-password': msg = 'Incorrect password. Please try again.'; break;
      // Newer SDKs collapse wrong-password / no-user into invalid-credential
      // (email-enumeration protection) — surface a combined message that still
      // contains "password" so the field highlight fires.
      case 'auth/invalid-credential': msg = 'Incorrect email or password. Please try again.'; break;
      case 'auth/too-many-requests': msg = 'Too many attempts. Please wait a moment and try again.'; break;
      case 'auth/network-request-failed': msg = 'Network error. Check your connection and try again.'; break;
      case 'auth/requires-recent-login': msg = 'Please sign in again to change this, for security.'; break;
      default: msg = (err && err.message) ? err.message.replace(/^Firebase:\s*/, '') : 'Something went wrong. Please try again.';
    }
    var e = new Error(msg);
    e.code = code;
    return e;
  }

  /* ---------- Stennisfy API ---------- */
  let modelKeys = null;
  function loadModelKeys() {
    return _db.collection('syndicateModel').doc('keys').get({source:'server'}).then(function (snap) {
      return snap.get('recent') || [];
    }).catch(function () { return []; });
  }
  async function privateModel(file) {
    const pair = /^pair-prices\/([a-zA-Z0-9_-]{1,100})\.json$/.exec(file);
    if (!pair && file !== 'model-output.json' && file !== 'draw-matches.json') throw Error('Unknown model file');
    const filename = pair ? 'player_' + pair[1] : file === 'draw-matches.json' ? 'draw' : 'board';
    const user = _auth.currentUser;
    if ((window.sfBspTab && !window.sfBspTab('edge')) || !user || !_cachedUser || user.uid !== _cachedUser.uid ||
        (_cachedUser.accessUntil && _cachedUser.accessUntil <= Date.now())) throw Error('Sign in required');
    const url = './member-data/' + filename + '.bin';
    const cache = window.__sfEarly || {};
    const pending = cache[url]; delete cache[url];
    const data = await (pending || fetch(url,{cache:'no-cache'}));
    if (!data.ok) return data;
    const bytes = new Uint8Array(await data.arrayBuffer());
    const id = new TextDecoder().decode(bytes.subarray(0,32));
    if (bytes.length < 61 || !/^[0-9a-f]{32}$/.test(id)) throw Error('Invalid model file');
    if (!modelKeys) modelKeys = loadModelKeys();
    let key = (await modelKeys).find(k=>k.id === id);
    if (!key) {
      modelKeys = loadModelKeys();
      key = (await modelKeys).find(k=>k.id === id);
    }
    if (!key || (window.sfBspTab && !window.sfBspTab('edge')) || user !== _auth.currentUser || !_cachedUser || user.uid !== _cachedUser.uid ||
        (_cachedUser.accessUntil && _cachedUser.accessUntil <= Date.now())) throw Error('Model access unavailable');
    const raw = Uint8Array.from(atob(key.secret),c=>c.charCodeAt(0));
    const cryptoKey = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
    const packed = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(32,44),
      additionalData:new TextEncoder().encode(id+'/'+filename)},cryptoKey,bytes.subarray(44));
    return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')),
      {headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'}});
  }

  var Stennisfy = {
    modelData: privateModel,
    async decisions(request) {
      const user = _auth && _auth.currentUser;
      if (!user || !publishedAccess?.service) return null;
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(),5000);
      try {
        const token = await user.getIdToken();
        const response = await fetch(publishedAccess.service, {method:'POST',signal:controller.signal,
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(request)});
        if (!response.ok || user !== _auth.currentUser) return null;
        const data = await response.json();
        return data?.v === 1 ? data : null;
      } finally { clearTimeout(timer); }
    },
    /* --- lifecycle --- */

    // ready() -> Promise resolved once the SDK has initialised.
    ready: function () { return ensureInit(); },

    // whenAuthReady() -> Promise<publicUser|null> resolved after the first
    // auth-state resolution (session restore complete).
    whenAuthReady: function () { return ensureInit().then(function () { return _firstAuth; }); },

    // onAuthChange(cb) -> unsubscribe fn. cb(publicUser|null) is called on every
    // auth-state change, and immediately with the current value if already known.
    onAuthChange: function (cb) {
      if (typeof cb !== 'function') return function () {};
      _authCbs.push(cb);
      if (_authResolved) { try { cb(_cachedUser); } catch (e) {} }
      ensureInit();
      return function () {
        var i = _authCbs.indexOf(cb);
        if (i >= 0) _authCbs.splice(i, 1);
      };
    },

    /* --- auth --- */

    // signUp({name,email,password,plan}) -> Promise<publicUser>
    signUp: function (opts) {
      opts = opts || {};
      var name = String(opts.name || '').trim();
      var email = normEmail(opts.email);
      var password = String(opts.password || '');

      if (!name) return Promise.reject(new Error('Please enter your full name.'));
      if (!isValidEmail(email)) return Promise.reject(new Error('Please enter a valid email address.'));
      if (password.length < 8) return Promise.reject(new Error('Password must be at least 8 characters.'));

      var firebase = global.firebase;
      return ensureInit().then(function () {
        return _auth.createUserWithEmailAndPassword(email, password);
      }).then(function (cred) {
        var user = cred.user;
        // plan defaults to 'free' by spec — the auth.html plan picker is a
        // marketing intent signal only (no billing is wired yet).
        var profile = {
          fullName: name,
          email: email,
          plan: 'free',
          oddsFormat: 'decimal',
          favouriteBookmakers: [],
          timezone: '',            // empty = automatic; device detection resolves it
          timezoneMode: 'auto',
          notifications: defaultNotif(),
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        return user.updateProfile({ displayName: name })
          .catch(function () {})
          // Fire Firebase's built-in verification email immediately after the
          // account is created. Best-effort: a send failure (e.g. rate limit)
          // must not block account creation — the holding screen offers a
          // "Resend" button as the recovery path.
          .then(function () { return user.sendEmailVerification().catch(function () {}); })
          .then(function () { return _db.collection('users').doc(user.uid).set(profile); })
          .then(function () {
            _cachedUser = publicUser(user, profile);
            if (typeof global.teTrack === 'function') global.teTrack('sign_up', { method: 'password' });
            return _cachedUser;
          });
      }).catch(function (err) { throw mapAuthError(err); });
    },

    // signIn(email, password) -> Promise<publicUser>
    signIn: function (email, password) {
      var e = normEmail(email);
      if (!isValidEmail(e)) return Promise.reject(new Error('Please enter a valid email address.'));
      return ensureInit().then(function () {
        return _auth.signInWithEmailAndPassword(e, String(password || ''));
      }).then(function (cred) {
        return loadProfile(cred.user);
      }).then(function (u) {
        _cachedUser = u;
        if (typeof global.teTrack === 'function') global.teTrack('login', { method: 'password' });
        return u;
      }).catch(function (err) { throw mapAuthError(err); });
    },

    // sendCode(email) -> Promise. Emails a 6-digit sign-in code from noreply@stennisfy.com.
    sendCode: function (email) {
      var e = normEmail(email);
      if (!isValidEmail(e)) return Promise.reject(new Error('Please enter a valid email address.'));
      return codeApi('send', { email: e });
    },

    // signInWithCode(email, code) -> Promise<publicUser>. Same email = same account as a
    // password sign-up; a first-time email gets a new account with a 'free' profile.
    signInWithCode: function (email, code) {
      var e = normEmail(email);
      var isNew = false;
      return codeApi('verify', { email: e, code: String(code || '') }).then(function (res) {
        return ensureInit().then(function () { return _auth.signInWithCustomToken(res.token); });
      }).then(function (cred) {
        isNew = !!(cred.additionalUserInfo && cred.additionalUserInfo.isNewUser);
        var ref = _db.collection('users').doc(cred.user.uid);
        return ref.get().then(function (snap) {
          if (snap.exists) return cred.user;
          return ref.set({
            fullName: '', email: e, plan: 'free', oddsFormat: 'decimal', favouriteBookmakers: [],
            timezone: '', timezoneMode: 'auto', notifications: defaultNotif(),
            createdAt: global.firebase.firestore.FieldValue.serverTimestamp()
          }).then(function () { return cred.user; });
        });
      }).then(function (user) {
        return loadProfile(user);
      }).then(function (u) {
        _cachedUser = u;
        if (typeof global.teTrack === 'function') global.teTrack(isNew ? 'sign_up' : 'login', { method: 'email_code' });
        return u;
      });
    },

    // signOut() -> Promise (resolves once the session is cleared).
    signOut: function () {
      return ensureInit().then(function () { return _auth.signOut(); }).then(function () {
        _cachedUser = null;
      }).catch(function () { _cachedUser = null; });
    },

    // currentUser() -> publicUser | null (synchronous; may be null before the
    // first auth-state resolution — use whenAuthReady()/onAuthChange() to await).
    currentUser: function () { return _cachedUser; },

    membershipChange: async function(body,expectedUid) {
      const user=_auth.currentUser;
      if(!user || !_cachedUser || _cachedUser.uid!==user.uid || expectedUid&&expectedUid!==user.uid)throw Error('Sign in again to continue.');
      if(!user.emailVerified)throw Error('Verify your email before changing plans.');
      const token=await user.getIdToken();
      if (_auth.currentUser!==user)throw Error('Account changed.');
      const res=await fetch('https://us-central1-tennis-edge-75cd9.cloudfunctions.net/changeMembership',{
        method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        cache:'no-store',redirect:'error',body:JSON.stringify(body)
      });
      const reply=await res.json();
      if(!res.ok)throw Object.assign(Error(reply.error||'Cannot confirm your plan right now.'),{status:res.status});
      if (_auth.currentUser!==user)throw Error('Account changed.');
      return reply;
    },

    // authResolved() -> bool: has the first auth-state settled yet?
    authResolved: function () { return _authResolved; },

    // requireAuth(redirectTo) -> Promise<publicUser|null>. Redirects to the
    // login page if there is no session once auth state has resolved.
    requireAuth: function (redirectTo) {
      return Stennisfy.whenAuthReady().then(function (u) {
        if (!u) { global.location.replace(redirectTo || 'auth.html'); return null; }
        return u;
      }).catch(function () {
        global.location.replace(redirectTo || 'auth.html');
        return null;
      });
    },

    // requireVerified(loginTo, verifyTo) -> Promise<publicUser|null>. Like
    // requireAuth, but ALSO bounces a signed-in-but-unverified user to the
    // email holding screen. Used to gate the dashboard so a verification link
    // must be clicked before the board is reachable.
    requireVerified: function (loginTo, verifyTo) {
      return Stennisfy.whenAuthReady().then(function (u) {
        if (!u) { global.location.replace(loginTo || 'auth.html'); return null; }
        if (!u.emailVerified) {
          // A scoped BSP sign-in does not verify a mailbox or authorize billing changes.
          var member = _auth && _auth.currentUser;
          if (member && member.uid === u.uid && u.planSource === 'bsp' && u.tier === 'platinum' && u.accessUntil > Date.now()) {
            return member.getIdTokenResult().then(function (result) {
              if (_auth.currentUser === member && result.signInProvider === 'custom' &&
                  result.claims.bspMobileUntil > Date.now()) return u;
              global.location.replace(verifyTo || 'verify.html'); return null;
            });
          }
          global.location.replace(verifyTo || 'verify.html'); return null;
        }
        return u;
      }).catch(function () {
        global.location.replace(loginTo || 'auth.html');
        return null;
      });
    },

    // sendVerificationEmail() -> Promise. Re-sends Firebase's built-in
    // verification email to the currently signed-in user (the "Resend" button).
    sendVerificationEmail: function () {
      return ensureInit().then(function () {
        var user = _auth.currentUser;
        if (!user) throw new Error('You are not signed in.');
        if (user.emailVerified) return true;
        return user.sendEmailVerification().then(function () { return true; });
      }).catch(function (err) { throw mapAuthError(err); });
    },

    // reloadUser() -> Promise<publicUser|null>. Reloads the Firebase user from
    // the server so a freshly-clicked verification link is reflected in
    // emailVerified, refreshes the cached public user, and notifies subscribers.
    reloadUser: function () {
      return ensureInit().then(function () {
        var user = _auth.currentUser;
        if (!user) { _cachedUser = null; notifyAuth(null); return null; }
        return user.reload().then(function () {
          return loadProfile(_auth.currentUser);
        }).then(function (u) {
          _cachedUser = u;
          notifyAuth(u);
          return u;
        });
      });
    },

    // updateProfile(patch) -> Promise<publicUser>
    // patch may include name, email, timezone, oddsFormat,
    // favouriteBookmakers, favouriteMatches, notifications.
    updateProfile: function (patch) {
      patch = patch || {};
      return ensureInit().then(function () {
        var user = _auth.currentUser;
        if (!user) throw new Error('You are not signed in.');

        var updates = {};
        var chain = Promise.resolve();

        if (typeof patch.name === 'string' && patch.name.trim()) {
          updates.fullName = patch.name.trim();
          chain = chain.then(function () { return user.updateProfile({ displayName: updates.fullName }).catch(function () {}); });
        }
        if (typeof patch.email === 'string' && isValidEmail(patch.email)) {
          var newEmail = normEmail(patch.email);
          if (newEmail !== normEmail(user.email)) {
            updates.email = newEmail;
            chain = chain.then(function () { return user.updateEmail(newEmail); });
          }
        }
        if (patch.photo === '' || (typeof patch.photo === 'string' && PHOTO_RE.test(patch.photo))) updates.photo = patch.photo;
        // `plan` is never written from the browser (firestore.rules, Picks Task 2): only the Whop webhook sets it.
        // Timezone: store IANA ids only (never offsets). '' clears to automatic.
        if (typeof patch.timezone === 'string') {
          if (patch.timezone === '') updates.timezone = '';
          else if (isValidIana(patch.timezone)) updates.timezone = patch.timezone;
        }
        if (patch.timezoneMode === 'auto' || patch.timezoneMode === 'manual') updates.timezoneMode = patch.timezoneMode;
        if (patch.oddsFormat === 'decimal' || patch.oddsFormat === 'fractional' || patch.oddsFormat === 'american') {
          updates.oddsFormat = patch.oddsFormat;
        }
        if (Array.isArray(patch.favouriteBookmakers)) updates.favouriteBookmakers = patch.favouriteBookmakers;
        // TEN-403: the Today's Matches favourites (match keys), deduped, strings only, capped.
        if (Array.isArray(patch.favouriteMatches)) updates.favouriteMatches = cleanMatchKeys(patch.favouriteMatches);
        // Profile v2 (founder 2026-11-09): the profile header's watchlist (api-tennis player keys), same cleaning.
        if (Array.isArray(patch.watchPlayers)) updates.watchPlayers = cleanMatchKeys(patch.watchPlayers);
        // Sharp drop alerts (founder 2026-11-14): settings cleaned by the one core (sharp-drops-core.js), a link code of the
        // core's shape, an IANA zone. The bot's own link state (sharpDrops.telegram) is written only by the server sync.
        if (patch.sharpDrops && typeof patch.sharpDrops === 'object' && global.SharpDropsCore) {
          var input = patch.sharpDrops, core = global.SharpDropsCore;
          var sd = { v: 1, updatedAt: global.firebase.firestore.FieldValue.serverTimestamp() };
          if (input.settings) sd.settings = core.normalize(input.settings);
          // Firestore merge preserves sibling fields, including the bot's own status.
          function changed(key, normalize) {
            if (!input[key]) return;
            var clean = normalize(input[key]), fields = {};
            Object.keys(clean).forEach(function(k) {
              if (Object.prototype.hasOwnProperty.call(input[key], k)) fields[k] = clean[k];
            });
            if (Object.keys(fields).length) sd[key] = fields;
          }
          changed('dropAlerts', core.normalizeDropAlerts);
          changed('mtoAlerts', core.normalizeMtoAlerts);
          if (typeof input.linkCode === 'string' && /^SFY-[A-HJ-NP-Z2-9]{6}$/.test(input.linkCode)) sd.linkCode = input.linkCode;
          if (isValidIana(input.tz)) sd.tz = input.tz;
          updates.sharpDrops = sd;
        }
        if (patch.notifications && typeof patch.notifications === 'object') {
          var merged = {};
          NOTIF_KEYS.forEach(function (k) {
            if (typeof patch.notifications[k] === 'boolean') merged[k] = patch.notifications[k];
          });
          if (Object.keys(merged).length) updates.notifications = merged;
        }

        return chain.then(function () {
          if (Object.keys(updates).length === 0) return _cachedUser;
          var ref = _db.collection('users').doc(user.uid);
          var write = updates.sharpDrops && patch.sharpDrops.ensureCode
            ? _db.runTransaction(function(tx) {
                return tx.get(ref).then(function(snapshot) {
                  var existing = snapshot.data()?.sharpDrops || {};
                  if (existing.blocked) throw new Error('Alerts are disabled.');
                  var alerts = Object.assign({}, updates.sharpDrops);
                  if (!/^SFY-[A-HJ-NP-Z2-9]{6}$/.test(existing.linkCode || '')) alerts.linkCode = global.SharpDropsCore.newCode();
                  tx.set(ref, Object.assign({}, updates, {sharpDrops:alerts}), {merge:true});
                });
              })
            : ref.set(updates, {merge:true});
          return write.then(function () {
            return loadProfile(user);
          }).then(function (u) { acceptProfile(u); return u; });
        });
      }).catch(function (err) { throw mapAuthError(err); });
    },

    // changePassword(currentPassword, newPassword) -> Promise<true>
    changePassword: function (currentPassword, newPassword) {
      if (String(newPassword || '').length < 8) {
        return Promise.reject(new Error('New password must be at least 8 characters.'));
      }
      var firebase = global.firebase;
      return ensureInit().then(function () {
        var user = _auth.currentUser;
        if (!user) throw new Error('You are not signed in.');
        var cred = firebase.auth.EmailAuthProvider.credential(user.email, String(currentPassword || ''));
        return user.reauthenticateWithCredential(cred).then(function () {
          return user.updatePassword(String(newPassword));
        }).then(function () { return true; });
      }).catch(function (err) {
        if (err && (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential')) {
          var e = new Error('Current password is incorrect.'); e.code = err.code; throw e;
        }
        throw mapAuthError(err);
      });
    },

    // sendPasswordReset(email) -> Promise<true>
    // Fires Firebase's built-in password-reset email — no custom backend.
    // Resolves even for an unknown address (email-enumeration protection),
    // which is why the UI always shows the same "reset link sent" confirmation.
    sendPasswordReset: function (email) {
      var e = normEmail(email);
      if (!isValidEmail(e)) return Promise.reject(new Error('Please enter a valid email address.'));
      return ensureInit().then(function () {
        return _auth.sendPasswordResetEmail(e);
      }).then(function () { return true; }).catch(function (err) {
        throw mapAuthError(err);
      });
    },

    /* --- preferences (convenience wrappers) --- */
    getPreferences: function () {
      var u = _cachedUser;
      if (!u) return { oddsFormat: 'decimal', timezone: '', timezoneMode: 'auto', notifications: defaultNotif() };
      return { oddsFormat: u.oddsFormat, timezone: u.timezone, timezoneMode: u.timezoneMode, notifications: u.notifications };
    },
    oddsFormat: function () { return activeOddsFormat(); },
    // oddsText(price, decimalText) -> what a member reads. Decimal: decimalText unchanged (each surface keeps its
    // own rounding). Fractional / American: converted. Display only; never parse the result back into a number.
    // exact: never round to a bookmaker price (a band edge must mean exactly its decimal: 1.36 -> 9/25, not 4/11).
    oddsText: function (price, decimalText, exact) {
      var d = Number(price);
      if (_paintedOdds === 'decimal' || !isFinite(d) || d <= 1) return decimalText;
      return Stennisfy.formatOdds(d, _paintedOdds, exact);
    },
    setOddsFormat: function (fmt) { return Stennisfy.updateProfile({ oddsFormat: fmt }); },
    // Manual override: pin the member to an IANA zone; detection stops applying.
    setTimezone: function (tz) {
      return Stennisfy.updateProfile({ timezone: tz, timezoneMode: 'manual' }).then(function (u) {
        syncActiveTimezone(); return u;
      });
    },
    // Return to automatic: clear the override so device detection wins again.
    clearTimezone: function () {
      return Stennisfy.updateProfile({ timezone: '', timezoneMode: 'auto' }).then(function (u) {
        syncActiveTimezone(); return u;
      });
    },
    // Timezone helpers shared with the settings UI and any render site.
    detectTimezone: function () { return detectDeviceTz(); },
    resolveTimezone: function () { return resolveTz(); },      // { zone, mode }
    activeTimezone: function () { return resolveTz().zone; },  // just the IANA id
    tzOffsetLabel: function (zone) { return tzOffsetLabel(zone); },
    isValidTimezone: function (zone) { return isValidIana(zone); },
    setNotifications: function (notifications) { return Stennisfy.updateProfile({ notifications: notifications }); },

    /* --- odds formatting --- */
    formatOdds: function (decimalPrice, format, exact) {
      var d = Number(decimalPrice);
      if (!isFinite(d) || d <= 1) {
        return isFinite(d) ? d.toFixed(2) : String(decimalPrice);
      }
      var fmt = format || activeOddsFormat();
      if (fmt === 'fractional') return decimalToFraction(d, exact);
      if (fmt === 'american') return decimalToAmerican(d);
      return d.toFixed(2);
    }
  };

  /* ---------- odds conversion internals ---------- */
  function decimalToAmerican(d) {
    var b = (d < 1.10 ? Math.round(d * 1000) / 1000 : Math.round(d * 100) / 100) - 1;   // the price as printed
    if (b >= 1) return '+' + Math.round(b * 100);
    return '\u2212' + Math.round(100 / b); // true minus, as the design shows (−143)
  }
  // The standard prices bookmakers print in fractional.
  var FRACTION_LADDER = ['1/100','1/50','1/33','1/25','1/20','1/16','1/14','1/12','1/10','1/9','1/8','2/15','1/7','2/13','1/6',
    '2/11','1/5','2/9','1/4','2/7','3/10','1/3','4/11','2/5','4/9','1/2','8/15','4/7','8/13','4/6','7/10','8/11','4/5',
    '5/6','10/11','1/1','21/20','11/10','6/5','5/4','11/8','6/4','13/8','7/4','15/8','2/1','9/4','5/2','11/4','3/1',
    '10/3','7/2','4/1','9/2','5/1','11/2','6/1','13/2','7/1','15/2','8/1','17/2','9/1','10/1','11/1','12/1','14/1',
    '16/1','18/1','20/1','25/1','33/1','40/1','50/1','66/1','80/1','100/1','150/1','200/1','250/1','500/1'];
  // Converts the price as printed (2 dp; 3 below 1.10). A standard bookmaker price when one matches within half a
  // cent (2.37 -> 11/8, 1.44 -> 4/9); else the exact fraction on the usual denominators (1.35 -> 7/20, 1.21 -> 21/100).
  var FRACTION_DENS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 25, 40, 50, 100, 200, 1000];
  function decimalToFraction(d, exact) {
    var x = (d < 1.10 ? Math.round(d * 1000) / 1000 : Math.round(d * 100) / 100) - 1;
    var hit = null, hitErr = Infinity, tol = Math.min(0.0051, x * 0.1);
    for (var i = 0; i < FRACTION_LADDER.length; i++) {
      var q = FRACTION_LADDER[i].split('/'), err = Math.abs(x - q[0] / q[1]);
      if (err < hitErr) { hitErr = err; hit = FRACTION_LADDER[i]; }
    }
    if (hitErr <= (exact ? 1e-9 : tol)) return hit === '1/1' ? 'Evs' : hit;
    for (var j = 0; j < FRACTION_DENS.length; j++) {
      var den = FRACTION_DENS[j], num = Math.round(x * den);
      if (num > 0 && Math.abs(x - num / den) < 1e-9) { var g = gcd(num, den); return (num / g) + '/' + (den / g); }
    }
    var best = approximateFraction(x, 100);
    return best.num + '/' + best.den;
  }
  function approximateFraction(x, maxDen) {
    if (x <= 0) return { num: 0, den: 1 };
    var bestNum = 1, bestDen = 1, bestErr = Infinity;
    for (var den = 1; den <= maxDen; den++) {
      var num = Math.round(x * den);
      if (num <= 0) continue;
      var err = Math.abs(x - num / den);
      if (err < bestErr - 1e-9) { bestErr = err; bestNum = num; bestDen = den; }
    }
    var g = gcd(bestNum, bestDen);
    return { num: bestNum / g, den: bestDen / g };
  }
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = b; b = a % b; a = t; } return a || 1; }

  /* ---------- expose ---------- */
  Stennisfy.isValidEmail = isValidEmail;
  Stennisfy.NOTIF_KEYS = NOTIF_KEYS;
  global.Stennisfy = Stennisfy;

  // Detect on every page load (Flashscore model): write the device zone into the
  // canonical key immediately, before Firebase resolves. A per-device manual
  // override in localStorage takes precedence; a signed-in override is applied a
  // moment later when onAuthStateChanged fires (see the `done` closure).
  syncActiveTimezone();

  // Kick off SDK init eagerly so the session restores as early as possible.
  ensureInit().catch(function () {});
})(typeof window !== 'undefined' ? window : this);
