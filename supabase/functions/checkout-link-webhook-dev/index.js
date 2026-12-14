import { createClient } from "npm:@supabase/supabase-js@2.117.1";
import { validCheckoutSignature } from "../../../lib/checkoutSignature.ts";
import { verifiedCheckoutPayment } from "../../../lib/verifiedCheckoutPayment.ts";

const database = "https://pablbrladwjuczhazsms.supabase.co";
const testSeller = "3732279320";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async request => {
  if (request.method !== "POST") return new Response(null, {status: 405});
  if (Deno.env.get("SUPABASE_URL") !== database) return new Response(null, {status: 503});
  const query = new URL(request.url).searchParams;
  const id = query.get("request") ?? "", payment = query.get("data.id") ?? "";
  if (!uuid.test(id) || !/^\d+$/.test(payment) || query.get("type") !== "payment") {
    return new Response(null, {status: 401});
  }
  // Authenticate before any database or provider lookup. Two independent keys,
  // and later require the key corresponding to the request's credential source.
  const delivery = request.headers.get("x-request-id"), signature = request.headers.get("x-signature");
  const directSecret = Deno.env.get("MP_LINK_DEV_WEBHOOK_SECRET");
  const directValid = validCheckoutSignature(payment, delivery, signature, directSecret);
  const oauthValid = validCheckoutSignature(payment, delivery, signature, Deno.env.get("MP_LINK_WEBHOOK_SECRET"));
  if (!directValid && !oauthValid) {
    console.warn("MP_LINK_DEV_SIGNATURE", JSON.stringify({reason:"invalid_signature",
      direct_secret_configured:!!directSecret, has_delivery:!!delivery, has_signature:!!signature}));
    return new Response(null, {status: 401});
  }

  try {
    const db = createClient(database, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: {persistSession: false, autoRefreshToken: false},
    });
    const {data:record, error} = await db.from("pos_payment_requests")
      .select("business_id,collector_id,preference_id").eq("id",id).eq("collector_id",testSeller).maybeSingle();
    if (error) throw error;
    if (!record) return new Response(null,{status:404});
    const direct = record.business_id === "d59fe01d-6c51-45b2-9595-02fb7ea539e4";
    if (direct ? !directValid : !oauthValid) {
      console.warn("MP_LINK_DEV_SIGNATURE",JSON.stringify({reason:"credential_source_mismatch",direct}));
      return new Response(null,{status:401});
    }
    const {data:connection,error:connectionError} = await db.from("mercadopago_connections")
      .select("access_token").eq("business_id",record.business_id).eq("mercadopago_user_id",testSeller).single();
    if (connectionError) throw connectionError;
    // Match the isolated Checkout Pro credential used by Tienda Demo in Preview.
    const token = record.business_id === "d59fe01d-6c51-45b2-9595-02fb7ea539e4"
      ? Deno.env.get("MP_LINK_DEV_ACCESS_TOKEN") : connection.access_token;
    if (!token?.startsWith("APP_USR-")) return new Response(null,{status:503});

    async function readProvider(path) {
      const result = await fetch("https://api.mercadopago.com"+path,{
        headers:{Authorization:"Bearer "+token}, redirect:"error",signal:AbortSignal.timeout(12000),
      });
      if (!result.ok) throw new Error("Provider unavailable");
      return result.json();
    }
    const seller = await readProvider("/users/me");
    if (String(seller.id)!==testSeller || seller.site_id!=="MLM" || !seller.tags?.includes("test_user")) {
      return new Response(null,{status:409});
    }
    // The direct APP_USR test-seller flow reports live_mode:true.
    // Seller identity and signed webhook are checked above; all reconciliation checks remain.
    const expectedLiveMode = record.business_id === "d59fe01d-6c51-45b2-9595-02fb7ea539e4";
    const args = await verifiedCheckoutPayment(id,payment,record.preference_id,expectedLiveMode,readProvider);
    const {error:saveError} = await db.rpc("record_checkout_payment",args);
    if (saveError) throw saveError;
    console.info("MP_LINK_DEV_SIGNATURE",JSON.stringify({result:"reconciled",direct}));
    return new Response(null,{status:200});
  } catch {
    return new Response(null,{status:503});
  }
});
