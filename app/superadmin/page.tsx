"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "next/navigation";
import Link from "next/link";
import CrmModal from "@/components/crm/CrmModal";

type NegocioPlataforma = {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  created_at: string;
};

export default function SuperAdminPage() {
  const router = useRouter();

  const {
    cargando: cargandoAuth,
    esPlatformAdmin,
    negocio: negocioActual,
  } = useAuth();

  const [negocios, setNegocios] = useState<
    NegocioPlataforma[]
  >([]);

  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState("todos");
  const [prospectosCaptados, setProspectosCaptados] = useState<number | null>(null);
  const [errorProspectos, setErrorProspectos] = useState(false);

  useEffect(() => {
    if (cargandoAuth || !esPlatformAdmin) return;
    let active = true;
    setProspectosCaptados(null);
    setErrorProspectos(false);
    async function cargarProspectos() {
      try {
        // Count the same unique prospects as the CRM list, across all dates.
        const { count, error } = await supabase.from("crm_prospectos_unicos")
          .select("id", { count: "exact", head: true });
        if (error || count === null) throw error ?? new Error("Conteo no disponible");
        if (active) setProspectosCaptados(count);
      } catch {
        if (active) setErrorProspectos(true);
      }
    }
    void cargarProspectos();
    return () => { active = false; };
  }, [cargandoAuth, esPlatformAdmin]);
  const [error, setError] = useState("");
  const [paraEliminar, setParaEliminar] = useState<NegocioPlataforma | null>(null);
  const [confirmacionNombre, setConfirmacionNombre] = useState("");
  const [errorEliminar, setErrorEliminar] = useState("");
  const [eliminando, setEliminando] = useState(false);
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    if (!aviso) return;
    const timeout = window.setTimeout(() => setAviso(""), 5000);
    return () => window.clearTimeout(timeout);
  }, [aviso]);
  const [actualizando, setActualizando] =
  useState<string | null>(null);

useEffect(() => {
  if (cargandoAuth) return;

  if (!esPlatformAdmin) {
    router.replace("/");
    return;
  }

  async function cargarNegocios() {
      try {
        setCargando(true);
        setError("");

        const {
          data,
          error: rpcError,
        } = await supabase.rpc(
          "get_platform_businesses"
        );

        if (rpcError) {
          throw rpcError;
        }

        setNegocios(
          (data as NegocioPlataforma[]) ?? []
        );
      } catch (error: any) {
console.error(
  "Error cambiando estado:",
  error
);

        setError(
          error?.message ||
            "No se pudieron cargar los negocios."
        );
      } finally {
        setCargando(false);
      }
    }

    cargarNegocios();
}, [
  cargandoAuth,
  esPlatformAdmin,
  router,
]);

  async function cambiarEstado(
  negocio: NegocioPlataforma
) {
  const accion = negocio.active
    ? "suspender"
    : "reactivar";

  const confirmado = window.confirm(
    `¿Seguro que quieres ${accion} "${negocio.name}"?`
  );

  if (!confirmado) return;

  try {
    setActualizando(negocio.id);
    setError("");

    const { error: rpcError } =
      await supabase.rpc(
        "set_business_active",
        {
          target_business_id: negocio.id,
          new_active: !negocio.active,
        }
      );

    if (rpcError) {
      throw rpcError;
    }

    setNegocios((actuales) =>
      actuales.map((item) =>
        item.id === negocio.id
          ? {
              ...item,
              active: !item.active,
            }
          : item
      )
    );
  } catch (error: any) {
    console.error(
      "Error cambiando estado:",
      error
    );

    setError(
      error?.message ||
        "No se pudo cambiar el estado del negocio."
    );
  } finally {
    setActualizando(null);
  }
}

  function abrirEliminar(negocio: NegocioPlataforma) {
    if (negocioActual?.id === negocio.id || actualizando || eliminando) return;
    setConfirmacionNombre("");
    setErrorEliminar("");
    setAviso("");
    setParaEliminar(negocio);
  }

  function cerrarEliminar() {
    if (eliminando) return;
    setParaEliminar(null);
    setConfirmacionNombre("");
    setErrorEliminar("");
  }

  async function eliminarNegocio(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!esPlatformAdmin || !paraEliminar || eliminando || confirmacionNombre !== paraEliminar.name || negocioActual?.id === paraEliminar.id) return;
    const objetivo = paraEliminar;
    setEliminando(true);
    setErrorEliminar("");
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) throw new Error("Tu sesión expiró. Inicia sesión nuevamente.");
      const response = await fetch("/api/superadmin/delete-business", {
        method: "POST",
        headers: { Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ businessId: objetivo.id, confirmationName: confirmacionNombre }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "No se confirmó la eliminación. Recarga o reintenta desde este modal.");
      if (result?.id !== objetivo.id) throw new Error("No se pudo verificar la eliminación. Recarga antes de volver a intentar.");
      setNegocios(actuales => actuales.filter(n => n.id !== objetivo.id));
      setParaEliminar(null);
      setConfirmacionNombre("");
      setAviso(`Se eliminó el negocio "${objetivo.name}", sus usuarios y datos asociados.`);
    } catch (err: unknown) {
      const mensaje = err && typeof err === "object" && "message" in err ? String(err.message) : "";
      setErrorEliminar(mensaje || "No se pudo eliminar el negocio. No se confirmó la eliminación.");
    } finally {
      setEliminando(false);
    }
  }

  const activos = negocios.filter(n => n.active).length;
  const visibles = negocios.filter(n => (estadoFiltro === "todos" || n.active === (estadoFiltro === "activos")) && [n.name, n.slug, n.id].some(v => v.toLocaleLowerCase("es-MX").includes(busqueda.trim().toLocaleLowerCase("es-MX"))));
  if (cargandoAuth || !esPlatformAdmin) return null;
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-green-600">
              Administración SaaS
            </p>
            <h1 className="mt-2 text-3xl font-bold text-slate-900">
              Centro de control
            </h1>
          </div>
          {esPlatformAdmin && (
            <nav aria-label="Accesos comerciales" className="flex flex-wrap items-center gap-3">
              <Link href="/superadmin/tablero" className="rounded-xl bg-green-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-green-800">CRM</Link>
            </nav>
          )}
        </div>
        <p className="mt-2 text-slate-500">
          Administra los negocios y supervisa la operación comercial.
        </p>


        {cargando && (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-slate-500">
              Cargando negocios...
            </p>
          </div>
        )}

        {error && (
          <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-6">
            <p className="font-semibold text-red-700">
              Acceso no disponible
            </p>

            <p className="mt-1 text-sm text-red-600">
              {error}
            </p>
          </div>
        )}

        {!cargando && !error && (
          <>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-sm text-slate-500">
                  Negocios
                </p>

                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {negocios.length}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-sm text-slate-500">
                  Activos
                </p>

                <p className="mt-2 text-3xl font-bold text-green-600">
                  {
                    negocios.filter(
                      (negocio) => negocio.active
                    ).length
                  }
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-sm text-slate-500">
                  Suspendidos
                </p>

                <p className="mt-2 text-3xl font-bold text-amber-600">
                  {
                    negocios.filter(
                      (negocio) => !negocio.active
                    ).length
                  }
                </p>
              </div>
              {esPlatformAdmin && (
                <Link href="/superadmin/prospectos"
                  aria-label="Ver prospectos captados en el CRM"
                  className="block min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-[box-shadow,border-color] hover:border-emerald-400 hover:shadow-[0_0_18px_rgba(16,185,129,0.25)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
                  <p className="text-sm text-slate-500">Prospectos captados</p>
                  <p className="mt-2 text-3xl font-bold text-slate-900" aria-live="polite">
                    {prospectosCaptados !== null ? prospectosCaptados.toLocaleString("es-MX") : errorProspectos ? "—" : "…"}
                  </p>
                  {errorProspectos && <p className="mt-1 text-xs text-slate-500">Conteo no disponible</p>}
                </Link>
              )}
            </div>

            <section aria-label="Resumen operativo" className="mt-4 grid gap-3 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-sm font-semibold">Disponibilidad de negocios</h2>
                <p className="mt-2 text-2xl font-bold tabular-nums text-emerald-700">{negocios.length ? Math.round(activos / negocios.length * 100) + "%" : "Sin registros"}</p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-amber-100"><div className="h-full bg-emerald-600" style={{width: (negocios.length ? activos / negocios.length * 100 : 0) + "%"}} /></div>
                <p className="mt-2 text-xs text-slate-500">{activos} activos · {negocios.length - activos} suspendidos. Estado de acceso, no de pago.</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-sm font-semibold">Operación comercial</h2>
                <div className="mt-3 flex flex-wrap gap-2 text-sm font-semibold text-emerald-700">
                  <Link className="rounded-lg bg-emerald-50 px-3 py-2 hover:bg-emerald-100" href="/superadmin/tablero">Indicadores CRM</Link>
                  <Link className="rounded-lg bg-emerald-50 px-3 py-2 hover:bg-emerald-100" href="/superadmin/centro-trabajo">Agenda de hoy</Link>
                  <Link className="rounded-lg bg-emerald-50 px-3 py-2 hover:bg-emerald-100" href="/superadmin/oportunidades">Pipeline</Link>
                </div>
              </div>
            </section>
            <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 px-4 py-3">
                <h2 className="font-bold text-slate-900">
                  Negocios registrados <span className="ml-2 text-xs font-medium text-slate-500">{visibles.length} de {negocios.length}</span>
                </h2>
                <div className="mt-3 flex flex-wrap gap-2"><input type="search" aria-label="Buscar negocio" placeholder="Buscar nombre, slug o ID" value={busqueda} onChange={e => setBusqueda(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" /><select aria-label="Filtrar estado de negocio" value={estadoFiltro} onChange={e => setEstadoFiltro(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="todos">Todos los estados</option><option value="activos">Activos</option><option value="suspendidos">Suspendidos</option></select></div>
              </div>

              {visibles.length === 0 ? (
                <div className="px-6 py-12 text-center text-slate-500">
                  No hay negocios con estos criterios.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3">
                          Negocio
                        </th>



                        <th className="px-4 py-3">
                          Estado
                        </th>

                        <th className="px-4 py-3">
                          Registro
                        </th>

                        <th className="px-4 py-3 text-right">
  Acciones
</th>

                      </tr>
                    </thead>

                    <tbody>
                      {visibles.map((negocio) => (
                        <tr
                          key={negocio.id}
                          className="cursor-pointer border-t border-slate-100 transition-colors hover:bg-slate-50 focus-within:bg-slate-50"
                          onClick={event => {
                            if (event.defaultPrevented || event.button !== 0 ||
                              (event.target instanceof Element && event.target.closest("a,button,input,select,textarea,label,[role='button']"))) return;
                            if (window.getSelection()?.toString()) return;
                            router.push(`/superadmin/negocios/${negocio.id}`);
                          }}
                        >
                          <td className="px-4 py-3">
                            <Link href={`/superadmin/negocios/${negocio.id}`}
                              className="font-semibold text-slate-900 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
                              {negocio.name}
                            </Link>


                          </td>



                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                                negocio.active
                                  ? "bg-green-50 text-green-700"
                                  : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {negocio.active
                                ? "Activo"
                                : "Suspendido"}
                            </span>
                          </td>

<td className="px-4 py-3 text-sm text-slate-500">
  {new Date(
    negocio.created_at
  ).toLocaleDateString(
    "es-MX"
  )}
</td>

<td className="px-4 py-3">
  <div className="flex justify-end gap-2">
    <Link
      href={`/superadmin/negocios/${negocio.id}`}
      className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-200"
    >
      Ver
    </Link>

    <button
      type="button"
      onClick={() =>
        cambiarEstado(negocio)
      }
      disabled={
        Boolean(actualizando) || eliminando
      }
      className={`rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
        negocio.active
          ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
          : "bg-green-50 text-green-700 hover:bg-green-100"
      }`}
    >
      {actualizando === negocio.id
        ? "Guardando..."
        : negocio.active
          ? "Suspender"
          : "Reactivar"}
    </button>
    <button type="button" onClick={() => abrirEliminar(negocio)} disabled={Boolean(actualizando) || eliminando || negocioActual?.id === negocio.id} title={negocioActual?.id === negocio.id ? "No puedes eliminar tu propio negocio" : "Eliminar negocio definitivamente"} aria-label={`Eliminar ${negocio.name}`} className="inline-flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-lg bg-red-600 text-white transition hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-40">
      <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
    </button>
  </div>
</td>

                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {paraEliminar && <CrmModal
        open={true}
        title="Eliminar negocio definitivamente"
        description={paraEliminar.name}
        onClose={cerrarEliminar}
        busy={eliminando}
        backdropDismiss={{ dirty: false, preserveLayout: true }}
        closeLabel="Cerrar"
      >
        <form onSubmit={eliminarNegocio} className="space-y-4">
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
            <p className="font-bold">Esta acción es irreversible.</p>
            <p className="mt-2 text-sm">Se eliminarán las sucursales, productos, ventas, inventario, cajas, CRM del negocio, accesos y demás datos operativos asociados a <strong>{paraEliminar.name}</strong>. También se eliminarán permanentemente las cuentas de autenticación, presupuestos personales, tarjetas, movimientos y metas de los usuarios vinculados, además de los archivos del catálogo.</p>
            <p className="mt-2 text-sm">Las suscripciones externas verificables se cancelarán antes del borrado. Si una referencia no se puede verificar o un usuario tiene datos compartidos con otro negocio, el proceso se detendrá. Las copias de seguridad y los registros externos conservan su propia política de retención.</p>
          </div>
          {errorEliminar && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{errorEliminar}</p>}
          <label className="block text-sm font-semibold text-slate-700" htmlFor="confirmar-negocio">Escribe exactamente <strong>{paraEliminar.name}</strong> para confirmar.</label>
          <input id="confirmar-negocio" type="text" autoComplete="off" spellCheck={false} value={confirmacionNombre} disabled={eliminando} onChange={event => { setConfirmacionNombre(event.target.value); setErrorEliminar(""); }} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-red-600" required />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={cerrarEliminar} disabled={eliminando} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancelar</button>
            <button type="submit" disabled={eliminando || confirmacionNombre !== paraEliminar.name} className="rounded-xl bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50">{eliminando ? "Eliminando…" : "Eliminar todo definitivamente"}</button>
          </div>
        </form>
      </CrmModal>}
      {typeof document !== "undefined" && createPortal(
        <div className="pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-[110] w-[calc(100%-2rem)] max-w-sm sm:right-6 sm:bottom-6">
          <div role="status" aria-live="polite" aria-atomic="true">
            {aviso && (
              <div className="pointer-events-auto flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-800 shadow-lg">
                <svg aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>
                <p className="min-w-0 flex-1 break-words text-sm font-semibold">{aviso}</p>
                <button type="button" aria-label="Cerrar notificación" onClick={() => setAviso("")} className="shrink-0 rounded p-1 hover:bg-emerald-100">
                  <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </main>
  );
}