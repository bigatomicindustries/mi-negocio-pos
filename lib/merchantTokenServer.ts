import { matchesMerchant, paymentEnvironment } from "./mpEnvironment";
import "server-only";
import { supabaseAdmin } from "./supabaseAdmin";
export class LinkError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
async function readMerchant(token: string) {
  const response = await fetch("https://api.mercadopago.com/users/me",{headers:{Authorization:"Bearer "+token},cache:"no-store",signal:AbortSignal.timeout(12000)});
  if(!response.ok) throw new LinkError(response.status===401?409:502,"No se pudo verificar la cuenta de Mercado Pago.");
  return response.json();
}
export async function verifyMerchant(token:string,collector:string) {
  if (!matchesMerchant(await readMerchant(token),collector,paymentEnvironment()))
    throw new LinkError(409,"La cuenta de Mercado Pago no corresponde al entorno de cobro.");
}
export async function sellerToken(business: string, collector: string) {
  if (!paymentEnvironment()) throw new LinkError(503,"Entorno de cobro sin configurar.");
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
    await verifyMerchant(value.access_token,collector);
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
  await verifyMerchant(connection.access_token,collector);
  return connection.access_token;
}
