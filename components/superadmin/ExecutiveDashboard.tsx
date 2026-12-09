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

function Bars({title,subtitle,points,format=fmt,variant="green",secondaryLabel,primaryLabel}: {title:string;subtitle:string;points:{label:string;value:number|null;secondary?:number|null}[];format?:(v:number|null)=>string;variant?:"green"|"blue"|"amber";secondaryLabel?:string;primaryLabel?:string}) {
  const max = Math.max(1,...points.flatMap(p=>[p.value??0,p.secondary??0]));
  const known=points.some(p=>p.value!=null||p.secondary!=null);
  const nonzero=points.some(p=>(p.value??0)>0||(p.secondary??0)>0);
  const single=points.length===1;
  function column(value:number|null,color:string){
    return <div className={styles.barTrack}><div className={styles.bar+" "+color} style={{height:value===null||value===0?"0":Math.max(3,value/max*100)+"%"}}/></div>;
  }
  return <Panel title={title} subtitle={subtitle}>
    {!known ? <p className={styles.empty}>Aún no hay datos disponibles.</p> : single ? <div className={styles.empty}><strong className={styles.value}>{format(points[0].value)}</strong><span>{points[0].label} · primera observación</span></div> : !nonzero ? <div className={styles.empty}><strong className={styles.value}>{format(0)}</strong><span>Sin movimientos registrados en el periodo.</span></div> : <div className={styles.chart} role="group" aria-label={title}>
      {points.map((point,i) => <div key={i} className={styles.barColumn} title={point.label+": "+format(point.value)+(secondaryLabel?" / "+format(point.secondary??null):"")}>
        <span className={styles.barValue}>{format(point.value)}{secondaryLabel && <span className={styles.secondaryValue}> / {format(point.secondary??null)}</span>}</span>
        <div className={styles.barPair}>{column(point.value,styles[variant])}{secondaryLabel&&column(point.secondary??null,styles.amber)}</div>
        <span className={styles.barLabel}>{point.label}</span>
      </div>)}
    </div>}
    {secondaryLabel&&<div className={styles.chartLegend}><span><i className={styles.greenDot}/>{primaryLabel}</span><span><i className={styles.amberDot}/>{secondaryLabel}</span></div>}
  </Panel>;
}

function GrowthChart({points,loading}: {points:{label:string;value:number|null}[];loading:boolean}) {
  const title = "Crecimiento de Mi Negocio";
  const known = points.some(point => point.value != null);
  const total = points.reduce((sum, point) => sum + (point.value ?? 0), 0);
  const peak = Math.max(1, ...points.map(point => point.value ?? 0));
  // Integer ticks for counts; always use a zero baseline.
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, peak / 4)));
  const step = [1, 2, 5, 10].map(n => n * magnitude).find(n => n >= peak / 4) ?? magnitude * 10;
  const top = Math.ceil(peak / step) * step;
  const ticks = Array.from({length: top / step + 1}, (_, i) => i * step);
  const gridColumns = `repeat(${Math.max(1, points.length)}, minmax(0, 1fr))`;

  return <Panel title={title} subtitle="Altas registradas · últimos 6 meses">
    {!known ? <p className={styles.empty} role="status">{loading ? "Consultando altas…" : "Aún no hay datos disponibles."}</p> : <>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className={styles.detail}>{points.some(p => p.value == null) ? "Total de altas disponibles" : "Total de altas"}</p>
          <p className={styles.value + " " + styles.green}>{fmt(total)}</p>
        </div>
        <div className={styles.detail + " flex items-center gap-1.5"}><i className={styles.greenDot} aria-hidden="true"/> Nuevos negocios</div>
      </div>
      <div className="mt-7" role="group" aria-label="Altas mensuales de negocios">
        <div className="grid gap-x-2" style={{gridTemplateColumns:"2rem minmax(0, 1fr)"}}>
          <div className="relative" style={{height:"8rem"}} aria-hidden="true">
            {ticks.map(tick => <span key={tick} className="absolute right-0 translate-y-1/2 text-right text-xs tabular-nums" style={{bottom:(tick / top * 100) + "%",color:"var(--exec-muted)"}}>{fmt(tick)}</span>)}
          </div>
          <div className="relative" style={{height:"8rem"}}>
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              {ticks.map(tick => <div key={tick} className="absolute inset-x-0 border-t" style={{bottom:(tick / top * 100) + "%",borderColor:"var(--exec-border)",borderStyle:tick === 0 ? "solid" : "dashed"}}/>)}
            </div>
            <div className="absolute inset-0 grid gap-1 sm:gap-2" style={{gridTemplateColumns:gridColumns}}>
              {points.map((point, i) => <div key={i} className="relative flex justify-center" role="img" aria-label={point.label + ": " + (point.value == null ? "sin datos" : fmt(point.value) + " altas")} title={point.label + ": " + fmt(point.value)}>
                <div className="absolute bottom-0 w-3/5 max-w-12" style={{height:((point.value ?? 0) / top * 100) + "%"}}>
                  {point.value != null && point.value > 0 && <div className="h-full w-full rounded-t-md" style={{background:"var(--exec-green)"}}/>}
                  {point.value === 0 && <span className="absolute inset-x-0 bottom-0 border-t-2" style={{borderColor:"var(--exec-muted)",opacity:0.4}}/>}
                  <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-xs font-semibold tabular-nums" style={{color:(point.value ?? 0) > 0 ? "var(--exec-green)" : "var(--exec-muted)"}} aria-hidden="true">{fmt(point.value)}</span>
                </div>
              </div>)}
            </div>
          </div>
          <div aria-hidden="true"/>
          <div className="mt-2 grid gap-1 sm:gap-2" style={{gridTemplateColumns:gridColumns}} aria-hidden="true">
            {points.map((point,i) => <span key={i} className="text-center text-xs capitalize" style={{color:"var(--exec-muted)"}}>{point.label}</span>)}
          </div>
        </div>
      </div>
    </>}
  </Panel>;
}

export default function ExecutiveDashboard({mode="home",businesses,active,revision=0,onRefresh}: {mode?:"home"|"analytics";businesses?:number;active?:number;revision?:number;onRefresh?:()=>void}) {
  const [data,setData]=useState<Summary|null>(null);
  const [loading,setLoading]=useState(true);
  const [failed,setFailed]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [tab,setTab]=useState<"finanzas"|"crecimiento"|"actividad">("finanzas");
  const [months,setMonths]=useState(6);
  const [days,setDays]=useState(30);
  useEffect(()=>{
    let current=true;setLoading(true);setFailed(false);
    async function load(){
      try{
        const result=await supabase.rpc("get_platform_executive_summary");
        if(result.error||!result.data||!Array.isArray(result.data.months)||!Array.isArray(result.data.snapshots)) throw result.error||new Error("Resumen inválido");
        if(current)setData(result.data as Summary);
      }catch{if(current){setFailed(true);setData(null);}}
      finally{if(current)setLoading(false);}
    }
    void load();return()=>{current=false;};
  },[revision,refresh]);
  const d=data;
  const shown=(v:number|null|undefined,formatter=fmt)=>loading&&!d?"…":formatter(v);
  const total=d?.businesses??businesses;
  const enabled=d?.active??active;
  const suspended=total==null||enabled==null?null:Math.max(0,total-enabled);
  const monthRows=(d?.months??[]).slice(-(mode==="home"?6:months));
  const monthlyPoints=(key:Exclude<keyof Month,"month">)=>monthRows.map(m=>({label:monthLabel(m.month),value:m[key]}));
  const snapshots=(d?.snapshots??[]).filter(s=>{
    if(!d)return false;
    const parts=new Intl.DateTimeFormat("en",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(d.asOf));
    const day=["year","month","day"].map(key=>parts.find(p=>p.type===key)?.value).join("-");
    const age=(Date.parse(day+"T12:00:00Z")-Date.parse(s.day+"T12:00:00Z"))/86400000;
    return age>=0&&age<days;
  });
  // Preserve the most recent observation in each interval without interpolating missing days.
  const snapshotPoints=(key:"businesses"|"mrr")=>{
    const step=Math.max(1,Math.ceil(days/7));
    const groups=new Map<number,Snapshot>();
    const last=snapshots.at(-1);
    if(last)for(const s of snapshots){const ago=Math.round((Date.parse(last.day)-Date.parse(s.day))/86400000);groups.set(Math.floor(ago/step),s);}
    return [...groups.values()].sort((a,b)=>a.day.localeCompare(b.day)).map(s=>({label:dayLabel(s.day),value:s[key]}));
  };
  const tracked=d?dateLabel(d.trackingSince):"la activación";
  const alerts=[{label:"Pagos pendientes o vencidos",value:d?.paymentDue,href:"/superadmin/suscripciones"},{label:"Suscripciones por vencer · 7 días",value:d?.expiring,href:"/superadmin/suscripciones"},{label:"Negocios sin actividad · 30 días",value:d?.inactive,href:"/superadmin/analitica?tab=actividad"}];
  const relevant=alerts.filter(a=>(a.value??0)>0);
  useEffect(()=>{if(mode==="analytics"&&typeof window!=="undefined"){const requested=new URLSearchParams(window.location.search).get("tab");if(requested==="actividad"||requested==="crecimiento"||requested==="finanzas")setTab(requested);}},[mode]);
  const refreshButton=<button type="button" title="Actualizar métricas" aria-label="Actualizar métricas" disabled={loading} onClick={()=>{setRefresh(v=>v+1);onRefresh?.();}} className={styles.refresh}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6M20 4v7h-7"/></svg></button>;
  return <div className={styles.dashboard}>
    <header className={styles.sectionHeading}>
      <div><h2 className={styles.sectionTitle}>{mode==="home"?"Resumen general":"Indicadores y evolución"}</h2><p className={styles.detail}>{mode==="home"?"Estado actual de la plataforma":"Métricas financieras, crecimiento y actividad"}</p></div>
      <div className={styles.refreshGroup}>{d&&<span className={styles.detail}>Actualizado {new Date(d.asOf).toLocaleTimeString("es-MX",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"})}</span>}{refreshButton}</div>
    </header>
    {failed&&<p role="alert" className={styles.error}>No se pudieron cargar las métricas. Utiliza Actualizar para reintentar.</p>}
    {mode==="home"?<>
      <div className={styles.metrics}>
        <Kpi label="Negocios activos" value={shown(enabled)} detail={total==null?"Acceso a plataforma":fmt(total)+" registrados · "+fmt(suspended)+" suspendidos"} tone="green" href="/superadmin/negocios"/>
        <Kpi label="Ingresos recurrentes (MRR)" value={shown(d?.mrr,currency)} detail="MXN / mes · contratos autorizados" tone="green" href="/superadmin/analitica"/>
        <Kpi label="Negocios en prueba" value={shown(d?.trials)} detail="Pruebas vigentes" href="/superadmin/suscripciones"/>
        <Kpi label="Prospectos abiertos" value={shown(d?.openProspects)} detail={d?fmt(d.captured30)+" captados en 30 días":"Captación en 30 días"} href="/superadmin/prospectos"/>
      </div>
      <div className={styles.homeOverview}>
        <GrowthChart points={monthlyPoints("registrations")} loading={loading}/>
        <Panel title="Centro de alertas" subtitle="Cobranza, vencimientos y actividad">
          {!d?<p className={styles.empty}>{loading?"Consultando alertas…":"Alertas no disponibles"}</p>:relevant.length===0?<div className={styles.allClear}><svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg><strong>Sin alertas pendientes registradas</strong><span>Pagos, vencimientos y actividad sin alertas.</span></div>:<div className={styles.alerts}>{relevant.map(a=><Link key={a.label} href={a.href}><span>{a.label}</span><strong className={styles.amber}>{fmt(a.value)}</strong></Link>)}</div>}
          <details className={styles.info}><summary>Alcance de las alertas</summary><p>Inactividad: negocios activos con más de 30 días sin venta ni inicio de sesión registrado. Soporte e incidencias aún no tienen fuente de datos.</p></details>
        </Panel>
      </div>
    </>:<>
      <div className={styles.analyticsToolbar}>
        <div className={styles.tabs} role="group" aria-label="Categoría de analítica">{([["finanzas","Finanzas"],["crecimiento","Crecimiento"],["actividad","Actividad"]] as const).map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}</div>
        <div className={styles.filters}><label>Gráficas mensuales <select value={months} onChange={e=>setMonths(Number(e.target.value))}><option value={3}>3 meses</option><option value={6}>6 meses</option></select></label>{tab!=="actividad"&&<label>Observaciones <select value={days} onChange={e=>setDays(Number(e.target.value))}><option value={7}>7 días</option><option value={30}>30 días</option><option value={90}>90 días</option></select></label>}</div>
      </div>
      {tab==="finanzas"&&<>
        <div className={styles.metrics}>
          <Kpi label="MRR" value={shown(d?.mrr,currency)} detail="MXN al mes · contratos autorizados" tone="green"/>
          <Kpi label="ARR" value={shown(d?.arr,currency)} detail="MRR × 12 · MXN anualizados"/>
          <Kpi label="ARPU" value={shown(d?.arpu,currency)} detail="MRR por cliente de pago"/>
          <Kpi label="Churn (30 días)" value={shown(d?.churn,percent)} detail={d?.churn==null?"Sin base histórica suficiente":"Estimación de bajas / base anterior"}/>
          <Kpi label="Clientes de pago" value={shown(d?.paying)} detail="Suscripción v1 activa y autorizada" href="/superadmin/suscripciones"/>
          <Kpi label="Pagos pendientes" value={shown(d?.paymentDue)} detail="Cobros pendientes o vencidos" tone="amber" href="/superadmin/suscripciones"/>
        </div>
        <div className={styles.charts}>
          <Bars title="Cuotas aprobadas" subtitle="MXN · por fecha de actualización" points={monthlyPoints("income")} format={currency}/>
          <Bars title="Evolución del MRR" subtitle="Observaciones registradas · MXN" points={snapshotPoints("mrr")} format={currency}/>
          <Bars title="Bajas de suscripción" subtitle={"Cancelaciones externas desde "+tracked} points={monthlyPoints("cancellations")} variant="amber"/>
        </div>
        {d&&d.legacyUnverified>0&&<p className={styles.detail}>Se excluyen {fmt(d.legacyUnverified)} suscripciones antiguas sin contrato v1 verificable.</p>}
      </>}
      {tab==="crecimiento"&&<>
        <div className={styles.metrics}>
          <Kpi label="Negocios registrados" value={shown(total)} detail="Total actual" href="/superadmin/negocios"/>
          <Kpi label="Negocios activos" value={shown(enabled)} detail={total&&enabled!=null?percent(enabled/total*100)+" de los registrados":"Acceso a plataforma"} tone="green"/>
          <Kpi label="Suspendidos" value={shown(suspended)} detail="Sin acceso a la plataforma" tone="amber"/>
          <Kpi label="Negocios en prueba" value={shown(d?.trials)} detail="Pruebas vigentes"/>
          <Kpi label="Prospectos captados" value={shown(d?.prospects)} detail="Registros únicos de todas las fechas" href="/superadmin/prospectos"/>
          <Kpi label="Negocios eliminados" value={d?fmt(monthRows.reduce((sum,m)=>sum+m.deletions,0)):shown(undefined)} detail={"Bitácora · "+months+" meses"}/>
        </div>
        <div className={styles.charts}>
          <Bars title="Altas y eliminaciones" subtitle="Registros y bajas definitivas" points={monthRows.map(m=>({label:monthLabel(m.month),value:m.registrations,secondary:m.deletions}))} primaryLabel="Altas" secondaryLabel="Eliminaciones"/>
          <Bars title="Crecimiento de negocios" subtitle="Observaciones reales del total de negocios" points={snapshotPoints("businesses")} variant="blue"/>
        </div>
      </>}
      {tab==="actividad"&&<>
        <div className={styles.metrics}>
          <Kpi label="Usuarios activos" value={shown(d?.activeUsers)} detail="Usuarios habilitados con inicio de sesión en 30 días"/>
          <Kpi label="Ventas procesadas" value={shown(d?.sales30)} detail={d?currency(d.salesVolume30)+" MXN bruto · 30 días":"Últimos 30 días"}/>
          <Kpi label="Negocios sin actividad" value={shown(d?.inactive)} detail="Sin venta ni inicio de sesión en 30 días" tone="amber"/>
          <Kpi label="Conversión comercial" value={shown(d?.conversion,percent)} detail="Convertidos de los captados en 30 días" href="/superadmin/tablero"/>
        </div>
        <div className={styles.charts}><Bars title="Actividad de ventas" subtitle="Ventas conservadas por mes" points={monthlyPoints("sales")} variant="blue"/></div>
      </>}
      <details className={styles.info}><summary>Cómo se calculan los indicadores</summary><p>Las métricas actuales no cambian con los filtros históricos. Las altas anteriores al {tracked} solo incluyen negocios conservados. Los pagos y ventas históricos excluyen registros eliminados. Las observaciones de MRR y crecimiento se guardan al consultar el tablero; no se interpolan fechas faltantes. Churn es una estimación de eventos de cancelación sobre la base observada 30 días antes, no una cohorte de clientes únicos. — indica dato no disponible.</p></details>
    </>}
  </div>;
}
