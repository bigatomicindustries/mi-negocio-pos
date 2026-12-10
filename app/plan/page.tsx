"use client";

import SettingsBackLink from "@/app/configuracion/SettingsBackLink";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { useBusinessTrial } from "../components/BusinessTrial";
import ComparadorPlanes from "./comparador-planes";
import type { BillingInterval, CommercialPlan } from "@/lib/pricing-v1";

type Suscripcion = {
  plan_name: string;
  plan_slug: string;
  status: string;
  max_users: number;
  max_products: number;
  max_branches: number;
  current_branches: number;
  current_users: number;
  current_products: number;
  starts_at: string;
  trial_ends_at: string | null;
  current_period_ends_at: string | null;
};

export default function PlanPage() {
  return <Suspense fallback={<main className="p-6">Cargando plan…</main>}><PlanContent /></Suspense>;
}

async function billingPost(path: string, body: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Tu sesión expiró. Inicia sesión nuevamente.");
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "No pudimos completar la operación.");
  return result;
}

async function obtenerCheckout(plan: CommercialPlan, interval: BillingInterval): Promise<string> {
  const result = await billingPost("/api/mercadopago/subscribe", {plan, interval});
  if (!result.success || typeof result.checkout_url !== "string" || !result.checkout_url) {
    throw new Error("No se recibió el enlace de contratación.");
  }
  return result.checkout_url;
}

function PlanContent() {
  const router = useRouter();
  const params = useSearchParams();
  const preapproval = params.get("preapproval_id");
  const checkout = params.get("checkout_v1");
  const { perfil } = useAuth();
  const [suscripcion, setSuscripcion] = useState<Suscripcion | null>(null);
  const [subscriptionLoaded, setSubscriptionLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!perfil?.id) return;
    if (perfil.role !== "admin") { router.replace("/"); return; }
    setLoading(true);
    setSubscriptionLoaded(false);
    setSuscripcion(null);
    setEnabled(false);
    let current = true;
    async function load() {
      try {
        if (preapproval || checkout) {
          try {
            const legacyId = checkout ? null : sessionStorage.getItem("mercadopago_checkout_id");
            const result = await billingPost(checkout ? "/api/mercadopago/v1/confirm" : "/api/mercadopago/confirm-subscription", {
              preapproval_id: preapproval, checkout_id: checkout || legacyId,
            });
            if (!current) return;
            if (!checkout) sessionStorage.removeItem("mercadopago_checkout_id");
            const messages: Record<string,string> = {
              pending: "Mercado Pago aún está esperando la autorización. Puedes retomar la contratación del mismo plan.",
              authorized: "Mercado Pago confirmó la autorización de tu suscripción.",
              cancelled: "La contratación se canceló.", paused: "La suscripción está pausada.",
            };
            setNotice(messages[result.status] || "Suscripción confirmada.");
            router.replace("/plan");
          } catch (e) { if (current) setError(e instanceof Error ? e.message : "No se pudo confirmar la suscripción."); }
        }
        const { data, error: dbError } = await supabase.rpc("get_my_subscription");
        if (dbError) throw new Error("No se pudo consultar la suscripción del negocio.");
        if (current) {
          setSuscripcion(data?.[0] ?? null);
          setSubscriptionLoaded(true);
        }
        const ready = await fetch("/api/mercadopago/subscribe", {cache:"no-store"});
        if (ready.ok) {
          const settings = await ready.json();
          if (current) setEnabled(settings.enabled === true);
        }
      } catch (e) {
        if (current) setError(e instanceof Error ? e.message : "No se pudo consultar el plan.");
      } finally { if (current) setLoading(false); }
    }
    void load();
    return () => { current = false; };
  }, [perfil?.id, perfil?.role, router, checkout, preapproval]);

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-50 px-6 py-12">
        <div className="mx-auto max-w-5xl">
          <p className="text-slate-500">
            Cargando plan...
          </p>
        </div>
      </main>
    );
  }

  if (!suscripcion && error && !subscriptionLoaded) {
    return (
      <main className="min-h-screen bg-slate-50 px-6 py-12">
        <div className="mx-auto max-w-5xl">
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-700">
            {error ||
              "No se pudo cargar el plan."}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-12">
      <div className="mx-auto max-w-5xl">
        <SettingsBackLink />
        {/* ENCABEZADO */}

        <div>
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-3xl font-bold text-slate-900">Plan y uso</h1>
            <ComparadorPlanes suscripcion={suscripcion} ventasHabilitadas={enabled} obtenerCheckout={obtenerCheckout} cambiarPlanPrueba={async plan => {
              let result;
              try {
                result = await billingPost("/api/plan/seleccionar", { plan });
              } catch (e) {
                if (e instanceof TypeError) throw new Error("No pudimos conectar con Mi Negocio. Verifica tu conexión e intenta de nuevo.");
                throw e;
              }
              if (!result.subscription || result.subscription.plan_slug.replace(/-v1$/, "") !== plan) {
                throw new Error("No se pudo confirmar el cambio. Actualiza la página para consultar tu plan.");
              }
              setSuscripcion(result.subscription);
              window.dispatchEvent(new Event("pos-plan-changed"));
              setNotice("Plan de prueba actualizado. Conservas tu fecha original de vencimiento.");
            }} />
          </div>

          <p className="mt-2 text-slate-500">
            Consulta tu plan actual y el uso de
            los recursos incluidos.
          </p>
        </div>

        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-red-800">{error}</p>}
        {notice && <p role="status" className="mt-4 rounded-xl bg-green-50 p-4 text-green-800">{notice}</p>}

        {suscripcion && <p className="mt-4 text-sm text-slate-600">Para bajar de plan, ajusta primero usuarios activos, dispositivos, productos y sucursales a los límites del nuevo plan. Desactiva los recursos excedentes y termina las transferencias pendientes. No se eliminarán tus datos automáticamente.</p>}
        {suscripcion ? <PlanActual suscripcion={suscripcion} /> : <p className="mt-8">Este negocio aún no tiene una suscripción.</p>}

      </div>
    </main>
  );
}
function PlanActual({ suscripcion }: { suscripcion: Suscripcion }) {
  const { endsAt, days } = useBusinessTrial();
  const [currentDevices, setCurrentDevices] = useState<number | null>(null);
  useEffect(() => {
    let mounted = true;
    supabase.rpc("get_my_device_usage").then(({data,error}) => { if (mounted) setCurrentDevices(error ? null : Number(data)); });
    return () => { mounted = false; };
  }, [suscripcion.plan_slug, suscripcion.current_users]);
  function porcentaje(
    actual: number,
    maximo: number
  ) {
    if (maximo <= 0) return 0;

    return Math.min(
      100,
      Math.round((actual / maximo) * 100)
    );
  }

  const porcentajeUsuarios = porcentaje(
    Number(suscripcion.current_users),
    Number(suscripcion.max_users)
  );

  const porcentajeProductos = porcentaje(
    Number(suscripcion.current_products),
    Number(suscripcion.max_products)
  );

  const usuariosAlLimite =
    Number(suscripcion.current_users) >=
    Number(suscripcion.max_users);

  const productosAlLimite =
    Number(suscripcion.current_products) >=
    Number(suscripcion.max_products);

  return <>
        <div className="mt-10 rounded-3xl border border-slate-200 bg-white p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">
                Plan actual
              </p>

              <h2 className="mt-2 text-3xl font-bold text-slate-900">
                {suscripcion.plan_name}
              </h2>

              <p className="mt-2 text-sm text-slate-500">
                Tu negocio está utilizando el plan{" "}
                {suscripcion.plan_name}.
              </p>
            </div>

            <span className="w-fit rounded-full bg-green-100 px-4 py-2 text-sm font-semibold text-green-700">
              {suscripcion.status === "trialing"
                ? (endsAt && days === 0 ? "Solo lectura" : "En prueba gratuita")
                : suscripcion.status === "active" ? "Activo" : suscripcion.status}
            </span>
          </div>
        </div>

        {/* USO */}

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {/* USUARIOS */}

          <div className="rounded-3xl border border-slate-200 bg-white p-7">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-slate-500">
                  Usuarios activos
                </p>

                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {suscripcion.current_users}
                  <span className="text-lg font-medium text-slate-400">
                    {" "}
                    / {suscripcion.max_users}
                  </span>
                </p>
              </div>

              <p className="text-sm font-semibold text-slate-500">
                {porcentajeUsuarios}%
              </p>
            </div>

            <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100">
              <div
                className={
                  usuariosAlLimite
                    ? "h-full rounded-full bg-amber-500 transition-all"
                    : "h-full rounded-full bg-green-600 transition-all"
                }
                style={{
                  width: `${porcentajeUsuarios}%`,
                }}
              />
            </div>

            <p
              className={`mt-4 text-sm ${
                usuariosAlLimite
                  ? "font-medium text-amber-700"
                  : "text-slate-500"
              }`}
            >
              {usuariosAlLimite
                ? "Has alcanzado el límite de usuarios de tu plan."
                : `Puedes agregar ${
                    Number(
                      suscripcion.max_users
                    ) -
                    Number(
                      suscripcion.current_users
                    )
                  } usuario(s) más.`}
            </p>
          </div>

          {/* PRODUCTOS */}

          <div className="rounded-3xl border border-slate-200 bg-white p-7">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-slate-500">
                  Productos
                </p>

                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {suscripcion.current_products}
                  <span className="text-lg font-medium text-slate-400">
                    {" "}
                    / {suscripcion.max_products}
                  </span>
                </p>
              </div>

              <p className="text-sm font-semibold text-slate-500">
                {porcentajeProductos}%
              </p>
            </div>

            <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100">
              <div
                className={
                  productosAlLimite
                    ? "h-full rounded-full bg-amber-500 transition-all"
                    : "h-full rounded-full bg-green-600 transition-all"
                }
                style={{
                  width: `${porcentajeProductos}%`,
                }}
              />
            </div>

            <p
              className={`mt-4 text-sm ${
                productosAlLimite
                  ? "font-medium text-amber-700"
                  : "text-slate-500"
              }`}
            >
              {productosAlLimite
                ? "Has alcanzado el límite de productos de tu plan."
                : `Puedes agregar ${
                    Number(
                      suscripcion.max_products
                    ) -
                    Number(
                      suscripcion.current_products
                    )
                  } producto(s) más.`}
            </p>
          </div>

          {suscripcion.max_branches > 1 && <div className="rounded-3xl border border-slate-200 bg-white p-7"><p className="text-sm font-medium text-slate-500">Sucursales activas</p><p className="mt-2 text-3xl font-bold text-slate-900">{suscripcion.current_branches} <span className="text-lg font-medium text-slate-400">/ {suscripcion.max_branches}</span></p><div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-green-600" style={{width:`${porcentaje(suscripcion.current_branches,suscripcion.max_branches)}%`}} /></div><a className="mt-4 inline-block text-sm font-semibold text-emerald-700 underline" href="/sucursales">Administrar sucursales</a></div>}
          <div className="rounded-3xl border border-slate-200 bg-white p-7">
            <p className="text-sm font-medium text-slate-500">Dispositivos activos</p>
            <p className="mt-2 text-3xl font-bold text-slate-900">{currentDevices ?? "—"} <span className="text-lg font-medium text-slate-400">/ {suscripcion.max_users}</span></p>
            <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-green-600" style={{width: `${porcentaje(currentDevices ?? 0, suscripcion.max_users)}%`}} /></div>
            <a className="mt-4 inline-block text-sm font-semibold text-emerald-700 underline" href="/dispositivos">Administrar dispositivos</a>
          </div>
        </div>
        {endsAt && <section aria-labelledby="trial-title" className="mt-6 rounded-3xl border border-emerald-200 bg-gradient-to-br from-white to-emerald-50 p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
              </span>
              <div>
                <p className="text-sm font-medium text-emerald-800">Prueba gratuita de 30 días</p>
                <h2 id="trial-title" className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{days === 0 ? "Tu prueba ha terminado" : days === 1 ? "Te queda 1 día gratis" : `Te quedan ${days} días gratis`}</h2>
              </div>
            </div>
            <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-sm font-semibold text-emerald-800">{Math.round(Math.max(0, Math.min(30, days)) / 30 * 100)}% restante</span>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-slate-500">{30-days} de 30 días transcurridos</span>
              <span className="font-semibold text-emerald-800">{days} de 30 días disponibles</span>
            </div>
            <div role="progressbar" aria-label="Días disponibles de prueba gratuita" aria-valuemin={0} aria-valuemax={30} aria-valuenow={Math.max(0, Math.min(30, days))} className="h-3 overflow-hidden rounded-full bg-emerald-100">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-green-500 transition-all duration-300 motion-reduce:transition-none" style={{ width: `${Math.max(0, Math.min(30, days)) / 30 * 100}%` }} />
            </div>
          </div>

          <div className="mt-6 border-t border-emerald-100 pt-5">
            <div className="flex items-start gap-2.5">
              <svg aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>
              <div>
                <p className="text-sm font-semibold text-slate-800">Vencimiento: {new Date(endsAt).toLocaleString("es-MX", { dateStyle:"long", timeStyle:"short", timeZone:"America/Mexico_City" })}</p>
                <p className="mt-0.5 text-xs text-slate-500">Hora de Ciudad de México</p>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">Al terminar, podrás consultar y descargar tu información. Para seguir operando, contrata un plan.</p>
          </div>
        </section>}

  </>;
}
