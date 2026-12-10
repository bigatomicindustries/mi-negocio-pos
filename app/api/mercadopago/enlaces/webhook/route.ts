import { validCheckoutSignature } from "@/lib/checkoutSignature";
import { verifyPayment, responseError } from "@/lib/checkoutServer";
import { uuid } from "@/lib/pointLinkServer";

export async function POST(request: Request) {
  const query = new URL(request.url).searchParams;
  const id = query.get("data.id") ?? "",
    ref = query.get("request") ?? "";
  const requestId = request.headers.get("x-request-id");
  if (
    !uuid.test(ref) ||
    !validCheckoutSignature(
      id,
      requestId,
      request.headers.get("x-signature"),
      process.env.MP_LINK_WEBHOOK_SECRET,
    )
  )
    return new Response(null, { status: 401 });
  try {
    await verifyPayment(ref, id);
    return new Response(null, { status: 200 });
  } catch (e) {
    return responseError(e);
  }
}
