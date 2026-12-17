"use client";

import {PageLoading} from "../components/RouteLoading";
import {Skeleton} from "../components/ui";
import {useDisplayCache,SnapshotNotice} from "../components/DisplayCache";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";

type Kind = "percent" | "fixed" | "group_price" | "wholesale" | "buy_pay" | "bundle";
type Scope = "product" | "cart" | "bundle";
type Product = {id:string; name:string; sale_price:number; cost_price:number; sale_unit:"piece"|"kg"};
type Requirement = {product_id:string; quantity:number};
type Promo = {id:string; name:string; kind:Kind; scope:Scope; product_id:string|null; min_quantity:number; value:number; requirements:Requirement[]; starts_at:string; ends_at:string|null; active:boolean};
type Form = {name:string; kind:Kind; scope:Scope; product_id:string; min_quantity:string; value:string; requirements:Requirement[]; starts_at:string; ends_at:string; active:boolean};
const empty = ():Form => ({name:"",kind:"percent",scope:"product",product_id:"",min_quantity:"1",value:"",requirements:[{product_id:"",quantity:1},{product_id:"",quantity:1}],starts_at:"",ends_at:"",active:false});
const kindLabel:Record<Kind,string>={percent:"Porcentaje",fixed:"Monto fijo",group_price:"Cantidad por precio",wholesale:"Mayoreo",buy_pay:"Compra X, paga Y",bundle:"Paquete de productos"};
const money=(n:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
const localDate=(s:string|null)=>{if(!s)return ""; const d=new Date(s);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
const field="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-900 outline-none focus:border-green-600";
const button="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50";
function status(p:Promo){if(!p.active)return "Pausada";if(new Date(p.starts_at).getTime()>Date.now())return "Programada";if(p.ends_at&&new Date(p.ends_at).getTime()<=Date.now())return "Vencida";return "Activa";}
function benefit(p:Promo,unit?:Product["sale_unit"]){
 const suffix=unit==="kg"?" kg":unit==="piece"?" pzas.":"";
 if(p.kind==="percent")return p.value+"% de descuento";
 if(p.kind==="fixed")return money(p.value)+(p.scope==="product"?(unit==="kg"?" por kg":" por pieza"):" por venta");
 if(p.kind==="group_price")return p.min_quantity+suffix+" por "+money(p.value);
 if(p.kind==="wholesale")return money(p.value)+(unit==="kg"?" / kg desde ":" c/u desde ")+p.min_quantity+suffix;
 if(p.kind==="buy_pay")return p.min_quantity+" por "+p.value+" (paga "+p.value+")";
 return money(p.value)+" por paquete";
}

export default function PromocionesPage(){
 const {negocio,puedeAdministrar,cargando}=useAuth();
 return cargando?<PageLoading path="/promociones"/>:!negocio||!puedeAdministrar?<main className="p-6">No tienes permiso para administrar promociones.</main>:<Promociones negocioId={negocio.id}/>;
}
function Promociones({negocioId}:{negocioId:string}){
 const cache=useDisplayCache();
 const cacheKey="promotions:"+negocioId;
 const [snapshot]=useState(()=>cache.get<{products:Product[];promos:Promo[]}>(cacheKey));
 const [products,setProducts]=useState<Product[]>(snapshot?.products??[]);
 const [promos,setPromos]=useState<Promo[]>(snapshot?.promos??[]);
 const [hasData,setHasData]=useState(!!snapshot);
 const [form,setForm]=useState<Form>(empty);
 const [editing,setEditing]=useState<string|null>(null);
 const [opened,setOpened]=useState(false);
 const dialogRef=useRef<HTMLDialogElement>(null);
 const backdropPress=useRef(false);
 const initialForm=useRef(JSON.stringify(empty()));
 const [discardConfirm,setDiscardConfirm]=useState(false);
 const dirty=JSON.stringify(form)!==initialForm.current;
 const hasPendingChanges=()=>dirty||Array.from(dialogRef.current?.querySelectorAll("input")??[]).some(input=>input.validity.badInput);
 useEffect(()=>{
   if(!opened)return;
   const dialog=dialogRef.current;
   if(!dialog)return;
   const previousOverflow=document.documentElement.style.overflow;
   document.documentElement.style.overflow="hidden";
   if(!dialog.open)dialog.showModal();
   return ()=>{
     if(dialog.open)dialog.close();
     document.documentElement.style.overflow=previousOverflow;
   };
 },[opened]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [search,setSearch]=useState("");
 const [filter,setFilter]=useState("Todas");
 const load=useCallback(async(signal?:AbortSignal)=>{
   setLoading(true);setError("");
   try{
     const readProducts=async()=>{const rows:Product[]=[];for(let start=0;;start+=500){
       const {data,error}=await supabase.from("products").select("id,name,sale_price,cost_price,sale_unit").eq("business_id",negocioId).in("sale_unit",["piece","kg"]).order("id").range(start,start+499);
       if(error)throw error;rows.push(...(data??[]));if(signal?.aborted||(data??[]).length<500)break;
     }return rows.sort((a,b)=>a.name.localeCompare(b.name,"es"));};
     const readPromos=async()=>{const rows:Promo[]=[];for(let start=0;;start+=500){
       const {data,error}=await supabase.from("pos_promotions").select("id,name,kind,scope,product_id,min_quantity,value,requirements,starts_at,ends_at,active").eq("business_id",negocioId).order("id").range(start,start+499);
       if(error)throw error;rows.push(...((data??[]) as Promo[]));if(signal?.aborted||(data??[]).length<500)break;
     }return rows.sort((a,b)=>b.starts_at.localeCompare(a.starts_at));};
     const [products,promos]=await Promise.all([readProducts(),readPromos()]);
     if(signal?.aborted)return;
     cache.set(cacheKey,{products,promos});setProducts(products);setPromos(promos);setHasData(true);
   }catch(e){if(!signal?.aborted){cache.delete(cacheKey);setHasData(false);setError(e instanceof Error?e.message:"No se pudieron cargar las promociones. Verifica la conexión y la migración.");}}
   finally{if(!signal?.aborted)setLoading(false);}
 },[negocioId,cache,cacheKey]);
 useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load]);
 const change=(patch:Partial<Form>)=>{setDiscardConfirm(false);setForm(f=>({...f,...patch}));};
 const dismiss=()=>{setDiscardConfirm(false);setOpened(false);setError("");};
 const closeFromOutside=()=>{if(!saving&&!discardConfirm&&!hasPendingChanges())dismiss();};
 const requestClose=()=>{if(saving)return;if(hasPendingChanges())setDiscardConfirm(true);else dismiss();};
 const startNew=()=>{const next=empty();initialForm.current=JSON.stringify(next);setDiscardConfirm(false);backdropPress.current=false;setEditing(null);setForm(next);setOpened(true);setError("");setNotice("");};
 const edit=(p:Promo,duplicate=false)=>{
  const next:Form={name:duplicate?p.name+" (copia)":p.name,scope:p.scope,kind:p.kind,product_id:p.product_id??"",min_quantity:String(p.min_quantity),value:String(p.value),requirements:p.requirements.length?p.requirements:empty().requirements,starts_at:localDate(p.starts_at),ends_at:localDate(p.ends_at),active:duplicate?false:p.active};
  initialForm.current=JSON.stringify(duplicate?empty():next);
  setDiscardConfirm(false);backdropPress.current=false;setForm(next);
  setEditing(duplicate?null:p.id);setOpened(true);setError("");setNotice("");
 };
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(saving)return;setError("");setNotice("");
  const value=Number(form.value),min=form.scope==="bundle"?1:Number(form.min_quantity);
  const unit=products.find(p=>p.id===form.product_id)?.sale_unit;
  const validQty=(q:number,weighted:boolean,max:number)=>Number.isFinite(q)&&q>0&&q<=max&&(weighted?Math.abs(q*1000-Math.round(q*1000))<1e-7:Number.isInteger(q));
  if(!form.name.trim()||!Number.isFinite(value)||value<=0||value>99999999||!validQty(min,form.scope==="product"&&unit==="kg",100000)){setError("Verifica el nombre, monto y cantidad mínima.");return;}
  if(form.kind==="percent"&&value>100){setError("El porcentaje debe ser mayor que 0 y como máximo 100.");return;}
  if(form.kind==="buy_pay"&&(unit==="kg"||!Number.isInteger(value)||value>=min)){setError("La cantidad pagada debe ser un entero menor que la cantidad requerida.");return;}
  if(form.scope==="product"&&!products.some(p=>p.id===form.product_id)){setError("Selecciona un producto por pieza o kilogramo.");return;}
  if(form.scope==="bundle"&&(form.requirements.length<2||form.requirements.length>30||new Set(form.requirements.map(r=>r.product_id)).size!==form.requirements.length||form.requirements.some(r=>!products.some(p=>p.id===r.product_id)||!validQty(r.quantity,products.find(p=>p.id===r.product_id)?.sale_unit==="kg",999999)))){setError("El paquete requiere al menos dos productos distintos, piezas enteras y pesos positivos de hasta tres decimales.");return;}
  const start=form.starts_at?new Date(form.starts_at):new Date(),end=form.ends_at?new Date(form.ends_at):null;
  if(!Number.isFinite(start.getTime())||(end&&(!Number.isFinite(end.getTime())||end<=start))){setError("La fecha de finalización debe ser posterior al inicio.");return;}
  const payload={name:form.name.trim(),kind:form.kind,scope:form.scope,product_id:form.scope==="product"?form.product_id:null,min_quantity:min,value,requirements:form.scope==="bundle"?form.requirements:[],starts_at:start.toISOString(),ends_at:end?.toISOString()??null,active:form.active};
  setSaving(true);
  try{
    const response=editing?await supabase.from("pos_promotions").update(payload).eq("id",editing).eq("business_id",negocioId).select("id").single():await supabase.from("pos_promotions").insert({...payload,business_id:negocioId}).select("id").single();
    if(response.error)throw response.error;cache.clear();initialForm.current=JSON.stringify(form);setDiscardConfirm(false);setOpened(false);setNotice("Promoción guardada.");await load();
  }catch(e){setError(typeof e==="object"&&e&&"message" in e?String(e.message):"No se pudo guardar la promoción.");}
  finally{setSaving(false);}
 };
 const toggle=async(p:Promo)=>{
  if(saving)return;setSaving(true);setError("");setNotice("");
  try{const {error}=await supabase.from("pos_promotions").update({active:!p.active}).eq("id",p.id).eq("business_id",negocioId).select("id").single();if(error)throw error;cache.clear();setNotice(p.active?"Promoción pausada.":"Promoción habilitada.");await load();}
  catch(e){setError(typeof e==="object"&&e&&"message" in e?String(e.message):"No se pudo actualizar.");}finally{setSaving(false);}
 };
 const name=(id:string|null)=>products.find(p=>p.id===id)?.name??"Producto no disponible";
 const visible=promos.filter(p=>(filter==="Todas"||status(p)===filter)&&[p.name,name(p.product_id),kindLabel[p.kind]].some(s=>s.toLowerCase().includes(search.toLowerCase())));
 const selected=products.find(p=>p.id===form.product_id);
 const weighted=form.scope==="product"&&selected?.sale_unit==="kg";
 const scopes:Scope[]=["product","cart","bundle"];
 return <main className="min-h-screen bg-slate-50 px-4 py-7 sm:px-8">
   <div className="mx-auto max-w-7xl space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-3xl font-bold text-slate-900">Promociones</h1><p className="mt-2 text-slate-500">Configura descuentos y precios especiales para todas las sucursales del negocio. La cotización valida el precio y costo efectivos de cada sucursal.</p></div></header>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{["Activa","Programada","Pausada","Vencida"].map(s=><div key={s} className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">{s}s</p><p className="mt-2 text-3xl font-bold text-slate-900">{hasData?promos.filter(p=>status(p)===s).length:<span aria-hidden="true" className="inline-block h-6 w-12 rounded bg-slate-200"/>}</p></div>)}</div>
    {notice&&<p role="status" className="rounded-xl bg-green-50 p-3 text-green-800">{notice}</p>}
    {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}
    {loading&&hasData&&<SnapshotNotice/>}
    <section aria-busy={loading} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3" data-promotions-toolbar="true"><input aria-label="Buscar promociones" placeholder="Buscar promoción…" className={field+" min-w-0 sm:w-auto sm:flex-1 sm:min-w-48 sm:max-w-sm"} value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filtrar estado" className={field+" sm:w-48 sm:shrink-0"} value={filter} onChange={e=>setFilter(e.target.value)}>{["Todas","Activa","Programada","Pausada","Vencida"].map(s=><option key={s}>{s}</option>)}</select><button onClick={startNew} disabled={loading||!hasData||saving} type="button" className="w-full shrink-0 whitespace-nowrap sm:ml-auto sm:w-auto rounded-xl bg-green-600 px-5 py-3 font-semibold text-white hover:bg-green-700 disabled:opacity-50">+ Nueva promoción</button></div>
      {!hasData?(loading?<Skeleton label="Cargando promociones" count={3}/>:<button className={button} onClick={()=>void load()}>Reintentar</button>):visible.length===0?<p className="p-8 text-center text-slate-500">No hay promociones con estos filtros. Crea tu primera promoción.</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-slate-200 text-slate-500"><tr><th className="p-3">Promoción</th><th className="p-3">Beneficio</th><th className="p-3">Vigencia</th><th className="p-3">Estado</th><th className="p-3">Acciones</th></tr></thead><tbody>{visible.map(p=><tr key={p.id} className="border-b border-slate-100"><td className="p-3"><p className="font-semibold">{p.name}</p><p className="text-xs text-slate-500">{p.scope==="product"?name(p.product_id):p.scope==="bundle"?p.requirements.map(r=>r.quantity+(products.find(x=>x.id===r.product_id)?.sale_unit==="kg"?" kg de ":" × ")+name(r.product_id)).join(", "):"Toda la venta"}</p></td><td className="p-3 font-semibold">{benefit(p,products.find(x=>x.id===p.product_id)?.sale_unit)}</td><td className="p-3 whitespace-nowrap">{new Date(p.starts_at).toLocaleString("es-MX")}<br/><span className="text-slate-500">{p.ends_at?new Date(p.ends_at).toLocaleString("es-MX"):"Sin vencimiento"}</span></td><td className="p-3"><span className={status(p)==="Activa"?"rounded-lg bg-green-50 px-2 py-1 font-semibold text-green-700":"text-slate-500"}>{status(p)}</span></td><td className="p-3"><div className="flex flex-wrap gap-2"><button className={button} disabled={loading||saving} onClick={()=>edit(p)}>Editar</button><button className={button} disabled={loading||saving} onClick={()=>edit(p,true)}>Duplicar</button><button className={button} disabled={loading||saving} onClick={()=>void toggle(p)}>{p.active?"Pausar":"Habilitar"}</button></div></td></tr>)}</tbody></table></div>}
    </section>
    <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900">Las promociones se aplican automáticamente en el POS web. No son acumulables en un mismo producto: se compara la mejor combinación de ofertas individuales con cada descuento de venta o paquete. Se excluyen beneficios que reduzcan el precio por debajo del costo. Los productos por kilogramo admiten cantidades de hasta tres decimales. Compra X, paga Y y los descuentos de toda la venta conservan su regla por piezas.</div>
    {opened&&<dialog ref={dialogRef} aria-modal="true" aria-labelledby="pos-promo-dialog-title" className="pos-promo-dialog fixed inset-0 m-auto overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:rounded-3xl"
      onPointerDown={e=>{backdropPress.current=e.isPrimary&&e.button===0&&e.target===e.currentTarget;}}
      onPointerCancel={()=>{backdropPress.current=false;}}
      onClick={e=>{const outside=backdropPress.current&&e.target===e.currentTarget;backdropPress.current=false;if(outside)closeFromOutside();}}
      onCancel={e=>{e.preventDefault();if(discardConfirm)setDiscardConfirm(false);else closeFromOutside();}}>
      <form onSubmit={save} className="pos-promo-form flex min-h-0 flex-col">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-green-700">Promociones</p>
            <h2 id="pos-promo-dialog-title" className="text-xl font-bold leading-tight sm:text-2xl">{editing?"Editar promoción":"Nueva promoción"}</h2>
            <p className="mt-1 text-sm text-slate-500">Define el beneficio y sus condiciones de aplicación.</p>
          </div>
          <button type="button" aria-label="Cerrar promoción" title="Cerrar" disabled={saving} onClick={requestClose} className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-green-600 disabled:opacity-50"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
        </header>
        {error&&<div className="shrink-0 px-4 pt-3 sm:px-6"><p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p></div>}
        <div className="pos-promo-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
        <fieldset disabled={saving} className="min-w-0 space-y-4 disabled:opacity-70">
       <label className="block text-sm font-medium">Nombre<input className={field} maxLength={120} required value={form.name} onChange={e=>change({name:e.target.value})}/></label>
       <label className="block text-sm font-medium">Aplicar a<select className={field} value={form.scope} onChange={e=>{const scope=e.target.value as Scope;change({scope,kind:scope==="bundle"?"bundle":"percent",min_quantity:"1",value:""});}}>{scopes.map(s=><option key={s} value={s}>{s==="product"?"Un producto":s==="cart"?"Toda la venta":"Paquete de productos"}</option>)}</select></label>
       <label className="block text-sm font-medium">Tipo de promoción<select className={field} value={form.kind} onChange={e=>change({kind:e.target.value as Kind,value:"",min_quantity:"1"})}>{(form.scope==="bundle"?["bundle"]:form.scope==="cart"?["percent","fixed"]:["percent","fixed","group_price","wholesale",...(weighted?[]:["buy_pay"])]).map(k=><option key={k} value={k}>{kindLabel[k as Kind]}</option>)}</select></label>
       {form.scope==="product"&&<label className="block text-sm font-medium">Producto<select className={field} required value={form.product_id} onChange={e=>{const id=e.target.value;const kg=products.find(p=>p.id===id)?.sale_unit==="kg";change({product_id:id,min_quantity:"1",...(kg&&form.kind==="buy_pay"?{kind:"percent",value:""}:{})});}}><option value="">Seleccionar…</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} — {money(p.sale_price)} / {p.sale_unit==="kg"?"kg":"pieza"}</option>)}</select>{selected&&<span className="mt-1 block text-xs text-slate-500">Precio global de referencia: {money(selected.sale_price)} · Costo global: {money(selected.cost_price)}</span>}</label>}
       {form.scope==="bundle"&&<div className="space-y-2"><p className="text-sm font-medium">Productos del paquete</p>{form.requirements.map((r,i)=><div key={i} className="grid grid-cols-[1fr_80px_auto] gap-2"><select aria-label={"Producto "+(i+1)} required className={field} value={r.product_id} onChange={e=>change({requirements:form.requirements.map((x,j)=>j===i?{...x,product_id:e.target.value,quantity:1}:x)})}><option value="">Producto…</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} ({p.sale_unit==="kg"?"kg":"pieza"})</option>)}</select><input aria-label={"Cantidad "+(i+1)} type="number" min={products.find(p=>p.id===r.product_id)?.sale_unit==="kg"?0.001:1} max={999999} step={products.find(p=>p.id===r.product_id)?.sale_unit==="kg"?0.001:1} required className={field} value={r.quantity} onChange={e=>change({requirements:form.requirements.map((x,j)=>j===i?{...x,quantity:Number(e.target.value)}:x)})}/><button type="button" className={button} disabled={form.requirements.length<=2} onClick={()=>change({requirements:form.requirements.filter((_,j)=>j!==i)})}>Quitar</button></div>)}<button type="button" className={button} disabled={form.requirements.length>=30} onClick={()=>change({requirements:[...form.requirements,{product_id:"",quantity:1}]})}>+ Agregar producto</button></div>}
       <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{form.scope!=="bundle"&&<label className="block text-sm font-medium">{form.kind==="buy_pay"?"Compra (piezas)":form.kind==="group_price"?(weighted?"Kilogramos por grupo":"Piezas por grupo"):(weighted?"Cantidad mínima (kg)":"Cantidad mínima de piezas")}<input className={field} required type="number" min={weighted&&form.scope==="product"?0.001:1} max={100000} step={weighted&&form.scope==="product"?0.001:1} value={form.min_quantity} onChange={e=>change({min_quantity:e.target.value})}/></label>}
       <label className="block text-sm font-medium">{form.kind==="percent"?"Descuento (%)":form.kind==="buy_pay"?"Paga (piezas)":form.kind==="fixed"?(form.scope==="product"?(weighted?"Descuento por kg ($)":"Descuento por pieza ($)"):"Descuento por venta ($)"):form.kind==="wholesale"?(weighted?"Precio por kg ($)":"Precio unitario ($)"):"Precio del grupo o paquete ($)"}<input className={field} type="number" required min={form.kind==="buy_pay"?1:0.01} max={form.kind==="percent"?100:99999999} step={form.kind==="buy_pay"?1:0.01} value={form.value} onChange={e=>change({value:e.target.value})}/></label></div>
       <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Inicio (vacío = ahora)<input className={field} type="datetime-local" value={form.starts_at} onChange={e=>change({starts_at:e.target.value})}/></label><label className="block text-sm font-medium">Fin (opcional)<input className={field} type="datetime-local" value={form.ends_at} onChange={e=>change({ends_at:e.target.value})}/></label></div>
       <p className="text-xs text-slate-500">Las fechas se interpretan según la hora local de este dispositivo.</p>
       <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={form.active} onChange={e=>change({active:e.target.checked})}/> Habilitar aplicación automática</label>
       <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">La regla se valida en caja. Si el precio especial no genera ahorro o baja del costo, no se aplica.</p>
        </fieldset>
        </div>
        <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-6 sm:py-4">
          {discardConfirm?<div role="group" aria-label="Confirmar descarte" className="space-y-3">
            <p role="alert" className="text-sm font-medium text-amber-700">Tienes cambios sin guardar. ¿Deseas descartarlos?</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={button} onClick={()=>setDiscardConfirm(false)}>Seguir editando</button>
              <button type="button" disabled={saving} onClick={dismiss} className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50">Descartar cambios</button>
            </div>
          </div>:<div className="flex flex-wrap items-center justify-between gap-3">
            <p aria-live="polite" className={"text-xs "+(dirty?"font-medium text-amber-700":"text-slate-500")}>{dirty?"Cambios sin guardar":saving?"Guardando…":"Los cambios se aplican al guardar."}</p>
            <div className="flex flex-1 justify-end gap-2 sm:flex-none">
              <button type="button" disabled={saving} className={button+" px-4"} onClick={requestClose}>Cancelar</button>
              <button type="submit" disabled={saving} className="rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-green-700 disabled:opacity-50 sm:px-5">{saving?"Guardando…":"Guardar promoción"}</button>
            </div>
          </div>}
        </footer>
      </form>
    </dialog>}
    <style>{`
      .pos-promo-dialog { width: min(42rem, calc(100% - 1.5rem)); max-width: none; max-height: calc(100dvh - 1.5rem); }
      .pos-promo-dialog::backdrop { background: rgba(15, 23, 42, .52); }
      .pos-promo-form { max-height: calc(100dvh - 1.5rem - 2px); }
      .pos-promo-scroll { scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: #94a3b8 transparent; }
      .pos-promo-scroll:hover { scrollbar-color: #64748b transparent; }
      .pos-promo-scroll::-webkit-scrollbar { width: 8px; }
      .pos-promo-scroll::-webkit-scrollbar-track { background: transparent; }
      .pos-promo-scroll::-webkit-scrollbar-thumb { background: #94a3b8; border: 2px solid transparent; background-clip: padding-box; border-radius: 999px; }
      .pos-promo-scroll::-webkit-scrollbar-thumb:hover { background-color: #64748b; }
      .pos-promo-scroll::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
      :root[data-theme="dark"] .pos-promo-dialog::backdrop { background: rgba(0,0,0,.68); }
      :root[data-theme="dark"] .pos-promo-scroll { scrollbar-color: #64786c transparent; }
      :root[data-theme="dark"] .pos-promo-scroll:hover { scrollbar-color: #94a89b transparent; }
      :root[data-theme="dark"] .pos-promo-scroll::-webkit-scrollbar-thumb { background-color: #64786c; }
      :root[data-theme="dark"] .pos-promo-scroll::-webkit-scrollbar-thumb:hover { background-color: #94a89b; }
    `}</style>
   </div>
 </main>;
}
