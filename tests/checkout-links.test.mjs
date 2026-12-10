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
