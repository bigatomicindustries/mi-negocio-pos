import type { RecoveryRow } from "./sales-recovery-service";

const statusLabel = { pending: "Por confirmar", committed: "Registrada · ticket pendiente", rejected: "Rechazada · por revisar" };

export default function SaleReconciliationPanel({rows,loading,error,busy,onRefresh,formatoDinero}: {
  rows: RecoveryRow[]; loading: boolean; error: string; busy: boolean; onRefresh: () => void; formatoDinero: (n:number) => string;
}) {
  return <section aria-label="Conciliación de ventas" className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-semibold">Conciliación de ventas</h2>
        <p className="text-sm text-slate-500">Operaciones de esta sucursal pendientes de confirmar o revisar.</p></div>
      <button type="button" onClick={onRefresh} disabled={busy || loading} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium disabled:opacity-50">{loading ? "Consultando…" : "Actualizar"}</button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {!error && !loading && !rows.length && <p className="mt-3 text-sm text-slate-500">Sin ventas por conciliar.</p>}
    {!!rows.length && <div className="mt-3 grid gap-2">
      {rows.map(row => <article key={row.operation_id} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-slate-800">
        <div className="flex flex-wrap justify-between gap-2"><strong>{statusLabel[row.status]}</strong><strong>{formatoDinero(Number(row.total))}</strong></div>
        <p>{row.own ? "Tu operación" : row.cashier ?? "Otro cajero"} · {new Date(row.created_at).toLocaleString("es-MX")} · {row.payment_method === "cash" ? "Efectivo" : row.payment_method === "card" ? "Tarjeta" : "Transferencia"}</p>
        {row.sale_number && <p>Folio: {row.sale_number}</p>}
        {row.message && <p>{row.message}</p>}
        <p className="break-all text-xs text-slate-600">{row.operation_id}</p>
        {!row.own && <p className="mt-1 text-xs">Solo el cajero original puede recuperar y conciliar esta operación.</p>}
      </article>)}
      {rows.length === 100 && <p className="text-xs text-slate-500">Se muestran hasta 100 operaciones de esta sucursal.</p>}
    </div>}
  </section>;
}
