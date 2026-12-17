"use client";

import {useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabase";
import CrmModal from "./CrmModal";

type CatalogView="cards"|"list";
const catalogViewKey="mybusiness.crm.catalog.view";
const availability=["Disponible","Sobre pedido","Importación","Sin disponibilidad"] as const;
type PriceField="precio"|"precioSinIva";
type Draft={nombre:string;marca:string;modelo:string;tipo:string;precio:string;precioSinIva:string;iva_tasa:number;sku:string;categoria:string;descripcion:string;disponibilidad:string;activo:boolean};
type Item=Omit<Draft,"precio"|"precioSinIva">&{id:string;precio:number;updated_at:string;campos:Record<string,string>};
export type CatalogLine={id:string;nombre:string;precio:number;cantidad:number};
const empty:Draft={nombre:"",marca:"",modelo:"",tipo:"Producto",precio:"",precioSinIva:"",iva_tasa:16,sku:"",categoria:"",descripcion:"",disponibilidad:"Disponible",activo:true};
const field="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50";
const btn="rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50";
const primary="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const money=(n:number)=>n.toLocaleString("es-MX",{style:"currency",currency:"MXN"});
const validPrice = (value:string) => /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) && Number(value) <= 999999999999.99;
function groupPrice(value:string){
 const [whole,fraction]=value.split(".");
 const grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,",");
 return fraction===undefined?grouped:grouped+"."+fraction;
}

// Work in integer cents and split the ratio to avoid floating-point rounding at half cents.
function convertPrice(value:string,rate:number,source:PriceField):string{
 if(!validPrice(value))return "";
 const [whole,fraction=""]=value.split(".");
 const cents=Number(whole)*100+Number(fraction.padEnd(2,"0"));
 const numerator=source==="precioSinIva"?100+rate:100;
 const denominator=source==="precioSinIva"?100:100+rate;
 const converted=Math.floor(cents/denominator)*numerator+
  Math.floor(((cents%denominator)*numerator+denominator/2)/denominator);
 if(converted>99999999999999)return "";
 return (converted/100).toFixed(2);
}
function pricePair(source:PriceField,value:string,rate:number):Pick<Draft,"precio"|"precioSinIva">{
 const other=convertPrice(value,rate,source);
 return source==="precio"?{precio:value,precioSinIva:other}:{precio:other,precioSinIva:value};
}
function draftFromItem(item:Item):Draft{
 return {...item,...pricePair("precio",Number(item.precio).toFixed(2),item.iva_tasa)};
}

export const catalogTotal=(lines:CatalogLine[])=>lines.reduce((sum,l)=>sum+Math.round(Number(l.precio)*100)*l.cantidad,0)/100;

function useCatalog(businessId:string){
 const [items,setItems]=useState<Item[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState(""),[revision,setRevision]=useState(0);
 useEffect(()=>{
  let current=true;
  setBusy(true);setError("");setItems([]);
  async function load(){
   const all:Item[]=[];
   let last="";
   for(;;){
    let query=supabase.from("crm_catalogo").select("id,nombre,marca,modelo,sku,tipo,categoria,descripcion,precio,iva_tasa,disponibilidad,activo,campos,updated_at").eq("business_id",businessId).order("id").limit(250);
    if(last)query=query.gt("id",last);
    const result=await query;
    if(!current)return;
    if(result.error)throw result.error;
    all.push(...result.data);
    if(result.data.length<250)break;
    last=result.data[result.data.length-1].id;
   }
   if(current)setItems(all.sort((a,b)=>a.nombre.localeCompare(b.nombre,"es")));
  }
  load().catch(()=>{if(current)setError("No se pudo cargar el catálogo.");}).finally(()=>{if(current)setBusy(false);});
  return ()=>{current=false;};
 },[businessId,revision]);
 function addItem(item:Item){
  setItems(previous=>[...previous.filter(row=>row.id!==item.id),item].sort((a,b)=>a.nombre.localeCompare(b.nombre,"es")));
 }
 return {items,busy,error,addItem,reload:()=>setRevision(v=>v+1)};
}

function OpportunityPrice({price,rate}:{price:number;rate?:number}){
 const final=Number(price);
 const base=rate!==undefined&&[0,8,16].includes(rate)?convertPrice(final.toFixed(2),rate,"precio"):"";
 return <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums"><span className="font-semibold text-slate-900">{money(final)}</span>{base!==""&&<span className="text-[11px] font-normal text-slate-500" title={"Calculado con la tasa de IVA actual del catálogo ("+rate+"%)"}>{money(Number(base))} sin IVA</span>}</span>;
}

export function OpportunityEstimate({businessId,lines,setLines,amount,setAmount,disabled,original=[]}:{
 businessId:string;lines:CatalogLine[];setLines:(lines:CatalogLine[])=>void;amount:string;setAmount:(s:string)=>void;disabled:boolean;original?:CatalogLine[];
}){
 const {items,busy,error,reload}=useCatalog(businessId);
 const [pickerOpen,setPickerOpen]=useState(false),[query,setQuery]=useState("");
 const [editingAmount,setEditingAmount]=useState(false);
 function changeAmount(input:HTMLInputElement){
  const raw=input.value.trim().replace(/^\$\s*/,"").replace(/,/g,"");
  if(!/^\d*(?:\.\d{0,2})?$/.test(raw))return;
  const offset=input.value.slice(0,input.selectionStart??input.value.length).replace(/[$,\s]/g,"").length;
  const formatted=raw?"$"+groupPrice(raw):"";
  let caret=formatted?1:0,consumed=0;
  while(caret<formatted.length&&consumed<offset){if(formatted[caret]!==",")consumed++;caret++;}
  input.value=formatted;input.setSelectionRange(caret,caret);setAmount(raw);
 }
 const pickerRef=useRef<HTMLDivElement>(null);
 const triggerRef=useRef<HTMLButtonElement>(null);
 const searchRef=useRef<HTMLInputElement>(null);
 const pickerDisabled=disabled||busy||!!error;
 const available=items.filter(i=>i.activo&&!lines.some(l=>l.id===i.id));
 const filtered=available.filter(i=>[i.nombre,i.sku,i.marca,i.modelo].filter(Boolean).join(" ").toLocaleLowerCase("es").includes(query.trim().toLocaleLowerCase("es")));
 useEffect(()=>{
  if(!pickerOpen||pickerDisabled)return;
  searchRef.current?.focus();
  function outside(e:PointerEvent){if(e.target instanceof Node&&!pickerRef.current?.contains(e.target))setPickerOpen(false);}
  document.addEventListener("pointerdown",outside);
  return ()=>document.removeEventListener("pointerdown",outside);
 },[pickerOpen,pickerDisabled]);
 function change(next:CatalogLine[]){setLines(next);setAmount(String(catalogTotal(next)));}
 function choose(item:Item){
  if(pickerDisabled||lines.some(l=>l.id===item.id))return;
  const snapshot=original.find(line=>line.id===item.id);
  change([...lines,{id:item.id,nombre:snapshot?.nombre??item.nombre,precio:snapshot?.precio??item.precio,cantidad:1}]);
  setPickerOpen(false);triggerRef.current?.focus();
 }
 return <div className="space-y-3">
  <div className="grid items-start gap-3 sm:grid-cols-2">
   <div ref={pickerRef} className="min-w-0" onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setPickerOpen(false);}} onKeyDown={e=>{if(e.key==="Escape"&&pickerOpen){e.preventDefault();e.stopPropagation();setPickerOpen(false);triggerRef.current?.focus();}}}>
    <span className="block text-sm font-semibold">Productos o servicios de interés</span>
    <button ref={triggerRef} type="button" disabled={pickerDisabled} aria-label="Agregar productos o servicios del catálogo" aria-expanded={pickerOpen&&!pickerDisabled} className={field+" flex items-center justify-between gap-2 text-left"} onClick={()=>{setQuery("");setPickerOpen(v=>!v);}}>
     <span>{busy?"Cargando catálogo…":"Agregar del catálogo"}</span><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    {pickerOpen&&!pickerDisabled&&<div className="mt-1 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
     <input ref={searchRef} type="search" aria-label="Buscar producto o servicio" placeholder="Buscar en el catálogo…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(filtered.length===1)choose(filtered[0]);}}} className={field+" !mt-0"}/>
     <ul aria-label="Productos y servicios disponibles" className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto overscroll-contain">
      {filtered.map(item=><li key={item.id}><button type="button" onClick={()=>choose(item)} className="block w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-emerald-50 focus-visible:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-600">
       <span className="block break-words font-medium">{item.nombre}{item.sku&&<span className="font-normal text-slate-500"> · {item.sku}</span>}</span>
       <OpportunityPrice price={original.find(line=>line.id===item.id)?.precio??item.precio} rate={item.iva_tasa}/>
      </button></li>)}
      {!filtered.length&&<li className="px-2 py-3 text-xs text-slate-500">{available.length?"Sin coincidencias.":"No hay más productos o servicios disponibles."}</li>}
     </ul>
    </div>}
   </div>
   <label className="block text-sm font-semibold">Valor estimado (MXN)<input type="text" inputMode="decimal" required pattern={"\\$?(?:[0-9,]+(?:\\.[0-9]{0,2})?|\\.[0-9]{1,2})"} placeholder="$0.00" readOnly={lines.length>0} disabled={disabled} value={amount!==""?(!editingAmount||lines.length>0)&&Number.isFinite(Number(amount))?money(Number(amount)):"$"+groupPrice(amount):""} onFocus={()=>setEditingAmount(true)} onBlur={()=>setEditingAmount(false)} onChange={e=>changeAmount(e.currentTarget)} className={field+" read-only:bg-slate-50 tabular-nums"}/></label>
  </div>
  {error&&<p role="alert">{error} <button type="button" className="underline" onClick={reload}>Reintentar</button></p>}
  {!busy&&!error&&!items.some(i=>i.activo)&&<p className="text-xs text-slate-600">Añade productos o servicios en la pestaña Catálogo para seleccionarlos aquí.</p>}
  {lines.length>0?<div className="overflow-x-auto rounded-xl border border-slate-200">
   <table className="w-full min-w-[540px] border-collapse text-left text-sm">
    <thead className="bg-slate-50 text-xs text-slate-500"><tr><th scope="col" className="px-3 py-2 font-semibold">Producto / servicio</th><th scope="col" className="px-3 py-2 font-semibold">Precio unitario</th><th scope="col" className="w-24 px-3 py-2 font-semibold">Cantidad</th><th scope="col" className="px-3 py-2 text-right font-semibold">Importe</th><th scope="col" className="w-16 px-3 py-2"><span className="sr-only">Acciones</span></th></tr></thead>
    <tbody className="divide-y divide-slate-200">
     {lines.map((line,index)=><tr key={line.id}>
      <td className="min-w-36 px-3 py-2 font-semibold">{line.nombre}</td>
      <td className="px-3 py-2 text-xs tabular-nums"><OpportunityPrice price={line.precio} rate={items.find(item=>item.id===line.id)?.iva_tasa}/></td>
      <td className="px-3 py-2"><input aria-label={"Cantidad de "+line.nombre} type="number" min="1" max="2147483647" step="1" required disabled={disabled} value={line.cantidad||""} className={field+" !mt-0 min-w-16 max-w-24"} onChange={e=>change(lines.map((l,i)=>i===index?{...l,cantidad:Number(e.target.value)}:l))}/></td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{money(catalogTotal([line]))}</td>
      <td className="px-3 py-2 text-right"><button type="button" disabled={disabled} aria-label={"Quitar "+line.nombre} title={"Quitar "+line.nombre} onClick={()=>change(lines.filter(l=>l.id!==line.id))} className="rounded-lg px-3 py-2 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50">×</button></td>
     </tr>)}
    </tbody>
    <tfoot className="border-t border-slate-200 bg-slate-50"><tr><th scope="row" colSpan={3} className="px-3 py-3 text-right text-sm font-semibold">Total de partidas (MXN)</th><td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums">{money(catalogTotal(lines))}</td><td/></tr></tfoot>
   </table>
  </div>:<p className="rounded-xl border border-dashed border-slate-200 px-3 py-5 text-center text-sm text-slate-500">Aún no hay productos o servicios en esta oportunidad.</p>}
 </div>;
}

export default function ProductCatalog({businessId,readOnly}:{businessId:string;readOnly:boolean}){
 const {items,busy,error,addItem,reload}=useCatalog(businessId);
 const [query,setQuery]=useState(""),[category,setCategory]=useState(""),[status,setStatus]=useState(""),[archived,setArchived]=useState(false),[page,setPage]=useState(1);
 const [sortOrder,setSortOrder]=useState("name");
 const [view,setView]=useState<CatalogView>("cards");
 useEffect(()=>{
  try{
   const saved=window.localStorage.getItem(catalogViewKey);
   if(saved==="cards"||saved==="list")setView(saved);
  }catch{/* The catalog remains usable when browser storage is unavailable. */}
 },[]);
 function toggleView(){
  const next=view==="cards"?"list":"cards";
  setView(next);
  try{window.localStorage.setItem(catalogViewKey,next);}catch{/* Keep the current view even without storage. */}
 }
 const [highlightId,setHighlightId]=useState<string|null>(null);
 const [creating,setCreating]=useState(false);
 useEffect(()=>{
  if(!highlightId)return;
  const timer=window.setTimeout(()=>setHighlightId(null),4000);
  return ()=>window.clearTimeout(timer);
 },[highlightId]);
 const [editingPrice,setEditingPrice]=useState<PriceField|null>(null);
 const lastPriceSource=useRef<PriceField>("precioSinIva");
 const [opened,setOpened]=useState(false),[editing,setEditing]=useState<Item|null>(null),[draft,setDraft]=useState<Draft>(empty);
 const [fields,setFields]=useState<{name:string;value:string}[]>([]),[saving,setSaving]=useState(false),[problem,setProblem]=useState("");
 const categories=[...new Set(items.map(i=>i.categoria).filter(Boolean))].sort();
 const names=[...new Set(items.flatMap(i=>Object.keys(i.campos)))].sort();
 const search=query.trim().toLocaleLowerCase("es");
 const filtered=items.filter(i=>i.activo!==archived&&(!category||category===i.categoria)&&(!status||status===i.disponibilidad)&&[i.nombre,i.sku,i.categoria].some(v=>v.toLocaleLowerCase("es").includes(search)));
 if(sortOrder==="price")filtered.sort((a,b)=>a.precio-b.precio);
 const highlighted=items.find(item=>item.id===highlightId);
 if(highlighted){
  const index=filtered.findIndex(item=>item.id===highlightId);
  if(index>=0)filtered.splice(index,1);
  filtered.unshift(highlighted);
 }
 const pages=Math.max(1,Math.ceil(filtered.length/24)),current=Math.min(page,pages);
 const [photo,setPhoto]=useState<File|null>(null),[urls,setUrls]=useState<Record<string,string>>({});
 const [photoRevision,setPhotoRevision]=useState(0);
 const removingPhoto=useRef(false);
 const imageGeneration=useRef(0);
 const visibleItems=filtered.slice((current-1)*24,current*24);
 const paths=visibleItems.map(i=>businessId+"/"+i.id).join(",");
 useEffect(()=>{
  let live=true;
  async function images(){
   const generation=imageGeneration.current;
   if(!paths){if(live)setUrls({});return;}
   const files=await supabase.rpc("crm_catalogo_fotos",{rutas:paths.split(",")});
   if(!live||generation!==imageGeneration.current)return;
   if(files.error||!files.data?.length){setUrls({});return;}
   const signed=await supabase.storage.from("crm-catalogo").createSignedUrls(files.data,3600);
   if(live&&generation===imageGeneration.current)setUrls(Object.fromEntries((signed.data||[]).filter(f=>f.path&&f.signedUrl).map(f=>[f.path,f.signedUrl])));
  }
  const refresh=()=>{void images().catch(()=>{if(live)setUrls({});});};
  refresh();const timer=setInterval(refresh,3000000);
  return ()=>{live=false;clearInterval(timer);};
 },[paths,items,photoRevision]);
 function open(item:Item|null){
  setCreating(item===null);
  setEditingPrice(null);
  lastPriceSource.current=item?"precio":"precioSinIva";
  setPhoto(null);setEditing(item);setDraft(item?draftFromItem(item):{...empty});setFields(Object.entries(item?.campos||{}).map(([name,value])=>({name,value})));setProblem("");setOpened(true);
 }
 function update(key:keyof Draft,value:string|boolean){setDraft(old=>({...old,[key]:value}));}
 function updatePrice(source:PriceField,input:HTMLInputElement){
  const raw=input.value.trim().replace(/^\$\s*/,"").replace(/,/g,"");
  if(!/^\d*(?:\.\d{0,2})?$/.test(raw))return;
  const offset=input.value.slice(0,input.selectionStart??input.value.length).replace(/[$,\s]/g,"").length;
  const formatted=groupPrice(raw);
  let caret=0,consumed=0;
  while(caret<formatted.length&&consumed<offset){
   if(formatted[caret]!==",")consumed++;
   caret++;
  }
  input.value=formatted;
  input.setSelectionRange(caret,caret);
  lastPriceSource.current=source;
  setDraft(old=>({...old,...pricePair(source,raw,old.iva_tasa)}));
 }
 function updateIva(rate:number){
  const source=lastPriceSource.current;
  setDraft(old=>({...old,iva_tasa:rate,...pricePair(source,old[source],rate)}));
 }
 const initialDraft:Draft=editing?draftFromItem(editing):empty;
 const initialFields=Object.entries(editing?.campos||{}).map(([name,value])=>({name,value}));
 const catalogDirty=photo!==null||
  (Object.keys(empty) as (keyof Draft)[]).some(key=>draft[key]!==initialDraft[key])||
  JSON.stringify(fields)!==JSON.stringify(initialFields);
 async function save(e:React.FormEvent){
  e.preventDefault();if(saving||readOnly)return;
  if(photo&&(!["image/jpeg","image/png","image/webp"].includes(photo.type)||photo.size>2097152)){setProblem("Elige una foto JPG, PNG o WebP de hasta 2 MB.");return;}
  const specs=fields.filter(f=>f.name.trim()||f.value.trim());
  if(specs.some(f=>!f.name.trim()||!f.value.trim())||new Set(specs.map(f=>f.name.trim().toLowerCase())).size!==specs.length){setProblem("Cada campo personalizado necesita un nombre único y un valor.");return;}
  if(!draft.nombre.trim()||!validPrice(draft.precio)||!validPrice(draft.precioSinIva)||![0,8,16].includes(draft.iva_tasa)){setProblem("Revisa el nombre, los precios y el IVA. Ambos precios deben estar dentro del importe permitido.");return;}
  setSaving(true);setProblem("");
  const data={nombre:draft.nombre.trim(),marca:draft.marca.trim(),modelo:draft.modelo.trim(),tipo:draft.tipo,precio:Number(draft.precio),iva_tasa:draft.iva_tasa,sku:draft.sku.trim(),categoria:draft.categoria.trim(),descripcion:draft.descripcion.trim(),disponibilidad:draft.disponibilidad,activo:draft.activo,campos:Object.fromEntries(specs.map(f=>[f.name.trim(),f.value.trim()]))};
  try{
   const table=supabase.from("crm_catalogo");
   const mutation=editing?table.update(data).eq("id",editing.id).eq("business_id",businessId).eq("updated_at",editing.updated_at):table.insert({...data,business_id:businessId});
   const r=await mutation.select("id,updated_at").maybeSingle();
   if(r.error){setProblem(r.error.code==="23505"?"Ese SKU ya está registrado.":r.error.message);return;}
   if(!r.data){setProblem("El artículo cambió. Cierra la ficha y vuelve a abrirla.");reload();return;}
   if(photo){
    const savedItem={...data,...r.data};
    setEditing(savedItem);
    try{
     const uploaded=await supabase.storage.from("crm-catalogo").upload(businessId+"/"+savedItem.id,photo,{upsert:true,contentType:photo.type,cacheControl:"0"});
     if(uploaded.error)throw uploaded.error;
    }catch{setProblem("La ficha se guardó. Vuelve a intentar guardar la foto.");reload();return;}
   }
   if(creating){
    addItem({...data,...r.data});
    setPage(1);
    setHighlightId(r.data.id);
   }else reload();
   setOpened(false);
  }catch{setProblem("No se pudo confirmar el guardado. Revisa el catálogo antes de reintentar.");}finally{setSaving(false);}
 }
 async function removePhoto(){
  if(!editing||readOnly||saving||removingPhoto.current)return;
  const path=businessId+"/"+editing.id;
  if(!urls[path])return;
  if(!window.confirm("¿Eliminar la foto principal de «"+editing.nombre+"»? El producto y sus demás datos se conservarán."))return;
  removingPhoto.current=true;
  setSaving(true);
  setProblem("");
  try{
   const result=await supabase.storage.from("crm-catalogo").remove([path]);
   if(result.error||!result.data?.length)throw new Error("No se confirmó la eliminación de la foto.");
   imageGeneration.current++;
   setUrls(previous=>{
    const next={...previous};
    delete next[path];
    return next;
   });
  }catch{
   setProblem("No se pudo confirmar la eliminación de la foto. Revisa si sigue disponible antes de volver a intentarlo.");
  }finally{
   setPhotoRevision(value=>value+1);
   removingPhoto.current=false;
   setSaving(false);
  }
 }
 async function removeItem(){
  if (!editing || readOnly || saving) return;
  if (!window.confirm("¿Eliminar «"+editing.nombre+"» del catálogo?")) return;
  setSaving(true);
  setProblem("");
  try {
   const result = await supabase.rpc("crm_catalogo_eliminar", {
    articulo: editing.id, version_esperada: editing.updated_at,
   });
   if (result.error) throw result.error;
   if (!result.data) {
    setProblem("No se pudo eliminar. Actualiza la ficha y verifica tu acceso.");
    reload();
    return;
   }
   setOpened(false);
   reload();
  } catch {
   setProblem("No se pudo confirmar la eliminación. Revisa el catálogo antes de reintentar.");
  } finally {
   setSaving(false);
  }
 }
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <h2 className="min-w-0 text-xl font-bold">Catálogo de productos y servicios</h2>
   <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
    <button type="button" onClick={toggleView} aria-label={view==="cards"?"Cambiar a vista de lista":"Cambiar a vista de tarjetas"} title={view==="cards"?"Vista de lista":"Vista de tarjetas"} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-emerald-600 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
     <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {view==="cards"?<><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/></>:<><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>}
     </svg>
    </button>
    <button type="button" disabled={readOnly} className={primary+" shrink-0"} onClick={()=>open(null)}>+ Nuevo producto o servicio</button>
   </div>
  </div>
  <div className="flex flex-wrap items-center gap-2">
   <input type="search" aria-label="Buscar en el catálogo" placeholder="Buscar por nombre, SKU o categoría" className="min-w-0 grow basis-48 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/>
   <select aria-label="Categoría" className={btn+" border-slate-200 bg-white"} value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}><option value="">Todas las categorías</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
   <select aria-label="Disponibilidad" className={btn+" border-slate-200 bg-white"} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">Toda disponibilidad</option>{availability.map(a=><option key={a}>{a}</option>)}</select>
   <select aria-label="Ordenar catálogo" className={btn+" border-slate-200 bg-white"} value={sortOrder} onChange={e=>{setSortOrder(e.target.value);setPage(1);}}>
    <option value="name">Nombre (A–Z)</option>
    <option value="price">Precio de menor a mayor</option>
   </select>
   <div className="flex max-w-full flex-wrap items-center gap-2">
    <label className="text-sm"><input type="checkbox" checked={archived} onChange={e=>{setArchived(e.target.checked);setPage(1);}}/> Archivados</label>
   </div>
  </div>
  {busy?<p>Cargando catálogo…</p>:error?<p role="alert">{error} <button onClick={reload}>Reintentar</button></p>:!filtered.length?<div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-200 px-5 py-12 text-center"><div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-emerald-700"><svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10"/></svg></div><h3 className="font-semibold">{items.length?"Sin coincidencias":archived?"No hay productos archivados":"Crea tu primer producto o servicio"}</h3><p className="max-w-md text-sm text-slate-500">{items.length?"Prueba con otros filtros o términos de búsqueda.":archived?"Los productos que archives aparecerán aquí.":"Organiza tu oferta comercial y agrega productos a tus oportunidades."}</p>{!items.length&&!archived&&!readOnly&&<button type="button" className={primary} onClick={()=>open(null)}>+ Agregar producto o servicio</button>}</div>:
   view==="list"?<div className="@container space-y-2">
    <div aria-hidden="true" className="hidden items-center gap-4 border border-transparent px-4 pb-1 text-xs font-semibold text-slate-500 @min-[760px]:flex">
     <span className="w-12 shrink-0"/>
     <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,2fr)_minmax(0,1.12fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,0.95fr)] items-center gap-4">
      <span>Producto o servicio</span><span className="text-center">Subtotal sin IVA</span><span className="text-center">IVA</span><span className="text-center">Total con IVA</span><span className="text-center">Disponibilidad</span>
     </div>
    </div>
    {visibleItems.map(i=>{
     const subtotal=Number(convertPrice(Number(i.precio).toFixed(2),i.iva_tasa,"precio"));
     const iva=(Math.round(Number(i.precio)*100)-Math.round(subtotal*100))/100;
     return <button key={i.id} type="button" onClick={()=>open(i)} className={"flex w-full min-w-0 items-center gap-3 rounded-xl border px-3 py-3 text-left shadow-sm @min-[760px]:gap-4 @min-[760px]:px-4 transition-colors hover:border-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 "+(i.id===highlightId?"bg-emerald-50 border-emerald-200":"border-slate-200")}>
     <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-50 text-slate-400">
      {urls[businessId+"/"+i.id]?<img loading="lazy" src={urls[businessId+"/"+i.id]} alt="" className="h-full w-full object-contain"/>:<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>}
     </span>
     <span className="grid min-w-0 flex-1 grid-cols-2 items-center gap-x-3 gap-y-3 @min-[760px]:grid-cols-[minmax(0,2fr)_minmax(0,1.12fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,0.95fr)] @min-[760px]:gap-x-4">
      <span className="col-span-2 min-w-0 @min-[760px]:col-span-1">
       <strong className="block break-words text-sm leading-snug">{i.nombre}</strong>
       <span className="block break-words text-xs text-slate-600">{[i.tipo,i.categoria,i.sku?"SKU "+i.sku:""].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="min-w-0 break-words text-sm tabular-nums @min-[760px]:text-center"><span className="mb-0.5 block text-xs text-slate-500 @min-[760px]:hidden">Subtotal sin IVA</span><span className="font-medium">{money(subtotal)}</span></span>
      <span className="min-w-0 break-words text-sm tabular-nums @min-[760px]:text-center"><span className="mb-0.5 block text-xs text-slate-500 @min-[760px]:hidden">IVA</span><span className="inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-0.5 @min-[760px]:justify-center"><span className="min-w-0 break-words font-medium">{money(iva)}</span><span className="shrink-0 text-[10px] font-normal text-slate-500">{i.iva_tasa}%</span></span></span>
      <span className="min-w-0 break-words font-semibold tabular-nums text-emerald-700 @min-[760px]:text-center"><span className="mb-0.5 block text-xs font-normal text-slate-500 @min-[760px]:hidden">Total con IVA</span>{money(i.precio)}</span>
      <span className="min-w-0 break-words text-sm text-slate-600 @min-[760px]:text-center"><span className="mb-0.5 block text-xs text-slate-500 @min-[760px]:hidden">Disponibilidad</span>{i.disponibilidad}</span>
     </span>
    </button>})}
   </div>:
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{visibleItems.map(i=><button key={i.id} type="button" onClick={()=>open(i)} className={"flex min-w-0 items-start gap-3 rounded-2xl border p-4 text-left shadow-sm transition-colors hover:border-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 "+(i.id===highlightId?"bg-emerald-50 border-emerald-200":"border-slate-200")}>
     <span className="flex h-20 w-20 shrink-0 self-center items-center justify-center overflow-hidden rounded-lg bg-slate-50 text-slate-400">
      {urls[businessId+"/"+i.id]?<img loading="lazy" src={urls[businessId+"/"+i.id]} alt="" className="h-full w-full object-contain"/>:<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>}
     </span>
    <span className="min-w-0 flex-1">
     <span className="block break-words text-xs text-slate-600">{[i.tipo,i.categoria].filter(Boolean).join(" · ")}</span><strong className="my-1 block break-words">{i.nombre}</strong>{i.sku&&<span className="block break-words text-xs">SKU {i.sku}</span>}
     <span className="mt-3 block break-words font-semibold"><span className="text-emerald-700">{money(i.precio)}</span> <span className="text-xs font-normal text-slate-600">IVA incl.</span></span><span className="block break-words text-sm text-slate-600">{i.disponibilidad}</span>
    </span>
   </button>)}</div>}
  {pages>1&&<div className="flex justify-between"><button disabled={current<=1} onClick={()=>setPage(current-1)}>Anterior</button>{current} / {pages}<button disabled={current>=pages} onClick={()=>setPage(current+1)}>Siguiente</button></div>}
  <CrmModal open={opened} busy={saving} title={editing?editing.nombre:"Nuevo producto o servicio"} onClose={()=>setOpened(false)} alert={problem} backdropDismiss={{dirty:catalogDirty}}
   afterCloseActions={!readOnly&&<button type="submit" form="catalog-item-form" disabled={saving} className={primary}>Guardar</button>}
   actions={!readOnly&&<>
    {editing&&<button type="button" aria-label={editing.tipo==="Servicio"?"Eliminar servicio":"Eliminar producto"} title={editing.tipo==="Servicio"?"Eliminar servicio":"Eliminar producto"} disabled={saving} onClick={()=>void removeItem()} className="inline-flex shrink-0 items-center justify-center rounded-xl border border-red-200 p-2.5 text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-50">
     <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6m4-6v6"/></svg>
    </button>}
   </>}>
   <form id="catalog-item-form" onSubmit={save}><fieldset disabled={saving||readOnly} className="grid gap-3 sm:grid-cols-2">
    <label className="sm:col-span-2">Nombre<input className={field} required maxLength={240} value={draft.nombre} onChange={e=>update("nombre",e.target.value)}/></label>
    {(["precioSinIva","precio"] as const).map(source=><label key={source}>{source==="precioSinIva"?"Precio sin IVA (MXN)":"Precio con IVA (MXN)"}
     <input className={field} required type="text" inputMode="decimal" placeholder="$0.00"
      value={editingPrice!==source&&validPrice(draft[source])?money(Number(draft[source])):groupPrice(draft[source])}
      onFocus={()=>setEditingPrice(source)} onBlur={()=>setEditingPrice(null)}
      onChange={e=>updatePrice(source,e.currentTarget)}/>
    </label>)}
    <label>IVA
     <select className={field} value={draft.iva_tasa} onChange={e=>updateIva(Number(e.target.value))}>
      <option value={16}>16%</option><option value={8}>8%</option><option value={0}>0%</option>
     </select>
    </label>
    <div>
     <span id="catalog-iva-total-label">Total del IVA (MXN)</span>
     <output aria-labelledby="catalog-iva-total-label" className="mt-1 block w-full select-none cursor-default rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
      {validPrice(draft.precio)&&validPrice(draft.precioSinIva)?money((Math.round(Number(draft.precio)*100)-Math.round(Number(draft.precioSinIva)*100))/100):<span className="text-slate-400">$0.00</span>}
     </output>
    </div>
    <label>Marca<input className={field} value={draft.marca} onChange={e=>update("marca",e.target.value)}/></label>
    <label>Modelo<input className={field} value={draft.modelo} onChange={e=>update("modelo",e.target.value)}/></label>
    <label>Tipo<select className={field} value={draft.tipo} onChange={e=>update("tipo",e.target.value)}><option>Producto</option><option>Servicio</option></select></label>
    <label>Disponibilidad<select className={field} value={draft.disponibilidad} onChange={e=>update("disponibilidad",e.target.value)}>{availability.map(a=><option key={a}>{a}</option>)}</select></label>
    {editing&&urls[businessId+"/"+editing.id]&&<div className="flex justify-center sm:col-span-2">
     <div className="relative max-w-full overflow-hidden rounded-xl">
      <img src={urls[businessId+"/"+editing.id]} alt={editing.nombre} className="block max-h-64 max-w-full object-contain"/>
      {!readOnly&&<button type="button" aria-label="Eliminar foto" title="Eliminar foto" disabled={saving} onClick={()=>void removePhoto()} className="absolute right-2 top-2 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-200 bg-white text-red-700 shadow-sm transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-50">
       <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6m4-6v6"/></svg>
      </button>}
     </div>
    </div>}
    {!readOnly&&<label className="sm:col-span-2">Foto principal (opcional, hasta 2 MB)<input type="file" accept="image/jpeg,image/png,image/webp" className={field} onChange={e=>setPhoto(e.target.files?.[0]||null)}/></label>}
    <label>SKU<input className={field} value={draft.sku} onChange={e=>update("sku",e.target.value)}/></label>
    <label>Categoría<input className={field} list="catalog-categories" value={draft.categoria} onChange={e=>update("categoria",e.target.value)}/></label>
    <datalist id="catalog-categories">{categories.map(c=><option key={c} value={c}/>)}</datalist>
    <label className="sm:col-span-2">Descripción<textarea className={field} value={draft.descripcion} onChange={e=>update("descripcion",e.target.value)}/></label>
    <div className="space-y-3 sm:col-span-2"><h3 className="font-semibold">Campos personalizados</h3>
     <datalist id="catalog-fields">{names.map(n=><option key={n} value={n}/>)}</datalist>
     {fields.map((f,index)=><div key={index} className="flex flex-wrap items-end gap-2">
      <label className="min-w-28 flex-1 text-sm">Campo<input className={field} list="catalog-fields" placeholder="Ej. Medidas o duración" value={f.name} onChange={e=>setFields(rows=>rows.map((r,i)=>i===index?{...r,name:e.target.value}:r))}/></label>
      <label className="min-w-28 flex-1 text-sm">Valor<input className={field} value={f.value} onChange={e=>setFields(rows=>rows.map((r,i)=>i===index?{...r,value:e.target.value}:r))}/></label>
      {!readOnly&&<button type="button" className={btn} onClick={()=>setFields(rows=>rows.filter((_,i)=>i!==index))}>Quitar</button>}
     </div>)}
     {!readOnly&&<button type="button" className={btn} onClick={()=>setFields(rows=>[...rows,{name:"",value:""}])}>+ Agregar campo</button>}
    </div>
    {editing&&<label><input type="checkbox" checked={draft.activo} onChange={e=>update("activo",e.target.checked)}/> Activo en el catálogo</label>}
   </fieldset></form>
  </CrmModal>
 </section>;
}
