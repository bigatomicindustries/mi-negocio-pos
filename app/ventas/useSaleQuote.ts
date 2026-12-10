"use client";
import { useMemo,useState,useEffect } from "react";
import { supabase } from "@/lib/supabase";
import type { CartItem,PromoQuote } from "./types";
import type { useAuth } from "@/context/AuthContext";
export function useSaleQuote(cart:CartItem[],puedeAdministrar:boolean,sucursalActiva:ReturnType<typeof useAuth>["sucursalActiva"]){
const [manualKind,setManualKind]=useState<"percent"|"fixed">("percent");
const [manualValue,setManualValue]=useState("");
const [quoteRetry,setQuoteRetry]=useState(0);
const [quoteResult,setQuoteResult]=useState<{key:string;data:PromoQuote|null;error:string}|null>(null);
const cartPayload=useMemo(()=>cart.map(item=>({product_id:item.id,quantity:item.quantity})),[cart]);
const manualNumber=puedeAdministrar?Number(manualValue):0;
const manualInvalid=puedeAdministrar&&manualValue!==""&&(!Number.isFinite(manualNumber)||manualNumber<0||manualNumber>99999999||(manualKind==="percent"&&manualNumber>100));
const appliedManualKind=manualNumber>0&&!manualInvalid?manualKind:null;
const appliedManualValue=appliedManualKind?manualNumber:null;
const quoteKey=JSON.stringify([sucursalActiva?.id,cartPayload,appliedManualKind,appliedManualValue,quoteRetry]);
const quote=quoteResult?.key===quoteKey?quoteResult.data:null;
const quoteError=quoteResult?.key===quoteKey?quoteResult.error:"";
const quoteReady=cart.length>0&&quote!==null&&!manualInvalid;
useEffect(()=>{
  if(!sucursalActiva?.id||cartPayload.length===0||manualInvalid)return;
  let cancelled=false;
  async function requestQuote(){
    try{
      const {data,error}=await supabase.rpc("quote_pos_sale",{p_items:cartPayload,p_branch_id:sucursalActiva?.id,p_manual_kind:appliedManualKind,p_manual_value:appliedManualValue});
      if(error)throw error;
      const q=data as PromoQuote;
      if(!q||!Number.isFinite(Number(q.total))||!Array.isArray(q.lines))throw new Error("Respuesta de precios inválida");
      if(!cancelled)setQuoteResult({key:quoteKey,data:q,error:""});
    }catch(e){
      if(!cancelled)setQuoteResult({key:quoteKey,data:null,error:typeof e==="object"&&e&&"message" in e?String(e.message):"No se pudo verificar el precio"});
    }
  }
  void requestQuote();
  return ()=>{cancelled=true};
},[sucursalActiva?.id,cartPayload,manualInvalid,appliedManualKind,appliedManualValue,quoteKey]);
return {manualKind,setManualKind,manualValue,setManualValue,quoteRetry,setQuoteRetry,quote,quoteError,quoteReady,manualInvalid,appliedManualKind,appliedManualValue};
}
