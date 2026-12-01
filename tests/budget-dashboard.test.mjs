import assert from "node:assert/strict";
import { test } from "node:test";
import { compareCashFlow, summarize } from "../app/mi-presupuesto/budget.ts";

const entry = (kind, amount, date, category = kind) => ({
  kind, amount, date_only: date, occurred_at: date + "T12:00:00", category,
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
  const totals = summarize(entries);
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
