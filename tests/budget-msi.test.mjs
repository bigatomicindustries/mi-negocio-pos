import assert from "node:assert/strict";
import {test} from "node:test";
import {firstInstallmentCutoff,installmentSchedule,remainingCreditCharges,cardMonthlyPayment,installmentProjection,creditIndicators,nextCardStatement} from "../app/mi-presupuesto/budget.ts";
const plan={id:"p",concept:"Compra",date:"2026-12-22",total_cents:165896,months:8,first_number:2,first_cutoff:"2027-01-21",cutoff_day:21,payment_day:2,imported:true};
const card={id:"c",card_type:"Crédito",credit_limit:16600,opening_available:16600,available:15148.41,cutoff_day:21,payment_day:2,credit_charges:[],credit_payments:[],installments:[plan]};
test("MSI: solo la mensualidad vence, la deuda conserva el total pendiente",()=>{
  assert.equal(firstInstallmentCutoff("2026-12-22",21),"2027-01-21");
  assert.equal(cardMonthlyPayment(card,"2027-01-15").cents,0);
  assert.equal(cardMonthlyPayment(card,"2027-02-01").cents,20737);
  assert.equal(creditIndicators([card],"2027-02-01").debt,1451.59);
  assert.equal(installmentProjection(card,"2027-02-01").months.length,7);
});
test("MSI: abono parcial no duplica cargos ni mensualidades",()=>{
  const paid={...card,available:card.available+100,credit_payments:[{date:"2027-02-01",amount:100}]};
  assert.equal(cardMonthlyPayment(paid,"2027-02-01").cents,10737);
  assert.equal(remainingCreditCharges(paid,"2027-02-01").reduce((n,l)=>n+l.remaining,0),135159);
});
test("MSI: centavos, febrero y año nuevo",()=>{
  const parts=installmentSchedule({...plan,total_cents:10001,months:3,first_number:1,first_cutoff:"2026-12-31",cutoff_day:31,payment_day:2});
  assert.deepEqual(parts.map(p=>[p.cutoff,p.due,p.cents]),[["2026-12-31","2027-01-02",3333],["2027-01-31","2027-02-02",3333],["2027-02-28","2027-03-02",3335]]);
});

test("MeLi: tres planes existentes y el próximo pago de febrero",()=>{
  const meLi={...card,available:14155.41,installments:[
    plan,
    {...plan,id:"q",total_cents:29200,months:4},
    {...plan,id:"r",total_cents:103200,first_number:3}
  ]};
  assert.equal(nextCardStatement(meLi,"2027-01-25").due,"2027-02-02");
  assert.equal(nextCardStatement(meLi,"2027-01-25").cents,40937);
  assert.equal(creditIndicators([meLi],"2027-02-01").debt,2444.59);
  assert.deepEqual(installmentProjection(meLi,"2027-01-25").months.map(([m,c])=>c),[40937,40937,40937,33637,33637,33637,20737]);
});
test("MSI: abonos y cargos normales del mismo corte se cuentan una sola vez",()=>{
  const mixed={...card,credit_charges:[{date:"2027-01-10",amount:50}],credit_payments:[{date:"2027-01-25",amount:100}]};
  assert.equal(nextCardStatement(mixed,"2027-01-25").cents,15737);
  assert.equal(cardMonthlyPayment(mixed,"2027-02-01").cents,15737);
  assert.equal(cardMonthlyPayment(mixed,"2027-03-01").cents,20737);
});
