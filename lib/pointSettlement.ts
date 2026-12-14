export type PointAttempt = {
  operation_id: string; terminal_id: string; merchant_id: string; amount: number;
  order_id: string | null; payment_id: string | null;
};

type PointResponse = {
  id?: string; type?: string; external_reference?: string; user_id?: string | number;
  live_mode?: boolean; total_paid_amount?: string; refunded_amount?: string; currency?: string; status?: string; config?: { point?: { terminal_id?: string } };
  transactions?: { payments?: { id?: string; amount?: string; paid_amount?: string; refunded_amount?: string; status?: string; status_detail?: string }[] };
};

export function verifyPointOrder(order: PointResponse, attempt: PointAttempt) {
  const payments = order?.transactions?.payments;
  const payment = payments?.[0];
  if (!order?.id || !/^ORD(?!TST)[A-Z0-9]{26}$/.test(order.id) || order.type !== "point" ||
      order.live_mode === false || /__SBX/i.test(attempt.terminal_id) ||
      (attempt.order_id && order.id !== attempt.order_id) ||
      order.external_reference !== attempt.operation_id || String(order.user_id) !== attempt.merchant_id ||
      order.config?.point?.terminal_id !== attempt.terminal_id || order.currency !== "MXN" ||
      payments?.length !== 1 || !payment?.id || !/^PAY[A-Z0-9]{26}$/.test(payment.id) || (attempt.payment_id && attempt.payment_id !== payment.id) ||
      !/^\d+(\.\d{1,2})?$/.test(payment.amount ?? "") || Number(payment.amount) !== Number(attempt.amount)) {
    throw new Error("La orden no coincide con la operación del POS.");
  }
  const amounts = [order.refunded_amount,payment.refunded_amount].filter(value=>value!=null);
  if(amounts.some(value=>!/^\d+(\.\d{1,2})?$/.test(value!) || Number(value)>Number(attempt.amount)))
    throw new Error("Importe de reembolso Point incorrecto.");
  const full = order.status === "refunded" || payment.status === "refunded";
  const refundAmount = full ? Number(attempt.amount) : Math.max(0,...amounts.map(Number));
  const refund = refundAmount>0;
  const paid = !refund && order.status === "processed" && payment.status === "processed" && payment.status_detail === "accredited";
  const matches = (value:unknown) => typeof value === "string" && /^\d+(\.\d{1,2})?$/.test(value) && Number(value) === Number(attempt.amount);
  if (paid && (!matches(payment.paid_amount) || (order.total_paid_amount != null && !matches(order.total_paid_amount))))
    throw new Error("Importe acreditado incorrecto.");
  const unpaid = !refund && ["failed", "expired", "canceled"].includes(order.status ?? "") && ["failed","expired","canceled"].includes(payment.status ?? "");
  return { refund, refundAmount, order_id: order.id, payment_id: payment.id, outcome: paid ? "paid" : unpaid ? "unpaid" : null };
}
