export type BayEvent={id:string; source:"simulation"|"video"; camera:string; bayId?:number; sourceCameras?:string[]; street:string; kind:"parked"|"departed"; seconds:number; recorded:string; refill:number|null};
let database:Promise<IDBDatabase>|undefined;
function open(){
  return database??=new Promise((resolve,reject)=>{
    const r=indexedDB.open("coop-curb-observations",2);
    r.onupgradeneeded=()=>{for(const name of ["events","samples"])if(!r.result.objectStoreNames.contains(name))r.result.createObjectStore(name,{keyPath:"id"});};
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>{database=undefined;reject(r.error);};
  });
}
export async function record(event:BayEvent){
  const db=await open();
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction("events","readwrite");tx.objectStore("events").put(event);
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
  });
}
export async function observations():Promise<BayEvent[]>{
  const db=await open();
  return new Promise((resolve,reject)=>{
    const r=db.transaction("events").objectStore("events").getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
}

export type BaySample={id:string;street:string;weekday:string;minute:number;date:string;open:boolean};
export async function sampleBay(sample:BaySample){
  const db=await open();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction("samples","readwrite");tx.objectStore("samples").put(sample);
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
  });
}
export async function cameraEstimate(day:string,minute:number){
  const db=await open();
  const rows=await new Promise<BaySample[]>((resolve,reject)=>{
    const r=db.transaction("samples").objectStore("samples").getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });
  const streets=new Map<string,Map<string,number[]>>();
  for(const row of rows){
    if(row.weekday!==day||Math.abs(row.minute-minute)>15)continue;
    const dates=streets.get(row.street)??new Map<string,number[]>();
    const counts=dates.get(row.date)??[0,0];counts[0]=counts[0]!+Number(row.open);counts[1]=counts[1]!+1;
    dates.set(row.date,counts);streets.set(row.street,dates);
  }
  const ranked=Array.from(streets,([street,dates])=>({street,n:dates.size,p:(1+[...dates.values()].reduce((sum,[k,n])=>sum+k!/n!,0))/(2+dates.size)})).filter(s=>s.n>=3).sort((a,b)=>b.p-a.p);
  const best=ranked[0];
  return best?`Separately, marked bays on ${best.street} were estimated vacant ${Math.round(100*best.p)}% of the time from clips on ${best.n} matching days (smoothed estimate).`:"";
}
