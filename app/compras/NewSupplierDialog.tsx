"use client";

import type { PurchasesController } from "./usePurchasesController";

type Props = Pick<PurchasesController, "mostrarNuevoProveedor" | "setMostrarNuevoProveedor" | "nombreProveedor" | "setNombreProveedor" | "telefonoProveedor" | "setTelefonoProveedor" | "emailProveedor" | "setEmailProveedor" | "guardandoProveedor" | "crearProveedor">;

export default function NewSupplierDialog({ mostrarNuevoProveedor, setMostrarNuevoProveedor, nombreProveedor, setNombreProveedor, telefonoProveedor, setTelefonoProveedor, emailProveedor, setEmailProveedor, guardandoProveedor, crearProveedor }: Props) {
  return (
    <>
{mostrarNuevoProveedor && (
  <div
    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
    onClick={() => setMostrarNuevoProveedor(false)}
  >
    <div
      className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
            Proveedores
          </p>

          <h2 className="mt-1 text-2xl font-bold">
            Nuevo proveedor
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setMostrarNuevoProveedor(false)}
          className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-200"
        >
          ✕
        </button>
      </div>

      <div className="mt-7">
        <label className="text-sm font-medium text-slate-700">
          Nombre *
        </label>

        <input
          type="text"
          autoFocus
          value={nombreProveedor}
          onChange={(e) =>
            setNombreProveedor(e.target.value)
          }
          placeholder="Ej. Abarrotes La Central"
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
        />
      </div>

      <div className="mt-5">
        <label className="text-sm font-medium text-slate-700">
          Teléfono
        </label>

        <input
          type="tel"
          value={telefonoProveedor}
          onChange={(e) =>
            setTelefonoProveedor(e.target.value)
          }
          placeholder="Ej. 55 1234 5678"
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
        />
      </div>

      <div className="mt-5">
        <label className="text-sm font-medium text-slate-700">
          Correo
        </label>

        <input
          type="email"
          value={emailProveedor}
          onChange={(e) =>
            setEmailProveedor(e.target.value)
          }
          placeholder="proveedor@ejemplo.com"
          className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-green-500"
        />
      </div>

      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setMostrarNuevoProveedor(false)}
          disabled={guardandoProveedor}
          className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Cancelar
        </button>

        <button
          type="button"
          onClick={crearProveedor}
          disabled={
            guardandoProveedor ||
            nombreProveedor.trim() === ""
          }
          className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {guardandoProveedor
            ? "Guardando..."
            : "Crear proveedor"}
        </button>
      </div>
    </div>
  </div>
)}
    </>
  );
}
