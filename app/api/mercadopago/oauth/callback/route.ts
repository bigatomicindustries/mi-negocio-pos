import { verifyMerchant } from "@/lib/merchantTokenServer";
import { paymentEnvironment } from "@/lib/mpEnvironment";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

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
      !paymentEnvironment() || !supabaseUrl ||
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
          test_token: "false",
          grant_type: "authorization_code",
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      }
    );

    const tokenData =
      (await tokenResponse.json()) as
        MercadoPagoTokenResponse & {
          message?: string;
          error?: string;
        };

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

    try {
      await verifyMerchant(tokenData.access_token,String(tokenData.user_id));
    } catch {
      return redirectToIntegrations(request,{mp_connection:"error",reason:"account_environment"});
    }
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
          checkout_refresh_until: null,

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