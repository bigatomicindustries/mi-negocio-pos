"use client";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
export type ReconciliationSummary={data:{total:number;pending:number}|null;error:string};
export function useReconciliationSummary(branchId:string|undefined,scope:string,revision:number):ReconciliationSummary{
 const key=branchId?JSON.stringify([scope,branchId]):"";
 const [state,setState]=useState<{key:string;data:ReconciliationSummary["data"];error:string}>({key:"",data:null,error:""});
 useEffect(()=>{
  if(!branchId)return;
  let live=true,version=0;
  async function load(){
   const current=++version;
   try{
    const [all,pending]=await Promise.all([supabase.rpc("list_recoverable_web_sales_page",{p_branch_id:branchId,p_limit:1,p_offset:0}),supabase.rpc("list_recoverable_web_sales_page",{p_branch_id:branchId,p_limit:1,p_offset:0,p_status:"pending"})]);
    const total=Number(all.data?.pending_total),count=Number(pending.data?.total);
    if(all.error||pending.error||!Number.isSafeInteger(total)||!Number.isSafeInteger(count)||total<0||count<0)throw Error("No se pudo consultar el contador.");
    if(live&&version===current)setState({key,data:{total,pending:Math.min(total,count)},error:""});
   }catch{if(live&&version===current)setState({key,data:null,error:"No se pudo consultar el contador de pendientes."});}
  }
  const sync=()=>{if(!document.hidden)void load();};void load();
  const timer=window.setInterval(sync,30000);window.addEventListener("focus",sync);
  return()=>{live=false;window.clearInterval(timer);window.removeEventListener("focus",sync);};
 },[branchId,key,revision]);
 return state.key===key?{data:state.data,error:state.error}:{data:null,error:""};
}
