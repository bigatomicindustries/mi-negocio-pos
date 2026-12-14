import { pointSignature } from "@/lib/pointSignature";
import { BillingError, verifyWebhook, type Invoice } from "@/lib/billing-provider";
import { billingConfig, billingFailure, mpRead, confirmAgreement, recordInvoice } from "@/lib/billing-server";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const id = new URL(request.url).searchParams.get("data.id") ?? "";
    if (body?.type === "order") {
      const secrets = [process.env.MP_POINT_WEBHOOK_SECRET, process.env.MERCADOPAGO_WEBHOOK_SECRET, process.env.MP_V1_WEBHOOK_SECRET];
      const signed = new URL(request.url).searchParams.getAll("data.id").length===1 && secrets.some(secret => secret && pointSignature(request.headers.get("x-signature"), request.headers.get("x-request-id"), id, secret));
      if (!signed) {
        console.warn("MP_WEBHOOK_DIAGNOSTIC", { route: "shared_point", reason: "signature_rejected" });
        throw new BillingError(401, "Firma inválida.");
      }
      console.info("MP_WEBHOOK_DIAGNOSTIC", { route: "shared_point", reason: "verified" });
      if (String(body.data?.id).toLowerCase() !== id.toLowerCase()) throw new BillingError(400, "Notificación inválida.");
      if (body.live_mode === false) return new Response(null, {status: 204});
      const { reconcilePointNotification } = await import("@/lib/pointNotification");
      return await reconcilePointNotification(id, body.data.external_reference);
    }
    const config = billingConfig();
    if (!verifyWebhook(request.headers.get("x-signature"), request.headers.get("x-request-id"), id, config.secret)) {
      console.warn("MP_WEBHOOK_DIAGNOSTIC", { route: "shared_billing", reason: "signature_rejected", hasSignature: !!request.headers.get("x-signature"), hasRequestId: !!request.headers.get("x-request-id"), hasDataId: !!id });
      throw new BillingError(401, "Firma inválida.");
    }
    console.info("MP_WEBHOOK_DIAGNOSTIC", { route: "shared_billing", reason: "verified" });
    if (!body || String(body.data?.id) !== id) throw new BillingError(400, "Notificación inválida.");
    if (body.type === "subscription_preapproval") {
      await confirmAgreement(id);
    } else if (body.type === "subscription_authorized_payment") {
      const invoice = await mpRead<Invoice>("/authorized_payments/" + encodeURIComponent(id));
      if (String(invoice.id) !== id) throw new BillingError(409, "Cuota inválida.");
      await recordInvoice(invoice);
    } else if (body.type === "payment") {
      const invoices = await mpRead<{ results: Invoice[] }>("/authorized_payments/search?payment_id=" + encodeURIComponent(id));
      const matching = invoices.results.filter(invoice => String(invoice.payment?.id) === id);
      // The invoice topic independently delivers the canonical recurring payment.
      for (const invoice of matching) await recordInvoice(invoice);
    }
    return Response.json({ received: true });
  } catch (e) { return billingFailure(e); }
}
