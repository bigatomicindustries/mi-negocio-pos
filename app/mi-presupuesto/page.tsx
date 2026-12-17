"use client";

import {useDisplayCache,SnapshotNotice} from "../components/DisplayCache";
import {Skeleton as LoadingSkeleton} from "../components/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import CardsPanel from "./CardsPanel";
import CreditIndicators from "./CreditIndicators";
import PeriodControls from "./PeriodControls";
import MovementDetail from "./MovementDetail";
import MovementForm from "./MovementForm";
import BudgetDashboard from "./BudgetDashboard";
import { budgetZone, entryDay, kinds, localDate, money, periodBounds, type Period, type Summary, type Entry } from "./budget";
import { goalIcons, goalColors, goalIconKeys, goalColorKeys, suggestGoalAppearance, goalColorStyle, resolveGoalAppearance, GoalIcon, GoalIdentity, type GoalIconKey, type GoalColorKey } from "./goal-appearance";
import { post } from "./post";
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
  const [filter, setFilter] = useState("Todos");
  const [historySearch, setHistorySearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data: Summary | null } | null>(null);
  const [historyPage, setHistoryPage] = useState(0);
  const [historyResult, setHistoryResult] = useState<{ key: string; entries: Entry[] | null } | null>(null);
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
  const key = [day, period, revision, today].join("/");
  const cache=useDisplayCache();
  const cacheKey="personal-budget:"+owner+":"+key;
  const refresh = () => { cache.clear();setHistoryPage(0); setRevision(n => n + 1); };

  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const { start_day, end_day } = periodBounds(day, period);
        const { data, error } = await supabase.rpc("personal_budget_overview", {
          start_day, end_day, reference_day: day,
        });
        if (active) {if(error||!data)cache.delete(cacheKey);else cache.set(cacheKey,data);setResult({ key, data: error ? null : data });}
      } catch {
        if (active) {cache.delete(cacheKey);setResult({ key, data: null });}
      }
    }
    void read();
    return () => { active = false; };
  }, [key, day, period, cache, cacheKey]);

  const historyKey = JSON.stringify([key, historySearch, filter, historyPage]);
  useEffect(() => {
    if (view !== "Historial") return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { start_day, end_day } = periodBounds(day, period);
        const { data, error } = await supabase.rpc("personal_budget_history", {
          start_day, end_day, filter_name: filter, search_text: historySearch.trim(), page_number: historyPage,
        });
        if (active) setHistoryResult({ key: historyKey, entries: !error && Array.isArray(data) ? data : null });
      } catch {
        if (active) setHistoryResult({ key: historyKey, entries: null });
      }
    }, historySearch ? 200 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [historyKey, view, day, period, historySearch, filter, historyPage]);

  // The seven-day chart always ends today, even across month/year boundaries.
  useEffect(() => {
    const update = () => setToday(localDate(new Date()).slice(0, 10));
    const timer = window.setInterval(update, 30000);
    window.addEventListener("focus", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, []);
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
      await post(owner, {
        action: "goal", name: String(fields.get("name")).trim(), target: fields.get("target"),
        icon_key: selectedIcon, color_key: selectedColor,
      });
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
      await post(owner, { action: "complete", id });
      setGoalNotice("Meta guardada en el historial.");
      refresh();
    } catch {
      setGoalNotice("No se pudo confirmar el cierre de la meta.");
    } finally { setGoalBusy(false); }
  }

  const data = result?.key === key ? result.data : null;
  const { start_day, end_day } = periodBounds(day, period);
  const cachedSummary=result?.key!==key?cache.get<Summary>(cacheKey):undefined;
  const dashboardData=data??cachedSummary;
  const entries = dashboardData?.entries.filter(e => e.date_only && e.date_only >= start_day && e.date_only < end_day) ?? [];
  const page = historyResult?.key === historyKey ? historyResult.entries : undefined;
  const history = page?.slice(0, 25);
  const historyGroups = new Map<string, NonNullable<typeof history>>();
  for (const entry of history ?? []) {
    const date = entryDay(entry);
    const group = historyGroups.get(date) ?? [];
    group.push(entry); historyGroups.set(date, group);
  }
  const periodControls = <PeriodControls period={period} day={day} onPeriod={v => {setPeriod(v); setHistoryPage(0);}} onDay={v => {setDay(v); setHistoryPage(0);}} />;
  const loadStatus = result?.key === key
    ? <p role="alert">No se pudo cargar tu presupuesto. <button onClick={refresh}>Reintentar</button></p>
    : <LoadingSkeleton label="Cargando presupuesto" count={3}/>;
  return <main ref={budgetRef} className="budget">
    <div className="budget-heading">
      <div><h1>Mi Presupuesto</h1><p className="subtitle">Controla tus ingresos, gastos y metas.</p></div>
      <nav className="budget-nav" aria-label="Secciones de Mi Presupuesto">
        {views.map(item => <button type="button" key={item} aria-pressed={item === view}
          onClick={() => {
            setView(item);
            window.scrollTo({ top: 0, behavior: "instant" });
          }}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={item === "Inicio" ? "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" : item === "Metas" ? "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4" : item === "Tarjetas" ? "M3 5h18v14H3zM3 10h18m-14 5h4" : "M4 7h16M4 12h16M4 17h10"} /></svg>{item}</button>)}
      </nav>
    </div>
    <section className="budget-home" hidden={view !== "Inicio"} aria-labelledby="budget-summary-title">
      <div className="dashboard-heading">
        <h2 id="budget-summary-title">Resumen del periodo</h2>
        <MovementForm cards={data?.cards ?? []}
          goals={data?.goals ?? []} owner={owner} onSave={refresh} />
      </div>
      {periodControls}
      {cachedSummary&&<SnapshotNotice/>}
      {dashboardData ? <BudgetDashboard entries={entries} cards={dashboardData.cards} period={period} day={day} summary={dashboardData}
        monthlyEntries={dashboardData.entries} monthlyLoading={false} onRetryMonth={refresh}
        dailyEntries={dashboardData.entries} dailyLoading={false} today={dashboardData.today} /> : loadStatus}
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
          {data && <><div className="budget-hero goal-hero"><div className="budget-hero-main"><span className="budget-hero-label">Ahorro general acumulado</span><strong>{money(data.general)}</strong><small>Sin asignar a una meta</small></div><div className="budget-hero-side"><span>Metas activas</span><strong>{data.goals.filter(goal => !goal.completed_at).length}</strong><small>{data.goals.filter(goal => goal.completed_at).length} completadas</small></div></div>
          {!data.goals.some(goal => !goal.completed_at) && <div className="budget-empty"><span aria-hidden="true">◎</span><h3>Haz realidad tu próxima meta</h3><p>Define un objetivo y registra tus aportaciones para ver cómo avanzas.</p><button type="button" className="primary" onClick={openGoal} disabled={goalBusy}>Crear mi primera meta</button></div>}
          <div className="goal-grid">{data.goals.filter(goal => !goal.completed_at).map(goal => <div className="category goal-themed" key={goal.id} style={goalColorStyle(resolveGoalAppearance(goal).color)}><div className="row"><GoalIdentity goal={goal} /><span>{money(goal.saved)} de {money(goal.target)}</span></div>
            <div className="goal-progress">
              <progress aria-label={goal.name} value={Math.min(goal.saved, goal.target)} max={goal.target} />
              {goal.saved >= goal.target && <button type="button" className="goal-check" disabled={goalBusy}
                aria-label={`Marcar ${goal.name} como cumplida`} title="Marcar como cumplida"
                onClick={() => completeGoal(goal.id)}><span aria-hidden="true">✓</span></button>}
            </div>
            <div className="row"><small>{goal.saved >= goal.target ? "Meta alcanzada" : "Faltan " + money(goal.target - goal.saved)}</small><b>{goal.target > 0 ? Math.min(100, Math.max(0, Math.round(goal.saved / goal.target * 100))) : 0}%</b></div></div>)}</div></>}
          <p role="status">{goalNotice}</p>
        </section>
    <section className="panel goal-history" hidden={view !== "Metas"}><h2>Historial de metas</h2>
      {data && !data.goals.some(goal => goal.completed_at) && <p>Aún no hay metas cumplidas.</p>}
      {data?.goals.filter(goal => goal.completed_at).sort((a,b) => b.completed_at!.localeCompare(a.completed_at!)).map(goal =>
        <div className="row entry" key={goal.id}><div><GoalIdentity goal={goal} />
          <small>Cumplida el {new Date(goal.completed_at!).toLocaleDateString("es-MX", {timeZone:budgetZone})}</small></div>
          <span>{money(goal.saved)} de {money(goal.target)}</span></div>)}
    </section>
    <div hidden={view !== "Tarjetas"}>
      {data && <CreditIndicators cards={data.cards} today={today} />}
      <section className="panel">
        {data ? <CardsPanel owner={owner} cards={data.cards} onSave={refresh} today={today} /> : loadStatus}
      </section>
    </div>
    <section className="panel budget-history" hidden={view !== "Historial"}><h2>Historial de movimientos</h2>
          <div className="history-filters">
            <div className="history-toolbar">
              <label className="history-search">Buscar movimientos<input type="search" placeholder="Concepto, categoría o tarjeta…" value={historySearch} maxLength={160} onChange={event => { setHistorySearch(event.target.value); setHistoryPage(0); }} /></label>
              {periodControls}
            </div>
            <div className="history-types" role="group" aria-label="Tipo o estado del movimiento">
              <span className="history-filter-label" aria-hidden="true">Tipo o estado</span>
              <div className="choices">{(["Todos", ...kinds, "Abono", "Transferencia", "Ajuste", "Programados", "Revertidos"] as const).map(item => <button type="button" key={item} aria-pressed={item === filter} onClick={() => {setFilter(item); setHistoryPage(0);}}>{item}</button>)}</div>
            </div>
          </div>
          {!data && loadStatus}
          {page === undefined && view === "Historial" && <LoadingSkeleton label="Cargando historial" count={3}/>}
          {page === null && <p role="alert">No se pudo cargar el historial. <button onClick={refresh}>Reintentar</button></p>}
          {history?.length === 0 && <div className="budget-empty"><span aria-hidden="true">↔</span><h3>Sin movimientos</h3><p>No hay resultados para este periodo y filtro.</p></div>}
          {[...historyGroups.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([date, entries]) => <section className="history-day" key={date}>
            <h3><span>{date === today ? "Hoy · " : ""}{new Date(date + "T12:00:00").toLocaleDateString("es-MX",{day:"numeric",month:"long",year:"numeric"})}</span><small>{entries.length} {entries.length === 1 ? "movimiento" : "movimientos"}</small></h3>
            {entries.map(entry => <MovementDetail key={entry.id} entry={entry} owner={owner}
              category={entry.kind === "Ahorro" ? data?.goals.find(g => g.id === entry.goal_id)?.name ?? "Ahorro general" : entry.category}
              card={data?.cards.find(card => card.id === entry.card_id)?.name}
              source={data?.cards.find(card => card.id === entry.source_id)?.name} onSave={refresh} />)}
          </section>)}
          {(historyPage > 0 || (page?.length ?? 0) > 25) && <nav className="row" aria-label="Páginas del historial">
            <button disabled={!page || historyPage === 0} onClick={() => setHistoryPage(n => n - 1)}>Anterior</button>
            <span>Página {historyPage + 1}</span>
            <button disabled={!page || page.length <= 25} onClick={() => setHistoryPage(n => n + 1)}>Siguiente</button>
          </nav>}
    </section>
  </main>;
}

export default function BudgetPage() {
  const { user } = useAuth();
  return user ? <PersonalBudget key={user.id} owner={user.id} /> : null;
}
