import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
export function validCheckoutSignature(
  id: string,
  requestId: string | null,
  header: string | null,
  secret: string | undefined,
  now = Date.now(),
) {
  if (!secret || !requestId || !/^\d+$/.test(id) || !header) return false;
  const fields = new Map<string, string>();
  for (const part of header.split(",")) {
    const [key, value] = part.trim().split("=");
    if (!value || fields.has(key)) return false;
    fields.set(key, value);
  }
  const ts = fields.get("ts") ?? "",
    hash = fields.get("v1") ?? "";
  if (!/^(\d{10}|\d{13})$/.test(ts) || !/^[0-9a-f]{64}$/i.test(hash))
    return false;
  const sent = Number(ts) * (ts.length === 10 ? 1000 : 1);
  if (Math.abs(now - sent) > 600000) return false;
  const expected = createHmac("sha256", secret)
    .update("id:" + id + ";request-id:" + requestId + ";ts:" + ts + ";")
    .digest();
  return timingSafeEqual(expected, Buffer.from(hash, "hex"));
}
