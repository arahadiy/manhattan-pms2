const storageKey='manhattan-pms2-demo-room';
export function roomCode(){
 return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
}
export function validRoom(code){return /^[a-f0-9]{64}$/.test(code);}
export function savedRoom(){return localStorage.getItem(storageKey)||'';}
export function rememberRoom(code){if(code) localStorage.setItem(storageKey,code); else localStorage.removeItem(storageKey);}
export async function syncRoom(code,method='GET',data){
 if(!validRoom(code)) throw Error('Kode ruang tidak valid.');
 const response=await fetch('/api/demo-room',{
  method,cache:'no-store',headers:{Authorization:'Bearer '+code,...(data?{'Content-Type':'application/json'}:{})},
  ...(data?{body:JSON.stringify(data)}:{})
 });
 const body=await response.json().catch(()=>({}));
 if(!response.ok){const error=Error(body.error||'Sinkronisasi belum tersedia. Data lokal tetap dapat digunakan.');error.status=response.status;throw error;}
 return body;
}
