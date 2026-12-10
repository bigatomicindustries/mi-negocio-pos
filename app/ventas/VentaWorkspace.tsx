"use client";
import { useAuth } from "@/context/AuthContext";
import { useSalesController,type SaleWorkspaceProps } from "./useSalesController";
import PendingSaleDialog from "./PendingSaleDialog";
import SaleReconciliationPanel from "./SaleReconciliationPanel";
import ProductCatalog from "./ProductCatalog";
import DesktopSaleCart from "./DesktopSaleCart";
import MobileSaleCart from "./MobileSaleCart";
import SalePaymentDialog from "./SalePaymentDialog";
import CompletedSaleDialog from "./CompletedSaleDialog";
export default function VentaWorkspace({ onRequestClose, onSaleCommitted }: SaleWorkspaceProps = {}) {
  const { sucursalActiva, cargandoSucursales, negocio, perfil } = useAuth();

  return <VentaSucursal key={JSON.stringify([negocio?.id, perfil?.id, sucursalActiva?.id])} sucursalActiva={sucursalActiva} cargandoSucursales={cargandoSucursales} onRequestClose={onRequestClose} onSaleCommitted={onSaleCommitted} />;
}
function VentaSucursal(props: Pick<ReturnType<typeof useAuth>, "sucursalActiva" | "cargandoSucursales"> & SaleWorkspaceProps) {
  const { onRequestClose, sucursalActiva, negocio, puedeAdministrar, procesandoCobro, cobroEnCurso, pendingSale, pendingReady, pendingStorageError, recoveryRows, recoveryLoading, recoveryError, reloadRecovery, ownRecovery, repairDamagedReference, cameraOpen, setCameraOpen, scanStatus, setScanStatus, cart, setCart, cantidadesKg, setCantidadesKg, loading, error, catalogWarning, catalogPage, catalogHasMore, previousCatalogPage, nextCatalogPage, retryCatalog, search, setSearch, mostrarPago, mostrarCarritoMovil, setMostrarCarritoMovil, metodoPago, setMetodoPago, efectivoRecibido, setEfectivoRecibido, ventaCompletada, paymentSettings, whatsappTransferencia, setWhatsappTransferencia, errorTransferencia, setErrorTransferencia, manualKind, setManualKind, manualValue, setManualValue, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, productosFiltrados, procesarEscaneo, agregarProducto, aumentarCantidad, disminuirCantidad, eliminarProducto, vaciarCarrito, subtotal, total, discount, totalProductos, efectivo, cambio, efectivoInsuficiente, abrirCobro, cerrarCobro, cerrarCobroDesdeFondo, cerrarVentaCompletada, cobrarVenta, enviarDatosTransferencia, enviarTicketWhatsApp, formatoDinero, requestClose } = useSalesController(props);
  return (
    <>
    <main className={"min-h-screen bg-slate-50 p-5 text-slate-900 md:p-10" + (onRequestClose ? " pos-quick-sale-main" : "")}>
      <div className="mx-auto max-w-7xl">

        {/* ENCABEZADO */}

        {onRequestClose ? <div className="pos-quick-sale-heading">
          <div>
          <h1 className="text-3xl font-bold" id="pos-quick-sale-title">
            Nueva venta
          </h1>

          <p className="mt-2 text-slate-500">
            Selecciona los productos de esta venta
          </p>
          </div>
          <button type="button" aria-label="Cerrar nueva venta" className="pos-quick-sale-close" onClick={requestClose} disabled={procesandoCobro || !!pendingSale}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
        </div> : <div>
          <h1 className="text-3xl font-bold">Nueva venta</h1>
          <p className="mt-2 text-slate-500">Selecciona los productos de esta venta</p>
        </div>}

        {pendingStorageError && (
          <div role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 p-4 text-red-800">
            {pendingStorageError}
            <button type="button" disabled={procesandoCobro || recoveryLoading} onClick={() => void repairDamagedReference()} className="ml-2 underline font-medium">Revisé el historial: reparar referencia local</button>
          </div>
        )}
        <SaleReconciliationPanel rows={recoveryRows} loading={recoveryLoading} error={recoveryError} busy={procesandoCobro} onRefresh={() => void reloadRecovery().catch(() => {})} formatoDinero={formatoDinero} />
        {pendingReady && pendingSale && (
          <PendingSaleDialog pendingSale={pendingSale} recovery={ownRecovery} procesandoCobro={procesandoCobro} onRetry={() => void cobrarVenta(true)} formatoDinero={formatoDinero} onExit={onRequestClose ? () => { if (!cobroEnCurso.current && !procesandoCobro) onRequestClose(); } : undefined} />
        )}

        {/* CONTENIDO */}

        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_420px]">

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
      />
          <DesktopSaleCart
        cart={cart}
        setCart={setCart}
        cantidadesKg={cantidadesKg}
        setCantidadesKg={setCantidadesKg}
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
      <MobileSaleCart
        cart={cart}
        setCart={setCart}
        cantidadesKg={cantidadesKg}
        setCantidadesKg={setCantidadesKg}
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
        puedeAdministrar={puedeAdministrar}
        procesandoCobro={procesandoCobro}
        pendingSale={pendingSale}
        pendingReady={pendingReady}
        cart={cart}
        mostrarPago={mostrarPago}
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
        pendingSale={pendingSale}
        pendingReady={pendingReady}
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
