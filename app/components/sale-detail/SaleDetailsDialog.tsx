"use client";
import ActionIcon from "@/components/ActionIcon";
import { ticketQuantity } from "@/lib/confirmedTicket";
import { nombreRol } from "@/lib/roles";
import OperationRecoveryPanel from "@/app/components/OperationRecoveryPanel";
import type { SaleDetailController } from "./useSaleDetailController";

type Props = Pick<SaleDetailController, "esAdmin" | "detailError" | "operation" | "refreshReturnDetails" | "venta" | "items" | "onCerrar" | "puedeAdministrar" | "negocio" | "detalleDevolucion" | "cargandoDevolucion" | "inicioClickExterior" | "abrirModalDevolucion" | "cerrarDetalleDesdeExterior" | "itemsVenta" | "costoVenta" | "utilidadVenta" | "formatoDinero" | "formatoFecha" | "reimprimirTicket">;

export default function SaleDetailsDialog({ esAdmin,detailError,operation, refreshReturnDetails, venta, items, onCerrar, puedeAdministrar, negocio, detalleDevolucion, cargandoDevolucion, inicioClickExterior, abrirModalDevolucion, cerrarDetalleDesdeExterior, itemsVenta, costoVenta, utilidadVenta, formatoDinero, formatoFecha, reimprimirTicket }: Props) {
  return (
    <div
    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
    onPointerDown={event => { inicioClickExterior.current = event.isPrimary && event.button === 0 && event.target === event.currentTarget ? "detalle" : null; }}
    onPointerCancel={() => { inicioClickExterior.current = null; }}
    onClick={event => {
      const exterior = inicioClickExterior.current === "detalle" && event.target === event.currentTarget;
      inicioClickExterior.current = null;
      if (exterior) cerrarDetalleDesdeExterior();
    }}
  >
    <div role="dialog" aria-modal="true" aria-labelledby="detalle-venta-titulo" className="w-full max-w-xl overflow-hidden rounded-3xl bg-white p-2 shadow-2xl">
      <div className="max-h-[calc(90vh-1rem)] overflow-y-auto overscroll-contain rounded-2xl [scrollbar-width:thin] [scrollbar-color:#94a3b8_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-thumb:hover]:bg-slate-500 p-4 sm:p-6">
        {/* ENCABEZADO */}

        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
              Detalle de venta
            </p>

            <h2 id="detalle-venta-titulo" className="mt-2 text-2xl font-bold text-slate-900">
              {venta.number}
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              {formatoFecha(venta.created_at)}
            </p>
          </div>

          <button
            onClick={onCerrar}
            className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-600 transition hover:bg-slate-200"
          >
            ✕
          </button>
        </div>

{/* INFORMACIÓN DE LA VENTA */}

<div className="mt-6 grid gap-3 sm:grid-cols-2">
  <div className="rounded-2xl bg-slate-50 p-4">
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
      Método de pago
    </p>

<p className="mt-2 font-semibold text-slate-900">
  {venta.payment_method === "cash"
    ? "Efectivo"
    : venta.payment_method === "card"
    ? "Tarjeta"
    : venta.payment_method === "payment_link" ? "Enlace de pago" : venta.payment_method==="mixed"?"Mixto":"Transferencia"}
</p>
  </div>

  <div className="rounded-2xl bg-slate-50 p-4">
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
      Atendió
    </p>

    {venta.user_name ? (
      <>
        <p className="mt-2 font-semibold text-slate-900">
          {venta.user_name}
        </p>

{venta.user_role && (
  <p className="mt-1 text-xs text-slate-500">
    {nombreRol(venta.user_role)}
  </p>
)}
      </>
    ) : (
      <p className="mt-2 text-slate-400">
        —
      </p>
    )}
  </div>
</div>

        {/* PRODUCTOS */}

        <div className="mt-8">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Productos
          </p>

          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200">
            {itemsVenta.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No se encontraron productos para esta venta.
              </div>
            ) : (
              itemsVenta.map((item, index) => {
                const subtotal = Number(item.subtotal);

                return (
                  <div
                    key={`${item.product_id ?? "producto"}-${index}`}
                    className="border-b border-slate-200 px-5 py-4 last:border-b-0"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {item.name}
                        </p>

                        <p className="mt-1 text-sm text-slate-500">
                          {ticketQuantity(item)} ×{" "}
                          {formatoDinero(
                            Number(item.unit_price)
                          )}
                        </p>
                      </div>

                      <p className="font-bold">
                        {formatoDinero(subtotal)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

{puedeAdministrar&&!esAdmin&&<p className="mt-5 text-sm text-slate-600">Solo el administrador puede consultar y registrar devoluciones.</p>}
{esAdmin && (
  <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-5">
    <div className="flex items-start justify-between gap-4">
      <div>
        <h3 className="font-bold text-slate-900">
          Devoluciones
        </h3>

        <p className="mt-1 text-sm text-slate-500">
          Estado de los productos de esta venta
        </p>
      </div>

      {cargandoDevolucion && (
        <span className="text-sm text-slate-400">
          Consultando...
        </span>
      )}
    </div>

    {detailError&&<p role="alert" className="mt-3 text-red-700">{detailError} <button type="button" className="underline" onClick={refreshReturnDetails}>Reintentar</button></p>}
    {!cargandoDevolucion && detalleDevolucion && (
      <>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-slate-500">
              Total de la venta
            </p>

            <p className="mt-1 font-bold text-slate-900">
              {formatoDinero(
                Number(detalleDevolucion.sale_total)
              )}
            </p>
          </div>

          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-slate-500">
              Total devuelto
            </p>

            <p className="mt-1 font-bold text-slate-900">
              {formatoDinero(
                Number(detalleDevolucion.total_refunded)
              )}
            </p>
          </div>

          <div className="rounded-xl bg-white p-4">
            <p className="text-xs text-slate-500">
              Disponible para devolución
            </p>

            <p className="mt-1 font-bold text-slate-900">
              {formatoDinero(
                Number(
                  detalleDevolucion.remaining_refundable_amount
                )
              )}
            </p>
          </div>
        </div>

        <div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {detalleDevolucion.items.map((item) => (
            <div
              key={item.sale_item_id}
              className="flex items-center justify-between gap-4 p-4"
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {item.product_name}
                </p>

                <p className="mt-1 text-sm text-slate-500">
                  Vendido:{" "}
                  {item.sold_quantity}{" "}
                  {item.sale_unit === "kg"
                    ? "kg"
                    : "pieza(s)"}
                </p>

                <p className="text-sm text-slate-500">
                  Devuelto:{" "}
                  {item.returned_quantity}{" "}
                  {item.sale_unit === "kg"
                    ? "kg"
                    : "pieza(s)"}
                </p>
              </div>

              <div className="text-right">
                <p
                  className={`font-semibold ${
                    item.available_quantity > 0
                      ? "text-emerald-600"
                      : "text-slate-400"
                  }`}
                >
                  {item.available_quantity}{" "}
                  {item.sale_unit === "kg"
                    ? "kg"
                    : "pieza(s)"}
                </p>

                <p className="text-xs text-slate-400">
                  {item.returnable
                    ? "Disponible"
                    : "Sin devolución disponible"}
                </p>
              </div>
            </div>
          ))}
        </div>

<div className="mt-4">
  <OperationRecoveryPanel operation={operation} onResult={refreshReturnDetails} onAcknowledged={refreshReturnDetails}/>
  {operation.ready && !operation.row && (detalleDevolucion.can_create_return ? (
    <button
      type="button"
      onClick={abrirModalDevolucion}
      className="w-full rounded-xl bg-amber-500 px-5 py-3 font-semibold text-white transition hover:bg-amber-600"
    >
      Registrar devolución
    </button>
  ) : (

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="font-semibold text-slate-600">
                Esta venta no tiene productos disponibles para devolución.
              </p>
            </div>
          ))}
        </div>
      </>
    )}
  </div>
)}

        {/* TOTALES */}

        <div className="mt-8 rounded-2xl bg-slate-50 p-5">
          <div className="space-y-3">
            {Number(venta.discount)>0&&<div className="flex justify-between font-semibold text-green-700"><span>Ahorro aplicado</span><span>{formatoDinero(Number(venta.discount))}</span></div>}
            <div className="flex justify-between">
              <span className="text-slate-500">
                Total
              </span>

              <strong>
                {formatoDinero(Number(venta.total))}
              </strong>
            </div>

{venta.payment_method === "mixed" ? <>{Object.entries(venta.payment_parts??{}).map(([m,a])=><div key={m} className="flex justify-between"><span>{m==="cash"?"Efectivo":m==="card"?"Tarjeta":"Transferencia"}</span><span>{formatoDinero(Number(a))}</span></div>)}</> : venta.payment_method === "cash" ? (
  <>
    <div className="flex justify-between">
      <span className="text-slate-500">
        Efectivo recibido
      </span>

      <strong>
        {formatoDinero(Number(venta.paid_amount))}
      </strong>
    </div>

    <div className="flex justify-between">
      <span className="text-slate-500">
        Cambio
      </span>

      <strong>
        {formatoDinero(Number(venta.change_due))}
      </strong>
    </div>
  </>
) : (
  <div className="flex justify-between">
    <span className="text-slate-500">
      {venta.payment_method === "transfer"
        ? "Pago por transferencia"
        : venta.payment_method === "payment_link" ? "Pago por enlace" : "Pago con tarjeta"}
    </span>

    <strong>
      {formatoDinero(Number(venta.total))}
    </strong>
  </div>
)}

{puedeAdministrar && (
  <>
    <div className="border-t border-slate-200 pt-3">
      <div className="flex justify-between">
        <span className="text-slate-500">
          Costo
        </span>

        <strong>
          {formatoDinero(costoVenta)}
        </strong>
      </div>
    </div>

    <div className="flex justify-between">
      <span className="font-bold">
        Utilidad bruta
      </span>

      <strong
        data-amount-sign={Math.sign(utilidadVenta)}
        className={
          utilidadVenta >= 0
            ? "text-green-600"
            : "text-red-600"
        }
      >
        {formatoDinero(utilidadVenta)}
      </strong>
    </div>
  </>
)}
        </div>
      </div>

       <div className="mt-8 grid gap-3 sm:grid-cols-2">

  <button
    type="button"
    onClick={reimprimirTicket}
    disabled={!negocio || itemsVenta.length === 0}
    className="disabled:opacity-50 rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50"
  >
    <ActionIcon name="printer" /> Reimprimir ticket
  </button>

  <button
    type="button"
    onClick={onCerrar}
    className="rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white transition hover:bg-slate-800"
  >
    Cerrar
  </button>

</div>

      </div>
    </div>
  </div>
  );
}
