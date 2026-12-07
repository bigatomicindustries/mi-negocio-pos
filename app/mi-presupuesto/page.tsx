"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import CardsPanel from "./CardsPanel";
import CreditIndicators from "./CreditIndicators";
import PeriodControls from "./PeriodControls";
import MovementDetail from "./MovementDetail";
import MovementForm from "./MovementForm";
import BudgetDashboard from "./BudgetDashboard";
import { dailySpendingBounds, isCreditPayment, kinds, localDate, money, periodBounds, type Kind, type Period, type Summary } from "./budget";
import { goalIcons, goalColors, goalIconKeys, goalColorKeys, suggestGoalAppearance, goalColorStyle, resolveGoalAppearance, GoalIcon, GoalIdentity, type GoalIconKey, type GoalColorKey } from "./goal-appearance";
import "./budget.css";

const views = ["Inicio", "Metas", "Tarjetas", "Historial"] as const;

function isGoalBackdrop(event: { currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number }) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

function PersonalBudget({ owner }: { owner: string }) {
  const [view, setView] = useState<typeof views[number]>("Inicio");
  const budgetRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const navbar = document.querySelector("header");
    if (!navbar || !budgetRef.current) return;
    const budget = budgetRef.current;
    const updateOffset = () => budget.style.setProperty("--navbar-height", navbar.getBoundingClientRect().height + "px");
    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(navbar);
    return () => observer.disconnect();
  }, []);

  const [day, setDay] = useState(() => localDate(new Date()).slice(0, 10));
  const [period, setPeriod] = useState<Period>("Mes");
  const [filter, setFilter] = useState<Kind | "Todos" | "Abono">("Todos");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data: Summary | null } | null>(null);
  const [monthlyResult, setMonthlyResult] = useState<{ key: string; entries: Summary["entries"] | null } | null>(null);
  const [dailyResult, setDailyResult] = useState<{ key: string; entries: Summary["entries"] | null } | null>(null);
  const [today, setToday] = useState(() => localDate(new Date()).slice(0, 10));
  const goalDialog = useRef<HTMLDialogElement>(null);
  const goalPending = useRef(false);
  const goalBackdropPressed = useRef(false);
  const [goalError, setGoalError] = useState("");
  const [goalName, setGoalName] = useState("");
  const [manualIcon, setManualIcon] = useState<GoalIconKey | null>(null);
  const [manualColor, setManualColor] = useState<GoalColorKey | null>(null);
  const suggestion = suggestGoalAppearance(goalName);
  const selectedIcon = manualIcon ?? suggestion.icon;
  const selectedColor = manualColor ?? suggestion.color;
  const [goalBusy, setGoalBusy] = useState(false);
  const [goalNotice, setGoalNotice] = useState("");
  const key = [day, period, revision].join("/");
  const refresh = () => setRevision(n => n + 1);

  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const bounds = periodBounds(day, period);
        const { data, error } = await supabase.rpc("personal_budget_details", {
          ...bounds, start_day: localDate(new Date(bounds.period_start)).slice(0, 10),
          end_day: localDate(new Date(bounds.period_end)).slice(0, 10),
        });
        if (active) setResult({ key, data: error ? null : data });
      } catch {
        if (active) setResult({ key, data: null });
      }
    }
    void read();
    return () => { active = false; };
  }, [key, day, period]);

  // Day and week results contain only part of the reference month.
  // Reuse the existing authorized RPC to fetch the complete month separately.
  const monthDay = day.slice(0, 7) + "-01";
  const monthKey = monthDay + "/" + revision;
  const needsMonth = period === "Día" || period === "Semana";
  useEffect(() => {
    if (!needsMonth) return;
    let active = true;
    async function readMonth() {
      try {
        const bounds = periodBounds(monthDay, "Mes");
        const { data, error } = await supabase.rpc("personal_budget_details", {
          ...bounds, start_day: monthDay,
          end_day: localDate(new Date(bounds.period_end)).slice(0, 10),
        });
        if (active) setMonthlyResult({ key: monthKey, entries: error ? null : data?.entries ?? null });
      } catch {
        if (active) setMonthlyResult({ key: monthKey, entries: null });
      }
    }
    void readMonth();
    return () => { active = false; };
  }, [needsMonth, monthDay, monthKey]);

  // The seven-day chart always ends today, even across month/year boundaries.
  useEffect(() => {
    const update = () => setToday(localDate(new Date()).slice(0, 10));
    const timer = window.setInterval(update, 30000);
    window.addEventListener("focus", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, []);
  const dailyKey = today + "/" + revision;
  useEffect(() => {
    if (view !== "Inicio") return;
    let active = true;
    async function readDaily() {
      try {
        const { data, error } = await supabase.rpc("personal_budget_details", dailySpendingBounds(today));
        if (active) setDailyResult({ key: dailyKey, entries: error || !Array.isArray(data?.entries) ? null : data.entries });
      } catch {
        if (active) setDailyResult({ key: dailyKey, entries: null });
      }
    }
    void readDaily();
    return () => { active = false; };
  }, [today, dailyKey, view]);

  function openGoal() {
    if (goalBusy || goalPending.current) return;
    goalBackdropPressed.current = false;
    setGoalError("");
    setGoalNotice("");
    setGoalName("");
    setManualIcon(null);
    setManualColor(null);
    goalDialog.current?.querySelector("form")?.reset();
    goalDialog.current?.showModal();
  }

  function closeGoalFromBackdrop() {
    const dialog = goalDialog.current;
    if (!dialog?.open || goalBusy || goalPending.current) return;
    const name = dialog.querySelector<HTMLInputElement>('input[name="name"]');
    const amount = dialog.querySelector<HTMLInputElement>('input[name="target"]');
    const initial = suggestGoalAppearance("");
    const dirty = Boolean(goalName || name?.value || amount?.value || amount?.validity.badInput
      || selectedIcon !== initial.icon || selectedColor !== initial.color);
    if (!dirty) dialog.close();
  }

  async function createGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (goalBusy || goalPending.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    goalPending.current = true;
    setGoalError("");
    setGoalBusy(true);
    setGoalNotice("");
    try {
      const { error } = await supabase.from("personal_goals").insert({
        owner_id: owner, name: String(fields.get("name")).trim(), target: fields.get("target"),
        icon_key: selectedIcon, color_key: selectedColor,
      });
      if (error) throw error;
      form.reset();
      goalDialog.current?.close();
      setGoalNotice("Meta creada. Puedes seleccionarla al registrar un ahorro.");
      refresh();
    } catch {
      setGoalError("No se pudo confirmar la creación de la meta. Revisa tus datos e inténtalo de nuevo.");
    } finally { goalPending.current = false; setGoalBusy(false); }
  }

  async function completeGoal(id: string) {
    setGoalBusy(true);
    setGoalNotice("");
    try {
      const { error } = await supabase.from("personal_goals").update({ completed_at: new Date().toISOString() })
        .eq("id", id).eq("owner_id", owner).select("id").single();
      if (error) throw error;
      setGoalNotice("Meta guardada en el historial.");
      refresh();
    } catch {
      setGoalNotice("No se pudo confirmar el cierre de la meta.");
    } finally { setGoalBusy(false); }
  }

  const data = result?.key === key ? result.data : null;
  const history = data?.entries.filter(entry => filter === "Todos" || (isCreditPayment(entry) ? filter === "Abono" : entry.kind === filter));
  const periodControls = <PeriodControls period={period} day={day} onPeriod={setPeriod} onDay={setDay} />;
  const loadStatus = result?.key === key
    ? <p role="alert">No se pudo cargar tu presupuesto. <button onClick={refresh}>Reintentar</button></p>
    : <p role="status">Cargando presupuesto…</p>;
  return <main ref={budgetRef} className="budget">
    <div className="budget-heading">
      <div><h1>Mi Presupuesto</h1><p className="subtitle">Planifica tus ingresos, controla tus gastos y administra tu presupuesto.</p></div>
      <nav className="ml-auto flex flex-wrap items-center gap-2 self-center lg:justify-end" aria-label="Secciones de Mi Presupuesto">
        {views.map(item => <button type="button" key={item} aria-pressed={item === view}
          className={"whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors " + (item === view ? "bg-slate-900 text-white" : "bg-white text-slate-600 hover:bg-emerald-50 hover:text-emerald-800")}
          onClick={() => {
            setView(item);
            window.scrollTo({ top: 0, behavior: "instant" });
          }}>{item}</button>)}
      </nav>
    </div>
    <section className="budget-home" hidden={view !== "Inicio"} aria-labelledby="budget-summary-title">
      <div className="dashboard-heading">
        <h2 id="budget-summary-title">Resumen del periodo</h2>
        <MovementForm cards={result?.data?.cards.filter(card => !card.archived_at) ?? []}
          goals={result?.data?.goals.filter(goal => !goal.completed_at) ?? []} owner={owner} onSave={refresh} />
      </div>
      {periodControls}
      {data ? <BudgetDashboard entries={data.entries} cards={data.cards} period={period} day={day}
        monthlyEntries={needsMonth ? monthlyResult?.key === monthKey ? monthlyResult.entries : null : data.entries}
        monthlyLoading={needsMonth && monthlyResult?.key !== monthKey} onRetryMonth={refresh}
        dailyEntries={dailyResult?.key === dailyKey ? dailyResult.entries : null}
        dailyLoading={dailyResult?.key !== dailyKey} today={today} /> : loadStatus}
    </section>
    <section className="panel" hidden={view !== "Metas"}><div className="goal-heading">
        <h2>Mis metas de ahorro</h2>
        <button type="button" className="primary" aria-haspopup="dialog" aria-controls="create-personal-goal"
          disabled={goalBusy} onClick={openGoal}>Crear meta</button>
      </div>
          <dialog id="create-personal-goal" ref={goalDialog} className="card-editor movement-dialog goal-dialog" aria-labelledby="create-goal-title"
            onCancel={event => { if (goalPending.current) event.preventDefault(); }}
            onPointerDown={event => { goalBackdropPressed.current = event.isPrimary && event.button === 0 && isGoalBackdrop(event); }}
            onPointerCancel={() => { goalBackdropPressed.current = false; }}
            onClick={event => {
              const startedOutside = goalBackdropPressed.current;
              goalBackdropPressed.current = false;
              if (startedOutside && isGoalBackdrop(event)) closeGoalFromBackdrop();
            }}>
            <div className="goal-dialog-scroll">
            <div className="row"><h2 id="create-goal-title">Crear meta de ahorro</h2>
              <button type="button" className="close-movement" disabled={goalBusy} aria-label="Cerrar" onClick={() => goalDialog.current?.close()}>×</button>
            </div>
            <form onSubmit={createGoal}><fieldset disabled={goalBusy}>
              <label>Nombre de la meta<input name="name" required maxLength={80} pattern=".*\S.*" placeholder="Vacaciones" value={goalName} onChange={event => setGoalName(event.target.value)} /></label>
              <label>Importe objetivo (MXN)<input type="number" name="target" required step="0.01" min="0.01" max="999999999999.99" inputMode="decimal" /></label>
              <div className="goal-picker-heading"><b>Seleccionar icono</b></div>
              <div className="goal-icon-grid" role="group" aria-label="Icono de la meta" style={goalColorStyle(selectedColor)}>
                {goalIconKeys.map(icon => <button key={icon} type="button" aria-label={goalIcons[icon].label} title={goalIcons[icon].label} aria-pressed={selectedIcon === icon} onClick={() => setManualIcon(icon)}><GoalIcon icon={icon} /><span>{goalIcons[icon].label}</span></button>)}
              </div>
              <div className="goal-picker-heading"><b>Seleccionar color</b></div>
              <div className="goal-color-grid" role="group" aria-label="Color de la meta">
                {goalColorKeys.map(color => <button key={color} type="button" aria-label={goalColors[color].label} title={goalColors[color].label} aria-pressed={selectedColor === color} style={goalColorStyle(color)} onClick={() => setManualColor(color)}>{selectedColor === color && <span aria-hidden="true">✓</span>}</button>)}
              </div>
              {goalError && <p role="alert">{goalError}</p>}
              <div className="dialog-footer">
                <button type="button" onClick={() => goalDialog.current?.close()}>Cancelar</button>
                <button type="submit" className="primary">{goalBusy ? "Guardando…" : "Guardar meta"}</button>
              </div>
            </fieldset></form>
            </div>
          </dialog>
          {!data && loadStatus}
          {data && <><div className="row"><span>Ahorro general acumulado</span><strong>{money(data.general)}</strong></div>
          {data.goals.filter(goal => !goal.completed_at).map(goal => <div className="category goal-themed" key={goal.id} style={goalColorStyle(resolveGoalAppearance(goal).color)}><div className="row"><GoalIdentity goal={goal} /><span>{money(goal.saved)} de {money(goal.target)}</span></div>
            <div className="goal-progress">
              <progress aria-label={goal.name} value={Math.min(goal.saved, goal.target)} max={goal.target} />
              {goal.saved >= goal.target && <button type="button" className="goal-check" disabled={goalBusy}
                aria-label={`Marcar ${goal.name} como cumplida`} title="Marcar como cumplida"
                onClick={() => completeGoal(goal.id)}><span aria-hidden="true">✓</span></button>}
            </div>
            <small>{goal.saved >= goal.target ? "Meta alcanzada" : "Faltan " + money(goal.target - goal.saved)}</small></div>)}</>}
          <p role="status">{goalNotice}</p>
        </section>
    <section className="panel goal-history" hidden={view !== "Metas"}><h2>Historial de metas</h2>
      {data && !data.goals.some(goal => goal.completed_at) && <p>Aún no hay metas cumplidas.</p>}
      {data?.goals.filter(goal => goal.completed_at).sort((a,b) => b.completed_at!.localeCompare(a.completed_at!)).map(goal =>
        <div className="row entry" key={goal.id}><div><GoalIdentity goal={goal} />
          <small>Cumplida el {new Date(goal.completed_at!).toLocaleDateString("es-MX")}</small></div>
          <span>{money(goal.saved)} de {money(goal.target)}</span></div>)}
    </section>
    <div hidden={view !== "Tarjetas"}>
      {data && <CreditIndicators cards={data.cards} today={today} />}
      <section className="panel">
        {data ? <CardsPanel owner={owner} cards={data.cards.filter(card => !card.archived_at)} onSave={refresh} today={today} /> : loadStatus}
      </section>
    </div>
    <section className="panel" hidden={view !== "Historial"}><h2>Historial de movimientos</h2>
          <div className="history-filters">
            <div className="choices">{(["Todos", ...kinds, "Abono"] as const).map(item => <button key={item} aria-pressed={item === filter} onClick={() => setFilter(item)}>{item}</button>)}</div>
            {periodControls}
          </div>
          {!data && loadStatus}
          {history?.length === 0 && <p>Sin movimientos para este filtro.</p>}
          {history?.map(entry => <MovementDetail key={entry.id} entry={entry} owner={owner}
            category={entry.kind === "Ahorro" ? data?.goals.find(g => g.id === entry.goal_id)?.name ?? "Ahorro general" : entry.category}
            card={data?.cards.find(card => card.id === entry.card_id)?.name} onSave={refresh} />)}
    </section>
  </main>;
}

export default function BudgetPage() {
  const { user } = useAuth();
  return user ? <PersonalBudget key={user.id} owner={user.id} /> : null;
}
