import { isDeviceAuthEnabled, isDeviceSyncEnabled } from "@/lib/deviceEnvironment";
import { getMobileSyncDeviceId } from "@/lib/mobileSyncSession";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function catalog(request: Request) {
  if (!isDeviceAuthEnabled() || !isDeviceSyncEnabled()) return reply(503, { error: "Catálogo deshabilitado." });
  const match = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "");
  if (!match) return reply(401, { error: "Sesión requerida." });
  try {
    const device = await getMobileSyncDeviceId(match[1]);
    if (!device) return reply(401, { error: "Sesión vencida." });
    let product: string | null = null;
    if (request.method === "POST") {
      // The only accepted local identity for a newly downloaded product is its UUID.
      const reader = request.body?.getReader();
      if (!reader) return reply(400, { error: "Falta el producto." });
      const decoder = new TextDecoder();
      let body = "";
      let size = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > 512) { await reader.cancel(); return reply(413, { error: "Solicitud demasiado grande." }); }
        body += decoder.decode(chunk.value, { stream: true });
      }
      let input;
      try { input = JSON.parse(body + decoder.decode()); } catch { return reply(400, { error: "JSON inválido." }); }
      if (typeof input?.productId !== "string" || input.localProductId !== input.productId ||
          Object.keys(input).length !== 2 ||
          !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.productId))
        return reply(400, { error: "Identificador inválido." });
      product = input.productId;
    }
    const { data, error } = await supabaseAdmin.rpc("mobile_device_catalog", {
      p_device_id: device, p_link_product: product,
    });
    if (!error) return reply(200, data);
    const status = ({ "42501": 403, P0002: 404, "23505": 409 } as Record<string, number>)[error.code] ?? 503;
    return reply(status, { error: "No se pudo completar la consulta de catálogo." });
  } catch {
    return reply(503, { error: "Catálogo temporalmente no disponible." });
  }
}
export const GET = catalog;
export const POST = catalog;
