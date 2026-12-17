"use client";

import { useEffect, useRef, useState } from "react";
import { loadSaleReturnDetails } from "./sale-return-service";
import { imprimirTicket } from "@/lib/imprimirTicket";
import { useAuth } from "@/context/AuthContext";
import { useDurableOperation } from "@/lib/pos-durable-operation";
import type { Props,DetalleDevolucion,DetalleDevolucionItem } from "./types";
import { normalizeReturnQuantity } from "./return-rules";
import { useReturnQuote } from "./useReturnQuote";
import {paymentMethods,refundLimits,parseRefundParts,type PaymentMethod} from "@/lib/mixedPayments";
const emptyRefundInputs=()=>({cash:"",card:"",transfer:""});
export function useSaleDetailController({
  venta,
  items,
  onCerrar,
}: Props) {
const { esAdmin, puedeAdministrar, negocio, perfil } = useAuth();

const [detalleDevolucion, setDetalleDevolucion] =
  useState<DetalleDevolucion | null>(null);

const operation=useDurableOperation("sale_return",detalleDevolucion?.branch_id,venta?.id??null,esAdmin?perfil?.id:undefined);
const [cargandoDevolucion, setCargandoDevolucion] =
  useState(false);

  const [mostrarModalDevolucion, setMostrarModalDevolucion] =
  useState(false);

const [returnInput,setReturnInput]=useState<Record<string,string>>({});
const [customRefund,setCustomRefund]=useState(false);
const [refundInputs,setRefundInputs]=useState<Record<PaymentMethod,string>>(emptyRefundInputs);
const [detailError,setDetailError]=useState("");
const detailRequest=useRef(0);
const cantidadesDevolucion:Record<string,number>={};
const invalidReturns:Record<string,boolean>={};
for(const item of detalleDevolucion?.items??[]){
  if(!item.returnable)continue;
  const n=normalizeReturnQuantity(item,returnInput[item.sale_item_id]??"");
  if(n===null)invalidReturns[item.sale_item_id]=true;
  cantidadesDevolucion[item.sale_item_id]=n??0;
}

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
  if(!esAdmin)return false;
  const id=++detailRequest.current;
  setCargandoDevolucion(true);
  setDetailError("");
  try{
    const {data,error}=await loadSaleReturnDetails(ventaId);
    if(id!==detailRequest.current)return false;
    if(error||!data||data.sale_id!==ventaId)throw error;
    setDetalleDevolucion(data as DetalleDevolucion);
    return true;
  }catch{
    if(id===detailRequest.current){
      setDetalleDevolucion(null);
      setDetailError("No se pudo consultar el saldo para devolución.");
    }
    return false;
  }finally{if(id===detailRequest.current)setCargandoDevolucion(false);}
}

useEffect(()=>{
  setDetalleDevolucion(null);
  setDetailError("");
  if(venta&&esAdmin)void cargarDetalleDevolucion(venta.id);
  return ()=>{detailRequest.current++;};
},[venta?.id,esAdmin]);

const itemsSeleccionadosDevolucion = esAdmin && !Object.keys(invalidReturns).length && detalleDevolucion?.sale_id===venta?.id
  ? (detalleDevolucion?.items??[]).filter(item=>item.returnable&&Number(cantidadesDevolucion[item.sale_item_id]??0)>0)
  : [];
const selectedQuoteItems=itemsSeleccionadosDevolucion.map(item=>({sale_item_id:item.sale_item_id,quantity:Number(cantidadesDevolucion[item.sale_item_id])}));
const activeQuote=mostrarModalDevolucion||mostrarConfirmacionDevolucion;
const baseQuote=useReturnQuote(venta?.id,selectedQuoteItems,activeQuote);
const limits=refundLimits(detalleDevolucion?.payment_parts,detalleDevolucion?.refunded_parts);
const customAllowed=esAdmin&&detalleDevolucion?.payment_method==="mixed"&&detalleDevolucion.custom_refund_allowed===true;
const customParts=customAllowed&&customRefund&&baseQuote.quote?parseRefundParts(refundInputs,limits,baseQuote.quote.total):null;
const allocated=useReturnQuote(venta?.id,selectedQuoteItems,activeQuote&&!!customParts,customParts??undefined);
const selected=customRefund?allocated:baseQuote;
const quote=selected.quote;
const quoteLoading=baseQuote.quoteLoading||selected.quoteLoading;
const quoteError=baseQuote.quoteError||selected.quoteError;
const retryQuote=()=>{baseQuote.retryQuote();allocated.retryQuote();if(venta)void cargarDetalleDevolucion(venta.id);};
function chooseRefundMode(custom:boolean){
 setCustomRefund(custom);setErrorDevolucion(null);
 if(custom)setRefundInputs(Object.fromEntries(paymentMethods.map(m=>[m,String(baseQuote.quote?.refund_parts?.[m]??0)])) as Record<PaymentMethod,string>);
}
function changeRefundPart(method:PaymentMethod,raw:string){setRefundInputs(v=>({...v,[method]:raw}));setErrorDevolucion(null);}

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

  requestIdDevolucionRef.current = null;
  setErrorDevolucion(null);
  setMotivoDevolucion("");
  setMostrarConfirmacionDevolucion(false);
  retryQuote();
  setReturnInput({});setCustomRefund(false);setRefundInputs(emptyRefundInputs());
  setMostrarModalDevolucion(true);
}

function hayCambiosDevolucion() {
  return motivoDevolucion !== "" ||
    Object.values(returnInput).some(raw=>raw!=="");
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
  setReturnInput({});setCustomRefund(false);setRefundInputs(emptyRefundInputs());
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
  setMostrarConfirmacionDevolucion(false);setMostrarModalDevolucion(false);setReturnInput({});setCustomRefund(false);setRefundInputs(emptyRefundInputs());setMotivoDevolucion("");
  await cargarDetalleDevolucion(venta.id);
 }finally{setProcesandoDevolucion(false);}
}
function cambiarCantidadDevolucion(
  item: DetalleDevolucionItem,
  valor: string
) {

  requestIdDevolucionRef.current = null;
setErrorDevolucion(null);

  setReturnInput(actual=>({...actual,[item.sale_item_id]:valor}));setCustomRefund(false);setRefundInputs(emptyRefundInputs());
}


  function reimprimirTicket() {
    if (venta && negocio && itemsVenta.length > 0) imprimirTicket(negocio.name, venta, itemsVenta);
  }

  return { customAllowed,customRefund,refundInputs,limits,customParts,baseReturnQuote:baseQuote.quote,chooseRefundMode,changeRefundPart,esAdmin,detailError,returnInput,invalidReturns,operation, refreshReturnDetails:()=>void cargarDetalleDevolucion(venta.id), venta, items, onCerrar, puedeAdministrar, negocio, detalleDevolucion, cargandoDevolucion, inicioClickExterior, abrirModalDevolucion, cerrarDetalleDesdeExterior, itemsVenta, costoVenta, utilidadVenta, formatoDinero, formatoFecha, reimprimirTicket, mostrarModalDevolucion, cantidadesDevolucion, errorDevolucion, cerrarDevolucionDesdeExterior, cerrarModalDevolucion, abrirConfirmacionDevolucion, cambiarCantidadDevolucion, itemsSeleccionadosDevolucion, totalDevolucion, importesDevolucion, quote, quoteLoading, quoteError, retryQuote, mostrarConfirmacionDevolucion, motivoDevolucion, setMotivoDevolucion, procesandoDevolucion, setErrorDevolucion, requestIdDevolucionRef, cerrarConfirmacionDesdeExterior, cerrarConfirmacionDevolucion, procesarDevolucion };
}
export type SaleDetailController=NonNullable<ReturnType<typeof useSaleDetailController>>;
