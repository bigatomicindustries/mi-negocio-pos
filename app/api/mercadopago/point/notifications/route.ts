import { pointSignature } from "@/lib/pointSignature";
import { reconcilePointNotification } from "@/lib/pointNotification";

export async function POST(request: Request) {
  const id = new URL(request.url).searchParams.get("data.id") ?? "";
  if (new URL(request.url).searchParams.getAll("data.id").length!==1 || !pointSignature(request.headers.get("x-signature"), request.headers.get("x-request-id"), id, process.env.MP_POINT_WEBHOOK_SECRET ?? ""))
    return new Response(null, { status: 401 });
  const body = await request.json().catch(() => null);
  if (String(body?.data?.id).toLowerCase() !== id.toLowerCase()) return new Response(null, { status: 400 });
  if (body.type !== "order" || body.live_mode === false) return new Response(null, { status: 204 });
  return reconcilePointNotification(id, body.data.external_reference);
}
