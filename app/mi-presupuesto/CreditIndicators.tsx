import { creditIndicators, money, type Card } from "./budget";

export default function CreditIndicators({ cards, today }: { cards: Card[]; today: string }) {
  const totals = creditIndicators(cards, today);
  const month = new Date(today + "T12:00:00").toLocaleDateString("es-MX", { month: "long", year: "numeric" });
  const missing = totals.missingPayments;
  const items = [
    { key: "metric-available", label: "Crédito disponible", value: money(totals.available), detail: "Tarjetas de crédito activas", icon: "M3 5h18v14H3zM3 10h18m-14 5h4" },
    { key: "credit-debt", label: "Deuda total", value: money(totals.debt), detail: totals.missingLimits ? "Estimado: faltan límites registrados" : "Incluye tarjetas archivadas", icon: "M3 6h18v12H3zM12 9v6m-3-3h6" },
    { key: "credit-ratio", label: "Utilización de crédito", value: totals.utilization === null ? "—" : totals.utilization.toLocaleString("es-MX", { maximumFractionDigits: 1 }) + "%", detail: totals.missingLimits ? "Estimado: faltan límites registrados" : "Del límite total registrado", icon: "M3 19v-5m6 5V9m6 10V5m6 14V2" },
    { key: "credit-due", label: "Pagos pendientes del mes", value: missing > 0 && missing === totals.count ? "—" : money(totals.pending), detail: month + (totals.automatic ? " · Estimación según cargos y abonos" : "") + (totals.projected ? " · Cortes aún abiertos" : "") + (totals.manual ? " · Incluye importes registrados por ti" : "") + (missing ? " · " + missing + (missing === 1 ? " tarjeta sin día de pago o datos" : " tarjetas sin día de pago o datos") : "") + (totals.openingUnknown ? " · Saldo inicial sin fecha no incluido" : "") + (totals.overdue > 0 ? " · Vencido estimado (incluye el mes actual) " + money(totals.overdue) : ""), icon: "M3 5h18v16H3zM7 2v6m10-6v6M3 10h18m-13 5 3 3 5-5" },
  ];
  return <dl className="budget-metrics credit-metrics" aria-label="Resumen de tarjetas de crédito">
    {items.map(item => <div className={"metric " + item.key} key={item.key}>
      <dt><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={item.icon} /></svg>{item.label}</dt>
      <dd>{item.value}</dd>
      <dd className="contents"><small>{item.detail}</small></dd>
      {item.key === "credit-ratio" && totals.utilization !== null && <div className="ratio-track" aria-hidden="true"><span style={{width: Math.max(0, Math.min(100, totals.utilization)) + "%"}} /></div>}
    </div>)}
  </dl>;
}
