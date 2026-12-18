"use client";

import {useDisplayCache,SnapshotNotice} from "./components/DisplayCache";
import { Button, EmptyState, MetricCard, Notice, PageHeader, Skeleton } from "./components/ui";
import ActionIcon from "@/components/ActionIcon";
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import QuickSalePanel from "./ventas/QuickSalePanel";
import Link from "next/link";
import { supabase } from "../lib/supabase";
import DetalleVenta from "./components/DetalleVenta";
import { useAuth } from "@/context/AuthContext";
import { loadSaleItems } from "@/lib/pos-dashboard";

type Venta = {
  id: string;
  number: string;
  total: number;
  discount?: number;
  paid_amount: number;
  change_due: number;
  payment_method: "cash" | "card" | "transfer";
  created_at: string;
  cash_session_id: string | null;
  branch_id: string;

  user_id: string | null;
  user_name: string | null;
  user_role: "admin" | "manager" | "cashier" | null;
};

type ItemVenta = {
  id: string;
  sale_id: string;
  product_id: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  subtotal: number;
  sale_unit: "piece" | "kg" | null;
};

type Producto = {
  id: string;
  name: string;
  stock: number;
  minimum_stock: number;
  branch_id: string;
};

type SesionCaja = {
  id: string;
  opening_amount: number;
  opened_at: string;
  status: "open" | "closed";
};

type Dashboard = { day:string; timezone:string; sales_count:number; income:number; gross_sales:number; discounts:number; sales_after_discounts:number; refunds:number; return_count:number; net_sales:number; sales_cost:number|null; returned_cost:number|null; net_cost:number|null; sales_reconciliation_difference:number; average_ticket:number; gross_profit:number|null; recent_sales:Venta[]; inventory_count:number; low_stock_count:number; low_stock:Producto[]; branch_alerts:{id:string;name:string;cantidad:number}[]; cash:SesionCaja|null; cash_sales_count:number; cash_expected:number; branch_cash:{branch_id:string;name:string;session:SesionCaja|null}[] };

function financialAmount(value:number|null|undefined,money=true) {
  if(typeof value!=="number"||!Number.isFinite(value))return "—";
  return new Intl.NumberFormat("es-MX",money?{style:"currency",currency:"MXN"}:{}).format(value);
}

function FinancialMetric({label,value,money=false,emphasis=false}:{label:string;value:number|null|undefined;money?:boolean;emphasis?:boolean}){
  const available=typeof value==="number"&&Number.isFinite(value);
  return <MetricCard label={label} sign={emphasis && available ? Math.sign(value) : undefined}>
    {financialAmount(value, money)}
  </MetricCard>;
}

function subscribeConnection(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => { window.removeEventListener("online", notify); window.removeEventListener("offline", notify); };
}

export default function Home() {
const {
  negocio,
  perfil,
  puedeAdministrar,
  canAccessModule,
  puedeOperar,
  cargando: cargandoAuth,
  sucursalActiva,
  sucursales,
  cargandoSucursales,
} = useAuth();
const [vistaDashboard, setVistaDashboard] =
  useState<"branch" | "all">("branch");
  const [dashboard,setDashboard]=useState<{key:string;data:Dashboard}|null>(null);
  const [items,setItems]=useState<ItemVenta[]>([]);
  const detailRequest=useRef(0);
  const [detailLoading,setDetailLoading]=useState(false);
  const [detailError,setDetailError]=useState("");
const [ventaSeleccionada, setVentaSeleccionada] =
  useState<Venta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [quickSaleOpen, setQuickSaleOpen] = useState(false);
  const [dashboardRevision, setDashboardRevision] = useState(0);
  const quickSaleChanged = useRef(false);
  function openQuickSale(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !puedeOperar || !window.matchMedia("(max-width: 767px)").matches) return;
    event.preventDefault();
    quickSaleChanged.current = false;
    setQuickSaleOpen(true);
  }
  function closeQuickSale() {
    setQuickSaleOpen(false);
    if (quickSaleChanged.current) setDashboardRevision(value => value + 1);
  }
  const multipleBranches = sucursales.length > 1;
  const all=vistaDashboard==="all"&&puedeAdministrar&&multipleBranches;
  const offline = useSyncExternalStore(subscribeConnection, () => !navigator.onLine, () => false);
  const showReports = puedeAdministrar && canAccessModule("reports");
  const branchId=sucursalActiva?.id;
  const scopeKey=JSON.stringify([negocio?.id,perfil?.id,branchId,all,puedeAdministrar]);
  const cache=useDisplayCache();
  const cacheKey="dashboard:"+scopeKey;
  type DashboardMetrics=Pick<Dashboard,"day"|"net_sales"|"sales_count"|"average_ticket"|"gross_profit">;
  const current=dashboard?.key===scopeKey?dashboard.data:null;
  // PostgreSQL already selects the globally newest five, including a stable ID tie-break.
  const ventas=current?.recent_sales??[];
  const branchNames=new Map((current?.branch_alerts??[]).map(branch=>[branch.id,branch.name]));
  // Prioritize depleted items within the alert sample returned by the dashboard.
  const productosStockBajo = [...(current?.low_stock ?? [])].sort((a, b) =>
    Number(a.stock > 0) - Number(b.stock > 0) || a.stock - b.stock
  );
  const caja=current?.cash??null;
  const cajasSucursales=current?.branch_cash??[];
  const cajasAbiertas=cajasSucursales.filter(item=>item.session!==null).length;
  const cajasCerradas=cajasSucursales.length-cajasAbiertas;
  const efectivoEsperadoCaja=current?.cash_expected??0;
  const timezone=current?.timezone??"America/Mexico_City";
  // A global summary must never decide readiness using another branch’s cash session.
  const activeCashEntry=cajasSucursales.find(item=>item.branch_id===branchId);
  const activeCash=all?activeCashEntry?.session??null:caja;
  const cashKnown=!!current&&!!branchId&&(!all||!!activeCashEntry);
  const cashOpen=cashKnown&&activeCash?.status==="open";
  const cashClosed=cashKnown&&!cashOpen;

  useEffect(()=>{
    if(cargandoAuth||cargandoSucursales)return;
    let active=true;
    async function load(){
      setLoading(true); setError("");
      if(!branchId){setDashboard(null);setLoading(false);return;}
      try {
        const {data,error}=await supabase.rpc("get_pos_dashboard",{p_branch_id:branchId,p_all:all});
        if(error||!data)throw error??new Error("Resumen no disponible");
        if(active){const d=data as Dashboard;cache.set(cacheKey,{day:d.day,net_sales:d.net_sales,sales_count:d.sales_count,average_ticket:d.average_ticket,gross_profit:d.gross_profit});setDashboard({key:scopeKey,data:d});}
      } catch(e) {
        if(active){cache.delete(cacheKey);setDashboard(null);setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo cargar el dashboard.");}
      } finally {if(active)setLoading(false);}
    }
    void load();
    return ()=>{active=false;};
  },[cargandoAuth,cargandoSucursales,branchId,all,scopeKey,dashboardRevision,cache,cacheKey]);
  useEffect(()=>{
    detailRequest.current++;
    setVentaSeleccionada(null);setItems([]);setDetailLoading(false);setDetailError("");
  },[scopeKey]);
  async function abrirVenta(venta:Venta){
    const request=++detailRequest.current;
    setDetailLoading(true);setDetailError("");setVentaSeleccionada(null);setItems([]);
    try{
      const rows=await loadSaleItems(venta.id);
      if(request===detailRequest.current){setItems(rows);setVentaSeleccionada(venta);}
    }catch(e){
      if(request===detailRequest.current)setDetailError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo cargar el detalle.");
    }finally{if(request===detailRequest.current)setDetailLoading(false);}
  }
  function cerrarDetalle(){detailRequest.current++;setVentaSeleccionada(null);setItems([]);setDashboardRevision(v=>v+1);}

  const formatoDinero = (cantidad: number) =>
    new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(cantidad);

  const formatoHora = (fecha: string) =>
    new Date(fecha).toLocaleTimeString(
      "es-MX",
      {
        timeZone: timezone,
        hour: "numeric",
        minute: "2-digit",
      }
    );

  const cached=loading&&!cargandoAuth&&!cargandoSucursales&&branchId&&!error?cache.get<DashboardMetrics>(cacheKey):undefined;
  const validCached=cached?.day===new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())?cached:undefined;
  if (loading || cargandoAuth || cargandoSucursales || (branchId && !current && !error)) {
    return <main className="mx-auto w-full max-w-7xl space-y-4 px-6 py-6">
      <PageHeader title="Punto de venta" description="Resumen de la operación"/>
      <Skeleton label="Cargando la sucursal y la caja" layout="cards" count={2}/>
      {validCached?<><SnapshotNotice/><section aria-label="Indicadores financieros de hoy" className={`pos-metrics grid grid-cols-2 gap-3 ${puedeAdministrar?"lg:grid-cols-4":"lg:grid-cols-3"}`}><FinancialMetric label="Ventas netas" value={validCached.net_sales} money emphasis/><FinancialMetric label="Transacciones" value={validCached.sales_count}/><FinancialMetric label="Ticket promedio" value={validCached.average_ticket} money/>{puedeAdministrar&&<FinancialMetric label="Utilidad bruta" value={validCached.gross_profit} money emphasis/>}</section></>:<Skeleton label="Cargando indicadores de hoy" layout="metrics" count={puedeAdministrar ? 4 : 3}/>}
      <Skeleton label="Cargando ventas e inventario"/>
    </main>;
  }

  return (
    <main className="pos-home min-h-screen bg-background px-6 py-6 text-foreground">
      <div className="mx-auto max-w-7xl">
        <PageHeader title="Punto de venta" description={<time dateTime={current?.day}>{current ? new Intl.DateTimeFormat("es-MX", { weekday:"long", day:"numeric", month:"long", year:"numeric", timeZone:"UTC" }).format(new Date(current.day+"T12:00:00Z")) : "Fecha no disponible"}</time>}>
          {puedeAdministrar && multipleBranches && (
            <div role="group" aria-label="Vista de sucursales" className="pos-scope-controls flex max-w-full flex-wrap gap-2">
              <Button tone="secondary" aria-pressed={!all} onClick={() => setVistaDashboard("branch")}>Esta sucursal</Button>
              <Button tone="secondary" aria-pressed={all} onClick={() => setVistaDashboard("all")}>Todas las sucursales</Button>
            </div>
          )}
        </PageHeader>

        {offline && <div className="mt-3"><Notice tone="warning">
          Sin conexión. Los datos pueden no estar actualizados.
          {perfil?.role==="admin" && puedeOperar && <Link href="/contingencia" className="ml-2 font-semibold underline">Consultar Mi Negocio Offline</Link>}
        </Notice></div>}

        {error && <div className="mt-4"><Notice tone="error">
          No se pudo cargar el resumen. {error} <button className="ml-2 underline" onClick={()=>setDashboardRevision(v=>v+1)}>Reintentar</button>
        </Notice></div>}
        {!branchId && !error && <EmptyState title="Sin sucursal activa">Selecciona una sucursal para consultar la operación.</EmptyState>}

        <section aria-label="Operación de la sucursal activa" className="mt-4">
          <div className="pos-operation-panel grid grid-cols-1 gap-3 rounded-xl border border-(--ui-border) bg-(--ui-surface) p-3 md:grid-cols-2 md:gap-4">
            <div className="flex min-w-0 flex-col justify-center gap-2" role="group" aria-label="Registrar una venta">
              <Link href="/ventas" onClick={openQuickSale} aria-label="Nueva venta" data-cash-state={cashOpen?"open":cashClosed?"closed":"unknown"}
                className="pos-new-sale pos-seller-cta">
                <ActionIcon name="shopping-cart"/>
                <span>Nueva venta</span>
              </Link>
              {!cashOpen&&<p className="pos-sale-cash-note text-center text-xs text-(--ui-muted)">{cashClosed?"Abre la caja antes de cobrar.":"Consulta el estado de caja antes de cobrar."}</p>}
            </div>
            <div className="pos-cash-card flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-(--ui-border) px-3 py-2 md:border-t-0 md:border-l md:pl-4" aria-label="Estado de caja de la sucursal activa" role="group">
              <div className="min-w-0 wrap-anywhere">
                <p className={`flex items-center gap-2 font-semibold ${cashOpen ? "text-(--ui-success)" : "text-(--ui-warning)"}`}>
                  <ActionIcon name="banknote"/>{cashOpen ? "Caja abierta" : cashClosed ? "Caja cerrada" : "Estado no disponible"}
                </p>
                {cashOpen && !all && activeCash && <div className="mt-2">
                  <p className="text-xs text-(--ui-muted)">Efectivo esperado</p>
                  <strong className="text-xl font-semibold tabular-nums">{formatoDinero(efectivoEsperadoCaja)}</strong>
                </div>}
                {cashOpen && all && <p className="mt-1 text-xs text-(--ui-muted)">Consulta el efectivo de tu caja.</p>}
              </div>
              <Link href="/caja" className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 font-semibold hover:bg-(--ui-panel)">
                {cashClosed ? "Abrir caja" : cashOpen ? "Ver caja" : "Consultar caja"}
              </Link>

            </div>
          </div>
          <div aria-label="Acciones rápidas" className={`pos-quick-links mt-3 grid grid-cols-2 gap-3 ${showReports?"md:grid-cols-3":"md:grid-cols-2"}`}>
            <Link href="/historial" className="group flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2 transition hover:border-green-300 hover:bg-slate-50">
              <span className="pos-icon-box flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-green-50"><ActionIcon name="receipt"/></span><span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-slate-900">Historial de ventas</strong><small className="hidden text-xs text-(--ui-muted) md:block">Consultar tickets</small></span><span aria-hidden="true" className="text-slate-400">›</span>
            </Link>
            <Link href="/inventario" className="group flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2 transition hover:border-green-300 hover:bg-slate-50">
              <span className="pos-icon-box flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-green-50"><ActionIcon name="package"/></span><span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-slate-900">{puedeAdministrar?"Agregar existencias":"Consultar inventario"}</strong><small className="hidden text-xs text-(--ui-muted) md:block">Productos y disponibilidad</small></span><span aria-hidden="true" className="text-slate-400">›</span>
            </Link>
            {showReports && <Link href="/reportes" className="group col-span-2 flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2 transition hover:border-green-300 hover:bg-slate-50 md:col-span-1">
              <span className="pos-icon-box flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-green-50"><ActionIcon name="clipboard-check"/></span><span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-slate-900">Reportes</strong><small className="hidden text-xs text-(--ui-muted) md:block">Consultar resultados</small></span><span aria-hidden="true" className="text-slate-400">›</span>
            </Link>}
          </div>
        </section>

        {/* MÉTRICAS FINANCIERAS */}
        <section aria-label="Indicadores financieros de hoy" className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">{all ? "Hoy en todas las sucursales" : "Resumen de hoy"}</h2>
          </div>
          <div className={`pos-metrics grid grid-cols-2 gap-3 ${puedeAdministrar?"lg:grid-cols-4":"lg:grid-cols-3"}`}>
            <FinancialMetric label="Ventas netas" value={current?.net_sales} money emphasis/>
            <FinancialMetric label="Transacciones" value={current?.sales_count}/>
            <FinancialMetric label="Ticket promedio" value={current?.average_ticket} money/>
            {puedeAdministrar&&<FinancialMetric label="Utilidad bruta" value={current?.gross_profit} money emphasis/>}
          </div>
        </section>

        {all && current && <section className="mt-4 rounded-xl border border-(--ui-border) bg-(--ui-surface) p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2>Cajas por sucursal</h2>
            <span>{cajasAbiertas} abiertas · {cajasCerradas} cerradas</span>
            <Link href="/historial-cajas" className="py-2 font-semibold text-(--ui-success) hover:underline">Ver historial</Link>
          </div>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {cajasSucursales.map(({branch_id, name, session}) => <li key={branch_id} className="flex justify-between gap-2 rounded-lg bg-(--ui-panel) p-3">
              <span className="wrap-anywhere">{name}</span><strong className={session ? "text-(--ui-success)" : "text-(--ui-muted)"}>{session ? "Abierta" : "Cerrada"}</strong>
            </li>)}
          </ul>
        </section>}

        <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          {/* ÚLTIMAS VENTAS */}

          <section aria-label="Últimas ventas" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <h2 className="font-bold text-slate-900">Últimas ventas</h2>
              <Link href="/historial" className="inline-flex min-h-11 items-center text-sm font-semibold text-(--ui-success) hover:underline">Ver todas</Link>
            </div>

            {!current ? <p className="p-6 text-(--ui-muted)">Resumen no disponible.</p> : ventas.length === 0 ? (
              <EmptyState title="Aún no hay ventas hoy.">Aquí aparecerán los últimos tickets.</EmptyState>
            ) : (
              ventas.map((venta) => (
  <button
    key={venta.id}
    type="button"
    onClick={() => void abrirVenta(venta)}
    className="flex w-full items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 text-left wrap-anywhere transition hover:bg-slate-50 last:border-b-0"
  >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {venta.number}
                    </p>

                    <p className="mt-1 text-sm text-(--ui-muted)">
                      {formatoHora(
                        venta.created_at
                      )}
                      {all&&branchNames.get(venta.branch_id)&&<> · {branchNames.get(venta.branch_id)}</>}
                    </p>
                  </div>

                  <div className="text-right">
  <p className="font-bold">
    {formatoDinero(
      Number(venta.total)
    )}
  </p>

  <p className="mt-1 text-xs font-medium text-(--ui-success)">
    Ver detalle
  </p>
</div>
                </button>
              ))
            )}

          </section>

          <section aria-label="Por atender" className="min-w-0 overflow-hidden rounded-xl border border-(--ui-border) bg-(--ui-surface)">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--ui-border) px-4 py-3">
              <h2 className="font-semibold">Por atender</h2>
              <Link href="/inventario" className="inline-flex min-h-11 items-center text-sm font-semibold text-(--ui-success) hover:underline">Ver inventario</Link>
            </div>
            {!current ? <p className="p-4 text-sm text-(--ui-muted)">Resumen no disponible.</p> : current.inventory_count === 0 ? (
              <EmptyState title="Aún no hay productos">Agrega productos para empezar a vender.</EmptyState>
            ) : current.low_stock_count === 0 && !offline ? (
              <EmptyState title="Todo al día">No hay productos por reponer.</EmptyState>
            ) : <>
              {current.low_stock_count > 0 && <p className="px-4 pt-3 text-sm font-semibold text-(--ui-warning)">{current.low_stock_count} {current.low_stock_count===1?"producto por reponer":"productos por reponer"}</p>}
              <ul>{productosStockBajo.slice(0,offline?2:3).map(producto => (
                <li key={producto.branch_id+":"+producto.id}>
                  <Link href="/inventario" className="flex min-h-11 items-center justify-between gap-3 border-b border-(--ui-border) px-4 py-3 hover:bg-(--ui-panel)">
                    <div className="min-w-0 wrap-anywhere"><p className="font-semibold">{producto.name}</p><p className="text-xs text-(--ui-muted)">{all && branchNames.get(producto.branch_id) && <>{branchNames.get(producto.branch_id)} · </>}Mínimo: {producto.minimum_stock}</p></div>
                    <strong className={producto.stock <= 0 ? "text-(--ui-error)" : "text-(--ui-warning)"}>{producto.stock <= 0 ? "Agotado" : `Stock: ${producto.stock}`}</strong>
                  </Link>
                </li>
              ))}</ul>
              {offline && <p className="px-4 py-3 text-sm text-(--ui-warning)">Sin conexión: comprueba la sincronización cuando vuelva la red.</p>}
              {current.low_stock_count > productosStockBajo.slice(0,offline?2:3).length && <Link href="/inventario" className="block px-4 py-3 text-sm font-semibold text-(--ui-success) hover:underline">Ver todos los productos por reponer →</Link>}
            </>}
          </section>
        </div>
      </div>

      {detailLoading && <p role="status" className="fixed bottom-4 right-4 rounded-xl bg-white p-4 shadow">Cargando detalle…</p>}
      {detailError && <p role="alert" className="fixed bottom-4 right-4 rounded-xl bg-red-50 p-4 text-red-800">{detailError}</p>}
      <DetalleVenta
        venta={ventaSeleccionada}
        items={items}
        onCerrar={cerrarDetalle}
      />
      {quickSaleOpen && puedeOperar && <QuickSalePanel onClose={closeQuickSale} onSaleCommitted={() => { quickSaleChanged.current = true; }} />}

    </main>
  );
}
