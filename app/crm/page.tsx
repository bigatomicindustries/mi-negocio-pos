"use client";
import {useDisplayCache,SnapshotNotice} from "../components/DisplayCache";
import {PageLoading} from "../components/RouteLoading";
import {formatFollowUp,followUpDeadline} from "@/lib/followUpDate";
import {Suspense,useCallback,useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {useAuth} from "@/context/AuthContext";
import {supabase} from "@/lib/supabase";
import ProductCatalog, {OpportunityEstimate,type CatalogLine} from "@/components/crm/ProductCatalog";
import BusinessContacts,{type Contact} from "@/components/crm/BusinessContacts";
import CRMWorkspace,{type CRMSection} from "@/components/crm/CRMWorkspace";
import FollowUpForm from "@/components/crm/FollowUpForm";
import FollowUpAgenda from "@/components/crm/FollowUpAgenda";
import CrmModal from "@/components/crm/CrmModal";
import {useBusinessTrial} from "@/app/components/BusinessTrial";
import BusinessOpportunityActivities,{type RecordedActivityType} from "@/components/crm/BusinessOpportunityActivities";
import OpportunityCommercialOverview, {OpportunityContactCard} from "@/components/crm/OpportunityCommercialOverview";
import OpportunityQuotes from "@/components/crm/OpportunityQuotes";
import OpportunityPosConversion from "@/components/crm/OpportunityPosConversion";
import CRMOpportunityBoard,{CRM_STAGE_NAMES,type CRMStage} from "@/components/crm/CRMOpportunityBoard";
import {useSearchParams} from "next/navigation";
import Link from "next/link";

type Opportunity={fuente?:string|null;prioridad?:number|null;id:string;contacto_id:string;titulo:string;etapa:string;valor_estimado:number;partidas:CatalogLine[];nota_fija:string;updated_at:string;created_at:string;fecha_creacion?:string|null;fecha_venta?:string|null};
type Task={id:string;oportunidad_id:string;titulo:string;vence_at:string;fecha_sin_hora?:string|null;completada_at:string|null};
function opportunityCreationDate(row:Opportunity){
 if(row.fecha_creacion)return row.fecha_creacion;
 const date=new Date(row.created_at);
 if(Number.isNaN(date.getTime()))return "";
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 return ["year","month","day"].map(type=>parts.find(p=>p.type===type)?.value??"").join("-");
}
const stages=["nuevo","contactado","propuesta","negociacion","ganado","perdido"];
const opportunityTabs=[{id:"resumen",label:"Resumen"},{id:"productos",label:"Productos"},{id:"actividad",label:"Actividad"},{id:"cotizaciones",label:"Cotizaciones"},{id:"pos",label:"Venta POS"}] as const;
type OpportunityTab=typeof opportunityTabs[number]["id"];
const money=(v:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(v);
const input="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";
const opportunitySources=["Referido","WhatsApp","Google","TikTok","Facebook","Instagram","IA","Página web","LinkedIn","Evento","Visita al negocio","Llamada","Correo electrónico","Otro"];
function OpportunityQualification({source,priority,onSource,onPriority,disabled=false}:{source:string;priority:number;onSource:(value:string)=>void;onPriority:(value:number)=>void;disabled?:boolean}){
 const levels=["Muy baja","Baja","Media","Alta","Muy alta"];
 return <div className="grid items-start gap-4 sm:grid-cols-2">
  <label className="block min-w-0 text-sm font-semibold">Fuente<select className={input+" mt-2 min-h-11"} value={source} onChange={e=>onSource(e.target.value)} disabled={disabled}><option value="">Sin especificar</option>{opportunitySources.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
  <fieldset className="min-w-0 text-center">
   <legend className="mx-auto px-1 text-center text-sm font-semibold">Prioridad</legend>
   <div className="mt-2 flex min-h-11 items-center justify-center gap-1">{levels.map((level,i)=><button type="button" key={level} disabled={disabled} aria-label={(i+1)+" de 5: "+level} aria-pressed={priority===i+1} title={level} onClick={()=>onPriority(priority===i+1?0:i+1)} className={"inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50 "+(i<priority?"text-amber-500":"text-slate-400")}><svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill={i<priority?"currentColor":"none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="m12 2.8 2.8 5.7 6.3.9-4.55 4.44 1.07 6.28L12 17.15l-5.62 2.97 1.07-6.28L2.9 9.4l6.3-.9L12 2.8Z"/></svg></button>)}</div>
   <p className="mt-1 text-xs text-slate-500" aria-live="polite">{priority?levels[priority-1]:"Sin calificar"}</p>
  </fieldset>
 </div>;
}
function ContactPicker({businessId,value,onChange,disabled=false}:{businessId:string;value:string;onChange:(id:string,chosen?:Contact)=>void;disabled?:boolean}){
 const [query,setQuery]=useState(""),[open,setOpen]=useState(false),[page,setPage]=useState(1);
 const [rows,setRows]=useState<Contact[]>([]),[total,setTotal]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{
  if(!open)return;
  let current=true;
  const timer=setTimeout(async()=>{
   try{
    const result=await supabase.rpc("crm_buscar_contactos_negocio",{p_business_id:businessId,p_query:query.trim(),p_page:page});
    if(!current)return;
    if(result.error)throw result.error;
    setRows(result.data.rows);setTotal(Number(result.data.total));
   }catch{if(current)setError("No se pudieron buscar contactos. Intenta nuevamente.");}
   finally{if(current)setBusy(false);}
  },200);
  return ()=>{current=false;clearTimeout(timer);};
 },[open,businessId,query,page]);
 function search(text:string,nextPage=1){
  setBusy(true);setRows([]);setError("");setQuery(text);setPage(nextPage);setOpen(true);
 }
 function choose(c:Contact){
  onChange(c.id,c);setQuery([c.nombre,c.apellido].filter(Boolean).join(" ")||c.empresa||"Sin nombre");setOpen(false);
 }
 return <div className="space-y-1" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
  <label className="block text-sm font-semibold">Buscar contacto
   <input className={input+" mt-1"} disabled={disabled} autoComplete="off" value={query}
    placeholder="Nombre, empresa, correo o teléfono"
    onFocus={e=>{if(value)e.target.select();else if(!open)search(query);}}
    onChange={e=>{onChange("");search(e.target.value);}}
    onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(open&&rows.length===1)choose(rows[0]);}if(e.key==="Escape"&&open){e.stopPropagation();setOpen(false);}}}/>
  </label>
  {open&&<div className="rounded-xl border bg-white p-2">
   {busy?<p role="status" className="p-2 text-sm">Buscando…</p>:error?<p role="alert">{error}</p>:<>
    <ul aria-label="Resultados de contactos" className="max-h-48 overflow-y-auto">{rows.map(c=><li key={c.id}><button type="button" className="w-full rounded-lg px-3 py-2 text-left hover:bg-emerald-50 focus:bg-emerald-50" onClick={()=>choose(c)}>
     <strong className="block text-sm">{[c.nombre,c.apellido].filter(Boolean).join(" ")||c.empresa||"Sin nombre"}</strong>
     <span className="text-xs text-slate-600">{[c.empresa,...(c.crm_contacto_medios||[]).map(m=>m.valor)].filter(Boolean).join(" · ")}</span>
    </button></li>)}</ul>
    {!rows.length&&<p className="p-2 text-sm">Sin coincidencias.</p>}
    {total>25&&<div className="flex justify-between text-sm"><button type="button" disabled={page===1} onClick={()=>search(query,page-1)}>Anterior</button><span>{page} / {Math.ceil(total/25)}</span><button type="button" disabled={page*25>=total} onClick={()=>search(query,page+1)}>Siguiente</button></div>}
   </>}
  </div>}
 </div>;
}
function NegocioCRMContent(){
 const {negocio,user,perfil,cargando}=useAuth();
 const params=useSearchParams();
 const requested=params.get("seccion");
 const section:CRMSection=requested==="catalogo"||requested==="contactos"||requested==="oportunidades"||requested==="actividades"?requested:"resumen";
 const [profileContact,setProfileContact]=useState<Contact|null>(null);
 const [draftContact,setDraftContact]=useState<Contact|null>(null);
 const creatingOpportunity=useRef(false);
 const [dialog,setDialog]=useState<"followup"|"opportunity"|null>(null);
 const {endsAt,days}=useBusinessTrial();
 const readOnly=Boolean(endsAt && days===0);
 const filter=params.get("filtro");
 function openDialog(next:"followup"|"opportunity"){
  setProfileContact(null);setDraftContact(null);setError("");setNotice("");setDialog(next);
  setTitle("");setContact("");setSource("");setPriority(0);
  setTaskTitle("");setTaskDue("");setTaskOpp("");
 }
 const [allowed,setAllowed]=useState(false),[checking,setChecking]=useState(true),[loading,setLoading]=useState(false);
 const [boardPages,setBoardPages]=useState<Record<string,number>>({}),[boardCounts,setBoardCounts]=useState<Record<string,number>>({}),[boardRows,setBoardRows]=useState<Opportunity[]>([]);
 const [search,setSearch]=useState(""),[boardQuery,setBoardQuery]=useState("");
 const [boardAmounts,setBoardAmounts]=useState<Record<string,number>>({});
 const requestNumber=useRef(0);
 useEffect(()=>{
  const timer=setTimeout(()=>{if(boardQuery!==search.trim()){setBoardPages({});setBoardQuery(search.trim());}},200);
  return ()=>clearTimeout(timer);
 },[search,boardQuery]);
 const [agendaRevision,setAgendaRevision]=useState(0);
 const cache=useDisplayCache();
 const metricsCacheKey="crm-summary:"+negocio?.id;
 const [freshMetrics,setMetrics]=useState<{counts:Record<string,number>;amounts:Record<string,number>;agenda:{counts:Record<string,number>;rows:(Task&{oportunidad_titulo:string})[]}}|null>(null);
 const cachedMetrics=allowed&&!checking&&!freshMetrics&&agendaRevision===0?cache.get<NonNullable<typeof freshMetrics>>(metricsCacheKey):undefined;
 const metrics=freshMetrics??cachedMetrics;
 const [contactCount,setContactCount]=useState(0);
 const [contacts,setContacts]=useState<Contact[]>([]);
 const [error,setError]=useState(""),[saving,setSaving]=useState(false);
 const [notice,setNoticeState]=useState<{message:string}|null>(null);
 const setNotice=useCallback((message:string)=>setNoticeState(message?{message}:null),[]);
 useEffect(()=>{
  if(!notice)return;
  const timer=window.setTimeout(()=>setNoticeState(current=>current===notice?null:current),4000);
  return ()=>window.clearTimeout(timer);
 },[notice]);
 const [title,setTitle]=useState(""),[contact,setContact]=useState(""),[source,setSource]=useState(""),[priority,setPriority]=useState(0);
 const [taskTitle,setTaskTitle]=useState(""),[taskDue,setTaskDue]=useState(""),[taskOpp,setTaskOpp]=useState("");
 const deletingOpportunity=useRef(false);
 const savingOpportunity=useRef(false);
 const opportunityBackdrop=useRef<number|null>(null);
 const opportunityBackdropReleased=useRef(false);
 const [opportunityTab,setOpportunityTab]=useState<OpportunityTab>("resumen");
 const opportunityScroll=useRef<HTMLDivElement>(null);
 function selectOpportunityTab(tab:OpportunityTab){setOpportunityTab(tab);opportunityScroll.current?.scrollTo({top:0});}
 const [activityDraft,setActivityDraft]=useState(false),[activityPending,setActivityPending]=useState(false);
 const [editCreation,setEditCreation]=useState(""),[editSale,setEditSale]=useState("");
 const [editing,setEditing]=useState<Opportunity|null>(null),[editTitle,setEditTitle]=useState(""),[renaming,setRenaming]=useState(false),[editAmount,setEditAmount]=useState("0"),[editStage,setEditStage]=useState<CRMStage>("nuevo"),[editOriginal,setEditOriginal]=useState(""),[editError,setEditError]=useState("");
 const verifyAccess=useCallback(async()=>{
  if(!negocio?.id||!user?.id)return false;
  const r=await supabase.from("crm_acceso_negocios").select("habilitado").eq("business_id",negocio.id).eq("habilitado",true).maybeSingle();
  if(r.error)throw new Error("No se pudo verificar el acceso. Revisa tu conexión e inténtalo nuevamente.");
  if(!r.data?.habilitado){setAllowed(false);setError("Tu acceso al CRM ya no está habilitado. Consulta al administrador.");return false;}
  return true;
 },[negocio?.id,user?.id]);
 const [editLines,setEditLines]=useState<CatalogLine[]>([]);
 const [editSource,setEditSource]=useState(""),[editPriority,setEditPriority]=useState(0);
 const changedQualification=!!editing&&(editSource!==(editing.fuente??"")||editPriority!==(editing.prioridad??0));
 const changedLines=!!editing&&JSON.stringify(editLines)!==JSON.stringify(editing.partidas??[]);
 const [editNote,setEditNote]=useState("");
 const editSnapshot=(t:string,a:string,s:CRMStage)=>JSON.stringify([t.trim(),Number(a),s]);
 const changedDates=!!editing&&(editCreation!==opportunityCreationDate(editing)||editSale!==(editing.fecha_venta??""));
 const editDirty=!!editing&&(changedLines||changedDates||changedQualification||editAmount.trim()===""||editSnapshot(editTitle,editAmount,editStage)!==editOriginal||editNote!==(editing.nota_fija??""));
 const opportunityDirty=editDirty||activityDraft;
 function openOpportunity(id:string){const row=boardRows.find(o=>o.id===id);if(row){setProfileContact(null);showOpportunity(row);}}
 function showOpportunity(row:Opportunity){setOpportunityTab("resumen");opportunityBackdrop.current=null;opportunityBackdropReleased.current=false;setActivityDraft(false);setActivityPending(false);setEditCreation(opportunityCreationDate(row));setEditSale(row.fecha_venta??"");setEditing(row);setEditSource(row.fuente??"");setEditPriority(row.prioridad??0);setEditLines(row.partidas??[]);setEditNote(row.nota_fija??"");setEditTitle(row.titulo);setRenaming(false);setEditAmount(String(row.valor_estimado));setEditStage(row.etapa as CRMStage);setEditOriginal(editSnapshot(row.titulo,String(row.valor_estimado),row.etapa as CRMStage));setEditError("");}
 function closeOpportunity(){if(saving||activityPending||savingOpportunity.current||deletingOpportunity.current)return;if(opportunityDirty&&!window.confirm("¿Descartar cambios sin guardar?"))return;setEditing(null);setEditError("");}
 function closeOpportunityFromBackdrop(backdrop:HTMLElement){
  if(!editing||opportunityDirty||saving||activityPending||savingOpportunity.current||deletingOpportunity.current)return;
  if(Array.from(backdrop.querySelectorAll("input")).some(field=>field.validity.badInput))return;
  closeOpportunity();
 }
 async function deleteOpportunity(){
  if(!editing||saving||activityPending||savingOpportunity.current||deletingOpportunity.current||!allowed||readOnly||!user||!negocio)return;
  if(!window.confirm("¿Eliminar la oportunidad «"+editing.titulo+"»? Dejará de aparecer en el tablero y sus seguimientos saldrán de la agenda. Se conservarán el contacto y los registros históricos en la base de datos."+ (opportunityDirty?" Los cambios sin guardar se descartarán.":"")))return;
  const id=editing.id;
  deletingOpportunity.current=true;setSaving(true);setEditError("");setNotice("");
  try{
   if(!await verifyAccess())return;
   const now=new Date().toISOString();
   const r=await supabase.from("crm_negocio_oportunidades").update({archivado_at:now,updated_at:now}).eq("id",id).eq("business_id",negocio.id).is("archivado_at",null).eq("updated_at",editing.updated_at).select("id");
   if(r.error){setEditError("No se pudo eliminar la oportunidad: "+r.error.message);return;}
   if(!r.data?.length){setEditError("No se confirmó la eliminación. Verifica tus permisos o vuelve a abrir la oportunidad para consultar la versión actual.");return;}
   setBoardRows(rows=>rows.filter(row=>row.id!==id));setEditing(null);setEditError("");setNotice("Oportunidad eliminada.");setAgendaRevision(v=>v+1);await load();
  }catch{setEditError("No se pudo confirmar la eliminación. Recarga la página y verifica si la oportunidad todavía aparece antes de reintentar.");}
  finally{deletingOpportunity.current=false;setSaving(false);}
 }
 async function saveOpportunity(e:React.FormEvent){e.preventDefault();if(!editing||!editDirty||saving||activityPending||savingOpportunity.current||deletingOpportunity.current||readOnly||!allowed||!negocio)return;const value=Number(editAmount);if(!editTitle.trim()||editTitle.trim().length>240||!Number.isFinite(value)||value<0){setEditError("Revisa el nombre y el valor estimado.");return;}
  if(!editCreation||!/^\d{4}-\d{2}-\d{2}$/.test(editCreation)||(editSale&&!/^\d{4}-\d{2}-\d{2}$/.test(editSale))){setEditError("Revisa las fechas de creación y venta.");return;}
  savingOpportunity.current=true;setSaving(true);setEditError("");try{if(!await verifyAccess())return;const changedNote=editNote!==(editing.nota_fija??"");
  let request=supabase.from("crm_negocio_oportunidades").update({
    ...(editTitle.trim()!==editing.titulo?{titulo:editTitle.trim()}:{}),
    ...(value!==Number(editing.valor_estimado)?{valor_estimado:value}:{}),
    ...(editStage!==editing.etapa?{etapa:editStage}:{}),
    ...(changedQualification?{fuente:editSource||null,prioridad:editPriority||null}:{}),
    ...(changedLines?{partidas:editLines}:{}),...(changedNote?{nota_fija:editNote}:{}),
    ...(editCreation!==opportunityCreationDate(editing)?{fecha_creacion:editCreation}:{}),
    ...(editSale!==(editing.fecha_venta??"")?{fecha_venta:editSale||null}:{}),updated_at:new Date().toISOString()
  }).eq("id",editing.id).eq("business_id",negocio.id);
  if(changedQualification||changedDates||changedNote||changedLines||value!==Number(editing.valor_estimado))request=request.eq("updated_at",editing.updated_at);
  const r=await request.select("id,contacto_id,titulo,etapa,valor_estimado,partidas,nota_fija,updated_at,created_at,fecha_creacion,fecha_venta,fuente,prioridad");if(r.error)setEditError("No se pudo guardar: "+r.error.message);else if(!r.data?.length)setEditError("No se guardaron los cambios. Vuelve a abrir la oportunidad para consultar la versión actual.");else{
   {const saved=r.data[0] as Opportunity;setEditing(saved);setEditSource(saved.fuente??"");setEditPriority(saved.prioridad??0);setEditOriginal(editSnapshot(saved.titulo,String(saved.valor_estimado),saved.etapa as CRMStage));setEditTitle(saved.titulo);setEditAmount(String(saved.valor_estimado));setEditStage(saved.etapa as CRMStage);setEditLines(saved.partidas??[]);setEditNote(saved.nota_fija??"");setEditCreation(opportunityCreationDate(saved));setEditSale(saved.fecha_venta??"");setRenaming(false);}
   setNotice("Oportunidad actualizada.");await load();
  }}catch{setEditError("No se pudo completar la operación. Revisa tu conexión y verifica si se guardó antes de reintentar.");}finally{savingOpportunity.current=false;setSaving(false);}}

 const load=useCallback(async()=>{
  if(!negocio?.id)return;
  const request=++requestNumber.current;
  setLoading(true);setError("");
  try{
  const [count]=await Promise.all([
   supabase.from("crm_contactos").select("id",{count:"exact",head:true}).eq("ambito","negocio").eq("business_id",negocio.id).is("archivado_at",null)
  ]);
  if(request!==requestNumber.current)return;
  if(count.error){setError("No fue posible cargar el CRM: "+count.error.message);return;}
  const board=section==="oportunidades"?await supabase.rpc("crm_tablero_comercial",{p_business_id:negocio.id,p_busqueda:boardQuery,p_paginas:boardPages}):null;
  if(request!==requestNumber.current)return;
  if(board?.error){setError("No fue posible cargar el tablero comercial.");return;}
  const groups:{etapa:string;cantidad:number;importe:number;filas:Opportunity[]}[]=board?.data??[];
  const nextRows=groups.flatMap(group=>group.filas);
  if(board){
   const counts=Object.fromEntries(groups.map(g=>[g.etapa,Number(g.cantidad)]));
   setBoardCounts(counts);
   setBoardAmounts(Object.fromEntries(groups.map(g=>[g.etapa,Number(g.importe)])));
   const corrected=Object.fromEntries(stages.map(s=>[s,Math.min(boardPages[s]||1,Math.max(1,Math.ceil((counts[s]||0)/25)))]));
   if(stages.some(s=>corrected[s]!== (boardPages[s]||1)))setBoardPages(corrected);
  }
  const ids=[...new Set(nextRows.map(row=>row.contacto_id))];
  const batches=await Promise.all(Array.from({length:Math.ceil(ids.length/100)},(_,i)=>supabase.from("crm_contactos").select("id,nombre,apellido,empresa,direccion,notas,updated_at,crm_contacto_medios(tipo,valor)").eq("business_id",negocio.id).eq("ambito","negocio").is("archivado_at",null).in("id",ids.slice(i*100,(i+1)*100))));
  if(request!==requestNumber.current)return;
  const failed=batches.find(r=>r.error);
  if(failed){setError("No fue posible cargar los contactos vinculados.");return;}
  setAgendaRevision(v=>v+1);setBoardRows(nextRows);setContactCount(count.count||0);setContacts(batches.flatMap(r=>r.data||[]));
  }catch{if(request===requestNumber.current)setError("No fue posible cargar el CRM. Revisa tu conexión.");}finally{if(request===requestNumber.current)setLoading(false);}
 },[negocio?.id,section,boardPages,boardQuery]);
 useEffect(()=>{
  let cancelled=false;
  async function check(){
   if(cargando)return;
   setChecking(true);setAllowed(false);
   if(!user||!negocio||!perfil){setChecking(false);return;}
   try{
   const r=await supabase.from("crm_acceso_negocios").select("habilitado").eq("business_id",negocio.id).eq("habilitado",true).maybeSingle();
   if(cancelled)return;
   if(r.error){setError("No se pudo validar el acceso al CRM.");setChecking(false);return;}
   setAllowed(r.data?.habilitado===true);setChecking(false);
   }catch{if(!cancelled){setError("No se pudo validar el acceso. Revisa tu conexión y recarga la página.");setChecking(false);}}
  }
  void check();return()=>{cancelled=true;};
 },[cargando,user?.id,negocio?.id,perfil?.role]);
 useEffect(()=>{if(allowed)void load();else{setBoardRows([]);setBoardCounts({});setContactCount(0);setContacts([]);}},[allowed,load]);
 async function addOpportunity(e:React.FormEvent){
  e.preventDefault();if(!negocio||!user||saving||creatingOpportunity.current||!allowed||readOnly)return;
  if(!title.trim()||title.trim().length>240||!contact||(source&&!opportunitySources.includes(source))||!Number.isInteger(priority)||priority<0||priority>5){setError("Revisa el título, contacto, fuente y prioridad.");return;}
  creatingOpportunity.current=true;setSaving(true);setError("");setNotice("");
  try{if(!await verifyAccess())return;const r=await supabase.from("crm_negocio_oportunidades").insert({business_id:negocio.id,contacto_id:contact,titulo:title.trim(),fuente:source||null,prioridad:priority||null,created_by:user.id}).select("id,contacto_id,titulo,etapa,valor_estimado,partidas,nota_fija,updated_at,created_at,fecha_creacion,fecha_venta,fuente,prioridad").single();
  if(r.error)setError("No se pudo crear la oportunidad: "+r.error.message);
  else if(!r.data?.id)setError("No se confirmó la creación. Revisa tus permisos.");
  else{
   const row=r.data as Opportunity;
   const linkedContact=profileContact?.id===row.contacto_id?profileContact:draftContact?.id===row.contacto_id?draftContact:null;
   setProfileContact(linkedContact);setDraftContact(null);setTitle("");setContact("");setSource("");setPriority(0);setDialog(null);
   showOpportunity(row);setNotice("Oportunidad creada.");await load();
  }
  }catch{setError("No se pudo completar la operación. Revisa tu conexión y verifica si se guardó antes de reintentar.");}finally{creatingOpportunity.current=false;setSaving(false);}
 }
 async function changeStage(id:string,etapa:CRMStage){
  if(!allowed||readOnly||saving||!stages.includes(etapa))return;setSaving(true);setError("");
  try{if(!await verifyAccess())return;const r=await supabase.from("crm_negocio_oportunidades").update({etapa,updated_at:new Date().toISOString()}).eq("id",id).eq("business_id",negocio!.id).select("id");
  if(r.error)setError("No se pudo actualizar la etapa: "+r.error.message);else if(!r.data?.length)setError("No se actualizó la etapa. Verifica tus permisos o si la oportunidad existe.");else await load();
  }catch{setError("No se pudo completar la operación. Revisa tu conexión y verifica si se guardó antes de reintentar.");}finally{setSaving(false);}
 }
 async function addTask(e:React.FormEvent){
  e.preventDefault();if(!allowed||saving||!user||!taskOpp)return;
  const d=followUpDeadline(taskDue);if(!taskTitle.trim()||taskTitle.trim().length>240||!taskDue||Number.isNaN(d.getTime())){setError("Indica tarea y fecha válidas.");return;}
  setSaving(true);setError("");setNotice("");
  try{if(!await verifyAccess())return;const r=await supabase.from("crm_negocio_tareas").insert({oportunidad_id:taskOpp,titulo:taskTitle.trim(),vence_at:d.toISOString(),fecha_sin_hora:taskDue.length===10?taskDue:null,created_by:user.id}).select("id");
  if(r.error)setError("No se pudo crear la tarea: "+r.error.message);
  else if(!r.data?.length)setError("No se confirmó la creación de la tarea. Revisa tus permisos.");else{setTaskTitle("");setTaskDue("");setTaskOpp("");setDialog(null);setNotice("Seguimiento programado.");await load();}
  }catch{setError("No se pudo completar la operación. Revisa tu conexión y verifica si se guardó antes de reintentar.");}finally{setSaving(false);}
 }
 async function registerOpportunityActivity(opportunityId:string,type:RecordedActivityType,description:string):Promise<string|null>{
  if(!allowed||readOnly||saving||!user||!negocio||!opportunityId)return "No tienes permiso para registrar esta actividad.";
  const value=description.trim();
  if(!value||value.length>2000||!["nota","llamada","mensaje","reunion"].includes(type))return "Revisa los datos de la actividad.";
  setSaving(true);
  try{
   if(!await verifyAccess())return "Tu acceso al CRM ya no está habilitado.";
   const r=await supabase.from("crm_negocio_actividades").insert({business_id:negocio.id,oportunidad_id:opportunityId,tipo:type,descripcion:value,created_by:user.id}).select("id");
   if(r.error)return "No se pudo registrar la actividad: "+r.error.message;
   if(!r.data?.length)return "No se confirmó la actividad. Revisa tus permisos.";
   return null;
  }catch{return "No se pudo confirmar el registro. Verifica el historial antes de reintentar.";}
  finally{setSaving(false);}
 }
 async function createOpportunityTask(opportunityId:string,taskName:string,dueLocal:string):Promise<string|null>{
  if(!allowed||readOnly||saving||!user||!negocio||!opportunityId)return "No tienes permiso para crear este seguimiento.";
  const due=followUpDeadline(dueLocal);
  if(!taskName.trim()||taskName.trim().length>240||!dueLocal||Number.isNaN(due.getTime()))return "Indica una tarea y una fecha válidas.";
  setSaving(true);
  try{
   if(!await verifyAccess())return "Tu acceso al CRM ya no está habilitado.";
   const result=await supabase.from("crm_negocio_tareas").insert({oportunidad_id:opportunityId,titulo:taskName.trim(),vence_at:due.toISOString(),fecha_sin_hora:dueLocal.length===10?dueLocal:null,created_by:user.id}).select("id");
   if(result.error)return "No se pudo crear el seguimiento: "+result.error.message;
   if(!result.data?.length)return "No se confirmó la creación del seguimiento. Revisa tus permisos.";
   await load();
   return null;
  }catch{return "No se pudo guardar el seguimiento. Inténtalo de nuevo.";}
  finally{setSaving(false);}
 }
 async function toggleTask(t:Task){
  if(!allowed||saving)return;setSaving(true);setError("");
  try{if(!await verifyAccess())return;const r=await supabase.from("crm_negocio_tareas").update({completada_at:t.completada_at?null:new Date().toISOString()}).eq("id",t.id).select("id");
  if(r.error)setError("No se pudo actualizar la tarea: "+r.error.message);else if(!r.data?.length)setError("No se actualizó la tarea. Verifica tus permisos o si todavía existe.");else await load();
  }catch{setError("No se pudo completar la operación. Revisa tu conexión y verifica si se guardó antes de reintentar.");}finally{setSaving(false);}
 }
 useEffect(()=>{if(!allowed||!negocio?.id){setMetrics(null);return;}let cancelled=false;async function refreshAlerts(){try{const r=await supabase.rpc("crm_indicadores_negocio",{p_business_id:negocio!.id});if(!cancelled){if(r.error){cache.delete(metricsCacheKey);setMetrics(null);return;}cache.set(metricsCacheKey,r.data);setMetrics(r.data);}}catch{if(!cancelled){cache.delete(metricsCacheKey);setMetrics(null);}}}void refreshAlerts();const timer=setInterval(refreshAlerts,60000);return()=>{cancelled=true;clearInterval(timer);};},[allowed,negocio?.id,agendaRevision,cache,metricsCacheKey]);
 if(cargando||checking)return <PageLoading path="/crm"/>;
 if(!allowed)return <main className="mx-auto max-w-3xl p-8"><h1 className="text-2xl font-bold">CRM no disponible</h1><p className="mt-3 text-slate-600">Tu cuenta no tiene acceso al CRM de este negocio. Consulta al administrador.</p>{error&&<p role="alert" className="mt-3 text-red-700">{error}</p>}</main>;
 const contactName=(id:string)=>{const c=contacts.find(x=>x.id===id);return c?[[c.nombre,c.apellido].filter(Boolean).join(" "),c.empresa].filter(Boolean).join(" · "):"Contacto no disponible";};
 const totalOpps=Object.values(metrics?.counts||{}).reduce((a,b)=>a+Number(b),0);
 const openStages=stages.filter(s=>s!=="ganado"&&s!=="perdido");
 const totalAmount=openStages.reduce((sum,stage)=>sum+Number(metrics?.amounts[stage]||0),0);
 const subtitles:Record<CRMSection,string>={resumen:"Consulta el estado de tus ventas y los próximos seguimientos.",oportunidades:"Organiza y da seguimiento a tus negociaciones.",contactos:"Administra las relaciones con tus clientes.",actividades:"Organiza tus tareas y seguimientos comerciales.",catalogo:"Administra tus productos y servicios."};
 return <CRMWorkspace basePath="/crm" section={section} subtitle={subtitles[section]}>
  {error&&!dialog&&<p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
  {notice&&createPortal(
   <div className="pointer-events-none fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[120] flex justify-end sm:inset-x-auto sm:right-6 sm:bottom-6">
    <div className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-slate-900 shadow-lg sm:w-auto">
     <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6"/></svg></span>
     <p role="status" className="min-w-0 flex-1 break-words text-sm font-medium">{notice.message}</p>
     <button type="button" aria-label="Cerrar notificación" onClick={()=>setNotice("")} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-700"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    </div>
   </div>,document.body)}
  {cachedMetrics&&section==="resumen"&&<SnapshotNotice/>}
  {(section==="resumen"||section==="actividades")&&<div className="space-y-5">
   {section==="resumen"&&<>{!readOnly&&<button type="button" onClick={()=>openDialog("opportunity")} className="crm-mobile-create rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white md:hidden">+ Nueva oportunidad</button>}<div className="crm-summary-metrics pos-mobile-metrics grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[
    {label:"Valor del pipeline",value:metrics?money(totalAmount):"—",detail:metrics?openStages.reduce((sum,stage)=>sum+Number(metrics.counts[stage]||0),0)+" abiertas":"Sin datos actualizados",href:"oportunidades"},
    {label:"Oportunidades ganadas",value:metrics?money(Number(metrics.amounts.ganado||0)):"—",detail:metrics?(metrics.counts.ganado||0)+" oportunidades ganadas":"Sin datos actualizados",href:"oportunidades"},
    {label:"Tareas pendientes",value:metrics?.agenda.counts.pendientes??"—",detail:"Seguimientos por realizar",href:"actividades&filtro=pendientes#agenda"},
    {label:"Tareas vencidas",value:metrics?.agenda.counts.vencidas??"—",detail:"Requieren atención",href:"actividades&filtro=vencidas#agenda"}
   ].map(item=><Link key={item.label} href={"/crm?seccion="+item.href} data-crm-metric={item.label==="Valor del pipeline"?"pipeline":undefined} className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-emerald-400 hover:bg-emerald-50/30"><p className="text-sm text-slate-500">{item.label}</p><p className={"mt-2 break-words text-2xl font-semibold tracking-tight "+(item.label==="Tareas vencidas"&&Number(item.value)>0?"text-red-700":"text-slate-900")}>{item.value}</p><p className="mt-2 text-xs text-slate-500">{item.detail}</p></Link>)}</div>
   <div className="grid gap-6 lg:grid-cols-2">
    <section className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between gap-3"><h3 className="text-lg font-bold">Estado de oportunidades</h3><Link href="/crm?seccion=oportunidades" className="text-sm font-semibold text-emerald-700 hover:underline">Ver pipeline</Link></div><div className="mt-4 space-y-4">{stages.map(stage=>{const count=Number(metrics?.counts[stage]||0);return <div key={stage} data-crm-stage={stage}><div className="mb-1 flex justify-between text-sm"><span className="flex items-center gap-2 text-slate-600"><span className="crm-stage-dot" aria-hidden="true"/>{CRM_STAGE_NAMES[stage as CRMStage]}</span><span className="font-semibold">{count}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="crm-stage-bar h-full rounded-full" style={{width:(totalOpps?count/totalOpps*100:0)+"%"}}/></div></div>;})}</div></section>
    <section className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between gap-3 flex-wrap"><h3 className="text-lg font-bold">Próximos seguimientos</h3><button type="button" disabled={readOnly} onClick={()=>openDialog("followup")} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Programar seguimiento</button></div><div className="mt-4 divide-y divide-slate-100">{(metrics?.agenda.rows||[]).slice(0,5).map(t=><div key={t.id} className="py-3"><p className="font-semibold text-slate-900">{t.titulo}</p><p className="mt-1 text-sm text-slate-500">{t.oportunidad_titulo}</p><p className={"mt-1 text-xs "+(new Date(t.vence_at).getTime()<Date.now()?"font-semibold text-amber-700":"text-slate-500")}>{formatFollowUp(t.vence_at,t.fecha_sin_hora)}{new Date(t.vence_at).getTime()<Date.now()?" · Vencida":""}</p></div>)}{metrics&&!metrics.agenda.counts.pendientes&&<div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center"><p className="font-semibold">Estás al día</p><p className="mt-1 text-sm text-slate-500">Programa tu próximo seguimiento cuando lo necesites.</p></div>}</div></section>
   </div></>}
   {section==="actividades"&&<div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Agenda comercial</h2><button type="button" disabled={readOnly} onClick={()=>openDialog("followup")} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">+ Programar seguimiento</button></div>}
   {(section==="actividades"||filter||requested==="trabajo")&&<div id="agenda" className="scroll-mt-24"><FollowUpAgenda businessId={negocio!.id} revision={agendaRevision} initialFilter={filter} saving={saving||readOnly} onToggle={t=>void toggleTask(t)}/></div>}
   <CrmModal open={dialog==="followup"} title="Programar seguimiento" description="Crea una tarea vinculada a una oportunidad." onClose={()=>setDialog(null)} busy={saving} alert={error} backdropDismiss={{dirty:taskTitle!==""||taskDue!==""||taskOpp!==""}}>
    <FollowUpForm businessId={negocio!.id} saving={saving||readOnly} taskTitle={taskTitle} setTaskTitle={setTaskTitle} taskDue={taskDue} setTaskDue={setTaskDue} taskOpp={taskOpp} setTaskOpp={setTaskOpp} onCreate={addTask}/>
   </CrmModal>
  </div>}
  {loading&&<p className="text-sm text-slate-500">Actualizando datos…</p>}
  {section==="oportunidades"&&<div className="space-y-6">
   <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[
    {label:"Oportunidades abiertas",count:stages.filter(s=>s!=="ganado"&&s!=="perdido").reduce((n,s)=>n+(metrics?.counts[s]||0),0),detail:"En seguimiento"},
    {label:"Valor en negociación",count:metrics?money(stages.filter(s=>s!=="ganado"&&s!=="perdido").reduce((n,s)=>n+Number(metrics.amounts[s]||0),0)):"—",detail:"Monto estimado total"},
    {label:"Ganadas",count:metrics?.counts.ganado||0,detail:metrics?"Monto estimado: "+money(Number(metrics.amounts.ganado||0)):"Sin datos actualizados"},
    {label:"Perdidas",count:metrics?.counts.perdido||0,detail:"Oportunidades cerradas"}
   ].map(item=><div key={item.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-slate-500">{item.label}</p><p className="mt-2 break-words text-2xl font-semibold text-slate-900">{item.count}</p><p className="mt-2 text-xs text-slate-500">{item.detail}</p></div>)}</div>

   <section className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
     <h2 className="shrink-0 text-xl font-bold">Tablero comercial</h2>
     <div role="group" aria-label="Herramientas de oportunidades" className="flex w-full min-w-0 flex-wrap items-center gap-3 sm:flex-nowrap lg:w-auto lg:flex-1 lg:justify-end">
      <label className="min-w-0 flex-1 lg:max-w-xl">
       <span className="sr-only">Buscar oportunidades</span>
       <input type="search" value={search} onChange={e=>setSearch(e.target.value)} className={input+" min-h-11"} placeholder="Nombre de contacto, empresa u oportunidad…"/>
      </label>
      <button type="button" disabled={readOnly} onClick={()=>openDialog("opportunity")} className="min-h-11 shrink-0 whitespace-nowrap rounded-xl bg-emerald-600 px-5 py-2.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">+ Nueva oportunidad</button>
     </div>
    </div>
    <CRMOpportunityBoard rows={boardRows} amounts={boardAmounts} counts={boardCounts} pages={boardPages} onPage={(stage,page)=>setBoardPages(old=>({...old,[stage]:page}))} contactName={contactName} busy={saving||loading} onMove={changeStage} onOpen={openOpportunity}/></section>
  </div>}
    <CrmModal open={dialog==="opportunity"} size="sm" title="Crear oportunidad" description="Registra una nueva negociación. Su información podrá completarse después." onClose={()=>setDialog(null)} busy={saving} alert={error} backdropDismiss={{preserveLayout:true,dirty:title!==""||contact!==(profileContact?.id??"")||source!==""||priority!==0}}>
     <form onSubmit={addOpportunity} className="space-y-5">
      {profileContact?<div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
       <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-800"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20v-1a7.5 7.5 0 0 1 15 0v1"/></svg></span>
       <div className="min-w-0"><p className="text-xs font-medium text-slate-500">Contacto vinculado</p><p className="mt-0.5 break-words text-sm font-semibold text-slate-900">{[profileContact.nombre,profileContact.apellido].filter(Boolean).join(" ")||profileContact.empresa||"Sin nombre"}</p></div>
      </div>:<ContactPicker businessId={negocio!.id} value={contact} onChange={(id,chosen)=>{setContact(id);setDraftContact(chosen??null);}} disabled={saving}/>}
      <label className="block text-sm font-semibold">Título<input className={input+" mt-2 min-h-11"} placeholder="Ej. Nombre de la oportunidad" maxLength={240} value={title} onChange={e=>setTitle(e.target.value)} required/></label>
      <OpportunityQualification source={source} priority={priority} onSource={setSource} onPriority={setPriority} disabled={saving||readOnly}/>
      {!contactCount&&<p className="text-sm text-amber-700">Necesitas un contacto registrado para crear oportunidades.</p>}
      <div className="flex justify-end border-t border-slate-200 pt-4"><button disabled={saving||readOnly||!contact} className="min-h-11 w-full rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50">Crear oportunidad</button></div>
     </form>
    </CrmModal>
  {editing&&<div className="crm-drawer-overlay fixed inset-0 z-[90] flex justify-end bg-(--pos-overlay-color)/60" role="presentation"
   onPointerDown={e=>{opportunityBackdropReleased.current=false;opportunityBackdrop.current=e.isPrimary&&e.button===0&&e.target===e.currentTarget?e.pointerId:null;}}
   onPointerUp={e=>{opportunityBackdropReleased.current=opportunityBackdrop.current===e.pointerId&&e.target===e.currentTarget;opportunityBackdrop.current=null;}}
   onPointerCancel={()=>{opportunityBackdrop.current=null;opportunityBackdropReleased.current=false;}}
   onClick={e=>{const outside=opportunityBackdropReleased.current;opportunityBackdropReleased.current=false;opportunityBackdrop.current=null;if(outside&&e.target===e.currentTarget)closeOpportunityFromBackdrop(e.currentTarget);}}><div role="dialog" aria-modal="true" aria-label="Editar oportunidad" className="crm-drawer flex w-full max-w-[1120px] flex-col overflow-hidden border-l border-slate-200 bg-white shadow-2xl"><header className="shrink-0 border-b border-slate-200 px-4 pt-3 sm:px-6 sm:pt-4"><div className="flex flex-wrap items-start justify-between gap-3">
   <h2 className="min-w-0 basis-full text-xl font-bold leading-snug sm:flex-1">
    {renaming ? <textarea autoFocus rows={1} form="crm-edit-opportunity" aria-label="Nombre de la oportunidad"
      required maxLength={240} value={editTitle} onChange={e=>setEditTitle(e.target.value.replace(/[\r\n]+/g," "))}
      className="block w-full resize-none appearance-none border-0 bg-transparent p-0 font-[inherit] text-inherit leading-[inherit] shadow-none outline-none [field-sizing:content]"
      onKeyDown={e=>{
       if(e.key==="Escape"){e.preventDefault();setEditTitle(editing.titulo);setRenaming(false);}
       if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();if(editDirty)e.currentTarget.form?.requestSubmit();else setRenaming(false);}
      }}/> :
     <button type="button" title="Editar nombre" disabled={saving||readOnly} onClick={()=>setRenaming(true)} className="block max-w-full break-words text-left">{editTitle}</button>}
   </h2>
   <div className="flex flex-wrap items-center gap-2">
    <details className="relative"><summary aria-label="Más acciones de oportunidad" className="cursor-pointer list-none rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">•••</summary><div className="absolute right-0 z-20 mt-1 min-w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"><button type="button" disabled={saving||activityPending||readOnly} onClick={()=>void deleteOpportunity()} className="w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">Eliminar oportunidad</button></div></details>
    <div className="relative">
     <select aria-label="Etapa de la oportunidad" form="crm-edit-opportunity" disabled={saving||readOnly} className="appearance-none rounded-xl border bg-white pl-3 pr-9 py-2 text-sm font-semibold" value={editStage} onChange={e=>setEditStage(e.target.value as CRMStage)}>
     {stages.map(s=><option key={s} value={s}>{CRM_STAGE_NAMES[s as CRMStage]}</option>)}
    </select>
     <span aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -mt-1.5 h-2 w-2 rotate-45 border-b-2 border-r-2" />
    </div>
    <button type="button" disabled={saving||activityPending} onClick={closeOpportunity} className="rounded-xl border px-4 py-2 text-sm font-semibold">Cerrar</button>
   </div></div>
   <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
    <p className="min-w-0 break-words text-sm text-slate-600">{(()=>{const c=contacts.find(c=>c.id===editing.contacto_id)||(profileContact?.id===editing.contacto_id?profileContact:null);return c?([c.nombre,c.apellido].filter(Boolean).join(" ")||c.empresa||"Sin nombre"):"Contacto vinculado";})()}</p>
    <div className="flex flex-wrap items-center gap-3"><span aria-label={editPriority+" de 5 estrellas"} className="whitespace-nowrap text-sm text-amber-500">{"★".repeat(Math.max(0,Math.min(5,editPriority)))}<span className="text-slate-400">{"☆".repeat(5-Math.max(0,Math.min(5,editPriority)))}</span></span><div><span className="mr-2 text-xs text-slate-500">Valor estimado</span><strong className="text-lg tabular-nums text-emerald-700">{money(Number(editAmount)||0)}</strong></div></div>
   </div>
   <nav aria-label="Secciones de oportunidad" className="mt-3 flex gap-1 overflow-x-auto overscroll-x-contain">
    {opportunityTabs.map(tab=><button key={tab.id} type="button" aria-pressed={opportunityTab===tab.id} aria-controls={"opportunity-panel-"+tab.id} onClick={()=>selectOpportunityTab(tab.id)} className={"shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-600 "+(opportunityTab===tab.id?"border-emerald-600 text-emerald-700":"border-transparent text-slate-500 hover:text-slate-900")}>{tab.label}{tab.id==="productos"?" ("+editLines.length+")":""}</button>)}
   </nav>
   </header>
   {editError&&<p role="alert" className="mx-4 mt-3 shrink-0 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 sm:mx-6">{editError}</p>}
   <div ref={opportunityScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
    <form id="crm-edit-opportunity" noValidate onSubmit={e=>{
     const invalid=Array.from(e.currentTarget.elements).find(field=>{const control=field as HTMLInputElement;return control.willValidate&&!control.validity.valid;}) as HTMLInputElement|undefined;
     if(invalid){e.preventDefault();const panel=invalid.closest<HTMLElement>("[data-opportunity-panel]");if(panel?.dataset.opportunityPanel)selectOpportunityTab(panel.dataset.opportunityPanel as OpportunityTab);setEditError("Revisa los campos obligatorios y los valores de la oportunidad.");requestAnimationFrame(()=>{invalid.focus();invalid.reportValidity();});return;}
     void saveOpportunity(e);
    }}>
     <div id="opportunity-panel-resumen" data-opportunity-panel="resumen" hidden={opportunityTab!=="resumen"}>
      <div className="grid items-start gap-4 md:grid-cols-2">
   <OpportunityContactCard contact={contacts.find(c=>c.id===editing.contacto_id)||(profileContact?.id===editing.contacto_id?profileContact:null)}/>
   <label className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
    <span className="font-bold">Nota fija</span>
    <textarea form="crm-edit-opportunity" value={editNote} onChange={e=>setEditNote(e.target.value)} disabled={saving||readOnly} rows={4} placeholder="Escribe una nota sobre esta oportunidad" className="min-h-24 flex-1 resize-y rounded-xl border bg-white p-3 text-sm"/>
   </label>
      </div>
      <section className="mt-4 space-y-4 rounded-2xl border border-slate-200 p-4">
       <h3 className="text-base font-bold">Información comercial</h3>
    <OpportunityQualification source={editSource} priority={editPriority} onSource={setEditSource} onPriority={setEditPriority} disabled={saving||activityPending||readOnly}/>
       <div className="grid gap-3 sm:grid-cols-2">
     <label className="block text-sm font-semibold">Fecha de creación<input type="date" required value={editCreation} onChange={e=>setEditCreation(e.target.value)} disabled={saving||activityPending||readOnly} className={input+" mt-1"}/></label>
     <label className="block text-sm font-semibold">Fecha de venta (opcional)<input type="date" value={editSale} onChange={e=>setEditSale(e.target.value)} disabled={saving||activityPending||readOnly} className={input+" mt-1"}/></label>
       </div>
      </section>
     </div>
     <div id="opportunity-panel-productos" data-opportunity-panel="productos" hidden={opportunityTab!=="productos"}>
      <section className="space-y-3 rounded-2xl border border-slate-200 p-4">
       <div><h3 className="text-base font-bold">Productos y servicios</h3><p className="mt-1 text-xs text-slate-500">Agrega partidas del catálogo y ajusta las cantidades de esta oportunidad.</p></div>
    <OpportunityEstimate businessId={negocio!.id} lines={editLines} original={editing.partidas} setLines={setEditLines} amount={editAmount} setAmount={setEditAmount} disabled={saving||activityPending||readOnly}/>
      </section>
     </div>
    </form>
    <div id="opportunity-panel-actividad" hidden={opportunityTab!=="actividad"}>
  <BusinessOpportunityActivities revision={agendaRevision} key={editing.id} opportunityId={editing.id} busy={saving||readOnly} onRegister={(type,description)=>registerOpportunityActivity(editing.id,type,description)} onCreate={(title,due)=>createOpportunityTask(editing.id,title,due)}
      onDraftChange={setActivityDraft} onPendingChange={setActivityPending}>
   <OpportunityCommercialOverview key={editing.id} opportunityId={editing.id} revision={agendaRevision} busy={saving||readOnly} onToggle={t=>void toggleTask(t)}/>
     </BusinessOpportunityActivities>
    </div>
    <div id="opportunity-panel-cotizaciones" hidden={opportunityTab!=="cotizaciones"}>
  <OpportunityQuotes key={editing.id} businessId={negocio!.id} opportunityId={editing.id} linesCount={editing.partidas?.length||0} blocked={editDirty||saving||activityPending} readOnly={readOnly}/>
    </div>
    <div id="opportunity-panel-pos" hidden={opportunityTab!=="pos"}>
  <OpportunityPosConversion key={"pos-"+editing.id} opportunityId={editing.id} stage={editing.etapa} lines={editing.partidas||[]} estimate={editing.valor_estimado} blocked={editDirty||saving||activityPending} readOnly={readOnly}/>
    </div>
   </div>
   <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
    <p role="status" className="text-xs text-slate-500">{saving?"Guardando…":editDirty?"Cambios sin guardar":activityDraft?"Actividad sin registrar":"Sin cambios pendientes"}</p>
    <div className="flex flex-wrap gap-2">
     {editStage==="ganado"&&opportunityTab!=="pos"&&<button type="button" onClick={()=>selectOpportunityTab("pos")} className="rounded-xl border border-emerald-600 px-3 py-2 text-sm font-semibold text-emerald-700">Ir a venta POS</button>}
     <button form="crm-edit-opportunity" type="submit" disabled={!editDirty||saving||activityPending||readOnly} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving?"Guardando…":"Guardar cambios"}</button>
    </div>
   </footer>
  </div></div>}
  {section==="catalogo"&&<ProductCatalog key={negocio!.id} businessId={negocio!.id} readOnly={readOnly}/>}
  {section==="contactos"&&<BusinessContacts userId={user!.id} behindDialog={!!editing||dialog==="opportunity"} relationRevision={agendaRevision}
    onCreateOpportunity={c=>{openDialog("opportunity");setContact(c.id);setProfileContact(c);}}
    onOpenOpportunity={(o,c)=>{setProfileContact(c);showOpportunity(o);}} totalContacts={contactCount} businessId={negocio!.id} onSaved={load}/>}
 </CRMWorkspace>;
}
export default function NegocioCRM(){return <Suspense fallback={<PageLoading path="/crm"/>}><NegocioCRMContent/></Suspense>;}
