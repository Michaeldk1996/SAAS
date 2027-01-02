'use strict';

// The original "pro" code meant Platinum when granted by BSP, Sharp+ otherwise.
// New grants use named plans. The source controls billing, never priority.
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
const sharp = ['moneyBoard','players','matchups','tournaments','streaks','tracker',
  'intel','records','moneyAlerts','medicalAlerts'];
const platinum = [...sharp,'momentum','tradingSheet'];
const syndicate = [...platinum,'model','valueBets'];
const plans = [[],sharp,platinum,syndicate].map(Object.freeze);
function features(data, now=Date.now()) {
  return plans[activeRank(data || {}, now)];
}
const tiers=Object.freeze({goldSharp:'sharp',goldSharp90:'sharp',platinum:'platinum'});
module.exports={planRank,rank:planRank,activeRank,features,tools:plans[3],tiers};

module.exports.planCodes=['sharp','edge','8','platinum','pro','9','syndicate','10'];
module.exports.requiresDeadline=['bsp','whop'];
