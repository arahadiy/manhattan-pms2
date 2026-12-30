// The parent handler has already checked origin, bearer syntax and room digest.
// This module is concatenated into the hosting Worker and also runs in Node tests.
export async function proofRequest(request,db,bucket,id,op){
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 const failure=(error,status)=>reply({error},status);
 const key=request.headers.get('X-PMS-Proof')||'';
 const hex64=/^[a-f0-9]{64}$/;
 if(!bucket)return failure('Penyimpanan lampiran belum tersedia.',503);
 if(!hex64.test(key)||!hex64.test(id))return failure('Referensi tidak valid.',400);
 const put=op==='proof-put';
 if((!put&&op!=='proof-get')||request.method!==(put?'PUT':'GET'))return failure('Metode tidak tersedia.',405);
 const room=await db.batch([db.prepare('SELECT revision FROM pms2_demo_rooms WHERE id=?').bind(id)]);
 if(!room[0].results.length)return failure('Ruang demo tidak ditemukan.',404);
 const path='pms2/proofs/'+id+'/'+key;
 if(!put){
  const stored=await bucket.get(path);
  if(!stored)return failure('Lampiran tidak ditemukan.',404);
  return new Response(await stored.text(),{headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8','X-Content-Type-Options':'nosniff','Content-Disposition':'attachment'}});
 }
 const max=3*1024*1024;
 const large=()=>failure('Lampiran terlalu besar.',413);
 if(Number(request.headers.get('Content-Length')||0)>max)return large();
 if(!request.body)return failure('Lampiran kosong.',400);
 const stream=request.body.getReader(), decoder=new TextDecoder();
 let length=0,data='';
 while(true){
  const {done,value}=await stream.read();
  if(done)break;
  length+=value.length;
  if(length>max){await stream.cancel();return large();}
  data+=decoder.decode(value,{stream:true});
 }
 data+=decoder.decode();
 if(!/^data:(?:image\/(?:png|jpeg|gif|webp)|application\/(?:pdf|octet-stream)|text\/plain);base64,[a-zA-Z0-9+/]+={0,2}$/.test(data))return failure('Jenis lampiran tidak valid.',415);
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
 const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
 if(key!==hex)return failure('Isi lampiran tidak cocok.',400);
 if(!await bucket.head(path))await bucket.put(path,data);
 return reply({proof:key});
}
