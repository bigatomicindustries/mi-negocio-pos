import { pending, reconcileOne, withStatus, makeSnapshot, manifest } from "../public/offline-terminal/core.mjs";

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
  if(handle.state.deviceV3)throw Error("Usa el diario firmado de caja.");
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
  if(state.deviceV3&&!state.deviceV3.activation)throw Error("Activa primero la caja delegada.");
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

export function createDeviceIntent(scope,limit,fundCents){
  if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(fundCents)||fundCents<0||fundCents>=100000000000)
    throw Error("Fondo o límite inválido.");
  const keyHex=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,"0")).join("");
  return {version:1,protocol:2,scope,opening:{limit,cash:scope.cashId,protocol:2},stopped:true,
    preparedAt:0,expiresAt:0,catalog:[],sales:[],deviceV3:{device:crypto.randomUUID(),keyHex,fundCents,movements:[]}};
}
export async function prepareDeviceState(intent,prepare){
  const v=intent.deviceV3, s=intent.scope;
  if(!v||!intent.opening||intent.sales.length)throw Error("Solicitud de preparación inválida.");
  const r=await prepare({p_branch:s.branchId,p_lease:s.lease,p_device:v.device,p_cash:s.cashId,
    p_fund_cents:v.fundCents,p_limit:intent.opening.limit,p_key_hex:v.keyHex});
  const a=r?.cashV3;
  if(r?.protocol!==2||r.lease!==s.lease||r.fundCents!==v.fundCents||a?.protocol!==3||
    a.device!==v.device||a.lease!==s.lease||a.cashId!==s.cashId||a.userId!==s.userId||
    a.businessId!==s.businessId||a.branchId!==s.branchId||a.expiresMs!==r.expiresMs||
    a.openingCents!==v.fundCents||a.expectedCents!==v.fundCents||
    !Number.isSafeInteger(r.startMs)||r.expiresMs!==r.startMs+8*60*60*1000)
    throw Error("Respuesta de preparación incompatible. Conserva la solicitud.");
  return {...makeSnapshot(s,r.catalog,r.startMs),protocol:2,deviceV3:v};
}
export async function signedDeviceRequest(state,action,payload){
  const v=state.deviceV3,s=state.scope;
  if(!v||!(/^[0-9a-f]{64}$/).test(v.keyHex))throw Error("Clave de terminal no disponible.");
  const bytes=Uint8Array.from(v.keyHex.match(/../g),x=>parseInt(x,16));
  const key=await crypto.subtle.importKey("raw",bytes,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const wire=JSON.stringify(payload);
  const mac=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode("mi-negocio-v3:"+s.lease+":"+v.device+":"+action+":"+wire));
  return {p_branch:s.branchId,p_lease:s.lease,p_device:v.device,p_action:action,p_wire:wire,
    p_mac:Array.from(new Uint8Array(mac),n=>n.toString(16).padStart(2,"0")).join("")};
}
export function devicePending(state){
  const v=state.deviceV3;
  return pending(state).length+(v?v.movements.filter(x=>x.status!=="synced").length+Number(!!v.activation&&!v.activationAck):0);
}
// Must be called under the existing vault lock. Send sales up to each movement's
// exact capture prefix, then the movement, then later sales. Never auto-close.
export async function syncDeviceBatch(h,{send,save,check,automatic=false}){
  const transmit=async(action,payload)=>{
    check(h.state);const args=await signedDeviceRequest(h.state,action,payload);
    check(h.state);return send(args);
  };
  let sent=0;
  if(automatic&&h.state.deviceV3?.review)return {sent,remaining:devicePending(h.state),status:"review"};
  if(!h.state.deviceV3?.activation||h.state.finished||h.state.opening)return {sent,remaining:devicePending(h.state),status:"idle"};
  while(sent<10){
    check(h.state);
    const state=h.state,v=state.deviceV3;
    let next;
    try{
      if(!v.activationAck){
        const r=await transmit("activate",v.activation);
        if(r?.status!=="activated"||r.lease!==state.scope.lease||r.device!==v.device||r.cashId!==state.scope.cashId)
          throw Error("Acuse de apertura incompatible.");
        next={...state,deviceV3:{...v,activationAck:true}};
      }else{
        const m=v.movements.find(x=>x.status!=="synced");
        const prefix=m?.payload.salesManifest??manifest(state);
        if(prefix.some((id,i)=>state.sales[i]?.id!==id))throw Error("Secuencia de ventas incompatible.");
        const sale=pending(state).find(x=>prefix.includes(x.id));
        if(sale){
          if(automatic&&sale.status==="review")return {sent,remaining:devicePending(state),status:"review"};
          next=await reconcileOne(state,sale.id,(action,lease,payload)=>transmit(action,payload));
        }else if(m){
          if(automatic&&m.status==="review")return {sent,remaining:devicePending(state),status:"review"};
          const r=await transmit("movement",m.payload);
          if(r?.status!=="synced"||r.operation!==m.payload.id||r.sequence!==m.payload.sequence||
            r.lease!==state.scope.lease||r.device!==v.device||r.cashId!==state.scope.cashId||r.amountCents!==m.payload.amountCents)
            throw Error("Acuse de movimiento incompatible.");
          next={...state,deviceV3:{...v,movements:v.movements.map(x=>x===m?{...x,status:"synced",ack:r}:x)}};
        }else break;
      }
    }catch(e){
      if(typeof e?.code==="string"&&e.code.length){
        await save({...state,deviceV3:{...v,review:true}});
        return {sent,remaining:devicePending(h.state),status:"review"};
      }
      return {sent,remaining:devicePending(h.state),status:"retry"};
    }
    check(h.state);await save({...next,lastSync:Date.now(),deviceV3:{...next.deviceV3,review:false}});sent++;
  }
  return {sent,remaining:devicePending(h.state),status:"ok"};
}
export async function auditDeviceCash(h,send){
  return send(await signedDeviceRequest(h.state,"audit",{}));
}
export async function closeDeviceCash(h,{send,save,check,expectedCents}){
  check(h.state);
  const s=h.state,v=s.deviceV3;
  if(!s.stopped||!s.cashCount||s.restored||s.finished||devicePending(s)||!v.activationAck)
    throw Error("Concilia y declara el arqueo antes del cierre.");
  let payload=v.closeIntent;
  if(!payload){
    if(!Number.isSafeInteger(expectedCents))throw Error("Verifica primero el saldo central.");
    payload={id:crypto.randomUUID(),sequence:v.movements.length+1,createdAt:s.cashCount.createdAt,
      salesManifest:manifest(s),cashManifest:v.movements.map(x=>x.payload.id),countedCents:s.cashCount.counted,
      expectedCents,confirmSharedDrawer:true};
    await save({...s,deviceV3:{...v,closeIntent:payload}});
  }
  check(h.state);
  const r=await send(await signedDeviceRequest(h.state,"close",payload));
  if(r?.status!=="closed"||r.operation!==payload.id||r.lease!==s.scope.lease||r.device!==v.device||
    r.cashId!==s.scope.cashId||r.sequence!==payload.sequence||r.countedCents!==payload.countedCents||
    r.expectedCents!==payload.expectedCents)throw Error("Cierre sin confirmar. Reintenta el mismo identificador.");
  await save({...h.state,finished:true,deviceV3:{...h.state.deviceV3,closeAck:r}});
  return r;
}
