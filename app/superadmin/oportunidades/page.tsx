"use client";
import ActionIcon from "@/components/ActionIcon";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import OpportunityActivities from "@/components/crm/OpportunityActivities";
import OpportunityTasks from "@/components/crm/OpportunityTasks";
import {CRM_STAGES,CRM_STAGE_NAMES,type CRMStage} from "@/components/crm/CRMOpportunityBoard";

const stages=CRM_STAGES;
type Stage=CRMStage;
const names=CRM_STAGE_NAMES;
type Contact = {id:string; nombre:string|null; apellido:string|null; empresa:string|null};
type Opportunity = {id:string;contacto_id:string;titulo:string;etapa:Stage;valor_estimado:number;fecha_cierre_estimada:string|null;notas:string|null};
const inputStyle="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none";
const money=(value:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(value);
export default function OportunidadesPage(){
 const router=useRouter();
 const {cargando,esPlatformAdmin}=useAuth();
 const [contacts,setContacts]=useState<Contact[]>([]);
 const [rows,setRows]=useState<Opportunity[]>([]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [movingId,setMovingId]=useState<string|null>(null);
 const [dragId,setDragId]=useState<string|null>(null);
 const [overStage,setOverStage]=useState<Stage|null>(null);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [title,setTitle]=useState("");
 const [contactId,setContactId]=useState("");
 const [value,setValue]=useState("0");
 const [closeDate,setCloseDate]=useState("");
 const [notes,setNotes]=useState("");
 const [search,setSearch]=useState("");
 const [showClosed,setShowClosed]=useState(true);
 const [filterContactId,setFilterContactId]=useState("");
 const [showCreate,setShowCreate]=useState(false);
 const [editingId,setEditingId]=useState<string|null>(null);
 const [editStage,setEditStage]=useState<Stage>("nuevo");
 const [original,setOriginal]=useState("");
 const [formError,setFormError]=useState("");
 const snapshot=(t:string,id:string,v:string,d:string,n:string,s:Stage)=>JSON.stringify({title:t.trim(),contactId:id,value:Number(v),closeDate:d,notes:n.trim(),stage:s});
 const dirty=showCreate&&snapshot(title,contactId,value,closeDate,notes,editStage)!==original;
 const dirtyRef=useRef(false);
 dirtyRef.current=dirty;
 const closeForm=()=>{if(saving)return;if(dirtyRef.current&&!window.confirm("Hay cambios sin guardar. ¿Quieres descartarlos?"))return;setShowCreate(false);setFormError("");};
 const modalRef=useRef<HTMLDivElement>(null);
 const openButtonRef=useRef<HTMLButtonElement>(null);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [op,co]=await Promise.all([
   supabase.from("crm_oportunidades").select("id,contacto_id,titulo,etapa,valor_estimado,fecha_cierre_estimada,notas").order("created_at",{ascending:false}).limit(500),
   supabase.from("crm_contactos").select("id,nombre,apellido,empresa").eq("ambito","plataforma").is("archivado_at",null).order("nombre").limit(1000)
  ]);
  if(op.error||co.error)setError(op.error?.message||co.error?.message||"Error al consultar el CRM");
  else {setRows((op.data||[]) as Opportunity[]);setContacts((co.data||[]) as Contact[]);}
  setLoading(false);
 },[]);
 useEffect(()=>{if(!cargando&&!esPlatformAdmin)router.replace("/superadmin");},[cargando,esPlatformAdmin,router]);
 useEffect(()=>{if(!cargando&&esPlatformAdmin)void load();},[cargando,esPlatformAdmin,load]);
 useEffect(()=>{if(!showCreate)return;const previous=document.body.style.overflow;document.body.style.overflow="hidden";const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")closeForm();if(e.key==="Tab"&&modalRef.current){const focusable=Array.from(modalRef.current.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])"));if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};document.addEventListener("keydown",onKey);modalRef.current?.querySelector<HTMLElement>("select")?.focus();return()=>{document.body.style.overflow=previous;document.removeEventListener("keydown",onKey);openButtonRef.current?.focus();};},[showCreate,saving]);
 const normalize=(s:string)=>s.normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLocaleLowerCase("es-MX");
 useEffect(()=>{const id=new URLSearchParams(window.location.search).get("ver_contacto");if(id)setFilterContactId(id);},[]);
 useEffect(()=>{if(loading||!contacts.length)return;const id=new URLSearchParams(window.location.search).get("contacto");if(!id)return;const found=contacts.some(c=>c.id===id);if(found){setContactId(id);setOriginal(snapshot("",id,"0","","","nuevo"));setEditingId(null);setShowCreate(true);}else setError("El contacto solicitado no está disponible o está archivado.");window.history.replaceState(null,"",window.location.pathname);},[loading,contacts]);
 const contactName=(id:string)=>{const c=contacts.find(x=>x.id===id);return c?[c.nombre,c.apellido].filter(Boolean).join(" ")||c.empresa||"Sin nombre":"Contacto no disponible";};
 async function create(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(saving||editingId&&!dirty)return;
  const amount=Number(value);
  if(!title.trim()||!contactId||!Number.isFinite(amount)||amount<0){setFormError("Completa el contacto, título e importe válido.");return;}
  setSaving(true);setFormError("");setError("");setNotice("");
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError||!user){setFormError("Tu sesión expiró. Vuelve a iniciar sesión.");setSaving(false);return;}
  const payload={contacto_id:contactId,titulo:title.trim(),valor_estimado:amount,fecha_cierre_estimada:closeDate||null,notas:notes.trim()||null};
  const {error:saveError}=editingId
   ? await supabase.from("crm_oportunidades").update({...payload,etapa:editStage,updated_at:new Date().toISOString()}).eq("id",editingId)
   : await supabase.from("crm_oportunidades").insert({...payload,created_by:user.id});
  if(saveError)setFormError("No se pudieron guardar los cambios: "+saveError.message);
  else {setTitle("");setContactId("");setValue("0");setCloseDate("");setNotes("");setNotice(editingId?"Oportunidad actualizada.":"Oportunidad creada.");setShowCreate(false);setEditingId(null);setFormError("");await load();}
  setSaving(false);
 }
 async function changeStage(row:Opportunity,stage:Stage){
  if(row.etapa===stage||movingId)return;
  setError("");setNotice("");setMovingId(row.id);
  const {error:saveError}=await supabase.from("crm_oportunidades").update({etapa:stage,updated_at:new Date().toISOString()}).eq("id",row.id).eq("etapa",row.etapa).select("id").single();
  if(saveError){setError("No se pudo mover la oportunidad: "+saveError.message);}
  else {setRows(current=>current.map(x=>x.id===row.id?{...x,etapa:stage}:x));setNotice("Oportunidad movida a "+names[stage]+".");}
  setMovingId(null);
 }
 function openEdit(row:Opportunity){
  setError("");setNotice("");setFormError("");setEditingId(row.id);setTitle(row.titulo);setContactId(row.contacto_id);
  setValue(String(row.valor_estimado));setCloseDate(row.fecha_cierre_estimada||"");setNotes(row.notas||"");setEditStage(row.etapa);setOriginal(snapshot(row.titulo,row.contacto_id,String(row.valor_estimado),row.fecha_cierre_estimada||"",row.notas||"",row.etapa));setShowCreate(true);
 }
 function openNew(){
  setError("");setFormError("");setEditingId(null);setOriginal(snapshot("","","0","","","nuevo"));setTitle("");setContactId("");setValue("0");setCloseDate("");setNotes("");setEditStage("nuevo");setShowCreate(true);
 }
 function dropOn(stage:Stage){
  const row=rows.find(x=>x.id===dragId);
  setDragId(null);setOverStage(null);
  if(row&&row.etapa!==stage)void changeStage(row,stage);
 }
 if(cargando||!esPlatformAdmin)return <main className="p-8 text-slate-600">Verificando acceso…</main>;
 const filtered=rows.filter(x=>(!filterContactId||x.contacto_id===filterContactId)&&(!search.trim()||normalize([x.titulo,contactName(x.contacto_id),contacts.find(c=>c.id===x.contacto_id)?.empresa||""].join(" ")).includes(normalize(search.trim()))));
 const openRows=filtered.filter(x=>x.etapa!=="ganado"&&x.etapa!=="perdido");
 return <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 sm:px-6">
  <div className="mx-auto max-w-7xl space-y-4">
   <header><h1 className="text-2xl font-bold">Oportunidades</h1><p className="text-sm text-slate-500">Pipeline comercial · importes estimados en MXN</p></header>
   <section aria-label="Resumen de oportunidades filtradas" className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[["Abiertas",openRows.length.toString()],["Valor abierto",money(openRows.reduce((sum,x)=>sum+Number(x.valor_estimado),0))],["Ganadas",filtered.filter(x=>x.etapa==="ganado").length.toString()],["Perdidas",filtered.filter(x=>x.etapa==="perdido").length.toString()]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 text-xl font-bold tabular-nums">{loading?"…":error?"—":value}</p></div>)}</section>
   {error&&<div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-red-800">{error}</div>}
   {notice&&<div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-800">{notice}</div>}
   {filterContactId&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><p><strong>Filtro por contacto:</strong> {contactName(filterContactId)} · {rows.filter(x=>x.contacto_id===filterContactId).length} oportunidades</p><button type="button" className="rounded-lg border border-emerald-300 bg-white px-3 py-2 font-semibold hover:bg-emerald-100" onClick={()=>{setFilterContactId("");window.history.replaceState(null,"",window.location.pathname);}}>Ver todas las oportunidades</button></div>}
   <section aria-label="Herramientas de oportunidades" className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end">
    <label className="min-w-0 flex-1 text-sm font-semibold text-slate-700">Buscar oportunidades
     <input type="search" value={search} onChange={e=>setSearch(e.target.value)} className={inputStyle+" mt-2"} placeholder="Nombre de contacto, empresa u oportunidad…" aria-label="Buscar oportunidades"/>
    </label>
    <button ref={openButtonRef} type="button" onClick={openNew} className="shrink-0 rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white transition hover:bg-emerald-700">+ Nueva oportunidad</button>
   </section>
   {showCreate&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-(--pos-overlay-color)/65 p-3 sm:p-6" onMouseDown={e=>{if(e.target===e.currentTarget)closeForm();}}>
    <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="create-opportunity-title" className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
     <div className="mb-5 flex items-center justify-between gap-3">
      <h2 id="create-opportunity-title" className="text-xl font-bold">{editingId?"Editar oportunidad":"Nueva oportunidad"}</h2>
      <button type="button" onClick={closeForm} disabled={saving} aria-label="Cerrar formulario" className="rounded-lg px-3 py-2 text-slate-600 hover:bg-slate-100 disabled:opacity-50">✕</button>
     </div>
     {formError&&<p role="alert" className="sticky top-0 z-10 mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{formError}</p>}
    <form onSubmit={create} className="grid gap-4 sm:grid-cols-2">
     <label className="text-sm font-medium">Contacto existente<select className={inputStyle+" mt-1"} value={contactId} onChange={e=>setContactId(e.target.value)} required><option value="">Selecciona un contacto</option>{contacts.map(c=><option key={c.id} value={c.id}>{[c.nombre,c.apellido].filter(Boolean).join(" ")||c.empresa||"Sin nombre"}{c.empresa&&c.nombre?" · "+c.empresa:""}</option>)}</select></label>
     <label className="text-sm font-medium">Nombre de oportunidad<input className={inputStyle+" mt-1"} value={title} onChange={e=>setTitle(e.target.value)} maxLength={180} required placeholder="Ej. Suscripción anual"/></label>
     <label className="text-sm font-medium">Valor estimado (MXN)<input className={inputStyle+" mt-1"} type="number" min="0" step="0.01" value={value} onChange={e=>setValue(e.target.value)} required/></label>
     <label className="text-sm font-medium">Cierre estimado<input className={inputStyle+" mt-1"} type="date" value={closeDate} onChange={e=>setCloseDate(e.target.value)}/></label>
     {editingId&&<label className="text-sm font-medium">Etapa<select className={inputStyle+" mt-1"} value={editStage} onChange={e=>setEditStage(e.target.value as Stage)}>{stages.map(s=><option key={s} value={s}>{names[s]}</option>)}</select></label>}
     <label className="text-sm font-medium sm:col-span-2">Notas<input className={inputStyle+" mt-1"} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Detalles relevantes"/></label>
     <button type="button" onClick={closeForm} disabled={saving} className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancelar</button><button type="submit" disabled={saving||!contacts.length||(!!editingId&&!dirty)} className="rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">{saving?"Guardando…":editingId?"Guardar cambios":"+ Crear oportunidad"}</button>
    </form>
    {editingId&&<OpportunityTasks key={"tasks:"+editingId} opportunityId={editingId}/>}
    {editingId&&<OpportunityActivities key={editingId} opportunityId={editingId}/>}
    </div>
   </div>}
   <section aria-label="Etapas del pipeline" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <h2 className="text-lg font-bold">Tablero comercial</h2><label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" className="accent-emerald-700" checked={showClosed} onChange={e=>setShowClosed(e.target.checked)}/> Mostrar ganadas y perdidas</label>
     <p className="text-sm text-slate-500">Arrastra una tarjeta a otra columna o utiliza «Mover a etapa». Desplázate horizontalmente para ver todas las etapas.</p>
    </div>
    <div className="overflow-x-auto pb-4" tabIndex={0} aria-label="Desplazamiento horizontal del pipeline">
     <div className="flex min-w-max items-start gap-2">
      {stages.filter(stage=>showClosed||!(["ganado","perdido"] as Stage[]).includes(stage)).map(stage=>{const items=filtered.filter(x=>x.etapa===stage);return <div key={stage}
       onDragOver={e=>{if(dragId){e.preventDefault();e.dataTransfer.dropEffect="move";setOverStage(stage);}}}
       onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setOverStage(null);}}
       onDrop={e=>{e.preventDefault();dropOn(stage);}}
       className={`flex h-[min(62vh,620px)] w-[220px] shrink-0 flex-col rounded-2xl border p-3 transition-colors sm:w-[230px] ${overStage===stage?"border-emerald-500 bg-emerald-50":"border-slate-200 bg-slate-100"}`}>
       <div className="mb-3 shrink-0 border-b border-slate-200 pb-3">
        <div className="flex items-center justify-between"><h3 className="font-bold">{names[stage]}</h3><span className="rounded-full bg-white px-3 py-1 text-sm">{items.length}</span></div>
        <p className="mt-2 text-sm font-semibold text-slate-600">{money(items.reduce((s,x)=>s+Number(x.valor_estimado),0))}</p>
       </div>
       <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {items.map(row=><article key={row.id} draggable={!movingId}
         tabIndex={0} role="button" aria-label={`Abrir oportunidad ${row.titulo}`}
         onClick={e=>{if((e.target as HTMLElement).closest("button,a,select,label,input"))return;openEdit(row);}}
         onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();openEdit(row);}}}
         onDragStart={e=>{setDragId(row.id);e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",row.id);}}
         onDragEnd={()=>{setDragId(null);setOverStage(null);}}
         className={`cursor-grab rounded-xl border border-slate-200 bg-white p-3 shadow-sm active:cursor-grabbing ${dragId===row.id?"opacity-40":""} ${movingId===row.id?"opacity-60":""}`}>
         <div className="flex items-start justify-between gap-2"><h4 className="min-w-0 break-words text-sm font-semibold">{row.titulo}</h4><button type="button" draggable={false} onClick={e=>{e.stopPropagation();openEdit(row);}} className="shrink-0 rounded-lg border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-50">Editar</button></div><p className="mt-1 text-sm"><Link href={`/superadmin/contactos?contacto=${encodeURIComponent(row.contacto_id)}`} className="font-medium text-emerald-700 underline-offset-2 hover:underline" onClick={e=>e.stopPropagation()} draggable={false} onDragStart={e=>e.stopPropagation()}>{contactName(row.contacto_id)} <ActionIcon name="arrow-up-right" /></Link></p>
         <p className="mt-2 font-semibold text-emerald-700">{money(Number(row.valor_estimado))}</p>
         {row.fecha_cierre_estimada&&<p className="mt-1 text-xs text-slate-500">Cierre estimado: {row.fecha_cierre_estimada}</p>}
         {row.notas&&<p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{row.notas}</p>}
         <label className="mt-3 block text-xs font-semibold text-slate-600">Mover a etapa
          <select disabled={!!movingId} className={inputStyle+" mt-1"} value={row.etapa} onChange={e=>void changeStage(row,e.target.value as Stage)}>{stages.map(s=><option key={s} value={s}>{names[s]}</option>)}</select>
         </label>
        </article>)}
        {!items.length&&<p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">{loading?"Cargando…":dragId?"Suelta aquí":"Sin oportunidades"}</p>}
       </div>
      </div>})}
     </div>
    </div>
   </section>
   {rows.length===500&&<p className="text-sm text-amber-700">Mostrando las primeras 500 oportunidades. Se agregará paginación en una próxima mejora.</p>}
  </div>
 </main>;
}
