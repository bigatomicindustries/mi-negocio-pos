import type {PaymentParts} from "./mixedPayments";
import type {ManualPaymentMeta} from "./manualPayments";
export type PendingWebSale = {
  args: {
    p_client_operation_id: string;
    p_point?: true;
    p_terminal_id?: string;
    p_items: {product_id: string; quantity: number}[];
    p_paid_amount: number;
    p_payment_method: "cash" | "card" | "transfer" | "mixed";
    p_payments?: PaymentParts;
    p_manual_payment_meta?: ManualPaymentMeta;
    p_branch_id: string;
    p_expected_total: number;
    p_manual_kind: "percent" | "fixed" | null;
    p_manual_value: number | null;
  };
  products: {id: string; name: string; sale_unit: "piece" | "kg"}[];
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readPendingSale(storage: StorageLike, key: string): PendingWebSale | null {
  const raw = storage.getItem(key);
  if (raw === null) return null;
  const value = JSON.parse(raw) as PendingWebSale;
  if (!value?.args || !/^[0-9a-f-]{36}$/i.test(value.args.p_client_operation_id)
      || !Array.isArray(value.args.p_items) || !value.args.p_items.length
      || !Array.isArray(value.products) || !Number.isFinite(value.args.p_expected_total)) {
    throw new Error("Operación local inválida");
  }
  return value;
}

export function savePendingSale(storage: StorageLike, key: string, operation: PendingWebSale): void {
  if (readPendingSale(storage, key)) throw new Error("Ya hay una operación pendiente");
  storage.setItem(key, JSON.stringify(operation));
  const saved = readPendingSale(storage, key);
  if (saved?.args.p_client_operation_id !== operation.args.p_client_operation_id) {
    throw new Error("No se pudo guardar la operación pendiente");
  }
}

export function clearPendingSale(storage: StorageLike, key: string, operationId: string): void {
  const current = readPendingSale(storage, key);
  if (current?.args.p_client_operation_id === operationId) storage.removeItem(key);
}
