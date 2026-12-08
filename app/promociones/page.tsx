"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";

type Kind = "percent" | "fixed" | "group_price" | "wholesale" | "buy_pay" | "bundle";
type Scope = "product" | "cart" | "bundle";
type Product = {id:string; name:string; sale_price:number; cost_price:number};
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
function benefit(p:Promo){
 if(p.kind==="percent")return p.value+"% de descuento";
 if(p.kind==="fixed")return money(p.value)+(p.scope==="product"?" por pieza":" por venta");
 if(p.kind==="group_price")return p.min_quantity+" por "+money(p.value);
 if(p.kind==="wholesale")return money(p.value)+" c/u desde "+p.min_quantity;
 if(p.kind==="buy_pay")return p.min_quantity+" por "+p.value+" (paga "+p.value+")";
 return money(p.value)+" por paquete";
}

export default function PromocionesPage(){
 const {negocio,puedeAdministrar,cargando}=useAuth();
 return cargando?<main className="p-6">Cargando…</main>:!negocio||!puedeAdministrar?<main className="p-6">No tienes permiso para administrar promociones.</main>:<Promociones negocioId={negocio.id}/>;
}
function Promociones({negocioId}:{negocioId:string}){
 const [products,setProducts]=useState<Product[]>([]);
 const [promos,setPromos]=useState<Promo[]>([]);
 const [form,setForm]=useState<Form>(empty);
 const [editing,setEditing]=useState<string|null>(null);
 const [opened,setOpened]=useState(false);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [search,setSearch]=useState("");
 const [filter,setFilter]=useState("Todas");
 const load=useCallback(async()=>{
   setLoading(true);setError("");
   try{
     const allProducts:Product[]=[]; const allPromos:Promo[]=[];
     for(let start=0;;start+=500){
       const {data,error}=await supabase.from("products").select("id,name,sale_price,cost_price").eq("business_id",negocioId).eq("sale_unit","piece").order("id").range(start,start+499);
       if(error)throw error;allProducts.push(...(data??[]));if((data??[]).length<500)break;
     }
     for(let start=0;;start+=500){
       const {data,error}=await supabase.from("pos_promotions").select("id,name,kind,scope,product_id,min_quantity,value,requirements,starts_at,ends_at,active").eq("business_id",negocioId).order("id").range(start,start+499);
       if(error)throw error;allPromos.push(...((data??[]) as Promo[]));if((data??[]).length<500)break;
     }
     setProducts(allProducts.sort((a,b)=>a.name.localeCompare(b.name,"es")));
     setPromos(allPromos.sort((a,b)=>b.starts_at.localeCompare(a.starts_at)));
   }catch(e){setError(e instanceof Error?e.message:"No se pudieron cargar las promociones. Verifica la conexión y la migración.");}
   finally{setLoading(false);}
 },[negocioId]);
 useEffect(()=>{void load();},[load]);
 const change=(patch:Partial<Form>)=>setForm(f=>({...f,...patch}));
 const startNew=()=>{setEditing(null);setForm(empty());setOpened(true);setError("");setNotice("");};
 const edit=(p:Promo,duplicate=false)=>{
  setForm({name:duplicate?p.name+" (copia)":p.name,scope:p.scope,kind:p.kind,product_id:p.product_id??"",min_quantity:String(p.min_quantity),value:String(p.value),requirements:p.requirements.length?p.requirements:empty().requirements,starts_at:localDate(p.starts_at),ends_at:localDate(p.ends_at),active:duplicate?false:p.active});
  setEditing(duplicate?null:p.id);setOpened(true);setError("");setNotice("");
 };
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(saving)return;setError("");setNotice("");
  const value=Number(form.value),min=form.scope==="bundle"?1:Number(form.min_quantity);
  if(!form.name.trim()||!Number.isFinite(value)||value<=0||value>99999999||!Number.isInteger(min)||min<1||min>100000){setError("Verifica el nombre, monto y cantidad mínima.");return;}
  if(form.kind==="percent"&&value>100){setError("El porcentaje debe ser mayor que 0 y como máximo 100.");return;}
  if(form.kind==="buy_pay"&&(!Number.isInteger(value)||value>=min)){setError("La cantidad pagada debe ser un entero menor que la cantidad requerida.");return;}
  if(form.scope==="product"&&!products.some(p=>p.id===form.product_id)){setError("Selecciona un producto por pieza.");return;}
  if(form.scope==="bundle"&&(form.requirements.length<2||form.requirements.length>30||new Set(form.requirements.map(r=>r.product_id)).size!==form.requirements.length||form.requirements.some(r=>!products.some(p=>p.id===r.product_id)||!Number.isInteger(r.quantity)||r.quantity<1||r.quantity>999999))){setError("El paquete requiere al menos dos productos distintos y cantidades enteras positivas.");return;}
  const start=form.starts_at?new Date(form.starts_at):new Date(),end=form.ends_at?new Date(form.ends_at):null;
  if(!Number.isFinite(start.getTime())||(end&&(!Number.isFinite(end.getTime())||end<=start))){setError("La fecha de finalización debe ser posterior al inicio.");return;}
  const payload={name:form.name.trim(),kind:form.kind,scope:form.scope,product_id:form.scope==="product"?form.product_id:null,min_quantity:min,value,requirements:form.scope==="bundle"?form.requirements:[],starts_at:start.toISOString(),ends_at:end?.toISOString()??null,active:form.active};
  setSaving(true);
  try{
    const response=editing?await supabase.from("pos_promotions").update(payload).eq("id",editing).eq("business_id",negocioId).select("id").single():await supabase.from("pos_promotions").insert({...payload,business_id:negocioId}).select("id").single();
    if(response.error)throw response.error;setOpened(false);setNotice("Promoción guardada.");await load();
  }catch(e){setError(typeof e==="object"&&e&&"message" in e?String(e.message):"No se pudo guardar la promoción.");}
  finally{setSaving(false);}
 };
 const toggle=async(p:Promo)=>{
  if(saving)return;setSaving(true);setError("");setNotice("");
  try{const {error}=await supabase.from("pos_promotions").update({active:!p.active}).eq("id",p.id).eq("business_id",negocioId).select("id").single();if(error)throw error;setNotice(p.active?"Promoción pausada.":"Promoción habilitada.");await load();}
  catch(e){setError(typeof e==="object"&&e&&"message" in e?String(e.message):"No se pudo actualizar.");}finally{setSaving(false);}
 };
 const name=(id:string|null)=>products.find(p=>p.id===id)?.name??"Producto no disponible";
 const visible=promos.filter(p=>(filter==="Todas"||status(p)===filter)&&[p.name,name(p.product_id),kindLabel[p.kind]].some(s=>s.toLowerCase().includes(search.toLowerCase())));
 const selected=products.find(p=>p.id===form.product_id);
 const scopes:Scope[]=["product","cart","bundle"];
 return <main className="min-h-screen bg-slate-50 px-4 py-7 sm:px-8">
   <div className="mx-auto max-w-7xl space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-3xl font-bold text-slate-900">Promociones</h1><p className="mt-2 text-slate-500">Configura descuentos y precios especiales para todas las sucursales del negocio.</p></div><button onClick={startNew} className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white hover:bg-green-700">+ Nueva promoción</button></header>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{["Activa","Programada","Pausada","Vencida"].map(s=><div key={s} className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">{s}s</p><p className="mt-2 text-3xl font-bold text-slate-900">{promos.filter(p=>status(p)===s).length}</p></div>)}</div>
    <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900">Las promociones se aplican automáticamente en el POS web. No son acumulables en un mismo producto: se compara la mejor combinación de ofertas individuales con cada descuento de venta o paquete. Se excluyen beneficios que reduzcan el precio por debajo del costo. Los descuentos de venta requieren un carrito de productos por pieza.</div>
    {notice&&<p role="status" className="rounded-xl bg-green-50 p-3 text-green-800">{notice}</p>}
    {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap gap-3"><input aria-label="Buscar promociones" placeholder="Buscar promoción…" className={field+" sm:max-w-sm"} value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filtrar estado" className={field+" sm:max-w-48"} value={filter} onChange={e=>setFilter(e.target.value)}>{["Todas","Activa","Programada","Pausada","Vencida"].map(s=><option key={s}>{s}</option>)}</select></div>
      {loading?<p className="p-6 text-slate-500">Cargando promociones…</p>:visible.length===0?<p className="p-8 text-center text-slate-500">No hay promociones con estos filtros. Crea tu primera promoción.</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-slate-200 text-slate-500"><tr><th className="p-3">Promoción</th><th className="p-3">Beneficio</th><th className="p-3">Vigencia</th><th className="p-3">Estado</th><th className="p-3">Acciones</th></tr></thead><tbody>{visible.map(p=><tr key={p.id} className="border-b border-slate-100"><td className="p-3"><p className="font-semibold">{p.name}</p><p className="text-xs text-slate-500">{p.scope==="product"?name(p.product_id):p.scope==="bundle"?p.requirements.map(r=>r.quantity+" × "+name(r.product_id)).join(", "):"Toda la venta"}</p></td><td className="p-3 font-semibold">{benefit(p)}</td><td className="p-3 whitespace-nowrap">{new Date(p.starts_at).toLocaleString("es-MX")}<br/><span className="text-slate-500">{p.ends_at?new Date(p.ends_at).toLocaleString("es-MX"):"Sin vencimiento"}</span></td><td className="p-3"><span className={status(p)==="Activa"?"rounded-lg bg-green-50 px-2 py-1 font-semibold text-green-700":"text-slate-500"}>{status(p)}</span></td><td className="p-3"><div className="flex flex-wrap gap-2"><button className={button} onClick={()=>edit(p)}>Editar</button><button className={button} onClick={()=>edit(p,true)}>Duplicar</button><button className={button} disabled={saving} onClick={()=>void toggle(p)}>{p.active?"Pausar":"Habilitar"}</button></div></td></tr>)}</tbody></table></div>}
    </section>
    {opened&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3"><section role="dialog" aria-modal="true" aria-label={editing?"Editar promoción":"Nueva promoción"} className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
      <div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-bold">{editing?"Editar promoción":"Nueva promoción"}</h2><button className={button} disabled={saving} onClick={()=>setOpened(false)}>Cerrar</button></div>
      {error&&<p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}
      <form onSubmit={save} className="space-y-4">
       <label className="block text-sm font-medium">Nombre<input className={field} maxLength={120} required value={form.name} onChange={e=>change({name:e.target.value})}/></label>
       <label className="block text-sm font-medium">Aplicar a<select className={field} value={form.scope} onChange={e=>{const scope=e.target.value as Scope;change({scope,kind:scope==="bundle"?"bundle":"percent",min_quantity:"1",value:""});}}>{scopes.map(s=><option key={s} value={s}>{s==="product"?"Un producto":s==="cart"?"Toda la venta":"Paquete de productos"}</option>)}</select></label>
       <label className="block text-sm font-medium">Tipo de promoción<select className={field} value={form.kind} onChange={e=>change({kind:e.target.value as Kind,value:"",min_quantity:"1"})}>{(form.scope==="bundle"?["bundle"]:form.scope==="cart"?["percent","fixed"]:["percent","fixed","group_price","wholesale","buy_pay"]).map(k=><option key={k} value={k}>{kindLabel[k as Kind]}</option>)}</select></label>
       {form.scope==="product"&&<label className="block text-sm font-medium">Producto<select className={field} required value={form.product_id} onChange={e=>change({product_id:e.target.value})}><option value="">Seleccionar…</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} — {money(p.sale_price)}</option>)}</select>{selected&&<span className="mt-1 block text-xs text-slate-500">Precio normal: {money(selected.sale_price)} · Costo: {money(selected.cost_price)}</span>}</label>}
       {form.scope==="bundle"&&<div className="space-y-2"><p className="text-sm font-medium">Productos del paquete</p>{form.requirements.map((r,i)=><div key={i} className="grid grid-cols-[1fr_80px_auto] gap-2"><select aria-label={"Producto "+(i+1)} required className={field} value={r.product_id} onChange={e=>change({requirements:form.requirements.map((x,j)=>j===i?{...x,product_id:e.target.value}:x)})}><option value="">Producto…</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><input aria-label={"Cantidad "+(i+1)} type="number" min={1} max={999999} step={1} required className={field} value={r.quantity} onChange={e=>change({requirements:form.requirements.map((x,j)=>j===i?{...x,quantity:Number(e.target.value)}:x)})}/><button type="button" className={button} disabled={form.requirements.length<=2} onClick={()=>change({requirements:form.requirements.filter((_,j)=>j!==i)})}>Quitar</button></div>)}<button type="button" className={button} disabled={form.requirements.length>=30} onClick={()=>change({requirements:[...form.requirements,{product_id:"",quantity:1}]})}>+ Agregar producto</button></div>}
       <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{form.scope!=="bundle"&&<label className="block text-sm font-medium">{form.kind==="buy_pay"?"Compra (piezas)":form.kind==="group_price"?"Piezas por grupo":"Cantidad mínima de piezas"}<input className={field} required type="number" min={1} max={100000} step={1} value={form.min_quantity} onChange={e=>change({min_quantity:e.target.value})}/></label>}
       <label className="block text-sm font-medium">{form.kind==="percent"?"Descuento (%)":form.kind==="buy_pay"?"Paga (piezas)":form.kind==="fixed"?(form.scope==="product"?"Descuento por pieza ($)":"Descuento por venta ($)"):form.kind==="wholesale"?"Precio unitario ($)":"Precio del grupo o paquete ($)"}<input className={field} type="number" required min={form.kind==="buy_pay"?1:0.01} max={form.kind==="percent"?100:99999999} step={form.kind==="buy_pay"?1:0.01} value={form.value} onChange={e=>change({value:e.target.value})}/></label></div>
       <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Inicio (vacío = ahora)<input className={field} type="datetime-local" value={form.starts_at} onChange={e=>change({starts_at:e.target.value})}/></label><label className="block text-sm font-medium">Fin (opcional)<input className={field} type="datetime-local" value={form.ends_at} onChange={e=>change({ends_at:e.target.value})}/></label></div>
       <p className="text-xs text-slate-500">Las fechas se interpretan según la hora local de este dispositivo.</p>
       <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={form.active} onChange={e=>change({active:e.target.checked})}/> Habilitar aplicación automática</label>
       <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">La regla se valida en caja. Si el precio especial no genera ahorro o baja del costo, no se aplica.</p>
       <button disabled={saving} className="w-full rounded-xl bg-green-600 px-5 py-3 font-semibold text-white disabled:opacity-50">{saving?"Guardando…":"Guardar promoción"}</button>
      </form>
    </section></div>}
   </div>
 </main>;
}
