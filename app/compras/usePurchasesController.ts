"use client";

import {useDisplayCache} from "../components/DisplayCache";
import { useEffect, useMemo, useRef, useState } from "react";
import {parsePurchaseQuantity,type PurchaseSaleUnit,isPurchaseQuantity,pendingPurchaseKey,makePurchaseNumber,readPendingPurchase,clearPendingPurchase,confirmPurchaseReceipt,type PendingPurchase} from "@/lib/pendingWebPurchase";
import { supabase } from "../../lib/supabase";
import { runProtectedOperation } from "@/lib/pos-operation-lock";
import { getDurableOperation,prepareDurableOperation,confirmDurableOperation,acknowledgeDurableOperation,type DurableOperation } from "@/lib/pos-durable-operation";
import { useAuth } from "@/context/AuthContext";

import type { Compra, Producto, ItemDevolucion, ItemCompraGuardado, Proveedor, SesionCaja } from "./types";
import { usePurchaseCart } from "./usePurchaseCart";
import { usePurchaseQuote } from "./usePurchaseQuote";
import { loadPurchases,loadPurchaseProducts,loadSuppliers,loadPurchaseCash,loadSupplierReturnItems,loadPurchaseDetails } from "./purchase-service";

export function usePurchasesController() {
const {
  puedeAdministrar,
  negocio,
  perfil,
  cargando,
  sucursalActiva,
  cargandoSucursales,
} = useAuth();
  // A fresh identity on A → B → A prevents a late A response from being reused.
  const branchId=sucursalActiva?.id;
  const scopeKey=negocio?.id&&perfil?.id&&branchId&&!cargando&&!cargandoSucursales&&puedeAdministrar
    ? JSON.stringify([negocio.id,perfil.id,branchId]):"";
  const cache=useDisplayCache();
  const cacheKey="purchases:"+scopeKey;
  const viewScope=useMemo(()=>({key:scopeKey}),[scopeKey]);
  const viewScopeRef=useRef(viewScope);
  viewScopeRef.current=viewScope;
  const [dataScope,setDataScope]=useState<typeof viewScope|null>(null);
  const [draftScope,setDraftScope]=useState<typeof viewScope|null>(null);
  const [loadFailed,setLoadFailed]=useState(false);
  const detailRequest=useRef<AbortController|null>(null);
  const returnRequest=useRef<AbortController|null>(null);
  const [compras, setCompras] = useState<Compra[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [productos, setProductos] = useState<Producto[]>([]);
const [mostrarNuevaCompra, setMostrarNuevaCompra] = useState(false);

const { busqueda, setBusqueda, itemsCompra, setItemsCompra, productosFiltrados, agregarProducto, cambiarCantidad, cambiarCosto, eliminarProducto } = usePurchaseCart(productos);
const [notas, setNotas] = useState("");

const [guardando, setGuardando] = useState(false);

const [proveedores, setProveedores] = useState<Proveedor[]>([]);
const [proveedorId, setProveedorId] = useState("");

const [mostrarNuevoProveedor, setMostrarNuevoProveedor] =
  useState(false);

const [nombreProveedor, setNombreProveedor] = useState("");
const [telefonoProveedor, setTelefonoProveedor] = useState("");
const [emailProveedor, setEmailProveedor] = useState("");
const [guardandoProveedor, setGuardandoProveedor] =
  useState(false);
  const [compraSeleccionada, setCompraSeleccionada] =
  useState<Compra | null>(null);

  const [itemsDetalle, setItemsDetalle] =
  useState<ItemCompraGuardado[]>([]);

const [cargandoDetalle, setCargandoDetalle] =
  useState(false);

const [sesionCaja, setSesionCaja] =
  useState<SesionCaja | null>(null);

const [pagarDesdeCaja, setPagarDesdeCaja] =
  useState(false);

  const [mostrarNuevoProducto, setMostrarNuevoProducto] =
  useState(false);

const [nombreNuevoProducto, setNombreNuevoProducto] =
  useState("");

const [codigoNuevoProducto, setCodigoNuevoProducto] =
  useState("");

const [costoNuevoProducto, setCostoNuevoProducto] =
  useState("");

const [precioNuevoProducto, setPrecioNuevoProducto] =
  useState("");

const [unidadNuevoProducto, setUnidadNuevoProducto] = useState<PurchaseSaleUnit>("piece");
const [cantidadNuevoProducto, setCantidadNuevoProducto] = useState("1");
const creandoProducto = useRef(false);
const [guardandoProducto, setGuardandoProducto] =
  useState(false);

  const [mostrarCancelarCompra, setMostrarCancelarCompra] =
  useState(false);

const [cancelandoCompra, setCancelandoCompra] =
  useState(false);
const [errorCancelacion, setErrorCancelacion] = useState("");
const [revisionCompras, setRevisionCompras] = useState(0);

  const [mostrarDevolucion, setMostrarDevolucion] =
  useState(false);

const [itemsDevolucion, setItemsDevolucion] =
  useState<ItemDevolucion[]>([]);

  const [confirmandoDevolucion, setConfirmandoDevolucion] =
  useState(false);

const [cargandoDevolucion, setCargandoDevolucion] =
  useState(false);

const [registrandoDevolucion, setRegistrandoDevolucion] =
  useState(false);

const [reembolsoACaja, setReembolsoACaja] =
  useState(false);

const [notasDevolucion, setNotasDevolucion] =
  useState("");

const pendingKey=negocio?.id&&perfil?.id?pendingPurchaseKey(negocio.id,perfil.id):null;
const [pendingState,setPendingState]=useState<{key:string;operation:PendingPurchase|null;error:string;server?:DurableOperation|null}|null>(null);
const [pendingBusy,setPendingBusy]=useState(false);
const [confirmation,setConfirmation]=useState("");
const operationInFlight=useRef(false);
const scopeRef=useRef(pendingKey);
scopeRef.current=pendingKey;
const [pendingCheckedScope,setPendingCheckedScope]=useState<typeof viewScope|null>(null);
const pendingReady=!!scopeKey&&pendingCheckedScope===viewScope&&!!pendingKey&&pendingState?.key===pendingKey&&!pendingState.error;
const pending= pendingState?.key===pendingKey?pendingState.operation:null;
const storageError=pendingState?.key===pendingKey?pendingState.error:"";
const pendingStatus=pendingState?.key===pendingKey?pendingState.server?.status??"pending":"pending";
const pendingMessage=pendingState?.key===pendingKey?pendingState.server?.message??"":"";
const branchReady=!!scopeKey&&dataScope===viewScope&&draftScope===viewScope&&!loading&&!loadFailed;
const branchViewReady=!!scopeKey&&dataScope===viewScope&&draftScope===viewScope;
const blocked=!branchReady||!pendingReady||!!pending||pendingBusy||guardandoProveedor||guardandoProducto||cancelandoCompra;
// Recover across browsers: the server journal is authoritative. Keep support
// for a legacy local UUID so an upgrade never turns an uncertain purchase into
// a new one.
function fromServer(row:DurableOperation):PendingPurchase {
 if(row.kind!=="purchase"&&row.kind!=="supplier_return")throw new Error("Tipo de operación de compra inválido.");
 const branchName=row.branch_id===sucursalActiva?.id?sucursalActiva.name:row.branch_id;
 return {kind:row.kind==="purchase"?"purchase":"return",args:row.args,branchName} as PendingPurchase;
}
async function recoverPurchase(key:string,branchId:string,signal?:AbortSignal){
 const server=await getDurableOperation("purchase",branchId,null,signal);
 signal?.throwIfAborted();
 let local:PendingPurchase|null=null;
 try{local=readPendingPurchase(window.localStorage,key);}catch(e){if(!server)throw e;}
 if(server&&local&&server.operation_id!==local.args.p_client_operation_id)throw new Error("Existen dos referencias pendientes distintas. Revisa el historial antes de registrar otra compra.");
 return {server,operation:server?fromServer(server):local};
}
useEffect(()=>{
 if(!pendingKey||!scopeKey||!branchId||pendingBusy)return;
 const key=pendingKey,scope=viewScope,checkedBranch=branchId;
 let live=true,request:AbortController|null=null;
 async function sync(){
  if(operationInFlight.current)return;
  request?.abort();const controller=new AbortController();request=controller;
  const current=()=>live&&!controller.signal.aborted&&viewScopeRef.current===scope&&!operationInFlight.current;
  try{const {operation,server}=await recoverPurchase(key,checkedBranch,controller.signal);
   if(!current())return;
   setPendingCheckedScope(scope);
   setPendingState({key,operation,server,error:""});
   if(operation){setMostrarNuevaCompra(false);setMostrarDevolucion(false);setConfirmandoDevolucion(false);setCompraSeleccionada(null);}
  }catch(e){if(current()){setPendingCheckedScope(scope);setPendingState({key,operation:null,error:e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo consultar compras pendientes."});}}
 }
 const storage=(e:StorageEvent)=>{if(e.key===key||e.key===null)void sync();};
 void sync();window.addEventListener("storage",storage);window.addEventListener("focus",sync);
 const timer=window.setInterval(()=>{if(!document.hidden)void sync();},30000);
 return ()=>{live=false;request?.abort();window.clearInterval(timer);window.removeEventListener("storage",storage);window.removeEventListener("focus",sync);};
},[pendingKey,scopeKey,viewScope,branchId,pendingBusy]);
async function submitPurchaseOperation(candidate:PendingPurchase|null){
 if(!pendingKey||!pendingReady||!puedeAdministrar||!sucursalActiva?.id||operationInFlight.current)return;
 const key=pendingKey,branchId=sucursalActiva.id;
 if(candidate&&(!branchReady||blocked||candidate.args.p_branch_id!==branchId))return;
 const retryId=candidate?undefined:pending?.args.p_client_operation_id;
 if(!candidate&&!retryId)return;
 operationInFlight.current=true;setPendingBusy(true);setGuardando(candidate?.kind==="purchase");setRegistrandoDevolucion(candidate?.kind==="return");setError("");setConfirmation("");
 const current=()=>scopeRef.current===key;
 const run=async()=>{
  const recovered=await recoverPurchase(key,branchId);
  let op=recovered.operation,server=recovered.server;
  if(candidate&&op){
   if(current()){setPendingState({key,operation:op,server,error:""});setMostrarNuevaCompra(false);setMostrarDevolucion(false);setCompraSeleccionada(null);setError("Ya existe una operación pendiente. Confírmala antes de registrar otra.");}
   return;
  }
  if(!candidate&&op?.args.p_client_operation_id!==retryId){
   if(current()){setPendingState({key,operation:op,server,error:""});setError("La operación pendiente cambió o ya fue confirmada. Verifica el historial antes de continuar.");}
   return;
  }
  if(!op){if(!candidate)return;op=candidate;}
  if(!server)server=await prepareDurableOperation(op.kind==="purchase"?"purchase":"supplier_return",op.args.p_branch_id,null,op.args.p_client_operation_id,op.args);
  if(current()){setPendingState({key,operation:op,server,error:""});setMostrarNuevaCompra(false);setMostrarDevolucion(false);setConfirmandoDevolucion(false);setCompraSeleccionada(null);}
  const result=await confirmDurableOperation(server);
  const receipt=result.response?confirmPurchaseReceipt(result.response,op):result.status==="rejected"?{status:"rejected" as const,message:result.message||"Operación rechazada"}:null;
  if(!receipt)throw new Error("Respuesta de compra incompleta. Reintenta la misma operación.");
  if(current()){
   if(receipt.status==="committed"){setConfirmation((op.kind==="purchase"?"Compra":"Devolución")+" registrada correctamente: "+receipt.number);cache.clear();setRevisionCompras(v=>v+1);}
   else setError("El servidor confirmó que no se registró la operación: "+receipt.message);
  }
  // Do not acknowledge automatically: a crash before the result is seen must
  // leave the terminal receipt discoverable on another device.
  if(current())setPendingState({key,operation:op,server:result,error:""});
 };
 try{await runProtectedOperation(navigator.locks,key,candidate?"new":"retry",run,true);}
 catch(e){
  if(current()){
   try{const {operation,server}=await recoverPurchase(key,branchId);setPendingState({key,operation,server,error:""});}
   catch{setPendingState(old=>({key,operation:old?.key===key?old.operation:null,error:"No se pudo consultar el servidor. Actualiza y verifica el historial antes de registrar otra operación."}));}
   setError("Resultado incierto. Revisa la operación pendiente antes de repetir. "+(e&&typeof e==="object"&&"message" in e?String(e.message):""));
  }
 }finally{operationInFlight.current=false;setPendingBusy(false);setGuardando(false);setRegistrandoDevolucion(false);}
}

async function acknowledgePurchaseOperation(){
 if(!pendingKey||!pendingReady||!puedeAdministrar||!sucursalActiva?.id||!pending||pendingStatus==="pending"||operationInFlight.current)return;
 const key=pendingKey,branchId=sucursalActiva.id,id=pending.args.p_client_operation_id;
 operationInFlight.current=true;setPendingBusy(true);setError("");
 try{
  const {server,operation}=await recoverPurchase(key,branchId);
  if(!server||server.operation_id!==id||!operation||server.status==="pending")throw new Error("La operación cambió. Consulta su resultado antes de conciliar.");
  if(server.response)confirmPurchaseReceipt(server.response,operation);
  else if(server.status!=="rejected")throw new Error("Confirmación incompleta.");
  await acknowledgeDurableOperation(server);
  try{clearPendingPurchase(window.localStorage,key,id);}catch{/* no new legacy writes */}
  if(scopeRef.current===key){
   setPendingState({key,operation:null,error:""});setItemsCompra([]);setBusqueda("");setNotas("");setProveedorId("");setPagarDesdeCaja(false);
   setItemsDevolucion([]);setNotasDevolucion("");setReembolsoACaja(false);setItemsDetalle([]);
   if(server.status==="committed"){setConfirmation((operation.kind==="purchase"?"Compra":"Devolución")+" registrada correctamente: "+operation.args.p_number);cache.clear();setRevisionCompras(v=>v+1);}
  }
 }catch(e){if(scopeRef.current===key){setError("No se pudo conciliar. Consulta el estado antes de repetir. "+(e&&typeof e==="object"&&"message" in e?String(e.message):""));try{const {operation,server}=await recoverPurchase(key,branchId);setPendingState({key,operation,server,error:""});}catch{/* retain last known pending operation */}}}
 finally{operationInFlight.current=false;setPendingBusy(false);}
}

// Discard only unsubmitted branch-local state. The durable journal above is business-wide.
useEffect(()=>{
  setDraftScope(viewScope);
  setMostrarNuevaCompra(false);setMostrarNuevoProducto(false);setMostrarNuevoProveedor(false);
  setMostrarCancelarCompra(false);setMostrarDevolucion(false);setConfirmandoDevolucion(false);
  setCompraSeleccionada(null);setItemsDetalle([]);setItemsDevolucion([]);
  setItemsCompra([]);setBusqueda("");setNotas("");setProveedorId("");setPagarDesdeCaja(false);
  setNotasDevolucion("");setReembolsoACaja(false);setErrorCancelacion("");
  setNombreProveedor("");setTelefonoProveedor("");setEmailProveedor("");
  setNombreNuevoProducto("");setCodigoNuevoProducto("");setCostoNuevoProducto("");setPrecioNuevoProducto("");
  setUnidadNuevoProducto("piece");setCantidadNuevoProducto("1");
  setCargandoDetalle(false);setCargandoDevolucion(false);setConfirmation("");
  return ()=>{detailRequest.current?.abort();returnRequest.current?.abort();};
},[viewScope]);

useEffect(()=>{
  const controller=new AbortController();
  const scope=viewScope;
  const current=()=>!controller.signal.aborted&&viewScopeRef.current===scope;
  setLoading(true);setLoadFailed(false);setError("");
  if(!scopeKey||!branchId){
    setCompras([]);setProductos([]);setProveedores([]);setSesionCaja(null);
    setDataScope(scope);setLoading(false);
    return ()=>controller.abort();
  }
  async function cargarCompras(){
    try{
      const [nextPurchases,nextProducts,nextSuppliers,nextCash]=await Promise.all([
        loadPurchases(branchId!,controller.signal),
        loadPurchaseProducts(branchId!,controller.signal),
        loadSuppliers(controller.signal),
        loadPurchaseCash(branchId!,controller.signal),
      ]);
      if(!current())return;
      // Publish one complete snapshot; never mix branch data or partial responses.
      cache.set(cacheKey,{compras:nextPurchases,proveedores:nextSuppliers});
      setCompras(nextPurchases);setProductos(nextProducts);setProveedores(nextSuppliers);setSesionCaja(nextCash);
      setDataScope(scope);setLoading(false);
    }catch(e){
      if(!current())return;
      controller.abort();cache.delete(cacheKey);
      setCompras([]);setProductos([]);setProveedores([]);setSesionCaja(null);
      setDataScope(scope);setLoadFailed(true);setLoading(false);
      setError(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron cargar los datos.");
    }
  }
  void cargarCompras();
  return ()=>controller.abort();
},[viewScope,scopeKey,branchId,revisionCompras,cache,cacheKey]);

  const formatoDinero = (cantidad: number|null) => cantidad===null?"—":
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

    function nombreProveedorDeCompra(
  supplierId: string | null
) {
  if (!supplierId) return "Sin proveedor";

  const proveedor = proveedores.find(
    (proveedor) => proveedor.id === supplierId
  );

  return proveedor?.name ?? "Proveedor no encontrado";
}


async function abrirDevolucion() {
  if (blocked || !compraSeleccionada) return;
  returnRequest.current?.abort();
  const controller=new AbortController();returnRequest.current=controller;
  const current=()=>!controller.signal.aborted&&viewScopeRef.current===viewScope;
  try {
    setCargandoDevolucion(true);
    setError("");

    const preparados=await loadSupplierReturnItems(compraSeleccionada.id,controller.signal);
    if(!current())return;
    setItemsDevolucion(preparados);
setNotasDevolucion("");
setReembolsoACaja(false);
setConfirmandoDevolucion(false);
setMostrarDevolucion(true);
  } catch (error: any) {
    if(!current())return;
    console.error(
      "Error preparando devolución:",
      error
    );

    setError(
      error?.message ||
        "No se pudo preparar la devolución."
    );
  } finally {
    if(current())setCargandoDevolucion(false);
  }
}

const purchaseItems=itemsCompra.map(i=>({product_id:i.product_id,quantity:i.quantity,unit_cost:i.unit_cost}));
const returnItems=itemsDevolucion.filter(i=>i.quantity_to_return>0).map(i=>({purchase_item_id:i.purchase_item_id,quantity:i.quantity_to_return}));
const purchaseQuote=usePurchaseQuote(sucursalActiva?.id,null,purchaseItems,mostrarNuevaCompra&&!blocked&&itemsCompra.every(i=>isPurchaseQuantity(i.quantity,i.sale_unit)&&Number.isFinite(i.unit_cost)&&i.unit_cost>=0));
const returnQuote=usePurchaseQuote(sucursalActiva?.id,compraSeleccionada?.id??null,returnItems,mostrarDevolucion&&!blocked&&!!compraSeleccionada&&itemsDevolucion.every(i=>i.quantity_to_return===0||(isPurchaseQuantity(i.quantity_to_return,i.sale_unit)&&i.quantity_to_return<=i.quantity_available)));
const totalCompra=purchaseQuote.quote?.total??null;
const totalDevolucion=returnQuote.quote?.total??null;
async function registrarDevolucion() {
  if(blocked||!compraSeleccionada||!sucursalActiva||!returnQuote.quote)return;
  if(itemsDevolucion.some(i=>i.quantity_to_return!==0&&(!isPurchaseQuantity(i.quantity_to_return,i.sale_unit)||i.quantity_to_return>i.quantity_available))){setError("Verifica las cantidades disponibles: hasta tres decimales para kg y enteros para piezas.");return;}
  const items=itemsDevolucion.filter(i=>i.quantity_to_return>0).map(i=>({purchase_item_id:i.purchase_item_id,quantity:Number(i.quantity_to_return)}));
  if(!items.length){setError("Selecciona al menos una cantidad positiva para devolver.");return;}
  if(reembolsoACaja&&!sesionCaja){setError("No hay una sesión de caja abierta para registrar el reembolso.");return;}
  const id=crypto.randomUUID();
  await submitPurchaseOperation({kind:"return",branchName:sucursalActiva.name,args:{
    p_client_operation_id:id,p_number:makePurchaseNumber("return",id),p_purchase_id:compraSeleccionada.id,
    p_notes:notasDevolucion.trim()||null,p_items:items.map(i=>({...i,expected_subtotal:returnQuote.quote!.lines.find(l=>l.id===i.purchase_item_id)!.subtotal})),p_cash_session_id:reembolsoACaja?sesionCaja!.id:null,p_branch_id:sucursalActiva.id
  }});
}

async function abrirCompra(compra: Compra) {
  if(!branchReady||!compras.some(c=>c.id===compra.id))return;
  detailRequest.current?.abort();returnRequest.current?.abort();
  const controller=new AbortController();detailRequest.current=controller;
  const current=()=>!controller.signal.aborted&&viewScopeRef.current===viewScope;
  try {
    setCompraSeleccionada(compra);
    setItemsDetalle([]);
    setCargandoDetalle(true);
    setError("");

    const next=await loadPurchaseDetails(compra.id,controller.signal);
    if(current())setItemsDetalle(next);
  } catch (error: any) {
    if(!current())return;
    console.error("Error cargando detalle de compra:", error);

    setError(
      error?.message ||
        "No se pudo cargar el detalle de la compra."
    );
  } finally {
    if(current())setCargandoDetalle(false);
  }
}


function abrirNuevaCompra() {
  if(blocked)return;
  setBusqueda("");
  setItemsCompra([]);
  setNotas("");
  setProveedorId("");
  setPagarDesdeCaja(false);
  setError("");
  setMostrarNuevaCompra(true);
}


async function cancelarCompra() {
  if (blocked || !compraSeleccionada || cancelandoCompra) return;
  const current=()=>viewScopeRef.current===viewScope;

  try {
    setCancelandoCompra(true);
    setErrorCancelacion("");
    setError("");

    const { error } = await supabase.rpc(
      "cancel_purchase",
      {
        p_purchase_id: compraSeleccionada.id,
      }
    );

    if (error) throw error;

    if(!current()){cache.clear();setRevisionCompras(v=>v+1);return;}
    // Actualizamos el historial sin recargar la página
    setCompras((actuales) =>
      actuales.map((compra) =>
        compra.id === compraSeleccionada.id
          ? {
              ...compra,
              status: "cancelled",
            }
          : compra
      )
    );

    // Actualizamos también la compra abierta
    setCompraSeleccionada((actual) =>
      actual
        ? {
            ...actual,
            status: "cancelled",
          }
        : null
    );

    setMostrarCancelarCompra(false);
    cache.clear();setRevisionCompras((actual) => actual + 1);
  } catch (error: any) {
    if(!current())return;
    console.log("Error cancelando compra:", error);

    setErrorCancelacion(
      error?.message ||
        "No se pudo cancelar la compra."
    );
  } finally {
    setCancelandoCompra(false);
  }
}

async function crearProveedor() {
  if(blocked||!mostrarNuevaCompra||!mostrarNuevoProveedor)return;
  const current=()=>viewScopeRef.current===viewScope;
  const nombre = nombreProveedor.trim();

  if (!nombre) {
    setError("Escribe el nombre del proveedor.");
    return;
  }

  try {
    setGuardandoProveedor(true);
    setError("");

    const { data, error } = await supabase
      .from("suppliers")
      .insert({
        name: nombre,
        phone: telefonoProveedor.trim() || null,
        email: emailProveedor.trim() || null,
      })
      .select("id, name, phone, email, notes")
      .single();

    if (error) throw error;

    if(!current()){cache.clear();setRevisionCompras(v=>v+1);return;}
    // Lo agregamos al catálogo sin recargar la página
    setProveedores((actuales) =>
      [...actuales, data].sort((a, b) =>
        a.name.localeCompare(b.name, "es")
      )
    );

    // Y queda seleccionado automáticamente
    setProveedorId(data.id);

    setNombreProveedor("");
    setTelefonoProveedor("");
    setEmailProveedor("");
    setMostrarNuevoProveedor(false);

  } catch (error: any) {
    if(!current())return;
    console.log("Error creando proveedor:", error);

    setError(
      error?.message ||
        "No se pudo crear el proveedor."
    );
  } finally {
    setGuardandoProveedor(false);
  }
}

async function crearProducto() {
  if (creandoProducto.current || blocked || !mostrarNuevaCompra) return;
  const current=()=>viewScopeRef.current===viewScope;
  const cantidad = parsePurchaseQuantity(cantidadNuevoProducto,unidadNuevoProducto);
  if (cantidad===null) {
    setError("Verifica la cantidad a recibir según la unidad.");
    return;
  }
  const nombre = nombreNuevoProducto.trim();

  if (!nombre) {
    setError("Escribe el nombre del producto.");
    return;
  }

  if (cargandoSucursales) return;

  if (!sucursalActiva) {
    setError("No hay una sucursal activa seleccionada.");
    return;
  }

  const costo = Number(costoNuevoProducto || 0);
  const precio = Number(precioNuevoProducto || 0);

  if (!Number.isFinite(costo) || !Number.isFinite(precio) || costo < 0 || precio < 0) {
    setError("El costo y el precio no pueden ser negativos.");
    return;
  }

  creandoProducto.current=true;
  try {
    setGuardandoProducto(true);
    setError("");

    // =========================
    // CREAR PRODUCTO
    // =========================

const { data: resultadoProducto, error } = await supabase.rpc(
  "create_product",
  {
    p_name: nombre,
    p_barcode: codigoNuevoProducto.trim() || null,
    p_cost_price: costo,
    p_sale_price: precio,
    p_initial_stock: 0,
    p_minimum_stock: 0,
    p_branch_id: sucursalActiva.id,
    p_sale_unit: unidadNuevoProducto,
  }
);

if (error) throw error;
if(!current()){cache.clear();setRevisionCompras(v=>v+1);return;}

// The RPC returns the persisted product and its unit. Do not send another
// create request just because a second catalog read failed.
const producto = resultadoProducto;
if (!producto?.product_id || producto.branch_id!==sucursalActiva.id || producto.sale_unit!==unidadNuevoProducto || Number(producto.stock)!==0) {
  throw new Error("El producto no pudo confirmarse. Revisa el catálogo antes de intentar crearlo nuevamente.");
}
const productoCreado: Producto = {
  id: producto.product_id,
  name: producto.name,
  barcode: producto.barcode,
  stock: Number(producto.stock),
  cost_price: Number(producto.cost_price),
  sale_price: Number(producto.sale_price),
  sale_unit: producto.sale_unit,
};

    // =========================
    // AGREGAR AL CATÁLOGO LOCAL
    // =========================

    setProductos((actuales) =>
      [...actuales, productoCreado].sort((a, b) =>
        a.name.localeCompare(b.name, "es")
      )
    );

    // =========================
    // AGREGAR A LA COMPRA
    // =========================

    setItemsCompra((actuales) => [
      ...actuales,
      {
        product_id: productoCreado.id,
        name: productoCreado.name,
        quantity: cantidad,
        sale_unit: productoCreado.sale_unit,
        unit_cost: productoCreado.cost_price,
      },
    ]);

    // =========================
    // LIMPIAR
    // =========================

    setNombreNuevoProducto("");
    setCodigoNuevoProducto("");
    setCostoNuevoProducto("");
    setPrecioNuevoProducto("");
    setUnidadNuevoProducto("piece");
    setCantidadNuevoProducto("1");
    setBusqueda("");
    setMostrarNuevoProducto(false);

  } catch (error: any) {
    if(!current())return;
    console.error("Error creando producto:", error);

    if (error?.code === "23505") {
      setError(
        "Ya existe un producto con ese código de barras."
      );
    } else {
      setError(
        error?.message ||
          "No se pudo crear el producto."
      );
    }
  } finally {
    creandoProducto.current=false;
    setGuardandoProducto(false);
  }
}

async function registrarCompra() {
  if(blocked||cargandoSucursales||!sucursalActiva||!purchaseQuote.quote)return;
  const items=itemsCompra.map(i=>({product_id:i.product_id,quantity:Number(i.quantity),unit_cost:Number(i.unit_cost)}));
  if(!items.length||itemsCompra.some(i=>!isPurchaseQuantity(i.quantity,i.sale_unit)||!Number.isFinite(i.unit_cost)||i.unit_cost<0)){setError("Verifica las cantidades: hasta tres decimales para kg, enteros para piezas y costos válidos.");return;}
  if(pagarDesdeCaja&&!sesionCaja){setError("No hay una sesión de caja abierta para pagar esta compra.");return;}
  const id=crypto.randomUUID();
  await submitPurchaseOperation({kind:"purchase",branchName:sucursalActiva.name,args:{
    p_client_operation_id:id,p_number:makePurchaseNumber("purchase",id),p_supplier_id:proveedorId||null,p_notes:notas.trim()||null,
    p_items:items.map(i=>({...i,expected_subtotal:purchaseQuote.quote!.lines.find(l=>l.id===i.product_id)!.subtotal})),p_cash_session_id:pagarDesdeCaja?sesionCaja!.id:null,p_branch_id:sucursalActiva.id
  }});
}

  const displaySnapshot=scopeKey&&!loadFailed&&(loading||dataScope!==viewScope)?cache.get<{compras:Compra[];proveedores:Proveedor[]}>(cacheKey):undefined;
  return { displaySnapshot, puedeAdministrar, cargando, compras:branchViewReady?compras:[], loading:loading||dataScope!==viewScope||cargandoSucursales, error:branchViewReady?error:"", productos, branchViewReady, branchReady, mostrarNuevaCompra, setMostrarNuevaCompra, busqueda, setBusqueda, itemsCompra, productosFiltrados, agregarProducto, cambiarCantidad, cambiarCosto, eliminarProducto, totalCompra, notas, setNotas, guardando, proveedores, proveedorId, setProveedorId, mostrarNuevoProveedor, setMostrarNuevoProveedor, nombreProveedor, setNombreProveedor, telefonoProveedor, setTelefonoProveedor, emailProveedor, setEmailProveedor, guardandoProveedor, compraSeleccionada, setCompraSeleccionada, itemsDetalle, setItemsDetalle, cargandoDetalle, sesionCaja, pagarDesdeCaja, setPagarDesdeCaja, mostrarNuevoProducto, setMostrarNuevoProducto, nombreNuevoProducto, setNombreNuevoProducto, codigoNuevoProducto, setCodigoNuevoProducto, costoNuevoProducto, setCostoNuevoProducto, precioNuevoProducto, setPrecioNuevoProducto, unidadNuevoProducto, setUnidadNuevoProducto, cantidadNuevoProducto, setCantidadNuevoProducto, guardandoProducto, mostrarCancelarCompra, setMostrarCancelarCompra, cancelandoCompra, errorCancelacion, setErrorCancelacion, mostrarDevolucion, setMostrarDevolucion, itemsDevolucion, setItemsDevolucion, confirmandoDevolucion, setConfirmandoDevolucion, cargandoDevolucion, registrandoDevolucion, reembolsoACaja, setReembolsoACaja, notasDevolucion, setNotasDevolucion, pending, pendingReady, pendingBusy, pendingStatus, pendingMessage, confirmation:branchViewReady?confirmation:"", storageError:pendingCheckedScope===viewScope?storageError:"", blocked, submitPurchaseOperation, acknowledgePurchaseOperation, formatoDinero, formatoFecha, nombreProveedorDeCompra, abrirDevolucion, registrarDevolucion, abrirCompra, abrirNuevaCompra, cancelarCompra, crearProveedor, crearProducto, registrarCompra, totalDevolucion, purchaseQuote, returnQuote };
}
export type PurchasesController = ReturnType<typeof usePurchasesController>;
