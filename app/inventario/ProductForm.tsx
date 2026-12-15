import { Button, Input, Notice, Select } from "../components/ui";
import { Modal } from "../components/ui/Modal";
import type { Producto } from "./types";

type Draft = {
  name: string;
  barcode: string;
  cost_price: string;
  sale_price: string;
  sale_unit: Producto["sale_unit"];
  minimum_stock: string;
  stock?: string;
};

type Props = {
  value: Draft;
  onChange: (change: Partial<Draft>) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onDismiss: () => void;
  deleting?: boolean;
  saving: boolean;
  error: string;
  product?: Producto;
  onDelete?: () => void;
};

export default function ProductForm({
  value, onChange, onSubmit, onCancel, onDismiss, saving, deleting, error, product, onDelete,
}: Props) {
  const busy = saving || deleting;
  const unitLocked = !!product && product.stock !== 0;
  const step = value.sale_unit === "kg" ? "0.001" : "1";
  const price = (field: "sale_price" | "cost_price" | "minimum_stock" | "stock", label: string) => {
    const stock = field === "stock" || field === "minimum_stock";
    return <label className="grid min-w-0 gap-1">
      {label}
      <Input type="number" min="0" step={stock ? step : "0.01"}
        inputMode={stock && step === "1" ? "numeric" : "decimal"}
        placeholder={stock ? (step === "1" ? "0" : "0.000") : "0.00"}
        value={value[field]} onChange={e => onChange({[field]: e.target.value})}/>
    </label>;
  };
  return <Modal title={product ? "Editar producto" : "Nuevo producto"} busy={busy} onDismiss={onDismiss}>
    <form noValidate onSubmit={e => { e.preventDefault(); if (!busy) onSubmit(); }}>
      <fieldset disabled={busy} className="grid gap-3">
        <label className="grid gap-1">Nombre
          <Input value={value.name} aria-required="true" placeholder="Ej. Café molido"
            onChange={e => onChange({name: e.target.value})}/>
        </label>
        <label className="grid gap-1">Código de barras
          <Input value={value.barcode} placeholder="Opcional" onChange={e => onChange({barcode: e.target.value})}/>
        </label>
        <div className="grid grid-cols-2 gap-3">
          {price("cost_price", "Costo")}
          {price("sale_price", "Precio de venta")}
        </div>
        <label className="grid gap-1">Unidad de venta
          <Select disabled={unitLocked} value={value.sale_unit} onChange={e => onChange({sale_unit: e.target.value as Draft["sale_unit"]})}>
            <option value="piece">Pieza</option>
            <option value="kg">Kilogramo</option>
          </Select>
          {unitLocked && <span className="text-sm text-(--ui-muted)">La unidad de venta no puede cambiar mientras existan existencias. Se requiere una conversión explícita de inventario.</span>}
          {product && !unitLocked && <span className="text-sm text-(--ui-muted)">Solo puedes cambiar la unidad si no hay existencias en ninguna sucursal y el historial lo permite.</span>}
        </label>
        <div className="grid grid-cols-2 gap-3">
          {!product && price("stock", "Stock inicial")}
          {price("minimum_stock", "Stock mínimo")}
          {product && <p className="text-(--ui-muted)">Existencias actuales
            <strong className="mt-2 block text-foreground">{product.stock} {product.sale_unit === "kg" ? "kg" : "pzas"}</strong>
          </p>}
        </div>
        {product && <p className="text-sm text-(--ui-muted)">Registra las entradas y salidas desde “Existencias”.</p>}
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" busy={saving}>{saving ? "Guardando…" : product ? "Guardar cambios" : "Crear producto"}</Button>
        <Button tone="secondary" onClick={onCancel}>Cancelar</Button>
        {onDelete && <Button tone="danger" busy={deleting} onClick={onDelete}>{deleting ? "Eliminando…" : "Eliminar producto"}</Button>}
      </fieldset>
    </form>
  </Modal>;
}
