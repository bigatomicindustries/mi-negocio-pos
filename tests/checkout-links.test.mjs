import test from "node:test";
import assert from "node:assert/strict";
import QRCode from "qrcode";
import {
  checkoutPhone,
  checkoutUrl,
  checkoutWhatsApp,
} from "../lib/checkoutShare.ts";
const url = "https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=abc";
test("MX local and international WhatsApp numbers", () => {
  assert.equal(checkoutPhone("55 1234-5678"), "525512345678");
  assert.equal(checkoutPhone("+1 (202) 555-0155"), "12025550155");
  assert.equal(checkoutPhone(""), "");
  for (const raw of ["invalid", "123", "+52001"])
    assert.throws(() => checkoutPhone(raw));
});
test("WhatsApp preserves MXN, customer reference and provider link", () => {
  const message = new URL(
    checkoutWhatsApp("", "Café & Pan", "2 × Café", 50, "ref-1", url),
  );
  assert.equal(message.origin, "https://wa.me");
  assert.equal(message.pathname, "/");
  for (const value of [
    "Café & Pan",
    "2 × Café",
    "50.00 MXN",
    "ref-1",
    url,
    "\n",
  ])
    assert.ok(message.searchParams.get("text").includes(value));
});
test("QR is generated locally from a validated URL", async () => {
  assert.match(
    await QRCode.toDataURL(checkoutUrl(url)),
    /^data:image\/png;base64,/,
  );
  for (const bad of [
    "http://www.mercadopago.com.mx",
    "https://www.mercadopago.com.mx.example.com",
    "https://evil.test@www.mercadopago.com.mx",
  ])
    assert.throws(() => checkoutUrl(bad));
});

test("webhook binds the resource, delivery identifier and timestamp", async () => {
  const { createHmac } = await import("node:crypto");
  const { validCheckoutSignature } =
    await import("../lib/checkoutSignature.ts");
  const now = 1704908010000,
    ts = now / 1000;
  const hash = createHmac("sha256", "fixture")
    .update("id:123;request-id:delivery;ts:" + ts + ";")
    .digest("hex");
  const sig = "ts=" + ts + ",v1=" + hash;
  assert.ok(validCheckoutSignature("123", "delivery", sig, "fixture", now));
  for (const [id, delivery, value, key, time] of [
    ["124", "delivery", sig, "fixture", now],
    ["123", "other", sig, "fixture", now],
    ["123", "delivery", sig, "wrong", now],
    ["123", "delivery", sig, "fixture", now + 700000],
    ["123", "delivery", sig + ",v1=" + hash, "fixture", now],
  ])
    assert.equal(validCheckoutSignature(id, delivery, value, key, time), false);
});

test("DEV reconciliation binds the sandbox payment and merchant order to the preference", async () => {
  const {verifiedCheckoutPayment} = await import("../lib/verifiedCheckoutPayment.ts");
  const payment = {id: 9, live_mode:false, external_reference:"request",date_last_updated:"2026-12-10T12:00:00Z",
    status:"approved",currency_id:"MXN",collector_id:3732279320,transaction_amount:15,order:{id:11}};
  const order={preference_id:"pref",external_reference:"request",payments:[{id:9}]};
  const check=(p,o)=>verifiedCheckoutPayment("request","9","pref",false,async path=>path==="/v1/payments/9"?p:o);
  assert.equal((await check(payment,order)).p_amount,15);
  await assert.rejects(check({...payment,live_mode:true},order));
  await assert.rejects(check(payment,{...order,preference_id:"other"}));
  await assert.rejects(check(payment,{...order,payments:[]}));
});


test("preference timestamps use milliseconds and explicit UTC offset", async () => {
  const {checkoutPreferenceDate} = await import("../lib/checkoutPreferenceDate.ts");
  assert.equal(checkoutPreferenceDate("2026-12-11T18:51:14.649574+00:00"), "2026-12-11T18:51:14.649+00:00");
  assert.equal(checkoutPreferenceDate("2026-12-11T12:51:14.649-06:00"), "2026-12-11T18:51:14.649+00:00");
  assert.throws(() => checkoutPreferenceDate("invalid"));
});


test("preference window starts safely in the past without extending expiry", async () => {
  const {checkoutPreferenceWindow} = await import("../lib/checkoutPreferenceDate.ts");
  const now = Date.parse("2026-12-11T20:40:00.000Z");
  const expires = "2026-12-12T20:40:00.000Z";
  for (const created of ["2026-12-11T20:39:59.000Z","2026-12-11T20:40:01.000Z"]) {
    const w = checkoutPreferenceWindow(created, expires, now);
    assert.equal(w.expires,true);
    assert.ok(Date.parse(w.expiration_date_from) <= now-60000);
    assert.equal(Date.parse(w.expiration_date_to),Date.parse(expires));
  }
  assert.throws(()=>checkoutPreferenceWindow("invalid",expires,now));
  assert.throws(()=>checkoutPreferenceWindow("2026-12-11T20:00:00Z","2026-12-11T20:30:00Z",now));
});


test("direct APP_USR test-seller reconciliation still requires exact mode and order binding", async () => {
  const {verifiedCheckoutPayment} = await import("../lib/verifiedCheckoutPayment.ts");
  const payment = {id:9,live_mode:true,external_reference:"request",date_last_updated:"2026-12-11T21:39:00Z",status:"approved",currency_id:"MXN",collector_id:3732279320,transaction_amount:20,order:{id:11}};
  const order={preference_id:"pref",external_reference:"request",payments:[{id:9}]};
  const check=(p,o)=>verifiedCheckoutPayment("request","9","pref",true,async path=>path==="/v1/payments/9"?p:o);
  assert.equal((await check(payment,order)).p_amount,20);
  await assert.rejects(check({...payment,live_mode:false},order));
  await assert.rejects(check({...payment,external_reference:"wrong"},order));
  await assert.rejects(check(payment,{...order,preference_id:"wrong"}));
  await assert.rejects(check(payment,{...order,payments:[]}));
});

test("POS-002: confirmed partial refund and chargeback detail reach reconciliation",async()=>{
 const {verifiedCheckoutPayment}=await import("../lib/verifiedCheckoutPayment.ts");
 const payment={id:9,live_mode:false,external_reference:"request",date_last_updated:"2026-12-10T12:00:00Z",status:"approved",status_detail:"partially_refunded",transaction_amount:15,transaction_amount_refunded:4,currency_id:"MXN",collector_id:123,order:{id:11}};
 const args=await verifiedCheckoutPayment("request","9","pref",false,async path=>path.startsWith("/v1/payments/")?payment:{preference_id:"pref",external_reference:"request",payments:[{id:9}]});
 assert.equal(args.p_refunded,4);assert.equal(args.p_detail,"partially_refunded");assert.equal(args.p_state,"approved");
});
