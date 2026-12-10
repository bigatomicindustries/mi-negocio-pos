"use client";
import ActionIcon from "@/components/ActionIcon";
import PromotionSummary from "./PromotionSummary";
import type { SalesController } from "./useSalesController";

type Props = Pick<SalesController, "cart" | "setCart" | "cantidadesKg" | "setCantidadesKg" | "mostrarCarritoMovil" | "setMostrarCarritoMovil" | "setQuoteRetry" | "quote" | "quoteError" | "quoteReady" | "manualInvalid" | "appliedManualKind" | "aumentarCantidad" | "disminuirCantidad" | "eliminarProducto" | "vaciarCarrito" | "total" | "discount" | "totalProductos" | "abrirCobro" | "formatoDinero">;

export default function MobileSaleCart({ cart, setCart, cantidadesKg, setCantidadesKg, mostrarCarritoMovil, setMostrarCarritoMovil, setQuoteRetry, quote, quoteError, quoteReady, manualInvalid, appliedManualKind, aumentarCantidad, disminuirCantidad, eliminarProducto, vaciarCarrito, total, discount, totalProductos, abrirCobro, formatoDinero }: Props) {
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
            Ver carrito
          </p>
        </div>
      </div>

      <span className="text-lg font-bold">
        {formatoDinero(total)}
      </span>
    </button>
  </div>
)}

{/* CARRITO MÓVIL */}
{mostrarCarritoMovil && (
  <div
    className="fixed inset-0 z-50 flex items-end bg-black/50 lg:hidden"
    onClick={() => setMostrarCarritoMovil(false)}
  >
    <div
      className="max-h-[85dvh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      {/* HEADER */}
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white p-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Carrito
          </h2>

          <p className="text-sm text-slate-500">
            {totalProductos === 1
              ? "1 producto"
              : `${totalProductos} productos`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setMostrarCarritoMovil(false)}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-xl text-slate-600"
        >
          ×
        </button>
      </div>

      {/* PRODUCTOS */}
      <div className="divide-y divide-slate-100">
        {cart.map((item) => (
          <div key={item.id} className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold text-slate-900">
                  {item.name}
                </h3>

<p className="mt-1 text-sm text-slate-500">
  {formatoDinero(Number(item.sale_price))}{" "}
  {item.sale_unit === "kg" ? "por kg" : "por pieza"}
</p>
              </div>

              <button
                type="button"
                onClick={() => eliminarProducto(item.id)}
                className="text-sm font-medium text-red-500"
              >
                Eliminar
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between">
<div className="flex items-center rounded-lg border border-slate-200">
  <button
    type="button"
    onClick={() => disminuirCantidad(item.id)}
    className="px-3 py-2 text-lg hover:bg-slate-50"
  >
    −
  </button>

{item.sale_unit === "kg" ? (
  <input
    type="text"
    inputMode="decimal"
    value={cantidadesKg[item.id] ?? String(item.quantity)}
    onChange={(e) => {
      const texto = e.target.value.replace(",", ".");

      if (!/^\d*\.?\d{0,3}$/.test(texto)) {
        return;
      }

      setCantidadesKg((actual) => ({
        ...actual,
        [item.id]: texto,
      }));

      if (texto === "" || texto === ".") {
        return;
      }

      const valor = Number(texto);

      if (
        !Number.isFinite(valor) ||
        valor <= 0 ||
        valor > item.stock
      ) {
        return;
      }

      setCart((currentCart) =>
        currentCart.map((cartItem) =>
          cartItem.id === item.id
            ? {
                ...cartItem,
                quantity: valor,
              }
            : cartItem
        )
      );
    }}
    onBlur={() => {
      setCantidadesKg((actual) => {
        const nuevo = { ...actual };
        delete nuevo[item.id];
        return nuevo;
      });
    }}
    className="w-20 border-0 bg-transparent text-center font-medium outline-none"
  />
) : (

    <span className="min-w-10 text-center font-medium">
      {item.quantity}
    </span>
  )}

  <button
    type="button"
    onClick={() => aumentarCantidad(item.id)}
    disabled={item.quantity >= item.stock}
    className="px-3 py-2 text-lg hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300"
  >
    +
  </button>
</div>

              <p className="font-bold text-slate-900">
                {formatoDinero(Number(item.sale_price) * item.quantity)}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* TOTAL Y COBRO */}
      <div className="sticky bottom-0 border-t border-slate-200 bg-white p-5">
        <PromotionSummary manualInvalid={manualInvalid} quoteError={quoteError} onRetry={() => setQuoteRetry(n => n + 1)} cartCount={cart.length} quoteReady={quoteReady} discount={discount} quote={quote} appliedManualKind={appliedManualKind} formatoDinero={formatoDinero} />
        <div className="flex items-center justify-between">
          <span className="text-slate-500">
            Total
          </span>

          <span className="text-2xl font-bold text-slate-900">
            {formatoDinero(total)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setMostrarCarritoMovil(false);
            abrirCobro();
          }}
          disabled={!quoteReady}
          className="mt-4 w-full rounded-xl bg-green-600 px-5 py-4 text-lg font-semibold text-white disabled:opacity-50"
        >
          Cobrar {formatoDinero(total)}
        </button>

        <button
          type="button"
          onClick={() => {
  vaciarCarrito();
  setMostrarCarritoMovil(false);
}}
          className="mt-3 w-full py-2 text-sm font-medium text-red-600"
        >
          Vaciar carrito
        </button>
      </div>
    </div>
  </div>
)}
    </>
  );
}
