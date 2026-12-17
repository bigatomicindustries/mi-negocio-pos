"use client";
import {createContext,useContext,useMemo,type ReactNode} from "react";
type Entry={value:unknown;expires:number;size:number};
type Cache={get:<T>(key:string)=>T|undefined;set:<T>(key:string,value:T)=>void;delete:(key:string)=>void;clear:()=>void};
const Context=createContext<Cache|null>(null);
// Only display snapshots, kept in memory. A scope change replaces the entire store,
// without remounting operational forms or drafts. No browser storage or shared server cache.
function createCache():Cache{
 const entries=new Map<string,Entry>();
 let bytes=0;
 const remove=(key:string)=>{const entry=entries.get(key);if(entry){bytes-=entry.size;entries.delete(key);}};
 return {
  get:<T,>(key:string)=>{const entry=entries.get(key);return entry&&entry.expires>Date.now()?entry.value as T:undefined;},
  set:<T,>(key:string,value:T)=>{remove(key);let size=0;try{size=JSON.stringify(value).length*2;}catch{return;}if(size>1024*1024)return;
    for(const [k,v] of entries)if(v.expires<=Date.now())remove(k);
    entries.set(key,{value,expires:Date.now()+30000,size});bytes+=size;
    while(entries.size>24||bytes>4*1024*1024)remove(entries.keys().next().value!);
  },
  delete:remove,clear:()=>{entries.clear();bytes=0;}
 };
}
export function DisplayCacheProvider({children,scope=""}:{children:ReactNode;scope?:string}){
 const cache=useMemo(()=>createCache(),[scope]);
 return <Context.Provider value={cache}>{children}</Context.Provider>;
}
export function useDisplayCache(){const cache=useContext(Context);if(!cache)throw Error("DisplayCacheProvider missing");return cache;}
export function SnapshotNotice(){return <p role="status" className="my-2 text-xs text-(--ui-muted)">Última consulta · Actualizando datos…</p>;}
