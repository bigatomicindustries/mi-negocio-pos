import {
  authorizedRequest,
  checkoutOrigin,
  checkoutRecord,
  checkoutUser,
  provider,
  responseError,
  sellerToken,
  verifyPayment,
} from "@/lib/checkoutServer";
import { checkoutUrl } from "@/lib/checkoutShare";
import { checkoutPreferenceDate } from "@/lib/checkoutPreferenceDate";
import { LinkError, uuid } from "@/lib/pointLinkServer";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const origin = checkoutOrigin();
    if (!process.env.MP_LINK_WEBHOOK_SECRET)
      throw new LinkError(
        503,
        "Los cobros por enlace aún no están habilitados en este entorno.",
      );
    if (
      !uuid.test(body.operation) ||
      !Array.isArray(body.items) ||
      body.items.length > 500
    )
      throw new LinkError(400, "Carrito inválido.");
    const { data: claim, error } = await checkoutUser(request).rpc(
      "prepare_checkout_link",
      {
        p_operation: body.operation,
        p_branch: body.branch,
        p_items: body.items,
        p_kind: body.kind ?? null,
        p_value: body.value ?? null,
        p_total: body.total,
        p_customer: body.customer || null,
        p_phone: body.phone || null,
      },
    );
    if (error)
      throw new LinkError(
        409,
        "Verifica la sesión, la sucursal, el importe y la vinculación con Mercado Pago.",
      );
    const r = await checkoutRecord(claim.id);
    if (claim.new) {
      try {
        const token = await sellerToken(r.business_id, r.collector_id);
        const previewReturnUrl =
          "https://pablbrladwjuczhazsms.supabase.co/functions/v1/checkout-link-return-dev";
        const preference = await provider("/checkout/preferences", token, {
          external_reference: r.id,
          items: [
            {
              id: r.id,
              title: (r.snapshot.business + " · " + r.concept).slice(0, 240),
              quantity: 1,
              currency_id: "MXN",
              unit_price: Number(r.amount),
            },
          ],
          // No marketplace commission is collected by Mi Negocio.
          expires: true,
          expiration_date_from: checkoutPreferenceDate(r.created_at),
          expiration_date_to: checkoutPreferenceDate(r.expires_at),
          ...(process.env.VERCEL_ENV === "preview" && {
            back_urls: {
              success: previewReturnUrl,
              pending: previewReturnUrl,
              failure: previewReturnUrl,
            },
          }),
          notification_url:
            (process.env.VERCEL_ENV === "preview"
              ? "https://pablbrladwjuczhazsms.supabase.co/functions/v1/checkout-link-webhook-dev"
              : origin + "/api/mercadopago/enlaces/webhook") +
            "?source_news=webhooks&request=" +
            r.id,
        });
        // Test-user Checkout Pro preferences also use the provider's init_point.
        const url = checkoutUrl(preference.init_point);
        if (
          !preference.id ||
          String(preference.collector_id) !== r.collector_id ||
          preference.external_reference !== r.id
        )
          throw new Error();
        const saved = await supabaseAdmin
          .from("pos_payment_requests")
          .update({
            preference_id: preference.id,
            checkout_url: url,
            status: "pending",
          })
          .eq("id", r.id)
          .eq("status", "creating");
        if (saved.error) throw new Error();
      } catch {
        // A timeout can follow provider creation. Never issue a second preference blindly.
        await supabaseAdmin
          .from("pos_payment_requests")
          .update({ status: "review" })
          .eq("id", r.id)
          .eq("status", "creating");
        throw new LinkError(
          502,
          "Revisa la solicitud " + r.id + " antes de intentar otro cobro.",
        );
      }
    }
    return Response.json({ id: r.id });
  } catch (e) {
    return responseError(e);
  }
}

export async function PATCH(request: Request) {
  try {
    const { id, oauthControl } = await request.json();
    const r = await authorizedRequest(request, id);
    if (oauthControl === true) {
      // Temporary diagnostic. Fail closed outside the dedicated DEV database and test seller.
      if (process.env.VERCEL_ENV !== "preview" ||
          process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://pablbrladwjuczhazsms.supabase.co" ||
          r.collector_id !== "3732279320") throw new LinkError(404, "Prueba no disponible.");
      const { data: {user} } = await checkoutUser(request).auth.getUser();
      if (!user) throw new LinkError(401, "Inicia sesión nuevamente.");
      const { data: profile, error } = await supabaseAdmin.from("profiles")
        .select("role,active,business_id").eq("id",user.id).maybeSingle();
      if (error || !profile?.active || profile.role !== "admin" || profile.business_id !== r.business_id)
        throw new LinkError(403, "Solo el administrador del negocio puede ejecutar esta prueba.");
    }
    const claimed = await supabaseAdmin
      .from("pos_payment_requests")
      .update({ last_checked_at: new Date().toISOString() })
      .eq("id", r.id)
      .or(
        "last_checked_at.is.null,last_checked_at.lt." +
          new Date(Date.now() - 10000).toISOString(),
      )
      .select("id")
      .maybeSingle();
    if (!claimed.data)
      throw new LinkError(
        429,
        "Espera unos segundos antes de consultar nuevamente.",
      );
    const token = await sellerToken(r.business_id, r.collector_id);
    if (oauthControl === true) {
      // Identical minimal payload to the independent PowerShell control; no sale/reference/webhook.
      // sellerToken has verified the linked account is a Mexican test user.
      const pref = await provider("/checkout/preferences", token, {
        items: [{title:"Prueba Mi Negocio",quantity:1,currency_id:"MXN",unit_price:20}]
      });
      if (!pref.id || String(pref.collector_id) !== r.collector_id)
        throw new LinkError(409, "La preferencia de prueba no corresponde al vendedor.");
      const url = checkoutUrl(pref.init_point);
      console.info("MP_OAUTH_MINIMAL_CONTROL", JSON.stringify({
        preference_id: pref.id,
        collector_id: String(pref.collector_id),
        application_matches: String(pref.client_id) === process.env.MERCADOPAGO_CLIENT_ID
      }));
      return Response.json({url, preference_id: pref.id}, {headers:{"Cache-Control":"no-store"}});
    }
    // DEV-only diagnostic; never log provider tokens, payer data, or full checkout URLs.
    if (process.env.VERCEL_ENV === "preview" && r.preference_id) {
      try {
        const pref = await provider("/checkout/preferences/" + encodeURIComponent(r.preference_id), token);
        const host = (value: unknown) => { try { return new URL(String(value)).hostname; } catch { return null; } };
        const diagnostic = {
          request: r.id,
          preference_matches: pref.id === r.preference_id,
          collector_matches: String(pref.collector_id) === r.collector_id,
          reference_matches: pref.external_reference === r.id,
          application_id: /^\d+$/.test(String(pref.client_id)) ? String(pref.client_id) : null,
          application_matches: String(pref.client_id) === process.env.MERCADOPAGO_CLIENT_ID,
          marketplace: /^MP-MKT-\d+$|^NONE$/.test(String(pref.marketplace)) ? pref.marketplace : null,
          marketplace_fee: Number.isFinite(pref.marketplace_fee) ? pref.marketplace_fee : null,
          site_id: pref.site_id === "MLM" ? "MLM" : "other_or_missing",
          live_mode: typeof pref.live_mode === "boolean" ? pref.live_mode : null,
          expires: pref.expires === true,
          provider_expired: typeof pref.preference_expired === "boolean" ? pref.preference_expired : null,
          active_now: pref.expires !== true || (Date.parse(pref.expiration_date_from) <= Date.now() && Date.parse(pref.expiration_date_to) > Date.now()),
          item_total_matches: Array.isArray(pref.items) && pref.items.reduce((sum: number, item: {quantity:number;unit_price:number}) => sum + Number(item.quantity) * Number(item.unit_price), 0) === Number(r.amount),
          currency_matches: Array.isArray(pref.items) && pref.items.every((item: {currency_id:string}) => item.currency_id === "MXN"),
          init_url_matches: (() => { try { return checkoutUrl(pref.init_point) === r.checkout_url; } catch { return false; } })(),
          start_matches: Date.parse(pref.expiration_date_from) === Date.parse(r.created_at),
          end_matches: Date.parse(pref.expiration_date_to) === Date.parse(r.expires_at),
          init_host: host(pref.init_point),
          sandbox_host: host(pref.sandbox_init_point),
          notification_host: host(pref.notification_url),
          return_host: host(pref.back_urls?.success)
        };
        console.info("MP_CHECKOUT_DEV_DIAGNOSTIC", JSON.stringify(diagnostic));
      } catch {
        console.warn("MP_CHECKOUT_DEV_DIAGNOSTIC", JSON.stringify({request:r.id,preference_lookup_failed:true}));
      }
    }
    const result = await provider(
      "/v1/payments/search?sort=date_last_updated&criteria=desc&external_reference=" +
        encodeURIComponent(id),
      token,
    );
    for (const payment of result.results ?? [])
      await verifyPayment(id, String(payment.id));
    if (!result.results?.length && Date.parse(r.expires_at) <= Date.now())
      await supabaseAdmin
        .from("pos_payment_requests")
        .update({ status: "expired" })
        .eq("id", id)
        .in("status", ["pending", "rejected"]);
    return Response.json({ id });
  } catch (e) {
    return responseError(e);
  }
}

export async function DELETE(request: Request) {
  try {
    const { id } = await request.json();
    const r = await authorizedRequest(request, id);
    if (!r.preference_id || !["pending", "rejected"].includes(r.status))
      throw new LinkError(409, "Revisa el estado actual de la solicitud.");
    const token = await sellerToken(r.business_id, r.collector_id);
    const end = new Date().toISOString();
    const pref = await provider(
      "/checkout/preferences/" + encodeURIComponent(r.preference_id),
      token,
      {
        expires: true,
        expiration_date_from: checkoutPreferenceDate(r.created_at),
        expiration_date_to: checkoutPreferenceDate(end),
      },
      "PUT",
    );
    if (
      pref.id !== r.preference_id ||
      !pref.expires ||
      !(Date.parse(pref.expiration_date_to) <= Date.now())
    )
      throw new LinkError(
        409,
        "Mercado Pago aún no ha confirmado el vencimiento.",
      );
    const { error } = await supabaseAdmin
      .from("pos_payment_requests")
      .update({ status: "expired", expires_at: end })
      .eq("id", id)
      .in("status", ["pending", "rejected"]);
    if (error) throw new LinkError(503, "Consulta el estado de la solicitud.");
    return Response.json({ id });
  } catch (e) {
    return responseError(e);
  }
}
