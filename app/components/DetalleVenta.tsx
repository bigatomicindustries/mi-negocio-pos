"use client";
import { useSaleDetailController } from "./sale-detail/useSaleDetailController";
import type { Props } from "./sale-detail/types";
import SaleDetailsDialog from "./sale-detail/SaleDetailsDialog";
import SaleReturnDialog from "./sale-detail/SaleReturnDialog";
import ConfirmSaleReturnDialog from "./sale-detail/ConfirmSaleReturnDialog";
export default function DetalleVenta(props:Props){
  const controller=useSaleDetailController(props);
  if(!controller)return null;
  const { venta, items, onCerrar, puedeAdministrar, negocio, detalleDevolucion, cargandoDevolucion, inicioClickExterior, abrirModalDevolucion, cerrarDetalleDesdeExterior, itemsVenta, costoVenta, utilidadVenta, formatoDinero, formatoFecha, reimprimirTicket, mostrarModalDevolucion, cantidadesDevolucion, errorDevolucion, cerrarDevolucionDesdeExterior, cerrarModalDevolucion, abrirConfirmacionDevolucion, cambiarCantidadDevolucion, itemsSeleccionadosDevolucion, totalDevolucion, importesDevolucion, quote, quoteLoading, quoteError, retryQuote, mostrarConfirmacionDevolucion, motivoDevolucion, setMotivoDevolucion, procesandoDevolucion, setErrorDevolucion, requestIdDevolucionRef, cerrarConfirmacionDesdeExterior, cerrarConfirmacionDevolucion, procesarDevolucion }=controller;
  return <>
    <SaleDetailsDialog esAdmin={controller.esAdmin} detailError={controller.detailError}
        operation={controller.operation}
        refreshReturnDetails={controller.refreshReturnDetails}
        venta={venta}
        items={items}
        onCerrar={onCerrar}
        puedeAdministrar={puedeAdministrar}
        negocio={negocio}
        detalleDevolucion={detalleDevolucion}
        cargandoDevolucion={cargandoDevolucion}
        inicioClickExterior={inicioClickExterior}
        abrirModalDevolucion={abrirModalDevolucion}
        cerrarDetalleDesdeExterior={cerrarDetalleDesdeExterior}
        itemsVenta={itemsVenta}
        costoVenta={costoVenta}
        utilidadVenta={utilidadVenta}
        formatoDinero={formatoDinero}
        formatoFecha={formatoFecha}
        reimprimirTicket={reimprimirTicket}
      />
    <SaleReturnDialog customAllowed={controller.customAllowed} customRefund={controller.customRefund} refundInputs={controller.refundInputs} limits={controller.limits} customParts={controller.customParts} baseReturnQuote={controller.baseReturnQuote} chooseRefundMode={controller.chooseRefundMode} changeRefundPart={controller.changeRefundPart} returnInput={controller.returnInput} invalidReturns={controller.invalidReturns}
        venta={venta}
        items={items}
        detalleDevolucion={detalleDevolucion}
        mostrarModalDevolucion={mostrarModalDevolucion}
        cantidadesDevolucion={cantidadesDevolucion}
        errorDevolucion={errorDevolucion}
        quoteLoading={quoteLoading}
        quoteError={quoteError}
        retryQuote={retryQuote}
        inicioClickExterior={inicioClickExterior}
        cerrarDevolucionDesdeExterior={cerrarDevolucionDesdeExterior}
        cerrarModalDevolucion={cerrarModalDevolucion}
        abrirConfirmacionDevolucion={abrirConfirmacionDevolucion}
        cambiarCantidadDevolucion={cambiarCantidadDevolucion}
        itemsSeleccionadosDevolucion={itemsSeleccionadosDevolucion}
        totalDevolucion={totalDevolucion}
         importesDevolucion={importesDevolucion}
        quote={quote}
        formatoDinero={formatoDinero}
      />
    <ConfirmSaleReturnDialog
        venta={venta}
        items={items}
        detalleDevolucion={detalleDevolucion}
        cantidadesDevolucion={cantidadesDevolucion}
        mostrarConfirmacionDevolucion={mostrarConfirmacionDevolucion}
        motivoDevolucion={motivoDevolucion}
        setMotivoDevolucion={setMotivoDevolucion}
        procesandoDevolucion={procesandoDevolucion}
        setErrorDevolucion={setErrorDevolucion}
        requestIdDevolucionRef={requestIdDevolucionRef}
        inicioClickExterior={inicioClickExterior}
        cerrarConfirmacionDesdeExterior={cerrarConfirmacionDesdeExterior}
        cerrarConfirmacionDevolucion={cerrarConfirmacionDevolucion}
        procesarDevolucion={procesarDevolucion}
        itemsSeleccionadosDevolucion={itemsSeleccionadosDevolucion}
        totalDevolucion={totalDevolucion}
         importesDevolucion={importesDevolucion}
        quote={quote}
        formatoDinero={formatoDinero}
      />
  </>;
}
