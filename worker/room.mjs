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
 if(!entry) return null;
 return {revision:entry.revision,state:JSON.parse(results[1].results.map(r=>r.value).join(''))};
}
export async function roomRequest(request,db){
 if(!db) return json({error:'Penyimpanan ruang belum tersedia.'},503);
 const origin=request.headers.get('Origin');
 if(origin&&origin!==new URL(request.url).origin) return json({error:'Asal permintaan tidak valid.'},403);
 const token=request.headers.get('Authorization')||'';
 if(!/^Bearer [a-f0-9]{64}$/.test(token)) return json({error:'Kode ruang tidak valid.'},401);
 const id=await roomDigest(token.slice(7));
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
 operations.push(db.prepare('DELETE FROM pms2_demo_parts WHERE room = ? AND idx >= ? AND EXISTS (SELECT 1 FROM pms2_demo_rooms WHERE id = ? AND revision = ?)').bind(id,rows.length,id,revision));
 rows.forEach((value,i)=>operations.push(db.prepare(
   'INSERT INTO pms2_demo_parts (room,idx,value) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM pms2_demo_rooms WHERE id = ? AND revision = ?) ON CONFLICT(room,idx) DO UPDATE SET value=excluded.value'
 ).bind(id,i,value,id,revision)));
 operations.push(db.prepare('UPDATE pms2_demo_rooms SET revision = revision + 1 WHERE id = ? AND revision = ?').bind(id,revision));
 const result=await db.batch(operations);
 if(!result.at(-1).meta.changes){
  return json({error:request.method==='POST'?'Ruang tidak dapat dibuat. Coba kode baru atau gunakan data lokal.':'Data berubah di perangkat lain. Muat ulang ruang sebelum menyimpan ulang.'},409);
 }
 return json({revision:revision+1},request.method==='POST'?201:200);
}
