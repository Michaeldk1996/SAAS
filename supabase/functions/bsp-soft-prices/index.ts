// Narrow server-to-server bridge to the existing pre-match recorder.
// Deployment substitutes only a digest. The reader credential stays with BSP.
import { Buffer } from 'node:buffer';
import { timingSafeEqual, createHash } from 'node:crypto';
const expected = '__READER_FINGERPRINT__';
const labels = ['Bet365', 'Superbet'];
const DAY = 86400000;
const headers = {'Content-Type':'application/json','Cache-Control':'private, no-store'};
const respond = (value: unknown, status = 200) => new Response(JSON.stringify(value),{status, headers});
const valid = (date: string) => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0,10) === date;
type Pair = [string,number|null,number|null];
type EventRow = {home:string,away:string,start_at:string,live_from:string|null,books:Record<string,Pair[]>};
type Snapshot = {events:EventRow[],generated_at:string,polled_ok_at: Record<string,string>,books:string[]};
function trim(data: Snapshot) {
  if(!Array.isArray(data?.events)||data.events.length>=3000||!Array.isArray(data.books))throw Error('incomplete');
  const books=labels.filter(b=>data.books.includes(b));
  const polled_ok_at=Object.fromEntries(books.map(b=>[b,data.polled_ok_at?.[b]||null]));
  const events=[];
  for(const e of data.events) {
    if(!e?.home||!e.away||!e.start_at)continue;
    const pairs: Record<string,Pair[]>={};
    for(const b of books){
      const last=e.books?.[b]?.at(-1);
      if(Array.isArray(last)&&last.length===3)pairs[b]=[last];
    }
    if(!Object.keys(pairs).length)continue;
    events.push({home:e.home,away:e.away,start_at:e.start_at,live_from:e.live_from||null,books:pairs});
  }
  return {generated_at:data.generated_at,books,polled_ok_at,events};
}
async function read(day:number) {
  const url=Deno.env.get('SUPABASE_URL')!;
  const key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}')?.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!key||!url)throw Error('reader unavailable');
  const auth=new Headers({apikey:key,'Content-Type':'application/json'});
  if(key.startsWith('eyJ'))auth.set('Authorization','Bearer '+key);
  const result=await fetch(url+'/rest/v1/rpc/chart_book_series',{
    method:'POST',headers:auth,redirect:'error',signal:AbortSignal.timeout(6000),
    body:JSON.stringify({p_from:new Date(day-DAY),p_to:new Date(day+2*DAY)})
  });
  if(!result.ok)throw Error('recorder unavailable');
  return trim(await result.json());
}
const days=new Map<number,{until:number,job:ReturnType<typeof read>}>();
Deno.serve(async(req:Request)=>{
  if(req.method!=='POST')return respond({},405);
  const token=req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if(!token||!/^[a-f0-9]{64}$/.test(expected)||
     !timingSafeEqual(createHash('sha256').update(token).digest(),Buffer.from(expected,'hex')))return respond({},403);
  const day=new URL(req.url).searchParams.get('day')||'';
  if(!valid(day))return respond({},400);
  const key=Date.parse(day),now=Date.now(),today=Math.floor(now/DAY)*DAY;
  if(key<today-DAY||key>today+30*DAY)return respond({},400);
  for(const [n,d] of days)if(d.until<=now)days.delete(n);
  if(!days.has(key))days.set(key,{job:read(key),until:now+20000});
  try{return respond(await days.get(key)!.job)}
  catch{days.delete(key);return respond({},503)}
});
