'use strict';
// Only accept one complete, dated tour report, in the provider's original rank order.
const first = 'https://www.tennisabstract.com/cgi-bin/elo-ratings.cgi?t=atp&v=elo';
function text(s) {
  return s.replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' ')
    .replace(/&(?:ndash|#8211);/gi, '–').replace(/&amp;/g, '&')
    .replace(/&(?:apos|rsquo);/g, "'").replace(/&#(x[0-9a-f]+|\d+);/gi,
      (_, n) => String.fromCodePoint(Number(n.startsWith('x') ? '0'+n : n)))
    .replace(/\s+/g, ' ').trim();
}
function stamp(s) {
  const match = /Updated\s+([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})\.?\s*Sorted by Elo\b/i.exec(s);
  if (!match) throw Error('Missing weekly date or unexpected Elo sort');
  const date = new Date(match[1]+' '+match[2]+', '+match[3]+' UTC');
  if (date.getUTCDate() !== +match[2] || date > new Date()) throw Error('Invalid weekly date');
  return date.toISOString().slice(0,10);
}
function parse(html) {
  const plain = text(html), date = stamp(plain);
  const range = /([\d,]+)\s*[-–]\s*([\d,]+) of ([\d,]+)\b/i.exec(plain);
  if (!range) throw Error('Missing page range');
  const [start,end,total] = range.slice(1).map(x => +x.replace(/,/g,''));
  if (total < 300 || total > 10000 || start < 1 || end < start || end > total) throw Error('Invalid weekly range');
  if (!/hElo Rank hElo cElo Rank cElo gElo Rank gElo Peak Elo Peak Month/i.test(plain)) throw Error('Elo columns changed');
  const rows = [];
  for (const tr of html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || []) {
    const cells = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1]);
    if (!cells.length) continue;
    const c = cells.map(text), rank = start+rows.length;
    const id = /player\.cgi\?p=([^&"'\s>]+)/i.exec(cells[1]||'');
    if (c.length !== 14 || Number(c[0]) !== rank || !id || !c[1] ||
        ![3,5,7,9].every(i => /^\d+(?:\.\d+)?$/.test(c[i]) && +c[i]>0 && +c[i]<=3500) ||
        ![4,6,8].every(i=>/^\d+$/.test(c[i]) && +c[i]>0)) throw Error('Incomplete Elo row '+rank);
    let month = null, peak = null;
    if (/^\d+(?:\.\d+)?$/.test(c[10])) {
      peak = c[10];
      if (!/^[a-z]{3,9} \d{4}$/i.test(c[11]) || +peak < +c[3]) throw Error('Invalid peak at rank '+rank);
      month = new Date('1 '+c[11]+' UTC').toISOString().slice(0,7);
    }
    rows.push([null,decodeURIComponent(id[1]),c[1],...c.slice(2,10),peak,month]);
  }
  if (rows.length !== end-start+1) throw Error('Missing weekly rows at '+start);
  const link = (html.match(/<a\b[^>]*>/gi)||[]).find(a=>/rel=["']next["']/i.test(a));
  const next = link && /href=["']([^"']+)["']/i.exec(link)?.[1]?.replace(/&amp;/g,'&');
  if (!!next !== (end<total)) throw Error('Incomplete weekly pagination');
  return {date,start,end,total,rows,next};
}
async function report(request=fetch, pause=ms=>new Promise(r=>setTimeout(r,ms))) {
  let url=first, date, total, page=0, prev=Infinity;
  const ids=new Set(), rows=[];
  while(url) {
    const u=new URL(url,first), q=u.searchParams;
    if (u.origin!==new URL(first).origin || u.pathname!=='/cgi-bin/elo-ratings.cgi' || u.username || u.password ||
        q.get('t')!=='atp' || q.get('v')!=='elo' || +(q.get('page')||1)!==++page || page>100) throw Error('Unexpected weekly link');
    if(page>1) await pause(9000);
    let res;
    for(let retry=0;retry<=3;retry++) {
      res=await request(u.href,{headers:{'User-Agent':'bsp-consult'},signal:AbortSignal.timeout(30000),redirect:'error'});
      if(res.status!==429 || retry===3) break;
      const after=res.headers.get('retry-after');
      const wait=Math.max(60000*2**retry, Number(after)*1000 || Date.parse(after)-Date.now() || 0);
      if(wait>600000) break;
      console.log('Weekly provider rate limit, pausing',Math.ceil(wait/1000),'seconds');
      await pause(wait);
    }
    if(!res.ok) throw Error('Weekly page '+page+' returned HTTP '+res.status);
    const p=parse(await res.text());
    date ||= p.date; total ||= p.total;
    if(p.date!==date || p.total!==total || p.start!==rows.length+1) throw Error('Mixed weekly pages');
    for(const row of p.rows) {
      if(ids.has(row[1]) || +row[4]>prev) throw Error('Duplicate or unordered row '+(rows.length+1));
      prev=+row[4]; ids.add(row[1]); rows.push(row);
    }
    url=p.next;
  }
  if(rows.length!==total || rows.filter(r=>r[11]).length < .95*total) throw Error('Incomplete weekly report');
  return {date,rows};
}
module.exports={first,parse,report};
