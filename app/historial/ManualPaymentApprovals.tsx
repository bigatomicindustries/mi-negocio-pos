"use client";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
import {useAuth} from "@/context/AuthContext";
type Request={operation_id:string;cashier_id:string;cashier:string;amount:number;total:number;method:string;parts:Record<string,number>|null;meta:Record<string,{reference?:string;evidence?:string}>|null;requested_at:string;approved_at:string|null;approved_by:string|null;fingerprint:string};
const money=(n:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
export default function ManualPaymentApprovals({branchId}:{branchId:string}){
 const {perfil}=useAuth();const [rows,setRows]=useState<Request[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(""),[rev,setRev]=useState(0);
 useEffect(()=>{let live=true;async function load(){try{const {data,error}=await supabase.rpc("list_manual_payment_approvals",{p_branch:branchId});if(error||!Array.isArray(data))throw error??new Error("Respuesta inválida");if(live){setRows(data);setError("");}}catch{if(live)setError("No se pudieron consultar las autorizaciones.");}}void load();const t=setInterval(load,10000);return()=>{live=false;clearInterval(t);};},[branchId,rev]);
 async function approve(r:Request){if(busy||r.cashier_id===perfil?.id||!window.confirm("¿Verificaste los importes y referencias? Autorizar no equivale a conciliar el abono bancario."))return;setBusy(r.operation_id);setError("");try{const {data,error}=await supabase.rpc("approve_manual_payment",{p_branch:branchId,p_operation:r.operation_id,p_fingerprint:r.fingerprint});if(error||data!==true)throw error??new Error("Respuesta inválida");setRev(v=>v+1);}catch(e){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo autorizar.");}finally{setBusy("");}}
 return <section aria-label="Autorizaciones de pagos manuales" className="space-y-2 rounded-xl border border-amber-300 p-3"><div className="flex justify-between gap-2"><h3 className="font-semibold">Autorizaciones adicionales</h3><button type="button" className="underline" onClick={()=>setRev(v=>v+1)}>Actualizar solicitudes</button></div>
 {error&&<p role="alert">{error}</p>}{!rows.length&&<p className="text-sm">No hay solicitudes vigentes.</p>}
 {rows.map(r=><article key={r.operation_id} className="rounded border p-3 space-y-1"><strong>{r.cashier} · {money(r.amount)} manual · Total {money(r.total)}</strong><p className="text-sm">{r.method==="mixed"?"Mixto":r.method==="card"?"Tarjeta":"Transferencia"} · {r.operation_id}</p>
 {r.parts&&<p>{Object.entries(r.parts).map(([m,a])=>m+": "+money(a)).join(" · ")}</p>}
 {r.meta&&Object.entries(r.meta).map(([m,v])=><p key={m} className="break-all text-sm">{m}: {v.reference||"Sin referencia"} {v.evidence||""}</p>)}
 <p className="text-sm">{r.approved_at&&Date.now()-new Date(r.approved_at).getTime()<900000?"Autorizada":"Pendiente de autorización"}</p>
 <button type="button" disabled={!!busy||r.cashier_id===perfil?.id} onClick={()=>void approve(r)} className="rounded bg-amber-900 px-3 py-2 text-white disabled:opacity-40">{r.cashier_id===perfil?.id?"Requiere otro autorizador":"Autorizar pago"}</button></article>)}</section>;
}
