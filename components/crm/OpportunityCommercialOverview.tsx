"use client";
import {formatFollowUp} from "@/lib/followUpDate";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
type Task={id:string;oportunidad_id:string;titulo:string;vence_at:string;fecha_sin_hora?:string|null;completada_at:string|null};
type Contact={id:string;nombre:string|null;apellido:string|null;empresa:string|null;direccion:string|null;notas:string|null;crm_contacto_medios:{tipo:"correo"|"telefono";valor:string}[]};
export function OpportunityContactCard({contact}:{contact:Contact|null}){
 const name=contact?[contact.nombre,contact.apellido].filter(Boolean).join(" ")||contact.empresa||"Sin nombre":"Contacto no disponible";
 const phone=contact?.crm_contacto_medios?.find(m=>m.tipo==="telefono")?.valor;
 const email=contact?.crm_contacto_medios?.find(m=>m.tipo==="correo")?.valor;
 return (
  <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><h3 className="text-base font-bold text-slate-900">Contacto vinculado</h3><p className="mt-3 font-semibold text-slate-900">{name}</p>{contact?.empresa&&<p className="mt-1 text-sm text-slate-600">{contact.empresa}</p>}
   <div className="mt-3 space-y-2 text-sm">{phone?<p className="break-all"><span className="text-slate-500">Teléfono: </span><a className="font-semibold text-emerald-700 hover:underline" href={"tel:"+phone}>{phone}</a></p>:<p className="text-slate-500">Sin teléfono registrado</p>}{email?<p className="break-all"><span className="text-slate-500">Correo: </span><a className="font-semibold text-emerald-700 hover:underline" href={"mailto:"+email}>{email}</a></p>:<p className="text-slate-500">Sin correo registrado</p>}{contact?.direccion&&<p className="text-slate-600">Dirección: {contact.direccion}</p>}</div>
  </section>
 );
}
export default function OpportunityCommercialOverview({opportunityId,revision,busy,onToggle}:{opportunityId:string;revision:number;busy:boolean;onToggle:(t:Task)=>void}){
 const [pending,setPending]=useState<Task[]>([]),[pendingCount,setPendingCount]=useState(0),[completedCount,setCompletedCount]=useState(0),[page,setPage]=useState(1),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let cancelled=false;setLoading(true);setError("");void (async()=>{try{const [p,c]=await Promise.all([supabase.from("crm_negocio_tareas").select("id,oportunidad_id,titulo,vence_at,fecha_sin_hora,completada_at",{count:"exact"}).eq("oportunidad_id",opportunityId).is("completada_at",null).order("vence_at").order("id").range((page-1)*5,page*5-1),supabase.from("crm_negocio_tareas").select("id",{count:"exact",head:true}).eq("oportunidad_id",opportunityId).not("completada_at","is",null)]);if(cancelled)return;if(p.error||c.error)throw Error("consulta");setPending(p.data||[]);setPendingCount(p.count||0);setCompletedCount(c.count||0);if(page>Math.max(1,Math.ceil((p.count||0)/5)))setPage(Math.max(1,Math.ceil((p.count||0)/5)));}catch{if(!cancelled){setError("No se pudieron cargar los seguimientos.");setPending([]);}}finally{if(!cancelled)setLoading(false);}})();return()=>{cancelled=true;};},[opportunityId,revision,page]);
 return <section className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-bold text-slate-900">Seguimientos</h3><span className="text-xs font-semibold text-slate-500">{pendingCount} pendiente{pendingCount===1?"":"s"} · {completedCount} completada{completedCount===1?"":"s"}</span></div>
   <div className="mt-3 max-h-48 divide-y divide-slate-200 overflow-y-auto">{!loading&&!error&&pending.map(t=>{const overdue=new Date(t.vence_at).getTime()<Date.now();return <label key={t.id} className="flex cursor-pointer items-start gap-2 py-2 text-sm"><input type="checkbox" checked={false} disabled={busy} onChange={()=>onToggle(t)} className="mt-1 accent-emerald-700"/><span className="min-w-0"><span className="block font-medium text-slate-900">{t.titulo}</span><span className={"block text-xs "+(overdue?"font-semibold text-amber-700":"text-slate-500")}>{formatFollowUp(t.vence_at,t.fecha_sin_hora)}{overdue?" · Vencida":""}</span></span></label>})}{loading&&<p className="py-3 text-xs">Cargando…</p>}{error&&<p role="alert" className="py-3 text-xs text-red-700">{error}</p>}{!loading&&!error&&!pendingCount&&<p className="py-1 text-sm text-slate-500">Sin seguimientos pendientes.</p>}</div>
   {pendingCount>5&&<div className="flex justify-between text-xs"><button type="button" disabled={loading||page<=1} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>{page}/{Math.ceil(pendingCount/5)}</span><button type="button" disabled={loading||page*5>=pendingCount} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>}

  </section>;
}
