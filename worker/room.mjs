import {proofRequest} from './proofs.mjs';
const paths=['units','people','requests','orders','items','ownership','handover','meters','invoices','charges','credits','payments','rates','audit'];
const maxLength=2_800_000;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
function pieces(value){
 const parts=[];
 for(let i=0;i<value.length;){
  let next=Math.min(value.length,i+180_000);
  const lead=value.charCodeAt(next-1);
  if(next<value.length&&lead>=0xD800&&lead<=0xDBFF) next--;
  parts.push(value.slice(i,next));i=next;
 }
 return parts;
}
async function roomDigest(code){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code));
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
async function read(db,id){
 const results=await db.batch([
   db.prepare('SELECT revision FROM pms2_demo_rooms WHERE id = ?').bind(id),
   db.prepare('SELECT value FROM pms2_demo_parts WHERE room = ? ORDER BY idx').bind(id)
 ]);
 const entry=results[0].results[0];
 if(!entry?.revision||!results[1].results.length) return null;
 return {revision:entry.revision,state:JSON.parse(results[1].results.map(r=>r.value).join(''))};
}
// Store independently addressed, compressed ledger pages. A room publishes only
// after every page has arrived and the original revision is still current.
const fail=(error,status=400)=>json({error},status);
const stale=()=>fail('Data berubah di perangkat lain. Muat ulang sebelum mengulangi perubahan.',409);
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const roomLimit=64*1024*1024, bundleLimit=800000, maxPages=4096;
const versionOK=r=>Number.isSafeInteger(r)&&r>=0;
const sameRev='EXISTS (SELECT 1 FROM pms2_demo_rooms WHERE id=? AND revision=?)';
const one=async(db,sql,...params)=>(await db.batch([db.prepare(sql).bind(...params)]))[0].results[0];
const manifestValid=rows=>Array.isArray(rows)&&rows.length>0&&rows.length<=maxPages&&
 rows.every(r=>Array.isArray(r)&&r.length===4&&typeof r[0]==='string'&&/^(?:meta|\d{1,6}:\d{1,9}):\d{1,6}$/.test(r[0])&&hex(r[1])&&hex(r[2])&&
 Number.isSafeInteger(r[3])&&r[3]>0&&r[3]<=300000)&&rows.some(r=>r[0]==='meta:0')&&
 new Set(rows.map(r=>r[0])).size===rows.length&&rows.reduce((n,r)=>n+r[3],0)<=roomLimit;
async function ledgerRequest(request,db,id,op){
 const method=request.method;
 if(op==='head'&&method==='GET'){
  const since=Number(request.headers.get('X-PMS-Revision')||-1);
  const head=await one(db,'SELECT r.revision AS revision,h.revision AS version,CASE WHEN r.revision<>? THEN h.manifest END AS manifest FROM pms2_demo_rooms r LEFT JOIN pms2_ledger_heads h ON h.room=r.id WHERE r.id=?',since,id);
  if(!head?.revision)return fail('Ruang belum tersedia.',404);
  if(head.revision===since)return json({revision:since,unchanged:true});
  if(!head.version){
   const old=await read(db,id);
   return old?.state?json(old):stale();
  }
  return json({revision:head.revision,manifest:JSON.parse(head.manifest)});
 }
 if(!['pages','upload','commit'].includes(op)||method!==(op==='pages'?'POST':'PUT'))return fail('Metode tidak tersedia.',405);
 if(Number(request.headers.get('Content-Length')||0)>bundleLimit)return fail('Paket terlalu besar.',413);
 const raw=await request.text();
 if(raw.length>bundleLimit)return fail('Paket terlalu besar.',413);
 let body;
 try{body=JSON.parse(raw);}catch{return fail('Paket tidak terbaca.');}
 const rev=body?.revision;
 if(!versionOK(rev))return fail('Revisi tidak valid.');
 if(op==='pages'){
  const {digests}=body;
  if(!rev||!Array.isArray(digests)||!digests.length||digests.length>100||!digests.every(hex))return fail('Daftar halaman tidak valid.');
  const wanted=JSON.stringify(digests);
  // Check sizes without fetching BLOBs to bound each reply independently of total room size.
  const totals=await one(db,'SELECT COUNT(*) AS n, SUM(bytes) AS total FROM pms2_ledger_pages WHERE room=? AND digest IN (SELECT value FROM json_each(?)) AND '+sameRev,id,wanted,id,rev);
  if(totals.n!==digests.length)return stale();
  if(totals.total>bundleLimit)return fail('Perkecil paket baca.',413);
  const result=await db.batch([db.prepare('SELECT digest,payload FROM pms2_ledger_pages WHERE room=? AND digest IN (SELECT value FROM json_each(?)) AND '+sameRev).bind(id,wanted,id,rev)]);
  return result[0].results.length===digests.length?json({pages:result[0].results}):stale();
 }
 if(op==='upload'){
  const {pages}=body;
  if(!Array.isArray(pages)||!pages.length||pages.length>100)return fail('Ukuran paket tidak valid.');
  for(const p of pages){
   if(!Array.isArray(p)||p.length!==2||!hex(p[0])||typeof p[1]!=='string'||!p[1].length||p[1].length>300000||
     !/^[a-zA-Z0-9+/]+={0,2}$/.test(p[1])||await roomDigest(p[1])!==p[0])return fail('Halaman tidak cocok.');
  }
  const ops=[];
  const packed=JSON.stringify(pages);
  // Staging is idempotent. A failed upload cannot replace or mutate a published page.
  ops.push(db.prepare('INSERT OR IGNORE INTO pms2_ledger_pages(room,digest,payload,bytes) SELECT ?,json_extract(value,\'$[0]\'),json_extract(value,\'$[1]\'),length(json_extract(value,\'$[1]\')) FROM json_each(?) WHERE '+sameRev+' AND (SELECT COALESCE(SUM(bytes),0) FROM pms2_ledger_pages WHERE room=?)<=?').bind(id,packed,id,rev,id,roomLimit*3-raw.length));
  ops.push(db.prepare('SELECT revision FROM pms2_demo_rooms WHERE id=?').bind(id));
  ops.push(db.prepare('SELECT COUNT(*) AS n FROM pms2_ledger_pages WHERE room=? AND digest IN (SELECT json_extract(value,\'$[0]\') FROM json_each(?))').bind(id,packed));
  const result=await db.batch(ops);
  if(result.at(-2).results[0]?.revision!==rev)return stale();
  return result.at(-1).results[0].n===new Set(pages.map(p=>p[0])).size?json({staged:true}):fail('Kapasitas ruang demo tercapai. Versi sebelumnya tetap tersimpan.',413);
 }
 if(!manifestValid(body.manifest))return fail('Daftar arsip tidak valid atau ruang demo penuh.',413);
 const manifest=JSON.stringify(body.manifest);
 // D1 batch is transactional. If another writer wins, all write guards fail.
 const complete="NOT EXISTS (SELECT 1 FROM json_each(?) AS j LEFT JOIN pms2_ledger_pages AS p ON p.room=? AND p.digest=json_extract(j.value,'$[2]') WHERE p.bytes IS NULL OR p.bytes<>json_extract(j.value,'$[3]'))";
 const result=await db.batch([
  db.prepare('INSERT INTO pms2_ledger_heads(room,revision,manifest) SELECT ?,?,? WHERE '+sameRev+' AND '+complete+' ON CONFLICT(room) DO UPDATE SET previous=pms2_ledger_heads.manifest,manifest=excluded.manifest,revision=excluded.revision').bind(id,rev+1,manifest,id,rev,manifest,id),
  db.prepare("DELETE FROM pms2_ledger_pages WHERE room=? AND "+sameRev+" AND EXISTS (SELECT 1 FROM pms2_ledger_heads WHERE room=? AND revision=?) AND digest NOT IN (SELECT json_extract(value,'$[2]') FROM pms2_ledger_heads h,json_each(h.manifest) WHERE h.room=? UNION SELECT json_extract(value,'$[2]') FROM pms2_ledger_heads h,json_each(h.previous) WHERE h.room=?)").bind(id,id,rev,id,rev+1,id,id),
  db.prepare('UPDATE pms2_demo_rooms SET revision=revision+1 WHERE id=? AND revision=? AND EXISTS (SELECT 1 FROM pms2_ledger_heads WHERE room=? AND revision=?)').bind(id,rev,id,rev+1)
 ]);
 return result[2].meta.changes?json({revision:rev+1},rev?200:201):stale();
}

export async function roomRequest(request,db,bucket){
 if(!db) return json({error:'Penyimpanan ruang belum tersedia.'},503);
 const origin=request.headers.get('Origin');
 if(origin&&origin!==new URL(request.url).origin) return json({error:'Asal permintaan tidak valid.'},403);
 const token=request.headers.get('Authorization')||'';
 if(!/^Bearer [a-f0-9]{64}$/.test(token)) return json({error:'Kode ruang tidak valid.'},401);
 const id=await roomDigest(token.slice(7));
 const op=request.headers.get('X-PMS-Action');
 if(op==='proof-put'||op==='proof-get')return proofRequest(request,db,bucket,id,op);
 // A stale demo tab must refresh before writing a snapshot from the older request workflow.
 // Compatibility check only. The version is not an authentication factor.
 if((request.method==='PUT'||request.method==='POST'&&op!=='pages')&&request.headers.get('X-PMS-Workflow')!=='4')
  return fail('Alur permintaan penghuni telah diperbarui. Muat ulang halaman sebelum menyimpan.',428);
 if(op==='reserve'&&request.method==='PUT'){
  const result=await db.batch([
   db.prepare('INSERT OR IGNORE INTO pms2_demo_rooms (id,revision) SELECT ?,0 WHERE (SELECT COUNT(*) FROM pms2_demo_rooms)<100').bind(id),
   db.prepare('SELECT revision FROM pms2_demo_rooms WHERE id=?').bind(id)
  ]);
  const entry=result[1].results[0];
  if(!entry)return fail('Jumlah ruang demo sudah mencapai batas. Gunakan kode ruang yang telah dibuat.',409);
  return entry.revision===0?json({ready:true}):stale();
 }
 if(op)return ledgerRequest(request,db,id,op);
 // Retain legacy snapshots for reading and migration.
 if(await one(db,'SELECT revision FROM pms2_ledger_heads WHERE room=?',id))return fail('Perbarui tab untuk membuka format ruang terbaru.',409);
 if(request.method==='GET'){
  const data=await read(db,id);
  return data?json(data):json({error:'Ruang demo belum ditemukan.'},404);
 }
 if(!['POST','PUT'].includes(request.method)) return json({error:'Metode tidak tersedia.'},405);
 if(Number(request.headers.get('Content-Length')||0)>maxLength*4) return json({error:'Data ruang terlalu besar.'},413);
 const raw=await request.text();
 if(raw.length>maxLength) return json({error:'Data ruang melebihi batas. Gunakan lampiran demo yang lebih kecil.'},413);
 let body;
 try{body=JSON.parse(raw);}catch{return json({error:'Format data ruang tidak valid.'},400);}
 if(!body?.state||paths.some(k=>!Array.isArray(body.state[k]))||!Number.isSafeInteger(body.revision)||body.revision<0||request.method==='POST'&&body.revision!==0) {
  return json({error:'Versi atau format data ruang tidak valid.'},400);
 }
 if(request.method==='PUT'&&body.revision===0) return json({error:'Buka ruang terlebih dahulu.'},409);
 const rows=pieces(JSON.stringify(body.state)), revision=body.revision;
 const operations=[];
 if(request.method==='POST'){
  operations.push(db.prepare('INSERT OR IGNORE INTO pms2_demo_rooms (id,revision) SELECT ?,0 WHERE (SELECT COUNT(*) FROM pms2_demo_rooms) < 100').bind(id));
 }
 operations.push(db.prepare('DELETE FROM pms2_demo_parts WHERE room = ? AND idx >= ? AND EXISTS (SELECT 1 FROM pms2_demo_rooms WHERE id = ? AND revision = ? AND NOT EXISTS (SELECT 1 FROM pms2_ledger_heads WHERE room = pms2_demo_rooms.id))').bind(id,rows.length,id,revision));
 rows.forEach((value,i)=>operations.push(db.prepare(
   'INSERT INTO pms2_demo_parts (room,idx,value) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM pms2_demo_rooms WHERE id = ? AND revision = ? AND NOT EXISTS (SELECT 1 FROM pms2_ledger_heads WHERE room = pms2_demo_rooms.id)) ON CONFLICT(room,idx) DO UPDATE SET value=excluded.value'
 ).bind(id,i,value,id,revision)));
 operations.push(db.prepare('UPDATE pms2_demo_rooms SET revision = revision + 1 WHERE id = ? AND revision = ? AND NOT EXISTS (SELECT 1 FROM pms2_ledger_heads WHERE room = pms2_demo_rooms.id)').bind(id,revision));
 const result=await db.batch(operations);
 if(!result.at(-1).meta.changes){
  return json({error:request.method==='POST'?'Ruang tidak dapat dibuat. Coba kode baru atau gunakan data lokal.':'Data berubah di perangkat lain. Muat ulang ruang sebelum menyimpan ulang.'},409);
 }
 return json({revision:revision+1},request.method==='POST'?201:200);
}
