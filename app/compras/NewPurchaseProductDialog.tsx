"use client";

import type { PurchasesController } from "./usePurchasesController";

type Props = Pick<PurchasesController, "mostrarNuevoProducto" | "setMostrarNuevoProducto" | "nombreNuevoProducto" | "setNombreNuevoProducto" | "codigoNuevoProducto" | "setCodigoNuevoProducto" | "costoNuevoProducto" | "setCostoNuevoProducto" | "precioNuevoProducto" | "setPrecioNuevoProducto" | "guardandoProducto" | "crearProducto">;

export default function NewPurchaseProductDialog({ mostrarNuevoProducto, setMostrarNuevoProducto, nombreNuevoProducto, setNombreNuevoProducto, codigoNuevoProducto, setCodigoNuevoProducto, costoNuevoProducto, setCostoNuevoProducto, precioNuevoProducto, setPrecioNuevoProducto, guardandoProducto, crearProducto }: Props) {
  return (
    <>
{mostrarNuevoProducto && (
  <div
    className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
    onClick={() => setMostrarNuevoProducto(false)}
  >
    <div
      className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
            Inventario
          </p>

          <h2 className="mt-1 text-2xl font-bold">
            Nuevo producto
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Se agregará automáticamente a esta compra.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setMostrarNuevoProducto(false)}
          className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-200"
        >
          ✕
        </button>
      </div>

      {/* NOMBRE */}

      <div className="mt-7">
        <label className="text-sm font-medium text-slate-700">
          Nombre *
        </label>

        <input
          type="text"
          autoFocus
          value={nombreNuevoProducto}
          onChange={(e) =>
            setNombreNuevoProducto(e.target.value)
          }
          placeholder="Ej. Doritos Nacho"
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
        />
      </div>

      {/* CÓDIGO */}

      <div className="mt-5">
        <label className="text-sm font-medium text-slate-700">
          Código de barras
        </label>

        <input
          type="text"
          value={codigoNuevoProducto}
          onChange={(e) =>
            setCodigoNuevoProducto(e.target.value)
          }
          placeholder="Opcional"
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
        />
      </div>

      {/* COSTO Y PRECIO */}

      <div className="mt-5 grid grid-cols-2 gap-4">
        <div>
          <label className="text-sm font-medium text-slate-700">
            Costo
          </label>

          <input
            type="number"
            min="0"
            step="0.01"
            value={costoNuevoProducto}
            onChange={(e) =>
              setCostoNuevoProducto(e.target.value)
            }
            placeholder="0.00"
            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-slate-700">
            Precio de venta
          </label>

          <input
            type="number"
            min="0"
            step="0.01"
            value={precioNuevoProducto}
            onChange={(e) =>
              setPrecioNuevoProducto(e.target.value)
            }
            placeholder="0.00"
            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
          />
        </div>
      </div>

      <div className="mt-4 rounded-xl bg-green-50 p-4 text-sm text-green-700">
        El producto se creará con stock 0. La cantidad recibida
        se sumará al registrar esta compra.
      </div>

      {/* BOTONES */}

      <div className="mt-7 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setMostrarNuevoProducto(false)}
          disabled={guardandoProducto}
          className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Cancelar
        </button>

        <button
          type="button"
          onClick={crearProducto}
          disabled={
            guardandoProducto ||
            nombreNuevoProducto.trim() === ""
          }
          className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {guardandoProducto
            ? "Creando..."
            : "Crear producto"}
        </button>
      </div>
    </div>
  </div>
)}
    </>
  );
}
