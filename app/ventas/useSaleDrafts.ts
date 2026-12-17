"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {emptySaleDraftBook,readSaleDrafts,updateSaleDraft,parkSaleDraft,resumeSaleDraft,removeSaleDraft,type SaleDraftBook} from "@/lib/saleDrafts";
import {readPendingSale} from "@/lib/pendingWebSale";
import {readCheckoutIntent} from "@/lib/pendingCheckoutIntent";
import {supabase} from "@/lib/supabase";
import type {CartItem} from "./types";

type Remote={book:SaleDraftBook;revision:number;updated_at:string|null};
type Session={key:string;branch:string;book:SaleDraftBook;confirmed:SaleDraftBook;revision:number;ready:boolean;dirty:boolean;error:string;conflict:boolean;flight:Promise<void>|null;loading:Promise<void>|null};
const message=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron sincronizar los borradores.";
const canonical=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
function decode(data:unknown):Remote{
 const r=data as Remote;
 if(!r||!Number.isSafeInteger(r.revision)||r.revision<0)throw new Error("Respuesta de borradores inválida.");
 readSaleDrafts({getItem:()=>JSON.stringify(r.book),setItem:()=>{}},"server");
 return r;
}
const scopeArg=(s:Session)=>s.key.split(':').slice(-3).join(':');
async function readRemote(s:Session){const {data,error}=await supabase.rpc("get_sale_draft_book",{p_branch:s.branch,p_scope:scopeArg(s)});if(error)throw error;return decode(data);}
async function saveRemote(s:Session,book:SaleDraftBook,legacy=false){const {data,error}=await supabase.rpc("save_sale_draft_book",{p_branch:s.branch,p_revision:s.revision,p_book:book,p_import:legacy,p_scope:scopeArg(s)});if(error)throw error;return decode(data);}
function apply(s:Session,r:Remote){s.book=r.book;s.confirmed=r.book;s.revision=r.revision;s.ready=true;s.dirty=false;s.error="";s.conflict=false;}

export function useSaleDrafts(key:string,pendingKey:string|null,checkoutKey:string){
 const sessions=useRef(new Map<string,Session>());
 const scope=useRef(key);scope.current=key;
 const mounted=useRef(false);
 const [view,setView]=useState<{key:string;book:SaleDraftBook;ready:boolean;error:string;syncing:boolean}>({key:"",book:emptySaleDraftBook(),ready:false,error:"",syncing:false});
 const publish=useCallback((s:Session)=>{
  if(mounted.current&&scope.current===s.key)setView({key:s.key,book:s.book,ready:s.ready,error:s.error,syncing:s.dirty||!!s.flight});
 },[]);
 const flush=useCallback((s:Session):Promise<void>=>{
  if(s.flight)return s.flight;
  if(!s.dirty)return Promise.resolve();
  if(s.conflict)return Promise.reject(new Error(s.error));
  const run=async()=>{
   while(s.dirty){
    const target=s.book;
    try{
     const result=await saveRemote(s,target);
     s.confirmed=result.book;s.revision=result.revision;
     if(s.book===target){s.book=result.book;s.dirty=false;}
     s.error="";s.conflict=false;publish(s);
    }catch(e){
     s.error=message(e);s.conflict=!!e&&typeof e==="object"&&"code" in e&&e.code==="40001";publish(s);throw e;
    }
   }
  };
  s.flight=run().finally(()=>{s.flight=null;publish(s);});
  publish(s);return s.flight;
 },[publish]);
 const load=useCallback((s:Session,force=false):Promise<void>=>{
  if(s.loading)return s.loading;
  if(s.flight||s.dirty&&!force)return Promise.resolve();
  const startBook=s.book;
  const run=async()=>{
   try{
    let result=await readRemote(s);
    // Read legacy local books once. The server merges only never-seen UUIDs.
    // Never remove the local copy until its import was acknowledged.
    const legacy=readSaleDrafts(window.localStorage,s.key);
    if(legacy.raw!==null){
     let local=legacy.book;
     try{const id=pendingKey?readPendingSale(window.localStorage,pendingKey)?.args.p_client_operation_id:undefined;if(id)local=removeSaleDraft(local,id);}catch{/* separate recovery UI handles damage */}
     try{const id=checkoutKey?readCheckoutIntent(window.localStorage,checkoutKey)?.operation:undefined;if(id)local=removeSaleDraft(local,id);}catch{/* separate recovery UI handles damage */}
     result=await saveRemote(s,local,true);
     if(window.localStorage.getItem(s.key)===legacy.raw)window.localStorage.removeItem(s.key);
    }
    // Never overwrite an optimistic edit started during an ordinary refresh.
    if((s.dirty&&(!force||s.book!==startBook))||result.revision<s.revision)return;
    apply(s,result);
   }catch(e){s.error=message(e);}
   finally{publish(s);}
  };
  s.loading=run().finally(()=>{s.loading=null;});return s.loading;
 },[pendingKey,checkoutKey,publish]);
 const reload=useCallback(async()=>{
  const s=sessions.current.get(key);if(!s)return;
  if(s.flight)await s.flight.catch(()=>{});
  if(s.conflict&&s.dirty){
   if(!window.confirm("Otro dispositivo cambió los borradores. ¿Cargar la versión del servidor y descartar únicamente los cambios sin sincronizar de este dispositivo?"))return;
   await load(s,true);return;
  }
  if(s.dirty){await flush(s).catch(()=>{});return;}
  await load(s,true);
 },[key,load,flush]);
 useEffect(()=>{
  mounted.current=true;
  if(!key)return()=>{mounted.current=false;};
  let s=sessions.current.get(key);
  if(!s){const book=emptySaleDraftBook();s={key,branch:key.split(":").at(-1)!,book,confirmed:book,revision:0,ready:false,dirty:false,error:"",conflict:false,flight:null,loading:null};sessions.current.set(key,s);}
  const current=s;publish(current);void load(current);
  const sync=()=>{if(!document.hidden&&!current.dirty&&!current.flight)void load(current);};
  const storage=(e:StorageEvent)=>{if(e.key===key||e.key===pendingKey||e.key===checkoutKey||e.key===null)sync();};
  const beforeUnload=(e:BeforeUnloadEvent)=>{if([...sessions.current.values()].some(x=>x.dirty)){e.preventDefault();e.returnValue="";}};
  const timer=window.setInterval(sync,15000);
  window.addEventListener("focus",sync);window.addEventListener("storage",storage);window.addEventListener("beforeunload",beforeUnload);
  return()=>{mounted.current=false;window.clearInterval(timer);window.removeEventListener("focus",sync);window.removeEventListener("storage",storage);window.removeEventListener("beforeunload",beforeUnload);};
 },[key,pendingKey,checkoutKey,load,publish]);
 function mutate(change:(current:SaleDraftBook)=>SaleDraftBook){
  const s=sessions.current.get(key);
  if(!s?.ready||s.error||scope.current!==key)throw new Error("Los borradores aún no están disponibles.");
  const next=change(s.book);if(next===s.book||canonical(next)===canonical(s.book))return;
  s.book=next;s.dirty=true;publish(s);void flush(s).catch(()=>{});
 }
 function edit(change:(current:SaleDraftBook)=>SaleDraftBook){try{mutate(change);}catch(e){const s=sessions.current.get(key);if(s){s.error=message(e);publish(s);}}}
 function setCart(update:CartItem[]|((items:CartItem[])=>CartItem[])){
  edit(b=>{const current=b.active?.cart??[];const next=typeof update==="function"?update(current):update;
   if(next===current||(!next.length&&!b.active)||canonical(next)===canonical(current))return b;
   return updateSaleDraft(b,next,b.active?.manualKind??"percent",b.active?.manualValue??"",crypto.randomUUID(),Date.now());});
 }
 function setManualKind(kind:"percent"|"fixed"){edit(b=>b.active?updateSaleDraft(b,b.active.cart,kind,b.active.manualValue,b.active.id,Date.now()):b);}
 function setManualValue(value:string){edit(b=>b.active?updateSaleDraft(b,b.active.cart,b.active.manualKind,value,b.active.id,Date.now()):b);}
 const book=view.key===key?view.book:emptySaleDraftBook();
 async function assertCurrent(id:string){
  const s=sessions.current.get(key);
  if(!s?.ready||s.error||scope.current!==key||book.active?.id!==id||canonical(book.active)!==canonical(s.book.active))throw new Error("El borrador cambió. Actualiza antes de cobrar.");
  const expected=canonical(s.book.active);
  await flush(s);
  const remote=await readRemote(s);
  if(scope.current!==key||s.dirty||remote.revision!==s.revision||canonical(remote.book.active)!==expected||canonical(s.book.active)!==expected){
   if(!s.dirty){apply(s,remote);publish(s);}
   throw new Error("El borrador cambió en otro dispositivo. Revisa el carrito antes de cobrar.");
  }
 }
 async function consume(_id:string){
  // Only the durable journal may retire a UUID. Refresh, never delete a cart
  // on the strength of a browser-only intent or a lost network response.
  const s=sessions.current.get(key);if(!s)return;
  if(s.flight)await s.flight.catch(()=>{});
  if(s.loading)await s.loading;
  if(!s.dirty)await load(s,true);
 }
 function restore(cart:CartItem[],kind:"fixed"|"percent",value:string){
  mutate(b=>{if(b.active)throw new Error("Ya hay otro carrito activo.");return updateSaleDraft(b,cart,kind,value,crypto.randomUUID(),Date.now());});
 }
 return {book,ready:view.key===key&&view.ready,error:view.key===key?view.error:"",syncing:view.key===key&&view.syncing,reload,restore,setCart,setManualKind,setManualValue,assertCurrent,consume,
  park:()=>edit(parkSaleDraft),resume:(id:string)=>edit(b=>resumeSaleDraft(b,id)),discard:(id:string)=>edit(b=>removeSaleDraft(b,id))};
}
