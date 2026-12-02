import { createSupabaseUserClient } from "@/lib/supabaseUser";
import { PRICING } from "@/lib/pricing-v1";

export const runtime = "nodejs";

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Inicia sesión para continuar." }, 401);
    const token = authorization.slice(7).trim();
    if (!token) return json({ error: "Sesión inválida." }, 401);
    const body = await request.json().catch(() => null);
    if (typeof body?.plan !== "string" || !Object.hasOwn(PRICING, body.plan)) {
      return json({ error: "Selecciona Básico, Pro o Business." }, 400);
    }

    // Use the caller's JWT, never the service role. The database function
    // checks active membership, admin role, trial expiry and capacity.
    const client = createSupabaseUserClient(token);
    const { error: changeError } = await client.rpc("change_my_trial_plan", { p_tier: body.plan });
    if (changeError) {
      if (changeError.code === "PT403" || changeError.code === "PT409") {
        return json({ error: changeError.message }, Number(changeError.code.slice(2)));
      }
      if (changeError.code === "PGRST301" || changeError.code === "PGRST303" || changeError.code === "42501") {
        return json({ error: "Tu sesión no permite realizar este cambio. Inicia sesión nuevamente." }, 401);
      }
      console.error("trial plan change failed", { code: changeError.code || "network" });
      return json({ error: "No pudimos confirmar el cambio de plan. Intenta de nuevo; no se realizará ningún cobro." }, 503);
    }

    const { data, error } = await client.rpc("get_my_subscription");
    if (error || !Array.isArray(data) || !data[0]) {
      console.error("trial plan refresh failed", { code: error?.code || "missing_subscription" });
      return json({ error: "El cambio fue guardado. Actualiza la página para ver tu plan." }, 503);
    }
    return json({ subscription: data[0] });
  } catch {
    console.error("trial plan endpoint failed");
    return json({ error: "No pudimos conectar con el servicio de planes. Intenta nuevamente." }, 503);
  }
}
