"use client";

import {paymentMethods,paymentLabels} from "@/lib/mixedPayments";
import type { SaleDetailController } from "./useSaleDetailController";

type Props = Pick<SaleDetailController, "customAllowed" | "customRefund" | "refundInputs" | "limits" | "customParts" | "baseReturnQuote" | "chooseRefundMode" | "changeRefundPart" | "invalidReturns" | "returnInput" | "venta" | "items" | "detalleDevolucion" | "mostrarModalDevolucion" | "cantidadesDevolucion" | "errorDevolucion" | "inicioClickExterior" | "cerrarDevolucionDesdeExterior" | "cerrarModalDevolucion" | "abrirConfirmacionDevolucion" | "cambiarCantidadDevolucion" | "itemsSeleccionadosDevolucion" | "totalDevolucion" | "importesDevolucion" | "quote" | "quoteLoading" | "quoteError" | "retryQuote" | "formatoDinero">;

export default function SaleReturnDialog({ customAllowed,customRefund,refundInputs,limits,customParts,baseReturnQuote,chooseRefundMode,changeRefundPart,invalidReturns,returnInput,venta, items, detalleDevolucion, mostrarModalDevolucion, cantidadesDevolucion, errorDevolucion, inicioClickExterior, cerrarDevolucionDesdeExterior, cerrarModalDevolucion, abrirConfirmacionDevolucion, cambiarCantidadDevolucion, itemsSeleccionadosDevolucion, totalDevolucion, importesDevolucion, quote, quoteLoading, quoteError, retryQuote, formatoDinero }: Props) {
  return (
    <>
{mostrarModalDevolucion && detalleDevolucion && (
  <div
    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
    onPointerDown={event => { inicioClickExterior.current = event.isPrimary && event.button === 0 && event.target === event.currentTarget ? "devolucion" : null; }}
    onPointerCancel={() => { inicioClickExterior.current = null; }}
    onClick={event => {
      const exterior = inicioClickExterior.current === "devolucion" && event.target === event.currentTarget;
      inicioClickExterior.current = null;
      if (exterior) cerrarDevolucionDesdeExterior(Array.from(event.currentTarget.querySelectorAll("input")).some(input => input.validity.badInput));
    }}
  >
    <div role="dialog" aria-modal="true" aria-labelledby="registrar-devolucion-titulo" className="w-full max-w-2xl overflow-hidden rounded-3xl bg-white p-2 shadow-2xl">
      <div className="max-h-[calc(90vh-1rem)] overflow-y-auto overscroll-contain rounded-2xl [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500 p-4">
      {/* ENCABEZADO */}

      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-green-600">
            DEVOLUCIÓN
          </p>

          <h2 id="registrar-devolucion-titulo" className="mt-1 text-2xl font-bold text-slate-900">
            Registrar devolución
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Venta {venta.number}
          </p>
        </div>

        <button
          type="button"
          onClick={cerrarModalDevolucion}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-xl text-slate-500 transition hover:bg-slate-200"
        >
          ×
        </button>
      </div>

      {/* PRODUCTOS */}

      <div className="mt-6 space-y-4">
        {detalleDevolucion.items
          .filter((item) => item.returnable)
          .map((item) => {
            const cantidad =
              cantidadesDevolucion[item.sale_item_id] ?? 0;

            const subtotal =
              importesDevolucion[item.sale_item_id] ?? 0;

            return (
              <div
                key={item.sale_item_id}
                className="rounded-2xl border border-slate-200 p-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="font-bold text-slate-900">
                      {item.product_name}
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                      Precio:{" "}
                      {formatoDinero(
                        Number(item.unit_price)
                      )}
                    </p>

                    <p className="text-sm text-slate-500">
                      Disponible:{" "}
                      {item.available_quantity}{" "}
                      {item.sale_unit === "kg"
                        ? "kg"
                        : "pieza(s)"}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-xs text-slate-400">
                      Máximo
                    </p>

                    <p className="font-semibold text-slate-700">
                      {item.available_quantity}
                    </p>
                  </div>
                </div>

                {/* CANTIDAD */}

                <div className="mt-4">
                  <label className="text-sm font-medium text-slate-700">
                    Cantidad a devolver
                  </label>

                  <div className="mt-2 flex items-center gap-3">
                    <input
                      type="text"
                      inputMode={item.sale_unit==="kg"?"decimal":"numeric"}
                      aria-label={"Cantidad a devolver de "+item.product_name}
                      aria-invalid={!!invalidReturns[item.sale_item_id]}
                      value={returnInput[item.sale_item_id]??""}
                      onChange={(e) =>
                        cambiarCantidadDevolucion(
                          item,
                          e.target.value
                        )
                      }
                      placeholder="0"
                      className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg font-semibold outline-none transition focus:border-green-500 focus:ring-2 focus:ring-green-100"
                    />

                    <span className="whitespace-nowrap text-sm text-slate-500">
                      {item.sale_unit === "kg"
                        ? "kg"
                        : "pieza(s)"}
                    </span>
                  </div>
                </div>

                {invalidReturns[item.sale_item_id]&&<p role="alert" className="mt-2 text-sm text-red-700">
                  Ingresa {item.sale_unit==="kg"?"un peso con hasta tres decimales":"una cantidad entera"} entre 0 y {item.available_quantity} {item.sale_unit==="kg"?"kg":"piezas"}.
                </p>}
                {/* SUBTOTAL */}

                {cantidad > 0 && (
                  <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4">
                    <span className="text-sm text-slate-500">
                      Subtotal devolución
                    </span>

                    <span className="font-bold text-slate-900">
                      {quote ? formatoDinero(subtotal) : "—"}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {/* TOTAL */}

      <div className="mt-6 flex items-center justify-between rounded-2xl bg-slate-900 p-5 text-white">
        <div>
          <p className="text-sm text-slate-300">
            Total a devolver
          </p>

          <p className="mt-1 text-xs text-slate-400">
            Importe cotizado por el servidor según el saldo pendiente de cada partida.
          </p>
        </div>

        <p className="text-2xl font-bold">
          {quote ? formatoDinero(totalDevolucion) : "—"}
        </p>
      </div>

      {quoteLoading && <p role="status" className="mt-3 text-sm text-slate-600">Consultando cotización de devolución...</p>}
      {quoteError && <div role="alert" className="mt-3 text-sm text-red-700">{quoteError} <button type="button" onClick={retryQuote} className="underline">Reintentar cotización</button></div>}

      {customAllowed&&baseReturnQuote&&baseReturnQuote.total>0&&<fieldset className="mt-5 space-y-3 rounded-2xl border border-slate-200 p-4">
        <legend className="px-1 font-semibold text-slate-900">Distribución del reembolso</legend>
        <label className="flex items-center gap-2"><input type="radio" name="refund-allocation" checked={!customRefund} onChange={()=>chooseRefundMode(false)}/>Automática (efectivo, tarjeta, transferencia)</label>
        <label className="flex items-center gap-2"><input type="radio" name="refund-allocation" checked={customRefund} onChange={()=>chooseRefundMode(true)}/>Personalizada</label>
        {customRefund?<div className="space-y-2">
          <p className="text-sm text-slate-600">Total a distribuir: {formatoDinero(baseReturnQuote.total)}. Solo métodos del pago original, descontando devoluciones anteriores.</p>
          {paymentMethods.map(m=>limits[m]>0&&<label key={m} className="grid gap-1 text-sm font-medium">
            Reembolso en {paymentLabels[m].toLowerCase()}
            <input type="text" inputMode="decimal" value={refundInputs[m]} onChange={e=>changeRefundPart(m,e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2"/>
            <span className="text-xs text-slate-500">Máximo disponible: {formatoDinero(limits[m])}</span>
          </label>)}
          {!customParts&&<p role="alert" className="text-sm text-red-700">Distribuye exactamente el total sin superar los saldos disponibles; usa hasta dos decimales.</p>}
          <p className="text-sm text-slate-500">Tarjeta y transferencia requieren gestionar el reembolso externo manualmente. Solo el efectivo genera una salida de caja.</p>
        </div>:<div className="text-sm text-slate-600">{paymentMethods.map(m=>Number(baseReturnQuote.refund_parts?.[m]??0)>0&&<p key={m}>{paymentLabels[m]}: {formatoDinero(Number(baseReturnQuote.refund_parts?.[m]))}</p>)}</div>}
      </fieldset>}

      {/* AVISO */}

      {itemsSeleccionadosDevolucion.length === 0 && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-medium text-amber-800">
            Selecciona al menos un producto y una cantidad
            para continuar.
          </p>
        </div>
      )}

{errorDevolucion && (
  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
    <p className="text-sm font-medium text-red-700">
      {errorDevolucion}
    </p>
  </div>
)}

      {/* BOTONES */}

      <div className="mt-6 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={cerrarModalDevolucion}
          className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          Cancelar
        </button>

<button
  type="button"
  onClick={abrirConfirmacionDevolucion}
  disabled={!quote || itemsSeleccionadosDevolucion.length === 0}
  className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40"
>
  Continuar
</button>
      </div>
      </div>
    </div>
  </div>
)}
    </>
  );
}
