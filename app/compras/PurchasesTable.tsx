import {SnapshotNotice} from "../components/DisplayCache";
import {Skeleton} from "../components/ui";
import type { Compra } from "./types";

type Props = {
  compras: Compra[];
  loading: boolean;
  cached?: boolean;
  abrirCompra: (compra: Compra) => void;
  nombreProveedorDeCompra: (id: string | null) => string;
  formatoFecha: (fecha: string) => string;
  formatoDinero: (cantidad: number) => string;
};

export default function PurchasesTable({ compras, loading, cached=false, abrirCompra, nombreProveedorDeCompra, formatoFecha, formatoDinero }: Props) {
  return (
        <div className="mt-10 overflow-hidden rounded-2xl border border-slate-200 bg-white">

<div className="grid grid-cols-5 gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
  <div>Compra</div>
  <div>Proveedor</div>
  <div>Fecha</div>
  <div>Estado</div>
  <div className="text-right">
    Total
  </div>
</div>

          {cached&&<div className="px-6"><SnapshotNotice/></div>}
          {loading&&!cached ? (
            <div className="p-4"><Skeleton label="Cargando compras" count={3}/></div>
          ) : compras.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="font-semibold text-slate-600">
                Todavía no hay compras
              </p>

              <p className="mt-1 text-sm text-slate-400">
                Registra tu primera compra de mercancía.
              </p>
            </div>
          ) : (
            compras.map((compra) => (
  <button
    key={compra.id}
    type="button"
    disabled={cached||loading}
    onClick={() => abrirCompra(compra)}
    className="grid w-full grid-cols-5 items-center gap-4 border-b border-slate-200 px-6 py-5 text-left transition hover:bg-slate-50 last:border-b-0"
  >
    <div>
      <p className="font-semibold">
        {compra.number}
      </p>

      {compra.notes && (
        <p className="mt-1 truncate text-xs text-slate-400">
          {compra.notes}
        </p>
      )}
    </div>

    <div>
      <p className="text-sm font-medium text-slate-700">
        {nombreProveedorDeCompra(compra.supplier_id)}
      </p>
    </div>

    <div className="text-sm text-slate-600">
      {formatoFecha(compra.created_at)}
    </div>

    <div>
      <span
        className={`rounded-full px-3 py-1 text-xs font-semibold ${
          compra.status === "completed"
            ? "bg-green-100 text-green-700"
            : "bg-red-100 text-red-700"
        }`}
      >
        {compra.status === "completed"
          ? "Completada"
          : "Cancelada"}
      </span>
    </div>

    <div className="text-right text-lg font-bold">
      {formatoDinero(Number(compra.total))}
    </div>
  </button>
))
          )}
        </div>
  );
}
