"use client";
import {useEffect,useState,useRef} from "react";
import {supabase} from "@/lib/supabase";
import ManualPaymentApprovals from "./ManualPaymentApprovals";
import {manualLabels,settlementAmounts,type ManualMethod} from "@/lib/manualPayments";
type Row={sale_id:string;number:string;created_at:string;method:ManualMethod;amount:number;status:"pending"|"review"|"reconciled";reference:string|null;evidence:string|null;fee:number|null;deposited:number|null;settled_on:string|null;note:string|null;revision:number;updated_at:string|null};
const money=(n:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const labels={pending:"Pendiente de conciliación",review:"En revisión · no conciliado",reconciled:"Conciliado"};
function PaymentRow({row,onSaved}:{row:Row;onSaved:()=>void}){
 const [open,setOpen]=useState(false),[reference,setReference]=useState(row.reference??""),[evidence,setEvidence]=useState(row.evidence??""),[note,setNote]=useState(row.note??""),[fee,setFee]=useState("0"),[deposit,setDeposit]=useState(String(row.amount)),[date,setDate]=useState(today),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const sending=useRef(false);const amounts=settlementAmounts(Number(row.amount),fee,deposit);
 async function save(status:"review"|"reconciled"){
  if(sending.current||status==="reconciled"&&(!amounts||!reference.trim()||!date)||status==="review"&&!note.trim())return;
  if(status==="reconciled"&&!window.confirm("¿Confirmas que verificaste el abono y la comisión en el estado de cuenta? Esta conciliación quedará registrada."))return;
  sending.current=true;setBusy(true);setError("");
  try{
   const {error}=await supabase.rpc("reconcile_manual_payment",{p_sale:row.sale_id,p_method:row.method,p_revision:row.revision,p_status:status,p_reference:reference,p_evidence:evidence,p_fee:status==="reconciled"?amounts!.fee:null,p_deposited:status==="reconciled"?amounts!.deposited:null,p_settled_on:status==="reconciled"?date:null,p_note:note});
   if(error)throw error;setOpen(false);onSaved();
  }catch(e){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo confirmar. Actualiza la lista antes de reintentar.");}
  finally{sending.current=false;setBusy(false);}
 }
 return <article className={"rounded-xl border p-4 space-y-2 "+(row.status==="reconciled"?"border-slate-200":"border-amber-300 bg-amber-50/50")}>
 <div className="flex flex-wrap justify-between gap-2"><strong>{row.number} · {manualLabels[row.method]}</strong><strong>{money(Number(row.amount))}</strong></div>
 <p className={"text-sm font-semibold "+(row.status==="reconciled"?"text-emerald-700":"text-amber-900")}>{labels[row.status]} · {new Date(row.created_at).toLocaleDateString("es-MX",{timeZone:"America/Mexico_City"})}</p>
 {row.reference&&<p className="break-all text-sm">Referencia: {row.reference}</p>}
 {row.evidence&&<p className="break-words text-sm">Evidencia: {row.evidence}</p>}
 {row.note&&<p className="break-words text-sm">Nota: {row.note}</p>}
 {row.status==="reconciled"?<p className="text-sm">Abono: {money(Number(row.deposited))} · Comisión: {money(Number(row.fee))} · Fecha: {row.settled_on}</p>:<button type="button" className="rounded border px-3 py-2 font-semibold" onClick={()=>setOpen(!open)}>{open?"Cerrar edición":"Conciliar pago"}</button>}
 {open&&row.status!=="reconciled"&&<fieldset disabled={busy} className="grid gap-2 rounded-lg bg-slate-50 p-3">
  <p className="text-xs">Compara el importe con el comprobante o estado de cuenta real. No se realizará ningún cobro ni movimiento de caja.</p>
  <label className="text-sm">Referencia bancaria<input maxLength={160} value={reference} onChange={e=>setReference(e.target.value)} className="block w-full rounded border p-2"/></label>
  <label className="text-sm">Evidencia opcional (folio o ubicación del comprobante)<textarea maxLength={500} value={evidence} onChange={e=>setEvidence(e.target.value)} className="block w-full rounded border p-2"/></label>
  <label className="text-sm">Comisión MXN<input inputMode="decimal" value={fee} onChange={e=>setFee(e.target.value)} className="block w-full rounded border p-2"/></label>
  <label className="text-sm">Abono bancario MXN<input inputMode="decimal" value={deposit} onChange={e=>setDeposit(e.target.value)} className="block w-full rounded border p-2"/></label>
  <label className="text-sm">Fecha de liquidación<input type="date" max={today()} value={date} onChange={e=>setDate(e.target.value)} className="block w-full rounded border p-2"/></label>
  <label className="text-sm">Nota / motivo de revisión<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)} className="block w-full rounded border p-2"/></label>
  {!amounts&&<p role="alert" className="text-red-700 text-sm">Abono más comisión debe sumar {money(Number(row.amount))}.</p>}
  {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}
  <div className="flex flex-wrap gap-2"><button type="button" disabled={!note.trim()} onClick={()=>void save("review")} className="rounded border px-3 py-2 disabled:opacity-50">Marcar en revisión</button><button type="button" disabled={!amounts||!reference.trim()||!date} onClick={()=>void save("reconciled")} className="rounded bg-green-700 px-3 py-2 font-semibold text-white disabled:opacity-50">Confirmar conciliación</button></div>
 </fieldset>}
 </article>;
}
export default function ManualPaymentsPanel({branchId,saleId}:{branchId:string;saleId?:string}){
 const [status,setStatus]=useState(saleId?"all":"pending"),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0),[result,setResult]=useState<{key:string;rows:Row[];more:boolean;error:string}|null>(null);
 const key=JSON.stringify([branchId,saleId,status,offset,revision]);
 useEffect(()=>{let active=true;void (async()=>{try{const {data,error}=await supabase.rpc("list_manual_payments",{p_branch:branchId,p_status:status,p_offset:offset,p_sale:saleId??null});if(error||!Array.isArray(data?.rows))throw error??new Error("Respuesta inválida");if(active)setResult({key,rows:data.rows.slice(0,50),more:!!data.has_more,error:""});}catch(e){if(active)setResult({key,rows:[],more:false,error:e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron consultar los pagos."});}})();return()=>{active=false};},[key,branchId,saleId,status,offset]);
 const current=result?.key===key?result:null;
 return <section aria-label="Conciliación bancaria manual" className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
 <h2 className="text-lg font-bold">Conciliación bancaria manual</h2>
 {!saleId&&<ManualPaymentApprovals key={branchId} branchId={branchId}/> }
 <p className="text-sm text-slate-500">Tarjetas y transferencias registradas manualmente. Point y enlaces integrados se gestionan por separado. No representa un extracto bancario automático.</p>
 {!saleId&&<label className="text-sm">Estado <select value={status} onChange={e=>{setStatus(e.target.value);setOffset(0);}} className="rounded border p-2"><option value="pending">Pendientes</option><option value="review">En revisión</option><option value="reconciled">Conciliados</option><option value="all">Todos</option></select></label>}
 <button type="button" className="ml-2 rounded border px-3 py-2 text-sm" onClick={()=>setRevision(n=>n+1)}>Actualizar</button>
 {!current?<p role="status">Consultando pagos…</p>:current.error?<p role="alert" className="text-red-700">{current.error}</p>:current.rows.length===0?<p className="text-sm text-slate-500">No hay partidas en este estado.</p>:current.rows.map(r=><PaymentRow key={r.sale_id+":"+r.method+":"+r.revision} row={r} onSaved={()=>setRevision(n=>n+1)}/>)}
 {!saleId&&<div className="flex justify-between"><button type="button" disabled={!offset} onClick={()=>setOffset(n=>Math.max(0,n-50))}>Anterior</button><span>Página {offset/50+1}</span><button type="button" disabled={!current?.more} onClick={()=>setOffset(n=>n+50)}>Siguiente</button></div>}
 </section>;
}
