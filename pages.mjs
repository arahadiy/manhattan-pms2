// Page boundaries are independent across collections. Appending an invoice never
// repacks earlier invoice blocks, the meters, or a previous year's audit trail.
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
export const pageBytes=192000;
export async function digest(value){
 const bytes=typeof value==='string'?encoder.encode(value):value;
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
function fragments(key,value,pages){
 const bytes=encoder.encode(JSON.stringify(value));
 for(let i=0,part=0;i<bytes.length;part++){
  let end=Math.min(i+pageBytes,bytes.length);
  while(end<bytes.length&&(bytes[end]&192)===128)end--;
  const fragment=bytes.subarray(i,end);
  pages.push({key:key+':'+part,data:decoder.decode(fragment)});
  i=end;
 }
}
export async function splitState(state){
 const pages=[], tables=[], values=[];
 for(const [name,rows] of Object.entries(state)){
  if(!Array.isArray(rows)){if(rows!==undefined)values.push([name,rows]);continue;}
  const width=name==='audit'?512:['invoices','drafts','requests','orders','meters'].includes(name)?128:256;
  const table=tables.length;
  tables.push([name,rows.length,width]);
  for(let i=0;i<rows.length;i+=width) fragments(table+':'+i,rows.slice(i,i+width),pages);
 }
 fragments('meta',{tables,values},pages);
 for(let i=0;i<pages.length;i+=16){
  await Promise.all(pages.slice(i,i+16).map(async p=>{p.hash=await digest(p.data);}));
 }
 return pages;
}
export function joinState(pages){
 const blocks=new Map();
 const invalid=()=>{throw Error('Arsip tidak lengkap. Muat ulang sebelum melanjutkan.');};
 for(const {key,data} of pages){
  const prefix=key.slice(0,key.lastIndexOf(':'));
  const block=blocks.get(prefix)||[];
  if(key!==prefix+':'+block.length||typeof data!=='string')invalid();
  block.push(data);blocks.set(prefix,block);
 }
 const pull=key=>{
  const chunks=blocks.get(key);
  if(!chunks)invalid();
  blocks.delete(key);
  return JSON.parse(chunks.join(''));
 };
 const {tables,values}=pull('meta');
 const entries=[...values];
 for(const [i,[name,length,width]] of tables.entries()){
  if(!Number.isSafeInteger(length)||length<0||![128,256,512].includes(width))invalid();
  const rows=[];
  for(let n=0;n<length;n+=width){
   const group=pull(i+':'+n);
   if(!Array.isArray(group)||group.length!==Math.min(length-n,width))invalid();
   rows.push(...group);
  }
  entries.push([name,rows]);
 }
 if(blocks.size||new Set(entries.map(e=>e[0])).size!==entries.length)invalid();
 return Object.fromEntries(entries);
}
