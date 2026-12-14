"use client";
import ActionIcon from "@/components/ActionIcon";
import PromotionSummary from "./PromotionSummary";
import CartQuantityInput from "./CartQuantityInput";
import {quantityError} from "./sales-cart-rules";
import type { SalesController } from "./useSalesController";

type Props = Pick<SalesController, "cart" | "invalidQuantity" | "cambiarCantidadKg" | "setQuoteRetry" | "quote" | "quoteError" | "quoteReady" | "manualInvalid" | "appliedManualKind" | "aumentarCantidad" | "disminuirCantidad" | "eliminarProducto" | "vaciarCarrito" | "total" | "discount" | "totalProductos" | "abrirCobro" | "formatoDinero">;

export default function DesktopSaleCart({ cart, invalidQuantity, cambiarCantidadKg, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, aumentarCantidad, disminuirCantidad, eliminarProducto, vaciarCarrito, total, discount, totalProductos, abrirCobro, formatoDinero }: Props) {
  return (
          <aside className="hidden lg:block">
            <div className="rounded-2xl border border-slate-100 bg-white shadow-sm lg:sticky lg:top-8">

              {/* HEADER CARRITO */}

              <div className="flex items-center justify-between border-b border-slate-100 p-6">

                <div>
                  <h2 className="text-xl font-bold">
                    Carrito
                  </h2>

                  <p className="mt-1 text-sm text-slate-500">
                    {totalProductos === 1
                      ? "1 producto"
                      : `${totalProductos} productos`}
                  </p>
                </div>

                {cart.length > 0 && (
                  <button
                    onClick={vaciarCarrito}
                    className="text-sm font-medium text-red-600 hover:text-red-700"
                  >
                    Vaciar
                  </button>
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

                  <p className="mt-1 text-sm text-slate-500">
                    Agrega productos para comenzar
                  </p>
                </div>
              ) : (
                <>

                  {/* ITEMS */}

                  <div className="divide-y divide-slate-100">

                    {cart.map((item) => (
                      <div
                        key={item.id}
                        className="p-5"
                      >
                        <div className="flex justify-between gap-4">

                          <div>
                            <h3 className="font-semibold">
                              {item.name}
                            </h3>

<p className="mt-1 text-sm text-slate-500">
  {formatoDinero(Number(item.sale_price))}{" "}
  {item.sale_unit === "kg" ? "por kg" : "por pieza"}
</p>
                          </div>

                          <button
                            onClick={() =>
                              eliminarProducto(item.id)
                            }
                            className="h-fit text-sm text-red-500 hover:text-red-700"
                          >
                            Eliminar
                          </button>
                        </div>

                        <div className="mt-4 flex items-center justify-between">

                          {/* CONTADOR */}

<div className="flex items-center rounded-xl border border-slate-200">
  <button
    type="button"
    onClick={() => disminuirCantidad(item.id)}
    disabled={item.quantityDraft!==undefined && !!quantityError(item)}
    className="px-4 py-2 text-lg"
  >
    −
  </button>

<CartQuantityInput item={item} onChange={cambiarCantidadKg}/>

  <button
    type="button"
    onClick={() => aumentarCantidad(item.id)}
    disabled={item.quantity >= item.stock || (item.quantityDraft!==undefined && !!quantityError(item))}
    className="px-4 py-2 text-lg disabled:text-slate-300"
  >
    +
  </button>
</div>

                          {/* SUBTOTAL */}

                          <p className="font-bold">
                            {quantityError(item)?"—":formatoDinero(Number(item.sale_price)*item.quantity)}
                          </p>
                        </div>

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
                      <span className="text-slate-500">
                        Productos
                      </span>

                      <span>
                        {totalProductos}
                      </span>
                    </div>

                    {invalidQuantity?<p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">Corrige las cantidades inválidas para calcular el total y habilitar el cobro.</p>:<PromotionSummary manualInvalid={manualInvalid} quoteError={quoteError} onRetry={() => setQuoteRetry(n => n + 1)} cartCount={cart.length} quoteReady={quoteReady} discount={discount} quote={quote} appliedManualKind={appliedManualKind} formatoDinero={formatoDinero} />}
                    <div className="mt-4 flex items-center justify-between">
                      <span className="text-lg font-bold">
                        Total
                      </span>

                      <span className="text-2xl font-bold">
                        {invalidQuantity?"—":formatoDinero(total)}
                      </span>
                    </div>

                    {/* COBRAR */}

<button
  onClick={abrirCobro}
  disabled={invalidQuantity || !quoteReady}
  className="mt-6 w-full rounded-xl bg-green-600 px-5 py-4 text-lg font-semibold text-white disabled:opacity-50"
>
  Cobrar {invalidQuantity?"—":formatoDinero(total)}
</button>

<p className="mt-3 text-center text-xs text-slate-400">
  La venta se registrará y actualizará el inventario
</p>
                  </div>
                </>
              )}
            </div>
          </aside>
  );
}
