import { mkdir, readFile, writeFile } from 'node:fs/promises';

const TYPES={'readiness.css':'text/css','bon.css':'text/css','meter-entry.css':'text/css','monthly.css':'text/css','unit-profile.css':'text/css', 'index.html':'text/html','style.css':'text/css','invoice-print.css':'text/css' };
const assets={};
for(const name of ['index.html','readiness.mjs','readiness-ui.mjs','readiness.css','building-practice.mjs','bon.mjs','bon-register.mjs','cycle.mjs','bon-ui.mjs','bon.css','meter-entry.mjs','meter-entry.css','normal-practice.mjs','unit-profile.mjs','monthly.mjs','monthly-ui.mjs','monthly.css','unit-profile.css','style.css','invoice-print.css','app.mjs','desk.mjs','handover.mjs','tenancy.mjs','batch-ui.mjs','pages.mjs','local-store.mjs','proofs.mjs','access-views.mjs','wo-review.mjs','periods.mjs','penalties.mjs','collections.mjs','collections-ui.mjs','bank.mjs','bank-ui.mjs','invoice-print.mjs','finance-ui.mjs','cases.mjs','case-list.mjs','case-intake.mjs','case-detail.mjs','approvals.mjs','domain.mjs','demo-login.mjs','operations.mjs','operations-ui.mjs','permissions.mjs','practice.mjs','sync.mjs']){
 assets['/'+name]={type:(TYPES[name]||'text/javascript')+'; charset=utf-8',body:await readFile(name,'utf8')};
}
const room=await readFile('worker/room.mjs','utf8');
const worker=await readFile('worker/proofs.mjs','utf8')+'\n'+room.replace("import {proofRequest} from './proofs.mjs';",'');
const sql=await readFile('migrations/0000_pms2_demo.sql','utf8');
const journal={version:'7',dialect:'sqlite',entries:[{idx:0,version:'6',when:1796284800000,tag:'0000_pms2_demo',breakpoints:true}]};
journal.entries.push({idx:1,version:'6',when:1798650000000,tag:'0001_ledger_pages',breakpoints:true});
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai/drizzle/meta',{recursive:true});
await writeFile('dist/.openai/drizzle/0000_pms2_demo.sql',sql);
await writeFile('dist/.openai/drizzle/0001_ledger_pages.sql',await readFile('migrations/0001_ledger_pages.sql'));
await writeFile('dist/.openai/drizzle/meta/_journal.json',JSON.stringify(journal)+'\n');
await writeFile('dist/.openai/hosting.json',await readFile('.openai/hosting.json'));
await writeFile('dist/server/index.js',worker+'\nconst assets = '+JSON.stringify(assets)+';\n'+
 'export default {async fetch(req,env){ const {pathname}=new URL(req.url); if(pathname==="/api/demo-room"){try{return await roomRequest(req,env.DB,env.BUCKET);}catch(e){console.error("PMS2 demo room:",e?.name);return Response.json({error:"Ruang belum dapat dimuat. Coba lagi."},{status:503});}} if(!["GET","HEAD"].includes(req.method))return new Response(null,{status:405}); const file=Object.hasOwn(assets,pathname==="/"?"/index.html":pathname)?assets[pathname==="/"?"/index.html":pathname]:null; return file?new Response(req.method==="HEAD"?null:file.body,{headers:{"Content-Type":file.type,"Cache-Control":"no-cache","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}}):new Response("Tidak ditemukan.",{status:404});}};\n');
