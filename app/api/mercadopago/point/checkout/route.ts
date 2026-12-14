import { enabledForBusiness, paymentEnvironment } from "@/lib/mpEnvironment";
import { createSupabaseUserClient } from "@/lib/supabaseUser";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { dispatchPoint, reconcilePoint } from "@/lib/pointCheckoutServer";
import { LinkError, uuid, liveConnection, listPhysicalTerminals } from "@/lib/pointLinkServer";

export async function POST(request: Request) {
  try {
    const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new LinkError(401, "Inicia sesión nuevamente.");
    const { data: { user } } = await createSupabaseUserClient(token).auth.getUser(token);
    if (!user) throw new LinkError(401, "Sesión inválida.");
    const { operationId, branchId, args, action } = await request.json();
    if (!uuid.test(operationId) || !uuid.test(branchId)) throw new LinkError(400, "Referencia inválida.");
    const client = createSupabaseUserClient(token);
    if (!paymentEnvironment() || !["prepare","check"].includes(action))
      throw new LinkError(400,"Operación no disponible.");
    if (action === "prepare") {
      if (args?.p_point !== true || args.p_branch_id !== branchId || args.p_client_operation_id !== operationId)
        throw new LinkError(400, "Operación inválida.");
      const {data: terminal} = await client.rpc("checkout_point_terminal", {p_branch_id: branchId});
      if (!terminal || terminal !== args.p_terminal_id) throw new LinkError(409, "Actualiza la terminal de esta sucursal.");
      const {data: assignment} = await supabaseAdmin.from("mercadopago_point_assignments").select("business_id").eq("branch_id", branchId).eq("terminal_id",terminal).single();
      if (!assignment) throw new LinkError(409, "Actualiza la vinculación.");
      if (paymentEnvironment() !== "production" ||
          !enabledForBusiness(assignment.business_id,process.env.MP_POINT_LIVE_BUSINESS_IDS))
        throw new LinkError(403,"Los nuevos cobros físicos están pausados para este negocio.");
      const connection = await liveConnection(assignment.business_id);
      const terminals = await listPhysicalTerminals(connection.access_token);
      if (!terminals.some(t => t.id === terminal && t.operating_mode === "PDV"))
        throw new LinkError(409, "Configura la terminal asignada en modo PDV antes de cobrar.");
      const {error} = await client.rpc("prepare_recoverable_web_sale", {p_args: args});
      if (error) throw new LinkError(409, error.code === "23505" ? "Hay un cobro pendiente en esta caja o terminal." : "No se pudo preparar el cobro. Revisa caja, precios y suscripción.");
      await dispatchPoint({p_operation:operationId,p_business:assignment.business_id,p_branch:branchId,
        p_cashier:user.id,p_merchant:String(connection.mercadopago_user_id),p_terminal:terminal},connection.access_token);
      return Response.json({status: "prepared"});
    }
    const { data, error } = await supabaseAdmin.from("pos_point_orders").select("*")
      .eq("operation_id", operationId).eq("cashier_id", user.id).eq("branch_id", branchId).maybeSingle();
    if (error || !data) throw new LinkError(404, "Cobro no disponible.");
    const scoped = await createSupabaseUserClient(token).rpc("list_recoverable_web_sales", { p_branch_id: branchId });
    if (scoped.error || !scoped.data?.some((row: { own: boolean; operation_id: string }) => row.own && row.operation_id === operationId))
      throw new LinkError(403, "Operación fuera de la caja activa.");
    return Response.json(await reconcilePoint(data));
  } catch (error) {
    return Response.json({ error: error instanceof LinkError ? error.message : "No se pudo verificar el cobro. Consulta la misma operación." },
      { status: error instanceof LinkError ? error.status : 503 });
  }
}
