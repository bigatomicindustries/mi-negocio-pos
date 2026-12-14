"use client";

import {isPurchaseQuantity} from "@/lib/pendingWebPurchase";
import type { PurchasesController } from "./usePurchasesController";

type Props = Pick<PurchasesController, "productos" | "mostrarNuevaCompra" | "setMostrarNuevaCompra" | "busqueda" | "setBusqueda" | "itemsCompra" | "productosFiltrados" | "agregarProducto" | "cambiarCantidad" | "cambiarCosto" | "eliminarProducto" | "totalCompra" | "purchaseQuote" | "notas" | "setNotas" | "guardando" | "proveedores" | "proveedorId" | "setProveedorId" | "setMostrarNuevoProveedor" | "setNombreProveedor" | "setTelefonoProveedor" | "setEmailProveedor" | "sesionCaja" | "pagarDesdeCaja" | "setPagarDesdeCaja" | "setMostrarNuevoProducto" | "setNombreNuevoProducto" | "setCodigoNuevoProducto" | "setCostoNuevoProducto" | "setPrecioNuevoProducto" | "setUnidadNuevoProducto" | "setCantidadNuevoProducto" | "pending" | "blocked" | "formatoDinero" | "registrarCompra">;

export default function NewPurchaseDialog({ productos, mostrarNuevaCompra, setMostrarNuevaCompra, busqueda, setBusqueda, itemsCompra, productosFiltrados, agregarProducto, cambiarCantidad, cambiarCosto, eliminarProducto, totalCompra, purchaseQuote, notas, setNotas, guardando, proveedores, proveedorId, setProveedorId, setMostrarNuevoProveedor, setNombreProveedor, setTelefonoProveedor, setEmailProveedor, sesionCaja, pagarDesdeCaja, setPagarDesdeCaja, setMostrarNuevoProducto, setNombreNuevoProducto, setCodigoNuevoProducto, setCostoNuevoProducto, setPrecioNuevoProducto, setUnidadNuevoProducto, setCantidadNuevoProducto, pending, blocked, formatoDinero, registrarCompra }: Props) {
  return (
    <>
      {mostrarNuevaCompra && !pending && (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    onClick={() => setMostrarNuevaCompra(false)}
  >
    <div
      className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white p-2 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="min-h-0 overflow-y-auto rounded-2xl p-5">
      {/* ENCABEZADO */}

      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
            Compra de mercancía
          </p>

          <h2 className="mt-1 text-2xl font-bold">
            Nueva compra
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Agrega los productos recibidos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setMostrarNuevaCompra(false)}
          className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-200"
        >
          ✕
        </button>
      </div>

      {/* PROVEEDOR */}

<div className="mt-7">
  <div className="flex items-center justify-between gap-4">
    <label className="text-sm font-medium text-slate-700">
      Proveedor
    </label>

    <button
      type="button"
      onClick={() => {
        setNombreProveedor("");
        setTelefonoProveedor("");
        setEmailProveedor("");
        setMostrarNuevoProveedor(true);
      }}
      className="text-sm font-semibold text-green-600 hover:text-green-700"
    >
      + Nuevo proveedor
    </button>
  </div>

  <select
    value={proveedorId}
    onChange={(e) => setProveedorId(e.target.value)}
    className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none focus:border-green-500"
  >
    <option value="">
      Sin proveedor
    </option>

    {proveedores.map((proveedor) => (
      <option
        key={proveedor.id}
        value={proveedor.id}
      >
        {proveedor.name}
      </option>
    ))}
  </select>
</div>

      {/* BUSCADOR */}

      <div className="relative mt-7">
        <label className="text-sm font-medium text-slate-700">
          Buscar producto
        </label>

        <input
          type="text"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Nombre o código de barras"
          autoFocus
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
        />

        {busqueda.trim() !== "" && (
          <div className="absolute z-20 mt-2 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            {productosFiltrados.length === 0 ? (
              <div className="p-4">
  <p className="text-sm text-slate-500">
    No encontramos ese producto.
  </p>

  <button
    type="button"
    onClick={() => {
      setNombreNuevoProducto(busqueda.trim());
      setCodigoNuevoProducto("");
      setCostoNuevoProducto("");
      setPrecioNuevoProducto("");
      setUnidadNuevoProducto("piece");
      setCantidadNuevoProducto("1");
      setMostrarNuevoProducto(true);
    }}
    className="mt-3 w-full rounded-xl bg-green-50 px-4 py-3 text-sm font-semibold text-green-600 transition hover:bg-green-100"
  >
    + Crear nuevo producto
  </button>
</div>
            ) : (
              productosFiltrados.slice(0, 8).map((producto) => (
                <button
                  key={producto.id}
                  type="button"
                  onClick={() => agregarProducto(producto)}
                  className="flex w-full items-center justify-between border-b border-slate-200 px-4 py-3 text-left transition hover:bg-slate-50 last:border-b-0"
                >
                  <div>
                    <p className="font-semibold">
                      {producto.name}
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      Stock actual: {producto.stock} {producto.sale_unit==="kg"?"kg":"pza"}
                      {producto.barcode
                        ? ` · ${producto.barcode}`
                        : ""}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-sm font-semibold">
                      {formatoDinero(
                        Number(producto.cost_price)
                      )}
                    </p>

                    <p className="text-xs text-slate-400">
                      costo actual
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* PRODUCTOS */}

      <div className="mt-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Productos
        </p>

        {itemsCompra.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-slate-200 border-dashed p-8 text-center text-sm text-slate-500">
            Busca un producto arriba para agregarlo.
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {itemsCompra.map((item) => (
              <div
                key={item.product_id}
                className="rounded-2xl border border-slate-200 p-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <p className="font-semibold">
                    {item.name}
                  </p>

                  <button
                    type="button"
                    onClick={() =>
                      eliminarProducto(item.product_id)
                    }
                    className="text-sm font-semibold text-red-500 hover:text-red-700"
                  >
                    Eliminar
                  </button>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-medium text-slate-500">
                      Cantidad ({item.sale_unit === "kg" ? "kg" : "piezas"})
                    </label>

                    <input
                      type="text"
                      inputMode={item.sale_unit === "kg" ? "decimal" : "numeric"}
                      aria-label={`Cantidad de ${item.name} (${item.sale_unit==="kg"?"kg":"piezas"})`}
                      aria-invalid={!isPurchaseQuantity(item.quantity,item.sale_unit)}
                      value={item.quantityText ?? String(item.quantity)}
                      onChange={(e) => cambiarCantidad(item.product_id,e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 outline-none focus:border-green-500"
                    />
                    {!isPurchaseQuantity(item.quantity,item.sale_unit)&&<p role="alert" className="mt-1 text-xs text-red-700">{item.sale_unit==="kg"?"Ingresa kg positivos con hasta 3 decimales.":"Ingresa piezas enteras positivas."}</p>}
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-500">
                      Costo por {item.sale_unit==="kg"?"kg":"pieza"}
                    </label>

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.unit_cost}
                      onChange={(e) =>
                        cambiarCosto(
                          item.product_id,
                          Number(e.target.value)
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 outline-none focus:border-green-500"
                    />
                  </div>

                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      Subtotal
                    </p>

                    <p className="mt-2 text-lg font-bold">
                      {formatoDinero(
                        purchaseQuote.quote?.lines.find(l=>l.id===item.product_id)?.subtotal??null
                      )}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* NOTAS */}

      <div className="mt-7">
        <label className="text-sm font-medium text-slate-700">
          Notas
        </label>

        <input
          type="text"
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          placeholder="Ej. Compra semanal"
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
        />
      </div>

      {/* FORMA DE PAGO */}

<div className="mt-7">
  <p className="text-sm font-medium text-slate-700">
    Forma de pago
  </p>

  <div className="mt-3 space-y-3">
    <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 transition hover:bg-slate-50">
      <input
        type="radio"
        name="formaPagoCompra"
        checked={!pagarDesdeCaja}
        onChange={() => setPagarDesdeCaja(false)}
        className="mt-1"
      />

      <div>
        <p className="font-semibold">
          No afectar caja
        </p>

        <p className="mt-1 text-sm text-slate-500">
          La compra se registra en inventario, pero no genera
          una salida de efectivo.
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
        name="formaPagoCompra"
        checked={pagarDesdeCaja}
        disabled={!sesionCaja}
        onChange={() => setPagarDesdeCaja(true)}
        className="mt-1"
      />

      <div>
        <p className="font-semibold">
          Efectivo de caja
        </p>

        {sesionCaja ? (
          <p className="mt-1 text-sm text-green-600">
            Caja abierta · se registrará una salida de{" "}
            {formatoDinero(totalCompra)}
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

      {/* TOTAL */}

      <div className="mt-7 flex items-center justify-between border-t border-slate-200 pt-5">
        <div>
          <p className="text-sm text-slate-500">
            Total de la compra
          </p>

          <p className="text-xs text-slate-400">
            {itemsCompra.length} producto(s)
          </p>
        </div>

        <p className="text-3xl font-bold">
          {formatoDinero(totalCompra)}
        </p>
      </div>

      {purchaseQuote.loading && <p role="status">Cotizando compra…</p>}
      {purchaseQuote.error && <p role="alert">{purchaseQuote.error}</p>}
      {/* BOTONES */}

      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setMostrarNuevaCompra(false)}
          className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          Cancelar
        </button>

        <button
  type="button"
  onClick={registrarCompra}
  disabled={!purchaseQuote.quote || itemsCompra.length === 0 || guardando || blocked || itemsCompra.some(item=>!isPurchaseQuantity(item.quantity,item.sale_unit))}
  className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
>
  {guardando
    ? "Registrando..."
    : "Registrar compra"}
</button>
      </div>
      </div>
    </div>
  </div>
)}
    </>
  );
}
