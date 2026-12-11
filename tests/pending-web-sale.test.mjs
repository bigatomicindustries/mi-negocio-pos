import test from "node:test";
import assert from "node:assert/strict";
import { readPendingSale, savePendingSale, clearPendingSale } from "../lib/pendingWebSale.ts";
const key = "pos:web-sale:v1:business:user:branch";
const op = {
  args: {p_client_operation_id:"ec6212e0-71d2-4212-98ce-57f84aa27099", p_items:[{product_id:"p",quantity:1}],p_paid_amount:50,p_payment_method:"cash",p_branch_id:"branch",p_expected_total:50,p_manual_kind:null,p_manual_value:null},
  products:[{id:"p",name:"Producto",sale_unit:"piece"}]
};
const makeStorage = () => {const map=new Map(); return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
test("persists the exact operation through reload and rejects overwrite",()=>{
  const store=makeStorage();
  savePendingSale(store,key,op);
  assert.deepEqual(readPendingSale(store,key),op);
  assert.throws(()=>savePendingSale(store,key,{...op,args:{...op.args,p_client_operation_id:"b"}}));
  clearPendingSale(store,key,"another");
  assert.deepEqual(readPendingSale(store,key),op);
  clearPendingSale(store,key,op.args.p_client_operation_id);
  assert.equal(readPendingSale(store,key),null);
});
test("storage failure prevents submitting a new sale",()=>{
  const store=makeStorage();
  store.setItem=()=>{throw Error("quota")};
  assert.throws(()=>savePendingSale(store,key,op),/quota/);
});
test("corrupt pending data is not silently discarded",()=>{
  const store=makeStorage();
  store.setItem(key,"{}");
  assert.throws(()=>readPendingSale(store,key));
  assert.equal(store.getItem(key),"{}");
});

test("silent storage failure prevents submitting a new sale",()=>{
  const store=makeStorage();
  store.setItem=()=>{};
  assert.throws(()=>savePendingSale(store,key,op),/No se pudo guardar/);
});
