// Read-only diagnostic: never settles a sale or writes to a database.
const states = new Set(["created","at_terminal","processed","failed","canceled","expired","action_required","refunded"]);
const terminal = "NEWLAND_N950__SBX0000001";
const validId = id => typeof id === "string" && /^ORDTST[A-Z0-9]{26}$/.test(id) && id === id.trim();
const response = status => new Response(null, {status});
async function signed(id, signature, requestId, secret) {
  if (!signature) return "missing_signature";
  if (!requestId || requestId.length > 200 || /[;\r\n]/.test(requestId)) return "invalid_request_id";
  if (!secret) return "missing_secret";
  const pieces = signature.split(",").map(s => s.split("=").map(v=>v.trim()));
  const timestamps = pieces.filter(([k])=>k==="ts");
  const signatures = pieces.filter(([k])=>k==="v1");
  if (timestamps.length !== 1 || signatures.length !== 1) return "malformed_signature";
  const ts = timestamps[0][1], hex = signatures[0][1];
  if (!/^\d{1,16}$/.test(ts ?? "") || !/^[a-f0-9]{64}$/i.test(hex ?? "")) return "malformed_signature";
  const key = await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const bytes = Uint8Array.from(hex.match(/../g), x => parseInt(x,16));
  // Current SDK signs the exact query value. Older integrations documented
  // lowercase alphanumeric IDs; both candidates identify the same sandbox order.
  for (const candidate of new Set([id, id.toLowerCase()])) {
    if (await crypto.subtle.verify("HMAC",key,bytes,new TextEncoder().encode("id:"+candidate+";request-id:"+requestId+";ts:"+ts+";"))) return candidate === id ? "verified_exact" : "verified_lowercase";
  }
  return "signature_mismatch";
}
export async function handlePointSandboxWebhook(req,{projectUrl,secret,token,read=fetch,log=console.info}) {
  if (req.method !== "POST") return response(405);
  if (projectUrl !== "https://pablbrladwjuczhazsms.supabase.co" || !secret || !token?.startsWith("APP_USR-")) return response(503);
  const params = new URL(req.url).searchParams;
  const ids = params.getAll("data.id");
  const id = ids[0]?.toUpperCase();
  if (ids.length !== 1 || !validId(id) || params.get("type") !== "order") return response(400);
  const signatureResult = await signed(ids[0],req.headers.get("x-signature"),req.headers.get("x-request-id"),secret);
  if (!["verified_exact","verified_lowercase"].includes(signatureResult)) {
    log("MP_POINT_SANDBOX_WEBHOOK",JSON.stringify({result:"invalid_signature",reason:signatureResult}));
    return response(401);
  }
  const body = await req.json().catch(()=>null);
  if (body?.type !== "order" || typeof body?.data?.id !== "string" || body.data.id.toUpperCase() !== id) return response(400);
  try {
    const remote = await read("https://api.mercadopago.com/v1/orders/"+encodeURIComponent(id),{
      headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(12000)
    });
    if (!remote.ok) {
      log("MP_POINT_SANDBOX_WEBHOOK",JSON.stringify({result:"provider_read_failed",http_status:remote.status}));
      return response(503);
    }
    const order = await remote.json();
    const payments = order?.transactions?.payments;
    const amount = payments?.[0]?.amount;
    if (order?.id !== id || order.type !== "point" || order.config?.point?.terminal_id !== terminal ||
        !/^qa_[a-f0-9]{48}$/.test(order.external_reference ?? "") || !states.has(order.status) ||
        !Array.isArray(payments) || payments.length !== 1 || typeof amount !== "string" ||
        !/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount)<1 || Number(amount)>10000) {
      log("MP_POINT_SANDBOX_WEBHOOK",JSON.stringify({result:"order_mismatch"}));
      return response(409);
    }
    log("MP_POINT_SANDBOX_WEBHOOK",JSON.stringify({result:"verified",signature_mode:signatureResult,order_id:id,status:order.status,amount,
      event:typeof body.action==="string" && /^order\.[a-z_]{1,40}$/.test(body.action) ? body.action : "unknown"}));
    return response(200);
  } catch {
    log("MP_POINT_SANDBOX_WEBHOOK",JSON.stringify({result:"provider_unavailable"}));
    return response(503);
  }
}
