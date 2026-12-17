"use client";
import {useEffect,useState} from "react";
import {quoteSaleReturn} from "./sale-return-service";
import type {ReturnQuote} from "./types";
import {paymentMethods,type PaymentParts} from "@/lib/mixedPayments";

type SelectedItem={sale_item_id:string;quantity:number};
function validateQuote(value:unknown,saleId:string,items:SelectedItem[],parts?:PaymentParts):ReturnQuote {
 const q=value as ReturnQuote;
 if(!q||q.sale_id!==saleId||!Array.isArray(q.lines)||q.lines.length!==items.length||
    !Number.isFinite(q.total)||q.total<0||!["cash","card","transfer","payment_link","mixed"].includes(q.payment_method)||
    q.lines.some((l,i)=>l.sale_item_id!==items[i].sale_item_id||l.quantity!==items[i].quantity||!Number.isFinite(l.subtotal)||l.subtotal<0)||
    q.lines.reduce((sum,l)=>sum+Math.round(l.subtotal*100),0)!==Math.round(q.total*100))
    throw new Error("Respuesta de cotización inválida.");
 if(q.payment_method==="mixed"&&q.total>0&&(!q.refund_parts||Object.values(q.refund_parts).reduce((sum,n)=>sum+Math.round(Number(n)*100),0)!==Math.round(q.total*100)))throw new Error("Desglose de reembolso inválido.");
 if(parts!==undefined&&(q.allocation_mode!=="custom"||paymentMethods.some(m=>Math.round(Number(q.refund_parts?.[m]??0)*100)!==Math.round(Number(parts[m]??0)*100))))throw new Error("El servidor no confirmó la distribución solicitada.");
 return q;
}
export function useReturnQuote(saleId:string|undefined,items:SelectedItem[],enabled:boolean,parts?:PaymentParts){
 const serialized=JSON.stringify([...items].sort((a,b)=>a.sale_item_id<b.sale_item_id?-1:a.sale_item_id>b.sale_item_id?1:0));
 const serializedParts=parts===undefined?"":JSON.stringify(parts);
 const [revision,setRevision]=useState(0);
 const key=enabled&&saleId&&items.length?JSON.stringify([saleId,serialized,serializedParts,revision]):"";
 const [state,setState]=useState<{key:string;quote:ReturnQuote|null;error:string}|null>(null);
 useEffect(()=>{
   if(!key||!saleId)return;
   const controller=new AbortController();
   const timer=setTimeout(async()=>{
     try{
       const selected=JSON.parse(serialized) as SelectedItem[];
       const requested=serializedParts?JSON.parse(serializedParts) as PaymentParts:undefined;
       const {data,error}=await quoteSaleReturn(saleId,selected,controller.signal,requested);
       if(error)throw error;
       const quote=validateQuote(data,saleId,selected,requested);
       if(!controller.signal.aborted)setState({key,quote,error:""});
     }catch(e){
       if(!controller.signal.aborted)setState({key,quote:null,error:e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo cotizar la devolución."});
     }
   },200);
   return()=>{clearTimeout(timer);controller.abort();};
 },[key,saleId,serialized,serializedParts]);
 const current=key&&state?.key===key?state:null;
 return {quote:current?.quote??null,quoteLoading:!!key&&!current,quoteError:current?.error??"",retryQuote:()=>setRevision(n=>n+1)};
}
