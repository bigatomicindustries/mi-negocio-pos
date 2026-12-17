"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { moduleForPath } from "@/lib/pos-access";
import { BusinessTrial } from "./BusinessTrial";
import Navbar from "./Navbar";
import AuthGuard from "./AuthGuard";
import RouteLoading from "./RouteLoading";
import {DisplayCacheProvider} from "./DisplayCache";
import {
  AuthProvider,
  useAuth,
} from "@/context/AuthContext";

function ContenidoPrivado({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();

const {
  perfil,
  negocio,
  sucursalActiva, sucursales, planSlug,
  puedeOperar,
  negocioSuspendido,
  esPlatformAdmin,
  cargando,
  cerrandoSesion,
  canAccessModule,
} = useAuth();

  const cacheScope=JSON.stringify([perfil?.id,negocio?.id,perfil?.role,planSlug,puedeOperar,sucursalActiva?.id,sucursales.map(b=>b.id).sort()]);
  const esRutaSuperAdmin =
    pathname.startsWith("/superadmin");

  const esRutaPlan =
    pathname === "/plan";

  // El CRM tiene su propia autorización por negocio y RLS.
  const esRutaCRM = pathname === "/crm" || pathname.startsWith("/crm/");

  // El Platform Admin puede administrar la
  // plataforma aunque su tenant esté suspendido.
  if (
    esRutaSuperAdmin &&
    esPlatformAdmin
  ) {
    return (
      <>
        <Navbar />
        <DisplayCacheProvider scope={cacheScope} key={(perfil?.id||"none")+":"+(negocio?.id||"none")+":platform"}>{children}</DisplayCacheProvider>
      </>
    );
  }

  // No mostramos bloqueos falsos mientras
  // AuthContext está revalidando.
  if (!cargando && negocioSuspendido) {
    return (
      <>
        <Navbar />

        <main className="min-h-screen bg-slate-50 px-6 py-12">
          <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-white p-8 shadow-sm">
            <h1 className="text-2xl font-bold text-slate-900">
              Tu negocio está suspendido
            </h1>

            <p className="mt-3 text-slate-600">
              Las funciones del POS están temporalmente
              bloqueadas.
            </p>
          </div>
        </main>
      </>
    );
  }

const modulo = moduleForPath(pathname);
if (cargando) return <><Navbar/><RouteLoading/></>;
if (modulo && !canAccessModule(modulo)) {
  return <><Navbar /><main className="p-6"><h1 className="text-2xl font-bold text-slate-900">Esta sección no está disponible</h1>{!cargando && <><p className="mt-3 text-slate-600">Tu plan o perfil no permite acceder a esta sección.</p><Link className="mt-4 inline-block text-emerald-700 underline" href={canAccessModule("plan") ? "/plan" : "/"}>{canAccessModule("plan") ? "Consultar plan y uso" : "Volver al POS"}</Link></>}</main></>;
}

const mostrarBloqueoSuscripcion =
  !cargando &&
  !cerrandoSesion &&
  !puedeOperar &&
  !esRutaPlan &&
  !esRutaCRM;

return (
  <>
    <Navbar />

    <BusinessTrial key={perfil?.id}><div className="relative">
      <DisplayCacheProvider scope={cacheScope} key={(perfil?.id||"none")+":"+(negocio?.id||"none")+":"+(perfil?.role||"none")}>{children}</DisplayCacheProvider>

      {mostrarBloqueoSuscripcion && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-(--pos-overlay-color)/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-amber-200 bg-white p-8 shadow-2xl">
            <h1 className="text-2xl font-bold text-slate-900">
              Tu suscripción no permite operar
            </h1>

            <p className="mt-3 text-slate-600">
              Tu cuenta sigue disponible, pero las
              funciones operativas del POS están
              temporalmente bloqueadas.
            </p>

            <a
              href="/plan"
              className="mt-6 inline-flex rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white transition hover:bg-slate-800"
            >
              Ver planes
            </a>
          </div>
        </div>
      )}
    </div></BusinessTrial>
  </>
);
}

export default function AppShell({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();

  if (pathname === "/restablecer-contrasena") return <>{children}</>;

  const esRutaPublica =
    pathname === "/login" ||
    pathname === "/registro";

  return (
    <AuthProvider>
      {esRutaPublica ? (
        children
      ) : (
<AuthGuard>
  <ContenidoPrivado>
    {children}
  </ContenidoPrivado>
</AuthGuard>
      )}
    </AuthProvider>
  );
}