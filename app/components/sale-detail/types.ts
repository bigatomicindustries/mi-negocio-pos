export type Venta = {
  id: string;
  number: string;
  total: number;
  discount?: number;
  paid_amount: number;
  change_due: number;
  payment_method: "cash" | "card" | "transfer" | "payment_link" | "mixed";
  payment_parts?:import('@/lib/mixedPayments').PaymentParts|null;
  refunded_parts?:import('@/lib/mixedPayments').PaymentParts|null;
  created_at: string;

  user_id: string | null;
  user_name: string | null;
  user_role: "admin" | "manager" | "cashier" | null;
};

export type ItemVenta = {
  id: string;
  sale_id: string;
  product_id: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  subtotal: number;
  sale_unit: "piece" | "kg" | null;
};

export type DetalleDevolucionItem = {
  sale_item_id: string;
  product_id: string | null;
  product_name: string;
  sale_unit: "piece" | "kg";
  sold_quantity: number;
  returned_quantity: number;
  available_quantity: number;
  unit_price: number;
  original_amount: number;
  returned_amount: number;
  available_amount: number;
  returnable: boolean;
};

export type DetalleDevolucion = {
  sale_id: string;
  sale_number: string | null;
  branch_id: string;
  branch_active: boolean;
  payment_method: "cash" | "card" | "transfer" | "payment_link" | "mixed";
  payment_parts?:import('@/lib/mixedPayments').PaymentParts|null;
  refunded_parts?:import('@/lib/mixedPayments').PaymentParts|null;
  sale_total: number;
  total_refunded: number;
  remaining_refundable_amount: number;
  can_create_return: boolean;
  custom_refund_allowed?:boolean;
  items: DetalleDevolucionItem[];
};

export type Props = {
  venta: Venta | null;
  items: ItemVenta[];
  onCerrar: () => void;
};
export type ReturnQuoteItem = {sale_item_id:string;quantity:number;subtotal:number};
export type ReturnQuote = {sale_id:string;payment_method:Venta["payment_method"];lines:ReturnQuoteItem[];total:number;refund_parts:import("@/lib/mixedPayments").PaymentParts|null;allocation_mode?:"custom"};
