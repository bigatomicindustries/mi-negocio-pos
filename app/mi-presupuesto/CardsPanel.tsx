"use client";

import { useRef, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import CardEditor from "./CardEditor";
import { BankSelect, CardColorPicker, CardFace, bankFor, colorFor, type BankId, type CardColorId } from "./bank-appearance";
import { money, paymentCycle, paymentDateLabel, type Card } from "./budget";

function isCardBackdrop(event: { currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number }) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

function CardTile({ card, onEdit, today }: { card: Card; onEdit: () => void; today: string }) {
  const credit = card.card_type === "Crédito";
  const cycle = credit ? paymentCycle(card.cutoff_day, card.payment_day ?? null, today) : null;
  const total = card.credit_limit ?? card.opening_available;
  const used = (Math.round(total * 100) - Math.round(card.available * 100)) / 100;
  const percent = total > 0 ? Math.min(100, Math.max(0, 100 * card.available / total)) : used === 0 ? 100 : 0;
  const baseLabel = credit ? (card.credit_limit == null ? "Crédito inicial registrado" : "Límite de crédito") : "Saldo inicial";
  return <article className="styled-bank-card">
    <button type="button" className="card-open" aria-label={`Editar tarjeta ${card.name}`} aria-haspopup="dialog" onClick={onEdit} />
    <CardFace name={card.name} bank={bankFor(card.name,card.bank_id).id} color={colorFor(card.color_id)} type={card.card_type} available={card.available} cutoff={card.cutoff_day} />
    <div className="card-amounts">
      <div><small>{baseLabel}</small><strong>{money(total)}</strong></div>
      <div><small>Utilizado</small><strong>{money(used)}</strong></div>
    </div>
    {cycle && <small>Próximo vencimiento: {paymentDateLabel(cycle.nextDue)}{card.payment_due_date && (card.payment_pending_amount ?? 0) > 0 && card.payment_due_date < today && <> · Pago vencido: {paymentDateLabel(card.payment_due_date)}</>}</small>}
    <div><div className="row"><span>Disponible</span><b>{money(card.available)}</b></div>
      <progress aria-label={`Disponible de ${card.name}`} value={percent} max={100} />
    </div>
  </article>;
}

export default function CardsPanel({ owner, cards, onSave, today }: { owner: string; cards: Card[]; onSave: () => void; today: string }) {
  const [editing, setEditing] = useState<Card | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const backdropPressed = useRef(false);
  const [bank, setBank] = useState<BankId>("other");
  const [color, setColor] = useState<CardColorId|null>(null);
  const [name, setName] = useState("");
  const [preview, setPreview] = useState({ limit:"", available:"", cutoff:"", payment:"" });
  const cycle = paymentCycle(Number(preview.cutoff), Number(preview.payment), today);
  const [type, setType] = useState<Card["card_type"]>("Crédito");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  function openCard() {
    if (busy || pending.current || dialog.current?.open) return;
    setNotice("");
    setBank("other"); setColor(null); setName(""); setPreview({limit:"",available:"",cutoff:"",payment:""});
    setType("Crédito");
    backdropPressed.current = false;
    dialog.current?.querySelector("form")?.reset();
    dialog.current?.showModal();
  }

  function closeFromBackdrop() {
    const modal = dialog.current;
    if (!modal?.open || busy || pending.current) return;
    const dirty = bank !== "other" || color !== null || name !== "" || type !== "Crédito" || Array.from(modal.querySelectorAll("input")).some(input => input.value !== input.defaultValue || input.validity.badInput);
    if (!dirty) modal.close();
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || pending.current) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    pending.current = true;
    setBusy(true);
    setNotice("");
    try {
      const limit = type === "Crédito" ? Number(values.get("limit")) : null;
      const available = Number(values.get("available") || limit || 0);
      if (limit !== null && available > limit) {
        setNotice("El disponible no puede superar el límite de crédito.");
        return;
      }
      const payment = type === "Crédito" && values.get("payment_day") ? Number(values.get("payment_day")) : null;
      const calculated = paymentCycle(Number(values.get("cutoff")), payment, today);
      const amount = type === "Crédito" ? String(values.get("payment_pending_amount") ?? "") : "";
      if ((payment !== null || amount !== "") && !calculated) {
        setNotice("Indica días de corte y de pago válidos (1 a 31) para registrar el vencimiento.");
        return;
      }
      const { error } = await supabase.from("personal_cards").insert({
        owner_id: owner, name: String(values.get("name")).trim() || bankFor("",bank).name, card_type: type, bank_id: bank, color_id: color,
        credit_limit: limit, opening_available: available, cutoff_day: values.get("cutoff") || null,
        payment_day: payment, payment_due_date: amount === "" ? null : calculated?.due ?? null, payment_pending_amount: amount === "" ? null : Number(amount),
      });
      if (error) throw error;
      form.reset();
      setType("Crédito");
      dialog.current?.close();
      onSave();
    } catch {
      setNotice("No se pudo confirmar el registro. Revisa tus tarjetas antes de volver a intentar.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <>
    <div className="goal-heading"><h2>Mis tarjetas</h2>
      <button type="button" className="primary" aria-controls="new-personal-card" aria-haspopup="dialog"
        disabled={busy} onClick={openCard}>Nueva tarjeta</button></div>
    <dialog id="new-personal-card" ref={dialog} className="card-editor movement-dialog bank-card-dialog" aria-labelledby="new-card-title"
      onCancel={event => { if (pending.current) event.preventDefault(); }}
      onPointerDown={event => { backdropPressed.current = event.isPrimary && event.button === 0 && isCardBackdrop(event); }}
      onPointerCancel={() => { backdropPressed.current = false; }}
      onClick={event => {
        const startedOutside = backdropPressed.current;
        backdropPressed.current = false;
        if (startedOutside && isCardBackdrop(event)) closeFromBackdrop();
      }}>
      <div className="bank-card-dialog-scroll">
      <div className="row"><h2 id="new-card-title">Nueva tarjeta</h2>
        <button type="button" className="close-movement" disabled={busy} aria-label="Cerrar" onClick={() => dialog.current?.close()}>×</button>
      </div>
      <form id="card-form" onSubmit={create} onChange={event=>{const data=new FormData(event.currentTarget);setPreview({limit:String(data.get("limit")??""),available:String(data.get("available")??""),cutoff:String(data.get("cutoff")??""),payment:String(data.get("payment_day")??"")});}}><fieldset disabled={busy}>
        <BankSelect bank={bank} onBank={id=>{setBank(id);setColor(null);}} />
        <label>Nombre personalizado<input name="name" maxLength={60} placeholder={bankFor("",bank).name} value={name} onChange={e=>setName(e.target.value)} /></label>
        <label>Tipo de tarjeta<select value={type} onChange={e => setType(e.target.value as Card["card_type"])}><option>Crédito</option><option>Débito</option></select></label>
        {type === "Crédito" && <label>Límite de crédito (MXN)<input name="limit" type="number" min="0" max="999999999999.99" step="0.01" inputMode="decimal" required /></label>}
        <label>{type === "Crédito" ? "Crédito disponible actual (opcional)" : "Saldo disponible actual (MXN)"}<input name="available" type="number" min="0" max="999999999999.99" step="0.01" inputMode="decimal" required={type === "Débito"} placeholder={type === "Crédito" ? "Por defecto, el límite completo" : "0.00"} /></label>
        <label>Día de corte mensual{type === "Débito" && " (opcional)"}<input type="number" name="cutoff" step="1" min="1" max="31" required={type === "Crédito"} placeholder="1–31" /></label>
        {type === "Crédito" && <div className="credit-payment-fields">
          <label>Día límite de pago mensual (opcional)<input name="payment_day" type="number" min="1" max="31" step="1" inputMode="numeric" placeholder="1–31" /></label>
          {cycle && <small aria-live="polite">Último corte: {paymentDateLabel(cycle.cutoff)} · Fecha de pago: {paymentDateLabel(cycle.due)}{cycle.nextDue !== cycle.due && " · Próximo vencimiento: " + paymentDateLabel(cycle.nextDue)}</small>}
          <label>Ajuste de pago pendiente (MXN, opcional)<input name="payment_pending_amount" type="number" min="0" max="999999999999.99" step="0.01" inputMode="decimal" placeholder="0.00" /></label>
          <small>El pago del mes se estima automáticamente con las compras del ciclo. Usa el ajuste solo para registrar el saldo real del último corte, o $0 si ya lo liquidaste.</small>
        </div>}
        <CardColorPicker bank={bank} color={color} onColor={setColor} />
        <div className="bank-preview"><small>Vista previa</small><CardFace name={name.trim()} bank={bank} color={color} type={type} available={Number(preview.available || (type==="Crédito"?preview.limit:0) || 0)} cutoff={preview.cutoff?Number(preview.cutoff):null}/></div>
        {notice && <p role="alert">{notice}</p>}
        <div className="dialog-footer">
          <button type="button" onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="submit" className="primary">{busy ? "Guardando…" : "Guardar tarjeta"}</button>
        </div>
      </fieldset></form>
      </div>
    </dialog>
    <div className="personal-cards">{cards.map(card => <CardTile key={card.id} card={card} today={today} onEdit={() => setEditing(card)} />)}</div>
    {editing && <CardEditor card={editing} owner={owner} today={today} onClose={() => setEditing(null)} onSave={onSave} />}
  </>;
}
