"use client";
import { Button } from "../components/ui";
import ActionIcon from "@/components/ActionIcon";
import PromotionSummary from "./PromotionSummary";
import CartQuantityInput from "./CartQuantityInput";
import {quantityError,canIncrement,weightHint,quotedItem} from "./sales-cart-rules";
import type { SalesController } from "./useSalesController";

type Props = Pick<SalesController, "cart" | "invalidQuantity" | "cambiarCantidadKg" | "setQuoteRetry" | "quote" | "quoteError" | "quoteReady" | "manualInvalid" | "appliedManualKind" | "aumentarCantidad" | "disminuirCantidad" | "eliminarProducto" | "vaciarCarrito" | "total" | "discount" | "totalProductos" | "abrirCobro" | "formatoDinero" | "parkDraft"> & { parkDisabled: boolean };

export default function DesktopSaleCart({ cart, invalidQuantity, cambiarCantidadKg, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, aumentarCantidad, disminuirCantidad, eliminarProducto, vaciarCarrito, parkDraft, parkDisabled, total, discount, totalProductos, abrirCobro, formatoDinero }: Props) {
  return (
          <aside className="hidden lg:block">
            <div className="rounded-2xl border border-slate-100 bg-white shadow-sm lg:sticky lg:top-20">

              {/* HEADER CARRITO */}

              <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-slate-100 p-6">

                <div>
                  <h2 className="text-xl font-bold">
                    Carrito
                  </h2>

                  <p className="mt-1 text-sm text-(--ui-muted)">
                    {totalProductos === 1
                      ? "1 producto"
                      : `${totalProductos} productos`}
                  </p>
                </div>

                {cart.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3">
                    <Button tone="secondary" aria-label="Poner venta en espera" title="Poner venta en espera" onClick={parkDraft} disabled={parkDisabled}
                      className="size-11 shrink-0 p-0! focus-visible:outline-2">
                      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
                    </Button>
                    <button type="button" onClick={vaciarCarrito} className="min-h-11 text-sm font-medium text-(--ui-error)">
                      Vaciar
                    </button>
                  </div>
                )}
              </div>

              {/* CARRITO VACÍO */}

              {cart.length === 0 ? (
                <div className="p-10 text-center">

                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-xl">
                    <ActionIcon name="shopping-cart" />
                  </div>

                  <p className="mt-4 font-medium">
                    Tu carrito está vacío
                  </p>

                  <p className="mt-1 text-sm text-(--ui-muted)">
                    Agrega productos para comenzar
                  </p>
                </div>
              ) : (
                <>

                  {/* ITEMS */}

                  <div className="divide-y divide-slate-100">

                    {cart.map(item=>({...item,pricing:quotedItem(item,quote)})).map((item) => (
                      <div
                        key={item.id}
                        className="p-5"
                      >
                        <div className="flex justify-between gap-4">

                          <div>
                            <h3 className="wrap-anywhere font-semibold">
                              {item.name}
                            </h3>

<p className="mt-1 text-sm text-(--ui-muted)">
  {formatoDinero(item.pricing.price)}{" "}
  {item.sale_unit === "kg" ? "por kg" : "por pieza"}
</p>
                          </div>

                          <button
                            onClick={() =>
                              eliminarProducto(item.id)
                            }
                            aria-label={`Eliminar ${item.name} del carrito`} className="min-h-11 text-sm font-semibold text-(--ui-error)"
                          >
                            Eliminar
                          </button>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">

                          {/* CONTADOR */}

<div className="flex items-center rounded-xl border border-slate-200">
  <button
    type="button"
    aria-label={`Disminuir cantidad de ${item.name}`}
    onClick={() => disminuirCantidad(item.id)}
    disabled={item.quantityDraft!==undefined && !!quantityError(item)}
    className="min-h-11 min-w-11 px-3 py-2 text-lg"
  >
    −
  </button>

<CartQuantityInput item={item} onChange={cambiarCantidadKg}/>

  <button
    type="button"
    aria-label={`Aumentar cantidad de ${item.name}`}
    onClick={() => aumentarCantidad(item.id)}
    disabled={!canIncrement(item)}
    className="min-h-11 min-w-11 px-3 py-2 text-lg disabled:text-slate-300"
  >
    +
  </button>
</div>

                          {/* SUBTOTAL */}

                          <p className="font-bold">
                            {quantityError(item)?"—":formatoDinero(item.pricing.subtotal)}
                          </p>
                        </div>

                        {item.pricing.changed&&<p role="status" className="mt-2 text-sm text-amber-800">Precio actualizado de {formatoDinero(item.sale_price)} a {formatoDinero(item.pricing.price)}.</p>}
            {weightHint(item)&&<p className="mt-2 text-sm text-amber-800">{weightHint(item)}</p>}
            {quantityError(item)&&<p role="alert" className="mt-2 text-sm font-medium text-red-700">{quantityError(item)}</p>}
                        {!quantityError(item)&&item.quantity >= item.stock && (
                          <p className="mt-2 text-xs text-amber-600">
                            Máximo disponible en inventario
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* TOTAL */}

                  <div className="border-t border-slate-100 p-6">

                    <div className="flex items-center justify-between">
                      <span className="text-(--ui-muted)">
                        Productos
                      </span>

                      <span>
                        {totalProductos}
                      </span>
                    </div>

                    {invalidQuantity?<p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">Corrige las cantidades inválidas para calcular el total y habilitar el cobro.</p>:<PromotionSummary manualInvalid={manualInvalid} quoteError={quoteError} onRetry={() => setQuoteRetry(n => n + 1)} cartCount={cart.length} quoteReady={quoteReady} discount={discount} quote={quote} appliedManualKind={appliedManualKind} formatoDinero={formatoDinero} />}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-lg font-bold">
                        Total
                      </span>

                      <span aria-live="polite" className="wrap-anywhere text-2xl font-bold text-(--ui-success)">
                        {invalidQuantity?"—":formatoDinero(total)}
                      </span>
                    </div>

                    {/* COBRAR */}

<Button
  onClick={abrirCobro}
  disabled={invalidQuantity || !quoteReady}
  className="mt-4 w-full min-h-14"
>
  Cobrar {invalidQuantity?"—":formatoDinero(total)}
</Button>

                  </div>
                </>
              )}
            </div>
          </aside>
  );
}
