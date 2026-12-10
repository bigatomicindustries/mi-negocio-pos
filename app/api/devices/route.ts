import { isDevicePairingEnabled } from "@/lib/deviceEnvironment";
import { NextResponse } from "next/server";
import { createSupabaseUserClient } from "@/lib/supabaseUser";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { parseDevicePage, parseDeviceUsage, sliceDevicePage } from "@/lib/device-list";

export const runtime = "nodejs";


const NO_STORE = {
  "Cache-Control": "no-store",
};

function respuestaError(mensaje: string, status: number) {
  return NextResponse.json(
    { error: mensaje },
    {
      status,
      headers: NO_STORE,
    }
  );
}

function esEntornoDev(): boolean {
  return isDevicePairingEnabled();
}

export async function GET(request: Request) {
  // 1. Respetar la habilitación de vinculación del entorno.
  if (!esEntornoDev()) {
    return respuestaError(
      "La consulta de dispositivos todavía no está habilitada.",
      503
    );
  }

  // 2. Obtener el token de la sesión.
  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return respuestaError("No autorizado.", 401);
  }

  const accessToken = authorization.slice(7);

  if (!accessToken || accessToken.trim() !== accessToken) {
    return respuestaError("Token de acceso inválido.", 401);
  }

  const pagination = parseDevicePage(new URL(request.url).searchParams);
  if (!pagination) return respuestaError("Paginación o filtro inválido.", 400);

  try {
    // 3. Crear un cliente con los permisos del usuario.
    const supabaseUser = createSupabaseUserClient(accessToken);

    // 4. Verificar la sesión con Supabase Auth.
    const {
      data: { user },
      error: userError,
    } = await supabaseUser.auth.getUser(accessToken);

    if (userError || !user) {
      return respuestaError("Sesión inválida.", 401);
    }

    // 5. Verificar el perfil y los permisos del administrador.
    const { data: perfil, error: perfilError } = await supabaseUser
      .from("profiles")
      .select("id, role, active, business_id")
      .eq("id", user.id)
      .single();

    if (perfilError || !perfil) {
      return respuestaError(
        "No se pudo verificar tu perfil.",
        403
      );
    }

    if (!perfil.active || perfil.role !== "admin") {
      return respuestaError(
        "Solo un administrador activo puede consultar dispositivos.",
        403
      );
    }

    if (!perfil.business_id) {
      return respuestaError(
        "Tu usuario no tiene un negocio asignado.",
        403
      );
    }

    // 6. Verificar que el negocio esté activo.
    const { data: negocio, error: negocioError } =
      await supabaseUser
        .from("businesses")
        .select("id, active")
        .eq("id", perfil.business_id)
        .single();

    if (negocioError || !negocio || !negocio.active) {
      return respuestaError(
        "El negocio está suspendido o no está disponible.",
        403
      );
    }

    // 7. Consultar dispositivos usando service_role.
    // La clave administrativa permanece exclusivamente en el servidor.
    //
    // IMPORTANTE:
    // Filtrar siempre por el negocio del administrador autenticado.
    let query = supabaseAdmin
      .from("pos_devices")
      .select("id, name, platform, status, branch_id, created_at, linked_at, last_sync_at, revoked_at")
      .eq("business_id", perfil.business_id);
    if (pagination.status !== "all") query = query.eq("status", pagination.status);

    // The authenticated RPC is authoritative, independent of page and filter.
    const [usage, list] = await Promise.all([
      supabaseUser.rpc("get_my_device_usage"),
      query.order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(pagination.from, pagination.to),
    ]);
    const activeCount = parseDeviceUsage(usage.data);
    if (usage.error || activeCount === null) {
      console.error("Error consultando uso de dispositivos:", usage.error);
      return respuestaError("No se pudo verificar el uso de dispositivos del plan.", 500);
    }
    const { data: dispositivos, error: dispositivosError } = list;

    if (dispositivosError) {
      console.error(
        "Error consultando dispositivos:",
        dispositivosError
      );

      return respuestaError(
        "No se pudieron consultar los dispositivos.",
        500
      );
    }

    // 8. Devolver únicamente los datos necesarios para el listado.
    // Nunca devolver claves públicas, tokens ni información sensible.
    return NextResponse.json(
      {
        ...sliceDevicePage(dispositivos ?? [], pagination),
        activeCount,
      },
      {
        status: 200,
        headers: NO_STORE,
      }
    );
  } catch (error) {
    console.error(
      "Error inesperado consultando dispositivos:",
      error
    );

    return respuestaError(
      "Ocurrió un error al consultar los dispositivos.",
      500
    );
  }
}