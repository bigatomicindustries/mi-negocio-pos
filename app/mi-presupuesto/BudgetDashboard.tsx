import { compareCashFlow, money, summarize, type Entry, type Period } from "./budget";

const categoryColors: Record<string, string> = {
  Alimentos: "#6561d9", Transporte: "#10998e", Entretenimiento: "#eea124",
  "Cuidado personal": "#d74792", Salud: "#4a86ca", Hogar: "#a17a42",
  Suscripciones: "#a65fd1", Ropa: "#4f9050", Otros: "#8291a6",
};

const metrics = [
  { key: "income", label: "Ingresos", icon: "M18 6 6 18m0-9v9h9" },
  { key: "expense", label: "Gastos", icon: "M6 18 18 6m-9 0h9v9" },
  { key: "savings", label: "Ahorro apartado", icon: "M5 9h14v11H5zM4 6h16v3H4zm5 7h6" },
  { key: "available", label: "Disponible del periodo", icon: "M3 7h17v13H3zM3 7V5l13-3v5m4 5h-5v4h5" },
] as const;

function SpendingChart({ ranking, expense }: Pick<ReturnType<typeof summarize>, "ranking" | "expense">) {
  let position = 0;
  const slices = [];
  for (const item of ranking) {
    const start = position;
    position += item.percent;
    const color = categoryColors[item.name] ?? categoryColors.Otros;
    slices.push({ ...item, color, stop: `${color} ${start}% ${position}%` });
  }

  return <section className="panel chart-card">
    <h3>¿En qué estoy gastando?</h3>
    <div className="spending-chart">
      <div className="spending-ring" style={slices.length ? {
        background: `conic-gradient(${slices.map(slice => slice.stop).join(", ")})`,
      } : undefined}>
        <div className="ring-center"><span>Total gastado</span><strong>{money(expense)}</strong></div>
      </div>
      {slices.length ? <ul className="spending-legend">{slices.map(slice =>
        <li key={slice.name}>
          <i aria-hidden="true" style={{ backgroundColor: slice.color }} />
          <div><span>{slice.name}</span><small>{money(slice.amount)}</small></div>
          <b>{slice.percent < 0.1 ? "<0.1" : Number(slice.percent.toFixed(1))}%</b>
        </li>)}</ul> : <p className="chart-empty">Aún no hay gastos en este periodo.</p>}
    </div>
  </section>;
}

const axisAmount = new Intl.NumberFormat("es-MX", {
  style: "currency", currency: "MXN", notation: "compact", maximumSignificantDigits: 3,
});

function ComparisonChart({ entries, period, day }: DashboardProps) {
  const groups = compareCashFlow(entries, day, period);
  const peak = Math.max(...groups.map(group => Math.max(group.income, group.expense)));
  const scale = 10 ** Math.floor(Math.log10(peak || 1));
  const ceiling = Math.ceil(peak / scale) * scale;

  return <section className="panel chart-card cash-flow">
    <h3>Ingresos vs. gastos</h3>
    <div className="flow-legend"><span><i className="income-bar" />Ingresos</span><span><i className="expense-bar" />Gastos</span></div>
    {peak > 0 ? <>
      <div className="flow-plot" aria-hidden="true">
        <div className="flow-axis">{[ceiling, ceiling / 2, 0].map(value =>
          <span key={value}>{axisAmount.format(value)}</span>)}</div>
        <div className="flow-columns">{groups.map(group => <div className="flow-pair" key={group.label}>
          <i className="income-bar" style={{ height: `${group.income / ceiling * 100}%` }}
            title={`Ingresos · ${money(group.income)}`} />
          <i className="expense-bar" style={{ height: `${group.expense / ceiling * 100}%` }}
            title={`Gastos · ${money(group.expense)}`} />
          <span>{group.label}</span>
        </div>)}</div>
      </div>
      <details className="flow-values"><summary>Ver importes</summary>
        <table><caption className="sr-only">Comparación de ingresos y gastos en pesos mexicanos</caption>
          <thead><tr><th scope="col">Periodo</th><th scope="col">Ingresos</th><th scope="col">Gastos</th></tr></thead>
          <tbody>{groups.map(group => <tr key={group.label}><th scope="row">{group.label}</th>
            <td>{money(group.income)}</td><td>{money(group.expense)}</td></tr>)}</tbody>
        </table>
      </details>
    </> : <div className="flow-empty"><p className="chart-empty">Aún no hay ingresos ni gastos en este periodo.</p></div>}
  </section>;
}

type DashboardProps = { entries: Entry[]; period: Period; day: string };

export default function BudgetDashboard({ entries, period, day }: DashboardProps) {
  const totals = summarize(entries);
  return <>
    <dl className="budget-metrics">{metrics.map(metric => <div className={`metric metric-${metric.key}`} key={metric.key}>
      <dt><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={metric.icon} /></svg>
        {metric.label}</dt>
      <dd>{money(totals[metric.key])}</dd>
    </div>)}</dl>
    <div className="budget-charts">
      <SpendingChart ranking={totals.ranking} expense={totals.expense} />
      <ComparisonChart entries={entries} day={day} period={period} />
    </div>
  </>;
}
