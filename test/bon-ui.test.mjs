import test from 'node:test';
import assert from 'node:assert/strict';
import {bonHome,bonPage,bonAction} from '../bon-ui.mjs';
import {bonRows,saveBon} from '../bon.mjs';
import {upgrade,savePerson} from '../operations.mjs';
import {money,saveItem} from '../domain.mjs';

const E=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
function session(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T06:00Z')});
  const db=upgrade({units:[],orders:[],requests:[],items:[]});
  savePerson(db,{lot:'Q7A',name:'Uji pemilik',kind:'Pemilik',start:'2026-01-01'},'TR');
  saveItem(db,{code:'HK-UJI-KG',description:'Cuci <uji>',quantityUnit:'kg',price:10000});
  const post=(number,date)=>saveBon(db,{lot:'Q7A',number,date,lines:[{code:'HK-UJI-KG',qty:'1,25'}]},'Staf uji','hk');
  return {db,post,ui:{db,E,actor:'Staf uji',role:'hk',bonView:{},period:'2026-12'}};
}

test('HK and TR can open ticket entry. Finance and GM can read only. Engineering has no ticket access.',t=>{
  const {ui}=session(t);
  for(const role of ['hk','cs']){
    const context={...ui,role};
    assert.match(bonHome(context),/data-bon="new"/);
    assert.match(bonPage(context),/data-bon="new"/);
    assert.doesNotMatch(bonPage({...context,mayEnter:false}),/data-bon="new"/);
  }
  for(const role of ['fin','master','eng']){
    const context={...ui,role,mayEnter:true};
    assert.equal(bonHome(context),'');
    assert.throws(()=>bonAction({bon:'new'},context));
    if(role==='eng')assert.equal(bonPage(context),'');
    else {
      assert.match(bonPage(context),/Riwayat bon|Bon layanan/);
      assert.doesNotMatch(bonPage(context),/data-bon="new"/);
    }
  }
});

test('Ticket history preserves the physical number, escapes labels and filters across cutoff periods.',t=>{
  const {db,post,ui}=session(t);
  post('0007/A-1','2026-11-20');
  post('0008/B-1','2026-11-21');
  const html=view=>bonPage({...ui,bonView:view});
  const current=html({period:'2026-12'});
  assert.match(current,/0007\/A-1/);
  assert.doesNotMatch(current,/0008\/B-1/);
  assert.match(current,/21\/10\/2026.*20\/11\/2026/);
  assert.match(current,/Cuci &lt;uji>/);
  assert.doesNotMatch(current,/<uji>/);
  assert.ok(current.includes(money(12500)));
  assert.match(html({query:'q 7-A'}),/2 bon/);
  assert.match(html({query:'0008\/b'}),/1 bon/);
  assert.match(html({status:bonRows(db)[0].status}),/2 bon/);
  assert.match(html({query:'belum ada'}),/Tidak ada bon yang cocok/);
  assert.equal(bonRows(db).length,2);
});

test('History pages keep the receipt list manageable and clearing filters restores all months',t=>{
  const {post,ui}=session(t);
  for(let n=0;n<26;n++)post('UJI-'+String(n).padStart(3,'0'),'2026-11-20');
  assert.equal((bonPage(ui).match(/class="bon-ticket"/g)||[]).length,25);
  ui.bonView={page:2,query:'UJI-',period:'2026-12'};
  assert.equal((bonPage(ui).match(/class="bon-ticket"/g)||[]).length,1);
  let redrawn=false;
  bonAction({bon:'clear'},{...ui,redraw:()=>{redrawn=true;}});
  assert.equal(redrawn,true);
  assert.deepEqual(ui.bonView,{page:1,query:'',period:'',status:''});
});
