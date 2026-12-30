'use strict';
// The API-Tennis numeric player key and Tennis Abstract's player.cgi ID
// are linked by the existing Stennisfy splits export. Display names in
// the app, search order and the legacy surname/initial key are not IDs.
const fs = require('node:fs');
const path = require('node:path');
const numeric = id => typeof id === 'string' && /^\d{1,12}$/.test(id);
function unique(map, k, v) {
  if (k) map.set(k, map.has(k) ? null : v);
}
function legacyName(s) {
  return typeof s === 'string' ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '') : '';
}
function readProfiles(dir) {
  const profiles = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!/^\d+\.json$/.test(file)) continue;
    const { key, taId, fullName } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (String(key) + '.json' !== file) throw Error('Mismatched player ID in ' + file);
    profiles.push({ key: String(key), taId, fullName });
  }
  return profiles;
}
function playerKeys(feed, profiles) {
  const legacy = !Object.hasOwn(feed, 'taIds');
  const forbidden = new Set(feed.ambiguous || []);
  const byReport = new Map(), owners = new Map(), byId = new Map();
  // Only old snapshots lack the link column. In this case require a
  // unique complete TA name from its own verified profile on both sides.
  for (const field of Object.keys(feed.elo || {})) {
    const ref = legacy ? legacyName(feed.names?.[field]) : feed.taIds?.[field];
    if (typeof ref === 'string' && ref.trim()) unique(byReport, ref, forbidden.has(field) ? null : field);
  }
  for (const { key, taId, fullName } of profiles) {
    if (!numeric(key) || typeof taId !== 'string' || !taId.trim()) continue;
    const ref = legacy ? legacyName(fullName) : taId;
    unique(owners, ref, key);
    unique(byId, key, ref);
  }
  const pairs = {};
  for (const [id, ref] of byId) {
    if (!ref || owners.get(ref) !== id) continue;
    const field = byReport.get(ref);
    if (field && feed.elo[field]?.all?.rating > 0) pairs[id] = field;
  }
  return pairs;
}
module.exports = { playerKeys, readProfiles };
