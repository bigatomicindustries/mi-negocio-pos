"use client";
import {useCallback,useEffect,useState,useRef} from "react";
import {supabase} from "@/lib/supabase";
import {useAuth} from "@/context/AuthContext";
import CheckoutCard,{checkoutAction} from "../enlaces-de-pago/CheckoutCard";
import {checkoutIntentKey,readCheckoutIntent,clearCheckoutIntent,type CheckoutIntent} from "@/lib/pendingCheckoutIntent";
import {runProtectedOperation} from "@/lib/pos-operation-lock";
type Row={id:string;operation:string;concept:string;status:string;known:boolean};
export default function CheckoutRecoveryPanel({branch,business}:{branch:string;business:string}){
 const {negocio,perfil}=useAuth();
 const key=checkoutIntentKey(negocio?.id,perfil?.id,branch);
 const [rows,setRows]=useState<Row[]>([]),[local,setLocal]=useState<CheckoutIntent|null>(null),[open,setOpen]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false),[damaged,setDamaged]=useState(false);
 const version=useRef(0);
 const reload=useCallback(async()=>{
  if(!key)return;
  const v=++version.current;
  let l:CheckoutIntent|null=null, bad=false;
  try{l=readCheckoutIntent(window.localStorage,key);}catch{bad=true;}
  const {data,error}=await supabase.rpc("list_checkout_creation_recovery",{p_branch:branch,p_operation:l?.operation??null});
  if(v!==version.current)return;
  setLocal(l);setDamaged(bad);
  if(error||!Array.isArray(data)){setError("No se pudo verificar la recuperación de enlaces.");return;}
  setRows(data);setError("");
 },[key,branch]);
 useEffect(()=>{
  const sync=()=>void reload().catch(()=>setError("No se pudo consultar la recuperación."));
  sync();const timer=setInterval(sync,12000);
  window.addEventListener("storage",sync);window.addEventListener("checkout-recovery",sync);window.addEventListener("focus",sync);
  return()=>{version.current++;clearInterval(timer);window.removeEventListener("storage",sync);window.removeEventListener("checkout-recovery",sync);window.removeEventListener("focus",sync);};
 },[reload]);
 async function act(fn:()=>Promise<void>){
  if(busy||!key)return;setBusy(true);setError("");
  try{await runProtectedOperation(navigator.locks,key,"retry",fn);await reload();window.dispatchEvent(new Event("checkout-recovery"));}
  catch(e){setError(e instanceof Error?e.message:"No se pudo confirmar la operación.");}
  finally{setBusy(false);}
 }
 const row=rows[0];
 if(!key||(!row&&!local&&!damaged&&!error))return null;
 return <section className="mt-4 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4" aria-label="Recuperación de enlaces">
  <p className="font-semibold">{row || local ? "Enlace de pago pendiente de recuperar" : "Verifica los enlaces de pago"}</p>
  <p className="text-sm">No vuelvas a cobrar esta compra. Revisa el enlace original.</p>
  {error&&<p role="alert">{error}</p>}
  {damaged&&<p role="alert">Referencia local ilegible. Consulta Enlaces de pago; no se permitirá crear otro hasta resolverla.</p>}
  {row&&<><p className="text-sm">{row.concept} · {row.id}</p><button className="rounded border px-3 py-2" onClick={()=>setOpen(!open)}>{open?"Ocultar solicitud":"Recuperar solicitud"}</button>
  {(open||local?.operation===row.operation)&&<CheckoutCard id={row.id} business={business} concept={row.concept}/>}
  {row.known&&<button disabled={busy} className="ml-2 rounded border px-3 py-2 font-semibold" onClick={()=>void act(async()=>{
    const {error}=await supabase.rpc("acknowledge_checkout_creation",{p_request:row.id});if(error)throw new Error(error.message);
    if(!damaged)clearCheckoutIntent(window.localStorage,key,row.operation);
    setOpen(false);
  })}>Confirmar solicitud recuperada y continuar</button>}
  {!row.known&&<button disabled={busy} className="ml-2 rounded border px-3 py-2" onClick={()=>void act(async()=>{await checkoutAction("PATCH",{id:row.id});setOpen(true);})}>Buscar enlace original en Mercado Pago</button>}</>}
  {!row&&local&&<><p className="text-sm">{local.concept} · $ {local.total.toFixed(2)} MXN</p>
  <button disabled={busy} className="rounded border px-3 py-2" onClick={()=>void act(async()=>{const p=readCheckoutIntent(window.localStorage,key);if(!p||p.operation!==local.operation)throw new Error("La intención cambió.");await checkoutAction("POST",p);setOpen(true);})}>Reintentar intención original</button>
  <button disabled={busy} className="ml-2 rounded border px-3 py-2" onClick={()=>{if(window.confirm("¿Descartar esta intención solo si nunca se registró una solicitud en el servidor?"))void act(async()=>{
   const {error}=await supabase.rpc("abandon_checkout_intent",{p_branch:branch,p_operation:local.operation});if(error)throw new Error(error.message);
   clearCheckoutIntent(window.localStorage,key,local.operation);
  });}}>Descartar intento no registrado</button></>}
  <button disabled={busy} className="ml-2 underline" onClick={()=>void reload()}>Actualizar recuperación</button>
 </section>;
}
