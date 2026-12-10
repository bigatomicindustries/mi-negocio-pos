import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { createSupabaseUserClient } from "@/lib/supabaseUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: object, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function GET(request: Request) {
  try {
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Sesión requerida." }, 401);
    const token = authorization.slice(7).trim();
    if (!token) return json({ error: "Sesión requerida." }, 401);
    const client = createSupabaseUserClient(token);
    const { data: { user }, error: authError } = await client.auth.getUser(token);
    if (authError || !user) return json({ error: "Sesión inválida." }, 401);
    const access = await client.rpc("is_platform_admin");
    if (access.error || access.data !== true) return json({ error: "Acceso denegado." }, 403);

    const businessId = new URL(request.url).searchParams.get("businessId");
    if (!businessId || !uuid.test(businessId)) return json({ error: "Negocio inválido." }, 400);

    // Existing RPC independently verifies the platform administrator and the business.
    const users = await client.rpc("get_platform_business_users", { target_business_id: businessId });
    if (users.error) return json({ error: "No se pudo consultar el negocio." }, 404);

    const settings = await supabaseAdmin.from("business_receipt_settings")
      .select("email").eq("business_id", businessId).maybeSingle();
    if (settings.error) return json({ error: "No se pudo consultar el correo." }, 503);
    const commercialEmail = settings.data?.email?.trim();
    if (commercialEmail) return json({ email: commercialEmail, source: "business" });

    const admins = (users.data ?? []).filter((p: { role: string }) => p.role === "admin");
    // The RPC orders active users first, then oldest registration first.
    for (const admin of admins) {
      if (!admin.active) continue;
      const result = await supabaseAdmin.auth.admin.getUserById(admin.id);
      if (result.error) return json({ error: "No se pudo consultar el correo." }, 503);
      const email = result.data.user?.email?.trim();
      if (email) return json({ email, source: "admin" });
    }
    return json({ email: null, source: null });
  } catch {
    return json({ error: "No se pudo consultar el correo." }, 503);
  }
}
