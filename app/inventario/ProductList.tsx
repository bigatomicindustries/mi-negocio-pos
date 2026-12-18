import { Button, DataTable, EmptyState, Input } from "../components/ui";
import type { Producto } from "./types";

export type StockFilter = "todos" | "reposicion" | "agotados";

export function InventoryFilters({ query, onQuery, filter, onFilter, count }: {
  query: string; onQuery: (value: string) => void;
  filter: StockFilter; onFilter: (value: StockFilter) => void; count: number;
}) {
  return <div className="mt-5 flex flex-wrap items-end gap-3">
    <label className="grid min-w-0 flex-[1_1_22rem] gap-1 font-medium">
      Buscar producto
      <Input type="search" value={query} onChange={e => onQuery(e.target.value)}
        placeholder="Buscar producto o código de barras..."/>
    </label>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar existencias">
      {([["todos","Todos"],["reposicion","Por reponer"],["agotados","Agotados"]] as const).map(([value,label]) =>
        <Button key={value} tone="secondary" aria-pressed={filter === value} onClick={() => onFilter(value)}>{label}</Button>)}
    </div>
    <span role="status" className="py-2 text-sm text-(--ui-muted)">{count} productos</span>
  </div>;
}

type Props = {
  products: Producto[];
  canManage: boolean;
  readOnly?: boolean;
  filtered: boolean;
  onClear: () => void;
  onEdit: (item: Producto) => void;
  onStock: (item: Producto) => void;
  onPolicy: (item: Producto) => void;
  money: (value: number) => string;
  quantity: (value: number) => string;
};

export function ProductList({ products, canManage, readOnly=false, filtered, onClear, onEdit, onStock, onPolicy, money, quantity }: Props) {
  if (!products.length) return <EmptyState title={filtered ? "No encontramos productos" : "Aún no hay productos"}>
    {filtered ? <Button tone="secondary" onClick={onClear}>Limpiar filtros</Button> :
      canManage ? "Usa “Nuevo producto” para comenzar." : "Consulta el catálogo con tu administrador."}
  </EmptyState>;
  return <DataTable label="Productos y existencias">
    <thead><tr>
      <th scope="col">Producto</th>
      <th scope="col">Código</th>
      {canManage && <th scope="col">Costo sucursal</th>}
      <th scope="col">Precio sucursal</th>
      <th scope="col">Stock</th>
      <th scope="col">Estado</th>
      {canManage && <th scope="col" className="text-right">Acciones</th>}
    </tr></thead>
    <tbody>{products.map(item => {
      const empty = item.stock === 0;
      const low = item.stock > 0 && item.stock <= item.minimum_stock;
      return <tr key={item.id} className={canManage&&!readOnly ? "cursor-pointer" : ""}
        onClick={canManage&&!readOnly ? event => {
          if (event.defaultPrevented || (event.target instanceof Element &&
            event.target.closest("button, a, input, select, textarea, label, [role='button']"))) return;
          onEdit(item);
        } : undefined}>
        <td><span className="block max-w-56 min-w-28 font-semibold whitespace-normal wrap-anywhere">{item.name}</span></td>
        <td className="text-(--ui-muted)">{item.barcode || "—"}</td>
        {canManage && <td>{money(Number(item.cost_price))}</td>}
        <td>{money(Number(item.sale_price))}</td>
        <td className="font-semibold">{item.sale_unit === "kg" ? quantity(item.stock) + " kg" : item.stock + " pzas"}</td>
        <td><span className={`rounded-full px-3 py-1 text-xs font-semibold ${empty ? "bg-(--ui-error-bg) text-(--ui-error)" :
          low ? "bg-(--ui-warning-bg) text-(--ui-warning)" : "bg-(--ui-success-bg) text-(--ui-success)"}`}>
          {empty ? "Sin existencias" : low ? "Stock bajo" : "Disponible"}
        </span></td>
        {canManage && <td><div className="flex flex-wrap justify-end gap-2">
          <Button tone="secondary" disabled={readOnly} onClick={() => onEdit(item)}>Editar</Button>
          <Button tone="secondary" disabled={readOnly} onClick={() => onPolicy(item)}>Precios y costos</Button>
          <Button disabled={readOnly} onClick={() => onStock(item)}>Existencias</Button>
        </div></td>}
      </tr>;
    })}</tbody>
  </DataTable>;
}
