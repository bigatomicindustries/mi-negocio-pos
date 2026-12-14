"use client";

import { useEffect, useRef, useState } from "react";
import { loadSaleReturnDetails } from "./sale-return-service";
import { imprimirTicket } from "@/lib/imprimirTicket";
import { useAuth } from "@/context/AuthContext";
import { useDurableOperation } from "@/lib/pos-durable-operation";
import type { Props,DetalleDevolucion,DetalleDevolucionItem } from "./types";
import { normalizeReturnQuantity } from "./return-rules";
import { useReturnQuote } from "./useReturnQuote";
export function useSaleDetailController({
  venta,
  items,
  onCerrar,
}: Props) {
const { puedeAdministrar, negocio, perfil } = useAuth();

const [detalleDevolucion, setDetalleDevolucion] =
  useState<DetalleDevolucion | null>(null);

const operation=useDurableOperation("sale_return",detalleDevolucion?.branch_id,venta?.id??null,puedeAdministrar?perfil?.id:undefined);
const [cargandoDevolucion, setCargandoDevolucion] =
  useState(false);

  const [mostrarModalDevolucion, setMostrarModalDevolucion] =
  useState(false);

const [cantidadesDevolucion, setCantidadesDevolucion] =
  useState<Record<string, number>>({});

const [mostrarConfirmacionDevolucion, setMostrarConfirmacionDevolucion] =
  useState(false);

const [motivoDevolucion, setMotivoDevolucion] =
  useState("");

  const [procesandoDevolucion, setProcesandoDevolucion] =
  useState(false);

const [errorDevolucion, setErrorDevolucion] =
  useState<string | null>(null);

  const requestIdDevolucionRef =
  useRef<string | null>(null);

  const inicioClickExterior = useRef<"detalle" | "devolucion" | "confirmacion" | null>(null);

async function cargarDetalleDevolucion(
  ventaId: string
) {
  setCargandoDevolucion(true);

  const { data,error }=await loadSaleReturnDetails(ventaId);

  if (error) {
    console.error(
      "Error cargando detalle de devolución:",
      error
    );

    setDetalleDevolucion(null);
    setCargandoDevolucion(false);

    return false;
  }

  setDetalleDevolucion(
    data as DetalleDevolucion
  );

  setCargandoDevolucion(false);

  return true;
}

useEffect(() => {
  if (!venta || !puedeAdministrar) {
    setDetalleDevolucion(null);
    return;
  }

  void cargarDetalleDevolucion(venta.id);
}, [venta, puedeAdministrar]);

const itemsSeleccionadosDevolucion = detalleDevolucion?.sale_id===venta?.id
  ? (detalleDevolucion?.items??[]).filter(item=>item.returnable&&Number(cantidadesDevolucion[item.sale_item_id]??0)>0)
  : [];
const selectedQuoteItems=itemsSeleccionadosDevolucion.map(item=>({sale_item_id:item.sale_item_id,quantity:Number(cantidadesDevolucion[item.sale_item_id])}));
const {quote,quoteLoading,quoteError,retryQuote}=useReturnQuote(venta?.id,selectedQuoteItems,mostrarModalDevolucion||mostrarConfirmacionDevolucion);
const totalDevolucion=quote?.total??0;
const importesDevolucion=Object.fromEntries((quote?.lines??[]).map(l=>[l.sale_item_id,l.subtotal]));
if (!venta) return null;

  const itemsVenta = items.filter(
    (item) => item.sale_id === venta.id
  );

  const costoVenta = itemsVenta.reduce(
    (suma, item) =>
      suma +
      Number(item.unit_cost) * Number(item.quantity),
    0
  );

  const utilidadVenta =
    Number(venta.total) - costoVenta;

  const formatoDinero = (cantidad: number) =>
    new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(cantidad);

  const formatoFecha = (fecha: string) =>
    new Date(fecha).toLocaleString("es-MX", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

function abrirModalDevolucion() {
  if (!detalleDevolucion?.can_create_return || !operation.ready || operation.row || operation.busy) {
    return;
  }

  const cantidadesIniciales: Record<string, number> = {};

  detalleDevolucion.items.forEach((item) => {
    if (item.returnable) {
      cantidadesIniciales[item.sale_item_id] = 0;
    }
  });

  requestIdDevolucionRef.current = null;
  setErrorDevolucion(null);
  setMotivoDevolucion("");
  setMostrarConfirmacionDevolucion(false);
  retryQuote();
  setCantidadesDevolucion(cantidadesIniciales);
  setMostrarModalDevolucion(true);
}

function hayCambiosDevolucion() {
  return motivoDevolucion !== "" ||
    Object.values(cantidadesDevolucion).some(cantidad => cantidad !== 0);
}

function cerrarDetalleDesdeExterior() {
  if (procesandoDevolucion || mostrarModalDevolucion || mostrarConfirmacionDevolucion) return;
  onCerrar();
}

function cerrarDevolucionDesdeExterior(conEntradaInvalida: boolean) {
  if (procesandoDevolucion || mostrarConfirmacionDevolucion || hayCambiosDevolucion() || conEntradaInvalida) return;
  cerrarModalDevolucion();
}

function cerrarConfirmacionDesdeExterior() {
  if (procesandoDevolucion || hayCambiosDevolucion()) return;
  cerrarConfirmacionDevolucion();
}

function cerrarModalDevolucion() {
  if (procesandoDevolucion) return;

  requestIdDevolucionRef.current = null;
  setErrorDevolucion(null);
  setMotivoDevolucion("");
  setMostrarConfirmacionDevolucion(false);
  setMostrarModalDevolucion(false);
  setCantidadesDevolucion({});
}

function cerrarConfirmacionDevolucion() {
  if (procesandoDevolucion) return;

  setMostrarConfirmacionDevolucion(false);
  setErrorDevolucion(null);
}

function abrirConfirmacionDevolucion() {
  if (itemsSeleccionadosDevolucion.length === 0) {
    setErrorDevolucion(
      "Selecciona al menos un producto para devolver."
    );
    return;
  }

  if(!quote){setErrorDevolucion("Espera una cotización válida del servidor.");return;}
  setErrorDevolucion(null);
  setMostrarConfirmacionDevolucion(true);
}

async function procesarDevolucion() {
 if(!venta||!detalleDevolucion||!quote||!itemsSeleccionadosDevolucion.length||procesandoDevolucion||!operation.ready||operation.row)return;
 setProcesandoDevolucion(true);setErrorDevolucion(null);
 try{
  const id=crypto.randomUUID();
  await operation.submit(id,{p_sale_id:venta.id,p_request_id:id,p_items:itemsSeleccionadosDevolucion.map(item=>({sale_item_id:item.sale_item_id,quantity:Number(cantidadesDevolucion[item.sale_item_id])})),p_reason:motivoDevolucion.trim()||null,p_expected_quote:quote});
  // The durable panel owns retry and acknowledgement, including after a reload.
  setMostrarConfirmacionDevolucion(false);setMostrarModalDevolucion(false);setCantidadesDevolucion({});setMotivoDevolucion("");
  await cargarDetalleDevolucion(venta.id);
 }finally{setProcesandoDevolucion(false);}
}
function cambiarCantidadDevolucion(
  item: DetalleDevolucionItem,
  valor: string
) {

  requestIdDevolucionRef.current = null;
setErrorDevolucion(null);

  const cantidadFinal=normalizeReturnQuantity(item,valor);
  if(cantidadFinal===null)return;
  retryQuote();

  setCantidadesDevolucion((actual) => ({
    ...actual,
    [item.sale_item_id]: cantidadFinal,
  }));
}


  function reimprimirTicket() {
    if (venta && negocio && itemsVenta.length > 0) imprimirTicket(negocio.name, venta, itemsVenta);
  }

  return { operation, refreshReturnDetails:()=>void cargarDetalleDevolucion(venta.id), venta, items, onCerrar, puedeAdministrar, negocio, detalleDevolucion, cargandoDevolucion, inicioClickExterior, abrirModalDevolucion, cerrarDetalleDesdeExterior, itemsVenta, costoVenta, utilidadVenta, formatoDinero, formatoFecha, reimprimirTicket, mostrarModalDevolucion, cantidadesDevolucion, errorDevolucion, cerrarDevolucionDesdeExterior, cerrarModalDevolucion, abrirConfirmacionDevolucion, cambiarCantidadDevolucion, itemsSeleccionadosDevolucion, totalDevolucion, importesDevolucion, quote, quoteLoading, quoteError, retryQuote, mostrarConfirmacionDevolucion, motivoDevolucion, setMotivoDevolucion, procesandoDevolucion, setErrorDevolucion, requestIdDevolucionRef, cerrarConfirmacionDesdeExterior, cerrarConfirmacionDevolucion, procesarDevolucion };
}
export type SaleDetailController=NonNullable<ReturnType<typeof useSaleDetailController>>;
