"use client";

import { useRef, useState, type FormEvent } from "react";
import { BudgetError, post } from "./post";
import { entryClock, categories, operationLabel, entryDateLabel, money, savingsConcept, paymentDateLabel, type Entry } from "./budget";
import { MovementCategoryIcon } from "./movement-appearance";

function isMovementBackdrop(event: { currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number }) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

export default function MovementDetail({ entry, owner, category, card, source, onSave }: {
  entry: Entry; owner: string; category: string; card?: string; source?: string; onSave: () => void;
}) {
  const local = entryClock(entry.occurred_at);
  const [date, setDate] = useState(entry.date_only ?? local.slice(0, 10));
  const [time, setTime] = useState(entry.date_only ? "" : local.slice(11));
  const [amount, setAmount] = useState(String(entry.amount));
  const [selectedCategory, setSelectedCategory] = useState(entry.category);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const backdropPressed = useRef(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  function open(remove = false) {
    if (pending.current || dialog.current?.open) return;
    backdropPressed.current = false;
    setDate(entry.date_only ?? local.slice(0, 10));
    setTime(entry.date_only ? "" : local.slice(11));
    setAmount(String(entry.amount));
    setSelectedCategory(entry.category);
    setNotice("");
    setConfirmDelete(remove);
    setEditing(true);
    dialog.current?.showModal();
  }
  function closeFromBackdrop() {
    const modal = dialog.current;
    if (!modal?.open || !editing || busy || pending.current || confirmDelete) return;
    const dirty = date !== (entry.date_only ?? local.slice(0, 10))
      || time !== (entry.date_only ? "" : local.slice(11))
      || amount !== String(entry.amount)
      || (entry.kind === "Gasto" && selectedCategory !== entry.category)
      || Array.from(modal.querySelectorAll("input")).some(input => input.validity.badInput);
    if (!dirty) modal.close();
  }
  async function change(action: "reverse" | "restore" | "confirm") {
    if (busy || pending.current || (action === "reverse" && !confirmDelete)) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    try {
      await post(owner, {action, id: entry.id, revision: entry.revision});
      dialog.current?.close();
      onSave();
    } catch (err) {
      setNotice(err instanceof BudgetError ? err.message : "No se pudo confirmar el cambio. Revisa el historial.");
    } finally { pending.current = false; setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || pending.current) return;
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 0.01 || value > 999999999999.99 || !/^\d+(?:\.\d{1,2})?$/.test(amount)) {
      setNotice("Introduce un monto válido, mayor que cero y con hasta dos decimales.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setNotice("");
    try {
      const dateChanged = date !== (entry.date_only ?? local.slice(0, 10)) || time !== (entry.date_only ? "" : local.slice(11));
      await post(owner, {
        action: "edit", id: entry.id, revision: entry.revision, amount,
        ...(entry.op === "expense" ? { category: selectedCategory } : {}),
        ...(dateChanged ? { date, time: time || null } : {}),
      });
      dialog.current?.close();
      onSave();
    } catch (err) {
      setNotice(err instanceof BudgetError ? err.message : "No se pudieron guardar los cambios del movimiento. Revisa los datos e inténtalo de nuevo.");
    } finally { pending.current = false; setBusy(false); }
  }
  const label = operationLabel(entry);
  const title = entry.concept || (entry.op === "save" ? savingsConcept(entry.goal_id ? category : undefined)
    : entry.op === "expense" ? entry.category : label);
  const route = entry.unreconciled ? "Pendiente de conciliación" + (card ? " → " + card : "")
    : entry.op === "payment" || entry.op === "transfer" ? (source ?? "Efectivo") + " → " + (card ?? "Efectivo")
    : entry.op === "save" ? (source ?? "Efectivo") + " → " + category
    : entry.op === "withdraw" ? category + " → " + (source ?? "Efectivo")
    : card ?? entry.method;
  const labelDate = entryDateLabel(entry);
  const sign = entry.kind === "Gasto" ? "−" : entry.op === "income" ? "+" : "";
  const amountKind = entry.kind === "Gasto" ? "Gasto" : entry.op === "income" ? "Ingreso" : label;
  return <div className="entry movement-detail">
    <div className="movement-row">
    <button type="button" className="movement-open" onClick={()=>open()} aria-haspopup="dialog">
      <MovementCategoryIcon kind={entry.kind} category={category} />
      <span className="movement-description"><b>{title}</b>
      <span className="movement-meta"><span className="movement-tag">{entry.msi ? `${entry.msi.months} MSI` : label}</span><small>{entry.voided_at ? "Revertido · " : entry.pending ? "Programado · " : ""}{route}</small></span><small>{labelDate}{entry.kind === "Gasto" && category ? " · "+category : ""}</small></span>
      <strong data-kind={amountKind}>{sign}{money(entry.amount)}</strong><svg className="movement-chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m9 18 6-6-6-6"/></svg></button>
      {!entry.voided_at && <button type="button" className="movement-delete-icon" aria-label={`Eliminar movimiento ${title}`} title="Eliminar movimiento" aria-haspopup="dialog" disabled={busy} onClick={()=>open(true)}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg></button>}
    </div>
    <dialog ref={dialog} className="card-editor movement-detail-dialog" aria-labelledby={`movement-title-${entry.id}`}
      onCancel={e => { if (busy || pending.current) e.preventDefault(); }} onClose={() => { backdropPressed.current = false; setEditing(false); }}
      onPointerDown={event => { backdropPressed.current = event.isPrimary && event.button === 0 && isMovementBackdrop(event); }}
      onPointerCancel={() => { backdropPressed.current = false; }}
      onClick={event => {
        const startedOutside = backdropPressed.current;
        backdropPressed.current = false;
        if (startedOutside && isMovementBackdrop(event)) closeFromBackdrop();
      }}>
      {editing && <>
      <header className="movement-detail-header row"><div><small>Historial de movimientos</small><h2 id={`movement-title-${entry.id}`}>{entry.voided_at ? "Movimiento revertido" : confirmDelete ? "Eliminar movimiento" : entry.msi ? "Compra a MSI" : "Editar movimiento"}</h2></div>
        <button className="movement-detail-close" type="button" aria-label="Cerrar" disabled={busy} onClick={() => dialog.current?.close()}>✕</button></header>
      <div className="movement-detail-summary">
        <MovementCategoryIcon kind={entry.kind} category={category}/>
        <div><b>{title}</b><small>{label} · {route}</small></div>
        <strong data-kind={amountKind}>{sign}{money(entry.amount)}</strong>
      </div>
      {entry.kind === "Ahorro" && entry.concept && entry.concept !== title && <p>{entry.concept}</p>}
      <dl className="movement-detail-facts">
        <div><dt>Fecha del movimiento</dt><dd>{labelDate}</dd></div>
        <div><dt>Categoría</dt><dd>{category}</dd></div>
        {entry.msi && <><div><dt>Importe original</dt><dd>{money(entry.msi.total_cents/100)}</dd></div>
          <div><dt>Plazo</dt><dd>{entry.msi.months} meses sin intereses</dd></div>
          <div><dt>Desde mensualidad</dt><dd>{entry.msi.first_number} de {entry.msi.months}</dd></div>
          <div><dt>Primer corte registrado</dt><dd>{paymentDateLabel(entry.msi.first_cutoff)}</dd></div></>}
      </dl>
    {entry.voided_at ? <div className="movement-detail-actions"><button className="primary" disabled={busy} onClick={() => change("restore")}>Restaurar movimiento</button></div> : confirmDelete ? <>
      <div className="movement-delete-warning"><b>¿Eliminar este movimiento?</b><p>Se retirará del historial activo y se recalcularán los saldos.{entry.msi ? " También se retirará su calendario de mensualidades; los abonos existentes se conservan." : ""} Podrás recuperarlo desde Revertidos.</p></div>
      <div className="movement-detail-actions">
        <button type="button" className="movement-secondary" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancelar</button>
        <button type="button" className="movement-danger" disabled={busy} onClick={() => change("reverse")}>{busy ? "Eliminando…" : "Confirmar eliminación"}</button>
      </div></> : entry.msi ? <><p className="movement-detail-note">Para corregir el plan, elimina el registro y captura el correcto. Consulta los abonos existentes antes de hacerlo.</p><div className="movement-detail-actions"><button className="movement-danger" type="button" disabled={busy} onClick={()=>setConfirmDelete(true)}>Eliminar movimiento</button><button className="movement-secondary" type="button" onClick={()=>dialog.current?.close()}>Cerrar detalle</button></div></> : <form onSubmit={save}><fieldset disabled={busy}>
      <label>Monto (MXN)<input required type="number" inputMode="decimal" min="0.01" max="999999999999.99" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      {entry.op === "expense" ? <label>Categoría<select required value={selectedCategory} onChange={e => setSelectedCategory(e.target.value)}>
        {!categories.includes(entry.category) && <option value={entry.category}>{entry.category}</option>}
        {categories.map(name => <option key={name} value={name}>{name}</option>)}
      </select></label> : <label>Categoría<input readOnly value={category} /></label>}
      <label>Fecha del movimiento<input required type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Hora de Ciudad de México (opcional)<input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
      {time && <button type="button" onClick={() => setTime("")}>Quitar hora</button>}
      {entry.scheduled && <button type="button" onClick={() => change("confirm")}>Confirmar movimiento programado</button>}
      <div className="movement-detail-actions"><button className="movement-danger" type="button" onClick={() => { setNotice(""); setConfirmDelete(true); }}>Eliminar movimiento</button>
      <button type="submit" className="primary">{busy ? "Guardando…" : "Guardar cambios"}</button></div>
    </fieldset></form>}<p role="status">{notice}</p></>}
    </dialog>
  </div>;
}
