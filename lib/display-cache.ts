type Entry={value:unknown;expires:number;size:number};
export type DisplayCache={get:<T>(key:string)=>T|undefined;set:<T>(key:string,value:T)=>void;delete:(key:string)=>void;clear:()=>void};
// Only for read-only display snapshots. Never use to authorize or validate a transaction.
export function createDisplayCache(now:()=>number=Date.now):DisplayCache{
 const entries=new Map<string,Entry>();
 let bytes=0;
 const remove=(key:string)=>{const entry=entries.get(key);if(entry){bytes-=entry.size;entries.delete(key);}};
 return {
  get:<T,>(key:string)=>{const entry=entries.get(key);return entry&&entry.expires>now()?entry.value as T:undefined;},
  set:<T,>(key:string,value:T)=>{remove(key);let size=0;let snapshot:unknown;try{const json=JSON.stringify(value);size=json.length*2;if(size>1024*1024)return;snapshot=JSON.parse(json);}catch{return;}
    const timestamp=now();
    for(const [k,v] of entries)if(v.expires<=timestamp)remove(k);
    entries.set(key,{value:snapshot,expires:timestamp+30000,size});bytes+=size;
    while(entries.size>24||bytes>4*1024*1024)remove(entries.keys().next().value!);
  },
  delete:remove,clear:()=>{entries.clear();bytes=0;}
 };
}
