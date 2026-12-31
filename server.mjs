import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { roomRequest } from './worker/room.mjs';

const storage = new DatabaseSync(':memory:');
storage.exec((await readFile(new URL('./migrations/0000_pms2_demo.sql', import.meta.url),'utf8')));
storage.exec(await readFile(new URL('./migrations/0001_ledger_pages.sql', import.meta.url),'utf8'));
const db = {
 prepare(sql) {return {bind(...args){return {sql,args};}};},
 async batch(statements){
  storage.exec('BEGIN');
  try {
   const results=statements.map(({sql,args})=>{
    const statement=storage.prepare(sql);
    return sql.startsWith('SELECT')?{results:statement.all(...args)}:{meta:statement.run(...args)};
   });
   storage.exec('COMMIT');
   return results;
  } catch(error) {
   storage.exec('ROLLBACK');
   throw error;
  }
 }
};

const files=new Map();
const bucket={
 async head(key){return files.has(key)?{}:null;},
 async get(key){return files.has(key)?{text:async()=>files.get(key)}:null;},
 async put(key,value){files.set(key,value);}
};
const assetTypes = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/invoice-print.css','text/css; charset=utf-8'],
  ['/readiness.css','text/css; charset=utf-8'],
  ['/bon.css','text/css; charset=utf-8'],
  ['/meter-entry.css','text/css; charset=utf-8'],
  ['/monthly.css','text/css; charset=utf-8'],
  ['/unit-profile.css','text/css; charset=utf-8'],
  ['/style.css', 'text/css; charset=utf-8'],
  ['/app.mjs', 'text/javascript; charset=utf-8'],
  ...['readiness','readiness-ui','building-practice','bon','bon-register','bon-ui','cycle','meter-entry','monthly','monthly-ui','normal-practice','unit-profile','handover','tenancy','batch-ui','pages','local-store','proofs','access-views','wo-review','periods','penalties','collections','collections-ui','bank','bank-ui','invoice-print','finance-ui','cases','case-list','case-intake','case-detail','approvals'].map(name=>['/'+name+'.mjs', 'text/javascript; charset=utf-8']),
  ['/desk.mjs', 'text/javascript; charset=utf-8'],
  ['/domain.mjs', 'text/javascript; charset=utf-8'],
  ['/demo-login.mjs', 'text/javascript; charset=utf-8'],
  ['/operations.mjs', 'text/javascript; charset=utf-8'],
  ['/operations-ui.mjs', 'text/javascript; charset=utf-8'],
  ['/permissions.mjs', 'text/javascript; charset=utf-8'],
  ['/practice.mjs', 'text/javascript; charset=utf-8'],
  ['/sync.mjs', 'text/javascript; charset=utf-8'],
]);

const port = Number(process.argv.includes("--port")?process.argv[process.argv.indexOf("--port")+1]:process.env.PORT ?? 4173);
const host = "127.0.0.1";
const root = fileURLToPath(new URL('.', import.meta.url));
const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

createServer(async (request, response) => {
  const send = (status, headers, body) => {
    response.writeHead(status, { ...securityHeaders, ...headers });
    response.end(request.method === 'HEAD' ? undefined : body);
  };
  if (request.url==='/api/demo-room'){
    try{
      const parts=[];
      let length=0;
      for await(const part of request){
        length+=part.length;
        if(length>11200000){send(413,{'Content-Type':'application/json'},'{"error":"Data ruang terlalu besar."}');return;}
        parts.push(part);
      }
      const headers=new Headers();
      for(const [key,value] of Object.entries(request.headers)) headers.set(key,String(value));
      const response=await roomRequest(new Request('http://'+request.headers.host+'/api/demo-room',{
       method:request.method,headers,...(['POST','PUT'].includes(request.method)?{body:Buffer.concat(parts)}:{})
      }),db,bucket);
      send(response.status,Object.fromEntries(response.headers),Buffer.from(await response.arrayBuffer()));
    }catch(e){
      console.error(e.name);
      send(503,{'Content-Type':'application/json'},'{"error":"Ruang demo belum dapat dimuat."}');
    }
    return;
  }
  if (!['GET', 'HEAD'].includes(request.method)) {
    send(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, 'Metode tidak diizinkan.');
    return;
  }
  let pathname;
  try {
    pathname = new URL(request.url, 'http://localhost').pathname;
  } catch {
    send(400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Permintaan tidak valid.');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const type = assetTypes.get(pathname);
  if (!type) {
    send(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Tidak ditemukan.');
    return;
  }
  try {
    const body = await readFile(resolve(root, pathname.slice(1)));
    send(200, { 'Content-Type': type, 'Content-Length': body.length }, body);
  } catch (error) {
    console.error('Gagal membuka aset demo:', error.code ?? error.name);
    send(500, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Aset demo tidak dapat dibuka.');
  }
}).listen(port, host, () => {
  console.log(`Manhattan PMS v2 · demo lokal: http://${host}:${port}/`);
});
