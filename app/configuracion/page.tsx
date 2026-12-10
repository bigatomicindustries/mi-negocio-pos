"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { isBusinessPlan } from "@/lib/branch-plan";
import PaymentSettings from "./pagos/PaymentSettings";
import ReceiptSettingsModal from "./tickets/ReceiptSettingsModal";

import { nextTheme, normalizeTheme, selectTheme, subscribeTheme, themeLabels } from "@/lib/pos-theme";

const icons = {
  theme:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 3v18",
  store:"M3 10l2-6h14l2 6M3 10v2a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0v-2H3M5 15v6h14v-6M10 21v-5h4v5",
  users:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 8",
  device:"M6 2h12v20H6zM10 18h4",
  plan:"M3 5h18v14H3zM3 10h18M7 15h4",
  receipt:"M5 3l2 2 3-2 2 2 2-2 3 2 2-2v18l-2-2-3 2-2-2-2 2-3-2-2 2zM9 9h6M9 13h6",
  bank:"M3 9h18L12 3 3 9ZM5 11v7m5-7v7m4-7v7m5-7v7M3 21h18"
} as const;
function Icon({name}:{name:keyof typeof icons}) {
  return <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]}/></svg>;
}
const cardStyle = "pos-settings-card flex w-full min-w-0 min-h-28 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-emerald-600";
const settingsGrid = "pos-settings-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-3";
function CardBody({icon,title,description}:{icon:keyof typeof icons;title:string;description:string}) {
  return <><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Icon name={icon}/></span><span className="min-w-0 flex-1"><span className="block text-lg font-semibold text-slate-900">{title}</span><span className="mt-1 block text-sm leading-5 text-slate-500">{description}</span></span></>;
}
function SettingsCard({href,icon,title,description}:{href:string;icon:keyof typeof icons;title:string;description:string}) {
  return <Link href={href} className={cardStyle}><CardBody icon={icon} title={title} description={description}/></Link>;
}

function ThemeCard() {
  const preference = useSyncExternalStore(
    subscribeTheme,
    () => normalizeTheme(document.documentElement.dataset.themePreference),
    () => "auto" as const,
  );
  const next = nextTheme[preference];
  return (
    <button type="button" className={cardStyle} onClick={() => selectTheme(next)}>
      <CardBody icon="theme" title={themeLabels[preference]}
        description={`Cambiar a ${themeLabels[next]}. Se guarda en este navegador.`} />
    </button>
  );
}

export default function ConfiguracionPage() {
  const { perfil, negocio, cargando, puedeAdministrar } = useAuth();
  const admin = perfil?.role === "admin";
  const [branchPlan,setBranchPlan] = useState<{id:string;allowed:boolean}|null>(null);
  const [planError,setPlanError] = useState(false);
  const [paymentsOpen,setPaymentsOpen] = useState(false);
  const [receiptOpen,setReceiptOpen] = useState(false);
  const [paymentNotice,setPaymentNotice] = useState("");
  useEffect(() => {
    let active = true;
    if (admin && negocio?.id) {
      const id = negocio.id;
      setPlanError(false);
      supabase.rpc("get_my_subscription").then(({data,error}) => {
        if (!active) return;
        if (error) { setPlanError(true); setBranchPlan(null); return; }
        setBranchPlan({id,allowed:isBusinessPlan(data?.[0]?.plan_slug)});
      });
    }
    return () => { active = false; };
  },[admin,negocio?.id]);
  if (cargando) return <main className="p-6 text-slate-500">Cargando configuración...</main>;
  if (!puedeAdministrar) return <main className="p-6"><h1 className="text-2xl font-bold text-slate-900">Configuración</h1><p className="mt-2 text-slate-600">No tienes permiso para administrar esta sección.</p></main>;
  return <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-12">
    <div className="mx-auto max-w-6xl space-y-7">
      <header><h1 className="text-3xl font-bold text-slate-900">Configuración</h1><p className="mt-2 text-slate-500">Administra los recursos, accesos y preferencias de tu negocio.</p></header>
      {paymentNotice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{paymentNotice}</p>}
      {admin && <section aria-labelledby="settings-admin"><h2 id="settings-admin" className="mb-4 text-lg font-semibold text-slate-900">Administración del negocio</h2>
        <div className={settingsGrid}>
          {branchPlan?.id === negocio?.id && branchPlan?.allowed && <SettingsCard href="/sucursales" icon="store" title="Sucursales" description="Administra las ubicaciones y sucursales de tu negocio."/>}
          <SettingsCard href="/usuarios" icon="users" title="Empleados" description="Gestiona los usuarios, roles y permisos de acceso."/>
          <SettingsCard href="/dispositivos" icon="device" title="Dispositivos" description="Registra y vincula teléfonos y tabletas."/>
        </div>
        {planError && <p role="alert" className="mt-3 text-sm text-slate-500">No se pudo verificar el acceso a Sucursales. Recarga la página para volver a intentarlo.</p>}
      </section>}
      <section aria-labelledby="settings-ops"><h2 id="settings-ops" className="mb-4 text-lg font-semibold text-slate-900">Operación y pagos</h2>
        <div className={settingsGrid}>
          <button type="button" aria-haspopup="dialog" className={cardStyle} onClick={() => {setPaymentNotice("");setPaymentsOpen(true);}}><CardBody icon="bank" title="Pagos y transferencias" description="Configura los datos bancarios para recibir pagos de clientes."/></button>
          <button type="button" aria-haspopup="dialog" className={cardStyle} onClick={()=>{setPaymentNotice("");setReceiptOpen(true);}}><CardBody icon="receipt" title="Tickets de venta" description="Personaliza la información y el formato de impresión de tus tickets."/></button>
        </div>
      </section>
      <section aria-labelledby="settings-appearance">
        <h2 id="settings-appearance" className="mb-4 text-lg font-semibold text-slate-900">Apariencia</h2>
        <div className={settingsGrid}><ThemeCard /></div>
      </section>
      {admin && <section aria-labelledby="settings-plan"><h2 id="settings-plan" className="mb-4 text-lg font-semibold text-slate-900">Suscripción</h2><div className={settingsGrid}><SettingsCard href="/plan" icon="plan" title="Plan y uso" description="Consulta tu suscripción, límites y uso de recursos."/></div></section>}
    </div>
    {receiptOpen && <ReceiptSettingsModal key={negocio?.id} onClose={message=>{setReceiptOpen(false);if(message)setPaymentNotice(message);}}/>}
    {paymentsOpen && <PaymentSettings key={negocio?.id} modal onClose={message => {setPaymentsOpen(false);if(message) setPaymentNotice(message);}}/>}
  </main>;
}
