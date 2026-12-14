// Pure helpers shared by the Point lab and future production adapter.
export const VIRTUAL_TERMINAL = "NEWLAND_N950__SBX0000001";
// Sandbox IDs may include the documented TST prefix in addition to the ORD prefix.
export function isSandboxOrderId(value: unknown): value is string {
  return typeof value === "string" && /^(?:ORD|ORDTST)[A-Z0-9]{26}$/.test(value) && value === value.trim();
}
export const pointScenarios = ["processed", "failed", "canceled", "action_required", "refunded", "expired"] as const;
export type PointScenario = typeof pointScenarios[number];
export type PointOrder = { id: string; status: string; statusDetail: string; paymentId: string | null; amount: string; verifiedSandboxPayment?: boolean };
export const statusLabels: Record<string, string> = {
  created: "Esperando terminal", at_terminal: "Esperando tarjeta", processed: "Pago aprobado",
  failed: "Pago rechazado", canceled: "Cancelado", expired: "Expirado",
  action_required: "Requiere confirmación", waiting_capture: "Esperando captura", refunded: "Reembolsado"
};
export function normalizePointAmount(value: unknown): string {
  if (typeof value !== "string" || !/^\d{1,5}(\.\d{1,2})?$/.test(value)) throw new Error("Importe inválido.");
  const cents = Math.round(Number(value) * 100);
  if (cents < 100 || cents > 1000000) throw new Error("Usa un importe de $1 a $10,000 MXN.");
  return (cents / 100).toFixed(2);
}
export function pointOrderBody(amount: string, reference: string, terminalId: string) {
  return {
    type: "point", external_reference: reference, expiration_time: "PT15M",
    transactions: { payments: [{ amount }] },
    config: { point: { terminal_id: terminalId, print_on_terminal: "no_ticket" } },
    description: "Mi Negocio POS"
  };
}
export function canSimulate(status: string, scenario: PointScenario): boolean {
  if (scenario === "refunded") return status === "processed";
  if (status === "action_required") return scenario === "processed" || scenario === "failed";
  return status === "created" || status === "at_terminal";
}
export function pointEventBody(scenario: PointScenario) {
  if (scenario === "processed" || scenario === "failed") return {
    status: scenario, payment_method_type: "credit_card", payment_method_id: "visa", installments: 1,
    status_detail: scenario === "processed" ? "accredited" : "insufficient_amount"
  };
  return { status: scenario };
}
export function isPointScenario(value: unknown): value is PointScenario {
  return typeof value === "string" && pointScenarios.some(s => s === value);
}

// A QA receipt is never a sale or a production payment confirmation.
export function sandboxReceiptMatches(order: PointOrder | null, expected: string): boolean {
  if (!order || !order.verifiedSandboxPayment || !/^ORDTST[A-Z0-9]{26}$/.test(order.id) ||
      order.status !== "processed" || !/^PAY[A-Z0-9]{26}$/.test(order.paymentId ?? "")) return false;
  try { return normalizePointAmount(order.amount) === normalizePointAmount(expected); }
  catch { return false; }
}
