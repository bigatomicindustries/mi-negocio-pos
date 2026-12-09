import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { createSupabaseUserClient } from "@/lib/supabaseUser";
import { billingConfig, mpRequest, readAgreement } from "@/lib/billing-server";
import { BillingError, checkAgreement, uuid, providerId } from "@/lib/billing-provider";

export const runtime = "nodejs";
export const maxDuration = 60;
type Plan = { files: { bucket: string; name: string }[]; contracts: { id: string; providerId: string }[] };
const fail = (error: string, status: number) => Response.json({ error }, { status });
function dbMessage(error: { code?: string; message?: string }) {
  if (error.code === "42501") return "Sesión inválida o acceso denegado.";
  if (error.code === "23503") return "Hay referencias compartidas o dependencias de otros negocios. No se completó el borrado.";
  if (error.code === "P0001") return error.message || "No se pudo completar el borrado.";
  return "No se pudo comprobar la eliminación en la base de datos. Reintenta desde el mismo modal.";
}
export async function POST(request: Request) {
  let externalStarted = false;
  try {
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer ")) return fail("Inicia sesión para continuar.", 401);
    const token = authorization.slice(7).trim();
    const { data: { user }, error: authError } = await createSupabaseUserClient(token).auth.getUser(token);
    if (authError || !user) return fail("Sesión inválida.", 401);
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    if (typeof claims.session_id !== "string" || !uuid.test(claims.session_id)) return fail("Sesión inválida.", 401);
    const body = await request.json().catch(() => null);
    if (typeof body?.businessId !== "string" || !uuid.test(body.businessId) || typeof body?.confirmationName !== "string" || !body.confirmationName || body.confirmationName.length > 500) return fail("Confirmación inválida.", 400);
    const args = { p_business: body.businessId, p_name: body.confirmationName, p_actor: user.id, p_session: claims.session_id };
    const prepared = await supabaseAdmin.rpc("prepare_platform_business_purge", args);
    if (prepared.error) return fail(dbMessage(prepared.error), prepared.error.code === "42501" ? 403 : 409);
    const plan = prepared.data as Plan;
    if (!plan || !Array.isArray(plan.files) || !Array.isArray(plan.contracts)) return fail("No se pudo preparar la eliminación.", 503);
    // Validate every contract and every object before making any external changes.
    const prefix = body.businessId + "/";
    for (const file of plan.files) {
      if (file.bucket !== "crm-catalogo" || typeof file.name !== "string" || !file.name.startsWith(prefix) || file.name.split("/").some(part => part === ".." || part === ".")) return fail("Ruta de archivo no válida.", 409);
    }
    const agreements: { id: string; contract: string; cancelled: boolean }[] = [];
    if (plan.contracts.length) {
      const config = billingConfig();
      for (const contract of plan.contracts) {
        if (!uuid.test(contract.id) || !providerId.test(contract.providerId)) return fail("Referencia de contratación inválida.", 409);
        const remote = await readAgreement(contract.providerId);
        if (checkAgreement(remote, contract.providerId, config.collector, config.app) !== contract.id) return fail("La contratación no corresponde al negocio.", 409);
        agreements.push({ id: contract.providerId, contract: contract.id, cancelled: remote.status === "cancelled" });
      }
    }
    const cancelled: string[] = [];
    for (const agreement of agreements) {
      if (!agreement.cancelled) {
        externalStarted = true;
        const response = await mpRequest("/preapproval/" + encodeURIComponent(agreement.id), { method: "PUT", body: JSON.stringify({ status: "cancelled" }) });
        if (!response.ok) return fail("Mercado Pago no confirmó la cancelación. Reintenta; no se eliminaron los registros locales.", 409);
        const remote = await readAgreement(agreement.id);
        const config = billingConfig();
        if (checkAgreement(remote, agreement.id, config.collector, config.app) !== agreement.contract || remote.status !== "cancelled") return fail("La cancelación todavía no está confirmada. Reintenta.", 409);
      }
      cancelled.push(agreement.id);
    }
    for (let i = 0; i < plan.files.length; i += 100) {
      externalStarted = true;
      const removed = await supabaseAdmin.storage.from("crm-catalogo").remove(plan.files.slice(i, i+100).map(file => file.name));
      if (removed.error) return fail("No se pudieron eliminar todos los archivos. Reintenta; algunos archivos podrían haberse eliminado.", 503);
    }
    const finished = await supabaseAdmin.rpc("finish_platform_business_purge", { ...args, p_cancelled: cancelled });
    if (finished.error) return fail(dbMessage(finished.error) + (externalStarted ? " Es posible que los archivos o suscripciones ya se hayan procesado; vuelve a intentar." : ""), 409);
    if (finished.data !== body.businessId) return fail("No se confirmó la eliminación. Recarga antes de reintentar.", 503);
    return Response.json({ id: finished.data });
  } catch (error) {
    if (error instanceof BillingError) return fail(error.message + (externalStarted ? " La operación puede estar parcialmente procesada. Reintenta." : ""), error.status);
    console.error("Error eliminando negocio", { code: typeof error === "object" && error && "code" in error ? String(error.code) : "unexpected" });
    return fail("No se pudo completar la eliminación." + (externalStarted ? " Algunos archivos o suscripciones podrían haberse procesado." : "") + " Reintenta desde el mismo modal.", 503);
  }
}
