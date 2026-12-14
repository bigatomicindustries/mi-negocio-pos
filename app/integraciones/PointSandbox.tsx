"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { VIRTUAL_TERMINAL, normalizePointAmount, canSimulate, statusLabels, sandboxReceiptMatches, type PointOrder, type PointScenario } from "@/lib/pointOrders";

const scenarios: { value: PointScenario; label: string }[] = [
  { value: "processed", label: "Aprobar" }, { value: "failed", label: "Rechazar" },
  { value: "canceled", label: "Cancelar" }, { value: "action_required", label: "Requiere acción" },
  { value: "refunded", label: "Reembolsar" }, { value: "expired", label: "Expirar" }
];
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export default function PointSandbox({ fixedAmount, localOnly = false, checkoutConcept, onExit }: { fixedAmount?: string; localOnly?: boolean; checkoutConcept?: string; onExit?: () => void } = {}) {
  const checkoutMode = checkoutConcept !== undefined;
  const [mode, setMode] = useState<"local" | "official">(checkoutMode ? "official" : "local");
  const [amount, setAmount] = useState(fixedAmount ?? "350.00");
  const [operation, setOperation] = useState("");
  const [order, setOrder] = useState<PointOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const [officialAvailable, setOfficialAvailable] = useState(false);
  useEffect(() => {
    if (localOnly) return;
    let stopped = false;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session?.access_token) return;
        const res = await fetch("/api/mercadopago/point/sandbox", { headers: { Authorization: "Bearer " + data.session.access_token }, cache: "no-store" });
        if (!stopped && res.ok) setOfficialAvailable((await res.json()).available === true);
      } catch { /* Local mode remains available. */ }
    })();
    return () => { stopped = true; };
  }, [localOnly]);
  async function api(payload: object): Promise<{ order: PointOrder; accepted?: boolean }> {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.access_token) throw new Error("Inicia sesión nuevamente.");
    const res = await fetch("/api/mercadopago/point/sandbox", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + data.session.access_token },
      body: JSON.stringify(payload), cache: "no-store"
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error ?? "No se pudo consultar la orden.");
    return result;
  }
  async function run(task: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try { await task(); } catch (e) { setError(e instanceof Error ? e.message : "Error de prueba."); }
    finally { busyRef.current = false; setBusy(false); }
  }
  function create() {
    void run(async () => {
      if (checkoutMode && (!officialAvailable || mode !== "official")) throw new Error("Sandbox oficial no disponible.");
      const value = normalizePointAmount(amount);
      const id = operation || crypto.randomUUID();
      setOperation(id);
      if (mode === "local") {
        setOrder({ id: "LOCAL-" + id, status: "created", statusDetail: "created", paymentId: null, amount: value });
      } else {
        const result = await api({ action: "create", operation: id, amount: value });
        setOrder(result.order);
      }
    });
  }
  function refresh() {
    if (!order || mode !== "official") return;
    void run(async () => setOrder((await api({ action: "read", operation, orderId: order.id })).order));
  }
  function simulate(scenario: PointScenario) {
    if (!order || !canSimulate(order.status, scenario)) return;
    const current = order;
    void run(async () => {
      if (mode === "local") {
        if (scenario !== "refunded") {
          setOrder({ ...current, status: "at_terminal", statusDetail: "at_terminal" });
          await sleep(650);
        }
        setOrder({ ...current, status: scenario, statusDetail: scenario,
          paymentId: scenario === "processed" ? "LOCAL-PAY-" + operation : current.paymentId });
        return;
      }
      await api({ action: "simulate", operation, orderId: current.id, scenario });
      for (let i = 0; i < 25; i++) {
        await sleep(2000);
        const result = await api({ action: "read", operation, orderId: current.id });
        setOrder(result.order);
        if (result.order.status === scenario || (result.order.status !== current.status && ["processed", "failed", "canceled", "expired", "refunded"].includes(result.order.status))) return;
      }
      setError("El resultado sigue pendiente. Consulta la misma orden.");
    });
  }
  function reset() { setOrder(null); setOperation(""); setError(""); }
  const receiptReady = checkoutMode && sandboxReceiptMatches(order, fixedAmount ?? "");
  return (
    <section className="mt-6 rounded-3xl border border-slate-200 bg-white p-7 shadow-sm" aria-labelledby="point-sandbox-title">
      <h2 id="point-sandbox-title" className="text-xl font-bold text-slate-900">{checkoutMode ? "Cobro Point desde Ventas · PRUEBA" : "Laboratorio Point · Pruebas"}</h2>
      <p className="mt-2 text-sm text-slate-600">Sin cargos reales ni movimientos de ventas, inventario o caja. Usa el simulador local sin credenciales. {officialAvailable ? "También puedes usar la terminal virtual de Mercado Pago." : "El sandbox oficial solo se habilita en un entorno de QA autorizado."}</p>
      {checkoutMode && <p className="mt-3 text-sm font-semibold">{checkoutConcept}</p>}
      {checkoutMode && !officialAvailable && <p role="status" className="mt-3 text-sm text-amber-800">Verificando acceso al Sandbox oficial. No se habilitará ningún cobro real.</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        {checkoutMode ? <p className="text-sm font-semibold">Modo: Sandbox oficial</p> : <label className="text-sm">Modo
          <select className="ml-2 rounded border p-2" value={mode} disabled={busy || !!operation}
            onChange={e => setMode(e.target.value === "official" ? "official" : "local")}>
            <option value="local">Simulador local</option>{officialAvailable && !localOnly && <option value="official">Sandbox oficial</option>}
          </select>
        </label>}
        <label className="text-sm">Importe MXN
          <input className="ml-2 w-32 rounded border p-2" inputMode="decimal" value={amount}
            disabled={busy || !!operation || fixedAmount !== undefined} onChange={e => setAmount(e.target.value)} />
        </label>
      </div>
      <p className="mt-3 text-sm text-slate-500">Terminal: {mode === "local" ? "Simulada localmente" : VIRTUAL_TERMINAL}</p>
      {error && <p role="alert" className="mt-3 rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="mt-4 rounded-xl border p-4" aria-live="polite">
        <p className="text-sm font-semibold text-amber-700">PRUEBA · NO ES UN PAGO REAL</p>
        <p className="mt-2 text-2xl font-bold">{order ? "$" + order.amount : "Terminal disponible"}</p>
        <p className="mt-2">{order ? statusLabels[order.status] ?? order.status : "Sin orden"}</p>
        {order && <p className="mt-2 break-all text-xs text-slate-500">{order.id}{order.paymentId ? " · " + order.paymentId : ""}</p>}
        {busy && <p className="mt-2 text-sm">Consultando resultado de prueba…</p>}
      </div>
      {receiptReady && <div role="status" className="mt-4 rounded-xl border border-green-600 p-4"><h3 className="font-bold">Comprobante Point · SOLO PRUEBA</h3><p>{checkoutConcept}</p><p className="font-semibold">Importe confirmado: ${order?.amount} MXN</p><p className="break-all text-xs">Orden: {order?.id}</p><p className="break-all text-xs">Pago: {order?.paymentId}</p><p className="mt-2 text-sm">Confirmado por la API de Mercado Pago. No es un ticket fiscal ni una venta registrada; no modifica caja o inventario.</p></div>}
      {checkoutMode && order?.status === "processed" && !receiptReady && <p role="alert" className="mt-3 text-sm text-amber-800">El estado de la orden es procesado, pero falta verificar los datos del pago de prueba. Consulta la misma orden.</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {!order && <button type="button" className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50" disabled={busy || (checkoutMode && !officialAvailable)} onClick={create}>{operation ? "Reintentar misma orden" : "Enviar cobro de prueba"}</button>}
        {order && scenarios.filter(s => canSimulate(order.status, s.value)).map(s =>
          <button key={s.value} type="button" className="rounded-lg border px-4 py-2 disabled:opacity-50" disabled={busy} onClick={() => simulate(s.value)}>{s.label}</button>
        )}
        {order && mode === "official" && <button type="button" className="rounded-lg border px-4 py-2" disabled={busy} onClick={refresh}>Consultar estado</button>}
        {operation && !checkoutMode && <button type="button" className="rounded-lg border px-4 py-2" disabled={busy} onClick={() => {
          if ((!order || ["created","at_terminal","action_required"].includes(order.status)) && !window.confirm("La orden de prueba podría seguir pendiente. ¿Descartar esta sesión de pruebas?")) return;
          reset();
        }}>Nueva prueba</button>}
      </div>
      {checkoutMode && onExit && <button type="button" className="mt-4 w-full rounded-lg border p-3" disabled={busy} onClick={() => {
        if (operation && (!order || ["created","at_terminal","action_required","waiting_capture"].includes(order.status)) && !window.confirm("La orden de prueba puede seguir pendiente. ¿Salir sin registrar ninguna venta?")) return;
        onExit();
      }}>Cerrar prueba y volver al carrito</button>}
    </section>
  );
}
