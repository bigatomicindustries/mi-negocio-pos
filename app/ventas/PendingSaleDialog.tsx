import type { PendingWebSale } from "@/lib/pendingWebSale";

type Props = { pendingSale: PendingWebSale; procesandoCobro: boolean; onRetry: () => void; formatoDinero: (cantidad: number) => string; onExit?: () => void };

export default function PendingSaleDialog({ pendingSale, procesandoCobro, onRetry, formatoDinero, onExit }: Props) {
  return (
          <div role="alertdialog" aria-modal="true" aria-label="Venta por confirmar" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
              <h2 className="text-xl font-bold text-amber-800">Venta por confirmar</h2>
              <p className="mt-2 text-sm text-slate-700">No vuelvas a cobrar al cliente. Reintenta la operación original para recuperar o registrar la misma venta.</p>
              <p className="mt-3 font-semibold">Total: {formatoDinero(pendingSale.args.p_expected_total)}</p>
              <p className="mt-1 text-xs break-all text-slate-500">Operación: {pendingSale.args.p_client_operation_id}</p>
              <button type="button" disabled={procesandoCobro} onClick={onRetry}
                className="mt-4 w-full rounded-xl bg-green-600 px-4 py-3 font-semibold text-white disabled:opacity-50">
                {procesandoCobro ? "Confirmando…" : "Reintentar confirmación"}
              </button>
              {onExit && <button type="button" disabled={procesandoCobro} onClick={onExit} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 font-medium disabled:opacity-50">Volver al panel (conservar operación pendiente)</button>}
            </div>
          </div>
  );
}
