"use client";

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
  const { perfil, negocio } = useAuth();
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
        {/* ENCABEZADO */}

        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-green-600">
            {negocio?.name || "Mi negocio"}
          </p>

          <div className="mt-2 flex items-center justify-between gap-3">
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

        {suscripcion ? <PlanActual suscripcion={suscripcion} /> : <p className="mt-8">Este negocio aún no tiene una suscripción.</p>}

      </div>
    </main>
  );
}
function PlanActual({ suscripcion }: { suscripcion: Suscripcion }) {
  const { endsAt, days } = useBusinessTrial();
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
        {endsAt && <section className="mt-8 rounded-3xl border border-emerald-200 bg-emerald-50 p-6">
          <p>Prueba gratuita de 30 días</p>
          <h2 className="my-2 text-2xl font-bold text-emerald-800">{days === 0 ? "Tu prueba ha terminado" : days === 1 ? "Te queda 1 día gratis" : `Te quedan ${days} días gratis`}</h2>
          <progress aria-label="Días disponibles" max={30} value={days} className="w-full accent-emerald-700" />
          <p>{30-days} de 30 días transcurridos · Vencimiento: {new Date(endsAt).toLocaleString("es-MX", { dateStyle:"long", timeStyle:"short", timeZone:"America/Mexico_City" })} (hora de Ciudad de México)</p>
          <p className="mt-2">Al terminar, podrás consultar y descargar tu información. Para seguir operando, contrata un plan.</p>
        </section>}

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
                  Usuarios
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
        </div>

  </>;
}
