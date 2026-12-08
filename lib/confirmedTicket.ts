export type ConfirmedTicketItem = {
  id: string;
  name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  sale_unit: "piece" | "kg" | null;
};

function numeric(value: unknown): number {
  if ((typeof value !== "number" && typeof value !== "string") ||
      (typeof value === "string" && !value.trim()) || !Number.isFinite(Number(value))) {
    throw new Error("Importe o cantidad de ticket inválido");
  }
  return Number(value);
}

// Only persisted sale_items are accepted; the quote is used solely to check completeness.
export function confirmedTicketItems(rows: unknown, total: unknown, expectedCount: number): ConfirmedTicketItem[] {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length !== expectedCount) {
    throw new Error("Detalle de venta incompleto");
  }
  const ids = new Set<string>();
  const items: ConfirmedTicketItem[] = rows.map((row) => {
    if (!row || typeof row.id !== "string" || !row.id || ids.has(row.id) ||
        typeof row.name !== "string" || !row.name.trim() ||
        (row.sale_unit !== null && row.sale_unit !== "piece" && row.sale_unit !== "kg")) {
      throw new Error("Partida de venta inválida");
    }
    ids.add(row.id);
    const quantity = numeric(row.quantity);
    const unit_price = numeric(row.unit_price);
    const subtotal = numeric(row.subtotal);
    if (quantity <= 0 || unit_price < 0 || subtotal < 0) throw new Error("Partida de venta inválida");
    return { id: row.id, name: row.name, quantity, unit_price, subtotal, sale_unit: row.sale_unit };
  });
  const cents = items.reduce((sum, item) => sum + Math.round(item.subtotal * 100), 0);
  const totalCents = Math.round(numeric(total) * 100);
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(totalCents) || cents !== totalCents) {
    throw new Error("Los importes registrados no coinciden con el total de la venta");
  }
  return items;
}

export function ticketQuantity(item: Pick<ConfirmedTicketItem, "quantity" | "sale_unit">): string {
  if (item.sale_unit === "kg") return `${Number(item.quantity).toFixed(3)} kg`;
  if (item.sale_unit === "piece") return `${item.quantity} ${item.quantity === 1 ? "pieza" : "piezas"}`;
  return String(item.quantity);
}
