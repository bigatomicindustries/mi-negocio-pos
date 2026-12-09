"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import styles from "./executive.module.css";

type Month = { month: string; registrations: number; deletions: number; cancellations: number | null; sales: number; income: number };
type Snapshot = { day: string; businesses: number; mrr: number };
type Summary = {
  asOf: string; trackingSince: string; businesses: number; active: number; trials: number;
  paying: number; mrr: number; arr: number; arpu: number | null; legacyUnverified: number;
  paymentDue: number; expiring: number; inactive: number; activeUsers: number;
  prospects: number; openProspects: number; captured30: number; conversion: number | null;
  sales30: number; salesVolume30: number; churn: number | null; months: Month[]; snapshots: Snapshot[];
};
const number = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2 });
const fmt = (v: number | null | undefined) => v == null ? "—" : number.format(v);
const currency = (v: number | null | undefined) => v == null ? "—" : money.format(v);
const percent = (v: number | null | undefined) => v == null ? "—" : number.format(v) + "%";
const monthLabel = (date: string) => new Date(date + "T12:00:00Z").toLocaleDateString("es-MX", { timeZone: "UTC", month: "short" });
const dayLabel = (date: string) => new Date(date + "T12:00:00Z").toLocaleDateString("es-MX", { timeZone: "UTC", day: "numeric", month: "short" });
const dateLabel = (date: string) => new Date(date).toLocaleDateString("es-MX", {timeZone:"America/Mexico_City",dateStyle:"medium"});

function Kpi({label,value,detail,tone="neutral",href}: {label:string;value:string;detail:string;tone?:"neutral"|"green"|"amber";href?:string}) {
  const inner = <><p className={styles.label}>{label}</p><p className={styles.value + " " + styles[tone]}>{value}</p><p className={styles.detail}>{detail}</p></>;
  return href ? <Link href={href} className={styles.card+" "+styles.linkCard}>{inner}</Link> : <div className={styles.card}>{inner}</div>;
}

function Panel({title,subtitle,children}: {title:string;subtitle?:string;children:ReactNode}) {
  return <section className={styles.card}><h3 className={styles.panelTitle}>{title}</h3>{subtitle && <p className={styles.detail}>{subtitle}</p>}{children}</section>;
}

function Bars({title,subtitle,points,format=fmt,variant="green"}: {title:string;subtitle:string;points:{label:string;value:number|null}[];format?:(v:number|null)=>string;variant?:"green"|"blue"|"amber"}) {
  const max = Math.max(1,...points.map(p=>p.value??0));
  return <Panel title={title} subtitle={subtitle}>
    {points.length === 0 ? <p className={styles.empty}>Aún no hay observaciones históricas.</p> : <div className={styles.chart} role="group" aria-label={title}>
      {points.map((point,i) => <div key={i} className={styles.barColumn} title={point.label+": "+format(point.value)}>
        <span className={styles.barValue}>{format(point.value)}</span>
        <div className={styles.barTrack}><div className={styles.bar+" "+styles[variant]+" "+(point.value===null?styles.missing:"")} style={{height:point.value===null?"0":point.value===0?"2px":Math.max(3,point.value/max*100)+"%"}}/></div>
        <span className={styles.barLabel}>{point.label}</span>
      </div>)}
    </div>}
  </Panel>;
}

export default function ExecutiveDashboard({businesses,active,revision}: {businesses:number;active:number;revision:number}) {
  const [data,setData] = useState<Summary|null>(null);
  const [loading,setLoading] = useState(true);
  const [failed,setFailed] = useState(false);
  const [refresh,setRefresh] = useState(0);
  useEffect(() => {
    let current=true;
    setLoading(true); setFailed(false);
    async function load(){
      try {
        const result=await supabase.rpc("get_platform_executive_summary");
        if(result.error || !result.data || !Array.isArray(result.data.months) || !Array.isArray(result.data.snapshots)) throw result.error || new Error("Resumen inválido");
        if(current) setData(result.data as Summary);
      } catch { if(current){setFailed(true);setData(null);} }
      finally {if(current)setLoading(false);}
    }
    void load();
    return ()=>{current=false;};
  },[revision,refresh]);
  const d = data;
  const shown = (v: number|null|undefined, formatter=fmt) => loading && !d ? "…" : formatter(v);
  const monthlyPoints = (key: Exclude<keyof Month,"month">) => (d?.months??[]).map(m=>({label:monthLabel(m.month),value:m[key]}));
  const snapshots=(d?.snapshots??[]).slice(-7);
  const tracked=d?dateLabel(d.trackingSince):"la activación";
  return <div className={styles.dashboard}>
    <header className={styles.sectionHeading}>
      <div><h2 className={styles.sectionTitle}>Resumen general</h2><p className={styles.detail}>Métricas actuales · actividad y captación de los últimos 30 días</p></div>
      <div className={styles.refreshGroup}>
        {d && <span className={styles.detail}>Actualizado {new Date(d.asOf).toLocaleString("es-MX",{timeZone:"America/Mexico_City",dateStyle:"short",timeStyle:"short"})}</span>}
        <button type="button" onClick={()=>setRefresh(v=>v+1)} disabled={loading} className={styles.refresh}><span aria-hidden="true">↻</span> {loading?"Actualizando…":"Actualizar"}</button>
      </div>
    </header>
    {failed && <p role="alert" className={styles.error}>No se pudieron cargar las métricas ejecutivas. Los negocios registrados siguen disponibles. Usa Actualizar para reintentar.</p>}
    <div className={styles.metrics+" "+styles.primaryMetrics}>
      <Kpi label="Negocios registrados" value={fmt(businesses)} detail="Total actual de la plataforma" href="#negocios-registrados"/>
      <Kpi label="Negocios activos" value={fmt(active)} detail={businesses?percent(active/businesses*100)+" de los registrados":"Sin registros"} tone="green" href="#negocios-registrados"/>
      <Kpi label="Ingresos recurrentes (MRR)" value={shown(d?.mrr,currency)} detail="MXN / mes · contratos autorizados" tone="green"/>
      <Kpi label="Prospectos abiertos" value={shown(d?.openProspects)} detail={d?fmt(d.captured30)+" captados en 30 días":"Captación en 30 días"} href="/superadmin/prospectos"/>
      <Kpi label="Negocios en prueba" value={shown(d?.trials)} detail="Acceso de prueba vigente"/>
      <Kpi label="Pagos pendientes" value={shown(d?.paymentDue)} detail="Negocios con cobro pendiente o vencido" tone="amber"/>
    </div>
    <div className={styles.metrics}>
      <Kpi label="ARR" value={shown(d?.arr,currency)} detail="MRR × 12 · MXN anualizados"/>
      <Kpi label="Clientes de pago" value={shown(d?.paying)} detail="Suscripción de pago v1 activa y autorizada"/>
      <Kpi label="Churn (30 días)" value={shown(d?.churn,percent)} detail={d?.churn==null?"Sin base histórica suficiente":"Estimación: bajas / clientes hace 30 días"}/>
      <Kpi label="ARPU" value={shown(d?.arpu,currency)} detail="MRR por cliente de pago"/>
      <Kpi label="Ventas procesadas" value={shown(d?.sales30)} detail={d?currency(d.salesVolume30)+" MXN bruto · 30 días":"Ventas registradas · 30 días"}/>
      <Kpi label="Usuarios activos" value={shown(d?.activeUsers)} detail="Usuarios habilitados con inicio de sesión en 30 días"/>
      <Kpi label="Conversión comercial" value={shown(d?.conversion,percent)} detail="Convertidos de los captados en 30 días" href="/superadmin/tablero"/>
      <Kpi label="Prospectos captados" value={shown(d?.prospects)} detail="Registros únicos de todas las fechas" href="/superadmin/prospectos"/>
    </div>
    {d && d.legacyUnverified>0 && <p className={styles.detail}>MRR y clientes de pago excluyen {fmt(d.legacyUnverified)} suscripciones antiguas sin contrato v1 verificable.</p>}
    <div className={styles.overview}>
      <Panel title="Estado de los negocios" subtitle="Acceso a plataforma, independiente del cobro">
        <div className={styles.stateBody}>
          <div className={styles.donut} style={{background:businesses?"conic-gradient(var(--exec-green) 0 "+(active/businesses*100)+"%, var(--exec-amber) "+(active/businesses*100)+"% 100%)":"var(--exec-track)"}} role="img" aria-label={active+" activos, "+(businesses-active)+" suspendidos"}>
            <div><strong>{fmt(businesses)}</strong><span>Negocios</span></div>
          </div>
          <div className={styles.stateLegend}>
            <div><span><i className={styles.greenDot}/> Activos</span><strong>{fmt(active)}</strong></div>
            <div><span><i className={styles.amberDot}/> Suspendidos</span><strong>{fmt(businesses-active)}</strong></div>
            <div><span>Disponibilidad</span><strong>{businesses?percent(active/businesses*100):"—"}</strong></div>
          </div>
        </div>
      </Panel>
      <Panel title="Centro de alertas" subtitle="Señales que requieren revisión">
        <div className={styles.alerts}>
          <div><span>Suscripciones por vencer · 7 días</span><strong className={styles.amber}>{shown(d?.expiring)}</strong></div>
          <div><span>Negocios sin actividad · 30 días</span><strong className={styles.amber}>{shown(d?.inactive)}</strong></div>
          <div><span>Solicitudes de soporte</span><span className={styles.detail}>Sin módulo</span></div>
          <div><span>Incidencias de plataforma</span><span className={styles.detail}>Sin fuente</span></div>
        </div>
        <p className={styles.detail}>Sin actividad: negocios activos con más de 30 días sin venta ni inicio de sesión registrado.</p>
      </Panel>
      <Panel title="Operación comercial" subtitle="Accesos rápidos al CRM">
        <div className={styles.shortcuts}>
          <Link href="/superadmin/tablero">Indicadores CRM <span aria-hidden="true">↗</span></Link>
          <Link href="/superadmin/centro-trabajo">Agenda de hoy <span aria-hidden="true">↗</span></Link>
          <Link href="/superadmin/oportunidades">Pipeline comercial <span aria-hidden="true">↗</span></Link>
        </div>
      </Panel>
    </div>
    <header className={styles.sectionHeading}><div><h2 className={styles.sectionTitle}>Evolución de la plataforma</h2><p className={styles.detail}>Últimos seis meses calendario · el mes actual está en curso</p></div></header>
    <div className={styles.charts}>
      <Bars title="Nuevos negocios" subtitle={"Altas registradas; antes del "+tracked+" solo negocios conservados"} points={monthlyPoints("registrations")}/>
      <Bars title="Bajas de suscripción" subtitle={"Cancelaciones externas registradas desde "+tracked} points={monthlyPoints("cancellations")} variant="amber"/>
      <Bars title="Cuotas aprobadas" subtitle="Pagos aprobados conservados · MXN, por fecha de actualización" points={monthlyPoints("income")} format={currency}/>
      <Bars title="Actividad de ventas" subtitle="Número de ventas conservadas por mes" points={monthlyPoints("sales")} variant="blue"/>
      <Bars title="Crecimiento de negocios" subtitle="Últimas 7 observaciones diarias al consultar el tablero" points={snapshots.map(s=>({label:dayLabel(s.day),value:s.businesses}))} variant="blue"/>
      <Bars title="Evolución del MRR" subtitle="Últimas 7 observaciones diarias · MXN" points={snapshots.map(s=>({label:dayLabel(s.day),value:s.mrr}))} format={currency}/>
      <Bars title="Negocios eliminados" subtitle="Bajas definitivas registradas en la bitácora" points={monthlyPoints("deletions")} variant="amber"/>
    </div>
    <p className={styles.detail}>Las observaciones de MRR y crecimiento se guardan al consultar el tablero, no se reconstruyen fechas faltantes. Los pagos y ventas históricos excluyen registros eliminados. Churn es una estimación de eventos de cancelación sobre la base observada 30 días antes; no es una cohorte de clientes únicos. — indica dato no disponible.</p>
  </div>;
}
