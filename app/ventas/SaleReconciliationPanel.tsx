"use client";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
import type { RecoveryRow } from "./sales-recovery-service";

const statusLabel = { pending: "Por confirmar", committed: "Registrada · ticket pendiente", rejected: "Rechazada · por revisar" };
const size=25;
function dayBoundary(value:string,next=false){if(!value)return null;const d=new Date(value+"T00:00:00");if(next)d.setDate(d.getDate()+1);return d.toISOString();}
export default function SaleReconciliationPanel({branchId,canSupervise,rows,loading,error,busy,onRefresh,formatoDinero}: {
  branchId?:string;canSupervise:boolean;rows: RecoveryRow[]; loading: boolean; error: string; busy: boolean; onRefresh: () => void; formatoDinero: (n:number) => string;
}) {
 const [page,setPage]=useState(0),[search,setSearch]=useState(""),[cashier,setCashier]=useState(""),[status,setStatus]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState("");
 const [result,setResult]=useState<{branch:string;rows:RecoveryRow[];total:number;pending_total:number}|null>(null);
 const [pageLoading,setPageLoading]=useState(false),[pageError,setPageError]=useState(""),[revision,setRevision]=useState(0);
 const [resolutionAction,setResolutionAction]=useState<"confirm_paid"|"reject_unpaid">("confirm_paid");
 const [selected,setSelected]=useState<RecoveryRow|null>(null),[reason,setReason]=useState(""),[evidence,setEvidence]=useState(""),[checked,setChecked]=useState(false),[resolving,setResolving]=useState(false),[resolutionError,setResolutionError]=useState("");
 const current=result?.branch===branchId?result:null;
 useEffect(()=>{setPage(0);setSelected(null);setReason("");setEvidence("");setChecked(false);},[branchId]);
 useEffect(()=>{
  if(!branchId)return;
  let active=true;
  async function load(){
   setPageLoading(true);setPageError("");
   try{
    if(from&&to&&from>to)throw new Error("El intervalo de fechas es inválido.");
    const {data,error}=await supabase.rpc("list_recoverable_web_sales_page",{p_branch_id:branchId,p_offset:page*size,p_limit:size,p_search:search.trim()||null,p_status:status||null,p_from:dayBoundary(from),p_to:dayBoundary(to,true),p_cashier:cashier.trim()||null});
    if(error||!data||!Array.isArray(data.rows)||!Number.isFinite(Number(data.total))||!Number.isFinite(Number(data.pending_total)))throw error||new Error("Respuesta de conciliación inválida.");
    if(active){setResult({branch:branchId!,rows:data.rows,total:Number(data.total),pending_total:Number(data.pending_total)});if(page>0&&page*size>=Number(data.total))setPage(Math.max(0,Math.ceil(Number(data.total)/size)-1));}
   }catch(e){if(active){setPageError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo consultar la página.");setResult(null);}}
   finally{if(active)setPageLoading(false);}
  }
  const timer=window.setTimeout(()=>void load(),150);
  return()=>{active=false;window.clearTimeout(timer);};
 },[branchId,page,search,cashier,status,from,to,revision,rows]);
 function refresh(){onRefresh();setRevision(n=>n+1);}
 function select(row:RecoveryRow){setSelected(row);setResolutionAction("confirm_paid");setReason("");setEvidence("");setChecked(false);setResolutionError("");}
 async function resolve(){
  if(!branchId||!selected||!canSupervise||selected.own||resolving||!checked||reason.trim().length<10||evidence.trim().length<10)return;
  setResolving(true);setResolutionError("");
  try{
   const {data,error}=await supabase.rpc("resolve_web_sale_as_supervisor",{p_branch_id:branchId,p_operation_id:selected.operation_id,p_action:selected.status==="pending"?resolutionAction:"acknowledge",p_reason:reason.trim(),p_payment_evidence:evidence.trim()});
   if(error||data?.acknowledged!==true)throw error||new Error("No se pudo verificar la conciliación.");
   setSelected(null);refresh();
  }catch(e){setResolutionError(e&&typeof e==="object"&&"message" in e?String(e.message):"Resultado incierto. Consulta el estado antes de repetir.");}
  finally{setResolving(false);}
 }
 return <section aria-label="Conciliación de ventas" className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Conciliación de ventas</h2><p className="text-sm text-slate-500">Operaciones pendientes de confirmar o revisar en esta sucursal. {current?current.pending_total+" sin conciliar.":""}</p></div><button type="button" onClick={refresh} disabled={busy||loading||pageLoading} className="rounded-lg border px-3 py-2 text-sm">Actualizar</button></div>
  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
   <label className="text-xs">Folio o referencia<input aria-label="Buscar folio" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}} className="block w-full rounded-lg border p-2 text-sm"/></label>
   <label className="text-xs">Cajero<input aria-label="Filtrar cajero" value={cashier} onChange={e=>{setCashier(e.target.value);setPage(0);}} className="block w-full rounded-lg border p-2 text-sm"/></label>
   <label className="text-xs">Estado<select value={status} onChange={e=>{setStatus(e.target.value);setPage(0);}} className="block w-full rounded-lg border p-2 text-sm"><option value="">Todos</option><option value="pending">Por confirmar</option><option value="committed">Registrada</option><option value="rejected">Rechazada</option></select></label>
   <label className="text-xs">Desde<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(0);}} className="block w-full rounded-lg border p-2 text-sm"/></label>
   <label className="text-xs">Hasta<input type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(0);}} className="block w-full rounded-lg border p-2 text-sm"/></label>
  </div>
  <p className="mt-1 text-xs text-slate-500">Fechas según la zona horaria del equipo.</p>
  {(error||pageError)&&<p role="alert" className="mt-3 text-sm text-red-700">{error||pageError}</p>}
  {pageLoading&&<p className="mt-3 text-sm">Consultando operaciones…</p>}
  {!pageLoading&&!pageError&&current?.total===0&&<p className="mt-3 text-sm text-slate-500">No hay operaciones que coincidan con los filtros.</p>}
  {!pageLoading&&current&&<><div className="mt-3 grid gap-2">{current.rows.map(row=><article key={row.operation_id} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-slate-800">
   <div className="flex flex-wrap justify-between gap-2"><strong>{statusLabel[row.status]}</strong><strong>{formatoDinero(Number(row.total))}</strong></div><p>{row.own?"Tu operación":row.cashier??"Otro cajero"} · {new Date(row.created_at).toLocaleString("es-MX")} · {row.payment_method==="cash"?"Efectivo":row.payment_method==="card"?"Tarjeta":"Transferencia"}</p>
   {row.sale_number&&<p>Folio: {row.sale_number}</p>}{row.message&&<p>{row.message}</p>}<p className="break-all text-xs">{row.operation_id}</p>
   {!row.own&&canSupervise&&<button type="button" disabled={busy||resolving} className="mt-2 rounded-lg border border-amber-600 px-3 py-2 font-medium" onClick={()=>select(row)}>Conciliar como supervisor</button>}
  </article>)}</div><div className="mt-3 flex items-center justify-between gap-2 text-sm"><span>{current.total? page*size+1:0}–{Math.min(current.total,(page+1)*size)} de {current.total}</span><div className="flex gap-2"><button type="button" disabled={page===0||pageLoading} className="rounded-lg border px-3 py-2 disabled:opacity-50" onClick={()=>setPage(p=>p-1)}>Anterior</button><button type="button" disabled={(page+1)*size>=current.total||pageLoading} className="rounded-lg border px-3 py-2 disabled:opacity-50" onClick={()=>setPage(p=>p+1)}>Siguiente</button></div></div></>}
  {selected&&<div className="mt-4 rounded-xl border border-amber-300 p-4 text-sm" role="region" aria-label="Conciliación excepcional">
   <h3 className="font-semibold">Conciliación excepcional · {selected.cashier??"Cajero"}</h3>
   <p className="mt-1 break-all">Referencia {selected.operation_id}</p>
   <p className="mt-2">{selected.status==="pending"?"Verifica el pago antes de resolver. Una venta pagada solo se registrará si su turno original continúa abierto y el importe y existencias siguen siendo válidos. No se genera otro cargo bancario.":"Verifica el resultado y el pago antes de reconocerlo. La identidad del cajero original no cambia."}</p>
   {selected.status==="pending"&&<label className="mt-3 block">Resultado de la verificación<select value={resolutionAction} onChange={e=>{setResolutionAction(e.target.value as "confirm_paid"|"reject_unpaid");setChecked(false);}} className="block w-full rounded-lg border p-2"><option value="confirm_paid">Pago recibido: registrar venta original</option><option value="reject_unpaid">Pago no recibido: rechazar solicitud</option></select></label>}
   <label className="mt-3 block">Motivo<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000} className="block w-full rounded-lg border p-2"/></label>
   <label className="mt-3 block">Evidencia de verificación (folio o descripción, sin datos sensibles)<textarea value={evidence} onChange={e=>setEvidence(e.target.value)} maxLength={1000} className="block w-full rounded-lg border p-2"/></label>
   <label className="mt-3 flex gap-2"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>{selected.status==="pending"?(resolutionAction==="confirm_paid"?"Confirmo que el pago fue recibido por el importe mostrado y no se registró otra venta.":"Confirmo que no se recibió pago."):"Confirmo que revisé el pago y el resultado."}</label>
   {resolutionError&&<p role="alert" className="mt-2 text-red-700">{resolutionError}</p>}
   <div className="mt-3 flex gap-2"><button type="button" disabled={resolving} className="rounded-lg border px-3 py-2" onClick={()=>setSelected(null)}>Cancelar</button><button type="button" disabled={resolving||!checked||reason.trim().length<10||evidence.trim().length<10} className="rounded-lg bg-amber-800 px-3 py-2 text-white disabled:opacity-50" onClick={()=>void resolve()}>{resolving?"Conciliando…":selected.status==="pending"?(resolutionAction==="confirm_paid"?"Registrar venta original":"Rechazar sin pago"):"Conciliar resultado"}</button></div>
  </div>}
 </section>;
}
