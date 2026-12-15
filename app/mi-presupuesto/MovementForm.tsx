"use client";

import { useRef, useState, type FormEvent } from "react";
import { categories, money, type Card, type Goal, type Operation } from "./budget";
import { BudgetError, post } from "./post";

const choices = {
  expense: "Gasto", income: "Ingreso", save: "Ahorro", payment: "Abono",
  transfer: "Transferencia", withdraw: "Retiro", adjustment: "Ajuste",
} as const;
type Choice = Exclude<Operation, "legacy_payment">;

export default function MovementForm({ cards, goals, owner, onSave }: {
  cards: Card[]; goals: Goal[]; owner: string; onSave: () => void;
}) {
  const [operation, setOperation] = useState<Choice>("expense");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const saving = operation === "save" || operation === "withdraw";
  const moving = operation === "payment" || operation === "transfer";
  const debit = cards.filter(c => !c.archived_at && c.card_type === "Débito");
  const targets = operation === "payment"
    ? cards.filter(c => c.card_type === "Crédito" && (!c.archived_at || c.available < (c.credit_limit ?? c.opening_available)))
    : operation === "expense" ? cards.filter(c => !c.archived_at) : debit;
  const options = (items: Card[]) => items.map(c => <option key={c.id} value={c.id}>
    {c.name} · {c.card_type}{c.archived_at ? " · Archivada" : ""} · {c.card_type === "Crédito" && operation === "payment" ? "Deuda " + money(Math.max(0, (c.credit_limit ?? c.opening_available) - c.available)) : money(c.available)}
  </option>);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setNotice("");
    try {
      const account = fields.get("account");
      await post(owner, {
        action: "create", operation, amount: fields.get("amount"),
        category: fields.get("category"), direction: fields.get("direction"),
        concept: String(fields.get("concept") || "").trim(),
        date: fields.get("date") || null, goal_id: fields.get("goal") || null,
        source: source === "cash" ? "cash" : null, source_id: source === "cash" ? null : source || null,
        card_id: account === "cash" ? null : account,
      });
      setSaved(true);
      dialog.current?.close();
      onSave();
    } catch (err) {
      setNotice(err instanceof BudgetError ? err.message : "No se pudo confirmar. Revisa el historial o reintenta con los mismos datos.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <div className="movement-launch">
    <button className="primary movement-trigger" type="button" aria-haspopup="dialog" onClick={() => {
      setSaved(false); setNotice(""); dialog.current?.showModal(); amountRef.current?.focus();
    }}><span aria-hidden="true">＋</span> Nuevo movimiento</button>
    <p role="status">{saved && "Movimiento guardado."}</p>
    <dialog ref={dialog} className="card-editor movement-dialog ledger-dialog" aria-labelledby="new-movement-title"
      onCancel={event => { if (pending.current) event.preventDefault(); }}
      onClose={() => {
        dialog.current?.querySelector("form")?.reset();
        setOperation("expense"); setSource("");
      }}>
      <div className="row"><h2 id="new-movement-title">Nuevo movimiento</h2>
        <button type="button" className="close-movement" disabled={busy} aria-label="Cerrar" onClick={() => dialog.current?.close()}>×</button>
      </div>
      <form onSubmit={save}><fieldset disabled={busy}>
        <label>Tipo de movimiento<select value={operation} onChange={event => {
          setOperation(event.target.value as Choice); setSource(""); setNotice("");
        }}>{Object.entries(choices).map(([value, name]) => <option value={value} key={value}>{name}</option>)}</select></label>
        <label>Importe (MXN)<input ref={amountRef} name="amount" type="number" inputMode="decimal" min="0.01" max="999999999999.99" step="0.01" required placeholder="0.00" /></label>
        {operation === "adjustment" && <label>Tipo de ajuste<select name="direction"><option value="in">Aumentar saldo</option><option value="out">Disminuir saldo</option></select></label>}
        {saving && <label>{operation === "save" ? "Destino del ahorro" : "Retirar de"}<select key={operation} name="goal">
          <option value="">Ahorro general</option>
          {goals.filter(g => operation === "withdraw" ? g.saved > 0 : !g.completed_at).map(g =>
            <option key={g.id} value={g.id}>{g.name} · {money(g.saved)}</option>)}
        </select></label>}
        {(moving || saving) && <label>{operation === "withdraw" ? "Recibir en" : "Cuenta de origen"}
          <select value={source} required onChange={event => setSource(event.target.value)}>
            <option value="">Selecciona una cuenta</option><option value="cash">Efectivo</option>{options(debit)}
          </select></label>}
        {!saving && <label>{moving ? "Cuenta de destino" : "Cuenta"}
          <select key={operation + source} name="account" required>
            {moving && <option value="">Selecciona el destino</option>}
            {operation !== "payment" && source !== "cash" && <option value="cash">Efectivo</option>}
            {options(targets.filter(c => c.id !== source))}
          </select></label>}
        {operation === "expense" && <label>Categoría<select name="category" defaultValue="Otros">
          {categories.map(name => <option key={name}>{name}</option>)}</select></label>}
        {moving && <small>El dinero sale del origen y se acredita al destino sin generar ingresos ni gastos.</small>}
        <label>Concepto (opcional)<input name="concept" maxLength={160} placeholder="Descripción breve" /></label>
        <label>Fecha (opcional)<input type="date" name="date" min="1000-01-01" max="9998-12-31" /></label>
        <small>En blanco se usa la hora de Ciudad de México. Las fechas futuras requieren confirmación en Historial.</small>
        {notice && <p role="alert">{notice}</p>}
        <div className="dialog-footer">
          <button type="button" onClick={() => dialog.current?.close()}>Cancelar</button>
          <button className="primary" type="submit">{busy ? "Guardando…" : operation === "payment" ? "Guardar abono" : "Guardar movimiento"}</button>
        </div>
      </fieldset></form>
    </dialog>
  </div>;
}
