"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import { supabase } from "@/lib/supabase";

export type OperationKind="transfer"|"sale_return"|"purchase"|"supplier_return"|"result_entry";
export type DurableOperation={operation_id:string;branch_id:string;kind:OperationKind;args:Record<string,unknown>;status:"pending"|"committed"|"rejected";response:unknown;message:string|null;acknowledged_at:string|null};
function validate(value:unknown):DurableOperation|null {
 if(value===null)return null;
 const r=value as DurableOperation;
 if(!r||typeof r.operation_id!=="string"||typeof r.branch_id!=="string"||!["pending","committed","rejected"].includes(r.status)||!r.args)throw new Error("Respuesta de conciliación inválida.");
 return r;
}
export async function getDurableOperation(kind:OperationKind,branch:string,subject:string|null=null,signal?:AbortSignal){
 const query=supabase.rpc("get_pending_pos_operation",{p_kind:kind,p_branch_id:branch,p_subject:subject});
 const {data,error}=await (signal?query.abortSignal(signal):query);
 if(error)throw error;return validate(data);
}
export async function prepareDurableOperation(kind:OperationKind,branch:string,subject:string|null,id:string,args:Record<string,unknown>){
 const {data,error}=await supabase.rpc("prepare_pos_operation",{p_kind:kind,p_branch_id:branch,p_subject:subject,p_operation_id:id,p_args:args});
 if(error)throw error;const row=validate(data);
 if(!row||row.operation_id!==id||row.kind!==kind||row.branch_id!==branch)throw new Error("No se pudo confirmar la preparación de la operación.");
 return row;
}
export async function confirmDurableOperation(row:DurableOperation){
 const {data,error}=await supabase.rpc("confirm_pos_operation",{p_branch_id:row.branch_id,p_operation_id:row.operation_id});
 if(error)throw error;const next=validate(data);
 if(!next||next.operation_id!==row.operation_id||next.kind!==row.kind||next.branch_id!==row.branch_id||next.status==="pending")throw new Error("Respuesta de operación incierta.");
 return next;
}
export async function acknowledgeDurableOperation(row:DurableOperation){
 const {data,error}=await supabase.rpc("ack_pos_operation",{p_branch_id:row.branch_id,p_operation_id:row.operation_id});
 if(error||data!==true)throw error||new Error("No se pudo conciliar la operación.");
}
const message=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo consultar la operación.";
export function useDurableOperation(kind:OperationKind,branch:string|undefined,subject:string|null,actor:string|undefined){
 const key=actor&&branch?[actor,kind,branch,subject].join(":"):"";
 const scope=useRef(key);scope.current=key;
 const busyRef=useRef(false);
 const version=useRef(0);
 const [state,setState]=useState<{key:string;row:DurableOperation|null;error:string}|null>(null);
 const [busy,setBusy]=useState(false);
 const row=state?.key===key?state.row:null;
 const ready=!!key&&state?.key===key&&!state.error;
 const error=state?.key===key?state.error:"";
 const refresh=useCallback(async()=>{
  if(!key||!branch)return;
  const v=++version.current;
  try{const r=await getDurableOperation(kind,branch,subject);if(scope.current===key&&v===version.current)setState({key,row:r,error:""});}
  catch(e){if(scope.current===key&&v===version.current)setState(old=>({key,row:old?.key===key?old.row:null,error:message(e)}));}
 },[key,branch,kind,subject]);
 useEffect(()=>{if(!key)return;const sync=()=>{if(!busyRef.current)void refresh();};sync();window.addEventListener("focus",sync);return()=>{version.current++;window.removeEventListener("focus",sync);};},[key,refresh]);
 async function run(action:()=>Promise<DurableOperation|null>){
  if(!key||busyRef.current)return null;
  busyRef.current=true;setBusy(true);version.current++;
  try{const result=await action();if(scope.current===key)setState({key,row:result,error:""});return result;}
  catch(e){if(scope.current===key){await refresh();setState(old=>({key,row:old?.key===key?old.row:null,error:"Resultado incierto. Revisa la operación pendiente antes de repetir. "+message(e)}));}return null;}
  finally{busyRef.current=false;setBusy(false);}
 }
 async function submit(id:string,args:Record<string,unknown>){
  if(!ready||row||!branch||busyRef.current)return null;
  return run(async()=>{const existing=await getDurableOperation(kind,branch,subject);if(existing)return existing;
    const prepared=await prepareDurableOperation(kind,branch,subject,id,args);
    if(scope.current===key)setState({key,row:prepared,error:""});
    return confirmDurableOperation(prepared);
  });
 }
 async function retry(){if(!row||row.status!=="pending")return null;return run(()=>confirmDurableOperation(row));}
 async function acknowledge(){if(!row||row.status==="pending"||busyRef.current)return false;let ok=false;await run(async()=>{await acknowledgeDurableOperation(row);ok=true;return null;});return ok;}
 return {row,ready,error,busy,refresh,submit,retry,acknowledge};
}
export type DurableController=ReturnType<typeof useDurableOperation>;
