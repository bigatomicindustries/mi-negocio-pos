export const periods = ["Día", "Semana", "Mes", "Año"] as const;
export type Period = typeof periods[number];
export const kinds = ["Gasto", "Ingreso", "Ahorro"] as const;
export type Kind = typeof kinds[number];
export const categories = ["Alimentos", "Transporte", "Entretenimiento", "Cuidado personal", "Salud", "Hogar", "Suscripciones", "Ropa", "Otros"];
export const money = (value: number) => value.toLocaleString("es-MX", { style: "currency", currency: "MXN" });

export function savingsConcept(goalName?: string) {
  return ("Ahorro " + (goalName || "general")).toLocaleUpperCase("es-MX");
}

export function localDate(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function periodBounds(day: string, period: Period) {
  const start = new Date(day + "T00:00:00");
  if (period === "Semana") start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  if (period === "Mes" || period === "Año") start.setDate(1);
  if (period === "Año") start.setMonth(0);
  const end = new Date(start);
  if (period === "Año") end.setFullYear(start.getFullYear() + 1);
  else if (period === "Mes") end.setMonth(start.getMonth() + 1);
  else end.setDate(start.getDate() + (period === "Semana" ? 5 : 1));
  return { period_start: start.toISOString(), period_end: end.toISOString() };
}

export type Entry = { id: string; kind: Kind; amount: number; category: string; occurred_at: string; concept: string; method: string; date_only: string | null; card_id: string | null; goal_id: string | null };
export type Goal = { id: string; name: string; target: number; saved: number; completed_at: string | null; icon_key?: string | null; color_key?: string | null };
export type Card = { id: string; name: string; card_type: "Crédito" | "Débito"; cutoff_day: number | null; archived_at: string | null; credit_limit: number | null; opening_available: number; available: number; balances: number[]; bank_id?: string | null; color_id?: string | null; payment_day?: number | null; payment_due_date?: string | null; payment_pending_amount?: number | null; credit_payments?: { date: string; amount: number }[]; credit_charges?: { date: string; amount: number }[] };
export type Summary = { cards: Card[]; entries: Entry[]; goals: Goal[]; general: number; cash_available: number };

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

export function isCreditPayment(entry: Pick<Entry, "kind" | "method" | "card_id" | "category">) {
  return entry.kind === "Ingreso" && entry.method === "Tarjeta" && !!entry.card_id && entry.category === "Abono";
}

// Apply payments to the oldest outstanding charge first; keep excess as credit.
export function remainingCreditCharges(card: Card, today: string) {
  const initial = Math.max(0, Math.round(((card.credit_limit ?? card.opening_available) - card.opening_available) * 100));
  const lots = [{date: "", original: initial, remaining: initial}];
  let head = 0;
  let surplus = Math.max(0, Math.round((card.opening_available - (card.credit_limit ?? card.opening_available)) * 100));
  const movements = [
    ...(card.credit_charges ?? []).map(e => ({...e, payment:false})),
    ...(card.credit_payments ?? []).map(e => ({...e, payment:true})),
  ].filter(e => e.date <= today).sort((a,b) => a.date.localeCompare(b.date) || Number(a.payment) - Number(b.payment));
  for (const movement of movements) {
    const cents = Math.round(movement.amount * 100);
    if (!movement.payment) {
      const covered = Math.min(surplus, cents);
      surplus -= covered;
      lots.push({date:movement.date, original:cents, remaining:cents-covered});
    } else {
      let payment = cents;
      while (payment > 0 && head < lots.length) {
        const lot = lots[head];
        const covered = Math.min(payment, lot.remaining);
        lot.remaining -= covered;
        payment -= covered;
        if (!lot.remaining) head++;
      }
      surplus += payment;
    }
  }
  return lots;
}

export function cardMonthlyPayment(card: Card, today: string) {
  const month = today.slice(0, 7);
  const payment = card.payment_day ?? (card.payment_due_date ? Number(card.payment_due_date.slice(8, 10)) : null);
  const window = paymentWindow(card.cutoff_day, payment, today);
  const manual = card.payment_due_date?.slice(0, 7) === month && card.payment_pending_amount != null;
  const lots = remainingCreditCharges(card, today);
  const paidInWindow = (cycle: ReturnType<typeof paymentWindow>) => cycle ? lots.reduce((sum, lot) =>
    lot.date > cycle.previousCutoff && lot.date <= cycle.cutoff ? sum + lot.original - lot.remaining : sum, 0) : 0;
  const manualPaid = card.payment_due_date ? paidInWindow(paymentWindow(card.cutoff_day, payment, card.payment_due_date)) : 0;
  const manualBalance = Math.max(0, Math.round((card.payment_pending_amount ?? 0) * 100) - manualPaid);
  const overdue = card.payment_due_date && card.payment_due_date.slice(0, 7) < month ? manualBalance : 0;
  if (manual) return { cents: manualBalance, overdue, source: "manual", projected: false, openingUnknown: false };
  if (!window || !Array.isArray(card.credit_charges)) return { cents: 0, overdue, source: "missing", projected: false, openingUnknown: false };
  const cents = lots.reduce((sum, lot) => lot.date > window.previousCutoff && lot.date <= window.cutoff ? sum + lot.remaining : sum, 0);
  const openingUnknown = lots[0].remaining > 0;
  return { cents, overdue, source: "automatic", projected: today < window.cutoff, openingUnknown };
}

export function creditIndicators(cards: Card[], today: string) {
  const credit = cards.filter(card => card.card_type === "Crédito" && !card.archived_at);
  let available = 0, debt = 0, limit = 0, pending = 0, overdue = 0, missingPayments = 0, missingLimits = 0;
  let automatic = 0, manual = 0, projected = 0, openingUnknown = 0;
  for (const card of credit) {
    const remaining = Math.round(card.available * 100);
    const cardLimit = Math.round((card.credit_limit ?? card.opening_available) * 100);
    if (card.credit_limit == null) missingLimits++;
    available += Math.max(0, remaining);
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
    if (isCreditPayment(entry)) continue;
    totals[entry.kind] += cents;
    // Only cash and identified debit cards affect this period’s available amount.
    const liquid = entry.card_id ? entry.method === "Tarjeta" && debitCards.has(entry.card_id) : entry.method === "Efectivo";
    if (liquid) availableCents += entry.kind === "Ingreso" ? cents : -cents;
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
  const { period_start, period_end } = periodBounds(day, period);
  const end = new Date(period_end);
  const groups: { label: string; from: string; until: string; income: number; expense: number }[] = [];

  for (let start = new Date(period_start); start < end;) {
    const next = new Date(start);
    let label: string;
    if (period === "Año") {
      next.setMonth(start.getMonth() + 3);
      label = ["Ene–mar", "Abr–jun", "Jul–sep", "Oct–dic"][start.getMonth() / 3];
    } else if (period === "Mes") {
      next.setDate(start.getDate() + 7);
      if (next > end) next.setTime(end.getTime());
      const last = new Date(next.getTime() - 1).getDate();
      label = last === start.getDate() ? String(last) : `${start.getDate()}–${last}`;
    } else {
      next.setDate(start.getDate() + 1);
      label = start.toLocaleDateString("es-MX", period === "Día"
        ? { day: "numeric", month: "short" } : { weekday: "short" });
    }
    groups.push({ label, from: localDate(start).slice(0, 10), until: localDate(next).slice(0, 10), income: 0, expense: 0 });
    start = next;
  }

  // The RPC already selects this period, including entries with a date but no time.
  for (const entry of entries) {
    if (entry.kind === "Ahorro" || isCreditPayment(entry)) continue;
    const date = entry.date_only ?? localDate(new Date(entry.occurred_at)).slice(0, 10);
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
    const date = entry.date_only ?? localDate(new Date(entry.occurred_at)).slice(0, 10);
    if (!elapsed || date.slice(0, 7) !== month || date > cutoff) continue;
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
  const end = new Date(today+"T00:00:00");
  end.setDate(end.getDate()+1);
  const start = new Date(today+"T00:00:00");
  start.setDate(start.getDate()-6);
  return {period_start:start.toISOString(),period_end:end.toISOString(),start_day:localDate(start).slice(0,10),end_day:localDate(end).slice(0,10)};
}

export function dailySpending(entries: Entry[], today: string){
  const groups = Array.from({length:7},(_,i)=>{
    const date = new Date(today+"T12:00:00");
    date.setDate(date.getDate()+i-6);
    return {date:localDate(date).slice(0,10),cents:0};
  });
  for(const entry of entries){
    if(entry.kind!=="Gasto") continue;
    const date = entry.date_only ?? localDate(new Date(entry.occurred_at)).slice(0,10);
    const group=groups.find(g=>g.date===date);
    if(group) group.cents+=Math.round(entry.amount*100);
  }
  const total=groups.reduce((sum,g)=>sum+g.cents,0);
  const peak=Math.max(...groups.map(g=>g.cents));
  return {days:groups.map(g=>({date:g.date,amount:g.cents/100,isPeak:peak>0&&g.cents===peak})),average:total/700,peak:peak/100};
}
