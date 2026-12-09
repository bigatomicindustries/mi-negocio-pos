"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from "react";
import {supabase} from "@/lib/supabase";
import {followUpDeadline} from "@/lib/followUpDate";
import FollowUpDateFields from "./FollowUpDateFields";

type Activity={id:string;tipo:string;descripcion:string;created_at:string};
export type RecordedActivityType="nota"|"llamada"|"mensaje"|"reunion";
type ActivityMode="nota"|"interaccion"|"seguimiento";
const channels=[
 {id:"llamada",label:"Llamada",type:"llamada"},
 {id:"whatsapp",label:"WhatsApp",type:"mensaje"},
 {id:"correo",label:"Correo electrónico",type:"mensaje"},
 {id:"chat",label:"Chat",type:"mensaje"},
 {id:"sms",label:"SMS",type:"mensaje"},
 {id:"facebook",label:"Facebook",type:"mensaje"},
 {id:"instagram",label:"Instagram",type:"mensaje"},
 {id:"linkedin",label:"LinkedIn",type:"mensaje"},
 {id:"x",label:"X / Twitter",type:"mensaje"},
 {id:"reunion",label:"Reunión",type:"reunion"},
 {id:"otro",label:"Otro",type:"mensaje"},
] as const;
const field="mt-1 block min-w-0 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-500";
export function prepareActivity(mode:ActivityMode,channelId:string,title:string,description:string,due:string):
 {kind:"activity";type:RecordedActivityType;description:string}|{kind:"task";title:string;due:string}|{error:string}{
 const channel=channels.find(item=>item.id===channelId);
 const heading=title.trim(),body=description.trim();
 if(mode==="seguimiento"){
  const taskTitle=channel?channel.label+" · "+heading:heading;
  if(!heading||taskTitle.length>240||!due||Number.isNaN(followUpDeadline(due).getTime()))return {error:"Indica un título de hasta 240 caracteres (incluido el canal) y una fecha válida."};
  return {kind:"task",title:taskTitle,due};
 }
 if(mode==="interaccion"&&!channel)return {error:"Selecciona el tipo de interacción."};
 const text=[mode==="interaccion"?channel?.label:undefined,heading||undefined,body||undefined].filter(Boolean).join("\n");
 if(!body||text.length>2000)return {error:"Escribe una descripción válida. El título, canal y descripción juntos no deben superar 2000 caracteres."};
 return {kind:"activity",type:mode==="nota"?"nota":channel!.type,description:text};
}
export default function BusinessOpportunityActivities({opportunityId,revision,children,busy,onRegister,onCreate,afterForm,onDraftChange,onPendingChange}:{opportunityId:string;revision:number;children:ReactNode;busy:boolean;afterForm?:ReactNode;onDraftChange?:(dirty:boolean)=>void;onPendingChange?:(pending:boolean)=>void;onRegister:(type:RecordedActivityType,description:string)=>Promise<string|null>;onCreate:(title:string,due:string)=>Promise<string|null>}){
 const [items,setItems]=useState<Activity[]>([]),[loading,setLoading]=useState(true),[historyError,setHistoryError]=useState("");
 const [mode,setMode]=useState<ActivityMode>("nota"),[channel,setChannel]=useState(""),[title,setTitle]=useState(""),[description,setDescription]=useState(""),[due,setDue]=useState("");
 const [saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const pending=useRef(false);
 const [composerOpen,setComposerOpen]=useState(false);
 const draft=mode!=="nota"||channel!==""||title!==""||description!==""||due!=="";
 useEffect(()=>{onDraftChange?.(draft);},[draft,onDraftChange]);
 const [limit,setLimit]=useState(100);
 const refresh=useCallback(async()=>{setLoading(true);try{const r=await supabase.from("crm_historial_oportunidad").select("id,tipo,descripcion,created_at").eq("oportunidad_id",opportunityId).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(limit+1);if(r.error)setHistoryError("No se pudo consultar el historial: "+r.error.message);else{setItems(r.data||[]);setHistoryError("");}}catch{setHistoryError("No se pudo consultar el historial.");}finally{setLoading(false);}},[opportunityId,limit]);
 useEffect(()=>{void refresh();},[refresh,revision]);
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy||saving||pending.current)return;
  setError("");setNotice("");
  const data=prepareActivity(mode,channel,title,description,due);
  if("error" in data){setError(data.error);return;}
  pending.current=true;onPendingChange?.(true);setSaving(true);
  try{
   const failure=data.kind==="task"?await onCreate(data.title,data.due):await onRegister(data.type,data.description);
   if(failure){setError(failure);return;}
   setTitle("");setDescription("");setDue("");setMode("nota");setChannel("");onDraftChange?.(false);
   setNotice(data.kind==="task"?"Seguimiento programado correctamente.":"Actividad registrada.");
   await refresh();
  }catch{setError("No se pudo confirmar el guardado. Verifica el historial antes de reintentar.");}
  finally{pending.current=false;onPendingChange?.(false);setSaving(false);}
 }
 const blocked=busy||saving;
 return <>
  <section className="mt-5 min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-semibold text-slate-900">Actividad</h3><p className="mt-1 text-xs text-slate-500">Registra notas, interacciones y seguimientos.</p></div><button type="button" aria-expanded={composerOpen} disabled={saving} onClick={()=>setComposerOpen(v=>!v)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-emerald-700">{composerOpen?"Ocultar formulario":"+ Registrar actividad"}</button></div>
   {composerOpen&&<form onSubmit={save} className="mt-4 space-y-3">
    <fieldset disabled={blocked} className="min-w-0 space-y-3">
     <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-semibold">Tipo de actividad<select className={field} value={mode} onChange={e=>{setMode(e.target.value as ActivityMode);setChannel("");setError("");setNotice("");}}>
       <option value="nota">Nota</option><option value="interaccion">Interacción</option><option value="seguimiento">Seguimiento</option>
      </select></label>
      <label className="block text-sm font-semibold">Tipo de interacción<select className={field} value={channel} disabled={mode==="nota"||blocked} required={mode==="interaccion"} onChange={e=>setChannel(e.target.value)}>
       <option value="">{mode==="nota"?"No aplica":mode==="seguimiento"?"Sin especificar (opcional)":"Selecciona una interacción"}</option>
       {channels.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>
     </div>
     <label className="block text-sm font-semibold">Título{mode!=="seguimiento"?" (opcional)":""}<input className={field} value={title} onChange={e=>setTitle(e.target.value)} maxLength={240} required={mode==="seguimiento"} placeholder={mode==="seguimiento"?"Ej. Confirmar propuesta":"Ej. Consulta del cliente"}/></label>
     {mode==="seguimiento"?<FollowUpDateFields value={due} onChange={setDue}/>:<label className="block text-sm font-semibold">Descripción<textarea className={field} rows={3} maxLength={2000} value={description} onChange={e=>setDescription(e.target.value)} placeholder="¿Qué ocurrió y cuál es el siguiente paso?" required/></label>}
     <div className="flex justify-end"><button type="submit" disabled={blocked||(mode==="seguimiento"?(!title.trim()||!due):(!description.trim()||(mode==="interaccion"&&!channel)))} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving?"Guardando…":mode==="seguimiento"?"Programar seguimiento":"Registrar actividad"}</button></div>
    </fieldset>
   </form>}
   {error&&<p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice&&<p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
  </section>
  {afterForm}
  <div className="mt-4 grid items-start gap-4 md:grid-cols-2">
   <section className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-4">
    <h3 className="text-base font-bold text-slate-900">Historial comercial</h3>
    <p className="mt-1 text-xs text-slate-500">Registro permanente de actividades de esta oportunidad.</p>
    <div aria-label="Actividades registradas" className="crm-timeline mt-2 max-h-72 overflow-y-auto">
     {historyError?<p role="alert" className="py-3 text-sm text-red-700">{historyError}</p>:loading?<p className="py-3 text-sm text-slate-500">Cargando historial…</p>:items.slice(0,limit).map(a=><article key={a.id} className="crm-timeline-item py-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm capitalize text-slate-900">{a.tipo==="cambio_etapa"?"Cambio de etapa":a.tipo==="nota"?"Nota agregada":a.tipo==="reunion"?"Reunión":a.tipo.replaceAll("_"," ")}</strong><time className="text-xs text-slate-500">{new Date(a.created_at).toLocaleString("es-MX",{dateStyle:"medium",timeStyle:"short"})}</time></div><p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{a.descripcion}</p></article>)}
     {!loading&&!historyError&&items.length>limit&&<button type="button" className="py-2 text-sm font-semibold text-emerald-700" onClick={()=>setLimit(n=>n+100)}>Ver más actividad</button>}
     {!loading&&!historyError&&!items.length&&<p className="py-4 text-sm text-slate-500">Todavía no hay actividades registradas.</p>}
    </div>
   </section>
   {children}
  </div>
 </>;
}
