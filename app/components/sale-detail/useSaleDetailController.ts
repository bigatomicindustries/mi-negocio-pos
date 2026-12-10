"use client";

import { useEffect, useRef, useState } from "react";
import { loadSaleReturnDetails,commitSaleReturn } from "./sale-return-service";
import { imprimirTicket } from "@/lib/imprimirTicket";
import { useAuth } from "@/context/AuthContext";
import type { Props,DetalleDevolucion,DetalleDevolucionItem } from "./types";
import { normalizeReturnQuantity } from "./return-rules";
export function useSaleDetailController({
  venta,
  items,
  onCerrar,
}: Props) {
const { puedeAdministrar, negocio } = useAuth();

const [detalleDevolucion, setDetalleDevolucion] =
  useState<DetalleDevolucion | null>(null);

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
  if (!detalleDevolucion?.can_create_return) {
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

  setErrorDevolucion(null);
  setMostrarConfirmacionDevolucion(true);
}

async function procesarDevolucion() {
  if (!venta || !detalleDevolucion) return;

  if (itemsSeleccionadosDevolucion.length === 0) {
    setErrorDevolucion(
      "Selecciona al menos un producto para devolver."
    );
    return;
  }

  if (procesandoDevolucion) return;

  setProcesandoDevolucion(true);
  setErrorDevolucion(null);

if (!requestIdDevolucionRef.current) {
  requestIdDevolucionRef.current =
    crypto.randomUUID();
}

const requestId =
  requestIdDevolucionRef.current;

  const itemsParaDevolver =
    itemsSeleccionadosDevolucion.map((item) => ({
      sale_item_id: item.sale_item_id,
      quantity: Number(
        cantidadesDevolucion[item.sale_item_id]
      ),
    }));

  const {data,error}=await commitSaleReturn(venta.id,itemsParaDevolver,requestId,motivoDevolucion.trim()||null);

  if (error) {
    console.error(
      "Error registrando devolución:",
      error
    );

    setErrorDevolucion(error.message);
    setProcesandoDevolucion(false);
    return;
  }

  console.log(
    "Devolución registrada:",
    data
  );

const detalleActualizado =
  await cargarDetalleDevolucion(venta.id);

if (!detalleActualizado) {
  setErrorDevolucion(
    "La devolución se registró correctamente, pero no se pudo actualizar el detalle de la venta."
  );
  setProcesandoDevolucion(false);
  return;
}

requestIdDevolucionRef.current = null;

setMostrarConfirmacionDevolucion(false);
setMostrarModalDevolucion(false);
setCantidadesDevolucion({});
setMotivoDevolucion("");
setErrorDevolucion(null);
setProcesandoDevolucion(false);

alert("Devolución registrada correctamente.");
}

function cambiarCantidadDevolucion(
  item: DetalleDevolucionItem,
  valor: string
) {

  requestIdDevolucionRef.current = null;
setErrorDevolucion(null);

  const cantidadFinal=normalizeReturnQuantity(item,valor);
  if(cantidadFinal===null)return;

  setCantidadesDevolucion((actual) => ({
    ...actual,
    [item.sale_item_id]: cantidadFinal,
  }));
}

const itemsSeleccionadosDevolucion =
  detalleDevolucion?.items.filter(
    (item) =>
      item.returnable &&
      Number(
        cantidadesDevolucion[item.sale_item_id] ?? 0
      ) > 0
  ) ?? [];

const totalDevolucion =
  itemsSeleccionadosDevolucion.reduce(
    (total, item) =>
      total +
      Number(
        cantidadesDevolucion[item.sale_item_id] ?? 0
      ) *
        Number(item.unit_price),
    0
  );

  function reimprimirTicket() {
    if (venta && negocio && itemsVenta.length > 0) imprimirTicket(negocio.name, venta, itemsVenta);
  }

  return { venta, items, onCerrar, puedeAdministrar, negocio, detalleDevolucion, cargandoDevolucion, inicioClickExterior, abrirModalDevolucion, cerrarDetalleDesdeExterior, itemsVenta, costoVenta, utilidadVenta, formatoDinero, formatoFecha, reimprimirTicket, mostrarModalDevolucion, cantidadesDevolucion, errorDevolucion, cerrarDevolucionDesdeExterior, cerrarModalDevolucion, abrirConfirmacionDevolucion, cambiarCantidadDevolucion, itemsSeleccionadosDevolucion, totalDevolucion, mostrarConfirmacionDevolucion, motivoDevolucion, setMotivoDevolucion, procesandoDevolucion, setErrorDevolucion, requestIdDevolucionRef, cerrarConfirmacionDesdeExterior, cerrarConfirmacionDevolucion, procesarDevolucion };
}
export type SaleDetailController=NonNullable<ReturnType<typeof useSaleDetailController>>;
