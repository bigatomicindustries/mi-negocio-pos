import { useState } from "react";
import { compareCashFlow, dailySpending, money, position, type Summary, monthlyIndicators, summarize, type Card, type Entry, type Period } from "./budget";

const categoryColors: Record<string, string> = {
  Alimentos: "var(--chart-food)", Transporte: "var(--chart-transport)", Entretenimiento: "var(--chart-leisure)",
  "Cuidado personal": "var(--chart-care)", Salud: "var(--chart-health)", Hogar: "var(--chart-home)",
  Suscripciones: "var(--chart-subscriptions)", Ropa: "var(--chart-clothing)", Otros: "var(--chart-other)",
};

const metrics = [
  { key: "income", label: "Ingresos", icon: "M18 6 6 18m0-9v9h9" },
  { key: "expense", label: "Gastos", icon: "M6 18 18 6m-9 0h9v9" },
  { key: "savings", label: "Ahorro neto del periodo", icon: "M5 9h14v11H5zM4 6h16v3H4zm5 7h6" },
  { key: "available", label: "Disponible del periodo", icon: "M3 7h17v13H3zM3 7V5l13-3v5m4 5h-5v4h5" },
] as const;

function percentLabel(percent: number) {
  return (percent > 0 && percent < .1 ? "<0.1" : Number(percent.toFixed(1))) + "%";
}

function SpendingChart({ ranking, expense }: Pick<ReturnType<typeof summarize>, "ranking" | "expense">) {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const slices = ranking.filter(item => Number.isFinite(item.percent) && item.percent > 0).map((item, index, valid) => {
    const start = valid.slice(0, index).reduce((sum, slice) => sum + slice.percent, 0);
    const gap = ranking.length > 1 ? Math.min(.65, item.percent * .18) : 0;
    return { ...item, color: categoryColors[item.name] ?? categoryColors.Otros, start: start + gap / 2, length: Math.max(0, item.percent - gap) };
  });
  const selected = slices.find(slice => slice.name === selectedName);
  return <section className="panel chart-card spending-card" aria-labelledby="spending-title">
    <div className="chart-heading"><h3 id="spending-title">¿En qué estoy gastando?</h3></div>
    <div className="spending-chart">
      <div className="spending-ring">
        <svg className="spending-ring-svg" viewBox="0 0 100 100" aria-hidden="true">
          {!slices.length && <circle cx="50" cy="50" r="42" fill="none" stroke="var(--budget-well)" strokeWidth="12" />}
          {slices.map(slice => <circle key={slice.name} className="ring-slice" data-selected={selected?.name === slice.name}
            cx="50" cy="50" r="42" pathLength="100" fill="none" stroke={slice.color} strokeWidth="12"
            strokeDasharray={slice.length + " " + (100 - slice.length)} strokeDashoffset={-slice.start}
            transform="rotate(-90 50 50)" onPointerEnter={event => { if (event.pointerType === "mouse" || event.pointerType === "pen") setSelectedName(slice.name); }}
            onClick={() => setSelectedName(slice.name)} />)}
        </svg>
        <div className="ring-center" aria-label="Detalle de categoría">
          <span>{selected?.name ?? "Total gastado"}</span>
          <strong>{money(selected?.amount ?? expense)}</strong>
          <small>{selected ? percentLabel(selected.percent) + " del total" : slices.length + (slices.length === 1 ? " categoría" : " categorías")}</small>
        </div>
      </div>
      {slices.length ? <ul className="spending-legend">{slices.map(slice =>
        <li key={slice.name}>
          <button type="button" className="category-select" aria-pressed={selected?.name === slice.name}
            aria-label={slice.name + ": " + money(slice.amount) + ", " + percentLabel(slice.percent)}
            onPointerEnter={event => { if (event.pointerType === "mouse" || event.pointerType === "pen") setSelectedName(slice.name); }}
            onFocus={() => setSelectedName(slice.name)} onClick={() => setSelectedName(slice.name)}>
            <i aria-hidden="true" style={{ backgroundColor: slice.color }} />
            <span className="category-name">{slice.name}<small>{money(slice.amount)}</small></span>
            <b>{percentLabel(slice.percent)}</b>
            <span className="category-track" aria-hidden="true"><span style={{ width: Math.min(100, slice.percent) + "%", backgroundColor: slice.color }} /></span>
          </button>
        </li>)}</ul> : <p className="chart-empty">Aún no hay gastos en este periodo.</p>}
    </div>
    {slices.length > 0 && <div className="chart-controls"><span>Selecciona una categoría para ver su detalle.</span>
      <button type="button" className="chart-reset" onClick={() => setSelectedName(null)} disabled={!selected}>Ver total</button></div>}
  </section>;
}

const axisAmount = new Intl.NumberFormat("es-MX", {
  style: "currency", currency: "MXN", notation: "compact", maximumSignificantDigits: 3,
});

function ComparisonChart({ entries, period, day }: DashboardProps) {
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const groups = compareCashFlow(entries, day, period);
  const peak = Math.max(0, ...groups.map(group => Math.max(group.income, group.expense)));
  const rawStep = (peak || 100) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * magnitude >= rawStep) ?? 10) * magnitude;
  const ceiling = step * 4;
  const total = groups.reduce((sum, group) => ({income: sum.income + group.income, expense: sum.expense + group.expense}), {income:0,expense:0});
  const selected = groups.find(group => group.label === selectedLabel);
  const detail = selected ?? total;
  const balance = Math.round((detail.income - detail.expense) * 100) / 100;
  return <section className="panel chart-card cash-flow" aria-labelledby="cash-flow-title">
    <div className="chart-heading"><h3 id="cash-flow-title">Ingresos vs. gastos</h3></div>
    <dl className="flow-totals">
      <div><dt><i className="income-bar" aria-hidden="true" />Ingresos</dt><dd>{money(total.income)}</dd></div>
      <div><dt><i className="expense-bar" aria-hidden="true" />Gastos</dt><dd>{money(total.expense)}</dd></div>
    </dl>
    {peak > 0 ? <>
      <div className="flow-plot">
        <div className="flow-axis" aria-hidden="true">{[ceiling, step * 3, step * 2, step, 0].map(value =>
          <span key={value}>{axisAmount.format(value)}</span>)}</div>
        <div className="flow-columns">{groups.map(group => <button type="button" className="flow-pair" key={group.label}
          aria-label={group.label + ": ingresos " + money(group.income) + ", gastos " + money(group.expense)}
          aria-pressed={selected?.label === group.label}
          onPointerEnter={event => { if (event.pointerType === "mouse" || event.pointerType === "pen") setSelectedLabel(group.label); }}
          onFocus={() => setSelectedLabel(group.label)} onClick={() => setSelectedLabel(group.label)}>
          <i aria-hidden="true" className={"income-bar" + (group.income === 0 ? " flow-zero" : "")} style={{ height: group.income / ceiling * 100 + "%" }} />
          <i aria-hidden="true" className={"expense-bar" + (group.expense === 0 ? " flow-zero" : "")} style={{ height: group.expense / ceiling * 100 + "%" }} />
          <span aria-hidden="true">{group.label}</span>
        </button>)}</div>
      </div>
      <table className="sr-only"><caption>Comparación de ingresos y gastos en pesos mexicanos</caption>
        <thead><tr><th scope="col">Periodo</th><th scope="col">Ingresos</th><th scope="col">Gastos</th></tr></thead>
        <tbody>{groups.map(group => <tr key={group.label}><th scope="row">{group.label}</th>
          <td>{money(group.income)}</td><td>{money(group.expense)}</td></tr>)}</tbody>
      </table>
    </> : <div className="flow-empty"><p className="chart-empty">Aún no hay ingresos ni gastos en este periodo.</p></div>}
    <div className="flow-insight" aria-label="Detalle de ingresos y gastos">
      <div className="flow-insight-heading"><span>{selected ? "Periodo · " + selected.label : "Balance del periodo"}</span>
        <button type="button" className="chart-reset" onClick={() => setSelectedLabel(null)} disabled={!selected}>Ver total</button></div>
      <dl><div><dt>Ingresos</dt><dd>{money(detail.income)}</dd></div>
        <div><dt>Gastos</dt><dd>{money(detail.expense)}</dd></div>
        <div className="flow-balance" data-negative={balance < 0}><dt>Balance</dt><dd>{money(balance)}</dd></div></dl>
      <p>{balance < 0 ? "Los gastos superan a los ingresos." : balance > 0 ? "Los ingresos superan a los gastos." : "Ingresos y gastos equilibrados."}</p>
    </div>
    {peak > 0 && <p className="chart-hint">Selecciona un periodo para consultar sus importes.</p>}
  </section>;
}

type DashboardProps = { entries: Entry[]; period: Period; day: string };

function MonthlyIndicators({ entries, day, period, loading, onRetry, today }: {
  entries: Entry[] | null; today: string; day: string; period: Period; loading: boolean; onRetry: () => void;
}) {
  const info = entries === null ? null : monthlyIndicators(entries, day, period, today);
  const monthLabel = new Date(day.slice(0, 7) + "-01T12:00:00").toLocaleDateString("es-MX", { month: "long", year: "numeric" });
  const dateLabel = info?.elapsed ? new Date(info.cutoff + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" }) : "";
  const format = (value: number | null) => value === null ? "—" : money(value);
  const cards = info ? [
    { label: "Gasto promedio diario", icon: "M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01", value: format(info.average), detail: "Por día transcurrido", tone: "daily" },
    { label: "Ingresos consumidos", icon: "M3 17v4m4-8v8m4-5v5m4-9v9m4-14v14M3 12l5-5 4 4 8-8m-5 0h5v5", value: info.consumed === null ? "—" : info.consumed.toLocaleString("es-MX", { maximumFractionDigits: 1 }) + "%", detail: info.consumed === null ? "Sin ingresos en el periodo" : "De tus ingresos del mes", tone: info.consumed !== null && info.consumed >= 100 ? "danger" : info.consumed !== null && info.consumed >= 80 ? "warning" : "ratio" },
    { label: info.cutoff === today || !info.elapsed ? "Gasto de hoy" : "Gasto del día", icon: "M3 7h17v13H3zM3 7V5l13-3v5m4 5h-5v4h5", value: format(info.daily), detail: dateLabel ? "Movimientos del " + dateLabel : "Sin fecha transcurrida", tone: "today" },
    { label: "Gasto proyectado del mes", icon: "M3 17l6-6 4 4 8-8m-6 0h6v6", value: format(info.projected), detail: info.elapsed === info.monthDays ? "Gasto total del mes" : "Si mantienes el ritmo actual", tone: "projection" },
  ] : [];
  return <section className="monthly-indicators" aria-labelledby="monthly-indicators-title">
    <div className="monthly-heading">
      <h3 id="monthly-indicators-title">Indicadores del mes</h3>
      <p>{monthLabel}{info && (info.elapsed ? " · " + info.elapsed + " de " + info.monthDays + " días" : " · Mes aún no iniciado")}</p>
    </div>
    {info ? <dl className="budget-metrics monthly-metrics">{cards.map(card =>
      <div className={`metric indicator-${card.tone}`} key={card.tone}>
        <dt><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={card.icon} /></svg>{card.label}</dt>
        <dd>{card.value}<small>{card.detail}</small></dd>
        {card.label === "Ingresos consumidos" && info.consumed !== null && <div className="ratio-track" aria-hidden="true"><span style={{width: Math.min(100, Math.max(0, info.consumed)) + "%"}} /></div>}
      </div>)}</dl> : loading ? <p role="status">Cargando indicadores del mes…</p> : <p role="alert">No se pudieron cargar los indicadores. <button type="button" onClick={onRetry}>Reintentar</button></p>}
  </section>;
}

function DailySpendingChart({ entries, today, loading, onRetry }: {
  entries: Entry[] | null; today: string; loading: boolean; onRetry: () => void;
}) {
  const dateLabel = (date: string) => new Date(date + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" });
  const info = entries === null ? null : dailySpending(entries, today);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const selected = info?.days.find(day => day.date === selectedDate) ?? info?.days.find(day => day.date === today);
  const difference = selected && info ? Math.round((selected.amount - info.average) * 100) / 100 : 0;
  const differenceLabel = difference === 0 ? "Igual al promedio diario" : money(Math.abs(difference)) + (difference > 0 ? " por encima del promedio" : " por debajo del promedio");
  const fullDate = (date: string) => new Date(date + "T12:00:00").toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
  const peak = info?.peak ?? 0;
  const rawStep = (peak || 100) * 1.15 / 3;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * magnitude >= rawStep) ?? 10) * magnitude;
  const ceiling = step * 3;
  const peaks = info?.days.filter(d => d.isPeak) ?? [];
  return <section className="panel chart-card daily-spending" aria-labelledby="daily-spending-title">
    <div className="daily-heading">
      <h3 id="daily-spending-title">Mis gastos diarios</h3>
      <span>Últimos 7 días{info ? " · " + dateLabel(info.days[0].date) + " – " + dateLabel(today) : ""}</span>
    </div>
    {info ? <>
      <dl className="daily-stats">
        <div><dt>Promedio diario</dt><dd>{money(info.average)}</dd><dd className="contents"><small>Incluye días sin gastos</small></dd></div>
        <div><dt>Día con mayor gasto</dt><dd>{money(info.peak)}</dd><dd className="contents"><small>{peaks.length ? peaks.map(d => d.date === today ? "Hoy" : dateLabel(d.date)).join(" · ") : "Sin gastos registrados"}</small></dd></div>
      </dl>
      <div className="daily-scroll" tabIndex={0} role="region" aria-label="Gráfica de gastos de los últimos siete días">
        <div className="daily-plot">
          <div className="daily-axis" aria-hidden="true">{[ceiling, step * 2, step, 0].map(n => <span key={n}>{axisAmount.format(n)}</span>)}</div>
          <div className="daily-columns">
            {info.days.map(d => {
              const height = d.amount / ceiling * 100;
              const date = new Date(d.date + "T12:00:00");
              const delta = Math.round((d.amount - info.average) * 100) / 100;
              const comparison = delta === 0 ? "Igual al promedio diario" : money(Math.abs(delta)) + (delta > 0 ? " por encima del promedio" : " por debajo del promedio");
              return <button type="button" className="daily-column" key={d.date}
                aria-label={fullDate(d.date) + ": " + money(d.amount) + ". " + comparison + (d.isPeak ? ". Mayor gasto" : "") + (d.date === today ? ". Hoy" : "")}
                aria-pressed={selected?.date === d.date}
                onPointerEnter={event => { if (event.pointerType === "mouse" || event.pointerType === "pen") setSelectedDate(d.date); }}
                onFocus={() => setSelectedDate(d.date)} onClick={() => setSelectedDate(d.date)}>
                <i aria-hidden="true" className={`daily-bar${d.isPeak ? " daily-peak" : ""}${d.date === today ? " daily-current" : ""}${d.amount === 0 ? " daily-zero" : ""}`} style={{ height: height + "%" }} />
                <span aria-hidden="true" className="daily-amount" style={{ bottom: height + "%" }}>{axisAmount.format(d.amount)}</span>
                <span aria-hidden="true" className={`daily-date${d.date === today ? " daily-date-today" : ""}`}>{d.date === today ? "Hoy" : date.toLocaleDateString("es-MX", { weekday: "short" })}<small>{dateLabel(d.date)}</small></span>
              </button>;
            })}
            {info.average > 0 && <div aria-hidden="true" className="daily-average-line" style={{ bottom: info.average / ceiling * 100 + "%" }} />}
          </div>
        </div>
      </div>
      <div className="daily-legend"><span><i />Gasto diario</span><span><i className="daily-peak-key" />Mayor gasto</span><span><i className="daily-average-key" />Promedio diario</span></div>
      {selected && <div className="daily-insight" aria-label="Detalle del día seleccionado">
        <div><span className="daily-insight-label">{fullDate(selected.date)}{selected.date === today ? " · Hoy" : ""}{selected.isPeak ? " · Mayor gasto" : ""}</span><strong>{money(selected.amount)}</strong></div>
        <p>{differenceLabel}</p>
      </div>}
      <p className="daily-hint">Selecciona una barra para consultar su detalle.</p>
      <table className="sr-only">
        <caption className="sr-only">Gastos diarios en pesos mexicanos</caption>
        <thead><tr><th scope="col">Fecha</th><th scope="col">Gasto</th></tr></thead>
        <tbody>{info.days.map(d => <tr key={d.date}><th scope="row">{dateLabel(d.date)}{d.date === today ? " (hoy)" : ""}{d.isPeak ? " · Mayor gasto" : ""}</th><td>{money(d.amount)}</td></tr>)}</tbody>
      </table>
    </> : loading ? <p role="status">Cargando gastos diarios…</p> : <p role="alert">No se pudieron cargar los gastos diarios. <button type="button" onClick={onRetry}>Reintentar</button></p>}
  </section>;
}

export default function BudgetDashboard({ summary, entries, cards, period, day, monthlyEntries, monthlyLoading, onRetryMonth, dailyEntries, dailyLoading, today }: DashboardProps & {
  summary: Summary; cards: Card[];
  monthlyEntries: Entry[] | null; monthlyLoading: boolean; onRetryMonth: () => void;
  dailyEntries: Entry[] | null; dailyLoading: boolean; today: string;
}) {
  const totals = summarize(entries, cards);
  const balances = position(summary);
  const balance = (Math.round(totals.income * 100) - Math.round(totals.expense * 100)) / 100;
  const accounts = [
    ["Efectivo", summary.cash_available], ["Débito", balances.debit], ["Ahorro reservado", summary.reserved],
    ["Deuda pendiente", balances.debt], ["Saldo a favor", balances.surplus], ["Patrimonio neto", balances.net],
  ] as const;
  return <>
    <section className="budget-hero" aria-label="Disponibilidad del periodo">
      <div className="budget-hero-main"><span className="budget-hero-label">Disponible acumulado</span><strong>{money(balances.free)}</strong><small>Flujo del periodo {money(totals.available)} · Efectivo y débito libres.</small></div>
      <div className="budget-hero-side"><span>Balance de ingresos y gastos</span><strong data-negative={balance < 0}>{money(balance)}</strong><small>Ingresos menos gastos, incluidas compras a crédito.</small></div>
    </section>
    <dl className="ledger-balances" aria-label="Saldos actuales">
      {accounts.map(([name, amount]) => <div key={name}><dt>{name}</dt><dd>{money(amount)}</dd></div>)}
    </dl>
    {!!summary.unresolved && <p role="status">Hay {summary.unresolved} movimientos sin cuenta identificada. Los saldos son provisionales hasta conciliarlos.</p>}
    {cards.some(card => card.card_type === "Crédito" && card.credit_limit == null) && <p>Deuda y patrimonio estimados por falta de límite de crédito.</p>}
    <dl className="budget-metrics overview-metrics">{metrics.filter(metric => metric.key !== "available").map(metric => <div className={`metric metric-${metric.key}`} key={metric.key}>
      <dt><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={metric.icon} /></svg>
        {metric.label}</dt>
      <dd>{money(totals[metric.key])}
      </dd>
    </div>)}</dl>
    <MonthlyIndicators today={today} entries={monthlyEntries} day={day} period={period} loading={monthlyLoading} onRetry={onRetryMonth} />
    <div className="budget-charts">
      <SpendingChart key={period + day} ranking={totals.ranking} expense={totals.expense} />
      <ComparisonChart key={period + day} entries={entries} day={day} period={period} />
    </div>
    <DailySpendingChart entries={dailyEntries} today={today} loading={dailyLoading} onRetry={onRetryMonth} />
  </>;
}
