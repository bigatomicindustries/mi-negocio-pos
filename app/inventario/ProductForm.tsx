import { useId } from "react";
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
  const formId = useId();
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
  return <Modal title={product ? "Editar producto" : "Nuevo producto"} busy={busy} onDismiss={onDismiss}
    scrollContent={!!product}
    headerActions={product && onDelete && <button type="button" aria-label="Eliminar producto" title="Eliminar producto"
      disabled={busy} aria-busy={deleting} onClick={onDelete}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-(--ui-border) text-(--ui-error) hover:bg-(--ui-error-bg) focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg>
    </button>}
    footer={product && <div className="flex flex-wrap justify-end gap-2">
      <Button tone="secondary" disabled={busy} onClick={onCancel}>Cancelar</Button>
      <Button type="submit" form={formId} busy={saving} disabled={busy}>{saving ? "Guardando…" : "Guardar cambios"}</Button>
    </div>}>
    <form id={formId} noValidate onSubmit={e => { e.preventDefault(); if (!busy) onSubmit(); }}>
      <fieldset disabled={busy} className="grid gap-3">
        <label className="grid gap-1">Nombre
          <Input value={value.name} aria-required="true" placeholder="Ej. Café molido"
            onChange={e => onChange({name: e.target.value})}/>
        </label>
        <label className="grid gap-1">Código de barras
          <Input value={value.barcode} placeholder="Opcional" onChange={e => onChange({barcode: e.target.value})}/>
        </label>
        {product&&<p className="text-sm text-(--ui-muted)">Estos son los valores globales del catálogo. Para modificar únicamente la sucursal utiliza “Precios y costos” en el inventario.</p>}
        <div className="grid grid-cols-2 gap-3">
          {price("cost_price", "Costo")}
          {price("sale_price", "Precio de venta")}
        </div>
        <label className="grid gap-1">Unidad de venta
          <Select value={value.sale_unit} onChange={e => onChange({sale_unit: e.target.value as Draft["sale_unit"]})}>
            <option value="piece">Pieza</option>
            <option value="kg">Kilogramo</option>
          </Select>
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
        {!product && <>
          <Button type="submit" busy={saving}>{saving ? "Guardando…" : "Crear producto"}</Button>
          <Button tone="secondary" onClick={onCancel}>Cancelar</Button>
        </>}
      </fieldset>
    </form>
  </Modal>;
}
