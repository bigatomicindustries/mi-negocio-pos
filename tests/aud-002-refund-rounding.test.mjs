import test from "node:test";
import assert from "node:assert/strict";
import { refundAmounts } from "../app/components/sale-detail/return-rules.ts";
const line=(overrides={})=>({sale_item_id:"a",product_id:"p",product_name:"QA kg",sale_unit:"kg",sold_quantity:1,returned_quantity:0,available_quantity:1,unit_price:10.05,original_amount:10.05,returned_amount:0,available_amount:10.05,returnable:true,...overrides});
test("AUD-002 exact half-cent rounding and final residual",()=>{
 assert.deepEqual(refundAmounts([line()],{a:.5},10.05),{amounts:{a:5.03},total:5.03});
 const partial=line({returned_quantity:.5,available_quantity:.5,returned_amount:5.03,available_amount:5.02});
 assert.deepEqual(refundAmounts([partial],{a:.5},5.02),{amounts:{a:5.02},total:5.02});
});
test("AUD-002 repeated fractions reconcile to the original amount",()=>{
 let qty=0,paid=0;
 for(const q of [.333,.333,.333,.001]){
  const item=line({returned_quantity:qty,available_quantity:1-qty,returned_amount:paid,available_amount:10.05-paid});
  const {total}=refundAmounts([item],{a:q},10.05-paid);
  qty+=q;paid=Math.round((paid+total)*100)/100;
 }
 assert.equal(paid,10.05);
});
test("AUD-002 zero cents, prior excess and sale balance cap",()=>{
 assert.equal(refundAmounts([line({original_amount:.01,unit_price:.01,available_amount:.01})],{a:.1},.01).total,0);
 assert.equal(refundAmounts([line({returned_quantity:.5,returned_amount:10.06,available_amount:0})],{a:.5},0).total,0);
 const a=line(),b=line({sale_item_id:"b"});
 assert.deepEqual(refundAmounts([b,a],{a:.5,b:.5},7),{amounts:{a:5.03,b:1.97},total:7});
});
test("AUD-002 uses stored subtotal rather than rounding historical unit price",()=>{
 assert.equal(refundAmounts([line({original_amount:9.99,available_amount:9.99})],{a:1},9.99).total,9.99);
});
