"use client";

import {paymentLabels,type PaymentMethod} from "@/lib/mixedPayments";
import type { SaleDetailController } from "./useSaleDetailController";

type Props = Pick<SaleDetailController, "venta" | "items" | "detalleDevolucion" | "cantidadesDevolucion" | "mostrarConfirmacionDevolucion" | "motivoDevolucion" | "setMotivoDevolucion" | "procesandoDevolucion" | "setErrorDevolucion" | "requestIdDevolucionRef" | "inicioClickExterior" | "cerrarConfirmacionDesdeExterior" | "cerrarConfirmacionDevolucion" | "procesarDevolucion" | "itemsSeleccionadosDevolucion" | "totalDevolucion" | "importesDevolucion" | "quote" | "formatoDinero">;

export default function ConfirmSaleReturnDialog({ venta, items, detalleDevolucion, cantidadesDevolucion, mostrarConfirmacionDevolucion, motivoDevolucion, setMotivoDevolucion, procesandoDevolucion, setErrorDevolucion, requestIdDevolucionRef, inicioClickExterior, cerrarConfirmacionDesdeExterior, cerrarConfirmacionDevolucion, procesarDevolucion, itemsSeleccionadosDevolucion, totalDevolucion, importesDevolucion, quote, formatoDinero }: Props) {
  return (
    <>
{mostrarConfirmacionDevolucion && detalleDevolucion && (
  <div
    className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4"
    onPointerDown={event => { inicioClickExterior.current = event.isPrimary && event.button === 0 && event.target === event.currentTarget ? "confirmacion" : null; }}
    onPointerCancel={() => { inicioClickExterior.current = null; }}
    onClick={event => {
      const exterior = inicioClickExterior.current === "confirmacion" && event.target === event.currentTarget;
      inicioClickExterior.current = null;
      if (exterior) cerrarConfirmacionDesdeExterior();
    }}
  >
    <div role="dialog" aria-modal="true" aria-labelledby="confirmar-devolucion-titulo" className="w-full max-w-lg overflow-hidden rounded-3xl bg-white p-2 shadow-2xl">
      <div className="max-h-[calc(90vh-1rem)] overflow-y-auto overscroll-contain rounded-2xl [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500 p-4">
      {/* ENCABEZADO */}

      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-amber-600">
            CONFIRMAR DEVOLUCIÓN
          </p>

          <h2 id="confirmar-devolucion-titulo" className="mt-1 text-2xl font-bold text-slate-900">
            Revisa antes de continuar
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Venta {venta.number}
          </p>
        </div>

<button
  type="button"
  onClick={cerrarConfirmacionDevolucion}
  disabled={procesandoDevolucion}
  className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-xl text-slate-500 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
>
  ×
</button>
      </div>

      {/* PRODUCTOS */}

      <div className="mt-6 divide-y divide-slate-200 rounded-2xl border border-slate-200">
        {itemsSeleccionadosDevolucion.map((item) => {
          const cantidad =
            cantidadesDevolucion[item.sale_item_id] ?? 0;

          const subtotal =
            importesDevolucion[item.sale_item_id] ?? 0;

          return (
            <div
              key={item.sale_item_id}
              className="flex items-center justify-between gap-4 p-4"
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {item.product_name}
                </p>

                <p className="mt-1 text-sm text-slate-500">
                  {cantidad}{" "}
                  {item.sale_unit === "kg"
                    ? "kg"
                    : "pieza(s)"}{" "}
                  · Precio original: {formatoDinero(Number(item.unit_price))}
                </p>
              </div>

              <p className="font-bold text-slate-900">
                {quote ? formatoDinero(subtotal) : "—"}
              </p>
            </div>
          );
        })}
      </div>

      {/* MÉTODO DE REEMBOLSO */}

      <div className="mt-5 rounded-2xl bg-slate-50 p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Método de reembolso
        </p>

        <p className="mt-1 font-bold text-slate-900">
          {detalleDevolucion.payment_method === "cash"
            ? "Efectivo"
            : detalleDevolucion.payment_method === "card"
            ? "Tarjeta"
            : detalleDevolucion.payment_method === "payment_link" ? "Enlace de pago" : detalleDevolucion.payment_method==="mixed"?"Mixto":"Transferencia"}
        </p>

{detalleDevolucion.payment_method === "cash" && totalDevolucion > 0 && (
  <p className="mt-2 text-sm text-slate-500">
    El reembolso se descontará de la caja abierta actual de
    la sucursal donde se realizó la venta. Si no hay una caja
    abierta o no existe efectivo suficiente, la devolución
    será rechazada.
  </p>
)}

        {detalleDevolucion.payment_method==="mixed"&&<div className="mt-2 text-sm"><p>{quote?.allocation_mode==="custom"?"Distribución personalizada autorizada.":"Distribución automática: efectivo, tarjeta y transferencia."} El servidor vuelve a verificar los saldos. Los reembolsos externos son manuales; no se envían automáticamente al proveedor.</p>{Object.entries(quote?.refund_parts??{}).map(([m,a])=><p key={m}>{paymentLabels[m as PaymentMethod]}: {formatoDinero(Number(a))}</p>)}</div>}
        {detalleDevolucion.payment_method !== "cash" && detalleDevolucion.payment_method!=="mixed" && (
          <p className="mt-2 text-sm text-slate-500">
            {detalleDevolucion.payment_method === "payment_link"
              ? "Confirma solo mercancía efectivamente recibida. El POS verificará el importe ya reembolsado en Mercado Pago; no enviará otro reembolso."
              : "Se registrará la devolución y el regreso del producto al inventario. El reembolso externo no se procesa automáticamente."}
          </p>
        )}
      </div>

      {quote && totalDevolucion === 0 && <p className="mt-3 text-sm text-slate-600">No queda importe monetario para esta cantidad. Solo se devolverá inventario; no se moverá dinero.</p>}
      <p className="mt-3 text-sm text-slate-500">El importe y desglose fueron cotizados por el servidor. Si los saldos cambian, la operación será rechazada y deberás autorizar una nueva cotización.</p>

      {/* MOTIVO */}

      <div className="mt-5">
        <label className="text-sm font-semibold text-slate-700">
          Motivo de la devolución
        </label>

        <textarea
          value={motivoDevolucion}
onChange={(e) => {
  requestIdDevolucionRef.current = null;
  setErrorDevolucion(null);
  setMotivoDevolucion(e.target.value);
}}
          rows={3}
          maxLength={500}
          placeholder="Opcional. Ej. Producto equivocado, cambio del cliente..."
          className="mt-2 w-full resize-none rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-green-500 focus:ring-2 focus:ring-green-100"
        />

        <p className="mt-1 text-right text-xs text-slate-400">
          {motivoDevolucion.length}/500
        </p>
      </div>

      {/* TOTAL */}

      <div className="mt-5 flex items-center justify-between rounded-2xl bg-slate-900 p-5 text-white">
        <span className="font-medium">
          Total a devolver
        </span>

        <span className="text-2xl font-bold">
          {quote ? formatoDinero(totalDevolucion) : "—"}
        </span>
      </div>

      {/* ADVERTENCIA */}

      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="text-sm text-amber-800">
          Al confirmar, las cantidades seleccionadas volverán
          al inventario de la sucursal original de la venta.
        </p>
      </div>

      {/* BOTONES */}

      <div className="mt-6 grid grid-cols-2 gap-3">
<button
  type="button"
  onClick={cerrarConfirmacionDevolucion}
  disabled={procesandoDevolucion}
  className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
>
  Regresar
</button>

<button
  type="button"
  onClick={() => void procesarDevolucion()}
  disabled={
    procesandoDevolucion || !quote ||
    itemsSeleccionadosDevolucion.length === 0
  }
  className="rounded-xl bg-red-600 px-5 py-3 font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
>
  {procesandoDevolucion
    ? "Procesando..."
    : "Confirmar devolución"}
</button>
      </div>
      </div>
    </div>
  </div>
)}
    </>
  );
}
