"use client";

import { useRef, useState, type FormEvent } from "react";
import { categories, money, localDate, firstInstallmentCutoff, installmentSchedule, type Card, type Goal, type Operation } from "./budget";
import { BudgetError, post } from "./post";

const choices = {
  expense: "Gasto", income: "Ingreso", save: "Ahorro", payment: "Abono",
  transfer: "Transferencia", withdraw: "Retiro", adjustment: "Ajuste",
} as const;
type Choice = Exclude<Operation, "legacy_payment">;

function isBackdrop(event: { currentTarget: HTMLDialogElement; target: EventTarget; clientX: number; clientY: number }) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

function snapshot(form: HTMLFormElement) {
  return JSON.stringify(Array.from(new FormData(form).entries()));
}

export default function MovementForm({ cards, goals, owner, onSave }: {
  cards: Card[]; goals: Goal[]; owner: string; onSave: () => void;
}) {
  const [operation, setOperation] = useState<Choice>("expense");
  const [source, setSource] = useState("");
  const [account, setAccount] = useState("cash");
  const [msi, setMsi] = useState(false);
  const [imported, setImported] = useState(false);
  const [amount, setAmount] = useState("");
  const [months, setMonths] = useState(8);
  const [firstNumber, setFirstNumber] = useState(2);
  const [date, setDate] = useState(() => localDate(new Date()).slice(0,10));
  const [cutoffOverride, setCutoffOverride] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const backdropPressed = useRef(false);
  const initialFields = useRef<string | null>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const saving = operation === "save" || operation === "withdraw";
  const moving = operation === "payment" || operation === "transfer";
  const debit = cards.filter(c => !c.archived_at && c.card_type === "Débito");
  const targets = operation === "payment"
    ? cards.filter(c => c.card_type === "Crédito" && (!c.archived_at || c.available < (c.credit_limit ?? c.opening_available)))
    : operation === "expense" ? cards.filter(c => !c.archived_at) : debit;
  const credit = operation === "expense" ? cards.find(c => c.id === account && c.card_type === "Crédito") : undefined;
  // Older backends ignore unknown payload keys. Never send an MSI until
  // the overview confirms that the migration is installed.
  const msiSupported = Array.isArray(credit?.installments);
  const cutoff = credit?.cutoff_day ?? 0, paymentDay = credit?.payment_day ?? 0;
  const today = localDate(new Date()).slice(0,10);
  const firstCutoff = cutoffOverride || (cutoff && date ? firstInstallmentCutoff(date,cutoff) : "");
  const validPlan = !!credit && msiSupported && cutoff > 0 && paymentDay > 0 && !!firstCutoff && months >= 2 && months <= 36 && Number.isInteger(months)
    && firstCutoff === firstInstallmentCutoff(firstCutoff,cutoff) && (imported || firstCutoff >= date)
    && (!imported || firstNumber >= 1 && firstNumber <= months && Number.isInteger(firstNumber)) && Math.round(Number(amount)*100) >= months && Number(amount)<=999999999999.99 && /^\d+(?:\.\d{1,2})?$/.test(amount);
  const parts = validPlan ? installmentSchedule({total_cents:Math.round(Number(amount)*100), months, first_number:imported?firstNumber:1,first_cutoff:firstCutoff,cutoff_day:cutoff,payment_day:paymentDay}) : [];
  const options = (items: Card[]) => items.map(c => <option key={c.id} value={c.id}>
    {c.name} · {c.card_type}{c.archived_at ? " · Archivada" : ""} · {c.card_type === "Crédito" && operation === "payment" ? "Deuda " + money(Math.max(0, (c.credit_limit ?? c.opening_available) - c.available)) : money(c.available)}
  </option>);

  function openMovement() {
    const modal = dialog.current;
    const form = modal?.querySelector("form");
    if (!modal || !form || modal.open || pending.current) return;
    setSaved(false); setNotice("");
    backdropPressed.current = false;
    initialFields.current = snapshot(form);
    modal.showModal();
    amountRef.current?.focus({ preventScroll: true });
    if (scrollArea.current) scrollArea.current.scrollTop = 0;
  }

  function closeFromBackdrop() {
    const modal = dialog.current;
    const form = modal?.querySelector("form");
    if (!modal?.open || !form || busy || pending.current) return;
    const dirty = operation !== "expense" || source !== "" || amountRef.current?.validity.badInput
      || initialFields.current === null || snapshot(form) !== initialFields.current;
    if (!dirty) modal.close();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setNotice("");
    try {
      const destination = fields.get("account");
      if (credit && msi && (!validPlan || !date || date > today || (imported && fields.get("unrecorded") !== "on"))) { setNotice("Revisa el importe, las fechas y las mensualidades; confirma que la deuda no está registrada."); return; }
      await post(owner, {
        action: "create", operation, amount: fields.get("amount"),
        category: fields.get("category"), direction: fields.get("direction"),
        concept: String(fields.get("concept") || "").trim(),
        date: credit && msi && !imported ? date : null,
        ...(credit && msi ? {msi:{months,first_number:imported?firstNumber:1,first_cutoff:firstCutoff,imported}} : {}),
        goal_id: fields.get("goal") || null,
        source: source === "cash" ? "cash" : null, source_id: source === "cash" ? null : source || null,
        card_id: destination === "cash" ? null : destination,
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
    <button className="primary movement-trigger" type="button" aria-haspopup="dialog" onClick={openMovement}><span aria-hidden="true">＋</span> Nuevo movimiento</button>
    <p role="status">{saved && "Movimiento guardado."}</p>
    <dialog ref={dialog} className="card-editor movement-dialog ledger-dialog movement-entry-dialog" aria-labelledby="new-movement-title"
      onCancel={event => { if (pending.current) event.preventDefault(); }}
      onPointerDown={event => { backdropPressed.current = event.isPrimary && event.button === 0 && isBackdrop(event); }}
      onPointerCancel={() => { backdropPressed.current = false; }}
      onClick={event => {
        const startedOutside = backdropPressed.current;
        backdropPressed.current = false;
        if (startedOutside && isBackdrop(event)) closeFromBackdrop();
      }}
      onClose={() => {
        backdropPressed.current = false;
        initialFields.current = null;
        dialog.current?.querySelector("form")?.reset();
        setOperation("expense"); setSource(""); setAccount("cash"); setMsi(false); setImported(false); setAmount(""); setMonths(8); setFirstNumber(2); setDate(localDate(new Date()).slice(0,10)); setCutoffOverride("");
      }}>
      <div ref={scrollArea} className="movement-entry-scroll">
        <div className="row"><h2 id="new-movement-title">Nuevo movimiento</h2>
          <button type="button" className="close-movement" disabled={busy} aria-label="Cerrar" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <form onSubmit={save}><fieldset disabled={busy}>
          <label>Tipo de movimiento<select value={operation} onChange={event => {
            setOperation(event.target.value as Choice); setSource(""); setAccount("cash"); setMsi(false); setImported(false); setCutoffOverride(""); setNotice("");
          }}>{Object.entries(choices).map(([value, name]) => <option value={value} key={value}>{name}</option>)}</select></label>
          <label>{credit && msi ? "Importe original de la compra (MXN)" : "Importe (MXN)"}<input value={amount} onChange={e=>setAmount(e.target.value)} ref={amountRef} name="amount" type="number" inputMode="decimal" min="0.01" max="999999999999.99" step="0.01" required placeholder="0.00" /></label>
          <label>Concepto (opcional)<input name="concept" maxLength={160} placeholder="Descripción breve" /></label>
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
            <select key={operation + source} name="account" required onChange={e=>{setAccount(e.target.value);setMsi(false);setImported(false);setCutoffOverride("");}}>
              {moving && <option value="">Selecciona el destino</option>}
              {operation !== "payment" && source !== "cash" && <option value="cash">Efectivo</option>}
              {options(targets.filter(c => c.id !== source))}
            </select></label>}
          {credit && msiSupported && <label>Modalidad de compra<select value={msi?"msi":"single"} onChange={e=>setMsi(e.target.value==="msi")}><option value="single">Una sola exhibición</option><option value="msi">Meses sin intereses (MSI)</option></select></label>}
          {credit && msiSupported && msi && <>
            {(!cutoff || !paymentDay) && <p role="alert">Configura primero el día de corte y el día límite de pago de esta tarjeta.</p>}
            <label>Tipo de registro<select value={imported?"existing":"new"} onChange={e=>{setImported(e.target.value==="existing");setCutoffOverride("");}}><option value="new">Compra nueva</option><option value="existing">MSI en curso</option></select></label>
            <label>Número de mensualidades<input name="months" type="number" min="2" max="36" step="1" required value={months} onChange={e=>setMonths(Number(e.target.value))}/></label>
            {imported ? <label>Primera mensualidad aún pendiente<input type="number" name="first_number" min="1" max={months} step="1" required value={firstNumber} onChange={e=>setFirstNumber(Number(e.target.value))}/></label> :
              <label>Fecha de compra<input name="purchase_date" type="date" required max={today} value={date} onChange={e=>{setDate(e.target.value);setCutoffOverride("");}}/></label>}
            <label>Fecha de corte de la {imported?"primera mensualidad pendiente":"primera mensualidad"}<input name="first_cutoff" type="date" required value={firstCutoff} onChange={e=>setCutoffOverride(e.target.value)}/></label>
            <small>Usa el corte real del estado de cuenta si el banco procesó la compra en otro periodo. La última mensualidad absorbe diferencias de centavos.</small>
            {imported && <label><input name="unrecorded" type="checkbox" required/> Esta deuda pendiente todavía no está incluida en el saldo inicial ni en otros movimientos de la tarjeta. Si ya está incluida, no la captures nuevamente.</label>}
            {credit.payment_pending_amount != null && <small>Si registraste manualmente el importe del estado de cuenta, este sustituye la estimación del mes. No sumes las mensualidades otra vez.</small>}
            {parts.length>0 && <div className="category"><div className="row"><span>Saldo que ocupará crédito</span><b>{money(parts.reduce((n,p)=>n+p.cents,0)/100)}</b></div><div className="row"><span>Primera mensualidad · {parts[0].due}</span><b>{money(parts[0].cents/100)}</b></div><small>{parts.length} mensualidades pendientes · Último pago {parts.at(-1)?.due}</small></div>}
          </>}
          {operation === "expense" && <label>Categoría<select name="category" defaultValue="Otros">
            {categories.map(name => <option key={name}>{name}</option>)}</select></label>}
          {moving && <small>El dinero sale del origen y se acredita al destino sin generar ingresos ni gastos.</small>}
          {notice && <p role="alert">{notice}</p>}
          <div className="dialog-footer">
            <button type="button" onClick={() => dialog.current?.close()}>Cancelar</button>
            <button className="primary" type="submit">{busy ? "Guardando…" : operation === "payment" ? "Guardar abono" : "Guardar movimiento"}</button>
          </div>
        </fieldset></form>
      </div>
    </dialog>
  </div>;
}
