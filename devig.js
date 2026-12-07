// =================================================================
// DEVIG — remove the bookmaker margin from a two-way price pair (founder 2026-12-07)
// -----------------------------------------------------------------
// Power method: raise both implied chances (1/price) to the same power k, chosen so they sum to exactly 1.
// It puts more of the margin on the longer price (favourite–longshot bias). Matches OddsHub's no-vig figures
// exactly (Pinnacle 2.03 / 1.787 -> 2.1476 / 1.8714; 1.054 / 7.98 -> 1.0711 / 15.065).
// UMD: node builders require() it, the page reads window.Devig (loaded before picks-core.js).
// =================================================================
(function (root) {
'use strict';

function implied(price) { return typeof price === 'number' && isFinite(price) && price > 1 ? 1 / price : null; }

/** Fair chances [pA, pB] (sum 1) from two prices, or null when either price is missing or not above 1. */
function fairPair(priceA, priceB) {
  const a = implied(priceA), b = implied(priceB);
  if (a == null || b == null) return null;
  const sum = (k) => Math.pow(a, k) + Math.pow(b, k);
  // sum(k) falls as k grows; a book with a margin needs k > 1, one under 100% (an arb pair) needs k < 1
  let lo = 0, hi = 1;
  while (sum(hi) > 1) { lo = hi; hi *= 2; }
  for (let i = 0; i < 100; i++) { const k = (lo + hi) / 2; if (sum(k) > 1) lo = k; else hi = k; }
  const k = (lo + hi) / 2;
  return [Math.pow(a, k), Math.pow(b, k)];
}

/** Fair chance of side A, or null. */
function fairChance(priceA, priceB) { const f = fairPair(priceA, priceB); return f ? f[0] : null; }

const api = { fairPair, fairChance };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.Devig = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
