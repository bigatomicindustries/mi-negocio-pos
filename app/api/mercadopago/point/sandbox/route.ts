import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { createSupabaseUserClient } from "@/lib/supabaseUser";
import { normalizePointAmount, isSandboxOrderId, isPointScenario, canSimulate } from "@/lib/pointOrders";
import { sandboxReference, createSandboxOrder, readSandboxOrder, simulateSandboxOrder, PointApiError } from "@/lib/pointOrdersServer";

export const runtime = "nodejs";
function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
export async function GET(request: Request) {
  if (!sandboxEnabled()) return reply({ available: false });
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) return reply({ available: false });
  try {
    const accessToken = bearer.slice(7);
    const { data: { user } } = await createSupabaseUserClient(accessToken).auth.getUser(accessToken);
    if (!user) return reply({ available: false });
    const { data: profile } = await supabaseAdmin.from("profiles").select("business_id,role,active").eq("id", user.id).maybeSingle();
    const allowed = (process.env.MP_POINT_SANDBOX_BUSINESS_IDS ?? "").split(",").map(s => s.trim());
    return reply({ available: Boolean(profile?.active && profile.role === "admin" && allowed.includes(profile.business_id)) });
  } catch { return reply({ available: false }); }
}
function sandboxEnabled() {
  return process.env.MP_POINT_SANDBOX_ENABLED === "true" && Boolean(process.env.MP_POINT_TEST_ACCESS_TOKEN) &&
    process.env.VERCEL_ENV === "preview" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pablbrladwjuczhazsms.supabase.co";
}
export async function POST(request: Request) {
  // No production credentials, merchant OAuth fallback, or client-supplied terminal.
  const token = process.env.MP_POINT_TEST_ACCESS_TOKEN;
  if (!sandboxEnabled() || !token) {
    return reply({ error: "Sandbox oficial no habilitado en este entorno." }, 503);
  }
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) return reply({ error: "Autenticación requerida." }, 401);
  try {
    const accessToken = bearer.slice(7);
    const userClient = createSupabaseUserClient(accessToken);
    const { data: { user }, error: authError } = await userClient.auth.getUser(accessToken);
    if (authError || !user) return reply({ error: "Sesión no válida." }, 401);
    const { data: profile, error: profileError } = await supabaseAdmin.from("profiles")
      .select("business_id,role,active").eq("id", user.id).maybeSingle();
    const allowlist = (process.env.MP_POINT_SANDBOX_BUSINESS_IDS ?? "").split(",").map(s => s.trim());
    if (profileError || !profile?.active || profile.role !== "admin" || !profile.business_id ||
        !allowlist.includes(profile.business_id)) return reply({ error: "Negocio no autorizado para pruebas." }, 403);
    const { data: business, error: businessError } = await supabaseAdmin.from("businesses")
      .select("active").eq("id", profile.business_id).maybeSingle();
    if (businessError || !business?.active) return reply({ error: "Negocio no disponible." }, 403);
    let body;
    try { body = await request.json(); } catch { return reply({ error: "Solicitud inválida." }, 400); }
    if (!body || typeof body !== "object" || typeof body.operation !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.operation)) {
      return reply({ error: "Operación inválida." }, 400);
    }
    if (body.action === "qa_sale" || body.action === "qa_status") {
      if (profile.business_id !== "d59fe01d-6c51-45b2-9595-02fb7ea539e4" ||
          body.branch !== "eb45f107-9a13-4de0-8f5a-355e8d924c61" ||
          body.product !== "364d9d39-58e4-424c-94ca-7e50be441034" || body.quantity !== 1 || body.total !== 20)
        return reply({ error: "La prueba requiere el carrito autorizado de DEV." }, 403);
      // The DB owns the singleton operation, amount, stock, seller, session and terminal.
      const {data, error} = await supabaseAdmin.rpc("point_qa_cart", {
        p_cashier: user.id, p_branch: body.branch, p_product: body.product, p_start: body.action === "qa_sale"
      });
      if (error || !data) return reply({ error: "Verifica caja, producto y permisos de prueba." }, 409);
      return reply(data);
    }
    const reference = sandboxReference(token, profile.business_id, user.id, body.operation);
    if (body.action === "create") {
      let amount;
      try { amount = normalizePointAmount(body.amount); }
      catch { return reply({ error: "Usa un importe válido de $1 a $10,000 MXN." }, 400); }
      return reply({ order: await createSandboxOrder(token, reference, amount) });
    }
    if (!isSandboxOrderId(body.orderId)) {
      return reply({ error: "Identificador de orden inválido." }, 400);
    }
    if (body.action !== "read" && body.action !== "simulate") return reply({ error: "Acción inválida." }, 400);
    const order = await readSandboxOrder(token, reference, body.orderId);
    if (body.action === "read") return reply({ order });
    if (!isPointScenario(body.scenario) || !canSimulate(order.status, body.scenario)) {
      return reply({ error: "Transición no permitida.", order }, 409);
    }
    await simulateSandboxOrder(token, order.id, body.scenario);
    // 204 only acknowledges the simulation request; GET confirms the actual result.
    return reply({ order, accepted: true });
  } catch (error) {
    if (error instanceof PointApiError) return reply({ error: error.message }, error.status === 404 ? 404 : 502);
    return reply({ error: "No se pudo confirmar la operación. Consulta la misma orden antes de repetir." }, 503);
  }
}
