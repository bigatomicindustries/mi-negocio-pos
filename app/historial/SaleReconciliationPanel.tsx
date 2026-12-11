"use client";
import {useEffect,useRef,useState} from "react";
import ActionIcon from "@/components/ActionIcon";
import type {ReconciliationSummary} from "./useReconciliationSummary";
import {supabase} from "@/lib/supabase";
import type { RecoveryRow } from "../ventas/sales-recovery-service";

const statusLabel = { pending: "Por confirmar", committed: "Registrada · ticket pendiente", rejected: "Rechazada · por revisar" };
const size=25;
function dayBoundary(value:string,next=false){if(!value)return null;const d=new Date(value+"T00:00:00");if(next)d.setDate(d.getDate()+1);return d.toISOString();}
export default function SaleReconciliationPanel({branchId,canSupervise,summary,revision,onRefresh,onRecoverOwn,formatoDinero}: {
  branchId:string;canSupervise:boolean;summary:ReconciliationSummary;revision:number;onRefresh:()=>void;onRecoverOwn:()=>void;formatoDinero:(n:number)=>string;
}) {
 const [page,setPage]=useState(0),[search,setSearch]=useState(""),[cashier,setCashier]=useState(""),[status,setStatus]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState("");
 const [result,setResult]=useState<{branch:string;rows:RecoveryRow[];total:number;pending_total:number}|null>(null);
 const [pageLoading,setPageLoading]=useState(true),[pageError,setPageError]=useState("");
 const [filtersOpen,setFiltersOpen]=useState(false);
 const resolutionRef=useRef<HTMLDivElement>(null);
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
  setPageLoading(true);
  const timer=window.setTimeout(()=>void load(),150);
  return()=>{active=false;window.clearTimeout(timer);};
 },[branchId,page,search,cashier,status,from,to,revision]);
 function refresh(){onRefresh();}
 useEffect(()=>{if(selected)resolutionRef.current?.scrollIntoView({block:"nearest",behavior:"smooth"});},[selected]);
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
 const filtered=!!(search.trim()||cashier.trim()||status||from||to);
 const activeFilters=[cashier,status,from,to].filter(Boolean).length;
 const inputClass="mt-1 block w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-green-500";
 return <section aria-label="Conciliación de ventas" className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">Conciliación de ventas</h2><p className="mt-1 text-sm text-slate-500">Revisa las operaciones pendientes de esta sucursal.</p></div><button type="button" onClick={refresh} disabled={resolving||pageLoading} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50">Actualizar</button></div>
  <div className="grid grid-cols-3 gap-2 sm:gap-3">{[["Sin conciliar",summary.data?.total],["Por confirmar",summary.data?.pending],["Por revisar",summary.data?summary.data.total-summary.data.pending:undefined]].map(([label,value])=><div key={String(label)} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4"><p className="text-xs font-medium text-slate-500 sm:text-sm">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{value??"—"}</p></div>)}</div>
  {summary.error&&<p role="status" className="text-xs text-slate-500">{summary.error}</p>}
  <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
   <div className="flex items-center gap-2"><div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:border-green-500"><span className="shrink-0 text-slate-400"><ActionIcon name="search"/></span><input aria-label="Buscar folio" placeholder="Buscar folio o referencia..." value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}} className="w-full min-w-0 bg-transparent py-2.5 text-sm outline-none"/></div><button type="button" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(v=>!v)} className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold hover:bg-slate-50"><ActionIcon name="sliders-horizontal"/>Filtros{activeFilters>0&&<span className="rounded-full bg-slate-100 px-1.5 text-xs">{activeFilters}</span>}</button></div>
   {filtersOpen&&<div className="mt-4 border-t border-slate-200 pt-3"><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <label className="text-xs font-medium text-slate-600">Cajero<input aria-label="Filtrar cajero" placeholder="Nombre o referencia" value={cashier} onChange={e=>{setCashier(e.target.value);setPage(0);}} className={inputClass}/></label>
    <label className="text-xs font-medium text-slate-600">Estado<select value={status} onChange={e=>{setStatus(e.target.value);setPage(0);}} className={inputClass}><option value="">Todos</option><option value="pending">Por confirmar</option><option value="committed">Registrada</option><option value="rejected">Rechazada</option></select></label>
    <label className="text-xs font-medium text-slate-600">Desde<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(0);}} className={inputClass}/></label>
    <label className="text-xs font-medium text-slate-600">Hasta<input type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(0);}} className={inputClass}/></label>
   </div><p className="mt-2 text-xs text-slate-500">Fechas según la zona horaria del equipo.</p></div>}
   {filtered&&<button type="button" onClick={()=>{setSearch("");setCashier("");setStatus("");setFrom("");setTo("");setPage(0);}} className="mt-3 text-xs font-semibold text-green-700 underline">Limpiar filtros</button>}
  </div>
  {pageError&&<p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{pageError} <button type="button" onClick={refresh} className="underline">Reintentar</button></p>}
  {pageLoading&&<p role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Consultando operaciones…</p>}
  {!pageLoading&&!pageError&&current?.total===0&&<div className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center"><div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-green-50 text-green-700"><ActionIcon name="clipboard-check"/></div><p className="font-semibold">{filtered?"No se encontraron operaciones":"Todo al día"}</p><p className="mt-1 text-sm text-slate-500">{filtered?"Prueba con otros filtros.":"No hay ventas pendientes de conciliación en esta sucursal."}</p></div>}
  {!pageLoading&&current&&current.total>0&&<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="divide-y divide-slate-200">{current.rows.map(row=><article key={row.operation_id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 p-4 sm:p-5">
   <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{row.sale_number?"Folio: "+row.sale_number:"Operación pendiente"}</strong><span className={"rounded-full px-2.5 py-1 text-xs font-semibold "+(row.status==="pending"?"bg-amber-100 text-amber-900":row.status==="committed"?"bg-green-100 text-green-700":"bg-red-50 text-red-700")}>{statusLabel[row.status]}</span></div><p className="mt-1.5 text-sm text-slate-600">{row.own?"Tu operación":row.cashier??"Otro cajero"} · {row.payment_method==="cash"?"Efectivo":row.payment_method==="card"?"Tarjeta":"Transferencia"}</p><p className="mt-1 text-xs text-slate-500">{new Date(row.created_at).toLocaleString("es-MX")}</p>{row.message&&<p className="mt-2 text-xs text-slate-600">{row.message}</p>}<details className="mt-2 text-xs text-slate-500"><summary className="cursor-pointer">Referencia de operación</summary><p className="mt-1 break-all">{row.operation_id}</p></details></div>
   <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:flex-col sm:items-end"><strong className="text-lg tabular-nums">{formatoDinero(Number(row.total))}</strong>{row.own?<button type="button" disabled={resolving} onClick={onRecoverOwn} className="rounded-xl border border-green-600 px-3 py-2 text-sm font-semibold text-green-700 disabled:opacity-50">Recuperar operación</button>:canSupervise&&<button type="button" disabled={resolving} className="rounded-xl bg-green-600 px-3 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50" onClick={()=>select(row)}>Conciliar como supervisor</button>}</div>
  </article>)}</div><nav aria-label="Paginación de conciliación" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-sm"><span className="text-slate-500">{page*size+1}–{Math.min(current.total,(page+1)*size)} de {current.total}</span><div className="flex gap-2"><button type="button" disabled={page===0||pageLoading||resolving} className="rounded-xl border border-slate-200 px-3 py-2 disabled:opacity-40" onClick={()=>setPage(p=>p-1)}>Anterior</button><button type="button" disabled={(page+1)*size>=current.total||pageLoading||resolving} className="rounded-xl border border-slate-200 px-3 py-2 disabled:opacity-40" onClick={()=>setPage(p=>p+1)}>Siguiente</button></div></nav></div>}
  {selected&&<div ref={resolutionRef} className="mt-4 rounded-2xl border border-amber-200 bg-white p-5 text-sm" role="region" aria-label="Conciliación excepcional">
   <h3 className="font-semibold">Conciliación excepcional · {selected.cashier??"Cajero"}</h3>
   <p className="mt-1 break-all">Referencia {selected.operation_id}</p>
   <p className="mt-2">{selected.status==="pending"?"Verifica el pago antes de resolver. Una venta pagada solo se registrará si su turno original continúa abierto y el importe y existencias siguen siendo válidos. No se genera otro cargo bancario.":"Verifica el resultado y el pago antes de reconocerlo. La identidad del cajero original no cambia."}</p>
   {selected.status==="pending"&&<label className="mt-3 block">Resultado de la verificación<select value={resolutionAction} onChange={e=>{setResolutionAction(e.target.value as "confirm_paid"|"reject_unpaid");setChecked(false);}} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-3 outline-none focus:border-green-500"><option value="confirm_paid">Pago recibido: registrar venta original</option><option value="reject_unpaid">Pago no recibido: rechazar solicitud</option></select></label>}
   <label className="mt-3 block">Motivo<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-3 outline-none focus:border-green-500"/></label>
   <label className="mt-3 block">Evidencia de verificación (folio o descripción, sin datos sensibles)<textarea value={evidence} onChange={e=>setEvidence(e.target.value)} maxLength={1000} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-3 outline-none focus:border-green-500"/></label>
   <label className="mt-3 flex gap-2"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>{selected.status==="pending"?(resolutionAction==="confirm_paid"?"Confirmo que el pago fue recibido por el importe mostrado y no se registró otra venta.":"Confirmo que no se recibió pago."):"Confirmo que revisé el pago y el resultado."}</label>
   {resolutionError&&<p role="alert" className="mt-2 text-red-700">{resolutionError}</p>}
   <div className="mt-3 flex gap-2"><button type="button" disabled={resolving} className="rounded-lg border px-3 py-2" onClick={()=>setSelected(null)}>Cancelar</button><button type="button" disabled={resolving||!checked||reason.trim().length<10||evidence.trim().length<10} className="rounded-xl bg-green-600 px-4 py-2.5 font-semibold text-white hover:bg-green-700 disabled:opacity-50" onClick={()=>void resolve()}>{resolving?"Conciliando…":selected.status==="pending"?(resolutionAction==="confirm_paid"?"Registrar venta original":"Rechazar sin pago"):"Conciliar resultado"}</button></div>
  </div>}
 </section>;
}
