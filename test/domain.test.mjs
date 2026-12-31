import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, dateJakarta, timeJakarta, dateKey, money, parseMoney, duration, seed, statuses,
  addRequest, verifyRequest, routeRequest, createWO, addWO, editWO, assignStaff,
  saveItem, addLine, removeLine, addReply, closeWO, reviewWO, assignDepartment,
} from '../domain.mjs';

const now = new Date('2026-12-02T17:05:00Z');
const today = '03/12/2026';
const requestInput = {
  date:today,lot:'A-0101',name:'QA Reporter',reporter:'Penyewa',agent:'QA Agent',category:'Plumbing',
  via:'WhatsApp',description:'Uji kebocoran.',letter:true,attachment:{name:'uji.txt'},
};
const woInput = {
  date:today,lot:'B-0704',description:'Uji internal.',requestBy:'QA Teknik 2',via:'Phone',
  category:'Elektrikal',subCategory:'Stopkontak',
};
const closingInput = {
  startDate:today,startTime:'12:30',closeDate:today,closeTime:'13:40',by:'QA CS 2',
  action:'Uji penanganan.',photo:{name:'uji.jpg'},beforePhoto:{name:'awal.jpg'},signed:true,
};

test('Jakarta rollover, strict dates, leap-year parsing, and integer Rupiah', () => {
  assert.equal(dateJakarta(now),today);
  assert.equal(timeJakarta(now),'00:05');
  assert.equal(dateKey('31/02/2026'),'');
  assert.equal(dateKey('1/01/2026'),'');
  assert.equal(dateKey('29/02/2024'),'2024-02-29');
  assert.equal(dateKey('29/02/2026'),'');
  assert.equal(addDays('25/12/2026',14),'08/01/2027');
  assert.equal(money(1250000),'Rp\u00a01.250.000');
  assert.equal(parseMoney('Rp\u00a01.250.000'),1250000);
  assert.equal(parseMoney('150000'),150000);
  assert.ok(Number.isNaN(parseMoney('125.22')));
});

test('seed shows historical request states, both WO types, and duration buckets', () => {
  const db = seed(now);
  assert.deepEqual(db.requests.map((r)=>r.status),statuses.slice(0,4));
  assert.deepEqual(db.orders.map((r)=>r.type),['IN','EX','EX']);
  assert.equal(duration(db.orders[0],now).month,'lebih 1 bln');
  assert.equal(duration(db.orders[1],now).text,'6 Hari 0 Jam');
  assert.equal(db.units.filter((u)=>u.str).length,3);
});

test('report required fields reject bad input without adding a record', () => {
  const db = seed(now);
  for (const [key,value] of Object.entries({lot:'invalid',name:' ',reporter:'QA',category:'random',via:''})) {
    assert.throws(()=>addRequest(db,{...requestInput,[key]:value}));
  }
  assert.equal(db.requests.length,4);
});

test('external request keeps verified, routed, reply, and closing history', () => {
  const db = seed(now);
  const req = addRequest(db,{...requestInput,category:'Layanan Penghuni'});
  assert.equal(req.status,statuses[0]);
  assert.deepEqual(req.attachment,{name:'uji.txt'});
  assert.throws(()=>routeRequest(db,req.id,'CS'));
  assert.throws(()=>createWO(db,req.id,{date:today}));
  assert.throws(()=>verifyRequest(db,req.id,{date:'02/12/2026',by:'QA CS 1'}));
  verifyRequest(db,req.id,{date:today,by:'QA CS 1'});
  assert.equal(req.status,statuses[1]);
  assert.equal(req.verifiedBy,'QA CS 1');
  routeRequest(db,req.id,'CS');
  assert.equal(req.status,statuses[2]);
  const work = createWO(db,req.id,{date:today,subCategory:'Akses'});
  assert.equal(work.id,'EX0003');
  assert.equal(work.requestId,req.id);
  assert.equal(work.estimated,'17/12/2026');
  assert.equal(work.dept,'CS');
  assert.throws(()=>createWO(db,req.id,{date:today}));
  assert.throws(()=>assignStaff(db,work.id,['QA Teknik 1']));
  assignStaff(db,work.id,['QA CS 2','QA CS 2']);
  assert.deepEqual(work.staff,['QA CS 2']);
  assert.equal(work.status,'Pending');
  assert.equal(req.status,statuses[2]);
  const reply = addReply(db,work.id,{text:'Sudah dijadwalkan.',by:'QA CS 1',date:today,attachment:'uji.txt'});
  assert.equal(work.replies[0],reply);
  assert.throws(()=>closeWO(db,work.id,{...closingInput,closeTime:'12:15'},'cs'));
  assert.equal(req.status,statuses[2]);
  closeWO(db,work.id,closingInput,'cs');
  assert.equal(work.status,'Selesai');
  assert.equal(work.closing.startTime,'12:30');
  assert.equal(work.closing.photo.name,'uji.jpg');
  assert.equal(req.status,statuses[4]);
  assert.equal(req.closedBy,'');
  reviewWO(db,req.id,{decision:'confirm',contact:'QA Reporter',via:'Phone',note:'Sudah berfungsi.'},'QA CS 2','cs');
  assert.equal(req.status,statuses[3]);
  assert.equal(req.closedBy,'QA CS 2');
  assert.equal(req.closedDate,dateJakarta());
  assert.throws(()=>editWO(db,work.id,{description:'tidak'},'cs'));
  assert.ok(db.requests.includes(req));
  assert.ok(db.orders.includes(work));
});

test('internal work order can change lot and department; cannot reply', () => {
  const db = seed(now);
  assert.throws(()=>addWO(db,{...woInput,type:'EX'},'eng'));
  const work = addWO(db,woInput,'eng');
  assert.equal(work.id,'IN0002');
  assert.equal(work.estimated,'17/12/2026');
  assert.equal(work.type,'IN');
  assert.equal(work.requestId,'');
  const requestsBefore = structuredClone(db.requests);
  assignStaff(db,work.id,['QA Teknik 1']);
  editWO(db,work.id,{lot:'A-0101',category:'Layanan Penghuni'},'eng');
  assert.equal(work.dept,'Engineering');
  assert.throws(()=>assignDepartment(db,work.id,'CS','eng'),/Master/);
  assignDepartment(db,work.id,'CS','master');
  assert.equal(work.lot,'A-0101');
  assert.equal(work.name,'QA Owner');
  assert.equal(work.dept,'CS');
  assert.deepEqual(work.staff,[]);
  assert.throws(()=>addReply(db,work.id,{text:'uji',by:'QA CS 1',date:today}));
  closeWO(db,work.id,closingInput,'cs');
  assert.equal(work.status,'Selesai');
  assert.deepEqual(db.requests,requestsBefore);
});

test('item line price is a numeric snapshot; remove leaves line history', () => {
  const db = seed(now);
  const work = addWO(db,woInput,'eng');
  const item = saveItem(db,{code:'test-01',description:'Uji',price:'Rp\u00a01.250.000'});
  assert.throws(()=>saveItem(db,{code:'test-01',description:'Uji 2',price:999}));
  assert.throws(()=>saveItem(db,{code:'test-02',description:'Uji 2',price:0.5}));
  assert.throws(()=>addLine(db,work.id,{code:item.code,qty:2.5}));
  const line = addLine(db,work.id,{code:item.code,qty:2,note:'Uji baris'});
  assert.equal(line.price*line.qty,2500000);
  saveItem(db,{...item,price:45000},item.code);
  assert.equal(line.price,1250000);
  assert.throws(()=>removeLine(db,work.id,line.id,{by:'QA CS 1'}),/Alasan/);
  assert.equal(line.removed,false);
  removeLine(db,work.id,line.id,{reason:'Salah pilih item',by:'QA CS 1'});
  assert.equal(line.removed,true);
  assert.deepEqual([line.removedReason,line.removedBy],['Salah pilih item','QA CS 1']);
  assert.ok(Date.parse(line.removedAt));
  assert.throws(()=>removeLine(db,work.id,line.id,{reason:'Ulang',by:'QA CS 1'}),/sudah dibatalkan/);
  assert.equal(work.lines[0],line);
  const next = addLine(db,work.id,{code:item.code,qty:2});
  assert.equal(next.id,'L2');
  assert.equal(next.price,45000);
});

test('BUAT WO is blocked until the request is verified and routed, and only once', async () => {
  const { woBlocker } = await import('../domain.mjs');
  const db = seed(now);
  const req = addRequest(db,requestInput);
  assert.match(woBlocker(req),/Verifikasi dan teruskan/);
  verifyRequest(db,req.id,{date:today,by:'QA CS 1'});
  assert.match(woBlocker(req),/Verifikasi dan teruskan/);
  routeRequest(db,req.id,'Engineering');
  assert.equal(woBlocker(req),'');
  const order = createWO(db,req.id,{date:today});
  assert.equal(woBlocker(req),`Laporan ini sudah memiliki WO ${order.id}.`);
  assert.throws(()=>createWO(db,req.id,{date:today}),/sudah memiliki WO/);
});
