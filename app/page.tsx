"use client";

import ActionIcon from "@/components/ActionIcon";
import { useEffect, useRef, useState, type MouseEvent } from "react";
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
  return <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4" role="group" aria-label={label}>
    <p className="text-sm font-medium text-slate-500">{label}</p>
    <p data-amount-sign={available?Math.sign(value):undefined} className={`mt-1 break-words text-2xl font-semibold tabular-nums ${emphasis&&available?(value>=0?"text-green-600":"text-red-600"):"text-slate-900"}`}>{financialAmount(value,money)}</p>
  </div>;
}

function FinancialRow({label,value,subtract=false,total=false}:{label:string;value:number|null|undefined;subtract?:boolean;total?:boolean}){
  return <div role="group" aria-label={label} className={`flex items-baseline justify-between gap-3 py-2 text-sm ${total?"border-t border-slate-200 font-semibold text-slate-900":"text-slate-600"}`}>
    <span className="min-w-0">{label}</span>
    <span className="shrink-0 text-right font-semibold tabular-nums text-slate-900" data-amount-sign={typeof value==="number"?Math.sign(subtract?-value:value):undefined}>
      {subtract&&typeof value==="number"&&value>0?"−":""}{financialAmount(value)}
    </span>
  </div>;
}

export default function Home() {
const {
  negocio,
  perfil,
  puedeAdministrar,
  puedeOperar,
  cargando: cargandoAuth,
  sucursalActiva,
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
  const all=vistaDashboard==="all"&&puedeAdministrar;
  const branchId=sucursalActiva?.id;
  const scopeKey=JSON.stringify([negocio?.id,perfil?.id,branchId,all,puedeAdministrar]);
  const current=dashboard?.key===scopeKey?dashboard.data:null;
  // PostgreSQL already selects the globally newest five, including a stable ID tie-break.
  const ventas=current?.recent_sales??[];
  const branchNames=new Map((current?.branch_alerts??[]).map(branch=>[branch.id,branch.name]));
  const productosStockBajo=current?.low_stock??[];
  const caja=current?.cash??null;
  const cajasSucursales=current?.branch_cash??[];
  const cajasAbiertas=cajasSucursales.filter(item=>item.session!==null).length;
  const cajasCerradas=cajasSucursales.length-cajasAbiertas;
  const alertasPorSucursal=current?.branch_alerts??[];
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
        if(active)setDashboard({key:scopeKey,data:data as Dashboard});
      } catch(e) {
        if(active){setDashboard(null);setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo cargar el dashboard.");}
      } finally {if(active)setLoading(false);}
    }
    void load();
    return ()=>{active=false;};
  },[cargandoAuth,cargandoSucursales,branchId,all,scopeKey,dashboardRevision]);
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

  if (loading || cargandoAuth || cargandoSucursales || (branchId && !current && !error)) {
    return (
      <main className="min-h-screen bg-slate-50 px-6 py-12">
        <div className="mx-auto max-w-6xl">
          <p className="text-slate-500">
            Cargando dashboard...
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-8 md:py-10">
      <div className="mx-auto max-w-6xl">

        {/* ENCABEZADO */}

        <header className="space-y-5">
          <div>
            <h1 className="text-3xl font-semibold text-slate-900">Punto de venta</h1>
            <p className="mt-1.5 text-sm text-slate-500">Abre tu caja, registra ventas y consulta la operación del día.</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {puedeAdministrar && (
  <div className="flex flex-wrap items-center gap-2">
    <button
      type="button"
      aria-pressed={vistaDashboard === "all"}
      onClick={() => setVistaDashboard("all")}
      className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
        vistaDashboard === "all"
          ? "bg-slate-900 text-white"
          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      Todas las sucursales
    </button>

    <button
      type="button"
      aria-pressed={vistaDashboard === "branch"}
      onClick={() => setVistaDashboard("branch")}
      className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
        vistaDashboard === "branch"
          ? "bg-slate-900 text-white"
          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      {sucursalActiva?.name ?? "Sucursal actual"}
    </button>
  </div>
)}
            <div className="ml-auto flex shrink-0 items-center gap-2 text-sm text-slate-500">
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="5" width="18" height="16" rx="2"/>
                <path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>
              </svg>
              <time>{current ? new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year:"numeric", timeZone:"UTC" }).format(new Date(current.day+"T12:00:00Z")) : "—"}</time>
            </div>
          </div>
        </header>

        {/* ERROR */}

        {error && (
          <div className="mt-8 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-red-700">
            {error} <button className="ml-2 underline" onClick={()=>setDashboardRevision(v=>v+1)}>Reintentar</button>
          </div>
        )}

        {/* OPERACIÓN DE LA SUCURSAL ACTIVA */}
        <section aria-label="Operación de la sucursal activa" className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">Empieza a vender</h2>
            <span className="text-xs font-medium text-slate-500">{sucursalActiva?.name??"Sin sucursal activa"}</span>
          </div>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <Link href="/ventas" onClick={openQuickSale} aria-label="Nueva venta" data-cash-state={cashOpen?"open":cashClosed?"closed":"unknown"}
              className={`pos-new-sale pos-seller-cta rounded-2xl p-5 transition ${cashClosed?"border border-slate-200 bg-white text-slate-900 hover:bg-slate-50":"bg-green-600 text-white hover:bg-green-700"}`}>
              <span className="pos-sale-desktop-label"><span className="pos-sale-cta-icon"><ActionIcon name="shopping-cart"/></span><span className="pos-sale-cta-copy"><strong>Nueva venta</strong><small>Registra productos, cobra y emite un ticket.</small></span><span className="pos-sale-cta-plus" aria-hidden="true">→</span></span>
              <span className="pos-sale-mobile-label"><span className="pos-sale-cta-icon"><ActionIcon name="shopping-cart"/></span><span className="pos-sale-cta-copy"><strong>Nueva venta</strong><small>Registrar, cobrar y emitir ticket</small></span><span className="pos-sale-cta-plus" aria-hidden="true">→</span></span>
              {cashClosed&&<span className="mt-3 block text-xs font-medium text-slate-500">Abre la caja antes de cobrar. Puedes consultar o recuperar una venta.</span>}
            </Link>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-label="Estado de caja de la sucursal activa" role="group">
              <div className="flex items-start gap-3"><span className={`pos-icon-box flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${cashOpen?"bg-green-50":"bg-slate-100"}`}><ActionIcon name="banknote"/></span><div className="min-w-0 flex-1"><p className="text-xs font-medium text-slate-500">Estado de caja</p><p className="mt-1 flex flex-wrap items-center gap-2 text-lg font-semibold text-slate-900"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${cashOpen?"bg-green-500":cashClosed?"bg-amber-500":"bg-slate-300"}`}/>{cashOpen?"Caja abierta":cashClosed?"Caja cerrada":"Estado no disponible"}</p></div></div>
              <p className="mt-2 text-sm text-slate-500">{cashOpen?"Tu caja está lista para operar.":cashClosed?"Registra el fondo inicial para comenzar a cobrar.":"Consulta la caja antes de realizar un cobro."}</p>
              {cashOpen&&!all&&activeCash&&<div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-slate-500"><span>Fondo: {formatoDinero(Number(activeCash.opening_amount))}</span><span>Ventas: {current?.cash_sales_count??0}</span><span>Efectivo esperado: <strong className="text-slate-900">{formatoDinero(efectivoEsperadoCaja)}</strong></span></div>}
              <Link href="/caja" className={`mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition ${cashClosed?"bg-green-600 text-white hover:bg-green-700":"border border-slate-200 text-slate-700 hover:bg-slate-50"}`}>{cashClosed?"Abrir caja":cashOpen?"Ver caja":"Consultar caja"}</Link>
            </div>
          </div>
          <div aria-label="Acciones rápidas" className="mt-3 grid gap-3 sm:grid-cols-2">
            <Link href="/historial" className="group flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 transition hover:border-green-300 hover:bg-slate-50">
              <span className="pos-icon-box flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-green-50"><ActionIcon name="receipt"/></span><span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-slate-900">Historial de ventas</strong><small className="block text-xs text-slate-500">Tickets, devoluciones y conciliación</small></span><span aria-hidden="true" className="text-slate-400">›</span>
            </Link>
            <Link href="/inventario" className="group flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 transition hover:border-green-300 hover:bg-slate-50">
              <span className="pos-icon-box flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-green-50"><ActionIcon name="package"/></span><span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-slate-900">{puedeAdministrar?"Agregar existencias":"Consultar inventario"}</strong><small className="block text-xs text-slate-500">Productos y disponibilidad</small></span><span aria-hidden="true" className="text-slate-400">›</span>
            </Link>
          </div>
        </section>

        {/* MÉTRICAS FINANCIERAS */}
        <section aria-label="Indicadores financieros de hoy" className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Resumen de hoy</h2>
            {puedeAdministrar&&<Link href="/reportes" className="text-sm font-semibold text-green-700 hover:underline">Ver reportes completos</Link>}
          </div>
          <div className={`pos-metrics grid grid-cols-2 gap-3 ${puedeAdministrar?"lg:grid-cols-4":"lg:grid-cols-3"}`}>
            <FinancialMetric label="Ventas netas" value={current?.net_sales} money emphasis/>
            {puedeAdministrar&&<FinancialMetric label="Utilidad bruta" value={current?.gross_profit} money emphasis/>}
            <FinancialMetric label="Ventas de hoy" value={current?.sales_count}/>
            <FinancialMetric label="Ticket promedio" value={current?.average_ticket} money/>
          </div>
          <details key={scopeKey} className="group mt-3 rounded-2xl border border-slate-200 bg-white" aria-label="Desglose financiero">
            <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
              <span className="pos-icon-box flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100"><ActionIcon name="receipt"/></span>
              <span className="flex-1">Desglose financiero</span>
              <span className="text-xs font-medium text-slate-500 group-open:hidden">Ver detalle</span>
              <span className="hidden text-xs font-medium text-slate-500 group-open:inline">Ocultar</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180"><path d="m6 9 6 6 6-6"/></svg>
            </summary>
            <div className="border-t border-slate-200 px-4 pb-4 pt-3">
              <div className={`grid gap-4 ${puedeAdministrar?"lg:grid-cols-2":""}`}>
                <div className="min-w-0">
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Ventas</h3>
                  <FinancialRow label="Ventas brutas" value={current?.gross_sales}/>
                  <FinancialRow label="Descuentos" value={current?.discounts} subtract/>
                  <FinancialRow label="Ventas después de descuentos" value={current?.sales_after_discounts}/>
                  <FinancialRow label="Devoluciones" value={current?.refunds} subtract/>
                  <FinancialRow label="Ventas netas" value={current?.net_sales} total/>
                  <p className="mt-1 text-xs text-slate-500">{current?.return_count??"—"} devolución(es) de clientes hoy.</p>
                </div>
                {puedeAdministrar&&<div className="min-w-0">
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Costos y utilidad</h3>
                  <FinancialRow label="Costo de productos vendidos" value={current?.sales_cost}/>
                  <FinancialRow label="Costo recuperado por devoluciones" value={current?.returned_cost} subtract/>
                  <FinancialRow label="Costo neto de ventas" value={current?.net_cost} total/>
                  <FinancialRow label="Utilidad bruta" value={current?.gross_profit} total/>
                </div>}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">Las devoluciones se reconocen en la fecha del reembolso. El ticket promedio es antes de devoluciones; la utilidad bruta no descuenta gastos operativos, impuestos ni comisiones. El saldo de caja se calcula por separado.</p>
            </div>
          </details>
          {current&&current.sales_reconciliation_difference!==0&&<p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Las cabeceras históricas presentan una diferencia de {formatoDinero(current.sales_reconciliation_difference)} entre subtotales, descuentos y totales registrados. Las ventas netas se calculan con el total registrado.</p>}
        </section>

        {/* ESTADO GLOBAL E INVENTARIO */}
        <div className={`mt-6 grid gap-6 ${all?"lg:grid-cols-2":""}`}>
          {all&&<div className="rounded-2xl border border-slate-200 bg-white p-6">
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-slate-500">
            Estado de cajas
          </p>

          <p className="mt-3 text-2xl font-semibold text-slate-900">
            {current ? cajasAbiertas : "—"}{" "}
            {cajasAbiertas === 1 ? "abierta" : "abiertas"}
            {" · "}
            {current ? cajasCerradas : "—"}{" "}
            {cajasCerradas === 1 ? "cerrada" : "cerradas"}
          </p>
        </div>

        <Link
          href="/historial-cajas"
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          Ver historial
        </Link>
      </div>

      <div className="mt-5 divide-y">
        {cajasSucursales.map((sucursal) => {
          const abierta = Boolean(sucursal.session);

          return (
            <div
              key={sucursal.branch_id}
              className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`h-3 w-3 rounded-full ${
                    abierta
                      ? "bg-green-500"
                      : "bg-slate-300"
                  }`}
                />

                <span className="font-medium text-slate-700">
                  {sucursal.name}
                </span>
              </div>

              <span
                className={`text-sm font-semibold ${
                  abierta
                    ? "text-green-600"
                    : "text-slate-500"
                }`}
              >
                {abierta ? "Abierta" : "Cerrada"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
          </div>}
          {/* STOCK BAJO */}

          <div className="rounded-2xl border border-slate-200 bg-white p-6">

            <div className="flex items-start justify-between gap-4">

<div>
  <p className="text-sm text-slate-500">
    {vistaDashboard === "all"
      ? "Alertas de inventario"
      : "Productos con stock bajo"}
  </p>

  <p
    className={`mt-2 text-3xl font-semibold ${
      (current?.low_stock_count ?? 0) > 0
        ? "text-red-600"
        : "text-green-600"
    }`}
  >
    {current?.low_stock_count ?? "—"}
  </p>

  {vistaDashboard === "all" ? (
    <div className="mt-3 space-y-1">
      {alertasPorSucursal.map((sucursal) => (
        <div
          key={sucursal.id}
          className="flex items-center justify-between gap-6 text-sm"
        >
          <span className="text-slate-500">
            {sucursal.name}
          </span>

          <span
            className={
              sucursal.cantidad > 0
                ? "font-semibold text-red-600"
                : "font-semibold text-green-600"
            }
          >
            {sucursal.cantidad}
          </span>
        </div>
      ))}
    </div>
  ) : (
    <p className="mt-1 text-sm text-slate-400">
      de {current?.inventory_count ?? "—"} productos
    </p>
  )}
</div>

              <Link
                href="/inventario"
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Ver inventario
              </Link>

            </div>

          </div>
        </div>

        {/* PARTE INFERIOR */}

        <div className="mt-6 grid gap-6 lg:grid-cols-2">

          {/* ÚLTIMAS VENTAS */}

          <section aria-label="Últimas ventas" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">

            <div className="border-b border-slate-200 px-6 py-5">
              <h2 className="font-bold text-slate-900">
                Últimas ventas
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                {all?"Las cinco más recientes de tus sucursales, de hoy.":"Las cinco ventas más recientes de hoy."}
              </p>
            </div>

            {!current ? <p className="p-6 text-slate-500">Resumen no disponible.</p> : ventas.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-slate-500">
                  Aún no hay ventas hoy.
                </p>
              </div>
            ) : (
              ventas.map((venta) => (
  <button
    key={venta.id}
    type="button"
    onClick={() => void abrirVenta(venta)}
    className="flex w-full items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 text-left transition hover:bg-slate-50 last:border-b-0"
  >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {venta.number}
                    </p>

                    <p className="mt-1 text-sm text-slate-500">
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

  <p className="mt-1 text-xs font-medium text-green-600">
    Ver detalle
  </p>
</div>
                </button>
              ))
            )}

          </section>

          {/* ALERTAS DE INVENTARIO */}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">

            <div className="border-b border-slate-200 px-6 py-5">
              <h2 className="font-bold text-slate-900">
                Inventario
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Productos que requieren atención.
              </p>
            </div>

            {!current ? <p className="p-6 text-slate-500">Resumen no disponible.</p> : productosStockBajo.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="font-medium text-green-600">
                  {current.inventory_count===0?"Aún no hay productos":"Inventario saludable"}
                </p>

                <p className="mt-1 text-sm text-slate-400">
                  {current.inventory_count===0?"Agrega productos para empezar a vender.":"No hay productos con stock bajo."}
                </p>
              </div>
            ) : (
              productosStockBajo
                .slice(0, 5)
                .map((producto) => (
                  <div
                    key={producto.branch_id+":"+producto.id}
                    className="flex items-center justify-between border-b border-slate-200 px-6 py-4 last:border-b-0"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {producto.name}
                      </p>

                      <p className="mt-1 text-xs text-slate-400">
                        Mínimo:{" "}
                        {producto.minimum_stock}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="font-bold text-red-600">
                        {producto.stock}
                      </p>

                      <p className="text-xs text-slate-400">
                        unidades
                      </p>
                    </div>
                  </div>
                ))
            )}

          </div>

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