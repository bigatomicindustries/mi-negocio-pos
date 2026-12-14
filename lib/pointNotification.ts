import "server-only";
import { reconcilePoint } from "@/lib/pointCheckoutServer";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { uuid } from "@/lib/pointLinkServer";

export async function reconcilePointNotification(id: string, referenceValue: unknown) {
  const orderId = id.toUpperCase();
  if (!/^ORD(?!TST)[A-Z0-9]{26}$/.test(orderId)) return new Response(null,{status:400});
  const reference = referenceValue;
  const query = supabaseAdmin.from("pos_point_orders").select("*");
  const { data, error } = await (typeof reference === "string" && uuid.test(reference) ? query.eq("operation_id", reference) : query.eq("order_id", orderId)).maybeSingle();
  if (error || !data) return new Response(null, { status: 503 });
  try {
    await reconcilePoint(data, orderId);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
