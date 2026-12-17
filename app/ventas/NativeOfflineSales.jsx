"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { runProtectedOperation } from "@/lib/pos-operation-lock";
import { readSaleDrafts, saleDraftKey } from "@/lib/saleDrafts";
import { checkoutIntentKey } from "@/lib/pendingCheckoutIntent";
import { assertOfflineIdentity, quoteReservedCash } from "@/lib/offline-operations.mjs";
import { activateDeviceCash, assertCartCurrent, cents, exclusive, hasVault, recordCash, refreshVault, saveVault, unlockVault, suspendCart, recoverCart } from "../../public/offline-terminal/core.mjs";
import { addToCart, incrementCart, decrementCart } from "./sales-cart-rules";
import ProductCatalog from "./ProductCatalog";
import { defaultReceiptSettings, imprimirTicketPrueba } from "@/lib/imprimirTicket";

const format = n => new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
const environment = process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pablbrladwjuczhazsms.supabase.co" ? "dev" :
  process.env.NEXT_PUBLIC_SUPABASE_URL === "https://jfprzmxwrkbufsbqwvnc.supabase.co" ? "prod" : null;
const product = p => ({id:p.id,name:p.name,barcode:p.barcode||null,stock:p.stock,sale_price:p.price/100,minimum_stock:0,sale_unit:"piece"});

export default function NativeOfflineSales({onClose}) {
  const {user,perfil,negocio,sucursalActiva,puedeOperar} = useAuth();
  if(!environment || (environment==="prod" && typeof window!=="undefined" && location.hostname!=="pos.mybusiness.mx") ||
    !user || perfil?.id!==user.id || !perfil.active || perfil.role!=="admin" || !negocio?.active || !sucursalActiva?.active || !puedeOperar)
    return <p role="alert">No se pudo verificar el ámbito del POS. Usa la terminal de emergencia previamente autorizada, si corresponde.</p>;
  const identity={environment,userId:user.id,businessId:negocio.id,branchId:sucursalActiva.id};
  return <Workspace key={Object.values(identity).join(":")} identity={identity} branch={sucursalActiva} onClose={onClose}/>;
}
function Workspace({identity,branch,onClose}) {
  const handle=useRef(null),live=useRef(false),working=useRef(false),timer=useRef(null);
  const [state,setState]=useState(null),[pass,setPass]=useState(""),[busy,setBusy]=useState(false);
  const [message,setMessage]=useState(""),[cart,setCart]=useState([]),[paid,setPaid]=useState("");
  const [search,setSearch]=useState(""),[page,setPage]=useState(0),[cameraOpen,setCameraOpen]=useState(false),[scanStatus,setScanStatus]=useState("");
  const webKey="pos:web-sale:v1:"+[identity.businessId,identity.userId,identity.branchId].join(":");
  const linkKey=checkoutIntentKey(identity.businessId,identity.userId,identity.branchId);
  const draftKey=saleDraftKey(identity.businessId,identity.userId,identity.branchId);
  function check(s) {
    if(!live.current)throw Error("El usuario o la sucursal cambió.");
    assertOfflineIdentity(s,identity);
  }
  function assertNoWebCheckout() {
    if(localStorage.getItem(webKey)!==null || localStorage.getItem(linkKey)!==null)
      throw Error("Existe un cobro web o enlace pendiente. No lo repitas.");
    if(readSaleDrafts(localStorage,draftKey).book.active)
      throw Error("Hay un carrito web activo. Recupéralo antes de iniciar otro cobro.");
  }
  function lock() {
    if(working.current){timer.current=setTimeout(lock,1000);return;}
    handle.current=null;setState(null);setCart([]);setPaid("");setPass("");setCameraOpen(false);
  }
  function activity() {
    clearTimeout(timer.current);
    if(handle.current)timer.current=setTimeout(lock,300000);
  }
  useEffect(()=>{
    live.current=true;
    window.addEventListener("pointerdown",activity);window.addEventListener("keydown",activity);
    return()=>{live.current=false;handle.current=null;clearTimeout(timer.current);window.removeEventListener("pointerdown",activity);window.removeEventListener("keydown",activity);};
  // The keyed identity is immutable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  async function run(fn) {
    if(working.current||!live.current)return;
    working.current=true;setBusy(true);setMessage("");
    try {
      await runProtectedOperation(navigator.locks,webKey,"new",async()=>{
        await exclusive(async()=>{
          const h=handle.current;
          if(h){const before=h.state;await refreshVault(h);check(h.state);setState(h.state);
            if(before!==h.state && cart.length) {
              try{assertCartCurrent(before,h.state);}catch(e){setCart([]);setPaid("");throw e;}
            }
          }
          assertNoWebCheckout();
          await fn(h);
        });
      });
    } catch(e){if(live.current)setMessage(e.message||"No se pudo completar la operación.");}
    finally{working.current=false;if(live.current){setBusy(false);activity();}}
  }
  async function unlock(){
    if(!await hasVault())throw Error("Prepara primero la terminal en Contingencia con internet.");
    if(!await navigator.storage?.persisted?.())throw Error("No se confirmó almacenamiento persistente.");
    const h=await unlockVault(pass);check(h.state);
    if(h.state.protocol!==2 || h.state.opening || h.state.finished || h.state.stopped || h.state.restored)
      throw Error("No hay una autorización v2 activa para vender.");
    if(Date.now()<h.state.preparedAt || Date.now()>=h.state.expiresAt)throw Error("La autorización venció.");
    handle.current=h;setState(h.state);setPass("");setMessage("Terminal local desbloqueada.");
  }
  async function save(h,next){await saveVault(h,next);if(live.current)setState(next);}
  const items=cart.map(i=>({product_id:i.id,quantity:i.quantity}));
  let total=0,quoteError="";
  if(cart.length && state){try{total=quoteReservedCash(state,items);}catch(e){quoteError=e.message;}}
  let tender=-1;try{tender=cents(paid);}catch{}
  async function charge(h){
    if(!h || !state || !cart.length)throw Error("Agrega productos.");
    assertCartCurrent(state,h.state);
    const expected=quoteReservedCash(h.state,items);
    if(expected!==total)throw Error("El total cambió. Revisa el carrito.");
    const {state:next,sale}=recordCash(h.state,items,cents(paid));
    if(sale.total!==expected)throw Error("Cotización incompatible.");
    check(h.state);
    await save(h,next);
    if(live.current){setCart([]);setPaid("");setMessage("Venta guardada. Cambio "+format((sale.paid-sale.total)/100)+". Pendiente de conciliación.");}
  }
  function print(sale){
    if(!state)return;
    const config={...defaultReceiptSettings,commercial_name:state.scope.businessName,branch_name:state.scope.branchName,cashier_name:state.scope.cashierName,
      footer_message:(environment==="dev"?"DEV · Sin validez comercial. ":"")+"Ticket offline · No es CFDI · "+sale.status+" · Terminal "+state.scope.lease};
    imprimirTicketPrueba(state.scope.businessName,{number:sale.serverNumber||sale.id,total:sale.total/100,paid_amount:sale.paid/100,change_due:(sale.paid-sale.total)/100,payment_method:"cash",created_at:sale.createdAt,user_name:state.scope.cashierName,discount:0},
      sale.lines.map(l=>({name:l.name,quantity:l.quantity,unit_price:l.unitPrice/100,subtotal:l.unitPrice*l.quantity/100,sale_unit:"piece"})),config);
  }
  const catalog=state?.catalog.map(product)||[];
  const filtered=catalog.filter(p=>p.name.toLowerCase().includes(search.trim().toLowerCase())||p.barcode?.includes(search.trim()));
  const add=p=>{if(!busy&&!state?.stopped&&(!state?.deviceV3||state.deviceV3.activation))setCart(c=>addToCart(c,p));};
  const scan=code=>{setCameraOpen(false);const matches=catalog.filter(p=>p.barcode===code);if(matches.length!==1){setScanStatus("Código no encontrado o repetido.");return;}add(matches[0]);setScanStatus("Producto leído.");};
  return <section className="space-y-3 p-3">
    <header className="flex flex-wrap justify-between gap-2"><h2 className="font-bold">Venta local · Efectivo</h2><button disabled={busy} onClick={()=>{if(!cart.length||confirm("Salir y descartar este carrito sin cobrar?"))onClose();}} className="rounded border px-3 py-1">Volver al POS</button></header>
    <p>Catálogo reservado, piezas sin descuentos. No repitas un pago incierto ni cobres dos veces una venta web. {environment==="dev"?"DEV · Solo pruebas.":""}</p>
    {!state?<form className="space-y-2" onSubmit={e=>{e.preventDefault();void run(unlock);}}>
      <label>Frase local <input type="password" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)} className="rounded border p-2"/></label>
      <button disabled={busy||pass.length<12} className="ml-2 rounded border px-3 py-2">Desbloquear</button>
      <p><a className="underline" href="/contingencia">Preparar terminal</a> · <a className="underline" href="/offline-terminal/index.html">Terminal de emergencia</a></p>
    </form>:<>
      {state.deviceV3&&!state.deviceV3.activation&&<button disabled={busy} className="border rounded p-2" onClick={()=>{if(confirm("¿Confirmas el fondo físico autorizado de "+format(state.deviceV3.fundCents/100)+"?"))void run(async h=>save(h,activateDeviceCash(h.state,h.state.deviceV3.fundCents)));}}>Activar caja local</button>}
      <p>{state.scope.cashierName} · {branch.name} · Vence {new Date(state.expiresAt).toLocaleString("es-MX")} {state.stopped?"· Captura detenida":""}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <ProductCatalog sucursalActiva={branch} cameraOpen={cameraOpen} setCameraOpen={setCameraOpen} scanStatus={scanStatus} setScanStatus={setScanStatus} cart={cart} loading={false} error="" catalogWarning="" catalogPage={page} catalogHasMore={(page+1)*30<filtered.length} previousCatalogPage={()=>setPage(p=>Math.max(0,p-1))} nextCatalogPage={()=>setPage(p=>p+1)} retryCatalog={()=>{}} search={search} setSearch={v=>{setSearch(v);setPage(0);}} productosFiltrados={filtered.slice(page*30,(page+1)*30)} procesarEscaneo={scan} agregarProducto={add} formatoDinero={format}/>
        <section className="space-y-3 rounded-xl border p-4" aria-label="Carrito local">
          <h3 className="font-bold">Carrito local</h3>
          {cart.map(i=><div key={i.id} className="flex flex-wrap items-center gap-2 border-b pb-2">
            <span className="flex-1">{i.name} · {i.quantity} × {format(i.sale_price)}</span>
            <button disabled={busy} onClick={()=>setCart(c=>decrementCart(c,i.id))} className="rounded border px-3">−</button>
            <button disabled={busy||i.quantity>=i.stock} onClick={()=>setCart(c=>incrementCart(c,i.id))} className="rounded border px-3">+</button>
          </div>)}
          <p className="text-xl font-bold">Total {quoteError?"—":format(total/100)}</p>
          {quoteError&&<p role="alert">{quoteError}</p>}
          <label>Efectivo recibido <input inputMode="decimal" value={paid} onChange={e=>setPaid(e.target.value)} className="rounded border p-2" disabled={busy}/></label>
          <p>Cambio {tender>=total&&total>0?format((tender-total)/100):"—"}</p>
          <button className="rounded-xl bg-emerald-800 px-4 py-3 font-bold text-white disabled:opacity-50" disabled={busy||state.stopped||!total||!!quoteError||tender<total} onClick={()=>void run(charge)}>Guardar venta en efectivo</button>
          <button disabled={busy||!cart.length||!!state.suspended} className="ml-2 rounded border p-2" onClick={()=>void run(async h=>{await save(h,suspendCart(h.state,Object.fromEntries(items.map(i=>[i.product_id,i.quantity]))));setCart([]);setPaid("");})}>Suspender</button>
          {state.suspended&&<button disabled={busy||cart.length>0} className="rounded border p-2" onClick={()=>void run(async h=>{const r=recoverCart(h.state);await save(h,r.state);setCart(Object.entries(r.cart).map(([id,quantity])=>({...product(r.state.catalog.find(p=>p.id===id)),quantity})));if(r.adjusted)setMessage("Revisa las cantidades ajustadas.");})}>Recuperar carrito</button>}
        </section>
      </div>
      <h3 className="font-bold">Tickets locales</h3>
      {state.sales.slice(-20).reverse().map(s=><div key={s.id} className="flex justify-between gap-2 border-b py-1"><span>{format(s.total/100)} · {s.status} · {s.id}</span><button onClick={()=>print(s)} className="underline">Imprimir</button></div>)}
      <button disabled={busy} onClick={()=>{if(!cart.length||confirm("Bloquear y descartar carrito sin cobrar?"))lock();}} className="rounded border p-2">Bloquear</button>
    </>}
    <p role="status">{busy?"Guardando…":message}</p>
  </section>;
}
