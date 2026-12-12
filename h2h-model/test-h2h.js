'use strict';
const path=require('path');
const HM=__dirname;
const { h2h, setDominance, winnerUE }=require(path.join(HM,'adjustments'));
const cfg=require(path.join(HM,'config'));
const MAG=cfg.adjustments.h2h.maxMagnitude; // 0.025
const NOW='2026-07-25';
// helper: build a ctx with meetings
function ctx(surface, meetings){ return { surface, match:{ date:NOW, h2h:{ matches:meetings } } }; }
function meet(yearsAgo, surface, p1Won, result){
  const d=new Date(Date.parse(NOW)-yearsAgo*365.25*864e5).toISOString().slice(0,10);
  return { date:d, surface, p1Won, result };
}
let pass=0, fail=0;
function ok(name, cond, got){ if(cond){pass++; console.log('  ✓',name);} else {fail++; console.log('  ✗',name,'| got:',got);} }
const near=(a,b,e=1e-6)=>Math.abs(a-b)<=e;

console.log('=== setDominance ===');
ok('2-0 straight=1.0', setDominance('2 - 0',cfg.adjustments.h2h.dominance)===1.0);
ok('3-0 straight=1.0', setDominance('3 - 0',cfg.adjustments.h2h.dominance)===1.0);
ok('2-1 competitive=0.6', setDominance('2 - 1',cfg.adjustments.h2h.dominance)===0.6);
ok('3-2 competitive=0.6', setDominance('3 - 2',cfg.adjustments.h2h.dominance)===0.6);
ok('unparseable=0.7', setDominance('W/O',cfg.adjustments.h2h.dominance)===0.7);
// Bo5 win-in-four: 3-1 is its own tier at 0.8, strictly between straight & deciding.
const _D=cfg.adjustments.h2h.dominance;
const _straight=setDominance('3 - 0',_D), _oneDrop=setDominance('3 - 1',_D), _decide=setDominance('3 - 2',_D);
ok('3-1 win-in-four=0.8', _oneDrop===0.8, _oneDrop);
ok('3-1 sits between straight(1.0) and deciding(0.6)', _straight>_oneDrop && _oneDrop>_decide, `${_straight} > ${_oneDrop} > ${_decide}`);

console.log('=== hide + balanced ===');
ok('0 meetings => hidden', h2h(ctx('Clay',[])).hidden===true);
const bal=h2h(ctx('Clay',[meet(1,'Clay',true,'2 - 0'),meet(1,'Clay',false,'2 - 0')]));
ok('balanced 1-1 straight => applied & signal 0', bal.applied===true && near(bal.signal,0), bal.signal);

console.log('=== Tier 1: 8 same-surface recent straight-set sweeps => full magnitude ===');
const t1meet=Array.from({length:8},()=>meet(1,'Clay',true,'2 - 0'));
const t1=h2h(ctx('Clay',t1meet));
ok('tier1 detail', /tier 1/.test(t1.detail), t1.detail);
ok('tier1 signal=1.0 (dominAvg1 * t1mult1)', near(t1.signal,1.0), t1.signal);
ok('tier1 deltaP1=+2.5pp (full mag)', near(t1.deltaP1,MAG), t1.deltaP1);
ok('tier1 conf=high', t1.confidence==='high');

console.log('=== Tier 1 dominance: straight vs deciding sweeps ===');
const t1dec=h2h(ctx('Clay',Array.from({length:8},()=>meet(1,'Clay',true,'2 - 1'))));
ok('all-deciding wins signal=0.6', near(t1dec.signal,0.6), t1dec.signal);
ok('deciding deltaP1=0.6*2.5=1.5pp', near(t1dec.deltaP1,0.6*MAG), t1dec.deltaP1);

console.log('=== Tier 1 dominance: 3-1 win-in-four sits between straight & deciding ===');
const t1odWin=h2h(ctx('Clay',Array.from({length:8},()=>meet(1,'Clay',true,'3 - 1'))));
ok('all 3-1 wins signal=0.8', near(t1odWin.signal,0.8), t1odWin.signal);
ok('3-1 deltaP1=0.8*2.5=2.0pp', near(t1odWin.deltaP1,0.8*MAG), t1odWin.deltaP1);
ok('3-1 signal between straight(1.0) & deciding(0.6)', t1.signal>t1odWin.signal && t1odWin.signal>t1dec.signal, `${t1.signal}>${t1odWin.signal}>${t1dec.signal}`);

console.log('=== Loss dominance ordering: 0-3 stronger negative than 1-3 than 2-3 ===');
const lStraight=h2h(ctx('Clay',Array.from({length:8},()=>meet(1,'Clay',false,'3 - 0')))).signal; // -1.0
const lOneDrop =h2h(ctx('Clay',Array.from({length:8},()=>meet(1,'Clay',false,'3 - 1')))).signal; // -0.8
const lDecide  =h2h(ctx('Clay',Array.from({length:8},()=>meet(1,'Clay',false,'3 - 2')))).signal; // -0.6
ok('1-3 loss=-0.8', near(lOneDrop,-0.8), lOneDrop);
ok('0-3 < 1-3 < 2-3 (more negative = stronger)', lStraight<lOneDrop && lOneDrop<lDecide, `${lStraight} < ${lOneDrop} < ${lDecide}`);

console.log('=== Tier 2: 4 same-surface recent straight wins (N_eff=4) => 45% mag ===');
const t2=h2h(ctx('Clay',Array.from({length:4},()=>meet(1,'Clay',true,'2 - 0'))));
ok('tier2 detail', /tier 2/.test(t2.detail), t2.detail);
ok('tier2 signal=0.45', near(t2.signal,0.45), t2.signal);
ok('tier2 deltaP1=0.45*2.5=1.125pp (round4)', near(t2.deltaP1,0.45*MAG,1e-4), t2.deltaP1);

console.log('=== Surface filter: 8 DIFFERENT-surface recent straight wins => N_eff=8*0.25=2 => Tier 3 ===');
const sf=h2h(ctx('Clay',Array.from({length:8},()=>meet(1,'Hard',true,'2 - 0'))));
ok('diff-surface drops to tier 3 (N_eff=2)', /tier 3/.test(sf.detail), sf.detail);

console.log('=== Recency filter: 8 same-surface OLD(>4y) straight wins => N_eff=8*0.2=1.6 => Tier 3 ===');
const rf=h2h(ctx('Clay',Array.from({length:8},()=>meet(6,'Clay',true,'2 - 0'))));
ok('old meetings drop to tier 3 (N_eff=1.6)', /tier 3/.test(rf.detail), rf.detail);

console.log('=== Loss sign: straight-set losses => negative signal toward p2 ===');
const loss=h2h(ctx('Clay',Array.from({length:8},()=>meet(1,'Clay',false,'2 - 0'))));
ok('straight losses signal=-1.0 dir p2', near(loss.signal,-1.0) && loss.direction==='p2', loss.signal+'/'+loss.direction);

// ---- Layer #8: archetype-relative W/UE (winnerUE) ------------------------
// Baseline (mcp-archetype-baseline.json): counter_puncher wuRatio 0.822,
// big_server 1.131. Signal = clamp((r1/base1 - r2/base2) / 0.30, -1, 1).
console.log('=== winnerUE (layer #8) ===');
const WMAG=cfg.adjustments.winnerUE.maxMagnitude; // 0.02
function wctx(p1,p2){ return { p1, p2 }; }
function player(primary, wue){ return { style: primary?{ primary }:null, profile: wue?{ wue }:null }; }
function wue(ratio, source='api-tennis', matches=5){ return { winnersRate:0.18, unforcedRate:ratio?0.18/ratio:0.18, ratio, matches, source }; }

// Self-hide: either player missing wue => un-applied, NOT gated (display filter drops it).
const noData=winnerUE(wctx(player('big_server',null), player('counter_puncher',wue(1.0))));
ok('missing wue => applied:false', noData.applied===false, noData.applied);
ok('missing wue => NOT gated (self-hide, not dimmed row)', noData.gated===false, noData.gated);
const bothMissing=winnerUE(wctx(player('big_server',null), player('counter_puncher',null)));
ok('both missing => applied:false', bothMissing.applied===false, bothMissing.applied);

// Same archetype, p1 has the higher raw ratio => signal toward p1.
const p1Better=winnerUE(wctx(player('solid_baseliner',wue(1.10)), player('solid_baseliner',wue(0.90))));
ok('same archetype, higher ratio => dir p1', p1Better.applied===true && p1Better.direction==='p1', p1Better.direction);
ok('signal magnitude within [-1,1]', p1Better.signal>0 && p1Better.signal<=1, p1Better.signal);
ok('deltaP1 = signal*0.02', near(p1Better.deltaP1, p1Better.signal*WMAG, 1e-4), p1Better.deltaP1);

// Archetype normalisation: a counter-puncher at ratio 1.0 (norm 0.822) is
// OVER-performing its style more than a big-server at 1.0 (norm 1.131), so the
// counter-puncher should read as the aggressive one relative to expectation.
const cp=winnerUE(wctx(player('counter_puncher',wue(1.0)), player('big_server',wue(1.0))));
ok('equal raw ratio but CP over-performs its archetype => dir p1', cp.direction==='p1', cp.direction+' sig '+cp.signal);
// Sanity: flip the archetypes, sign flips.
const cpFlip=winnerUE(wctx(player('big_server',wue(1.0)), player('counter_puncher',wue(1.0))));
ok('archetype swap flips the sign', near(cpFlip.signal,-cp.signal,1e-6), `${cp.signal} vs ${cpFlip.signal}`);

// Symmetric equal-relative players => signal 0 => self-hidden (applied:false).
const even=winnerUE(wctx(player('counter_puncher',wue(0.822)), player('big_server',wue(1.131))));
ok('both exactly at archetype norm => signal 0 => applied:false', even.applied===false && near(even.signal,0), even.signal);

// Unknown style falls back to tour ratio, still fires (no crash).
const noStyle=winnerUE(wctx(player(null,wue(1.2)), player(null,wue(0.8))));
ok('unknown archetype => tour-ratio fallback, still applies dir p1', noStyle.applied===true && noStyle.direction==='p1', noStyle.direction);

// Source note surfaces in detail (mixed sources shown honestly).
const mixed=winnerUE(wctx(player('big_server',wue(1.2,'api-tennis')), player('big_server',wue(0.9,'ATP_Entry_OCR'))));
ok('mixed sources noted in detail', /api-tennis\/ATP_Entry_OCR/.test(mixed.detail), mixed.detail);

// =========================================================================
// #9 in-tournament serve tier (TEN-29)
// =========================================================================
console.log('=== in-tournament serve tier (#9 top tier) ===');
const { inTournamentServeDelta, serveSharedRow } = require(path.join(HM,'adjustments'));
const SITC = cfg.adjustments.serve.inTournament;

// serveSharedRow sums the 3 observed serve components; null if any missing.
ok('serveSharedRow sums 3 comps', serveSharedRow({firstInPct:60,firstWonPct:72,secondWonPct:52})===184);
ok('serveSharedRow null when a comp missing', serveSharedRow({firstInPct:60,firstWonPct:72})===null);

// Synthetic splits: season blend of the 3 shared comps = last52*0.6 + career*0.4.
// last52 clay shared = 60+72+52=184, career clay shared = 55+70+50=175 => blend 180.4.
const splits = { last52:{ Clay:{firstInPct:60,firstWonPct:72,secondWonPct:52} },
                 career:{ Clay:{firstInPct:55,firstWonPct:70,secondWonPct:50} } };
// progression: player served BETTER this event (shared avg 60+80+60=200 over 1 round).
function progCtx(rounds){ return { match:{ tour:'ATP Estoril' },
  progression:{ tournaments:{ Estoril:{ players:[{ playerKey:'358', rounds }] } } } }; }
const pObj = { numericKey:'358' };
const hotRounds=[{round:'R1',metrics:{firstServePct:60,firstServeWonPct:80,secondServeWonPct:60}}];
const hot = inTournamentServeDelta(progCtx(hotRounds), pObj, splits, 'Clay', 'Best of 3');
ok('fires with a completed round', hot!==null && hot.n===1, hot);
ok('this-event avg = 200', hot && hot.itShared===200, hot && hot.itShared);
ok('season blend = 180.4', hot && Math.abs(hot.seasonShared-180.4)<1e-6, hot && hot.seasonShared);
ok('nudge = weight*(200-180.4)', hot && near(hot.nudge, SITC.weight*(200-180.4)), hot && hot.nudge);
ok('positive nudge when serving hot', hot && hot.nudge>0, hot && hot.nudge);

// Self-hide at R1 / off-progression: no rounds, no tournament, unknown player.
ok('self-hide when no completed rounds (R1)', inTournamentServeDelta(progCtx([]), pObj, splits, 'Clay','Best of 3')===null);
ok('self-hide off-progression tournament',
   inTournamentServeDelta({match:{tour:'ATP Washington'},progression:{tournaments:{Estoril:{players:[]}}}}, pObj, splits,'Clay','Best of 3')===null);
ok('self-hide when player absent from event',
   inTournamentServeDelta(progCtx(hotRounds), {numericKey:'999'}, splits,'Clay','Best of 3')===null);
ok('self-hide with no season baseline', inTournamentServeDelta(progCtx(hotRounds), pObj, {}, 'Clay','Best of 3')===null);

// Bound: an absurd hot round is capped at maxDeltaPP.
const insane=[{round:'R1',metrics:{firstServePct:100,firstServeWonPct:100,secondServeWonPct:100}}];
const capped=inTournamentServeDelta(progCtx(insane), pObj, splits,'Clay','Best of 3');
ok('nudge capped at maxDeltaPP', capped && Math.abs(capped.nudge)<=SITC.maxDeltaPP+1e-9, capped && capped.nudge);

// Cold event => negative nudge (favours the opponent).
const coldRounds=[{round:'R1',metrics:{firstServePct:40,firstServeWonPct:50,secondServeWonPct:40}}];
const cold=inTournamentServeDelta(progCtx(coldRounds), pObj, splits,'Clay','Best of 3');
ok('negative nudge when serving cold', cold && cold.nudge<0, cold && cold.nudge);

// Multi-round average.
const twoR=[{round:'R1',metrics:{firstServePct:60,firstServeWonPct:80,secondServeWonPct:60}},
            {round:'R2',metrics:{firstServePct:60,firstServeWonPct:60,secondServeWonPct:40}}];
const avg=inTournamentServeDelta(progCtx(twoR), pObj, splits,'Clay','Best of 3');
ok('averages across completed rounds (n=2, avg 180)', avg && avg.n===2 && avg.itShared===180, avg);

// Backward compatibility: with NO hold/ace/df counts in progression (today's
// snapshot), the three new components self-hide and the tier reduces EXACTLY to
// the prior 3-comp nudge.
ok('no new components without serve counts', hot.components===0 && near(hot.nudge, SITC.weight*(200-180.4)), hot);

// -------- upgraded 6-component serve tier (hold% / ace% / df%) --------
// TEN-345: the block runs on BOTH serve formulas. 'house' (live) compares aces / DFs PER MATCH against
// career-splits acesPM / dfPM; 'legacy' (the one-line rollback) compares ace% / DF% of service points
// against aPct / dfPct. The fixtures carry the same numbers under each formula's field names, so every
// expectation below holds on both.
function withServeFormula(f, fn){ const c=cfg.adjustments.serve, was=c.ratingFormula; c.ratingFormula=f; try{ return fn(); } finally { c.ratingFormula=was; } }
for (const f of ['house','legacy']) withServeFormula(f, () => {
// Season baselines now include hold + ace + df. Blends (0.6*last52+0.4*career):
// hold 0.6*80+0.4*75=78 ; ace 0.6*8+0.4*6=7.2 ; df 0.6*4+0.4*5=4.4 ; shared 180.4.
const ad = (a, d) => f==='house' ? { acesPM:a, dfPM:d } : { aPct:a, dfPct:d };
const splits6 = {
  last52:{ Clay:Object.assign({firstInPct:60,firstWonPct:72,secondWonPct:52, hldPct:80}, ad(8,4)) },
  career:{ Clay:Object.assign({firstInPct:55,firstWonPct:70,secondWonPct:50, hldPct:75}, ad(6,5)) },
};
// One round (one match, 100 service points): hot serve (shared 200), strong hold (9/10=90),
// 10 aces (house 10/match, legacy 10%), 2 DFs (house 2/match, legacy 2%). base3 = 0.5*(200-180.4)=9.8.
const r6=[{round:'R1',metrics:{firstServePct:60,firstServeWonPct:80,secondServeWonPct:60,
          svHold:{won:9,total:10}, aces:10, dfs:2, svPts:100}}];
const full=inTournamentServeDelta(progCtx(r6), pObj, splits6,'Clay','Best of 3');
ok(`${f}: all three new components fire`, full && full.components===3 && full.used.join(',')==='hold,ace,df', full);
// hold dev +12 -> 0.5*12=6 capped to perComponentCap 4 ; ace 0.5*(10-7.2)=1.4 ;
// df sign: 0.5*(-1)*(2-4.4)=+1.2 (lower df than season => serve better) => compSum 6.6.
ok(`${f}: 6-comp nudge = base3 + capped components`, full && near(full.nudge, 9.8 + 4 + 1.4 + 1.2), full && full.nudge);
ok(`${f}: per-component cap bounds hold`, full && /hold .* \+4\.00/.test(full.cdetail), full && full.cdetail);
// df polarity: a round with HIGH df must nudge the rating DOWN vs the low-df round.
const rHiDf=[{round:'R1',metrics:{firstServePct:60,firstServeWonPct:80,secondServeWonPct:60,
             svHold:{won:9,total:10}, aces:10, dfs:8, svPts:100}}];
const hiDf=inTournamentServeDelta(progCtx(rHiDf), pObj, splits6,'Clay','Best of 3');
ok(`${f}: higher df lowers the serve nudge`, hiDf && hiDf.nudge < full.nudge, {full:full&&full.nudge, hiDf:hiDf&&hiDf.nudge});
// Fabrication guard: counts below the min-sample floors self-hide (no rate from
// too few chances) => components 0, nudge falls back to base3 only.
const rThin=[{round:'R1',metrics:{firstServePct:60,firstServeWonPct:80,secondServeWonPct:60,
             svHold:{won:4,total:5}, aces:2, dfs:1, svPts:30}}];
const thin=inTournamentServeDelta(progCtx(rThin), pObj, splits6,'Clay','Best of 3');
ok(`${f}: below-floor serve counts self-hide (fabrication guard)`, thin && thin.components===0 && near(thin.nudge, 9.8), thin);
// Cross-check: a baseline on the OTHER formula's field names must not be read (house must not fall back
// to aPct, legacy must not read acesPM) — ace + df abstain, only hold fires.
const other = { last52:{ Clay:Object.assign({firstInPct:60,firstWonPct:72,secondWonPct:52, hldPct:80}, f==='house' ? {aPct:8,dfPct:4} : {acesPM:8,dfPM:4}) },
                career:{ Clay:Object.assign({firstInPct:55,firstWonPct:70,secondWonPct:50, hldPct:75}, f==='house' ? {aPct:6,dfPct:5} : {acesPM:6,dfPM:5}) } };
const cross=inTournamentServeDelta(progCtx(r6), pObj, other,'Clay','Best of 3');
ok(`${f}: reads only its own formula's ace/df fields`, cross && cross.used.join(',')==='hold', cross);
});

// =========================================================================
// #10 in-tournament RETURN tier (return analog of the serve tier)
// =========================================================================
console.log('=== in-tournament return tier (#10 top tier — 4 components) ===');
const { inTournamentReturnDelta, returnSharedRow } = require(path.join(HM,'adjustments'));
const RITC = cfg.adjustments.returnPressure.inTournament;

// returnSharedRow is the legacy single-component reader (still exported).
ok('returnSharedRow reads rpwPct', returnSharedRow({rpwPct:35})===35);
ok('returnSharedRow null when rpwPct missing', returnSharedRow({brkPct:20})===null);

// Synthetic 4-component return splits (Clay). Each season baseline blends
// last52*0.6 + career*0.4:
//   ret1  30*0.6+20*0.4 = 26   ret2 50*0.6+40*0.4 = 46
//   break 25*0.6+15*0.4 = 21   bpConv 40*0.6+30*0.4 = 36
const rsplits = {
  last52:{ Clay:{ ret1WonPct:30, ret2WonPct:50, brkPct:25, bpConvPct:40 } },
  career:{ Clay:{ ret1WonPct:20, ret2WonPct:40, brkPct:15, bpConvPct:30 } },
};
const rObj = { numericKey:'358' };
function retCtx(rounds){ return { match:{ tour:'ATP Estoril' },
  progression:{ tournaments:{ Estoril:{ players:[{ name:'Me', playerKey:'358', rounds }] } } } }; }

// All four components carry adequate denominators and event rates above baseline
// => every component fires, sign positive. (Raw deltas are large enough that the
// per-component + total clamps bind, so nudge saturates at maxDeltaPP.)
const allHot = [{ round:'R1', metrics:{
  ret1:{won:15,total:30},    // 50.0% (> 26), total 30 >= 20
  ret2:{won:12,total:20},    // 60.0% (> 46), total 20 >= 15
  retGames:{won:5,total:10}, // 50.0% (> 21), total 10 >= 8   (break%)
  bpConv:{won:6,total:10},   // 60.0% (> 36), total 10 >= 5
} }];
const rhot = inTournamentReturnDelta(retCtx(allHot), rObj, rsplits, 'Clay', 'Best of 3');
ok('fires with a completed round', rhot!==null && rhot.n===1, rhot);
ok('all 4 components fire', rhot && rhot.components===4 && rhot.used.length===4, rhot && rhot.used);
ok('break% fires from retGames raw', rhot && rhot.used.includes('break'), rhot && rhot.used);
ok('nudge finite & positive when returning hot', rhot && Number.isFinite(rhot.nudge) && rhot.nudge>0, rhot && rhot.nudge);
ok('nudge within maxDeltaPP', rhot && Math.abs(rhot.nudge)<=RITC.maxDeltaPP+1e-9, rhot && rhot.nudge);
ok('round4 numeric sanity', rhot && rhot.nudge===Math.round(rhot.nudge*1e4)/1e4, rhot && rhot.nudge);

// ZERO FABRICATION: a round giving bpConv only 1/1 (< min-sample 5) drops that
// component — no NaN/Infinity — while the three well-sampled components still fire.
const bpThin = [{ round:'R1', metrics:{
  ret1:{won:15,total:30}, ret2:{won:12,total:20}, retGames:{won:5,total:10}, bpConv:{won:1,total:1} } }];
const rbp = inTournamentReturnDelta(retCtx(bpThin), rObj, rsplits,'Clay','Best of 3');
ok('bpConv self-hides below min-sample (no fabrication, no NaN)',
   rbp && rbp.components===3 && !rbp.used.includes('bpConv') && Number.isFinite(rbp.nudge), rbp);

// Denominators SUM across rounds: two rounds of bpConv 3/3 aggregate to 6 (>= 5)
// and fire, though either round alone (3) is below the floor.
const bpTwo = [ { round:'R1', metrics:{ bpConv:{won:3,total:3} } },
                { round:'R2', metrics:{ bpConv:{won:3,total:3} } } ];
const rbptwo = inTournamentReturnDelta(retCtx(bpTwo), rObj, rsplits,'Clay','Best of 3');
ok('sums denominators across rounds (bpConv 3+3 >= 5 fires, n=2)',
   rbptwo && rbptwo.n===2 && rbptwo.components===1 && rbptwo.used[0]==='bpConv', rbptwo);
// ...but a SINGLE sub-floor bpConv round self-hides entirely (its only component).
ok('single sub-min bpConv round self-hides entirely',
   inTournamentReturnDelta(retCtx([{round:'R1',metrics:{bpConv:{won:3,total:3}}}]), rObj, rsplits,'Clay','Best of 3')===null);

// OVER-CAP guard: perfect event on all four => each componentNudge saturates at
// perComponentCap (1.25), their sum (5) clamps to maxDeltaPP (4).
const rInsane = [{ round:'R1', metrics:{
  ret1:{won:30,total:30}, ret2:{won:20,total:20}, retGames:{won:10,total:10}, bpConv:{won:10,total:10} } }];
const rins = inTournamentReturnDelta(retCtx(rInsane), rObj, rsplits,'Clay','Best of 3');
ok('total nudge clamped to maxDeltaPP', rins && near(rins.nudge, RITC.maxDeltaPP) && Math.abs(rins.nudge)<=RITC.maxDeltaPP+1e-9, rins && rins.nudge);

// Per-component cap binds INDEPENDENTLY: only bpConv clears its floor (others 1/1),
// its raw delta (0.2*(100-36)=12.8) is clamped to perComponentCap, so the whole
// nudge = perComponentCap (well under maxDeltaPP).
const oneBig = [{ round:'R1', metrics:{
  ret1:{won:1,total:1}, ret2:{won:1,total:1}, retGames:{won:1,total:1}, bpConv:{won:10,total:10} } }];
const rone = inTournamentReturnDelta(retCtx(oneBig), rObj, rsplits,'Clay','Best of 3');
ok('per-component cap binds (single-comp nudge = perComponentCap)',
   rone && rone.components===1 && rone.used[0]==='bpConv' && near(rone.nudge, RITC.perComponentCap), rone && rone.nudge);

// Cold event on all four => negative nudge (favours the opponent).
const allCold = [{ round:'R1', metrics:{
  ret1:{won:3,total:30},    // 10.0% (< 26)
  ret2:{won:4,total:20},    // 20.0% (< 46)
  retGames:{won:1,total:10},// 10.0% (< 21)
  bpConv:{won:1,total:10},  // 10.0% (< 36)
} }];
const rcold = inTournamentReturnDelta(retCtx(allCold), rObj, rsplits,'Clay','Best of 3');
ok('negative nudge when returning cold', rcold && rcold.nudge<0, rcold && rcold.nudge);

// Self-hide branches.
ok('self-hide when no completed rounds (R1)',
   inTournamentReturnDelta(retCtx([]), rObj, rsplits,'Clay','Best of 3')===null);
ok('self-hide when rounds carry no return counts',
   inTournamentReturnDelta(retCtx([{round:'R1',metrics:{firstServePct:60}}]), rObj, rsplits,'Clay','Best of 3')===null);
ok('self-hide off-progression tournament',
   inTournamentReturnDelta({match:{tour:'ATP Washington'},progression:{tournaments:{Estoril:{players:[{name:'Me',playerKey:'358',rounds:allHot}]}}}}, rObj, rsplits,'Clay','Best of 3')===null);
ok('self-hide when player absent from event',
   inTournamentReturnDelta(retCtx(allHot), {numericKey:'999'}, rsplits,'Clay','Best of 3')===null);
ok('self-hide when splits missing all baselines',
   inTournamentReturnDelta(retCtx(allHot), rObj, {}, 'Clay','Best of 3')===null);

console.log('=== resolvePlayer Elo join: aliases + no-key fallback (TEN-263 follow-up) ===');
{
  // Hermetic: the REAL data.js, copied into a temp root with synthetic stores.
  const fs=require('fs'), os=require('os');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'h2h-resolve-'));
  fs.mkdirSync(path.join(root,'h2h-model'));
  fs.copyFileSync(path.join(HM,'data.js'), path.join(root,'h2h-model','data.js'));
  const rec=r=>({ all:{rating:r,rank:1}, hard:{rating:r,rank:1}, clay:{rating:r,rank:1}, grass:{rating:r,rank:1} });
  const W=(f,o)=>fs.writeFileSync(path.join(root,f),JSON.stringify(o));
  W('elo-ratings.json',{ elo:{ 'yunchaokete|b':rec(1700), 'wu|t':rec(1650), 'wu|y':rec(1680), 'shang|j':rec(1750), 'sinner|j':rec(2300), 'zhang|z':rec(1616), 'blanch|d':rec(1427) },
    names:{ 'shang|j':'Juncheng Shang', 'zhang|z':'Zhizhen Zhang', 'blanch|d':'Darwin Blanch', 'yunchaokete|b':'Bu Yunchaokete' }, ambiguous:['blanch|d'] });
  fs.mkdirSync(path.join(root,'career-splits')); W('career-splits/47.json',{ fullName:'Jannik Sinner' });   // TEN-391: one file per player
  W('player-profiles.json',{ players:{ '796':{ name:'Y. Bu' }, '1062':{ name:'Wu Tung-Lin' } } });
  W('style-radar.json',{players:{}}); W('playing-styles.json',[]);
  const upS=(i,c)=>({ career:{ underPressure:{ index:i, rating:150+i, components:c } } });
  W('surface-ratings.json',{ players:[ { key:'47', name:'J. Sinner', surfaces:{ All:upS(80,4), Hard:upS(85,4), Clay:upS(70,3) } },
    { key:'796', name:'Y. Bu', surfaces:{ Hard:upS(40,4) } } ],
    underPressureExtra:[ { key:'32558', name:'J. Schwaerzler', surfaces:{ All:upS(30,3), Clay:upS(35,4) } } ] });
  const D=require(path.join(root,'h2h-model','data.js'));
  const R=(k,n)=>D.resolvePlayer(k,n);
  ok('alias by key: Y. Bu (796) -> yunchaokete|b', R('796','Y. Bu').elo && R('796','Y. Bu').elo.all.rating===1700, R('796','Y. Bu').eloKey);
  ok('alias: Wu Tung-Lin (1062) -> wu|t', R('1062','Wu Tung-Lin').elo && R('1062','Wu Tung-Lin').elo.all.rating===1650, R('1062','Wu Tung-Lin').eloKey);
  ok('control: an unlisted surname-first name (Wu Yibing) is NOT aliased (only the approved Bu / Wu Tung-Lin)', R(null,'Wu Yibing').eloKey!=='wu|y', R(null,'Wu Yibing').eloKey);
  ok('no-key fallback: Juncheng Shang resolves by feed name', R(null,'Juncheng Shang').eloKey==='shang|j' && R(null,'Juncheng Shang').elo && R(null,'Juncheng Shang').fullName==='Juncheng Shang', R(null,'Juncheng Shang'));
  ok('no-key fallback: surname-first Bu Yunchaokete lands on the same row', R(null,'Bu Yunchaokete').elo && R(null,'Bu Yunchaokete').elo.all.rating===1700, R(null,'Bu Yunchaokete').eloKey);
  ok('no-key namesake: Ze Zhang never takes Zhizhen Zhang\'s Elo', R(null,'Ze Zhang').elo===null, R(null,'Ze Zhang').eloKey);
  ok('no-key control: Zhizhen Zhang (given name matches the report) resolves', R(null,'Zhizhen Zhang').elo && R(null,'Zhizhen Zhang').elo.all.rating===1616);
  ok('no-key, initial-only name ("Z. Zhang") is never guessed', R(null,'Z. Zhang').elo===null);
  ok('a key two report players share (blanch|d) is nobody\'s', R(null,'Darwin Blanch').elo===null);
  ok('control: a keyed player still resolves via career-splits', R('47','J. Sinner').elo.all.rating===2300 && R('47','J. Sinner').fullName==='Jannik Sinner');
  ok('control: a KEYED player with no stored name does not borrow the feed name', R('999','Juncheng Shang').elo===null && R('999','Juncheng Shang').fullName===null);
  ok('control: an unknown no-key player stays null (never fabricated)', R(null,'Nobody Known').elo===null);
  // Under pressure (founder 2026-11-26): layer #15 reads surface-ratings.json by api-tennis key, career scope.
  { const c=R('47','J. Sinner').clutch;
    ok('under pressure: surface-ratings career index by key, per surface, 3 components = med', c && c.clutchIndex===80 && c.bySurface.Hard.clutchIndex===85 && c.bySurface.Clay.confidence==='med' && !c.bySurface.Grass, c); }
  ok('under pressure: no All-surfaces index → no row (the layer stays silent)', R('796','Y. Bu').clutch===null);
  ok('under pressure: a key the file lacks → no row', R('999','Juncheng Shang').clutch===null);
  ok('under pressure: a player under the board gate is read from underPressureExtra', R('32558','J. Schwaerzler').clutch && R('32558','J. Schwaerzler').clutch.clutchIndex===30 && R('32558','J. Schwaerzler').clutch.bySurface.Clay.clutchIndex===35);
  W('elo-ratings.json',{ elo:{ 'shang|j':rec(1750) } });   // a store from before names were recorded
  delete require.cache[require.resolve(path.join(root,'h2h-model','data.js'))];
  const D2=require(path.join(root,'h2h-model','data.js'));
  ok('no names in the store yet → a keyless player stays unpriced (safe default)', D2.resolvePlayer(null,'Juncheng Shang').elo===null);
  fs.rmSync(root,{recursive:true,force:true});
}

// ---- Stage 3 calibration (Michael 2026-11-02, "Soften (T 1.3)"): one switch, staged OFF ----
{
  console.log('\nStage 3 calibration');
  const cfgC = require('./config').calibration;
  const { calibrate } = require('./model');
  ok('the switch is ON (founder ruling 2026-11-02 on the go-live report) and T is 1.3', cfgC && cfgC.enabled === true && cfgC.temperature === 1.3, cfgC);
  ok('off: the probability is unchanged', calibrate(0.7, { enabled: false, temperature: 1.3 }).p1 === 0.7 && calibrate(0.7, { enabled: false, temperature: 1.3 }).applied === false);
  const on = calibrate(0.7, { enabled: true, temperature: 1.3 });
  ok('on: sigmoid(logit(p) / T) — 0.70 → 0.6575', on.applied && Math.abs(on.p1 - 1 / (1 + Math.exp(-Math.log(0.7 / 0.3) / 1.3))) < 1e-12 && Math.abs(on.p1 - 0.6575) < 1e-4, on);
  ok('on: it pulls toward 50% from both sides and keeps 50% at 50%', calibrate(0.2, { enabled: true, temperature: 1.3 }).p1 > 0.2 && calibrate(0.5, { enabled: true, temperature: 1.3 }).p1 === 0.5);
  ok('on: the two sides still sum to 1', Math.abs(calibrate(0.3, { enabled: true, temperature: 1.3 }).p1 + calibrate(0.7, { enabled: true, temperature: 1.3 }).p1 - 1) < 1e-12);
  ok('T 1 or a bad T is no calibration', calibrate(0.7, { enabled: true, temperature: 1 }).applied === false && calibrate(0.7, { enabled: true, temperature: 0 }).applied === false);
  const src = require('fs').readFileSync(require('path').join(__dirname, 'model.js'), 'utf8');
  ok('stage 3 prices the calibrated probability and records the raw one', /const cal = skipCal \? \{ p1: adjustedP1, applied: false \} : calibrate\(adjustedP1, config\.calibration\);\s*const pricing = priceAndValue\(toFormat\(cal\.p1\), match\);/.test(src) && /rawP1: round4\(toFormat\(adjustedP1\)\)/.test(src));
}

// ---- Stage 3 soft reference: Pinnacle is a sharp book (founder 2026-11-16) ----
{
  console.log('\nStage 3 soft reference');
  const { priceAndValue } = require('./price');
  const base = { p1: 'A. One', p2: 'B. Two' };
  const pv = m => priceAndValue(0.5, Object.assign({}, base, m));
  let s = pv({ bookNow: { Pncl: { p1: 3.2, p2: 1.6 }, bet365: { p1: 2.9, p2: 1.45 }, Betano: { p1: 2.8, p2: 1.5 } } }).soft;
  ok('Pinnacle\'s higher price is never the best soft', s && s.book.p1 === 'bet365' && s.price.p1 === 2.9 && s.book.p2 === 'Betano' && s.price.p2 === 1.5, s);
  s = pv({ bookNow: { Pncl: { p1: 3.2, p2: 1.6 }, 'Betfair Exchange': { p1: 3.5, p2: 1.7 }, '1xBet': { p1: 2.7, p2: 1.4 } } }).soft;
  ok('an exchange is never the best soft', s && s.book.p1 === '1xBet' && s.book.p2 === '1xBet', s);
  const only = pv({ bookNow: { Pncl: { p1: 3.2, p2: 1.6 } } });
  ok('only Pinnacle quoted: no soft reference, no Soft Book Value flag', only.soft === null && !only.flags.some(f => /Soft/.test(f.type)), only.soft);
  const fb = pv({ bestOdds: { p1: { price: 3.2, bookmaker: 'Pinnacle' }, p2: { price: 1.6, bookmaker: 'bet365' } } });
  ok('no bookNow: a bestOdds side from Pinnacle gives no soft reference', fb.soft === null, fb.soft);
  const fb2 = pv({ bestOdds: { p1: { price: 2.9, bookmaker: 'bet365' }, p2: { price: 1.5, bookmaker: 'Betano' } } }).soft;
  ok('no bookNow: soft bestOdds still read', fb2 && fb2.price.p1 === 2.9, fb2);
}

// ---- Best of 3 -> best of 5 set conversion (founder 2026-11-26) ----
{
  console.log('\nBest-of-5 set conversion');
  const M = require('./model');
  const near4 = (a, b) => Math.abs(a - b) < 5e-4;
  ok('85% → 90.2%, 76.5% → 81.7%, 50% stays 50%', near4(M.bo5FromBo3(0.85), 0.9023) && near4(M.bo5FromBo3(0.765), 0.8167) && near4(M.bo5FromBo3(0.5), 0.5), M.bo5FromBo3(0.85));
  ok('the per-set model: p3 = s²(3−2s), p5 = s³(10−15s+6s²) at s 0.7', near4(M.bo5FromBo3(0.49 * 1.6), 0.343 * (10 - 10.5 + 2.94)));
  ok('symmetric: the two sides still sum to 1', Math.abs(M.bo5FromBo3(0.3) + M.bo5FromBo3(0.7) - 1) < 1e-9);
  ok('bo3FromBo5 inverts it', [0.2, 0.55, 0.9].every(p => Math.abs(M.bo3FromBo5(M.bo5FromBo3(p)) - p) < 1e-9));
  ok('a Slam qualifier is best of 3; the main draw best of 5', M.inferBestOf({ tour: 'US Open', qualifying: true }) === 3 && M.inferBestOf({ tour: 'US Open', tournamentRound: 'US Open - Qualification' }) === 3 && M.inferBestOf({ tour: 'US Open', tournamentRound: '1/64-finals' }) === 5);
  // The engine on two pinned players: a Bo5 pair-estimate is the Bo3 one converted (calibration then conversion).
  const P = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'player-profiles.json'), 'utf8')).players || {};
  const ks = ['1980', '2382', '2072', '1905'].filter(k => P[k]);
  if (ks.length >= 2) {
    const mm = { id: 'pair-x', p1Key: ks[0], p2Key: ks[1], p1: P[ks[0]].name, p2: P[ks[1]].name, surface: 'Hard', date: '2026-11-26', tour: '' };
    const r3 = M.runModel(mm, { pairOnly: true, bestOf: 3 }), r5 = M.runModel(mm, { pairOnly: true, bestOf: 5 });
    const fc = r5.stage2.formatConversion;
    ok('runModel Bo5: adjustedP1 = conversion of the Bo3 adjusted figure; base and Elo-only converted too', r3.ok && r5.ok && fc.applied
      && near4(r5.stage2.adjustedP1, M.bo5FromBo3(fc.bo3.adjustedP1)) && near4(fc.bo3.baseP1, r3.stage1.baseP1)
      && near4(r5.stage1.baseP1, M.bo5FromBo3(r3.stage1.baseP1)) && near4(r5.stage1.baseState.eloOnlyP1, M.bo5FromBo3(r3.stage1.baseState.eloOnlyP1)), fc);
    ok('runModel Bo5: the fair price = 1 / converted calibrated probability', near4(r5.stage3.fair.p1.prob, M.bo5FromBo3(fc.bo3.fairP1)) && r5.stage3.fair.p1.prob !== fc.bo3.fairP1, r5.stage3.fair);
    ok('runModel Bo3: no conversion recorded', r3.stage2.formatConversion.applied === false);
    ok('Bo5 ceiling = the converted Bo3 ceiling (0.85 → 0.902)', fc.tierCeil === Math.round(M.bo5FromBo3(r5.stage2.rankCeil.ceil) * 1e4) / 1e4);
    // control: the rollback switch off = the old engine (Bo5 = Bo3 apart from the format layer)
    cfg.formatConversion.enabled = false;
    const off = M.runModel(mm, { pairOnly: true, bestOf: 5 });
    cfg.formatConversion.enabled = true;
    ok('switch off: no conversion, Bo5 base = Bo3 base', off.stage2.formatConversion.applied === false && off.stage1.baseP1 === r3.stage1.baseP1, off.stage1.baseP1);
    // state 2: a Bo5 market anchor enters the blend in Bo3 terms (model agrees with the market → fair = market)
    const pin = { p1: 1.5, p2: 2.8 };
    const r5m = M.runModel(Object.assign({}, mm, { tour: 'US Open', pinnacleOpen: pin }), {});
    const v = (1 / pin.p1) / (1 / pin.p1 + 1 / pin.p2);
    ok('state 2 Bo5: the market anchor is turned into its Bo3 equivalent before the blend', r5m.ok && r5m.stage1.baseState.state === 2
      && near4(r5m.stage2.formatConversion.bo3.baseP1, cfg.baseState.state2.blendedElo * r5m.stage1.components.elo5050.p1 + cfg.baseState.state2.surfaceElo * r5m.stage1.components.eloSurface.p1 + cfg.baseState.state2.market * M.bo3FromBo5(v)), r5m.stage2.formatConversion);
    // founder 2026-11-27: a ceiling-capped price is not calibrated again, and its underdog gets no value flag
    // a low ceiling (test only) makes this pair a capped match
    const ceil0 = [cfg.probCeilBothTop50, cfg.probCeilOneTop50, cfg.probCeil];
    cfg.probCeilBothTop50 = cfg.probCeilOneTop50 = 0.52;
    const capM = Object.assign({}, mm, { tour: '', bookNow: { '1xBet': { p1: 30, p2: 30 } } });
    const rc = M.runModel(capM, { bestOf: 3 });
    const dog = rc.stage2.adjustedP1 >= 0.5 ? 'p2' : 'p1';
    ok('capped: no calibration, fair = the ceiling, underdog flag dropped', rc.ok && rc.stage2.rankCeil.clamped
      && rc.stage3.calibration.applied === false && /capped/.test(rc.stage3.calibration.skipped || '')
      && near4(Math.max(rc.stage3.fair.p1.prob, rc.stage3.fair.p2.prob), rc.stage2.rankCeil.ceil)
      && !rc.stage3.flags.some(f => f.side === dog) && rc.stage3.cappedUnderdog && rc.stage3.cappedUnderdog.side === dog, rc.stage3);
    ok('no Pinnacle anchor: no value flag at all, the dropped ones named (owner 2026-12-12)', rc.stage1.baseState.state !== 2 && rc.stage3.flags.length === 0 && rc.stage3.noPinnacle && rc.stage3.noPinnacle.flagsDropped.length > 0, rc.stage3);
    cfg.calibration.skipCapped = false; cfg.value.noCappedUnderdogFlag = false; cfg.value.flagsNeedPinnacle = false;
    const rcOff = M.runModel(capM, { bestOf: 3 });
    cfg.calibration.skipCapped = true; cfg.value.noCappedUnderdogFlag = true; cfg.value.flagsNeedPinnacle = true;
    [cfg.probCeilBothTop50, cfg.probCeilOneTop50, cfg.probCeil] = ceil0;
    ok('control: switches off = calibrated and the underdog flagged', rcOff.stage3.calibration.applied === true && rcOff.stage3.flags.some(f => f.side === dog), rcOff.stage3.flags);
  } else console.log('  SKIP engine checks: pinned players missing from player-profiles.json');
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
