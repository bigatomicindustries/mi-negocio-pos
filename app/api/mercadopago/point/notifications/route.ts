import { verifyWebhook } from "@/lib/billing-provider";
import { reconcilePoint } from "@/lib/pointCheckoutServer";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { uuid } from "@/lib/pointLinkServer";

export async function POST(request: Request) {
  const id = new URL(request.url).searchParams.get("data.id") ?? "";
  if (!verifyWebhook(request.headers.get("x-signature"), request.headers.get("x-request-id"), id, process.env.MP_POINT_WEBHOOK_SECRET ?? ""))
    return new Response(null, { status: 401 });
  const body = await request.json().catch(() => null);
  if (String(body?.data?.id).toLowerCase() !== id.toLowerCase()) return new Response(null, { status: 400 });
  if (body.type !== "order" || body.live_mode === false) return new Response(null, { status: 204 });
  const orderId = id.toUpperCase();
  const reference = body.data.external_reference;
  const query = supabaseAdmin.from("pos_point_orders").select("*");
  const { data, error } = await (uuid.test(reference) ? query.eq("operation_id", reference) : query.eq("order_id", orderId)).maybeSingle();
  if (error || !data) return new Response(null, { status: 503 });
  try {
    await reconcilePoint(data, orderId);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
