import test, {before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {roomClient,roomCode} from '../sync.mjs';
import {loadProof} from '../proofs.mjs';
import {seed} from '../domain.mjs';
import {upgrade} from '../operations.mjs';

const fixture=()=>upgrade(seed(new Date('2026-12-03T08:00:00Z')));
let server,base;
const send=(path,init)=>fetch(base+path,init);
const fresh=code=>roomClient(send)(code);
before(async()=>{
 const probe=createServer().listen(0,'127.0.0.1');
 await once(probe,'listening');
 const {port}=probe.address();
 base='http://127.0.0.1:'+port;
 await new Promise(resolve=>probe.close(resolve));
 server=spawn(process.execPath,['server.mjs','--port',String(port)],{
  cwd:new URL('../',import.meta.url),stdio:['ignore','pipe','inherit']
 });
 await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Local test server exited');})]);
},{timeout:10000});
after(()=>{server?.kill();});

test('legacy room migrates on save, keeps its proof and isolates other rooms',async()=>{
 const code=roomCode(),state=fixture();
 const data='data:text/plain;base64,QQ==';
 state.requests[0].attachment={name:'contoh.txt',data};
 const legacy=(method,revision)=>send('/api/demo-room',{method,headers:{
  Authorization:'Bearer '+code,'X-PMS-Workflow':'8','Content-Type':'application/json'
 },body:JSON.stringify({revision,state})});
 assert.equal((await legacy('POST',0)).status,201);
 const client=roomClient(send), current=await client(code);
 assert.equal(current.revision,1);
 assert.equal(current.state.requests[0].attachment.data,data);
 current.state.units[0].legal='Contoh';
 assert.equal((await client(code,'PUT',current)).revision,2);
 const reopened=await fresh(code),ref=reopened.state.requests[0].attachment;
 assert.equal(reopened.state.units[0].legal,'Contoh');
 assert.equal(ref.scope,'room');
 assert.equal(ref.data,undefined);
 assert.equal((await loadProof(ref,code,send)).data,data);
 const other=roomCode();
 await roomClient(send)(other,'POST',{revision:0,state:fixture()});
 await assert.rejects(loadProof(ref,other,send),/tidak ditemukan/);
 assert.equal((await legacy('PUT',2)).status,409);
 assert.deepEqual(await fresh(code),reopened);
});

test('staged pages cannot replace the last complete ledger after interruption or an incomplete manifest',async()=>{
 const code=roomCode();
 await roomClient(send)(code,'POST',{revision:0,state:fixture()});
 const saved=await fresh(code);
 for(const mode of ['offline','missing']){
  const client=roomClient(async(path,init)=>{
   if(init.headers['X-PMS-Action']==='commit'){
    if(mode==='offline')throw Error('offline');
    const body=JSON.parse(init.body);
    body.manifest[0][2]='0'.repeat(64);
    return send(path,{...init,body:JSON.stringify(body)});
   }
   return send(path,init);
  });
  const pending=await client(code);
  pending.state.units[0].legal=mode;
  await assert.rejects(client(code,'PUT',pending),mode==='offline'?/offline/:{status:409});
  assert.deepEqual(await fresh(code),saved);
 }
 const retry=roomClient(send),value=await retry(code);
 value.state.units[0].legal='Pulih';
 assert.equal((await retry(code,'PUT',value)).revision,2);
 assert.equal((await fresh(code)).state.units[0].legal,'Pulih');
});

test('only one of two competing writers can publish the same revision',async()=>{
 const code=roomCode();
 await roomClient(send)(code,'POST',{revision:0,state:fixture()});
 const clients=[roomClient(send),roomClient(send)];
 const snapshots=await Promise.all(clients.map(client=>client(code)));
 const results=await Promise.allSettled(clients.map((client,i)=>{
  snapshots[i].state.units[0].legal='Contoh '+i;
  return client(code,'PUT',snapshots[i]);
 }));
 const winner=results.findIndex(r=>r.status==='fulfilled');
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(results[1-winner].reason.status,409);
 assert.deepEqual(await fresh(code),{revision:2,state:snapshots[winner].state});
});

test('older browser builds cannot publish a ledger without the new approval workflow',async()=>{
 const code=roomCode();
 await roomClient(send)(code,'POST',{revision:0,state:fixture()});
 const saved=await fresh(code);
 for(const version of [{},{'X-PMS-Workflow':'3'},{'X-PMS-Workflow':'4'},{'X-PMS-Workflow':'5'},{'X-PMS-Workflow':'6'},{'X-PMS-Workflow':'7'}])for(const op of ['upload','commit','']){
  const res=await send('/api/demo-room',{method:'PUT',headers:{Authorization:'Bearer '+code,'X-PMS-Action':op,...version},body:'{}'});
  assert.equal(res.status,428);
 }
 assert.deepEqual(await fresh(code),saved);
});

test('Finance proposal survives shared reload and only one competing GM decision posts',async()=>{
 const {requestCorrection,decideCorrection}=await import('../approvals.mjs');
 const code=roomCode(),state=fixture();
 const finance=roomClient(send);
 await finance(code,'POST',{revision:0,state});
 const request=requestCorrection(state,'credit-save',{lot:'Q7A',component:'ipl',amount:85000,start:'2026-12',end:'2027-02',reason:'Cek bukti demo',reference:'SIM-Q7A'},'QA Finance','fin');
 await finance(code,'PUT',{revision:1,state});
 const gm=roomClient(send), other=roomClient(send);
 const first=await gm(code), second=await other(code);
 assert.equal(first.state.credits.length,0);
 decideCorrection(first.state,request.id,true,'Sesuai','QA Master','master');
 decideCorrection(second.state,request.id,false,'Perlu revisi','QA Master','master');
 await gm(code,'PUT',first);
 await assert.rejects(other(code,'PUT',second),{status:409});
 const result=await fresh(code);
 assert.equal(result.state.credits.length,1);
 assert.equal(result.state.credits[0].balance,85000);
 assert.equal(result.state.approvals[0].status,'Disetujui');
 assert.equal(result.state.approvals[0].decidedBy,'QA Master');
});

test('A shared case keeps TR escalation, Finance response and GM guidance across clients and rejects stale closure',async()=>{
 const {createCase,updateCase}=await import('../cases.mjs');
 const {dateJakarta,statuses}=await import('../domain.mjs');
 const code=roomCode(),state=fixture(),client=roomClient(send);
 const r=createCase(state,{lot:'A-0101',kind:'billing',name:'QA',reporter:'Pemilik',description:'Jadwal terbit',via:'Phone',due:dateJakarta()},'TR','cs');
 await client(code,'POST',{revision:0,state});
 const write=async(action,role,input={})=>{
   const current=await fresh(code);
   updateCase(current.state,r.id,action,{note:'Uji '+action,...input},'QA '+role,role);
   await client(code,'PUT',current);
 };
 await write('resolve','fin');
 const old=await fresh(code);
 const contact={contact:'QA',via:'Phone',note:'Jelas'};
 await write('escalate','cs');
 updateCase(old.state,r.id,'confirm',contact,'TR','cs');
 await assert.rejects(client(code,'PUT',old),{status:409});
 await write('decide','master');
 await write('confirm','cs',contact);
 const saved=(await fresh(code)).state.requests.find(x=>x.id===r.id);
 assert.equal(saved.status,statuses[3]);
 assert.deepEqual(saved.events.map(e=>e.action),['create','resolve','escalate','decide','confirm']);
});
