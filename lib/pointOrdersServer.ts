import "server-only";
import { createHmac } from "node:crypto";
import { VIRTUAL_TERMINAL, pointOrderBody, pointEventBody, type PointScenario, type PointOrder } from "./pointOrders";

export class PointApiError extends Error {
  constructor(public status: number) { super("Mercado Pago no confirmó la solicitud (" + status + ")."); }
}
type ProviderOrder = {
  id?: string; type?: string; external_reference?: string; status?: string; status_detail?: string;
  config?: { point?: { terminal_id?: string } };
  transactions?: { payments?: { id?: string; amount?: string }[] };
};
export async function pointRequest(token: string, path: string, body?: object, idempotencyKey?: string) {
  const response = await fetch("https://api.mercadopago.com/v1/orders" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json",
      ...(idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store", signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new PointApiError(response.status);
  return response.status === 204 ? null : await response.json();
}
export function sandboxReference(token: string, business: string, user: string, operation: string): string {
  return "qa_" + createHmac("sha256", token).update(JSON.stringify(["point-sandbox-v1", business, user, operation])).digest("hex").slice(0, 48);
}
function safeOrder(order: ProviderOrder, reference: string): PointOrder {
  if (!order || !order.id || !/^ORD[A-Z0-9]{26}$/i.test(order.id) ||
      order.type !== "point" || order.external_reference !== reference ||
      order.config?.point?.terminal_id !== VIRTUAL_TERMINAL || !order.status) throw new PointApiError(404);
  const payment = order.transactions?.payments?.[0];
  return { id: order.id, status: order.status, statusDetail: order.status_detail ?? "",
    paymentId: payment?.id ?? null, amount: payment?.amount ?? "" };
}
export async function createSandboxOrder(token: string, reference: string, amount: string) {
  const order = await pointRequest(token, "", pointOrderBody(amount, reference, VIRTUAL_TERMINAL), reference);
  return safeOrder(order, reference);
}
export async function readSandboxOrder(token: string, reference: string, orderId: string) {
  return safeOrder(await pointRequest(token, "/" + orderId), reference);
}
export async function simulateSandboxOrder(token: string, orderId: string, scenario: PointScenario) {
  await pointRequest(token, "/" + orderId + "/events", pointEventBody(scenario));
}
