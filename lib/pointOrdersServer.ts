import "server-only";
import { createHmac } from "node:crypto";
import { VIRTUAL_TERMINAL, isSandboxOrderId, pointOrderBody, pointEventBody, type PointScenario, type PointOrder } from "./pointOrders";

export class PointApiError extends Error {
  constructor(public status: number, message?: string) { super(message ?? ("Mercado Pago no confirmó la solicitud (" + status + ").")); }
}
type ProviderOrder = {
  id?: string; type?: string; external_reference?: string; status?: string; status_detail?: string;
  config?: { point?: { terminal_id?: string } };
  currency?: string;
  transactions?: { payments?: { id?: string; amount?: string; status?: string; status_detail?: string; paid_amount?: string }[] };
};
export async function pointRequest(token: string, path: string, body?: object, idempotencyKey?: string, sandboxDiagnostic = false) {
  const response = await fetch("https://api.mercadopago.com/v1/orders" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json",
      ...(idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store", signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    if (sandboxDiagnostic) {
      const payload = await response.json().catch(() => null);
      const known = new Set(["profile_not_found","pos_not_found","terminal_not_found","forbidden_checking_terminal_owner","unauthorized","invalid_credentials","forbidden","invalid_header_value","required_properties","property_value","invalid_properties","already_queued_order_for_terminal","idempotency_key_already_used","invalid_idempotency_key_length","resource_locked","internal_server_error","not_found","bad_request"]);
      const candidates = [payload?.code, payload?.error, ...(Array.isArray(payload?.errors) ? payload.errors.map((e: {code?:unknown}) => e?.code) : []), ...(Array.isArray(payload?.cause) ? payload.cause.map((e: {code?:unknown}) => e?.code) : [])];
      const codes = [...new Set(candidates.filter((c): c is string => typeof c === "string" && known.has(c)))];
      console.warn("MP_POINT_SANDBOX_CREATE",JSON.stringify({stage:"provider_http",http_status:response.status,codes}));
      throw new PointApiError(response.status,"Mercado Pago rechazó la creación (HTTP "+response.status+")"+(codes.length ? ": "+codes.join(", ") : "")+".");
    }
    throw new PointApiError(response.status);
  }
  return response.status === 204 ? null : await response.json();
}
export function sandboxReference(token: string, business: string, user: string, operation: string): string {
  return "qa_" + createHmac("sha256", token).update(JSON.stringify(["point-sandbox-v1", business, user, operation])).digest("hex").slice(0, 48);
}
function safeOrder(order: ProviderOrder, reference: string): PointOrder {
  if (!order || !isSandboxOrderId(order.id) ||
      order.type !== "point" || order.external_reference !== reference ||
      order.config?.point?.terminal_id !== VIRTUAL_TERMINAL || !order.status) throw new PointApiError(404);
  const payment = order.transactions?.payments?.[0];
  return { id: order.id, status: order.status, statusDetail: order.status_detail ?? "",
    paymentId: payment?.id ?? null, amount: payment?.amount ?? "",
    verifiedSandboxPayment: order.id.startsWith("ORDTST") && order.status === "processed" &&
      order.transactions?.payments?.length === 1 && payment?.status === "processed" &&
      payment.status_detail === "accredited" && typeof payment.amount === "string" &&
      typeof payment.paid_amount === "string" && /^\d+(\.\d{1,2})?$/.test(payment.paid_amount) &&
      Number(payment.paid_amount) === Number(payment.amount) && order.currency === "MXN" };
}
export async function createSandboxOrder(token: string, reference: string, amount: string) {
  const order = await pointRequest(token, "", pointOrderBody(amount, reference, VIRTUAL_TERMINAL), reference, true);
  // Never loosen identity or terminal ownership checks based on an unexpected response.
  const checks = {
    id_format: isSandboxOrderId(order?.id),
    id_length: typeof order?.id === "string" ? order.id.length : null,
    test_prefix: typeof order?.id === "string" && order.id.startsWith("ORDTST"),
    amount_matches: typeof order?.transactions?.payments?.[0]?.amount === "string" && Number(order.transactions.payments[0].amount) === Number(amount),
    type_matches: order?.type === "point",
    reference_matches: order?.external_reference === reference,
    terminal_matches: order?.config?.point?.terminal_id === VIRTUAL_TERMINAL,
    status_present: typeof order?.status === "string" && !!order.status
  };
  console.info("MP_POINT_SANDBOX_CREATE",JSON.stringify({stage:"provider_success",...checks}));
  try { const verified = safeOrder(order, reference); if (!checks.amount_matches || order.transactions?.payments?.length !== 1) throw new PointApiError(502); return verified; }
  catch { throw new PointApiError(502,"Mercado Pago respondió, pero la orden no pasó la validación de seguridad. No generes otra orden."); }
}
export async function readSandboxOrder(token: string, reference: string, orderId: string) {
  if (!isSandboxOrderId(orderId)) throw new PointApiError(404);
  const result = safeOrder(await pointRequest(token, "/" + encodeURIComponent(orderId)), reference);
  if (result.id !== orderId) throw new PointApiError(404);
  return result;
}
export async function simulateSandboxOrder(token: string, orderId: string, scenario: PointScenario) {
  if (!isSandboxOrderId(orderId)) throw new PointApiError(404);
  await pointRequest(token, "/" + encodeURIComponent(orderId) + "/events", pointEventBody(scenario));
}
