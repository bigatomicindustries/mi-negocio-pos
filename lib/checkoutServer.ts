import "server-only";
import { supabaseAdmin } from "./supabaseAdmin";
import { createSupabaseUserClient } from "./supabaseUser";
import { LinkError, uuid } from "./pointLinkServer";

export function checkoutOrigin() {
  const dev =
    process.env.NEXT_PUBLIC_SUPABASE_URL ===
    "https://pablbrladwjuczhazsms.supabase.co";
  if (
    process.env.VERCEL_ENV === "production" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL ===
      "https://jfprzmxwrkbufsbqwvnc.supabase.co"
  )
    return "https://pos.mybusiness.mx";
  if (
    process.env.VERCEL_ENV === "preview" &&
    dev &&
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
export async function sellerToken(business: string, collector: string) {
  checkoutOrigin();
  const { data: connection, error } = await supabaseAdmin
    .from("mercadopago_connections")
    .select(
      "mercadopago_user_id,access_token,refresh_token,updated_at,expires_at,live_mode,checkout_refresh_until",
    )
    .eq("business_id", business)
    .eq("mercadopago_user_id", collector)
    .maybeSingle();
  if (
    error ||
    !connection?.live_mode ||
    !connection.access_token?.startsWith("APP_USR-")
  )
    throw new LinkError(409, "Vincula o renueva la cuenta de Mercado Pago.");
  if (
    connection.expires_at &&
    Date.parse(connection.expires_at) < Date.now() + 3600000
  ) {
    const client = process.env.MERCADOPAGO_CLIENT_ID,
      secret = process.env.MERCADOPAGO_CLIENT_SECRET;
    if (!client || !secret || !connection.refresh_token)
      throw new LinkError(409, "Renueva la autorización de Mercado Pago.");
    const lease = new Date(Date.now() + 60000).toISOString();
    const acquired = await supabaseAdmin
      .from("mercadopago_connections")
      .update({ checkout_refresh_until: lease })
      .eq("business_id", business)
      .eq("mercadopago_user_id", collector)
      .eq("updated_at", connection.updated_at)
      .or(
        "checkout_refresh_until.is.null,checkout_refresh_until.lt." +
          new Date().toISOString(),
      )
      .select("updated_at")
      .maybeSingle();
    if (acquired.error || !acquired.data)
      throw new LinkError(
        503,
        "La autorización está en proceso de renovación.",
      );
    const renewed = await fetch("https://api.mercadopago.com/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: client,
        client_secret: secret,
        grant_type: "refresh_token",
        refresh_token: connection.refresh_token,
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!renewed.ok)
      throw new LinkError(409, "Vuelve a vincular tu cuenta de Mercado Pago.");
    const value = await renewed.json();
    if (
      String(value.user_id) !== collector ||
      value.live_mode !== true ||
      !value.access_token?.startsWith("APP_USR-") ||
      !value.refresh_token ||
      !(value.expires_in > 0)
    )
      throw new LinkError(409, "La renovación requiere una nueva vinculación.");
    const saved = await supabaseAdmin
      .from("mercadopago_connections")
      .update({
        access_token: value.access_token,
        refresh_token: value.refresh_token,
        expires_at: new Date(
          Date.now() + value.expires_in * 1000,
        ).toISOString(),
        updated_at: new Date().toISOString(),
        checkout_refresh_until: null,
      })
      .eq("business_id", business)
      .eq("mercadopago_user_id", collector)
      .eq("checkout_refresh_until", lease)
      .eq("updated_at", acquired.data.updated_at)
      .select("business_id")
      .maybeSingle();
    if (saved.error || !saved.data)
      throw new LinkError(409, "La cuenta cambió durante la renovación.");
    connection.access_token = value.access_token;
  }
  checkoutOrigin();
  const account = await provider("/users/me", connection.access_token);
  const testSeller =
    Array.isArray(account.tags) && account.tags.includes("test_user");
  if (
    String(account.id) !== collector ||
    account.site_id !== "MLM" ||
    testSeller !== (process.env.VERCEL_ENV === "preview")
  )
    throw new LinkError(
      409,
      "La cuenta de Mercado Pago no corresponde al entorno de cobro.",
    );
  return connection.access_token;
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
export async function verifyPayment(id: string, paymentId: string) {
  const r = await checkoutRecord(id);
  const token = await sellerToken(r.business_id, r.collector_id);
  const payment = await provider(
    "/v1/payments/" + encodeURIComponent(paymentId),
    token,
  );
  if (
    !payment ||
    String(payment.id) !== paymentId ||
    payment.live_mode !== (process.env.VERCEL_ENV === "production") ||
    payment.external_reference !== id ||
    !payment.date_last_updated ||
    !payment.status ||
    !Number.isFinite(payment.transaction_amount)
  )
    throw new LinkError(409, "La referencia del pago no coincide.");
  if (!payment.order?.id || !r.preference_id)
    throw new LinkError(409, "La preferencia está pendiente de conciliación.");
  const order = await provider(
    "/merchant_orders/" + encodeURIComponent(String(payment.order.id)),
    token,
  );
  if (
    String(order.preference_id) !== r.preference_id ||
    order.external_reference !== id ||
    !order.payments?.some((p: { id: unknown }) => String(p.id) === paymentId)
  )
    throw new LinkError(409, "El pago pertenece a otra preferencia.");
  const { error } = await supabaseAdmin.rpc("record_checkout_payment", {
    p_request: id,
    p_id: paymentId,
    p_state:
      payment.transaction_amount_refunded > 0 && payment.status === "approved"
        ? "partial_refund"
        : payment.status,
    p_updated: payment.date_last_updated,
    p_amount: payment.transaction_amount,
    p_currency: payment.currency_id,
    p_collector: String(payment.collector_id),
    p_paid: payment.date_approved ?? null,
  });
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
