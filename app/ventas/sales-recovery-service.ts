import { supabase } from "@/lib/supabase";
import type { PendingWebSale } from "@/lib/pendingWebSale";
export type RecoveryRow = {
  operation_id: string;
  user_id: string;
  cashier: string | null;
  status: "pending" | "committed" | "rejected";
  created_at: string;
  total: number;
  payment_method: string;
  sale_number: string | null;
  message: string | null;
  own: boolean;
  args: PendingWebSale["args"] | null;
};
export async function listRecoverableSales(branchId: string): Promise<RecoveryRow[]> {
  const { data, error } = await supabase.rpc("list_recoverable_web_sales", { p_branch_id: branchId });
  if (error || !Array.isArray(data)) throw new Error("No se pudieron consultar las ventas por conciliar. Reintenta antes de cobrar.");
  const rows = data as RecoveryRow[];
  if (rows.some(row => !row || typeof row.operation_id !== "string" || !["pending","committed","rejected"].includes(row.status) || (row.own && (!row.args || row.args.p_client_operation_id !== row.operation_id || row.args.p_branch_id !== branchId)))) throw new Error("Respuesta de conciliación inválida.");
  return rows;
}
export async function prepareRecoverableSale(operation: PendingWebSale): Promise<void> {
  const { data, error } = await supabase.rpc("prepare_recoverable_web_sale", { p_args: operation.args });
  if (error || data?.args?.p_client_operation_id !== operation.args.p_client_operation_id) throw new Error("No se pudo guardar la operación en el servidor. Revisa las ventas por conciliar.");
}
export async function confirmRecoverableSale(operation: PendingWebSale) {
  const { data, error } = await supabase.rpc("confirm_recoverable_web_sale", { p_branch_id: operation.args.p_branch_id, p_operation_id: operation.args.p_client_operation_id });
  if (error || !data || !["committed", "rejected"].includes(data.status)) throw new Error("No se pudo confirmar la venta. Recupera la misma operación.");
  return data;
}
export async function acknowledgeRecoverableSale(operation: PendingWebSale) {
  const { data, error } = await supabase.rpc("acknowledge_recoverable_web_sale", { p_branch_id: operation.args.p_branch_id, p_operation_id: operation.args.p_client_operation_id });
  if (error || data !== true) throw new Error("No se pudo conciliar el resultado. Recupera la misma operación.");
}
