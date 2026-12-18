"use client";
import {createContext,useContext,useMemo,type ReactNode} from "react";
import {createDisplayCache,type DisplayCache} from "@/lib/display-cache";
const Context=createContext<DisplayCache|null>(null);
// A new authenticated scope replaces the store without remounting operational forms or drafts.
export function DisplayCacheProvider({children,scope=""}:{children:ReactNode;scope?:string}){
 const cache=useMemo(()=>createDisplayCache(),[scope]);
 return <Context.Provider value={cache}>{children}</Context.Provider>;
}
export function useDisplayCache(){const cache=useContext(Context);if(!cache)throw Error("DisplayCacheProvider missing");return cache;}
export function SnapshotNotice(){return <p role="status" className="my-2 text-xs text-(--ui-muted)">Última consulta · Actualizando datos…</p>;}
