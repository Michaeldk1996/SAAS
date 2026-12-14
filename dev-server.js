// Minimal static file server for local preview (no dependencies).
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 5500;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json',
  '.css': 'text/css', '.csv': 'text/csv', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};

const DROPS = 'https://stennisfy-drops.fly.dev';
let liveCfg = null;   // [match, url, key] read once from the live page
http.createServer((req, res) => {
  let filePath = decodeURIComponent(req.url.split('?')[0]);
  if (filePath === '/') filePath = '/bsp-consult-dashboard.html';
  const full = path.join(ROOT, filePath);
  if (!full.startsWith(ROOT)) { res.writeHead(403); res.end('Forbidden'); return; }
  // LIVE_DATA=https://app.stennisfy.com : data (.json) and files missing here come from the live app (the pipeline builds them, not this checkout).
  const LIVE = process.env.LIVE_DATA;
  // LIVE_DATA: the drops service only answers the live site's pages, so the local page asks this server instead (below)
  // and this server passes the request on. Local preview only; the published files are untouched.
  if (LIVE && filePath.startsWith('/__drops/')) {
    fetch(DROPS + req.url.slice('/__drops'.length)).then(async r => { res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json' }); res.end(Buffer.from(await r.arrayBuffer())); })
      .catch(() => { res.writeHead(502); res.end('drops service unreachable'); });
    return;
  }
  fs.readFile(full, async (err, data) => {
    if (LIVE && (err || filePath.endsWith('.json'))) {
      try {
        const r = await fetch(LIVE + req.url);
        if (r.ok) { res.writeHead(200, { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream' }); res.end(Buffer.from(await r.arrayBuffer())); return; }
      } catch (e) { /* offline: fall back to the local file */ }
    }
    if (res.headersSent) { res.end(); return; }   // the live answer broke off mid-body: end it, never answer twice (that stopped the server)
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    // PREVIEW_INJECT=<file> : design-preview markup appended to the dashboard for this local server only.
    if (process.env.PREVIEW_INJECT && filePath === '/bsp-consult-dashboard.html') data = data.toString().replace('</body>', fs.readFileSync(path.join(ROOT, process.env.PREVIEW_INJECT), 'utf8') + '</body>');
    // LIVE_DATA: the dashboard also gets the live app's public database address and key (the publish step fills these
    // placeholders on the live site), so database reads such as the prediction market prices work in the local preview.
    if (LIVE && filePath === '/bsp-consult-dashboard.html') {
      try {
        liveCfg = liveCfg || (await (await fetch(LIVE + '/')).text()).match(/window\.SUPABASE_URL\s*\|\|\s*'(https:[^']+)';\s*window\.SUPABASE_ANON_KEY\s*=\s*window\.SUPABASE_ANON_KEY\s*\|\|\s*'([^']+)'/);
        if (liveCfg) data = data.toString().split('__SUPABASE_URL__').join(liveCfg[1]).split('__SUPABASE_ANON_KEY__').join(liveCfg[2]);
      } catch (e) { /* offline: the placeholders stay, the page falls back to the files */ }
    }
    if (LIVE && filePath.endsWith('.js') && data.includes(DROPS)) data = data.toString().split(DROPS).join('/__drops');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => console.log(`Serving ${ROOT} on http://localhost:${PORT}`));
