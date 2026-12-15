"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {emptySaleDraftBook,readSaleDrafts,writeSaleDrafts,updateSaleDraft,parkSaleDraft,resumeSaleDraft,removeSaleDraft,type SaleDraftBook} from "@/lib/saleDrafts";
import {readPendingSale} from "@/lib/pendingWebSale";
import {readCheckoutIntent} from "@/lib/pendingCheckoutIntent";
import type {CartItem} from "./types";

export function useSaleDrafts(key:string,pendingKey:string|null,checkoutKey:string){
 const [book,setBook]=useState(emptySaleDraftBook);
 const [ready,setReady]=useState(false),[error,setError]=useState("");
 const snapshot=useRef<{book:SaleDraftBook;raw:string|null}|null>(null);
 const mounted=useRef(false);
 const publish=useCallback((next:{book:SaleDraftBook;raw:string|null})=>{
  snapshot.current=next;if(mounted.current){setBook(next.book);setReady(true);setError("");}
 },[]);
 const reload=useCallback(()=>{
  if(!key)return;
  try{
   let next=readSaleDrafts(window.localStorage,key);
   // If a crash happened between saving the payment intent and consuming its
   // draft, the intent owns that exact UUID. Never restore it as a fresh sale.
   let saleId:string|undefined,linkId:string|undefined;
   try{saleId=pendingKey?readPendingSale(window.localStorage,pendingKey)?.args.p_client_operation_id:undefined;}catch{/* recovery UI handles damaged references */}
   try{linkId=checkoutKey?readCheckoutIntent(window.localStorage,checkoutKey)?.operation:undefined;}catch{/* recovery UI handles damaged references */}
   let cleaned=next.book;
   for(const id of [saleId,linkId])if(id&&(cleaned.active?.id===id||cleaned.waiting.some(d=>d.id===id)))cleaned=removeSaleDraft(cleaned,id);
   if(cleaned!==next.book)next={book:cleaned,raw:writeSaleDrafts(window.localStorage,key,next.raw,cleaned)};
   publish(next);
  }catch(e){snapshot.current=null;if(mounted.current){setReady(false);setError(e instanceof Error?e.message:"No se pudieron leer los borradores.");}}
 },[key,pendingKey,checkoutKey,publish]);
 useEffect(()=>{
  mounted.current=true;reload();
  const sync=(e:StorageEvent)=>{if(e.key===key||e.key===pendingKey||e.key===checkoutKey||e.key===null)reload();};
  window.addEventListener("storage",sync);
  return()=>{mounted.current=false;window.removeEventListener("storage",sync);};
 },[key,pendingKey,checkoutKey,reload]);
 function mutate(change:(current:SaleDraftBook)=>SaleDraftBook){
  const old=snapshot.current;if(!old||!key)throw new Error("Los borradores aún no están disponibles.");
  try{
   const next=change(old.book);
   if(next===old.book)return;
   const raw=writeSaleDrafts(window.localStorage,key,old.raw,next);publish({book:next,raw});
  }catch(e){
   if(mounted.current)setError(e instanceof Error?e.message:"No se pudo guardar el borrador.");
   throw e;
  }
 }
 function edit(change:(current:SaleDraftBook)=>SaleDraftBook){try{mutate(change);}catch{/* error is visible; never claim persistence */}}
 function setCart(update:CartItem[]|((items:CartItem[])=>CartItem[])){
  edit(b=>{const current=b.active?.cart??[];const next=typeof update==="function"?update(current):update;
   if(next===current||(!next.length&&!b.active))return b;
   return updateSaleDraft(b,next,b.active?.manualKind??"percent",b.active?.manualValue??"",crypto.randomUUID(),Date.now());});
 }
 function setManualKind(kind:"percent"|"fixed"){edit(b=>b.active?updateSaleDraft(b,b.active.cart,kind,b.active.manualValue,b.active.id,Date.now()):b);}
 function setManualValue(value:string){edit(b=>b.active?updateSaleDraft(b,b.active.cart,b.active.manualKind,value,b.active.id,Date.now()):b);}
 function assertCurrent(id:string){
  if(!snapshot.current||snapshot.current.book.active?.id!==id||book.active?.id!==id||JSON.stringify(book.active)!==JSON.stringify(snapshot.current.book.active)||window.localStorage.getItem(key)!==snapshot.current.raw)throw new Error("El borrador cambió. Actualiza antes de cobrar.");
 }
 function consume(id:string){
  // Can finish after unmount, but only the exact draft owned by this intent.
  const latest=readSaleDrafts(window.localStorage,key);
  if(latest.book.active?.id!==id&&!latest.book.waiting.some(d=>d.id===id))return;
  const next=removeSaleDraft(latest.book,id);
  publish({book:next,raw:writeSaleDrafts(window.localStorage,key,latest.raw,next)});
 }
 function restore(cart:CartItem[],kind:"fixed"|"percent",value:string){
  mutate(b=>{
   if(b.active)throw new Error("Ya hay otro carrito activo.");
   return updateSaleDraft(b,cart,kind,value,crypto.randomUUID(),Date.now());
  });
 }
 return {book,ready,error,reload,restore,setCart,setManualKind,setManualValue,assertCurrent,consume,
  park:()=>edit(parkSaleDraft),resume:(id:string)=>edit(b=>resumeSaleDraft(b,id)),
  discard:(id:string)=>edit(b=>removeSaleDraft(b,id))};
}
