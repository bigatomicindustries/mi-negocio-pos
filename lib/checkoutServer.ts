import { paymentEnvironment } from "./mpEnvironment";
import { verifiedCheckoutPayment } from "./verifiedCheckoutPayment";
import { recoverCheckoutPreference } from "./checkoutPreferenceRecovery";
import { checkoutUrl } from "./checkoutShare";
import "server-only";
import { supabaseAdmin } from "./supabaseAdmin";
import { createSupabaseUserClient } from "./supabaseUser";
import { LinkError, uuid } from "./pointLinkServer";
import { sellerToken as merchantToken } from "./merchantTokenServer";

export function checkoutOrigin() {
  const env = paymentEnvironment();
  if (env === "production") return "https://pos.mybusiness.mx";
  if (
    env === "preview" &&
    process.env.VERCEL_BRANCH_URL &&
    /^[a-z0-9-]+\.vercel\.app$/.test(process.env.VERCEL_BRANCH_URL)
  )
    return "https://" + process.env.VERCEL_BRANCH_URL;
  throw new LinkError(503, "Entorno de cobro sin configurar.");
}
export function checkoutUser(request: Request) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) throw new LinkError(401, "Inicia sesión nuevamente.");
  return createSupabaseUserClient(token);
}
export async function authorizedRequest(request: Request, id: string) {
  if (!uuid.test(id)) throw new LinkError(400, "Referencia inválida.");
  const { data, error } = await checkoutUser(request)
    .from("pos_payment_requests")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) throw new LinkError(404, "Solicitud no disponible.");
  return checkoutRecord(id);
}
export async function checkoutRecord(id: string) {
  const { data, error } = await supabaseAdmin
    .from("pos_payment_requests")
    .select("*")
    .eq("id", id)
    .single();
  if (error || !data) throw new LinkError(404, "Solicitud no disponible.");
  return data;
}
export async function sellerToken(business:string, collector:string) {
  checkoutOrigin();
  // Isolated end-to-end test of Checkout Pro, not a substitute for production OAuth.
  if (process.env.VERCEL_ENV === "preview" &&
      process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pablbrladwjuczhazsms.supabase.co" &&
      business === "d59fe01d-6c51-45b2-9595-02fb7ea539e4" && collector === "3732279320") {
    const token = process.env.MP_LINK_DEV_ACCESS_TOKEN;
    if (!token?.startsWith("APP_USR-"))
      throw new LinkError(503, "Falta configurar el Access Token directo de prueba de Tienda Demo.");
    const {data:connection,error} = await supabaseAdmin.from("mercadopago_connections")
      .select("mercadopago_user_id").eq("business_id",business).eq("mercadopago_user_id",collector).maybeSingle();
    if (error || !connection) throw new LinkError(409,"Vincula primero al vendedor de prueba.");
    const account = await provider("/users/me",token);
    if (String(account.id)!==collector || account.site_id!=="MLM" || !Array.isArray(account.tags) || !account.tags.includes("test_user"))
      throw new LinkError(409,"El Access Token no pertenece al vendedor de prueba autorizado.");
    return token;
  }
  return merchantToken(business,collector);
}
export async function provider(
  path: string,
  token: string,
  body?: object,
  method = body ? "POST" : "GET",
) {
  const res = await fetch("https://api.mercadopago.com" + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw new LinkError(502, "Mercado Pago no confirmó la operación.");
  return res.json();
}
export async function recoverMissingCheckoutPreference(r:{id:string;collector_id:string;amount:number|string;expires_at:string;preference_id:string|null},token:string){
 if(r.preference_id)return;
 let preference;
 try{preference=await recoverCheckoutPreference(r,path=>provider(path,token),checkoutUrl);}
 catch{throw new LinkError(409,"La solicitud sigue incierta. Consulta nuevamente o contacta al administrador. No generes otro enlace.");}
 const saved=await supabaseAdmin.from("pos_payment_requests").update({...preference,status:"pending"})
   .eq("id",r.id).is("preference_id",null).in("status",["creating","review"]).is("sale_id",null).select("id").maybeSingle();
 if(saved.error)throw new LinkError(503,"No se pudo recuperar la referencia.");
 const current=await checkoutRecord(r.id);
 if(current.preference_id!==preference.preference_id)throw new LinkError(409,"La referencia original aún requiere revisión.");
}
export async function verifyPayment(id: string, paymentId: string) {
  let r = await checkoutRecord(id);
  const token = await sellerToken(r.business_id, r.collector_id);
  if(!r.preference_id){await recoverMissingCheckoutPreference(r,token);r=await checkoutRecord(id);}
  let args;
  try {
    const diagnostic = process.env.VERCEL_ENV === "preview" &&
      process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pablbrladwjuczhazsms.supabase.co" &&
      r.business_id === "d59fe01d-6c51-45b2-9595-02fb7ea539e4" &&
      r.collector_id === "3732279320";
    // The isolated demo uses direct APP_USR credentials of an API-verified test seller.
    // Mercado Pago marks those simulated payments live_mode:true; keep all other checks.
    args = await verifiedCheckoutPayment(id, paymentId, r.preference_id, process.env.VERCEL_ENV === "production" || diagnostic, async path => {
      const data = await provider(path, token);
      if (diagnostic && path.startsWith("/v1/payments/")) {
        console.info("MP_RECONCILE_DEV", JSON.stringify({
          request:id, stage:"payment", id_matches:String(data?.id)===paymentId,
          live_mode:typeof data?.live_mode==="boolean"?data.live_mode:null,
          reference_matches:data?.external_reference===id,
          updated_present:!!data?.date_last_updated,
          status_present:!!data?.status,
          status:["approved","pending","rejected","in_process","cancelled","refunded","charged_back","authorized"].includes(data?.status)?data.status:"other",
          currency_matches:data?.currency_id==="MXN",
          collector_matches:String(data?.collector_id)===r.collector_id,
          amount_matches:Number.isFinite(data?.transaction_amount)&&data.transaction_amount===Number(r.amount),
          amount_numeric:Number.isFinite(data?.transaction_amount),
          order_present:!!data?.order?.id,
          order_type: data?.order?.type==="mercadopago"?"mercadopago":null
        }));
      }
      if (diagnostic && path.startsWith("/merchant_orders/")) {
        console.info("MP_RECONCILE_DEV",JSON.stringify({
          request:id,stage:"merchant_order",
          preference_matches:String(data?.preference_id)===r.preference_id,
          reference_matches:data?.external_reference===id,
          payment_matches:Array.isArray(data?.payments)&&data.payments.some((p:{id:unknown})=>String(p.id)===paymentId)
        }));
      }
      return data;
    });
  } catch (e) {
    if (e instanceof LinkError) throw e;
    throw new LinkError(409, "La preferencia o el pago no coinciden.");
  }
  const { error } = await supabaseAdmin.rpc("record_checkout_payment_reconciled", args);
  if (error) throw new LinkError(503, "Reintenta la conciliación.");
}
export function responseError(e: unknown) {
  return Response.json(
    {
      error:
        e instanceof LinkError
          ? e.message
          : "No se pudo completar la operación.",
    },
    { status: e instanceof LinkError ? e.status : 503 },
  );
}

export async function reconcileCheckout(r:{id:string;expires_at:string},token:string) {
  const id=r.id;
  const result = await provider(
    "/v1/payments/search?sort=date_last_updated&criteria=desc&external_reference=" +
      encodeURIComponent(id),
    token,
  );
  if (!Array.isArray(result?.results)) throw new LinkError(502,"No se pudo verificar el pago.");
  for (const payment of result.results ?? [])
    await verifyPayment(id, String(payment.id));
  if (Date.parse(r.expires_at) <= Date.now() && result.results.every((item:{status:string})=>["rejected","cancelled"].includes(item.status))) {
    const {error} = await supabaseAdmin
      .from("pos_payment_requests")
      .update({ status: "expired" })
      .eq("id", id)
      .in("status", ["pending", "rejected"]);
    if (error) throw new LinkError(503,"No se pudo actualizar la solicitud.");
  }
}
