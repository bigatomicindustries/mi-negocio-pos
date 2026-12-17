"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import Link from "next/link";
import {useAuth} from "@/context/AuthContext";
import {supabase} from "@/lib/supabase";
import {loadCatalogPage} from "@/app/ventas/sales-inventory-service";
import type {Product} from "@/app/ventas/types";
import type {CatalogLine} from "./ProductCatalog";

type Conversion={id:string;opportunity_id:string;title:string;operation_id:string;branch_id:string;branch_name:string;own:boolean;created_at:string;crm_total:number;status:string;payment_status:string|null;sale_id:string|null;sale_number:number|null;sale_total:number|null;payment_method:string|null;sale_date:string|null};
const states:Record<string,string>={sold:"Venta registrada",draft:"Borrador en POS",processing:"Cobro en proceso",payment_pending:"Enlace de pago",discarded:"Borrador descartado",review:"Requiere revisión"};
const payments:Record<string,string>={cash:"Efectivo",card:"Tarjeta",transfer:"Transferencia",mixed:"Pago mixto",payment_link:"Enlace de pago"};
const money=(n:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(n));
const msg=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo consultar la operación.";
const button="rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50";
function useHistory(opportunityId?:string,contactId?:string){
 const [items,setItems]=useState<Conversion[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[page,setPage]=useState(0),[more,setMore]=useState(false);
 const seq=useRef(0);
 const refresh=useCallback(async()=>{
  const token=++seq.current;setLoading(true);
  try{
   const r=await supabase.rpc("crm_pos_history",{p_opportunity:opportunityId??null,p_contact:contactId??null,p_offset:page*20});
   if(r.error)throw r.error;if(token!==seq.current)return;
   const result=(r.data||[]) as Conversion[];setItems(result.slice(0,20));setMore(result.length>20);setError("");
  }catch(e){if(token===seq.current)setError(msg(e));}finally{if(token===seq.current)setLoading(false);}
 },[opportunityId,contactId,page]);
 useEffect(()=>{void refresh();const focus=()=>void refresh();window.addEventListener("focus",focus);return()=>{seq.current++;window.removeEventListener("focus",focus);};},[refresh]);
 return {items,loading,error,refresh,page,setPage,more};
}
function ConversionRow({item}:{item:Conversion}){
 return <article className="rounded-xl border border-slate-200 p-3 text-sm">
  <div className="flex flex-wrap items-center justify-between gap-2"><strong>{item.title}</strong><span className={"rounded-full px-2 py-1 text-xs font-semibold "+(item.status==="sold"?"bg-emerald-100 text-emerald-800":"bg-slate-100 text-slate-700")}>{states[item.status]||item.status}</span></div>
  <p className="mt-1 text-slate-500">{item.branch_name} · {new Date(item.sale_date||item.created_at).toLocaleString("es-MX")}</p>
  {item.sale_id?<div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span>Venta #{item.sale_number??"—"} · {payments[item.payment_method||""]||item.payment_method}</span><strong>{money(item.sale_total??0)}</strong></div>:<p className="mt-2 text-xs text-slate-500">Estimación CRM: {money(item.crm_total)}{item.payment_status?" · Estado del pago: "+item.payment_status:""}{item.status==="draft"&&!item.own?" · Asignada a otro vendedor":""}</p>}
 </article>;
}
function HistoryPages({history}:{history:ReturnType<typeof useHistory>}){
 return <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={history.loading} onClick={()=>void history.refresh()}>Actualizar</button>{(history.page>0||history.more)&&<><button type="button" className={button} disabled={history.loading||history.page===0} onClick={()=>history.setPage(p=>p-1)}>Anterior</button><button type="button" className={button} disabled={history.loading||!history.more} onClick={()=>history.setPage(p=>p+1)}>Siguiente</button></>}</div>;
}
export function ContactPosHistory({contactId}:{contactId:string}){
 const history=useHistory(undefined,contactId);
 return <section className="space-y-3"><h4 className="font-semibold">Ventas POS vinculadas</h4>{history.error?<p role="alert" className="text-sm text-red-700">{history.error}</p>:history.loading?<p className="text-sm text-slate-500">Cargando historial de ventas…</p>:history.items.length?history.items.map(item=><ConversionRow key={item.id} item={item}/>):<p className="text-sm text-slate-500">Todavía no hay conversiones a POS para este contacto.</p>}<HistoryPages history={history}/></section>;
}
function ProductMatch({line,branchId,value,onChoose,disabled}:{line:CatalogLine;branchId:string;value:Product|undefined;onChoose:(p:Product)=>void;disabled:boolean}){
 const [term,setTerm]=useState(""),[page,setPage]=useState(0),[results,setResults]=useState<Product[]>([]),[more,setMore]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState("");
 useEffect(()=>{
  if(!term.trim())return;
  const abort=new AbortController();
  const timer=window.setTimeout(async()=>{setLoading(true);setError("");try{const result=await loadCatalogPage(branchId,term.trim(),page,abort.signal);if(!abort.signal.aborted){setResults(result.products);setMore(result.hasMore);}}catch(e){if(!abort.signal.aborted)setError(msg(e));}finally{if(!abort.signal.aborted)setLoading(false);}},200);
  return()=>{window.clearTimeout(timer);abort.abort();};
 },[branchId,term,page]);
 return <div className="space-y-2 rounded-xl border border-slate-200 p-3">
  <p className="text-sm font-semibold">{line.nombre} · {line.cantidad} × {money(line.precio)}</p>
  {value&&<p className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900">POS: {value.name} · {money(value.sale_price)} · Existencia {value.stock}</p>}
  <label className="block text-xs font-semibold">Buscar producto equivalente en POS<input disabled={disabled} className="mt-1 w-full rounded-xl border p-2 text-sm" value={term} onChange={e=>{setTerm(e.target.value);setPage(0);setResults([]);setMore(false);}} placeholder="Nombre o código de barras"/></label>
  {term.trim()&&<div className="max-h-48 overflow-y-auto divide-y">{loading?<p className="py-2 text-xs text-slate-500">Buscando…</p>:error?<p className="text-xs text-red-700">{error}</p>:results.length?results.map(p=><button type="button" disabled={disabled||p.stock<line.cantidad||(p.sale_unit==="piece"&&!Number.isInteger(line.cantidad))} onClick={()=>{onChoose(p);setTerm("");setResults([]);}} key={p.id} className="block w-full p-2 text-left text-xs hover:bg-emerald-50 disabled:opacity-40"><strong>{p.name}</strong> · {money(p.sale_price)} · {p.stock} {p.sale_unit==="kg"?"kg":"pzas"}</button>):<p className="text-xs text-slate-500">Sin coincidencias.</p>}</div>}
  {term.trim()&&(page>0||more)&&<div className="flex gap-2"><button type="button" className={button} disabled={disabled||loading||page===0} onClick={()=>setPage(p=>p-1)}>Anterior</button><button type="button" className={button} disabled={disabled||loading||!more} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>}
 </div>;
}
export default function OpportunityPosConversion({opportunityId,stage,lines,estimate,blocked,readOnly}:{opportunityId:string;stage:string;lines:CatalogLine[];estimate:number;blocked:boolean;readOnly:boolean}){
 const {sucursalActiva,perfil}=useAuth();
 const history=useHistory(opportunityId);
 const [open,setOpen]=useState(false),[matches,setMatches]=useState<Record<string,Product>>({}),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const pending=useRef(false);
 const branchId=sucursalActiva?.id;
 const allowed=!!perfil&&["admin","manager","cashier"].includes(perfil.role);
 const latest=history.page===0?history.items[0]:undefined;
 const canPrepare=stage==="ganado"&&lines.length>0&&allowed&&!readOnly&&!blocked&&!!branchId&&!history.loading&&!history.error&&history.page===0&&(!latest||latest.status==="discarded");
 const complete=lines.every(l=>!!matches[l.id])&&new Set(lines.map(l=>matches[l.id]?.id)).size===lines.length;
 const estimatedPos=lines.reduce((sum,l)=>sum+(matches[l.id]?.sale_price??0)*l.cantidad,0);
 useEffect(()=>{setMatches({});setOpen(false);},[branchId,opportunityId]);
 async function prepare(){
  if(!canPrepare||!complete||!branchId||pending.current)return;
  if(!window.confirm("Se creará un borrador en POS sin cobrar ni descontar inventario. Revisa los precios, descuentos y promociones antes de finalizar. ¿Continuar?"))return;
  pending.current=true;setBusy(true);setError("");setNotice("");
  try{
   const r=await supabase.rpc("crm_pos_prepare",{p_opportunity:opportunityId,p_branch:branchId,p_mapping:Object.fromEntries(lines.map(l=>[l.id,matches[l.id].id]))});
   if(r.error)throw r.error;const item=r.data as Conversion;
   setOpen(false);setNotice(item.status==="draft"?"Borrador vinculado. Abre Ventas; si ya había un carrito, búscalo entre las ventas en espera.":"Ya existe una operación vinculada. Consulta su estado antes de cobrar.");
   await history.refresh();
  }catch(e){setError(msg(e));}finally{pending.current=false;setBusy(false);}
 }
 return <section className="mt-6 space-y-3 rounded-2xl border border-slate-200 p-4">
  <h3 className="text-lg font-bold">Convertir a venta POS</h3>
  <p className="text-xs text-slate-500">La venta se registra únicamente al finalizar el cobro en POS. El inventario, caja, promociones y medios de pago utilizan el flujo habitual.</p>
  {stage!=="ganado"&&<p className="text-sm text-slate-500">Guarda la oportunidad como ganada para convertirla.</p>}
  {stage==="ganado"&&!lines.length&&<p className="text-sm text-amber-700">Agrega y guarda las partidas de la oportunidad.</p>}
  {stage==="ganado"&&!branchId&&<p className="text-sm text-amber-700">Selecciona una sucursal para crear el borrador.</p>}
  {branchId&&<p className="text-xs text-slate-500">Sucursal activa: {sucursalActiva?.name}</p>}
  {history.error&&<p role="alert" className="text-sm text-red-700">{history.error}</p>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
  {canPrepare&&<button type="button" disabled={busy} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" onClick={()=>setOpen(v=>!v)}>{open?"Cerrar equivalencias":"Preparar venta en POS"}</button>}
  {open&&canPrepare&&branchId&&<div className="space-y-3">
   <p className="text-sm text-slate-600">Vincula cada partida con un producto existente. No se crean productos ni se cambian precios automáticamente. Si una partida no tiene equivalente en POS, no se puede convertir todavía.</p>
   {lines.map(l=><ProductMatch key={l.id} line={l} branchId={branchId} value={matches[l.id]} onChoose={p=>setMatches(old=>({...old,[l.id]:p}))} disabled={busy}/>)}
   <div className="rounded-xl bg-slate-50 p-3 text-sm"><p>Valor estimado CRM: <strong>{money(estimate)}</strong></p><p>Importe POS antes de promociones: <strong>{money(estimatedPos)}</strong></p><p className="mt-1 text-xs text-slate-600">El precio definitivo se confirma en POS. Si existe una cotización aceptada, verifica que el importe coincida antes de cobrar.</p></div>
   {!complete&&<p className="text-xs text-amber-700">Selecciona un producto distinto para cada partida.</p>}
   <button type="button" disabled={busy||!complete} onClick={()=>void prepare()} className="w-full rounded-xl bg-emerald-700 p-3 text-sm font-semibold text-white disabled:opacity-50">{busy?"Preparando…":"Crear borrador vinculado"}</button>
  </div>}
  {history.loading?<p className="text-sm text-slate-500">Consultando conversiones…</p>:history.items.map(item=><ConversionRow key={item.id} item={item}/>)}
  {latest&&latest.own&&latest.branch_id===branchId&&["draft","processing","payment_pending"].includes(latest.status)&&<Link href="/ventas" className="inline-block rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Abrir POS y continuar</Link>}
  {latest&&latest.status==="draft"&&latest.branch_id!==branchId&&<p className="text-xs text-amber-700">Selecciona la sucursal {latest.branch_name} para continuar.</p>}
  <HistoryPages history={history}/>
 </section>;
}
