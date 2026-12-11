import "server-only";
import { supabaseAdmin } from "./supabaseAdmin";
import { liveConnection, LinkError } from "./pointLinkServer";
import { pointOrderBody } from "./pointOrders";
import { pointRequest } from "./pointOrdersServer";
import { verifyPointOrder, type PointAttempt } from "./pointSettlement";

type Attempt = PointAttempt & { business_id: string; created_at: string; outcome: string | null };
export async function reconcilePoint(attempt: Attempt, webhookOrderId?: string) {
  const operation = attempt.operation_id;
  if (webhookOrderId && attempt.order_id && webhookOrderId !== attempt.order_id)
    throw new LinkError(409, "La notificación corresponde a otra orden.");
  if (!attempt.outcome) {
    const connection = await liveConnection(attempt.business_id);
    if (String(connection.mercadopago_user_id) !== attempt.merchant_id)
      throw new LinkError(409, "Recupera la conexión original de la terminal.");
    const id = attempt.order_id ?? webhookOrderId;
    if (!id && Date.now() - Date.parse(attempt.created_at) > 15 * 60_000)
      throw new LinkError(409, "Verifica esta referencia en Mercado Pago antes de conciliar el cobro.");
    const remote = id ? await pointRequest(connection.access_token, "/" + encodeURIComponent(id))
      : await pointRequest(connection.access_token, "", pointOrderBody(Number(attempt.amount).toFixed(2), operation, attempt.terminal_id), operation);
    const verified = verifyPointOrder(remote, attempt);
    if (id && id !== verified.order_id) throw new LinkError(409, "Referencia de orden inválida.");
    const { error } = await supabaseAdmin.from("pos_point_orders").update(verified)
      .eq("operation_id", operation).is("outcome", null);
    if (error) throw new LinkError(503, "Reintenta la consulta de la misma operación.");
    if (!verified.outcome) return { status: "pending" };
  }
  const { data, error } = await supabaseAdmin.rpc("finish_point_sale", { p_operation: operation });
  if (error) throw new LinkError(409, "Verifica el cobro y la caja original. La operación sigue pendiente de conciliación.");
  return data;
}
