type Props = {
  totalProductos: number;
  piezasInventario: number;
  kilosInventario: number;
  valorInventario: number;
  productosStockBajo: number;
  puedeAdministrar: boolean;
  formatoCantidadKg: (cantidad: number) => string;
  formatoDinero: (valor: number) => string;
};

export default function InventorySummary({ totalProductos, piezasInventario, kilosInventario, valorInventario, productosStockBajo, puedeAdministrar, formatoCantidadKg, formatoDinero }: Props) {
  return (
        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Productos
            </p>

            <p className="mt-2 text-3xl font-bold text-slate-900">
              {totalProductos}
            </p>
          </div>

<div className="rounded-2xl border border-slate-200 bg-white p-6">
  <p className="text-sm text-slate-500">
    Existencias en inventario
  </p>

  <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-2">
    <div>
      <p className="text-2xl font-bold text-slate-900">
        {piezasInventario}
      </p>
      <p className="text-xs text-slate-500">
        Piezas
      </p>
    </div>

    <div>
      <p className="text-2xl font-bold text-slate-900">
        {formatoCantidadKg(kilosInventario)}
      </p>
      <p className="text-xs text-slate-500">
        Kilogramos
      </p>
    </div>
  </div>
</div>

{puedeAdministrar && (
  <div className="rounded-2xl border border-slate-200 bg-white p-6">
    <p className="text-sm text-slate-500">
      Valor del inventario
    </p>

    <p className="mt-2 text-3xl font-bold text-slate-900">
      {formatoDinero(valorInventario)}
    </p>
  </div>
)}

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-sm text-slate-500">
              Productos por reponer
            </p>

            <p
              className={`mt-2 text-3xl font-bold ${
                productosStockBajo > 0
                  ? "text-red-600"
                  : "text-green-600"
              }`}
            >
              {productosStockBajo}
            </p>
          </div>

        </div>
  );
}
