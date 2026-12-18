import { checkoutSignatureResult } from "@/lib/checkoutSignature";
import { verifyPayment, responseError } from "@/lib/checkoutServer";
import { uuid } from "@/lib/pointLinkServer";

export async function POST(request: Request) {
  const query = new URL(request.url).searchParams;
  const id = query.get("data.id") ?? "",
    ref = query.get("request") ?? "";
  const requestId = request.headers.get("x-request-id");
  const reason = !uuid.test(ref) ? "invalid_reference" : checkoutSignatureResult(
    id, requestId, request.headers.get("x-signature"), process.env.MP_LINK_WEBHOOK_SECRET,
  );
  if (reason !== "verified") {
    console.warn("MP_WEBHOOK_DIAGNOSTIC", { route: "checkout_link", reason });
    return new Response(null, { status: 401 });
  }
  console.info("MP_WEBHOOK_DIAGNOSTIC", { route: "checkout_link", reason });
  try {
    await verifyPayment(ref, id);
    console.info("MP_WEBHOOK_DIAGNOSTIC", { route: "checkout_link", reason: "reconciled" });
    return new Response(null, { status: 200 });
  } catch (e) {
    return responseError(e);
  }
}
