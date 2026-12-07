import assert from "node:assert/strict";
import { test } from "node:test";
import { compareCashFlow, summarize, creditIndicators, paymentCycle, paymentRecordDate, paymentWindow, cardMonthlyPayment } from "../app/mi-presupuesto/budget.ts";

const entry = (kind, amount, date, category = kind) => ({
  kind, amount, date_only: date, occurred_at: date + "T12:00:00", category, method: "Efectivo", card_id: null,
});

test("el mes respeta las fechas sin hora, los centavos y el último día bisiesto", () => {
  const entries = [
    entry("Ingreso", 0.1, "2024-02-07"), entry("Ingreso", 0.2, "2024-02-07"),
    { ...entry("Gasto", 5.81, "2024-02-08", "Hogar"), occurred_at: "2024-02-07T23:59:00" },
    { ...entry("Gasto", 3.19, "2024-02-29", "Hogar"), date_only: null },
    entry("Ahorro", 2, "2024-02-08"),
  ];
  const groups = compareCashFlow(entries, "2024-02-15", "Mes");
  assert.deepEqual(groups.map(group => [group.label, group.income, group.expense]), [
    ["1–7", 0.3, 0], ["8–14", 0, 5.81], ["15–21", 0, 0], ["22–28", 0, 0], ["29", 0, 3.19],
  ]);
  const totals = summarize(entries, []);
  assert.equal(totals.available, -10.7);
  assert.deepEqual(totals.ranking, [{ name: "Hogar", amount: 9, percent: 100 }]);
});

test("la semana del filtro puede cruzar de año y termina el viernes", () => {
  const entries = [
    entry("Gasto", 50, "2026-12-27"), entry("Ingreso", 100, "2026-12-28"),
    entry("Gasto", 20, "2027-01-01"), entry("Ingreso", 80, "2027-01-02"),
  ];
  const groups = compareCashFlow(entries, "2027-01-01", "Semana");
  assert.deepEqual(groups.map(group => [group.income, group.expense]), [[100,0], [0,0], [0,0], [0,0], [0,20]]);
});

test("el día y los trimestres comparan ingresos y gastos sin incluir el ahorro", () => {
  const entries = [
    entry("Gasto", 40, "2026-03-31"), entry("Ingreso", 80, "2026-04-01"),
    entry("Ahorro", 20, "2026-04-01"), entry("Gasto", 10, "2026-12-31"),
  ];
  const [day] = compareCashFlow(entries, "2026-04-01", "Día");
  assert.deepEqual([day.income, day.expense], [80, 0]);
  const year = compareCashFlow(entries, "2026-04-01", "Año");
  assert.deepEqual(year.map(group => [group.income, group.expense]), [[0,40], [80,0], [0,0], [0,10]]);
  assert.ok(compareCashFlow([], "2026-04-01", "Mes").every(group => !group.income && !group.expense));
});

test("disponible solo incluye efectivo y débito, sin alterar ingresos, gastos ni ahorro", () => {
  const date = "2026-12-07";
  const cards = [
    { id: "debit", card_type: "Débito" },
    { id: "credit", card_type: "Crédito" },
    { id: "archived-debit", card_type: "Débito", archived_at: "2026-12-01" },
    { id: "archived-credit", card_type: "Crédito", archived_at: "2026-12-01" },
  ];
  const movements = [
    entry("Ingreso", 1300, date),
    entry("Gasto", 100, date),
    entry("Ahorro", 50, date),
    { ...entry("Gasto", 200, date), method: "Tarjeta", card_id: "debit" },
    { ...entry("Gasto", 800, date), method: "Tarjeta", card_id: "credit" },
    { ...entry("Gasto", 300, date), method: "Transferencia", concept: "Abono tarjeta de crédito" },
    { ...entry("Ingreso", 70, date), method: "Transferencia" },
    { ...entry("Gasto", 10, date), method: "Tarjeta", card_id: "archived-debit" },
    { ...entry("Gasto", 40, date), method: "Tarjeta", card_id: "archived-credit" },
    { ...entry("Gasto", 20, date), method: "Tarjeta" },
    { ...entry("Gasto", 30, date), method: "Tarjeta", card_id: "unknown" },
  ];
  const totals = summarize(movements, cards);
  assert.equal(totals.available, 940);
  assert.equal(totals.income, 1370);
  assert.equal(totals.expense, 1500);
  assert.equal(totals.savings, 50);
  assert.equal(summarize([], cards).available, 0);
  assert.equal(summarize([movements[4], movements[5], movements[6]], cards).available, 0);
});

test("indicadores de crédito excluyen débito y tarjetas archivadas, ponderan el límite y distinguen vencimientos", () => {
  const cards = [
    { card_type:"Crédito", credit_limit:1000, available:600, payment_due_date:"2026-12-02", payment_pending_amount:200 },
    { card_type:"Crédito", credit_limit:3000, available:2700, payment_due_date:"2026-12-28", payment_pending_amount:300 },
    { card_type:"Crédito", credit_limit:1000, available:-100, payment_due_date:"2026-11-28", payment_pending_amount:100 },
    { card_type:"Crédito", credit_limit:1000, available:1000, payment_due_date:"2027-01-05", payment_pending_amount:0 },
    { card_type:"Débito", credit_limit:null, available:8000 },
    { card_type:"Crédito", credit_limit:5000, available:1, archived_at:"2026-11-01" },
  ];
  const t = creditIndicators(cards, "2026-12-07");
  assert.equal(t.available,4300);
  assert.equal(t.debt,1800);
  assert.equal(t.utilization,30);
  assert.equal(t.pending,500);
  assert.equal(t.overdue,100);
  assert.equal(t.missingPayments,2); // Both the overdue and future records lack a configured cycle.
  assert.equal(creditIndicators([], "2026-12-07").pending,0);
  assert.equal(creditIndicators([], "2026-12-07").utilization,null);
  const unknown = creditIndicators([{card_type:"Crédito", credit_limit:null, opening_available:100, available:50}], "2026-12-07");
  assert.equal(unknown.missingLimits,1);
  assert.equal(unknown.missingPayments,1);
});

test("vencimiento mensual sigue al corte, cruza de año y ajusta meses cortos", () => {
  assert.deepEqual(paymentCycle(5,22,"2026-12-07"),{cutoff:"2026-12-05",due:"2026-12-22",nextDue:"2026-12-22"});
  assert.deepEqual(paymentCycle(5,22,"2026-12-02"),{cutoff:"2026-11-05",due:"2026-11-22",nextDue:"2026-12-22"});
  assert.deepEqual(paymentCycle(25,5,"2026-12-27"),{cutoff:"2026-12-25",due:"2027-01-05",nextDue:"2027-01-05"});
  assert.equal(paymentCycle(5,31,"2027-02-07").due,"2027-02-28");
  assert.equal(paymentCycle(5,31,"2028-02-07").due,"2028-02-29");
  assert.equal(paymentCycle(31,5,"2027-02-28").due,"2027-03-05");
  assert.equal(paymentCycle(5,5,"2026-12-07").due,"2027-01-05");
  assert.equal(paymentCycle(0,22,"2026-12-07"),null);
  assert.equal(paymentCycle(5,32,"2026-12-07"),null);
  const card={cutoff_day:5,payment_day:22,payment_due_date:"2026-11-22"};
  assert.equal(paymentRecordDate(card,5,22,"2026-12-07",false),"2026-11-22");
  assert.equal(paymentRecordDate(card,5,22,"2026-12-07",true),"2026-12-22");
  assert.equal(paymentRecordDate(card,5,24,"2026-12-07",false),"2026-12-24");
});

test("pagos del mes se asignan por ciclo de corte y no por mes de compra", () => {
  const card = { card_type:"Crédito", cutoff_day:5, payment_day:22, opening_available:1000, credit_limit:1000, available:650,
    credit_charges:[{date:"2026-11-05",amount:99},{date:"2026-11-06",amount:50},{date:"2026-12-04",amount:100},{date:"2026-12-05",amount:25},{date:"2026-12-06",amount:75},{date:"2027-01-05",amount:100},{date:"2027-01-06",amount:50}] };
  assert.deepEqual(paymentWindow(5,22,"2026-12-07"),{previousCutoff:"2026-11-05",cutoff:"2026-12-05",due:"2026-12-22"});
  assert.equal(cardMonthlyPayment(card,"2026-12-07").cents,17500);
  assert.equal(cardMonthlyPayment(card,"2027-01-07").cents,17500);
  assert.equal(cardMonthlyPayment(card,"2026-12-02").cents,5000);
  assert.equal(cardMonthlyPayment(card,"2026-12-02").projected,true);
  assert.deepEqual(paymentWindow(25,5,"2027-01-03"),{previousCutoff:"2026-11-25",cutoff:"2026-12-25",due:"2027-01-05"});
  assert.deepEqual(paymentWindow(31,5,"2028-03-01"),{previousCutoff:"2028-01-31",cutoff:"2028-02-29",due:"2028-03-05"});
  assert.equal(cardMonthlyPayment({...card,payment_due_date:"2026-12-22",payment_pending_amount:10},"2026-12-07").cents,1000);
  assert.equal(cardMonthlyPayment({...card,payment_due_date:"2026-12-22",payment_pending_amount:0},"2026-12-07").cents,0);
  assert.equal(cardMonthlyPayment({...card,payment_due_date:"2026-12-22",payment_pending_amount:10},"2027-01-07").cents,17500);
  assert.equal(creditIndicators([card,{...card,card_type:"Débito"},{...card,archived_at:"2026-11-01"}],"2026-12-07").pending,175);
  assert.equal(creditIndicators([{...card,payment_day:null}],"2026-12-07").missingPayments,1);
  assert.equal(cardMonthlyPayment({...card,credit_charges:[]},"2026-12-07").cents,0);
  assert.equal(cardMonthlyPayment({...card,opening_available:900},"2026-12-07").openingUnknown,true);
});

test("abonos reducen primero los cargos antiguos y no cuentan como ingresos reales", () => {
  const card={id:"credit",card_type:"Crédito",cutoff_day:5,payment_day:22,credit_limit:1000,opening_available:1000,available:900,
    credit_charges:[{date:"2026-11-20",amount:100},{date:"2026-12-04",amount:200},{date:"2026-12-06",amount:80}],
    credit_payments:[{date:"2026-12-07",amount:250}]};
  assert.equal(cardMonthlyPayment(card,"2026-12-07").cents,5000);
  assert.equal(cardMonthlyPayment(card,"2027-01-07").cents,8000);
  const paid={...card,credit_payments:[{date:"2026-12-07",amount:320}]};
  assert.equal(cardMonthlyPayment(paid,"2026-12-07").cents,0);
  assert.equal(cardMonthlyPayment(paid,"2027-01-07").cents,6000);
  const prepaid={...card,credit_payments:[{date:"2026-11-19",amount:400}]};
  assert.equal(cardMonthlyPayment(prepaid,"2026-12-07").cents,0);
  assert.equal(cardMonthlyPayment(prepaid,"2027-01-07").cents,0);
  assert.equal(cardMonthlyPayment({...card,opening_available:900},"2026-12-07").cents,15000);
  assert.equal(cardMonthlyPayment({...card,payment_due_date:"2026-12-22",payment_pending_amount:270},"2026-12-07").cents,2000);
  const abono={...entry("Ingreso",250,"2026-12-07","Abono"),method:"Tarjeta",card_id:"credit"};
  const income={...entry("Ingreso",500,"2026-12-07"),method:"Tarjeta",card_id:"debit"};
  const totals=summarize([abono,income], [{id:"credit",card_type:"Crédito"},{id:"debit",card_type:"Débito"}]);
  assert.equal(totals.income,500);
  assert.equal(totals.available,500);
  assert.equal(compareCashFlow([abono,income],"2026-12-07","Día")[0].income,500);
});
