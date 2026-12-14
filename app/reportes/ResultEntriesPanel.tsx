"use client";
import {useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabase";
import {resultCategories,resultAmount,type ResultCategory} from "@/lib/incomeStatement";
import {useDurableOperation} from "@/lib/pos-durable-operation";
import OperationRecoveryPanel from "@/app/components/OperationRecoveryPanel";
type Entry={id:string;entry_date:string;category:ResultCategory;amount:number;concept:string;reference:string|null;cash_movement_id:string|null;created_at:string;voided_at:string|null;void_reason:string|null};
type Cash={id:string;amount:number;concept:string;entry_date:string;movement_type:"income"|"expense"};
const money=(n:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
export default function ResultEntriesPanel({branchId,actor,from,to,onChanged}:{branchId:string;actor:string|undefined;from:string;to:string;onChanged:()=>void}){
 const [date,setDate]=useState(to),[category,setCategory]=useState<ResultCategory>("rent"),[amount,setAmount]=useState(""),[concept,setConcept]=useState(""),[reference,setReference]=useState(""),[cashId,setCashId]=useState(""),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0);
 const [state,setState]=useState<{key:string;rows:Entry[];cash:Cash[];more:boolean;cashMore:boolean;error:string}|null>(null);
 const [error,setError]=useState(""),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false);
 const operation=useDurableOperation("result_entry",branchId,null,actor),sending=useRef(false);
 const blocked=!operation.ready||!!operation.row||operation.busy;
 const key=JSON.stringify([branchId,from,to,offset,revision]);
 const current=state?.key===key?state:null;
 useEffect(()=>{let active=true;void(async()=>{try{const {data,error}=await supabase.rpc("list_result_entries",{p_branch:branchId,p_from:from,p_to:to,p_offset:offset});if(error||!Array.isArray(data?.rows)||!Array.isArray(data?.cash))throw error??new Error("Respuesta inválida");if(active)setState({key,rows:data.rows.slice(0,50),cash:data.cash.slice(0,50),more:!!data.has_more,cashMore:!!data.cash_more,error:""});}catch(e){if(active)setState({key,rows:[],cash:[],more:false,cashMore:false,error:e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo consultar el registro."});}})();return()=>{active=false};},[key,branchId,from,to,offset]);
 const cash=current?.cash.find(c=>c.id===cashId);
 const allowed=(c:ResultCategory)=>cash?cash.movement_type==="income"?["other_income","excluded"].includes(c):!["other_income","sales_tax","depreciation"].includes(c):c!=="excluded";
 const n=resultAmount(amount);
 function selectCash(id:string){setCashId(id);setConfirmed(false);const m=current?.cash.find(c=>c.id===id);if(m){setDate(m.entry_date);setAmount(String(m.amount));setConcept(m.concept.slice(0,200));setCategory(m.movement_type==="income"?"other_income":"other_operating");}else{setCategory("rent");setAmount("");setConcept("");setDate(to);}}
 const ready=!blocked&&!!current&&!current.error&&n!==null&&!!concept.trim()&&date>=from&&date<=to&&allowed(category)&&(!cashId||!!cash)&&confirmed;
 function refreshResults(){setOffset(0);setRevision(v=>v+1);onChanged();}
 function resetForm(){setCashId("");setAmount("");setConcept("");setReference("");setCategory("rent");setDate(to);setConfirmed(false);}
 async function save(){
  if(!ready||sending.current)return;
  sending.current=true;setBusy(true);setError("");
  const id=crypto.randomUUID();
  const args={p_id:id,p_branch:branchId,p_date:date,p_category:category,p_amount:n,p_concept:concept.trim(),p_reference:reference.trim(),p_cash:cashId||null};
  try{
    const result=await operation.submit(id,args);
    if(result?.status==="committed")refreshResults();
    // Keep the server journal visible until the administrator acknowledges it.
  }finally{sending.current=false;setBusy(false);}
 }
 async function voidEntry(id:string){if(blocked||sending.current)return;const reason=window.prompt("Motivo de anulación (no cambia caja ni inventario):");if(!reason?.trim())return;sending.current=true;setBusy(true);setError("");try{const {error}=await supabase.rpc("void_result_entry",{p_id:id,p_branch:branchId,p_reason:reason.trim()});if(error)throw error;setRevision(v=>v+1);onChanged();}catch(e){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo anular.");}finally{sending.current=false;setBusy(false);}}
 return <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4" aria-label="Registro financiero">
 <h2 className="text-lg font-bold">Registro financiero</h2>
 <p className="text-sm text-slate-500">Clasifica movimientos existentes de caja o registra gastos e ingresos no reflejados en el POS. No se crea otro movimiento de caja. No registres compras de inventario, devoluciones, mermas, faltantes ni comisiones ya conciliadas como gasto adicional.</p>
 {error&&<p role="alert" className="text-red-700">{error}</p>}
 {current?.error&&<p role="alert" className="text-red-700">{current.error}</p>}
 <OperationRecoveryPanel operation={operation} onResult={refreshResults} onAcknowledged={committed=>{if(committed)resetForm();else setConfirmed(false);refreshResults();}}/>
 <fieldset disabled={blocked||busy||!current||!!current.error} className="grid gap-3 sm:grid-cols-2">
 <label className="text-sm sm:col-span-2">Movimiento de caja existente (opcional)<select className="block w-full rounded border p-2" value={cashId} onChange={e=>selectCash(e.target.value)}><option value="">Registro independiente</option>{current?.cash.map(c=><option key={c.id} value={c.id}>{c.entry_date} · {c.movement_type==="income"?"Entrada":"Salida"} · {money(c.amount)} · {c.concept}</option>)}</select></label>
 {current?.cashMore&&<p className="text-xs text-amber-700 sm:col-span-2">Hay más movimientos sin clasificar; reduce el periodo o clasifica los primeros.</p>}
 <label className="text-sm">Fecha de reconocimiento<input type="date" min={from} max={to} disabled={!!cashId} value={date} onChange={e=>{setDate(e.target.value);setConfirmed(false);}} className="block w-full rounded border p-2"/></label>
 <label className="text-sm">Categoría<select className="block w-full rounded border p-2" value={category} onChange={e=>{setCategory(e.target.value as ResultCategory);setConfirmed(false);}}>{Object.entries(resultCategories).filter(([k])=>allowed(k as ResultCategory)).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
 <label className="text-sm">Importe MXN<input inputMode="decimal" disabled={!!cashId} value={amount} onChange={e=>{setAmount(e.target.value);setConfirmed(false);}} className="block w-full rounded border p-2"/></label>
 <label className="text-sm">Concepto<input maxLength={200} value={concept} onChange={e=>{setConcept(e.target.value);setConfirmed(false);}} className="block w-full rounded border p-2"/></label>
 <label className="text-sm sm:col-span-2">Referencia / comprobante (opcional)<input maxLength={160} value={reference} onChange={e=>{setReference(e.target.value);setConfirmed(false);}} className="block w-full rounded border p-2"/></label>
 {category==="sales_tax"&&<p className="text-xs sm:col-span-2">Captura solo impuestos indirectos ya incluidos en las ventas del periodo, netos de devoluciones. No es el pago del IVA al SAT. No se calcula automáticamente.</p>}
 {category==="external_fee"&&<p className="text-xs sm:col-span-2">Solo comisiones no incluidas en la conciliación bancaria manual POS-008, por ejemplo Point o Checkout Pro según el estado de cuenta.</p>}
 <label className="flex gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo que este concepto no está contabilizado previamente en los resultados.</label>
 <button type="button" disabled={!ready} onClick={()=>void save()} className="rounded bg-green-700 px-4 py-2 font-semibold text-white disabled:opacity-50">Registrar concepto financiero</button>
 <button type="button" onClick={()=>{setRevision(v=>v+1);setError("");void operation.refresh();}} className="rounded border px-4 py-2">Actualizar registros</button>
 </fieldset>
 {!current?<p role="status">Consultando registros…</p>:current.rows.length===0?<p className="text-sm text-slate-500">Sin registros en este periodo.</p>:<div className="space-y-2">{current.rows.map(r=><article key={r.id} className="rounded border p-3"><div className="flex justify-between gap-3"><strong>{resultCategories[r.category]} · {money(r.amount)}</strong><span>{r.entry_date}</span></div><p className="break-words text-sm">{r.concept} {r.reference&&" · "+r.reference}</p><p className="text-xs text-slate-500">{r.cash_movement_id?"Vinculado a caja":"Registro independiente"}</p>{r.voided_at?<p className="text-red-700 text-sm">Anulado: {r.void_reason}</p>:<button type="button" disabled={blocked||busy} className="mt-2 text-red-700 underline" onClick={()=>void voidEntry(r.id)}>Anular registro</button>}</article>)}</div>}
 <div className="flex justify-between"><button disabled={!offset||busy} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Anterior</button><span>Página {offset/50+1}</span><button disabled={!current?.more||busy} onClick={()=>setOffset(v=>v+50)}>Siguiente</button></div>
 </section>;
}
