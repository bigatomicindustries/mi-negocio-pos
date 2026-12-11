export type PointAttempt = {
  operation_id: string; terminal_id: string; merchant_id: string; amount: number;
  order_id: string | null; payment_id: string | null;
};

type PointResponse = {
  id?: string; type?: string; external_reference?: string; user_id?: string | number;
  currency?: string; status?: string; config?: { point?: { terminal_id?: string } };
  transactions?: { payments?: { id?: string; amount?: string; status?: string; status_detail?: string }[] };
};

export function verifyPointOrder(order: PointResponse, attempt: PointAttempt) {
  const payments = order?.transactions?.payments;
  const payment = payments?.[0];
  if (!order?.id || !/^ORD[A-Z0-9]+$/i.test(order.id) || order.type !== "point" ||
      (attempt.order_id && order.id !== attempt.order_id) ||
      order.external_reference !== attempt.operation_id || String(order.user_id) !== attempt.merchant_id ||
      order.config?.point?.terminal_id !== attempt.terminal_id || order.currency !== "MXN" ||
      payments?.length !== 1 || !payment?.id || (attempt.payment_id && attempt.payment_id !== payment.id) ||
      !/^\d+(\.\d{1,2})?$/.test(payment.amount ?? "") || Number(payment.amount) !== Number(attempt.amount)) {
    throw new Error("La orden no coincide con la operación del POS.");
  }
  const paid = order.status === "processed" && payment.status === "processed" && payment.status_detail === "accredited";
  const unpaid = ["failed", "expired", "canceled"].includes(order.status ?? "") && payment.status !== "processed";
  return { order_id: order.id, payment_id: payment.id, outcome: paid ? "paid" : unpaid ? "unpaid" : null };
}
