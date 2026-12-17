"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { entryDateLabel, operationLabel, money, paymentDateLabel, installmentProjection, nextCardStatement, type Card, type Entry } from "./budget";
import { CardFace, bankFor, colorFor } from "./bank-appearance";
import { MovementCategoryIcon } from "./movement-appearance";

const PAGE_SIZE = 25;
type ActivityResult = { key: string; entries: Entry[]; hasMore: boolean; error: boolean };

export default function CardActivity({ card, owner, today, onClose }: { card: Card; owner: string; today: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  const [page, setPage] = useState(0);
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const planButtons = useRef(new Map<string, HTMLButtonElement>());
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<ActivityResult | null>(null);
  const key = owner + "/" + card.id + "/" + page + "/" + retry;
  const current = result?.key === key ? result : null;
  const credit = card.card_type === "Crédito";
  const limit = card.credit_limit ?? card.opening_available;
  const used = (Math.round(limit * 100) - Math.round(card.available * 100)) / 100;
  const projection = installmentProjection(card,today);
  const statement = credit ? nextCardStatement(card,today) : null;
  const plans = projection.plans;
  function openPlan(id: string) {
    setSelectedPlan(id);
    const button = planButtons.current.get(id);
    button?.focus({preventScroll:true});
    button?.scrollIntoView({block:"nearest",behavior:"instant"});
  }

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) { el.showModal(); el.querySelector(".card-activity-scroll")?.scrollTo({top:0}); }
    return () => { if (el?.open) el.close(); };
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase.rpc("personal_budget_history", {
          start_day: "1000-01-01", end_day: "9999-01-01", account_id: card.id,
          filter_name: "Todos", search_text: "", page_number: page,
        });
        if (error) throw error;
        const rows = (data ?? []) as Entry[];
        if (active) setResult({ key, entries: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE, error: false });
      } catch {
        if (active) setResult({ key, entries: [], hasMore: false, error: true });
      }
    }
    void load();
    return () => { active = false; };
  }, [owner, card.id, page, key]);

  function isOutside(event: { currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number }) {
    if (event.currentTarget !== event.target) return false;
    const r = event.currentTarget.getBoundingClientRect();
    return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
  }

  return <dialog ref={dialog} className="card-editor card-activity-dialog" aria-labelledby="card-activity-title"
    onCancel={event => {event.preventDefault();onClose();}}
    onPointerDown={event => {outside.current = event.isPrimary && event.button === 0 && isOutside(event);}}
    onPointerCancel={() => {outside.current = false;}}
    onClick={event => {const startedOutside = outside.current; outside.current = false; if(startedOutside && isOutside(event)) onClose();}}>
    <div className="card-activity-shell">
      <header className="card-activity-header row">
        <div><h2 id="card-activity-title">{card.name}</h2><small>{bankFor(card.name, card.bank_id).name} · {card.card_type}</small></div>
        <button type="button" className="card-activity-close" onClick={onClose}>Cerrar</button>
      </header>
      <div className="card-activity-scroll">
        <div className="card-activity-summary">
          <CardFace name={card.name} bank={bankFor(card.name,card.bank_id).id} color={colorFor(card.color_id)} type={card.card_type} available={card.available} cutoff={card.cutoff_day} />
          <dl className="card-activity-facts">
            <div><dt>{credit ? (card.credit_limit == null ? "Crédito inicial registrado" : "Límite de crédito") : "Saldo inicial"}</dt><dd>{money(limit)}</dd></div>
            {credit && <div><dt>{used < 0 ? "Saldo a favor" : "Crédito utilizado"}</dt><dd>{money(Math.abs(used))}</dd></div>}
            <div><dt>{credit ? "Crédito disponible" : "Saldo disponible"}</dt><dd>{money(card.available)}</dd></div>
            {card.cutoff_day != null && <div><dt>Día de corte</dt><dd>{card.cutoff_day}</dd></div>}
            {credit && <div><dt>Próximo vencimiento</dt><dd>{statement ? paymentDateLabel(statement.due) : "Sin configurar"}</dd></div>}
            {statement && <div><dt>Próximo pago estimado</dt><dd>{statement.source==="missing" ? "Sin datos" : money(statement.cents/100)}</dd></div>}
          </dl>
        </div>
        {credit && plans.length > 0 && <section className="card-activity-history msi-purchases" aria-labelledby="msi-purchases-title">
          <div className="row"><h3 id="msi-purchases-title">Compras a MSI</h3><small>{plans.length} {plans.length===1?"compra":"compras"}</small></div>
          <p className="msi-hint">Selecciona una compra para consultar su calendario de mensualidades.</p>
          <div className="msi-purchase-list">{plans.map(plan=>{
            const expanded=selectedPlan===plan.id;
            const paid=plan.first_number-1+plan.parts.filter(p=>p.remaining===0).length;
            const next=plan.parts.find(p=>p.remaining>0);
            return <div className="msi-purchase" key={plan.id}>
              <button className="msi-purchase-toggle" type="button" ref={el=>{if(el)planButtons.current.set(plan.id,el);else planButtons.current.delete(plan.id);}} aria-expanded={expanded} aria-controls={`msi-schedule-${plan.id}`} onClick={()=>setSelectedPlan(expanded?null:plan.id)}>
                <span className="msi-purchase-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-14 5h4m3 0h3"/></svg></span>
                <span className="msi-purchase-title"><b>{plan.concept || "Compra MSI"}</b><small>{plan.months} MSI · {paid} de {plan.months} pagadas</small><small>{next ? "Próximo vencimiento: "+paymentDateLabel(next.due) : "Plan liquidado"}</small></span>
                <span className="msi-purchase-amount"><b>{money(plan.remaining/100)}</b><small>{plan.remaining>0?"Pendiente":"Liquidado"}</small></span>
                <svg className="msi-chevron" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m6 9 6 6 6-6"/></svg>
              </button>
              <div id={`msi-schedule-${plan.id}`} className="msi-schedule" hidden={!expanded}>
                <div className="msi-schedule-overview"><div><small>Importe original</small><b>{money(plan.total_cents/100)}</b></div><div><small>Próxima mensualidad</small><b>{next?money(next.remaining/100):money(0)}</b></div><div><small>Saldo pendiente</small><b>{money(plan.remaining/100)}</b></div></div>
                <div className="msi-progress"><div className="row"><small>Avance del plan</small><small>{paid} de {plan.months} mensualidades</small></div><progress value={paid} max={plan.months} aria-label="Mensualidades pagadas"/></div>
                <h4>Calendario de mensualidades MSI</h4>
                {plan.first_number>1 && <p className="msi-hint">{plan.first_number-1} {plan.first_number===2?"mensualidad anterior registrada como pagada":"mensualidades anteriores registradas como pagadas"} al importar el plan.</p>}
                <div className="msi-schedule-list">{plan.parts.map(part=>{
                  const status=part.remaining===0?"Pagada":part.due<today?"Vencida":part.remaining<part.cents?"Pago parcial":part.number===next?.number?"Próxima":"Pendiente";
                  return <div className="msi-schedule-row" key={part.number}><span className="msi-part-number">{part.number}/{plan.months}</span><div className="msi-part-date"><b>{paymentDateLabel(part.due)}</b><small>{part.remaining<part.cents?"Original: "+money(part.cents/100):"Fecha límite de pago"}</small></div><div className="msi-part-amount"><b>{money(part.remaining/100)}</b><small className="msi-part-status" data-status={status}>{status}</small></div></div>;
                })}</div>
                <small className="msi-hint">Estimación según los abonos registrados; confirma los importes con tu banco.</small>
              </div>
            </div>;
          })}</div>
        </section>}
        <section className="card-activity-history" aria-labelledby="card-activity-history-title">
          <div className="row"><h3 id="card-activity-history-title">Movimientos</h3><small>Historial de esta tarjeta</small></div>
          {!current ? <p role="status" className="card-activity-empty">Cargando movimientos…</p> :
          current.error ? <div role="alert" className="card-activity-empty">No se pudieron cargar los movimientos. <button type="button" onClick={() => setRetry(n => n + 1)}>Reintentar</button></div> :
          current.entries.length === 0 ? <p className="card-activity-empty">{page === 0 ? "No hay movimientos registrados para esta tarjeta." : "No hay más movimientos."}</p> :
          <ul className="card-activity-list">{current.entries.map(entry => {
            const delta = entry.source_id === card.id ? entry.source_delta : entry.card_delta;
            const date = entryDateLabel(entry);
            const linked = !!entry.msi && plans.some(p=>p.id===entry.id);
            const content=<><MovementCategoryIcon kind={entry.kind} category={entry.category}/>
              <span className="movement-description"><b>{entry.concept || entry.category || entry.kind}</b><small>{operationLabel(entry)}{entry.pending && " · Programado"}{entry.unreconciled && " · Sin conciliar"}</small><small>{date}{linked?" · Ver calendario":""}</small></span>
              <strong data-kind={(delta ?? 0) > 0 ? "Ingreso" : "Gasto"}>{(delta ?? 0) > 0 ? "+" : "−"}{money(Number(entry.amount))}</strong></>;
            return <li className="card-activity-entry" key={entry.id}>{linked ? <button type="button" className="card-activity-purchase-link" onClick={()=>openPlan(entry.id)} aria-label={`Ver calendario de ${entry.concept || "compra MSI"}`}>{content}</button> : content}</li>;
          })}</ul>}
          {(page > 0 || current?.hasMore) && <nav className="row card-activity-pagination" aria-label="Páginas de movimientos">
            <button type="button" disabled={page === 0 || !current} onClick={() => setPage(n => n - 1)}>Anterior</button>
            <small>Página {page + 1}</small>
            <button type="button" disabled={!current?.hasMore} onClick={() => setPage(n => n + 1)}>Siguiente</button>
          </nav>}
        </section>
      </div>
    </div>
  </dialog>;
}
