// Shared offline terminal model. All amounts in integer MXN cents, pieces only.
export const MAX_LEASE_MS=8*60*60*1000;
export const DB_NAME="mi-negocio-offline-v3";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function cents(value){
  if(!["string","number"].includes(typeof value)||!/^\d+(?:\.\d{1,2})?$/.test(String(value)))throw Error("Importe inválido");
  const [whole,fraction=""]=String(value).split(".");
  const c=Number(whole+fraction.padEnd(2,"0"));
  if(value===""||value===null||!Number.isSafeInteger(c)||c<0)throw Error("Importe inválido");
  return c;
}
export function validateScope(s){
  if(!s||![s.userId,s.businessId,s.branchId,s.cashId].every(v=>uuid.test(v))||!["prod","dev"].includes(s.environment)|| (s.environment==="prod"&&!uuid.test(s.lease)))throw Error("Ámbito de pruebas inválido");
}
export function makeSnapshot(scope,products,now=Date.now()){
  validateScope(scope);
  if(!Array.isArray(products)||!products.length||products.length>10000)throw Error("Catálogo vacío o demasiado grande");
  const seen=new Set();
  const catalog=products.map(p=>{
    if(!uuid.test(p.id)||seen.has(p.id)||typeof p.name!=="string"||!Number.isSafeInteger(p.stock)||p.stock<0||!Number.isSafeInteger(p.price)||p.price<=0)throw Error("Producto inválido");
    seen.add(p.id);return {id:p.id,name:p.name,barcode:typeof p.barcode==="string"?p.barcode:"",stock:p.stock,price:p.price};
  });
  return {version:1,scope,preparedAt:now,expiresAt:now+MAX_LEASE_MS,catalog,sales:[]};
}
export function pending(s){return s.sales.filter(x=>!["synced","refunded"].includes(x.status))}
export function recordCash(s,items,paid,now=Date.now(),id=globalThis.crypto.randomUUID()){
  validateScope(s.scope);
  if(s.deviceV3&&!s.deviceV3.activation)throw Error("Activa primero la caja delegada.");
  if(s.stopped||s.finished||!Number.isSafeInteger(now)||now<(s.lastCapture??s.preparedAt)||now>=s.expiresAt)throw Error("Autorización local vencida. Reconecta.");
  if(!uuid.test(id)||s.sales.some(x=>x.id===id))throw Error("Identificador repetido");
  if(!Number.isSafeInteger(paid)||paid<0||!Array.isArray(items)||!items.length||items.length>500)throw Error("Venta inválida");
  const next=structuredClone(s);const seen=new Set();let total=0;
  const lines=items.map(({product_id,quantity})=>{
    const p=next.catalog.find(x=>x.id===product_id);
    if(!p||seen.has(product_id)||!Number.isSafeInteger(quantity)||quantity<1||quantity>p.stock)throw Error("Existencias o cantidad inválidas");
    seen.add(product_id);p.stock-=quantity;total+=p.price*quantity;
    return {product_id,quantity,name:p.name,unitPrice:p.price};
  });
  if(!Number.isSafeInteger(total)||total<=0||paid<total)throw Error("Efectivo insuficiente");
  const sale={id,createdAt:new Date(now).toISOString(),lines,total,paid,status:"queued"};
  if(s.protocol===2){
    sale.sequence=s.sales.length+1;
    sale.catalogVersion=s.scope.lease;
    sale.discount=0;
    sale.cash={received:paid,change:paid-total,net:total};
    next.lastCapture=now;
  }
  next.sales.push(sale);return {state:next,sale};
}
export function saleArgs(s,sale){
  validateScope(s.scope);
  return {p_client_operation_id:sale.id,p_items:sale.lines.map(({product_id,quantity})=>({product_id,quantity})),p_paid_amount:sale.paid/100,p_payment_method:"cash",p_branch_id:s.scope.branchId,p_expected_total:sale.total/100,p_manual_kind:null,p_manual_value:null};
}
export function assertSameScope(a,b){
  validateScope(a);validateScope(b);
  for(const k of ["environment","userId","businessId","branchId","cashId"])if(a[k]!==b[k])throw Error("El usuario, negocio, sucursal o caja no coincide con la terminal preparada");
}
export function checkQuote(sale,quote){
  if(!quote||cents(quote.total)!==sale.total||cents(quote.discount)!==0||!Array.isArray(quote.lines)||quote.lines.length!==sale.lines.length)throw Error("El precio o promoción cambió. Requiere revisión.");
  for(const line of sale.lines){
    const q=quote.lines.find(x=>x.product_id===line.product_id);
    if(!q||Number(q.quantity)!==line.quantity||cents(q.unit_price)!==line.unitPrice)throw Error("El precio o cantidad cambió. Requiere revisión.");
  }
}
export function withStatus(s,id,status,details={}){
  const next=structuredClone(s);const sale=next.sales.find(x=>x.id===id);
  if(!sale)throw Error("Operación local no encontrada");
  Object.assign(sale,details,{status});return next;
}
// The client never creates a new UUID on retry. A committed result is persisted
// before acknowledgement. Rejected sales are preserved for manual reconciliation.
export async function syncSale(state,id,api,save){
  let sale=state.sales.find(x=>x.id===id);
  if(!sale||sale.status==="synced")return state;
  if(sale.status==="review")throw Error("Operación requiere conciliación manual");
  const args=saleArgs(state,sale);
  if(sale.status==="committed_needs_ack"){
    await api.ack(args);
    state=withStatus(state,id,"synced");await save(state);return state;
  }
  const scope=await api.scope();assertSameScope(state.scope,scope);
  let own=await api.find(id);
  if(!own){
    if(sale.status==="sending"){ // A previous prepare may have lost its response. The server's UUID lookup remains authoritative.
      // prepare is idempotent, including acknowledged operations; never substitute another UUID.
    }
    checkQuote(sale,await api.quote(args));
    state=withStatus(state,id,"sending");await save(state);
    await api.prepare(args);
  }
  const result=await api.confirm(args);
  if(result?.status==="rejected"){
    state=withStatus(state,id,"review",{reason:String(result.message||"Venta rechazada por el servidor")});await save(state);
    throw Error("Venta rechazada; conserva el registro y concilia el efectivo de prueba");
  }
  if(result?.status!=="committed"||!uuid.test(result.response?.sale_id)||cents(result.response.total)!==sale.total)throw Error("Resultado incierto; reintenta la misma operación");
  state=withStatus(state,id,"committed_needs_ack",{serverId:result.response.sale_id,serverNumber:result.response.number||null});await save(state);
  await api.ack(args);
  state=withStatus(state,id,"synced");await save(state);return state;
}
function openDb(){
  return new Promise((resolve,reject)=>{
    const r=indexedDB.open(DB_NAME,1);
    r.onupgradeneeded=()=>r.result.createObjectStore("vault");
    r.onsuccess=()=>resolve(r.result);
    r.onerror=()=>reject(r.error);
    r.onblocked=()=>reject(Error("Cierra otras pestañas de contingencia"));
  });
}
async function readRecord(){
  const db=await openDb();
  try{return await new Promise((resolve,reject)=>{const r=db.transaction("vault","readonly").objectStore("vault").get("terminal");r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error)})}finally{db.close()}
}
async function writeRecord(record,expected){
  const db=await openDb();
  try{await new Promise((resolve,reject)=>{
    const tx=db.transaction("vault","readwrite",{durability:"strict"}),store=tx.objectStore("vault"),r=store.get("terminal");let reason;
    r.onsuccess=()=>{if((r.result?.revision??null)!==expected){reason=Error("Otra pestaña modificó la terminal; vuelve a desbloquear");tx.abort();return}store.put(record,"terminal")};
    tx.oncomplete=resolve;tx.onabort=()=>reject(reason||tx.error||Error("No se guardó el registro"));tx.onerror=()=>reject(tx.error);
  })}finally{db.close()}
}
const encoder=new TextEncoder(),decoder=new TextDecoder();
async function derive(pass,salt){
  if(typeof pass!=="string"||pass.length<12)throw Error("Usa una frase de acceso de al menos 12 caracteres");
  const material=await crypto.subtle.importKey("raw",encoder.encode(pass),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
async function encrypt(state,key,salt,revision){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode("mi-negocio-offline-v3:"+revision)},key,encoder.encode(JSON.stringify(state)));
  return {salt,iv,payload,revision};
}
async function decrypt(record,key){
  return JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:record.iv,additionalData:encoder.encode("mi-negocio-offline-v3:"+record.revision)},key,record.payload)));
}
export async function hasVault(){return !!(await readRecord())}
export async function createVault(state,pass){
  const salt=crypto.getRandomValues(new Uint8Array(16)),key=await derive(pass,salt);
  const record=await encrypt(state,key,salt,0);await writeRecord(record,null);
  return {state,key,salt,revision:0};
}
export async function unlockVault(pass){
  const record=await readRecord();if(!record)throw Error("Prepara la terminal en el POS conectado");
  const key=await derive(pass,record.salt);let state;
  try{state=await decrypt(record,key)}catch{throw Error("Frase incorrecta o registro dañado")}
  validateScope(state.scope);
  return {state,key,salt:record.salt,revision:record.revision};
}
export async function saveVault(handle,state){
  const next=handle.revision+1,record=await encrypt(state,handle.key,handle.salt,next);
  await writeRecord(record,handle.revision);handle.state=state;handle.revision=next;
}
export async function refreshVault(handle){
  const record=await readRecord();if(!record)throw Error("Registro local no disponible");
  if(record.salt.toString()!==handle.salt.toString())throw Error("Vuelve a desbloquear la terminal");
  if(record.revision!==handle.revision){handle.state=await decrypt(record,handle.key);handle.revision=record.revision}
  return handle.state;
}
export async function exclusive(fn){
  if(!navigator.locks)throw Error("Se requiere un navegador con Web Locks (Chrome o Edge reciente)");
  return navigator.locks.request("mi-negocio-offline-v3",{mode:"exclusive"},fn);
}
export async function encryptedBackup(){
  const r=await readRecord();if(!r)throw Error("No hay registro");
  const b64=bytes=>{let s="";for(const byte of new Uint8Array(bytes))s+=String.fromCharCode(byte);return btoa(s)};
  return {version:1,revision:r.revision,salt:b64(r.salt),iv:b64(r.iv),payload:b64(r.payload)};
}


// A cart belongs to the exact catalog and cash session presented to the cashier.
export function assertCartCurrent(previous, current) {
  assertSameScope(previous.scope, current.scope);
  if (previous.scope.lease!==current.scope.lease || current.stopped || previous.preparedAt !== current.preparedAt ||
      previous.expiresAt !== current.expiresAt ||
      JSON.stringify(previous.catalog) !== JSON.stringify(current.catalog)) {
    throw Error("El catálogo o las existencias cambiaron. Revisa la venta antes de cobrar.");
  }
}

export async function reconcileOne(state,id,send,action="sale"){
  const sale=state.sales.find(v=>v.id===id);
  if(!sale||!pending(state).includes(sale))return state;
  const {createdAt,lines,total,paid}=sale;
  const payload={id,createdAt,lines,total,paid};
  if(state.protocol===2)payload.sequence=sale.sequence;
  const response=await send(action,state.scope.lease,payload);
  if(state.protocol===2&&(response?.operation!==id||response.lease!==state.scope.lease||
    response.sequence!==sale.sequence||response.total!==total))throw Error("Acuse incompatible. Conserva el ticket.");
  if(response?.status==="refunded")return withStatus(state,id,"refunded");
  if(response?.status!=="synced"||!uuid.test(response.serverId))throw Error("Sin confirmación. Reintenta la misma venta.");
  return withStatus(state,id,"synced",{serverId:response.serverId,serverNumber:response.serverNumber});
}

export async function readBackup(data,pass){
  if(data?.version!==1||!Number.isSafeInteger(data.revision))throw Error("Respaldo no compatible");
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const record={salt:bytes(data.salt),iv:bytes(data.iv),payload:bytes(data.payload),revision:data.revision};
  const key=await derive(pass,record.salt);
  const state=await decrypt(record,key);
  validateScope(state.scope);
  if(!uuid.test(state.scope.lease)||!Array.isArray(state.sales))throw Error("Respaldo inválido");
  // Restored records may be reconciled, never used to sell more stock.
  if(state.opening)throw Error("La apertura aún no había sido confirmada.");
  if(state.protocol===2)manifest(state);
  return {...state,stopped:true,restored:true};
}

// Cancellation is an explicit operation, never inferred from an empty/stale queue.
// Read the current state under the caller's lock, and persist the server outcome
// before giving any cash handling instruction.
export async function cancelPendingSale(state,id,send){
  const sale=state.sales.find(v=>v.id===id);
  if(!sale)throw Error("La venta ya no está en esta terminal. Revisa el historial antes de devolver efectivo.");
  if(sale.status==="synced")throw Error("La venta ya fue registrada en el POS. Usa el flujo de devoluciones del POS.");
  if(sale.status==="refunded")throw Error("La venta ya está cancelada. Verifica si el efectivo se devolvió; no lo devuelvas dos veces.");
  const next=await reconcileOne(state,id,send,"refund");
  const result=next.sales.find(v=>v.id===id);
  if(!result||!["refunded","synced"].includes(result.status))throw Error("Cancelación sin confirmar. No devuelvas el efectivo.");
  return next;
}

export function openingIntent(scope,limit){
  validateScope(scope);
  if(!uuid.test(scope.lease)||!Number.isInteger(limit)||limit<1||limit>100)throw Error("Reserva inválida");
  return {version:1,protocol:2,scope,opening:{limit,cash:scope.cashId,protocol:2},
    preparedAt:0,expiresAt:0,stopped:true,catalog:[],sales:[]};
}

export async function resumeOpening(intent,send,now=Date.now){
  if(!intent.opening||intent.restored||intent.sales.length)throw Error("Apertura inválida");
  const {scope,opening}=intent;
  const r=await send("open",scope.lease,opening);
  if(r?.protocol!==2||r.lease!==scope.lease||!Number.isSafeInteger(r.startMs)||
     r.expiresMs!==r.startMs+MAX_LEASE_MS||now()<r.startMs-30000)
    throw Error("Verifica la hora y la versión del servidor antes de reintentar.");
  const state=makeSnapshot(scope,r.catalog,r.startMs);
  return {...state,protocol:2};
}

export function manifest(state){
  const seen=new Set();
  return state.sales.map((sale,index)=>{
    if(!uuid.test(sale.id)||seen.has(sale.id)||sale.sequence!==index+1||
       sale.catalogVersion!==state.scope.lease)throw Error("Secuencia local incompleta. Conserva los respaldos.");
    seen.add(sale.id);
    return sale.id;
  });
}

export async function closeLease(state,send){
  if(state.restored||state.opening||!state.stopped||pending(state).length)
    throw Error("Se requiere la terminal original detenida y conciliada.");
  const data=state.protocol===2?{manifest:manifest(state)}:{};
  const result=await send("finish",state.scope.lease,data);
  if(result?.finished!==true||(state.protocol===2&&result.lease!==state.scope.lease))
    throw Error("Cierre incierto. Reintenta sin volver a vender.");
  return {...state,finished:true};
}

export async function verifyBackup(state,send){
  if(state.protocol!==2)return;
  const ids=manifest(state);
  const result=await send("audit",state.scope.lease);
  if(result?.lease!==state.scope.lease||!Array.isArray(result.manifest)||
    result.manifest.some((id,i)=>ids[i]!==id)||
    state.sales.some((s,i)=>["synced","refunded"].includes(s.status)&&result.manifest[i]!==s.id))
    throw Error("Copia desactualizada o incompatible. Busca un respaldo más reciente.");
}

export function suspendCart(state,cart){
  if(state.stopped||state.finished||state.suspended||!Object.keys(cart).length)
    throw Error("Revisa el carrito suspendido y la autorización.");
  // Suspending never reserves additional stock or posts a payment.
  const items=Object.entries(cart).map(([product_id,quantity])=>({product_id,quantity}));
  for(const item of items){
    const p=state.catalog.find(x=>x.id===item.product_id);
    if(!p||!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>p.stock)
      throw Error("Revisa las existencias antes de suspender.");
  }
  return {...state,suspended:{lease:state.scope.lease,items}};
}

export function recoverCart(state){
  const saved=state.suspended;
  if(!saved||saved.lease!==state.scope.lease||state.stopped)
    throw Error("Carrito suspendido no disponible.");
  const cart={};
  let adjusted=false;
  for(const {product_id,quantity} of saved.items){
    const available=state.catalog.find(p=>p.id===product_id)?.stock??0;
    if(quantity>available)adjusted=true;
    if(available)cart[product_id]=Math.min(quantity,available);
  }
  return {cart,adjusted,state:{...state,suspended:null}};
}

function localV3(state,now){
  if(!state.deviceV3 || state.opening || state.finished || state.restored || state.stopped ||
    !Number.isSafeInteger(now) || now<(state.lastCapture??state.preparedAt) || now>=state.expiresAt)
    throw Error("Autorización de caja local no disponible.");
  return state.deviceV3;
}
export function activateDeviceCash(state,fundCents,now=Date.now()){
  const v=localV3(state,now);
  if(v.activation || state.sales.length || state.suspended || fundCents!==v.fundCents)
    throw Error("El fondo debe coincidir con el autorizado. No vuelvas a abrir la caja.");
  return {...state,lastCapture:now,deviceV3:{...v,activation:{createdAt:new Date(now).toISOString(),fundCents}}};
}
export function deviceCashBalance(state){
  const v=state.deviceV3;
  if(!v || !Number.isSafeInteger(v.fundCents))throw Error("Caja delegada inválida.");
  let amount=v.fundCents;
  for(const s of state.sales)if(s.status!=="refunded")amount+=s.total;
  for(const e of v.movements)amount+=(e.payload.movementType==="income"?1:-1)*e.payload.amountCents;
  if(!Number.isSafeInteger(amount))throw Error("Saldo fuera de rango.");
  return amount;
}
export function captureDeviceMovement(state,type,amount,concept,now=Date.now(),id=crypto.randomUUID()){
  const v=localV3(state,now);concept=String(concept??"").trim();
  if(!v.activation || !["income","expense"].includes(type) || !Number.isSafeInteger(amount) || amount<=0 ||
    amount>=100000000000 || !concept || concept.length>500 || !uuid.test(id) ||
    v.movements.some(e=>e.payload.id===id) || state.sales.some(s=>s.id===id))
    throw Error("Movimiento inválido.");
  if(type==="expense"&&amount>deviceCashBalance(state))throw Error("Fondos locales insuficientes.");
  const payload={id,sequence:v.movements.length+1,createdAt:new Date(now).toISOString(),
    salesManifest:manifest(state),movementType:type,amountCents:amount,concept};
  return {...state,lastCapture:now,deviceV3:{...v,movements:[...v.movements,{payload,status:"queued"}]}};
}
export function captureDeviceCount(state,counted,now=Date.now()){
  const v=localV3(state,now);
  if(!v.activation || state.suspended || !Number.isSafeInteger(counted) || counted<0 || counted>=100000000000)
    throw Error("Revisa el efectivo contado y los carritos pendientes.");
  return {...state,stopped:true,lastCapture:now,cashCount:{counted,createdAt:new Date(now).toISOString(),
    lease:state.scope.lease,cashId:state.scope.cashId}};
}
