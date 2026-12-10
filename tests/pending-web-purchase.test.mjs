import assert from "node:assert/strict";
import test from "node:test";
import {pendingPurchaseKey,makePurchaseNumber,readPendingPurchase,savePendingPurchase,clearPendingPurchase,confirmPurchaseReceipt} from "../lib/pendingWebPurchase.ts";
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
