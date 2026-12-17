import { pending, reconcileOne, withStatus } from "../public/offline-terminal/core.mjs";

// All consumers must acquire the vault's Web Lock and refresh its revision first.
export function assertOfflineIdentity(state, identity) {
  if (!identity || !state?.scope ||
      !["environment", "userId", "businessId", "branchId"].every(k =>
        typeof identity[k] === "string" && identity[k] === state.scope[k])) {
    throw Error("La terminal pertenece a otro usuario, negocio o sucursal.");
  }
}
export function localCashSummary(state) {
  let captured = 0, pendingAmount = 0, confirmed = 0, canceled = 0;
  for (const sale of state.sales) {
    if (!Number.isSafeInteger(sale.total) || sale.total < 0) throw Error("Importe local inválido.");
    if (sale.status === "refunded") canceled += sale.total;
    else {
      captured += sale.total;
      if (sale.status === "synced") confirmed += sale.total;
      else pendingAmount += sale.total;
    }
  }
  if (![captured,pendingAmount,confirmed,canceled].every(Number.isSafeInteger)) throw Error("Total fuera de rango.");
  return { captured, pendingAmount, confirmed, canceled, count: pending(state).length };
}

// This is a declaration of counted cash, NOT a posted cash-session close.
// Other online/mobile sales may contribute to the same drawer.
export function declareLocalCashCount(state, counted, now = Date.now()) {
  if (state.protocol !== 2 || state.opening || state.finished || state.restored ||
      state.stopped || state.suspended || !Number.isSafeInteger(counted) || counted < 0 ||
      !Number.isSafeInteger(now) || now < (state.lastCapture ?? state.preparedAt))
    throw Error("No se puede registrar el arqueo local. Revisa la terminal y el carrito.");
  return {...state, stopped:true, cashCount:{ counted, createdAt:new Date(now).toISOString(),
    lease:state.scope.lease, cashId:state.scope.cashId, localSales:localCashSummary(state).captured }};
}

export async function syncOfflineBatch(handle, { send, save, check, automatic = false, now = Date.now }) {
  check(handle.state);
  if (handle.state.finished || handle.state.opening) return {sent:0, remaining:0, status:"idle"};
  let sent = 0;
  for (const sale of pending(handle.state).slice(0,10)) {
    check(handle.state);
    if (automatic && sale.status === "review") return {sent, remaining:pending(handle.state).length, status:"review"};
    // Persist intention before the network request. Never substitute another UUID.
    const sending = withStatus(handle.state,sale.id,"sending",{attempts:(sale.attempts || 0)+1});
    await save(sending);
    check(handle.state);
    let next;
    try {
      next = await reconcileOne(handle.state,sale.id,send);
    } catch (e) {
      check(handle.state);
      const review = typeof e?.code === "string" && e.code.length > 0;
      const failed = withStatus(handle.state,sale.id,review ? "review" : "queued",
        {lastError:review ? "Requiere revisión" : "Respuesta pendiente"});
      await save({...failed,autoSync:review ? false : failed.autoSync});
      return {sent,remaining:pending(handle.state).length,status:review ? "review" : "retry"};
    }
    check(handle.state);
    await save({...next,lastSync:now()});
    sent++;
  }
  return {sent,remaining:pending(handle.state).length,status:"ok"};
}

export function quoteReservedCash(state,items) {
  if(state.protocol!==2 || state.stopped || state.finished || state.opening || state.restored ||
    !Array.isArray(items) || !items.length || items.length>500)throw Error("Venta local no autorizada.");
  const seen=new Set();let total=0;
  for(const {product_id,quantity} of items){
    const p=state.catalog.find(x=>x.id===product_id);
    if(!p||seen.has(product_id)||!Number.isSafeInteger(quantity)||quantity<1||quantity>p.stock||
      !Number.isSafeInteger(p.price)||p.price<=0)throw Error("Revisa las existencias y cantidades.");
    seen.add(product_id);total+=p.price*quantity;
  }
  if(!Number.isSafeInteger(total)||total<=0)throw Error("Importe inválido.");
  return total;
}
