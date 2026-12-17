"use client";
import {useDisplayCache,SnapshotNotice} from "../components/DisplayCache";
import { Skeleton } from "../components/ui";

import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import DetalleVenta from "../components/DetalleVenta";
import { useAuth } from "@/context/AuthContext";
import { nombreRol } from "@/lib/roles";
import { useRouter } from "next/navigation";
import ActionIcon from "@/components/ActionIcon";
import SaleReconciliationPanel from "./SaleReconciliationPanel";
import ManualPaymentsPanel from "./ManualPaymentsPanel";
import FinancialIncidentsPanel from "./FinancialIncidentsPanel";
import { useReconciliationSummary } from "./useReconciliationSummary";
import { fetchAllPages } from "@/lib/pagination";
import { loadSaleItems,loadSalesPage,type SalesCursor } from "@/lib/pos-dashboard";

type Venta = {
  id: string;
  number: string;
  subtotal: number;
  discount: number;
  total: number;
  paid_amount: number;
  change_due: number;
  payment_method: "cash" | "card" | "transfer" | "payment_link" | "mixed";
  payment_parts?:import("@/lib/mixedPayments").PaymentParts|null;
  created_at: string;

  user_id: string | null;
  user_name: string | null;
  user_role: "admin" | "manager" | "cashier" | null;
};

type VentaItem = {
  id: string;
  sale_id: string;
  product_id: string | null;
  name: string;
  unit_price: number;
  unit_cost: number;
  quantity: number;
  subtotal: number;
  sale_unit: "piece" | "kg" | null;
};

type SucursalHistorial = {
  id: string;
  name: string;
  code: string | null;
  is_main: boolean;
  active: boolean;
};

export default function HistorialPage() {
const {
  negocio,
  perfil,
  sucursalActiva,
  cargandoSucursales,
  puedeAdministrar,
  sucursales,
  cambiarSucursal,
} = useAuth();
  const router=useRouter();
  const [tab,setTab]=useState<"history"|"reconciliation"|"bank"|"incidents">("history");
  const [reconcileRevision,setReconcileRevision]=useState(0);
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sucursalesHistorial, setSucursalesHistorial] =
  useState<SucursalHistorial[]>([]);
const [sucursalHistorialId, setSucursalHistorialId] =
  useState<string>("");
  const [ventaSeleccionada, setVentaSeleccionada] =
  useState<Venta | null>(null);
  const [itemsVenta, setItemsVenta] = useState<VentaItem[]>([]);

  const [branchRevision,setBranchRevision]=useState(0);
  const [cursors,setCursors]=useState<(SalesCursor|null)[]>([null]);
  const [hasMore,setHasMore]=useState(false);
  const [revision,setRevision]=useState(0);
  const [detailError,setDetailError]=useState("");
  const [detailLoading,setDetailLoading]=useState(false);
  const detailRequest=useRef(0);
  const cursor=cursors[cursors.length-1];
  const scopeKey=JSON.stringify([negocio?.id,perfil?.id]);
  const cache=useDisplayCache();
  const cacheKey="sales-history:"+JSON.stringify([sucursalHistorialId,cursor,revision]);
  const cachedPage=loading&&!error&&!cargandoSucursales&&sucursalHistorialId&&sucursalesHistorial.some(b=>b.id===sucursalHistorialId)?cache.get<{rows:Venta[];has_more:boolean}>(cacheKey):undefined;
  const displayVentas=cachedPage?.rows??ventas;
  const reconciliationBranch=!cargandoSucursales&&sucursalHistorialId&&sucursalesHistorial.some(b=>b.id===sucursalHistorialId&&b.active)&&sucursales.some(b=>b.id===sucursalHistorialId)?sucursalHistorialId:undefined;
  const summary=useReconciliationSummary(reconciliationBranch,scopeKey,reconcileRevision);
  function refreshReconciliation(){setReconcileRevision(v=>v+1);setRevision(v=>v+1);}
  function recoverOwnSale(){if(!reconciliationBranch)return;if(sucursalActiva?.id!==reconciliationBranch)cambiarSucursal(reconciliationBranch);router.push("/ventas");}
  useEffect(()=>{
    if(cargandoSucursales)return;
    let active=true;
    async function load(){
      setLoading(true);setError("");setSucursalHistorialId("");setSucursalesHistorial([]);setVentas([]);setCursors([null]);setHasMore(false);
      try{
        const {data,error}=await fetchAllPages((from,to)=>supabase.rpc("get_my_branches_history").order("id").range(from,to));
        if(error)throw error;
        if(!active)return;
        const branches=(data??[]) as SucursalHistorial[];
        setSucursalesHistorial(branches);
        const requestedBranch=new URLSearchParams(window.location.search).get("sucursal");
        const initial=branches.find(b=>b.id===(requestedBranch||sucursalActiva?.id))??branches.find(b=>b.is_main)??branches[0];
        setSucursalHistorialId(initial?.id??"");
        if(!initial)setLoading(false);
      }catch(e){if(active){setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron cargar las sucursales.");setLoading(false);}}
    }
    void load();return ()=>{active=false;};
  },[cargandoSucursales,scopeKey,sucursalActiva?.id,branchRevision]);
  useEffect(()=>{
    if(!sucursalHistorialId||cargandoSucursales)return;
    let active=true;
    async function load(){
      setLoading(true);setError("");setHasMore(false);setVentas([]);
      try{
        const page=await loadSalesPage<Venta>(sucursalHistorialId,cursor);
        if(active){cache.set(cacheKey,page);setVentas(page.rows);setHasMore(page.has_more); const id=new URLSearchParams(window.location.search).get("venta"); const target=page.rows.find(v=>v.id===id); if(target)void abrirVenta(target);}
      }catch(e){if(active){cache.delete(cacheKey);setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron cargar las ventas.");}}
      finally{if(active)setLoading(false);}
    }
    void load();return ()=>{active=false;};
  },[sucursalHistorialId,cursor,cargandoSucursales,scopeKey,revision,cache,cacheKey]);
  function cerrarDetalle(){detailRequest.current++;setVentaSeleccionada(null);setItemsVenta([]);setDetailLoading(false);setDetailError("");}
  useEffect(()=>{cerrarDetalle();},[sucursalHistorialId,scopeKey]);
  async function abrirVenta(venta:Venta){
    const request=++detailRequest.current;
    setDetailLoading(true);setDetailError("");setVentaSeleccionada(null);setItemsVenta([]);
    try{
      const items=await loadSaleItems(venta.id);
      if(request===detailRequest.current){setItemsVenta(items);setVentaSeleccionada(venta);}
    }catch(e){if(request===detailRequest.current)setDetailError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo cargar el detalle.");}
    finally{if(request===detailRequest.current)setDetailLoading(false);}
  }

  const formatoDinero = (cantidad: number) =>
    new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(cantidad);

  const formatoFecha = (fecha: string) =>
    new Intl.DateTimeFormat("es-MX", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(fecha));

  return (
    <main className="min-h-screen bg-slate-50 p-5 text-slate-900 md:p-10">
      <div className="mx-auto max-w-5xl">

        <div className="mb-8">
          <h1 className="text-3xl font-bold">
            Historial de ventas
          </h1>

          <p className="mt-2 text-slate-500">
            Consulta las ventas registradas y resuelve operaciones pendientes.
          </p>

<div className="mt-5">
  <label className="mb-2 block text-sm font-medium text-slate-700">
    Sucursal
  </label>

  <select
    value={sucursalHistorialId}
    onChange={e=>{cerrarDetalle();setVentas([]);setLoading(true);setCursors([null]);setSucursalHistorialId(e.target.value);}}
    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none focus:border-green-500 md:max-w-sm"
  >
    {sucursalesHistorial.map((sucursal) => (
      <option
        key={sucursal.id}
        value={sucursal.id}
      >
        {sucursal.name}
        {!sucursal.active ? " (Inactiva)" : ""}
      </option>
    ))}
  </select>
</div>

        </div>

        <div aria-label="Secciones de historial" className="mb-5 flex gap-5 overflow-x-auto border-b border-slate-200" >
          <button type="button" aria-pressed={tab==="history"} onClick={()=>setTab("history")} className={"flex shrink-0 items-center gap-2 border-b-2 px-1 pb-3 text-sm font-semibold "+(tab==="history"?"border-green-600 text-green-700":"border-transparent text-slate-500 hover:text-slate-900")}><ActionIcon name="receipt"/>Ventas registradas</button>
          <button type="button" aria-pressed={tab==="reconciliation"} disabled={cargandoSucursales||(!sucursalHistorialId&&loading)} onClick={()=>{cerrarDetalle();setTab("reconciliation");}} className={"flex shrink-0 items-center gap-2 border-b-2 px-1 pb-3 text-sm font-semibold disabled:opacity-50 "+(tab==="reconciliation"?"border-green-600 text-green-700":"border-transparent text-slate-500 hover:text-slate-900")}><ActionIcon name="clipboard-check"/>Conciliación {summary.data&&summary.data.total>0&&<span aria-label={summary.data.total+" pendientes"} className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{summary.data.total}</span>}</button>
          {(perfil?.role==="admin"||perfil?.role==="manager")&&<button type="button" aria-pressed={tab==="bank"} onClick={()=>{cerrarDetalle();setTab("bank");}} className={"shrink-0 border-b-2 px-1 pb-3 text-sm font-semibold "+(tab==="bank"?"border-green-600 text-green-700":"border-transparent text-slate-500")}>Pagos bancarios</button>}
          {(perfil?.role==="admin"||perfil?.role==="manager")&&<button type="button" aria-pressed={tab==="incidents"} onClick={()=>{cerrarDetalle();setTab("incidents");}} className={"shrink-0 border-b-2 px-1 pb-3 text-sm font-semibold "+(tab==="incidents"?"border-green-600 text-green-700":"border-transparent text-slate-500")}>Incidencias financieras</button>}
        </div>
        {tab==="incidents" ? ((perfil?.role==="admin"||perfil?.role==="manager")&&!cargandoSucursales&&sucursalHistorialId&&sucursalesHistorial.some(b=>b.id===sucursalHistorialId)?<FinancialIncidentsPanel key={scopeKey+sucursalHistorialId} branchId={sucursalHistorialId}/>:<p>Selecciona una sucursal autorizada.</p>) : tab==="bank" ? ((perfil?.role==="admin"||perfil?.role==="manager")&&sucursalHistorialId?<ManualPaymentsPanel key={scopeKey+sucursalHistorialId} branchId={sucursalHistorialId}/>:<p>Selecciona una sucursal autorizada.</p>) : tab==="reconciliation" ? (reconciliationBranch ? <SaleReconciliationPanel key={scopeKey+reconciliationBranch} branchId={reconciliationBranch} canSupervise={puedeAdministrar} summary={summary} revision={reconcileRevision} onRefresh={refreshReconciliation} onRecoverOwn={recoverOwnSale} formatoDinero={formatoDinero}/> : <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">{cargandoSucursales||!sucursalHistorialId?"Selecciona una sucursal para consultar la conciliación.":"La conciliación solo está disponible para sucursales activas y asignadas a tu usuario."}</div>) : <>
        {cachedPage&&<SnapshotNotice/>}
        {loading && !cachedPage && (
          <Skeleton label="Cargando ventas" count={5}/>
        )}

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-700">
            Error: {error} <button className="ml-2 underline" onClick={()=>sucursalHistorialId?setRevision(v=>v+1):setBranchRevision(v=>v+1)}>Reintentar</button>
          </div>
        )}

        {(!loading||cachedPage) && !error && displayVentas.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <p className="font-semibold">
              {cursors.length>1?"No hay más ventas en esta página":"Todavía no hay ventas"}
            </p>
          </div>
        )}

        {(!loading||cachedPage) && !error && displayVentas.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">

<div className="hidden grid-cols-5 border-b border-slate-200 bg-slate-50 px-6 py-3 text-xs font-semibold uppercase text-slate-500 md:grid">
  <div>Venta</div>
  <div>Fecha</div>
  <div>Método</div>
  <div>Atendió</div>
  <div className="text-right">Total</div>
</div>

            {displayVentas.map((venta) => (
  <div
    key={venta.id}
    onClick={loading?undefined:()=>abrirVenta(venta)}
    className="grid cursor-pointer gap-3 border-b border-slate-200 px-6 py-5 transition hover:bg-slate-50 last:border-b-0 md:grid-cols-5 md:items-center"
  >
                <div>
                  <p className="font-semibold">
                    {venta.number ?? "Sin folio"}
                  </p>

                  <p className="text-xs text-slate-400 md:hidden">
                    Venta
                  </p>
                </div>

                <div className="text-sm text-slate-600">
                  {formatoFecha(venta.created_at)}
                </div>

<div>
  <span
    className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
      venta.payment_method === "card"
        ? "bg-green-100 text-green-700"
        : venta.payment_method === "transfer"
        ? "bg-emerald-100 text-emerald-700"
        : "bg-green-100 text-green-700"
    }`}
  >
    {venta.payment_method === "card"
      ? "Tarjeta"
      : venta.payment_method === "transfer"
      ? "Transferencia"
      : venta.payment_method === "payment_link" ? "Enlace de pago" : venta.payment_method==="mixed"?"Mixto":"Efectivo"}
  </span>
</div>

<div className="text-sm">
  {venta.user_name ? (
    <>
      <p className="font-medium text-slate-900">
        {venta.user_name}
      </p>

{venta.user_role && (
  <p className="mt-1 text-xs text-slate-400">
    {nombreRol(venta.user_role)}
  </p>
)}
    </>
  ) : (
    <span className="text-slate-400">—</span>
  )}
</div>

                <div className="text-lg font-bold md:text-right">
                  {formatoDinero(Number(venta.total))}
                </div>
              </div>
            ))}

          </div>
        )}

        {sucursalHistorialId && <nav aria-label="Paginación de ventas" className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button disabled={loading||cursors.length===1} className="rounded-xl border border-slate-300 px-4 py-2 disabled:opacity-40" onClick={()=>{cerrarDetalle();setCursors(v=>v.slice(0,-1));}}>Anterior</button>
          <span className="text-sm text-slate-500">Página {cursors.length} · {displayVentas.length} ventas</span>
          <button disabled={loading||!hasMore||!ventas.length} className="rounded-xl border border-slate-300 px-4 py-2 disabled:opacity-40" onClick={()=>{const last=ventas[ventas.length-1];if(last){cerrarDetalle();setCursors(v=>[...v,{created_at:last.created_at,id:last.id}]);}}}>Siguiente</button>
        </nav>}
        {detailLoading&&<p role="status" className="mt-4">Cargando detalle…</p>}
        {detailError&&<p role="alert" className="mt-4 text-red-700">{detailError}</p>}
        </>}
      </div>

      <DetalleVenta
  venta={ventaSeleccionada}
  items={itemsVenta}
  onCerrar={cerrarDetalle}
/>

    </main>
    
  );
}