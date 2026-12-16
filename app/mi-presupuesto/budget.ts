export const periods = ["Día", "Semana", "Mes", "Año"] as const;
export type Period = typeof periods[number];
export const kinds = ["Gasto", "Ingreso", "Ahorro"] as const;
export type Kind = typeof kinds[number];
export const categories = ["Alimentos", "Transporte", "Entretenimiento", "Cuidado personal", "Salud", "Hogar", "Suscripciones", "Ropa", "Otros"];
export const money = (value: number) => value.toLocaleString("es-MX", { style: "currency", currency: "MXN" });

export function savingsConcept(goalName?: string) {
  return ("Ahorro " + (goalName || "general")).toLocaleUpperCase("es-MX");
}

export const budgetZone = "America/Mexico_City";
const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: budgetZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function localDate(date: Date) {
  return clock.format(date).replace(" ", "T");
}

// A civil timestamp without a UTC offset already names a Mexican wall time.
// Only an absolute timestamp should be translated into the reporting zone.
export function entryClock(value: string) {
  return /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value)
    ? value.replace(" ", "T").slice(0, 16) : localDate(new Date(value));
}

export function entryDay(entry: Pick<Entry, "date_only" | "occurred_at">) {
  return entry.date_only ?? entryClock(entry.occurred_at).slice(0, 10);
}

export function entryDateLabel(entry: Pick<Entry, "date_only" | "occurred_at">) {
  const stamp = entry.date_only ?? entryClock(entry.occurred_at);
  const date = new Date(stamp.slice(0, 10) + "T12:00:00Z").toLocaleDateString("es-MX", {dateStyle:"medium", timeZone:"UTC"});
  return entry.date_only ? date : date + " · " + stamp.slice(11);
}

function midnight(day: string) {
  const wall = Date.parse(day + "T00:00:00Z");
  let instant = wall;
  for (let i = 0; i < 3; i++) {
    const offset = wall - Date.parse(localDate(new Date(instant)) + ":00Z");
    if (!offset) break;
    instant += offset;
  }
  return new Date(instant).toISOString();
}

const civil = (date: Date) => date.toISOString().slice(0, 10);
export function periodBounds(day: string, period: Period) {
  const start = new Date(day + "T00:00:00Z");
  if (period === "Semana") start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  if (period === "Mes" || period === "Año") start.setUTCDate(1);
  if (period === "Año") start.setUTCMonth(0);
  const end = new Date(start);
  if (period === "Año") end.setUTCFullYear(start.getUTCFullYear() + 1);
  else if (period === "Mes") end.setUTCMonth(start.getUTCMonth() + 1);
  else end.setUTCDate(start.getUTCDate() + (period === "Semana" ? 7 : 1));
  const start_day = civil(start), end_day = civil(end);
  return { start_day, end_day, period_start: midnight(start_day), period_end: midnight(end_day) };
}

export type Operation = "income" | "expense" | "transfer" | "payment" | "legacy_payment" | "save" | "withdraw" | "adjustment";
export type InstallmentPlan = { id: string; concept: string; date: string; total_cents: number; months: number; first_number: number; first_cutoff: string; cutoff_day: number; payment_day: number; imported: boolean; purchase_date?: string | null };
export type Entry = {
  msi?: Omit<InstallmentPlan, "id" | "concept" | "date"> | null;
  op?: Operation; source_id?: string | null; revision?: number; unreconciled?: boolean;
  voided_at?: string | null; pending?: boolean; scheduled?: boolean;
  flow?: number; source_delta?: number; card_delta?: number;
  id: string; kind: Kind; amount: number; category: string; occurred_at: string; concept: string; method: string; date_only: string | null; card_id: string | null; goal_id: string | null };
export type Goal = { id: string; name: string; target: number; saved: number; completed_at: string | null; icon_key?: string | null; color_key?: string | null };
export type Card = { id: string; name: string; card_type: "Crédito" | "Débito"; cutoff_day: number | null; archived_at: string | null; credit_limit: number | null; opening_available: number; available: number; balances: number[]; bank_id?: string | null; color_id?: string | null; payment_day?: number | null; payment_due_date?: string | null; payment_pending_amount?: number | null; installments?: InstallmentPlan[]; credit_payments?: { date: string; amount: number }[]; credit_charges?: { date: string; amount: number }[] };
export type Summary = { cards: Card[]; entries: Entry[]; goals: Goal[]; general: number; cash_available: number; reserved: number; unresolved: number; today: string };

// Recurring days are clamped to the last day of shorter months.
function monthDay(month: string, day: number, offset = 0) {
  const [year, m] = month.split("-").map(Number);
  const base = new Date(Date.UTC(year, m - 1 + offset, 1));
  const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(day, last));
  return base.toISOString().slice(0, 10);
}

export function paymentCycle(cutoff: number | null, payment: number | null, today: string) {
  if (cutoff == null || payment == null || !Number.isInteger(cutoff) || !Number.isInteger(payment) || cutoff < 1 || cutoff > 31 || payment < 1 || payment > 31) return null;
  const month = today.slice(0, 7);
  const cut = monthDay(month, cutoff);
  const lastCut = cut <= today ? cut : monthDay(month, cutoff, -1);
  const offset = payment > cutoff ? 0 : 1;
  const due = monthDay(lastCut.slice(0, 7), payment, offset);
  const nextDue = due >= today ? due : monthDay(lastCut.slice(0, 7), payment, offset + 1);
  return { cutoff: lastCut, due, nextDue };
}

export function paymentRecordDate(card: Pick<Card, "payment_due_date" | "payment_day" | "cutoff_day">, cutoff: number | null, payment: number | null, today: string, newCycle: boolean) {
  const cycle = paymentCycle(cutoff, payment, today);
  if (!cycle) return null;
  const previousDay = card.payment_day ?? (card.payment_due_date ? Number(card.payment_due_date.slice(8, 10)) : null);
  // Preserve the statement date until the user explicitly changes its cycle or schedule.
  if (card.payment_due_date && !newCycle && previousDay === payment && card.cutoff_day === cutoff) return card.payment_due_date;
  return cycle.due;
}

export function paymentDateLabel(date: string) {
  return new Date(date + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
}

// A statement contains purchases after its previous cutoff, through its own cutoff.
// The month shown is the payment month, not necessarily the purchase month.
export function paymentWindow(cutoff: number | null, payment: number | null, today: string) {
  if (!paymentCycle(cutoff, payment, today) || cutoff == null || payment == null) return null;
  const month = today.slice(0, 7);
  const offset = payment > cutoff ? 0 : -1;
  return { previousCutoff: monthDay(month, cutoff, offset - 1), cutoff: monthDay(month, cutoff, offset), due: monthDay(month, payment) };
}

export function isCreditPayment(entry: Pick<Entry, "kind" | "method" | "card_id" | "category" | "op">) {
  if (entry.op) return entry.op === "payment" || entry.op === "legacy_payment";
  return entry.kind === "Ingreso" && entry.method === "Tarjeta" && !!entry.card_id && entry.category === "Abono";
}

export function operationLabel(entry: Entry) {
  if (entry.msi) return entry.msi.imported ? "MSI en curso" : "Compra MSI";
  if (isCreditPayment(entry)) return "Abono";
  if (entry.op === "transfer") return "Transferencia";
  if (entry.op === "withdraw") return "Retiro";
  if (entry.op === "adjustment") return "Ajuste";
  return entry.kind;
}

function reportable(entry: Entry) {
  return !entry.pending && !entry.voided_at && !isCreditPayment(entry)
    && entry.op !== "transfer" && entry.op !== "adjustment";
}

const centsOf = (amount: number) => Math.round(amount * 100);

export function position(data: Summary) {
  let debit = 0, debt = 0, surplus = 0;
  for (const card of data.cards) {
    const balance = centsOf(card.available);
    if (card.card_type === "Débito") debit += balance;
    else {
      const used = centsOf(card.credit_limit ?? card.opening_available) - balance;
      debt += Math.max(0, used);
      surplus += Math.max(0, -used);
    }
  }
  const free = centsOf(data.cash_available) + debit;
  return { free: free / 100, debit: debit / 100, debt: debt / 100, surplus: surplus / 100,
    net: (free + centsOf(data.reserved) + surplus - debt) / 100 };
}


export function firstInstallmentCutoff(date: string, cutoff: number) {
  const cut = monthDay(date.slice(0, 7), cutoff);
  return cut >= date ? cut : monthDay(date.slice(0, 7), cutoff, 1);
}

// The first n-1 instalments are truncated to cents; the last absorbs the remainder.
export function installmentSchedule(plan: Pick<InstallmentPlan, "total_cents" | "months" | "first_number" | "first_cutoff" | "cutoff_day" | "payment_day">) {
  const regular = Math.floor(plan.total_cents / plan.months);
  return Array.from({length: plan.months - plan.first_number + 1}, (_, i) => {
    const number = plan.first_number + i;
    const cutoff = monthDay(plan.first_cutoff.slice(0,7), plan.cutoff_day, i);
    const due = monthDay(cutoff.slice(0,7), plan.payment_day, plan.payment_day > plan.cutoff_day ? 0 : 1);
    const cents = number === plan.months ? plan.total_cents - regular * (plan.months-1) : regular;
    return {number, cutoff, due, cents};
  });
}

type CreditLot = {date: string; original: number; remaining: number; planId?: string; number?: number; due?: string};

// Apply payments to the oldest outstanding charge first; keep excess as credit.
export function remainingCreditCharges(card: Card, today: string) {
  const initial = Math.max(0, centsOf(card.credit_limit ?? card.opening_available) - centsOf(card.opening_available));
  const lots: CreditLot[] = [{date: "", original: initial, remaining: initial}];
  let surplus = Math.max(0, Math.round((card.opening_available - (card.credit_limit ?? card.opening_available)) * 100));
  const movements: {date:string; amount:number; payment:boolean; plan?:InstallmentPlan}[] = [
    ...(card.credit_charges ?? []).map(e => ({...e, payment:false})),
    ...(card.credit_payments ?? []).map(e => ({...e, payment:true})),
    ...(card.installments ?? []).map(plan => ({date:plan.date, amount:0, payment:false, plan})),
  ];
  movements.sort((a,b) => a.date.localeCompare(b.date) || Number(a.payment) - Number(b.payment));
  const add = (lot: CreditLot) => {
    const covered = Math.min(surplus, lot.original);
    surplus -= covered;
    lots.push({...lot, remaining:lot.original-covered});
  };
  for (const movement of movements.filter(e => e.date <= today)) {
    const cents = centsOf(movement.amount);
    if (movement.plan) {
      for (const part of installmentSchedule(movement.plan)) add({
        date:part.cutoff, due:part.due, original:part.cents, remaining:part.cents,
        planId:movement.plan.id, number:part.number,
      });
    } else if (!movement.payment) {
      add({date:movement.date, original:cents, remaining:cents});
    } else {
      let payment = cents;
      // Ordinary charges and the next MSI compete by statement cutoff, not
      // the original purchase date. A surplus may prepay future instalments.
      const sorted = lots.filter(l => l.remaining > 0).sort((a,b) => {
        const priority = (l: CreditLot) => l.planId ? l.date : l.date && card.cutoff_day ? firstInstallmentCutoff(l.date,card.cutoff_day) : l.date;
        return priority(a).localeCompare(priority(b)) || Number(!!a.planId)-Number(!!b.planId) || a.date.localeCompare(b.date);
      });
      for (const lot of sorted) {
        if (!payment) break;
        const covered = Math.min(payment, lot.remaining);
        lot.remaining -= covered;
        payment -= covered;
      }
      surplus += payment;
    }
  }
  return lots;
}

export function cardMonthlyPayment(card: Card, today: string, paymentMonth = today) {
  const month = paymentMonth.slice(0, 7);
  const payment = card.payment_day ?? (card.payment_due_date ? Number(card.payment_due_date.slice(8, 10)) : null);
  const window = paymentWindow(card.cutoff_day, payment, paymentMonth);
  const manual = card.payment_due_date?.slice(0, 7) === month && card.payment_pending_amount != null;
  const lots = remainingCreditCharges(card, today);
  const inWindow = (lot: CreditLot, cycle: NonNullable<ReturnType<typeof paymentWindow>>) =>
    lot.due ? lot.due.slice(0,7) === cycle.due.slice(0,7) : lot.date > cycle.previousCutoff && lot.date <= cycle.cutoff;
  const paidInWindow = (cycle: ReturnType<typeof paymentWindow>) => cycle ? lots.reduce((sum, lot) =>
    inWindow(lot,cycle) ? sum + lot.original - lot.remaining : sum, 0) : 0;
  const manualPaid = card.payment_due_date ? paidInWindow(paymentWindow(card.cutoff_day, payment, card.payment_due_date)) : 0;
  const manualBalance = Math.max(0, Math.round((card.payment_pending_amount ?? 0) * 100) - manualPaid);
  const manualWindow = card.payment_due_date ? paymentWindow(card.cutoff_day, payment, card.payment_due_date) : null;
  const actualWindow = paymentWindow(card.cutoff_day, payment, today);
  const earlier = actualWindow ? lots.reduce((sum, lot) => {
    if (!lot.date || (lot.due ? lot.due.slice(0,7) >= today.slice(0,7) : lot.date > actualWindow.previousCutoff)) return sum;
    if (manualWindow && inWindow(lot,manualWindow)) return sum;
    return sum + lot.remaining;
  }, 0) : 0;
  const pastManual = card.payment_due_date && card.payment_due_date < today ? manualBalance : 0;
  const overdue = earlier + pastManual;
  if (manual) return { cents: manualBalance, overdue, source: "manual", projected: false, openingUnknown: false };
  if (!window || !Array.isArray(card.credit_charges)) return { cents: 0, overdue, source: "missing", projected: false, openingUnknown: false };
  const cents = lots.reduce((sum, lot) => inWindow(lot,window) ? sum + lot.remaining : sum, 0);
  const openingUnknown = lots[0].remaining > 0;
  return { cents, overdue: overdue + (window.due < today ? cents : 0), source: "automatic", projected: today < window.cutoff, openingUnknown };
}

export function nextCardStatement(card: Card, today: string) {
  const cycle = paymentCycle(card.cutoff_day, card.payment_day ?? (card.payment_due_date ? Number(card.payment_due_date.slice(8,10)) : null), today);
  if (!cycle) return null;
  const estimate = cardMonthlyPayment(card, today, cycle.nextDue);
  return {due:cycle.nextDue, ...estimate};
}

export function creditIndicators(cards: Card[], today: string) {
  const credit = cards.filter(card => card.card_type === "Crédito" && (!card.archived_at || card.available < (card.credit_limit ?? card.opening_available)));
  let available = 0, debt = 0, limit = 0, pending = 0, overdue = 0, missingPayments = 0, missingLimits = 0;
  let automatic = 0, manual = 0, projected = 0, openingUnknown = 0;
  for (const card of credit) {
    const remaining = Math.round(card.available * 100);
    const cardLimit = Math.round((card.credit_limit ?? card.opening_available) * 100);
    if (card.credit_limit == null) missingLimits++;
    if (!card.archived_at) available += Math.max(0, Math.min(remaining, cardLimit));
    limit += cardLimit;
    debt += Math.max(0, cardLimit - remaining);
    const result = cardMonthlyPayment(card, today);
    pending += result.cents;
    overdue += result.overdue;
    if (result.source === "missing") missingPayments++;
    if (result.source === "automatic") automatic++;
    if (result.source === "manual") manual++;
    if (result.projected) projected++;
    if (result.openingUnknown) openingUnknown++;
  }
  return { available: available / 100, debt: debt / 100, utilization: limit > 0 ? debt * 100 / limit : null,
    pending: pending / 100, overdue: overdue / 100, missingPayments, missingLimits, count: credit.length,
    automatic, manual, projected, openingUnknown };
}

export function summarize(entries: Entry[], cards: Pick<Card, "id" | "card_type">[]) {
  const debitCards = new Set(cards.filter(card => card.card_type === "Débito").map(card => card.id));
  let availableCents = 0;
  const totals = { Gasto: 0, Ingreso: 0, Ahorro: 0 };
  const spending = new Map<string, number>();
  for (const entry of entries) {
    const cents = Math.round(entry.amount * 100);
    if (entry.pending || entry.voided_at) continue;
    if (entry.flow != null) availableCents += centsOf(entry.flow);
    else if (entry.op === "payment") availableCents -= cents;
    if (!reportable(entry)) continue;
    const signed = entry.op === "withdraw" ? -cents : cents;
    totals[entry.kind] += signed;
    // Only cash and identified debit cards affect this period’s available amount.
    const liquid = entry.card_id ? entry.method === "Tarjeta" && debitCards.has(entry.card_id) : entry.method === "Efectivo";
    if (entry.flow == null && (liquid || entry.kind === "Ahorro" && entry.source_id)) availableCents += entry.kind === "Ingreso" ? cents : -signed;
    if (entry.kind === "Gasto") spending.set(entry.category, (spending.get(entry.category) ?? 0) + cents);
  }
  return {
    expense: totals.Gasto / 100, income: totals.Ingreso / 100, savings: totals.Ahorro / 100,
    available: availableCents / 100,
    ranking: Array.from(spending).sort((a, b) => b[1] - a[1]).map(([name, cents]) => ({
      name, amount: cents / 100, percent: cents * 100 / totals.Gasto,
    })),
  };
}

export function compareCashFlow(entries: Entry[], day: string, period: Period) {
  const { start_day, end_day } = periodBounds(day, period);
  const period_start = start_day + "T00:00:00Z", period_end = end_day + "T00:00:00Z";
  const end = new Date(period_end);
  const groups: { label: string; from: string; until: string; income: number; expense: number }[] = [];

  for (let start = new Date(period_start); start < end;) {
    const next = new Date(start);
    let label: string;
    if (period === "Año") {
      next.setUTCMonth(start.getUTCMonth() + 3);
      label = ["Ene–mar", "Abr–jun", "Jul–sep", "Oct–dic"][start.getUTCMonth() / 3];
    } else if (period === "Mes") {
      next.setUTCDate(start.getUTCDate() + 7);
      if (next > end) next.setTime(end.getTime());
      const last = new Date(next.getTime() - 1).getUTCDate();
      label = last === start.getUTCDate() ? String(last) : `${start.getUTCDate()}–${last}`;
    } else {
      next.setUTCDate(start.getUTCDate() + 1);
      label = start.toLocaleDateString("es-MX", period === "Día"
        ? { timeZone: "UTC", day: "numeric", month: "short" } : { timeZone: "UTC", weekday: "short" });
    }
    groups.push({ label, from: civil(start), until: civil(next), income: 0, expense: 0 });
    start = next;
  }

  // The RPC already selects this period, including entries with a date but no time.
  for (const entry of entries) {
    if (entry.kind === "Ahorro" || !reportable(entry)) continue;
    const date = entryDay(entry);
    const group = groups.find(item => item.from <= date && date < item.until);
    if (group) group[entry.kind === "Ingreso" ? "income" : "expense"] += Math.round(entry.amount * 100);
  }
  return groups.map(({ label, income, expense }) => ({ label, income: income / 100, expense: expense / 100 }));
}

// Monthly indicators use calendar days, including days without movements.
export function monthlyIndicators(entries: Entry[], day: string, period: Period, today: string) {
  const month = day.slice(0, 7);
  const [year, monthNumber] = month.split("-").map(Number);
  const monthDays = new Date(year, monthNumber, 0).getDate();
  const monthEnd = month + "-" + String(monthDays).padStart(2, "0");
  const reference = period === "Día" || period === "Semana" ? day : monthEnd;
  const cutoff = reference < today ? reference : today;
  const elapsed = cutoff.slice(0, 7) === month ? Number(cutoff.slice(8, 10)) : 0;
  let expense = 0, income = 0, dayExpense = 0;
  for (const entry of entries) {
    const date = entryDay(entry);
    if (!reportable(entry) || !elapsed || date.slice(0, 7) !== month || date > cutoff) continue;
    const cents = Math.round(entry.amount * 100);
    if (entry.kind === "Gasto") {
      expense += cents;
      if (date === cutoff) dayExpense += cents;
    } else if (entry.kind === "Ingreso" && !isCreditPayment(entry)) income += cents;
  }
  return { month, cutoff, elapsed, monthDays,
    average: elapsed ? expense / 100 / elapsed : null,
    consumed: income > 0 ? expense / income * 100 : null,
    daily: elapsed && reference.slice(0, 7) <= today.slice(0, 7) ? dayExpense / 100 : null,
    projected: elapsed ? expense / 100 / elapsed * monthDays : null };
}

// Rolling seven calendar days, independent of the summary period filter.
export function dailySpendingBounds(today: string){
  const end = new Date(today+"T00:00:00Z");
  const start = new Date(end);
  end.setUTCDate(end.getUTCDate()+1);
  start.setUTCDate(start.getUTCDate()-6);
  return {period_start:midnight(civil(start)),period_end:midnight(civil(end)),start_day:civil(start),end_day:civil(end)};
}

export function dailySpending(entries: Entry[], today: string){
  const groups = Array.from({length:7},(_,i)=>{
    const date = new Date(today+"T12:00:00Z");
    date.setUTCDate(date.getUTCDate()+i-6);
    return {date:civil(date),cents:0};
  });
  for(const entry of entries){
    if(!reportable(entry) || entry.kind!=="Gasto") continue;
    const date = entryDay(entry);
    const group=groups.find(g=>g.date===date);
    if(group) group.cents+=Math.round(entry.amount*100);
  }
  const total=groups.reduce((sum,g)=>sum+g.cents,0);
  const peak=Math.max(...groups.map(g=>g.cents));
  return {days:groups.map(g=>({date:g.date,amount:g.cents/100,isPeak:peak>0&&g.cents===peak})),average:total/700,peak:peak/100};
}

export function installmentProjection(card: Card, today: string) {
  const lots = remainingCreditCharges(card, today);
  const plans = (card.installments ?? []).map(plan => {
    const parts = lots.filter(l => l.planId === plan.id);
    return {...plan, remaining:parts.reduce((n,l)=>n+l.remaining,0), parts:parts.map(l=>({number:l.number!,due:l.due!,cents:l.original,remaining:l.remaining}))};
  });
  const months = new Map<string,number>();
  for (const p of plans) for (const part of p.parts) if (part.remaining > 0) months.set(part.due.slice(0,7),(months.get(part.due.slice(0,7)) ?? 0)+part.remaining);
  return {plans, months:[...months].sort(([a],[b])=>a.localeCompare(b))};
}
