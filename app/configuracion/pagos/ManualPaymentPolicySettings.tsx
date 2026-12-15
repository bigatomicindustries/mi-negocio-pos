"use client";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
import {parseManualPolicy} from "@/lib/manualPayments";
export default function ManualPaymentPolicySettings(){
 const [required,setRequired]=useState(false),[threshold,setThreshold]=useState(""),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{let live=true;setLoaded(false);setError("");void (async()=>{try{const {data,error}=await supabase.rpc("get_manual_payment_policy");if(error)throw error;const p=parseManualPolicy(data);if(live){setRequired(p.require_reference);setThreshold(p.approval_threshold===null?"":String(p.approval_threshold));setLoaded(true);}}catch{if(live)setError("No se pudo cargar la política.");}})();return()=>{live=false;};},[retry]);
 const valid=threshold===""||(/^\d+(?:\.\d{1,2})?$/.test(threshold)&&Number(threshold)>0&&Number(threshold)<=9999999999.99);
 async function save(){if(!loaded||busy||!valid)return;if(threshold!==""&&!window.confirm("El límite exige otro administrador o gerente activo. Los clientes antiguos que no admitan esta política no podrán registrar pagos sujetos a ella. ¿Guardar?"))return;setBusy(true);setError("");setMessage("");try{const {data,error}=await supabase.rpc("set_manual_payment_policy",{p_require_reference:required,p_approval_threshold:threshold===""?null:Number(threshold)});if(error)throw error;parseManualPolicy(data);setMessage("Política de pagos manuales guardada.");}catch(e){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo guardar.");}finally{setBusy(false);}}
 return <section aria-label="Política de pagos manuales" className="my-5 space-y-3 rounded-xl border border-slate-200 p-4">
 <h2 className="text-lg font-bold">Seguridad de pagos manuales</h2>
 <p className="text-sm">Aplica a tarjeta externa, transferencia y sus partidas en pagos mixtos. No verifica el abono bancario automáticamente.</p>
 {error&&<p role="alert" className="text-red-700">{error} {!loaded&&<button type="button" className="underline" onClick={()=>setRetry(n=>n+1)}>Reintentar</button>}</p>}
 <fieldset disabled={!loaded||busy} className="space-y-3">
 <label className="flex gap-2"><input type="checkbox" checked={required} onChange={e=>{setRequired(e.target.checked);setMessage("");}}/> Exigir referencia de cada pago manual</label>
 <label className="block">Autorización adicional desde (MXN)<input className="block w-full rounded border p-2" inputMode="decimal" value={threshold} onChange={e=>{setThreshold(e.target.value);setMessage("");}} placeholder="Sin límite configurado"/></label>
 <p className="text-xs">Vacío: sin autorización adicional. El límite es inclusivo y se aplica a la suma de tarjeta externa y transferencia. La aprobación de otro administrador o gerente dura 15 minutos.</p>
 <button type="button" disabled={!loaded||busy||!valid} onClick={()=>void save()} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50">Guardar política de pagos</button>
 </fieldset>{message&&<p role="status">{message}</p>}</section>;
}
