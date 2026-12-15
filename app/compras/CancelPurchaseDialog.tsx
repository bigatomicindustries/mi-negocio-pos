"use client";
import ActionIcon from "@/components/ActionIcon";
import type { PurchasesController } from "./usePurchasesController";

type Props = Pick<PurchasesController, "compraSeleccionada" | "mostrarCancelarCompra" | "setMostrarCancelarCompra" | "cancelandoCompra" | "errorCancelacion" | "cancelarCompra">;

export default function CancelPurchaseDialog({ compraSeleccionada, mostrarCancelarCompra, setMostrarCancelarCompra, cancelandoCompra, errorCancelacion, cancelarCompra }: Props) {
  return (
    <>
{mostrarCancelarCompra && compraSeleccionada && (
  <div
    className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4"
    onClick={() => {
      if (!cancelandoCompra) {
        setMostrarCancelarCompra(false);
      }
    }}
  >
    <div
      className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-xl">
        <ActionIcon name="triangle-alert" />
      </div>

      <h2 className="mt-5 text-2xl font-bold text-slate-900">
        ¿Cancelar esta compra?
      </h2>

      <p className="mt-2 text-sm leading-6 text-slate-500">
        Estás por cancelar{" "}
        <span className="font-semibold text-slate-700">
          {compraSeleccionada.number}
        </span>
        .
      </p>

      <div className="mt-5 rounded-2xl bg-red-50 p-4">
        <p className="text-sm font-semibold text-red-700">
          Esta operación revertirá:
        </p>

        <div className="mt-2 space-y-1 text-sm text-red-600">
          <p>• Las unidades agregadas al inventario</p>
          <p>• El estado de la compra</p>
          <p>• El movimiento de caja, cuando corresponda</p>
        </div>
      </div>

      <p className="mt-4 text-xs leading-5 text-slate-500">
        El costo anterior se recupera cuando está guardado y no hubo un cambio posterior.
        En compras antiguas sin ese dato, revisa el costo en Productos después de cancelar.
        La compra no será eliminada. Permanecerá en el
        historial como cancelada. Si fue pagada desde una caja ya cerrada, requiere conciliación antes de cancelar.
      </p>

      {errorCancelacion && (
        <div role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{errorCancelacion}</div>
      )}

      <div className="mt-7 grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={cancelandoCompra}
          onClick={() =>
            setMostrarCancelarCompra(false)
          }
          className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Volver
        </button>

        <button
          type="button"
          disabled={cancelandoCompra}
          onClick={cancelarCompra}
          className="rounded-xl bg-red-600 px-5 py-3 font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {cancelandoCompra
            ? "Cancelando..."
            : "Sí, cancelar"}
        </button>
      </div>
    </div>
  </div>
)}
    </>
  );
}
