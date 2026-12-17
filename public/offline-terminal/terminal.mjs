import {activateDeviceCash,captureDeviceMovement,captureDeviceCount,deviceCashBalance,suspendCart,recoverCart,assertCartCurrent,unlockVault,saveVault,refreshVault,exclusive,recordCash,cents,encryptedBackup} from "./core.mjs";
const $=id=>document.getElementById(id),money=n=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n/100);
const labels={refunded:"Cancelada · verificar devolución",queued:"Pendiente",sending:"En envío",committed_needs_ack:"Confirmada por reconocer",synced:"Conciliada",review:"En revisión"};
const prod=location.hostname==="pos.mybusiness.mx";
if(!prod)$("notice").textContent="DEV · Solo pruebas. No recibas efectivo real ni repitas cobros web pendientes.";
let handle=null,cart={},busy=false,cacheReady=false,idleTimer;
function message(s){$("status").textContent=s}
function network(){$("net").textContent=navigator.onLine?"Red disponible":"Sin conexión"}
window.addEventListener("online",network);window.addEventListener("offline",network);network();
if("serviceWorker" in navigator){navigator.serviceWorker.register("/offline-terminal/sw.js",{scope:"/offline-terminal/",updateViaCache:"none"}).then(()=>navigator.serviceWorker.ready).then(async()=>{
 const sales=location.pathname.startsWith("/ventas");
 const cache=await caches.open(sales?"mi-negocio-ventas-v7":"mi-negocio-offline-terminal-v7");
 for(const asset of ["index.html","terminal.mjs","core.mjs","manifest.webmanifest","icon.svg"]){
   if(!await cache.match(new URL(asset,document.baseURI)))throw Error("Caché incompleta");
 }
 if(!sales){
   const registration=await navigator.serviceWorker.register("/ventas-sw.js",{scope:"/ventas",updateViaCache:"none"});
   const worker=registration.installing;
   if(worker)await new Promise((resolve,reject)=>{
     const check=()=>{if(worker.state==="activated")resolve();else if(worker.state==="redundant"||(worker.state==="installed"&&registration.active))reject(Error("Cierra las pestañas y vuelve a abrir."))};
     worker.addEventListener("statechange",check);check();
   });
   if(registration.waiting||!registration.active)throw Error("Actualización pendiente");
 }
 cacheReady=true;$("cache").textContent="Aplicación offline preparada. Puedes desconectar y recargar.";render()}).catch(()=>{$("cache").textContent="No se pudo preparar la caché. No desconectes."})}else $("cache").textContent="Este navegador no admite operación offline.";
function lock(){if(busy){idleTimer=setTimeout(lock,1000);return}handle=null;cart={};$("paid").value="";$("search").value="";$("products").replaceChildren();$("cart").replaceChildren();$("sales").replaceChildren();$("receipt").textContent="";$("scope").textContent="";$("workspace").hidden=true;$("lockedActions").hidden=true;$("login").hidden=false;clearTimeout(idleTimer);message("Terminal bloqueada.")}
function activity(){if(handle){clearTimeout(idleTimer);idleTimer=setTimeout(lock,5*60*1000)}}for(const event of ["pointerdown","keydown"])window.addEventListener(event,activity);
$("unlock").onclick=async()=>{if(busy||handle)return;busy=true;const pass=$("pass").value;$("pass").value="";try{const opened=await unlockVault(pass);if(opened.state.scope.environment!==(prod?"prod":"dev")||!opened.state.scope.lease)throw Error("Entorno de terminal incorrecto");if(opened.state.opening)throw Error("Recupera la apertura desde Contingencia.");
if(localStorage.getItem("pos:web-sale:v1:"+opened.state.scope.businessId+":"+opened.state.scope.userId+":"+opened.state.scope.branchId))throw Error("Resuelve primero el cobro web pendiente.");
handle=opened;$("login").hidden=true;$("lockedActions").hidden=false;$("workspace").hidden=false;message("Terminal desbloqueada");activity()}catch(e){message(e.message)}finally{busy=false;render()}};
$("lock").onclick=lock;
function el(tag,t){const e=document.createElement(tag);e.textContent=t;return e}
function btn(t,fn,disabled=false){const b=el("button",t);b.onclick=fn;b.disabled=disabled;return b}
function total(){return handle?.state.catalog.reduce((n,p)=>n+p.price*(cart[p.id]||0),0)||0}
function change(){if(!handle)return;
const empty=Object.keys(cart).length===0;
$("pause").disabled=busy||empty||!!handle.state.suspended||handle.state.stopped;
$("resume").disabled=busy||!empty||!handle.state.suspended||handle.state.stopped;
let paid=-1;try{paid=cents($("paid").value)}catch{}const t=total(),valid=(!handle.state.deviceV3||!!handle.state.deviceV3.activation)&&!handle.state.stopped&&Date.now()>=handle.state.preparedAt&&Date.now()<handle.state.expiresAt;$("total").textContent=money(t);$("change").textContent=paid>=t&&t>0?"Cambio: "+money(paid-t):"Ingresa efectivo suficiente";$("charge").disabled=busy||!cacheReady||!valid||t<=0||paid<t}
function render(){if(!handle)return;const s=handle.state;const v=s.deviceV3; $("cashV3").hidden=!v;if(v){$("cashV3Info").textContent="Fondo "+money(v.fundCents)+" · Saldo local estimado "+money(deviceCashBalance(s))+" (no incluye otros canales)";$("activateV3").hidden=!!v.activation||s.stopped;$("movesV3").hidden=!v.activation||s.stopped||s.restored;$("activateV3").disabled=busy;$("saveMove").disabled=busy;$("saveCount").disabled=busy;}const term=$("search").value.toLowerCase().trim();$("scope").textContent=(s.stopped?"Ventas detenidas · ":Date.now()>=s.expiresAt?"Autorización vencida · ":"")+s.scope.businessName+" · "+s.scope.branchName+" · "+s.scope.cashierName+" · vence "+new Date(s.expiresAt).toLocaleString("es-MX");$("products").replaceChildren();$("cart").replaceChildren();$("sales").replaceChildren();for(const p of s.catalog.filter(p=>p.name.toLowerCase().includes(term)||p.barcode.includes(term)).slice(0,100)){const row=el("div","");row.className="row";row.append(el("span",p.name+" · "+money(p.price)+" · "+p.stock+" disp."),btn("Agregar",()=>{cart[p.id]=(cart[p.id]||0)+1;render()},busy||(cart[p.id]||0)>=p.stock));$("products").append(row)}for(const p of s.catalog){const q=cart[p.id]||0;if(!q)continue;const row=el("div","");row.className="row";row.append(el("span",q+" × "+p.name+" · "+money(q*p.price)),btn("−",()=>{if(--cart[p.id]<=0)delete cart[p.id];render()},busy));$("cart").append(row)}for(const sale of [...s.sales].reverse()){const row=el("div","");row.className="row";row.append(el("span",money(sale.total)+" · "+(labels[sale.status]||sale.status)+" · "+sale.id),btn("Ticket",()=>printSale(sale)));$("sales").append(row)}if(!s.sales.length)$("sales").append(el("p","No hay ventas locales."));change()}
function printSale(s){$("receipt").textContent=[prod?handle.state.scope.businessName+" · "+handle.state.scope.branchName+" · Ticket offline":"MI NEGOCIO DEV — SIN VALIDEZ COMERCIAL","LOCAL "+s.id,"TERMINAL "+handle.state.scope.lease,"CAJERO "+handle.state.scope.cashierName,"EFECTIVO · NO ES CFDI","DESCUENTO "+money(s.discount??0),new Date(s.createdAt).toLocaleString("es-MX"),...s.lines.map(l=>l.quantity+" x "+l.name+" "+money(l.quantity*l.unitPrice)),"TOTAL "+money(s.total),"RECIBIDO "+money(s.paid),"CAMBIO "+money(s.paid-s.total),"ESTADO "+(labels[s.status]||s.status),s.serverNumber?"FOLIO "+s.serverNumber:""].join("\n");window.print();$("receipt").textContent=""}
$("search").oninput=render;$("paid").oninput=change;
$("charge").onclick=async()=>{if(busy||!handle||!cacheReady)return;busy=true;change();try{await exclusive(async()=>{await refreshCart();
const scope=handle.state.scope;
if(localStorage.getItem("pos:web-sale:v1:"+scope.businessId+":"+scope.userId+":"+scope.branchId)||localStorage.getItem("pos:checkout:v1:"+scope.businessId+":"+scope.userId+":"+scope.branchId))throw Error("Hay un cobro web pendiente.");
const {state,sale}=recordCash(handle.state,Object.entries(cart).map(([product_id,quantity])=>({product_id,quantity})),cents($("paid").value));await saveVault(handle,state);cart={};$("paid").value="";message("Venta guardada en este dispositivo. Cambio: "+money(sale.paid-sale.total)+". Pendiente de conciliación en el POS.")})}catch(e){message(e.message)}finally{busy=false;render();activity()}};
$("backup").onclick=async()=>{try{const data=await encryptedBackup(),url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="mi-negocio-offline-"+Date.now()+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){message(e.message)}};
window.addEventListener("focus",async()=>{if(handle&&!busy){try{await exclusive(async()=>{if(handle)await refreshCart()});render()}catch(e){lock();message(e.message)}}});
setInterval(()=>{if(handle)change()},15000);


async function refreshCart(){
  const previous=handle.state;
  const active=handle;
  const current=await refreshVault(active);
  if(active!==handle)return;
  if(previous===current)return;
  try{
    assertCartCurrent(previous,current);
  }catch(error){
    if(previous.scope.cashId!==current.scope.cashId || previous.scope.branchId!==current.scope.branchId || previous.scope.userId!==current.scope.userId || previous.scope.businessId!==current.scope.businessId){
      handle=null; busy=false; lock();
    }
    cart={};
    $("paid").value="";
    throw error;
  }
}

$("pass").addEventListener("keydown",event=>{if(event.key==="Enter")$("unlock").click()});

async function switchCart(restore){
  if(!handle||busy)return;
  busy=true;
  render();
  try{
    await exclusive(async()=>{
      await refreshCart();
      if(restore&&Object.keys(cart).length)throw Error("Vacía el carrito actual.");
      const result=restore?recoverCart(handle.state):{state:suspendCart(handle.state,cart),cart:{}};
      await saveVault(handle,result.state);
      cart=result.cart;
      $("paid").value="";
      message(result.adjusted?"Se ajustaron cantidades a las existencias. Revisa antes de cobrar.":restore?"Carrito recuperado.":"Carrito suspendido sin cobrar.");
    });
  }catch(e){message(e.message)}finally{busy=false;render();activity()}
}
$("pause").onclick=()=>switchCart(false);
$("resume").onclick=()=>switchCart(true);
$("search").addEventListener("keydown",event=>{
  if(event.key!=="Enter"||!handle||busy||!event.target.value.trim())return;
  const matches=handle.state.catalog.filter(p=>p.barcode===event.target.value.trim());
  if(matches.length!==1)return message("Código inexistente o ambiguo. Selecciona el producto.");
  const p=matches[0];
  if((cart[p.id]||0)>=p.stock)return message("Sin existencias asignadas.");
  cart[p.id]=(cart[p.id]||0)+1;
  event.target.value="";
  render();
});

async function mutateCashV3(fn){
 if(!handle||busy||!cacheReady)return;
 busy=true;try{await exclusive(async()=>{
   const h=handle;await refreshVault(h);
   if(!h.state.deviceV3)throw Error("Caja no delegada.");
   const sc=h.state.scope,suffix=[sc.businessId,sc.userId,sc.branchId].join(":");
   if(localStorage.getItem("pos:web-sale:v1:"+suffix)||localStorage.getItem("pos:checkout:v1:"+suffix))throw Error("Resuelve primero el cobro web pendiente.");
   await saveVault(h,fn(h.state));message("Operación local guardada.");
 });}catch(e){message(e.message)}finally{busy=false;render();activity()}
}
$("activateV3").onclick=()=>{if(handle?.state.deviceV3&&confirm("¿Confirmas el fondo físico de "+money(handle.state.deviceV3.fundCents)+"?"))void mutateCashV3(s=>activateDeviceCash(s,s.deviceV3.fundCents));};
$("saveMove").onclick=()=>void mutateCashV3(s=>captureDeviceMovement(s,$("moveType").value,cents($("moveAmount").value),$("moveConcept").value));
$("saveCount").onclick=()=>{if(Object.keys(cart).length)return message("Vacía o cobra el carrito antes de cerrar.");if(confirm("Detener captura local. El cierre central requiere conciliación."))void mutateCashV3(s=>captureDeviceCount(s,cents($("countV3").value)));};
