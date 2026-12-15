"use client";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
export type PurchaseQuote={lines:{id:string;subtotal:number}[];total:number};
export function usePurchaseQuote(branch:string|undefined,purchaseId:string|null,items:object[],enabled:boolean){
 const key=enabled&&branch&&items.length?JSON.stringify({p_branch_id:branch,p_purchase_id:purchaseId,p_items:items}):"";
 const [state,setState]=useState<{key:string;quote:PurchaseQuote|null;error:string}|null>(null);
 useEffect(()=>{
  if(!key){setState(null);return;}
  let active=true;const controller=new AbortController();
  const timer=setTimeout(async()=>{
   try{
    const {data,error}=await supabase.rpc("quote_purchase_operation",JSON.parse(key)).abortSignal(controller.signal);
    if(error)throw error;
    const input=JSON.parse(key).p_items;
    if(!data||!Array.isArray(data.lines)||data.lines.length!==input.length||!Number.isFinite(data.total)||data.total<0||
       input.some((i:{product_id?:string;purchase_item_id?:string})=>!data.lines.some((l:{id:string;subtotal:number})=>l.id===(i.product_id??i.purchase_item_id)&&Number.isFinite(l.subtotal)&&l.subtotal>=0)))
      throw new Error("Cotización inválida");
    if(active)setState({key,quote:data,error:""});
   }catch(e){if(active)setState({key,quote:null,error:e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo cotizar"});}
  },180);
  return()=>{active=false;controller.abort();clearTimeout(timer);};
 },[key]);
 return {quote:key&&state?.key===key?state.quote:null,error:key&&state?.key===key?state.error:"",loading:!!key&&state?.key!==key};
}
