// Model page, Back (owner 2026-12-12): Match card and Head to Head opened from the Model leave a step the browser's
// Back button returns to. Back closes the Match card, or returns from Head to Head to the Model (the app's own trail).
// A step nothing answers to any more is passed through, so Back never looks dead. The SHIPPED functions run for real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'bsp-consult-dashboard.html'), 'utf8');
function fn(name) {
  const at = html.indexOf('\nfunction ' + name + '(');
  assert.ok(at >= 0, 'function ' + name + ' is in the dashboard');
  let depth = 0, i = html.indexOf('{', at);
  for (; i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) break; }
  return html.slice(at + 1, i + 1);
}
function boot() {
  const log = [];
  const st = { modal: false, trail: false };
  const ctx = {
    log, st,
    history: { pushState: (s) => log.push('push'), back: () => log.push('history.back') },
    sessionStorage: { setItem() {} },
    sfGoToH2H: (a, b) => log.push('h2h ' + a + ' ' + b),
    openAnalysisModal: id => { st.modal = true; log.push('card ' + id); },
    closeAnalysisModal: () => { st.modal = false; log.push('close card'); },
    sfAnalysisModalState: () => (st.modal ? { id: 'x' } : null),
    SfNav: { push: d => { st.trail = true; log.push('trail ' + d); }, canBack: () => st.trail, back: () => { st.trail = false; log.push('trail back'); } },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext('let edgeHist = 0;\n' + ['edgeHistPush', 'edgeGoH2H', 'edgeOpenCard', 'edgeOnPop'].map(fn).join('\n') + '\nthis.API = { edgeGoH2H, edgeOpenCard, edgeOnPop, hist: () => edgeHist };', ctx);
  return ctx;
}
let n = 0; const ok = (name, f) => { f(); n++; };

ok('Head to Head from the Model: the app trail and one browser step; Back returns to the Model', () => {
  const c = boot();
  c.API.edgeGoH2H({ preventDefault() {} }, '8781', '1906');
  assert.deepEqual(c.log, ['push', 'h2h 8781 1906', 'trail h2h'], 'the step first, so the pair lands in the new step’s address');
  c.API.edgeOnPop();
  assert.deepEqual(c.log.slice(3), ['trail back']);
  assert.equal(c.API.hist(), 0);
});
ok('Match card from the Model: one browser step; Back closes the card and stays on the Model', () => {
  const c = boot();
  c.API.edgeOpenCard('upcoming-1');
  assert.deepEqual(c.log, ['push', 'card upcoming-1'], 'the step is added before the card writes its own link into the address');
  c.API.edgeOnPop();
  assert.deepEqual(c.log.slice(2), ['close card']);
});
ok('a step nothing answers to (card closed by its X, or the reader moved on) is passed through', () => {
  const c = boot();
  c.API.edgeOpenCard('upcoming-1'); c.st.modal = false;
  c.API.edgeOnPop();
  assert.deepEqual(c.log.slice(2), ['history.back']);
});
ok('a Back the Model never caused is left alone', () => {
  const c = boot();
  c.API.edgeOnPop();
  assert.deepEqual(c.log, []);
});
ok('the page listens for Back, and the Match card link goes through edgeOpenCard', () => {
  assert.match(html, /window\.addEventListener\('popstate', edgeOnPop\)/);
  assert.match(html, /<a onclick="edgeOpenCard\('\$\{edgeJs\(id\)\}'\)">Match card/);
});
console.log(`model back: ${n} checks passed`);
