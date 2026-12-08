import test from "node:test";
import assert from "node:assert/strict";
import { confirmedTicketItems, ticketQuantity } from "../lib/confirmedTicket.ts";

const row = (overrides = {}) => ({ id: "a", name: "Nombre registrado", quantity: 2, unit_price: 120, subtotal: 240, sale_unit: "piece", ...overrides });

test("uses persisted names, prices and subtotals, including numeric strings", () => {
  assert.deepEqual(confirmedTicketItems([row({ unit_price: "120.00", subtotal: "240.00", quantity: "2" })], 240, 1), [row()]);
});
test("keeps fractional weights and server rounding", () => {
  const items = confirmedTicketItems([row({ quantity: 0.125, unit_price: 19.99, subtotal: 2.50, sale_unit: "kg" })], 2.50, 1);
  assert.equal(items[0].subtotal, 2.50);
  assert.equal(ticketQuantity(items[0]), "0.125 kg");
});
test("keeps promotion split lines and sums exact cents", () => {
  const items = confirmedTicketItems([row({ quantity: 2, unit_price: 9.66, subtotal: 19.32 }), row({ id: "b", quantity: 1, unit_price: 9.67, subtotal: 9.67 })], 28.99, 2);
  assert.equal(items.length, 2);
});
test("blocks incomplete, inconsistent and invalid tickets", () => {
  assert.throws(() => confirmedTicketItems([], 240, 1));
  assert.throws(() => confirmedTicketItems([row()], 200, 1));
  assert.throws(() => confirmedTicketItems([row(), row()], 480, 2));
  assert.throws(() => confirmedTicketItems([row({ subtotal: null })], 0, 1));
  assert.throws(() => confirmedTicketItems([row()], 240, 2));
});
test("does not invent units for historical sales", () => {
  const items = confirmedTicketItems([row({ sale_unit: null })], 240, 1);
  assert.equal(ticketQuantity(items[0]), "2");
});
