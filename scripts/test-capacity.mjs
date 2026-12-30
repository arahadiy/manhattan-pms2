// Run only against a disposable local database. Re-open through independent HTTP clients.
import {buildHistory,verifyHistory} from './scale-fixture.mjs';
import {spawn} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {roomCode,roomClient} from '../sync.mjs';
import {writeLocal,readLocal} from '../local-store.mjs';
import {operationsScreens,accountRows} from '../operations-ui.mjs';

const years=Number(process.argv[2]||10), split=process.argv[3]==='split', port=split?4239:4238;
const server=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:String(port)},stdio:'inherit'});
try {
 const base='http://127.0.0.1:'+port, send=(url,init)=>fetch(base+url,init);
 for(let i=0;i<50;i++){try{if((await fetch(base)).ok)break;}catch{}await pause(100);}
 assert.equal(server.exitCode,null);
 const code=roomCode();
 console.time('prepare');let state=buildHistory(years,split);
 const expected=verifyHistory(state,years,split);
 console.timeEnd('prepare');console.log(expected);
 console.time('device storage adapter');
 await writeLocal(state,0);
 const checkLocal=await readLocal();
 assert.deepEqual(verifyHistory(checkLocal.state,years,split),expected);
 checkLocal.state=null;
 console.timeEnd('device storage adapter');
 const a=roomClient(send), b=roomClient(send);
 console.time('first room save');
 const save=await a(code,'POST',{revision:0,state});
 console.timeEnd('first room save');console.log(save);
 state=null;
 console.time('second client reads and checks');
 const reloaded=await b(code);
 assert.deepEqual(verifyHistory(reloaded.state,years,split),expected);
 console.timeEnd('second client reads and checks');
 console.time('fresh aggregated balance and month');
 assert.equal(accountRows(reloaded.state).reduce((s,r)=>s+r.balance,0),expected.open);
 for(const scope of ['ipl','we']){
  const billed=operationsScreens[scope].rows(reloaded.state,expected.last,{scope,months:1});
  assert.equal(billed.filter(r=>r.state==='Terbit').length,308);
 }
 console.timeEnd('fresh aggregated balance and month');
 reloaded.state.units[0].legal='QA Koreksi';
 console.time('save one change');
 const updated=await b(code,'PUT',reloaded);
 assert.equal(updated.changed,1);
 console.timeEnd('save one change');console.log(updated);
 reloaded.state=null;
 const fresh=await a(code);
 assert.equal(fresh.state.units[0].legal,'QA Koreksi');
 assert.deepEqual(verifyHistory(fresh.state,years,split),expected);
 assert.deepEqual(await a(code,'GET',{revision:2}),{revision:2,unchanged:true});
 console.log('Reconciled local adapter, shared room, reopened and incremental update.');
}finally{server.kill();}
