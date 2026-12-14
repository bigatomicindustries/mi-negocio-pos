"use client";
import { imprimirTicket } from "@/lib/imprimirTicket";
import { ticketQuantity } from "@/lib/confirmedTicket";
import type { ConfirmedTicketItem } from "@/lib/confirmedTicket";
import type { SalesController } from "./useSalesController";

type Props = Pick<SalesController, "negocio" | "procesandoCobro" | "ventaCompletada" | "whatsappTransferencia" | "subtotal" | "total" | "discount" | "cerrarVentaCompletada" | "enviarTicketWhatsApp" | "formatoDinero">;

export default function CompletedSaleDialog({ negocio, procesandoCobro, ventaCompletada, whatsappTransferencia, subtotal, total, discount, cerrarVentaCompletada, enviarTicketWhatsApp, formatoDinero }: Props) {
  return (
    <>
{ventaCompletada && (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    onClick={event => { if (event.target === event.currentTarget) cerrarVentaCompletada(); }}>
    <div role="dialog" aria-modal="true" aria-label="Venta completada"
      className="flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white p-2 shadow-2xl">
      <div className="min-h-0 overflow-y-auto overscroll-contain rounded-2xl p-4">

      {/* ÉXITO */}
      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100 text-2xl text-green-600">
          ✓
        </div>

        <h2 className="mt-4 text-2xl font-bold text-slate-900">
          Venta completada
        </h2>

        <p className="mt-1 text-sm text-slate-500">
          {ventaCompletada.number}
        </p>
      </div>

      {/* PRODUCTOS */}
      <div className="mt-6 border-y border-slate-200 py-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Productos
        </p>

        <div className="space-y-3">
          {ventaCompletada.items.map((item: ConfirmedTicketItem) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-4"
            >
              <div>
                <p className="font-medium text-slate-900">
                  {item.name}
                </p>

<p className="text-sm text-slate-500">
  {ticketQuantity(item)}
  {" × "}
  {formatoDinero(item.unit_price)}
  {item.sale_unit === "kg" ? "/kg" : item.sale_unit === "piece" ? "/pieza" : ""}
</p>
              </div>

              <p className="font-semibold text-slate-900">
                {formatoDinero(item.subtotal)}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* TOTALES */}
      <div className="mt-5 space-y-3">
        {Number(ventaCompletada.discount)>0&&<div className="flex justify-between font-semibold text-green-700"><span>Ahorro aplicado</span><span>{formatoDinero(ventaCompletada.discount)}</span></div>}
        <div className="flex justify-between text-slate-600">
          <span>Total</span>
          <span className="font-semibold text-slate-900">
            {formatoDinero(ventaCompletada.total)}
          </span>
        </div>

{ventaCompletada.payment_method === "mixed" ? <>{Object.entries(ventaCompletada.payment_parts??{}).map(([m,a])=><div key={m} className="flex justify-between"><span>{m==="cash"?"Efectivo":m==="card"?"Tarjeta":"Transferencia"}</span><span>{formatoDinero(Number(a))}</span></div>)}</> : ventaCompletada.payment_method === "cash" ? (
  <>
    <div className="flex items-center justify-between">
      <span className="text-slate-600">
        Efectivo
      </span>

      <span className="text-slate-600">
        ${ventaCompletada.paid_amount.toFixed(2)}
      </span>
    </div>

    <div className="flex items-center justify-between border-t border-slate-200 pt-4">
      <span className="font-semibold text-slate-900">
        Cambio
      </span>

      <span className="font-bold text-green-600">
        ${ventaCompletada.change_due.toFixed(2)}
      </span>
    </div>
  </>
) : (
  <>
    <div className="flex items-center justify-between">
      <span className="text-slate-600">
        Método
      </span>

      <span className="font-medium text-slate-900">
        {ventaCompletada.payment_method === "card"
          ? "Tarjeta"
          : "Transferencia"}
      </span>
    </div>

    <div className="flex items-center justify-between border-t border-slate-200 pt-4">
      <span className="font-semibold text-slate-900">
        Pagado
      </span>

      <span className="font-bold text-slate-900">
        ${ventaCompletada.paid_amount.toFixed(2)}
      </span>
    </div>
  </>
)}

      </div>

      {/* BOTONES */}
      <div className="mt-6 space-y-3">
        <button
          onClick={cerrarVentaCompletada}
          disabled={procesandoCobro}
          className="w-full rounded-xl bg-green-600 px-5 py-4 text-lg font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Nueva venta
        </button>

{whatsappTransferencia.length === 10 && (
  <button
    type="button"
    onClick={enviarTicketWhatsApp}
    className="w-full rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700"
  >
    Enviar ticket por WhatsApp
  </button>
)}

        <button
          disabled={!negocio}
          onClick={() => negocio && imprimirTicket(negocio.name, ventaCompletada, ventaCompletada.items)}
          className="w-full rounded-xl bg-slate-100 px-5 py-3 font-medium text-slate-700 transition hover:bg-slate-200"
        >
          Imprimir ticket
        </button>
      </div>

      </div>
    </div>
  </div>
)}
    </>
  );
}
