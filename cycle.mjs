// PMS1 keys the schedule to the service month. PMS2 ledgers, due dates and
// printed invoice numbers use the following (invoice) month instead.
const two=n=>String(n).padStart(2,'0');
export function isoDay(input){
  const raw=String(input??'').trim();
  const day=raw.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/,'$3-$2-$1');
  if(!/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(day)||
     new Date(day+'T00:00Z').toISOString().slice(0,10)!==day)throw Error('Periksa tanggal (dd/mm/yyyy).');
  return day;
}
export function shiftMonth(period,n){
  if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(period))throw Error('Periksa bulan invoice.');
  const k=Number(period.slice(0,4))*12+Number(period.slice(5))-1+n;
  return Math.floor(k/12)+'-'+two(k%12+1);
}
export function billingCycle(period){
  const before=shiftMonth(period,-1);
  return {period,sourcePeriod:before,start:shiftMonth(period,-2)+'-21',end:before+'-20',
    meterDue:before+'-20',servicesDue:before+'-20',parkingStart:before+'-02',
    parkingDue:period+'-01',sendDue:period+'-03',due:period+'-20'};
}
export function invoicePeriod(input,kind='service'){
  const day=isoDay(input), d=Number(day.slice(-2));
  const offset=kind==='parking'?Number(d>1):d>20?2:1;
  const result=shiftMonth(day.slice(0,7),offset);
  if(!result.startsWith('20'))throw Error('Bulan invoice di luar jangkauan.');
  return result;
}
export const bonKey=value=>String(value??'').normalize('NFKC').toUpperCase().replace(/[\s._/\\-]+/gu,'');
export const isParking=item=>/parkir|parking/i.test((item?.code||'')+' '+(item?.description||''));
export const isBonItem=item=>/^BON-/i.test(item?.code)||/\b(aqua|galon|gas|laundry|binatu|setrika|cuci lipat)\b/i.test(item?.description);
