"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { activateDeviceCash, captureDeviceMovement, captureDeviceCount, deviceCashBalance, cents, exclusive, hasVault, pending, refreshVault, saveVault, unlockVault } from "../../public/offline-terminal/core.mjs";
import { assertOfflineIdentity, declareLocalCashCount, localCashSummary, syncOfflineBatch, devicePending, syncDeviceBatch, auditDeviceCash, closeDeviceCash } from "@/lib/offline-operations.mjs";

const environment = process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pablbrladwjuczhazsms.supabase.co" ? "dev" :
  process.env.NEXT_PUBLIC_SUPABASE_URL === "https://jfprzmxwrkbufsbqwvnc.supabase.co" ? "prod" : null;
const money = n => new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n/100);
const enabled = environment === "dev" || (environment === "prod" && process.env.NEXT_PUBLIC_OFFLINE_JOURNAL === "1");

export default function OfflineSyncPanel() {
  const {user,perfil,negocio,sucursalActiva,cargando,cargandoSucursales,cerrandoSesion,puedeOperar} = useAuth();
  if (!enabled || (environment === "prod" && typeof window !== "undefined" && location.hostname !== "pos.mybusiness.mx") ||
      cargando || cargandoSucursales || cerrandoSesion || !puedeOperar ||
      !user || perfil?.id !== user.id || !perfil.active || perfil.role !== "admin" ||
      !negocio?.active || !sucursalActiva?.active) return null;
  const identity = {environment,userId:user.id,businessId:negocio.id,branchId:sucursalActiva.id};
  return <SyncPanel key={Object.values(identity).join(":")} identity={identity}/>;
}

function SyncPanel({identity}) {
  const vault = useRef(null), alive = useRef(false), working = useRef(false);
  const delay = useRef(3000), idle = useRef(null);
  const [exists,setExists] = useState(false), [state,setState] = useState(null);
  const [busy,setBusy] = useState(false), [pass,setPass] = useState(""), [message,setMessage] = useState("");
  const [automatic,setAutomatic] = useState(false), [counted,setCounted] = useState("");
  const [movementType,setMovementType]=useState("income"),[movementAmount,setMovementAmount]=useState(""),[concept,setConcept]=useState("");
  function check(s) {
    if (!alive.current) throw Error("La sesión cambió.");
    assertOfflineIdentity(s,identity);
  }
  function lock() {
    if (working.current) { idle.current = setTimeout(lock,1000); return; }
    vault.current = null; setState(null); setAutomatic(false); setPass(""); setCounted("");
  }
  function activity() {
    clearTimeout(idle.current);
    if (vault.current) idle.current = setTimeout(lock,300000);
  }
  useEffect(() => {
    alive.current = true;
    const discover = () => void hasVault().then(value => {if(alive.current)setExists(value);}).catch(()=>{});
    discover();
    const poll = setInterval(discover,15000);
    window.addEventListener("focus",discover);
    window.addEventListener("pointerdown",activity);
    window.addEventListener("keydown",activity);
    return () => {
      alive.current=false; vault.current=null; clearTimeout(idle.current);clearInterval(poll);
      window.removeEventListener("focus",discover);
      window.removeEventListener("pointerdown",activity);
      window.removeEventListener("keydown",activity);
    };
  // Identity is immutable for this keyed component.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  async function run(action) {
    if (working.current || !alive.current) return;
    working.current=true;setBusy(true);
    try {
      await exclusive(async () => {
        const h=vault.current;
        if(h){await refreshVault(h);check(h.state);setState(h.state);}
        await action(h);
      });
    } catch(e) { if(alive.current)setMessage(e.message || "No se pudo completar; conserva los tickets."); }
    finally {working.current=false;if(alive.current)setBusy(false);}
  }
  async function save(h,next) {
    // An in-flight acknowledgment may be safely persisted to the SAME vault,
    // but a changed UI identity must not initiate another request.
    await saveVault(h,next);
    if(alive.current)setState(next);
  }
  async function unlock() {
    const h=await unlockVault(pass);check(h.state);
    vault.current=h;setState(h.state);setPass("");setAutomatic(false);
    setMessage("Terminal desbloqueada para conciliación.");activity();
  }
  async function sync(h, auto=false) {
    if(!h)throw Error("Desbloquea la terminal.");
    if(auto && !automatic)return;
    if(!devicePending(h.state) || h.state.opening || h.state.finished)return;
    if(auto&&h.state.deviceV3?.review){setAutomatic(false);return;}
    // A successful authenticated backend request, not navigator.onLine,
    // is the only evidence that the server can be reached.
    const {data,error}=await supabase.auth.getUser();
    check(h.state);
    if(error || data?.user?.id!==identity.userId){
      delay.current=Math.min(120000,delay.current*2);
      setMessage("No se pudo verificar la sesión; se conservan los tickets.");
      return;
    }
    const result=h.state.deviceV3?await syncDeviceBatch(h,{check,automatic:auto,save:next=>save(h,next),send:args=>deviceRpc(h,args)}):await syncOfflineBatch(h,{
      check,automatic:auto,save:next=>save(h,next),
      send:async(action,lease,payload)=>{
        check(h.state);
        const response=await supabase.rpc("offline_pos_v1",{p_branch:identity.branchId,p_session:lease,p_action:action,p_data:payload});
        if(response.error)throw Object.assign(Error(response.error.message),{code:response.error.code});
        return response.data;
      }
    });
    if(!alive.current)return;
    delay.current=result.status==="retry"?Math.min(120000,delay.current*2):3000;
    if(result.status==="review")setAutomatic(false);
    setMessage(result.status==="review"?"Una operación requiere revisión. No se reenviará automáticamente.":
      result.status==="retry"?"Respuesta pendiente; se conserva el UUID.":
      result.remaining?"Quedan "+result.remaining+" operaciones por conciliar.":"Conciliación terminada.");
  }
  async function deviceRpc(h,args){
    check(h.state);
    const {data,error}=await supabase.auth.getUser();check(h.state);
    if(error||data?.user?.id!==identity.userId)throw Error("Sesión remota no disponible.");
    const r=await supabase.rpc("offline_device_submit",args);
    if(r.error)throw Object.assign(Error(r.error.message),{code:r.error.code});
    return r.data;
  }
  async function finishDevice(h){
    if(!h?.state.deviceV3)throw Error("Desbloquea la caja firmada.");
    const v=h.state.deviceV3;
    let expected;
    if(!v.closeIntent){
      const audit=await auditDeviceCash(h,args=>deviceRpc(h,args));
      if(audit?.lease!==h.state.scope.lease||audit.device!==v.device||!Number.isSafeInteger(audit.expectedCents))throw Error("Arqueo central incompatible.");
      expected=audit.expectedCents;
      if(!confirm("Saldo central "+money(expected)+". Contado "+money(h.state.cashCount.counted)+". Confirma que revisaste todos los cobros de esta caja compartida."))return;
    }
    await closeDeviceCash(h,{send:args=>deviceRpc(h,args),save:next=>save(h,next),check,expectedCents:expected});
    setAutomatic(false);setMessage("Caja central cerrada y reserva liberada.");
  }
  useEffect(()=>{
    if(!automatic || !state || state.finished || state.opening || busy)return;
    const retry=()=>void run(h=>sync(h,true));
    const timer=setTimeout(retry,delay.current);
    window.addEventListener("online",retry);window.addEventListener("focus",retry);
    return()=>{clearTimeout(timer);window.removeEventListener("online",retry);window.removeEventListener("focus",retry);};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[automatic,state,busy]);
  if(!exists && !state)return null;
  const summary=state?localCashSummary(state):null;
  return <aside className="mx-3 my-2 rounded-xl border p-3 text-sm" aria-label="Sincronización offline">
    <details>
      <summary className="cursor-pointer font-semibold">Terminal offline {summary ? "· "+devicePending(state)+" pendientes" : "· desbloquear"}</summary>
      {!state ? <form className="mt-2 flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void run(unlock);}}>
        <label>Frase local <input type="password" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)} className="rounded border p-1"/></label>
        <button disabled={busy||pass.length<12} className="rounded border px-2">Desbloquear</button>
      </form> : <div className="mt-2 space-y-2">
        <p>Ventas locales no canceladas: {money(summary.captured)} · Pendiente: {money(summary.pendingAmount)} · Confirmado: {money(summary.confirmed)}</p>
        {summary.canceled>0&&<p>Tickets cancelados: {money(summary.canceled)}. Verifica la devolución física.</p>}
        {state.cashCount&&<p>Arqueo declarado: {money(state.cashCount.counted)}. No equivale a un cierre de caja confirmado.</p>}
        {!state.finished&&!state.opening&&<>
          <button disabled={busy||!devicePending(state)} onClick={()=>void run(h=>sync(h))} className="rounded border px-2 py-1">Conciliar pendientes</button>
          <label className="ml-2"><input type="checkbox" checked={automatic} disabled={busy} onChange={e=>{setAutomatic(e.target.checked);activity();}}/> Reintentar en el POS abierto</label>
          {state.deviceV3&&!state.opening&&!state.finished&&<div className="space-y-2 rounded border p-2">
          <p>Fondo autorizado: {money(state.deviceV3.fundCents)} · Saldo local estimado: {money(deviceCashBalance(state))}. No incluye otros canales.</p>
          {!state.deviceV3.activation&&!state.stopped&&<button disabled={busy} className="border rounded px-2" onClick={()=>{if(confirm("¿Confirmas que el fondo físico es "+money(state.deviceV3.fundCents)+"?"))void run(async h=>save(h,activateDeviceCash(h.state,h.state.deviceV3.fundCents)));}}>Activar apertura local</button>}
          {state.deviceV3.activation&&!state.stopped&&!state.restored&&<form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void run(async h=>{await save(h,captureDeviceMovement(h.state,movementType,cents(movementAmount),concept));setMovementAmount("");setConcept("");});}}>
            <select aria-label="Tipo de movimiento" value={movementType} onChange={e=>setMovementType(e.target.value)}><option value="income">Entrada</option><option value="expense">Retiro</option></select><input aria-label="Importe MXN" inputMode="decimal" value={movementAmount} onChange={e=>setMovementAmount(e.target.value)} className="border rounded"/><input aria-label="Concepto" value={concept} onChange={e=>setConcept(e.target.value)} className="border rounded"/><button disabled={busy} className="border rounded px-2">Guardar movimiento</button>
          </form>}
          {state.cashCount&&!state.finished&&<button disabled={busy||devicePending(state)>0||state.restored} className="border rounded px-2" onClick={()=>void run(finishDevice)}>Confirmar cierre central / reintentar</button>}
        </div>}
          {state.protocol===2&&(!state.deviceV3||state.deviceV3.activation)&&!state.stopped&&!state.restored&&!state.suspended&&<form className="space-y-1" onSubmit={e=>{
            e.preventDefault();
            if(confirm("Detener ventas de esta terminal y guardar un arqueo declarado. La caja central seguirá abierta hasta conciliar y finalizar."))void run(async h=>{
              if(!h)throw Error("Desbloquea la terminal.");
              await save(h,h.state.deviceV3?captureDeviceCount(h.state,cents(counted)):declareLocalCashCount(h.state,cents(counted)));setCounted("");setMessage("Arqueo guardado. Concilia y confirma el cierre correspondiente.");
            });
          }}>
            <label>Efectivo físico contado (MXN) <input type="text" inputMode="decimal" value={counted} onChange={e=>setCounted(e.target.value)} className="rounded border p-1"/></label>
            <button disabled={busy||!counted} className="rounded border px-2 py-1">Guardar arqueo y detener ventas locales</button>
          </form>}
        </>}
        <button disabled={busy} onClick={lock} className="rounded border px-2 py-1">Bloquear terminal</button>
      </div>}
      <p role="status">{busy?"Procesando…":message}</p>
      <a className="underline" href="/contingencia">Administrar autorización y cierre definitivo</a>
    </details>
  </aside>;
}
