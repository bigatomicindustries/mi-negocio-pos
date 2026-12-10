"use client";

import type { PurchasesController } from "./usePurchasesController";

type Props = Pick<PurchasesController, "productos" | "compraSeleccionada" | "setCompraSeleccionada" | "itemsDetalle" | "setItemsDetalle" | "cargandoDetalle" | "setMostrarCancelarCompra" | "setErrorCancelacion" | "cargandoDevolucion" | "blocked" | "formatoDinero" | "formatoFecha" | "nombreProveedorDeCompra" | "abrirDevolucion">;

export default function PurchaseDetailsDialog({ productos, compraSeleccionada, setCompraSeleccionada, itemsDetalle, setItemsDetalle, cargandoDetalle, setMostrarCancelarCompra, setErrorCancelacion, cargandoDevolucion, blocked, formatoDinero, formatoFecha, nombreProveedorDeCompra, abrirDevolucion }: Props) {
  return (
    <>
{compraSeleccionada && (
  <div
    className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4"
    onClick={() => {
      setCompraSeleccionada(null);
      setItemsDetalle([]);
    }}
  >
    <div
      className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-7 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      {/* ENCABEZADO */}

      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
            Detalle de compra
          </p>

          <h2 className="mt-1 text-2xl font-bold">
            {compraSeleccionada.number}
          </h2>

          <p className="mt-2 text-sm text-slate-500">
            {formatoFecha(compraSeleccionada.created_at)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCompraSeleccionada(null);
            setItemsDetalle([]);
          }}
          className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-600 transition hover:bg-slate-200"
        >
          ✕
        </button>
      </div>

      {/* PROVEEDOR */}

      <div className="mt-7 rounded-2xl bg-slate-50 p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Proveedor
        </p>

        <p className="mt-1 font-semibold">
          {nombreProveedorDeCompra(
            compraSeleccionada.supplier_id
          )}
        </p>
      </div>

      {/* PRODUCTOS */}

      <div className="mt-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Productos
        </p>

        {cargandoDetalle ? (
          <div className="mt-4 rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            Cargando productos...
          </div>
        ) : itemsDetalle.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            Esta compra no tiene productos.
          </div>
        ) : (
          <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200">
            {itemsDetalle.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-5 border-b border-slate-200 px-5 py-4 last:border-b-0"
              >
                <div>
                  <p className="font-semibold">
                    {item.name}
                  </p>

                  <p className="mt-1 text-sm text-slate-500">
                    {item.quantity} ×{" "}
                    {formatoDinero(Number(item.unit_cost))}
                  </p>
                </div>

                <p className="font-bold">
                  {formatoDinero(Number(item.subtotal))}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TOTAL */}

      <div className="mt-7 flex items-center justify-between border-t border-slate-200 pt-5">
        <span className="text-lg font-bold">
          Total
        </span>

        <span className="text-3xl font-bold">
          {formatoDinero(
            Number(compraSeleccionada.total)
          )}
        </span>
      </div>

      {/* NOTAS */}

{compraSeleccionada.notes && (
  <div className="mt-6 rounded-2xl border border-slate-200 p-5">
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
      Notas
    </p>

    <p className="mt-2 text-sm text-slate-700">
      {compraSeleccionada.notes}
    </p>
  </div>
)}

{/* ACCIONES */}

{compraSeleccionada.status === "completed" && (
  <div className="mt-6 border-t border-slate-200 pt-6">
    <button
      type="button"
      onClick={abrirDevolucion}
      disabled={cargandoDevolucion || blocked}
      className="w-full rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
    >
      {cargandoDevolucion
        ? "Preparando..."
        : "Devolver productos"}
    </button>

    <button
      type="button"
      disabled={blocked}
      onClick={() => {
        setErrorCancelacion("");
        setMostrarCancelarCompra(true);
      }}
      className="mt-3 w-full rounded-xl border border-red-200 bg-red-50 px-5 py-3 font-semibold text-red-600 transition hover:bg-red-100"
    >
      Cancelar compra
    </button>

    <p className="mt-2 text-center text-xs text-slate-500">
      Se revertirá el inventario y, cuando corresponda,
      el movimiento de caja.
    </p>
  </div>
)}

{/* CERRAR */}

<button
  type="button"
  onClick={() => {
    setCompraSeleccionada(null);
    setItemsDetalle([]);
  }}
  className="mt-7 w-full rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white transition hover:bg-slate-800"
>
  Cerrar
</button>
    </div>
  </div>
)}
    </>
  );
}
