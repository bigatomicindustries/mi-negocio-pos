export type Producto = {
  id: string;
  name: string;
  barcode: string | null;
  cost_price: number;
  sale_price: number;
  sale_unit: "piece" | "kg";
  stock: number;
  minimum_stock: number;
  created_at: string;
  updated_at: string;
};

export type TipoMovimiento = "entry" | "exit";
