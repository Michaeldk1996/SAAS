// TEN-332 — every check in test-ten332-tournament.mjs must FAIL when the behaviour it locks is reverted. Each mutant is
// applied to a copy of bsp-consult-dashboard.html (TEN332_HTML) or player-profile-v2.js (TEN332_PP2) and the suite is run
// against it; a mutant that leaves the suite green is a vacuous test and fails this runner. Anchors must occur exactly once.
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
// Match analysis rebuild (2026-11-23): the tab renderer is maTournamentV2 in match-analysis-v2.js (mutants tagged 'ma2').
// Dropped with the rebuild: the old reading-paragraph / Q11-empty-block mutants (the 2026-11-23 design supplies the copy:
// the read is speedDescription, its own mutant below), 'Q2: an area fill under the trend' (the design draws one: founder
// conflict list, design kept meanwhile), 'Q2: the trend guides dropped' (the design draws no guides).
const FILES = { html: 'bsp-consult-dashboard.html', pp2: 'player-profile-v2.js', ma2: 'match-analysis-v2.js' };
const ENV = { html: 'TEN332_HTML', pp2: 'TEN332_PP2', ma2: 'TEN332_MA2' };
const MUTANTS = [
  ['N6: a synthesised Withdrawal edition renders', "function trEditionsOf(hist){ return ((hist && hist.years) || []).filter(y => !y.withdrew); }", "function trEditionsOf(hist){ return ((hist && hist.years) || []); }"],
  ['result: a won final not "Won"', "    else if (last.won && lastRd === 'F') result = 'Won';", "    else if (false) result = 'Won';"],
  ['result: an in-progress edition labelled by its last round', "    else if (String(y.year) === mYear) result = 'In progress';", "    else if (String(y.year) === mYear && !m.finalScore) result = 'In progress';"],
  ['2026-10-22: trRowOf classifies a flagged walkover as a retirement again', "  if (isWo){ r.wo = true; r.ret = false; r.retSettle = false;", "  if (isWo){ r.wo = false; r.ret = true; r.retSettle = true;"],
  ["join: the season + opponent fallback takes another event's row", "      && trSameEvent(c.tournament, names)\n", ""],
  ['rows: group meta loses the W–L', "e.rows.length ? e.result + ' · ' + e.won + '–' + e.lost : 'Withdrawal'", "e.rows.length ? e.result : 'Withdrawal'", 'ma2'],
  ['gate: the W–L % ungated (0% at n 0, % below n 5)', "pct = !P.n ? 'no matches' : g === 'nopct' ?", "pct = false ? 'no matches' : false ?", 'ma2'],
  ["sets: a retirement's unfinished set counted", "  eds.forEach(e => e.rows.forEach(r => { if (r.pS != null && !r.wo){ sW += r.pS; sT += r.pS + r.oS; } }));", "  eds.forEach(e => e.rows.forEach(r => { if (r.sets){ sW += r.sets.filter(x => x[0] > x[1]).length; sT += r.sets.length; } else if (r.pS != null){ sW += r.pS; sT += r.pS + r.oS; } }));"],
  ['best: an in-progress edition counts as a result', "    const code = e.result === 'Won' ? 'Won' : e.rows.length && !e.rows[0].won ? e.rows[0].round : null;", "    const code = e.result === 'Won' ? 'Won' : e.rows.length ? e.rows[0].round : null;"],
  ['backing: Pinnacle only (the Bet365 fallback dropped)', "  const priced = core ? all.filter(core.inWinner) : [];", "  const priced = core ? all.filter(r => core.inWinner(r) && r.book === 'P') : [];"],
  ['backing: a retirement not settled at the close', "  const priced = core ? all.filter(core.inWinner) : [];", "  const priced = core ? all.filter(r => core.inWinner(r) && !r.ret) : [];"],
  ['vm: implied rate not de-vigged', "  const exp = priced.reduce((s, r) => s + (1 / r.price) / ((1 / r.price) + (1 / r.oppPrice)), 0);", "  const exp = priced.reduce((s, r) => s + (1 / r.price), 0);"],
  ['backing: the TEN-325 note dropped', "      + ' ' + esc(core ? core.RET_SETTLE_NOTE : '') + '</span>';", "      + '</span>';", 'ma2'],
  ["N4: the design's AS cut-offs back", "speedV.toFixed(2) + (cs && cs.category ? bandW(cs.category) : '')", "speedV.toFixed(2) + bandW(speedV < 0.9 ? 'Slow' : speedV < 1.15 ? 'Medium' : 'Fast')", 'ma2'],
  // owner 2026-12-06: the head card's band word, the list on the Meetings pattern, returns in %
  ['head: the band word back in the figure\'s font with a "·"', "speedV.toFixed(2) + (cs && cs.category ? bandW(cs.category) : '')", "speedV.toFixed(2) + (cs && cs.category ? ' · ' + esc(cs.category) : '')", 'ma2'],
  ['list: the commas back in a score', "String(fhH2hSetScores(r)).split(', ').map((x, j, a) => '<span style=\"white-space:nowrap;\">' + esc(x) + '</span>').join(' ')", "String(fhH2hSetScores(r)).split(', ').map((x, j, a) => '<span style=\"white-space:nowrap;\">' + esc(x) + '</span>').join(', ')", 'ma2'],
  ['list: the W / L letter dropped', "+ (r.wo ? '<span></span>' : meRes(!!r.won))\n          + '<span title=\"' + esc(r.opp || '')", "+ '<span></span>'\n          + '<span title=\"' + esc(r.opp || '')", 'ma2'],
  ["list: the loser's price bold", "position:relative; justify-self:start; ' + MONO + ' font-size:11.5px; font-weight:' + (r.won ? 700 : 400) + '; color:' + (r.price == null ?", "position:relative; justify-self:start; ' + MONO + ' font-size:11.5px; font-weight:' + (r.won ? 400 : 700) + '; color:' + (r.price == null ?", 'ma2'],
  ['list: a rule over every edition head', "gap:9px; padding:10px 10px 4px; min-width:0;\"><span style=\"font-size:12.5px; font-weight:700; color:var(--ma2-text); white-space:nowrap;\">' + esc(evName + ' ' + e.year)", "gap:9px; padding:10px 10px 4px; min-width:0; border-top:1px solid ' + W(6) + ';\"><span style=\"font-size:12.5px; font-weight:700; color:var(--ma2-text); white-space:nowrap;\">' + esc(evName + ' ' + e.year)", 'ma2'],
  ['Backing: the tab tile back in units', "tile('Backing', np ? signed(P.units, 1) + '%' : DASH,", "tile('Backing', np ? signed(P.units, 1) + 'u' : DASH,", 'ma2'],
  ['Backing: the profile figure back in units', "unitsTxt: n ? meSg(P.units, 1, '%') : null,", "unitsTxt: n ? meSg(P.units, 1, 'u') : null,"],
  ['TEN-321: Roland Garros dash loses its reason', "function trSpeedNote(m){ return trIsRG(m) ? TR_RG_NOTE : TR_NO_SPEED; }", "function trSpeedNote(m){ return TR_NO_SPEED; }"],
  ['trend: an empty season on the axis', "v: cs && cs['as' + y] != null ? +cs['as' + y] : null })).filter(p => p.v != null)", "v: cs && cs['as' + y] != null ? +cs['as' + y] : null }))", 'ma2'],
  ['Q11: the court read back on placeholder copy', "const note = cs && cs.category && typeof speedDescription === 'function' ? speedDescription(", "const note = cs && cs.category && typeof speedDescription === 'function' ? 'Read the records below with that in mind.' || speedDescription(", 'ma2'],
  ['trend: a missing season joined into the line', "if (!i || +p.yr - +pts[i - 1].yr > 1) segs.push([]);", "if (!i) segs.push([]);", 'ma2'],
  ['vm: the vs market line dropped', "const vmTxt = np >= TR_VS_MKT_MIN && P.vm != null ?", "const vmTxt = false ?", 'ma2'],
  ['TEN-402 r2: the after-archive count dropped from the Backing hover', "(nAfter ? ' ' + nAfter + ' after its last match", "(false ? ' ' + nAfter + ' after its last match", 'ma2'],
  ['review: the B line dropped', "((n => n ? '<div class=\"tr-srcline\"", "((n => false ? '<div class=\"tr-srcline\"", 'ma2'],
  ['fix 1: Last played back on the newest edition, rows or not', "const lpx = trLastPlayed(P),", "const lpx = P.eds.length ? { year: P.eds.reduce((b, e) => (!b || +e.year > +b.year ? e : b), null).year, row: P.eds.reduce((b, e) => (!b || +e.year > +b.year ? e : b), null).rows[0] } : null,", 'ma2'],
  ['trend: the delta claims seven years', "' over ' + yrs + ' yr' + (yrs === 1 ? '' : 's')", "' over 7 yrs'", 'ma2'],
  ['ROI: a card clickable with no archive names', "openable = !!(mkt && mkt.archiveNames && mkt.archiveNames.length)", "openable = !!mkt", 'ma2'],
  ['ROI: a small-n yield in full colour', "(!has ? 'var(--ma2-quiet)' : g === 'small' ? 'var(--ma2-grey)' : 'var(--ma2-text)')", "(!has ? 'var(--ma2-quiet)' : 'var(--ma2-text)')", 'ma2'],
  ['DoD 8: a row stops opening the sheet', "(r.wo ? '' : ' onclick=\"fhOpenSheet(\\'' + esc(r.mid) + '\\')\" title=\"Open the match statistics\"')", "(r.wo ? '' : ' title=\"Open the match statistics\"')", 'ma2'],
  ['DoD 8: a tab-local row renderer again', "function trRowData(r){", "function atournMatchRowHtml(x){ return ''; }\nfunction trRowData(r){"],
  ['more: "1 earlier editions"', "' earlier ' + unit[rest === 1 ? 0 : 1]", "' earlier ' + unit[1]", 'ma2'],
  ['Q8: the profile reads the market-edge shard\'s attribution', "      var bk = typeof window.trProfileBacking === 'function' ? window.trProfileBacking(p.key, p.name, t) : null;", "      var bk = (function () { var mk = marketFor(p.key), jj = tournJoin(p), u = 0, k = 0;\n        ((mk && mk.matches) || []).forEach(function (r) { if (r.inBasis && r.pl != null && isFinite(r.pl) && (jj.alias[r.event] || r.event) === t.name) { u += r.pl; k++; } });\n        return { n: k, units: u, unitsTxt: k ? signed(u, 1, 'u') : null, vmTxt: null, nb: 0, small: false }; })();", 'pp2'],
  ['Q8: two meetings in one edition left unresolved', "      if (c.length > 1) c = c.filter(r => fhRoundCode(r.round, false) === x.round);   // two meetings in one edition: the round decides\n", ''],
  ['Q8: the voted event-name aliases dropped', "  const names = [clean].concat(trArchiveNames(mk), al[clean] || []);", "  const names = [clean].concat(trArchiveNames(mk));"],
  ['TEN-402: the alias vote ignores the tournament-history shard cache (Head to Head resolves fewer rows than the profile)', "    || (typeof _tourHistShards === 'object' && Array.isArray(_tourHistShards[k]) ? _tourHistShards[k] : null) || [];", "    || [];"],
  ['2026-10-17 item 1: the closes tabs no longer take the Database price', "  if (!r.wo && typeof sfDbPxRows === 'function'){   // founder ruling 2026-10-18 (item 3): every level, qualifying included", "  if (false){"],
  // 'TEN-402: the profile back on the closes join' retired 2026-10-17: an EQUIVALENT mutant since founder ruling item 1 —
  // trRowOf hands meRowFromCareer no closes (cl = null) and meRowFromCareer prices every row the Database join holds
  // (sfDbPxRows), so dropping the px step changes no output. The suite's 'M. N' row (closes only, no Database row) pins it.
  ['TEN-402: the flagged retirements dropped from the join', '    var rows = base.rows.concat(rr, tr, xr), names = nm.names.concat(rn, tn, xn);', '    var rows = base.rows.concat(tr, xr), names = nm.names.concat(tn, xn);'],
  ["TEN-402: the profile rows' H / A back on the market shard", '          price: jp && jp.price != null ? jp.price : null,', '          price: x.price != null ? x.price : null,', 'pp2'],
  ['TEN-402: the model never waits for the Database rows', "  if (!(k in _careerHistoryShards) || _sfDbJoinSt !== 'ready') return null;", '  if (!(k in _careerHistoryShards)) return null;'],
  ['Q8: a failed load reads "loading prices" forever', "        : t.backingFailed\n          ? BACKING_FAIL_TXT\n          : t.vmTxt", "        : t.vmTxt", 'pp2'],
  ['Q9 (tab): the hold cell dropped from the header', "['Hold rate', trHoldHtml(m, 'tr-hold')], ", "", 'ma2'],
  ['Q9 (tab): the tooltip loses n', "(n = ${fmt(H.n)}), both players,", "both players,"],
];
// TEN-402 r2 (founder card 7bc622d5, 2026-10-09): the Match analysis Tournament tab on the ONE Database join
MUTANTS.push(
  ['TEN-402 r2: the tab off the Database join', "  const P = trModelOf(hist, Object.assign({}, d, { ch: (d && d.ch) || null, cl: null, px: trDbJoinPx(name, ch) })", "  const P = trModelOf(hist, Object.assign({}, d, { ch: (d && d.ch) || null, px: null })"],
  ['TEN-402 r2: the tab waits on nothing (state ignores the Database rows)', "_sfDbJoinSt === 'ready' ? 'ready' : _sfDbJoinSt === 'failed' ? 'failed' : 'loading';", "'ready';"],
  ['TEN-402 r2: a failed Database load reads "loading prices" forever', "_sfDbJoinSt === 'failed' ? 'failed' : 'loading';", "'loading';"],
  ['TEN-402 r2: pending price cells print a dash', "const px = v => r.pxPend ? '' : v == null ? DASH : fhOdd(v)", "const px = v => v == null ? DASH : fhOdd(v)", 'ma2'],
  ['TEN-402 r2: the after-archive reason dropped', "  if (r.pxAfter) return trPxAfterTitle();", "  if (false) return trPxAfterTitle();"],
  ['TEN-402 r2: the tab never loads the Database rows', "  if (_sfDbJoinSt !== 'ready') loads.push(sfDbJoinLoad().catch(() => null).then(paint));\n", ''],
  ['TEN-402 r2: the tab fetches the closes shard again', "    loads.push(Promise.resolve(loadCareerHistory(key)).then(ch => {", "    loads.push(Promise.all([loadCareerHistory(key), fhLoadCloses(key)]).then(([ch]) => {"],
  ["TEN-402 r2: a joined row meets the join on the history's match day", "date: r.wo ? null : (r.chDate || r.date), won: r.won,", "date: r.wo ? null : r.date, won: r.won,"],
  ['2026-10-22: a walkover row meets the join on its date (and takes a price)', "date: r.wo ? null : (r.chDate || r.date), won: r.won,", "date: (r.chDate || r.date), won: r.won,"],
);
MUTANTS.push(
  ['Q2: the court-speed gradient back', "border-radius:3px; background:' + W(7) + '; margin-top:20px;", "border-radius:3px; background:linear-gradient(90deg,var(--inner),var(--bar)); margin-top:20px;", 'ma2'],
);
MUTANTS.push(   // option A (founder 2026-10-21): Form and Tournament show the record's corrections
  ["optA: Form ignores the record's result", "'won' in d ? { won: !!d.won } : null, d.surface", "null, d.surface"],
  ["optA: Form ignores the record's surface", "d.surface ? { surface: d.surface } : null);", "null);"],
  ['optA: the career fallback loses its index', "eventKey: x.eventKey, ci }));", "eventKey: x.eventKey }));"],
  ['optA: Form shows the feed rows', "rows.map(x => fhRecordRow(fix[i], x))", "rows"],
  ['optA: Form does not load the records', "ch(m.p2Key), rec(m.p1Key), rec(m.p2Key)]);", "ch(m.p2Key)]);"],
  ['optA: Form never retries a missing record', "(!m._fhFormSrc[i] || !fix[i])", "!m._fhFormSrc[i]"],
  ['optA: the scramble guard dropped', "if (i == null || !fix.rows[i] || !!fix.rows[i].won !== !!won) return null;", "if (i == null || !fix.rows[i]) return null;"],
  ["optA: a Tournament row ignores the record", "if (fx && 'won' in fx && !!fx.won !== r.won){", "if (false){"],
  ["optA: the edition W–L does not move", "won: y.won + flip, lost: y.lost - flip", "won: y.won, lost: y.lost"],
  ['optA: Key factors without the record', "{ ch: null, cl: null, fix: recordFixFor(i ? m.p2Key : m.p1Key) }", "null", 'ma2'],
  ['optA: a side ready without its record', "ok = String(key) in _careerHistoryShards && !!fix;", "ok = String(key) in _careerHistoryShards;"],
  ['optA: no event-key lookup', "if (c && c.eventKey != null && over.has(i)) byEk.set(String(c.eventKey), i);", ""],
);
const SUITES = ['test-ten332-tournament.mjs'];
const run = env => spawnSync(process.execPath, ['--test', ...SUITES.map(f => path.join(ROOT, f))], { env: Object.assign({}, process.env, env || {}), encoding: 'utf8' });
if (run().status !== 0) { console.error('✖ the suite is red on the unmutated page — mutants are meaningless'); process.exit(1); }
console.log('✔ control: the unmutated page passes');
let survived = 0;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ten332-mut-'));
for (const [name, from, to, which] of MUTANTS) {
  const k = which || 'html', src = fs.readFileSync(path.join(ROOT, FILES[k]), 'utf8');
  if (src.split(from).length !== 2) { console.error(`✖ anchor not found exactly once: ${name}`); survived++; continue; }
  const file = path.join(dir, 'm-' + k);
  fs.writeFileSync(file, src.replace(from, to));
  if (run({ [ENV[k]]: file }).status === 0) { console.error(`✖ SURVIVED: ${name}`); survived++; } else console.log(`✔ caught: ${name}`);
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(`mutants: ${MUTANTS.length - survived} caught, ${survived} survived`);
process.exit(survived ? 1 : 0);
