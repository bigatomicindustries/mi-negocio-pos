"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { cents, exclusive, hasVault, pending, refreshVault, saveVault, unlockVault } from "../../public/offline-terminal/core.mjs";
import { assertOfflineIdentity, declareLocalCashCount, localCashSummary, syncOfflineBatch } from "@/lib/offline-operations.mjs";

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
    if(!pending(h.state).length || h.state.opening || h.state.finished)return;
    // A successful authenticated backend request, not navigator.onLine,
    // is the only evidence that the server can be reached.
    const {data,error}=await supabase.auth.getUser();
    check(h.state);
    if(error || data?.user?.id!==identity.userId){
      delay.current=Math.min(120000,delay.current*2);
      setMessage("No se pudo verificar la sesión; se conservan los tickets.");
      return;
    }
    const result=await syncOfflineBatch(h,{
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
      <summary className="cursor-pointer font-semibold">Terminal offline {summary ? "· "+summary.count+" pendientes" : "· desbloquear"}</summary>
      {!state ? <form className="mt-2 flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void run(unlock);}}>
        <label>Frase local <input type="password" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)} className="rounded border p-1"/></label>
        <button disabled={busy||pass.length<12} className="rounded border px-2">Desbloquear</button>
      </form> : <div className="mt-2 space-y-2">
        <p>Ventas locales no canceladas: {money(summary.captured)} · Pendiente: {money(summary.pendingAmount)} · Confirmado: {money(summary.confirmed)}</p>
        {summary.canceled>0&&<p>Tickets cancelados: {money(summary.canceled)}. Verifica la devolución física.</p>}
        {state.cashCount&&<p>Arqueo declarado: {money(state.cashCount.counted)}. No equivale a un cierre de caja confirmado.</p>}
        {!state.finished&&!state.opening&&<>
          <button disabled={busy||!summary.count} onClick={()=>void run(h=>sync(h))} className="rounded border px-2 py-1">Conciliar pendientes</button>
          <label className="ml-2"><input type="checkbox" checked={automatic} disabled={busy} onChange={e=>{setAutomatic(e.target.checked);activity();}}/> Reintentar en el POS abierto</label>
          {state.protocol===2&&!state.stopped&&!state.restored&&!state.suspended&&<form className="space-y-1" onSubmit={e=>{
            e.preventDefault();
            if(confirm("Detener ventas de esta terminal y guardar un arqueo declarado. La caja central seguirá abierta hasta conciliar y finalizar."))void run(async h=>{
              if(!h)throw Error("Desbloquea la terminal.");
              await save(h,declareLocalCashCount(h.state,cents(counted)));setCounted("");setMessage("Arqueo guardado. Finaliza desde Contingencia después de conciliar.");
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
