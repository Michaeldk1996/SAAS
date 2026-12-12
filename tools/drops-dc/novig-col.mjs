// founder 2026-12-07: the opened card's book tables get a "No vig" column beside Now (each book's own price with its
// margin removed, devig.js power method). Applied to the generated dcDrawer, since the locked template has no such column.
function sub(s, from, to, n) { const k = s.split(from).length - 1; if (k !== n) throw new Error(`"${from}" found ${k}x, expected ${n}`); return s.split(from).join(to); }
export function addNoVig(drw) {
  drw = sub(drw, 'grid-template-columns:minmax(0,1fr) 68px 68px 76px;', 'grid-template-columns:minmax(0,1fr) 58px 58px 62px 62px;', 4);
  drw = sub(drw, '<span style="text-align:center;">Now</span>',
    '<span style="text-align:center;">Now</span><span title="Each book\'s own price with its margin removed (both sides, power method). Compare it with Now." style="text-align:center; cursor:help;">No vig</span>', 2);
  const nowCell = 'font-size:15px; font-weight:700; color:${E(k.ncol)};">${E(k.now)}</span>';
  drw = sub(drw, nowCell, nowCell + '<span title="${E(k.nvTip)}" style="font-family:\'IBM Plex Mono\',monospace; font-variant-numeric:tabular-nums; text-align:center; white-space:nowrap; font-size:12.5px; color:var(--do2-text2);">${E(k.nv)}</span>', 2);
  return drw;
}
