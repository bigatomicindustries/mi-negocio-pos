"use client";
import {PageLoading} from "../components/RouteLoading";
import { Button } from "../components/ui";
import { usePurchasesController } from "./usePurchasesController";
import PurchasesTable from "./PurchasesTable";
import NewPurchaseDialog from "./NewPurchaseDialog";
import NewSupplierDialog from "./NewSupplierDialog";
import NewPurchaseProductDialog from "./NewPurchaseProductDialog";
import PurchaseDetailsDialog from "./PurchaseDetailsDialog";
import SupplierReturnDialog from "./SupplierReturnDialog";
import CancelPurchaseDialog from "./CancelPurchaseDialog";
export default function ComprasPage() {
  const { displaySnapshot, puedeAdministrar, cargando, compras, loading, error, productos, mostrarNuevaCompra, setMostrarNuevaCompra, busqueda, setBusqueda, itemsCompra, productosFiltrados, agregarProducto, cambiarCantidad, cambiarCosto, eliminarProducto, totalCompra, notas, setNotas, guardando, proveedores, proveedorId, setProveedorId, mostrarNuevoProveedor, setMostrarNuevoProveedor, nombreProveedor, setNombreProveedor, telefonoProveedor, setTelefonoProveedor, emailProveedor, setEmailProveedor, guardandoProveedor, compraSeleccionada, setCompraSeleccionada, itemsDetalle, setItemsDetalle, cargandoDetalle, sesionCaja, pagarDesdeCaja, setPagarDesdeCaja, mostrarNuevoProducto, setMostrarNuevoProducto, nombreNuevoProducto, setNombreNuevoProducto, codigoNuevoProducto, setCodigoNuevoProducto, costoNuevoProducto, setCostoNuevoProducto, precioNuevoProducto, setPrecioNuevoProducto, unidadNuevoProducto, setUnidadNuevoProducto, cantidadNuevoProducto, setCantidadNuevoProducto, guardandoProducto, mostrarCancelarCompra, setMostrarCancelarCompra, cancelandoCompra, errorCancelacion, setErrorCancelacion, mostrarDevolucion, setMostrarDevolucion, itemsDevolucion, setItemsDevolucion, confirmandoDevolucion, setConfirmandoDevolucion, cargandoDevolucion, registrandoDevolucion, reembolsoACaja, setReembolsoACaja, notasDevolucion, setNotasDevolucion, pending, pendingReady, pendingBusy, pendingStatus, pendingMessage, confirmation, storageError, blocked, submitPurchaseOperation, acknowledgePurchaseOperation, formatoDinero, formatoFecha, nombreProveedorDeCompra, abrirDevolucion, registrarDevolucion, abrirCompra, abrirNuevaCompra, cancelarCompra, crearProveedor, crearProducto, registrarCompra, totalDevolucion, purchaseQuote, returnQuote, branchViewReady, branchReady } = usePurchasesController();
if (cargando) return <PageLoading path="/compras"/>;

if (!puedeAdministrar) {
  return (
    <main className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8">
        <h1 className="text-2xl font-bold text-slate-900">
          Acceso restringido
        </h1>

        <p className="mt-2 text-slate-500">
          No tienes permisos para administrar compras.
        </p>

      </div>
    </main>
  );
}

return (
  <main className="min-h-screen bg-slate-50 px-6 py-12 text-slate-900">
      <div className="mx-auto max-w-6xl">

        {/* ENCABEZADO */}

        <div className="flex items-start justify-between gap-6">
          <div>
            <h1 className="text-3xl font-bold">
              Compras
            </h1>

            <p className="mt-2 text-slate-500">
              Registra compras de mercancía y entradas de inventario.
            </p>
          </div>

          <Button onClick={abrirNuevaCompra} disabled={blocked}>+ Nueva compra</Button>

        </div>

        {confirmation&&<p role="status" className="mt-6 break-words rounded-xl border border-green-200 bg-green-50 p-4 text-green-800">{confirmation}</p>}
        {storageError&&<p role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{storageError}</p>}
        {pending&&<section role="region" aria-label="Operación de compra pendiente" className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
          <h2 className="font-bold">{(pending.kind==="purchase"?"Compra":"Devolución")+(pendingStatus==="committed"?" registrada · por conciliar":pendingStatus==="rejected"?" rechazada · por revisar":" pendiente de confirmación")}</h2>
          <p className="mt-2 break-all text-sm">Folio: {pending.args.p_number}</p>
          <p className="text-sm">Sucursal: {pending.branchName} · {pending.args.p_items.length} partida(s)</p>
          <p className="mt-2 text-sm">{pendingStatus==="committed"?"El servidor confirma que la operación ya se registró. Verifica el folio antes de conciliar.":pendingStatus==="rejected"?pendingMessage||"El servidor confirma que la operación fue rechazada.":"No registres una operación nueva. Se recuperará el resultado original sin repetir movimientos de inventario ni caja."}</p>
          <button type="button" disabled={pendingBusy||!pendingReady} onClick={()=>void (pendingStatus==="pending"?submitPurchaseOperation(null):acknowledgePurchaseOperation())} className="mt-4 rounded-xl bg-amber-900 px-4 py-2 font-semibold text-white disabled:opacity-50">{pendingBusy?"Confirmando…":pendingStatus==="pending"?"Reintentar confirmación":"Entendido, conciliar"}</button>
        </section>}
        {/* ERROR */}

        {error && (
          <div className="mt-8 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-red-700">
            {error}
          </div>
        )}

        {/* CONTENIDO */}

        <PurchasesTable
        compras={displaySnapshot?.compras??compras}
        loading={loading}
        cached={!!displaySnapshot}
        abrirCompra={abrirCompra}
        nombreProveedorDeCompra={displaySnapshot?(id=>id?displaySnapshot.proveedores.find(p=>p.id===id)?.name??"Proveedor no encontrado":"Sin proveedor"):nombreProveedorDeCompra}
        formatoFecha={formatoFecha}
        formatoDinero={formatoDinero}
      />

      </div>
      {branchViewReady&&<fieldset disabled={!branchReady} className="contents">
      <NewPurchaseDialog
        productos={productos}
        mostrarNuevaCompra={mostrarNuevaCompra}
        setMostrarNuevaCompra={setMostrarNuevaCompra}
        busqueda={busqueda}
        setBusqueda={setBusqueda}
        itemsCompra={itemsCompra}
        productosFiltrados={productosFiltrados}
        agregarProducto={agregarProducto}
        cambiarCantidad={cambiarCantidad}
        cambiarCosto={cambiarCosto}
        eliminarProducto={eliminarProducto}
        totalCompra={totalCompra}
        purchaseQuote={purchaseQuote}
        notas={notas}
        setNotas={setNotas}
        guardando={guardando}
        proveedores={proveedores}
        proveedorId={proveedorId}
        setProveedorId={setProveedorId}
        setMostrarNuevoProveedor={setMostrarNuevoProveedor}
        setNombreProveedor={setNombreProveedor}
        setTelefonoProveedor={setTelefonoProveedor}
        setEmailProveedor={setEmailProveedor}
        sesionCaja={sesionCaja}
        pagarDesdeCaja={pagarDesdeCaja}
        setPagarDesdeCaja={setPagarDesdeCaja}
        setMostrarNuevoProducto={setMostrarNuevoProducto}
        setNombreNuevoProducto={setNombreNuevoProducto}
        setCodigoNuevoProducto={setCodigoNuevoProducto}
        setCostoNuevoProducto={setCostoNuevoProducto}
        setPrecioNuevoProducto={setPrecioNuevoProducto}
        setUnidadNuevoProducto={setUnidadNuevoProducto}
        setCantidadNuevoProducto={setCantidadNuevoProducto}
        pending={pending}
        blocked={blocked}
        formatoDinero={formatoDinero}
        registrarCompra={registrarCompra}
      />
      <NewSupplierDialog
        mostrarNuevoProveedor={mostrarNuevoProveedor}
        setMostrarNuevoProveedor={setMostrarNuevoProveedor}
        nombreProveedor={nombreProveedor}
        setNombreProveedor={setNombreProveedor}
        telefonoProveedor={telefonoProveedor}
        setTelefonoProveedor={setTelefonoProveedor}
        emailProveedor={emailProveedor}
        setEmailProveedor={setEmailProveedor}
        guardandoProveedor={guardandoProveedor}
        crearProveedor={crearProveedor}
      />
      <NewPurchaseProductDialog
        mostrarNuevoProducto={mostrarNuevoProducto}
        setMostrarNuevoProducto={setMostrarNuevoProducto}
        nombreNuevoProducto={nombreNuevoProducto}
        setNombreNuevoProducto={setNombreNuevoProducto}
        codigoNuevoProducto={codigoNuevoProducto}
        setCodigoNuevoProducto={setCodigoNuevoProducto}
        costoNuevoProducto={costoNuevoProducto}
        setCostoNuevoProducto={setCostoNuevoProducto}
        precioNuevoProducto={precioNuevoProducto}
        setPrecioNuevoProducto={setPrecioNuevoProducto}
        unidadNuevoProducto={unidadNuevoProducto}
        setUnidadNuevoProducto={setUnidadNuevoProducto}
        cantidadNuevoProducto={cantidadNuevoProducto}
        setCantidadNuevoProducto={setCantidadNuevoProducto}
        guardandoProducto={guardandoProducto}
        crearProducto={crearProducto}
      />
      <PurchaseDetailsDialog
        productos={productos}
        compraSeleccionada={compraSeleccionada}
        setCompraSeleccionada={setCompraSeleccionada}
        itemsDetalle={itemsDetalle}
        setItemsDetalle={setItemsDetalle}
        cargandoDetalle={cargandoDetalle}
        setMostrarCancelarCompra={setMostrarCancelarCompra}
        setErrorCancelacion={setErrorCancelacion}
        cargandoDevolucion={cargandoDevolucion}
        blocked={blocked}
        formatoDinero={formatoDinero}
        formatoFecha={formatoFecha}
        nombreProveedorDeCompra={nombreProveedorDeCompra}
        abrirDevolucion={abrirDevolucion}
      />
      <SupplierReturnDialog
        productos={productos}
        compraSeleccionada={compraSeleccionada}
        sesionCaja={sesionCaja}
        mostrarDevolucion={mostrarDevolucion}
        setMostrarDevolucion={setMostrarDevolucion}
        itemsDevolucion={itemsDevolucion}
        setItemsDevolucion={setItemsDevolucion}
        confirmandoDevolucion={confirmandoDevolucion}
        setConfirmandoDevolucion={setConfirmandoDevolucion}
        registrandoDevolucion={registrandoDevolucion}
        reembolsoACaja={reembolsoACaja}
        setReembolsoACaja={setReembolsoACaja}
        notasDevolucion={notasDevolucion}
        setNotasDevolucion={setNotasDevolucion}
        pending={pending}
        blocked={blocked}
        formatoDinero={formatoDinero}
        registrarDevolucion={registrarDevolucion}
        totalDevolucion={totalDevolucion}
        returnQuote={returnQuote}
      />
      <CancelPurchaseDialog
        compraSeleccionada={compraSeleccionada}
        mostrarCancelarCompra={mostrarCancelarCompra}
        setMostrarCancelarCompra={setMostrarCancelarCompra}
        cancelandoCompra={cancelandoCompra}
        errorCancelacion={errorCancelacion}
        cancelarCompra={cancelarCompra}
      />
      </fieldset>}
    </main>
  );
}
