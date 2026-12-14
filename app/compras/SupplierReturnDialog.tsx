"use client";

import { isPurchaseQuantity } from "@/lib/pendingWebPurchase";
import type { PurchasesController } from "./usePurchasesController";

type Props = Pick<PurchasesController, "productos" | "compraSeleccionada" | "sesionCaja" | "mostrarDevolucion" | "setMostrarDevolucion" | "itemsDevolucion" | "setItemsDevolucion" | "confirmandoDevolucion" | "setConfirmandoDevolucion" | "registrandoDevolucion" | "reembolsoACaja" | "setReembolsoACaja" | "notasDevolucion" | "setNotasDevolucion" | "pending" | "blocked" | "formatoDinero" | "registrarDevolucion" | "totalDevolucion" | "returnQuote">;

export default function SupplierReturnDialog({ productos, compraSeleccionada, sesionCaja, mostrarDevolucion, setMostrarDevolucion, itemsDevolucion, setItemsDevolucion, confirmandoDevolucion, setConfirmandoDevolucion, registrandoDevolucion, reembolsoACaja, setReembolsoACaja, notasDevolucion, setNotasDevolucion, pending, blocked, formatoDinero, registrarDevolucion, totalDevolucion, returnQuote }: Props) {
  return (
    <>
{mostrarDevolucion && !pending && compraSeleccionada && (
  <div
    className="fixed inset-0 z-[85] flex items-center justify-center bg-black/50 p-4"
    onClick={() => setMostrarDevolucion(false)}
  >
    <div
      className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-7 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      {/* ENCABEZADO */}

      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
            Devolución a proveedor
          </p>

          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            Devolver productos
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Compra {compraSeleccionada.number}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setMostrarDevolucion(false)}
          className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-600 transition hover:bg-slate-200"
        >
          ✕
        </button>
      </div>

      {/* PRODUCTOS */}

      <div className="mt-7 space-y-4">
        {itemsDevolucion.map((item) => (
          <div
            key={item.purchase_item_id}
            className="rounded-2xl border border-slate-200 p-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-semibold text-slate-900">
                  {item.name}
                </p>

                <p className="mt-1 text-sm text-slate-500">
                  Costo original:{" "}
                  {formatoDinero(item.unit_cost)}
                </p>
              </div>

              {item.quantity_available > 0 ? (
                <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                  Disponible
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
                  Todo devuelto
                </span>
              )}
            </div>

            {/* RESUMEN DE CANTIDADES */}

            <div className="mt-5 grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs text-slate-500">
                  Comprados
                </p>

                <p className="mt-1 font-bold text-slate-900">
                  {item.quantity_purchased}
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs text-slate-500">
                  Ya devueltos
                </p>

                <p className="mt-1 font-bold text-slate-900">
                  {item.quantity_returned}
                </p>
              </div>

              <div className="rounded-xl bg-green-50 p-3">
                <p className="text-xs text-green-500">
                  Disponibles
                </p>

                <p className="mt-1 font-bold text-green-700">
                  {item.quantity_available}
                </p>
              </div>
            </div>

            {/* CANTIDAD A DEVOLVER */}

            <div className="mt-5">
              <label className="text-sm font-medium text-slate-700">
                Cantidad a devolver ({item.sale_unit === "kg" ? "kg" : "unidades"})
              </label>

              <input
                type="number"
                min="0"
                max={item.quantity_available}
                step={item.sale_unit === "kg" ? 0.001 : 1}
                value={item.quantity_to_return}
                disabled={item.quantity_available === 0}
                onChange={(e) => {
                  const valor = Number(e.target.value);

                  const cantidad = valor;

                  setItemsDevolucion((actuales) =>
                    actuales.map((actual) =>
                      actual.purchase_item_id ===
                      item.purchase_item_id
                        ? {
                            ...actual,
                            quantity_to_return:
                              cantidad,
                          }
                        : actual
                    )
                  );
                }}
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-green-500 disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>

            {/* SUBTOTAL */}

            {item.quantity_to_return > 0 && (
              <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4">
                <span className="text-sm text-slate-500">
                  Subtotal devolución
                </span>

                <span className="font-semibold text-slate-900">
                  {formatoDinero(
                    returnQuote.quote?.lines.find(l=>l.id===item.purchase_item_id)?.subtotal??null
                  )}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>

    {/* TOTAL DEVOLUCIÓN */}

<div className="mt-6 flex items-center justify-between rounded-2xl bg-slate-900 p-5 text-white">
  <div>
    <p className="text-sm text-slate-300">
      Total devolución
    </p>

    <p className="mt-1 text-xs text-slate-400">
      Calculado con el costo original
    </p>
  </div>

  <p className="text-2xl font-bold">
    {formatoDinero(totalDevolucion)}
  </p>
</div>

{/* CONFIRMACIÓN */}

{confirmandoDevolucion && (
  <div className="mt-6 space-y-5">
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        Resumen de devolución
      </p>

      <div className="mt-4 space-y-3">
        {itemsDevolucion
          .filter(
            (item) => item.quantity_to_return > 0
          )
          .map((item) => (
            <div
              key={item.purchase_item_id}
              className="flex items-center justify-between gap-4"
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {item.name}
                </p>

                <p className="text-sm text-slate-500">
                  {item.quantity_to_return} ×{" "}
                  {formatoDinero(item.unit_cost)}
                </p>
              </div>

              <p className="font-bold text-slate-900">
                {formatoDinero(
                  returnQuote.quote?.lines.find(l=>l.id===item.purchase_item_id)?.subtotal??null
                )}
              </p>
            </div>
          ))}
      </div>
    </div>

    {/* NOTAS */}

    <div>
      <label className="text-sm font-medium text-slate-700">
        Notas
      </label>

      <textarea
        value={notasDevolucion}
        onChange={(e) =>
          setNotasDevolucion(e.target.value)
        }
        placeholder="Ej. Mercancía dañada, producto incorrecto..."
        rows={3}
        className="mt-2 w-full resize-none rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-green-500"
      />
    </div>

    {/* REEMBOLSO */}

    <div>
      <p className="text-sm font-medium text-slate-700">
        Reembolso
      </p>

      <div className="mt-3 space-y-3">
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 transition hover:bg-slate-50">
          <input
            type="radio"
            name="reembolsoDevolucion"
            checked={!reembolsoACaja}
            onChange={() =>
              setReembolsoACaja(false)
            }
            className="mt-1"
          />

          <div>
            <p className="font-semibold text-slate-900">
              No afectar caja
            </p>

            <p className="mt-1 text-sm text-slate-500">
              La devolución afectará inventario, pero no
              registrará entrada de efectivo.
            </p>
          </div>
        </label>

        <label
          className={`flex items-start gap-3 rounded-2xl border border-slate-200 p-4 transition ${
            sesionCaja
              ? "cursor-pointer hover:bg-slate-50"
              : "cursor-not-allowed bg-slate-50 opacity-60"
          }`}
        >
          <input
            type="radio"
            name="reembolsoDevolucion"
            checked={reembolsoACaja}
            disabled={!sesionCaja}
            onChange={() =>
              setReembolsoACaja(true)
            }
            className="mt-1"
          />

          <div>
            <p className="font-semibold text-slate-900">
              Ingresar reembolso a caja
            </p>

            {sesionCaja ? (
              <p className="mt-1 text-sm text-green-600">
                Caja abierta · se registrará una entrada de{" "}
                {formatoDinero(totalDevolucion)}
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-500">
                No hay una caja abierta.
              </p>
            )}
          </div>
        </label>
      </div>
    </div>
  </div>
)}

{returnQuote.loading && <p role="status">Cotizando devolución…</p>}
{returnQuote.error && <p role="alert">{returnQuote.error}</p>}
{/* BOTONES */}

{!confirmandoDevolucion ? (
  <div className="mt-6 grid grid-cols-2 gap-3">
    <button
      type="button"
      onClick={() => setMostrarDevolucion(false)}
      className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50"
    >
      Cancelar
    </button>

    <button
      type="button"
      disabled={!returnQuote.quote || !itemsDevolucion.some(i => i.quantity_to_return > 0) || itemsDevolucion.some(i => i.quantity_to_return !== 0 && (!isPurchaseQuantity(i.quantity_to_return, i.sale_unit) || i.quantity_to_return > i.quantity_available))}
      onClick={() =>
        setConfirmandoDevolucion(true)
      }
      className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40"
    >
      Continuar
    </button>
  </div>
) : (
  <div className="mt-6 grid grid-cols-2 gap-3">
    <button
      type="button"
      disabled={registrandoDevolucion || blocked}
      onClick={() =>
        setConfirmandoDevolucion(false)
      }
      className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
    >
      Volver
    </button>

    <button
      type="button"
      disabled={registrandoDevolucion || blocked || !returnQuote.quote}
      className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
      onClick={registrarDevolucion}
    >
      {registrandoDevolucion
        ? "Registrando..."
        : "Registrar devolución"}
    </button>
  </div>
)}

    </div>
  </div>
)}
    </>
  );
}
