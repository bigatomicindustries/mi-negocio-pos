"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { isBusinessPlan } from "@/lib/branch-plan";
import TransferenciasContent from "../transferencias/TransferenciasContent";

const icons = {
  store:"M3 10l2-6h14l2 6M3 10v2a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0v-2H3M5 15v6h14v-6M10 21v-5h4v5",
  users:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 8",
  device:"M6 2h12v20H6zM10 18h4",
  plan:"M3 5h18v14H3zM3 10h18M7 15h4",
  bank:"M3 9h18L12 3 3 9ZM5 11v7m5-7v7m4-7v7m5-7v7M3 21h18",
  arrows:"M3 7h17l-4-4M20 7l-4 4M21 17H4l4-4M4 17l4 4",
  arrow:"m9 18 6-6-6-6"
} as const;
function Icon({name}:{name:keyof typeof icons}) {
  return <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]}/></svg>;
}
const cardStyle = "flex min-w-0 items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-emerald-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-emerald-600";
function CardBody({icon,title,description}:{icon:keyof typeof icons;title:string;description:string}) {
  return <><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Icon name={icon}/></span><span className="min-w-0 flex-1"><span className="block text-lg font-semibold text-slate-900">{title}</span><span className="mt-1 block text-sm leading-6 text-slate-500">{description}</span></span><span className="shrink-0 pt-2 text-slate-400"><Icon name="arrow"/></span></>;
}
function SettingsCard({href,icon,title,description}:{href:string;icon:keyof typeof icons;title:string;description:string}) {
  return <Link href={href} className={cardStyle}><CardBody icon={icon} title={title} description={description}/></Link>;
}

export default function ConfiguracionPage() {
  const { perfil, negocio, cargando, puedeAdministrar } = useAuth();
  const admin = perfil?.role === "admin";
  const [branchPlan,setBranchPlan] = useState<{id:string;allowed:boolean}|null>(null);
  const [planError,setPlanError] = useState(false);
  const [transferOpen,setTransferOpen] = useState(false);
  const [notice,setNotice] = useState("");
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
    <div className="mx-auto max-w-6xl space-y-9">
      <header><h1 className="text-3xl font-bold text-slate-900">Configuración</h1><p className="mt-2 text-slate-500">Administra los recursos, accesos y preferencias de tu negocio.</p></header>
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}
      {admin && <section aria-labelledby="settings-admin"><h2 id="settings-admin" className="mb-4 text-lg font-semibold text-slate-900">Administración del negocio</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {branchPlan?.id === negocio?.id && branchPlan?.allowed && <SettingsCard href="/sucursales" icon="store" title="Sucursales" description="Administra las ubicaciones y sucursales de tu negocio."/>}
          <SettingsCard href="/usuarios" icon="users" title="Empleados" description="Gestiona los usuarios, roles y permisos de acceso."/>
          <SettingsCard href="/dispositivos" icon="device" title="Dispositivos" description="Registra y vincula teléfonos y tabletas."/>
        </div>
        {planError && <p role="alert" className="mt-3 text-sm text-slate-500">No se pudo verificar el acceso a Sucursales. Recarga la página para volver a intentarlo.</p>}
      </section>}
      <section aria-labelledby="settings-ops"><h2 id="settings-ops" className="mb-4 text-lg font-semibold text-slate-900">Operación y pagos</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsCard href="/configuracion/pagos" icon="bank" title="Pagos y transferencias" description="Configura los datos bancarios para recibir pagos de clientes."/>
          {admin && <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <button type="button" onClick={() => {setNotice("");setTransferOpen(true);}} aria-haspopup="dialog" className="flex w-full items-start gap-4 p-5 text-left transition hover:bg-emerald-50/50 focus-visible:outline-2 focus-visible:outline-emerald-600"><CardBody icon="arrows" title="Transferencias de inventario" description="Registra el envío de mercancía entre sucursales."/></button>
            <div className="border-t border-slate-100 px-5 py-3 text-right"><Link href="/transferencias" className="text-sm font-semibold text-emerald-700 hover:text-emerald-900">Historial y recepciones →</Link></div>
          </div>}
        </div>
      </section>
      {admin && <section aria-labelledby="settings-plan"><h2 id="settings-plan" className="mb-4 text-lg font-semibold text-slate-900">Suscripción</h2><div className="grid gap-4 sm:grid-cols-2"><SettingsCard href="/plan" icon="plan" title="Plan y uso" description="Consulta tu suscripción, límites y uso de recursos."/></div></section>}
    </div>
    {admin && transferOpen && <TransferenciasContent soloRegistro onClose={message => {setTransferOpen(false); if(message) setNotice(message);}}/>}
  </main>;
}
