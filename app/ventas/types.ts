export type Product = {
  id: string;
  name: string;
  barcode: string | null;
  stock: number;
  sale_price: number;
  minimum_stock: number;
  sale_unit: "piece" | "kg";
};

export type CartItem = Product & {
  quantity: number;
  quantityDraft?: string;
};
export type PromoQuote = {
  subtotal:number; discount:number; total:number;
  promotions:{id:string|null;name:string;discount:number}[];
  lines:{product_id:string;quantity:number;unit_price:number;base_price:number;subtotal:number}[];
};

export type PaymentSettings = {
  bank_name: string | null;
  account_holder: string | null;
  clabe: string | null;
  account_number: string | null;
  transfer_enabled: boolean;
};
