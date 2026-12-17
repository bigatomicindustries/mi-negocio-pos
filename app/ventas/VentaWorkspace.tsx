"use client";
import { Button, Notice, PageHeader } from "../components/ui";
import { useAuth } from "@/context/AuthContext";
import { useSalesController,type SaleWorkspaceProps } from "./useSalesController";
import PendingSaleDialog from "./PendingSaleDialog";
import {useId,useState} from "react";
import type { SalesController } from "./useSalesController";
import ActionIcon from "@/components/ActionIcon";
import ProductCatalog from "./ProductCatalog";
import DesktopSaleCart from "./DesktopSaleCart";
import MobileSaleCart from "./MobileSaleCart";
import SalePaymentDialog from "./SalePaymentDialog";
import CompletedSaleDialog from "./CompletedSaleDialog";
import CheckoutRecoveryPanel from "./CheckoutRecoveryPanel";
export default function VentaWorkspace({ onRequestClose, onSaleCommitted }: SaleWorkspaceProps = {}) {
  const { sucursalActiva, cargandoSucursales, negocio, perfil } = useAuth();

  return <VentaSucursal key={JSON.stringify([negocio?.id, perfil?.id, sucursalActiva?.id])} sucursalActiva={sucursalActiva} cargandoSucursales={cargandoSucursales} onRequestClose={onRequestClose} onSaleCommitted={onSaleCommitted} />;
}
function VentaSucursal(props: Pick<ReturnType<typeof useAuth>, "sucursalActiva" | "cargandoSucursales"> & SaleWorkspaceProps) {
  const { pointTerminal, pointTerminalStatus, onRequestClose, sucursalActiva, negocio, puedeAdministrar, procesandoCobro, cobroEnCurso, pendingSale, pendingReady, pendingStorageError, recoveryLoading, recoveryError, reloadRecovery, ownRecovery, repairDamagedReference, cameraOpen, setCameraOpen, scanStatus, setScanStatus, cart, invalidQuantity, cambiarCantidadKg, loading, error, catalogWarning, catalogPage, catalogHasMore, previousCatalogPage, nextCatalogPage, retryCatalog, search, setSearch, mostrarPago, mostrarCarritoMovil, setMostrarCarritoMovil, metodoPago, setMetodoPago, efectivoRecibido, setEfectivoRecibido, ventaCompletada, paymentSettings, whatsappTransferencia, setWhatsappTransferencia, errorTransferencia, setErrorTransferencia, manualKind, setManualKind, manualValue, setManualValue, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, appliedManualValue, productosFiltrados, procesarEscaneo, agregarProducto, aumentarCantidad, disminuirCantidad, eliminarProducto, vaciarCarrito, subtotal, total, discount, totalProductos, efectivo, cambio, efectivoInsuficiente, abrirCobro, cerrarCobro, cerrarCobroDesdeFondo, cerrarVentaCompletada, cobrarVenta, enviarDatosTransferencia, enviarTicketWhatsApp, formatoDinero, requestClose, draftReady, draftBlocked, draftInventoryError, setDraftInventoryRetry, draftError, draftSyncing, retryDrafts, activeDraft, waitingDrafts, parkDraft, resumeDraft, discardDraft, assertDraftCurrent, claimLinkDraft } = useSalesController(props);

  const [openRecoveryId,setOpenRecoveryId]=useState<string|null>(null);
  const pendingId=pendingSale?.args.p_client_operation_id;
  const parkDisabled = !activeDraft || !draftReady || procesandoCobro || !!pendingSale || mostrarPago;
  return (
    <>
    <main className={"min-h-screen bg-background p-5 text-foreground md:p-6" + (onRequestClose ? " pos-quick-sale-main" : "")}>
      <div className="mx-auto max-w-7xl">

        {/* ENCABEZADO */}

        <div className={onRequestClose ? "relative pr-14 md:pr-0" : undefined}>
        <PageHeader title="Nueva venta" description={<>Sucursal · <strong>{sucursalActiva?.name ?? "Sin sucursal activa"}</strong></>}>
          {onRequestClose && <button type="button" aria-label="Cerrar nueva venta" className="pos-quick-sale-close absolute right-0 top-0 md:static" onClick={requestClose} disabled={procesandoCobro || !!pendingSale}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button>}
        </PageHeader>
        </div>

        {draftSyncing&&!draftError&&<p role="status" className="mt-2 text-sm text-(--ui-muted)">Sincronizando borradores con el servidor…</p>}
        {(draftError || draftInventoryError || (activeDraft && draftBlocked) || !draftReady) && <div className="mt-3 space-y-2">
          {draftError&&<p role="alert" className="text-sm text-red-700">{draftError} <button type="button" onClick={retryDrafts} className="underline">Reintentar sincronización</button></p>}
          {draftInventoryError&&<p role="alert" className="text-sm text-amber-800">{draftInventoryError} <button type="button" onClick={()=>setDraftInventoryRetry(n=>n+1)} className="underline">Reintentar existencias</button></p>}
          {activeDraft&&draftBlocked&&!draftError&&!draftInventoryError&&<p role="status" className="text-sm">Verificando existencias del borrador…</p>}
          {!draftReady && !draftError && <p role="status" className="text-sm text-(--ui-muted)">Cargando borradores…</p>}
        </div>}
        <CheckoutRecoveryPanel branch={sucursalActiva?.id??""} business={negocio?.name??""}/>
        {pendingStorageError && (
          <div role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 p-4 text-red-800">
            {pendingStorageError}
            <button type="button" disabled={procesandoCobro || recoveryLoading} onClick={() => void repairDamagedReference()} className="ml-2 underline font-medium">Revisé el historial: reparar referencia local</button>
          </div>
        )}
        {recoveryError && <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><ActionIcon name="triangle-alert"/><p className="min-w-0 flex-1">{recoveryError}</p><button type="button" disabled={recoveryLoading||procesandoCobro} onClick={()=>void reloadRecovery().catch(()=>{})} className="font-semibold underline disabled:opacity-50">Reintentar</button></div>}
        {pendingSale && <div role="status" aria-label="Venta pendiente propia" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
          <ActionIcon name="triangle-alert"/>
          <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{ownRecovery?.status==="committed"?"Tienes un ticket pendiente de recuperar":ownRecovery?.status==="rejected"?"Tienes una venta rechazada por revisar":pendingSale.args.p_point?"Cobro Point pendiente · revisa la terminal":"Tienes una venta pendiente de confirmar"}</p><p className="text-xs mt-0.5">No vuelvas a cobrar al cliente. Recupera esta operación antes de realizar otro cobro.</p></div>
          <button type="button" disabled={!pendingReady||procesandoCobro} onClick={()=>setOpenRecoveryId(pendingId!)} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50">Recuperar</button>
        </div>}
        {pendingReady && pendingSale && openRecoveryId===pendingId && (
          <PendingSaleDialog pendingSale={pendingSale} recovery={ownRecovery} procesandoCobro={procesandoCobro} onRetry={() => void cobrarVenta(true)} formatoDinero={formatoDinero} onDismiss={()=>setOpenRecoveryId(null)} onExit={onRequestClose ? () => { if (!cobroEnCurso.current && !procesandoCobro) onRequestClose(); } : undefined} />
        )}

        {/* CONTENIDO */}

        <div inert={procesandoCobro||!draftReady||!!pendingSale} className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,390px)]">

          {/* ===================== */}
          {/* PRODUCTOS */}
          {/* ===================== */}

          <ProductCatalog
        sucursalActiva={sucursalActiva}
        cameraOpen={cameraOpen}
        setCameraOpen={setCameraOpen}
        scanStatus={scanStatus}
        setScanStatus={setScanStatus}
        cart={cart}
        loading={loading}
        error={error}
        catalogWarning={catalogWarning}
        catalogPage={catalogPage}
        catalogHasMore={catalogHasMore}
        previousCatalogPage={previousCatalogPage}
        nextCatalogPage={nextCatalogPage}
        retryCatalog={retryCatalog}
        search={search}
        setSearch={setSearch}
        productosFiltrados={productosFiltrados}
        procesarEscaneo={procesarEscaneo}
        agregarProducto={agregarProducto}
        formatoDinero={formatoDinero}
        afterSearch={waitingDrafts.length > 0 && (
          <WaitingSalesPanel drafts={waitingDrafts} syncing={draftSyncing} disabled={!draftReady||procesandoCobro||!!pendingSale||mostrarPago} onResume={resumeDraft} onDiscard={discardDraft}/>
        )}
      />
          <DesktopSaleCart
        cart={cart}
        invalidQuantity={invalidQuantity}
        cambiarCantidadKg={cambiarCantidadKg}
        setQuoteRetry={setQuoteRetry}
        quote={quote}
        quoteError={quoteError}
        quoteReady={quoteReady}
        manualInvalid={manualInvalid}
        appliedManualKind={appliedManualKind}
        aumentarCantidad={aumentarCantidad}
        disminuirCantidad={disminuirCantidad}
        eliminarProducto={eliminarProducto}
        vaciarCarrito={vaciarCarrito}
        parkDraft={parkDraft}
        parkDisabled={parkDisabled}
        total={total}
        discount={discount}
        totalProductos={totalProductos}
        abrirCobro={abrirCobro}
        formatoDinero={formatoDinero}
      />
        </div>
      </div>
    </main>
      {procesandoCobro && (!mostrarPago || pendingSale) && <div className="fixed inset-x-3 top-3 z-[110] mx-auto max-w-lg">
        <Notice tone="info">Confirmando la operación. Espera el resultado antes de volver a cobrar.</Notice>
      </div>}
      <MobileSaleCart
        cart={cart}
        invalidQuantity={invalidQuantity}
        cambiarCantidadKg={cambiarCantidadKg}
        mostrarCarritoMovil={mostrarCarritoMovil}
        setMostrarCarritoMovil={setMostrarCarritoMovil}
        setQuoteRetry={setQuoteRetry}
        quote={quote}
        quoteError={quoteError}
        quoteReady={quoteReady}
        manualInvalid={manualInvalid}
        appliedManualKind={appliedManualKind}
        aumentarCantidad={aumentarCantidad}
        disminuirCantidad={disminuirCantidad}
        eliminarProducto={eliminarProducto}
        vaciarCarrito={vaciarCarrito}
        parkDraft={parkDraft}
        parkDisabled={parkDisabled}
        total={total}
        discount={discount}
        totalProductos={totalProductos}
        abrirCobro={abrirCobro}
        formatoDinero={formatoDinero}
      />
      <SalePaymentDialog
        branchId={sucursalActiva?.id??""}
        businessName={negocio?.name??""}
        appliedManualValue={appliedManualValue}
        draftId={activeDraft?.id??""}
        assertDraftCurrent={assertDraftCurrent}
        onLinkIntent={claimLinkDraft}
        onLinkCreated={()=>{window.dispatchEvent(new Event("checkout-recovery"));}}
        pointTerminal={pointTerminal}
        pointTerminalStatus={pointTerminalStatus}
        puedeAdministrar={puedeAdministrar}
        procesandoCobro={procesandoCobro}
        pendingSale={pendingSale}
        pendingReady={pendingReady&&draftReady}
        cart={cart}
        mostrarPago={mostrarPago}
        invalidQuantity={invalidQuantity}
        metodoPago={metodoPago}
        setMetodoPago={setMetodoPago}
        efectivoRecibido={efectivoRecibido}
        setEfectivoRecibido={setEfectivoRecibido}
        paymentSettings={paymentSettings}
        whatsappTransferencia={whatsappTransferencia}
        setWhatsappTransferencia={setWhatsappTransferencia}
        errorTransferencia={errorTransferencia}
        setErrorTransferencia={setErrorTransferencia}
        manualKind={manualKind}
        setManualKind={setManualKind}
        manualValue={manualValue}
        setManualValue={setManualValue}
        setQuoteRetry={setQuoteRetry}
        quote={quote}
        quoteError={quoteError}
        quoteReady={quoteReady}
        manualInvalid={manualInvalid}
        appliedManualKind={appliedManualKind}
        total={total}
        discount={discount}
        efectivo={efectivo}
        cambio={cambio}
        efectivoInsuficiente={efectivoInsuficiente}
        cerrarCobro={cerrarCobro}
        cerrarCobroDesdeFondo={cerrarCobroDesdeFondo}
        cobrarVenta={cobrarVenta}
        enviarDatosTransferencia={enviarDatosTransferencia}
        formatoDinero={formatoDinero}
      />
      <CompletedSaleDialog
        negocio={negocio}
        procesandoCobro={procesandoCobro}
        ventaCompletada={ventaCompletada}
        whatsappTransferencia={whatsappTransferencia}
        subtotal={subtotal}
        total={total}
        discount={discount}
        cerrarVentaCompletada={cerrarVentaCompletada}
        enviarTicketWhatsApp={enviarTicketWhatsApp}
        formatoDinero={formatoDinero}
      />
    </>
  );
}

const WAITING_PREVIEW_LIMIT = 3;
const waitingDate = new Intl.DateTimeFormat("es-MX", { timeZone:"America/Mexico_City", day:"2-digit", month:"2-digit", year:"numeric", hour:"numeric", minute:"2-digit" });

function WaitingSalesPanel({ drafts, syncing, disabled, onResume, onDiscard }: {
  drafts: SalesController["waitingDrafts"];
  syncing:boolean;
  disabled: boolean;
  onResume: (id:string) => void;
  onDiscard: (id:string) => void;
}) {
  const [showAll,setShowAll] = useState(false);
  const listId = useId();
  const remaining = Math.max(0,drafts.length-WAITING_PREVIEW_LIMIT);
  const visible = showAll ? drafts : drafts.slice(0,WAITING_PREVIEW_LIMIT);
  return (
    <section aria-label="Borradores de venta" className="pos-waiting-sales mt-2 overflow-hidden rounded-lg border border-(--ui-border) bg-(--ui-surface)">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
        <h2 className="flex min-w-0 items-center gap-1.5 text-sm! font-semibold! text-(--ui-muted)">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg>
          Ventas en espera ({drafts.length})
        </h2>
        <p title="Por sucursal y cajero" className="text-xs text-(--ui-muted)">{syncing?"Pendiente de sincronizar":"Guardadas en el servidor"}</p>
      </div>
      <ul id={listId} className="divide-y divide-(--ui-border) border-t border-(--ui-border)">
        {visible.map(d => {
          const summary = d.cart.map(i=>i.name).join(", ");
          return <li key={d.id} className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1.5">
            <div className="min-w-0 flex-1 basis-32">
              <p className="truncate text-sm font-medium" title={summary}>{summary}</p>
              <p className="text-xs text-(--ui-muted)">{d.cart.length} {d.cart.length===1?"partida":"partidas"} · <time dateTime={new Date(d.updatedAt).toISOString()}>{waitingDate.format(new Date(d.updatedAt))}</time></p>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <Button tone="primary" aria-label="Recuperar venta" disabled={disabled} onClick={()=>onResume(d.id)}
                className="shrink-0 whitespace-nowrap shadow-sm no-underline active:translate-y-px focus-visible:outline-2">
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l11 7-11 7z"/></svg>Recuperar
              </Button>
              <button type="button" title="Eliminar venta en espera" aria-label={"Eliminar venta en espera "+d.id.slice(0,8)} disabled={disabled} onClick={()=>onDiscard(d.id)}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-(--ui-muted) hover:bg-(--ui-error-bg) hover:text-(--ui-error) focus-visible:outline-2 disabled:opacity-40">
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg>
              </button>
            </div>
          </li>;
        })}
      </ul>
      {remaining>0 && <button type="button" aria-expanded={showAll} aria-controls={listId} onClick={()=>setShowAll(v=>!v)}
        className="flex min-h-11 w-full items-center justify-center gap-1.5 border-t border-(--ui-border) px-3 text-xs font-semibold text-(--ui-success) hover:bg-(--ui-panel) focus-visible:outline-2">
        {showAll?"Mostrar menos":`Ver todas (+${remaining})`}
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={showAll?"rotate-180":""}><path d="m6 9 6 6 6-6"/></svg>
      </button>}
    </section>
  );
}
