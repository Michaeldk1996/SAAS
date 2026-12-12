// Refresh of news-quotes/instagram-atp.json (founder 2026-12-09). atptour.com refuses scripts, so this runs in a real
// browser: open any atptour.com page, paste this into the console with CODES set to the ATP ids to read (the keys'
// ids in news-quotes/instagram-atp.json, plus any new ones), and copy the printed JSON. Each id's own player record
// (hero endpoint) gives the official Instagram link, birth date and nationality — the identity checks the table needs.
// Nothing is sent anywhere; it only reads.
const CODES = window.CODES || [];
(async () => {
  const out = {};
  for (let i = 0; i < CODES.length; i += 40) {
    await Promise.all(CODES.slice(i, i + 40).map(async (c) => {
      try {
        const h = await fetch('/en/-/www/players/hero/' + c + '?v=1').then((r) => (r.ok ? r.json() : null));
        const ig = h && ((h.SocialLinks || []).find((s) => s.SocialId === 'IG') || {}).SocialLink;
        out[c] = h ? { name: `${h.FirstName || ''} ${h.LastName || ''}`.trim(), birth: (h.BirthDate || '').slice(0, 10), nat: h.NatlId,
          handle: ig ? ((ig.match(/instagram\.com\/([^/?#\s]+)/i) || [])[1] || '').toLowerCase() || null : null } : null;
      } catch (e) { out[c] = null; }
    }));
  }
  console.log(JSON.stringify(out, null, 1));
})();
