import { Modal } from "../components/ui/Modal";
import { Button } from "../components/ui";
import type { PendingWebSale } from "@/lib/pendingWebSale";
import type { RecoveryRow } from "./sales-recovery-service";

type Props = { pendingSale: PendingWebSale; recovery?: RecoveryRow; procesandoCobro: boolean; onRetry: () => void; formatoDinero: (cantidad: number) => string; onExit?: () => void; onDismiss?: () => void };

export default function PendingSaleDialog({ pendingSale, recovery, procesandoCobro, onRetry, formatoDinero, onExit, onDismiss }: Props) {
  return (
    <Modal title="Venta por confirmar" alert busy={procesandoCobro} dismissOutside={false} onDismiss={() => onDismiss?.()}>
              <p className="mt-2 text-sm text-slate-700">{recovery?.status === "committed" ? "La venta ya está registrada. Recupera el ticket sin volver a cobrar." : recovery?.status === "rejected" ? "El servidor confirmó que no se registró la venta. Revisa el resultado y concilia el pago con el cliente." : "No vuelvas a cobrar al cliente. Verifica el pago recibido y reintenta la confirmación de esta misma venta."}</p>
              {recovery && <p className="mt-2 text-sm font-medium text-amber-900">Respaldo en servidor · {recovery.status === "committed" ? "Registrada, ticket pendiente" : recovery.status === "rejected" ? "Rechazada" : "Por confirmar"}</p>}
              <p className="mt-3 font-semibold">Total: {formatoDinero(pendingSale.args.p_expected_total)}</p>
              <p className="mt-1 text-xs break-all text-slate-500">Operación: {pendingSale.args.p_client_operation_id}</p>
              <Button busy={procesandoCobro} onClick={onRetry}
                className="mt-4 w-full">
                {procesandoCobro ? "Confirmando…" : recovery?.status === "committed" ? "Recuperar ticket" : recovery?.status === "rejected" ? "Revisar resultado" : "Reintentar confirmación"}
              </Button>
              {onDismiss && <button type="button" disabled={procesandoCobro} onClick={onDismiss} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 font-medium disabled:opacity-50">Cerrar (conservar pendiente)</button>}
              {onExit && <button type="button" disabled={procesandoCobro} onClick={onExit} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 font-medium disabled:opacity-50">Volver al panel (conservar operación pendiente)</button>}
    </Modal>
  );
}
