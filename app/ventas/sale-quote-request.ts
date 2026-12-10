export const SALE_QUOTE_DEBOUNCE_MS = 250;

export type SaleQuoteRequest = {
  p_branch_id: string;
  p_items: { product_id: string; quantity: number }[];
  p_manual_kind: "percent" | "fixed" | null;
  p_manual_value: number | null;
};

// Preserve item order exactly as sent by checkout. Ignore presentation-only
// properties, but distinguish branch, quantities, discount and explicit retry.
export function saleQuoteKey(
  branchId: string | undefined,
  cart: readonly { id: string; quantity: number }[],
  manualKind: SaleQuoteRequest["p_manual_kind"],
  manualValue: SaleQuoteRequest["p_manual_value"],
  manualInvalid: boolean,
  retry: number
): string | null {
  if (!branchId || !cart.length || manualInvalid) return null;
  const args: SaleQuoteRequest = {
    p_branch_id: branchId,
    p_items: cart.map(item => ({ product_id: item.id, quantity: item.quantity })),
    p_manual_kind: manualKind,
    p_manual_value: manualValue,
  };
  return JSON.stringify([args, retry]);
}

// Cleanup cancels the timer and asks the transport to abort an in-flight read.
// Even when abort is unavailable or ignored, obsolete results cannot publish.
export function scheduleSaleQuote<T>(
  request: (signal?: AbortSignal) => Promise<T>,
  onSuccess: (value: T) => void,
  onError: (error: unknown) => void,
  delay = SALE_QUOTE_DEBOUNCE_MS
): () => void {
  let cancelled = false;
  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  const timer = setTimeout(async () => {
    if (cancelled) return;
    let value: T;
    try {
      value = await request(controller?.signal);
    } catch (error) {
      if (!cancelled) onError(error);
      return;
    }
    if (!cancelled) onSuccess(value);
  }, delay);
  return () => {
    cancelled = true;
    clearTimeout(timer);
    controller?.abort();
  };
}
