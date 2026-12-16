"use client";

import { useRef, useState, type FormEvent } from "react";
import { post } from "./post";
import CardEditor from "./CardEditor";
import CardActivity from "./CardActivity";
import { BankSelect, CardColorPicker, CardFace, bankFor, colorFor, type BankId, type CardColorId } from "./bank-appearance";
import { money, paymentCycle, installmentProjection, type Card } from "./budget";

function isCardBackdrop(event: { currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number }) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

function CardTile({ card, onEdit, onOpen }: { card: Card; onEdit: () => void; onOpen: () => void }) {
  const total = card.credit_limit ?? card.opening_available;
  const used = (Math.round(total * 100) - Math.round(card.available * 100)) / 100;
  const percent = total > 0 ? Math.min(100, Math.max(0, 100 * card.available / total)) : used === 0 ? 100 : 0;
  return <article className="styled-bank-card">
    <button type="button" className="card-open" aria-label={`Ver movimientos de ${card.name}`} aria-haspopup="dialog" onClick={onOpen} />
    {!card.archived_at && <button type="button" className="card-edit-shortcut" aria-label={`Editar tarjeta ${card.name}`} title="Editar tarjeta" aria-haspopup="dialog" onClick={onEdit}>
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m16 4 4 4M4 20l4.5-1 12-12a2.8 2.8 0 0 0-4-4l-12 12L4 20Z"/></svg>
    </button>}
    <CardFace name={card.name} bank={bankFor(card.name,card.bank_id).id} color={colorFor(card.color_id)} type={card.card_type} available={card.available} cutoff={card.cutoff_day} availabilityPercent={percent} usedAmount={card.card_type === "Crédito" ? Math.max(0, used) : undefined} />
  </article>;
}

export default function CardsPanel({ owner, cards, onSave, today }: { owner: string; cards: Card[]; onSave: () => void; today: string }) {
  const [editing, setEditing] = useState<Card | null>(null);
  const [activityId, setActivityId] = useState<string | null>(null);
  const activityCard = cards.find(card => card.id === activityId);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const backdropPressed = useRef(false);
  const [bank, setBank] = useState<BankId>("other");
  const [color, setColor] = useState<CardColorId|null>(null);
  const [name, setName] = useState("");
  const [preview, setPreview] = useState({ limit:"", available:"", cutoff:"" });
  const [type, setType] = useState<Card["card_type"]>("Crédito");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  function openCard() {
    if (busy || pending.current || dialog.current?.open) return;
    setNotice("");
    setBank("other"); setColor(null); setName(""); setPreview({limit:"",available:"",cutoff:""});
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
      if (payment !== null && !paymentCycle(Number(values.get("cutoff")), payment, today)) {
        setNotice("Indica días de corte y de pago válidos (1 a 31) para registrar el vencimiento.");
        return;
      }
      await post(owner, {
        action: "card", name: String(values.get("name")).trim() || bankFor("",bank).name, card_type: type, bank_id: bank, color_id: color,
        credit_limit: limit, opening_available: available, cutoff_day: values.get("cutoff") || null,
        payment_day: payment,
      });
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

  const future = new Map<string,number>();
  for (const card of cards) for(const [month,cents] of installmentProjection(card,today).months) future.set(month,(future.get(month)??0)+cents);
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
      <form id="card-form" onSubmit={create} onChange={event=>{const data=new FormData(event.currentTarget);setPreview({limit:String(data.get("limit")??""),available:String(data.get("available")??""),cutoff:String(data.get("cutoff")??"")});}}><fieldset disabled={busy}>
        <BankSelect bank={bank} onBank={id=>{setBank(id);setColor(null);}} />
        <label>Nombre personalizado<input name="name" maxLength={60} placeholder={bankFor("",bank).name} value={name} onChange={e=>setName(e.target.value)} /></label>
        <label>Tipo de tarjeta<select value={type} onChange={e => setType(e.target.value as Card["card_type"])}><option>Crédito</option><option>Débito</option></select></label>
        {type === "Crédito" && <label>Límite de crédito (MXN)<input name="limit" type="number" min="0" max="999999999999.99" step="0.01" inputMode="decimal" required /></label>}
        <label>{type === "Crédito" ? "Crédito disponible actual (opcional)" : "Saldo disponible actual (MXN)"}<input name="available" type="number" min="0" max="999999999999.99" step="0.01" inputMode="decimal" required={type === "Débito"} placeholder={type === "Crédito" ? "Por defecto, el límite completo" : "0.00"} /></label>
        <label>Día de corte mensual{type === "Débito" && " (opcional)"}<input type="number" name="cutoff" step="1" min="1" max="31" required={type === "Crédito"} placeholder="1–31" /></label>
        {type === "Crédito" && <label>Día límite de pago mensual (opcional)<input name="payment_day" type="number" min="1" max="31" step="1" inputMode="numeric" placeholder="1–31" /></label>}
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
    {!cards.length && <div className="budget-empty"><span aria-hidden="true">▤</span><h3>Tus tarjetas en un solo lugar</h3><p>Agrega una tarjeta para consultar su saldo y sus movimientos.</p><button type="button" className="primary" onClick={openCard} disabled={busy}>Agregar tarjeta</button></div>}
    <div className="personal-cards">{cards.filter(c => !c.archived_at).map(card => <CardTile key={card.id} card={card} onOpen={() => setActivityId(card.id)} onEdit={() => setEditing(card)} />)}</div>
    {future.size > 0 && <section className="archived-cards"><h3>Calendario de mensualidades MSI</h3><p>Saldo pendiente de MSI por mes de vencimiento. No incluye cargos normales ni nuevos gastos.</p>{[...future].sort(([a],[b])=>a.localeCompare(b)).map(([month,cents])=><div className="row category" key={month}><span>{new Date(month+"-01T12:00:00Z").toLocaleDateString("es-MX",{month:"long",year:"numeric",timeZone:"UTC"})}</span><b>{money(cents/100)}</b></div>)}</section>}
    {cards.some(c => c.archived_at) && <section className="archived-cards">
      <h3>Tarjetas archivadas</h3>
      <p>Consulta sus movimientos aquí. Puedes pagar las deudas desde Nuevo movimiento → Abono.</p>
      {cards.filter(c => c.archived_at).map(c => <button type="button" key={c.id} onClick={() => setActivityId(c.id)}>
        {c.name} · {c.card_type === "Crédito" ? "Deuda " + money(Math.max(0, (c.credit_limit ?? c.opening_available) - c.available)) : "Saldo " + money(c.available)}
      </button>)}
    </section>}
    {activityCard && <CardActivity key={activityCard.id} card={activityCard} owner={owner} today={today} onClose={() => setActivityId(null)} />}
    {editing && <CardEditor card={editing} owner={owner} today={today} onClose={() => setEditing(null)} onSave={onSave} />}
  </>;
}
