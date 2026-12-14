import test from "node:test";
import assert from "node:assert/strict";
import { normalizePointAmount, pointOrderBody, pointEventBody, canSimulate, VIRTUAL_TERMINAL, isSandboxOrderId, isPointScenario } from "../lib/pointOrders.ts";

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

import { verifyPointOrder } from "../lib/pointSettlement.ts";
test("Point credits only the matching merchant, order, device, currency and payment", () => {
  const attempt = {operation_id:"test-op", merchant_id:"123", terminal_id:"terminal", amount:15, order_id:"ORD"+"A".repeat(26), payment_id:"PAY"+"B".repeat(26)};
  const payment = {id:"PAY"+"B".repeat(26),amount:"15.00",paid_amount:"15.00",status:"processed",status_detail:"accredited"};
  const order = {id:"ORD"+"A".repeat(26),type:"point",user_id:123,external_reference:"test-op",config:{point:{terminal_id:"terminal"}},
    currency:"MXN",status:"processed",transactions:{payments:[payment]}};
  assert.equal(verifyPointOrder(order,attempt).outcome,"paid");
  for (const change of [{live_mode:false},{id:"ORDTST"+"A".repeat(26)},{total_paid_amount:"9.99"},
    {transactions:{payments:[{...payment,paid_amount:"14.99"}]}},{currency:"USD"},{user_id:456},{id:"ORD2"},{external_reference:"other"},{config:{}},
    {transactions:{payments:[{...payment,amount:"150"}]}},{transactions:{payments:[payment,payment]}}])
    assert.throws(()=>verifyPointOrder({...order,...change},attempt));
  for(const updated of [{...order,status:"refunded"},{...order,transactions:{payments:[{...payment,refunded_amount:"1.00"}]}}]) {
    const result=verifyPointOrder(updated,attempt);
    assert.equal(result.refund,true);
    assert.equal(result.outcome,null);
  }
  assert.equal(verifyPointOrder({...order,status:"at_terminal"},attempt).outcome,null);
  assert.equal(verifyPointOrder({...order,status:"failed",transactions:{payments:[{...payment,status:"failed"}]}},attempt).outcome,"unpaid");
});


test("Point sandbox recognizes standard and test IDs without accepting arbitrary paths", () => {
  const suffix = "01JY0PGGPZ4DBV73E2PXRBCQ84";
  assert.equal(isSandboxOrderId("ORD"+suffix),true);
  assert.equal(isSandboxOrderId("ORDTST"+suffix),true);
  for (const id of ["ORD", "ORDTST"+suffix+"/events", "ORD"+suffix+"\n", "ORDTST"+suffix.slice(1), "LOCAL-"+suffix, 123, null]) assert.equal(isSandboxOrderId(id),false);
});

import { sandboxReceiptMatches } from "../lib/pointOrders.ts";
test("QA receipt needs accredited API payment, test ID and the exact cart total",()=>{
 const order={id:"ORDTST01JY0PGGPZ4DBV73E2PXRBCQ84",paymentId:"PAY01JY0PGGPZ4DBV73E2Q0DQZQCJ",status:"processed",statusDetail:"accredited",amount:"20.00",verifiedSandboxPayment:true};
 assert.equal(sandboxReceiptMatches(order,"20"),true);
 for(const change of [{verifiedSandboxPayment:false},{status:"failed"},{status:"refunded"},{id:"ORD01JY0PGGPZ4DBV73E2PXRBCQ84"},{paymentId:null},{amount:"25.00"}]) assert.equal(sandboxReceiptMatches({...order,...change},"20"),false);
 assert.equal(sandboxReceiptMatches(null,"20"),false);
});

import { matchesMerchant, enabledForBusiness, paymentEnvironment } from "../lib/mpEnvironment.ts";
test("production, Preview and per-business activation are independent",()=>{
  const prod="https://jfprzmxwrkbufsbqwvnc.supabase.co", dev="https://pablbrladwjuczhazsms.supabase.co";
  assert.equal(paymentEnvironment("production",prod+"/"),"production");
  assert.equal(paymentEnvironment("preview",dev),"preview");
  for(const url of [dev,prod+".invalid",prod+"/fake",prod+"//"]) assert.equal(paymentEnvironment("production",url),null);
  assert.equal(paymentEnvironment("preview",prod),null);
  const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222";
  assert.equal(enabledForBusiness(a,undefined),false);
  assert.equal(enabledForBusiness(a,b),false);
  assert.equal(enabledForBusiness(a,b+", "+a),true);
  const account={id:123,site_id:"MLM",tags:["test_user"]};
  assert.equal(matchesMerchant(account,"123","preview"),true);
  assert.equal(matchesMerchant(account,"123","production"),false);
  assert.equal(matchesMerchant({...account,tags:[]},"123","production"),true);
  assert.equal(matchesMerchant({...account,tags:[]},"123","preview"),false);
  assert.equal(matchesMerchant(account,"234","preview"),false);
});
