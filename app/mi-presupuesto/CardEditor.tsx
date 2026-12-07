"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { paymentCycle, paymentRecordDate, paymentDateLabel, type Card } from "./budget";
import { BankSelect, CardColorPicker, bankFor, colorFor, type BankId, type CardColorId } from "./bank-appearance";

function isBackdrop(event: {currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number}) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

export default function CardEditor({ card, owner, onClose, onSave, today }: {
  card: Card; owner: string; today: string; onClose: () => void; onSave: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const backdropPressed = useRef(false);
  const [bank,setBank] = useState<BankId>(()=>bankFor(card.name,card.bank_id).id);
  const [color,setColor] = useState<CardColorId|null>(()=>colorFor(card.color_id));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const credit = card.card_type === "Crédito";
  const originalDay = card.payment_day ?? (card.payment_due_date ? Number(card.payment_due_date.slice(8, 10)) : null);
  const [cutoff, setCutoff] = useState(String(card.cutoff_day ?? ""));
  const [payment, setPayment] = useState(String(originalDay ?? ""));
  const [newCycle, setNewCycle] = useState(false);
  const cycle = credit ? paymentCycle(Number(cutoff), Number(payment), today) : null;
  const recordedDue = credit ? paymentRecordDate(card, Number(cutoff), Number(payment), today, newCycle) : null;
  const initialDebt = Math.round((card.credit_limit ?? card.opening_available) * 100) - Math.round(card.opening_available * 100);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function closeFromBackdrop() {
    const modal = dialog.current;
    if (!modal?.open || busy || pending.current || confirm) return;
    const dirty = newCycle || cutoff !== String(card.cutoff_day ?? "") || payment !== String(originalDay ?? "") || bank !== bankFor(card.name,card.bank_id).id || color !== colorFor(card.color_id)
      || Array.from(modal.querySelectorAll("input")).some(input => input.value !== input.defaultValue || input.validity.badInput);
    if (!dirty) onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || pending.current) return;
    const values = new FormData(event.currentTarget);
    const total = Number(values.get("amount"));
    const pay = credit && values.get("payment_day") ? Number(values.get("payment_day")) : null;
    const due = paymentRecordDate(card, Number(values.get("cutoff")), pay, today, newCycle);
    const amount = credit ? String(values.get("payment_pending_amount") ?? "") : "";
    if (!confirm && (pay !== null || amount !== "") && !due) {
      setError("Indica días de corte y de pago válidos (1 a 31) para registrar el vencimiento.");
      return;
    }
    const patch = confirm ? { archived_at: new Date().toISOString() } : {
      name: String(values.get("name")).trim() || bankFor("",bank).name, bank_id: bank, color_id: color, cutoff_day: values.get("cutoff") || null,
      payment_day: pay, payment_due_date: amount === "" ? null : due, payment_pending_amount: amount === "" ? null : Number(amount),
      credit_limit: credit ? total : null, opening_available: (Math.round(total * 100) - initialDebt) / 100,
    };
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.from("personal_cards").update(patch)
        .eq("id", card.id).eq("owner_id", owner).is("archived_at", null).select("id").single();
      if (error) throw error;
      onClose();
      onSave();
    } catch {
      setError("No se pudo confirmar el cambio. Revisa la tarjeta antes de volver a intentar.");
    } finally { pending.current = false; setBusy(false); }
  }

  return <dialog ref={dialog} className="card-editor bank-card-dialog" aria-labelledby="card-editor-title"
    onCancel={event => { event.preventDefault(); if (!busy && !pending.current) onClose(); }}
    onPointerDown={event => { backdropPressed.current = event.isPrimary && event.button === 0 && isBackdrop(event); }}
    onPointerCancel={() => { backdropPressed.current = false; }}
    onClick={event => {
      const startedOutside = backdropPressed.current;
      backdropPressed.current = false;
      if (startedOutside && isBackdrop(event)) closeFromBackdrop();
    }}>
    <div className="bank-card-dialog-scroll">
    <div className="row"><h2 id="card-editor-title">{confirm ? "Eliminar tarjeta" : "Editar tarjeta"}</h2>
      <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar">✕</button></div>
    <form onSubmit={submit}><fieldset disabled={busy}>
      <div hidden={confirm}><BankSelect bank={bank} onBank={id=>{setBank(id);setColor(null);}}/><label>Nombre personalizado<input name="name" defaultValue={card.name} maxLength={60} placeholder={bankFor("",bank).name}/></label>
        <label>{credit ? "Límite de crédito (MXN)" : "Saldo inicial (MXN)"}<input name="amount" type="number" step="0.01"
          min={initialDebt / 100} max="999999999999.99" defaultValue={card.credit_limit ?? card.opening_available} required={!confirm} /></label>
        <label>Día de corte mensual{!credit && " (opcional)"}<input name="cutoff" type="number" min="1" max="31" step="1" value={cutoff} onChange={e => setCutoff(e.target.value)} required={credit && !confirm} /></label>
        {credit && <div className="credit-payment-fields">
          <label>Día límite de pago mensual (opcional)<input name="payment_day" type="number" min="1" max="31" step="1" inputMode="numeric" placeholder="1–31" value={payment} onChange={e => setPayment(e.target.value)} /></label>
          {cycle && <small aria-live="polite">Último corte: {paymentDateLabel(cycle.cutoff)} · Fecha de pago: {paymentDateLabel(cycle.due)}{cycle.nextDue !== cycle.due && " · Próximo vencimiento: " + paymentDateLabel(cycle.nextDue)}</small>}
          <label>Ajuste de pago pendiente (MXN, opcional)<input name="payment_pending_amount" type="number" min="0" max="999999999999.99" step="0.01" inputMode="decimal" defaultValue={card.payment_pending_amount ?? ""} placeholder="0.00" /></label>
          {card.payment_due_date && cycle && card.payment_due_date !== cycle.due && <label className="flex items-center gap-2"><input type="checkbox" checked={newCycle} onChange={e => setNewCycle(e.target.checked)} /> Aplicar importe al último corte</label>}
          {recordedDue && <small>Vencimiento del importe registrado: {paymentDateLabel(recordedDue)}</small>}
          <small>El pago del mes se estima automáticamente con las compras del ciclo. Deja el ajuste vacío para usar el cálculo automático. Si ya abonaste, registra el saldo pendiente real de ese vencimiento, o $0 si lo liquidaste.</small>
        </div>}
        <CardColorPicker bank={bank} color={color} onColor={setColor}/></div>
      {confirm && <p>¿Eliminar «{card.name}» de Mis tarjetas? Los gastos registrados se conservarán en el historial.</p>}
      <div className="editor-actions">
        <button type="button" onClick={() => { setConfirm(!confirm); setError(""); }}>{confirm ? "Volver" : "Eliminar tarjeta"}</button>
        <button type="submit" className={confirm ? "danger" : "primary"} formNoValidate={confirm}>{busy ? "Guardando…" : confirm ? "Confirmar eliminación" : "Guardar cambios"}</button>
      </div>
    </fieldset></form><p role="status">{error}</p>
    </div>
  </dialog>;
}
