"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { cents, openingIntent, resumeOpening, closeLease, verifyBackup, hasVault, createVault, unlockVault, saveVault, refreshVault, exclusive, pending, cancelPendingSale, readBackup } from "../../public/offline-terminal/core.mjs";

import { syncOfflineBatch, createDeviceIntent, prepareDeviceState } from "@/lib/offline-operations.mjs";

const environment=process.env.NEXT_PUBLIC_SUPABASE_URL==="https://jfprzmxwrkbufsbqwvnc.supabase.co" ? "prod" :
  process.env.NEXT_PUBLIC_SUPABASE_URL==="https://pablbrladwjuczhazsms.supabase.co" ? "dev" : null;
const money=n=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n/100);
const button="rounded-xl border px-4 py-3 font-semibold disabled:opacity-50";
const primary=button+" bg-emerald-800 text-white";
const panel="space-y-4 rounded-2xl border p-5";
const when=n=>new Date(n).toLocaleString("es-MX");
function requireData({data,error}){if(error)throw Object.assign(Error(error.message),{code:error.code});return data}

export default function Contingencia(){
 const {user,perfil,negocio,sucursalActiva:branch,puedeOperar,cargando,cargandoSucursales}=useAuth();
 if(cargando||cargandoSucursales)return <main className="p-6">Verificando acceso…</main>;
 if(!environment||(environment==="prod"&&typeof window!=="undefined"&&window.location.hostname!=="pos.mybusiness.mx")||!user||!branch?.active||!negocio?.active||!perfil?.active||perfil.role!=="admin"||!puedeOperar)
   return <main className="p-6">Se requiere administrador activo, sucursal y plan operativo.</main>;
 return <Terminal key={[user.id,negocio.id,branch.id].join(":")} scope={{environment,userId:user.id,businessId:negocio.id,branchId:branch.id,businessName:negocio.name,branchName:branch.name,cashierName:perfil.full_name}}/>;
}

function Terminal({scope}){
 const vault=useRef(null),working=useRef(false),mounted=useRef(true);
 const [local,setLocal]=useState(null),[exists,setExists]=useState(null),[busy,setBusy]=useState(false),[pass,setPass]=useState(""),[message,setMessage]=useState(""),[limit,setLimit]=useState("1"),[remote,setRemote]=useState(null),[auto,setAuto]=useState(false);
 const branch=scope.branchId;
 const [deviceMode,setDeviceMode]=useState(false),[fund,setFund]=useState("0");
 const signedEnabled=environment==="dev"&&process.env.NEXT_PUBLIC_OFFLINE_DEVICE_V3==="1";
 const delay=useRef(3000);
 const [persistent,setPersistent]=useState(null);
 const [pilot,setPilot]=useState(false);
 const feature=environment==="dev"||process.env.NEXT_PUBLIC_OFFLINE_JOURNAL==="1";
 const enabled=feature&&pilot;
 function check(state){
   if(!mounted.current||!["userId","businessId","branchId","environment"].every(k=>scope[k]===state.scope[k]))throw Error("La terminal corresponde a otro usuario o sucursal.");
 }
 async function rpc(action,lease,data={}){
   if(!mounted.current)throw Error("Sesión cambiada");
   const user=requireData(await supabase.auth.getUser()).user;
   if(!mounted.current||user?.id!==scope.userId)throw Error("La sesión cambió");
   return requireData(await supabase.rpc("offline_pos_v1",{p_branch:branch,p_session:lease,p_action:action,p_data:data}));
 }
 async function reload(){
   setPersistent(await navigator.storage?.persisted?.().catch(()=>false)??false);
   setExists(await hasVault());
   setRemote(await rpc("status",null));
   if(feature){
     const {data,error}=await supabase.rpc("offline_pilot_enabled",{p_branch:branch});
     if(mounted.current)setPilot(!error&&data===true);
   }
 }
 function lock(){vault.current=null;setLocal(null);setAuto(false);setPass("")}
 useEffect(()=>{
   mounted.current=true;
   reload().catch(e=>setMessage(e.message));
   return()=>{mounted.current=false;vault.current=null};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 useEffect(()=>{
   if(!local)return;
   let timer;
   const expire=()=>{
     if(working.current){timer=setTimeout(expire,1000);return}
     lock();
   };
   const reset=()=>{clearTimeout(timer);timer=setTimeout(expire,300000)};
   reset();
   window.addEventListener("keydown",reset);
   window.addEventListener("pointerdown",reset);
   return()=>{clearTimeout(timer);window.removeEventListener("keydown",reset);window.removeEventListener("pointerdown",reset)};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[!!local]);
 async function run(fn){
   if(working.current)return;
   working.current=true;setBusy(true);setMessage("");
   try{await exclusive(async()=>{
     const h=vault.current;
     if(h){await refreshVault(h);check(h.state);setLocal(h.state)}
     await fn(h);
   })}catch(e){setMessage(e.message||"No se pudo completar. Reintenta desde esta terminal.")}
   finally{working.current=false;setBusy(false);if(mounted.current)reload().catch(()=>setRemote(null))}
 }
 async function save(h,state){
   await saveVault(h,state);
   if(mounted.current)setLocal(state);
 }
 async function unlock(){
   const h=await unlockVault(pass);check(h.state);
   vault.current=h;setLocal(h.state);setPass("");setAuto(!!h.state.autoSync);
 }
 async function prepare(h){
   if(h?!h.state.finished:await hasVault())throw Error("Finaliza la terminal existente.");
   const cap=Number(limit);
   if(!Number.isInteger(cap)||cap<1||cap>100)throw Error("Elige de 1 a 100 piezas.");
   if(!navigator.serviceWorker||!window.isSecureContext||!crypto.subtle)throw Error("Usa un navegador compatible con conexión segura.");
   const cash=requireData(await supabase.from("cash_sessions").select("id").eq("business_id",scope.businessId).eq("branch_id",branch).eq("status","open").maybeSingle());
   if(deviceMode&&cash)throw Error("Cierra la caja previa antes de preparar una caja delegada.");
   if(!deviceMode&&!cash)throw Error("Abre la caja de esta sucursal antes de continuar.");
   if(deviceMode&&!signedEnabled)throw Error("Preparación firmada deshabilitada.");
   if(localStorage.getItem("pos:web-sale:v1:"+scope.businessId+":"+scope.userId+":"+branch))throw Error("Recupera el cobro pendiente del POS.");
   if(!confirm(deviceMode?"Se abrirá una caja central con fondo fijo y se reservará inventario ahora. Activa localmente después. Durante la reserva no se permiten otros cobros de esta sucursal. ¿Continuar?":"Se reservarán hasta "+cap+" piezas de cada producto elegible. La caja no podrá cerrarse hasta finalizar la terminal. ¿Continuar?"))return;
   if(!enabled||requireData(await supabase.rpc("offline_pilot_enabled",{p_branch:branch}))!==true)
     throw Error("La sucursal no tiene autorización para iniciar el piloto.");
   if(!await navigator.storage?.persist?.()||!await navigator.storage.persisted())
     throw Error("El navegador no concedió almacenamiento persistente. Instala la aplicación y reintenta.");
   // Do not let an old cached terminal create tickets without v2 sequences.
   const registration=await navigator.serviceWorker.register("/offline-terminal/sw.js",{scope:"/offline-terminal/",updateViaCache:"none"});
   const worker=registration.installing;
   if(worker)await new Promise((resolve,reject)=>{
     function checkVersion(){
       if(worker.state==="activated")resolve();
       if(worker.state==="redundant"||(worker.state==="installed"&&registration.active))reject(Error("Cierra las terminales antiguas y vuelve a preparar."));
     }
     worker.addEventListener("statechange",checkVersion);
     checkVersion();
   });
   if(!registration.active||registration.waiting||!await caches.has("mi-negocio-offline-terminal-v7"))
     throw Error("Actualiza la terminal antes de reservar.");
   const scoped={...scope,lease:crypto.randomUUID(),cashId:deviceMode?crypto.randomUUID():cash.id};
   const intent=deviceMode?createDeviceIntent(scoped,cap,cents(fund)):openingIntent(scoped,cap);
   if(h)await save(h,intent);else vault.current=await createVault(intent,pass);
   setPass("");setExists(true);setLocal(intent);
   await resume(vault.current);
 }
 async function resume(h){
   const state=h.state.deviceV3?await prepareDeviceState(h.state,async args=>{
     const verified=requireData(await supabase.auth.getUser()).user;
     if(!mounted.current||verified?.id!==scope.userId)throw Error("La sesión cambió");
     return requireData(await supabase.rpc("offline_device_prepare",args));
   }):await resumeOpening(h.state,rpc);
   check(state);
   await save(h,state);
   setMessage("Reserva activa. Abre la terminal y espera la confirmación de disponibilidad sin conexión.");
 }
 async function abandon(h){
   if(h?.state.deviceV3)throw Error("Conserva la solicitud firmada; reintenta o solicita revisión administrativa.");
   if(!h?.state.opening||!confirm("¿Descartar la solicitud solo si el servidor confirma que no reservó inventario?"))return;
   const lease=h.state.scope.lease;
   const r=await rpc("abandon",lease);
   if(r?.abandoned!==true||r.lease!==lease)throw Error("No se pudo confirmar. Conserva la solicitud.");
   await save(h,{...h.state,opening:null,finished:true});
 }
 async function sync(h,refundId,automatic=false){
   if(!h||h.state.finished||h.state.opening)throw Error("Desbloquea la terminal activa.");
   if(h.state.deviceV3)throw Error("Usa el panel global para conciliar la caja firmada.");
   if(refundId){
     const next=await cancelPendingSale(h.state,refundId,rpc);
     await save(h,next);
     if(next.sales.find(s=>s.id===refundId).status==="synced")throw Error("Ya se registró en el POS. Cualquier devolución debe tramitarse ahí.");
     setMessage("Cancelación confirmada. Verifica que el efectivo no haya sido devuelto antes; conserva el comprobante.");
     return;
   }
   const result=await syncOfflineBatch(h,{send:rpc,save:next=>save(h,next),check,automatic});
   delay.current=result.status==="retry"||result.status==="review"?Math.min(120000,delay.current*2):3000;
   if(result.status==="review")setAuto(false);
   setMessage(result.status==="review"?"Revisa la autorización y el ticket antes de reintentar.":result.status==="retry"?"Sin confirmación. Se conserva el ticket.":result.remaining?"Quedan ventas por conciliar. Continúa o activa el reintento automático.":"Conciliación terminada. Verifica los folios.");
 }
 async function finish(h){
   if(h?.state.deviceV3)throw Error("Usa el cierre firmado del panel global.");
   if(!h||pending(h.state).length)throw Error("Concilia los pendientes antes de finalizar.");
   if(h.state.suspended&&!confirm("Hay un carrito suspendido sin cobrar. ¿Descartarlo al finalizar?"))return;
   if(!confirm("¿Detener ventas offline y liberar la reserva?"))return;
   await save(h,{...h.state,stopped:true});
   await save(h,await closeLease(h.state,rpc));
   setAuto(false);setMessage("Reserva liberada. Ya puedes cerrar la caja.");
 }
 async function restore(file){
   if(!file||file.size>50000000||await hasVault())throw Error("Usa un navegador sin terminal guardada y un archivo de hasta 50 MB.");
   const state=await readBackup(JSON.parse(await file.text()),pass);
   check(state);
   if(state.deviceV3)throw Error("Respaldo firmado: requiere recuperación administrativa del diario completo.");
   await verifyBackup(state,rpc);
   if(!confirm("Usa solo el último respaldo y deja de operar el equipo original. La copia solo permite conciliar. ¿Continuar?"))return;
   vault.current=await createVault(state,pass);setPass("");setExists(true);setLocal(state);
 }
 useEffect(()=>{
   if(!auto||!local||local.deviceV3||local.finished||local.opening||busy)return;
   const online=()=>void run(async h=>{
     if(!h||h.state.finished||!pending(h.state).length)return;
     await sync(h,undefined,true);
   });
   window.addEventListener("online",online);
   const timer=setTimeout(online,pending(local).length?delay.current:15000);
   return()=>{clearTimeout(timer);window.removeEventListener("online",online)};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[auto,local,busy]);
 const active=local&&!local.finished;
 const queue=local?pending(local):[];
 return <main className="mx-auto max-w-3xl space-y-5 p-5">
 <header><p className="text-sm font-semibold">{scope.businessName} · {scope.branchName}</p><h1 className="text-3xl font-bold">Mi Negocio Offline {environment==="dev"?"· DEV · Solo pruebas":""}</h1></header>
 <p className="rounded-xl bg-amber-50 p-4 text-amber-950">Solo efectivo y productos por pieza sin promociones. Prepara una terminal por sucursal con la caja abierta. La autorización dura 8 horas. Concilia y finaliza para liberar existencias y poder cerrar caja. No borres los datos del navegador.</p>
 <section className={panel}>
 <h2 className="text-xl font-semibold">{active?"Terminal preparada":exists&&!local?"Desbloquear terminal":"Preparar terminal"}</h2>
 {remote?.active&&<p>Reserva de la sucursal hasta {when(remote.expires)}. {remote.own?"Usa el equipo donde la preparaste.":"Pertenece a otro administrador."}</p>}
 {!local&&<label className="block">Frase local de al menos 12 caracteres, distinta de tu contraseña<input type="password" autoComplete="off" className="mt-2 block w-full rounded-lg border p-3" value={pass} onChange={e=>setPass(e.target.value)}/></label>}
 {!local&&exists&&<button className={primary} disabled={busy||pass.length<12} onClick={()=>run(unlock)}>Desbloquear</button>}
 {(exists===false||local?.finished)&&!remote?.active&&!enabled&&<p>Nuevas autorizaciones deshabilitadas. La conciliación sigue disponible.</p>}
 {(exists===false||local?.finished)&&!remote?.active&&enabled&&<>
 <label className="block">Máximo de piezas a reservar por producto<input className="ml-2 w-24 rounded-lg border p-2" type="number" min="1" max="100" value={limit} onChange={e=>setLimit(e.target.value)}/></label>
 {signedEnabled&&<><label className="block"><input type="checkbox" checked={deviceMode} onChange={e=>setDeviceMode(e.target.checked)}/> Preparar caja firmada anticipadamente (DEV)</label>{deviceMode&&<label>Fondo autorizado (MXN) <input value={fund} onChange={e=>setFund(e.target.value)} inputMode="decimal" className="border rounded p-2"/></label>}</>}
 <button className={primary} disabled={busy||(!local&&pass.length<12)} onClick={()=>run(prepare)}>Reservar y preparar</button></>}
 {exists===false&&remote?.active&&remote.own&&<label className="block">Recuperar respaldo cifrado para conciliar<input className="block w-full" type="file" accept=".json" disabled={busy||pass.length<12} onChange={e=>{const file=e.target.files[0];e.target.value="";if(file)run(()=>restore(file))}}/></label>}
 {local?.opening&&<><button className={primary} disabled={busy} onClick={()=>run(resume)}>Reintentar apertura con la misma reserva</button><button className={button} disabled={busy} onClick={()=>run(abandon)}>Descartar solicitud sin reserva</button></>}
 {active&&!local.stopped&&<a className={primary+" inline-block"} href="/offline-terminal/index.html" target="_blank" rel="noopener">Abrir terminal offline ↗</a>}
 {local&&<button className={button+" ml-2"} disabled={busy} onClick={lock}>Bloquear</button>}
 <p role="status" className="font-semibold">{busy?"Procesando…":message}</p>
 </section>
 {local&&<section className={panel}><h2 className="text-xl font-semibold">{active?"Conciliación":"Sesión finalizada"}</h2>
 <p>{local.catalog.length} productos · {queue.length} pendientes · Vencimiento {when(local.expiresAt)}</p>
 <p>{money(queue.reduce((sum,s)=>sum+s.total,0))} pendientes · {persistent?"Almacenamiento persistente":"Persistencia sin confirmar"} · Última confirmación {local.lastSync?when(local.lastSync):"sin registrar"}</p>
 {active&&!local.opening&&local.deviceV3&&<p>Usa el panel global de caja firmada para activar, conciliar y cerrar.</p>}
 {active&&!local.opening&&!local.deviceV3&&<><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>run(sync)}>Conciliar ventas</button>
 <button className={button} disabled={busy||queue.length>0||local.restored} onClick={()=>run(finish)}>Finalizar y liberar</button></div>
 <label className="block"><input type="checkbox" checked={auto} disabled={busy} onChange={e=>{const value=e.target.checked;run(async h=>{await save(h,{...h.state,autoSync:value});setAuto(value)})}}/> Conciliar automáticamente con esta página abierta y desbloqueada</label></>}
 {local.sales.map(s=><div key={s.id} className="border-t pt-3"><b>{money(s.total)} · {s.status==="synced"?"Folio "+(s.serverNumber||s.serverId):s.status==="refunded"?"Cancelada · verificar devolución":s.status==="review"?"Requiere revisión":s.status==="sending"?"Enviando":"Pendiente"}</b>
 <p className="break-all text-sm">{when(s.createdAt)} · {s.id}</p><p>{s.lines.map(l=>l.quantity+" × "+l.name).join(", ")}</p>
 {!local.deviceV3&&(local.protocol===2?queue[0]===s:queue.includes(s))&&<button className={button} disabled={busy} onClick={()=>{if(confirm("¿Cancelar definitivamente esta venta pendiente de "+money(s.total)+"? Devuelve el efectivo únicamente tras confirmar la cancelación en el servidor."))run(h=>sync(h,s.id))}}>Cancelar venta pendiente</button>}</div>)}</section>}
 {remote?.active&&(!active||local?.restored)&&Date.parse(remote.expires)<Date.now()&&<details className={panel}><summary>Recuperación por pérdida de equipo</summary><p>Solo si no hay forma de recuperar la terminal. Revisa antes los respaldos y el efectivo. Las operaciones locales sin conciliar ya no podrán sincronizarse.</p>
 <button className={button} disabled={busy} onClick={()=>run(async()=>{if(prompt("Escribe LIBERAR para invalidar la terminal vencida")==="LIBERAR"){await rpc("emergency",null,{expires:remote.expires});setMessage("Reserva vencida liberada. Verifica caja e inventario.");}})}>Liberar reserva vencida</button></details>}
 </main>;
}
