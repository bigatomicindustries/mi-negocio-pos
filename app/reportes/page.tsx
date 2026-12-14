"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { downloadCsv,type CsvValue } from "@/lib/report-csv";
import {statementRows,resultCategories,grossProfitMetrics,type IncomeStatement,type ResultCategory} from "@/lib/incomeStatement";
import ResultEntriesPanel from "./ResultEntriesPanel";

type Summary = { mp_financial_adjustments?:number; sales_before_discounts:number; sales_cost:number; returned_cost:number; sales_reconciliation_difference:number; net:number; tickets:number; refunds:number; gross_sales:number; discounts:number; average_ticket:number; cost:number; gross_profit:number; profit_after_losses:number; inventory_value:number; average_inventory_value:number; rotation:number|null; losses:number; loss_movements:number; cash_shortages:number; cash_overages:number; return_count:number; line_difference:number };
type Product = { product_id:string|null; name:string; unit:string; quantity:number; net:number; cost:number; profit:number };
type Group = { name:string; net:number; tickets:number; refunds:number };
type Day = {day:string; net:number; tickets:number};
type Hour = {hour:number; sales:number; tickets:number};
type Report = {income_statement?:IncomeStatement;manual_payments?:{method:"card"|"transfer";registered:number;pending:number;review:number;reconciled:number;deposited:number;fees:number}[];summary:Summary; daily:Day[]; hourly:Hour[]; products:Product[]; quantity_products:Product[]; profit_products:Product[]; employees:Group[]; branches:Group[]; cash:{sales_cash:number;entries:number;exits:number;net_cash:number;card_net:number;transfer_net:number;payment_link_net?:number}};
const money = (n:number) => new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
const availableMoney=(n:number|undefined|null)=>typeof n==="number"&&Number.isFinite(n)?money(n):"—";
const number = (n:number) => new Intl.NumberFormat("es-MX",{maximumFractionDigits:3}).format(n);
const panel = "rounded-2xl border border-slate-200 bg-white p-5";
function today() { return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()); }
function Metric({label,value,detail}:{label:string;value:string;detail:string}) {return <article aria-label={label} className={panel}><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900 break-words">{value}</p><p className="mt-2 text-xs text-slate-500">{detail}</p></article>}
function FinancialRow({label,value,subtract=false,total=false}:{label:string;value:number|null;subtract?:boolean;total?:boolean}) {return <div role="group" aria-label={label} className={`flex items-baseline justify-between gap-3 py-2.5 text-sm ${total?"border-t border-slate-200 font-semibold text-slate-900":"text-slate-600"}`}><span className="min-w-0">{label}</span><span className="shrink-0 text-right font-semibold tabular-nums text-slate-900">{availableMoney(value===null?null:subtract?-value:value)}</span></div>}
function Bars({rows}:{rows:{label:string;value:number}[]}) {
  const max = Math.max(1,...rows.map(r=>Math.abs(r.value)));
  return <div className="space-y-2">{rows.map((r,i)=><div key={i} className="grid grid-cols-[4.5rem_1fr_6.5rem] items-center gap-2 text-xs"><span className="text-slate-600">{r.label}</span><div className="h-3 rounded bg-slate-100"><div className={"h-3 rounded "+(r.value<0?"bg-red-500":"bg-emerald-600")} style={{width:Math.abs(r.value)/max*100+"%"}}/></div><span className="text-right tabular-nums">{money(r.value)}</span></div>)}</div>
}
function Table({head,rows}:{head:string[];rows:(string|number)[][]}) { return rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-max text-sm"><thead><tr className="border-b border-slate-200 text-left text-slate-500">{head.map(h=><th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-b border-slate-100">{r.map((v,j)=><td key={j} className="px-3 py-3 tabular-nums">{v}</td>)}</tr>)}</tbody></table></div> : <p className="py-5 text-sm text-slate-500">Sin operaciones en este periodo.</p> }
function Section({title,children}:{title:string;children:React.ReactNode}) {return <section className={panel}><h2 className="mb-4 text-lg font-bold text-slate-900">{title}</h2>{children}</section>}
export default function ReportsPage() {
  const {canAccessModule,cargando,cargandoSucursales,sucursales,sucursalActiva,negocio,perfil}=useAuth();
  const allowed=canAccessModule("reports");
  const [from,setFrom]=useState(()=>today().slice(0,7)+"-01");
  const [to,setTo]=useState(today);
  const [branch,setBranch]=useState("");
  const [revision,setRevision]=useState(0);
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
  if(cargando||cargandoSucursales)return <main className="p-6">Cargando acceso…</main>;
  if(!allowed)return <main className="p-6">No tienes permiso para consultar reportes.</main>;
  const report=result?.key===key?result.data:null;
  const error=result?.key===key?result.error:"";
  const s=report?.summary;
  const income=report?.income_statement;
  const gross=s?grossProfitMetrics(s,income):null;
  function exportar(){
    if(!report||!s||!gross)return;
    const rows:CsvValue[][]=[["Sección","Concepto","Unidad","Cantidad","Tickets","Ventas netas MXN","Costo MXN","Utilidad MXN","Devoluciones MXN","Importe/valor"]];
    const add=(section:string,concept:string,value:CsvValue)=>rows.push([section,concept,"",null,null,null,null,null,null,value]);
    add("Filtros","Desde",from);add("Filtros","Hasta",to);add("Filtros","Sucursal",sucursales.find(b=>b.id===selected)?.name??"Todas las autorizadas");
    add("Resumen","Ventas netas",s.net);add("Resumen","Ventas antes de devoluciones",s.gross_sales);add("Resumen","Descuentos",s.discounts);add("Resumen","Tickets",s.tickets);add("Resumen","Devoluciones",s.refunds);add("Resumen","Ajustes financieros MP (sin duplicar devoluciones)",s.mp_financial_adjustments??0);add("Resumen","Costo neto",s.cost);add("Resumen",gross.commercial.label,gross.commercial.value);add("Resumen",gross.adjusted.label,gross.adjusted.value);add("Resumen","Utilidad operativa estimada",income?.operating??null);add("Resumen","Utilidad neta estimada",income?.net??null);add("Resumen","Inventario actual",s.inventory_value);add("Resumen","Inventario promedio estimado",s.average_inventory_value);add("Resumen","Rotación estimada",s.rotation);add("Resumen","Ticket promedio",s.average_ticket);add("Resumen","Pérdidas estimadas",s.losses);add("Resumen","Faltantes",s.cash_shortages);add("Resumen","Sobrantes",s.cash_overages);
    for(const [label,value] of [["Ventas brutas",s.sales_before_discounts],["Descuentos",s.discounts],["Ventas después de descuentos",s.gross_sales],["Devoluciones",s.refunds],["Ventas netas",s.net],["Costo de productos vendidos",s.sales_cost],["Costo recuperado por devoluciones",s.returned_cost],["Costo neto de ventas",s.cost],[gross.commercial.label,gross.commercial.value],["Diferencia de cabeceras históricas",s.sales_reconciliation_difference]] as const)add("Desglose financiero",label,value);
    for(const d of report.daily)rows.push(["Ventas por día",d.day,"",null,d.tickets,d.net]);
    for(const h of report.hourly)rows.push(["Ventas por hora (antes de devoluciones)",String(h.hour).padStart(2,"0")+":00","",null,h.tickets,null,null,null,null,h.sales]);
    for(const [section,products] of [["Productos por ingreso (hasta 100)",report.products],["Productos por cantidad (hasta 100 por unidad)",report.quantity_products],["Rentabilidad comercial por producto (hasta 100)",report.profit_products]] as const)
      for(const p of products)rows.push([section,p.name,p.unit,p.quantity,null,p.net,p.cost,p.profit]);
    for(const [section,groups] of [["Empleados",report.employees],["Sucursales",report.branches]] as const)
      for(const g of groups)rows.push([section,g.name,"",null,g.tickets,g.net,null,null,g.refunds]);
    for(const [label,value] of [["Ventas en efectivo",report.cash.sales_cash],["Entradas",report.cash.entries],["Salidas",report.cash.exits],["Flujo neto",report.cash.net_cash],["Tarjeta neta registrada",report.cash.card_net],["Transferencia neta registrada",report.cash.transfer_net]] as const)add("Caja y pagos",label,value);
    for(const r of report.manual_payments??[]){const m=r.method==="card"?"Tarjeta":"Transferencia";for(const [label,value] of [["Registrado (fecha venta)",r.registered],["Pendiente (estado actual)",r.pending],["En revisión (estado actual)",r.review],["Conciliado (estado actual)",r.reconciled],["Abono (fecha liquidación)",r.deposited],["Comisión (fecha liquidación)",r.fees]] as const)add("Conciliación bancaria manual",m+" · "+label,value);}
    if(income){for(const r of statementRows(income))add("Estado de resultados estimado",r.label,r.value);for(const [k,v] of Object.entries(income.categories))add("Registro financiero",resultCategories[k as ResultCategory],v);add("Estado de resultados estimado","Movimientos de caja sin clasificar",income.unclassified_cash);add("Estado de resultados estimado","Cobros manuales pendientes o en revisión",income.pending_manual_payments);}
    downloadCsv("reportes-pos-"+from+"_"+to+".csv",rows.map(row=>Array.from({length:10},(_,i)=>row[i])));
  }
  const groupRows=(rows:Group[])=>rows.map(r=>[r.name,number(r.tickets),money(r.refunds),money(r.net)]);
  return <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl space-y-6">
    <header><h1 className="text-3xl font-semibold text-slate-900">Reportes</h1><p className="mt-2 text-slate-500">Inteligencia comercial · Ventas, rentabilidad, inventario y caja.</p></header>
    <section className={panel+" flex flex-wrap items-end gap-4"}>
      <label className="flex flex-col gap-1 text-sm font-medium">Desde<input className="rounded-xl border border-slate-300 p-2" type="date" value={from} max={to||today()} onChange={e=>setFrom(e.target.value)}/></label>
      <label className="flex flex-col gap-1 text-sm font-medium">Hasta<input className="rounded-xl border border-slate-300 p-2" type="date" value={to} min={from} max={today()} onChange={e=>setTo(e.target.value)}/></label>
      <label className="flex flex-col gap-1 text-sm font-medium">Sucursal<select aria-label="Sucursal" className="rounded-xl border border-slate-300 p-2" value={selected} onChange={e=>setBranch(e.target.value)}><option value="">Todas las autorizadas</option>{sucursales.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      {sucursalActiva&&<button className="rounded-xl border border-slate-300 px-4 py-2 text-sm" onClick={()=>setBranch(sucursalActiva.id)}>Sucursal actual</button>}
      <button className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white" onClick={()=>setRevision(v=>v+1)}>Actualizar</button>
      <button type="button" disabled={!report} onClick={exportar} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">Exportar CSV</button>
    </section>
    <p className="text-xs text-slate-500">Fechas en horario de Ciudad de México. Las devoluciones se contabilizan el día en que se registran.</p>
    {error?<p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error}</p>:!report||!s||!gross?<p role="status" className="p-5 text-slate-500">Cargando reportes…</p>:<>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Ventas netas" value={money(s.net)} detail={"Devoluciones: "+money(s.refunds)}/>
        <Metric label="Utilidad operativa estimada" value={availableMoney(income?.operating)} detail="Margen bruto ajustado menos gastos, comisiones y mermas, más diferencias de caja."/>
        <Metric label="Ticket promedio" value={money(s.average_ticket)} detail={number(s.tickets)+" ventas; antes de devoluciones posteriores"}/>
        <Metric label="Valor de inventario actual" value={money(s.inventory_value)} detail="Existencias actuales a costo vigente, independiente del periodo."/>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Metric label="Ventas antes de devoluciones" value={money(s.gross_sales)} detail={"Descuentos aplicados: "+money(s.discounts)}/>
        <Metric label="Costo neto de ventas" value={money(s.cost)} detail="Costos históricos menos productos devueltos."/>
        <Metric label={gross.commercial.label} value={availableMoney(gross.commercial.value)} detail="Ventas netas POS menos costo neto, antes del ajuste por impuestos indirectos registrados."/>
        <Metric label={gross.adjusted.label} value={availableMoney(gross.adjusted.value)} detail="Ingresos netos ajustados por impuestos indirectos registrados menos costo neto."/>
        <Metric label="Rotación de inventario estimada" value={s.rotation===null?"No disponible":number(s.rotation)+"×"} detail="Costo neto / inventario promedio estimado a costo vigente."/>
      </div>
      <Section title="Estado de resultados estimado">
      {income?<><div className="grid gap-4 lg:grid-cols-2"><div>{statementRows(income).map(r=><FinancialRow key={r.label} label={r.label} value={r.value} total={r.total}/>)}</div><div className="space-y-3"><Metric label="Utilidad neta estimada" value={money(income.net)} detail="Después de gastos financieros e impuesto sobre la renta registrados."/><Table head={["Categoría registrada","Importe"]} rows={Object.entries(income.categories).map(([k,v])=>[resultCategories[k as ResultCategory]??k,money(Number(v))])}/><p className="text-sm text-amber-800" role="status">{income.unclassified_cash} movimientos de caja sin clasificar ({money(income.unclassified_cash_amount)}); {money(income.pending_manual_payments)} en pagos manuales pendientes o en revisión.</p></div></div><p className="mt-3 text-xs text-slate-500">Resultado gerencial provisional: depende de los conceptos registrados, no es un estado fiscal ni una contabilidad completa. Las comisiones manuales se reconocen en la fecha de liquidación. Los costos y mermas conservan la metodología del POS; impuestos, gastos y comisiones externas requieren captura. No se deducen compras de inventario ni devoluciones dos veces.</p></>:<p>Estado de resultados no disponible.</p>}
      </Section>
      {selected?<ResultEntriesPanel key={JSON.stringify([negocio?.id,perfil?.id,selected,from,to])} branchId={selected} actor={perfil?.id} from={from} to={to} onChanged={()=>setRevision(v=>v+1)}/>:<p className="text-sm text-slate-600">Selecciona una sucursal para capturar o clasificar conceptos financieros.</p>}
      <section aria-label="Desglose financiero" className={panel}>
        <h2 className="text-lg font-bold text-slate-900">Desglose financiero</h2>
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
        {typeof s.sales_reconciliation_difference==="number"&&s.sales_reconciliation_difference!==0&&<p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Las cabeceras históricas presentan una diferencia de {money(s.sales_reconciliation_difference)} entre subtotales, descuentos y totales registrados. Las ventas netas se calculan con el total registrado.</p>}
        <p className="mt-4 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-500">Las devoluciones se reconocen en la fecha del reembolso. El ticket promedio es antes de devoluciones; la utilidad bruta comercial no descuenta gastos operativos, impuestos ni comisiones. La utilidad bruta ajustada descuenta únicamente los impuestos indirectos registrados. El saldo de caja se calcula por separado.</p>
      </section>
      {Math.abs(s.line_difference)>0.01&&<p role="status" className="rounded-xl border border-amber-300 p-3 text-sm text-amber-800">Hay una diferencia de {money(s.line_difference)} entre los totales de ventas y las partidas históricas. La rentabilidad por producto puede no conciliar con el resumen.</p>}
      <Section title="Comportamiento de ventas · ventas netas por día"><div className="max-h-[28rem] overflow-y-auto"><Bars rows={report.daily.map(d=>({label:d.day.slice(5),value:d.net}))}/></div></Section>
      <Section title="Productos más vendidos por ingresos netos (hasta 100)"><Table head={["Producto","Unidad","Cantidad neta","Ventas netas"]} rows={report.products.map(p=>[p.name,p.unit,number(p.quantity),money(p.net)])}/></Section>
      <Section title="Productos más vendidos por cantidad neta (hasta 100 por unidad)"><Table head={["Producto","Unidad","Cantidad neta","Ventas netas"]} rows={report.quantity_products.map(p=>[p.name,({piece:"Pieza",kg:"kg",g:"g",liter:"Litro",meter:"Metro"} as Record<string,string>)[p.unit]??p.unit,number(p.quantity),money(p.net)])}/><p className="mt-3 text-xs text-slate-500">Ranking separado por unidad; no se comparan piezas con kilogramos.</p></Section>
      <Section title="Rentabilidad comercial por producto (hasta 100)"><Table head={["Producto","Ventas netas","Costo neto","Utilidad comercial","Margen comercial"]} rows={report.profit_products.map(p=>[p.name,money(p.net),money(p.cost),money(p.profit),p.net>0?number(p.profit/p.net*100)+"%":"—"])}/><p className="mt-3 text-xs text-slate-500">Rentabilidad comercial por partida, sin repartir los impuestos indirectos registrados a nivel del estado de resultados.</p></Section>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Ventas por empleado"><Table head={["Empleado","Tickets","Devoluciones","Ventas netas"]} rows={groupRows(report.employees)}/><p className="mt-3 text-xs text-slate-500">Devoluciones atribuidas al vendedor original.</p></Section>
        <Section title="Comparación de sucursales"><Table head={["Sucursal","Tickets","Devoluciones","Ventas netas"]} rows={groupRows(report.branches)}/></Section>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Ventas por día"><Table head={["Fecha","Tickets","Ventas netas"]} rows={report.daily.map(d=>[d.day,number(d.tickets),money(d.net)])}/></Section>
        <Section title="Ventas por hora"><Bars rows={report.hourly.map(h=>({label:String(h.hour).padStart(2,"0")+":00",value:h.sales}))}/><p className="mt-3 text-xs text-slate-500">Importes cobrados antes de devoluciones, agrupados por hora de venta.</p></Section>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Devoluciones y pérdidas"><Table head={["Concepto","Importe"]} rows={[[number(s.return_count)+" devoluciones",money(s.refunds)],[number(s.loss_movements)+" ajustes negativos (merma estimada)",money(s.losses)],["Faltantes de arqueo",money(s.cash_shortages)],["Sobrantes de arqueo",money(s.cash_overages)]]}/></Section>
        <Section title="Rotación de inventario"><Table head={["Concepto","Valor"]} rows={[["Inventario actual",money(s.inventory_value)],["Inventario promedio estimado",money(s.average_inventory_value)],["Costo neto de ventas",money(s.cost)],["Rotación del periodo",s.rotation===null?"No disponible":number(s.rotation)+"×"]]}/><p className="mt-3 text-xs text-slate-500">Promedio de existencias inicial y final reconstruidas desde movimientos, valoradas al costo vigente. No equivale a un historial contable valorizado.</p></Section>
      </div>
      <Section title="Conciliación bancaria manual"><Table head={["Método","Registrado","Pendiente","En revisión","Conciliado","Abonado","Comisiones"]} rows={(report.manual_payments??[]).map(r=>[r.method==="card"?"Tarjeta":"Transferencia",money(r.registered),money(r.pending),money(r.review),money(r.reconciled),money(r.deposited),money(r.fees)])}/><p className="mt-3 text-xs text-slate-500">Registrado y estados actuales se agrupan por fecha de venta; abonos y comisiones por fecha de liquidación. Importes brutos de cobros manuales, antes de devoluciones; no son el saldo del banco. No incluye Point ni enlaces de pago.</p><a href="/historial" className="mt-2 inline-block font-semibold text-green-700">Ir a Historial → Pagos bancarios</a></Section>
      <Section title="Flujo de efectivo y pagos registrados"><Table head={["Concepto","Importe"]} rows={[["Ventas en efectivo",money(report.cash.sales_cash)],["Entradas de caja",money(report.cash.entries)],["Salidas de caja (incluyen devoluciones)",money(report.cash.exits)],["Flujo neto de caja",money(report.cash.net_cash)],["Tarjeta neta registrada",money(report.cash.card_net)],["Transferencia neta registrada",money(report.cash.transfer_net)],["Enlaces de pago netos",money(report.cash.payment_link_net??0)]]}/><p className="mt-3 text-xs text-slate-500">El flujo de caja excluye fondos de apertura y retiros de cierre. Tarjetas y transferencias son registros del POS, no depósitos bancarios conciliados.</p></Section>
    </>}
  </div></main>;
}
