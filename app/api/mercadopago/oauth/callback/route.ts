import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkoutUrl } from "@/lib/checkoutShare";

export const runtime = "nodejs";

type MercadoPagoTokenResponse = {
  access_token?: string;
  live_mode?: boolean;
  token_type?: string;
  expires_in?: number;
  scope?: string;
  user_id?: number | string;
  refresh_token?: string;
};

function redirectToIntegrations(
  request: NextRequest,
  params: Record<string, string>
) {
  const url = new URL("/integraciones", request.url);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const response = NextResponse.redirect(url);

  // Los datos temporales de OAuth ya no deben permanecer.
  response.cookies.delete("mp_oauth_state");
  response.cookies.delete("mp_oauth_code_verifier");
  response.cookies.delete("mp_oauth_business_id");
  response.cookies.delete("mp_oauth_user_id");
  response.cookies.delete("mp_oauth_proof");
  response.headers.set("Cache-Control","no-store");

  return response;
}

export async function GET(request: NextRequest) {
  try {
    // =====================================================
    // 1. CONFIGURACIÓN
    // =====================================================

    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL;

    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY;

    const clientId =
      process.env.MERCADOPAGO_CLIENT_ID;

    const clientSecret =
      process.env.MERCADOPAGO_CLIENT_SECRET;

    const redirectUri =
      process.env.MERCADOPAGO_OAUTH_REDIRECT_URI;

    if (
      !supabaseUrl ||
      !serviceRoleKey ||
      !clientId ||
      !clientSecret ||
      !redirectUri
    ) {
      console.error(
        "Falta configuración para callback OAuth de Mercado Pago."
      );

      return redirectToIntegrations(request, {
        mp_connection: "error",
        reason: "configuration",
      });
    }

    // =====================================================
    // 2. LEER RESPUESTA DE MERCADO PAGO
    // =====================================================

    const code =
      request.nextUrl.searchParams.get("code");

    const receivedState =
      request.nextUrl.searchParams.get("state");

    const oauthError =
      request.nextUrl.searchParams.get("error");

    if (oauthError) {
      console.error(
        "Mercado Pago devolvió error OAuth:",
        oauthError
      );

      return redirectToIntegrations(request, {
        mp_connection: "cancelled",
      });
    }

    if (!code || !receivedState) {
      return redirectToIntegrations(request, {
        mp_connection: "error",
        reason: "missing_parameters",
      });
    }

    // =====================================================
    // 3. RECUPERAR DATOS TEMPORALES
    // =====================================================

    const expectedState =
      request.cookies.get("mp_oauth_state")?.value;

    const codeVerifier =
      request.cookies.get(
        "mp_oauth_code_verifier"
      )?.value;

    const businessId =
      request.cookies.get(
        "mp_oauth_business_id"
      )?.value;

    const userId =
      request.cookies.get(
        "mp_oauth_user_id"
      )?.value;

    if (
      !expectedState ||
      !codeVerifier ||
      !businessId ||
      !userId
    ) {
      return redirectToIntegrations(request, {
        mp_connection: "error",
        reason: "oauth_session_expired",
      });
    }

    // =====================================================
    // 4. VALIDAR STATE
    // =====================================================

    if (receivedState !== expectedState) {
      console.error(
        "State OAuth inválido en Mercado Pago."
      );

      return redirectToIntegrations(request, {
        mp_connection: "error",
        reason: "invalid_state",
      });
    }

    const proof = request.cookies.get("mp_oauth_proof")?.value;
    const expectedProof = createHmac("sha256", clientSecret).update(JSON.stringify([expectedState,codeVerifier,businessId,userId])).digest("hex");
    if (!proof || !/^[a-f0-9]{64}$/.test(proof) || !timingSafeEqual(Buffer.from(proof,"hex"),Buffer.from(expectedProof,"hex"))) return redirectToIntegrations(request,{mp_connection:"error",reason:"invalid_state"});
    // =====================================================
    // 5. CREAR CLIENTE ADMIN DE SUPABASE
    // =====================================================

    const supabaseAdmin = createClient(
      supabaseUrl,
      serviceRoleKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

    // Volvemos a comprobar que el usuario pertenece
    // al mismo negocio y sigue siendo administrador.

    const {
      data: profile,
      error: profileError,
    } = await supabaseAdmin
      .from("profiles")
      .select("id, business_id, role, active")
      .eq("id", userId)
      .single();

    if (
      profileError ||
      !profile ||
      !profile.active ||
      profile.role !== "admin" ||
      profile.business_id !== businessId
    ) {
      console.error(
        "Perfil inválido durante callback OAuth:",
        profileError
      );

      return redirectToIntegrations(request, {
        mp_connection: "error",
        reason: "unauthorized",
      });
    }

    const { data: business } = await supabaseAdmin.from("businesses").select("active").eq("id",businessId).maybeSingle();
    if (!business?.active) return redirectToIntegrations(request,{mp_connection:"error",reason:"unauthorized"});
    // =====================================================
    // 6. INTERCAMBIAR CODE POR TOKENS
    // =====================================================

    const devControl = process.env.VERCEL_ENV === "preview" && supabaseUrl === "https://pablbrladwjuczhazsms.supabase.co" && clientId === "116986124678127";
    const tokenResponse = await fetch(
      "https://api.mercadopago.com/oauth/token",
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({
          test_token: devControl ? "true" : "false",
          grant_type: "authorization_code",
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
        }),
        cache: "no-store",
      }
    );

    const tokenData =
      (await tokenResponse.json()) as
        MercadoPagoTokenResponse & {
          message?: string;
          error?: string;
        };

    // Temporary test-token experiment: never overwrite an existing merchant connection.
    if (devControl) {
      const token = tokenData.access_token;
      const tokenKind = token?.startsWith("TEST-") ? "TEST" : token?.startsWith("APP_USR-") ? "APP_USR" : "other";
      console.info("MP_OAUTH_TEST_TOKEN_CONTROL", JSON.stringify({
        http_status:tokenResponse.status, live_mode:tokenData.live_mode ?? null,
        token_kind:tokenKind, seller_matches:String(tokenData.user_id)==="3732279320"
      }));
      // TEST credentials are sandbox-only; some OAuth responses omit live_mode.
      // An explicit live_mode:true is never accepted by this diagnostic.
      const sandboxToken = tokenKind==="TEST" && (tokenData.live_mode===false || tokenData.live_mode===undefined);
      const appTestToken = tokenKind==="APP_USR" && tokenData.live_mode===false;
      if (!tokenResponse.ok || !token || !(sandboxToken || appTestToken) ||
          String(tokenData.user_id)!=="3732279320")
        return redirectToIntegrations(request,{mp_connection:"error",reason:"test_token_not_confirmed"});
      const merchantResponse = await fetch("https://api.mercadopago.com/users/me",{
        headers:{Authorization:"Bearer "+token},cache:"no-store",signal:AbortSignal.timeout(12000)
      });
      if (!merchantResponse.ok) {
        console.warn("MP_OAUTH_TEST_TOKEN_CONTROL",JSON.stringify({merchant_http_status:merchantResponse.status}));
        return redirectToIntegrations(request,{mp_connection:"error",reason:"test_seller_lookup_failed"});
      }
      const merchant = await merchantResponse.json();
      if (String(merchant.id)!=="3732279320" || merchant.site_id!=="MLM" || !merchant.tags?.includes("test_user"))
        return redirectToIntegrations(request,{mp_connection:"error",reason:"test_seller_mismatch"});
      const prefResponse=await fetch("https://api.mercadopago.com/checkout/preferences",{
        method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify({items:[{title:"Prueba Mi Negocio OAuth test_token",quantity:1,currency_id:"MXN",unit_price:20}]}),
        cache:"no-store",signal:AbortSignal.timeout(15000)
      });
      console.info("MP_OAUTH_TEST_TOKEN_CONTROL",JSON.stringify({preference_http_status:prefResponse.status}));
      if (!prefResponse.ok) return redirectToIntegrations(request,{mp_connection:"error",reason:"test_preference_failed"});
      const pref=await prefResponse.json();
      if (!pref.id || String(pref.collector_id)!=="3732279320")
        return redirectToIntegrations(request,{mp_connection:"error",reason:"test_preference_mismatch"});
      const url=checkoutUrl(tokenKind==="TEST" ? pref.sandbox_init_point : pref.init_point);
      if (tokenKind==="TEST" && !["sandbox.mercadopago.com.mx","sandbox.mercadopago.com"].includes(new URL(url).hostname))
        return redirectToIntegrations(request,{mp_connection:"error",reason:"sandbox_url_mismatch"});
      console.info("MP_OAUTH_TEST_TOKEN_CONTROL",JSON.stringify({preference_id:pref.id,token_kind:tokenKind,checkout_host:new URL(url).hostname}));
      return redirectToIntegrations(request,{mp_connection:"test_control",control_url:url});
    }

    if (
      !tokenResponse.ok ||
      !tokenData.access_token ||
      !tokenData.user_id || tokenData.live_mode !== true || !tokenData.access_token.startsWith("APP_USR-")
    ) {
      console.error(
        "Mercado Pago rechazó intercambio OAuth:",
        {
          status: tokenResponse.status,
          error: tokenData.error,
          message: tokenData.message,
        }
      );

      return redirectToIntegrations(request, {
        mp_connection: "error",
        reason: "token_exchange",
      });
    }

    // =====================================================
    // 7. CALCULAR EXPIRACIÓN
    // =====================================================

    const expiresIn =
      typeof tokenData.expires_in === "number"
        ? tokenData.expires_in
        : null;

    const expiresAt =
      expiresIn !== null
        ? new Date(
            Date.now() + expiresIn * 1000
          ).toISOString()
        : null;

    // =====================================================
    // 8. GUARDAR CONEXIÓN DEL NEGOCIO
    // =====================================================

    const {
      error: connectionError,
    } = await supabaseAdmin
      .from("mercadopago_connections")
      .upsert(
        {
          business_id: businessId,
          live_mode: true,

          mercadopago_user_id:
            String(tokenData.user_id),

          access_token:
            tokenData.access_token,

          refresh_token:
            tokenData.refresh_token ?? null,

          token_type:
            tokenData.token_type ?? null,

          scope:
            tokenData.scope ?? null,

          expires_at: expiresAt,

          updated_at:
            new Date().toISOString(),
        },
        {
          onConflict: "business_id",
        }
      );

    if (connectionError) {
      console.error(
        "Error guardando conexión Mercado Pago:",
        connectionError
      );

      return redirectToIntegrations(request, {
        mp_connection: "error",
        reason: "database",
      });
    }

    // =====================================================
    // 9. CONEXIÓN COMPLETADA
    // =====================================================

    return redirectToIntegrations(request, {
      mp_connection: "success",
    });
  } catch (error) {
    console.error(
      "Error procesando callback OAuth:",
      error
    );

    return redirectToIntegrations(request, {
      mp_connection: "error",
      reason: "unexpected",
    });
  }
}