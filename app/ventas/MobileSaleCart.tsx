"use client";
import { Modal } from "../components/ui/Modal";
import { useEffect } from "react";
import { Button } from "../components/ui";
import ActionIcon from "@/components/ActionIcon";
import PromotionSummary from "./PromotionSummary";
import CartQuantityInput from "./CartQuantityInput";
import {quantityError,canIncrement,weightHint,quotedItem} from "./sales-cart-rules";
import type { SalesController } from "./useSalesController";

type Props = Pick<SalesController, "cart" | "invalidQuantity" | "cambiarCantidadKg" | "mostrarCarritoMovil" | "setMostrarCarritoMovil" | "setQuoteRetry" | "quote" | "quoteError" | "quoteReady" | "manualInvalid" | "appliedManualKind" | "aumentarCantidad" | "disminuirCantidad" | "eliminarProducto" | "vaciarCarrito" | "total" | "discount" | "totalProductos" | "abrirCobro" | "formatoDinero" | "parkDraft"> & { parkDisabled: boolean };

export default function MobileSaleCart({ cart, invalidQuantity, cambiarCantidadKg, mostrarCarritoMovil, setMostrarCarritoMovil, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, aumentarCantidad, disminuirCantidad, eliminarProducto, vaciarCarrito, parkDraft, parkDisabled, total, discount, totalProductos, abrirCobro, formatoDinero }: Props) {
  useEffect(() => {
    if (!mostrarCarritoMovil) return;
    const wide = matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (wide.matches) setMostrarCarritoMovil(false); };
    wide.addEventListener("change", closeOnDesktop);
    return () => wide.removeEventListener("change", closeOnDesktop);
  }, [mostrarCarritoMovil, setMostrarCarritoMovil]);
  return (
    <>
    {/* BARRA CARRITO MÓVIL */}
{cart.length > 0 && (
  <div className="pos-mobile-cart fixed bottom-4 left-4 right-4 z-40 lg:hidden">
    <button
      type="button"
      onClick={() => setMostrarCarritoMovil(true)}
      className="flex w-full items-center justify-between rounded-2xl bg-slate-900 px-5 py-4 text-white shadow-2xl"
    >
      <div className="flex items-center gap-3">
        <span className="text-xl"><ActionIcon name="shopping-cart" /></span>

        <div className="text-left">
          <p className="font-semibold">
            {totalProductos === 1
              ? "1 producto"
              : `${totalProductos} productos`}
          </p>

          <p className="text-xs text-slate-300">
            {invalidQuantity?"Corrige las cantidades":"Ver carrito"}
          </p>
        </div>
      </div>

      <span className="text-lg font-bold">
        {invalidQuantity?"—":formatoDinero(total)}
      </span>
    </button>
  </div>
)}

{/* CARRITO MÓVIL */}
{mostrarCarritoMovil && (
  <Modal title="Carrito" onDismiss={() => setMostrarCarritoMovil(false)}>
    <div className="flex items-center justify-between">
      <span aria-live="polite">{totalProductos === 1 ? "1 producto" : `${totalProductos} productos`}</span>
      <Button tone="secondary" onClick={() => setMostrarCarritoMovil(false)}>Seguir agregando</Button>
    </div>
      {/* PRODUCTOS */}
      <div className="divide-y divide-slate-100">
        {cart.map(item=>({...item,pricing:quotedItem(item,quote)})).map((item) => (
          <div key={item.id} className="py-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="wrap-anywhere font-semibold text-slate-900">
                  {item.name}
                </h3>

<p className="mt-1 text-sm text-(--ui-muted)">
  {formatoDinero(item.pricing.price)}{" "}
  {item.sale_unit === "kg" ? "por kg" : "por pieza"}
</p>
              </div>

              <button
                type="button"
                onClick={() => eliminarProducto(item.id)}
                aria-label={`Eliminar ${item.name} del carrito`} className="min-h-11 text-sm font-semibold text-(--ui-error)"
              >
                Eliminar
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
<div className="flex items-center rounded-lg border border-slate-200">
  <button
    type="button"
    aria-label={`Disminuir cantidad de ${item.name}`}
    onClick={() => disminuirCantidad(item.id)}
    disabled={item.quantityDraft!==undefined && !!quantityError(item)}
    className="min-h-11 min-w-11 px-3 py-2 text-lg hover:bg-slate-50"
  >
    −
  </button>

<CartQuantityInput item={item} onChange={cambiarCantidadKg}/>

  <button
    type="button"
    aria-label={`Aumentar cantidad de ${item.name}`}
    onClick={() => aumentarCantidad(item.id)}
    disabled={!canIncrement(item)}
    className="min-h-11 min-w-11 px-3 py-2 text-lg hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300"
  >
    +
  </button>
</div>

              <p className="font-bold text-slate-900">
                {quantityError(item)?"—":formatoDinero(item.pricing.subtotal)}
              </p>
            </div>
            {item.pricing.changed&&<p role="status" className="mt-2 text-sm text-amber-800">Precio actualizado de {formatoDinero(item.sale_price)} a {formatoDinero(item.pricing.price)}.</p>}
            {weightHint(item)&&<p className="mt-2 text-sm text-amber-800">{weightHint(item)}</p>}
            {quantityError(item)&&<p role="alert" className="mt-2 text-sm font-medium text-red-700">{quantityError(item)}</p>}
          </div>
        ))}
      </div>

      {/* TOTAL Y COBRO */}
      <div className="sticky bottom-0 border-t border-slate-200 bg-white py-3">
        {invalidQuantity?<p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">Corrige las cantidades inválidas para calcular el total y habilitar el cobro.</p>:<PromotionSummary manualInvalid={manualInvalid} quoteError={quoteError} onRetry={() => setQuoteRetry(n => n + 1)} cartCount={cart.length} quoteReady={quoteReady} discount={discount} quote={quote} appliedManualKind={appliedManualKind} formatoDinero={formatoDinero} />}
        <div className="flex items-center justify-between">
          <span className="text-(--ui-muted)">
            Total
          </span>

          <span aria-live="polite" className="wrap-anywhere text-2xl font-bold text-(--ui-success)">
            {invalidQuantity?"—":formatoDinero(total)}
          </span>
        </div>

        <Button
          type="button"
          onClick={() => {
            setMostrarCarritoMovil(false);
            abrirCobro();
          }}
          disabled={invalidQuantity || !quoteReady}
          className="mt-4 w-full min-h-14"
        >
          Cobrar {invalidQuantity?"—":formatoDinero(total)}
        </Button>

        {cart.length > 0 && <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
          <Button tone="secondary" aria-label="Poner venta en espera" title="Poner venta en espera" onClick={parkDraft} disabled={parkDisabled}
            className="size-11 shrink-0 p-0! focus-visible:outline-2">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
          </Button>
          <button type="button" onClick={() => { vaciarCarrito(); setMostrarCarritoMovil(false); }}
            className="min-h-11 flex-1 text-sm font-medium text-red-600">
            Vaciar carrito
          </button>
        </div>}
      </div>
  </Modal>
)}
    </>
  );
}
