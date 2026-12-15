"use client";
import {useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabase";
type Row={operation_id:string;cashier:string|null;amount:number;method:string;created_at:string;incident_status:"open"|"review"|"resolved";revision:number;responsible_id:string|null;responsible:string|null;cash_session_id:string|null;cash_status:string|null;closed_at:string|null;journal_status:string;message:string|null;is_point:boolean;point_outcome:string|null;review_reason:string|null;order_id:string|null;payment_id:string|null;sale_number:string|null;resolution:string|null;resolved_at:string|null;allowed_resolutions:string[]};
type Event={revision:number;actor_name:string|null;actor:string;responsible_id:string;action:string;reason:string;evidence:string;created_at:string};
type Data={rows:Row[];total:number;amount:number;responsibles:{id:string;name:string}[]};
const money=(n:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
const date=(s:string|null)=>s?new Date(s).toLocaleString("es-MX",{timeZone:"America/Mexico_City"}):"—";
const age=(s:string)=>{const hours=Math.max(0,Math.floor((Date.now()-new Date(s).getTime())/3600000));return hours>=24?Math.floor(hours/24)+" d "+hours%24+" h":hours+" h";};
const labels:Record<string,string>={assign:"Asignar responsable",note:"Añadir seguimiento",unpaid:"Pago no recibido (verificado)",refunded:"Devolución externa ya realizada y documentada",recorded:"Venta ya registrada (verificada)",provider_resolved:"Resultado del proveedor ya conciliado"};
const methods:Record<string,string>={cash:"Efectivo",card:"Tarjeta",transfer:"Transferencia",mixed:"Mixto"};
const input="block w-full rounded-lg border border-slate-300 bg-white p-2";
function Case({row,branch,people,onSaved}:{row:Row;branch:string;people:Data["responsibles"];onSaved:()=>void}){
 const [expanded,setExpanded]=useState(false),[action,setAction]=useState("assign"),[owner,setOwner]=useState(row.responsible_id??""),[reason,setReason]=useState(""),[evidence,setEvidence]=useState(""),[checked,setChecked]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false),[events,setEvents]=useState<Event[]|null>(null),[offset,setOffset]=useState(0),[eventError,setEventError]=useState("");
 const sending=useRef(false);
 const closed=row.incident_status==="resolved";
 const actions=["assign","note",...row.allowed_resolutions];
 useEffect(()=>{if(!expanded)return;let active=true;setEvents(null);setEventError("");void (async()=>{try{const {data,error}=await supabase.rpc("get_financial_incident_events",{p_branch:branch,p_operation:row.operation_id,p_offset:offset});if(error||!Array.isArray(data))throw error??new Error("Respuesta inválida");if(active)setEvents(data);}catch{if(active)setEventError("No se pudo consultar la bitácora.");}})();return()=>{active=false;};},[expanded,branch,row.operation_id,row.revision,offset]);
 const valid=!closed&&actions.includes(action)&&reason.trim().length>=10&&evidence.trim().length>=10&&(action!=="assign"||!!owner)&&checked;
 async function save(){if(!valid||sending.current)return;sending.current=true;setBusy(true);setError("");try{const {data,error}=await supabase.rpc("update_financial_incident",{p_branch:branch,p_operation:row.operation_id,p_revision:row.revision,p_action:action,p_responsible:action==="assign"?owner:null,p_reason:reason.trim(),p_evidence:evidence.trim()});if(error||!Number.isInteger(data?.revision))throw error??new Error("Respuesta inválida");setChecked(false);onSaved();}catch(e){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo guardar. Actualiza antes de reintentar.");}finally{sending.current=false;setBusy(false);}}
 return <article className={"rounded-xl border p-4 space-y-2 "+(closed?"border-slate-200":"border-amber-300 bg-amber-50/40")}>
 <div className="flex flex-wrap items-start justify-between gap-2"><div><strong>{row.is_point?"Mercado Pago Point":methods[row.method]??row.method} · {money(Number(row.amount))}</strong><p className="text-sm">{closed?"Resuelta":row.incident_status==="review"?"En revisión":"Sin asignar"} · {age(row.created_at)} desde la operación</p></div><span className="text-sm font-semibold">{row.cash_status==="closed"?"Caja cerrada":row.cash_status==="open"?"Caja abierta":"Turno no identificado"}</span></div>
 <p className="text-sm">Cajero: {row.cashier??"No disponible"} · Responsable: {row.responsible??"Sin asignar"}</p>
 <p className="text-sm">Operación: {date(row.created_at)} · Cierre original: {date(row.closed_at)}</p>
 <p className="break-all text-xs">UUID: {row.operation_id} · Caja: {row.cash_session_id??"No identificada"}</p>
 {row.sale_number&&<p>Venta: {row.sale_number}</p>}{row.message&&<p className="text-sm">{row.message}</p>}
 {row.is_point&&<p className="break-all text-sm">Proveedor: {row.point_outcome??"Sin confirmar"} · {row.review_reason??"Sin motivo adicional"} · Orden: {row.order_id??"Sin referencia"} · Pago: {row.payment_id??"Sin referencia"}</p>}
 {closed&&<p className="text-sm font-semibold">Resolución: {labels[row.resolution??""]??row.resolution} · {date(row.resolved_at)}</p>}
 {!closed&&row.allowed_resolutions.length===0&&<p className="text-sm text-amber-900">Solo seguimiento y asignación por ahora. Resuelve primero la operación en su flujo original de recuperación o del proveedor. No se generará otro cargo.</p>}
 <button type="button" onClick={()=>setExpanded(v=>!v)} className="rounded-lg border px-3 py-2 text-sm font-semibold">{expanded?"Ocultar detalle":"Gestionar incidencia y bitácora"}</button>
 {expanded&&<div className="space-y-3 border-t pt-3">
 {!closed&&<fieldset disabled={busy} className="space-y-3">
 <label className="block text-sm">Acción permitida<select value={action} onChange={e=>{setAction(e.target.value);setChecked(false);}} className={input}>{actions.map(a=><option key={a} value={a}>{labels[a]}</option>)}</select></label>
 {action==="assign"&&<label className="block text-sm">Responsable<select value={owner} onChange={e=>{setOwner(e.target.value);setChecked(false);}} className={input}><option value="">Seleccionar administrador o gerente</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
 <label className="block text-sm">Motivo<textarea className={input} maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setChecked(false);}}/></label>
 <label className="block text-sm">Evidencia (folio, comprobante o descripción; sin datos sensibles)<textarea className={input} maxLength={1000} value={evidence} onChange={e=>{setEvidence(e.target.value);setChecked(false);}}/></label>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>Confirmo que revisé la evidencia y que esta acción no realiza un cobro, devolución de dinero ni ajuste de caja.</label>
 {error&&<p role="alert" className="text-red-700">{error}</p>}
 <button type="button" disabled={!valid||busy} onClick={()=>void save()} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy?"Guardando…":action==="assign"||action==="note"?"Guardar seguimiento":"Cerrar incidencia"}</button>
 </fieldset>}
 <h3 className="font-semibold">Bitácora de auditoría</h3>
 {eventError&&<p role="alert">{eventError}</p>}{!events&&!eventError&&<p>Consultando bitácora…</p>}{events?.length===0&&<p className="text-sm">Sin acciones registradas.</p>}
 {events?.slice(0,50).map(e=><div key={e.revision} className="rounded border p-2 text-sm"><p className="font-semibold">{labels[e.action]??e.action} · {e.actor_name??e.actor} · {date(e.created_at)}</p><p className="break-words">{e.reason}</p><p className="break-words">Evidencia: {e.evidence}</p><p className="break-all text-xs">Responsable: {people.find(p=>p.id===e.responsible_id)?.name??e.responsible_id} · Revisión {e.revision}</p></div>)}
 {events&&<nav className="flex justify-between"><button disabled={!offset} onClick={()=>setOffset(n=>Math.max(0,n-50))}>Anterior</button><button disabled={events.length<=50} onClick={()=>setOffset(n=>n+50)}>Siguiente</button></nav>}
 </div>}
 </article>;
}
export default function FinancialIncidentsPanel({branchId}:{branchId:string}){
 const [filter,setFilter]=useState("open"),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0),[data,setData]=useState<Data|null>(null),[error,setError]=useState("");
 useEffect(()=>{let active=true;setData(null);setError("");void (async()=>{try{const {data,error}=await supabase.rpc("list_financial_incidents",{p_branch:branchId,p_status:filter,p_offset:offset});if(error||!Array.isArray(data?.rows)||!Array.isArray(data?.responsibles)||!Number.isFinite(Number(data.total))||!Number.isFinite(Number(data.amount)))throw error??new Error("Respuesta inválida");if(active){if(offset>0&&offset>=Number(data.total)){setOffset(Math.max(0,Math.floor((Number(data.total)-1)/25)*25));return;}setData(data);}}catch(e){if(active)setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron cargar las incidencias.");}})();return()=>{active=false;};},[branchId,filter,offset,revision]);
 const refresh=()=>setRevision(n=>n+1);
 return <section aria-label="Centro de incidencias financieras" className="space-y-4"><h2 className="text-xl font-bold">Centro de incidencias financieras</h2><p className="text-sm text-slate-600">Operaciones ambiguas de turnos cerrados y órdenes Point que requieren revisión. El importe es el valor de la operación, no un saldo bancario confirmado. No modifica arqueos históricos ni ejecuta pagos.</p>
 <div className="grid grid-cols-2 gap-3"><div className="rounded-xl border bg-white p-4"><p>Incidencias en filtro</p><strong className="text-2xl">{data?.total??"—"}</strong></div><div className="rounded-xl border bg-white p-4"><p>Importe de operaciones</p><strong className="text-2xl">{data?money(Number(data.amount)):"—"}</strong></div></div>
 <div className="flex flex-wrap justify-between gap-2"><label>Estado <select className="rounded border p-2" value={filter} onChange={e=>{setFilter(e.target.value);setOffset(0);}}><option value="open">Abiertas</option><option value="resolved">Resueltas</option><option value="all">Todas</option></select></label><button type="button" className="rounded-lg border px-3 py-2" onClick={refresh}>Actualizar incidencias</button></div>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{!data&&!error&&<p role="status">Consultando incidencias…</p>}{data?.rows.length===0&&<p>No hay incidencias en este estado.</p>}
 {data?.rows.map(row=><Case key={row.operation_id+":"+row.revision} row={row} branch={branchId} people={data.responsibles} onSaved={refresh}/>)}
 {data&&<nav aria-label="Paginación de incidencias" className="flex justify-between"><button disabled={!offset} onClick={()=>setOffset(n=>Math.max(0,n-25))}>Anterior</button><span>{offset+1}–{Math.min(offset+25,Number(data.total))} de {data.total}</span><button disabled={offset+25>=Number(data.total)} onClick={()=>setOffset(n=>n+25)}>Siguiente</button></nav>}
 </section>;
}
