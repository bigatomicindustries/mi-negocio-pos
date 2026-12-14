export type Compra = {
  id: string;
  number: string;
  supplier_id: string | null;
  subtotal: number;
  total: number;
  status: "completed" | "cancelled";
  notes: string | null;
  created_at: string;
};

export type Producto = {
  id: string;
  name: string;
  barcode: string | null;
  stock: number;
  cost_price: number;
  sale_price: number;
  sale_unit: string;
};

export type ItemCompra = {
  product_id: string;
  name: string;
  quantity: number;
  quantityText?: string;
  sale_unit: string;
  unit_cost: number;
};

export type ItemDevolucion = {
  purchase_item_id: string;
  product_id: string | null;
  name: string;
  sale_unit: string;
  quantity_purchased: number;
  quantity_returned: number;
  quantity_available: number;
  quantity_to_return: number;
  unit_cost: number;
};

export type ItemCompraGuardado = {
  id: string;
  purchase_id: string;
  product_id: string | null;
  name: string;
  quantity: number;
  unit_cost: number;
  subtotal: number;
};

export type Proveedor = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
};

export type SesionCaja = {
  id: string;
  status: "open" | "closed";
  opening_amount: number;
  opened_at: string;
};
