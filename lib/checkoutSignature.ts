import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
export function checkoutSignatureResult(
  id: string,
  requestId: string | null,
  header: string | null,
  secret: string | undefined,
  now = Date.now(),
) {
  if (!secret) return "missing_secret";
  if (!requestId) return "missing_request_id";
  if (!/^\d+$/.test(id)) return "invalid_data_id";
  if (!header) return "missing_signature";
  const fields = new Map<string, string>();
  for (const part of header.split(",")) {
    const [key, value] = part.trim().split("=");
    if (!value || fields.has(key)) return "malformed_signature";
    fields.set(key, value);
  }
  const ts = fields.get("ts") ?? "",
    hash = fields.get("v1") ?? "";
  if (!/^(\d{10}|\d{13})$/.test(ts) || !/^[0-9a-f]{64}$/i.test(hash))
    return "malformed_signature";
  const sent = Number(ts) * (ts.length === 10 ? 1000 : 1);
  if (Math.abs(now - sent) > 600000) return "timestamp_outside_window";
  const expected = createHmac("sha256", secret)
    .update("id:" + id + ";request-id:" + requestId + ";ts:" + ts + ";")
    .digest();
  return timingSafeEqual(expected, Buffer.from(hash, "hex")) ? "verified" : "signature_mismatch";
}

// Keep the existing boolean contract and signature checks unchanged.
export function validCheckoutSignature(id: string, requestId: string | null, header: string | null, secret: string | undefined, now = Date.now()) {
  return checkoutSignatureResult(id, requestId, header, secret, now) === "verified";
}
