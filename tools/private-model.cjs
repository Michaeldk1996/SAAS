'use strict';
// Store the engine's exact output. One atomic commit makes the complete generation
// visible together. A failed, partial or superseded run cannot erase a good one.
const {readFile,writeFile,mkdir}=require('node:fs/promises');
const path=require('node:path');
const {gzipSync,gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const project='tennis-edge-75cd9';
const collection='syndicateModel';
const sha=b=>createHash('sha256').update(b).digest('hex');
const key=k=>typeof k==='string' && /^[a-zA-Z0-9_-]{1,100}$/.test(k);
const chunkSize=640*1024;
async function makeFiles(dir){
  const data=new Map();
  async function add(file,id,validate) {
    const bytes=await readFile(path.join(dir,file)), obj=JSON.parse(bytes);
    if(!validate(obj)) throw Error('Invalid model output '+id);
    const packed=gzipSync(bytes,{level:6}), count=Math.ceil(packed.length/chunkSize);
    if(count>10) throw Error('Oversize model file');
    const digest=sha(bytes);
    for(let i=0;i<count;i++){
      const payload=packed.subarray(i*chunkSize,(i+1)*chunkSize);
      data.set(i?id+'-part-'+i:id,{gzip:payload,sha256:digest,parts:count});
    }
    return obj;
  }
  const board=await add('model-output.json','board',b=>b.matches && typeof b.matches==='object' && Number.isFinite(Date.parse(b.generatedAt)));
  await add('draw-matches.json','draw',d=>d.matches && typeof d.matches==='object');
  const index=JSON.parse(await readFile(path.join(dir,'pair-prices-index.json'),'utf8'));
  if(!index.players?.length||!Number.isFinite(Date.parse(index.generatedAt))||!index.players.every(key)||
    new Set(index.players).size!==index.players.length)throw Error('Invalid player index');
  let pairs=0;
  for(const k of index.players){
    const d=await add('pair-prices/'+k+'.json','player_'+k,x=>
      String(x.key)===k && x.generatedAt===index.generatedAt && x.opp && typeof x.opp==='object');
    pairs+=Object.keys(d.opp).length;
  }
  if(!(pairs>0) || pairs!==2*index.stats.priced)throw Error('Incomplete pair generation');
  const meta={ids:[...data.keys()],board:Date.parse(board.generatedAt),players:Date.parse(index.generatedAt),priced:index.stats.priced};
  return {meta,data};
}
async function readBoard(db,id='board'){
  const first=await db.collection(collection).doc(id).get();
  if(!first.exists)throw Error('Missing private model');
  const head=first.data(), chunks=[head.gzip];
  for(let i=1;i<head.parts;i++)chunks.push((await db.collection(collection).doc(id+'-part-'+i).get()).get('gzip'));
  const result=gunzipSync(Buffer.concat(chunks));
  if(sha(result)!==head.sha256)throw Error('Inconsistent board');
  return result;
}
// The CDN stores only authenticated ciphertext. A new key for every run
// stays in Firestore, read on the same signed-in connection as the profile.
function seal(data){
  const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
  const secret=randomBytes(32), id=randomBytes(16).toString('hex');
  const outputs=new Map();
  for(const [filename,item] of data){
    if(/-part-\d+$/.test(filename))continue;
    const chunks=[item.gzip];
    for(let i=1;i<item.parts;i++)chunks.push(data.get(filename+'-part-'+i).gzip);
    const input=Buffer.concat(chunks);
    const iv=randomBytes(12),aad=Buffer.from(id+'/'+filename);
    const cipher=createCipheriv('aes-256-gcm',secret,iv);
    cipher.setAAD(aad);
    const bytes=Buffer.concat([cipher.update(input),cipher.final()]);
    const tag=cipher.getAuthTag();
    const check=createDecipheriv('aes-256-gcm',secret,iv);
    check.setAAD(aad);check.setAuthTag(tag);
    if(!Buffer.concat([check.update(bytes),check.final()]).equals(input))throw Error('Model packaging failed');
    outputs.set(filename,Buffer.concat([Buffer.from(id),iv,bytes,tag]));
  }
  return {entry:{id,secret:secret.toString('base64'),at:Date.now()},outputs};
}
async function publish(db,dir) {
  const {meta,data}=await makeFiles(dir);
  const {entry,outputs}=seal(data);
  const output=path.join(dir,'_site','member-data');
  await mkdir(output,{recursive:true});
  for (const [id,b] of outputs)await writeFile(path.join(output,id+'.bin'),b);
  // Keep the draw results available to all, but never publish their archived model rows.
  const draw=JSON.parse(await readFile(path.join(dir,'draw-matches.json'),'utf8'));
  for(const row of Object.values(draw.matches))delete row.model;
  await writeFile(path.join(dir,'_site','draw-matches.json'),JSON.stringify(draw));
  const ref=db.collection(collection);
  await db.runTransaction(async tx=>{
    const dest=ref.doc('manifest'), previous=await tx.get(dest), old=previous.data()||{};
    const keys=ref.doc('keys');
    const keyset=(await tx.get(keys)).get('recent')||[];
    if(old.board>meta.board||old.players>meta.players)throw Error('A newer model is already live');
    const retired=(old.ids||[]).filter(id=>!data.has(id));
    if(data.size+retired.length>490 || Array.from(data.values()).reduce((n,x)=>n+x.gzip.length,0)>8200000)
      throw Error('Model exceeds atomic batch budget');
    for(const id of retired)tx.delete(ref.doc(id));
    for(const [id,doc] of data)tx.set(ref.doc(id),doc);
    tx.set(dest,meta);
    // Allow for a previous Pages generation while a new snapshot propagates.
    tx.set(keys,{recent:[entry,...keyset.filter(k=>k.at>entry.at-86400000)].slice(0,128)});
  });
  console.log('Private model generation committed',meta.ids.length,'documents',meta.priced,'pairs');
}
async function main(cmd) {
  const service=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT||'{}');
  if(service.project_id!==project)throw Error('Unexpected model project');
  const admin=require('firebase-admin');
  admin.initializeApp({credential:admin.credential.cert(service),projectId:project});
  const db=admin.firestore();
  try{
    if(cmd==='restore'){
      await writeFile('model-output.published.json',await readBoard(db));
      await writeFile('draw-matches.published.json',await readBoard(db,'draw'));
    }
    else if(cmd==='publish')await publish(db,'.');
    else throw Error('Unknown command');
  }finally{await admin.app().delete();}
}
if(require.main===module)main(process.argv[2]).catch(e=>{console.error('Private model step failed',e.code||e.name);process.exitCode=1;});
module.exports={makeFiles,publish,readBoard,seal};
