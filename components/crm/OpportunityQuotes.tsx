"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabase";
import {downloadQuotePdf,quoteFolio,type QuoteDocument} from "@/lib/crmQuotePdf";

type QuoteSummary={id:string;folio:number;estado:string;fecha_emision:string;vigencia:string;total:number;descuento_pct:number};
const statusNames:Record<string,string>={borrador:"Borrador",enviada:"Enviada",aceptada:"Aceptada",rechazada:"Rechazada",cancelada:"Cancelada"};
const statusClasses:Record<string,string>={borrador:"bg-slate-100 text-slate-700",enviada:"bg-blue-100 text-blue-800",aceptada:"bg-emerald-100 text-emerald-800",rechazada:"bg-red-100 text-red-800",cancelada:"bg-slate-100 text-slate-700"};
const nextStates:Record<string,string[]>={borrador:["enviada","cancelada"],enviada:["aceptada","rechazada","cancelada"]};
const money=(n:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(n));
const field="mt-1 block w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm";
const action="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50";
const dateString=(d:Date)=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
const defaultDate=()=>{const d=new Date();d.setDate(d.getDate()+30);return dateString(d);};
const columns="id,folio,estado,fecha_emision,vigencia,total,descuento_pct";
async function prepareLogo(file:File):Promise<string>{
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5*1024*1024)throw new Error("Elige una imagen JPG, PNG o WebP de hasta 5 MB.");
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;await img.decode();
  if(!img.width||!img.height)throw new Error("Imagen no válida.");
  const canvas=document.createElement("canvas");canvas.width=480;canvas.height=160;
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("No se pudo preparar el logotipo.");
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,480,160);
  const scale=Math.min(480/img.width,160/img.height);
  ctx.drawImage(img,(480-img.width*scale)/2,(160-img.height*scale)/2,img.width*scale,img.height*scale);
  const data=canvas.toDataURL("image/jpeg",0.8);
  if(data.length>180000)throw new Error("El logotipo es demasiado grande.");
  return data;
 }finally{URL.revokeObjectURL(url);}
}
export default function OpportunityQuotes({businessId,opportunityId,linesCount,blocked,readOnly}:{businessId:string;opportunityId:string;linesCount:number;blocked:boolean;readOnly:boolean}){
 const [rows,setRows]=useState<QuoteSummary[]>([]),[loading,setLoading]=useState(true),[page,setPage]=useState(0),[more,setMore]=useState(false);
 const [open,setOpen]=useState(false),[validUntil,setValidUntil]=useState(defaultDate),[discount,setDiscount]=useState("0"),[terms,setTerms]=useState(""),[logo,setLogo]=useState("");
 const [busy,setBusy]=useState(false),[logoBusy,setLogoBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const pending=useRef(false),requestId=useRef<string|null>(null);
 const refresh=useCallback(async()=>{
  setLoading(true);
  try{
   const r=await supabase.from("crm_cotizaciones").select(columns).eq("business_id",businessId).eq("oportunidad_id",opportunityId).order("folio",{ascending:false}).range(page*10,page*10+10);
   if(r.error)throw r.error;
   setRows((r.data||[]).slice(0,10));setMore((r.data||[]).length>10);
  }catch{setError("No se pudieron consultar las cotizaciones. Actualiza para reintentar.");}
  finally{setLoading(false);}
 },[businessId,opportunityId,page]);
 useEffect(()=>{void refresh();},[refresh]);
 async function create(e:React.FormEvent){
  e.preventDefault();if(pending.current||busy||blocked||readOnly||logoBusy||!linesCount)return;
  const pct=Number(discount);
  if(!validUntil||discount.trim()===""||!Number.isFinite(pct)||pct<0||pct>100){setError("Revisa la vigencia y el descuento.");return;}
  pending.current=true;setBusy(true);setError("");setNotice("");
  const id=requestId.current??crypto.randomUUID();requestId.current=id;
  try{
   const previous=await supabase.from("crm_cotizaciones").select("id,folio").eq("id",id).eq("business_id",businessId).eq("oportunidad_id",opportunityId).maybeSingle();
   if(previous.error)throw previous.error;
   const r=previous.data?previous:await supabase.from("crm_cotizaciones").insert({id,business_id:businessId,oportunidad_id:opportunityId,vigencia:validUntil,descuento_pct:pct,condiciones:terms.trim(),logo}).select("id,folio").single();
   if(r.error)throw r.error;
   if(!r.data)throw new Error("No se confirmó la creación. Reintenta sin cambiar los datos.");
   requestId.current=null;setOpen(false);setTerms("");setDiscount("0");setValidUntil(defaultDate());setLogo("");
   setNotice("Se creó "+quoteFolio(r.data.folio)+".");if(page===0)await refresh();else setPage(0);
  }catch(e){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se confirmó la cotización. Reintenta sin cambiar los datos.");}
  finally{pending.current=false;setBusy(false);}
 }
 async function changeStatus(q:QuoteSummary,state:string){
  if(!state||readOnly||blocked||pending.current||!nextStates[q.estado]?.includes(state))return;
  if(!window.confirm("¿Registrar la cotización "+quoteFolio(q.folio)+" como "+statusNames[state].toLowerCase()+"?"))return;
  pending.current=true;setBusy(true);setError("");setNotice("");
  try{
   const r=await supabase.from("crm_cotizaciones").update({estado:state}).eq("id",q.id).eq("business_id",businessId).eq("oportunidad_id",opportunityId).eq("estado",q.estado).select("id").maybeSingle();
   if(r.error)throw r.error;if(!r.data)throw new Error("La cotización cambió. Actualiza la lista.");
   setNotice("Estado actualizado.");await refresh();
  }catch(e){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo actualizar el estado.");}
  finally{pending.current=false;setBusy(false);}
 }
 async function download(q:QuoteSummary){
  if(pending.current)return;pending.current=true;setBusy(true);setError("");
  try{
   const r=await supabase.from("crm_cotizaciones").select("*").eq("id",q.id).eq("business_id",businessId).eq("oportunidad_id",opportunityId).single();
   if(r.error||!r.data)throw new Error("No se pudo consultar el documento.");
   downloadQuotePdf(r.data as QuoteDocument);
  }catch{setError("No se pudo generar el PDF. Intenta nuevamente.");}
  finally{pending.current=false;setBusy(false);}
 }
 return <section className="mt-6 space-y-4 rounded-2xl border border-slate-200 p-4">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div><h3 className="text-lg font-bold">Cotizaciones</h3><p className="text-xs text-slate-500">Documentos comerciales vinculados a esta oportunidad.</p></div>
   {!readOnly&&<button type="button" disabled={busy||blocked||!linesCount} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" onClick={()=>{setOpen(!open);setError("");}}>{open?"Cerrar formulario":"+ Nueva cotización"}</button>}
  </div>
  {!linesCount&&<p className="text-sm text-slate-500">Agrega productos o servicios y guarda la oportunidad para generar una cotización.</p>}
  {blocked&&!readOnly&&<p className="text-sm text-amber-700">Guarda los cambios de la oportunidad antes de crear o actualizar cotizaciones.</p>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
  {open&&!readOnly&&<form className="space-y-4 rounded-xl border border-slate-200 p-3" onSubmit={create}>
   <p className="text-sm text-slate-600">Se guardará una copia de las partidas, precios con IVA y datos del contacto. Para modificar una cotización, genera otra con un folio nuevo.</p>
   <fieldset disabled={busy||blocked||logoBusy} className="grid gap-3 sm:grid-cols-2">
    <label className="text-sm font-semibold">Vigencia<input type="date" required min={dateString(new Date())} className={field} value={validUntil} onChange={e=>setValidUntil(e.target.value)}/></label>
    <label className="text-sm font-semibold">Descuento general (%)<input type="number" required min="0" max="100" step="0.01" className={field} value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
    <label className="text-sm font-semibold sm:col-span-2">Condiciones comerciales<textarea rows={4} maxLength={4000} className={field} placeholder="Forma de pago, entrega, garantías y otras condiciones…" value={terms} onChange={e=>setTerms(e.target.value)}/></label>
    <div className="sm:col-span-2"><label className="block text-sm font-semibold">Logotipo (opcional)<input type="file" accept="image/jpeg,image/png,image/webp" className={field} onChange={async e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;setLogoBusy(true);setError("");try{setLogo(await prepareLogo(f));}catch(err){setError(err instanceof Error?err.message:"Imagen no válida.");}finally{setLogoBusy(false);}}}/></label>
     {logo&&<div className="mt-2 flex items-center gap-3"><span className="h-12 w-36 rounded border bg-white bg-contain bg-center bg-no-repeat" style={{backgroundImage:"url("+logo+")"}} role="img" aria-label="Vista previa del logotipo"/><button type="button" className={action} onClick={()=>setLogo("")}>Quitar</button></div>}
    </div>
   </fieldset>
   <button disabled={busy||blocked||logoBusy||!linesCount} className="w-full rounded-xl bg-emerald-700 p-3 text-sm font-semibold text-white disabled:opacity-50">{busy?"Guardando…":logoBusy?"Preparando logotipo…":"Generar cotización"}</button>
  </form>}
  {loading?<p className="text-sm text-slate-500">Cargando cotizaciones…</p>:!rows.length?<p className="text-sm text-slate-500">Aún no hay cotizaciones.</p>:<div className="space-y-2">
   {rows.map(q=>{const expired=q.vigencia<dateString(new Date())&&["borrador","enviada"].includes(q.estado);return <article key={q.id} className="rounded-xl border border-slate-200 p-3">
    <div className="flex flex-wrap justify-between gap-2"><strong>{quoteFolio(q.folio)}</strong><span className={"rounded-full px-2 py-1 text-xs font-semibold "+(expired?"bg-amber-100 text-amber-800":statusClasses[q.estado]||"bg-slate-100")}>{expired?"Vencida":statusNames[q.estado]||q.estado}</span></div>
    <p className="mt-1 text-lg font-bold">{money(q.total)} <span className="text-xs font-normal text-slate-500">MXN</span></p><p className="text-xs text-slate-500">Emisión: {q.fecha_emision} · Vigencia: {q.vigencia} · Descuento: {q.descuento_pct}%</p>
    <div className="mt-3 flex flex-wrap items-center gap-2">
     <button type="button" className={action} disabled={busy} onClick={()=>void download(q)}>Descargar PDF</button>
     {!readOnly&&!!nextStates[q.estado]?.length&&<select aria-label={"Cambiar estado de "+quoteFolio(q.folio)} className={action+" bg-white"} value="" disabled={busy||blocked} onChange={e=>void changeStatus(q,e.target.value)}><option value="">Registrar estado…</option>{nextStates[q.estado].filter(s=>!expired||!["enviada","aceptada"].includes(s)).map(s=><option key={s} value={s}>{statusNames[s]}</option>)}</select>}
    </div>
   </article>;})}
  </div>}
  <div className="flex flex-wrap justify-between gap-2"><button type="button" className={action} disabled={busy||loading} onClick={()=>void refresh()}>Actualizar</button>{(page>0||more)&&<div className="flex gap-2"><button type="button" className={action} disabled={loading||busy||page===0} onClick={()=>setPage(p=>p-1)}>Anterior</button><button type="button" className={action} disabled={loading||busy||!more} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>}</div>
  <p className="text-xs text-slate-500">Los estados se registran manualmente; no se envían mensajes ni se crea una venta automáticamente.</p>
 </section>;
}
