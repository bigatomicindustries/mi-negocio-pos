"use client";
import { Notice, PageHeader } from "../components/ui";
import { useAuth } from "@/context/AuthContext";
import { useSalesController,type SaleWorkspaceProps } from "./useSalesController";
import PendingSaleDialog from "./PendingSaleDialog";
import {useState} from "react";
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
  const { pointTerminal, onRequestClose, sucursalActiva, negocio, puedeAdministrar, procesandoCobro, cobroEnCurso, pendingSale, pendingReady, pendingStorageError, recoveryLoading, recoveryError, reloadRecovery, ownRecovery, repairDamagedReference, cameraOpen, setCameraOpen, scanStatus, setScanStatus, cart, invalidQuantity, cambiarCantidadKg, loading, error, catalogWarning, catalogPage, catalogHasMore, previousCatalogPage, nextCatalogPage, retryCatalog, search, setSearch, mostrarPago, mostrarCarritoMovil, setMostrarCarritoMovil, metodoPago, setMetodoPago, efectivoRecibido, setEfectivoRecibido, ventaCompletada, paymentSettings, whatsappTransferencia, setWhatsappTransferencia, errorTransferencia, setErrorTransferencia, manualKind, setManualKind, manualValue, setManualValue, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, appliedManualValue, productosFiltrados, procesarEscaneo, agregarProducto, aumentarCantidad, disminuirCantidad, eliminarProducto, vaciarCarrito, subtotal, total, discount, totalProductos, efectivo, cambio, efectivoInsuficiente, abrirCobro, cerrarCobro, cerrarCobroDesdeFondo, cerrarVentaCompletada, cobrarVenta, enviarDatosTransferencia, enviarTicketWhatsApp, formatoDinero, requestClose, draftReady, draftBlocked, draftInventoryError, setDraftInventoryRetry, draftError, retryDrafts, activeDraft, waitingDrafts, parkDraft, resumeDraft, discardDraft, assertDraftCurrent, claimLinkDraft } = useSalesController(props);

  const [openRecoveryId,setOpenRecoveryId]=useState<string|null>(null);
  const pendingId=pendingSale?.args.p_client_operation_id;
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

        {(draftError || draftInventoryError || (activeDraft && draftBlocked) || !draftReady) && <div className="mt-3 space-y-2">
          {draftError&&<p role="alert" className="text-sm text-red-700">{draftError} <button type="button" onClick={retryDrafts} className="underline">Volver a leer borradores</button></p>}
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
        afterSearch={
          <section aria-label="Borradores de venta" className="pos-waiting-sales mt-2 rounded-lg border border-(--ui-border) bg-(--ui-surface) px-3 py-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0">
              <h2 className="flex min-w-0 items-center gap-1.5 text-sm! font-medium! text-(--ui-muted)">
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg>
                Ventas en espera ({waitingDrafts.length})
              </h2>
              <button type="button" aria-label="Poner venta en espera" disabled={!activeDraft||!draftReady||procesandoCobro||!!pendingSale||mostrarPago} onClick={parkDraft} className="inline-flex min-h-11 items-center rounded-md px-1.5 text-xs font-medium text-(--ui-success) hover:underline focus-visible:outline-2 disabled:opacity-40 disabled:no-underline sm:text-sm">Poner en espera</button>
            </div>
            {waitingDrafts.length>0 && <p className="pb-1 text-xs text-(--ui-muted)">Guardadas en este navegador, por sucursal y cajero.</p>}
          {waitingDrafts.length>0&&<ul className="divide-y divide-(--ui-border) border-t border-(--ui-border)">{waitingDrafts.map(d=><li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><div className="min-w-0"><p className="font-medium truncate">{d.cart.map(i=>i.name).join(", ")}</p><p className="text-xs text-(--ui-muted)">{d.cart.length} partida(s) · {new Date(d.updatedAt).toLocaleString("es-MX")}</p></div><div className="flex gap-2"><button type="button" disabled={!draftReady||procesandoCobro||!!pendingSale||mostrarPago} onClick={()=>resumeDraft(d.id)} className="min-h-11 rounded border border-(--ui-border) px-3 py-2 text-sm font-semibold disabled:opacity-40">Recuperar venta</button><button type="button" aria-label={"Eliminar venta en espera "+d.id.slice(0,8)} disabled={!draftReady||procesandoCobro||!!pendingSale||mostrarPago} onClick={()=>discardDraft(d.id)} className="min-h-11 rounded border border-(--ui-border) px-3 py-2 text-sm disabled:opacity-40">Eliminar</button></div></li>)}</ul>}
          </section>
        }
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
