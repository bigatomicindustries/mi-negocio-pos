"use client";
import { loadConfirmedSaleItems } from "./sales-checkout-service";
import { listRecoverableSales, prepareRecoverableSale, confirmRecoverableSale, acknowledgeRecoverableSale, type RecoveryRow } from "./sales-recovery-service";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saleDraftKey } from "@/lib/saleDrafts";
import { checkoutIntentKey,readCheckoutIntent } from "@/lib/pendingCheckoutIntent";
import { useSaleDrafts } from "./useSaleDrafts";
import { readPendingSale, savePendingSale, clearPendingSale, type PendingWebSale } from "@/lib/pendingWebSale";
import { runProtectedOperation, requireNewOperationLock } from "@/lib/pos-operation-lock";

import { confirmedTicketItems, ticketQuantity, type ConfirmedTicketItem } from "@/lib/confirmedTicket";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import {parseTender,paymentLabels,type PaymentParts} from "@/lib/mixedPayments";
import {manualMethods,type ManualPaymentMeta} from "@/lib/manualPayments";

import type { Product, CartItem, PaymentSettings } from "./types";
import { findCatalogBarcode,loadAffectedProducts } from "./sales-inventory-service";
import { useSalesCatalog } from "./useSalesCatalog";
import { useSaleQuote } from "./useSaleQuote";
import { addToCart,incrementCart,decrementCart,editCartQuantity,hasInvalidCart,quantityError } from "./sales-cart-rules";
export type SaleWorkspaceProps = { onRequestClose?: () => void; onSaleCommitted?: () => void };
export function useSalesController({ sucursalActiva, cargandoSucursales, onRequestClose, onSaleCommitted }: Pick<ReturnType<typeof useAuth>, "sucursalActiva" | "cargandoSucursales"> & SaleWorkspaceProps) {
  const { negocio, perfil, puedeAdministrar } = useAuth();
  const [procesandoCobro, setProcesandoCobro] = useState(false);
  const cobroEnCurso = useRef(false);
  const pendingKey = negocio?.id && perfil?.id && sucursalActiva?.id
    ? `pos:web-sale:v1:${negocio.id}:${perfil.id}:${sucursalActiva.id}`
    : null;
  const [pendingSale, setPendingSale] = useState<PendingWebSale | null>(null);
  const [loadedPendingKey, setLoadedPendingKey] = useState<string | null>(null);
  const [pendingStorageError, setPendingStorageError] = useState("");
  const [recoveryRows, setRecoveryRows] = useState<RecoveryRow[]>([]);
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const syncVersion = useRef(0);
  const reloadRecovery = useCallback(async (): Promise<PendingWebSale | null> => {
    if (!pendingKey || !sucursalActiva?.id) throw new Error("Selecciona una sucursal.");
    const version = ++syncVersion.current;
    setRecoveryLoading(true);
    try {
      const rows = await listRecoverableSales(sucursalActiva.id);
      const own = rows.find(row => row.own);
      let local: PendingWebSale | null = null;
      let damaged = false;
      try { local = readPendingSale(window.localStorage, pendingKey); } catch { damaged = true; }
      // A durable server operation takes priority. Never overwrite a different
      // legacy local UUID; it can be reconciled separately after the server one.
      const operation = own?.args ? { args: own.args, products: local?.args.p_client_operation_id === own.operation_id ? local.products : [] } : local;
      if (version === syncVersion.current) {
        setRecoveryRows(rows);
        setPendingSale(operation);
        setPendingStorageError(damaged && !operation ? "La referencia local está dañada. Verifica el historial de ventas antes de realizar otro cobro." : "");
        setRecoveryError("");
        setLoadedPendingKey(pendingKey);
      }
      if (damaged && !operation) throw new Error("La referencia local está dañada; verifica el historial.");
      return operation;
    } catch (error) {
      if (version === syncVersion.current) {
        setLoadedPendingKey(null);
        setRecoveryError(error instanceof Error ? error.message : "No se pudieron consultar las ventas por conciliar.");
      }
      throw error;
    } finally {
      if (version === syncVersion.current) setRecoveryLoading(false);
    }
  }, [pendingKey, sucursalActiva?.id]);

  useEffect(() => {
    if (!pendingKey) return;
    const sync = () => { if (!cobroEnCurso.current) void reloadRecovery().catch(() => {}); };
    const onStorage = (event: StorageEvent) => { if (event.key === pendingKey || event.key === null) sync(); };
    sync();
    const timer = window.setInterval(() => { if (!document.hidden) sync(); }, 30000);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", sync);
    return () => {
      syncVersion.current++;
      window.clearInterval(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", sync);
    };
  }, [pendingKey, reloadRecovery]);

  const pendingReady = !!pendingKey && loadedPendingKey === pendingKey && !pendingStorageError && !recoveryError;
  const ownRecovery = recoveryRows.find(row => row.own && row.operation_id === pendingSale?.args.p_client_operation_id);
  async function repairDamagedReference() {
    if (!pendingKey || !pendingStorageError || cobroEnCurso.current || !sucursalActiva?.id) return;
    if (!window.confirm("Confirma que revisaste el historial y los cobros del cliente. Solo se eliminará una referencia local ilegible, nunca una venta ni una operación del servidor.")) return;
    try {
      const rows = await listRecoverableSales(sucursalActiva.id);
      if (rows.some(row => row.own)) { await reloadRecovery(); return; }
      let damaged = false;
      try { readPendingSale(window.localStorage, pendingKey); } catch { damaged = true; }
      if (damaged) window.localStorage.removeItem(pendingKey);
      await reloadRecovery();
    } catch { alert("No se pudo reparar la referencia. No realices otro cobro sin verificar el historial."); }
  }
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanStatus, setScanStatus] = useState("");
  const draftKey=saleDraftKey(negocio?.id,perfil?.id,sucursalActiva?.id);
  const linkKey=checkoutIntentKey(negocio?.id,perfil?.id,sucursalActiva?.id);
  const drafts=useSaleDrafts(draftKey,pendingKey,linkKey);
  const activeDraft=drafts.book.active;
  const cart=activeDraft?.cart??[];
  const setCart=drafts.setCart;
  const manualKind=activeDraft?.manualKind??"percent",manualValue=activeDraft?.manualValue??"";
  const {setManualKind,setManualValue}=drafts;
  const [validatedDraft,setValidatedDraft]=useState<string|null>(null);
  const [draftInventoryError,setDraftInventoryError]=useState("");
  const [draftInventoryRetry,setDraftInventoryRetry]=useState(0);
  const draftReady=drafts.ready&&!drafts.error&&!cargandoSucursales;
  const draftInventoryReady=!activeDraft||validatedDraft===activeDraft.id;
  const draftBlocked=!draftReady||!draftInventoryReady||!!draftInventoryError;
  const invalidQuantity = hasInvalidCart(cart);
  useEffect(()=>{if(pendingReady&&pendingSale&&drafts.ready){try{drafts.consume(pendingSale.args.p_client_operation_id);}catch{/* recovery remains visible and checkout blocked */}}},[pendingReady,pendingSale?.args.p_client_operation_id,drafts.ready]);
  // Revalidate every restored/activated cart against the branch, including
  // products outside the visible catalog page; do not silently reduce quantities.
  useEffect(()=>{
   const id=activeDraft?.id,branch=sucursalActiva?.id;
   setValidatedDraft(null);setDraftInventoryError("");
   if(!id||!branch)return;
   let live=true;
   const ids=activeDraft.cart.map(i=>i.id);
   void loadAffectedProducts(branch,ids).then(products=>{
    if(!live)return;
    const byId=new Map(products.map(i=>[i.id,i]));
    setCart(current=>current.map(i=>{
     if(!ids.includes(i.id))return i;
     const fresh=byId.get(i.id);
     return fresh?{...i,...fresh,quantity:i.quantity,quantityDraft:i.quantityDraft}:{...i,stock:0};
    }));
    setValidatedDraft(id);
   }).catch(()=>{if(live)setDraftInventoryError("No se pudieron verificar las existencias del borrador.");});
   return()=>{live=false;};
  },[activeDraft?.id,sucursalActiva?.id,draftInventoryRetry]);
  function cambiarCantidadKg(id:string,raw:string){if(!cobroEnCurso.current&&draftReady&&!pendingSale)setCart(current=>editCartQuantity(current,id,raw));}
  const {search,setSearch,productosFiltrados,loading,error,catalogWarning,catalogPage,catalogHasMore,previousCatalogPage,nextCatalogPage,retryCatalog,refreshAffected}=useSalesCatalog(cargandoSucursales ? null : pendingKey, sucursalActiva?.id);
  const scanSequence = useRef(0);
  useEffect(() => () => { scanSequence.current++; }, []);
const [mostrarPago, setMostrarPago] = useState(false);
const tipoDescuentoAlAbrir = useRef<"percent" | "fixed">("percent");

const [mostrarCarritoMovil, setMostrarCarritoMovil] = useState(false);

const [metodoPago, setMetodoPago] =
  useState<"cash" | "card" | "transfer" | "point" | "payment_link" | "mixed">("cash");

const [pointTerminal, setPointTerminal] = useState<string | null>(null);
const [pointTerminalStatus, setPointTerminalStatus] = useState<"loading"|"ready"|"error">("loading");
useEffect(() => {
  let active = true;
  setPointTerminalStatus("loading");
  if (sucursalActiva?.id) void Promise.resolve(supabase.rpc("checkout_point_terminal", { p_branch_id: sucursalActiva.id }))
    .then(({data,error}) => { if (active) { setPointTerminal(error ? null : data ?? null); setPointTerminalStatus(error ? "error" : "ready"); } })
    .catch(() => { if(active){setPointTerminal(null);setPointTerminalStatus("error");} });
  else {setPointTerminal(null);setPointTerminalStatus("ready");}
  return () => { active = false; };
}, [sucursalActiva?.id, mostrarPago]);

const [efectivoRecibido, setEfectivoRecibido] = useState("");

const [ventaCompletada, setVentaCompletada] =
  useState<any>(null);

const [paymentSettings, setPaymentSettings] =
  useState<PaymentSettings | null>(null);

const [whatsappTransferencia, setWhatsappTransferencia] =
  useState("");

const [errorTransferencia, setErrorTransferencia] = useState("");
const {quoteRetry,setQuoteRetry,quote,quoteError,quoteReady:serverQuoteReady,manualInvalid,appliedManualKind,appliedManualValue}=useSaleQuote(cart,puedeAdministrar,sucursalActiva,invalidQuantity||draftBlocked,manualKind,manualValue);
const quoteReady=serverQuoteReady&&!draftBlocked;

// =========================
// CONFIGURACIÓN DE PAGOS
// =========================

useEffect(() => {
  async function cargarConfiguracionPagos() {
    const { data, error } = await supabase
      .from("business_payment_settings")
      .select(
        `
          bank_name,
          account_holder,
          clabe,
          account_number,
          transfer_enabled
        `
      )
      .maybeSingle();

    if (error) {
      console.error(
        "Error cargando configuración de pagos:",
        error
      );

      setPaymentSettings(null);
      return;
    }

    setPaymentSettings(data);
  }

  void cargarConfiguracionPagos();
}, []);

  // Update stock caps on cart items already visible on this page, preserving quantities.
  useEffect(() => {
    if (!productosFiltrados.length||!draftReady) return;
    const byId = new Map(productosFiltrados.map(p => [p.id, p]));
    setCart(items => {
      let changed = false;
      const next = items.map(item => {
        const fresh = byId.get(item.id);
        if (!fresh || fresh.stock === item.stock) return item;
        changed = true;
        return { ...item, stock: fresh.stock };
      });
      return changed ? next : items;
    });
  }, [productosFiltrados]);

async function procesarEscaneo(raw: string) {
  setCameraOpen(false);
  const code = raw.trim();
  if (!code || !sucursalActiva?.id || cobroEnCurso.current || pendingSale || !draftReady) return;
  const sequence = ++scanSequence.current;
  setScanStatus("Buscando código de barras…");
  try {
    const product = await findCatalogBarcode(sucursalActiva.id, code);
    if (scanSequence.current !== sequence || cobroEnCurso.current) return;
    if (!product) {
      setSearch(code);
      setScanStatus("Código " + code + " sin registrar en esta sucursal.");
      return;
    }
    const existing=cart.find(item=>item.id===product.id);
    if(existing?.quantityDraft!==undefined&&quantityError(existing)){setScanStatus("Corrige la cantidad de "+product.name+" en el carrito.");return;}
    const quantity = existing?.quantity ?? 0;
    const increment = product.sale_unit === "kg" ? (quantity ? 0.25 : Math.min(0.25, product.stock)) : 1;
    if (product.stock <= 0 || Number((quantity + increment).toFixed(3)) > product.stock) {
      setScanStatus("Existencias insuficientes para agregar " + product.name + ".");
      return;
    }
    agregarProducto(product);
    setSearch("");
    setScanStatus(product.name + " agregado al carrito.");
  } catch {
    if (scanSequence.current !== sequence) return;
    setScanStatus("No se pudo consultar el código de barras. Intenta de nuevo.");
  }
}

function agregarProducto(product: Product) {
  if (cobroEnCurso.current||!draftReady||pendingSale) return;
  setCart(currentCart=>addToCart(currentCart.map(item => item.id === product.id ? { ...item, stock: product.stock } : item),product));
}

  // =========================
  // AUMENTAR CANTIDAD
  // =========================

function aumentarCantidad(id: string) {if(cobroEnCurso.current||!draftReady||pendingSale)return;setCart(currentCart=>incrementCart(currentCart,id));}

  // =========================
  // DISMINUIR CANTIDAD
  // =========================

function disminuirCantidad(id: string) {if(cobroEnCurso.current||!draftReady||pendingSale)return;setCart(currentCart=>decrementCart(currentCart,id));}

  // =========================
  // ELIMINAR PRODUCTO
  // =========================

  function eliminarProducto(id: string) {
    if(cobroEnCurso.current||!draftReady||pendingSale)return;
    setCart((currentCart) =>
      currentCart.filter((item) => item.id !== id)
    );
  }

  // =========================
  // VACIAR CARRITO
  // =========================

  function vaciarCarrito() {
    if(cobroEnCurso.current||!draftReady||pendingSale)return;
    setCart([]);
  }
  function parkDraft(){if(!cobroEnCurso.current&&!pendingSale&&draftReady&&!mostrarPago){drafts.park();setMostrarCarritoMovil(false);}}
  function resumeDraft(id:string){if(!cobroEnCurso.current&&!pendingSale&&draftReady&&!mostrarPago){drafts.resume(id);setMostrarCarritoMovil(false);}}
  function discardDraft(id:string){if(!cobroEnCurso.current&&!pendingSale&&draftReady&&!mostrarPago&&window.confirm("¿Eliminar esta venta en espera sin cobrar?"))drafts.discard(id);}
  function claimLinkDraft(id:string){drafts.consume(id);setMostrarPago(false);setMostrarCarritoMovil(false);}


  // =========================
  // TOTALES
  // =========================

  const subtotal = useMemo(() => cart.reduce((sum,item)=>sum+Math.round(Number(item.sale_price)*item.quantity*100)/100,0),[cart]);
  const total = quote?Number(quote.total):Math.round(subtotal*100)/100;
  const discount = quote?Number(quote.discount):0;

const totalProductos = cart.length;

  const efectivo = parseTender(efectivoRecibido) ?? 0;
const cambio = Math.max(0, Math.round(efectivo*100)-Math.round(total*100))/100;
const efectivoInsuficiente = efectivo < total;
  
// =========================
// COBRAR VENTA
// =========================

const checkingTill=useRef(false);
const currentBranch=useRef(sucursalActiva?.id);
useEffect(()=>{currentBranch.current=sucursalActiva?.id;return()=>{currentBranch.current=undefined;};},[sucursalActiva?.id]);
async function abrirCobro() {
  if(checkingTill.current||!sucursalActiva||draftBlocked)return;
  if (invalidQuantity) { alert("Corrige las cantidades inválidas del carrito antes de cobrar."); return; }
  if (!quoteReady) { alert("Espera a que se verifique el precio de la venta."); return; }
  if (!draftReady||!activeDraft) return;
  if (!pendingReady || pendingSale) { alert("Verifica las ventas por conciliar antes de cobrar."); return; }
  try {
    checkingTill.current=true;
    requireNewOperationLock(navigator.locks,true);
    const {data,error}=await supabase.from("cash_sessions").select("id").eq("branch_id",sucursalActiva.id).eq("status","open").maybeSingle();
    if(currentBranch.current!==sucursalActiva.id)return;
    if(error)throw new Error("No se pudo comprobar la caja. Conservamos tu carrito. Intenta de nuevo.");
    if(!data?.id)throw new Error("La caja está cerrada. Abre la caja para cobrar. Conservamos tu carrito.");
    drafts.assertCurrent(activeDraft.id);
  } catch (error) {
    alert(error instanceof Error ? error.message : "No se pudo proteger el cobro.");
    return;
  } finally {checkingTill.current=false;}
  tipoDescuentoAlAbrir.current = manualKind;
  setMetodoPago("cash");
  setEfectivoRecibido("");
  setMostrarPago(true);
}

function cerrarCobro() {
  if (cobroEnCurso.current || pendingSale) return;
  setMostrarPago(false);
  setEfectivoRecibido("");
}

function cerrarCobroDesdeFondo() {
  const hayCambiosPendientes =
    metodoPago !== "cash" ||
    efectivoRecibido !== "" ||
    whatsappTransferencia !== "" ||
    (puedeAdministrar && (manualValue !== "" || manualKind !== tipoDescuentoAlAbrir.current));
  if (!pendingReady || procesandoCobro || hayCambiosPendientes) return;
  cerrarCobro();
}

function cerrarVentaCompletada() {
  // The ticket is already reconciled; closing it must not hide access to recovery/repair.
  if (procesandoCobro || cobroEnCurso.current) return;
  setVentaCompletada(null);
  setEfectivoRecibido("");
  setWhatsappTransferencia("");
  setErrorTransferencia("");
}

async function cobrarVenta(retry = false, mixedParts?: PaymentParts, paymentMeta?:ManualPaymentMeta) {
  if (!retry && invalidQuantity) { alert("Corrige las cantidades inválidas del carrito antes de cobrar."); return; }
  const freeSale=quoteReady&&total===0;
  if(!retry&&freeSale&&!puedeAdministrar){alert("Solo un administrador o gerente puede confirmar una venta sin importe por cobrar.");return;}
  if(!retry&&!freeSale&&metodoPago==="cash"&&(efectivoInsuficiente||efectivo<=0))return;
  if(!retry&&!freeSale&&metodoPago==='mixed' &&!mixedParts)return;
  if (!retry && !freeSale && metodoPago === "payment_link") return;
  if (cobroEnCurso.current || !pendingReady || !pendingKey || !sucursalActiva) return;
  if (!retry && (cart.length === 0 || !quoteReady || !activeDraft || draftBlocked)) {
    alert("Espera a que se verifique el precio de la venta.");
    return;
  }

  const key = pendingKey;
  const retryId = retry ? pendingSale?.args.p_client_operation_id : undefined;
  if (retry && !retryId) return;
  const branchId = sucursalActiva.id;
  scanSequence.current++;
  cobroEnCurso.current = true;
  setProcesandoCobro(true);

  const run = async () => {
    // Re-read the durable journal inside the browser lock. Across devices the
    // server also enforces a single unacknowledged operation per scope.
    let operation = await reloadRecovery();
    if (operation && !retry) {
      setPendingSale(operation);
      setMostrarPago(false);
      return;
    }
    if (retry && operation?.args.p_client_operation_id !== retryId) {
      setPendingSale(operation);
      alert("La operación pendiente cambió o ya fue confirmada. Verifica el historial antes de continuar.");
      return;
    }
    if (!operation) {
      if(!activeDraft)throw new Error("No hay borrador activo.");
      drafts.assertCurrent(activeDraft.id);
      if(linkKey&&readCheckoutIntent(window.localStorage,linkKey)?.operation===activeDraft.id)throw new Error("Recupera primero el enlace de pago de esta venta.");
      operation = {
        args: {
          p_client_operation_id: activeDraft.id,
          p_items: cart.map(item => ({ product_id: item.id, quantity: item.quantity })),
          p_paid_amount: freeSale ? 0 : metodoPago === "cash" ? efectivo : total,
          p_payment_method: freeSale ? "cash" : metodoPago === "point" || metodoPago === "payment_link" ? "card" : metodoPago,
          ...(!freeSale&&metodoPago === "mixed" && {p_payments:mixedParts}),
          ...(!freeSale&&paymentMeta&&Object.keys(paymentMeta).length>0&&{p_manual_payment_meta:paymentMeta}),
          ...(!freeSale&&metodoPago === "point" && {p_point: true as const, p_terminal_id: pointTerminal ?? ""}),
          p_branch_id: branchId,
          p_expected_total: total,
          p_manual_kind: appliedManualKind,
          p_manual_value: appliedManualValue,
        },
        products: cart.map(({id, name, sale_unit}) => ({id, name, sale_unit})),
      };
    }
    // The payment intent is written first with the same UUID as the draft.
    // If the browser closes here, hydration consumes only that draft and
    // recovery resumes this exact intent, never a new sale.
    const operationId=operation.args.p_client_operation_id;
    const manual=!operation.args.p_point&&manualMethods(operation.args.p_payment_method,operation.args.p_payments).length>0;
    const serverOwn=(await listRecoverableSales(branchId)).some(r=>r.own&&r.operation_id===operationId);
    // Manual authorization is checked before consuming the draft or saving a new
    // payment intent. A pending approval is not a sale or a payment.
    if(manual&&!serverOwn){
      if(!retry)drafts.assertCurrent(operationId);
      const {data,error}=await supabase.rpc("request_manual_payment_approval",{p_args:operation.args});
      if(error)throw new Error(error.message);
      if(data?.status==="pending"){alert("Autorización solicitada. Otro administrador o gerente debe aprobarla en Historial → Conciliación bancaria. Después vuelve a confirmar el mismo pago, sin cambiar sus datos.");return;}
      if(!["not_required","approved"].includes(data?.status))throw new Error("No se pudo verificar la autorización.");
      if(!retry){drafts.assertCurrent(operationId);if(linkKey&&readCheckoutIntent(window.localStorage,linkKey)?.operation===operationId)throw new Error("Recupera primero el enlace de pago de esta venta.");}
      // Server guard validates current policy and consumes approval atomically.
      // On response loss, the draft UUID lets the durable recovery claim it.
      await prepareRecoverableSale(operation);
    }
    if(!serverOwn&&!readPendingSale(window.localStorage,key)){
      if(!retry){drafts.assertCurrent(operationId);if(linkKey&&readCheckoutIntent(window.localStorage,linkKey)?.operation===operationId)throw new Error("Recupera primero el enlace de pago de esta venta.");}
      savePendingSale(window.localStorage,key,operation);
    }
    drafts.consume(operationId);
    setPendingSale(operation);
    setMostrarPago(false);
    // For Point, only prepare if the server has not already accepted the UUID.
    if(!manual&&(!retry||!operation.args.p_point||!serverOwn))await prepareRecoverableSale(operation);
    try{if(!readPendingSale(window.localStorage,key))savePendingSale(window.localStorage,key,operation);}catch{/* durable server intent exists */}

    const result = await confirmRecoverableSale(operation);
    if (result.status === "pending") return;
    if (result.status === "rejected") {
      // A known rollback is persisted; acknowledge only after the cashier sees it.
      const args=operation.args;
      const message="No se registró la venta: "+result.message+".";
      const cash=args.p_payment_method==="cash"&&!args.p_point;
      const restore=cash&&window.confirm(message+" Si NO recibiste efectivo o ya lo devolviste, ¿quieres recuperar los artículos en un carrito nuevo sin cobrar?");
      if(!cash)alert(message+" Verifica el pago del cliente antes de iniciar otra.");
      await acknowledgeRecoverableSale(operation);
      try { clearPendingSale(window.localStorage, key, operation.args.p_client_operation_id); } catch { /* preserve damaged reference for explicit review */ }
      setPendingSale(null);
      setQuoteRetry(n => n + 1);
      await reloadRecovery().catch(() => {});
      if(restore&&currentBranch.current===branchId){
        try{
          const products=await loadAffectedProducts(branchId,args.p_items.map(i=>i.product_id));
          const restored=args.p_items.map(i=>{
            const product=products.find(p=>p.id===i.product_id);
            if(!product)throw new Error("Un artículo ya no está disponible.");
            return {...product,quantity:i.quantity};
          });
          if(currentBranch.current===branchId)drafts.restore(restored,args.p_manual_kind??"percent",String(args.p_manual_value??""));
        }catch(e){alert("No se pudo recuperar el carrito. "+(e instanceof Error?e.message:"Revisa las existencias."));}
      }
      return;
    }
    const data = result.response;
    if (!data?.sale_id || !Array.isArray(data.lines)) {
      throw new Error("Respuesta de venta incompleta");
    }

    onSaleCommitted?.();
    // The sale is already committed. Read its actual persisted lines, never the cart.
    // Keep the idempotency key if this read fails so a retry cannot create a second sale.
    const {data:savedItems,error:itemsError}=await loadConfirmedSaleItems(data.sale_id);
    let ticketItems: ConfirmedTicketItem[];
    try {
      if (itemsError) throw itemsError;
      ticketItems = confirmedTicketItems(savedItems, data.total, data.lines.length);
    } catch (ticketError) {
      console.error("No se pudo recuperar el ticket confirmado:", ticketError);
      alert("La venta se registró. No vuelvas a cobrar al cliente. Reintenta la confirmación para recuperar el ticket.");
      return;
    }

    await acknowledgeRecoverableSale(operation);
    try { clearPendingSale(window.localStorage, key, operation.args.p_client_operation_id); } catch { /* preserve damaged reference for explicit review */ }
    setVentaCompletada({
      id: data.sale_id,
      created_at: data.created_at,
      user_name: perfil?.full_name ?? null,
      user_role: perfil?.role ?? null,
      number: data.number,
      total: Number(data.total),
      paid_amount: Number(data.paid_amount),
      change_due: Number(data.change_due),
      payment_method: data.payment_method,
      payment_parts: data.payment_parts,
      manual_payment_pending: manual,
      subtotal: Number(data.subtotal),
      discount: Number(data.discount),
      promotions: data.promotions ?? [],
      items: ticketItems,
    });
    setPendingSale(null);
    setMostrarPago(false);
    setMostrarCarritoMovil(false);
    setEfectivoRecibido("");
    // Only the submitted draft was consumed; do not erase a different draft.

    // Read affected stock from the database, never subtract from cached values.
    const affected = [...operation.args.p_items.map(item => item.product_id), ...(savedItems ?? []).map(item => item.product_id).filter((id): id is string => typeof id === "string")];
    await refreshAffected(affected);
    await reloadRecovery().catch(() => {});
  };

  try {
    await runProtectedOperation(navigator.locks, key, retry ? "retry" : "new", run,true);
  } catch (error) {
    console.error("Error inesperado al confirmar la venta:", error);
    await reloadRecovery().catch(() => {});
    alert(error instanceof Error ? error.message : "No se pudo confirmar el resultado. Revisa la operación pendiente antes de volver a cobrar.");
  } finally {
    cobroEnCurso.current = false;
    setProcesandoCobro(false);
  }
}

// =========================
// ENVIAR DATOS POR WHATSAPP
// =========================

function enviarDatosTransferencia() {
  setErrorTransferencia("");

  const telefono = whatsappTransferencia.replace(/\D/g, "");

  if (telefono.length !== 10) {
    setErrorTransferencia(
      "Escribe un número de WhatsApp de 10 dígitos."
    );
    return;
  }

  if (!paymentSettings?.transfer_enabled) {
    setErrorTransferencia(
      "Las transferencias no están habilitadas para este negocio."
    );
    return;
  }

  if (
    !paymentSettings.bank_name ||
    !paymentSettings.account_holder ||
    !paymentSettings.clabe
  ) {
    setErrorTransferencia(
      "Faltan datos bancarios en la configuración."
    );
    return;
  }

  const mensaje = [
    "Hola 👋",
    "",
    "Estos son los datos para realizar tu transferencia:",
    "",
    `Banco: ${paymentSettings.bank_name}`,
    `Titular: ${paymentSettings.account_holder}`,
    `CLABE: ${paymentSettings.clabe}`,
    paymentSettings.account_number
      ? `Cuenta: ${paymentSettings.account_number}`
      : "",
    "",
    `Monto: ${formatoDinero(total)}`,
    "",
    "Cuando realices la transferencia puedes enviar tu comprobante por este mismo medio.",
  ]
    .filter(Boolean)
    .join("\n");

  const url =
    `https://wa.me/52${telefono}` +
    `?text=${encodeURIComponent(mensaje)}`;

  window.open(
    url,
    "_blank",
    "noopener,noreferrer"
  );
}

// =========================
// ENVIAR TICKET POR WHATSAPP
// =========================

function enviarTicketWhatsApp() {
  if (!ventaCompletada) {
    return;
  }

  const telefono = whatsappTransferencia.replace(/\D/g, "");

  if (telefono.length !== 10) {
    alert(
      "No hay un número de WhatsApp válido para enviar el ticket."
    );
    return;
  }

  const metodo =
    ventaCompletada.total===0&&ventaCompletada.paid_amount===0 ? "Sin cobro (cortesía)" : ventaCompletada.payment_method === "mixed" ? "Mixto" : ventaCompletada.payment_method === "cash"
      ? "Efectivo"
      : ventaCompletada.payment_method === "card"
      ? "Tarjeta"
      : "Transferencia";

  const productos = ventaCompletada.items.map((item: ConfirmedTicketItem) => {
    return `${item.name}
${ticketQuantity(item)} × ${formatoDinero(item.unit_price)}
${formatoDinero(item.subtotal)}`;
  });

  const mensaje = [
    "🧾 TICKET DE COMPRA",
    "",
    `Folio: ${ventaCompletada.number}`,
    "",
    ...productos,
    "",
    "--------------------",
    ...(Number(ventaCompletada.discount)>0?[`Ahorro aplicado: ${formatoDinero(ventaCompletada.discount)}`]:[]),
    `Total: ${formatoDinero(ventaCompletada.total)}`,
    ...(ventaCompletada.payment_method==="mixed"?Object.entries(ventaCompletada.payment_parts??{}).map(([m,a])=>`${paymentLabels[m as keyof typeof paymentLabels]}: ${formatoDinero(Number(a))}`):[]),
    `Método de pago: ${metodo}`,
    "",
    "¡Gracias por tu compra! 🙌",
  ].join("\n");

  const url =
    `https://wa.me/52${telefono}` +
    `?text=${encodeURIComponent(mensaje)}`;

  window.open(
    url,
    "_blank",
    "noopener,noreferrer"
  );
}

  // =========================
  // FORMATO MXN
  // =========================

  const formatoDinero = (cantidad: number) =>
    new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(cantidad);

  // =========================
  // INTERFAZ
  // =========================

  function requestClose() {
    if (!onRequestClose || cobroEnCurso.current || procesandoCobro || pendingSale) return;
    if (cart.length>0&&!draftReady&&!window.confirm("No se pudo guardar el borrador. ¿Cerrar de todos modos?"))return;
    onRequestClose();
  }

  return { pointTerminal, pointTerminalStatus, onRequestClose, sucursalActiva, negocio, puedeAdministrar, procesandoCobro, cobroEnCurso, pendingSale, pendingReady, pendingStorageError, recoveryRows, recoveryLoading, recoveryError, reloadRecovery, ownRecovery, repairDamagedReference, cameraOpen, setCameraOpen, scanStatus, setScanStatus, cart, invalidQuantity, cambiarCantidadKg, loading, error, catalogWarning, catalogPage, catalogHasMore, previousCatalogPage, nextCatalogPage, retryCatalog, search, setSearch, mostrarPago, mostrarCarritoMovil, setMostrarCarritoMovil, metodoPago, setMetodoPago, efectivoRecibido, setEfectivoRecibido, ventaCompletada, paymentSettings, whatsappTransferencia, setWhatsappTransferencia, errorTransferencia, setErrorTransferencia, manualKind, setManualKind, manualValue, setManualValue, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, appliedManualValue, productosFiltrados, procesarEscaneo, agregarProducto, aumentarCantidad, disminuirCantidad, eliminarProducto, vaciarCarrito, subtotal, total, discount, totalProductos, efectivo, cambio, efectivoInsuficiente, abrirCobro, cerrarCobro, cerrarCobroDesdeFondo, cerrarVentaCompletada, cobrarVenta, enviarDatosTransferencia, enviarTicketWhatsApp, formatoDinero, requestClose, draftReady, draftBlocked, draftInventoryError, setDraftInventoryRetry, draftError:drafts.error, retryDrafts:drafts.reload, activeDraft, waitingDrafts:drafts.book.waiting, parkDraft, resumeDraft, discardDraft, assertDraftCurrent:drafts.assertCurrent, claimLinkDraft };
}
export type SalesController=ReturnType<typeof useSalesController>;
