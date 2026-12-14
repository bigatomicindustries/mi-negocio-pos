type ProviderPayment = {
  id?: string | number; live_mode?: boolean; external_reference?: string;
  date_last_updated?: string; status?: string; status_detail?: string; transaction_amount?: number;
  order?: {id?: string | number}; preference_id?: string;
  payments?: {id: string | number}[]; transaction_amount_refunded?: number;
  currency_id?: string; collector_id?: string | number; date_approved?: string;
};

export async function verifiedCheckoutPayment(
  id: string, paymentId: string, preferenceId: string | null, live: boolean,
  readProvider: (path: string) => Promise<ProviderPayment>,
) {
  const payment = await readProvider(
    "/v1/payments/" + encodeURIComponent(paymentId),
  );
  if (
    !payment ||
    String(payment.id) !== paymentId ||
    payment.live_mode !== live ||
    payment.external_reference !== id ||
    !payment.date_last_updated ||
    !payment.status ||
    !payment.currency_id || payment.collector_id == null ||
    !Number.isFinite(payment.transaction_amount)
  )
    throw new Error("La referencia del pago no coincide.");
  if (!payment.order?.id || !preferenceId)
    throw new Error("La preferencia está pendiente de conciliación.");
  const order = await readProvider(
    "/merchant_orders/" + encodeURIComponent(String(payment.order.id)),
  );
  if (
    String(order.preference_id) !== preferenceId ||
    order.external_reference !== id ||
    !order.payments?.some((p: { id: unknown }) => String(p.id) === paymentId)
  )
    throw new Error("El pago pertenece a otra preferencia.");
  return {
    p_request: id,
    p_id: paymentId,
    p_state: payment.status,
    p_detail: payment.status_detail ?? "",
    p_refunded: payment.transaction_amount_refunded ?? 0,
    p_updated: payment.date_last_updated,
    p_amount: payment.transaction_amount,
    p_currency: payment.currency_id,
    p_collector: String(payment.collector_id),
    p_paid: payment.date_approved ?? null,
  };
}
