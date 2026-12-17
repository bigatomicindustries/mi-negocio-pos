"use client";
import {createContext,useContext,useRef,type ReactNode} from "react";
type Entry={value:unknown;expires:number};
type Cache={get:<T>(key:string)=>T|undefined;set:<T>(key:string,value:T)=>void;delete:(key:string)=>void};
const Context=createContext<Cache|null>(null);
// Display snapshots only: never authorize operations, stock, payments or writes.
export function DisplayCacheProvider({children}:{children:ReactNode}){
 const entries=useRef(new Map<string,Entry>());
 const cache=useRef<Cache>({
  get:<T,>(key:string)=>{const entry=entries.current.get(key);return entry&&entry.expires>Date.now()?entry.value as T:undefined;},
  set:<T,>(key:string,value:T)=>{const map=entries.current;map.delete(key);map.set(key,{value,expires:Date.now()+30000});while(map.size>8)map.delete(map.keys().next().value!);},
  delete:key=>{entries.current.delete(key);}
 });
 return <Context.Provider value={cache.current}>{children}</Context.Provider>;
}
export function useDisplayCache(){const cache=useContext(Context);if(!cache)throw Error("DisplayCacheProvider missing");return cache;}
