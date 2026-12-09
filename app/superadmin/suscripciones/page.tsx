"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useAuth} from "@/context/AuthContext";
import {supabase} from "@/lib/supabase";
type Business={id:string;name:string;active:boolean};
type Subscription={plan_name:string;status:string;trial_ends_at:string|null;current_period_ends_at:string|null};
type Row={business:Business;subscription:Subscription|null;error:boolean};
const labels:Record<string,string>={active:"Activo",trialing:"En prueba",past_due:"Pago pendiente",cancelled:"Cancelado"};
const date=(value:string|null|undefined)=>value?new Date(value).toLocaleDateString("es-MX",{timeZone:"America/Mexico_City"}):"—";
export default function SubscriptionsPage(){
 const router=useRouter();const {cargando,esPlatformAdmin}=useAuth();
 const [businesses,setBusinesses]=useState<Business[]>([]);const [rows,setRows]=useState<Row[]>([]);
 const [search,setSearch]=useState("");const [page,setPage]=useState(1);const [revision,setRevision]=useState(0);
 const [loading,setLoading]=useState(true);const [listLoading,setListLoading]=useState(true);const [error,setError]=useState("");
 useEffect(()=>{if(cargando)return;if(!esPlatformAdmin){router.replace("/");return;}let current=true;
  setListLoading(true);setError("");
  void (async()=>{try{const r=await supabase.rpc("get_platform_businesses");if(r.error)throw r.error;if(current)setBusinesses((r.data??[]) as Business[]);}catch{if(current){setBusinesses([]);setError("No se pudo consultar el directorio.");}}finally{if(current)setListLoading(false);}})();
  return()=>{current=false;};},[cargando,esPlatformAdmin,router,revision]);
 const filtered=businesses.filter(b=>b.name.toLocaleLowerCase("es-MX").includes(search.trim().toLocaleLowerCase("es-MX")));
 const size=20,last=Math.max(1,Math.ceil(filtered.length/size)),currentPage=Math.min(page,last);
 const ids=filtered.slice((currentPage-1)*size,currentPage*size).map(b=>b.id).join(",");
 useEffect(()=>{if(cargando||!esPlatformAdmin||listLoading)return;let current=true;setLoading(true);setRows([]);
  const selected=ids?ids.split(","):[];
  void Promise.all(selected.map(async id=>{const business=businesses.find(b=>b.id===id)!;try{const r=await supabase.rpc("get_platform_business_subscription",{target_business_id:id});return {business,subscription:r.error?null:(r.data?.[0]??null) as Subscription|null,error:!!r.error};}catch{return {business,subscription:null,error:true};}})).then(result=>{if(current){setRows(result);setLoading(false);}});
  return()=>{current=false;};},[ids,businesses,cargando,esPlatformAdmin,listLoading,revision]);
 if(cargando||!esPlatformAdmin)return null;
 return <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6"><div className="mx-auto max-w-7xl space-y-4">
  <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-slate-900">Suscripciones</h1><p className="mt-1 text-sm text-slate-500">Planes, estado y fechas registradas de cada negocio.</p></div><button type="button" disabled={listLoading||loading} onClick={()=>setRevision(v=>v+1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50">↻ Actualizar</button></header>
  <div className="rounded-xl border border-slate-200 bg-white"><div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3"><input type="search" aria-label="Buscar negocio" placeholder="Buscar negocio" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"/><Link href="/superadmin/analitica" className="text-sm font-semibold text-emerald-700 hover:underline">Ver indicadores financieros →</Link></div>
  {error?<p role="alert" className="p-4 text-red-700">{error}</p>:listLoading||loading?<p role="status" className="p-4 text-slate-500">Consultando suscripciones…</p>:rows.length===0?<p className="p-4 text-slate-500">No hay negocios con estos criterios.</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Negocio","Plan","Estado de suscripción","Fin de prueba registrado","Fin de periodo","Acciones"].map(h=><th key={h} className="whitespace-nowrap px-3 py-2">{h}</th>)}</tr></thead><tbody>{rows.map(({business,subscription:s,error})=><tr key={business.id} className="border-t border-slate-100"><td className="px-3 py-2 font-semibold text-slate-900">{business.name}</td><td className="px-3 py-2">{s?.plan_name??"—"}</td><td className="px-3 py-2"><span className={error?"text-red-700":s?.status==="past_due"?"text-amber-700":s?.status==="active"?"text-green-700":"text-slate-500"}>{error?"No disponible":s?labels[s.status]??s.status:"Sin suscripción registrada"}</span></td><td className="whitespace-nowrap px-3 py-2 text-slate-500">{date(s?.trial_ends_at)}</td><td className="whitespace-nowrap px-3 py-2 text-slate-500">{date(s?.current_period_ends_at)}</td><td className="px-3 py-2"><Link href={"/superadmin/negocios/"+business.id} className="whitespace-nowrap font-semibold text-emerald-700 hover:underline">Ver detalle →</Link></td></tr>)}</tbody></table></div>}
  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2 text-xs text-slate-500"><span>{filtered.length} negocios</span>{last>1&&<div className="flex items-center gap-2"><button type="button" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40">Anterior</button><span>{currentPage} / {last}</span><button type="button" disabled={currentPage>=last} onClick={()=>setPage(currentPage+1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40">Siguiente</button></div>}</div></div>
  <details className="text-xs text-slate-500"><summary className="cursor-pointer">Acerca de los estados</summary><p className="mt-1">El estado de suscripción no equivale necesariamente a un cobro confirmado. Las fechas solo muestran los datos registrados en la suscripción. Los cambios de plan siguen disponibles en el detalle del negocio; esta vista no ejecuta cobros ni cancelaciones.</p></details>
 </div></main>;
}
