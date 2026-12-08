import test from "node:test";
import assert from "node:assert/strict";
import { calcularMovimiento } from "../app/inventario/inventory-rules.ts";
import { calcularTotalCompra, calcularTotalDevolucion } from "../app/compras/purchase-rules.ts";

test("inventory accepts decimal kg and preserves three-digit precision", () => {
  assert.deepEqual(calcularMovimiento(0.1, "kg", "0,2", "entry"), { cantidad: 0.2, delta: 0.2, resultado: 0.3, valido: true });
  assert.equal(calcularMovimiento(3, "piece", "0.5", "exit"), null);
  assert.equal(calcularMovimiento(3, "kg", "0.0001", "entry"), null);
  assert.equal(calcularMovimiento(3, "kg", "0", "entry"), null);
});
test("inventory rejects negative resulting stock and accepts exact depletion", () => {
  assert.equal(calcularMovimiento(2, "piece", "3", "exit").valido, false);
  assert.deepEqual(calcularMovimiento(2, "piece", "2", "exit"), { cantidad: 2, delta: -2, resultado: 0, valido: true });
});
test("purchase totals retain numeric conversion and return quantities", () => {
  assert.equal(calcularTotalCompra([{ quantity: 3, unit_cost: "12.50" }, { quantity: 2, unit_cost: 4 }]), 45.5);
  assert.equal(calcularTotalCompra([]), 0);
  assert.equal(calcularTotalDevolucion([{ quantity_to_return: 2, unit_cost: 12.5, quantity_purchased: 5 }]), 25);
  assert.equal(calcularTotalDevolucion([]), 0);
});
