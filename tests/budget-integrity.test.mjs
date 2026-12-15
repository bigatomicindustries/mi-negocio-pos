import assert from "node:assert/strict";
import { test } from "node:test";
import { cardMonthlyPayment, compareCashFlow, creditIndicators, dailySpending,
  entryClock, localDate, monthlyIndicators, periodBounds, position, summarize } from "../app/mi-presupuesto/budget.ts";

const day = "2024-02-29";
const debit = { id:"debit", card_type:"Débito", opening_available:0, available:8000 };
const credit = { id:"credit", card_type:"Crédito", credit_limit:10000, opening_available:5000, available:8000 };
const bucket = (kind, op, amount, flow) => ({kind, op, amount, flow, category:"Otros",date_only:day});

test("A/B: el abono y la compra afectan saldos diferentes", () => {
  const rows = [bucket("Ingreso","income",15000,15000),bucket("Gasto","expense",4000,-4000),bucket("Ingreso","payment",3000,-3000)];
  const a = summarize(rows,[debit,credit]);
  assert.deepEqual([a.income,a.expense,a.available],[15000,4000,8000]);
  rows.push(bucket("Gasto","expense",2000,0));
  const b = summarize(rows,[debit,credit]);
  assert.deepEqual([b.income,b.expense,b.available],[15000,6000,8000]);
  assert.equal(position({cards:[debit,credit],cash_available:0,reserved:0}).net,6000);
  assert.equal(position({cards:[debit,{...credit,available:6000}],cash_available:0,reserved:0}).net,4000);
});

test("C/D: ajustes y transferencias no inflan resultados, el ahorro conserva el patrimonio", () => {
  const movements = [bucket("Ingreso","transfer",1000,0),bucket("Ahorro","save",500,-500),
    bucket("Ahorro","withdraw",100,100),bucket("Gasto","adjustment",5,-5),
    {...bucket("Ingreso","income",900,900),pending:true},{...bucket("Gasto","expense",900,-900),voided_at:day}];
  const totals = summarize(movements,[debit]);
  assert.deepEqual([totals.income,totals.expense,totals.savings,totals.available],[0,0,400,-405]);
  assert.equal(monthlyIndicators(movements,day,"Mes",day).daily,0);
  assert.equal(dailySpending(movements,day).peak,0);
  assert.deepEqual(compareCashFlow(movements,day,"Día").map(x=>[x.expense,x.income]),[[0,0]]);
  const prior = position({cards:[debit],cash_available:0,reserved:0});
  const after = position({cards:[{...debit,available:7500}],cash_available:0,reserved:500});
  assert.equal(prior.net,after.net);
  assert.equal(prior.free-after.free,500);
});

test("E: siete fechas naturales incluso en cambio de año y febrero bisiesto", () => {
  for (const start of ["2026-12-28","2024-02-26","2026-08-31"]) {
    const days = Array.from({length:8},(_,i)=>new Date(Date.parse(start)+86400000*i).toISOString().slice(0,10));
    const range=periodBounds(days[6],"Semana");
    assert.equal(range.start_day,start);
    assert.equal(range.end_day,days[7]);
    const entries=days.map((date_only,i)=>({...bucket("Gasto","expense",i+1,0),date_only}));
    assert.deepEqual(compareCashFlow(entries,days[5],"Semana").map(g=>g.expense),[1,2,3,4,5,6,7]);
  }
  assert.equal(localDate(new Date("2026-12-15T05:59:59Z")),"2026-12-14T23:59");
  assert.equal(periodBounds("2026-12-15","Día").period_start,"2026-12-15T06:00:00.000Z");
});

test("H: deuda archivada, pagos parciales anteriores y saldo a favor", () => {
  const archived={...credit,archived_at:day,opening_available:10000,available:9900,cutoff_day:5,payment_day:22,
    credit_charges:[{date:"2026-11-01",amount:150}], credit_payments:[{date:"2026-11-12",amount:50}]};
  const totals=creditIndicators([archived],"2026-12-10");
  assert.deepEqual([totals.available,totals.debt,totals.overdue],[0,100,100]);
  assert.equal(cardMonthlyPayment(archived,"2026-12-10").cents,0);
  const surplus={...credit,available:10200};
  assert.equal(creditIndicators([surplus],day).available,10000);
  assert.equal(position({cards:[surplus],cash_available:0,reserved:0}).net,200);
});

test("una hora civil se conserva y un instante con zona se convierte solo una vez", () => {
  assert.equal(entryClock("2024-02-29T00:01:00"), "2024-02-29T00:01");
  assert.equal(entryClock("2024-02-29 23:59:00.000"), "2024-02-29T23:59");
  assert.equal(entryClock("2024-03-01T05:59:00+00:00"), "2024-02-29T23:59");
  assert.equal(entryClock("2024-03-01T00:00:00-06:00"), "2024-03-01T00:00");
});
