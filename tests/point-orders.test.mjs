import test from "node:test";
import assert from "node:assert/strict";
import { normalizePointAmount, pointOrderBody, pointEventBody, canSimulate, VIRTUAL_TERMINAL, isPointScenario } from "../lib/pointOrders.ts";

test("Point amounts are bounded and precise", () => {
  assert.equal(normalizePointAmount("350.5"), "350.50");
  for (const amount of ["0", "-1", "1e2", "1.001", "10000.01", "NaN", 50]) {
    assert.throws(() => normalizePointAmount(amount));
  }
});
test("Point request uses decimal amount and assigned terminal", () => {
  const body = pointOrderBody("350.00", "qa_reference", VIRTUAL_TERMINAL);
  assert.equal(body.type, "point");
  assert.equal(body.external_reference, "qa_reference");
  assert.equal(body.transactions.payments[0].amount, "350.00");
  assert.equal(body.config.point.terminal_id, "NEWLAND_N950__SBX0000001");
});
test("only allowed sandbox transitions and event payloads", () => {
  assert.equal(canSimulate("created", "processed"), true);
  assert.equal(canSimulate("created", "refunded"), false);
  assert.equal(canSimulate("created", "expired"), true);
  assert.equal(canSimulate("expired", "processed"), false);
  assert.equal(canSimulate("processed", "refunded"), true);
  assert.equal(canSimulate("processed", "processed"), false);
  assert.equal(canSimulate("failed", "processed"), false);
  assert.equal(isPointScenario("arbitrary"), false);
  assert.deepEqual(pointEventBody("canceled"), { status: "canceled" });
  assert.equal(pointEventBody("failed").status_detail, "insufficient_amount");
});
