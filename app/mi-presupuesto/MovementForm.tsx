"use client";

import { useRef, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { categories, kinds, savingsConcept, money, type Card, type Goal, type Kind } from "./budget";

export default function MovementForm({ cards, goals, owner, onSave }: { cards: Card[]; goals: Goal[]; owner: string; onSave: () => void }) {
  const [kind, setKind] = useState<Kind>("Gasto");
  const [method, setMethod] = useState("Efectivo");
  const [category, setCategory] = useState("Otros");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  function open() {
    setSaved(false);
    setNotice("");
    dialog.current?.showModal();
    amountRef.current?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setNotice("");
    try {
      const { error } = await supabase.from("personal_entries").insert({
        owner_id: owner, kind, amount: fields.get("amount"),
        category: kind === "Gasto" ? category : kind,
        method: fields.get("method"), concept: kind === "Ahorro"
          ? savingsConcept(goals.find(goal => goal.id === fields.get("goal"))?.name)
          : String(fields.get("concept") || "").trim(),
        card_id: kind === "Gasto" && method === "Tarjeta" ? fields.get("card") || null : null,
        goal_id: kind === "Ahorro" ? fields.get("goal") || null : null,
      });
      if (error) throw error;
      setSaved(true);
      dialog.current?.close();
      onSave();
    } catch {
      setNotice("No se pudo confirmar el registro. Revisa el historial antes de volver a intentar.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <div className="movement-launch">
    <button className="primary movement-trigger" type="button" aria-haspopup="dialog" onClick={open}>
      <span aria-hidden="true">＋</span> Nuevo movimiento
    </button>
    <p role="status">{saved && "Movimiento guardado."}</p>
    <dialog ref={dialog} className="card-editor movement-dialog" aria-labelledby="new-movement-title"
      onCancel={event => { if (pending.current) event.preventDefault(); }}
      onClose={() => {
        dialog.current?.querySelector("form")?.reset();
        setKind("Gasto");
        setMethod("Efectivo");
        setCategory("Otros");
      }}>
      <div className="row"><h2 id="new-movement-title">Nuevo movimiento</h2>
        <button type="button" className="close-movement" disabled={busy} aria-label="Cerrar" onClick={() => dialog.current?.close()}>×</button>
      </div>
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="choices movement-kinds" role="group" aria-label="Tipo de movimiento">
            {kinds.map(item => <button key={item} type="button" aria-pressed={kind === item}
              onClick={() => { setKind(item); setNotice(""); }}>{item}</button>)}
          </div>
          <label>Importe (MXN)<input ref={amountRef} name="amount" type="number" inputMode="decimal" min="0.01" max="999999999999.99" step="0.01" required placeholder="0.00" /></label>
          {kind !== "Ahorro" && <label>Concepto (opcional)<input name="concept" maxLength={160} placeholder={kind === "Gasto" ? "¿Qué compraste?" : "Descripción breve"} /></label>}
          <label>Método de pago<select name="method" value={method} onChange={event => setMethod(event.target.value)}><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option></select></label>
          {kind === "Gasto" && method === "Tarjeta" && <label>Tarjeta utilizada
            <select name="card" defaultValue="" required={cards.length > 0}>
              <option value="">{cards.length ? "Selecciona una tarjeta" : "Sin tarjeta registrada"}</option>
              {cards.map(card => <option key={card.id} value={card.id}>{card.name} · {card.card_type} · {money(card.available)}</option>)}
            </select>
            {!cards.length && <small>Registra tu tarjeta en Tarjetas para llevar su saldo.</small>}
          </label>}
          {kind === "Gasto" && <label>Categoría<select value={category} onChange={event => setCategory(event.target.value)}>{categories.map(name => <option key={name}>{name}</option>)}</select></label>}
          {kind === "Ahorro" && <label>Destino del ahorro<select name="goal"><option value="">Ahorro general</option>{goals.map(goal => <option value={goal.id} key={goal.id}>{goal.name}</option>)}</select></label>}
          {notice && <p role="alert">{notice}</p>}
          <div className="dialog-footer">
            <button type="button" onClick={() => dialog.current?.close()}>Cancelar</button>
            <button className="primary" type="submit">{busy ? "Guardando…" : "Guardar movimiento"}</button>
          </div>
        </fieldset>
      </form>
    </dialog>
  </div>;
}
