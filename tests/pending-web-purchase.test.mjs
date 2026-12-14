import assert from "node:assert/strict";
import test from "node:test";
import {parsePurchaseQuantity,isPurchaseQuantity,pendingPurchaseKey,makePurchaseNumber,readPendingPurchase,savePendingPurchase,clearPendingPurchase,confirmPurchaseReceipt} from "../lib/pendingWebPurchase.ts";
const id="10000000-0000-4000-8000-000000000001",branch="10000000-0000-4000-8000-000000000002",product="10000000-0000-4000-8000-000000000003";
const key=pendingPurchaseKey(branch,id);
const op={kind:"purchase",branchName:"QA",args:{p_client_operation_id:id,p_number:makePurchaseNumber("purchase",id,new Date("2026-12-10T12:00:00Z")),p_branch_id:branch,p_cash_session_id:null,p_notes:null,p_supplier_id:null,p_items:[{product_id:product,quantity:2,unit_cost:3}]}};
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
test("pending purchase persists the exact folio, UUID, and request after reload",()=>{
  const s=store();savePendingPurchase(s,key,op);assert.deepEqual(readPendingPurchase(s,key),op);
  assert.throws(()=>savePendingPurchase(s,key,op),/pendiente/);clearPendingPurchase(s,key,branch);assert.deepEqual(readPendingPurchase(s,key),op);
  const result={status:"committed",id:product,number:op.args.p_number,client_operation_id:id};
  assert.deepEqual(confirmPurchaseReceipt(result,op),result);clearPendingPurchase(s,key,id);assert.equal(readPendingPurchase(s,key),null);
});
test("lost or inconsistent confirmation cannot clear pending operation",()=>{
  const s=store();savePendingPurchase(s,key,op);for(const value of [null,{}, {status:"committed",id:product,number:"wrong",client_operation_id:id}])assert.throws(()=>confirmPurchaseReceipt(value,op),/incompleta/);
  assert.deepEqual(readPendingPurchase(s,key),op);assert.throws(()=>savePendingPurchase({...store(),setItem(){throw new Error("quota")}},key,op),/quota/);
  assert.throws(()=>readPendingPurchase({getItem:()=>"{bad"},key));
});
test("terminal rejection and supplier return are stored and matched independently",()=>{
  const s=store();const ret={kind:"return",branchName:"QA",args:{p_client_operation_id:id,p_number:makePurchaseNumber("return",id),p_branch_id:branch,p_cash_session_id:null,p_notes:"test",p_purchase_id:product,p_items:[{purchase_item_id:branch,quantity:1}]}};
  savePendingPurchase(s,key,ret);assert.deepEqual(readPendingPurchase(s,key),ret);
  const r={status:"rejected",message:"No hay stock",number:ret.args.p_number,client_operation_id:id};assert.deepEqual(confirmPurchaseReceipt(r,ret),r);
  clearPendingPurchase(s,key,id);assert.equal(readPendingPurchase(s,key),null);
});

test("POS-001: kilogram precision and piece validation",()=>{
  for(const n of [0.001,0.5,1,2.75,1.001,999999999.999])assert.equal(isPurchaseQuantity(n,"kg"),true);
  for(const n of [0,-1,0.0001,2.7501,Infinity,NaN,1000000000])assert.equal(isPurchaseQuantity(n,"kg"),false);
  assert.equal(isPurchaseQuantity(2,"piece"),true);
  assert.equal(isPurchaseQuantity(0.5,"piece"),false);
  const s=store(), purchase={...op,args:{...op.args,p_items:[{product_id:product,quantity:2.75,unit_cost:3}]}};
  savePendingPurchase(s,key,purchase);assert.deepEqual(readPendingPurchase(s,key),purchase);clearPendingPurchase(s,key,id);
  const ret={kind:"return",branchName:"QA",args:{p_client_operation_id:id,p_number:makePurchaseNumber("return",id),p_branch_id:branch,p_cash_session_id:null,p_notes:null,p_purchase_id:product,p_items:[{purchase_item_id:branch,quantity:0.5}]}};
  savePendingPurchase(s,key,ret);assert.deepEqual(readPendingPurchase(s,key),ret);
});

test("POS-006 quick product quantity input validates both units without silently rounding",()=>{
 for(const [raw,unit,expected] of [["0.500","kg",0.5],["2.750","kg",2.75],["0.001","kg",0.001],["3","piece",3],["3.000","piece",3],["0.500","piece",null],["1.0001","kg",null],["","kg",null],["0.","kg",null],["-1","piece",null],["1e2","piece",null],["1000000000","kg",null],["1","other",null]])assert.equal(parsePurchaseQuantity(raw,unit),expected);
});
