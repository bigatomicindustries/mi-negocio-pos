import { MetricCard } from "../components/ui";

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
  return <div className={`pos-metrics mt-5 grid grid-cols-2 gap-3 ${puedeAdministrar ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
    <MetricCard label="Productos">{totalProductos}</MetricCard>
    <MetricCard label="Existencias">
      <div className="flex flex-wrap gap-x-3 text-lg">
        <span>{piezasInventario} pzas</span>
        <span>{formatoCantidadKg(kilosInventario)} kg</span>
      </div>
    </MetricCard>
    {puedeAdministrar && <MetricCard label="Valor del inventario">{formatoDinero(valorInventario)}</MetricCard>}
    <MetricCard label="Productos por reponer">
      <span className={productosStockBajo > 0 ? "text-(--ui-warning)" : "text-(--ui-success)"}>{productosStockBajo}</span>
    </MetricCard>
  </div>;
}
