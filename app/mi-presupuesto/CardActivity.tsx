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
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<ActivityResult | null>(null);
  const key = owner + "/" + card.id + "/" + page + "/" + retry;
  const current = result?.key === key ? result : null;
  const credit = card.card_type === "Crédito";
  const limit = card.credit_limit ?? card.opening_available;
  const used = (Math.round(limit * 100) - Math.round(card.available * 100)) / 100;
  const projection = installmentProjection(card,today);
  const statement = credit ? nextCardStatement(card,today) : null;

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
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
        {credit && projection.plans.length > 0 && <section className="card-activity-history"><h3>Compras a MSI</h3><p>Estimaciones según los abonos registrados; confirma los importes con tu banco.</p>{projection.plans.map(plan=><details key={plan.id} className="category"><summary>{plan.concept || "Compra MSI"} · {money(plan.remaining/100)} pendientes</summary><p>{plan.months} mensualidades · original {money(plan.total_cents/100)}</p>{plan.parts.map(part=><div className="row" key={part.number}><small>Mes {part.number} de {plan.months} · {paymentDateLabel(part.due)}</small><b>{part.remaining===0?"Pagado":money(part.remaining/100)}</b></div>)}</details>)}</section>}
        <section className="card-activity-history" aria-labelledby="card-activity-history-title">
          <div className="row"><h3 id="card-activity-history-title">Movimientos</h3><small>Historial de esta tarjeta</small></div>
          {!current ? <p role="status" className="card-activity-empty">Cargando movimientos…</p> :
          current.error ? <div role="alert" className="card-activity-empty">No se pudieron cargar los movimientos. <button type="button" onClick={() => setRetry(n => n + 1)}>Reintentar</button></div> :
          current.entries.length === 0 ? <p className="card-activity-empty">{page === 0 ? "No hay movimientos registrados para esta tarjeta." : "No hay más movimientos."}</p> :
          <ul className="card-activity-list">{current.entries.map(entry => {
            const delta = entry.source_id === card.id ? entry.source_delta : entry.card_delta;
            const date = entryDateLabel(entry);
            return <li className="card-activity-entry" key={entry.id}>
              <MovementCategoryIcon kind={entry.kind} category={entry.category}/>
              <div className="movement-description"><b>{entry.concept || entry.category || entry.kind}</b><small>{operationLabel(entry)}{entry.pending && " · Programado"}{entry.unreconciled && " · Sin conciliar"}</small><small>{date}</small></div>
              <strong data-kind={(delta ?? 0) > 0 ? "Ingreso" : "Gasto"}>{(delta ?? 0) > 0 ? "+" : "−"}{money(Number(entry.amount))}</strong>
            </li>;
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
