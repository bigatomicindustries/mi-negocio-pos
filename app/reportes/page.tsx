"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { downloadCsv,type CsvValue } from "@/lib/report-csv";
import {statementRows,resultCategories,grossProfitMetrics,type IncomeStatement,type ResultCategory} from "@/lib/incomeStatement";
import ResultEntriesPanel from "./ResultEntriesPanel";
import { Button } from "../components/ui";

type Summary = { mp_financial_adjustments?:number; sales_before_discounts:number; sales_cost:number; returned_cost:number; sales_reconciliation_difference:number; net:number; tickets:number; refunds:number; gross_sales:number; discounts:number; average_ticket:number; cost:number; gross_profit:number; profit_after_losses:number; inventory_value:number; average_inventory_value:number; rotation:number|null; losses:number; loss_movements:number; cash_shortages:number; cash_overages:number; return_count:number; line_difference:number };
type Product = { product_id:string|null; name:string; unit:string; quantity:number; net:number; cost:number; profit:number };
type Group = { name:string; net:number; tickets:number; refunds:number };
type Day = {day:string; net:number; tickets:number};
type Hour = {hour:number; sales:number; tickets:number};
type Report = {regularizations?:{count:number;amount:number;cash_offset:number};income_statement?:IncomeStatement;manual_payments?:{method:"card"|"transfer";registered:number;pending:number;review:number;reconciled:number;deposited:number;fees:number}[];summary:Summary; daily:Day[]; hourly:Hour[]; products:Product[]; quantity_products:Product[]; profit_products:Product[]; employees:Group[]; branches:Group[]; cash:{sales_cash:number;regularized_cash?:number;entries:number;exits:number;net_cash:number;card_net:number;transfer_net:number;payment_link_net?:number}};
const money = (n:number) => new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n===0?0:n);
const availableMoney=(n:number|undefined|null)=>typeof n==="number"&&Number.isFinite(n)?money(n):"—";
const number = (n:number) => new Intl.NumberFormat("es-MX",{maximumFractionDigits:3}).format(n);
const panel = "min-w-0 rounded-xl border border-(--ui-border) bg-(--ui-surface) p-4";
function today() { return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()); }
const unitLabel=(unit:string)=>({piece:"Pieza",kg:"kg",g:"g",liter:"Litro",meter:"Metro"} as Record<string,string>)[unit]??unit;
const dayLabel=(day:string)=>new Intl.DateTimeFormat("es-MX",{day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(day+"T12:00:00Z"));
function shiftDay(day:string,delta:number){const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);}
function Metric({label,value,detail,comparison}:{label:string;value:string;detail:string;comparison?:string}) {return <article aria-label={label} className={panel}><p className="text-sm text-(--ui-muted)">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums wrap-anywhere">{value}</p><p className="mt-1 text-xs text-(--ui-muted)">{detail}</p>{comparison&&<p className="mt-2 text-xs font-medium">{comparison}</p>}</article>}
function FinancialRow({label,value,subtract=false,total=false}:{label:string;value:number|null;subtract?:boolean;total?:boolean}) {return <div role="group" aria-label={label} className={`flex items-baseline justify-between gap-3 py-2 text-sm ${total?"border-t border-slate-200 font-semibold text-slate-900":"text-slate-600"}`}><span className="min-w-0">{label}</span><span className="shrink-0 text-right font-semibold tabular-nums text-slate-900">{availableMoney(value===null?null:subtract?-value:value)}</span></div>}

function Table({head,rows}:{head:string[];rows:(string|number)[][]}) { return rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-max text-sm"><thead><tr className="border-b border-slate-200 text-left text-slate-500">{head.map(h=><th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-b border-slate-100">{r.map((v,j)=><td key={j} className="px-3 py-2 tabular-nums">{v}</td>)}</tr>)}</tbody></table></div> : <p className="py-5 text-sm text-slate-500">Sin operaciones en este periodo.</p> }

function Section({title,children,subtitle}:{title:string;children:React.ReactNode;subtitle?:string}) {return <section className={panel} aria-label={title}><h3 className="text-base font-semibold">{title}</h3>{subtitle&&<p className="mt-1 text-xs text-(--ui-muted)">{subtitle}</p>}<div className="mt-3">{children}</div></section>}
function Fold({title,children,summary,initialOpen=false}:{title:string;children:React.ReactNode;summary?:string;initialOpen?:boolean}){return <details className="min-w-0 rounded-xl border border-(--ui-border) bg-(--ui-surface)" open={initialOpen||undefined}><summary className="report-disclosure flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3"><span className="min-w-0"><span className="block text-sm font-semibold">{title}</span>{summary&&<span className="mt-0.5 block text-xs text-(--ui-muted)">{summary}</span>}</span><svg aria-hidden="true" className="report-chevron shrink-0" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6"/></svg></summary><div className="border-t border-(--ui-border) p-3 sm:p-4">{children}</div></details>}
function Methodology({children}:{children:React.ReactNode}){return <details className="mt-3 text-xs text-(--ui-muted)"><summary className="cursor-pointer py-2 font-medium">Ver metodología</summary><div className="mt-1 leading-relaxed">{children}</div></details>}
function CompactTable({head,rows}:{head:string[];rows:(string|number)[][]}){const [expanded,setExpanded]=useState(false);return <><Table head={head} rows={expanded?rows:rows.slice(0,5)}/>{rows.length>5&&<Button tone="secondary" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)} className="mt-3 w-full">{expanded?"Mostrar menos":`Ver todas (${rows.length})`}</Button>}</>}
type ChartRow={label:string;value:number;detail?:string};
function TrendChart({rows,label}:{rows:ChartRow[];label:string}){
 const [active,setActive]=useState<number|null>(null);
 if(!rows.length)return <p className="py-6 text-sm text-(--ui-muted)">Sin operaciones en este periodo.</p>;
 const values=rows.map(r=>r.value);const low=Math.min(0,...values),high=Math.max(0,...values);const span=high-low||1;
 const W=560,H=190,L=80,R=14,T=14,B=34,plotW=W-L-R,plotH=H-T-B,step=plotW/rows.length;
 const y=(v:number)=>T+(high-v)/span*plotH;const baseline=high===low?T+plotH:y(0);
 const ticks=high===low?[0]:[...new Set([high,0,low,...(low===0?[high/2]:high===0?[low/2]:[])])].sort((a,b)=>b-a);
 const chosen=active!==null?rows[active]:null;const labelStep=Math.max(1,Math.ceil(rows.length/5));
 return <div className="min-w-0" role="group" aria-label={label}>
  <div className="mb-1 flex min-h-8 flex-wrap items-center justify-between gap-2 text-xs text-(--ui-muted)"><span>{chosen?(chosen.detail??chosen.label):rows.every(r=>r.value===0)?"Sin importe en el periodo":"Selecciona una barra para consultar el importe"}</span>{chosen&&<strong className={"tabular-nums "+(chosen.value<0?"text-(--ui-error)":"text-(--ui-success)")}>{money(chosen.value)}</strong>}</div>
  <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="block overflow-visible" role="group" aria-label={label+" · gráfica de barras"}>
  {ticks.map(v=><g key={v}><line x1={L} x2={W-R} y1={high===low?baseline:y(v)} y2={high===low?baseline:y(v)} stroke="var(--ui-border)" strokeDasharray={v===0?undefined:"4 4"}/><text x={L-6} y={(high===low?baseline:y(v))+4} textAnchor="end" fontSize="12" fill="var(--ui-muted)">{new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",notation:"compact",maximumFractionDigits:1}).format(v)}</text></g>)}
  {rows.map((r,i)=>{const x=L+i*step;const h=Math.abs(y(r.value)-baseline);return <g key={i} role="button" tabIndex={0} aria-label={(r.detail??r.label)+": "+money(r.value)} aria-pressed={active===i} onClick={()=>setActive(i)} onFocus={()=>setActive(i)} onMouseEnter={()=>setActive(i)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setActive(i);}}} className="cursor-pointer outline-none"><title>{r.detail??r.label}: {money(r.value)}</title><rect x={x} y={T} width={step} height={plotH} fill={active===i?"var(--ui-border)":"transparent"} opacity={active===i ? .45 : 1}/><rect x={x+step*.15} y={r.value===0?baseline-1:Math.min(y(r.value),baseline)} width={Math.max(.8,step*.7)} height={r.value===0?1:h} rx={Math.min(3,step*.12)} fill={r.value<0?"var(--ui-error)":r.value===0?"var(--ui-border)":"var(--ui-success)"}/>{(i%labelStep===0||i===rows.length-1&&rows.length%labelStep>1)&&<text x={x+step/2} y={H-12} textAnchor="middle" fontSize="11" fill="var(--ui-muted)">{r.label}</text>}</g>})}
  </svg>
 </div>
}
function dailyChartRows(days:Day[]):ChartRow[]{
 if(days.length<=31)return days.map(d=>({label:dayLabel(d.day),value:d.net}));
 const size=days.length>186?14:7;const result:ChartRow[]=[];
 for(let i=0;i<days.length;i+=size){const chunk=days.slice(i,i+size);result.push({label:dayLabel(chunk[0].day),detail:dayLabel(chunk[0].day)+" – "+dayLabel(chunk[chunk.length-1].day),value:chunk.reduce((sum,d)=>sum+d.net,0)});}
 return result;
}
function RankingBars({rows,format=money}:{rows:ChartRow[];format?:(n:number)=>string}){
 if(!rows.length)return <p className="py-4 text-sm text-(--ui-muted)">Sin operaciones en este periodo.</p>;
 const max=Math.max(1,...rows.map(r=>Math.abs(r.value)));
 return <div className="space-y-3">{rows.map((r,i)=><div key={i} className="min-w-0"><div className="flex items-baseline justify-between gap-2 text-sm"><span className="min-w-0 wrap-anywhere">{r.label}</span><strong className="shrink-0 tabular-nums">{format(r.value)}</strong></div><div className="mt-1 h-2 rounded-full bg-(--ui-panel)" aria-hidden="true"><div className="h-full rounded-full" style={{width:Math.abs(r.value)/max*100+"%",background:r.value<0?"var(--ui-error)":"var(--ui-success)"}}/></div></div>)}</div>
}
function Products({report}:{report:Report}){
 const [mode,setMode]=useState<"income"|"quantity"|"profit">("income");
 const [unit,setUnit]=useState("");
 const units=[...new Set(report.quantity_products.map(p=>p.unit))];
 const chosen=units.includes(unit)?unit:units[0]??"";
 const rows=mode==="income"?report.products:mode==="profit"?report.profit_products:report.quantity_products.filter(p=>p.unit===chosen);
 return <Section title="Productos" subtitle="Ranking del periodo">
  <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label="Ranking de productos">{([["income","Por ventas"],["quantity","Por cantidad"],["profit","Rentabilidad"]] as const).map(([id,name])=><Button key={id} tone={mode===id?"primary":"secondary"} aria-pressed={mode===id} onClick={()=>setMode(id)}>{name}</Button>)}</div>
  {mode==="quantity"&&units.length>0&&<label className="mb-3 flex flex-wrap items-center gap-2 text-sm">Unidad<select className="rounded-lg border border-(--ui-border) p-2" value={chosen} onChange={e=>setUnit(e.target.value)}>{units.map(u=><option key={u} value={u}>{unitLabel(u)}</option>)}</select></label>}
  <RankingBars rows={rows.slice(0,5).map(p=>({label:p.name,value:mode==="income"?p.net:mode==="profit"?p.profit:p.quantity}))} format={mode==="quantity"?number:money}/>
  <details className="mt-3"><summary className="cursor-pointer py-2 text-sm font-medium text-(--ui-success)">Ver detalle de productos</summary><CompactTable key={mode+chosen} head={mode==="profit"?["Producto","Ventas netas","Costo neto","Utilidad comercial","Margen comercial"]:["Producto","Unidad","Cantidad neta","Ventas netas"]} rows={rows.map(p=>mode==="profit"?[p.name,money(p.net),money(p.cost),money(p.profit),p.net>0?number(p.profit/p.net*100)+"%":"—"]:[p.name,unitLabel(p.unit),number(p.quantity),money(p.net)])}/></details>
  <Methodology>{mode==="quantity"?"Ranking separado por unidad; no se comparan piezas con kilogramos (hasta 100 por unidad).":mode==="profit"?"Rentabilidad comercial por partida, sin repartir los impuestos indirectos del estado de resultados (hasta 100).":"Productos por ingresos netos (hasta 100)."}</Methodology>
 </Section>
}
function paymentRows(cash:Report["cash"]):[string,number][] {
  return [["Ventas en efectivo",cash.sales_cash],...(cash.regularized_cash?[["Efectivo regularizado fuera de caja",-cash.regularized_cash] as [string,number]]:[]),["Entradas de caja",cash.entries],
    ["Salidas de caja (incluyen devoluciones)",cash.exits],["Flujo neto de caja",cash.net_cash],
    ["Tarjeta neta registrada",cash.card_net],["Transferencia neta registrada",cash.transfer_net],
    ["Enlaces de pago netos",cash.payment_link_net??0]];
}

export default function ReportsPage() {
  const {canAccessModule,cargando,cargandoSucursales,sucursales,sucursalActiva,negocio,perfil}=useAuth();
  const allowed=canAccessModule("reports");
  const [from,setFrom]=useState(()=>today().slice(0,7)+"-01");
  const [to,setTo]=useState(today);
  const [branch,setBranch]=useState("");
  const [revision,setRevision]=useState(0);
  const [compare,setCompare]=useState(false);
  const [exportScope,setExportScope]=useState("all");
  const [previous,setPrevious]=useState<{key:string;data:Report|null;error:boolean}|null>(null);
  const [result,setResult]=useState<{key:string;data:Report|null;error:string}|null>(null);
  const selected=branch && sucursales.some(s=>s.id===branch)?branch:"";
  const key=JSON.stringify([negocio?.id,perfil?.id,from,to,selected,revision]);
  useEffect(()=>{
    if(cargando||cargandoSucursales||!allowed||!negocio?.id||!perfil?.id) return;
    let active=true;
    async function load(){
      if(!from||!to||from>to||to>today()||(Date.parse(to)-Date.parse(from))/86400000>365){if(active)setResult({key,data:null,error:"Selecciona fechas válidas, de hasta 366 días y sin fechas futuras."});return;}
      try{
        const {data,error}=await supabase.rpc("get_pos_reports",{p_from:from,p_to:to,p_branch_id:selected||null});
        if(error||!data) throw error??new Error("Sin respuesta del servidor");
        if(active)setResult({key,data:data as Report,error:""});
      }catch(e){if(active)setResult({key,data:null,error:e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudieron cargar los reportes."});}
    }
    void load(); return ()=>{active=false};
  },[key,from,to,selected,allowed,cargando,cargandoSucursales,negocio?.id,perfil?.id]);
  useEffect(()=>{
    if(!compare||cargando||cargandoSucursales||!allowed||!negocio?.id||!perfil?.id||!from||!to||from>to||to>today()||(Date.parse(to)-Date.parse(from))/86400000>365)return;
    let live=true;const days=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
    void (async()=>{try{const {data,error}=await supabase.rpc("get_pos_reports",{p_from:shiftDay(from,-days),p_to:shiftDay(from,-1),p_branch_id:selected||null});if(error||!data)throw error; if(live)setPrevious({key,data:data as Report,error:false});}catch{if(live)setPrevious({key,data:null,error:true});}})();
    return()=>{live=false};
  },[compare,key,from,to,selected,allowed,cargando,cargandoSucursales,negocio?.id,perfil?.id]);
  if(cargando||cargandoSucursales)return <main className="p-6">Cargando acceso…</main>;
  if(!allowed)return <main className="p-6">No tienes permiso para consultar reportes.</main>;
  const report=result?.key===key?result.data:null;
  const error=result?.key===key?result.error:"";
  const s=report?.summary;
  const income=report?.income_statement;
  const gross=s?grossProfitMetrics(s,income):null;
  const prev=compare&&previous?.key===key?previous.data:null;
  const compareText=(now:number|undefined,old:number|undefined)=>{if(!compare||!prev||typeof now!=="number"||typeof old!=="number")return undefined;const delta=now-old;return (delta>0?"+":"")+money(delta)+" vs. periodo anterior"+(old>0?` (${delta>0?"+":""}${number(delta/old*100)}%)`:"");};
  function preset(days:number|null){const t=today();setTo(t);setFrom(days===null?t.slice(0,7)+"-01":shiftDay(t,1-days));}
  function exportar(){
    if(!report||!s||!gross)return;
    const rows:CsvValue[][]=[["Sección","Concepto","Unidad","Cantidad","Tickets","Ventas netas MXN","Costo MXN","Utilidad MXN","Devoluciones MXN","Importe/valor"]];
    const add=(section:string,concept:string,value:CsvValue)=>rows.push([section,concept,"",null,null,null,null,null,null,value]);
    add("Filtros","Desde",from);add("Filtros","Hasta",to);add("Filtros","Sucursal",sucursales.find(b=>b.id===selected)?.name??"Todas las autorizadas");
    add("Resumen","Ventas netas",s.net);if(report.regularizations){add("Resumen","Ventas regularizadas fuera de turno",report.regularizations.amount);add("Resumen","Reclasificación de sobrantes históricos",report.regularizations.cash_offset);}add("Resumen","Ventas antes de devoluciones",s.gross_sales);add("Resumen","Descuentos",s.discounts);add("Resumen","Tickets",s.tickets);add("Resumen","Devoluciones",s.refunds);add("Resumen","Ajustes financieros MP (sin duplicar devoluciones)",s.mp_financial_adjustments??0);add("Resumen","Costo neto",s.cost);add("Resumen",gross.commercial.label,gross.commercial.value);add("Resumen",gross.adjusted.label,gross.adjusted.value);add("Resumen","Utilidad operativa estimada",income?.operating??null);add("Resumen","Utilidad neta estimada",income?.net??null);add("Resumen","Inventario actual",s.inventory_value);add("Resumen","Inventario promedio estimado",s.average_inventory_value);add("Resumen","Rotación estimada",s.rotation);add("Resumen","Ticket promedio",s.average_ticket);add("Resumen","Pérdidas estimadas",s.losses);add("Resumen","Faltantes",s.cash_shortages);add("Resumen","Sobrantes",s.cash_overages);
    for(const [label,value] of [["Ventas brutas",s.sales_before_discounts],["Descuentos",s.discounts],["Ventas después de descuentos",s.gross_sales],["Devoluciones",s.refunds],["Ventas netas",s.net],["Costo de productos vendidos",s.sales_cost],["Costo recuperado por devoluciones",s.returned_cost],["Costo neto de ventas",s.cost],[gross.commercial.label,gross.commercial.value],["Diferencia de cabeceras históricas",s.sales_reconciliation_difference]] as const)add("Desglose financiero",label,value);
    for(const d of report.daily)rows.push(["Ventas por día",d.day,"",null,d.tickets,d.net]);
    for(const h of report.hourly)rows.push(["Ventas por hora (antes de devoluciones)",String(h.hour).padStart(2,"0")+":00","",null,h.tickets,null,null,null,null,h.sales]);
    for(const [section,products] of [["Productos por ingreso (hasta 100)",report.products],["Productos por cantidad (hasta 100 por unidad)",report.quantity_products],["Rentabilidad comercial por producto (hasta 100)",report.profit_products]] as const)
      for(const p of products)rows.push([section,p.name,p.unit,p.quantity,null,p.net,p.cost,p.profit]);
    for(const [section,groups] of [["Empleados",report.employees],["Sucursales",report.branches]] as const)
      for(const g of groups)rows.push([section,g.name,"",null,g.tickets,g.net,null,null,g.refunds]);
    for(const [label,value] of paymentRows(report.cash))add("Caja y pagos",label,value);
    for(const r of report.manual_payments??[]){const m=r.method==="card"?"Tarjeta":"Transferencia";for(const [label,value] of [["Registrado (fecha venta)",r.registered],["Pendiente (estado actual)",r.pending],["En revisión (estado actual)",r.review],["Conciliado (estado actual)",r.reconciled],["Abono (fecha liquidación)",r.deposited],["Comisión (fecha liquidación)",r.fees]] as const)add("Conciliación bancaria manual",m+" · "+label,value);}
    if(income){for(const r of statementRows(income))add("Estado de resultados estimado",r.label,r.value);for(const [k,v] of Object.entries(income.categories))add("Registro financiero",resultCategories[k as ResultCategory],v);add("Estado de resultados estimado","Movimientos de caja sin clasificar",income.unclassified_cash);add("Estado de resultados estimado","Cobros manuales pendientes o en revisión",income.pending_manual_payments);}
    const scopes:Record<string,string[]>={sales:["Ventas por día","Ventas por hora (antes de devoluciones)","Empleados","Sucursales"],products:["Productos por ingreso (hasta 100)","Productos por cantidad (hasta 100 por unidad)","Rentabilidad comercial por producto (hasta 100)"],finance:["Resumen","Desglose financiero","Caja y pagos","Conciliación bancaria manual","Estado de resultados estimado","Registro financiero"]};
    const chosen=exportScope==="all"?rows:rows.filter((row,i)=>i===0||row[0]==="Filtros"||scopes[exportScope]?.includes(String(row[0])));
    downloadCsv("reportes-pos-"+from+"_"+to+(exportScope==="all"?"":"-"+exportScope)+".csv",chosen.map(row=>Array.from({length:10},(_,i)=>row[i])));
  }
  const groupRows=(rows:Group[])=>rows.map(r=>[r.name,number(r.tickets),money(r.refunds),money(r.net)]);
  const alertCount=income?.unclassified_cash??0;
  const pending=income?.pending_manual_payments??0;
  const hasAlerts=alertCount>0||Math.abs(pending)>0.005;
  return <main className="pos-reports min-h-screen bg-slate-50 px-4 py-6 sm:px-6"><div className="mx-auto max-w-7xl space-y-5">
    <header><h1 className="text-3xl font-semibold">Reportes</h1><p className="mt-1 text-sm text-(--ui-muted)">Conoce cómo va tu negocio.</p></header>
    <section aria-label="Filtros de reportes" className={panel+" space-y-3"}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Periodo rápido">
        {([[1,"Hoy"],[7,"7 días"],[30,"30 días"],[null,"Este mes"]] as const).map(([days,label])=><Button key={label} tone={to===today()&&from===(days===null?today().slice(0,7)+"-01":shiftDay(today(),1-days))?"primary":"secondary"} onClick={()=>preset(days)}>{label}</Button>)}
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.3fr_auto]">
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium">Desde<input className="min-w-0 w-full rounded-lg border border-(--ui-border) p-2 text-sm" type="date" value={from} max={to||today()} onChange={e=>setFrom(e.target.value)}/></label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium">Hasta<input className="min-w-0 w-full rounded-lg border border-(--ui-border) p-2 text-sm" type="date" value={to} min={from} max={today()} onChange={e=>setTo(e.target.value)}/></label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium">Sucursal<select aria-label="Sucursal" className="min-w-0 w-full rounded-lg border border-(--ui-border) p-2 text-sm" value={selected} onChange={e=>setBranch(e.target.value)}><option value="">Todas las autorizadas</option>{sucursales.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <Button tone="secondary" onClick={()=>setRevision(v=>v+1)}>Actualizar</Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/> Comparar con periodo anterior</label>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Contenido del CSV" className="min-w-0 rounded-lg border border-(--ui-border) p-2 text-sm" value={exportScope} onChange={e=>setExportScope(e.target.value)}><option value="all">Reporte completo</option><option value="sales">Ventas y sucursales</option><option value="products">Productos</option><option value="finance">Finanzas</option></select>
          <Button tone="secondary" disabled={!report} onClick={exportar}>Exportar CSV</Button>
        </div>
      </div>
      <p className="text-xs text-(--ui-muted)">Horario de Ciudad de México · Devoluciones por fecha de registro.</p>
      {compare&&<p role="status" className="text-xs text-(--ui-muted)">{previous?.key===key?(previous.error?"No se pudo consultar el periodo anterior.":`Comparación: ${shiftDay(from,-(Math.round((Date.parse(to)-Date.parse(from))/86400000)+1))} al ${shiftDay(from,-1)}`):"Consultando periodo anterior…"}</p>}
    </section>
    {error?<p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error}</p>:!report||!s||!gross?<p role="status" className="p-5 text-(--ui-muted)">Cargando reportes…</p>:<>
      <section aria-label="Resumen del negocio" className="space-y-2">
        <h2 className="text-lg font-semibold">Resumen</h2>
        <div className="pos-mobile-metrics grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Ventas netas" value={money(s.net)} detail={"Devoluciones: "+money(s.refunds)} comparison={compareText(s.net,prev?.summary.net)}/>
          <Metric label="Utilidad operativa estimada" value={availableMoney(income?.operating)} detail="Después de gastos registrados" comparison={compareText(income?.operating,prev?.income_statement?.operating)}/>
          <Metric label="Ticket promedio" value={money(s.average_ticket)} detail={number(s.tickets)+(s.tickets===1?" ticket":" tickets")+" · antes de devoluciones"} comparison={compareText(s.average_ticket,prev?.summary.average_ticket)}/>
          <Metric label="Valor de inventario actual" value={money(s.inventory_value)} detail="A costo vigente · no depende del periodo"/>
        </div>
        {hasAlerts&&<div role="status" className="rounded-lg border border-(--ui-border) p-3 text-sm"><strong className="text-(--ui-warning)">Por atender</strong><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{alertCount>0&&<a href="#registro-financiero" onClick={()=>{const el=document.querySelector<HTMLDetailsElement>("#registro-financiero > details");if(el)el.open=true;}} className="underline">{number(alertCount)} movimientos sin clasificar ({money(income?.unclassified_cash_amount??0)})</a>}{Math.abs(pending)>0.005&&<a href="/historial" className="underline">{money(pending)} en pagos manuales pendientes o en revisión</a>}</div></div>}
        {typeof s.sales_reconciliation_difference==="number"&&s.sales_reconciliation_difference!==0&&<p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Las cabeceras históricas presentan una diferencia de {money(s.sales_reconciliation_difference)} entre subtotales, descuentos y totales registrados. Las ventas netas se calculan con el total registrado.</p>}
        {Math.abs(s.line_difference)>0.01&&<p role="status" className="rounded-xl border border-amber-300 p-3 text-sm text-amber-800">Hay una diferencia de {money(s.line_difference)} entre los totales de ventas y las partidas históricas. La rentabilidad por producto puede no conciliar con el resumen.</p>}
      </section>
      <section aria-label="Tendencias" className="space-y-3">
        <h2 className="text-lg font-semibold">Tendencias</h2>
        <div className="grid gap-3 xl:grid-cols-2">
          <Section title="Ventas netas por día" subtitle={report.daily.length>31?(report.daily.length>186?"Agrupadas cada 14 días":"Agrupadas cada 7 días"):"Importes netos · MXN"}><TrendChart label="Ventas netas por día" rows={dailyChartRows(report.daily)}/><details className="mt-2"><summary className="cursor-pointer py-2 text-sm font-medium text-(--ui-success)">Ver ventas por día</summary><CompactTable head={["Fecha","Tickets","Ventas netas"]} rows={report.daily.map(d=>[d.day,number(d.tickets),money(d.net)])}/></details></Section>
          <Section title="Ventas por hora" subtitle="Importes cobrados antes de devoluciones"><TrendChart label="Ventas por hora" rows={report.hourly.map(h=>({label:String(h.hour).padStart(2,"0")+":00",value:h.sales}))}/><details className="mt-2"><summary className="cursor-pointer py-2 text-sm font-medium text-(--ui-success)">Ver detalle por hora</summary><CompactTable head={["Hora","Tickets","Importe"]} rows={report.hourly.map(h=>[String(h.hour).padStart(2,"0")+":00",number(h.tickets),money(h.sales)])}/></details></Section>
        </div>
        <Section title="Métodos de pago" subtitle="Importes registrados por el POS"><RankingBars rows={[{label:"Efectivo · ventas",value:report.cash.sales_cash},{label:"Tarjeta · neto",value:report.cash.card_net},{label:"Transferencia · neto",value:report.cash.transfer_net},{label:"Enlace de pago · neto",value:report.cash.payment_link_net??0}]}/><Methodology>Los importes conservan la definición del reporte: ventas en efectivo y cobros netos registrados de tarjeta, transferencia y enlaces. No representan depósitos conciliados ni una composición porcentual del total de ventas netas.</Methodology></Section>
      </section>
      <section aria-label="Análisis comercial" className="space-y-3">
        <h2 className="text-lg font-semibold">Análisis comercial</h2>
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <Products key={key} report={report}/>
          <div className="min-w-0 space-y-3">
            <Section title="Ventas por empleado"><RankingBars rows={report.employees.slice(0,5).map(g=>({label:g.name,value:g.net}))}/><details className="mt-2"><summary className="cursor-pointer py-2 text-sm font-medium text-(--ui-success)">Ver detalle por empleado</summary><CompactTable head={["Empleado","Tickets","Devoluciones","Ventas netas"]} rows={groupRows(report.employees)}/></details><Methodology>Devoluciones atribuidas al vendedor original.</Methodology></Section>
            {report.branches.length>1&&<Section title="Comparación de sucursales"><RankingBars rows={report.branches.slice(0,5).map(g=>({label:g.name,value:g.net}))}/><details className="mt-2"><summary className="cursor-pointer py-2 text-sm font-medium text-(--ui-success)">Ver detalle de sucursales</summary><CompactTable head={["Sucursal","Tickets","Devoluciones","Ventas netas"]} rows={groupRows(report.branches)}/></details></Section>}
          </div>
        </div>
      </section>
      <section aria-label="Finanzas y operación" className="space-y-3">
        <h2 className="text-lg font-semibold">Finanzas y operación</h2>
        <Fold title="Estado de resultados estimado" summary={income?"Utilidad neta estimada: "+money(income.net)+" · resultado provisional":"No disponible"}>
          {income?<><div className="grid gap-4 lg:grid-cols-2"><div>{statementRows(income).map(r=><FinancialRow key={r.label} label={r.label} value={r.value} total={r.total}/>)}</div><div className="space-y-3"><Metric label="Utilidad neta estimada" value={money(income.net)} detail="Después de gastos financieros e impuesto sobre la renta registrados."/><Table head={["Categoría registrada","Importe"]} rows={Object.entries(income.categories).map(([k,v])=>[resultCategories[k as ResultCategory]??k,money(Number(v))])}/></div></div><Methodology>Resultado gerencial provisional: depende de los conceptos registrados; no es un estado fiscal ni una contabilidad completa. Las comisiones manuales se reconocen en la fecha de liquidación. Los costos y mermas conservan la metodología del POS; impuestos, gastos y comisiones externas requieren captura. No se deducen compras de inventario ni devoluciones dos veces.</Methodology></>:<p>Estado de resultados no disponible.</p>}
        </Fold>
        <Fold title="Rentabilidad y desglose financiero" summary={"Costo neto: "+money(s.cost)+" · Utilidad comercial: "+availableMoney(gross.commercial.value)}>
          <div className="mb-3 grid gap-2 sm:grid-cols-2">
            <Metric label={gross.commercial.label} value={availableMoney(gross.commercial.value)} detail="Antes del ajuste de impuestos indirectos"/>
            <Metric label={gross.adjusted.label} value={availableMoney(gross.adjusted.value)} detail="Después de impuestos indirectos registrados"/>
          </div>
      <section aria-label="Desglose financiero" className="min-w-0">
        
        <p className="mt-1 text-sm text-slate-500">Importes del periodo y las sucursales seleccionadas.</p>
        <div className="mt-4 grid gap-5 lg:grid-cols-2 lg:gap-8">
          <div className="min-w-0">
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Ventas</h3>
            <FinancialRow label="Ventas brutas" value={s.sales_before_discounts}/>
            <FinancialRow label="Descuentos" value={s.discounts} subtract/>
            <FinancialRow label="Ventas después de descuentos" value={s.gross_sales}/>
            <FinancialRow label="Devoluciones" value={s.refunds} subtract/>
            {Boolean(s.mp_financial_adjustments)&&<p className="text-xs text-slate-500">Incluye {money(s.mp_financial_adjustments??0)} de ajustes financieros Mercado Pago, sin asignar a productos ni modificar existencias.</p>}
            <FinancialRow label="Ventas netas" value={s.net} total/>
            <p className="mt-1 text-xs text-slate-500">{number(s.return_count)} devolución(es) de clientes en el periodo.</p>
          </div>
          <div className="min-w-0">
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Costos y utilidad</h3>
            <FinancialRow label="Costo de productos vendidos" value={s.sales_cost}/>
            <FinancialRow label="Costo recuperado por devoluciones" value={s.returned_cost} subtract/>
            <FinancialRow label="Costo neto de ventas" value={s.cost} total/>
            <FinancialRow label={gross.commercial.label} value={gross.commercial.value} total/>
          </div>
        </div>
        
        <Methodology>Las devoluciones se reconocen en la fecha del reembolso. El ticket promedio es antes de devoluciones; la utilidad bruta comercial no descuenta gastos operativos, impuestos ni comisiones. La utilidad bruta ajustada descuenta únicamente los impuestos indirectos registrados. El saldo de caja se calcula por separado.</Methodology>
      </section>

        </Fold>
        <div id="registro-financiero" className="scroll-mt-4">
          <Fold title="Registro financiero" summary={selected?"Capturar y clasificar gastos e ingresos":"Selecciona una sucursal para registrar conceptos"} initialOpen={!!selected}>
            {selected?<ResultEntriesPanel key={JSON.stringify([negocio?.id,perfil?.id,selected,from,to])} branchId={selected} actor={perfil?.id} from={from} to={to} onChanged={()=>setRevision(v=>v+1)}/>:<div className="flex flex-wrap items-center gap-2"><p className="text-sm text-(--ui-muted)">Selecciona una sucursal para capturar o clasificar conceptos financieros.</p>{sucursalActiva&&<Button tone="secondary" onClick={()=>setBranch(sucursalActiva.id)}>Usar sucursal actual</Button>}</div>}
          </Fold>
        </div>
        <Fold title="Devoluciones y pérdidas" summary={number(s.return_count)+" devoluciones · "+money(s.refunds)+" devueltos"}><Table head={["Concepto","Importe"]} rows={[[number(s.return_count)+" devoluciones",money(s.refunds)],[number(s.loss_movements)+" ajustes negativos (merma estimada)",money(s.losses)],["Faltantes de arqueo",money(s.cash_shortages)],["Sobrantes de arqueo",money(s.cash_overages)]]}/></Fold>
        <Fold title="Inventario y rotación" summary={money(s.inventory_value)+" actuales · "+(s.rotation===null?"Rotación no disponible":number(s.rotation)+"× de rotación")}><Table head={["Concepto","Valor"]} rows={[["Inventario actual",money(s.inventory_value)],["Inventario promedio estimado",money(s.average_inventory_value)],["Costo neto de ventas",money(s.cost)],["Rotación del periodo",s.rotation===null?"No disponible":number(s.rotation)+"×"]]}/><Methodology>Promedio de existencias inicial y final reconstruidas desde movimientos, valoradas al costo vigente. No equivale a un historial contable valorizado.</Methodology></Fold>
        {!!report.regularizations?.count&&<Section title="Regularizaciones posteriores al cierre" subtitle="Incluidas en ventas netas por fecha de reconocimiento; fuera del arqueo de cualquier turno"><Table head={["Concepto","Importe"]} rows={[[number(report.regularizations.count)+" ventas regularizadas",money(report.regularizations.amount)],["Sobrante histórico reclasificado (sin duplicar ingreso)",money(report.regularizations.cash_offset)]]}/><Methodology>No se modifican cierres históricos. El efectivo regularizado no vuelve a sumarse al flujo de caja; la reclasificación compensa el sobrante reconocido anteriormente.</Methodology></Section>}
        <Fold title="Conciliación bancaria manual" summary={Math.abs(pending)>0.005?money(pending)+" pendientes o en revisión":(report.manual_payments??[]).length?"Consultar movimientos registrados":"Sin operaciones en este periodo"}><Table head={["Método","Registrado","Pendiente","En revisión","Conciliado","Abonado","Comisiones"]} rows={(report.manual_payments??[]).map(r=>[r.method==="card"?"Tarjeta":"Transferencia",money(r.registered),money(r.pending),money(r.review),money(r.reconciled),money(r.deposited),money(r.fees)])}/><Methodology>Registrado y estados actuales se agrupan por fecha de venta; abonos y comisiones por fecha de liquidación. Importes brutos de cobros manuales, antes de devoluciones; no son el saldo del banco. No incluye Point ni enlaces de pago.</Methodology><a href="/historial" className="mt-2 inline-block font-semibold text-(--ui-success)">Ir a Historial → Pagos bancarios</a></Fold>
        <Fold title="Flujo de efectivo y pagos registrados" summary={"Flujo neto de caja: "+money(report.cash.net_cash)}><Table head={["Concepto","Importe"]} rows={paymentRows(report.cash).map(([label,value])=>[label,money(value)])}/><Methodology>El flujo de caja excluye fondos de apertura y retiros de cierre. Tarjetas y transferencias son registros del POS, no depósitos bancarios conciliados.</Methodology></Fold>
      </section>
    </>}
  </div></main>;
}
