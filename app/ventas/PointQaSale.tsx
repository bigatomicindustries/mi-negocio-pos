"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Run = {phase:string;ticket?:string;order?:string;payment?:string};
export default function PointQaSale({ branch, product }: {branch:string;product:string}) {
  const [run, setRun] = useState<Run | null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const request = useCallback(async (start:boolean) => {
    const {data} = await supabase.auth.getSession();
    if (!data.session) throw new Error();
    const result = await fetch("/api/mercadopago/point/sandbox", {
      method:"POST", cache:"no-store",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},
      body:JSON.stringify({action:start?"qa_sale":"qa_status",operation:crypto.randomUUID(),branch,product,quantity:1,total:20})
    });
    if (!result.ok) throw new Error();
    return await result.json() as Run;
  },[branch,product]);
  useEffect(()=>{
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    const read=async()=>{
      try {
        const status=await request(false);
        if (!active) return;
        setRun(status);
        setError("");
        if (!["ready","committed","review"].includes(status.phase)) timer=setTimeout(read,5000);
      } catch { if (active) setError("Vuelve a abrir el carrito para consultar la misma prueba."); }
    };
    if (!busy) void read();
    return ()=>{active=false;clearTimeout(timer);};
  },[request,busy]);
  async function start(){
    setBusy(true);
    try { setRun(await request(true)); }
    catch { setError("Consulta el estado antes de continuar."); }
    finally { setBusy(false); }
  }
  return <section className="mt-3 rounded-xl border border-amber-500 p-3 text-sm" aria-live="polite">
    <strong>Point · Venta única de prueba en DEV</strong>
    {error ? <p role="alert">{error}</p> : run?.phase==="ready" ?
      <><p>Simula $20 con tarjeta, registra un ticket y descuenta una pieza del inventario de prueba.</p>
        <button type="button" disabled={busy} onClick={start} className="mt-2 rounded-lg bg-blue-700 p-2 text-white">Iniciar prueba con inventario</button></> :
      run?.phase==="committed" ? <><p>Prueba ya registrada. Consulta el ticket {run.ticket} en Historial. El carrito actual sigue abierto.</p>
        <p className="break-all text-xs">{run.order} · {run.payment}</p></> :
      run?.phase==="review" ? <p>Revisa la operación con el administrador. No repitas el cobro.</p> :
      <p>Consultando la prueba de $20. Puedes volver a abrir este carrito para ver el resultado.</p>}
  </section>;
}
