#!/usr/bin/env node
/**
 * TEN-150 Entry-Lists ADVANCE source  (ticktocktennis.com).
 *
 * Fetches the data file of the ATP entry-list page (https://entries.ticktocktennis.com/atp
 * loads data-atp.js: `window.TTT_LISTS.atp = {updated, weeks:[{label, date, tiers}]}`, pure
 * JSON — the site's redesign of late Dec 2026; before it the page embedded four
 * `atpData.weekN = {...}` literals), normalises it onto our schema, matches
 * player names onto our internal player keys, and writes entry_lists_advance.json
 * -- but ONLY after the fail-closed QA gate passes.
 *
 * This is the ADVANCE source: acceptance lists for upcoming weeks BEFORE the real
 * draw is posted. Our own protennislive mds/qs parser (build-entry-lists.py)
 * remains the near-event DRAW source; the frontend layers the two into a
 * two-regime view (advance list -> real draw once it lands). This script does
 * not touch that parser or its entry_lists.json shard.
 *
 * Design rules honoured (founder, TEN-150):
 *   - Tournament discovery comes from the source itself (no hand-seeded list).
 *   - One fetch per run (single GET, cached shard). Do NOT hammer the source.
 *   - Never fabricate/approximate. Missing data is null (a dash), never a zero.
 *   - Pending means pending: a tournament with no published list is `pending`
 *     with null counts, never MD 0.
 *   - Fail loudly: if the page changes shape or blocks us, we do NOT overwrite a
 *     good shard with garbage. We carry the last-known shard forward, flag it
 *     `fetchStatus:"stale"` with the reason and the age, and let the page state
 *     that it could not update. With no prior shard we exit non-zero (publish
 *     nothing) so the page shows "unavailable", not a fake empty list.
 *
 * Run:  node tools/entry-lists/build-entry-lists-advance.mjs
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const PROFILES_JSON = path.join(REPO_ROOT, "player-profiles.json");
const OUT_JSON = process.env.ENTRY_LISTS_OUT || path.join(REPO_ROOT, "entry_lists_advance.json");   // env: tests / probes
const SOURCE_URL = "https://entries.ticktocktennis.com/atp";          // the page (the shard's sourceUrl)
const DATA_URL = "https://entries.ticktocktennis.com/data-atp.js";    // the one file fetched: the page's data
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/128.0 Safari/537.36";

// ticktock's per-week tier buckets -> our canonical tier label.
const TIER_MAP = {
  gs: "Grand Slam",
  atp1000: "ATP 1000",
  atp500: "ATP 500",
  atp250: "ATP 250",
  atp125: "Challenger",
  itf: "ITF",
};
const TIERS = Object.keys(TIER_MAP);

const IOC_TO_COUNTRY = {
  ARG: "Argentina", AUS: "Australia", AUT: "Austria", BEL: "Belgium",
  BIH: "Bosnia and Herzegovina", BLR: "Belarus", BOL: "Bolivia", BRA: "Brazil",
  BUL: "Bulgaria", CAN: "Canada", CHI: "Chile", CHN: "China", COL: "Colombia",
  CRO: "Croatia", CZE: "Czech Republic", DEN: "Denmark",
  DOM: "Dominican Republic", ECU: "Ecuador", EGY: "Egypt", ESP: "Spain",
  EST: "Estonia", FIN: "Finland", FRA: "France", GBR: "United Kingdom",
  GEO: "Georgia", GER: "Germany", GRE: "Greece", HUN: "Hungary", IND: "India",
  ISR: "Israel", ITA: "Italy", JOR: "Jordan", JPN: "Japan", KAZ: "Kazakhstan",
  KOR: "South Korea", LAT: "Latvia", LTU: "Lithuania", MDA: "Moldova",
  MEX: "Mexico", MON: "Monaco", NED: "Netherlands", NOR: "Norway", PER: "Peru",
  POL: "Poland", POR: "Portugal", ROU: "Romania", RSA: "South Africa",
  RUS: "Russia", SRB: "Serbia", SUI: "Switzerland", SVK: "Slovakia",
  SLO: "Slovenia", SWE: "Sweden", TPE: "Chinese Taipei", TUN: "Tunisia",
  TUR: "Turkey", UKR: "Ukraine", URU: "Uruguay", USA: "USA", UZB: "Uzbekistan",
  VEN: "Venezuela",
};

function log(...a) { console.error(...a); }

function deaccent(s) {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function slugify(s) {
  return deaccent(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// --- fetch (single GET; retry only on transient network error, still one URL) -
async function fetchPage() {
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 30000);
      const res = await fetch(DATA_URL, {
        headers: { "User-Agent": UA, "Accept": "*/*" },
        signal: ctrl.signal,
      });
      clearTimeout(to);
      if (res.status !== 200) {
        lastErr = `HTTP ${res.status}`;
        // a hard status (403/404/451) will not change on retry -> stop early
        if (res.status !== 429 && res.status < 500) break;
      } else {
        const html = await res.text();
        if (html && html.length > 5000) return { html, status: 200 };
        lastErr = `suspiciously small body (${html ? html.length : 0} bytes)`;
      }
    } catch (e) {
      lastErr = String(e && e.message ? e.message : e);
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 4000));
  }
  return { html: null, status: 0, error: lastErr };
}

// --- parse the data file -------------------------------------------------------
// `window.TTT_LISTS.atp = {"tour":"atp","updated":"2027-01-01T11:34:00-05:00","updatedText":"Jan 1, 11:34 AM EST",
//  "weeks":[{"label":"Jan 4","date":"2027-01-04","tiers":{"gs":[…],"atp250":[{name, main, wc, qual, qnext}]}}]};`
// Pure JSON, so it is JSON.parse'd: remote content is never eval'd (this runs in the cron, which holds a push
// credential). Anything that is not this shape throws -> the caller carries the prior shard forward as stale.
export function parseLists(src) {
  const m = src.match(/TTT_LISTS\.atp\s*=\s*/);
  if (!m) throw new Error("structure changed: no TTT_LISTS.atp in the data file");
  const d = JSON.parse(src.slice(m.index + m[0].length, src.lastIndexOf("}") + 1));
  if (!Array.isArray(d.weeks) || !d.weeks.length) throw new Error("structure changed: 0 weeks in the data file");
  const weeks = d.weeks.map((w) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(w.date || "") || !w.tiers || typeof w.tiers !== "object")
      throw new Error(`structure changed: week ${JSON.stringify(w.label)} has no date or no tiers`);
    // a bucket we do not know would drop its tournaments without a word
    const unknown = Object.keys(w.tiers).filter((k) => !TIERS.includes(k));
    if (unknown.length) throw new Error(`structure changed: unknown tier bucket ${unknown.join(", ")}`);
    // the date is the week's Monday already; snap to ISO Monday defensively.
    const day = new Date(w.date + "T00:00:00Z");
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    return { label: w.label || w.date, weekStart: day.toISOString().slice(0, 10), tiers: w.tiers };
  });
  const t = Date.parse(d.updated);   // the source's own ISO stamp with its offset
  return { weeks, pub: { raw: d.updatedText || null, iso: Number.isNaN(t) ? null : new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") } };
}

// --- player-key normalisation -------------------------------------------------
function buildProfileIndex(profiles) {
  const players = profiles.players || profiles;
  const idx = new Map();
  for (const key of Object.keys(players)) {
    const nm = (players[key].name || "").trim();
    if (!nm.includes(".")) continue;
    const initial = nm.split(".", 1)[0].trim().toUpperCase();
    const surname = deaccent(nm.slice(nm.indexOf(".") + 1).trim()).toLowerCase();
    if (!surname) continue;
    const k = surname + "|" + initial;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push({ key, country: (players[key].country || "").trim() });
  }
  return idx;
}

// ticktock name is "First Last(s)": initial from first token, surname from rest.
function normaliseKey(idx, fullName, ioc) {
  if (!fullName) return null;
  const toks = deaccent(fullName).trim().split(/\s+/);
  if (toks.length < 2) return null;
  const initial = toks[0][0].toUpperCase();
  const surname = toks.slice(1).join(" ").toLowerCase();
  const cands = idx.get(surname + "|" + initial);
  if (!cands || !cands.length) return null;
  if (cands.length === 1) return cands[0].key;
  const want = ioc ? IOC_TO_COUNTRY[ioc] : null;
  if (want) {
    const filt = cands.filter((c) => c.country === want);
    if (filt.length === 1) return filt[0].key;
  }
  return null;
}

// --- tournament + player shaping ---------------------------------------------
function splitNameSurface(rawName) {
  // "Genoa (CH 125) - Claycourt" -> {display:"Genoa (CH 125)", surface:"Clay"}
  let display = rawName || "";
  let surface = null;
  const dash = display.lastIndexOf(" - ");
  if (dash > -1) {
    const tail = display.slice(dash + 3).trim();
    const s = tail.toLowerCase();
    if (s.startsWith("clay")) surface = "Clay";
    else if (s.startsWith("hard")) surface = "Hard";
    else if (s.startsWith("grass")) surface = "Grass";
    else if (s.startsWith("carpet")) surface = "Carpet";
    if (surface) display = display.slice(0, dash).trim();
  }
  return { display, surface };
}

function cityFromName(display) {
  // clean location: drop a trailing tier parenthetical "(CH 125)"/"(250)" and a
  // leading ITF prize prefix "M25 "/"W15 ". Keeps a genuine location paren like
  // "China Open (Beijing)". Falls back to the display if nothing is left.
  let c = display.replace(/\s*\((?:CH|M|W)?\s*\d{2,4}\)\s*$/i, "").trim();
  c = c.replace(/^(?:M15|M25|W15|W25|W35|W50|W75|W100|ITF)\s+/i, "").trim();
  return c || display.trim();
}

function shapePlayer(row, section, idx) {
  // row = [rank|null, name, ioc, optionalFlag]
  const rank = row[0];
  const name = row[1];
  const ioc = row[2] || null;
  const flag = row.length > 3 ? row[3] : null;
  let status;
  if (section === "wc" || section === "qualWc") status = "WC";
  else if (section === "alt" || section === "qualAlt" || section === "qnext") status = "ALT";
  else if (section === "qual") status = "Q";
  else status = "DA";
  // an eligibility flag (PR/NG/JR/protected) overrides the plain DA/Q label.
  // "WC" on a qualifying row = a qualifying wild card (its own `qualWc` list before the Dec 2026 redesign).
  if (flag && ["PR", "NG", "JR", "SE", "LL", "CO", "WC"].includes(flag)) status = flag;
  return {
    name,
    rank: Number.isInteger(rank) ? rank : (typeof rank === "number" ? rank : null),
    country: ioc,
    status,
    seed: null,
    playerKey: normaliseKey(idx, name, ioc),
  };
}

function shapeTournament(t, tier, weekStart, weekLabel, published, idx) {
  const { display, surface } = splitNameSurface(t.name || "");
  const city = cityFromName(display);
  const canonicalTier =
    tier === "atp125" && /\bCH\b|\bch\s*125|\(125\)/i.test(t.name || "")
      ? "Challenger" : TIER_MAP[tier];

  const base = {
    regime: "advance",
    tour: "ATP",
    tournamentId: "ttt:" + weekStart + ":" + (slugify(city) || slugify(display) || "t"),
    name: display || null,
    city: city || null,
    country: null, // ticktock does not expose a country field distinct from city
    tier: canonicalTier,
    surface: surface,
    weekStart,
    week_label: weekLabel,
    startDate: weekStart,
    sourcePublished: published,
    status: "active",
    // TEN-242 item 6.3 (founder-authorised 2026-09-19). This base object is
    // returned UNCHANGED for a pending tournament, so `ALT: 0` was shipping a
    // fabricated count on every not-yet-published event: MD and Q correctly
    // dashed while Alt showed a measured-looking 0. Measured on the deployed
    // shard the day it was found: 25 of 71 rows. Null is the only honest value
    // for "we have not fetched this list". A tournament that IS loaded and
    // genuinely has no alternates still gets a real 0 from reserves.length below
    // - null and 0 are now different facts, and the renderer prints them
    // differently. This file's own rule, line 20: missing data is null, never 0.
    counts: { MD: null, Q: null, ALT: null },
    sections: [],
  };

  if (t.cancelled) {
    base.status = "cancelled";
    return base;
  }

  const md = [
    ...(t.main || []).map((r) => shapePlayer(r, "main", idx)),
    ...(t.wc || []).map((r) => shapePlayer(r, "wc", idx)),
  ];
  const q = [
    ...(t.qual || []).map((r) => shapePlayer(r, "qual", idx)),
    ...(t.qualWc || []).map((r) => shapePlayer(r, "qualWc", idx)),
  ];
  const reserves = [
    ...(t.alt || []).map((r) => shapePlayer(r, "alt", idx)),
    ...(t.qualAlt || []).map((r) => shapePlayer(r, "qualAlt", idx)),
    ...(t.qnext || []).map((r) => shapePlayer(r, "qnext", idx)),
  ];

  // A tournament ticktock lists but with no players anywhere is genuinely
  // not-yet-published -> pending, null counts (a dash), never MD 0.
  if (!md.length && !q.length && !reserves.length) {
    base.status = "pending";
    return base;
  }

  base.counts.MD = md.length || null;
  base.counts.Q = q.length || null;
  base.counts.ALT = reserves.length;
  if (md.length) base.sections.push({ title: "Main Draw", players: md });
  if (q.length) base.sections.push({ title: "Qualifying", players: q });
  if (reserves.length) base.sections.push({ title: "Alternates & Reserves", players: reserves });
  return base;
}

// --- fail-closed QA gate ------------------------------------------------------
function validate(shard) {
  const errs = [];
  if (shard.source !== "ticktocktennis") errs.push("source tag wrong");
  const ts = shard.tournaments;
  if (!Array.isArray(ts)) return ["tournaments is not an array"];
  if (shard.fetchStatus === "ok" && ts.length === 0)
    errs.push("fresh fetch produced 0 tournaments (source shape likely changed)");
  const weeks = new Set();
  let playerTotal = 0;
  for (const t of ts) {
    if (!t.weekStart) errs.push(`tournament ${t.name} missing weekStart`);
    else weeks.add(t.weekStart);
    if (!["active", "pending", "cancelled"].includes(t.status))
      errs.push(`tournament ${t.name} bad status ${t.status}`);
    const c = t.counts || {};
    // no fabricated zeros: an active tournament must have a positive MD or Q,
    // never 0. Absent draw -> null (dash). 0 is illegal.
    if (t.status === "active") {
      if (c.MD === 0) errs.push(`${t.name}: active with MD 0 (must be null or >0)`);
      if (c.Q === 0) errs.push(`${t.name}: active with Q 0 (must be null or >0)`);
      if (!(t.sections && t.sections.length))
        errs.push(`${t.name}: active with no sections`);
    }
    if (t.status === "pending") {
      // ALT is checked alongside MD/Q: the gate used to police two of the three
      // counts, which is exactly how the fabricated `ALT: 0` passed QA for as
      // long as it did (TEN-242 item 6.3).
      if (c.MD !== null || c.Q !== null || c.ALT !== null)
        errs.push(`${t.name}: pending must have null MD/Q/ALT`);
    }
    for (const s of t.sections || []) {
      for (const p of s.players || []) {
        playerTotal++;
        if (!p.name) errs.push(`${t.name}: player with no name`);
        if (p.rank === 0) errs.push(`${t.name}: player rank 0 (must be null or >0)`);
      }
    }
  }
  if (shard.fetchStatus === "ok" && playerTotal === 0)
    errs.push("fresh fetch produced 0 players");
  return errs;
}

function readPrior() {
  try {
    return JSON.parse(fs.readFileSync(OUT_JSON, "utf8"));
  } catch {
    return null;
  }
}

function writeAtomic(obj) {
  const tmp = OUT_JSON + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, OUT_JSON);
}

// The source could not be read: carry the last-known shard forward, flagged stale (the page says it could not
// update; the workflow's last step turns the run red). With no prior shard, publish nothing (exit 1).
function carryStale(reason, nowIso) {
  log("SOURCE NOT READ:", reason);
  const prior = readPrior();
  if (!prior) { log("no prior shard to carry forward -> publishing nothing (exit 1)"); process.exit(1); }
  prior.fetchStatus = "stale";
  prior.fetchedAt = nowIso;
  prior.fetchError = reason;
  writeAtomic(prior);
  log(`carried prior shard forward as STALE (data from ${prior.generatedAt}).`);
}

async function main() {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const profiles = JSON.parse(fs.readFileSync(PROFILES_JSON, "utf8"));
  const idx = buildProfileIndex(profiles);
  log(`loaded ${Object.keys(profiles.players || profiles).length} profiles -> ${idx.size} (surname|initial) keys`);

  const { html, status, error } = await fetchPage();

  if (!html) return carryStale(`fetch failed (${error || "status " + status})`, nowIso);
  let weeks, pub;
  try {
    ({ weeks, pub } = parseLists(html));
  } catch (e) {
    return carryStale("parse failed: " + String(e && e.message ? e.message : e), nowIso);
  }

  const tournaments = [];
  weeks.forEach(({ weekStart, label, tiers }) => {
    for (const tier of TIERS) {
      for (const t of tiers[tier] || []) {
        tournaments.push(
          shapeTournament(t, tier, weekStart, label, pub.iso, idx)
        );
      }
    }
  });

  const shard = {
    schemaVersion: 2,
    source: "ticktocktennis",
    sourceUrl: SOURCE_URL,
    generatedAt: nowIso,
    fetchedAt: nowIso,
    fetchStatus: "ok",
    fetchError: null,
    sourcePublished: pub.iso,
    sourcePublishedRaw: pub.raw,
    upstream: null, // no vendor/API attribution found in the page payload
    tournaments,
  };

  const errs = validate(shard);
  if (errs.length) {
    log("QA GATE FAILED — committed shard left untouched:");
    for (const e of errs) log("  - " + e);
    process.exit(1);
  }

  writeAtomic(shard);
  const players = tournaments.reduce(
    (n, t) => n + (t.sections || []).reduce((m, s) => m + s.players.length, 0), 0);
  const byTier = {};
  tournaments.forEach((t) => { byTier[t.tier] = (byTier[t.tier] || 0) + 1; });
  log(`\nPublished ${OUT_JSON}`);
  log(`  weeks: ${[...new Set(tournaments.map((t) => t.weekStart))].sort().join(", ")}`);
  log(`  tournaments: ${tournaments.length}  players: ${players}`);
  log(`  by tier: ${JSON.stringify(byTier)}`);
  log(`  sourcePublished: ${pub.raw} (${pub.iso})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]))
  main().catch((e) => { log("FATAL", e); process.exit(1); });
