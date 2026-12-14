import "server-only";
import { supabaseAdmin } from "./supabaseAdmin";
import { liveConnection, LinkError, physicalTerminal } from "./pointLinkServer";
import { paymentEnvironment } from "./mpEnvironment";
import { pointOrderBody } from "./pointOrders";
import { pointRequest } from "./pointOrdersServer";
import { verifyPointOrder, type PointAttempt } from "./pointSettlement";

type Attempt = PointAttempt & {
  business_id:string; outcome:string|null; dispatch_at:string|null;
  reconciled_at:string|null; refund_seen_at:string|null;
};
type Scope = {p_operation:string;p_business:string;p_branch:string;p_cashier:string;p_merchant:string;p_terminal:string};
const invalid = () => new LinkError(409,"Revisa la referencia original del cobro. No envíes otro pago.");
const orders = () => supabaseAdmin.from("pos_point_orders");

// An authenticated GET or a delayed create response can identify an order
// after the scheduler flagged a lost response. Never clear a different hold.
async function attachPointIdentity(operation:string, order_id:string, payment_id:string) {
  const saved = await orders().update({order_id,payment_id,review_reason:null,next_check_at:new Date().toISOString()})
    .eq("operation_id",operation).is("order_id",null).is("outcome",null)
    .is("reconciled_at",null).is("refund_seen_at",null)
    .or("review_reason.is.null,review_reason.eq.unknown_dispatch");
  if (saved.error) throw invalid();
}

export async function dispatchPoint(scope:Scope,token:string) {
  if (paymentEnvironment() !== "production" || !physicalTerminal(scope.p_terminal)) throw invalid();
  const {data:attempt,error} = await supabaseAdmin.rpc("claim_point_dispatch",scope);
  if (error) throw invalid();
  if (!attempt) return; // A previous request owns the POST, even after a timeout.
  const operation = attempt.operation_id;
  const remote = await pointRequest(token,"",
    pointOrderBody(Number(attempt.amount).toFixed(2),operation,attempt.terminal_id),operation);
  const {order_id,payment_id} = verifyPointOrder(remote,attempt);
  // Never settle on the creation response. Poll, cron or webhook must GET first.
  await attachPointIdentity(operation,order_id,payment_id);
}

export async function reconcilePoint(attempt: Attempt, webhookOrderId?: string) {
  const operation = attempt.operation_id;
  if (paymentEnvironment() !== "production" || !physicalTerminal(attempt.terminal_id) ||
      (webhookOrderId && attempt.order_id && webhookOrderId !== attempt.order_id)) throw invalid();
  if (attempt.refund_seen_at && (!attempt.reconciled_at || !webhookOrderId)) {
    if (webhookOrderId) return {status:"review"};
    throw new LinkError(409,"Reembolso en revisión. Verifica la venta en Historial.");
  }
  if (!attempt.reconciled_at || webhookOrderId) {
    const id = attempt.order_id ?? webhookOrderId;
    if (!id || !attempt.dispatch_at || !/^ORD(?!TST)[A-Z0-9]{26}$/.test(id)) throw invalid();
    const connection = await liveConnection(attempt.business_id);
    if (String(connection.mercadopago_user_id) !== attempt.merchant_id)
      throw new LinkError(409,"Recupera la conexión original de la terminal.");
    const remote = await pointRequest(connection.access_token,"/"+encodeURIComponent(id));
    const verified = verifyPointOrder(remote,attempt);
    if (verified.order_id !== id) throw invalid();
    if (verified.refund) {
      if (!attempt.order_id) await attachPointIdentity(operation,id,verified.payment_id);
      const {error} = await supabaseAdmin.rpc("record_point_refund",{
        p_operation:operation,p_order:id,p_payment:verified.payment_id,p_amount:verified.refundAmount
      });
      if (error) throw invalid();
      console.warn("MP_POINT_REFUND_REVIEW",{operation});
      if (webhookOrderId) return {status:"review"};
      throw new LinkError(409,"Reembolso en revisión. Verifica la venta en Historial.");
    }
    if (!attempt.order_id) {
      await attachPointIdentity(operation,id,verified.payment_id);
      if (!verified.outcome) return {status:"pending"};
    }
    if (attempt.outcome && attempt.outcome !== verified.outcome) throw invalid();
    if (!attempt.outcome) {
      const {data,error} = await orders().update({order_id:id,payment_id:verified.payment_id,outcome:verified.outcome})
        .eq("operation_id",operation).eq("order_id",id).is("outcome",null).is("refund_seen_at",null).select("operation_id").maybeSingle();
      if (error) throw invalid();
      if (!data || !verified.outcome) return {status:"pending"};
    }
    if (attempt.reconciled_at && webhookOrderId) return {status:"confirmed"};
  }
  const {data,error} = await supabaseAdmin.rpc("finish_point_sale",{p_operation:operation});
  if (error || !["committed","rejected"].includes(data?.status)) {
    console.warn("MP_POINT_SALE_REVIEW",{operation});
    throw new LinkError(409,"Verifica inventario, precio y caja original. Conserva esta operación para conciliación.");
  }
  if (!attempt.reconciled_at) {
    const saved = await orders().update({reconciled_at:new Date().toISOString(),review_reason:null})
      .eq("operation_id",operation).is("refund_seen_at",null);
    if (saved.error) throw invalid();
  }
  return data;
}
