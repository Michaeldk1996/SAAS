// Build-only adapter. Gated sources are the authority for the definitions that
// have existing browser tests. No downloaded data or member input is executable.
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import permissions from '../functions/permissions.js';
import alerts from '../sharp-drops-core.js';
import picks from '../picks-core.js';
import edge from '../market-edge-core.js';
import identity from '../tournament-identity.js';
import model from '../h2h-model/config.js';
import { berlinWallIso } from '../berlin-time.js';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const page = read('bsp-consult-dashboard.html');
const plain = object => JSON.parse(JSON.stringify(object));

function literal(name, src = page) {
  const found = new RegExp('\\b(?:const|var|let)\\s+' + name + '\\s*=\\s*').exec(src);
  if (!found) throw Error('Missing rule ' + name);
  const rest = src.slice(found.index + found[0].length).replace(/^[ \t]+([}\]];)/gm,'$1');
  const end = rest.search(/^[}\]];/m);
  const block = /^[{[]/.test(rest) && !/^[^\n]*[}\]];/.test(rest);
  const expr = block && end >= 0 && !rest.slice(0, end).match(/\];\s*(?:\/\/.*)?\n/) ?
    rest.slice(0, end + 1) : rest.split(';')[0];
  return plain(vm.runInNewContext('(' + expr + ')', {}, {timeout:1000, filename:name}));
}

function fn(name) {
  const pos = page.indexOf('\nfunction ' + name + '(');
  if (pos < 0) throw Error('Missing dashboard helper ' + name);
  const first = page.indexOf('\n', pos + 1);
  return page.slice(pos + 1, /}\s*(?:\/\/.*)?$/.test(page.slice(pos + 1, first)) ?
    first : page.indexOf('\n}', first) + 2);
}

// Read only data from the named constants. No JS ships to the phone.
export function productRules() {
  const trading = read('trading-report.js'), drops = read('drops-page.js');
  const number = (src, name) => {
    const match = new RegExp('\\b' + name + '\\s*[:=]\\s*([\\d_.e *]+)').exec(src);
    if (!match) throw Error('Missing limit ' + name);
    const n = match[1].split('*').reduce((a,b) => a * Number(b.replaceAll('_','')),1);
    if (!Number.isFinite(n)) throw Error('Invalid limit ' + name);
    return n;
  };
  const ranks = {};
  for (const source of ['standard','bsp','whop','free']) {
    ranks[source] = Object.fromEntries(permissions.planCodes.map(plan => [plan,
      permissions.activeRank({plan,planSource:source,accessUntil:1},0)]));
  }
  const featureKeys = {database:'records',intel:'intel',medical:'medicalAlerts',sharpAlerts:'moneyAlerts',
    trading:'tradingSheet',model:'model',picks:'valueBets',marketEdge:'records',dropsArchive:'moneyBoard'};
  const tiers = ['sharp','platinum','syndicate'].map(plan => permissions.features({plan},0));
  const access = Object.fromEntries(Object.entries(featureKeys).map(([key,id]) => {
    const i = tiers.findIndex(features => features.includes(id));
    if (i < 0) throw Error('Unknown permission: ' + id);
    return [key, i+1];
  }));
  // The app consumes the same conversion as the shared price feed. Do not
  // couple the publisher to the Model page's private presentation constants.
  const factor = Number(drops.match(/\bPIN_LIVE\s*=\s*1\s*\/\s*([\d.]+)/)?.[1]);
  if (!(factor > 0 && factor < 1)) throw Error('Missing feed price conversion');
  const weather = literal('WX_CONFIG');
  const series = read('series.js');
  // Playing Style has an intentionally narrower event registry than Draws.
  const meta = page.match(/const PS_TOUR_META = (\(\(\) => \{[\s\S]*?\n\}\)\(\));/);
  if(!meta) throw Error('Missing Playing Style tournament metadata');
  const style = plain(vm.runInNewContext(meta[1], {}, {timeout:1000}));

  const limits=(src,names)=>Object.fromEntries(names.split(' ').map(k=>[k,number(src,k)]));
  const moments=read('live-moments.js');
  const rules = {
    v:1, service:'https://us-central1-tennis-edge-75cd9.cloudfunctions.net/stennisfyRules',ranks, access, requiresDeadline:permissions.requiresDeadline,
    alerts:{books:alerts.DROP_BOOKS,tiers:alerts.DROP_TIERS,tours:alerts.MTO_TOURS,
      drop:alerts.normalizeDropAlerts({}),medical:alerts.normalizeMtoAlerts({}),...alerts.DROP_LIMITS},
    price:{factor,minimum:literal('MX_MIN_REAL_PRICE'),
      maxMargin:literal('MX_SUSPENDED_OVERROUND'),moveMin:literal('MX_MOVE_MIN'),
      bookOrder:literal('MX_BOOK_LADDER'),soft:literal('EDGE_SOFT_SERIES'),
      sharp:literal('EDGE_SHARP_SERIES'),predictionOrder:['kalshi','polymarket'],
      predictionMargin:0.08,marketStaleMs:literal('MKT_LIVE_STALE_MS')},
    elo:{formAge:literal('FH_ELO_MAX_AGE_DAYS'),blend:model.eloBlend,divisor:model.eloDivisor},
    model:{predEdge:literal('EDGE_PRED_EDGE'),strong:literal('EDGE_STRONG_TENTHS'),
      list:literal('EDGE_LIST'),level:literal('EDGE_LEVEL_PP'),pinMinutes:literal('EDGE_PIN_STALE_MIN')},
    trading:Object.fromEntries(['STRONG_PTS','MIN_TIER_DEN','TIER_PTS','GAPS_PER_MATCH','GAPS_MIN_COUNT']
      .map(name => [name,number(trading,name)])),
    profile:limits(read('player-profile-v2.js'),'CAL_MIN CAL_THIN CAL_PICK_MIN SPEED_FLOOR SPEED_BAND_GAP SPEED_YEAR_MIN ALT_CUT_M ALT_FAST_M SPL_MINB HB_MIN MTO_WINDOW_MONTHS LC_REL_VERY LC_REL_OK LC_REL_COIN'),
    history:limits(page,'FH_THIN FH_HOT_MIN_ELIGIBLE FH_PRICE_THIN PG_WINDOW_DAYS'),
    live:{...limits(page,'HB_MIN_GAMES U_GAP U_N DOM_WINDOW_GAMES DOM_START_GAMES HEAT_NEUTRAL CARD_MOMENTS_CAP DOM_SET_MIN MTO_AFTER_GAMES PLAYED_MAX_MIN TIMELINE_CAP AVG_MIN_MATCHES BADGE_N'),
      ...limits(moments,'BP_SAVED_MAJOR RUN_MIN'),heartbeatMs:number(read('kibl-now-stream.js'),'HB_STALE_MS'),
      priceAgeMs:number(page,'LP_DEAD_MS'),staleMs:number(read('live-tab.js'),'STALE_THRESHOLD_MS'),
      slams:[...vm.runInNewContext(page.match(/const FH_SLAMS = (new Set\(.*?\));/)[1])]},
    drops:{big:number(drops,'MEAN_BIG'),confirmed:number(drops,'MEAN_CONFIRMED'),quotingMs:number(drops,'QUOTING_MS'),chartMs:number(drops,'CHART_MS'),
      reach:number(drops,'FL_REACH'),openingMs:number(drops,'FL_OPEN_MS'),windows:literal('WIN_H',drops)},
    picks:{minimum:picks.THIN_N,periods:picks.PERIODS},
    streaks:{breadth:literal('OUTCOME_BREADTH',series),defaults:literal('DEFAULTS',series),handicap:number(read('series.js'),'HANDICAP_DISPLAY_LINE'),minimum:literal('WIDEST',read('series.js')).minLen},
    metrics:{floor:edge.ME_THIN_FLOOR,ratingMin:number(page,'RAT_GATE'),matrixMin:literal('PS_PAGE_MIN_N'),
      styleMin:literal('MDNA_FLOOR'),bands:edge.BANDS.map(b=>[b.gk,b.label,b.lo,Number.isFinite(b.hi)?b.hi:null]),
      lines:literal('DB2_LN_PXT'),handicaps:literal('DB2_LN_OWN')},
    events:{style,displayAliases:literal('SF_EVENT_ALIAS'),cities:{...literal('TOURN_COMMON'),...literal('TOURN_SPLIT')},countries:literal('DB3_CITY_CC'),names:literal('SF_EVENT_NAMES'),catalog:literal('TOURNAMENT_CATALOG'),
      courts:literal('COURT_CONDITIONS'),aliases:identity.CANONICAL_ALIASES},
    weather,news:{window:literal('NEWS_EVENT_WINDOW_DAYS'),staleHours:literal('NEWS_STALE_HOURS')},
  };
  const revision = createHash('sha256').update(JSON.stringify(rules)).digest('hex').slice(0,20);
  return plain({revision,...rules});
}

// Reuse the dashboard's own pure definitions at publish time, including its
// vendor-open guard, same-book ladder, Pinnacle freshness and move rounding.
export function boardEngine(rows, cards, rules) {
  const scope = { matches:rows, OCS:{byKey:cards || {},gen:1}, MX_SUPPRESSED:new Map(),
    MX_MOVE_MIN:rules.price.moveMin,MX_MIN_REAL_PRICE:rules.price.minimum,
    MX_SUSPENDED_OVERROUND:rules.price.maxMargin,MX_BOOK_LADDER:rules.price.bookOrder,
    MX_BOOK_LAST:literal('MX_BOOK_LAST'),MX_BOOK_ALIAS:literal('MX_BOOK_ALIAS'),
    MX_BOOK_LABELS:literal('MX_BOOK_LABELS'), _streamNowOver:()=>null };
  const names = ['ocsNfd','ocsNameKey','ocsMatchKey','ocsKeyOf','ocsKeyNear','_ocsSanePx','_ocsOf','mcOddspapiCloseOcs',
    'mxOverround','mxIsSuspendedPair','mxRealPair','mxBookLabel','mxBookRank','mxBookIdent',
    '_isBet365','_mcBet365Now','_mcBooksByCoverage','_mcAnyBookPair','_mcNowPair','_mcNowSuppressed',
    '_openPinIsVendor','_openAnchorOf','_openDerivedOf','_mcCardCloseOf','_obsMs','_measurablePair','_mcOpenNowPair',
    '_mcPinClose','mxPinCloseAgeMs','mxPinCloseAgeMin','mxPinCloseW60','mxUpsetOf','mxMovePct','mxJourneyOf','mxPinOpen','mxPinJourney'];
  vm.runInNewContext(names.map(fn).join('\n'),scope,{filename:'board-policy.js',timeout:1000});
  return (row,chart) => {
    const m = {...row, oddsMovement:{chart:chart || row.oddsMovement?.chart}};
    delete m.matchFacts;
    const time = Date.parse(m.startTs || ''), wall = berlinWallIso(m.date, String(m.time||'').slice(0,5));
    const start = Number.isFinite(time) ? new Date(time).toISOString() :
      wall?.slice(11,16)==='02:00' ? null : wall;
    const stage = m.finalScore ? 'completed' : m.walkover || m.retired || m.defaulted ? 'ended' :
      m.interrupted ? 'interrupted' : m.live ? 'live' : 'upcoming';
    const finished = stage==='completed';
    const card = scope._ocsOf(m);
    const now = finished ? null : scope._mcNowPair(m);
    const pair = finished ? null : scope._mcOpenNowPair(m);
    let move = null;
    for (const side of ['p1','p2']) {
      const first = finished ? scope._openDerivedOf(m,side) : pair?.['o'+side[1]];
      const last = finished ? scope._mcCardCloseOf(m,side) : pair?.['n'+side[1]];
      const change = scope.mxMovePct(first,last);
      if (!change || (finished && change.v >= 0)) continue;
      const score = finished ? -change.v : Math.max(Math.abs(change.v),move?.score??0);
      if (!move || change.v < move.v) move={who:side,o:first,c:last,v:change.v,score,text:change.text};
      else move.score=score;
    }
    const j = finished ? scope.mxPinJourney(m) : null;
    const u = finished ? scope.mxUpsetOf(m) : null;
    const winner=m.finalScore?.winner;
    const snapshot=m.valueSnapshot;
    const modelEligible=!!(snapshot?.fairP1>0 && snapshot?.fairP2>0 &&
        (!finished || (start && Date.parse(snapshot.ts)<Date.parse(start))));
    const best = list => list.reduce((i,n,k) => n == null || (i != null &&
      (winner==='p2' ? n >= list[i] : n <= list[i])) ? i : k,null);
    const s = row.marketSignal;
    const estimates=[s.elo.overall?.pct,s.elo.surface?.pct];
    const model = modelEligible ? 100*snapshot.fairP1/(snapshot.fairP1+snapshot.fairP2) : null;
    function side(s) {
      return Object.fromEntries(['open','now','close','openTs','nowTs','closeTs','nowObs','openObs'].map(k=>[k,s[k]??null]));
    }
    return plain({v:1, revision:rules.revision,stage,start,format:edge.matchFormat(m),modelEligible,
      best:finished?{book:best([s.pinnacle?.pct,s.book?.pct]),ratings:best(estimates),full:best([...estimates,model])}:null,
      quote:now && {p1:now.p1,p2:now.p2,book:now.book,at:now.at,src:now.src},
      card:card && {book:card.book,startTs:card.startTs,p1:side(card.p1),p2:side(card.p2)}, move,
      upset:u && {upset:u.upset,close:u.close,winner:u.winner,loser:u.loser},
      journey:j, right:j?.moved && ['p1','p2'].includes(winner) ? j.toward===winner : null});
  };
}

// Compile a server-only module from the dashboard's pure verdict functions.
// Only trusted checkout files are used at build time. No eval of request data.
export function verdictModule(){
  const model=productRules().model;
  return [
    "'use strict';",
    'const EDGE_PRED_EDGE='+model.predEdge+', EDGE_STRONG_TENTHS='+model.strong+';',
    'const edgePredOf = q => q;',
    ...['edgeNoVig','edgePredEdge','edgeVerdicts'].map(fn),
    'module.exports = edgeVerdicts;',
  ].join('\n');
}
