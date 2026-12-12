/* bettracker-page.js — the Bet Tracker page, T1 (design_handoff_bet_tracker, LOCKED 2026-10-28): bankrolls strip,
 * header + Certified badge, Log a bet, the View segment, and the ledger (All / Pending / Won / Lost, month chips,
 * WON / LOST / VOID → undo → Lock). The hero, Calendar, Insights and Staking are later tasks: the View segment renders,
 * Insights and Staking show their card frame with a single dash.
 *
 * Nothing here computes a figure: every number comes from bettracker-math.js (window.BetTrackerMath), every read and
 * write goes through bettracker-store.js (window.BetTrackerStore) — this file never touches storage. Markup = the
 * reference template; values = bettracker-page.css. A new member sees one bankroll ("Bankroll 1") and no demo bets.
 *
 * Owner's unlock 2026-12-05 ("Numbers first"): header + bankroll chips on the page, Log a bet right under them, the card =
 * profit · seven tiles · curve, the view tabs above what they switch, a first-bet message for an empty bankroll, and
 * "Show more" in the ledger. Where this differs from the handoff HTML, this file wins.
 */
(function () {
  'use strict';
  var M = window.BetTrackerMath, store = window.BetTrackerStore;
  if (!M || !store) return;
  // Dev only: `?seed=20261027` runs the page on the locked prototype's demo ledger (bettracker-seed.js) in a memory store,
  // today pinned to the prototype's 27 Oct 2026 — for side-by-side screenshots. Nothing is persisted; no nav entry.
  var SEED = (function () { var m = /[?&]seed=(\d+)/.exec(location.search || ''); return m ? +m[1] : null; })(), seedReady = false;
  function seedStore(done) {
    if (seedReady) return done();
    var s = document.createElement('script'); s.src = 'bettracker-seed.js';
    s.onload = function () {
      var mem = function () { var m = {}; return { getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } }; };
      var local = mem(), T = window.BetTrackerSeed.TODAY;
      local.setItem(window.BetTrackerStore.KEY, JSON.stringify(window.BetTrackerSeed.doc(SEED, window.BetTrackerStore.V)));
      store = window.BetTrackerStore.create({ local: local, session: mem(), now: function () { return new Date(T[0], T[1], T[2], 12); } });
      seedReady = true; done();
    };
    document.head.appendChild(s);
  }
  var DASH = M.DASH;
  var FULL = { Close: 'Closing price: the last price before the match started', CLV: 'Closing line value: your price ÷ the closing price − 1', 'P/L': 'Profit / loss, in % of bankroll',
    'Odds \u2192 Close': 'Your odds, then the closing price (the last price before the match started). The % is CLV: your price \u00f7 the closing price \u2212 1',
    ROI: 'Return on investment: profit ÷ total staked', 'W–L': 'Won – lost', Record: 'Won – lost', 'Avg CLV': 'Average closing line value: your price ÷ the closing price − 1' };
  function tip(h) { return FULL[h] ? ' title="' + FULL[h] + '"' : ''; }
  // The calendar's day / week figures come from the math as € on a 10,000 € bankroll (pinned by the parity test); the page prints
  // them as % of bankroll like everything else (founder 2026-12-05): € / 100 = %.
  function pc(s) { var n = parseFloat(String(s).replace(M.MINUS, '-').replace(/,/g, '')); return isFinite(n) ? M.sgn(n / 100) : s; }
  function qm(t) { return t ? '<span class="bt-q" title="' + esc(t) + '">?</span>' : ''; }   // the app's "?" help mark
  var CHIP = { won: 'WON', lost: 'LOST', void: 'VOID' };
  var SEAL_SVG = '<svg viewBox="0 0 24 24" width="7" height="7" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"></path></svg>';
  var FORM0 = { legs: [{ text: '', odds: '' }], tour: '', market: 'Match winner', marketOther: '', level: '500', surface: 'Indoor hard', book: 'Pinnacle', bookOther: '', stake: '', timing: 'pre', type: 'Single' };

  var NOF = function () { return { level: [], odds: [], surface: [], market: [] }; };
  var S = { pick: null, editId: null, bank: null, view: 'results', lf: 'all', month: null, logOpen: false, form: JSON.parse(JSON.stringify(FORM0)), banks: [], raw: [],
    rows: M.LEDGER_ROWS, period: 'season', range: null, filters: NOF(), menu: null, calOpen: undefined, openMonth: null, dim: 'market', vsPlan: null };
  function curBank() { return S.banks.find(function (b) { return b.id === S.bank; }) || S.banks[0]; }
  function appliedPlan() { var b = curBank(); return b && b.plan && M.plan(b.plan) ? b.plan : null; }
  // The Bet-Analytix import (T1b): admin only — the control is not in the design (reported); the console path is
  // TrackerPage.importText(csvText). The file is read in this browser and goes nowhere else.
  function isAdmin() { return typeof window.isStennisfyAdmin === 'function' && !!window.isStennisfyAdmin(); }
  var active = false, wired = false;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function root() { return document.getElementById('trackerRoot'); }
  function todayDate() { if (SEED) { var T = window.BetTrackerSeed.TODAY; return new Date(T[0], T[1], T[2]); } var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function dayKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  // a stored record ('YYYY-MM-DD') → the math's bet (a local-midnight Date)
  function asBet(r) { var b = Object.assign({}, r); b.date = M.parseDay(r.date); return b; }

  function load() {
    S.banks = store.listBanks();
    var live = S.banks.filter(function (b) { return !b.archived; });
    if (!S.bank || !S.banks.some(function (b) { return b.id === S.bank; })) S.bank = (live[0] || S.banks[0]).id;
    S.raw = store.listBets(null);
  }
  function betsOf(bankId) { return S.raw.filter(function (r) { return r.bank === bankId; }).map(asBet); }

  // ── markup (v26 template, Bet Tracker Page.dc.html lines 19–489) ─────────────────────────────────────────────────
  function bankrolls() {
    var live = S.banks.filter(function (b) { return !b.archived; }), arch = S.banks.filter(function (b) { return b.archived; });
    var cards = live.map(function (bk) {
      var c = M.bankCard(betsOf(bk.id)), on = bk.id === S.bank;
      return '<div class="bt-bank' + (on ? ' is-on' : '') + '" data-act="bank" data-id="' + esc(bk.id) + '" title="' + esc(c.meta) + ' · profit in % of bankroll, over the bankroll\'s whole life">'
        + '<span class="bt-bank-name">' + esc(bk.name) + '</span><span class="bt-tile-fig bt-' + c.profitKind + '">' + esc(c.profit) + '</span>'
        + (on ? '<span class="bt-archive" data-act="archive" data-id="' + esc(bk.id) + '" title="Archive this bankroll — its bets stay, it leaves the strip">Archive</span>' : '') + '</div>';
    }).join('');
    var archived = arch.length ? '<div class="bt-archived"><span class="bt-caps">Archived</span>' + arch.map(function (bk) {
      return '<span class="bt-arch">' + esc(bk.name) + '<span class="bt-arch-meta">' + esc(M.bankCard(betsOf(bk.id)).archivedMeta) + '</span>'
        + '<span class="bt-restore" data-act="restore" data-id="' + esc(bk.id) + '">Restore</span>'
        + '<span class="bt-delete" data-act="delete" data-id="' + esc(bk.id) + '" title="Delete for good — only possible once archived">Delete</span></span>';
    }).join('') + '</div>' : '';
    return '<div class="bt-banks"><div class="bt-strip">' + cards + '<div class="bt-addbank" data-act="addbank"><span class="bt-addbank-plus">+</span><span class="bt-addbank-lbl">Add bankroll</span></div></div></div>' + archived;
  }
  function seal(row) { return '<span class="bt-seal' + (row ? ' is-row' : '') + '"' + (row ? ' title="Locked result · certified, cannot be edited"' : '') + '>' + SEAL_SVG + '</span>'; }
  // Owner 2026-12-05: the header sits on the page (as Picks); the selected bankroll chip under it names the bankroll.
  function header(all) {
    return '<div class="bt-head"><div class="bt-head-l"><div class="bt-title"><span class="bt-h1">Bet Tracker</span><span class="bt-cert" title="Every locked result is frozen — it cannot be edited or deleted. The blue seal on a ledger row marks a locked result.">'
      + seal(false) + esc(M.certText(all)) + '</span></div></div>'
      + (isAdmin() ? '<span class="bt-adminedit' + (S.edit ? ' on' : '') + '" data-act="adminedit" title="Admin \u00b7 edit mode: unlock or delete any bet in the list">\u22ee</span>'
        + '<span class="bt-import" data-act="import" title="Admin · import a Bet-Analytix CSV export into its own bankroll">Import CSV</span>'
        + '<input type="file" accept=".csv,text/csv" class="bt-importfile" id="btImportFile" hidden>' : '')
      + '<span class="bt-logbtn" data-act="logtoggle">' + (S.logOpen ? 'Close' : '+ Log a bet') + '</span></div>';
  }
  function seg(key, pairs) {
    return '<div class="bt-segtrack">' + pairs.map(function (p) {
      return '<span class="bt-segitem' + (S.form[key] === p[0] ? ' on' : '') + '" data-act="seg" data-k="' + key + '" data-v="' + esc(p[0]) + '">' + esc(p[1]) + '</span>';
    }).join('') + '</div>';
  }
  // The form's four lists in the app's own menu style (founder 2026-12-05), not the browser's select. The hidden input keeps
  // the field readable as [data-f="…"].value.
  function pick(name, list, sel, keys) {
    keys = keys || list; var i = keys.indexOf(sel), open = S.pick === name;
    return '<span class="bt-pick"><span class="bt-in bt-pick-btn' + (open ? ' on' : '') + '" data-act="pick" data-k="' + name + '"><span class="bt-pick-l">' + esc(i >= 0 ? list[i] : sel) + '</span><span class="bt-caret">\u25bc</span></span>'
      + '<input type="hidden" data-f="' + name + '" value="' + esc(sel) + '">'
      + (open ? '<span class="bt-menu bt-pickmenu">' + list.map(function (label, j) { return '<span class="bt-mrow' + (keys[j] === sel ? ' on' : '') + '" data-act="pickset" data-k="' + name + '" data-v="' + esc(keys[j]) + '">' + esc(label) + '<span class="bt-tick">' + (keys[j] === sel ? '\u2713' : '') + '</span></span>'; }).join('') + '</span>' : '') + '</span>';
  }
  function options(list, sel, keys) {
    return list.map(function (label, i) { var v = keys ? keys[i] : label; return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(label) + '</option>'; }).join('');
  }
  function field(label, inner) { return '<label class="bt-field"><span class="bt-caps10">' + esc(label) + '</span>' + inner + '</label>'; }
  function field(label, inner, extra) { return '<label class="bt-field' + (extra || '') + '"><span class="bt-caps10">' + esc(label) + '</span>' + inner + '</label>'; }
  function ticketHtml() {
    var T = M.ticket(S.form), c = M.formCheck(S.form);
    var kv = function (k, v, id) { return '<div class="bt-tk-row"><span class="bt-tk-k">' + k + '</span><span class="bt-tk-v"' + (id ? ' id="' + id + '"' : '') + '>' + (k === 'Book' ? (typeof bookLogoHtml === 'function' ? bookLogoHtml(v) : '') : '') + esc(v) + '</span></div>'; };
    return '<span class="bt-tk-top"><span class="bt-caps10">Ticket</span>' + (S.editId != null ? '' : '<span class="bt-tk-pend">PENDING</span>') + '</span>'
      + '<div class="bt-tk-sel">' + (T.hasSel && avs(T.sel) ? '<span class="bt-avs">' + avs(T.sel) + '</span>' : '') + '<span class="bt-tk-name' + (T.hasSel ? '' : ' is-ph') + '">' + esc(T.sel) + '</span><span class="bt-tk-ctx">' + esc(T.ctx) + '</span></div>'
      + '<div class="bt-tk-kv">' + kv('Type', T.type) + kv('Market', T.market) + kv('Book', T.book) + kv('Odds', T.odds) + kv('Stake', T.stake) + '</div>'
      + '<div class="bt-tk-wl"><div class="bt-tk-tile"><span class="bt-caps10">Wins</span><span class="bt-tk-fig bt-' + T.winKind + '">' + esc(T.win) + '</span></div>'
      + '<div class="bt-tk-tile"><span class="bt-caps10">Loses</span><span class="bt-tk-fig bt-' + T.loseKind + '">' + esc(T.lose) + '</span></div></div>'
      + '<div class="bt-tk-foot"><span class="bt-post' + (c.valid ? ' is-ok' : '') + '" id="btPost" data-act="post">' + (S.editId != null ? 'Save changes' : 'Post bet') + '</span><span class="bt-tk-note">' + (S.editId != null ? 'Keeps its result and lock' : 'Posts as pending · settle in the ledger, then lock') + '</span></div>';
  }
  function logPanel(cur) {
    var f = S.form, c = M.formCheck(f);
    var legs = f.legs.map(function (lg, i) {
      return '<div class="bt-leg">' + field(f.type === 'Single' ? 'Bet' : 'Leg ' + (i + 1), '<input class="bt-in" data-f="legtext" data-i="' + i + '" value="' + esc(lg.text) + '" placeholder="A. de Minaur to win" autocomplete="off"><span class="bt-menu bt-tourmenu" id="btLegMenu' + i + '" hidden></span>', ' is-tour')
        + field('Odds', '<input class="bt-in bt-in-odds" data-f="legodds" data-i="' + i + '" value="' + esc(lg.odds) + '" placeholder="2.10">')
        + '<span class="bt-legx-slot">' + (f.type === 'Parlay' && f.legs.length > 2 ? '<span class="bt-legx" data-act="rmleg" data-i="' + i + '" title="Remove this leg">×</span>' : '') + '</span></div>';
    }).join('');
    var other = (f.market === 'Other' || f.book === 'Other') ? '<div class="bt-row2">'
      + (f.market === 'Other' ? field('Market · your own', '<input class="bt-in" data-f="marketOther" value="' + esc(f.marketOther) + '" placeholder="e.g. Most aces">') : '')
      + (f.book === 'Other' ? field('Bookmaker · your own', '<input class="bt-in" data-f="bookOther" value="' + esc(f.bookOther) + '" placeholder="your local book">') : '') + '</div>' : '';
    return '<div class="bt-card bt-log"><div class="bt-log-l"><div class="bt-log-head"><span class="bt-log-title"><span class="bt-log-h">' + (S.editId != null ? 'Edit bet' : 'Log a bet') + '</span><span class="bt-log-bank">' + esc(cur.name) + '</span></span>'
      + '<span class="bt-log-x" data-act="logtoggle">✕</span></div>'
      + '<div class="bt-log-sec"><span class="bt-caps10">Selection</span><div class="bt-log-segs">' + seg('type', [['Single', 'Single'], ['Combination', 'Combination'], ['Parlay', 'Parlay']])
      + seg('timing', [['pre', 'Pre-match'], ['live', 'Live · in play']]) + '</div>' + legs
      + '<div class="bt-legfoot">' + (f.type === 'Parlay' ? '<span class="bt-addleg" data-act="addleg">+ Add a leg</span>' : '') + '<span class="bt-legsnote" id="btLegsNote">' + esc(M.legsNote(f)) + '</span></div></div>'
      + '<div class="bt-log-sec is-rule"><div class="bt-row1">' + field('Tournament', '<input class="bt-in" data-f="tour" value="' + esc(f.tour) + '" placeholder="Vienna" autocomplete="off"><span class="bt-menu bt-tourmenu" id="btTourMenu" hidden></span>', ' is-tour')
      + field('Level', pick('level', M.LEVEL_KEYS.map(function (k) { return M.LEVEL[k]; }), f.level, M.LEVEL_KEYS))
      + field('Surface', pick('surface', M.SURFACES, f.surface)) + '</div>'
      + '<div class="bt-row2">' + field('Market', pick('market', M.MARKETS.concat('Other — type it'), f.market, M.MARKETS.concat('Other')))
      + field('Bookmaker', pick('book', M.BOOKS.concat('Other — type it'), f.book, M.BOOKS.concat('Other'))) + '</div>' + other + '</div>'
      + '<div class="bt-log-sec is-rule"><div class="bt-row3' + (S.editId != null ? ' is-edit' : '') + '">' + field('Stake · % of bankroll', '<input class="bt-in bt-in-odds" data-f="stake" value="' + esc(f.stake) + '" placeholder="1.0">', ' is-stake')
      + '<div class="bt-field"><span class="bt-caps10 bt-nowrap">' + (f.type === 'Single' ? 'Odds' : 'Combined odds') + '</span><span class="bt-odds' + (c.legsOk ? ' is-ok' : '') + '" id="btOdds">' + esc(c.oddsText) + '</span></div>'
      + (S.editId != null ? field('Date', '<input type="date" class="bt-in" data-f="date" value="' + esc(f.date || '') + '">') : '')
      + '<span class="bt-hint' + (c.valid ? ' is-ok' : '') + '"><span id="btHint">' + esc(c.hint) + '</span>' + planHint() + '</span></div></div></div>'
      + '<div class="bt-ticket" id="btTicket">' + ticketHtml() + '</div></div>';
  }
  // The stake hint once a plan is applied: "{plan} says x.xx%" + Use, or "{plan} needs the odds first".
  function planStakeNow() {
    var ap = appliedPlan(); if (!ap) return null;
    var settled = betsOf(S.bank).filter(M.isSettled).sort(function (a, b) { return a.date - b.date || a.id - b.id; });
    return M.planStake(ap, settled, M.combinedOdds(S.form.legs));
  }
  function planHint() {
    var ap = appliedPlan(); if (!ap) return '';
    var ps = planStakeNow();
    return '<span class="bt-planhint" id="btPlanHint">' + (ps !== null ? esc(ap) + ' says ' + ps.toFixed(2) + '%<span class="bt-use" data-act="useplan">Use</span>' : esc(ap) + ' needs the odds first') + '</span>';
  }
  // ── 4 · hero (README §4): headline · Period · Filters · View · curve · seven tiles ──────────────────────────────
  var CARET = '<span class="bt-caret">▼</span>';
  var SLIDERS = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4"></path></svg>';
  function mrow(act, attrs, label, on, n, zero) {
    return '<span class="bt-mrow' + (on ? ' on' : '') + (zero ? ' is-zero' : '') + '" data-act="' + act + '"' + attrs + '>' + label
      + (n == null ? '<span class="bt-tick">' + (on ? '✓' : '') + '</span>' : '<span class="bt-mrow-r"><span class="bt-mrow-n">' + n + '</span><span class="bt-tick">' + (on ? '✓' : '') + '</span></span>') + '</span>';
  }
  // ── 4 · the hero canvas (README 7.1, v26): header · bankrolls · headline · All time / Period / Filters / View · curve · tiles
  var CARET = '<span class="bt-caret">▼</span>';
  var SLIDERS = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4"></path></svg>';
  function mrow(act, attrs, label, on, n, zero) {
    return '<span class="bt-mrow' + (on ? ' on' : '') + (zero ? ' is-zero' : '') + '" data-act="' + act + '"' + attrs + '>' + label
      + (n == null ? '<span class="bt-tick">' + (on ? '✓' : '') + '</span>' : '<span class="bt-mrow-r"><span class="bt-mrow-n">' + n + '</span><span class="bt-tick">' + (on ? '✓' : '') + '</span></span>') + '</span>';
  }
  var curveNow = null;   // the drawn curve, for the hover layer (local state, as the reference)
  // Both charts draw a trend, not every bet (owner, 2026-12-05: the sharp line "looks like teeth"): each point is the
  // average of the 9 bets around it, joined by a soft curve. First and last point stay exact; every figure stays exact.
  var curveSm = null;
  function smPts(d) {
    var P = (d.match(/[\d.]+ [\d.]+/g) || []).map(function (x) { return x.split(' ').map(Number); });
    return P.map(function (p, i) { var k = Math.min(4, i, P.length - 1 - i), t = 0; for (var j = i - k; j <= i + k; j++) t += P[j][1]; return [p[0], t / (2 * k + 1)]; });
  }
  function smPath(P) {
    return P.map(function (p, i) {
      if (!i) return 'M' + p[0] + ' ' + p[1].toFixed(1);
      var a = P[i - 1], a0 = P[i - 2] || a, n = P[i + 1] || p, f = function (v) { return v.toFixed(1); };
      return 'C' + f(a[0] + (p[0] - a0[0]) / 6) + ' ' + f(a[1] + (p[1] - a0[1]) / 6) + ' ' + f(p[0] - (n[0] - a[0]) / 6) + ' ' + f(p[1] - (n[1] - a[1]) / 6) + ' ' + p[0] + ' ' + f(p[1]);
    }).join(' ');
  }
  function hero(cur, all, ctx) {
    var HT = M.heroTiles(M.stats(ctx.list), ctx.list), HC = M.heroCurve(ctx.list, ctx.today);
    curveNow = HC;
    curveSm = HC.path ? smPts(HC.path) : null;
    var hPath = curveSm ? smPath(curveSm) : '', ddP = curveSm && HC.ddX !== null ? curveSm.filter(function (q) { return q[0] === +HC.ddX; })[0] : null;
    var perOn = S.menu === 'period' || (S.period !== 'season' && S.period !== 'all'), fOn = S.menu === 'filters' || ctx.nF > 0, allOn = S.period === 'all';
    var periods = Object.keys(M.PERIODS).map(function (k) { return mrow('period', ' data-k="' + k + '"', M.PERIODS[k], S.period === k); }).join('');
    var custom = S.period === 'custom' ? '<div class="bt-custom"><input type="date" class="bt-date-in" data-f="rangefrom" value="' + esc(ctx.range.from) + '">'
      + '<input type="date" class="bt-date-in" data-f="rangeto" value="' + esc(ctx.range.to) + '"></div>' : '';
    var pmenu = S.menu === 'period' ? '<div class="bt-menu bt-menu-period">' + periods + custom + '</div>' : '';
    var groups = M.filterMenu(ctx.all, ctx.perList, S.filters).map(function (g) {
      return '<div class="bt-fgroup"><span class="bt-fgroup-l">' + esc(g.label) + '</span>' + g.opts.map(function (o) {
        return mrow('filter', ' data-k="' + g.key + '" data-v="' + esc(o.label) + '"', esc(o.label), o.on, o.n, o.zero);
      }).join('') + '</div>';
    }).join('');
    var fmenu = S.menu === 'filters' ? '<div class="bt-menu bt-menu-filters">' + groups + '<div class="bt-mfoot"><span>' + esc(M.filtersFoot(ctx.list, ctx.perList))
      + '</span><span class="bt-reset" data-act="resetfilters">Reset filters</span></div></div>' : '';
    var yl = HC.yTicks.map(function (t) { return '<line class="bt-yt' + (t.zero ? ' is-zero' : '') + '" x1="44" x2="1288" y1="' + t.y + '" y2="' + t.y + '"></line>'; }).join('');
    var svg = '<svg class="bt-curve-svg" viewBox="0 0 1292 240" width="100%" height="240" preserveAspectRatio="none"><defs><linearGradient id="btHgA" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0" class="bt-stop0"></stop><stop offset="1" class="bt-stop1"></stop></linearGradient></defs>' + yl
      + (HC.path ? '<path class="bt-area" d="' + hPath + HC.area.slice(HC.path.length) + '" fill="url(#btHgA)"></path><path class="bt-line" d="' + hPath + '"></path>' : '')
      + (HC.ddX !== null ? '<circle class="bt-ddpt" cx="' + HC.ddX + '" cy="' + (ddP ? ddP[1].toFixed(1) : HC.ddY) + '" r="3.5"></circle>' : '')
      + (HC.hasLast ? '<circle class="bt-lastpt" cx="' + HC.lastX + '" cy="' + HC.lastY + '" r="4"></circle>' : '')
      // the deepest drawdown is the last bet: a red ring around the last point, so the white dot does not hide it
      + (HC.ddX !== null && HC.ddX === HC.lastX ? '<circle class="bt-ddpt is-ring" cx="' + HC.lastX + '" cy="' + HC.lastY + '" r="7.5"></circle>' : '') + '</svg>';
    var labels = HC.yTicks.map(function (t) { return '<span class="bt-ylab" style="top:' + t.top + '">' + esc(t.label) + '</span>'; }).join('')
      + HC.xTicks.map(function (t) { return '<span class="bt-xlab" style="left:' + t.left + '">' + esc(t.label) + '</span>'; }).join('');
    var tiles = HT.rows.map(function (r) {
      return '<div class="bt-htile"><span class="bt-caps bt-nowrap"' + tip(r.label) + '>' + esc(r.label) + (r.label === 'Avg CLV' ? qm(FULL['Avg CLV']) : '') + '</span><span class="bt-htile-v"><span class="bt-htile-fig bt-' + r.kind + '">' + esc(r.value) + '</span><span class="bt-htile-when">' + esc(r.when) + '</span></span><span class="bt-htile-sub">' + esc(r.sub) + '</span></div>';
    }).join('');
    // a bankroll with no bet at all: one message and one button, not an empty chart and rows of dashes
    if (!all.length) return '<div class="bt-card bt-hero"><div class="bt-first"><span class="bt-first-t">No bets in this bankroll yet</span>'
      + '<span class="bt-first-s">Log your first bet. Once it is settled, your profit curve, ledger and calendar show here.</span>'
      + (S.logOpen ? '' : '<span class="bt-logbtn" data-act="logtoggle">+ Log a bet</span>') + '</div></div>';
    return '<div class="bt-card bt-hero"><div class="bt-hero-top"><div class="bt-hero-l"><span class="bt-caps">Profit · % of bankroll</span>'
      + '<span class="bt-profitrow"><span class="bt-profit bt-' + HT.profitKind + '">' + esc(HT.profit) + '</span><span class="bt-profitsub">' + esc(HT.profitSub) + '</span></span></div>'
      + '<div class="bt-hero-r"><span class="bt-curvemeta">' + esc(HC.meta) + '</span>'
      + '<span class="bt-trig bt-alltime' + (allOn ? ' on' : '') + '" data-act="alltime" title="The whole bankroll — from the first bet to today, no period cut">All time</span>'
      + '<span class="bt-rel"><span class="bt-trig' + (perOn ? ' on' : '') + '" data-act="menu" data-k="period">' + esc(M.PERIODS[S.period]) + CARET + '</span>' + pmenu + '</span>'
      + '<span class="bt-rel"><span class="bt-trig' + (fOn ? ' on' : '') + '" data-act="menu" data-k="filters">' + SLIDERS + esc(M.filtersLabel(S.filters)) + CARET + '</span>' + fmenu + '</span></div></div>'
      + '<div class="bt-htiles">' + tiles + '</div>'
      + '<div class="bt-curve">' + svg + '<div class="bt-hov" id="btHov"></div><div class="bt-curve-hit" id="btCurveHit"></div>' + labels + '</div>'
      + '<div class="bt-ddrow"><span>○ red = deepest drawdown</span><span>' + esc(HC.ddNote) + '</span><span>line = trend over 9 bets · move over it for each bet</span></div></div>';
  }
  // The three views: tabs right above what they change (the Picks tabs look)
  function viewTabs(list) {
    var D = M.discipline(list, M.MIN_SAMPLE);
    var v = function (k, label, extra) { return '<span class="bt-view' + (S.view === k ? ' on' : '') + '" data-act="view" data-k="' + k + '">' + label + (extra || '') + '</span>'; };
    return '<div class="bt-tabs"><span class="bt-views">' + v('results', 'Results') + v('calendar', 'Calendar') + v('insights', 'Insights', '<span class="bt-view-badge bt-' + D.badgeTone + '" title="Discipline checks that need work">' + esc(D.badge) + '</span>')
      + v('staking', 'Staking', appliedPlan() ? '<span class="bt-plandot"></span>' : '') + '</span></div>';
  }
  // The curve hover (v26): a 1 px rule, a ringed dot and the 236 px tooltip — drawn into #btHov, no page re-render.
  function hoverAt(fx) {
    var el = document.getElementById('btHov'); if (!el || !curveNow || !curveNow.n) return;
    var H = M.curveHover(curveNow, fx, todayDate());
    var tip = '<div class="bt-hov-tip' + (H.flip ? ' is-flip' : '') + '" style="left:' + H.left + '"><div class="bt-hov-h"><span class="bt-hov-date">' + esc(H.date) + '</span><span class="bt-hov-idx">' + esc(H.idx) + '</span></div>'
      + '<div class="bt-hov-cumrow"><span class="bt-hov-cum bt-' + H.cumKind + '">' + esc(H.cum) + '</span><span class="bt-hov-lbl">bankroll</span></div>'
      + (H.bet ? '<div class="bt-hov-bet"><div class="bt-hov-betrow"><span class="bt-hov-sq bt-bg-' + H.bet.resKind + '"></span><span class="bt-hov-text">' + esc(H.bet.text) + '</span></div>'
        + '<span class="bt-hov-meta">' + esc(H.bet.meta) + '</span><div class="bt-hov-plrow"><span class="bt-hov-stake">' + esc(H.bet.stake) + '</span><span class="bt-hov-pl bt-' + H.bet.plKind + '">' + esc(H.bet.pl) + '</span></div></div>' : '') + '</div>';
    el.innerHTML = '<div class="bt-hov-rule" style="left:' + H.left + '"></div><div class="bt-hov-dot" style="left:' + H.left + '; top:' + (curveSm && curveSm[H.i] ? curveSm[H.i][1].toFixed(1) + 'px' : H.top) + '"></div>' + tip;
  }
  function onCurveMove(e) {
    var hit = e.target; if (!hit || hit.id !== 'btCurveHit') return;
    var r = hit.getBoundingClientRect(); hoverAt((e.clientX - r.left) / r.width * 1292);
  }
  function onCurveLeave(e) { if (e.target && e.target.id === 'btCurveHit') { var el = document.getElementById('btHov'); if (el) el.innerHTML = ''; } }
  function closeCell(b) {
    var editable = M.isSettled(b) && !M.isLocked(b);
    if (!editable) return b.close ? '<span class="bt-close">' + (typeof sfOdds === 'function' ? sfOdds(b.close, b.close.toFixed(2)) : b.close.toFixed(2)) + '</span>' : '';   // no close: nothing printed, never a dash
    return '<input class="bt-closein" data-f="close" data-id="' + b.id + '" inputmode="decimal" value="' + (b.close ? b.close.toFixed(2) : '') + '" aria-label="Closing price">';
  }
  function lane(b) {
    if (!M.isSettled(b)) {
      return '<span class="bt-lane"><span class="bt-settle is-won" data-act="settle" data-v="won" data-id="' + b.id + '">WON</span>'
        + '<span class="bt-settle is-lost" data-act="settle" data-v="lost" data-id="' + b.id + '">LOST</span>'
        + '<span class="bt-settle is-void" data-act="settle" data-v="void" data-id="' + b.id + '">VOID</span></span>';
    }
    var locked = M.isLocked(b);
    return '<span class="bt-lane is-set">' + (!locked ? '<span class="bt-undo" data-act="undo" data-id="' + b.id + '">undo</span>'
      + '<span class="bt-lock" data-act="lock" data-id="' + b.id + '" title="Lock this result for good — it can never be edited again">Lock</span>'
      : isAdmin() && S.edit ? '<span class="bt-undo" data-act="unlock" data-id="' + b.id + '" title="Admin \u00b7 open this locked result again, so it can be changed">unlock</span>' : '')
      + '<span class="bt-chip is-' + b.res + '">' + CHIP[b.res] + '</span>' + (locked ? seal(true) : '') + '</span>';
  }
  function ledger(list) {
    var sorted = M.sortLedger(list), filt = M.ledgerFilter(sorted, S.lf, S.month), rows = filt.slice(0, S.rows);
    var lfs = [['all', 'All'], ['pending', 'Pending'], ['won', 'Won'], ['lost', 'Lost']].map(function (x) {
      return '<span class="bt-lf' + (S.lf === x[0] ? ' on' : '') + '" data-act="lf" data-k="' + x[0] + '">' + x[1] + '</span>';
    }).join('');
    // no month chips for an empty ledger (T1 brief: a new member sees none)
    var months = list.length ? '<div class="bt-months">' + M.ledgerMonths(list).map(function (m) {
      return '<span class="bt-mchip' + (S.month === m.month ? ' on' : '') + '" data-act="month" data-k="' + (m.month === null ? '' : m.month) + '"><span class="bt-mchip-top"><span class="bt-mchip-lbl">' + esc(m.label)
        + '</span><span class="bt-mchip-n">' + m.n + '</span></span><span class="bt-mchip-pl bt-' + m.plKind + '">' + esc(m.pl) + '</span></span>';
    }).join('') + '</div>' : '';
    // Owner's pick 2026-12-05 (option 5): one line per day with the day's result, market and bookmaker in the grey line
    // under the bet, and odds, close and CLV read as one. Five columns.
    var heads = ['Bet', 'Odds \u2192 Close', 'Stake', 'Result', 'P/L'].map(function (h, i) { return '<span class="bt-caps10' + (i >= 2 ? ' bt-r' : '') + (i === 1 ? ' bt-price-h' : '') + '"' + tip(h) + '>' + h + (i === 1 ? qm(FULL[h]) : '') + '</span>'; }).join('');
    // a day line covers the run of rows that share a date (pending come first, so a date can head two runs); its count
    // and result are the whole run's, also the rows "Show more" has not drawn yet
    var runOf = function (b) { return (M.isSettled(b) ? 's' : 'p') + M.dayKey(b.date); }, runs = {};
    filt.forEach(function (b) { var k = runOf(b), r = runs[k] || (runs[k] = { n: 0, pl: null }); r.n++; if (b.res) r.pl = (r.pl || 0) + M.pl(b); });
    var lastRun = null;
    var body = rows.map(function (b) {
      var r = b.res, c = M.clv(b), p = r ? M.pl(b) : null, k = runOf(b), run = runs[k], cc = closeCell(b);
      var day = k === lastRun ? '' : '<div class="bt-day"><span class="bt-day-d">' + M.dow(b.date) + ' ' + esc(M.fmtDY(b.date, todayDate())) + '</span><span class="bt-day-n">' + run.n + (run.n === 1 ? ' bet' : ' bets') + '</span>'
        + '<span class="bt-day-pl bt-' + M.kind(run.pl) + '">' + (run.pl === null ? 'pending' : esc(M.sgn(run.pl))) + '</span></div>';
      lastRun = k;
      var meta = [b.market ? b.market + (b.line ? ' ' + b.line : '') : '', b.book, M.betMeta(b)].filter(Boolean).join(' \u00b7 ');
      return day + '<div class="bt-grid bt-tr' + (r ? '' : ' is-pending') + '" data-bet="' + b.id + '">'
        + '<span class="bt-c-bet"><span class="bt-avs">' + avs(b.text) + '</span><span class="bt-betcol"><span class="bt-bettext">' + esc(b.text) + '</span><span class="bt-betmeta">' + esc(meta) + '</span></span></span>'
        + '<span class="bt-price"><span class="bt-oddsc">' + (typeof sfOdds === 'function' ? sfOdds(b.odds, b.odds.toFixed(2)) : b.odds.toFixed(2)) + '</span><span class="bt-arrow">' + (cc ? '\u2192' : '') + '</span>' + (cc || '<span></span>')
        + '<span class="bt-clv bt-' + M.kind(c) + '">' + (c === null ? '' : esc(M.sgn(c * 100))) + '</span></span>'
        + '<span class="bt-stake">' + b.stake.toFixed(1) + '%</span>' + lane(b)
        + '<span class="bt-pl bt-' + (r ? M.kind(p) : 'lab') + '">' + (r ? esc(M.sgn(p)) : DASH) + '</span>'
        + (canChange(b.id) ? '<span class="bt-rowedit" data-act="editbet" data-id="' + b.id + '" title="' + (isAdmin() ? 'Admin \u00b7 change this bet in the form' : 'Change this bet \u00b7 possible for 10 minutes after logging it') + '">edit</span>'
          + '<span class="bt-rowdel" data-act="delbet" data-id="' + b.id + '" title="' + (isAdmin() ? 'Admin \u00b7 delete this bet' : 'Delete this bet \u00b7 possible for 10 minutes after logging it') + '">\u2715</span>' : '') + '</div>';
    }).join('');
    // no README copy for an empty ledger: a dash row (on the Claude Design handoff list)
    if (!rows.length) body = '<div class="bt-grid bt-tr"><span class="bt-empty">' + DASH + '</span></div>';
    return '<div class="bt-ledger"><div class="bt-ledger-head"><div class="bt-sechead"><span class="bt-caps">Ledger</span><i></i><span class="bt-sub125">' + esc(M.ledgerMeta(filt.length, list.length).split(' · ')[0]) + '</span></div>'
      + '<div class="bt-lfs">' + lfs + '</div></div>' + months
      + '<div class="bt-card bt-table"><div class="bt-grid bt-thead">' + heads + '</div>' + body
      + '<div class="bt-foot"><span>' + esc(M.ledgerFoot(filt.length, S.rows).replace('can be undone until you lock it', 'can be undone for 10 minutes, or until you lock it')) + '</span>'
      + (filt.length > S.rows ? '<span class="bt-more" data-act="more">Show ' + Math.min(M.LEDGER_ROWS, filt.length - S.rows) + ' more</span>' : '') + '<span class="bt-export" title="Export is on the handoff list">Export CSV →</span></div></div></div>';
  }

  // ── 5 · Calendar (v26 README 7.4 "Month cards" + 7.5 month pop-up) ─────────────────────────────────────────────
  // The month tiles cover the shown period (Season → this season's months; All time → every month). The planner opens
  // on the current month — or, when it has no bets, on the latest month that does (the reference opens today's month).
  function calPhrase() { return S.period === 'season' ? 'this season' : S.period === 'all' ? 'since the first bet' : S.period === 'custom' ? 'in the period' : 'in the ' + M.PERIODS[S.period].toLowerCase(); }
  // Michael 2026-10-30: a month opens in a pop-up box, only when its tile is clicked (nothing opens on its own).
  function dayPop(c) {
    return '<span class="bt-dpop' + (c.right ? ' is-right' : '') + (c.above ? ' is-above' : '') + '"><span class="bt-dpop-h"><span class="bt-dpop-t">' + esc(c.title) + '</span><span class="bt-dpop-s">' + esc(c.sub) + '</span></span>'
      + c.rows.map(function (r) {
        return '<span class="bt-dpop-r"><span class="bt-dpop-l"><span class="bt-dpop-text">' + esc(r.text) + '</span><span class="bt-dpop-meta">' + esc(r.meta) + '</span></span>'
          + '<span class="bt-dpop-res bt-' + r.resKind + '">' + esc(r.res) + '</span><span class="bt-dpop-pl bt-' + r.plKind + '">' + esc(r.pl) + '</span></span>';
      }).join('') + '</span>';
  }
  function calendar(ctx) {
    // Owner's pick 2026-12-05 (option 5): the calendar has its own tab; small month tiles pick the month, and one month
    // is always open on the page under them (the clicked one, else the latest month with bets). No pop-up box.
    var keys = M.calendarView(ctx.perList, ctx.today, null, null).keys;
    var openKey = S.calOpen != null && keys.indexOf(S.calOpen) >= 0 ? S.calOpen : ctx.perList.reduce(function (k, b) { var y = M.ym(b.date); return k === null || y > k ? y : k; }, null);
    var C = M.calendarView(ctx.perList, ctx.today, openKey, null, calPhrase());
    var dn = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(function (d) { return '<span class="bt-mc-dn">' + d + '</span>'; }).join('');
    var cards = C.cards.map(function (m) {
      return '<div class="bt-mcard' + (m.on ? ' on' : '') + '" data-act="calmonth" data-k="' + m.key + '" title="' + esc(m.sub + ' \u00b7 ROI ' + m.roi) + '"><div class="bt-mc-r"><span class="bt-mc-name">' + esc(m.name) + '</span><span class="bt-mc-pl bt-' + m.plKind + '">' + esc(m.pl) + '</span></div><div class="bt-mc-cal"><div class="bt-mc-row">' + dn + '</div>'
        + m.rows.map(function (r) {
          return '<div class="bt-mc-row">' + r.map(function (c) {
            var st = c.alpha !== null && (c.kind === 'pos' || c.kind === 'neg') ? ' style="background:color-mix(in srgb, var(--' + c.kind + ') ' + Math.round(c.alpha * 100) + '%, transparent)"' : '';
            return '<span class="bt-mc-c is-' + c.kind + (c.today ? ' is-today' : '') + '" title="' + esc(c.t.replace(/ = [^\u00b7]*\u20ac/, '')) + '"' + st + '></span>';
          }).join('') + '</div>';
        }).join('') + '</div></div>';
    }).join('');
    var O = C.open, panel = '';
    if (O) {
      var head = M.DN.map(function (d) { return '<span class="bt-pl-dn">' + d + '</span>'; }).join('') + '<span class="bt-pl-dn is-week">Week</span>';
      var rows = O.rows.map(function (r) {
        return '<div class="bt-pl-row">' + r.cells.map(function (c) {
          return '<span class="bt-pday is-' + c.bg + (c.today ? ' is-today' : '') + (c.has ? ' has' : '') + '"' + (c.has ? ' data-day="' + c.key + '"' : '') + '><span class="bt-pday-dt is-' + c.dtKind + '">' + esc(c.dt) + '</span>'
            + '<span class="bt-pday-b"><span class="bt-pday-short">' + esc(c.short) + '</span><span class="bt-pday-fig bt-' + c.figKind + '">' + esc(pc(c.fig)) + '</span></span>' + (c.has ? dayPop(c) : '') + '</span>';
        }).join('') + '<span class="bt-pweek"><span class="bt-pweek-n">' + esc(r.n) + '</span><span class="bt-pweek-pl bt-' + r.plKind + '">' + esc(pc(r.pl)) + '</span></span></div>';
      }).join('');
      var stats = O.stats.map(function (x) {
        return '<div class="bt-pst"><span class="bt-caps10">' + esc(x.l) + '</span><span class="bt-pst-v bt-' + x.k + '">' + esc(/\u20ac/.test(x.v) ? pc(x.v) : x.v) + '</span><span class="bt-pst-s">' + esc(x.s) + '</span></div>';
      }).join('');
      panel = '<div class="bt-opm"><div class="bt-opm-h"><span class="bt-opm-hl"><span class="bt-opm-t">' + esc(O.title) + '</span><span class="bt-opm-s">' + esc(O.sub) + '</span></span>'
        + '<span class="bt-opm-hr"><span class="bt-opm-full" data-act="openmonth" data-k="' + O.key + '">Full record →</span></span></div>'
        + '<div class="bt-opm-body"><div class="bt-planner"><div class="bt-pl-head">' + head + '</div>' + rows + '</div><div class="bt-pstats">' + stats + '</div></div></div>';
    }
    var omBets = S.openMonth === null ? [] : ctx.perList.filter(function (b) { return M.isSettled(b) && M.ym(b.date) === S.openMonth; }), pop = '';
    if (omBets.length) {
      var P = M.monthPop(S.openMonth, omBets, ctx.today);
      pop = '<div class="bt-mpop" data-act="monthclose"><div class="bt-mpop-sheet" data-stop="1"><div class="bt-mpop-h"><div class="bt-mpop-hl"><span class="bt-mpop-t">' + esc(P.title) + '</span><span class="bt-mpop-s">' + esc(P.sub) + '</span></div>'
        + '<span class="bt-mpop-x" data-act="monthclose">✕</span></div><div class="bt-mpop-stats">' + P.stats.map(function (x) {
          return '<div class="bt-mpop-tile"><span class="bt-caps">' + esc(x.l) + '</span><span class="bt-mpop-v bt-' + x.kind + '">' + esc(x.v) + '</span></div>';
        }).join('') + '</div><div class="bt-mpop-table"><div class="bt-mpgrid bt-mpop-head">' + ['Date', '', 'Bet', 'Market', 'Price', 'Close', 'CLV', 'Stake', 'Result', 'P/L'].map(function (h, i) {
          return '<span class="bt-caps' + (i >= 4 ? ' bt-r' : '') + '"' + tip(h) + '>' + h + '</span>'; }).join('') + '</div>'
        + P.rows.map(function (r) {
          return '<div class="bt-mpop-rw"><div class="bt-mpgrid bt-mpop-row"><span class="bt-mp-date">' + esc(r.date) + '</span><span class="bt-mp-sq bt-bg-' + r.resKind + '"></span>'
            + '<span class="bt-mp-bet"><span class="bt-mp-text">' + esc(r.text) + '</span><span class="bt-mp-meta">' + esc(r.meta) + '</span></span><span class="bt-mp-market">' + esc(r.market) + '</span>'
            + '<span class="bt-mp-odds">' + (typeof sfOdds === 'function' ? sfOdds(+r.odds, r.odds) : r.odds) + '</span><span class="bt-mp-close">' + (typeof sfOdds === 'function' ? sfOdds(+r.close, r.close) : r.close) + '</span><span class="bt-mp-clv bt-' + r.clvKind + '">' + esc(r.clv) + '</span><span class="bt-mp-stake">' + r.stake + '</span>'
            + '<span class="bt-mp-res bt-' + r.resKind + '">' + r.res + '</span><span class="bt-mp-pl bt-' + r.plKind + '">' + esc(r.pl) + '</span></div></div>';
        }).join('') + '</div><div class="bt-mpop-foot">Settled bets only · P/L and stake in % of bankroll · CLV = your price ÷ closing price − 1 · click outside to close</div></div></div>';
    }
    return '<div class="bt-cal"><div class="bt-sechead"><span class="bt-caps">Calendar</span><i></i><span class="bt-sub125" title="One tile a month, one cell a day · click a month for its record · hover a day for its bets">one cell a day · click a month for its record</span></div>'
      + '<div class="bt-card bt-calcard"><div class="bt-calhead"><span class="bt-calmeta">' + esc(C.meta) + '</span><span class="bt-calsum"><span class="bt-calsum-s">' + esc(M.PERIODS[S.period] + ' · ' + C.sumSub) + '</span>'
      + '<span class="bt-calsum-pl bt-' + C.sumKind + '">' + esc(C.sumPl) + '</span></span></div><div class="bt-mcards">' + cards + '</div>' + panel + '</div></div>' + pop;
  }
  // a planner day's pop-up is hover-only (the reference's calHov); Escape hides it too (F4)
  function onDayOver(e) { var d = e.target.closest && e.target.closest('.bt-pday.has'); if (!d || !root().contains(d)) return; if (!d.classList.contains('is-hov')) { clearDayHov(); d.classList.add('is-hov'); } }
  function onDayOut(e) { var d = e.target.closest && e.target.closest('.bt-pday.has'); if (d && !(e.relatedTarget && d.contains(e.relatedTarget))) d.classList.remove('is-hov'); }
  function clearDayHov() { var r = root(); if (r) r.querySelectorAll('.bt-pday.is-hov').forEach(function (x) { x.classList.remove('is-hov'); }); }

  // ── 6 · Insights (README §6): verdict cards · Breakdown · Discipline ────────────────────────────────────────────
  var TONE_VAR = { pos: 'pos', neg: 'neg', amber: 'amber', link2: 'tracker-link-2' };
  function insights(ctx) {
    var V = M.verdicts(ctx.list, M.MIN_SAMPLE), B = M.breakdown(ctx.list, S.dim), D = M.disciplineView(ctx.list, M.MIN_SAMPLE, M.PERIODS[S.period]);
    var cards = V.map(function (v) {
      var col = 'var(--' + TONE_VAR[v.tone] + ')';
      // a pair card draws the best band's curve in green and the worst band's dashed in red (the reference's path / path2)
      var c1 = v.pair ? 'var(--pos)' : col;
      return '<div class="bt-card bt-vcard"><svg class="bt-vspark" viewBox="0 0 380 70" preserveAspectRatio="none">' + (v.path ? '<path d="' + v.area + '" style="fill:color-mix(in srgb, ' + c1 + ' 35%, transparent)"></path>'
        + '<path d="' + v.path + '" fill="none" style="stroke:' + c1 + '" stroke-width="1.5"></path>' : '')
        + (v.path2 ? '<path d="' + v.path2 + '" fill="none" style="stroke:var(--neg)" stroke-width="1.5" stroke-dasharray="4 3"></path>' : '') + '</svg>'
        + '<div class="bt-vhead"><span class="bt-caps bt-' + v.tone + '">' + esc(v.kind) + '</span><span class="bt-vseg">' + esc(v.seg) + '</span></div>'
        + '<span class="bt-vpl bt-' + v.plKind + '">' + esc(v.pl.replace(' pp', ' pts')) + '</span><span class="bt-vtitle">' + esc(v.title) + '</span>'
        + (v.pair ? '<div class="bt-vpair">' + v.rows.map(function (r) {
          return '<div class="bt-vprow"><span class="bt-vp-l"><span class="bt-vp-key is-' + r.dash + ' bt-bd-' + r.tone + '"></span><span class="bt-vp-band">' + esc(r.band) + '</span><span class="bt-vp-n">' + esc(r.n.replace(/^n=(\d+)$/, '$1 bets')) + '</span></span>'
            + '<span class="bt-vp-f bt-ink" title="' + FULL['W–L'] + '">' + esc(r.rec) + '</span><span class="bt-vp-f bt-' + r.roiKind + '"' + tip('ROI') + '>' + esc(r.roi) + '</span><span class="bt-vp-f bt-' + r.clvKind + '"' + tip('CLV') + '>' + esc(r.clv) + '</span></div>';
        }).join('') + '</div>'
          : '<div class="bt-vfigs">' + v.figs.map(function (f) { return '<span class="bt-vfig"><span class="bt-caps10"' + tip(f.l) + '>' + esc(f.l) + '</span><span class="bt-vfig-v bt-' + f.kind + '">' + esc(f.v) + '</span></span>'; }).join('') + '</div>')
        + '<span class="bt-vspacer"></span></div>';
    }).join('');
    // Owner's pick 2026-12-05 (option 5): the eight cuts are buttons (no menu), and two lists on top name the five best
    // and five worst places over every cut. A place counts from MIN_SAMPLE bets; ranked on the printed P/L, as the Market
    // pop-up ranks its lines. A click on a place opens its cut below.
    var cuts = '<span class="bt-views bt-cuts">' + B.menu.map(function (m) { return '<span class="bt-view' + (m.on ? ' on' : '') + '" data-act="dim" data-k="' + m.key + '">' + esc(m.label) + '</span>'; }).join('') + '</span>';
    var shown = function (r) { return parseFloat(r.pl.replace(M.MINUS, '-')); };
    var places = [].concat.apply([], M.DIMS.map(function (d) { return M.breakdown(ctx.list, d[0]).rows.filter(function (r) { return r.n >= M.MIN_SAMPLE; }).map(function (r) { return { r: r, key: d[0], cut: d[1], v: shown(r) }; }); }));
    var wl = [['Where you win', 1], ['Where you lose', -1]].map(function (x) {
      var top = places.filter(function (p) { return p.v * x[1] > 0; }).sort(function (a, b) { return (b.v - a.v) * x[1]; }).slice(0, 5);
      return '<div class="bt-card bt-wl"><div class="bt-wl-grid bt-wl-h"><span class="bt-wl-hl"><span class="bt-bdtitle">' + x[0] + '</span><span class="bt-sub125">top five, every cut \u00b7 ' + M.MIN_SAMPLE + ' bets or more</span></span>'
        + '<span class="bt-caps10 bt-r"' + tip('ROI') + '>ROI</span><span class="bt-caps10 bt-r"' + tip('P/L') + '>P/L</span></div>'
        + (top.length ? top.map(function (p) {
          return '<div class="bt-wl-grid bt-wl-r" data-act="dim" data-k="' + p.key + '"><span class="bt-wl-l"><span class="bt-wl-name">' + esc(p.r.name) + '<span class="bt-bchev">›</span></span><span class="bt-wl-cut">' + esc(p.cut + ' \u00b7 ' + p.r.n + ' bets \u00b7 ' + p.r.wl) + '</span></span>'
            + '<span class="bt-broi bt-' + p.r.roiKind + '">' + esc(p.r.roi) + '</span><span class="bt-bpl bt-' + p.r.plKind + '">' + esc(p.r.pl) + '</span></div>';
        }).join('') : '<div class="bt-wl-none">Nothing here in this period.</div>') + '</div>';
    }).join('');
    var heads = '<span></span><span class="bt-caps10">' + esc(B.head) + '</span><span class="bt-caps10 bt-r">Bets</span><span class="bt-caps10 bt-r"' + tip('W–L') + '>W–L</span><span class="bt-caps10 bt-c" title="The bar shows ROI from −40% to +40%; anything beyond is cut off at the end">ROI · −40 ‥ +40' + qm('The bar shows ROI from −40% to +40%; anything beyond is cut off at the end') + '</span>'
      + '<span class="bt-caps10 bt-r"' + tip('ROI') + '>ROI</span><span class="bt-caps10 bt-r"' + tip('CLV') + '>CLV' + qm(FULL.CLV) + '</span><span class="bt-caps10 bt-r"' + tip('P/L') + '>P/L</span>';
    var mkt = S.dim === 'market';   // v26: a Market row opens its pop-up (›)
    var rows = B.rows.map(function (r) {
      return '<div class="bt-bgrid bt-brow' + (mkt ? ' is-x" data-act="openmkt" data-k="' + esc(r.name) + '"' : '"') + '><span class="bt-bmark bt-bg-' + r.bar.kind + '"></span><span class="bt-bname-w"><span class="bt-bname">' + esc(r.name) + '</span>' + (mkt ? '<span class="bt-bchev">›</span>' : '') + '</span><span class="bt-bn">' + r.n + '</span><span class="bt-bwl">' + esc(r.wl) + '</span>'
        + '<span class="bt-roibar"><span class="bt-roitick"></span><span class="bt-roifill bt-bg-' + r.bar.kind + '" style="left:' + r.bar.left + ';width:' + r.bar.width + '"></span></span>'
        + '<span class="bt-broi bt-' + r.roiKind + '">' + esc(r.roi) + '</span><span class="bt-bclv bt-' + r.clvKind + '">' + esc(r.clv) + '</span><span class="bt-bpl bt-' + r.plKind + '">' + esc(r.pl) + '</span></div>';
    }).join('');
    var T = B.tot;
    var box = '<div class="bt-card bt-bdbox"><div class="bt-bdhead"><span class="bt-bdhl"><span class="bt-bdtitle">Breakdown</span><span class="bt-bdby">by</span>' + cuts + '</span>'
      + '</div>'
      + '<div class="bt-bgrid bt-bhead">' + heads + '</div>' + rows
      + '<div class="bt-bgrid bt-btot"><span></span><span class="bt-btot-l">' + esc(B.totLabel) + '</span><span class="bt-btot-n">' + T.n + '</span><span class="bt-bwl">' + esc(T.wl) + '</span><span></span>'
      + '<span class="bt-broi bt-' + T.roiKind + '">' + esc(T.roi) + '</span><span class="bt-bclv bt-' + T.clvKind + '">' + esc(T.clv) + '</span><span class="bt-bpl bt-' + T.plKind + '">' + esc(T.pl) + '</span></div>'
      + '<div class="bt-bdfoot">' + esc(B.foot) + '</div></div>';
    var dials = D.checks.map(function (c) {
      var col = 'var(--' + (c.tone === 'lab' ? 'text-label' : c.tone) + ')';
      var sh = c.short.replace(/\(n=(\d+ \/ \d+)\)/, '($1 bets)').split(' · target ');
      return '<div class="bt-card bt-dial"><div class="bt-dial-top"><span><span class="bt-caps10 bt-dial-l">' + esc(c.label) + '</span>' + qm(c.body.replace(/\(n=(\d+ \/ \d+)\)/, '($1 bets)')) + '</span>' + (sh[1] ? '<span class="bt-dial-tg">target ' + esc(sh[1]) + '</span>' : '') + '</div><div class="bt-dial-g"><svg viewBox="0 0 200 110" width="110" height="61"><path class="bt-dial-track" d="M20 100 A80 80 0 0 1 180 100"></path>'
        + (c.zone ? '<path class="bt-dial-zone" d="' + c.zone + '"></path>' : '') + '<path class="bt-dial-arc" d="' + c.arc + '" style="stroke:' + col + '"></path></svg><span class="bt-dial-fig">' + esc(c.fig) + '</span></div>'
        + '<div class="bt-dial-t"><span class="bt-dial-v" style="color:' + col + '">' + esc(c.verdict) + '</span><span class="bt-dial-s">' + esc(sh[0]) + '</span></div></div>';
    }).join('');
    var mp = '';
    if (S.openMkt) {
      var X = M.marketDetail(ctx.list, S.openMkt, M.PERIODS[S.period]);
      mp = '<div class="bt-mpop" data-act="mktclose"><div class="bt-mpop-sheet bt-mkt-sheet" data-stop="1"><div class="bt-mpop-h"><div class="bt-mpop-hl"><span class="bt-mpop-t">' + esc(X.title) + '</span><span class="bt-mpop-s">' + esc(X.sub) + '</span></div>'
        + '<span class="bt-mpop-x" data-act="mktclose">✕</span></div><div class="bt-mk-stats">' + X.stats.map(function (x) {
          return '<div class="bt-mk-tile"><span class="bt-mk-l">' + esc(x.l) + '</span><span class="bt-mk-v bt-' + x.k + '">' + esc(x.v) + '</span><span class="bt-mk-s">' + esc(x.sub) + '</span></div>';
        }).join('') + '</div><div class="bt-mk-table"><div class="bt-mkgrid bt-mk-head"><span class="bt-caps10">' + esc(X.subHead) + '</span><span class="bt-caps10 bt-r">Bets</span><span class="bt-caps10 bt-r">W–L</span><span class="bt-caps10">ROI · bar</span>'
        + '<span class="bt-caps10 bt-r">ROI</span><span class="bt-caps10 bt-r">CLV</span><span class="bt-caps10 bt-r">P/L</span></div>' + X.lines.map(function (x) {
          return '<div class="bt-mkgrid bt-mk-row"><span class="bt-mk-name"><span class="bt-mk-nm">' + esc(x.name) + '</span><span class="bt-mk-sub">' + esc(x.sub) + '</span></span><span class="bt-bn">' + x.n + '</span><span class="bt-bwl">' + esc(x.wl) + '</span>'
            + '<span class="bt-roibar"><span class="bt-roitick"></span><span class="bt-roifill bt-bg-' + x.bar.kind + '" style="left:' + x.bar.left + ';width:' + x.bar.width + '"></span></span>'
            + '<span class="bt-broi bt-' + x.roiKind + '">' + esc(x.roi) + '</span><span class="bt-bclv bt-' + x.clvKind + '">' + esc(x.clv) + '</span><span class="bt-bpl bt-' + x.plKind + '">' + esc(x.pl) + '</span></div>';
        }).join('') + '<div class="bt-bdfoot">' + esc(X.foot) + '</div></div></div></div>';
    }
    return '<div class="bt-ins"><div class="bt-sechead"><span class="bt-caps">Where it works · where it leaks</span><i></i><span class="bt-sub125">' + esc(B.meta.split(' in the period')[0]) + '</span></div>'
      + '<div class="bt-vcards">' + cards + '</div><div class="bt-wls">' + wl + '</div>' + box + mp + '</div>'
      + '<div class="bt-disc"><div class="bt-sechead"><span class="bt-caps">Discipline</span><i></i><span class="bt-sub125 bt-discsum"><span class="bt-discsum-n bt-' + D.sumKind + '">' + esc(D.sum) + '</span> ' + esc(D.sumTxt) + '</span></div>'
      + '<div class="bt-dials">' + dials + '</div></div>';
  }

  // ── 7 · Staking (README §7): plan chips · your stakes vs a plan · deltas · explainers · Apply / Remove ────────────
  function staking(ctx) {
    var cur = curBank(), ap = appliedPlan(), Z = M.stakingView(ctx.list, S.vsPlan || M.DEFAULT_PLAN);
    var sw = function (k) { return 'background:var(--' + k + ')'; };
    var chips = Z.plans.map(function (p) {
      return '<span class="bt-pchip' + (p.on ? ' on' : '') + '" data-act="vsplan" data-k="' + esc(p.name) + '" title="' + esc(p.how) + '"><span class="bt-pchip-sw" style="' + sw(p.sw) + '"></span>' + esc(p.name) + '</span>';
    }).join('');
    var applied = ap ? '<span class="bt-applied">' + esc(ap + ' is on for ' + cur.name + ' · the next bet you log is pre-sized') + '</span><span class="bt-remove" data-act="removeplan">Remove</span>' : '';
    var ticks = Z.yTicks.map(function (t) { return '<line class="bt-yt' + (t.zero ? ' is-zero' : '') + '" x1="36" x2="1256" y1="' + t.y + '" y2="' + t.y + '"></line>'; }).join('');
    var sY = Z.n ? smPts(Z.yourPath) : [], sO = Z.n ? smPts(Z.otherPath) : [];
    var svg = '<svg class="bt-sim-svg" viewBox="0 0 1256 226" width="100%" height="226" preserveAspectRatio="none">' + ticks
      + (Z.n ? '<path d="' + (sO.length ? smPath(sY) + ' ' + smPath(sO.slice().reverse()).replace('M', 'L') + ' Z' : '') + '" style="fill:color-mix(in srgb, var(--' + Z.areaKind + ') 8%, transparent)"></path><path class="bt-simyou" d="' + smPath(sY) + '"></path>'
        + '<path class="bt-simplan" d="' + smPath(sO) + '" style="stroke:var(--' + Z.otherSw + ')"></path>' : '') + '</svg>'
      + Z.yTicks.map(function (t) { return '<span class="bt-simlab" style="top:' + t.top + '">' + esc(t.label) + '</span>'; }).join('');
    var DT = { End: 'Profit at the end of the period, in % of the starting bankroll', 'Max drawdown': 'The deepest fall from a peak, in % of bankroll', 'Worst month': 'The calendar month with the lowest result', 'Biggest single loss': 'The most lost on one bet' };
    var deltas = Z.deltas.map(function (d) {
      return '<div class="bt-card bt-delta"><span class="bt-caps">' + esc(d.l) + qm(DT[d.l]) + '</span><span class="bt-delta-r" title="Your stakes → ' + esc(Z.other) + ', then the difference in percentage points"><span class="bt-delta-a">' + esc(d.a) + '</span><span class="bt-delta-arr">→</span>'
        + '<span class="bt-delta-b">' + esc(d.b) + '</span><span class="bt-delta-d bt-' + d.kind + '">' + esc(/\d/.test(d.d) ? d.d + ' pts' : d.d) + '</span></span></div>';
    }).join('');
    return '<div class="bt-stk"><div class="bt-stk-top"><div class="bt-sechead"><span class="bt-caps">Staking strategy</span><i></i>'
      + (applied ? '<span class="bt-stk-hr">' + applied + '</span>' : '<span class="bt-sub125">Same bets and results, only the stake changes</span>') + '</div>'
      + '<div class="bt-pchips">' + chips + '</div></div><div class="bt-deltas">' + deltas + '</div>'
      + '<div class="bt-card bt-simcard"><div class="bt-simhead"><span class="bt-simtitle"><span class="bt-simkey" style="' + sw('tracker-ring') + '"></span>Your stakes<span class="bt-simvs">vs</span>'
      + '<span class="bt-simkey" style="' + sw(Z.otherSw) + '"></span>' + esc(Z.other) + '</span><span class="bt-simmeta" title="' + esc(Z.meta + ' · shaded = the gap') + '">' + esc(Z.gapTxt) + '</span></div>'
      + '<div class="bt-simchart">' + svg + '</div>'
      + '<div class="bt-expl"><div class="bt-ex"><span class="bt-caps bt-ex-h"><span class="bt-ex-sw" style="' + sw('tracker-ring') + '"></span>Your stakes</span><span class="bt-ex-t">' + esc(Z.yourHow) + '</span></div>'
      + '<div class="bt-ex"><span class="bt-caps bt-ex-h"><span class="bt-ex-sw" style="' + sw(Z.otherSw) + '"></span>' + esc(Z.other) + '</span><span class="bt-ex-t">' + esc(Z.otherHow) + '</span><span class="bt-ex-w">' + esc(Z.otherWhen) + '</span></div>'
      + '<div class="bt-ex"><span class="bt-caps">The difference</span><span class="bt-ex-t">' + esc(Z.n ? Z.diffTxt : DASH) + '</span></div></div>'
      + '<div class="bt-simnote">' + esc(Z.note.replace('Same bets and results, only the stake changes. ', '') + ' The lines show the trend over 9 bets; the four figures above are exact.') + '</div></div></div>';
  }

  function render() {
    var el = root(); if (!el) return;
    var cur = S.banks.find(function (b) { return b.id === S.bank; }) || S.banks[0];
    var all = betsOf(cur.id), today = todayDate();
    // Custom range: opens on the bankroll's first bet → today (the reference hard-codes its demo season's dates)
    if (!S.range) S.range = { from: all.length ? dayKey(all[0].date) : dayKey(new Date(today.getFullYear(), 0, 1)), to: dayKey(today) };
    var win = M.periodWindow(S.period, S.range, today), perList = M.inPeriod(all, win), list = M.applyFilters(perList, S.filters);
    var ctx = { all: all, list: list, perList: perList, win: win, today: today, per: S.period, range: S.range, nF: M.nFilters(S.filters) };
    var view = !all.length ? '' : viewTabs(list) + (S.view === 'results' ? ledger(list) : S.view === 'calendar' ? calendar(ctx) : S.view === 'insights' ? insights(ctx) : staking(ctx));
    el.innerHTML = '<section class="bt-sec"><div class="bt-col"><div class="bt-stack"><div class="bt-top">' + header(all) + bankrolls() + '</div>'
      + (S.logOpen ? logPanel(cur) : '') + hero(cur, all, ctx) + view + '</div></div></section>';
  }
  // live form figures without a re-render (keeps the caret in the field being typed in)
  // A typed tournament the app knows fills its own Level and Surface (owner, 2026-12-05). The facts are the Tournaments
  // page's list (TOURNAMENT_CATALOG, read through the app's name matcher). Unknown name: nothing moves. Both stay editable.
  var CAT_LEVEL = { 'Grand Slam': 'Slam', 'ATP 1000': '1000', 'ATP 500': '500', 'ATP 250': '250' };
  function tourFacts(name) {
    if (typeof TOURNAMENT_CATALOG === 'undefined' || typeof sfEventKey !== 'function') return null;
    var k = sfEventKey(name), t = k && TOURNAMENT_CATALOG.find(function (x) { return x.name === k; });
    return t ? factsOf(t) : null;
  }
  function factsOf(t) {
    var o = { surface: t.indoor && t.surface === 'hard' ? 'Indoor hard' : t.surface.charAt(0).toUpperCase() + t.surface.slice(1) };
    if (CAT_LEVEL[t.category]) o.level = CAT_LEVEL[t.category];   // the season finals have no level in the form's list
    return M.SURFACES.indexOf(o.surface) < 0 ? null : o;
  }
  function fillTour() {
    var tf = tourFacts(S.form.tour); if (!tf) return;
    Object.assign(S.form, tf);
    ['level', 'surface'].forEach(function (f) { var el = root().querySelector('[data-f="' + f + '"]'); if (el && tf[f]) { el.value = tf[f]; var lb = el.parentNode.querySelector('.bt-pick-l'); if (lb) lb.textContent = f === 'level' ? M.LEVEL[tf[f]] : tf[f]; } });
  }
  // The players a bet's text names (owner, 2026-12-05): read from the text each time, so nothing extra is stored and old
  // bets get their avatar too. The names are the app's own player search (searchablePlayers), the photo its one resolver
  // (playerPhotoImg). A surname as a whole word is enough; two players sharing it: the one whose full name is written,
  // else the better ranked. At most two avatars, in the order written.
  function roster() { return typeof searchablePlayers === 'function' ? searchablePlayers() : []; }
  function nz(x) { return ' ' + String(x || '').toLowerCase().replace(/[^a-z0-9.\u00c0-\u024f]+/g, ' ').trim() + ' '; }
  function playersIn(text) {
    var t = nz(text), hits = {};
    if (t.length < 5) return [];
    roster().forEach(function (p) {
      var s = nz(p.name.replace(/^(\S+\.\s+)+/, '')); if (s.length < 5) return;
      var at = t.indexOf(s); if (at < 0) return;
      var full = t.indexOf(nz(p.name)) >= 0, rk = p.rank == null || isNaN(p.rank) ? 1e9 : p.rank, c = hits[s];
      if (!c || full > c.full || (full === c.full && rk < c.rk)) hits[s] = { p: p, at: at, full: full, rk: rk };
    });
    return Object.keys(hits).map(function (k) { return hits[k]; }).sort(function (a, b) { return a.at - b.at; }).slice(0, 2).map(function (h) { return h.p; });
  }
  // What a click on a player writes: his surname alone ("Rune", owner 2026-12-05); with a namesake in the list, the full
  // name, so the avatar stays his.
  function shortName(name) {
    var sn = name.replace(/^(\S+\.\s+)+/, '');
    return roster().filter(function (p) { return nz(p.name.replace(/^(\S+\.\s+)+/, '')) === nz(sn); }).length > 1 ? name : sn;
  }
  function avHtml(p) {
    return '<span class="psearch-av bt-av" title="' + esc(p.name) + '"><span class="psearch-av-init">' + esc(typeof playerInitials === 'function' ? playerInitials(p.name) : '') + '</span>'
      + (typeof playerPhotoImg === 'function' ? playerPhotoImg(p.key, p.name) : '') + '</span>';
  }
  function avs(text) { return playersIn(text).map(avHtml).join(''); }
  // The list under a Bet / Leg field: up to five players whose name holds the typed letters, best ranked first. A click
  // writes the name, then the member types the rest ("to win"). Once the text is more than a name, no list.
  function legMenu(i, close) {
    var el = document.getElementById('btLegMenu' + i), lg = S.form.legs[i]; if (!el || !lg) return;
    var q = String(lg.text).trim().toLowerCase(), rk = function (p) { return p.rank == null || isNaN(p.rank) ? 1e9 : p.rank; };
    var hits = q.length < 2 || close ? [] : roster().filter(function (p) { return p.name.toLowerCase().indexOf(q) >= 0; });
    if (hits.some(function (p) { return p.name.toLowerCase() === q; })) hits = [];
    hits = hits.sort(function (a, b) { return rk(a) - rk(b); }).slice(0, 5);
    el.hidden = !hits.length;
    el.innerHTML = hits.map(function (p) {
      return '<span class="bt-mrow" data-act="playerpick" data-i="' + i + '" data-name="' + esc(p.name) + '"><span class="bt-mrow-r">' + avHtml(p) + '<span>' + esc(p.name) + '</span></span><span class="bt-mrow-n">' + (rk(p) < 1e9 ? '#' + rk(p) : '') + '</span></span>';
    }).join('');
  }
  // The list under the Tournament field: up to five known names holding the typed letters, names starting with them first
  // (five rows fit inside the form card). A click writes the name and fills Level and Surface. A full known name: no list.
  function tourMenu(close) {
    var el = document.getElementById('btTourMenu'); if (!el) return;
    var q = S.form.tour.trim().toLowerCase(), cat = typeof TOURNAMENT_CATALOG === 'undefined' ? [] : TOURNAMENT_CATALOG;
    var at = function (t) { return t.name.toLowerCase().indexOf(q); };
    var hits = !q || close || cat.some(function (t) { return t.name.toLowerCase() === q; }) ? []
      : cat.filter(function (t) { return at(t) >= 0; }).sort(function (a, b) { return (at(a) > 0) - (at(b) > 0); }).slice(0, 5);
    el.hidden = !hits.length;
    el.innerHTML = hits.map(function (t) {
      var tf = factsOf(t) || {};
      return '<span class="bt-mrow" data-act="tourpick" data-name="' + esc(t.name) + '"><span>' + esc(t.name) + '</span><span class="bt-mrow-n">' + esc([M.LEVEL[tf.level] || t.category, tf.surface].filter(Boolean).join(' \u00b7 ')) + '</span></span>';
    }).join('');
  }
  function refreshLog() {
    var c = M.formCheck(S.form), o = document.getElementById('btOdds'), p = document.getElementById('btPost'), h = document.getElementById('btHint'), n = document.getElementById('btLegsNote');
    if (o) { o.textContent = c.oddsText; o.classList.toggle('is-ok', c.legsOk); }
    if (p) p.classList.toggle('is-ok', c.valid);
    if (h) { h.textContent = c.hint; h.classList.toggle('is-ok', c.valid); }
    if (n) n.textContent = M.legsNote(S.form);
    var ph = document.getElementById('btPlanHint'); if (ph) ph.outerHTML = planHint();
    var tk = document.getElementById('btTicket'); if (tk) tk.innerHTML = ticketHtml();
  }

  // ── actions: every write goes through the store, then the page re-reads it ─────────────────────────────────────
  // The 10-minute rule: a member may change or delete a bet for 10 minutes after logging it (the database rules enforce the
  // same window); the admin at any time, in edit mode.
  function fresh(id) { var r = rawOf(id); return !!r && !!r.createdAt && (SEED ? todayDate().getTime() + 12 * 3600000 : Date.now()) - Date.parse(r.createdAt) < store.WINDOW_MS; }
  function canChange(id) { return isAdmin() ? !!S.edit : fresh(id); }
  function rawOf(id) { return S.raw.find(function (r) { return r.id === id; }); }
  function saveRaw(id, patch) { var r = rawOf(id); if (!r) return; store.saveBet(Object.assign({}, r, patch)); load(); render(); }
  // Admin edit (founder 2026-12-05): the Log a bet form, filled from the bet. Saving writes over the same bet and keeps its
  // date, result, close and lock. shortcut: a bet posted before 2026-12-05 has no legOdds, so its Combination / Parlay
  // opens with the legs' odds empty and they are typed again; newer bets carry each leg's odds.
  function formOf(b) {
    var legs = b.legs > 1 ? String(b.text).split(' + ').map(function (t, i, a) { return { text: t, odds: b.legOdds && b.legOdds.length === a.length ? b.legOdds[i].toFixed(2) : '' }; }) : [{ text: b.text, odds: b.odds.toFixed(2) }];
    var mk = M.MARKETS.indexOf(b.market) >= 0, bk = M.BOOKS.indexOf(b.book) >= 0;
    return { legs: M.fitLegs(legs, b.type), tour: b.tour === DASH ? '' : b.tour, market: mk ? b.market : 'Other', marketOther: mk ? '' : b.market, level: b.level, surface: b.surface,
      book: bk ? b.book : 'Other', bookOther: bk ? '' : b.book, stake: String(b.stake), timing: b.timing, type: b.type, date: b.date };
  }
  function post() {
    var old = S.editId != null && (isAdmin() || fresh(S.editId)) ? rawOf(S.editId) : null;
    var bet = old ? M.newBet(S.form, old.bank, old.date, old.id) : M.newBet(S.form, S.bank, todayDate(), store.nextId()); if (!bet) return;
    bet.legOdds = S.form.legs.length > 1 ? S.form.legs.map(function (lg) { return parseFloat(lg.odds); }) : null;
    if (old) {
      bet = Object.assign({}, old, bet, { date: /^\d{4}-\d\d-\d\d$/.test(S.form.date) ? S.form.date : old.date, close: old.close, fair: old.fair, res: old.res, tilt: old.tilt, line: old.line });
      if (old.lockedAt && isAdmin()) store.unlockBet(old.id);
      var saved = store.saveBet(bet).ok;
      if (old.lockedAt && isAdmin()) store.lockBet(old.id);   // locked before, locked again (also when the save was refused)
      if (!saved) return;
      S.editId = null; S.form = JSON.parse(JSON.stringify(FORM0)); S.logOpen = false; load(); render(); return;
    }
    bet.date = dayKey(bet.date);
    if (!store.saveBet(bet).ok) return;
    var f = S.form;
    S.form = Object.assign({}, f, { legs: M.fitLegs([], f.type), tour: '', stake: '', marketOther: '', bookOther: '' });
    S.logOpen = false; load(); render();
  }
  function onClick(e) {
    var t = e.target.closest('[data-act]'); if (!t || !root().contains(t)) return;
    // the month pop-up: a click inside the sheet is not a click on the overlay
    if ((t.dataset.act === 'monthclose' || t.dataset.act === 'mktclose') && t.classList.contains('bt-mpop') && e.target.closest('[data-stop]')) return;
    var a = t.dataset.act, id = t.dataset.id;
    if (a === 'playerpick') {
      e.preventDefault();
      var pi = +t.dataset.i, pin = root().querySelector('[data-f="legtext"][data-i="' + pi + '"]'), ptxt = shortName(t.dataset.name) + ' ';
      S.form = Object.assign({}, S.form, { legs: S.form.legs.map(function (lg, j) { return j === pi ? Object.assign({}, lg, { text: ptxt }) : lg; }) });
      pin.value = ptxt; pin.focus(); pin.setSelectionRange(ptxt.length, ptxt.length); legMenu(pi, true); refreshLog();
    }
    else if (a === 'tourpick') { e.preventDefault(); S.form = Object.assign({}, S.form, { tour: t.dataset.name }); root().querySelector('[data-f="tour"]').value = t.dataset.name; fillTour(); tourMenu(); refreshLog(); }
    else if (a === 'bank') { S.bank = id; S.rows = M.LEDGER_ROWS; S.month = null; S.filters = NOF(); S.range = null; S.calOpen = undefined; S.openMonth = null; S.vsPlan = null; render(); }
    else if (a === 'archive') {
      e.stopPropagation();
      var bk = S.banks.find(function (b) { return b.id === id; }); store.saveBank(Object.assign({}, bk, { archived: true }));
      if (S.bank === id) { var rest = S.banks.filter(function (b) { return !b.archived && b.id !== id; }); if (rest[0]) S.bank = rest[0].id; }
      load(); render();
    }
    else if (a === 'restore') { var rb = S.banks.find(function (b) { return b.id === id; }); store.saveBank(Object.assign({}, rb, { archived: false })); load(); render(); }
    else if (a === 'delete') { if ((isAdmin() || !S.raw.some(function (x) { return x.bank === id && !fresh(x.id); })) && store.deleteBank(id).ok) { load(); render(); } }
    else if (a === 'addbank') { var nid = 'b' + Date.now(); store.saveBank({ id: nid, name: 'New bankroll ' + (S.banks.length + 1), archived: false }); S.bank = nid; S.month = null; S.filters = NOF(); S.range = null; load(); render(); }
    else if (a === 'vsplan') { S.vsPlan = t.dataset.k; render(); }
    else if (a === 'removeplan') { var cb2 = curBank(); store.saveBank(Object.assign({}, cb2, { plan: null })); load(); render(); }
    else if (a === 'useplan') { var ps = planStakeNow(); if (ps !== null) { S.form = Object.assign({}, S.form, { stake: ps.toFixed(2) }); render(); } }
    else if (a === 'dim') { S.dim = t.dataset.k; S.menu = null; render(); }
    else if (a === 'calmonth') { S.calOpen = +t.dataset.k; render(); }
    else if (a === 'openmkt') { S.openMkt = t.dataset.k; render(); }
    else if (a === 'mktclose') { S.openMkt = null; render(); }
    else if (a === 'openmonth') { S.openMonth = +t.dataset.k; render(); }
    else if (a === 'monthclose') { S.openMonth = null; render(); }
    else if (a === 'menu') { S.menu = S.menu === t.dataset.k ? null : t.dataset.k; render(); }
    else if (a === 'alltime') { S.period = S.period === 'all' ? 'season' : 'all'; S.menu = null; S.month = null; render(); }
    else if (a === 'period') { S.period = t.dataset.k; if (S.period !== 'custom') S.menu = null; S.month = null; render(); }
    else if (a === 'filter') {
      var fk = t.dataset.k, fv = t.dataset.v, cur2 = S.filters[fk], nf = Object.assign({}, S.filters);
      nf[fk] = cur2.indexOf(fv) >= 0 ? cur2.filter(function (x) { return x !== fv; }) : cur2.concat(fv); S.filters = nf; render();
    }
    else if (a === 'resetfilters') { S.filters = NOF(); S.period = 'season'; render(); }
    else if (a === 'logtoggle') { if (S.editId != null) { S.editId = null; S.form = JSON.parse(JSON.stringify(FORM0)); } S.logOpen = !S.logOpen; render(); }
    else if (a === 'editbet') { var eb = canChange(+id) && rawOf(+id); if (eb) { S.form = formOf(eb); S.editId = eb.id; S.logOpen = true; render(); root().scrollIntoView({ block: 'start' }); } }
    else if (a === 'seg') {
      var k = t.dataset.k, v = t.dataset.v; S.form = Object.assign({}, S.form); S.form[k] = v;
      if (k === 'type') S.form.legs = M.fitLegs(S.form.legs, v);
      render();
    }
    else if (a === 'addleg') { S.form = Object.assign({}, S.form, { legs: S.form.legs.concat({ text: '', odds: '' }) }); render(); }
    else if (a === 'rmleg') { var i = +t.dataset.i; S.form = Object.assign({}, S.form, { legs: S.form.legs.filter(function (x, j) { return j !== i; }) }); render(); }
    else if (a === 'post') post();
    else if (a === 'view') { S.view = t.dataset.k; render(); }
    else if (a === 'lf') { S.lf = t.dataset.k; S.rows = M.LEDGER_ROWS; render(); }
    else if (a === 'more') { S.rows += M.LEDGER_ROWS; render(); }
    else if (a === 'month') { var m = t.dataset.k === '' ? null : +t.dataset.k; S.month = S.month === m ? null : m; S.rows = M.LEDGER_ROWS; render(); }
    else if (a === 'settle') saveRaw(+id, { res: t.dataset.v });
    else if (a === 'undo') saveRaw(+id, { res: null });
    else if (a === 'lock') { store.lockBet(+id); load(); render(); }
    else if (a === 'pick') { S.pick = S.pick === t.dataset.k ? null : t.dataset.k; render(); }
    else if (a === 'pickset') { S.form = Object.assign({}, S.form); S.form[t.dataset.k] = t.dataset.v; S.pick = null; render(); }
    else if (a === 'adminedit') { S.edit = !S.edit; render(); }
    else if (a === 'unlock') { if (isAdmin()) { store.unlockBet(+id); load(); render(); } }
    // two clicks, not a browser question box: the first click arms the row, the second deletes
    else if (a === 'delbet') { if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = 'delete?'; t.title = 'Click again to delete this bet for good'; } else if (canChange(+id)) { store.deleteBet(+id); load(); render(); } }
    else if (a === 'import') { var fi = document.getElementById('btImportFile'); if (fi) fi.click(); }
  }
  function importText(text) {
    var I = window.BetTrackerImport; if (!I) return { ok: false, reason: 'no-importer' };
    var w = I.run(text, store, {}), r = w.report || {};
    // F1: no banner — the import's outcome is the return value (console path) and the bankroll strip itself
    if (w.ok) { S.bank = w.bankId; S.month = null; }
    load(); render();
    return w;
  }
  function onFile(e) {
    var t = e.target; if (!t || t.id !== 'btImportFile' || !t.files || !t.files[0]) return;
    var fr = new FileReader(); fr.onload = function () { importText(String(fr.result)); }; fr.readAsText(t.files[0]);
  }
  function onInput(e) {
    var t = e.target, f = t.dataset && t.dataset.f; if (!f || f === 'close' || !root().contains(t)) return;
    if (f === 'rangefrom' || f === 'rangeto') { if (e.type === 'change' && t.value) { S.range = Object.assign({}, S.range); S.range[f === 'rangefrom' ? 'from' : 'to'] = t.value; render(); } return; }
    if (f === 'legtext' || f === 'legodds') {
      var i = +t.dataset.i, key = f === 'legtext' ? 'text' : 'odds';
      S.form = Object.assign({}, S.form, { legs: S.form.legs.map(function (lg, j) { return j === i ? Object.assign({}, lg, (function () { var o = {}; o[key] = t.value; return o; })()) : lg; }) });
    } else { S.form = Object.assign({}, S.form); S.form[f] = t.value; }
    if (f === 'tour') { fillTour(); tourMenu(); }
    if (f === 'legtext') legMenu(+t.dataset.i);
    if (e.type === 'change' && (f === 'market' || f === 'book')) render(); else refreshLog();
  }
  // Close: a manual field until locked; CLV recomputes on blur. Empty = no close; anything not a price reverts.
  function onBlur(e) {
    var t = e.target;
    if (t.dataset && t.dataset.f === 'legtext') { var li = +t.dataset.i; setTimeout(function () { if (document.activeElement !== t) legMenu(li, true); }, 150); return; }
    if (t.dataset && t.dataset.f === 'tour') { setTimeout(function () { tourMenu(true); }, 150); return; }   // after a click on a row has landed
    if (!t.dataset || t.dataset.f !== 'close' || !root().contains(t)) return;
    var id = +t.dataset.id, r = rawOf(id); if (!r) return;
    var v = String(t.value).trim(), close = v === '' ? null : parseFloat(v.replace(',', '.'));
    if (close !== null && !(isFinite(close) && close > 1)) { render(); return; }
    if (close !== null) close = +close.toFixed(2);
    if (close === r.close) return;
    saveRaw(id, { close: close });
  }
  // Admin only (founder 2026-12-05): the dots in the header switch edit mode on (S.edit): every bet row then shows a delete cross, locked rows also "unlock".
  // A click on a "?" opens its explanation as a small box (hover still works); any other click closes it.
  function onHelp(e) {
    var q = e.target.closest && e.target.closest('.bt-q'), old = document.getElementById('btQtip'), was = old && old.btFor;
    if (old) old.remove();
    if (S.pick && !(e.target.closest && e.target.closest('.bt-pick'))) { S.pick = null; render(); }
    if (!q || was === q || !root().contains(q)) return;
    var b = q.getBoundingClientRect(), m = document.createElement('div'); m.id = 'btQtip'; m.className = 'bt-menu bt-qtip'; m.btFor = q; m.textContent = q.title;
    m.style.left = Math.max(8, Math.min(b.left - 12, window.innerWidth - 288)) + 'px'; m.style.top = (b.bottom + 6) + 'px';
    root().appendChild(m);
  }
  function onKey(e) { var t = e.target; if (e.key === 'Enter' && t.dataset && t.dataset.f === 'close') t.blur(); }
  // F4 (Michael's unlock — the reference has no key handling): Escape closes what is open, through the site's one Escape
  // handler (esc-nav.js: a page registers its layers, it never binds its own key listener). One press closes one
  // layer, the topmost first: a menu (Period, Filters, the cut), a planner day's pop-up, the month / market pop-up,
  // then the Log-a-bet panel.
  (window.sfEscLayers = window.sfEscLayers || []).push(
    { id: 'bt-menu', z: 90, isOpen: function () { return active && !!(S.menu || S.pick); }, close: function () { S.menu = null; S.pick = null; render(); } },
    { id: 'bt-day-pop', z: 100, isOpen: function () { return active && !!(root() && root().querySelector('.bt-pday.is-hov')); }, close: clearDayHov },
    { id: 'bt-month-pop', z: 74, isOpen: function () { return active && S.openMonth !== null; }, close: function () { S.openMonth = null; render(); } },
    { id: 'bt-mkt-pop', z: 74, isOpen: function () { return active && !!S.openMkt; }, close: function () { S.openMkt = null; render(); } },
    { id: 'bt-log', z: 72, isOpen: function () { return active && S.logOpen; }, close: function () { S.logOpen = false; render(); } });
  function wire() {
    if (wired) return; var el = root(); if (!el) return; wired = true;
    el.addEventListener('click', onClick);
    document.addEventListener('click', onHelp); window.addEventListener('scroll', function () { var m = document.getElementById('btQtip'); if (m) m.remove(); }, true);
    // a press on a row of a field's list must not take the cursor out of the field: the list would close before the click lands
    el.addEventListener('mousedown', function (e) { if (e.target.closest('.bt-tourmenu')) e.preventDefault(); });
    el.addEventListener('input', onInput);
    el.addEventListener('change', onInput);
    el.addEventListener('change', onFile);
    el.addEventListener('focusout', onBlur);
    el.addEventListener('keydown', onKey);
    el.addEventListener('mousemove', onCurveMove);
    el.addEventListener('mouseover', onDayOver);
    el.addEventListener('mouseout', onDayOut);
    el.addEventListener('mouseleave', onCurveLeave, true);
  }

  function setActive(on) { active = !!on; if (!active) return; if (SEED && !seedReady) return seedStore(function () { setActive(active); }); wire(); load(); render(); }
  // #tracker — the page's deep link, the way Picks keeps #picks
  function applyHash() {
    if (location.hash !== '#tracker') return;
    if (typeof sfActivateTabRaw === 'function') sfActivateTabRaw('tracker', '#tracker');   // eslint-disable-line no-undef
    else { document.querySelectorAll('.tabpage').forEach(function (p) { p.classList.toggle('active', p.dataset.page === 'tracker'); }); setActive(true); }
  }
  // Settling or undoing re-renders the whole page (saveRaw → render), so the hero recomputes at once.
  window.TrackerPage = { setActive: setActive, render: render, reload: function () { if (active) { load(); render(); } }, _state: S, importText: importText,
    removeImport: function () { var w = store.removeImport('bet-analytix', 'bet-analytix'); load(); render(); return w; } };
  applyHash();
})();
