import test from "node:test";
import assert from "node:assert/strict";
import { canAccess, deviceLimit, planLabel, moduleForPath } from "../lib/pos-access.ts";
test("tiers and legacy slugs", () => {
  for (const [slug,limit] of [["basic-v1",1],["free",1],["pro",3],["business-v1",10]]) assert.equal(deviceLimit(slug),limit);
  assert.equal(deviceLimit("unknown"),0);
  assert.equal(planLabel("pro-v1"),"Plan Pro");
});
test("plan and roles intersect, unknown plan fails closed for restricted features", () => {
  for (const slug of ["basic","basic-v1","pro","pro-v1"]) {
    assert.equal(canAccess("transfers",slug,"admin"),false);
    assert.equal(canAccess("branches",slug,"admin"),false);
    assert.equal(canAccess("branchSelector",slug,"admin"),false);
  }
  assert.equal(canAccess("employees","basic-v1","admin"),false);
  assert.equal(canAccess("employees","pro-v1","admin"),true);
  assert.equal(canAccess("employees","business-v1","manager"),false);
  assert.equal(canAccess("transfers","business","admin"),true);
  assert.equal(canAccess("transfers","business","cashier"),false);
  assert.equal(canAccess("settings","business","manager"),true);
  assert.equal(canAccess("settings","business","cashier"),false);
  assert.equal(canAccess("plan","basic","admin"),true);
  assert.equal(canAccess("transfers",null,"admin"),false);
  assert.equal(moduleForPath("/transferencias/nueva"),"transfers");
  assert.equal(moduleForPath("/configuracion/pagos"),"payments");
  assert.equal(moduleForPath("/crm"),undefined);
});

test("Mercado Pago integrations are restricted to administrators on every plan", () => {
  for (const tier of ["basic","pro","business"]) {
    assert.equal(canAccess("integrations",tier,"admin"),true);
    assert.equal(canAccess("integrations",tier,"manager"),false);
    assert.equal(canAccess("integrations",tier,"cashier"),false);
  }
  assert.equal(moduleForPath("/integraciones"),"integrations");
});

test("Reportes: administrators and managers only, all plans", () => {
  for (const tier of ["basic","pro","business"]) {
    assert.equal(canAccess("reports",tier,"admin"),true);
    assert.equal(canAccess("reports",tier,"manager"),true);
    assert.equal(canAccess("reports",tier,"cashier"),false);
  }
  assert.equal(canAccess("reports","business",null),false);
  assert.equal(moduleForPath("/reportes"),"reports");
});
