"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { VIRTUAL_TERMINAL, normalizePointAmount, canSimulate, statusLabels, type PointOrder, type PointScenario } from "@/lib/pointOrders";

const scenarios: { value: PointScenario; label: string }[] = [
  { value: "processed", label: "Aprobar" }, { value: "failed", label: "Rechazar" },
  { value: "canceled", label: "Cancelar" }, { value: "action_required", label: "Requiere acción" },
  { value: "refunded", label: "Reembolsar" }, { value: "expired", label: "Expirar" }
];
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export default function PointSandbox({ fixedAmount, localOnly = false }: { fixedAmount?: string; localOnly?: boolean } = {}) {
  const [mode, setMode] = useState<"local" | "official">("local");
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
  return (
    <section className="mt-6 rounded-3xl border border-slate-200 bg-white p-7 shadow-sm" aria-labelledby="point-sandbox-title">
      <h2 id="point-sandbox-title" className="text-xl font-bold text-slate-900">Laboratorio Point · Pruebas</h2>
      <p className="mt-2 text-sm text-slate-600">Sin cargos reales ni movimientos de ventas, inventario o caja. Usa el simulador local sin credenciales. {officialAvailable ? "También puedes usar la terminal virtual de Mercado Pago." : "El sandbox oficial solo se habilita en un entorno de QA autorizado."}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <label className="text-sm">Modo
          <select className="ml-2 rounded border p-2" value={mode} disabled={busy || !!operation}
            onChange={e => setMode(e.target.value === "official" ? "official" : "local")}>
            <option value="local">Simulador local</option>{officialAvailable && !localOnly && <option value="official">Sandbox oficial</option>}
          </select>
        </label>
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
      <div className="mt-4 flex flex-wrap gap-2">
        {!order && <button type="button" className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50" disabled={busy} onClick={create}>{operation ? "Reintentar misma orden" : "Enviar cobro de prueba"}</button>}
        {order && scenarios.filter(s => canSimulate(order.status, s.value)).map(s =>
          <button key={s.value} type="button" className="rounded-lg border px-4 py-2 disabled:opacity-50" disabled={busy} onClick={() => simulate(s.value)}>{s.label}</button>
        )}
        {order && mode === "official" && <button type="button" className="rounded-lg border px-4 py-2" disabled={busy} onClick={refresh}>Consultar estado</button>}
        {operation && <button type="button" className="rounded-lg border px-4 py-2" disabled={busy} onClick={() => {
          if ((!order || ["created","at_terminal","action_required"].includes(order.status)) && !window.confirm("La orden de prueba podría seguir pendiente. ¿Descartar esta sesión de pruebas?")) return;
          reset();
        }}>Nueva prueba</button>}
      </div>
    </section>
  );
}
