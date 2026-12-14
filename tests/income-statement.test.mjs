import test from "node:test";
import assert from "node:assert/strict";
import {resultAmount,statementRows,grossProfitMetrics,grossProfitLabels} from "../lib/incomeStatement.ts";
test("POS-009 validates positive exact currency amounts",()=>{for(const v of ["","0","-1","1.001","NaN","1e3","10000000000"])assert.equal(resultAmount(v),null);assert.equal(resultAmount("123.45"),123.45);});
test("POS-009 distinguishes gross, operating and net, preserves deduction signs",()=>{
 const rows=statementRows({sales_pos:100,sales_tax:10,revenue:90,cost:50,gross:40,operating_expenses:10,manual_bank_fees:2,external_fees:1,inventory_losses:1,cash_shortages:1,cash_overages:0,operating:25,financial_expenses:2,other_income:3,before_tax:26,income_tax:5,net:21});
 assert.equal(rows.find(r=>r.label===grossProfitLabels.adjusted).value,40);assert.equal(rows.find(r=>r.label==="Utilidad operativa estimada").value,25);assert.equal(rows.at(-1).value,21);assert.equal(rows.find(r=>r.label==="Comisiones bancarias conciliadas (POS-008)").value,-2);
});

test("AUD-005 commercial and adjusted gross profit retain distinct labels and server amounts",()=>{
 const metrics=grossProfitMetrics({gross_profit:70},{gross:60});
 assert.equal(metrics.commercial.label,"Utilidad bruta comercial (sin ajuste de impuestos indirectos)");
 assert.equal(metrics.adjusted.label,"Utilidad bruta ajustada por impuestos indirectos");
 assert.equal(metrics.commercial.value,70);assert.equal(metrics.adjusted.value,60);
 assert.notEqual(metrics.commercial.label,metrics.adjusted.label);
});
test("AUD-005 equal or negative profits are valid; missing adjusted value is not replaced by commercial",()=>{
 for(const n of [0,70,-15]){
  const metrics=grossProfitMetrics({gross_profit:n},{gross:n});
  assert.equal(metrics.commercial.value,n);assert.equal(metrics.adjusted.value,n);
 }
 assert.equal(grossProfitMetrics({gross_profit:70}).adjusted.value,null);
 assert.equal(grossProfitMetrics({gross_profit:70},{gross:NaN}).adjusted.value,null);
 assert.equal(grossProfitMetrics({gross_profit:NaN},{gross:60}).commercial.value,null);
});
