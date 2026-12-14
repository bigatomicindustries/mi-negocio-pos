"use client";

import ActionIcon from "@/components/ActionIcon";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import PointSandbox from "./PointSandbox";

const entornoDePrueba = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") === "https://pablbrladwjuczhazsms.supabase.co";

function avisoAutorizacion(params: URLSearchParams) {
  const estado = params.get("mp_connection");
  // The status endpoint alone determines whether a connection exists.
  if (estado === "success") return "";
  if (estado === "cancelled") return "Autorización cancelada.";
  switch (params.get("reason")) {
    case "account_environment":
      return entornoDePrueba
        ? "Usa una cuenta de vendedor de prueba de México para esta integración."
        : "Usa la cuenta de Mercado Pago de tu negocio en México.";
    case "invalid_state":
    case "oauth_session_expired":
    case "missing_parameters":
      return "La solicitud de conexión ya no es válida. Vuelve a iniciarla desde esta página.";
    case "unauthorized":
      return "Solo un administrador del negocio puede autorizar la conexión.";
    case "configuration":
      return "Falta configurar la conexión con Mercado Pago. Contacta a soporte.";
    default:
      return "No pudimos completar la conexión. Verifica la cuenta e inténtalo de nuevo.";
  }
}

type MercadoPagoStatus = {
  connected: boolean;
  reconnect_required?: boolean;
  mercadopago_user_id?: string;
  expires_at?: string | null;
  connected_at?: string | null;
};

type MercadoPagoTerminal = {
  id: string;
  pos_id: number | string | null;
  store_id: string | null;
  external_pos_id: string | null;
  operating_mode: string | null;
};

type MercadoPagoTerminalsResponse = {
  terminals: MercadoPagoTerminal[];
  total: number;
  assignments?: {branch_id:string;terminal_id:string;store_id:string|null;pos_id:string|null}[];
};

export default function IntegracionesPage() {
  const router = useRouter();
  const { perfil, negocio, sucursales } = useAuth();
  const [assignments, setAssignments] = useState<{branch_id:string;terminal_id:string;store_id:string|null;pos_id:string|null}[]>([]);
  const [selection,setSelection] = useState<Record<string,string>>({});
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState("");
  const [oauthNotice,setOauthNotice] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("mp_connection")) return;
    setOauthNotice(avisoAutorizacion(params));
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const [conectando, setConectando] =
    useState(false);

  const [cargandoEstado, setCargandoEstado] =
    useState(true);

  const [estadoMercadoPago, setEstadoMercadoPago] =
    useState<MercadoPagoStatus | null>(null);

  const [terminales, setTerminales] =
    useState<MercadoPagoTerminal[]>([]);

  const [cargandoTerminales, setCargandoTerminales] =
    useState(false);

  const [errorTerminales, setErrorTerminales] =
    useState("");

  const [error, setError] =
    useState("");

  useEffect(() => {
    if (!perfil) return;

    if (perfil.role !== "admin") {
      router.replace("/");
      return;
    }

    void cargarEstadoMercadoPago();
  }, [perfil?.id, perfil?.role, router]);

  async function obtenerSesion() {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (
      sessionError ||
      !session?.access_token
    ) {
      throw new Error(
        "Tu sesión ha expirado. Inicia sesión nuevamente."
      );
    }

    return session;
  }

  async function cargarEstadoMercadoPago() {
    try {
      setCargandoEstado(true);
      setError("");

      const session = await obtenerSesion();

      const response = await fetch(
        "/api/mercadopago/oauth/status",
        {
          method: "GET",
          headers: {
            Authorization:
              `Bearer ${session.access_token}`,
          },
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data?.error ||
            "No se pudo consultar la integración con Mercado Pago."
        );
      }

      setEstadoMercadoPago(data);

      if (data.connected && !entornoDePrueba) {
        await cargarTerminales(
          session.access_token
        );
      } else {
        setTerminales([]);
      }
    } catch (error: any) {
      console.error(
        "Error consultando Mercado Pago:",
        error
      );

      setError(
        error?.message ||
          "No se pudo consultar Mercado Pago."
      );
    } finally {
      setCargandoEstado(false);
    }
  }

  async function cargarTerminales(
    sessionToken: string
  ) {
    try {
      setCargandoTerminales(true);
      setErrorTerminales("");

      const response = await fetch(
        "/api/mercadopago/terminals",
        {
          method: "GET",
          headers: {
            Authorization:
              `Bearer ${sessionToken}`,
          },
          cache: "no-store",
        }
      );

      const data =
        (await response.json()) as
          MercadoPagoTerminalsResponse & {
            error?: string;
          };

      if (!response.ok) {
        throw new Error(
          data?.error ||
            "No se pudieron consultar las terminales Point."
        );
      }

      setAssignments(Array.isArray(data.assignments)?data.assignments:[]);
      setSelection({});
      setTerminales(
        Array.isArray(data.terminals)
          ? data.terminals
          : []
      );
    } catch (error: any) {
      console.error(
        "Error consultando terminales Point:",
        error
      );

      setTerminales([]);

      setErrorTerminales(
        error?.message ||
          "No se pudieron consultar las terminales Point."
      );
    } finally {
      setCargandoTerminales(false);
    }
  }

  async function saveLink(branchId:string,terminalId:string,action:"link"|"unlink"|"enable_pdv"){
    if(saving)return;
    if(action==="unlink"&&!window.confirm("¿Quitar la asignación de esta terminal del POS?"))return;
    setSaving(true);setNotice("");
    try{const session=await obtenerSesion();const res=await fetch("/api/mercadopago/terminals",{method:"POST",headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify({branchId,terminalId,action})});const body=await res.json();if(!res.ok)throw new Error(body.error??"No se guardó la asignación.");await cargarTerminales(session.access_token);setNotice(action==="enable_pdv"?"Modo PDV solicitado. Reinicia la terminal y actualiza la lista.":action==="link"?"Terminal física vinculada a la sucursal.":"Asignación eliminada.");}catch(e){setNotice(e instanceof Error?e.message:"No se pudo guardar.");}finally{setSaving(false);}
  }
  async function conectarMercadoPago() {
    try {
      setConectando(true);
      setError("");

      const session = await obtenerSesion();

      const response = await fetch(
        "/api/mercadopago/oauth/connect",
        {
          method: "POST",
          headers: {
            Authorization:
              `Bearer ${session.access_token}`,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data?.error ||
            "No se pudo iniciar la conexión con Mercado Pago."
        );
      }

      if (
        !data.success ||
        typeof data.authorization_url !== "string" ||
        !data.authorization_url
      ) {
        throw new Error(
          "Mercado Pago no devolvió una URL de autorización válida."
        );
      }

      window.location.href =
        data.authorization_url;
    } catch (error: any) {
      console.error(
        "Error conectando Mercado Pago:",
        error
      );

      setError(
        error?.message ||
          "No se pudo conectar Mercado Pago."
      );

      setConectando(false);
    }
  }

  function formatearFecha(
    fecha?: string | null
  ) {
    if (!fecha) return null;

    const date = new Date(fecha);

    if (Number.isNaN(date.getTime())) {
      return null;
    }

    return new Intl.DateTimeFormat(
      "es-MX",
      {
        dateStyle: "medium",
        timeStyle: "short",
      }
    ).format(date);
  }

  if (!perfil) {
    return (
      <main className="min-h-screen bg-slate-50 px-6 py-12">
        <div className="mx-auto max-w-5xl">
          <p className="text-slate-500">
            Cargando...
          </p>
        </div>
      </main>
    );
  }

  if (perfil.role !== "admin") {
    return null;
  }

  const conectado =
    estadoMercadoPago?.connected === true;

  const fechaConexion =
    formatearFecha(
      estadoMercadoPago?.connected_at
    );

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-12">
      <div className="mx-auto max-w-5xl">
        <div>
          <Link href="/configuracion" className="mb-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">← Volver a Configuración</Link>
          <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
            {negocio?.name || "Mi negocio"}
          </p>

          <h1 className="mt-2 text-3xl font-bold text-slate-900">
            Integraciones
          </h1>

          <p className="mt-2 max-w-2xl text-slate-500">
            Conecta servicios externos con tu punto
            de venta.
          </p>
        </div>

        {entornoDePrueba && (
          <p className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <strong>Entorno de prueba.</strong> Autoriza únicamente una cuenta ficticia de vendedor de México.
            Para probar Point, usa la terminal virtual de esta página.
          </p>
        )}
        {oauthNotice && <p role="status" className="mt-5 rounded-xl border p-4">{oauthNotice}</p>}
        {estadoMercadoPago?.reconnect_required && <p className="mt-5 rounded-xl border border-amber-300 p-4">Renueva la autorización de Mercado Pago para volver a conectar esta cuenta.</p>}
        {error && (
          <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="mt-10">
          <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">

            {/* ENCABEZADO MERCADO PAGO */}

            <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-xl">
                    <ActionIcon name="credit-card" />
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="text-xl font-bold text-slate-900">
                        Mercado Pago
                      </h2>

                      {!cargandoEstado && (
                        conectado ? (
                          <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                            ● Conectado
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                            No conectado
                          </span>
                        )
                      )}
                    </div>

                    <p className="mt-1 text-sm text-slate-500">
                      Cobros con tarjeta desde tu POS
                    </p>
                  </div>
                </div>

                {cargandoEstado ? (
                  <p className="mt-5 text-sm text-slate-500">
                    Consultando conexión...
                  </p>
                ) : conectado ? (
                  <div className="mt-5 space-y-2">
                    <p className="text-sm leading-6 text-slate-600">
                      La cuenta de Mercado Pago de tu
                      negocio está vinculada correctamente.
                    </p>

                    {estadoMercadoPago
                      ?.mercadopago_user_id && (
                      <p className="text-sm text-slate-500">
                        ID de Mercado Pago:{" "}
                        <span className="font-medium text-slate-700">
                          {
                            estadoMercadoPago
                              .mercadopago_user_id
                          }
                        </span>
                      </p>
                    )}

                    {fechaConexion && (
                      <p className="text-sm text-slate-500">
                        Conectado el:{" "}
                        <span className="font-medium text-slate-700">
                          {fechaConexion}
                        </span>
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-5 max-w-xl text-sm leading-6 text-slate-600">
                    {entornoDePrueba
                      ? "Conecta el vendedor de prueba que corresponde a este negocio."
                      : "Conecta la cuenta de Mercado Pago de tu negocio para recibir pagos de tus clientes desde el punto de venta."}
                  </p>
                )}
              </div>

              <div className="shrink-0">
                {cargandoEstado ? (
                  <button
                    type="button"
                    disabled
                    className="rounded-xl bg-slate-200 px-5 py-3 font-semibold text-slate-500"
                  >
                    Consultando...
                  </button>
                ) : conectado ? (
                  <button
                    type="button"
                    onClick={() =>
                      void conectarMercadoPago()
                    }
                    disabled={conectando}
                    className="rounded-xl border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    {conectando
                      ? "Abriendo..."
                      : "Volver a autorizar"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      void conectarMercadoPago()
                    }
                    disabled={conectando}
                    className="rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {conectando
                      ? "Conectando..."
                      : "Conectar Mercado Pago"}
                  </button>
                )}
              </div>
            </div>

            {conectado && !entornoDePrueba && <section className="mt-7 border-t border-slate-200 pt-6">
              <h3 className="font-semibold">Vincular terminal física por sucursal</h3>
              <p className="mt-1 text-sm text-slate-600">Selecciona una terminal de tu cuenta real. Las ventas de esta sucursal podrán enviar el importe a la terminal en modo PDV.</p>
              <button type="button" disabled={cargandoEstado||saving} onClick={()=>void cargarEstadoMercadoPago()} className="mt-3 rounded-lg border px-4 py-2 text-sm">Actualizar terminales</button>
              {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
              {errorTerminales ? <p className="mt-3 text-sm text-red-700">No se puede verificar la cuenta o sus terminales. Renueva la conexión si es necesario.</p> : sucursales.filter(b=>b.active).map(branch=>{const assigned=assignments.find(a=>a.branch_id===branch.id);const chosen=selection[branch.id]??assigned?.terminal_id??"";const available=terminales.find(t=>t.id===assigned?.terminal_id);return <div key={branch.id} className="mt-3 rounded-xl border p-4"><p className="font-semibold">{branch.name}</p>{assigned&&<p className="mt-1 text-xs break-all">{available?"Vinculada: ":"No disponible en la cuenta: "}{assigned.terminal_id} {available?.operating_mode??""}</p>}<label className="mt-3 block text-sm">Terminal de Mercado Pago<select className="mt-1 w-full rounded-lg border p-2" disabled={saving||cargandoTerminales} value={chosen} onChange={e=>setSelection(v=>({...v,[branch.id]:e.target.value}))}><option value="">Seleccionar terminal</option>{assigned&&!available&&<option value={assigned.terminal_id} disabled>{assigned.terminal_id} (no disponible)</option>}{terminales.map(t=><option key={t.id} value={t.id}>{t.id} · {t.operating_mode??"Sin modo"}</option>)}</select></label><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={saving||cargandoTerminales||!terminales.some(t=>t.id===chosen)||chosen===assigned?.terminal_id} onClick={()=>void saveLink(branch.id,chosen,"link")} className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-40">Vincular terminal</button>{assigned&&<button type="button" disabled={saving} className="rounded-lg border px-4 py-2" onClick={()=>void saveLink(branch.id,assigned.terminal_id,"unlink")}>Desvincular</button>}</div>{available&&available.operating_mode!=="PDV"&&<p className="mt-2 text-xs text-amber-700"><button type="button" disabled={saving} onClick={()=>void saveLink(branch.id,assigned!.terminal_id,"enable_pdv")} className="rounded-lg border px-3 py-2">Activar modo PDV</button> Reinicia la terminal después del cambio para recibir los cobros de Ventas.</p>}</div>})}
              {!terminales.length && !cargandoTerminales && <p className="mt-3 text-sm">Inicia sesión en la terminal Point con tu cuenta real, asigna la sucursal y caja en Mercado Pago y actualiza la lista.</p>}
            </section>}
            {/* TERMINALES POINT */}

            {conectado && !entornoDePrueba && (
              <div className="mt-7 border-t border-slate-200 pt-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="font-semibold text-slate-900">
                      Terminales Point
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                      Terminales asociadas a esta cuenta
                      de Mercado Pago.
                    </p>
                  </div>

                  {!cargandoTerminales && (
                    <span className="w-fit rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                      {terminales.length}{" "}
                      {terminales.length === 1
                        ? "terminal"
                        : "terminales"}
                    </span>
                  )}
                </div>

                {cargandoTerminales ? (
                  <div className="mt-5 rounded-2xl bg-slate-50 p-5">
                    <p className="text-sm text-slate-500">
                      Consultando terminales Point...
                    </p>
                  </div>
                ) : errorTerminales ? (
                  <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-5">
                    <p className="font-medium text-red-800">
                      No pudimos consultar las terminales
                    </p>

                    <p className="mt-1 text-sm text-red-700">
                      {errorTerminales}
                    </p>
                  </div>
                ) : terminales.length === 0 ? (
                  <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-5">
                    <p className="font-medium text-slate-800">
                      No se encontraron terminales Point
                    </p>

                    <p className="mt-1 text-sm leading-6 text-slate-500">
                      No hay terminales Point disponibles
                      en esta cuenta de Mercado Pago o
                      todavía no están disponibles para
                      la integración.
                    </p>
                  </div>
                ) : (
                  <div className="mt-5 grid gap-4">
                    {terminales.map((terminal) => {
                      const modo =
                        terminal.operating_mode
                          ?.toUpperCase() ||
                        "DESCONOCIDO";

                      const modoPDV =
                        modo === "PDV";

                      return (
                        <div
                          key={terminal.id}
                          className="rounded-2xl border border-slate-200 bg-slate-50 p-5"
                        >
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-semibold text-slate-900">
                                  Point
                                </p>

                                <span
                                  className={
                                    modoPDV
                                      ? "rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700"
                                      : "rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700"
                                  }
                                >
                                  {modo}
                                </span>
                              </div>

                              <p className="mt-3 break-all text-sm text-slate-600">
                                <span className="font-medium text-slate-700">
                                  Terminal:
                                </span>{" "}
                                {terminal.id}
                              </p>

                              {terminal.store_id && (
                                <p className="mt-1 text-sm text-slate-500">
                                  Store ID:{" "}
                                  {terminal.store_id}
                                </p>
                              )}

                              {terminal.pos_id !== null &&
                                terminal.pos_id !== undefined && (
                                  <p className="mt-1 text-sm text-slate-500">
                                    POS ID:{" "}
                                    {terminal.pos_id}
                                  </p>
                                )}

                              {terminal.external_pos_id && (
                                <p className="mt-1 text-sm text-slate-500">
                                  External POS ID:{" "}
                                  {
                                    terminal.external_pos_id
                                  }
                                </p>
                              )}
                            </div>

                            <div className="shrink-0">
                              {modoPDV ? (
                                <span className="text-sm font-semibold text-green-700">
                                  Modo PDV detectado
                                </span>
                              ) : (
                                <span className="text-sm font-semibold text-amber-700">
                                  Requiere modo PDV
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {entornoDePrueba &&
          perfil?.role === "admin" && <PointSandbox />}
      </div>
    </main>
  );
}